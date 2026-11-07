// UK tax years and MTD quarters. Dates are 'YYYY-MM-DD' strings throughout: tax dates have no time of day or time zone.
// Standard update periods (HMRC end-to-end service guide): 6 Apr-5 Jul, 6 Jul-5 Oct, 6 Oct-5 Jan, 6 Jan-5 Apr,
// each update due one month and two days after the period ends (7 Aug, 7 Nov, 7 Feb, 7 May). Updates are cumulative from 6 April.

export type Quarter = { n: 1 | 2 | 3 | 4; start: string; end: string; due: string };

const p2 = (n: number) => String(n).padStart(2, '0');
export const ymd = (y: number, m: number, d: number) => `${y}-${p2(m)}-${p2(d)}`;

/** Today's date on this phone, as YYYY-MM-DD. */
export function today(now = new Date()): string {
  return ymd(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

// The phone's date picker speaks in Date objects; these two are the only crossing points.
/** Picker value for a stored day: that day at 12:00 local time, so no DST shift or time-zone change can move it a day. */
export function toPickerDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // JS months count from 0
}

/** The calendar day the user picked (local time), as YYYY-MM-DD. */
export function fromPickerDate(t: Date): string {
  return ymd(t.getFullYear(), t.getMonth() + 1, t.getDate()); // JS months count from 0
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

export function daysBetween(from: string, to: string): number {
  const ms = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}

/** The tax year a date falls in, named by the year it starts: 2026 means 6 Apr 2026 to 5 Apr 2027. */
export function taxYearOf(date: string): number {
  const y = Number(date.slice(0, 4));
  return date.slice(5) >= '04-06' ? y : y - 1;
}

export function taxYearLabel(start: number): string {
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export function taxYearRange(start: number): { start: string; end: string } {
  return { start: ymd(start, 4, 6), end: ymd(start + 1, 4, 5) };
}

export function quarters(start: number): Quarter[] {
  return [
    { n: 1, start: ymd(start, 4, 6), end: ymd(start, 7, 5), due: ymd(start, 8, 7) },
    { n: 2, start: ymd(start, 7, 6), end: ymd(start, 10, 5), due: ymd(start, 11, 7) },
    { n: 3, start: ymd(start, 10, 6), end: ymd(start + 1, 1, 5), due: ymd(start + 1, 2, 7) },
    { n: 4, start: ymd(start + 1, 1, 6), end: ymd(start + 1, 4, 5), due: ymd(start + 1, 5, 7) },
  ];
}

export function quarterOf(date: string): Quarter {
  return quarters(taxYearOf(date)).find(q => date >= q.start && date <= q.end)!;
}

/** The next update still to send: the latest quarter that has ended and isn't yet past its deadline, else the current one. */
export function nextUpdate(date: string): Quarter {
  const y = taxYearOf(date);
  const all = [...quarters(y - 1), ...quarters(y)];
  return all.find(q => q.end < date && date <= q.due) ?? quarterOf(date);
}

/** The tax year the Export screen opens on: the one whose next update is still to send (so up to 7 May, last year's). */
export function exportYear(date: string): number {
  return taxYearOf(nextUpdate(date).start);
}

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const weekdayDayMonth = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthYear = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const asUtc = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };

export const fmtDayMonth = (s: string) => dayMonth.format(asUtc(s));
export const fmtDate = (s: string) => dayMonthYear.format(asUtc(s));
export const fmtWeekday = (s: string) => weekdayDayMonth.format(asUtc(s));
export const fmtMonth = (s: string) => monthYear.format(asUtc(s));

/** "6 Jul – 5 Oct 2026" */
export function fmtRange(start: string, end: string): string {
  return `${fmtDayMonth(start)} – ${fmtDate(end)}`;
}

/** "Today", "Yesterday", or "Mon 3 Oct". */
export function fmtRelative(date: string, now: string): string {
  const d = daysBetween(date, now);
  return d === 0 ? 'Today' : d === 1 ? 'Yesterday' : fmtWeekday(date);
}

export function inDays(n: number): string {
  return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : n === -1 ? '1 day late' : `${-n} days late`;
}
