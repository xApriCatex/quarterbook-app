// HMRC's simplified expenses for vehicles: a flat rate per business mile instead of the real running costs.
// gov.uk/simpler-income-tax-simplified-expenses/vehicles-, checked 16 November 2026:
//   cars and goods vehicles: first 10,000 business miles 45p a mile before 6 April 2026, 55p from the 2026-27 tax year;
//   25p a mile after 10,000; motorcycles 24p. Bicycles are not in simplified expenses, so they are not offered.
// After 10,000 miles, 35p from 6 April 2027 (the 2027-28 tax year): Budget 2026, Overview of Tax Legislation and Rates,
//   section 2.7 "Approved Mileage Allowance Payments (AMAPs) and Self-Employed Simplified Mileage Rates", "for business
//   mileage above 10,000 miles from 25 pence to 35 pence per mile ... from 6 April 2027", read 28 November 2026:
//   https://www.gov.uk/government/publications/budget-2026-overview-of-tax-legislation-and-rates-ootlar
//   (to be made by statutory instrument before 2027-28; motorcycles are a single rate and are not changed).
// Landlords may use the same rates (HMRC Property Income Manual PIM2220).
import type { BusinessKind } from './categories';
import type { Business, Entry, Trip, Vehicle } from './model';
import { taxYearOf } from './taxyear';

export const THRESHOLD_MILES = 10_000;
/** The first tax year (2026-27, starting 6 April 2026) at the 55p car rate. */
export const RATE_55_FROM = 2026;

/** Pence per mile for cars and goods vehicles in the first 10,000 business miles of a tax year. */
export const carRate = (taxYear: number) => (taxYear >= RATE_55_FROM ? 55 : 45);
/** The first tax year (2027-28, starting 6 April 2027) at 35p after 10,000 miles (Budget 2026, see above). */
export const RATE_AFTER_35_FROM = 2027;
/** Pence per mile for cars and goods vehicles after the first 10,000 business miles of a tax year. */
export const carRateAfter = (taxYear: number) => (taxYear >= RATE_AFTER_35_FROM ? 35 : 25);
export const MOTORCYCLE_RATE = 24;

/**
 * QA C5: the first tax year the flat rate may be claimed. Trades: simplified expenses began in 2013-14. Landlords: from
 * 6 April 2017 (2017-18; HMRC's property mileage rates page); the earlier informal concession had ended. A trip before then
 * is kept in the log but claims nothing, as the real running costs would have to be worked out instead.
 */
export const FLAT_RATE_FROM: Record<BusinessKind, number> = { self: 2013, property: 2017 };
export const flatRateAllowed = (kind: BusinessKind, taxYear: number) => taxYear >= FLAT_RATE_FROM[kind];

/**
 * The note shown for a tax year before the flat rate became law for this kind of business. QA re-read R11: before 2017-18
 * landlords could use the rates only by HMRC's earlier concession, which had conditions this app can't check, so the trip
 * claims nothing here and the note says how to claim it rather than telling everyone to use real running costs.
 */
export function beforeFlatRate(kind: BusinessKind): string {
  const from = `${FLAT_RATE_FROM[kind]}-${String((FLAT_RATE_FROM[kind] + 1) % 100).padStart(2, '0')}`;
  return kind === 'property'
    ? `The flat rate became law for landlords from the ${from} tax year. Before that, HMRC allowed it only by concession, with conditions Quarterbook can't check, so a trip before then is kept here but claims nothing. For those years, add either the flat-rate amount (if the concession applied to you) or the vehicle's real business running costs as an expense yourself.`
    : `Trades could only use the flat rate from the ${from} tax year, so a trip before that is kept here but claims nothing. For those years, add the vehicle's real business running costs as expenses instead.`;
}

export const VEHICLE_NAME: Record<Vehicle, string> = { car: 'Car or van', motorcycle: 'Motorcycle' };

