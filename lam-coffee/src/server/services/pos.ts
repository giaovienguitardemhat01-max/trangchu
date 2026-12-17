import { withTx, type Tx } from '../db.js';
import { requestHash, safeEqual, sha256 } from '../crypto.js';
import { AppError } from '../errors.js';
import { parseAmount } from '../money.js';
import { maskPhone, normalizePhone } from '../phone.js';
import { ensureWallet } from './accounts.js';
import type { Actor, Ctx } from '../context.js';
import { audit } from './audit.js';
import { getStore } from './store.js';
import { awardMissions, lockVoucher, markVoucherUsed, topupBonus, totalTopup, walletTier, walletVouchers } from './loyalty.js';
import { QR_PREFIX } from './qr.js';
import { normalizeOrder, orderSummary, priceOrder } from './menu.js';
import { getReceipt, postTransaction, publicReceipt, runIdempotent, validateIdempotencyKey } from './ledger.js';

export function requirePerm(actor: Actor, perm: string) {
  if (actor.role !== 'staff' && actor.role !== 'owner') throw new AppError('FORBIDDEN');
  if (!actor.permissions.includes(perm)) throw new AppError('FORBIDDEN');
}

async function createCheckout(c: Tx, ctx: Ctx, actor: Actor, cardId: string, method: 'qr' | 'manual' | 'manual_verified', qrId: string | null) {
  const r = await c.query(
    `INSERT INTO checkout_sessions(store_id, staff_id, card_id, qr_session_id, method, debit_allowed, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(secs => $7)) RETURNING id`,
    [ctx.storeId, actor.userId, cardId, qrId, method, method !== 'manual', ctx.cfg.checkoutTtlSeconds],
  );
  return r.rows[0].id as string;
}

/** Thông tin tối thiểu về thẻ cho quầy (không lộ SĐT đầy đủ/email). */
export async function checkoutView(ctx: Ctx, actor: Actor, checkoutId: string) {
  const r = await ctx.db.query(
    `SELECT cs.id, cs.method, cs.debit_allowed, cs.expires_at, cs.consumed_at, cs.staff_id,
            c.public_code, c.status AS card_status, w.balance, w.id AS wallet_id, u.display_name,
            (SELECT subject FROM auth_identities i WHERE i.user_id=u.id AND i.provider='phone' LIMIT 1) AS phone
     FROM checkout_sessions cs JOIN cards c ON c.id=cs.card_id JOIN wallets w ON w.id=c.wallet_id JOIN users u ON u.id=w.user_id
     WHERE cs.id=$1 AND cs.store_id=$2`,
    [checkoutId, ctx.storeId],
  );
  const x = r.rows[0];
  if (!x || x.staff_id !== actor.userId) throw new AppError('NOT_FOUND');
  const pend = await ctx.db.query(
    `SELECT id, amount, created_at FROM topup_requests WHERE wallet_id=$1 AND status='pending' AND expires_at > now() ORDER BY created_at`,
    [x.wallet_id],
  );
  const { settings } = await getStore(ctx.db, ctx.storeId);
  const tier = await walletTier(ctx.db, settings, x.wallet_id);
  return {
    tier: { name: tier.name, level: tier.level, extra_percent: tier.extra_percent, total_topup: tier.total_topup },
    vouchers: await walletVouchers(ctx.db, x.wallet_id),
    checkout_id: x.id, method: x.method, debit_allowed: x.debit_allowed, expires_at: x.expires_at, consumed: !!x.consumed_at,
    card: { code: x.public_code, status: x.card_status },
    customer: { display_name: x.display_name, phone_masked: maskPhone(x.phone) },
    balance: x.balance,
    pending_topups: pend.rows,
  };
}

