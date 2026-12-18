-- Voucher giảm giá món ăn kèm (bánh, ăn vặt, topping): giảm % trên phần món ăn kèm, tối đa `value` đồng.
ALTER TABLE vouchers ADD COLUMN kind text NOT NULL DEFAULT 'order' CHECK (kind IN ('order','side'));
ALTER TABLE vouchers ADD COLUMN percent integer CHECK (percent IS NULL OR (percent BETWEEN 1 AND 100));
