// Spreadsheets out of the app. Both open in Excel and Numbers; plain numbers (no £) so they can be added up and imported.
import { CATEGORIES, category, KIND_NAME } from './categories';
import { plain } from './money';
import { type Business, type Data, financeCostAllowedPct, ledger, quarterTotals, type Totals, totals } from './model';
import { fmtDate, quarterOf, taxYearLabel, taxYearOf, taxYearRange } from './taxyear';

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const line = (cells: unknown[]) => cells.map(cell).join(',');
/**
 * Text the user typed (descriptions, notes, names). A spreadsheet runs a cell that starts with = + - @ (or a tab or return) as a
 * formula, so "=HYPERLINK(...)" typed as a description could do something when the file is opened. A leading apostrophe makes
 * Excel and Numbers show it as plain text. Numbers we write ourselves are never passed through this.
 */
export const userText = (v: string | undefined | null) => {
  const s = v ?? '';
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};
const BOM = '\uFEFF'; // so Excel reads £ and accents correctly

/**
 * A name in Arabic, Hebrew or another right-to-left script, put in a cell beside other text, is wrapped in Unicode
 * isolate marks (FSI ... PDI) so it cannot reorder the text around it: "Flat 2 + דירה 3" stays in that order.
 */
export const isolateRtl = (s: string) => (/[֐-ࣿיִ-﷿ﹰ-\uFEFF]/.test(s) ? `\u2068${s}\u2069` : s);

/**
 * One pack per HMRC business: each self-employed trade on its own, all UK lets together. A source no longer in use still gets
 * its pack for any tax year it has entries in: its figures are still owed to HMRC.
 */
export function packGroups(d: Data, taxYear: number): Business[][] {
  const { start, end } = taxYearRange(taxYear);
  const shown = d.businesses.filter(b => !b.archived || totals(ledger(d), start, end, b.id).count > 0);
  const lets = shown.filter(b => b.kind === 'property');
  return [...shown.filter(b => b.kind === 'self').map(b => [b]), ...(lets.length ? [lets] : [])];
}

/**
 * The Quarter pack for one HMRC business and tax year. Each self-employed trade is its own business; all UK lets together are one
 * UK property business, so property sources are passed in together: every HMRC category with its box and MTD field, quarter by quarter and
 * cumulative ("to date", which is what each quarterly update sends). Bridging tools let you point at these cells.
 */
