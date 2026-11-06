// Column lists shared by both storage versions: each row field, its SQLite column, and how it is stored.
export type TableName = 'business' | 'entry';
type Col = [field: string, column: string, kind?: 'bool'];

export const TABLES: Record<TableName, Col[]> = {
  business: [['id', 'id'], ['name', 'name'], ['kind', 'kind'], ['archived', 'archived', 'bool'], ['sort', 'sort'], ['createdAt', 'created_at']],
  entry: [['id', 'id'], ['businessId', 'business_id'], ['flow', 'flow'], ['amount', 'amount'], ['date', 'date'], ['category', 'category'],
    ['title', 'title'], ['note', 'note'], ['createdAt', 'created_at'], ['updatedAt', 'updated_at']],
};

export function toRow(table: TableName, obj: Record<string, unknown>): unknown[] {
  return TABLES[table].map(([f, , k]) => (k === 'bool' ? (obj[f] ? 1 : 0) : obj[f] ?? null));
}

export function fromRow<T>(table: TableName, row: Record<string, unknown>): T {
  const o: Record<string, unknown> = {};
  for (const [f, c, k] of TABLES[table]) o[f] = k === 'bool' ? !!row[c] : row[c];
  return o as T;
}
