import { withTx } from '../db.js';
import { requestHash } from '../crypto.js';
import { AppError } from '../errors.js';
import { maskEmail, maskPhone, normalizePhone } from '../phone.js';
import type { Actor, Ctx } from '../context.js';
import { audit } from './audit.js';
import { ensureWallet, ALL_STAFF_PERMISSIONS, DEFAULT_STAFF_PERMISSIONS } from './accounts.js';
import { getReceipt, postTransaction, publicReceipt, runIdempotent, validateIdempotencyKey } from './ledger.js';
import { getStore, presetsOf, type StoreSettings } from './store.js';
import { BANKS, bankOf, staticBankQr, validateBank } from './bank.js';
import { missionsOf, missionText, tiersOf, validateMissions, validateTiers, walletTier } from './loyalty.js';
import { revokeUserSessions } from '../auth/sessions.js';
import { cardCode } from '../crypto.js';

export function requireOwner(actor: Actor) {
  if (actor.role !== 'owner') throw new AppError('FORBIDDEN');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Khoảng thời gian theo ngày địa phương (Asia/Ho_Chi_Minh), to bao gồm. */
export function resolveRange(q: { range?: string; from?: string; to?: string }): { from: string; to: string } {
  const fmt = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(d);
  const today = fmt(new Date());
  if (q.from && q.to && DATE.test(q.from) && DATE.test(q.to)) {
    if (q.from > q.to) throw new AppError('VALIDATION', 'Ngày bắt đầu phải trước ngày kết thúc.');
    return { from: q.from, to: q.to };
  }
  const back = (days: number) => fmt(new Date(Date.now() - days * 86400_000));
  switch (q.range) {
    case 'yesterday': return { from: back(1), to: back(1) };
    case 'week': return { from: back(6), to: today };
    case 'lastmonth': { const d = new Date(today.slice(0, 8) + '01T12:00:00+07:00'); const last = fmt(new Date(d.getTime() - 86400_000)); return { from: last.slice(0, 8) + '01', to: last }; }
    case 'month': return { from: today.slice(0, 8) + '01', to: today };
    case 'all': return { from: '2020-01-01', to: today };
    default: return { from: today, to: today };
  }
}

// $2/$3 = ngày địa phương -> mốc UTC (đầu ngày from, đầu ngày sau to)
const RANGE_SQL = `(($2::date)::timestamp AT TIME ZONE s.timezone)`;
const RANGE_END_SQL = `((($3::date) + 1)::timestamp AT TIME ZONE s.timezone)`;

export async function dashboard(ctx: Ctx, actor: Actor, q: { range?: string; from?: string; to?: string }) {
  requireOwner(actor);
  const { from, to } = resolveRange(q);
  const sums = await ctx.db.query(
    `SELECT
       COALESCE(sum(t.amount) FILTER (WHERE t.kind='TOPUP'),0)::bigint AS topup,
       COALESCE(sum(t.amount) FILTER (WHERE t.kind='DEBIT'),0)::bigint AS debit,
       COALESCE(sum(t.amount) FILTER (WHERE t.kind='REFUND'),0)::bigint AS refund,
       COALESCE(sum(t.amount) FILTER (WHERE t.kind='BONUS'),0)::bigint AS bonus,
       COALESCE(sum(t.amount) FILTER (WHERE t.kind='BONUS' AND t.mission_key IS NOT NULL),0)::bigint AS reward,
       COALESCE(sum(t.discount) FILTER (WHERE t.kind='DEBIT'),0)::bigint AS discount, count(*) FILTER (WHERE t.voucher_id IS NOT NULL)::int AS vouchers_used,
       count(*)::int AS tx_count
     FROM stores s LEFT JOIN transactions t ON t.store_id=s.id AND t.created_at >= ${RANGE_SQL} AND t.created_at < ${RANGE_END_SQL}
     WHERE s.id=$1`,
    [ctx.storeId, from, to],
  );
  const totals = await ctx.db.query(
    `SELECT COALESCE(sum(balance),0)::bigint AS balance, count(*)::int AS members,
            count(*) FILTER (WHERE w.created_at >= ${RANGE_SQL} AND w.created_at < ${RANGE_END_SQL})::int AS new_members
     FROM wallets w JOIN stores s ON s.id=w.store_id WHERE w.store_id=$1`,
    [ctx.storeId, from, to],
  );
  const series = await ctx.db.query(
    `SELECT to_char(d, 'YYYY-MM-DD') AS day,
       COALESCE(sum(t.amount) FILTER (WHERE t.kind='TOPUP'),0)::bigint AS topup,
       COALESCE(sum(t.amount) FILTER (WHERE t.kind='DEBIT'),0)::bigint AS debit,
       COALESCE(sum(t.amount) FILTER (WHERE t.kind='REFUND'),0)::bigint AS refund,
       COALESCE(sum(t.amount) FILTER (WHERE t.kind='BONUS'),0)::bigint AS bonus
     FROM stores s
     CROSS JOIN generate_series(GREATEST($2::date, $3::date - 30), $3::date, interval '1 day') d
     LEFT JOIN transactions t ON t.store_id=s.id AND (t.created_at AT TIME ZONE s.timezone)::date = d::date
     WHERE s.id=$1 GROUP BY d ORDER BY d`,
    [ctx.storeId, from, to],
  );
  const latest = await ctx.db.query(
    `SELECT t.id, t.code, t.kind, t.amount, t.balance_after, t.created_at, c.public_code AS card_code, u.display_name AS customer_name
     FROM transactions t LEFT JOIN cards c ON c.id=t.card_id JOIN wallets w ON w.id=t.wallet_id JOIN users u ON u.id=w.user_id
     WHERE t.store_id=$1 ORDER BY t.created_at DESC LIMIT 6`,
    [ctx.storeId],
  );
  const s = sums.rows[0], t = totals.rows[0];
  return {
    range: { from, to },
    kpi: { topup: s.topup, bonus: s.bonus, reward: s.reward, discount: s.discount, vouchers_used: s.vouchers_used, debit: s.debit, refund: s.refund, net_usage: s.debit - s.refund, tx_count: s.tx_count, total_balance: t.balance, members: t.members, new_members: t.new_members },
    series: series.rows,
    latest: latest.rows,
  };
}

export async function listMembers(ctx: Ctx, actor: Actor, q: { q?: string; status?: string; page?: number }) {
  requireOwner(actor);
  const params: unknown[] = [ctx.storeId];
  let where = 'w.store_id=$1';
  const term = (q.q || '').trim().slice(0, 60);
  if (term) {
    params.push('%' + term.toUpperCase() + '%', '%' + term.toLowerCase() + '%');
    const digits = term.replace(/\D/g, '');
    let phoneSql = '';
    if (digits.length >= 3) { params.push('%' + digits.replace(/^0/, '').slice(-9) + '%'); phoneSql = `OR p.subject LIKE $${params.length}`; }
    where += ` AND (c.public_code LIKE $2 OR lower(u.display_name) LIKE $3 ${phoneSql})`;
  }
  if (q.status === 'active' || q.status === 'locked') { params.push(q.status); where += ` AND c.status=$${params.length}`; }
  const page = Math.max(1, Math.min(1000, Number(q.page) || 1));
  const r = await ctx.db.query(
    `SELECT c.id AS card_id, c.public_code, c.status, w.balance, w.created_at, u.display_name, p.subject AS phone, g.email,
            count(*) OVER() AS total
     FROM wallets w JOIN users u ON u.id=w.user_id
     LEFT JOIN cards c ON c.wallet_id=w.id AND c.status IN ('active','locked')
     LEFT JOIN auth_identities p ON p.user_id=u.id AND p.provider='phone'
     LEFT JOIN auth_identities g ON g.user_id=u.id AND g.provider='google'
     WHERE ${where} ORDER BY w.created_at DESC LIMIT 25 OFFSET ${(page - 1) * 25}`,
    params,
  );
  return {
    page, total: Number(r.rows[0]?.total || 0),
    items: r.rows.map((m) => ({ card_id: m.card_id, card_code: m.public_code, status: m.status, balance: m.balance, joined_at: m.created_at, display_name: m.display_name, phone_masked: maskPhone(m.phone), email_masked: maskEmail(m.email) })),
  };
}

export async function memberDetail(ctx: Ctx, actor: Actor, cardId: string) {
  requireOwner(actor);
  if (!isUuid(cardId)) throw new AppError('NOT_FOUND');
  const r = await ctx.db.query(
    `SELECT c.id AS card_id, c.public_code, c.status, c.status_reason, c.issued_at, w.id AS wallet_id, w.balance, w.created_at, u.display_name,
            (SELECT subject FROM auth_identities WHERE user_id=u.id AND provider='phone') AS phone,
            (SELECT verified_at FROM auth_identities WHERE user_id=u.id AND provider='phone') AS phone_verified,
            (SELECT email FROM auth_identities WHERE user_id=u.id AND provider='google') AS email
     FROM cards c JOIN wallets w ON w.id=c.wallet_id JOIN users u ON u.id=w.user_id WHERE c.id=$1 AND w.store_id=$2`,
    [cardId, ctx.storeId],
  );
  const m = r.rows[0];
  if (!m) throw new AppError('NOT_FOUND');
  const tx = await ctx.db.query(
    `SELECT t.id, t.code, t.kind, t.amount, t.balance_before, t.balance_after, t.created_at, au.display_name AS actor_name
     FROM transactions t JOIN users au ON au.id=t.actor_user_id WHERE t.wallet_id=$1 ORDER BY t.created_at DESC LIMIT 50`,
    [m.wallet_id],
  );
  const oldCards = await ctx.db.query(`SELECT public_code, revoked_at FROM cards WHERE wallet_id=$1 AND status='replaced' ORDER BY revoked_at DESC`, [m.wallet_id]);
  const tier = await walletTier(ctx.db, (await getStore(ctx.db, ctx.storeId)).settings, m.wallet_id);
  return {
    tier,
    card_id: m.card_id, card_code: m.public_code, status: m.status, status_reason: m.status_reason, balance: m.balance, joined_at: m.created_at,
    display_name: m.display_name, phone_masked: maskPhone(m.phone), phone_verified: !!m.phone_verified, email_masked: maskEmail(m.email),
    transactions: tx.rows, replaced_cards: oldCards.rows,
  };
}

/** Chủ tạo thẻ cho khách: SĐT chờ khách xác minh OTP khi đăng nhập lần đầu. Chống trùng SĐT. */
export async function createMember(ctx: Ctx, actor: Actor, body: { display_name?: unknown; phone?: unknown }) {
  requireOwner(actor);
  const name = typeof body.display_name === 'string' ? body.display_name.trim() : '';
  if (!name || name.length > 60) throw new AppError('VALIDATION', 'Nhập tên thành viên (tối đa 60 ký tự).');
  const phone = normalizePhone(body.phone);
  return withTx(ctx.db, async (c) => {
    const dup = await c.query(`SELECT 1 FROM auth_identities WHERE provider='phone' AND subject=$1`, [phone]);
    if (dup.rows[0]) throw new AppError('IDENTITY_CONFLICT', 'Số điện thoại đã có tài khoản.');
    const u = await c.query('INSERT INTO users(display_name, onboarded_at) VALUES ($1, now()) RETURNING id', [name]);
    await c.query(`INSERT INTO auth_identities(user_id, provider, subject) VALUES ($1,'phone',$2)`, [u.rows[0].id, phone]);
    const { cardId } = await ensureWallet(c, u.rows[0].id, ctx.storeId);
    await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'member.created', targetType: 'card', targetId: cardId, requestId: actor.requestId, ip: actor.ip });
    return { card_id: cardId };
  });
}

