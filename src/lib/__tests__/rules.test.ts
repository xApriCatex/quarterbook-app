// Every rule the screens depend on, at its limits. Values are checked, not counts.
// Fixtures are read with readFileSync, so a missing one fails the test instead of skipping it.
import { readFileSync } from 'fs';
import { join } from 'path';

import { fromBackup, toBackup } from '../backup';
import { CATEGORIES, category, categoriesFor, defaultCategory } from '../categories';
import { allEntries, packGroups, quarterPack, userText } from '../csv';
import { fmtMoney, fmtSigned, MAX_TEXT, padDisplay, penceToText, plain, press, textToPence } from '../money';
import {
  type Business, checkData, cleanSettings, type Data, DEFAULT_SETTINGS, type Entry, homeFigures, isRealDate, MAX_PENCE, quarterCards, quarterTotals, setAside,
  taxYearsWithData, totals,
} from '../model';
import {
  addDays, daysBetween, exportYear, fmtDate, fmtRange, fmtRelative, inDays, nextUpdate, quarterOf, quarters, taxYearOf, taxYearRange,
} from '../taxyear';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

let n = 0;
const entry = (p: Partial<Entry>): Entry => ({
  id: 'r' + ++n, businessId: 'b1', flow: 'out', amount: 1000, date: '2026-05-01', category: 'se.repairs', title: '', note: '',
  createdAt: n, updatedAt: n, ...p,
});
const B = (id: string, kind: 'self' | 'property', o: Partial<Business> = {}): Business =>
  ({ id, name: id === 'b1' ? 'Plumbing' : 'Flat ' + id, kind, archived: false, sort: 0, createdAt: 0, ...o });
const book = (businesses: Business[], entries: Entry[]): Data => ({ businesses, entries, trips: [], settings: { ...DEFAULT_SETTINGS } });

