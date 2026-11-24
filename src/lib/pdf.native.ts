// The year-end PDF on the phone: iOS draws the page (expo-print), then the share sheet offers Files, Mail, print and so on.
// The file sits in the app's cache like every other export, so Delete everything removes it too.
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { AppState } from 'react-native';

import { inTurn, wipeCount } from './share';

const drop = (uri: string) => {
  try { const m = new File(uri); if (m.exists) m.delete(); } catch { /* in the cache: the next clean-up removes it */ }
};

/**
 * `recheck` throws if the PDF may no longer be shared (Pro gone, say). Rule 43l: it runs after the page is drawn, right
 * before the share sheet, together with the foreground check, so a "yes" from before the drawing is never acted on.
 */
export async function sharePdf(html: string, name: string, recheck: () => void = () => {}) {
  const mine = wipeCount();
  const made = await Print.printToFileAsync({ html });
  // Delete everything was tapped while the page was being drawn: the PDF of the deleted book is thrown away, never shared.
  if (mine !== wipeCount()) return drop(made.uri);
  // QA re-read R5: renamed and shared in the one share queue, so two PDFs (or a PDF and a spreadsheet) of the same name never
  // write the same file while one is on its way to the share sheet, and a wipe while it waited is noticed.
  return inTurn(() => shareMade(made.uri, name, mine, recheck));
}

async function shareMade(madeUri: string, name: string, mine: number, recheck: () => void) {
  if (mine !== wipeCount()) return drop(madeUri);
  let uri = madeUri;
  const f = new File(Paths.cache, `${name}.pdf`);
  try {
    if (f.exists) f.delete();
    await new File(madeUri).move(f);
    uri = f.uri;
  } catch {
    // The page is made but couldn't be renamed: share it under the name iOS gave it rather than not at all.
  }
  try {
    recheck();
  } catch (e) {
    drop(uri);
    throw e;
  }
  // The person left the app while the page was drawn: no share sheet pops up behind them.
  if (mine !== wipeCount() || AppState.currentState !== 'active') return drop(uri);
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save or send' });
}
