import { S, setRender, render, go, actions, runCleanups, closeModal, hooks, setUrl, restoreDirty } from './core.js';
import { get, post, setCsrf, ApiError } from './api.js';
import { $, esc, brand, icon, initials, toast } from './ui.js';
import { loginView, onboardingView, passwordChangeView } from './views/auth.js';
import { landingView } from './views/landing.js';
import { customerTitle, customerView, loadCustomer } from './views/customer.js';
import { posTitle, posView, loadPos } from './views/pos.js';
import { ownerTitle, ownerView, loadOwner } from './views/owner.js';

const ROLE_LABEL = { customer: 'Khách hàng', staff: 'Quản lý / nhân viên', owner: 'Chủ cửa hàng' };
const HOME = { customer: '/app', staff: '/pos', owner: '/admin' };

const NAVS = {
  app: [['/app', 'Trang chủ', 'home'], ['/app/card', 'Thẻ QR', 'qr'], ['/app/scan', 'Quét QR', 'camera'], ['/app/history', 'Lịch sử', 'history'], ['/app/profile', 'Tài khoản', 'user']],
  pos: [['/pos', 'Thanh toán', 'qr'], ['/pos/lookup', 'Tra cứu thẻ', 'search'], ['/pos/history', 'Giao dịch', 'history'], ['/pos/profile', 'Tài khoản', 'user']],
  admin: [['/admin', 'Tổng quan', 'home'], ['/admin/members', 'Thành viên', 'users'], ['/admin/transactions', 'Giao dịch', 'history'], ['/admin/menu', 'Menu', 'cup'], ['/admin/reports', 'Báo cáo', 'chart'], ['/admin/settings', 'Cài đặt', 'settings']],
};

export const section = (p = S.path) => (p.startsWith('/pos') ? 'pos' : p.startsWith('/admin') ? 'admin' : 'app');

function allowed(sec) {
  const r = S.me?.active_role;
  if (sec === 'app') return true; // ví của chính mình luôn xem được
  if (sec === 'pos') return r === 'staff' || r === 'owner';
  if (sec === 'admin') return r === 'owner';
  return false;
}

export async function loadMe() {
  try {
    S.me = await get('/api/me');
    setCsrf(S.me.csrf_token);
  } catch (e) {
    S.me = null;
    if (!(e instanceof ApiError) || !['AUTH_REQUIRED', 'AUTH_EXPIRED'].includes(e.code)) throw e;
  }
}

function navHTML(sec) {
  let items = NAVS[sec];
  if (sec === 'pos' && S.me.active_role === 'owner') items = [...items.slice(0, 3), ['/admin', 'Quản trị', 'settings']];
  if (sec === 'admin' && !S.me.store?.menu_enabled) items = items.filter(([p]) => p !== '/admin/menu');
  return items.map(([p, t, i]) => `<button class="${S.path === p || (p !== '/' + sec && p.length > 4 && S.path.startsWith(p + '/')) ? 'active' : ''}" data-nav="${p}" ${S.path === p ? 'aria-current="page"' : ''}>${icon(i)}${t}</button>`).join('');
}

function title(sec) {
  return sec === 'pos' ? posTitle() : sec === 'admin' ? ownerTitle() : customerTitle();
}

function shell(sec, content) {
  const me = S.me;
  const roleLabel = sec === 'pos' && me.active_role === 'owner' ? 'Chủ cửa hàng · Quầy' : ROLE_LABEL[me.active_role];
  return `<div class="shell"><aside class="side">${brand()}<div><div class="role">${esc(roleLabel)}</div><nav class="nav" aria-label="Điều hướng chính">${navHTML(sec)}</nav>
    ${me.active_role === 'owner' && sec === 'admin' ? `<nav class="nav" style="margin-top:12px"><button data-nav="/pos">${icon('qr')}Mở quầy thanh toán</button></nav>` : ''}</div>
    <div class="sidefoot"><nav class="nav"><button data-action="logout">${icon('logout')} Đăng xuất</button></nav><small>${esc(me.store?.name || 'LAM COFFEE')} · v0.1</small></div></aside>
    <main class="main" id="main"><div class="mobilehead">${brand()}<div class="right"><span class="badge-role">${esc(roleLabel)}</span><button class="btn ghost" data-action="logout" aria-label="Đăng xuất">${icon('logout', 18)}</button></div></div>
    <header class="top"><div><div class="eyebrow">LAM MEMBERSHIP / ${esc(roleLabel)}</div><h1>${esc(title(sec))}</h1></div>
    <div class="profile"><div class="avatar">${initials(me.user.display_name)}</div><div><b>${esc(me.user.display_name)}</b><br><small>${esc(ROLE_LABEL[me.active_role])}</small></div></div></header>
    ${content}</main><nav class="mobilebar" aria-label="Điều hướng">${navHTML(sec)}</nav></div>`;
}