export async function setCardStatus(ctx: Ctx, actor: Actor, cardId: string, body: { status?: unknown; reason?: unknown }) {
  requireOwner(actor);
  if (!isUuid(cardId)) throw new AppError('NOT_FOUND');
  const status = body.status === 'locked' || body.status === 'active' ? body.status : null;
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
  if (!status) throw new AppError('VALIDATION');
  if (!reason) throw new AppError('VALIDATION', 'Cần nhập lý do.');
  return withTx(ctx.db, async (c) => {
    // FOR UPDATE: chờ các giao dịch đang giữ FOR SHARE trên thẻ hoàn tất (T22).
    const r = await c.query(
      `SELECT c.id, c.status FROM cards c JOIN wallets w ON w.id=c.wallet_id WHERE c.id=$1 AND w.store_id=$2 AND c.status IN ('active','locked') FOR UPDATE OF c`,
      [cardId, ctx.storeId],
    );
    if (!r.rows[0]) throw new AppError('NOT_FOUND');
    await c.query('UPDATE cards SET status=$2, status_reason=$3 WHERE id=$1', [cardId, status, reason]);
    if (status === 'locked') await c.query('UPDATE qr_sessions SET expires_at=now() WHERE card_id=$1 AND consumed_at IS NULL AND expires_at > now()', [cardId]);
    await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: status === 'locked' ? 'card.locked' : 'card.unlocked', targetType: 'card', targetId: cardId, requestId: actor.requestId, ip: actor.ip, metadata: { reason, from: r.rows[0].status } });
    return { card_id: cardId, status };
  });
}

