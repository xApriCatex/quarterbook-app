// The store and the preview's storage together: a save that fails changes nothing, a restore that fails half-way leaves every
// record and setting as it was, and damaged stored data is kept aside instead of being overwritten.
/* eslint-disable @typescript-eslint/no-require-imports -- each test needs a fresh copy of the store, which only require() inside isolateModules gives */
import { readFileSync } from 'fs';
import { join } from 'path';
import ts from 'typescript';

import type { Data } from '../model';

// Run the store on the browser preview's storage (the jest preset would otherwise pick the phone's SQLite file).
jest.mock('../db', () => jest.requireActual('../db.ts'));
// These tests are about saving, not paying: Pro is on so a second income source can be added. The Pro gates have their own tests (pro-gates.test.ts).
jest.mock('../pro', () => ({ ...jest.requireActual('../pro-common'), isPro: () => true }));

const KEY = 'quarterbook.v1';
const RESCUE = 'quarterbook.v1.unreadable';
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** A localStorage that can be told to fail every write from the Nth one on (a full disk). */
class FakeStorage {
  items = new Map<string, string>();
  writes = 0;
  failFrom = Infinity;
  getItem(k: string) { return this.items.has(k) ? this.items.get(k)! : null; }
  setItem(k: string, v: string) {
    this.writes++;
    if (this.writes >= this.failFrom) throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    this.items.set(k, String(v));
  }
  removeItem(k: string) { this.items.delete(k); }
}

let ls: FakeStorage;
type Store = typeof import('../store');
type Db = typeof import('../db');

/** A fresh app start over the given stored text. */
function start(stored?: string): { store: Store; db: Db } {
  ls = new FakeStorage();
  if (stored !== undefined) ls.items.set(KEY, stored);
  (globalThis as { localStorage?: unknown }).localStorage = ls;
  let store!: Store, db!: Db;
  jest.isolateModules(() => {
    db = require('../db');
    store = require('../store');
  });
  return { store, db };
}

const good = (): Data => {
  const { fromBackup } = jest.requireActual('../backup');
  return fromBackup(fixture('good-backup.json'));
};
const snapshot = (s: Store) => JSON.parse(JSON.stringify(s.getData()));
const saved = () => JSON.parse(ls.getItem(KEY)!);
const input = { businessId: 'b1', flow: 'out' as const, amount: 1250, date: '2026-11-07', category: 'se.repairs', title: 'Screwfix', note: '' };

