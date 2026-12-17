import QRCode from 'qrcode';
import { randomInt } from 'node:crypto';
import { AppError } from '../errors.js';
import type { StoreSettings } from './store.js';

/** Ngân hàng phổ biến (mã BIN theo NAPAS) để tạo mã VietQR. */
export const BANKS: { bin: string; code: string; name: string }[] = [
  { bin: '970436', code: 'VCB', name: 'Vietcombank' }, { bin: '970415', code: 'ICB', name: 'VietinBank' },
  { bin: '970418', code: 'BIDV', name: 'BIDV' }, { bin: '970405', code: 'VBA', name: 'Agribank' },
  { bin: '970407', code: 'TCB', name: 'Techcombank' }, { bin: '970422', code: 'MB', name: 'MB Bank' },
  { bin: '970416', code: 'ACB', name: 'ACB' }, { bin: '970432', code: 'VPB', name: 'VPBank' },
  { bin: '970423', code: 'TPB', name: 'TPBank' }, { bin: '970403', code: 'STB', name: 'Sacombank' },
  { bin: '970441', code: 'VIB', name: 'VIB' }, { bin: '970443', code: 'SHB', name: 'SHB' },
  { bin: '970437', code: 'HDB', name: 'HDBank' }, { bin: '970448', code: 'OCB', name: 'OCB' },
  { bin: '970426', code: 'MSB', name: 'MSB' }, { bin: '970440', code: 'SEAB', name: 'SeABank' },
  { bin: '970431', code: 'EIB', name: 'Eximbank' }, { bin: '970449', code: 'LPB', name: 'LPBank' },
];

export interface BankInfo { bank_bin: string; bank_account: string; bank_holder: string }

export function bankOf(s: StoreSettings): (BankInfo & { bank_name: string }) | null {
  if (!s.bank_bin || !s.bank_account) return null;
  const b = BANKS.find((x) => x.bin === s.bank_bin);
  return { bank_bin: s.bank_bin, bank_account: s.bank_account, bank_holder: s.bank_holder || '', bank_name: b?.name || s.bank_bin };
}

export function validateBank(body: Record<string, unknown>): Partial<StoreSettings> {
  const bin = typeof body.bank_bin === 'string' ? body.bank_bin.trim() : '';
  const acct = typeof body.bank_account === 'string' ? body.bank_account.replace(/\s/g, '') : '';
  const holder = typeof body.bank_holder === 'string' ? body.bank_holder.trim().toUpperCase().replace(/\s+/g, ' ') : '';
  if (!bin && !acct) return { bank_bin: null, bank_account: null, bank_holder: null };
  if (!BANKS.some((b) => b.bin === bin)) throw new AppError('VALIDATION', 'Chọn ngân hàng nhận tiền.');
  if (!/^[0-9A-Za-z]{4,19}$/.test(acct)) throw new AppError('VALIDATION', 'Số tài khoản không hợp lệ (4–19 chữ số).');
  if (!holder || holder.length > 50) throw new AppError('VALIDATION', 'Nhập tên chủ tài khoản (không dấu, tối đa 50 ký tự).');
  return { bank_bin: bin, bank_account: acct, bank_holder: holder };
}

/** Mã tham chiếu ngắn cho nội dung chuyển khoản (dễ đọc, không có ký tự dễ nhầm). */
export function newRef(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'NAP' + Array.from({ length: 6 }, () => A[randomInt(A.length)]).join('');
}
export const transferMemo = (ref: string) => `LAM ${ref}`;

const tlv = (id: string, v: string) => id + String(v.length).padStart(2, '0') + v;
function crc16(s: string): string {
  let crc = 0xffff;
  for (const ch of Buffer.from(s, 'utf8')) {
    crc ^= ch << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Chuỗi VietQR (chuẩn EMVCo / NAPAS 247): app ngân hàng quét là điền sẵn tài khoản, số tiền, nội dung. */
export function vietQrPayload(bin: string, account: string, amount: number | null, memo: string | null): string {
  const merchant = tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', account)) + tlv('02', 'QRIBFTTA');
  // Không có số tiền = mã tĩnh: khách tự nhập số tiền trong app ngân hàng.
  const body = tlv('00', '01') + tlv('01', amount ? '12' : '11') + tlv('38', merchant) + tlv('53', '704') + (amount ? tlv('54', String(amount)) : '') + tlv('58', 'VN') + (memo ? tlv('62', tlv('08', memo)) : '') + '6304';
  return body + crc16(body);
}

export async function transferQr(s: StoreSettings, amount: number, ref: string) {
  const b = bankOf(s);
  if (!b) return null;
  const memo = transferMemo(ref);
  const payload = vietQrPayload(b.bank_bin, b.bank_account, amount, memo);
  const svg = await QRCode.toString(payload, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#302018', light: '#ffffff' } });
  return { ...b, amount, memo, ref, payload, svg };
}

/** Mã QR chuyển khoản tĩnh của quán: khách tự nhập số tiền; nội dung gợi ý là mã thẻ để quầy dễ đối chiếu. Không tự cộng tiền. */
export async function staticBankQr(s: StoreSettings, memo: string | null) {
  const b = bankOf(s);
  if (!b) return null;
  const payload = vietQrPayload(b.bank_bin, b.bank_account, null, memo);
  const svg = await QRCode.toString(payload, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#302018', light: '#ffffff' } });
  return { ...b, memo, payload, svg };
}
