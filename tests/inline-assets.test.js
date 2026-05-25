import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeTempRepo, cleanupRepo } from './helpers.js';
import { inlineAssets } from '../src/report/inline-assets.js';

describe('inlineAssets', () => {
  let repo;
  beforeEach(() => { repo = makeTempRepo(); });
  afterEach(() => {
    cleanupRepo(repo);
    vi.unstubAllGlobals();
  });

  function mockFetchOK(body = 'mock asset content') {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200 })));
  }

  it('skips network when skipNetwork=true', async () => {
    const r = await inlineAssets(repo, { skipNetwork: true });
    expect(r.scripts).toBe('');
    expect(r.error).toMatch(/skipped/);
    expect(r.sizeKb).toBe(0);
  });

  it('inlines all 4 assets by default (mermaid included)', async () => {
    mockFetchOK('// mock');
    const r = await inlineAssets(repo);
    expect(r.scripts.split('</script>').length - 1).toBe(4);
    expect(r.detail.map(d => d.name)).toEqual(expect.arrayContaining([
      'chart.js', 'luxon.js', 'chartjs-adapter-luxon.js', 'mermaid.min.js'
    ]));
  });

  it('omits mermaid when hasMermaid=false', async () => {
    mockFetchOK('// mock');
    const r = await inlineAssets(repo, { hasMermaid: false });
    expect(r.scripts.split('</script>').length - 1).toBe(3); // 3 not 4
    expect(r.detail.map(d => d.name)).not.toContain('mermaid.min.js');
  });

  it('caches assets to .codepr/cache/assets/ — second call hits cache', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls++;
      return new Response('cached', { status: 200 });
    }));
    await inlineAssets(repo);
    const callsFirst = calls;
    await inlineAssets(repo); // should hit cache
    expect(calls).toBe(callsFirst); // no new fetches
    // Cache files exist
    const cacheDir = path.join(repo, '.codepr/cache/assets');
    expect(fs.existsSync(path.join(cacheDir, 'chart.js'))).toBe(true);
    expect(fs.existsSync(path.join(cacheDir, 'mermaid.min.js'))).toBe(true);
  });

  it('returns error info when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 500 })));
    const r = await inlineAssets(repo);
    expect(r.scripts).toBe('');
    expect(r.error).toMatch(/failed to fetch/);
  });

  it('escapes </script> in inlined content to avoid premature tag close', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('var s = "</script>"', { status: 200 })));
    const r = await inlineAssets(repo);
    // Original content with </script> should NOT appear unescaped in scripts
    // (otherwise browser would treat it as end of our outer <script>)
    expect(r.scripts).not.toContain('"</script>"');
    expect(r.scripts).toContain('<\\/script>');
  });

  it('reports omittedMermaidKb when mermaid skipped + cached', async () => {
    mockFetchOK('mock');
    // First call: populates cache
    await inlineAssets(repo, { hasMermaid: true });
    // Second call: opts out of mermaid, should report omitted size
    const r = await inlineAssets(repo, { hasMermaid: false });
    expect(r.omittedMermaidKb).toBeGreaterThanOrEqual(0);
  });
});
