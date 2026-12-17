'use client';
import { Fragment, type ReactNode } from 'react';

/**
 * Small, safe Markdown renderer (no HTML injection): headings, lists, task
 * lists, tables, fenced code, quotes, paragraphs; inline code, bold, italic and
 * [[wikilinks]] that jump to nodes.
 */
export function Markdown({ src, resolve, onLink }: { src: string; resolve: (ref: string) => { id: string; missing?: boolean } | null; onLink: (id: string) => void }) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  const inline = (t: string): ReactNode[] => {
    const parts: ReactNode[] = [];
    const re = /(`[^`]+`)|(\[\[[^\]]+\]\])|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      if (m.index > last) parts.push(t.slice(last, m.index));
      const s = m[0];
      if (s.startsWith('`')) parts.push(<code key={key++}>{s.slice(1, -1)}</code>);
      else if (s.startsWith('[[')) {
        const inner = s.slice(2, -2);
        const [ref, alias] = inner.split('|');
        const hit = resolve(ref.split('#')[0]);
        parts.push(
          <button type="button" key={key++} className={`wl${hit?.missing || !hit ? ' wl-broken' : ''}`} onClick={() => hit && onLink(hit.id)} title={hit ? `open ${hit.id}` : 'no target'}>
            {alias ?? ref}
          </button>,
        );
      } else if (s.startsWith('**')) parts.push(<strong key={key++}>{s.slice(2, -2)}</strong>);
      else parts.push(<em key={key++}>{s.slice(1, -1)}</em>);
      last = m.index + s.length;
    }
    if (last < t.length) parts.push(t.slice(last));
    return parts;
  };

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith('```')) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++;
      out.push(<pre key={key++}><code>{buf.join('\n')}</code></pre>);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const L = Math.min(h[1].length + 2, 6);
      const Tag = `h${L}` as 'h3';
      out.push(<Tag key={key++}>{inline(h[2])}</Tag>);
      i++;
      continue;
    }
    if (line.trim().startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      out.push(
        <div className="md-table" key={key++}>
          <table>
            <thead><tr>{head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
            <tbody>{body.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: ReactNode[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        const raw = lines[i].replace(/^\s*([-*]|\d+\.)\s+/, '');
        const task = raw.match(/^\[([ xX])\]\s+(.*)$/);
        items.push(
          <li key={items.length} className={task ? `task${task[1] !== ' ' ? ' task-done' : ''}` : undefined}>
            {task ? <><span className="box" aria-hidden />{inline(task[2])}</> : inline(raw)}
          </li>,
        );
        i++;
      }
      out.push(ordered ? <ol key={key++}>{items}</ol> : <ul key={key++}>{items}</ul>);
      continue;
    }
    if (line.startsWith('>')) {
      const buf: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push(<blockquote key={key++}>{inline(buf.join(' '))}</blockquote>);
      continue;
    }
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*([-*]|\d+\.)\s|\||>)/.test(lines[i])) buf.push(lines[i++]);
    out.push(<p key={key++}>{buf.map((b, j) => <Fragment key={j}>{j ? ' ' : ''}{inline(b)}</Fragment>)}</p>);
  }
  return <div className="md">{out}</div>;
}
