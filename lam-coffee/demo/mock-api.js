// API GIẢ LẬP cho bản demo tĩnh (Vercel/static hosting). Chạy hoàn toàn trong trình duyệt,
// dữ liệu lưu localStorage của chính máy đó. KHÔNG dùng cho tiền thật. Quy tắc nghiệp vụ mô phỏng
// theo server thật (src/server/services/*) để duyệt giao diện và quy trình.
import QRCode from 'qrcode';

const KEY = 'lam-demo-v5';
const TZ = 'Asia/Ho_Chi_Minh';
const QR_TTL = 120;
const MSG = {
  INSUFFICIENT_BALANCE: [409, 'Số dư không đủ để thanh toán.'], CARD_LOCKED: [409, 'Thẻ đang bị khóa. Không thể giao dịch.'],
  QR_EXPIRED: [410, 'Mã QR đã hết hạn. Nhờ khách mở mã mới.'], QR_INVALID: [400, 'Mã QR không thuộc hệ thống LAM hoặc đã được sử dụng.'],
  VOUCHER_INVALID: [409, 'Voucher không dùng được.'], MENU_CHANGED: [409, 'Menu vừa thay đổi. Tải lại menu rồi chọn lại.'], CHECKOUT_CONSUMED: [409, 'Phiên quét này đã được dùng. Vui lòng quét lại mã của khách.'], CHECKOUT_EXPIRED: [410, 'Phiên quét đã hết hạn. Vui lòng quét lại mã của khách.'],
  AMOUNT_INVALID: [400, 'Số tiền không hợp lệ. Nhập số nguyên dương (VNĐ).'], FORBIDDEN: [403, 'Bạn không có quyền thực hiện thao tác này.'],
  IDEMPOTENCY_CONFLICT: [409, 'Mã yêu cầu đã dùng cho một giao dịch khác.'], AUTH_REQUIRED: [401, 'Vui lòng đăng nhập.'], AUTH_INVALID: [401, 'Số điện thoại hoặc mật khẩu không đúng.'], PASSWORD_CHANGE_REQUIRED: [403, 'Vui lòng đổi mật khẩu trước khi tiếp tục.'], NOT_FOUND: [404, 'Không tìm thấy dữ liệu.'],
  VALIDATION: [400, 'Dữ liệu không hợp lệ.'], RATE_LIMITED: [429, 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.'], OTP_INVALID: [400, 'Mã OTP không đúng.'],
  OTP_EXPIRED: [410, 'Mã OTP đã hết hạn. Vui lòng gửi lại mã.'], IDENTITY_CONFLICT: [409, 'Phương thức đăng nhập này đã gắn với tài khoản khác. Vui lòng liên hệ quầy.'],
  ALREADY_REFUNDED: [409, 'Giao dịch này đã được hoàn tiền.'], NOT_REFUNDABLE: [400, 'Chỉ hoàn được giao dịch trừ tiền đã thành công.'],
  VERIFICATION_REQUIRED: [403, 'Cần mã xác nhận 6 số trên màn hình QR của khách để trừ tiền.'], LIMIT_EXCEEDED: [400, 'Số tiền vượt hạn mức đã cấu hình.'],
  REQUEST_NOT_PENDING: [409, 'Yêu cầu nạp không còn ở trạng thái chờ.'], NOT_CONFIGURED: [501, 'Tính năng không có trong bản demo.'],
};
class E extends Error { constructor(code, msg) { super(msg || MSG[code][1]); this.code = code; this.status = MSG[code][0]; } }
const fail = (c, m) => { throw new E(c, m); };

const uid = () => crypto.randomUUID();
const rnd = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; };
const token = () => btoa(String.fromCharCode(...rnd(18))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const six = () => String(new Uint32Array(rnd(4).buffer)[0] % 1_000_000).padStart(6, '0');
const AL = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const cardCode = () => 'LC' + Array.from(rnd(8), (b) => AL[b % AL.length]).join('');
const now = () => new Date().toISOString();
const localDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(d));
const maskPhone = (p) => (p ? '0' + p.slice(3, 5) + '•••' + p.slice(-4) : null);
const maskEmail = (e) => { if (!e) return null; const [u, d] = e.split('@'); return (u.length <= 2 ? u[0] + '•' : u.slice(0, 2) + '•••') + '@' + d; };
const PERMS_ALL = ['pos.debit', 'pos.topup', 'pos.lookup', 'pos.member_create', 'pos.history_all'];

function normPhone(v) {
  let s = String(v || '').replace(/[\s.\-()]/g, '');
  if (s.startsWith('+84')) s = s.slice(3); else if (s.startsWith('84') && s.length === 11) s = s.slice(2); else if (s.startsWith('0')) s = s.slice(1);
  if (!/^[35789]\d{8}$/.test(s)) fail('VALIDATION', 'Số điện thoại không hợp lệ.');
  return '+84' + s;
}
function parseAmount(v) {
  let n;
  if (typeof v === 'number') n = v; else if (typeof v === 'string' && /^\d{1,12}$/.test(v.trim())) n = Number(v); else fail('AMOUNT_INVALID');
  if (!Number.isSafeInteger(n) || n <= 0 || n > 100_000_000) fail('AMOUNT_INVALID');
  return n;
}

// ---------------- Trạng thái ----------------
let D;
function save() { try { localStorage.setItem(KEY, JSON.stringify(D)); } catch { /* bộ nhớ không khả dụng: chỉ giữ trong phiên */ } }
const DEFAULT_MENU = [["Cà Phê Pha Máy", "Đen (Nóng/Đá)", 32000, 100], ["Cà Phê Pha Máy", "Nâu (Nóng/Đá)", 38000, 101], ["Cà Phê Pha Máy", "Phê Xỉu (Nóng/Đá)", 42000, 102], ["Cà Phê Pha Máy", "Cà Phê Muối", 42000, 103], ["Cà Phê Pha Máy", "Cà Phê Dừa", 42000, 104], ["Cà Phê Pha Máy", "Cà Phê Hạnh Nhân Machiato", 49000, 105], ["Trà Sữa", "Olong Nguyên Vị", 49000, 200], ["Trà Sữa", "Olong Nướng", 52000, 201], ["Trà Sữa", "Olong Gạo Rang", 49000, 202], ["Trà Sữa", "Olong Hạnh Nhân Sữa Dừa", 52000, 203], ["Trà Sữa", "Hồng Trà Sữa", 49000, 204], ["Trà Sữa", "Hồng Trà Kem Cheese", 52000, 205], ["Trà Trái Cây", "Trà Quýt Lam's", 55000, 300], ["Trà Trái Cây", "Trà Dứa Dừa", 45000, 301], ["Trà Trái Cây", "Trà Hibicus Hạt Chia", 45000, 302], ["Trà Trái Cây", "Trà Cam Đào Mật Ong", 49000, 303], ["Trà Trái Cây", "Trà Hibicus Vải Hoa Hồng", 49000, 304], ["Trà Trái Cây", "Trà Lựu Mâm Xôi", 49000, 305], ["Trà Trái Cây", "Trà Dưa Lưới", 49000, 306], ["Matcha / Chocolate", "Matcha Latte (Nóng/Đá)", 49000, 400], ["Matcha / Chocolate", "Matcha Coco", 49000, 401], ["Matcha / Chocolate", "Matcha Nước Dừa", 49000, 402], ["Matcha / Chocolate", "Matcha Quýt Vàng", 45000, 403], ["Matcha / Chocolate", "Chocolate (Nóng/Đá)", 49000, 404], ["Matcha / Chocolate", "Chocolate Kem Cheese", 49000, 405], ["Matcha / Chocolate", "Chocolate Kem Dừa Non", 49000, 406], ["Nước Ép Trái Cây", "Nước Cam", 42000, 500], ["Nước Ép Trái Cây", "Nước Thơm", 42000, 501], ["Nước Ép Trái Cây", "Nước Dưa Hấu", 42000, 502], ["Nước Ép Trái Cây", "Dừa Tươi", 49000, 503], ["Nước Ép Trái Cây", "Cam - Dưa Hấu", 45000, 504], ["Nước Ép Trái Cây", "Thơm - Tắc - Hạt Chia", 45000, 505], ["Yogurt", "Yogurt Đá", 39000, 600], ["Yogurt", "Yogurt Hạt Đác", 45000, 601], ["Yogurt", "Yogurt Xoài", 55000, 602], ["Yogurt", "Yogurt Việt Quất", 55000, 603], ["Yogurt", "Yogurt Cam Vàng", 49000, 604], ["Yogurt", "Yogurt Phúc Bồn Tử", 55000, 605], ["Đá Xay", "Matcha Dừa Non", 55000, 700], ["Đá Xay", "Chocomint", 55000, 701], ["Đá Xay", "Kumquat Đào", 42000, 702], ["Sinh Tố", "Sinh Tố Bơ", 49000, 800], ["Sinh Tố", "Sinh Tố Mãng Cầu", 49000, 801], ["Topping", "Trân châu đen", 10000, 900], ["Topping", "Trân châu trắng", 10000, 901], ["Topping", "Trân châu ô long", 10000, 902], ["Topping", "Đào ngâm", 10000, 903], ["Topping", "Vải ngâm", 10000, 904], ["Topping", "Kem muối", 10000, 905], ["Topping", "Kem cheese", 10000, 906], ["Topping", "Ly đá lớn", 2000, 907], ["Topping", "Ly đá nhỏ", 1000, 908], ["Bánh & bánh bao", "Bánh mì que", 19000, 1000], ["Bánh & bánh bao", "Bánh pate chaud", 25000, 1001], ["Bánh & bánh bao", "Bánh cafe bun", 25000, 1002], ["Bánh & bánh bao", "Bánh pizza", 35000, 1003], ["Bánh & bánh bao", "Bánh giò", 25000, 1004], ["Bánh & bánh bao", "Bánh bao gà nấm", 29000, 1005], ["Bánh & bánh bao", "Bánh bao đặc biệt", 29000, 1006], ["Bánh & bánh bao", "Bánh bao siêu đặc biệt", 32000, 1007], ["Bánh & bánh bao", "Bánh bao xá xíu", 22000, 1008], ["Bánh & bánh bao", "Bánh bao lá dứa", 16000, 1009], ["Bánh & bánh bao", "Bánh bao 1 trứng", 22000, 1010], ["Bánh & bánh bao", "Bánh bao 2 trứng", 25000, 1011], ["Bánh & bánh bao", "Bánh bao kim sa", 19000, 1012], ["Ăn vặt", "Khô gà", 18000, 1100], ["Ăn vặt", "Khô bò", 18000, 1101], ["Ăn vặt", "Mít sấy", 27000, 1102], ["Ăn vặt", "Xoài, ổi sấy", 25000, 1103], ["Ăn vặt", "Đậu phộng da cá", 18000, 1104], ["Ăn vặt", "Bắp nếp sấy giòn", 18000, 1105], ["Ăn vặt", "Hạt điều tỏi ớt", 18000, 1106], ["Ăn vặt", "Đậu hà lan sấy", 18000, 1107], ["Ăn vặt", "Cơm cháy VIP", 31000, 1108], ["Ăn vặt", "Cơm cháy chà bông", 29000, 1109], ["Ăn vặt", "Bắp rang bơ", 18000, 1110], ["Ăn vặt", "Bắp chiên mắm", 18000, 1111], ["Ăn vặt", "Mì ly", 18000, 1112], ["Ăn vặt", "Bánh tráng xì lay", 18000, 1113], ["Ăn vặt", "Bánh tráng vị gà cay", 35000, 1114], ["Ăn vặt", "Bánh tráng vị khô bò", 35000, 1115], ["Ăn vặt", "Bánh tráng vị tỏi ớt", 35000, 1116], ["Ăn vặt", "Bánh tráng vị rong biển", 35000, 1117]];
function ensureMenu() { if (!D.menu) D.menu = DEFAULT_MENU.map(([category, name, price, sort_order]) => ({ id: uid(), category, name, price, sort_order, active: true })); }
function load() {
  try { const s = localStorage.getItem(KEY); if (s) { D = JSON.parse(s); ensureMenu(); return; } } catch { /* bỏ qua */ }
  seed();
}

