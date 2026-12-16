import type { Config } from '../config.js';
import { AppError } from '../errors.js';

/**
 * Nhà cung cấp OTP.
 * - managesCode=false: server tự sinh mã, lưu hash; provider chỉ gửi SMS.
 * - managesCode=true: provider (vd Twilio Verify) tự sinh và kiểm tra mã.
 */
export interface OtpProvider {
  name: string;
  managesCode: boolean;
  send(phoneE164: string, code?: string): Promise<void>;
  check?(phoneE164: string, code: string): Promise<boolean>;
}

/** CHỈ development/test: "gửi" OTP bằng cách ghi log + hộp thư trong bộ nhớ. */
export class DevConsoleOtp implements OtpProvider {
  name = 'dev_console';
  managesCode = false;
  outbox = new Map<string, string>();
  constructor(private env: string) {
    if (env === 'production') throw new Error('DevConsoleOtp bị cấm ở production');
  }
  async send(phone: string, code?: string) {
    this.outbox.set(phone, code!);
    if (this.env === 'development') console.log(`[DEV OTP] ${phone}: ${code}  (không gửi SMS thật)`);
  }
}

/** Twilio Verify (cần credentials; chưa nghiệm thu với tài khoản thật). */
export class TwilioVerifyOtp implements OtpProvider {
  name = 'twilio_verify';
  managesCode = true;
  constructor(private c: Config['twilio']) {}
  private auth() {
    return 'Basic ' + Buffer.from(`${this.c.accountSid}:${this.c.authToken}`).toString('base64');
  }
  async send(phone: string) {
    const r = await fetch(`https://verify.twilio.com/v2/Services/${this.c.serviceSid}/Verifications`, {
      method: 'POST',
      headers: { Authorization: this.auth(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: phone, Channel: 'sms', Locale: 'vi' }),
    });
    if (!r.ok) throw new AppError('INTERNAL', 'Không gửi được SMS. Vui lòng thử lại sau.');
  }
  async check(phone: string, code: string) {
    const r = await fetch(`https://verify.twilio.com/v2/Services/${this.c.serviceSid}/VerificationCheck`, {
      method: 'POST',
      headers: { Authorization: this.auth(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: phone, Code: code }),
    });
    if (!r.ok) return false;
    const j = (await r.json()) as { status?: string };
    return j.status === 'approved';
  }
}

/** OTP tắt (đăng nhập bằng mật khẩu): mọi yêu cầu gửi mã bị từ chối. */
export class DisabledOtp implements OtpProvider {
  name = 'disabled';
  managesCode = true;
  async send(): Promise<void> { throw new AppError('NOT_CONFIGURED', 'Đăng nhập bằng mã OTP chưa được bật.'); }
  async check() { return false; }
}

export function createOtpProvider(cfg: Config): OtpProvider {
  if (cfg.otpProvider === 'twilio_verify') return new TwilioVerifyOtp(cfg.twilio);
  if (cfg.env === 'production') return new DisabledOtp();
  return new DevConsoleOtp(cfg.env);
}
