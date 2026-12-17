// Buying and restoring Pro on the phone, with the App Store (expo-iap) and the keychain stood in by fakes. The same checks
// Plainbill's unlock passed (rules 40a-40d, 41b, 42a, 42w), on Quarterbook's copy. Also the browser preview's pretend store
// and keychain stand-in (rule 42v: the plain files are imported by their full names).
/* eslint-disable @typescript-eslint/no-require-imports -- each test loads a fresh copy of the purchase code */

type Pro = typeof import('../pro.native');

const mockSecrets = new Map<string, string>();
let mockKeychain: 'ok' | 'broken' = 'ok';
let mockWritesRefused = false; // reads work, every write is refused
jest.mock('../secret', () => ({
  readSecret: async (k: string) => (mockKeychain === 'broken' ? undefined : (mockSecrets.get(k) ?? null)),
  writeSecret: async (k: string, v: string) => { if (mockKeychain === 'broken' || mockWritesRefused) return false; mockSecrets.set(k, v); return true; },
  readPurchaseSecret: async () => (mockKeychain === 'broken' ? undefined : (mockSecrets.get('pro') ?? null)),
  writePurchaseSecret: async (v: string) => {
    const saved = mockKeychain !== 'broken' && !mockWritesRefused;
    if (saved) mockSecrets.set('pro', v);
    return { saved, complete: saved };
  },
}));

type P = { productId: string; purchaseState?: string; revocationDateIOS?: number };
const kit = {
  owned: [] as P[],
  checkFails: false,
  connects: true as boolean | 'hangs', // 'hangs': the App Store never answers the first connection
  buyThrows: null as null | { code?: string; message?: string },
  products: [{ id: 'quarterbook.pro', displayPrice: '£19.99' }] as { id: string; displayPrice: string }[] | 'throws',
  errorListenerThrows: false,
  purchaseListeners: 0,
  finished: 0,
  sheets: 0,
  onPurchase: null as null | ((p: P) => Promise<void> | void),
  onError: null as null | ((e: { code: string; message?: string }) => void),
};
const mockIap = {
  ErrorCode: { UserCancelled: 'user-cancelled', DeferredPayment: 'deferred-payment', Pending: 'pending' },
  initConnection: () => (kit.connects === 'hangs' ? new Promise<boolean>(() => {}) : Promise.resolve(kit.connects)),
  getAvailablePurchases: async () => { if (kit.checkFails) throw new Error('offline'); return kit.owned; },
  finishTransaction: async () => { kit.finished++; },
  restorePurchases: async () => {},
  fetchProducts: async () => { if (kit.products === 'throws') throw new Error('offline'); return kit.products; },
  requestPurchase: async () => { kit.sheets++; if (kit.buyThrows) throw kit.buyThrows; },
  purchaseUpdatedListener: (f: (p: P) => void) => { kit.purchaseListeners++; kit.onPurchase = f; return { remove: () => { kit.purchaseListeners--; } }; },
  purchaseErrorListener: (f: (e: { code: string; message?: string }) => void) => {
    if (kit.errorListenerThrows) throw new Error('native module missing');
    kit.onError = f;
    return { remove() {} };
  },
};

let appState: ((s: string) => void)[] = [];
let foreground = 'active';
function load(withStore = true): Pro {
  let pro!: Pro;
  appState = [];
  // The app-state listener is caught on both copies of react-native (the shared one and this load's own): which one the
  // purchase code ends up calling depends on what an earlier test loaded, and a test run alone must see it too.
  const hear = ((_: string, h: (s: string) => void) => { appState.push(h); return { remove() {} }; }) as never;
  const now = (rn: { AppState: object }) => Object.defineProperty(rn.AppState, 'currentState', { get: () => foreground, configurable: true });
  jest.spyOn(require('react-native').AppState, 'addEventListener').mockImplementation(hear);
  now(require('react-native'));
  jest.isolateModules(() => {
    if (withStore) jest.doMock('expo-iap', () => mockIap);
    else jest.doMock('expo-iap', () => { throw new Error('Cannot find native module ExpoIap'); });
    const rn = require('react-native');
    now(rn);
    jest.spyOn(rn.AppState, 'addEventListener').mockImplementation(hear);
    pro = require('../pro.native');
  });
  return pro;
}
const tick = () => new Promise(r => setTimeout(r, 0));
const PRO: P = { productId: 'quarterbook.pro', purchaseState: 'purchased' };

