import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../errors.js';
import type { Actor, Ctx } from '../context.js';
import { COOKIE } from '../auth/sessions.js';

export function need(req: FastifyRequest): Actor {
  if (!req.actor) throw new AppError('AUTH_REQUIRED');
  return req.actor;
}

export function setSessionCookie(ctx: Ctx, reply: FastifyReply, token: string, maxAgeSec: number) {
  reply.setCookie(COOKIE, token, { httpOnly: true, secure: ctx.cfg.secureCookies, sameSite: 'lax', path: '/', maxAge: maxAgeSec });
}

export const body = (req: FastifyRequest) => (req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {});
export const query = (req: FastifyRequest) => (req.query || {}) as Record<string, string>;
