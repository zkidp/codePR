# codeForesight — Architecture Deep Dive

> Module-level architecture reference. For the high-level user flow, see
> the [README](../README.md#architecture).

This document walks through the system from four angles, in order of
zoom: ① component dependencies, ② data flow for the core use cases,
③ estimator internals, ④ scanner internals.

---

## ① Component dependencies (who imports whom)

```mermaid
flowchart TB
  classDef entry fill:#1f6feb,stroke:#58a6ff,color:#fff
  classDef core fill:#1c4d2c,stroke:#56d364,color:#fff
  classDef data fill:#4d3a1c,stroke:#d29922,color:#fff
  classDef out fill:#4d1c22,stroke:#f85149,color:#fff

  bin["bin/codepr.js"]:::entry
  hooks["hooks/*.js"]:::entry
  status["statusline.js"]:::entry
  server["src/dashboard/server.js"]:::entry

  store["store.js"]:::core
  paths["paths.js"]:::core
  prd["prd-parser.js"]:::core
  jsonl["jsonl-parser.js"]:::core

  i18n["i18n/"]:::core

  rules["estimator/rules.js"]:::core
  history["estimator/history.js"]:::core
  ai["estimator/ai.js"]:::core
  embeddings["estimator/embeddings.js"]:::core
  combine["estimator/combine.js"]:::core

  routes["scanner/routes.js"]:::core
  handlers["scanner/handlers.js"]:::core
  scHooks["scanner/hooks.js"]:::core
  db["scanner/db.js"]:::core
  walk["scanner/walk.js"]:::core
  diff["scanner/diff.js"]:::core

  charts["charts/timeseries.js"]:::core

  generator["report/generator.js"]:::core
  snapshots["report/snapshots.js"]:::core
  merger["report/mermaid-merger.js"]:::core
  inline["report/inline-assets.js"]:::core
  narrative["report/narrative.js"]:::core
  staticM["report/mermaid-static.js"]:::core
  snippets["report/snippets.js"]:::core
  ccsettings["report/cc-settings.js"]:::core
  md["report/minimal-md.js"]:::core

  ALL_CORE[("all core modules")]:::core

  store --> paths
  prd --> paths
  jsonl --> paths

  history --> store
  history --> embeddings
  embeddings --> paths
  combine --> rules
  combine --> history
  combine --> ai

  routes --> walk
  handlers --> walk
  scHooks --> walk
  db --> walk
  diff --> routes & handlers & scHooks & db

  charts --> store

  snapshots --> store
  snapshots --> paths
  inline --> paths
  narrative --> store
  narrative --> paths
  generator --> prd & diff & charts & combine & snapshots & merger & inline & narrative & staticM & snippets & md & ccsettings & i18n
  merger --> prd

  bin --> store & combine & diff & prd & i18n & generator & snapshots
  hooks --> store & generator & snapshots
  status --> store & paths
  server --> store & prd & diff & charts & i18n & ccsettings
```

Three implicit rules:
- **No back-edges from `core` to `entry`** — business logic doesn't know about CLI / hooks / server.
- **`store.js` is the only writer to `.codepr/`** — every other module that needs persistence imports `store` (or the snapshot/embedding/inline-asset modules that own their own subdir under `cache/` / `snapshots/`).
- **`generator.js` is a high fan-in orchestrator** — it pulls from almost every other core module. It contains no business logic itself, just composition.

---

## ② Data flow: registering a requirement, working on it, finishing it

This is the canonical user journey end-to-end.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant CC as Claude Code
  participant SL as Slash command
  participant H as Hooks
  participant CLI as bin/codepr.js
  participant E as estimator/combine
  participant Sc as scanner/diff
  participant G as report/generator
  participant FS as .codepr/
  participant SS as Snapshots
  participant D as Dashboard

  rect rgb(28, 77, 44)
    Note over U,FS: REGISTER + ESTIMATE
    U->>CC: write docs/prd/001.md
    U->>SL: /req add docs/prd/001.md
    SL->>CLI: req add ...
    CLI->>E: estimate(prd)
    E-->>CLI: { rules, history, ai } + combined
    CLI->>FS: write requirements.json
    FS-->>D: SSE push
  end

  rect rgb(31, 111, 235)
    Note over U,FS: BUILD
    U->>CC: /req active req-001
    loop each tool call
      CC->>H: PostToolUse(req-001, tokens)
      H->>FS: append events.jsonl
      H->>FS: increment requirements.json::actual
      FS-->>D: SSE push → live burnup updates
    end
  end

  rect rgb(77, 58, 28)
    Note over U,FS: AUDIT MIDWAY
    U->>SL: /audit req-001
    SL->>CLI: audit req-001
    CLI->>Sc: auditRequirement(prd, repo)
    Sc-->>CLI: { matched, missing, deviations }
    CLI-->>U: terminal summary
  end

  rect rgb(77, 28, 34)
    Note over U,SS: COMPLETE + ARCHIVE
    U->>CC: acceptance items all ✅
    CC->>H: Stop
    H->>FS: req.status = done; append history.jsonl
    H->>G: generateProjectReport (skipNetwork)
    G->>SS: archiveSnapshot(html)
    SS->>FS: snapshots/<ISO>/{index.html, data.json}
  end
```

The key event: when a requirement transitions to `done`, the **Stop hook**
fires the project report generator and archives a snapshot. This is what
makes `codeforesight diff` possible — every "done" moment in the project's
history is preserved as a comparable data snapshot.

---

## ③ Estimator internals — three layers, weighted fusion

```mermaid
flowchart LR
  subgraph In["Input"]
    PRD["PRD content<br/>+ frontmatter expects.*"]
  end

  subgraph Layers["src/estimator/"]
    direction TB
    L1["① rules.js<br/>file signal × complexity keyword multipliers"]
    L2["② history.js<br/>KNN over history.jsonl<br/>cosine if embedding API, else Jaccard"]
    L3["③ ai.js<br/>Claude Haiku given PRD + neighbors"]
    Combine["combine.js<br/>weights: rules .2 / history .4 / ai .4<br/>(.3/.7 if history cold-start)<br/>min/max fusion → conservative band"]
  end

  subgraph Out["Output"]
    Range["{ tokens: [lo, hi]<br/>  hours: [lo, hi]<br/>  confidence: 0–1<br/>  layers: { rules, history, ai } }"]
  end

  PRD --> L1
  PRD --> L2
  PRD --> L3
  L2 -.-> Cache[("cache/embeddings/")]
  L3 -.-> Anth["Anthropic API<br/>(optional)"]
  L1 --> Combine
  L2 --> Combine
  L3 --> Combine
  Combine --> Range
```

The **layered breakdown is preserved in the requirement object**, so the
dashboard's Estimate tab and the per-req HTML report can show every
layer separately. When the user asks "why is the estimate so wide?", the
answer is always one click away.

Calibration loop: when a requirement finishes, the actual values get
written to `history.jsonl`. The next time `estimateByHistory()` runs, it
KNNs against this enriched history → estimates get better as you use
the tool more.

---

## ④ Scanner internals — design ↔ reality diff

```mermaid
flowchart TB
  subgraph Decl["PRD frontmatter declares"]
    direction LR
    DR[expects.routes]
    DH[expects.handlers]
    DK[expects.hooks]
    DM[expects.db_models]
  end

  subgraph Walk["scanner/walk.js"]
    direction TB
    W["walkSource — recurse codebase<br/>filter by extension,<br/>respect IGNORE list"]
  end

  subgraph Scan["scanner/*"]
    direction LR
    SR["routes.js<br/>regex bank<br/>(Express, NestJS, Spring,<br/>Flask, Django, Rails, Fastify)"]
    SH["handlers.js<br/>export pattern + Python def + Go func"]
    SK["hooks.js<br/>React useXxx + middleware"]
    SM["db.js<br/>Prisma · TypeORM · Sequelize<br/>SQLAlchemy · Django · Mongoose"]
  end

  subgraph Diff["scanner/diff.js"]
    direction TB
    D["For each category, compute:<br/>matched (declared ∩ actual)<br/>missing (declared − actual)<br/>deviation (matched at different location)"]
    Sum["summary {<br/>  matched, missing,<br/>  deviations, completion %<br/>}"]
  end

  subgraph Use["Downstream consumers"]
    direction LR
    CLI["bin/codepr.js audit"]
    Rep["report/generator<br/>(colored architecture diagram +<br/>4 audit tables in HTML report)"]
    Mer["report/mermaid-merger<br/>(applies worst-state across reqs)"]
  end

  DR --> D
  DH --> D
  DK --> D
  DM --> D
  W --> SR & SH & SK & SM
  SR --> D
  SH --> D
  SK --> D
  SM --> D
  D --> Sum
  Sum --> CLI & Rep & Mer
```

Each scanner module is independent (single regex bank + single
output shape `{ name, file, ... }`). Adding support for a new
framework = adding a regex to the relevant scanner. No diff or report
code needs to change.

`scaffold` reuses the same matching: any item in `diff.missing` becomes
a stub file at the declared path.

---

## ⑤ Real-time refresh path (SSE)

Added in v0.4.1. The dashboard goes from 5-second polling to event-driven
updates within ~120 ms of any hook writing to `.codepr/`.

```mermaid
sequenceDiagram
  participant H as Hooks
  participant FS as .codepr/
  participant W as fs.watch (in dashboard server)
  participant SSE as /api/events SSE
  participant B as Browser (EventSource)
  participant App as app.js

  H->>FS: write requirements.json / events.jsonl
  FS-->>W: change event
  W->>W: 120ms debounce (coalesce bursts)
  W->>SSE: broadcastEvent({type:'change'})
  SSE-->>B: data: {"type":"change",...}
  B->>App: onmessage
  App->>App: refreshAll() — re-fetch state + redraw charts

  Note over B,App: If SSE connection drops, app.js<br/>falls back to 5s polling and<br/>retries SSE every 5s
```

The implementation reuses the existing `loadRequirements()` /
`projectBurnup()` / etc. — SSE just **triggers** the same render path
that polling would. Zero code duplication.

---

## ⑥ Report generation pipeline

```mermaid
flowchart LR
  subgraph In["Inputs"]
    Req["one req OR all reqs"]
    PRD["docs/prd/*.md"]
    Hist["history.jsonl"]
    Evt["events.jsonl"]
  end

  subgraph Pipe["report/generator.js orchestration"]
    direction TB
    Parse["parsePRD"]
    Audit["auditRequirement"]
    Series["timeseries (burnup / cfd / gantt / calibration)"]
    Merge["mergeProjectArchitecture (--all only)"]
    Narr["buildNarrative (AI or heuristic)<br/>cached by content sha256"]
    Snips["extractSnippet (top 4 matched handlers)"]
    Tpl["template + i18n + theme injection"]
    Inline["inlineAssets (Chart.js + Luxon + Mermaid<br/>fetched once, cached 7 days)"]
  end

  Out["Single HTML file<br/>~1–4 MB<br/>zero external <script src=...><br/>opens offline"]

  Req --> Parse & Audit
  PRD --> Parse
  Parse --> Audit & Merge
  Audit --> Series
  Hist --> Series
  Evt --> Series
  Series --> Tpl
  Audit --> Snips
  Audit --> Narr
  Merge --> Tpl
  Narr --> Tpl
  Snips --> Tpl
  Tpl --> Inline
  Inline --> Out
```

The **inline-assets** step is the heart of "self-contained": Chart.js,
Luxon, the Luxon adapter, and Mermaid runtime are all fetched once per 7
days, cached at `.codepr/cache/assets/`, then embedded as inline
`<script>` blocks. The resulting HTML has zero external dependencies.

`narrative` caches per `(reqId, status, progress, tokens, prd-length,
audit-counts)` sha256 — so regenerating reports after a small change
(e.g. one extra acceptance check) hits cache and doesn't re-call the AI.

---

## Cross-references

- For "what's been built when" → [PROGRESS.md](PROGRESS.md)
- For "what's next" → [ROADMAP.md](ROADMAP.md)
- For "how to extend a scanner / add a chart / customize estimation" → the source is small; start at the module entry point and follow imports backwards.
