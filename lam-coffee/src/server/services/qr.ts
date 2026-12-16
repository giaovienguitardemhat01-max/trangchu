import QRCode from 'qrcode';
import { randomToken, sha256, sixDigits } from '../crypto.js';
import { AppError } from '../errors.js';
import type { Ctx } from '../context.js';

export const QR_PREFIX = 'LAM1.';

async function currentCard(ctx: Ctx, userId: string) {
  const r = await ctx.db.query(
    `SELECT c.id, c.public_code, c.status FROM cards c JOIN wallets w ON w.id=c.wallet_id
     WHERE w.user_id=$1 AND w.store_id=$2 AND c.status IN ('active','locked')`,
    [userId, ctx.storeId],
  );
  if (!r.rows[0]) throw new AppError('NOT_FOUND');
  return r.rows[0];
}

/**
 * Phát QR token ngắn hạn cho thẻ của chính khách. Payload chỉ là token ngẫu nhiên:
 * không chứa số dư, PII hay quyền. Token cũ chưa dùng bị vô hiệu ngay.
 */
export async function issueQr(ctx: Ctx, userId: string) {
  ctx.limits.qrIssue.check('qr:' + userId);
  const card = await currentCard(ctx, userId);
  if (card.status !== 'active') throw new AppError('CARD_LOCKED');
  const token = randomToken(24);
  const short = sixDigits();
  await ctx.db.query(`UPDATE qr_sessions SET expires_at=now() WHERE card_id=$1 AND consumed_at IS NULL AND expires_at > now()`, [card.id]);
  const ins = await ctx.db.query(
    `INSERT INTO qr_sessions(card_id, token_hash, short_code_hash, expires_at)
     VALUES ($1,$2,'pending', now() + make_interval(secs => $3)) RETURNING id, expires_at`,
    [card.id, sha256(token), ctx.cfg.qrTtlSeconds],
  );
  const id = ins.rows[0].id as string;
  await ctx.db.query('UPDATE qr_sessions SET short_code_hash=$2 WHERE id=$1', [id, sha256(id + ':' + short)]);
  const payload = QR_PREFIX + token;
  const svg = await QRCode.toString(payload, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#000000', light: '#ffffff' } });
  return { id, payload, svg, short_code: short, card_code: card.public_code, expires_at: ins.rows[0].expires_at, ttl: ctx.cfg.qrTtlSeconds };
}

/** Khách kiểm tra mã QR của mình đã được quầy quét chưa (để làm mới / báo trạng thái). */
export async function qrStatus(ctx: Ctx, userId: string, qrId: string) {
  if (!/^[0-9a-f-]{36}$/.test(qrId)) throw new AppError('NOT_FOUND');
  const r = await ctx.db.query(
    `SELECT q.consumed_at, q.expires_at FROM qr_sessions q JOIN cards c ON c.id=q.card_id JOIN wallets w ON w.id=c.wallet_id
     WHERE q.id=$1 AND w.user_id=$2`,
    [qrId, userId],
  );
  const q = r.rows[0];
  if (!q) throw new AppError('NOT_FOUND');
  return { status: q.consumed_at ? 'scanned' : new Date(q.expires_at) < new Date() ? 'expired' : 'active' };
}