export function quarterPack(d: Data, bs: Business[], taxYear: number): string {
  const b = bs[0];
  const rows = quarterTotals(ledger(d), bs.map(x => x.id), taxYear);
  const cats = CATEGORIES.filter(c => c.kind === b.kind);
  const form = b.kind === 'self' ? 'SA103F (self-employment)' : 'SA105 (UK property)';
  const { start, end } = taxYearRange(taxYear);
  const out = [
    line(['Quarterbook quarter pack']),
    line([b.kind === 'property' ? 'UK property business' : 'Business', userText(bs.length > 1 ? bs.map(x => isolateRtl(x.name)).join(' + ') : b.name)]),
    line(['Type', KIND_NAME[b.kind], 'Form', form]),
    line(['Tax year', taxYearLabel(taxYear), 'From', fmtDate(start), 'To', fmtDate(end)]),
    line(['Quarterly updates are cumulative: send the "to date" column for the quarter you are reporting.']),
    line(["Quarters are HMRC's standard update periods (6 April to 5 July, to 5 October, to 5 January, to 5 April). If you told HMRC you use calendar update periods (1 April to 30 June and so on), these columns don't match them."]),
    '',
    line(['Money in or out', 'Category', 'HMRC box', 'MTD field',
      ...rows.flatMap(r => [`Q${r.q.n} only`, `Q${r.q.n} to date (to ${fmtDate(r.q.end)})`])]),
  ];
  const pct = financeCostAllowedPct(taxYear);
  for (const c of cats) {
    // Homes' mortgage interest: box 44 holds only the part its tax year no longer took off profit (QA C4).
    const paid = (t: Totals) => (c.credit ? t.credit : t.byCategory[c.code] ?? 0);
    out.push(line([c.flow === 'in' ? 'In' : 'Out', c.name + (c.disallowable ? ' (not allowed against tax)' : ''), c.box, c.mtd,
      ...rows.flatMap(r => [plain(paid(r.quarter)), plain(paid(r.toDate))])]));
    if (c.credit && pct) {
      out.push(line(['Out', `${c.name}: the part still allowed as a cost in ${taxYearLabel(taxYear)} (${pct}%)`, '26', 'expenses.financialCosts',
        ...rows.flatMap(r => [plain(r.quarter.creditAllowed), plain(r.toDate.creditAllowed)])]));
    }
    // HMRC wants the part it doesn't allow sent as well, in its own field: without it the whole amount would reduce the profit.
    if (c.disallowMtd) {
      out.push(line(['Out', `${c.name}: the part not allowed (all of it)`, c.disallowBox, c.disallowMtd,
        ...rows.flatMap(r => [plain(r.quarter.byCategory[c.code] ?? 0), plain(r.toDate.byCategory[c.code] ?? 0)])]));
    }
  }
  out.push('');
  out.push(line(['Total', 'Money in', '', '', ...rows.flatMap(r => [plain(r.quarter.in), plain(r.toDate.in)])]));
  out.push(line(['Total', 'Allowable expenses', '', b.kind === 'self' ? 'periodExpenses.consolidatedExpenses' : 'expenses.consolidatedExpenses',
    ...rows.flatMap(r => [plain(r.quarter.out), plain(r.toDate.out)])]));
  out.push(line(['Total', 'Profit (money in minus allowable expenses)', '', '', ...rows.flatMap(r => [plain(r.quarter.profit), plain(r.toDate.profit)])]));
  if (b.kind === 'property') {
    out.push(line([pct
      ? `In ${taxYearLabel(taxYear)}, ${pct}% of mortgage interest (homes) was still an allowable cost: that part is in the allowable expenses and profit above (box 26). ${pct === 100 ? 'None of it goes' : 'The rest is not, and goes'} in box 44 for the basic-rate (20%) tax reduction, within HMRC limits.`
      : 'Mortgage interest (homes) is not in the allowable expenses or profit: it usually earns a basic-rate (20%) tax reduction instead, within HMRC limits. Send it as residentialFinancialCost.']));
  }
  out.push('');
  out.push(line(['If your turnover is under £90,000 a year, HMRC accepts one total for expenses (consolidatedExpenses) instead of each category.']));
  out.push(line(['Made by Quarterbook from your own records. Check the figures before you send them.']));
  return BOM + out.join('\r\n');
}

/** Every entry, one row each, for an accountant or your own spreadsheet. Signed amount: money in positive, money out negative. */
export function allEntries(d: Data, taxYear?: number): string {
  const biz = new Map(d.businesses.map(b => [b.id, b]));
  const out = [line(['Date', 'Tax year', 'Quarter', 'Business', 'Business type', 'In or out', 'Category', 'HMRC box', 'Description',
    'Amount', 'Signed amount', 'Note', 'ID'])];
  const rows = ledger(d).filter(e => taxYear === undefined || taxYearOf(e.date) === taxYear)
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1));
  // QA M4: the tax year and quarter are worked out once per day, not once per entry (a busy book has many entries a day).
  const when = new Map<string, [string, string]>();
  for (const e of rows) {
    const b = biz.get(e.businessId);
    const c = category(e.category);
    let w = when.get(e.date);
    if (!w) { w = [taxYearLabel(taxYearOf(e.date)), `Q${quarterOf(e.date).n}`]; when.set(e.date, w); }
    out.push(line([e.date, w[0], w[1], userText(b?.name), b ? KIND_NAME[b.kind] : '',
      e.flow === 'in' ? 'In' : 'Out', c?.name ?? e.category, c?.box ?? '', userText(e.title), plain(e.amount),
      plain(e.flow === 'in' ? e.amount : -e.amount), userText(e.note), e.id]));
  }
  return BOM + out.join('\r\n');
}
