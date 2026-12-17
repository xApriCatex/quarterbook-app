// The book in memory, mirrored to storage on every change. Screens read it with useData() and refresh by themselves.
import { useSyncExternalStore } from 'react';

import type { BusinessKind } from './categories';
import * as db from './db';
import { type Business, byNewest, type Data, DEFAULT_SETTINGS, type Entry, isEntry, isTrip, newId, type Settings, type Trip, withoutReceipts } from './model';
import { isPro, NEEDS_PRO } from './pro';
import { fmtDate, today } from './taxyear';

/** Plain words for a save that didn't happen (a full phone, mostly). Nothing in memory changes when a save fails. */
export const SAVE_FAILED = "Couldn't save: there may be no room left on this phone. Nothing was changed. Free up some space and try again.";
export const SAVING = 'Quarterbook is still saving. Wait for it to finish, then try again.';

/** Runs a storage step; any failure comes back as one plain-English message, before the screens change. */
function store<T>(step: () => T): T {
  if (readFailed && !retryRead()) throw new Error(READ_FAILED);
  if (db.loadProblem()) throw new Error(READ_FAILED);
  if (justRecovered) { justRecovered = false; throw new Error(READ_BACK); } // the action was worked out on the empty stand-in
  return write(step);
}

function write<T>(step: () => T): T {
  try {
    const result = step();
    setNotice({ saveFailed: false });
    return result;
  } catch (e) {
    console.warn('storage', e);
    setNotice({ saveFailed: true, problem: db.loadProblem() });
    changed();
    throw new Error(SAVE_FAILED);
  }
}

/** When the saved records can't be opened at all, the app shows an empty stand-in but saves nothing over the real ones. */
export const READ_FAILED = "Quarterbook couldn't open your saved records, so it isn't saving anything in case that overwrites them. Close Quarterbook fully and open it again.";
export const READ_BACK = 'Your saved records are back. Nothing was changed; please do that again.';
const blank = (): Data => ({ businesses: [], entries: [], trips: [], settings: { ...DEFAULT_SETTINGS } });
const byTripNewest = (a: Trip, b: Trip) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1);
const sorted = (d: Data): Data => ({
  ...d,
  entries: [...d.entries].sort(byNewest),
  businesses: [...d.businesses].sort((a, b) => a.sort - b.sort),
  trips: [...(d.trips ?? [])].sort(byTripNewest),
});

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
  if (!readFailed && !db.loadProblem()) return retrySaving();
  let next: Data;
  try { next = sorted(db.loadAll()); } catch { return false; }
  justRecovered = readFailed && !db.loadProblem();
  readFailed = false;
  setNotice({ readFailed: false, problem: db.loadProblem(), deleted: null });
  commit(next);
  return !db.loadProblem() && retrySaving();
}

const cleanups = new Map<string, () => boolean>();
let retryRequested = false;
export function runCleanup(name: string, work: () => boolean) {
  let done = false;
  try { if (!readFailed && !notice.saveFailed && !pending.size) done = work(); } catch (e) { console.warn('storage cleanup', e); }
  if (done) cleanups.delete(name); else cleanups.set(name, work);
  setNotice({ cleanupOwed: db.cleanupPending() || cleanups.size > 0 });
  changed();
}

function retrySaving() {
  if (pending.size) { retryRequested = true; return false; }
  if (notice.saveFailed) {
    try { db.checkWritable(); } catch { return false; }
    setNotice({ saveFailed: false });
  }
  db.retryCleanup();
  for (const [name, work] of cleanups) runCleanup(name, work);
  setNotice({ cleanupOwed: db.cleanupPending() || cleanups.size > 0 });
  changed();
  return !notice.cleanupOwed;
}

