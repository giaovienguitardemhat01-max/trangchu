/** Lọc giao dịch của chủ quán: theo loại, theo ngày (nút nhanh + tự chọn), kèm tổng theo loại. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Agent, key, loginAs, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';
import { resolveRange } from '../src/server/services/admin.js';

let env: TestEnv, owner: Agent;
beforeAll(async () => {
  env = await setup(); owner = await loginAs(env, SEED.owner.phone);
  const staff = await loginAs(env, SEED.staff.phone), cus = await loginAs(env, SEED.customer.phone);
  for (const amount of [200000, 300000]) {
    const lk = await staff.post('/api/pos/lookup', { card_code: env.seedCards['Minh Anh'] });
    await staff.post('/api/pos/transactions', { checkout_id: lk.json.checkout_id, kind: 'TOPUP', amount, payment_method: 'cash' }, { 'idempotency-key': key() });
  }
  for (const amount of [45000, 32000, 55000]) await cus.post('/api/me/pay', { amount }, { 'idempotency-key': key() });
});
afterAll(async () => { await env.app.close(); });

describe('Lọc giao dịch', () => {
  it('Khoảng ngày: hôm qua, tháng trước, tự chọn; ngày sai bị chặn', () => {
    const y = resolveRange({ range: 'yesterday' });
    expect(y.from).toBe(y.to);
    const lm = resolveRange({ range: 'lastmonth' });
    expect(lm.from.endsWith('-01')).toBe(true);
    expect(lm.to.slice(0, 7)).toBe(lm.from.slice(0, 7));
    expect(resolveRange({ from: '2026-12-01', to: '2026-12-05' })).toEqual({ from: '2026-12-01', to: '2026-12-05' });
    expect(() => resolveRange({ from: '2026-12-05', to: '2026-12-01' })).toThrow();
  });
  it('Lọc Mua hàng / Nạp tiền; tổng theo loại khớp danh sách', async () => {
    const all = (await owner.get('/api/admin/transactions?range=all')).json;
    const n = (k: string) => all.by_kind[k]?.count || 0;
    expect(n('DEBIT')).toBeGreaterThanOrEqual(3);
    expect(n('TOPUP')).toBeGreaterThanOrEqual(2);
    expect(n('DEBIT') + n('TOPUP') + n('BONUS') + n('REFUND')).toBe(all.total);
    const d = (await owner.get('/api/admin/transactions?range=all&kind=DEBIT')).json;
    expect(d.items.every((t: { kind: string }) => t.kind === 'DEBIT')).toBe(true);
    expect(d.total).toBe(all.by_kind.DEBIT.count);
    expect(d.items.reduce((s: number, t: { amount: number }) => s + Number(t.amount), 0)).toBe(all.by_kind.DEBIT.amount);
    expect(d.by_kind).toEqual(all.by_kind); // tổng theo loại không phụ thuộc nút loại đang chọn
    const tp = (await owner.get('/api/admin/transactions?range=all&kind=TOPUP')).json;
    expect(tp.items.every((t: { kind: string }) => t.kind === 'TOPUP')).toBe(true);
    expect(tp.total).toBe(n('TOPUP'));
    const none = (await owner.get('/api/admin/transactions?from=2020-01-01&to=2020-01-02')).json;
    expect(none).toMatchObject({ total: 0, by_kind: {} });
    expect((await new Agent(env.app).get('/api/admin/transactions?range=all')).status).toBe(401);
  });
});
