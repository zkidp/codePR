// Take an import graph from scanner/imports.js and produce a project-level
// architecture diagram as Mermaid flowchart.
//
// Collapses file-level graph to either:
//   - 'directory' (default): one node per top-level dir, edges are aggregated
//   - 'role':                 one node per inferred role (route/handler/db/…)
//
// Applies audit overlay coloring when audit results from all PRDs are provided.
// Caps total nodes via maxNodes; smallest nodes (by file count) get merged
// into an 'other' bucket if exceeded.

import { scanImports } from '../scanner/imports.js';

const ROLE_LABEL = {
  route: 'Routes',
  controller: 'Controllers',
  handler: 'Handlers',
  middleware: 'Middleware',
  hook: 'Hooks',
  model: 'Models',
  schema: 'DB / Schema',
  service: 'Services',
  util: 'Utils',
  ui: 'UI',
  api: 'API',
  state: 'State',
  config: 'Config',
  cli: 'CLI',
  test: 'Tests',
  external: 'External',
  other: 'Other'
};

export function buildProjectArchitecture(repo, opts = {}) {
  const graph = scanImports(repo, { maxFiles: opts.maxFiles, includeExternal: !!opts.includeExternal });
  if (!graph.nodes.length) {
    return { empty: true, mermaid: '', summary: { fileCount: 0, edgeCount: 0 } };
  }

  const groupBy = opts.groupBy || 'directory';
  const skipTests = opts.skipTests !== false; // default skip
  const maxNodes = opts.maxNodes || 28;

  const fileNodes = skipTests
    ? graph.nodes.filter(n => n.role !== 'test')
    : graph.nodes;
  const fileEdges = skipTests
    ? graph.edges.filter(e => {
        const f = graph.nodes.find(n => n.file === e.from);
        const t = graph.nodes.find(n => n.file === e.to);
        return f?.role !== 'test' && t?.role !== 'test';
      })
    : graph.edges;

  const groups = groupBy === 'role' ? groupByRole(fileNodes) : groupByDirectory(fileNodes);
  const groupMap = new Map(groups.map(g => [g.id, g]));

  // Map every file to its group id for edge aggregation
  const fileToGroup = new Map();
  for (const g of groups) for (const f of g.files) fileToGroup.set(f.file, g.id);

  // Aggregate edges to group-level
  const groupEdges = new Map(); // 'from|to' → count
  for (const e of fileEdges) {
    const fromG = fileToGroup.get(e.from);
    const toG = fileToGroup.get(e.to);
    if (!fromG || !toG || fromG === toG) continue;
    const key = `${fromG}|${toG}`;
    groupEdges.set(key, (groupEdges.get(key) || 0) + 1);
  }

  // Apply maxNodes pruning: keep largest by file count, merge rest into 'other'
  let displayGroups = groups;
  if (groups.length > maxNodes) {
    const sorted = [...groups].sort((a, b) => b.files.length - a.files.length);
    const keep = sorted.slice(0, maxNodes - 1);
    const merge = sorted.slice(maxNodes - 1);
    const otherFiles = merge.flatMap(g => g.files);
    const otherGroup = {
      id: 'group_misc',
      label: `Other (${merge.length} groups)`,
      role: 'other',
      files: otherFiles
    };
    displayGroups = [...keep, otherGroup];
    // Remap merged group ids in edges
    const mergedIds = new Set(merge.map(g => g.id));
    const remapped = new Map();
    for (const [key, count] of groupEdges) {
      const [from, to] = key.split('|');
      const f = mergedIds.has(from) ? 'group_misc' : from;
      const t = mergedIds.has(to) ? 'group_misc' : to;
      if (f === t) continue;
      const newKey = `${f}|${t}`;
      remapped.set(newKey, (remapped.get(newKey) || 0) + count);
    }
    groupEdges.clear();
    for (const [k, v] of remapped) groupEdges.set(k, v);
  }

  // Audit overlay: compute per-group state from per-file audit info
  const groupStateMap = opts.audits ? computeGroupAuditStates(displayGroups, opts.audits) : new Map();

  const mermaid = renderMermaid(displayGroups, groupEdges, groupStateMap, groupBy);

  return {
    empty: false,
    mermaid,
    summary: {
      fileCount: fileNodes.length,
      edgeCount: fileEdges.length,
      groupCount: displayGroups.length,
      pruned: groups.length - displayGroups.length
    },
    groups: displayGroups.map(g => ({ id: g.id, label: g.label, role: g.role, fileCount: g.files.length })),
    rawNodeCount: graph.nodes.length
  };
}

