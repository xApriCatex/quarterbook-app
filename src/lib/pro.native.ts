// Quarterbook Pro on the phone: one non-consumable purchase through Apple's own sheet (StoreKit 2). No account, no server.
// Assembled from Plainbill's unlock.native.ts (rules 40a-40d, 41b, 42w, 40z) with Dimroom's "store missing" message.
// The phone remembers the purchase in the keychain so Pro works offline from the first frame; StoreKit is the truth.
import type * as IAP from 'expo-iap';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { CHECK_FAILED, NO_STORE, type ProState, type RestoreResult, SKU, STORE_MISSING, WAITING } from './pro-common';
import { readPurchaseSecret, writePurchaseSecret } from './secret';
import { within } from './within';

export { FREE_FOREVER, NEEDS_PRO, PRO_FEATURES, type ProState, type RestoreResult, SKU } from './pro-common';

let iap: typeof IAP | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  iap = require('expo-iap');
} catch {}

let state: ProState = { status: 'checking', price: null, product: 'loading', busy: false, error: null };
const listeners = new Set<() => void>();

function set(next: Partial<ProState>) {
  state = { ...state, ...next };
  listeners.forEach(l => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function usePro() {
  const s = useSyncExternalStore(subscribe, () => state, () => state);
  return { ...s, pro: s.status === 'owned' };
}

/** Tests only: the current state without React. */
export const _state = () => state;

/** Whether this phone has Pro right now. Only 'owned' counts: checking, waiting for approval or no store are all "not yet". */
export function isPro() {
  return state.status === 'owned';
}

/** Pro is on. `byCheck`: the answer of a check (refresh or restore), which is not a new change; Apple reporting a purchase is. */
function grant(byCheck = false) {
  if (!byCheck) changes++;
  set({ status: 'owned', busy: false, error: null });
  return remember('1');
}

// QA H3: a remembered answer the keychain refused is kept here and written again at the next check, so a confirmed
// purchase (or refund) is never treated as saved when it wasn't. (The keychain layer already falls back to a file.)
let cache: string | null | undefined;
let stamp = 0;
let unsaved = false;
async function remember(value: '1' | '0') {
  if (!cache?.startsWith(`${value}:`)) {
    stamp = Math.max(Date.now(), stamp + 1);
    cache = `${value}:${stamp}`;
    unsaved = true;
  }
  if (!unsaved) return true;
  const snapshot = cache;
  const result = await writePurchaseSecret(snapshot);
  if (cache === snapshot && result.complete) unsaved = false;
  return cache === snapshot && result.saved;
}

/** Ask to Buy: the request is with the family organiser. Nothing unlocks until Apple reports the purchase itself. */
function waiting() {
  if (state.status === 'owned') return;
  changes++; // a newer state than any check already asking: an older "not owned" must not end this wait
  set({ status: 'waiting', busy: false, error: WAITING });
}

// Rule 43cb: a purchase Apple reports with a revocation date was refunded or taken back, so it never counts as owned.
const live = (p: object) => !(p as { revocationDateIOS?: number | null }).revocationDateIOS;

const isPending = (code: unknown) => !!iap && (code === iap.ErrorCode.DeferredPayment || code === iap.ErrorCode.Pending);

/** Active transactions on this Apple account, or null when StoreKit could not answer. */
async function purchases() {
  if (!iap) return null;
  try {
    return (await within(iap.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true }), CONNECT_MS))
      .filter(p => p.productId === SKU && p.purchaseState !== 'pending' && live(p));
  } catch {
    return null;
  }
}

async function finish(owned: IAP.Purchase[], saved: Promise<boolean>) {
  if (!await saved || !isPro() || !iap) return;
  for (const purchase of owned) void iap.finishTransaction({ purchase, isConsumable: false }).catch(() => undefined);
}