/** Quét QR: xác minh token, tiêu thụ QR, tạo phiên checkout. Chưa đổi số dư. */
export async function scanQr(ctx: Ctx, actor: Actor, payload: unknown) {
  if (!actor.permissions.some((p) => p === 'pos.debit' || p === 'pos.topup' || p === 'pos.lookup')) throw new AppError('FORBIDDEN');
  if (typeof payload !== 'string' || !payload.startsWith(QR_PREFIX) || payload.length > 200) throw new AppError('QR_INVALID');
  const hash = sha256(payload.slice(QR_PREFIX.length));
  const checkoutId = await withTx(ctx.db, async (c) => {
    const q = await c.query(
      `SELECT q.id, q.card_id, q.expires_at, q.consumed_at FROM qr_sessions q JOIN cards cd ON cd.id=q.card_id
       JOIN wallets w ON w.id=cd.wallet_id WHERE q.token_hash=$1 AND w.store_id=$2 FOR UPDATE OF q`,
      [hash, ctx.storeId],
    );
    const row = q.rows[0];
    if (!row || row.consumed_at) throw new AppError('QR_INVALID');
    if (new Date(row.expires_at) < new Date()) throw new AppError('QR_EXPIRED');
    await c.query('UPDATE qr_sessions SET consumed_at=now() WHERE id=$1', [row.id]);
    const id = await createCheckout(c, ctx, actor, row.card_id, 'qr', row.id);
    await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'pos.scan', targetType: 'card', targetId: row.card_id, requestId: actor.requestId, ip: actor.ip });
    return id;
  });
  return checkoutView(ctx, actor, checkoutId);
}

/**
 * Tra cứu bằng mã thẻ. Không có mã xác nhận 6 số: chỉ xem/nạp (không được trừ tiền).
 * Có mã 6 số đang hiển thị trên màn hình QR của khách: được trừ tiền.
 */
