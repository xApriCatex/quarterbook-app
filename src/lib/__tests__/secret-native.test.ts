// QA H3/M8 (sweep 2026-11-24): a keychain that refuses a write is never treated as saved. The value goes to a spare file
// that is read first, until a later keychain write succeeds and removes it.
/* eslint-disable @typescript-eslint/no-require-imports -- the phone's keychain code is loaded after its fakes */
type Secret = typeof import('../secret.native');

const mockChain = new Map<string, string>();
const mockFiles = new Map<string, string>();
const mockState = { writes: 'ok' as 'ok' | 'refused', fileFails: false, slow: new Map<string, number>(), readHangs: false, writeHangs: false };
jest.mock('expo-secure-store', () => ({
  getItemAsync: (k: string) => (mockState.readHangs ? new Promise(() => {}) : Promise.resolve(mockChain.get(k) ?? null)),
  setItemAsync: async (k: string, v: string) => {
    if (mockState.writeHangs) await new Promise(() => {});
    if (mockState.slow.has(v)) await new Promise(r => setTimeout(r, mockState.slow.get(v)));
    if (mockState.writes === 'refused') throw new Error('keychain busy');
    mockChain.set(k, v);
  },
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(dir: { uri: string }, name: string) { this.uri = `${dir.uri}/${name}`; }
    get exists() { return mockFiles.has(this.uri); }
    create() { if (mockState.fileFails) throw new Error('disk full'); mockFiles.set(this.uri, ''); }
    writeSync(t: string) { if (mockState.fileFails) throw new Error('disk full'); mockFiles.set(this.uri, t); }
    // Like the real one, write() finishes later: code that reads straight back after it sees the old text.
    async write(t: string) { await Promise.resolve(); this.writeSync(t); }
    textSync() { return mockFiles.get(this.uri) ?? ''; }
    delete() { mockFiles.delete(this.uri); }
    moveSync(to: { uri: string }) { mockFiles.set(to.uri, mockFiles.get(this.uri) ?? ''); mockFiles.delete(this.uri); }
  }
  return { File, Paths: { document: { uri: 'document' } } };
});

let secret!: Secret;
beforeEach(() => {
  mockChain.clear();
  mockFiles.clear();
  Object.assign(mockState, { writes: 'ok', fileFails: false, slow: new Map(), readHangs: false, writeHangs: false });
  jest.useFakeTimers();
  jest.isolateModules(() => { secret = require('../secret.native'); });
});
afterEach(() => jest.useRealTimers());

const settle = async <T>(p: Promise<T>) => { await jest.runAllTimersAsync(); return p; };

describe('the keychain on the phone', () => {
  it('a keychain read that never answers gives up and lets the next write through (Codex build-2 read, finding 3)', async () => {
    mockState.readHangs = true;
    const read = secret.readSecret('applock');
    const write = secret.writeSecret('applock', '0');
    expect(await settle(read)).toBeUndefined(); // could not be read
    mockState.readHangs = false;
    expect(await settle(write)).toBe(true); // Delete everything can turn the lock off
    expect(await settle(secret.readSecret('applock'))).toBe('0');
  });
  it('a keychain write that never answers goes to the spare file instead of waiting for ever', async () => {
    mockState.writeHangs = true;
    expect(await settle(secret.writeSecret('pro', '1'))).toBe(true);
    expect(await settle(secret.readSecret('pro'))).toBe('1');
  });
  it('a value the keychain refuses is kept in the spare file and read back after a restart', async () => {
    mockState.writes = 'refused';
    expect(await settle(secret.writeSecret('pro', '1'))).toBe(true);
    expect(mockChain.has('pro')).toBe(false);
    jest.isolateModules(() => { secret = require('../secret.native'); }); // a new launch
    expect(await settle(secret.readSecret('pro'))).toBe('1');
  });
  it('once the keychain takes a later write, the spare copy goes and the keychain answers again', async () => {
    mockState.writes = 'refused';
    await settle(secret.writeSecret('applock', '1'));
    mockState.writes = 'ok';
    expect(await settle(secret.writeSecret('applock', '0'))).toBe(true);
    expect(mockFiles.size).toBe(0);
    expect(await settle(secret.readSecret('applock'))).toBe('0');
  });
  it('only when the keychain and the spare file both refuse is the write reported as failed', async () => {
    mockState.writes = 'refused';
    mockState.fileFails = true;
    expect(await settle(secret.writeSecret('pro', '1'))).toBe(false);
  });
});

describe('the spare file and the order of writes (re-read)', () => {
  it('43bu: a failed app-lock write leaves the only complete staged spare intact', async () => {
    mockFiles.set('document/.part-secret-applock', '0\n#kept');
    mockState.writes = 'refused';
    mockState.fileFails = true;
    expect(await settle(secret.writeSecret('applock', '1'))).toBe(false);
    expect(await settle(secret.readSecret('applock'))).toBe('0');
    expect([...mockFiles.values()]).toContain('0\n#kept');
  });
  it('an empty or half-written spare left by a crash reads as "couldn\'t read", never as a value', async () => {
    mockChain.set('applock', '1');
    mockFiles.set('document/.secret-applock', '');
    expect(await settle(secret.readSecret('applock'))).toBeUndefined();
    mockFiles.set('document/.secret-applock', '0\n#ke');
    expect(await settle(secret.readSecret('applock'))).toBeUndefined();
  });
  it('a crash between writing the new spare and renaming it still finds the complete new copy', async () => {
    mockFiles.set('document/.part-secret-pro', '1\n#kept');
    expect(await settle(secret.readSecret('pro'))).toBe('1');
  });
  it('a slow earlier write never lands after a later one', async () => {
    mockState.slow.set('1', 500);
    const first = secret.writeSecret('pro', '1');
    const second = secret.writeSecret('pro', '0');
    await settle(Promise.all([first, second]));
    expect(mockChain.get('pro')).toBe('0');
  });
});

