// The phone's SQLite file: an open or upgrade that fails at launch must reach the store's recovery path (rule 41a), not crash.
/* eslint-disable @typescript-eslint/no-require-imports -- each test needs a fresh store over a fresh fake SQLite, which only require() inside isolateModules gives */

let mockFailOpen = true;
let mockOpens = 0;

/** A tiny in-memory stand-in for expo-sqlite: an empty, already-upgraded book once opening is allowed. */
jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => {
    mockOpens++;
    if (mockFailOpen) throw new Error('SQLITE_CANTOPEN');
    return {
      getFirstSync: () => ({ user_version: 1 }),
      getAllSync: () => [],
      runSync: () => undefined,
      execSync: () => undefined,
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

beforeEach(() => { mockFailOpen = true; mockOpens = 0; jest.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

describe('rule 41a on the phone: a database that will not open', () => {
  it('launch survives, shows the empty stand-in and refuses saves instead of crashing at import', () => {
    let store!: Store;
    expect(() => { store = launch(); }).not.toThrow();
    expect(mockOpens).toBeGreaterThan(0); // the open was tried inside the guarded read
    expect(store.getData().businesses).toEqual([]);
    expect(() => store.saveBusiness({ name: 'Plumbing', kind: 'self' })).toThrow(store.READ_FAILED);
  });

  it('Try again opens the database afresh once it can be opened', () => {
    const store = launch();
    expect(store.retryRead()).toBe(false);
    mockFailOpen = false;
    expect(store.retryRead()).toBe(true);
    expect(() => store.setSetting('haptics', false)).toThrow(store.READ_BACK); // refused once: worked out on the stand-in
    expect(() => store.setSetting('haptics', false)).not.toThrow();
  });
});
