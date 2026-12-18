import { AppError } from '../errors.js';
import { parseAmount } from '../money.js';
import { maskEmail, maskPhone } from '../phone.js';
import type { Actor, Ctx } from '../context.js';
import { audit } from './audit.js';
import { activeBonusPercent, getStore, presetsOf, sideCategoriesOf } from './store.js';
import { tiersOf } from './loyalty.js';
import { bankOf, newRef, staticBankQr, transferQr } from './bank.js';
import { grantedRoles } from './accounts.js';

/** Mọi truy vấn khách đều lọc theo user_id của phiên — không nhận wallet_id từ client (T14). */
async function myWallet(ctx: Ctx, userId: string) {
  const r = await ctx.db.query(
    `SELECT w.id, w.balance, c.public_code, c.status AS card_status FROM wallets w
     LEFT JOIN cards c ON c.wallet_id=w.id AND c.status IN ('active','locked')
     WHERE w.user_id=$1 AND w.store_id=$2`,
    [userId, ctx.storeId],
  );
  if (!r.rows[0]) throw new AppError('NOT_FOUND');
  return r.rows[0];
}

async function expireStaleRequests(ctx: Ctx, walletId: string) {
  await ctx.db.query(`UPDATE topup_requests SET status='expired' WHERE wallet_id=$1 AND status='pending' AND expires_at <= now()`, [walletId]);
}

export async function getMe(ctx: Ctx, actor: Actor, csrf: string, authMethod = 'otp') {
  const u = await ctx.db.query('SELECT id, display_name, onboarded_at, terms_accepted_at, created_at FROM users WHERE id=$1', [actor.userId]);
  const ids = await ctx.db.query('SELECT provider, subject, email, verified_at FROM auth_identities WHERE user_id=$1', [actor.userId]);
  const { roles, permissions } = await grantedRoles(ctx.db, actor.userId, ctx.storeId);
  const store = await getStore(ctx.db, ctx.storeId);
  const phone = ids.rows.find((i) => i.provider === 'phone');
  const google = ids.rows.find((i) => i.provider === 'google');
  return {
    user: { id: u.rows[0].id, display_name: u.rows[0].display_name, needs_onboarding: !u.rows[0].onboarded_at, needs_password_change: authMethod === 'password_default' },
    identities: {
      phone: phone ? { masked: maskPhone(phone.subject), verified: !!phone.verified_at } : null,
      google: google ? { masked: maskEmail(google.email), verified: !!google.verified_at } : null,
    },
    roles, active_role: actor.role, permissions: actor.role === 'customer' ? [] : permissions,
    store: { name: store.name, support_phone: store.settings.support_phone, bonus_percent: activeBonusPercent(store.settings), bonus_until: store.settings.bonus_until ?? null, side_categories: sideCategoriesOf(store.settings), menu_enabled: !!store.settings.menu_enabled, bonus_min_topup: store.settings.bonus_min_topup, self_pay_enabled: store.settings.self_pay_enabled, self_pay_max: store.settings.self_pay_max ?? store.settings.debit_max, topup_min: store.settings.topup_min, topup_max: store.settings.topup_max, topup_presets: presetsOf(store.settings), tiers: tiersOf(store.settings), bank_transfer: !!bankOf(store.settings) },
    csrf_token: csrf,
  };
}

export async function completeOnboarding(ctx: Ctx, actor: Actor, body: { display_name?: unknown; accept_terms?: unknown }) {
  const name = typeof body.display_name === 'string' ? body.display_name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 1 || name.length > 60) throw new AppError('VALIDATION', 'Tên hiển thị từ 1–60 ký tự.');
  if (body.accept_terms !== true) throw new AppError('VALIDATION', 'Vui lòng đồng ý điều khoản sử dụng.');
  await ctx.db.query('UPDATE users SET display_name=$2, onboarded_at=COALESCE(onboarded_at, now()), terms_accepted_at=COALESCE(terms_accepted_at, now()) WHERE id=$1', [actor.userId, name]);
  await audit(ctx.db, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'user.onboarded', targetType: 'user', targetId: actor.userId, requestId: actor.requestId });
  return { ok: true };
}

export async function getWallet(ctx: Ctx, actor: Actor) {
  const w = await myWallet(ctx, actor.userId);
  await expireStaleRequests(ctx, w.id);
  const tx = await ctx.db.query(
    `SELECT id, code, kind, amount, balance_after, created_at, note FROM transactions WHERE wallet_id=$1 ORDER BY created_at DESC LIMIT 5`,
    [w.id],
  );
  const pend = await ctx.db.query(`SELECT id, amount, method, ref, created_at, expires_at FROM topup_requests WHERE wallet_id=$1 AND status='pending' ORDER BY created_at DESC`, [w.id]);
  return { balance: w.balance, card: { code: w.public_code, status: w.card_status }, recent: tx.rows, pending_topups: pend.rows };
}

