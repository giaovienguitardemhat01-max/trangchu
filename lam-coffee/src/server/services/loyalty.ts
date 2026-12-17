import type pg from 'pg';
import type { Tx } from '../db.js';
import { AppError } from '../errors.js';
import type { Actor, Ctx } from '../context.js';
import { getStore, type StoreSettings } from './store.js';
import { postTransaction } from './ledger.js';

// ---------------- Cấp độ thành viên ----------------
export interface Tier { name: string; min_topup: number; extra_percent: number }
export const DEFAULT_TIERS: Tier[] = [
  { name: 'Thành viên', min_topup: 0, extra_percent: 0 },
  { name: 'Bạc', min_topup: 3_000_000, extra_percent: 2 },
  { name: 'Vàng', min_topup: 10_000_000, extra_percent: 5 },
  { name: 'Kim cương', min_topup: 30_000_000, extra_percent: 8 },
];
export const tiersOf = (s: StoreSettings): Tier[] => (Array.isArray(s.tiers) && s.tiers.length ? s.tiers : DEFAULT_TIERS);

/** Cấp độ theo tổng tiền đã nạp (không tính tiền tặng / thưởng). */
export function tierFor(s: StoreSettings, totalTopup: number) {
  const ts = [...tiersOf(s)].sort((a, b) => a.min_topup - b.min_topup);
  let i = 0;
  ts.forEach((t, k) => { if (totalTopup >= t.min_topup) i = k; });
  const next = ts[i + 1];
  return { name: ts[i].name, level: i, extra_percent: ts[i].extra_percent, total_topup: totalTopup,
    next: next ? { name: next.name, min_topup: next.min_topup, remaining: next.min_topup - totalTopup, extra_percent: next.extra_percent } : null };
}
export async function totalTopup(c: Tx | pg.Pool, walletId: string): Promise<number> {
  const r = await c.query(`SELECT COALESCE(sum(amount),0)::bigint AS n FROM transactions WHERE wallet_id=$1 AND kind='TOPUP'`, [walletId]);
  return Number(r.rows[0].n);
}
export async function walletTier(c: Tx | pg.Pool, s: StoreSettings, walletId: string) { return tierFor(s, await totalTopup(c, walletId)); }

/** Tiền tặng khi nạp = % khuyến mãi chung + % ưu đãi theo cấp độ (cấp độ tính cả lần nạp này). */
export function topupBonus(s: StoreSettings, amount: number, totalBefore: number) {
  const tier = tierFor(s, totalBefore + amount);
  const base = s.bonus_percent > 0 && !(s.bonus_min_topup && amount < s.bonus_min_topup) ? s.bonus_percent : 0;
  const pct = base + (tier.extra_percent || 0);
  return { amount: pct > 0 ? Math.floor((amount * pct) / 100) : 0, percent: pct, base_percent: base, tier };
}

export function validateTiers(v: unknown): Tier[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > 6) throw new AppError('VALIDATION', 'Cần từ 1 đến 6 cấp độ.');
  const ts = v.map((x) => {
    const name = typeof x?.name === 'string' ? x.name.trim().slice(0, 30) : '';
    const min = Number(x?.min_topup), ex = Number(x?.extra_percent);
    if (!name) throw new AppError('VALIDATION', 'Nhập tên cấp độ.');
    if (!Number.isSafeInteger(min) || min < 0) throw new AppError('VALIDATION', 'Mức tổng nạp của cấp độ phải là số nguyên ≥ 0.');
    if (!Number.isInteger(ex) || ex < 0 || ex > 50) throw new AppError('VALIDATION', '% tặng thêm theo cấp độ phải từ 0 đến 50.');
    return { name, min_topup: min, extra_percent: ex };
  }).sort((a, b) => a.min_topup - b.min_topup);
  if (ts[0].min_topup !== 0) throw new AppError('VALIDATION', 'Cấp độ đầu tiên phải bắt đầu từ 0 đ.');
  if (new Set(ts.map((t) => t.min_topup)).size !== ts.length) throw new AppError('VALIDATION', 'Mỗi cấp độ cần một mức tổng nạp khác nhau.');
  return ts;
}

