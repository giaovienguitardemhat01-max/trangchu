import type pg from 'pg';
import { withTx } from '../db.js';
import { normalizePhone } from '../phone.js';
import { ensureWallet } from './accounts.js';
import { audit } from './audit.js';

/**
 * Tạo CHỦ CỬA HÀNG lần đầu từ biến môi trường OWNER_PHONE (dùng khi không có dòng lệnh, vd. Vercel).
 * Chỉ chạy khi cửa hàng CHƯA có chủ nào. Người được chỉ định đăng nhập bằng SĐT, mật khẩu lần đầu = SĐT
 * (bị bắt đổi ngay). Chỉ người có quyền cấu hình máy chủ mới đặt được biến này.
 */
export async function bootstrapOwnerFromEnv(db: pg.Pool, storeId: string): Promise<void> {
  const raw = process.env.OWNER_PHONE;
  if (!raw) return;
  const phone = normalizePhone(raw);
  const has = await db.query(`SELECT 1 FROM store_memberships WHERE store_id=$1 AND role='owner' AND status='active' LIMIT 1`, [storeId]);
  if (has.rows[0]) return;
  await withTx(db, async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(4242001)');
    const again = await c.query(`SELECT 1 FROM store_memberships WHERE store_id=$1 AND role='owner' AND status='active' LIMIT 1`, [storeId]);
    if (again.rows[0]) return;
    const name = (process.env.OWNER_NAME || 'Chủ cửa hàng').slice(0, 60);
    const ex = await c.query(`SELECT user_id FROM auth_identities WHERE provider='phone' AND subject=$1`, [phone]);
    let userId: string = ex.rows[0]?.user_id;
    if (!userId) {
      userId = (await c.query('INSERT INTO users(display_name, onboarded_at) VALUES ($1, now()) RETURNING id', [name])).rows[0].id;
      await c.query(`INSERT INTO auth_identities(user_id, provider, subject) VALUES ($1,'phone',$2)`, [userId, phone]);
    }
    await ensureWallet(c, userId, storeId);
    await c.query(
      `INSERT INTO store_memberships(store_id, user_id, role, permissions) VALUES ($1,$2,'owner','{}')
       ON CONFLICT (store_id, user_id) DO UPDATE SET role='owner', status='active', updated_at=now()`,
      [storeId, userId],
    );
    await audit(c, { storeId, actorUserId: null, action: 'owner.bootstrapped', targetType: 'user', targetId: userId, metadata: { via: 'env' } });
  });
}
