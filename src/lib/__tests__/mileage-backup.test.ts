// The mileage maths against HMRC's published rates, the version 2 backup (trips and receipt photos), and the year-end page.
import { readBackup, toBackup } from '../backup';
import { allEntries } from '../csv';
import { claimFor, fmtMiles, mileageEntries, milesToTenths, tripClaims } from '../mileage';
import type { Business, Data, Entry, Trip } from '../model';
import { esc, yearEndHtml, yearEndName } from '../yearend';
import { JPG, PNG } from './fixtures/photos';

const B = (id: string, name: string, kind: Business['kind'] = 'self'): Business => ({ id, name, kind, archived: false, sort: 0, createdAt: 1 });
let seq = 0;
const T = (businessId: string, miles: number, date = '2026-06-01', vehicle: Trip['vehicle'] = 'car'): Trip => ({
  id: `t${++seq}`, businessId, date, tenths: Math.round(miles * 10), vehicle, purpose: '', createdAt: seq, updatedAt: seq,
});
const SETTINGS = { onboarded: true, setAsidePct: 25, haptics: false, lastBusinessId: null, packsShared: 0 };
const sum = (m: Map<string, number>, ts: Trip[]) => ts.reduce((s, t) => s + (m.get(t.id) ?? 0), 0);

describe('mileage at HMRC simplified-expenses rates', () => {
  // GOV.UK, https://www.gov.uk/simpler-income-tax-simplified-expenses/vehicles- (read 17 November 2026), table
  // "Flat rate per mile for 2026-2027 tax year": cars and goods vehicles first 10,000 miles 55p (45p before
  // 6 April 2026), after 10,000 miles 25p, motorcycles 24p. Its own worked example is checked first (rule 42y).
  it("GOV.UK's example: 11,000 business miles in 2026-27 claim £5,750", () => {
    // "10,000 miles x 55p = £5,500 / 1,000 miles x 25p = £250 / Total you can claim = £5,750"
    const bs = [B('b1', 'Plumbing')];
    const a = T('b1', 10000, '2026-05-01');
    const b = T('b1', 1000, '2026-09-01');
    const m = tripClaims([a, b], bs);
    expect(sum(m, [a, b])).toBe(575000);
  });
  it('45p a mile in 2025-26 and 55p from 2026-27, split exactly at 6 April 2026', () => {
    expect(claimFor(100, 'car', 2025)).toBe(450);
    expect(claimFor(100, 'car', 2026)).toBe(550);
    const bs = [B('b1', 'Plumbing')];
    const before = T('b1', 10, '2026-04-05');
    const after = T('b1', 10, '2026-04-06');
    const m = tripClaims([before, after], bs);
    expect(m.get(before.id)).toBe(450);
    expect(m.get(after.id)).toBe(550);
  });
  it('the trip that crosses 10,000 miles is split between 55p and 25p', () => {
    const bs = [B('b1', 'Plumbing')];
    const a = T('b1', 9990, '2026-05-01');
    const b = T('b1', 20, '2026-06-01');
    const m = tripClaims([b, a], bs); // order given does not matter: date order is used
    expect(m.get(a.id)).toBe(9990 * 55);
    expect(m.get(b.id)).toBe(10 * 55 + 10 * 25);
  });
  it('Budget 2026 (OOTLAR 2.7): above 10,000 miles a car claims 35p from 6 April 2027, 25p before; motorcycles stay 24p (Codex build-2 read, finding 6)', () => {
    expect(claimFor(100_100, 'car', 2026)).toBe(10000 * 55 + 10 * 25);
    expect(claimFor(100_100, 'car', 2027)).toBe(10000 * 55 + 10 * 35);
    expect(claimFor(120_000, 'motorcycle', 2027)).toBe(12000 * 24);
    const bs = [B('b1', 'Plumbing')];
    const a = T('b1', 10000, '2027-04-06');
    const b = T('b1', 10, '2027-05-01');
    expect(tripClaims([a, b], bs).get(b.id)).toBe(10 * 35);
  });
  it('the 10,000 miles start again in each tax year', () => {
    const bs = [B('b1', 'Plumbing')];
    const a = T('b1', 10000, '2026-04-06');
    const b = T('b1', 10, '2027-04-06');
    expect(tripClaims([a, b], bs).get(b.id)).toBe(550);
  });
  it('motorcycles are 24p a mile at any distance, and kept apart from the car miles', () => {
    const bs = [B('b1', 'Courier')];
    const car = T('b1', 9000);
    const bike = T('b1', 12000, '2026-07-01', 'motorcycle');
    const m = tripClaims([car, bike], bs);
    expect(m.get(bike.id)).toBe(12000 * 24);
    expect(m.get(car.id)).toBe(9000 * 55);
  });
  it('each trade has its own 10,000 miles; all lets share one, as one UK property business', () => {
    const bs = [B('s1', 'Plumbing'), B('s2', 'Etsy'), B('p1', 'Flat 2', 'property'), B('p2', 'Flat 3', 'property')];
    const trades = [T('s1', 6000), T('s2', 6000)];
    const lets = [T('p1', 6000, '2026-05-01'), T('p2', 6000, '2026-06-01')];
    const m = tripClaims([...trades, ...lets], bs);
    expect(m.get(trades[0].id)).toBe(6000 * 55);
    expect(m.get(trades[1].id)).toBe(6000 * 55);
    expect(sum(m, lets)).toBe(10000 * 55 + 2000 * 25);
  });
  it('tenths at 55p are rounded so the trips of a year add up to the exact yearly figure', () => {
    const bs = [B('b1', 'Plumbing')];
    const ts = [T('b1', 0.1, '2026-05-01'), T('b1', 0.1, '2026-05-02'), T('b1', 0.1, '2026-05-03')];
    const m = tripClaims(ts, bs);
    expect(ts.map(t => m.get(t.id))).toEqual([6, 5, 6]);
    expect(sum(m, ts)).toBe(Math.round(claimFor(3, 'car', 2026)));
  });
  it('a trip for a source that no longer exists is not counted', () => {
    expect(tripClaims([T('gone', 10)], [B('b1', 'Plumbing')]).size).toBe(0);
  });
  it('miles typed as text: whole, one decimal place, nothing else', () => {
    expect(milesToTenths('12')).toBe(120);
    expect(milesToTenths(' 3.4 ')).toBe(34);
    expect(milesToTenths('3.')).toBe(30);
    for (const bad of ['0', '0.0', '1.25', 'abc', '', '-3', '123456', '1,00,0', '12,50', '1.000,5']) expect(milesToTenths(bad)).toBeNull();
  });
  it('43p: the miles box reads back what the screen shows, and local digits and marks', () => {
    expect(milesToTenths('1,000')).toBe(10000);
    expect(milesToTenths('1,234.5')).toBe(12345);
    expect(milesToTenths('1 234,5')).toBe(12345); // a space as the group mark, a decimal comma
    expect(milesToTenths('12,5')).toBe(125);
    expect(milesToTenths('١٢٫٥')).toBe(125); // Arabic-Indic 12.5
    expect(milesToTenths('۱۲')).toBe(120); // Persian 12
    expect(milesToTenths('1 000')).toBe(10000);
    expect(milesToTenths(fmtMiles(12345).replace(/ miles?$/, ''))).toBe(12345);
  });
  it('trips become travel costs: box 20 for a trade, box 29 (pr.travel) for property', () => {
    const bs = [B('s1', 'Plumbing'), B('p1', 'Flat 2', 'property')];
    const es = mileageEntries([T('s1', 10), T('p1', 10)], bs);
    expect(es.map(e => [e.category, e.amount, e.flow])).toEqual([['se.travel', 550, 'out'], ['pr.travel', 550, 'out']]);
    expect(es[0].id.startsWith('trip:')).toBe(true);
  });
  it('the every-entry spreadsheet lists the mileage too', () => {
    const d: Data = { businesses: [B('b1', 'Plumbing')], entries: [], trips: [{ ...T('b1', 10), purpose: 'Supplier' }], settings: SETTINGS };
    expect(allEntries(d, 2026)).toContain('Mileage: 10 miles, Supplier');
  });
});