// ---------------- Nhiệm vụ ----------------
export type MissionKey = 'first_purchase' | 'visits_week' | 'spend_month' | 'combo_month';
export interface Mission { key: MissionKey; enabled: boolean; reward: number; target?: number; min_items?: number; reward_type?: 'voucher' | 'cash'; min_order?: number; valid_days?: number }
// Mặc định thưởng VOUCHER có hạn dùng, kèm mức đơn tối thiểu để khách gọi thêm món (upsell).
export const DEFAULT_MISSIONS: Mission[] = [
  { key: 'first_purchase', enabled: true, reward: 10_000, reward_type: 'voucher', min_order: 50_000, valid_days: 7 },
  { key: 'visits_week', enabled: true, target: 5, reward: 20_000, reward_type: 'voucher', min_order: 80_000, valid_days: 7 },
  { key: 'spend_month', enabled: true, target: 1_000_000, reward: 50_000, reward_type: 'voucher', min_order: 150_000, valid_days: 14 },
  { key: 'combo_month', enabled: true, target: 3, min_items: 2, reward: 30_000, reward_type: 'voucher', min_order: 100_000, valid_days: 7 },
];
const KEYS: MissionKey[] = ['first_purchase', 'visits_week', 'spend_month', 'combo_month'];
export const missionsOf = (s: StoreSettings): Mission[] => {
  const cur = Array.isArray(s.missions) ? s.missions : [];
  return DEFAULT_MISSIONS.map((d) => ({ ...d, ...(cur.find((m) => m.key === d.key) || {}) }));
};
const fmt = (n: number) => new Intl.NumberFormat('vi-VN').format(n);
export function rewardText(m: Mission) {
  return m.reward_type === 'cash' ? `+${fmt(m.reward)} đ vào thẻ` : `Voucher giảm ${fmt(m.reward)} đ${m.min_order ? ` cho đơn từ ${fmt(m.min_order)} đ` : ''} · dùng trong ${m.valid_days} ngày`;
}
export function missionText(m: Mission) {
  return { ...missionTitle(m), reward_text: rewardText(m) };
}
function missionTitle(m: Mission) {
  switch (m.key) {
    case 'first_purchase': return { title: 'Ly đầu tiên bằng thẻ', desc: 'Thanh toán lần đầu bằng thẻ LAM', period: 'Một lần' };
    case 'visits_week': return { title: `Ghé quán ${m.target} lần trong tuần`, desc: `Thanh toán bằng thẻ ${m.target} lần trong một tuần (thứ Hai – Chủ nhật)`, period: 'Mỗi tuần' };
    case 'spend_month': return { title: `Chi tiêu ${fmt(m.target!)} đ trong tháng`, desc: `Tổng thanh toán bằng thẻ trong tháng đạt ${fmt(m.target!)} đ`, period: 'Mỗi tháng' };
    case 'combo_month': return { title: `${m.target} đơn từ ${m.min_items} món trong tháng`, desc: `Gọi từ ${m.min_items} món trở lên trong một lần thanh toán, ${m.target} lần trong tháng`, period: 'Mỗi tháng' };
  }
}

export function validateMissions(v: unknown): Mission[] {
  if (!Array.isArray(v)) throw new AppError('VALIDATION', 'Cấu hình nhiệm vụ không hợp lệ.');
  return KEYS.map((key) => {
    const d = DEFAULT_MISSIONS.find((x) => x.key === key)!;
    const x = v.find((m) => m?.key === key) || d;
    const int = (n: unknown, lo: number, hi: number, label: string) => { const k = Number(n); if (!Number.isSafeInteger(k) || k < lo || k > hi) throw new AppError('VALIDATION', `${label} không hợp lệ.`); return k; };
    const m: Mission = { key, enabled: x.enabled !== false, reward: int(x.reward ?? d.reward, 1000, 1_000_000, 'Giá trị thưởng nhiệm vụ (1.000 – 1.000.000 đ)'), reward_type: x.reward_type === 'cash' ? 'cash' : 'voucher' };
    if (m.reward_type === 'voucher') {
      m.min_order = int(x.min_order ?? d.min_order, 0, 10_000_000, 'Đơn tối thiểu để dùng voucher');
      m.valid_days = int(x.valid_days ?? d.valid_days, 1, 365, 'Số ngày hạn dùng voucher (1 – 365)');
      if (m.min_order && m.min_order <= m.reward) throw new AppError('VALIDATION', 'Đơn tối thiểu phải lớn hơn giá trị voucher.');
    }
    if (key === 'visits_week') m.target = int(x.target ?? d.target, 2, 50, 'Số lần ghé trong tuần');
    if (key === 'spend_month') m.target = int(x.target ?? d.target, 10_000, 100_000_000, 'Mức chi tiêu trong tháng');
    if (key === 'combo_month') { m.target = int(x.target ?? d.target, 1, 50, 'Số đơn trong tháng'); m.min_items = int(x.min_items ?? d.min_items, 2, 20, 'Số món mỗi đơn'); }
    return m;
  });
}

