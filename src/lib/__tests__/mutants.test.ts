// Blind-spot pass B3: each test here kills faults the mutation run (Stryker, 2026-11-16) planted and the older tests let
// through. Grouped by what the user would see go wrong.
/* eslint-disable @typescript-eslint/no-require-imports -- the store and the day clock are loaded fresh, after their fakes */
import { readFileSync } from 'fs';
import { join } from 'path';
import { fromBackup, toBackup } from '../backup';
import { allEntries, quarterPack } from '../csv';
import {
  type Business, byNewest, checkData, checkSettings, DEFAULT_SETTINGS, type Entry, isBusiness, isEntry, isRealDate, MAX_PENCE,
  recents, rememberedCategory, setAside, totals,
} from '../model';
import { renderHook } from '@testing-library/react-native';
import { currentDay, useToday } from '../clock';
import { padDisplay, press, textToPence } from '../money';
import { fmtMonth, inDays, quarterOf } from '../taxyear';
import { fixture } from './fixtures/golden-data';

jest.mock('../db', () => jest.requireActual('../db.ts'));
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
};

const entry = (o: Partial<Entry>): Entry => ({
  id: 'e', businessId: 'b1', flow: 'out', amount: 100, date: '2026-05-01', category: 'se.repairs', title: 'x', note: '',
  createdAt: 1, updatedAt: 1, ...o,
});
const biz = (o: Partial<Business>): Business => ({ id: 'b1', name: 'Plumbing', kind: 'self', archived: false, sort: 0, createdAt: 0, ...o });

describe('the exports, cell for cell', () => {
  // Reviewed by hand against SA103F, SA105 and HMRC's MTD field names (see hmrc-oracle.test.ts for the sources): every label,
  // box, field, figure, the row order of the full export, the "=" guard and the quoting of commas and quotes.
  const golden = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'golden-exports.json'), 'utf8'));
  const d = fixture();
  it('a trade\'s quarter pack', () => expect(quarterPack(d, [d.businesses[0]], 2026)).toBe(golden.self));
  it('the UK lets\' quarter pack, both flats together', () => expect(quarterPack(d, [d.businesses[1], d.businesses[2]], 2026)).toBe(golden.lets));
  it('every entry, oldest first, same day in the order added', () => expect(allEntries(d)).toBe(golden.all));
  it('one tax year\'s entries', () => expect(allEntries(d, 2026)).toBe(golden.year));
});

describe('first launch and totals', () => {
  it('a new install starts on the welcome screens, not past them', () => expect(DEFAULT_SETTINGS.onboarded).toBe(false));
  it('totals with no income source picked count every source', () => {
    const es = [entry({ amount: 100 }), entry({ id: 'f', businessId: 'b2', amount: 250 })];
    expect(totals(es, '2026-04-06', '2027-04-05').out).toBe(350);
    expect(totals(es, '2026-04-06', '2027-04-05', 'b2').out).toBe(250);
  });
  it('the screens\' "today" hook gives today\'s date', () => {
    const { result, unmount } = renderHook(() => useToday());
    expect(result.current).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(result.current).toBe(currentDay());
    unmount();
  });
});

describe('lists in the right order', () => {
  it('newest first, and on the same day the one added last first', () => {
    const a = entry({ id: 'a', date: '2026-05-01', createdAt: 1 });
    const b = entry({ id: 'b', date: '2026-05-01', createdAt: 2 });
    const c = entry({ id: 'c', date: '2026-06-01', createdAt: 0 });
    expect([a, c, b].sort(byNewest).map(e => e.id)).toEqual(['c', 'b', 'a']);
    expect([c, b, a].sort(byNewest).map(e => e.id)).toEqual(['c', 'b', 'a']);
    expect(byNewest(a, a)).toBe(0);
  });
});