/** A small CSV reader (quotes, doubled quotes, newlines inside quotes) so tests read cells back the way a spreadsheet would. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += ch;
  }
  row.push(cell); rows.push(row);
  return rows;
}

describe('pence: typing, parsing, showing', () => {
  const typed = (keys: string) => keys.split('').reduce(press, '');
  test('the pad keeps at most two decimals and seven whole digits', () => {
    expect(typed('1234567')).toBe('1234567');
    expect(typed('12345678')).toBe('1234567');
    expect(typed('1234567.891')).toBe('1234567.89');
    expect(typed('9999999.99')).toBe(MAX_TEXT);
    expect(typed('.')).toBe('0.');
    expect(typed('00.5')).toBe('0.5');
    expect(typed('0.0.5')).toBe('0.05');
    expect(press('', 'back')).toBe('');
    expect(press('5', 'x')).toBe('5');
  });
  test('text to pence is exact (no floating point drift)', () => {
    expect(textToPence('1.15')).toBe(115);
    expect(textToPence('0.29')).toBe(29);
    expect(textToPence('4.35')).toBe(435);
    expect(textToPence('0.5')).toBe(50);
    expect(textToPence('0.')).toBe(0);
    expect(textToPence('.')).toBe(0);
    expect(textToPence(MAX_TEXT)).toBe(MAX_PENCE);
    for (const p of [1, 5, 10, 99, 100, 101, 1999, 123456, MAX_PENCE]) expect(textToPence(penceToText(p))).toBe(p);
  });
  test('showing amounts', () => {
    expect(penceToText(0)).toBe('');
    expect(penceToText(5)).toBe('0.05');
    expect(penceToText(MAX_PENCE)).toBe('9999999.99');
    expect(padDisplay('')).toBe('£0');
    expect(padDisplay('0.')).toBe('£0.');
    expect(padDisplay('1234567')).toBe('£1,234,567');
    expect(fmtMoney(0)).toBe('£0.00');
    expect(fmtMoney(MAX_PENCE)).toBe('£9,999,999.99');
    expect(fmtSigned(-1250, 'out')).toBe('−£12.50');
    expect(fmtSigned(1, 'in')).toBe('+£0.01');
    expect(plain(0)).toBe('0.00');
    expect(plain(-5)).toBe('-0.05');
    expect(plain(MAX_PENCE)).toBe('9999999.99');
  });
  test('a year of the biggest amounts still adds up exactly', () => {
    const es = Array.from({ length: 365 }, (_, i) => entry({ flow: 'in', category: 'se.turnover', amount: MAX_PENCE, date: addDays('2026-04-06', i) }));
    expect(totals(es, '2026-04-06', '2027-04-05', 'b1').in).toBe(365 * MAX_PENCE);
    expect(plain(365 * MAX_PENCE)).toBe('3649999996.35');
  });
});

describe('tax year, quarters and due dates at every boundary', () => {
  test('tax year turns on 6 April', () => {
    expect(taxYearOf('2026-04-05')).toBe(2025);
    expect(taxYearOf('2026-04-06')).toBe(2026);
    expect(taxYearOf('2026-12-31')).toBe(2026);
    expect(taxYearOf('2027-01-01')).toBe(2026);
    expect(taxYearOf('2028-02-29')).toBe(2027);
    expect(taxYearRange(2027)).toEqual({ start: '2027-04-06', end: '2028-04-05' });
  });
  test('each 5th belongs to the old quarter and each 6th to the new one', () => {
    const at = (d: string) => { const q = quarterOf(d); return `${taxYearOf(d)}Q${q.n}`; };
    expect(['2026-04-06', '2026-07-05', '2026-07-06', '2026-10-05', '2026-10-06', '2027-01-05', '2027-01-06', '2027-04-05', '2027-04-06'].map(at))
      .toEqual(['2026Q1', '2026Q1', '2026Q2', '2026Q2', '2026Q3', '2026Q3', '2026Q4', '2026Q4', '2027Q1']);
    expect(quarterOf('2028-02-29')).toEqual({ n: 4, start: '2028-01-06', end: '2028-04-05', due: '2028-05-07' });
    expect(quarters(2027).map(q => q.due)).toEqual(['2027-08-07', '2027-11-07', '2028-02-07', '2028-05-07']);
  });
  test('the next update due, day by day around each deadline', () => {
    const due = (d: string) => { const q = nextUpdate(d); return `Q${q.n} ${q.due}`; };
    expect([
      '2026-04-05', '2026-04-06', '2026-05-07', '2026-05-08', '2026-07-05', '2026-07-06', '2026-08-07', '2026-08-08',
      '2026-10-05', '2026-10-06', '2026-11-07', '2026-11-08', '2027-01-05', '2027-01-06', '2027-02-07', '2027-02-08', '2027-04-05',
    ].map(due)).toEqual([
      'Q4 2026-05-07', 'Q4 2026-05-07', 'Q4 2026-05-07', 'Q1 2026-08-07',
      'Q1 2026-08-07', 'Q1 2026-08-07', 'Q1 2026-08-07', 'Q2 2026-11-07',
      'Q2 2026-11-07', 'Q2 2026-11-07', 'Q2 2026-11-07', 'Q3 2027-02-07', 'Q3 2027-02-07', 'Q3 2027-02-07', 'Q3 2027-02-07',
      'Q4 2027-05-07', 'Q4 2027-05-07',
    ]);
    expect(due('2028-02-29')).toBe('Q4 2028-05-07');
    expect(daysBetween('2026-11-07', nextUpdate('2026-11-07').due)).toBe(0);
    expect(inDays(daysBetween('2026-11-06', nextUpdate('2026-11-06').due))).toBe('tomorrow');
  });
  test('Export opens on the tax year whose update is still to send', () => {
    expect(exportYear('2027-04-06')).toBe(2026);
    expect(exportYear('2027-05-07')).toBe(2026);
    expect(exportYear('2027-05-08')).toBe(2027);
    expect(exportYear('2026-11-07')).toBe(2026);
  });
  test('leap years and real dates', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2100-02-28', 1)).toBe('2100-03-01');
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2); // clocks go back
    expect([isRealDate('2028-02-29'), isRealDate('2000-02-29'), isRealDate('2027-02-29'), isRealDate('2100-02-29')]).toEqual([true, true, false, false]);
    expect([isRealDate('2026-13-01'), isRealDate('2026-1-01'), isRealDate('2026-04-31'), isRealDate(20260401), isRealDate('')]).toEqual([false, false, false, false, false]);
  });
  test('dates read the way people say them', () => {
    expect(fmtDate('2026-11-07')).toBe('7 Nov 2026');
    expect(fmtRange('2026-07-06', '2026-10-05')).toBe('6 Jul – 5 Oct 2026');
    expect(fmtRelative('2026-11-07', '2026-11-07')).toBe('Today');
    expect(fmtRelative('2026-11-06', '2026-11-07')).toBe('Yesterday');
    expect(fmtRelative('2026-11-05', '2026-11-07')).toBe('Thu 5 Nov');
    expect(inDays(-1)).toBe('1 day late');
  });
  test('tax years offered for export', () => {
    expect(taxYearsWithData([entry({ date: '2025-04-05' }), entry({ date: '2026-04-06' })], '2026-11-07')).toEqual([2026, 2024]);
    // a first-timer starting on 10 April: Export opens on last year (its update is still due) but must still offer this year
    expect(taxYearsWithData([entry({ date: '2027-04-10' })], '2027-04-10')).toEqual([2027, 2026]);
    expect(taxYearsWithData([], '2027-05-08')).toEqual([2027]);
  });
});

describe('cumulative year-to-date totals', () => {
  const es = [
    entry({ flow: 'in', category: 'se.turnover', amount: 10000, date: '2026-04-05' }), // last tax year
    entry({ flow: 'in', category: 'se.turnover', amount: 100, date: '2026-04-06' }),
    entry({ flow: 'in', category: 'se.turnover', amount: 200, date: '2026-07-05' }),
    entry({ flow: 'in', category: 'se.turnover', amount: 400, date: '2026-07-06' }),
    entry({ amount: 50, category: 'se.repairs', date: '2026-10-06' }),
    entry({ flow: 'in', category: 'se.turnover', amount: 800, date: '2027-01-06' }),
    entry({ flow: 'in', category: 'se.turnover', amount: 1600, date: '2027-04-05' }),
    entry({ flow: 'in', category: 'se.turnover', amount: 20000, date: '2027-04-06' }), // next tax year
    entry({ flow: 'in', category: 'se.turnover', amount: 3, date: '2026-05-01', businessId: 'other' }),
  ];
  test('each quarter alone and to date', () => {
    const r = quarterTotals(es, 'b1', 2026);
    expect(r.map(x => x.quarter.in)).toEqual([300, 400, 0, 2400]);
    expect(r.map(x => x.toDate.in)).toEqual([300, 700, 700, 3100]);
    expect(r.map(x => x.toDate.out)).toEqual([0, 0, 50, 50]);
    expect(r.map(x => x.toDate.profit)).toEqual([300, 700, 650, 3050]);
  });
  test('entertaining and homes mortgage interest stay out of profit', () => {
    const t = totals([
      entry({ flow: 'in', category: 'se.turnover', amount: 100000 }), entry({ category: 'se.entertainment', amount: 5000 }),
      entry({ businessId: 'b2', flow: 'in', category: 'pr.rent', amount: 90000 }), entry({ businessId: 'b2', category: 'pr.mortgage', amount: 40000 }),
      entry({ businessId: 'b2', category: 'pr.finance', amount: 1000 }),
    ], '2026-04-06', '2027-04-05', ['b2']);
    expect([t.in, t.out, t.credit, t.disallowed, t.profit]).toEqual([90000, 1000, 40000, 0, 89000]);
  });
});

describe('Codex build-2 read, finding 7: the quarters of homes mortgage interest add up to the year to date', () => {
  test('2018-19 (50% still allowed): £1.01 in each of Q1 and Q2 splits so each column adds up', () => {
    const es = [
      entry({ businessId: 'b2', category: 'pr.mortgage', amount: 101, date: '2018-05-01' }),
      entry({ businessId: 'b2', category: 'pr.mortgage', amount: 101, date: '2018-08-01' }),
    ];
    const r = quarterTotals(es, 'b2', 2018);
    const qAllowed = r.map(x => x.quarter.creditAllowed), qCredit = r.map(x => x.quarter.credit);
    expect(r[3].toDate.creditAllowed).toBe(qAllowed.reduce((a, b) => a + b, 0));
    expect(r[3].toDate.credit).toBe(qCredit.reduce((a, b) => a + b, 0));
    expect(r[1].toDate.creditAllowed + r[1].toDate.credit).toBe(202);
    r.forEach(x => expect(x.quarter.creditAllowed + x.quarter.credit).toBe(x.quarter.byCategory['pr.mortgage'] ?? 0));
  });
});

describe('set aside', () => {
  test('lets are one business (a loss on one flat reduces the other); a trade loss counts as nothing', () => {
    const bs = [B('b1', 'self'), B('b2', 'property'), B('b3', 'property')];
    const es = [
      entry({ flow: 'in', category: 'se.turnover', amount: 100000 }),
      entry({ businessId: 'b2', flow: 'in', category: 'pr.rent', amount: 60000 }),
      entry({ businessId: 'b3', category: 'pr.repairs', amount: 20000 }),
    ];
    expect(setAside(es, bs, 2026, 25)).toBe(25000 + 10000);
    expect(setAside([...es, entry({ category: 'se.other', amount: 500000 })], bs, 2026, 20)).toBe(8000);
  });
  test('a source no longer in use still counts for the year it earned in', () => {
    const bs = [B('b1', 'self', { archived: true })];
    expect(setAside([entry({ flow: 'in', category: 'se.turnover', amount: 10001 })], bs, 2026, 25)).toBe(2500);
  });
});

describe('HMRC categories', () => {
  const map = (kind: 'self' | 'property') => CATEGORIES.filter(c => c.kind === kind).map(c => `${c.flow} ${c.box} ${c.mtd}`);
  test('self-employment (SA103F) maps to the boxes and MTD fields', () => {
    expect(map('self')).toEqual([
      'in 15 periodIncome.turnover', 'in 16 periodIncome.other', 'out 17 periodExpenses.costOfGoods',
      'out 18 periodExpenses.paymentsToSubcontractors', 'out 19 periodExpenses.wagesAndStaffCosts', 'out 20 periodExpenses.carVanTravelExpenses',
      'out 21 periodExpenses.premisesRunningCosts', 'out 22 periodExpenses.maintenanceCosts', 'out 23 periodExpenses.adminCosts',
      'out 24 periodExpenses.advertisingCosts', 'out 24 periodExpenses.businessEntertainmentCosts', 'out 25 periodExpenses.interestOnBankOtherLoans',
      'out 26 periodExpenses.financeCharges', 'out 27 periodExpenses.irrecoverableDebts', 'out 28 periodExpenses.professionalFees',
      'out 30 periodExpenses.otherExpenses',
    ]);
  });
  test('UK property (SA105) maps to the boxes and MTD fields', () => {
    expect(map('property')).toEqual([
      'in 20 income.periodAmount', 'in 20 income.otherIncome', 'in 22 income.premiumsOfLeaseGrant', 'in 23 income.reversePremiums', 'out 24 expenses.premisesRunningCosts', 'out 25 expenses.repairsAndMaintenance',
      'out 44 expenses.residentialFinancialCost', 'out 26 expenses.financialCosts', 'out 27 expenses.professionalFees',
      'out 28 expenses.costOfServices', 'out 29 expenses.travelCosts', 'out 29 expenses.other',
    ]);
  });
  test('only entertaining is disallowed and only homes mortgage interest is a credit', () => {
    expect(CATEGORIES.filter(c => c.disallowable).map(c => c.code)).toEqual(['se.entertainment']);
    expect(CATEGORIES.filter(c => c.credit).map(c => c.code)).toEqual(['pr.mortgage']);
    expect([defaultCategory('self', 'in'), defaultCategory('property', 'in')]).toEqual(['se.turnover', 'pr.rent']);
    expect(categoriesFor('property', 'in').every(c => c.code.startsWith('pr.'))).toBe(true);
    expect(category('nope')).toBeUndefined();
  });
});

describe('spreadsheets', () => {
  const bs = [B('b1', 'self', { name: '=Evil Ltd' }), B('b2', 'property', { name: 'Flat 2' })];
  const es = [
    entry({ title: '=HYPERLINK("http://x","click")', note: '+44 7700 900000', date: '2026-04-06' }),
    entry({ title: '-5 refund', note: '@risk', date: '2026-04-07' }),
    entry({ title: '\tTabbed', date: '2026-04-08' }),
    entry({ title: 'Mrs Patel, "boiler"\nreplacement', flow: 'in', category: 'se.turnover', amount: 1245050, date: '2026-04-09' }),
    entry({ title: 'Screwfix 🔧 ' + 'x'.repeat(500), date: '2026-04-10', amount: 1 }),
    entry({ businessId: 'b2', flow: 'in', category: 'pr.rent', amount: 95000, date: '2026-07-06', title: 'Rent' }),
    entry({ businessId: 'b2', category: 'pr.mortgage', amount: 30000, date: '2026-07-07', title: 'Mortgage' }),
  ];
  const d = book(bs, es);
  test('formula-looking text is shown as text; our own negative numbers are not touched', () => {
    expect(['=1+1', '+1', '-1', '@a', '\tx', '\rx', 'ok', '', ' =x'].map(userText)).toEqual(["'=1+1", "'+1", "'-1", "'@a", "'\tx", "'\rx", 'ok', '', ' =x']);
    const rows = parseCsv(allEntries(d, 2026).slice(1));
    const head = rows[0];
    const col = (name: string) => rows.slice(1).map(r => r[head.indexOf(name)]);
    expect(col('Description').slice(0, 3)).toEqual(['\'=HYPERLINK("http://x","click")', "'-5 refund", "'\tTabbed"]);
    expect(col('Note').slice(0, 2)).toEqual(["'+44 7700 900000", "'@risk"]);
    expect(col('Business')[0]).toBe("'=Evil Ltd");
    expect(col('Signed amount').slice(0, 2)).toEqual(['-10.00', '-10.00']);
    expect(rows.slice(1).every(r => !/^[=+@\t\r]/.test(r.join('')) )).toBe(true);
    const pack = parseCsv(quarterPack(d, [bs[0]], 2026).slice(1));
    expect(pack[1]).toEqual(['Business', "'=Evil Ltd"]);
  });
  test('commas, quotes, newlines, emoji and long text come back exactly', () => {
    const csv = allEntries(d, 2026);
    expect(csv.startsWith('\uFEFFDate,')).toBe(true);
    expect(csv.indexOf('\uFEFF', 1)).toBe(-1);
    const rows = parseCsv(csv.slice(1));
    expect(rows.length).toBe(1 + es.length);
    expect(rows.every(r => r.length === 13)).toBe(true);
    const i = rows[0].indexOf('Description');
    expect(rows[4][i]).toBe('Mrs Patel, "boiler"\nreplacement');
    expect(rows[5][i]).toBe('Screwfix 🔧 ' + 'x'.repeat(500));
    expect(rows[4].slice(9, 11)).toEqual(['12450.50', '12450.50']);
    expect(rows[5].slice(9, 11)).toEqual(['0.01', '-0.01']);
    expect(rows[6].slice(0, 7)).toEqual(['2026-07-06', '2026-27', 'Q2', 'Flat 2', 'Rental property', 'In', 'Rent received']);
  });
  test('quarter pack: every category once, with box, field and to-date columns', () => {
    const rows = parseCsv(quarterPack(d, [bs[0]], 2026).slice(1));
    const head = rows.find(r => r[0] === 'Money in or out')!;
    expect(head.length).toBe(12);
    expect(head[5]).toBe('Q1 to date (to 5 Jul 2026)');
    const cats = rows.filter(r => r[0] === 'In' || r[0] === 'Out');
    // client entertaining also gets its disallowable row (SA103F box 39), see hmrc-oracle.test.ts
    expect(cats.map(r => r[3])).toEqual(CATEGORIES.filter(c => c.kind === 'self').flatMap(c => (c.disallowMtd ? [c.mtd, c.disallowMtd] : [c.mtd])));
    const repairs = cats.find(r => r[1] === 'Repairs and maintenance')!;
    expect(repairs.slice(4)).toEqual(['30.01', '30.01', '0.00', '30.01', '0.00', '30.01', '0.00', '30.01']);
    expect(rows.find(r => r[1] === 'Profit (money in minus allowable expenses)')!.slice(4, 6)).toEqual(['12420.49', '12420.49']);
  });
  test('property pack: mortgage interest listed in box 44 but not in allowable expenses or profit', () => {
    const rows = parseCsv(quarterPack(d, [bs[1]], 2026).slice(1));
    expect(rows.filter(r => r[0] === 'In' || r[0] === 'Out').every(r => r[3].startsWith('income.') || r[3].startsWith('expenses.'))).toBe(true);
    expect(rows.find(r => r[2] === '44')!.slice(6, 8)).toEqual(['300.00', '300.00']);
    expect(rows.find(r => r[1] === 'Allowable expenses')!.slice(6, 8)).toEqual(['0.00', '0.00']);
    expect(rows.find(r => r[1] === 'Profit (money in minus allowable expenses)')!.slice(6, 8)).toEqual(['950.00', '950.00']);
  });
  test('packs: one per trade, all lets together, and a source no longer used keeps its pack for years it has entries', () => {
    const many = [B('b1', 'self'), B('b2', 'property'), B('b3', 'property', { archived: true }), B('b4', 'self', { archived: true }), B('b5', 'self', { archived: true })];
    const ents = [entry({ businessId: 'b3', flow: 'in', category: 'pr.rent' }), entry({ businessId: 'b4', date: '2025-05-01' })];
    expect(packGroups(book(many, ents), 2026).map(g => g.map(b => b.id))).toEqual([['b1'], ['b2', 'b3']]);
    expect(packGroups(book(many, ents), 2025).map(g => g.map(b => b.id))).toEqual([['b1'], ['b4'], ['b2']]);
  });
});

describe('backup', () => {
  const good = JSON.parse(fixture('good-backup.json'));
  test('round trip keeps every field of every record', () => {
    const back = fromBackup(fixture('good-backup.json'));
    expect(back.businesses).toEqual(good.businesses);
    expect(back.entries).toEqual(good.entries);
    expect(back.settings).toEqual({ onboarded: true, setAsidePct: 35, haptics: false, lastBusinessId: 'b2', packsShared: 0 });
    const again = fromBackup(toBackup(back));
    expect(again).toEqual(back);
    expect(Object.keys(again.entries[0]).sort()).toEqual(['amount', 'businessId', 'category', 'createdAt', 'date', 'flow', 'id', 'note', 'title', 'updatedAt']);
  });
  test('a backup saved by a text editor with a byte-order mark still restores', () => {
    expect(fromBackup(fixture('bom-backup.json')).entries).toEqual(good.entries);
  });
  test.each([
    ['truncated-backup.json', "isn't a Quarterbook backup"],
    ['foreign.json', "isn't a Quarterbook backup"],
    ['empty.json', "isn't a Quarterbook backup"],
    ['damaged-fields-backup.json', '2 records in it'],
    ['orphan-entry-backup.json', '1 record in it'],
    ['newer-version-backup.json', 'newer Quarterbook'],
    ['all-retired-backup.json', 'marked as not in use'],
  ])('%s is refused in plain words', (file, words) => {
    expect(() => fromBackup(fixture(file))).toThrow(words);
    expect(() => fromBackup(fixture(file))).toThrow('Nothing was changed');
  });
  test.each(['null', '[]', '42', '"text"', '{"format":"quarterbook-backup","entries":{},"businesses":[]}'])('%s is refused', text => {
    expect(() => fromBackup(text)).toThrow("isn't a Quarterbook backup");
  });
});

describe('checking stored records', () => {
  test('bad rows are counted and left out; good ones kept; duplicates keep the first', () => {
    const { data, bad } = checkData({
      businesses: [B('b1', 'self'), { id: 'b9', name: '', kind: 'self', archived: false, sort: 0, createdAt: 0 }, B('b1', 'property')],
      entries: [entry({ id: 'ok' }), entry({ id: 'ok' }), entry({ amount: 0 }), entry({ amount: -5 }), entry({ amount: 1.5 }), entry({ amount: MAX_PENCE + 1 }),
        entry({ category: 'pr.rent' }), entry({ flow: 'in' }), entry({ date: '2026-02-30' }), entry({ businessId: 'b9' }), null, 'x'],
      settings: { setAsidePct: '25', haptics: 'yes', onboarded: true, lastBusinessId: 5 },
    });
    expect(data.businesses.map(b => b.id)).toEqual(['b1']);
    expect(data.entries.map(e => e.id)).toEqual(['ok']);
    expect(bad).toBe(2 + 11 + 3); // three settings put back to their defaults count too (rule 41g)
    expect(data.settings).toEqual({ onboarded: true, setAsidePct: 25, haptics: true, lastBusinessId: null, packsShared: 0 });
  });
  test('settings outside the range go back to their defaults', () => {
    expect(cleanSettings({ setAsidePct: 101 }).setAsidePct).toBe(25);
    expect(cleanSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('Quarter screen cards', () => {
  test('a source no longer in use gets a card while it has money this tax year, so the cards add up to set-aside', () => {
    const d: Data = {
      trips: [],
      businesses: [B('b1', 'self'), B('b2', 'property', { archived: true }), B('b3', 'self', { archived: true })],
      entries: [entry({ businessId: 'b1', date: '2026-05-01' }), entry({ id: 'r', businessId: 'b2', flow: 'in', category: 'pr.rent', date: '2026-06-01' }),
        entry({ id: 'old', businessId: 'b3', date: '2026-03-01' })],
      settings: DEFAULT_SETTINGS,
    };
    expect(quarterCards(d, '2026-11-07').map(c => [c.business.id, c.retired])).toEqual([['b1', false], ['b2', true]]);
    // b3's only money was last tax year: no card, and set-aside doesn't count it either
    expect(setAside(d.entries, d.businesses, 2026, 25)).toBe(setAside(d.entries, d.businesses.slice(0, 2), 2026, 25));
  });
});

describe("rule 41k: one date window for every home figure, and restore keeps entry's date rule", () => {
  const d: Data = {
    trips: [],
    businesses: [B('b1', 'self')],
    entries: [entry({ flow: 'in', category: 'se.turnover', amount: 100000, date: '2026-11-01' }),
      entry({ flow: 'in', category: 'se.turnover', amount: 500000, date: '2026-12-01' })], // dated ahead, same quarter and year
    settings: DEFAULT_SETTINGS,
  };
  test('a future-dated entry counts in neither the cards nor the set-aside until its day', () => {
    const h = homeFigures(d, '2026-11-07');
    expect(h.cards[0].year.in).toBe(100000);
    expect(h.cards[0].quarter.in).toBe(100000);
    expect(h.aside).toBe(25000); // 25% of the £1,000 the cards show, not of £6,000
    expect(homeFigures(d, '2026-12-01').aside).toBe(150000); // and it counts once its day comes
  });
  test("a backup with an entry dated after today is refused in plain words, like the Add screen's date picker", () => {
    const text = toBackup(d);
    expect(() => fromBackup(text, '2026-11-07')).toThrow(/1 entry dated after today.*Nothing was changed/);
    expect(fromBackup(text, '2026-12-01').entries.length).toBe(2);
  });
});
