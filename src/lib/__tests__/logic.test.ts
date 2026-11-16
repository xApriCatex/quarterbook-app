import { CATEGORIES, categoriesFor } from '../categories';
import { allEntries, quarterPack } from '../csv';
import { fmtMoney, fmtSigned, padDisplay, penceToText, plain, press, textToPence } from '../money';
import { type Business, type Data, DEFAULT_SETTINGS, type Entry, recents, rememberedCategory, setAside, totals } from '../model';
import { addDays, daysBetween, inDays, nextUpdate, quarterOf, quarters, taxYearLabel, taxYearOf } from '../taxyear';
import { fromBackup, toBackup } from '../backup';

let n = 0;
const entry = (p: Partial<Entry>): Entry => ({
  id: 'e' + ++n, businessId: 'b1', flow: 'out', amount: 1000, date: '2026-05-01', category: 'se.repairs', title: '', note: '',
  createdAt: n, updatedAt: n, ...p,
});
const biz: Business[] = [
  { id: 'b1', name: 'Plumbing', kind: 'self', archived: false, sort: 0, createdAt: 0 },
  { id: 'b2', name: 'Flat 2', kind: 'property', archived: false, sort: 1, createdAt: 0 },
];

describe('tax year and quarters', () => {
  test('tax year turns on 6 April', () => {
    expect(taxYearOf('2026-04-05')).toBe(2025);
    expect(taxYearOf('2026-04-06')).toBe(2026);
    expect(taxYearOf('2027-01-10')).toBe(2026);
    expect(taxYearLabel(2026)).toBe('2026-27');
    expect(taxYearLabel(2099)).toBe('2099-00');
  });
  test('standard quarters and deadlines', () => {
    expect(quarters(2026).map(q => [q.start, q.end, q.due])).toEqual([
      ['2026-04-06', '2026-07-05', '2026-08-07'], ['2026-07-06', '2026-10-05', '2026-11-07'],
      ['2026-10-06', '2027-01-05', '2027-02-07'], ['2027-01-06', '2027-04-05', '2027-05-07'],
    ]);
    expect(quarterOf('2026-07-05').n).toBe(1);
    expect(quarterOf('2026-07-06').n).toBe(2);
    expect(quarterOf('2027-04-05').n).toBe(4);
  });
  test('next update: a finished quarter until its deadline, then the current one', () => {
    expect(nextUpdate('2026-10-05').due).toBe('2026-11-07'); // last day of Q2: Q2 is next
    expect(nextUpdate('2026-10-20').due).toBe('2026-11-07'); // Q2 ended, not yet due
    expect(nextUpdate('2026-11-07').due).toBe('2026-11-07'); // due today
    expect(nextUpdate('2026-11-08').due).toBe('2027-02-07'); // after the deadline: current quarter
    expect(nextUpdate('2026-04-20').due).toBe('2026-05-07'); // Q4 of the previous tax year
  });
  test('date arithmetic crosses months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(daysBetween('2026-10-05', '2026-11-07')).toBe(33);
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2); // across the clocks going forward
    expect(inDays(0)).toBe('today');
    expect(inDays(33)).toBe('in 33 days');
    expect(inDays(-2)).toBe('2 days late');
  });
});

describe('money', () => {
  test('number pad', () => {
    const typed = (keys: string) => keys.split('').reduce(press, '');
    expect(typed('12.5')).toBe('12.5');
    expect(typed('12.555')).toBe('12.55');
    expect(typed('..1')).toBe('0.1');
    expect(typed('0007')).toBe('7');
    expect(typed('99999999')).toBe('9999999');
    expect(press('12.5', 'back')).toBe('12.');
    expect(textToPence('12.5')).toBe(1250);
    expect(textToPence('0.05')).toBe(5);
    expect(textToPence('12.')).toBe(1200);
    expect(textToPence('')).toBe(0);
    expect(penceToText(1250)).toBe('12.50');
    expect(penceToText(1200)).toBe('12');
    expect(padDisplay('1234.5')).toBe('£1,234.5');
  });
  test('formatting', () => {
    expect(fmtMoney(123456)).toBe('£1,234.56');
    expect(fmtSigned(1250, 'in')).toBe('+£12.50');
    expect(fmtSigned(1250, 'out')).toBe('−£12.50');
    expect(plain(5)).toBe('0.05');
    expect(plain(-123456)).toBe('-1234.56');
  });
});

describe('categories', () => {
  test('codes are unique and every kind has both directions', () => {
    expect(new Set(CATEGORIES.map(c => c.code)).size).toBe(CATEGORIES.length);
    for (const k of ['self', 'property'] as const) for (const f of ['in', 'out'] as const) expect(categoriesFor(k, f).length).toBeGreaterThan(0);
  });
  test('self-employment covers SA103F boxes 15-30 except depreciation (29)', () => {
    const boxes = new Set(CATEGORIES.filter(c => c.kind === 'self').map(c => c.box));
    for (let b = 15; b <= 30; b++) if (b !== 29) expect(boxes.has(String(b))).toBe(true);
  });
});

