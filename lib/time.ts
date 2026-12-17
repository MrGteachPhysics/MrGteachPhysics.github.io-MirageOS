export function rel(ms: number, now = Date.now()): string {
  if (!ms) return '—';
  const s = Math.round((now - ms) / 1000);
  const fut = s < 0;
  const a = Math.abs(s);
  const v = a < 60 ? `${a}s` : a < 3600 ? `${Math.round(a / 60)}m` : a < 86400 ? `${Math.round(a / 3600)}h` : `${Math.round(a / 86400)}d`;
  return fut ? `in ${v}` : `${v} ago`;
}

/** Next fire time for simple 5-field crons ("m h * * dow"); null for prose schedules. */
export function nextRun(schedule: string, from = new Date()): Date | null {
  const f = schedule.trim().split(/\s+/);
  if (f.length !== 5) return null;
  const [m, h, dom, mon, dow] = f;
  const num = (x: string) => (/^\d+$/.test(x) ? parseInt(x, 10) : null);
  const mm = num(m), hh = num(h);
  if (mm === null || hh === null || dom !== '*' || mon !== '*') return null;
  const dw = dow === '*' ? null : num(dow);
  for (let d = 0; d < 8; d++) {
    const t = new Date(from);
    t.setDate(t.getDate() + d);
    t.setHours(hh, mm, 0, 0);
    if (t <= from) continue;
    if (dw !== null && t.getDay() !== dw % 7) continue;
    return t;
  }
  return null;
}

export const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export function cronLabel(s: string): string {
  const f = s.trim().split(/\s+/);
  if (f.length !== 5) return s;
  const [m, h, , , dow] = f;
  const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const t = `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
  return dow === '*' ? `DAILY ${t}` : /^\d$/.test(dow) ? `${days[+dow % 7]} ${t}` : s;
}
