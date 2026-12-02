// Browser preview storage (for design review on the PC). The phone uses db.native.ts (SQLite) instead.
import { checkData, type Data, DEFAULT_SETTINGS, isReceiptName } from './model';
import type { TableName } from './tables';

const KEY = 'quarterbook.v1';
/** Where a copy of stored data that couldn't be read is kept, so the next save doesn't wipe it for good. */
export const RESCUE_KEY = 'quarterbook.v1.unreadable';
export const SAVE_FAILED = "Couldn't save: there's no room left on this device. Nothing was changed. Free up some space and try again.";
const LISTS: Record<TableName, 'businesses' | 'entries' | 'trips'> = { business: 'businesses', entry: 'entries', trip: 'trips' };

const empty = (): Data => ({ businesses: [], entries: [], trips: [], settings: { ...DEFAULT_SETTINGS } });
let problem = 0; // records found unreadable at start

function storage(): Storage | undefined {
  try { return globalThis.localStorage ?? undefined; } catch { return undefined; }
}

function read(): Data {
  const raw = storage()?.getItem(KEY);
  problem = 0;
  if (raw == null) return empty();
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { parsed = undefined; }
  const { data, bad } = parsed === undefined ? { data: empty(), bad: 1 } : checkData(parsed);
  if (bad) {
    problem = Math.max(problem, bad);
    try { if (!storage()?.getItem(RESCUE_KEY)) storage()?.setItem(RESCUE_KEY, raw); } catch { /* nowhere to keep it */ }
  }
  return data;
}

function write(d: Data) {
  const s = storage();
  if (!s) throw new Error(SAVE_FAILED);
  try { s.setItem(KEY, JSON.stringify(d)); } catch { throw new Error(SAVE_FAILED); }
}

/** Every receipt photo name the stored book (and the kept copy of damaged data) points at, read just before a sweep
 *  deletes photos. Null when the stored text can't be read: then nothing is deleted. */
export function storedReceipts(): Set<string> | null {
  const names = new Set<string>();
  for (const key of [KEY, RESCUE_KEY]) {
    const raw = storage()?.getItem(key);
    if (raw === null || raw === undefined) continue;
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return null; }
    const entries = (parsed as { entries?: unknown } | null)?.entries;
    if (entries === undefined) continue;
    if (!Array.isArray(entries)) return null;
    for (const e of entries) {
      const list = (e as { receipts?: unknown } | null)?.receipts;
      if (list === undefined || list === null) continue;
      if (!Array.isArray(list) || !list.every(isReceiptName)) return null; // QA re-read R2: a damaged name stops the sweep
      list.forEach(n => names.add(n));
    }
  }
  return names;
}

export function loadAll(): Data {
  return read();
}

/** How many stored records couldn't be read when the app started (0 when all is well). */
export function loadProblem(): number {
  return problem;
}

export function put(t: TableName, obj: { id: string }) {
  const d = read();
  const list = d[LISTS[t]] as { id: string }[];
  (d[LISTS[t]] as { id: string }[]) = [...list.filter(x => x.id !== obj.id), obj];
  write(d);
}

export function del(t: TableName, id: string) {
  const d = read();
  (d[LISTS[t]] as { id: string }[]) = (d[LISTS[t]] as { id: string }[]).filter(x => x.id !== id);
  write(d);
}

export function putSetting(key: string, value: unknown) {
  const d = read();
  (d.settings as Record<string, unknown>)[key] = value;
  write(d);
}

export function replaceAll(d: Data) {
  write(d);
}

let cleanupOwed = false;
export const cleanupPending = () => cleanupOwed;
export function retryCleanup() {
  if (!cleanupOwed) return true;
  try {
    const s = storage();
    if (!s) return false;
    s.removeItem(RESCUE_KEY);
    cleanupOwed = false;
  } catch { /* the book is already saved; leave the cleanup owed */ }
  return !cleanupOwed;
}

export function checkWritable() {
  const s = storage();
  if (!s) throw new Error(SAVE_FAILED);
  s.setItem(KEY, s.getItem(KEY) ?? JSON.stringify(empty()));
}

/** Delete everything: the records, and the copy of damaged data kept aside, so nothing about the user stays behind. */
export function wipe(d: Data) {
  write(d);
  problem = 0;
  cleanupOwed = true;
  retryCleanup();
}
