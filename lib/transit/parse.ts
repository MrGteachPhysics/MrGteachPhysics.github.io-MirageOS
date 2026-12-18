/* Natural-language trip brief → structured Trip. Pure; no I/O.
 *
 * Handles prose ("Going to Cologne tomorrow. Must leave the house by 06:55. Get up,
 * take the bus, transfer to the metro, walk, and reach Leuvehaven.") and line lists
 * ("06:02 bus 32 to Beurs", "metro D 07:15", "shower 10 min", "buffer 8 min").
 */
import { isRide, type Leg, type Mode, type PrepTask, type Trip } from './types';

/* ---------- small helpers ---------- */

export const pad2 = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
let seq = 0;
export const uid = (p: string) => `${p}${Date.now().toString(36).slice(-4)}${(seq++).toString(36)}`;

const TIME_G = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g;
const firstTime = (s: string): string | null => {
  const m = new RegExp(TIME_G.source).exec(s);
  return m ? `${pad2(+m[1])}:${m[2]}` : null;
};
export const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export const fromMin = (m: number) => { const x = ((Math.round(m) % 1440) + 1440) % 1440; return `${pad2(Math.floor(x / 60))}:${pad2(x % 60)}`; };

/** "12 min", "1h20", "1.5 h", "90 minutes", "25′" → minutes. Clock times must be stripped first. */
export function durationIn(s: string): number | null {
  const hm = s.match(/\b(\d{1,2})\s*h(?:r|rs|ours?)?\s*(\d{1,2})\s*(?:m|min|mins|minutes?)?\b/i);
  if (hm) return +hm[1] * 60 + +hm[2];
  const h = s.match(/\b(\d+(?:[.,]\d+)?)\s*(?:h|hr|hrs|hours?|u|uur)\b/i);
  if (h) return Math.round(parseFloat(h[1].replace(',', '.')) * 60);
  const m = s.match(/\b(\d{1,3})\s*(?:m|min|mins|minutes?|minuten|′|')(?![a-z])/i);
  return m ? +m[1] : null;
}

/* ---------- vocab ---------- */

const MODE_WORDS: [RegExp, Mode][] = [
  [/\b(walk(?:ing)?|stroll|on foot|lopen)\b/i, 'walk'],
  [/\b(flix\s?bus|coach|blablabus|long[- ]distance bus)\b/i, 'coach'],
  [/\b(bus(?:ses)?)\b/i, 'bus'],
  [/\b(tram)\b/i, 'tram'],
  [/\b(metro|subway|underground|u-?bahn)\b/i, 'metro'],
  [/\b(train|intercity|ic|ice|sprinter|thalys|eurostar|rail|ns)\b/i, 'train'],
  [/\b(ferry|waterbus|water ?taxi|boat)\b/i, 'ferry'],
  [/\b(bike|cycle|cycling|ov-?fiets|fiets)\b/i, 'bike'],
  [/\b(drive|driving|car|taxi|uber|lift)\b/i, 'car'],
  [/\b(public transport|transit|\bov\b)\b/i, 'transit'],
];
const MODE_DEFAULT_MIN: Record<Mode, number> = { walk: 5, bus: 12, tram: 12, metro: 10, train: 45, coach: 150, ferry: 15, transit: 30, bike: 15, car: 15, transfer: 4 };
const STOP_NAME: Partial<Record<Mode, string>> = { bus: 'Bus stop', tram: 'Tram stop', metro: 'Metro station', train: 'Station', coach: 'Coach stop', ferry: 'Pier', transit: 'Stop' };
const DUR_ONLY = /^\(?\s*(?:takes?|about|approx\.?|around|ca\.?|roughly|duration:?)?\s*(?:\d{1,2}\s*h(?:r|rs|ours?)?\s*\d{0,2}\s*(?:m|min|mins|minutes?)?|\d+(?:[.,]\d+)?\s*(?:h|hr|hrs|hours?|u|uur|m|min|mins|minutes?|minuten))\s*\)?$/i;
export const GENERIC_PLACE = /^(home|bus stop|tram stop|metro station|metro exit|station|stop|coach stop|pier|exit|waypoint)$/i;

const PREP_WORDS: [RegExp, string, number][] = [
  [/\bshower/i, 'Shower', 10],
  [/\b(breakfast|eat|food|ontbijt)\b/i, 'Breakfast', 15],
  [/\b(coffee|tea|espresso)\b/i, 'Coffee', 5],
  [/\b(dress|dressed|clothes)\b/i, 'Get dressed', 5],
  [/\b(pack|bag|luggage|suitcase)\b/i, 'Pack bag', 10],
  [/\b(get ready|getting ready|prepare|prep|routine|freshen)\b/i, 'Get ready', 20],
  [/\b(brush|teeth|bathroom|toilet|wash)\b/i, 'Bathroom', 5],
  [/\b(stretch|mobility|yoga)\b/i, 'Mobility', 10],
  [/\b(make (?:the )?bed|tidy|reset)\b/i, 'Reset room', 5],
  [/\b(check|lock|keys|wallet|passport|ticket)\b/i, 'Final check', 3],
];
const WAKE = /\b(get(?:ting)? up|wake(?: up)?|waking|alarm|rise|out of bed|opstaan)\b/i;
const LEAVE = /\b(leave|leaving|out (?:of )?the (?:door|house)|out the door|departs? (?:from )?(?:the )?(?:house|home)|head(?:ing)? out|set off|go out|vertrek)\b/i;
const ARRIVE_T = /\b(?:arrive|arriving|be at|be in|need to be|check[- ]?in|appointment|meeting|starts?)\b[^.\n,;]*?\b(?:by|at|before|@|om)\s*([01]?\d|2[0-3])[:.]([0-5]\d)\b/i;
const REACH_T = /\b(?:reach|get to)\b[^.\n,;]*?\b(?:by|before)\s*([01]?\d|2[0-3])[:.]([0-5]\d)\b/i;
const BUFFER = [
  /\b(\d{1,3})\s*(?:m|min|mins|minutes?)\s*(?:of\s+)?(?:buffer|margin|spare|slack|extra|marge)\b/i,
  /\b(?:buffer|margin|slack|marge)\b\D{0,16}?(\d{1,3})\s*(?:m|min|mins|minutes?)?\b/i,
];
const DEST = [
  /\b(?:going|go|heading|head|travel(?:l)?ing|travel|off|trip|journey|commute|headed|flying|on my way|gaan|naar)\s+(?:back\s+)?(?:to|naar)\s+(.+?)(?=\s+(?:tomorrow|today|tonight|morgen|on|at|by|this|next|for|from|via|and|then|in the)\b|[.,;!?\n]|$)/i,
  /\bdestination\s*[:=–-]\s*(.+?)(?=[.,;\n]|$)/i,
  /^\s*(?:trip|route|schedule)?\s*to\s+([A-Z][^.,;\n]*?)(?=\s+(?:tomorrow|today|on|at|by)\b|[.,;\n]|$)/,
];
const PLACE = `([A-Z0-9][\\w'’.&-]*(?:\\s+(?:[A-Z0-9][\\w'’.&-]*|(?:van|de|der|den|aan|am|op|la|le|du|del|di)\\b(?=\\s+[A-Z])))*)`;
const TO_PLACE = new RegExp(`\\b(?:to|towards|naar)\\s+(?:the\\s+)?${PLACE}`);
const FROM_PLACE = new RegExp(`\\bfrom\\s+(?:the\\s+)?${PLACE}`);
const REACH_PLACE = new RegExp(`\\b(?:reach|reaching|arrive (?:at|in)|arriving (?:at|in)|get to|end (?:up )?(?:at|in)|until)\\s+(?:the\\s+)?${PLACE}`);
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEKDAYS_NL = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function cleanPlace(p: string): string {
  return p.replace(/\s+(?:by|at|before|around|tomorrow|today|then|and|via)\b.*$/i, '').replace(/[\s.,;:!?]+$/, '').trim().slice(0, 48);
}

/* ---------- date ---------- */

export function parseDate(text: string, now: Date): string | null {
  const t = text.toLowerCase();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const plus = (n: number) => { const d = new Date(base); d.setDate(d.getDate() + n); return isoDay(d); };
  const iso = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  if (/\bday after tomorrow|overmorgen\b/.test(t)) return plus(2);
  if (/\b(tomorrow|tmrw|tmr|morgen)\b/.test(t)) return plus(1);
  if (/\b(today|tonight|this morning|vandaag)\b/.test(t)) return plus(0);
  for (const names of [WEEKDAYS, WEEKDAYS_NL]) {
    const i = names.findIndex((w) => new RegExp(`\\b(?:next\\s+)?${w}\\b`).test(t));
    if (i >= 0) { const diff = (i - base.getDay() + 7) % 7; return plus(/\bnext\s+/.test(t) && diff === 0 ? 7 : diff); }
  }
  const dm = t.match(/\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/) ?? null;
  const md = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/);
  const num = t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  let d: Date | null = null;
  if (dm) d = new Date(base.getFullYear(), MONTHS.indexOf(dm[2]), +dm[1]);
  else if (md) d = new Date(base.getFullYear(), MONTHS.indexOf(md[1]), +md[2]);
  else if (num && +num[2] <= 12) d = new Date(num[3] ? +(num[3].length === 2 ? `20${num[3]}` : num[3]) : base.getFullYear(), +num[2] - 1, +num[1]); // EU day/month
  if (d) { if (d < base && !num?.[3]) d.setFullYear(d.getFullYear() + 1); return isoDay(d); }
  return null;
}

/* ---------- main ---------- */

export interface ParseResult { trip: Trip; found: string[] }

export function parseTrip(input: string, opts: { now?: Date; buffer?: number; origin?: string } = {}): ParseResult {
  const now = opts.now ?? new Date();
  const text = input.replace(/\r/g, '').replace(/\s*(?:→|->|=>|»)\s*/g, ', ')
    .replace(/\b([01]?\d|2[0-3])\.([0-5]\d)\b/g, "$1:$2") // 06.55 → 06:55, so "." can split sentences
    .trim();
  const found: string[] = [];

  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9])|\n+/).map((s) => s.trim()).filter(Boolean);

  // --- deadline, arrival, buffer, destination: scanned sentence by sentence ---
  let leaveBy: string | null = null;
  let arriveBy: string | null = null;
  let buffer: number | null = null;
  let destination = '';
  for (const s of sentences) {
    if (!leaveBy && LEAVE.test(s)) {
      // The first time in the same clause as the leave word ("leave the house by 06:55", "06:55 out the door").
      for (const clause of s.split(/[,;]/)) if (LEAVE.test(clause)) { const t = firstTime(clause); if (t) { leaveBy = t; break; } }
    }
    if (!arriveBy) { const m = s.match(ARRIVE_T) ?? s.match(REACH_T); if (m) arriveBy = `${pad2(+m[1])}:${m[2]}`; }
    if (buffer === null) for (const re of BUFFER) { const m = s.match(re); if (m) { buffer = +m[1]; break; } }
    if (!destination) for (const re of DEST) {
      const m = s.match(re);
      const cand = m ? cleanPlace(m[1].replace(/^the\s+/i, '')) : '';
      if (/^[A-Z0-9]/.test(cand)) { destination = cand; break; } // proper nouns only: "head to the bus" is not a destination
    }
  }
  if (leaveBy) found.push(`leave ${leaveBy}`);
  if (arriveBy) found.push(`arrive by ${arriveBy}`);
  if (buffer !== null) found.push(`buffer ${buffer}m`);

  // --- steps: fragments split on punctuation and sequence words ---
  const prep: PrepTask[] = [];
  const legs: Leg[] = [];
  const notes: string[] = [];
  let reach = '';
  const explicit = new Set<string>(); // prep ids whose duration the user stated
  const frags = text
    .split(/[.;\n]+|,|\s+(?:and then|then|after that|afterwards|followed by|&)\s+|\s+and\s+(?=(?:then\s+)?(?:take|catch|grab|ride|walk|transfer|change|switch|reach|get|arrive|hop|board|shower|eat|have|pack|dress|brush|make|drink|wake|cycle|bike|drive)\b)/i)
    .map((f) => f.replace(/^\s*(?:and|then|and then|first|finally|next|after|-|\*|•|\d+[.)])\s+/i, '').trim())
    .filter(Boolean)
    // "…from Leuvehaven, 3h10" / "shower, 10 min": a fragment that is only a duration belongs to the step before it.
    .reduce<string[]>((acc, f) => { if (acc.length && DUR_ONLY.test(f)) acc[acc.length - 1] += ` (${f.replace(/[()]/g, '').trim()})`; else acc.push(f); return acc; }, []);

  for (const raw of frags) {
    const time = firstTime(raw);
    const noTime = raw.replace(TIME_G, ' ');
    const dur = durationIn(noTime);
    // Place names are read with durations removed, so "tram 4 to Eendrachtsplein 12 min" ends at the name.
    const noDur = noTime
      .replace(/\(?\b\d{1,2}\s*h(?:r|rs|ours?)?\s*\d{1,2}(?:\s*(?:m|min|mins|minutes?))?\b\)?/gi, ' ') // "3h 10", "1h20m"
      .replace(/\(?\b\d+(?:[.,]\d+)?\s*(?:h|hr|hrs|hours?|m|min|mins|minutes?)\b\)?/gi, ' ');
    const isLeave = LEAVE.test(raw);
    const isBuffer = BUFFER.some((re) => re.test(raw));
    const isDest = DEST.some((re) => re.test(raw));
    const isArrive = ARRIVE_T.test(raw) || REACH_T.test(raw) && !REACH_PLACE.test(raw);
    if (isLeave || isBuffer) continue;

    // Wake / prep, unless the fragment is clearly about riding something.
    const modeHit = MODE_WORDS.find(([re]) => re.test(noTime));
    const transferHit = /\b(transfer|change|switch|connect|overstappen)\b/i.test(raw);
    if (WAKE.test(raw) && !modeHit) {
      prep.push({ id: uid('p'), kind: 'wake', label: 'Wake up', min: dur ?? 5, ...(time ? { at: time } : {}) });
      if (dur !== null) explicit.add(prep[prep.length - 1].id);
      continue;
    }
    const prepHit = !modeHit && !transferHit && PREP_WORDS.find(([re]) => re.test(raw));
    if (prepHit) {
      const label = raw.length <= 28 ? cap(raw.replace(TIME_G, '').replace(/\(?\b\d+\s*(?:m|min|mins|minutes?)\b\)?/i, '').replace(/^\s*(?:i\s+)?(?:will\s+|need to\s+|have to\s+)?/i, '').trim()) : prepHit[1];
      prep.push({ id: uid('p'), kind: 'prep', label: label || prepHit[1], min: dur ?? prepHit[2], ...(time ? { at: time } : {}) });
      if (dur !== null) explicit.add(prep[prep.length - 1].id);
      continue;
    }

    // Transfers emit a transfer leg, then the mode they transfer to.
    if (transferHit) {
      legs.push({ id: uid('l'), mode: 'transfer', label: '', min: modeHit ? MODE_DEFAULT_MIN.transfer : dur ?? MODE_DEFAULT_MIN.transfer, from: '', to: '' });
      if (!modeHit) continue;
    }
    if (modeHit) {
      const mode = modeHit[1];
      const leg: Leg = { id: uid('l'), mode, label: '', min: (transferHit ? null : dur) ?? MODE_DEFAULT_MIN[mode], from: '', to: '' };
      if (transferHit && dur) leg.min = dur;
      if (isRide(mode)) {
        const line = lineAfter(raw, noTime.match(modeHit[0])?.[1] ?? mode);
        if (line) leg.line = line;
        if (time) leg.at = time;
      }
      const to = noDur.match(TO_PLACE) ?? noDur.match(REACH_PLACE);
      const from = noDur.match(FROM_PLACE);
      if (to && !GENERIC_PLACE.test(to[1])) leg.to = cleanPlace(to[1]);
      if (from) leg.from = cleanPlace(from[1]);
      legs.push(leg);
      if (REACH_PLACE.test(raw) && leg.to) reach = leg.to;
      continue;
    }
    const r = noDur.match(REACH_PLACE);
    if (r) {
      reach = cleanPlace(r[1]);
      const last = [...legs].reverse().find((l) => l.mode !== 'transfer');
      if (last && !last.to) last.to = reach;
      else if (last && last.to !== reach) legs.push({ id: uid('l'), mode: 'walk', label: '', min: dur ?? 5, from: '', to: reach, auto: true });
      continue;
    }
    if (isDest || isArrive) continue;
    // Anything that carried no structure but reads like words is kept as a note.
    if (raw.split(/\s+/).length >= 2 && !/^(here (?:are|is)|see below|notes?\b)/i.test(raw)) notes.push(raw.replace(/\s+/g, ' '));
  }

  // --- fill-ins ---
  if (!prep.length) {
    prep.push({ id: uid('p'), kind: 'wake', label: 'Wake up', min: 5, auto: true }, { id: uid('p'), kind: 'prep', label: 'Get ready', min: 25, auto: true });
  } else if (!prep.some((p) => p.kind === 'wake')) {
    prep.unshift({ id: uid('p'), kind: 'wake', label: 'Wake up', min: 5, auto: true });
  } else if (prep.every((p) => p.kind === 'wake') && !prep.some((p) => p.at)) {
    // "Get up, take the bus…": a bare wake-up still needs time to get out of the door.
    prep.push({ id: uid('p'), kind: 'prep', label: 'Get ready', min: 25, auto: true });
  }
  // Durations from consecutive clock times ("06:00 wake", "06:05 shower"); stated durations win.
  inferFromClock(prep, leaveBy, explicit);
  inferLegsFromClock(legs);

  const lastLeg = legs[legs.length - 1];
  if (!destination) destination = reach || (lastLeg?.to && !GENERIC_PLACE.test(lastLeg.to) ? lastLeg.to : '') || '';
  // The legs end where the last one says (a coach after "reach Leuvehaven" moves the end to Cologne),
  // else at the place you said you reach, else at the destination.
  reach = (lastLeg?.to && !GENERIC_PLACE.test(lastLeg.to) ? lastLeg.to : '') || reach || destination;
  if (!legs.length && destination) legs.push({ id: uid('l'), mode: 'transit', label: '', min: MODE_DEFAULT_MIN.transit, from: '', to: destination, auto: true });
  const firstRide = legs.findIndex((l) => l.mode !== 'transfer');
  if (firstRide >= 0 && isRide(legs[firstRide].mode) && legs[firstRide].mode !== 'transit') {
    legs.splice(firstRide, 0, { id: uid('l'), mode: 'walk', label: '', min: 5, from: '', to: '', auto: true });
  }
  resolvePlaces(legs, opts.origin ?? 'Home', reach);

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const passed = !!leaveBy && toMin(leaveBy) <= nowMin;
  let date = parseDate(text, now) ?? (passed ? isoDay(new Date(now.getTime() + 86400000)) : isoDay(now));
  // "on friday" said on a Friday evening, after the leave time: next week's Friday.
  if (date === isoDay(now) && passed && new RegExp(`\\b(${[...WEEKDAYS, ...WEEKDAYS_NL].join('|')})\\b`, 'i').test(text)) {
    date = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
  }
  if (destination) found.unshift(`to ${destination}`);
  found.push(`${prep.length} prep · ${legs.length} legs`);

  const trip: Trip = {
    id: '',
    title: '',
    date,
    origin: opts.origin ?? 'Home',
    destination: destination || reach || 'Destination',
    reach: reach || destination || 'Destination',
    leaveBy,
    arriveBy,
    buffer: buffer ?? opts.buffer ?? 5,
    prep,
    legs,
    notes,
    prompt: input.trim(),
    created: new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16),
  };
  trip.title = tripTitle(trip);
  return { trip, found };
}

