'use client';
/* Backward-scheduled morning + forward legs, one row per block. Minute steppers recalculate
 * the whole plan instantly; EDIT opens every field. Ride legs paired with a saved RET stop show
 * the live departure that matches them. Rows stream in when a trip loads. */
import { MODE_LABEL, uid } from '@/lib/transit/parse';
import { blockStatus, clock, type Block, type Schedule } from '@/lib/transit/schedule';
import { isRide, MODES, type Departure, type Leg, type Mode, type PrepTask, type SavedStop, type StopBoard, type Trip } from '@/lib/transit/types';
import { IconClose, IconExternal, IconPlus, IconWarn } from '../Icons';
import { Flash } from './fx';

const KIND_TAG: Record<string, string> = { wake: 'WAKE', prep: 'PREP', buffer: 'BUFFER', leave: 'LEAVE', wait: 'WAIT', arrive: 'ARRIVE', onward: 'ONWARD' };

export function Timeline({ trip, schedule, now, edit, onChange, stops, boards, revealKey }: {
  trip: Trip;
  schedule: Schedule;
  now: number;
  edit: boolean;
  onChange(t: Trip): void;
  stops: SavedStop[];
  boards: Record<string, StopBoard>;
  revealKey: string;
}) {
  const nextId = schedule.blocks.find((b) => b.start > now && b.kind !== 'wait')?.id ?? null;
  const setPrep = (id: string, patch: Partial<PrepTask>) => onChange({ ...trip, prep: trip.prep.map((p) => (p.id === id ? { ...p, ...patch, auto: false } : p)) });
  const setLeg = (id: string, patch: Partial<Leg>) => onChange({ ...trip, legs: trip.legs.map((l) => (l.id === id ? { ...l, ...patch, auto: false } : l)) });
  const drop = (b: Block) => b.ref?.type === 'prep'
    ? onChange({ ...trip, prep: trip.prep.filter((p) => p.id !== b.ref!.id) })
    : onChange({ ...trip, legs: trip.legs.filter((l) => l.id !== b.ref!.id) });
  const step = (b: Block, d: number) => {
    if (b.kind === 'buffer') return onChange({ ...trip, buffer: Math.max(0, trip.buffer + d) });
    if (b.ref?.type === 'prep') { const p = trip.prep.find((x) => x.id === b.ref!.id)!; return setPrep(p.id, { min: Math.max(0, p.min + d) }); }
    if (b.ref?.type === 'leg') { const l = trip.legs.find((x) => x.id === b.ref!.id)!; return setLeg(l.id, { min: Math.max(0, l.min + d) }); }
  };

  return (
    <div className="tl">
      <ol className="tl-list" key={revealKey}>
        {schedule.blocks.map((b, i) => {
          const st = blockStatus(b, now, nextId);
          const leg = b.ref?.type === 'leg' ? trip.legs.find((l) => l.id === b.ref!.id) : undefined;
          const prep = b.ref?.type === 'prep' ? trip.prep.find((p) => p.id === b.ref!.id) : undefined;
          const mins = Math.round((b.end - b.start) / 60000);
          const tag = b.kind === 'leg' ? `${MODE_LABEL[b.mode ?? 'transit']}${b.line ? ` ${b.line}` : ''}` : KIND_TAG[b.kind];
          const live = leg && isRide(leg.mode) ? liveFor(leg, b, stops, boards) : null;
          const steppable = b.kind === 'buffer' || !!leg || !!prep;
          return (
            <li key={b.id} className={`tl-row k-${b.kind} s-${st}${b.conflict ? ' conflict' : ''}${b.fixed ? ' fixed' : ''}`} style={{ ['--i' as string]: i }}>
              <Flash className="tl-time mono" value={clock(b.start)} />
              <span className="tl-pip" aria-hidden />
              <div className="tl-main">
                <div className="tl-line">
                  <span className="tl-tag mono">{tag}</span>
                  <span className="tl-label">{b.label}</span>
                  {b.fixed && <span className="tl-fixed mono" title="Fixed departure: the plan waits for it">@{clock(b.start)}</span>}
                  {(prep?.auto || leg?.auto) && <span className="tl-auto mono" title="Filled in by the parser: tweak or delete">AUTO</span>}
                  {leg?.src === 'ov' && isRide(leg.mode) && <span className="tl-ov mono" title="Real departure from the timetable (Transitous, OpenOV GTFS)">TIMETABLE</span>}
                </div>
                {b.kind === 'leg' && b.from && b.to && <div className="tl-sub mono dim">{b.from} → {b.to}{leg?.headsign ? ` · towards ${leg.headsign}` : ''}{leg?.track ? ` · track ${leg.track}` : ''}{leg?.agency ? ` · ${leg.agency}` : ''}</div>}
                {live && <LiveChip d={live.dep} stop={live.stop} plannedStart={b.start} now={now} />}
                {b.conflict && <div className="tl-warn small"><IconWarn size={12} /> {b.conflict}</div>}
                {edit && prep && <PrepEditor p={prep} onChange={(patch) => setPrep(prep.id, patch)} />}
                {edit && leg && <LegEditor l={leg} stops={stops} onChange={(patch) => setLeg(leg.id, patch)} />}
              </div>
              <div className="tl-ctl">
                {steppable ? (
                  <span className="stepper mono">
                    <button type="button" className="lk" aria-label={`${b.label}: one minute less`} onClick={() => step(b, -1)}>−</button>
                    <span>{b.kind === 'buffer' ? trip.buffer : leg?.min ?? prep?.min ?? mins}′</span>
                    <button type="button" className="lk" aria-label={`${b.label}: one minute more`} onClick={() => step(b, 1)}>+</button>
                  </span>
                ) : mins > 0 ? <span className="mono dim small">{mins}′</span> : null}
                {b.link && <a className="icon-btn lk" href={b.link} target="_blank" rel="noreferrer" aria-label={`Open ${b.label} in Google Maps`} title="Open in Google Maps"><IconExternal size={13} /></a>}
                {edit && (leg || prep) && <button type="button" className="icon-btn" aria-label={`Delete ${b.label}`} onClick={() => drop(b)}><IconClose size={13} /></button>}
              </div>
            </li>
          );
        })}
      </ol>
      {edit && (
        <div className="row gap wrap tl-add">
          <button type="button" className="btn btn-sm lk" onClick={() => onChange({ ...trip, prep: [...trip.prep, { id: uid('p'), kind: 'prep', label: 'Prep', min: 10 }] })}><IconPlus size={12} /> PREP BLOCK</button>
          <button type="button" className="btn btn-sm lk" onClick={() => onChange({ ...trip, legs: [...trip.legs, { id: uid('l'), mode: 'walk', label: '', min: 5, from: trip.legs[trip.legs.length - 1]?.to ?? trip.origin, to: trip.reach }] })}><IconPlus size={12} /> LEG</button>
        </div>
      )}
    </div>
  );
}

