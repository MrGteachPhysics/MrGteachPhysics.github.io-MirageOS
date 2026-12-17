import type { Domain, GEdge, GNode, NodeType, ViewName } from './types';
import { DOMAIN_ORDER, TYPE_ORDER } from './domains';

export interface P3 { x: number; y: number; z: number }

export interface LayoutMeta {
  view: ViewName;
  hubId: string | null;
  rings?: { r: number; type: NodeType }[];
  sectors?: { domain: Domain; a0: number; a1: number }[];
  sectorR?: [number, number];
  areas?: { domain: Domain; x: number; y: number; r: number; count: number }[];
  timeline?: { x0: number; x1: number; t0: number; t1: number; lanes: { domain: Domain; y: number }[]; ticks: { x: number; label: string; major: boolean }[]; today: number };
  orbit?: { R: number; ringR: number; tilt: number; domainDirs: { domain: Domain; c: P3 }[] };
}

export interface LayoutResult { pos: Map<string, P3>; meta: LayoutMeta }

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export function findHub(nodes: GNode[]): string | null {
  return nodes.find((n) => n.id === 'claude-md')?.id ?? nodes.find((n) => n.type === 'map-root' && n.domain === 'core')?.id ?? null;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

const byTitle = (a: GNode, b: GNode) => a.title.localeCompare(b.title);
const typeIdx = (t: NodeType) => TYPE_ORDER.indexOf(t);

function groupByDomain(nodes: GNode[]): Map<Domain, GNode[]> {
  const g = new Map<Domain, GNode[]>();
  for (const d of DOMAIN_ORDER) g.set(d, []);
  for (const n of nodes) g.get(n.domain)?.push(n);
  for (const [d, list] of g) if (!list.length) g.delete(d);
  return g;
}

/** Angular sectors per domain, proportional to node count with a floor. */
function sectors(groups: Map<Domain, GNode[]>, gap = 0.05, lead = 0) {
  const entries = [...groups.entries()];
  const total = entries.reduce((s, [, l]) => s + Math.max(l.length, 4), 0);
  const out: { domain: Domain; a0: number; a1: number }[] = [];
  // `lead` leaves a clear wedge at 12 o'clock (the ring ruler lives there).
  let a = -Math.PI / 2 + lead / 2;
  for (const [d, l] of entries) {
    const w = (Math.max(l.length, 4) / total) * (TAU - lead);
    out.push({ domain: d, a0: a + gap / 2, a1: a + w - gap / 2 });
    a += w;
  }
  return out;
}

export function computeLayout(view: ViewName, nodes: GNode[], edges: GEdge[]): LayoutResult {
  const hubId = findHub(nodes);
  const pos = new Map<string, P3>();
  const rest = nodes.filter((n) => n.id !== hubId);
  if (hubId) pos.set(hubId, { x: 0, y: 0, z: 0 });
  const meta: LayoutMeta = { view, hubId };

  if (view === 'rings') {
    const RING: Record<NodeType, number> = { 'map-root': 120, project: 210, skill: 290, note: 370, log: 450, routine: 530 };
    meta.rings = TYPE_ORDER.map((t) => ({ r: RING[t], type: t }));
    const groups = groupByDomain(rest);
    meta.sectors = sectors(groups, 0.05, 0.2);
    meta.sectorR = [80, 560];
    for (const s of meta.sectors) {
      const list = groups.get(s.domain)!;
      for (const t of TYPE_ORDER) {
        const ring = list.filter((n) => n.type === t).sort(byTitle);
        ring.forEach((n, i) => {
          const a = s.a0 + ((i + 0.5) / ring.length) * (s.a1 - s.a0);
          // Crowded arcs stagger slightly so labels do not collide.
          const r = RING[t] + (ring.length > 6 ? (i % 2 ? 14 : -14) : 0);
          pos.set(n.id, { x: Math.cos(a) * r, y: Math.sin(a) * r, z: 0 });
        });
      }
    }
  } else if (view === 'circle') {
    const ordered = [...rest].sort((a, b) => DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain) || typeIdx(a.type) - typeIdx(b.type) || byTitle(a, b));
    const R = Math.max(380, (ordered.length * 15) / TAU);
    meta.sectorR = [R, R];
    const secs: { domain: Domain; a0: number; a1: number }[] = [];
    const step = TAU / Math.max(ordered.length, 1);
    ordered.forEach((n, i) => {
      const a = -Math.PI / 2 + i * step;
      pos.set(n.id, { x: Math.cos(a) * R, y: Math.sin(a) * R, z: 0 });
      const last = secs[secs.length - 1];
      if (last && last.domain === n.domain) last.a1 = a + step * 0.4;
      else secs.push({ domain: n.domain, a0: a - step * 0.4, a1: a + step * 0.4 });
    });
    meta.sectors = secs;
  } else if (view === 'areas' || view === 'links') {
    const groups = groupByDomain(rest);
    const doms = [...groups.keys()].filter((d): d is Exclude<Domain, "core"> => d !== "core") as Domain[];
    const A = 300 + doms.length * 12;
    meta.areas = [];
    for (const [d, list] of groups) {
      const k = doms.indexOf(d);
      const a = -Math.PI / 2 + (k / Math.max(doms.length, 1)) * TAU;
      const cx = d === 'core' ? 0 : Math.cos(a) * A;
      const cy = d === 'core' ? 0 : Math.sin(a) * A;
      const sorted = [...list].sort((p, q) => typeIdx(p.type) - typeIdx(q.type) || byTitle(p, q));
      let maxR = 0;
      sorted.forEach((n, i) => {
        // Domain hub (first map-root) sits at the centre of its area.
        const isCenter = i === 0 && n.type === 'map-root' && d !== 'core';
        const j = isCenter ? 0 : i + (d === 'core' ? 2.2 : 0.6);
        const r = isCenter ? 0 : 27 * Math.sqrt(j);
        const t = j * GOLDEN + a;
        maxR = Math.max(maxR, r);
        pos.set(n.id, { x: cx + Math.cos(t) * r, y: cy + Math.sin(t) * r, z: 0 });
      });
      meta.areas.push({ domain: d, x: cx, y: cy, r: maxR + 34, count: list.length });
    }
    if (view === 'links') {
      forceLayout(nodes, edges, pos, hubId);
      delete meta.areas;
    }
  } else if (view === 'timeline') {
    const dated = rest.filter((n) => n.updatedMs > 0);
    const DAY = 86400000;
    const today = Date.now();
    let t0 = Math.min(...dated.map((n) => n.updatedMs));
    let t1 = Math.max(...dated.map((n) => n.updatedMs), today);
    if (!isFinite(t0)) { t0 = today - 30 * DAY; t1 = today; }
    t0 = Math.floor(t0 / DAY) * DAY - DAY;
    t1 = Math.ceil(t1 / DAY) * DAY + DAY;
    const W = Math.max(1100, ((t1 - t0) / DAY) * 26);
    const x0 = -W / 2, x1 = W / 2;
    const X = (t: number) => x0 + ((t - t0) / (t1 - t0)) * W;
    const groups = groupByDomain(rest);
    const lanesD = [...groups.keys()];
    const LANE = 78;
    const lanes = lanesD.map((d, i) => ({ domain: d, y: (i - (lanesD.length - 1) / 2) * LANE }));
    for (const { domain, y } of lanes) {
      const buckets = new Map<number, number>();
      for (const n of groups.get(domain)!.sort((a, b) => a.updatedMs - b.updatedMs || typeIdx(a.type) - typeIdx(b.type))) {
        const t = n.updatedMs > 0 ? n.updatedMs : t0;
        const day = Math.floor(t / DAY);
        const k = buckets.get(day) ?? 0;
        buckets.set(day, k + 1);
        const off = k === 0 ? 0 : (k % 2 ? -1 : 1) * Math.ceil(k / 2) * 13;
        pos.set(n.id, { x: X(day * DAY + DAY / 2), y: y + off, z: 0 });
      }
    }
    if (hubId) pos.set(hubId, { x: x0 - 240, y: 0, z: 0 });
    const span = (t1 - t0) / DAY;
    const every = span <= 35 ? 1 : span <= 120 ? 7 : 30;
    const ticks: { x: number; label: string; major: boolean }[] = [];
    for (let t = t0; t <= t1; t += DAY) {
      const d = new Date(t);
      const dayN = Math.round(t / DAY);
      if (every === 30 ? d.getUTCDate() !== 1 : dayN % every !== 0) continue;
      const major = every === 1 ? d.getUTCDay() === 1 : true;
      ticks.push({ x: X(t), label: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }).toUpperCase(), major });
    }
    meta.timeline = { x0, x1, t0, t1, lanes, ticks, today: X(today) };
  } else if (view === 'orbit') {
    const R = 300;
    const ringR = 450;
    const tilt = 0.42;
    const groups = groupByDomain(rest.filter((n) => n.type !== 'routine'));
    const doms = [...groups.keys()];
    const dirs = fibonacciSphere(doms.length);
    meta.orbit = { R, ringR, tilt, domainDirs: doms.map((d, i) => ({ domain: d, c: dirs[i] })) };
    doms.forEach((d, di) => {
      const c = dirs[di];
      const up = Math.abs(c.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
      const u = norm(cross(up, c));
      const v = cross(c, u);
      const list = groups.get(d)!.sort((p, q) => typeIdx(p.type) - typeIdx(q.type) || byTitle(p, q));
      list.forEach((n, i) => {
        if (i === 0 && n.type === 'map-root') {
          pos.set(n.id, scale(c, R * 0.52));
          return;
        }
        const th = 0.2 * Math.sqrt(i + 0.3);
        const ph = i * GOLDEN;
        const dir = norm({
          x: c.x * Math.cos(th) + (u.x * Math.cos(ph) + v.x * Math.sin(ph)) * Math.sin(th),
          y: c.y * Math.cos(th) + (u.y * Math.cos(ph) + v.y * Math.sin(ph)) * Math.sin(th),
          z: c.z * Math.cos(th) + (u.z * Math.cos(ph) + v.z * Math.sin(ph)) * Math.sin(th),
        });
        const rr = n.type === 'map-root' ? R * 0.6 : R * (0.94 + hash(n.id) * 0.12);
        pos.set(n.id, scale(dir, rr));
      });
    });
    const routines = rest.filter((n) => n.type === 'routine');
    routines.forEach((n, i) => {
      const a = (i / routines.length) * TAU + 0.4;
      pos.set(n.id, { x: Math.cos(a) * ringR, y: Math.sin(a) * ringR * Math.sin(tilt), z: Math.sin(a) * ringR * Math.cos(tilt) });
    });
  }
  return { pos, meta };
}

