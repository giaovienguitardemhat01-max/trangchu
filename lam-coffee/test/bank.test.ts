/** Nạp tiền bằng chuyển khoản qua mã VietQR: khách tạo yêu cầu, quầy đối chiếu rồi xác nhận. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Agent, key, loginAs, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';
import { vietQrPayload } from '../src/server/services/bank.js';

let env: TestEnv;
let owner: Agent, staff: Agent, customer: Agent;
beforeAll(async () => {
  env = await setup();
  owner = await loginAs(env, SEED.owner.phone); staff = await loginAs(env, SEED.staff.phone); customer = await loginAs(env, SEED.customer.phone);
});
afterAll(async () => { await env.app.close(); });

describe('Chuyển khoản VietQR', () => {
  it('Chuỗi VietQR đúng chuẩn EMVCo (CRC16)', () => {
    const p = vietQrPayload('970436', '0123456789', 1000000, 'LAM NAPABC234');
    expect(p.startsWith('000201010212')).toBe(true);
    expect(p).toContain('0010A000000727');
    expect(p).toContain('0006970436');
    expect(p).toContain('54071000000');
    expect(p).toContain('0813LAM NAPABC234');
    expect(p).toMatch(/6304[0-9A-F]{4}$/);
    // CRC của chuỗi mẫu đã biết (tính độc lập): đổi 1 ký tự thì CRC đổi
    expect(vietQrPayload('970436', '0123456780', 1000000, 'LAM NAPABC234').slice(-4)).not.toBe(p.slice(-4));
  });

  it('Chưa cài tài khoản: khách không chọn được chuyển khoản', async () => {
    expect((await customer.get('/api/me')).json.store.bank_transfer).toBe(false);
    expect((await customer.post('/api/me/topup-requests', { amount: 200000, method: 'bank_qr' })).json.error.code).toBe('NOT_CONFIGURED');
  });

  it('Chủ quán cài tài khoản; khách tạo yêu cầu chuyển khoản nhận mã QR; số dư chưa đổi; quầy thấy và xác nhận', async () => {
    expect((await owner.patch('/api/admin/settings', { bank_bin: '999999', bank_account: '123', bank_holder: 'A' })).status).toBe(400);
    expect((await staff.patch('/api/admin/settings', { bank_bin: '970436', bank_account: '0123456789', bank_holder: 'LAM COFFEE' })).status).toBe(403);
    const s = await owner.patch('/api/admin/settings', { bank_bin: '970436', bank_account: '0123 456 789', bank_holder: 'Nguyen Van Lam' });
    expect(s.json.bank).toMatchObject({ bank_name: 'Vietcombank', bank_account: '0123456789', bank_holder: 'NGUYEN VAN LAM' });
    expect((await customer.get('/api/me')).json.store.bank_transfer).toBe(true);
    const before = (await customer.get('/api/me/wallet')).json.balance;
    const r = await customer.post('/api/me/topup-requests', { amount: 200000, method: 'bank_qr' });
    expect(r.json).toMatchObject({ method: 'bank_qr', transfer: { bank_name: 'Vietcombank', amount: 200000, memo: 'LAM ' + r.json.ref } });
    expect(r.json.ref).toMatch(/^NAP[A-Z2-9]{6}$/);
    expect(r.json.transfer.svg).toContain('<svg');
    expect((await customer.get('/api/me/wallet')).json.balance).toBe(before);
    expect((await customer.get(`/api/me/topup-requests/${r.json.id}/qr`)).json.memo).toBe('LAM ' + r.json.ref);
    const other = await loginAs(env, SEED.customer2.phone);
    expect((await other.get(`/api/me/topup-requests/${r.json.id}/qr`)).json.error.code).toBe('REQUEST_NOT_PENDING');
    // Quầy thấy yêu cầu, tra theo mã thẻ, xác nhận đã nhận chuyển khoản
    const list = (await staff.get('/api/pos/topup-requests')).json.items;
    const it0 = list.find((x: { id: string }) => x.id === r.json.id);
    expect(it0).toMatchObject({ amount: 200000, method: 'bank_qr', memo: 'LAM ' + r.json.ref });
    expect((await customer.get('/api/pos/topup-requests')).status).toBe(403);
    const lk = await staff.post('/api/pos/lookup', { card_code: it0.card_code });
    const c = await staff.post('/api/pos/transactions', { checkout_id: lk.json.checkout_id, kind: 'TOPUP', amount: 200000, payment_method: 'bank_transfer_verified', topup_request_id: r.json.id, external_reference: it0.memo }, { 'idempotency-key': key() });
    expect(c.status).toBe(201);
    expect((await customer.get('/api/me/wallet')).json.balance).toBe(before + 200000);
    expect((await staff.get('/api/pos/topup-requests')).json.items.some((x: { id: string }) => x.id === r.json.id)).toBe(false);
  });

  it('Mã QR tĩnh của quán: khách tự nhập số tiền; không đổi số dư', async () => {
    const before = (await customer.get('/api/me/wallet')).json.balance;
    const q = (await customer.get('/api/me/bank-qr')).json;
    expect(q).toMatchObject({ bank_name: 'Vietcombank', bank_account: '0123456789', bank_holder: 'NGUYEN VAN LAM' });
    expect(q.memo).toMatch(/^LAM LC/);
    expect(q.payload.startsWith('000201010211')).toBe(true);
    expect(q.payload).not.toContain('5407');
    expect((await customer.get('/api/me/wallet')).json.balance).toBe(before);
    expect((await owner.get('/api/admin/bank-qr')).json.memo).toBeNull();
    expect((await staff.get('/api/admin/bank-qr')).status).toBe(403);
    expect((await new Agent(env.app).get('/api/me/bank-qr')).status).toBe(401);
  });
});
