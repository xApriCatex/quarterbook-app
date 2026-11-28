// The records and the rules that turn them into totals. Pure functions only, so they can be tested on Windows.
import { type BusinessKind, type Category, category, type Flow } from './categories';
import { mileageEntries } from './mileage';
import { addDays, exportYear, quarterOf, quarters, taxYearOf, taxYearRange } from './taxyear';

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
  /** Receipt photo file names in the app's own receipts folder (Pro adds them; anyone keeps them). Absent = none. */
  receipts?: string[];
};

/** One business journey, claimed at HMRC's flat mileage rate (mileage.ts). Distance in tenths of a mile, so 3.4 miles is 34. */
export type Trip = {
  id: string;
  businessId: string;
  date: string;
  tenths: number;
  vehicle: Vehicle;
  purpose: string;
  createdAt: number;
  updatedAt: number;
};
export type Vehicle = 'car' | 'motorcycle';

export type Settings = { onboarded: boolean; setAsidePct: number; haptics: boolean; lastBusinessId: string | null; packsShared: number };
export type Data = { businesses: Business[]; entries: Entry[]; trips: Trip[]; settings: Settings };

export const DEFAULT_SETTINGS: Settings = { onboarded: false, setAsidePct: 25, haptics: true, lastBusinessId: null, packsShared: 0 };

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/**
 * Every money line the totals count: the entries, plus each trip's mileage claim as a travel expense (mileage.ts). Trips
 * count whether or not the user has Pro: Pro only gates adding new ones, never what is already in the book.
 */
const ledgers = new WeakMap<Data, Entry[]>();
export function ledger(d: Data): Entry[] {
  let l = ledgers.get(d);
  if (!l) {
    const claims = mileageEntries(d.trips ?? [], d.businesses);
    l = claims.length ? [...d.entries, ...claims].sort(byNewest) : d.entries;
    ledgers.set(d, l);
  }
  return l;
}

/** Newest first; same day, most recently added first. */
export const byNewest = (a: Entry, b: Entry) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1);

/** `out` is allowable expenses only; `disallowed` (client entertaining) and `credit` (homes' mortgage interest) are kept out of profit. */
export type Totals = {
  in: number; out: number; disallowed: number; credit: number; profit: number; byCategory: Record<string, number>; count: number;
  /** The part of homes' mortgage interest still taken off profit in its tax year (none from 2020-21; see financeCostAllowedPct). */
  creditAllowed: number;
};

/**
 * How much of homes' mortgage interest (per cent) a tax year still takes off profit. HMRC phased the deduction out: all of it up
 * to 2016-17, then 75%, 50% and 25%, and none from 2020-21; the rest earns the basic-rate tax reduction (box 44). QA C4: the
 * year of the payment decides, so an older year's pack is not worked out under today's rule.
 */
export function financeCostAllowedPct(taxYear: number): number {
  if (taxYear <= 2016) return 100;
  return taxYear === 2017 ? 75 : taxYear === 2018 ? 50 : taxYear === 2019 ? 25 : 0;
}

/**
 * Adds up entries between two dates (inclusive). Money HMRC won't allow (client entertaining) is kept out of profit, and so is
 * mortgage interest on homes, which HMRC doesn't deduct (it earns a basic-rate tax reduction instead, within limits, from box 44)
 * beyond the share its tax year still allowed. `byCategory` holds what was paid in each category.
 */
export function totals(entries: Entry[], from: string, to: string, businessId?: string | string[]): Totals {
  const t: Totals = { in: 0, out: 0, disallowed: 0, credit: 0, creditAllowed: 0, profit: 0, byCategory: {}, count: 0 };
  const ids = businessId === undefined ? null : new Set(Array.isArray(businessId) ? businessId : [businessId]);
  const homesInterest = new Map<number, number>(); // per tax year: split once on the year's total, so 1p entries don't round away
  // Codex build-2 read, finding 7: the same tax year's interest before the window, so a window's split is the change in the
  // rounded split of the running total from the start of the year. The quarters then add up to the year to date exactly.
  const homesBefore = new Map<number, number>();
  for (const e of entries) {
    if (ids && !ids.has(e.businessId)) continue;
    if (e.date < from && e.flow !== 'in' && category(e.category)?.credit) {
      const y = taxYearOf(e.date);
      homesBefore.set(y, (homesBefore.get(y) ?? 0) + e.amount);
    }
    if (e.date < from || e.date > to) continue;
    t.count++;
    t.byCategory[e.category] = (t.byCategory[e.category] ?? 0) + e.amount;
    if (e.flow === 'in') t.in += e.amount;
    else if (category(e.category)?.disallowable) t.disallowed += e.amount;
    else if (category(e.category)?.credit) {
      const y = taxYearOf(e.date);
      homesInterest.set(y, (homesInterest.get(y) ?? 0) + e.amount);
    } else t.out += e.amount;
  }
  for (const [y, paid] of homesInterest) {
    const pct = financeCostAllowedPct(y), before = homesBefore.get(y) ?? 0;
    const allowed = Math.round(((before + paid) * pct) / 100) - Math.round((before * pct) / 100);
    t.out += allowed;
    t.creditAllowed += allowed;
    t.credit += paid - allowed;
  }
  t.profit = t.in - t.out;
  return t;
}

