// APP-CHECKLIST 42m: a right-to-left name put in a spreadsheet cell beside other text is isolated, so it cannot
// reorder the text around it. 42l: amounts typed on the pad never take more pence than there are.
import { isolateRtl, quarterPack } from '../csv';
import { press, textToPence } from '../money';
import { type Business, type Data, DEFAULT_SETTINGS } from '../model';

const FSI = '⁨';
const PDI = '⁩';
const let_ = (id: string, name: string, sort: number): Business => ({ id, name, kind: 'property', archived: false, sort, createdAt: 0 });

describe('42m right-to-left names in the quarter pack', () => {
  it('isolates a Hebrew or Arabic name joined with others, and leaves English names alone', () => {
    const d: Data = { businesses: [let_('a', 'Flat 2', 0), let_('b', 'דירה 3', 1), let_('c', 'شقة ٤', 2)], entries: [], trips: [], settings: DEFAULT_SETTINGS };
    const csv = quarterPack(d, d.businesses, 2026);
    expect(csv).toContain(`UK property business,Flat 2 + ${FSI}דירה 3${PDI} + ${FSI}شقة ٤${PDI}`);
  });
  it('a single name is the whole cell, so it is written as typed', () => {
    const d: Data = { businesses: [let_('b', 'דירה 3', 0)], entries: [], trips: [], settings: DEFAULT_SETTINGS };
    expect(quarterPack(d, d.businesses, 2026)).toContain('UK property business,דירה 3\r\n');
  });
  it('isolateRtl marks only text with right-to-left letters', () => {
    expect(isolateRtl('Flat 2')).toBe('Flat 2');
    expect(isolateRtl('12 Mill Lane')).toBe('12 Mill Lane');
    expect(isolateRtl('שלום')).toBe(`${FSI}שלום${PDI}`);
    expect(isolateRtl('مرحبا')).toBe(`${FSI}مرحبا${PDI}`);
  });
});

describe('42l amounts on the pad', () => {
  it('a third decimal is refused, not rounded', () => {
    let t = '';
    for (const k of ['3', '.', '9', '9', '9']) t = press(t, k);
    expect(t).toBe('3.99');
    expect(textToPence(t)).toBe(399);
  });
  it('only the pad keys are taken: other digits and grouping marks are ignored', () => {
    for (const k of ['٣', '۳', '３', ',', "'", ' ']) expect(press('12', k)).toBe('12');
  });
});
