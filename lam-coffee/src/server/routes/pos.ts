import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import { commitTx, lookupCard, previewTx, scanQr, staffHistory, txByRequest, checkoutView, createMemberAtCounter, pendingTopups } from '../services/pos.js';
import { AppError } from '../errors.js';
import { recentSelfPayments } from '../services/selfpay.js';
import { body, need, query } from './util.js';

export function registerPosRoutes(app: FastifyInstance, ctx: Ctx) {
  app.post('/api/pos/scan', async (req) => scanQr(ctx, need(req), body(req).payload));
  app.post('/api/pos/lookup', async (req) => {
    const b = body(req);
    return lookupCard(ctx, need(req), b.card_code, b.short_code);
  });
  app.get('/api/pos/topup-requests', async (req) => pendingTopups(ctx, need(req)));
  app.get('/api/pos/self-payments', async (req) => recentSelfPayments(ctx, need(req)));
  app.post('/api/pos/members', async (req) => createMemberAtCounter(ctx, need(req), body(req)));
  app.get('/api/pos/checkouts/:id', async (req) => {
    const a = need(req);
    if (a.role === 'customer') throw new AppError('FORBIDDEN');
    const id = (req.params as { id: string }).id;
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND');
    return checkoutView(ctx, a, id);
  });
  app.post('/api/pos/transactions/preview', async (req) => previewTx(ctx, need(req), body(req)));
  app.post('/api/pos/transactions', async (req, reply) => {
    const r = await commitTx(ctx, need(req), req.headers['idempotency-key'], body(req));
    return reply.status(r.replayed ? 200 : 201).send(r);
  });
  app.get('/api/transactions/by-request/:key', async (req) => {
    const a = need(req);
    if (a.role === 'customer') throw new AppError('FORBIDDEN');
    return txByRequest(ctx, a, (req.params as { key: string }).key);
  });
  app.get('/api/pos/history', async (req) => {
    const q = query(req);
    return staffHistory(ctx, need(req), { kind: q.kind, page: Number(q.page) });
  });
}
