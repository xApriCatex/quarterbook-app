// The year-end PDF on the phone (pdf.native.ts): a PDF still being drawn when Delete everything is tapped is thrown away,
// never shared afterwards (rule 42w, Codex fault 3; the same pattern as Dimroom's share).
import { AppState } from 'react-native';

import { sharePdf } from '../pdf.native';
import { clearFiles } from '../share.native';

// In tests react-native's AppState.currentState is a mock function; on a phone it is a word. Stood in by `foreground`.
let foreground = 'active';
Object.defineProperty(AppState, 'currentState', { get: () => foreground, configurable: true });
const mockDisk = new Set<string>();
const mockShared: string[] = [];
const mockPrint = { release: (_: void) => {} };
jest.mock('expo-print', () => ({
  printToFileAsync: () => new Promise<{ uri: string }>(resolve => {
    mockPrint.release = () => { mockDisk.add('cache/Print-1.pdf'); resolve({ uri: 'cache/Print-1.pdf' }); };
  }),
}));
const mockSheet = { open: Promise.resolve() }; // a share sheet held open until the test closes it
jest.mock('expo-sharing', () => ({ shareAsync: async (uri: string) => { mockShared.push(uri); await mockSheet.open; } }));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(a: string | { uri: string }, name?: string) { this.uri = name ? `${typeof a === 'string' ? a : a.uri}/${name}` : String(a); }
    get exists() { return mockDisk.has(this.uri); }
    delete() { mockDisk.delete(this.uri); }
    create() { mockDisk.add(this.uri); }
    async move(to: File) { mockDisk.delete(this.uri); mockDisk.add(to.uri); this.uri = to.uri; }
  }
  const cache = { uri: 'cache', list: () => [...mockDisk].filter(u => u.startsWith('cache/')).map(u => new File(u)) };
  return { File, Paths: { cache, document: { uri: 'document' } } };
});

const tick = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => { mockDisk.clear(); mockShared.length = 0; });

it('a PDF made with nothing in between is shared under its own name', async () => {
  const done = sharePdf('<p>year</p>', 'quarterbook-2026');
  await tick();
  mockPrint.release();
  await done;
  expect(mockShared).toEqual(['cache/quarterbook-2026.pdf']);
});
it('43l: the person left the app while the PDF was drawn: no share sheet, and the made file is removed', async () => {
  const done = sharePdf('<p>year</p>', 'quarterbook-2026');
  await tick();
  foreground = 'background';
  mockPrint.release();
  await done;
  foreground = 'active';
  expect(mockShared).toEqual([]);
  expect([...mockDisk].filter(u => u.endsWith('.pdf'))).toEqual([]);
});
it('43l: the share is asked again after drawing: a refusal then shares nothing and removes the file', async () => {
  let pro = true;
  const done = sharePdf('<p>year</p>', 'quarterbook-2026', () => { if (!pro) throw new Error('needs Pro'); });
  await tick();
  pro = false;
  mockPrint.release();
  await expect(done).rejects.toThrow('needs Pro');
  expect(mockShared).toEqual([]);
  expect([...mockDisk].filter(u => u.endsWith('.pdf'))).toEqual([]);
});
it('Delete everything while the PDF is being drawn: it is never shared, and the made file is removed', async () => {
  const done = sharePdf('<p>year</p>', 'quarterbook-2026');
  await tick();
  clearFiles();
  mockPrint.release();
  await done;
  expect(mockShared).toEqual([]);
  expect([...mockDisk].filter(u => u.endsWith('.pdf'))).toEqual([]);
});
it('QA re-read R5: a second PDF of the same name waits until the first sheet is closed before touching the file', async () => {
  let close!: () => void;
  mockSheet.open = new Promise<void>(r => { close = r; });
  const first = sharePdf('<p>one</p>', 'quarterbook-2026');
  await tick();
  mockPrint.release();
  await tick();
  expect(mockShared).toEqual(['cache/quarterbook-2026.pdf']);
  const second = sharePdf('<p>two</p>', 'quarterbook-2026');
  await tick();
  mockPrint.release();
  await tick();
  await tick();
  expect(mockShared).toHaveLength(1); // the first PDF is still on its way: the second has not replaced its file
  expect(mockDisk.has('cache/quarterbook-2026.pdf')).toBe(true);
  close();
  mockSheet.open = Promise.resolve();
  await first;
  await second;
  expect(mockShared).toEqual(['cache/quarterbook-2026.pdf', 'cache/quarterbook-2026.pdf']);
});
