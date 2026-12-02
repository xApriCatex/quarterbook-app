// Check of the 2026-12-02 rule pass (43be, 43bp): the browser save layer never reports a save that did not happen, and
// never lets a whole-book replace write over stored rows it could not read.
/* eslint-disable @typescript-eslint/no-require-imports -- the save layer is loaded fresh for each storage state */
type Db = typeof import('../db.ts');

const mem = new Map<string, string>();
const fake = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
};
const g = globalThis as { localStorage?: unknown };
const load = () => { let db!: Db; jest.isolateModules(() => { db = require('../db.ts'); }); return db; };
const book = { businesses: [], entries: [], trips: [], settings: {} } as unknown as Parameters<Db['replaceAll']>[0];

beforeEach(() => { mem.clear(); g.localStorage = fake; });
afterAll(() => { g.localStorage = fake; });

test('43be: with no browser storage at all, a save throws instead of quietly doing nothing', () => {
  g.localStorage = undefined;
  const db = load();
  expect(() => db.putSetting('onboarded', true)).toThrow(db.SAVE_FAILED);
  expect(() => db.replaceAll(book)).toThrow(db.SAVE_FAILED);
});

test('43bp: a whole-book replace refuses while the stored book is damaged, and the damaged bytes stay', () => {
  mem.set('quarterbook.v1', '{"businesses":[{"id":1}],"entries":[]}');
  const db = load();
  db.loadAll();
  expect(db.loadProblem()).toBeGreaterThan(0);
  expect(() => db.replaceAll(book)).toThrow();
  expect(mem.get('quarterbook.v1')).toBe('{"businesses":[{"id":1}],"entries":[]}');
});
