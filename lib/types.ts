export const DOMAINS = ['knowledge', 'physics-math', 'engineering', 'systems', 'training', 'creative'] as const;
export type FilterDomain = (typeof DOMAINS)[number];
export type Domain = FilterDomain | 'core';

export const NODE_TYPES = ['map-root', 'note', 'skill', 'routine', 'project', 'log'] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export const VIEWS = ['rings', 'circle', 'areas', 'links', 'timeline', 'orbit'] as const;
export type ViewName = (typeof VIEWS)[number];

export interface RawFile {
  path: string; // POSIX, relative to workspace root
  content: string;
  mtime: number; // ms
}

export interface GNode {
  id: string;
  title: string;
  type: NodeType;
  domain: Domain;
  path: string | null; // null for routine nodes (they live in routines.yaml) and ghost nodes
  summary: string;
  updated: string; // YYYY-MM-DD
  updatedMs: number;
  tags: string[];
  status?: string;
  body: string;
  hasFrontmatter: boolean;
  missing?: boolean; // ghost node: referenced but no file
  routineId?: string;
}

export type EdgeKind = 'frontmatter' | 'wikilink' | 'mdlink' | 'routine-read' | 'routine-write' | 'broken';

export interface GEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
}

export interface Routine {
  id: string;
  title: string;
  schedule: string;
  action: 'map-check' | 'agent' | string;
  reads: string[];
  writes: string[];
  prompt: string;
}

export interface QueueItem {
  id: string;
  routine: string;
  created: string;
  kind: string;
  target: string;
  proposal: string;
  status: 'open' | 'done' | 'dismissed' | string;
  resolved?: string;
}

export interface Run {
  routine: string;
  at: string;
  status: 'ok' | 'flagged' | 'skipped' | 'failed' | string;
  note?: string;
}

export interface Workspace {
  files: RawFile[];
  nodes: GNode[];
  edges: GEdge[];
  byId: Map<string, GNode>;
  byPath: Map<string, GNode>;
  routines: Routine[];
  queue: QueueItem[];
  runs: Run[];
  problems: string[]; // parse errors, shown in the Pulse panel
}
