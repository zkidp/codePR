import path from 'node:path';
import { walkSource, readSafe } from './walk.js';

const PATTERNS = [
  { re: /(?:app|router|server|fastify)\.(get|post|put|delete|patch|options|head|all)\s*\(\s*['"`]([^'"`]+)['"`]/g, lang: 'express' },
  { re: /@(Get|Post|Put|Delete|Patch|Options|Head|All)\s*\(\s*['"`]([^'"`]+)['"`]/g, lang: 'nest' },
  { re: /@app\.route\s*\(\s*['"`]([^'"`]+)['"`](?:\s*,\s*methods\s*=\s*\[([^\]]+)\])?/g, lang: 'flask', flaskShape: true },
  { re: /path\s*\(\s*['"`]([^'"`]+)['"`]\s*,/g, lang: 'django', methodless: true },
  { re: /@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|RequestMapping)\s*\(\s*(?:value\s*=\s*)?['"`]([^'"`]+)['"`]/g, lang: 'spring' },
  { re: /(get|post|put|delete|patch)\s+['"`]([^'"`]+)['"`]/g, lang: 'rails' }
];

// Next.js App Router: file-level convention — route.ts/route.js in app/ directory
// exports HTTP method functions (export async function POST() {...}). The path is
// derived from the file's path within app/.
// Matches both forms:
//   export async function POST(req: NextRequest) { ... }
//   export const POST = handler;
//   export const POST = (req) => ...;
const NEXT_APP_ROUTER_METHOD_RE = /^\s*export\s+(?:(?:async\s+)?function\s+|const\s+|let\s+|var\s+)(GET|POST|PUT|DELETE|PATCH|OPTIONS|HEAD)\b/gm;
// Also: pages/api/* (Pages Router) — default export handler
const NEXT_PAGES_API_RE = /^\s*export\s+default\s+(?:async\s+)?(?:function|\([^)]*\)\s*=>)/m;

export function scanRoutes(repo) {
  const files = walkSource(repo);
  const found = [];
  for (const f of files) {
    const text = readSafe(f);
    for (const { re, lang, methodless, flaskShape } of PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        let method, p;
        if (methodless) { method = 'ANY'; p = m[1]; }
        else if (flaskShape) {
          p = m[1];
          method = m[2] ? m[2].replace(/['"\s]/g, '').split(',')[0].toUpperCase() : 'GET';
        } else { method = m[1].toUpperCase(); p = m[2]; }
        found.push({
          method: normalizeMethod(method, lang),
          path: p,
          file: path.relative(repo, f),
          lang
        });
      }
    }

    // Next.js App Router: route.ts/route.js with exported HTTP method functions.
    // The URL path is the file's path within an `app/` directory, stripping
    // route groups `(group)` and the trailing `route.{ts,js}`.
    const rel = path.relative(repo, f).split(path.sep).join('/');
    if (/(?:^|\/)route\.(?:t|j)sx?$/.test(rel) && /(?:^|\/)app\//.test(rel)) {
      const routePath = deriveNextAppPath(rel);
      NEXT_APP_ROUTER_METHOD_RE.lastIndex = 0;
      let m;
      while ((m = NEXT_APP_ROUTER_METHOD_RE.exec(text))) {
        found.push({
          method: m[1].toUpperCase(),
          path: routePath,
          file: rel,
          lang: 'next-app-router'
        });
      }
    }

    // Next.js Pages Router: pages/api/**/*.{ts,js} with default export handler.
    if (/(?:^|\/)pages\/api\//.test(rel) && /\.(?:t|j)sx?$/.test(rel) && !/\.test\./.test(rel)) {
      if (NEXT_PAGES_API_RE.test(text)) {
        const routePath = derivePagesApiPath(rel);
        found.push({
          method: 'ANY',
          path: routePath,
          file: rel,
          lang: 'next-pages-api'
        });
      }
    }
  }
  return dedup(found, r => `${r.method} ${r.path}`);
}

// app/(dashboard)/api/foo/route.ts → /api/foo
// app/api/[id]/route.ts            → /api/[id]
function deriveNextAppPath(rel) {
  let segs = rel.split('/');
  const appIdx = segs.lastIndexOf('app');
  if (appIdx < 0) return '/' + rel;
  segs = segs.slice(appIdx + 1);             // drop everything up to and incl. 'app'
  segs = segs.slice(0, -1);                  // drop trailing route.ts
  segs = segs.filter(s => !/^\(.+\)$/.test(s)); // drop route groups
  return '/' + segs.join('/');
}

// pages/api/foo/bar.ts  → /api/foo/bar
// pages/api/foo/[id].ts → /api/foo/[id]
function derivePagesApiPath(rel) {
  let segs = rel.split('/');
  const pagesIdx = segs.lastIndexOf('pages');
  if (pagesIdx < 0) return '/' + rel;
  segs = segs.slice(pagesIdx + 1);                              // drop up to and incl. 'pages'
  const last = segs[segs.length - 1].replace(/\.(t|j)sx?$/, ''); // strip ext
  segs[segs.length - 1] = last === 'index' ? '' : last;
  return '/' + segs.filter(Boolean).join('/');
}

function normalizeMethod(m, lang) {
  const map = { GETMAPPING: 'GET', POSTMAPPING: 'POST', PUTMAPPING: 'PUT', DELETEMAPPING: 'DELETE', PATCHMAPPING: 'PATCH', REQUESTMAPPING: 'ANY', ALL: 'ANY' };
  return (map[m] || m).toUpperCase();
}

function dedup(arr, keyFn) {
  const seen = new Set();
  return arr.filter(x => { const k = keyFn(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

export function diffRoutes(expected, actual) {
  if (!expected) return { matched: [], missing: [], extra: actual };
  const norm = (e) => `${(e.method || 'ANY').toUpperCase()} ${e.path}`;
  const expSet = new Map(expected.map(e => [norm(e), e]));
  const actSet = new Map(actual.map(a => [norm(a), a]));
  const matched = [], missing = [], extra = [];
  for (const [k, e] of expSet) {
    const hit = actSet.get(k);
    if (hit) matched.push({ ...e, file: hit.file });
    else missing.push(e);
  }
  for (const [k, a] of actSet) if (!expSet.has(k)) extra.push(a);
  return { matched, missing, extra };
}
