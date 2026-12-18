'use client';
/* Motion primitives for the MISSION module. Every effect animates transform/opacity only
 * (the one exception is the SVG route draw, which sweeps stroke-dashoffset once) and every
 * effect has a still version: `motion` false renders the final state with no movement. */
import { useEffect, useLayoutEffect, useRef, type PointerEvent } from 'react';

const DIGITS = '0123456789'.split('');

/** Odometer digits: each numeral is a 0–9 strip translated to its value. tabular-nums, no layout shift. */
export function Roll({ value, className }: { value: string; className?: string }) {
  const chars = [...value];
  return (
    <span className={`roll${className ? ` ${className}` : ''}`} role="text" aria-label={value}>
      {chars.map((ch, i) => {
        const key = chars.length - i; // keyed from the right so columns persist when the string grows
        return /\d/.test(ch) ? (
          <span key={key} className="roll-col" aria-hidden>
            <span className="roll-strip" style={{ transform: `translateY(${-Number(ch) * 10}%)` }}>
              {DIGITS.map((d) => <span key={d}>{d}</span>)}
            </span>
          </span>
        ) : <span key={key} className="roll-sep" aria-hidden>{ch}</span>;
      })}
    </span>
  );
}

const HEX = '0123456789ABCDEF';

/** Telemetry readout that decodes from random hex into its value, left to right, whenever `run` changes. */
export function Decode({ text, run, motion, className, ms = 420 }: { text: string; run: number; motion: boolean; className?: string; ms?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const latest = useRef(text);
  const busy = useRef(false);
  latest.current = text;
  useLayoutEffect(() => { if (!busy.current && ref.current) ref.current.textContent = text; }, [text]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!motion || !run) { el.textContent = latest.current; return; }
    const t0 = performance.now();
    let raf = 0;
    busy.current = true;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      const t = latest.current;
      const fixed = Math.floor(p * p * t.length * 1.05);
      el.textContent = [...t].map((c, i) => (i < fixed || /[\s:·./-]/.test(c) ? c : HEX[(Math.random() * 16) | 0])).join('');
      if (p < 1) raf = requestAnimationFrame(step);
      else { busy.current = false; el.textContent = latest.current; }
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); busy.current = false; if (ref.current) ref.current.textContent = latest.current; };
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps
  return <span ref={ref} className={className} aria-label={text} />;
}

/** 1px glow pulse on press for any `.lk` element inside (WAAPI on its ::before ring). */
export function lockPulse(e: PointerEvent<HTMLElement>, motion: boolean) {
  const el = (e.target as HTMLElement).closest<HTMLElement>('.lk');
  if (!el || (el as HTMLButtonElement).disabled) return;
  const keyframes = motion
    ? [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.08, 1.3)' }]
    : [{ opacity: 1 }, { opacity: 0 }];
  try { el.animate(keyframes, { duration: motion ? 380 : 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', pseudoElement: '::before' }); } catch { /* older engines */ }
}

/** Fire `cb` once each time `active` turns true (used to replay the boot sequence on tab open). */
export function useRising(active: boolean, cb: () => void) {
  const prev = useRef(false);
  useEffect(() => { if (active && !prev.current) cb(); prev.current = active; }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Flash a cell amber when its value changes (recalculated times). Color only, so it survives reduced motion. */
export function Flash({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(value);
  useEffect(() => {
    if (prev.current === value) return;
    prev.current = value;
    ref.current?.animate([{ color: 'var(--amber)', offset: 0 }], { duration: 900, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
  }, [value]);
  return <span ref={ref} className={className}>{value}</span>;
}
