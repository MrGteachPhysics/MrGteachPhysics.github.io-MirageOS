'use client';
/* Dark tactical map: Leaflet + OpenStreetMap tiles, no key. Route stretches come from OSRM (walk,
 * bike, road) or are straight lines between stops (rail, ferry, onward hops). Ride lines draw
 * themselves in (stroke-dashoffset), walks fade in dotted; waypoints are HTML target-lock reticles
 * (divIcon markers), so the lock-on motion is plain CSS on transform/opacity. Leaflet touches
 * `window` when it loads, so it is imported in an effect, never during server rendering. */
import 'leaflet/dist/leaflet.css';
import type * as Leaflet from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import type { TileStyle } from '@/lib/transit/config';
import type { ChainPoint, ChainSeg, RouteLine } from '@/lib/transit/geo';
import type { SavedStop } from '@/lib/transit/types';

const ROTTERDAM: [number, number] = [51.9225, 4.47917];
const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
// OpenStreetMap's own tiles: free with attribution for light personal use (tile usage policy).
// The tactical look is a CSS filter on the tile layer (app/mission.css), so the data stays OSM's.
const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
function tileSpec(style: TileStyle, custom: string) {
  if (style === 'custom' && /^https:\/\/[^\s]+\{z\}[^\s]*\{x\}[^\s]*\{y\}/.test(custom.trim())) {
    return { url: custom.trim(), attribution: OSM_ATTR, maxZoom: 20, className: 'tiles-custom' };
  }
  return { url: OSM_TILES, attribution: OSM_ATTR, maxZoom: 19, className: style === 'osm' ? 'tiles-osm' : 'tiles-osm-dark' };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function TacticalMap({ points, segs, lines, stops, activeIdx, activeLegId, tiles, tileUrl, motion, drawKey }: {
  points: ChainPoint[];
  segs: ChainSeg[];
  lines: Record<string, RouteLine | undefined>;
  stops: SavedStop[];
  activeIdx: number; // index into points of the waypoint being made for
  activeLegId: string | null; // leg in progress, drawn amber
  tiles: TileStyle;
  tileUrl: string; // used when tiles is 'custom': any https XYZ template with {z} {x} {y}
  motion: boolean;
  drawKey: string; // changes when a trip loads or is re-planned: refit and draw in again
}) {
  const el = useRef<HTMLDivElement>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const tileLayer = useRef<Leaflet.TileLayer | null>(null);
  const routeLayer = useRef<Leaflet.LayerGroup | null>(null);
  const markLayer = useRef<Leaflet.LayerGroup | null>(null);
  const drawn = useRef(new Set<string>()); // geometries already drawn in, so updates don't replay
  const fitFor = useRef('');
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Create the map once.
  useEffect(() => {
    let alive = true;
    let ro: ResizeObserver | null = null;
    import('leaflet').then((mod) => {
      if (!alive || !el.current) return;
      const Lf = ((mod as { default?: typeof Leaflet }).default ?? mod) as typeof Leaflet;
      L.current = Lf;
      const m = Lf.map(el.current, { center: ROTTERDAM, zoom: 12, zoomSnap: 0.5, scrollWheelZoom: false, worldCopyJump: true });
      m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>');
      // Wheel zoom only after the map is clicked, so scrolling the panel never gets stuck in it.
      m.on('click focus', () => m.scrollWheelZoom.enable());
      m.on('mouseout blur', () => m.scrollWheelZoom.disable());
      routeLayer.current = Lf.layerGroup().addTo(m);
      markLayer.current = Lf.layerGroup().addTo(m);
      map.current = m;
      ro = new ResizeObserver(() => m.invalidateSize({ animate: false }));
      ro.observe(el.current);
      setReady(true);
    }).catch((e: Error) => alive && setErr(`map failed to load: ${e.message}`));
    return () => {
      alive = false;
      ro?.disconnect();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // Tiles.
  useEffect(() => {
    const Lf = L.current, m = map.current;
    if (!ready || !Lf || !m) return;
    tileLayer.current?.remove();
    const t = tileSpec(tiles, tileUrl);
    tileLayer.current = Lf.tileLayer(t.url, { attribution: t.attribution, maxZoom: t.maxZoom, className: t.className }).addTo(m);
  }, [ready, tiles, tileUrl]);

  // Fit the view when the trip (or the set of located places) changes, not when a line arrives.
  useEffect(() => {
    const Lf = L.current, m = map.current;
    if (!ready || !Lf || !m) return;
    const located = points.filter((p) => p.loc).map((p) => p.loc!.at);
    const saved = stops.filter((s) => s.lat !== undefined && s.lng !== undefined).map((s) => ({ lat: s.lat!, lng: s.lng! }));
    const pts = located.length ? located : saved;
    const key = `${drawKey}|${pts.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join(';')}`;
    if (fitFor.current === key) return;
    fitFor.current = key;
    drawn.current.clear();
    if (pts.length === 1) m.setView(pts[0], 15, { animate: false });
    // Labels sit to the right of each reticle: leave room for them on that side.
    else if (pts.length > 1) m.fitBounds(Lf.latLngBounds(pts), { paddingTopLeft: [28, 26], paddingBottomRight: [110, 26], maxZoom: 16, animate: false });
  }, [ready, points, stops, drawKey]);

  // Route lines.
  useEffect(() => {
    const Lf = L.current, layer = routeLayer.current;
    if (!ready || !Lf || !layer) return;
    layer.clearLayers();
    let order = 0;
    const timers: number[] = [];
    for (const s of segs) {
      const r = lines[s.key];
      const pts = r?.pts.length ? r.pts : [s.a, s.b];
      const active = !!activeLegId && s.legIds.includes(activeLegId);
      const cls = `rt rt-${s.profile}${s.onward ? ' rt-onward' : ''}${active ? ' rt-active' : ''}${r || s.profile === 'line' ? '' : ' rt-pending'}`;
      const line = Lf.polyline(pts, { className: cls, interactive: false, smoothFactor: 1.2 }).addTo(layer);
      const sig = `${s.key}|${pts.length}`;
      const fresh = !drawn.current.has(sig);
      drawn.current.add(sig);
      if (!motion || !fresh) continue;
      const path = line.getElement() as SVGPathElement | undefined;
      if (!path) continue;
      const delay = 80 + order++ * 140;
      if (s.profile === 'foot' || s.onward) { path.style.setProperty('--d', `${delay}ms`); path.classList.add('rt-fade'); continue; }
      const len = path.getTotalLength();
      if (!len) continue;
      path.style.strokeDasharray = `${len} ${len}`;
      path.style.strokeDashoffset = `${len}`;
      path.getBoundingClientRect(); // commit the start state
      path.style.transition = `stroke-dashoffset 720ms var(--ease) ${delay}ms`;
      path.style.strokeDashoffset = '0';
      const done = () => { path.style.strokeDasharray = ''; path.style.strokeDashoffset = ''; path.style.transition = ''; };
      path.addEventListener('transitionend', done, { once: true });
      timers.push(window.setTimeout(done, delay + 900)); // a zoom mid-draw cancels the transition: settle anyway
    }
    return () => timers.forEach(clearTimeout);
  }, [ready, segs, lines, activeLegId, motion]);

  // Waypoint reticles + saved stops.
  useEffect(() => {
    const Lf = L.current, layer = markLayer.current;
    if (!ready || !Lf || !layer) return;
    layer.clearLayers();
    const marks: { at: { lat: number; lng: number }; label: string; kind: string }[] = [];
    const lastIdx = points.length - 1;
    points.forEach((p, i) => {
      if (!p.loc) return;
      const kind = i === activeIdx ? 'active' : i === 0 ? 'origin' : i === lastIdx ? 'target' : 'stop';
      marks.push({ at: p.loc.at, label: i === lastIdx ? p.name.toUpperCase() : p.name, kind });
    });
    const near = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.abs(a.lat - b.lat) < 0.0004 && Math.abs(a.lng - b.lng) < 0.0006;
    for (const s of stops) {
      if (s.lat === undefined || s.lng === undefined) continue;
      const at = { lat: s.lat, lng: s.lng };
      if (!marks.some((m) => near(m.at, at))) marks.push({ at, label: s.name, kind: 'saved' });
    }
    marks.forEach((mk, i) => {
      const icon = Lf.divIcon({
        className: `map-reticle mr-${mk.kind}`,
        html: `<i class="mr-br"></i><i class="mr-ping"></i>${mk.label ? `<span class="mr-label">${esc(mk.label)}</span>` : ''}`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      const marker = Lf.marker(mk.at, { icon, interactive: false, keyboard: false, zIndexOffset: mk.kind === 'active' ? 1000 : mk.kind === 'saved' ? -100 : 0 }).addTo(layer);
      marker.getElement()?.style.setProperty('--d', motion ? `${160 + i * 60}ms` : '0ms'); // children animate; Leaflet owns this element's transform
    });
  }, [ready, points, stops, activeIdx, motion]);

  const located = points.some((p) => p.loc) || stops.some((s) => s.lat !== undefined);
  return (
    <div className="tmap">
      <div ref={el} className="tmap-canvas" aria-label="Route map (OpenStreetMap)" />
      {!ready && !err && <div className="tmap-note mono">LOADING MAP…</div>}
      {err && <div className="tmap-note mono red">{err}</div>}
      {ready && !located && <div className="tmap-note tmap-hint mono">NO COORDINATES YET · PRESS LOCATE</div>}
    </div>
  );
}