function addUser(name, phone, role, perms) {
  const u = { id: uid(), name, phone, email: null, onboarded: true, created: now(), verified: true };
  D.users.push(u);
  const w = { id: uid(), userId: u.id, balance: 0, created: now() };
  D.wallets.push(w);
  D.cards.push({ id: uid(), walletId: w.id, code: cardCode(), status: 'active', reason: null });
  if (role) D.members.push({ id: uid(), userId: u.id, role, perms: perms || [], status: 'active' });
  return u;
}
function seed() {
  D = { resets: [], users: [], wallets: [], cards: [], members: [], invites: [], qrs: [], checkouts: [], topups: [], txs: [], audit: [], otps: {}, session: null, txSeq: 1000,
    store: { name: 'LAM COFFEE', settings: { topup_min: 1000000, topup_max: null, debit_max: null, support_phone: null, bonus_percent: 20, bonus_min_topup: null, self_pay_enabled: true, self_pay_max: null } } };
  const owner = addUser('Chủ LAM', '+84901000001', 'owner');
  const staff = addUser('Quản lý quầy', '+84901000002', 'staff', ['pos.debit', 'pos.topup', 'pos.lookup', 'pos.member_create']);
  const ma = addUser('Minh Anh', '+84901230128');
  const hn = addUser('Hoàng Nam', '+84911230129');
  const gh = addUser('Gia Hân', '+84981230131');
  const ago = (d, h) => new Date(Date.now() - d * 86400_000 - h * 3600_000).toISOString();
  const w = (u) => D.wallets.find((x) => x.userId === u.id);
  const t1 = postTx({ wallet: w(ma), actor: staff.id, kind: 'TOPUP', amount: 500000, method: 'cash', note: 'Nạp tại quầy', at: ago(4, 2) });
  postTx({ wallet: w(ma), actor: staff.id, kind: 'BONUS', amount: 100000, original: t1.id, note: 'Tặng 20% khi nạp', at: ago(4, 2) });
  postTx({ wallet: w(ma), actor: staff.id, kind: 'DEBIT', amount: 105000, note: 'Hóa đơn tại quầy', at: ago(3, 5) });
  postTx({ wallet: w(hn), actor: staff.id, kind: 'TOPUP', amount: 200000, method: 'bank_transfer_verified', note: 'Nạp tại quầy', at: ago(2, 3) });
  postTx({ wallet: w(hn), actor: owner.id, kind: 'DEBIT', amount: 75000, note: 'Hóa đơn tại quầy', at: ago(1, 4) });
  postTx({ wallet: w(ma), actor: staff.id, kind: 'DEBIT', amount: 45000, note: 'Hóa đơn cà phê', at: ago(0, 1) });
  postTx({ wallet: w(ma), actor: staff.id, kind: 'DEBIT', amount: 100000, note: 'Hóa đơn tại quầy', at: ago(0, 2) });
  const ghCard = D.cards.find((c) => c.walletId === w(gh).id);
  ghCard.status = 'locked'; ghCard.reason = 'Thẻ demo đang khóa';
  ensureMenu();
  save();
}

const cardOfWallet = (wid) => D.cards.find((c) => c.walletId === wid && (c.status === 'active' || c.status === 'locked'));
const walletOfUser = (id) => D.wallets.find((w) => w.userId === id);
const userById = (id) => D.users.find((u) => u.id === id);
function audit(action, actor, extra = {}) { D.audit.push({ id: D.audit.length + 1, action, actor, created_at: now(), ...extra }); }

function postTx({ wallet, actor, kind, amount, method = null, note = null, reason = null, original = null, key = null, hash = null, topup = null, checkout = null, ref = null, at, items = null }) {
  const before = wallet.balance;
  const after = kind === 'DEBIT' ? before - amount : before + amount;
  if (after < 0) fail('INSUFFICIENT_BALANCE');
  const card = cardOfWallet(wallet.id);
  const t = { id: uid(), code: 'GD' + String(++D.txSeq).padStart(6, '0'), wallet_id: wallet.id, card_code: card?.code, actor, kind, amount, balance_before: before, balance_after: after,
    payment_method: method, external_reference: ref, note, reason, original_tx_id: original, key, hash, topup_request_id: topup, checkout_id: checkout, created_at: at || now(), status: 'posted', items };
  wallet.balance = after;
  D.txs.push(t);
  audit('tx.' + kind.toLowerCase(), actor, { target_type: 'transaction', metadata: { code: t.code, amount } });
  return t;
}
function receipt(t) {
  if (!t) return null;
  const w = D.wallets.find((x) => x.id === t.wallet_id);
  const orig = t.original_tx_id ? D.txs.find((x) => x.id === t.original_tx_id) : null;
  const ref = D.txs.find((x) => x.original_tx_id === t.id && x.kind === 'REFUND');
  const bon = D.txs.find((x) => x.original_tx_id === t.id && x.kind === 'BONUS' && !x.mission_key);
  const rw = D.txs.filter((x) => x.original_tx_id === t.id && x.kind === 'BONUS' && x.mission_key);
  return { id: t.id, code: t.code, kind: t.kind, amount: t.amount, balance_before: t.balance_before, balance_after: t.balance_after, status: 'posted',
    payment_method: t.payment_method, channel: t.channel || 'counter', external_reference: t.external_reference, note: t.note, reason: t.reason, created_at: t.created_at, card_code: t.card_code,
    actor_name: userById(t.actor)?.name, customer_name: userById(w.userId)?.name, original_code: orig?.code || null, refund_code: ref?.code || null, bonus: bon ? { code: bon.code, amount: bon.amount, balance_after: bon.balance_after } : null, items: t.items || null, discount: t.discount || null, voucher_used: t.voucher ? { title: t.voucher.title, value: t.voucher.value } : null, vouchers_earned: (() => { const e = (D.vouchers || []).filter((v) => v.earned_tx_id === t.id); return e.length ? e.map((v) => ({ title: v.title, value: v.value, min_order: v.min_order, expires_at: v.expires_at, kind: v.kind || 'order', percent: v.percent || null })) : null; })(), rewards: rw.length ? rw.map((x) => ({ code: x.code, amount: x.amount, note: x.note, balance_after: x.balance_after })) : null };
}

// ---------------- Phiên ----------------
function rolesOf(userId) {
  const m = D.members.find((x) => x.userId === userId && x.status === 'active');
  return { roles: m ? ['customer', m.role] : ['customer'], perms: m ? (m.role === 'owner' ? PERMS_ALL : m.perms) : [] };
}
function login(userId, method = 'demo') {
  const { roles } = rolesOf(userId);
  D.session = { userId, method, role: roles.includes('owner') ? 'owner' : roles.includes('staff') ? 'staff' : 'customer', csrf: token(), created: Date.now() };
  audit('auth.login', userId);
}
function actor() {
  const s = D.session;
  if (!s) fail('AUTH_REQUIRED');
  const { roles, perms } = rolesOf(s.userId);
  const role = roles.includes(s.role) ? s.role : 'customer';
  return { userId: s.userId, role, perms: role === 'customer' ? [] : perms };
}
const needOwner = (a) => { if (a.role !== 'owner') fail('FORBIDDEN'); };
const needPerm = (a, p) => { if ((a.role !== 'staff' && a.role !== 'owner') || !a.perms.includes(p)) fail('FORBIDDEN'); };
function loginWithPhone(phone, method = 'demo') {
  let u = D.users.find((x) => x.phone === phone);
  let isNew = false;
  if (!u) {
    u = { id: uid(), name: 'Thành viên LAM', phone, email: null, onboarded: false, created: now(), verified: true };
    D.users.push(u);
    const w = { id: uid(), userId: u.id, balance: 0, created: now() };
    D.wallets.push(w);
    D.cards.push({ id: uid(), walletId: w.id, code: cardCode(), status: 'active', reason: null });
    isNew = true;
  }
  u.verified = true;
  const inv = D.invites.find((i) => i.status === 'pending' && i.provider === 'phone' && i.value === phone);
  if (inv && !D.members.some((m) => m.userId === u.id && m.role === 'owner')) {
    const m = D.members.find((x) => x.userId === u.id);
    if (m) Object.assign(m, { perms: inv.perms, status: 'active' }); else D.members.push({ id: uid(), userId: u.id, role: 'staff', perms: inv.perms, status: 'active' });
    inv.status = 'accepted';
  }
  login(u.id, method);
  return isNew;
}