describe('set-aside on the home screen', () => {
  const bs = [biz({})];
  it('stops at today: an entry dated later in the year is not counted yet', () => {
    const es = [entry({ flow: 'in', category: 'se.turnover', amount: 10000, date: '2026-05-01' }),
      entry({ id: 'f', flow: 'in', category: 'se.turnover', amount: 90000, date: '2026-09-01' })];
    expect(setAside(es, bs, 2026, 25, '2026-06-01')).toBe(2500);
    expect(setAside(es, bs, 2026, 25, '2026-09-01')).toBe(25000); // on the day itself it counts
    expect(setAside(es, bs, 2026, 25)).toBe(25000);
  });
  it('a "today" after the tax year still stops at 5 April', () => {
    const es = [entry({ flow: 'in', category: 'se.turnover', amount: 10000, date: '2026-05-01' }),
      entry({ id: 'n', flow: 'in', category: 'se.turnover', amount: 50000, date: '2027-04-06' })];
    expect(setAside(es, bs, 2026, 20, '2027-05-01')).toBe(2000);
  });
});

describe('repeats and remembered categories', () => {
  it('skips blank descriptions, keeps only the asked-for sources, merges case and spaces, stops at the limit', () => {
    const es = [
      entry({ id: '1', title: 'Screwfix', createdAt: 5 }),
      entry({ id: '2', title: '  screwfix ', createdAt: 4 }),
      entry({ id: '3', title: '   ', createdAt: 9 }),
      entry({ id: '4', title: 'Toolstation', businessId: 'b2', createdAt: 8 }),
      entry({ id: '5', title: 'Wickes', createdAt: 3 }),
      entry({ id: '6', title: 'B&Q', createdAt: 2 }),
    ];
    expect(recents(es).map(s => s.title)).toEqual(['Toolstation', 'Screwfix', 'Wickes', 'B&Q']);
    expect(recents(es, 6, new Set(['b1'])).map(s => s.title)).toEqual(['Screwfix', 'Wickes', 'B&Q']);
    expect(recents(es, 2).map(s => s.title)).toEqual(['Toolstation', 'Screwfix']);
    expect(recents(es, 1)).toHaveLength(1);
  });
  it('"Screwfix" picks the category used last with it, on the same kind of source, matching case and spaces', () => {
    const bs = [biz({}), biz({ id: 'b2', kind: 'property', name: 'Flat' }), biz({ id: 'b3', name: 'Van' })];
    const es = [
      entry({ title: 'Screwfix', category: 'se.repairs', createdAt: 1 }),
      entry({ title: 'screwfix ', category: 'se.office', businessId: 'b3', createdAt: 3 }),
      entry({ title: 'Screwfix', category: 'pr.repairs', businessId: 'b2', createdAt: 9 }),
      entry({ title: 'Screwfix', category: 'se.turnover', flow: 'in', createdAt: 10 }),
      entry({ title: 'Screwfix', category: 'se.other', createdAt: 3 }), // same time as the office one: the first seen stays
      entry({ title: '', category: 'se.travel', createdAt: 20 }), // a blank description never "remembers" anything
      entry({ title: 'Screwfix', category: 'se.travel', businessId: 'gone', createdAt: 30 }), // a source no longer listed
    ];
    expect(rememberedCategory(es, bs, ' SCREWFIX', 'b1', 'out')).toBe('se.office');
    expect(rememberedCategory(es, bs, 'Screwfix', 'b2', 'out')).toBe('pr.repairs');
    expect(rememberedCategory(es, bs, '  ', 'b1', 'out')).toBeNull();
    expect(rememberedCategory(es, bs, '', 'b1', 'out')).toBeNull();
    expect(rememberedCategory(es, bs, 'Wickes', 'b1', 'out')).toBeNull();
    expect(rememberedCategory(es, bs, 'Screwfix', 'gone', 'out')).toBeNull();
  });
});