/** Thay thẻ (mất/lộ mã): mã mới, giữ nguyên wallet, số dư và lịch sử. */
export async function replaceCard(ctx: Ctx, actor: Actor, cardId: string, body: { reason?: unknown }) {
  requireOwner(actor);
  if (!isUuid(cardId)) throw new AppError('NOT_FOUND');
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
  if (!reason) throw new AppError('VALIDATION', 'Cần nhập lý do.');
  return withTx(ctx.db, async (c) => {
    const r = await c.query(
      `SELECT c.id, c.wallet_id, c.status FROM cards c JOIN wallets w ON w.id=c.wallet_id WHERE c.id=$1 AND w.store_id=$2 AND c.status IN ('active','locked') FOR UPDATE OF c`,
      [cardId, ctx.storeId],
    );
    const old = r.rows[0];
    if (!old) throw new AppError('NOT_FOUND');
    await c.query(`UPDATE cards SET status='replaced', revoked_at=now(), status_reason=$2 WHERE id=$1`, [cardId, reason]);
    await c.query('UPDATE qr_sessions SET expires_at=now() WHERE card_id=$1 AND consumed_at IS NULL', [cardId]);
    let newId = '';
    for (let i = 0; i < 5 && !newId; i++) {
      const ins = await c.query(`INSERT INTO cards(wallet_id, public_code, status, status_reason) VALUES ($1,$2,$3,$4) ON CONFLICT (public_code) DO NOTHING RETURNING id`,
        [old.wallet_id, cardCode(), old.status, old.status === 'locked' ? reason : null]);
      newId = ins.rows[0]?.id || '';
    }
    await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'card.replaced', targetType: 'card', targetId: cardId, requestId: actor.requestId, metadata: { reason, new_card: newId } });
    return { card_id: newId };
  });
}

interface TxFilter { range?: string; from?: string; to?: string; kind?: string; actor?: string; card?: string; page?: number }

function txWhere(ctx: Ctx, q: TxFilter) {
  const { from, to } = resolveRange({ range: q.range || 'all', from: q.from, to: q.to });
  const params: unknown[] = [ctx.storeId, from, to];
  let where = `t.store_id=$1 AND t.created_at >= ${RANGE_SQL} AND t.created_at < ${RANGE_END_SQL}`;
  if (q.kind && ['TOPUP', 'DEBIT', 'REFUND', 'BONUS'].includes(q.kind)) { params.push(q.kind); where += ` AND t.kind=$${params.length}`; }
  if (isUuid(q.actor)) { params.push(q.actor); where += ` AND t.actor_user_id=$${params.length}`; }
  if (q.card && /^[A-Za-z0-9]{2,12}$/.test(q.card)) { params.push(q.card.toUpperCase() + '%'); where += ` AND c.public_code LIKE $${params.length}`; }
  return { where, params, from, to };
}

const TX_LIST_SQL = (where: string) => `
  SELECT t.id, t.code, t.kind, t.amount, t.balance_before, t.balance_after, t.created_at, t.payment_method, t.external_reference,
         t.note, t.reason, c.public_code AS card_code, au.display_name AS actor_name, cu.display_name AS customer_name,
         o.code AS original_code, EXISTS(SELECT 1 FROM transactions r WHERE r.original_tx_id=t.id AND r.kind='REFUND') AS refunded
  FROM transactions t JOIN stores s ON s.id=t.store_id LEFT JOIN cards c ON c.id=t.card_id JOIN users au ON au.id=t.actor_user_id
  JOIN wallets w ON w.id=t.wallet_id JOIN users cu ON cu.id=w.user_id LEFT JOIN transactions o ON o.id=t.original_tx_id
  WHERE ${where} ORDER BY t.created_at DESC`;

