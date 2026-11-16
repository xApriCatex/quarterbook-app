// A small book that touches every row kind the exports write: a trade with sales, costs, client entertaining and a
// description that starts with "=", and two let flats with rent, repairs and mortgage interest, across two tax years.
import { type Data, DEFAULT_SETTINGS, type Entry } from '../../model';

export function fixture(): Data {
  let n = 0;
  const e = (businessId: string, flow: 'in' | 'out', amount: number, date: string, category: string, title: string, createdAt: number, note = ''): Entry =>
    ({ id: 'e' + ++n, businessId, flow, amount, date, category, title, note, createdAt, updatedAt: createdAt });
  return {
    trips: [],
    businesses: [
      { id: 'b1', name: 'Plumbing', kind: 'self', archived: false, sort: 0, createdAt: 1 },
      { id: 'b2', name: 'Flat 2', kind: 'property', archived: false, sort: 1, createdAt: 2 },
      { id: 'b3', name: 'Flat 3', kind: 'property', archived: false, sort: 2, createdAt: 3 },
    ],
    entries: [
      e('b1', 'in', 120000, '2026-04-06', 'se.turnover', 'Boiler job', 20),
      e('b1', 'out', 4550, '2026-04-06', 'se.repairs', 'Screwfix', 10, 'pipe, "15mm"'),
      e('b1', 'out', 5000, '2026-07-06', 'se.entertainment', 'Client lunch', 30),
      e('b1', 'in', 80000, '2026-10-05', 'se.turnover', '=SUM(A1)', 40),
      e('b1', 'out', 1999, '2026-04-05', 'se.office', 'Last year paper', 5),
      e('b2', 'in', 95000, '2026-05-01', 'pr.rent', 'May rent', 50),
      e('b3', 'in', 85000, '2026-05-01', 'pr.rent', 'May rent', 51),
      e('b2', 'out', 25000, '2026-06-01', 'pr.mortgage', 'Mortgage interest', 52),
      e('b3', 'out', 12000, '2026-08-01', 'pr.repairs', 'Gutter', 53),
      e('x9', 'out', 700, '2026-09-01', 'zz.unknown', 'Orphan', 54),
    ],
    settings: { ...DEFAULT_SETTINGS, onboarded: true },
  };
}
