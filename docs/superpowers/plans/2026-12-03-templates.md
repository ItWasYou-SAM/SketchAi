# Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Templates workspace (new home page) where users build any component or whole system on the live canvas, keep many structural variants per template, and reuse templates — nested, linked, variant-swappable — inside larger designs.

**Architecture:** A pure engine module (`src/engine/templateModel.ts`) turns each template variant into a composite `ComponentDef` (type `tpl:<tid>:<vid>`, family `tpl:<tid>`) via the existing `compositeDef`, with cycle checks, dependency-ordered registration, legacy migration and JSON import/export. A persisted zustand store (`src/templates.ts`) holds templates. The existing `Designer` gains `mode: 'template'`; new pages list templates and host the editor; the Path moves to `/learn`.

**Tech Stack:** Next.js 16 (app router, async `params`), React 19, @xyflow/react 13, zustand 5 persist, TypeScript 7, tsx check scripts (no test framework — scripts `assert` and exit non-zero).

**Spec:** `docs/superpowers/specs/2026-12-03-templates-design.md`

## Global Constraints

- Read the relevant guide in `node_modules/next/dist/docs/` before writing routes (AGENTS.md). Follow `src/app/stage/[id]/page.tsx` for async `params`.
- No backend; persist with zustand `persist` under key `aisd-templates-v1`, `skipHydration: true`, like `src/progress.ts`.
- Do not change `aisd-progress-v1` shape; the Path and `npm run check:stages` must keep passing.
- Stages never offer templates. Legacy `my:*` parts are hidden from Sandbox and template palettes (stages only).
- Same design + seed ⇒ same numbers, including nested templates.
- Notebook look (`globals.css` classes: `sketch-card`, `btn`, `btn-primary`, `modal`, `modal-backdrop`, `field`, `muted`, `small`), visible focus, labelled icon buttons, no `window.confirm`/`alert`.
- Spec deviation (builder call): variants persist engine-shaped `SavedNode[]` + edges + notes, not React Flow `FlowNode`s, so the engine module stays UI-free.

## Review Focus

- Deleting a template (or variant) that other templates/designs use: dependants must show as broken ("missing part"), not crash the canvas or sim. → Task 2 test `missing dependency`.
- Importing a file whose templates reference ids already present locally: fresh ids, internal references remapped. → Task 2 test `import id collision`.
- Editing a template while a design using it is open in another tab/route: re-registration must not throw on next load. → Task 3 rehydrate order test via `registerAll` on shuffled input.
- A component template with nothing connected from In: saving must give a clear message, not an exception. → Task 2 test `no entry`.
- Template named the same as another: allowed; ids differ; palette groups by id. → Task 2 asserts distinct families for same-name templates.

---

### Task 1: Composite fidelity + nested-node flattening

**Files:**
- Modify: `src/engine/composite.ts`
- Modify: `src/engine/simulate.ts:384-420`, `src/engine/live.ts:265-266`, `src/engine/readiness.ts:17`, `src/engine/insights.ts:16`
- Test: `scripts/templates-check.ts` (create; add to `check` in `package.json`)

**Interfaces:**
- Produces: `SavedComponent` gains optional `type?: string`, `family?: string` (override `my:<id>` and family). `compositeDef(sc)` uses them when present.
- Produces: `innerNodes(type: string): { id: string; type: string; params: Params }[] | undefined` — the inner graph of a registered composite.
- Produces: `flattenNodes<T extends { id: string; type: string; params: Params }>(nodes: T[]): { id: string; type: string; params: Params }[]` — the nodes plus every nested composite's inner nodes (ids namespaced `<outer>/<inner>`), recursively.

- [ ] **Step 1: Write failing tests** in `scripts/templates-check.ts` (small `check(name, cond)` helper that records failures, prints ✓/✗, exits 1 on any failure):
  - `embedded equals inline`: take the `rag` stage reference build (via `buildStageGraph`/`toRunnable` as in `curriculum-check.ts`), package it with `packageComponent`, register, then build a design `traffic → <composite> → response`… compare against the inline design `traffic → (same inner nodes) → response` with `simulate(d, 42)`: assert equal `counts`, `latency.p99`, `costPer1k`, `quality` (stringified).
  - `self-hosted cost counted when nested`: design `traffic → composite(self-llm) → response` has `fixedMonthlyCost > 0` and equals inline.
  - `dangling inner output errors like inline`: composite whose inner `chunker` has no outgoing edge ⇒ `errorsByReason` has a key starting `no path from`.
  - `readiness sees nested parts`: composite containing `retry` ⇒ `readinessOf` `have` includes "Fallbacks & retries".
