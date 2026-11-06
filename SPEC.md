# Quarterbook: product spec

Working name checked 2026-10-05 (`namecheck.py`): no clashing apps on either store; quarterbook.co.uk and quarterbook.app free.
Trademarks (UK IPO, USPTO) still to check by hand before the name is final.
Why this app: `../reports/2026-10-05-money-verdict.md`. Research behind every decision: `../reports/research/` (design playbook,
MTD rules, competitors, forums) and `../reports/dossier/money-logs-findings.md` (579 one- and two-star reviews).

## Who it is for
UK sole traders and landlords who must keep Making Tax Digital (MTD) records, especially people with **more than one income
source** (two trades, or a trade plus a rental) who don't want accounting software, a new bank, or a monthly fee.
The April 2027 wave (qualifying income over £30k, about 970k people) is the launch target.

## The promise
"Your MTD records, kept on your phone in seconds. No account, no bank login, no monthly fee."

## Rules that come from the research (do not break)
- **Logging is fast**: amount first, three taps for a repeat item. Logging friction is the main reason people quit money apps.
- **Categories are HMRC's own** (SA103F self-employment boxes 15-30, SA105 property boxes 20-29 and 44), named in plain words.
  The totals then always match what HMRC asks for. Users never pick a box number.
- **Each income source is its own business** (self-employment or UK property). Totals, quarters and exports are per business.
- **Updates are cumulative.** HMRC's quarterly updates are tax-year-to-date totals from 6 April (HMRC end-to-end service guide).
  Standard quarters: 6 Apr-5 Jul, 6 Jul-5 Oct, 6 Oct-5 Jan, 6 Jan-5 Apr; due 7 Aug, 7 Nov, 7 Feb, 7 May.
- **Export is always free.** Never lock a user's own records, never paywall on launch. Locked records and surprise paywalls
  were 84 of the complaints.
- **No account, no bank login, data on the phone.** Backup must be obvious from day one (lost data: 31 complaints).
- **"Set aside", never "Tax due".** A percentage the user picks, with "A rough guide to help you save, not tax advice."
- **Never file with HMRC in v1** (HMRC is not accepting new products for 2026-27). The quarter export feeds free or cheap
  bridging tools (My Tax Digital free; VitalTax, 123 Sheets about £30 a year).
- Money is stored in whole pence; dates as YYYY-MM-DD (no time zones in tax dates).

## Look
Calm ledger paper, light and dark following the phone. Warm off-white page, ink text, one deep green for money in.
Money in shows "+" and green; money out shows "−" in the normal ink colour (never colour alone). Figures in fixed-width
digits. Serif headings, system text. No gradients, glow, emoji icons or decorative charts. Every text style sets a line height;
headings stop growing at 1.6x; side-by-side rows stack at large text sizes (Dimroom lessons).

## Slice 1 (the pilot, free path in Expo Go)
1. **Welcome**: the promise, then "What's your first income source?" with a name and a type (self-employed work or rental
   property). One screen, then straight to the app.
2. **Add** (sheet): big amount display and number pad; Money out / Money in; business (only when there is more than one);
   category; date (Today / Yesterday / pick); "What was it?" description. A row of recent items fills everything but the amount
   in one tap. The description remembers its category ("Screwfix" goes to repairs). Saving says what was saved.
3. **Quarter** (home): tax year and current quarter, "Next update due 7 Nov 2026 · in 33 days", one card per business with
   money in, money out and profit for the tax year so far and for this quarter, the set-aside figure, and recent entries.
4. **Entries**: everything, newest first, grouped by month, filter by business; tap to edit; delete with undo.
5. **Export**: pick the tax year. Per business, the "Quarter pack" spreadsheet: every HMRC category with its box number,
   MTD field name, this quarter, and tax year to date. Plus "All entries" spreadsheet (for an accountant) and the backup file.
   Explains in two lines how to send the figures through a bridging tool.
6. **Settings**: businesses (add, rename, archive), set-aside %, haptics, backup and restore, delete everything, privacy note.

## Slice 2 and later (in order)
- Receipt photos on an entry (expo-image-picker works in Expo Go), kept with the backup; "keep until 31 Jan 20xx".
- Business-use share (phone 40%) and splitting one cost across businesses.
- Mileage log at HMRC's rate per tax year (55p to 10,000 miles from 6 Apr 2026, then 25p; 45p before), with the mile counter.
- Year-end PDF per business; trading and property allowance comparison (£1,000 each) shown as information.
- Calendar-quarter option; recurring items as drafts to confirm; CSV import of a bank statement.
- Needs the Apple Developer account: iCloud automatic backup, Face ID lock, receipt scanner and reading the total,
  widgets and Shortcuts (including the Apple Pay "Transaction" automation), one-time Pro unlock (about £19.99).
- Stage 2 (2027-28): direct HMRC filing, once HMRC reopens to new products.

## Checks before the owner sees each slice
In `quarterbook/`: `npm test`, `npm run typecheck`, `npx expo lint`. Then, with the web preview running on port 8082
(`npx expo start --web --port 8082` in `quarterbook/`): `node tools/qb-appshot.js data/shots/qb-light light`, the same with
`dark`, and `node tools/qb-bigtext.js data/shots/qb-big` (phone-size screenshots, normal and largest text), read by Claude first.
Phone: `python tools/phoneqr.py quarterbook 8082`, then `PHONE-CHECKLIST.md`.
