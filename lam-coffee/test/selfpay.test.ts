/** Mã QR của quán: khách tự quét, tự trừ tiền từ chính thẻ của mình. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Agent, balanceOf, key, loginAs, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';

let env: TestEnv;
let owner: Agent, staff: Agent, customer: Agent, other: Agent;
let CARD: string;
const pay = (a: Agent, amount: unknown, k = key(), note?: string) => a.post('/api/me/pay', { amount, note }, { 'idempotency-key': k });

beforeAll(async () => {
  env = await setup();
  owner = await loginAs(env, SEED.owner.phone); staff = await loginAs(env, SEED.staff.phone);
  customer = await loginAs(env, SEED.customer.phone); other = await loginAs(env, SEED.customer2.phone);
  CARD = env.seedCards['Minh Anh'];
});
afterAll(async () => { await env.app.close(); });
beforeEach(() => { Object.values(env.ctx.limits).forEach((l) => l.reset()); });

describe('Khách tự thanh toán bằng QR quán', () => {
  it('Trừ đúng ví của khách đang đăng nhập; idempotent; lịch sử ghi kênh "self"', async () => {
    const before = await balanceOf(env, CARD);
    const otherBefore = await balanceOf(env, env.seedCards['Hoàng Nam']);
    const k = key();
    const [a, b] = await Promise.all([pay(customer, 45000, k, 'Bàn 3'), pay(customer, 45000, k, 'Bàn 3')]);
    expect(a.json.receipt.id).toBe(b.json.receipt.id);
    expect(a.json.receipt).toMatchObject({ kind: 'DEBIT', amount: 45000, channel: 'self', balance_after: before - 45000 });
    expect(await balanceOf(env, CARD)).toBe(before - 45000);
    expect(await balanceOf(env, env.seedCards['Hoàng Nam'])).toBe(otherBefore);
    expect((await pay(customer, 46000, k)).json.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });
  it('Từ chối: vượt số dư, số tiền sai, thẻ khóa, chưa đăng nhập, thiếu key', async () => {
    expect((await pay(customer, 99_000_000)).json.error.code).toBe('INSUFFICIENT_BALANCE');
    expect((await pay(customer, 0)).json.error.code).toBe('AMOUNT_INVALID');
    expect((await pay(customer, '45.000')).json.error.code).toBe('AMOUNT_INVALID');
    const locked = await loginAs(env, SEED.locked.phone);
    expect((await pay(locked, 1000)).json.error.code).toBe('CARD_LOCKED');
    expect((await new Agent(env.app).post('/api/me/pay', { amount: 1000 }, { 'idempotency-key': key() })).status).toBe(401);
    expect((await customer.post('/api/me/pay', { amount: 1000 })).json.error.code).toBe('VALIDATION');
  });
  it('Chủ quán tắt tính năng / đặt hạn mức tự thanh toán', async () => {
    await owner.patch('/api/admin/settings', { self_pay_max: 50000 });
    expect((await pay(customer, 60000)).json.error.code).toBe('LIMIT_EXCEEDED');
    expect((await pay(customer, 50000)).status).toBe(201);
    await owner.patch('/api/admin/settings', { self_pay_enabled: false, self_pay_max: null });
    expect((await new Agent(env.app).get('/api/auth/config')).json.self_pay_enabled).toBe(false);
    expect((await pay(customer, 1000)).json.error.code).toBe('FORBIDDEN');
    await owner.patch('/api/admin/settings', { self_pay_enabled: true });
  });
  it('Quầy thấy danh sách khách vừa tự thanh toán; khách không xem được danh sách này', async () => {
    const r = await staff.get('/api/pos/self-payments');
    expect(r.json.items.length).toBe(2);
    expect(r.json.items[0]).toMatchObject({ customer_name: 'Minh Anh', amount: 50000, card_code: CARD });
    expect(r.json.items[0].phone_masked).toMatch(/•••/);
    expect((await other.get('/api/pos/self-payments')).status).toBe(403);
  });
  it('Mã QR của quán (chỉ chủ quán); đối soát gom nhóm "Khách tự thanh toán" và vẫn khớp; hoàn được', async () => {
    const q = await owner.get('/api/admin/store-qr');
    expect(q.json.url).toBe('http://localhost:3000/pay');
    expect(q.json.svg).toContain('<svg');
    expect((await staff.get('/api/admin/store-qr')).status).toBe(403);
    const rec = await owner.get('/api/admin/reports/reconciliation?range=all');
    expect(rec.json.period_discrepancy).toBe(0);
    expect(rec.json.closing_vs_wallets_discrepancy).toBe(0);
    expect(rec.json.by_staff.find((s: { actor_name: string }) => s.actor_name.startsWith('Khách tự thanh toán')).debit).toBe(95000);
    const tx = (await staff.get('/api/pos/self-payments')).json.items[0];
    const rf = await owner.post(`/api/admin/transactions/${tx.id}/refund`, { reason: 'Khách nhập nhầm' }, { 'idempotency-key': key() });
    expect(rf.status).toBe(201);
    expect((await staff.get('/api/pos/self-payments')).json.items[0].refunded).toBe(true);
  });
});
