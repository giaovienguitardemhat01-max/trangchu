import type pg from 'pg';
import { randomToken, sha256 } from '../crypto.js';
import { AppError } from '../errors.js';
import { grantedRoles, type Role } from '../services/accounts.js';
import type { Config } from '../config.js';

export const COOKIE = 'lam_sid';

export async function createSession(db: pg.Pool, cfg: Config, storeId: string, userId: string, meta: { ip?: string; ua?: string; method?: 'otp' | 'google' | 'password' | 'password_default' }) {
  const { roles } = await grantedRoles(db, userId, storeId);
  // Vai trò mặc định do server chọn theo quyền đã được cấp.
  const active: Role = roles.includes('owner') ? 'owner' : roles.includes('staff') ? 'staff' : 'customer';
  const hours = roles.length > 1 ? cfg.staffSessionTtlHours : cfg.sessionTtlHours;
  const token = randomToken(32);
  await db.query(
    `INSERT INTO sessions(token_hash, user_id, csrf_token, active_role, ip, user_agent, expires_at, auth_method)
     VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(hours => $7), $8)`,
    [sha256(token), userId, randomToken(24), active, meta.ip ?? null, (meta.ua || '').slice(0, 200), hours, meta.method ?? 'otp'],
  );
  return { token, maxAgeSec: hours * 3600 };
}

export interface SessionRow {
  id: string; user_id: string; csrf_token: string; active_role: Role; created_at: Date; display_name: string;
  onboarded_at: Date | null;
  auth_method: string;
}

export async function loadSession(db: pg.Pool, token: string | undefined): Promise<SessionRow | null> {
  if (!token || token.length > 100) return null;
  const r = await db.query(
    `SELECT s.id, s.user_id, s.csrf_token, s.active_role, s.created_at, s.expires_at, s.revoked_at, s.last_seen_at, s.auth_method,
            u.display_name, u.status, u.onboarded_at
     FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1`,
    [sha256(token)],
  );
  const s = r.rows[0];
  if (!s) return null;
  if (s.revoked_at || s.status !== 'active') return null;
  if (new Date(s.expires_at) < new Date()) throw new AppError('AUTH_EXPIRED');
  if (Date.now() - new Date(s.last_seen_at).getTime() > 60_000) {
    db.query('UPDATE sessions SET last_seen_at=now() WHERE id=$1', [s.id]).catch(() => undefined);
  }
  return s;
}

export async function revokeSession(db: pg.Pool, sessionId: string) {
  await db.query('UPDATE sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL', [sessionId]);
}

export async function revokeUserSessions(c: pg.Pool | pg.PoolClient, userId: string) {
  await c.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [userId]);
}
