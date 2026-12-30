import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import { AppError } from '../errors.js';
import { maskPhone, normalizePhone } from '../phone.js';
import { withTx } from '../db.js';
import { createSession, revokeUserSessions } from '../auth/sessions.js';
import { hashPassword, isDefaultPassword, validateNewPassword, verifyHash } from '../auth/password.js';
import { loginWithIdentity } from '../services/accounts.js';
import { requireOwner } from '../services/admin.js';
import { audit } from '../services/audit.js';
import { body, need, setSessionCookie } from './util.js';

const GENERIC = 'Số điện thoại hoặc mật khẩu không đúng.';

export function registerPasswordRoutes(app: FastifyInstance, ctx: Ctx) {
  /**
   * Đăng nhập SĐT + mật khẩu. Mật khẩu mặc định = số điện thoại; đăng nhập bằng mật khẩu mặc định
   * tạo phiên 'password_default' — server chặn mọi thao tác cho tới khi đổi mật khẩu.
   * SĐT chưa có tài khoản + mật khẩu mặc định => tạo tài khoản khách mới (thẻ số dư 0).
   */
  app.post('/api/auth/password/login', async (req, reply) => {
    const b = body(req);
    let phone: string;
    try { phone = normalizePhone(b.phone); } catch { throw new AppError('AUTH_INVALID', 'Số điện thoại không hợp lệ.'); }
    const pw = typeof b.password === 'string' ? b.password : '';
    ctx.limits.pwIp.check('ip:' + req.ip);
    ctx.limits.pwPhone.check('phone:' + phone);
    const r = await ctx.db.query(
      `SELECT u.id, u.password_hash, u.status FROM auth_identities i JOIN users u ON u.id=i.user_id WHERE i.provider='phone' AND i.subject=$1`,
      [phone],
    );
    const u = r.rows[0];
    let method: 'password' | 'password_default' | null = null;
    if (u && u.status === 'active') {
      if (u.password_hash) method = (await verifyHash(pw, u.password_hash)) ? 'password' : null;
      else method = isDefaultPassword(pw, phone) ? 'password_default' : null;
    } else if (!u && isDefaultPassword(pw, phone)) {
      method = 'password_default';
    }
    if (!method) {
      ctx.limits.pwIp.fail('ip:' + req.ip);
      ctx.limits.pwPhone.fail('phone:' + phone);
      await audit(ctx.db, { storeId: ctx.storeId, actorUserId: u?.id ?? null, action: 'auth.password_failed', ip: req.ip, requestId: req.id });
      throw new AppError('AUTH_INVALID', GENERIC);
    }
    ctx.limits.pwPhone.clear('phone:' + phone);
    // Tài khoản cũ: chỉ lấy userId. SĐT mới: tạo tài khoản + ví + thẻ (SĐT chưa xác minh bằng OTP).
    const { userId, isNew } = await loginWithIdentity(ctx.db, ctx.storeId, { provider: 'phone', subject: phone, verified: false }, { requestId: req.id, ip: req.ip });
    const { token, maxAgeSec } = await createSession(ctx.db, ctx.cfg, ctx.storeId, userId, { ip: req.ip, ua: req.headers['user-agent'], method });
    setSessionCookie(ctx, reply, token, maxAgeSec);
    await audit(ctx.db, { storeId: ctx.storeId, actorUserId: userId, action: 'auth.login', requestId: req.id, ip: req.ip, metadata: { provider: method } });
    return { ok: true, is_new: isNew, must_change_password: method === 'password_default' };
  });

  /** Đổi mật khẩu (bắt buộc sau khi đăng nhập bằng mật khẩu mặc định). Hủy các phiên khác. */
  app.post('/api/me/password', async (req) => {
    const a = need(req);
    const b = body(req);
    const r = await ctx.db.query(
      `SELECT u.password_hash, (SELECT subject FROM auth_identities WHERE user_id=u.id AND provider='phone') AS phone FROM users u WHERE u.id=$1`,
      [a.userId],
    );
    const { password_hash, phone } = r.rows[0];
    const cur = typeof b.current_password === 'string' ? b.current_password : '';
    // Phiên vừa đăng nhập bằng mật khẩu mặc định đã chứng minh mật khẩu hiện tại.
    const ok = req.session?.auth_method === 'password_default' || (password_hash ? await verifyHash(cur, password_hash) : !!phone && isDefaultPassword(cur, phone));
    if (!ok) {
      ctx.limits.pwPhone.check('chg:' + a.userId);
      ctx.limits.pwPhone.fail('chg:' + a.userId);
      throw new AppError('VALIDATION', 'Mật khẩu hiện tại không đúng.');
    }
    const next = validateNewPassword(b.new_password, phone);
    const hash = await hashPassword(next);
    await withTx(ctx.db, async (c) => {
      await c.query('UPDATE users SET password_hash=$2, must_change_password=false, password_updated_at=now() WHERE id=$1', [a.userId, hash]);
      await c.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2 AND revoked_at IS NULL', [a.userId, a.sessionId]);
      await c.query(`UPDATE sessions SET auth_method='password' WHERE id=$1`, [a.sessionId]);
      await audit(c, { storeId: ctx.storeId, actorUserId: a.userId, action: 'auth.password_changed', targetType: 'user', targetId: a.userId, requestId: a.requestId, ip: a.ip });
    });
    return { ok: true };
  });

  /** Quên mật khẩu: tạo yêu cầu cho chủ quán. Luôn trả lời giống nhau (không tiết lộ SĐT có tài khoản hay không). */
  app.post('/api/auth/password/forgot', async (req) => {
    const b = body(req);
    ctx.limits.forgotIp.check('ip:' + req.ip);
    const phone = normalizePhone(b.phone);
    const note = typeof b.note === 'string' ? b.note.trim().slice(0, 200) : null;
    const recent = await ctx.db.query(`SELECT count(*)::int n FROM password_reset_requests WHERE phone=$1 AND created_at > now() - interval '1 day'`, [phone]);
    if (recent.rows[0].n < 3) {
      const u = await ctx.db.query(`SELECT user_id FROM auth_identities WHERE provider='phone' AND subject=$1`, [phone]);
      const ins = await ctx.db.query(
        `INSERT INTO password_reset_requests(store_id, user_id, phone, note, ip) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [ctx.storeId, u.rows[0]?.user_id ?? null, phone, note || null, req.ip],
      );
      await audit(ctx.db, { storeId: ctx.storeId, actorUserId: u.rows[0]?.user_id ?? null, action: 'auth.password_reset_requested', targetType: 'password_reset', targetId: ins.rows[0].id, ip: req.ip, requestId: req.id });
    }
    return { ok: true, message: 'Đã gửi yêu cầu. Vui lòng liên hệ quầy để xác minh; sau khi quán đặt lại, mật khẩu sẽ là số điện thoại của bạn.' };
  });

  // ---------- Chủ quán ----------
  app.get('/api/admin/password-resets', async (req) => {
    const a = need(req);
    requireOwner(a);
    const r = await ctx.db.query(
      `SELECT p.id, p.phone, p.note, p.created_at, p.user_id, u.display_name,
              (SELECT c.public_code FROM wallets w JOIN cards c ON c.wallet_id=w.id AND c.status IN ('active','locked') WHERE w.user_id=p.user_id AND w.store_id=p.store_id) AS card_code
       FROM password_reset_requests p LEFT JOIN users u ON u.id=p.user_id
       WHERE p.store_id=$1 AND p.status='pending' ORDER BY p.created_at`,
      [ctx.storeId],
    );
    return { items: r.rows.map((x) => ({ id: x.id, phone_masked: maskPhone(x.phone), note: x.note, created_at: x.created_at, display_name: x.display_name, card_code: x.card_code, has_account: !!x.user_id })) };
  });

  async function resetUserPassword(userId: string, actorId: string, requestId: string, via: string) {
    await withTx(ctx.db, async (c) => {
      const m = await c.query(`SELECT role FROM store_memberships WHERE user_id=$1 AND store_id=$2 AND status='active'`, [userId, ctx.storeId]);
      if (m.rows[0]?.role === 'owner' && userId !== actorId) throw new AppError('FORBIDDEN', 'Không đặt lại mật khẩu của chủ cửa hàng khác tại đây.');
      await c.query('UPDATE users SET password_hash=NULL, must_change_password=true, password_updated_at=now() WHERE id=$1', [userId]);
      await revokeUserSessions(c, userId);
      await audit(c, { storeId: ctx.storeId, actorUserId: actorId, action: 'auth.password_reset', targetType: 'user', targetId: userId, requestId, metadata: { via } });
    });
  }

  app.post('/api/admin/password-resets/:id', async (req) => {
    const a = need(req);
    requireOwner(a);
    const id = (req.params as { id: string }).id;
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND');
    const action = body(req).action;
    if (action !== 'reset' && action !== 'reject') throw new AppError('VALIDATION');
    const r = await ctx.db.query(`SELECT * FROM password_reset_requests WHERE id=$1 AND store_id=$2 AND status='pending'`, [id, ctx.storeId]);
    const p = r.rows[0];
    if (!p) throw new AppError('NOT_FOUND', 'Yêu cầu không còn chờ xử lý.');
    if (action === 'reset') {
      if (!p.user_id) throw new AppError('NOT_FOUND', 'Số điện thoại này chưa có tài khoản. Hãy từ chối yêu cầu.');
      await resetUserPassword(p.user_id, a.userId, a.requestId, 'request');
    }
    await ctx.db.query(`UPDATE password_reset_requests SET status=$2, resolved_by=$3, resolved_at=now() WHERE id=$1`, [id, action === 'reset' ? 'resolved' : 'rejected', a.userId]);
    if (action === 'reject') await audit(ctx.db, { storeId: ctx.storeId, actorUserId: a.userId, action: 'auth.password_reset_rejected', targetType: 'password_reset', targetId: id, requestId: a.requestId });
    return { ok: true };
  });

  /** Chủ quán đặt lại mật khẩu của thu ngân (mật khẩu về = SĐT, đăng xuất mọi phiên). */
  app.post('/api/admin/staff/:id/reset-password', async (req) => {
    const a = need(req);
    requireOwner(a);
    const id = (req.params as { id: string }).id;
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND');
    const r = await ctx.db.query(`SELECT user_id, role FROM store_memberships WHERE id=$1 AND store_id=$2`, [id, ctx.storeId]);
    if (!r.rows[0] || r.rows[0].role !== 'staff') throw new AppError('NOT_FOUND');
    await resetUserPassword(r.rows[0].user_id, a.userId, a.requestId, 'staff');
    return { ok: true };
  });

  /** Chủ quán đặt lại mật khẩu trực tiếp từ màn hình chi tiết thành viên. */
  app.post('/api/admin/members/:id/reset-password', async (req) => {
    const a = need(req);
    requireOwner(a);
    const id = (req.params as { id: string }).id;
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND');
    const r = await ctx.db.query(`SELECT w.user_id FROM cards c JOIN wallets w ON w.id=c.wallet_id WHERE c.id=$1 AND w.store_id=$2`, [id, ctx.storeId]);
    if (!r.rows[0]) throw new AppError('NOT_FOUND');
    await resetUserPassword(r.rows[0].user_id, a.userId, a.requestId, 'member_detail');
    await ctx.db.query(`UPDATE password_reset_requests SET status='resolved', resolved_by=$2, resolved_at=now() WHERE user_id=$1 AND status='pending'`, [r.rows[0].user_id, a.userId]);
    return { ok: true };
  });
}
