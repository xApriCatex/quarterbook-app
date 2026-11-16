// The rating prompt after a quarter pack is shared: counted every time, asked at the 1st and 3rd only, and nothing
// asked when the count could not be saved.
import { checkSettings } from '../model';
import { afterPackShared } from '../rate';

const mockAsked: number[] = [];
jest.mock('expo-store-review', () => ({
  isAvailableAsync: async () => true,
  requestReview: async () => { mockAsked.push(1); },
}));

beforeEach(() => { mockAsked.length = 0; jest.useFakeTimers({ advanceTimers: true }); });
afterEach(() => jest.useRealTimers());

test('asked after the 1st and 3rd pack only', async () => {
  let saved = 0;
  const asks: number[] = [];
  for (let i = 0; i < 5; i++) {
    const before = mockAsked.length;
    await afterPackShared(saved, n => { saved = n; return true; });
    if (mockAsked.length > before) asks.push(saved);
  }
  expect(saved).toBe(5);
  expect(asks).toEqual([1, 3]);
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
