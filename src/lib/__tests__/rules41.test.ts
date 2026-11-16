// APP-CHECKLIST 41x/41y: an entry is saved only if the app can read it back. The iPhone's date picker had no earliest
// date, so a date before 1900 could be saved, then dropped as damaged on the next launch and every backup refused.
// Save, then reopen: what was saved opens whole, and what could not be read back is refused before anything changes.
/* eslint-disable @typescript-eslint/no-require-imports -- each start needs a fresh copy of the store, which only require() inside isolateModules gives */
import { readFileSync } from 'fs';
import { join } from 'path';

import type { Data } from '../model';

jest.mock('../db', () => jest.requireActual('../db.ts'));

const KEY = 'quarterbook.v1';
type Store = typeof import('../store');
type Db = typeof import('../db');

class FakeStorage {
  items = new Map<string, string>();
  getItem(k: string) { return this.items.has(k) ? this.items.get(k)! : null; }
  setItem(k: string, v: string) { this.items.set(k, String(v)); }
  removeItem(k: string) { this.items.delete(k); }
}
let ls: FakeStorage;

function start(stored: string): { store: Store; db: Db } {
  ls = new FakeStorage();
  ls.items.set(KEY, stored);
  (globalThis as { localStorage?: unknown }).localStorage = ls;
  let store!: Store, db!: Db;
  jest.isolateModules(() => {
    db = require('../db');
    store = require('../store');
  });
  return { store, db };
}
/** Reopens the app over what is stored now. */
const reopen = () => start(ls.getItem(KEY)!);

const good = (): Data => {
  const { fromBackup } = jest.requireActual('../backup');
  return fromBackup(readFileSync(join(__dirname, 'fixtures', 'good-backup.json'), 'utf8'));
};
const input = { businessId: 'b1', flow: 'out' as const, amount: 1250, date: '2026-11-07', category: 'se.repairs', title: 'Screwfix', note: '' };

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

test('an entry dated before 1900 is refused in plain words, and nothing is stored', () => {
  const { store } = start(JSON.stringify(good()));
  const before = ls.getItem(KEY);
  expect(() => store.saveEntry({ ...input, date: '1899-12-31' })).toThrow(store.BAD_ENTRY);
  expect(ls.getItem(KEY)).toBe(before);
  expect(store.getData().entries.some(e => e.date === '1899-12-31')).toBe(false);
});

test('an amount over the most the pad types, and an edit to a bad date, are refused too', () => {
  const { store } = start(JSON.stringify(good()));
  expect(() => store.saveEntry({ ...input, amount: 1_000_000_000 })).toThrow(store.BAD_ENTRY);
  const e = store.saveEntry(input);
  expect(() => store.saveEntry({ ...input, date: '1850-01-01' }, e.id)).toThrow(store.BAD_ENTRY);
  expect(store.getData().entries.find(x => x.id === e.id)?.date).toBe('2026-11-07');
});

test('save, then reopen: the entries on the edges of the limits open whole, with nothing counted as damaged', () => {
  const { store } = start(JSON.stringify(good()));
  const a = store.saveEntry({ ...input, date: '1900-01-01' });
  const b = store.saveEntry({ ...input, amount: 999_999_999 });
  const { store: again, db } = reopen();
  expect(db.loadProblem()).toBe(0);
  expect(again.getData().entries.find(x => x.id === a.id)).toEqual(a);
  expect(again.getData().entries.find(x => x.id === b.id)).toEqual(b);
});
