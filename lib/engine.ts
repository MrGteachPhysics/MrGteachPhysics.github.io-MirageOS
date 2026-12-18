import type { GEdge, GNode, ViewName } from './types';
import { DOMAIN_META, domainColor, hexToRgba } from './domains';
import { computeLayout, type LayoutMeta, type P3 } from './layouts';

/**
 * Canvas 2D graph engine. Imperative and allocation-light so it holds 60fps
 * with ~1–2k nodes. React owns state; the engine owns pixels and pointer input.
 */

export type Selection = { kind: 'node'; id: string } | { kind: 'edge'; id: string } | null;

interface RNode {
  n: GNode;
  sx: number; sy: number; // current screen position (CSS px)
  fx: number; fy: number; // tween origin (world)
  wx: number; wy: number; // current world position
  depth: number; // 0 (back) – 1 (front); 1 outside orbit
  r: number;
  color: string;
  deg: number;
  alpha: number;
  born: number; // reveal start (ms, performance clock); 0 = fully revealed
  rv: number; // reveal progress 0–1, eased
  ping: number; // change-ping start (ms); 0 = none
}
interface REdge { e: GEdge; s: RNode; t: RNode }

export interface EngineCallbacks {
  onHover?: (id: string | null) => void;
  onSelect?: (sel: Selection) => void;
}

const FONT_MONO = '"JetBrains Mono", ui-monospace, monospace';
const FONT_UI = '"Chakra Petch", ui-sans-serif, sans-serif';
const STEEL = '150,178,196';
const CYAN = '#4fd2ee';
const AMBER = '#f4b740';
const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

// Motion timings (ms). Everything shares the exponential ease-out above.
const REVEAL_MS = 280; // one node settling in
const INTRO_DELAY = 100; // after the bezel has landed
const INTRO_SPREAD = 560; // hub → outermost node stagger
const LOCK_MS = 220; // selection reticle closing in
const PING_MS = 900; // file-changed sonar ring
const BULK_CHANGE = 12; // more changes than this = a new workspace, replay the intro

export class GraphEngine {
  private ctx: CanvasRenderingContext2D;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private nodes: RNode[] = [];
  private nodeMap = new Map<string, RNode>();
  private edges: REdge[] = [];
  private layout = new Map<string, P3>();
  private meta: LayoutMeta = { view: 'rings', hubId: null };
  private view: ViewName = 'rings';

  private cam = { x: 0, y: 0, k: 1 };
  private camFrom = { x: 0, y: 0, k: 1 };
  private camTo: { x: number; y: number; k: number } | null = null;
  private camT0 = 0;
  private tweenT0 = 0;
  private tweening = false;
  private readonly TWEEN_MS = 260;
  private introT0 = 0;
  private introMs = 0;
  private busyUntil = 0; // keep rendering until this time even when idle
  private selT0 = 0;
  private selId: string | null = null;

  private yaw = 0.5;
  private pitch = -0.32;

  private visible: Set<string> | null = null;
  private matches: Set<string> | null = null;
  private selection: Selection = null;
  private hover: string | null = null;
  private hoverEdge: string | null = null;
  private focusSet: Set<string> | null = null; // highlighted neighbourhood
  private focusEdges: Set<string> | null = null;

  labels = true;
  motion = true;
  reducedMotion = false;

  private raf = 0;
  private reserved: [number, number, number, number][] = []; // screen boxes of guide labels
  private dirty = true;
  private drag: { x: number; y: number; cx: number; cy: number; yaw: number; pitch: number; moved: boolean; id: number } | null = null;
  private pointer = { x: -1, y: -1 };
  private ro: ResizeObserver;
  private destroyed = false;

  constructor(private canvas: HTMLCanvasElement, private cb: EngineCallbacks = {}) {
    this.ctx = canvas.getContext('2d', { alpha: true })!;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointerleave', this.onLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.loop();
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointerleave', this.onLeave);
    this.canvas.removeEventListener('wheel', this.onWheel);
  }

  /* ---------------- data ---------------- */

  setData(nodes: GNode[], edges: GEdge[]) {
    const prev = this.nodeMap;
    const deg = new Map<string, number>();
    for (const e of edges) {
      deg.set(e.source, (deg.get(e.source) ?? 0) + 1);
      deg.set(e.target, (deg.get(e.target) ?? 0) + 1);
    }
    const now = performance.now();
    let changes = 0;
    this.nodes = nodes.map((n) => {
      const old = prev.get(n.id);
      const fresh = !old && prev.size > 0;
      const changed = fresh || (!!old && (old.n.body !== n.body || old.n.title !== n.title || old.n.summary !== n.summary || !!old.n.missing !== !!n.missing));
      if (changed) changes++;
      const d = deg.get(n.id) ?? 0;
      const base = n.id === 'claude-md' ? 13 : n.type === 'map-root' ? 9 : n.type === 'routine' ? 6.5 : n.type === 'log' ? 4.2 : 4.2 + Math.min(4, Math.sqrt(d) * 0.9);
      return {
        n, sx: old?.sx ?? 0, sy: old?.sy ?? 0, fx: old?.wx ?? 0, fy: old?.wy ?? 0, wx: old?.wx ?? 0, wy: old?.wy ?? 0,
        depth: 1, r: base, color: n.id === 'claude-md' ? AMBER : domainColor(n.domain), deg: d, alpha: old?.alpha ?? 1,
        born: fresh && !this.reducedMotion ? now : 0, rv: fresh && !this.reducedMotion ? 0 : 1, ping: changed ? now : 0,
      };
    });
    this.nodeMap = new Map(this.nodes.map((r) => [r.n.id, r]));
    this.edges = edges
      .map((e) => ({ e, s: this.nodeMap.get(e.source)!, t: this.nodeMap.get(e.target)! }))
      .filter((e) => e.s && e.t);
    const first = prev.size === 0;
    const bulk = !first && changes > BULK_CHANGE;
    this.relayout(!first);
    if (first) this.fit(false);
    if (first || bulk) {
      // A new workspace is not a set of edits: no pings, replay the reveal instead.
      for (const r of this.nodes) r.ping = 0;
      this.startIntro(now);
    } else if (changes) this.busyUntil = Math.max(this.busyUntil, now + PING_MS);
    this.recomputeFocus();
  }