// ---------------- Khoảng thời gian báo cáo ----------------
function range(q) {
  const today = localDay(Date.now());
  if (q.from && q.to) return { from: q.from, to: q.to };
  const back = (d) => localDay(Date.now() - d * 86400_000);
  if (q.range === 'yesterday') return { from: back(1), to: back(1) };
  if (q.range === 'lastmonth') { const last = localDay(new Date(today.slice(0, 8) + '01T12:00:00+07:00').getTime() - 86400_000); return { from: last.slice(0, 8) + '01', to: last }; }
  return q.range === 'week' ? { from: back(6), to: today } : q.range === 'month' ? { from: today.slice(0, 8) + '01', to: today } : q.range === 'all' ? { from: '2020-01-01', to: today } : { from: today, to: today };
}
const inRange = (iso, r) => { const d = localDay(iso); return d >= r.from && d <= r.to; };
const sum = (arr, k) => arr.filter((t) => t.kind === k).reduce((a, t) => a + t.amount, 0);
// ---- Cấp độ & nhiệm vụ (giống máy chủ) ----
const DEFAULT_TIERS = [{ name: 'Thành viên', min_topup: 0, extra_percent: 0 }, { name: 'Bạc', min_topup: 2000000, extra_percent: 2 }, { name: 'Vàng', min_topup: 5000000, extra_percent: 3 }, { name: 'Kim cương', min_topup: 10000000, extra_percent: 5 }];
const DEFAULT_MISSIONS = [{ key: 'streak_5', enabled: true, target: 5, reward: 10000, reward_type: 'voucher', min_order: 40000, valid_days: 7 }, { key: 'streak_10', enabled: true, target: 10, reward: 20000, reward_type: 'voucher', min_order: 60000, valid_days: 7 }, { key: 'streak_15', enabled: true, target: 15, reward: 30000, reward_type: 'voucher', min_order: 80000, valid_days: 10 }, { key: 'streak_30', enabled: true, target: 30, reward: 60000, reward_type: 'voucher', min_order: 100000, valid_days: 14 }];
const DEFAULT_PRESETS = [1000000, 2000000, 5000000];
const BANKS = [['970436', 'Vietcombank'], ['970415', 'VietinBank'], ['970418', 'BIDV'], ['970405', 'Agribank'], ['970407', 'Techcombank'], ['970422', 'MB Bank'], ['970416', 'ACB'], ['970432', 'VPBank'], ['970423', 'TPBank'], ['970403', 'Sacombank'], ['970441', 'VIB'], ['970443', 'SHB'], ['970437', 'HDBank'], ['970448', 'OCB'], ['970426', 'MSB'], ['970440', 'SeABank'], ['970431', 'Eximbank'], ['970449', 'LPBank']].map(([bin, name]) => ({ bin, name }));
const bankOf = () => { const s = D.store.settings; if (!s.bank_bin || !s.bank_account) return null; return { bank_bin: s.bank_bin, bank_account: s.bank_account, bank_holder: s.bank_holder || '', bank_name: BANKS.find((b) => b.bin === s.bank_bin)?.name || s.bank_bin }; };
const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;
function crc16(str) { let c = 0xffff; for (const ch of new TextEncoder().encode(str)) { c ^= ch << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c.toString(16).toUpperCase().padStart(4, '0'); }
async function bankQr(memo) {
  const b = bankOf(); if (!b) fail('NOT_CONFIGURED', 'Quán chưa cài tài khoản nhận chuyển khoản.');
  const m = tlv('00', 'A000000727') + tlv('01', tlv('00', b.bank_bin) + tlv('01', b.bank_account)) + tlv('02', 'QRIBFTTA');
  const body = tlv('00', '01') + tlv('01', '11') + tlv('38', m) + tlv('53', '704') + tlv('58', 'VN') + (memo ? tlv('62', tlv('08', memo)) : '') + '6304';
  const payload = body + crc16(body);
  return { ...b, memo, payload, svg: await QRCode.toString(payload, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#302018', light: '#ffffff' } }) };
}
const tiersOf = () => (D.store.settings.tiers?.length ? D.store.settings.tiers : DEFAULT_TIERS);
const effSettings = () => ({ ...D.store.settings, topup_presets: presetsOf(), tiers: tiersOf(), missions: missionsOf().map((m) => ({ ...m, ...missionText(m) })) });
const presetsOf = () => (D.store.settings.topup_presets?.length ? D.store.settings.topup_presets : DEFAULT_PRESETS);
const missionsOf = () => DEFAULT_MISSIONS.map((d) => ({ ...d, ...((D.store.settings.missions || []).find((m) => m.key === d.key) || {}) }));
const fmtN = (n) => new Intl.NumberFormat('vi-VN').format(n);
const rewardText = (m) => (m.reward_type === 'cash' ? `+${fmtN(m.reward)} đ vào thẻ` : m.reward_type === 'side' ? `Voucher giảm ${m.percent}% món ăn kèm (tối đa ${fmtN(m.reward)} đ) · dùng trong ${m.valid_days} ngày` : `Voucher giảm ${fmtN(m.reward)} đ${m.min_order ? ` cho đơn từ ${fmtN(m.min_order)} đ` : ''} · dùng trong ${m.valid_days} ngày`);
function missionText(m) { return { ...missionTitle(m), reward_text: rewardText(m) }; }
function missionTitle(m) { return { title: `Chuỗi ${m.target} ngày check-in`, desc: `Thanh toán bằng thẻ ${m.target} ngày liên tiếp (mỗi ngày ít nhất 1 lần)`, period: 'Mỗi chuỗi' }; }
function tierFor(total) {
  const ts = [...tiersOf()].sort((a, b) => a.min_topup - b.min_topup); let i = 0; ts.forEach((t, k) => { if (total >= t.min_topup) i = k; });
  const n = ts[i + 1];
  return { name: ts[i].name, level: i, extra_percent: ts[i].extra_percent, total_topup: total, next: n ? { name: n.name, min_topup: n.min_topup, remaining: n.min_topup - total, extra_percent: n.extra_percent } : null };
}
function walletVouchers(wid, all) {
  const n = Date.now();
  return (D.vouchers || []).filter((v) => v.wallet_id === wid && (all ? new Date(v.expires_at).getTime() > n - 30 * 86400000 : v.status === 'active' && new Date(v.expires_at).getTime() > n))
    .map((v) => ({ id: v.id, kind: v.kind || 'order', percent: v.percent || null, title: v.title, value: v.value, min_order: v.min_order, expires_at: v.expires_at, status: v.status, used_at: v.used_at || null, usable: v.status === 'active' && new Date(v.expires_at).getTime() > n }))
    .sort((a, b) => (b.usable - a.usable) || a.expires_at.localeCompare(b.expires_at));
}
function lockVoucher(wid, id, charged, items) {
  const v = (D.vouchers || []).find((x) => x.id === id && x.wallet_id === wid);
  if (!v || v.status !== 'active' || new Date(v.expires_at).getTime() <= Date.now()) fail('VOUCHER_INVALID', 'Voucher đã dùng hoặc đã hết hạn.');
  let disc = v.value;
  if (v.kind === 'side') {
    if (!Array.isArray(items) || !items.length) fail('VOUCHER_INVALID', 'Voucher món ăn kèm: hãy chọn món trên menu để hệ thống tính phần giảm.');
    const cats = ['Topping', 'Bánh & bánh bao', 'Ăn vặt'];
    const side = items.reduce((s, it) => { const x = D.menu.find((m) => m.id === it.id && m.active); return s + (x && cats.includes(x.category) ? x.price * Number(it.qty) : 0); }, 0);
    if (!side) fail('VOUCHER_INVALID', 'Đơn chưa có món ăn kèm (bánh, ăn vặt, topping) để dùng voucher này.');
    disc = Math.min(v.value, Math.floor((side * v.percent) / 100));
  }
  const gross = charged + disc; if (gross < v.min_order) fail('VOUCHER_INVALID', `Voucher chỉ dùng cho đơn từ ${fmtN(v.min_order)} đ.`);
  return { v, gross, disc };
}
const totalTopup = (wid) => D.txs.filter((t) => t.wallet_id === wid && t.kind === 'TOPUP').reduce((s, t) => s + t.amount, 0);
const todayVN = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const activePct = () => { const s = D.store.settings; return s.bonus_percent > 0 && (!s.bonus_until || todayVN() <= s.bonus_until) ? s.bonus_percent : 0; };
function topupBonus(amount, before) {
  const s = D.store.settings; const tier = tierFor(before + amount);
  const base = activePct() > 0 && !(s.bonus_min_topup && amount < s.bonus_min_topup) ? s.bonus_percent : 0;
  const pct = base + (tier.extra_percent || 0);
  return { amount: pct ? Math.floor((amount * pct) / 100) : 0, percent: pct, base, tier };
}
function walletStreak(wid) {
  const dayKey = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
  const dates = [...new Set(D.txs.filter((t) => t.wallet_id === wid && t.kind === 'DEBIT' && !D.txs.some((r) => r.original_tx_id === t.id && r.kind === 'REFUND')).map((t) => dayKey(t.created_at)))].sort().reverse();
  const day = (k) => Math.round(Date.parse(k + 'T00:00:00Z') / 86400000); const today = dayKey(new Date().toISOString());
  if (!dates.length || day(today) - day(dates[0]) > 1) return { days: 0, start: null, today: false };
  let n = 1, start = dates[0];
  for (let i = 1; i < dates.length && day(dates[i - 1]) - day(dates[i]) === 1; i++) { n++; start = dates[i]; }
  return { days: n, start, today: day(dates[0]) === day(today) };
}
function missionProgress(wid) {
  D.missionDone ||= [];
  const st = walletStreak(wid); const period = 'streak:' + (st.start || 'none');
  return missionsOf().filter((m) => m.enabled).map((m) => ({ ...m, ...missionText(m), period_key: period, progress: Math.min(st.days, m.target), target: m.target, done: !!st.start && D.missionDone.some((x) => x.wallet_id === wid && x.key === m.key && x.period === period) }));
}
function awardMissions(wallet, actor, debit, key, hash) {
  for (const m of missionProgress(wallet.id)) {
    if (m.done || m.progress < m.target) continue;
    if (m.reward_type === 'cash') {
      const t = postTx({ wallet, actor, kind: 'BONUS', amount: m.reward, original: debit.id, note: 'Thưởng nhiệm vụ: ' + m.title, key: key + ':m:' + m.key, hash });
      t.mission_key = m.key;
    } else {
      D.vouchers ||= [];
      D.vouchers.push({ id: uid(), kind: m.reward_type === 'side' ? 'side' : 'order', percent: m.reward_type === 'side' ? m.percent : null, wallet_id: wallet.id, title: m.title, value: m.reward, min_order: m.min_order || 0, expires_at: new Date(Date.now() + (m.valid_days || 7) * 86400000).toISOString(), status: 'active', earned_tx_id: debit.id, created_at: now() });
    }
    D.missionDone.push({ wallet_id: wallet.id, key: m.key, period: m.period_key, reward: m.reward });
  }
}

// ---------------- Định tuyến ----------------
const R = [];
const on = (m, re, fn) => R.push([m, re, fn]);

on('GET', /^\/api\/auth\/config$/, () => ({ google: false, google_mode: null, otp_provider: 'disabled', env: 'demo', dev: true, demo: true, password_login: true, otp_login: false, store_name: D.store.name, support_phone: D.store.settings.support_phone, bonus_percent: activePct(), bonus_until: D.store.settings.bonus_until || null, side_categories: ['Topping', 'Bánh & bánh bao', 'Ăn vặt'], bonus_min_topup: D.store.settings.bonus_min_topup, self_pay_enabled: D.store.settings.self_pay_enabled, topup_min: D.store.settings.topup_min, topup_presets: presetsOf(), tiers: tiersOf(), missions: missionsOf().filter((m) => m.enabled).map((m) => ({ key: m.key, reward: m.reward, ...missionText(m) })) }));
// Mật khẩu demo lưu dạng thường trong trình duyệt (chỉ demo). Server thật dùng scrypt.
const isDefaultPw = (pw, phone) => { const s = String(pw).replace(/[\s.\-()]/g, ''); return s === '0' + phone.slice(3) || s === phone || s === phone.slice(1); };
on('POST', /^\/api\/auth\/password\/login$/, (b) => {
  let phone;
  try { phone = normPhone(b.phone); } catch { fail('AUTH_INVALID', 'Số điện thoại không hợp lệ.'); }
  const u = D.users.find((x) => x.phone === phone);
  const pw = String(b.password || '');
  let method = null;
  if (u) method = u.pw ? (u.pw === pw ? 'password' : null) : isDefaultPw(pw, phone) ? 'password_default' : null;
  else if (isDefaultPw(pw, phone)) method = 'password_default';
  if (!method) fail('AUTH_INVALID');
  const isNew = loginWithPhone(phone, method);
  return { ok: true, is_new: isNew, must_change_password: method === 'password_default' };
});
on('POST', /^\/api\/me\/password$/, (b) => {
  const a = actor(); const u = userById(a.userId);
  const ok = D.session.method === 'password_default' || D.session.method === 'demo' || (u.pw ? u.pw === b.current_password : isDefaultPw(b.current_password || '', u.phone));
  if (!ok) fail('VALIDATION', 'Mật khẩu hiện tại không đúng.');
  const n = String(b.new_password || '');
  if (n.length < 6 || n.length > 72) fail('VALIDATION', 'Mật khẩu mới phải từ 6 đến 72 ký tự.');
  if (isDefaultPw(n, u.phone)) fail('VALIDATION', 'Mật khẩu mới không được trùng số điện thoại.');
  if (/^(\d)\1+$/.test(n) || ['123456', '12345678', '123456789', 'password'].includes(n.toLowerCase())) fail('VALIDATION', 'Mật khẩu quá dễ đoán. Hãy chọn mật khẩu khác.');
  u.pw = n; D.session.method = 'password'; audit('auth.password_changed', a.userId);
  return { ok: true };
});
on('POST', /^\/api\/auth\/password\/forgot$/, (b) => {
  const phone = normPhone(b.phone); const u = D.users.find((x) => x.phone === phone);
  D.resets.push({ id: uid(), userId: u?.id || null, phone, note: String(b.note || '').trim() || null, status: 'pending', created_at: now() });
  audit('auth.password_reset_requested', u?.id);
  return { ok: true, message: 'Đã gửi yêu cầu. Vui lòng liên hệ quầy để xác minh; sau khi quán đặt lại, mật khẩu sẽ là số điện thoại của bạn.' };
});
on('GET', /^\/api\/admin\/password-resets$/, () => {
  needOwner(actor());
  return { items: D.resets.filter((r) => r.status === 'pending').map((r) => { const u = r.userId && userById(r.userId); const w = u && walletOfUser(u.id); return { id: r.id, phone_masked: maskPhone(r.phone), note: r.note, created_at: r.created_at, display_name: u?.name || null, card_code: w ? cardOfWallet(w.id)?.code : null, has_account: !!u }; }) };
});
function resetPw(userId, actorId) { const u = userById(userId); u.pw = null; audit('auth.password_reset', actorId); if (D.session && D.session.userId === userId && userId !== actorId) D.session = null; }
on('POST', /^\/api\/admin\/password-resets\/([\w-]+)$/, (b, _q, m) => {
  const a = actor(); needOwner(a);
  const r = D.resets.find((x) => x.id === m[1] && x.status === 'pending'); if (!r) fail('NOT_FOUND', 'Yêu cầu không còn chờ xử lý.');
  if (b.action === 'reset') { if (!r.userId) fail('NOT_FOUND', 'Số điện thoại này chưa có tài khoản. Hãy từ chối yêu cầu.'); resetPw(r.userId, a.userId); r.status = 'resolved'; }
  else { r.status = 'rejected'; }
  return { ok: true };
});
on('POST', /^\/api\/admin\/members\/([\w-]+)\/reset-password$/, (_b, _q, m) => {
  const a = actor(); needOwner(a);
  const c = D.cards.find((x) => x.id === m[1]); if (!c) fail('NOT_FOUND');
  const w = D.wallets.find((x) => x.id === c.walletId); resetPw(w.userId, a.userId);
  for (const r of D.resets) if (r.userId === w.userId && r.status === 'pending') r.status = 'resolved';
  return { ok: true };
});
on('POST', /^\/api\/pos\/members$/, (b) => {
  const a = actor(); needPerm(a, 'pos.member_create');
  const name = String(b.display_name || '').trim(); if (!name || name.length > 60) fail('VALIDATION', 'Nhập tên khách (tối đa 60 ký tự).');
  const phone = normPhone(b.phone);
  if (D.users.some((u) => u.phone === phone)) fail('IDENTITY_CONFLICT', 'Số điện thoại này đã có thẻ. Hãy tra cứu thẻ thay vì tạo mới.');
  const u = addUser(name, phone); audit('member.created', a.userId);
  return coView(a, newCheckout(a, cardOfWallet(walletOfUser(u.id).id).id, 'manual'));
});

on('POST', /^\/api\/auth\/phone\/start$/, (b) => {
  const phone = normPhone(b.phone);
  const code = six();
  D.otps[phone] = { code, id: uid(), exp: Date.now() + 300_000 };
  if (b.purpose === 'link') actor();
  return { challenge_id: D.otps[phone].id, expires_in: 300, resend_after: 15 };
});
on('GET', /^\/api\/dev\/otp$/, (_b, q) => ({ code: D.otps[q.phone]?.code || null }));
on('POST', /^\/api\/auth\/phone\/verify$/, (b) => {
  const e = Object.entries(D.otps).find(([, o]) => o.id === b.challenge_id);
  if (!e) fail('OTP_INVALID');
  const [phone, o] = e;
  if (o.exp < Date.now()) fail('OTP_EXPIRED');
  if (o.code !== String(b.code)) fail('OTP_INVALID');
  delete D.otps[phone];
  if (b.purpose === 'link') {
    const a = actor();
    const other = D.users.find((u) => u.phone === phone);
    if (other && other.id !== a.userId) fail('IDENTITY_CONFLICT');
    userById(a.userId).phone = phone;
    return { linked: true };
  }
  return { ok: true, is_new: loginWithPhone(phone) };
});
// Vào nhanh chỉ cho khách; chủ quán và quầy bắt buộc đăng nhập bằng mật khẩu.
on('POST', /^\/api\/demo\/switch$/, (b) => { const phone = normPhone(b.phone); const u = D.users.find((x) => x.phone === phone); if (u && D.members.some((m) => m.userId === u.id && m.status === 'active')) fail('FORBIDDEN', 'Chủ quán và quầy phải đăng nhập bằng số điện thoại + mật khẩu.'); loginWithPhone(phone); return { ok: true }; });
on('POST', /^\/api\/demo\/reset$/, () => { seed(); return { ok: true }; });
on('POST', /^\/api\/auth\/logout$/, () => { D.session = null; return { ok: true }; });
on('POST', /^\/api\/auth\/role$/, (b) => {
  const a = actor();
  if (!rolesOf(a.userId).roles.includes(b.role)) fail('FORBIDDEN');
  D.session.role = b.role;
  return { active_role: b.role };
});

on('GET', /^\/api\/me$/, () => {
  const a = actor(); const u = userById(a.userId); const r = rolesOf(a.userId);
  return { user: { id: u.id, display_name: u.name, needs_onboarding: !u.onboarded, needs_password_change: D.session.method === 'password_default' },
    identities: { phone: u.phone ? { masked: maskPhone(u.phone), verified: u.verified !== false } : null, google: null },
    roles: r.roles, active_role: a.role, permissions: a.perms, store: { name: D.store.name, support_phone: D.store.settings.support_phone, bonus_percent: activePct(), bonus_until: D.store.settings.bonus_until || null, side_categories: ['Topping', 'Bánh & bánh bao', 'Ăn vặt'], bonus_min_topup: D.store.settings.bonus_min_topup, self_pay_enabled: D.store.settings.self_pay_enabled, self_pay_max: D.store.settings.self_pay_max ?? D.store.settings.debit_max, topup_min: D.store.settings.topup_min, topup_max: D.store.settings.topup_max, topup_presets: presetsOf(), tiers: tiersOf(), bank_transfer: !!bankOf() }, csrf_token: D.session.csrf };
});
on('POST', /^\/api\/me\/onboarding$/, (b) => {
  const a = actor(); const n = String(b.display_name || '').trim();
  if (!n || n.length > 60) fail('VALIDATION', 'Tên hiển thị từ 1–60 ký tự.');
  if (b.accept_terms !== true) fail('VALIDATION', 'Vui lòng đồng ý điều khoản sử dụng.');
  Object.assign(userById(a.userId), { name: n, onboarded: true });
  return { ok: true };
});
function expireTopups(wid) { for (const t of D.topups) if (t.wallet_id === wid && t.status === 'pending' && Date.parse(t.expires_at) < Date.now()) t.status = 'expired'; }
on('GET', /^\/api\/me\/wallet$/, () => {
  const a = actor(); const w = walletOfUser(a.userId); const c = cardOfWallet(w.id); expireTopups(w.id);
  const tx = D.txs.filter((t) => t.wallet_id === w.id).sort((x, y) => y.created_at.localeCompare(x.created_at));
  return { balance: w.balance, card: { code: c.code, status: c.status }, recent: tx.slice(0, 5).map(receipt),
    pending_topups: D.topups.filter((t) => t.wallet_id === w.id && t.status === 'pending').map(({ id, amount, created_at, expires_at }) => ({ id, amount, created_at, expires_at })) };
});
on('GET', /^\/api\/me\/transactions$/, (_b, q) => {
  const a = actor(); const w = walletOfUser(a.userId);
  let tx = D.txs.filter((t) => t.wallet_id === w.id && (!q.kind || t.kind === q.kind)).sort((x, y) => y.created_at.localeCompare(x.created_at));
  const page = Number(q.page) || 1; const total = tx.length; tx = tx.slice((page - 1) * 20, page * 20);
  return { page, total, items: tx.map(receipt) };
});
on('POST', /^\/api\/me\/card\/qr$/, async () => {
  const a = actor(); const c = cardOfWallet(walletOfUser(a.userId).id);
  if (c.status !== 'active') fail('CARD_LOCKED');
  for (const q of D.qrs) if (q.cardId === c.id && !q.consumed && q.exp > Date.now()) q.exp = Date.now();
  const q = { id: uid(), cardId: c.id, token: token(), short: six(), exp: Date.now() + QR_TTL * 1000, consumed: false };
  D.qrs.push(q);
  const payload = 'LAM1.' + q.token;
  window.__lamDemoLastQr = payload;
  const svg = await QRCode.toString(payload, { type: 'svg', errorCorrectionLevel: 'M', margin: 2 });
  return { id: q.id, payload, svg, short_code: q.short, card_code: c.code, expires_at: new Date(q.exp).toISOString(), ttl: QR_TTL };
});
on('GET', /^\/api\/me\/card\/qr\/([\w-]+)$/, (_b, _q, m) => {
  const q = D.qrs.find((x) => x.id === m[1]); if (!q) fail('NOT_FOUND');
  return { status: q.consumed ? 'scanned' : q.exp < Date.now() ? 'expired' : 'active' };
});
on('POST', /^\/api\/me\/topup-requests$/, (b) => {
  const a = actor(); const amount = parseAmount(b.amount); const w = walletOfUser(a.userId); const c = cardOfWallet(w.id);
  if (c.status !== 'active') fail('CARD_LOCKED');
  const s = D.store.settings;
  if ((s.topup_min && amount < s.topup_min) || (s.topup_max && amount > s.topup_max)) fail('LIMIT_EXCEEDED');
  expireTopups(w.id);
  if (D.topups.filter((t) => t.wallet_id === w.id && t.status === 'pending').length >= 3) fail('RATE_LIMITED', 'Bạn đang có 3 yêu cầu chờ xác nhận. Vui lòng hủy bớt.');
  const t = { id: uid(), wallet_id: w.id, amount, status: 'pending', created_at: now(), expires_at: new Date(Date.now() + 86400_000).toISOString() };
  D.topups.push(t);
  return { ...t, card_code: c.code };
});
on('POST', /^\/api\/me\/topup-requests\/([\w-]+)\/cancel$/, (_b, _q, m) => {
  const a = actor(); const t = D.topups.find((x) => x.id === m[1] && x.wallet_id === walletOfUser(a.userId).id && x.status === 'pending');
  if (!t) fail('REQUEST_NOT_PENDING'); t.status = 'cancelled'; return { ok: true };
});

// ---- Menu ----
function priceOrder(raw, amount) {
  if (raw == null) return null;
  if (!Array.isArray(raw) || raw.length > 60) fail('VALIDATION', 'Đơn món không hợp lệ.');
  const m = new Map();
  for (const it of raw) { const q = Number(it?.qty); if (typeof it?.id !== 'string' || !Number.isInteger(q) || q < 1 || q > 99) fail('VALIDATION', 'Đơn món không hợp lệ.'); m.set(it.id, (m.get(it.id) || 0) + q); }
  if (!m.size) return null;
  const lines = [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, qty]) => { const x = D.menu.find((i) => i.id === id && i.active); if (!x) fail('MENU_CHANGED', 'Có món vừa ngừng bán hoặc đã đổi. Tải lại menu rồi chọn lại.'); return { id, name: x.name, price: x.price, qty }; });
  if (lines.reduce((s, l) => s + l.price * l.qty, 0) !== amount) fail('MENU_CHANGED', 'Giá món vừa được cập nhật. Tải lại menu rồi kiểm tra lại tổng tiền.');
  return lines;
}
const orderSummary = (lines) => lines.map((l) => `${l.qty}× ${l.name}`).join(', ').slice(0, 190);
const menuSorted = (all) => D.menu.filter((x) => all || x.active).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
on('GET', /^\/api\/menu$/, (_b, q) => { const a = actor(); return { items: menuSorted(q.all === '1' && a.role === 'owner') }; });
function menuInput(b, x) {
  const s = (v, max, l) => { const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''; if (!t || t.length > max) fail('VALIDATION', `${l} không hợp lệ (1–${max} ký tự).`); return t; };
  const pr = (v) => { const n = Number(String(v ?? '').replace(/[.\s,]/g, '')); if (!Number.isSafeInteger(n) || n <= 0 || n > 10_000_000) fail('VALIDATION', 'Giá phải là số nguyên dương VNĐ (tối đa 10.000.000).'); return n; };
  return { category: b.category !== undefined ? s(b.category, 40, 'Nhóm món') : x.category, name: b.name !== undefined ? s(b.name, 60, 'Tên món') : x.name, price: b.price !== undefined ? pr(b.price) : x.price, active: typeof b.active === 'boolean' ? b.active : x ? x.active : true };
}
on('POST', /^\/api\/admin\/menu$/, (b) => {
  const a = actor(); needOwner(a);
  const v = menuInput(b, null);
  const same = D.menu.filter((x) => x.category === v.category);
  const sort_order = same.length ? Math.max(...same.map((x) => x.sort_order)) + 1 : (Math.floor(Math.max(0, ...D.menu.map((x) => x.sort_order)) / 100) + 1) * 100;
  const it = { id: uid(), ...v, active: true, sort_order }; D.menu.push(it); audit('menu.created', a.userId); return it;
});
on('PATCH', /^\/api\/admin\/menu\/([\w-]+)$/, (b, _q, m) => { const a = actor(); needOwner(a); const x = D.menu.find((i) => i.id === m[1]); if (!x) fail('NOT_FOUND'); Object.assign(x, menuInput(b, x)); audit('menu.updated', a.userId); return x; });
on('DELETE', /^\/api\/admin\/menu\/([\w-]+)$/, (_b, _q, m) => { const a = actor(); needOwner(a); const i = D.menu.findIndex((x) => x.id === m[1]); if (i < 0) fail('NOT_FOUND'); D.menu.splice(i, 1); audit('menu.deleted', a.userId); return { ok: true }; });

// ---- Quầy ----
function coView(a, co) {
  const card = D.cards.find((c) => c.id === co.cardId); const w = D.wallets.find((x) => x.id === card.walletId); const u = userById(w.userId);
  expireTopups(w.id);
  const tr = tierFor(totalTopup(w.id));
  return { vouchers: walletVouchers(w.id), tier: { name: tr.name, level: tr.level, extra_percent: tr.extra_percent, total_topup: tr.total_topup }, checkout_id: co.id, method: co.method, debit_allowed: co.debit, expires_at: new Date(co.exp).toISOString(), consumed: !!co.consumed,
    card: { code: card.code, status: card.status }, customer: { display_name: u.name, phone_masked: maskPhone(u.phone) }, balance: w.balance,
    pending_topups: D.topups.filter((t) => t.wallet_id === w.id && t.status === 'pending').map(({ id, amount, created_at }) => ({ id, amount, created_at })) };
}
function newCheckout(a, cardId, method) {
  const co = { id: uid(), staff: a.userId, cardId, method, debit: method !== 'manual', exp: Date.now() + 300_000, consumed: false };
  D.checkouts.push(co); return co;
}
on('GET', /^\/api\/me\/bank-qr$/, async () => { const a = actor(); return bankQr('LAM ' + cardOfWallet(walletOfUser(a.userId).id).code); });
on('GET', /^\/api\/admin\/bank-qr$/, async () => { needOwner(actor()); return bankQr(null); });
on('GET', /^\/api\/me\/loyalty$/, () => {
  const a = actor(); const w = walletOfUser(a.userId);
  D.missionDone ||= [];
  const mine = D.missionDone.filter((x) => x.wallet_id === w.id);
  return { streak: walletStreak(w.id), tier: tierFor(totalTopup(w.id)), tiers: tiersOf(), bonus_percent: activePct(), bonus_until: D.store.settings.bonus_until || null, missions: missionProgress(w.id), rewards_total: mine.reduce((s, x) => s + x.reward, 0), rewards_count: mine.length, vouchers: walletVouchers(w.id, true) };
});
on('POST', /^\/api\/me\/pay$/, (b, _q, _m, h) => {
  const a = actor(); const key = h['idempotency-key'];
  if (!key || !/^[A-Za-z0-9_-]{16,80}$/.test(key)) fail('VALIDATION', 'Thiếu hoặc sai Idempotency-Key.');
  const amount = parseAmount(b.amount); const note = String(b.note || '').trim().slice(0, 80) || null;
  const hash = JSON.stringify(['self', amount, note, b.items || null, b.voucher_id || null]);
  const prev = D.txs.find((t) => t.actor === a.userId && t.key === key);
  if (prev) { if (prev.hash !== hash) fail('IDEMPOTENCY_CONFLICT'); return { receipt: receipt(prev), replayed: true }; }
  const s = D.store.settings;
  if (!s.self_pay_enabled) fail('FORBIDDEN', 'Quán đang tắt tự thanh toán bằng mã QR. Vui lòng thanh toán tại quầy.');
  const max = s.self_pay_max ?? s.debit_max; if (max && amount > max) fail('LIMIT_EXCEEDED');
  const w = walletOfUser(a.userId); if (cardOfWallet(w.id).status !== 'active') fail('CARD_LOCKED');
  const vc = b.voucher_id ? lockVoucher(w.id, b.voucher_id, amount, b.items) : null;
  const lines = priceOrder(b.items, vc ? vc.gross : amount);
  const detail = [lines ? orderSummary(lines) : null, vc ? `Voucher −${vc.disc}` : null, note].filter(Boolean).join(' · ');
  const t = postTx({ wallet: w, actor: a.userId, kind: 'DEBIT', amount, note: detail ? ('Khách tự thanh toán · ' + detail).slice(0, 200) : 'Khách tự thanh toán (QR quán)', key, hash, items: lines });
  t.channel = 'self';
  if (vc) { t.discount = vc.disc; t.voucher = vc.v; vc.v.status = 'used'; vc.v.used_at = now(); }
  awardMissions(w, a.userId, t, key, hash);
  return { receipt: receipt(t), replayed: false, _status: 201 };
});
on('GET', /^\/api\/pos\/self-payments$/, () => {
  const a = actor(); if (a.role === 'customer') fail('FORBIDDEN');
  return { items: D.txs.filter((t) => t.channel === 'self').sort((x, y) => y.created_at.localeCompare(x.created_at)).slice(0, 20).map((t) => { const r = receipt(t); const u = userById(D.wallets.find((w) => w.id === t.wallet_id).userId); return { ...r, customer_name: u.name, phone_masked: maskPhone(u.phone), refunded: D.txs.some((x) => x.original_tx_id === t.id && x.kind === 'REFUND') }; }) };
});
on('GET', /^\/api\/admin\/store-qr$/, async () => {
  needOwner(actor()); const url = location.origin + '/pay';
  return { url, svg: await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'Q', margin: 2, color: { dark: '#302018', light: '#ffffff' } }), store_name: D.store.name, enabled: D.store.settings.self_pay_enabled };
});
on('POST', /^\/api\/pos\/scan$/, (b) => {
  const a = actor();
  if (!a.perms.some((p) => ['pos.debit', 'pos.topup', 'pos.lookup'].includes(p))) fail('FORBIDDEN');
  const p = String(b.payload || '');
  if (!p.startsWith('LAM1.')) fail('QR_INVALID');
  const q = D.qrs.find((x) => x.token === p.slice(5));
  if (!q || q.consumed) fail('QR_INVALID');
  if (q.exp < Date.now()) fail('QR_EXPIRED');
  q.consumed = true;
  audit('pos.scan', a.userId);
  return coView(a, newCheckout(a, q.cardId, 'qr'));
});
on('POST', /^\/api\/pos\/lookup$/, (b) => {
  const a = actor(); needPerm(a, 'pos.lookup');
  const raw = String(b.card_code || '').trim(); const code = raw.toUpperCase().replace(/\s/g, '');
  let card;
  if (/^LC[0-9A-Z]{6,10}$/.test(code)) card = D.cards.find((c) => c.code === code && c.status !== 'replaced');
  else {
    let phone; try { phone = normPhone(raw); } catch { fail('VALIDATION', 'Nhập số điện thoại hoặc mã thẻ (LC…) của khách.'); }
    const u = D.users.find((x) => x.phone === phone); const w = u && walletOfUser(u.id); card = w && cardOfWallet(w.id);
  }
  if (!card) fail('NOT_FOUND', 'Không tìm thấy thẻ. Kiểm tra lại số điện thoại / mã thẻ, hoặc tạo thẻ mới.');
  let method = 'manual';
  if (b.short_code) {
    const q = D.qrs.filter((x) => x.cardId === card.id && !x.consumed && x.exp > Date.now()).pop();
    if (!q || q.short !== String(b.short_code).trim()) { audit('pos.manual_code_failed', a.userId); fail('QR_INVALID', 'Mã xác nhận không đúng hoặc đã hết hạn. Nhờ khách mở lại màn hình QR.'); }
    q.consumed = true; method = 'manual_verified';
  }
  audit('pos.lookup', a.userId);
  return coView(a, newCheckout(a, card.id, method));
});
on('GET', /^\/api\/pos\/checkouts\/([\w-]+)$/, (_b, _q, m) => {
  const a = actor(); const co = D.checkouts.find((x) => x.id === m[1] && x.staff === a.userId); if (!co) fail('NOT_FOUND'); return coView(a, co);
});
function checkCommit(a, b) {
  if (b.kind !== 'DEBIT' && b.kind !== 'TOPUP') fail('VALIDATION', 'Loại giao dịch không hợp lệ.');
  needPerm(a, b.kind === 'DEBIT' ? 'pos.debit' : 'pos.topup');
  const amount = parseAmount(b.amount);
  const co = D.checkouts.find((x) => x.id === b.checkout_id && x.staff === a.userId);
  if (!co) fail('NOT_FOUND');
  if (co.consumed) fail('CHECKOUT_CONSUMED');
  if (co.exp < Date.now()) fail('CHECKOUT_EXPIRED');
  const card = D.cards.find((c) => c.id === co.cardId);
  if (card.status !== 'active') fail('CARD_LOCKED');
  if (b.kind === 'DEBIT' && !co.debit) fail('VERIFICATION_REQUIRED');
  const s = D.store.settings;
  if (b.kind === 'DEBIT' && s.debit_max && amount > s.debit_max) fail('LIMIT_EXCEEDED');
  if (b.kind === 'TOPUP' && ((s.topup_max && amount > s.topup_max) || (s.topup_min && amount < s.topup_min))) fail('LIMIT_EXCEEDED');
  if (b.kind === 'TOPUP' && !['cash', 'bank_transfer_verified'].includes(b.payment_method)) fail('VALIDATION', 'Chọn phương thức nhận tiền.');
  const w = D.wallets.find((x) => x.id === card.walletId);
  const after = b.kind === 'DEBIT' ? w.balance - amount : w.balance + amount;
  if (after < 0) fail('INSUFFICIENT_BALANCE');
  return { co, w, amount, after };
}
on('POST', /^\/api\/pos\/transactions\/preview$/, (b) => {
  const { w, amount, after } = checkCommit(actor(), b);
  const vc = b.kind === 'DEBIT' && b.voucher_id ? lockVoucher(w.id, b.voucher_id, amount, b.items) : null;
  const lines = b.kind === 'DEBIT' ? priceOrder(b.items, vc ? vc.gross : amount) : null;
  const tb = b.kind === 'TOPUP' ? topupBonus(amount, totalTopup(w.id)) : null;
  const bonus = tb ? tb.amount : 0;
  return { kind: b.kind, amount, bonus, bonus_percent: tb?.percent || 0, tier_after: tb?.tier.name || null, discount: vc ? vc.disc : null, gross: vc ? vc.gross : null, balance_before: w.balance, balance_after: after + bonus, items: lines };
});
on('POST', /^\/api\/pos\/transactions$/, (b, _q, _m, h) => {
  const a = actor(); const key = h['idempotency-key'];
  if (!key || !/^[A-Za-z0-9_-]{16,80}$/.test(key)) fail('VALIDATION', 'Thiếu hoặc sai Idempotency-Key.');
  const hash = JSON.stringify([b.checkout_id, b.kind, b.amount, b.payment_method || null, b.topup_request_id || null, b.external_reference || null, b.note || null, b.items || null, b.voucher_id || null]);
  const prev = D.txs.find((t) => t.actor === a.userId && t.key === key);
  if (prev) { if (prev.hash !== hash) fail('IDEMPOTENCY_CONFLICT'); return { receipt: receipt(prev), replayed: true, _status: 200 }; }
  const { co, w, amount } = checkCommit(a, b);
  let req = null;
  if (b.topup_request_id) {
    req = D.topups.find((t) => t.id === b.topup_request_id && t.wallet_id === w.id);
    if (!req) fail('NOT_FOUND');
    if (req.status !== 'pending') fail('REQUEST_NOT_PENDING');
    if (req.amount !== amount) fail('VALIDATION', 'Số tiền không khớp yêu cầu nạp của khách.');
  }
  const vc = b.kind === 'DEBIT' && b.voucher_id ? lockVoucher(w.id, b.voucher_id, amount, b.items) : null;
  const lines = b.kind === 'DEBIT' ? priceOrder(b.items, vc ? vc.gross : amount) : null;
  const tb = b.kind === 'TOPUP' ? topupBonus(amount, totalTopup(w.id)) : null;
  const t = postTx({ wallet: w, actor: a.userId, kind: b.kind, amount, items: lines, method: b.payment_method || null, note: b.note || (lines ? orderSummary(lines) : null), ref: b.external_reference || null, key, hash, topup: req?.id, checkout: co.id });
  if (vc) { t.discount = vc.disc; t.voucher = vc.v; vc.v.status = 'used'; vc.v.used_at = now(); }
  if (b.kind === 'DEBIT') awardMissions(w, a.userId, t, key, hash);
  if (tb && tb.amount > 0) postTx({ wallet: w, actor: a.userId, kind: 'BONUS', amount: tb.amount, original: t.id, note: tb.tier.extra_percent ? `Tặng ${tb.percent}% khi nạp (${tb.base}% ưu đãi + ${tb.tier.extra_percent}% hạng ${tb.tier.name})` : `Tặng ${tb.percent}% khi nạp`, key: key + ':bonus', hash });
  co.consumed = true;
  if (req) { req.status = 'confirmed'; req.confirmed_tx_id = t.id; }
  return { receipt: receipt(t), replayed: false, _status: 201 };
});
on('GET', /^\/api\/transactions\/by-request\/([\w-]+)$/, (_b, _q, m) => {
  const a = actor(); const t = D.txs.find((x) => x.actor === a.userId && x.key === m[1]);
  return t ? { status: 'posted', receipt: receipt(t) } : { status: 'not_found' };
});
on('GET', /^\/api\/pos\/history$/, (_b, q) => {
  const a = actor(); if (a.role === 'customer') fail('FORBIDDEN');
  const all = a.perms.includes('pos.history_all');
  let tx = D.txs.filter((t) => (all || t.actor === a.userId) && (!q.kind || t.kind === q.kind)).sort((x, y) => y.created_at.localeCompare(x.created_at));
  const page = Number(q.page) || 1; const total = tx.length; tx = tx.slice((page - 1) * 30, page * 30);
  return { scope: all ? 'store' : 'mine', page, total, items: tx.map(receipt) };
});

