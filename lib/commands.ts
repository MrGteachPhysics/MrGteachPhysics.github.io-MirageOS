import { DOMAINS, NODE_TYPES, VIEWS, type FilterDomain, type NodeType, type ViewName } from './types';

export type Command =
  | { kind: 'view'; view: ViewName }
  | { kind: 'focus'; domain: FilterDomain | 'all' }
  | { kind: 'type'; type: NodeType | 'all' }
  | { kind: 'open'; target: string }
  | { kind: 'find'; text: string }
  | { kind: 'new'; domain: FilterDomain | 'core'; title: string }
  | { kind: 'link'; from: string; to: string }
  | { kind: 'run'; routine: string }
  | { kind: 'source'; source: 'disk' | 'folder' | 'sample' }
  | { kind: 'toggle'; what: 'labels' | 'motion' | 'dock' }
  | { kind: 'fit' }
  | { kind: 'clear' }
  | { kind: 'help' }
  | { kind: 'mission'; sub: 'trip' | 'ret' | 'open' | 'ask'; text: string }
  | { kind: 'error'; message: string };

export const COMMANDS: { usage: string; about: string }[] = [
  { usage: 'view <rings|circle|areas|links|timeline|orbit>', about: 'switch view · keys 1–6' },
  { usage: 'focus <domain|all>', about: 'show one domain (repeat to add)' },
  { usage: 'type <map-root|note|skill|routine|project|log|all>', about: 'filter node type' },
  { usage: 'open <id|path|routines|files>', about: 'select a node or open a panel' },
  { usage: 'find <text>', about: 'highlight matches · or just type' },
  { usage: 'new <domain> <title>', about: 'create a note file on disk' },
  { usage: 'link <from-id> <to-id>', about: 'add a frontmatter link' },
  { usage: 'run map-check', about: 'run the built-in nightly check now' },
  { usage: 'source <disk|folder|sample>', about: 'switch where files come from' },
  { usage: 'ask <anything>', about: 'text the MISSION dispatcher (AI): plans, changes, next departures' },
  { usage: 'trip <brief>', about: 'plan a departure from plain text · also route / schedule' },
  { usage: 'ret [stop name]', about: 'live RET departures · a name finds and saves that stop' },
  { usage: 'mission', about: 'open MISSION // TRANSIT · key 7' },
  { usage: 'labels · motion · dock · fit · clear · help', about: 'toggles and resets' },
];

const VIEW_ALIASES: Record<string, ViewName> = { '3d': 'orbit', 'orbit': 'orbit', '3d-orbit': 'orbit', ring: 'rings', graph: 'links', time: 'timeline', area: 'areas' };
const DOMAIN_ALIASES: Record<string, FilterDomain> = { physics: 'physics-math', math: 'physics-math', eng: 'engineering', ops: 'systems', train: 'training', art: 'creative', know: 'knowledge' };

export const COMMAND_WORDS = ['view', 'focus', 'type', 'open', 'find', 'new', 'link', 'run', 'source', 'labels', 'motion', 'dock', 'fit', 'clear', 'help', 'trip', 'route', 'schedule', 'ret', 'ask', 'jarvis', 'ai', 'mission', 'transit', 'dispatch', ...VIEWS];

/** A leading "/" is how the bar is opened, not part of the command: "/trip …" means "trip …". */
export const stripSlash = (text: string) => text.trim().replace(/^\/+\s*/, '');

export function isCommand(text: string) {
  const w = stripSlash(text).split(/\s+/)[0]?.toLowerCase();
  return !!w && COMMAND_WORDS.includes(w);
}

export function parseCommand(input: string): Command | null {
  const text = stripSlash(input);
  if (!text) return null;
  const [head, ...rest] = text.split(/\s+/);
  const cmd = head.toLowerCase();
  const arg = rest.join(' ');
  const a0 = (rest[0] ?? '').toLowerCase();
  if ((VIEWS as readonly string[]).includes(cmd)) return { kind: 'view', view: cmd as ViewName };
  switch (cmd) {
    case 'view': {
      if (['mission', 'transit', 'dispatch'].includes(a0)) return { kind: 'mission', sub: 'open', text: '' };
      const v = (VIEWS as readonly string[]).includes(a0) ? (a0 as ViewName) : VIEW_ALIASES[a0];
      return v ? { kind: 'view', view: v } : { kind: 'error', message: `unknown view "${a0}". Try: ${VIEWS.join(' ')}` };
    }
    case 'focus': {
      if (a0 === 'all' || !a0) return { kind: 'focus', domain: 'all' };
      const d = (DOMAINS as readonly string[]).includes(a0) ? (a0 as FilterDomain) : DOMAIN_ALIASES[a0];
      return d ? { kind: 'focus', domain: d } : { kind: 'error', message: `unknown domain "${a0}". Try: ${DOMAINS.join(' ')}` };
    }
    case 'type': {
      if (a0 === 'all' || !a0) return { kind: 'type', type: 'all' };
      const t = a0.replace(/s$/, '');
      return (NODE_TYPES as readonly string[]).includes(t) ? { kind: 'type', type: t as NodeType } : { kind: 'error', message: `unknown type "${a0}"` };
    }
    case 'open':
      return arg ? { kind: 'open', target: arg } : { kind: 'error', message: 'open what? an id, a path, "routines" or "files"' };
    case 'find':
      return { kind: 'find', text: arg };
    case 'new': {
      const d = a0 === 'core' ? 'core' : (DOMAINS as readonly string[]).includes(a0) ? (a0 as FilterDomain) : DOMAIN_ALIASES[a0];
      const title = rest.slice(1).join(' ').trim();
      if (!d) return { kind: 'error', message: `usage: new <domain> <title> · domains: ${DOMAINS.join(' ')}` };
      if (!title) return { kind: 'error', message: 'usage: new <domain> <title>' };
      return { kind: 'new', domain: d, title };
    }
    case 'link':
      return rest.length === 2 ? { kind: 'link', from: rest[0], to: rest[1] } : { kind: 'error', message: 'usage: link <from-id> <to-id>' };
    case 'run':
      return { kind: 'run', routine: a0 || 'map-check' };
    case 'source':
      return ['disk', 'folder', 'sample'].includes(a0) ? { kind: 'source', source: a0 as 'disk' } : { kind: 'error', message: 'usage: source <disk|folder|sample>' };
    case 'labels': case 'motion': case 'dock':
      return { kind: 'toggle', what: cmd };
    case 'fit': return { kind: 'fit' };
    case 'clear': return { kind: 'clear' };
    case 'help': case '?': return { kind: 'help' };
    case 'trip': case 'route': case 'schedule':
      return arg.trim() ? { kind: 'mission', sub: 'trip', text: arg.trim() } : { kind: 'mission', sub: 'open', text: '' };
    case 'ret': return { kind: 'mission', sub: 'ret', text: arg.trim() };
    case 'ask': case 'jarvis': case 'ai':
      return arg.trim() ? { kind: 'mission', sub: 'ask', text: arg.trim() } : { kind: 'mission', sub: 'open', text: '' };
    case 'mission': case 'transit': case 'dispatch': return { kind: 'mission', sub: 'open', text: '' };
  }
  return null;
}
