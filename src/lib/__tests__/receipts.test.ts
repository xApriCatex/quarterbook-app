// Receipt photos: kept in the app's own folder on the phone (receipts.native.ts, with the file system and photo picker
// stood in by fakes) and in browser storage in the preview (receipts.ts, imported by its full name, rule 42v). Nothing a
// saved entry names is ever removed; everything else is swept, and a file that will not delete is tried again (rule 42w).
// Also the browser lock stand-in (lock.ts) and the tidy-up's refusal to sweep when the records could not be read.
/* eslint-disable @typescript-eslint/no-require-imports -- each test loads a fresh copy */

const mockFs = {
  files: new Map<string, string>(), // path -> contents
  dirs: new Set<string>(),
  failCopyAfter: Infinity,
  copies: 0,
  stuck: new Set<string>(),
  listFails: false,
  closed: 0,
  failWrite: false, // the write stops half-way, as when the phone dies mid-restore
  writeGate: null as null | Promise<void>, // a write waits here (a slow phone) until the test lets it go on
};
jest.mock('expo-file-system', () => {
  const join = (a: unknown, b?: string) => {
    const base = typeof a === 'string' ? a : (a as { uri: string }).uri;
    return b ? `${base}/${b}` : base;
  };
  class File {
    uri: string;
    constructor(a: unknown, b?: string) { this.uri = join(a, b); }
    get name() { return this.uri.split('/').pop()!; }
    get exists() { return mockFs.files.has(this.uri); }
    async copy(to: File) {
      if (++mockFs.copies > mockFs.failCopyAfter) throw new Error('ENOSPC');
      mockFs.files.set(to.uri, mockFs.files.get(this.uri) ?? 'photo');
    }
    delete() { if (mockFs.stuck.has(this.name)) throw new Error('EBUSY'); mockFs.files.delete(this.uri); }
    create() { mockFs.files.set(this.uri, ''); }
    async write(data: string) {
      if (mockFs.writeGate) await mockFs.writeGate;
      if (mockFs.failWrite) { mockFs.files.set(this.uri, data.slice(0, 1)); throw new Error('ENOSPC'); }
      mockFs.files.set(this.uri, data);
    }
    async move(to: File) {
      mockFs.files.set(to.uri, mockFs.files.get(this.uri)!);
      mockFs.files.delete(this.uri);
      this.uri = to.uri;
    }
    async base64() { return mockFs.files.get(this.uri)!; }
    open() {
      // The first bytes of the picture, by what the fake file holds: a JPEG, a PNG, or (anything else) an iPhone HEIC.
      const c = mockFs.files.get(this.uri);
      if (c === undefined) throw new Error('ENOENT');
      const head = c.startsWith('JPEG') ? [0xff, 0xd8, 0xff, 0xe0] : c.startsWith('PNG') ? [0x89, 0x50, 0x4e, 0x47] : [0x00, 0x00, 0x00, 0x18];
      return { readBytesSync: (n: number) => new Uint8Array(head.slice(0, n)), close: () => { mockFs.closed++; } };
    }
  }
  class Directory {
    uri: string;
    constructor(a: unknown, b?: string) { this.uri = join(a, b); }
    get exists() { return mockFs.dirs.has(this.uri); }
    create() { mockFs.dirs.add(this.uri); }
    list() {
      if (mockFs.listFails) throw new Error('EACCES');
      return [...mockFs.files.keys()].filter(k => k.startsWith(this.uri + '/')).map(k => new File(k));
    }
  }
  return { File, Directory, Paths: { document: 'doc:' } };
});

const mockPicker = {
  camera: true,
  duringPermission: () => {},
  result: { canceled: false, assets: [{ uri: 'cache:/IMG_1.jpg' }] } as { canceled: boolean; assets?: { uri: string }[] },
  options: [] as Record<string, unknown>[],
};
jest.mock('expo-image-picker', () => ({
  UIImagePickerPreferredAssetRepresentationMode: { Automatic: 'automatic', Compatible: 'compatible', Current: 'current' },
  requestCameraPermissionsAsync: async () => { mockPicker.duringPermission(); return { granted: mockPicker.camera }; },
  launchCameraAsync: async (o: Record<string, unknown>) => { mockPicker.options.push(o); return mockPicker.result; },
  launchImageLibraryAsync: async (o: Record<string, unknown>) => { mockPicker.options.push(o); return mockPicker.result; },
}));

