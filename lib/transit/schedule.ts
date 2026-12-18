/* Trip → time-blocked schedule. Prep runs BACKWARD from the leave time, legs run FORWARD.
 * Pure: every number is derived from the Trip, so any tweak recalculates the whole morning. */
import { GENERIC_PLACE, fromMin, legLabel, toMin } from './parse';
import { isRide, type Leg, type Mode, type Trip, type TransitProfile } from './types';

export type BlockKind = 'wake' | 'prep' | 'buffer' | 'leave' | 'leg' | 'wait' | 'arrive' | 'onward';

export interface Block {
  id: string;
  kind: BlockKind;
  label: string;
  start: number; // epoch ms
  end: number;
  mode?: Mode;
  line?: string;
  from?: string;
  to?: string;
  fixed?: boolean;
  conflict?: string;
  ref?: { type: 'prep' | 'leg'; id: string };
  link?: string;
}

export interface Schedule {
  blocks: Block[];
  wake: number;
  leave: number;
  eta: number;
  travelMin: number;
  prepMin: number;
  warnings: string[];
  anchor: 'leave-by' | 'arrive-by' | 'fixed-leg' | 'default';
}

export type MissionStatus = 'UPCOMING' | 'BUFFER' | 'GO NOW' | 'LATE' | 'EN ROUTE' | 'COMPLETE';
export type BlockStatus = 'done' | 'now' | 'next' | 'upcoming';

const MIN = 60000;

/** Local midnight of YYYY-MM-DD. */
export function dayStart(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getTime();
}
export const clock = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

export function computeSchedule(trip: Trip, profile?: Pick<TransitProfile, 'home'>): Schedule {
  const day = dayStart(trip.date);
  const at = (hhmm: string) => day + toMin(hhmm) * MIN;
  const warnings: string[] = [];
  const legs = trip.legs;
  const travelMin = legs.reduce((s, l) => s + Math.max(0, l.min), 0);
  const prepMin = trip.prep.reduce((s, p) => s + Math.max(0, p.min), 0);
  const buffer = Math.max(0, trip.buffer);

  // --- anchor: when do we walk out the door? ---
  let leave: number;
  let anchor: Schedule['anchor'];
  const fixedIdx = legs.findIndex((l) => l.at && isRide(l.mode));
  if (trip.leaveBy) { leave = at(trip.leaveBy); anchor = 'leave-by'; }
  else if (trip.arriveBy) { leave = at(trip.arriveBy) - travelMin * MIN; anchor = 'arrive-by'; }
  else if (fixedIdx >= 0) { leave = at(legs[fixedIdx].at!) - legs.slice(0, fixedIdx).reduce((s, l) => s + l.min, 0) * MIN; anchor = 'fixed-leg'; }
  else { leave = at('08:00'); anchor = 'default'; warnings.push('No leave time found. Set LEAVE BY, or say "leave by 06:55".'); }

  // --- backward: buffer, then prep in reverse ---
  const pre: Block[] = [];
  let t = leave;
  if (buffer > 0) {
    pre.unshift({ id: 'buffer', kind: 'buffer', label: 'Buffer margin', start: t - buffer * MIN, end: t });
    t -= buffer * MIN;
  }
  for (let i = trip.prep.length - 1; i >= 0; i--) {
    const p = trip.prep[i];
    const start = t - Math.max(0, p.min) * MIN;
    const b: Block = { id: p.id, kind: p.kind, label: p.label, start, end: t, ref: { type: 'prep', id: p.id } };
    if (p.at) {
      const said = at(p.at);
      const drift = Math.round((said - start) / MIN);
      if (drift > 0) b.conflict = `You said ${p.at}; the plan needs ${clock(start)} (${drift} min earlier).`;
    }
    pre.unshift(b);
    t = start;
  }
  const wake = t;

  // --- forward: legs, waiting for fixed departures ---
  const post: Block[] = [{ id: 'leave', kind: 'leave', label: 'LEAVE HOUSE', start: leave, end: leave }];
  t = leave;
  for (const l of legs) {
    if (l.at && isRide(l.mode)) {
      let dep = at(l.at);
      if (dep < t - 12 * 60 * MIN) dep += 24 * 60 * MIN; // after midnight
      const gap = Math.round((dep - t) / MIN);
      if (gap > 0) { post.push({ id: `wait-${l.id}`, kind: 'wait', label: `Wait for ${l.mode}${l.line ? ` ${l.line}` : ''}`, start: t, end: dep }); t = dep; }
      else if (gap < 0) {
        post.push(legBlock(l, legs, t, true, `Reaches the stop at ${clock(t)}, ${-gap} min after the ${l.at} departure.`));
        t += l.min * MIN;
        continue;
      }
      post.push(legBlock(l, legs, t, true));
    } else post.push(legBlock(l, legs, t, false));
    t += Math.max(0, l.min) * MIN;
  }
  const eta = t;
  post.push({ id: 'arrive', kind: 'arrive', label: `ARRIVE ${trip.reach.toUpperCase()}`, start: eta, end: eta, to: trip.reach });
  if (hasOnward(trip)) {
    post.push({ id: 'onward', kind: 'onward', label: `Onward to ${trip.destination}`, start: eta, end: eta, from: trip.reach, to: trip.destination, mode: 'transit' });
  }
  if (trip.arriveBy && trip.leaveBy) {
    const over = Math.round((eta - at(trip.arriveBy)) / MIN);
    if (over > 0) warnings.push(`ETA ${clock(eta)} is ${over} min after your ${trip.arriveBy} arrive-by.`);
  }
  // Prep drift propagates down the morning: report the earliest one, not every block.
  const firstPre = pre.find((b) => b.conflict);
  if (firstPre) warnings.push(firstPre.conflict!);
  for (const b of post) if (b.conflict) warnings.push(b.conflict);

  // --- deep links per block ---
  const home = profile?.home?.trim() || '';
  for (const b of post) {
    if (b.kind === 'leg' || b.kind === 'onward') b.link = legLink(b, trip, home);
  }
  return { blocks: [...pre, ...post], wake, leave, eta, travelMin, prepMin, warnings, anchor };
}

