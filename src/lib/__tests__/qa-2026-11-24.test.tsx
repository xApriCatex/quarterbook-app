// The outside QA sweep of 24 November 2026 (reports/qa-sweep-2026-11-24-quarterbook.md): one test per finding fixed here,
// each named after it, each failing on the code before the fix. The phone-only parts (purchase, keychain, share sheet,
// SQLite) are tested in pro-native, secret-native, share-native and db-native.
/* eslint-disable @typescript-eslint/no-require-imports -- the store and screens are loaded after the fakes are in place */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import type { Business, Data, Entry, Trip } from '../model';

jest.mock('../db', () => jest.requireActual('../db.ts')); // the browser preview's storage, on a plain object below
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
let mockDay = '2026-11-07';
const mockDayWatchers = new Set<() => void>();
jest.mock('../clock', () => {
  const { useSyncExternalStore } = require('react');
  const sub = (l: () => void) => { mockDayWatchers.add(l); return () => { mockDayWatchers.delete(l); }; };
  return { useToday: () => useSyncExternalStore(sub, () => mockDay), currentDay: () => mockDay, watchDay: () => () => {} };
});
let mockPro = true;
let mockOffer: { product: 'loading' | 'ready' | 'failed'; price: string | null };
const mockLoadPrice = jest.fn(async () => {});
jest.mock('../pro', () => ({
  ...jest.requireActual('../pro-common'),
  isPro: () => mockPro,
  loadPrice: () => mockLoadPrice(),
  usePro: () => ({ status: mockPro ? 'owned' : 'free', ...mockOffer, busy: false, error: null, pro: mockPro }),
}));
let mockParams: Record<string, string> = {};
const mockRouter = { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => true };
jest.mock('expo-router', () => ({ ...jest.requireActual('expo-router'), router: mockRouter, useLocalSearchParams: () => mockParams }));
let mockLockIsOn = async () => false; // 43dd: a test can hold the keychain's answer back
const mockSetLock = jest.fn(async (_on: boolean) => true);
jest.mock('../lock', () => ({
  lockIsOn: () => mockLockIsOn(), setLock: (on: boolean) => mockSetLock(on), onLockChange: () => () => {}, unlock: async () => true,
  NO_PASSCODE: 'no passcode', LOCK_SAVE_FAILED: 'lock save failed',
}));
const mockAuth = { during: null as null | (() => void) };
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2 },
  getEnrolledLevelAsync: async () => 2,
  authenticateAsync: async () => { mockAuth.during?.(); return { success: true }; },
}));
const mockSecrets = new Map<string, string>();
jest.mock('../secret', () => ({
  readSecret: async (k: string) => mockSecrets.get(k) ?? null,
  writeSecret: async (k: string, v: string) => { mockSecrets.set(k, v); return true; },
}));
const mockKeep = { next: null as null | Promise<string[]> };
const mockDiscarded: string[][] = [];
jest.mock('../receipts', () => ({
  keepReceipts: (picked: string[]) => mockKeep.next ?? Promise.resolve(picked.map((_, i) => `kept${i}.jpg`)),
  discardReceipts: (names: string[]) => { mockDiscarded.push(names); },
  pickReceipt: async () => 'cache/picked.jpg',
  receiptUri: () => '',
  release: () => {},
  sweepReceipts: () => 0,
  readReceipts: async () => ({}),
  writeReceipts: async () => {},
}));
jest.mock('../tidy', () => ({ tidyNow: () => 0, startTidy: () => {}, TIDY_DELAY: 16000 }));
const mockSharedNames: string[] = [];
jest.mock('../share', () => ({ shareText: async (_t: string, name: string) => { mockSharedNames.push(name); return true; }, clearFiles: () => {}, pickText: async () => null, wipeCount: () => 0 }));
const mockYearEnds: string[][] = [];
jest.mock('../files', () => ({ applyRestore: async () => {}, shareYearEnd: async (bs: { id: string }[]) => { mockYearEnds.push(bs.map(b => b.id)); }, backupText: async () => ({ text: '', missing: 0 }) }));
jest.mock('../rate', () => ({ afterPackShared: async () => {} }));

const mem = new Map<string, string>();
let mockFull = false; // the device refuses every save
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { if (mockFull || refuse(v)) throw new Error('QuotaExceededError'); mem.set(k, v); },
  removeItem: (k: string) => { mem.delete(k); },
};
let refuse = (_v: string) => false;

