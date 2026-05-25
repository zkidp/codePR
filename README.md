# codeForesight

> **Foresight for AI-driven development** — up-front token & effort estimation, design↔implementation diff, and self-contained HTML reports for [Claude Code](https://claude.com/claude-code) projects.

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A518-brightgreen.svg)](https://nodejs.org)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-plugin-purple.svg)](https://claude.com/claude-code)

While most Claude Code companion tools (ccusage, codeburn, TokenTracker, …)
look *backwards* at the tokens you've already spent, **codeForesight looks
forwards**: how many tokens / hours will this requirement cost, where are
we against that budget right now, and what was actually built vs. what was
designed?

---

## Why codeForesight

| Existing tools | What's missing | codeForesight |
|---|---|---|
| ccusage, tokscale, TokenTracker (~10 tools) — backward-looking token usage | No **up-front** estimation | 3-layer estimator (rules + history KNN/embedding + AI) gives a range *before* you start |
| claude-task-viewer, task-tracker-plugin — todo Kanban | No **PRD → reality** check | Scanner diffs declared components against actual code; tells you exactly what's missing |
| Claude HUD — context window monitor | No business-level progress | Token attribution per requirement + 5 charts (burnup / CFD / Gantt / calibration scatter / per-req burnup) |
| All of them — live dashboards only | No **shareable** artifact | One-shot self-contained HTML report (zero external deps, opens offline, drop into PR/email) |

## Three core capabilities

### 1. Up-front estimation (3-layer engine)

For every PRD you register, codeForesight produces a token range AND an
hours range **before development starts**, so you can sanity-check scope:

- **Layer 1 — Rules**: file/acceptance signal × complexity keyword multipliers
- **Layer 2 — History**: KNN over completed requirements; cosine similarity if `VOYAGE_API_KEY` / `OPENAI_API_KEY` set, falls back to tag+text Jaccard
- **Layer 3 — AI**: Claude Haiku gives a range with reasoning (if `ANTHROPIC_API_KEY` set)

Each layer is shown separately. The combined estimate uses min/max
fusion (conservative bounds) and updates a calibration scatter as
requirements complete.

### 2. Design ↔ Implementation diff

Declare expected components in PRD frontmatter:

```yaml
---
id: req-002
title: User login
expects:
  routes:
    - { method: POST, path: /api/auth/login }
  handlers:
    - src/handlers/auth.ts:loginHandler
  hooks:
    - src/middleware/withAuth.ts:withAuth
  db_models:
    - User
    - Session
---
```

A scanner greps the actual codebase (supports Express, NestJS, Spring,
Flask, Django, Rails, Fastify, Prisma, TypeORM, Sequelize, SQLAlchemy,
Mongoose, …) and tells you:

- ✅ Matched (declared + implemented)
- ❌ Missing (declared but not found) — with `scaffold` command to generate stubs
- ⚠️ Deviation (implemented but at a different location)

In reports, any Mermaid diagram in the PRD gets nodes colored by these states.

### 3. Self-contained HTML reports

```sh
codeforesight report req-001    # single requirement
codeforesight report --all      # whole project
```

Outputs `~3.8 MB` single HTML files with **zero external dependencies**.
Chart.js, Luxon, Mermaid runtime all inlined. Works offline, in a PR
comment, in an email, anywhere.

Contents:
1. Status summary (estimate vs actual)
2. AI-generated narrative (current state / gaps / next steps)
3. PRD with rendered Mermaid (status-colored)
4. Design↔Reality audit tables
5. Token burnup chart
6. Code snippets from implemented handlers (syntax-highlighted)
7. Project-level: cross-PRD merged architecture + CFD + Gantt + calibration scatter

## Demo

<video src="docs/demo.webm" controls width="800" loop muted autoplay>
  Your browser doesn't render WebM inline.
  <a href="docs/demo.webm">Download the 25-second demo</a>.
</video>

25-second walkthrough: open dashboard → click a requirement → see its
Design ↔ Reality audit → switch to Overview (4 live charts) → toggle
language and theme → open the self-contained HTML report.

## Screenshots

| Live dashboard — Overview (dark · zh) | Live dashboard — Overview (light · en) |
|---|---|
| ![Dashboard dark](docs/screenshots/01-dashboard-overview-dark.png) | ![Dashboard light](docs/screenshots/02-dashboard-overview-light-en.png) |

| Per-requirement Design ↔ Reality audit | HTML report — single requirement |
|---|---|
| ![Audit detail](docs/screenshots/03-dashboard-req-detail-audit.png) | ![Report single](docs/screenshots/04-report-single-req.png) |

| HTML report — project summary + AI narrative | HTML report — project Burnup with estimate envelope |
|---|---|
| ![Report project](docs/screenshots/06-report-project.png) | ![Report burnup](docs/screenshots/07-report-project-burnup.png) |

All dashboard views support live language (中 / EN) and theme (🌙 / ☀️) toggle
in the top-right; theme follows your Claude Code `~/.claude/settings.json` by
default. HTML reports are **self-contained single-file**: drop them into a
PR comment, email, wiki, or open offline — zero external `src=` deps.

## Quick start

```sh
# 1. Clone & install (no dependencies — pure Node ≥18)
git clone https://github.com/zkidp/codePR.git codeforesight
cd codeforesight

# 2. Enable as a Claude Code plugin
# Add .claude-plugin/plugin.json to your CC plugins (see Claude Code docs)

# 3. Write a PRD with frontmatter
cat > docs/prd/001-hello.md <<'MD'
---
id: req-001
title: Add /hello endpoint
tags: [backend]
expects:
  routes:
    - { method: GET, path: /hello }
  handlers:
    - src/handlers/hello.ts:helloHandler
---
# Hello endpoint
- [ ] Return 200 with body "world"
MD

# 4. Register and estimate
codeforesight req add docs/prd/001-hello.md
codeforesight req active req-001

# 5. Work on it — Claude Code hooks attribute tokens automatically

# 6. Inspect
codeforesight audit req-001        # design ↔ reality
codeforesight progress             # dashboard at localhost:7878
codeforesight report req-001       # offline-capable HTML

# 7. Or see the dogfooded demo of codeForesight tracking itself
codeforesight seed-real
codeforesight report --all && open .codepr/reports/index.html
```

## Features

### Charts (built for AI dev, not classic Scrum)

- **Project Burnup** with estimate envelope — scope changes (revealed by audit) become visible, unlike burndown which hides them
- **Per-requirement Burnup** — actual cumulative tokens vs estimate band; line turns red on over-budget
- **Calibration Scatter** — actual vs estimated tokens for completed reqs, with ±50% tolerance band
- **Cumulative Flow Diagram (CFD)** — Backlog / In Progress / Done stacked area, peak-WIP warning
- **Gantt-lite** — actual duration bars overlaid on estimated upper-bound bars (no dependency graph)

### Snapshots & time travel

When a requirement transitions to `done`, the Stop hook automatically
archives the full project state to `.codepr/snapshots/<ISO>/`. Each
snapshot contains both an HTML report and a `data.json` that lets you
diff any two snapshots semantically.

```sh
codeforesight snapshot list
codeforesight diff 2026-05-10 2026-05-13
```

### Internationalization

Chinese (zh) + English (en) throughout: CLI output, dashboard UI, chart
labels, report sections, AI narrative prompts. ~200 keys per locale.

```sh
codeforesight --lang en req list                 # explicit
CODEFORESIGHT_LANG=en codeforesight req list     # via env
```

Reports embed both locales — a 中 / EN button in the top-right toggles
language live in the browser.

### Theme — follows Claude Code

Reads `~/.claude/settings.json` to default to your CC theme (dark / light
/ system). Reports embed both themes; a 🌙 / ☀️ button toggles live.
All charts re-read CSS variables on toggle.

### Slash commands

| Command | Purpose |
|---|---|
| `/req add\|list\|show\|done\|active\|rm` | Requirement CRUD |
| `/estimate <id>` | Re-run 3-layer estimator |
| `/audit <id>` | Design ↔ reality diff |
| `/scaffold <id>` | Generate stubs for missing items |
| `/sync` | Discover new PRDs |
| `/progress` | Launch dashboard |
| `/report <id>` or `/report --all` | Generate offline HTML report |

### CLI aliases

The binary is invokable as `codeforesight`, `cf`, or `codepr` (kept for
backwards compatibility).

## Architecture

### High-level flow

```mermaid
flowchart TB
  User([👤 Developer in Claude Code])

  subgraph Entry["🔌 Plugin entry points"]
    direction LR
    Slash["Slash commands<br/>/req /audit /report /progress ..."]
    Hooks["Lifecycle hooks<br/>SessionStart · UserPromptSubmit<br/>PostToolUse · Stop"]
    Skills["Proactive skills × 4<br/>estimate-first · audit-gap<br/>status-report · calibrate-check"]
    Statusline["Statusline"]
  end

  CLI["bin/codepr.js<br/>unified CLI core<br/>(codeforesight · cf · codepr)"]

  subgraph Logic["⚙️ Business logic — src/"]
    direction TB
    Parser["prd-parser<br/>frontmatter + mermaid + acceptance"]
    Estimator["estimator/<br/>3 layers: rules + history-KNN + AI<br/>+ Voyage/OpenAI embeddings"]
    Scanner["scanner/<br/>routes · handlers · hooks · db · diff<br/>7+ frameworks"]
    Charts["charts/timeseries<br/>burnup · CFD · gantt · calibration"]
    Report["report/<br/>generator · snapshots · mermaid-merger<br/>inline-assets · narrative · minimal-md"]
    I18n["i18n/<br/>zh + en, ~200 keys each"]
  end

  subgraph Store["📂 .codepr/ — local data layer"]
    direction LR
    Reqs[("requirements.json")]
    Events[("events.jsonl")]
    History[("history.jsonl")]
    Snaps[("snapshots/<ISO>/")]
    Cache[("cache/<br/>assets · narratives · embeddings")]
  end

  subgraph Out["📤 Human-facing outputs"]
    direction LR
    Dash["Live Dashboard<br/>localhost:7878<br/>SSE + fs.watch"]
    HTML["Self-contained HTML reports<br/>zero external deps, offline"]
    StatusOut["Statusline string<br/>📋 req-12 [████░░] 64% · 12.3k tok"]
  end

  User --> Slash
  User --> Hooks
  User -. matches intent .-> Skills

  Slash --> CLI
  Hooks --> CLI
  Skills -. suggests .-> CLI
  Statusline --> CLI

  CLI --> Parser
  CLI --> Estimator
  CLI --> Scanner
  CLI --> Charts
  CLI --> Report
  CLI --> I18n

  Parser --> Estimator
  Parser --> Scanner
  Scanner --> Report
  Charts --> Report

  Logic --> Store
  Store -. fs.watch + SSE push .-> Dash
  Report --> HTML
  Statusline --> StatusOut
```

Three things to notice:
1. **Skills are proactive** (dashed arrow): they're invoked by Claude when user intent matches, not by explicit command. Slash commands and hooks are explicit.
2. **All paths converge on `bin/codepr.js`** — every operation is auditable as a CLI invocation. No magic.
3. **Outputs flow from store** — once data is in `.codepr/`, the dashboard updates live via `fs.watch` + SSE, and reports are regenerated on demand. The store is the source of truth.

### Plug-in surface for AI clients (Claude Code today, more later)

```mermaid
flowchart LR
  CC([Claude Code]) -->|hooks + slash + statusline| Plugin
  CC -. intent matches .-> Sk[Skill]
  Sk -.-> Plugin
  Plugin[codeForesight plugin] --> Bin[bin/codepr.js]

  Future["🚧 v0.6+: MCP server<br/>(Claude Desktop, Cursor, Windsurf, ...)"]:::future
  Future -.-> Bin

  classDef future fill:transparent,stroke:#8b949e,stroke-dasharray:5 5,color:#8b949e
```

CC integration is the focus through v0.5. An MCP server (v0.6+) will expose the same `bin/codepr.js` to other AI clients with zero business-logic duplication.

### Data lifecycle for one requirement

```mermaid
sequenceDiagram
  participant U as User
  participant CC as Claude Code
  participant H as Hooks
  participant CLI as bin/codepr.js
  participant E as Estimator
  participant S as Scanner
  participant FS as .codepr/
  participant D as Dashboard

  U->>CC: writes docs/prd/001.md
  U->>CC: /req add docs/prd/001.md
  CC->>CLI: req add ...
  CLI->>E: estimate (rules + history + AI)
  E-->>CLI: token + hour range
  CLI->>FS: write requirements.json

  Note over U,CC: User starts building

  loop each tool call
    CC->>H: PostToolUse
    H->>CLI: increment actual.tokens
    CLI->>FS: append events.jsonl
    FS-->>D: fs.watch → SSE push
    D-->>U: live burnup update
  end

  U->>CC: /audit req-001
  CC->>CLI: audit
  CLI->>S: scan routes/handlers/...
  S-->>CLI: matched / missing / deviation
  CLI-->>U: terminal summary + colored architecture in dashboard

  Note over U: All acceptance items checked

  CC->>H: Stop
  H->>CLI: detect done
  CLI->>FS: append history.jsonl
  CLI->>FS: snapshot .codepr/snapshots/<ts>/
```

### File structure

```
codeForesight/
├── .claude-plugin/plugin.json
├── commands/                     # 7 slash commands
├── hooks/                        # SessionStart, UserPromptSubmit, PostToolUse, Stop
├── skills/                       # 4 proactive skills
│   ├── estimate-first/SKILL.md
│   ├── audit-gap/SKILL.md
│   ├── status-report/SKILL.md
│   └── calibrate-check/SKILL.md
├── src/
│   ├── store.js                  # .codepr/{requirements,events,history,config}
│   ├── prd-parser.js             # markdown + frontmatter + mermaid + acceptance
│   ├── jsonl-parser.js           # ~/.claude/projects/<repo>/<session>.jsonl
│   ├── estimator/                # rules, history (KNN), ai, combine, embeddings
│   ├── scanner/                  # routes, handlers, hooks, db, diff (7 frameworks)
│   ├── charts/                   # timeseries aggregation for all 5 charts
│   ├── report/                   # generator, snapshots, mermaid-merger, cc-settings, ...
│   ├── i18n/                     # zh + en locales (~200 keys each)
│   └── dashboard/                # http server + SSE + single-page UI
├── statusline.js
├── bin/codepr.js                 # CLI entrypoint
├── tests/                        # vitest unit + integration suite (105+ tests)
└── docs/
    ├── ARCHITECTURE.md           # deeper module-level diagrams
    ├── PROGRESS.md               # what's been built, version-by-version
    ├── ROADMAP.md                # what's next
    └── prd/                      # sample PRDs (codeForesight's own milestones)
```

Data lives at `<repo>/.codepr/` in your target project — JSONL / JSON
only, no database. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for
deeper module-level diagrams.

## Privacy & cost

- **All data is local.** JSONL transcripts, requirements, history,
  cache — everything under `<repo>/.codepr/`.
- **AI features are opt-in via env vars.** Without keys, codeForesight
  uses heuristic / rule-based fallbacks.
  - `ANTHROPIC_API_KEY` — AI estimation layer + AI narrative in reports
  - `VOYAGE_API_KEY` or `OPENAI_API_KEY` — semantic embeddings for history calibration
- **No telemetry, no phone-home.** Reports are static HTML.

## Status

**v0.5 — hardened + Marketplace-ready.** Adds live SSE dashboard,
4 proactive AI skills, auto-discovered project architecture, 168 tests
(unit + integration + Playwright e2e), GitHub Actions CI on Node 18+20
× Linux+Windows, and external validation on [Cal.com](docs/EXTERNAL-VALIDATION/cal-com.md)
(~30k stars, 936-file `apps/web` scanned in 214ms with 100% audit hit
after fixing 2 real scanner bugs uncovered by the exercise).

Per-requirement HTML reports dropped from ~3.9MB to ~330KB when the PRD
has no Mermaid blocks (-92%); reports with Mermaid stay self-contained
at ~3.9MB. Detailed changelog: [CHANGELOG.md](CHANGELOG.md). Roadmap:
[docs/ROADMAP.md](docs/ROADMAP.md).

The project dogfoods itself — `codeforesight seed-real` populates the
repo with codeForesight's own development milestones as requirements, so
you can immediately see a fully-realized example of all features.

## Contributing

PRs welcome. The codebase is intentionally dependency-free (pure Node
≥18, zero npm install needed) and uses plain ESM. Keep that constraint.

Before submitting:
1. `codeforesight seed-real && codeforesight report --all` should work
2. Run `node bin/codepr.js req list` and verify Chinese + English output via `--lang`
3. Make sure new user-facing strings have entries in both `src/i18n/locales/{zh,en}.json`

## License

MIT — see [LICENSE](LICENSE).
