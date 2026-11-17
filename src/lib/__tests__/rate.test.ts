// The rating prompt after a quarter pack is shared: counted every time, asked at the 1st and 3rd only, and nothing
// asked when the count could not be saved.
import { AppState } from 'react-native';

import { checkSettings } from '../model';
import { afterPackShared } from '../rate';

// In tests react-native's AppState.currentState is a mock function; on a phone it is a word. Stood in by `foreground`.
let foreground = 'active';
Object.defineProperty(AppState, 'currentState', { get: () => foreground, configurable: true });
const mockAsked: number[] = [];
jest.mock('expo-store-review', () => ({
  isAvailableAsync: async () => true,
  requestReview: async () => { mockAsked.push(1); },
}));

// The 1.2 s pause is stepped through on a fake clock, never waited for: a real wait timed out on a busy PC.
beforeEach(() => { mockAsked.length = 0; jest.useFakeTimers(); });
afterEach(() => jest.useRealTimers());

test('asked after the 1st and 3rd pack only', async () => {
  let saved = 0;
  const asks: number[] = [];
  for (let i = 0; i < 5; i++) {
    const before = mockAsked.length;
    const done = afterPackShared(saved, n => { saved = n; return true; });
    await jest.advanceTimersByTimeAsync(1200);
    await done;
    if (mockAsked.length > before) asks.push(saved);
  }
  expect(saved).toBe(5);
  expect(asks).toEqual([1, 3]);
});

test('43l: nothing asked when the person left the app during the pause', async () => {
  foreground = 'background';
  const done = afterPackShared(0, () => true);
  await jest.advanceTimersByTimeAsync(1200);
  await done;
  foreground = 'active';
  expect(mockAsked).toEqual([]);
});

test('nothing asked when the count was not saved', async () => {
  await afterPackShared(0, () => false);
  expect(mockAsked).toEqual([]);
});

test('a damaged count is read as 0, and a stored one survives the settings check', () => {
  expect(checkSettings({ packsShared: 'x' }).settings.packsShared).toBe(0);
  expect(checkSettings({ packsShared: 2 }).settings.packsShared).toBe(2);
  expect(checkSettings({}).fixed).toBe(0);
});
