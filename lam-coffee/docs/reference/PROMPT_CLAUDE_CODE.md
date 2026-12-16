# MASTER PROMPT — Claude Code triển khai LAM COFFEE

Bạn là senior full-stack engineer, product designer, security engineer và QA lead. Hãy xây dựng Web App/PWA thẻ thành viên trả trước LAM COFFEE theo `DAC_TA_UI_UX_VA_NGHIEP_VU.md`, dùng `index.html`, `style.css`, `app.js` và asset demo làm tham chiếu UI. Prototype chỉ là bản duyệt giao diện, tuyệt đối không sao chép demo OTP, quyền chọn vai trò, QR tĩnh, balance client-side sang production.

## Kết quả mong muốn
Một repo có thể chạy local, kèm migration, seed demo, test, tài liệu deploy, cấu hình env mẫu không chứa secret; giao diện tiếng Việt mobile-first, desktop dashboard. Duy trì hệ màu nâu cà phê/kem/be theo hình tham chiếu đã chọn, gom brand tokens/logo vào config để thay sau. Không yêu cầu cài app native.

## Cách làm
1. Inspect repo trước khi thay đổi. Nếu có stack hiện tại thì ưu tiên giữ; nếu repo trống, đề xuất stack tiết kiệm vận hành, ví dụ Next.js/TypeScript + PostgreSQL + auth provider hỗ trợ Google OAuth và phone OTP + thư viện QR cross-browser. So sánh ngắn trade-off chi phí, provider SMS, DB/hosting; không tự mua dịch vụ hoặc điền credential. Dùng phiên bản dependency tương thích, lockfile, migration và env.example. Có thể chạy auth giả lập **chỉ** ở môi trường test/dev với guard production.
2. Tạo docs/architecture.md, docs/implementation-plan.md, docs/decisions.md; liệt kê màn hình và acceptance test. Ghi rõ những policy chưa chốt; không hardcode mức nạp, ưu đãi, hạn dùng hoặc hoàn tiền mặt chưa được phê duyệt. Chia theo MVP và phase 2. Nếu thông tin thiếu, dùng cấu hình tạm có chú thích và không bật production tính năng chưa chốt.
3. Implement schema ledger/wallet/auth/card/checkout/tx/audit trước. Viết migration và test atomic debit, concurrent debit, idempotency, refund duplicate, role/tenant isolation. Số tiền integer VND. Ledger append-only, balance không client-authoritative. Mọi thay đổi tiền và audit atomic. Không thực hiện thao tác tiền thật ở môi trường dev.
4. Implement auth, onboarding, identity linking, role permissions server-side. Google OAuth và OTP thật sau cấu hình nhà cung cấp, rate limit/session/CSRF phù hợp. Owner được bootstrap bằng quy trình an toàn riêng; staff chỉ được mời và gán quyền. Không tạo owner bằng tham số URL/client.
5. Implement khách hàng: trang chủ số dư, QR token ngắn hạn, countdown/refresh, nạp tại quầy (pending), lịch sử, profile. QR không PII và không tin amount client. Không tự cộng tiền từ yêu cầu.
6. Implement quầy: camera QR với permission prompt, environment-facing và cleanup; fallback manual có xác minh bổ sung; preview debit/topup, confirm, success/receipt, network unknown retry cùng key. Validate QR + role + amount + balance lại ở server. Chặn replay, duplicate, race, thẻ khóa. Nhập mã không được là lối tắt bỏ qua kiểm soát khách.
7. Implement chủ: KPI tách dòng tiền nạp và sử dụng, thành viên, khóa/mở, nhân viên, transaction detail, hoàn về thẻ có lý do, báo cáo đối soát/export, audit. Dashboard lấy dữ liệu thật từ backend; không dùng chart minh họa trong production.
8. Hoàn thiện responsive 360/390/430/768/1280px, accessibility, empty/loading/error/success, offline error (không offline payment), PWA manifest, service worker không cache API tiền/PII. Test camera iOS/Android thật khi có thiết bị; không tuyên bố đã test thiết bị khi chưa có.
9. Chạy lint, typecheck, unit/integration/e2e và build; dùng Playwright nếu phù hợp. Seed riêng một khách balance 350.000, staff, owner; test luồng trừ 45.000 còn 305.000, nạp 200.000, hoàn, timeout, trừ đồng thời, thẻ khóa và phân quyền. Test report đối soát zero discrepancy. Không sửa test để che lỗi.
10. Bàn giao README với lệnh install, migrate, seed, test, run, build; setup OTP/Google, camera HTTPS, backup/restore, triển khai và checklist production. Ghi rõ giới hạn, chi phí dịch vụ cần xác minh và cấu hình phải được chủ duyệt. Không tự deploy public, nhận tiền thật, hay kích hoạt webhook production khi chưa được chủ cho phép.

## Definition of done
- Giao diện khớp prototype về bố cục, không sao chép nội dung demo sai vào dữ liệu thật.
- Khách đăng nhập đúng và nhìn thấy thẻ của mình; nhân viên quét QR và xác nhận thành công; chủ đối soát, hoàn tiền và kiểm soát quyền.
- Không có lỗi âm số dư, trừ hai lần, tự nâng quyền, truy cập wallet người khác, QR replay, cộng tiền khi pending. Các kiểm thử quan trọng đều có kết quả thực tế.
- Phân biệt rõ chức năng hoàn tất, chức năng mock/dev, và chức năng cần credentials/chính sách/thiết bị để nghiệm thu. Báo cáo file thay đổi, lệnh test và blockers cuối cùng.


## Tham chiếu giao diện đã chọn
- `assets/REFERENCE_APPROVED.webp`: ảnh tham chiếu màu do người dùng chọn; ưu tiên hình này cho nhận diện.
- `assets/UI_OVERVIEW.png`: minh họa tổng quan 3 vai trò; không coi ảnh là màn hình hoạt động hoặc số liệu thật.
- Tone chính nâu cà phê #754323, nâu đậm #302018, kem #f7efe4, be #f3e3d1, nền thẻ gradient #794723 → #492a17. Giữ xanh lá chỉ cho trạng thái thành công và đỏ cho lỗi. Logo minh họa chưa phải logo chính thức.
