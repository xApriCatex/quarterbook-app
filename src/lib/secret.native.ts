// The phone's keychain, for the few small things that belong to this phone rather than the book: the remembered Pro
// purchase and whether the app lock is on. (Copied from Plainbill's storage.native.ts.)
// QA H3/M8: a keychain that refuses a write is never treated as saved. The value then goes to a small spare file in the
// app's own documents folder, which is read first until a later keychain write succeeds and removes it.
// Re-read fixes: the spare is written to a temporary file and renamed over the old one, and ends with a check mark, so a
// half-written or empty spare reads as "couldn't read" (never as a value); writes to one key run one at a time, in order.
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

import { within } from './within';

// Codex build-2 read, finding 3: one keychain call that never answers (a phone still locked after a restart) held this
// key's queue, so every later write (turning the lock off after Delete everything, remembering Pro) waited for ever.
// Each call now gives up after KEYCHAIN_MS: a read counts as unreadable, a write goes to the spare file.
export const KEYCHAIN_MS = 8000;
const NO_ANSWER = 'no answer';

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
const spare = (key: string) => new File(Paths.document, `.secret-${key}`);
const spareTmp = (key: string) => new File(Paths.document, `.part-secret-${key}`);
const END = '\n#kept';

/** A spare file's value, or undefined when it is empty, cut short or not one of ours. */
function parse(text: string): string | undefined {
  return text.endsWith(END) ? text.slice(0, -END.length) : undefined;
}

/** The spare copy: its value, null when there is none, undefined when it couldn't be read. */
function readSpare(key: string): string | null | undefined {
  try {
    const f = spare(key);
    // Stopped between writing the new spare and renaming it into place: a complete new copy still counts.
    const t = spareTmp(key);
    const staged = t.exists ? parse(t.textSync()) : null;
    return staged ?? (f.exists ? parse(f.textSync()) : staged);
  } catch {
    return undefined;
  }
}

function writeSpare(key: string, value: string): boolean {
  try {
    const target = spare(key);
    let t = spareTmp(key);
    if (t.exists) {
      const staged = parse(t.textSync());
      if (staged === undefined) return false;
      if (staged === value) return true;
      if (target.exists && parse(target.textSync()) === undefined) return false;
      t.moveSync(target, { overwrite: true });
      t = spareTmp(key);
    }
    t.create();
    t.writeSync(value + END); // finished before the read-back below
    if (parse(t.textSync()) !== value) return false;
    t.moveSync(target, { overwrite: true });
    return readSpare(key) === value;
  } catch {
    return false;
  }
}

function dropSpare(key: string) {
  for (const f of [spare(key), spareTmp(key)]) if (f.exists) f.delete();
}

// One queue per key: a later write always lands after an earlier one, and a read waits for the writes before it.
const queues = new Map<string, Promise<unknown>>();
function inTurn<T>(key: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(job, job);
  queues.set(key, run.catch(() => undefined));
  return run;
}

/** The stored value, null when there is none, or undefined when it could not be read (after retries). */
export function readSecret(key: string): Promise<string | null | undefined> {
  return inTurn(key, async () => {
    const s = readSpare(key);
    if (s !== null) return s; // a value, or undefined: a spare that is there but unreadable never falls back to an older value
    return readKeychain(key);
  });
}

async function retryKeychain<T>(call: () => Promise<T>): Promise<T | undefined> {
  for (let i = 0; i < 3; i++) {
    try { return await within(call(), KEYCHAIN_MS); } catch (e) {
      if ((e as Error).message === NO_ANSWER) break;
      await pause(150 * (i + 1));
    }
  }
}

const readKeychain = (key: string) => retryKeychain(() => SecureStore.getItemAsync(key));