function legBlock(l: Leg, legs: Leg[], start: number, fixed: boolean, conflict?: string): Block {
  return {
    id: l.id, kind: 'leg', label: legLabel(l, legs), start, end: start + Math.max(0, l.min) * MIN,
    mode: l.mode, line: l.line, from: l.from, to: l.to, fixed, conflict, ref: { type: 'leg', id: l.id },
  };
}

/** Is there a hop after the legs end? Not when "Amsterdam Centraal" already is "Amsterdam". */
export function hasOnward(trip: Pick<Trip, 'destination' | 'reach'>): boolean {
  const d = trip.destination.trim().toLowerCase(), r = trip.reach.trim().toLowerCase();
  return !!d && d !== r && !r.includes(d) && !d.includes(r);
}

/* ---------- status ---------- */

export function missionStatus(s: Schedule, buffer: number, now: number, departed: boolean): MissionStatus {
  if (now >= s.eta && (departed || now >= s.leave + 60 * MIN)) return 'COMPLETE';
  if (departed) return 'EN ROUTE';
  const win = Math.max(buffer, 5) * MIN;
  if (now < s.leave - win) return 'UPCOMING';
  if (now < s.leave - 2 * MIN) return 'BUFFER';
  if (now < s.leave + MIN) return 'GO NOW';
  return 'LATE';
}

export function blockStatus(b: Block, now: number, nextId: string | null): BlockStatus {
  if (b.end <= now && b.end !== b.start) return 'done';
  if (b.start === b.end) return b.start <= now ? 'done' : b.id === nextId ? 'next' : 'upcoming';
  if (b.start <= now) return 'now';
  return b.id === nextId ? 'next' : 'upcoming';
}

/* ---------- Google Maps deep links (always available, no key) ---------- */

const TRAVEL: Partial<Record<Mode, string>> = { walk: 'walking', bike: 'bicycling', car: 'driving' };
export function mapsDirLink(origin: string, destination: string, mode: Mode | 'transit' = 'transit'): string {
  const p = new URLSearchParams({ api: '1', origin, destination, travelmode: TRAVEL[mode as Mode] ?? 'transit' });
  return `https://www.google.com/maps/dir/?${p.toString()}`;
}
export const mapsSearchLink = (q: string) => `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: q }).toString()}`;

