// Rule 43bk: every "free" promise in the store listing matches what is really free. The year-end PDF is an export and is
// part of Pro, so a listing line saying all exports are free would promise something the app then asks money for.
import { readFileSync } from 'fs';
import { join } from 'path';

import { FREE_FOREVER, PRO_FEATURES } from '../pro-common';

const listing = JSON.parse(readFileSync(join(__dirname, '../../../../quarterbook-store/listing.json'), 'utf8')) as Record<string, unknown>;
const sentences = Object.values(listing).filter((v): v is string => typeof v === 'string')
  .flatMap(text => text.split(/(?<=\.)\s+|\n+/)).map(s => s.trim()).filter(Boolean);

test('43bk: no listing sentence calls exports in general free while the year-end PDF is Pro', () => {
  expect(PRO_FEATURES.some(f => /PDF/.test(f))).toBe(true);
  const free = sentences.filter(s => /always free|free for good|stays free/i.test(s));
  expect(free.length).toBeGreaterThan(0);
  for (const s of free) {
    expect(s).not.toMatch(/^(all )?exports?\b|exporting/i);
    expect(s).not.toMatch(/PDF/i);
  }
});

test('43bk: the free things the listing names are on the in-app free list', () => {
  const line = sentences.find(s => /always free/i.test(s))!;
  expect(line).toMatch(/spreadsheet/);
  expect(FREE_FOREVER.some(f => /spreadsheet/.test(f))).toBe(true);
  expect(line).toMatch(/backups/i);
  expect(FREE_FOREVER.some(f => /Backups/.test(f))).toBe(true);
});
