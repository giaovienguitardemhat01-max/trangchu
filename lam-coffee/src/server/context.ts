import type pg from 'pg';
import type { Config } from './config.js';
import type { OtpProvider } from './auth/otpProviders.js';
import { RateLimiter } from './rateLimit.js';

export interface Ctx {
  db: pg.Pool;
  cfg: Config;
  storeId: string;
  otp: OtpProvider;
  limits: {
    otpIp: RateLimiter;
    lookupStaff: RateLimiter;
    manualCodeCard: RateLimiter;
    qrIssue: RateLimiter;
    general: RateLimiter;
  };
}

export function createLimits(): Ctx['limits'] {
  return {
    otpIp: new RateLimiter(10, 60 * 60_000),
    lookupStaff: new RateLimiter(30, 60_000),
    manualCodeCard: new RateLimiter(5, 10 * 60_000),
    qrIssue: new RateLimiter(30, 60_000),
    general: new RateLimiter(300, 60_000),
  };
}

/** Thông tin người gọi đã xác thực, do server xác định (không tin client). */
export interface Actor {
  userId: string;
  sessionId: string;
  role: 'customer' | 'staff' | 'owner';
  permissions: string[];
  requestId: string;
  ip: string;
}
