import type pg from 'pg';
import type { Tx } from '../db.js';
import { withTx } from '../db.js';
import { cardCode } from '../crypto.js';
import { AppError } from '../errors.js';
import { audit } from './audit.js';

export type Provider = 'phone' | 'google';
export interface IdentityClaim { provider: Provider; subject: string; email?: string | null; name?: string | null; verified?: boolean }

/** Đảm bảo user có đúng một wallet và một thẻ hiện hành trong cửa hàng. Idempotent. */
export async function ensureWallet(c: Tx, userId: string, storeId: string): Promise<{ walletId: string; cardId: string }> {
  await c.query('INSERT INTO wallets(user_id, store_id) VALUES ($1,$2) ON CONFLICT (user_id, store_id) DO NOTHING', [userId, storeId]);
  const w = await c.query('SELECT id FROM wallets WHERE user_id=$1 AND store_id=$2 FOR UPDATE', [userId, storeId]);
  const walletId = w.rows[0].id;
  const existing = await c.query(`SELECT id FROM cards WHERE wallet_id=$1 AND status IN ('active','locked')`, [walletId]);
  if (existing.rows[0]) return { walletId, cardId: existing.rows[0].id };
  for (let i = 0; i < 5; i++) {
    const code = cardCode();
    const r = await c.query(
      `INSERT INTO cards(wallet_id, public_code) VALUES ($1,$2) ON CONFLICT (public_code) DO NOTHING RETURNING id`,
      [walletId, code],
    );
    if (r.rows[0]) return { walletId, cardId: r.rows[0].id };
  }
  throw new AppError('INTERNAL');
}

/** Nhận lời mời nhân viên đang chờ khớp với danh tính đã xác minh. */
async function acceptInvitations(c: Tx, userId: string, storeId: string, claim: IdentityClaim): Promise<void> {
  const value = claim.provider === 'phone' ? claim.subject : (claim.email || '').toLowerCase();
  if (!value) return;
  const inv = await c.query(
    `SELECT id, permissions, display_name FROM staff_invitations
     WHERE store_id=$1 AND provider=$2 AND identity_value=$3 AND status='pending' AND expires_at > now() FOR UPDATE`,
    [storeId, claim.provider, value],
  );
  for (const row of inv.rows) {
    const existing = await c.query('SELECT role FROM store_memberships WHERE store_id=$1 AND user_id=$2', [storeId, userId]);
    if (existing.rows[0]?.role === 'owner') {
      await c.query(`UPDATE staff_invitations SET status='cancelled' WHERE id=$1`, [row.id]);
      continue;
    }
    await c.query(
      `INSERT INTO store_memberships(store_id, user_id, role, permissions, status) VALUES ($1,$2,'staff',$3,'active')
       ON CONFLICT (store_id, user_id) DO UPDATE SET permissions=EXCLUDED.permissions, status='active', updated_at=now()`,
      [storeId, userId, row.permissions],
    );
    await c.query(`UPDATE staff_invitations SET status='accepted', accepted_user=$2 WHERE id=$1`, [row.id, userId]);
    // Tên chủ quán ghi trong lời mời được dùng làm tên hiển thị nếu người đó chưa tự đặt tên.
    if (row.display_name) await c.query(`UPDATE users SET display_name=$2 WHERE id=$1 AND onboarded_at IS NULL`, [userId, row.display_name]);
    await audit(c, { storeId, actorUserId: userId, action: 'staff.invitation_accepted', targetType: 'invitation', targetId: row.id });
  }
}

/**
 * Đăng nhập bằng danh tính ĐÃ XÁC MINH (OTP hoặc Google id_token).
 * Tạo user + wallet + thẻ số dư 0 cho khách mới; khách cũ không tạo thẻ mới.
 */
