import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { makeTempRepo, cleanupRepo, writeFile } from './helpers.js';
import { buildProjectArchitecture } from '../src/report/project-arch.js';

describe('buildProjectArchitecture', () => {
  let repo;
  beforeEach(() => { repo = makeTempRepo(); });
  afterEach(() => cleanupRepo(repo));

  it('returns empty when no source files', () => {
    const r = buildProjectArchitecture(repo);
    expect(r.empty).toBe(true);
  });

  it('groups files by top-level directory by default', () => {
    writeFile(repo, 'src/utils/a.js', `import './b.js';`);
    writeFile(repo, 'src/utils/b.js', '');
    writeFile(repo, 'lib/c.js', '');
    const r = buildProjectArchitecture(repo, { groupBy: 'directory' });
    expect(r.empty).toBe(false);
    const groupLabels = r.groups.map(g => g.label);
    expect(groupLabels).toEqual(expect.arrayContaining(['src/utils', 'lib']));
  });

  it('aggregates intra-directory edges by group, not by file', () => {
    writeFile(repo, 'src/a.js', `import './b.js';\nimport './c.js';`);
    writeFile(repo, 'src/b.js', `import './c.js';`);
    writeFile(repo, 'src/c.js', '');
    writeFile(repo, 'app/main.js', `import '../src/a.js';`);
    const r = buildProjectArchitecture(repo, { groupBy: 'directory' });
    // Cross-group edge: app → src
    expect(r.mermaid).toMatch(/group_app\s*-->.*group_src/);
    // Within src, edges are intra-group → not rendered at group level
  });

  it('groups by role when groupBy=role', () => {
    writeFile(repo, 'src/routes/auth.ts', 'export {};');
    writeFile(repo, 'src/handlers/login.ts', `import '../routes/auth';`);
    writeFile(repo, 'src/models/User.ts', 'export {};');
    const r = buildProjectArchitecture(repo, { groupBy: 'role' });
    const labels = r.groups.map(g => g.label).sort();
    expect(labels).toEqual(expect.arrayContaining(['Handlers', 'Models', 'Routes']));
  });

  it('skips tests by default and includes them when skipTests=false', () => {
    writeFile(repo, 'src/a.js', '');
    writeFile(repo, 'tests/a.test.js', 'import "../src/a.js";');
    const withSkip = buildProjectArchitecture(repo);
    expect(withSkip.groups.find(g => g.label.includes('test'))).toBeUndefined();

    const withoutSkip = buildProjectArchitecture(repo, { skipTests: false });
    expect(withoutSkip.groups.find(g => g.label.includes('test') || g.role === 'test')).toBeDefined();
  });

  it('prunes to maxNodes by merging smallest groups into "Other"', () => {
    for (let i = 0; i < 10; i++) {
      writeFile(repo, `dir${i}/a.js`, '');
    }
    const r = buildProjectArchitecture(repo, { maxNodes: 4 });
    expect(r.groups.length).toBe(4);
    const other = r.groups.find(g => g.label.startsWith('Other'));
    expect(other).toBeDefined();
    expect(r.summary.pruned).toBeGreaterThan(0);
  });

  it('emits classDef for audit-state coloring when audits provided', () => {
    writeFile(repo, 'src/handlers/auth.ts', 'export function login(){}');
    const audits = [{
      routes: { matched: [], missing: [] },
      handlers: {
        matched: [{ name: 'login', file: 'src/handlers/auth.ts' }],
        missing: []
      },
      hooks: { matched: [], missing: [] },
      db_models: { matched: [], missing: [] }
    }];
    const r = buildProjectArchitecture(repo, { audits });
    expect(r.mermaid).toContain('classDef mm-ok');
    // Should have at least one class assignment
    expect(r.mermaid).toMatch(/class group_\S+ mm-ok/);
  });

  it('preserves file count metadata per group', () => {
    writeFile(repo, 'src/a.js', '');
    writeFile(repo, 'src/b.js', '');
    writeFile(repo, 'src/c.js', '');
    const r = buildProjectArchitecture(repo);
    const srcGroup = r.groups.find(g => g.label === 'src');
    expect(srcGroup.fileCount).toBe(3);
    expect(r.mermaid).toContain('3 files');
  });

  it('renders edge weight when >1', () => {
    writeFile(repo, 'src/a.js', `import '../app/x.js';\nimport '../app/y.js';`);
    writeFile(repo, 'app/x.js', '');
    writeFile(repo, 'app/y.js', '');
    const r = buildProjectArchitecture(repo);
    // src → app should have weight 2
    expect(r.mermaid).toMatch(/group_src.*-->\|2\|.*group_app/);
  });
});