/* ------------------------------------------------------------------ */

function forceLayout(nodes: GNode[], edges: GEdge[], pos: Map<string, P3>, hubId: string | null) {
  const ids = nodes.map((n) => n.id);
  const idx = new Map(ids.map((id, i) => [id, i]));
  const N = ids.length;
  const x = new Float64Array(N), y = new Float64Array(N), vx = new Float64Array(N), vy = new Float64Array(N);
  ids.forEach((id, i) => {
    const p = pos.get(id) ?? { x: 0, y: 0 };
    x[i] = p.x * 0.6 + (hash(id) - 0.5) * 20;
    y[i] = p.y * 0.6 + (hash(id + '#') - 0.5) * 20;
  });
  const E = edges.map((e) => [idx.get(e.source), idx.get(e.target)]).filter((p): p is [number, number] => p[0] !== undefined && p[1] !== undefined);
  const deg = new Float64Array(N);
  for (const [a, b] of E) { deg[a]++; deg[b]++; }
  const hub = hubId ? idx.get(hubId) ?? -1 : -1;
  const iters = Math.max(60, Math.min(320, Math.floor(4e7 / Math.max(N * N, 1))));
  for (let it = 0; it < iters; it++) {
    const cool = 1 - it / iters;
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        let dx = x[i] - x[j], dy = y[i] - y[j];
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = 0.5; dy = 0.5; d2 = 0.5; }
        if (d2 > 250000) continue;
        const f = 2600 / d2;
        const d = Math.sqrt(d2);
        vx[i] += (dx / d) * f; vy[i] += (dy / d) * f;
        vx[j] -= (dx / d) * f; vy[j] -= (dy / d) * f;
      }
    }
    for (const [a, b] of E) {
      const dx = x[b] - x[a], dy = y[b] - y[a];
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const L = 62 + Math.min(deg[a], deg[b]) * 2;
      const f = ((d - L) * 0.035) / Math.max(1, Math.sqrt(Math.min(deg[a], deg[b])));
      vx[a] += (dx / d) * f; vy[a] += (dy / d) * f;
      vx[b] -= (dx / d) * f; vy[b] -= (dy / d) * f;
    }
    for (let i = 0; i < N; i++) {
      vx[i] -= x[i] * 0.012; vy[i] -= y[i] * 0.012;
      const m = Math.min(1, 18 * cool / (Math.hypot(vx[i], vy[i]) || 1));
      x[i] += vx[i] * m; y[i] += vy[i] * m;
      vx[i] *= 0.55; vy[i] *= 0.55;
    }
    if (hub >= 0) { x[hub] = 0; y[hub] = 0; }
  }
  ids.forEach((id, i) => pos.set(id, { x: x[i], y: y[i], z: 0 }));
}

function fibonacciSphere(n: number): P3[] {
  const out: P3[] = [];
  for (let i = 0; i < n; i++) {
    const yy = 1 - ((i + 0.5) / n) * 2;
    const r = Math.sqrt(1 - yy * yy);
    const t = i * GOLDEN + 0.6;
    out.push({ x: Math.cos(t) * r, y: yy * 0.85, z: Math.sin(t) * r });
  }
  return out.map(norm);
}
const cross = (a: P3, b: P3): P3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const norm = (a: P3): P3 => { const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const scale = (a: P3, s: number): P3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
