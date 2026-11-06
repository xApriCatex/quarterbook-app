// The backup file: everything in the book as one JSON file the user keeps (Files, email, wherever they like).
import { type Data, DEFAULT_SETTINGS } from './model';

const FORMAT = 'quarterbook-backup';
const NOT_OURS = "That file isn't a Quarterbook backup.";

export function toBackup(d: Data): string {
  return JSON.stringify({ format: FORMAT, version: 1, savedAt: new Date().toISOString(), ...d }, null, 1);
}

/** Reads a backup file; throws a plain-English message if it isn't one. */
export function fromBackup(text: string): Data {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text); } catch { throw new Error(NOT_OURS); }
  if (o.format !== FORMAT || !Array.isArray(o.entries) || !Array.isArray(o.businesses)) throw new Error(NOT_OURS);
  return {
    businesses: o.businesses as Data['businesses'], entries: o.entries as Data['entries'],
    settings: { ...DEFAULT_SETTINGS, ...(o.settings as object), onboarded: true },
  };
}
