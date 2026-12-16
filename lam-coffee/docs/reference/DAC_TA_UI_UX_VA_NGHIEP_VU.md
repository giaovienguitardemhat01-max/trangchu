# LAM COFFEE
## Đặc tả thiết kế sản phẩm · Web App thành viên trả trước
**Phiên bản:** 0.1 — concept để duyệt và bàn giao code  
**Phạm vi:** Khách hàng · Quản lý/nhân viên quầy · Chủ cửa hàng  
**Nguyên tắc:** tiền nạp trước chỉ dùng mua sản phẩm tại LAM theo chính sách được phê duyệt; không làm ví chuyển tiền giữa người dùng, không rút tiền tự động. Đây là thiết kế đề xuất, không phải hệ thống tài chính sẵn sàng chạy thật.

## 1. Mục tiêu
- Khách có thể đăng ký bằng điện thoại hoặc tài khoản Google, nhận một thẻ điện tử, xem số dư và trình QR tại quầy.
- Quầy dùng trình duyệt điện thoại quét QR của khách hoặc nhập mã thẻ, nhập đúng số tiền hóa đơn, xem trước số dư sau giao dịch, xác nhận; có phương án nhập mã khi camera lỗi.
- Chủ quán theo dõi toàn bộ tiền đã nhận, tiền đã dùng, số dư thẻ còn lại, quản lý nhân viên và đối soát. Không cộng tiền nạp trước và giá trị món đã bán thành hai lần doanh thu.
- Một responsive web app/PWA, không làm hai ứng dụng native trong MVP. Một mã nguồn, giao diện mobile-first với khách và quầy; dashboard desktop cho chủ.

## 2. Sitemap & điều hướng
| Vai trò | Màn hình | Đường dẫn đề xuất |
|---|---|---|
| Công khai | Đăng nhập, đăng ký, OTP, hoàn thiện hồ sơ, lỗi xác thực | /login, /auth/verify, /onboarding |
| Khách | Trang chủ/số dư, QR, nạp tiền, lịch sử, hồ sơ | /app, /app/card, /app/topup, /app/history, /app/profile |
| Quầy | Quét & thanh toán, nạp tiền, tra cứu, lịch sử của phạm vi được cấp, tài khoản | /pos, /pos/lookup, /pos/history, /pos/profile |
| Chủ | Tổng quan, thành viên, chi tiết thẻ, giao dịch, đối soát, nhân viên, cài đặt | /admin, /admin/members, /admin/members/:id, /admin/transactions, /admin/reports, /admin/staff, /admin/settings |

Menu dưới mobile: tối đa 5 mục, luôn có QR/thanh toán trong 1 lần chạm. Desktop: sidebar cố định, nội dung rộng. Header hiển thị vai trò và tên cửa hàng. Không đưa bộ đổi vai trò demo vào production.

## 3. Hệ thiết kế
| Token | Giá trị đề xuất | Dùng cho |
|---|---|---|
| Primary coffee brown | #754323 | CTA chính, header, thẻ |
| Dark | #302018 | Chữ, tiêu đề |
| Cream | #f7efe4 | Nền app |
| Surface | #fffaf4 | Panel, modal |
| Muted | #756356 | Chữ phụ |
| Gold | #b88754 | Accent cao cấp, không dùng chữ nhỏ trên nền sáng |
| Line | #e5d5c4 | Viền, phân cách |
| Error | #A3403B | Thiếu số dư, khóa thẻ, lỗi |

Font đề xuất Be Vietnam Pro hoặc hệ thống hỗ trợ tiếng Việt; wordmark serif Georgia tạm thời. Heading mobile 23–28px; body 14–16px; số dư 30–36px, chữ số tabular. Nút tối thiểu 44px; input có label, focus visible; trạng thái có cả chữ lẫn màu. QR tương phản đen/trắng, vùng trắng bảo vệ mã; màn hình QR tập trung, tránh ảnh nền/animation. Mốc mobile 360/390/430px, tablet 768px, desktop 1280/1440px. Icon đồng nhất, không dùng emoji cho chức năng tài chính. Modal có đóng/hủy, focus trap/escape trong bản thật, đọc bằng screen reader. Hỗ trợ safe-area mobile. Không hiển thị chi tiết nhận dạng khách ngoài phạm vi cần thiết.

