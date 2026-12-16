import { S, render, forms, actions, openModal, busy, field, hooks, go, cleanups } from '../core.js';
import { get, post } from '../api.js';
import { brand, card, esc, toast, icon } from '../ui.js';
import { BRAND } from '../brand.js';

const L = () => (S.data.login ||= { tab: 'phone', step: 'phone', phone: '', challenge: '', resendAt: 0, devCode: '', error: '' });

const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.5 0 20.1 0 24s1 7.5 2.6 10.8z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';

const maskInput = (p) => { const d = p.replace(/\D/g, ''); return d.length >= 7 ? d.slice(0, 3) + '•••' + d.slice(-4) : p; };

export function loginView() {
  const l = L();
  const cfg = S.config || {};
  const wait = Math.max(0, Math.ceil((l.resendAt - Date.now()) / 1000));
  const phoneForm = l.step === 'phone'
    ? `<form data-form="otpStart" novalidate><div class="field"><label for="phone">Số điện thoại</label><input id="phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="090 123 4567" value="${esc(l.phone)}" required aria-describedby="loginerr"></div>
       <button class="btn full" type="submit">Nhận mã OTP</button></form>`
    : `<form data-form="otpVerify" novalidate><p class="sub">Mã 6 số đã gửi tới <b>${esc(maskInput(l.phone))}</b>. <button type="button" class="link" data-action="otpChangePhone">Đổi số</button></p>
       <div class="field"><label for="otp">Mã OTP</label><input id="otp" name="code" class="otpinput" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="••••••" required aria-describedby="loginerr"></div>
       ${l.devCode ? `<div class="notice">Môi trường dev: mã OTP là <b data-testid="dev-otp">${esc(l.devCode)}</b> (không gửi SMS thật).</div>` : ''}
       <button class="btn full" type="submit">Xác nhận đăng nhập</button>
       <div class="section" style="text-align:center"><button type="button" class="link" data-action="otpResend" id="resendBtn" ${wait ? 'disabled' : ''}>${wait ? `Gửi lại mã sau ${wait}s` : 'Gửi lại mã'}</button></div></form>`;
  const google = cfg.google
    ? `<a class="btn ghost full gbtn" href="/api/auth/google/start">${GOOGLE_G} Tiếp tục với Google${cfg.google_mode === 'dev_mock' ? ' (giả lập dev)' : ''}</a><p class="sub">Đăng nhập qua trang của Google. LAM không bao giờ hỏi mật khẩu Gmail của bạn.</p>`
    : '<button class="btn ghost full gbtn" disabled>' + GOOGLE_G + ' Google chưa được cấu hình</button><div class="notice">Chủ quán cần cấu hình Google OAuth trước khi bật phương thức này.</div>';
  if (cfg.demo) {
    return `<div class="login"><div class="loginleft">${brand()}<div><div class="eyebrow" style="color:#d9c291">LAM MEMBERSHIP</div><h1>${esc(BRAND.tagline)}</h1><p style="margin-top:14px;color:#f0e3d2">${esc(BRAND.intro)}</p></div>${card({ name: 'Thành viên LAM', code: 'LC••••••••', balance: null, status: 'active' })}</div>
    <div class="loginright"><div class="loginbox"><span class="eyebrow">Bản demo</span><h1>Chọn vai trò để vào thử</h1><p class="muted">Không cần mã OTP. Dữ liệu giả lập, không giao dịch tiền thật.</p>
    <div class="section" style="display:grid;gap:10px">
      <button class="btn full" data-action="demoSwitch" data-phone="0901230128">Khách hàng · Minh Anh (350.000 đ)</button>
      <button class="btn full" data-action="demoSwitch" data-phone="0901000002">Quản lý / nhân viên quầy</button>
      <button class="btn full" data-action="demoSwitch" data-phone="0901000001">Chủ cửa hàng</button>
      <button class="btn alt full" data-action="demoSwitch" data-phone="0981230131">Khách có thẻ bị khóa</button>
    </div>
    <div class="divider">hoặc vào bằng số điện thoại bất kỳ</div>
    <form data-form="demoPhone" novalidate><div class="field"><label for="phone">Số điện thoại</label><input id="phone" name="phone" type="tel" inputmode="tel" placeholder="090 123 4567" required></div>
    <div id="loginerr" role="alert">${l.error ? `<div class="notice error">${esc(l.error)}</div>` : ''}</div>
    <button class="btn ghost full" type="submit">Vào thử (tạo khách mới nếu chưa có)</button></form>
    <p class="sub section">Bản chính thức đăng nhập bằng mã OTP gửi qua SMS hoặc tài khoản Google.</p></div></div></div>`;
  }
  return `<div class="login"><div class="loginleft">${brand()}<div><div class="eyebrow" style="color:#d9c291">LAM MEMBERSHIP</div><h1>${esc(BRAND.tagline)}</h1><p style="margin-top:14px;color:#f0e3d2">${esc(BRAND.intro)}</p></div>${card({ name: 'Thành viên LAM', code: 'LC••••••••', balance: null, status: 'active' })}</div>
  <div class="loginright"><div class="loginbox"><span class="eyebrow">Chào mừng bạn</span><h1>Đăng nhập thành viên</h1><p class="muted">Một tài khoản, một chiếc thẻ LAM.</p>
  <div class="tabs section" role="tablist"><button role="tab" aria-selected="${l.tab === 'phone'}" class="${l.tab === 'phone' ? 'active' : ''}" data-action="loginTab" data-tab="phone">Số điện thoại</button><button role="tab" aria-selected="${l.tab === 'google'}" class="${l.tab === 'google' ? 'active' : ''}" data-action="loginTab" data-tab="google">Google</button></div>
  <div id="loginerr" role="alert">${l.error ? `<div class="notice error">${esc(l.error)}</div>` : ''}</div>
  ${l.tab === 'phone' ? phoneForm : google}
  <p class="sub section">Bằng việc tiếp tục, bạn đồng ý với <button class="link" data-action="showTerms">Điều khoản & Chính sách bảo mật</button>. Tài khoản nhân viên do chủ quán cấp quyền; không tự chọn vai trò.</p>
  </div></div></div>`;
}

