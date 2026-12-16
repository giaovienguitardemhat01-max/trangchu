import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from '../errors.js';

const scrypt = promisify(scryptCb) as (p: string, s: Buffer, len: number, o: object) => Promise<Buffer>;
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 32, PARAMS);
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString('base64')}$${h.toString('base64')}`;
}

export async function verifyHash(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: PARAMS.maxmem });
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/** Mật khẩu mặc định = số điện thoại dạng nội địa (0xxxxxxxxx); chấp nhận cả dạng 84/+84. */
export const defaultPasswordFor = (e164: string) => '0' + e164.slice(3);
export function isDefaultPassword(pw: string, e164: string): boolean {
  const s = pw.replace(/[\s.\-()]/g, '');
  return s === defaultPasswordFor(e164) || s === e164 || s === e164.slice(1);
}

export function validateNewPassword(pw: unknown, e164: string | null): string {
  if (typeof pw !== 'string' || pw.length < 6 || pw.length > 72) throw new AppError('VALIDATION', 'Mật khẩu mới phải từ 6 đến 72 ký tự.');
  if (e164 && isDefaultPassword(pw, e164)) throw new AppError('VALIDATION', 'Mật khẩu mới không được trùng số điện thoại.');
  if (/^(\d)\1+$/.test(pw) || ['123456', '1234567', '12345678', '123456789', '111111', '000000', 'password', 'matkhau'].includes(pw.toLowerCase())) {
    throw new AppError('VALIDATION', 'Mật khẩu quá dễ đoán. Hãy chọn mật khẩu khác.');
  }
  return pw;
}