export async function listTransactions(ctx: Ctx, actor: Actor, q: TxFilter) {
  requireOwner(actor);
  const { where, params, from, to } = txWhere(ctx, q);
  const page = Math.max(1, Math.min(10000, Number(q.page) || 1));
  const cnt = await ctx.db.query(`SELECT count(*)::int AS n FROM transactions t JOIN stores s ON s.id=t.store_id LEFT JOIN cards c ON c.id=t.card_id WHERE ${where}`, params);
  const r = await ctx.db.query(`${TX_LIST_SQL(where)} LIMIT 30 OFFSET ${(page - 1) * 30}`, params);
  // Tổng theo loại trong cùng khoảng ngày + mã thẻ (không lọc loại) để hiện số trên từng nút lọc.
  const all = txWhere(ctx, { ...q, kind: undefined });
  const sums = await ctx.db.query(
    `SELECT t.kind, count(*)::int AS n, COALESCE(sum(t.amount),0)::bigint AS amount
     FROM transactions t JOIN stores s ON s.id=t.store_id LEFT JOIN cards c ON c.id=t.card_id WHERE ${all.where} GROUP BY t.kind`, all.params);
  const by_kind = Object.fromEntries(sums.rows.map((x) => [x.kind, { count: x.n, amount: Number(x.amount) }]));
  return { range: { from, to }, page, total: cnt.rows[0].n, items: r.rows, by_kind };
}

export async function transactionDetail(ctx: Ctx, actor: Actor, id: string) {
  requireOwner(actor);
  if (!isUuid(id)) throw new AppError('NOT_FOUND');
  const t = await getReceipt(ctx.db, 't.id=$1 AND t.store_id=$2', [id, ctx.storeId]);
  if (!t) throw new AppError('NOT_FOUND');
  return publicReceipt(t);
}

/** Hoàn toàn phần về thẻ bằng giao dịch bù; không sửa giao dịch gốc; chặn hoàn trùng (T13). */
export async function refund(ctx: Ctx, actor: Actor, txId: string, idemKey: unknown, body: { reason?: unknown }) {
  requireOwner(actor);
  const key = validateIdempotencyKey(idemKey);
  if (!isUuid(txId)) throw new AppError('NOT_FOUND');
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
  if (reason.length < 3) throw new AppError('VALIDATION', 'Cần nhập lý do hoàn tiền.');
  const hash = requestHash({ op: 'refund', txId, reason });
  return runIdempotent(ctx.db, actor.userId, key, hash, () =>
    withTx(ctx.db, async (c) => {
      const o = await c.query('SELECT * FROM transactions WHERE id=$1 AND store_id=$2', [txId, ctx.storeId]);
      const orig = o.rows[0];
      if (!orig) throw new AppError('NOT_FOUND');
      if (orig.kind !== 'DEBIT') throw new AppError('NOT_REFUNDABLE');
      // Khóa wallet trước khi kiểm tra trùng để tuần tự hóa các yêu cầu hoàn cùng thẻ.
      await c.query('SELECT 1 FROM wallets WHERE id=$1 FOR UPDATE', [orig.wallet_id]);
      const dup = await c.query(`SELECT 1 FROM transactions WHERE original_tx_id=$1 AND kind='REFUND'`, [txId]);
      if (dup.rows[0]) throw new AppError('ALREADY_REFUNDED');
      const card = await c.query(`SELECT id FROM cards WHERE wallet_id=$1 AND status IN ('active','locked')`, [orig.wallet_id]);
      return postTransaction(c, {
        storeId: ctx.storeId, walletId: orig.wallet_id, cardId: card.rows[0]?.id ?? orig.card_id, actorUserId: actor.userId,
        kind: 'REFUND', amount: orig.amount, idempotencyKey: key, requestHash: hash, originalTxId: txId, reason,
        note: 'Hoàn ' + orig.code, requestId: actor.requestId, ip: actor.ip,
      });
    }),
  );
}

