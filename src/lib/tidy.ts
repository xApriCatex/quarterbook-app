// Removes receipt photos nothing in the book points at any more: from a deleted entry (once its Undo has gone), a removed
// photo, a restore that replaced the book, or a save that failed half-way. One sweep at launch, then a quiet one a little
// after every change. A photo that would not delete is simply tried again at the next sweep (rule 42w).
import { sweepReceipts } from './receipts';
import { onChange, receiptsInUse } from './store';

/** Longer than the Undo bar, so a deleted entry's photos are only removed once it can't come back. */
export const TIDY_DELAY = 16000;

/** One sweep now. Skipped (returns -1) while the saved records could not be read: that is not "no photos in use". */
export function tidyNow(): number {
  const keep = receiptsInUse();
  if (!keep) {
    console.warn('receipt tidy-up skipped: the saved records could not be read, so no photo is deleted');
    return -1;
  }
  return sweepReceipts(keep);
}

let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

/** Sweeps once at launch and again after changes. Safe to call more than once. */
export function startTidy() {
  if (started) return;
  started = true;
  tidyNow();
  onChange(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; tidyNow(); }, TIDY_DELAY);
  });
}