- [ ] **Step 2:** Run `npx tsx scripts/templates-check.ts` — expect FAILs.
- [ ] **Step 3: Implement.** In `compositeDef`: when the inner walk finds no outgoing edge, return `{kind:'stop', status:'ok'}` if the node `isSink`/`isModel` or `req.servedBy` is set, else `{kind:'error', reason:`no path from ${label} to a model`, retryable:false}` — mirroring `walk` in `simulate.ts`. Keep a module `Map<type, SavedComponent>` filled by `registerComposite`, cleared by `unregisterComposite`, backing `innerNodes`. Replace top-level-only loops with `flattenNodes(design.nodes)` in: fixed self-hosted cost (`simulate.ts` and `live.ts` snapshot), `readinessOf`, and the `self-llm` capacity loop in `insights.ts` (nodeStats are keyed by namespaced id already). In the composite `model` text, add: "An error no inner part handles leaves the template, so a retry placed before it re-runs the whole template."
- [ ] **Step 4:** Run `npx tsx scripts/templates-check.ts` and `npm run check:stages` — all PASS. If `embedded equals inline` differs only due to retry-crossing-boundary, pick a reference build without a retry before the boundary and note it in the test.
- [ ] **Step 5:** Commit `feat(engine): composites run like inline graphs; count nested parts`.

### Task 2: Template model (engine, pure)

**Files:**
- Create: `src/engine/templateModel.ts`
- Test: `scripts/templates-check.ts`

**Interfaces:**
- Consumes: `compositeDef`, `registerComposite`, `unregisterComposite`, `SavedComponent`, `SavedNode` (Task 1); `IN_ID`, `OUT_ID` (`stageDesign.ts`); `REGISTRY`, `COMPONENTS`, `FAMILIES`.
- Produces:
  ```ts
  export interface TemplateVariant { id: string; name: string; notes?: string; nodes: SavedNode[]; edges: SavedComponent['edges']; annotations?: { x: number; y: number; text: string }[]; metrics: { label: string; value: string }[]; updatedAt: number }
  export interface Template { id: string; name: string; kind: 'component' | 'system'; category: Category; glyph: string; description?: string; origin?: string /* stageId when created by clearing a stage */; createdAt: number; updatedAt: number; defaultVariant: string; variants: TemplateVariant[] }
  export const variantType: (tid: string, vid: string) => string;      // `tpl:${tid}:${vid}`
  export const templateFamily: (tid: string) => string;                // `tpl:${tid}`
  export function parseVariantType(type: string): { tid: string; vid: string } | null;
  export function blankVariant(kind: Template['kind'], name: string): TemplateVariant; // component: in(traffic, test traffic) + out(stage-out); system: traffic + response
  export function toSaved(t: Template, v: TemplateVariant): SavedComponent; // throws Error('Connect In to your first part.') when no edge leaves the source
  export function referencedTemplates(v: TemplateVariant): Set<string>;   // tids of tpl:* nodes
  export function wouldCycle(all: Template[], tid: string, v: TemplateVariant): boolean;
  export function registerAll(all: Template[]): { broken: string[] };      // unregisters prior tpl:* defs, registers in dependency order, sets FAMILIES[tpl:tid]; variants whose deps are missing go in `broken` (variantType list) and are registered as a stub def that errors 'missing part'
  export function migrateLegacy(saved: SavedComponent[]): Template[];     // one template per stageId (name = first save's name, category/glyph from it), one variant per save, createdAt order, `my:<id>` refs rewritten to tpl types
  export function exportTemplates(all: Template[], ids?: string[]): string; // JSON {version:1, templates}; includes referenced templates transitively
  export function importTemplates(json: string, existing: Template[]): { added: Template[]; skipped: string[] }; // fresh ids on collision, remaps internal tpl refs, skips variants with unknown part types
  ```
  `toSaved`: source node = `in` (component) or the `isSource` node (system); excluded from inner nodes; `entry` = target of the edge leaving it; `type`/`family` overrides from Task 1; `name` = `${t.name} · ${v.name}`; `stageId: ''`.

