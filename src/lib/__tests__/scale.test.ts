/// <reference types="jest" />
// Rule 42g: what Home and the log rebuild after every saved entry, timed on a heavy user's records: 40,000 entries
// over seven tax years in three businesses (about 15 a day, every day), and the backup check on opening.
import { allEntries } from '../csv';
import { type Business, type Data, DEFAULT_SETTINGS, type Entry, checkData, homeFigures, recents, taxYearsWithData } from '../model';

const N = 40_000;
const biz: Business[] = [
  { id: 'b1', name: 'Plumbing', kind: 'self', archived: false, sort: 0, createdAt: 0 },
  { id: 'b2', name: 'Flat 2', kind: 'property', archived: false, sort: 1, createdAt: 0 },
  { id: 'b3', name: 'Old van work', kind: 'self', archived: true, sort: 2, createdAt: 0 },
];
const day0 = Date.UTC(2019, 3, 6);
const entries: Entry[] = Array.from({ length: N }, (_, i) => ({
  id: 'e' + i,
  businessId: biz[i % 3].id,
  flow: i % 4 === 0 ? 'in' : 'out',
  amount: 100 + ((i * 7919) % 250_000),
  date: new Date(day0 + Math.floor(i / 15) * 86_400_000).toISOString().slice(0, 10),
  category: biz[i % 3].kind === 'property' ? (i % 4 === 0 ? 'pr.rent' : 'pr.repairs') : i % 4 === 0 ? 'se.turnover' : 'se.repairs',
  title: 'Item ' + (i % 300),
  note: '',
  createdAt: i,
  updatedAt: i,
}));
const data: Data = { businesses: biz, entries, trips: [], settings: { ...DEFAULT_SETTINGS, onboarded: true } };
const today = entries[N - 1].date;

function timed<T>(f: () => T): [T, number] {
  f(); // warm-up, as after the first render
  const t = performance.now();
  const r = f();
  return [r, performance.now() - t];
}

it(`Home's figures, repeats and year list stay quick at ${N} entries`, () => {
  const [home, tHome] = timed(() => homeFigures(data, today));
  const [rec, tRec] = timed(() => recents(entries));
  const [years, tYears] = timed(() => taxYearsWithData(entries, today));
  expect(home.cards.length).toBeGreaterThan(0);
  expect(home.cards.every(c => c.year.count > 0)).toBe(true);
  expect(rec.length).toBeGreaterThan(0);
  expect(years.length).toBeGreaterThanOrEqual(7);
  console.log(`homeFigures ${tHome.toFixed(0)} ms, recents ${tRec.toFixed(0)} ms, years ${tYears.toFixed(0)} ms`);
  // All three run after each save; a phone is a few times slower than this PC.
  expect(tHome + tRec + tYears).toBeLessThan(150);
});

it('opening a heavy record file (the checks on load) and building the full export stay quick', () => {
  const raw = JSON.parse(JSON.stringify(data));
  const [checked, tCheck] = timed(() => checkData(raw));
  expect(checked.bad).toBe(0);
  expect(checked.data.entries.length).toBe(N);
  const [csv, tCsv] = timed(() => allEntries(data));
  expect(csv.split(/\r?\n/).length).toBeGreaterThan(N);
  console.log(`checkData ${tCheck.toFixed(0)} ms, export ${tCsv.toFixed(0)} ms`);
  expect(tCheck).toBeLessThan(500);
  expect(tCsv).toBeLessThan(1000);
});