export const tripTitle = (t: Pick<Trip, 'destination' | 'date'>) => `${t.destination} · ${t.date}`;

/** "bus 32", "metro D", "tram line 4", "bus nr. 174" → the line token right after the mode word. */
function lineAfter(raw: string, modeWord: string): string | undefined {
  const i = raw.toLowerCase().indexOf(modeWord.toLowerCase());
  if (i < 0) return undefined;
  const after = raw.slice(i + modeWord.length).trim().split(/\s+/);
  let k = 0;
  while (k < after.length && /^(line|lijn|nr\.?|no\.?|number|#)$/i.test(after[k])) k++;
  const tok = (after[k] ?? '').replace(/[,.;:)]+$/, '').replace(/^#/, '');
  if (/^([A-Z]{1,2}\d{0,3}|\d{1,4}[A-Za-z]?)$/.test(tok) && !/^(I|A)$/.test(tok) && !/^[0-2]?\d[:.h][0-5]\d$/.test(tok)) return tok;
  return undefined;
}

function inferFromClock(prep: PrepTask[], leaveBy: string | null, explicit: Set<string>) {
  for (let i = 0; i < prep.length; i++) {
    const p = prep[i];
    if (!p.at || explicit.has(p.id)) continue;
    const nextAt = prep.slice(i + 1).find((x) => x.at)?.at ?? (i === prep.length - 1 ? leaveBy : null);
    const nextIsAdjacent = prep[i + 1]?.at || (i === prep.length - 1 && leaveBy);
    if (nextAt && nextIsAdjacent) {
      const gap = toMin(nextAt) - toMin(p.at);
      if (gap > 0 && gap < 240) p.min = gap;
    }
  }
}

function inferLegsFromClock(legs: Leg[]) {
  // A ride with a fixed time, followed (past any transfer/walk) by another fixed ride:
  // the first ride lasts until the second leaves, minus what happens in between.
  for (let i = 0; i < legs.length; i++) {
    const a = legs[i];
    if (!a.at || !isRide(a.mode) || a.min !== MODE_DEFAULT_MIN[a.mode]) continue;
    const j = legs.findIndex((x, k) => k > i && !!x.at);
    if (j < 0) continue;
    const between = legs.slice(i + 1, j).reduce((s, x) => s + x.min, 0);
    const gap = toMin(legs[j].at!) - toMin(a.at) - between;
    if (gap > 0 && gap < 600) a.min = gap;
  }
}

/** Give every leg a from/to: explicit names win, otherwise the stop type of what comes next. */
export function resolvePlaces(legs: Leg[], origin: string, reach: string) {
  let prev = origin;
  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    if (!l.from) l.from = prev;
    if (l.mode === 'transfer') { if (!l.to) l.to = l.from; prev = l.to; continue; }
    if (!l.to) {
      const next = legs.slice(i + 1).find((x) => x.mode !== 'transfer');
      if (!next) l.to = reach || 'Destination';
      else if (isRide(next.mode)) l.to = STOP_NAME[next.mode] ?? 'Stop';
      else l.to = isRide(l.mode) ? `${cap(l.mode)} exit` : 'Waypoint';
    }
    prev = l.to;
  }
}

export const MODE_LABEL: Record<Mode, string> = { walk: 'WALK', bus: 'BUS', tram: 'TRAM', metro: 'METRO', train: 'TRAIN', coach: 'COACH', ferry: 'FERRY', transit: 'TRANSIT', bike: 'BIKE', car: 'CAR', transfer: 'XFER' };

export function legLabel(l: Leg, legs?: Leg[]): string {
  if (l.label) return l.label;
  if (l.mode === 'walk') return `Walk to ${l.to}`;
  if (l.mode === 'transfer') {
    const i = legs?.indexOf(l) ?? -1;
    const next = i >= 0 ? legs!.slice(i + 1).find((x) => x.mode !== 'transfer') : undefined;
    return next ? `Transfer to ${next.mode === 'walk' ? 'foot' : next.mode}${next.line ? ` ${next.line}` : ''}` : 'Transfer';
  }
  if (l.mode === 'bike') return `Cycle to ${l.to}`;
  if (l.mode === 'car') return `Drive to ${l.to}`;
  return `${cap(l.mode)}${l.line ? ` ${l.line}` : ''} to ${l.to}`;
}