/** Kỳ hiện tại theo giờ cửa hàng: tuần ISO (bắt đầu thứ Hai) / tháng. */
async function periods(c: Tx | pg.Pool, storeId: string) {
  const r = await c.query(
    `SELECT to_char(now() AT TIME ZONE s.timezone, 'IYYY-"W"IW') AS week, to_char(now() AT TIME ZONE s.timezone, 'YYYY-MM') AS month,
            (date_trunc('week', now() AT TIME ZONE s.timezone) AT TIME ZONE s.timezone) AS week_start,
            (date_trunc('month', now() AT TIME ZONE s.timezone) AT TIME ZONE s.timezone) AS month_start
     FROM stores s WHERE s.id=$1`, [storeId]);
  return r.rows[0] as { week: string; month: string; week_start: Date; month_start: Date };
}

/** Tiến độ các nhiệm vụ của một ví (chỉ tính thanh toán chưa bị hoàn). */
export async function missionProgress(c: Tx | pg.Pool, storeId: string, s: StoreSettings, walletId: string) {
  const per = await periods(c, storeId);
  const r = await c.query(
    `SELECT count(*)::int AS all_count,
            count(*) FILTER (WHERE t.created_at >= $2)::int AS week_count,
            COALESCE(sum(t.amount) FILTER (WHERE t.created_at >= $3),0)::bigint AS month_spend,
            count(*) FILTER (WHERE t.created_at >= $3 AND t.items IS NOT NULL
              AND (SELECT COALESCE(sum((li->>'qty')::int),0) FROM jsonb_array_elements(t.items) li) >= $4)::int AS month_combo
     FROM transactions t WHERE t.wallet_id=$1 AND t.kind='DEBIT'
       AND NOT EXISTS (SELECT 1 FROM transactions r WHERE r.original_tx_id=t.id AND r.kind='REFUND')`,
    [walletId, per.week_start, per.month_start, missionsOf(s).find((m) => m.key === 'combo_month')!.min_items || 2],
  );
  const x = r.rows[0];
  const done = await c.query('SELECT mission_key, period FROM mission_completions WHERE wallet_id=$1', [walletId]);
  const has = (k: string, p: string) => done.rows.some((d) => d.mission_key === k && d.period === p);
  return missionsOf(s).filter((m) => m.enabled).map((m) => {
    const period = m.key === 'first_purchase' ? 'once' : m.key === 'visits_week' ? per.week : per.month;
    const progress = m.key === 'first_purchase' ? Math.min(1, x.all_count) : m.key === 'visits_week' ? x.week_count : m.key === 'spend_month' ? Number(x.month_spend) : x.month_combo;
    const target = m.key === 'first_purchase' ? 1 : m.target!;
    return { ...m, ...missionText(m), period_key: period, progress: Math.min(progress, target), target, done: has(m.key, period) };
  });
}

/**
 * Sau mỗi lần thanh toán (cùng DB transaction): nhiệm vụ nào vừa đạt mà kỳ này chưa thưởng thì ghi thưởng vào thẻ.
 * Khóa chính (ví, nhiệm vụ, kỳ) bảo đảm không bao giờ thưởng hai lần.
 */