function banners() {
  let h = '';
  if (S.config?.demo) {
    h += '<div class="demo demoline">BẢN DEMO • DỮ LIỆU GIẢ LẬP • KHÔNG GIAO DỊCH TIỀN THẬT <button class="link" data-action="demoReset">Đặt lại dữ liệu</button></div>';
  } else if (S.config?.dev) h += '<div class="demo">MÔI TRƯỜNG PHÁT TRIỂN • DỮ LIỆU DEMO • KHÔNG GIAO DỊCH TIỀN THẬT</div>';
  if (!S.online) h += '<div class="offline" role="alert">Mất kết nối mạng. Không thể thanh toán, nạp tiền hoặc hiện mã QR khi offline.</div>';
  return h;
}

/** Bảng trên điện thoại hiển thị dạng thẻ dọc: gắn nhãn cột vào từng ô (CSS .stack dùng data-l). */
function labelTables(root) {
  for (const t of root.querySelectorAll('table.stack')) {
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    for (const tr of t.querySelectorAll('tbody tr')) [...tr.children].forEach((td, i) => { if (!td.dataset.l) td.dataset.l = heads[i] || ''; });
  }
}

let loadSeq = 0;
function doRender() {
  const app = $('#app');
  const p = S.path;
  if (!S.me) {
    // Quét mã QR của quán khi chưa đăng nhập: nhớ lại để đăng nhập xong mở trang tự thanh toán.
    if (p === '/pay') { try { sessionStorage.setItem('lam_after_login', '/app/pay'); } catch { /* bỏ qua */ } setUrl('/login'); S.path = '/login'; return doRender(); }
    if (p !== '/login') {
      if (p !== '/') { setUrl('/'); S.path = '/'; }
      document.title = 'LAM COFFEE • Thẻ thành viên trả trước';
      app.innerHTML = banners() + landingView();
      return;
    }
    document.title = 'Đăng nhập • LAM COFFEE';
    app.innerHTML = banners() + loginView();
    return;
  }
  if (S.me.user.needs_password_change) {
    if (p !== '/onboarding') { setUrl('/onboarding'); S.path = '/onboarding'; }
    document.title = 'Đổi mật khẩu • LAM COFFEE';
    app.innerHTML = banners() + passwordChangeView();
    return;
  }
  if (S.me.user.needs_onboarding) {
    if (p !== '/onboarding') { setUrl('/onboarding'); S.path = '/onboarding'; }
    document.title = 'Hoàn thiện hồ sơ • LAM COFFEE';
    app.innerHTML = banners() + onboardingView();
    return;
  }
  const sec = section(p);
  let intent = null;
  try { intent = sessionStorage.getItem('lam_after_login'); } catch { /* bỏ qua */ }
  if (p === '/pay' || (intent && (p === '/' || p === '/login' || p === '/onboarding'))) {
    try { sessionStorage.removeItem('lam_after_login'); } catch { /* bỏ qua */ }
    setUrl('/app/pay'); S.path = '/app/pay'; hooks.refresh(); return doRender();
  }
  if (p === '/' || p === '/login' || p === '/onboarding' || !allowed(sec)) {
    const home = HOME[S.me.active_role] || '/app';
    setUrl(home); S.path = home;
    return doRender();
  }
  const view = sec === 'pos' ? posView : sec === 'admin' ? ownerView : customerView;
  document.title = title(sec) + ' • LAM COFFEE';
  const focusId = document.activeElement?.id;
  app.innerHTML = banners() + shell(sec, view());
  labelTables(app);
  restoreDirty(app);
  if (focusId && focusId !== 'main') document.getElementById(focusId)?.focus?.();
}
setRender(doRender);

