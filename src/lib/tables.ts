// Column lists shared by both storage versions: each row field, its SQLite column, and how it is stored.
export type TableName = 'business' | 'entry' | 'trip';
type Col = [field: string, column: string, kind?: 'bool' | 'list'];

export const TABLES: Record<TableName, Col[]> = {
  business: [['id', 'id'], ['name', 'name'], ['kind', 'kind'], ['archived', 'archived', 'bool'], ['sort', 'sort'], ['createdAt', 'created_at']],
  entry: [['id', 'id'], ['businessId', 'business_id'], ['flow', 'flow'], ['amount', 'amount'], ['date', 'date'], ['category', 'category'],
    ['title', 'title'], ['note', 'note'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at'], ['receipts', 'receipts', 'list']],
  trip: [['id', 'id'], ['businessId', 'business_id'], ['date', 'date'], ['tenths', 'tenths'], ['vehicle', 'vehicle'], ['purpose', 'purpose'],
    ['createdAt', 'created_at'], ['updatedAt', 'updated_at']],
};

/** A list is kept as JSON text; an empty list as nothing, so it reads back as absent. Text that isn't a list is passed
 *  through as it is, so the loader counts the record as damaged instead of quietly emptying it. */
const listIn = (v: unknown) => (Array.isArray(v) && v.length ? JSON.stringify(v) : null);
const listOut = (v: unknown) => {
  if (v === null || v === undefined || v === '') return undefined;
  try { return JSON.parse(String(v)) as unknown; } catch { return v; }
};

export function toRow(table: TableName, obj: Record<string, unknown>): unknown[] {
  return TABLES[table].map(([f, , k]) => (k === 'bool' ? (obj[f] ? 1 : 0) : k === 'list' ? listIn(obj[f]) : obj[f] ?? null));
}

export function fromRow<T>(table: TableName, row: Record<string, unknown>): T {
  const o: Record<string, unknown> = {};
  for (const [f, c, k] of TABLES[table]) {
    if (k === 'list') { const v = listOut(row[c]); if (v !== undefined) o[f] = v; } else o[f] = k === 'bool' ? !!row[c] : row[c];
  }
  return o as T;
}
