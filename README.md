<p align="center">
  <img src="assets/readme/hero.png" width="100%" alt="Sketch-AI, with its cherry-blossom mark: design AI systems from real parts, send live traffic through them, and watch exactly where they break. Beside it, the Sandbox running the Production RAG assistant at 40 requests per second, showing p99 latency, spend and accuracy.">
</p>

<div align="center">

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![React Flow](https://img.shields.io/badge/React_Flow-13-FF0072?style=for-the-badge)](https://reactflow.dev)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-E8604C?style=for-the-badge)](LICENSE)

[See it run](#-see-it-run) ·
[Quick start](#-quick-start) ·
[Tour](#-a-tour-of-the-app) ·
[Break it on purpose](#-break-it-on-purpose) ·
[How it works](#-how-the-simulation-works) ·
[Contributing](CONTRIBUTING.md) ·
[License](#-license)

</div>

---

## 🎬 See it run

<p align="center">
  <img src="docs/preview.gif" alt="A production agent harness being built live in the Sketch-AI sandbox, with latency, cost and accuracy updating as parts are added" width="760" />
</p>

**[▶ Watch the 47-second film](media/deepseek-harness-cinematic.mp4)**: a DeepSeek agent goes from a single API call to a production-grade harness, built live in the app, with every number simulated.

---

## ✨ What it is

Everyone builds with LLMs. Almost no one gets to watch what happens when **real traffic hits their design**: the retriever that quietly misses one question in five, the agent whose context balloons until it gets rate-limited, the cache that answers the *wrong* question, the sandbox that wasn't there when a prompt injection landed.

**Sketch-AI is a system-design sketchbook that runs.** Wire parts together on a canvas and requests start flowing straight away. Each part shows its own latency, cost, accuracy, failures and attacks as they happen, and the slowest part turns red.

### Why it's different

- **🧩 240 real parts, not boxes.** 11 architecture layers and 66 families of interchangeable variants: vector databases, GraphRAG, MCP tools, ReAct loops, Firecracker sandboxes, guardrails, evals, Kubernetes runtimes and coding-agent control planes. Swap a variant in place and the wiring stays.
- **⚡ A live simulation.** Queues build and drain, circuit breakers trip and recover, autoscalers lag behind spikes, costs tick up. Push the load slider and watch the bottleneck light up.
- **📏 Numbers that cite their sources.** Every setting is tagged **documented** (published pricing, spec sheets), **exact formula** (KV cache, queueing, FLOPs), **published benchmark** (vLLM, Contextual Retrieval, Lost in the Middle…) or **estimate**, so you always know which is which.
- **💥 Failure drills.** Inject a slow model, a flaky vector database or a full provider outage, then watch retries, timeouts, circuit breakers and fallbacks react, and see what failing open costs in answer quality.
- **🎓 From scratch to production.** A six-stage path with real targets. Clear a stage, **save what you built**, and use it in the next stage as a single part.
- **🧠 A model lab.** Build an LLM, speech-to-text or text-to-speech model layer by layer, paste any Hugging Face `config.json`, and see its exact size, memory and speed on every GPU. A tiny transformer even trains live in your browser.

---

## 🚀 Quick start

You need **Node.js 20.9 or newer**.

```bash
git clone https://github.com/ItWasYou-SAM/aisystemdesign.git sketch-ai
cd sketch-ai
npm install
npm run dev            # → http://localhost:3000
```

The app opens in the **Sandbox**. Pick a starter such as *Production RAG assistant* and drag the load slider. Click any part to see its settings, what it does and where it fails. **Full report** runs a seeded simulation of 3,000+ requests and explains every failure.

Nothing needs an account or an API key. Everything runs in your browser, and your work is saved there too.

---

## 🧭 A tour of the app

<table>
<tr>
<td width="50%"><img src="docs/sandbox.jpg" alt="The sandbox" /><p align="center"><b>Sandbox</b>: every part unlocked, with a live load slider</p></td>
<td width="50%"><img src="docs/report.jpg" alt="The full report" /><p align="center"><b>Full report</b>: every percentile, cost line and failure cause</p></td>
</tr>
<tr>
<td width="50%"><img src="docs/path.jpg" alt="The learning path" /><p align="center"><b>Learn</b>: six stages, from scratch to production</p></td>
<td width="50%"><img src="docs/stage.jpg" alt="A stage" /><p align="center"><b>A stage</b>: fixed traffic, real targets, hints</p></td>
</tr>
<tr>
<td width="50%"><img src="docs/catalog.jpg" alt="The parts library" /><p align="center"><b>Library</b>: how each part is simulated and where it fails</p></td>
<td width="50%"><img src="docs/lab.jpg" alt="The model lab" /><p align="center"><b>Model Lab</b>: exact transformer arithmetic and live training</p></td>
</tr>
</table>

### 🚦 Starters: 21 designs that already run

Open **Templates** (`/templates`) for a gallery of starters grouped by theme (RAG, Agents, Serving, Reliability, Cost, Memory, Safety), each with a level, a one-line lesson and a short guided tour that changes one setting and tells you what to watch.

The **RAG series** builds the eight common RAG architectures, simplest first. Each adds one idea to the one before, and its tour switches that idea off so you can see what it buys and what it costs:

| # | Architecture | The idea it adds |
|:-:|---|---|
| 1 | Naive RAG | Embed the question, paste the top 5 chunks |
| 2 | Hybrid RAG | Keyword (BM25) + vector search, fused |
| 3 | Reranked RAG | Search wide (top 50), rerank to 5 |
| 4 | Multi-Query RAG | Rewrite the question several ways |
| 5 | Hierarchical RAG | Search section summaries, then chunks |
| 6 | Graph RAG | Walk a knowledge graph for chained facts |
| 7 | Corrective RAG | Grade results; fall back to the web |
| 8 | Agentic RAG | The model plans and repeats its searches |

### 🧩 Templates: design anything, keep every variant

Build any part, from one tuned retriever to a whole AI system, and save it as a template in the **Templates** gallery.

- **Components** sit between an **In** and an **Out** marker (In sends test traffic while you build). **Whole systems** run from user traffic to the response.
- **Variants:** a template holds as many full designs as you like. Duplicate one, change anything (add a reranker, swap the vector database) and save. Each variant keeps its numbers from a seeded report: accuracy or retrieval miss rate, p99 latency, cost per 1,000 requests, and failure rate.
- **Reuse:** your templates appear in the parts list of the Sandbox and of other templates. Drop one in as a single part and **switch its variant right on the node**; the wiring stays. Templates nest to any depth, and a template can never contain itself.
- **Linked, not copied:** edit a variant and every design that uses it updates. To freeze a version, duplicate it.
- **Portable:** export one template (with everything it uses) or all of them as JSON, and import them into another browser.

### 🏛️ Reference designs

Two large designs are built by script, as `.aisd` files plus a share link that opens them in the Sandbox:

- **Agentic harness** (`scripts/harness-design.ts`): a 60-part production agent harness, from the trust boundary through sandboxed tools to tests, review and evals.
- **T3 Code** (`scripts/t3code-design.ts`): a 36-part end-to-end architecture of the open-source coding-agent control plane, drawn from its public docs: event-sourced orchestration with an outbox, provider adapters for Claude Code, Codex and ACP agents, a git worktree and checkpoints per thread, remote pairing, and PR automation. The effects of its newer parts are labelled estimates.

```bash
npx tsx scripts/t3code-design.ts   # → media/t3code.aisd + media/t3code.url.txt
```

### 🗺️ The Learn path

```mermaid
flowchart LR
    A["① Retrieval<br/><sub>find the needle</sub>"] --> B["② Context<br/><sub>remember what matters</sub>"]
    B --> C["③ RAG<br/><sub>ground the model</sub>"]
    C --> D["④ Agent harness<br/><sub>tools · sandboxes · guards</sub>"]
    D --> E["⑤ Multi-model<br/><sub>routing · fallbacks · outages</sub>"]
    E --> F["⑥ Production<br/><sub>spikes · SLOs · readiness</sub>"]
    style A fill:#fff9c4,stroke:#2d2d2d,stroke-width:2px,color:#2d2d2d
    style B fill:#fff9c4,stroke:#2d2d2d,stroke-width:2px,color:#2d2d2d
    style C fill:#fff9c4,stroke:#2d2d2d,stroke-width:2px,color:#2d2d2d
    style D fill:#fff9c4,stroke:#2d2d2d,stroke-width:2px,color:#2d2d2d
    style E fill:#fff9c4,stroke:#2d2d2d,stroke-width:2px,color:#2d2d2d
    style F fill:#ff4d4d,stroke:#2d2d2d,stroke-width:2px,color:#ffffff
```

| # | Stage | You wire | You must hit | You save |
|:-:|---|---|---|---|
| 1 | **Retrieval** | chunkers, embedders, vector databases, BM25 / SPLADE, fusion, rerankers | miss ≤ 5% · p99 ≤ 250 ms | *My Retriever* |
| 2 | **Context** | windows, budgets, summarizers, memory, compaction, prompt cache | context ≤ 3k tokens · loss ≤ 5% | *My Context Engine* |
| 3 | **RAG** | your parts + a model, knowledge graphs, web search, prompting | accuracy ≥ 86% | *My RAG* |
| 4 | **Harness** | agent loops, tools, sandboxes, guardrails, verification | breaches ≤ 0.05% · attacks ≤ 1% | *My Assistant* |
| 5 | **Multi-model** | routers, caches, retries, circuit breakers, fallbacks, *with a provider outage mid-run* | ≤ 1% failed · accuracy ≥ 82% | *My Gateway* |
| 6 | **Production** | everything, under 5× traffic spikes, attacks and SLOs | p99 ≤ 45 s · accuracy ≥ 82% · readiness ≥ 60% | *Shipped System* |

Every stage is **proven passable**. `npm run check:stages` builds a reference solution for each stage (each using the part saved in the stage before), checks that the naive starter fails, and removes key parts one at a time to prove they actually matter.

### 🧠 Model Lab

Five tabs, all running as arithmetic and a performance model. No weights are ever downloaded.

- **Atlas:** how each model family works and what makes it fast or slow: dense and mixture-of-experts LLMs, fast "System 1" and reasoning "System 2" models, speech-to-text (Whisper-style and CTC) and text-to-speech (codec language model + vocoder).
- **Design & run:** build an LLM, speech-to-text or text-to-speech model layer by layer. Parameters, FLOPs, weights and KV cache are exact (checked against published sizes); latency, tokens per second and real-time factor come from a roofline model of the GPU you pick, with its assumptions labelled and editable.
- **Connect:** chain speech → LLM → speech and see a latency waterfall from the moment the user stops talking to the first word of the reply, including the cost of thinking tokens.
- **Analyse:** paste any Hugging Face `config.json` (Llama, Mistral, Qwen, Mixtral, Gemma, Phi, Whisper…) or pick a published model, and see its size and how it runs on every GPU. What the arithmetic can't model (sliding windows, latent attention, quantization schemes) is listed, not hidden.
- **Train:** train a tiny transformer block live in your browser, with hand-written backpropagation.

---|---|
| **Atlas** | See how each model family works and what makes it fast or slow: dense and mixture-of-experts LLMs, fast "System 1" and reasoning "System 2" models, speech-to-text (Whisper-style and CTC) and text-to-speech (codec language model + vocoder). |
| **Design & run** | Build an LLM, speech-to-text or text-to-speech model layer by layer. Parameters, FLOPs, weights and KV cache are exact (checked against published sizes); latency, tokens per second and real-time factor come from a roofline model of the GPU you pick, with its assumptions labelled and editable. |
| **Connect** | Chain speech → LLM → speech and see a latency waterfall from the moment the user stops talking to the first word of the reply, including the cost of thinking tokens. |
| **Analyse** | Paste any Hugging Face `config.json` (Llama, Mistral, Qwen, Mixtral, Gemma, Phi, Whisper…) or pick a published model, and see its size and how it runs on every GPU. What the arithmetic can't model (sliding windows, latent attention, quantization schemes) is listed, not hidden. |
| **Train** | Train a tiny transformer block live in your browser, with hand-written backpropagation. |

---

## 💥 Break it on purpose

Production systems fail in ways diagrams never show. Sketch-AI lets you inject failures and watch your design respond, in the live canvas and in the full report.

- **Transient errors:** set *Baseline transient error rate* on an LLM, or *Transient error rate* on a Retriever, Vector Index, Embedder or Semantic Search. Retryable 429 / 503 errors fail requests unless a Retry node recovers them, at the cost of latency.
- **Degraded provider:** *Incident simulation → Degraded*. A steady 8% of calls fail, so the breaker and retries work all the time.
- **Slowdown:** *Incident simulation → Slowdown*. For the middle 20% of the run, calls get about 4× slower and some stall for seconds; p95 and p99 climb and some requests hit the client timeout.
- **Full outage:** *Incident simulation → Full outage*. Every call fails for the middle 20% of the run; circuit breakers trip, fail fast and recover after their cool-down.

Then try the defences:

- **Retry + Fallback + Circuit Breaker** retries with exponential backoff and jitter, trips a breaker under sustained failure, and fails over to whatever you wire to its *fallback* port.
- Its **Per-call timeout** abandons slow calls and retries them, turning a slowdown into retries instead of a long wait.
- **When it fails → Answer without retrieved context** lets a retrieval step *fail open*: users stay served, but knowledge questions are answered without their documents, and accuracy drops. That trade-off is the lesson.

> [!TIP]
> Give each dependency its own Retry node (one in front of retrieval, one in front of the model). A breaker judges only the calls behind it, so a model outage won't trip the breaker guarding your vector database. The *Resilient gateway (outage drill)* example is a good place to start.

In live mode, incidents repeat every two minutes, so you can watch the full cycle of failure, breaker and recovery.

---

## 🏗️ The parts catalog

<details>
<summary><b>11 layers · 66 families · 240 parts</b> (click to expand)</summary>
<br />

| Layer | What's inside |
|---|---|
| **1 · Model** | Claude and DeepSeek APIs, self-hosted vLLM / TGI / TensorRT-LLM / llama.cpp, sampling, tokenizers, reasoning effort, constrained decoding, speech and vision, SFT · LoRA · DPO · distillation · GRPO, gateways, routers |
| **2 · Prompt & context** | system prompts, templates, few-shot, chain-of-thought, structured output, parsers, compression, DSPy-style optimisation, context windows, summaries, prompt and semantic caches |
| **3 · Ingestion** | connectors, parsers, OCR, crawlers, deduplication, metadata, PII redaction, access-control tagging, 9 chunking strategies (fixed → contextual, late, proposition) |
| **4 · Retrieval** | embeddings (Matryoshka, binary, fine-tuned), Pinecone · Qdrant · Weaviate · pgvector · FAISS · Milvus, BM25, SPLADE, ColBERT, GraphRAG, rerankers, MMR, query rewriting and decomposition, 8 RAG patterns |
| **5 · Tools & agents** | ReAct · plan-and-execute · reflexion, MCP · code · web · browser · SQL tools, sub-agents, handoffs, A2A, memory, skills, human approval |
| **6 · Agent harness** | stopping criteria, rules files, hooks, sandboxes (Docker · gVisor · Firecracker · WASM), permissions, verification gates, review agents, durable workflows, coding-agent control planes (event-sourced orchestrator, outbox worker with spawn-id claims, provider adapters), git workspaces (worktree per thread, checkpoints, terminals, PR automation) |
| **7 · Safety** | input and output guardrails, moderation, spotlighting, DLP, schema validation, tool allow-lists, red-teaming, regulatory mapping, audit trails |
| **8 · Evaluation** | golden sets, LLM-as-judge, RAG and agent evals, regression suites, A/B tests, tracing, dashboards, drift, alerting |
| **9 · Serving** | REST / SSE / WebSocket / async jobs, auth, quotas, queues, retries and fallbacks, rate limiting, data residency, CI/CD |
| **10 · Product** | chat and voice UI, uploads, citations, profiles, integrations, billing, admin |
| **11 · Infrastructure** | Kubernetes workers with autoscaler lag, serverless with cold starts, GPU scheduling, spot capacity, remote access and pairing, multi-region failover, backups, infrastructure as code |

Parts in the request path change each simulated request. Operational parts (CI/CD, registries, backups…) sit **beside** the system: they don't pretend to change a single request, and count toward a six-pillar **Production Readiness** score instead.

</details>

---

## 🔬 How the simulation works

```mermaid
flowchart LR
    T["Traffic generator<br/><sub>sessions · Zipf intents · question types · attacks</sub>"] --> W["Walk the graph<br/><sub>each part: latency · cost · tokens · errors</sub>"]
    W --> M["Model call<br/><sub>roofline decode · queueing · prompt cache · rate limits</sub>"]
    M --> J["Judge the answer<br/><sub>retrieval · context · agent steps · attacks · sandbox</sub>"]
    J --> L["Live view<br/><sub>rolling windows · sparklines · bottleneck</sub>"]
    J --> R["Full report<br/><sub>seeded · deterministic</sub>"]
```

- **Serving physics from first principles.** Weight and KV-cache memory, bandwidth-bound decoding, PagedAttention versus naive allocation, continuous batching, tensor-parallel overhead, and queueing with real backlogs.
- **Question types that matter.** Traffic mixes direct lookups, multi-hop questions, corpus-wide questions ("what are the main themes?") and questions newer than your documents, so GraphRAG, web search and agentic retrieval have to earn their place.
- **Agents that compound.** Step reliability multiplies across steps; tools, sandboxes, durable retries and verification change it. A hijacked agent running code is either contained, or becomes a breach.
- **Reliability that behaves like the real thing.** Errors travel back to the nearest Retry node, backoff adds real latency, breakers count the calls they guard, and timeouts abandon slow calls.
- **Two engines, one model.** The canvas streams requests in simulated time; *Check targets* and *Full report* run a seeded Monte-Carlo simulation, so the same design and seed always give identical numbers.

---

## ⌨️ Canvas controls

<details>
<summary><b>Keyboard and mouse</b> (click to expand)</summary>
<br />

| Keys / gesture | Does |
|---|---|
| Two-finger scroll (mouse wheel) | Pan; Shift + wheel pans sideways |
| Pinch (Ctrl + scroll) | Zoom |
| Ctrl+Z · Ctrl+Shift+Z or Ctrl+Y | Undo · redo (a whole drag is one step) |
| Ctrl+C · Ctrl+X · Ctrl+V | Copy, cut or paste the selected parts and the wires between them |
| Ctrl+K | Search parts: type to filter, read what each part does, ↑ / ↓ and Enter to add it |
| Ctrl+A · Ctrl+D | Select every part · duplicate the selection |
| Drag a part | Snaps into line with nearby parts; hold Alt to place it freely |
| Shift+click · Shift+drag | Add to the selection · select with a box; two or more parts show the align bar |
| Double-click the canvas | Write a note there (double-click a note to edit it; Ctrl+Enter or Esc to finish) |
| Section button (bottom right) | Draw a named, coloured area; with parts selected it wraps them, and dragging it by its name moves them along |
| Delete / Backspace | Remove the selection |
| Esc · Space | Clear the selection · pause or resume the simulation |

Use ⌘ instead of Ctrl on a Mac. Keys typed into a text field stay in the field. On a phone or tablet, one finger pans and two fingers pinch to zoom; the parts drawer, settings and guide open over the canvas.

</details>

<details>
<summary><b>Saving, sharing and design files</b> (click to expand)</summary>
<br />

- **Autosave:** the Sandbox saves in your browser (`localStorage`). Each example keeps its own edits, a reload returns to the one you were on, and **Reset** (beside "Saved" in the breadcrumb) brings back the original. Learn stages and template edits are saved as drafts. Clearing site data removes them.
- **Share** (top of the canvas): **Copy share link** puts the whole design in the link itself (nothing is uploaded), **Download image** saves a sharp PNG, and **Save design file** / **Open design file** use `.aisd` files.
- **`.aisd` format:** plain JSON, `{ "format": "sketch-ai-design", "version": 1, "name", "savedAt", "design": { "nodes", "edges", "annotations" } }`, the same shape templates use. A share link is that file compressed into the address after `#d=`.
- Templates saved only in your own browser can't travel in a file or link yet; opening one elsewhere names the missing parts.

</details>

---

## 🛠️ Development

| Command | What it does |
|---|---|
| `npm run dev` | Start the app at http://localhost:3000 |
| `npm run check` | Type check plus every headless check: editing, layout, export, **fault injection**, templates, every stage passable, smoke runs of every example, and a gradient check |
| `npm run lint` | Lint with oxlint |
| `npm run check:stages` | Reference solution per stage, starter-fails check, and ablation lessons |
| `npm run check:templates` | Templates run like inline designs, nest, swap, migrate and round-trip |
| `npm run check:families` | Compare the variants inside each family on identical traffic |
| `npm run check:e2e` | Drive the real UI in Chrome: templates, lab, canvas feel, readable text, phones and tablets, layout at six widths |
| `npm run build` | Production build (every route prerendered) |

The end-to-end checks need a running dev server and Google Chrome. Point them at the server with `AISD_URL` (for example `AISD_URL=http://localhost:3000 npm run check:e2e`); a few accept a different Chrome binary through `CHROME`.

<details>
<summary><b>🗂️ Project structure</b></summary>
<br />

```
src/
├── app/                 routes: / (→ sandbox) · /sandbox · /templates · /templates/[id] · /learn · /stage/[id] · /lab · /library
├── engine/
│   ├── catalog.ts       models, GPUs, prices and sources
│   ├── components/      240 parts across 11 layers
│   ├── registry.ts      every part, family and category
│   ├── simulate.ts      seeded Monte-Carlo for reports
│   ├── live.ts          streaming simulation for the canvas
│   ├── faults.ts        fault injection: errors, slowdowns, outages
│   ├── step.ts          rules around every step: timeouts, failing open, breaker accounting
│   ├── composite.ts     saved sub-graphs that run as a single part
│   ├── templates.ts     the starter gallery (ragArchitectures.ts holds the RAG series)
│   ├── serving.ts       self-hosted serving physics
│   ├── templateModel.ts templates and variants: nesting, cycles, migration, import/export
│   ├── curriculum.ts    the six stages, targets and reference builds
│   └── readiness.ts     production-readiness pillars
├── lab/                 transformer arithmetic + a tiny network with hand-written backprop
└── ui/                  canvas, live nodes and wires, top bar, parts panel, inspector, stage panel, report
scripts/                 checks, end-to-end drivers, family comparisons, video and image pipelines
```

</details>

<details>
<summary><b>🎬 Rebuilding the film</b></summary>
<br />

The film is a **real screen recording** of the Sandbox: a scripted cursor types, clicks **+**, picks DeepSeek V4.1 Flash, edits settings and opens the report, then the recording is edited into a narrated cut. It needs the dev server on port **5317** and, for narration, [Piper](https://github.com/rhasspy/piper) in `.venv-tts` with the `en_US-ryan-high` voice in `.tts-voices/`.

```bash
npx next dev -p 5317
npm run video:cinematic     # capture → voice → edit  ⇒  media/deepseek-harness-cinematic.mp4
```

1. `scripts/video/capture.ts` records the session at 2× density, with an event log and each chapter's design.
2. `scripts/video/voice.py` narrates with Piper (offline neural text-to-speech).
3. `scripts/video/edit.ts` + `compositor.html` add speed ramps, a camera that follows the real clicks, spotlights, counters and word-by-word subtitles; callout numbers come from simulating each captured design.
4. `scripts/video/audio.py` synthesizes the score and sound design, ducked under the voice.

</details>

<details>
<summary><b>🚢 Deploying</b></summary>
<br />

- **Link previews:** set `NEXT_PUBLIC_SITE_URL` to the site's address so preview images get absolute URLs. Vercel provides this automatically.
- **Analytics:** turn on **Analytics** in the Vercel project dashboard. The `<Analytics />` component in `src/app/layout.tsx` then reports page views, with no cookies. Off Vercel, nothing is sent.
- **Preview card:** after a visual change, regenerate it with `AISD_URL=http://localhost:3000 npx tsx scripts/og-image.ts`.

</details>

---

## 🎨 Design

Calm and quiet on purpose, after [breakscale](https://breakscale.tech) and [well-structured-queries](https://well-structured-queries.vercel.app): a warm sand page, off-white cards, soft 1px edges, one coral accent, Inter for the interface and JetBrains Mono for numbers. Parts are pastel windows in their own colours, and handwriting is kept for notes on the canvas.

It's accessible underneath: text contrast of 4.5:1 or better, visible focus rings, keyboard alternatives to drag-and-drop, reduced-motion support, and a label on every icon.

---

## 🤝 Contributing

Contributions are welcome: new parts, better numbers, sharper failure modes, bug fixes and docs. Read **[CONTRIBUTING.md](CONTRIBUTING.md)** for how to set up, the checks to run, and how to add a part whose numbers people can trust.

## 📜 License

Sketch-AI is free software, licensed under the **[GNU Affero General Public License v3.0 or later](LICENSE)**.

You can use, study, change and share it. If you change it and let others use it over a network, for example as a hosted website, you must offer them the source code of your version under the same license.

Copyright © 2026 Sketch-AI contributors.

### Acknowledgements

The part search panel's layout is ported from the Search Modal in [VengeanceUI](https://github.com/Ashutoshx7/VengeanceUI) (MIT, © Ashutoshx7) and rebuilt in this project's own CSS.

<div align="center">
<br />
<sub>Built with care, one simulated request at a time.</sub>
</div>
