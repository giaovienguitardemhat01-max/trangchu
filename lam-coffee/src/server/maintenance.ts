// Lệnh bảo trì DÙNG MỘT LẦN khi bàn giao: sao lưu + xóa dữ liệu cũ + tạo tài khoản dùng thử.
// Chỉ bật khi biến môi trường MAINTENANCE_TOKEN (≥ 32 ký tự) được đặt; gỡ biến này ngay sau khi dùng.
import type { FastifyInstance } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import type { Ctx } from './context.js';
import { withTx } from './db.js';
import { AppError } from './errors.js';
import { normalizePhone } from './phone.js';
import { ensureWallet, DEFAULT_STAFF_PERMISSIONS } from './services/accounts.js';
import { bootstrapOwnerFromEnv } from './services/bootstrap.js';

const KEEP = new Set(['stores', 'menu_items', 'schema_migrations']);

export function registerMaintenance(app: FastifyInstance, ctx: Ctx) {
  const token = process.env.MAINTENANCE_TOKEN || '';
  if (token.length < 32) return;
  const check = (h: unknown) => {
    const v = Buffer.from(String(h || '')), t = Buffer.from(token);
    if (v.length !== t.length || !timingSafeEqual(v, t)) throw new AppError('FORBIDDEN');
  };
  const tables = async () => (await ctx.db.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`)).rows.map((r) => r.tablename as string);

  app.post('/api/maintenance/backup', async (req) => {
    check(req.headers['x-maintenance-token']);
    const out: Record<string, unknown[]> = {};
    for (const t of await tables()) out[t] = (await ctx.db.query(`SELECT * FROM "${t}"`)).rows;
    return { at: new Date().toISOString(), tables: out };
  });

  app.post('/api/maintenance/reset', async (req) => {
    check(req.headers['x-maintenance-token']);
    const b = (req.body || {}) as { confirm?: string; cashier?: { name?: string; phone?: string }; customer?: { name?: string; phone?: string } };
    if (b.confirm !== 'XOA-HET-DU-LIEU') throw new AppError('VALIDATION', 'Thiếu xác nhận.');
    const cashier = { name: String(b.cashier?.name || 'Thu ngân'), phone: normalizePhone(b.cashier?.phone) };
    const customer = { name: String(b.customer?.name || 'Khách dùng thử'), phone: normalizePhone(b.customer?.phone) };
    const wipe = (await tables()).filter((t) => !KEEP.has(t));
    await withTx(ctx.db, async (c) => {
      await c.query(`TRUNCATE ${wipe.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);
      await c.query(`ALTER SEQUENCE tx_code_seq RESTART WITH 1001`);
      for (const [p, role] of [[cashier, 'staff'], [customer, 'customer']] as const) {
        const u = await c.query('INSERT INTO users(display_name, onboarded_at, must_change_password) VALUES ($1, now(), true) RETURNING id', [p.name.slice(0, 60)]);
        await c.query(`INSERT INTO auth_identities(user_id, provider, subject) VALUES ($1,'phone',$2)`, [u.rows[0].id, p.phone]);
        await ensureWallet(c, u.rows[0].id, ctx.storeId);
        if (role === 'staff') await c.query(`INSERT INTO store_memberships(store_id, user_id, role, permissions) VALUES ($1,$2,'staff',$3)`, [ctx.storeId, u.rows[0].id, DEFAULT_STAFF_PERMISSIONS]);
      }
    });
    await bootstrapOwnerFromEnv(ctx.db, ctx.storeId); // chủ quán theo OWNER_PHONE, mật khẩu lần đầu = SĐT
    const counts: Record<string, number> = {};
    for (const t of ['users', 'store_memberships', 'wallets', 'cards', 'transactions', 'menu_items']) counts[t] = (await ctx.db.query(`SELECT count(*)::int AS n FROM "${t}"`)).rows[0].n;
    return { ok: true, wiped: wipe, counts };
  });
}
