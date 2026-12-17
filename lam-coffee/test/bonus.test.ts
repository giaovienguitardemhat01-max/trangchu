/** Khuyến mãi tặng % khi nạp: giao dịch BONUS riêng, idempotent, đối soát tách tiền nạp thật và tiền tặng. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Agent, balanceOf, key, loginAs, scan, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';

let env: TestEnv;
let owner: Agent, staff: Agent, customer: Agent;
let CARD: string;
const topup = (id: string, amount: number, k = key()) =>
  staff.post('/api/pos/transactions', { checkout_id: id, kind: 'TOPUP', amount, payment_method: 'cash' }, { 'idempotency-key': k });

beforeAll(async () => {
  env = await setup();
  owner = await loginAs(env, SEED.owner.phone);
  staff = await loginAs(env, SEED.staff.phone);
  customer = await loginAs(env, SEED.customer.phone);
  CARD = env.seedCards['Minh Anh'];
});
afterAll(async () => { await env.app.close(); });
beforeEach(() => { Object.values(env.ctx.limits).forEach((l) => l.reset()); });

describe('Tặng % khi nạp', () => {
  it('Khi chủ tắt khuyến mãi (0%): nạp 100k chỉ cộng 100k', async () => {
    const before = await balanceOf(env, CARD);
    const { checkoutId } = await scan(customer, staff);
    const r = await topup(checkoutId, 100_000);
    expect(r.json.receipt.bonus).toBeNull();
    expect(await balanceOf(env, CARD)).toBe(before + 100_000);
  });

  it('Chủ đặt 20%: nạp 200k => +200k (TOPUP) +40k (BONUS) = +240k; xem trước đúng; retry không tặng 2 lần', async () => {
    expect((await staff.patch('/api/admin/settings', { bonus_percent: 20 })).status).toBe(403);
    expect((await owner.patch('/api/admin/settings', { bonus_percent: 150 })).status).toBe(400);
    expect((await owner.patch('/api/admin/settings', { bonus_percent: 20 })).json.settings.bonus_percent).toBe(20);
    expect((await new Agent(env.app).get('/api/auth/config')).json.bonus_percent).toBe(20);
    const before = await balanceOf(env, CARD);
    const { checkoutId } = await scan(customer, staff);
    const p = await staff.post('/api/pos/transactions/preview', { checkout_id: checkoutId, kind: 'TOPUP', amount: 200_000, payment_method: 'cash' });
    expect(p.json).toMatchObject({ bonus: 40_000, balance_after: before + 240_000 });
    const k = key();
    const [a, b] = await Promise.all([topup(checkoutId, 200_000, k), topup(checkoutId, 200_000, k)]);
    expect(a.json.receipt.id).toBe(b.json.receipt.id);
    expect(a.json.receipt.bonus).toMatchObject({ amount: 40_000, balance_after: before + 240_000 });
    expect(await balanceOf(env, CARD)).toBe(before + 240_000);
    const h = await customer.get('/api/me/transactions');
    expect(h.json.items.slice(0, 2).map((t: { kind: string }) => t.kind).sort()).toEqual(['BONUS', 'TOPUP']);
    const bonusRows = await env.ctx.db.query(`SELECT count(*)::int n FROM transactions WHERE kind='BONUS'`);
    expect(bonusRows.rows[0].n).toBe(1);
  });

  it('Mức nạp tối thiểu để được tặng; làm tròn xuống tới đồng', async () => {
    await owner.patch('/api/admin/settings', { bonus_percent: 15, bonus_min_topup: 100_000 });
    const before = await balanceOf(env, CARD);
    let { checkoutId } = await scan(customer, staff);
    expect((await topup(checkoutId, 50_000)).json.receipt.bonus).toBeNull();
    ({ checkoutId } = await scan(customer, staff));
    expect((await topup(checkoutId, 123_457)).json.receipt.bonus.amount).toBe(18_518); // floor(123457 * 0.15)
    expect(await balanceOf(env, CARD)).toBe(before + 50_000 + 123_457 + 18_518);
  });

  it('Đối soát: đầu kỳ + nạp + tặng − trừ + hoàn = cuối kỳ = tổng ví; tiền mặt chỉ tính tiền nạp thật', async () => {
    const r = await owner.get('/api/admin/reports/reconciliation?range=all');
    const x = r.json;
    expect(x.bonus).toBe(40_000 + 18_518);
    expect(x.opening + x.topup + x.bonus - x.debit + x.refund).toBe(x.expected_closing);
    expect(x.period_discrepancy).toBe(0);
    expect(x.closing_vs_wallets_discrepancy).toBe(0);
    expect(x.wallet_ledger_discrepancy).toBe(0);
    expect(x.topup_cash + x.topup_bank).toBe(x.topup);
    const d = await owner.get('/api/admin/dashboard?range=all');
    expect(d.json.kpi.bonus).toBe(x.bonus);
    await owner.patch('/api/admin/settings', { bonus_percent: 0, bonus_min_topup: null });
  });
});