describe('totals', () => {
  const es = [
    entry({ flow: 'in', amount: 500000, category: 'se.turnover', date: '2026-05-01' }),
    entry({ amount: 20000, category: 'se.repairs', date: '2026-06-01' }),
    entry({ amount: 5000, category: 'se.entertainment', date: '2026-06-02' }),
    entry({ flow: 'in', amount: 90000, category: 'pr.rent', businessId: 'b2', date: '2026-07-10' }),
    entry({ amount: 120000, category: 'pr.repairs', businessId: 'b2', date: '2026-07-11' }),
    entry({ flow: 'in', amount: 777, category: 'se.turnover', date: '2026-04-05' }), // previous tax year
  ];
  test('per business and period; entertaining kept out of profit', () => {
    const t = totals(es, '2026-04-06', '2027-04-05', 'b1');
    expect([t.in, t.out, t.disallowed, t.profit, t.count]).toEqual([500000, 20000, 5000, 480000, 3]);
    expect(t.byCategory['se.entertainment']).toBe(5000);
  });
  test('set aside counts a loss-making business as nothing', () => {
    expect(setAside(es, biz, 2026, 25)).toBe(120000); // 25% of £4,800; the flat lost £300
  });
  test('quarter pack is cumulative and has every category', () => {
    const d: Data = { businesses: biz, entries: es, trips: [], settings: DEFAULT_SETTINGS };
    const csv = quarterPack(d, [biz[0]], 2026);
    const repairs = csv.split('\r\n').find(l => l.startsWith('Out,Repairs and maintenance'))!.split(',');
    expect(repairs.slice(4)).toEqual(['200.00', '200.00', '0.00', '200.00', '0.00', '200.00', '0.00', '200.00']);
    expect(csv).toContain('periodExpenses.maintenanceCosts');
    expect(csv).toContain('Client entertaining (not allowed against tax)');
    const profit = csv.split('\r\n').find(l => l.startsWith('Total,Profit'))!.split(',');
    expect(profit[4]).toBe('4800.00');
  });
  test('all UK lets go in one property pack', () => {
    const flat3: Business = { id: 'b3', name: 'Flat 3', kind: 'property', archived: false, sort: 2, createdAt: 0 };
    const d: Data = { businesses: [...biz, flat3], entries: [...es, entry({ flow: 'in', amount: 10000, category: 'pr.rent', businessId: 'b3', date: '2026-07-12' })], trips: [], settings: DEFAULT_SETTINGS };
    const csv = quarterPack(d, [biz[1], flat3], 2026);
    expect(csv).toContain('UK property business,Flat 2 + Flat 3');
    const rent = csv.split('\r\n').find(l => l.startsWith('In,Rent received'))!.split(',');
    expect(rent[6]).toBe('1000.00'); // Q2 only: £900 + £100
  });
  test('all entries spreadsheet: one row each, oldest first, signed amounts, commas quoted', () => {
    const d: Data = { businesses: biz, entries: [...es, entry({ title: 'Wood, nails', date: '2026-08-01' })], trips: [], settings: DEFAULT_SETTINGS };
    const lines = allEntries(d, 2026).replace('\uFEFF', '').split('\r\n');
    expect(lines.length).toBe(1 + 6);
    expect(lines[1].startsWith('2026-05-01,2026-27,Q1,Plumbing')).toBe(true);
    expect(lines.some(l => l.includes('"Wood, nails"') && l.includes(',-10.00,'))).toBe(true);
  });
});

describe('remembering', () => {
  const es = [
    entry({ title: 'Screwfix', category: 'se.costOfGoods', createdAt: 1 }),
    entry({ title: 'screwfix ', category: 'se.repairs', createdAt: 2 }),
    entry({ title: 'Screwfix', category: 'pr.repairs', businessId: 'b2', createdAt: 3 }),
  ];
  test('a description remembers its latest category for the same kind of business', () => {
    expect(rememberedCategory(es, biz, 'SCREWFIX', 'b1', 'out')).toBe('se.repairs');
    expect(rememberedCategory(es, biz, 'Screwfix', 'b2', 'out')).toBe('pr.repairs');
    expect(rememberedCategory(es, biz, 'Screwfix', 'b1', 'in')).toBeNull();
  });
  test('recents: newest first, one per description and business', () => {
    expect(recents(es).map(r => [r.title, r.businessId])).toEqual([['Screwfix', 'b2'], ['screwfix', 'b1']]);
  });
});

describe('backup', () => {
  test('round trip, and a wrong file is refused in plain words', () => {
    const d: Data = { businesses: biz, entries: [entry({})], trips: [], settings: { ...DEFAULT_SETTINGS, setAsidePct: 30 } };
    const back = fromBackup(toBackup(d));
    expect(back.entries).toEqual(d.entries);
    expect(back.settings.setAsidePct).toBe(30);
    expect(() => fromBackup('{"format":"dimroom-backup","entries":[]}')).toThrow("isn't a Quarterbook backup");
  });
});