- [ ] **Step 1: Write failing tests:** `variant type round-trip`; `toSaved component` (in→chunker→out ⇒ entry `chunker`, no `in` node); `no entry` throws the exact message; `system template runs` (traffic→api-llm→response template embedded after traffic in a design ⇒ `counts.ok > 0`); `nested A in B in C runs`; `cycle direct` and `cycle via B` ⇒ `wouldCycle` true, unrelated ⇒ false; `variants share family` and same-name templates ⇒ distinct families; `registerAll shuffled order` registers all; `missing dependency` ⇒ listed in `broken`, simulate doesn't throw; `migrate legacy` (two saves, RAG save containing `my:<retrieverId>`) ⇒ RAG variant references `tpl:<retrieverTid>:<vid>`; `export → import round-trip` deep-equal modulo ids; `import id collision` ⇒ new ids and remapped refs.
- [ ] **Step 2:** Run — FAIL (module missing).
- [ ] **Step 3:** Implement `templateModel.ts` with the signatures above. Dependency order: DFS over `referencedTemplates`.
- [ ] **Step 4:** Run `npx tsx scripts/templates-check.ts` — PASS.
- [ ] **Step 5:** Commit `feat(engine): template model with variants, nesting, migration, import/export`.

### Task 3: Templates store

**Files:**
- Create: `src/templates.ts`
- Modify: `src/progress.ts` (hydrate hook also hydrates templates after progress, since migration needs `saved`)

**Interfaces:**
- Consumes: everything Task 2 produces.
- Produces: `useTemplates` (zustand persist `aisd-templates-v1`) with state `{ hydrated: boolean; migrated: boolean; templates: Template[]; broken: string[] }` and actions:
  `create(input: { name: string; kind: Template['kind']; category: Category; from?: TemplateVariant }): Template`, `rename(tid, name)`, `setMeta(tid, patch: Partial<Pick<Template,'description'|'category'|'glyph'>>)`, `duplicate(tid): Template`, `remove(tid)`, `addVariant(tid, from?: TemplateVariant, name?: string): TemplateVariant`, `renameVariant(tid, vid, name)`, `removeVariant(tid, vid)` (refuses last variant), `setDefault(tid, vid)`, `saveVariant(tid, vid, patch: Pick<TemplateVariant,'nodes'|'edges'|'annotations'|'metrics'>): void` (throws `Error('A template cannot contain itself.')` when `wouldCycle`, rethrows `toSaved` errors), `importJson(json): { added: number; skipped: string[] }`.
  Every mutation calls `registerAll` and stores `broken`. `useHydrateTemplates(): boolean` rehydrates once, runs `migrateLegacy(useProgress saved)` if `!migrated`, registers, sets `hydrated`.
- Produces: `addStageTemplate(stageName: string, sc: SavedComponent): void` — append as variant to the template created for that stage (matched by `origin === stageId`) or create it.

- [ ] **Step 1:** Add to `scripts/templates-check.ts`: store-free test of `addStageTemplate`'s pure helper `appendStageVariant(all: Template[], stageId: string, name: string, sc: SavedComponent): Template[]` (export from `templateModel.ts`): first call creates, second appends a variant.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement helper + store. **Step 4:** Run checks + `npm run typecheck` — PASS.
- [ ] **Step 5:** Commit `feat: persisted templates store with legacy migration`.

### Task 4: Designer template mode

**Files:**
- Modify: `src/store.ts` (Mode, loaders), `src/ui/Designer.tsx` (`useMode`, panel choice), `src/ui/Library.tsx` (`useAvailable`, `useSiblings`, grouping), `src/ui/LiveNode.tsx` / `src/ui/Inspector.tsx` only where they special-case `Saved`/`stage`.
- Create: `src/ui/VariantBar.tsx`