/** Places a link can actually route between: origin, every non-generic leg end, reach, destination. */
function namedPlaces(trip: Trip): string[] {
  const out = [trip.origin];
  for (const l of trip.legs) if (l.to && !GENERIC_PLACE.test(l.to) && !/ exit$/i.test(l.to) && out[out.length - 1] !== l.to) out.push(l.to);
  if (out[out.length - 1] !== trip.reach) out.push(trip.reach);
  if (hasOnward(trip) && out[out.length - 1] !== trip.destination) out.push(trip.destination);
  return out;
}

export function resolvePlace(p: string, home: string) {
  return /^home$/i.test(p.trim()) && home ? home : p;
}

const isGeneric = (p?: string) => !p || GENERIC_PLACE.test(p) || / exit$/i.test(p);

function legLink(b: Block, trip: Trip, home: string): string {
  let from = b.from ?? trip.origin;
  let to = b.to ?? trip.reach;
  let mode: Mode = b.mode ?? 'transit';
  // Generic ends ("Bus stop", "Metro exit") can't be routed: widen to the nearest named places.
  if (isGeneric(from) && !/^home$/i.test(from)) { from = lastNamedBefore(trip, b.id) ?? trip.origin; mode = 'transit'; }
  if (isGeneric(to)) { to = nextNamedAfter(trip, b.id) ?? trip.reach; mode = 'transit'; }
  if (b.mode === 'walk' && !isGeneric(b.to) && !isGeneric(b.from)) mode = 'walk';
  return mapsDirLink(resolvePlace(from, home), resolvePlace(to, home), mode);
}

function lastNamedBefore(trip: Trip, legId: string): string | undefined {
  const i = trip.legs.findIndex((l) => l.id === legId);
  for (let k = i; k >= 0; k--) { const f = trip.legs[k].from; if (!isGeneric(f) || /^home$/i.test(f)) return f; }
  return undefined;
}
function nextNamedAfter(trip: Trip, legId: string): string | undefined {
  const i = trip.legs.findIndex((l) => l.id === legId);
  for (let k = Math.max(0, i); k < trip.legs.length; k++) { const t = trip.legs[k].to; if (!isGeneric(t)) return t; }
  return undefined;
}

/** The place-to-place segments of a trip, each with a deep link: the "always usable" route. */
export function segmentLinks(trip: Trip, home: string): { from: string; to: string; href: string; onward?: boolean }[] {
  const named = namedPlaces(trip);
  const out = [];
  for (let i = 0; i < named.length - 1; i++) {
    const onward = named[i] === trip.reach && named[i + 1] === trip.destination && hasOnward(trip);
    out.push({ from: named[i], to: named[i + 1], href: mapsDirLink(resolvePlace(named[i], home), resolvePlace(named[i + 1], home)), onward });
  }
  if (named.length > 2) out.push({ from: named[0], to: named[named.length - 1], href: mapsDirLink(resolvePlace(named[0], home), resolvePlace(named[named.length - 1], home)), onward: false });
  return out;
}

/** Waypoints for the route schematic: origin, each leg end (collapsed), onward destination. */
export function waypoints(trip: Trip): { name: string; mode?: Mode; line?: string; legId?: string; onward?: boolean }[] {
  const out: { name: string; mode?: Mode; line?: string; legId?: string; onward?: boolean }[] = [{ name: trip.origin }];
  for (const l of trip.legs) {
    if (l.mode === 'transfer') continue;
    if (out[out.length - 1].name === l.to) continue;
    out.push({ name: l.to, mode: l.mode, line: l.line, legId: l.id });
  }
  if (hasOnward(trip) && trip.destination !== out[out.length - 1].name) out.push({ name: trip.destination, mode: 'transit', onward: true });
  return out;
}

export const hhmmOf = (ms: number) => fromMin(new Date(ms).getHours() * 60 + new Date(ms).getMinutes());
