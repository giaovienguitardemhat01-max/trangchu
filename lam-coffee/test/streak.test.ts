/** Nhiệm vụ chuỗi ngày check-in (mỗi ngày có thanh toán bằng thẻ = 1 ngày). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Agent, key, loginAs, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';
import { computeStreak, DEFAULT_MISSIONS } from '../src/server/services/loyalty.js';

describe('Tính chuỗi ngày', () => {
  it('đếm ngày liên tiếp, còn giữ chuỗi nếu hôm qua có, đứt nếu cách ≥2 ngày', () => {
    expect(computeStreak([], '2026-12-19')).toEqual({ days: 0, start: null, today: false });
    expect(computeStreak(['2026-12-19', '2026-12-18', '2026-12-17', '2026-12-15'], '2026-12-19')).toEqual({ days: 3, start: '2026-12-17', today: true });
    expect(computeStreak(['2026-12-18', '2026-12-17'], '2026-12-19')).toEqual({ days: 2, start: '2026-12-17', today: false });
    expect(computeStreak(['2026-12-17', '2026-12-16'], '2026-12-19')).toEqual({ days: 0, start: null, today: false });
    expect(computeStreak(['2027-01-01', '2026-12-31', '2026-12-30'], '2027-01-01').days).toBe(3); // qua năm mới
  });
  it('mặc định: 4 chuỗi 5/10/15/30 ngày bật, nhiệm vụ cũ tắt', () => {
    expect(DEFAULT_MISSIONS.filter((m) => m.enabled).map((m) => m.target)).toEqual([5, 10, 15, 30]);
  });
});

describe('Chuỗi check-in qua API', () => {
  let env: TestEnv, owner: Agent, cus: Agent;
  beforeAll(async () => {
    env = await setup();
    owner = await loginAs(env, SEED.owner.phone); cus = await loginAs(env, SEED.customer.phone);
  });
  afterAll(async () => { await env.app.close(); });

  it('Trang chủ, khách thấy 4 chuỗi; thanh toán hôm nay → chuỗi 1 ngày, check-in hôm nay; nhiều lần trong ngày vẫn 1 ngày', async () => {
    await owner.patch('/api/admin/settings', { missions: DEFAULT_MISSIONS });
    const cfg = (await new Agent(env.app).get('/api/auth/config')).json;
    expect(cfg.missions.map((m: { title: string }) => m.title)).toEqual(['Chuỗi 5 ngày check-in', 'Chuỗi 10 ngày check-in', 'Chuỗi 15 ngày check-in', 'Chuỗi 30 ngày check-in']);
    await cus.post('/api/me/pay', { amount: 30000 }, { 'idempotency-key': key() });
    await cus.post('/api/me/pay', { amount: 20000 }, { 'idempotency-key': key() });
    const l = (await cus.get('/api/me/loyalty')).json;
    expect(l.streak).toMatchObject({ days: 1, today: true });
    expect(l.missions.map((m: { progress: number }) => m.progress)).toEqual([1, 1, 1, 1]);
  });

  it('Đạt mốc (chủ quán đặt chuỗi 1 ngày để thử) → nhận voucher đúng 1 lần cho chuỗi đó', async () => {
    await owner.patch('/api/admin/settings', { missions: DEFAULT_MISSIONS.map((m) => (m.key === 'streak_5' ? { ...m, target: 1 } : m)) });
    const r = await cus.post('/api/me/pay', { amount: 15000 }, { 'idempotency-key': key() });
    expect(r.json.receipt.vouchers_earned).toEqual([expect.objectContaining({ title: 'Chuỗi 1 ngày check-in', value: 10000, min_order: 40000 })]);
    const r2 = await cus.post('/api/me/pay', { amount: 15000 }, { 'idempotency-key': key() });
    expect(r2.json.receipt.vouchers_earned).toBeNull();
    const m = (await cus.get('/api/me/loyalty')).json.missions[0];
    expect(m).toMatchObject({ key: 'streak_5', done: true, progress: 1, target: 1 });
    expect((await owner.patch('/api/admin/settings', { missions: DEFAULT_MISSIONS.map((x) => (x.key === 'streak_10' ? { ...x, target: 0 } : x)) })).status).toBe(400);
  });
});
