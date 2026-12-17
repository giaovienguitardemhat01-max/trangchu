/**
 * Đăng nhập SĐT + mật khẩu (mặc định = SĐT, bắt đổi), quên mật khẩu -> chủ quán đặt lại,
 * và phân quyền quầy tạo thẻ khách mới.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Agent, loginAs, setup, key, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';

let env: TestEnv;
let owner: Agent, staff: Agent;

beforeAll(async () => {
  env = await setup();
  owner = await loginAs(env, SEED.owner.phone);
  staff = await loginAs(env, SEED.staff.phone);
});
afterAll(async () => { await env.app.close(); });
beforeEach(() => { Object.values(env.ctx.limits).forEach((l) => l.reset()); });

async function pwLogin(phone: string, password: string) {
  const a = new Agent(env.app);
  const r = await a.post('/api/auth/password/login', { phone, password });
  return { a, r };
}

describe('Đăng nhập SĐT + mật khẩu', () => {
  it('Mật khẩu mặc định = SĐT; phiên bị chặn mọi thao tác cho tới khi đổi mật khẩu', async () => {
    const { a, r } = await pwLogin('0901230128', '0901230128');
    expect(r.status).toBe(200);
    expect(r.json.must_change_password).toBe(true);
    const me = await a.get('/api/me');
    expect(me.json.user.needs_password_change).toBe(true);
    expect((await a.get('/api/me/wallet')).json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await a.post('/api/me/card/qr')).status).toBe(403);
    // Mật khẩu mới yếu / trùng SĐT bị từ chối
    expect((await a.post('/api/me/password', { current_password: '0901230128', new_password: '0901230128' })).status).toBe(400);
    expect((await a.post('/api/me/password', { current_password: '0901230128', new_password: '123456' })).status).toBe(400);
    // Phiên vừa đăng nhập bằng mật khẩu mặc định đã chứng minh mật khẩu hiện tại: không hỏi lại.
    const ch = await a.post('/api/me/password', { current_password: '0901230128', new_password: 'CaPhe@2026' });
    expect(ch.status).toBe(200);
    expect((await a.get('/api/me/wallet')).json.balance).toBe(350_000);
    // Lần đổi tiếp theo phải nhập đúng mật khẩu hiện tại
    expect((await a.post('/api/me/password', { current_password: 'sai', new_password: 'Khac@2026' })).status).toBe(400);
    // Sau khi đổi: mật khẩu cũ (SĐT) không dùng được nữa, mật khẩu mới dùng được
    expect((await pwLogin('0901230128', '0901230128')).r.json.error.code).toBe('AUTH_INVALID');
    const ok = await pwLogin('+84901230128', 'CaPhe@2026');
    expect(ok.r.status).toBe(200);
    expect(ok.r.json.must_change_password).toBe(false);
    expect((await ok.a.get('/api/me/wallet')).status).toBe(200);
  });

  it('Sai mật khẩu báo lỗi chung; sai 5 lần bị khóa tạm', async () => {
    const r = await pwLogin('0911230129', 'khongdung');
    expect(r.r.status).toBe(401);
    expect(r.r.json.error.code).toBe('AUTH_INVALID');
    const unknown = await pwLogin('0977111222', 'khongdung');
    expect(unknown.r.json.error.message).toBe(r.r.json.error.message); // không tiết lộ SĐT có tồn tại
    for (let i = 0; i < 4; i++) await pwLogin('0911230129', 'sai' + i);
    const locked = await pwLogin('0911230129', '0911230129'); // kể cả mật khẩu đúng
    expect(locked.r.status).toBe(429);
  });

  it('SĐT mới + mật khẩu mặc định => tạo khách mới (thẻ 0đ), bắt đổi mật khẩu và hoàn thiện hồ sơ', async () => {
    const { a, r } = await pwLogin('0966777888', '0966777888');
    expect(r.json.is_new).toBe(true);
    const me = await a.get('/api/me');
    expect(me.json.user.needs_password_change).toBe(true);
    await a.post('/api/me/password', { current_password: '0966777888', new_password: 'KhachMoi#1' });
    expect((await a.get('/api/me/wallet')).json.balance).toBe(0);
    expect((await a.get('/api/me')).json.user.needs_onboarding).toBe(true);
  });

  it('Khách không tự chọn được quyền; nhân viên/chủ cũng đăng nhập bằng mật khẩu và được đúng vai trò', async () => {
    const s = await pwLogin(SEED.staff.phone, '0' + SEED.staff.phone.slice(3));
    await s.a.post('/api/me/password', { current_password: '0' + SEED.staff.phone.slice(3), new_password: 'QuayLam#2026' });
    const me = await s.a.get('/api/me');
    expect(me.json.active_role).toBe('staff');
    expect((await s.a.post('/api/auth/role', { role: 'owner' })).status).toBe(403);
    // Đổi mật khẩu đã hủy các phiên khác của nhân viên này (đúng thiết kế): phiên cũ không dùng được nữa.
    expect((await staff.get('/api/pos/history')).status).toBe(401);
    staff = s.a;
  });
});

describe('Quên mật khẩu -> chủ quán đặt lại', () => {
  it('Gửi yêu cầu (không lộ SĐT có tài khoản hay không), chủ đặt lại => mật khẩu về SĐT, phiên cũ bị hủy', async () => {
    // Khách Hoàng Nam đặt mật khẩu riêng rồi quên
    const first = await pwLogin('0911230129', '0911230129');
    await first.a.post('/api/me/password', { current_password: '0911230129', new_password: 'Nam@Lam99' });
    const live = await pwLogin('0911230129', 'Nam@Lam99');
    expect((await live.a.get('/api/me/wallet')).status).toBe(200);

    const anon = new Agent(env.app);
    const f1 = await anon.post('/api/auth/password/forgot', { phone: '0911230129', note: 'Em quên mật khẩu' });
    const f2 = await anon.post('/api/auth/password/forgot', { phone: '0955000111' }); // không có tài khoản
    expect(f1.status).toBe(200);
    expect(f2.json.message).toBe(f1.json.message);

    expect((await staff.get('/api/admin/password-resets')).status).toBe(403);
    const list = await owner.get('/api/admin/password-resets');
    const req = list.json.items.find((x: { display_name: string }) => x.display_name === 'Hoàng Nam');
    expect(req.note).toBe('Em quên mật khẩu');
    expect(req.phone_masked).toMatch(/•••/);
    const noAcc = list.json.items.find((x: { has_account: boolean }) => !x.has_account);
    expect((await owner.post('/api/admin/password-resets/' + noAcc.id, { action: 'reset' })).status).toBe(404);
    expect((await owner.post('/api/admin/password-resets/' + noAcc.id, { action: 'reject' })).status).toBe(200);

    expect((await owner.post('/api/admin/password-resets/' + req.id, { action: 'reset' })).status).toBe(200);
    expect((await live.a.get('/api/me/wallet')).status).toBe(401); // phiên cũ bị hủy
    expect((await pwLogin('0911230129', 'Nam@Lam99')).r.status).toBe(401);
    const again = await pwLogin('0911230129', '0911230129');
    expect(again.r.json.must_change_password).toBe(true);
    expect((await owner.get('/api/admin/password-resets')).json.items.length).toBe(0);
    const audit = await env.ctx.db.query(`SELECT count(*)::int n FROM audit_events WHERE action='auth.password_reset'`);
    expect(audit.rows[0].n).toBe(1);
  });

  it('Chủ đặt lại mật khẩu trực tiếp từ chi tiết thành viên; nhân viên không làm được', async () => {
    const m = await owner.get('/api/admin/members?q=Gia');
    const cardId = m.json.items[0].card_id;
    expect((await staff.post(`/api/admin/members/${cardId}/reset-password`)).status).toBe(403);
    expect((await owner.post(`/api/admin/members/${cardId}/reset-password`)).status).toBe(200);
  });
});

describe('Quầy tạo thẻ khách mới', () => {
  it('Nhân viên có quyền tạo thẻ => thẻ 0đ, nạp được ngay; trừ tiền vẫn cần xác minh; trùng SĐT bị chặn', async () => {
    const r = await staff.post('/api/pos/members', { display_name: 'Khách Quầy Mới', phone: '0933444555' });
    expect(r.status).toBe(200);
    expect(r.json.balance).toBe(0);
    expect(r.json.debit_allowed).toBe(false);
    const t = await staff.post('/api/pos/transactions', { checkout_id: r.json.checkout_id, kind: 'TOPUP', amount: 100000, payment_method: 'cash' }, { 'idempotency-key': key() });
    expect(t.status).toBe(201);
    expect(t.json.receipt.balance_after).toBe(100000);
    expect((await staff.post('/api/pos/members', { display_name: 'Trùng', phone: '+84933444555' })).json.error.code).toBe('IDENTITY_CONFLICT');
    // Khách mới đăng nhập bằng SĐT/SĐT, thấy đúng số dư sau khi đổi mật khẩu
    const k = await pwLogin('0933444555', '0933444555');
    await k.a.post('/api/me/password', { current_password: '0933444555', new_password: 'Moi@12345' });
    expect((await k.a.get('/api/me/wallet')).json.balance).toBe(100000);
  });

  it('Tra cứu bằng SĐT để nạp tiền (không cần QR); trừ tiền vẫn cần xác minh', async () => {
    const lk = await staff.post('/api/pos/lookup', { card_code: '0901 230 128' });
    expect(lk.status).toBe(200);
    expect(lk.json.customer.display_name).toBe('Minh Anh');
    expect(lk.json.debit_allowed).toBe(false);
    const t = await staff.post('/api/pos/transactions', { checkout_id: lk.json.checkout_id, kind: 'TOPUP', amount: 50000, payment_method: 'cash' }, { 'idempotency-key': key() });
    expect(t.status).toBe(201);
    const lk2 = await staff.post('/api/pos/lookup', { card_code: '+84901230128' });
    expect((await staff.post('/api/pos/transactions', { checkout_id: lk2.json.checkout_id, kind: 'DEBIT', amount: 1000 }, { 'idempotency-key': key() })).json.error.code).toBe('VERIFICATION_REQUIRED');
    expect((await staff.post('/api/pos/lookup', { card_code: '0999888777' })).status).toBe(404);
    expect((await staff.post('/api/pos/lookup', { card_code: 'abc' })).status).toBe(400);
  });

  it('Nhân viên không có quyền tạo thẻ / khách => 403', async () => {
    const inv = await owner.post('/api/admin/staff/invitations', { identity: '0944000111', permissions: ['pos.debit', 'pos.lookup'] });
    expect(inv.status).toBe(200);
    const s2 = await loginAs(env, '+84944000111');
    expect((await s2.post('/api/pos/members', { display_name: 'X', phone: '0944000222' })).status).toBe(403);
    const cust = await loginAs(env, SEED.customer.phone);
    expect((await cust.post('/api/pos/members', { display_name: 'X', phone: '0944000333' })).status).toBe(403);
  });
});
