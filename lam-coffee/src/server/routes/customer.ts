import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import { AppError } from '../errors.js';
import { cancelTopupRequest, completeOnboarding, createTopupRequest, topupTransferQr, myBankQr, getMe, getWallet, myTransactions } from '../services/customer.js';
import { issueQr, qrStatus } from '../services/qr.js';
import { selfPay } from '../services/selfpay.js';
import { listMenu } from '../services/menu.js';
import { myLoyalty } from '../services/loyalty.js';
import { body, need, query } from './util.js';

export function registerCustomerRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/api/me', async (req) => getMe(ctx, need(req), req.session!.csrf_token, req.session!.auth_method));
  app.post('/api/me/onboarding', async (req) => completeOnboarding(ctx, need(req), body(req)));
  app.get('/api/menu', async (req) => listMenu(ctx, need(req), query(req).all === '1'));
  app.get('/api/me/loyalty', async (req) => myLoyalty(ctx, need(req)));
  app.get('/api/me/wallet', async (req) => getWallet(ctx, need(req)));
  app.get('/api/me/transactions', async (req) => {
    const q = query(req);
    return myTransactions(ctx, need(req), { kind: q.kind, page: Number(q.page) });
  });
  app.post('/api/me/card/qr', async (req) => {
    const a = need(req);
    const r = await issueQr(ctx, a.userId);
    return { id: r.id, payload: r.payload, svg: r.svg, short_code: r.short_code, card_code: r.card_code, expires_at: r.expires_at, ttl: r.ttl };
  });
  app.get('/api/me/card/qr/:id', async (req) => qrStatus(ctx, need(req).userId, (req.params as { id: string }).id));
  app.post('/api/me/pay', async (req, reply) => {
    const r = await selfPay(ctx, need(req), req.headers['idempotency-key'], body(req));
    return reply.status(r.replayed ? 200 : 201).send(r);
  });
  app.post('/api/me/topup-requests', async (req) => createTopupRequest(ctx, need(req), body(req)));
  app.get('/api/me/bank-qr', async (req) => myBankQr(ctx, need(req)));
  app.get('/api/me/topup-requests/:id/qr', async (req) => topupTransferQr(ctx, need(req), (req.params as { id: string }).id));
  app.post('/api/me/topup-requests/:id/cancel', async (req) => {
    const id = (req.params as { id: string }).id;
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND');
    return cancelTopupRequest(ctx, need(req), id);
  });
}
