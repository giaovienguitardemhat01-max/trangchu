-- Khuyến mãi "tặng % khi nạp": ghi thành giao dịch BONUS riêng, liên kết giao dịch nạp gốc.
-- Báo cáo tách tiền khách nạp thật (TOPUP) và tiền tặng (BONUS) để đối soát tiền mặt luôn khớp.
ALTER TABLE transactions DROP CONSTRAINT transactions_kind_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_kind_check CHECK (kind IN ('TOPUP','DEBIT','REFUND','BONUS'));
ALTER TABLE transactions DROP CONSTRAINT transactions_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_check CHECK (
  (kind = 'DEBIT' AND balance_after = balance_before - amount) OR
  (kind IN ('TOPUP','REFUND','BONUS') AND balance_after = balance_before + amount)
);
ALTER TABLE transactions ADD CONSTRAINT transactions_bonus_original CHECK (kind <> 'BONUS' OR original_tx_id IS NOT NULL);
-- Mỗi lần nạp được tặng tối đa một lần.
CREATE UNIQUE INDEX tx_one_bonus_per_topup ON transactions(original_tx_id) WHERE kind = 'BONUS';