// Bumped by every paid-access change from outside a check (a purchase reported by Apple, an Ask to Buy wait, a store that
// went missing). A check's own answer never bumps it, so it never invalidates a newer check still asking (re-read H4).
let changes = 0;
// Every check (refresh or restore) gets a number. A check's answer, "owned" or "not owned", counts only if nothing changed
// since it started and no check started after it has already answered: so a late "not owned" never undoes a newer
// "owned" (APP-CHECKLIST rule 41b), and a late "owned" never undoes a newer refund (QA H4).
let checks = 0;
let answered = 0;
const startCheck = () => ({ id: ++checks, at: changes });
function current(c: { id: number; at: number }, answer: boolean | null) {
  if (c.at !== changes || c.id < answered) return false;
  if (answer !== null) answered = c.id; // "couldn't tell" is no answer, so it never outranks an older real one
  return true;
}
// Rule 40b: the keychain could not be read at launch, so "nothing remembered" is not known to be true.
let keychainFailed = false;
// Rule 42a: the store module loaded but its native half refused the first call (the listeners). That is a build without
// the App Store part, so it never unlocks, not even from a remembered purchase. A store that is merely offline is not this.
let nativeBroken = false;
// Codex 1.0.1 read (APP-CHECKLIST 43gm): the remembered purchase was read only after a check had already said "not owned"
// (an early Restore while a slow keychain answered). The next check decides: "owned" or no answer keeps Pro on, a second
// "not owned" records the refund.
let lateCopy = false;
// Only a check started after the copy turned up may settle it (Codex re-read: an older check's "not owned" must not).
let lateAfter = 0;
const lateFor = (c: { id: number }) => lateCopy && c.id > lateAfter;
// A check started before a late paid copy turned up never takes away the Pro that copy turned on (43gm).
const beforeLate = (c: { id: number }) => c.id <= lateAfter;

export async function refresh() {
  const check = startCheck();
  if (unsaved && cache) void remember(cache[0] === '1' ? '1' : '0');
  if (!(await connect())) {
    if (!current(check, null)) return;
    if (lateFor(check) && iap && !nativeBroken) { lateCopy = false; set({ status: 'owned' }); return; }
    if (state.status === 'checking') set({ status: 'free' });
    if (!iap || nativeBroken) {
      // Only this phone's view changes: the remembered purchase stays in the keychain for a proper build.
      if (state.status === 'owned') { changes++; set({ status: 'free' }); }
      set({ error: STORE_MISSING });
    }
    else if (keychainFailed && state.status !== 'owned') set({ error: CHECK_FAILED });
    return;
  }
  const owned = await purchases();
  const yes = owned === null ? null : owned.length > 0;
  if (!current(check, yes)) return;
  const late = lateFor(check);
  if (late) lateCopy = false;
  if (yes === null && late && !nativeBroken) set({ status: 'owned' });
  // Rule 43ch: "couldn't check" stays only while no check has answered; a real answer clears it.
  if (yes !== null && state.error === CHECK_FAILED) set({ error: null });
  if (owned?.length) return finish(owned, grant(true));
  // Codex 1.0.1 read (43gm): a copy that could not be read is never overwritten with "not owned": it may hold the
  // purchase (a legacy "1" behind a locked keychain), and a stamped "0" would beat it on every later offline launch.
  // A refund is still recorded once the copy reads, since Pro is then on and the next "not owned" turns it off.
  const saved = yes === false && !beforeLate(check) && (isPro() || late) ? revoke() : undefined;
  if (yes === false) keychainFailed = false; // the App Store has answered: "couldn't check" no longer applies
  // Ask to Buy declined (or left to lapse): Apple answered "not owned", so the wait is over and Buy works again.
  if (yes === false && state.status === 'waiting') set({ status: 'free', error: null });
  if (state.status === 'checking') set({ status: 'free', error: yes === null && keychainFailed ? CHECK_FAILED : state.error });
  await saved;
}

/** A check confirmed this account does not own Pro: lock again and forget the remembered purchase. */
function revoke() {
  if (isPro()) set({ status: 'free' });
  keychainFailed = false;
  return remember('0');
}