const E = (id: string, extra: Partial<Entry> = {}): Entry => ({
  id, businessId: 'b1', flow: 'out', amount: 1200, date: '2026-06-01', category: 'se.travel', title: 'Parts', note: '', createdAt: 1, updatedAt: 1, ...extra,
});
const book = (extra: Partial<Data> = {}): Data => ({ businesses: [B('b1', 'Plumbing')], entries: [E('e1')], trips: [], settings: SETTINGS, ...extra });
const TODAY = '2026-11-07';

describe('backup version 2', () => {
  it('a book without trips or photos is still written as version 1, so an older Quarterbook can read it', () => {
    const o = JSON.parse(toBackup(book()));
    expect(o.version).toBe(1);
    expect(o.trips).toBeUndefined();
    expect(o.photos).toBeUndefined();
  });
  it('trips and photos round-trip through a version 2 file', () => {
    const d = book({ entries: [E('e1', { receipts: ['abc123def.jpg', 'xyz789abc.png'] })], trips: [T('b1', 12.5)] });
    const text = toBackup(d, { 'abc123def.jpg': JPG, 'xyz789abc.png': PNG, 'unused000.jpg': JPG });
    expect(JSON.parse(text).version).toBe(2);
    const r = readBackup(text, TODAY);
    expect(r.data.trips).toEqual(d.trips);
    expect(r.data.entries[0].receipts).toEqual(['abc123def.jpg', 'xyz789abc.png']);
    expect(r.photos).toEqual({ 'abc123def.jpg': JPG, 'xyz789abc.png': PNG }); // a photo nothing uses is not carried
  });
  it('a photo that could not be read on the phone is left off its entry, so the file always restores', () => {
    const d = book({ entries: [E('e1', { receipts: ['abc123def.jpg', 'lost00000.jpg'] }), E('e2', { receipts: ['lost11111.jpg'] })] });
    const r = readBackup(toBackup(d, { 'abc123def.jpg': JPG }), TODAY);
    expect(r.data.entries.find(e => e.id === 'e1')!.receipts).toEqual(['abc123def.jpg']);
    expect(r.data.entries.find(e => e.id === 'e2')!.receipts).toBeUndefined();
  });
  it('a photos section that is not a list of photos at all refuses the whole file in plain words', () => {
    const o = JSON.parse(toBackup(book({ entries: [E('e1', { receipts: ['abc123def.jpg'] })] }), { 'abc123def.jpg': JPG }));
    for (const bad of ['photos', null, [JPG], 7]) {
      const text = JSON.stringify({ ...o, photos: bad });
      expect(() => readBackup(text, TODAY)).toThrow('its receipt photos are damaged');
      expect(() => readBackup(text, TODAY)).toThrow('Nothing was changed');
    }
  });
  it('43n: damaged, missing or HEIC photos refuse the whole file with their count, never a half restore', () => {
    const HEIC = 'AAAAGGZ0eXBoZWljAAAAAG1pZjE='; // an iPhone HEIC picture kept under a .jpg name
    const d = book({ entries: [E('e1', { receipts: ['abc123def.jpg', 'heic00000.jpg'] }), E('e2', { receipts: ['bad000000.jpg'] }), E('e3', { receipts: ['gone00000.png'] })] });
    const all = { 'abc123def.jpg': JPG, 'heic00000.jpg': JPG, 'bad000000.jpg': JPG, 'gone00000.png': PNG };
    const o = JSON.parse(toBackup(d, all));
    o.photos['heic00000.jpg'] = HEIC;
    o.photos['bad000000.jpg'] = 'not base64!';
    delete o.photos['gone00000.png'];
    expect(() => readBackup(JSON.stringify(o), TODAY)).toThrow("3 receipt photos in it can't be read");
    expect(() => readBackup(JSON.stringify(o), TODAY)).toThrow('Nothing was changed');
    delete o.photos['bad000000.jpg'];
    o.photos['bad000000.jpg'] = JPG;
    o.photos['gone00000.png'] = PNG;
    expect(() => readBackup(JSON.stringify(o), TODAY)).toThrow("1 receipt photo in it can't be read");
    const r = readBackup(toBackup(d, all), TODAY);
    expect(r.photos).toEqual(all);
    expect(r.data.entries).toHaveLength(3);
  });
  it('a receipt name that could reach outside the app folder counts as a damaged record', () => {
    const o = JSON.parse(toBackup(book({ entries: [E('e1', { receipts: ['abc123def.jpg'] })] }), { 'abc123def.jpg': JPG }));
    o.entries[0].receipts = ['../../secret.jpg'];
    o.photos = { '../../secret.jpg': JPG };
    expect(() => readBackup(JSON.stringify(o), TODAY)).toThrow("can't be read");
  });
  it('a damaged trip or a trip dated after today refuses the file', () => {
    const o = JSON.parse(toBackup(book({ trips: [T('b1', 5)] })));
    expect(() => readBackup(JSON.stringify({ ...o, trips: [{ ...o.trips[0], tenths: -1 }] }), TODAY)).toThrow("can't be read");
    expect(() => readBackup(JSON.stringify({ ...o, trips: [{ ...o.trips[0], date: '2027-01-01' }] }), TODAY)).toThrow('after today');
  });
  it('QA C2: a photo cut short (still starting like a JPEG or PNG) refuses the file, so it never replaces the good copy', () => {
    const o = JSON.parse(toBackup(book({ entries: [E('e1', { receipts: ['abc123def.jpg', 'xyz789abc.png'] })] }), { 'abc123def.jpg': JPG, 'xyz789abc.png': PNG }));
    for (const [name, cut] of [['abc123def.jpg', '/9j/AAAA'], ['abc123def.jpg', JPG.slice(0, 400)], ['xyz789abc.png', PNG.slice(0, 64)]]) {
      const text = JSON.stringify({ ...o, photos: { ...o.photos, [name]: cut } });
      expect(() => readBackup(text, TODAY)).toThrow("1 receipt photo in it can't be read");
    }
    expect(readBackup(JSON.stringify(o), TODAY).photos).toEqual({ 'abc123def.jpg': JPG, 'xyz789abc.png': PNG });
  });
  it('QA C3: a version 2 file missing its mileage log or photos section, or a version that is not exactly 1 or 2, is refused', () => {
    const o = JSON.parse(toBackup(book({ trips: [T('b1', 5)] })));
    const noTrips = { ...o, trips: undefined }; // JSON leaves an undefined field out, as if deleted
    expect(() => readBackup(JSON.stringify(noTrips), TODAY)).toThrow('its mileage log is missing');
    const noPhotos = { ...o, photos: undefined };
    expect(() => readBackup(JSON.stringify(noPhotos), TODAY)).toThrow('its receipt photos are damaged');
    for (const version of ['3', '2', 2.5, undefined, null]) {
      expect(() => readBackup(JSON.stringify({ ...o, version }), TODAY)).toThrow("isn't a Quarterbook backup");
    }
    expect(readBackup(JSON.stringify(o), TODAY).data.trips).toHaveLength(1);
  });
  it('QA re-read R10: a book with a lease premium is written as version 3, which this app reads and an older one calls newer', () => {
    const bs = [B('p1', 'Flat 2', 'property')];
    const d = book({ businesses: bs, entries: [E('e1', { businessId: 'p1', flow: 'in', category: 'pr.leasePremium' })] });
    const text = toBackup(d);
    const o = JSON.parse(text);
    expect(o.version).toBe(3);
    expect(Array.isArray(o.trips)).toBe(true);
    expect(readBackup(text, TODAY).data.entries[0].category).toBe('pr.leasePremium');
    expect(JSON.parse(toBackup(book())).version).toBe(1); // nothing new in the book: still readable by the oldest copy
    expect(() => readBackup(JSON.stringify({ ...o, version: 4 }), TODAY)).toThrow(/newer/);
  });
  it('QA re-read R10: a file with no settings section is refused as damaged, never restored with default settings', () => {
    for (const o of [JSON.parse(toBackup(book())), JSON.parse(toBackup(book({ trips: [T('b1', 5)] })))]) {
      for (const settings of [undefined, null, [], 'x']) {
        expect(() => readBackup(JSON.stringify({ ...o, settings }), TODAY)).toThrow('its settings are missing');
      }
    }
  });
  it('a version 1 file (made before Pro) restores with an empty mileage log', () => {
    expect(readBackup(toBackup(book()), TODAY).data.trips).toEqual([]);
  });
});

