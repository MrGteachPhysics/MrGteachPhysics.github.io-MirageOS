'use client';
/* Live RET departures (OVAPI) for saved stops: planned vs expected, delay badges, and which
 * departures you can still make given the walk to the stop. A radar sweeps while fetching. */
import { useEffect, useRef, useState } from 'react';
import { slugify } from '@/lib/parse';
import type { SavedStop, StopBoard, StopHit } from '@/lib/transit/types';
import { IconClose, IconEdit, IconPlus, IconRefresh, IconSearch } from '../Icons';

const MODE_CHAR: Record<string, string> = { METRO: 'M', TRAM: 'T', BUS: 'B', BOAT: 'F', FERRY: 'F', TRAIN: 'R' };
const hm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function RetBoard({ stops, boards, fetching, fetched, auto, setAuto, onRefresh, onSave, onRemove, search, now, via, seed }: {
  stops: SavedStop[];
  boards: Record<string, StopBoard>;
  fetching: boolean;
  fetched: number;
  auto: boolean;
  setAuto(v: boolean): void;
  onRefresh(): void;
  onSave(stop: SavedStop, prevId?: string): void;
  onRemove(id: string): void;
  search(q: string): Promise<StopHit[]>;
  now: number;
  via: string;
  seed: { n: number; q: string } | null;
}) {
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<StopHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const runSearch = async (text: string) => {
    if (text.trim().length < 2) return;
    setBusy(true); setErr(null);
    try { setHits(await search(text.trim())); } catch (e) { setErr((e as Error).message); setHits(null); } finally { setBusy(false); }
  };
  useEffect(() => {
    if (!seed) return;
    setAdding(true);
    if (seed.q) { setQ(seed.q); runSearch(seed.q); }
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [seed?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const linked = stops.filter((s) => s.code);
  const age = fetched ? Math.max(0, Math.round((now - fetched) / 1000)) : null;

  return (
    <section className={`mx-panel ret${fetching ? ' scanning' : ''}`} aria-label="Live RET departures">
      <header className="mx-head">
        <Radar on={fetching} />
        <h3 className="mx-h">LIVE RET <span className="dim">// OVAPI</span></h3>
        <span className="mono small dim ret-age" aria-live="polite">{fetching ? 'SCANNING…' : age === null ? 'NO DATA' : `${age}s AGO · ${via.toUpperCase()}`}</span>
        <button type="button" className={`hud-btn lk${auto ? ' on' : ''}`} aria-pressed={auto} onClick={() => setAuto(!auto)} title="Refresh every 30 s while this tab is open">auto</button>
        <button type="button" className="btn btn-sm lk" onClick={onRefresh} disabled={fetching || !linked.length} title="Refresh now"><IconRefresh size={13} /> REFRESH</button>
      </header>
      <div className="ret-scanbar" aria-hidden />

      {stops.length === 0 && !adding && <p className="empty">No saved stops. Add your home stop and Leuvehaven to see live departures before you leave.</p>}

      <ul className="ret-stops">
        {stops.map((s) => {
          const b = boards[s.id];
          const firstOk = b?.departures.find((d) => d.status !== 'CANCEL' && d.expected - now >= s.walk * 60000);
          return (
            <li key={s.id} className="ret-stop">
              <div className="ret-stop-head">
                <span className="ret-stop-name">{b?.name && !s.name ? b.name : s.name}</span>
                <span className="mono small dim">{s.code ? `${s.kind === 'tpc' ? 'TPC' : 'AREA'} ${s.code}` : 'NOT LINKED'}{s.walk ? ` · WALK ${s.walk}′` : ''}{s.lines.length ? ` · ${s.lines.join(' ')}` : ''}</span>
                <button type="button" className="icon-btn" aria-label={`Edit ${s.name}`} onClick={() => setEditing(editing === s.id ? null : s.id)}><IconEdit size={13} /></button>
              </div>
              {editing === s.id && <StopEditor stop={s} onSave={(x) => { onSave(x, s.id); setEditing(null); }} onRemove={() => { onRemove(s.id); setEditing(null); }} onSearch={() => { setAdding(true); setQ(s.name); runSearch(s.name); }} />}
              {!s.code && editing !== s.id && (
                <button type="button" className="btn btn-sm lk ret-link" onClick={() => { setAdding(true); setQ(s.name); runSearch(s.name); }}><IconSearch size={12} /> LINK STOP: SEARCH “{s.name}”</button>
              )}
              {b?.error && <p className="err ret-err">{b.error}</p>}
              {b && !b.error && b.departures.length === 0 && <p className="dim small ret-none">No departures in the feed right now.</p>}
              {b && b.departures.length > 0 && (
                <table className="ret-table mono">
                  <thead><tr><th>LINE</th><th>TO</th><th>PLAN</th><th>EXP</th><th>Δ</th><th>IN</th></tr></thead>
                  <tbody>
                    {b.departures.slice(0, 6).map((d, i) => {
                      const mins = Math.round((d.expected - now) / 60000);
                      const cancel = d.status === 'CANCEL';
                      const miss = !cancel && s.walk > 0 && d.expected - now < s.walk * 60000;
                      const next = d === firstOk;
                      return (
                        <tr key={d.key} className={`${cancel ? 'dep-cancel' : ''}${miss ? ' dep-miss' : ''}${next ? ' dep-next' : ''}`} style={{ ['--i' as string]: i }}>
                          <td><span className="line-badge" title={d.mode}><i>{MODE_CHAR[d.mode] ?? d.mode[0]}</i>{d.line}</span></td>
                          <td className="dep-dest" title={`${d.destination}${d.operator && d.operator !== 'RET' ? ` · ${d.operator}` : ''}`}>{d.destination}{d.operator && d.operator !== 'RET' ? <span className="dim"> · {d.operator}</span> : null}</td>
                          <td className="dim">{hm(d.planned)}</td>
                          <td>{hm(d.expected)}</td>
                          <td><Delay d={d.delay} cancel={cancel} /></td>
                          <td className="dep-in">{cancel ? '—' : miss ? <span className="dim">MISS</span> : mins <= 0 ? 'NOW' : `${mins}′`}{next && <span className="next-tag">NEXT</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {b?.messages.map((m) => <p key={m} className="ret-msg small">{m}</p>)}
            </li>
          );
        })}
      </ul>

      {adding ? (
        <div className="inline-form ret-add">
          <label className="mono dim" htmlFor="ret-q">FIND A STOP (OVAPI STOP AREAS)</label>
          <div className="row gap">
            <input id="ret-q" ref={inputRef} className="field" value={q} placeholder="leuvehaven · beurs · rotterdam centraal" onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') runSearch(q); if (e.key === 'Escape') setAdding(false); }} />
            <button type="button" className="btn lk" onClick={() => runSearch(q)} disabled={busy}>{busy ? '…' : 'SEARCH'}</button>
            <button type="button" className="icon-btn" aria-label="Close search" onClick={() => { setAdding(false); setHits(null); }}><IconClose size={14} /></button>
          </div>
          {err && <p className="err">{err}</p>}
          {hits && hits.length === 0 && <p className="dim small">No stop areas match. Try the stop name only, e.g. “leuvehaven”.</p>}
          {hits && hits.length > 0 && (
            <ul className="ret-hits">
              {hits.map((h) => (
                <li key={h.code}>
                  <button type="button" className="dep-node lk" onClick={() => {
                    const existing = stops.find((s) => !s.code && s.name.toLowerCase().includes((h.name.split(',').pop() ?? '').trim().toLowerCase()));
                    onSave({ id: existing?.id ?? slugify(h.name), name: existing?.name ?? h.name, code: h.code, kind: 'stoparea', walk: existing?.walk ?? 5, lines: existing?.lines ?? [], lat: h.lat, lng: h.lng }, existing?.id);
                    setHits(null); setAdding(false); setQ('');
                  }}>
                    <span className="dep-title">{h.name}</span><span className="dep-type mono">{h.code}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="dim small">Or enter timing point codes by hand: edit <code>systems/transit/transit.yaml</code> (<code>kind: tpc</code>).</p>
        </div>
      ) : (
        <button type="button" className="btn btn-sm lk ret-addbtn" onClick={() => { setAdding(true); requestAnimationFrame(() => inputRef.current?.focus()); }}><IconPlus size={12} /> ADD STOP</button>
      )}
    </section>
  );
}

function Delay({ d, cancel }: { d: number; cancel: boolean }) {
  if (cancel) return <span className="delay delay-cancel">CANCEL</span>;
  if (d === 0) return <span className="delay delay-ok">ON TIME</span>;
  if (d < 0) return <span className="delay delay-early">{d}</span>;
  return <span className={`delay ${d >= 5 ? 'delay-bad' : 'delay-late'}`}>+{d}</span>;
}

function StopEditor({ stop, onSave, onRemove, onSearch }: { stop: SavedStop; onSave(s: SavedStop): void; onRemove(): void; onSearch(): void }) {
  const [s, setS] = useState(stop);
  return (
    <div className="inline-form stop-edit">
      <div className="mx-grid2">
        <label className="mono dim">NAME<input className="field" value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></label>
        <label className="mono dim">WALK MIN<input className="field" type="number" min={0} max={60} value={s.walk} onChange={(e) => setS({ ...s, walk: Math.max(0, +e.target.value || 0) })} /></label>
        <label className="mono dim">CODE<input className="field" value={s.code} onChange={(e) => setS({ ...s, code: e.target.value.trim(), kind: /^\d{6,}(,\d{6,})*$/.test(e.target.value.trim()) ? 'tpc' : 'stoparea' })} /></label>
        <label className="mono dim">LINES (FILTER)<input className="field" value={s.lines.join(' ')} placeholder="all" onChange={(e) => setS({ ...s, lines: e.target.value.split(/[\s,]+/).filter(Boolean) })} /></label>
      </div>
      <div className="row gap wrap">
        <button type="button" className="btn btn-primary btn-sm lk" onClick={() => onSave(s)}>SAVE</button>
        <button type="button" className="btn btn-sm lk" onClick={onSearch}><IconSearch size={12} /> RE-LINK</button>
        <button type="button" className="btn btn-sm lk red-btn" onClick={onRemove}>REMOVE</button>
      </div>
    </div>
  );
}

function Radar({ on }: { on: boolean }) {
  return (
    <svg className={`radar${on ? ' on' : ''}`} viewBox="-10 -10 20 20" width="20" height="20" aria-hidden>
      <circle r="8.5" className="radar-ring" />
      <circle r="4.5" className="radar-ring" />
      <g className="radar-arm"><circle r="8.5" className="g-ghost" /><path d="M0 0 L0 -8.5 A8.5 8.5 0 0 1 6 -6 Z" className="radar-wedge" /><line x1="0" y1="0" x2="0" y2="-8.5" /></g>
      <circle r="1.2" className="radar-dot" />
    </svg>
  );
}
