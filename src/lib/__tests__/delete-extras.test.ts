// Delete-one and delete-all on entries that hold everything an entry can hold (APP-CHECKLIST 43ap): receipt photos
// (two each), a note, a category, and trips on the same income source. One entry deleted leaves its neighbours'
// photos and fields whole, in memory and in storage, and only its own photos leave the "in use" list the tidy-up
// keeps (once its Undo has gone); Delete everything leaves no entry, trip, source or photo in use.
/* eslint-disable @typescript-eslint/no-require-imports -- a fresh store per test, only require() inside isolateModules gives one */
jest.mock('../db', () => jest.requireActual('../db.ts'));
jest.mock('../pro', () => ({ ...jest.requireActual('../pro-common'), isPro: () => true }));

type Store = typeof import('../store');
const KEY = 'quarterbook.v1';

function start(): { store: Store; saved: () => { entries: { id: string }[]; trips: unknown[]; businesses: unknown[] } } {
  const items = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, String(v)),
    removeItem: (k: string) => void items.delete(k),
  };
  let store!: Store;
  jest.isolateModules(() => { store = require('../store'); });
  return { store, saved: () => JSON.parse(items.get(KEY)!) };
}

function fullBook(store: Store) {
  const b = store.saveBusiness({ name: 'Plumbing', kind: 'self' });
  const e = [1, 2, 3].map(i => store.saveEntry({
    businessId: b.id, flow: 'out', amount: 1000 * i, date: `2026-11-0${i}`, category: 'se.repairs', title: `Shop ${i}`,
    note: `note ${i}`, receipts: [`r${i}aaaaaaa.jpg`, `r${i}bbbbbbb.jpg`],
  }));
  const t = [1, 2].map(i => store.saveTrip({ businessId: b.id, date: `2026-11-0${i}`, tenths: 100 * i, purpose: `Job ${i}`, vehicle: 'car' }));
  return { b, e, t };
}

const byId = (l: unknown[]) => [...(l as { id: string }[])].sort((a, b) => a.id.localeCompare(b.id));

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

test('one entry deleted: its neighbours keep every field and photo, and only its photos stop being in use', () => {
  const { store, saved } = start();
  const { e, t } = fullBook(store);
  const before = JSON.parse(JSON.stringify(store.getData()));
  store.removeEntry(e[1].id);
  const now = store.getData();
  const stored = saved();
  for (const book of [now, stored]) {
    expect(book.entries.map(x => x.id).sort()).toEqual([e[0].id, e[2].id].sort());
    for (const keep of [e[0].id, e[2].id]) {
      expect(book.entries.find(x => x.id === keep)).toEqual(before.entries.find((x: { id: string }) => x.id === keep));
    }
    expect(byId(book.trips)).toEqual(byId(before.trips)); // storage keeps its own order
    expect(book.businesses).toEqual(before.businesses);
  }
  expect(t).toHaveLength(2);
  // While its Undo is on screen its photos stay; after that only the neighbours' photos are in use.
  expect([...store.receiptsInUse()!].sort()).toEqual(['r1aaaaaaa.jpg', 'r1bbbbbbb.jpg', 'r2aaaaaaa.jpg', 'r2bbbbbbb.jpg', 'r3aaaaaaa.jpg', 'r3bbbbbbb.jpg']);
  expect([...store.receiptsInUse(Date.now() + 60_000)!].sort()).toEqual(['r1aaaaaaa.jpg', 'r1bbbbbbb.jpg', 'r3aaaaaaa.jpg', 'r3bbbbbbb.jpg']);
});

test('Delete everything: no entry, trip, income source or photo in use is left, in memory or in storage', () => {
  const { store, saved } = start();
  fullBook(store);
  store.removeEntry(store.getData().entries[0].id); // an Undo still on screen must not keep its photos either
  store.deleteEverything();
  for (const book of [store.getData(), saved()]) {
    expect(book.entries).toEqual([]);
    expect(book.trips).toEqual([]);
    expect(book.businesses).toEqual([]);
  }
  expect([...store.receiptsInUse()!]).toEqual([]);
  expect(store.recentlyDeleted(Date.now())).toBeNull();
});
