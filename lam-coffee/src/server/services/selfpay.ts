import QRCode from 'qrcode';
import { withTx } from '../db.js';
import { requestHash } from '../crypto.js';
import { AppError } from '../errors.js';
import { parseAmount } from '../money.js';
import { maskPhone } from '../phone.js';
import type { Actor, Ctx } from '../context.js';
import { getStore } from './store.js';
import { awardMissions, lockVoucher, markVoucherUsed } from './loyalty.js';
import { normalizeOrder, orderSummary, priceOrder } from './menu.js';
import { postTransaction, runIdempotent, validateIdempotencyKey } from './ledger.js';

/**
 * Khách tự thanh toán sau khi quét mã QR của quán: trừ tiền từ CHÍNH ví của khách (không nhận ví từ client).
 * Không có rủi ro tiêu tiền của người khác; rủi ro là khách nhập thiếu tiền hóa đơn -> nhân viên đối chiếu màn hình
 * thành công (đồng hồ chạy) và danh sách "Khách vừa tự thanh toán" ở quầy.
 */
export async function selfPay(ctx: Ctx, actor: Actor, idemKey: unknown, body: { amount?: unknown; note?: unknown; items?: unknown; voucher_id?: unknown }) {
  const key = validateIdempotencyKey(idemKey);
  const amount = parseAmount(body.amount);
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 80) : null;
  const items = normalizeOrder(body.items);
  const voucherId = typeof body.voucher_id === 'string' && /^[0-9a-f-]{36}$/.test(body.voucher_id) ? body.voucher_id : null;
  const hash = requestHash({ op: 'self_pay', amount, note, items, voucherId });
  return runIdempotent(ctx.db, actor.userId, key, hash, () =>
    withTx(ctx.db, async (c) => {
      const { settings } = await getStore(c, ctx.storeId);
      if (!settings.self_pay_enabled) throw new AppError('FORBIDDEN', 'Quán đang tắt tự thanh toán bằng mã QR. Vui lòng thanh toán tại quầy.');
      const max = settings.self_pay_max ?? settings.debit_max;
      if (max && amount > max) throw new AppError('LIMIT_EXCEEDED', `Mỗi lần tự thanh toán tối đa ${new Intl.NumberFormat('vi-VN').format(max)} đ. Vui lòng thanh toán tại quầy.`);
      const w = await c.query(
        `SELECT w.id AS wallet_id, cd.id AS card_id, cd.status FROM wallets w JOIN cards cd ON cd.wallet_id=w.id AND cd.status IN ('active','locked')
         WHERE w.user_id=$1 AND w.store_id=$2`,
        [actor.userId, ctx.storeId],
      );
      const row = w.rows[0];
      if (!row) throw new AppError('NOT_FOUND');
      const card = await c.query('SELECT status FROM cards WHERE id=$1 FOR SHARE', [row.card_id]);
      if (card.rows[0].status !== 'active') throw new AppError('CARD_LOCKED');
      const vc = voucherId ? await lockVoucher(c, row.wallet_id, voucherId, amount) : null;
      const lines = items ? await priceOrder(c, ctx.storeId, items, vc ? vc.gross : amount) : null;
      const detail = [lines ? orderSummary(lines) : null, vc ? `Voucher −${vc.value}` : null, note].filter(Boolean).join(' · ');
      const txId = await postTransaction(c, {
        storeId: ctx.storeId, walletId: row.wallet_id, cardId: row.card_id, actorUserId: actor.userId, kind: 'DEBIT', amount,
        idempotencyKey: key, requestHash: hash, note: detail ? `Khách tự thanh toán · ${detail}`.slice(0, 200) : 'Khách tự thanh toán (QR quán)', items: lines, voucherId: vc?.id ?? null, discount: vc?.value ?? null,
        channel: 'self', requestId: actor.requestId, ip: actor.ip,
      });
      if (vc) await markVoucherUsed(c, vc.id, txId);
      await awardMissions(c, { storeId: ctx.storeId, walletId: row.wallet_id, cardId: row.card_id, actorUserId: actor.userId, debitTxId: txId, idempotencyKey: key, requestHash: hash, requestId: actor.requestId, ip: actor.ip });
      return txId;
    }),
  );
}

/** Quầy xem các khoản khách vừa tự thanh toán (để đối chiếu với màn hình của khách). */
export async function recentSelfPayments(ctx: Ctx, actor: Actor) {
  if (actor.role !== 'staff' && actor.role !== 'owner') throw new AppError('FORBIDDEN');
  const r = await ctx.db.query(
    `SELECT t.id, t.code, t.amount, t.balance_after, t.created_at, t.note, c.public_code AS card_code, u.display_name AS customer_name,
            (SELECT subject FROM auth_identities WHERE user_id=u.id AND provider='phone') AS phone,
            EXISTS(SELECT 1 FROM transactions r WHERE r.original_tx_id=t.id AND r.kind='REFUND') AS refunded
     FROM transactions t LEFT JOIN cards c ON c.id=t.card_id JOIN wallets w ON w.id=t.wallet_id JOIN users u ON u.id=w.user_id
     WHERE t.store_id=$1 AND t.channel='self' AND t.created_at > now() - interval '12 hours'
     ORDER BY t.created_at DESC LIMIT 20`,
    [ctx.storeId],
  );
  return { items: r.rows.map(({ phone, ...x }) => ({ ...x, phone_masked: maskPhone(phone) })) };
}

/** Mã QR cố định của quán (in dán ở quầy): mở trang tự thanh toán. */
export async function storeQr(ctx: Ctx, actor: Actor) {
  if (actor.role !== 'owner') throw new AppError('FORBIDDEN');
  const store = await getStore(ctx.db, ctx.storeId);
  const url = `${ctx.cfg.publicUrl}/pay`;
  const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'Q', margin: 2, color: { dark: '#302018', light: '#ffffff' } });
  return { url, svg, store_name: store.name, enabled: store.settings.self_pay_enabled };
}