  /** Nodes settle in outward from the hub, guides fade up behind them. */
  private startIntro(now: number) {
    if (this.reducedMotion) { for (const r of this.nodes) { r.born = 0; r.rv = 1; } this.introMs = 0; return; }
    const hub = this.meta.hubId ? this.nodeMap.get(this.meta.hubId) : null;
    const o = hub ? this.target(hub) : { x: 0, y: 0 };
    let maxD = 1;
    const dist = this.nodes.map((r) => { const t = this.target(r); const d = Math.hypot(t.x - o.x, t.y - o.y); maxD = Math.max(maxD, d); return d; });
    this.nodes.forEach((r, i) => { r.born = now + INTRO_DELAY + (dist[i] / maxD) * INTRO_SPREAD; r.rv = 0; });
    this.introT0 = now;
    this.introMs = INTRO_DELAY + INTRO_SPREAD + REVEAL_MS;
    this.busyUntil = Math.max(this.busyUntil, now + this.introMs);
  }

  setView(v: ViewName) {
    if (v === this.view) return;
    this.view = v;
    this.relayout(true);
    this.fit(true);
  }

  private relayout(animate: boolean) {
    const { pos, meta } = computeLayout(this.view, this.nodes.map((r) => r.n), this.edges.map((e) => e.e));
    this.layout = pos;
    this.meta = meta;
    for (const r of this.nodes) { r.fx = r.wx; r.fy = r.wy; }
    if (animate && !this.reducedMotion) {
      this.tweening = true;
      this.tweenT0 = performance.now();
    } else {
      this.tweening = false;
      for (const r of this.nodes) {
        const t = this.target(r);
        r.wx = r.fx = t.x; r.wy = r.fy = t.y;
      }
    }
    this.invalidate();
  }

  setFilter(visible: Set<string> | null) { this.visible = visible; this.invalidate(); }
  setMatches(m: Set<string> | null) { this.matches = m; this.invalidate(); }
  setSelection(sel: Selection) {
    const id = sel?.kind === 'node' ? sel.id : null;
    if (id && id !== this.selId && !this.reducedMotion) {
      this.selT0 = performance.now();
      this.busyUntil = Math.max(this.busyUntil, this.selT0 + LOCK_MS);
    }
    this.selId = id;
    this.selection = sel; this.recomputeFocus(); this.invalidate();
  }
  setLabels(b: boolean) { this.labels = b; this.invalidate(); }
  setMotion(b: boolean) { this.motion = b; this.invalidate(); }

  focusNode(id: string) {
    const r = this.nodeMap.get(id);
    if (!r) return;
    const t = this.target(r);
    this.animateCam({ x: t.x, y: t.y, k: Math.max(this.cam.k, 1.15) });
  }

  fit(animate = true) {
    const pts: { x: number; y: number }[] = [];
    for (const r of this.nodes) {
      if (this.visible && !this.visible.has(r.n.id) && r.n.id !== this.meta.hubId) continue;
      pts.push(this.target(r));
    }
    if (!pts.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const pad = this.view === 'timeline' ? 120 : this.view === 'rings' ? 92 : this.view === 'circle' ? 80 : 60;
    // Keep the graph clear of the filter strip (top) and readout (bottom).
    const top = this.W < 700 ? 150 : 122, bottom = 34;
    const availH = Math.max(120, this.H - top - bottom);
    // Labels are drawn at fixed pixel size, so keep a pixel margin at the sides too.
    const sideM = this.W < 700 ? 64 : 24;
    const availW = Math.max(120, this.W - sideM * 2);
    const k = Math.max(0.15, Math.min(2.2, Math.min(availW / (x1 - x0 + pad * 2), availH / (y1 - y0 + pad * 2))));
    const shift = ((top + this.H - bottom) / 2 - this.H / 2) / k;
    const to = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - shift, k };
    if (animate && !this.reducedMotion) this.animateCam(to);
    else { this.cam = to; this.camTo = null; this.invalidate(); }
  }

  private animateCam(to: { x: number; y: number; k: number }) {
    this.camFrom = { ...this.cam };
    this.camTo = to;
    this.camT0 = performance.now();
    if (this.reducedMotion) { this.cam = to; this.camTo = null; }
    this.invalidate();
  }

  invalidate() {
    this.dirty = true;
  }

  /* ---------------- geometry ---------------- */

  private project(p: P3): { x: number; y: number; depth: number } {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const x1 = p.x * cy + p.z * sy;
    const z1 = -p.x * sy + p.z * cy;
    const y2 = p.y * cp - z1 * sp;
    const z2 = p.y * sp + z1 * cp;
    const D = 1200;
    const f = D / (D + z2);
    return { x: x1 * f, y: y2 * f, depth: Math.max(0, Math.min(1, 0.5 - z2 / 1000)) };
  }

  private target(r: RNode): { x: number; y: number; depth: number } {
    const p = this.layout.get(r.n.id) ?? { x: 0, y: 0, z: 0 };
    if (this.view === 'orbit') return this.project(p);
    return { x: p.x, y: p.y, depth: 1 };
  }

  private toScreen(x: number, y: number) {
    return { x: (x - this.cam.x) * this.cam.k + this.W / 2, y: (y - this.cam.y) * this.cam.k + this.H / 2 };
  }
  private toWorld(sx: number, sy: number) {
    return { x: (sx - this.W / 2) / this.cam.k + this.cam.x, y: (sy - this.H / 2) / this.cam.k + this.cam.y };
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = rect.width;
    this.H = rect.height;
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
    this.invalidate();
  }

