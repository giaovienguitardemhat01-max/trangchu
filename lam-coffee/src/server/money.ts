import { AppError } from './errors.js';

/** Hạn mức kỹ thuật tuyệt đối (chống tràn số / nhập nhầm), không phải chính sách kinh doanh. */
export const HARD_MAX_AMOUNT = 100_000_000;

/** Chuẩn hóa số tiền: chỉ chấp nhận số nguyên dương VND. Không parse chuỗi có dấu thập phân. */
export function parseAmount(v: unknown): number {
  let n: number;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^\d{1,12}$/.test(v.trim())) n = Number(v.trim());
  else throw new AppError('AMOUNT_INVALID');
  if (!Number.isSafeInteger(n) || n <= 0 || n > HARD_MAX_AMOUNT) throw new AppError('AMOUNT_INVALID');
  return n;
}

export const formatVnd = (n: number) => new Intl.NumberFormat('vi-VN').format(n) + ' đ';
