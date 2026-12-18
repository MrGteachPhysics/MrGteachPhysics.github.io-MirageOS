'use client';
/* MISSION // TRANSIT DISPATCH — the departure scheduler module (view tab 7).
 *
 * Brief (natural language) → parsed Trip → schedule (prep backward from the leave time, legs forward)
 * → countdown gauge, timeline, route (OpenStreetMap: Leaflet map, Nominatim places, OSRM lines; schematic
 * and Google Maps deep links always)
 * and the live RET board (OVAPI). Trips and stops are files in the workspace; this component only
 * holds the working copy of the open trip, and autosaves it. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RawFile } from '@/lib/types';
import { useMissionConfig, STATIC, TILE_STYLES, type TileStyle } from '@/lib/transit/config';
import { bestHit, buildChain, fmtDist, geocode, isHome, placeKey, routeLine, shortLabel, straightLine, timedLegs, type GeoHit, type RouteLine } from '@/lib/transit/geo';
import { normalizeBoard, ovapiGet, searchStops } from '@/lib/transit/ovapi';
import { isoDay, parseTrip } from '@/lib/transit/parse';
import { clock, computeSchedule, missionStatus, segmentLinks, waypoints, type MissionStatus } from '@/lib/transit/schedule';
import { PROFILE_PATH, readProfile, readTrips, tripPath, writeProfile, writeTrip } from '@/lib/transit/store';
import type { GeoPlace, SavedStop, StopBoard, Trip, TransitProfile } from '@/lib/transit/types';
import { IconExternal, IconMission, IconRoute, IconWarn } from '../Icons';
import { Decode, lockPulse, useRising } from './fx';
import { Gauge } from './Gauge';
import { RetBoard } from './RetBoard';
import { RouteSchematic } from './RouteSchematic';
import { TacticalMap } from './TacticalMap';
import { Timeline } from './Timeline';

export interface MissionRequest { n: number; kind: 'trip' | 'ret' | 'open'; text: string }

const EXAMPLE = 'Going to Cologne tomorrow. Must leave the house by 06:55. Get up, shower 10 min, take the bus, transfer to the metro, walk, and reach Leuvehaven. Buffer 5 min.';
const DEPARTED_KEY = 'shadow.mission.departed';

export default function Mission({ active, files, fileMap, write, writable, persistent, flash, motion, now, request }: {
  active: boolean;
  files: RawFile[];
  fileMap: Map<string, RawFile>;
  write(path: string, content: string): Promise<void>;
  writable: boolean;
  persistent: boolean;
  flash(text: string, tone?: 'ok' | 'err' | 'info'): void;
  motion: boolean;
  now: number;
  request: MissionRequest | null;
}) {
  const { cfg, setLocal } = useMissionConfig();
  const nowMs = now || Date.now();
  const today = isoDay(new Date(nowMs));
  const profileText = fileMap.get(PROFILE_PATH)?.content;
  const profile = useMemo(() => readProfile(profileText), [profileText]);
  const stored = useMemo(() => readTrips(files), [files]);

  /* ---------- open trip: file ↔ working copy ---------- */
  const [selPath, setSelPath] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ path: string; trip: Trip } | null>(null);
  const version = useRef(0); // bumps on every local edit
  const savedVersion = useRef(0);
  const defaultPath = useMemo(() => (stored.find((s) => s.trip.date >= today) ?? stored[stored.length - 1])?.path ?? null, [stored, today]);
  const target = selPath ?? defaultPath;

  useEffect(() => {
    if (!target) return;
    const s = stored.find((x) => x.path === target);
    if (!s) return; // just created, the write is on its way
    if (draft?.path === target && version.current !== savedVersion.current) return; // unsaved local edits win
    setDraft((d) => (d?.path === target && JSON.stringify(d.trip) === JSON.stringify(s.trip) ? d : { path: target, trip: s.trip }));
  }, [stored, target]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback(async (path: string, trip: Trip, v: number) => {
    try {
      await write(path, writeTrip(trip, profile, today));
      if (version.current === v) savedVersion.current = v;
    } catch (e) { flash(`trip not saved: ${(e as Error).message}`, 'err'); }
  }, [write, profile, today, flash]);

  const update = useCallback((trip: Trip) => {
    if (!draft) return;
    version.current++;
    setDraft({ path: draft.path, trip });
  }, [draft]);

  // Autosave 600 ms after the last tweak.
  useEffect(() => {
    if (!draft || version.current === savedVersion.current) return;
    const v = version.current;
    const t = setTimeout(() => save(draft.path, draft.trip, v), 600);
    return () => clearTimeout(t);
  }, [draft, save]);

  const trip = draft?.trip ?? null;
  const schedule = useMemo(() => (trip ? computeSchedule(trip, profile) : null), [trip, profile]);

  /* ---------- departed flag (session only: it is about this morning, not the plan) ---------- */
  const [departed, setDeparted] = useState<Record<string, boolean>>({});
  useEffect(() => { try { setDeparted(JSON.parse(sessionStorage.getItem(DEPARTED_KEY) ?? '{}')); } catch { /* none */ } }, []);
  const isDeparted = !!(draft && departed[draft.path]);
  const toggleDeparted = () => {
    if (!draft) return;
    const next = { ...departed, [draft.path]: !isDeparted };
    setDeparted(next);
    try { sessionStorage.setItem(DEPARTED_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  };

  const status: MissionStatus = schedule && trip ? missionStatus(schedule, trip.buffer, nowMs, isDeparted) : 'UPCOMING';
  const prevStatus = useRef<MissionStatus | null>(null);
  useEffect(() => {
    if (!trip || !schedule) return;
    if (prevStatus.current && prevStatus.current !== status && trip.date === today) {
      if (status === 'BUFFER') flash(`BUFFER: leave in ${Math.max(1, Math.round((schedule.leave - nowMs) / 60000))} min for ${trip.destination}`, 'info');
      if (status === 'GO NOW') flash(`GO NOW: leave the house (${clock(schedule.leave)})`, 'info');
      if (status === 'LATE') flash(`LATE: you planned to leave at ${clock(schedule.leave)}`, 'err');
    }
    prevStatus.current = status;
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- boot sequence on tab open ---------- */
  const [boot, setBoot] = useState(0);
  const [booting, setBooting] = useState(false);
  useRising(active, () => { setBoot((b) => b + 1); setBooting(true); });
  useEffect(() => { if (!booting) return; const t = setTimeout(() => setBooting(false), 700); return () => clearTimeout(t); }, [booting, boot]);
  const [reveal, setReveal] = useState(0);

  /* ---------- brief → plan ---------- */
  const [brief, setBrief] = useState('');
  const [found, setFound] = useState<string[]>([]);
  // The brief shows the open trip's original text, so it can be tweaked and re-parsed.
  const briefFor = useRef<string | null>(null);
  useEffect(() => {
    if (!draft || briefFor.current === draft.path) return;
    briefFor.current = draft.path;
    setBrief(draft.trip.prompt);
  }, [draft]);

  const autoLocate = useRef<string | null>(null); // a fresh plan finds its places on the map once
  const runParse = useCallback(async (text: string) => {
    const src = text.trim();
    if (!src) { flash('paste a trip brief first, e.g. “Going to Cologne tomorrow, leave by 06:55, bus then metro to Leuvehaven”', 'err'); return; }
    const { trip: t, found: f } = parseTrip(src, { now: new Date(), buffer: profile.buffer });
    const path = tripPath(t);
    t.id = `trip-${path.split('/').pop()!.replace(/\.md$/, '')}`;
    const replanned = fileMap.has(path);
    const v = ++version.current;
    setDraft({ path, trip: t });
    setSelPath(path);
    setFound(f);
    setReveal((r) => r + 1);
    setBrief(src);
    autoLocate.current = path;
    const s = computeSchedule(t, profile);
    flash(`${replanned ? 're-planned' : 'planned'} ${t.destination} ${t.date}: wake ${clock(s.wake)} · leave ${clock(s.leave)} · ETA ${clock(s.eta)}`, 'ok');
    if (writable) await save(path, t, v);
  }, [profile, fileMap, flash, writable, save]);

  /* ---------- profile & stops (transit.yaml) ---------- */
  const saveProfile = useCallback(async (p: TransitProfile) => {
    try { await write(PROFILE_PATH, writeProfile(profileText, p)); } catch (e) { flash(`transit.yaml not saved: ${(e as Error).message}`, 'err'); }
  }, [write, profileText, flash]);
  const saveStop = (s: SavedStop, prevId?: string) => {
    const others = profile.stops.filter((x) => x.id !== (prevId ?? s.id) && x.id !== s.id);
    const idx = profile.stops.findIndex((x) => x.id === (prevId ?? s.id));
    const stops = [...others];
    stops.splice(idx >= 0 ? Math.min(idx, stops.length) : stops.length, 0, s);
    saveProfile({ ...profile, stops });
    flash(`saved stop ${s.name}${s.code ? ` (${s.code})` : ''} → ${PROFILE_PATH}`, 'ok');
  };
  const removeStop = (id: string) => saveProfile({ ...profile, stops: profile.stops.filter((s) => s.id !== id) });

  /* ---------- live RET (OVAPI) ---------- */
  const [boards, setBoards] = useState<Record<string, StopBoard>>({});
  const [fetching, setFetching] = useState(false);
  const [fetched, setFetched] = useState(0);
  const [via, setVia] = useState('');
  const stopsKey = profile.stops.map((s) => `${s.id}:${s.kind}:${s.code}:${s.lines.join('/')}`).join('|');
  const route = useMemo(() => ({ proxy: cfg.ovapiProxy, server: cfg.server }), [cfg.ovapiProxy, cfg.server]);
  const refresh = useCallback(async () => {
    const linked = profile.stops.filter((s) => s.code);
    if (!linked.length) return;
    setFetching(true);
    const next: Record<string, StopBoard> = {};
    const load = async (list: SavedStop[], kind: 'stoparea' | 'tpc') => {
      const codes = [...new Set(list.flatMap((s) => s.code.split(/[\s,]+/).filter(Boolean)))].slice(0, 12);
      const { json, via: v } = await ovapiGet(`/${kind === 'tpc' ? 'tpc' : 'stopareacode'}/${codes.join(',')}`, route);
      setVia(v);
      for (const s of list) next[s.id] = { ...normalizeBoard(pick(json, s.code, list.length === 1), Date.now(), s.lines), via: v };
    };
    for (const kind of ['stoparea', 'tpc'] as const) {
      const list = linked.filter((s) => s.kind === kind);
      if (!list.length) continue;
      try { await load(list, kind); } catch (e) {
        // One unknown code fails a batch: retry each stop on its own so the others still show.
        if (list.length > 1) for (const s of list) { try { await load([s], kind); } catch (e2) { next[s.id] = { fetched: Date.now(), departures: [], messages: [], error: (e2 as Error).message }; } }
        else next[list[0].id] = { fetched: Date.now(), departures: [], messages: [], error: (e as Error).message };
      }
    }
    setBoards(next);
    setFetched(Date.now());
    setFetching(false);
  }, [stopsKey, route]); // eslint-disable-line react-hooks/exhaustive-deps
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useRising(active, () => { void refreshRef.current(); });
  useEffect(() => {
    if (!active || !cfg.local.autoRefresh) return;
    const t = setInterval(() => { if (!document.hidden) void refreshRef.current(); }, 30_000);
    return () => clearInterval(t);
  }, [active, cfg.local.autoRefresh]);
  useEffect(() => { if (active) void refreshRef.current(); }, [stopsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const search = useCallback((q: string) => searchStops(q, route), [route]);

  const [showCfg, setShowCfg] = useState(false);

  /* ---------- map: places (Nominatim) and route lines (OSRM), all OpenStreetMap, no keys ---------- */
  const geoVia = useMemo(() => ({ server: cfg.server }), [cfg.server]);
  const chain = useMemo(() => (trip ? buildChain(trip, profile) : null), [trip, profile]);
  const [lines, setLines] = useState<Record<string, RouteLine | undefined>>({});
  const [routing, setRouting] = useState(false);
  const [routeErr, setRouteErr] = useState<string | null>(null);
  const [routeNonce, setRouteNonce] = useState(0);
  const segsKey = chain?.segs.map((x) => x.key).join('|') ?? '';
  useEffect(() => {
    if (!active || !chain || !cfg.ready) return;
    const straight = chain.segs.filter((x) => x.profile === 'line' && !lines[x.key]);
    if (straight.length) setLines((l) => ({ ...l, ...Object.fromEntries(straight.map((x) => [x.key, straightLine(x.a, x.b)])) }));
    const todo = chain.segs.filter((x) => x.profile !== 'line' && !lines[x.key]);
    if (!todo.length) return;
    const ac = new AbortController();
    const t = setTimeout(async () => {
      setRouting(true); setRouteErr(null);
      for (const x of todo) {
        try {
          const r = await routeLine(x.profile as 'foot' | 'bike' | 'car', x.a, x.b, geoVia, ac.signal);
          if (ac.signal.aborted) return;
          setLines((l) => ({ ...l, [x.key]: r }));
        } catch (e) {
          if ((e as Error).name === 'AbortError') return;
          setRouteErr(`Route lines (OSRM): ${(e as Error).message}`);
          break;
        }
      }
      setRouting(false);
    }, 350);
    return () => { clearTimeout(t); ac.abort(); setRouting(false); };
  }, [active, segsKey, cfg.ready, geoVia, routeNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const savePlaces = useCallback((patch: Record<string, GeoPlace | null>, extra?: Partial<TransitProfile>) => {
    const places = { ...profile.places };
    for (const [k, v] of Object.entries(patch)) { if (v) places[k] = v; else delete places[k]; }
    return saveProfile({ ...profile, ...extra, places });
  }, [profile, saveProfile]);

  const [locating, setLocating] = useState(false);
  const locateAll = useCallback(async () => {
    if (!chain?.missing.length || locating) return;
    setLocating(true); setRouteErr(null);
    const found: Record<string, GeoPlace> = {};
    const failed: string[] = [];
    for (const name of chain.missing) {
      try {
        const h = bestHit(await geocode(name, geoVia));
        if (h) found[placeKey(name)] = { name, lat: h.lat, lng: h.lng, label: shortLabel(h.label) };
        else failed.push(name);
      } catch (e) {
        setRouteErr(`Place search (Nominatim): ${(e as Error).message}`);
        failed.push(name);
        break;
      }
    }
    if (Object.keys(found).length) await savePlaces(found);
    setLocating(false);
    const n = Object.keys(found).length;
    if (n) flash(`located ${Object.values(found).map((f) => f.name).join(', ')} → ${PROFILE_PATH}${failed.length ? ` · not found: ${failed.join(', ')} (use FIX)` : ''}`, failed.length ? 'info' : 'ok');
    else if (failed.length) flash(`no map match for ${failed.join(', ')}: use FIX to search another way`, 'err');
  }, [chain, locating, geoVia, savePlaces, flash]);
  useEffect(() => {
    if (!active || !draft || autoLocate.current !== draft.path || !chain || !cfg.ready) return;
    autoLocate.current = null;
    if (chain.missing.length) void locateAll();
  }, [active, draft, chain, cfg.ready, locateAll]);

  // FIX: search a place another way and pick the right hit (also used for the home address).
  const [fix, setFix] = useState<{ name: string; q: string; hits: GeoHit[] | null; busy: boolean; home?: boolean; err?: string } | null>(null);
  const runFix = async (f = fix) => {
    if (!f?.q.trim()) return;
    setFix({ ...f, busy: true, err: undefined });
    try { const hits = await geocode(f.q, geoVia); setFix({ ...f, hits, busy: false, err: hits.length ? undefined : 'nothing found: try a street, a postcode or add the town' }); }
    catch (e) { setFix({ ...f, busy: false, err: (e as Error).message }); }
  };
  const pickFix = async (h: GeoHit) => {
    if (!fix) return;
    const name = fix.home ? fix.q.trim() : fix.name;
    await savePlaces({ [placeKey(name)]: { name, lat: h.lat, lng: h.lng, label: shortLabel(h.label) } }, fix.home ? { home: name } : undefined);
    flash(`${fix.home ? 'home' : name} → ${shortLabel(h.label)} (${h.lat.toFixed(4)}, ${h.lng.toFixed(4)})`, 'ok');
    setFix(null);
  };
  const forgetPlace = (name: string) => void savePlaces({ [placeKey(name)]: null });

  const timed = useMemo(() => (chain && trip ? timedLegs(chain.segs, lines, trip.legs) : []), [chain, lines, trip]);
  const applyTimes = () => {
    if (!trip || !timed.length) return;
    update({ ...trip, legs: trip.legs.map((l) => { const t = timed.find((x) => x.legId === l.id); return t ? { ...l, min: t.min } : l; }) });
    setReveal((r) => r + 1);
    flash(`${timed.length} leg${timed.length > 1 ? 's' : ''} now use OSRM times: ${timed.map((t) => `${t.was}′→${t.min}′`).join(', ')}`, 'ok');
  };

  /* ---------- command-bar requests ---------- */
  const retRef = useRef<HTMLDivElement>(null);
  const [retSeed, setRetSeed] = useState<{ n: number; q: string } | null>(null);
  useEffect(() => {
    if (!request) return;
    if (request.kind === 'trip') void runParse(request.text);
    if (request.kind === 'ret') {
      if (request.text) setRetSeed({ n: request.n, q: request.text });
      requestAnimationFrame(() => retRef.current?.scrollIntoView({ block: 'start', behavior: motion ? 'smooth' : 'auto' }));
      void refreshRef.current();
    }
  }, [request?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- config & home ---------- */
  const [edit, setEdit] = useState(false);
  const [home, setHome] = useState(profile.home);
  useEffect(() => setHome(profile.home), [profile.home]);
  /* ---------- derived view data ---------- */
  const view = useMemo(() => {
    if (!trip || !schedule) return null;
    const wps = waypoints(trip);
    const legEnd = new Map(schedule.blocks.filter((b) => b.kind === 'leg').map((b) => [b.id, b.end]));
    const points = wps.map((w, i) => ({ ...w, at: i === 0 ? clock(schedule.leave) : w.legId ? clock(legEnd.get(w.legId) ?? schedule.eta) : undefined }));
    let activeWp = Math.min(1, points.length - 1);
    if (nowMs >= schedule.leave || isDeparted) {
      const cur = schedule.blocks.find((b) => b.kind === 'leg' && b.mode !== 'transfer' && b.end > nowMs);
      activeWp = cur ? points.findIndex((p) => p.legId === cur.id) : points.findIndex((p) => p.name === trip.reach);
      if (activeWp < 0) activeWp = points.length - 1;
    }
    const diff = schedule.leave - nowMs;
    const a = Math.abs(diff);
    const d = Math.floor(a / 86400000), h = Math.floor((a % 86400000) / 3600000), m = Math.floor((a % 3600000) / 60000), s = Math.floor((a % 60000) / 1000);
    const p2 = (x: number) => String(x).padStart(2, '0');
    const countdown = `${diff < 0 ? 'T+' : 'T−'}${d > 0 ? `${d}D ${p2(h)}:${p2(m)}` : `${p2(h)}:${p2(m)}:${p2(s)}`}`;
    const progress = (nowMs - schedule.wake) / Math.max(1, schedule.leave - schedule.wake);
    const drawKey = `${draft?.path}|${trip.legs.map((l) => `${l.mode}${l.line ?? ''}${l.to}`).join(',')}|${trip.destination}|${boot}`;
    const curLeg = schedule.blocks.find((b) => b.kind === 'leg' && b.start <= nowMs && b.end > nowMs);
    const wp = points[activeWp];
    const mapActive = !chain ? -1 : wp?.legId ? chain.points.findIndex((p) => p.legId === wp.legId) : activeWp === 0 ? 0 : chain.points.findIndex((p) => placeKey(p.name) === placeKey(wp?.name ?? ''));
    return { points, activeWp, countdown, progress, drawKey, activeLegId: curLeg?.id ?? null, mapActive };
  }, [trip, schedule, chain, nowMs, isDeparted, draft?.path, boot]);

  const tripChips = stored.slice(-8);
  const ovapiState = cfg.ovapiProxy ? 'PROXY' : cfg.server ? 'LOCAL SERVER' : 'DIRECT';

  return (
    <div className={`mission${booting ? ' booting' : ''}${motion ? '' : ' still'}`} onPointerDown={(e) => lockPulse(e, motion)} aria-label="Mission: transit dispatch">
      <span className="mx-corner c-tl" aria-hidden /><span className="mx-corner c-tr" aria-hidden /><span className="mx-corner c-bl" aria-hidden /><span className="mx-corner c-br" aria-hidden />

      {/* ---------- header ---------- */}
      <header className="mx-top">
        <IconMission size={16} className="amber" />
        <h2 className="mx-title">MISSION <span className="dim">// TRANSIT DISPATCH</span></h2>
        <span className={`mx-status st-${status.replace(' ', '-').toLowerCase()}`}><Decode text={status} run={boot} motion={motion} /></span>
        {trip && <span className="mono small dim mx-trip-id"><Decode text={`${trip.destination.toUpperCase()} · ${trip.date}`} run={boot} motion={motion} /></span>}
        <span className="grow" />
        <span className="mono small dim mx-links"><Decode text={`MAP OSM · RET ${ovapiState}`} run={boot} motion={motion} /></span>
        {!persistent && <span className="tag mono" title="Bundled sample: trips are kept in this tab only. Use FILES → DISK or OPEN FOLDER to keep them.">SAMPLE · IN MEMORY</span>}
        <button type="button" className={`btn btn-sm lk${showCfg ? ' on' : ''}`} aria-expanded={showCfg} onClick={() => setShowCfg(!showCfg)}>CONFIG</button>
      </header>

      {showCfg && (
        <section className="mx-panel mx-cfg" aria-label="Mission configuration">
          <div className="mx-grid2">
            <div className="mono dim mx-homefield">HOME ADDRESS (MAP & LINKS)
              <div className="row gap">
                <input className="field" value={home} placeholder="Street 1, Rotterdam" aria-label="Home address"
                  onChange={(e) => setHome(e.target.value)}
                  onBlur={() => home.trim() !== profile.home && saveProfile({ ...profile, home: home.trim() })}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void runFix({ name: home.trim(), q: home.trim(), hits: null, busy: false, home: true }); } }} />
                <button type="button" className="btn btn-sm lk" disabled={!home.trim()} onClick={() => void runFix({ name: home.trim(), q: home.trim(), hits: null, busy: false, home: true })}>FIND</button>
              </div>
              <span className="small">{profile.home && profile.places[placeKey(profile.home)]
                ? <span className="cyan">LOCATED · {profile.places[placeKey(profile.home)].label ?? ''} ({profile.places[placeKey(profile.home)].lat.toFixed(4)}, {profile.places[placeKey(profile.home)].lng.toFixed(4)})</span>
                : profile.home ? <span className="amber">NOT ON THE MAP YET · PRESS FIND</span> : 'Type your address, then FIND (OpenStreetMap search).'}</span>
            </div>
            <label className="mono dim">DEFAULT BUFFER (MIN)
              <input className="field" type="number" min={0} max={60} value={profile.buffer} onChange={(e) => saveProfile({ ...profile, buffer: Math.max(0, +e.target.value || 0) })} />
            </label>
            <label className="mono dim">MAP TILES
              <select className="field" value={cfg.local.tiles} onChange={(e) => setLocal({ tiles: e.target.value as TileStyle })}>
                {TILE_STYLES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </label>
            {cfg.local.tiles === 'custom' && (
              <label className="mono dim">TILE URL (HTTPS, {'{z}/{x}/{y}'})
                <input className="field" value={cfg.local.tileUrl} spellCheck={false} placeholder="https://…/{z}/{x}/{y}.png" onChange={(e) => setLocal({ tileUrl: e.target.value })} />
              </label>
            )}
            <label className="mono dim">OVAPI PROXY URL {STATIC ? '(NEEDED ON GITHUB PAGES)' : '(OPTIONAL)'}
              <input className="field" value={cfg.local.ovapiProxy} placeholder={cfg.ovapiProxy && !cfg.local.ovapiProxy ? cfg.ovapiProxy : 'https://your-worker.workers.dev'} onChange={(e) => setLocal({ ovapiProxy: e.target.value })} />
            </label>
          </div>
          {fix?.home && <PlaceFixer fix={fix} setFix={setFix} run={() => void runFix()} pick={(h) => void pickFix(h)} />}
          <p className="dim small">
            Map: <b className="cyan">OPENSTREETMAP</b> · Leaflet, places from Nominatim, route lines from OSRM{cfg.server ? ' (through this server)' : ''}. No keys.{' '}
            RET: <b className="cyan">{ovapiState}</b>{STATIC && !cfg.ovapiProxy ? ' · browsers usually need a proxy for OVAPI (scripts/ovapi-proxy-worker.js).' : ''}
            {' '}Settings here stay in this browser; trips, stops and places are written to <code>systems/transit/</code>.
          </p>
        </section>
      )}

      <div className="mx-cols">
        {/* ================= LEFT: brief, countdown, timeline ================= */}
        <div className="mx-col">
          <section className="mx-panel mx-brief" aria-label="Trip brief">
            <header className="mx-head"><h3 className="mx-h">BRIEF</h3><span className="mono small dim">paste a message · or type <kbd>trip …</kbd> in the command bar</span></header>
            <textarea className="mx-textarea mono" value={brief} rows={3} spellCheck={false} placeholder={`e.g. ${EXAMPLE}`} aria-label="Trip brief"
              onChange={(e) => setBrief(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void runParse(brief); } }} />
            <div className="row gap wrap">
              <button type="button" className="btn btn-primary lk" onClick={() => void runParse(brief || EXAMPLE)}>PARSE & PLAN <kbd>⌘↵</kbd></button>
              {!brief && <button type="button" className="btn lk" onClick={() => setBrief(EXAMPLE)}>USE EXAMPLE</button>}
              {found.length > 0 && <span className="mono small dim mx-found">{found.join(' · ')}</span>}
            </div>
            {tripChips.length > 0 && (
              <div className="mx-trips" role="tablist" aria-label="Saved trips">
                {tripChips.map((s) => (
                  <button key={s.path} type="button" role="tab" aria-selected={s.path === draft?.path}
                    className={`chip lk${s.path === draft?.path ? ' on' : ''}${s.trip.date < today ? ' past' : ''}`}
                    onClick={() => { setSelPath(s.path); setReveal((r) => r + 1); }} title={s.path}>
                    {s.trip.date.slice(5)} {s.trip.destination}
                  </button>
                ))}
              </div>
            )}
          </section>

          {trip && schedule && view ? (
            <>
              <section className="mx-panel mx-count" aria-label="Departure countdown">
                <Gauge status={status} progress={view.progress} countdown={view.countdown} sub={`LEAVE ${clock(schedule.leave)} · ${trip.date === today ? 'TODAY' : trip.date}`} boot={boot} motion={motion} />
                <dl className="mx-readouts mono">
                  <div><dt>WAKE</dt><dd><Decode text={clock(schedule.wake)} run={boot} motion={motion} /></dd></div>
                  <div className="leave"><dt>LEAVE</dt><dd><Decode text={clock(schedule.leave)} run={boot} motion={motion} /></dd></div>
                  <div><dt>ETA {trip.reach.toUpperCase().slice(0, 14)}</dt><dd><Decode text={clock(schedule.eta)} run={boot} motion={motion} /></dd></div>
                  <div><dt>PREP / TRAVEL</dt><dd><Decode text={`${schedule.prepMin}′ / ${schedule.travelMin}′`} run={boot} motion={motion} /></dd></div>
                  <div><dt>BUFFER</dt><dd><Decode text={`${trip.buffer}′`} run={boot} motion={motion} /></dd></div>
                  <div><dt>ANCHOR</dt><dd className="dim"><Decode text={schedule.anchor.toUpperCase()} run={boot} motion={motion} /></dd></div>
                </dl>
                <div className="mx-count-ctl">
                  <label className="mono dim">DATE<input className="field" type="date" value={trip.date} onChange={(e) => e.target.value && update({ ...trip, date: e.target.value })} /></label>
                  <label className="mono dim">LEAVE BY<input className="field" type="time" value={trip.leaveBy ?? ''} onChange={(e) => update({ ...trip, leaveBy: e.target.value || null })} /></label>
                  <label className="mono dim">ARRIVE BY<input className="field" type="time" value={trip.arriveBy ?? ''} onChange={(e) => update({ ...trip, arriveBy: e.target.value || null })} /></label>
                  <div className="row gap">
                    <button type="button" className={`btn btn-sm lk${isDeparted ? ' on' : ''}`} aria-pressed={isDeparted} onClick={toggleDeparted} title="Mark that you left: status switches to EN ROUTE">{isDeparted ? 'EN ROUTE' : 'I LEFT'}</button>
                    <button type="button" className={`btn btn-sm lk${edit ? ' on' : ''}`} aria-pressed={edit} onClick={() => setEdit(!edit)}>EDIT</button>
                  </div>
                </div>
                {schedule.warnings.length > 0 && (
                  <ul className="mx-warn">{schedule.warnings.map((w) => <li key={w} className="small"><IconWarn size={12} /> {w}</li>)}</ul>
                )}
              </section>

              <section className="mx-panel" aria-label="Timeline">
                <header className="mx-head"><h3 className="mx-h">TIMELINE</h3><span className="mono small dim">prep ← leave {clock(schedule.leave)} → legs · ± tweaks recalc everything</span></header>
                {edit && (
                  <div className="mx-grid2 tl-tripedit">
                    <label className="mono dim">FROM<input className="field" value={trip.origin} onChange={(e) => update({ ...trip, origin: e.target.value })} /></label>
                    <label className="mono dim">LEGS END AT<input className="field" value={trip.reach} onChange={(e) => update({ ...trip, reach: e.target.value })} /></label>
                    <label className="mono dim">DESTINATION<input className="field" value={trip.destination} onChange={(e) => update({ ...trip, destination: e.target.value })} /></label>
                  </div>
                )}
                <Timeline trip={trip} schedule={schedule} now={nowMs} edit={edit} onChange={update} stops={profile.stops} boards={boards} revealKey={`${draft?.path}|${reveal}|${boot}`} />
                {trip.notes.length > 0 && (
                  <div className="mx-notes"><span className="mono small dim">NOTES FROM YOUR BRIEF</span><ul>{trip.notes.map((n) => <li key={n} className="small">{n}</li>)}</ul></div>
                )}
              </section>
            </>
          ) : (
            <section className="mx-panel"><p className="empty">No trip yet. Paste a brief above (or press USE EXAMPLE), then PARSE & PLAN. The plan is written to <code>systems/transit/trips/</code>.</p></section>
          )}
        </div>

        {/* ================= RIGHT: route, RET ================= */}
        <div className="mx-col">
          {trip && schedule && view && (
            <section className="mx-panel mx-route" aria-label="Route">
              <header className="mx-head">
                <IconRoute size={14} className="cyan" />
                <h3 className="mx-h">ROUTE</h3>
                <span className="mono small dim">OSM // {routing ? 'ROUTING…' : locating ? 'LOCATING…' : `${chain?.points.filter((p) => p.loc).length ?? 0}/${chain?.points.filter((p) => p.loc || !p.generic).length ?? 0} PLACES ON MAP`}</span>
                <span className="grow" />
                {chain && chain.missing.length > 0 && (
                  <button type="button" className="btn btn-sm lk" disabled={locating} onClick={() => void locateAll()} title={`Find ${chain.missing.join(', ')} with OpenStreetMap (1 search a second)`}>
                    {locating ? 'LOCATING…' : `LOCATE ${chain.missing.length}`}
                  </button>
                )}
                {routeErr && <button type="button" className="btn btn-sm lk" onClick={() => { setRouteErr(null); setRouteNonce((n) => n + 1); }}>RETRY</button>}
              </header>
              <TacticalMap points={chain?.points ?? []} segs={chain?.segs ?? []} lines={lines} stops={profile.stops} activeIdx={view.mapActive} activeLegId={view.activeLegId}
                tiles={cfg.local.tiles} tileUrl={cfg.local.tileUrl} motion={motion} drawKey={view.drawKey} />
              <RouteSchematic points={view.points} active={view.activeWp} drawKey={view.drawKey} motion={motion} />
              {routeErr && <p className="err">{routeErr}</p>}
              {chain && (
                <ol className="geo-pts" aria-label="Places on the map">
                  {chain.points.map((p, i) => (p.generic && !p.loc ? null : (
                    <li key={`${i}-${p.name}`} className={`geo-pt${p.loc ? '' : ' off'}${i === view.mapActive ? ' on' : ''}`} style={{ ['--i' as string]: i }}>
                      <span className="geo-src mono">{p.loc ? p.loc.src === 'osm' ? 'OSM' : p.loc.src.toUpperCase() : '—'}</span>
                      <span className="geo-name">{p.name}{isHome(p.name) && profile.home ? <span className="dim"> · {profile.home}</span> : null}</span>
                      <span className="mono small dim geo-at">{p.loc ? `${p.loc.at.lat.toFixed(4)}, ${p.loc.at.lng.toFixed(4)}` : isHome(p.name) && !profile.home ? 'set HOME ADDRESS' : 'not located'}</span>
                      <span className="geo-act">
                        {isHome(p.name)
                          ? <button type="button" className="btn btn-sm lk" onClick={() => setShowCfg(true)}>{profile.home ? 'EDIT' : 'SET'}</button>
                          : <button type="button" className="btn btn-sm lk" onClick={() => setFix({ name: p.name, q: p.name, hits: null, busy: false })} title="Search this place another way">FIX</button>}
                        {p.loc?.src === 'osm' && !isHome(p.name) && <button type="button" className="btn btn-sm lk" onClick={() => forgetPlace(p.name)} title="Forget these coordinates">FORGET</button>}
                      </span>
                    </li>
                  )))}
                </ol>
              )}
              {fix && !fix.home && <PlaceFixer fix={fix} setFix={setFix} run={() => void runFix()} pick={(h) => void pickFix(h)} />}
              {chain && chain.segs.length > 0 && (
                <div className="intel">
                  <div className="row gap intel-head">
                    <span className="mono small">OSRM · {fmtDist(chain.segs.reduce((s, x) => s + (lines[x.key]?.distanceM ?? 0), 0))}{routing ? ' · …' : ''}</span>
                    <span className="grow" />
                    {timed.length > 0 && <button type="button" className="btn btn-sm btn-ok lk" onClick={applyTimes} title="Walk, bike and car legs take OSRM's travel time">USE OSRM TIMES ({timed.length})</button>}
                  </div>
                  <ol className="intel-steps">
                    {chain.segs.map((x, i) => {
                      const r = lines[x.key];
                      const legs = trip.legs.filter((l) => x.legIds.includes(l.id));
                      const plan = legs.reduce((s, l) => s + l.min, 0);
                      const t = timed.find((tt) => x.legIds.includes(tt.legId));
                      return (
                        <li key={x.key + i} className={`intel-step m-${x.profile === 'foot' ? 'walk' : x.profile}${x.onward ? ' onward' : ''}`} style={{ ['--i' as string]: i }}>
                          <span className="tl-tag mono">{x.onward ? 'ONWARD' : x.profile === 'foot' ? 'WALK' : x.profile === 'bike' ? 'BIKE' : x.profile === 'car' ? 'ROAD' : 'LINE'}</span>
                          <span className="intel-text">{chain.points[x.from].name} → {chain.points[x.to].name}{legs.length > 1 ? <span className="dim"> · {legs.map((l) => l.mode).join(' + ')}</span> : null}</span>
                          <span className="mono small dim">{r ? fmtDist(r.distanceM) : '…'}{r && x.profile !== 'line' ? ` · ${r.min}′` : ''}{plan ? ` · plan ${plan}′` : ''}{t ? <b className="amber"> Δ{t.min - t.was > 0 ? '+' : ''}{t.min - t.was}′</b> : null}</span>
                        </li>
                      );
                    })}
                  </ol>
                  <p className="dim small">OSRM has no public transport: buses are drawn along roads, tram, metro and trains as straight lines between stops. Ride times stay yours (or the RET board&apos;s).</p>
                </div>
              )}
              <ul className="mx-deeplinks" aria-label="Open in Google Maps (no key needed)">
                {segmentLinks(trip, profile.home).map((g) => (
                  <li key={`${g.from}>${g.to}`}>
                    <a className="lk deeplink" href={g.href} target="_blank" rel="noreferrer" title="Opens Google Maps transit directions (a plain link, no key)">
                      <IconExternal size={12} /> <span>{g.from} → {g.to}</span>{g.onward && <span className="dim mono small"> ONWARD</span>}
                    </a>
                  </li>
                ))}
              </ul>
              {!profile.home && <p className="dim small">Set a HOME ADDRESS in CONFIG so “Home” shows on the map and in the links.</p>}
            </section>
          )}

          <div ref={retRef}>
            <RetBoard stops={profile.stops} boards={boards} fetching={fetching} fetched={fetched} auto={cfg.local.autoRefresh} setAuto={(v) => setLocal({ autoRefresh: v })}
              onRefresh={() => void refresh()} onSave={saveStop} onRemove={removeStop} search={search} now={nowMs} via={via} seed={retSeed} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Narrow an OVAPI multi-code answer to one saved stop's codes. */
function pick(json: unknown, code: string, only: boolean): unknown {
  if (!json || typeof json !== 'object') return json;
  const o = json as Record<string, unknown>;
  const codes = code.split(/[\s,]+/).filter(Boolean);
  const hit = Object.fromEntries(Object.entries(o).filter(([k]) => codes.some((c) => c.toLowerCase() === k.toLowerCase())));
  return Object.keys(hit).length || !only ? hit : o;
}

/** Search a place another way and pick the right result (OpenStreetMap Nominatim, on submit only). */
function PlaceFixer({ fix, setFix, run, pick }: {
  fix: { name: string; q: string; hits: GeoHit[] | null; busy: boolean; home?: boolean; err?: string };
  setFix(f: null | { name: string; q: string; hits: GeoHit[] | null; busy: boolean; home?: boolean; err?: string }): void;
  run(): void;
  pick(h: GeoHit): void;
}) {
  return (
    <div className="geo-fix" role="group" aria-label={fix.home ? 'Find home address' : `Find ${fix.name}`}>
      <div className="row gap">
        <span className="mono small dim">{fix.home ? 'HOME' : `FIX “${fix.name}”`}</span>
        <input className="field grow" value={fix.q} autoFocus aria-label="Search the map for"
          onChange={(e) => setFix({ ...fix, q: e.target.value })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } if (e.key === 'Escape') setFix(null); }} />
        <button type="button" className="btn btn-sm lk" disabled={fix.busy || !fix.q.trim()} onClick={run}>{fix.busy ? 'SEARCHING…' : 'SEARCH'}</button>
        <button type="button" className="btn btn-sm lk" onClick={() => setFix(null)}>CLOSE</button>
      </div>
      {fix.err && <p className="err">{fix.err}</p>}
      {fix.hits && fix.hits.length > 0 && (
        <ul className="ret-hits">
          {fix.hits.map((h) => (
            <li key={`${h.lat},${h.lng}`}>
              <button type="button" className="dep-node lk" onClick={() => pick(h)}>
                <span className="dep-title">{shortLabel(h.label)}</span><span className="dep-type mono">{h.kind} · {h.lat.toFixed(4)}, {h.lng.toFixed(4)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="dim small">Search: OpenStreetMap Nominatim. Pick a result to save it to <code>systems/transit/transit.yaml</code>.</p>
    </div>
  );
}
