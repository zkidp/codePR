import fs from 'node:fs';
import path from 'node:path';
import { paths, ensureCodeprDir } from '../paths.js';

// Asset registry. Each asset declares when it is *needed*; only needed ones
// get fetched and inlined into the report. This is the v0.5 size optimization.
const ASSETS = [
  { name: 'chart.js',                 url: 'https://cdn.jsdelivr.net/npm/chart.js@4',                                 need: 'always' },
  { name: 'luxon.js',                 url: 'https://cdn.jsdelivr.net/npm/luxon@3',                                    need: 'always' },
  { name: 'chartjs-adapter-luxon.js', url: 'https://cdn.jsdelivr.net/npm/chartjs-adapter-luxon@1',                    need: 'always' },
  { name: 'mermaid.min.js',           url: 'https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js',             need: 'mermaid' }
];

/**
 * Resolve which assets to inline based on the report's needs.
 *
 * @param {object} opts
 * @param {boolean} [opts.skipNetwork]  Skip fetch entirely
 * @param {boolean} [opts.hasMermaid]   Include mermaid runtime (default: true for back-compat)
 * @param {number}  [opts.maxAgeMs]     Cache TTL in ms (default 7 days)
 */
export async function inlineAssets(repo, opts = {}) {
  if (opts.skipNetwork) return { scripts: '', error: 'skipped (--no-network)', sizeKb: 0 };

  // Default: keep mermaid (preserves v0.4 behavior). Caller opts out when no mermaid is needed.
  const hasMermaid = opts.hasMermaid !== false;

  ensureCodeprDir(repo);
  const cacheDir = path.join(paths(repo).base, 'cache', 'assets');
  fs.mkdirSync(cacheDir, { recursive: true });

  const needed = ASSETS.filter(a => a.need === 'always' || (a.need === 'mermaid' && hasMermaid));

  const bundles = [];
  const detail = [];
  for (const a of needed) {
    const cachePath = path.join(cacheDir, a.name);
    let body = readIfFresh(cachePath, opts.maxAgeMs);
    if (!body) {
      try {
        body = await fetchText(a.url);
        fs.writeFileSync(cachePath, body);
      } catch (e) {
        return { scripts: '', error: `failed to fetch ${a.name}: ${e.message}`, sizeKb: 0 };
      }
    }
    bundles.push(body);
    detail.push({ name: a.name, sizeKb: Math.round(body.length / 1024) });
  }

  const script = bundles.map(b => `<script>${escapeScriptTag(b)}</script>`).join('\n');
  const sizeKb = Math.round(bundles.reduce((s, b) => s + b.length, 0) / 1024);
  const omittedMermaidKb = !hasMermaid ? approxMermaidSizeKb(cacheDir) : 0;

  return {
    scripts: script,
    sizeKb,
    omittedMermaidKb,
    detail
  };
}

function approxMermaidSizeKb(cacheDir) {
  const f = path.join(cacheDir, 'mermaid.min.js');
  if (!fs.existsSync(f)) return 0;
  return Math.round(fs.statSync(f).size / 1024);
}

function readIfFresh(file, maxAgeMs = 7 * 24 * 3600 * 1000) {
  if (!fs.existsSync(file)) return null;
  const stat = fs.statSync(file);
  if (Date.now() - stat.mtimeMs > maxAgeMs) return null;
  return fs.readFileSync(file, 'utf8');
}

async function fetchText(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return await res.text();
}

function escapeScriptTag(s) {
  return s.replace(/<\/script/gi, '<\\/script');
}
