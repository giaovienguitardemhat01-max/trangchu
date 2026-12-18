import type pg from 'pg';
import type { Tx } from '../db.js';
import { AppError } from '../errors.js';
import { audit } from './audit.js';

export type Kind = 'TOPUP' | 'DEBIT' | 'REFUND' | 'BONUS';

export interface PostInput {
  storeId: string;
  walletId: string;
  cardId: string | null;
  actorUserId: string;
  kind: Kind;
  amount: number;
  idempotencyKey: string;
  requestHash: string;
  paymentMethod?: 'cash' | 'bank_transfer_verified' | null;
  externalReference?: string | null;
  note?: string | null;
  originalTxId?: string | null;
  reason?: string | null;
  topupRequestId?: string | null;
  checkoutId?: string | null;
  channel?: 'counter' | 'self';
  items?: unknown[] | null;
  missionKey?: string | null;
  voucherId?: string | null;
  discount?: number | null;
  requestId?: string;
  ip?: string;
}

/**
 * Ghi một giao dịch: khóa wallet (FOR UPDATE), kiểm tra số dư, cập nhật balance,
 * ghi transaction + ledger + audit trong CÙNG một DB transaction (caller sở hữu `c`).
 */
export async function postTransaction(c: Tx, p: PostInput) {
  const w = await c.query('SELECT id, balance FROM wallets WHERE id=$1 AND store_id=$2 FOR UPDATE', [p.walletId, p.storeId]);
  if (!w.rows[0]) throw new AppError('NOT_FOUND');
  const before: number = w.rows[0].balance;
  const delta = p.kind === 'DEBIT' ? -p.amount : p.amount;
  if (before + delta < 0) throw new AppError('INSUFFICIENT_BALANCE');
  const after = before + delta;
  const seq = await c.query(`SELECT nextval('tx_code_seq') AS n`);
  const code = 'GD' + String(seq.rows[0].n).padStart(6, '0');
  const tx = await c.query(
    `INSERT INTO transactions(code, wallet_id, card_id, store_id, actor_user_id, kind, amount, balance_before, balance_after,
       idempotency_key, request_hash, payment_method, external_reference, note, original_tx_id, reason, topup_request_id, checkout_id, channel, items, mission_key, voucher_id, discount)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING id, created_at`,
    [code, p.walletId, p.cardId, p.storeId, p.actorUserId, p.kind, p.amount, before, after, p.idempotencyKey, p.requestHash,
      p.paymentMethod ?? null, p.externalReference ?? null, p.note ?? null, p.originalTxId ?? null, p.reason ?? null,
      p.topupRequestId ?? null, p.checkoutId ?? null, p.channel ?? 'counter', p.items ? JSON.stringify(p.items) : null, p.missionKey ?? null, p.voucherId ?? null, p.discount ?? null],
  );
  const txId = tx.rows[0].id as string;
  await c.query('INSERT INTO ledger_entries(transaction_id, wallet_id, signed_delta, effective_at) VALUES ($1,$2,$3,$4)', [txId, p.walletId, delta, tx.rows[0].created_at]);
  const upd = await c.query('UPDATE wallets SET balance=$2, version=version+1 WHERE id=$1 AND balance=$3 RETURNING balance', [p.walletId, after, before]);
  if (!upd.rows[0]) throw new AppError('CONFLICT_BALANCE');
  await audit(c, {
    storeId: p.storeId, actorUserId: p.actorUserId, action: `tx.${p.kind.toLowerCase()}`, targetType: 'transaction', targetId: txId,
    requestId: p.requestId, ip: p.ip, metadata: { code, amount: p.amount, before, after, method: p.paymentMethod ?? null, original: p.originalTxId ?? null, channel: p.channel ?? 'counter' },
  });
  return txId;
}

