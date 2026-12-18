import { seedDefaultMenu } from './menu.js';
import type pg from 'pg';
import type { Mission, Tier } from './loyalty.js';

export interface StoreSettings {
  topup_min: number | null;      // null = chưa chốt, không áp dụng
  topup_max: number | null;
  debit_max: number | null;
  support_phone: string | null;
  bonus_percent: number;         // % tặng thêm khi nạp (0 = tắt)
  bonus_min_topup: number | null; // mức nạp tối thiểu để được tặng (null = mọi mức)
  self_pay_enabled: boolean;      // khách tự quét QR quán để tự trừ tiền
  self_pay_max: number | null;    // hạn mức mỗi lần khách tự thanh toán (null = theo debit_max)
  topup_presets?: number[];
  bank_bin?: string | null;        // ngân hàng nhận chuyển khoản (mã BIN NAPAS)
  bank_account?: string | null;
  bank_holder?: string | null;       // các nút nạp nhanh (quầy + khách)
  bonus_until?: string | null;      // ưu đãi % khi nạp áp dụng đến hết ngày này (YYYY-MM-DD, giờ VN); null = chưa đặt hạn
  side_categories?: string[];
  menu_enabled?: boolean;          // bấm món để tính tiền (mặc định tắt: chỉ thẻ thành viên)      // nhóm món tính là "món ăn kèm" cho voucher món ăn kèm
  tiers?: Tier[];                 // cấp độ thành viên (không đặt = mặc định)
  missions?: Mission[];           // nhiệm vụ thưởng (không đặt = mặc định)
}

export const DEFAULT_SETTINGS: StoreSettings = { topup_min: 1_000_000, topup_max: null, debit_max: null, support_phone: null, bonus_percent: 20, bonus_min_topup: null, self_pay_enabled: true, self_pay_max: null }; // 20% = chương trình khuyến mãi hiện tại

const todayVN = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(d);
/** Ưu đãi % khi nạp còn hiệu lực hôm nay? */
export const promoActive = (s: StoreSettings, now = new Date()) => s.bonus_percent > 0 && (!s.bonus_until || todayVN(now) <= s.bonus_until);
/** % ưu đãi đang áp dụng (0 nếu đã hết hạn). */
export const activeBonusPercent = (s: StoreSettings) => (promoActive(s) ? s.bonus_percent : 0);
export const DEFAULT_SIDE_CATEGORIES = ['Topping', 'Bánh & bánh bao', 'Ăn vặt'];
export const sideCategoriesOf = (s: StoreSettings) => (Array.isArray(s.side_categories) ? s.side_categories : DEFAULT_SIDE_CATEGORIES);
export const DEFAULT_TOPUP_PRESETS = [1_000_000, 2_000_000, 5_000_000];
export const presetsOf = (s: StoreSettings) => (Array.isArray(s.topup_presets) && s.topup_presets.length ? s.topup_presets : DEFAULT_TOPUP_PRESETS);

/** Tiền tặng (làm tròn xuống tới đồng). */
export function bonusFor(s: StoreSettings, amount: number): number {
  if (!s.bonus_percent || s.bonus_percent <= 0) return 0;
  if (s.bonus_min_topup && amount < s.bonus_min_topup) return 0;
  return Math.floor((amount * s.bonus_percent) / 100);
}

/** MVP một cửa hàng: lấy cửa hàng đầu tiên, tạo nếu chưa có. */
export async function ensureStore(db: pg.Pool, name: string): Promise<string> {
  const r = await db.query('SELECT id FROM stores ORDER BY created_at LIMIT 1');
  if (r.rows[0]) return r.rows[0].id;
  const ins = await db.query('INSERT INTO stores(name, settings) VALUES ($1,$2) RETURNING id', [name, DEFAULT_SETTINGS]);
  await seedDefaultMenu(db, ins.rows[0].id);
  return ins.rows[0].id;
}

export async function getStore(c: pg.Pool | pg.PoolClient, storeId: string) {
  const r = await c.query('SELECT id, name, timezone, settings FROM stores WHERE id=$1', [storeId]);
  const s = r.rows[0];
  return { ...s, settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) } as StoreSettings };
}
