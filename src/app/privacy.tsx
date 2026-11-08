// The privacy policy, inside the app, so it can be read without a connection and before anything is asked.
import { Body, H2, Muted, Screen } from '@/components/ui';

export default function Privacy() {
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <H2>Quarterbook collects no data</H2>
      <Body>Quarterbook has no account, no sign-in, no bank connection, no adverts and no analytics. The people who make it never see your records.</Body>

      <H2>Where your records are kept</H2>
      <Body>Your entries, income sources and settings are saved in Quarterbook&apos;s own storage on this phone. If your phone makes its own backup (for example iCloud Backup), that backup includes them, under your Apple account&apos;s privacy terms.</Body>

      <H2>When anything leaves the phone</H2>
      <Body>Only when you choose to share a file: a quarter pack, a spreadsheet of entries or a backup. You pick where it goes in the phone&apos;s share sheet, and what happens to it there is up to you and that app.</Body>

      <H2>Permissions</H2>
      <Body>Quarterbook asks for no permissions. Restoring a backup uses the phone&apos;s own file picker, which shows only the file you choose.</Body>

      <H2>Deleting your data</H2>
      <Body>Settings, then Delete everything, removes your records and the app's own copies of any exports from this phone. Deleting the app does the same. Files you already shared or saved elsewhere, and your phone's own backups, are not touched.</Body>

      <Muted>Last updated 7 November 2026.</Muted>
    </Screen>
  );
}