const changed = () => listeners.forEach(l => l());
function commit(next: Partial<Data>) {
  data = { ...data, ...next };
  changed();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Calls `l` after every change to the book (the receipt tidy-up listens). Returns the way to stop. */
export const onChange = (l: () => void) => subscribe(l);

/**
 * Every receipt photo the book still points at, including the entry whose Undo is still on screen. Null while the saved
 * records could not be read: the stand-in book names no photos, and treating that as "none in use" would delete them all.
 */
export function receiptsInUse(now = Date.now()): Set<string> | null {
  if (readFailed || notice.saveFailed || pending.size) return null;
  // What the saved file itself points at, read now: a row kept out of the screens as damaged still owns its photos.
  let names: Set<string> | null;
  try { names = db.storedReceipts(); } catch (e) { console.warn('storage read (receipts)', e); return null; }
  if (!names) return null;
  for (const e of data.entries) e.receipts?.forEach(n => names.add(n));
  // An Undo can still bring this entry back, so its photos stay (the delete bar shows for 8 seconds; a little extra here).
  recentlyDeleted(now, 15000)?.entry.receipts?.forEach(n => names.add(n));
  return names;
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
type Deletion = { entry: Entry; at: number };
type Notice = { deleted: Deletion | null; flash: { text: string; at: number } | null; problem: number; readFailed: boolean; saveFailed: boolean; savingSlowly: boolean; cleanupOwed: boolean };
let notice: Notice = { deleted: null, flash: null, problem: readFailed ? 0 : db.loadProblem(), readFailed, saveFailed: false, savingSlowly: false, cleanupOwed: db.cleanupPending() };
function setNotice(n: Partial<Notice>) { notice = { ...notice, ...n }; }

const pending = new Map<ReturnType<typeof setTimeout>, boolean>();
export const saveTakingTime = () => [...pending.values()].includes(true);

/** A save includes its file copies, from the first wait until the database records the change or the attempt ends. */
export function beginPendingSave() {
  const publish = () => { setNotice({ savingSlowly: saveTakingTime() }); changed(); };
  const timer = setTimeout(() => { pending.set(timer, true); publish(); }, 3000);
  pending.set(timer, false);
  return () => {
    clearTimeout(timer);
    if (pending.delete(timer)) publish();
    if (pending.size) return;
    if (retryRequested) {
      retryRequested = false;
      retryRead();
    } else if (cleanups.size && !notice.saveFailed) retrySaving();
  };
}

function waitForSaves() {
  if (pending.size) throw new Error(SAVING);
  if (notice.saveFailed && !db.loadProblem()) throw new Error(SAVE_FAILED);
}

export function useNotices(): Notice {
  return useSyncExternalStore(subscribe, () => notice, () => notice);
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
  // Pro: the first income source is free; a further one needs Pro. Sources already in the book (from a restore, say)
  // are never touched by this: they can still be renamed, stopped and used again.
  if (!existing && data.businesses.length >= 1 && !isPro()) throw new Error(NEEDS_PRO.source);
  // Checked here, at the moment of saving, not only by hiding the button: two quick taps on two sources' buttons
  // would otherwise leave none in use, and the app would fall back to the first-run screen.
  if (existing && !existing.archived && b.archived && !data.businesses.some(x => x.id !== existing.id && !x.archived)) {
    throw new Error(`${existing.name} is your only income source in use, so it has to stay on. Add another first if you want to stop using this one.`);
  }
  const next: Business = existing
    ? { ...existing, ...b }
    : { id: newId(), name: b.name, kind: b.kind, archived: false, sort: nextSort(), createdAt: Date.now() };
  store(() => db.put('business', next));
  commit({ businesses: [...data.businesses.filter(x => x.id !== next.id), next].sort((x, y) => x.sort - y.sort) });
  return next;
}

/** Rule 43dg: a new source goes after the last one, even when a restored book's order has gaps (never the count). */
const nextSort = () => data.businesses.reduce((m, x) => Math.max(m, x.sort), -1) + 1;

export const activeBusinesses = (d: Data) => d.businesses.filter(b => !b.archived);

// ---- entries ----
export type EntryInput = Omit<Entry, 'id' | 'createdAt' | 'updatedAt'>;
/**
 * QA H6: the date is checked against today at the moment of saving, not only by the date picker when it was chosen: a phone
 * whose clock went back since would otherwise save a record dated after today, which its own backup then refuses to restore.
 */
export const futureDate = (date: string, day = today()) => `That date (${fmtDate(date)}) is after today (${fmtDate(day)}), so it wasn't saved. Choose the date again, or check this phone's date and time. Nothing was changed.`;

export const BAD_ENTRY = "This entry can't be saved: the date must be between 1900 and 2999 and the amount up to £9,999,999.99, with a category for this income source. Nothing was changed.";

export function saveEntry(input: EntryInput, id?: string): Entry {
  const now = Date.now();
  const existing = id ? data.entries.find(e => e.id === id) : undefined;
  let e: Entry = existing ? { ...existing, ...input, updatedAt: now } : { ...input, id: newId(), createdAt: now, updatedAt: now };
  if (e.receipts && !e.receipts.length) e = withoutReceipts(e);
  // Pro: adding a photo needs Pro. Photos the entry already has stay and can be removed by anyone.
  if (!isPro() && e.receipts?.some(n => !existing?.receipts?.includes(n))) throw new Error(NEEDS_PRO.receipt);
  // Rule 41x/41y: the same limits the app uses when it opens its records. An entry it could not read back (a date
  // before 1900, an amount over the most the pad types) would vanish on the next launch and block every backup.
  if (!isEntry(e, new Map(data.businesses.map(b => [b.id, b.kind])))) throw new Error(BAD_ENTRY);
  // QA re-read R8: today is read once, so the message never names a different day from the check; and an edit that keeps the
  // entry's own date is not refused (a record saved in a time zone a day ahead stays editable).
  const day = today();
  if (e.date > day && e.date !== existing?.date) throw new Error(futureDate(e.date, day));
  store(() => db.put('entry', e));
  commit({ entries: [...data.entries.filter(x => x.id !== e.id), e].sort(byNewest) });
  // Only a convenience (which source the next entry starts on): the entry itself is already safe.
  if (data.settings.lastBusinessId !== e.businessId) { try { setSetting('lastBusinessId', e.businessId); } catch { /* fine */ } }
  return e;
}

/** QA re-read R7: what a delete says when the record changed between the confirm box and the delete (a restore, say). */
export const CHANGED_SINCE = "That record changed since you asked to delete it (a restore or another edit), so it wasn't deleted. Have a look at it and try again if you still want it gone.";

/**
 * `confirmed` is the `updatedAt` of the record the person agreed to delete: if the record is no longer that one (replaced by
 * a restore with the same id, or edited), nothing is deleted and CHANGED_SINCE is thrown.
 */
export function removeEntry(id: string, confirmed?: number | Entry) {
  waitForSaves();
  const entry = data.entries.find(x => x.id === id);
  if (!entry) return;
  if (confirmed !== undefined && (typeof confirmed === 'number' ? entry.updatedAt !== confirmed : entry !== confirmed)) throw new Error(CHANGED_SINCE);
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

export function undoDelete(token = notice.deleted) {
  if (!token || token !== recentlyDeleted(Date.now())) return;
  const entry = token.entry;
  // Nothing to bring back if its income source has gone since (a restore or "delete everything" in between).
  if (data.entries.some(e => e.id === entry.id) || !data.businesses.some(b => b.id === entry.businessId)) { setNotice({ deleted: null }); changed(); return; }
  store(() => db.put('entry', entry));
  setNotice({ deleted: null });
  commit({ entries: [...data.entries, entry].sort(byNewest) });
}

/** A short message for the bar on the main screens ("Saved −£12.50 · Repairs and maintenance"). */
export function setFlash(text: string) {
  setNotice({ flash: { text, at: Date.now() }, deleted: null });
  changed();
}

export function lastFlash(now: number, withinMs = 5000) {
  const f = notice.flash;
  return f && fresh(f.at, now, withinMs) ? f : null;
}

// ---- mileage ----
export type TripInput = Omit<Trip, 'id' | 'createdAt' | 'updatedAt'>;
export const BAD_TRIP = "This trip can't be saved: the date must be between 1900 and 2999 and the distance between 0.1 and 99,999.9 miles, for one of your income sources. Nothing was changed.";

export function saveTrip(input: TripInput, id?: string): Trip {
  const now = Date.now();
  const existing = id ? data.trips.find(t => t.id === id) : undefined;
  // Pro: logging a new trip needs Pro. Trips already in the book still count and can be changed or deleted.
  if (!existing && !isPro()) throw new Error(NEEDS_PRO.trip);
  const t: Trip = existing ? { ...existing, ...input, updatedAt: now } : { ...input, id: newId(), createdAt: now, updatedAt: now };
  t.purpose = t.purpose.trim();
  if (!isTrip(t, new Map(data.businesses.map(b => [b.id, b.kind])))) throw new Error(BAD_TRIP);
  const day = today(); // QA re-read R8, as for entries
  if (t.date > day && t.date !== existing?.date) throw new Error(futureDate(t.date, day));
  store(() => db.put('trip', t));
  commit({ trips: [...data.trips.filter(x => x.id !== t.id), t].sort(byTripNewest) });
  return t;
}

export function removeTrip(id: string, confirmed?: number | Trip) {
  waitForSaves();
  const trip = data.trips.find(t => t.id === id);
  if (!trip) return;
  if (confirmed !== undefined && (typeof confirmed === 'number' ? trip.updatedAt !== confirmed : trip !== confirmed)) throw new Error(CHANGED_SINCE);
  store(() => db.del('trip', id));
  commit({ trips: data.trips.filter(t => t.id !== id) });
}

// ---- settings ----
export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  store(() => db.putSetting(key, value));
  commit({ settings: { ...data.settings, [key]: value } });
}

// ---- the whole book ----
/** Replaces the whole book. If storage refuses, it throws and nothing (records or settings) has changed. */
export function replaceAllData(next: Data) {
  // Codex 1.0.1 read: a confirmed restore replaces the whole book, so a few damaged rows (which block ordinary saves)
  // must not block it, as they did not in 1.0. Only a book that could not be opened at all still refuses.
  if (readFailed || justRecovered) store(() => db.replaceAll(next));
  else write(() => db.replaceAll(next));
  setNotice({ deleted: null, flash: null, problem: 0 }); // an Undo from before would bring back an entry from the old book
  commit(sorted(next));
}

/** Deletes the whole book and every copy the app keeps of it (the preview's damaged-data copy; SQLite's leftover pages). */
export function deleteEverything(confirmed?: Data) {
  waitForSaves();
  if (confirmed && confirmed !== data) throw new Error(CHANGED_SINCE);
  const next = blank();
  // A confirmed reset may clear damaged rows. Ordinary saves leave them in place.
  if (readFailed || justRecovered) store(() => db.wipe(next));
  else write(() => db.wipe(next));
  setNotice({ deleted: null, flash: null, problem: 0, cleanupOwed: db.cleanupPending() || cleanups.size > 0 });
  commit(next);
}
