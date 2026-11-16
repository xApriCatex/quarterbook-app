// APP-CHECKLIST 42s: each date picker offers exactly the dates the loader reads back (1900-01-01 to today on the Add
// screen, inside the loader's 1900-2999), on the iPhone and in the browser preview alike.
// APP-CHECKLIST 42u: the source-scanning checks hold no invisible characters, and the detector catches one.
import { render } from '@testing-library/react-native';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

import { addDays, toPickerDate } from '../taxyear';
import { isRealDate, MIN_DATE } from '../model';
import { INVISIBLE } from './scan-jsx';

jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');

const { DateField: PhoneField } = jest.requireActual('../../components/date-field') as typeof import('../../components/date-field');
const { DateField: WebField } = jest.requireActual('../../components/date-field.web') as typeof import('../../components/date-field.web');

const TODAY = '2026-11-16';

type Node = { type: string; props: Record<string, any>; queryAll: (f: (n: Node) => boolean) => Node[] }; // eslint-disable-line @typescript-eslint/no-explicit-any -- host props as rendered
/** The one host element of this type that was drawn. */
const only = (root: unknown, type: string): Node => {
  const found = (root as Node).queryAll(n => n.type === type);
  expect(found).toHaveLength(1);
  return found[0];
};

describe('42s: the pickers stop where the loader does', () => {
  it('the earliest date offered is the earliest the loader keeps, and the day before is not kept', () => {
    expect(isRealDate(MIN_DATE)).toBe(true);
    expect(isRealDate(addDays(MIN_DATE, -1))).toBe(false);
    expect(isRealDate(TODAY)).toBe(true);
  });

  it('the iPhone picker runs from the loader\'s first day to the latest day it was given', async () => {
    const r = await render(<PhoneField value={TODAY} onChange={() => {}} max={TODAY} label="Date" />);
    const p = only(r.container, 'DateTimePicker').props as { minimumDate: Date; maximumDate: Date };
    expect(p.minimumDate).toEqual(toPickerDate(MIN_DATE));
    expect(p.maximumDate).toEqual(toPickerDate(TODAY));
  });

  it('the browser preview\'s calendar has the same first and last day, and ignores a typed date outside them', async () => {
    const seen: string[] = [];
    const r = await render(<WebField value={TODAY} onChange={d => seen.push(d)} max={TODAY} label="Date" />);
    const input = only(r.container, 'input');
    expect(input.props.min).toBe(MIN_DATE);
    expect(input.props.max).toBe(TODAY);
    for (const v of [addDays(MIN_DATE, -1), addDays(TODAY, 1), MIN_DATE, TODAY]) input.props.onChange({ target: { value: v } });
    expect(seen).toEqual([MIN_DATE, TODAY]);
  });
});

// The app's own code is held to the same rule: a byte-order mark or isolate mark it needs is written as its \u escape,
// so it can be seen and cannot be lost or doubled by an editor.
const SRC = join(__dirname, '..', '..');
const sources = (d: string): string[] => readdirSync(d).flatMap(n => {
  const p = join(d, n);
  if (n === 'fixtures' || n === 'node_modules') return [];
  return statSync(p).isDirectory() ? sources(p) : /\.tsx?$/.test(n) ? [p] : [];
});

describe('42u: no invisible characters in the scan checks or the app code', () => {
  it('the detector catches a hidden character and passes plain text', () => {
    expect(INVISIBLE.test(`/acc${String.fromCodePoint(8)}essibilityLiveRegion/`)).toBe(true);
    expect(INVISIBLE.test(`no${String.fromCodePoint(0x200b)}-announce:`)).toBe(true);
    expect(INVISIBLE.test(`text.replace(/^${String.fromCodePoint(0xfeff)}/, '')`)).toBe(true);
    expect(INVISIBLE.test('plain text, with a tab\tand a curly ’ quote')).toBe(false);
  });
  for (const f of sources(SRC)) {
    it(`${f.slice(SRC.length + 1)} holds none`, () => {
      const lines = readFileSync(f, 'utf8').split('\n');
      expect(lines.map((l, i) => (INVISIBLE.test(l) ? i + 1 : 0)).filter(Boolean)).toEqual([]);
    });
  }
});
