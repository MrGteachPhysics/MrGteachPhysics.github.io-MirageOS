'use client';
import { useMemo, useState } from 'react';
import type { GEdge, GNode, RawFile, Workspace } from '@/lib/types';
import { DOMAIN_META, DOMAIN_ORDER, domainColor } from '@/lib/domains';
import type { Selection } from '@/lib/engine';
import { rel } from '@/lib/time';
import { Markdown } from './Markdown';
import { FileEditor } from './FileEditor';
import { IconCopy, IconEdit, IconLink, IconPlus, IconWarn } from './Icons';
import type { Actions } from './Shadow';

const EDGE_KIND: Record<GEdge['kind'], string> = {
  frontmatter: 'frontmatter link',
  wikilink: 'wikilink in body',
  mdlink: 'markdown link',
  'routine-read': 'routine reads',
  'routine-write': 'routine writes',
  broken: 'broken link (no target file)',
};

export function Inspector({ ws, selection, fileMap, actions, persistent, now }: { ws: Workspace; selection: Selection; fileMap: Map<string, RawFile>; actions: Actions; persistent: boolean; now: number }) {
  if (!selection) return <Overview ws={ws} actions={actions} now={now} />;
  if (selection.kind === 'edge') {
    const e = ws.edges.find((x) => x.id === selection.id);
    if (!e) return <Overview ws={ws} actions={actions} now={now} />;
    const s = ws.byId.get(e.source)!, t = ws.byId.get(e.target)!;
    return (
      <div className="insp">
        <header className="insp-head">
          <h2 className="insp-title">{s.title} <span className="dim">→</span> {t.title}</h2>
          <div className="insp-meta mono">LINK · {EDGE_KIND[e.kind].toUpperCase()}</div>
        </header>
        <dl className="kv">
          <dt>KIND</dt><dd className={e.kind === 'broken' ? 'red' : ''}>{EDGE_KIND[e.kind]}</dd>
          <dt>DECLARED IN</dt><dd className="mono">{s.path ?? 'routines.yaml'}</dd>
        </dl>
        <NodeRow n={s} onClick={() => actions.select(s.id)} label="FROM" />
        <NodeRow n={t} onClick={() => actions.select(t.id)} label="TO" />
      </div>
    );
  }
  const n = ws.byId.get(selection.id);
  if (!n) return <Overview ws={ws} actions={actions} now={now} />;
  return <NodeInspector key={n.id} n={n} ws={ws} fileMap={fileMap} actions={actions} persistent={persistent} now={now} />;
}

