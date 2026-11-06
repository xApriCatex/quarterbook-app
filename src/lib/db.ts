// Browser preview storage (for design review on the PC). The phone uses db.native.ts (SQLite) instead.
import { type Data, DEFAULT_SETTINGS } from './model';
import type { TableName } from './tables';

const KEY = 'quarterbook.v1';
const LISTS: Record<TableName, 'businesses' | 'entries'> = { business: 'businesses', entry: 'entries' };

function read(): Data {
  try {
    const d = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null');
    if (d) return { businesses: [], entries: [], ...d, settings: { ...DEFAULT_SETTINGS, ...d.settings } };
  } catch { /* fall through to an empty book */ }
  return { businesses: [], entries: [], settings: { ...DEFAULT_SETTINGS } };
}

function write(d: Data) {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(d)); } catch { /* storage blocked: preview forgets on reload */ }
}

export function loadAll(): Data {
  return read();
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