const store = require('../store') as typeof import('../store');
const { quarterPack } = require('../csv') as typeof import('../csv');
const { totals } = require('../model') as typeof import('../model');
const { categoriesFor } = require('../categories') as typeof import('../categories');
const { tripClaims } = require('../mileage') as typeof import('../mileage');
const { addDays, today } = require('../taxyear') as typeof import('../taxyear');
const { Button } = require('../../components/ui') as typeof import('../../components/ui');
// The screens load once here, outside any one test's time limit (a whole screen is slow to load on a busy PC).
const Export = require('../../app/(tabs)/export').default as () => React.JSX.Element;
const Settings = require('../../app/settings').default as () => React.JSX.Element;
const Welcome = require('../../app/welcome').default as () => React.JSX.Element;
const Mileage = require('../../app/mileage').default as () => React.JSX.Element;
const Businesses = require('../../app/businesses').default as () => React.JSX.Element;
const Home = require('../../app/(tabs)/index').default as () => React.JSX.Element;
const Add = require('../../app/add').default as () => React.JSX.Element;
const Pro = require('../../app/pro').default as () => React.JSX.Element;

const SETTINGS = { onboarded: true, setAsidePct: 25, haptics: false, lastBusinessId: null, packsShared: 0 };
const B = (id: string, name: string, kind: Business['kind'] = 'self'): Business => ({ id, name, kind, archived: false, sort: Number(id.slice(1)), createdAt: 1 });
let seq = 0;
const E = (businessId: string, date: string, category: string, amount: number, flow: Entry['flow'] = 'in'): Entry => ({
  id: `e${++seq}`, businessId, flow, amount, date, category, title: category, note: '', createdAt: seq, updatedAt: seq,
});
const T = (id: string, businessId: string, tenths: number, date: string): Trip => ({
  id, businessId, date, tenths, vehicle: 'car', purpose: 'Client visit', createdAt: 1, updatedAt: 1,
});
const book = (businesses: Business[], entries: Entry[] = [], trips: Trip[] = []): Data => ({ businesses, entries, trips, settings: SETTINGS });

let alerts: string[] = [];
let clock = 1_800_000_000_000;
beforeEach(() => {
  mem.clear();
  mockFull = false;
  refuse = () => false;
  mockPro = true;
  mockOffer = { product: 'failed', price: null };
  mockLoadPrice.mockClear();
  mockParams = {};
  mockDay = '2026-11-07';
  mockKeep.next = null;
  mockDiscarded.length = 0;
  mockSetLock.mockReset().mockImplementation(async () => true);
  Object.values(mockRouter).forEach(f => (f as jest.Mock).mockClear?.());
  alerts = [];
  // Alerts are answered "yes" (the destructive button), and their titles kept.
  jest.spyOn(Alert, 'alert').mockImplementation((title, _msg, buttons) => {
    alerts.push(String(title));
    buttons?.find(b => b.style === 'destructive')?.onPress?.();
  });
  // Each tap is a second later than the last, so the double-tap guard never swallows a test's taps.
  jest.spyOn(performance, 'now').mockImplementation(() => (clock += 1000));
  store.replaceAllData(book([B('b1', 'Plumbing')]));
});
afterEach(() => jest.restoreAllMocks());

it.each(['loading', 'failed'] as const)('43bj: the %s paywall has neither a stale price nor a Buy button', async product => {
  mockPro = false;
  mockOffer = { product, price: '£19.99' };
  await render(<Pro />);
  expect(mockLoadPrice).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/£19\.99/)).toBeNull();
  expect(screen.queryByRole('button', { name: /Get Pro/ })).toBeNull();
  if (product === 'failed') {
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockLoadPrice).toHaveBeenCalledTimes(2);
  }
});

it('43bk: onboarding promises the free spreadsheets and the paywall lists the year-end PDF as Pro', async () => {
  mockPro = false;
  store.replaceAllData(book([]));
  const intro = await render(<Welcome />);
  expect(screen.getByText('· Quarter packs and the every-entry spreadsheet are always free.')).toBeTruthy();
  await intro.unmount();
  await render(<Pro />);
  expect(screen.getByText(/The quarter pack and every-entry spreadsheet/)).toBeTruthy();
  expect(screen.getByText(/A year-end PDF summary for each business/)).toBeTruthy();
});

