// Browser preview: the app lock can be switched (to check the screens) but a browser has no Face ID, so it never locks.
import { isPro, NEEDS_PRO } from './pro';
import { readSecret, writeSecret } from './secret';

const KEY = 'applock';
export const NO_PASSCODE = "Set up Face ID or a passcode in the iPhone's Settings first, then turn the app lock on.";
export const LOCK_SAVE_FAILED = "Couldn't change the app lock just now. Try again.";

/** The switch's position (in the browser it is only shown, never enforced). */
export async function lockIsOn(): Promise<boolean> {
  return (await readSecret(KEY)) === '1';
}

export async function setLock(on: boolean): Promise<boolean> {
  if (on && !isPro()) throw new Error(NEEDS_PRO.lock);
  if (!(await writeSecret(KEY, on ? '1' : '0'))) throw new Error(LOCK_SAVE_FAILED);
  return true;
}

export async function unlock(): Promise<boolean> {
  return true;
}
