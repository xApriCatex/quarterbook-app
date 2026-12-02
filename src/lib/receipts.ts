// Browser preview: receipt photos live in the browser's own storage as data addresses. The phone uses receipts.native.ts,
// which keeps them as files; both offer the same calls, so the screens and the tidy-up are the same.
import { isReceiptName, newId } from './model';

export const CAMERA_REFUSED = "This browser isn't allowed to use the camera. Choose a photo instead.";

const KEY = 'quarterbook.receipt.';
// Each hold is counted (re-read of the Codex build-2 fixes): two restores can hold the same photo, and one finishing or
// failing must not let go of the other's hold. Every caller releases exactly the holds it took.
const holding = new Map<string, number>();
const hold = (n: string) => void holding.set(n, (holding.get(n) ?? 0) + 1);
const unhold = (n: string) => { const c = (holding.get(n) ?? 0) - 1; if (c > 0) holding.set(n, c); else holding.delete(n); };

function storage(): Storage | undefined {
  try { return globalThis.localStorage ?? undefined; } catch { return undefined; }
}

export const receiptUri = (name: string) => storage()?.getItem(KEY + name) ?? '';

/** Opens the browser's file chooser. The picked photo as a data address, or null if nothing was chosen. */
export function pickReceipt(_from: 'camera' | 'library', allowed = () => true): Promise<string | null> {
  if (typeof document === 'undefined' || !allowed()) return Promise.resolve(null);
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

export async function keepReceipts(uris: string[]): Promise<string[]> {
  const names: string[] = [];
  try {
    const s = storage();
    if (!s) throw new Error('no storage');
    for (const uri of uris) {
      const name = `${newId()}.${uri.startsWith('data:image/png') ? 'png' : 'jpg'}`;
      hold(name);
      names.push(name);
      s.setItem(KEY + name, uri);
    }
    return names;
  } catch {
    discardReceipts(names);
    throw new Error("Couldn't keep the photo: this browser's storage is full. Nothing was changed.");
  }
}

export function release(names: string[]) {
  names.forEach(unhold);
}

export function discardReceipts(names: string[]) {
  for (const n of names) {
    try { storage()?.removeItem(KEY + n); } catch { /* swept next time */ }
    unhold(n);
  }
}

export function sweepReceipts(keep: Set<string>): number {
  const s = storage();
  if (!s) return 0;
  let stuck = 0;
  const names: string[] = [];
  try {
    for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k?.startsWith(KEY)) names.push(k.slice(KEY.length)); }
  } catch { return 1; }
  for (const n of names) {
    if (keep.has(n) || holding.has(n)) continue;
    try { s.removeItem(KEY + n); } catch { stuck++; }
  }
  return stuck;
}

export async function readReceipts(names: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const n of names) {
    const v = receiptUri(n);
    const at = v.indexOf('base64,');
    if (at >= 0) out[n] = v.slice(at + 7);
  }
  return out;
}

export async function writeReceipts(photos: Record<string, string>): Promise<Record<string, string>> {
  const written: string[] = [];
  const reused: string[] = []; // pictures already there that this restore holds
  const renamed: Record<string, string> = {};
  try {
    const s = storage();
    if (!s) throw new Error('no storage');
    for (const [name, data] of Object.entries(photos)) {
      if (!isReceiptName(name)) continue;
      const value = `data:image/${name.endsWith('.png') ? 'png' : 'jpeg'};base64,${data}`;
      const there = s.getItem(KEY + name);
      if (there) { hold(name); reused.push(name); } // held until the save, like a photo just written (finding 2)
      if (there === value) continue; // the very same picture is already kept
      // Rule 43m: a different picture under the same name gets a new name; neither replaces the other.
      const to = there ? `${newId()}.${name.endsWith('.png') ? 'png' : 'jpg'}` : name;
      if (to !== name) renamed[name] = to;
      hold(to);
      written.push(to);
      s.setItem(KEY + to, value);
    }
    return renamed;
  } catch {
    discardReceipts(written);
    release(reused); // pictures found already there are let go (only this restore's holds), never deleted
    throw new Error("Couldn't restore the receipt photos: this browser's storage is full. Nothing was changed.");
  }
}
