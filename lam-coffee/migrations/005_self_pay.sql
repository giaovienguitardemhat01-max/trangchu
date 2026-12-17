-- Khách tự thanh toán bằng mã QR của quán: đánh dấu kênh giao dịch để quầy đối chiếu và báo cáo tách riêng.
ALTER TABLE transactions ADD COLUMN channel text NOT NULL DEFAULT 'counter' CHECK (channel IN ('counter','self'));
CREATE INDEX transactions_self_recent ON transactions(store_id, created_at DESC) WHERE channel = 'self';
-- Mặc định bật tự thanh toán (chủ quán tắt được trong Cài đặt).
UPDATE stores SET settings = settings || '{"self_pay_enabled": true}'::jsonb WHERE NOT (settings ? 'self_pay_enabled');
