-- Đăng nhập bằng số điện thoại + mật khẩu.
-- password_hash NULL = mật khẩu mặc định (chính số điện thoại); luôn bắt đổi khi đăng nhập bằng mật khẩu mặc định.
ALTER TABLE users ADD COLUMN password_hash text;
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN password_updated_at timestamptz;

ALTER TABLE sessions ADD COLUMN auth_method text NOT NULL DEFAULT 'otp';

-- Khách quên mật khẩu gửi yêu cầu; chủ quán xác minh và đặt lại.
CREATE TABLE password_reset_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id     uuid NOT NULL REFERENCES stores(id),
  user_id      uuid REFERENCES users(id),          -- NULL nếu SĐT chưa có tài khoản (không tiết lộ cho người gửi)
  phone        text NOT NULL,
  note         text,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','resolved','rejected')),
  ip           text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_by  uuid REFERENCES users(id),
  resolved_at  timestamptz
);
CREATE INDEX ON password_reset_requests(store_id, status, created_at DESC);
CREATE INDEX ON password_reset_requests(phone, created_at);

-- Quầy được tạo thẻ khách mới (theo yêu cầu chủ quán): cấp thêm quyền cho nhân viên hiện có.
UPDATE store_memberships SET permissions = array_append(permissions, 'pos.member_create')
WHERE role = 'staff' AND NOT ('pos.member_create' = ANY(permissions));
