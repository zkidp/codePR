// Scan source files for import / require / from statements and build a
// directed graph of file → file dependencies. Supports JS/TS, Python, Go.
//
// Output shape:
//   {
//     nodes: [{ file, ext, dir, role }, ...],   // role inferred from path/pattern
//     edges: [{ from, to, kind }, ...]          // kind: 'import' | 'require' | 'dynamic'
//   }
//
// Path resolution: relative imports (./foo, ../bar) are resolved against the
// importing file; if the file extension is missing we probe common extensions.
// Bare imports (react, lodash) become edges to a synthetic node 'external:<pkg>'
// only if --include-external is set; otherwise they are dropped.

import fs from 'node:fs';
import path from 'node:path';
import { walkSource, readSafe } from './walk.js';

const JS_TS_EXTS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'];
const PROBE_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '/index.ts', '/index.tsx', '/index.js', '/index.mjs'];

// Regex banks — kept simple, line-by-line scan
const RE = {
  jsImport: /^\s*import\s+(?:[\w*{}\s,]+\s+from\s+)?['"]([^'"]+)['"]/,
  jsImportDyn: /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/,
  jsRequire: /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/,
  jsExport: /^\s*export\s+(?:[\w*{}\s,]+\s+)?from\s+['"]([^'"]+)['"]/,
  pyFrom: /^\s*from\s+([\w.]+)\s+import\s+/,
  pyImport: /^\s*import\s+([\w.]+)/,
  goImport: /^\s*"([^"]+)"\s*$/, // simplified: only inside import ( ... ) blocks
};

export function scanImports(repo, opts = {}) {
  const includeExternal = !!opts.includeExternal;
  const files = walkSource(repo, { maxFiles: opts.maxFiles || 5000 });
  const nodes = new Map(); // relPath → { file, ext, dir, role }
  const edges = [];

  for (const abs of files) {
    const rel = relPath(abs, repo);
    if (!nodes.has(rel)) nodes.set(rel, makeNode(rel));
    const text = readSafe(abs);
    const ext = path.extname(abs);
    const targets = extractTargets(text, ext);
    for (const { target, kind } of targets) {
      const resolved = resolveTarget(target, abs, repo);
      if (resolved) {
        const targetRel = relPath(resolved, repo);
        if (!nodes.has(targetRel)) nodes.set(targetRel, makeNode(targetRel));
        edges.push({ from: rel, to: targetRel, kind });
      } else if (includeExternal && !target.startsWith('.') && !target.startsWith('/')) {
        const pkg = bareName(target);
        const extKey = `external:${pkg}`;
        if (!nodes.has(extKey)) nodes.set(extKey, { file: extKey, ext: '', dir: 'external', role: 'external' });
        edges.push({ from: rel, to: extKey, kind });
      }
      // else: unresolvable (likely a missing file or unrecognized aliased module) — silently drop
    }
  }

  return {
    nodes: [...nodes.values()],
    edges: dedupEdges(edges)
  };
}

function relPath(abs, repo) {
  return path.relative(repo, abs).split(path.sep).join('/');
}

function makeNode(rel) {
  const ext = path.extname(rel);
  const dir = path.dirname(rel).split('/').filter(Boolean);
  return {
    file: rel,
    ext,
    dir: dir.join('/'),
    role: inferRole(rel)
  };
}