## 4. Chi tiết màn hình: đăng nhập
**A01 – Đăng nhập:** Logo, mô tả nạp trước/quét tại quầy, tab số điện thoại/Google. SĐT chuẩn hóa E.164 (+84...), xác nhận OTP theo nhà cung cấp; Google OAuth/OIDC bằng nút chính thức. Không yêu cầu mật khẩu Gmail. Chính sách bảo mật/điều khoản trước khi tạo tài khoản. Khách mới → hồ sơ tối thiểu (tên hiển thị, điện thoại đã xác minh nếu chọn liên kết); khách cũ → trang chủ. Khi chủ/nhân viên đăng nhập, server lấy role đã gán từ lời mời/chủ tài khoản; không tin role từ client. Người có nhiều vai trò hợp lệ chỉ đổi context được cấp.

**A02 – OTP:** 6 ô hoặc input một trường hỗ trợ paste/autofill; che một phần SĐT; gửi lại theo bộ đếm thực từ server, rate-limit, hết hạn, sai mã, quá số lần, đổi số. Không ghi OTP vào log. Mã xác minh chỉ được dùng một lần.

**A03 – Liên kết tài khoản:** Nếu khách có cả SĐT và Google, không tự gộp dựa trên tên/email chưa xác minh; yêu cầu xác thực phương thức đang đăng nhập và phương thức mới. Kiểm tra xung đột, hỗ trợ liên hệ quầy. Mỗi khách có một wallet/thẻ hoạt động mặc định. Khóa/thay thẻ không làm mất lịch sử hoặc số dư.

## 5. Chi tiết màn hình: khách hàng
| ID | Màn hình | UI và hành vi |
|---|---|---|
| C01 | Trang chủ | Chào theo tên; thẻ số dư lớn; mã thẻ; CTA mở QR, nạp tiền, lịch sử; 3–5 giao dịch gần nhất; thông báo thẻ khóa/đang lỗi mạng. |
| C02 | Thẻ QR | QR token ngắn hạn (đề xuất 60 giây), countdown, tự làm mới khi còn phiên; mã thẻ đọc được; hướng dẫn đưa màn hình cho nhân viên; không để lộ SĐT/email/số dư trong payload. Khi offline hoặc khóa không phát token mới. |
| C03 | Nạp tiền | Nút 100k/200k/500k/1tr là mẫu giao diện, ô số tiền khác; chọn nạp tại quầy; tạo yêu cầu chờ xác nhận; hiện mã thẻ/QR. Chưa tăng số dư khi gửi yêu cầu. |
| C04 | Lịch sử | Mỗi hàng: loại, số tiền ±, thời gian, mã giao dịch, số dư sau, trạng thái. Lọc nạp/trừ/hoàn, phân trang. Chi tiết hiển thị cửa hàng, ghi chú, hỗ trợ nếu bất thường. |
| C05 | Tài khoản | Tên, điện thoại/email đã xác minh, liên kết phương thức đăng nhập, bảo mật/đăng xuất, hỗ trợ, điều khoản. Đổi thông tin nhạy cảm cần re-auth. |
| C06 | Thông báo kết quả | Sau thanh toán/nạp/hoàn, cập nhật số dư từ server, hiện mã GD và số tiền. Có thể polling/revalidate khi app active trong MVP; realtime optional. Không giả lập cập nhật tiền nếu request pending. |

Empty state: chưa nạp tiền, số dư 0, chưa giao dịch; CTA nạp tại quầy. Error: mất mạng, session hết hạn, khóa thẻ, tài khoản trùng, yêu cầu nạp đã hết hạn. Không cho khách tự chỉnh balance hoặc tự xác nhận đã chuyển khoản.

