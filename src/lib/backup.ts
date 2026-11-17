// The backup file: everything in the book as one JSON file the user keeps (Files, email, wherever they like).
// Version 2 adds mileage trips and receipt photos (as base64 inside the file). A book with neither still saves as
// version 1, so a backup made without Pro features opens in older copies of the app exactly as before.
import { checkData, type Data, type Entry, withoutReceipts } from './model';
import { fmtDate, today } from './taxyear';

const FORMAT = 'quarterbook-backup';
const VERSION = 2;
const NOT_OURS = "That file isn't a Quarterbook backup. Nothing was changed.";

export type Photos = Record<string, string>;

/** Every receipt name the entries point at. */
export const receiptNames = (d: Data) => [...new Set(d.entries.flatMap(e => e.receipts ?? []))];

/**
 * The backup text. `photos` are the receipts read from the phone (name to base64); an entry's photo that could not be
 * read is left off that entry, so the file never points at a photo it doesn't hold (and so always restores).
 */
export function toBackup(d: Data, photos: Photos = {}): string {
  const entries: Entry[] = d.entries.map(e => keepOnly(e, photos));
  const used = new Set(entries.flatMap(e => e.receipts ?? []));
  const kept = Object.fromEntries(Object.entries(photos).filter(([n]) => used.has(n)));
  const trips = d.trips ?? [];
  const v2 = trips.length > 0 || used.size > 0;
  const body = v2
    ? { format: FORMAT, version: VERSION, savedAt: new Date().toISOString(), ...d, entries, trips, photos: kept }
    : { format: FORMAT, version: 1, savedAt: new Date().toISOString(), businesses: d.businesses, entries, settings: d.settings };
  return JSON.stringify(body, null, 1);
}

/** The entry with only the photos that are in `photos` (none left: no photo list at all). */
function keepOnly(e: Entry, photos: Photos): Entry {
  if (!e.receipts) return e;
  const kept = e.receipts.filter(n => typeof photos[n] === 'string');
  return kept.length ? { ...e, receipts: kept } : withoutReceipts(e);
}

/** A photo's base64 really is a JPEG or PNG picture of the kind its name says (checked by its first bytes). */
export function isPhotoData(name: string, data: unknown): boolean {
  if (typeof data !== 'string' || data.length < 8 || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  return name.endsWith('.png') ? data.startsWith('iVBORw') : data.startsWith('/9j/');
}

/**
 * Reads a backup file; throws a plain-English message if it isn't one, or if any record or photo in it is damaged. A restore
 * replaces everything, so a half-readable file is refused whole rather than quietly losing what it couldn't read.
 */
export function readBackup(text: string, todayDate: string = today()): { data: Data; photos: Photos } {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error(NOT_OURS); }
  if (!o || typeof o !== 'object' || o.format !== FORMAT || !Array.isArray(o.entries) || !Array.isArray(o.businesses)) throw new Error(NOT_OURS);
  if (typeof o.version === 'number' && o.version > VERSION) {
    throw new Error('That backup was made by a newer Quarterbook. Update the app, then restore it. Nothing was changed.');
  }
  const { data: checked, bad } = checkData(o);
  // A photos section that isn't a list of photos at all means the file itself is damaged.
  const raw = (o.photos && typeof o.photos === 'object' && !Array.isArray(o.photos) ? o.photos : {}) as Record<string, unknown>;
  const broken = o.photos !== undefined && raw !== o.photos;
  // Rule 43n: a photo the file names but doesn't hold whole (missing, or not a JPEG/PNG picture) refuses the whole file
  // with a count, like a damaged record: a backup made by this app never names a photo it doesn't hold.
  const photos: Photos = {};
  let lost = 0;
  if (!broken) {
    for (const n of receiptNames(checked)) {
      if (isPhotoData(n, raw[n])) photos[n] = raw[n] as string;
      else lost++;
    }
  }
  if (bad || broken || lost) {
    const parts = [
      bad ? `${bad} ${bad === 1 ? 'record' : 'records'} in it can't be read` : '',
      broken ? 'its receipt photos are damaged' : '',
      lost ? `${lost} receipt ${lost === 1 ? "photo in it can't" : "photos in it can't"} be read` : '',
    ].filter(Boolean);
    throw new Error(`That backup is damaged: ${parts.join(' and ')}, so it wasn't restored. Nothing was changed.`);
  }
  const data = checked;
  // The same date rule as the Add screen, whose date picker stops at today (rule 41k): a restore can't bring in what entry can't.
  const future = data.entries.filter(e => e.date > todayDate).length + data.trips.filter(t => t.date > todayDate).length;
  if (future) {
    throw new Error(`That backup has ${future} ${future === 1 ? 'entry' : 'entries'} dated after today (${fmtDate(todayDate)}), which Quarterbook doesn't allow, so it wasn't restored. Check the date on this phone. Nothing was changed.`);
  }
  if (data.businesses.length && data.businesses.every(b => b.archived)) {
    // Restored as it is, there would be nothing to add new entries to and no way back from the Add screen.
    throw new Error("Every income source in that backup is marked as not in use, so it wasn't restored. Nothing was changed.");
  }
  return { data: { ...data, settings: { ...data.settings, onboarded: true } }, photos };
}

/** The book alone, for callers that don't need the photos. */
export function fromBackup(text: string, todayDate: string = today()): Data {
  return readBackup(text, todayDate).data;
}
