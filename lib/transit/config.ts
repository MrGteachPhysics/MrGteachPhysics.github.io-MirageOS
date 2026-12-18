'use client';
/* Where the MISSION module gets its data, and the few settings kept in this browser.
 *   Local server (npm run dev / start): /api/ret proxies OVAPI, /api/geo proxies Nominatim and OSRM
 *     (User-Agent, cache, 1 request/s). /api/transit/config says it is there.
 *   Static GitHub Pages build: no server. Nominatim, OSRM and the map tiles answer browsers directly;
 *     OVAPI does not, so an OVAPI proxy URL can be set in MISSION → CONFIG.
 * Map, places, routes and timetables need no keys. The AI chat does: ANTHROPIC_API_KEY on the local server
 * (never sent to the browser), or, on GitHub Pages, a key pasted into CONFIG that stays in this browser. */
import { useCallback, useEffect, useState } from 'react';

export const STATIC = process.env.NEXT_PUBLIC_STATIC === '1';
const LS_KEY = 'shadow.mission.config';

export type TileStyle = 'osm-dark' | 'osm' | 'custom';
export const TILE_STYLES: { id: TileStyle; label: string }[] = [
  { id: 'osm-dark', label: 'OPENSTREETMAP · TACTICAL DARK' },
  { id: 'osm', label: 'OPENSTREETMAP · STANDARD' },
  { id: 'custom', label: 'CUSTOM TILE URL' },
];

export interface LocalConfig { ovapiProxy: string; autoRefresh: boolean; tiles: TileStyle; tileUrl: string; anthropicKey: string }
export interface ServerConfig { server: boolean; ovapiProxy: string | null; assistant?: boolean }
/** Where the AI chat sends its requests: this server (its key), Anthropic directly (your browser key), or nowhere. */
export type AiRoute = 'server' | 'browser' | 'off';

export interface MissionConfig {
  server: boolean; // API routes exist
  ovapiProxy: string | null;
  local: LocalConfig;
  ready: boolean;
  ai: AiRoute;
}

const EMPTY_LOCAL: LocalConfig = { ovapiProxy: '', autoRefresh: true, tiles: 'osm-dark', tileUrl: '', anthropicKey: '' };

function readLocal(): LocalConfig {
  try {
    const j = JSON.parse(localStorage.getItem(LS_KEY) ?? '{}') as Partial<LocalConfig>;
    return {
      ovapiProxy: typeof j.ovapiProxy === 'string' ? j.ovapiProxy : '',
      autoRefresh: j.autoRefresh !== false,
      tiles: TILE_STYLES.some((t) => t.id === j.tiles) ? (j.tiles as TileStyle) : 'osm-dark',
      tileUrl: typeof j.tileUrl === 'string' ? j.tileUrl : '',
      anthropicKey: typeof j.anthropicKey === 'string' ? j.anthropicKey : '',
    };
  } catch { return { ...EMPTY_LOCAL }; }
}

export function useMissionConfig() {
  const [local, setLocalState] = useState<LocalConfig>(EMPTY_LOCAL);
  const [server, setServer] = useState<ServerConfig | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setLocalState(readLocal());
    if (STATIC) { setReady(true); return; }
    fetch('/api/transit/config', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: ServerConfig | null) => setServer(j))
      .catch(() => setServer(null))
      .finally(() => setReady(true));
  }, []);

  const setLocal = useCallback((patch: Partial<LocalConfig>) => {
    setLocalState((cur) => {
      const next = { ...cur, ...patch };
      try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }, []);

  const envProxy = process.env.NEXT_PUBLIC_OVAPI_PROXY || '';
  const cfg: MissionConfig = {
    server: !STATIC && !!server,
    ovapiProxy: local.ovapiProxy.trim() || envProxy || server?.ovapiProxy || null,
    local,
    ready,
    // A key typed here wins (it is what you just chose); otherwise the server's, if it has one.
    ai: local.anthropicKey.trim() ? 'browser' : !STATIC && server?.assistant ? 'server' : 'off',
  };
  return { cfg, setLocal };
}