describe('the year-end page', () => {
  it('escapes everything typed, so a name can never change the page', () => {
    expect(esc(`<b>"Tom's" & co</b>`)).toBe('&lt;b&gt;&quot;Tom&#39;s&quot; &amp; co&lt;/b&gt;');
    const d = book({ businesses: [B('b1', '<script>x</script>')], entries: [E('e1', { title: '<img src=x onerror=1>' })] });
    const html = yearEndHtml(d, d.businesses, 2026, TODAY);
    expect(html).not.toContain('<script>x');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;');
  });
  it('shows the mileage claimed and warns against also claiming running costs', () => {
    const d = book({ trips: [T('b1', 10)] });
    const html = yearEndHtml(d, d.businesses, 2026, TODAY);
    expect(html).toContain('£5.50');
    expect(html).toMatch(/fuel|running costs/i);
  });
  it('names the file after the business (or "UK-property") and the tax year, with nothing unsafe in it', () => {
    expect(yearEndName([B('b1', 'Tom & Sons / Plumbing')], 2026)).toBe('Tom-Sons-Plumbing-year-end-2026-27');
    expect(yearEndName([B('p1', 'Flat 2', 'property')], 2025)).toBe('UK-property-year-end-2025-26');
    expect(yearEndName([B('b1', '日本')], 2026)).toBe('business-year-end-2026-27');
  });
});
