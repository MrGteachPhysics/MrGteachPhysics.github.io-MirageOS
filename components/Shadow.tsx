'use client';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GraphEngine, type Selection } from '@/lib/engine';
import { useWorkspace, folderPickerSupported, type SourceKind } from '@/lib/source';
import { DOMAINS, NODE_TYPES, VIEWS, type Domain, type FilterDomain, type NodeType, type ViewName, type Workspace } from '@/lib/types';
import { DOMAIN_META, domainColor } from '@/lib/domains';
import { appendQueueItems, appendRun, localStamp, mapCheck, noteTemplate, QUEUE_PATH, RUNS_PATH, setFrontmatterKey, setQueueStatus, slugify } from '@/lib/parse';
import { COMMANDS, isCommand, parseCommand, stripSlash, type Command } from '@/lib/commands';
import { rel } from '@/lib/time';
import { Inspector } from './Inspector';
import { PulsePanel } from './PulsePanel';
import { FilesPanel } from './FilesPanel';
import { IconClose, IconDisk, IconDock, IconFiles, IconFit, IconInspect, IconLabels, IconMark, IconMission, IconMotion, IconPulse, IconSearch } from './Icons';
import type { MissionRequest } from './mission/Mission';

// MISSION // TRANSIT loads on first open, in its own bundle.
const Mission = dynamic(() => import('./mission/Mission'));

export interface Actions {
  select(id: string | null): void;
  selectEdge(id: string): void;
  focus(d: FilterDomain): void;
  saveFile(path: string, content: string): Promise<void>;
  addLink(fromId: string, toId: string): Promise<void>;
  createNote(domain: Domain, title: string, opts?: { linkFrom?: string; id?: string; type?: NodeType }): Promise<void>;
  setQueue(id: string, status: 'done' | 'dismissed' | 'open'): Promise<void>;
  runRoutine(id: string): Promise<void>;
  logRun(id: string, status: string): Promise<void>;
  openFile(path: string): void;
  openPulse(routineId?: string): void;
  flash(text: string, tone?: 'ok' | 'err' | 'info'): void;
}

const VIEW_LABEL: Record<ViewName, string> = { rings: 'RINGS', circle: 'CIRCLE', areas: 'AREAS', links: 'LINKS', timeline: 'TIMELINE', orbit: '3D ORBIT' };
const TYPE_GLYPH: Record<NodeType, string> = { 'map-root': 'hex', note: 'dot', skill: 'diamond', routine: 'ring', project: 'square', log: 'tri' };
type DockTab = 'inspect' | 'pulse' | 'files';

