import type pg from 'pg';
import type { Config } from './config.js';
import type { OtpProvider } from './auth/otpProviders.js';
import { FailureLimiter, RateLimiter } from './rateLimit.js';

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
    pwPhone: FailureLimiter;
    pwIp: FailureLimiter;
    forgotIp: RateLimiter;
  };
}

export function createLimits(): Ctx['limits'] {
  return {
    otpIp: new RateLimiter(10, 60 * 60_000),
    lookupStaff: new RateLimiter(30, 60_000),
    manualCodeCard: new RateLimiter(5, 10 * 60_000),
    qrIssue: new RateLimiter(30, 60_000),
    general: new RateLimiter(600, 60_000),
    pwPhone: new FailureLimiter(5, 15 * 60_000, 'Sai mật khẩu quá 5 lần. Vui lòng thử lại sau 15 phút hoặc dùng "Quên mật khẩu".'),
    pwIp: new FailureLimiter(30, 15 * 60_000, 'Quá nhiều lần đăng nhập sai từ thiết bị này. Vui lòng thử lại sau.'),
    forgotIp: new RateLimiter(5, 60 * 60_000),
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