## 6. Chi tiết màn hình: quản lý/nhân viên quầy
**P01 – Nhận diện:** trang mặc định là thanh toán, nút mở camera sau thao tác người dùng, khung quét QR, hướng dẫn cấp quyền. Ưu tiên camera sau, dừng stream khi rời trang. Có fallback nhập mã thẻ; tài khoản quầy đã đăng nhập mới được tra cứu. Mã hết hạn → khách mở mã mới; QR không thuộc hệ thống → lỗi; không đưa QR tĩnh/mã thẻ lên thành phương thức xác thực duy nhất trong production. Nhập mã thủ công cần kiểm tra đúng khách và có kiểm soát bổ sung (đề xuất khách xác nhận PIN/OTP hoặc quản lý phê duyệt tùy quy trình quán).

**P02 – Xác nhận thẻ:** hiển thị tên khách, mã thẻ, số dư hiện tại, active/locked. Không cần lộ số điện thoại đầy đủ. Khi đổi khách, xóa số tiền cũ/preview. Thẻ khóa → không giao dịch; số dư 0 → có thể nạp nếu thẻ active; không thanh toán âm. Chỉ người có quyền được xem thông tin.

**P03 – Trừ tiền:** số tiền hóa đơn nhập dạng integer VND, preset mẫu 35k/45k/55k; hiển thị preview số dư mới. Không tự động trừ ngay lúc quét. Có thể thêm mã hóa đơn POS hoặc ghi chú. Chặn tiền 0/âm, số lẻ, vượt số dư, vượt hạn mức đã cấu hình. Màn xác nhận riêng: khách, mã thẻ, số tiền, trước/sau; khách xem lại số tiền ở quầy, nhân viên xác nhận. Với giao dịch rủi ro/có ngưỡng, yêu cầu khách duyệt hoặc quản lý theo chính sách. Không mặc định QR là ủy quyền thanh toán mọi số tiền.

**P04 – Nạp tiền:** dùng cùng quy trình quét/tra cứu, tab nạp, nhập số tiền thực nhận, chọn tiền mặt/chuyển khoản tại quầy (đã xác minh), mã tham chiếu nếu có. Chỉ xác nhận sau khi nhận đủ. Nếu có yêu cầu nạp của khách, tra cứu và khớp số tiền; không ghi hai lần. Hệ thống không tin ảnh chụp chuyển khoản là xác nhận tự động.

**P05 – Kết quả:** loading, disable nút và không retry tự động bằng khóa mới; success có mã giao dịch, số dư mới, số tiền và nút giao dịch tiếp; lỗi thiếu tiền/số dư thay đổi/QR hết hạn/không quyền; timeout → trạng thái chưa rõ, kiểm tra theo idempotency key trước khi thao tác lại. Không báo thành công dựa vào client. Không xóa transaction. Hủy trước khi xác nhận không thay đổi số dư.

**P06 – Tra cứu/lịch sử:** tìm theo mã thẻ, QR; danh sách giao dịch được giới hạn theo quyền, ca/quầy nếu có; xem chi tiết, không sửa/xóa/hoàn tiền mặc định. Nhân viên báo yêu cầu hoàn cho chủ. Mỗi giao dịch phải gắn với nhân viên thực hiện, thời điểm, cửa hàng.

