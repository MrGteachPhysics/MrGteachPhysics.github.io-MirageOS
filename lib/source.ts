'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RawFile, Workspace } from './types';
import { buildWorkspace } from './parse';
import sample from './sample-workspace.json';

/**
 * A Source is where the files come from. The UI never keeps its own copy of
 * truth: every write goes to the source, then the workspace is re-read.
 */
export type SourceKind = 'disk' | 'folder' | 'sample';

export interface Source {
  kind: SourceKind;
  label: string; // shown in the HUD
  writable: boolean;
  persistent: boolean; // false → writes live only in memory (sample mode)
  load(): Promise<RawFile[]>;
  write(path: string, content: string): Promise<void>;
  signature(): Promise<string>;
}

/* ---------- server disk (Next.js API → WORKSPACE_DIR) ---------- */

export async function diskSource(): Promise<Source> {
  const res = await fetch('/api/workspace', { cache: 'no-store' });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  const first = (await res.json()) as { root: string; writable: boolean; files: RawFile[] };
  let cached: RawFile[] | null = first.files;
  return {
    kind: 'disk',
    label: first.root,
    writable: first.writable,
    persistent: true,
    async load() {
      if (cached) { const c = cached; cached = null; return c; }
      const r = await fetch('/api/workspace', { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return ((await r.json()) as { files: RawFile[] }).files;
    },
    async write(path, content) {
      const r = await fetch('/api/file', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path, content }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
    },
    async signature() {
      const r = await fetch('/api/workspace?sig=1', { cache: 'no-store' });
      return r.ok ? ((await r.json()) as { sig: string }).sig : 'err';
    },
  };
}

/* ---------- browser folder (File System Access API, Chromium) ---------- */

type DirHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>;
  requestPermission?(o: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
};
const EXT = /\.(md|ya?ml|json)$/i;
const SKIP = new Set(['node_modules', '.git', '.obsidian', '.trash']);

export const folderPickerSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

export async function folderSource(): Promise<Source> {
  const picker = (window as unknown as { showDirectoryPicker(o?: object): Promise<DirHandle> }).showDirectoryPicker;
  const root = await picker({ mode: 'readwrite', id: 'shadow-workspace' });
  async function walk(dir: DirHandle, prefix: string, out: { path: string; file: File }[]) {
    for await (const h of dir.values()) {
      if (h.name.startsWith('.') || SKIP.has(h.name)) continue;
      if (h.kind === 'directory') await walk(h as DirHandle, `${prefix}${h.name}/`, out);
      else if (EXT.test(h.name)) out.push({ path: prefix + h.name, file: await (h as FileSystemFileHandle).getFile() });
    }
    return out;
  }
  return {
    kind: 'folder',
    label: `${root.name}/ (browser)`,
    writable: true,
    persistent: true,
    async load() {
      const list = await walk(root, '', []);
      const files = await Promise.all(list.filter((f) => f.file.size < 1024 * 1024).map(async (f) => ({ path: f.path, content: await f.file.text(), mtime: f.file.lastModified })));
      return files.sort((a, b) => a.path.localeCompare(b.path));
    },
    async write(path, content) {
      const parts = path.split('/');
      let dir: FileSystemDirectoryHandle = root;
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
      const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
      const w = await (fh as FileSystemFileHandle & { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable();
      await w.write(content);
      await w.close();
    },
    async signature() {
      const list = await walk(root, '', []);
      return `${list.length}:${Math.max(0, ...list.map((f) => f.file.lastModified))}:${list.reduce((s, f) => s + f.file.size, 0)}`;
    },
  };
}

/* ---------- bundled sample (no server, no folder) ---------- */

export function sampleSource(): Source {
  const mem = new Map<string, RawFile>((sample as RawFile[]).map((f) => [f.path, { ...f }]));
  let rev = 0;
  return {
    kind: 'sample',
    label: 'bundled sample · edits stay in this tab',
    writable: true,
    persistent: false,
    async load() { return [...mem.values()].sort((a, b) => a.path.localeCompare(b.path)); },
    async write(path, content) { mem.set(path, { path, content, mtime: Date.now() }); rev++; },
    async signature() { return `mem:${rev}`; },
  };
}

/* ---------- hook ---------- */

export type LoadState = 'connecting' | 'ready' | 'error';

export function useWorkspace() {
  const [source, setSource] = useState<Source | null>(null);
  const [files, setFiles] = useState<RawFile[] | null>(null);
  const [state, setState] = useState<LoadState>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<number>(0);
  const sigRef = useRef<string>('');
  const busy = useRef(false);

  const adopt = useCallback(async (src: Source) => {
    const f = await src.load();
    sigRef.current = await src.signature();
    setSource(src);
    setFiles(f);
    setState('ready');
    setError(null);
    setLastSync(Date.now());
  }, []);

  // Boot: server disk first, bundled sample as the fallback.
  useEffect(() => {
    let alive = true;
    (async () => {
      if (process.env.NEXT_PUBLIC_STATIC === '1') {
        // Hosted copy: no server. Start on the sample; "open folder" reads a real one.
        await adopt(sampleSource());
        return;
      }
      try {
        const d = await diskSource();
        if (alive) await adopt(d);
      } catch (e) {
        if (!alive) return;
        setError(`Disk source unavailable (${(e as Error).message}). Running on bundled sample.`);
        await adopt(sampleSource());
      }
    })();
    return () => { alive = false; };
  }, [adopt]);

  // One reload at a time. A reload asked for while one runs (two writes in a row) queues one more
  // pass and waits for it, so every write is read back. The signature is taken before reading, so a
  // change that lands mid-read is still seen by the next poll.
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const reload = useCallback(async () => {
    if (!source) return;
    if (running.current) { again.current = true; return running.current; }
    running.current = (async () => {
      busy.current = true;
      try {
        do {
          again.current = false;
          const sig = await source.signature();
          const f = await source.load();
          sigRef.current = sig;
          setFiles(f);
          setLastSync(Date.now());
        } while (again.current);
      } finally {
        busy.current = false;
        running.current = null;
      }
    })();
    return running.current;
  }, [source]);

  // Live: poll the cheap signature, re-read only when something changed on disk.
  useEffect(() => {
    if (!source || source.kind === 'sample') return;
    const t = setInterval(async () => {
      if (document.hidden || busy.current) return;
      try {
        const sig = await source.signature();
        if (sig !== sigRef.current) await reload();
      } catch { /* transient */ }
    }, source.kind === 'disk' ? 2500 : 5000);
    return () => clearInterval(t);
  }, [source, reload]);

  const write = useCallback(async (path: string, content: string) => {
    if (!source) throw new Error('no source');
    if (!source.writable) throw new Error('source is read-only');
    await source.write(path, content);
    await reload();
  }, [source, reload]);

  const switchTo = useCallback(async (kind: SourceKind) => {
    setState('connecting');
    try {
      await adopt(kind === 'disk' ? await diskSource() : kind === 'folder' ? await folderSource() : sampleSource());
    } catch (e) {
      setError(`${kind}: ${(e as Error).message}`);
      setState(source ? 'ready' : 'error');
    }
  }, [adopt, source]);

  const ws: Workspace | null = useMemo(() => (files ? buildWorkspace(files) : null), [files]);
  const fileMap = useMemo(() => new Map((files ?? []).map((f) => [f.path, f])), [files]);

  return { ws, files, fileMap, source, state, error, setError, lastSync, write, reload, switchTo };
}
