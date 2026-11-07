// The backup file: everything in the book as one JSON file the user keeps (Files, email, wherever they like).
import { checkData, type Data } from './model';

const FORMAT = 'quarterbook-backup';
const NOT_OURS = "That file isn't a Quarterbook backup. Nothing was changed.";

export function toBackup(d: Data): string {
  return JSON.stringify({ format: FORMAT, version: 1, savedAt: new Date().toISOString(), ...d }, null, 1);
}

/**
 * Reads a backup file; throws a plain-English message if it isn't one, or if any record in it is damaged. A restore replaces
 * everything, so a half-readable file is refused whole rather than quietly losing the entries it couldn't read.
 */
export function fromBackup(text: string): Data {
  let o: Record<string, unknown>;
  try { o = JSON.parse(text.replace(/^﻿/, '')); } catch { throw new Error(NOT_OURS); }
  if (!o || typeof o !== 'object' || o.format !== FORMAT || !Array.isArray(o.entries) || !Array.isArray(o.businesses)) throw new Error(NOT_OURS);
  if (typeof o.version === 'number' && o.version > 1) {
    throw new Error('That backup was made by a newer Quarterbook. Update the app, then restore it. Nothing was changed.');
  }
  const { data, bad } = checkData(o);
  if (bad) {
    throw new Error(`That backup is damaged: ${bad} ${bad === 1 ? 'record' : 'records'} in it can't be read, so it wasn't restored. Nothing was changed.`);
  }
  if (data.businesses.length && data.businesses.every(b => b.archived)) {
    // Restored as it is, there would be nothing to add new entries to and no way back from the Add screen.
    throw new Error("Every income source in that backup is marked as not in use, so it wasn't restored. Nothing was changed.");
  }
  return { ...data, settings: { ...data.settings, onboarded: true } };
}