beforeEach(() => {
  mockSecrets.clear();
  mockKeychain = 'ok';
  mockWritesRefused = false;
  Object.assign(kit, { owned: [], checkFails: false, connects: true, buyThrows: null, products: [{ id: 'quarterbook.pro', displayPrice: '£19.99' }],
    errorListenerThrows: false, purchaseListeners: 0, finished: 0, sheets: 0, onPurchase: null, onError: null });
  foreground = 'active';
});
afterEach(() => jest.restoreAllMocks());

describe('Pro on the phone', () => {
  it('a new user is free, and sees the App Store price', async () => {
    const pro = load();
    await pro.startPro();
    expect(pro.isPro()).toBe(false);
    expect(pro._state()).toMatchObject({ status: 'free', price: '£19.99', product: 'ready', error: null });
  });
  it('no price is made up: when the App Store does not answer, the price stays empty', async () => {
    kit.products = 'throws';
    const pro = load();
    await pro.startPro();
    expect(pro._state()).toMatchObject({ price: null, product: 'failed' });
  });
  it('buying: Apple reports the purchase, Pro turns on, the purchase is finished and remembered', async () => {
    const pro = load();
    await pro.startPro();
    await pro.buy();
    expect(pro._state().busy).toBe(true);
    await kit.onPurchase!(PRO);
    expect(pro.isPro()).toBe(true);
    expect(kit.finished).toBe(1);
    await tick();
    expect(mockSecrets.get('pro')).toMatch(/^1:\d+$/);
  });
  it('a purchase of some other product unlocks nothing', async () => {
    const pro = load();
    await pro.startPro();
    await kit.onPurchase!({ productId: 'something.else' });
    expect(pro.isPro()).toBe(false);
  });
  it('cancelling the Apple sheet is not an error and leaves Pro off', async () => {
    kit.buyThrows = { code: 'user-cancelled', message: 'cancelled' };
    const pro = load();
    await pro.startPro();
    await pro.buy();
    expect(pro._state()).toMatchObject({ status: 'free', busy: false, error: null });
  });
  it('a failed purchase says so in words', async () => {
    kit.buyThrows = { code: 'network', message: '' };
    const pro = load();
    await pro.startPro();
    await pro.buy();
    expect(pro._state().error).toMatch(/App Store/);
    expect(pro.isPro()).toBe(false);
  });
  it('Ask to Buy waits for approval and unlocks nothing until Apple reports the purchase', async () => {
    const pro = load();
    await pro.startPro();
    await kit.onPurchase!({ productId: 'quarterbook.pro', purchaseState: 'pending' });
    expect(pro._state().status).toBe('waiting');
    expect(pro.isPro()).toBe(false);
    kit.onError!({ code: 'deferred-payment' });
    expect(pro.isPro()).toBe(false);
    await kit.onPurchase!(PRO);
    expect(pro.isPro()).toBe(true);
  });
  it('a declined Ask to Buy ends the wait: the next check that finds no purchase clears it, and Buy works again (Codex fault 6)', async () => {
    const pro = load();
    await pro.startPro();
    await kit.onPurchase!({ productId: 'quarterbook.pro', purchaseState: 'pending' });
    expect(pro._state().status).toBe('waiting');
    appState.forEach(h => h('active')); // back from the Ask to Buy sheet; Apple lists nothing
    for (let i = 0; i < 50 && pro._state().status === 'waiting'; i++) await tick();
    expect(pro._state()).toMatchObject({ status: 'free', error: null });
    await kit.onPurchase!({ productId: 'quarterbook.pro', purchaseState: 'pending' });
    expect(await pro.restore()).toBe('none'); // Restore answering "none" ends it too
    expect(pro._state()).toMatchObject({ status: 'free', error: null });
    kit.checkFails = true; // no answer from Apple: still waiting
    await kit.onPurchase!({ productId: 'quarterbook.pro', purchaseState: 'pending' });
    appState.forEach(h => h('active'));
    await tick(); await tick();
    expect(pro._state().status).toBe('waiting');
  });
  it('restore finds an earlier purchase on this Apple account', async () => {
    const pro = load();
    await pro.startPro();
    kit.owned = [PRO];
    expect(await pro.restore()).toBe('restored');
    expect(pro.isPro()).toBe(true);
  });
  it('restore says "none" only when Apple answered, and "failed" when it could not be reached', async () => {
    const pro = load();
    await pro.startPro();
    expect(await pro.restore()).toBe('none');
    kit.checkFails = true;
    expect(await pro.restore()).toBe('failed');
    expect(pro.isPro()).toBe(false);
  });
  it('rule 40a: the remembered purchase gives Pro offline from launch, and a dropped connection does not take it away', async () => {
    mockSecrets.set('pro', '1');
    kit.checkFails = true;
    const pro = load();
    await pro.startPro();
    expect(pro.isPro()).toBe(true);
  });
  it('rule 40a: with the store part working, a failed connection (offline) keeps the remembered Pro', async () => {
    mockSecrets.set('pro', '1');
    kit.connects = false;
    const pro = load();
    await pro.startPro();
    expect(pro.isPro()).toBe(true);
  });
  it('rule 42a: a remembered purchase never unlocks a copy of the app without the App Store part (Codex fault 5)', async () => {
    mockSecrets.set('pro', '1');
    const pro = load(false);
    await pro.startPro();
    expect(pro.isPro()).toBe(false);
    expect(pro._state().error).toMatch(/can't reach the App Store/);
  });
  it('rule 42a: a store module whose native half refuses its listeners never keeps a remembered purchase (Codex r2)', async () => {
    mockSecrets.set('pro', '1');
    kit.errorListenerThrows = true;
    const pro = load();
    await pro.startPro();
    expect(pro.isPro()).toBe(false);
    expect(pro._state().error).toMatch(/can't reach the App Store/);
    expect(mockSecrets.get('pro')).toBe('1'); // kept for a proper build of the app
    expect(await pro.restore()).toBe('failed');
    expect(pro._state().error).toMatch(/can't reach the App Store/);
  });
  it('a refund (Apple no longer lists the purchase) turns Pro off and forgets it', async () => {
    mockSecrets.set('pro', '1');
    const pro = load();
    await pro.startPro();
    expect(pro.isPro()).toBe(false);
    await tick();
    expect(mockSecrets.get('pro')).toMatch(/^0:\d+$/);
  });
  it('rule 40z: a purchase approved elsewhere shows when the app comes back to the front', async () => {
    const pro = load();
    await pro.startPro();
    kit.owned = [PRO];
    appState.forEach(h => h('active'));
    await tick(); await tick();
    expect(pro.isPro()).toBe(true);
  });
  it('rule 40b: a keychain that cannot be read says to tap Restore, never silently free', async () => {
    mockKeychain = 'broken';
    kit.checkFails = true;
    const pro = load();
    await pro.startPro();
    expect(pro._state().error).toMatch(/Restore purchase/);
  });
  it('rule 42a: a copy of the app without the App Store part never unlocks, and says so', async () => {
    const pro = load(false);
    await pro.startPro();
    await pro.buy();
    expect(pro.isPro()).toBe(false);
    expect(pro._state().error).toMatch(/can't reach the App Store/);
    expect(await pro.restore()).toBe('failed');
  });
  it('rule 42w: a store that refuses its second listener takes back the first, so a retry never doubles them', async () => {
    kit.errorListenerThrows = true;
    const pro = load();
    await pro.startPro();
    expect(kit.purchaseListeners).toBe(0);
    kit.errorListenerThrows = false;
    await pro.buy();
    expect(kit.purchaseListeners).toBe(1);
  });
  it('43l: Get Pro opens Apple\'s sheet only while the app is in front and Pro is not already on', async () => {
    const pro = load();
    await pro.startPro();
    foreground = 'background';
    await pro.buy();
    expect(kit.sheets).toBe(0);
    expect(pro._state()).toMatchObject({ busy: false, error: null });
    foreground = 'active';
    kit.owned = [PRO];
    await pro.restore();
    await pro.buy();
    expect(kit.sheets).toBe(0);
    kit.owned = [];
    mockSecrets.clear();
    const fresh = load();
    await fresh.startPro();
    await fresh.buy();
    expect(kit.sheets).toBe(1);
  });
  it('two Restore taps at once get the same answer', async () => {
    const pro = load();
    await pro.startPro();
    kit.owned = [PRO];
    const [a, b] = await Promise.all([pro.restore(), pro.restore()]);
    expect([a, b]).toEqual(['restored', 'restored']);
  });
});

describe('the browser preview (pro.ts, secret.ts)', () => {
  it('starts free, "buying" turns Pro on, and restore reports what is true', async () => {
    let pro!: typeof import('../pro.ts');
    jest.isolateModules(() => { pro = require('../pro.ts'); });
    expect(pro.isPro()).toBe(false);
    expect(await pro.restore()).toBe('none');
    await pro.buy();
    expect(pro.isPro()).toBe(true);
    expect(await pro.restore()).toBe('restored');
  });
  it('the keychain stand-in keeps values in the browser storage, and reports a storage that refuses', async () => {
    const mem = new Map<string, string>();
    const g = globalThis as { localStorage?: unknown };
    const before = g.localStorage;
    g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    let secret!: typeof import('../secret.ts');
    jest.isolateModules(() => { secret = jest.requireActual('../secret.ts'); });
    expect(await secret.readSecret('applock')).toBeNull();
    expect(await secret.writeSecret('applock', '1')).toBe(true);
    expect(await secret.readSecret('applock')).toBe('1');
    g.localStorage = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(await secret.readSecret('applock')).toBeUndefined();
    expect(await secret.writeSecret('applock', '1')).toBe(false);
    g.localStorage = before;
  });
});

describe('QA sweep 2026-11-24: purchase answers that arrive late or fail to save', () => {
  const hold = () => {
    let release: ((v: P[]) => void) | undefined;
    const real = mockIap.getAvailablePurchases;
    mockIap.getAvailablePurchases = () => new Promise<P[]>(r => { release = r; });
    return { release: (v: P[]) => release!(v), started: () => !!release, restore: () => { mockIap.getAvailablePurchases = real; } };
  };
  it('H3: a purchase the keychain refused to remember is written again at the next check, even one that cannot reach Apple', async () => {
    const pro = load();
    await pro.startPro();
    mockWritesRefused = true;
    kit.owned = [PRO];
    await kit.onPurchase!(PRO);
    await tick();
    expect(pro.isPro()).toBe(true);
    expect(mockSecrets.get('pro')).toBeUndefined();
    mockWritesRefused = false;
    kit.checkFails = true; // offline: this check can't confirm anything itself
    await pro.refresh();
    await tick();
    expect(mockSecrets.get('pro')).toMatch(/^1:\d+$/);
  });
  it('H4: an older "owned" answer that arrives after a newer refund does not turn Pro back on', async () => {
    mockSecrets.set('pro', '1');
    kit.owned = [PRO];
    const pro = load();
    await pro.startPro();
    expect(pro.isPro()).toBe(true);
    const h = hold();
    const older = pro.refresh();
    for (let i = 0; i < 10 && !h.started(); i++) await tick();
    expect(h.started()).toBe(true);
    h.restore();
    kit.owned = []; // refunded
    await pro.refresh();
    expect(pro.isPro()).toBe(false);
    h.release([PRO]);
    await older;
    await tick();
    expect(pro.isPro()).toBe(false);
    expect(mockSecrets.get('pro')).toMatch(/^0:\d+$/);
  });
  it('H5: Restore that finds no purchase also turns off a Pro this account no longer owns, so screen and message agree', async () => {
    mockSecrets.set('pro', '1');
    kit.owned = [PRO];
    const pro = load();
    await pro.startPro();
    expect(pro.isPro()).toBe(true);
    kit.owned = [];
    expect(await pro.restore()).toBe('none');
    expect(pro.isPro()).toBe(false);
    await tick();
    expect(mockSecrets.get('pro')).toMatch(/^0:\d+$/);
  });
  it('M1: the price is asked again on foreground and cleared when the App Store does not answer', async () => {
    const pro = load();
    await pro.startPro();
    expect(pro._state().price).toBe('£19.99');
    kit.products = [{ id: 'quarterbook.pro', displayPrice: '£24.99' }];
    appState.forEach(h => h('active'));
    for (let i = 0; i < 5; i++) await tick();
    expect(pro._state().price).toBe('£24.99');
    kit.products = 'throws';
    await pro.loadPrice();
    expect(pro._state()).toMatchObject({ price: null, product: 'failed' });
    kit.products = [];
    await pro.loadPrice();
    expect(pro._state().price).toBeNull();
    expect(pro._state().product).toBe('failed');
  });
});

describe('purchase answers in any order (re-read of the 2026-11-24 fixes)', () => {
  const holdAll = () => {
    const waits: ((v: P[]) => void)[] = [];
    mockIap.getAvailablePurchases = () => new Promise<P[]>(r => { waits.push(r); });
    return waits;
  };
  const real = mockIap.getAvailablePurchases;
  afterEach(() => { mockIap.getAvailablePurchases = real; });
  const until = async (f: () => boolean) => { for (let i = 0; i < 20 && !f(); i++) await tick(); expect(f()).toBe(true); };

  it('an older "owned" answering first, then the newer refund: Pro ends', async () => {
    mockSecrets.set('pro', '1');
    kit.owned = [PRO];
    const pro = load();
    await pro.startPro();
    const waits = holdAll();
    const older = pro.refresh();
    await until(() => waits.length === 1);
    const newer = pro.refresh();
    await until(() => waits.length === 2);
    waits[0]([PRO]);
    await older;
    waits[1]([]); // refunded
    await newer;
    await tick();
    expect(pro.isPro()).toBe(false);
    expect(mockSecrets.get('pro')).toMatch(/^0:\d+$/);
  });
  it('a refund still ends Pro when Restore could not sync with Apple (and Restore says it failed, not "none")', async () => {
    mockSecrets.set('pro', '1');
    kit.owned = [PRO];
    const pro = load();
    await pro.startPro();
    kit.owned = [];
    const sync = mockIap.restorePurchases;
    mockIap.restorePurchases = async () => { throw new Error('offline'); };
    try {
      expect(await pro.restore()).toBe('failed');
    } finally {
      mockIap.restorePurchases = sync;
    }
    expect(pro.isPro()).toBe(false);
  });
  it('an older "not owned" never ends an Ask to Buy wait that started after it', async () => {
    const pro = load();
    await pro.startPro();
    const waits = holdAll();
    const older = pro.refresh();
    await until(() => waits.length === 1);
    await kit.onPurchase!({ productId: 'quarterbook.pro', purchaseState: 'pending' });
    expect(pro._state().status).toBe('waiting');
    waits[0]([]);
    await older;
    expect(pro._state().status).toBe('waiting');
  });
});

describe('rule sweep 2026-11-25', () => {
  it('43cb: a purchase Apple reports as revoked (refunded) never unlocks Pro, from the listener or a check', async () => {
    const pro = load();
    await pro.startPro();
    const revoked = { ...PRO, revocationDateIOS: 1_790_000_000_000 };
    kit.owned = [revoked];
    await kit.onPurchase!(revoked);
    await tick();
    expect(pro.isPro()).toBe(false);
    expect(await pro.restore()).toBe('none');
    expect(pro.isPro()).toBe(false);
  });
  it('43ch: "couldn\'t check, tap Restore" clears once a later check gets a real answer', async () => {
    mockKeychain = 'broken';
    kit.checkFails = true;
    const pro = load();
    await pro.startPro();
    expect(pro._state().error).toMatch(/Restore purchase/);
    kit.checkFails = false;
    await pro.refresh();
    expect(pro._state()).toMatchObject({ status: 'free', error: null });
  });
});

describe('43bj, 43bq and 43bu: current offer and durable Pro', () => {
  it('refuses an offer replaced between the Buy tap and the native call', async () => {
    const pro = load();
    await pro.startPro();
    const buying = pro.buy();
    await pro.loadPrice();
    await buying;
    expect(kit.sheets).toBe(0);
  });

  it('does not let a late price or late price failure replace a newer storefront', async () => {
    const pro = load();
    await pro.startPro();
    const holds: { resolve: (p: { id: string; displayPrice: string }[]) => void; reject: () => void }[] = [];
    const fetch = jest.spyOn(mockIap, 'fetchProducts').mockImplementation(() => new Promise((resolve, reject) => holds.push({ resolve, reject })));
    const requests = [pro.loadPrice(), pro.loadPrice(), pro.loadPrice()];
    await tick();
    expect(fetch).toHaveBeenCalledTimes(3);
    holds[2].resolve([{ id: PRO.productId, displayPrice: '€24.99' }]);
    await requests[2];
    holds[1].reject();
    holds[0].resolve([{ id: PRO.productId, displayPrice: '£19.99' }]);
    await Promise.all(requests);
    expect(pro._state()).toMatchObject({ price: '€24.99', product: 'ready' });
  });

  it('a newer failed check never cancels an earlier owned answer', async () => {
    const pro = load();
    await pro.startPro();
    let deliver!: (p: P[]) => void;
    jest.spyOn(mockIap, 'getAvailablePurchases')
      .mockImplementationOnce(() => new Promise(resolve => { deliver = resolve; }))
      .mockRejectedValueOnce(new Error('offline'));
    const older = pro.refresh();
    await tick();
    await pro.refresh();
    deliver([PRO]);
    await older;
    expect(pro.isPro()).toBe(true);
  });

  it('43di: seeded delivery interleavings converge on the newest real answer', async () => {
    let seed = 43;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    for (let trial = 0; trial < 8; trial++) {
      kit.owned = [];
      const pro = load();
      await pro.startPro();
      const held: { resolve: (p: P[]) => void; reject: () => void }[] = [];
      const store = jest.spyOn(mockIap, 'getAvailablePurchases').mockImplementation(() => new Promise((resolve, reject) => held.push({ resolve, reject })));
      const checks = Array.from({ length: 5 }, () => pro.refresh());
      await tick();
      expect(held).toHaveLength(5);
      const newest = trial % 2 === 0 ? [PRO] : [];
      const replies = [[PRO], [], null, newest, null];
      const order = [0, 1, 2, 3, 4];
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      try {
        for (const index of order) {
          const reply = replies[index];
          if (reply) held[index].resolve(reply); else held[index].reject();
          await checks[index];
        }
        expect(pro.isPro()).toBe(newest.length > 0);
      } finally { store.mockRestore(); }
    }
  });
  it('hides a previous price as soon as a new fetch starts, refuses a retained Buy action and clears the failed offer', async () => {
    const pro = load();
    await pro.startPro();
    const fetch = jest.spyOn(mockIap, 'fetchProducts').mockRejectedValue(new Error('offline'));
    const loading = pro.loadPrice();
    const during = pro._state();
    await pro.buy();
    await loading;
    const failed = pro._state();
    await pro.buy();
    expect({ during, failed, sheets: kit.sheets, fetches: fetch.mock.calls.length }).toMatchObject({
      during: { price: null, product: 'loading' }, failed: { price: null, product: 'failed' }, sheets: 0, fetches: 2,
    });
  });

  it('does not finish a purchase event or a listed purchase while both copies refuse to save', async () => {
    const pro = load();
    await pro.startPro();
    mockWritesRefused = true;
    await kit.onPurchase!(PRO);
    expect(pro.isPro()).toBe(true);
    kit.owned = [PRO];
    await pro.refresh();
    expect(kit.finished).toBe(0);
    mockWritesRefused = false;
    await pro.refresh();
    expect(kit.finished).toBe(1);
  });

  // Codex 1.0.1 read (43gi) replaced "a refund is written over a copy that could not be read": that "0" beat a buyer's
  // legacy "1" on every later offline launch. The unread copy is left alone, and the refund is recorded once it reads.
  it('leaves a launch copy that could not be read alone on "not owned", and records the refund once it reads', async () => {
    mockSecrets.set('pro', '1');
    mockKeychain = 'broken';
    const pro = load();
    await pro.startPro();
    mockKeychain = 'ok';
    await pro.refresh();
    expect(mockSecrets.get('pro')).toBe('1');
    expect(pro._state().error).toBeNull(); // the App Store answered, so "couldn't check" is not shown
    const next = load();
    await next.startPro();
    expect(next.isPro()).toBe(false);
    expect(mockSecrets.get('pro')).toMatch(/^0:\d+$/);
  });

  it.each([false, true])('rechecks a purchase sheet answer that conflicts with a newer refund (offline %s)', async offline => {
    const pro = load();
    await pro.startPro();
    await pro.buy();
    await pro.refresh();
    const check = jest.spyOn(mockIap, 'getAvailablePurchases');
    kit.checkFails = offline;
    await kit.onPurchase!(PRO);
    expect(check).toHaveBeenCalledTimes(1);
    expect(pro.isPro()).toBe(offline);
    expect(kit.finished).toBe(offline ? 1 : 0);
  });
});

describe('Codex build-2 read, finding 4', () => {
  it('an App Store connection that never answers times out for pricing and Restore, and a fresh offer allows Buy', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      kit.connects = 'hangs';
      const pro = load();
      const tap = pro.loadPrice();
      expect(pro._state().product).toBe('loading');
      await jest.advanceTimersByTimeAsync(pro.CONNECT_MS + 1);
      await tap;
      expect(pro._state()).toMatchObject({ busy: false, product: 'failed', price: null });
      const again = pro.restore();
      await jest.advanceTimersByTimeAsync(pro.CONNECT_MS + 1);
      await expect(again).resolves.toBe('failed');
      expect(pro._state().busy).toBe(false);
      kit.connects = true;
      await pro.loadPrice();
      await pro.buy();
      expect(kit.sheets).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
