// The book in memory, mirrored to storage on every change. Screens read it with useData() and refresh by themselves.
import { useSyncExternalStore } from 'react';

import type { BusinessKind } from './categories';
import * as db from './db';
import { type Business, byNewest, type Data, DEFAULT_SETTINGS, type Entry, isEntry, newId, type Settings } from './model';

/** Plain words for a save that didn't happen (a full phone, mostly). Nothing in memory changes when a save fails. */
export const SAVE_FAILED = "Couldn't save: there may be no room left on this phone. Nothing was changed. Free up some space and try again.";

/** Runs a storage step; any failure comes back as one plain-English message, before the screens change. */
function store<T>(step: () => T): T {
  if (readFailed && !retryRead()) throw new Error(READ_FAILED);
  if (justRecovered) { justRecovered = false; throw new Error(READ_BACK); } // the action was worked out on the empty stand-in
  try { return step(); } catch (e) { console.warn('storage', e); throw new Error(SAVE_FAILED); }
}

/** When the saved records can't be opened at all, the app shows an empty stand-in but saves nothing over the real ones. */
export const READ_FAILED = "Quarterbook couldn't open your saved records, so it isn't saving anything in case that overwrites them. Close Quarterbook fully and open it again.";
export const READ_BACK = 'Your saved records are back. Nothing was changed; please do that again.';
const blank = (): Data => ({ businesses: [], entries: [], settings: { ...DEFAULT_SETTINGS } });
const sorted = (d: Data): Data => ({ ...d, entries: [...d.entries].sort(byNewest), businesses: [...d.businesses].sort((a, b) => a.sort - b.sort) });

// A read that throws is not "no records yet": an empty book that then saved would replace the real one.
let readFailed = false;
let justRecovered = false;
function firstRead(): Data {
  try { return sorted(db.loadAll()); } catch (e) { console.warn('storage read', e); readFailed = true; return blank(); }
}
let data: Data = firstRead();
const listeners = new Set<() => void>();

/** Tries the read again; on success the real records replace the stand-in. */
export function retryRead(): boolean {
  if (!readFailed) return true;
  try { data = sorted(db.loadAll()); } catch { return false; }
  readFailed = false; justRecovered = true;
  setNotice({ readFailed: false, problem: db.loadProblem() });
  listeners.forEach(l => l());
  return true;
}

