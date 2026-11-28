// The app lock (Pro): Face ID, Touch ID or the phone's passcode before the book shows. The switch is kept in the
// keychain on this phone only (never in the backup, so a restored book on a new phone is never locked by surprise).
// Nobody is ever locked out of their own records: if the phone has no Face ID and no passcode, the lock lets them in,
// and turning the lock off is always free.
import * as LocalAuthentication from 'expo-local-authentication';

import { isPro, NEEDS_PRO } from './pro';
import { readSecret, writeSecret } from './secret';

const KEY = 'applock';
export const NO_PASSCODE = 'Set up Face ID or a passcode in the iPhone\'s Settings first, then turn the app lock on.';
// Screens that need to know the moment the lock is switched (the lock's cover, for the app switcher) without waiting for
// the app to go to the background and read the keychain again.
const watchers = new Set<(on: boolean) => void>();
export function onLockChange(f: (on: boolean) => void): () => void {
  watchers.add(f);
  return () => { watchers.delete(f); };
}

export const LOCK_READ_MS = 8000;
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((res, rej) => {
    const t = setTimeout(() => rej(new Error('no answer')), ms);
    (t as { unref?: () => void }).unref?.();
    p.then(
      v => {
        clearTimeout(t);
        res(v);
      },
      e => {
        clearTimeout(t);
        rej(e);
      },
    );
  });
}

export const LOCK_SAVE_FAILED = "Couldn't change the app lock just now. Try again.";

/**
 * Whether the lock is on. A keychain that can't be read counts as on: asking for Face ID once too often is better than
 * showing the book to someone holding the phone. (It never locks anyone out: see `unlock`.)
 */
export async function lockIsOn(): Promise<boolean> {
  // Rule 43fa: a keychain that never answers (a phone still locked after a restart) counts as unreadable, so the
  // Unlock screen shows within LOCK_READ_MS instead of a blank start.
  const v = await within(readSecret(KEY), LOCK_READ_MS).catch(() => undefined);
  return v !== null && v !== '0'; // only a clear "never set" or "off" shows the book without asking
}

/** Turns the lock on (Pro, and the phone must have Face ID or a passcode) or off (always allowed). False if the owner cancelled Face ID. */
export async function setLock(on: boolean): Promise<boolean> {
  if (on) {
    if (!isPro()) throw new Error(NEEDS_PRO.lock);
    if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) throw new Error(NO_PASSCODE);
    // The owner proves it works before it is switched on, so they know what to expect next time.
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Turn on the app lock' });
    if (!r.success) return false;
    // QA M2: Pro may have ended (a refund) while Face ID was up; the check holds only if it still holds now.
    if (!isPro()) throw new Error(NEEDS_PRO.lock);
  }
  if (!(await writeSecret(KEY, on ? '1' : '0'))) throw new Error(LOCK_SAVE_FAILED);
  // Pro may also have ended while the switch was being saved: then it is put back off (always allowed) and the reason given.
  if (on && !isPro()) {
    await writeSecret(KEY, '0');
    throw new Error(NEEDS_PRO.lock);
  }
  watchers.forEach(f => f(on));
  return true;
}

/** Asks for Face ID or the passcode. True when the book may show. */
export async function unlock(): Promise<boolean> {
  try {
    if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return true;
    return (await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Quarterbook' })).success;
  } catch {
    return false; // the Unlock button stays on screen to try again
  }
}
