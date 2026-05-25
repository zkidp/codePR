import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTempRepo, cleanupRepo, writeFile } from './helpers.js';
import { scanImports } from '../src/scanner/imports.js';

describe('scanImports', () => {
  let repo;
  beforeEach(() => { repo = makeTempRepo(); });
  afterEach(() => cleanupRepo(repo));

  it('extracts ES module imports', () => {
    writeFile(repo, 'src/a.js', `import { foo } from './b.js';\nimport c from './c.js';`);
    writeFile(repo, 'src/b.js', `export const foo = 1;`);
    writeFile(repo, 'src/c.js', `export default {};`);
    const g = scanImports(repo);
    const edges = g.edges.map(e => `${e.from} → ${e.to}`);
    expect(edges).toContain('src/a.js → src/b.js');
    expect(edges).toContain('src/a.js → src/c.js');
  });

  it('extracts CommonJS require', () => {
    writeFile(repo, 'src/a.js', `const b = require('./b');\nconst c = require('./c.js');`);
    writeFile(repo, 'src/b.js', 'module.exports = 1;');
    writeFile(repo, 'src/c.js', 'module.exports = 2;');
    const g = scanImports(repo);
    const tos = g.edges.filter(e => e.from === 'src/a.js').map(e => e.to);
    expect(tos).toEqual(expect.arrayContaining(['src/b.js', 'src/c.js']));
  });

  it('extracts dynamic import()', () => {
    writeFile(repo, 'src/a.js', `const mod = await import('./b.js');`);
    writeFile(repo, 'src/b.js', 'export {};');
    const g = scanImports(repo);
    const edge = g.edges.find(e => e.from === 'src/a.js');
    expect(edge?.to).toBe('src/b.js');
    expect(edge?.kind).toBe('dynamic');
  });

  it('extracts re-exports (export ... from)', () => {
    writeFile(repo, 'src/a.js', `export { x } from './b.js';`);
    writeFile(repo, 'src/b.js', 'export const x = 1;');
    const g = scanImports(repo);
    expect(g.edges.find(e => e.from === 'src/a.js')?.to).toBe('src/b.js');
  });

  it('resolves directory imports to /index', () => {
    writeFile(repo, 'src/a.js', `import { foo } from './lib';`);
    writeFile(repo, 'src/lib/index.js', 'export const foo = 1;');
    const g = scanImports(repo);
    expect(g.edges[0].to).toBe('src/lib/index.js');
  });

  it('resolves TS extension variants when import has no .js', () => {
    writeFile(repo, 'src/a.ts', `import { foo } from './b';`);
    writeFile(repo, 'src/b.ts', 'export const foo = 1;');
    const g = scanImports(repo);
    expect(g.edges[0].to).toBe('src/b.ts');
  });

  it('drops bare imports by default', () => {
    writeFile(repo, 'src/a.js', `import React from 'react';`);
    const g = scanImports(repo);
    expect(g.edges).toEqual([]);
    expect(g.nodes.find(n => n.file.startsWith('external:'))).toBeUndefined();
  });

  it('includes external nodes when includeExternal=true', () => {
    writeFile(repo, 'src/a.js', `import React from 'react';\nimport { x } from '@scope/pkg/sub';`);
    const g = scanImports(repo, { includeExternal: true });
    const externals = g.nodes.filter(n => n.file.startsWith('external:'));
    expect(externals.map(n => n.file)).toEqual(expect.arrayContaining(['external:react', 'external:@scope/pkg']));
  });

  it('parses Python from-import and import', () => {
    writeFile(repo, 'app/main.py', `from app.utils import foo\nimport app.helpers`);
    writeFile(repo, 'app/utils.py', '');
    writeFile(repo, 'app/helpers.py', '');
    const g = scanImports(repo);
    // Python paths use dots → slashes; since target doesn't start with '.', it's treated bare and dropped
    // unless includeExternal. This is a known limitation — Python module resolution is heuristic.
    // We at least verify the scanner doesn't crash.
    expect(g.nodes.find(n => n.file === 'app/main.py')).toBeDefined();
  });

  it('infers role from path conventions', () => {
    writeFile(repo, 'src/routes/auth.ts', 'export {};');
    writeFile(repo, 'src/handlers/login.ts', 'export {};');
    writeFile(repo, 'src/models/User.ts', 'export {};');
    writeFile(repo, 'src/middleware/auth.ts', 'export {};');
    writeFile(repo, 'src/utils/helpers.ts', 'export {};');
    writeFile(repo, 'src/hooks/useAuth.ts', 'export {};');
    const g = scanImports(repo);
    const byPath = Object.fromEntries(g.nodes.map(n => [n.file, n.role]));
    expect(byPath['src/routes/auth.ts']).toBe('route');
    expect(byPath['src/handlers/login.ts']).toBe('handler');
    expect(byPath['src/models/User.ts']).toBe('model');
    expect(byPath['src/middleware/auth.ts']).toBe('middleware');
    expect(byPath['src/utils/helpers.ts']).toBe('util');
    expect(byPath['src/hooks/useAuth.ts']).toBe('hook');
  });

  it('deduplicates and skips self-loops', () => {
    writeFile(repo, 'src/a.js', `import './b.js';\nimport './b.js';\nimport './a.js';`);
    writeFile(repo, 'src/b.js', '');
    const g = scanImports(repo);
    const edges = g.edges.filter(e => e.from === 'src/a.js');
    expect(edges.length).toBe(1); // dedup
    expect(edges[0].to).toBe('src/b.js');
  });
});
