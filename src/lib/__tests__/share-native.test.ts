// Rule 42i on the phone: Delete everything also removes the app's own copies of exports, backups and picked backup files
// (the cache folder, where the share sheet and the file picker leave them), as the privacy page says, and a file the
// system still holds open does not stop the rest from going.
// jest.mock calls below are hoisted above this import.
import { clearFiles } from '../share.native';

const mockCache = { items: [] as { name: string; deleted: boolean; busy?: boolean; delete(): void }[], listFails: false };

jest.mock('expo-file-system', () => ({
  Paths: { cache: { list: () => { if (mockCache.listFails) throw new Error('no cache'); return mockCache.items; } } },
  File: class {},
}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-sharing', () => ({}));

const item = (name: string, busy = false) => ({
  name, deleted: false, busy,
  delete() { if (this.busy) throw new Error('in use'); this.deleted = true; },
});

beforeEach(() => { mockCache.items = []; mockCache.listFails = false; });

it('removes every export, backup copy and picked-file folder in the cache', () => {
  mockCache.items = [item('Quarterbook quarter pack 2026-27 Q2.csv'), item('Quarterbook backup 2026-11-16.json'), item('DocumentPicker')];
  clearFiles();
  expect(mockCache.items.every(f => f.deleted)).toBe(true);
});

it('a file still open elsewhere does not stop the others being removed', () => {
  mockCache.items = [item('a.csv'), item('held.json', true), item('b.json')];
  expect(() => clearFiles()).not.toThrow();
  expect(mockCache.items.map(f => f.deleted)).toEqual([true, false, true]);
});

it('a cache folder that cannot be listed does not fail Delete everything', () => {
  mockCache.listFails = true;
  expect(() => clearFiles()).not.toThrow();
});
