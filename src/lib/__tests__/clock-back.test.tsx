// Blind-spot pass B8: the phone's clock moved back while a message is on screen. The bar is timed by the wall clock, so a
// message stamped "in the future" must still go away instead of staying up (and offering Undo) for ever.
/* eslint-disable @typescript-eslint/no-require-imports -- the store is loaded after the fake storage and clock are in place */
import { act, render, screen } from '@testing-library/react-native';

jest.mock('../db', () => jest.requireActual('../db.ts'));

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
};

const T = new Date('2026-11-07T12:00:00Z').getTime();
beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(T); });
afterEach(() => jest.useRealTimers());

const store = require('../store') as typeof import('../store');
const { Notices } = require('../../components/notices') as typeof import('../../components/notices');

test('"Entry deleted. Undo" goes away after the clock is moved back an hour', async () => {
  const b = store.saveBusiness({ name: 'Plumbing', kind: 'self' });
  const e = store.saveEntry({ businessId: b.id, flow: 'in', amount: 1000, date: '2026-11-07', category: 'se.turnover', title: 'Job', note: '' });
  store.removeEntry(e.id);
  await render(<Notices />);
  expect(screen.getByText('Entry deleted.')).toBeTruthy();
  await act(async () => { jest.setSystemTime(T - 3_600_000); jest.advanceTimersByTime(1000); });
  expect(screen.queryByText('Entry deleted.')).toBeNull();
});

test('a flash ("Saved") goes away after the clock is moved back a day', async () => {
  store.setFlash('Saved');
  await render(<Notices />);
  expect(screen.getByText('Saved')).toBeTruthy();
  await act(async () => { jest.setSystemTime(T - 86_400_000); jest.advanceTimersByTime(1000); });
  expect(screen.queryByText('Saved')).toBeNull();
});

test('the normal case still works: the bar stays for its seconds, then goes', async () => {
  store.setFlash('Saved again');
  await render(<Notices />);
  await act(async () => { jest.advanceTimersByTime(3000); });
  expect(screen.getByText('Saved again')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(3000); });
  expect(screen.queryByText('Saved again')).toBeNull();
});
