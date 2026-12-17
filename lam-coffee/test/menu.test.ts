/** Menu món: quầy bấm món để tính tiền, khách chọn món khi tự thanh toán, chủ quán quản lý món + giá. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Agent, balanceOf, key, loginAs, scan, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';

let env: TestEnv;
let owner: Agent, staff: Agent, customer: Agent;
let CARD: string;
type Item = { id: string; name: string; price: number; category: string; active: boolean };
let menu: Item[];
const find = (n: string) => menu.find((x) => x.name === n)!;

beforeAll(async () => {
  env = await setup();
  owner = await loginAs(env, SEED.owner.phone); staff = await loginAs(env, SEED.staff.phone); customer = await loginAs(env, SEED.customer.phone);
  CARD = env.seedCards['Minh Anh'];
  menu = (await staff.get('/api/menu')).json.items;
});
afterAll(async () => { await env.app.close(); });
beforeEach(() => { Object.values(env.ctx.limits).forEach((l) => l.reset()); });

describe('Menu món', () => {
  it('Cửa hàng mới có sẵn menu của quán; khách và quầy đều xem được; chưa đăng nhập thì không', async () => {
    expect(menu.length).toBe(83);
    expect(find('Đen (Nóng/Đá)')).toMatchObject({ price: 32000, category: 'Cà Phê Pha Máy' });
    expect(find("Trà Quýt Lam's").price).toBe(55000);
    expect((await customer.get('/api/menu')).json.items.length).toBe(83);
    expect((await new Agent(env.app).get('/api/menu')).status).toBe(401);
  });

  it('Quầy bấm món: máy chủ tự tính giá, lưu đơn món vào giao dịch; số tiền sai bị chặn', async () => {
    const den = find('Đen (Nóng/Đá)'), tra = find("Trà Quýt Lam's");
    const items = [{ id: den.id, qty: 2 }, { id: tra.id, qty: 1 }]; // 2×32k + 55k = 119k
    const before = await balanceOf(env, CARD);
    const { checkoutId } = await scan(customer, staff);
    const bad = await staff.post('/api/pos/transactions/preview', { checkout_id: checkoutId, kind: 'DEBIT', amount: 100000, items });
    expect(bad.json.error.code).toBe('MENU_CHANGED');
    const pv = await staff.post('/api/pos/transactions/preview', { checkout_id: checkoutId, kind: 'DEBIT', amount: 119000, items });
    expect(pv.json.items.map((l: { name: string; qty: number; price: number }) => `${l.qty}×${l.name}@${l.price}`).sort()).toEqual(["1×Trà Quýt Lam's@55000", '2×Đen (Nóng/Đá)@32000']);
    const r = await staff.post('/api/pos/transactions', { checkout_id: checkoutId, kind: 'DEBIT', amount: 119000, items }, { 'idempotency-key': key() });
    expect(r.status).toBe(201);
    expect(r.json.receipt.items.map((l: { name: string; qty: number }) => `${l.qty}×${l.name}`).sort()).toEqual(['1×Trà Quýt Lam\'s', '2×Đen (Nóng/Đá)']);
    expect(r.json.receipt.note).toContain('2× Đen (Nóng/Đá)');
    expect(await balanceOf(env, CARD)).toBe(before - 119000);
    // Đơn món không hợp lệ
    const s2 = await scan(customer, staff);
    for (const it of [[{ id: den.id, qty: 0 }], [{ id: 'x', qty: 1 }], [{ id: den.id, qty: 1.5 }]]) {
      expect((await staff.post('/api/pos/transactions/preview', { checkout_id: s2.checkoutId, kind: 'DEBIT', amount: 32000, items: it })).json.error.code).toBe('VALIDATION');
    }
  });

  it('Khách tự thanh toán theo đơn món; trộn trùng món được gộp', async () => {
    const yo = find('Yogurt Đá');
    const k = key();
    const r = await customer.post('/api/me/pay', { amount: 117000, items: [{ id: yo.id, qty: 1 }, { id: yo.id, qty: 2 }], note: 'Bàn 2' }, { 'idempotency-key': k });
    expect(r.status).toBe(201);
    expect(r.json.receipt.items).toEqual([{ id: yo.id, name: 'Yogurt Đá', price: 39000, qty: 3 }]);
    expect(r.json.receipt.note).toBe('Khách tự thanh toán · 3× Yogurt Đá · Bàn 2');
    expect((await customer.post('/api/me/pay', { amount: 39000, items: [{ id: yo.id, qty: 1 }] }, { 'idempotency-key': key() })).status).toBe(201);
  });

  it('Chủ quán thêm / sửa giá / ẩn / xóa món; nhân viên và khách không được sửa', async () => {
    const c = await owner.post('/api/admin/menu', { category: 'Bánh', name: 'Bánh Croissant', price: '35.000' });
    expect(c.json).toMatchObject({ name: 'Bánh Croissant', price: 35000, category: 'Bánh', active: true });
    expect((await owner.post('/api/admin/menu', { category: 'Bánh', name: '', price: 1000 })).json.error.code).toBe('VALIDATION');
    expect((await owner.post('/api/admin/menu', { category: 'Bánh', name: 'X', price: -5 })).json.error.code).toBe('VALIDATION');
    expect((await staff.post('/api/admin/menu', { category: 'Bánh', name: 'Y', price: 1000 })).status).toBe(403);
    expect((await customer.patch('/api/admin/menu/' + c.json.id, { price: 1 })).status).toBe(403);

    // Đổi giá: đơn tính theo giá cũ bị chặn, đơn mới tính giá mới; giao dịch cũ giữ giá đã bán.
    const den = find('Đen (Nóng/Đá)');
    expect((await owner.patch('/api/admin/menu/' + den.id, { price: 35000 })).json.price).toBe(35000);
    expect((await customer.post('/api/me/pay', { amount: 32000, items: [{ id: den.id, qty: 1 }] }, { 'idempotency-key': key() })).json.error.code).toBe('MENU_CHANGED');
    expect((await customer.post('/api/me/pay', { amount: 35000, items: [{ id: den.id, qty: 1 }] }, { 'idempotency-key': key() })).status).toBe(201);
    const hist = (await customer.get('/api/me/transactions')).json.items;
    expect(hist.some((t: { note: string }) => t.note?.includes('2× Đen'))).toBe(true);

    // Ẩn món: không còn trên menu bán, không thanh toán được; chủ quán vẫn thấy với ?all=1.
    await owner.patch('/api/admin/menu/' + c.json.id, { active: false });
    expect((await staff.get('/api/menu')).json.items.some((x: Item) => x.id === c.json.id)).toBe(false);
    expect((await owner.get('/api/menu?all=1')).json.items.find((x: Item) => x.id === c.json.id).active).toBe(false);
    expect((await customer.post('/api/me/pay', { amount: 35000, items: [{ id: c.json.id, qty: 1 }] }, { 'idempotency-key': key() })).json.error.code).toBe('MENU_CHANGED');
    expect((await owner.del('/api/admin/menu/' + c.json.id)).json.ok).toBe(true);
    expect((await owner.del('/api/admin/menu/' + c.json.id)).status).toBe(404);
  });

  it('Báo cáo: món bán chạy (không tính đơn đã hoàn), đối soát vẫn khớp', async () => {
    const rec = (await owner.get('/api/admin/reports/reconciliation?range=today')).json;
    const top = Object.fromEntries(rec.top_items.map((x: { name: string; qty: number }) => [x.name, x.qty]));
    expect(top['Yogurt Đá']).toBe(4);
    expect(top['Đen (Nóng/Đá)']).toBe(3);
    expect(rec.period_discrepancy).toBe(0);
    expect(rec.wallet_ledger_discrepancy).toBe(0);
  });
});
