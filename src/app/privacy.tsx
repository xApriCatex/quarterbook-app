// The privacy policy, inside the app, so it can be read without a connection and before anything is asked.
import { Body, H2, Muted, Screen } from '@/components/ui';

export default function Privacy() {
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <H2>Quarterbook collects no data</H2>
      <Body>Quarterbook has no account, no sign-in, no bank connection, no adverts and no analytics. The people who make it never see your records.</Body>

      <H2>Where your records are kept</H2>
      <Body>Your entries, income sources, mileage trips, receipt photos and settings are saved in Quarterbook&apos;s own storage on this phone. Receipt photos are copies kept in the app&apos;s own folder; the photo in your library is not changed or moved. If your phone makes its own backup (for example iCloud Backup), that backup includes them, under your Apple account&apos;s privacy terms.</Body>

      <H2>When anything leaves the phone</H2>
      <Body>Only when you choose to share a file: a quarter pack, a spreadsheet of entries, a year-end PDF or a backup (a backup includes your receipt photos). You pick where it goes in the phone&apos;s share sheet, and what happens to it there is up to you and that app.</Body>
      <Body>A quarter pack holds the business name and type, the form, the tax year and its dates, and each category&apos;s HMRC box, MTD field and totals for each quarter and to date, with no individual entries. A spreadsheet of entries holds every entry in the tax year you chose (date, tax year, quarter, business name and type, money in or out, category, HMRC box, description, amount, note and ID), mileage claims included with their distance and purpose. A year-end PDF holds the business name and type, the tax year, the year&apos;s totals with their HMRC boxes, mileage totals and every entry (date, description, category, amount and how many receipt photos), without the photos or notes. A backup holds your saved records and settings: income sources, every entry with its note and receipt photo names, every mileage trip with its purpose, settings, the receipt photos themselves, record IDs and the times things were made and changed. Whether you own Pro and whether the app lock is on are not in it.</Body>

      <H2>Buying Pro</H2>
      <Body>Quarterbook Pro is bought through Apple. Apple handles the payment; Quarterbook only learns whether this Apple account owns Pro, and remembers that in the phone&apos;s keychain so Pro works offline. To know that, it asks Apple&apos;s App Store whether this Apple account owns Pro when the app opens and each time you come back to it, and asks for the price to show; nothing from your records goes with those requests. Quarterbook makes no other network requests of its own.</Body>

      <H2>Permissions</H2>
      <Body>Quarterbook asks for the camera only when you take a photo of a receipt, and uses Face ID only if you turn on the app lock (the face data stays with iOS; Quarterbook only learns yes or no). Choosing a photo from your library uses the phone&apos;s own picker, which shows Quarterbook only the photo you choose. Restoring a backup uses the phone&apos;s own file picker, which shows only the file you choose.</Body>

      <H2>Deleting your data</H2>
      <Body>Settings, then Delete everything, removes your records, receipt photos and the app's own copies of any exports from this phone, and turns the app lock off. Deleting the app does the same, except that two small notes in the phone&apos;s keychain (whether this phone has Pro, and whether the app lock is on) can stay until the phone is reset. Files you already shared or saved elsewhere, and your phone's own backups, are not touched.</Body>

      <Muted>Last updated 23 November 2026.</Muted>
    </Screen>
  );
}
