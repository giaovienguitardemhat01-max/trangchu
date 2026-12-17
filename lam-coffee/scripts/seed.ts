/**
 * Seed dữ liệu DEMO cho development/test. BỊ CHẶN ở production.
 * Tạo: chủ quán, nhân viên quầy, khách Minh Anh (350.000 đ), khách Hoàng Nam, khách thẻ khóa.
 * Số dư được tạo bằng giao dịch nạp thật trong sổ cái (không sửa balance trực tiếp).
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import 'dotenv/config';
import { withTx } from '../src/server/db.js';
import { ensureStore } from '../src/server/services/store.js';
import { ensureWallet, DEFAULT_STAFF_PERMISSIONS } from '../src/server/services/accounts.js';
import { postTransaction } from '../src/server/services/ledger.js';
import { randomToken } from '../src/server/crypto.js';

export const SEED = {
  owner: { phone: '+84901000001', name: 'Chủ LAM' },
  staff: { phone: '+84901000002', name: 'Quản lý quầy' },
  customer: { phone: '+84901230128', name: 'Minh Anh', balance: 350_000 },
  customer2: { phone: '+84911230129', name: 'Hoàng Nam', balance: 125_000 },
  locked: { phone: '+84981230131', name: 'Gia Hân', balance: 0 },
};

async function user(c: pg.PoolClient, storeId: string, phone: string, name: string) {
  const ex = await c.query(`SELECT user_id FROM auth_identities WHERE provider='phone' AND subject=$1`, [phone]);
  if (ex.rows[0]) return { userId: ex.rows[0].user_id as string, existed: true, ...(await ensureWallet(c, ex.rows[0].user_id, storeId)) };
  const u = await c.query('INSERT INTO users(display_name, onboarded_at, terms_accepted_at) VALUES ($1, now(), now()) RETURNING id', [name]);
  await c.query(`INSERT INTO auth_identities(user_id, provider, subject, verified_at) VALUES ($1,'phone',$2, now())`, [u.rows[0].id, phone]);
  return { userId: u.rows[0].id as string, existed: false, ...(await ensureWallet(c, u.rows[0].id, storeId)) };
}

export async function seed(db: pg.Pool, storeName = 'LAM COFFEE', opts: { bonusPercent?: number } = {}) {
  if (process.env.NODE_ENV === 'production') throw new Error('Không chạy seed demo ở production.');
  const storeId = await ensureStore(db, storeName);
  if (opts.bonusPercent) await db.query(`UPDATE stores SET settings = settings || jsonb_build_object('bonus_percent', $2::int) WHERE id=$1`, [storeId, opts.bonusPercent]);
  return withTx(db, async (c) => {
    const owner = await user(c, storeId, SEED.owner.phone, SEED.owner.name);
    await c.query(`INSERT INTO store_memberships(store_id, user_id, role, permissions) VALUES ($1,$2,'owner','{}') ON CONFLICT DO NOTHING`, [storeId, owner.userId]);
    const staff = await user(c, storeId, SEED.staff.phone, SEED.staff.name);
    await c.query(`INSERT INTO store_memberships(store_id, user_id, role, permissions) VALUES ($1,$2,'staff',$3) ON CONFLICT DO NOTHING`, [storeId, staff.userId, DEFAULT_STAFF_PERMISSIONS]);
    for (const k of ['customer', 'customer2', 'locked'] as const) {
      const s = SEED[k];
      const u = await user(c, storeId, s.phone, s.name);
      if (!u.existed && s.balance > 0) {
        await postTransaction(c, {
          storeId, walletId: u.walletId, cardId: u.cardId, actorUserId: staff.userId, kind: 'TOPUP', amount: s.balance,
          idempotencyKey: 'seed_' + randomToken(12), requestHash: 'seed', paymentMethod: 'cash', note: 'Dữ liệu demo',
        });
      }
      if (k === 'locked' && !u.existed) await c.query(`UPDATE cards SET status='locked', status_reason='Demo thẻ khóa' WHERE id=$1`, [u.cardId]);
    }
    const codes = await c.query(
      `SELECT u.display_name, c.public_code, c.status, w.balance FROM users u JOIN wallets w ON w.user_id=u.id
       JOIN cards c ON c.wallet_id=w.id AND c.status IN ('active','locked') ORDER BY u.created_at`,
    );
    return { storeId, cards: codes.rows };
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  // Dữ liệu dev: bật ưu đãi tặng 20% khi nạp (chủ quán chỉnh lại trong Cài đặt).
  seed(db, process.env.STORE_NAME, { bonusPercent: 20 }).then((r) => {
    console.log('Seed xong (DEMO, không phải dữ liệu thật):');
    console.table(r.cards);
    console.log('Đăng nhập bằng OTP dev — SĐT:', Object.values(SEED).map((s) => `${s.name}: 0${s.phone.slice(3)}`).join(' | '));
  }).catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => db.end());
}