export async function loginWithIdentity(db: pg.Pool, storeId: string, claim: IdentityClaim, meta: { requestId?: string; ip?: string } = {}) {
  return withTx(db, async (c) => {
    const found = await c.query(
      `SELECT i.id, i.user_id, i.verified_at, u.status FROM auth_identities i JOIN users u ON u.id=i.user_id
       WHERE i.provider=$1 AND i.subject=$2 FOR UPDATE OF i`,
      [claim.provider, claim.subject],
    );
    let userId: string;
    let isNew = false;
    if (found.rows[0]) {
      if (found.rows[0].status !== 'active') throw new AppError('FORBIDDEN', 'Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quầy.');
      userId = found.rows[0].user_id;
      if (claim.verified !== false) await c.query('UPDATE auth_identities SET verified_at=COALESCE(verified_at, now()), email=COALESCE($2, email) WHERE id=$1', [found.rows[0].id, claim.email ?? null]);
    } else {
      const name = (claim.name || '').trim().slice(0, 80) || 'Thành viên LAM';
      const u = await c.query('INSERT INTO users(display_name) VALUES ($1) RETURNING id', [name]);
      userId = u.rows[0].id;
      isNew = true;
      await c.query(
        'INSERT INTO auth_identities(user_id, provider, subject, email, verified_at) VALUES ($1,$2,$3,$4, CASE WHEN $5 THEN now() END)',
        [userId, claim.provider, claim.subject, claim.email ?? null, claim.verified !== false],
      );
      await audit(c, { storeId, actorUserId: userId, action: 'user.registered', targetType: 'user', targetId: userId, requestId: meta.requestId, ip: meta.ip, metadata: { provider: claim.provider } });
    }
    await ensureWallet(c, userId, storeId);
    await acceptInvitations(c, userId, storeId, claim);
    return { userId, isNew };
  });
}

/** Liên kết thêm phương thức đăng nhập đã xác minh vào tài khoản hiện tại. Không tự gộp tài khoản. */
export async function linkIdentity(db: pg.Pool, storeId: string, userId: string, claim: IdentityClaim, meta: { requestId?: string; ip?: string } = {}) {
  return withTx(db, async (c) => {
    const exists = await c.query('SELECT user_id FROM auth_identities WHERE provider=$1 AND subject=$2', [claim.provider, claim.subject]);
    if (exists.rows[0]) {
      if (exists.rows[0].user_id === userId) return { linked: false, already: true };
      await audit(c, { storeId, actorUserId: userId, action: 'identity.link_conflict', metadata: { provider: claim.provider }, requestId: meta.requestId, ip: meta.ip });
      throw new AppError('IDENTITY_CONFLICT');
    }
    const same = await c.query('SELECT 1 FROM auth_identities WHERE user_id=$1 AND provider=$2', [userId, claim.provider]);
    if (same.rows[0]) throw new AppError('VALIDATION', 'Tài khoản đã có phương thức này. Muốn thay đổi vui lòng liên hệ quầy.');
    await c.query('INSERT INTO auth_identities(user_id, provider, subject, email, verified_at) VALUES ($1,$2,$3,$4, now())', [userId, claim.provider, claim.subject, claim.email ?? null]);
    await acceptInvitations(c, userId, storeId, claim);
    await audit(c, { storeId, actorUserId: userId, action: 'identity.linked', targetType: 'user', targetId: userId, metadata: { provider: claim.provider }, requestId: meta.requestId, ip: meta.ip });
    return { linked: true, already: false };
  });
}

export type Role = 'customer' | 'staff' | 'owner';

export async function grantedRoles(c: pg.Pool | Tx, userId: string, storeId: string): Promise<{ roles: Role[]; permissions: string[] }> {
  const r = await c.query(`SELECT role, permissions FROM store_memberships WHERE user_id=$1 AND store_id=$2 AND status='active'`, [userId, storeId]);
  const roles: Role[] = ['customer'];
  let permissions: string[] = [];
  const m = r.rows[0];
  if (m) {
    roles.push(m.role);
    permissions = m.role === 'owner' ? ALL_STAFF_PERMISSIONS : m.permissions;
  }
  return { roles, permissions };
}

export const ALL_STAFF_PERMISSIONS = ['pos.debit', 'pos.topup', 'pos.lookup', 'pos.member_create', 'pos.history_all'];
export const DEFAULT_STAFF_PERMISSIONS = ['pos.debit', 'pos.topup', 'pos.lookup', 'pos.member_create'];