// One shared connection attempt: buy, restore and the price all wait for it. A failed attempt can be retried.
let connecting: Promise<boolean> | null = null;
let listening = false;
let sheetAnswer: number | null = null;

/** Registers the store listeners once. False when the store module refused them (its native half is missing). */
function listen(kit: typeof IAP): boolean {
  if (listening) return true;
  // Rule 42w: if the second listener fails after the first took, the first is taken back, so each retry starts clean
  // instead of adding another purchase listener (one purchase would then be handled twice).
  let bought: { remove(): void } | undefined;
  try {
    bought = kit.purchaseUpdatedListener(async p => {
      if (p.productId !== SKU) return;
      if (p.purchaseState === 'pending') return waiting();
      if (!live(p)) return void refresh(); // 43cb: a revoked purchase unlocks nothing; the check decides
      const openedAt = sheetAnswer;
      sheetAnswer = null;
      if (openedAt !== null && openedAt < answered && !isPro()) {
        // A newer answer disagrees with this sheet. Ask again. If Apple cannot answer, its purchase event still counts.
        const check = startCheck();
        const owned = await purchases();
        if (!current(check, owned === null ? null : owned.length > 0)) return;
        if (owned?.length === 0) { set({ busy: false }); return; }
      }
      await finish([p], grant());
    });
    kit.purchaseErrorListener(e => {
      if (isPending(e.code)) return waiting();
      set({ busy: false, error: e.code === kit.ErrorCode.UserCancelled ? null : e.message || NO_STORE });
    });
  } catch {
    try {
      bought?.remove();
    } catch {}
    nativeBroken = true;
    return false;
  }
  listening = true;
  nativeBroken = false;
  // Rule 40z: a purchase approved, refunded or restored elsewhere shows when the app comes back to the front.
  AppState.addEventListener('change', s => {
    if (s === 'active') { void refresh(); void loadPrice(); } // QA M1: the price can change with the storefront too
  });
  return true;
}

// Codex build-2 read, finding 4: a first App Store connection that never answered was kept and waited on by every later
// tap, so Buy and Restore stayed busy for the whole session. It now counts as "no store" after CONNECT_MS, and the next
// tap tries again.
export const CONNECT_MS = 15000;

function connect(): Promise<boolean> {
  const kit = iap;
  if (!kit) return Promise.resolve(false);
  if (!connecting) {
    const attempt = (async () => {
      try {
        // A store that refuses its listeners counts as no store (never a connection that stays broken for good).
        return listen(kit) && (await within(kit.initConnection(), CONNECT_MS)) !== false;
      } catch {
        return false;
      }
    })();
    connecting = attempt;
    // A failed connection is not remembered: the next tap tries again. Forgotten only once it is stored, since a
    // failure with nothing to wait for finishes before the line above runs.
    void attempt.then(ok => {
      if (!ok && connecting === attempt) connecting = null;
    });
  }
  return connecting;
}

let startedOnce = false;
export async function startPro() {
  if (startedOnce) return;
  startedOnce = true;
  const seen = changes;
  // The remembered answer only fills the gap before the first check; anything newer wins.
  // Rule 43fa: a keychain that never answers counts as unread, so the App Store check still runs.
  const cached = await readPurchaseSecret().catch(() => undefined);
  if (cached?.includes(':')) stamp = Math.max(stamp, Number(cached.slice(2)));
  if (seen === changes && answered === 0) {
    cache = cached;
    keychainFailed = cached === undefined;
    unsaved = !!cached?.includes(':'); // a restart may have found one copy that the last run could not mirror
  }
  // Rule 42a: a copy of the app built without the App Store part never unlocks, not even from a remembered purchase.
  if (cached?.[0] === '1' && seen === changes && answered === 0 && iap) set({ status: 'owned' });
  else if (cached?.[0] === '1' && iap && !isPro()) { lateCopy = true; lateAfter = checks; }
  await refresh();
  await loadPrice();
}