  /* ---------------- interaction ---------------- */

  private isVisible(id: string) {
    return !this.visible || this.visible.has(id) || id === this.meta.hubId;
  }

  private hitNode(x: number, y: number): RNode | null {
    let best: RNode | null = null;
    let bd = Infinity;
    for (const r of this.nodes) {
      if (!this.isVisible(r.n.id)) continue;
      const rad = this.screenR(r) + 5;
      const d = Math.hypot(r.sx - x, r.sy - y);
      if (d < rad && d < bd) { bd = d; best = r; }
    }
    return best;
  }

  private hitEdge(x: number, y: number): REdge | null {
    let best: REdge | null = null;
    let bd = 5;
    for (const ed of this.edges) {
      if (!this.isVisible(ed.s.n.id) || !this.isVisible(ed.t.n.id)) continue;
      const pts = this.edgePath(ed);
      for (let i = 0; i < pts.length - 1; i++) {
        const d = segDist(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
        if (d < bd) { bd = d; best = ed; }
      }
    }
    return best;
  }

  private onDown = (ev: PointerEvent) => {
    this.canvas.setPointerCapture(ev.pointerId);
    this.drag = { x: ev.offsetX, y: ev.offsetY, cx: this.cam.x, cy: this.cam.y, yaw: this.yaw, pitch: this.pitch, moved: false, id: ev.pointerId };
    this.camTo = null;
  };

  private onMove = (ev: PointerEvent) => {
    this.pointer = { x: ev.offsetX, y: ev.offsetY };
    if (this.drag) {
      const dx = ev.offsetX - this.drag.x, dy = ev.offsetY - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
      if (!this.drag.moved) return;
      if (this.view === 'orbit' && !ev.shiftKey) {
        this.yaw = this.drag.yaw + dx * 0.006;
        this.pitch = Math.max(-1.3, Math.min(1.3, this.drag.pitch + dy * 0.006));
      } else {
        this.cam.x = this.drag.cx - dx / this.cam.k;
        this.cam.y = this.drag.cy - dy / this.cam.k;
      }
      this.canvas.style.cursor = 'grabbing';
      this.invalidate();
      return;
    }
    const hit = this.hitNode(ev.offsetX, ev.offsetY);
    const id = hit?.n.id ?? null;
    const edge = id ? null : this.hitEdge(ev.offsetX, ev.offsetY)?.e.id ?? null;
    if (id !== this.hover || edge !== this.hoverEdge) {
      this.hover = id;
      this.hoverEdge = edge;
      this.cb.onHover?.(id);
      this.recomputeFocus();
    }
    this.canvas.style.cursor = id || edge ? 'pointer' : this.view === 'orbit' ? 'grab' : 'crosshair';
    this.invalidate();
  };

  private onUp = (ev: PointerEvent) => {
    const d = this.drag;
    this.drag = null;
    this.canvas.style.cursor = '';
    if (!d || d.moved) return;
    const hit = this.hitNode(ev.offsetX, ev.offsetY);
    if (hit) return this.cb.onSelect?.({ kind: 'node', id: hit.n.id });
    const e = this.hitEdge(ev.offsetX, ev.offsetY);
    if (e) return this.cb.onSelect?.({ kind: 'edge', id: e.e.id });
    this.cb.onSelect?.(null);
  };

  private onLeave = () => {
    this.pointer = { x: -1, y: -1 };
    if (this.hover || this.hoverEdge) {
      this.hover = null;
      this.hoverEdge = null;
      this.cb.onHover?.(null);
      this.recomputeFocus();
    }
    this.invalidate();
  };

  private onWheel = (ev: WheelEvent) => {
    ev.preventDefault();
    this.camTo = null;
    const before = this.toWorld(ev.offsetX, ev.offsetY);
    const k = Math.max(0.15, Math.min(5, this.cam.k * Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0016))));
    this.cam.k = k;
    const after = this.toWorld(ev.offsetX, ev.offsetY);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
    this.invalidate();
  };

  zoomBy(f: number) {
    this.animateCam({ ...this.cam, k: Math.max(0.15, Math.min(5, this.cam.k * f)) });
  }

  private recomputeFocus() {
    const sel = this.selection;
    const anchorNode = this.hover ?? (sel?.kind === 'node' ? sel.id : null);
    const anchorEdge = !this.hover ? this.hoverEdge ?? (sel?.kind === 'edge' ? sel.id : null) : null;
    if (anchorNode) {
      const s = new Set([anchorNode]);
      const es = new Set<string>();
      for (const ed of this.edges) {
        if (ed.e.source === anchorNode || ed.e.target === anchorNode) {
          s.add(ed.e.source); s.add(ed.e.target); es.add(ed.e.id);
        }
      }
      this.focusSet = s; this.focusEdges = es;
    } else if (anchorEdge) {
      const ed = this.edges.find((x) => x.e.id === anchorEdge);
      this.focusSet = ed ? new Set([ed.e.source, ed.e.target]) : null;
      this.focusEdges = ed ? new Set([ed.e.id]) : null;
    } else {
      this.focusSet = null; this.focusEdges = null;
    }
    this.invalidate();
  }

  /* ---------------- render loop ---------------- */

  private loop = () => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.loop);
    const live = this.motion && !this.reducedMotion;
    const now = performance.now();
    if (!this.dirty && !this.tweening && !this.camTo && !live && now > this.busyUntil) return;
    this.dirty = false;
    this.frame(now);
  };

  private frame(now: number) {
    // Orbit drifts only when motion is on and the user is not holding it.
    if (this.view === 'orbit' && this.motion && !this.reducedMotion && !this.drag) this.yaw += 0.0018;

    if (this.camTo) {
      const t = Math.min(1, (now - this.camT0) / 320);
      const e = easeOutExpo(t);
      this.cam.x = this.camFrom.x + (this.camTo.x - this.camFrom.x) * e;
      this.cam.y = this.camFrom.y + (this.camTo.y - this.camFrom.y) * e;
      this.cam.k = this.camFrom.k * Math.pow(this.camTo.k / this.camFrom.k, e);
      if (t >= 1) this.camTo = null;
    }
    let tt = 1;
    if (this.tweening) {
      tt = Math.min(1, (now - this.tweenT0) / this.TWEEN_MS);
      if (tt >= 1) this.tweening = false;
    }
    const e = easeOutExpo(tt);
    for (const r of this.nodes) {
      const t = this.target(r);
      r.wx = r.fx + (t.x - r.fx) * e;
      r.wy = r.fy + (t.y - r.fy) * e;
      r.depth = this.view === 'orbit' ? t.depth : 1;
      if (r.born) {
        const p = (now - r.born) / REVEAL_MS;
        if (p >= 1) { r.born = 0; r.rv = 1; } else r.rv = easeOutExpo(clamp01(p));
      }
      const s = this.toScreen(r.wx, r.wy);
      r.sx = s.x; r.sy = s.y;
      const want = this.isVisible(r.n.id) ? 1 : 0.06;
      r.alpha += (want - r.alpha) * (this.reducedMotion ? 1 : 0.25);
      if (Math.abs(want - r.alpha) > 0.01) this.dirty = true;
    }
    this.draw(now);
  }

  private screenR(r: RNode) {
    const z = Math.max(0.7, Math.min(1.7, Math.sqrt(this.cam.k)));
    const d = this.view === 'orbit' ? 0.7 + r.depth * 0.5 : 1;
    // Revealing nodes grow from 60%, never from nothing.
    return r.r * z * d * (0.6 + 0.4 * r.rv);
  }

  /* ---------------- drawing ---------------- */

  private draw(now: number) {
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    this.reserved = [];
    const time = this.motion && !this.reducedMotion ? now / 1000 : 0;

    const intro = this.introMs && now < this.introT0 + this.introMs ? easeOutExpo(clamp01((now - this.introT0) / this.introMs)) : 1;
    ctx.globalAlpha = intro;
    this.drawGuides(time, intro);
    this.drawHubArcs(time, intro);
    ctx.globalAlpha = 1;
    this.drawEdges(time);
    const order = this.view === 'orbit' ? [...this.nodes].sort((a, b) => a.depth - b.depth) : this.nodes;
    for (const r of order) this.drawNode(r);
    this.drawPings(now);
    this.drawLabels(order);
    this.drawSelection(time, now);
    this.drawTooltip();
  }

  private nodeAlpha(r: RNode) {
    let a = r.alpha * r.rv;
    if (this.focusSet && !this.focusSet.has(r.n.id)) a *= 0.2;
    if (this.matches && !this.matches.has(r.n.id)) a *= 0.25;
    if (this.view === 'orbit') a *= 0.35 + r.depth * 0.65;
    return a;
  }

  private drawGuides(time: number, intro: number) {
    const { ctx, meta } = this;
    const k = this.cam.k;
    const o = this.toScreen(0, 0);
    ctx.save();
    ctx.lineWidth = 1;

    if (meta.rings && meta.sectors && meta.sectorR) {
      for (const ring of meta.rings) {
        ctx.strokeStyle = `rgba(${STEEL},0.11)`;
        ctx.setLineDash(ring.type === 'routine' ? [2, 5] : []);
        ctx.beginPath(); ctx.arc(o.x, o.y, ring.r * k, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * intro); ctx.stroke();
        this.text(ring.type.toUpperCase(), o.x, o.y - ring.r * k + 3, `rgba(${STEEL},0.6)`, 9, 'center', FONT_MONO);
      }
      ctx.setLineDash([]);
      const [r0, r1] = meta.sectorR;
      for (const s of meta.sectors) {
        const col = domainColor(s.domain);
        ctx.strokeStyle = `rgba(${STEEL},0.09)`;
        ctx.beginPath();
        ctx.moveTo(o.x + Math.cos(s.a0) * r0 * k, o.y + Math.sin(s.a0) * r0 * k);
        ctx.lineTo(o.x + Math.cos(s.a0) * r1 * k, o.y + Math.sin(s.a0) * r1 * k);
        ctx.stroke();
        // Outer domain band with tick marks
        ctx.strokeStyle = hexToRgba(col, this.isDomainVisible(s.domain) ? 0.55 : 0.12);
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(o.x, o.y, (r1 + 14) * k, s.a0, s.a1); ctx.stroke();
        ctx.lineWidth = 1;
        const mid = (s.a0 + s.a1) / 2;
        this.text(DOMAIN_META[s.domain].short.toUpperCase(), o.x + Math.cos(mid) * (r1 + 34) * k, o.y + Math.sin(mid) * (r1 + 34) * k, hexToRgba(col, this.isDomainVisible(s.domain) ? 0.95 : 0.3), 11, 'center', FONT_UI, true);
      }
      if (time) this.drawSweep(o.x, o.y, r0 * k, (r1 + 14) * k, time);
    } else if (meta.sectors && meta.sectorR) {
      const R = meta.sectorR[0];
      for (const s of meta.sectors) {
        const col = domainColor(s.domain);
        const vis = this.isDomainVisible(s.domain);
        ctx.strokeStyle = hexToRgba(col, vis ? 0.6 : 0.12);
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(o.x, o.y, (R + 16) * k, s.a0, s.a1); ctx.stroke();
        ctx.lineWidth = 1;
        const mid = (s.a0 + s.a1) / 2;
        const lx = o.x + Math.cos(mid) * (R + 30) * k;
        this.text(DOMAIN_META[s.domain].short.toUpperCase(), lx, o.y + Math.sin(mid) * (R + 30) * k, hexToRgba(col, vis ? 0.9 : 0.3), 10, Math.cos(mid) > 0.1 ? 'left' : Math.cos(mid) < -0.1 ? 'right' : 'center', FONT_UI, true);
      }
      ctx.strokeStyle = `rgba(${STEEL},0.08)`;
      ctx.beginPath(); ctx.arc(o.x, o.y, R * k, 0, Math.PI * 2); ctx.stroke();
    }

    if (meta.areas) {
      for (const a of meta.areas) {
        if (a.domain === 'core') continue;
        const c = this.toScreen(a.x, a.y);
        const col = domainColor(a.domain);
        const vis = this.isDomainVisible(a.domain);
        ctx.strokeStyle = hexToRgba(col, vis ? 0.22 : 0.06);
        ctx.setLineDash([3, 4]);
        ctx.beginPath(); ctx.arc(c.x, c.y, a.r * k, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        // Bracket ticks at the 4 compass points
        ctx.strokeStyle = hexToRgba(col, vis ? 0.7 : 0.15);
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2;
          ctx.beginPath();
          ctx.arc(c.x, c.y, a.r * k, ang - 0.08, ang + 0.08);
          ctx.stroke();
        }
        this.text(`${DOMAIN_META[a.domain].short.toUpperCase()}  ${a.count}`, c.x, c.y - a.r * k - 10, hexToRgba(col, vis ? 0.95 : 0.3), 11, 'center', FONT_UI, true);
      }
    }

    if (meta.timeline) {
      const tl = meta.timeline;
      const xa = this.toScreen(tl.x0, 0).x, xb = this.toScreen(tl.x1, 0).x;
      const lastY = tl.lanes.length ? tl.lanes[tl.lanes.length - 1].y : 0;
      const firstY = tl.lanes.length ? tl.lanes[0].y : 0;
      const axisY = this.toScreen(0, lastY + 56).y;
      const topY = this.toScreen(0, firstY - 48).y;
      for (const lane of tl.lanes) {
        const y = this.toScreen(0, lane.y).y;
        const col = domainColor(lane.domain);
        ctx.strokeStyle = hexToRgba(col, 0.14);
        ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xb, y); ctx.stroke();
        this.text(DOMAIN_META[lane.domain].short.toUpperCase(), xa - 14, y + 4, hexToRgba(col, this.isDomainVisible(lane.domain) ? 0.95 : 0.3), 10, 'right', FONT_UI, true);
      }
      ctx.strokeStyle = `rgba(${STEEL},0.35)`;
      ctx.beginPath(); ctx.moveTo(xa, axisY); ctx.lineTo(xb, axisY); ctx.stroke();
      const minGap = 46;
      let lastX = -Infinity;
      for (const t of tl.ticks) {
        const x = this.toScreen(t.x, 0).x;
        ctx.strokeStyle = `rgba(${STEEL},${t.major ? 0.16 : 0.06})`;
        ctx.beginPath(); ctx.moveTo(x, topY); ctx.lineTo(x, axisY + (t.major ? 6 : 3)); ctx.stroke();
        if (x - lastX >= minGap) {
          this.text(t.label, x, axisY + 18, `rgba(${STEEL},${t.major ? 0.85 : 0.55})`, 9, 'center', FONT_MONO);
          lastX = x;
        }
      }
      const tx = this.toScreen(tl.today, 0).x;
      ctx.strokeStyle = hexToRgba(AMBER, 0.75);
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -time * 8; // the present keeps moving
      ctx.beginPath(); ctx.moveTo(tx, topY - 6); ctx.lineTo(tx, axisY); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
      this.text('NOW', tx, topY - 12, AMBER, 10, 'center', FONT_UI, true);
    }

    if (meta.orbit) {
      const { R, ringR, tilt } = meta.orbit;
      const circle = (fn: (a: number) => P3, alphaFront: number, alphaBack: number, dash: number[] = []) => {
        const N = 96;
        ctx.setLineDash(dash);
        for (let i = 0; i < N; i++) {
          const p1 = this.project(fn((i / N) * Math.PI * 2));
          const p2 = this.project(fn(((i + 1) / N) * Math.PI * 2));
          const a = alphaBack + (alphaFront - alphaBack) * ((p1.depth + p2.depth) / 2);
          const s1 = this.toScreen(p1.x, p1.y), s2 = this.toScreen(p2.x, p2.y);
          ctx.strokeStyle = `rgba(${STEEL},${a})`;
          ctx.beginPath(); ctx.moveTo(s1.x, s1.y); ctx.lineTo(s2.x, s2.y); ctx.stroke();
        }
        ctx.setLineDash([]);
      };
      circle((a) => ({ x: Math.cos(a) * R, y: 0, z: Math.sin(a) * R }), 0.22, 0.05);
      circle((a) => ({ x: Math.cos(a) * R, y: Math.sin(a) * R, z: 0 }), 0.16, 0.04);
      circle((a) => ({ x: 0, y: Math.sin(a) * R, z: Math.cos(a) * R }), 0.16, 0.04);
      circle((a) => ({ x: Math.cos(a) * ringR, y: Math.sin(a) * ringR * Math.sin(tilt), z: Math.sin(a) * ringR * Math.cos(tilt) }), 0.45, 0.12);
      // Silhouette
      const c = this.toScreen(0, 0);
      ctx.strokeStyle = `rgba(${STEEL},0.14)`;
      ctx.beginPath(); ctx.arc(c.x, c.y, R * k, 0, Math.PI * 2); ctx.stroke();
      // Domain labels float at their cluster centre
      for (const d of meta.orbit.domainDirs) {
        const p = this.project({ x: d.c.x * R * 0.78, y: d.c.y * R * 0.78, z: d.c.z * R * 0.78 });
        const s = this.toScreen(p.x, p.y);
        const col = domainColor(d.domain);
        const hub = this.meta.hubId ? this.nodeMap.get(this.meta.hubId) : null;
        if (hub && Math.hypot(hub.sx - s.x, hub.sy - s.y) < 80) continue;
        this.text(DOMAIN_META[d.domain].short.toUpperCase(), s.x, s.y - 16, hexToRgba(col, (this.isDomainVisible(d.domain) ? 0.95 : 0.3) * (0.4 + p.depth * 0.6)), 11, 'center', FONT_UI, true);
      }
    }
    ctx.restore();
  }

  /** RINGS only: a slow scan arm over the domain sectors, one turn per 8s. */
  private drawSweep(x: number, y: number, rIn: number, rOut: number, time: number) {
    const { ctx } = this;
    const a = -Math.PI / 2 + ((time % 8) / 8) * Math.PI * 2;
    const TRAIL = 14;
    ctx.save();
    ctx.lineWidth = 1;
    for (let i = TRAIL; i >= 0; i--) {
      const ang = a - i * 0.025;
      ctx.strokeStyle = hexToRgba(CYAN, i === 0 ? 0.32 : 0.07 * (1 - i / TRAIL));
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(ang) * rIn, y + Math.sin(ang) * rIn);
      ctx.lineTo(x + Math.cos(ang) * rOut, y + Math.sin(ang) * rOut);
      ctx.stroke();
    }
    ctx.restore();
  }

  private isDomainVisible(d: string) {
    if (!this.visible) return true;
    for (const r of this.nodes) if (r.n.domain === d && this.visible.has(r.n.id)) return true;
    return false;
  }

  private drawHubArcs(time: number, intro: number) {
    const hub = this.meta.hubId ? this.nodeMap.get(this.meta.hubId) : null;
    if (!hub) return;
    const { ctx } = this;
    // During the intro the rings open out from 70% while the arcs spin up.
    const z = Math.max(0.7, Math.min(1.6, Math.sqrt(this.cam.k))) * (0.7 + 0.3 * intro);
    time -= (1 - intro) * 1.6;
    const x = hub.sx, y = hub.sy;
    ctx.save();
    ctx.lineCap = 'butt';
    // Ring 1: three cyan arcs
    ctx.strokeStyle = hexToRgba(CYAN, 0.75);
    ctx.lineWidth = 2;
    const r1 = 30 * z;
    for (let i = 0; i < 3; i++) {
      const a = time * 0.6 + (i * Math.PI * 2) / 3;
      ctx.beginPath(); ctx.arc(x, y, r1, a, a + 1.1); ctx.stroke();
    }
    // Ring 2: tick ring, counter-rotating
    ctx.strokeStyle = hexToRgba(CYAN, 0.32);
    ctx.lineWidth = 1;
    const r2 = 40 * z;
    for (let i = 0; i < 60; i++) {
      const a = -time * 0.25 + (i / 60) * Math.PI * 2;
      const len = i % 5 === 0 ? 5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2);
      ctx.lineTo(x + Math.cos(a) * (r2 + len), y + Math.sin(a) * (r2 + len));
      ctx.stroke();
    }
    // Ring 3: amber segments
    ctx.strokeStyle = hexToRgba(AMBER, 0.6);
    ctx.lineWidth = 1.5;
    const r3 = 52 * z;
    for (let i = 0; i < 2; i++) {
      const a = time * 0.18 + i * Math.PI;
      ctx.beginPath(); ctx.arc(x, y, r3, a, a + 0.55); ctx.stroke();
    }
    ctx.restore();
  }

  private edgePath(ed: REdge): [number, number][] {
    const a = ed.s, b = ed.t;
    if (this.view === 'circle' && a.n.id !== this.meta.hubId && b.n.id !== this.meta.hubId) {
      const o = this.toScreen(0, 0);
      const mx = (a.sx + b.sx) / 2, my = (a.sy + b.sy) / 2;
      const cx = o.x + (mx - o.x) * 0.25, cy = o.y + (my - o.y) * 0.25;
      const pts: [number, number][] = [];
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        pts.push([(1 - t) * (1 - t) * a.sx + 2 * (1 - t) * t * cx + t * t * b.sx, (1 - t) * (1 - t) * a.sy + 2 * (1 - t) * t * cy + t * t * b.sy]);
      }
      return pts;
    }
    return [[a.sx, a.sy], [b.sx, b.sy]];
  }

  private drawEdges(time: number) {
    const { ctx } = this;
    ctx.save();
    const hl = this.focusEdges;
    // Pass 1: base edges. Pass 2: highlighted edges on top.
    for (const pass of [0, 1]) {
      for (const ed of this.edges) {
        const on = !!hl?.has(ed.e.id);
        if ((pass === 1) !== on) continue;
        const rv = Math.min(ed.s.rv, ed.t.rv);
        const vis = Math.min(ed.s.alpha, ed.t.alpha) * rv;
        if (vis < 0.08 && !on) continue;
        let alpha: number;
        let color: string;
        if (on) {
          color = ed.e.kind === 'broken' ? '#ff5a4a' : ed.s.n.id === this.meta.hubId ? CYAN : ed.s.color;
          alpha = 0.95 * rv;
          ctx.lineWidth = 1.6;
        } else {
          color = ed.e.kind === 'broken' ? '#ff5a4a' : '';
          alpha = (hl ? 0.035 : ed.e.kind === 'broken' ? 0.55 : ed.e.kind.startsWith('routine') ? 0.1 : 0.17) * vis;
          if (this.matches && !(this.matches.has(ed.s.n.id) && this.matches.has(ed.t.n.id))) alpha *= 0.3;
          ctx.lineWidth = 1;
        }
        if (this.view === 'orbit') alpha *= 0.3 + ((ed.s.depth + ed.t.depth) / 2) * 0.7;
        ctx.strokeStyle = color ? hexToRgba(color, alpha) : `rgba(${STEEL},${alpha})`;
        ctx.setLineDash(ed.e.kind === 'broken' ? [3, 3] : ed.e.kind.startsWith('routine') ? [1, 3] : []);
        const pts = this.edgePath(ed);
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.stroke();
        if (on && ed.e.kind !== 'broken') {
          // Direction chevron at 60% of the path
          const i = Math.floor((pts.length - 1) * 0.6);
          const p = pts[Math.min(i, pts.length - 2)], q = pts[Math.min(i + 1, pts.length - 1)];
          const t = pts.length === 2 ? 0.6 : 0;
          const px = p[0] + (q[0] - p[0]) * t, py = p[1] + (q[1] - p[1]) * t;
          const ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(px - Math.cos(ang - 0.5) * 6, py - Math.sin(ang - 0.5) * 6);
          ctx.lineTo(px, py);
          ctx.lineTo(px - Math.cos(ang + 0.5) * 6, py - Math.sin(ang + 0.5) * 6);
          ctx.stroke();
          // Signal packet travelling source → target: shows which way the dependency runs.
          if (time) this.drawPacket(pts, time, color);
        }
      }
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  private drawPacket(pts: [number, number][], time: number, color: string) {
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (len < 30) return;
    const SPEED = 140, SEG = 9; // px/s, packet length
    const d0 = ((time * SPEED) % (len + 40)) - 20;
    const at = (d: number): [number, number] => {
      d = Math.max(0, Math.min(len, d));
      for (let i = 1; i < pts.length; i++) {
        const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (d <= l || i === pts.length - 1) { const t = l ? d / l : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
        d -= l;
      }
      return pts[pts.length - 1];
    };
    if (d0 + SEG < 0 || d0 > len) return;
    const a = at(d0), b = at(d0 + SEG);
    const { ctx } = this;
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = hexToRgba(color, 0.35);
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#e9f3f7';
    ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    ctx.restore();
  }

  /** A file changed on disk: two sonar rings off the node, then gone. */
  private drawPings(now: number) {
    const { ctx } = this;
    for (const r of this.nodes) {
      if (!r.ping) continue;
      const p = (now - r.ping) / PING_MS;
      if (p >= 1) { r.ping = 0; continue; }
      if (r.alpha < 0.5) continue;
      const s = this.screenR(r);
      ctx.save();
      ctx.lineWidth = 1.25;
      if (this.reducedMotion || !this.motion) {
        // Gentle variant: a still ring that fades, no movement.
        ctx.strokeStyle = hexToRgba(AMBER, 0.85 * (1 - p));
        ctx.beginPath(); ctx.arc(r.sx, r.sy, s + 8, 0, Math.PI * 2); ctx.stroke();
      } else {
        for (const lag of [0, 0.18]) {
          const q = clamp01((p - lag) / (1 - lag));
          if (q <= 0) continue;
          ctx.strokeStyle = hexToRgba(AMBER, 0.9 * (1 - q));
          ctx.beginPath(); ctx.arc(r.sx, r.sy, s + 3 + easeOutExpo(q) * 26, 0, Math.PI * 2); ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  private drawNode(r: RNode) {
    const a = this.nodeAlpha(r);
    if (a < 0.02) return;
    const { ctx } = this;
    const x = r.sx, y = r.sy;
    const s = this.screenR(r);
    const col = r.color;
    ctx.save();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = hexToRgba(col, a);
    ctx.fillStyle = hexToRgba(col, a * 0.9);
    const n = r.n;
    if (n.missing) {
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = `rgba(255,90,74,${a})`;
      ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(x - s * 0.5, y); ctx.lineTo(x + s * 0.5, y); ctx.stroke();
    } else if (n.type === 'map-root') {
      ctx.fillStyle = `rgba(7,10,12,${Math.min(1, a + 0.2)})`;
      hexPath(ctx, x, y, s);
      ctx.fill();
      ctx.lineWidth = n.id === this.meta.hubId ? 2 : 1.5;
      ctx.stroke();
      ctx.fillStyle = hexToRgba(col, a);
      hexPath(ctx, x, y, s * 0.38);
      ctx.fill();
    } else if (n.type === 'project') {
      ctx.fillStyle = `rgba(7,10,12,${a})`;
      ctx.fillRect(x - s, y - s, s * 2, s * 2);
      ctx.strokeRect(x - s, y - s, s * 2, s * 2);
      ctx.fillStyle = hexToRgba(col, a);
      ctx.fillRect(x - s * 0.45, y - s * 0.45, s * 0.9, s * 0.9);
    } else if (n.type === 'skill') {
      ctx.beginPath();
      ctx.moveTo(x, y - s * 1.2); ctx.lineTo(x + s * 1.2, y); ctx.lineTo(x, y + s * 1.2); ctx.lineTo(x - s * 1.2, y); ctx.closePath();
      ctx.fill();
    } else if (n.type === 'log') {
      ctx.beginPath();
      ctx.moveTo(x, y - s * 1.1); ctx.lineTo(x + s, y + s * 0.75); ctx.lineTo(x - s, y + s * 0.75); ctx.closePath();
      ctx.fill();
    } else if (n.type === 'routine') {
      ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, s * 0.62, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, s * 0.25, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
    }
    if (this.matches?.has(n.id)) {
      ctx.strokeStyle = hexToRgba(AMBER, 0.9);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, s + 5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  private drawLabels(order: RNode[]) {
    const sel = this.selection?.kind === 'node' ? this.selection.id : null;
    const z = this.cam.k;
    // Collision grid: skip labels that would overlap an already placed one.
    const placed: [number, number, number, number][] = [...this.reserved];
    const ranked = [...order].sort((a, b) => this.labelRank(b) - this.labelRank(a));
    for (const r of ranked) {
      const n = r.n;
      const a = this.nodeAlpha(r);
      if (a < 0.12) continue;
      const important = n.id === sel || n.id === this.hover || this.focusSet?.has(n.id) || this.matches?.has(n.id);
      const always = n.type === 'map-root';
      if (!important && !(this.labels && (always || z > 0.55))) continue;
      if (!this.labels && !important) continue;
      const s = this.screenR(r);
      const hub = n.id === this.meta.hubId;
      const text = hub ? n.title.toUpperCase() : n.missing ? `${n.title} · missing` : n.title;
      const size = hub ? 12 : n.type === 'map-root' ? 11 : 10;
      const font = hub || n.type === 'map-root' ? FONT_UI : FONT_MONO;
      this.ctx.font = `${hub || n.type === 'map-root' ? 600 : 400} ${size}px ${font}`;
      const w = this.ctx.measureText(text).width + (hub || n.type === 'map-root' ? text.length * 1.2 : 0);
      let lx: number, ly: number, align: CanvasTextAlign;
      if (hub) { lx = r.sx; ly = r.sy + 74 * Math.max(0.7, Math.min(1.6, Math.sqrt(z))); align = 'center'; }
      else if (this.view === 'circle' || this.view === 'rings') {
        const o = this.toScreen(0, 0);
        const dx = r.sx - o.x;
        // Labels point away from the centre so they never cross the hub or the ring ruler.
        align = dx >= 0 ? 'left' : 'right';
        lx = r.sx + (dx >= 0 ? s + 6 : -s - 6);
        ly = r.sy + 3.5;
      } else if (this.view === 'timeline') { lx = r.sx - 3; ly = r.sy - s - 5; align = 'left'; }
      else { lx = r.sx + s + 5; ly = r.sy + 3.5; align = 'left'; }
      const x0 = align === 'center' ? lx - w / 2 : align === 'right' ? lx - w : lx;
      const box: [number, number, number, number] = [x0 - 2, ly - size, x0 + w + 2, ly + 3];
      if (!important && placed.some((p) => !(box[2] < p[0] || box[0] > p[2] || box[3] < p[1] || box[1] > p[3]))) continue;
      placed.push(box);
      if (important && !hub) {
        this.ctx.fillStyle = 'rgba(7,10,12,0.82)';
        this.ctx.fillRect(box[0] - 2, box[1] - 1, box[2] - box[0] + 4, box[3] - box[1] + 2);
      }
      const col = n.missing ? '#ff7a6a' : important ? '#e9f3f7' : hub ? AMBER : n.type === 'map-root' ? r.color : 'rgba(200,215,225,0.78)';
      this.text(text, lx, ly, col, size, align, font, hub || n.type === 'map-root', Math.min(1, a + 0.15), hub || n.type === 'map-root' ? 600 : 400);
    }
  }

  private labelRank(r: RNode) {
    const n = r.n;
    if (n.id === this.meta.hubId) return 100;
    if (this.selection?.kind === 'node' && this.selection.id === n.id) return 99;
    if (n.id === this.hover) return 98;
    if (this.focusSet?.has(n.id)) return 90;
    if (n.type === 'map-root') return 80;
    if (this.view === 'orbit') return 10 + r.depth * 10 + r.deg * 0.1;
    return 10 + r.deg;
  }

  private drawSelection(time: number, now: number) {
    const sel = this.selection;
    if (!sel || sel.kind !== 'node') return;
    const r = this.nodeMap.get(sel.id);
    if (!r) return;
    const { ctx } = this;
    // Lock-on: brackets close in from wide and faint, then breathe.
    const lock = this.reducedMotion ? 1 : easeOutExpo(clamp01((now - this.selT0) / LOCK_MS));
    const s = this.screenR(r) + 7 + (1 - lock) * 18 + (this.motion && !this.reducedMotion ? Math.sin(time * 4) * 1.2 : 0);
    const L = 5;
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.65 * lock;
    ctx.strokeStyle = '#e9f3f7';
    ctx.lineWidth = 1.5;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      const cx = r.sx + sx * s, cy = r.sy + sy * s;
      ctx.beginPath();
      ctx.moveTo(cx - sx * L, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy - sy * L);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTooltip() {
    if (!this.hover || this.drag) return;
    const r = this.nodeMap.get(this.hover);
    if (!r) return;
    const { ctx } = this;
    const n = r.n;
    const l1 = n.title;
    const l2 = `${n.type.toUpperCase()} · ${DOMAIN_META[n.domain].short.toUpperCase()} · ${n.missing ? 'NO FILE' : n.updated}`;
    ctx.save();
    ctx.font = `500 11px ${FONT_MONO}`;
    const w = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width * 0.92) + 20;
    const h = 40;
    let x = r.sx + 16, y = r.sy - h - 12;
    if (x + w > this.W - 8) x = r.sx - w - 16;
    if (y < 8) y = r.sy + 16;
    const c = 6;
    ctx.beginPath();
    ctx.moveTo(x + c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h - c); ctx.lineTo(x + w - c, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + c); ctx.closePath();
    ctx.fillStyle = 'rgba(8,12,15,0.94)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(r.color, 0.7);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#e9f3f7';
    ctx.textAlign = 'left';
    ctx.fillText(l1, x + 10, y + 17);
    ctx.font = `400 9.5px ${FONT_MONO}`;
    ctx.fillStyle = hexToRgba(r.color, 0.95);
    ctx.fillText(l2, x + 10, y + 31);
    ctx.restore();
  }

  private text(t: string, x: number, y: number, color: string, size: number, align: CanvasTextAlign, font: string, caps = false, alpha = 1, weight = 500) {
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.font = `${weight} ${size}px ${font}`;
    if ('letterSpacing' in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = caps ? '0.12em' : '0px';
    ctx.textAlign = align;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(6,8,10,0.9)';
    ctx.lineWidth = 3;
    ctx.strokeText(t, x, y);
    ctx.fillStyle = color;
    ctx.fillText(t, x, y);
    if (caps) {
      const w = ctx.measureText(t).width;
      const x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
      this.reserved.push([x0 - 3, y - size - 1, x0 + w + 3, y + 3]);
    }
    ctx.restore();
  }

  /** Current screen position of a node (for anchoring DOM overlays). */
  screenPos(id: string) {
    const r = this.nodeMap.get(id);
    return r ? { x: r.sx, y: r.sy } : null;
  }
}

function hexPath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