**Interfaces:**
- Consumes: `useTemplates`, `TemplateVariant`, `parseVariantType`, `templateFamily`.
- Produces in `store.ts`: `Mode = 'sandbox' | 'stage' | 'template'`; state `editing: { tid: string; vid: string } | null`; `dirty: boolean`; `loadVariant(tid: string, vid: string): void` (variant → FlowNodes; `in`/`out` locked via existing `lock`; annotations → note nodes); `variantSnapshot(): Pick<TemplateVariant,'nodes'|'edges'|'annotations'|'metrics'>` (metrics from `snapshot.system`: accuracy, p99, $/hour, failing %, formatted with `src/ui/format.ts`). Any structural change sets `dirty`.
- Produces: `<Designer mode="template" tid vid />`; `<VariantBar />` (tabs per variant with dirty dot on current; buttons: Save, New variant (blank / duplicate current), Rename, Set default, Delete — delete uses an in-page confirm popover). Switching variant while dirty saves a draft first (store draft in `useTemplates` as `drafts: Record<variantType, …>`; Save clears it).

- [ ] **Step 1:** Palette rules (verify by `npm run typecheck` + manual run since UI): `useAvailable` in sandbox/template excludes `stage-out` except in template mode for component templates (already placed, so still hidden), excludes `my:*`, excludes the edited template's own family in template mode. `useSiblings`: for `tpl:` families return that template's variant defs; built-in rule unchanged. Library grouping: category `Saved` key becomes `templateFamily` grouping with template name; show only default variant in palette.
- [ ] **Step 2:** Implement store mode + loaders, Designer wiring (`mode === 'stage' ? <StagePanel/> : mode === 'template' ? <VariantBar/> : <Tour/>`), VariantBar.
- [ ] **Step 3:** `npm run typecheck && npm run lint` — PASS.
- [ ] **Step 4:** Commit `feat(ui): edit template variants on the live canvas`.

### Task 5: Pages, routes, nav, stage hook

**Files:**
- Create: `src/ui/TemplatesPage.tsx`, `src/ui/NewTemplateDialog.tsx`, `src/ui/TemplateEditor.tsx` (client; hydrates, resolves tid/vid, 404-style message if missing), `src/app/learn/page.tsx`, `src/app/templates/[id]/page.tsx`
- Modify: `src/app/page.tsx` (→ `TemplatesPage`), `src/ui/TopBar.tsx` (tabs: Templates `/` + `/templates*`, Sandbox, Learn `/learn` + `/stage*`, Model Lab, Library), `src/ui/PathPage.tsx` (links back to `/learn` where it said Path), `src/ui/StagePanel.tsx` (Celebrate "Back to the path" → `/learn`; on save call `addStageTemplate`), `src/app/globals.css` (template grid, variant bar)

**Interfaces:**
- Consumes: Tasks 3–4.
- `/templates/[id]` reads `?v=<vid>` (client `useSearchParams`, wrap in `Suspense` per Next 16 docs); no `generateStaticParams` (client-only data) — check docs for the right dynamic config.

- [ ] **Step 1:** Templates home: header (title, lede, New template, Import JSON via hidden file input, Export all), "Your templates" grid (card: glyph, name, kind, layer, N variants, default-variant metrics, edited date; actions Open, Rename, Duplicate, Export, Delete with in-page confirm), empty state, "Starters" section from `TEMPLATES` with "Use as a starting point" (system template from `materialize`). Broken variants show a "missing part" badge.
- [ ] **Step 2:** New template dialog: name, kind, layer (`CATEGORIES` minus Traffic), start from blank / starter / existing variant → `create`, navigate to editor.
- [ ] **Step 3:** Routes + nav + stage hook.
- [ ] **Step 4:** `npm run check && npm run lint && npm run build` — PASS.
- [ ] **Step 5:** Run the dev server and drive it (run skill / Chrome): create component template "My Retriever" with 2 variants, create system template using it, swap variant on the node, reload page — state persists, numbers change on swap. Fix what breaks.
- [ ] **Step 6:** Update README (Templates section, routes, structure), commit `feat: Templates workspace is the new home; Path moves to Learn`.
