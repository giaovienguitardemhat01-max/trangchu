-- Nạp tối thiểu 1.000.000 đ; cấp độ thành viên (tặng thêm % khi nạp theo tổng đã nạp); nhiệm vụ thưởng tiền vào thẻ.
UPDATE stores SET settings = settings || '{"topup_min": 1000000}'::jsonb
  WHERE COALESCE((settings->>'topup_min')::bigint, 0) < 1000000;

-- Thưởng nhiệm vụ ghi là giao dịch BONUS có mission_key (liên kết giao dịch thanh toán đã hoàn thành nhiệm vụ).
ALTER TABLE transactions ADD COLUMN mission_key text;
DROP INDEX tx_one_bonus_per_topup;
CREATE UNIQUE INDEX tx_one_bonus_per_topup ON transactions(original_tx_id) WHERE kind = 'BONUS' AND mission_key IS NULL;
CREATE UNIQUE INDEX tx_one_reward_per_mission ON transactions(original_tx_id, mission_key) WHERE kind = 'BONUS' AND mission_key IS NOT NULL;

-- Mỗi nhiệm vụ chỉ thưởng MỘT lần cho mỗi kỳ (lần đầu / tuần / tháng) của mỗi ví.
CREATE TABLE mission_completions (
  wallet_id    uuid NOT NULL REFERENCES wallets(id),
  mission_key  text NOT NULL,
  period       text NOT NULL,
  tx_id        uuid NOT NULL REFERENCES transactions(id),
  reward       bigint NOT NULL CHECK (reward > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (wallet_id, mission_key, period)
);
