# Templates — design your own components and systems, with variants

Date: 2026-12-03 · Status: draft for approval (builder check done)

## Intent

Today the home page is a fixed six-stage **Path**: stages unlock in order, and you can only save a
component after clearing a stage's targets. The user wants a free design space instead:

> "I want that user could be able to build any component or whole AI system they want, in detail with
> many variation, and can save them as templates to see or use them later to design a larger system."

So: build anything — one tuned part, a retriever, a context manager, a harness, a whole AI system —
save it as a **template**, keep **many variants** of each, open them later to look at or edit, and drop
them into larger designs as a single part, nesting as deep as you like.

## Goals

- A **Templates** workspace at `/templates` that becomes the home page.
- A **template** is a named thing ("My Retriever") holding **one or more variants**. Each variant is a
  full, independent design (its own nodes, edges and params), so variants can differ structurally.
- Build any variant on the existing canvas, with the live simulation running while you build.
- Save freely: no targets to hit, no unlocks. Each variant stores its last measured numbers.
- Use any template inside any design (Sandbox, other templates) as one node. Stages never offer
  templates (see Learn below).
  On that node, the **variant switcher** works exactly like the built-in family switcher
  (e.g. Pinecone ↔ Qdrant): swap in place, wiring kept.
- Nesting: a template variant may contain other templates, to any depth, but never itself.
- Export/import templates as a JSON file.
- The six-stage Path stays available, unchanged in behaviour, under a **Learn** tab.

## Non-goals

- Accounts, server storage, sharing between users, cloud sync (option 3, deferred).
- A side-by-side variant comparison view. Variant numbers are stored so this can come later.
- New simulated parts or engine physics changes.

## Anti-goals (would make this a failure even if it works)

- Breaking the Path: stage checks (`npm run check`) must still pass and the curriculum still works.
- Losing what users already saved: existing saved components (`aisd-progress-v1`) must survive.
- A template that silently runs differently when embedded than when built alone.
- Being able to save a template that contains itself (directly or through another template) and hang
  the simulation.

## Constraints

- Next.js 16 with breaking changes: read `node_modules/next/dist/docs/` before writing routes (AGENTS.md).
- No backend. Storage is `localStorage` via zustand `persist`, like `src/progress.ts`.
- Keep the hand-drawn notebook look (`globals.css`), accessibility rules (focus rings, keyboard
  alternatives, labelled icons, reduced motion).
- Keep the seeded, deterministic report: same design + seed ⇒ same numbers, including nested templates.

## Approaches considered

1. **Templates workspace, every variant a full design** — *picked.* Reuses the canvas, live sim and the
   composite runner (`src/engine/composite.ts`); variants share a family so the existing in-node
   switcher swaps them. Most flexible; storage is per-browser with JSON export.
2. **One design per template, variants only override params** — simpler storage and trivially
   comparable, but a variant cannot add/remove parts (e.g. a reranker). Rejected: conflicts with
   "in detail, with many variations".
3. **Option 1 plus accounts/server storage** — cross-device, but the project has no backend; a far
   larger build. Deferred.

## How it works today (relevant parts)

- `SavedComponent` (`src/engine/composite.ts`) is a sub-graph with an `entry` node and a `stage-out`
  terminator; `compositeDef()` turns it into a `ComponentDef` of type `my:<id>`, category `Saved`,
  which runs the inner graph with namespaced node state. `registerComposite` adds it to
  `REGISTRY`/`COMPONENTS`.
- Stages build graphs bounded by a locked input (`id: 'in'`, type `traffic`) and output
  (`id: 'out'`, type `stage-out`) (`src/engine/stageDesign.ts`). `packageComponent` turns that into a
  `SavedComponent`.
- In-node variant switching: `useSiblings()` in `src/ui/Library.tsx` offers parts with the same
  `family` and `category`, **excluding** category `Saved`; `swapType` in `src/store.ts` swaps type
  keeping edges.
- The Sandbox's built-in starters are also called "templates" (`src/engine/templates.ts`, `TEMPLATES`).

## Design

### Data model (new `src/templates.ts` store, persisted as `aisd-templates-v1`)

```ts
interface Template {
  id: string;              // stable, e.g. 't-<base36 time>'
  name: string;            // "My Retriever"
  kind: 'component' | 'system';
  category: Category;      // palette layer it shows under; default 'Saved'
  glyph: string;
  description?: string;
  createdAt: number; updatedAt: number;
  defaultVariant: string;  // variant id used when dropped onto a canvas
  variants: TemplateVariant[];
}
interface TemplateVariant {
  id: string;              // unique within the template
  name: string;            // "hybrid", "BM25 only"
  notes?: string;
  nodes: FlowNode[];       // full editable canvas state incl. 'in'/'out' boundary nodes and notes
  edges: Edge[];
  metrics: { label: string; value: string }[]; // last measured (from the live snapshot / report)
  updatedAt: number;
}
```

- **Component templates** have the locked boundary: `in` (type `traffic`, carries the *test traffic*
  params used while building) and `out` (type `stage-out`). Everything between is the component.
