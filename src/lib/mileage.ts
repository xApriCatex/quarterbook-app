// HMRC's simplified expenses for vehicles: a flat rate per business mile instead of the real running costs.
// gov.uk/simpler-income-tax-simplified-expenses/vehicles-, checked 16 November 2026:
//   cars and goods vehicles: first 10,000 business miles 45p a mile before 6 April 2026, 55p from the 2026-27 tax year;
//   25p a mile after 10,000; motorcycles 24p. Bicycles are not in simplified expenses, so they are not offered.
// Landlords may use the same rates (HMRC Property Income Manual PIM2220).
import type { Business, Entry, Trip, Vehicle } from './model';
import { taxYearOf } from './taxyear';

export const THRESHOLD_MILES = 10_000;
/** The first tax year (2026-27, starting 6 April 2026) at the 55p car rate. */
export const RATE_55_FROM = 2026;

/** Pence per mile for cars and goods vehicles in the first 10,000 business miles of a tax year. */
export const carRate = (taxYear: number) => (taxYear >= RATE_55_FROM ? 55 : 45);
export const CAR_RATE_AFTER = 25;
export const MOTORCYCLE_RATE = 24;

export const VEHICLE_NAME: Record<Vehicle, string> = { car: 'Car or van', motorcycle: 'Motorcycle' };

/** The claim, in pence, for the first `tenths` tenths of a mile of the year: exact, not yet rounded (a tenth at 55p is 5.5p). */
export function claimFor(tenths: number, vehicle: Vehicle, taxYear: number): number {
  if (vehicle === 'motorcycle') return (tenths * MOTORCYCLE_RATE) / 10;
  const first = Math.min(tenths, THRESHOLD_MILES * 10);
  return (first * carRate(taxYear) + (tenths - first) * CAR_RATE_AFTER) / 10;
}

/**
 * Each trip's claim in pence. The 10,000 miles are counted per HMRC business per tax year (each trade on its own, all UK
 * lets together), cars and goods vehicles together, in date order; motorcycles have one rate, so they are kept apart.
 * A trip's claim is the change in the rounded running total, so the trips of a year always add up to the exact yearly
 * figure, and the trip that crosses 10,000 miles is split between the two rates.
 */
export function tripClaims(trips: Trip[], businesses: Business[]): Map<string, number> {
  const kind = new Map(businesses.map(b => [b.id, b.kind]));
  const groups = new Map<string, Trip[]>();
  for (const t of trips) {
    const k = kind.get(t.businessId);
    if (!k) continue;
    const key = `${k === 'self' ? t.businessId : 'property'}|${taxYearOf(t.date)}|${t.vehicle}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const out = new Map<string, number>();
  for (const list of groups.values()) {
    list.sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1));
    const year = taxYearOf(list[0].date);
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
