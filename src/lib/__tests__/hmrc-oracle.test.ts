// Blind-spot pass B12: Quarterbook's quarters, totals and quarter pack checked against HMRC's own published sources, not against
// the app's own idea of them. Each test names its source. The schemas and box mappings are HMRC's files, saved unchanged in
// fixtures/hmrc (downloaded 2026-11-16):
//  - self-employment-5.0-cumulative-request.json: Self Employment Business (MTD) API 5.0, "Create or Amend a Cumulative Period
//    Summary" request schema, https://developer.service.hmrc.gov.uk/api-documentation/docs/api/service/self-employment-business-api/5.0
//  - property-6.0-uk-cumulative-request.json: Property Business (MTD) API 6.0, "Create or Amend a UK Property Cumulative Period
//    Summary" request schema, https://developer.service.hmrc.gov.uk/api-documentation/docs/api/service/property-business-api/6.0
//  - sa103f_mapping_v3.csv, sa105_mapping_v1.csv: HMRC's tax-return box to MTD field mapping,
//    https://github.com/hmrc/income-tax-mtd-changelog (mapping folder)
import { readFileSync } from 'fs';
import { join } from 'path';

import { CATEGORIES } from '../categories';
import { quarterPack } from '../csv';
import type { Business, Data, Entry } from '../model';
import { quarterTotals } from '../model';
import { nextUpdate, quarterOf, quarters, taxYearOf } from '../taxyear';

const dir = join(__dirname, 'fixtures', 'hmrc');
const json = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'));
const SE = json('self-employment-5.0-cumulative-request.json');
const PB = json('property-6.0-uk-cumulative-request.json');

/** HMRC's quoted CSV, one array of cells per row. */
function csv(f: string): string[][] {
  return readFileSync(join(dir, f), 'utf8').split(/\r?\n/).filter(Boolean)
    .map(l => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map(m => m[1].replace(/""/g, '"')));
}

/** Does a dotted MTD field exist in the request schema (properties nested under properties)? */
function inSchema(schema: { properties?: Record<string, unknown> }, path: string[]): boolean {
  let node: { properties?: Record<string, unknown> } | undefined = schema;
  for (const k of path) node = node?.properties?.[k] as typeof node;
  return !!node && typeof node === 'object';
}

const biz = (id: string, kind: 'self' | 'property'): Business => ({ id, name: id, kind, archived: false, sort: 0, createdAt: 1 });
let seq = 0;
const entry = (businessId: string, category: string, amount: number, date: string): Entry => {
  const c = CATEGORIES.find(x => x.code === category)!;
  return { id: `e${++seq}`, businessId, flow: c.flow, amount, date, category, title: '', note: '', createdAt: seq, updatedAt: seq };
};
const book = (businesses: Business[], entries: Entry[]): Data => ({
  businesses, entries, trips: [], settings: { onboarded: true, setAsidePct: 25, haptics: false, lastBusinessId: null, packsShared: 0 },
});
const rowsOf = (text: string) => text.replace(/^\uFEFF/, '').split('\r\n').map(l => l.split(','));

describe('B12: every field Quarterbook gives is a real field in HMRC\'s own API schema', () => {
  test.each(CATEGORIES.filter(c => c.kind === 'self'))('self-employment $code -> $mtd', c => {
    expect(inSchema(SE, c.mtd.split('.'))).toBe(true);
    if (c.disallowMtd) expect(inSchema(SE, c.disallowMtd.split('.'))).toBe(true);
  });
  test.each(CATEGORIES.filter(c => c.kind === 'property'))('UK property $code -> ukProperty.$mtd', c => {
    expect(inSchema(PB, ['ukProperty', ...c.mtd.split('.')])).toBe(true);
  });
  test('the totals rows name HMRC\'s consolidated-expenses fields', () => {
    expect(inSchema(SE, ['periodExpenses', 'consolidatedExpenses'])).toBe(true);
    expect(inSchema(PB, ['ukProperty', 'expenses', 'consolidatedExpenses'])).toBe(true);
  });
});

describe('B12: every HMRC box number matches HMRC\'s own box-to-field mapping', () => {
  const sa103 = csv('sa103f_mapping_v3.csv'); // Section, HMRC Box Ref, Box number, Box name, API, Endpoint, Path
  const sa105 = csv('sa105_mapping_v1.csv'); // Section, Box number (PROnn), Box name, API, Endpoint, Path
  const path = (field: string) => field.split('.').join(' > ');
  test.each(CATEGORIES.filter(c => c.kind === 'self'))('SA103F box $box carries $mtd', c => {
    const row = sa103.find(r => r[1].split(' ').includes(`FSE${c.box}`))!;
    expect(row[6]).toContain(path(c.mtd));
    if (c.disallowMtd) {
      const dis = sa103.find(r => r[1].split(' ').includes(`FSE${c.disallowBox}`))!;
      expect(dis[0]).toMatch(/disallowable/);
      expect(dis[6]).toContain(path(c.disallowMtd));
    }
  });
  test.each(CATEGORIES.filter(c => c.kind === 'property'))('SA105 box $box carries $mtd', c => {
    const row = sa105.find(r => r[1] === `PRO${c.box}`)!;
    expect(row[5]).toContain(path(c.mtd));
  });
});

