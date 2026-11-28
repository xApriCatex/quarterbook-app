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
    if (f.exists) return parse(f.textSync());
    // Stopped between writing the new spare and renaming it into place: a complete new copy still counts.
    const t = spareTmp(key);
    return t.exists ? parse(t.textSync()) ?? null : null;
  } catch {
    return undefined;
  }
}

function writeSpare(key: string, value: string): boolean {
  try {
    const t = spareTmp(key);
    if (t.exists) t.delete();
    t.create();
    t.writeSync(value + END); // finished before the read-back below
    if (parse(t.textSync()) !== value) return false;
    t.moveSync(spare(key), { overwrite: true });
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
    for (let i = 0; i < 3; i++) {
      try {
        return await within(SecureStore.getItemAsync(key), KEYCHAIN_MS);
      } catch (e) {
        if ((e as Error).message === NO_ANSWER) return undefined; // asking again would only wait again
        await pause(150 * (i + 1));
      }
    }
    return undefined;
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
