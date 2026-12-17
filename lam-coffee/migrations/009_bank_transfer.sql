-- Nạp tiền bằng chuyển khoản qua mã VietQR: mỗi yêu cầu nạp có mã tham chiếu riêng để ghi vào nội dung chuyển khoản.
ALTER TABLE topup_requests ADD COLUMN ref text;
CREATE UNIQUE INDEX topup_requests_ref ON topup_requests(ref) WHERE ref IS NOT NULL;
