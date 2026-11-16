// Receipt photos on the phone. A picked photo waits in the cache until the entry is saved; Save copies it into the app's
// own Documents/receipts folder (part of the phone's own backup, never shared unless the user shares a backup file).
// Removal is one sweep: every file no saved entry names is deleted, and a file that would not delete is simply swept
// again next time (rule 42w), so nothing is left behind for good and nothing in use is ever touched.
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

import { isReceiptName, newId } from './model';

export const CAMERA_REFUSED = 'Quarterbook isn\'t allowed to use the camera. You can allow it in the iPhone\'s Settings > Quarterbook, or choose a photo instead.';

const folder = () => new Directory(Paths.document, 'receipts');

/** Where a kept receipt is, for showing it. */
export const receiptUri = (name: string) => new File(folder(), name).uri;

/** Names copied in for a save that has not finished yet: the sweep never touches them. */
const holding = new Set<string>();

/** Opens the camera or the photo library. The picked photo's temporary address, or null if the user cancelled. */
export async function pickReceipt(from: 'camera' | 'library'): Promise<string | null> {
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error(CAMERA_REFUSED);
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5, exif: false };
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  return r.canceled || !r.assets?.[0] ? null : r.assets[0].uri;
}

/**
 * Copies picked photos into the receipts folder and returns their new names. If any copy fails, the ones already copied
 * are removed and it throws, so a failed save leaves nothing behind. Call `release` once the entry is saved (or not).
 */
export async function keepReceipts(uris: string[]): Promise<string[]> {
  const names: string[] = [];
  try {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    for (const uri of uris) {
      const name = `${newId()}.${/[.]png$/i.test(uri) ? 'png' : 'jpg'}`;
      holding.add(name);
      names.push(name);
      await new File(uri).copy(new File(dir, name));
    }
    return names;
  } catch {
    discardReceipts(names);
    throw new Error("Couldn't keep the photo: there may be no room left on this phone. Nothing was changed.");
  }
}

/** The save these names were held for has finished (kept or not): the sweep may judge them like any other file. */
export function release(names: string[]) {
  names.forEach(n => holding.delete(n));
}

/** Removes photos copied for a save that failed. */
export function discardReceipts(names: string[]) {
  for (const n of names) {
    try { const f = new File(folder(), n); if (f.exists) f.delete(); } catch { /* swept next time */ }
    holding.delete(n);
  }
}

/** Deletes every receipt file not in `keep` (and not held for a save in progress). Returns how many could not be deleted. */
export function sweepReceipts(keep: Set<string>): number {
  let stuck = 0;
  let files: (File | Directory)[] = [];
  try {
    const dir = folder();
    if (!dir.exists) return 0;
    files = dir.list();
  } catch { return 1; } // the folder could not be read: try again at the next sweep
  for (const f of files) {
    if (keep.has(f.name) || holding.has(f.name)) continue;
    try { f.delete(); } catch { stuck++; }
  }
  return stuck;
}

/** The kept photos named, as base64, for a backup file. A photo that is missing on the phone is left out. */
export async function readReceipts(names: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const n of names) {
    try { const f = new File(folder(), n); if (f.exists) out[n] = await f.base64(); } catch { /* left out; the backup drops its name */ }
  }
  return out;
}

/** Writes a restored backup's photos into the receipts folder. Throws (after removing what it wrote) if any cannot be written. */
export async function writeReceipts(photos: Record<string, string>): Promise<void> {
  const written: string[] = [];
  try {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    for (const [name, data] of Object.entries(photos)) {
      if (!isReceiptName(name)) continue;
      const f = new File(dir, name);
      if (f.exists) continue; // the same name is the same photo: names are never reused
      holding.add(name);
      written.push(name);
      f.create();
      await f.write(data, { encoding: 'base64' });
    }
  } catch {
    discardReceipts(written);
    throw new Error("Couldn't restore the receipt photos: there may be no room left on this phone. Nothing was changed.");
  }
}
