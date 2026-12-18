'use client';
/* Waypoint chain (Home → stops → reach → onward). Always drawn, key or no key.
 * Ride segments draw themselves in (stroke-dashoffset sweep), walking segments stream in as dots,
 * and the waypoint you are heading to now wears an expanding target-lock reticle. */
import { useEffect, useRef, useState } from 'react';
import { MODE_LABEL } from '@/lib/transit/parse';
import type { Mode } from '@/lib/transit/types';

export interface SchematicPoint { name: string; mode?: Mode; line?: string; onward?: boolean; at?: string }

const H = 132;
const PAD = 34;

export function RouteSchematic({ points, active, drawKey, motion }: { points: SchematicPoint[]; active: number; drawKey: string; motion: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(480);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = points.length;
  const step = n > 1 ? (w - PAD * 2) / (n - 1) : 0;
  const X = (i: number) => (n > 1 ? PAD + i * step : w / 2);
  const Y = 66;
  const maxLabel = Math.max(8, Math.floor(step / 6.6));
  const clip = (s: string) => (s.length > maxLabel ? `${s.slice(0, maxLabel - 1)}…` : s);

  return (
    <div className="schem" ref={wrap}>
      <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} key={drawKey} className={motion ? 'drawing' : ''} role="img"
        aria-label={`Route: ${points.map((p) => p.name).join(', then ')}`}>
        {/* segments */}
        {points.slice(1).map((p, i) => {
          const x1 = X(i) + 7, x2 = X(i + 1) - 7;
          const mode = p.mode ?? 'transit';
          const delay = { animationDelay: `${120 + i * 110}ms` };
          const mid = (x1 + x2) / 2;
          const tag = p.onward ? 'ONWARD' : `${MODE_LABEL[mode]}${p.line ? ` ${p.line}` : ''}`;
          if (mode === 'walk' || p.onward) {
            const dots: number[] = [];
            for (let x = x1 + 3; x < x2 - 1; x += p.onward ? 9 : 6) dots.push(x);
            return (
              <g key={i} className={`seg seg-${p.onward ? 'onward' : 'walk'}`}>
                {dots.map((x, k) => <circle key={k} cx={x} cy={Y} r={p.onward ? 1.1 : 1.3} className="seg-dot" style={{ animationDelay: `${120 + i * 110 + k * 12}ms` }} />)}
                <text x={mid} y={Y - 9} className="seg-tag" style={delay}>{tag}</text>
              </g>
            );
          }
          return (
            <g key={i} className={`seg seg-ride seg-${mode}`}>
              <line x1={x1} y1={Y} x2={x2} y2={Y} className="seg-track" />
              <line x1={x1} y1={Y} x2={x2} y2={Y} pathLength={1} className="seg-line" style={delay} />
              <text x={mid} y={Y - 9} className="seg-tag" style={delay}>{tag}</text>
            </g>
          );
        })}
        {/* waypoints */}
        {points.map((p, i) => {
          const up = i % 2 === 1;
          const isActive = i === active;
          const done = i < active;
          // End labels hang inward so long names ("ERASMUS MC") never cross the frame.
          const anchor = n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle';
          const edgeX = anchor === 'start' ? -5 : anchor === 'end' ? 5 : 0;
          return (
            <g key={i} className={`wp${isActive ? ' wp-active' : ''}${done ? ' wp-done' : ''}${p.onward ? ' wp-onward' : ''}`} transform={`translate(${X(i)} ${Y})`}>
              <rect x={-4.5} y={-4.5} width={9} height={9} className="wp-node" transform={i === 0 || i === n - 1 ? undefined : 'rotate(45)'} />
              {isActive && (
                <g className="reticle">
                  <circle r="11" className="reticle-ping" />
                  <path d="M-13 -8 V-13 H-8 M8 -13 H13 V-8 M13 8 V13 H8 M-8 13 H-13 V8" className="reticle-br" />
                </g>
              )}
              <text y={up ? -26 : 30} x={edgeX} textAnchor={anchor} className="wp-name">{clip(p.name)}</text>
              {p.at && <text y={up ? -38 : 42} x={edgeX} textAnchor={anchor} className="wp-at">{p.at}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