export async function awardMissions(c: Tx, p: { storeId: string; walletId: string; cardId: string | null; actorUserId: string; debitTxId: string; idempotencyKey: string; requestHash: string; requestId?: string; ip?: string }) {
  const { settings } = await getStore(c, p.storeId);
  const list = await missionProgress(c, p.storeId, settings, p.walletId);
  const out: { key: string; title: string; amount: number }[] = [];
  for (const m of list) {
    if (m.done || m.progress < m.target) continue;
    const placeholder = await c.query('SELECT 1 FROM mission_completions WHERE wallet_id=$1 AND mission_key=$2 AND period=$3', [p.walletId, m.key, m.period_key]);
    if (placeholder.rows[0]) continue;
    if (m.reward_type === 'cash') {
      const txId = await postTransaction(c, {
        storeId: p.storeId, walletId: p.walletId, cardId: p.cardId, actorUserId: p.actorUserId, kind: 'BONUS', amount: m.reward,
        idempotencyKey: `${p.idempotencyKey}:m:${m.key}`, requestHash: p.requestHash, originalTxId: p.debitTxId, missionKey: m.key,
        note: `Thưởng nhiệm vụ: ${m.title}`, requestId: p.requestId, ip: p.ip,
      });
      await c.query('INSERT INTO mission_completions(wallet_id, mission_key, period, tx_id, reward) VALUES ($1,$2,$3,$4,$5)', [p.walletId, m.key, m.period_key, txId, m.reward]);
    } else {
      const v = await c.query(
        `INSERT INTO vouchers(store_id, wallet_id, mission_key, title, value, min_order, expires_at, earned_tx_id)
         VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7), $8) RETURNING id`,
        [p.storeId, p.walletId, m.key, m.title, m.reward, m.min_order || 0, m.valid_days || 7, p.debitTxId],
      );
      await c.query('INSERT INTO mission_completions(wallet_id, mission_key, period, voucher_id, reward) VALUES ($1,$2,$3,$4,$5)', [p.walletId, m.key, m.period_key, v.rows[0].id, m.reward]);
    }
    out.push({ key: m.key, title: m.title, amount: m.reward });
  }
  return out;
}

/** Khách xem cấp độ + nhiệm vụ của mình. */
export async function myLoyalty(ctx: Ctx, actor: Actor) {
  const w = await ctx.db.query('SELECT id FROM wallets WHERE user_id=$1 AND store_id=$2', [actor.userId, ctx.storeId]);
  if (!w.rows[0]) throw new AppError('NOT_FOUND');
  const { settings } = await getStore(ctx.db, ctx.storeId);
  const tier = await walletTier(ctx.db, settings, w.rows[0].id);
  const missions = await missionProgress(ctx.db, ctx.storeId, settings, w.rows[0].id);
  const earned = await ctx.db.query('SELECT COALESCE(sum(reward),0)::bigint AS n, count(*)::int AS c FROM mission_completions WHERE wallet_id=$1', [w.rows[0].id]);
  return { tier, tiers: tiersOf(settings), bonus_percent: settings.bonus_percent, missions, rewards_total: Number(earned.rows[0].n), rewards_count: earned.rows[0].c, vouchers: await walletVouchers(ctx.db, w.rows[0].id, true) };
}

// ---------------- Voucher ----------------
const V_COLS = 'id, title, value, min_order, expires_at, status, used_at, created_at';
/** Voucher còn dùng được của ví (hoặc cả đã dùng/hết hạn gần đây khi all=true). */
export async function walletVouchers(c: Tx | pg.Pool, walletId: string, all = false) {
  const r = await c.query(
    `SELECT ${V_COLS}, (status='active' AND expires_at > now()) AS usable FROM vouchers WHERE wallet_id=$1
     ${all ? "AND (status='active' OR used_at > now() - interval '30 days') AND expires_at > now() - interval '30 days'" : "AND status='active' AND expires_at > now()"}
     ORDER BY (status='active' AND expires_at > now()) DESC, expires_at LIMIT 30`,
    [walletId],
  );
  return r.rows.map((v) => ({ ...v, value: Number(v.value), min_order: Number(v.min_order) }));
}

/**
 * Dùng voucher trong cùng DB transaction với giao dịch trừ tiền: khóa voucher, kiểm tra còn hạn, đúng ví,
 * tổng hóa đơn ≥ mức tối thiểu. Trả về số tiền giảm. Số tiền trừ thẻ = tổng hóa đơn − giảm.
 */
export async function lockVoucher(c: Tx, walletId: string, voucherId: string, charged: number) {
  const r = await c.query(`SELECT id, value, min_order, status, expires_at FROM vouchers WHERE id::text=$1 AND wallet_id=$2 FOR UPDATE`, [voucherId, walletId]);
  const v = r.rows[0];
  if (!v || v.status !== 'active' || new Date(v.expires_at) <= new Date()) throw new AppError('VOUCHER_INVALID', 'Voucher đã dùng hoặc đã hết hạn.');
  const value = Number(v.value), gross = charged + value;
  if (gross < Number(v.min_order)) throw new AppError('VOUCHER_INVALID', `Voucher chỉ dùng cho đơn từ ${fmt(Number(v.min_order))} đ.`);
  return { id: v.id as string, value, gross };
}
export async function markVoucherUsed(c: Tx, voucherId: string, txId: string) {
  await c.query(`UPDATE vouchers SET status='used', used_tx_id=$2, used_at=now() WHERE id=$1`, [voucherId, txId]);
}