it.each([{}, { id: 'gone' }])('43bs/43bm: an Add route without its record offers Back and still shows the save warning (%o)', async params => {
  store.replaceAllData(book([]));
  mockParams = params as Record<string, string>;
  mockFull = true;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  expect(() => store.setSetting('haptics', true)).toThrow();
  await render(<Add />);
  expect(screen.getByText(mockParams.id ? 'Entry not found' : 'No income source')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  expect(screen.getAllByText(/Couldn't save/)).toHaveLength(1);
});

it('43dr/43dp: an Add save warns while its photo is copying and cannot overwrite a newer row', async () => {
  jest.useFakeTimers();
  try {
    const entry = E('b1', '2026-10-10', 'se.turnover', 10000);
    store.replaceAllData(book([B('b1', 'Plumbing')], [entry]));
    mockParams = { id: entry.id };
    let finish!: (files: string[]) => void;
    mockKeep.next = new Promise(resolve => { finish = resolve; });
    await render(<Add />);
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(screen.getByText(store.SAVING)).toBeTruthy();
    const replacement = { ...entry, amount: 99999 };
    await act(async () => store.replaceAllData({ ...store.getData(), entries: [replacement] }));
    await act(async () => { finish(['kept1234.jpg']); });
    expect(mockDiscarded).toEqual([['kept1234.jpg']]);
    expect(store.getData().entries[0]).toBe(replacement);
    expect(screen.queryByText(store.SAVING)).toBeNull();
  } finally { jest.useRealTimers(); }
});

describe('QA C4: homes\' mortgage interest follows the rules of its own tax year', () => {
  it('2019-20 still took 25% off profit; the other 75% is the tax reduction part', () => {
    const es = [E('p1', '2019-06-01', 'pr.rent', 100000), E('p1', '2019-06-02', 'pr.mortgage', 40000, 'out')];
    const t = totals(es, '2019-04-06', '2020-04-05');
    expect(t.profit).toBe(90000);
    expect(t.credit).toBe(30000);
    expect(t.creditAllowed).toBe(10000);
    const pack = quarterPack(book([B('p1', 'Flat 2', 'property')], es), [B('p1', 'Flat 2', 'property')], 2019);
    expect(pack).toContain('Mortgage interest (homes),44,expenses.residentialFinancialCost,300.00,300.00');
    expect(pack).toContain('Loan interest (non-residential) (includes the 25% of mortgage interest (homes) still allowed in 2019-20),26,expenses.financialCosts,100.00,100.00');
  });
  it('box 26 has one figure: the other loan interest plus the allowed part of homes" interest, in the pack and the PDF', () => {
    const { yearEndHtml } = require('../yearend') as typeof import('../yearend');
    const flat = B('p1', 'Flat 2', 'property');
    const es = [E('p1', '2019-06-01', 'pr.rent', 100000), E('p1', '2019-06-02', 'pr.mortgage', 40000, 'out'), E('p1', '2019-06-03', 'pr.finance', 5000, 'out')];
    const pack = quarterPack(book([flat], es), [flat], 2019);
    expect(pack.split(/\r?\n/).filter(l => /,26,/.test(l))).toHaveLength(1);
    expect(pack).toMatch(/,26,expenses\.financialCosts,150\.00,150\.00/);
    const html = yearEndHtml(book([flat], es), [flat], 2019, '2026-11-24');
    expect(html).toMatch(/Mortgage interest \(homes\)[^<]*<\/td><td>44<\/td><td>£300\.00/);
    expect(html).toMatch(/Loan interest \(non-residential\)[^<]*<\/td><td>26<\/td><td>£150\.00/);
  });
  it('the allowed share is worked out on the year total, so many small payments are not rounded away', () => {
    const es = [1, 2, 3, 4].map(i => E('p1', `2019-06-0${i}`, 'pr.mortgage', 1, 'out'));
    expect(totals(es, '2019-04-06', '2020-04-05').creditAllowed).toBe(1);
  });
  it('from 2020-21 none of it is taken off profit, as before', () => {
    const t = totals([E('p1', '2026-06-01', 'pr.rent', 100000), E('p1', '2026-06-02', 'pr.mortgage', 40000, 'out')], '2026-04-06', '2027-04-05');
    expect([t.profit, t.credit, t.creditAllowed]).toEqual([100000, 40000, 0]);
  });
});

describe('QA C5: HMRC\'s flat mileage rate only from the year it began for that kind of business', () => {
  it('a landlord\'s trip on 5 April 2017 earns nothing; on 6 April 2017 it earns 45p a mile', () => {
    const bs = [B('p1', 'Flat 2', 'property')];
    const claims = tripClaims([T('t1', 'p1', 1000, '2017-04-05'), T('t2', 'p1', 1000, '2017-04-06')], bs);
    expect(claims.get('t1')).toBe(0);
    expect(claims.get('t2')).toBe(4500);
  });
  it("QA re-read R11: a landlord's note for those years names HMRC's earlier concession, not only real running costs", () => {
    const { beforeFlatRate } = require('../mileage') as typeof import('../mileage');
    expect(beforeFlatRate('property')).toContain('2017-18');
    expect(beforeFlatRate('property')).toMatch(/concession/);
    expect(beforeFlatRate('property')).toMatch(/flat-rate amount/);
    expect(beforeFlatRate('self')).toContain('2013-14');
    expect(beforeFlatRate('self')).not.toMatch(/concession/);
  });
});

describe('QA H1: lease premiums and reverse premiums have their own SA105 boxes', () => {
  it('a £3,000 lease premium goes to box 22, not into other income', () => {
    const lets = B('p1', 'Flat 2', 'property');
    expect(categoriesFor('property', 'in').map(c => c.code)).toEqual(['pr.rent', 'pr.otherIncome', 'pr.leasePremium', 'pr.reversePremium']);
    const pack = quarterPack(book([lets], [E('p1', '2026-07-15', 'pr.leasePremium', 300000)]), [lets], 2026);
    expect(pack).toContain('In,Premium for granting a lease,22,income.premiumsOfLeaseGrant,0.00,0.00,3000.00,3000.00');
    expect(pack).toContain('In,Other property income,20,income.otherIncome,0.00,0.00,0.00,0.00');
    expect(pack).toContain('In,Reverse premium or inducement,23,income.reversePremiums,');
  });
});

describe('QA H6: a save re-checks the day, so a phone clock moved back can\'t make a record the restore refuses', () => {
  it('an entry or a trip dated after today is refused with a plain message, and nothing is saved', () => {
    const tomorrow = addDays(today(), 1);
    expect(() => store.saveEntry({ businessId: 'b1', flow: 'in', amount: 500, date: tomorrow, category: 'se.turnover', title: 'Job', note: '' }))
      .toThrow(store.futureDate(tomorrow));
    expect(() => store.saveTrip({ businessId: 'b1', date: tomorrow, tenths: 100, vehicle: 'car', purpose: '' })).toThrow(store.futureDate(tomorrow));
    expect(store.getData().entries).toHaveLength(0);
    expect(store.getData().trips).toHaveLength(0);
  });
});

describe('QA M5: a long mileage history is worked out quickly', () => {
  it('20,000 trips in one trade, vehicle and tax year', () => {
    const trips = Array.from({ length: 20000 }, (_, i) => T(`t${i}`, 'b1', 100, '2026-06-01'));
    const start = Date.now(); // the real clock: performance.now is the tap guard's fake one in these tests
    const claims = tripClaims(trips, [B('b1', 'Plumbing')]);
    const ms = Date.now() - start;
    expect(claims.size).toBe(20000);
    expect(ms).toBeLessThan(800); // 2,285 ms before the fix
  });
});

describe('QA M6: a clock moved back doesn\'t make a button ignore taps', () => {
  it('a tap after the clock went back a day still works, and a real double tap is still one', async () => {
    const onPress = jest.fn();
    await render(<Button label="Share quarter pack" onPress={onPress} />);
    let wall = 1_900_000_000_000;
    let steady = 5_000;
    jest.spyOn(Date, 'now').mockImplementation(() => wall);
    jest.spyOn(performance, 'now').mockImplementation(() => steady);
    await fireEvent.press(screen.getByRole('button', { name: 'Share quarter pack' }));
    wall -= 86_400_000; // the phone's clock set back a day, a second later
    steady += 1000;
    await fireEvent.press(screen.getByRole('button', { name: 'Share quarter pack' }));
    wall -= 3_600_000; // the clock corrected again between two taps of a double tap
    steady += 100;
    await fireEvent.press(screen.getByRole('button', { name: 'Share quarter pack' }));
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('QA re-read H1: the Export screen says what the quarter pack leaves out', () => {
  it('a landlord is told residential finance costs brought forward are not in the pack; a trade is not', async () => {
    store.replaceAllData(book([B('b1', 'Plumbing'), B('p1', 'Flat 2', 'property')], [E('p1', '2026-06-01', 'pr.rent', 10000), E('b1', '2026-06-01', 'se.turnover', 100)]));
    await render(<Export />);
    expect(screen.getAllByText(/brought forward/)).toHaveLength(1);
    expect(screen.queryAllByText(/each HMRC category,/)).toHaveLength(0);
  });
});

describe('QA M7: an Export screen left open follows the day until a year is picked', () => {
  it('on 8 May the untouched screen moves on to the new tax year', async () => {
    store.replaceAllData(book([B('b1', 'Plumbing')], [E('b1', '2026-06-01', 'se.turnover', 10000)]));
    mockDay = '2027-05-07';
    await render(<Export />);
    expect(screen.getByRole('radio', { name: '2026-27', checked: true })).toBeTruthy();
    await act(async () => { mockDay = '2027-05-08'; mockDayWatchers.forEach(l => l()); });
    expect(screen.getByRole('radio', { name: '2027-28', checked: true })).toBeTruthy();
  });
});

describe('QA M8: Delete everything says so when the app lock could not be turned off', () => {
  it('the book is wiped, and a lock still on is told, not hidden', async () => {
    mockSetLock.mockImplementation(async () => { throw new Error('keychain refused'); });
    await render(<Settings />);
    await act(async () => { fireEvent.press(screen.getByText('Delete everything')); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(store.getData().businesses).toHaveLength(0);
    expect(mockRouter.replace).toHaveBeenCalledWith('/welcome');
    expect(alerts).toContain('The app lock is still on');
  });
});

describe('QA M9: a first-run setup that failed halfway finishes on the retry', () => {
  it('the source was saved but the next step was refused: the retry carries on with it, never adds it twice', async () => {
    store.replaceAllData({ ...book([]), settings: { ...SETTINGS, onboarded: false } });
    await render(<Welcome />);
    await fireEvent.press(screen.getByRole('button', { name: 'Get started' }));
    await fireEvent.changeText(screen.getByLabelText('Name of the income source'), 'Plumbing');
    refuse = v => v.includes('"onboarded":true');
    await fireEvent.press(screen.getByRole('button', { name: 'Start with Plumbing' }));
    expect(alerts).toEqual(["Couldn't save"]);
    expect(store.getData().businesses.map(b => b.name)).toEqual(['Plumbing']);
    refuse = () => false;
    await fireEvent.press(screen.getByRole('button', { name: 'Carry on with Plumbing' }));
    expect(alerts).toEqual(["Couldn't save"]);
    expect(store.getData().businesses).toHaveLength(1);
    expect(store.getData().settings.onboarded).toBe(true);
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});

describe('QA M10: a trip delete that failed keeps the changes being typed into it', () => {
  it('the error shows, the trip stays, and the editor keeps the new purpose', async () => {
    store.replaceAllData(book([B('b1', 'Plumbing')], [], [T('t1', 'b1', 120, '2026-06-02')]));
    await render(<Mileage />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change' }));
    await fireEvent.changeText(screen.getByLabelText('Purpose of the trip'), 'Edited purpose');
    mockFull = true;
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Delete' })); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(alerts).toContain("Couldn't save");
    expect(store.getData().trips).toHaveLength(1);
    expect(screen.getByDisplayValue('Edited purpose')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });
});

describe('QA L1: a blank new name can\'t look saved', () => {
  it('with the name cleared, the button says to type one and does nothing; the editor stays open', async () => {
    await render(<Businesses />);
    await fireEvent.press(screen.getByRole('button', { name: 'Rename' }));
    await fireEvent.changeText(screen.getByLabelText('New name for Plumbing'), '  ');
    await fireEvent.press(screen.getByRole('button', { name: 'Type a name' }));
    expect(screen.getByLabelText('New name for Plumbing')).toBeTruthy();
    expect(store.getData().businesses[0].name).toBe('Plumbing');
  });
});

describe('QA L2: the Quarter line shows the quarter\'s profit, as the store listing says', () => {
  it('£100 in and £30 out this quarter shows a £70 profit', async () => {
    store.replaceAllData(book([B('b1', 'Plumbing')], [E('b1', '2026-10-10', 'se.turnover', 10000), E('b1', '2026-10-11', 'se.travel', 3000, 'out')]));
    await render(<Home />);
    expect(screen.getByText(/This quarter: \+£100\.00 in, −£30\.00 out, profit £70\.00/)).toBeTruthy();
  });
});

describe('QA H7: Cancel while a save is copying photos drops that save', () => {
  it('the entry is not changed, the copied photos are thrown away, and the screen goes back once', async () => {
    const e = E('b1', '2026-10-10', 'se.turnover', 10000);
    store.replaceAllData(book([B('b1', 'Plumbing')], [e]));
    mockParams = { id: e.id };
    let finish!: (names: string[]) => void;
    mockKeep.next = new Promise(r => { finish = r; });
    await render(<Add />);
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Choose a photo' })); });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Save changes' })); });
    await fireEvent.press(screen.getByText('Cancel'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    await act(async () => { finish(['copied.jpg']); await new Promise(r => setTimeout(r, 0)); });
    expect(store.getData().entries[0].receipts).toBeUndefined();
    expect(mockDiscarded).toEqual([['copied.jpg']]);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
  it('QA re-read R9: opened with nothing behind it, Cancel goes home; a photo copy failing after Cancel shows no alert', async () => {
    mockRouter.canGoBack = () => false;
    const e = E('b1', '2026-10-10', 'se.turnover', 10000);
    store.replaceAllData(book([B('b1', 'Plumbing')], [e]));
    mockParams = { id: e.id };
    let fail!: (e: Error) => void;
    mockKeep.next = new Promise((_, no) => { fail = no; });
    try {
      await render(<Add />);
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Choose a photo' })); });
      await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Save changes' })); });
      await fireEvent.press(screen.getByText('Cancel'));
      expect(mockRouter.back).not.toHaveBeenCalled();
      expect(mockRouter.replace).toHaveBeenCalledWith('/');
      await act(async () => { fail(new Error('no room')); await new Promise(r => setTimeout(r, 0)); });
      expect(alerts).toEqual([]);
    } finally {
      mockRouter.canGoBack = () => true;
    }
  });
});

describe('QA re-read R7: a delete or restore never acts on a book that changed meanwhile', () => {
  it('43dp: a stale confirmation is refused before another file is copied', async () => {
    const files = jest.requireActual('../files') as typeof import('../files');
    const receipts = require('../receipts') as typeof import('../receipts');
    const copy = jest.spyOn(receipts, 'writeReceipts');
    const before = store.getData();
    store.setSetting('setAsidePct', 40);
    await expect(files.applyRestore({ data: before, photos: {} }, before)).rejects.toThrow(files.OVERTAKEN);
    expect(copy).not.toHaveBeenCalled();
  });
  it('43dp: an ordinary edit while the restore copies photos survives the late restore', async () => {
    const files = jest.requireActual('../files') as typeof import('../files');
    const receipts = require('../receipts') as typeof import('../receipts');
    let copied!: (names: Record<string, string>) => void;
    jest.spyOn(receipts, 'writeReceipts').mockImplementation(() => new Promise(resolve => { copied = resolve; }));
    const before = store.getData();
    const run = files.applyRestore({ data: before, photos: {} });
    store.setSetting('setAsidePct', 40);
    copied({});
    await expect(run).rejects.toThrow(files.OVERTAKEN);
    expect(store.getData().settings.setAsidePct).toBe(40);
  });
  it('a trip replaced by a restore (same id) after its delete was confirmed is not deleted', () => {
    const t = { ...T('t1', 'b1', 50, '2026-06-01'), updatedAt: 5 };
    store.replaceAllData(book([B('b1', 'Plumbing')], [], [t]));
    const confirmedAt = t.updatedAt;
    store.replaceAllData(book([B('b1', 'Plumbing')], [], [{ ...t, tenths: 999, updatedAt: 9 }]));
    expect(() => store.removeTrip('t1', confirmedAt)).toThrow(store.CHANGED_SINCE);
    expect(store.getData().trips[0].tenths).toBe(999);
    store.removeTrip('t1', 9);
    expect(store.getData().trips).toHaveLength(0);
  });
  it('an entry edited after its delete was confirmed is not deleted', () => {
    const e = E('b1', '2026-10-10', 'se.turnover', 10000);
    store.replaceAllData(book([B('b1', 'Plumbing')], [e]));
    expect(() => store.removeEntry(e.id, e.updatedAt - 1)).toThrow(store.CHANGED_SINCE);
    expect(store.getData().entries).toHaveLength(1);
  });
  it('Delete everything waits while a restore copies photos, then can be confirmed on the restored book', async () => {
    const files = jest.requireActual('../files') as typeof import('../files');
    const receipts = require('../receipts') as { writeReceipts: (p: unknown) => Promise<Record<string, string>> };
    const before = receipts.writeReceipts;
    let copied!: () => void;
    receipts.writeReceipts = () => new Promise(r => { copied = () => r({}); });
    try {
      const restored = book([B('b9', 'Restored')], [E('b9', '2026-10-10', 'se.turnover', 500)]);
      const run = files.applyRestore({ data: restored, photos: {} });
      await new Promise(r => setTimeout(r, 0));
      expect(() => store.deleteEverything()).toThrow(store.SAVING);
      copied();
      await run;
      expect(store.getData().businesses[0].name).toBe('Restored');
      store.deleteEverything(store.getData());
      expect(store.getData().businesses).toEqual([]);
    } finally {
      receipts.writeReceipts = before;
    }
  });
});

describe('QA re-read R8: dates near midnight and across time zones', () => {
  it('an entry dated tomorrow here (saved a time zone ahead) can still be edited when its date is kept', () => {
    const day = today(); // the store's own clock
    const e = E('b1', addDays(day, 1), 'se.turnover', 10000);
    store.replaceAllData(book([B('b1', 'Plumbing')], [e]));
    const { id: _id, createdAt: _c, updatedAt: _u, ...input } = e;
    expect(() => store.saveEntry({ ...input, title: 'Changed' }, e.id)).not.toThrow();
    expect(store.getData().entries[0].title).toBe('Changed');
    expect(() => store.saveEntry({ ...input, date: addDays(day, 2) }, e.id)).toThrow(store.futureDate(addDays(day, 2), day));
  });
  it('a backup with a record dated one day ahead (made in a later time zone) restores; two days ahead is refused', () => {
    const { readBackup, toBackup } = require('../backup') as typeof import('../backup');
    const one = book([B('b1', 'Plumbing')], [E('b1', addDays(mockDay, 1), 'se.turnover', 100)]);
    expect(readBackup(toBackup(one), mockDay).data.entries).toHaveLength(1);
    const two = book([B('b1', 'Plumbing')], [E('b1', addDays(mockDay, 2), 'se.turnover', 100)]);
    expect(() => readBackup(toBackup(two), mockDay)).toThrow('after today');
  });
});

describe('QA M2: the app lock is not switched on if Pro ended while Face ID was up', () => {
  it('a refund during Face ID: the lock stays off and the reason is given', async () => {
    const lock = jest.requireActual('../lock.native') as typeof import('../lock.native');
    const { NEEDS_PRO } = require('../pro-common') as typeof import('../pro-common');
    mockSecrets.clear();
    mockAuth.during = () => { mockPro = false; };
    await expect(lock.setLock(true)).rejects.toThrow(NEEDS_PRO.lock);
    expect(mockSecrets.get('applock')).toBeUndefined();
    mockAuth.during = null;
  });
});

describe('QA M3: the Pro offer says what a second rental really gets', () => {
  it('extra businesses get their own pack; UK rentals share one property pack', () => {
    const { PRO_FEATURES } = require('../pro-common') as typeof import('../pro-common');
    expect(PRO_FEATURES[0]).toMatch(/each business gets its own quarter pack/);
    expect(PRO_FEATURES[0]).toMatch(/UK rentals share one property pack/);
  });
});

describe('QA M4: the full entries export works the tax year and quarter out once per day, not once per entry', () => {
  it('3,000 entries on 3 days need only 3 quarter look-ups', () => {
    const { allEntries } = require('../csv') as typeof import('../csv');
    const taxyear = require('../taxyear') as typeof import('../taxyear');
    const days = ['2026-05-01', '2026-08-01', '2026-11-01'];
    const d = book([B('b1', 'Plumbing')], Array.from({ length: 3000 }, (_, i) => E('b1', days[i % 3], 'se.turnover', 100)));
    const spy = jest.spyOn(taxyear, 'quarterOf');
    expect(allEntries(d).split('\n').length).toBeGreaterThan(3000);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(3);
  });
});

describe('rule sweep 2026-11-25', () => {
  beforeEach(() => { mockLockIsOn = async () => false; mockSharedNames.length = 0; });
  afterEach(() => { mockLockIsOn = async () => false; });

  it('43dd: the lock switch keeps what the person set, even when the first keychain read answers after the tap', async () => {
    let answer!: (v: boolean) => void;
    mockLockIsOn = () => new Promise<boolean>(r => { answer = r; });
    await render(<Settings />);
    await act(async () => { fireEvent(screen.getByTestId('switch-lock'), 'valueChange', true); });
    expect(screen.getByTestId('switch-lock').props.value).toBe(true);
    await act(async () => { answer(false); await new Promise(r => setTimeout(r, 0)); });
    expect(screen.getByTestId('switch-lock').props.value).toBe(true);
  });

  it('43dc: a screen that crashes shows plain words and Try again, never a blank app', async () => {
    const { ErrorBoundary } = require('../../app/_layout') as { ErrorBoundary?: (p: { error: Error; retry: () => Promise<void> }) => React.JSX.Element };
    expect(ErrorBoundary).toBeDefined();
    const retry = jest.fn(async () => {});
    const Boundary = ErrorBoundary!;
    await render(<Boundary error={new Error("boom")} retry={retry} />);
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.queryByText(/boom/)).toBeNull();
    await act(async () => { fireEvent.press(screen.getByText('Try again')); });
    expect(retry).toHaveBeenCalled();
  });

  it('43cz: sources whose names clean to the same file name still get files of their own', async () => {
    const bs = [B('b1', 'North West'), B('b2', 'North-West'), B('b3', 'UK property'), B('b4', 'Flat 1', 'property'), B('b5', '日本'), B('b6', 'Ελλάδα')];
    store.replaceAllData(book(bs, bs.map(b => E(b.id, '2026-07-01', b.kind === 'property' ? 'pr.rent' : 'se.turnover', 1000))));
    await render(<Export />);
    for (const b of screen.getAllByText('Share quarter pack')) await act(async () => { fireEvent.press(b); });
    expect(mockSharedNames).toHaveLength(6);
    expect(new Set(mockSharedNames.map(n => n.toLowerCase())).size).toBe(6);
    const { yearEndName } = require('../yearend') as typeof import('../yearend');
    const { packGroups } = require('../csv') as typeof import('../csv');
    const groups = packGroups(store.getData(), 2026);
    expect(new Set(groups.map(g => yearEndName(g, 2026, groups).toLowerCase())).size).toBe(groups.length);
  });

  it('43cx: two sources with the same name (a restored book) and two recent items with the same description are told apart', async () => {
    const bs = [B('b1', 'Plumbing'), B('b2', 'plumbing')];
    store.replaceAllData(book(bs, [{ ...E('b1', '2026-11-01', 'se.repairs', 1000, 'out'), title: 'Screwfix' }, { ...E('b2', '2026-11-02', 'se.repairs', 1000, 'out'), title: 'Screwfix' }]));
    await render(<Add />);
    expect(screen.getByLabelText('plumbing (2)')).toBeTruthy();
    expect(screen.getByLabelText('Screwfix · Plumbing')).toBeTruthy();
    expect(screen.getByLabelText('Screwfix · plumbing (2)')).toBeTruthy();
  });
});

describe('check of the 2026-12-02 rule pass: fixes no earlier test caught', () => {
  it('43dm/43dw: a trip replaced (same id, same time stamp) while its delete was being confirmed is not deleted', async () => {
    const t = { ...T('t1', 'b1', 120, '2026-06-02'), updatedAt: 5 };
    store.replaceAllData(book([B('b1', 'Plumbing')], [], [t]));
    await render(<Mileage />);
    await fireEvent.press(screen.getByRole('button', { name: 'Change' }));
    (Alert.alert as jest.Mock).mockImplementation((_title, _msg, buttons) => {
      store.replaceAllData(book([B('b1', 'Plumbing')], [], [{ ...t, tenths: 999 }])); // a restore lands under the dialog
      buttons?.find((b: { style?: string }) => b.style === 'destructive')?.onPress?.();
    });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Delete' })); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(store.getData().trips.map(x => x.tenths)).toEqual([999]);
  });

  it('43bm: the category list inside Add shows the save warning too', async () => {
    mockFull = true;
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => store.setSetting('haptics', true)).toThrow();
    await render(<Add />);
    await fireEvent.press(screen.getByRole('button', { name: /^Category:/ }));
    expect(screen.queryByRole('button', { name: /^Category:/ })).toBeNull(); // the list replaced the form
    expect(screen.getAllByText(/Couldn't save/)).toHaveLength(1);
  });

  it('43bh: the app lock switch reads Pro when it is tapped, not when Settings was drawn', async () => {
    await render(<Settings />);
    mockPro = false; // a refund lands while Settings is open
    await act(async () => { fireEvent(screen.getByTestId('switch-lock'), 'valueChange', true); });
    expect(mockSetLock).not.toHaveBeenCalled();
    expect(mockRouter.push).toHaveBeenCalledWith('/pro');
  });

  it('43dm/43dp: Restore passes the book the person saw, so a book changed under the dialog is not replaced', async () => {
    const { toBackup } = jest.requireActual('../backup') as typeof import('../backup');
    const share = jest.requireMock('../share') as { pickText: () => Promise<string | null> };
    const files = jest.requireMock('../files') as { applyRestore: (...a: unknown[]) => Promise<void> };
    const [pick, apply] = [share.pickText, files.applyRestore];
    const applied = jest.fn(async (..._a: unknown[]) => {});
    share.pickText = async () => toBackup(book([B('b7', 'From backup')]));
    files.applyRestore = applied;
    try {
      await render(<Settings />);
      const drawn = store.getData();
      (Alert.alert as jest.Mock).mockImplementation((title, _msg, buttons) => {
        alerts.push(String(title));
        if (title === 'Restore this backup?') store.replaceAllData(book([B('b8', 'Added meanwhile')]));
        buttons?.find((x: { style?: string }) => x.style === 'destructive')?.onPress?.();
      });
      await act(async () => { fireEvent.press(screen.getByText('Restore from a backup')); });
      await act(async () => { await new Promise(r => setTimeout(r, 0)); });
      expect(alerts).toContain('Restore this backup?');
      expect(applied).toHaveBeenCalledTimes(1);
      expect(applied.mock.calls[0][1]).toBe(drawn);
      expect(applied.mock.calls[0][1]).not.toBe(store.getData());
    } finally { share.pickText = pick; files.applyRestore = apply; }
  });

  it('43dz: a file cleanup that fails during Delete everything keeps the warning up and Try again finishes it', async () => {
    const share = jest.requireMock('../share') as { clearFiles: () => unknown; finishCleanup?: () => boolean };
    const clear = share.clearFiles;
    const finish = jest.fn(() => true);
    share.clearFiles = () => false;
    share.finishCleanup = finish;
    try {
      await render(<Settings />);
      await act(async () => { fireEvent.press(screen.getByText('Delete everything')); });
      await act(async () => { await new Promise(r => setTimeout(r, 0)); });
      expect(store.getData().businesses).toHaveLength(0);
      expect(screen.getByText(/remove some old copies/)).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(finish).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/remove some old copies/)).toBeNull();
    } finally { share.clearFiles = clear; delete share.finishCleanup; }
  });
});
