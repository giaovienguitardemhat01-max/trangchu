/** Nhiệm vụ thưởng voucher có hạn dùng; dùng voucher ở quầy và khi khách tự thanh toán. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Agent, key, loginAs, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';
import { DEFAULT_MISSIONS } from '../src/server/services/loyalty.js';

let env: TestEnv;
let owner: Agent, staff: Agent, cus: Agent;
let menu: { id: string; name: string; price: number }[];
const item = (n: string) => menu.find((x) => x.name === n)!;
const bal = async () => (await cus.get('/api/me/wallet')).json.balance as number;

beforeAll(async () => {
  env = await setup();
  owner = await loginAs(env, SEED.owner.phone); staff = await loginAs(env, SEED.staff.phone); cus = await loginAs(env, SEED.customer.phone);
  menu = (await staff.get('/api/menu')).json.items;
  await owner.patch('/api/admin/settings', { missions: DEFAULT_MISSIONS });
});
afterAll(async () => { await env.app.close(); });
beforeEach(() => { Object.values(env.ctx.limits).forEach((l) => l.reset()); });

describe('Voucher từ nhiệm vụ', () => {
  let vId: string;
  it('Hoàn thành "Ly đầu tiên" → nhận voucher 10k (đơn từ 50k, hạn 7 ngày), KHÔNG cộng tiền', async () => {
    const before = await bal();
    const den = item('Đen (Nóng/Đá)');
    const r = await cus.post('/api/me/pay', { amount: 32000, items: [{ id: den.id, qty: 1 }] }, { 'idempotency-key': key() });
    expect(r.status).toBe(201);
    expect(r.json.receipt.rewards).toBeNull();
    expect(r.json.receipt.vouchers_earned).toEqual([expect.objectContaining({ title: 'Ly đầu tiên bằng thẻ', value: 10000, min_order: 50000 })]);
    const exp = new Date(r.json.receipt.vouchers_earned[0].expires_at).getTime();
    expect(Math.round((exp - Date.now()) / 86400000)).toBe(7);
    expect(await bal()).toBe(before - 32000);
    const l = (await cus.get('/api/me/loyalty')).json;
    expect(l.vouchers).toEqual([expect.objectContaining({ value: 10000, usable: true })]);
    vId = l.vouchers[0].id;
  });

  it('Khách tự thanh toán dùng voucher: đơn chưa đủ 50k bị chặn; đủ thì trừ thẻ = tổng − 10k; không dùng 2 lần', async () => {
    const den = item('Đen (Nóng/Đá)'), tra = item("Trà Quýt Lam's");
    expect((await cus.post('/api/me/pay', { amount: 22000, items: [{ id: den.id, qty: 1 }], voucher_id: vId }, { 'idempotency-key': key() })).json.error.code).toBe('VOUCHER_INVALID');
    const before = await bal();
    // Gửi sai số tiền (chưa trừ voucher) → menu không khớp
    expect((await cus.post('/api/me/pay', { amount: 87000, items: [{ id: den.id, qty: 1 }, { id: tra.id, qty: 1 }], voucher_id: vId }, { 'idempotency-key': key() })).json.error.code).toBe('MENU_CHANGED');
    const k = key();
    const r = await cus.post('/api/me/pay', { amount: 77000, items: [{ id: den.id, qty: 1 }, { id: tra.id, qty: 1 }], voucher_id: vId }, { 'idempotency-key': k });
    expect(r.status).toBe(201);
    expect(r.json.receipt).toMatchObject({ amount: 77000, discount: 10000, voucher_used: { title: 'Ly đầu tiên bằng thẻ', value: 10000 } });
    expect(await bal()).toBe(before - 77000);
    expect((await cus.post('/api/me/pay', { amount: 77000, items: [{ id: den.id, qty: 1 }, { id: tra.id, qty: 1 }], voucher_id: vId }, { 'idempotency-key': k })).json.replayed).toBe(true);
    expect((await cus.post('/api/me/pay', { amount: 77000, items: [{ id: den.id, qty: 1 }, { id: tra.id, qty: 1 }], voucher_id: vId }, { 'idempotency-key': key() })).json.error.code).toBe('VOUCHER_INVALID');
    expect((await cus.get('/api/me/loyalty')).json.vouchers.find((v: { id: string }) => v.id === vId)).toMatchObject({ status: 'used', usable: false });
  });

  it('Quầy thấy voucher của khách sau khi quét QR và áp dụng được; khách khác không dùng được voucher của người này', async () => {
    // Tạo voucher thứ hai: nhiệm vụ 3 đơn từ 2 món (đã có 1 đơn 2 món ở trên)
    const den = item('Đen (Nóng/Đá)');
    for (let i = 0; i < 2; i++) await cus.post('/api/me/pay', { amount: 64000, items: [{ id: den.id, qty: 2 }] }, { 'idempotency-key': key() });
    const v2 = (await cus.get('/api/me/loyalty')).json.vouchers.find((v: { usable: boolean }) => v.usable);
    expect(v2).toMatchObject({ value: 30000, min_order: 100000 });
    const other = await loginAs(env, SEED.customer2.phone);
    expect((await other.post('/api/me/pay', { amount: 70000, voucher_id: v2.id }, { 'idempotency-key': key() })).json.error.code).toBe('VOUCHER_INVALID');
    const qr = await cus.post('/api/me/card/qr');
    const sc = await staff.post('/api/pos/scan', { payload: qr.json.payload });
    expect(sc.json.vouchers.map((v: { id: string }) => v.id)).toContain(v2.id);
    const pv = await staff.post('/api/pos/transactions/preview', { checkout_id: sc.json.checkout_id, kind: 'DEBIT', amount: 90000, voucher_id: v2.id });
    expect(pv.json).toMatchObject({ amount: 90000, discount: 30000, gross: 120000 });
    const before = await bal();
    const d = await staff.post('/api/pos/transactions', { checkout_id: sc.json.checkout_id, kind: 'DEBIT', amount: 90000, voucher_id: v2.id }, { 'idempotency-key': key() });
    expect(d.json.receipt).toMatchObject({ amount: 90000, discount: 30000 });
    expect(await bal()).toBe(before - 90000);
    const k = (await owner.get('/api/admin/dashboard?range=today')).json.kpi;
    expect(k).toMatchObject({ discount: 40000, vouchers_used: 2 });
    const rec = (await owner.get('/api/admin/reports/reconciliation?range=today')).json;
    expect(rec.period_discrepancy).toBe(0);
    expect(rec.wallet_ledger_discrepancy).toBe(0);
  });

  it('Chủ quán chỉnh voucher (giá trị, đơn tối thiểu, hạn); cấu hình sai bị chặn', async () => {
    expect((await owner.patch('/api/admin/settings', { missions: DEFAULT_MISSIONS.map((m) => ({ ...m, min_order: 5000 })) })).status).toBe(400);
    expect((await owner.patch('/api/admin/settings', { missions: DEFAULT_MISSIONS.map((m) => ({ ...m, valid_days: 0 })) })).status).toBe(400);
    const r = await owner.patch('/api/admin/settings', { missions: DEFAULT_MISSIONS.map((m) => (m.key === 'visits_week' ? { ...m, reward: 25000, min_order: 90000, valid_days: 3 } : m)) });
    expect(r.json.settings.missions.find((m: { key: string }) => m.key === 'visits_week')).toMatchObject({ reward: 25000, min_order: 90000, valid_days: 3, reward_text: 'Voucher giảm 25.000 đ cho đơn từ 90.000 đ · dùng trong 3 ngày' });
    expect((await new Agent(env.app).get('/api/auth/config')).json.missions.find((m: { key: string }) => m.key === 'visits_week').reward_text).toContain('25.000');
  });
});
