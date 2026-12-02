/* eslint-disable @typescript-eslint/no-require-imports -- the phone's share file is loaded fresh (a new launch), after its fakes */
// Rule 42i on the phone: Delete everything also removes the app's own copies of exports, backups and picked backup files
// (the cache folder, where the share sheet and the file picker leave them), as the privacy page says, and a file the
// system still holds open does not stop the rest from going.
// Rule 42w: what could not be removed is tried again on the next share and after a restart, and a newer file saved under
// the same name is never removed by that retry.
type Share = typeof import('../share.native');

const mockDisk = new Set<string>();
const mockLocked = new Set<string>(); // files the system still has open: deleting them fails
const mockFlaky = new Map<string, number>(); // files whose next N deletes fail (a lock that comes and goes)
const mockDirs = new Set<string>(); // folders in the cache (the file picker's copies)
let mockListFails = false;
let mockNoteFails = false;
const mockNoteAtDelete: boolean[] = []; // for each cache file deleted: was the clean-up already noted on disk?
const mockShareAsync = jest.fn(async (_uri: string): Promise<string> => 'sharedAction');
const mockText = new Map<string, string>(); // what each cache file holds
const mockSent: string[] = []; // what each share sheet was handed, read when the sheet opened

jest.mock('react-native', () => ({
  Share: { sharedAction: 'sharedAction', dismissedAction: 'dismissedAction', share: async (c: { url: string }) => {
    mockSent.push(mockText.get(c.url) ?? '(no file)');
    return { action: await mockShareAsync(c.url) };
  } },
}));
const mockPicked = { uri: null as string | null }; // the file the picker hands back (null: the person cancelled)
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () => (mockPicked.uri ? { canceled: false, assets: [{ uri: mockPicked.uri }] } : { canceled: true, assets: null }),
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(a: string | { uri: string }, name?: string) { this.uri = name ? `${typeof a === 'string' ? a : a.uri}/${name}` : String(a); }
    get exists() { return mockDisk.has(this.uri); }
    delete() {
      if (mockLocked.has(this.uri)) throw new Error('in use');
      const n = mockFlaky.get(this.uri) ?? 0;
      if (n > 0) { mockFlaky.set(this.uri, n - 1); throw new Error('busy'); }
      if (this.uri.startsWith('cache/')) mockNoteAtDelete.push(mockDisk.has('document/cleanup-owed'));
      mockDisk.delete(this.uri);
      mockText.delete(this.uri);
    }
    create() { if (mockNoteFails && this.uri === 'document/cleanup-owed') throw new Error('disk full'); mockDisk.add(this.uri); }
    write(t: string) { mockText.set(this.uri, t); }
    textSync() {
      if (!mockText.has(this.uri)) throw new Error(`ENOENT: no such file or directory, open '${this.uri}'`);
      return mockText.get(this.uri)!;
    }
  }
  class Directory {
    uri: string;
    constructor(uri: string) { this.uri = uri; }
    get exists() { return mockDirs.has(this.uri); }
    delete() { if (mockLocked.has(this.uri)) throw new Error('in use'); mockDirs.delete(this.uri); }
  }
  const cache = { uri: 'cache', list: () => {
    if (mockListFails) throw new Error('busy');
    return [...[...mockDisk].filter(u => u.startsWith('cache/')).map(u => new File(u)), ...[...mockDirs].map(u => new Directory(u))];
  } };
  return { File, Paths: { cache, document: { uri: 'document' } } };
});

let share!: Share;
const relaunch = () => jest.isolateModules(() => { share = require('../share.native'); });
const cached = () => [...mockDisk].filter(u => u.startsWith('cache/')).sort();

beforeEach(() => {
  mockDisk.clear();
  mockLocked.clear();
  mockFlaky.clear();
  mockDirs.clear();
  mockNoteAtDelete.length = 0;
  mockListFails = false;
  mockNoteFails = false;
  mockShareAsync.mockClear();
  mockText.clear();
  mockSent.length = 0;
  relaunch();
});

