import { AppError } from './errors.js';

/**
 * Bộ giới hạn tần suất trong bộ nhớ (cửa sổ trượt đơn giản).
 * MVP một instance. Khi chạy nhiều instance cần chuyển sang Redis/DB.
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private limit: number, private windowMs: number) {}
  check(key: string): void {
    const now = Date.now();
    const arr = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    if (arr.length >= this.limit) {
      this.hits.set(key, arr);
      throw new AppError('RATE_LIMITED');
    }
    arr.push(now);
    this.hits.set(key, arr);
    if (this.hits.size > 50_000) this.hits.clear();
  }
  reset(): void { this.hits.clear(); }
}