actions.loginTab = (el) => { const l = L(); l.tab = el.dataset.tab; l.error = ''; render(); };
actions.otpChangePhone = () => { const l = L(); l.step = 'phone'; l.error = ''; l.devCode = ''; render(); };

let tick;
function startTicker() {
  clearInterval(tick);
  tick = setInterval(() => {
    const l = S.data.login; const b = document.getElementById('resendBtn');
    if (!l || !b) { clearInterval(tick); return; }
    const w = Math.max(0, Math.ceil((l.resendAt - Date.now()) / 1000));
    b.disabled = w > 0; b.textContent = w ? `Gửi lại mã sau ${w}s` : 'Gửi lại mã';
    if (!w) clearInterval(tick);
  }, 1000);
  cleanups.add(() => clearInterval(tick));
}

async function sendOtp(phone, purpose = 'login') {
  const r = await post('/api/auth/phone/start', { phone, purpose });
  let devCode = '';
  if (S.config?.dev && S.config.otp_provider === 'dev_console') {
    try { devCode = (await get('/api/dev/otp?phone=' + encodeURIComponent(toE164(phone)))).code || ''; } catch { /* bỏ qua */ }
  }
  return { ...r, devCode };
}
const toE164 = (p) => { let s = p.replace(/[\s.\-()]/g, ''); if (s.startsWith('+84')) return s; if (s.startsWith('84') && s.length === 11) return '+' + s; if (s.startsWith('0')) s = s.slice(1); return '+84' + s; };

forms.demoPhone = async (f) => {
  const l = L();
  await busy(f.querySelector('button[type=submit]'), async () => {
    try { await post('/api/demo/switch', { phone: field(f, 'phone') }); S.data = {}; await hooks.loadMe(); go('/', { replace: true }); }
    catch (e) { l.error = e.message; render(); }
  });
};

forms.otpStart = async (f) => {
  const l = L();
  l.phone = field(f, 'phone');
  if (!/^(\+?84|0)?[35789]\d{8}$/.test(l.phone.replace(/[\s.\-()]/g, ''))) { l.error = 'Số điện thoại không hợp lệ. Ví dụ: 0901234567.'; render(); return; }
  await busy(f.querySelector('button[type=submit]'), async () => {
    try {
      const r = await sendOtp(l.phone);
      Object.assign(l, { step: 'otp', challenge: r.challenge_id, resendAt: Date.now() + r.resend_after * 1000, devCode: r.devCode, error: '' });
      render(); startTicker();
      document.getElementById('otp')?.focus();
    } catch (e) { l.error = e.message; render(); }
  });
};

