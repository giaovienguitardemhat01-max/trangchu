import type { Tx } from '../db.js';
import type pg from 'pg';

export interface AuditInput {
  storeId?: string | null;
  actorUserId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  requestId?: string;
  ip?: string;
  metadata?: Record<string, unknown>;
}

// Không bao giờ ghi các khóa nhạy cảm vào audit.
const SENSITIVE = /token|otp|code_hash|secret|password|payload/i;

export async function audit(c: Tx | pg.Pool, a: AuditInput): Promise<void> {
  const meta = Object.fromEntries(Object.entries(a.metadata || {}).filter(([k]) => !SENSITIVE.test(k)));
  await c.query(
    `INSERT INTO audit_events(store_id, actor_user_id, action, target_type, target_id, request_id, ip, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [a.storeId ?? null, a.actorUserId ?? null, a.action, a.targetType ?? null, a.targetId ?? null, a.requestId ?? null, a.ip ?? null, meta],
  );
}