describe('B12: update periods and deadlines are the ones on GOV.UK', () => {
  // https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/send-quarterly-updates
  // Standard update periods: 6 April to 5 July (deadline 7 August), 6 April to 5 October (7 November), 6 April to 5 January
  // (7 February), 6 April to 5 April (7 May). Each update is cumulative from 6 April.
  test('2026 to 2027 standard periods and deadlines', () => {
    expect(quarters(2026).map(q => [q.start, q.end, q.due])).toEqual([
      ['2026-04-06', '2026-07-05', '2026-08-07'],
      ['2026-07-06', '2026-10-05', '2026-11-07'],
      ['2026-10-06', '2027-01-05', '2027-02-07'],
      ['2027-01-06', '2027-04-05', '2027-05-07'],
    ]);
  });
  test('the tax year turns on 6 April, not 1 April or 5 April', () => {
    // https://www.gov.uk/self-assessment-tax-returns/deadlines ("The tax year runs from 6 April to 5 April")
    expect(taxYearOf('2027-04-05')).toBe(2026);
    expect(taxYearOf('2027-04-06')).toBe(2027);
    expect(quarterOf('2026-07-05').n).toBe(1);
    expect(quarterOf('2026-07-06').n).toBe(2);
  });
  test('the next update stays on the ended quarter until its 7th-of-the-month deadline has passed', () => {
    expect(nextUpdate('2026-11-07').end).toBe('2026-10-05'); // deadline day: still Q2
    expect(nextUpdate('2026-11-08').end).toBe('2027-01-05');
  });
  test('the pack says it uses standard update periods, since calendar update periods (1 April to 30 June...) are not built', () => {
    // The same GOV.UK page: "You can choose to use calendar update periods" ending 30 June, 30 September, 31 December, 31 March.
    const text = quarterPack(book([biz('b1', 'self')], []), [biz('b1', 'self')], 2026);
    expect(text).toMatch(/standard update periods/);
    expect(text).toMatch(/calendar update periods/);
  });
});

describe('B12: figures are cumulative from 6 April, as HMRC asks', () => {
  // https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/send-quarterly-updates: each update gives the totals
  // from the start of the tax year to the end of that update period.
  test('quarter-only and to-date figures for a year of a self-employed trade', () => {
    const b = biz('b1', 'self');
    const es = [
      entry('b1', 'se.turnover', 120000, '2026-04-06'), // first day of Q1
      entry('b1', 'se.turnover', 80000, '2026-07-05'), // last day of Q1
      entry('b1', 'se.repairs', 15050, '2026-07-06'), // first day of Q2
      entry('b1', 'se.turnover', 99999, '2027-04-05'), // last day of the year
      entry('b1', 'se.turnover', 50000, '2026-04-05'), // the year before: never counted
    ];
    const t = quarterTotals(es, 'b1', 2026);
    expect(t.map(r => [r.quarter.in, r.toDate.in])).toEqual([[200000, 200000], [0, 200000], [0, 200000], [99999, 299999]]);
    expect(t.map(r => r.toDate.out)).toEqual([0, 15050, 15050, 15050]);
    const rows = rowsOf(quarterPack(book([b], es), [b], 2026));
    const turnover = rows.find(r => r[3] === 'periodIncome.turnover')!;
    expect(turnover.slice(4)).toEqual(['2000.00', '2000.00', '0.00', '2000.00', '0.00', '2000.00', '999.99', '2999.99']);
  });

  test('client entertaining is sent twice: in the expense and again as disallowable, so it never lowers profit', () => {
    // SA103F box 24 and box 39 (HMRC mapping above); https://www.gov.uk/expenses-if-youre-self-employed ("You cannot claim
    // expenses for entertaining clients") and https://www.gov.uk/guidance/use-making-tax-digital-for-income-tax/create-digital-records
    // (record the disallowable part of an expense).
    const b = biz('b1', 'self');
    const es = [entry('b1', 'se.turnover', 500000, '2026-05-01'), entry('b1', 'se.entertainment', 12345, '2026-05-02')];
    const rows = rowsOf(quarterPack(book([b], es), [b], 2026));
    const spent = rows.find(r => r[3] === 'periodExpenses.businessEntertainmentCosts')!;
    const disallowed = rows.find(r => r[3] === 'periodDisallowableExpenses.businessEntertainmentCostsDisallowable')!;
    expect(spent[2]).toBe('24');
    expect(disallowed[2]).toBe('39');
    expect(disallowed.slice(4)).toEqual(spent.slice(4));
    expect(disallowed[5]).toBe('123.45');
    // A bridging tool sends box 24 minus box 39 as the deduction: profit stays £5,000.
    const profit = rows.find(r => r[1]?.startsWith('Profit'))!;
    expect(profit[5]).toBe('5000.00');
  });

  test('UK lets: consolidated expenses leave out mortgage interest, which goes in residentialFinancialCost', () => {
    // https://www.gov.uk/guidance/income-tax-when-you-rent-out-a-property-working-out-your-rental-income (finance costs
    // reduction at the basic rate); the property schema allows consolidatedExpenses together with residentialFinancialCost.
    expect(inSchema(PB, ['ukProperty', 'expenses', 'residentialFinancialCost'])).toBe(true);
    const b = biz('p1', 'property');
    const es = [entry('p1', 'pr.rent', 900000, '2026-06-01'), entry('p1', 'pr.repairs', 40000, '2026-06-02'),
      entry('p1', 'pr.mortgage', 250000, '2026-06-03')];
    const rows = rowsOf(quarterPack(book([b], es), [b], 2026));
    expect(rows.find(r => r[3] === 'expenses.consolidatedExpenses')![5]).toBe('400.00');
    expect(rows.find(r => r[3] === 'expenses.residentialFinancialCost')![5]).toBe('2500.00');
  });
});
