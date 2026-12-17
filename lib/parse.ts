import YAML from 'yaml';
import { DOMAINS, NODE_TYPES } from './types';
import type { Domain, GEdge, GNode, NodeType, QueueItem, RawFile, Routine, Run, Workspace, EdgeKind } from './types';
import { FOLDER_ALIASES } from './domains';

/* ------------------------------------------------------------------ */
/* Frontmatter                                                          */
/* ------------------------------------------------------------------ */

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export function splitFrontmatter(content: string): { data: Record<string, unknown>; body: string; has: boolean; error?: string } {
  const m = content.match(FM_RE);
  if (!m) return { data: {}, body: content, has: false };
  try {
    const data = YAML.parse(m[1]) ?? {};
    return { data: typeof data === 'object' ? (data as Record<string, unknown>) : {}, body: content.slice(m[0].length), has: true };
  } catch (e) {
    return { data: {}, body: content.slice(m[0].length), has: true, error: (e as Error).message };
  }
}

/** Set a frontmatter key, preserving the rest of the block (comments included). */
export function setFrontmatterKey(content: string, key: string, value: unknown): string {
  const m = content.match(FM_RE);
  if (!m) {
    const doc = new YAML.Document({ [key]: value });
    return `---\n${doc.toString({ flowCollectionPadding: false }).trimEnd()}\n---\n\n${content}`;
  }
  const doc = YAML.parseDocument(m[1]);
  doc.set(key, value);
  const node = doc.get(key, true) as { flow?: boolean } | undefined;
  if (node && Array.isArray(value)) node.flow = true;
  return `---\n${doc.toString({ flowCollectionPadding: false }).trimEnd()}\n---\n${content.slice(m[0].length)}`;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'untitled';

const basename = (p: string) => p.split('/').pop() ?? p;
const stem = (p: string) => basename(p).replace(/\.[^.]+$/, '');
const dirname = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

function toIsoDate(v: unknown, fallbackMs: number): { iso: string; ms: number } {
  if (v instanceof Date && !isNaN(v.getTime())) return { iso: v.toISOString().slice(0, 10), ms: v.getTime() };
  if (typeof v === 'string') {
    const t = Date.parse(v);
    if (!isNaN(t)) return { iso: new Date(t).toISOString().slice(0, 10), ms: t };
  }
  const d = new Date(fallbackMs || Date.now());
  return { iso: d.toISOString().slice(0, 10), ms: d.getTime() };
}

const asStrArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : typeof v === 'string' && v.trim() ? v.split(',').map((s) => s.trim()) : [];

function inferType(path: string, fmType: unknown): NodeType {
  if (typeof fmType === 'string' && (NODE_TYPES as readonly string[]).includes(fmType)) return fmType as NodeType;
  const name = basename(path).toLowerCase();
  if (['claude.md', 'map.md', '_index.md', 'index.md', 'readme.md', 'agents.md'].includes(name)) return 'map-root';
  const lower = '/' + path.toLowerCase();
  if (/\/(logs?|journal|daily)\//.test(lower) || /\d{4}-\d{2}-\d{2}/.test(name)) return 'log';
  if (/\/(skills?|methods?|drills?|checklists?)\//.test(lower)) return 'skill';
  if (/\/projects?\//.test(lower)) return 'project';
  return 'note';
}

function inferDomain(path: string, fmDomain: unknown, folderMap: Record<string, Domain>): Domain {
  if (typeof fmDomain === 'string') {
    const d = fmDomain.toLowerCase().trim();
    if (d === 'core' || (DOMAINS as readonly string[]).includes(d)) return d as Domain;
    if (FOLDER_ALIASES[d]) return FOLDER_ALIASES[d];
  }
  const segs = path.split('/').slice(0, -1);
  for (const seg of segs) {
    const key = seg.toLowerCase();
    if (folderMap[seg]) return folderMap[seg];
    if (folderMap[key]) return folderMap[key];
    if (FOLDER_ALIASES[key]) return FOLDER_ALIASES[key];
  }
  return 'core';
}

const WIKILINK_RE = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
const MDLINK_RE = /\]\(([^)\s]+\.md)(?:#[^)]*)?\)/g;

/* ------------------------------------------------------------------ */
/* Workspace builder: pure function of the files                        */
/* ------------------------------------------------------------------ */

export function buildWorkspace(files: RawFile[]): Workspace {
  const problems: string[] = [];
  const nodes: GNode[] = [];
  const byId = new Map<string, GNode>();
  const byPath = new Map<string, GNode>();
  const aliases = new Map<string, string>(); // lowercased stem/title/path -> id

  // Optional shadow.yaml: { domains: { "<folder>": "<domain>" } }
  let folderMap: Record<string, Domain> = {};
  const cfg = files.find((f) => /^shadow\.ya?ml$/i.test(f.path));
  if (cfg) {
    try {
      const parsed = YAML.parse(cfg.content) ?? {};
      folderMap = (parsed.domains ?? {}) as Record<string, Domain>;
    } catch (e) {
      problems.push(`${cfg.path}: ${(e as Error).message}`);
    }
  }

  const mdFiles = files.filter((f) => f.path.toLowerCase().endsWith('.md'));
  const pending: { node: GNode; fmLinks: string[] }[] = [];

  for (const f of mdFiles) {
    const fm = splitFrontmatter(f.content);
    if (fm.error) problems.push(`${f.path}: frontmatter — ${fm.error}`);
    const d = fm.data;
    const isRootClaude = f.path.toLowerCase() === 'claude.md';
    let id = typeof d.id === 'string' && d.id.trim() ? d.id.trim() : isRootClaude ? 'claude-md' : slugify(stem(f.path) === '_index' || stem(f.path).toLowerCase() === 'index' ? dirname(f.path).split('/').pop() || 'index' : stem(f.path));
    if (byId.has(id)) {
      problems.push(`${f.path}: duplicate id "${id}" (also ${byId.get(id)!.path}); using path as id`);
      id = slugify(f.path.replace(/\.md$/i, ''));
    }
    const heading = fm.body.match(/^#\s+(.+)$/m)?.[1]?.trim();
    const title = typeof d.title === 'string' ? d.title : heading ?? stem(f.path);
    const firstPara = fm.body.replace(/^#.*$/gm, '').split(/\n\s*\n/).map((s) => s.trim()).find((s) => s && !s.startsWith('|') && !s.startsWith('-')) ?? '';
    const { iso, ms } = toIsoDate(d.updated ?? d.date, f.mtime);
    const node: GNode = {
      id,
      title,
      type: inferType(f.path, d.type),
      domain: inferDomain(f.path, d.domain, folderMap),
      path: f.path,
      summary: typeof d.summary === 'string' ? d.summary : firstPara.slice(0, 220),
      updated: iso,
      updatedMs: ms,
      tags: asStrArray(d.tags),
      status: typeof d.status === 'string' ? d.status : undefined,
      body: fm.body,
      hasFrontmatter: fm.has,
    };
    nodes.push(node);
    byId.set(id, node);
    byPath.set(f.path, node);
    aliases.set(id.toLowerCase(), id);
    aliases.set(stem(f.path).toLowerCase(), id);
    aliases.set(slugify(title), id);
    aliases.set(f.path.toLowerCase(), id);
    aliases.set(f.path.toLowerCase().replace(/\.md$/, ''), id);
    pending.push({ node, fmLinks: asStrArray(d.links) });
  }
  // Make sure a stem alias never shadows a real id.
  for (const n of nodes) aliases.set(n.id.toLowerCase(), n.id);

  const resolve = (ref: string, fromPath: string | null): string | null => {
    const r = ref.trim();
    const k = r.toLowerCase();
    if (aliases.has(k)) return aliases.get(k)!;
    if (aliases.has(slugify(r))) return aliases.get(slugify(r))!;
    if (fromPath && r.endsWith('.md')) {
      const parts = (dirname(fromPath) ? dirname(fromPath).split('/') : []).concat(r.split('/'));
      const out: string[] = [];
      for (const p of parts) {
        if (p === '..') out.pop();
        else if (p !== '.' && p) out.push(p);
      }
      const joined = out.join('/').toLowerCase();
      if (aliases.has(joined)) return aliases.get(joined)!;
    }
    return null;
  };

  const edges: GEdge[] = [];
  const edgeKeys = new Set<string>();
  const ghosts = new Map<string, GNode>();
  const addEdge = (source: string, target: string, kind: EdgeKind) => {
    if (source === target) return;
    const key = `${source}→${target}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ id: key, source, target, kind });
  };
  const ghostFor = (ref: string, from: GNode): string => {
    const gid = slugify(ref);
    if (!ghosts.has(gid) && !byId.has(gid)) {
      const g: GNode = {
        id: gid, title: ref, type: 'note', domain: from.domain, path: null,
        summary: `Referenced by ${from.path ?? from.id}, but no file exists.`,
        updated: from.updated, updatedMs: from.updatedMs, tags: [], body: '', hasFrontmatter: false, missing: true,
      };
      ghosts.set(gid, g);
    }
    return gid;
  };

  for (const { node, fmLinks } of pending) {
    for (const l of fmLinks) {
      const t = resolve(l, node.path);
      if (t) addEdge(node.id, t, 'frontmatter');
      else addEdge(node.id, ghostFor(l, node), 'broken');
    }
    const prose = node.body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    for (const m of prose.matchAll(WIKILINK_RE)) {
      const t = resolve(m[1], node.path);
      if (t) addEdge(node.id, t, 'wikilink');
      else addEdge(node.id, ghostFor(m[1], node), 'broken');
    }
    for (const m of prose.matchAll(MDLINK_RE)) {
      if (/^[a-z]+:\/\//i.test(m[1])) continue;
      const t = resolve(decodeURIComponent(m[1]), node.path);
      if (t) addEdge(node.id, t, 'mdlink');
    }
  }
  for (const g of ghosts.values()) {
    nodes.push(g);
    byId.set(g.id, g);
  }

  /* Pulse: routines, queue, runs ------------------------------------ */
  const routines = parseRoutines(files.find((f) => /^routines\.ya?ml$/i.test(f.path)), problems);
  const queue = parseList<QueueItem>(files.find((f) => /^pulse\/needs-human-check\.ya?ml$/i.test(f.path)), 'items', problems);
  const runs = parseList<Run>(files.find((f) => /^pulse\/runs\.ya?ml$/i.test(f.path)), 'runs', problems);

  const mdPaths = [...byPath.keys()];
  for (const r of routines) {
    const rid = `routine:${r.id}`;
    const touched = new Set<Domain>();
    const link = (p: string, kind: EdgeKind) => {
      if (p.includes('*')) return;
      const targets = p.endsWith('/') ? mdPaths.filter((mp) => mp.startsWith(p)) : [p];
      for (const tp of targets) {
        const n = byPath.get(tp);
        if (n) { addEdge(rid, n.id, kind); touched.add(n.domain); }
      }
    };
    r.reads.forEach((p) => link(p, 'routine-read'));
    r.writes.forEach((p) => link(p, 'routine-write'));
    const runsFor = runs.filter((x) => x.routine === r.id);
    const last = runsFor[runsFor.length - 1];
    const lastMs = last ? Date.parse(last.at) : NaN;
    const doms = [...touched].filter((d) => d !== "core") as Domain[];
    const node: GNode = {
      id: rid,
      title: r.title,
      type: 'routine',
      domain: doms.length === 1 ? doms[0] : 'systems',
      path: null,
      routineId: r.id,
      summary: r.prompt,
      updated: last ? toIsoDate(last.at, 0).iso : '—',
      updatedMs: isNaN(lastMs) ? 0 : lastMs,
      tags: [r.action],
      body: '',
      hasFrontmatter: true,
    };
    nodes.push(node);
    byId.set(rid, node);
    if (byId.has('claude-md')) addEdge('claude-md', rid, 'routine-read');
  }

  return { files, nodes, edges, byId, byPath, routines, queue, runs, problems };
}

function parseRoutines(f: RawFile | undefined, problems: string[]): Routine[] {
  if (!f) return [];
  try {
    const data = YAML.parse(f.content) ?? {};
    const list: unknown[] = Array.isArray(data) ? data : Array.isArray(data.routines) ? data.routines : [];
    return list
      .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
      .map((r) => ({
        id: String(r.id ?? slugify(String(r.title ?? 'routine'))),
        title: String(r.title ?? r.id ?? 'Routine'),
        schedule: String(r.schedule ?? 'manual'),
        action: String(r.action ?? 'agent'),
        reads: asStrArray(r.reads),
        writes: asStrArray(r.writes),
        prompt: String(r.prompt ?? '').trim(),
      }));
  } catch (e) {
    problems.push(`${f.path}: ${(e as Error).message}`);
    return [];
  }
}

function parseList<T>(f: RawFile | undefined, key: string, problems: string[]): T[] {
  if (!f) return [];
  try {
    const data = YAML.parse(f.content) ?? {};
    const list = Array.isArray(data) ? data : data[key];
    return Array.isArray(list)
      ? (list.map((x: Record<string, unknown>) => {
          const o: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(x ?? {})) o[k] = v instanceof Date ? v.toISOString().slice(0, 16) : v;
          return o;
        }) as T[])
      : [];
  } catch (e) {
    problems.push(`${f.path}: ${(e as Error).message}`);
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* File mutations (return new file content; caller writes)              */
/* ------------------------------------------------------------------ */

export const QUEUE_PATH = 'pulse/needs-human-check.yaml';
export const RUNS_PATH = 'pulse/runs.yaml';

export function localStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function setQueueStatus(content: string | undefined, id: string, status: 'done' | 'dismissed' | 'open'): string {
  const doc = YAML.parseDocument(content ?? 'items: []\n');
  const items = doc.get('items', true) as YAML.YAMLSeq | undefined;
  if (!items) return content ?? '';
  for (const it of items.items as YAML.YAMLMap[]) {
    if (String(it.get('id')) === id) {
      it.set('status', status);
      if (status === 'open') it.delete('resolved');
      else it.set('resolved', localStamp());
    }
  }
  return doc.toString({ lineWidth: 0 });
}

export function appendQueueItems(content: string | undefined, items: Omit<QueueItem, 'id'>[]): { content: string; added: number } {
  const doc = YAML.parseDocument(content ?? '# Agents append. Only the human sets status: done or dismissed.\nitems: []\n');
  let seq = doc.get('items', true) as YAML.YAMLSeq | undefined;
  if (!seq) {
    doc.set('items', doc.createNode([]));
    seq = doc.get('items', true) as YAML.YAMLSeq;
  }
  seq.flow = false;
  const existing = (seq.toJSON() as QueueItem[]) ?? [];
  let maxN = existing.reduce((m, it) => Math.max(m, parseInt(String(it.id).replace(/\D/g, ''), 10) || 0), 0);
  let added = 0;
  for (const it of items) {
    const token = (q: { proposal: string }) => q.proposal.match(/\[\[[^\]]+\]\]/)?.[0] ?? '';
    const dupe = existing.some((e) => e.status === 'open' && e.kind === it.kind && e.target === it.target && token(e) === token(it));
    if (dupe) continue;
    maxN += 1;
    seq.add(doc.createNode({ id: `q-${String(maxN).padStart(4, '0')}`, ...it }));
    added++;
  }
  return { content: doc.toString({ lineWidth: 0 }), added };
}

export function appendRun(content: string | undefined, run: Run): string {
  const base = content && content.trim() ? content.replace(/\s*$/, '\n') : '# Append-only run log. One entry per routine execution.\nruns:\n';
  const note = (run.note ?? '').replace(/"/g, "'");
  return `${base}  - { routine: ${run.routine}, at: ${run.at}, status: ${run.status}, note: "${note}" }\n`;
}

/* ------------------------------------------------------------------ */
/* Built-in routine: map check                                          */
/* ------------------------------------------------------------------ */

export function mapCheck(ws: Workspace): Omit<QueueItem, 'id'>[] {
  const created = localStamp();
  const out: Omit<QueueItem, 'id'>[] = [];
  const inbound = new Map<string, number>();
  for (const e of ws.edges) inbound.set(e.target, (inbound.get(e.target) ?? 0) + 1);
  for (const e of ws.edges) {
    if (e.kind !== 'broken') continue;
    const src = ws.byId.get(e.source);
    out.push({
      routine: 'nightly-map-check', created, kind: 'broken-link', target: src?.path ?? e.source,
      proposal: `[[${ws.byId.get(e.target)?.title ?? e.target}]] has no target. Create a stub note, or remove the link?`, status: 'open',
    });
  }
  for (const n of ws.nodes) {
    if (n.missing || n.type === 'routine' || n.type === 'map-root') continue;
    if (!inbound.get(n.id)) {
      out.push({ routine: 'nightly-map-check', created, kind: 'orphan', target: n.path ?? n.id, proposal: `${n.title} has no inbound links. Link it from its domain hub?`, status: 'open' });
    }
    if (!n.hasFrontmatter) {
      out.push({ routine: 'nightly-map-check', created, kind: 'frontmatter', target: n.path ?? n.id, proposal: `${n.title} has no frontmatter. Add id, type, domain, updated, summary?`, status: 'open' });
    }
  }
  return out;
}

export function noteTemplate(opts: { id: string; title: string; type: NodeType; domain: Domain; summary?: string; links?: string[] }): string {
  const today = localStamp().slice(0, 10);
  const links = opts.links?.length ? `[${opts.links.join(', ')}]` : '[]';
  return `---\nid: ${opts.id}\ntitle: ${JSON.stringify(opts.title)}\ntype: ${opts.type}\ndomain: ${opts.domain}\nupdated: ${today}\nsummary: ${JSON.stringify(opts.summary ?? '')}\nlinks: ${links}\n---\n\n# ${opts.title}\n\n`;
}
