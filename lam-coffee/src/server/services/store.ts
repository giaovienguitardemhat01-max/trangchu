import type pg from 'pg';

export interface StoreSettings {
  topup_min: number | null;      // null = chưa chốt, không áp dụng
  topup_max: number | null;
  debit_max: number | null;
  support_phone: string | null;
}

export const DEFAULT_SETTINGS: StoreSettings = { topup_min: null, topup_max: null, debit_max: null, support_phone: null };

/** MVP một cửa hàng: lấy cửa hàng đầu tiên, tạo nếu chưa có. */
export async function ensureStore(db: pg.Pool, name: string): Promise<string> {
  const r = await db.query('SELECT id FROM stores ORDER BY created_at LIMIT 1');
  if (r.rows[0]) return r.rows[0].id;
  const ins = await db.query('INSERT INTO stores(name, settings) VALUES ($1,$2) RETURNING id', [name, DEFAULT_SETTINGS]);
  return ins.rows[0].id;
}

export async function getStore(c: pg.Pool | pg.PoolClient, storeId: string) {
  const r = await c.query('SELECT id, name, timezone, settings FROM stores WHERE id=$1', [storeId]);
  const s = r.rows[0];
  return { ...s, settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) } as StoreSettings };
}