// ---- Chủ quán ----
on('GET', /^\/api\/admin\/dashboard$/, (_b, q) => {
  const a = actor(); needOwner(a);
  const r = range(q); const tx = D.txs.filter((t) => inRange(t.created_at, r));
  const days = []; const end = new Date(r.to + 'T12:00:00+07:00');
  let start = new Date(r.from + 'T12:00:00+07:00'); if (end - start > 30 * 86400_000) start = new Date(end - 30 * 86400_000);
  for (let d = start; d <= end; d = new Date(d.getTime() + 86400_000)) {
    const day = localDay(d); const dt = D.txs.filter((t) => localDay(t.created_at) === day);
    days.push({ day, topup: sum(dt, 'TOPUP'), debit: sum(dt, 'DEBIT'), refund: sum(dt, 'REFUND'), bonus: sum(dt, 'BONUS') });
  }
  const debit = sum(tx, 'DEBIT'), refund = sum(tx, 'REFUND');
  return { range: r, kpi: { topup: sum(tx, 'TOPUP'), bonus: sum(tx, 'BONUS'), debit, refund, net_usage: debit - refund, tx_count: tx.length, total_balance: D.wallets.reduce((s, w) => s + w.balance, 0),
    members: D.wallets.length, new_members: D.wallets.filter((w) => inRange(w.created, r)).length },
    series: days, latest: [...D.txs].sort((x, y) => y.created_at.localeCompare(x.created_at)).slice(0, 6).map(receipt) };
});
function memberRow(w) {
  const u = userById(w.userId); const c = cardOfWallet(w.id);
  return { card_id: c.id, card_code: c.code, status: c.status, balance: w.balance, joined_at: w.created, display_name: u.name, phone_masked: maskPhone(u.phone), email_masked: maskEmail(u.email) };
}
on('GET', /^\/api\/admin\/members$/, (_b, q) => {
  needOwner(actor());
  const term = (q.q || '').trim().toLowerCase(); const digits = term.replace(/\D/g, '');
  let list = D.wallets.map(memberRow).filter((m) => (!term || m.card_code.toLowerCase().includes(term) || m.display_name.toLowerCase().includes(term) ||
    (digits.length >= 3 && (userById(D.wallets.find((w) => cardOfWallet(w.id)?.id === m.card_id).userId).phone || '').includes(digits.replace(/^0/, '')))) && (!q.status || m.status === q.status));
  list = list.reverse();
  const page = Number(q.page) || 1;
  return { page, total: list.length, items: list.slice((page - 1) * 25, page * 25) };
});
on('POST', /^\/api\/admin\/members$/, (b) => {
  const a = actor(); needOwner(a);
  const name = String(b.display_name || '').trim(); if (!name) fail('VALIDATION', 'Nhập tên thành viên (tối đa 60 ký tự).');
  const phone = normPhone(b.phone);
  if (D.users.some((u) => u.phone === phone)) fail('IDENTITY_CONFLICT', 'Số điện thoại đã có tài khoản.');
  const u = addUser(name, phone); u.verified = false;
  audit('member.created', a.userId);
  return { card_id: cardOfWallet(walletOfUser(u.id).id).id };
});
on('GET', /^\/api\/admin\/members\/([\w-]+)$/, (_b, _q, m) => {
  needOwner(actor());
  const c = D.cards.find((x) => x.id === m[1]); if (!c) fail('NOT_FOUND');
  const w = D.wallets.find((x) => x.id === c.walletId); const u = userById(w.userId);
  return { card_id: c.id, card_code: c.code, status: c.status, status_reason: c.reason, balance: w.balance, joined_at: w.created, display_name: u.name,
    phone_masked: maskPhone(u.phone), phone_verified: u.verified !== false, email_masked: null,
    transactions: D.txs.filter((t) => t.wallet_id === w.id).sort((x, y) => y.created_at.localeCompare(x.created_at)).map(receipt),
    replaced_cards: D.cards.filter((x) => x.walletId === w.id && x.status === 'replaced').map((x) => ({ public_code: x.code })) };
});
on('PATCH', /^\/api\/admin\/cards\/([\w-]+)\/status$/, (b, _q, m) => {
  const a = actor(); needOwner(a);
  const c = D.cards.find((x) => x.id === m[1] && x.status !== 'replaced'); if (!c) fail('NOT_FOUND');
  if (!['active', 'locked'].includes(b.status)) fail('VALIDATION');
  const reason = String(b.reason || '').trim(); if (!reason) fail('VALIDATION', 'Cần nhập lý do.');
  c.status = b.status; c.reason = reason;
  if (b.status === 'locked') for (const q of D.qrs) if (q.cardId === c.id) q.exp = Math.min(q.exp, Date.now());
  audit(b.status === 'locked' ? 'card.locked' : 'card.unlocked', a.userId, { metadata: { reason } });
  return { card_id: c.id, status: c.status };
});
on('POST', /^\/api\/admin\/cards\/([\w-]+)\/replace$/, (b, _q, m) => {
  const a = actor(); needOwner(a);
  const c = D.cards.find((x) => x.id === m[1] && x.status !== 'replaced'); if (!c) fail('NOT_FOUND');
  const reason = String(b.reason || '').trim(); if (!reason) fail('VALIDATION', 'Cần nhập lý do.');
  const nc = { id: uid(), walletId: c.walletId, code: cardCode(), status: c.status, reason: c.status === 'locked' ? reason : null };
  c.status = 'replaced'; c.reason = reason; D.cards.push(nc);
  audit('card.replaced', a.userId, { metadata: { reason } });
  return { card_id: nc.id };
});
function txFilter(q) {
  const r = range({ range: q.range || 'all', from: q.from, to: q.to });
  return { r, list: D.txs.filter((t) => inRange(t.created_at, r) && (!q.kind || t.kind === q.kind) && (!q.card || (t.card_code || '').startsWith(q.card.toUpperCase())))
    .sort((x, y) => y.created_at.localeCompare(x.created_at)) };
}
on('GET', /^\/api\/admin\/transactions$/, (_b, q) => {
  needOwner(actor());
  const { r, list } = txFilter(q); const page = Number(q.page) || 1;
  const allK = txFilter({ ...q, kind: '' }).list; const by_kind = {};
  for (const t of allK) { const x = (by_kind[t.kind] ||= { count: 0, amount: 0 }); x.count++; x.amount += t.amount; }
  return { by_kind, range: r, page, total: list.length, items: list.slice((page - 1) * 30, page * 30).map((t) => ({ ...receipt(t), refunded: D.txs.some((x) => x.original_tx_id === t.id && x.kind === 'REFUND') })) };
});
on('GET', /^\/api\/admin\/transactions\/([\w-]+)$/, (_b, _q, m) => { needOwner(actor()); const t = D.txs.find((x) => x.id === m[1]); if (!t) fail('NOT_FOUND'); return receipt(t); });
on('POST', /^\/api\/admin\/transactions\/([\w-]+)\/refund$/, (b, _q, m, h) => {
  const a = actor(); needOwner(a);
  const key = h['idempotency-key']; const reason = String(b.reason || '').trim();
  if (reason.length < 3) fail('VALIDATION', 'Cần nhập lý do hoàn tiền.');
  const hash = JSON.stringify(['refund', m[1], reason]);
  const prev = D.txs.find((t) => t.actor === a.userId && t.key === key);
  if (prev) { if (prev.hash !== hash) fail('IDEMPOTENCY_CONFLICT'); return { receipt: receipt(prev), replayed: true }; }
  const o = D.txs.find((x) => x.id === m[1]); if (!o) fail('NOT_FOUND');
  if (o.kind !== 'DEBIT') fail('NOT_REFUNDABLE');
  if (D.txs.some((x) => x.original_tx_id === o.id && x.kind === 'REFUND')) fail('ALREADY_REFUNDED');
  const t = postTx({ wallet: D.wallets.find((w) => w.id === o.wallet_id), actor: a.userId, kind: 'REFUND', amount: o.amount, reason, original: o.id, note: 'Hoàn ' + o.code, key, hash });
  return { receipt: receipt(t), replayed: false, _status: 201 };
});
on('GET', /^\/api\/admin\/reports\/reconciliation$/, (_b, q) => {
  needOwner(actor());
  const r = range(q);
  const before = D.txs.filter((t) => localDay(t.created_at) < r.from); const inP = D.txs.filter((t) => inRange(t.created_at, r));
  const delta = (arr) => arr.reduce((s, t) => s + (t.kind === 'DEBIT' ? -t.amount : t.amount), 0);
  const opening = delta(before); const closing = opening + delta(inP);
  const topup = sum(inP, 'TOPUP'), debit = sum(inP, 'DEBIT'), refund = sum(inP, 'REFUND'), bonus = sum(inP, 'BONUS');
  const expected = opening + topup + bonus - debit + refund;
  const wallets = D.wallets.reduce((s, w) => s + w.balance, 0); const ledger = delta(D.txs);
  const byActor = {};
  for (const t of inP) {
    const k = t.actor; const x = (byActor[k] ||= { actor_name: userById(k)?.name, topup_cash: 0, topup_bank: 0, bonus: 0, debit: 0, refund: 0, tx_count: 0 });
    x.tx_count++; if (t.kind === 'TOPUP') x[t.payment_method === 'cash' ? 'topup_cash' : 'topup_bank'] += t.amount; else x[t.kind === 'DEBIT' ? 'debit' : t.kind === 'BONUS' ? 'bonus' : 'refund'] += t.amount;
  }
  return { range: r, opening, topup, topup_cash: inP.filter((t) => t.kind === 'TOPUP' && t.payment_method === 'cash').reduce((s, t) => s + t.amount, 0),
    topup_bank: inP.filter((t) => t.kind === 'TOPUP' && t.payment_method !== 'cash').reduce((s, t) => s + t.amount, 0), bonus, debit, refund,
    expected_closing: expected, closing_ledger: closing, period_discrepancy: closing - expected, wallets_total_now: wallets, ledger_total_now: ledger,
    wallet_ledger_discrepancy: wallets - ledger, closing_vs_wallets_discrepancy: r.to >= localDay(Date.now()) ? wallets - expected : null,
    locked_balance: D.wallets.filter((w) => cardOfWallet(w.id)?.status === 'locked').reduce((s, w) => s + w.balance, 0), mismatched_wallets: 0,
    top_items: topItems(inP), by_staff: Object.values(byActor), pending_topups: D.topups.filter((t) => t.status === 'pending').map((t) => { const w = D.wallets.find((x) => x.id === t.wallet_id); return { ...t, card_code: cardOfWallet(w.id).code, display_name: userById(w.userId).name }; }) };
});
function topItems(txs) {
  const m = {};
  for (const t of txs) if (t.kind === 'DEBIT' && t.items && !D.txs.some((x) => x.original_tx_id === t.id && x.kind === 'REFUND')) for (const l of t.items) { const x = (m[l.name] ||= { name: l.name, qty: 0, revenue: 0 }); x.qty += l.qty; x.revenue += l.qty * l.price; }
  return Object.values(m).sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, 15);
}
on('GET', /^\/api\/admin\/staff$/, () => {
  const a = actor(); needOwner(a);
  return { members: D.members.map((m) => { const u = userById(m.userId); return { id: m.id, user_id: u.id, role: m.role, permissions: m.role === 'owner' ? PERMS_ALL : m.perms, status: m.status, display_name: u.name, phone_masked: maskPhone(u.phone), email_masked: null, is_self: u.id === a.userId }; }),
    invitations: D.invites.filter((i) => i.status === 'pending').map((i) => ({ id: i.id, provider: i.provider, identity_value: i.provider === 'phone' ? maskPhone(i.value) : maskEmail(i.value), display_name: i.name, permissions: i.perms, created_at: i.created_at, expires_at: i.expires_at })),
    available_permissions: PERMS_ALL };
});
on('POST', /^\/api\/admin\/staff$/, (b) => {
  const a = actor(); needOwner(a);
  const name = String(b.display_name || '').trim(); if (!name) fail('VALIDATION', 'Nhập tên thu ngân (tối đa 60 ký tự).');
  const phone = normPhone(b.phone);
  const perms = (Array.isArray(b.permissions) ? b.permissions : ['pos.debit', 'pos.topup', 'pos.lookup', 'pos.member_create']).filter((p) => PERMS_ALL.includes(p));
  let u = D.users.find((x) => x.phone === phone); let status = 'granted';
  const role = b.role === 'owner' ? 'owner' : 'staff';
  if (u) { const m = D.members.find((x) => x.userId === u.id); if (m?.role === 'owner') fail('VALIDATION', 'Số điện thoại này đã là tài khoản quản trị.'); if (m) Object.assign(m, { role, perms, status: 'active' }); else D.members.push({ id: uid(), userId: u.id, role, perms, status: 'active' }); }
  else { u = addUser(name.slice(0, 60), phone, role, perms); status = 'created'; }
  audit(status === 'created' ? 'staff.created' : 'staff.granted', a.userId);
  return { status, role, phone_masked: maskPhone(phone) };
});
on('POST', /^\/api\/admin\/staff\/([\w-]+)\/reset-password$/, (_b, _q, m) => { const a = actor(); needOwner(a); const mem = D.members.find((x) => x.id === m[1] && x.role === 'staff'); if (!mem) fail('NOT_FOUND'); resetPw(mem.userId, a.userId); return { ok: true }; });
on('POST', /^\/api\/admin\/staff\/invitations$/, (b) => {
  const a = actor(); needOwner(a);
  const raw = String(b.identity || '').trim();
  const perms = (Array.isArray(b.permissions) ? b.permissions : []).filter((p) => PERMS_ALL.includes(p));
  if (!perms.length) fail('VALIDATION', 'Chọn ít nhất một quyền.');
  if (raw.includes('@')) fail('NOT_CONFIGURED', 'Bản demo chỉ mời bằng số điện thoại.');
  const phone = normPhone(raw);
  const u = D.users.find((x) => x.phone === phone && x.verified !== false);
  if (u) {
    const m = D.members.find((x) => x.userId === u.id);
    if (m?.role === 'owner') fail('VALIDATION', 'Tài khoản này là chủ cửa hàng.');
    if (m) Object.assign(m, { perms, status: 'active' }); else D.members.push({ id: uid(), userId: u.id, role: 'staff', perms, status: 'active' });
    audit('staff.granted', a.userId); return { status: 'granted' };
  }
  D.invites.push({ id: uid(), provider: 'phone', value: phone, name: String(b.display_name || '').trim() || null, perms, status: 'pending', created_at: now(), expires_at: new Date(Date.now() + 7 * 86400_000).toISOString() });
  audit('staff.invited', a.userId); return { status: 'invited' };
});
on('POST', /^\/api\/admin\/staff\/invitations\/([\w-]+)\/cancel$/, (_b, _q, m) => { needOwner(actor()); const i = D.invites.find((x) => x.id === m[1]); if (!i) fail('NOT_FOUND'); i.status = 'cancelled'; return { ok: true }; });
on('PATCH', /^\/api\/admin\/staff\/([\w-]+)$/, (b, _q, m) => {
  const a = actor(); needOwner(a);
  const mem = D.members.find((x) => x.id === m[1]); if (!mem) fail('NOT_FOUND');
  if (mem.role === 'owner') fail('FORBIDDEN', 'Không thay đổi quyền chủ cửa hàng tại đây.');
  if (Array.isArray(b.permissions)) { const p = b.permissions.filter((x) => PERMS_ALL.includes(x)); if (!p.length) fail('VALIDATION', 'Chọn ít nhất một quyền.'); mem.perms = p; }
  if (b.status === 'revoked' || b.status === 'active') mem.status = b.status;
  audit(mem.status === 'revoked' ? 'staff.revoked' : 'staff.updated', a.userId);
  return { id: mem.id, permissions: mem.perms, status: mem.status };
});
on('GET', /^\/api\/admin\/settings$/, () => { needOwner(actor()); return { name: D.store.name, timezone: TZ, settings: effSettings(), banks: BANKS, bank: bankOf(), policies: { online_topup: 'phase2', promotions: 'pending_approval', expiry: 'pending_approval', cash_refund: 'pending_approval' } }; });
on('PATCH', /^\/api\/admin\/settings$/, (b) => {
  const a = actor(); needOwner(a);
  const lim = (v) => { if (v == null || v === '') return null; const n = Number(v); if (!Number.isSafeInteger(n) || n <= 0) fail('VALIDATION', 'Hạn mức phải là số nguyên dương VNĐ.'); return n; };
  const s = D.store.settings;
  const pct = (v) => { if (v == null || v === '') return 0; const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 100) fail('VALIDATION', '% tặng khi nạp phải là số nguyên từ 0 đến 100.'); return n; };
  const has = (k) => k in b;
  if (has('topup_min')) s.topup_min = lim(b.topup_min);
  if (has('topup_max')) s.topup_max = lim(b.topup_max);
  if (has('debit_max')) s.debit_max = lim(b.debit_max);
  if (has('bonus_percent')) s.bonus_percent = pct(b.bonus_percent);
  if (has('bonus_min_topup')) s.bonus_min_topup = lim(b.bonus_min_topup);
  if (has('bonus_until')) { const v = String(b.bonus_until || '').trim(); if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail('VALIDATION', 'Ngày kết thúc ưu đãi không hợp lệ.'); s.bonus_until = v || null; }
  if (has('self_pay_enabled')) s.self_pay_enabled = b.self_pay_enabled !== false;
  if (has('self_pay_max')) s.self_pay_max = lim(b.self_pay_max);
  if (has('support_phone')) s.support_phone = String(b.support_phone || '').trim() || null;
  if (has('bank_bin') || has('bank_account')) {
    const bin = String(b.bank_bin || '').trim(), acct = String(b.bank_account || '').replace(/\s/g, ''), holder = String(b.bank_holder || '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (!bin && !acct) Object.assign(s, { bank_bin: null, bank_account: null, bank_holder: null });
    else { if (!BANKS.some((x) => x.bin === bin)) fail('VALIDATION', 'Chọn ngân hàng nhận tiền.'); if (!/^[0-9A-Za-z]{4,19}$/.test(acct)) fail('VALIDATION', 'Số tài khoản không hợp lệ (4–19 chữ số).'); if (!holder) fail('VALIDATION', 'Nhập tên chủ tài khoản (không dấu, tối đa 50 ký tự).'); Object.assign(s, { bank_bin: bin, bank_account: acct, bank_holder: holder.slice(0, 50) }); }
  }
  if (has('topup_presets')) { const a2 = [...new Set((b.topup_presets || []).map((x) => lim(String(x).replace(/[.\s,]/g, ''))).filter(Boolean))].sort((x, y) => x - y); if (!a2.length || a2.length > 4) fail('VALIDATION', 'Đặt từ 1 đến 4 mức nạp nhanh.'); if (s.topup_min && a2.some((x) => x < s.topup_min)) fail('VALIDATION', 'Mức nạp nhanh không được thấp hơn mức nạp tối thiểu.'); s.topup_presets = a2; }
  if (has('tiers')) {
    const ts = (b.tiers || []).map((t) => ({ name: String(t.name || '').trim().slice(0, 30), min_topup: Number(t.min_topup), extra_percent: Number(t.extra_percent) })).sort((x, y) => x.min_topup - y.min_topup);
    if (!ts.length || ts.length > 6 || ts.some((t) => !t.name || !Number.isSafeInteger(t.min_topup) || t.min_topup < 0 || !Number.isInteger(t.extra_percent) || t.extra_percent < 0 || t.extra_percent > 50)) fail('VALIDATION', 'Cấp độ không hợp lệ (tên, mức nạp ≥ 0, % từ 0 đến 50).');
    if (ts[0].min_topup !== 0) fail('VALIDATION', 'Cấp độ đầu tiên phải bắt đầu từ 0 đ.');
    s.tiers = ts;
  }
  if (has('missions')) s.missions = DEFAULT_MISSIONS.map((d) => { const x = (b.missions || []).find((m) => m.key === d.key) || d; const r = Number(x.reward ?? d.reward); if (!Number.isSafeInteger(r) || r < 1000 || r > 1000000) fail('VALIDATION', 'Tiền thưởng nhiệm vụ (1.000 – 1.000.000 đ) không hợp lệ.'); const rt = x.reward_type === 'cash' ? 'cash' : x.reward_type === 'side' ? 'side' : 'voucher'; const pc = Number(x.percent ?? d.percent ?? 50); const mo = Number(x.min_order ?? d.min_order) || 0; const vd = Number(x.valid_days ?? d.valid_days); if (rt === 'voucher' && (!Number.isInteger(vd) || vd < 1 || vd > 365)) fail('VALIDATION', 'Số ngày hạn dùng voucher (1 – 365) không hợp lệ.'); if (rt === 'voucher' && mo && mo <= r) fail('VALIDATION', 'Đơn tối thiểu phải lớn hơn giá trị voucher.'); return { ...d, enabled: x.enabled !== false, reward: r, reward_type: rt, percent: rt === 'side' ? pc : undefined, min_order: rt === 'side' ? 0 : mo, valid_days: vd, target: (() => { const t = Number(x.target ?? d.target); if (!Number.isInteger(t) || t < 1 || t > 90) fail('VALIDATION', 'Số ngày của chuỗi (1 – 90) không hợp lệ.'); return t; })() }; });
  if (b.name && String(b.name).trim()) D.store.name = String(b.name).trim().slice(0, 60);
  audit('settings.updated', a.userId);
  return { name: D.store.name, timezone: TZ, settings: effSettings(), banks: BANKS, bank: bankOf(), policies: { online_topup: 'phase2', promotions: 'pending_approval', expiry: 'pending_approval', cash_refund: 'pending_approval' } };
});
on('GET', /^\/api\/admin\/audit$/, () => { needOwner(actor()); return { page: 1, items: [...D.audit].reverse().slice(0, 50).map((x) => ({ ...x, actor_name: userById(x.actor)?.name || 'Hệ thống' })) }; });

