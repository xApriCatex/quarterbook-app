// The records and the rules that turn them into totals. Pure functions only, so they can be tested on Windows.
import { type BusinessKind, category, type Flow } from './categories';
import { quarters, taxYearOf, taxYearRange } from './taxyear';

export type Business = { id: string; name: string; kind: BusinessKind; archived: boolean; sort: number; createdAt: number };

export type Entry = {
  id: string;
  businessId: string;
  flow: Flow;
  amount: number; // pence, always positive; flow says which way it went
  date: string; // YYYY-MM-DD
  category: string; // a code from categories.ts
  title: string; // "Screwfix", "Uber week 32"
  note: string;
  createdAt: number;
  updatedAt: number;
};

export type Settings = { onboarded: boolean; setAsidePct: number; haptics: boolean; lastBusinessId: string | null };
export type Data = { businesses: Business[]; entries: Entry[]; settings: Settings };

export const DEFAULT_SETTINGS: Settings = { onboarded: false, setAsidePct: 25, haptics: true, lastBusinessId: null };

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Newest first; same day, most recently added first. */
export const byNewest = (a: Entry, b: Entry) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1);

export type Totals = { in: number; out: number; disallowed: number; profit: number; byCategory: Record<string, number>; count: number };

/** Adds up entries between two dates (inclusive). Money HMRC won't allow (client entertaining) is kept out of profit. */
export function totals(entries: Entry[], from: string, to: string, businessId?: string | string[]): Totals {
  const t: Totals = { in: 0, out: 0, disallowed: 0, profit: 0, byCategory: {}, count: 0 };
  const ids = businessId === undefined ? null : new Set(Array.isArray(businessId) ? businessId : [businessId]);
  for (const e of entries) {
    if (e.date < from || e.date > to || (ids && !ids.has(e.businessId))) continue;
    t.count++;
    t.byCategory[e.category] = (t.byCategory[e.category] ?? 0) + e.amount;
    if (e.flow === 'in') t.in += e.amount;
    else if (category(e.category)?.disallowable) t.disallowed += e.amount;
    else t.out += e.amount;
  }
  t.profit = t.in - t.out;
  return t;
}

/** What to put aside: the chosen share of profit so far this tax year, across all businesses (a loss counts as nothing). */
export function setAside(entries: Entry[], businesses: Business[], taxYear: number, pct: number): number {
  const { start, end } = taxYearRange(taxYear);
  const profit = businesses.reduce((sum, b) => sum + Math.max(0, totals(entries, start, end, b.id).profit), 0);
  return Math.round((profit * pct) / 100);
}

/** Quarter by quarter and tax year to date, for one business (or all UK lets together): the figures a bridging tool sends to HMRC. */
export function quarterTotals(entries: Entry[], businessId: string | string[], taxYear: number) {
  const qs = quarters(taxYear);
  return qs.map(q => ({
    q,
    quarter: totals(entries, q.start, q.end, businessId),
    toDate: totals(entries, qs[0].start, q.end, businessId),
  }));
}

export type Suggestion = { title: string; category: string; flow: Flow; businessId: string };

/** The last few different things logged, for one-tap repeats (title + category + business + direction). */
export function recents(entries: Entry[], limit = 6, businessIds?: Set<string>): Suggestion[] {
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  for (const e of [...entries].sort((a, b) => b.createdAt - a.createdAt)) {
    if (!e.title.trim() || (businessIds && !businessIds.has(e.businessId))) continue;
    const key = `${e.businessId}|${e.flow}|${e.title.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: e.title.trim(), category: e.category, flow: e.flow, businessId: e.businessId });
    if (out.length >= limit) break;
  }
  return out;
}

/** The category last used with this description for this kind of business ("Screwfix" -> repairs), if any. */
export function rememberedCategory(entries: Entry[], businesses: Business[], title: string, businessId: string, flow: Flow): string | null {
  const t = title.trim().toLowerCase();
  if (!t) return null;
  const kind = businesses.find(b => b.id === businessId)?.kind;
  let best: Entry | null = null;
  for (const e of entries) {
    if (e.flow !== flow || e.title.trim().toLowerCase() !== t) continue;
    if (businesses.find(b => b.id === e.businessId)?.kind !== kind) continue;
    if (!best || e.createdAt > best.createdAt) best = e;
  }
  return best?.category ?? null;
}

/** Tax years that have entries, plus the current one, newest first. */
export function taxYearsWithData(entries: Entry[], todayDate: string): number[] {
  const ys = new Set(entries.map(e => taxYearOf(e.date)));
  ys.add(taxYearOf(todayDate));
  return [...ys].sort((a, b) => b - a);
}
