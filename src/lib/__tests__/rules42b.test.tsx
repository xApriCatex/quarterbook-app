// APP-CHECKLIST 42s: each date picker offers exactly the dates the loader reads back (1900-01-01 to today on the Add
// screen, inside the loader's 1900-2999), on the iPhone and in the browser preview alike.
// APP-CHECKLIST 42u: the source-scanning checks hold no invisible characters, and the detector catches one.
import { render } from '@testing-library/react-native';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { addDays, toPickerDate } from '../taxyear';
import { isRealDate, MIN_DATE } from '../model';
import { INVISIBLE } from './scan-jsx';

jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');

const { DateField: PhoneField } = jest.requireActual('../../components/date-field') as typeof import('../../components/date-field');
const { DateField: WebField } = jest.requireActual('../../components/date-field.web') as typeof import('../../components/date-field.web');

const TODAY = '2026-11-16';

describe('42s: the pickers stop where the loader does', () => {
  it('the earliest date offered is the earliest the loader keeps, and the day before is not kept', () => {
    expect(isRealDate(MIN_DATE)).toBe(true);
    expect(isRealDate(addDays(MIN_DATE, -1))).toBe(false);
    expect(isRealDate(TODAY)).toBe(true);
  });

  it('the iPhone picker runs from the loader\'s first day to the latest day it was given', async () => {
    const r = await render(<PhoneField value={TODAY} onChange={() => {}} max={TODAY} label="Date" />);
    const p = r.UNSAFE_getByType('DateTimePicker' as never).props as { minimumDate: Date; maximumDate: Date };
    expect(p.minimumDate).toEqual(toPickerDate(MIN_DATE));
    expect(p.maximumDate).toEqual(toPickerDate(TODAY));
  });

  it('the browser preview\'s calendar has the same first and last day, and ignores a typed date outside them', async () => {
    const seen: string[] = [];
    const r = await render(<WebField value={TODAY} onChange={d => seen.push(d)} max={TODAY} label="Date" />);
    const input = r.UNSAFE_getByType('input' as never);
    expect(input.props.min).toBe(MIN_DATE);
    expect(input.props.max).toBe(TODAY);
    for (const v of [addDays(MIN_DATE, -1), addDays(TODAY, 1), MIN_DATE, TODAY]) input.props.onChange({ target: { value: v } });
    expect(seen).toEqual([MIN_DATE, TODAY]);
  });
});

describe('42u: no invisible characters in the scan checks', () => {
  it('the detector catches a hidden character and passes plain text', () => {
    expect(INVISIBLE.test(`/acc${String.fromCodePoint(8)}essibilityLiveRegion/`)).toBe(true);
    expect(INVISIBLE.test(`no${String.fromCodePoint(0x200b)}-announce:`)).toBe(true);
    expect(INVISIBLE.test('plain text, with a tab\tand a curly ’ quote')).toBe(false);
  });
  for (const f of readdirSync(__dirname).filter(n => /\.(ts|tsx)$/.test(n))) {
    it(`${f} holds none`, () => {
      const lines = readFileSync(join(__dirname, f), 'utf8').split('\n');
      expect(lines.map((l, i) => (INVISIBLE.test(l) ? i + 1 : 0)).filter(Boolean)).toEqual([]);
    });
  }
});
