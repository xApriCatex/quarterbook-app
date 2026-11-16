// The year-end PDF on the phone: iOS draws the page (expo-print), then the share sheet offers Files, Mail, print and so on.
// The file sits in the app's cache like every other export, so Delete everything removes it too.
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

export async function sharePdf(html: string, name: string) {
  const made = await Print.printToFileAsync({ html });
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