/**
 * The figure for a category's own HMRC box. Homes' mortgage interest shows only the tax-reduction part (box 44); the part its
 * tax year still allowed as a cost joins the other loan interest in box 26, so each box has one figure (re-read of QA C4).
 */
export function boxAmount(c: Category, t: Totals): number {
  if (c.credit) return t.credit;
  const own = t.byCategory[c.code] ?? 0;
  return c.code === 'pr.finance' ? own + t.creditAllowed : own;
}

/**
 * What to put aside: the chosen share of profit so far this tax year (a loss counts as nothing). Pass every business,
 * archived ones too: a source you stopped using still made its profit this year. Each trade stands alone, but all UK lets
 * are one property business for HMRC, so a loss on one flat reduces the profit on another.
 */
/**
 * The sources the Quarter screen shows a card for: every one in use, plus any no longer in use that has money in this tax year
 * so far, because set-aside still counts that money and the cards should add up to it.
 */
export function quarterCards(d: Data, todayDate: string): { business: Business; retired: boolean }[] {
  const { start } = taxYearRange(taxYearOf(todayDate));
  const all = ledger(d);
  return d.businesses
    .filter(b => !b.archived || totals(all, start, todayDate, b.id).count > 0)
    .map(b => ({ business: b, retired: b.archived }));
}