## 7. Chi tiết màn hình: chủ cửa hàng
| ID | Màn hình | UI và hành vi |
|---|---|---|
| O01 | Dashboard | 4 KPI: tiền nạp đã nhận, tiền sử dụng ròng, tổng số dư còn lại, thành viên. Lọc hôm nay/tuần/tháng/tùy chỉnh; biểu đồ nạp/trừ/hoàn; giao dịch mới nhất. Không gọi tiền nạp là doanh thu đã thực hiện. |
| O02 | Thành viên | Tìm mã thẻ/tên/SĐT theo quyền; trạng thái, số dư, ngày tham gia; phân trang. Tạo thẻ mới số dư 0 (gắn với hồ sơ xác thực hoặc lời mời); chống trùng SĐT/tài khoản. |
| O03 | Chi tiết thành viên | Tên, thông tin liên hệ che bớt, mã, số dư, lịch sử; khóa/mở khóa có lý do, xác thực lại khi cần; không xóa số dư. Thay thẻ giữ wallet và lịch sử. |
| O04 | Giao dịch | Filter thời gian, loại, nhân viên, thẻ, trạng thái; xem detail với trước/sau, mã hóa đơn, phương thức, người thực hiện, reference; export CSV có quyền và log xuất. |
| O05 | Hoàn tiền | Chọn giao dịch trừ đã thành công, nhập lý do, xác nhận; hoàn về thẻ bằng giao dịch bù liên kết transaction gốc, không sửa gốc. MVP hoàn toàn phần; chặn hoàn trùng; nếu khóa, vẫn ghi nhận nghĩa vụ hoàn nhưng xử lý theo chính sách và kiểm soát riêng. Không mặc định hoàn tiền mặt. |
| O06 | Báo cáo | Đối soát kỳ/ca: đầu kỳ + nạp − trừ + hoàn = cuối kỳ (cộng điều chỉnh hợp lệ nếu có); tách tiền mặt/chuyển khoản, danh sách pending, sai lệch, export CSV. Số dư thẻ khóa vẫn được tính. |
| O07 | Nhân viên | Mời qua SĐT/email, gán quyền cụ thể nạp/trừ/tra cứu/xem lịch sử, vô hiệu hóa và thu hồi session, nhật ký thay đổi quyền. Không cấp chủ qua trang đăng ký. |
| O08 | Cài đặt | Tên/logo/chi nhánh, phương thức nạp, mức nạp tối thiểu/tối đa, ngưỡng xác nhận thêm, chính sách thẻ, hỗ trợ. Khuyến mãi, hết hạn, rút tiền không bật khi chưa có phê duyệt. |

## 8. Ma trận quyền mặc định
| Hành động | Khách | Quầy | Chủ |
|---|---|---|---|
| Xem số dư/lịch sử | Của mình | Thẻ được tra cứu hợp lệ, phạm vi giao dịch được cấp | Tất cả trong cửa hàng |
| Tạo QR thẻ | Của mình | Không | Không cần |
| Tạo yêu cầu nạp | Có | Có thể theo quyền | Có thể theo quyền |
| Xác nhận nạp | Không | Có nếu được cấp | Có |
| Trừ tiền | Không | Có nếu được cấp | Có |
| Hoàn tiền | Không | Gửi yêu cầu (tùy chọn) | Có, lý do bắt buộc |
| Tạo/khóa/mở thẻ | Tự đăng ký thẻ mới | Không mặc định | Có |
| Export báo cáo | Không | Không mặc định | Có |
| Quản lý quyền | Không | Không | Có |

Backend phải kiểm tra tenant/store, role và permission trên mọi endpoint và row; ẩn UI không đủ bảo mật. Mọi thay đổi vai trò, khóa thẻ, hoàn tiền, xuất báo cáo đều có audit event. Nhân viên không dùng chung tài khoản.

## 9. Luồng thanh toán và nạp tiền
### Thanh toán 45.000đ từ số dư 350.000đ
1. Khách đăng nhập → mở QR. Server phát token ngắn hạn gắn wallet/card, nonce, expiry, purpose.
2. Nhân viên đăng nhập → mở camera → quét QR, server xác minh token hợp lệ, role, card/store, trạng thái. Trả về thông tin tối thiểu và reference checkout; việc quét chưa trừ tiền.
3. Nhập 45.000 → preview 305.000 → xác nhận đúng khách và hóa đơn; thực hiện customer approval nếu chính sách yêu cầu.
4. Server kiểm tra idempotency key, token/reference, balance, quyền, trạng thái và hạn mức lại trong DB transaction; atomic update ledger và balance, ghi audit. Token/checkout tiêu thụ một lần khi commit thành công; request retry cùng key trả giao dịch cũ.
5. Hiển thị mã giao dịch/số dư mới 305.000; khách cập nhật lịch sử. Nếu có hai quầy thao tác cùng lúc, chỉ commit các giao dịch đủ số dư và đúng reference; giao dịch lỗi không đổi tiền.

