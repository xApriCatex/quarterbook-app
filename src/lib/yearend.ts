// The year-end summary (Pro): one printable page per HMRC business and tax year, with the year's totals by HMRC category
// and box, the mileage claimed, and every entry. Built as plain HTML, then turned into a PDF by pdf.native.ts (or the
// browser's own print in the preview). Everything the user typed is escaped, so a name can never change the page.
import { CATEGORIES, category, KIND_NAME } from './categories';
import { tripClaims, fmtMiles, VEHICLE_NAME } from './mileage';
import { fmtMoney } from './money';
import { boxAmount, type Business, type Data, financeCostAllowedPct, ledger, totals } from './model';
import { fmtDate, taxYearLabel, taxYearRange } from './taxyear';

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const clean = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'business';

/**
 * The start of a file name for one HMRC business (`bs`, one of `groups`, the businesses the Export screen lists). Rule
 * 43cz: names that clean to the same text ("North West" and "North-West", two names in another alphabet, a source called
 * "UK property") get -2, -3 in the order listed, compared as the phone's file system does (case ignored).
 */
export function fileStem(bs: Business[], groups: Business[][] = [bs]): string {
  const used = new Set<string>();
  let mine = '';
  for (const g of groups.some(x => x[0].id === bs[0].id) ? groups : [...groups, bs]) {
    const base = clean(g[0].kind === 'property' ? 'UK-property' : g[0].name);
    let stem = base;
    for (let n = 2; used.has(stem.toLowerCase()); n++) stem = `${base}-${n}`;
    used.add(stem.toLowerCase());
    if (g[0].id === bs[0].id) mine = stem;
  }
  return mine;
}

/** The page's file name, without the ".pdf". */
export function yearEndName(bs: Business[], taxYear: number, groups: Business[][] = [bs]): string {
  return `${fileStem(bs, groups)}-year-end-${taxYearLabel(taxYear)}`;
}

/** Homes' mortgage interest: wholly a tax reduction from 2020-21, partly still a cost in the years before (QA C4). */
const creditNote = (taxYear: number) => {
  const pct = financeCostAllowedPct(taxYear);
  return pct === 0 ? ' (tax reduction, not an expense)' : pct === 100 ? ' (all of it an allowable cost this tax year, in box 26)'
    : ` (the ${100 - pct}% that earns the tax reduction; the other ${pct}% is an allowable cost, in box 26)`;
};

export function yearEndHtml(d: Data, bs: Business[], taxYear: number, madeOn: string): string {
  const b = bs[0];
  const ids = bs.map(x => x.id);
  const idSet = new Set(ids);
  const { start, end } = taxYearRange(taxYear);
  const all = ledger(d);
  const t = totals(all, start, end, ids);
  const title = b.kind === 'property' ? 'UK property business' : b.name;
  const pct = financeCostAllowedPct(taxYear);
  const cats = CATEGORIES.filter(c => c.kind === b.kind && ((t.byCategory[c.code] ?? 0) > 0 || (c.code === 'pr.finance' && t.creditAllowed > 0)));
  const row = (cells: string[], cls = '') => `<tr${cls ? ` class="${cls}"` : ''}>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;

  const catRows = cats.map(c => row([
    c.flow === 'in' ? 'In' : 'Out',
    esc(c.name) + (c.disallowable ? ' (not allowed against tax)' : c.credit ? creditNote(taxYear)
      : c.code === 'pr.finance' && pct ? ` (includes the ${pct}% of mortgage interest (homes) still allowed)` : ''),
    esc(c.box),
    fmtMoney(boxAmount(c, t)), // box 44 shows only the tax-reduction part; the allowed part is in box 26 (QA C4)
  ])).join('');

  const trips = (d.trips ?? []).filter(x => idSet.has(x.businessId) && x.date >= start && x.date <= end);
  const claims = tripClaims(d.trips ?? [], d.businesses);
  const tenths = trips.reduce((s, x) => s + x.tenths, 0);
  const claimed = trips.reduce((s, x) => s + (claims.get(x.id) ?? 0), 0);
  const byVehicle = (['car', 'motorcycle'] as const)
    .map(v => ({ v, n: trips.filter(x => x.vehicle === v).reduce((s, x) => s + x.tenths, 0) }))
    .filter(x => x.n > 0)
    .map(x => `${VEHICLE_NAME[x.v]}: ${fmtMiles(x.n)}`).join('; ');

  const biz = new Map(d.businesses.map(x => [x.id, x]));
  const lines = all.filter(e => idSet.has(e.businessId) && e.date >= start && e.date <= end)
    .sort((x, y) => (x.date === y.date ? x.createdAt - y.createdAt : x.date < y.date ? -1 : 1))
    .map(e => row([
      fmtDate(e.date),
      bs.length > 1 ? esc(biz.get(e.businessId)?.name ?? '') : '',
      esc(e.title) + (e.receipts?.length ? ` <span class="m">(${e.receipts.length} ${e.receipts.length === 1 ? 'photo' : 'photos'})</span>` : ''),
      esc(category(e.category)?.name ?? e.category),
      (e.flow === 'in' ? '+' : '−') + fmtMoney(e.amount),
    ])).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)} ${taxYearLabel(taxYear)}</title><style>
body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#111;margin:32px;font-size:12px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:24px 0 8px}
p{margin:4px 0}.m{color:#555}table{border-collapse:collapse;width:100%}
td{border-bottom:1px solid #ddd;padding:5px 6px;vertical-align:top}td:last-child{text-align:right;white-space:nowrap}
tr.t td{font-weight:600;border-top:2px solid #111}
</style></head><body>
<h1>${esc(title)}: year-end summary</h1>
<p class="m">${esc(KIND_NAME[b.kind])}${bs.length > 1 ? ` · ${bs.map(x => esc(x.name)).join(', ')}` : ''} · Tax year ${taxYearLabel(taxYear)} (${fmtDate(start)} to ${fmtDate(end)})</p>
<h2>Totals for the year</h2>
<table>${catRows}
${row(['', 'Money in', '', fmtMoney(t.in)], 't')}
${row(['', 'Allowable expenses', '', fmtMoney(t.out)], 't')}
${row(['', 'Profit (money in minus allowable expenses)', '', fmtMoney(t.profit)], 't')}
</table>
<p class="m">Box numbers are from the ${b.kind === 'self' ? 'SA103F (self-employment)' : 'SA105 (UK property)'} pages of the Self Assessment return.</p>
${trips.length ? `<h2>Mileage</h2><p>${trips.length} ${trips.length === 1 ? 'trip' : 'trips'}, ${fmtMiles(tenths)} (${byVehicle}), claimed at HMRC's flat rates: ${fmtMoney(claimed)}, included in travel above.</p>
<p class="m">With the flat rate you can't also claim that vehicle's actual running costs (fuel, insurance, repairs) or its capital allowances.</p>` : ''}
<h2>Every entry</h2>
<table>${lines || row(['', '', 'No entries in this tax year', '', ''])}</table>
<p class="m">Made by Quarterbook on ${fmtDate(madeOn)} from your own records. Check the figures before you rely on them.</p>
</body></html>`;
}
