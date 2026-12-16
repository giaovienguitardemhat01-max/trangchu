-- LAM COFFEE: schema khởi tạo. Tiền là số nguyên VND (BIGINT), lưu UTC.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE stores (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  timezone      text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  active        boolean NOT NULL DEFAULT true,
  -- Cài đặt chính sách. Giá trị null = chưa chốt / không giới hạn.
  settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name  text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 80),
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  onboarded_at  timestamptz,             -- null = chưa hoàn thiện hồ sơ tối thiểu
  terms_accepted_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Một user có thể có nhiều phương thức đăng nhập; mỗi (provider, subject) chỉ thuộc một user.
CREATE TABLE auth_identities (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id),
  provider      text NOT NULL CHECK (provider IN ('phone','google')),
  subject       text NOT NULL,           -- phone: E.164; google: sub
  email         text,
  verified_at   timestamptz,             -- null = do chủ quán tạo sẵn, chờ khách xác minh OTP
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, subject)
);
CREATE INDEX ON auth_identities(user_id);

CREATE TABLE store_memberships (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES stores(id),
  user_id       uuid NOT NULL REFERENCES users(id),
  role          text NOT NULL CHECK (role IN ('owner','staff')),
  permissions   text[] NOT NULL DEFAULT '{}',
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, user_id)
);

CREATE TABLE staff_invitations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id       uuid NOT NULL REFERENCES stores(id),
  provider       text NOT NULL CHECK (provider IN ('phone','google')),
  identity_value text NOT NULL,          -- phone E.164 hoặc email Google (lowercase)
  display_name   text,
  permissions    text[] NOT NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','cancelled')),
  invited_by     uuid NOT NULL REFERENCES users(id),
  accepted_user  uuid REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL
);
CREATE UNIQUE INDEX staff_inv_pending_uniq ON staff_invitations(store_id, provider, identity_value) WHERE status = 'pending';

CREATE TABLE sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash    text NOT NULL UNIQUE,
  user_id       uuid NOT NULL REFERENCES users(id),
  csrf_token    text NOT NULL,
  active_role   text NOT NULL DEFAULT 'customer' CHECK (active_role IN ('customer','staff','owner')),
  ip            text,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz
);
CREATE INDEX ON sessions(user_id);

CREATE TABLE otp_challenges (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone         text NOT NULL,
  code_hash     text,                    -- null khi nhà cung cấp tự quản lý mã (vd Twilio Verify)
  purpose       text NOT NULL DEFAULT 'login' CHECK (purpose IN ('login','link')),
  attempts      int NOT NULL DEFAULT 0,
  ip            text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  consumed_at   timestamptz
);
CREATE INDEX ON otp_challenges(phone, created_at);
CREATE INDEX ON otp_challenges(ip, created_at);

CREATE TABLE oauth_states (
  state         text PRIMARY KEY,
  code_verifier text NOT NULL,
  nonce         text NOT NULL,
  purpose       text NOT NULL CHECK (purpose IN ('login','link')),
  link_user_id  uuid REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);

CREATE TABLE wallets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id),
  store_id      uuid NOT NULL REFERENCES stores(id),
  currency      text NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
  balance       bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),
  version       bigint NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, store_id)
);

CREATE TABLE cards (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id     uuid NOT NULL REFERENCES wallets(id),
  public_code   text NOT NULL UNIQUE,   -- ngẫu nhiên, không tuần tự: LC + 8 ký tự
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','locked','replaced')),
  issued_at     timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  status_reason text
);
-- Mỗi wallet tối đa một thẻ đang dùng (active hoặc locked).
CREATE UNIQUE INDEX cards_one_current ON cards(wallet_id) WHERE status IN ('active','locked');

CREATE TABLE qr_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id       uuid NOT NULL REFERENCES cards(id),
  token_hash    text NOT NULL UNIQUE,
  short_code_hash text NOT NULL,         -- mã 6 số hiển thị dưới QR, dùng cho nhập tay
  purpose       text NOT NULL DEFAULT 'checkout',
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  consumed_at   timestamptz
);
CREATE INDEX ON qr_sessions(card_id, created_at);