function groupByDirectory(files) {
  // Use the first one or two path segments. Single segment for top-level dirs;
  // 'src/foo' uses two so we don't lump everything under 'src'.
  const groups = new Map();
  for (const f of files) {
    const segs = f.file.split('/').slice(0, -1);
    let key;
    if (!segs.length) key = '(root)';
    else if (segs[0] === 'src' || segs[0] === 'lib' || segs[0] === 'app') {
      key = segs.slice(0, 2).join('/') || segs[0];
    } else {
      key = segs[0];
    }
    if (!groups.has(key)) groups.set(key, {
      id: 'group_' + key.replace(/[^a-zA-Z0-9]/g, '_'),
      label: key,
      role: f.role,
      files: []
    });
    groups.get(key).files.push(f);
  }
  return [...groups.values()];
}

function groupByRole(files) {
  const groups = new Map();
  for (const f of files) {
    if (!groups.has(f.role)) groups.set(f.role, {
      id: 'group_' + f.role,
      label: ROLE_LABEL[f.role] || f.role,
      role: f.role,
      files: []
    });
    groups.get(f.role).files.push(f);
  }
  return [...groups.values()];
}

function computeGroupAuditStates(groups, audits) {
  // audits: [{ matched, missing, deviations, ... }]
  // For each group, infer state by checking if any matched/missing items
  // reference files in that group. Worst-state wins.
  const out = new Map();
  for (const g of groups) {
    let best = null; // 'ok' | 'missing' | 'deviation'
    const fileSet = new Set(g.files.map(f => f.file));
    for (const a of audits) {
      if (!a) continue;
      for (const cat of ['routes', 'handlers', 'hooks', 'db_models']) {
        const catData = a[cat];
        if (!catData) continue;
        for (const m of catData.matched || []) {
          if (m.file && fileSet.has(m.file)) {
            const state = m.deviation ? 'deviation' : 'ok';
            best = worse(best, state);
          }
        }
        for (const m of catData.missing || []) {
          // missing items have no actual file; if any of the group's files
          // contains a path hint that matches, flag as missing
          const refStr = typeof m.ref === 'string' ? m.ref : '';
          if (refStr && [...fileSet].some(f => refStr.includes(f) || f.includes(refStr.split(':')[0]))) {
            best = worse(best, 'missing');
          }
        }
      }
    }
    if (best) out.set(g.id, best);
  }
  return out;
}

function worse(a, b) {
  const rank = { missing: 3, deviation: 2, ok: 1 };
  if (!a) return b;
  if (!b) return a;
  return (rank[a] || 0) >= (rank[b] || 0) ? a : b;
}

function renderMermaid(groups, edges, stateMap, groupBy) {
  const lines = ['flowchart LR'];
  for (const g of groups) {
    const label = `${escapeLabel(g.label)}<br/><small>${g.files.length} files</small>`;
    lines.push(`  ${g.id}["${label}"]`);
  }
  for (const [key, count] of edges) {
    const [from, to] = key.split('|');
    if (count > 1) lines.push(`  ${from} -->|${count}| ${to}`);
    else lines.push(`  ${from} --> ${to}`);
  }
  // classDef for audit states (same palette as mermaid-merger.js)
  lines.push('  classDef mm-ok fill:#1c4d2c,stroke:#56d364,color:#fff;');
  lines.push('  classDef mm-missing fill:#4d1c22,stroke:#f85149,color:#fff;');
  lines.push('  classDef mm-deviation fill:#4d3a1c,stroke:#d29922,color:#fff;');
  for (const [id, state] of stateMap) {
    lines.push(`  class ${id} mm-${state};`);
  }
  return lines.join('\n');
}

function escapeLabel(s) {
  // Strip characters that break Mermaid label parsing.
  // Keep parentheses + brackets as-is when possible by entity-escaping; if that
  // leaves Mermaid confused, fall back to brackets-only replacement.
  return String(s)
    .replace(/"/g, '\'')
    .replace(/[[\]{}|]/g, ' ')
    .replace(/\(/g, '&#40;')
    .replace(/\)/g, '&#41;')
    .trim();
}