describe('records read back from storage or a backup', () => {
  it('dates: real ones from 1900 to 2999 only, nothing before or after the digits', () => {
    for (const ok of ['1900-01-01', '2999-12-31', '2026-02-28']) expect(isRealDate(ok)).toBe(true);
    for (const bad of ['1899-12-31', '3000-01-01', 'x2026-01-01', '2026-01-01x', '2026-02-30', 20260101, null]) expect(isRealDate(bad)).toBe(false);
  });
  it('income sources: each damaged field on its own is refused', () => {
    expect(isBusiness(biz({}))).toBe(true);
    for (const bad of [null, 'b', { ...biz({}), id: '' }, { ...biz({}), id: 7 }, { ...biz({}), name: '  ' }, { ...biz({}), name: 3 },
      { ...biz({}), kind: 'shop' }, { ...biz({}), archived: 'no' }, { ...biz({}), sort: '0' }, { ...biz({}), sort: NaN },
      { ...biz({}), createdAt: undefined }]) expect(isBusiness(bad)).toBe(false);
  });
  it('entries: each damaged field on its own is refused, the largest amount the pad can type is kept', () => {
    const kinds = new Map([['b1', 'self' as const]]);
    expect(isEntry(entry({ amount: MAX_PENCE }), kinds)).toBe(true);
    for (const bad of [null, entry({ id: '' }), { ...entry({}), businessId: 1 }, entry({ businessId: 'nope' }), entry({ flow: 'sideways' as never }),
      entry({ amount: 1.5 }), entry({ amount: 0 }), entry({ amount: MAX_PENCE + 1 }), entry({ date: '2026-13-01' }),
      entry({ category: 'pr.repairs' }), entry({ category: 'se.turnover' }), entry({ category: 'zz' }), { ...entry({}), title: 1 },
      { ...entry({}), note: null }, { ...entry({}), createdAt: '1' }, { ...entry({}), updatedAt: Infinity }]) expect(isEntry(bad, kinds)).toBe(false);
  });
  it('settings: odd values are put back and counted; values never saved are not counted', () => {
    expect(checkSettings(undefined)).toEqual({ settings: DEFAULT_SETTINGS, fixed: 0 });
    expect(checkSettings(null)).toEqual({ settings: DEFAULT_SETTINGS, fixed: 0 });
    expect(checkSettings({})).toEqual({ settings: DEFAULT_SETTINGS, fixed: 0 });
    expect(checkSettings({ haptics: undefined }).fixed).toBe(0);
    expect(checkSettings('x').fixed).toBe(1);
    expect(checkSettings([]).fixed).toBe(1);
    expect(checkSettings({ setAsidePct: 0 }).settings.setAsidePct).toBe(0);
    expect(checkSettings({ setAsidePct: 100 }).settings.setAsidePct).toBe(100);
    for (const bad of [-1, 101, '30', NaN]) expect(checkSettings({ setAsidePct: bad })).toEqual({ settings: DEFAULT_SETTINGS, fixed: 1 });
    expect(checkSettings({ packsShared: 0 }).fixed).toBe(0);
    expect(checkSettings({ packsShared: -1 }).fixed).toBe(1);
    expect(checkSettings({ packsShared: 1.5 }).fixed).toBe(1);
  });
  it('a list that is missing is empty; a list that is not a list counts as damaged', () => {
    expect(checkData({})).toEqual({ data: { businesses: [], entries: [], settings: DEFAULT_SETTINGS }, bad: 0 });
    expect(checkData({ businesses: 'x', entries: {} }).bad).toBe(2);
    expect(checkData({ businesses: 'x' }).data.businesses).toEqual([]);
  });
});

describe('the number pad', () => {
  it('only single digits type', () => {
    expect(press('1', '12')).toBe('1');
    expect(press('1', 'a2')).toBe('1');
    expect(press('1', '2a')).toBe('1');
    expect(press('1', '2')).toBe('12');
  });
  it('nothing typed, or only the point, is no money; the display shows £0', () => {
    expect(textToPence('')).toBe(0);
    expect(textToPence('.')).toBe(0);
    expect(textToPence('.5')).toBe(50);
    expect(textToPence('0.05')).toBe(5);
    expect(padDisplay('')).toBe('£0');
    expect(padDisplay('.5')).toBe('£0.5');
    expect(padDisplay('1234567')).toBe('£1,234,567');
  });
});

