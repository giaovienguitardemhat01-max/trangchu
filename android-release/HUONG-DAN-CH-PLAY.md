# Đưa LAM COFFEE lên CH Play (Google Play)

Tên gói app: **com.lamcoffee.member** · Phiên bản: **1.0.0 (mã 1)**
App là "vỏ" Android mở thẳng web **lamcoffee.vercel.app** (công nghệ TWA của Google): cập nhật web là app tự cập nhật, không cần tải lại lên CH Play.

## File trong thư mục này
| File | Dùng ở đâu |
|---|---|
| `lamcoffee-1.0.0.aab` | Tải lên ở bước "Tạo bản phát hành" |
| `icon-512-cho-CH-Play.png` | Biểu tượng ứng dụng (512×512) |
| `anh-bia-1024x500.png` | Hình ảnh nổi bật (1024×500) |
| `anh-man-hinh-1..5.png` | Ảnh chụp màn hình điện thoại (1080×2160) |

Khóa ký app nằm ở thư mục `android-keys/` (KHÔNG đưa cho ai, KHÔNG đăng lên mạng). Mất khóa thì vẫn cập nhật web bình thường, nhưng muốn cập nhật app trên CH Play phải xin Google đổi khóa.

## Các bước trên play.google.com/console
1. **Tạo ứng dụng** → Tên: `LAM COFFEE – Thẻ thành viên` · Ngôn ngữ mặc định: Tiếng Việt · Loại: Ứng dụng · Miễn phí.
2. **Thiết lập ứng dụng** (mục "Bảng điều khiển", làm lần lượt):
   - Chính sách quyền riêng tư: `https://lamcoffee.vercel.app/privacy.html`
   - Quyền truy cập ứng dụng: chọn *Cần thông tin đăng nhập* và cho Google một tài khoản khách thử (SĐT + mật khẩu) để họ duyệt.
   - Quảng cáo: *Không chứa quảng cáo*.
   - Mức phân loại nội dung: làm bảng câu hỏi (ứng dụng tiện ích, không bạo lực…).
   - Đối tượng mục tiêu: *18 tuổi trở lên* (có giao dịch tiền).
   - An toàn dữ liệu: có thu thập **Tên, Số điện thoại, Lịch sử mua hàng**; dữ liệu được **mã hóa khi truyền**; **không chia sẻ** với bên thứ ba; người dùng **có thể yêu cầu xóa** (liên hệ quầy).
   - Ứng dụng tài chính: chọn "Không phải ứng dụng tài chính" — đây là thẻ trả trước dùng nội bộ tại quán (nếu Google hỏi thêm, trả lời: ví trả trước khép kín, chỉ mua hàng tại LAM COFFEE, không rút tiền, không chuyển tiền giữa người dùng).
3. **Trang thông tin trên Cửa hàng chính** → dán nội dung ở cuối file này, tải biểu tượng, ảnh bìa, ảnh chụp màn hình.
4. **Kiểm thử → Kiểm thử nội bộ** (nên làm trước): Tạo bản phát hành → tải `lamcoffee-1.0.0.aab` → Lưu → Xem xét → Phát hành. Thêm email của bạn vào danh sách người thử, mở link thử trên điện thoại để cài.
   - Tài khoản cá nhân tạo sau 11/2023: Google yêu cầu **kiểm thử kín với ≥12 người trong 14 ngày** trước khi được phát hành chính thức.
5. **Sau khi tải .aab lần đầu**: vào **Thiết lập → Tính toàn vẹn của ứng dụng → Ký ứng dụng**, chép dòng **Vân tay chứng chỉ SHA-256** của *Khóa ký ứng dụng* và gửi cho Claude để thêm vào web (file `/.well-known/assetlinks.json`). Thiếu bước này app vẫn chạy nhưng có thanh địa chỉ trình duyệt ở trên cùng.
6. **Phát hành chính thức**: Phát hành → Chính thức → Tạo bản phát hành → dùng lại bản đã thử → Gửi xét duyệt (thường 1–7 ngày).

---
## Nội dung trang cửa hàng (dán vào Play Console)
**Tên ứng dụng (≤30 ký tự):** LAM COFFEE – Thẻ thành viên

**Mô tả ngắn (≤80 ký tự):** Thẻ thành viên trả trước LAM COFFEE: nạp tiền, quét QR, tích điểm, nhận voucher.

**Mô tả đầy đủ:**
Thẻ thành viên điện tử của LAM COFFEE – nạp trước, thanh toán nhanh, tích điểm lên hạng.

• Nạp tiền tại quầy, được tặng thêm theo chương trình ưu đãi của quán.
• Thanh toán bằng mã QR: đưa mã cho nhân viên quét, hoặc tự quét mã QR của quán và nhập số tiền.
• Tích điểm: mỗi 10.000 đ nạp = 1 điểm. Đủ điểm tự lên hạng Bạc, Vàng, Kim cương – hạng càng cao, tặng thêm càng nhiều khi nạp.
• Chuỗi check-in: thanh toán bằng thẻ mỗi ngày, đạt chuỗi 5 – 10 – 15 – 30 ngày nhận voucher giảm giá.
• Xem số dư và lịch sử giao dịch minh bạch, có mã giao dịch để đối chiếu.
• An toàn: mã QR đổi liên tục, chỉ dùng một lần; mất điện thoại báo quán khóa thẻ, số dư được giữ nguyên.

Ứng dụng dành cho khách hàng thành viên của LAM COFFEE. Số dư chỉ dùng mua hàng tại quán, không quy đổi tiền mặt.

**Danh mục:** Ăn uống (Food & Drink) · **Email liên hệ:** email của quán
