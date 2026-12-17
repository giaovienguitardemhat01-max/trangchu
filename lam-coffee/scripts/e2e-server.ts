// Khởi động server cho Playwright: DB e2e riêng, reset + migrate + seed demo. Chỉ test.
import pg from 'pg';
import { migrate } from './migrate.js';
import { seed } from './seed.js';
import { loadConfig } from '../src/server/config.js';
import { buildApp } from '../src/server/app.js';

const url = process.env.E2E_DATABASE_URL || 'postgres://lam:lam_dev_pw@localhost:5432/lam_coffee_e2e';
const c = new pg.Client({ connectionString: url });
await c.connect();
await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
await c.end();
await migrate(url, () => undefined);
const db = new pg.Pool({ connectionString: url });
const s = await seed(db);
await db.query(`UPDATE stores SET settings = settings || '{"bonus_percent": 0, "topup_min": null, "topup_presets": [100000, 200000, 500000], "tiers": [{"name": "Thành viên", "min_topup": 0, "extra_percent": 0}], "missions": [{"key": "first_purchase", "enabled": false, "reward": 10000}, {"key": "visits_week", "enabled": false, "target": 5, "reward": 20000}, {"key": "spend_month", "enabled": false, "target": 1000000, "reward": 50000}, {"key": "combo_month", "enabled": false, "target": 3, "min_items": 2, "reward": 30000}]}'::jsonb`); // kịch bản E2E dùng số tròn (tắt ưu đãi, cấp độ, nhiệm vụ)
await db.end();
console.log(JSON.stringify(s.cards));
const cfg = loadConfig({ env: 'test', databaseUrl: url, port: 3100, publicUrl: 'http://localhost:3100', otpProvider: 'dev_console', google: { clientId: '', clientSecret: '', mode: 'dev_mock' } });
const { app } = await buildApp(cfg);
await app.listen({ port: 3100, host: '127.0.0.1' });
console.log('e2e server ready');
