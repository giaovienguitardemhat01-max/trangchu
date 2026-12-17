-- Menu món của quán: quầy bấm món để tính tiền, khách tự chọn món khi quét mã QR quán, chủ quán thêm/sửa/xóa.
CREATE TABLE menu_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id    uuid NOT NULL REFERENCES stores(id),
  category    text NOT NULL CHECK (length(category) BETWEEN 1 AND 40),
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  price       bigint NOT NULL CHECK (price > 0 AND price <= 10000000),
  sort_order  integer NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX menu_items_store ON menu_items(store_id, sort_order);

-- Đơn món đi kèm giao dịch trừ tiền (ảnh chụp tên + giá tại thời điểm bán, không phụ thuộc menu về sau).
ALTER TABLE transactions ADD COLUMN items jsonb CHECK (items IS NULL OR jsonb_typeof(items) = 'array');

-- Menu hiện tại của LAM'S COFFEE & TEA (theo bảng menu tại quán).
INSERT INTO menu_items(store_id, category, name, price, sort_order)
SELECT s.id, m.category, m.name, m.price, m.sort_order FROM stores s CROSS JOIN (VALUES
  ('Cà Phê Pha Máy','Đen (Nóng/Đá)',32000,100),
  ('Cà Phê Pha Máy','Nâu (Nóng/Đá)',38000,101),
  ('Cà Phê Pha Máy','Phê Xỉu (Nóng/Đá)',42000,102),
  ('Cà Phê Pha Máy','Cà Phê Muối',42000,103),
  ('Cà Phê Pha Máy','Cà Phê Dừa',42000,104),
  ('Cà Phê Pha Máy','Cà Phê Hạnh Nhân Machiato',49000,105),
  ('Trà Sữa','Olong Nguyên Vị',49000,200),
  ('Trà Sữa','Olong Nướng',52000,201),
  ('Trà Sữa','Olong Gạo Rang',49000,202),
  ('Trà Sữa','Olong Hạnh Nhân Sữa Dừa',52000,203),
  ('Trà Sữa','Hồng Trà Sữa',49000,204),
  ('Trà Sữa','Hồng Trà Kem Cheese',52000,205),
  ('Trà Trái Cây','Trà Quýt Lam''s',55000,300),
  ('Trà Trái Cây','Trà Dứa Dừa',45000,301),
  ('Trà Trái Cây','Trà Hibicus Hạt Chia',45000,302),
  ('Trà Trái Cây','Trà Cam Đào Mật Ong',49000,303),
  ('Trà Trái Cây','Trà Hibicus Vải Hoa Hồng',49000,304),
  ('Trà Trái Cây','Trà Lựu Mâm Xôi',49000,305),
  ('Trà Trái Cây','Trà Dưa Lưới',49000,306),
  ('Matcha / Chocolate','Matcha Latte (Nóng/Đá)',49000,400),
  ('Matcha / Chocolate','Matcha Coco',49000,401),
  ('Matcha / Chocolate','Matcha Nước Dừa',49000,402),
  ('Matcha / Chocolate','Matcha Quýt Vàng',45000,403),
  ('Matcha / Chocolate','Chocolate (Nóng/Đá)',49000,404),
  ('Matcha / Chocolate','Chocolate Kem Cheese',49000,405),
  ('Matcha / Chocolate','Chocolate Kem Dừa Non',49000,406),
  ('Nước Ép Trái Cây','Nước Cam',42000,500),
  ('Nước Ép Trái Cây','Nước Thơm',42000,501),
  ('Nước Ép Trái Cây','Nước Dưa Hấu',42000,502),
  ('Nước Ép Trái Cây','Dừa Tươi',49000,503),
  ('Nước Ép Trái Cây','Cam - Dưa Hấu',45000,504),
  ('Nước Ép Trái Cây','Thơm - Tắc - Hạt Chia',45000,505),
  ('Yogurt','Yogurt Đá',39000,600),
  ('Yogurt','Yogurt Hạt Đác',45000,601),
  ('Yogurt','Yogurt Xoài',55000,602),
  ('Yogurt','Yogurt Việt Quất',55000,603),
  ('Yogurt','Yogurt Cam Vàng',49000,604),
  ('Yogurt','Yogurt Phúc Bồn Tử',55000,605),
  ('Đá Xay','Matcha Dừa Non',55000,700),
  ('Đá Xay','Chocomint',55000,701),
  ('Đá Xay','Kumquat Đào',42000,702),
  ('Sinh Tố','Sinh Tố Bơ',49000,800),
  ('Sinh Tố','Sinh Tố Mãng Cầu',49000,801)
) AS m(category, name, price, sort_order)
WHERE NOT EXISTS (SELECT 1 FROM menu_items x WHERE x.store_id = s.id);
