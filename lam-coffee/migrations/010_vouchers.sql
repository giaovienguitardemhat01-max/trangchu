-- Nhiệm vụ thưởng VOUCHER có hạn dùng (giảm X đ cho đơn từ Y đ) để khuyến khích khách quay lại, gọi thêm món.
CREATE TABLE vouchers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES stores(id),
  wallet_id     uuid NOT NULL REFERENCES wallets(id),
  mission_key   text,
  title         text NOT NULL,
  value         bigint NOT NULL CHECK (value > 0),
  min_order     bigint NOT NULL DEFAULT 0 CHECK (min_order >= 0),
  expires_at    timestamptz NOT NULL,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','used')),
  earned_tx_id  uuid REFERENCES transactions(id),
  used_tx_id    uuid REFERENCES transactions(id),
  used_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vouchers_wallet ON vouchers(wallet_id, status, expires_at);

ALTER TABLE mission_completions ALTER COLUMN tx_id DROP NOT NULL;
ALTER TABLE mission_completions ADD COLUMN voucher_id uuid REFERENCES vouchers(id);

-- Giao dịch trừ tiền có dùng voucher: số tiền trừ thẻ = tổng hóa đơn − giảm giá. Mỗi voucher chỉ dùng một lần.
ALTER TABLE transactions ADD COLUMN voucher_id uuid REFERENCES vouchers(id);
ALTER TABLE transactions ADD COLUMN discount bigint CHECK (discount IS NULL OR discount > 0);
CREATE UNIQUE INDEX tx_one_use_per_voucher ON transactions(voucher_id) WHERE voucher_id IS NOT NULL;
