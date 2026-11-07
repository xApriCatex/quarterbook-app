// Phone storage: SQLite on the device. Nothing leaves the phone.
import * as SQLite from 'expo-sqlite';

import { type Business, checkData, type Data, type Entry } from './model';
import { fromRow, TABLES, type TableName, toRow } from './tables';

const db = SQLite.openDatabaseSync('quarterbook.db');

// Each step runs once, in order; never edit an old step, add a new one.
const MIGRATIONS = [
  `CREATE TABLE business (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, archived INTEGER NOT NULL DEFAULT 0,
     sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
   CREATE TABLE entry (id TEXT PRIMARY KEY NOT NULL, business_id TEXT NOT NULL, flow TEXT NOT NULL, amount INTEGER NOT NULL,
     date TEXT NOT NULL, category TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
   CREATE INDEX entry_date ON entry (date);
   CREATE TABLE setting (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);`,
];

const v = db.getFirstSync<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
for (let i = v; i < MIGRATIONS.length; i++) {
  db.withTransactionSync(() => {
    db.execSync(MIGRATIONS[i]);
    db.execSync(`PRAGMA user_version = ${i + 1}`);
  });
}

const all = <T>(t: TableName) => db.getAllSync<Record<string, unknown>>(`SELECT * FROM ${t}`).map(r => fromRow<T>(t, r));

export function loadAll(): Data {
  const settings: Record<string, unknown> = {};
  let unparsed = 0;
  for (const r of db.getAllSync<{ key: string; value: string }>('SELECT * FROM setting')) {
    try { settings[r.key] = JSON.parse(r.value); } catch { unparsed++; } // a damaged value falls back to the default, and is counted
  }
  // Rows that don't make sense (a damaged file) are left in the database but kept out of the screens.
  const { data, bad } = checkData({ businesses: all<Business>('business'), entries: all<Entry>('entry'), settings });
  problem = bad + unparsed;
  return data;
}

let problem = 0;
/** How many stored records couldn't be read when the app started (0 when all is well). */
export function loadProblem(): number {
  return problem;
}

export function put(t: TableName, obj: { id: string }) {
  const cols = TABLES[t].map(c => c[1]);
  db.runSync(
    `INSERT OR REPLACE INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    toRow(t, obj as Record<string, unknown>) as SQLite.SQLiteBindValue[],
  );
}

export function del(t: TableName, id: string) {
  db.runSync(`DELETE FROM ${t} WHERE id = ?`, id);
}

export function putSetting(key: string, value: unknown) {
  db.runSync('INSERT OR REPLACE INTO setting (key, value) VALUES (?, ?)', key, JSON.stringify(value));
}

/** Replace everything (restore from a backup file, or delete all data with an empty set). */
export function replaceAll(d: Data) {
  db.withTransactionSync(() => {
    for (const t of Object.keys(TABLES) as TableName[]) db.runSync(`DELETE FROM ${t}`);
    db.runSync('DELETE FROM setting');
    d.businesses.forEach(b => put('business', b));
    d.entries.forEach(e => put('entry', e));
    Object.entries(d.settings).forEach(([k, val]) => putSetting(k, val));
  });
}
