import pg from 'pg';

// BIGINT -> number. An toàn vì số tiền VND giới hạn << 2^53 (kiểm tra ở money.ts).
pg.types.setTypeParser(20, (v) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n)) throw new Error('BIGINT vượt giới hạn an toàn');
  return n;
});

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export function createPool(url: string): pg.Pool {
  // Serverless: mỗi instance giữ ít kết nối (Neon gói miễn phí giới hạn số kết nối).
  return new pg.Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX) || 10, idleTimeoutMillis: 10_000 });
}

/** Chạy fn trong một DB transaction (READ COMMITTED + khóa hàng FOR UPDATE). */
export async function withTx<T>(pool: pg.Pool, fn: (c: Tx) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}