/** Đối soát: đầu kỳ + nạp − trừ + hoàn = cuối kỳ; so với tổng số dư ví hiện tại (T17). */
export async function reconciliation(ctx: Ctx, actor: Actor, q: { range?: string; from?: string; to?: string }) {
  requireOwner(actor);
  const { from, to } = resolveRange(q);
  const r = await ctx.db.query(
    `SELECT
       COALESCE((SELECT sum(signed_delta) FROM ledger_entries l JOIN wallets w ON w.id=l.wallet_id WHERE w.store_id=s.id AND l.effective_at < ${RANGE_SQL}),0)::bigint AS opening,
       COALESCE((SELECT sum(signed_delta) FROM ledger_entries l JOIN wallets w ON w.id=l.wallet_id WHERE w.store_id=s.id AND l.effective_at < ${RANGE_END_SQL}),0)::bigint AS closing_ledger,
       COALESCE((SELECT sum(amount) FROM transactions t WHERE t.store_id=s.id AND kind='TOPUP' AND created_at >= ${RANGE_SQL} AND created_at < ${RANGE_END_SQL}),0)::bigint AS topup,
       COALESCE((SELECT sum(amount) FROM transactions t WHERE t.store_id=s.id AND kind='TOPUP' AND payment_method='cash' AND created_at >= ${RANGE_SQL} AND created_at < ${RANGE_END_SQL}),0)::bigint AS topup_cash,
       COALESCE((SELECT sum(amount) FROM transactions t WHERE t.store_id=s.id AND kind='TOPUP' AND payment_method='bank_transfer_verified' AND created_at >= ${RANGE_SQL} AND created_at < ${RANGE_END_SQL}),0)::bigint AS topup_bank,
       COALESCE((SELECT sum(amount) FROM transactions t WHERE t.store_id=s.id AND kind='DEBIT' AND created_at >= ${RANGE_SQL} AND created_at < ${RANGE_END_SQL}),0)::bigint AS debit,
       COALESCE((SELECT sum(amount) FROM transactions t WHERE t.store_id=s.id AND kind='REFUND' AND created_at >= ${RANGE_SQL} AND created_at < ${RANGE_END_SQL}),0)::bigint AS refund,
       COALESCE((SELECT sum(amount) FROM transactions t WHERE t.store_id=s.id AND kind='BONUS' AND created_at >= ${RANGE_SQL} AND created_at < ${RANGE_END_SQL}),0)::bigint AS bonus,
       COALESCE((SELECT sum(amount) FROM transactions t WHERE t.store_id=s.id AND kind='BONUS' AND mission_key IS NOT NULL AND created_at >= ${RANGE_SQL} AND created_at < ${RANGE_END_SQL}),0)::bigint AS reward,
       COALESCE((SELECT sum(balance) FROM wallets w WHERE w.store_id=s.id),0)::bigint AS wallets_now,
       COALESCE((SELECT sum(signed_delta) FROM ledger_entries l JOIN wallets w ON w.id=l.wallet_id WHERE w.store_id=s.id),0)::bigint AS ledger_now,
       COALESCE((SELECT sum(w.balance) FROM wallets w JOIN cards c ON c.wallet_id=w.id AND c.status='locked' WHERE w.store_id=s.id),0)::bigint AS locked_balance,
       (SELECT count(*) FROM wallets w WHERE w.store_id=s.id AND w.balance <> COALESCE((SELECT sum(signed_delta) FROM ledger_entries l WHERE l.wallet_id=w.id),0))::int AS mismatched_wallets,
       ((($3::date) + 1)::timestamp AT TIME ZONE s.timezone) >= now() AS period_includes_now
     FROM stores s WHERE s.id=$1`,
    [ctx.storeId, from, to],
  );
  const x = r.rows[0];
  const expected = x.opening + x.topup + x.bonus - x.debit + x.refund;
  const byStaff = await ctx.db.query(
    `SELECT CASE WHEN t.channel='self' THEN 'Khách tự thanh toán (QR quán)' ELSE u.display_name END AS actor_name, CASE WHEN t.channel='self' THEN NULL ELSE t.actor_user_id END AS actor_user_id,
       COALESCE(sum(t.amount) FILTER (WHERE kind='TOPUP' AND payment_method='cash'),0)::bigint AS topup_cash,
       COALESCE(sum(t.amount) FILTER (WHERE kind='TOPUP' AND payment_method='bank_transfer_verified'),0)::bigint AS topup_bank,
       COALESCE(sum(t.amount) FILTER (WHERE kind='DEBIT'),0)::bigint AS debit,
       COALESCE(sum(t.amount) FILTER (WHERE kind='REFUND'),0)::bigint AS refund,
       COALESCE(sum(t.amount) FILTER (WHERE kind='BONUS'),0)::bigint AS bonus, count(*)::int AS tx_count
     FROM transactions t JOIN stores s ON s.id=t.store_id JOIN users u ON u.id=t.actor_user_id
     WHERE t.store_id=$1 AND t.created_at >= ${RANGE_SQL} AND t.created_at < ${RANGE_END_SQL}
     GROUP BY 1, 2 ORDER BY 1`,
    [ctx.storeId, from, to],
  );
  // Món bán chạy (giao dịch trừ tiền có đơn món, trừ các giao dịch đã hoàn).
  const top = await ctx.db.query(
    `SELECT li->>'name' AS name, sum((li->>'qty')::int)::int AS qty, sum((li->>'qty')::int * (li->>'price')::bigint)::bigint AS revenue
     FROM transactions t JOIN stores s ON s.id=t.store_id CROSS JOIN LATERAL jsonb_array_elements(t.items) li
     WHERE t.store_id=$1 AND t.kind='DEBIT' AND t.items IS NOT NULL AND t.created_at >= ${RANGE_SQL} AND t.created_at < ${RANGE_END_SQL}
       AND NOT EXISTS (SELECT 1 FROM transactions r WHERE r.original_tx_id=t.id AND r.kind='REFUND')
     GROUP BY 1 ORDER BY qty DESC, revenue DESC LIMIT 15`,
    [ctx.storeId, from, to],
  );
  const pending = await ctx.db.query(
    `SELECT r.id, r.amount, r.created_at, r.expires_at, c.public_code AS card_code, u.display_name
     FROM topup_requests r JOIN wallets w ON w.id=r.wallet_id JOIN users u ON u.id=w.user_id
     LEFT JOIN cards c ON c.wallet_id=w.id AND c.status IN ('active','locked')
     WHERE w.store_id=$1 AND r.status='pending' AND r.expires_at > now() ORDER BY r.created_at`,
    [ctx.storeId],
  );
  return {
    range: { from, to },
    opening: x.opening, topup: x.topup, topup_cash: x.topup_cash, topup_bank: x.topup_bank, bonus: x.bonus, reward: x.reward, debit: x.debit, refund: x.refund,
    expected_closing: expected, closing_ledger: x.closing_ledger,
    period_discrepancy: x.closing_ledger - expected,
    wallets_total_now: x.wallets_now, ledger_total_now: x.ledger_now, wallet_ledger_discrepancy: x.wallets_now - x.ledger_now,
    closing_vs_wallets_discrepancy: x.period_includes_now ? x.wallets_now - expected : null,
    locked_balance: x.locked_balance, mismatched_wallets: x.mismatched_wallets,
    by_staff: byStaff.rows, pending_topups: pending.rows, top_items: top.rows,
  };
}