type R = typeof import('../receipts.native');
function phone(): R {
  let r!: R;
  jest.isolateModules(() => { r = require('../receipts.native'); });
  return r;
}
const inFolder = () => [...mockFs.files.keys()].filter(k => k.startsWith('doc:/receipts/')).map(k => k.slice('doc:/receipts/'.length)).sort();

beforeEach(() => {
  mockFs.files.clear(); mockFs.dirs.clear(); mockFs.stuck.clear();
  Object.assign(mockFs, { failCopyAfter: Infinity, copies: 0, listFails: false, closed: 0, failWrite: false, writeGate: null });
  mockPicker.options = [];
  mockFs.files.set('cache:/IMG_1.jpg', 'JPEGDATA');
  mockFs.files.set('cache:/IMG_2.png', 'PNGDATA');
  mockPicker.camera = true;
  mockPicker.duringPermission = () => {};
  mockPicker.result = { canceled: false, assets: [{ uri: 'cache:/IMG_1.jpg' }] };
});

describe('receipt photos on the phone', () => {
  it('43bh: camera permission granted after Pro ends cannot open the camera', async () => {
    let allowed = true;
    mockPicker.duringPermission = () => { allowed = false; };
    await expect(phone().pickReceipt('camera', () => allowed)).resolves.toBeNull();
    expect(mockPicker.options).toHaveLength(0);
  });
  it('picking returns the photo, or nothing when cancelled; a refused camera says where to allow it', async () => {
    const r = phone();
    expect(await r.pickReceipt('library')).toBe('cache:/IMG_1.jpg');
    mockPicker.result = { canceled: true };
    expect(await r.pickReceipt('camera')).toBeNull();
    mockPicker.camera = false;
    await expect(r.pickReceipt('camera')).rejects.toThrow(r.CAMERA_REFUSED);
  });
  it('keeping copies the photos into the app\'s own receipts folder under new names', async () => {
    const r = phone();
    const names = await r.keepReceipts(['cache:/IMG_1.jpg', 'cache:/IMG_2.png']);
    expect(names).toHaveLength(2);
    expect(names[0]).toMatch(/[.]jpg$/);
    expect(names[1]).toMatch(/[.]png$/);
    expect(inFolder()).toEqual([...names].sort());
    expect(mockFs.files.get(r.receiptUri(names[1]))).toBe('PNGDATA');
  });
  it('a copy that fails half-way removes what it copied and says nothing was changed', async () => {
    mockFs.failCopyAfter = 1;
    const r = phone();
    await expect(r.keepReceipts(['cache:/IMG_1.jpg', 'cache:/IMG_2.png'])).rejects.toThrow('Nothing was changed');
    expect(inFolder()).toEqual([]);
  });
  it('the picker asks iOS for a JPEG, never the HEIC original (Codex fault 1)', async () => {
    const r = phone();
    await r.pickReceipt('library');
    await r.pickReceipt('camera');
    expect(mockPicker.options).toHaveLength(2);
    for (const o of mockPicker.options) expect(o.preferredAssetRepresentationMode).toBe('compatible');
  });
  it('a photo is named for what it really is, not what its address says; a HEIC is refused and nothing is kept', async () => {
    mockFs.files.set('cache:/IMG_3.heic', 'JPEGDATA'); // converted to JPEG by iOS, address still says .heic
    mockFs.files.set('cache:/IMG_4.jpg', 'HEICDATA'); // a HEIC behind a .jpg address
    const r = phone();
    const [n] = await r.keepReceipts(['cache:/IMG_3.heic']);
    expect(n).toMatch(/[.]jpg$/);
    expect(mockFs.closed).toBe(1);
    await expect(r.keepReceipts(['cache:/IMG_2.png', 'cache:/IMG_4.jpg'])).rejects.toThrow(r.NOT_A_PHOTO);
    expect(inFolder()).toEqual([n]); // the PNG copied before the refusal was taken back out
    await expect(r.keepReceipts(['cache:/gone.jpg'])).rejects.toThrow(r.NOT_A_PHOTO);
  });
  it('the sweep removes only what nothing names, and never a photo held for a save still in progress', async () => {
    const r = phone();
    const [a, b] = await r.keepReceipts(['cache:/IMG_1.jpg', 'cache:/IMG_2.png']);
    expect(r.sweepReceipts(new Set())).toBe(0);
    expect(inFolder()).toEqual([a, b].sort()); // still held: the save has not finished
    r.release([a, b]);
    expect(r.sweepReceipts(new Set([a]))).toBe(0);
    expect(inFolder()).toEqual([a]);
  });
  it('42w: a photo that will not delete is counted and removed by the next sweep', async () => {
    const r = phone();
    const [a] = await r.keepReceipts(['cache:/IMG_1.jpg']);
    r.release([a]);
    mockFs.stuck.add(a);
    expect(r.sweepReceipts(new Set())).toBe(1);
    expect(inFolder()).toEqual([a]);
    mockFs.stuck.clear();
    expect(r.sweepReceipts(new Set())).toBe(0);
    expect(inFolder()).toEqual([]);
  });
  it('a receipts folder that cannot be read is counted as stuck (try again), never as empty', async () => {
    const r = phone();
    await r.keepReceipts(['cache:/IMG_1.jpg']);
    mockFs.listFails = true;
    expect(r.sweepReceipts(new Set())).toBe(1);
  });
  it('a backup reads the named photos; a missing one is left out', async () => {
    const r = phone();
    const [a] = await r.keepReceipts(['cache:/IMG_1.jpg']);
    expect(await r.readReceipts([a, 'gone00000.jpg'])).toEqual({ [a]: 'JPEGDATA' });
  });
  it('a restore writes the photos, skips unsafe names, and keeps the very same photo already there', async () => {
    const r = phone();
    expect(await r.writeReceipts({ 'abc123def.jpg': 'AAA', '../../evil.jpg': 'BBB' })).toEqual({});
    expect(inFolder()).toEqual(['abc123def.jpg']);
    expect(await r.writeReceipts({ 'abc123def.jpg': 'AAA' })).toEqual({});
    expect(inFolder()).toEqual(['abc123def.jpg']);
  });
  it('43m: a different picture under a name already kept gets its own name; neither photo replaces the other', async () => {
    const r = phone();
    await r.writeReceipts({ 'abc123def.jpg': 'AAA' });
    const renamed = await r.writeReceipts({ 'abc123def.jpg': 'CCC' });
    const to = renamed['abc123def.jpg'];
    expect(to).toMatch(/^[a-z0-9]+[.]jpg$/);
    expect(to).not.toBe('abc123def.jpg');
    expect(mockFs.files.get(r.receiptUri('abc123def.jpg'))).toBe('AAA');
    expect(mockFs.files.get(r.receiptUri(to))).toBe('CCC');
  });
});

