// The year-end PDF on the phone: iOS draws the page (expo-print), then the share sheet offers Files, Mail, print and so on.
// The file sits in the app's cache like every other export, so Delete everything removes it too.
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { wipeCount } from './share';

export async function sharePdf(html: string, name: string) {
  const mine = wipeCount();
  const made = await Print.printToFileAsync({ html });
  // Delete everything was tapped while the page was being drawn: the PDF of the deleted book is thrown away, never shared.
  if (mine !== wipeCount()) {
    try { const m = new File(made.uri); if (m.exists) m.delete(); } catch { /* in the cache: the next clean-up removes it */ }
    return;
  }
  const f = new File(Paths.cache, `${name}.pdf`);
  try {
    if (f.exists) f.delete();
    await new File(made.uri).move(f);
  } catch {
    // The page is made but couldn't be renamed: share it under the name iOS gave it rather than not at all.
    await Sharing.shareAsync(made.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save or send' });
    return;
  }
  await Sharing.shareAsync(f.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save or send' });
}
