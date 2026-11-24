// The phone's keychain, for the few small things that belong to this phone rather than the book: the remembered Pro
// purchase and whether the app lock is on. (Copied from Plainbill's storage.native.ts.)
// QA H3/M8: a keychain that refuses a write is never treated as saved. The value then goes to a small spare file in the
// app's own documents folder, which is read first until a later keychain write succeeds and removes it.
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
const spare = (key: string) => new File(Paths.document, `.secret-${key}`);

/** The spare copy: its value, null when there is none, undefined when it couldn't be read. */
function readSpare(key: string): string | null | undefined {
  try {
    const f = spare(key);
    return f.exists ? f.textSync() : null;
  } catch {
    return undefined;
  }
}

function writeSpare(key: string, value: string): boolean {
  try {
    const f = spare(key);
    if (!f.exists) f.create();
    f.writeSync(value); // finished before the read-back below
    return f.textSync() === value;
  } catch {
    return false;
  }
}

/** The stored value, null when there is none, or undefined when it could not be read (after retries). */
export async function readSecret(key: string): Promise<string | null | undefined> {
  const s = readSpare(key);
  if (typeof s === 'string') return s;
  for (let i = 0; i < 3; i++) {
    try {
      return await SecureStore.getItemAsync(key);
    } catch {
      await pause(150 * (i + 1));
    }
  }
  return undefined;
}

/** True once the value is kept: in the keychain, or (when the keychain refuses) in the spare file. */
export async function writeSecret(key: string, value: string): Promise<boolean> {
  for (let i = 0; i < 3; i++) {
    try {
      await SecureStore.setItemAsync(key, value);
      // The keychain has it now: the spare copy goes, or (if it won't delete) is brought up to date, since it is read first.
      try {
        const f = spare(key);
        if (f.exists) f.delete();
        return true;
      } catch {
        return writeSpare(key, value);
      }
    } catch {
      await pause(150 * (i + 1));
    }
  }
  return writeSpare(key, value);
}
