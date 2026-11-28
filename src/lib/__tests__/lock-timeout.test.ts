/// <reference types="jest" />
/* eslint-disable @typescript-eslint/no-require-imports -- the lock is loaded after its fakes */
// Rule 43fa: a keychain read that never answers at start-up must not leave a blank screen. Past the limit it counts as
// unreadable, which (by the lock's own rule) means "on": the Unlock screen shows, never the book unasked.
jest.mock('../secret', () => ({ readSecret: () => new Promise(() => {}), writeSecret: async () => true }));
jest.mock('../pro', () => ({ isPro: () => true, NEEDS_PRO: { lock: 'Pro' } }));
jest.mock('expo-local-authentication', () => ({ SecurityLevel: { NONE: 0 } }));

it('a keychain that never answers shows the Unlock screen within the limit', async () => {
  jest.useFakeTimers();
  const lock = require('../lock.native') as typeof import('../lock.native');
  const p = lock.lockIsOn();
  await jest.advanceTimersByTimeAsync(lock.LOCK_READ_MS + 100);
  await expect(p).resolves.toBe(true);
  jest.useRealTimers();
});
