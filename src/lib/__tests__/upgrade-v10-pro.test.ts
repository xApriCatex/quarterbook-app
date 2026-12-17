// Update proof for 1.0.1 (APP-CHECKLIST 43ez, 43gp): someone who bought Pro on the live 1.0 (build 2) still has Pro after
// the App Store updates them to this version. The 1.0 purchase code is copied word for word from the live build's commit
// (a22910b7) into fixtures/v1.0; it runs first on a fake keychain and a fake documents folder, then this version's code
// opens what it left. The simulator cannot buy, so this is the purchase half of the upgrade run.
/* eslint-disable @typescript-eslint/no-require-imports -- each version's purchase code is loaded fresh after its fakes */

type Pro = typeof import('../pro.native');

const mockChain = new Map<string, string>();
const mockFiles = new Map<string, string>();
const mockKeychain = { refuseWrites: false, readsHang: false };
jest.mock('expo-secure-store', () => ({
  getItemAsync: (k: string) => mockKeychain.readsHang ? new Promise(() => {}) : Promise.resolve(mockChain.get(k) ?? null),
  setItemAsync: async (k: string, v: string) => {
    if (mockKeychain.refuseWrites) throw new Error('keychain busy');
    mockChain.set(k, v);
  },
  deleteItemAsync: async (k: string) => { mockChain.delete(k); },
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(dir: { uri: string }, name: string) { this.uri = `${dir.uri}/${name}`; }
    get exists() { return mockFiles.has(this.uri); }
    create() { mockFiles.set(this.uri, ''); }
    writeSync(t: string) { mockFiles.set(this.uri, t); }
    async write(t: string) { await Promise.resolve(); this.writeSync(t); }
    textSync() { return mockFiles.get(this.uri) ?? ''; }
    delete() { mockFiles.delete(this.uri); }
    moveSync(to: { uri: string }) { mockFiles.set(to.uri, mockFiles.get(this.uri) ?? ''); mockFiles.delete(this.uri); }
  }
  return { File, Paths: { document: { uri: 'document' } } };
});

type P = { productId: string; purchaseState?: string };
const PRO: P = { productId: 'quarterbook.pro', purchaseState: 'purchased' };
type Store = 'owned' | 'not owned' | 'offline' | 'never answers';
const kit = { store: 'owned' as Store, onPurchase: null as null | ((p: P) => Promise<void> | void), holds: [] as Promise<P[]>[] };
const mockIap = {
  ErrorCode: { UserCancelled: 'user-cancelled', DeferredPayment: 'deferred-payment', Pending: 'pending' },
  initConnection: () => kit.store === 'never answers' ? new Promise<boolean>(() => {}) : Promise.resolve(kit.store !== 'offline'),
  getAvailablePurchases: async () => {
    const held = kit.holds.shift();
    if (held) return held;
    if (kit.store === 'offline') throw new Error('offline');
    return kit.store === 'owned' ? [PRO] : [];
  },
  finishTransaction: async () => {},
  restorePurchases: async () => {},
  fetchProducts: async () => [{ id: 'quarterbook.pro', displayPrice: '£19.99' }],
  requestPurchase: async () => {},
  purchaseUpdatedListener: (f: (p: P) => void) => { kit.onPurchase = f; return { remove() {} }; },
  purchaseErrorListener: () => ({ remove() {} }),
};

function load(path: string): Pro {
  let pro!: Pro;
  jest.isolateModules(() => {
    jest.doMock('expo-iap', () => mockIap);
    const rn = require('react-native');
    Object.defineProperty(rn.AppState, 'currentState', { get: () => 'active', configurable: true });
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation((() => ({ remove() {} })) as never);
    pro = require(path);
  });
  return pro;
}
const OLD = './fixtures/v1.0/pro.native';
const NEW = '../pro.native';
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** A person on 1.0 who bought Pro in the app (Apple reported the purchase). */
async function boughtOn10(keychainRefuses = false) {
  kit.store = 'not owned';
  const old = load(OLD);
  await old.startPro();
  expect(old.isPro()).toBe(false);
  mockKeychain.refuseWrites = keychainRefuses;
  kit.store = 'owned';
  await kit.onPurchase!(PRO);
  // 1.0 retries a refused keychain write a few times before it falls back to its spare file.
  await new Promise(r => setTimeout(r, keychainRefuses ? 1500 : 0));
  await flush();
  expect(old.isPro()).toBe(true);
  mockKeychain.refuseWrites = false;
}