### Nạp tại quầy 200.000đ
Khách có thể yêu cầu nạp → nhân viên nhận tiền/xác minh chuyển khoản → quét hoặc tra cứu thẻ → chọn nạp → nhập số tiền/phương thức/reference → xác nhận → server tạo topup thành công và cộng 200.000. Yêu cầu pending không cộng tiền; không cho staff xác nhận một yêu cầu hai lần. Nạp trực tuyến chỉ triển khai sau khi chọn cổng thanh toán hợp lệ và webhook được ký, xác minh amount/currency/order, xử lý duplicate và đối soát.

## 10. Đề xuất dữ liệu (không phải schema cố định)
- `users` id, display_name, status, created_at; `auth_identities` provider, provider_subject, verified_at, unique(provider,subject); `roles/store_memberships` user_id, store_id, permissions, status.
- `stores` id, name, timezone, active; `wallets` id, user_id, store_scope, currency VND, balance_minor BIGINT/integer, version; unique user+scope. Không dùng float.
- `cards` id, wallet_id, public_code unique random/opaque, status, issued_at, revoked_at. Không dùng ID tuần tự dễ đoán ở production.
- `qr_sessions` id, card_id, token_hash/nonce, purpose, expires_at, consumed_at; `checkout_sessions` id, store_id, staff_id, card_id, amount, expires_at, approval_state, consumed_at.
- `topup_requests` id, wallet_id, amount, status pending/confirmed/cancelled/expired, payment_method/reference, expires_at, confirmed_tx_id.
- `transactions` id, wallet_id, store_id, actor_user_id, kind TOPUP/DEBIT/REFUND, amount positive integer, balance_before, balance_after, status, idempotency_key, external_reference, original_tx_id, reason, created_at; unique keys theo phạm vi phù hợp, unique refund gốc nếu chỉ hoàn toàn phần.
- `ledger_entries` append-only, transaction_id, signed_delta integer, currency, effective_at; có thể dùng double-entry nếu tích hợp kế toán. Tổng delta + opening balance = wallet balance. `audit_events` actor, action, target, request_id, timestamp, metadata đã lọc dữ liệu nhạy cảm.

Tách pending request với sổ đã posted. DB constraints balance >= 0, amount > 0; server dùng row lock/serializable hoặc atomic conditional update, tất cả ledger + wallet + audit + tiêu thụ token cùng transaction. Không chỉnh balance trực tiếp bằng màn admin; điều chỉnh cần quy trình có ledger/audit và phê duyệt rõ ràng nếu được bổ sung. Refund là giao dịch bù, không delete giao dịch cũ. Dùng UTC lưu trữ, báo cáo Asia/Ho_Chi_Minh.

## 11. API đề xuất
| Method + route | Vai trò | Ý nghĩa |
|---|---|---|
| POST /auth/phone/start, /auth/phone/verify | Public | OTP có rate limit |
| GET /auth/google/start, /auth/google/callback | Public | OAuth PKCE/state/nonce phù hợp thư viện |
| GET /me, /me/wallet, /me/transactions | Customer | Chỉ dữ liệu chính mình |
| POST /me/card/qr | Customer | Token QR ngắn hạn |
| POST /me/topup-requests | Customer | Pending request |
| POST /pos/scan | Staff | Xác minh QR, checkout reference |
| POST /pos/lookup | Staff | Tra cứu mã thủ công có rate-limit và kiểm soát bổ sung |
| POST /pos/transactions/preview | Staff | Kiểm tra amount/ước tính |
| POST /pos/transactions | Staff | Idempotency-Key, reference, amount, method; commit atomic |
| GET /transactions/by-request/:key | Actor được phép | Kiểm tra trạng thái retry/timeout |
| GET /admin/members, /admin/transactions, /admin/reports | Owner | Filter, pagination, kiểm tra tenant |
| POST /admin/transactions/:id/refund | Owner | Lý do, idempotency, transaction bù |
| PATCH /admin/cards/:id/status | Owner | Lock/unlock có lý do và audit |
| POST /admin/staff/invitations, PATCH /admin/staff/:id | Owner | Mời, cấp/thu hồi quyền |

