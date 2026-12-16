# Kế hoạch triển khai & màn hình

## Màn hình đã có (MVP)
| ID | Đường dẫn | Trạng thái |
|---|---|---|
| A01/A02 | `/login` — SĐT + OTP (đếm ngược gửi lại theo server), Google | ✅ (OTP thật & Google thật cần credentials) |
| A03 | Tài khoản → liên kết SĐT/Google, chặn trùng | ✅ |
| Onboarding | `/onboarding` — tên hiển thị + đồng ý điều khoản | ✅ |
| C01 | `/app` — số dư, mã thẻ, CTA QR/nạp/lịch sử, 5 GD gần nhất, thông báo khóa/pending, tự làm mới 20s | ✅ |
| C02 | `/app/card` — QR 60s, đếm ngược, tự làm mới, mã xác nhận 6 số, hiển thị "đã quét" + kết quả từ server | ✅ |
| C03 | `/app/topup` — mẫu 100k/200k/500k/1tr, số khác, tạo/hủy yêu cầu pending | ✅ |
| C04 | `/app/history` — lọc, phân trang, chi tiết | ✅ |
| C05 | `/app/profile` | ✅ |
| P01–P05 | `/pos` — camera (BarcodeDetector/jsQR), nhập tay, xác nhận khách, trừ/nạp, preset, khớp yêu cầu nạp, màn xác nhận, biên nhận, trạng thái chưa rõ | ✅ |
| P06 | `/pos/lookup`, `/pos/history`, `/pos/profile` | ✅ |
| O01 | `/admin` — 4 KPI, lọc kỳ, biểu đồ thật, GD mới | ✅ |
| O02/O03 | `/admin/members` — tìm, tạo thẻ, chi tiết, khóa/mở có lý do, thay mã thẻ | ✅ |
| O04/O05 | `/admin/transactions` — lọc, chi tiết, hoàn tiền có lý do, CSV | ✅ |
| O06 | `/admin/reports` — đối soát, tiền mặt/CK, theo nhân viên, pending, CSV | ✅ |
| O07/O08 | `/admin/settings` — mời/cấp/thu hồi quyền, hạn mức, hotline, chính sách "chờ chốt", nhật ký | ✅ |

## Acceptance tests (DAC_TA §13)
Xem `docs/test-report.md` để biết test nào tự động hóa ở đâu.

## Giai đoạn 2 (chưa làm — cần chính sách/nhà cung cấp)
- Nạp online qua cổng thanh toán + webhook ký số (T23).
- PIN khách hoặc phê duyệt quản lý cho giao dịch vượt ngưỡng / khách không có điện thoại.
- Ưu đãi, hạn dùng số dư (cần tách paid/promotional balance), hoàn tiền mặt.
- Nhiều chi nhánh (schema đã có `store_id`), tích hợp POS/menu, thông báo đẩy/realtime.
- Rate limit dùng Redis khi chạy nhiều instance; MFA cho chủ quán.
