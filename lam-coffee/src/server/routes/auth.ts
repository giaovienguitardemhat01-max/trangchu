import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Ctx } from '../context.js';
import { AppError } from '../errors.js';
import { normalizePhone } from '../phone.js';
import { startOtp, verifyOtp } from '../auth/otp.js';
import { createSession, revokeSession, COOKIE } from '../auth/sessions.js';
import { linkIdentity, loginWithIdentity, grantedRoles, type IdentityClaim } from '../services/accounts.js';
import { googleCallback, googleDevMockCallback, googleEnabled, googleStart } from '../auth/google.js';
import { audit } from '../services/audit.js';
import { activeBonusPercent, getStore, presetsOf } from '../services/store.js';
import { missionsOf, missionText, tiersOf } from '../services/loyalty.js';
import { body, need, setSessionCookie } from './util.js';

const REAUTH_WINDOW_MS = 15 * 60_000;

export function registerAuthRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/auth/config', async () => {
    const store = await getStore(ctx.db, ctx.storeId);
    return {
    store_name: store.name, support_phone: store.settings.support_phone,
    bonus_percent: activeBonusPercent(store.settings), bonus_until: store.settings.bonus_until ?? null, bonus_min_topup: store.settings.bonus_min_topup, self_pay_enabled: store.settings.self_pay_enabled,
    topup_min: store.settings.topup_min, topup_presets: presetsOf(store.settings), tiers: tiersOf(store.settings),
    menu_enabled: !!store.settings.menu_enabled,
    missions: missionsOf(store.settings).filter((m) => m.enabled && (m.key !== 'combo_month' || store.settings.menu_enabled)).map((m) => ({ key: m.key, reward: m.reward, ...missionText(m) })),
    google: !!googleEnabled(ctx), google_mode: googleEnabled(ctx) || null,
    otp_provider: ctx.otp.name, env: ctx.cfg.env, dev: ctx.cfg.env !== 'production',
    password_login: true, otp_login: ctx.cfg.otpLogin,
  };
  });

  async function finishLogin(req: FastifyRequest, reply: FastifyReply, claim: IdentityClaim) {
    const { userId, isNew } = await loginWithIdentity(ctx.db, ctx.storeId, claim, { requestId: req.id, ip: req.ip });
    const { token, maxAgeSec } = await createSession(ctx.db, ctx.cfg, ctx.storeId, userId, { ip: req.ip, ua: req.headers['user-agent'], method: claim.provider === 'google' ? 'google' : 'otp' });
    setSessionCookie(ctx, reply, token, maxAgeSec);
    await audit(ctx.db, { storeId: ctx.storeId, actorUserId: userId, action: 'auth.login', requestId: req.id, ip: req.ip, metadata: { provider: claim.provider } });
    return { userId, isNew };
  }

  function requireRecentAuth(req: FastifyRequest) {
    const s = req.session;
    if (!s) throw new AppError('AUTH_REQUIRED');
    if (Date.now() - new Date(s.created_at).getTime() > REAUTH_WINDOW_MS) {
      throw new AppError('AUTH_EXPIRED', 'Vì bảo mật, vui lòng đăng xuất và đăng nhập lại trước khi liên kết phương thức mới.');
    }
  }

  app.post('/api/auth/phone/start', async (req) => {
    const b = body(req);
    const purpose = b.purpose === 'link' ? 'link' : 'login';
    if (purpose === 'link') requireRecentAuth(req);
    const phone = normalizePhone(b.phone);
    return startOtp(ctx, phone, req.ip, purpose);
  });

  app.post('/api/auth/phone/verify', async (req, reply) => {
    const b = body(req);
    const purpose = b.purpose === 'link' ? 'link' : 'login';
    if (purpose === 'link') requireRecentAuth(req);
    const phone = await verifyOtp(ctx, String(b.challenge_id || ''), String(b.code || ''), purpose);
    const claim: IdentityClaim = { provider: 'phone', subject: phone };
    if (purpose === 'link') {
      const a = need(req);
      return linkIdentity(ctx.db, ctx.storeId, a.userId, claim, { requestId: req.id, ip: req.ip });
    }
    if (req.session) await revokeSession(ctx.db, req.session.id);
    const r = await finishLogin(req, reply, claim);
    return { ok: true, is_new: r.isNew };
  });

  app.get('/api/auth/google/start', async (req, reply) => {
    const purpose = (req.query as { purpose?: string }).purpose === 'link' ? 'link' : 'login';
    if (purpose === 'link') requireRecentAuth(req);
    const url = await googleStart(ctx, purpose, purpose === 'link' ? req.actor?.userId : undefined);
    return reply.redirect(url);
  });

  async function handleGoogleResult(req: FastifyRequest, reply: FastifyReply, r: { claim: IdentityClaim; purpose: 'login' | 'link'; linkUserId: string | null }) {
    if (r.purpose === 'link') {
      if (!req.actor || req.actor.userId !== r.linkUserId) throw new AppError('FORBIDDEN');
      try {
        await linkIdentity(ctx.db, ctx.storeId, req.actor.userId, r.claim, { requestId: req.id, ip: req.ip });
        return reply.redirect('/app/profile?linked=google');
      } catch (e) {
        if (e instanceof AppError) return reply.redirect('/app/profile?link_error=' + e.code);
        throw e;
      }
    }
    if (req.session) await revokeSession(ctx.db, req.session.id);
    await finishLogin(req, reply, r.claim);
    return reply.redirect('/');
  }

  app.get('/api/auth/google/callback', async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string };
    if (q.error || !q.code || !q.state) return reply.redirect('/login?error=google');
    try {
      return await handleGoogleResult(req, reply, await googleCallback(ctx, q.code, q.state));
    } catch (e) {
      req.log.warn({ code: (e as AppError).code }, 'google callback failed');
      return reply.redirect('/login?error=google');
    }
  });

  // ----- CHỈ dev/test: trang giả lập màn hình chọn tài khoản Google -----
  app.get('/api/auth/google/dev-mock', async (req, reply) => {
    if (googleEnabled(ctx) !== 'dev_mock') throw new AppError('NOT_FOUND');
    const state = String((req.query as { state?: string }).state || '').replace(/[^A-Za-z0-9_-]/g, '');
    return reply.type('text/html').send(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Google (giả lập dev)</title><link rel="stylesheet" href="/css/style.css"><body><div class="loginright"><div class="loginbox panel">
<span class="eyebrow">Môi trường phát triển</span><h2>Giả lập đăng nhập Google</h2><p class="sub">Không kết nối Google thật. Bị tắt ở production.</p>
<form method="post" action="/api/auth/google/dev-mock"><input type="hidden" name="state" value="${state}">
<div class="field"><label for="email">Email Google</label><input id="email" name="email" type="email" required placeholder="ban@gmail.com"></div>
<div class="field"><label for="name">Tên hiển thị</label><input id="name" name="name" placeholder="Tên của bạn"></div>
<button class="btn full" type="submit">Tiếp tục</button></form></div></div></body></html>`);
  });
  app.post('/api/auth/google/dev-mock', async (req, reply) => {
    if (googleEnabled(ctx) !== 'dev_mock') throw new AppError('NOT_FOUND');
    const b = body(req);
    const r = await googleDevMockCallback(ctx, String(b.state || ''), String(b.email || ''), String(b.name || ''));
    return handleGoogleResult(req, reply, r);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    if (req.session) {
      await revokeSession(ctx.db, req.session.id);
      await audit(ctx.db, { storeId: ctx.storeId, actorUserId: req.session.user_id, action: 'auth.logout', requestId: req.id });
    }
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  /** Đổi ngữ cảnh vai trò: chỉ trong các vai trò đã được cấp ở server (T02). */
  app.post('/api/auth/role', async (req) => {
    const a = need(req);
    const role = body(req).role;
    const { roles } = await grantedRoles(ctx.db, a.userId, ctx.storeId);
    if (typeof role !== 'string' || !roles.includes(role as never)) {
      await audit(ctx.db, { storeId: ctx.storeId, actorUserId: a.userId, action: 'auth.role_denied', requestId: req.id, ip: req.ip, metadata: { requested: String(role).slice(0, 20) } });
      throw new AppError('FORBIDDEN');
    }
    await ctx.db.query('UPDATE sessions SET active_role=$2 WHERE id=$1', [a.sessionId, role]);
    return { active_role: role };
  });
}