export async function myTransactions(ctx: Ctx, actor: Actor, q: { kind?: string; page?: number }) {
  const w = await myWallet(ctx, actor.userId);
  const params: unknown[] = [w.id];
  let where = 't.wallet_id=$1';
  if (q.kind && ['TOPUP', 'DEBIT', 'REFUND', 'BONUS'].includes(q.kind)) { params.push(q.kind); where += ` AND t.kind=$2`; }
  const page = Math.max(1, Math.min(1000, Number(q.page) || 1));
  const r = await ctx.db.query(
    `SELECT t.id, t.code, t.kind, t.amount, t.balance_before, t.balance_after, t.status, t.created_at, t.note, t.reason,
            t.payment_method, o.code AS original_code, count(*) OVER() AS total
     FROM transactions t LEFT JOIN transactions o ON o.id=t.original_tx_id
     WHERE ${where} ORDER BY t.created_at DESC LIMIT 20 OFFSET ${(page - 1) * 20}`,
    params,
  );
  return { page, total: Number(r.rows[0]?.total || 0), items: r.rows.map(({ total: _t, ...x }) => x) };
}

/** Tạo yêu cầu nạp tại quầy: CHỈ là pending, không cộng tiền (T10). */
export async function createTopupRequest(ctx: Ctx, actor: Actor, body: { amount?: unknown; method?: unknown }) {
  const amount = parseAmount(body.amount);
  const w = await myWallet(ctx, actor.userId);
  if (w.card_status !== 'active') throw new AppError('CARD_LOCKED');
  const { settings } = await getStore(ctx.db, ctx.storeId);
  if (settings.topup_min && amount < settings.topup_min) throw new AppError('LIMIT_EXCEEDED', 'Số tiền nạp thấp hơn mức tối thiểu.');
  if (settings.topup_max && amount > settings.topup_max) throw new AppError('LIMIT_EXCEEDED');
  await expireStaleRequests(ctx, w.id);
  const cnt = await ctx.db.query(`SELECT count(*)::int AS n FROM topup_requests WHERE wallet_id=$1 AND status='pending'`, [w.id]);
  if (cnt.rows[0].n >= 3) throw new AppError('RATE_LIMITED', 'Bạn đang có 3 yêu cầu chờ xác nhận. Vui lòng hủy bớt.');
  const method = body.method === 'bank_qr' ? 'bank_qr' : 'counter';
  if (method === 'bank_qr' && !bankOf(settings)) throw new AppError('NOT_CONFIGURED', 'Quán chưa cài tài khoản nhận chuyển khoản. Vui lòng nạp tại quầy.');
  const ref = newRef();
  const r = await ctx.db.query(
    `INSERT INTO topup_requests(wallet_id, amount, method, ref, expires_at) VALUES ($1,$2,$3,$4, now() + interval '24 hours') RETURNING id, amount, method, ref, status, created_at, expires_at`,
    [w.id, amount, method, ref],
  );
  await audit(ctx.db, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'topup_request.created', targetType: 'topup_request', targetId: r.rows[0].id, metadata: { amount }, requestId: actor.requestId });
  const transfer = method === 'bank_qr' ? await transferQr(settings, amount, ref) : null;
  return { ...r.rows[0], card_code: w.public_code, transfer };
}

/** Mã VietQR chuyển khoản cho một yêu cầu nạp đang chờ của chính khách. */
export async function topupTransferQr(ctx: Ctx, actor: Actor, id: string) {
  const w = await myWallet(ctx, actor.userId);
  const r = await ctx.db.query(`SELECT amount, ref FROM topup_requests WHERE id::text=$1 AND wallet_id=$2 AND status='pending' AND expires_at > now()`, [id, w.id]);
  if (!r.rows[0]) throw new AppError('REQUEST_NOT_PENDING');
  const { settings } = await getStore(ctx.db, ctx.storeId);
  const t = await transferQr(settings, Number(r.rows[0].amount), r.rows[0].ref);
  if (!t) throw new AppError('NOT_CONFIGURED', 'Quán chưa cài tài khoản nhận chuyển khoản.');
  return t;
}

export async function cancelTopupRequest(ctx: Ctx, actor: Actor, id: string) {
  const w = await myWallet(ctx, actor.userId);
  const r = await ctx.db.query(`UPDATE topup_requests SET status='cancelled' WHERE id=$1 AND wallet_id=$2 AND status='pending' RETURNING id`, [id, w.id]);
  if (!r.rows[0]) throw new AppError('REQUEST_NOT_PENDING');
  return { ok: true };
}

/** Mã QR chuyển khoản của quán (khách tự nhập số tiền). Nội dung gợi ý: mã thẻ của khách. */
export async function myBankQr(ctx: Ctx, actor: Actor) {
  const w = await myWallet(ctx, actor.userId);
  const { settings } = await getStore(ctx.db, ctx.storeId);
  const q = await staticBankQr(settings, `LAM ${w.public_code}`);
  if (!q) throw new AppError('NOT_CONFIGURED', 'Quán chưa cài tài khoản nhận chuyển khoản.');
  return q;
}
