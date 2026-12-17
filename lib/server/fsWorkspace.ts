import 'server-only';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { RawFile } from '../types';

export const ALLOWED_EXT = new Set(['.md', '.yaml', '.yml', '.json']);
const SKIP_DIRS = new Set(['node_modules', '.git', '.obsidian', '.trash', '.next', '.impeccable']);
const MAX_FILES = 5000;
const MAX_BYTES = 1024 * 1024;

export function workspaceRoot(): string {
  const env = process.env.WORKSPACE_DIR;
  const raw = env && env.trim() ? env.trim() : path.join(process.cwd(), 'workspace');
  return path.resolve(raw.replace(/^~(?=$|\/)/, process.env.HOME ?? '~'));
}

export const isReadonly = () => process.env.WORKSPACE_READONLY === '1';

export async function readWorkspace(root = workspaceRoot()): Promise<RawFile[]> {
  const out: RawFile[] = [];
  async function walk(dir: string) {
    if (out.length >= MAX_FILES) return;
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) await walk(abs);
      else if (e.isFile() && ALLOWED_EXT.has(path.extname(e.name).toLowerCase())) {
        const st = await fs.stat(abs);
        if (st.size > MAX_BYTES) continue;
        out.push({ path: path.relative(root, abs).split(path.sep).join('/'), content: await fs.readFile(abs, 'utf8'), mtime: st.mtimeMs });
        if (out.length >= MAX_FILES) return;
      }
    }
  }
  await walk(root);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Cheap change detector: count + newest mtime + total size. */
export async function signature(root = workspaceRoot()): Promise<string> {
  let count = 0, newest = 0, bytes = 0;
  async function walk(dir: string) {
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) await walk(abs);
      else if (e.isFile() && ALLOWED_EXT.has(path.extname(e.name).toLowerCase())) {
        const st = await fs.stat(abs);
        count++; bytes += st.size; newest = Math.max(newest, st.mtimeMs);
      }
    }
  }
  await walk(root);
  return `${count}:${Math.round(newest)}:${bytes}`;
}

/** Resolve a client-supplied relative path, refusing anything outside the root. */
export function safeResolve(rel: string, root = workspaceRoot()): string {
  if (typeof rel !== 'string' || !rel || rel.includes('\0')) throw new Error('invalid path');
  const norm = rel.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[a-z]:/i.test(norm) || norm.split('/').some((s) => s === '..' || s.startsWith('.'))) throw new Error('path outside workspace');
  if (!ALLOWED_EXT.has(path.extname(norm).toLowerCase())) throw new Error('only .md .yaml .yml .json may be written');
  const abs = path.resolve(root, norm);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('path outside workspace');
  return abs;
}

export async function writeWorkspaceFile(rel: string, content: string): Promise<void> {
  if (isReadonly()) throw new Error('workspace is read-only (WORKSPACE_READONLY=1)');
  if (typeof content !== 'string' || content.length > MAX_BYTES) throw new Error('content too large');
  const abs = safeResolve(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.shadow-tmp`;
  await fs.writeFile(tmp, content, 'utf8');
  await fs.rename(tmp, abs);
}
