/** Chủ quán tạo tài khoản thu ngân: đăng nhập ngay bằng SĐT, mật khẩu ban đầu = SĐT, có quyền quầy. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Agent, loginAs, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';

let env: TestEnv, owner: Agent, staff: Agent, customer: Agent;
const login = async (phone: string, password: string) => { const a = new Agent(env.app); const r = await a.post('/api/auth/password/login', { phone, password }); return { a, r }; };

beforeAll(async () => {
  env = await setup();
  owner = await loginAs(env, SEED.owner.phone); staff = await loginAs(env, SEED.staff.phone); customer = await loginAs(env, SEED.customer.phone);
});
afterAll(async () => { await env.app.close(); });
beforeEach(() => { Object.values(env.ctx.limits).forEach((l) => l.reset()); });

describe('Tài khoản thu ngân', () => {
  it('Chủ quán tạo thu ngân mới → đăng nhập bằng SĐT/SĐT, bắt đổi mật khẩu, vào được quầy', async () => {
    expect((await staff.post('/api/admin/staff', { display_name: 'Thu ngân A', phone: '0912345678' })).status).toBe(403);
    expect((await customer.post('/api/admin/staff', { display_name: 'X', phone: '0912345678' })).status).toBe(403);
    expect((await owner.post('/api/admin/staff', { display_name: '', phone: '0912345678' })).status).toBe(400);
    expect((await owner.post('/api/admin/staff', { display_name: 'A', phone: '12' })).status).toBe(400);
    const c = await owner.post('/api/admin/staff', { display_name: 'Thu ngân A', phone: '0912 345 678' });
    expect(c.json).toMatchObject({ status: 'created' });
    const list = (await owner.get('/api/admin/staff')).json.members;
    expect(list.find((m: { display_name: string }) => m.display_name === 'Thu ngân A')).toMatchObject({ role: 'staff', status: 'active' });
    const { a, r } = await login('0912345678', '0912345678');
    expect(r.status).toBe(200);
    expect((await a.get('/api/pos/history')).json.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await a.post('/api/me/password', { current_password: '0912345678', new_password: 'ThuNgan@2026' })).status).toBe(200);
    const me = (await a.get('/api/me')).json;
    expect(me.active_role).toBe('staff');
    expect(me.permissions).toEqual(expect.arrayContaining(['pos.debit', 'pos.topup', 'pos.lookup', 'pos.member_create']));
    expect((await a.get('/api/pos/history')).status).toBe(200);
    expect((await a.get('/api/admin/dashboard')).status).toBe(403);
  });

  it('SĐT đã là khách → cấp thêm quyền quầy (không tạo trùng); SĐT chủ quán bị chặn', async () => {
    const r = await owner.post('/api/admin/staff', { display_name: 'Khách kiêm thu ngân', phone: SEED.customer2.phone.replace('+84', '0') });
    expect(r.json.status).toBe('granted');
    expect((await owner.post('/api/admin/staff', { display_name: 'Chủ', phone: SEED.owner.phone.replace('+84', '0') })).status).toBe(400);
  });

  it('Chủ quán tạo thêm tài khoản QUẢN TRỊ → toàn quyền; thu ngân không tạo được quản trị', async () => {
    expect((await staff.post('/api/admin/staff', { display_name: 'QT2', phone: '0933333333', role: 'owner' })).status).toBe(403);
    const r = await owner.post('/api/admin/staff', { display_name: 'Quản trị 2', phone: '0933333333', role: 'owner' });
    expect(r.json).toMatchObject({ status: 'created', role: 'owner' });
    const { a } = await login('0933333333', '0933333333');
    await a.post('/api/me/password', { current_password: '0933333333', new_password: 'QuanTri@2026' });
    const me = (await a.get('/api/me')).json;
    expect(me.active_role).toBe('owner');
    expect((await a.get('/api/admin/dashboard')).status).toBe(200);
    expect((await a.post('/api/admin/staff', { display_name: 'TN', phone: '0944444444' })).json.status).toBe('created');
    expect((await owner.post('/api/admin/staff', { display_name: 'x', phone: '0933333333', role: 'owner' })).status).toBe(400);
  });

  it('Chủ quán đặt lại mật khẩu thu ngân → mật khẩu về = SĐT, phiên cũ bị đăng xuất', async () => {
    const m = (await owner.get('/api/admin/staff')).json.members.find((x: { display_name: string }) => x.display_name === 'Thu ngân A');
    const { a } = await login('0912345678', 'ThuNgan@2026');
    expect((await a.get('/api/me')).status).toBe(200);
    expect((await staff.post(`/api/admin/staff/${m.id}/reset-password`)).status).toBe(403);
    expect((await owner.post(`/api/admin/staff/${m.id}/reset-password`)).json.ok).toBe(true);
    expect((await a.get('/api/me')).status).toBe(401);
    expect((await login('0912345678', '0912345678')).r.status).toBe(200);
  });
});