beforeEach(() => {
  mockChain.clear();
  mockFiles.clear();
  mockKeychain.refuseWrites = false;
  mockKeychain.readsHang = false;
  kit.onPurchase = null;
  kit.holds = [];
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('Pro bought on 1.0 is still on after the update to 1.0.1', () => {
  it('1.0 remembered the purchase the way the new version reads it', async () => {
    await boughtOn10();
    expect(mockChain.get('pro')).toBe('1');
  });

  it.each<Store>(['owned', 'offline'])('the App Store says %s: Pro is on', async store => {
    await boughtOn10();
    kit.store = store;
    const pro = load(NEW);
    await pro.startPro();
    expect(pro.isPro()).toBe(true);
  });

  it('the App Store never answers: Pro is on from the first moment and stays on', async () => {
    await boughtOn10();
    kit.store = 'never answers';
    jest.useFakeTimers();
    const pro = load(NEW);
    const started = pro.startPro();
    await jest.advanceTimersByTimeAsync(10);
    expect(pro.isPro()).toBe(true);
    await jest.advanceTimersByTimeAsync(60000); // the purchase check and the price each give up after 15 s
    await started;
    expect(pro.isPro()).toBe(true);
  });

  it('1.0 could not write the keychain and kept the purchase in its spare file: Pro is on offline', async () => {
    await boughtOn10(true);
    expect(mockChain.has('pro')).toBe(false);
    expect([...mockFiles.values()]).toContain('1\n#kept');
    kit.store = 'offline';
    const pro = load(NEW);
    await pro.startPro();
    expect(pro.isPro()).toBe(true);
  });

  it('the new version re-stamps the purchase, and a later restart offline still has Pro', async () => {
    await boughtOn10();
    kit.store = 'owned';
    await load(NEW).startPro();
    await flush();
    expect(mockChain.get('pro')).toMatch(/^1:\d+$/);
    kit.store = 'offline';
    const again = load(NEW);
    await again.startPro();
    expect(again.isPro()).toBe(true);
  });

  // Codex 1.0.1 read, finding 1 (43gm): the keychain holding 1.0's "1" does not answer at the first launch after the
  // update and the App Store says "not owned": no "0" may be written that beats the "1" later.
  it('a locked keychain plus a "not owned" answer never overwrites the 1.0 purchase', async () => {
    await boughtOn10();
    mockKeychain.readsHang = true;
    kit.store = 'not owned';
    jest.useFakeTimers();
    const pro = load(NEW);
    const started = pro.startPro();
    await jest.advanceTimersByTimeAsync(60000);
    await started;
    expect(pro.isPro()).toBe(false);
    expect([...mockFiles.values(), ...mockChain.values()].filter(v => v.startsWith('0'))).toEqual([]);
    jest.useRealTimers();
    mockKeychain.readsHang = false;
    kit.store = 'offline';
    const again = load(NEW);
    await again.startPro();
    expect(again.isPro()).toBe(true);
  });

  // Finding 2: 1.0 kept the purchase in its spare file; the keychain is slow, and an early Restore gets "not owned"
  // before the copies are read. The copy arrives late: the App Store is asked again, and with no answer Pro is on.
  it('a purchase read after an early "not owned" is checked again, and stays on when the App Store cannot answer', async () => {
    await boughtOn10(true);
    mockKeychain.readsHang = true;
    kit.store = 'not owned';
    jest.useFakeTimers();
    const pro = load(NEW);
    const started = pro.startPro();
    await jest.advanceTimersByTimeAsync(10);
    expect(await pro.restore()).toBe('none');
    kit.store = 'offline';
    await jest.advanceTimersByTimeAsync(60000);
    await started;
    expect(pro.isPro()).toBe(true);
  });

  it('a purchase read after an early "not owned" is turned off when the App Store says "not owned" again', async () => {
    await boughtOn10(true);
    mockKeychain.readsHang = true;
    kit.store = 'not owned';
    jest.useFakeTimers();
    const pro = load(NEW);
    const started = pro.startPro();
    await jest.advanceTimersByTimeAsync(10);
    await pro.restore();
    await jest.advanceTimersByTimeAsync(60000);
    await started;
    expect(pro.isPro()).toBe(false);
    expect([...mockFiles.values()].some(v => /^0:\d+/.test(v))).toBe(true);
  });

  // Codex re-read (2026-12-17): a foreground check asked before the late copy turned up answers "not owned", before or
  // after the fresh check (offline). It never settles the late copy: the buyer keeps Pro and nothing writes "0".
  it.each(['before', 'after'] as const)('a check asked before the late purchase copy turned up, answering %s the fresh check, never locks the buyer out', async order => {
    await boughtOn10(true);
    mockKeychain.readsHang = true;
    kit.store = 'not owned';
    jest.useFakeTimers();
    const pro = load(NEW);
    const started = pro.startPro();
    await jest.advanceTimersByTimeAsync(10);
    expect(await pro.restore()).toBe('none');
    let answer!: (v: P[]) => void;
    // The foreground check's lookup waits. The fresh check the late copy starts gets no answer: it runs out of time
    // (answering before it) or fails at once with no signal (answering after it).
    const offline = Promise.reject(new Error('offline'));
    offline.catch(() => {});
    kit.holds = [new Promise<P[]>(r => { answer = r; }), order === 'before' ? new Promise<P[]>(() => {}) : offline];
    const foreground = pro.refresh();
    for (let t = 0; t < 60000 && kit.holds.length; t += 250) await jest.advanceTimersByTimeAsync(250);
    expect(kit.holds).toEqual([]); // the keychain read gave up, the spare file's purchase turned up, the fresh check asks
    if (order === 'before') answer([]);
    await jest.advanceTimersByTimeAsync(order === 'before' ? 60000 : 10);
    if (order === 'after') { expect(pro.isPro()).toBe(true); answer([]); }
    await foreground;
    await started;
    await jest.advanceTimersByTimeAsync(10);
    expect(pro.isPro()).toBe(true);
    expect([...mockFiles.values(), ...mockChain.values()].filter(v => v.startsWith('0'))).toEqual([]);
  });

  it('a Restore that says "none found" after the late copy turned up settles it, so it cannot turn Pro on offline later', async () => {
    await boughtOn10(true);
    mockKeychain.readsHang = true;
    kit.store = 'not owned';
    jest.useFakeTimers();
    const pro = load(NEW);
    const started = pro.startPro();
    await jest.advanceTimersByTimeAsync(10);
    expect(await pro.restore()).toBe('none');
    kit.holds = [new Promise<P[]>(() => {})]; // the fresh check started by the late copy never hears back
    await jest.advanceTimersByTimeAsync(9000);
    expect(await pro.restore()).toBe('none');
    kit.store = 'offline';
    await pro.refresh();
    await jest.advanceTimersByTimeAsync(60000);
    void started;
    expect(pro.isPro()).toBe(false);
    expect([...mockFiles.values()].some(v => /^0:\d+/.test(v))).toBe(true);
  });

  it('someone who never bought on 1.0 stays free after the update', async () => {
    kit.store = 'not owned';
    await load(OLD).startPro();
    kit.store = 'offline';
    const pro = load(NEW);
    await pro.startPro();
    expect(pro.isPro()).toBe(false);
  });

  it('a purchase 1.0 recorded as refunded stays off after the update', async () => {
    await boughtOn10();
    kit.store = 'not owned';
    const old = load(OLD);
    await old.startPro();
    await flush();
    expect(mockChain.get('pro')).toBe('0');
    kit.store = 'offline';
    const pro = load(NEW);
    await pro.startPro();
    expect(pro.isPro()).toBe(false);
  });
});