// Infer logical role from path conventions. Heuristic but useful for grouping.
function inferRole(rel) {
  const lower = rel.toLowerCase();
  if (/(^|\/)tests?\//.test(lower) || /\.(test|spec)\.[tj]sx?$/.test(lower)) return 'test';
  if (/(^|\/)routes?\//.test(lower) || /(\.|^)router\.[tj]sx?$/.test(lower)) return 'route';
  if (/(^|\/)controllers?\//.test(lower)) return 'controller';
  if (/(^|\/)handlers?\//.test(lower)) return 'handler';
  if (/(^|\/)middlewares?\//.test(lower) || /middleware\.[tj]sx?$/i.test(lower)) return 'middleware';
  if (/(^|\/)hooks?\//.test(lower) || /\/use[A-Z]\w*\.[tj]sx?$/.test(rel)) return 'hook';
  if (/(^|\/)models?\//.test(lower) || /(^|\/)entities\//.test(lower)) return 'model';
  if (/(^|\/)(schemas?|migrations?)\//.test(lower) || /\.prisma$/.test(lower)) return 'schema';
  if (/(^|\/)services?\//.test(lower)) return 'service';
  if (/(^|\/)(utils?|helpers?|lib)\//.test(lower)) return 'util';
  if (/(^|\/)(components?|views?|pages?|screens?)\//.test(lower)) return 'ui';
  if (/(^|\/)(api|endpoints?)\//.test(lower)) return 'api';
  if (/(^|\/)(stores?|reducers?|slices?)\//.test(lower)) return 'state';
  if (/(^|\/)(config|configs?)\//.test(lower) || /^config\./.test(path.basename(rel))) return 'config';
  if (/(^|\/)(bin|scripts?|cli)\//.test(lower)) return 'cli';
  return 'other';
}

function extractTargets(text, ext) {
  const out = [];
  if (JS_TS_EXTS.includes(ext)) {
    for (const line of text.split(/\r?\n/)) {
      let m;
      if ((m = line.match(RE.jsImport))) out.push({ target: m[1], kind: 'import' });
      else if ((m = line.match(RE.jsExport))) out.push({ target: m[1], kind: 'import' });
      // dynamic + require can appear anywhere on the line
      RE.jsImportDyn.lastIndex = 0;
      const dyn = line.match(RE.jsImportDyn);
      if (dyn) out.push({ target: dyn[1], kind: 'dynamic' });
      const req = line.match(RE.jsRequire);
      if (req) out.push({ target: req[1], kind: 'require' });
    }
  } else if (ext === '.py') {
    for (const line of text.split(/\r?\n/)) {
      let m;
      if ((m = line.match(RE.pyFrom))) out.push({ target: dottedToPath(m[1]), kind: 'import' });
      else if ((m = line.match(RE.pyImport))) out.push({ target: dottedToPath(m[1]), kind: 'import' });
    }
  } else if (ext === '.go') {
    // Very rough Go: pick up quoted strings inside import ( ... ) blocks.
    let inBlock = false;
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (/^import\s*\(/.test(trimmed)) { inBlock = true; continue; }
      if (inBlock && trimmed === ')') { inBlock = false; continue; }
      if (inBlock) {
        const m = trimmed.match(RE.goImport);
        if (m) out.push({ target: m[1], kind: 'import' });
      }
      // single-line: import "foo"
      const single = trimmed.match(/^import\s+"([^"]+)"/);
      if (single) out.push({ target: single[1], kind: 'import' });
    }
  }
  return out;
}

function dottedToPath(dotted) {
  return dotted.replace(/\./g, '/');
}

function bareName(target) {
  if (target.startsWith('@')) {
    // scoped package: @scope/name/...
    return target.split('/').slice(0, 2).join('/');
  }
  return target.split('/')[0];
}

function resolveTarget(target, fromAbs, repo) {
  if (!target.startsWith('.')) return null; // bare or absolute — leave for external handling
  const baseDir = path.dirname(fromAbs);
  const candidate = path.resolve(baseDir, target);
  // exact match
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  // probe extensions
  for (const ext of PROBE_EXTS) {
    const probe = candidate + ext;
    if (fs.existsSync(probe) && fs.statSync(probe).isFile()) return probe;
  }
  // probe dir/index
  if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
    for (const ext of ['/index.ts', '/index.tsx', '/index.js', '/index.mjs']) {
      const probe = candidate + ext;
      if (fs.existsSync(probe)) return probe;
    }
  }
  return null;
}

function dedupEdges(edges) {
  const seen = new Set();
  const out = [];
  for (const e of edges) {
    if (e.from === e.to) continue; // self-loop
    const key = `${e.from}|${e.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}
