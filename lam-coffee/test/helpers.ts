import pg from 'pg';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/app.js';
import { loadConfig } from '../src/server/config.js';
import { migrate } from '../scripts/migrate.js';
import { seed } from '../scripts/seed.js';
import { loginWithIdentity } from '../src/server/services/accounts.js';
import { createSession } from '../src/server/auth/sessions.js';
import type { Ctx } from '../src/server/context.js';

export const TEST_DB = process.env.TEST_DATABASE_URL || 'postgres://lam:lam_dev_pw@localhost:5432/lam_coffee_test';

export async function resetDb() {
  const c = new pg.Client({ connectionString: TEST_DB });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  await migrate(TEST_DB, () => undefined);
}

export interface TestEnv { app: FastifyInstance; ctx: Ctx; seedCards: Record<string, string> }

export async function setup(): Promise<TestEnv> {
  await resetDb();
  const db = new pg.Pool({ connectionString: TEST_DB });
  const s = await seed(db);
  // Test nghiệp vụ cơ bản chạy khi tắt khuyến mãi, nạp tối thiểu, cấp độ và nhiệm vụ; test khuyến mãi tự bật lại (test/bonus.test.ts).
  await db.query(`UPDATE stores SET settings = settings || '{"bonus_percent": 0, "topup_min": null, "tiers": [{"name": "Thành viên", "min_topup": 0, "extra_percent": 0}], "missions": [{"key": "first_purchase", "enabled": false, "reward": 10000}, {"key": "visits_week", "enabled": false, "target": 5, "reward": 20000}, {"key": "spend_month", "enabled": false, "target": 1000000, "reward": 50000}, {"key": "combo_month", "enabled": false, "target": 3, "min_items": 2, "reward": 30000}]}'::jsonb`);
  await db.end();
  const cfg = loadConfig({ env: 'test', databaseUrl: TEST_DB, otpProvider: 'dev_console', google: { clientId: '', clientSecret: '', mode: 'dev_mock' }, publicUrl: 'http://localhost:3000' });
  const { app, ctx } = await buildApp(cfg);
  const seedCards = Object.fromEntries(s.cards.map((c: { display_name: string; public_code: string }) => [c.display_name, c.public_code]));
  return { app, ctx, seedCards };
}

/** Phiên HTTP giả lập trình duyệt: cookie + CSRF. */
export class Agent {
  cookie = '';
  csrf = '';
  constructor(private app: FastifyInstance) {}
  async req(method: string, url: string, payload?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (method !== 'GET') { h['content-type'] = 'application/json'; if (this.csrf) h['x-csrf-token'] = this.csrf; }
    const r = await this.app.inject({ method: method as 'GET', url, headers: h, payload: method === 'GET' ? undefined : JSON.stringify(payload ?? {}) });
    const sc = r.headers['set-cookie'];
    if (sc) {
      const v = (Array.isArray(sc) ? sc : [sc]).map((x) => x.split(';')[0]).find((x) => x.startsWith('lam_sid='));
      if (v) { this.cookie = v; await this.refreshCsrf(); }
    }
    let json: any = null;
    try { json = r.json(); } catch { /* not json */ }
    return { status: r.statusCode, json, raw: r };
  }
  async refreshCsrf() {
    const r = await this.app.inject({ method: 'GET', url: '/api/me', headers: { cookie: this.cookie } });
    if (r.statusCode === 200) this.csrf = r.json().csrf_token;
  }
  get = (u: string) => this.req('GET', u);
  post = (u: string, b?: unknown, h?: Record<string, string>) => this.req('POST', u, b, h);
  patch = (u: string, b?: unknown) => this.req('PATCH', u, b);
  del = (u: string) => this.req('DELETE', u, {});
}

/** Đăng nhập nhanh bằng danh tính đã xác minh (bỏ qua OTP; flow OTP có test riêng). */
export async function loginAs(env: TestEnv, phone: string): Promise<Agent> {
  const { userId } = await loginWithIdentity(env.ctx.db, env.ctx.storeId, { provider: 'phone', subject: phone });
  const { token } = await createSession(env.ctx.db, env.ctx.cfg, env.ctx.storeId, userId, {});
  const a = new Agent(env.app);
  a.cookie = 'lam_sid=' + token;
  await a.refreshCsrf();
  return a;
}

export const key = () => 'k_' + randomUUID().replace(/-/g, '');

export async function balanceOf(env: TestEnv, cardCode: string): Promise<number> {
  const r = await env.ctx.db.query('SELECT w.balance FROM wallets w JOIN cards c ON c.wallet_id=w.id WHERE c.public_code=$1', [cardCode]);
  return r.rows[0].balance;
}

export async function countLedger(env: TestEnv, cardCode: string): Promise<number> {
  const r = await env.ctx.db.query('SELECT count(*)::int n FROM ledger_entries l JOIN cards c ON c.wallet_id=l.wallet_id WHERE c.public_code=$1', [cardCode]);
  return r.rows[0].n;
}

/** Khách mở QR, quầy quét => checkout_id. */
export async function scan(customer: Agent, staff: Agent) {
  const qr = await customer.post('/api/me/card/qr');
  if (qr.status !== 200) throw new Error('QR failed ' + JSON.stringify(qr.json));
  const s = await staff.post('/api/pos/scan', { payload: qr.json.payload });
  if (s.status !== 200) throw new Error('scan failed ' + JSON.stringify(s.json));
  return { checkoutId: s.json.checkout_id as string, qr: qr.json, scan: s.json };
}
