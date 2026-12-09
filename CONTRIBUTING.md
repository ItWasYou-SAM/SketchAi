# Contributing to Sketch-AI

Thank you for helping. Sketch-AI teaches people how AI systems behave under real traffic, so every contribution has two jobs: work correctly, and **tell the truth about the numbers**. This guide covers both.

- [Ways to help](#ways-to-help)
- [Set up](#set-up)
- [Make a change](#make-a-change)
- [Checks to run](#checks-to-run)
- [Add or change a part](#add-or-change-a-part)
- [Keep the simulation honest and repeatable](#keep-the-simulation-honest-and-repeatable)
- [UI and writing](#ui-and-writing)
- [Open a pull request](#open-a-pull-request)
- [Report a bug or suggest an idea](#report-a-bug-or-suggest-an-idea)
- [License of contributions](#license-of-contributions)

---

## Ways to help

- **Better numbers.** Replace an estimate with a published benchmark or a documented figure, and cite it.
- **New parts.** A component, a variant in an existing family, or a whole RAG or agent pattern.
- **Sharper failure modes.** Make a part fail the way it really fails in production.
- **Learning material.** Stage hints, example templates, and clearer "how it is simulated" text.
- **Bug fixes, accessibility, mobile layout and docs.** Always welcome.

If a change is large (a new engine feature, a new stage, a redesign), open an issue first so we can agree on the approach before you spend time on it.

## Set up

You need **Node.js 20.9 or newer**, and **Google Chrome** if you want to run the end-to-end checks.

```bash
git clone https://github.com/ItWasYou-SAM/aisystemdesign.git sketch-ai
cd sketch-ai
npm install
npm run dev        # → http://localhost:3000
```

> [!IMPORTANT]
> This project runs on **Next.js 16**, which has breaking changes from older versions: APIs, conventions and file structure may differ from what you (or your AI assistant) remember. Before writing code that touches Next.js, read the relevant guide in `node_modules/next/dist/docs/` and heed its deprecation notices. `AGENTS.md` says the same for coding agents.

## Make a change

1. **Branch from `main`** with a short, descriptive name, such as `fault-injection` or `fix-breaker-cooldown`.
2. **Keep each pull request to one idea.** A new part and an unrelated restyle belong in separate pull requests.
3. **Write commits in the existing style:** a [Conventional Commits](https://www.conventionalcommits.org) type, an optional scope, and a plain-English summary of what the change does for people.

   ```
   feat(retrieval): fault injection for vector databases and embedders
   fix(canvas): pasted parts keep their wires
   style(parts): pastel window cards
   test(mobile): drop an unused variable
   docs: contribution guide
   ```

   Common types are `feat`, `fix`, `style`, `refactor`, `test`, `docs` and `chore`.

## Checks to run

Run these before you open a pull request:

```bash
npm run check      # type check + every headless check (a minute or two)
npm run lint       # oxlint
```

`npm run check` covers editing, layout, alignment, notes, export, fault injection, templates, the six Learn stages (each must stay passable, and each starter must still fail), a smoke run of every example, and a gradient check of the Model Lab's backpropagation.

**If you changed the UI**, also run the end-to-end checks against a running dev server:

```bash
npm run dev                                   # in one terminal
AISD_URL=http://localhost:3000 npm run check:e2e   # in another
```

They drive the real app in Chrome: templates, the lab, canvas feel, readable text on every page, phones and tablets, and layout at six widths. Some scripts default to other ports, so always set `AISD_URL`. A few also read `CHROME` if your Chrome lives somewhere other than `/usr/bin/google-chrome-stable`.

**If you added behaviour, add a check for it.** Checks live in `scripts/` as small, readable TypeScript files that print `PASS` / `FAIL` lines and exit non-zero on failure. `scripts/faults-check.ts` is a good model. Add new headless checks to the `check` script in `package.json`.

## Add or change a part

Every part is a `ComponentDef` (see `src/engine/types.ts`) living in `src/engine/components/`, listed in `COMPONENTS` in `src/engine/registry.ts`.

| Field | What it's for |
|---|---|
| `type`, `name`, `category`, `glyph` | Identity. `category` is one of the layers in `CATEGORIES` (`registry.ts`). |
| `family` | Set this when the part is an interchangeable variant of others (for example, vector databases), so people can swap it in place. |
| `blurb` | One sentence on the node card: what the part does. |
| `model` | **How it is simulated**, shown to users. Describe the actual formula or behaviour, including what you left out. |
| `failureModes` | How it breaks in production. Concrete beats generic. |
| `sources` | Where the numbers come from (see below). Reuse entries from `SRC` in `catalog.ts` when they fit. |
| `params` + `defaults` | Settings shown in the Inspector, each with a sensible default. Mark each number's origin with `prov`. Use a `group` entry to label a section of related settings. |
| `process(req, node, ctx)` | What happens to a request at this part. Return `{ kind: 'next' }` (optionally with a `port`), `{ kind: 'stop', status }`, or `{ kind: 'error', reason, retryable }`. |
| `prepare`, `onComplete`, `handleError`, `onCallSuccess` | Optional hooks for load-aware parts, caches and reliability parts. |

Inside `process`, use the helpers in `src/engine/util.ts`:

- `spend(req, ctx, node, ms, usd)` adds latency and cost and attributes them to this part.
- `bump(ctx, node.id, 'label')` counts an event; counters show in the Inspector and the report.
- `num`, `str` and `bool` read settings safely.

Most catalog parts don't need a hand-written `ComponentDef`. In `src/engine/components/layers.ts`, the `part({...})` helper builds one from a declared effect (`fx`: added latency, cost, tokens, error multipliers, step reliability, retries…) plus an optional `custom` function and `params`. Parts with `sidecar: true` sit beside the system and count toward Production Readiness through `ready` keys instead of changing requests.

If your part starts a **new family**, add it to `FAMILIES` in `registry.ts` (name and one-line blurb) and give it an icon in `BY_FAMILY` in `src/ui/icons.tsx`, so the parts panel can group and draw it.

If the part calls an outside service (an API, a database, a search index), consider giving it fault injection with `serviceFaultParams()`, `serviceFault()` and `serviceSlowdown()` from `src/engine/faults.ts`, so learners can watch it fail.

Before you finish, check that the new part:

- [ ] has a `model` text a learner can read and trust,
- [ ] tags every number with `prov` and lists `sources`,
- [ ] has realistic `failureModes`,
- [ ] behaves sensibly at its extremes (0, the minimum and maximum of every setting),
- [ ] doesn't change the results of designs that don't use it (see the next section).

## Add a starter or reference design

**Starters** are the runnable designs in the Templates gallery. Each is a `Template` in `src/engine/templates.ts` (a series can live in its own file, as `src/engine/ragArchitectures.ts` does): nodes, wires, an optional canvas note, a `theme`, a `level`, a one-line `lesson` and a short `tour`. A good tour step changes one setting and says what to watch. `scripts/smoke.ts` runs every starter, so check its output still looks sensible.

**Reference designs** too large for a starter are built by a script that writes an `.aisd` file and a share link (see `scripts/harness-design.ts` and `scripts/t3code-design.ts`). Base them on public material, say where it came from, and label estimated effects as estimates. Generated files under `media/` are not committed; the script recreates them.

## Keep the simulation honest and repeatable

These rules keep Sketch-AI worth learning from.

**Label every number's origin.** Each setting carries a `prov` tag, shown as a badge in the Inspector:

| `prov` | Use it for |
|---|---|
| `doc` | Published pricing, spec sheets, official documentation |
| `formula` | Exact arithmetic: memory, FLOPs, queueing theory |
| `benchmark` | Published measurements (papers, vendor benchmarks), cited in `sources` |
| `estimate` | Everything else: an honest, labelled guess |

An honest estimate is fine. A guess presented as a fact is not.

**Stay deterministic.** Reports are seeded: the same design and seed must always give identical numbers.

- Take all simulation randomness from `ctx.rng`. Never use `Math.random()` or the clock inside the simulation.
- **Don't consume random draws when your feature is switched off.** Every extra draw shifts the random sequence and changes every report that follows, even for designs that never use your feature. Check first, for example `if (rate <= 0) return null;` before `ctx.rng.chance(rate)`.
- To prove a change is inert by default, compare the stage and smoke output before and after your change:

  ```bash
  # a clean copy of main beside your working tree, sharing your node_modules
  git worktree add /tmp/sketch-ai-main main
  ln -s "$PWD/node_modules" /tmp/sketch-ai-main/node_modules
  (cd /tmp/sketch-ai-main && npx tsx scripts/curriculum-check.ts) > /tmp/before.txt
  npx tsx scripts/curriculum-check.ts > /tmp/after.txt
  diff /tmp/before.txt /tmp/after.txt && echo "identical"
  git worktree remove --force /tmp/sketch-ai-main
  ```

  Do the same with `scripts/smoke.ts` to cover every example design.

  If the output changes on purpose (you made a part more realistic), say so in the pull request and explain why.

**Keep both loops in step.** Requests are walked by `walk()` in `simulate.ts`, and again inside saved components and templates by `composite.ts`. Rules that apply around every step (timeouts, failing open, breaker accounting) belong in `src/engine/step.ts`, so both loops share them. Test new behaviour inside a template as well as inline.

**Keep the stages passable.** If `check:stages` reports a stage that can no longer be passed, or a starter that suddenly passes, fix the cause or adjust the stage's targets in `curriculum.ts`, and explain the change.

## UI and writing

- **The look is calm on purpose:** warm sand surfaces, soft 1px edges, one coral accent, Inter for text and JetBrains Mono for numbers. Reuse the existing CSS variables and components rather than adding new colours or fonts.
- **Accessibility isn't optional:** text contrast of 4.5:1 or better, visible focus rings, a label on every icon, keyboard alternatives to drag-and-drop, and respect for reduced motion.
- **Check small screens.** Parts of the app run on phones and tablets; `scripts/mobile-e2e.ts` and `scripts/layout-audit.ts` catch most regressions.
- **Write UI text plainly.** Short sentences, everyday words, and say what the user gets ("Answer without retrieved context"), not how it's built. Explain jargon the first time it appears, or link to where it's explained.

## Open a pull request

In the description, include:

- **what changed and why**, in a few sentences;
- **how you checked it:** the commands you ran and their results;
- **screenshots or a short recording** for any visible change;
- **sources** for any new or changed number;
- whether any **seeded results changed**, and why.

Keep the pull request focused, respond to review comments, and don't worry about getting everything perfect the first time. Review is a conversation.

## Report a bug or suggest an idea

Open an issue on GitHub. For a bug, include:

- what you did, what you expected and what happened instead;
- the design, if you can: use **Share → Save design file** and attach the `.aisd` file, or paste a share link;
- your browser and device;
- any errors from the browser console.

For a numbers question ("this latency looks wrong"), a source for the figure you expected is the most useful thing you can add.

## Be kind

Be respectful and patient, assume good intent, and keep criticism about the work, not the person. People here are learning, and that includes the maintainers.

## License of contributions

Sketch-AI is licensed under the [GNU Affero General Public License v3.0 or later](LICENSE). By contributing, you agree that your contribution is licensed under the same terms, and that you have the right to submit it.

If you include code or assets from elsewhere, make sure their license is compatible with the AGPL (MIT, BSD and Apache 2.0 are), keep their notices, and credit them in the README's acknowledgements.