const csvCell = (v: unknown) => {
  let s = v == null ? '' : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // chống CSV injection
  return '"' + s.replace(/"/g, '""') + '"';
};

export async function exportTransactionsCsv(ctx: Ctx, actor: Actor, q: TxFilter) {
  requireOwner(actor);
  const { where, params, from, to } = txWhere(ctx, q);
  const r = await ctx.db.query(`${TX_LIST_SQL(where)} LIMIT 50000`, params);
  const head = ['Ma GD', 'Thoi gian (UTC)', 'Loai', 'So tien', 'So du truoc', 'So du sau', 'Ma the', 'Khach', 'Nguoi thuc hien', 'Phuong thuc', 'Tham chieu', 'GD goc', 'Ly do/Ghi chu'];
  const rows = r.rows.map((t) => [t.code, t.created_at, t.kind, t.amount, t.balance_before, t.balance_after, t.card_code, t.customer_name, t.actor_name, t.payment_method, t.external_reference, t.original_code, t.reason || t.note]);
  await audit(ctx.db, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'report.exported', requestId: actor.requestId, ip: actor.ip, metadata: { from, to, rows: rows.length } });
  return { filename: `LAM-giao-dich-${from}_${to}.csv`, body: '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') };
}

// ---------- Nhân viên ----------
export async function listStaff(ctx: Ctx, actor: Actor) {
  requireOwner(actor);
  const m = await ctx.db.query(
    `SELECT m.id, m.user_id, m.role, m.permissions, m.status, m.updated_at, u.display_name,
       (SELECT subject FROM auth_identities WHERE user_id=u.id AND provider='phone') AS phone,
       (SELECT email FROM auth_identities WHERE user_id=u.id AND provider='google') AS email
     FROM store_memberships m JOIN users u ON u.id=m.user_id WHERE m.store_id=$1 ORDER BY m.role DESC, m.created_at`,
    [ctx.storeId],
  );
  const inv = await ctx.db.query(`SELECT id, provider, identity_value, display_name, permissions, created_at, expires_at FROM staff_invitations WHERE store_id=$1 AND status='pending' AND expires_at > now() ORDER BY created_at DESC`, [ctx.storeId]);
  return {
    members: m.rows.map((x) => ({ id: x.id, user_id: x.user_id, role: x.role, permissions: x.role === 'owner' ? ALL_STAFF_PERMISSIONS : x.permissions, status: x.status, display_name: x.display_name, phone_masked: maskPhone(x.phone), email_masked: maskEmail(x.email), is_self: x.user_id === actor.userId })),
    invitations: inv.rows.map((i) => ({ ...i, identity_value: i.provider === 'phone' ? maskPhone(i.identity_value) : maskEmail(i.identity_value) })),
    available_permissions: ALL_STAFF_PERMISSIONS,
  };
}

function cleanPerms(v: unknown): string[] {
  if (!Array.isArray(v)) return DEFAULT_STAFF_PERMISSIONS;
  const p = [...new Set(v.filter((x): x is string => typeof x === 'string' && ALL_STAFF_PERMISSIONS.includes(x)))];
  if (!p.length) throw new AppError('VALIDATION', 'Chọn ít nhất một quyền.');
  return p;
}

export async function inviteStaff(ctx: Ctx, actor: Actor, body: { identity?: unknown; display_name?: unknown; permissions?: unknown }) {
  requireOwner(actor);
  const raw = typeof body.identity === 'string' ? body.identity.trim() : '';
  let provider: 'phone' | 'google', value: string;
  if (raw.includes('@')) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(raw)) throw new AppError('VALIDATION', 'Email không hợp lệ.');
    provider = 'google'; value = raw.toLowerCase();
  } else { provider = 'phone'; value = normalizePhone(raw); }
  const perms = cleanPerms(body.permissions);
  const name = typeof body.display_name === 'string' ? body.display_name.trim().slice(0, 60) : null;
  return withTx(ctx.db, async (c) => {
    // Nếu người đó đã có tài khoản: cấp quyền ngay; ngược lại tạo lời mời chờ đăng nhập.
    const subjectSql = provider === 'phone' ? `provider='phone' AND subject=$1` : `provider='google' AND lower(email)=$1`;
    const existing = await c.query(`SELECT user_id FROM auth_identities WHERE ${subjectSql}${provider === 'google' ? ' AND verified_at IS NOT NULL' : ''}`, [value]);
    if (existing.rows[0]) {
      const uid = existing.rows[0].user_id;
      const m = await c.query('SELECT role FROM store_memberships WHERE store_id=$1 AND user_id=$2', [ctx.storeId, uid]);
      if (m.rows[0]?.role === 'owner') throw new AppError('VALIDATION', 'Tài khoản này là chủ cửa hàng.');
      await c.query(
        `INSERT INTO store_memberships(store_id, user_id, role, permissions) VALUES ($1,$2,'staff',$3)
         ON CONFLICT (store_id, user_id) DO UPDATE SET permissions=EXCLUDED.permissions, status='active', updated_at=now()`,
        [ctx.storeId, uid, perms],
      );
      await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'staff.granted', targetType: 'user', targetId: uid, requestId: actor.requestId, metadata: { permissions: perms } });
      return { status: 'granted' };
    }
    await c.query(`UPDATE staff_invitations SET status='cancelled' WHERE store_id=$1 AND provider=$2 AND identity_value=$3 AND status='pending'`, [ctx.storeId, provider, value]);
    const r = await c.query(
      `INSERT INTO staff_invitations(store_id, provider, identity_value, display_name, permissions, invited_by, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6, now() + interval '7 days') RETURNING id`,
      [ctx.storeId, provider, value, name, perms, actor.userId],
    );
    await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'staff.invited', targetType: 'invitation', targetId: r.rows[0].id, requestId: actor.requestId, metadata: { provider, permissions: perms } });
    return { status: 'invited', invitation_id: r.rows[0].id };
  });
}

