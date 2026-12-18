'use client';
/* DISPATCH AI: the chat at the top of MISSION. Text it a plan or a change and it operates the tab
 * through tools (lib/transit/assistant.ts). Without a key it still answers: a trip-like message goes
 * through the built-in parser + real timetable, a stop name opens the live RET board. */
import { useEffect, useRef, useState } from 'react';
import type { AiRoute } from '@/lib/transit/config';
import { errorText, makeClient, runTurn, type AssistantClient, type ChatParam } from '@/lib/transit/assistant';

interface Item { id: number; role: 'user' | 'ai' | 'tool' | 'notice' | 'err'; text: string; detail?: string }

const TOOL_LABEL: Record<string, string> = {
  get_state: 'READ STATE', plan_trip: 'PLAN TRIP', update_trip: 'UPDATE TRIP', edit_prep: 'EDIT PREP', edit_leg: 'EDIT LEG',
  find_departures: 'TIMETABLE', use_departure: 'USE CONNECTION', undo_timetable: 'UNDO', set_home: 'SET HOME',
  locate_places: 'LOCATE', ret_departures: 'RET LIVE', open_trip: 'OPEN TRIP',
};

const SUGGEST = [
  'Going to Cologne tomorrow. FlixBus at 07:50 from Leuvehaven. Wake me with time to shower and pack.',
  'When is the next metro from Beurs?',
  'Give me 10 more minutes for breakfast.',
  'I need to be at Erasmus MC by 09:00 on Monday.',
];

let seq = 0;

export function Assistant({ route, browserKey, exec, snapshot, offline, seed, onConfig }: {
  route: AiRoute;
  browserKey: string;
  exec(name: string, input: Record<string, unknown>): Promise<string>;
  snapshot(): string;
  /** No key: handle the message with the built-in parser / RET board. Returns the reply. */
  offline(text: string): Promise<string>;
  seed: { n: number; text: string } | null;
  onConfig(): void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const history = useRef<ChatParam[]>([]);
  const client = useRef<{ key: string; c: AssistantClient } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLOListElement>(null);

  const push = (role: Item['role'], t: string, detail?: string) => setItems((xs) => [...xs, { id: ++seq, role, text: t, detail }]);

  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [items, busy]);

  const send = async (raw: string) => {
    const msg = raw.trim();
    if (!msg || busy) return;
    setText('');
    push('user', msg);
    setBusy(true);
    try {
      if (route === 'off') { push('ai', await offline(msg)); return; }
      const key = route === 'server' ? 'server' : browserKey;
      if (client.current?.key !== key) client.current = { key, c: await makeClient(route, browserKey) };
      abort.current = new AbortController();
      const before = history.current.length;
      try {
        await runTurn(client.current.c, history.current, { state: snapshot(), text: msg }, exec, (e) => {
          if (e.kind === 'text') push('ai', e.text);
          else if (e.kind === 'notice') push('notice', e.text);
          else push('tool', `${TOOL_LABEL[e.name] ?? e.name.toUpperCase()}${e.error ? ' · FAILED' : ''}`, e.result);
        }, abort.current.signal);
      } catch (e) {
        // A turn that never got an answer leaves nothing half-done behind: drop it from the history.
        const last = history.current[history.current.length - 1];
        if (history.current.length === before + 1 && last?.role === 'user') history.current.splice(before);
        push('err', errorText(e, client.current?.c.mod ?? null, route === 'server' ? 'server' : 'browser'));
      }
    } catch (e) {
      push('err', (e as Error).message);
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => { if (seed?.text) void sendRef.current(seed.text); }, [seed?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => { abort.current?.abort(); history.current = []; setItems([]); };

  const routeLabel = route === 'server' ? 'CLAUDE · SERVER KEY' : route === 'browser' ? 'CLAUDE · BROWSER KEY' : 'OFFLINE · BUILT-IN PARSER';
  return (
    <section className={`mx-panel mx-ai${busy ? ' busy' : ''}`} aria-label="Dispatch AI chat">
      <header className="mx-head">
        <span className={`ai-core${route === 'off' ? ' off' : ''}`} aria-hidden><i /><i /><i /></span>
        <h3 className="mx-h">DISPATCH AI</h3>
        <span className="mono small dim">{routeLabel}</span>
        <span className="grow" />
        {busy && <button type="button" className="btn btn-sm lk" onClick={() => abort.current?.abort()}>STOP</button>}
        {items.length > 0 && !busy && <button type="button" className="btn btn-sm lk" onClick={reset} title="Start a new conversation">NEW CHAT</button>}
      </header>

      {items.length > 0 ? (
        <ol className="ai-log" ref={logRef} aria-live="polite">
          {items.map((it) => (
            <li key={it.id} className={`ai-msg r-${it.role}`}>
              {it.role === 'tool' ? (
                <details>
                  <summary className="mono small"><span className="ai-tick" aria-hidden />{it.text}<span className="dim"> · {firstLine(it.detail)}</span></summary>
                  <pre className="mono small">{it.detail}</pre>
                </details>
              ) : <p>{it.text}</p>}
            </li>
          ))}
          {busy && <li className="ai-msg r-wait mono small" aria-label="Working"><span className="ai-scan" aria-hidden />{route === 'off' ? 'PARSING…' : 'WORKING…'}</li>}
        </ol>
      ) : (
        <div className="ai-empty">
          <p className="small">Text me your plan or a change, the way you would tell a person. I plan the morning, pull the real RET / NS departures, and keep the timeline up to date.</p>
          <div className="ai-suggest">
            {SUGGEST.map((s) => <button key={s} type="button" className="chip lk" onClick={() => void send(s)}>{s}</button>)}
          </div>
        </div>
      )}

      <form className="ai-input" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
        <textarea className="mx-textarea mono" rows={2} value={text} placeholder="e.g. Cologne tomorrow, FlixBus 07:50 from Leuvehaven, 25 min to get ready" aria-label="Message to the dispatcher"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); } }} />
        <button type="submit" className="btn btn-primary lk" disabled={busy || !text.trim()}>SEND <kbd>↵</kbd></button>
      </form>
      {route === 'off' && (
        <p className="dim small">
          The AI is off, so I use the built-in parser (it still pulls real departures). To talk to Claude, add <code>ANTHROPIC_API_KEY</code> to <code>.env.local</code> and restart, or paste a key in{' '}
          <button type="button" className="linkish lk" onClick={onConfig}>CONFIG</button>.
        </p>
      )}
    </section>
  );
}

const firstLine = (s?: string) => (s ?? '').split('\n')[0].slice(0, 90);
