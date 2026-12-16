import { AppError } from './errors.js';

/** Chuẩn hóa số điện thoại Việt Nam sang E.164 (+84...). */
export function normalizePhone(input: unknown): string {
  if (typeof input !== 'string') throw new AppError('VALIDATION', 'Số điện thoại không hợp lệ.');
  let s = input.replace(/[\s.\-()]/g, '');
  if (s.startsWith('+84')) s = s.slice(3);
  else if (s.startsWith('84') && s.length === 11) s = s.slice(2);
  else if (s.startsWith('0')) s = s.slice(1);
  if (!/^[35789]\d{8}$/.test(s)) throw new AppError('VALIDATION', 'Số điện thoại không hợp lệ.');
  return '+84' + s;
}

export const maskPhone = (e164: string | null | undefined) =>
  e164 ? '0' + e164.slice(3, 5) + '•••' + e164.slice(-4) : null;

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [u, d] = email.split('@');
  return (u.length <= 2 ? u[0] + '•' : u.slice(0, 2) + '•••') + '@' + d;
}