CREATE TABLE checkout_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES stores(id),
  staff_id      uuid NOT NULL REFERENCES users(id),
  card_id       uuid NOT NULL REFERENCES cards(id),
  qr_session_id uuid REFERENCES qr_sessions(id),
  method        text NOT NULL CHECK (method IN ('qr','manual','manual_verified')),
  -- debit_allowed: chỉ true khi đã xác minh khách (QR hoặc mã 6 số).
  debit_allowed boolean NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  consumed_at   timestamptz
);

CREATE TABLE topup_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wallet_id     uuid NOT NULL REFERENCES wallets(id),
  amount        bigint NOT NULL CHECK (amount > 0),
  method        text NOT NULL DEFAULT 'counter',
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled','expired')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  confirmed_tx_id uuid
);
CREATE INDEX ON topup_requests(wallet_id, status);

CREATE SEQUENCE tx_code_seq START 1001;

CREATE TABLE transactions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code             text NOT NULL UNIQUE,
  wallet_id        uuid NOT NULL REFERENCES wallets(id),
  card_id          uuid REFERENCES cards(id),
  store_id         uuid NOT NULL REFERENCES stores(id),
  actor_user_id    uuid NOT NULL REFERENCES users(id),
  kind             text NOT NULL CHECK (kind IN ('TOPUP','DEBIT','REFUND')),
  amount           bigint NOT NULL CHECK (amount > 0),
  balance_before   bigint NOT NULL CHECK (balance_before >= 0),
  balance_after    bigint NOT NULL CHECK (balance_after >= 0),
  status           text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted')),
  idempotency_key  text NOT NULL,
  request_hash     text NOT NULL,
  payment_method   text CHECK (payment_method IN ('cash','bank_transfer_verified')),
  external_reference text,
  note             text,
  original_tx_id   uuid REFERENCES transactions(id),
  reason           text,
  topup_request_id uuid REFERENCES topup_requests(id),
  checkout_id      uuid REFERENCES checkout_sessions(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (actor_user_id, idempotency_key),
  CHECK (
    (kind = 'DEBIT'  AND balance_after = balance_before - amount) OR
    (kind IN ('TOPUP','REFUND') AND balance_after = balance_before + amount)
  ),
  CHECK (kind <> 'REFUND' OR (original_tx_id IS NOT NULL AND reason IS NOT NULL)),
  CHECK (kind <> 'TOPUP' OR payment_method IS NOT NULL)
);
-- MVP: hoàn toàn phần, mỗi giao dịch gốc chỉ hoàn một lần.
CREATE UNIQUE INDEX tx_one_refund_per_original ON transactions(original_tx_id) WHERE kind = 'REFUND';
CREATE UNIQUE INDEX tx_one_per_topup_request ON transactions(topup_request_id) WHERE topup_request_id IS NOT NULL;
CREATE UNIQUE INDEX tx_one_per_checkout ON transactions(checkout_id) WHERE checkout_id IS NOT NULL;
CREATE INDEX ON transactions(store_id, created_at DESC);
CREATE INDEX ON transactions(wallet_id, created_at DESC);

CREATE TABLE ledger_entries (
  id             bigserial PRIMARY KEY,
  transaction_id uuid NOT NULL REFERENCES transactions(id),
  wallet_id      uuid NOT NULL REFERENCES wallets(id),
  signed_delta   bigint NOT NULL CHECK (signed_delta <> 0),
  currency       text NOT NULL DEFAULT 'VND',
  effective_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON ledger_entries(transaction_id);
CREATE INDEX ON ledger_entries(wallet_id, effective_at);
CREATE INDEX ON ledger_entries(effective_at);

CREATE TABLE audit_events (
  id            bigserial PRIMARY KEY,
  store_id      uuid REFERENCES stores(id),
  actor_user_id uuid REFERENCES users(id),
  action        text NOT NULL,
  target_type   text,
  target_id     text,
  request_id    text,
  ip            text,
  metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_events(store_id, created_at DESC);

-- Sổ cái chỉ được ghi thêm: chặn UPDATE/DELETE ở tầng DB.
CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % is append-only', TG_TABLE_NAME;
END $$;
CREATE TRIGGER transactions_append_only BEFORE UPDATE OR DELETE ON transactions
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_append_only BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