function liveFor(leg: Leg, b: Block, stops: SavedStop[], boards: Record<string, StopBoard>): { dep: Departure; stop: SavedStop } | null {
  const stop = leg.stop ? stops.find((s) => s.id === leg.stop) : leg.line ? stops.find((s) => s.code && s.lines.map((x) => x.toUpperCase()).includes(leg.line!.toUpperCase())) : undefined;
  const board = stop && boards[stop.id];
  if (!stop || !board) return null;
  const dep = board.departures.find((d) => (!leg.line || d.line.toUpperCase() === leg.line.toUpperCase()) && d.expected >= b.start - 2 * 60000 && d.status !== 'CANCEL');
  return dep ? { dep, stop } : null;
}

function LiveChip({ d, stop, plannedStart, now }: { d: Departure; stop: SavedStop; plannedStart: number; now: number }) {
  const slack = Math.round((d.expected - plannedStart) / 60000);
  const inMin = Math.round((d.expected - now) / 60000);
  return (
    <div className="tl-live mono small" title={`Live from OVAPI · ${stop.name}`}>
      <span className="live-dot" aria-hidden />LIVE {d.line} {d.destination.slice(0, 18)} · {clock(d.expected)}
      {d.delay !== 0 && <span className={d.delay > 0 ? 'amber' : 'cyan'}> {d.delay > 0 ? '+' : ''}{d.delay}′</span>}
      <span className="dim"> · {slack >= 0 ? `${slack}′ after you reach the stop` : `${-slack}′ before plan`}{inMin >= 0 && inMin < 90 ? ` · in ${inMin}′` : ''}</span>
    </div>
  );
}

function PrepEditor({ p, onChange }: { p: PrepTask; onChange(patch: Partial<PrepTask>): void }) {
  return (
    <div className="tl-edit">
      <input className="field" value={p.label} aria-label="Label" onChange={(e) => onChange({ label: e.target.value })} />
      <input className="field w-num" type="number" min={0} value={p.min} aria-label="Minutes" onChange={(e) => onChange({ min: Math.max(0, +e.target.value || 0) })} />
      <input className="field w-time" type="time" value={p.at ?? ''} aria-label="Said time (optional)" title="The time you said this happens (checked, not forced)" onChange={(e) => onChange({ at: e.target.value || undefined })} />
    </div>
  );
}

function LegEditor({ l, stops, onChange }: { l: Leg; stops: SavedStop[]; onChange(patch: Partial<Leg>): void }) {
  return (
    <div className="tl-edit">
      <select className="field w-mode" value={l.mode} aria-label="Mode" onChange={(e) => onChange({ mode: e.target.value as Mode })}>
        {MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
      </select>
      {isRide(l.mode) && <input className="field w-line" value={l.line ?? ''} placeholder="line" aria-label="Line" onChange={(e) => onChange({ line: e.target.value.trim() || undefined })} />}
      <input className="field w-num" type="number" min={0} value={l.min} aria-label="Minutes" onChange={(e) => onChange({ min: Math.max(0, +e.target.value || 0) })} />
      {isRide(l.mode) && <input className="field w-time" type="time" value={l.at ?? ''} aria-label="Fixed departure (optional)" title="Fixed departure: the plan waits for it" onChange={(e) => onChange({ at: e.target.value || undefined })} />}
      <input className="field" value={l.from} placeholder="from" aria-label="From" onChange={(e) => onChange({ from: e.target.value })} />
      <input className="field" value={l.to} placeholder="to" aria-label="To" onChange={(e) => onChange({ to: e.target.value })} />
      {isRide(l.mode) && stops.length > 0 && (
        <select className="field" value={l.stop ?? ''} aria-label="Live RET stop" title="Pair this leg with a saved stop's live departures" onChange={(e) => onChange({ stop: e.target.value || undefined })}>
          <option value="">live: auto (by line)</option>
          {stops.map((s) => <option key={s.id} value={s.id}>live: {s.name}</option>)}
        </select>
      )}
    </div>
  );
}