function commit(next: Partial<Data>) {
  data = { ...data, ...next };
  listeners.forEach(l => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useData(): Data {
  return useSyncExternalStore(subscribe, () => data, () => data);
}

export function getData(): Data {
  return data;
}

/** How many saved records couldn't be read when the app opened; a copy was kept, nothing was overwritten. */
export const unreadableAtStart = () => db.loadProblem();

// What the message bar shows. Kept as one value that is replaced on every change, so a screen can select it
// (useNotices) instead of calling into the store while it draws.
type Notice = { deleted: { entry: Entry; at: number } | null; flash: { text: string; at: number } | null; problem: number; readFailed: boolean };
let notice: Notice = { deleted: null, flash: null, problem: readFailed ? 0 : db.loadProblem(), readFailed };
function setNotice(n: Partial<Notice>) { notice = { ...notice, ...n }; }

export function useNotices(): Notice {
  return useSyncExternalStore(subscribe, () => notice, () => notice);
}

/** The "some saved data couldn't be read" bar has been read and dismissed. */
export function dismissProblem() {
  setNotice({ problem: 0 });
  commit({});
}

// ---- businesses ----
/** Names are compared the way a person reads them: case and extra spaces don't make a new one. */
const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

export function saveBusiness(b: Partial<Business> & { name: string; kind: BusinessKind }): Business {
  b = { ...b, name: b.name.trim().replace(/\s+/g, ' ') };
  if (!b.name) throw new Error('Give the income source a name.');
  const twin = data.businesses.find(x => x.id !== b.id && sameName(x.name, b.name));
  if (twin) throw new Error(`You already have an income source called ${twin.name}${twin.archived ? ' (not in use; you can use it again from this screen)' : ''}.`);
  const existing = b.id ? data.businesses.find(x => x.id === b.id) : undefined;
  // Checked here, at the moment of saving, not only by hiding the button: two quick taps on two sources' buttons
  // would otherwise leave none in use, and the app would fall back to the first-run screen.
  if (existing && !existing.archived && b.archived && !data.businesses.some(x => x.id !== existing.id && !x.archived)) {
    throw new Error(`${existing.name} is your only income source in use, so it has to stay on. Add another first if you want to stop using this one.`);
  }
  const next: Business = existing
    ? { ...existing, ...b }
    : { id: newId(), name: b.name, kind: b.kind, archived: false, sort: data.businesses.length, createdAt: Date.now() };
  store(() => db.put('business', next));
  commit({ businesses: [...data.businesses.filter(x => x.id !== next.id), next].sort((x, y) => x.sort - y.sort) });
  return next;
}

export const activeBusinesses = (d: Data) => d.businesses.filter(b => !b.archived);

// ---- entries ----
export type EntryInput = Omit<Entry, 'id' | 'createdAt' | 'updatedAt'>;
export const BAD_ENTRY = "This entry can't be saved: the date must be between 1900 and 2999 and the amount up to £9,999,999.99, with a category for this income source. Nothing was changed.";

export function saveEntry(input: EntryInput, id?: string): Entry {
  const now = Date.now();
  const existing = id ? data.entries.find(e => e.id === id) : undefined;
  const e: Entry = existing ? { ...existing, ...input, updatedAt: now } : { ...input, id: newId(), createdAt: now, updatedAt: now };
  // Rule 41x/41y: the same limits the app uses when it opens its records. An entry it could not read back (a date
  // before 1900, an amount over the most the pad types) would vanish on the next launch and block every backup.
  if (false && !isEntry(e, new Map(data.businesses.map(b => [b.id, b.kind])))) throw new Error(BAD_ENTRY);
  store(() => db.put('entry', e));
  commit({ entries: [...data.entries.filter(x => x.id !== e.id), e].sort(byNewest) });
  // Only a convenience (which source the next entry starts on): the entry itself is already safe.
  if (data.settings.lastBusinessId !== e.businessId) { try { setSetting('lastBusinessId', e.businessId); } catch { /* fine */ } }
  return e;
}

export function removeEntry(id: string) {
  const entry = data.entries.find(x => x.id === id);
  if (!entry) return;
  store(() => db.del('entry', id));
  setNotice({ deleted: { entry, at: Date.now() }, flash: null });
  commit({ entries: data.entries.filter(x => x.id !== id) });
}

/**
 * Whether a message stamped `at` is still worth showing at `now`. A message up to a second newer than `now` counts (the bar's
 * clock ticks once a second); one far "in the future" means the phone's clock was moved back, and it would otherwise never expire.
 */
export function fresh(at: number, now: number, withinMs: number): boolean {
  const age = now - at;
  return age > -1500 && age < withinMs;
}

/** The entry deleted in the last few seconds, for the Undo bar. */
export function recentlyDeleted(now: number, withinMs = 8000) {
  const d = notice.deleted;
  return d && fresh(d.at, now, withinMs) ? d : null;
}

export function undoDelete() {
  const entry = notice.deleted?.entry;
  // Nothing to bring back if its income source has gone since (a restore or "delete everything" in between).
  if (!entry || !data.businesses.some(b => b.id === entry.businessId)) { setNotice({ deleted: null }); commit({}); return; }
  store(() => db.put('entry', entry));
  setNotice({ deleted: null });
  commit({ entries: [...data.entries, entry].sort(byNewest) });
}

/** A short message for the bar on the main screens ("Saved −£12.50 · Repairs and maintenance"). */
export function setFlash(text: string) {
  setNotice({ flash: { text, at: Date.now() }, deleted: null });
  commit({});
}

export function lastFlash(now: number, withinMs = 5000) {
  const f = notice.flash;
  return f && fresh(f.at, now, withinMs) ? f : null;
}

// ---- settings ----
export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  store(() => db.putSetting(key, value));
  commit({ settings: { ...data.settings, [key]: value } });
}

// ---- the whole book ----
/** Replaces the whole book. If storage refuses, it throws and nothing (records or settings) has changed. */
export function replaceAllData(next: Data) {
  store(() => db.replaceAll(next));
  setNotice({ deleted: null, flash: null }); // an Undo from before would bring back an entry from the old book
  commit({ ...next, entries: [...next.entries].sort(byNewest), businesses: [...next.businesses].sort((a, b) => a.sort - b.sort) });
}

/** Deletes the whole book and every copy the app keeps of it (the preview's damaged-data copy; SQLite's leftover pages). */
export function deleteEverything() {
  const next = blank();
  store(() => db.wipe(next));
  setNotice({ deleted: null, flash: null, problem: 0 });
  commit(next);
}
