'use client';
import { useEffect, useRef, useState } from 'react';

export function FileEditor({ path, initial, onSave, onCancel, persistent }: { path: string; initial: string; onSave: (c: string) => Promise<void>; onCancel: () => void; persistent: boolean }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const dirty = text !== initial;
  const save = async () => {
    setBusy(true);
    setErr(null);
    try { await onSave(text); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="editor">
      <div className="editor-head">
        <span className="mono dim">{path}</span>
        <span className={`mono ${dirty ? 'amber' : 'dim'}`}>{dirty ? 'MODIFIED' : 'CLEAN'}</span>
      </div>
      <textarea
        ref={ref}
        className="editor-area"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (dirty) save(); }
          if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
        }}
        aria-label={`Edit ${path}`}
      />
      {err && <p className="err" role="alert">Save failed: {err}. The file on disk is unchanged.</p>}
      <div className="row gap">
        <button type="button" className="btn btn-primary" disabled={!dirty || busy} onClick={save}>
          {busy ? 'WRITING…' : persistent ? 'WRITE TO DISK' : 'SAVE (IN MEMORY)'} <kbd>⌘S</kbd>
        </button>
        <button type="button" className="btn" onClick={onCancel}>CANCEL <kbd>ESC</kbd></button>
      </div>
    </div>
  );
}
