import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { randomToken } from '../crypto.js';
import { AppError } from '../errors.js';
import type { Ctx } from '../context.js';
import type { IdentityClaim } from '../services/accounts.js';

const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));

export function googleEnabled(ctx: Ctx): 'real' | 'dev_mock' | false {
  if (ctx.cfg.google.mode === 'dev_mock' && ctx.cfg.env !== 'production') return 'dev_mock';
  if (ctx.cfg.google.clientId && ctx.cfg.google.clientSecret) return 'real';
  return false;
}

const redirectUri = (ctx: Ctx) => `${ctx.cfg.publicUrl}/api/auth/google/callback`;

/** Bắt đầu OIDC Authorization Code + PKCE (S256) + state + nonce. */
export async function googleStart(ctx: Ctx, purpose: 'login' | 'link', linkUserId?: string): Promise<string> {
  const mode = googleEnabled(ctx);
  if (!mode) throw new AppError('NOT_CONFIGURED', 'Đăng nhập Google chưa được cấu hình.');
  const state = randomToken(24), verifier = randomToken(48), nonce = randomToken(16);
  await ctx.db.query(
    `INSERT INTO oauth_states(state, code_verifier, nonce, purpose, link_user_id, expires_at) VALUES ($1,$2,$3,$4,$5, now() + interval '10 minutes')`,
    [state, verifier, nonce, purpose, linkUserId ?? null],
  );
  if (mode === 'dev_mock') return `/api/auth/google/dev-mock?state=${encodeURIComponent(state)}`;
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({
    client_id: ctx.cfg.google.clientId, redirect_uri: redirectUri(ctx), response_type: 'code',
    scope: 'openid email profile', state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function consumeState(ctx: Ctx, state: string) {
  const r = await ctx.db.query('DELETE FROM oauth_states WHERE state=$1 RETURNING *', [state]);
  const s = r.rows[0];
  if (!s || new Date(s.expires_at) < new Date()) throw new AppError('AUTH_EXPIRED', 'Phiên đăng nhập Google đã hết hạn. Vui lòng thử lại.');
  return s as { code_verifier: string; nonce: string; purpose: 'login' | 'link'; link_user_id: string | null };
}

export async function googleCallback(ctx: Ctx, code: string, state: string) {
  const s = await consumeState(ctx, state);
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: ctx.cfg.google.clientId, client_secret: ctx.cfg.google.clientSecret,
      redirect_uri: redirectUri(ctx), grant_type: 'authorization_code', code_verifier: s.code_verifier,
    }),
  });
  if (!tokenRes.ok) throw new AppError('AUTH_EXPIRED', 'Không xác thực được với Google.');
  const { id_token } = (await tokenRes.json()) as { id_token?: string };
  if (!id_token) throw new AppError('AUTH_EXPIRED');
  const { payload } = await jwtVerify(id_token, JWKS, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: ctx.cfg.google.clientId,
  });
  if (payload.nonce !== s.nonce) throw new AppError('AUTH_EXPIRED');
  if (payload.email_verified !== true) throw new AppError('FORBIDDEN', 'Email Google chưa được xác minh.');
  const claim: IdentityClaim = {
    provider: 'google', subject: String(payload.sub), email: String(payload.email || '').toLowerCase() || null,
    name: typeof payload.name === 'string' ? payload.name : null,
  };
  return { claim, purpose: s.purpose, linkUserId: s.link_user_id };
}

/** CHỈ dev/test: giả lập Google trả về danh tính đã xác minh. */
export async function googleDevMockCallback(ctx: Ctx, state: string, email: string, name: string) {
  if (googleEnabled(ctx) !== 'dev_mock') throw new AppError('FORBIDDEN');
  const s = await consumeState(ctx, state);
  const e = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new AppError('VALIDATION', 'Email không hợp lệ.');
  const claim: IdentityClaim = { provider: 'google', subject: 'devmock:' + e, email: e, name: name.trim() || null };
  return { claim, purpose: s.purpose, linkUserId: s.link_user_id };
}
