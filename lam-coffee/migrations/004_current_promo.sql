-- Chương trình khuyến mãi hiện tại của LAM COFFEE: tặng 20% giá trị mỗi lần nạp.
-- Chủ quán đổi/tắt trong Cài đặt (đặt 0 để tắt). Chỉ áp cho cửa hàng chưa từng cấu hình.
UPDATE stores SET settings = settings || '{"bonus_percent": 20}'::jsonb WHERE NOT (settings ? 'bonus_percent');
