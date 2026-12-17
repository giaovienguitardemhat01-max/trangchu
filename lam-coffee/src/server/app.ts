import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import fstatic from '@fastify/static';
import formbody from '@fastify/formbody';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import type { Config } from './config.js';
import { createPool } from './db.js';
import { AppError } from './errors.js';
import { createLimits, type Actor, type Ctx } from './context.js';
import { createOtpProvider, DevConsoleOtp } from './auth/otpProviders.js';
import { ensureStore } from './services/store.js';
import { bootstrapOwnerFromEnv } from './services/bootstrap.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerCustomerRoutes } from './routes/customer.js';
import { registerPosRoutes } from './routes/pos.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerPasswordRoutes } from './routes/password.js';
import { COOKIE, loadSession, type SessionRow } from './auth/sessions.js';
import { grantedRoles } from './services/accounts.js';

declare module 'fastify' {
  interface FastifyRequest {
    session: SessionRow | null;
    actor: Actor | null;
  }
}

const here = path.dirname(fileURLToPath(import.meta.url));
// Có thể chỉ định qua biến môi trường khi chạy dạng serverless (bản đóng gói một file).
const PUBLIC_DIR = process.env.LAM_PUBLIC_DIR || path.resolve(here, '..', '..', 'public');
const require = createRequire(import.meta.url);

export async function buildApp(cfg: Config, opts: { logger?: boolean } = {}) {
  const db = createPool(cfg.databaseUrl);
  const storeId = await ensureStore(db, cfg.storeName);
  await bootstrapOwnerFromEnv(db, storeId);
  const ctx: Ctx = { db, cfg, storeId, otp: createOtpProvider(cfg), limits: createLimits() };

  const app = Fastify({
    logger: opts.logger ? { level: 'info', redact: ['req.headers.cookie', 'req.headers["x-csrf-token"]', 'req.headers["idempotency-key"]'] } : false,
    genReqId: () => randomUUID(),
    trustProxy: cfg.env === 'production',
    bodyLimit: 32 * 1024,
  });
  app.decorate('ctx', ctx);
  app.decorateRequest('session', null);
  app.decorateRequest('actor', null);

  await app.register(cookie);
  await app.register(formbody);
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        mediaSrc: ["'self'", 'blob:'],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'", 'https://accounts.google.com'],
        upgradeInsecureRequests: cfg.env === 'production' ? [] : null,
      },
    },
    hsts: cfg.env === 'production' ? { maxAge: 31536000 } : false,
    crossOriginEmbedderPolicy: false,
  });

  // Nạp phiên từ cookie; xác định vai trò hợp lệ từ DB (không tin client).
  app.addHook('preHandler', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    const s = await loadSession(db, req.cookies[COOKIE]);
    // Đã đăng nhập: giới hạn theo tài khoản (nhiều khách dùng chung wifi quán = chung IP). Chưa đăng nhập: theo IP.
    ctx.limits.general.check(s ? 'u:' + s.user_id : 'ip:' + req.ip);
    req.session = s;
    if (s) {
      const { roles, permissions } = await grantedRoles(db, s.user_id, storeId);
      const role = roles.includes(s.active_role) ? s.active_role : 'customer';
      req.actor = { userId: s.user_id, sessionId: s.id, role, permissions: role === 'customer' ? [] : permissions, requestId: req.id, ip: req.ip };
      // Đăng nhập bằng mật khẩu mặc định (= SĐT): chỉ được xem hồ sơ, đổi mật khẩu, đăng xuất.
      const path = req.url.split('?')[0];
      if (s.auth_method === 'password_default' && !['/api/me', '/api/me/password', '/api/auth/logout', '/api/auth/config'].includes(path)) {
        throw new AppError('PASSWORD_CHANGE_REQUIRED');
      }
    }
    // CSRF: mọi request thay đổi trạng thái phải là JSON (buộc preflight cross-site) và, nếu có phiên, kèm token.
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (unsafe && !req.url.startsWith('/api/auth/google/dev-mock')) {
      const origin = req.headers.origin;
      if (origin && origin !== cfg.publicUrl && cfg.env === 'production') throw new AppError('CSRF');
      if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new AppError('CSRF');
      if (s && req.headers['x-csrf-token'] !== s.csrf_token) throw new AppError('CSRF');
    }
  });

  app.addHook('onSend', async (req, reply, payload) => {
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details, request_id: req.id } });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: { code: 'VALIDATION', message: 'Dữ liệu không hợp lệ.', request_id: req.id } });
    }
    req.log.error({ err }, 'unhandled');
    if (!opts.logger && cfg.env !== 'test') console.error(err);
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Có lỗi hệ thống. Vui lòng thử lại.', request_id: req.id } });
  });

  registerAuthRoutes(app, ctx);
  registerCustomerRoutes(app, ctx);
  registerPosRoutes(app, ctx);
  registerAdminRoutes(app, ctx);
  registerPasswordRoutes(app, ctx);

  app.get('/api/health', async () => {
    await db.query('SELECT 1');
    return { ok: true };
  });

  // Chỉ dev/test: đọc OTP đã "gửi" để thử nghiệm và chạy e2e.
  if (cfg.env !== 'production' && ctx.otp instanceof DevConsoleOtp) {
    const otp = ctx.otp;
    app.get('/api/dev/otp', async (req) => {
      const phone = String((req.query as { phone?: string }).phone || '');
      return { code: otp.outbox.get(phone) ?? null };
    });
  }

  // ---- Static frontend ----
  await app.register(fstatic, {
    root: PUBLIC_DIR,
    prefix: '/',
    index: false,
    wildcard: false,
    setHeaders(res, p) {
      if (p.endsWith('sw.js') || p.endsWith('.html') || p.endsWith('.webmanifest')) res.header('Cache-Control', 'no-cache');
      else res.header('Cache-Control', 'public, max-age=300');
    },
  });
  app.get('/vendor/jsQR.js', async (_req, reply) => {
    let dir: string;
    try { dir = path.dirname(require.resolve('jsqr/dist/jsQR.js')); } catch { dir = path.join(PUBLIC_DIR, '..', 'vendor'); } // bản đóng gói serverless (deploy-dist/vendor)
    return reply.type('application/javascript').header('Cache-Control', 'public, max-age=86400').sendFile('jsQR.js', dir);
  });
  const spa = async (req: FastifyRequest, reply: FastifyReply) => {
    reply.header('Cache-Control', 'no-cache');
    return reply.sendFile('index.html', PUBLIC_DIR);
  };
  app.get('/', spa);
  for (const p of ['/login', '/onboarding', '/app', '/app/*', '/pos', '/pos/*', '/admin', '/admin/*']) app.get(p, spa);
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } });
    return reply.status(404).type('text/html').send('<!doctype html><meta charset="utf-8"><title>404</title><p>Không tìm thấy trang. <a href="/">Về trang chủ</a></p>');
  });

  app.addHook('onClose', async () => { await db.end(); });
  return { app, ctx };
}

declare module 'fastify' {
  interface FastifyInstance { ctx: Ctx }
}