/** Tải dữ liệu cho màn hình hiện tại rồi vẽ lại. */
export async function refresh() {
  if (!S.me) {
    render();
    // Trang chủ: lấy cấu hình mới nhất (vd. % tặng khi nạp vừa đổi); chỉ vẽ lại khi có thay đổi
    // để không xóa nội dung người dùng đang nhập ở màn khác.
    if (S.path === '/') {
      try {
        const c = await get('/api/auth/config');
        if (JSON.stringify(c) !== JSON.stringify(S.config)) { S.config = c; if (S.path === '/' && !S.me) render(); }
      } catch { /* giữ cấu hình cũ */ }
    }
    return;
  }
  if (S.me.user.needs_onboarding || S.me.user.needs_password_change) return render();
  const seq = ++loadSeq;
  const sec = section();
  try {
    const loader = sec === 'pos' ? loadPos : sec === 'admin' ? loadOwner : loadCustomer;
    await loader(S.path);
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'AUTH_REQUIRED' || e.code === 'AUTH_EXPIRED')) { S.me = null; toast(e.message, 'error'); }
    else if (e instanceof ApiError && e.code === 'FORBIDDEN') { await loadMe(); }
    else toast(e.message || 'Không tải được dữ liệu.', 'error');
  }
  if (seq === loadSeq) render();
}

// Điều hướng luôn kéo dữ liệu mới từ server (không tin cache client cho số dư).
window.addEventListener('popstate', () => { if (!/^\/(app|pos|admin|login|onboarding)/.test(location.pathname)) return; runCleanups(); closeModal(); S.path = location.pathname; render(); refresh(); });

actions.logout = async () => {
  try { await post('/api/auth/logout'); } catch { /* vẫn đăng xuất phía client */ }
  runCleanups();
  S.me = null; S.data = {};
  setCsrf('');
  go('/', { replace: true });
};

export async function switchRole(role) {
  await post('/api/auth/role', { role });
  await loadMe();
  S.data = {};
  go(HOME[role], { replace: true });
}
// Chỉ bản demo tĩnh (config.demo do API giả lập trả về; server thật không bao giờ bật).
actions.demoSwitch = async (el) => {
  try { await post('/api/demo/switch', { phone: el.dataset.phone }); await loadMe(); S.data = {}; go('/', { replace: true }); }
  catch (e) { toast(e.message, 'error'); }
};
actions.demoReset = async () => { await post('/api/demo/reset'); S.me = null; S.data = {}; go('/login', { replace: true }); toast('Đã đặt lại dữ liệu demo.'); };

hooks.refresh = refresh;
hooks.loadMe = loadMe;
hooks.switchRole = switchRole;
actions.switchRole = (el) => switchRole(el.dataset.role).catch((e) => toast(e.message, 'error'));

window.addEventListener('online', () => { S.online = true; render(); refresh(); });
window.addEventListener('offline', () => { S.online = false; render(); });
// Khi quay lại app: làm mới số dư từ server (C06).
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me) refresh(); });

async function boot() {
  try {
    const [cfg] = await Promise.all([get('/api/auth/config'), loadMe()]);
    S.config = cfg;
  } catch (e) {
    $('#app').innerHTML = `<div class="loginright" style="min-height:100vh"><div class="loginbox panel" style="text-align:center">${brand()}<h2 style="margin-top:20px">Không kết nối được máy chủ</h2><p class="sub">${esc(e.message)}</p><a class="btn full section" href="/">Thử lại</a></div></div>`;
    return;
  }
  const qs = new URLSearchParams(location.search);
  if (qs.get('error') === 'google') toast('Đăng nhập Google không thành công. Vui lòng thử lại.', 'error');
  if (qs.get('linked') === 'google') toast('Đã liên kết tài khoản Google.');
  if (qs.get('link_error')) toast(qs.get('link_error') === 'IDENTITY_CONFLICT' ? 'Tài khoản Google này đã gắn với tài khoản khác. Vui lòng liên hệ quầy.' : 'Không liên kết được Google.', 'error');
  if (location.search) setUrl(location.pathname);
  render();
  refresh();
  try {
    if (!S.config?.demo_embedded && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  } catch { /* trình duyệt chặn service worker */ }
}
boot();