describe('a restore keeps the same photo already there safe until the book is saved (Codex build-2 read, finding 2)', () => {
  it('a sweep while a later photo is still being written never removes the matching photo the restore reuses', async () => {
    const r = phone();
    await r.writeReceipts({ 'abc123def.jpg': 'AAA' });
    r.release(['abc123def.jpg']); // an older restore, finished: no saved entry names this photo any more
    const done = r.writeReceipts({ 'abc123def.jpg': 'AAA', 'zzz999yyy.jpg': 'BBB' });
    expect(r.sweepReceipts(new Set())).toBe(0); // the tidy-up runs before the restored book is saved
    await done;
    expect(inFolder()).toContain('abc123def.jpg');
    r.release(['abc123def.jpg', 'zzz999yyy.jpg']);
  });
  it('a failed restore never deletes the matching photo it found already there', async () => {
    const r = phone();
    await r.writeReceipts({ 'abc123def.jpg': 'AAA' });
    mockFs.failWrite = true;
    await expect(r.writeReceipts({ 'abc123def.jpg': 'AAA', 'zzz999yyy.jpg': 'BBB' })).rejects.toThrow();
    expect(mockFs.files.get('doc:/receipts/abc123def.jpg')).toBe('AAA');
  });
  it('a second restore failing never lets go of the photo the first restore still holds (re-read of the fixes)', async () => {
    const r = phone();
    await r.writeReceipts({ 'abc123def.jpg': 'AAA' });
    r.release(['abc123def.jpg']);
    let go!: () => void;
    mockFs.writeGate = new Promise(res => { go = res; });
    const first = r.writeReceipts({ 'abc123def.jpg': 'AAA', 'zzz999yyy.jpg': 'BBB' }); // still writing its second photo
    await new Promise(res => setTimeout(res, 0));
    mockFs.writeGate = null;
    mockFs.failWrite = true;
    await expect(r.writeReceipts({ 'abc123def.jpg': 'AAA', 'qqq111www.jpg': 'CCC' })).rejects.toThrow();
    mockFs.failWrite = false;
    r.sweepReceipts(new Set()); // the tidy-up after the failed restore, before the first one has saved
    expect(inFolder()).toContain('abc123def.jpg');
    go();
    await first;
    expect(inFolder()).toEqual(expect.arrayContaining(['abc123def.jpg', 'zzz999yyy.jpg']));
  });
});

