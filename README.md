<div align="center">

# ✏️ SKETCH-AI

### Design AI systems from real parts. Push live traffic through them. Watch exactly where they break.

<br />

![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![React Flow](https://img.shields.io/badge/React_Flow-13-FF0072?style=for-the-badge)
![Private](https://img.shields.io/badge/status-private_preview-ff4d4d?style=for-the-badge)

<br />

<img src="docs/preview.gif" alt="A production agent harness being built live in the sandbox" width="760" />

<br />
<br />

**[▶ Watch the 47-second film](media/deepseek-harness-cinematic.mp4)** — a DeepSeek agent goes from one API call to production-grade, built live in the app, every number simulated.

</div>

---

## ✨ What is this?

Everyone builds with LLMs. Almost no one gets to see what happens when **real traffic hits their design**: the retriever that quietly misses one question in five, the agent whose context balloons until it is rate-limited, the cache that answers the *wrong* question, the sandbox that wasn't there when a prompt injection landed.

**Sketch-AI is a system-design sketchbook that runs.** You wire components on a canvas, requests start flowing immediately, and the simulation shows you — node by node — latency, cost, accuracy, failures, attacks and the bottleneck.

<table>
<tr>
<td width="50%" valign="top">

### 🧩 235 real components
11 architecture layers, 64 families of interchangeable variants — vector DBs, GraphRAG, MCP tools, ReAct loops, Firecracker sandboxes, guardrails, evals, Kubernetes runtimes. Swap a variant in place; the wiring stays.

</td>
<td width="50%" valign="top">

### ⚡ Live simulation
Queues build and drain, circuit breakers trip and recover, autoscalers lag behind spikes, costs tick up. Push the load slider and watch the bottleneck light up in red.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 📏 Numbers that show their sources
Every parameter is tagged **documented** (published pricing, spec sheets), **exact formula** (KV cache, queueing, FLOPs), **published benchmark** (vLLM, Contextual Retrieval, Lost-in-the-Middle…) or **estimate** — and says which.

</td>
<td width="50%" valign="top">

### 🎓 Scratch → production
A six-stage path with real targets. Clear a stage, **save what you built**, and drop it into the next stage as a single part. Your retriever becomes part of your RAG; your RAG becomes part of your agent.

</td>
</tr>
</table>

---

## 🧩 Templates — design anything, keep every variant

The home page is your **template notebook**. Build any part, from one tuned retriever up to a whole AI system, on the live canvas and save it as a template:

- **Components** sit between an **In** and an **Out** marker (In carries test traffic while you build). **Whole systems** run from user traffic to the response.
- **Variants:** every template holds as many full designs as you like. *Duplicate* one, change anything (add a reranker, swap the vector DB), save. Each variant stores numbers from a seeded report (accuracy or retrieval miss, p99, $/1k requests, failing).
- **Reuse:** your templates appear in the palette of the Sandbox and of other templates. Drop one in as a single part and **swap its variant right on the node**; the wiring stays. Templates nest to any depth; a template can never contain itself.
- **Linked, not copied:** edit a variant and every design using it updates. To freeze a version, duplicate it.
- **Portable:** export one template (with everything it uses) or all of them as JSON; import into another browser.

Templates live in this browser (`localStorage`). Clearing a stage on the Learn path also saves your build as a variant of that stage's template.

## 🧠 Model Lab — see, design, run and connect models

Open **Model Lab** in the top bar. Five tabs:

- **Atlas** — how each model family works and what makes it fast or slow: dense and mixture-of-experts LLMs, fast “System 1” vs reasoning “System 2” models, speech-to-text (Whisper-style encoder-decoder and CTC) and text-to-speech (codec language model + vocoder).
- **Design & run** — build an LLM, ASR/STT or TTS model layer by layer. Parameters, FLOPs, weights and KV cache are exact arithmetic (checked against published sizes); latency, tokens/s and real-time factor come from a roofline model of the GPU you pick, with its efficiency assumptions editable and labelled. Save designs to reuse them.
- **Connect** — chain speech → LLM → speech and see a latency waterfall from the moment the user stops talking to the first word of the reply, including the cost of thinking tokens.
- **Analyse** — paste any Hugging Face `config.json` (Llama, Mistral, Qwen, Mixtral, Gemma, Phi, Whisper…) or pick a published model, and see its size and how it runs on every GPU. What the arithmetic can't model (sliding windows, latent attention, quantization schemes) is listed, not hidden.
- **Train** — a tiny transformer block trained live in your browser.

Nothing is downloaded: models are “run” as arithmetic and a performance model, not by loading weights.

## ⌨️ Canvas controls

| Keys / gesture | Does |
|---|---|
| Two-finger scroll (mouse wheel) | Pan; Shift+wheel pans sideways |
| Pinch (Ctrl+scroll) | Zoom |
| Ctrl+Z · Ctrl+Shift+Z or Ctrl+Y | Undo · redo (a whole drag is one step) |
| Ctrl+C · Ctrl+X · Ctrl+V | Copy, cut, paste the selected parts and the wires between them |
| Share button (top of the canvas) | **Copy share link** (the design rides in the link itself; nothing is uploaded), **Download image** (the whole design as a sharp PNG), **Save design file** (`.aisd`) or **Open design file** (opens in the Sandbox) |
| Ctrl+K | Search parts: type to filter, read what each part does, ↑/↓ and Enter to add it (or click the search bar under the live numbers) |
| Ctrl+A · Ctrl+D | Select every part · duplicate the selection |
| Drag a part | Snaps into line with nearby parts (red guide); hold Alt to place it freely |
| Shift+click · Shift+drag | Add to the selection · select with a box; two or more parts show the align bar |
| Double-click the canvas | Write a note there (double-click a note to edit it; Ctrl+Enter or Esc to finish) |
| Section button (bottom right) | Draw a named, coloured area; with parts selected it wraps them, and dragging it by its name moves them along |
| Delete / Backspace | Remove the selection |
| Esc · Space | Clear the selection · pause / resume the simulation |

A `.aisd` file is plain JSON: `{ "format": "sketch-ai-design", "version": 1, "name", "savedAt", "design": { "nodes", "edges", "annotations" } }`, the same shape templates save (parts with their settings and positions, wires, notes and sections). A share link is that file compressed into the address after `#d=`. Parts saved only in your own browser (your templates) can't travel in a file or link yet; opening one elsewhere names the missing parts.

The Sandbox autosaves in your browser (localStorage): each example keeps its own edits, a reload returns to the one you were on, and **Reset** (beside "Saved" in the breadcrumb) brings back the original. A design opened from a link or file is kept the same way. Learn stages and template edits were already saved as drafts. Clearing site data removes them; use **Save design file** to keep a copy elsewhere.

Use ⌘ instead of Ctrl on a Mac. Keys typed into a text field stay with the field.

On a phone or tablet, one finger pans and two fingers pinch to zoom. The parts drawer, part settings and the guide open over the canvas.

Sketch-AI has one calm light theme: warm sand surfaces, soft hairline edges and one coral accent.

## 🗺️ The path (Learn)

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
| 1 | **Retrieval** | chunkers, embedders, vector DBs, BM25 / SPLADE, fusion, rerankers | miss ≤ 5% · p99 ≤ 250 ms | *My Retriever* |
| 2 | **Context** | windows, budgets, summarizers, memory, compaction, prompt cache | context ≤ 3k tok · loss ≤ 5% | *My Context Engine* |
| 3 | **RAG** | your parts + a model, knowledge graphs, web search, prompting | accuracy ≥ 86% | *My RAG* |
| 4 | **Harness** | agent loops, tools, sandboxes, guardrails, verification | breaches ≤ 0.05% · attacks ≤ 1% | *My Assistant* |
| 5 | **Multi-model** | routers, caches, retries, circuit breakers, fallbacks — *with a provider outage mid-run* | ≤ 1% failed · accuracy ≥ 82% | *My Gateway* |
| 6 | **Production** | everything — under 5× spikes, attacks and SLOs | p99 ≤ 45 s · accuracy ≥ 82% · readiness ≥ 60% | *Shipped System* |

Every stage is **proven passable**: `npm run check:stages` builds a reference solution for each stage (each one using the component saved in the stage before), checks that the naive starter fails, and runs ablations to prove the key parts actually matter.

---

## 🏗️ The parts catalog

<details>
<summary><b>11 layers · 64 families · 235 parts</b> — click to expand</summary>
<br />

| Layer | What's inside |
|---|---|
| **1 · Model** | Claude & DeepSeek APIs, self-hosted vLLM/TGI/TensorRT/llama.cpp, sampling, tokenizers, reasoning effort, constrained decoding, ASR/TTS/vision, SFT · LoRA · DPO · distillation · GRPO, gateways, routers |
| **2 · Prompt & context** | system prompts, templates, few-shot, chain-of-thought, structured output, parsers, compression, DSPy-style optimisation, windows, summaries, prompt & semantic caches |
| **3 · Ingestion** | connectors, parsers, OCR, crawlers, dedup, metadata, PII redaction, ACL tagging, 9 chunking strategies (fixed → contextual, late, proposition) |
| **4 · Retrieval** | embeddings (Matryoshka, binary, fine-tuned), Pinecone · Qdrant · Weaviate · pgvector · FAISS · Milvus, BM25, SPLADE, ColBERT, GraphRAG, rerankers, MMR, query rewriting/decomposition, 8 RAG patterns |
| **5 · Tools & agents** | ReAct · plan-and-execute · reflexion, MCP · code · web · browser · SQL tools, sub-agents, handoffs, A2A, memory, skills, human approval |
| **6 · Agent harness** | stopping criteria, rules files, hooks, sandboxes (Docker · gVisor · Firecracker · WASM), permissions, verification gates, review agents, durable workflows |
| **7 · Safety** | input/output guardrails, moderation, spotlighting, DLP, schema validation, tool allow-lists, red-teaming, regulatory mapping, audit trails |
| **8 · Evaluation** | golden sets, LLM-as-judge, RAG & agent evals, regression suites, A/B tests, tracing, dashboards, drift, alerting |
| **9 · Serving** | REST / SSE / WebSocket / async jobs, auth, quotas, queues, retries & fallbacks, rate limiting, data residency, CI/CD |
| **10 · Product** | chat & voice UI, uploads, citations, profiles, integrations, billing, admin |
| **11 · Infrastructure** | Kubernetes workers with HPA lag, serverless with cold starts, GPU scheduling, spot capacity, multi-region failover, backups, IaC |

Parts in the request path change the simulated request. Operational parts (CI/CD, registries, backups…) are **sidecars**: they don't pretend to change a single request — they count toward a six-pillar **Production Readiness** score instead.

</details>

---

## 📸 A look around

<table>
<tr>
<td width="50%"><img src="docs/path.jpg" alt="The learning path" /><p align="center"><b>The path</b> — six comic panels, scratch to production</p></td>
<td width="50%"><img src="docs/stage.jpg" alt="A stage" /><p align="center"><b>A stage</b> — fixed traffic, real targets, hints</p></td>
</tr>
<tr>
<td width="50%"><img src="docs/sandbox.jpg" alt="The sandbox" /><p align="center"><b>Sandbox</b> — every part unlocked, live load slider</p></td>
<td width="50%"><img src="docs/report.jpg" alt="The full report" /><p align="center"><b>Full report</b> — seeded Monte-Carlo, every percentile & failure cause</p></td>
</tr>
<tr>
<td width="50%"><img src="docs/catalog.jpg" alt="The parts catalog" /><p align="center"><b>Catalog</b> — how each part is simulated & where it fails</p></td>
<td width="50%"><img src="docs/lab.jpg" alt="The model lab" /><p align="center"><b>Model Lab</b> — exact transformer arithmetic + live in-browser training</p></td>
</tr>
</table>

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

- **Serving physics from first principles.** Weights and KV-cache memory, bandwidth-bound decode, PagedAttention vs naïve allocation, continuous batching, tensor-parallel overhead, queueing with real backlog dynamics.
- **Question types that matter.** Traffic mixes direct lookups, multi-hop, corpus-wide ("main themes?") and fresh questions — so GraphRAG, web search and agentic retrieval measurably earn their place.
- **Agents that compound.** Step reliability multiplies across steps; tools, sandboxes, durable retries and verification change it. Hijacked agents running code either get contained — or become breaches.
- **Two engines, one model.** The canvas streams the component models in simulated time; *Check targets* and *Full report* run a seeded Monte-Carlo — same design + seed ⇒ identical numbers.

---

## 🚀 Quick start

```bash
npm install
npm run dev            # → http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run check` | types + template checks + every stage passable + starter smoke tests + gradient check |
| `npm run check:templates` | templates run like inline graphs, nest, swap, migrate and round-trip |
| `npm run check:e2e` | drives the real UI (set `AISD_URL`, default http://localhost:3000): templates, lab, canvas feel, readable text on every page, phones and tablets, layout at six widths |
| `npm run check:stages` | reference solution per stage, starter-fails check, ablation lessons |
| `npm run check:families` | compares variants inside a family on identical traffic |
| `npm run build` | production build (all routes prerendered) |

<details>
<summary><b>🎬 Rebuilding the film</b></summary>
<br />

The film is a **real screen recording** of the sandbox — a scripted cursor types, clicks **+**, picks DeepSeek V4.1 Flash, edits settings and opens the report — edited into a narrated cinematic cut. Needs the dev server on port **5317** and, for narration, [Piper](https://github.com/rhasspy/piper) in `.venv-tts` with the `en_US-ryan-high` voice in `.tts-voices/`.

```bash
npx next dev -p 5317
npm run video:cinematic     # capture → voice → edit  ⇒  media/deepseek-harness-cinematic.mp4
```

1. `scripts/video/capture.ts` — records the session at 2× density with an event log and each chapter's design
2. `scripts/video/voice.py` — narration with Piper (offline neural TTS)
3. `scripts/video/edit.ts` + `compositor.html` — speed ramps, spring camera following the real clicks, 3D staging, spotlights, flares, counters, word-by-word subtitles; callout numbers come from simulating each captured design
4. `scripts/video/audio.py` — synthesized score & sound design, ducked under the voice

</details>

---

### Deploying

- **Link previews:** set `NEXT_PUBLIC_SITE_URL` to the site's address so preview images get absolute URLs. This isn't needed on Vercel, which provides the address itself.
- **Analytics:** turn on **Analytics** in the Vercel project dashboard. The `<Analytics />` component in `src/app/layout.tsx` then reports page views, with no cookies. Off Vercel, nothing is sent.
- **Preview card:** after a visual change, regenerate it with `AISD_URL=http://localhost:3000 npx tsx scripts/og-image.ts`.

## 🗂️ Project structure

```
src/
├── app/                 routes: / (templates) · /templates/[id] · /sandbox · /learn · /stage/[id] · /lab · /library
├── engine/
│   ├── catalog.ts       models, GPUs, prices, sources
│   ├── serving.ts       self-hosted serving physics
│   ├── components/      235 parts across 11 layers
│   ├── composite.ts     saved sub-graphs that run as a single node
│   ├── templateModel.ts templates & variants: registration, nesting, cycles, migration, import/export
│   ├── curriculum.ts    the six stages, targets, reference builds
│   ├── live.ts          streaming simulation for the canvas
│   ├── simulate.ts      seeded Monte-Carlo for reports
│   └── readiness.ts     production-readiness pillars
├── lab/                 transformer arithmetic + a tiny network with hand-written backprop
└── ui/                  canvas, live nodes & edges, HUD, palette, inspector, stage panel, report
scripts/                 checks, family comparisons, video pipeline
```

---

## 🎨 Design

Calm and quiet on purpose, after [breakscale](https://breakscale.tech) and [well-structured-queries](https://well-structured-queries.vercel.app): a warm sand page, off-white cards, 1px soft edges, one coral accent, Inter for the interface and JetBrains Mono for numbers. Parts are pastel windows in their own colours; handwriting is kept for notes on the canvas. Accessible underneath: text at 4.5:1 or better, visible focus rings, keyboard alternatives to drag-and-drop, reduced-motion support, and every icon labelled.

The part search panel's layout is ported from the Search Modal in [VengeanceUI](https://github.com/Ashutoshx7/VengeanceUI) (MIT, © Ashutoshx7), rebuilt in this project's own CSS.

---

<div align="center">

<sub>Private preview · built with care</sub>

</div>