Mã lỗi nghiệp vụ ổn định: INSUFFICIENT_BALANCE, CARD_LOCKED, QR_EXPIRED, QR_INVALID, CHECKOUT_CONSUMED, AMOUNT_INVALID, FORBIDDEN, CONFLICT_BALANCE, IDEMPOTENCY_CONFLICT, AUTH_EXPIRED, NETWORK_UNKNOWN. Trả lỗi thân thiện tiếng Việt; không leak stack trace. Idempotency key tái sử dụng với payload khác phải reject.

## 12. Bảo mật, vận hành và chi phí
- HTTPS bắt buộc; cookie session HttpOnly/Secure/SameSite hoặc giải pháp tương đương, CSRF khi cần; CSP, XSS protection, input validation, hạn chế brute force; MFA/reauth cho tác vụ chủ nhạy cảm.
- Không chứa số dư, PII, role hay quyền truy cập đáng tin trong QR. Token ngắn hạn, single-use checkout; QR không là bí mật dùng lâu dài. Không lưu token vào analytics/log. Kiểm tra giao dịch rủi ro; khách cần cơ chế xác nhận bổ sung phù hợp.
- Không xử lý thanh toán offline, cache dữ liệu nhạy cảm hoặc ghi pending debit vào service worker. Offline chỉ hiển thị màn báo mất kết nối; dữ liệu cũ nếu hiển thị phải ghi rõ không dùng xác nhận. PWA manifest/icon/install optional; iOS/Android test camera HTTPS bằng thiết bị thật, dùng thư viện QR tương thích nếu BarcodeDetector không hỗ trợ.
- OTP SMS có chi phí theo lượt; Google OAuth giảm phụ thuộc SMS cho người chọn Google nhưng cần cấu hình và chính sách account recovery. Chọn provider, hosting, domain, DB backup theo ngân sách, không tự giả định gói miễn phí đủ production.
- Daily backup, restore drill, log monitoring và cảnh báo chênh lệch ledger; quy định quyền truy cập dữ liệu, giữ/xóa dữ liệu theo chính sách và pháp luật áp dụng; đối chiếu nghĩa vụ kế toán, thuế và điều khoản thẻ trả trước trước khi launch.