function NodeInspector({ n, ws, fileMap, actions, persistent, now }: { n: GNode; ws: Workspace; fileMap: Map<string, RawFile>; actions: Actions; persistent: boolean; now: number }) {
  const [editing, setEditing] = useState(false);
  const [linkTo, setLinkTo] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [mode, setMode] = useState<null | 'link' | 'note'>(null);
  const out = ws.edges.filter((e) => e.source === n.id);
  const inc = ws.edges.filter((e) => e.target === n.id);
  const file = n.path ? fileMap.get(n.path) : undefined;
  const routine = n.routineId ? ws.routines.find((r) => r.id === n.routineId) : undefined;
  const color = domainColor(n.domain);
  const resolve = useMemo(() => {
    const idx = new Map<string, string>();
    for (const x of ws.nodes) { idx.set(x.id.toLowerCase(), x.id); idx.set(x.title.toLowerCase(), x.id); if (x.path) idx.set(x.path.toLowerCase().replace(/\.md$/, '').split('/').pop()!, x.id); }
    return (ref: string) => { const id = idx.get(ref.trim().toLowerCase()); return id ? { id, missing: ws.byId.get(id)?.missing } : null; };
  }, [ws]);

  if (editing && n.path && file) {
    return (
      <div className="insp">
        <FileEditor path={n.path} initial={file.content} persistent={persistent} onCancel={() => setEditing(false)} onSave={async (c) => { await actions.saveFile(n.path!, c); setEditing(false); }} />
      </div>
    );
  }

  return (
    <div className="insp">
      <header className="insp-head" style={{ ['--dc' as string]: color }}>
        <h2 className="insp-title">{n.title}</h2>
        <div className="insp-meta mono">
          <span className="swatch" style={{ background: color }} />
          {n.type.toUpperCase()} · {DOMAIN_META[n.domain].short.toUpperCase()}
          {n.status && <span className="tag">{n.status.toUpperCase()}</span>}
        </div>
        {n.summary && <p className="insp-summary">{n.summary}</p>}
      </header>

      {n.missing ? (
        <div className="callout callout-red">
          <IconWarn />
          <div>
            <p><strong>No file.</strong> {inc.length} note{inc.length === 1 ? '' : 's'} link here. The nightly map check reports this as a broken link.</p>
            <button type="button" className="btn btn-primary" onClick={() => actions.createNote(n.domain === 'core' ? 'core' : n.domain, n.title, { id: n.id })}>
              <IconPlus /> CREATE {`${n.domain === 'core' ? '' : n.domain + '/'}${n.id}.md`}
            </button>
          </div>
        </div>
      ) : (
        <dl className="kv">
          <dt>PATH</dt>
          <dd className="mono path">
            {n.path ?? 'routines.yaml'}
            {n.path && (
              <button type="button" className="icon-btn" aria-label="Copy path" onClick={() => { navigator.clipboard?.writeText(n.path!); actions.flash(`copied ${n.path}`); }}><IconCopy size={13} /></button>
            )}
          </dd>
          <dt>ID</dt><dd className="mono">{n.id}</dd>
          <dt>UPDATED</dt><dd className="mono">{n.updated} <span className="dim">· {rel(n.updatedMs, now)}</span></dd>
          {file && (<><dt>FILE</dt><dd className="mono">{(file.content.length / 1024).toFixed(1)} KB · mtime {rel(file.mtime, now)}</dd></>)}
          {n.tags.length > 0 && (<><dt>TAGS</dt><dd className="mono">{n.tags.join(' · ')}</dd></>)}
        </dl>
      )}

      {!n.missing && n.path && (
        <div className="row gap wrap">
          <button type="button" className="btn" onClick={() => setEditing(true)}><IconEdit /> EDIT FILE</button>
          <button type="button" className={`btn${mode === 'link' ? ' on' : ''}`} onClick={() => setMode(mode === 'link' ? null : 'link')}><IconLink /> ADD LINK</button>
          <button type="button" className={`btn${mode === 'note' ? ' on' : ''}`} onClick={() => setMode(mode === 'note' ? null : 'note')}><IconPlus /> LINKED NOTE</button>
        </div>
      )}
      {mode === 'link' && (
        <form className="inline-form" onSubmit={async (e) => { e.preventDefault(); const t = linkTo.trim(); if (!t) return; await actions.addLink(n.id, t); setLinkTo(''); setMode(null); }}>
          <label className="mono dim" htmlFor="link-to">LINK {n.id} →</label>
          <input id="link-to" className="field" list="node-ids" value={linkTo} onChange={(e) => setLinkTo(e.target.value)} placeholder="target id, e.g. vectors-dot-cross" autoFocus />
          <datalist id="node-ids">{ws.nodes.filter((x) => !x.missing && x.type !== 'routine' && x.id !== n.id).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</datalist>
          <button className="btn btn-primary" type="submit" disabled={!linkTo.trim()}>WRITE LINK</button>
        </form>
      )}
      {mode === 'note' && (
        <form className="inline-form" onSubmit={async (e) => { e.preventDefault(); const t = newTitle.trim(); if (!t) return; await actions.createNote(n.domain, t, { linkFrom: n.id }); setNewTitle(''); setMode(null); }}>
          <label className="mono dim" htmlFor="new-title">NEW NOTE IN {n.domain === 'core' ? 'ROOT' : `${n.domain}/`}, LINKED FROM {n.id}</label>
          <input id="new-title" className="field" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Title, e.g. Dot product proofs" autoFocus />
          <button className="btn btn-primary" type="submit" disabled={!newTitle.trim()}>CREATE FILE</button>
        </form>
      )}

      {routine && (
        <section className="sect">
          <h3 className="sect-h">ROUTINE</h3>
          <dl className="kv">
            <dt>SCHEDULE</dt><dd className="mono">{routine.schedule}</dd>
            <dt>ACTION</dt><dd className="mono">{routine.action === 'map-check' ? 'built-in (runs here)' : 'agent (Claude Code)'}</dd>
          </dl>
          <button type="button" className="btn" onClick={() => actions.openPulse(routine.id)}>OPEN IN PULSE</button>
        </section>
      )}

      <section className="sect">
        <h3 className="sect-h">DEPENDENCIES <span className="dim mono">OUT {out.length} · IN {inc.length}</span></h3>
        {out.length + inc.length === 0 && <p className="dim small">Nothing links here and this note links nowhere. Add a link so the map check stops flagging it.</p>}
        <ul className="dep-list">
          {out.map((e) => { const t = ws.byId.get(e.target)!; return <li key={e.id}><DepRow n={t} dir="out" kind={e.kind} onClick={() => actions.select(t.id)} onEdge={() => actions.selectEdge(e.id)} /></li>; })}
          {inc.map((e) => { const s = ws.byId.get(e.source)!; return <li key={e.id}><DepRow n={s} dir="in" kind={e.kind} onClick={() => actions.select(s.id)} onEdge={() => actions.selectEdge(e.id)} /></li>; })}
        </ul>
      </section>

      {n.body.trim() && (
        <section className="sect">
          <h3 className="sect-h">CONTENT</h3>
          <Markdown src={n.body} resolve={resolve} onLink={(id) => actions.select(id)} />
        </section>
      )}
    </div>
  );
}

function DepRow({ n, dir, kind, onClick, onEdge }: { n: GNode; dir: 'in' | 'out'; kind: GEdge['kind']; onClick: () => void; onEdge: () => void }) {
  return (
    <div className="dep">
      <button type="button" className="dep-dir mono" onClick={onEdge} title={`inspect link · ${EDGE_KIND[kind]}`} data-broken={kind === 'broken' || undefined}>
        {dir === 'out' ? 'OUT' : 'IN'}
      </button>
      <button type="button" className="dep-node" onClick={onClick}>
        <span className="swatch" style={{ background: n.missing ? 'transparent' : domainColor(n.domain), borderColor: n.missing ? '#ff5a4a' : undefined }} />
        <span className={`dep-title${n.missing ? ' red' : ''}`}>{n.title}</span>
        <span className="dep-type mono">{n.missing ? 'MISSING' : n.type}</span>
      </button>
    </div>
  );
}

function NodeRow({ n, onClick, label }: { n: GNode; onClick: () => void; label: string }) {
  return (
    <button type="button" className="dep-node node-row" onClick={onClick}>
      <span className="mono dim" style={{ width: 40 }}>{label}</span>
      <span className="swatch" style={{ background: domainColor(n.domain) }} />
      <span className="dep-title">{n.title}</span>
      <span className="dep-type mono">{n.path ?? n.type}</span>
    </button>
  );
}

function Overview({ ws, actions, now }: { ws: Workspace; actions: Actions; now: number }) {
  const real = ws.nodes.filter((n) => !n.missing && n.type !== 'routine');
  const counts = DOMAIN_ORDER.map((d) => ({ d, n: real.filter((x) => x.domain === d).length })).filter((x) => x.n);
  const max = Math.max(...counts.map((c) => c.n), 1);
  const recent = [...real].sort((a, b) => b.updatedMs - a.updatedMs).slice(0, 7);
  const broken = ws.edges.filter((e) => e.kind === 'broken').length;
  return (
    <div className="insp">
      <header className="insp-head">
        <h2 className="insp-title">Nothing selected</h2>
        <p className="insp-summary">Click a node to see its file, path and dependencies, or a line to inspect a link. Type <kbd>/</kbd> for commands, <kbd>1</kbd>–<kbd>6</kbd> to switch views.</p>
      </header>
      <section className="sect">
        <h3 className="sect-h">NOTES BY DOMAIN</h3>
        <table className="bars">
          <tbody>
            {counts.map(({ d, n }) => (
              <tr key={d}>
                <th scope="row"><button type="button" className="link-btn" onClick={() => d !== 'core' && actions.focus(d)}>{DOMAIN_META[d].short}</button></th>
                <td className="bar-cell"><span className="bar" style={{ width: `${(n / max) * 100}%`, background: domainColor(d) }} /></td>
                <td className="mono num">{n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {broken > 0 && (
        <div className="callout callout-red">
          <IconWarn />
          <p>{broken} broken link{broken === 1 ? '' : 's'} in the map. Dashed red nodes have no file; select one to create it.</p>
        </div>
      )}
      <section className="sect">
        <h3 className="sect-h">RECENTLY UPDATED</h3>
        <ul className="dep-list">
          {recent.map((n) => (
            <li key={n.id}>
              <button type="button" className="dep-node" onClick={() => actions.select(n.id)}>
                <span className="swatch" style={{ background: domainColor(n.domain) }} />
                <span className="dep-title">{n.title}</span>
                <span className="dep-type mono">{rel(n.updatedMs, now)}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {ws.problems.length > 0 && (
        <section className="sect">
          <h3 className="sect-h red">PARSE PROBLEMS</h3>
          <ul className="small mono">{ws.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
