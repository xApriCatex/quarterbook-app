/* eslint-disable @typescript-eslint/no-require-imports -- the gate is loaded after its fakes */
// Codex build-2 read, finding 1: with the lock on, a slow keychain read at the trip to the background must not leave a
// gap where the app comes back and the cover lifts before the gate has locked.
import { act, render, screen } from '@testing-library/react-native';

let mockPending: ((v: boolean) => void)[] = [];
let mockFirst = true;
jest.mock('@/lib/lock', () => ({
  lockIsOn: () => {
    if (mockFirst) { mockFirst = false; return Promise.resolve(true); }
    return new Promise<boolean>(r => mockPending.push(r)); // a slow keychain: answers only when the test says
  },
  onLockChange: () => () => {},
  unlock: jest.fn(async () => mockUnlock),
}));
let mockUnlock = true;
jest.mock('@/theme', () => ({ useC: () => ({ bg: '#fff' }) }));

it('a slow lock read on the way to the background still covers the figures when the app comes back', async () => {
  const { AppState, Text } = require('react-native');
  const { LockGate } = require('../../components/lock-gate');
  const handlers: ((s: string) => void)[] = [];
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, h: (s: string) => void) => { handlers.push(h); return { remove() {} }; }) as never);
  await render(<LockGate><Text>The figures</Text></LockGate>);
  expect(screen.getByText('The figures')).toBeTruthy(); // unlocked at launch
  mockUnlock = false; // the automatic Face ID ask on return is cancelled
  await act(async () => { handlers.forEach(h => h('inactive')); });
  await act(async () => { handlers.forEach(h => h('background')); });
  await act(async () => { handlers.forEach(h => h('active')); }); // back before the keychain answered
  expect(screen.queryByText('The figures')).toBeNull();
  await act(async () => { mockPending.forEach(r => r(true)); mockPending = []; });
  expect(screen.queryByText('The figures')).toBeNull();
  expect(screen.getAllByText('Quarterbook is locked').length).toBeGreaterThan(0);
  spy.mockRestore();
});
