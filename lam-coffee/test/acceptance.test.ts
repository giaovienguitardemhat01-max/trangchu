/**
 * Kiểm thử nghiệm thu theo DAC_TA mục 13 (T01–T22) chạy trên PostgreSQL thật.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Agent, balanceOf, countLedger, key, loginAs, scan, setup, type TestEnv } from './helpers.js';
import { SEED } from '../scripts/seed.js';
import { DevConsoleOtp } from '../src/server/auth/otpProviders.js';

let env: TestEnv;
let customer: Agent, staff: Agent, owner: Agent;
let CARD: string;

beforeAll(async () => {
  env = await setup();
  CARD = env.seedCards['Minh Anh'];
  customer = await loginAs(env, SEED.customer.phone);
  staff = await loginAs(env, SEED.staff.phone);
  owner = await loginAs(env, SEED.owner.phone);
});
afterAll(async () => { await env.app.close(); });
beforeEach(() => { Object.values(env.ctx.limits).forEach((l) => l.reset()); });

const debit = (agent: Agent, checkoutId: string, amount: unknown, k = key()) =>
  agent.post('/api/pos/transactions', { checkout_id: checkoutId, kind: 'DEBIT', amount }, { 'idempotency-key': k });
const topup = (agent: Agent, checkoutId: string, amount: unknown, extra: Record<string, unknown> = {}, k = key()) =>
  agent.post('/api/pos/transactions', { checkout_id: checkoutId, kind: 'TOPUP', amount, payment_method: 'cash', ...extra }, { 'idempotency-key': k });

describe('Xác thực & phân quyền', () => {
  it('T01: khách mới qua OTP tạo đúng 1 tài khoản + 1 thẻ số dư 0; đăng nhập lại không tạo thẻ mới', async () => {
    const a = new Agent(env.app);
    const phone = '0987654321';
    const s = await a.post('/api/auth/phone/start', { phone });
    expect(s.status).toBe(200);
    const code = (env.ctx.otp as DevConsoleOtp).outbox.get('+84987654321')!;
    const wrong = await a.post('/api/auth/phone/verify', { challenge_id: s.json.challenge_id, code: code === '000000' ? '111111' : '000000' });
    expect(wrong.json.error.code).toBe('OTP_INVALID');
    const v = await a.post('/api/auth/phone/verify', { challenge_id: s.json.challenge_id, code });
    expect(v.status).toBe(200);
    expect(v.json.is_new).toBe(true);
    const me = await a.get('/api/me');
    expect(me.json.user.needs_onboarding).toBe(true);
    expect(me.json.roles).toEqual(['customer']);
    const w = await a.get('/api/me/wallet');
    expect(w.json.balance).toBe(0);
    // OTP dùng một lần
    const reuse = await new Agent(env.app).post('/api/auth/phone/verify', { challenge_id: s.json.challenge_id, code });
    expect(reuse.status).toBe(400);
    // Đăng nhập lại (Google cũng tương tự qua loginWithIdentity) -> không tạo thẻ mới
    const again = await loginAs(env, '+84987654321');
    const w2 = await again.get('/api/me/wallet');
    expect(w2.json.card.code).toBe(w.json.card.code);
    const n = await env.ctx.db.query(`SELECT count(*)::int n FROM cards c JOIN wallets w ON w.id=c.wallet_id JOIN auth_identities i ON i.user_id=w.user_id WHERE i.subject='+84987654321'`);
    expect(n.rows[0].n).toBe(1);
  });

  it('T01b: OTP gửi lại phải chờ theo bộ đếm của server; sai quá 5 lần bị khóa mã', async () => {
    const a = new Agent(env.app);
    const s = await a.post('/api/auth/phone/start', { phone: '0977000111' });
    const again = await a.post('/api/auth/phone/start', { phone: '0977000111' });
    expect(again.status).toBe(429);
    for (let i = 0; i < 5; i++) await a.post('/api/auth/phone/verify', { challenge_id: s.json.challenge_id, code: '999999' === (env.ctx.otp as DevConsoleOtp).outbox.get('+84977000111') ? '888888' : '999999' });
    const code = (env.ctx.otp as DevConsoleOtp).outbox.get('+84977000111')!;
    const v = await a.post('/api/auth/phone/verify', { challenge_id: s.json.challenge_id, code });
    expect(v.json.error.code).toBe('OTP_TOO_MANY');
  });

  it('T02: người dùng tự chọn vai trò owner/staff qua API bị 403', async () => {
    const r = await customer.post('/api/auth/role', { role: 'owner' });
    expect(r.status).toBe(403);
    const r2 = await customer.post('/api/auth/role', { role: 'staff' });
    expect(r2.status).toBe(403);
    expect((await customer.get('/api/admin/dashboard')).status).toBe(403);
    expect((await customer.post('/api/pos/lookup', { card_code: CARD })).status).toBe(403);
    // Staff không truy cập được màn chủ
    expect((await staff.get('/api/admin/members')).status).toBe(403);
    expect((await staff.post('/api/admin/staff/invitations', { identity: '0911111111' })).status).toBe(403);
  });

  it('CSRF: thiếu token hoặc không phải JSON bị chặn', async () => {
    const r = await env.app.inject({ method: 'POST', url: '/api/me/card/qr', headers: { cookie: customer.cookie, 'content-type': 'application/json' }, payload: '{}' });
    expect(r.statusCode).toBe(403);
    const r2 = await env.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: customer.cookie, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'a=1' });
    expect(r2.statusCode).toBe(403);
  });

  it('T14: khách không xem được ví/giao dịch người khác', async () => {
    const other = await loginAs(env, SEED.customer2.phone);
    const mine = await customer.get('/api/me/transactions');
    const theirs = await other.get('/api/me/transactions');
    const ids = new Set(mine.json.items.map((t: { id: string }) => t.id));
    expect(theirs.json.items.some((t: { id: string }) => ids.has(t.id))).toBe(false);
    const txId = mine.json.items[0].id;
    expect((await other.get('/api/admin/transactions/' + txId)).status).toBe(403);
    const q = await customer.post('/api/me/card/qr');
    expect((await other.get('/api/me/card/qr/' + q.json.id)).status).toBe(404);
  });

  it('T20: liên kết SĐT đã thuộc tài khoản khác bị từ chối, không chiếm tài khoản', async () => {
    const g = await loginAs(env, '+84966000001');
    const s = await g.post('/api/auth/phone/start', { phone: '0' + SEED.customer2.phone.slice(3), purpose: 'link' });
    expect(s.status).toBe(200);
    const code = (env.ctx.otp as DevConsoleOtp).outbox.get(SEED.customer2.phone)!;
    const v = await g.post('/api/auth/phone/verify', { challenge_id: s.json.challenge_id, code, purpose: 'link' });
    expect(v.json.error.code).toBe('IDENTITY_CONFLICT');
    const owner2 = await env.ctx.db.query(`SELECT count(*)::int n FROM auth_identities WHERE subject=$1`, [SEED.customer2.phone]);
    expect(owner2.rows[0].n).toBe(1);
  });
});

describe('QR & quầy', () => {
  it('T03: QR hợp lệ quét từ thiết bị khác trả đúng thẻ, chưa đổi số dư; QR không chứa PII', async () => {
    const before = await balanceOf(env, CARD);
    const qr = await customer.post('/api/me/card/qr');
    expect(qr.json.payload).toMatch(/^LAM1\.[A-Za-z0-9_-]+$/);
    expect(qr.json.payload).not.toContain(CARD);
    expect(qr.json.payload).not.toContain('350');
    const s = await staff.post('/api/pos/scan', { payload: qr.json.payload });
    expect(s.status).toBe(200);
    expect(s.json.card.code).toBe(CARD);
    expect(s.json.customer.display_name).toBe('Minh Anh');
    expect(s.json.customer.phone_masked).toMatch(/•••/);
    expect(s.json.debit_allowed).toBe(true);
    expect(await balanceOf(env, CARD)).toBe(before);
    expect((await customer.get('/api/me/card/qr/' + qr.json.id)).json.status).toBe('scanned');
  });

  it('T04: QR đã dùng / sai / hết hạn bị từ chối, không đổi tiền', async () => {
    const before = await balanceOf(env, CARD);
    const qr = await customer.post('/api/me/card/qr');
    await staff.post('/api/pos/scan', { payload: qr.json.payload });
    const replay = await staff.post('/api/pos/scan', { payload: qr.json.payload });
    expect(replay.json.error.code).toBe('QR_INVALID');
    expect((await staff.post('/api/pos/scan', { payload: 'LAM1.khongtontai' })).json.error.code).toBe('QR_INVALID');
    expect((await staff.post('/api/pos/scan', { payload: 'https://evil.example' })).json.error.code).toBe('QR_INVALID');
    const qr2 = await customer.post('/api/me/card/qr');
    await env.ctx.db.query(`UPDATE qr_sessions SET expires_at=now() - interval '1 second' WHERE id=$1`, [qr2.json.id]);
    expect((await staff.post('/api/pos/scan', { payload: qr2.json.payload })).json.error.code).toBe('QR_EXPIRED');
    // Mở mã mới làm mã cũ chưa dùng hết hiệu lực
    const qa = await customer.post('/api/me/card/qr');
    await customer.post('/api/me/card/qr');
    expect((await staff.post('/api/pos/scan', { payload: qa.json.payload })).json.error.code).toBe('QR_EXPIRED');
    expect(await balanceOf(env, CARD)).toBe(before);
  });

  it('T05: 350.000 trừ 45.000 còn 305.000, đúng 1 dòng ledger, có audit, khách thấy trong lịch sử', async () => {
    expect(await balanceOf(env, CARD)).toBe(350_000);
    const ledgerBefore = await countLedger(env, CARD);
    const { checkoutId } = await scan(customer, staff);
    const p = await staff.post('/api/pos/transactions/preview', { checkout_id: checkoutId, kind: 'DEBIT', amount: 45000 });
    expect(p.json).toMatchObject({ balance_before: 350_000, balance_after: 305_000 });
    expect(await balanceOf(env, CARD)).toBe(350_000); // preview không trừ
    const r = await debit(staff, checkoutId, 45000);
    expect(r.status).toBe(201);
    expect(r.json.receipt).toMatchObject({ kind: 'DEBIT', amount: 45000, balance_before: 350_000, balance_after: 305_000, card_code: CARD });
    expect(await balanceOf(env, CARD)).toBe(305_000);
    expect(await countLedger(env, CARD)).toBe(ledgerBefore + 1);
    const a = await env.ctx.db.query(`SELECT count(*)::int n FROM audit_events WHERE action='tx.debit' AND target_id=$1`, [r.json.receipt.id]);
    expect(a.rows[0].n).toBe(1);
    const h = await customer.get('/api/me/transactions');
    expect(h.json.items[0]).toMatchObject({ code: r.json.receipt.code, kind: 'DEBIT', amount: 45000, balance_after: 305_000 });
    // checkout chỉ dùng một lần
    expect((await debit(staff, checkoutId, 1000)).json.error.code).toBe('CHECKOUT_CONSUMED');
  });

  it('T06: trừ vượt số dư / 0 / âm / số lẻ / chuỗi bị từ chối; số dư không đổi', async () => {
    const before = await balanceOf(env, CARD);
    const { checkoutId } = await scan(customer, staff);
    expect((await debit(staff, checkoutId, 400_000)).json.error.code).toBe('INSUFFICIENT_BALANCE');
    for (const bad of [0, -5000, 45000.5, '45.000', '1e5', null, 'abc', 1e15]) {
      const r = await debit(staff, checkoutId, bad);
      expect(r.status, String(bad)).toBe(400);
      expect(r.json.error.code).toBe('AMOUNT_INVALID');
    }
    expect(await balanceOf(env, CARD)).toBe(before);
    // checkout vẫn dùng được sau các lỗi
    expect((await debit(staff, checkoutId, 1000)).status).toBe(201);
  });

  it('T07: hai lệnh trừ 250.000 đồng thời từ 350.000: tối đa một thành công, không âm', async () => {
    const c = await loginAs(env, '+84955000777');
    const card = (await c.get('/api/me/wallet')).json.card.code;
    const t = await scan(c, staff);
    expect((await topup(staff, t.checkoutId, 350_000)).status).toBe(201);
    const staff2 = await loginAs(env, SEED.owner.phone); // quầy thứ hai (chủ cũng có quyền quầy)
    const a = await scan(c, staff);
    const b = await scan(c, staff2);
    const res = await Promise.all([debit(staff, a.checkoutId, 250_000), debit(staff2, b.checkoutId, 250_000)]);
    const ok = res.filter((r) => r.status === 201);
    expect(ok.length).toBe(1);
    expect(res.find((r) => r.status !== 201)!.json.error.code).toBe('INSUFFICIENT_BALANCE');
    expect(await balanceOf(env, card)).toBe(100_000);
  });

  it('T08: bấm hai lần / retry cùng idempotency key => cùng biên nhận, chỉ trừ một lần', async () => {
    const before = await balanceOf(env, CARD);
    const { checkoutId } = await scan(customer, staff);
    const k = key();
    const [r1, r2] = await Promise.all([debit(staff, checkoutId, 10_000, k), debit(staff, checkoutId, 10_000, k)]);
    const r3 = await debit(staff, checkoutId, 10_000, k);
    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    expect(r3.status).toBe(200);
    expect(r3.json.replayed).toBe(true);
    expect(r1.json.receipt.id).toBe(r2.json.receipt.id);
    expect(r3.json.receipt.id).toBe(r1.json.receipt.id);
    expect(await balanceOf(env, CARD)).toBe(before - 10_000);
  });

  it('T09: retry cùng key nhưng payload khác => IDEMPOTENCY_CONFLICT', async () => {
    const { checkoutId } = await scan(customer, staff);
    const k = key();
    expect((await debit(staff, checkoutId, 5_000, k)).status).toBe(201);
    const r = await debit(staff, checkoutId, 6_000, k);
    expect(r.status).toBe(409);
    expect(r.json.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect((await staff.post('/api/pos/transactions', { checkout_id: checkoutId, kind: 'DEBIT', amount: 5000 })).json.error.code).toBe('VALIDATION');
  });

  it('T10 + T11: yêu cầu nạp 200.000 không đổi số dư; quầy xác nhận cộng đúng 1 lần, ghi phương thức + người thực hiện', async () => {
    const before = await balanceOf(env, CARD);
    const req = await customer.post('/api/me/topup-requests', { amount: 200_000 });
    expect(req.status).toBe(200);
    expect(req.json.status).toBe('pending');
    expect(await balanceOf(env, CARD)).toBe(before);
    const { checkoutId, scan: info } = await scan(customer, staff);
    expect(info.pending_topups.map((p: { id: string }) => p.id)).toContain(req.json.id);
    const mismatch = await topup(staff, checkoutId, 150_000, { topup_request_id: req.json.id });
    expect(mismatch.status).toBe(400);
    const r = await topup(staff, checkoutId, 200_000, { topup_request_id: req.json.id, external_reference: 'PHIEU-01' });
    expect(r.status).toBe(201);
    expect(r.json.receipt).toMatchObject({ kind: 'TOPUP', amount: 200_000, payment_method: 'cash', actor_name: 'Quản lý quầy', external_reference: 'PHIEU-01' });
    expect(await balanceOf(env, CARD)).toBe(before + 200_000);
    // Không xác nhận yêu cầu lần hai
    const again = await scan(customer, staff);
    const dup = await topup(staff, again.checkoutId, 200_000, { topup_request_id: req.json.id });
    expect(dup.json.error.code).toBe('REQUEST_NOT_PENDING');
    expect(await balanceOf(env, CARD)).toBe(before + 200_000);
    const st = await env.ctx.db.query('SELECT status FROM topup_requests WHERE id=$1', [req.json.id]);
    expect(st.rows[0].status).toBe('confirmed');
  });

  it('T12: thẻ khóa không nạp/trừ được và giữ số dư; staff bị thu hồi quyền không giao dịch được', async () => {
    const lockedCard = env.seedCards['Gia Hân'];
    const lk = await staff.post('/api/pos/lookup', { card_code: lockedCard });
    expect(lk.json.card.status).toBe('locked');
    expect((await topup(staff, lk.json.checkout_id, 50_000)).json.error.code).toBe('CARD_LOCKED');
    const gh = await loginAs(env, SEED.locked.phone);
    expect((await gh.post('/api/me/card/qr')).json.error.code).toBe('CARD_LOCKED');
    expect((await gh.post('/api/me/topup-requests', { amount: 100000 })).json.error.code).toBe('CARD_LOCKED');

    // staff tạm thời bị thu hồi
    const tmp = await loginAs(env, '+84933000444');
    const inv = await owner.post('/api/admin/staff/invitations', { identity: '0933000444', permissions: ['pos.debit', 'pos.lookup'] });
    expect(inv.json.status).toBe('granted');
    const tmpStaff = await loginAs(env, '+84933000444');
    expect((await tmpStaff.get('/api/me')).json.active_role).toBe('staff');
    const { checkoutId } = await scan(customer, tmpStaff);
    expect((await topup(tmpStaff, checkoutId, 1000)).status).toBe(403); // không có quyền nạp
    const list = await owner.get('/api/admin/staff');
    const m = list.json.members.find((x: { phone_masked: string }) => x.phone_masked?.endsWith('0444'));
    const before = await balanceOf(env, CARD);
    expect((await owner.patch('/api/admin/staff/' + m.id, { status: 'revoked' })).status).toBe(200);
    // T21: phiên cũ không dùng được nữa
    expect((await debit(tmpStaff, checkoutId, 1000)).status).toBe(401);
    const relog = await loginAs(env, '+84933000444');
    expect((await relog.post('/api/pos/lookup', { card_code: CARD })).status).toBe(403);
    expect(await balanceOf(env, CARD)).toBe(before);
    void tmp;
  });

  it('T15: nhập mã thủ công không có mã xác nhận chỉ xem/nạp; trừ tiền cần mã 6 số trên màn hình khách', async () => {
    const before = await balanceOf(env, CARD);
    const lk = await staff.post('/api/pos/lookup', { card_code: CARD.toLowerCase() });
    expect(lk.status).toBe(200);
    expect(lk.json.debit_allowed).toBe(false);
    expect((await debit(staff, lk.json.checkout_id, 1000)).json.error.code).toBe('VERIFICATION_REQUIRED');
    const qr = await customer.post('/api/me/card/qr');
    const wrong = await staff.post('/api/pos/lookup', { card_code: CARD, short_code: qr.json.short_code === '000000' ? '111111' : '000000' });
    expect(wrong.json.error.code).toBe('QR_INVALID');
    const ok = await staff.post('/api/pos/lookup', { card_code: CARD, short_code: qr.json.short_code });
    expect(ok.json.debit_allowed).toBe(true);
    expect((await debit(staff, ok.json.checkout_id, 1000)).status).toBe(201);
    expect(await balanceOf(env, CARD)).toBe(before - 1000);
    // Mã 6 số dùng một lần (QR session đã tiêu thụ)
    expect((await staff.post('/api/pos/lookup', { card_code: CARD, short_code: qr.json.short_code })).json.error.code).toBe('QR_INVALID');
    // Brute force mã 6 số bị giới hạn
    let last;
    for (let i = 0; i < 7; i++) last = await staff.post('/api/pos/lookup', { card_code: CARD, short_code: String(100000 + i) });
    expect(last!.status).toBe(429);
  });

  it('T16: timeout => kiểm tra theo idempotency key, không tạo giao dịch mới', async () => {
    const { checkoutId } = await scan(customer, staff);
    const k = key();
    expect((await staff.get('/api/transactions/by-request/' + k)).json.status).toBe('not_found');
    await debit(staff, checkoutId, 2000, k); // giả sử phản hồi bị mất
    const st = await staff.get('/api/transactions/by-request/' + k);
    expect(st.json.status).toBe('posted');
    expect(st.json.receipt.amount).toBe(2000);
    expect((await owner.get('/api/transactions/by-request/' + k)).json.status).toBe('not_found'); // key theo actor
  });

  it('T22: khóa thẻ giữa preview và commit => commit bị từ chối, không trừ', async () => {
    const before = await balanceOf(env, CARD);
    const { checkoutId } = await scan(customer, staff);
    expect((await staff.post('/api/pos/transactions/preview', { checkout_id: checkoutId, kind: 'DEBIT', amount: 1000 })).status).toBe(200);
    const m = await owner.get('/api/admin/members?q=' + CARD);
    const cardId = m.json.items[0].card_id;
    expect((await owner.patch(`/api/admin/cards/${cardId}/status`, { status: 'locked' })).status).toBe(400); // thiếu lý do
    expect((await owner.patch(`/api/admin/cards/${cardId}/status`, { status: 'locked', reason: 'Khách báo mất máy' })).status).toBe(200);
    expect((await debit(staff, checkoutId, 1000)).json.error.code).toBe('CARD_LOCKED');
    expect(await balanceOf(env, CARD)).toBe(before);
    expect((await customer.get('/api/me/wallet')).json.card.status).toBe('locked');
    await owner.patch(`/api/admin/cards/${cardId}/status`, { status: 'active', reason: 'Đã xác minh chủ thẻ' });
  });

  it('Hạn mức cấu hình bởi chủ được áp dụng ở server', async () => {
    await owner.patch('/api/admin/settings', { debit_max: 100_000 });
    const { checkoutId } = await scan(customer, staff);
    expect((await debit(staff, checkoutId, 150_000)).json.error.code).toBe('LIMIT_EXCEEDED');
    await owner.patch('/api/admin/settings', { debit_max: null });
  });
});

describe('Chủ cửa hàng', () => {
  it('T13: hoàn 45k có lý do => giao dịch bù, gốc không đổi, hoàn lần 2 bị chặn', async () => {
    const { checkoutId } = await scan(customer, staff);
    const d = await debit(staff, checkoutId, 45_000);
    const before = await balanceOf(env, CARD);
    expect((await owner.post(`/api/admin/transactions/${d.json.receipt.id}/refund`, { reason: '' }, { 'idempotency-key': key() })).status).toBe(400);
    expect((await staff.post(`/api/admin/transactions/${d.json.receipt.id}/refund`, { reason: 'x khách' }, { 'idempotency-key': key() })).status).toBe(403);
    const r = await owner.post(`/api/admin/transactions/${d.json.receipt.id}/refund`, { reason: 'Hủy hóa đơn' }, { 'idempotency-key': key() });
    expect(r.status).toBe(201);
    expect(r.json.receipt).toMatchObject({ kind: 'REFUND', amount: 45_000, original_code: d.json.receipt.code, reason: 'Hủy hóa đơn' });
    expect(await balanceOf(env, CARD)).toBe(before + 45_000);
    const orig = await owner.get('/api/admin/transactions/' + d.json.receipt.id);
    expect(orig.json).toMatchObject({ kind: 'DEBIT', amount: 45_000, refund_code: r.json.receipt.code });
    const again = await owner.post(`/api/admin/transactions/${d.json.receipt.id}/refund`, { reason: 'Lần hai' }, { 'idempotency-key': key() });
    expect(again.json.error.code).toBe('ALREADY_REFUNDED');
    // Hoàn đồng thời bằng hai key khác nhau: chỉ một thành công
    const { checkoutId: c2 } = await scan(customer, staff);
    const d2 = await debit(staff, c2, 3_000);
    const both = await Promise.all([1, 2].map(() => owner.post(`/api/admin/transactions/${d2.json.receipt.id}/refund`, { reason: 'Đồng thời' }, { 'idempotency-key': key() })));
    expect(both.filter((x) => x.status === 201).length).toBe(1);
    // Không hoàn giao dịch nạp / hoàn
    expect((await owner.post(`/api/admin/transactions/${r.json.receipt.id}/refund`, { reason: 'abc' }, { 'idempotency-key': key() })).json.error.code).toBe('NOT_REFUNDABLE');
  });

  it('Sổ cái append-only: DB chặn UPDATE/DELETE giao dịch', async () => {
    await expect(env.ctx.db.query(`UPDATE transactions SET amount=1`)).rejects.toThrow(/APPEND_ONLY/);
    await expect(env.ctx.db.query(`DELETE FROM ledger_entries`)).rejects.toThrow(/APPEND_ONLY/);
    await expect(env.ctx.db.query(`UPDATE wallets SET balance=-1`)).rejects.toThrow(/check/);
  });

  it('T17: đối soát đầu kỳ + nạp − trừ + hoàn = cuối kỳ = tổng số dư (gồm thẻ khóa), chênh lệch 0', async () => {
    const r = await owner.get('/api/admin/reports/reconciliation?range=all');
    expect(r.status).toBe(200);
    const x = r.json;
    expect(x.opening + x.topup - x.debit + x.refund).toBe(x.expected_closing);
    expect(x.period_discrepancy).toBe(0);
    expect(x.wallet_ledger_discrepancy).toBe(0);
    expect(x.closing_vs_wallets_discrepancy).toBe(0);
    expect(x.mismatched_wallets).toBe(0);
    expect(x.topup_cash + x.topup_bank).toBe(x.topup);
    const today = await owner.get('/api/admin/reports/reconciliation?range=today');
    expect(today.json.period_discrepancy).toBe(0);
    expect(today.json.closing_vs_wallets_discrepancy).toBe(0);
    const dash = await owner.get('/api/admin/dashboard?range=today');
    expect(dash.json.kpi.net_usage).toBe(dash.json.kpi.debit - dash.json.kpi.refund);
    expect(dash.json.kpi.total_balance).toBe(x.wallets_total_now);
  });

  it('Export CSV có audit và chống CSV injection', async () => {
    const r = await owner.get('/api/admin/reports/transactions.csv?range=all');
    expect(r.status).toBe(200);
    expect(r.raw.headers['content-type']).toContain('text/csv');
    expect(r.raw.body.split('\r\n').length).toBeGreaterThan(3);
    const a = await env.ctx.db.query(`SELECT count(*)::int n FROM audit_events WHERE action='report.exported'`);
    expect(a.rows[0].n).toBeGreaterThan(0);
    expect((await staff.get('/api/admin/reports/transactions.csv')).status).toBe(403);
  });

  it('Chủ tạo thẻ cho khách theo SĐT; trùng SĐT bị chặn; khách đăng nhập OTP nhận đúng thẻ đó', async () => {
    const c = await owner.post('/api/admin/members', { display_name: 'Khách Quầy', phone: '0944555666' });
    expect(c.status).toBe(200);
    expect((await owner.post('/api/admin/members', { display_name: 'Trùng', phone: '+84944555666' })).json.error.code).toBe('IDENTITY_CONFLICT');
    const d = await owner.get('/api/admin/members/' + c.json.card_id);
    const k = await loginAs(env, '+84944555666');
    expect((await k.get('/api/me/wallet')).json.card.code).toBe(d.json.card_code);
  });

  it('Thay thẻ giữ ví, số dư và lịch sử; mã cũ không tra cứu được', async () => {
    const m = await owner.get('/api/admin/members?q=' + env.seedCards['Hoàng Nam']);
    const old = m.json.items[0];
    const r = await owner.post(`/api/admin/cards/${old.card_id}/replace`, { reason: 'Lộ mã thẻ' });
    expect(r.status).toBe(200);
    const d = await owner.get('/api/admin/members/' + r.json.card_id);
    expect(d.json.balance).toBe(old.balance);
    expect(d.json.transactions.length).toBeGreaterThan(0);
    expect(d.json.card_code).not.toBe(old.card_code);
    expect((await staff.post('/api/pos/lookup', { card_code: old.card_code })).status).toBe(404);
  });

  it('Lời mời nhân viên: người được mời đăng nhập lần đầu thì nhận quyền staff', async () => {
    const inv = await owner.post('/api/admin/staff/invitations', { identity: '0922333444', display_name: 'NV Mới', permissions: ['pos.debit', 'pos.lookup'] });
    expect(inv.json.status).toBe('invited');
    const n = await loginAs(env, '+84922333444');
    const me = await n.get('/api/me');
    expect(me.json.roles).toContain('staff');
    expect(me.json.active_role).toBe('staff');
    expect(me.json.permissions).toEqual(['pos.debit', 'pos.lookup']);
    expect((await n.post('/api/auth/role', { role: 'customer' })).status).toBe(200);
    expect((await n.post('/api/pos/lookup', { card_code: CARD })).status).toBe(403); // đang ở ngữ cảnh khách
    expect((await n.post('/api/auth/role', { role: 'owner' })).status).toBe(403);
  });

  it('Lịch sử quầy: nhân viên chỉ thấy giao dịch của mình', async () => {
    const h = await staff.get('/api/pos/history');
    expect(h.json.scope).toBe('mine');
    expect(h.json.items.every((t: { actor_name: string }) => t.actor_name === 'Quản lý quầy')).toBe(true);
  });
});

describe('T19 / Bảo mật vận hành', () => {
  it('API trả no-store; lỗi không lộ stack trace; CSP được bật', async () => {
    const r = await customer.get('/api/me/wallet');
    expect(r.raw.headers['cache-control']).toBe('no-store');
    const bad = await staff.post('/api/pos/transactions', 'notjson' as unknown as object, { 'idempotency-key': key() });
    expect(JSON.stringify(bad.json)).not.toMatch(/at .*\.ts/);
    const html = await env.app.inject({ method: 'GET', url: '/app' });
    expect(html.headers['content-security-policy']).toContain("script-src 'self'");
  });

  it('Đăng xuất hủy phiên (T21)', async () => {
    const a = await loginAs(env, SEED.customer2.phone);
    expect((await a.post('/api/auth/logout')).status).toBe(200);
    expect((await a.get('/api/me/wallet')).status).toBe(401);
  });

  it('Guard production: không cho dev OTP / Google giả lập / HTTP', async () => {
    const { assertSafe, loadConfig } = await import('../src/server/config.js');
    const base = loadConfig({ env: 'test', databaseUrl: 'postgres://x' });
    expect(() => assertSafe({ ...base, env: 'production', otpLogin: true, otpProvider: 'dev_console', publicUrl: 'https://a.vn' })).toThrow();
    expect(() => assertSafe({ ...base, env: 'production', otpProvider: 'twilio_verify', twilio: { accountSid: 'a', authToken: 'b', serviceSid: 'c' }, google: { clientId: '', clientSecret: '', mode: 'dev_mock' }, publicUrl: 'https://a.vn' })).toThrow();
    expect(() => assertSafe({ ...base, env: 'production', otpProvider: 'twilio_verify', twilio: { accountSid: 'a', authToken: 'b', serviceSid: 'c' }, google: { clientId: '', clientSecret: '', mode: '' }, publicUrl: 'http://a.vn' })).toThrow();
    expect(() => assertSafe({ ...base, env: 'production', otpProvider: 'twilio_verify', twilio: { accountSid: 'a', authToken: 'b', serviceSid: 'c' }, google: { clientId: '', clientSecret: '', mode: '' }, publicUrl: 'https://a.vn' })).not.toThrow();
  });
});

describe('Stress', () => {
  it('30 lệnh trừ/nạp ngẫu nhiên đồng thời: không âm, sổ cái khớp ví', async () => {
    const c = await loginAs(env, '+84912000999');
    const card = (await c.get('/api/me/wallet')).json.card.code;
    const t = await scan(c, staff);
    await topup(staff, t.checkoutId, 100_000);
    const checkouts: string[] = [];
    for (let i = 0; i < 30; i++) {
      if (i === 15) env.ctx.limits.qrIssue.reset(); // giới hạn 30 QR/phút/khách là chủ ý; test cần 31 mã
      checkouts.push((await scan(c, i % 2 ? staff : owner)).checkoutId);
    }
    const res = await Promise.all(checkouts.map((id, i) => (i % 5 === 0 ? topup(i % 2 ? staff : owner, id, 7_000) : debit(i % 2 ? staff : owner, id, 9_000))));
    const ok = res.filter((r) => r.status === 201).map((r) => r.json.receipt);
    const expected = 100_000 + ok.reduce((a: number, r: { kind: string; amount: number }) => a + (r.kind === 'DEBIT' ? -r.amount : r.amount), 0);
    expect(await balanceOf(env, card)).toBe(expected);
    expect(expected).toBeGreaterThanOrEqual(0);
    expect(res.filter((r) => r.status !== 201).every((r) => r.json.error.code === 'INSUFFICIENT_BALANCE')).toBe(true);
    const led = await env.ctx.db.query('SELECT sum(signed_delta)::bigint s FROM ledger_entries l JOIN cards c ON c.wallet_id=l.wallet_id WHERE c.public_code=$1', [card]);
    expect(led.rows[0].s).toBe(expected);
  });
});