it('removes every export, backup copy and picked-file folder in the cache', () => {
  mockDisk.add('cache/Quarterbook quarter pack 2026-27 Q2.csv');
  mockDisk.add('cache/Quarterbook backup 2026-11-16.json');
  mockDirs.add('cache/DocumentPicker');
  share.clearFiles();
  expect(cached()).toEqual([]);
  expect([...mockDirs]).toEqual([]);
});

it('a file still open elsewhere does not stop the others being removed', () => {
  for (const n of ['a.csv', 'held.json', 'b.json']) mockDisk.add(`cache/${n}`);
  mockLocked.add('cache/held.json');
  expect(() => share.clearFiles()).not.toThrow();
  expect(cached()).toEqual(['cache/held.json']);
});

it('a cache folder that cannot be listed does not fail Delete everything', () => {
  mockListFails = true;
  expect(() => share.clearFiles()).not.toThrow();
});

describe('42w: a clean-up that could not finish', () => {
  it('43dz: a refused cleanup note still reports a failed wipe and lets Try again remove the leftover', () => {
    mockDisk.add('cache/old pack.csv');
    mockLocked.add('cache/old pack.csv');
    mockNoteFails = true;
    expect(share.clearFiles()).toBe(false);
    expect(mockDisk.has('document/cleanup-owed')).toBe(false);
    expect(share.finishCleanup()).toBe(false);
    mockLocked.clear();
    expect(share.finishCleanup()).toBe(true);
    expect(cached()).toEqual([]);
  });
  it('a file the system still had open during Delete everything is removed on the next share', async () => {
    mockDisk.add('cache/old pack.csv');
    mockLocked.add('cache/old pack.csv');
    share.clearFiles();
    mockLocked.clear();
    await share.shareText('a,b', 'new pack.csv', 'text/csv');
    expect(cached()).toEqual(['cache/new pack.csv']);
  });

  it('a cache that could not be listed during Delete everything is cleared on the next share', async () => {
    mockDisk.add('cache/old pack.csv');
    mockListFails = true;
    share.clearFiles();
    mockListFails = false;
    await share.shareText('a,b', 'new pack.csv', 'text/csv');
    expect(cached()).toEqual(['cache/new pack.csv']);
  });

  it('is finished at the next launch, from the note left on disk', () => {
    mockDisk.add('cache/old pack.csv');
    mockLocked.add('cache/old pack.csv');
    share.clearFiles();
    expect(mockDisk.has('document/cleanup-owed')).toBe(true);
    mockLocked.clear();
    relaunch(); // the app is closed and opened again: the in-memory list is gone
    share.finishCleanup();
    expect(cached()).toEqual([]);
    expect(mockDisk.has('document/cleanup-owed')).toBe(false);
  });

  it('an ordinary launch deletes nothing', () => {
    mockDisk.add('cache/Quarterbook backup.json');
    share.finishCleanup();
    expect(cached()).toEqual(['cache/Quarterbook backup.json']);
  });

  it('Delete everything notes the clean-up on disk before deleting anything, so an app closed halfway still finishes', () => {
    mockDisk.add('cache/a.csv');
    mockDisk.add('cache/b.json');
    share.clearFiles();
    expect(mockNoteAtDelete).toEqual([true, true]);
    expect([...mockDisk]).toEqual([]); // and the note goes once all is done
  });

  it('a file owed a deletion, then replaced by a new export at the same name, is not deleted by the retry', async () => {
    mockDisk.add('cache/Quarterbook backup.json');
    // Busy for Delete everything and for the retry at the start of the next share, free a moment later when that share
    // replaces it: the new backup must not then be deleted as the old one owed.
    mockFlaky.set('cache/Quarterbook backup.json', 4); // both tries in Delete everything and both in the retry
    share.clearFiles(); // could not go: still open
    await share.shareText('{"new":1}', 'Quarterbook backup.json', 'application/json'); // the same name, new contents
    await share.shareText('a,b', 'pack.csv', 'text/csv'); // the next share retries what was owed
    expect(cached()).toEqual(['cache/Quarterbook backup.json', 'cache/pack.csv']);
  });

  it('an old file still stuck does not make every later share wipe the exports made since', async () => {
    mockDisk.add('cache/old pack.csv');
    mockLocked.add('cache/old pack.csv');
    share.clearFiles();
    await share.shareText('a,b', 'fresh.csv', 'text/csv');
    await share.shareText('c,d', 'other.csv', 'text/csv');
    expect(cached()).toEqual(['cache/fresh.csv', 'cache/old pack.csv', 'cache/other.csv']);
  });
});
// Rule 43r: the quarter-pack count behind the rating prompt grows only when the file really went somewhere.
it('says whether the share sheet sent the file: a cancelled sheet is false', async () => {
  expect(await share.shareText('a,b', 'pack.csv', 'text/csv')).toBe(true);
  mockShareAsync.mockResolvedValueOnce('dismissedAction');
  expect(await share.shareText('a,b', 'pack.csv', 'text/csv')).toBe(false);
});

