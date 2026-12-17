// The phone's SQLite file: an open or upgrade that fails at launch must reach the store's recovery path (rule 41a), not crash;
// saves and Delete everything really reach SQLite (rule 42b), and Delete everything leaves nothing readable behind, even when
// the file was locked while the app started (rule 42i).
/* eslint-disable @typescript-eslint/no-require-imports -- each test needs a fresh store over a fresh fake SQLite, which only require() inside isolateModules gives */

/** Shared with the fake below, so every test reads the fake's state as it is now (rule 42b), not a copy made at load. */
const mockSql = {
  failOpen: true, opens: 0, busy: false, failTidy: false, version: 1,
  log: [] as string[],
  tables: new Map<string, Map<string, Record<string, unknown>>>(),
};

/** A small in-memory SQLite: an already-upgraded book that keeps the rows written to it and logs every statement. */
jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => {
    mockSql.opens++;
    if (mockSql.failOpen) throw new Error('SQLITE_CANTOPEN');
    const table = (n: string) => {
      if (!mockSql.tables.has(n)) mockSql.tables.set(n, new Map());
      return mockSql.tables.get(n)!;
    };
    const busy = () => { if (mockSql.busy) throw new Error('SQLITE_BUSY: database is locked'); };
    return {
      getFirstSync: () => ({ user_version: mockSql.version }),
      getAllSync: (sql: string) => {
        mockSql.log.push(sql); busy();
        return [...table(/FROM (\w+)/.exec(sql)![1]).values()];
      },
      runSync: (sql: string, ...args: unknown[]) => {
        mockSql.log.push(sql); busy();
        const params = Array.isArray(args[0]) ? args[0] : args;
        let m: RegExpExecArray | null;
        if ((m = /^INSERT OR REPLACE INTO (\w+) \(([^)]*)\)/.exec(sql))) {
          const row = Object.fromEntries(m[2].split(', ').map((c, i) => [c, params[i]]));
          table(m[1]).set(String(row.id ?? row.key), row);
        } else if ((m = /^DELETE FROM (\w+) WHERE (?:id|key) = \?$/.exec(sql))) table(m[1]).delete(String(params[0]));
        else if ((m = /^DELETE FROM (\w+)$/.exec(sql))) table(m[1]).clear();
      },
      execSync: (sql: string) => {
        mockSql.log.push(sql);
        if (mockSql.failTidy && (sql === 'VACUUM' || sql.startsWith('PRAGMA wal_checkpoint'))) throw new Error('SQLITE_BUSY');
      },
      withTransactionSync: (fn: () => void) => fn(),
    };
  },
}));

type Store = typeof import('../store');

function launch(): Store {
  let store!: Store;
  jest.isolateModules(() => { store = require('../store'); });
  return store;
}
const rows = (t: string) => mockSql.tables.get(t)?.size ?? 0;

