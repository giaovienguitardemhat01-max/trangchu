/** Nạp tối thiểu, cấp độ thành viên (tặng thêm % theo tổng nạp) và nhiệm vụ thưởng tiền vào thẻ. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Agent, key, loginAs, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';
import { DEFAULT_MISSIONS as ALL_MISSIONS, DEFAULT_TIERS } from '../src/server/services/loyalty.js';
const DEFAULT_MISSIONS = ALL_MISSIONS;

let env: TestEnv;
let owner: Agent, staff: Agent, cus: Agent;
const PHONE = '+84909888777';
let menu: { id: string; name: string; price: number }[];
const item = (n: string) => menu.find((x) => x.name === n)!;

async function counterTopup(amount: number) {
  const lk = await staff.post('/api/pos/lookup', { card_code: '0909888777' });
  return staff.post('/api/pos/transactions', { checkout_id: lk.json.checkout_id, kind: 'TOPUP', amount, payment_method: 'cash' }, { 'idempotency-key': key() });
}
const pay = (items: { id: string; qty: number }[], k = key()) => {
  const amount = items.reduce((s, x) => s + menu.find((m) => m.id === x.id)!.price * x.qty, 0);
  return cus.post('/api/me/pay', { amount, items }, { 'idempotency-key': k });
};

beforeAll(async () => {
  env = await setup();
  owner = await loginAs(env, SEED.owner.phone); staff = await loginAs(env, SEED.staff.phone);
  const m = await staff.post('/api/pos/members', { display_name: 'Khách Hạng', phone: '0909888777' });
  expect(m.status).toBe(200);
  cus = await loginAs(env, PHONE);
  menu = (await staff.get('/api/menu')).json.items;
  await owner.patch('/api/admin/settings', { menu_enabled: true });
});
afterAll(async () => { await env.app.close(); });
beforeEach(() => { Object.values(env.ctx.limits).forEach((l) => l.reset()); });

describe('Nạp tối thiểu + cấp độ thành viên', () => {
  it('Nạp tối thiểu 1.000.000 đ được áp dụng ở quầy và khi khách tạo yêu cầu nạp', async () => {
    await owner.patch('/api/admin/settings', { topup_min: 1_000_000, bonus_percent: 20, tiers: DEFAULT_TIERS });
    expect((await new Agent(env.app).get('/api/auth/config')).json).toMatchObject({ topup_min: 1_000_000, tiers: DEFAULT_TIERS });
    expect((await counterTopup(500_000)).json.error.code).toBe('LIMIT_EXCEEDED');
    expect((await cus.post('/api/me/topup-requests', { amount: 900_000 })).json.error.code).toBe('LIMIT_EXCEEDED');
  });

  it('Thành viên: nạp 1tr tặng 20%; nạp tiếp 2tr chạm hạng Bạc (3tr) tặng 20% + 2% = 22%', async () => {
    const a = await counterTopup(1_000_000);
    expect(a.json.receipt.bonus.amount).toBe(200_000);
    const lk = await staff.post('/api/pos/lookup', { card_code: '0909888777' });
    expect(lk.json.tier).toMatchObject({ name: 'Thành viên', total_topup: 1_000_000 });
    const pv = await staff.post('/api/pos/transactions/preview', { checkout_id: lk.json.checkout_id, kind: 'TOPUP', amount: 2_000_000, payment_method: 'cash' });
    expect(pv.json).toMatchObject({ bonus: 440_000, bonus_percent: 22, tier_after: 'Bạc' });
    const b = await staff.post('/api/pos/transactions', { checkout_id: lk.json.checkout_id, kind: 'TOPUP', amount: 2_000_000, payment_method: 'cash' }, { 'idempotency-key': key() });
    expect(b.json.receipt.bonus.amount).toBe(440_000);
    const l = (await cus.get('/api/me/loyalty')).json;
    expect(l.tier).toMatchObject({ name: 'Bạc', extra_percent: 2, total_topup: 3_000_000, next: { name: 'Vàng', remaining: 7_000_000 } });
    expect((await cus.get('/api/me/wallet')).json.balance).toBe(3_640_000);
  });

  it('Chủ quán tự đặt mức nạp tối thiểu và các nút nạp nhanh', async () => {
    expect((await new Agent(env.app).get('/api/auth/config')).json.topup_presets).toEqual([1_000_000, 2_000_000, 5_000_000]);
    expect((await owner.patch('/api/admin/settings', { topup_presets: [500_000] })).status).toBe(400);
    expect((await owner.patch('/api/admin/settings', { topup_presets: [1, 2, 3, 4, 5].map((x) => x * 1_000_000) })).status).toBe(400);
    const r = await owner.patch('/api/admin/settings', { topup_min: 500_000, topup_presets: ['3.000.000', 500_000, '1.000.000'] });
    expect(r.json.settings).toMatchObject({ topup_min: 500_000, topup_presets: [500_000, 1_000_000, 3_000_000] });
    expect((await cus.get('/api/me')).json.store.topup_presets).toEqual([500_000, 1_000_000, 3_000_000]);
    await owner.patch('/api/admin/settings', { topup_min: 1_000_000, topup_presets: [1_000_000, 2_000_000, 5_000_000] });
  });

  it('Ưu đãi % có hạn: hết hạn thì chỉ còn % theo hạng; trang chủ báo 0%', async () => {
    const y = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    expect((await owner.patch('/api/admin/settings', { bonus_until: '31/12/2026' })).status).toBe(400);
    await owner.patch('/api/admin/settings', { bonus_until: y });
    expect((await new Agent(env.app).get('/api/auth/config')).json).toMatchObject({ bonus_percent: 0, bonus_until: y });
    const r = await counterTopup(1_000_000); // hạng Bạc (+2%) → chỉ tặng 2%
    expect(r.json.receipt.bonus.amount).toBe(20_000);
    const future = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    await owner.patch('/api/admin/settings', { bonus_until: future });
    expect((await new Agent(env.app).get('/api/auth/config')).json).toMatchObject({ bonus_percent: 20, bonus_until: future });
    await owner.patch('/api/admin/settings', { bonus_until: null });
  });

  it('Chủ quán sửa cấp độ; cấu hình sai bị chặn', async () => {
    expect((await owner.patch('/api/admin/settings', { tiers: [{ name: 'A', min_topup: 100, extra_percent: 1 }] })).status).toBe(400);
    expect((await owner.patch('/api/admin/settings', { tiers: [{ name: 'A', min_topup: 0, extra_percent: 99 }] })).status).toBe(400);
    expect((await staff.patch('/api/admin/settings', { tiers: DEFAULT_TIERS })).status).toBe(403);
    const r = await owner.patch('/api/admin/settings', { tiers: [...DEFAULT_TIERS.slice(0, 1), { name: 'Bạc', min_topup: 2_000_000, extra_percent: 3 }] });
    expect(r.json.settings.tiers[1]).toMatchObject({ name: 'Bạc', extra_percent: 3 });
    expect((await cus.get('/api/me/loyalty')).json.tier).toMatchObject({ name: 'Bạc', extra_percent: 3, next: null });
    await owner.patch('/api/admin/settings', { tiers: DEFAULT_TIERS });
  });
});

describe('Nhiệm vụ chuỗi check-in thưởng tiền (tuỳ chọn)', () => {
  it('Chủ quán chọn thưởng tiền: đạt chuỗi (đặt 1 ngày để thử) → +10k vào thẻ đúng 1 lần; quầy cũng chấm; tắt thì không thưởng; đối soát khớp', async () => {
    await owner.patch('/api/admin/settings', { missions: DEFAULT_MISSIONS.map((m) => (m.key === 'streak_5' ? { ...m, target: 1, reward_type: 'cash' } : m)) });
    const den = item('Đen (Nóng/Đá)');
    const r1 = await pay([{ id: den.id, qty: 1 }]);
    expect(r1.json.receipt.rewards).toEqual([expect.objectContaining({ amount: 10_000, note: 'Thưởng nhiệm vụ: Chuỗi 1 ngày check-in' })]);
    expect((await pay([{ id: den.id, qty: 1 }])).json.receipt.rewards).toBeNull();
    expect((await cus.get('/api/me/loyalty')).json.rewards_total).toBe(10_000);
    // Quầy thanh toán cho khách khác → khách đó cũng được chấm
    const c2 = await loginAs(env, SEED.customer2.phone);
    const qr = await c2.post('/api/me/card/qr');
    const sc = await staff.post('/api/pos/scan', { payload: qr.json.payload });
    const d = await staff.post('/api/pos/transactions', { checkout_id: sc.json.checkout_id, kind: 'DEBIT', amount: 32000 }, { 'idempotency-key': key() });
    expect(d.json.receipt.rewards?.[0]?.amount).toBe(10_000);
    await owner.patch('/api/admin/settings', { missions: DEFAULT_MISSIONS.map((m) => ({ ...m, enabled: false })) });
    expect((await c2.get('/api/me/loyalty')).json.missions).toEqual([]);
    expect((await new Agent(env.app).get('/api/auth/config')).json.missions).toEqual([]);
    const rec = (await owner.get('/api/admin/reports/reconciliation?range=today')).json;
    expect(rec.reward).toBe(20_000);
    expect(rec.period_discrepancy).toBe(0);
    expect(rec.wallet_ledger_discrepancy).toBe(0);
  });
});
