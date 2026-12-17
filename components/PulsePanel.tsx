'use client';
import { useMemo, useState } from 'react';
import type { QueueItem, Routine, Run, Workspace } from '@/lib/types';
import { cronLabel, hhmm, nextRun, rel } from '@/lib/time';
import { IconCheck, IconChevron, IconClose, IconCopy, IconPlay } from './Icons';
import type { Actions } from './Shadow';

const STATUS_CLASS: Record<string, string> = { ok: 'st-ok', flagged: 'st-flag', skipped: 'st-skip', failed: 'st-fail' };

export function PulsePanel({ ws, actions, now, expanded, setExpanded }: { ws: Workspace; actions: Actions; now: number; expanded: string | null; setExpanded: (id: string | null) => void }) {
  const [showResolved, setShowResolved] = useState(false);
  const open = ws.queue.filter((q) => q.status === 'open');
  const resolved = ws.queue.filter((q) => q.status !== 'open');
  const days = useMemo(() => {
    const out: string[] = [];
    const d = new Date(now);
    for (let i = 13; i >= 0; i--) {
      const x = new Date(d);
      x.setDate(d.getDate() - i);
      out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`);
    }
    return out;
  }, [now]);

  return (
    <div className="pulse">
      <section className="sect">
        <h3 className="sect-h">
          NEEDS HUMAN CHECK <span className={`count${open.length ? ' amber' : ''}`}>{open.length}</span>
        </h3>
        <p className="dim small">Routines propose. Only you close an item; the change is written to <code>pulse/needs-human-check.yaml</code>.</p>
        {open.length === 0 && <p className="empty">Queue clear. Run the map check to look for broken links and orphans.</p>}
        <ul className="queue">
          {open.map((q) => <QueueRow key={q.id} q={q} ws={ws} actions={actions} now={now} />)}
        </ul>
        {resolved.length > 0 && (
          <button type="button" className="link-btn mono small" onClick={() => setShowResolved(!showResolved)} aria-expanded={showResolved}>
            {showResolved ? 'HIDE' : 'SHOW'} RESOLVED ({resolved.length})
          </button>
        )}
        {showResolved && (
          <ul className="queue queue-resolved">
            {resolved.map((q) => <QueueRow key={q.id} q={q} ws={ws} actions={actions} now={now} />)}
          </ul>
        )}
      </section>

      <section className="sect">
        <h3 className="sect-h">ROUTINES <span className="dim mono">{ws.routines.length} · {ws.runs.length} RUNS</span></h3>
        {ws.routines.length === 0 && <p className="empty">No <code>routines.yaml</code> in this workspace. Add one at the root; see the README for the format.</p>}
        <div className="run-axis mono" aria-hidden>
          <span>{days[0].slice(5)}</span><span>LAST 14 DAYS</span><span>TODAY</span>
        </div>
        <ul className="routines">
          {ws.routines.map((r) => (
            <RoutineRow key={r.id} r={r} runs={ws.runs.filter((x) => x.routine === r.id)} days={days} now={now} actions={actions} open={expanded === r.id} toggle={() => setExpanded(expanded === r.id ? null : r.id)} ws={ws} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function QueueRow({ q, ws, actions, now }: { q: QueueItem; ws: Workspace; actions: Actions; now: number }) {
  const [busy, setBusy] = useState(false);
  const target = ws.byPath.get(q.target) ?? ws.byId.get(q.target);
  const act = async (s: 'done' | 'dismissed' | 'open') => { setBusy(true); try { await actions.setQueue(q.id, s); } finally { setBusy(false); } };
  const created = Date.parse(q.created);
  return (
    <li className={`q q-${q.kind}${q.status !== 'open' ? ' q-closed' : ''}`}>
      <div className="q-meta mono">
        <span className="q-kind">{q.kind.toUpperCase()}</span>
        <span className="dim">{q.id} · {q.routine} · {isNaN(created) ? q.created : rel(created, now)}</span>
      </div>
      <p className="q-text">{q.proposal}</p>
      {target ? (
        <button type="button" className="link-btn mono small q-target" onClick={() => actions.select(target.id)}>{q.target}</button>
      ) : <span className="mono small dim q-target">{q.target}</span>}
      <div className="row gap q-actions">
        {q.status === 'open' ? (
          <>
            <button type="button" className="btn btn-sm btn-ok" disabled={busy} onClick={() => act('done')}><IconCheck size={13} /> DONE</button>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => act('dismissed')}><IconClose size={13} /> DISMISS</button>
          </>
        ) : (
          <>
            <span className="mono small dim grow">{q.status.toUpperCase()} {q.resolved ?? ''}</span>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => act('open')}>REOPEN</button>
          </>
        )}
      </div>
    </li>
  );
}

function RoutineRow({ r, runs, days, now, actions, open, toggle, ws }: { r: Routine; runs: Run[]; days: string[]; now: number; actions: Actions; open: boolean; toggle: () => void; ws: Workspace }) {
  const [busy, setBusy] = useState(false);
  const last = runs[runs.length - 1];
  const nxt = nextRun(r.schedule, new Date(now));
  const builtIn = r.action === 'map-check';
  const byDay = new Map<string, string>();
  for (const x of runs) {
    const d = String(x.at).slice(0, 10);
    const prev = byDay.get(d);
    if (!prev || x.status !== 'ok') byDay.set(d, x.status);
  }
  const cmd = `claude -p ${JSON.stringify(r.prompt)}`;
  return (
    <li className={`routine${open ? ' open' : ''}`}>
      <button type="button" className="routine-head" onClick={toggle} aria-expanded={open}>
        <IconChevron size={12} className="chev" />
        <span className="routine-title">{r.title}</span>
        <span className={`tag ${builtIn ? 'tag-cyan' : ''}`}>{builtIn ? 'BUILT-IN' : 'AGENT'}</span>
      </button>
      <div className="routine-sub mono">
        <span>{cronLabel(r.schedule)}</span>
        <span className="dim">{nxt ? `next ${hhmm(nxt)} · ${rel(nxt.getTime(), now)}` : ''}</span>
      </div>
      <div className="runstrip" role="img" aria-label={`Run history for ${r.title}: ${runs.length} runs, last ${last ? last.status : 'never'}`}>
        {days.map((d) => <span key={d} className={`cell ${STATUS_CLASS[byDay.get(d) ?? ''] ?? ''}`} title={`${d}: ${byDay.get(d) ?? 'no run'}`} />)}
      </div>
      <div className="routine-sub mono small">
        <span className="dim">LAST</span>
        <span>{last ? `${last.status.toUpperCase()} · ${rel(Date.parse(last.at), now)}${last.note ? ` · ${last.note}` : ''}` : 'never run'}</span>
      </div>
      {open && (
        <div className="routine-body">
          <dl className="kv">
            <dt>READS</dt><dd className="mono">{r.reads.map((p) => <PathLink key={p} p={p} ws={ws} actions={actions} />)}</dd>
            <dt>WRITES</dt><dd className="mono">{r.writes.map((p) => <PathLink key={p} p={p} ws={ws} actions={actions} />)}</dd>
          </dl>
          <p className="prompt">{r.prompt}</p>
          <div className="row gap wrap">
            {builtIn ? (
              <button type="button" className="btn btn-primary" disabled={busy} onClick={async () => { setBusy(true); try { await actions.runRoutine(r.id); } finally { setBusy(false); } }}>
                <IconPlay size={13} /> {busy ? 'RUNNING…' : 'RUN NOW'}
              </button>
            ) : (
              <button type="button" className="btn" onClick={() => { navigator.clipboard?.writeText(cmd); actions.flash('copied Claude Code command'); }}>
                <IconCopy size={13} /> COPY CLAUDE COMMAND
              </button>
            )}
            <button type="button" className="btn" disabled={busy} onClick={async () => { setBusy(true); try { await actions.logRun(r.id, 'ok'); } finally { setBusy(false); } }}>
              LOG MANUAL RUN
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function PathLink({ p, ws, actions }: { p: string; ws: Workspace; actions: Actions }) {
  const n = ws.byPath.get(p);
  if (n) return <button type="button" className="link-btn path-chip" onClick={() => actions.select(n.id)}>{p}</button>;
  const f = ws.files.find((x) => x.path === p);
  if (f) return <button type="button" className="link-btn path-chip" onClick={() => actions.openFile(p)}>{p}</button>;
  return <span className="path-chip dim">{p}</span>;
}