## 13. Acceptance tests
| ID | Test | Kết quả mong đợi |
|---|---|---|
| T01 | Khách mới OTP hoặc Google hợp lệ | Tạo đúng một tài khoản/thẻ số dư 0; login lại không tạo thẻ mới |
| T02 | Người lạ tự chọn role owner/staff ở client/API | 403, không thay quyền |
| T03 | QR hợp lệ quét từ điện thoại khác | Trả đúng thẻ, chưa đổi số dư |
| T04 | QR hết hạn/sai/đã tiêu thụ | Báo lỗi, không đổi tiền |
| T05 | 350k trừ 45k | 305k, đúng một ledger row, audit, lịch sử khách |
| T06 | 350k trừ 400k hoặc 0/âm/lẻ | Reject; số dư không đổi |
| T07 | Hai request trừ 250k cùng lúc từ 350k | Tối đa một thành công; không âm |
| T08 | Double tap hoặc retry cùng idempotency key | Cùng receipt, chỉ trừ/nạp một lần |
| T09 | Retry cùng key nhưng payload khác | Reject conflict |
| T10 | Tạo yêu cầu nạp 200k chưa nhận tiền | Số dư không đổi |
| T11 | Quầy xác nhận đã nhận 200k | Cộng đúng 200k một lần, ghi method/actor |
| T12 | Thẻ khóa / staff bị thu hồi quyền | Không cho nạp/trừ; giữ số dư |
| T13 | Hoàn 45k bởi chủ, có lý do | Giao dịch bù +45k; không sửa gốc; hoàn lần 2 bị chặn |
| T14 | Khách xem wallet/tx của người khác | 403/404, không lộ dữ liệu |
| T15 | Camera bị từ chối/không hỗ trợ | Nhập mã fallback, kiểm soát xác minh khách |
| T16 | Timeout khi commit | Kiểm tra trạng thái theo key, không tạo key mới vô thức |
| T17 | Đối soát đầu kỳ + nạp − trừ + hoàn | Bằng tổng số dư cuối kỳ, bao gồm thẻ khóa |
| T18 | 360px, 390px, tablet, desktop | Không tràn layout; CTA chạm dễ, chữ VN đúng |
| T19 | Mất mạng khi quét/xác nhận | Không ghi giao dịch giả/offline; thông báo trạng thái rõ |
| T20 | Link SĐT/Google bị trùng | Yêu cầu xác minh/gỡ xung đột; không chiếm tài khoản |
| T21 | Đăng xuất/thu hồi session staff | Không tiếp tục dùng endpoint quyền cũ |
| T22 | Khóa thẻ giữa preview và commit | Commit reject, không trừ |
| T23 | Sai chữ ký webhook / duplicate (phase 2) | Không cộng tiền sai hoặc hai lần |

## 14. Roadmap & phạm vi
**MVP:** login OTP/Google; phát thẻ; QR động, manual lookup có kiểm soát; quầy nạp/trừ; lịch sử khách; owner members/staff, hoàn tiền, đối soát/export; PWA responsive, backup & security tests. Chưa có menu POS, khuyến mãi, tự nạp qua cổng thanh toán, native app hoặc nhiều chi nhánh. Có thể bắt đầu nạp tại quầy trước để giảm chi phí tích hợp và vận hành.
**Giai đoạn 2:** thanh toán trực tuyến webhook, tích hợp POS/menu/mã hóa đơn, thông báo, khuyến mãi và hạn dùng sau phê duyệt, nhiều chi nhánh nếu có nhu cầu. Không tự triển khai logic bonus/hết hạn khi chưa biết chính sách; nếu bonus được duyệt cần tách paid/promotional balance và thứ tự tiêu.

## 15. Các thông tin chủ quán cần chốt trước production
Logo/file SVG hoặc PNG, màu, tên pháp nhân/liên hệ; số chi nhánh; phương thức nhận tiền tại quầy; mức nạp và hạn mức; QR dynamic và cách khách xác nhận giao dịch/nhập thủ công; quy định hoàn tiền, mất tài khoản, hết hạn/khuyến mãi; chính sách dữ liệu và điều khoản; danh sách quyền staff; nhà cung cấp SMS/Google, domain, hosting; hệ thống POS hiện tại nếu muốn tích hợp. Không cần đủ các thông tin này để duyệt concept, nhưng phải chốt trước khi nhận tiền thật.


## Tham chiếu giao diện đã chọn
- `assets/REFERENCE_APPROVED.webp`: ảnh tham chiếu màu do người dùng chọn; ưu tiên hình này cho nhận diện.
- `assets/UI_OVERVIEW.png`: minh họa tổng quan 3 vai trò; không coi ảnh là màn hình hoạt động hoặc số liệu thật.
- Tone chính nâu cà phê #754323, nâu đậm #302018, kem #f7efe4, be #f3e3d1, nền thẻ gradient #794723 → #492a17. Giữ xanh lá chỉ cho trạng thái thành công và đỏ cho lỗi. Logo minh họa chưa phải logo chính thức.
