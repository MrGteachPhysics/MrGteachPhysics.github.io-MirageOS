/* MISSION // TRANSIT: shared types. Pure data, used on client and server. */

export const MODES = ['walk', 'bus', 'tram', 'metro', 'train', 'coach', 'ferry', 'transit', 'bike', 'car', 'transfer'] as const;
export type Mode = (typeof MODES)[number];
/** Modes that ride a scheduled vehicle (they can carry a line, a fixed departure and a live RET stop). */
export const RIDE_MODES: readonly Mode[] = ['bus', 'tram', 'metro', 'train', 'coach', 'ferry', 'transit'];
export const isRide = (m: Mode) => RIDE_MODES.includes(m);

/** A block before leaving the house. Scheduled backward from the leave time. */
export interface PrepTask {
  id: string;
  kind: 'wake' | 'prep';
  label: string;
  min: number;
  /** HH:MM the user said this happens ("wake at 05:45"); checked, not forced. */
  at?: string;
  auto?: boolean; // filled in by the parser, not said by the user
}

/** A travel leg after leaving. Scheduled forward from the leave time. */
export interface Leg {
  id: string;
  mode: Mode;
  /** Empty means "derive from mode, line and destination". */
  label: string;
  min: number;
  from: string;
  to: string;
  line?: string;
  /** Fixed departure HH:MM ("bus at 07:02"): the schedule waits for it. */
  at?: string;
  /** Saved RET stop id whose live departures pair with this leg. */
  stop?: string;
  auto?: boolean;
  /** 'ov': taken from a real timetable (Transitous / OpenOV GTFS), not guessed. */
  src?: 'ov';
  headsign?: string; // where the vehicle is heading ("Pijnacker Zuid")
  agency?: string; // operator ("RET", "NS")
  track?: string; // platform / track at the boarding stop
}

export interface Trip {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD, local
  origin: string; // "Home" resolves to the profile's home address for routing
  destination: string; // final destination ("Cologne")
  reach: string; // last place the legs reach ("Leuvehaven"); may equal destination
  leaveBy: string | null; // HH:MM hard deadline out the door
  arriveBy: string | null; // HH:MM
  buffer: number; // minutes of margin between the last prep block and leaving
  prep: PrepTask[];
  legs: Leg[];
  notes: string[];
  prompt: string; // what was pasted, kept so the plan can be re-parsed
  created: string;
}

/* ---------- saved stops & profile (systems/transit/transit.yaml) ---------- */

export interface SavedStop {
  id: string;
  name: string;
  /** OVAPI stop-area code, or comma-separated timing point codes. Empty until linked. */
  code: string;
  kind: 'stoparea' | 'tpc';
  walk: number; // minutes from home (or from where you'll be) to this stop
  lines: string[]; // optional filter, e.g. ["32", "D"]
  lat?: number;
  lng?: number;
}

/** A geocoded place (OSM Nominatim), cached in transit.yaml so each name is searched once. */
export interface GeoPlace { name: string; lat: number; lng: number; label?: string }

export interface TransitProfile {
  home: string;
  buffer: number;
  stops: SavedStop[];
  /** placeKey(name) → coordinates. The home address is cached here under its own text. */
  places: Record<string, GeoPlace>;
}

/* ---------- live departures (OVAPI) ---------- */

export interface Departure {
  key: string;
  line: string;
  mode: string; // BUS | TRAM | METRO | BOAT | TRAIN
  destination: string;
  planned: number; // epoch ms
  expected: number; // epoch ms
  delay: number; // whole minutes, expected − planned
  status: string; // PLANNED | DRIVING | ARRIVED | CANCEL | UNKNOWN
  operator: string; // DataOwnerCode, e.g. RET
  stopName: string;
}

export interface StopBoard {
  fetched: number;
  departures: Departure[];
  messages: string[];
  name?: string;
  error?: string;
  via?: string; // which path answered: proxy | server | direct
}

export interface StopHit {
  code: string;
  name: string;
  town: string;
  lat: number;
  lng: number;
}

/* ---------- map ---------- */

export interface LatLng { lat: number; lng: number }
