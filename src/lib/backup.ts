// The backup file: everything in the book as one JSON file the user keeps (Files, email, wherever they like).
// Version 2 adds mileage trips and receipt photos (as base64 inside the file). A book with neither still saves as
// version 1, so a backup made without Pro features opens in older copies of the app exactly as before.
// Version 3 is version 2's layout with entries in categories older copies don't know (lease and reverse premiums): it is
// written only when such an entry is in the book, so an older copy says "made by a newer Quarterbook, update" instead of
// calling the file damaged.
import { checkData, type Data, type Entry, withoutReceipts } from './model';
import { isPhotoData } from './photocheck';
import { addDays, fmtDate, today } from './taxyear';

const FORMAT = 'quarterbook-backup';
const VERSION = 3;
/** Categories added after version 2: an older copy of the app can't read an entry in one. */
const NEW_IN_V3 = new Set(['pr.leasePremium', 'pr.reversePremium']);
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
  const v3 = entries.some(e => NEW_IN_V3.has(e.category));
  const v2 = v3 || trips.length > 0 || used.size > 0;
  const body = v2
    ? { format: FORMAT, version: v3 ? 3 : 2, savedAt: new Date().toISOString(), ...d, entries, trips, photos: kept }
    : { format: FORMAT, version: 1, savedAt: new Date().toISOString(), businesses: d.businesses, entries, settings: d.settings };
  return JSON.stringify(body, null, 1);
}

/** The entry with only the photos that are in `photos` (none left: no photo list at all). */
function keepOnly(e: Entry, photos: Photos): Entry {
  if (!e.receipts) return e;
  const kept = e.receipts.filter(n => typeof photos[n] === 'string');
  return kept.length ? { ...e, receipts: kept } : withoutReceipts(e);
}

// QA C2 and its re-read: the photo check walks the whole picture (photocheck.ts), not just its first and last bytes.
export { isPhotoData };

/**
 * Reads a backup file; throws a plain-English message if it isn't one, or if any record or photo in it is damaged. A restore
 * replaces everything, so a half-readable file is refused whole rather than quietly losing what it couldn't read.
 */
export function readBackup(text: string, todayDate: string = today()): { data: Data; photos: Photos } {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error(NOT_OURS); }
  if (!o || typeof o !== 'object' || o.format !== FORMAT || !Array.isArray(o.entries) || !Array.isArray(o.businesses)) throw new Error(NOT_OURS);
  if (typeof o.version === 'number' && Number.isInteger(o.version) && o.version > VERSION) {
    throw new Error('That backup was made by a newer Quarterbook. Update the app, then restore it. Nothing was changed.');
  }
  // QA C3: only the formats this app writes, exactly (a version "3" written as text is not version 3, nor version 2).
  if (o.version !== 1 && o.version !== 2 && o.version !== 3) throw new Error(NOT_OURS);
  const withExtras = o.version !== 1; // versions 2 and 3 always hold a mileage log and a photos section
  const { data: checked, bad } = checkData(o);
  // Version 2 always holds its mileage log and its photos section, even when empty: one missing is a damaged file, and
  // restoring it would replace the trips on this phone with none.
  const noTrips = withExtras && !Array.isArray(o.trips);
  // Every version always holds its settings: a file without them is damaged, not a book with default settings.
  const noSettings = !o.settings || typeof o.settings !== 'object' || Array.isArray(o.settings);
  // A photos section that isn't a list of photos at all means the file itself is damaged.
  const raw = (o.photos && typeof o.photos === 'object' && !Array.isArray(o.photos) ? o.photos : {}) as Record<string, unknown>;
  const broken = (o.photos !== undefined || withExtras) && raw !== o.photos;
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
  if (bad || broken || lost || noTrips || noSettings) {
    const parts = [
      bad ? `${bad} ${bad === 1 ? 'record' : 'records'} in it can't be read` : '',
      noTrips ? 'its mileage log is missing' : '',
      noSettings ? 'its settings are missing' : '',
      broken ? 'its receipt photos are damaged' : '',
      lost ? `${lost} receipt ${lost === 1 ? "photo in it can't" : "photos in it can't"} be read` : '',
    ].filter(Boolean);
    throw new Error(`That backup is damaged: ${parts.join(' and ')}, so it wasn't restored. Nothing was changed.`);
  }
  const data = checked;
  // The same date rule as the Add screen, whose date picker stops at today (rule 41k): a restore can't bring in what entry can't.
  // QA re-read R8: with one day's leeway, because the phone that made the backup may sit in a time zone already a day ahead
  // (an entry saved on 24 November in London is "tomorrow" in Los Angeles at the same moment).
  const latest = addDays(todayDate, 1);
  const future = data.entries.filter(e => e.date > latest).length + data.trips.filter(t => t.date > latest).length;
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