/**
 * Chủ quán tạo thẳng tài khoản THU NGÂN: tên + số điện thoại. Đăng nhập ngay bằng SĐT,
 * mật khẩu ban đầu = SĐT (bắt buộc đổi ở lần đầu). SĐT đã có tài khoản (vd. đang là khách) thì cấp thêm quyền quầy.
 */
export async function createCashier(ctx: Ctx, actor: Actor, body: { display_name?: unknown; phone?: unknown; permissions?: unknown; role?: unknown }) {
  requireOwner(actor);
  const name = typeof body.display_name === 'string' ? body.display_name.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > 60) throw new AppError('VALIDATION', 'Nhập tên thu ngân (tối đa 60 ký tự).');
  const phone = normalizePhone(body.phone);
  const asOwner = body.role === 'owner'; // quản trị: toàn quyền như chủ quán
  const perms = asOwner ? [] : body.permissions === undefined ? DEFAULT_STAFF_PERMISSIONS : cleanPerms(body.permissions);
  return withTx(ctx.db, async (c) => {
    const ex = await c.query(`SELECT user_id FROM auth_identities WHERE provider='phone' AND subject=$1`, [phone]);
    let uid: string, created = false;
    if (ex.rows[0]) {
      uid = ex.rows[0].user_id;
      const m = await c.query('SELECT role FROM store_memberships WHERE store_id=$1 AND user_id=$2', [ctx.storeId, uid]);
      if (m.rows[0]?.role === 'owner') throw new AppError('VALIDATION', 'Số điện thoại này đã là tài khoản quản trị.');
    } else {
      const u = await c.query('INSERT INTO users(display_name, onboarded_at, must_change_password) VALUES ($1, now(), true) RETURNING id', [name]);
      uid = u.rows[0].id; created = true;
      await c.query(`INSERT INTO auth_identities(user_id, provider, subject) VALUES ($1,'phone',$2)`, [uid, phone]);
      await ensureWallet(c, uid, ctx.storeId);
    }
    await c.query(
      `INSERT INTO store_memberships(store_id, user_id, role, permissions) VALUES ($1,$2,$4,$3)
       ON CONFLICT (store_id, user_id) DO UPDATE SET role=EXCLUDED.role, permissions=EXCLUDED.permissions, status='active', updated_at=now()`,
      [ctx.storeId, uid, perms, asOwner ? 'owner' : 'staff'],
    );
    await c.query(`UPDATE staff_invitations SET status='cancelled' WHERE store_id=$1 AND provider='phone' AND identity_value=$2 AND status='pending'`, [ctx.storeId, phone]);
    await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: asOwner ? 'owner.created' : created ? 'staff.created' : 'staff.granted', targetType: 'user', targetId: uid, requestId: actor.requestId, metadata: { permissions: perms } });
    return { status: created ? 'created' : 'granted', role: asOwner ? 'owner' : 'staff', phone_masked: maskPhone(phone) };
  });
}

export async function cancelInvitation(ctx: Ctx, actor: Actor, id: string) {
  requireOwner(actor);
  if (!isUuid(id)) throw new AppError('NOT_FOUND');
  const r = await ctx.db.query(`UPDATE staff_invitations SET status='cancelled' WHERE id=$1 AND store_id=$2 AND status='pending' RETURNING id`, [id, ctx.storeId]);
  if (!r.rows[0]) throw new AppError('NOT_FOUND');
  await audit(ctx.db, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'staff.invitation_cancelled', targetType: 'invitation', targetId: id, requestId: actor.requestId });
  return { ok: true };
}

/** Cập nhật quyền / thu hồi nhân viên. Thu hồi => hủy mọi phiên đăng nhập của người đó (T21). */
export async function updateStaff(ctx: Ctx, actor: Actor, membershipId: string, body: { permissions?: unknown; status?: unknown }) {
  requireOwner(actor);
  if (!isUuid(membershipId)) throw new AppError('NOT_FOUND');
  return withTx(ctx.db, async (c) => {
    const r = await c.query('SELECT * FROM store_memberships WHERE id=$1 AND store_id=$2 FOR UPDATE', [membershipId, ctx.storeId]);
    const m = r.rows[0];
    if (!m) throw new AppError('NOT_FOUND');
    if (m.role === 'owner') throw new AppError('FORBIDDEN', 'Không thay đổi quyền chủ cửa hàng tại đây.');
    const perms = body.permissions !== undefined ? cleanPerms(body.permissions) : m.permissions;
    const status = body.status === 'revoked' || body.status === 'active' ? body.status : m.status;
    await c.query('UPDATE store_memberships SET permissions=$2, status=$3, updated_at=now() WHERE id=$1', [membershipId, perms, status]);
    if (status === 'revoked' || String(perms) !== String(m.permissions)) await revokeUserSessions(c, m.user_id);
    await audit(c, { storeId: ctx.storeId, actorUserId: actor.userId, action: status === 'revoked' ? 'staff.revoked' : 'staff.updated', targetType: 'user', targetId: m.user_id, requestId: actor.requestId, metadata: { permissions: perms, status, previous: { permissions: m.permissions, status: m.status } } });
    return { id: membershipId, permissions: perms, status };
  });
}

