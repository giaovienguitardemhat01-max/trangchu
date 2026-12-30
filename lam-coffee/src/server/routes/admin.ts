import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../context.js';
import * as A from '../services/admin.js';
import { storeQr } from '../services/selfpay.js';
import * as M from '../services/menu.js';
import { body, need, query } from './util.js';

export function registerAdminRoutes(app: FastifyInstance, ctx: Ctx) {
  const id = (req: { params: unknown }) => (req.params as { id: string }).id;
  app.get('/api/admin/dashboard', async (req) => A.dashboard(ctx, need(req), query(req)));
  app.get('/api/admin/members', async (req) => {
    const q = query(req);
    return A.listMembers(ctx, need(req), { q: q.q, status: q.status, page: Number(q.page) });
  });
  app.post('/api/admin/members', async (req) => A.createMember(ctx, need(req), body(req)));
  app.get('/api/admin/members/:id', async (req) => A.memberDetail(ctx, need(req), id(req)));
  app.patch('/api/admin/cards/:id/status', async (req) => A.setCardStatus(ctx, need(req), id(req), body(req)));
  app.post('/api/admin/cards/:id/replace', async (req) => A.replaceCard(ctx, need(req), id(req), body(req)));
  app.get('/api/admin/transactions', async (req) => {
    const q = query(req);
    return A.listTransactions(ctx, need(req), { ...q, page: Number(q.page) });
  });
  app.get('/api/admin/transactions/:id', async (req) => A.transactionDetail(ctx, need(req), id(req)));
  app.post('/api/admin/transactions/:id/refund', async (req, reply) => {
    const r = await A.refund(ctx, need(req), id(req), req.headers['idempotency-key'], body(req));
    return reply.status(r.replayed ? 200 : 201).send(r);
  });
  app.get('/api/admin/reports/reconciliation', async (req) => A.reconciliation(ctx, need(req), query(req)));
  app.get('/api/admin/reports/transactions.csv', async (req, reply) => {
    const q = query(req);
    const r = await A.exportTransactionsCsv(ctx, need(req), { ...q, page: 1 });
    return reply.type('text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${r.filename}"`).send(r.body);
  });
  app.get('/api/admin/staff', async (req) => A.listStaff(ctx, need(req)));
  app.post('/api/admin/staff', async (req) => A.createCashier(ctx, need(req), body(req)));
  app.post('/api/admin/staff/invitations', async (req) => A.inviteStaff(ctx, need(req), body(req)));
  app.post('/api/admin/staff/invitations/:id/cancel', async (req) => A.cancelInvitation(ctx, need(req), id(req)));
  app.patch('/api/admin/staff/:id', async (req) => A.updateStaff(ctx, need(req), id(req), body(req)));
  app.get('/api/admin/settings', async (req) => A.getSettings(ctx, need(req)));
  app.patch('/api/admin/settings', async (req) => A.updateSettings(ctx, need(req), body(req)));
  app.post('/api/admin/menu', async (req) => M.createMenuItem(ctx, need(req), body(req)));
  app.patch('/api/admin/menu/:id', async (req) => M.updateMenuItem(ctx, need(req), id(req), body(req)));
  app.delete('/api/admin/menu/:id', async (req) => M.deleteMenuItem(ctx, need(req), id(req)));
  app.get('/api/admin/bank-qr', async (req) => A.storeBankQr(ctx, need(req)));
  app.get('/api/admin/store-qr', async (req) => storeQr(ctx, need(req)));
  app.get('/api/admin/audit', async (req) => A.listAudit(ctx, need(req), { page: Number(query(req).page) }));
}