describe('43e: photos land under their real name only when complete', () => {
  it('a restore cut off part-way leaves no half photo under the real name, so the next restore writes it whole', async () => {
    const r = phone();
    mockFs.failWrite = true;
    mockFs.stuck.add('.part-abc123def.jpg').add('abc123def.jpg'); // no clean-up runs: the phone died
    await expect(r.writeReceipts({ 'abc123def.jpg': 'AAA' })).rejects.toThrow();
    expect(inFolder()).toEqual(['.part-abc123def.jpg']);
    mockFs.failWrite = false;
    mockFs.stuck.clear();
    await r.writeReceipts({ 'abc123def.jpg': 'AAA' });
    expect(inFolder()).toEqual(['abc123def.jpg']);
    expect(mockFs.files.get('doc:/receipts/abc123def.jpg')).toBe('AAA');
  });
  it('a left-over temporary file is swept like any file nothing names', async () => {
    const r = phone();
    await r.writeReceipts({ 'abc123def.jpg': 'AAA' });
    mockFs.files.set('doc:/receipts/.part-old.jpg', 'A');
    expect(r.sweepReceipts(new Set(['abc123def.jpg']))).toBe(0);
    expect(inFolder()).toEqual(['abc123def.jpg']);
  });
  it('keeping copies to a temporary name first and leaves only the real names', async () => {
    const r = phone();
    const names = await r.keepReceipts(['cache:/IMG_1.jpg', 'cache:/IMG_2.png']);
    expect(inFolder()).toEqual([...names].sort());
  });
});

