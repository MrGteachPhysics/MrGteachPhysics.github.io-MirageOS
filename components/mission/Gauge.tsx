'use client';
/* Arc-reactor countdown: concentric telemetry rings around the departure countdown.
 *   outer tick ring (slow, clockwise) · dashed ring (counter-rotating) · progress arc (wake → leave)
 *   segmented inner ring · tension pulse on GO NOW / LATE · one radial sweep on boot.
 * Rings spin only with motion on; the arc, colors and numbers carry the information either way. */
import type { MissionStatus } from '@/lib/transit/schedule';
import { Decode, Roll } from './fx';

const TICKS = Array.from({ length: 72 }, (_, i) => i);

export function Gauge({ status, progress, countdown, sub, boot, motion }: {
  status: MissionStatus;
  progress: number; // 0..1 of the wake→leave window
  countdown: string; // "01:22:10" or "1D 03:22"
  sub: string;
  boot: number;
  motion: boolean;
}) {
  const p = Math.max(0, Math.min(1, progress));
  const tense = status === 'GO NOW' || status === 'LATE';
  return (
    <div className={`gauge st-${status.replace(' ', '-').toLowerCase()}${tense ? ' tense' : ''}`} role="timer" aria-label={`${status}. ${countdown}. ${sub}`}>
      <svg viewBox="-100 -100 200 200" className="gauge-svg" aria-hidden>
        <g className="g-ticks">
          <circle r="96" className="g-ghost" />
          {TICKS.map((i) => {
            const major = i % 6 === 0;
            return <line key={i} x1="0" y1={major ? -87 : -91} x2="0" y2="-95" transform={`rotate(${i * 5})`} className={major ? 'g-tick major' : 'g-tick'} />;
          })}
        </g>
        <circle r="82" className="g-dash" />
        <circle r="72" className="g-track" />
        <circle r="72" pathLength={100} className="g-arc" strokeDasharray="100 100" strokeDashoffset={100 - p * 100} transform="rotate(-90)" />
        <g className="g-head" style={{ transform: `rotate(${p * 360}deg)` }}>
          <circle r="72" className="g-ghost" />
          <path d="M0 -79 L3 -84 L-3 -84 Z" className="g-notch" />
        </g>
        <circle r="60" className="g-seg" />
        <circle r="52" className="g-inner" />
        {tense && <circle r="72" className="g-pulse" />}
        <g className="g-sweep" key={boot}>
          <circle r="96" className="g-ghost" />
          <path d="M0 0 L0 -96 A96 96 0 0 1 48 -83.1 Z" className="g-wedge" />
          <line x1="0" y1="0" x2="0" y2="-96" className="g-beam" />
        </g>
      </svg>
      <div className="gauge-core">
        <Decode className="gauge-status" text={status} run={boot} motion={motion} />
        <Roll value={countdown} className="gauge-count" />
        <span className="gauge-sub mono">{sub}</span>
      </div>
    </div>
  );
}
