// QA H3/M8 (sweep 2026-11-24): a keychain that refuses a write is never treated as saved. The value goes to a spare file
// that is read first, until a later keychain write succeeds and removes it.
/* eslint-disable @typescript-eslint/no-require-imports -- the phone's keychain code is loaded after its fakes */
type Secret = typeof import('../secret.native');

const mockChain = new Map<string, string>();
const mockFiles = new Map<string, string>();
const mockState = { writes: 'ok' as 'ok' | 'refused', fileFails: false };
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => mockChain.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { if (mockState.writes === 'refused') throw new Error('keychain busy'); mockChain.set(k, v); },
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(dir: { uri: string }, name: string) { this.uri = `${dir.uri}/${name}`; }
    get exists() { return mockFiles.has(this.uri); }
    create() { if (mockState.fileFails) throw new Error('disk full'); mockFiles.set(this.uri, ''); }
    writeSync(t: string) { if (mockState.fileFails) throw new Error('disk full'); mockFiles.set(this.uri, t); }
    // Like the real one, write() finishes later: code that reads straight back after it sees the old text.
    async write(t: string) { await Promise.resolve(); this.writeSync(t); }
    textSync() { return mockFiles.get(this.uri) ?? ''; }
    delete() { mockFiles.delete(this.uri); }
  }
  return { File, Paths: { document: { uri: 'document' } } };
});

let secret!: Secret;
beforeEach(() => {
  mockChain.clear();
  mockFiles.clear();
  Object.assign(mockState, { writes: 'ok', fileFails: false });
  jest.useFakeTimers();
  jest.isolateModules(() => { secret = require('../secret.native'); });
});
afterEach(() => jest.useRealTimers());

const settle = async <T>(p: Promise<T>) => { await jest.runAllTimersAsync(); return p; };

describe('the keychain on the phone', () => {
  it('a value the keychain refuses is kept in the spare file and read back after a restart', async () => {
    mockState.writes = 'refused';
    expect(await settle(secret.writeSecret('pro', '1'))).toBe(true);
    expect(mockChain.has('pro')).toBe(false);
    jest.isolateModules(() => { secret = require('../secret.native'); }); // a new launch
    expect(await settle(secret.readSecret('pro'))).toBe('1');
  });
  it('once the keychain takes a later write, the spare copy goes and the keychain answers again', async () => {
    mockState.writes = 'refused';
    await settle(secret.writeSecret('applock', '1'));
    mockState.writes = 'ok';
    expect(await settle(secret.writeSecret('applock', '0'))).toBe(true);
    expect(mockFiles.size).toBe(0);
    expect(await settle(secret.readSecret('applock'))).toBe('0');
  });
  it('only when the keychain and the spare file both refuse is the write reported as failed', async () => {
    mockState.writes = 'refused';
    mockState.fileFails = true;
    expect(await settle(secret.writeSecret('pro', '1'))).toBe(false);
  });
});