// ---------------- Chặn fetch ----------------
load();
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
  const method = (init.method || 'GET').toUpperCase();
  const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const body = init.body ? JSON.parse(init.body) : {};
  const q = Object.fromEntries(url.searchParams);
  await new Promise((r) => setTimeout(r, 120)); // mô phỏng độ trễ mạng
  if (!navigator.onLine) throw new TypeError('Failed to fetch');
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  try {
    for (const [m, re, fn] of R) {
      const mt = url.pathname.match(re);
      if (m === method && mt) {
        if (method !== 'GET' && !url.pathname.startsWith('/api/auth/phone') && !url.pathname.startsWith('/api/demo') && D.session && headers['x-csrf-token'] !== D.session.csrf) fail('FORBIDDEN', 'Yêu cầu không hợp lệ. Tải lại trang và thử lại.');
        if (D.session?.method === 'password_default' && !['/api/me', '/api/me/password', '/api/auth/logout', '/api/auth/config', '/api/demo/switch', '/api/demo/reset'].includes(url.pathname)) fail('PASSWORD_CHANGE_REQUIRED');
        const r = await fn(body, q, mt, headers);
        save();
        const status = r?._status || 200;
        if (r && r._status) delete r._status;
        return json(r, status);
      }
    }
    if (url.pathname.endsWith('.csv')) fail('NOT_CONFIGURED', 'Bản demo không xuất CSV.');
    fail('NOT_FOUND');
  } catch (e) {
    save();
    if (e instanceof E) return json({ error: { code: e.code, message: e.message } }, e.status);
    console.error(e);
    return json({ error: { code: 'INTERNAL', message: 'Có lỗi hệ thống. Vui lòng thử lại.' } }, 500);
  }
  return json({}, 500);
};

// Liên kết tải CSV trong bản demo: chặn và báo.
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="/api/"]');
  if (a) { e.preventDefault(); const t = document.getElementById('toast'); if (t) { t.textContent = 'Bản demo không xuất CSV / Google. Bản đầy đủ có chức năng này.'; t.style.display = 'block'; setTimeout(() => { t.style.display = 'none'; }, 3500); } }
}, true);
