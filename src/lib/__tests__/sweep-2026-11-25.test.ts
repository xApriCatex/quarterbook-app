// Rule sweep of 25 November 2026 (APP-CHECKLIST 43bw-43dh): the checks that need no screen. The screen ones are in
// qa-2026-11-24.test.tsx ("rule sweep 2026-11-25"); the phone-only ones in pro-native, share-native and db-native.
/* eslint-disable @typescript-eslint/no-require-imports -- the browser preview's share file is loaded by its full name */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

import { DARK, LIGHT } from '../../theme';

const SRC = join(__dirname, '..', '..');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return n === '__tests__' ? [] : files(p);
  return /\.tsx?$/.test(n) ? [p] : [];
});
const screens = [...files(join(SRC, 'app')), ...files(join(SRC, 'components'))];

describe('43da: every text colour reaches 4.5:1 on every background it sits on, in both themes', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // Text tokens on the page, cards and pressed rows. Placeholders (faint) sit only in fields, which are cards.
  const onAll = ['text', 'muted', 'link', 'danger', 'income'] as const;
  for (const [name, c] of [['light', LIGHT], ['dark', DARK]] as const) {
    it(`${name} theme`, () => {
      const low: string[] = [];
      const check = (fg: string, bg: string, label: string) => { if (ratio(fg, bg) < 4.5) low.push(`${label} ${ratio(fg, bg).toFixed(2)}`); };
      for (const t of onAll) for (const bg of ['bg', 'card', 'cardHigh'] as const) {
        const fg = (c as Record<string, string>)[t];
        if (fg) check(fg, c[bg], `${t} on ${bg}`);
      }
      for (const bg of ['bg', 'card'] as const) check(c.faint, c[bg], `faint on ${bg}`);
      check(c.accentText, c.accent, 'accentText on accent');
      expect(low).toEqual([]);
    });
  }
  it('a pressed control never fades its text (opacity); it changes background or size instead', () => {
    const fading = /pressed\s*(?:\|\|[^&]*)?&&\s*\{\s*opacity/;
    expect(fading.test("pressed && { opacity: 0.6 }")).toBe(true); // the detector finds what it looks for
    expect(fading.test("(pressed || disabled) && { opacity: 0.75 }")).toBe(true);
    const hits = screens.flatMap(f => readFileSync(f, 'utf8').split('\n').map((l, i) => (fading.test(l) ? `${f}:${i + 1}` : '')).filter(Boolean));
    expect(hits).toEqual([]);
  });
});

describe('43cf: every write a screen makes goes through the couldn\'t-save wrapper (attempt) or a try', () => {
  const WRITES = ['saveBusiness', 'saveEntry', 'removeEntry', 'undoDelete', 'saveTrip', 'removeTrip', 'setSetting', 'replaceAllData', 'deleteEverything'];
  /** Whether the text at `at` sits inside `attempt(...)` or a `try { }` block, walking outwards through the brackets. */
  const guarded = (src: string, at: number) => {
    let paren = 0, brace = 0;
    for (let i = at - 1; i >= 0; i--) {
      const ch = src[i];
      if (ch === ')') paren++;
      else if (ch === '}') brace++;
      else if (ch === '(') { if (paren) paren--; else if (/attempt\s*$/.test(src.slice(Math.max(0, i - 12), i))) return true; }
      else if (ch === '{') { if (brace) brace--; else if (/try\s*$/.test(src.slice(Math.max(0, i - 8), i))) return true; }
    }
    return false;
  };
  const unguarded = (src: string) => {
    const out: string[] = [];
    const re = new RegExp(`\\b(${WRITES.join('|')})\\b`, 'g');
    for (const m of src.matchAll(re)) {
      const line = src.slice(src.lastIndexOf('\n', m.index) + 1, src.indexOf('\n', m.index));
      if (/^\s*(import|\/\/|\*|\/\*)/.test(line)) continue;
      if (!guarded(src, m.index)) out.push(line.trim());
    }
    return out;
  };
  it('the detector itself: finds a bare write, passes one inside attempt or try', () => {
    expect(unguarded('const go = () => { saveEntry(x); };')).toHaveLength(1);
    expect(unguarded('const go = () => attempt(() => { saveEntry(x); });')).toEqual([]);
    expect(unguarded('const go = () => attempt(undoDelete, "x");')).toEqual([]);
    expect(unguarded('function f() { try { setSetting("a", 1); } catch {} }')).toEqual([]);
    expect(unguarded('function f() { try { a(); } catch {} setSetting("a", 1); }')).toHaveLength(1);
  });
  it('no screen or component writes without it', () => {
    const hits = screens.flatMap(f => unguarded(readFileSync(f, 'utf8')).map(l => `${f}: ${l}`));
    expect(hits).toEqual([]);
  });
});

describe('43ce: the browser preview\'s file picker ends on every outcome', () => {
  type Input = { type: string; accept: string; files: { text(): Promise<string> }[] | null; onchange?: () => void; oncancel?: () => void; click(): void };
  let input: Input;
  const g = globalThis as { document?: unknown };
  const before = g.document;
  beforeEach(() => {
    input = { type: '', accept: '', files: null, click() {} };
    g.document = { createElement: () => input };
  });
  afterEach(() => { g.document = before; });
  const share = () => require('../share.ts') as typeof import('../share');

  it('a cancelled picker gives nothing back instead of waiting for ever', async () => {
    const picked = share().pickText();
    input.oncancel?.();
    await expect(Promise.race([picked, new Promise(r => setTimeout(() => r('still waiting'), 20))])).resolves.toBeNull();
  });
  it('a file that cannot be read is refused in plain words', async () => {
    const picked = share().pickText();
    input.files = [{ text: () => Promise.reject(new Error('NotReadableError: raw')) }];
    input.onchange?.();
    await expect(picked).rejects.toThrow(/couldn't read that file/);
  });
});
