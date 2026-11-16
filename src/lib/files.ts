// The steps that join the book to files on the phone: a backup with its photos, a restore with its photos, and the
// year-end PDF. Kept out of the screens so each step (and its Pro check) is tested on its own.
import { type Photos, receiptNames, toBackup } from './backup';
import type { Business, Data } from './model';
import { sharePdf } from './pdf';
import { isPro, NEEDS_PRO } from './pro';
import { readReceipts, release, writeReceipts } from './receipts';
import { getData, replaceAllData } from './store';
import { tidyNow } from './tidy';
import { yearEndHtml, yearEndName } from './yearend';

/** The backup text for the book as it is now, with its receipt photos. Always free. */
export async function backupText(): Promise<string> {
  const d = getData();
  return toBackup(d, await readReceipts(receiptNames(d)));
}

/**
 * Replaces the book with a checked backup. The photos are written first, so the restored entries never point at a photo
 * that isn't there; if the book can't be saved, the photos just written are removed by the tidy-up and nothing changed.
 * Never asks for Pro: a restored book keeps every source, trip and photo it had.
 */
export async function applyRestore(r: { data: Data; photos: Photos }): Promise<void> {
  await writeReceipts(r.photos);
  const names = Object.keys(r.photos);
  try {
    replaceAllData(r.data);
  } finally {
    release(names);
    tidyNow();
  }
}

/** Builds and shares the year-end PDF for one HMRC business (Pro). */
export async function shareYearEnd(bs: Business[], taxYear: number, todayDate: string): Promise<void> {
  if (!isPro()) throw new Error(NEEDS_PRO.pdf);
  await sharePdf(yearEndHtml(getData(), bs, taxYear, todayDate), yearEndName(bs, taxYear));
}