// QA H2: "North West" and "North-West" both make North-West-...csv. Two shares started together each hand over their own
// figures: the second waits for the first sheet to close before it writes the file.
it('two shares under the same file name, started together, each send their own contents', async () => {
  let close!: (a: string) => void;
  mockShareAsync.mockImplementationOnce(() => new Promise<string>(r => { close = r; }));
  const first = share.shareText('North West,111', 'North-West-2026-27.csv', 'text/csv');
  const second = share.shareText('North-West,222', 'North-West-2026-27.csv', 'text/csv');
  await new Promise(r => setTimeout(r, 0));
  expect(mockSent).toEqual(['North West,111']); // the second has not touched the file while the first sheet is open
  close('sharedAction');
  expect(await first).toBe(true);
  expect(await second).toBe(true);
  expect(mockSent).toEqual(['North West,111', 'North-West,222']);
});

it('a share that fails does not hold up the next one', async () => {
  mockShareAsync.mockRejectedValueOnce(new Error('sheet failed'));
  await expect(share.shareText('a', 'x.csv', 'text/csv')).rejects.toThrow('sheet failed');
  expect(await share.shareText('b', 'x.csv', 'text/csv')).toBe(true);
});

// QA re-read R5: the first sheet is held open, a second export waits behind it, then Delete everything is tapped. Closing
// the first sheet must not write and share the deleted book's figures.
it("an export waiting in the queue when Delete everything is tapped is never written or shared", async () => {
  let close!: (a: string) => void;
  mockShareAsync.mockImplementationOnce(() => new Promise<string>(r => { close = r; }));
  const first = share.shareText('before,111', 'pack.csv', 'text/csv');
  const second = share.shareText('before,222', 'other.csv', 'text/csv');
  await new Promise(r => setTimeout(r, 0));
  share.clearFiles();
  close('dismissedAction');
  expect(await first).toBe(false);
  expect(await second).toBe(false);
  expect(mockSent).toEqual(['before,111']);
  expect(cached()).toEqual([]);
  expect(await share.shareText('after,333', 'pack.csv', 'text/csv')).toBe(true); // a new export after the wipe still works
});

it('a year-end PDF and a spreadsheet wait their turn in the one share queue', async () => {
  let close!: (a: string) => void;
  mockShareAsync.mockImplementationOnce(() => new Promise<string>(r => { close = r; }));
  const order: string[] = [];
  const first = share.shareText('a,b', 'pack.csv', 'text/csv').then(() => order.push('csv'));
  const pdf = share.inTurn(async () => { order.push('pdf'); });
  await new Promise(r => setTimeout(r, 0));
  expect(order).toEqual([]);
  close('sharedAction');
  await Promise.all([first, pdf]);
  expect(order).toEqual(['csv', 'pdf']);
});

describe('43ce: picking a backup file', () => {
  it('a cancelled picker gives nothing back, and a file that cannot be read says so in plain words, never a raw system error', async () => {
    mockPicked.uri = null;
    await expect(share.pickText()).resolves.toBeNull();
    mockPicked.uri = 'cache/DocumentPicker/backup.json';
    mockText.set(mockPicked.uri, '{}');
    await expect(share.pickText()).resolves.toBe('{}');
    mockText.clear();
    await expect(share.pickText()).rejects.toThrow(/couldn't read that file/);
    await expect(share.pickText()).rejects.not.toThrow(/ENOENT/);
  });
});
