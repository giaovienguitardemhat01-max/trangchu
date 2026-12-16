# Kiến trúc LAM COFFEE (MVP)

```
Trình duyệt điện thoại / máy tính (SPA JS thuần, PWA tuỳ chọn)
   │  HTTPS, cookie phiên HttpOnly + header X-CSRF-Token, JSON
   ▼
Fastify (Node.js, TypeScript) ── helmet (CSP/HSTS), rate limit, kiểm tra vai trò ở mọi route
   │  pg Pool, transaction + SELECT … FOR UPDATE
   ▼
PostgreSQL ── ràng buộc số dư ≥ 0, amount > 0, trigger chặn UPDATE/DELETE sổ cái & audit
```

## Thư mục
| Đường dẫn | Nội dung |
|---|---|
| `migrations/001_init.sql` | Toàn bộ schema |
| `src/server/app.ts` | Khởi tạo server, CSP, CSRF, nạp phiên, xử lý lỗi, phục vụ file tĩnh |
| `src/server/auth/` | OTP (provider dev/Twilio), Google OIDC + PKCE, phiên |
| `src/server/services/ledger.ts` | **Lõi tiền**: ghi giao dịch atomic + idempotency |
| `src/server/services/pos.ts` | Quét QR, tra cứu, xem trước, ghi giao dịch quầy |
| `src/server/services/admin.ts` | Dashboard, thành viên, hoàn tiền, đối soát, CSV, nhân viên, cài đặt, nhật ký |
| `src/server/services/customer.ts`, `qr.ts` | Ví khách, lịch sử, yêu cầu nạp, QR động |
| `public/` | Giao diện: `index.html`, `css/`, `js/` (core, views/*, camera), `sw.js`, `manifest.webmanifest` |
| `scripts/` | migrate, seed (dev), bootstrap chủ, server e2e |
| `test/`, `e2e/` | Vitest (tích hợp, DB thật) và Playwright |

## Dữ liệu
- `users`, `auth_identities (provider, subject UNIQUE)`, `store_memberships (role owner|staff, permissions[])`, `staff_invitations`, `sessions (token_hash, csrf_token, active_role)`, `otp_challenges`, `oauth_states`.
- `wallets (balance BIGINT CHECK ≥ 0, UNIQUE user+store)`, `cards (public_code ngẫu nhiên 10 ký tự, active|locked|replaced; tối đa 1 thẻ hiện hành/ví)`.
- `qr_sessions (token_hash, short_code_hash, expires_at 60s, consumed_at)`, `checkout_sessions (staff, card, debit_allowed, 5 phút, dùng 1 lần)`.
- `topup_requests (pending|confirmed|cancelled|expired)` — tách biệt với sổ đã ghi.
- `transactions` (append-only): kind TOPUP|DEBIT|REFUND, amount > 0, balance_before/after có CHECK khớp phép tính, `UNIQUE(actor_user_id, idempotency_key)`, `UNIQUE original_tx_id cho REFUND`, `UNIQUE checkout_id`, `UNIQUE topup_request_id`.
- `ledger_entries` (append-only, signed_delta) — Σ delta của ví = balance (báo cáo kiểm tra liên tục).
- `audit_events` (append-only, metadata đã lọc khóa nhạy cảm).
- Thời gian lưu UTC; báo cáo theo ngày Asia/Ho_Chi_Minh.

## Luồng thanh toán 45.000 đ
1. Khách mở **Thẻ QR** → `POST /api/me/card/qr` → token ngẫu nhiên 24 byte (`LAM1.<token>`), server lưu **hash**, hạn 60s, kèm mã xác nhận 6 số. Mã cũ chưa dùng bị vô hiệu ngay. Không có số dư/PII trong QR.
2. Quầy quét → `POST /api/pos/scan` → khóa hàng qr_session, kiểm tra hạn/đã dùng, đánh dấu dùng, tạo `checkout_session` gắn với nhân viên. **Chưa trừ tiền.**
3. Nhập số tiền → `POST /api/pos/transactions/preview` (kiểm tra đầy đủ, không ghi).
4. Màn xác nhận tạo **Idempotency-Key một lần**; `POST /api/pos/transactions`:
   - Nếu key đã có: cùng payload → trả biên nhận cũ; khác payload → `IDEMPOTENCY_CONFLICT`.
   - Một DB transaction: khóa checkout (FOR UPDATE) → khóa thẻ (FOR SHARE, chặn đua với thao tác khóa thẻ) → kiểm tra quyền/hạn mức → khóa ví (FOR UPDATE) → kiểm tra số dư → ghi transaction + ledger + cập nhật balance có điều kiện + audit → tiêu thụ checkout.
5. Mất phản hồi: client giữ nguyên key, gọi `GET /api/transactions/by-request/:key`, rồi mới gửi lại **cùng key**.

## Nhập mã thủ công (camera lỗi)
Mã thẻ một mình chỉ cho **xem + nạp tiền**. Trừ tiền cần thêm **mã xác nhận 6 số** đang hiển thị trên màn hình QR của khách (hết hạn cùng QR, dùng 1 lần, khóa sau 5 lần sai/10 phút/thẻ). Vì vậy mã thẻ không phải là lối tắt bỏ qua sự có mặt của khách.

## Phân quyền
Server xác định vai trò từ `store_memberships`; client chỉ được đổi giữa các vai trò đã cấp (`POST /api/auth/role`). Mọi route admin kiểm tra `role=owner`; route quầy kiểm tra quyền cụ thể (`pos.debit`, `pos.topup`, `pos.lookup`, `pos.history_all`). Route khách luôn lọc theo `user_id` của phiên — không nhận wallet_id từ client.

## Bảo mật
Cookie `lam_sid` HttpOnly, SameSite=Lax, Secure (production); token phiên lưu hash. CSRF: request ghi phải là `application/json` + `X-CSRF-Token` khớp phiên; production kiểm tra `Origin`. CSP `script-src 'self'` (không handler inline). API trả `Cache-Control: no-store`. Service worker không cache `/api`. Lỗi trả mã nghiệp vụ ổn định + thông điệp tiếng Việt, không lộ stack.
