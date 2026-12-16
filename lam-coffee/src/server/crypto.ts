import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sixDigits = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

// Mã thẻ công khai: ngẫu nhiên, không tuần tự, bỏ ký tự dễ nhầm (0/O, 1/I/L).
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function cardCode(): string {
  let s = 'LC';
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(0, ALPHABET.length)];
  return s;
}

/** Hash ổn định cho payload idempotency (thứ tự key cố định). */
export function requestHash(obj: Record<string, unknown>): string {
  const keys = Object.keys(obj).sort();
  return sha256(JSON.stringify(keys.map((k) => [k, obj[k] ?? null])));
}