const PRO_KEY = 'pro';
const purchaseFiles = () => [spare(PRO_KEY), spareTmp(PRO_KEY)];
// Both released values (1 and 0) predate stamps. For two legacy values the spare still wins, as before.
const stamp = (v: string) => v.includes(':') ? Number(v.slice(2)) : 0;
const validPurchase = (v: string | null | undefined) => v == null || (/^[01](?::[1-9]\d*)?$/.test(v) && Number.isSafeInteger(stamp(v))) ? v : undefined;
function comparePurchase(a: string, b: string) {
  const time = stamp(a) - stamp(b);
  return time || (stamp(a) === 0 ? 0 : Number(b[0]) - Number(a[0])); // at the same stamp the refund wins
}

function readPurchaseFile(f: File) {
  try { return f.exists ? validPurchase(parse(f.textSync())) : null; } catch { return undefined; }
}

export function readPurchaseSecret(): Promise<string | null | undefined> {
  return inTurn(PRO_KEY, async () => {
    const copies = [...purchaseFiles().map(readPurchaseFile), validPurchase(await readKeychain(PRO_KEY))];
    const newest = copies.filter((v): v is string => typeof v === 'string').sort((a, b) => comparePurchase(b, a))[0];
    // An unreadable copy could hold a purchase and must be superseded by the next confirmed refund.
    return newest ?? (copies.includes(undefined) ? undefined : null);
  });
}

// Wait for an issued Keychain write to settle before issuing another, even after JS stopped waiting for it.
// A hung write cannot prevent the file from recording newer answers.
let purchaseKeychainWrite: Promise<boolean> | null = null;
async function writePurchaseKeychain(value: string) {
  if (purchaseKeychainWrite) return false;
  const write = () => {
    const pending = SecureStore.setItemAsync(PRO_KEY, value).then(() => true);
    purchaseKeychainWrite = pending;
    const done = () => { if (purchaseKeychainWrite === pending) purchaseKeychainWrite = null; };
    void pending.then(done, done);
    return pending;
  };
  return (await retryKeychain(write)) === true;
}

export function writePurchaseSecret(value: string): Promise<{ saved: boolean; complete: boolean }> {
  return inTurn(PRO_KEY, async () => {
    const files = purchaseFiles();
    const values = files.map(readPurchaseFile);
    let saved = values.some(v => typeof v === 'string' && comparePurchase(v, value) >= 0);
    const update = (i: number) => {
      const old = values[i];
      if (typeof old === 'string' && comparePurchase(old, value) >= 0) return true;
      if (old === undefined) return false; // retain unreadable bytes until this copy can be read again
      try {
        if (old === null) files[i].create();
        files[i].writeSync(value + END);
        return readPurchaseFile(files[i]) === value;
      } catch { return false; }
    };
    // Fill an empty slot before touching the only good file. Once another copy is durable, bring old copies up to date.
    const slot = values.indexOf(null);
    if (!saved && slot !== -1 && update(slot)) { values[slot] = value; saved = true; }
    if (!saved && values.every(v => typeof v === 'string')) {
      const older = comparePurchase(values[0]!, values[1]!) > 0 ? 1 : 0;
      if (update(older)) { values[older] = value; saved = true; }
    }
    const inKeychain = await writePurchaseKeychain(value);
    if (!saved && !inKeychain) return { saved: false, complete: false };
    let complete = inKeychain;
    for (let i = 0; i < files.length; i++) {
      if (values[i] === null && saved) continue; // the second slot is needed only for a swap or an old copy
      if (update(i)) saved = true;
      else complete = false;
    }
    return { saved: true, complete };
  });
}

/** True once the value is kept: in the keychain, or (when the keychain refuses) in the spare file. */
export function writeSecret(key: string, value: string): Promise<boolean> {
  return inTurn(key, async () => {
    for (let i = 0; i < 3; i++) {
      try {
        await within(SecureStore.setItemAsync(key, value), KEYCHAIN_MS);
        // The keychain has it now: the spare copy goes, or (if it won't delete) is brought up to date, since it is read first.
        try {
          dropSpare(key);
          return true;
        } catch {
          return writeSpare(key, value);
        }
      } catch (e) {
        if ((e as Error).message === NO_ANSWER) break; // straight to the spare file: asking again would only wait again
        await pause(150 * (i + 1));
      }
    }
    return writeSpare(key, value);
  });
}
