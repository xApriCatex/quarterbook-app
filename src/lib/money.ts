// Money is whole pence everywhere: no rounding drift when thousands of entries are added up.

const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });

/** 123456 -> "£1,234.56" */
export function fmtMoney(pence: number): string {
  return gbp.format(pence / 100);
}

/** With a sign people can read without colour: "+£12.50" for money in, "−£12.50" for money out. */
export function fmtSigned(pence: number, flow: 'in' | 'out'): string {
  return (flow === 'in' ? '+' : '−') + fmtMoney(Math.abs(pence));
}

/** For spreadsheets: plain number with two decimals and no symbol, "1234.56". */
export function plain(pence: number): string {
  const s = pence < 0 ? '-' : '';
  const a = Math.abs(pence);
  return `${s}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
}

// ---- the number pad ----
// The typed amount is kept as the text on the pad ("12.5"), so "12." and "0.05" show exactly as typed.

export const MAX_TEXT = '9999999.99';

export function press(text: string, key: string): string {
  if (key === 'back') return text.slice(0, -1);
  if (key === '.') return text.includes('.') ? text : (text || '0') + '.';
  if (!/^\d$/.test(key)) return text;
  const [whole, frac] = text.split('.');
  if (frac !== undefined && frac.length >= 2) return text; // pence are two digits
  if (frac === undefined && whole.length >= 7) return text; // up to £9,999,999
  if (text === '0') return key;
  return text + key;
}

export function textToPence(text: string): number {
  if (!text || text === '.') return 0;
  const [whole, frac = ''] = text.split('.');
  return Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
}

export function penceToText(pence: number): string {
  if (!pence) return '';
  const w = Math.floor(pence / 100), f = pence % 100;
  return f ? `${w}.${String(f).padStart(2, '0')}` : String(w);
}

/** The amount as it shows above the pad while typing: "£1,234.5" keeps the half-typed pence. */
export function padDisplay(text: string): string {
  if (!text) return '£0';
  const [whole, frac] = text.split('.');
  const w = Number(whole || '0').toLocaleString('en-GB');
  return `£${w}${frac !== undefined ? '.' + frac : ''}`;
}
