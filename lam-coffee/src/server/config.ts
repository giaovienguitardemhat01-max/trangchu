import 'dotenv/config';

export type Env = 'development' | 'test' | 'production';

export interface Config {
  env: Env;
  port: number;
  publicUrl: string;
  databaseUrl: string;
  storeName: string;
  otpProvider: 'dev_console' | 'twilio_verify';
  twilio: { accountSid: string; authToken: string; serviceSid: string };
  google: { clientId: string; clientSecret: string; mode: '' | 'dev_mock' };
  sessionTtlHours: number;
  staffSessionTtlHours: number;
  qrTtlSeconds: number;
  checkoutTtlSeconds: number;
  secureCookies: boolean;
  otpLogin: boolean;
}

function num(v: string | undefined, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const env = (process.env.NODE_ENV as Env) || 'development';
  if (!['development', 'test', 'production'].includes(env)) throw new Error('NODE_ENV không hợp lệ');
  const cfg: Config = {
    env,
    port: num(process.env.PORT, 3000),
    publicUrl: (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, ''),
    // Neon/Vercel Postgres có thể đặt tên biến là POSTGRES_URL.
    databaseUrl: process.env.DATABASE_URL || process.env.POSTGRES_URL || '',
    storeName: process.env.STORE_NAME || 'LAM COFFEE',
    otpProvider: (process.env.OTP_PROVIDER as Config['otpProvider']) || 'dev_console',
    twilio: {
      accountSid: process.env.TWILIO_ACCOUNT_SID || '',
      authToken: process.env.TWILIO_AUTH_TOKEN || '',
      serviceSid: process.env.TWILIO_VERIFY_SERVICE_SID || '',
    },
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID || '',
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      mode: (process.env.GOOGLE_MODE as '' | 'dev_mock') || '',
    },
    sessionTtlHours: num(process.env.SESSION_TTL_HOURS, 720),
    staffSessionTtlHours: num(process.env.STAFF_SESSION_TTL_HOURS, 16),
    qrTtlSeconds: 60,
    checkoutTtlSeconds: 300,
    secureCookies: env === 'production',
    otpLogin: process.env.LOGIN_OTP === 'true',
    ...overrides,
  };
  assertSafe(cfg);
  return cfg;
}

/** Guard: không cho chạy cơ chế giả lập ở production. */
export function assertSafe(cfg: Config): void {
  if (!cfg.databaseUrl) throw new Error('Thiếu DATABASE_URL');
  if (cfg.env !== 'production') return;
  if (cfg.otpLogin && cfg.otpProvider === 'dev_console') throw new Error('OTP_PROVIDER=dev_console bị cấm ở production');
  if (cfg.google.mode === 'dev_mock') throw new Error('GOOGLE_MODE=dev_mock bị cấm ở production');
  if (!cfg.publicUrl.startsWith('https://')) throw new Error('PUBLIC_URL phải là HTTPS ở production');
  if (cfg.otpProvider === 'twilio_verify' && (!cfg.twilio.accountSid || !cfg.twilio.authToken || !cfg.twilio.serviceSid)) {
    throw new Error('Thiếu cấu hình Twilio Verify');
  }
}
