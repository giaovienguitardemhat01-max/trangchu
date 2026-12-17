/** Tạo chủ cửa hàng lần đầu từ OWNER_PHONE (dùng trên Vercel): chỉ khi CHƯA có chủ; không chiếm quyền khi đã có. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setup, Agent, type TestEnv } from './helpers.js';
import { bootstrapOwnerFromEnv } from '../src/server/services/bootstrap.js';

let env: TestEnv;
beforeAll(async () => { env = await setup(); });
afterAll(async () => { delete process.env.OWNER_PHONE; await env.app.close(); });

describe('OWNER_PHONE', () => {
  it('Đã có chủ quán: không tạo thêm / không đổi quyền ai', async () => {
    process.env.OWNER_PHONE = '0988777666';
    await bootstrapOwnerFromEnv(env.ctx.db, env.ctx.storeId);
    const r = await env.ctx.db.query(`SELECT count(*)::int n FROM store_memberships WHERE role='owner'`);
    expect(r.rows[0].n).toBe(1);
  });
  it('Chưa có chủ: tạo chủ từ SĐT; đăng nhập MK = SĐT, bắt đổi, vào được quản trị; chạy lại không nhân đôi', async () => {
    await env.ctx.db.query(`UPDATE store_memberships SET status='revoked' WHERE role='owner'`);
    process.env.OWNER_PHONE = '0988777666';
    await Promise.all([bootstrapOwnerFromEnv(env.ctx.db, env.ctx.storeId), bootstrapOwnerFromEnv(env.ctx.db, env.ctx.storeId)]);
    const r = await env.ctx.db.query(`SELECT count(*)::int n FROM store_memberships WHERE role='owner' AND status='active'`);
    expect(r.rows[0].n).toBe(1);
    const a = new Agent(env.app);
    const l = await a.post('/api/auth/password/login', { phone: '0988777666', password: '0988777666' });
    expect(l.json.must_change_password).toBe(true);
    await a.post('/api/me/password', { current_password: '', new_password: 'ChuMoi@2026' });
    const me = await a.get('/api/me');
    expect(me.json.active_role).toBe('owner');
    expect((await a.get('/api/admin/dashboard')).status).toBe(200);
  });
});
