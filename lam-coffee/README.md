# LAM COFFEE — Web App/PWA thẻ thành viên trả trước

Web app chạy trên trình duyệt điện thoại (ưu tiên) và máy tính: khách xem số dư và đưa mã QR; quầy quét QR để trừ/nạp tiền; chủ quán theo dõi, hoàn tiền, đối soát và phân quyền. Không cần cài app native; có thể "Thêm vào màn hình chính" (PWA) nếu muốn.

> **Trạng thái:** MVP đã chạy và kiểm thử trên máy phát triển. **Chưa** sẵn sàng nhận tiền thật cho tới khi hoàn tất mục [Checklist production](#checklist-production) (SMS OTP thật, Google OAuth, domain HTTPS, chính sách được chủ quán duyệt, thử camera trên điện thoại thật).

- Giao diện: giữ nguyên `style.css` của prototype đã duyệt + `public/css/app.css` (phần mở rộng) + `public/css/brand.css` (token màu). Ảnh tham chiếu: `docs/reference/`.
- Tài liệu: [docs/architecture.md](docs/architecture.md) · [docs/implementation-plan.md](docs/implementation-plan.md) · [docs/decisions.md](docs/decisions.md) · [docs/test-report.md](docs/test-report.md)

## Công nghệ
Node.js 20+ · TypeScript · Fastify 5 · PostgreSQL 14+ (đã thử với 16) · Frontend JavaScript thuần (ES modules, không build step) · `qrcode` (tạo QR phía server) · `jsQR` + BarcodeDetector (quét QR) · Vitest + Playwright.

## Chạy trên máy (development)

```bash
cd lam-coffee
```

```bash
npm install
```

```bash
cp .env.example .env
```

Sửa `DATABASE_URL` trong `.env`, tạo database rỗng (ví dụ `createdb lam_coffee_dev`), rồi:

```bash
npm run migrate
```

```bash
npm run seed
```

```bash
npm run dev
```

Mở http://localhost:3000 → Trang chủ → **Đăng nhập**: nhập số điện thoại, mật khẩu ban đầu = số điện thoại, sau đó đổi mật khẩu.

Tài khoản demo (từ `npm run seed`, chỉ dev/test):

| Vai trò | Số điện thoại | Ghi chú |
|---|---|---|
| Chủ cửa hàng | 0901000001 | có cả quyền quầy |
| Quản lý quầy | 0901000002 | trừ / nạp / tra cứu |
| Khách Minh Anh | 0901230128 | số dư 350.000 đ |
| Khách Hoàng Nam | 0911230129 | số dư 125.000 đ |
| Khách Gia Hân | 0981230131 | thẻ đang khóa |

Thử nhanh luồng quầy trên 1 máy tính: mở 2 cửa sổ (một cửa sổ ẩn danh). Khách mở **Thẻ QR**; ở quầy bấm **Mở camera** và đưa màn hình QR vào camera, hoặc dùng nút **Dán mã QR (dev)** / nhập mã thẻ + mã xác nhận 6 số hiển thị dưới QR.

> Camera trên điện thoại chỉ hoạt động qua **HTTPS** (hoặc `localhost`). Để thử bằng điện thoại thật trong mạng LAN, cần đưa server ra sau HTTPS (ví dụ reverse proxy có chứng chỉ, hoặc tunnel HTTPS) — không dùng HTTP thường.

## Lệnh

| Lệnh | Mục đích |
|---|---|
| `npm run dev` | Chạy server dev (tự nạp lại khi sửa code) |
| `npm run migrate` | Áp dụng migration SQL trong `migrations/` |
| `npm run seed` | Dữ liệu demo (bị chặn khi `NODE_ENV=production`) |
| `npm run owner:bootstrap -- --phone 09xxxxxxxx --name "Tên"` | Gán chủ cửa hàng lần đầu (chạy trên máy chủ) |
| `npm test` | 51 kiểm thử tích hợp trên PostgreSQL thật (DB `lam_coffee_test`, sẽ bị xóa sạch) |
| `npm run test:e2e` | 12 kịch bản Playwright (DB `lam_coffee_e2e`, cổng 3100) |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript |
| `npm run build` · `npm start` | Build ra `dist/` và chạy production |

Kiểm thử dùng `TEST_DATABASE_URL` / `E2E_DATABASE_URL` (mặc định `postgres://lam:lam_dev_pw@localhost:5432/lam_coffee_test` và `..._e2e`). **Không trỏ các biến này vào database thật** — test xóa toàn bộ schema.

## Cấu hình xác thực

### Đăng nhập bằng số điện thoại + mật khẩu (mặc định)
- Mọi người dùng (khách, quầy, chủ quán) đăng nhập bằng **số điện thoại + mật khẩu**. Mật khẩu ban đầu = **chính số điện thoại** (ví dụ `0901234567`).
- Đăng nhập bằng mật khẩu ban đầu => server **chặn mọi thao tác** cho tới khi đổi mật khẩu (vì ai biết số điện thoại cũng đoán được mật khẩu này). Mật khẩu mới ≥ 6 ký tự, không trùng SĐT, không quá dễ đoán; lưu bằng scrypt.
- Đổi mật khẩu: **Tài khoản → Đổi mật khẩu**; các thiết bị khác bị đăng xuất.
- **Quên mật khẩu**: màn đăng nhập → *Quên mật khẩu?* → gửi yêu cầu (trả lời giống nhau dù SĐT có tài khoản hay không). Chủ quán thấy ở **Tổng quan** và **Cài đặt → Yêu cầu đặt lại mật khẩu**, xác minh khách rồi bấm **Đặt lại** => mật khẩu về số điện thoại, mọi phiên cũ bị đăng xuất. Chủ cũng có nút **Đặt lại mật khẩu** trong chi tiết thành viên.
- Chống dò mật khẩu: sai 5 lần/15 phút/SĐT hoặc 30 lần/15 phút/IP thì khóa tạm.
- Số điện thoại chưa có tài khoản + mật khẩu = SĐT => tạo tài khoản khách mới (thẻ 0 đ). Rủi ro cần biết: người khác có thể đăng ký trước bằng SĐT của bạn; khi đó dùng *Quên mật khẩu* để chủ quán xử lý.

### Phân quyền
- **Chủ cửa hàng**: toàn quyền (thành viên, khóa/mở thẻ, hoàn tiền, đối soát, xuất CSV, nhân viên, cài đặt, đặt lại mật khẩu, và mọi chức năng quầy).
- **Quầy / nhân viên** (mặc định): quét QR / tra cứu thẻ, **tạo thẻ khách mới**, **nạp tiền**, **thanh toán (trừ tiền)**. Chủ có thể bật/tắt từng quyền trong **Cài đặt**.
- **Khách**: thẻ của chính mình.

### Khuyến mãi tặng khi nạp (đang bật 20%)
- Chương trình hiện tại: **tặng 20% giá trị mỗi lần nạp** (nạp 100.000 → thẻ nhận 120.000). Chủ quán chỉnh trong **Cài đặt → Tặng khi nạp (%)** (0 = tắt) và **Áp dụng từ mức nạp** (để trống = mọi mức). Trang chủ, trang nạp của khách và màn quầy tự cập nhật theo %.
- Khi quầy xác nhận nạp, hệ thống ghi 2 giao dịch trong cùng một lần: **Nạp tiền** (tiền thật) và **Tặng khi nạp** (khuyến mãi, làm tròn xuống tới đồng). Bấm lặp/thử lại không tặng hai lần.
- Báo cáo đối soát: đầu kỳ + nạp + **tặng** − trừ + hoàn = cuối kỳ. Đối chiếu két tiền chỉ dùng cột Nạp tiền mặt / chuyển khoản (tiền tặng không có tiền mặt tương ứng).
- Giới hạn MVP: tiền tặng và tiền nạp gộp chung một số dư (không tách thứ tự tiêu). Nếu sau này cần hoàn tiền mặt hoặc hết hạn riêng tiền tặng, phải tách số dư khuyến mãi.

### Mã QR của quán — khách tự quét, tự thanh toán
- Chủ quán: **Cài đặt → Xem / in mã QR của quán** (in dán ở quầy/bàn). Mã cố định trỏ tới `PUBLIC_URL/pay`, không chứa thông tin khách hay số tiền.
- Khách quét bằng camera → (đăng nhập nếu chưa) → nhập số tiền hóa đơn → **Thanh toán** → tiền trừ ngay từ thẻ của chính khách. Màn **"Đã thanh toán"** có đồng hồ chạy từng giây để nhân viên phân biệt với ảnh chụp.
- Quầy: mục **"Khách vừa tự thanh toán"** ở màn Thanh toán, tự cập nhật mỗi 5 giây. Báo cáo gom riêng nhóm "Khách tự thanh toán (QR quán)". Khách nhập nhầm: chủ quán hoàn tiền như giao dịch thường.
- Chủ quán bật/tắt và đặt hạn mức mỗi lần trong **Cài đặt**. Không trừ hai lần khi bấm lặp/mất mạng (idempotency key).

### OTP SMS (tuỳ chọn, mặc định tắt)
Bật bằng `LOGIN_OTP=true` nếu muốn thêm đăng nhập bằng mã SMS.
- `OTP_PROVIDER=dev_console`: chỉ development/test; server **từ chối khởi động** nếu dùng ở production.
- `OTP_PROVIDER=twilio_verify`: đã viết adapter Twilio Verify (`src/server/auth/otpProviders.ts`), cần `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`. **Chưa nghiệm thu với tài khoản thật.** Chi phí tính theo lượt gửi — cần chủ quán xác minh bảng giá hiện hành cho số Việt Nam.
- Muốn dùng nhà cung cấp SMS trong nước (eSMS, SpeedSMS, VNPT…): viết thêm một lớp `OtpProvider` (2 hàm `send`/`check`) — không đổi phần còn lại.
- Giới hạn có sẵn: gửi lại sau 60 giây, tối đa 5 mã/số/giờ, 10 lần gửi/IP/giờ, 5 lần nhập sai/mã, mã hết hạn sau 5 phút, dùng một lần, không ghi mã vào log ở production.

### Google
1. Google Cloud Console → tạo OAuth Client loại *Web application*.
2. Authorized redirect URI: `https://<domain>/api/auth/google/callback`.
3. Đặt `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PUBLIC_URL=https://<domain>`.
Luồng: Authorization Code + PKCE (S256) + state + nonce, xác minh `id_token` bằng JWKS của Google, yêu cầu `email_verified`. `GOOGLE_MODE=dev_mock` chỉ để thử ở dev (bị chặn ở production). **Chưa thử với Google thật** vì cần credentials.

### Chủ cửa hàng & nhân viên
- Không có API/URL nào tạo chủ cửa hàng. Người vận hành chạy `npm run owner:bootstrap -- --phone 09xxxxxxxx` trên máy chủ; người đó đăng nhập OTP để kích hoạt.
- Nhân viên: chủ vào **Cài đặt → Mời nhân viên** bằng SĐT hoặc email Google, chọn quyền (trừ tiền / nạp tiền / tra cứu / xem mọi giao dịch). Thu hồi quyền sẽ đăng xuất mọi phiên của người đó.

## Bản demo tĩnh (Vercel) — dùng thử không cần máy chủ

`demo-dist/` là bản demo dùng **đúng giao diện thật**, nhưng máy chủ được giả lập trong trình duyệt (`demo/mock-api.js`), dữ liệu lưu trong trình duyệt của máy đang dùng. Chỉ để duyệt giao diện và quy trình — **không** nhận tiền thật, không có SMS/Google thật. Thanh "Vào nhanh" cho phép đổi vai trò Khách / Quầy / Chủ quán trên cùng một máy; nút "Quét mã khách (demo)" điền sẵn mã QR mới nhất thay cho camera (mã QR quét từ máy khác sẽ không có trong dữ liệu của máy này).

Build lại sau khi sửa giao diện:

```bash
npm run build:demo
```

Đưa lên Vercel (không cần build trên Vercel):
1. vercel.com → **Add New… → Project** → Import repository GitHub này.
2. **Root Directory**: `lam-coffee/demo-dist` · **Framework Preset**: Other · để trống Build Command / Output Directory.
3. Deploy. Nếu code chưa nằm trên nhánh mặc định của repo: Settings → Git → **Production Branch** đổi thành nhánh chứa `lam-coffee/`, rồi Redeploy.

Bản đầy đủ (máy chủ + PostgreSQL) cần thêm database online (Neon/Supabase…), SMS OTP thật và chỉnh để chạy dạng serverless hoặc chạy trên một máy chủ Node thường — xem mục Triển khai.

## Triển khai (gợi ý tiết kiệm chi phí)
Một tiến trình Node + một PostgreSQL có backup tự động là đủ cho một cửa hàng. Ví dụ: một VPS nhỏ (Node + Postgres + Caddy/Nginx cấp HTTPS tự động) hoặc PaaS có Postgres managed. Chọn theo ngân sách; **không giả định gói miễn phí đủ cho production** (cần backup, uptime, log).

```bash
npm ci && npm run build && npm run migrate
```

```bash
NODE_ENV=production npm start
```

Yêu cầu production: `PUBLIC_URL` bắt đầu bằng `https://`, reverse proxy chuyển tiếp `X-Forwarded-*` (server bật `trustProxy` ở production), cookie `Secure`, HSTS tự bật. Chạy **một instance** (bộ giới hạn tần suất đang lưu trong bộ nhớ; nhiều instance cần chuyển sang Redis/DB).

### Sao lưu & khôi phục

```bash
pg_dump --format=custom --file=lam-$(date +%F).dump "$DATABASE_URL"
```

```bash
pg_restore --clean --if-exists --dbname="$RESTORE_DATABASE_URL" lam-2026-12-16.dump
```

Đề xuất: backup hằng ngày, giữ ≥ 30 ngày, lưu ở nơi khác máy chủ, **diễn tập khôi phục** mỗi tháng vào DB tạm rồi mở **Báo cáo → Đối soát (Toàn bộ)**: mọi dòng chênh lệch phải bằng 0.

## Checklist production
- [ ] Chủ quán duyệt: logo/màu chính thức (sửa `public/css/brand.css`, `public/icons/`, `public/js/brand.js`), tên pháp nhân, hotline.
- [ ] Chủ quán chốt chính sách: mức nạp tối thiểu/tối đa, hạn mức trừ, hoàn tiền mặt, hết hạn, khuyến mãi, mất tài khoản; điều khoản & chính sách dữ liệu (bản hiện tại là **nháp kỹ thuật**); đối chiếu quy định kế toán/thuế/thẻ trả trước.
- [ ] Domain + HTTPS; `NODE_ENV=production`; secrets trong biến môi trường của máy chủ (không commit).
- [ ] Cấu hình SMS OTP thật và Google OAuth; thử đăng nhập thật.
- [ ] Thử camera quét QR trên iPhone (Safari) và Android (Chrome) thật qua HTTPS, ánh sáng quầy thực tế.
- [ ] Bootstrap chủ cửa hàng; mời nhân viên; **không** chạy `npm run seed` trên DB thật.
- [ ] Backup tự động + diễn tập restore; giám sát log và cảnh báo khi báo cáo đối soát ≠ 0.
- [ ] Quy trình nội bộ: mỗi nhân viên một tài khoản, đăng xuất khi hết ca, đối soát tiền mặt cuối ca theo **Báo cáo → Theo người thực hiện**.

## Giới hạn hiện tại
- Không thanh toán/nạp offline (cố ý). Không nạp online qua cổng thanh toán (giai đoạn 2).
- Một cửa hàng, một instance server. Không có menu/POS tích hợp, khuyến mãi, thông báo đẩy.
- Ma trận quyền: nhân viên chỉ thấy giao dịch do mình thực hiện (trừ khi được cấp "Xem mọi giao dịch"); hoàn tiền chỉ chủ quán.
