// Quarterbook Pro: every gate, every free path, and the mid-life persona: a free user restoring a book made with Pro.
// Each gate's test is named in tools/prove-pro.py, which swaps the gate out and checks that test fails.
/* eslint-disable @typescript-eslint/no-require-imports -- the store and screens are loaded after the fakes are in place */
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { Business, Data, Entry, Trip } from '../model';

jest.mock('../db', () => jest.requireActual('../db.ts')); // the browser preview's storage, on a plain object below
jest.mock('../receipts', () => jest.requireActual('../receipts.ts')); // photos in the same plain object
jest.mock('../clock', () => ({ useToday: () => '2026-11-07', currentDay: () => '2026-11-07', watchDay: () => () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
let mockPro = false;
jest.mock('../pro', () => ({
  ...jest.requireActual('../pro-common'),
  isPro: () => mockPro,
  usePro: () => ({ status: mockPro ? 'owned' : 'free', price: null, product: 'failed', busy: false, error: null, pro: mockPro }),
}));
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const real = jest.requireActual('expo-router');
  return { ...real, router: real.router, useLocalSearchParams: () => mockParams };
});
const mockShared: string[] = [];
jest.mock('../pdf', () => ({ sharePdf: async (html: string, name: string) => { mockShared.push(name, html); } }));
const mockAuth = { enrolled: 2, success: true };
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2 },
  getEnrolledLevelAsync: async () => mockAuth.enrolled,
  authenticateAsync: async () => ({ success: mockAuth.success }),
}));
const mockSecrets = new Map<string, string>();
jest.mock('../secret', () => ({
  readSecret: async (k: string) => mockSecrets.get(k) ?? null,
  writeSecret: async (k: string, v: string) => { mockSecrets.set(k, v); return true; },
}));

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
  get length() { return mem.size; }, key: (i: number) => [...mem.keys()][i] ?? null,
};

const store = require('../store') as typeof import('../store');
const files = require('../files') as typeof import('../files');
const backup = require('../backup') as typeof import('../backup');
const lock = require('../lock.native') as typeof import('../lock.native');
const { quarterPack } = require('../csv') as typeof import('../csv');
const { NEEDS_PRO } = require('../pro-common') as typeof import('../pro-common');
const Businesses = require('../../app/businesses').default as () => React.JSX.Element;
const Mileage = require('../../app/mileage').default as () => React.JSX.Element;
const Add = require('../../app/add').default as () => React.JSX.Element;

const SETTINGS = { onboarded: true, setAsidePct: 25, haptics: false, lastBusinessId: null, packsShared: 0 };
const B = (id: string, name: string, kind: Business['kind'] = 'self'): Business => ({ id, name, kind, archived: false, sort: Number(id.slice(1)), createdAt: 1 });
const E = (id: string, businessId: string, extra: Partial<Entry> = {}): Entry => ({
  id, businessId, flow: 'out', amount: 1200, date: '2026-06-01', category: 'se.travel', title: 'Parts', note: '', createdAt: 1, updatedAt: 1, ...extra,
});
const T = (id: string, businessId: string, tenths: number, date = '2026-06-02'): Trip => ({
  id, businessId, date, tenths, vehicle: 'car', purpose: 'Client visit', createdAt: 1, updatedAt: 1,
});
const JPG = '/9j/4AAQSkZJRgABAQAAAQ==';
const PNG = 'iVBORw0KGgoAAAANSUhEUg==';
const one: Data = { businesses: [B('b1', 'Plumbing')], entries: [], trips: [], settings: SETTINGS };
const input = (extra: Partial<Entry> = {}) => ({ businessId: 'b1', flow: 'out' as const, amount: 500, date: '2026-07-01', category: 'se.travel', title: 'Fuel', note: '', ...extra });

