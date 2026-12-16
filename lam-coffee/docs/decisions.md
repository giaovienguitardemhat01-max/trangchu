# Quyết định kỹ thuật

| # | Quyết định | Lý do / đánh đổi |
|---|---|---|
| D1 | Repo có sẵn một landing page không liên quan ở gốc → đặt ứng dụng trong `lam-coffee/` | Không ghi đè nội dung hiện có. |
| D2 | **Node.js + Fastify + PostgreSQL**, frontend **JS thuần không build** thay vì Next.js | Prototype đã là JS thuần + CSS; giữ nguyên `style.css` giúp khớp giao diện tuyệt đối. Một tiến trình Node + một Postgres là cấu hình rẻ nhất để vận hành 1 cửa hàng. Đánh đổi: không SSR, tự viết router nhỏ. |
| D3 | Tự triển khai OTP/Google thay vì dịch vụ auth trả phí (Auth0, Firebase…) | Giảm phụ thuộc và chi phí theo MAU. OTP qua interface `OtpProvider` (Twilio Verify có sẵn; có thể thay bằng nhà mạng VN). Đánh đổi: phải tự bảo trì giới hạn tần suất. |
| D4 | Số tiền `BIGINT` VND, số nguyên; parse chặt (chỉ chữ số) | Không float; chặn "45.000", "1e5", số lẻ. Giới hạn kỹ thuật 100 triệu/giao dịch để chặn nhập nhầm (không phải chính sách). |
| D5 | Khóa bi quan (`FOR UPDATE`) trong READ COMMITTED + UPDATE có điều kiện `balance = before` | Đơn giản, đúng khi đua; đã kiểm thử 2 lệnh 250k đồng thời và 30 lệnh ngẫu nhiên. |
| D6 | Idempotency key theo **người thực hiện**, lưu hash payload | Đáp ứng T08/T09/T16; key của nhân viên A không lộ giao dịch cho người khác. |
| D7 | QR = token ngẫu nhiên 60s, dùng 1 lần, mã mới vô hiệu mã cũ; QR tạo phía server (SVG) | Không PII trong QR; chống replay/chụp màn hình. |
| D8 | Nhập tay cần **mã xác nhận 6 số** của khách để trừ tiền | Spec yêu cầu "kiểm soát bổ sung" cho nhập tay; cách này không bắt khách đặt PIN (giảm ma sát onboarding). Khách không có điện thoại → chỉ nạp được; trừ tiền cần quy trình chủ quán (phase 2: PIN/duyệt quản lý). |
| D9 | Một checkout = một giao dịch | Đơn giản, chống trừ lặp; muốn nạp rồi trừ phải quét lại (vài giây). |
| D10 | Hoàn tiền: chỉ chủ, hoàn toàn phần về thẻ, kể cả thẻ đang khóa | Theo spec O05; tiền mặt chưa có chính sách → không hỗ trợ. |
| D11 | Hạn mức nạp/trừ mặc định **null (không áp)** | Spec cấm hardcode mức chưa duyệt. Chủ tự cấu hình trong Cài đặt. |
| D12 | Rate limit trong bộ nhớ + đếm OTP trong DB | Đủ cho 1 instance; ghi rõ cần Redis nếu scale ngang. |
| D13 | Service worker chỉ cache vỏ tĩnh, không cache API | Spec: không cache dữ liệu tiền/PII, không thanh toán offline. |
| D14 | Đăng nhập lại để liên kết phương thức mới nếu phiên > 15 phút | "Xác thực phương thức đang đăng nhập và phương thức mới" mà không cần màn re-auth riêng. |
| D15 | Không thêm mục "Ưu đãi" dù ảnh tham chiếu có | Chính sách khuyến mãi chưa được duyệt; giữ 5 mục điều hướng của prototype. |
| D16 | Nhãn KPI "Tiền khách nạp" / "Tiền sử dụng ròng" thay vì "Doanh thu" | Spec: không gọi tiền nạp là doanh thu đã thực hiện. |
