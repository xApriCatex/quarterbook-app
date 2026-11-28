// Saving a backup from Export or Settings (components/save-backup.ts): when some receipt photos could not be read, the user
// is told how many before anything is saved and chooses; a backup never quietly leaves photos out (Codex fault 4).
import { Alert } from 'react-native';

import { missingPhotosText, saveBackup } from '../../components/save-backup';

const mockBackup = { text: '{"backup":1}', missing: 0 };
const mockShares: string[] = [];
const mockWipe = { count: 0, duringRead: false };
jest.mock('../files', () => ({ backupText: async () => { if (mockWipe.duringRead) mockWipe.count++; return mockBackup; } }));
jest.mock('../share', () => ({
  shareText: async (text: string, name: string) => { mockShares.push(name, text); },
  wipeCount: () => mockWipe.count,
}));

type Button = { text: string; onPress?: () => void };
let answer: 'Cancel' | 'Save without them' = 'Cancel';
// Made fresh in each test: restoreMocks (APP-CHECKLIST 43fj) puts Alert.alert back after every test.
let alert: jest.SpyInstance;

beforeEach(() => {
  mockShares.length = 0;
  Object.assign(mockWipe, { duringRead: false });
  Object.assign(mockBackup, { missing: 0 });
  alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => { (buttons as Button[] | undefined)?.find(b => b.text === answer)?.onPress?.(); });
});

it('with every photo read, the backup is saved straight away with no question', async () => {
  await saveBackup('2026-11-16');
  expect(alert).not.toHaveBeenCalled();
  expect(mockShares).toEqual(['quarterbook-backup-2026-11-16.json', '{"backup":1}']);
});
it('with photos that could not be read, the user is told how many first; Cancel saves nothing', async () => {
  mockBackup.missing = 2;
  await saveBackup('2026-11-16');
  expect(alert).toHaveBeenCalledWith('Some photos are missing', missingPhotosText(2), expect.anything(), expect.anything());
  expect(missingPhotosText(2)).toContain('2 receipt photos');
  expect(missingPhotosText(1)).toContain('1 receipt photo couldn');
  expect(mockShares).toEqual([]);
});
it('choosing "Save without them" saves the backup', async () => {
  mockBackup.missing = 1;
  answer = 'Save without them';
  await saveBackup('2026-11-16');
  expect(mockShares).toHaveLength(2);
  answer = 'Cancel';
});
it('Delete everything tapped while the photos are read: the backup of the deleted book is never shared (Codex r2)', async () => {
  mockWipe.duringRead = true;
  await saveBackup('2026-11-16');
  expect(mockShares).toEqual([]);
});