actions.otpResend = async (el) => {
  const l = L();
  await busy(el, async () => {
    try {
      const r = await sendOtp(l.phone);
      Object.assign(l, { challenge: r.challenge_id, resendAt: Date.now() + r.resend_after * 1000, devCode: r.devCode, error: '' });
      render(); startTicker(); toast('Đã gửi lại mã OTP.');
    } catch (e) { l.error = e.message; render(); }
  });
};

forms.otpVerify = async (f) => {
  const l = L();
  const code = field(f, 'code').replace(/\D/g, '');
  if (code.length !== 6) { l.error = 'Nhập đủ 6 chữ số.'; render(); return; }
  await busy(f.querySelector('button[type=submit]'), async () => {
    try {
      await post('/api/auth/phone/verify', { challenge_id: l.challenge, code });
      S.data = {};
      await hooks.loadMe();
      go('/', { replace: true });
    } catch (e) { l.error = e.message; render(); }
  });
};

// ---------- Onboarding ----------
export function onboardingView() {
  const err = S.data.onboardErr;
  return `<div class="login"><div class="loginleft">${brand()}<div><div class="eyebrow" style="color:#d9c291">LAM MEMBERSHIP</div><h1>Chào mừng bạn đến với LAM.</h1><p style="margin-top:14px;color:#f0e3d2">Thẻ thành viên của bạn đã sẵn sàng với số dư 0 đ. Nạp tiền tại quầy để bắt đầu.</p></div></div>
  <div class="loginright"><div class="loginbox"><span class="eyebrow">Bước cuối</span><h1>Hoàn thiện hồ sơ</h1><p class="muted">Tên này hiển thị cho nhân viên khi bạn thanh toán.</p>
  <form data-form="onboard" class="section" novalidate>${err ? `<div class="notice error" role="alert">${esc(err)}</div>` : ''}
  <div class="field"><label for="dname">Tên hiển thị</label><input id="dname" name="display_name" maxlength="60" autocomplete="name" required value="${esc(S.me.user.display_name === 'Thành viên LAM' ? '' : S.me.user.display_name)}" placeholder="Ví dụ: Minh Anh"></div>
  <label class="check"><input type="checkbox" name="terms" required> <span>Tôi đồng ý với <button type="button" class="link" data-action="showTerms">Điều khoản sử dụng thẻ & Chính sách bảo mật</button>.</span></label>
  <button class="btn full" type="submit">Bắt đầu sử dụng thẻ</button></form>
  <button class="btn ghost full section" data-action="logout">Đăng xuất</button></div></div></div>`;
}

forms.onboard = async (f) => {
  await busy(f.querySelector('button[type=submit]'), async () => {
    try {
      await post('/api/me/onboarding', { display_name: field(f, 'display_name'), accept_terms: f.elements.namedItem('terms').checked });
      S.data = {};
      await hooks.loadMe();
      go('/', { replace: true });
    } catch (e) { S.data.onboardErr = e.message; render(); }
  });
};

actions.showTerms = () => openModal('Điều khoản & Chính sách bảo mật', `
  <div class="notice">Bản nháp kỹ thuật — nội dung chính thức cần chủ quán LAM COFFEE và tư vấn pháp lý phê duyệt trước khi nhận tiền thật.</div>
  <p class="sub">• Tiền nạp trước chỉ dùng mua sản phẩm tại LAM theo chính sách được công bố; không chuyển tiền giữa người dùng, không rút tiền tự động.</p>
  <p class="sub">• Ưu đãi, thời hạn sử dụng số dư, hoàn tiền mặt: <b>chưa áp dụng</b> cho tới khi có chính sách chính thức.</p>
  <p class="sub">• Dữ liệu thu thập: tên hiển thị, số điện thoại/email đã xác minh, lịch sử giao dịch thẻ. Không chia sẻ cho bên thứ ba ngoài nhà cung cấp hạ tầng/xác thực cần thiết.</p>
  <p class="sub">• Mã QR thanh toán chỉ có hiệu lực ngắn và dùng một lần. Không chụp màn hình gửi người khác.</p>
  <p class="sub">• Mất điện thoại hoặc phát hiện giao dịch lạ: liên hệ quầy để khóa thẻ; số dư được giữ nguyên.</p>
  <button class="btn full section" data-action="closeModal">Đã hiểu</button>`);

export { sendOtp, toE164, icon };
