# Báo cáo kiểm thử — 16/12/2026

Môi trường: Linux container, Node 22, PostgreSQL 16, Chromium headless (Playwright 1.63). **Chưa thử trên iPhone/Android thật.**

| Lệnh | Kết quả |
|---|---|
| `npm run lint` | 0 lỗi |
| `npm run typecheck` | 0 lỗi |
| `npm run build` | OK |
| `npm test` (Vitest, DB thật) | **43/43 đạt** (gồm test đăng nhập mật khẩu, quên/đặt lại mật khẩu, quầy tạo thẻ, khuyến mãi tặng % khi nạp) |
| `npm run test:e2e` (Playwright) | **12/12 đạt** |
| Production guard (`NODE_ENV=production`) | Từ chối khởi động với `OTP_PROVIDER=dev_console`; `/api/dev/otp` trả 404; HSTS + CSP bật; POST khác Origin bị chặn |
| Quét camera thật qua `getUserMedia` (camera giả lập Chromium phát video chứa QR) | Đọc được mã, mở đúng thẻ, giải phóng stream sau khi quét. Chromium Linux không có BarcodeDetector nên đã kiểm tra nhánh **jsQR**; nhánh BarcodeDetector (Chrome Android) cần thử máy thật |

## Rà soát toàn bộ tính năng (bản web demo)
`e2e/demo-walkthrough.cjs`: 64 bước qua cả 3 vai trò (trang chủ, đăng nhập/quên mật khẩu, QR, nạp/trừ, khuyến mãi, tạo thẻ, khóa/thay thẻ, hoàn tiền, đối soát, cài đặt, phân quyền, thu hồi quyền, hạn mức). Kết quả: **64/64 đạt**, không lỗi JavaScript. Lỗi tìm thấy và đã sửa trong lần rà soát: dữ liệu tải nền về muộn ghi đè ô cài đặt đang sửa (lưu nhầm % tặng cũ); chế độ Nạp tiền bị nhảy về Trừ tiền sau khi quét; chủ quán khó tìm chức năng nạp tiền.

## Đối chiếu acceptance tests (DAC_TA §13)
| ID | Kiểm thử | Ở đâu | Kết quả |
|---|---|---|---|
| T01 | Khách mới OTP → 1 tài khoản + 1 thẻ 0đ; đăng nhập lại không tạo thẻ; OTP dùng 1 lần; sai mã; khóa sau 5 lần sai; chờ gửi lại | `test/acceptance.test.ts` T01, T01b | ✅ |
| T02 | Tự chọn owner/staff qua API → 403; khách/nhân viên gọi API chủ → 403; khách gõ `/admin` bị đưa về `/app` | Vitest T02 + e2e | ✅ |
| T03 | QR quét → đúng thẻ, chưa đổi số dư, payload không chứa mã thẻ/số dư | Vitest T03 | ✅ |
| T04 | QR đã dùng / sai / hết hạn / bị thay bằng mã mới → lỗi, không đổi tiền | Vitest T04 | ✅ |
| T05 | 350k − 45k = 305k, 1 dòng ledger, audit, lịch sử khách; preview không trừ | Vitest T05 + e2e (UI 2 vai trò) | ✅ |
| T06 | 400k / 0 / âm / 45000.5 / "45.000" / "1e5" / null / 1e15 → từ chối, số dư giữ nguyên | Vitest T06 | ✅ |
| T07 | 2 lệnh 250k đồng thời từ 350k → đúng 1 thành công, còn 100k | Vitest T07 | ✅ |
| T08 | Double tap đồng thời + retry cùng key → cùng biên nhận, trừ 1 lần | Vitest T08 | ✅ |
| T09 | Cùng key khác payload → `IDEMPOTENCY_CONFLICT`; thiếu key → lỗi | Vitest T09 | ✅ |
| T10 | Yêu cầu nạp 200k → số dư không đổi | Vitest T10 + e2e | ✅ |
| T11 | Quầy xác nhận 200k → +200k một lần, ghi phương thức/người thực hiện/tham chiếu; xác nhận lần 2 bị chặn; sai số tiền bị chặn | Vitest T11 + e2e | ✅ |
| T12 | Thẻ khóa không nạp/trừ/tạo QR/tạo yêu cầu; staff thiếu quyền / bị thu hồi → không giao dịch, số dư giữ nguyên | Vitest T12 + e2e | ✅ |
| T13 | Hoàn 45k có lý do → GD bù, gốc giữ nguyên; hoàn lần 2 bị chặn; 2 lệnh hoàn đồng thời → 1 thành công; không hoàn GD nạp; staff không hoàn được | Vitest T13 + e2e | ✅ |
| T14 | Khách không thấy ví/GD/QR của người khác | Vitest T14 | ✅ |
| T15 | Camera lỗi → báo lỗi, focus ô nhập mã; nhập mã không có mã xác nhận chỉ nạp; có mã 6 số mới trừ; mã 6 số dùng 1 lần; brute force bị chặn (429) | Vitest T15 + e2e T15/T15b | ✅ (máy thật: chưa) |
| T16 | Mất phản hồi khi ghi → UI "chưa xác định", kiểm tra theo key, chỉ trừ 1 lần | Vitest T16 + e2e (cắt kết nối sau khi server xử lý) | ✅ |
| T17 | Đầu kỳ + nạp − trừ + hoàn = cuối kỳ = tổng ví (gồm thẻ khóa); chênh lệch 0 | Vitest T17 + e2e | ✅ |
| T18 | 360/390/430/768/1280px × 14 màn hình: không tràn ngang, nút ≥ 34px | e2e T18 (ảnh tại `e2e/screenshots/`) | ✅ |
| T19 | Mất mạng → banner offline, nút xác nhận bị khóa, API không cache | e2e T19 + Vitest | ✅ |
| T20 | Liên kết SĐT đã thuộc tài khoản khác → `IDENTITY_CONFLICT`, không chiếm tài khoản | Vitest T20 | ✅ |
| T21 | Đăng xuất / thu hồi quyền → phiên cũ 401 | Vitest T12, T21 + e2e | ✅ |
| T22 | Khóa thẻ giữa preview và commit → `CARD_LOCKED`, không trừ | Vitest T22 | ✅ |
| T23 | Webhook nạp online | — | Giai đoạn 2, chưa triển khai |

Kiểm thử bổ sung: sổ cái append-only (DB chặn UPDATE/DELETE), CHECK số dư âm, CSV có audit + chống CSV injection, chủ tạo thẻ theo SĐT và khách nhận đúng thẻ khi đăng nhập OTP, thay mã thẻ giữ số dư/lịch sử, lời mời nhân viên tự kích hoạt khi đăng nhập, nhân viên chỉ thấy GD của mình, hạn mức trừ do chủ cấu hình được áp ở server, stress 30 lệnh ngẫu nhiên đồng thời (sổ cái = ví, không âm), guard cấu hình production.

## Chưa nghiệm thu (cần thiết bị / tài khoản / chính sách)
- Camera trên iPhone Safari và Android Chrome thật qua HTTPS.
- Gửi SMS OTP thật (Twilio hoặc nhà cung cấp VN) và Google OAuth thật.
- Hiệu năng/tải ngoài 30 lệnh đồng thời; backup/restore trên hạ tầng thật.
