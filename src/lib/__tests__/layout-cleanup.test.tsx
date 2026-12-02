// Rule 43dz: the export-file clean-up an earlier Delete everything still owed is finished at launch, and when that launch
// attempt fails it stays owed: the shared warning shows and Try again runs it again (never a one-off call that is forgotten).
/* eslint-disable @typescript-eslint/no-require-imports -- the layout is loaded after the fakes are in place */
import { act, render } from '@testing-library/react-native';

jest.mock('../db', () => jest.requireActual('../db.ts'));
jest.mock('expo-router', () => {
  const Stack = Object.assign(({ children }: { children?: unknown }) => children ?? null, { Screen: () => null });
  return { Stack, ThemeProvider: ({ children }: { children?: unknown }) => children, DarkTheme: { colors: {} }, DefaultTheme: { colors: {} } };
}, 30000);
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('../../components/lock-gate', () => ({ LockGate: ({ children }: { children?: unknown }) => children }));
jest.mock('../pro', () => ({ startPro: async () => {} }));
jest.mock('../tidy', () => ({ startTidy: () => {}, tidyNow: () => 0 }));
const mockFinish = jest.fn(() => false);
jest.mock('../share', () => ({ finishCleanup: () => mockFinish() }));

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
};

test('43dz: a launch clean-up that fails is retried by Try again', async () => {
  const store = require('../store') as typeof import('../store');
  const RootLayout = require('../../app/_layout').default as () => React.JSX.Element;
  await render(<RootLayout />);
  expect(mockFinish).toHaveBeenCalledTimes(1);
  mockFinish.mockReturnValue(true);
  let cleared = false;
  await act(async () => { cleared = store.retryRead(); });
  expect(mockFinish).toHaveBeenCalledTimes(2);
  expect(cleared).toBe(true);
}, 30000);