- **System templates** are a full design: a traffic source through to `response`. They are viewed and
  edited like any design; when embedded, the traffic source is the entry and `response` ends the request
  (same as `stage-out` returning `stop`). Builder may decide to show a note that a system template is
  meant to be the last part of a chain.

### Engine registration

- Each variant registers as its own composite: type `tpl:<templateId>:<variantId>`, built by
  `compositeDef()` from the variant (entry = target of the edge leaving `in`; for systems, the traffic
  node's first target).
- All variants of a template share `family: 'tpl:<templateId>'` and the template's `category`.
  `FAMILIES` gets a dynamic entry `{ name: template.name, blurb: description }`.
- `useSiblings()` changes to allow template families (keep excluding legacy `Saved` stage parts), so
  the switcher on the node lists the template's variants. `swapType` needs no change.
- Registration order respects nesting: register dependencies first (topological by references); on
  load, a variant whose referenced template/variant is missing is shown as broken, not dropped.
- **Cycle guard:** saving a variant is refused (with a clear message) if its graph references its own
  template directly or through any nested template. The palette also hides a template's own types
  while editing it.
- **Templates are linked, not copied** (my call): edits to a template variant re-register it, and every
  design or template using it picks up the change (the live sim already rebuilds on design change; the
  open canvas should re-run `setDesign`). To freeze a version, duplicate it as a new variant.
- **Embedded = inline fidelity** (my call). Fix the known gaps so an embedded template gives the same
  seeded numbers as the same graph inline:
  - an unconnected output inside a template is an error, as inline (no silent continue);
  - fixed self-hosted GPU cost (`simulate()` and `LiveSim.snapshot()`), insights and readiness
    recurse into nested template nodes;
  - **known, documented difference:** an error no inner part handles propagates out, so an outer
    retry re-runs the whole template. The node's doc text says so; tests exclude retry/fallback that
    crosses the template boundary. These are correctness fixes, not new physics.

### Routes & UI

- `/` → Templates home (`TemplatesPage`). Old Path moves to `/learn`; `/stage/[id]` unchanged.
  Top bar tabs: **Templates · Sandbox · Learn · Model Lab · Library**.
- **Templates home:** a grid of your templates (name, kind, variant count, default variant's metrics,
  last edited), a "New template" button, and a **Starters** section showing the existing Sandbox
  `TEMPLATES` read-only with "Use as a starting point" (creates a system template from it). Actions per
  template: open, rename, duplicate, delete (with confirm in-page, not `window.confirm`), export.
  Header actions: import JSON, export all.
- **New template dialog:** name, kind (component / system), layer (category) to show under; starts from
  blank, from a starter, or from an existing template's variant.
- **Editor** `/templates/[id]?v=<variantId>`: the existing `Designer` in a new `mode: 'template'`.
  Shows the full palette (all parts + all other templates). A **variant bar** lists the template's
  variants as tabs: switch, add (blank or duplicate current), rename, delete, set default. A **Save**
  button stores the canvas and current live metrics into the variant; unsaved changes are autosaved as a
  draft like stage drafts, and the variant tab shows a dirty marker.
- **Metrics saved** with a variant: the HUD's headline live numbers (accuracy, p99, $/hour, failing %,
  plus retrieval miss for components where measured). Builder picks the exact set from what
  `LiveSnapshot` exposes; a "Run full report" refresh of metrics is optional.
- **Palette:** templates appear under their chosen layer (or "Your templates" if `Saved`), grouped by
  template, showing the default variant; dragging adds the default variant.
- **Learn / stages:** stages keep their curated palettes and **never offer templates**; `usesSaved`
  keeps working on the existing `SavedComponent` path, so `check:stages` is unaffected. Clearing a stage additionally creates (or adds a
  variant to) a component template named after the stage save ("My Retriever"). Stages that use saved
  parts (`usesSaved`) keep working via the existing `SavedComponent` path.

### Migration

On first load, each existing `SavedComponent` in `aisd-progress-v1` is also copied into a component
template (one template per stage, one variant per saved component), in `createdAt` order. Any `my:<id>`
part inside is **rewritten to the matching `tpl:<templateId>:<variantId>`** (my call), so templates
nest and link like any other and export cleanly. The same mapping applies when a stage clear creates a
template. The progress store is left intact so the Path keeps working; legacy `Saved` (`my:*`) parts
are **hidden from the Sandbox and template palettes** (they remain in stages only), so nothing shows
twice. A migration marker in the templates store prevents re-copying.

### Export / import

JSON file `{ version: 1, templates: Template[] }`. Import adds templates with fresh ids when ids
collide, validates that every referenced part type exists (missing nested templates must be in the same
file), and reports what was skipped.

## Testing

- Extend `scripts/` checks (run in `npm run check`): a template variant built and embedded gives the
  same seeded report numbers as the inline graph; nested templates (A inside B inside C) run; the cycle
  guard rejects self-reference; variant swap keeps edges; export → import round-trips.
- `npm run check:stages` must still pass.

## Calls left to the builder

- Exact component split and file names under `src/ui/`.
- Visual details of the variant bar and template cards, within the notebook style.
- Exact metric set saved per variant.
- Whether `/templates/[id]` uses a query param or a nested segment for the variant.
