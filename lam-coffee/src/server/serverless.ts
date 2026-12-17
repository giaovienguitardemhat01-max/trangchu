import './serverless-env.js';
// Điểm vào dạng serverless (Vercel Functions): một app Fastify dùng chung giữa các request ấm.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { migrate } from '../../scripts/migrate.js';

type App = Awaited<ReturnType<typeof buildApp>>['app'];
// Bọc trong object: instance Fastify là "thenable", không trả trực tiếp từ async function.
let ready: Promise<{ app: App }> | null = null;

async function init() {
  const cfg = loadConfig();
  // Tự áp dụng migration khi khởi động (có khóa advisory, an toàn khi nhiều instance cùng chạy).
  if (process.env.AUTO_MIGRATE !== 'false') await migrate(cfg.databaseUrl, () => undefined);
  const { app } = await buildApp(cfg, { logger: false });
  await app.ready();
  return { app };
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!ready) ready = init().catch((e) => { ready = null; throw e; });
  let app: App;
  try { ({ app } = await ready); }
  catch (e) {
    console.error('Khởi động thất bại:', (e as Error).message);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><meta charset="utf-8"><title>LAM COFFEE</title><body style="font-family:system-ui;padding:24px"><h2>Hệ thống chưa sẵn sàng</h2><p>Máy chủ chưa kết nối được cơ sở dữ liệu. Chủ quán kiểm tra cấu hình DATABASE_URL trên Vercel.</p></body>');
    return;
  }
  app.server.emit('request', req, res);
}
