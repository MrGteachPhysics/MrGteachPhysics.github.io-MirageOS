/* What the DISPATCH AI is told about the app: compact, plain text, ids included so it can edit
 * the exact block. Pure. */
import { hhmm, summarize, type Itinerary, type TimetableQuery } from './motis';
import { clock, computeSchedule } from './schedule';
import { isRide, type SavedStop, type TransitProfile, type Trip } from './types';
import { placeKey } from './geo';

export function describeTrip(t: Trip, p: TransitProfile): string {
  const s = computeSchedule(t, p);
  const home = /^home$/i.test(t.origin.trim()) ? (p.home ? ` = ${p.home}${p.places[placeKey(p.home)] ? '' : ' (not on the map yet)'}` : ' (home address NOT SET)') : '';
  const out = [
    `open trip: ${t.destination} on ${t.date}, from ${t.origin}${home}; legs end at ${t.reach}; leave_by ${t.leaveBy ?? '-'}; arrive_by ${t.arriveBy ?? '-'}; buffer ${t.buffer} min`,
    `wake ${clock(s.wake)} · leave ${clock(s.leave)} · arrive ${t.reach} ${clock(s.eta)} · anchor ${s.anchor}`,
    'schedule:',
  ];
  for (const b of s.blocks) {
    const leg = b.ref?.type === 'leg' ? t.legs.find((l) => l.id === b.ref!.id) : undefined;
    const min = Math.round((b.end - b.start) / 60000);
    const extra = leg ? [leg.line && `line ${leg.line}`, leg.headsign && `towards ${leg.headsign}`, leg.track && `track ${leg.track}`, leg.at && isRide(leg.mode) && `departs ${leg.at}`, leg.src === 'ov' ? 'from timetable' : isRide(leg.mode) ? 'guessed, not from timetable' : ''].filter(Boolean).join(', ') : '';
    out.push(`  ${clock(b.start)} ${b.kind}${b.ref ? ` [${b.ref.type} id=${b.ref.id}]` : ''} ${b.label}${min ? ` (${min} min)` : ''}${b.from && b.to && leg ? ` ${b.from} → ${b.to}` : ''}${extra ? ` (${extra})` : ''}${b.conflict ? ` CONFLICT: ${b.conflict}` : ''}`);
  }
  if (s.warnings.length) out.push(`warnings: ${s.warnings.join(' | ')}`);
  if (t.notes.length) out.push(`notes: ${t.notes.join(' | ')}`);
  return out.join('\n');
}

export function describeOptions(q: TimetableQuery, list: Itinerary[], bestId: string | null, fits: Set<string>, usedId?: string | null): string {
  if (!list.length) return `timetable search ${q.from} → ${q.why}: no connections found`;
  // Keep it short: the options around the best one.
  const bi = Math.max(0, list.findIndex((i) => i.id === (usedId ?? bestId)));
  const from = Math.max(0, bi - 3);
  const lines = list.slice(from, from + 7).map((it, k) => {
    const n = from + k + 1;
    const tags = [it.id === bestId && 'BEST FIT', fits.has(it.id) ? 'fits' : 'does not fit the times', it.id === usedId && 'IN PLAN', it.realTime && 'live data'].filter(Boolean).join(', ');
    const rides = it.legs.filter((l) => isRide(l.mode)).map((l) => `${l.agency ? `${l.agency} ` : ''}${l.mode} ${l.line ?? ''} ${hhmm(l.start)}${l.delay ? ` (${l.delay > 0 ? '+' : ''}${l.delay} min)` : ''} from ${l.from}${l.track ? ` track ${l.track}` : ''} towards ${l.headsign ?? l.to}`).join('; ');
    return `  option ${n}: ${summarize(it)} [${tags}]${rides ? `\n     ${rides}` : ''}`;
  });
  return [`timetable (Transitous) ${q.from} → ${q.why}:`, ...lines].join('\n');
}

export function describeApp(opts: {
  now: number;
  trip: Trip | null;
  profile: TransitProfile;
  trips: { path: string; trip: Trip }[];
  open: string | null;
  timetable: string | null;
}): string {
  const d = new Date(opts.now);
  const day = d.toLocaleDateString('en-GB', { weekday: 'long' });
  const p = opts.profile;
  const stops = (s: SavedStop[]) => s.map((x) => `${x.name}${x.code ? '' : ' (not linked)'}${x.lines.length ? ` lines ${x.lines.join('/')}` : ''}`).join('; ') || 'none';
  return [
    `now: ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${clock(opts.now)} (${day}), Europe/Amsterdam`,
    `home: ${p.home ? `${p.home}${p.places[placeKey(p.home)] ? ' (on the map)' : ' (not on the map yet)'}` : 'NOT SET'} · default buffer ${p.buffer} min`,
    `saved RET stops: ${stops(p.stops)}`,
    `saved trips: ${opts.trips.map((x) => `${x.trip.date} ${x.trip.destination}${x.path === opts.open ? ' (open)' : ''}`).join('; ') || 'none'}`,
    opts.trip ? describeTrip(opts.trip, p) : 'open trip: none',
    ...(opts.timetable ? [opts.timetable] : []),
  ].join('\n');
}