// ---------- Cài đặt ----------
export async function getSettings(ctx: Ctx, actor: Actor) {
  requireOwner(actor);
  const s = await getStore(ctx.db, ctx.storeId);
  return {
    name: s.name, timezone: s.timezone, settings: { ...s.settings, topup_presets: presetsOf(s.settings), tiers: tiersOf(s.settings), missions: missionsOf(s.settings).map((m) => ({ ...m, ...missionText(m) })) },
    banks: BANKS, bank: bankOf(s.settings),
    policies: { online_topup: 'phase2', promotions: 'pending_approval', expiry: 'pending_approval', cash_refund: 'pending_approval' },
  };
}

export async function updateSettings(ctx: Ctx, actor: Actor, body: Record<string, unknown>) {
  requireOwner(actor);
  const s = await getStore(ctx.db, ctx.storeId);
  const lim = (v: unknown): number | null => {
    if (v === null || v === '' || v === undefined) return null;
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n <= 0 || n > 100_000_000) throw new AppError('VALIDATION', 'Hạn mức phải là số nguyên dương VNĐ.');
    return n;
  };
  const pct = (v: unknown): number => {
    if (v === null || v === '' || v === undefined) return 0;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 100) throw new AppError('VALIDATION', '% tặng khi nạp phải là số nguyên từ 0 đến 100.');
    return n;
  };
  const presets = (v: unknown): number[] => {
    if (!Array.isArray(v)) throw new AppError('VALIDATION', 'Mức nạp nhanh không hợp lệ.');
    const a = [...new Set(v.filter((x) => x !== '' && x != null).map((x) => lim(String(x).replace(/[.\s,]/g, ''))))].filter((x): x is number => !!x).sort((x, y) => x - y);
    if (!a.length || a.length > 4) throw new AppError('VALIDATION', 'Đặt từ 1 đến 4 mức nạp nhanh.');
    return a;
  };
  const next: StoreSettings = {
    topup_min: 'topup_min' in body ? lim(body.topup_min) : s.settings.topup_min,
    topup_max: 'topup_max' in body ? lim(body.topup_max) : s.settings.topup_max,
    debit_max: 'debit_max' in body ? lim(body.debit_max) : s.settings.debit_max,
    bonus_percent: 'bonus_percent' in body ? pct(body.bonus_percent) : s.settings.bonus_percent,
    bonus_min_topup: 'bonus_min_topup' in body ? lim(body.bonus_min_topup) : s.settings.bonus_min_topup,
    bonus_until: 'bonus_until' in body ? (() => { const v = typeof body.bonus_until === 'string' ? body.bonus_until.trim() : ''; if (!v) return null; if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new AppError('VALIDATION', 'Ngày kết thúc ưu đãi không hợp lệ.'); return v; })() : s.settings.bonus_until ?? null,
    self_pay_enabled: 'self_pay_enabled' in body ? body.self_pay_enabled === true || body.self_pay_enabled === 'true' : s.settings.self_pay_enabled,
    self_pay_max: 'self_pay_max' in body ? lim(body.self_pay_max) : s.settings.self_pay_max,
    menu_enabled: 'menu_enabled' in body ? body.menu_enabled === true : s.settings.menu_enabled ?? false,
    topup_presets: 'topup_presets' in body ? presets(body.topup_presets) : s.settings.topup_presets,
    ...('bank_bin' in body || 'bank_account' in body ? validateBank(body) : { bank_bin: s.settings.bank_bin ?? null, bank_account: s.settings.bank_account ?? null, bank_holder: s.settings.bank_holder ?? null }),
    tiers: 'tiers' in body ? validateTiers(body.tiers) : s.settings.tiers,
    missions: 'missions' in body ? validateMissions(body.missions) : s.settings.missions,
    support_phone: 'support_phone' in body ? (typeof body.support_phone === 'string' && body.support_phone.trim() ? body.support_phone.trim().slice(0, 20) : null) : s.settings.support_phone,
  };
  if (next.topup_min && next.topup_max && next.topup_min > next.topup_max) throw new AppError('VALIDATION', 'Mức nạp tối thiểu lớn hơn tối đa.');
  if (next.topup_presets && next.topup_min && next.topup_presets.some((x) => x < next.topup_min!)) throw new AppError('VALIDATION', 'Mức nạp nhanh không được thấp hơn mức nạp tối thiểu.');
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : s.name;
  await ctx.db.query('UPDATE stores SET name=$2, settings=$3 WHERE id=$1', [ctx.storeId, name, next]);
  await audit(ctx.db, { storeId: ctx.storeId, actorUserId: actor.userId, action: 'settings.updated', requestId: actor.requestId, metadata: { before: { name: s.name, ...s.settings }, after: { name, ...next } } });
  return getSettings(ctx, actor);
}

export async function listAudit(ctx: Ctx, actor: Actor, q: { page?: number }) {
  requireOwner(actor);
  const page = Math.max(1, Math.min(1000, Number(q.page) || 1));
  const r = await ctx.db.query(
    `SELECT a.id, a.action, a.target_type, a.target_id, a.created_at, a.metadata, u.display_name AS actor_name
     FROM audit_events a LEFT JOIN users u ON u.id=a.actor_user_id WHERE a.store_id=$1 ORDER BY a.id DESC LIMIT 50 OFFSET ${(page - 1) * 50}`,
    [ctx.storeId],
  );
  return { page, items: r.rows };
}

/** Chủ quán xem / in mã QR chuyển khoản tĩnh của quán (không kèm số tiền, không kèm nội dung). */
export async function storeBankQr(ctx: Ctx, actor: Actor) {
  requireOwner(actor);
  const q = await staticBankQr((await getStore(ctx.db, ctx.storeId)).settings, null);
  if (!q) throw new AppError('NOT_CONFIGURED', 'Chưa cài tài khoản nhận chuyển khoản trong Cài đặt.');
  return q;
}