describe('receipt photos in the browser preview (receipts.ts)', () => {
  const mem = new Map<string, string>();
  const fake = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size; },
  };
  const g = globalThis as { localStorage?: unknown };
  let before: unknown;
  beforeEach(() => { mem.clear(); before = g.localStorage; g.localStorage = fake; });
  afterEach(() => { g.localStorage = before; });

  it('keeps, reads for a backup, sweeps what nothing names and restores', async () => {
    let r!: typeof import('../receipts.ts');
    jest.isolateModules(() => { r = jest.requireActual('../receipts.ts'); });
    const [a, b] = await r.keepReceipts(['data:image/jpeg;base64,AAA', 'data:image/png;base64,BBB']);
    expect(b).toMatch(/[.]png$/);
    expect(await r.readReceipts([a, b])).toEqual({ [a]: 'AAA', [b]: 'BBB' });
    expect(r.sweepReceipts(new Set())).toBe(0);
    expect(r.receiptUri(a)).not.toBe(''); // held until the save finishes
    r.release([a, b]);
    expect(r.sweepReceipts(new Set([b]))).toBe(0);
    expect(r.receiptUri(a)).toBe('');
    await r.writeReceipts({ 'abc123def.png': 'CCC', '../x.jpg': 'DDD' });
    expect(r.receiptUri('abc123def.png')).toBe('data:image/png;base64,CCC');
    expect([...mem.keys()].some(k => k.includes('x.jpg'))).toBe(false);
    expect(await r.writeReceipts({ 'abc123def.png': 'CCC' })).toEqual({});
    const to = (await r.writeReceipts({ 'abc123def.png': 'EEE' }))['abc123def.png'];
    expect(r.receiptUri('abc123def.png')).toBe('data:image/png;base64,CCC');
    expect(r.receiptUri(to)).toBe('data:image/png;base64,EEE');
  });
  it('a storage that refuses: keeping says so and leaves nothing', async () => {
    let r!: typeof import('../receipts.ts');
    jest.isolateModules(() => { r = jest.requireActual('../receipts.ts'); });
    g.localStorage = { ...fake, setItem: () => { throw new Error('QuotaExceeded'); } };
    await expect(r.keepReceipts(['data:image/jpeg;base64,AAA'])).rejects.toThrow('Nothing was changed');
    expect(mem.size).toBe(0);
  });
});

describe('the browser lock stand-in (lock.ts) and the tidy-up', () => {
  it('the switch needs Pro to turn on, can always turn off, and the browser never locks anyone out', async () => {
    const secrets = new Map<string, string>();
    let pro = false;
    let lock!: typeof import('../lock.ts');
    jest.isolateModules(() => {
      jest.doMock('../pro', () => ({ ...jest.requireActual('../pro-common'), isPro: () => pro }));
      jest.doMock('../secret', () => ({ readSecret: async (k: string) => secrets.get(k) ?? null, writeSecret: async (k: string, v: string) => { secrets.set(k, v); return true; } }));
      lock = jest.requireActual('../lock.ts');
    });
    await expect(lock.setLock(true)).rejects.toThrow(/Pro/);
    expect(await lock.setLock(false)).toBe(true);
    pro = true;
    expect(await lock.setLock(true)).toBe(true);
    expect(await lock.lockIsOn()).toBe(true);
    expect(await lock.unlock()).toBe(true);
  });
  it('no sweep at all while the saved records could not be read: that is not "no photos in use"', () => {
    const sweep = jest.fn(() => 0);
    let tidy!: typeof import('../tidy');
    jest.isolateModules(() => {
      jest.doMock('../receipts', () => ({ sweepReceipts: sweep }));
      jest.doMock('../store', () => ({ receiptsInUse: () => null, onChange: () => () => {} }));
      tidy = require('../tidy');
    });
    expect(tidy.tidyNow()).toBe(-1);
    expect(sweep).not.toHaveBeenCalled();
  });
  it('after a change, one quiet sweep runs once the Undo time is over', () => {
    jest.useFakeTimers();
    const sweep = jest.fn(() => 0);
    let changed: () => void = () => {};
    let tidy!: typeof import('../tidy');
    jest.isolateModules(() => {
      jest.doMock('../receipts', () => ({ sweepReceipts: sweep }));
      jest.doMock('../store', () => ({ receiptsInUse: () => new Set(['a.jpg']), onChange: (f: () => void) => { changed = f; return () => {}; } }));
      tidy = require('../tidy');
    });
    tidy.startTidy();
    tidy.startTidy(); // a second start adds nothing
    expect(sweep).toHaveBeenCalledTimes(1);
    changed(); changed();
    jest.advanceTimersByTime(tidy.TIDY_DELAY - 1);
    expect(sweep).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(sweep).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });
});