const RECEIPT_SQL = `
  SELECT t.id, t.code, t.kind, t.amount, t.balance_before, t.balance_after, t.status, t.payment_method, t.external_reference, t.channel, t.items,
         t.note, t.reason, t.created_at, t.idempotency_key, t.request_hash, t.original_tx_id, t.actor_user_id, t.wallet_id,
         c.public_code AS card_code, au.display_name AS actor_name, cu.display_name AS customer_name,
         o.code AS original_code, (SELECT r.code FROM transactions r WHERE r.original_tx_id=t.id AND r.kind='REFUND') AS refund_code,
         (SELECT json_build_object('code', b.code, 'amount', b.amount, 'balance_after', b.balance_after) FROM transactions b WHERE b.original_tx_id=t.id AND b.kind='BONUS' AND b.mission_key IS NULL) AS bonus,
         (SELECT json_agg(json_build_object('code', m.code, 'amount', m.amount, 'note', m.note, 'balance_after', m.balance_after) ORDER BY m.created_at, m.code) FROM transactions m WHERE m.original_tx_id=t.id AND m.kind='BONUS' AND m.mission_key IS NOT NULL) AS rewards,
         t.discount, (SELECT json_build_object('title', vu.title, 'value', vu.value) FROM vouchers vu WHERE vu.id=t.voucher_id) AS voucher_used,
         (SELECT json_agg(json_build_object('title', ve.title, 'value', ve.value, 'min_order', ve.min_order, 'expires_at', ve.expires_at, 'kind', ve.kind, 'percent', ve.percent) ORDER BY ve.created_at) FROM vouchers ve WHERE ve.earned_tx_id=t.id) AS vouchers_earned
  FROM transactions t
  LEFT JOIN cards c ON c.id=t.card_id
  JOIN users au ON au.id=t.actor_user_id
  JOIN wallets w ON w.id=t.wallet_id JOIN users cu ON cu.id=w.user_id
  LEFT JOIN transactions o ON o.id=t.original_tx_id`;

export async function getReceipt(c: pg.Pool | Tx, where: string, params: unknown[]) {
  const r = await c.query(`${RECEIPT_SQL} WHERE ${where}`, params);
  return r.rows[0] || null;
}

export function publicReceipt(t: Record<string, unknown>) {
  if (!t) return null;
  return {
    id: t.id, code: t.code, kind: t.kind, amount: t.amount, balance_before: t.balance_before, balance_after: t.balance_after,
    status: t.status, channel: t.channel, items: t.items ?? null, rewards: t.rewards ?? null, discount: t.discount ?? null, voucher_used: t.voucher_used ?? null, vouchers_earned: t.vouchers_earned ?? null, payment_method: t.payment_method, external_reference: t.external_reference, note: t.note, reason: t.reason,
    created_at: t.created_at, card_code: t.card_code, actor_name: t.actor_name, customer_name: t.customer_name,
    original_code: t.original_code, refund_code: t.refund_code, bonus: t.bonus ?? null,
  };
}

/**
 * Idempotency: cùng (actor, key) + cùng payload => trả giao dịch cũ; payload khác => IDEMPOTENCY_CONFLICT.
 */
export async function findIdempotent(c: pg.Pool | Tx, actorUserId: string, key: string, hash: string) {
  const t = await getReceipt(c, 't.actor_user_id=$1 AND t.idempotency_key=$2', [actorUserId, key]);
  if (!t) return null;
  if (t.request_hash !== hash) throw new AppError('IDEMPOTENCY_CONFLICT');
  return t;
}

export function validateIdempotencyKey(k: unknown): string {
  if (typeof k !== 'string' || !/^[A-Za-z0-9_-]{16,80}$/.test(k)) throw new AppError('VALIDATION', 'Thiếu hoặc sai Idempotency-Key.');
  return k;
}

/** Chạy commit có idempotency; xử lý đua cùng key bằng unique constraint. */
export async function runIdempotent(
  db: pg.Pool, actorUserId: string, key: string, hash: string, commit: () => Promise<string>,
): Promise<{ receipt: ReturnType<typeof publicReceipt>; replayed: boolean }> {
  const prev = await findIdempotent(db, actorUserId, key, hash);
  if (prev) return { receipt: publicReceipt(prev), replayed: true };
  try {
    const txId = await commit();
    return { receipt: publicReceipt(await getReceipt(db, 't.id=$1', [txId])), replayed: false };
  } catch (e) {
    const err = e as { code?: string; constraint?: string };
    // Request đồng thời cùng key: request kia có thể đã commit (unique key hoặc checkout đã tiêu thụ).
    const again = await findIdempotent(db, actorUserId, key, hash);
    if (again) return { receipt: publicReceipt(again), replayed: true };
    if (err.code === '23505' && err.constraint === 'tx_one_per_checkout') throw new AppError('CHECKOUT_CONSUMED');
    if (err.code === '23505' && err.constraint === 'tx_one_refund_per_original') throw new AppError('ALREADY_REFUNDED');
    if (err.code === '23505' && (err.constraint === 'tx_one_bonus_per_topup' || err.constraint === 'tx_one_reward_per_mission' || err.constraint === 'mission_completions_pkey')) throw new AppError('CONFLICT_BALANCE');
    if (err.code === '23505' && err.constraint === 'tx_one_per_topup_request') throw new AppError('REQUEST_NOT_PENDING');
    if (err.code === '23505' && err.constraint === 'tx_one_use_per_voucher') throw new AppError('VOUCHER_INVALID', 'Voucher đã được dùng.');
    if (err.code === '23514') throw new AppError('CONFLICT_BALANCE');
    throw e;
  }
}
