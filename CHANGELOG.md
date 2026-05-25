# Changelog

All notable changes to codeForesight (`codepr` legacy alias) are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/).

## [0.5.0] — 2026-05-26

The "validation + ecosystem" release. v0.4 shipped feature-complete; v0.5
hardens it with tests, real-world validation, size optimization, and the
proactive AI skills + live SSE + auto-architecture features that make
codeForesight a genuine **AI assistant** rather than just a passive plugin.

### Added
- **Live SSE dashboard** — `/api/events` Server-Sent Events endpoint backed by
  `fs.watch` on `.codepr/`; dashboard refreshes within ~120ms of any hook write
  instead of 5-second polling
- **4 proactive skills** under `skills/<name>/SKILL.md` (Claude invokes them
  based on user intent, complementing explicit slash commands):
  - `estimate-first` — fires on "let's build X" / "新需求" → drafts PRD + 3-layer estimate
  - `audit-gap` — fires on "are we done?" / "什么没实现" → runs scanner + summarizes
  - `status-report` — fires on "give me a recap" / "项目进度" → HTML report or Markdown
  - `calibrate-check` — fires when estimator drifts → diagnoses + proposes tuning
- **Auto-discovered project architecture** — `codeforesight arch` scans the
  target project's import/require graph and renders it as a Mermaid flowchart
  grouped by directory or framework role, with audit-state coloring overlay
- **Cal.com external validation** — first real-world dogfood; 936 files
  scanned in 214ms; documented at `docs/EXTERNAL-VALIDATION/cal-com.md`
- **Next.js App Router + Pages Router route detection** (uncovered by Cal.com
  validation): supports both `export async function POST()` and
  `export const POST = handler` forms; derives URL path from `route.ts` file path
- **Test suite** — vitest unit + integration (149 tests) + Playwright e2e
  (8 tests for dashboard, language/theme toggles, SSE stream, chart canvases)
- **GitHub Actions CI** — Node 18+20 × Linux+Windows matrix, coverage job,
  separate e2e job with Playwright browser caching
- **`.claude-plugin/marketplace.json`** for Marketplace submission
- **7 screenshots** captured via Playwright at `docs/screenshots/`
- **CHANGELOG.md** (this file)

### Changed
- **`-92%` per-req report size when PRD has no Mermaid** (3925KB → 330KB
  for our `req-005` test). Asset inliner now declares per-asset `need`
  conditions; generator passes `hasMermaid` based on actual PRD content
- **Scanner ignore list** expanded: `coverage/`, `.nyc_output/`, `.cache/`
- **Mermaid label escape** preserves `(` and `)` via HTML entities (was
  stripping them, corrupting Next.js App Router route group names)

### Fixed
- Dashboard tab visibility — `main { display: grid }` was overriding the
  `[hidden]` attribute's default `display:none`; added catch-all
  `[hidden] { display: none !important; }` rule (caught by Playwright e2e)
- `auditCache` now busts on file change (was returning stale audit results
  after hooks modified `.codepr/` between dashboard polls)

### Test count
v0.4: 0 → v0.5: **168 tests** (149 unit + 9 integration + 8 e2e + 2 scanner-deep)

---

## [0.4.2] — earlier in 2026-05

- Auto-architecture scanner (`src/scanner/imports.js`) + renderer
  (`src/report/project-arch.js`) with directory/role grouping, edge
  aggregation, audit-state overlay, maxNodes pruning into "Other"
- Project HTML report's new "Project Architecture (auto-discovered)"
  section above the existing "Merged PRD Architecture"

## [0.4.1] — earlier in 2026-05

- Live SSE dashboard with `fs.watch`-driven push refresh
- 4 proactive skills (estimate-first, audit-gap, status-report, calibrate-check)
- Plugin manifest version bump; skill directory declared

## [0.4.0] — 2026-05-13

- **Rebrand**: codePR → codeForesight (CLI aliases keep `codepr` for compat)
- Project-level HTML reports (`codeforesight report --all`) with 4 inline
  charts (burnup / CFD / calibration / Gantt), AI-narrated project status,
  AI-merged Mermaid architecture from all PRDs, self-contained ~3.8MB
- Snapshots: Stop hook auto-archives full state to `.codepr/snapshots/<ISO>/`
- `codeforesight diff <ts1> <ts2>` structured comparison
- Embedding-based history calibration (Voyage AI / OpenAI, falls back to Jaccard)
- Internationalization (zh + en) throughout CLI, dashboard, charts, reports
- Theme support following CC `~/.claude/settings.json` (dark / light / system),
  with browser-side toggle persisted to `localStorage`
- 7 real codeForesight PRDs as dogfood (`seed-real` command)

## [0.3.0]

- Self-contained HTML reports per requirement with inlined Chart.js + Mermaid
- AI narrative section ("current state / gaps / next steps") with hash cache
- Mermaid block pre-rendering for offline viewing
- Code snippet extraction with light syntax highlighting
- `inline-assets.js` fetches + caches CDN scripts to `.codepr/cache/assets/`

## [0.2.0]

- 5-chart suite: project burnup with estimate envelope · single-req burnup ·
  calibration scatter · cumulative flow diagram · Gantt-lite
- Overview tab in dashboard, 5 stat cards with WIP warning

## [0.1.0]

- Foundation: plugin manifest, 6 slash commands, 4 lifecycle hooks
- Three-layer estimator (rules + history KNN + AI Claude)
- Scanner for 7+ frameworks (Express, NestJS, Spring, Flask, Django, Rails, Fastify)
- Web dashboard at `localhost:7878`, statusline integration