export default function Shadow() {
  const W = useWorkspace();
  const { ws, source } = W;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GraphEngine | null>(null);
  const cmdRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [view, setView] = useState<ViewName>('rings');
  // MISSION is a module over the stage, not a graph layout: the graph keeps its view underneath.
  const [mission, setMission] = useState(false);
  const [missionMounted, setMissionMounted] = useState(false);
  const [missionReq, setMissionReq] = useState<MissionRequest | null>(null);
  const openMission = useCallback((kind: MissionRequest['kind'] = 'open', text = '') => {
    setMission(true);
    setMissionMounted(true);
    setMissionReq((r) => ({ n: (r?.n ?? 0) + 1, kind, text }));
  }, []);
  const showView = useCallback((v: ViewName) => { setView(v); setMission(false); }, []);
  const [domains, setDomains] = useState<Set<FilterDomain>>(new Set());
  const [types, setTypes] = useState<Set<NodeType>>(new Set());
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState<Selection>(null);
  const [dock, setDock] = useState<DockTab | null>('inspect');
  const [labels, setLabels] = useState(true);
  const [motion, setMotion] = useState(true);
  // First paint only: the bezel lands once, then the class goes so later dock toggles stay instant.
  const [intro, setIntro] = useState(true);
  useEffect(() => { const t = setTimeout(() => setIntro(false), 700); return () => clearTimeout(t); }, []);
  const [reduced, setReduced] = useState(false);
  const [filePath, setFilePath] = useState<string | null>(null);
  const [routineOpen, setRoutineOpen] = useState<string | null>(null);
  const [cmd, setCmd] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [help, setHelp] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'err' | 'info'; t: number } | null>(null);
  const [now, setNow] = useState(0); // set after mount: the clock must not differ between server and client render
  const pendingSelect = useRef<string | null>(null);

  /* ---------- clock & reduced motion ---------- */
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    // On narrow screens the dock is a sheet over the graph: start with it closed.
    if (window.innerWidth < 980) setDock(null);
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => { setReduced(mq.matches); if (mq.matches) setMotion(false); };
    apply();
    mq.addEventListener('change', apply);
    return () => { clearInterval(t); mq.removeEventListener('change', apply); };
  }, []);

  const flash = useCallback((text: string, tone: 'ok' | 'err' | 'info' = 'info') => setMsg({ text, tone, t: Date.now() }), []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), msg.tone === 'err' ? 9000 : 4500);
    return () => clearTimeout(t);
  }, [msg]);
  useEffect(() => { if (W.error) flash(W.error, 'err'); }, [W.error, flash]);

  /* ---------- engine ---------- */
  useEffect(() => {
    if (!canvasRef.current) return;
    const eng = new GraphEngine(canvasRef.current, {
      onSelect: (sel) => {
        setSelection(sel);
        if (sel) setDock('inspect');
      },
    });
    engineRef.current = eng;
    return () => { eng.destroy(); engineRef.current = null; };
  }, []);

  useEffect(() => { if (ws) engineRef.current?.setData(ws.nodes, ws.edges); }, [ws]);
  useEffect(() => { engineRef.current?.setView(view); }, [view]);
  useEffect(() => { engineRef.current?.setLabels(labels); }, [labels]);
  // The graph's ambient loop stops while MISSION covers it.
  useEffect(() => { const e = engineRef.current; if (e) { e.reducedMotion = reduced; e.setMotion(motion && !mission); } }, [motion, reduced, mission]);
  useEffect(() => { engineRef.current?.setSelection(selection); }, [selection]);

  const visible = useMemo(() => {
    if (!ws || (!domains.size && !types.size)) return null;
    return new Set(ws.nodes.filter((n) => (!domains.size || domains.has(n.domain as FilterDomain)) && (!types.size || types.has(n.type))).map((n) => n.id));
  }, [ws, domains, types]);
  // Filters re-frame the camera; a selection hidden by the filter is dropped.
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setFilter(visible);
    eng.fit();
    setSelection((sel) => (sel?.kind === 'node' && visible && !visible.has(sel.id) ? null : sel));
  }, [visible]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!ws || q.length < 2) return null;
    return ws.nodes.filter((n) => [n.id, n.title, n.path ?? '', n.summary, n.tags.join(' ')].join(' ').toLowerCase().includes(q)).sort((a, b) => Number(!a.title.toLowerCase().includes(q)) - Number(!b.title.toLowerCase().includes(q)));
  }, [ws, search]);
  useEffect(() => { engineRef.current?.setMatches(matches ? new Set(matches.map((m) => m.id)) : null); }, [matches]);

  // Drop a selection whose node vanished (file deleted on disk); pick up a just-created node.
  useEffect(() => {
    if (!ws) return;
    if (pendingSelect.current && ws.byId.has(pendingSelect.current)) {
      const id = pendingSelect.current;
      pendingSelect.current = null;
      setSelection({ kind: 'node', id });
      setDock('inspect');
      requestAnimationFrame(() => engineRef.current?.focusNode(id));
      return;
    }
    if (selection?.kind === 'node' && !ws.byId.has(selection.id)) setSelection(null);
    if (selection?.kind === 'edge' && !ws.edges.some((e) => e.id === selection.id)) setSelection(null);
  }, [ws, selection]);

  /* ---------- actions (all writes go to files) ---------- */
  const fileContent = useCallback((p: string) => W.fileMap.get(p)?.content, [W.fileMap]);

  const actions: Actions = useMemo(() => ({
    select(id) {
      setSelection(id ? { kind: 'node', id } : null);
      if (id) { setDock('inspect'); engineRef.current?.focusNode(id); }
    },
    selectEdge(id) { setSelection({ kind: 'edge', id }); setDock('inspect'); },
    focus(d) { setDomains(new Set([d])); },
    async saveFile(path, content) {
      await W.write(path, content);
      flash(`${source?.persistent ? 'wrote' : 'saved in memory'} ${path}`, 'ok');
    },
    async addLink(fromId, toId) {
      if (!ws) return;
      const from = ws.byId.get(fromId);
      const to = ws.byId.get(toId) ?? ws.nodes.find((n) => n.title.toLowerCase() === toId.toLowerCase());
      if (!from?.path) return flash(`cannot link from ${fromId}: it has no file`, 'err');
      if (!to) return flash(`no node "${toId}". Create it first with: new <domain> <title>`, 'err');
      const c = fileContent(from.path) ?? '';
      const cur = ws.edges.filter((e) => e.source === from.id && e.kind === 'frontmatter').map((e) => e.target);
      if (cur.includes(to.id)) return flash(`${from.id} already links ${to.id}`);
      let next = setFrontmatterKey(c, 'links', [...cur, to.id]);
      next = setFrontmatterKey(next, 'updated', localStamp().slice(0, 10));
      try { await W.write(from.path, next); flash(`linked ${from.id} → ${to.id} in ${from.path}`, 'ok'); } catch (e) { flash(`write failed: ${(e as Error).message}`, 'err'); }
    },
    async createNote(domain, title, opts = {}) {
      if (!ws) return;
      const id = opts.id ?? slugify(title);
      if (ws.byId.has(id) && !ws.byId.get(id)!.missing) { actions.select(id); return flash(`${id} already exists`); }
      const dir = domain === 'core' ? '' : `${domain}/`;
      let path = `${dir}${id}.md`;
      for (let i = 2; W.fileMap.has(path); i++) path = `${dir}${id}-${i}.md`;
      const hub = domain === 'core' ? 'map' : domain;
      const links = [ws.byId.has(hub) ? hub : null, opts.linkFrom && opts.linkFrom !== hub ? opts.linkFrom : null].filter(Boolean) as string[];
      try {
        await W.write(path, noteTemplate({ id, title, type: opts.type ?? 'note', domain, links }));
        if (opts.linkFrom) {
          const src = ws.byId.get(opts.linkFrom);
          if (src?.path) {
            const cur = ws.edges.filter((e) => e.source === src.id && e.kind === 'frontmatter').map((e) => e.target);
            await W.write(src.path, setFrontmatterKey(fileContent(src.path) ?? '', 'links', [...cur, id]));
          }
        }
        pendingSelect.current = id;
        flash(`created ${path}`, 'ok');
      } catch (e) { flash(`create failed: ${(e as Error).message}`, 'err'); }
    },
    async setQueue(id, status) {
      try {
        await W.write(QUEUE_PATH, setQueueStatus(fileContent(QUEUE_PATH), id, status));
        flash(`${id} → ${status}`, 'ok');
      } catch (e) { flash(`queue write failed: ${(e as Error).message}`, 'err'); }
    },
    async runRoutine(id) {
      if (!ws) return;
      const r = ws.routines.find((x) => x.id === id);
      if (r?.action !== 'map-check') return flash(`${id} is an agent routine: copy its command and run it in Claude Code`);
      const found = mapCheck(ws);
      const { content, added } = appendQueueItems(fileContent(QUEUE_PATH), found);
      try {
        if (added) await W.write(QUEUE_PATH, content);
        const note = found.length ? `${found.length} finding${found.length === 1 ? '' : 's'}, ${added} new` : 'clean';
        await W.write(RUNS_PATH, appendRun(fileContent(RUNS_PATH), { routine: id, at: localStamp(), status: found.length ? 'flagged' : 'ok', note }));
        flash(`map check: ${note}`, found.length ? 'info' : 'ok');
      } catch (e) { flash(`run failed: ${(e as Error).message}`, 'err'); }
    },
    async logRun(id, status) {
      try {
        await W.write(RUNS_PATH, appendRun(fileContent(RUNS_PATH), { routine: id, at: localStamp(), status, note: 'logged by hand' }));
        flash(`logged run: ${id}`, 'ok');
      } catch (e) { flash(`log failed: ${(e as Error).message}`, 'err'); }
    },
    openFile(path) { setFilePath(path); setDock('files'); },
    openPulse(routineId) { setDock('pulse'); if (routineId) setRoutineOpen(routineId); },
    flash,
  }), [W, ws, source, flash, fileContent]);

  /* ---------- commands ---------- */
  const resolveTarget = useCallback((t: string, w: Workspace) => {
    const k = t.toLowerCase();
    return w.byId.get(t) ?? w.byPath.get(t) ?? w.nodes.find((n) => n.id.toLowerCase() === k || n.title.toLowerCase() === k || n.path?.toLowerCase() === k)
      ?? w.nodes.find((n) => n.title.toLowerCase().includes(k) || n.id.includes(k));
  }, []);

  const run = useCallback(async (c: Command) => {
    const eng = engineRef.current;
    switch (c.kind) {
      case 'view': showView(c.view); return flash(`view → ${VIEW_LABEL[c.view]}`);
      case 'focus':
        if (c.domain === 'all') setDomains(new Set());
        else setDomains((d) => new Set(d).add(c.domain as FilterDomain));
        return flash(c.domain === 'all' ? 'all domains' : `focus ${c.domain}`);
      case 'type':
        if (c.type === 'all') setTypes(new Set());
        else setTypes((t) => { const s = new Set(t); if (s.has(c.type as NodeType)) s.delete(c.type as NodeType); else s.add(c.type as NodeType); return s; });
        return;
      case 'open': {
        const t = c.target.toLowerCase();
        if (['routines', 'routine', 'pulse', 'queue'].includes(t)) { setDock('pulse'); return; }
        if (['files', 'file', 'tree'].includes(t)) { setDock('files'); return; }
        if (['inspect', 'inspector'].includes(t)) { setDock('inspect'); return; }
        if (!ws) return;
        const n = resolveTarget(c.target, ws);
        if (n) return actions.select(n.id);
        if (W.fileMap.has(c.target)) return actions.openFile(c.target);
        return flash(`nothing matches "${c.target}"`, 'err');
      }
      case 'find': setSearch(c.text); return;
      case 'new': return actions.createNote(c.domain, c.title);
      case 'link': return actions.addLink(c.from, c.to);
      case 'run': {
        const id = ['map-check', 'mapcheck', 'nightly-map-check'].includes(c.routine) ? 'nightly-map-check' : c.routine;
        return actions.runRoutine(id);
      }
      case 'source':
        if (c.source === 'folder' && !folderPickerSupported()) return flash('this browser has no folder access API; use Chrome, Edge or Arc, or run the server with WORKSPACE_DIR', 'err');
        return W.switchTo(c.source as SourceKind);
      case 'toggle':
        if (c.what === 'labels') setLabels((v) => !v);
        if (c.what === 'motion') setMotion((v) => !v);
        if (c.what === 'dock') setDock((d) => (d ? null : 'inspect'));
        return;
      case 'fit': return eng?.fit();
      case 'clear':
        setSearch(''); setDomains(new Set()); setTypes(new Set()); setSelection(null); setHelp(false);
        eng?.fit();
        return flash('cleared filters, search and selection');
      case 'help': setHelp((h) => !h); return;
      case 'error': return flash(c.message, 'err');
      case 'mission':
        openMission(c.sub, c.text);
        if (c.sub === 'open') flash('MISSION // TRANSIT');
        if (c.sub === 'ret') flash(c.text ? `searching RET stops for "${c.text}"` : 'refreshing live RET departures');
        return;
    }
  }, [W, ws, actions, flash, resolveTarget, openMission, showView]);

  const submitCmd = useCallback(() => {
    const text = cmd.trim();
    if (!text) return;
    setHistory((h) => [text, ...h.filter((x) => x !== text)].slice(0, 40));
    setHistIdx(-1);
    const c = parseCommand(text);
    if (c) { if (c.kind !== 'find') setSearch(''); run(c); setCmd(''); return; }
    // Plain text: search and jump to the best match.
    setSearch(text);
    if (ws) {
      const q = text.toLowerCase();
      const best = ws.nodes.find((n) => n.title.toLowerCase().includes(q) || n.id.includes(q));
      if (best) actions.select(best.id);
      // A sentence that matches no note is a message for the MISSION dispatcher.
      else if (stripSlash(text).split(/\s+/).length >= 3) { setSearch(''); openMission('ask', stripSlash(text)); }
      else flash(`no match for "${text}"`, 'err');
    }
    setCmd('');
  }, [cmd, run, ws, actions, flash, openMission]);

  const suggestions = useMemo(() => {
    const t = stripSlash(cmd).toLowerCase();
    if (!t) return [];
    const out: { label: string; hint: string; fill: string }[] = [];
    const [head, ...rest] = t.split(/\s+/);
    const arg = rest.join(' ');
    if (!rest.length && !t.endsWith(' ')) {
      for (const c of COMMANDS) {
        const w = c.usage.split(' ')[0];
        if (w.startsWith(head) && w !== head) out.push({ label: c.usage, hint: c.about, fill: `${w} ` });
      }
    }
    if (head === 'view') VIEWS.filter((v) => v.startsWith(arg)).forEach((v) => out.push({ label: `view ${v}`, hint: VIEW_LABEL[v], fill: `view ${v}` }));
    if (head === 'focus') ['all', ...DOMAINS].filter((d) => d.startsWith(arg)).forEach((d) => out.push({ label: `focus ${d}`, hint: d === 'all' ? 'every domain' : DOMAIN_META[d as FilterDomain].label, fill: `focus ${d}` }));
    if (head === 'type') ['all', ...NODE_TYPES].filter((d) => d.startsWith(arg)).forEach((d) => out.push({ label: `type ${d}`, hint: 'toggle filter', fill: `type ${d}` }));
    if (head === 'new' && rest.length <= 1) ['core', ...DOMAINS].filter((d) => d.startsWith(arg)).forEach((d) => out.push({ label: `new ${d} <title>`, hint: `writes ${d === 'core' ? '' : d + '/'}<slug>.md`, fill: `new ${d} ` }));
    if ((head === 'open' || !isCommand(t)) && ws) {
      const q = head === 'open' ? arg : t;
      if (q.length >= 1) {
        ws.nodes.filter((n) => n.title.toLowerCase().includes(q) || n.id.includes(q)).slice(0, 6)
          .forEach((n) => out.push({ label: n.title, hint: `${n.type} · ${n.path ?? n.domain}`, fill: `open ${n.id}` }));
      }
    }
    return out.slice(0, 7);
  }, [cmd, ws]);

  // Live search while typing plain text in the command bar.
  useEffect(() => {
    const t = cmd.trim();
    // Skip while the text could still become a command word ("ope" → "open").
    const head = t.split(/\s+/)[0]?.toLowerCase() ?? '';
    const maybeCmd = !t.includes(' ') && COMMANDS.some((c) => c.usage.split(' ')[0].startsWith(head));
    if (t && !isCommand(t) && !maybeCmd) setSearch(t);
  }, [cmd]);

  /* ---------- global keys ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable;
      if (e.key === '/' && !typing) { e.preventDefault(); cmdRef.current?.focus(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (help) setHelp(false);
        else if (mission) setMission(false);
        else if (selection) setSelection(null);
        else if (search || domains.size || types.size) { setSearch(''); setDomains(new Set()); setTypes(new Set()); }
        return;
      }
      const vi = '123456'.indexOf(e.key);
      if (vi >= 0) { showView(VIEWS[vi]); return; }
      if (e.key === '7') { if (mission) setMission(false); else openMission(); return; }
      const k = e.key.toLowerCase();
      if (k === 'l') setLabels((v) => !v);
      else if (k === 'm') setMotion((v) => !v);
      else if (k === 'f') engineRef.current?.fit();
      else if (k === 'i') setDock('inspect');
      else if (k === 'p') setDock('pulse');
      else if (k === 'e') setDock('files');
      else if (k === ']') setDock((d) => (d ? null : 'inspect'));
      else if (k === '=' || k === '+') engineRef.current?.zoomBy(1.25);
      else if (k === '-') engineRef.current?.zoomBy(0.8);
      else if (k === '?') setHelp((h) => !h);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [help, selection, search, domains, types, mission, showView, openMission]);

  // Refit when the dock opens/closes (stage width changes).
  useEffect(() => { const t = setTimeout(() => engineRef.current?.fit(), 60); return () => clearTimeout(t); }, [dock === null]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- derived counters ---------- */
  const counts = useMemo(() => {
    if (!ws) return null;
    const real = ws.nodes.filter((n) => !n.missing);
    const byD = new Map<string, number>();
    const byT = new Map<string, number>();
    for (const n of real) { byD.set(n.domain, (byD.get(n.domain) ?? 0) + 1); byT.set(n.type, (byT.get(n.type) ?? 0) + 1); }
    return {
      files: ws.files.length,
      links: ws.edges.filter((e) => e.kind !== 'broken').length,
      broken: ws.edges.filter((e) => e.kind === 'broken').length,
      routines: ws.routines.length,
      runs: ws.runs.length,
      open: ws.queue.filter((q) => q.status === 'open').length,
      byD, byT, total: real.length,
    };
  }, [ws]);

  const clock = new Date(now);
  const time = !now ? '--:--:--' : `${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}:${String(clock.getSeconds()).padStart(2, '0')}`;

  return (
    <div className={`shell${dock ? '' : ' dock-closed'}${intro ? ' intro' : ''}`}>
      {/* ================= TOP HUD ================= */}
      <header className="topbar">
        <div className="brand" aria-label="SHADOW AI OS">
          <IconMark className="brand-mark" />
          <span className="brand-name">SHADOW</span>
          <span className="brand-sub">// AI OS</span>
        </div>
        <nav className="views" aria-label="Views">
          {VIEWS.map((v, i) => (
            <button key={v} type="button" className={`view-tab${view === v && !mission ? ' on' : ''}`} aria-pressed={view === v && !mission} onClick={() => showView(v)} title={`${VIEW_LABEL[v]} (${i + 1})`}>
              {VIEW_LABEL[v]}<span className="kbd-hint">{i + 1}</span>
            </button>
          ))}
        </nav>
        {/* Outside the scrolling tab strip, so it is never squeezed off-screen. */}
        <button type="button" className={`view-tab view-tab-mission${mission ? ' on' : ''}`} aria-pressed={mission} onClick={() => (mission ? setMission(false) : openMission())} title="MISSION // TRANSIT: departure scheduler and live RET board (7)">
          <IconMission size={13} /> MISSION<span className="kbd-hint">7</span>
        </button>
        <div className="counters mono" aria-live="polite">
          {counts ? (
            <>
              <span><Count v={counts.files} /> files</span>
              <span><Count v={counts.links} /> links</span>
              <span><Count v={counts.routines} /> routines</span>
              <span><Count v={counts.runs} /> runs</span>
            </>
          ) : <span className="dim">reading workspace…</span>}
        </div>
        <div className="hud-controls">
          <label className="search">
            <IconSearch size={14} />
            <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="search / jump" aria-label="Search nodes"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && matches?.[0]) { actions.select(matches[0].id); }
                if (e.key === 'Escape') { setSearch(''); (e.target as HTMLInputElement).blur(); }
              }} />
            {matches && <span className="mono small search-n">{matches.length}</span>}
          </label>
          <button type="button" className={`hud-btn${labels ? ' on' : ''}`} aria-pressed={labels} onClick={() => setLabels(!labels)} title="Labels (L)"><IconLabels /> labels</button>
          <button type="button" className={`hud-btn${motion ? ' on' : ''}`} aria-pressed={motion} onClick={() => setMotion(!motion)} title={reduced ? 'Reduced motion is on in your system settings' : 'Motion (M)'} disabled={reduced}><IconMotion /> motion</button>
          <button type="button" className="hud-btn" onClick={() => engineRef.current?.fit()} title="Fit / reset camera (F)"><IconFit /> fit</button>
          <button type="button" className={`hud-btn icon-only${dock ? ' on' : ''}`} aria-pressed={!!dock} onClick={() => setDock(dock ? null : 'inspect')} title="Toggle dock (])" aria-label="Toggle dock"><IconDock /></button>
        </div>
      </header>

      {/* ================= STAGE ================= */}
      <main className={`stage${mission ? ' mission-on' : ''}`}>
        <canvas ref={canvasRef} className="graph" aria-label={`Workspace graph, ${VIEW_LABEL[view]} view. Use the command bar or the search field to select nodes.`} />

        <div className="filters" role="toolbar" aria-label="Filters" hidden={mission}>
          <div className="chip-row">
            <button type="button" className={`chip${!domains.size ? ' on' : ''}`} aria-pressed={!domains.size} onClick={() => setDomains(new Set())}>
              all areas <span className="chip-n">{counts?.total ?? 0}</span>
            </button>
            {DOMAINS.map((d) => {
              const on = domains.has(d);
              return (
                <button key={d} type="button" className={`chip${on ? ' on' : ''}`} aria-pressed={on} style={{ ['--c' as string]: domainColor(d) }}
                  onClick={(e) => {
                    setDomains((cur) => {
                      const s = e.shiftKey || e.metaKey ? new Set(cur) : new Set<FilterDomain>();
                      if (cur.has(d) && (e.shiftKey || e.metaKey || cur.size === 1)) s.delete(d); else s.add(d);
                      return s;
                    });
                  }}
                  title={`${DOMAIN_META[d].label} · shift-click to add`}>
                  <span className="chip-sw" />{d} <span className="chip-n">{counts?.byD.get(d) ?? 0}</span>
                </button>
              );
            })}
          </div>
          <div className="chip-row">
            {NODE_TYPES.map((t) => {
              const on = types.has(t);
              return (
                <button key={t} type="button" className={`chip chip-type${on ? ' on' : ''}`} aria-pressed={on}
                  onClick={() => setTypes((cur) => { const s = new Set(cur); if (s.has(t)) s.delete(t); else s.add(t); return s; })}>
                  <span className={`glyph glyph-${TYPE_GLYPH[t]}`} aria-hidden />{t} <span className="chip-n">{counts?.byT.get(t) ?? 0}</span>
                </button>
              );
            })}
            {(counts?.broken ?? 0) > 0 && (
              <span className="chip chip-warn mono" title="Links whose target file does not exist">
                <span className="glyph glyph-ghost" aria-hidden />{counts!.broken} broken
              </span>
            )}
          </div>
        </div>

        <div className="readout mono" aria-hidden hidden={mission}>
          <span>VIEW // {VIEW_LABEL[view]}</span>
          <span>{visible ? `${visible.size} / ${counts?.total ?? 0}` : counts?.total ?? 0} NODES</span>
          {view === 'orbit' && <span className="dim">DRAG TO ORBIT · SHIFT-DRAG TO PAN</span>}
          {view !== 'orbit' && <span className="dim">DRAG TO PAN · WHEEL TO ZOOM</span>}
        </div>

        {W.state === 'connecting' && !ws && (
          <div className="boot mono" role="status">
            <span className="boot-bar" /> MOUNTING WORKSPACE…
          </div>
        )}

        {missionMounted && ws && (
          <div className="mission-layer" hidden={!mission}>
            <Mission active={mission} files={ws.files} fileMap={W.fileMap} write={W.write} writable={!!source?.writable} persistent={!!source?.persistent}
              flash={flash} motion={motion && !reduced} now={now} request={missionReq} />
          </div>
        )}

        {help && (
          <div className="help" role="dialog" aria-label="Commands and keys">
            <div className="help-head">
              <span>COMMANDS</span>
              <button type="button" className="icon-btn" aria-label="Close help" onClick={() => setHelp(false)}><IconClose size={14} /></button>
            </div>
            <table>
              <tbody>
                {COMMANDS.map((c) => <tr key={c.usage}><td className="mono">{c.usage}</td><td className="dim">{c.about}</td></tr>)}
              </tbody>
            </table>
            <div className="help-head"><span>KEYS</span></div>
            <p className="mono small keys">
              <kbd>/</kbd> command · <kbd>⌘K</kbd> search · <kbd>1</kbd>–<kbd>6</kbd> views · <kbd>7</kbd> mission · <kbd>L</kbd> labels · <kbd>M</kbd> motion · <kbd>F</kbd> fit · <kbd>I</kbd> inspect · <kbd>P</kbd> pulse · <kbd>E</kbd> files · <kbd>]</kbd> dock · <kbd>+</kbd>/<kbd>−</kbd> zoom · <kbd>ESC</kbd> clear
            </p>
          </div>
        )}
      </main>

      {/* ================= DOCK ================= */}
      {dock && ws && (
        <aside className="dock" aria-label="Dock">
          <div className="dock-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={dock === 'inspect'} className={`dock-tab${dock === 'inspect' ? ' on' : ''}`} onClick={() => setDock('inspect')}><IconInspect size={14} /> INSPECT</button>
            <button type="button" role="tab" aria-selected={dock === 'pulse'} className={`dock-tab${dock === 'pulse' ? ' on' : ''}`} onClick={() => setDock('pulse')}>
              <IconPulse size={14} /> PULSE {counts && counts.open > 0 && <span className="badge">{counts.open}</span>}
            </button>
            <button type="button" role="tab" aria-selected={dock === 'files'} className={`dock-tab${dock === 'files' ? ' on' : ''}`} onClick={() => setDock('files')}><IconFiles size={14} /> FILES</button>
            <button type="button" className="icon-btn dock-close" aria-label="Close dock" onClick={() => setDock(null)}><IconClose size={14} /></button>
          </div>
          <div className="dock-body" role="tabpanel">
            {dock === 'inspect' && <Inspector ws={ws} selection={selection} fileMap={W.fileMap} actions={actions} persistent={!!source?.persistent} now={now} />}
            {dock === 'pulse' && <PulsePanel ws={ws} actions={actions} now={now} expanded={routineOpen} setExpanded={setRoutineOpen} />}
            {dock === 'files' && <FilesPanel ws={ws} path={filePath} setPath={setFilePath} actions={actions} persistent={!!source?.persistent} sourceLabel={source?.label ?? ''} sourceKind={source?.kind ?? ''} onSource={(k) => run({ kind: 'source', source: k })} now={now} />}
          </div>
        </aside>
      )}

      {/* ================= COMMAND BAR ================= */}
      <footer className="cmdbar">
        <div className="cmd">
          <span className="cmd-prompt mono" aria-hidden>shadow<span className="dim">:</span><span className="cyan">~</span><span className="amber">❯</span></span>
          <input
            ref={cmdRef}
            className="cmd-input mono"
            value={cmd}
            placeholder="/ to command · try: trip to Cologne tomorrow, leave by 06:55, bus then metro to Leuvehaven · ret · view orbit"
            aria-label="Command"
            aria-autocomplete="list"
            spellCheck={false}
            onChange={(e) => { setCmd(e.target.value); setHistIdx(-1); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); submitCmd(); }
              else if (e.key === 'Tab' && suggestions[0]) { e.preventDefault(); setCmd(suggestions[0].fill); }
              else if (e.key === 'Escape') { setCmd(''); setSearch(''); cmdRef.current?.blur(); }
              else if (e.key === 'ArrowUp' && history.length) { e.preventDefault(); const i = Math.min(histIdx + 1, history.length - 1); setHistIdx(i); setCmd(history[i]); }
              else if (e.key === 'ArrowDown') { e.preventDefault(); const i = histIdx - 1; setHistIdx(i); setCmd(i >= 0 ? history[i] : ''); }
            }}
          />
          {suggestions.length > 0 && (
            <ul className="suggest" role="listbox" aria-label="Suggestions">
              {suggestions.map((s, i) => (
                <li key={s.label + i} role="option" aria-selected={i === 0}>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setCmd(s.fill); cmdRef.current?.focus(); }}>
                    <span className="mono">{s.label}</span><span className="dim small">{s.hint}</span>{i === 0 && <kbd>TAB</kbd>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={`cmd-msg mono${msg ? ` tone-${msg.tone}` : ''}`} role="status" aria-live="polite">
          {msg ? msg.text : <span className="dim"><kbd>?</kbd> help · <kbd>esc</kbd> clear</span>}
        </div>
        <div className="status mono">
          <button type="button" className={`src src-${source?.kind ?? 'none'}`} onClick={() => setDock('files')} title={source?.label}>
            <IconDisk size={13} /> {source ? source.kind.toUpperCase() : '—'}
          </button>
          <span className="src-label" title={source?.label}>{source?.label}</span>
          <span className="dim">SYNC {W.lastSync ? rel(W.lastSync, now) : '—'}</span>
          <span className="clock">{time}</span>
        </div>
      </footer>
    </div>
  );
}

/** A HUD counter that flashes amber when its value changes (a file was added, a run logged). */
function Count({ v }: { v: number }) {
  const ref = useRef<HTMLElement>(null);
  const prev = useRef(v);
  useEffect(() => {
    if (prev.current === v) return;
    prev.current = v;
    // Color only, no movement, so it stays on under reduced motion. Retargets if it fires again.
    ref.current?.animate([{ color: 'var(--amber)' }, { color: 'var(--text)' }], { duration: 900, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  }, [v]);
  return <b ref={ref}>{v}</b>;
}
