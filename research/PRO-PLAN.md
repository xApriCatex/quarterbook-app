# Quarterbook Pro: plan

One non-consumable in-app purchase, `quarterbook.pro`, £19.99 (owner-approved; price shown is always the App Store's own).

## What Pro adds, and what stays free

| Free forever | Pro |
|---|---|
| Logging entries, every screen that reads them | A second (and further) income source |
| The quarter pack, the year CSV, every export | Receipt photos on entries |
| Backup and restore (with photos and trips in it) | Mileage log at HMRC's flat rates |
| The first income source | Year-end PDF summary per business |
| Everything already saved, whatever came from a restore | Face ID / passcode lock |

**Never lock a user's own records.** Every gate is on *adding* a new thing, never on reading, changing, exporting or
deleting what is there. A free user whose restore brings two sources, receipts and trips keeps all of it readable,
editable and in every export and total; only a new source, a new photo or a new trip asks for Pro. An app lock already
on stays on (and can always be turned off) for a user who is not Pro.

## Gating points (each enforced in the data layer, not only by hiding a button)

| Gate | Where | Free path left open |
|---|---|---|
| New income source | `store.saveBusiness`: refused when one exists and not Pro | rename, stop using, use again |
| New receipt photo | `store.saveEntry`: refused when the entry gains a photo name it did not have | keep, view, remove photos |
| New trip | `store.saveTrip`: refused for a new id when not Pro | edit, delete, totals |
| Year-end PDF | `yearend.yearEndHtml` caller `print.yearEndPdf`: refused when not Pro | the quarter pack and CSV |
| App lock on | `lock.setLock(true)`: refused when not Pro | turning it off |

## Purchase layer (assembled, not authored)

`pro-common.ts`, `pro.native.ts`, `pro.ts` copied from Plainbill iOS `unlock*` (rules 40a-40d, 41b counter, 42w
half-registered listeners, 40z re-check on return, shared restore promise, keychain cache) with Dimroom's plain
"store missing" message. Additions:
- **42a:** a build without the store module is free with a plain message; never unlocked, debug or not.
- **Ask to Buy / deferred:** a pending purchase or a `deferred-payment` error shows "waiting for approval", never unlocks.
- **40b:** a keychain read that fails after retries is not "nothing stored": when the store also can't answer, the
  paywall shows a check error instead of silently treating a buyer as free.
- Keychain wrapper `secret.native.ts` / `secret.ts` (browser preview: localStorage).

## Data model changes, and how old saves migrate

- `Entry.receipts?: string[]` (file names only, at most 4). SQLite: migration step 3 adds `entry.receipts TEXT`
  (JSON; NULL = none). Old rows read as no receipts. Web preview: the field is simply absent on old entries.
- `Trip { id, businessId, date, tenths, vehicle: 'car'|'motorcycle', purpose, createdAt, updatedAt }`; `Data.trips`.
  SQLite: migration step 3 creates `trip`. Old saves and old backups have no trips: read as `[]`.
- Backup: version 1 still read. A backup with trips or photos is written as version 2 and carries `photos`
  (`{name: base64}`); an older app then says "made by a newer Quarterbook" instead of dropping trips silently.
  Photos are checked (safe names, JPEG/PNG first bytes, every referenced photo present) before anything is replaced.
- App lock is a per-phone setting kept in the keychain, not in the book: a restore never turns it on or off.

## Receipt files

Picked photos (camera or library, compressed) wait in the cache until Save; Save copies them into
`Documents/receipts/` and only then saves the entry; a failed save removes the copies. Removal is by an orphan sweep
(every file not named by a saved entry, the 8-second Undo entry or a save in progress), never while the records could
not be read. It runs at launch, after the Undo window, after a restore, after Delete everything; a file that would not
delete is simply swept again next time (42w).

## Mileage maths (gov.uk simplified expenses, checked 2026-11-16)

Cars and goods vehicles: 45p a mile for the first 10,000 business miles before 6 April 2026, 55p from the 2026-27
tax year, 25p after 10,000. Motorcycles 24p. Bicycles are not in simplified expenses, so not offered. Landlords
(PIM2220) may use the same rates. The 10,000 miles are counted per HMRC business per tax year (each trade alone, all
lets together), cars and goods vehicles together, in date order. Each trip's claim is the change in the rounded running
total, so the trips always add up to the exact yearly figure. Claims become travel expenses (box 20 / box 29) in every
total, the home screen, set-aside, the quarter pack and the CSV, Pro or not.

## Tests

- Every gate refuses when free and allows when Pro, and leaves the free paths open (store level and screens).
- Mid-life persona: free user restores a Pro backup (two sources, receipts, trips): everything readable, totals
  include trips, editing and deleting work, adding a source/photo/trip asks for Pro.
- Purchase flow (native, mocked expo-iap): buy, cancel, error, pending/deferred, restore found/none/failed, refund,
  offline buyer, half-registered listeners, missing store module stays free, keychain read error.
- Browser preview purchase layer, lock and receipts, imported by their full `.ts` names (42v).
- Mileage maths: 45p/55p year boundary, the 10,000 crossing inside one trip, motorcycle rate, property group,
  rounding adds up to the exact total.
- Receipts: copy on save, removal on failed save, sweep keeps Undo and in-progress, skipped when records unreadable,
  backup round trip, damaged photo refused.
- Migration: an old SQLite file (user_version 2) upgrades and reads its entries unchanged.
- Each gate is mutation-proved with `tools/parking.py` (`tools/prove-pro.py`).