test('43di: only commit replaces the in-memory book', () => {
  const source = ts.createSourceFile('store.ts', readFileSync(join(__dirname, '../store.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
  const writers: string[] = [];
  const walk = (node: ts.Node, scope = '') => {
    const name = ts.isFunctionDeclaration(node) ? node.name?.text ?? '' : scope;
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && node.left.getText(source) === 'data') writers.push(name);
    ts.forEachChild(node, child => walk(child, name));
  };
  walk(source);
  expect(writers).toEqual(['commit']);
});

beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

test('the good fixture loads as stored, every field', () => {
  const d = good();
  const { store, db } = start(JSON.stringify(d));
  expect(db.loadProblem()).toBe(0);
  expect([...store.getData().entries].sort((a, b) => a.id.localeCompare(b.id))).toEqual(d.entries);
  expect(store.getData().businesses).toEqual(d.businesses);
  expect(store.getData().settings).toEqual(d.settings);
});

test('a save on a full disk says so in plain words and changes nothing, in memory or stored', () => {
  const { store } = start(JSON.stringify(good()));
  const before = snapshot(store);
  const stored = ls.getItem(KEY);
  ls.failFrom = 1;
  expect(() => store.saveEntry(input)).toThrow(store.SAVE_FAILED);
  expect(() => store.saveBusiness({ name: 'Cafe', kind: 'self' })).toThrow('no room left');
  expect(() => store.setSetting('setAsidePct', 40)).toThrow('Nothing was changed');
  expect(() => store.removeEntry('e1')).toThrow('Nothing was changed');
  expect(snapshot(store)).toEqual(before);
  expect(ls.getItem(KEY)).toBe(stored);
});

test('a restore that fails half-way leaves every record and every setting (onboarded too) as it was', () => {
  const { store } = start();
  store.saveBusiness({ name: 'Cafe', kind: 'self' });
  store.setSetting('onboarded', true);
  store.setSetting('setAsidePct', 30);
  store.setSetting('haptics', false);
  const before = snapshot(store);
  const stored = ls.getItem(KEY);
  ls.failFrom = ls.writes + 1;
  expect(() => store.replaceAllData(good())).toThrow(store.SAVE_FAILED);
  expect(snapshot(store)).toEqual(before);
  expect(store.getData().settings).toEqual({ onboarded: true, setAsidePct: 30, haptics: false, lastBusinessId: null, packsShared: 0 });
  expect(ls.getItem(KEY)).toBe(stored);
  // and with room again, the same restore goes through whole
  ls.failFrom = Infinity;
  store.replaceAllData(good());
  expect(saved().entries).toHaveLength(4);
  expect(saved().settings.setAsidePct).toBe(35);
});

test('delete everything that fails keeps the book', () => {
  const { store } = start(JSON.stringify(good()));
  ls.failFrom = 1;
  expect(() => store.deleteEverything()).toThrow(store.SAVE_FAILED);
  expect(store.getData().entries).toHaveLength(4);
  expect(saved().entries).toHaveLength(4);
});

test('a failed undo keeps the deleted entry ready to undo again', () => {
  const { store } = start(JSON.stringify(good()));
  store.removeEntry('e1');
  ls.failFrom = ls.writes + 1;
  expect(() => store.undoDelete()).toThrow(store.SAVE_FAILED);
  expect(store.recentlyDeleted(Date.now())?.entry.id).toBe('e1');
  ls.failFrom = Infinity;
  store.undoDelete();
  expect(saved().entries.map((e: { id: string }) => e.id)).toContain('e1');
  expect(store.recentlyDeleted(Date.now())).toBeNull();
});

test('the entry is saved even when remembering its source for next time fails', () => {
  const { store } = start(JSON.stringify(good()));
  ls.failFrom = ls.writes + 2; // the entry write works, the lastBusinessId write fails
  const e = store.saveEntry(input);
  expect(saved().entries.map((x: { id: string }) => x.id)).toContain(e.id);
  expect(store.getData().entries.find(x => x.id === e.id)).toEqual(e);
});

test('damaged stored data: good rows shown, a copy kept aside, and ordinary saves are refused', () => {
  const d = good();
  const broken = { ...d, entries: [...d.entries, { ...d.entries[0], id: 'bad', amount: '12.50' }, { ...d.entries[1], id: 'bad2', date: '2027-02-30' }] };
  const text = JSON.stringify(broken);
  const { store, db } = start(text);
  expect(db.loadProblem()).toBe(2);
  expect(store.unreadableAtStart()).toBe(2);
  expect(store.getData().entries.map(e => e.id).sort()).toEqual(['e1', 'e2', 'e3', 'e4']);
  expect(ls.getItem(RESCUE)).toBe(text);
  expect(() => store.saveEntry(input)).toThrow(store.READ_FAILED);
  expect(ls.getItem(RESCUE)).toBe(text);
});

test('43bp/43dt: zero bytes are unreadable and ordinary saves cannot replace damaged rows', () => {
  const empty = start('');
  expect(empty.db.loadProblem()).toBe(1);
  expect(() => empty.store.setSetting('haptics', false)).toThrow(/open your saved records/);
  expect(ls.getItem(KEY)).toBe('');
  const d = good();
  const raw = JSON.stringify({ ...d, entries: [...d.entries, false] });
  const damaged = start(raw);
  expect(damaged.store.getData().entries).toHaveLength(d.entries.length);
  expect(() => damaged.store.setSetting('haptics', false)).toThrow(/open your saved records/);
  expect(ls.getItem(KEY)).toBe(raw);
  damaged.store.deleteEverything();
  expect(saved().entries).toEqual([]);
});

test('43bp: a side read that finds the minimum saved book damaged cannot overwrite it during a save', () => {
  const { store } = start(JSON.stringify(good()));
  ls.items.set(KEY, '[');
  expect(() => store.setSetting('haptics', false)).toThrow();
  expect(ls.getItem(KEY)).toBe('[');
});

test('43bp: a wrong-shaped browser book is unreadable and the original pre-mileage format remains readable', () => {
  const broken = start('{}');
  expect(broken.db.loadProblem()).toBe(1);
  expect(broken.store.receiptsInUse()).toBeNull();
  const { trips: _olderFormat, ...known } = good();
  const older = start(JSON.stringify(known));
  expect(older.db.loadProblem()).toBe(0);
  expect(older.store.getData().entries).toEqual(expect.arrayContaining(known.entries));
});

test.each([1, 2])('43dn/43dt: recovery keeps the good spare and empty primary if step %d fails', failFrom => {
  const { db } = start('');
  const raw = JSON.stringify(good());
  ls.items.set(RESCUE, raw);
  ls.writes = 0;
  ls.failFrom = failFrom;
  expect(db.loadAll().entries).toHaveLength(4);
  expect(ls.getItem(KEY)).toBe('');
  expect(ls.getItem(RESCUE)).toBe(raw);
  ls.failFrom = Infinity;
  expect(db.loadAll().entries).toHaveLength(4);
  expect(ls.getItem(KEY)).toBe(raw);
  expect(ls.getItem(`${RESCUE}.main`)).toBe('');
});

test('43do: pressing an earlier Undo cannot bring back a later deletion', () => {
  const { store } = start(JSON.stringify(good()));
  store.removeEntry('e1');
  const first = store.recentlyDeleted(Date.now())!;
  store.removeEntry('e2');
  const next = store.recentlyDeleted(Date.now())!;
  store.undoDelete(first);
  expect(saved().entries.map((e: { id: string }) => e.id)).not.toContain('e2');
  store.undoDelete(next);
  expect(saved().entries.map((e: { id: string }) => e.id)).toContain('e2');
});

test('43dm/43dw: a replaced row with the same id and timestamp is protected from an old confirmation', () => {
  const { store } = start(JSON.stringify(good()));
  const old = store.getData().entries[0];
  store.replaceAllData({ ...store.getData(), entries: [{ ...old, title: 'Restored' }] });
  expect(() => store.removeEntry(old.id, old)).toThrow(store.CHANGED_SINCE);
  expect(store.getData().entries[0].title).toBe('Restored');
});

test('43dm: a whole-book confirmation cannot delete new data added since the draw', () => {
  const { store } = start(JSON.stringify(good()));
  const drawn = store.getData();
  const entry = store.saveEntry(input);
  expect(() => store.deleteEverything(drawn)).toThrow(store.CHANGED_SINCE);
  expect(store.getData().entries).toContain(entry);
});

test('43dr/43dv: the oldest pending save controls the warning and blocks cleanup and deletion until settled', async () => {
  jest.useFakeTimers();
  try {
    const { store } = start(JSON.stringify(good()));
    const first = store.beginPendingSave();
    await jest.advanceTimersByTimeAsync(2500);
    const second = store.beginPendingSave();
    expect(store.receiptsInUse()).toBeNull();
    expect(() => store.deleteEverything()).toThrow(store.SAVING);
    expect(store.saveTakingTime()).toBe(false);
    await jest.advanceTimersByTimeAsync(500);
    expect(store.saveTakingTime()).toBe(true);
    first();
    expect(store.saveTakingTime()).toBe(false);
    await jest.advanceTimersByTimeAsync(2500);
    expect(store.saveTakingTime()).toBe(true);
    second();
    expect(store.saveTakingTime()).toBe(false);
    expect(store.receiptsInUse()).toBeInstanceOf(Set);
  } finally { jest.useRealTimers(); }
});

test('43bg: a refused save holds later deletes until Try again checks that the device can save', () => {
  const { store } = start(JSON.stringify(good()));
  ls.failFrom = 1;
  expect(() => store.setSetting('haptics', false)).toThrow(store.SAVE_FAILED);
  ls.failFrom = Infinity;
  expect(() => store.removeEntry('e1')).toThrow(store.SAVE_FAILED);
  expect(store.getData().entries.some(e => e.id === 'e1')).toBe(true);
  expect(store.retryRead()).toBe(true);
  store.removeEntry('e1');
  expect(store.getData().entries.some(e => e.id === 'e1')).toBe(false);
});

test('43dj: Try again requested while a save is running checks storage after that save fails', () => {
  const { store } = start(JSON.stringify(good()));
  const finished = store.beginPendingSave();
  expect(store.retryRead()).toBe(false);
  ls.failFrom = 1;
  expect(() => store.setSetting('haptics', false)).toThrow(store.SAVE_FAILED);
  ls.failFrom = Infinity;
  finished();
  expect(store.receiptsInUse()).toBeInstanceOf(Set);
});

test('stored text that is not JSON at all is kept aside and the book starts empty, with the notice', () => {
  const { store, db } = start('{"businesses":[{"id":"b1"');
  expect(db.loadProblem()).toBe(1);
  expect(store.getData().entries).toEqual([]);
  expect(ls.getItem(RESCUE)).toBe('{"businesses":[{"id":"b1"');
});

test('an older rescue copy is never replaced by a newer one', () => {
  ls = new FakeStorage();
  start('not json');
  const first = ls.getItem(RESCUE);
  ls.items.set(KEY, 'still not json');
  (globalThis as { localStorage?: unknown }).localStorage = ls;
  jest.isolateModules(() => require('../store'));
  expect(ls.getItem(RESCUE)).toBe(first);
});

test('a clean start shows no notice', () => {
  const { store } = start();
  expect(store.unreadableAtStart()).toBe(0);
  expect(ls.getItem(RESCUE)).toBeNull();
});

describe('checklist pass, 2026-11-07', () => {
  test('rule 13: a restore drops the Undo from before it, so the old entry cannot come back into the new book', () => {
    const { store } = start(JSON.stringify(good()));
    store.removeEntry('e1');
    const restored = good();
    store.replaceAllData({ ...restored, entries: restored.entries.filter(e => e.id !== 'e1') }); // a backup made before e1 existed
    expect(store.recentlyDeleted(Date.now())).toBeNull();
    const before = store.getData().entries.length;
    store.undoDelete();
    expect(store.getData().entries).toHaveLength(before);
  });

  test('rule 13: Undo after "delete everything" brings nothing back', () => {
    const { store } = start(JSON.stringify(good()));
    store.removeEntry('e1');
    store.deleteEverything();
    store.undoDelete();
    expect(store.getData().entries).toEqual([]);
    expect(saved().entries).toEqual([]);
  });

  test('rule 29: the message bar reads one selected value that changes on delete, undo and flash', () => {
    const { store } = start(JSON.stringify(good()));
    expect(typeof store.useNotices).toBe('function');
    store.removeEntry('e1');
    store.undoDelete();
    expect(store.recentlyDeleted(Date.now())).toBeNull();
    store.setFlash('Saved');
    expect(store.lastFlash(Date.now())?.text).toBe('Saved');
  });

  test('rule 40y: income source names are trimmed, never blank, and not repeated ignoring case and spacing', () => {
    const { store } = start(JSON.stringify(good()));
    const first = store.getData().businesses[0];
    expect(() => store.saveBusiness({ name: '   ', kind: 'self' })).toThrow('Give the income source a name.');
    expect(() => store.saveBusiness({ name: `  ${first.name.toUpperCase().replace(' ', '   ')} `, kind: 'self' })).toThrow('already have an income source');
    const n = store.getData().businesses.length;
    const b = store.saveBusiness({ name: '  Etsy    shop ', kind: 'self' });
    expect(b.name).toBe('Etsy shop');
    expect(store.getData().businesses).toHaveLength(n + 1);
    expect(store.saveBusiness({ ...b, name: 'ETSY shop' }).name).toBe('ETSY shop'); // renaming itself is fine
  });
});

describe('rule 41a: a read that fails is not "no records yet"', () => {
  /** A storage whose reads throw until told otherwise (a locked or damaged file), holding a real book. */
  function lockedStart() {
    ls = new FakeStorage();
    ls.items.set(KEY, JSON.stringify(good()));
    let locked = true;
    const real = ls.getItem.bind(ls);
    ls.getItem = (k: string) => { if (locked) throw new Error('SQLITE_IOERR'); return real(k); };
    (globalThis as { localStorage?: unknown }).localStorage = ls;
    let store!: Store;
    jest.isolateModules(() => { store = require('../store'); });
    return { store, unlock: () => { locked = false; } };
  }

  it('the app opens with a warning instead of crashing, and saves nothing over the real records', () => {
    const { store } = lockedStart();
    const stored = ls.items.get(KEY);
    expect(store.getData().businesses).toEqual([]);
    expect(() => store.saveBusiness({ name: 'Plumbing', kind: 'self' })).toThrow(store.READ_FAILED);
    expect(() => store.setSetting('onboarded', true)).toThrow(store.READ_FAILED);
    expect(() => store.deleteEverything()).toThrow(store.READ_FAILED);
    expect(ls.items.get(KEY)).toBe(stored);
  });

  it('once the read works, the real records come back and the next save goes through', () => {
    const { store, unlock } = lockedStart();
    expect(store.retryRead()).toBe(false);
    unlock();
    expect(() => store.setSetting('haptics', false)).toThrow(store.READ_BACK); // worked out on the empty stand-in: refused once
    expect(store.getData().businesses.length).toBe(good().businesses.length);
    store.setSetting('haptics', false);
    expect(saved().settings.haptics).toBe(false);
    expect(saved().entries.length).toBe(good().entries.length);
  });
});

describe('rule 41c: the last source in use is protected when the save happens, not only by a hidden button', () => {
  it('two quick "Stop using" taps on two sources leave one in use', () => {
    const { store } = start();
    const a = store.saveBusiness({ name: 'Plumbing', kind: 'self' });
    const b = store.saveBusiness({ name: 'Flat 2', kind: 'property' });
    // both buttons were on screen when the taps landed
    store.saveBusiness({ ...a, archived: true });
    expect(() => store.saveBusiness({ ...b, archived: true })).toThrow(/only income source in use/);
    expect(store.getData().businesses.filter(x => !x.archived).map(x => x.name)).toEqual(['Flat 2']);
    expect(saved().businesses.filter((x: { archived: boolean }) => !x.archived).length).toBe(1);
  });
});

describe('rule 41g: a repaired value is counted, never quietly defaulted', () => {
  it('a stored set-aside of "lots" goes back to the default and the bar says something could not be read', () => {
    const d = good();
    const { store } = start(JSON.stringify({ ...d, settings: { ...d.settings, setAsidePct: 'lots' } }));
    expect(store.getData().settings.setAsidePct).toBe(25);
    expect(store.unreadableAtStart()).toBe(1);
    expect(ls.getItem(RESCUE)).toContain('lots'); // the original kept aside
  });
  it('a setting that was never saved is just the default, not a problem', () => {
    const d = good();
    const { onboarded } = d.settings;
    const { store } = start(JSON.stringify({ ...d, settings: { onboarded } }));
    expect(store.unreadableAtStart()).toBe(0);
  });
  it('an entry with no amount is left out and counted, never shown as £0', () => {
    const d = good();
    const [first, ...rest] = d.entries;
    const { amount: _gone, ...noAmount } = first; void _gone;
    const { store } = start(JSON.stringify({ ...d, entries: [noAmount, ...rest] }));
    expect(store.getData().entries.some(e => e.id === first.id)).toBe(false);
    expect(store.getData().entries.every(e => e.amount > 0)).toBe(true);
    expect(store.unreadableAtStart()).toBe(1);
  });
});

describe('blind-spot passes, 2026-11-16', () => {
  test('42i: Delete everything also removes the copy of damaged data kept aside, and clears the "couldn\'t be read" bar', () => {
    const { store } = start('{"businesses":[{"id":"b1"');
    expect(ls.getItem(RESCUE)).not.toBeNull();
    store.deleteEverything();
    expect(ls.getItem(RESCUE)).toBeNull();
    expect(saved().entries).toEqual([]);
    expect(store.unreadableAtStart()).toBe(0);
    expect(store.useNotices).toBeDefined();
  });

  test('42i: a delete refused because the saved records could not be read changes nothing, the next one deletes all', () => {
    const { store } = start(JSON.stringify(good()));
    const real = ls.getItem;
    ls.getItem = () => { throw new DOMException('SecurityError'); }; // storage locked while the app starts
    let locked!: Store;
    jest.isolateModules(() => { locked = require('../store'); });
    expect(() => locked.deleteEverything()).toThrow(locked.READ_FAILED);
    ls.getItem = real; // released
    expect(() => locked.deleteEverything()).toThrow(locked.READ_BACK); // worked out on the stand-in: told to do it again
    expect(saved().entries.length).toBeGreaterThan(0);
    locked.deleteEverything();
    expect(saved().entries).toEqual([]);
    expect(store.getData).toBeDefined();
  });

  test('B8: the phone clock moved back an hour does not keep "Entry deleted. Undo" or a flash up for ever', () => {
    const { store } = start(JSON.stringify(good()));
    store.removeEntry('e1');
    const at = Date.now();
    expect(store.recentlyDeleted(at + 500)).not.toBeNull();
    expect(store.recentlyDeleted(at - 900)).not.toBeNull(); // the bar's own once-a-second tick can lag
    expect(store.recentlyDeleted(at - 3_600_000)).toBeNull();
    store.setFlash('Saved');
    expect(store.lastFlash(Date.now() - 3_600_000)).toBeNull();
  });
});

test('43dg: a source added after a restore with gaps in the order goes to the end, never between or level with others', () => {
  const d = good();
  const businesses = [
    { id: 'x1', name: 'Alpha', kind: 'self' as const, archived: false, sort: 0, createdAt: 1 },
    { id: 'x2', name: 'Beta', kind: 'self' as const, archived: false, sort: 5, createdAt: 2 },
  ];
  const { store } = start(JSON.stringify({ ...d, businesses, entries: [], trips: [] }));
  const added = store.saveBusiness({ name: 'Gamma', kind: 'self' });
  expect(added.sort).toBeGreaterThan(5);
  expect(store.getData().businesses.map(b => b.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
});
