import { sha256, sixDigits, safeEqual } from '../crypto.js';
import { AppError } from '../errors.js';
import type { Ctx } from '../context.js';

const OTP_TTL_SEC = 300;
const RESEND_AFTER_SEC = 60;
const MAX_PER_PHONE_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

export async function startOtp(ctx: Ctx, phone: string, ip: string, purpose: 'login' | 'link') {
  ctx.limits.otpIp.check('ip:' + ip);
  const recent = await ctx.db.query(
    `SELECT created_at FROM otp_challenges WHERE phone=$1 AND created_at > now() - interval '1 hour' ORDER BY created_at DESC`,
    [phone],
  );
  if (recent.rows.length >= MAX_PER_PHONE_PER_HOUR) throw new AppError('RATE_LIMITED', 'Đã gửi quá nhiều mã cho số này. Vui lòng thử lại sau 1 giờ.');
  if (recent.rows[0]) {
    const wait = RESEND_AFTER_SEC - Math.floor((Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000);
    if (wait > 0) throw new AppError('RATE_LIMITED', `Vui lòng chờ ${wait} giây để gửi lại mã.`, { resend_after: wait });
  }
  const code = ctx.otp.managesCode ? undefined : sixDigits();
  const ins = await ctx.db.query(
    `INSERT INTO otp_challenges(phone, code_hash, purpose, ip, expires_at) VALUES ($1,$2,$3,$4, now() + make_interval(secs => $5)) RETURNING id`,
    [phone, null, purpose, ip, OTP_TTL_SEC],
  );
  const id = ins.rows[0].id as string;
  if (code) await ctx.db.query('UPDATE otp_challenges SET code_hash=$2 WHERE id=$1', [id, sha256(id + ':' + code)]);
  await ctx.otp.send(phone, code);
  return { challenge_id: id, expires_in: OTP_TTL_SEC, resend_after: RESEND_AFTER_SEC };
}

/** Xác minh OTP; mã chỉ dùng một lần. Trả về số điện thoại đã xác minh. */
export async function verifyOtp(ctx: Ctx, challengeId: string, code: string, purpose: 'login' | 'link'): Promise<string> {
  if (!/^[0-9a-f-]{36}$/.test(challengeId) || !/^\d{6}$/.test(code)) throw new AppError('OTP_INVALID');
  const r = await ctx.db.query(
    `UPDATE otp_challenges SET attempts = attempts + 1
     WHERE id=$1 AND consumed_at IS NULL RETURNING phone, code_hash, attempts, expires_at, purpose`,
    [challengeId],
  );
  const ch = r.rows[0];
  if (!ch || ch.purpose !== purpose) throw new AppError('OTP_INVALID');
  if (new Date(ch.expires_at) < new Date()) throw new AppError('OTP_EXPIRED');
  if (ch.attempts > MAX_ATTEMPTS) throw new AppError('OTP_TOO_MANY');
  let ok: boolean;
  if (ctx.otp.managesCode) ok = !!(await ctx.otp.check?.(ch.phone, code));
  else ok = !!ch.code_hash && safeEqual(ch.code_hash, sha256(challengeId + ':' + code));
  if (!ok) throw new AppError('OTP_INVALID', `Mã OTP không đúng. Còn ${Math.max(0, MAX_ATTEMPTS - ch.attempts)} lần thử.`);
  const done = await ctx.db.query('UPDATE otp_challenges SET consumed_at=now() WHERE id=$1 AND consumed_at IS NULL RETURNING id', [challengeId]);
  if (!done.rows[0]) throw new AppError('OTP_INVALID');
  return ch.phone;
}
