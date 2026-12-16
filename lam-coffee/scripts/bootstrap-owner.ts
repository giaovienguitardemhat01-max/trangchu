/**
 * Tạo CHỦ CỬA HÀNG lần đầu — chỉ chạy trên máy chủ bởi người vận hành có quyền truy cập DB.
 * Không có API/URL nào tạo owner. Ví dụ:
 *   npm run owner:bootstrap -- --phone 0901234567 --name "Chủ LAM"
 *   npm run owner:bootstrap -- --google-email chu.lam@gmail.com --name "Chủ LAM"
 * Người được chỉ định đăng nhập bằng OTP / Google để kích hoạt.
 */
import pg from 'pg';
import 'dotenv/config';
import { withTx } from '../src/server/db.js';
import { ensureStore } from '../src/server/services/store.js';
import { ensureWallet } from '../src/server/services/accounts.js';
import { normalizePhone } from '../src/server/phone.js';
import { audit } from '../src/server/services/audit.js';

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };

async function main() {
  const phoneRaw = arg('--phone'), email = arg('--google-email')?.toLowerCase(), name = arg('--name') || 'Chủ cửa hàng';
  if (!phoneRaw && !email) throw new Error('Cần --phone hoặc --google-email');
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const storeId = await ensureStore(db, process.env.STORE_NAME || 'LAM COFFEE');
    await withTx(db, async (c) => {
      const owners = await c.query(`SELECT 1 FROM store_memberships WHERE store_id=$1 AND role='owner' AND status='active'`, [storeId]);
      if (owners.rows[0] && !process.argv.includes('--additional')) throw new Error('Cửa hàng đã có chủ. Dùng --additional nếu thật sự cần thêm chủ thứ hai.');
      let userId: string;
      if (phoneRaw) {
        const phone = normalizePhone(phoneRaw);
        const ex = await c.query(`SELECT user_id FROM auth_identities WHERE provider='phone' AND subject=$1`, [phone]);
        if (ex.rows[0]) userId = ex.rows[0].user_id;
        else {
          userId = (await c.query('INSERT INTO users(display_name, onboarded_at) VALUES ($1, now()) RETURNING id', [name])).rows[0].id;
          await c.query(`INSERT INTO auth_identities(user_id, provider, subject) VALUES ($1,'phone',$2)`, [userId, phone]);
        }
      } else {
        const ex = await c.query(`SELECT user_id FROM auth_identities WHERE provider='google' AND lower(email)=$1 AND verified_at IS NOT NULL`, [email]);
        if (!ex.rows[0]) {
          throw new Error('Người này cần đăng nhập Google một lần trước, sau đó chạy lại lệnh.');
        }
        userId = ex.rows[0].user_id;
      }
      await ensureWallet(c, userId, storeId);
      await c.query(
        `INSERT INTO store_memberships(store_id, user_id, role, permissions) VALUES ($1,$2,'owner','{}')
         ON CONFLICT (store_id, user_id) DO UPDATE SET role='owner', status='active', updated_at=now()`,
        [storeId, userId],
      );
      await c.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [userId]);
      await audit(c, { storeId, actorUserId: null, action: 'owner.bootstrapped', targetType: 'user', targetId: userId, metadata: { via: 'cli' } });
    });
    console.log('Đã gán quyền chủ cửa hàng. Người này đăng nhập để sử dụng.');
  } finally {
    await db.end();
  }
}
main().catch((e) => { console.error('Lỗi:', e.message); process.exitCode = 1; });
