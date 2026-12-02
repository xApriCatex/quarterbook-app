// Receipt photos on the phone. A picked photo waits in the cache until the entry is saved; Save copies it into the app's
// own Documents/receipts folder (part of the phone's own backup, never shared unless the user shares a backup file).
// Removal is one sweep: every file no saved entry names is deleted, and a file that would not delete is simply swept
// again next time (rule 42w), so nothing is left behind for good and nothing in use is ever touched.
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';

import { isReceiptName, newId } from './model';

export const CAMERA_REFUSED = 'Quarterbook isn\'t allowed to use the camera. You can allow it in the iPhone\'s Settings > Quarterbook, or choose a photo instead.';
export const NOT_A_PHOTO = "That picture is in a format Quarterbook can't keep. Take the photo again or choose another one. Nothing was changed.";

const folder = () => new Directory(Paths.document, 'receipts');

/** Where a kept receipt is, for showing it. */
export const receiptUri = (name: string) => new File(folder(), name).uri;

/** Names copied in for a save that has not finished yet: the sweep never touches them. */
// Each hold is counted (re-read of the Codex build-2 fixes): two restores can hold the same photo, and one finishing or
// failing must not let go of the other's hold. Every caller releases exactly the holds it took.
const holding = new Map<string, number>();
const hold = (n: string) => void holding.set(n, (holding.get(n) ?? 0) + 1);
const unhold = (n: string) => { const c = (holding.get(n) ?? 0) - 1; if (c > 0) holding.set(n, c); else holding.delete(n); };

/**
 * Rule 43e: a photo is copied or written under a temporary name and moved to its real name only once complete. A phone
 * that dies part-way leaves a half picture only under the temporary name, which the sweep removes; never under a real
 * name, where a later restore would take it for the finished photo and keep it.
 */
async function land(dir: Directory, name: string, fill: (tmp: File) => Promise<void>) {
  const tmpName = `.part-${name}`;
  const tmp = new File(dir, tmpName);
  hold(tmpName);
  try {
    if (tmp.exists) tmp.delete();
    await fill(tmp);
    await tmp.move(new File(dir, name));
  } catch (e) {
    try { if (tmp.exists) tmp.delete(); } catch { /* swept next time */ }
    throw e;
  } finally {
    unhold(tmpName);
  }
}

/** Opens the camera or the photo library. The picked photo's temporary address, or null if the user cancelled. */
export async function pickReceipt(from: 'camera' | 'library', allowed = () => true): Promise<string | null> {
  if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error(CAMERA_REFUSED);
  if (!allowed()) return null;
  // iPhones store photos as HEIC. 'Compatible' has iOS hand over a JPEG instead, so every kept receipt opens anywhere, goes
  // into a backup and restores (a HEIC kept under a .jpg name is what made a backup refuse to restore).
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'], quality: 0.5, exif: false,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  };
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  return r.canceled || !r.assets?.[0] ? null : r.assets[0].uri;
}

/** What the picture really is, from its first bytes (never from its name): 'jpg', 'png', or null for anything else (HEIC). */
export function photoKind(uri: string): 'jpg' | 'png' | null {
  const h = new File(uri).open();
  try {
    const b = h.readBytesSync(4);
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
    return null;
  } finally {
    h.close();
  }
}

/**
 * Copies picked photos into the receipts folder and returns their new names, each named for what it really is. A picture
 * that is not a JPEG or PNG is refused in words. If any copy fails, the ones already copied are removed and it throws, so a
 * failed save leaves nothing behind. Call `release` once the entry is saved (or not).
 */
export async function keepReceipts(uris: string[]): Promise<string[]> {
  const names: string[] = [];
  let refused = false;
  try {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    for (const uri of uris) {
      let kind: 'jpg' | 'png' | null = null;
      try { kind = photoKind(uri); } catch { /* unreadable: refused below */ }
      if (!kind) { refused = true; throw new Error(NOT_A_PHOTO); }
      const name = `${newId()}.${kind}`;
      hold(name);
      names.push(name);
      await land(dir, name, tmp => new File(uri).copy(tmp));
    }
    return names;
  } catch {
    discardReceipts(names);
    throw new Error(refused ? NOT_A_PHOTO : "Couldn't keep the photo: there may be no room left on this phone. Nothing was changed.");
  }
}

/** The save these names were held for has finished (kept or not): the sweep may judge them like any other file. */
export function release(names: string[]) {
  names.forEach(unhold);
}

/** Removes photos copied for a save that failed. */
export function discardReceipts(names: string[]) {
  for (const n of names) {
    try { const f = new File(folder(), n); if (f.exists) f.delete(); } catch { /* swept next time */ }
    unhold(n);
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

/**
 * Writes a restored backup's photos into the receipts folder. Returns the photos that had to take a new name (old name to
 * new), so the caller points the restored entries at them. Throws (after removing what it wrote) if any cannot be written.
 */
export async function writeReceipts(photos: Record<string, string>): Promise<Record<string, string>> {
  const written: string[] = [];
  const reused: string[] = []; // photos already there that this restore holds
  const renamed: Record<string, string> = {};
  try {
    const dir = folder();
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    for (const [name, data] of Object.entries(photos)) {
      if (!isReceiptName(name)) continue;
      let to = name;
      if (new File(dir, name).exists) {
        // Held from the first look, like a photo just written: a sweep while later photos are written must not remove a
        // photo this restore will name (Codex build-2 read, finding 2). The caller's `release` lets it go after the save.
        hold(name);
        reused.push(name);
        // Rule 43m: a file of the same name is kept only when it holds the very same picture. A different picture (from
        // another phone's backup, say) is written under a new name, so neither photo replaces the other.
        if (await sameContents(new File(dir, name), data)) continue;
        to = `${newId()}.${name.endsWith('.png') ? 'png' : 'jpg'}`;
        renamed[name] = to;
      }
      hold(to);
      written.push(to);
      await land(dir, to, async tmp => { tmp.create(); await tmp.write(data, { encoding: 'base64' }); });
    }
    return renamed;
  } catch {
    discardReceipts(written);
    release(reused); // photos found already there are let go (only this restore's holds), never deleted
    throw new Error("Couldn't restore the receipt photos: there may be no room left on this phone. Nothing was changed.");
  }
}

async function sameContents(f: File, data: string): Promise<boolean> {
  try { return (await f.base64()) === data; } catch { return false; } // unreadable: never taken for the same picture
}