export async function lookupCard(ctx: Ctx, actor: Actor, cardCode: unknown, shortCode: unknown) {
  requirePerm(actor, 'pos.lookup');
  ctx.limits.lookupStaff.check('lookup:' + actor.userId);
  // Tra theo MÃ THẺ (LC…) hoặc SỐ ĐIỆN THOẠI của khách.
  const raw = typeof cardCode === 'string' ? cardCode.trim() : '';
  const code = raw.toUpperCase().replace(/\s/g, '');
  let card;
  if (/^LC[0-9A-Z]{6,10}$/.test(code)) {
    card = await ctx.db.query(
      `SELECT c.id FROM cards c JOIN wallets w ON w.id=c.wallet_id WHERE c.public_code=$1 AND w.store_id=$2 AND c.status IN ('active','locked')`,
      [code, ctx.storeId],
    );
  } else {
    let phone: string;
    try { phone = normalizePhone(raw); } catch { throw new AppError('VALIDATION', 'Nhập số điện thoại hoặc mã thẻ (LC…) của khách.'); }
    card = await ctx.db.query(
      `SELECT c.id FROM auth_identities i JOIN wallets w ON w.user_id=i.user_id AND w.store_id=$2
       JOIN cards c ON c.wallet_id=w.id AND c.status IN ('active','locked') WHERE i.provider='phone' AND i.subject=$1`,
      [phone, ctx.storeId],
    );
  }
  if (!card.rows[0]) throw new AppError('NOT_FOUND', 'Không tìm thấy thẻ. Kiểm tra lại số điện thoại / mã thẻ, hoặc tạo thẻ mới.');
  const cardId = card.rows[0].id as string;
  const sc = typeof shortCode === 'string' ? shortCode.trim() : '';
  const checkoutId = await withTx(ctx.db, async (c) => {
    let method: 'manual' | 'manual_verified' = 'manual';
    let qrId: string | null = null;
    if (sc) {
      ctx.limits.manualCodeCard.check('card:' + cardId);
      const q = await c.query(
        `SELECT id, short_code_hash FROM qr_sessions WHERE card_id=$1 AND consumed_at IS NULL AND expires_at > now()
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [cardId],
      );
      const row = q.rows[0];
      if (!/^\d{6}$/.test(sc) || !row || !safeEqual(row.short_code_hash, sha256(row.id + ':' + sc))) {
        await audit(ctx.db, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'pos.manual_code_failed', targetType: 'card', targetId: cardId, requestId: actor.requestId, ip: actor.ip });
        throw new AppError('QR_INVALID', 'Mã xác nhận không đúng hoặc đã hết hạn. Nhờ khách mở lại màn hình QR.');
      }
      await c.query('UPDATE qr_sessions SET consumed_at=now() WHERE id=$1', [row.id]);
      method = 'manual_verified';
      qrId = row.id;
    }
    const id = await createCheckout(c, ctx, actor, cardId, method, qrId);
    await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'pos.lookup', targetType: 'card', targetId: cardId, requestId: actor.requestId, ip: actor.ip, metadata: { method } });
    return id;
  });
  return checkoutView(ctx, actor, checkoutId);
}

interface CommitBody {
  checkout_id?: unknown; kind?: unknown; amount?: unknown; payment_method?: unknown;
  external_reference?: unknown; note?: unknown; topup_request_id?: unknown; items?: unknown; voucher_id?: unknown;
}

function normalizeCommit(b: CommitBody) {
  if (b.kind !== 'DEBIT' && b.kind !== 'TOPUP') throw new AppError('VALIDATION', 'Loại giao dịch không hợp lệ.');
  const kind: 'DEBIT' | 'TOPUP' = b.kind;
  if (typeof b.checkout_id !== 'string' || !/^[0-9a-f-]{36}$/.test(b.checkout_id)) throw new AppError('VALIDATION', 'Thiếu phiên quét thẻ.');
  const amount = parseAmount(b.amount);
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  let payment_method: 'cash' | 'bank_transfer_verified' | null = null;
  if (kind === 'TOPUP') {
    if (b.payment_method !== 'cash' && b.payment_method !== 'bank_transfer_verified') throw new AppError('VALIDATION', 'Chọn phương thức nhận tiền.');
    payment_method = b.payment_method;
  }
  const topup_request_id = kind === 'TOPUP' && typeof b.topup_request_id === 'string' && /^[0-9a-f-]{36}$/.test(b.topup_request_id) ? b.topup_request_id : null;
  const items = kind === 'DEBIT' ? normalizeOrder(b.items) : null;
  const voucher_id = kind === 'DEBIT' && typeof b.voucher_id === 'string' && /^[0-9a-f-]{36}$/.test(b.voucher_id) ? b.voucher_id : null;
  return { checkout_id: b.checkout_id, kind, amount, payment_method, external_reference: str(b.external_reference, 80), note: str(b.note, 200), topup_request_id, items, voucher_id };
}

async function loadCheckoutForUpdate(c: Tx, ctx: Ctx, actor: Actor, checkoutId: string) {
  const r = await c.query(
    `SELECT cs.*, cd.wallet_id, cd.status AS card_status FROM checkout_sessions cs JOIN cards cd ON cd.id=cs.card_id
     WHERE cs.id=$1 AND cs.store_id=$2 FOR UPDATE OF cs`,
    [checkoutId, ctx.storeId],
  );
  const cs = r.rows[0];
  if (!cs || cs.staff_id !== actor.userId) throw new AppError('NOT_FOUND');
  if (cs.consumed_at) throw new AppError('CHECKOUT_CONSUMED');
  if (new Date(cs.expires_at) < new Date()) throw new AppError('CHECKOUT_EXPIRED');
  // Khóa thẻ để chặn đua với thao tác khóa thẻ của chủ quán (T22).
  const card = await c.query('SELECT status FROM cards WHERE id=$1 FOR SHARE', [cs.card_id]);
  if (card.rows[0].status !== 'active') throw new AppError('CARD_LOCKED');
  return cs;
}

async function checkLimits(c: Tx, ctx: Ctx, kind: 'DEBIT' | 'TOPUP', amount: number) {
  const { settings } = await getStore(c, ctx.storeId);
  if (kind === 'DEBIT' && settings.debit_max && amount > settings.debit_max) throw new AppError('LIMIT_EXCEEDED');
  if (kind === 'TOPUP' && settings.topup_max && amount > settings.topup_max) throw new AppError('LIMIT_EXCEEDED');
  if (kind === 'TOPUP' && settings.topup_min && amount < settings.topup_min) throw new AppError('LIMIT_EXCEEDED', 'Số tiền nạp thấp hơn mức tối thiểu đã cấu hình.');
}

/** Xem trước: kiểm tra mọi điều kiện nhưng không ghi gì. */
export async function previewTx(ctx: Ctx, actor: Actor, body: CommitBody) {
  const b = normalizeCommit(body);
  requirePerm(actor, b.kind === 'DEBIT' ? 'pos.debit' : 'pos.topup');
  return withTx(ctx.db, async (c) => {
    const cs = await loadCheckoutForUpdate(c, ctx, actor, b.checkout_id);
    if (b.kind === 'DEBIT' && !cs.debit_allowed) throw new AppError('VERIFICATION_REQUIRED');
    await checkLimits(c, ctx, b.kind, b.amount);
    const vc = b.voucher_id ? await lockVoucher(c, cs.wallet_id, b.voucher_id, b.amount) : null;
    const lines = b.items ? await priceOrder(c, ctx.storeId, b.items, vc ? vc.gross : b.amount) : null;
    const w = await c.query('SELECT balance FROM wallets WHERE id=$1', [cs.wallet_id]);
    const before = w.rows[0].balance as number;
    const after = b.kind === 'DEBIT' ? before - b.amount : before + b.amount;
    if (after < 0) throw new AppError('INSUFFICIENT_BALANCE', undefined, { balance: before });
    const tb = b.kind === 'TOPUP' ? topupBonus((await getStore(c, ctx.storeId)).settings, b.amount, await totalTopup(c, cs.wallet_id)) : null;
    const bonus = tb ? tb.amount : 0;
    return { kind: b.kind, amount: b.amount, bonus, bonus_percent: tb?.percent ?? 0, tier_after: tb ? tb.tier.name : null, balance_before: before, balance_after: after + bonus, items: lines, discount: vc?.value ?? null, gross: vc?.gross ?? null };
  });
}

/** Ghi giao dịch tại quầy: atomic, idempotent, kiểm tra lại toàn bộ ở server. */
export async function commitTx(ctx: Ctx, actor: Actor, idemKey: unknown, body: CommitBody) {
  const key = validateIdempotencyKey(idemKey);
  const b = normalizeCommit(body);
  requirePerm(actor, b.kind === 'DEBIT' ? 'pos.debit' : 'pos.topup');
  const hash = requestHash(b);
  return runIdempotent(ctx.db, actor.userId, key, hash, () =>
    withTx(ctx.db, async (c) => {
      const cs = await loadCheckoutForUpdate(c, ctx, actor, b.checkout_id);
      if (b.kind === 'DEBIT' && !cs.debit_allowed) throw new AppError('VERIFICATION_REQUIRED');
      await checkLimits(c, ctx, b.kind, b.amount);
      if (b.topup_request_id) {
        const tr = await c.query('SELECT * FROM topup_requests WHERE id=$1 FOR UPDATE', [b.topup_request_id]);
        const req = tr.rows[0];
        if (!req || req.wallet_id !== cs.wallet_id) throw new AppError('NOT_FOUND');
        if (req.status !== 'pending' || new Date(req.expires_at) < new Date()) throw new AppError('REQUEST_NOT_PENDING');
        if (req.amount !== b.amount) throw new AppError('VALIDATION', 'Số tiền không khớp yêu cầu nạp của khách.');
      }
      const vc = b.voucher_id ? await lockVoucher(c, cs.wallet_id, b.voucher_id, b.amount) : null;
      const lines = b.items ? await priceOrder(c, ctx.storeId, b.items, vc ? vc.gross : b.amount) : null;
      const topupBefore = b.kind === 'TOPUP' ? await totalTopup(c, cs.wallet_id) : 0;
      const txId = await postTransaction(c, {
        storeId: ctx.storeId, walletId: cs.wallet_id, cardId: cs.card_id, actorUserId: actor.userId, kind: b.kind, amount: b.amount,
        idempotencyKey: key, requestHash: hash, paymentMethod: b.payment_method, externalReference: b.external_reference,
        note: [b.note ?? (lines ? orderSummary(lines) : null), vc ? `Voucher −${vc.value}` : null].filter(Boolean).join(' · ').slice(0, 200) || null, items: lines, voucherId: vc?.id ?? null, discount: vc?.value ?? null, topupRequestId: b.topup_request_id, checkoutId: cs.id, requestId: actor.requestId, ip: actor.ip,
      });
      // Khuyến mãi tặng % khi nạp: giao dịch BONUS riêng, cùng DB transaction, liên kết giao dịch nạp.
      if (b.kind === 'TOPUP') {
        const { settings } = await getStore(c, ctx.storeId);
        const tb = topupBonus(settings, b.amount, topupBefore);
        if (tb.amount > 0) {
          const why = tb.tier.extra_percent ? `Tặng ${tb.percent}% khi nạp (${tb.base_percent}% ưu đãi + ${tb.tier.extra_percent}% hạng ${tb.tier.name})` : `Tặng ${tb.percent}% khi nạp`;
          await postTransaction(c, {
            storeId: ctx.storeId, walletId: cs.wallet_id, cardId: cs.card_id, actorUserId: actor.userId, kind: 'BONUS', amount: tb.amount,
            idempotencyKey: key + ':bonus', requestHash: hash, originalTxId: txId, note: why,
            requestId: actor.requestId, ip: actor.ip,
          });
        }
      }
      if (vc) await markVoucherUsed(c, vc.id, txId);
      if (b.kind === 'DEBIT') await awardMissions(c, { storeId: ctx.storeId, walletId: cs.wallet_id, cardId: cs.card_id, actorUserId: actor.userId, debitTxId: txId, idempotencyKey: key, requestHash: hash, requestId: actor.requestId, ip: actor.ip });
      await c.query('UPDATE checkout_sessions SET consumed_at=now() WHERE id=$1', [cs.id]);
      if (b.topup_request_id) await c.query(`UPDATE topup_requests SET status='confirmed', confirmed_tx_id=$2 WHERE id=$1`, [b.topup_request_id, txId]);
      return txId;
    }),
  );
}

/** Kiểm tra trạng thái theo idempotency key sau khi timeout (T16). */
export async function txByRequest(ctx: Ctx, actor: Actor, key: string) {
  validateIdempotencyKey(key);
  const t = await getReceipt(ctx.db, 't.actor_user_id=$1 AND t.idempotency_key=$2 AND t.store_id=$3', [actor.userId, key, ctx.storeId]);
  return t ? { status: 'posted', receipt: publicReceipt(t) } : { status: 'not_found' };
}

export async function staffHistory(ctx: Ctx, actor: Actor, q: { kind?: string; page?: number }) {
  if (actor.role !== 'staff' && actor.role !== 'owner') throw new AppError('FORBIDDEN');
  const all = actor.permissions.includes('pos.history_all');
  const params: unknown[] = [ctx.storeId];
  let where = 't.store_id=$1';
  if (!all) { params.push(actor.userId); where += ` AND t.actor_user_id=$${params.length}`; }
  if (q.kind && ['TOPUP', 'DEBIT', 'REFUND', 'BONUS'].includes(q.kind)) { params.push(q.kind); where += ` AND t.kind=$${params.length}`; }
  const page = Math.max(1, Math.min(1000, Number(q.page) || 1));
  const r = await ctx.db.query(
    `SELECT t.id, t.code, t.kind, t.amount, t.balance_before, t.balance_after, t.created_at, t.payment_method, t.note,
            c.public_code AS card_code, au.display_name AS actor_name, count(*) OVER() AS total
     FROM transactions t LEFT JOIN cards c ON c.id=t.card_id JOIN users au ON au.id=t.actor_user_id
     WHERE ${where} ORDER BY t.created_at DESC LIMIT 30 OFFSET ${(page - 1) * 30}`,
    params,
  );
  return { scope: all ? 'store' : 'mine', page, total: Number(r.rows[0]?.total || 0), items: r.rows.map(({ total: _t, ...x }) => x) };
}

/**
 * Quầy tạo thẻ khách mới (quyền pos.member_create): tài khoản theo SĐT, thẻ số dư 0,
 * mật khẩu ban đầu = SĐT (khách bị bắt đổi khi đăng nhập lần đầu). Trả về phiên quầy để nạp tiền ngay.
 */
export async function createMemberAtCounter(ctx: Ctx, actor: Actor, body: { display_name?: unknown; phone?: unknown }) {
  requirePerm(actor, 'pos.member_create');
  const name = typeof body.display_name === 'string' ? body.display_name.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > 60) throw new AppError('VALIDATION', 'Nhập tên khách (tối đa 60 ký tự).');
  const phone = normalizePhone(body.phone);
  const checkoutId = await withTx(ctx.db, async (c) => {
    const dup = await c.query(`SELECT 1 FROM auth_identities WHERE provider='phone' AND subject=$1`, [phone]);
    if (dup.rows[0]) throw new AppError('IDENTITY_CONFLICT', 'Số điện thoại này đã có thẻ. Hãy tra cứu thẻ thay vì tạo mới.');
    const u = await c.query('INSERT INTO users(display_name, onboarded_at) VALUES ($1, now()) RETURNING id', [name]);
    await c.query(`INSERT INTO auth_identities(user_id, provider, subject) VALUES ($1,'phone',$2)`, [u.rows[0].id, phone]);
    const { cardId } = await ensureWallet(c, u.rows[0].id, ctx.storeId);
    await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'member.created', targetType: 'card', targetId: cardId, requestId: actor.requestId, ip: actor.ip, metadata: { via: 'counter' } });
    // Khách đang có mặt tại quầy, vừa đọc SĐT: cho phép nạp; trừ tiền vẫn cần xác minh (QR / mã 6 số).
    return createCheckout(c, ctx, actor, cardId, 'manual', null);
  });
  return checkoutView(ctx, actor, checkoutId);
}

/** Quầy / chủ quán: các yêu cầu nạp đang chờ (khách đã hoặc sẽ chuyển khoản) để đối chiếu app ngân hàng rồi xác nhận. */
export async function pendingTopups(ctx: Ctx, actor: Actor) {
  requirePerm(actor, 'pos.topup');
  const r = await ctx.db.query(
    `SELECT r.id, r.amount, r.method, r.ref, r.created_at, r.expires_at, c.public_code AS card_code, u.display_name,
            (SELECT subject FROM auth_identities WHERE user_id=u.id AND provider='phone') AS phone
     FROM topup_requests r JOIN wallets w ON w.id=r.wallet_id JOIN users u ON u.id=w.user_id
     JOIN cards c ON c.wallet_id=w.id AND c.status IN ('active','locked')
     WHERE w.store_id=$1 AND r.status='pending' AND r.expires_at > now() ORDER BY r.created_at DESC LIMIT 30`,
    [ctx.storeId],
  );
  return { items: r.rows.map(({ phone, ...x }) => ({ ...x, phone_masked: maskPhone(phone), memo: x.ref ? `LAM ${x.ref}` : null })) };
}