/** The current storefront offer. Only the latest request can make it buyable. */
let priceAsks = 0;
export async function loadPrice() {
  const ask = ++priceAsks;
  set({ price: null, product: 'loading' });
  const failed = () => { if (ask === priceAsks) set({ price: null, product: 'failed' }); };
  if (!(await connect()) || !iap) return failed();
  try {
    const found = ((await within(iap.fetchProducts({ skus: [SKU], type: 'in-app' }), CONNECT_MS)) ?? []) as { id: string; displayPrice: string }[];
    if (ask !== priceAsks) return;
    const p = found.find(f => f.id === SKU);
    if (p?.displayPrice) set({ price: p.displayPrice, product: 'ready' });
    else set({ price: null, product: 'failed' }); // the store answered: Pro isn't on sale here, so no old price is offered
  } catch {
    failed();
  }
}

export async function buy() {
  if (state.busy || state.status === 'waiting' || isPro()) return;
  if (state.product === 'failed') { await loadPrice(); return; }
  if (state.product !== 'ready') return;
  const offer = priceAsks;
  set({ busy: true, error: null });
  if (!(await connect()) || !iap) {
    set({ busy: false, error: iap && !nativeBroken ? NO_STORE : STORE_MISSING });
    return;
  }
  // Rule 43l: the tap is acted on only if it still holds now: Pro not already on (a restore landed meanwhile) and the
  // person still in the app, so Apple's sheet never opens behind them.
  if (isPro() || AppState.currentState !== 'active' || offer !== priceAsks) {
    set({ busy: false });
    return;
  }
  try {
    sheetAnswer = answered;
    await iap.requestPurchase({ request: { apple: { sku: SKU } }, type: 'in-app' });
  } catch (e) {
    // Usually also reported by purchaseErrorListener; handled here too so a failure is never silent.
    const err = e as { code?: string; message?: string };
    if (isPending(err?.code)) return waiting();
    if (state.status !== 'owned') {
      set({ busy: false, error: err?.code === iap.ErrorCode.UserCancelled ? null : err?.message || NO_STORE });
    }
  }
}

/** Restore: asks Apple to sync this account's purchases, then checks again. */
let restoring: Promise<RestoreResult> | null = null;
export function restore(): Promise<RestoreResult> {
  // A second tap while the first is still asking Apple gets the same answer, never a false "none found".
  if (!restoring) restoring = doRestore().finally(() => (restoring = null));
  return restoring;
}

async function doRestore(): Promise<RestoreResult> {
  set({ busy: true, error: null });
  try {
    const check = startCheck();
    if (!(await connect()) || !iap) {
      if (!iap || nativeBroken) set({ error: STORE_MISSING });
      return 'failed';
    }
    let synced = true;
    try {
      await within(iap.restorePurchases(), CONNECT_MS);
    } catch {
      synced = false;
    }
    const owned = await purchases();
    const yes = owned === null ? null : owned.length > 0;
    // A newer change or check came in meanwhile (a purchase, a refund): report what is true now, never an old answer.
    if (!current(check, yes)) return isPro() ? 'restored' : 'failed';
    if (owned?.length) {
      await finish(owned, grant(true));
      return isPro() ? 'restored' : 'failed';
    }
    if (yes !== false) return 'failed';
    // The phone's own list says "not owned" (as a refresh would act on): a Pro this account no longer owns goes off
    // (QA H5) even when the sync with Apple failed. "None found" is said only when the sync worked too; that answer also
    // ends an Ask to Buy wait that was declined.
    // A late copy is settled here as in refresh(), so after a "none found" it cannot turn Pro back on offline.
    const late = lateFor(check);
    if (late) lateCopy = false;
    const saved = !beforeLate(check) && (isPro() || late) ? revoke() : undefined; // never over an unread copy (43gm), as in refresh()
    keychainFailed = false;
    if (synced && state.status === 'waiting') set({ status: 'free', error: null });
    await saved;
    if (isPro()) return 'restored';
    if (!synced) return 'failed';
    return 'none';
  } finally {
    set({ busy: false });
  }
}

export function clearError() {
  set({ error: null });
}
