'use client';
import { useMemo, useState } from 'react';
import type { RawFile, Workspace } from '@/lib/types';
import { domainColor } from '@/lib/domains';
import { rel } from '@/lib/time';
import { FileEditor } from './FileEditor';
import { IconChevron, IconEdit, IconInspect } from './Icons';
import type { Actions } from './Shadow';

interface Dir { name: string; path: string; dirs: Map<string, Dir>; files: RawFile[] }

function buildTree(files: RawFile[]): Dir {
  const root: Dir = { name: '', path: '', dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.path.split('/');
    let d = root;
    for (const p of parts.slice(0, -1)) {
      if (!d.dirs.has(p)) d.dirs.set(p, { name: p, path: d.path ? `${d.path}/${p}` : p, dirs: new Map(), files: [] });
      d = d.dirs.get(p)!;
    }
    d.files.push(f);
  }
  return root;
}

export function FilesPanel({ ws, path, setPath, actions, persistent, sourceLabel, sourceKind, onSource, now }: { ws: Workspace; path: string | null; setPath: (p: string | null) => void; actions: Actions; persistent: boolean; sourceLabel: string; sourceKind: string; onSource: (k: 'disk' | 'folder' | 'sample') => void; now: number }) {
  const tree = useMemo(() => buildTree(ws.files), [ws.files]);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const file = path ? ws.files.find((f) => f.path === path) : undefined;
  const node = path ? ws.byPath.get(path) : undefined;

  const renderDir = (d: Dir, depth: number) => (
    <ul className="tree" role={depth ? 'group' : 'tree'} aria-label={depth ? undefined : 'Workspace files'}>
      {[...d.dirs.values()].sort((a, b) => a.name.localeCompare(b.name)).map((sub) => {
        const isOpen = !closed.has(sub.path);
        return (
          <li key={sub.path} role="treeitem" aria-expanded={isOpen}>
            <button type="button" className="tree-row tree-dir" style={{ paddingLeft: 8 + depth * 14 }} onClick={() => { const s = new Set(closed); if (isOpen) s.add(sub.path); else s.delete(sub.path); setClosed(s); }}>
              <IconChevron size={11} className={`chev${isOpen ? ' chev-open' : ''}`} />
              <span>{sub.name}/</span>
              <span className="dim mono small">{countFiles(sub)}</span>
            </button>
            {isOpen && renderDir(sub, depth + 1)}
          </li>
        );
      })}
      {d.files.sort((a, b) => a.path.localeCompare(b.path)).map((f) => {
        const n = ws.byPath.get(f.path);
        const ext = f.path.split('.').pop();
        return (
          <li key={f.path} role="treeitem" aria-selected={f.path === path}>
            <button type="button" className={`tree-row${f.path === path ? ' sel' : ''}`} style={{ paddingLeft: 22 + depth * 14 }} onClick={() => { setPath(f.path); setEditing(false); }}>
              <span className="swatch" style={{ background: n ? domainColor(n.domain) : 'transparent', borderColor: n ? undefined : 'var(--text-3)' }} />
              <span className="tree-name">{f.path.split('/').pop()}</span>
              <span className="dim mono small">{ext}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="files">
      <div className="files-src">
        <div className="src-switch" role="group" aria-label="Source">
          {(['disk', 'folder', 'sample'] as const).map((k) => (
            <button key={k} type="button" className={`seg${sourceKind === k ? ' on' : ''}`} aria-pressed={sourceKind === k} onClick={() => onSource(k)}
              title={k === 'disk' ? 'Folder on the machine running the server (WORKSPACE_DIR)' : k === 'folder' ? 'Pick any folder in this browser (Chrome, Edge, Arc)' : 'Bundled starter workspace; edits stay in memory'}>
              {k === 'folder' ? 'OPEN FOLDER' : k.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="mono small src-path" title={sourceLabel}><span className="dim">ROOT</span> {sourceLabel}</div>
        {!persistent && <p className="mono small amber src-note">Sample mode: saves are kept in this tab only. Run the server or open a folder to write real files.</p>}
      </div>
      <div className="files-tree">{renderDir(tree, 0)}</div>
      <div className="files-view">
        {!file && <p className="empty">Select a file to read it raw. These files are the source of truth; the graph is drawn from them.</p>}
        {file && editing && (
          <FileEditor path={file.path} initial={file.content} persistent={persistent} onCancel={() => setEditing(false)} onSave={async (c) => { await actions.saveFile(file.path, c); setEditing(false); }} />
        )}
        {file && !editing && (
          <>
            <div className="files-view-head">
              <span className="mono">{file.path}</span>
              <span className="mono small dim">{file.content.split('\n').length} lines · {rel(file.mtime, now)}</span>
            </div>
            <div className="row gap">
              <button type="button" className="btn btn-sm" onClick={() => setEditing(true)}><IconEdit size={13} /> EDIT</button>
              {node && <button type="button" className="btn btn-sm" onClick={() => actions.select(node.id)}><IconInspect size={13} /> INSPECT NODE</button>}
            </div>
            <pre className="raw" tabIndex={0} aria-label={`Contents of ${file.path}`}>
              {file.content.split('\n').map((l, i) => (
                <span className="ln" key={i}><span className="ln-n">{i + 1}</span>{l || ' '}{'\n'}</span>
              ))}
            </pre>
          </>
        )}
      </div>
    </div>
  );
}

function countFiles(d: Dir): number {
  let n = d.files.length;
  for (const s of d.dirs.values()) n += countFiles(s);
  return n;
}
