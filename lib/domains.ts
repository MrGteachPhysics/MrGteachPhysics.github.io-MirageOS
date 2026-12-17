import type { Domain, NodeType } from './types';

export const DOMAIN_META: Record<Domain, { label: string; short: string; color: string }> = {
  core: { label: 'Core', short: 'core', color: '#e8f1f5' },
  knowledge: { label: 'Knowledge & Research', short: 'knowledge', color: '#4fd2ee' },
  'physics-math': { label: 'Physics & Applied Math', short: 'physics-math', color: '#f4b740' },
  engineering: { label: 'Engineering & Labs', short: 'engineering', color: '#3fe0a0' },
  systems: { label: 'Systems & Operations', short: 'systems', color: '#9fb6cc' },
  training: { label: 'Training & Conditioning', short: 'training', color: '#ff7150' },
  creative: { label: 'Creative & Archive', short: 'creative', color: '#ff8fbd' },
};

export const DOMAIN_ORDER: Domain[] = ['core', 'knowledge', 'physics-math', 'engineering', 'systems', 'training', 'creative'];

export const TYPE_ORDER: NodeType[] = ['map-root', 'project', 'skill', 'note', 'log', 'routine'];

/** Folder names (lowercased) that map onto a domain when a note has no `domain:` frontmatter. */
export const FOLDER_ALIASES: Record<string, Domain> = {
  knowledge: 'knowledge', research: 'knowledge', study: 'knowledge', languages: 'knowledge', school: 'knowledge',
  'physics-math': 'physics-math', physics: 'physics-math', math: 'physics-math', maths: 'physics-math', mathematics: 'physics-math',
  engineering: 'engineering', labs: 'engineering', hardware: 'engineering', code: 'engineering', projects: 'engineering',
  systems: 'systems', ops: 'systems', operations: 'systems', routines: 'systems', pulse: 'systems',
  training: 'training', fitness: 'training', bjj: 'training', sport: 'training',
  creative: 'creative', archive: 'creative', art: 'creative', reading: 'creative', media: 'creative',
};

export function domainColor(d: Domain): string {
  return DOMAIN_META[d]?.color ?? DOMAIN_META.core.color;
}

export function hexToRgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