/** The claim, in pence, for the first `tenths` tenths of a mile of the year: exact, not yet rounded (a tenth at 55p is 5.5p). */
export function claimFor(tenths: number, vehicle: Vehicle, taxYear: number): number {
  if (vehicle === 'motorcycle') return (tenths * MOTORCYCLE_RATE) / 10;
  const first = Math.min(tenths, THRESHOLD_MILES * 10);
  return (first * carRate(taxYear) + (tenths - first) * carRateAfter(taxYear)) / 10;
}

/**
 * Each trip's claim in pence. The 10,000 miles are counted per HMRC business per tax year (each trade on its own, all UK
 * lets together), cars and goods vehicles together, in date order; motorcycles have one rate, so they are kept apart.
 * A trip's claim is the change in the rounded running total, so the trips of a year always add up to the exact yearly
 * figure, and the trip that crosses 10,000 miles is split between the two rates.
 */
export function tripClaims(trips: Trip[], businesses: Business[]): Map<string, number> {
  const kind = new Map(businesses.map(b => [b.id, b.kind]));
  const groups = new Map<string, { kind: BusinessKind; year: number; list: Trip[] }>();
  for (const t of trips) {
    const k = kind.get(t.businessId);
    if (!k) continue;
    const year = taxYearOf(t.date);
    const key = `${k === 'self' ? t.businessId : 'property'}|${year}|${t.vehicle}`;
    const g = groups.get(key);
    if (g) g.list.push(t); else groups.set(key, { kind: k, year, list: [t] }); // QA M5: added to, never copied per trip
  }
  const out = new Map<string, number>();
  for (const { kind: k, year, list } of groups.values()) {
    if (!flatRateAllowed(k, year)) { list.forEach(t => out.set(t.id, 0)); continue; }
    list.sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1));
    let miles = 0;
    let claimed = 0;
    for (const t of list) {
      miles += t.tenths;
      const total = Math.round(claimFor(miles, t.vehicle, year));
      out.set(t.id, total - claimed);
      claimed = total;
    }
  }
  return out;
}

export const fmtMiles = (tenths: number) => `${(tenths / 10).toLocaleString('en-GB', { maximumFractionDigits: 1 })} ${tenths === 10 ? 'mile' : 'miles'}`;

/** Each trip as the travel expense the totals count (box 20 for a trade, box 29 for property). Never saved: worked out from the trips. */
export function mileageEntries(trips: Trip[], businesses: Business[]): Entry[] {
  if (!trips.length) return [];
  const claims = tripClaims(trips, businesses);
  const kind = new Map(businesses.map(b => [b.id, b.kind]));
  const out: Entry[] = [];
  for (const t of trips) {
    const amount = claims.get(t.id) ?? 0;
    if (amount <= 0) continue;
    out.push({
      id: `trip:${t.id}`, businessId: t.businessId, flow: 'out', amount, date: t.date,
      category: kind.get(t.businessId) === 'property' ? 'pr.travel' : 'se.travel',
      title: `Mileage: ${fmtMiles(t.tenths)}${t.purpose ? `, ${t.purpose}` : ''}`, note: '', createdAt: t.createdAt, updatedAt: t.updatedAt,
    });
  }
  return out;
}

/**
 * Miles typed as "12" or "3.4" (one decimal place at most) to tenths; null when it isn't a distance. Rule 43p: what the
 * screen shows can be typed back: group marks as fmtMiles writes them ("1,234.5"), spaces, Arabic-Indic and Persian
 * digits, and the decimal comma an iPhone set to many regions types ("12,5").
 */
export function milesToTenths(text: string): number | null {
  let t = text.replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x06F0))
    .replace(/٫/g, '.').replace(/[\s  ٬']/g, '');
  if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.'); // a comma before one or two digits is a decimal comma
  else if (/^\d{1,3}(,\d{3})+([.]\d*)?$/.test(t)) t = t.replace(/,/g, ''); // group marks in their proper places only
  const m = /^(\d{1,5})(?:[.](\d)?)?$/.exec(t);
  if (!m) return null;
  const tenths = Number(m[1]) * 10 + Number(m[2] ?? 0);
  return tenths > 0 ? tenths : null;
}
