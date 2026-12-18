'use client';
/* Real departures for the trip (Transitous: OpenOV GTFS, i.e. RET, NS and the rest). Lists the
 * connections around the plan's time, marks which fit LEAVE BY / the deadline, and USE puts one
 * into the timeline as fixed departures. */
import { MODE_LABEL } from '@/lib/transit/parse';
import { hhmm, type Itinerary, type TimetableQuery } from '@/lib/transit/motis';
import { isRide } from '@/lib/transit/types';

export interface TimetableState {
  q: TimetableQuery | null;
  list: Itinerary[];
  bestId: string | null;
  fits: Set<string>;
  busy: boolean;
  err: string | null;
  usedId: string | null;
  fetched: number;
}

export const EMPTY_TT: TimetableState = { q: null, list: [], bestId: null, fits: new Set(), busy: false, err: null, usedId: null, fetched: 0 };

export function TimetablePanel({ tt, target, setTarget, canDestination, destination, onFind, onUse, onUndo, canUndo, needs }: {
  tt: TimetableState;
  target: 'auto' | 'destination';
  setTarget(t: 'auto' | 'destination'): void;
  canDestination: boolean;
  destination: string;
  onFind(): void;
  onUse(it: Itinerary): void;
  onUndo(): void;
  canUndo: boolean;
  /** why it can't search yet (no home address, place not on the map) */
  needs: string | null;
}) {
  const { q } = tt;
  // Around the best fit: a few earlier and later options, not every departure of the hour.
  const bi = Math.max(0, tt.list.findIndex((i) => i.id === (tt.usedId ?? tt.bestId)));
  const shown = tt.list.slice(Math.max(0, bi - 4), Math.max(0, bi - 4) + 8);
  return (
    <section className="mx-panel mx-tt" aria-label="Real timetable">
      <header className="mx-head">
        <h3 className="mx-h">TIMETABLE</h3>
        <span className="mono small dim">TRANSITOUS · RET / NS GTFS{tt.list.some((i) => i.realTime) ? ' · LIVE DELAYS' : ''}</span>
        <span className="grow" />
        {canDestination && (
          <select className="field tt-to" value={target} aria-label="Plan to" onChange={(e) => setTarget(e.target.value as 'auto' | 'destination')}>
            <option value="auto">plan my legs</option>
            <option value="destination">all the way to {destination}</option>
          </select>
        )}
        {canUndo && <button type="button" className="btn btn-sm lk" onClick={onUndo} title="Put back the legs from before the timetable">UNDO</button>}
        <button type="button" className="btn btn-sm lk" disabled={tt.busy || !!needs} onClick={onFind}>{tt.busy ? 'SEARCHING…' : tt.list.length ? 'REFRESH' : 'FIND DEPARTURES'}</button>
      </header>
      {needs ? <p className="dim small">{needs}</p> : q && <p className="mono small dim tt-why">{q.from} → {q.why}</p>}
      {tt.err && <p className="err">{tt.err}</p>}
      {tt.list.length > 0 && (
        <ol className="tt-list" aria-label="Connections">
          {shown.map((it, i) => {
            const fits = tt.fits.has(it.id);
            const used = tt.usedId === it.id;
            const late = q?.deadline !== null && q?.deadline !== undefined && it.end > q.deadline;
            const after = q?.leaveBy !== null && q?.leaveBy !== undefined && it.start > q.leaveBy;
            return (
              <li key={it.id} className={`tt-row${fits ? ' fits' : ''}${used ? ' used' : ''}${it.id === tt.bestId ? ' best' : ''}`} style={{ ['--i' as string]: i }}>
                <span className="tt-times mono">{hhmm(it.start)}<span className="dim">→</span>{hhmm(it.end)}</span>
                <span className="tt-rides">
                  {it.legs.filter((l) => isRide(l.mode)).map((l, k) => (
                    <span key={k} className="tt-ride" title={`${l.agency ?? ''} ${MODE_LABEL[l.mode]} ${l.line ?? ''} → ${l.headsign ?? l.to}${l.track ? ` · track ${l.track}` : ''}`}>
                      <span className="tl-tag mono">{MODE_LABEL[l.mode]}{l.line ? ` ${l.line}` : ''}</span>
                      <span className="mono small">{hhmm(l.start)}</span>
                      {l.delay !== 0 && <span className={`mono small ${l.delay > 0 ? 'amber' : 'cyan'}`}>{l.delay > 0 ? '+' : ''}{l.delay}′</span>}
                      <span className="small dim tt-stop">{l.from}</span>
                    </span>
                  ))}
                  {!it.legs.some((l) => isRide(l.mode)) && <span className="small dim">walk only</span>}
                </span>
                <span className="mono small dim tt-meta">
                  {Math.round((it.end - it.start) / 60000)}′ · {it.transfers}×
                  {it.realTime && <span className="emerald"> RT</span>}
                  {late && <span className="red"> LATE</span>}
                  {after && !late && <span className="amber"> AFTER {q?.leaveBy ? hhmm(q.leaveBy) : ''}</span>}
                </span>
                <button type="button" className={`btn btn-sm lk${used ? ' on' : it.id === tt.bestId ? ' btn-ok' : ''}`} aria-pressed={used} onClick={() => onUse(it)}>
                  {used ? 'IN PLAN' : 'USE'}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {!tt.busy && !tt.err && tt.fetched > 0 && !tt.list.length && <p className="dim small">No connections found in this time window. Try another time, or check the place on the map.</p>}
      <p className="dim small">Departures: <a className="lk" href="https://transitous.org" target="_blank" rel="noreferrer">Transitous</a>, a free community service (<a className="lk" href="https://transitous.org/sources/" target="_blank" rel="noreferrer">data sources</a>: OpenOV GTFS for RET, NS, …; © OpenStreetMap contributors). USE writes a connection into the timeline as fixed departures; prep stays yours. Live delays show close to departure.</p>
    </section>
  );
}
