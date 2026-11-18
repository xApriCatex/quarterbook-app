/* eslint-disable @typescript-eslint/no-require-imports -- each test loads a fresh store over the same real SQLite file */
// APP-CHECKLIST 43ak on the phone's own storage (db.native.ts against a real SQLite file): a restore or a Delete
// everything that the disk refuses part-way leaves every record exactly as it was, says "Couldn't save", and the
// same action works once the disk takes writes again. The other test file's stand-in SQLite cannot roll back, so
// only a real one can prove this.
import type { Data } from '../model';

jest.mock('expo-sqlite', () => require('../../../test-support/fake-expo-sqlite'));

type Store = typeof import('../store');
type Fake = { reset(): void; raw(file: string): { exec(sql: string): void; close(): void } };
const fake = (): Fake => require('expo-sqlite').__fake;

function launch(): Store {
  let store!: Store;
  jest.isolateModules(() => { store = require('../store'); });
  return store;
}

const book = (): Data => ({
  trips: [],
  businesses: [{ id: 'b1', name: 'Plumbing', kind: 'self', archived: false, sort: 0, createdAt: 1 }],
  entries: [
    { id: 'e1', businessId: 'b1', flow: 'in', amount: 25000, date: '2026-10-01', category: 'se.turnover', title: 'Mrs Patel', note: '', createdAt: 1, updatedAt: 1 },
    { id: 'e2', businessId: 'b1', flow: 'out', amount: 1250, date: '2026-10-02', category: 'se.costOfGoods', title: 'Screwfix', note: 'pipe', createdAt: 2, updatedAt: 2 },
  ],
  settings: { onboarded: true, setAsidePct: 25, haptics: true, lastBusinessId: 'b1', packsShared: 1 },
});
const other = (): Data => ({
  trips: [],
  businesses: [{ id: 'b9', name: 'Flat 2', kind: 'property', archived: false, sort: 0, createdAt: 5 }],
  entries: [{ id: 'e9', businessId: 'b9', flow: 'in', amount: 90000, date: '2026-10-05', category: 'pr.rent', title: 'Rent', note: '', createdAt: 5, updatedAt: 5 }],
  settings: { onboarded: true, setAsidePct: 20, haptics: false, lastBusinessId: 'b9', packsShared: 0 },
});

const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
const shape = (d: Data) => ({ b: byId(d.businesses), e: byId(d.entries), s: d.settings });

function block(sql: string) {
  const raw = fake().raw('quarterbook.db');
  raw.exec(sql);
  raw.close();
}
const unblock = () => block('DROP TRIGGER IF EXISTS robot_block');

beforeEach(() => {
  fake().reset();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

// Each refusal lands at a different step: after the old rows are deleted, half-way through the new ones, at the end.
describe.each([
  ['the first new entry', 'BEFORE INSERT ON entry'],
  ['the last setting', "BEFORE INSERT ON setting WHEN NEW.key = 'packsShared'"],
  ['the new income source', 'BEFORE INSERT ON business'],
])('43ak: a restore refused at %s', (_, when) => {
  it('keeps every record exactly, says so, and the same restore works once there is room', () => {
    const first = launch();
    first.replaceAllData(book());
    const before = shape(first.getData());
    block(`CREATE TRIGGER robot_block ${when} BEGIN SELECT RAISE(FAIL, 'disk full (test)'); END`);

    expect(() => first.replaceAllData(other())).toThrow(/Couldn't save/);
    expect(shape(first.getData())).toEqual(before); // the screens did not move
    expect(shape(launch().getData())).toEqual(before); // and the file holds the old book, whole

    unblock();
    const again = launch();
    again.replaceAllData(other());
    expect(shape(launch().getData())).toEqual(shape(other()));
  });
});

it('43ak: a Delete everything the disk refuses part-way deletes nothing, then deletes all once it can', () => {
  const first = launch();
  first.replaceAllData(book());
  const before = shape(first.getData());
  block("CREATE TRIGGER robot_block BEFORE DELETE ON setting BEGIN SELECT RAISE(FAIL, 'disk full (test)'); END");

  expect(() => first.deleteEverything()).toThrow(/Couldn't save/);
  expect(shape(first.getData())).toEqual(before);
  expect(shape(launch().getData())).toEqual(before);

  unblock();
  const again = launch();
  again.deleteEverything();
  const after = launch().getData();
  expect(after.entries).toEqual([]);
  expect(after.businesses).toEqual([]);
});