beforeEach(() => {
  Object.assign(mockSql, { failOpen: true, opens: 0, busy: false, failTidy: false, version: 1, log: [] });
  mockSql.tables.clear();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('rule 41a on the phone: a database that will not open', () => {
  it('launch survives, shows the empty stand-in and refuses saves instead of crashing at import', () => {
    let store!: Store;
    expect(() => { store = launch(); }).not.toThrow();
    expect(mockSql.opens).toBeGreaterThan(0); // the open was tried inside the guarded read
    expect(store.getData().businesses).toEqual([]);
    expect(() => store.saveBusiness({ name: 'Plumbing', kind: 'self' })).toThrow(store.READ_FAILED);
    expect(rows('business')).toBe(0);
  });

  it('Try again opens the database afresh once it can be opened', () => {
    const store = launch();
    expect(store.retryRead()).toBe(false);
    mockSql.failOpen = false;
    expect(store.retryRead()).toBe(true);
    expect(() => store.setSetting('haptics', false)).toThrow(store.READ_BACK); // refused once: worked out on the stand-in
    expect(() => store.setSetting('haptics', false)).not.toThrow();
    expect(mockSql.tables.get('setting')?.get('haptics')?.value).toBe('false'); // really written to SQLite
  });
});

/** A phone with one income source and one entry saved in SQLite. */
function seeded() {
  mockSql.failOpen = false;
  const store = launch();
  const b = store.saveBusiness({ name: 'Plumbing', kind: 'self' });
  store.saveEntry({ businessId: b.id, flow: 'in', amount: 12000, date: '2026-11-07', category: 'se.turnover', title: 'Boiler', note: '' });
  return store;
}

describe('rule 42b: saves reach SQLite', () => {
  it('an entry saved is a row in SQLite, and a fresh launch reads it back', () => {
    seeded();
    expect(rows('business')).toBe(1);
    expect(rows('entry')).toBe(1);
    expect(launch().getData().entries.map(e => e.title)).toEqual(['Boiler']);
  });
});

describe('rule 42i on the phone: Delete everything', () => {
  it('deletes every row and overwrites, rebuilds and empties the file\'s leftovers (free pages, write-ahead log)', () => {
    const store = seeded();
    mockSql.log = [];
    store.deleteEverything();
    expect(rows('business') + rows('entry')).toBe(0);
    expect(mockSql.log).toEqual(expect.arrayContaining(['PRAGMA secure_delete = ON', 'VACUUM', 'PRAGMA wal_checkpoint(TRUNCATE)']));
    expect(mockSql.log.indexOf('PRAGMA secure_delete = ON')).toBeLessThan(mockSql.log.indexOf('DELETE FROM entry'));
    expect(launch().getData().entries).toEqual([]);
  });

  it('a file still busy when tidying up does not undo or fail the delete', () => {
    const store = seeded();
    mockSql.failTidy = true;
    expect(() => store.deleteEverything()).not.toThrow();
    expect(rows('entry')).toBe(0);
  });

  it('43dz: Try again completes an owed scrub without requiring a restart or another Delete everything', () => {
    const store = seeded();
    mockSql.failTidy = true;
    store.deleteEverything();
    mockSql.failTidy = false;
    expect(store.retryRead()).toBe(true);
    expect(rows('meta')).toBe(0);
    expect(rows('entry')).toBe(0);
  });

  it('42w: a scrub the file was too busy for is noted on the file and finished at the next launch', () => {
    const store = seeded();
    mockSql.failTidy = true;
    store.deleteEverything();
    expect(rows('meta')).toBe(1); // owed, noted before anything was deleted
    mockSql.failTidy = false;
    mockSql.log = [];
    expect(launch().getData().entries).toEqual([]); // the app is closed and opened again
    expect(mockSql.log).toEqual(expect.arrayContaining(['PRAGMA secure_delete = ON', 'VACUUM', 'PRAGMA wal_checkpoint(TRUNCATE)']));
    expect(rows('meta')).toBe(0); // done: not repeated at every launch
  });

  it('42w: the scrub is noted before the delete, so an app closed halfway still finishes it', () => {
    const store = seeded();
    mockSql.log = [];
    store.deleteEverything();
    const noted = mockSql.log.findIndex(l => l.startsWith('INSERT OR REPLACE INTO meta'));
    expect(noted).toBeGreaterThanOrEqual(0);
    expect(noted).toBeLessThan(mockSql.log.indexOf('DELETE FROM entry'));
  });

  it('42w: an ordinary launch does not rebuild the file', () => {
    seeded();
    mockSql.log = [];
    launch().getData();
    expect(mockSql.log).not.toContain('VACUUM');
  });

  it('with the saved file locked while the app started (read held open), Delete everything refuses, then deletes all once free', () => {
    seeded();
    mockSql.busy = true; // another reader holds the file
    const store = launch();
    expect(store.getData().entries).toEqual([]); // the stand-in, not the real book
    expect(() => store.deleteEverything()).toThrow(store.READ_FAILED); // nothing done on the stand-in
    expect(rows('entry')).toBe(1);
    mockSql.busy = false; // the read finishes
    expect(() => store.deleteEverything()).toThrow(store.READ_BACK); // the real book is back: asked to tap again
    expect(rows('entry')).toBe(1);
    store.deleteEverything();
    expect(rows('entry') + rows('business')).toBe(0);
    expect(launch().getData().entries).toEqual([]); // the reset holds after the next start
  });
});

describe('rule 42r on the phone: a restore reopens exactly as restored', () => {
  it('every record and setting written to SQLite by a restore is read back at the next launch, with nothing repaired', () => {
    const { fromBackup, toBackup } = jest.requireActual('../backup') as typeof import('../backup');
    const store = seeded();
    const backup: import('../model').Data = {
      trips: [],
      businesses: [
        { id: 'b1', name: 'Plumbing', kind: 'self', archived: false, sort: 0, createdAt: 1.5 },
        { id: 'b2', name: 'Flat 2', kind: 'property', archived: true, sort: 1, createdAt: 2 },
      ],
      entries: [
        { id: 'e1', businessId: 'b1', flow: 'in', amount: 999_999_999, date: '1900-01-01', category: 'se.turnover', title: 'A "quoted"\nline', note: '', createdAt: 1, updatedAt: 2 },
        { id: 'e2', businessId: 'b2', flow: 'in', amount: 1, date: '2026-11-07', category: 'pr.rent', title: '', note: 'n', createdAt: 3, updatedAt: 3 },
      ],
      settings: { onboarded: true, setAsidePct: 0, haptics: false, lastBusinessId: 'b2', packsShared: 3 },
    };
    const restored = fromBackup(toBackup(backup), '2026-11-07');
    store.replaceAllData(restored);
    const again = launch();
    expect(again.unreadableAtStart()).toBe(0);
    const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(again.getData().entries)).toEqual(byId(restored.entries));
    expect(byId(again.getData().businesses)).toEqual(byId(restored.businesses));
    expect(again.getData().settings).toEqual(restored.settings);
  });
});

describe('the Pro upgrade on a phone that already has records', () => {
  it('a book from before Pro (version 2) gets only the receipts column and the mileage table, and its records are kept', () => {
    mockSql.failOpen = false;
    mockSql.version = 2;
    mockSql.tables.set('business', new Map([['b1', { id: 'b1', name: 'Plumbing', kind: 'self', archived: 0, sort: 0, created_at: 1 }]]));
    const store = launch();
    expect(store.getData().businesses.map(b => b.name)).toEqual(['Plumbing']);
    expect(store.getData().trips).toEqual([]);
    const ran = mockSql.log.filter(l => /CREATE TABLE|ALTER TABLE|user_version =/.test(l));
    expect(ran).toHaveLength(2);
    expect(ran[0]).toMatch(/ALTER TABLE entry ADD COLUMN receipts[\s\S]*CREATE TABLE trip/);
    expect(ran[1]).toBe('PRAGMA user_version = 3');
  });
});

describe('QA C1: a partly readable book never loses the photos of the rows it could not read', () => {
  const entryRow = (id: string, amount: number, receipts: string | null) => ({ id, business_id: 'b1', flow: 'out', amount,
    date: '2026-11-07', category: 'se.costOfGoods', title: 'Parts', note: '', created_at: 1, updated_at: 1, receipts });
  const seedRows = (bad: Record<string, unknown>) => {
    mockSql.failOpen = false;
    mockSql.tables.set('business', new Map([['b1', { id: 'b1', name: 'Plumbing', kind: 'self', archived: 0, sort: 0, created_at: 1 }]]));
    mockSql.tables.set('entry', new Map([['e1', entryRow('e1', 500, '["good12345.jpg"]')], ['e2', bad]]));
  };

  it('a row kept out of the screens (an amount of zero) still keeps its photo out of the sweep', () => {
    seedRows(entryRow('e2', 0, '["kept12345.jpg"]'));
    const store = launch();
    expect(store.getData().entries.map(e => e.id)).toEqual(['e1']);
    expect(store.unreadableAtStart()).toBe(1);
    expect([...store.receiptsInUse()!].sort()).toEqual(['good12345.jpg', 'kept12345.jpg']);
  });

  // Codex 1.0.1 read: one damaged row blocks ordinary saves (so they never overwrite it), but a confirmed restore replaces
  // the whole book, as it could in 1.0; after it, saves work again.
  it('a confirmed restore replaces a book with a damaged row, and ordinary saves work after it', () => {
    seedRows(entryRow('e2', 0, null));
    const store = launch();
    expect(store.unreadableAtStart()).toBe(1);
    expect(() => store.setSetting('haptics', false)).toThrow(store.READ_FAILED);
    const backup = { trips: [], settings: { ...store.getData().settings }, businesses: store.getData().businesses,
      entries: [{ id: 'r1', businessId: 'b1', flow: 'in' as const, amount: 100, date: '2026-11-07', category: 'se.turnover', title: '', note: '', createdAt: 1, updatedAt: 1 }] };
    store.replaceAllData(backup);
    expect([...mockSql.tables.get('entry')!.keys()]).toEqual(['r1']);
    store.setSetting('haptics', false);
    expect(launch().unreadableAtStart()).toBe(0);
  });

  it('a photo list that cannot be read at all stops the sweep (null), instead of guessing which photos are unused', () => {
    seedRows(entryRow('e2', 500, '{not a list'));
    expect(launch().receiptsInUse()).toBeNull();
  });

  it('43bp: an empty receipt column is damaged while a released NULL column is valid', () => {
    seedRows(entryRow('e2', 500, null));
    expect(launch().unreadableAtStart()).toBe(0);
    seedRows(entryRow('e2', 500, ''));
    const store = launch();
    expect(store.getData().entries.map(e => e.id)).toEqual(['e1']);
    expect(store.unreadableAtStart()).toBe(1);
    expect(store.receiptsInUse()).toBeNull();
  });

  it('QA re-read R2: a damaged name inside a readable photo list also stops the sweep', () => {
    for (const list of ['[""]', '["kept12345.jpg",""]', '["Kept 12345.JPG"]', '["../x/kept12345.jpg"]', '[7]']) {
      seedRows(entryRow('e2', 500, list));
      expect(launch().receiptsInUse()).toBeNull();
    }
  });
});

describe('43db: a NUL character typed or pasted in', () => {
  it('is dropped before SQLite sees it, so nothing after it is cut off and the row reads back whole', () => {
    const store = seeded();
    const b = store.getData().businesses[0];
    store.saveEntry({ businessId: b.id, flow: 'out', amount: 500, date: '2026-11-07', category: 'se.repairs', title: 'Screw\u0000fix', note: 'a\u0000b' });
    const stored = [...mockSql.tables.get('entry')!.values()].flatMap(r => Object.values(r)).filter(v => typeof v === 'string');
    expect(stored.some(v => (v as string).includes('\u0000'))).toBe(false);
    expect(launch().getData().entries.map(e => e.title)).toContain('Screwfix');
  });
});