describe('43be and 43bq: timestamped purchase copies', () => {
  it('43be: a real cache write whose mocked keychain refuses still reopens Pro offline', async () => {
    type Purchase = { productId: string; purchaseState: string };
    let onPurchase!: (p: Purchase) => Promise<void>;
    let offline = false;
    const open = () => {
      let pro!: typeof import('../pro.native');
      jest.isolateModules(() => {
        jest.doMock('expo-iap', () => ({
          initConnection: async () => true,
          getAvailablePurchases: async () => { if (offline) throw new Error('offline'); return []; },
          fetchProducts: async () => [],
          purchaseUpdatedListener: (f: typeof onPurchase) => { onPurchase = f; return { remove() {} }; },
          purchaseErrorListener: () => ({ remove() {} }),
          finishTransaction: async () => {},
        }));
        jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation(() => ({ remove() {} }));
        pro = require('../pro.native');
      });
      return pro;
    };
    try {
      const first = open();
      await settle(first.startPro());
      mockState.writes = 'refused';
      await settle(onPurchase({ productId: first.SKU, purchaseState: 'purchased' }));
      expect(mockChain.has('pro')).toBe(false);
      offline = true;
      const restarted = open();
      await settle(restarted.startPro());
      expect(restarted.isPro()).toBe(true);
    } finally { jest.dontMock('expo-iap'); }
  });

  it('43bu: a timed-out keychain write cannot land after a newer keychain write', async () => {
    mockState.slow.set('1:10', secret.KEYCHAIN_MS + 2000);
    const first = secret.writePurchaseSecret('1:10');
    await jest.advanceTimersByTimeAsync(secret.KEYCHAIN_MS);
    await expect(first).resolves.toEqual({ saved: true, complete: false });
    const refund = secret.writePurchaseSecret('0:11');
    await jest.advanceTimersByTimeAsync(0);
    await expect(refund).resolves.toEqual({ saved: true, complete: false });
    await jest.advanceTimersByTimeAsync(2000);
    await expect(secret.readPurchaseSecret()).resolves.toBe('0:11');
    await expect(secret.writePurchaseSecret('0:11')).resolves.toEqual({ saved: true, complete: true });
    expect(mockChain.get('pro')).toBe('0:11');
  });

  it.each([['1', '0:5'], ['1:4', '0:5'], ['1:5', '0:5']])('chooses refund over older or equal ownership (%s, %s)', async (old, refund) => {
    mockChain.set('pro', refund);
    mockFiles.set('document/.secret-pro', `${old}\n#kept`);
    expect(await settle(secret.readPurchaseSecret())).toBe(refund);
  });

  it('keeps a purchase in a file after keychain refusal, then reads a newer keychain refund if the file is unavailable for writing', async () => {
    mockState.writes = 'refused';
    expect(await settle(secret.writePurchaseSecret('1:10'))).toEqual({ saved: true, complete: false });
    jest.isolateModules(() => { secret = require('../secret.native'); });
    expect(await settle(secret.readPurchaseSecret())).toBe('1:10');
    mockState.writes = 'ok';
    mockState.fileFails = true;
    expect(await settle(secret.writePurchaseSecret('0:11'))).toEqual({ saved: true, complete: false });
    expect(await settle(secret.readPurchaseSecret())).toBe('0:11');
  });

  it('preserves good and unreadable file bytes when a rewrite fails, and brings existing file copies up to date on retry', async () => {
    mockFiles.set('document/.secret-pro', '1:10\n#kept');
    mockFiles.set('document/.part-secret-pro', '[');
    mockState.writes = 'refused';
    mockState.fileFails = true;
    expect(await settle(secret.writePurchaseSecret('0:11'))).toEqual({ saved: false, complete: false });
    expect([...mockFiles.values()]).toEqual(['1:10\n#kept', '[']);
    mockState.fileFails = false;
    mockState.writes = 'ok';
    mockFiles.set('document/.part-secret-pro', '1:9\n#kept');
    expect(await settle(secret.writePurchaseSecret('0:11'))).toEqual({ saved: true, complete: true });
    expect([...mockFiles.values()]).toEqual(['0:11\n#kept', '0:11\n#kept']);
  });
});

describe('check of the 2026-12-02 rule pass: spare-file guards no earlier test caught', () => {
  it('43bu: a later purchase write never overwrites a purchase copy that cannot be read yet', async () => {
    mockFiles.set('document/.secret-pro', '[');
    expect(await settle(secret.writePurchaseSecret('1:10'))).toEqual({ saved: true, complete: false });
    expect(mockFiles.get('document/.secret-pro')).toBe('[');
    expect(mockFiles.get('document/.part-secret-pro')).toBe('1:10\n#kept');
  });
  it('43bu: a half-written staged spare is never moved over the good spare when the new write then fails', async () => {
    mockFiles.set('document/.secret-applock', '0\n#kept');
    mockFiles.set('document/.part-secret-applock', '[');
    mockState.writes = 'refused';
    mockState.fileFails = true;
    expect(await settle(secret.writeSecret('applock', '1'))).toBe(false);
    expect(mockFiles.get('document/.secret-applock')).toBe('0\n#kept');
    expect(await settle(secret.readSecret('applock'))).toBe('0');
  });
  it('a crash after the new spare was written but before the rename reads the new value, not the old one beside it', async () => {
    mockFiles.set('document/.secret-applock', '0\n#kept');
    mockFiles.set('document/.part-secret-applock', '1\n#kept');
    expect(await settle(secret.readSecret('applock'))).toBe('1');
  });
});