beforeEach(() => {
  mem.clear();
  mockSecrets.clear();
  mockShared.length = 0;
  Object.assign(mockAuth, { enrolled: 2, success: true });
  mockPro = false;
  store.replaceAllData(one);
});

describe('Pro gate: the photo buttons on the Add screen', () => {
  it('gate photo button: free, the Add screen offers Pro instead of the camera, and pressing it opens the Pro page', async () => {
    const { Alert } = require('react-native');
    const { router } = require('expo-router');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const push = jest.spyOn(router, 'push').mockImplementation(() => {});
    await render(<Add />);
    expect(screen.queryByText('Take a photo')).toBeNull();
    await act(async () => { fireEvent.press(screen.getByText('Add a receipt photo (Pro)')); });
    expect(alert).toHaveBeenCalledWith('Quarterbook Pro', NEEDS_PRO.receipt);
    expect(push).toHaveBeenCalledWith('/pro');
    alert.mockRestore(); push.mockRestore();
  });
  it('Pro: the Add screen offers the camera and the photo library', async () => {
    mockPro = true;
    await render(<Add />);
    expect(screen.getByText('Take a photo')).toBeTruthy();
    expect(screen.getByText('Choose a photo')).toBeTruthy();
  });
  it('a saved receipt opens full size with pinch zoom, even for a free user, and VoiceOver can reach Close (Codex fault 7)', async () => {
    mockParams = { id: 'e1' };
    store.replaceAllData({ ...one, entries: [E('e1', 'b1', { receipts: ['abc123def.jpg'] })] });
    mem.set('quarterbook.receipt.abc123def.jpg', `data:image/jpeg;base64,${JPG}`);
    await render(<Add />);
    expect(screen.queryByLabelText('Close the photo')).toBeNull();
    await act(async () => { fireEvent.press(screen.getByRole('imagebutton', { name: 'Receipt photo 1' })); });
    const zoom = screen.getByTestId('receipt-zoom');
    expect(zoom.props.maximumZoomScale).toBeGreaterThan(1);
    expect(screen.getByLabelText('Receipt photo 1, full size. Pinch to zoom.').props.source).toEqual({ uri: `data:image/jpeg;base64,${JPG}` });
    await act(async () => { fireEvent.press(screen.getByRole('button', { name: 'Close the photo' })); });
    expect(screen.queryByLabelText('Close the photo')).toBeNull();
    mockParams = {};
  });
  it('43p: an entry whose records arrive after the screen opened is filled in once they are there', async () => {
    mockParams = { id: 'e1' };
    await render(<Add />);
    expect(screen.getByText('Entry not found')).toBeTruthy();
    await act(async () => store.replaceAllData({ ...one, entries: [E('e1', 'b1', { amount: 4250, title: 'Boiler parts' })] }));
    expect(screen.queryByText('Entry not found')).toBeNull();
    expect(screen.getByDisplayValue('Boiler parts')).toBeTruthy();
    expect(screen.getByLabelText(/^Amount .*42[.]50/)).toBeTruthy();
    expect(screen.getByText('Save changes')).toBeTruthy();
    mockParams = {};
  });
  it('lock on: the full-size receipt hides for the app switcher and steps aside while locked (Codex r2)', async () => {
    const { AppState } = require('react-native');
    const { LockGate } = require('../../components/lock-gate');
    const handlers: ((s: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
    mockParams = { id: 'e1' };
    store.replaceAllData({ ...one, entries: [E('e1', 'b1', { receipts: ['abc123def.jpg'] })] });
    mem.set('quarterbook.receipt.abc123def.jpg', `data:image/jpeg;base64,${JPG}`);
    mockPro = true;
    await render(<LockGate><Add /></LockGate>);
    await act(async () => { expect(await lock.setLock(true)).toBe(true); });
    await act(async () => { fireEvent.press(screen.getByRole('imagebutton', { name: 'Receipt photo 1' })); });
    const big = 'Receipt photo 1, full size. Pinch to zoom.';
    expect(screen.getByLabelText(big)).toBeTruthy();
    await act(async () => { handlers.forEach(h => h('inactive')); });
    // In a test the Modal sits inside the gate's (hidden) view; on a phone it is its own window above it, so hidden
    // elements are counted here, as the switcher's picture would show them.
    const all = { includeHiddenElements: true };
    expect(screen.queryByLabelText(big, all)).toBeNull(); // the switcher's picture shows no receipt
    await act(async () => { handlers.forEach(h => h('background')); });
    expect(screen.queryByLabelText('Close the photo', all)).toBeNull(); // locked: the photo's window is gone, Unlock is reachable
    expect(screen.getAllByText('Quarterbook is locked').length).toBeGreaterThan(0);
    await act(async () => { expect(await lock.setLock(false)).toBe(true); });
    mockParams = {};
    spy.mockRestore();
  });
  it('lock on: the entry sheet (its own window on iOS) draws the cover itself, and Unlock works from inside it (Codex r3)', async () => {
    const { AppState } = require('react-native');
    const { LockGate } = require('../../components/lock-gate');
    const handlers: ((s: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
    mockPro = true;
    await render(<LockGate><Add /></LockGate>);
    await act(async () => { expect(await lock.setLock(true)).toBe(true); });
    const all = { includeHiddenElements: true };
    expect(screen.queryAllByTestId('lock-cover', all)).toHaveLength(0);
    await act(async () => { handlers.forEach(h => h('inactive')); });
    // One cover from the gate, one drawn by the sheet: on a phone the sheet sits above the gate's cover, so only its own hides it.
    expect(screen.getAllByTestId('lock-cover', all)).toHaveLength(2);
    await act(async () => { handlers.forEach(h => h('background')); });
    const unlock = screen.getAllByRole('button', { name: 'Unlock', ...all });
    expect(unlock).toHaveLength(2);
    mockAuth.success = false; // back in the app, the automatic Face ID ask is cancelled: still locked
    await act(async () => { handlers.forEach(h => h('active')); });
    expect(screen.getAllByTestId('lock-cover', all)).toHaveLength(2);
    mockAuth.success = true;
    await act(async () => { fireEvent.press(screen.getAllByRole('button', { name: 'Unlock', ...all })[1]); });
    expect(screen.queryAllByTestId('lock-cover', all)).toHaveLength(0);
    await act(async () => { expect(await lock.setLock(false)).toBe(true); });
    spy.mockRestore();
  });
});

describe('Pro gate: income sources', () => {
  it('free: the first income source can be added', () => {
    store.replaceAllData({ ...one, businesses: [] });
    expect(store.saveBusiness({ name: 'Plumbing', kind: 'self' }).name).toBe('Plumbing');
  });
  it('gate source: free, a second income source is refused with the Pro words, and nothing is saved', () => {
    expect(() => store.saveBusiness({ name: 'Flat 2', kind: 'property' })).toThrow(NEEDS_PRO.source);
    expect(store.getData().businesses).toHaveLength(1);
  });
  it('free: renaming or retiring a source already there is never gated', () => {
    const b = store.getData().businesses[0];
    expect(store.saveBusiness({ ...b, name: 'Plumbing Ltd' }).name).toBe('Plumbing Ltd');
  });
  it('Pro: a second and third source can be added', () => {
    mockPro = true;
    store.saveBusiness({ name: 'Flat 2', kind: 'property' });
    store.saveBusiness({ name: 'Etsy', kind: 'self' });
    expect(store.getData().businesses).toHaveLength(3);
  });
});

describe('Pro gate: receipt photos', () => {
  it('gate receipt: free, a new photo on an entry is refused and nothing is saved', () => {
    expect(() => store.saveEntry(input({ receipts: ['abc123def.jpg'] }))).toThrow(NEEDS_PRO.receipt);
    expect(store.getData().entries).toHaveLength(0);
  });
  it('free: an entry with no photos saves, and an empty photo list is not stored', () => {
    const e = store.saveEntry(input({ receipts: [] }));
    expect(e.receipts).toBeUndefined();
  });
  it('free: photos already on an entry stay when it is edited, and can be removed', () => {
    store.replaceAllData({ ...one, entries: [E('e1', 'b1', { receipts: ['abc123def.jpg', 'xyz789abc.png'] })] });
    expect(store.saveEntry(input({ receipts: ['abc123def.jpg', 'xyz789abc.png'], title: 'Changed' }), 'e1').receipts).toEqual(['abc123def.jpg', 'xyz789abc.png']);
    expect(store.saveEntry(input({ receipts: ['xyz789abc.png'] }), 'e1').receipts).toEqual(['xyz789abc.png']);
    expect(() => store.saveEntry(input({ receipts: ['xyz789abc.png', 'new000photo.jpg'] }), 'e1')).toThrow(NEEDS_PRO.receipt);
  });
  it('Pro: photos can be added', () => {
    mockPro = true;
    expect(store.saveEntry(input({ receipts: ['abc123def.jpg'] })).receipts).toEqual(['abc123def.jpg']);
  });
});

describe('Pro gate: mileage log', () => {
  const trip = { businessId: 'b1', date: '2026-07-01', tenths: 125, vehicle: 'car' as const, purpose: '  Supplier  ' };
  it('gate trip: free, a new trip is refused and nothing is saved', () => {
    expect(() => store.saveTrip(trip)).toThrow(NEEDS_PRO.trip);
    expect(store.getData().trips).toHaveLength(0);
  });
  it('free: a trip already in the book can be changed and deleted', () => {
    store.replaceAllData({ ...one, trips: [T('t1', 'b1', 100)] });
    expect(store.saveTrip(trip, 't1').tenths).toBe(125);
    store.removeTrip('t1');
    expect(store.getData().trips).toEqual([]);
  });
  it('Pro: a trip is logged with its purpose trimmed, and a bad trip is refused in plain words', () => {
    mockPro = true;
    expect(store.saveTrip(trip).purpose).toBe('Supplier');
    expect(() => store.saveTrip({ ...trip, tenths: 0 })).toThrow(store.BAD_TRIP);
    expect(() => store.saveTrip({ ...trip, businessId: 'nope' })).toThrow(store.BAD_TRIP);
    expect(store.getData().trips).toHaveLength(1);
  });
  it('a logged trip is counted as a travel cost in the quarter pack', () => {
    store.replaceAllData({ ...one, trips: [T('t1', 'b1', 100)] }); // 10 miles at 55p = £5.50
    expect(quarterPack(store.getData(), [store.getData().businesses[0]], 2026)).toMatch(/Car, van and travel",20,[^,]*,[^,]*,5[.]50,/);
  });
});

describe('Pro gate: year-end PDF', () => {
  it('gate pdf: free, the year-end PDF is refused and nothing is shared', async () => {
    await expect(files.shareYearEnd(one.businesses, 2026, '2026-11-07')).rejects.toThrow(NEEDS_PRO.pdf);
    expect(mockShared).toEqual([]);
  });
  it('Pro: the year-end PDF is built for that business and shared', async () => {
    mockPro = true;
    await files.shareYearEnd(one.businesses, 2026, '2026-11-07');
    expect(mockShared[0]).toBe('Plumbing-year-end-2026-27');
    expect(mockShared[1]).toContain('Plumbing');
  });
});

describe('Pro gate: app lock', () => {
  it('gate lock: free, the lock cannot be turned on and stays off', async () => {
    await expect(lock.setLock(true)).rejects.toThrow(NEEDS_PRO.lock);
    expect(await lock.lockIsOn()).toBe(false);
  });
  it('free: turning the lock off is always allowed (a lapsed Pro is never locked in)', async () => {
    mockSecrets.set('applock', '1');
    expect(await lock.setLock(false)).toBe(true);
    expect(await lock.lockIsOn()).toBe(false);
  });
  it('Pro: the lock turns on only after Face ID works, and not on a phone with no passcode', async () => {
    mockPro = true;
    mockAuth.success = false;
    expect(await lock.setLock(true)).toBe(false);
    expect(await lock.lockIsOn()).toBe(false);
    mockAuth.success = true;
    expect(await lock.setLock(true)).toBe(true);
    expect(await lock.lockIsOn()).toBe(true);
    mockAuth.enrolled = 0;
    await expect(lock.setLock(true)).rejects.toThrow(lock.NO_PASSCODE);
  });
  it('Pro: a lock just turned on covers the app switcher at once, before any trip to the background (Codex fault 2)', async () => {
    const { AppState, Text } = require('react-native');
    const { LockGate } = require('../../components/lock-gate');
    const handlers: ((s: string) => void)[] = [];
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
    mockPro = true;
    await render(<LockGate><Text>The figures</Text></LockGate>);
    expect(screen.getByText('The figures')).toBeTruthy(); // lock off: nothing covered
    await act(async () => { expect(await lock.setLock(true)).toBe(true); });
    await act(async () => { handlers.forEach(h => h('inactive')); });
    expect(screen.queryByText('The figures')).toBeNull(); // covered for the switcher's picture
    await act(async () => { handlers.forEach(h => h('active')); });
    await act(async () => { expect(await lock.setLock(false)).toBe(true); });
    await act(async () => { handlers.forEach(h => h('inactive')); });
    expect(screen.getByText('The figures')).toBeTruthy(); // turned off: the switcher is not covered any more
    spy.mockRestore();
  });
});

describe('free forever: backups never need Pro', () => {
  it('a free user can save a backup that holds the photos, and the backup reads back', async () => {
    mockPro = true;
    store.saveEntry(input({ receipts: [] }));
    mockPro = false;
    const { text, missing } = await files.backupText();
    expect(missing).toBe(0);
    expect(backup.readBackup(text, '2026-11-07').data.entries).toHaveLength(1);
  });
  it('a backup counts the photos it could not include (missing on the phone, or not a JPEG/PNG), never quietly drops them', async () => {
    store.replaceAllData({ ...one, entries: [E('e1', 'b1', { receipts: ['abc123def.jpg', 'gone00000.jpg', 'heic00000.jpg'] })] });
    mem.set('quarterbook.receipt.abc123def.jpg', `data:image/jpeg;base64,${JPG}`);
    mem.set('quarterbook.receipt.heic00000.jpg', 'data:image/jpeg;base64,AAAAGGZ0eXBoZWljAAAAAG1pZjE=');
    const { text, missing } = await files.backupText();
    expect(missing).toBe(2);
    const r = backup.readBackup(text, '2026-11-07');
    expect(r.photos).toEqual({ 'abc123def.jpg': JPG });
    expect(r.data.entries[0].receipts).toEqual(['abc123def.jpg']); // the file itself is whole: it never names a photo it doesn't hold
  });
});

describe('persona: a free user restores a backup made with Pro on another phone', () => {
  const proBook: Data = {
    businesses: [B('b1', 'Plumbing'), B('b2', 'Flat 2', 'property')],
    entries: [E('e1', 'b1', { receipts: ['abc123def.jpg', 'xyz789abc.png'] }), E('e2', 'b2', { flow: 'in', category: 'pr.rent', amount: 90000 })],
    trips: [T('t1', 'b1', 100), T('t2', 'b2', 50)],
    settings: SETTINGS,
  };
  const text = backup.toBackup(proBook, { 'abc123def.jpg': JPG, 'xyz789abc.png': PNG });

  async function restoreIt() {
    await act(async () => { await files.applyRestore(backup.readBackup(text, '2026-11-07')); });
  }

  it('everything comes back readable: both sources, both trips, both photos', async () => {
    await restoreIt();
    const d = store.getData();
    expect(d.businesses.map(b => b.name).sort()).toEqual(['Flat 2', 'Plumbing']);
    expect(d.trips).toHaveLength(2);
    expect(d.entries.find(e => e.id === 'e1')!.receipts).toEqual(['abc123def.jpg', 'xyz789abc.png']);
    expect(mem.get('quarterbook.receipt.abc123def.jpg')).toContain(JPG);
    expect(mem.get('quarterbook.receipt.xyz789abc.png')).toContain(PNG);
  });

  it('43m: a different photo already kept under the same name stays put; the restored entry points at its own copy', async () => {
    mem.set('quarterbook.receipt.abc123def.jpg', 'data:image/jpeg;base64,/9j/OTHERPHOTO=');
    await restoreIt();
    const [first, second] = store.getData().entries.find(e => e.id === 'e1')!.receipts!;
    expect(first).not.toBe('abc123def.jpg');
    expect(mem.get(`quarterbook.receipt.${first}`)).toBe(`data:image/jpeg;base64,${JPG}`);
    expect(second).toBe('xyz789abc.png');
  });

  it('the restored photos survive the tidy-up, and the mileage still counts in both quarter packs', async () => {
    await restoreIt();
    const { tidyNow } = require('../tidy') as typeof import('../tidy');
    expect(tidyNow()).toBe(0);
    expect(mem.has('quarterbook.receipt.abc123def.jpg')).toBe(true);
    const d = store.getData();
    expect(quarterPack(d, [d.businesses.find(b => b.id === 'b1')!], 2026)).toMatch(/Car, van and travel",20,[^,]*,[^,]*,17[.]50,/); // the £12 entry plus 10 miles at 55p
  });

  it('only adding new things is gated: a third source, a new trip, a new photo', async () => {
    await restoreIt();
    expect(() => store.saveBusiness({ name: 'Etsy', kind: 'self' })).toThrow(NEEDS_PRO.source);
    expect(() => store.saveTrip({ businessId: 'b1', date: '2026-07-01', tenths: 10, vehicle: 'car', purpose: '' })).toThrow(NEEDS_PRO.trip);
    expect(() => store.saveEntry({ ...input({ receipts: ['abc123def.jpg', 'xyz789abc.png', 'new000photo.jpg'] }) }, 'e1')).toThrow(NEEDS_PRO.receipt);
    // ...while what came back can still be changed
    expect(store.saveTrip({ businessId: 'b2', date: '2026-07-01', tenths: 70, vehicle: 'car', purpose: '' }, 't2').tenths).toBe(70);
    expect(store.saveBusiness({ ...store.getData().businesses.find(b => b.id === 'b2')!, name: 'Flat 2A' }).name).toBe('Flat 2A');
  });

  it('the Income sources screen shows both sources and offers Pro instead of the add form', async () => {
    await restoreIt();
    await render(<Businesses />);
    expect(screen.getByText('Plumbing')).toBeTruthy();
    expect(screen.getByText('Flat 2')).toBeTruthy();
    expect(screen.getByText(NEEDS_PRO.source)).toBeTruthy();
    expect(screen.queryByLabelText('Name of the new income source')).toBeNull();
  });

  it('the Mileage screen lists both restored trips and offers Pro instead of the log form', async () => {
    await restoreIt();
    await render(<Mileage />);
    expect(screen.getByText(NEEDS_PRO.trip)).toBeTruthy();
    expect(screen.getByText('2 Jun 2026 · 10 miles · £5.50')).toBeTruthy();
    expect(screen.getByText('2 Jun 2026 · 5 miles · £2.75')).toBeTruthy();
    expect(screen.getByText('15 miles · £8.25 claimed')).toBeTruthy();
    expect(screen.queryByLabelText('Business miles')).toBeNull();
  });
});
