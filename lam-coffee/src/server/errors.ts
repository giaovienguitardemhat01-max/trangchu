export type ErrorCode =
  | 'INSUFFICIENT_BALANCE' | 'CARD_LOCKED' | 'QR_EXPIRED' | 'QR_INVALID' | 'CHECKOUT_CONSUMED' | 'MENU_CHANGED'
  | 'CHECKOUT_EXPIRED' | 'AMOUNT_INVALID' | 'FORBIDDEN' | 'CONFLICT_BALANCE' | 'IDEMPOTENCY_CONFLICT'
  | 'AUTH_EXPIRED' | 'AUTH_REQUIRED' | 'NETWORK_UNKNOWN' | 'NOT_FOUND' | 'VALIDATION' | 'RATE_LIMITED'
  | 'OTP_INVALID' | 'OTP_EXPIRED' | 'OTP_TOO_MANY' | 'IDENTITY_CONFLICT' | 'CSRF' | 'ALREADY_REFUNDED'
  | 'NOT_REFUNDABLE' | 'VERIFICATION_REQUIRED' | 'LIMIT_EXCEEDED' | 'REQUEST_NOT_PENDING' | 'VOUCHER_INVALID'
  | 'NOT_CONFIGURED' | 'INTERNAL' | 'AUTH_INVALID' | 'PASSWORD_CHANGE_REQUIRED';

const MESSAGES: Record<ErrorCode, [number, string]> = {
  INSUFFICIENT_BALANCE: [409, 'Số dư không đủ để thanh toán.'],
  CARD_LOCKED: [409, 'Thẻ đang bị khóa. Không thể giao dịch.'],
  QR_EXPIRED: [410, 'Mã QR đã hết hạn. Nhờ khách mở mã mới.'],
  QR_INVALID: [400, 'Mã QR không thuộc hệ thống LAM hoặc đã được sử dụng.'],
  VOUCHER_INVALID: [409, 'Voucher không dùng được (đã dùng, hết hạn hoặc đơn chưa đủ mức tối thiểu).'],
  MENU_CHANGED: [409, 'Menu vừa thay đổi. Tải lại menu rồi chọn lại.'],
  CHECKOUT_CONSUMED: [409, 'Phiên quét này đã được dùng. Vui lòng quét lại mã của khách.'],
  CHECKOUT_EXPIRED: [410, 'Phiên quét đã hết hạn. Vui lòng quét lại mã của khách.'],
  AMOUNT_INVALID: [400, 'Số tiền không hợp lệ. Nhập số nguyên dương (VNĐ).'],
  FORBIDDEN: [403, 'Bạn không có quyền thực hiện thao tác này.'],
  CONFLICT_BALANCE: [409, 'Số dư đã thay đổi. Vui lòng kiểm tra lại.'],
  IDEMPOTENCY_CONFLICT: [409, 'Mã yêu cầu đã dùng cho một giao dịch khác.'],
  AUTH_EXPIRED: [401, 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'],
  AUTH_REQUIRED: [401, 'Vui lòng đăng nhập.'],
  NETWORK_UNKNOWN: [503, 'Chưa xác định được trạng thái. Kiểm tra lại giao dịch.'],
  NOT_FOUND: [404, 'Không tìm thấy dữ liệu.'],
  VALIDATION: [400, 'Dữ liệu không hợp lệ.'],
  RATE_LIMITED: [429, 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.'],
  OTP_INVALID: [400, 'Mã OTP không đúng.'],
  OTP_EXPIRED: [410, 'Mã OTP đã hết hạn. Vui lòng gửi lại mã.'],
  OTP_TOO_MANY: [429, 'Nhập sai quá số lần cho phép. Vui lòng gửi lại mã mới.'],
  IDENTITY_CONFLICT: [409, 'Phương thức đăng nhập này đã gắn với tài khoản khác. Vui lòng liên hệ quầy.'],
  CSRF: [403, 'Yêu cầu không hợp lệ. Tải lại trang và thử lại.'],
  ALREADY_REFUNDED: [409, 'Giao dịch này đã được hoàn tiền.'],
  NOT_REFUNDABLE: [400, 'Chỉ hoàn được giao dịch trừ tiền đã thành công.'],
  VERIFICATION_REQUIRED: [403, 'Cần mã xác nhận 6 số trên màn hình QR của khách để trừ tiền.'],
  LIMIT_EXCEEDED: [400, 'Số tiền vượt hạn mức đã cấu hình.'],
  REQUEST_NOT_PENDING: [409, 'Yêu cầu nạp không còn ở trạng thái chờ.'],
  NOT_CONFIGURED: [501, 'Tính năng chưa được cấu hình nhà cung cấp.'],
  INTERNAL: [500, 'Có lỗi hệ thống. Vui lòng thử lại.'],
  AUTH_INVALID: [401, 'Số điện thoại hoặc mật khẩu không đúng.'],
  PASSWORD_CHANGE_REQUIRED: [403, 'Vui lòng đổi mật khẩu trước khi tiếp tục.'],
};

export class AppError extends Error {
  status: number;
  constructor(public code: ErrorCode, message?: string, public details?: Record<string, unknown>) {
    super(message ?? MESSAGES[code][1]);
    this.status = MESSAGES[code][0];
  }
}

export const fail = (code: ErrorCode, message?: string, details?: Record<string, unknown>): never => {
  throw new AppError(code, message, details);
};