export function setAside(entries: Entry[], businesses: Business[], taxYear: number, pct: number, upTo?: string): number {
  const { start, end: yearEnd } = taxYearRange(taxYear);
  const end = upTo && upTo < yearEnd ? upTo : yearEnd; // the home screen stops at today, like its year-to-date cards
  const groups = [...businesses.filter(b => b.kind === 'self').map(b => [b.id]), businesses.filter(b => b.kind === 'property').map(b => b.id)];
  const profit = groups.reduce((sum, ids) => sum + (ids.length ? Math.max(0, totals(entries, start, end, ids).profit) : 0), 0);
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

/**
 * Every figure on the home screen, over one date window: the start of this tax year (or quarter) up to today. A future-dated
 * entry counts nowhere until its day comes, so the cards and the set-aside always add up the same way (rule 41k).
 */
export function homeFigures(d: Data, todayDate: string) {
  const year = taxYearOf(todayDate);
  const yr = taxYearRange(year);
  const q = quarterOf(todayDate);
  const all = ledger(d);
  const cards = quarterCards(d, todayDate).map(c => ({
    ...c,
    year: totals(all, yr.start, todayDate, c.business.id),
    quarter: totals(all, q.start, todayDate, c.business.id),
  }));
  return { year, q, cards, aside: setAside(all, d.businesses, year, d.settings.setAsidePct, todayDate) };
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

/**
 * Rule 43cx: each source's name as a choice (chips), with (2), (3) added to a later source of the same name, so two
 * sources a restored book named alike can be told apart. Counted over the whole book, so every screen labels them alike.
 */
export function choiceNames(bs: Business[]): Map<string, string> {
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const b of bs) {
    const key = b.name.trim().replace(/\s+/g, ' ').toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    out.set(b.id, n > 1 ? `${b.name} (${n})` : b.name);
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
  ys.add(exportYear(todayDate)); // up to 7 May last year's update is still due, so Export must be able to show both
  return [...ys].sort((a, b) => b - a);
}

// ---- checking records read from storage or a backup file ----
// Every screen assumes these shapes (a real date, a known category, whole pence), so anything else is caught on the way in.

export const MAX_PENCE = 999_999_999; // £9,999,999.99, the most the number pad can type

const isText = (v: unknown): v is string => typeof v === 'string';
const isTime = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** The earliest date the app keeps; every date picker stops here too. */
export const MIN_DATE = '1900-01-01';

/** A real calendar date written YYYY-MM-DD (so 2026-02-30 and 2026-13-01 are refused). */
export function isRealDate(v: unknown): v is string {
  return isText(v) && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= MIN_DATE && v <= '2999-12-31' && addDays(v, 0) === v;
}

export function isBusiness(b: unknown): b is Business {
  const o = b as Record<string, unknown>;
  return !!o && typeof o === 'object' && isText(o.id) && !!o.id && isText(o.name) && !!o.name.trim()
    && (o.kind === 'self' || o.kind === 'property') && typeof o.archived === 'boolean' && isTime(o.sort) && isTime(o.createdAt);
}

export function isEntry(e: unknown, kinds: Map<string, BusinessKind>): e is Entry {
  const o = e as Record<string, unknown>;
  if (!o || typeof o !== 'object' || !isText(o.id) || !o.id || !isText(o.businessId)) return false;
  const kind = kinds.get(o.businessId);
  const c = isText(o.category) ? category(o.category) : undefined;
  return !!kind && (o.flow === 'in' || o.flow === 'out') && Number.isInteger(o.amount) && (o.amount as number) > 0
    && (o.amount as number) <= MAX_PENCE && isRealDate(o.date) && !!c && c.kind === kind && c.flow === o.flow
    && isText(o.title) && isText(o.note) && isTime(o.createdAt) && isTime(o.updatedAt) && isReceiptList(o.receipts);
}

/** The most photos one entry keeps. */
export const MAX_RECEIPTS = 4;
/** A receipt file name the app made itself: nothing that could reach outside its own folder. */
export const isReceiptName = (v: unknown): v is string => isText(v) && /^[a-z0-9]{6,40}[.](jpg|png)$/.test(v);
const isReceiptList = (v: unknown) => v === undefined
  || (Array.isArray(v) && v.length <= MAX_RECEIPTS && v.every(isReceiptName) && new Set(v).size === v.length);

/** The longest trip one line can hold: 99,999.9 miles. */
export const MAX_TENTHS = 999_999;

export function isTrip(t: unknown, kinds: Map<string, BusinessKind>): t is Trip {
  const o = t as Record<string, unknown>;
  return !!o && typeof o === 'object' && isText(o.id) && !!o.id && isText(o.businessId) && kinds.has(o.businessId)
    && isRealDate(o.date) && Number.isInteger(o.tenths) && (o.tenths as number) > 0 && (o.tenths as number) <= MAX_TENTHS
    && (o.vehicle === 'car' || o.vehicle === 'motorcycle') && isText(o.purpose) && isTime(o.createdAt) && isTime(o.updatedAt);
}

/** Settings with anything odd put back to its default. */
export function cleanSettings(s: unknown): Settings {
  return checkSettings(s).settings;
}

/** Settings with anything odd put back to its default, and how many stored values that took. A value that was never
 *  saved is simply the default; one that was saved but makes no sense counts, so the "couldn't be read" bar says so. */
export function checkSettings(s: unknown): { settings: Settings; fixed: number } {
  const o = (s && typeof s === 'object' && !Array.isArray(s) ? s : {}) as Record<string, unknown>;
  let fixed = s !== undefined && s !== null && (typeof s !== 'object' || Array.isArray(s)) ? 1 : 0;
  const pick = <T>(key: string, ok: (v: unknown) => v is T, fallback: T): T => {
    if (!(key in o) || o[key] === undefined) return fallback;
    if (ok(o[key])) return o[key];
    fixed++;
    return fallback;
  };
  const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
  const isPct = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
  const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
  const isId = (v: unknown): v is string | null => v === null || isText(v);
  return {
    settings: {
      onboarded: pick('onboarded', isBool, DEFAULT_SETTINGS.onboarded),
      setAsidePct: pick('setAsidePct', isPct, DEFAULT_SETTINGS.setAsidePct),
      haptics: pick('haptics', isBool, DEFAULT_SETTINGS.haptics),
      lastBusinessId: pick('lastBusinessId', isId, null),
      packsShared: pick('packsShared', isCount, 0),
    },
    fixed,
  };
}

/** Splits what was read into the records the app can use and a count of the ones it can't. Duplicate ids keep the first. */
export function checkData(raw: unknown): { data: Data; bad: number } {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  let bad = 0;
  const seen = new Set<string>();
  const keep = <T extends { id: string }>(list: unknown, ok: (x: unknown) => x is T): T[] => {
    if (list === undefined) return [];
    if (!Array.isArray(list)) { bad++; return []; }
    const out: T[] = [];
    for (const x of list) {
      if (ok(x) && !seen.has(x.id)) { seen.add(x.id); out.push(x); } else bad++;
    }
    return out;
  };
  const businesses = keep(o.businesses, isBusiness);
  const kinds = new Map(businesses.map(b => [b.id, b.kind]));
  // An empty photo list is the same as none, so a save and a reload read back alike.
  const entries = keep(o.entries, (e): e is Entry => isEntry(e, kinds)).map(e => (e.receipts && !e.receipts.length ? withoutReceipts(e) : e));
  const trips = keep(o.trips, (t): t is Trip => isTrip(t, kinds));
  const { settings, fixed } = checkSettings(o.settings);
  return { data: { businesses, entries, trips, settings }, bad: bad + fixed };
}

export function withoutReceipts(e: Entry): Entry {
  const { receipts: _gone, ...rest } = e;
  return rest;
}
