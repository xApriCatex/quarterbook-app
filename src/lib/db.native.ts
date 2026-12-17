// Phone storage: SQLite on the device. Nothing leaves the phone.
import * as SQLite from 'expo-sqlite';

import { type Business, checkData, type Data, type Entry, isReceiptName, type Trip } from './model';
import { fromRow, TABLES, type TableName, toRow } from './tables';

// Opened on the first read, not when this file loads: an open or upgrade that fails then reaches the store's guarded read,
// which shows the "couldn't open your saved records" bar and refuses saves, instead of crashing the app at launch.
let handle: SQLite.SQLiteDatabase | null = null;
function open(): SQLite.SQLiteDatabase {
  if (handle) return handle;
  const d = SQLite.openDatabaseSync('quarterbook.db');
  const v = d.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
  for (let i = v; i < MIGRATIONS.length; i++) {
    d.withTransactionSync(() => {
      d.execSync(MIGRATIONS[i]);
      d.execSync(`PRAGMA user_version = ${i + 1}`);
    });
  }
  handle = d; // kept only once fully upgraded, so Try again opens and upgrades afresh
  finishTidy(d);
  return d;
}

// Rule 42w: Delete everything notes on the file itself that its leftovers (free pages, write-ahead log) are still to be
// scrubbed, before deleting anything, and clears the note only once the scrub worked. A scrub the file was too busy for,
// or an app closed halfway, is then finished at the next launch instead of waiting for another Delete everything.
const TIDY_OWED = 'tidy_owed';
let cleanupOwed = false;
export const cleanupPending = () => cleanupOwed;

function tidy(d: SQLite.SQLiteDatabase) {
  d.execSync('VACUUM');
  d.execSync('PRAGMA wal_checkpoint(TRUNCATE)');
  d.runSync('DELETE FROM meta WHERE key = ?', TIDY_OWED);
}

function finishTidy(d: SQLite.SQLiteDatabase) {
  try {
    if (!cleanupOwed && !d.getAllSync<{ key: string }>('SELECT * FROM meta').some(r => r.key === TIDY_OWED)) return;
    cleanupOwed = true;
    d.execSync('PRAGMA secure_delete = ON');
    tidy(d);
    cleanupOwed = false;
  } catch (e) { console.warn('storage tidy at launch', e); /* the records are fine; the next launch tries again */ }
}

export function retryCleanup() {
  if (cleanupOwed) finishTidy(open());
  return !cleanupOwed;
}

export function checkWritable() {
  open().runSync('UPDATE setting SET value = value WHERE 0');
}

// Each step runs once, in order; never edit an old step, add a new one.
const MIGRATIONS = [
  `CREATE TABLE business (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0,
     sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
   CREATE TABLE entry (id TEXT PRIMARY KEY NOT NULL, business_id TEXT NOT NULL, flow TEXT NOT NULL, amount INTEGER NOT NULL,
     date TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
   CREATE INDEX entry_date ON entry (date);
   CREATE TABLE setting (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);`,
  // The app's own bookkeeping, never part of the records or a backup: a scrub Delete everything still owes (rule 42w).
  `CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);`,
  // Pro: receipt photo names on an entry (JSON list; NULL = none, as every older row reads), and the mileage log.
  `ALTER TABLE entry ADD COLUMN receipts TEXT;
   CREATE TABLE trip (id TEXT PRIMARY KEY NOT NULL, business_id TEXT NOT NULL, date TEXT NOT NULL, tenths INTEGER NOT NULL,
     vehicle TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);`,
];

const all = <T>(t: TableName) => open().getAllSync<Record<string, unknown>>(`SELECT * FROM ${t}`).map(r => fromRow<T>(t, r));

export function loadAll(): Data {
  const settings: Record<string, unknown> = {};
  let unparsed = 0;
  for (const r of open().getAllSync<{ key: string; value: string }>('SELECT * FROM setting')) {
    try { settings[r.key] = JSON.parse(r.value); } catch { unparsed++; } // a damaged value falls back to the default, and is counted
  }
  // Rows that don't make sense (a damaged file) are left in the database but kept out of the screens.
  const { data, bad } = checkData({ businesses: all<Business>('business'), entries: all<Entry>('entry'), trips: all<Trip>('trip'), settings });
  problem = bad + unparsed;
  return data;
}

/**
 * Every receipt photo name any saved entry row points at, read from the file itself right before a sweep deletes photos,
 * so a row the loader kept out of the screens (a damaged amount, say) still keeps its photos. Null when a row's photo list
 * can't be read at all: then nobody can say which photos are unused, and nothing is deleted.
 */
export function storedReceipts(): Set<string> | null {
  const names = new Set<string>();
  for (const r of open().getAllSync<{ receipts: unknown }>('SELECT receipts FROM entry')) {
    if (r.receipts === null || r.receipts === undefined) continue;
    let list: unknown;
    try { list = JSON.parse(String(r.receipts)); } catch { return null; }
    // QA re-read R2: a name that isn't a well-formed receipt name means the row is damaged and nobody can say which photo
    // it owned, so no photo is deleted at all.
    if (!Array.isArray(list) || !list.every(isReceiptName)) return null;
    list.forEach(n => names.add(n));
  }
  return names;
}

let problem = 0;
/** How many stored records couldn't be read when the app started (0 when all is well). */
export function loadProblem(): number {
  return problem;
}

// Rule 43db: SQLite cuts text off at a NUL character, silently losing the rest of what was typed or pasted. It can't be
// seen or typed on purpose, so it is dropped from every value before SQLite sees it (ids too, so a delete matches).
const noNul = (v: unknown) => (typeof v === 'string' && v.includes('\u0000') ? v.split('\u0000').join('') : v);

export function put(t: TableName, obj: { id: string }) {
  const cols = TABLES[t].map(c => c[1]);
  open().runSync(
    `INSERT OR REPLACE INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    toRow(t, obj as Record<string, unknown>).map(noNul) as SQLite.SQLiteBindValue[],
  );
}

export function del(t: TableName, id: string) {
  open().runSync(`DELETE FROM ${t} WHERE id = ?`, noNul(id) as string);
}

export function putSetting(key: string, value: unknown) {
  open().runSync('INSERT OR REPLACE INTO setting (key, value) VALUES (?, ?)', key, JSON.stringify(value));
}

/** Replace everything (restore from a backup file, or delete all data with an empty set). */
export function replaceAll(d: Data) {
  const db = open();
  db.withTransactionSync(() => {
    for (const t of Object.keys(TABLES) as TableName[]) db.runSync(`DELETE FROM ${t}`);
    db.runSync('DELETE FROM setting');
    d.businesses.forEach(b => put('business', b));
    d.entries.forEach(e => put('entry', e));
    d.trips.forEach(t => put('trip', t));
    Object.entries(d.settings).forEach(([k, val]) => putSetting(k, val));
  });
  problem = 0; // the damaged rows were replaced with the whole new book
}

/**
 * Delete everything. A plain DELETE leaves the old rows readable in the file's free pages and in the write-ahead log, so the
 * delete overwrites them (secure_delete), then the file is rebuilt (VACUUM) and the log emptied (checkpoint TRUNCATE).
 */
export function wipe(d: Data) {
  const db = open();
  db.execSync('PRAGMA secure_delete = ON');
  db.runSync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', TIDY_OWED, '1');
  replaceAll(d);
  problem = 0;
  // The records are already gone; a file still busy here is scrubbed at the next launch, so this never undoes the delete.
  cleanupOwed = true;
  finishTidy(db);
}
