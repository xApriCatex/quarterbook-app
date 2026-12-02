// Screens after the data under them is replaced (rule 41j), and notices spoken to VoiceOver (rule 41l).
/* eslint-disable @typescript-eslint/no-require-imports -- the screens are loaded after the fake storage is in place */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import type { Business, Data, Entry } from '../model';

jest.mock('../db', () => jest.requireActual('../db.ts')); // the browser preview's storage, on a plain object below
jest.mock('../clock', () => ({ useToday: () => '2026-11-07', currentDay: () => '2026-11-07', watchDay: () => () => {} }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
};

const store = require('../store') as typeof import('../store');
const Export = require('../../app/(tabs)/export').default as () => React.JSX.Element;
const Entries = require('../../app/(tabs)/entries').default as () => React.JSX.Element;
const { Notices } = require('../../components/notices') as typeof import('../../components/notices');

const B = (id: string, name: string): Business => ({ id, name, kind: 'self', archived: false, sort: Number(id.slice(1)), createdAt: 1 });
let seq = 0;
const E = (businessId: string, date: string, title: string): Entry => ({
  id: `e${++seq}`, businessId, flow: 'in', amount: 10000, date, category: 'se.turnover', title, note: '', createdAt: seq, updatedAt: seq,
});
const book = (businesses: Business[], entries: Entry[]): Data => ({
  businesses, entries, trips: [], settings: { onboarded: true, setAsidePct: 25, haptics: false, lastBusinessId: null, packsShared: 0 },
});

afterEach(() => jest.restoreAllMocks());

describe('rule 41j: a remembered choice is re-checked when a restore replaces the data', () => {
  it('Export: a chosen tax year that the restored book no longer has falls back to the current one', async () => {
    await act(async () => store.replaceAllData(book([B('b1', 'Plumbing')], [E('b1', '2025-06-01', 'Old job'), E('b1', '2026-10-01', 'New job')])));
    await render(<Export />);
    await fireEvent.press(screen.getByRole('radio', { name: '2025-26' }));
    expect(screen.getByText(/1 entry in 2025-26/)).toBeTruthy();
    // a restore with only this year: the year chips go away, so the screen must not stay on 2025-26
    await act(async () => store.replaceAllData(book([B('b1', 'Plumbing')], [E('b1', '2026-10-01', 'New job')])));
    expect(screen.queryByRole('radio', { name: '2025-26' })).toBeNull();
    expect(screen.getByText('Tax year 2026-27')).toBeTruthy();
    expect(screen.getByText(/1 entry in 2026-27/)).toBeTruthy();
  });

  it('Entries: a source filter whose source is gone after a restore shows every entry, not "No entries yet"', async () => {
    await act(async () => store.replaceAllData(book([B('b1', 'Plumbing'), B('b2', 'Uber')], [E('b1', '2026-10-01', 'Boiler'), E('b2', '2026-10-02', 'Week 40')])));
    await render(<Entries />);
    await fireEvent.press(screen.getByRole('radio', { name: 'Uber' }));
    expect(screen.queryByText('Boiler')).toBeNull();
    await act(async () => store.replaceAllData(book([B('b1', 'Plumbing')], [E('b1', '2026-10-01', 'Boiler')])));
    expect(screen.getByText('Boiler')).toBeTruthy();
    expect(screen.queryByText(/No entries yet/)).toBeNull();
  });
});

describe('rule 41l: notices are spoken on iOS, where accessibilityLiveRegion does nothing', () => {
  it('a save confirmation and the Undo notice are each announced once', async () => {
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await act(async () => store.replaceAllData(book([B('b1', 'Plumbing')], [E('b1', '2026-10-01', 'Boiler')])));
    await render(<Notices />);
    await act(async () => store.setFlash('Saved +£100.00 · Turnover'));
    expect(say).toHaveBeenLastCalledWith('Saved +£100.00 · Turnover');
    await act(async () => store.removeEntry(store.getData().entries[0].id));
    expect(say).toHaveBeenLastCalledWith(expect.stringMatching(/^Entry deleted\. Undo/));
    expect(say).toHaveBeenCalledTimes(2);
  });
});

describe('43bm: a blocked save is visible on screen', () => {
  const Quarter = require('../../app/(tabs)/index').default;
  const Settings = require('../../app/settings').default;
  const Welcome = require('../../app/welcome').default;
  const Mileage = require('../../app/mileage').default;
  const Businesses = require('../../app/businesses').default;
  const routes = [['Quarter', Quarter], ['Entries', Entries], ['Export', Export], ['Settings', Settings], ['Welcome', Welcome], ['Mileage', Mileage], ['Income sources', Businesses]] as const;

  it('43dz: the shared warning stays up for a failed cleanup and Try again actually runs it', async () => {
    const job = jest.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    store.runCleanup('test wipe', job);
    await render(<Settings />);
    expect(screen.getByText(/remove some old copies/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(job).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/remove some old copies/)).toBeNull();
  });

  it.each(routes)('%s shows one warning and Try again after a refused save', async (_name, Route) => {
    await act(async () => store.replaceAllData(book([B('b1', 'Plumbing')], [])));
    const fail = jest.spyOn(globalThis.localStorage, 'setItem').mockImplementation(() => { throw new Error('disk full'); });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => store.setSetting('haptics', true)).toThrow();
    fail.mockRestore();
    warn.mockRestore();
    await render(<Route />);
    expect(screen.getAllByText(/Couldn't save/)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.queryByText(/Couldn't save/)).toBeNull();
  });

  it.each(routes)('%s shows and clears a damaged-book read lock on Try again', async (_name, Route) => {
    const saved = book([B('b1', 'Plumbing')], []);
    await act(async () => {
      store.replaceAllData(saved);
      mem.set('quarterbook.v1', JSON.stringify({ ...saved, entries: [false] }));
      const db = require('../db') as typeof import('../db');
      db.loadAll();
      store.retryRead();
    });
    await render(<Route />);
    expect(screen.getAllByText(/Saving is paused/)).toHaveLength(1);
    mem.set('quarterbook.v1', JSON.stringify(saved));
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.queryByText(/Saving is paused/)).toBeNull();
  });
});