describe('dates on screen', () => {
  it('each quarter is found from a date inside it, ends included', () => {
    expect(['2026-04-06', '2026-07-05', '2026-07-06', '2026-10-05', '2026-10-06', '2027-01-05', '2027-01-06', '2027-04-05']
      .map(d => quarterOf(d).n)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it('month headings and days left', () => {
    expect(fmtMonth('2026-11-16')).toBe('November 2026');
    expect([0, 1, 2, -1, -3].map(inDays)).toEqual(['today', 'tomorrow', 'in 2 days', '1 day late', '3 days late']);
  });
});

describe('backups that are not quite right', () => {
  const good = () => JSON.parse(toBackup({ ...fixture(), entries: fixture().entries.filter(e => e.businessId !== 'x9') }));
  it('an empty or odd file is "not a Quarterbook backup", not a crash', () => {
    for (const t of ['null', '5', '"x"', JSON.stringify({ ...good(), businesses: undefined }), JSON.stringify({ ...good(), entries: 'x' })]) {
      expect(() => fromBackup(t, '2026-11-16')).toThrow("That file isn't a Quarterbook backup");
    }
  });
  it('the future-dated count reads right for more than one', () => {
    expect(() => fromBackup(JSON.stringify(good()), '2026-04-05')).toThrow(/has 8 entries dated after today \(5 Apr 2026\)/);
    expect(() => fromBackup(JSON.stringify(good()), '2026-10-04')).toThrow(/has 1 entry dated after today/);
  });
});

describe('Undo after deleting an entry', () => {
  type Store = typeof import('../store');
  let store: Store;
  beforeEach(() => { mem.clear(); jest.isolateModules(() => { store = require('../store'); }); });
  it('puts the entry back, on screen and in storage, in its place in the list', () => {
    const b = store.saveBusiness({ name: 'Plumbing', kind: 'self' });
    const add = (title: string, date: string) => store.saveEntry({ businessId: b.id, flow: 'out', amount: 500, date, category: 'se.repairs', title, note: '' });
    add('old', '2026-05-01'); const mid = add('mid', '2026-06-01'); add('new', '2026-07-01');
    store.removeEntry(mid.id);
    store.undoDelete();
    expect(store.getData().entries.map(e => e.title)).toEqual(['new', 'mid', 'old']);
    let again!: Store;
    jest.isolateModules(() => { again = require('../store'); });
    expect(again.getData().entries.map(e => e.title).sort()).toEqual(['mid', 'new', 'old']);
  });
  it('a restore in between drops the Undo, so it cannot bring back an entry from the old book', () => {
    const b = store.saveBusiness({ name: 'Plumbing', kind: 'self' });
    const e = store.saveEntry({ businessId: b.id, flow: 'out', amount: 500, date: '2026-05-01', category: 'se.repairs', title: 'x', note: '' });
    store.removeEntry(e.id);
    store.replaceAllData({ businesses: [], entries: [], settings: { ...DEFAULT_SETTINGS, onboarded: true } });
    store.undoDelete();
    expect(store.getData().entries).toEqual([]);
    expect(store.recentlyDeleted(Date.now())).toBeNull();
  });
});

describe('"today" while the app stays open', () => {
  type Clock = typeof import('../clock');
  let clock: Clock;
  let onApp: ((s: string) => void) | undefined;
  let removed = 0;
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 10, 16, 23, 59, 30)); // local time, 30 s before midnight
    onApp = undefined; removed = 0;
    const RN = require('react-native');
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation((...a: unknown[]) => {
      onApp = a[1] as (s: string) => void; return { remove() { removed++; } };
    });
    jest.isolateModules(() => { clock = require('../clock'); });
  });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  it('moves to the next day just after midnight, without the app being reopened', () => {
    const seen: string[] = [];
    const stop = clock.watchDay(() => seen.push(clock.currentDay()));
    expect(clock.currentDay()).toBe('2026-11-16');
    jest.advanceTimersByTime(29_000);
    expect(seen).toEqual([]);
    jest.advanceTimersByTime(3_000);
    expect(seen).toEqual(['2026-11-17']);
    stop();
  });
  it('checks again when the app comes back to the front, and stops watching when no screen needs it', () => {
    const seen: string[] = [];
    const stop = clock.watchDay(() => seen.push(clock.currentDay()));
    const stop2 = clock.watchDay(() => {});
    const RN = require('react-native');
    expect(RN.AppState.addEventListener).toHaveBeenCalledTimes(1); // one watch on the app, however many screens
    expect(RN.AppState.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    jest.setSystemTime(new Date(2026, 10, 18, 9, 0, 0)); // the phone slept through midnight: no timer ran
    onApp?.('background');
    expect(seen).toEqual([]);
    onApp?.('active');
    expect(seen).toEqual(['2026-11-18']);
    stop();
    expect(removed).toBe(0); // another screen still watches
    stop2();
    expect(removed).toBe(1);
    expect(jest.getTimerCount()).toBe(0); // no midnight timer left running
  });
});
