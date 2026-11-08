// Getting files out of (and back into) the phone: the share sheet for the spreadsheets and backup; the file picker to restore.
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

export async function shareText(text: string, name: string, mimeType: string) {
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  f.create();
  f.write(text);
  await Sharing.shareAsync(f.uri, { mimeType, dialogTitle: 'Save or send' });
}

/** Removes the copies of exports, backups and picked files left in the app's cache, so Delete everything leaves nothing. */
export function clearFiles() {
  let files: { delete(): void }[] = [];
  try { files = Paths.cache.list(); } catch { return; }
  for (const f of files) {
    try { f.delete(); } catch { /* a file the system is still using goes with the app's next cache clear */ }
  }
}

/** Lets the user pick a backup file; returns its text, or null if they cancelled. */
export async function pickText(): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'public.json', '*/*'], copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.[0]) return null;
  return new File(r.assets[0].uri).textSync();
}
