import { S, render, actions, forms, changes, inputs, openModal, updateModal, closeModal, busy, field, cleanups, hooks, go } from '../core.js';
import { get, post, newKey } from '../api.js';
import { card, esc, icon, money, num, txlist, toast, dt, kindLabel, sign, methodLabel, pager, KINDS, bonusPct, estimateBonus, topupPresets } from '../ui.js';
import { sendOtp } from './auth.js';
import { startCamera, stopCamera } from '../camera.js';
import { loadMenu, menuPicker, cartLines, cartTotal, cartOrder, clearCart, onCart, PICKER_OPTS } from '../menu.js';

PICKER_OPTS.pay = { title: 'Chọn món đã gọi', sub: 'Bấm món bạn đã gọi, hệ thống tự tính tiền. Hoặc bỏ qua và nhập số tiền hóa đơn.' };
const payCart = () => cartLines('pay').length > 0;
onCart.pay = () => { const y = PY(); y.amount = payCart() ? String(cartTotal('pay')) : ''; y.key = null; const el = document.getElementById('payform'); if (el) el.outerHTML = payForm(D().wallet); };

const D = () => (S.data.c ||= { wallet: null, tx: null, txKind: '', txPage: 1, qr: null });

export function customerTitle() {
  const p = S.path;
  if (p === '/app') return `Chào ${S.me.user.display_name}!`;
  return { '/app/scan': 'Quét mã QR thanh toán', '/app/pay': 'Thanh toán tại LAM COFFEE', '/app/card': 'Thẻ thành viên của bạn', '/app/topup': 'Nạp tiền vào thẻ', '/app/history': 'Lịch sử giao dịch', '/app/profile': 'Tài khoản' }[p] || 'LAM COFFEE';
}

export async function loadCustomer(path) {
  const d = D();
  const jobs = [get('/api/me/wallet').then((w) => { d.wallet = w; })];
  if (path === '/app' || path === '/app/topup' || path === '/app/card' || path === '/app/pay') jobs.push(get('/api/me/loyalty').then((l) => { d.loyalty = l; }).catch(() => undefined));
  if (path === '/app/history') jobs.push(get(`/api/me/transactions?page=${d.txPage}${d.txKind ? '&kind=' + d.txKind : ''}`).then((t) => { d.tx = t; }));
  await Promise.all(jobs);
  if (path === '/app') startHomePolling();
  if (path === '/app/card') queueMicrotask(() => startQr());
  if (path === '/app/scan') { d.scanErr = ''; cleanups.add(stopCamera); }
  if (path === '/app/topup' && S.me.store?.bank_transfer) { try { d.bankQr = await get('/api/me/bank-qr'); } catch { d.bankQr = null; } }
  if (path === '/app/pay' && S.me.store?.self_pay_enabled) { try { await loadMenu(true); } catch { /* vẫn nhập số tiền được */ } }
}

/** C06: làm mới số dư định kỳ khi đang mở app (không giả lập cập nhật tiền phía client). */
function startHomePolling() {
  const t = setInterval(async () => {
    if (document.visibilityState !== 'visible' || !navigator.onLine || S.path !== '/app') return;
    try { const w = await get('/api/me/wallet'); if (JSON.stringify(w) !== JSON.stringify(D().wallet)) { D().wallet = w; render(); } } catch { /* bỏ qua */ }
  }, 20000);
  cleanups.add(() => clearInterval(t));
}

const loading = '<div class="mainload"><div class="spinner" role="status" aria-label="Đang tải"></div></div>';

export function customerView() {
  const d = D();
  const w = d.wallet;
  if (!w) return loading;
  const me = S.me.user;
  const L = d.loyalty;
  const cardData = { name: me.display_name, code: w.card.code, balance: w.balance, status: w.card.status, tier: L?.tier };
  const totalTop = L?.tier?.total_topup || 0;
  const locked = w.card.status !== 'active';
  const lockedNote = locked ? `<div class="notice error" role="alert">Thẻ đang bị khóa. Số dư vẫn được giữ nguyên. Vui lòng liên hệ quầy${S.me.store?.support_phone ? ' (' + esc(S.me.store.support_phone) + ')' : ''}.</div>` : '';
  const p = S.path;

  if (p === '/app') {
    const pend = w.pending_topups.length ? `<div class="notice warnbox">Bạn có ${w.pending_topups.length} yêu cầu nạp đang chờ quầy xác nhận (${w.pending_topups.map((x) => money(x.amount)).join(', ')}). Số dư chỉ tăng sau khi nhân viên xác nhận đã nhận tiền.</div>` : '';
    const p0 = topupPresets(S.me.store)[0], eb = estimateBonus(S.me.store, p0, totalTop);
    const promo = eb.pct ? `<button class="promo" data-nav="/app/topup"><b>Tặng ${eb.pct}% khi nạp</b><span>Nạp ${money(p0)} nhận ${money(p0 + eb.amount)} vào thẻ${S.me.store.bonus_min_topup ? ` · áp dụng từ ${money(S.me.store.bonus_min_topup)}` : ''}</span></button>` : '';
    return `${lockedNote}${promo}<div class="grid"><div>${card(cardData, { topupBtn: true })}<div class="quick four">
      <button data-nav="/app/card">${icon('qr')}Hiện mã QR</button><button data-nav="/app/topup">${icon('plus')}Nạp tiền</button><button data-nav="/app/history">${icon('history')}Lịch sử</button>${S.me.store?.self_pay_enabled ? `<button data-nav="/app/scan">${icon('camera')}Quét QR</button>` : `<button data-nav="/app/profile">${icon('card')}Thông tin thẻ</button>`}</div>${pend}</div>
      <div class="panel"><div class="headrow"><h2>Thanh toán không tiền mặt</h2>${locked ? '<span class="chip bad">Thẻ khóa</span>' : '<span class="chip">Sẵn sàng</span>'}</div>
      <p class="muted">Khi gọi món, mở mã QR của thẻ để nhân viên quét. Bạn không cần đọc số điện thoại.</p>
      <button class="btn full section" data-nav="/app/card" ${locked ? 'disabled' : ''}>${icon('qr', 22)} Mở mã QR thanh toán</button>
      ${S.me.store?.self_pay_enabled ? `<button class="btn alt full section" data-nav="/app/scan" ${locked ? 'disabled' : ''}>${icon('camera', 22)} Quét mã QR của quán để trả tiền</button>` : ''}
      <div class="notice">Tiền chỉ bị trừ sau khi nhân viên nhập đúng hóa đơn và xác nhận.</div></div></div>
      ${L ? loyaltyPanels(L) : ''}
      <div class="grid section"><div class="panel"><div class="headrow"><h2>Giao dịch gần đây</h2><button class="link" data-nav="/app/history">Xem tất cả</button></div>
      ${txlist(w.recent, { empty: 'Chưa có giao dịch. Nạp tiền tại quầy để bắt đầu dùng thẻ.' })}</div>
      <div class="banner"><div><div class="eyebrow">LAM MEMBERSHIP</div><h2>Cà phê ngon, thanh toán gọn.</h2><p class="muted">Một chiếc thẻ điện tử cho những lần ghé LAM.</p></div><div class="mark" aria-hidden="true">${icon('cup', 52)}</div></div></div>`;
  }

  if (p === '/app/card') {
    const q = d.qr;
    let qrPanel;
    if (locked) qrPanel = '<div class="notice error">Thẻ đang khóa. Không thể tạo mã thanh toán. Vui lòng liên hệ quầy.</div>';
    else if (!S.online) qrPanel = '<div class="notice error">Mất kết nối. Mã QR chỉ được tạo khi có mạng để đảm bảo an toàn.</div>';
    else if (!q || q.error) qrPanel = q?.error ? `<div class="notice error">${esc(q.error)}</div><button class="btn full" data-action="qrRefresh">Thử lại</button>` : loading;
    else if (q.status === 'scanned') qrPanel = `<div class="notice success" role="status"><b>Nhân viên đã quét mã.</b><br>Vui lòng kiểm tra số tiền hóa đơn tại quầy. Số dư sẽ cập nhật ngay sau khi nhân viên xác nhận.</div>
      ${q.result ? `<div class="receipt" role="status"><span class="tick">${icon('check')}</span><div><b>${esc(kindLabel(q.result.kind))} ${sign(q.result.kind)}${money(q.result.amount)}</b><br>Số dư mới: <b>${money(q.result.balance_after)}</b><br><small>${esc(q.result.code)}</small></div></div>` : '<div class="spinner section" aria-label="Đang chờ quầy xác nhận"></div>'}
      <button class="btn alt full section" data-action="qrRefresh">Tạo mã mới</button>`;
    else qrPanel = `<div class="qrbox${q.left <= 0 ? ' dim' : ''}" role="img" aria-label="Mã QR thanh toán, hết hạn sau ${q.left} giây">${q.svg}</div>
      <div class="countdown" aria-hidden="true"><span style="width:${Math.max(0, (q.left / q.ttl) * 100)}%"></span></div>
      <p class="sub" aria-live="polite" id="qrleft">${q.left > 0 ? `Mã tự làm mới sau ${q.left}s` : 'Đang làm mới mã…'}</p>
      <div class="section"><small>Mã thẻ</small><br><b class="cardcode">${esc(w.card.code)}</b></div>
      <div class="section"><small>Mã xác nhận (đọc cho nhân viên nếu camera quầy lỗi)</small><br><span class="shortcode" data-testid="short-code">${esc(q.short_code.slice(0, 3) + ' ' + q.short_code.slice(3))}</span></div>
      <button class="btn alt full section" data-action="qrRefresh">Làm mới mã QR</button>`;
    return `<div class="grid qrgrid"><div class="qrcard">${card(cardData)}<div class="notice">Mã thẻ: ${esc(w.card.code)} · ${locked ? 'Đang khóa' : 'Đang hoạt động'}</div>
      <div class="notice">Mã QR thay đổi mỗi ${d.qr?.ttl || 60} giây và chỉ dùng được một lần. Không chụp màn hình gửi người khác.</div></div>
      <div class="panel qrpanel" style="text-align:center"><span class="eyebrow">Mã thanh toán</span><h2>Đưa mã này cho nhân viên</h2>${qrPanel}</div></div>`;
  }

  if (p === '/app/scan') return scanView(locked, lockedNote);
  if (p === '/app/pay') return payView(w, locked, lockedNote);

  if (p === '/app/topup') {
    const presets = topupPresets(S.me.store);
    const tmin = S.me.store?.topup_min;
    return `${lockedNote}<div class="grid"><div class="panel"><h2>Chọn số tiền nạp</h2><p class="sub">Số dư hiện tại: <b>${money(w.balance)}</b></p>
      ${L?.tier ? `<div class="notice promo-note"><b>Hạng ${esc(L.tier.name)}</b>: tặng ${bonusPct(S.me.store)}% ưu đãi${L.tier.extra_percent ? ` + ${L.tier.extra_percent}% theo hạng` : ''} mỗi lần nạp${tmin ? ` · nạp tối thiểu ${money(tmin)}` : ''}. Tiền tặng cộng ngay khi quầy xác nhận đã nhận tiền.${L.tier.next ? `<br>Nạp thêm <b>${money(L.tier.next.remaining)}</b> để lên hạng ${esc(L.tier.next.name)} (+${L.tier.next.extra_percent}%).` : ''}</div>` : bonusPct(S.me.store) ? `<div class="notice promo-note"><b>Ưu đãi: tặng ${bonusPct(S.me.store)}% mỗi lần nạp</b>${tmin ? ` · nạp tối thiểu ${money(tmin)}` : ''}.</div>` : ''}
      <div class="quick ${presets.length >= 4 ? 'four' : ''}">${presets.map((n) => { const e = estimateBonus(S.me.store, n, totalTop); return `<button type="button" data-action="presetTopup" data-v="${n}">${money(n)}${e.amount ? `<small class="getx">nhận ${money(n + e.amount)}</small>` : ''}</button>`; }).join('')}</div>
      <form data-form="topupRequest" novalidate><div class="field"><label for="customerAmount">Số tiền khác (VNĐ)</label><input id="customerAmount" name="amount" inputmode="numeric" pattern="[0-9]*" placeholder="${tmin ? num(tmin) : '1.000.000'}" required ${locked ? 'disabled' : ''}></div>
      <div class="field"><label for="payMethod">Phương thức</label><select id="payMethod" name="method"><option value="counter">Nạp tại quầy (tiền mặt / chuyển khoản tại quầy)</option><option disabled>Chuyển khoản QR ngân hàng (giai đoạn 2)</option></select></div>
      <button class="btn full" type="submit" ${locked ? 'disabled' : ''}>Tạo yêu cầu nạp tiền</button></form></div>
      ${bankPanel(d.bankQr)}
      <div class="panel"><h2>Cách nạp tiền</h2><p class="sub">1. Chọn số tiền mong muốn và tạo yêu cầu.</p><p class="sub">2. Mở mã QR thẻ cho nhân viên và thanh toán tại quầy.</p><p class="sub">3. Nhân viên xác nhận đã nhận đủ tiền. Số dư mới xuất hiện trong tài khoản.</p>
      <div class="notice">Tạo yêu cầu <b>không</b> làm tăng số dư. Yêu cầu tự hết hạn sau 24 giờ.</div>
      <h3 class="section">Yêu cầu đang chờ</h3>${w.pending_topups.length ? w.pending_topups.map((r) => `<div class="lineitem"><div><b>${money(r.amount)}</b><br><small>Tạo ${dt(r.created_at)} · hết hạn ${dt(r.expires_at)}</small></div><button class="btn ghost" data-action="cancelTopup" data-id="${esc(r.id)}">Hủy</button></div>`).join('') : '<div class="empty">Không có yêu cầu nào.</div>'}</div></div>`;
  }

  if (p === '/app/history') {
    const t = d.tx;
    return `<div class="panel"><div class="headrow"><div><h2>Giao dịch của bạn</h2><p class="sub">${t ? t.total : 0} giao dịch</p></div>
      <select style="width:auto" aria-label="Lọc giao dịch" data-change="txFilter"><option value="">Tất cả</option>${KINDS.map((k) => `<option value="${k}" ${d.txKind === k ? 'selected' : ''}>${kindLabel(k, true)}</option>`).join('')}</select></div>
      ${t ? txlist(t.items, { empty: 'Chưa có giao dịch phù hợp.' }) + pager(t.page, t.total, 20, 'txPage') : loading}</div>`;
  }

  // Tài khoản
  const ids = S.me.identities;
  const roles = S.me.roles;
  return `<div class="grid"><div class="panel"><h2>Thông tin tài khoản</h2>
    <div class="lineitem"><span>Họ tên</span><b>${esc(me.display_name)}</b></div>
    <div class="lineitem"><span>Số điện thoại</span><b>${ids.phone ? esc(ids.phone.masked) + (ids.phone.verified ? '' : ' (chưa xác minh)') : 'Chưa liên kết'}</b></div>
    <div class="lineitem"><span>Google</span><b>${ids.google ? esc(ids.google.masked) : 'Chưa liên kết'}</b></div>
    <div class="lineitem"><span>Mã thẻ</span><b class="cardcode">${esc(w.card.code)}</b></div>
    <div class="lineitem"><span>Trạng thái thẻ</span>${w.card.status === 'active' ? '<span class="chip">Hoạt động</span>' : '<span class="chip bad">Đã khóa</span>'}</div>
    <div class="actions section"><button class="btn alt" data-action="changePw">Đổi mật khẩu</button>${!ids.phone && S.config?.otp_login ? '<button class="btn ghost" data-action="linkPhone">Liên kết số điện thoại</button>' : ''}${!ids.google && S.config?.google ? '<a class="btn ghost" href="/api/auth/google/start?purpose=link">Liên kết Google</a>' : ''}</div>
    <p class="sub">Quên mật khẩu: bấm "Quên mật khẩu?" ở màn đăng nhập, quán sẽ đặt lại về số điện thoại. Muốn đổi số điện thoại, vui lòng liên hệ quầy.</p></div>
    <div class="panel"><h2>Bảo mật & hỗ trợ</h2><p class="sub">Phát hiện giao dịch bất thường hoặc mất điện thoại? Liên hệ quầy để khóa thẻ — số dư được giữ nguyên.${S.me.store?.support_phone ? ' Hotline: <b>' + esc(S.me.store.support_phone) + '</b>.' : ''}</p>
    ${roles.length > 1 ? `<h3 class="section">Chuyển ngữ cảnh làm việc</h3><p class="sub">Chỉ hiện các vai trò chủ quán đã cấp cho bạn.</p><div class="actions">${roles.filter((r) => r !== 'customer').map((r) => `<button class="btn alt" data-action="switchRole" data-role="${r}">${r === 'owner' ? 'Chủ cửa hàng' : 'Quầy / nhân viên'}</button>`).join('')}</div>` : ''}
    <button class="btn ghost full section" data-action="showTerms">Điều khoản & chính sách</button>
    <button class="btn ghost full section" data-action="logout">Đăng xuất</button></div></div>`;
}

// ---------- QR động ----------
let qrTimer, qrPoll, qrSeq = 0;
function stopQr() { clearInterval(qrTimer); clearInterval(qrPoll); qrSeq++; }

async function startQr() {
  stopQr();
  const d = D();
  if (S.path !== '/app/card' || d.wallet?.card.status !== 'active' || !navigator.onLine) { render(); return; }
  const seq = ++qrSeq;
  try {
    const q = await post('/api/me/card/qr');
    if (seq !== qrSeq || S.path !== '/app/card') return;
    d.qr = { ...q, left: q.ttl, status: 'active', issuedBalanceTx: d.wallet?.recent?.[0]?.id || null };
  } catch (e) {
    if (seq !== qrSeq) return;
    d.qr = { error: e.message };
    render();
    return;
  }
  render();
  const started = Date.now();
  qrTimer = setInterval(() => {
    const q = D().qr;
    if (!q || q.status !== 'active') return;
    q.left = Math.max(0, Math.round(q.ttl - (Date.now() - started) / 1000));
    const el = document.getElementById('qrleft');
    const bar = document.querySelector('.countdown span');
    if (el) el.textContent = q.left > 0 ? `Mã tự làm mới sau ${q.left}s` : 'Đang làm mới mã…';
    if (bar) bar.style.width = (q.left / q.ttl) * 100 + '%';
    if (q.left <= 0) {
      if (document.visibilityState === 'visible' && navigator.onLine) startQr();
      else { stopQr(); render(); }
    }
  }, 1000);
  qrPoll = setInterval(async () => {
    const q = D().qr;
    if (!q || document.visibilityState !== 'visible') return;
    try {
      if (q.status === 'active') {
        const st = await get('/api/me/card/qr/' + q.id);
        if (st.status === 'scanned') { q.status = 'scanned'; clearInterval(qrTimer); render(); }
      } else if (q.status === 'scanned' && !q.result) {
        const w = await get('/api/me/wallet');
        const latest = w.recent?.[0];
        if (latest && latest.id !== q.issuedBalanceTx) {
          // Nạp có khuyến mãi tạo 2 giao dịch (nạp + tặng): hiển thị gộp.
          const topupTx = latest.kind === 'BONUS' ? w.recent.find((t) => t.kind === 'TOPUP') : null;
          q.result = topupTx ? { ...topupTx, kind: 'TOPUP', amount: topupTx.amount + latest.amount, balance_after: latest.balance_after, code: topupTx.code + ' + ' + latest.code } : latest;
          D().wallet = w; clearInterval(qrPoll); render();
        }
        if (Date.now() - started > 6 * 60_000) clearInterval(qrPoll);
      }
    } catch { /* tạm mất mạng: thử lại lần sau */ }
  }, 2500);
  cleanups.add(stopQr);
}
actions.qrRefresh = () => { D().qr = null; render(); startQr(); };

// ---------- Nạp tiền ----------
actions.presetTopup = (el) => { const i = document.getElementById('customerAmount'); if (i) { i.value = el.dataset.v; i.focus(); } };

forms.topupRequest = async (f) => {
  const raw = field(f, 'amount').replace(/[.\s,đ]/g, '');
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) { toast('Nhập số tiền hợp lệ (số nguyên VNĐ).', 'error'); return; }
  await busy(f.querySelector('button[type=submit]'), async () => {
    try {
      const r = await post('/api/me/topup-requests', { amount: Number(raw) });
      f.reset();
      await hooks.refresh();
      openModal('Yêu cầu nạp tiền tại quầy', `<div class="summary"><div><small>Mã thẻ</small><br><b class="cardcode">${esc(r.card_code)}</b></div><div style="text-align:right"><small>Số tiền</small><div class="money" style="font-size:24px">${money(r.amount)}</div></div></div>
        ${(() => { const e = estimateBonus(S.me.store, r.amount, D().loyalty?.tier?.total_topup || 0); return e.amount ? `<div class="notice promo-note">Khi quầy xác nhận, bạn được tặng thêm <b>${money(e.amount)}</b> (${e.pct}%) — tổng ${money(r.amount + e.amount)} vào thẻ.</div>` : ''; })()}
        <div class="notice warnbox">Đang chờ xác nhận. Yêu cầu này <b>chưa</b> ghi nhận tiền vào thẻ. Đưa mã QR cho nhân viên và thanh toán tại quầy.</div>
        <button class="btn full" data-action="goCard">Mở mã QR thẻ</button>`);
    } catch (e) { toast(e.message, 'error'); }
  });
};
actions.goCard = () => { closeModal(); go('/app/card'); };
actions.cancelTopup = async (el) => {
  await busy(el, async () => {
    try { await post(`/api/me/topup-requests/${el.dataset.id}/cancel`); toast('Đã hủy yêu cầu nạp.'); await hooks.refresh(); } catch (e) { toast(e.message, 'error'); }
  });
};

// ---------- Lịch sử ----------
changes.txFilter = (el) => { const d = D(); d.txKind = el.value; d.txPage = 1; d.tx = null; render(); hooks.refresh(); };
actions.txPage = (el) => { const d = D(); d.txPage = Number(el.dataset.page); hooks.refresh(); };

actions.txDetail = (el) => {
  const id = el.dataset.id;
  const sec = S.path.split('/')[1];
  if (sec === 'admin') return actions.adminTxDetail?.(el);
  if (sec === 'pos') return actions.posTxDetail?.(el);
  const d = D();
  const t = [...(d.tx?.items || []), ...(d.wallet?.recent || [])].find((x) => x.id === id);
  if (!t) return;
  openModal('Chi tiết ' + t.code, `
    <div class="lineitem"><span>Loại</span><b>${esc(kindLabel(t.kind))}</b></div>
    <div class="lineitem"><span>Số tiền</span><b class="${t.kind === 'DEBIT' ? 'minus' : 'plus'}">${sign(t.kind)}${money(t.amount)}</b></div>
    ${t.balance_before != null ? `<div class="lineitem"><span>Số dư trước → sau</span><b>${money(t.balance_before)} → ${money(t.balance_after)}</b></div>` : `<div class="lineitem"><span>Số dư sau</span><b>${money(t.balance_after)}</b></div>`}
    <div class="lineitem"><span>Thời gian</span><b>${dt(t.created_at)}</b></div>
    <div class="lineitem"><span>Cửa hàng</span><b>${esc(S.me.store?.name || 'LAM COFFEE')}</b></div>
    ${t.payment_method ? `<div class="lineitem"><span>Phương thức</span><b>${esc(methodLabel(t.payment_method))}</b></div>` : ''}
    ${t.original_code ? `<div class="lineitem"><span>Hoàn cho giao dịch</span><b>${esc(t.original_code)}</b></div>` : ''}
    <div class="lineitem"><span>Trạng thái</span><span class="chip">Thành công</span></div>
    ${t.reason || t.note ? `<p class="sub section">${esc(t.reason || t.note)}</p>` : ''}
    <div class="notice">Giao dịch bất thường? Liên hệ quầy và cung cấp mã ${esc(t.code)}.</div>`);
};

// ---------- Liên kết SĐT ----------
actions.linkPhone = () => {
  openModal('Liên kết số điện thoại', `<form data-form="linkStart" novalidate><div class="field"><label for="lphone">Số điện thoại</label><input id="lphone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required placeholder="090 123 4567"></div>
    <button class="btn full" type="submit">Gửi mã xác minh</button></form><p class="sub section">Vì bảo mật, bạn cần đăng nhập trong vòng 15 phút gần đây.</p>`);
};
let linkChallenge = '';
forms.linkStart = async (f) => {
  await busy(f.querySelector('button'), async () => {
    try {
      const r = await sendOtp(field(f, 'phone'), 'link');
      linkChallenge = r.challenge_id;
      updateModal(`<form data-form="linkVerify" novalidate><div class="field"><label for="lotp">Mã OTP</label><input id="lotp" name="code" class="otpinput" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required></div>
        ${r.devCode ? `<div class="notice">Mã dev: <b>${esc(r.devCode)}</b></div>` : ''}<button class="btn full" type="submit">Xác nhận liên kết</button></form>`);
      document.getElementById('lotp')?.focus();
    } catch (e) { toast(e.message, 'error'); }
  });
};
forms.linkVerify = async (f) => {
  await busy(f.querySelector('button'), async () => {
    try {
      await post('/api/auth/phone/verify', { challenge_id: linkChallenge, code: field(f, 'code'), purpose: 'link' });
      closeModal(); toast('Đã liên kết số điện thoại.');
      await hooks.loadMe(); render();
    } catch (e) { toast(e.message, 'error'); }
  });
};

// ---------- Tự thanh toán (khách quét mã QR của quán) ----------
const PAY_PRESETS = [35000, 45000, 55000, 100000];
const PY = () => (S.data.pay ||= { amount: '', note: '', key: null, done: null, err: '' });

function payView(w, locked, lockedNote) {
  const y = PY();
  if (y.done) return paidView(y.done);
  if (!S.me.store?.self_pay_enabled) return '<div class="panel"><h2>Tự thanh toán đang tắt</h2><p class="sub">Quán đang tạm tắt thanh toán bằng mã QR. Vui lòng mở <b>Thẻ QR</b> để nhân viên quét tại quầy.</p><button class="btn full section" data-nav="/app/card">Mở mã QR thẻ</button></div>';
  if (locked) return lockedNote;
  return `${menuPicker('pay', PICKER_OPTS.pay)}<div class="grid${S.data.menu?.length ? ' section' : ''}">${payForm(w)}
    <div class="panel"><h2>Cách tự thanh toán</h2><p class="sub">1. Chọn các món đã gọi (hoặc nhập số tiền hóa đơn).</p><p class="sub">2. Kiểm tra tổng tiền, bấm <b>Thanh toán</b>.</p><p class="sub">3. Đưa màn hình <b>"Đã thanh toán"</b> cho nhân viên xem (có đồng hồ đang chạy để xác nhận).</p>
    <div class="notice">Tiền được trừ ngay từ thẻ của bạn. Nhập nhầm số tiền? Báo nhân viên để quán hoàn lại vào thẻ.</div></div></div>`;
}

/** Tính tiền tự thanh toán: tổng hóa đơn (gross) − voucher = số tiền trừ thẻ (n). */
function payCalc() {
  const y = PY(), w = D().wallet;
  const gross = /^\d+$/.test(y.amount) ? Number(y.amount) : 0;
  const v = (D().loyalty?.vouchers || []).find((x) => x.id === y.voucherId && x.usable);
  const vBad = v && gross && gross < v.min_order;
  const disc = v && !vBad && gross > v.value ? v.value : 0;
  const n = gross - disc;
  const max = S.me.store.self_pay_max;
  const msg = !gross ? 'Nhập đúng số tiền trên hóa đơn.' : vBad ? `Voucher chỉ dùng cho đơn từ ${money(v.min_order)}. Gọi thêm món để dùng voucher.` : n > w.balance ? `Số dư không đủ (còn ${money(w.balance)}). Nạp thêm tại quầy.` : max && n > max ? `Mỗi lần tự thanh toán tối đa ${money(max)}. Vui lòng thanh toán tại quầy.` : `${disc ? `Voucher giảm ${money(disc)} · ` : ''}Số dư sau thanh toán: ${money(w.balance - n)}`;
  const ok = n > 0 && !vBad && n <= w.balance && !(max && n > max) && S.online;
  return { gross, disc, n, msg, ok, v: disc ? v : null };
}
function voucherPick(list, cur, action) {
  const us = (list || []).filter((x) => x.usable);
  if (!us.length) return '';
  return `<div class="field"><label>Dùng voucher</label><div class="vpick">${us.map((v) => `<button type="button" class="vchip${v.id === cur ? ' on' : ''}" data-action="${action}" data-id="${esc(v.id)}"><b>−${money(v.value)}</b><small>${v.min_order ? 'đơn từ ' + money(v.min_order) + ' · ' : ''}HSD ${dshortTime(v.expires_at)}</small></button>`).join('')}</div></div>`;
}
const dshortTime = (d) => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' }).format(new Date(d));
function payForm(w) {
  const y = PY();
  const { n, msg, ok, disc, gross } = payCalc();
  const fromCart = payCart();
  return `<div class="panel" id="payform"><div class="headrow"><h2>${fromCart ? 'Thanh toán đơn món' : 'Nhập số tiền hóa đơn'}</h2><span class="chip">${esc(S.me.store?.name || 'LAM COFFEE')}</span></div>
    <div class="summary"><div><small>Thẻ</small><br><b class="cardcode">${esc(w.card.code)}</b></div><div style="text-align:right"><small>Số dư hiện tại</small><div class="money balance-good" style="font-size:24px">${money(w.balance)}</div></div></div>
    <div class="field section"><label for="payAmount">${fromCart ? 'Tổng tiền theo đơn món' : 'Số tiền'} (VNĐ)</label><input id="payAmount" class="amountbig" inputmode="numeric" autocomplete="off" value="${y.amount ? num(y.amount) : ''}" placeholder="45.000" data-input="payAmount" ${fromCart ? 'readonly aria-readonly="true"' : ''}></div>
    ${fromCart ? `<div class="orderlines">${cartLines('pay').map((l) => `${l.qty}× ${esc(l.item.name)}`).join(' · ')}</div>` : `<div class="quick four">${PAY_PRESETS.map((v) => `<button type="button" class="${String(v) === y.amount ? 'on' : ''}" data-action="payPreset" data-v="${v}">${num(v)}</button>`).join('')}</div>`}
    ${voucherPick(D().loyalty?.vouchers, y.voucherId, 'payVoucher')}
    <div class="field"><label for="payNote">Số bàn / ghi chú (tuỳ chọn)</label><input id="payNote" maxlength="80" value="${esc(y.note)}" data-input="payNote" placeholder="Bàn 5 · 2 bạc xỉu"></div>
    <div class="notice ${ok || !n ? '' : 'error'}" id="payInfo">${esc(msg)}</div>
    ${y.err ? `<div class="notice error" role="alert">${esc(y.err)}</div>` : ''}
    <button class="btn full" id="payBtn" data-action="payConfirm" ${ok ? '' : 'disabled'}>${gross ? 'Thanh toán ' + money(n) : 'Thanh toán'}</button>${disc ? `<p class="sub" style="text-align:center">Tổng hóa đơn ${money(gross)} − voucher ${money(disc)}</p>` : ''}</div>`;
}

function paidView(t) {
  return `<div class="paid" role="status"><div class="paidtick">${icon('check', 46)}</div><div class="paidlbl">ĐÃ THANH TOÁN</div>
    <div class="paidamt">${money(t.amount)}</div>${t.items?.length ? `<div class="paiditems">${t.items.map((l) => `${l.qty}× ${esc(l.name)}`).join('<br>')}</div>` : ''}<div class="paidname">${esc(S.me.user.display_name)} · <span class="cardcode">${esc(t.card_code || '')}</span></div>
    <div class="paidclock"><span class="livedot" aria-hidden="true"></span><span id="paidClock">${clockNow()}</span></div>
    ${t.discount ? `<div class="paiditems">Voucher −${money(t.discount)}</div>` : ''}${t.vouchers_earned?.length ? `<div class="paidreward">${t.vouchers_earned.map((v) => `🎁 Nhận voucher <b>−${money(v.value)}</b> (${esc(v.title)})${v.min_order ? ` · đơn từ ${money(v.min_order)}` : ''} · HSD ${dshortTime(v.expires_at)}`).join('<br>')}</div>` : ''}
    ${t.rewards?.length ? `<div class="paidreward">${t.rewards.map((r) => `🎉 ${esc(String(r.note).replace('Thưởng nhiệm vụ: ', ''))}: <b>+${money(r.amount)}</b>`).join('<br>')}</div>` : ''}
    <div class="paidmeta">${esc(t.code)} · ${dt(t.created_at)}<br>Số dư còn ${money(t.rewards?.length ? t.rewards[t.rewards.length - 1].balance_after : t.balance_after)}</div>
    <div class="paidhint">Đưa màn hình này cho nhân viên xem</div>
    <button class="btn alt full section" data-action="payDone">Xong</button></div>`;
}
const clockNow = () => new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: '2-digit' }).format(new Date());
function startPaidClock() {
  const t = setInterval(() => { const el = document.getElementById('paidClock'); if (el) el.textContent = clockNow(); else clearInterval(t); }, 1000);
  cleanups.add(() => clearInterval(t));
}

function refreshPayUI() {
  if (!D().wallet) return;
  const { n, msg, ok, gross } = payCalc();
  const btn = document.getElementById('payBtn'), info = document.getElementById('payInfo');
  if (btn) { btn.disabled = !ok; btn.textContent = gross ? 'Thanh toán ' + money(n) : 'Thanh toán'; }
  if (info) { info.textContent = msg; info.classList.toggle('error', !!gross && !ok); }
}
actions.payVoucher = (el) => { const y = PY(); y.voucherId = y.voucherId === el.dataset.id ? null : el.dataset.id; y.key = null; const f = document.getElementById('payform'); if (f) f.outerHTML = payForm(D().wallet); };
inputs.payAmount = (el) => { if (payCart()) return; const y = PY(); y.amount = el.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 9); const shown = y.amount ? num(y.amount) : ''; if (el.value !== shown) el.value = shown; y.key = null; refreshPayUI(); };
inputs.payNote = (el) => { PY().note = el.value; PY().key = null; };
actions.payPreset = (el) => { const y = PY(); y.amount = el.dataset.v; y.key = null; render(); };
actions.payConfirm = () => {
  const y = PY(), w = D().wallet, { n, gross, disc } = payCalc();
  openModal('Xác nhận thanh toán', `<div class="lineitem"><span>Cửa hàng</span><b>${esc(S.me.store?.name || 'LAM COFFEE')}</b></div>
    ${payCart() ? `<div class="lineitem"><span>Đơn món</span><b style="text-align:right;font-weight:600">${cartLines('pay').map((l) => `${l.qty}× ${esc(l.item.name)}`).join('<br>')}</b></div>` : ''}
    ${disc ? `<div class="lineitem"><span>Tổng hóa đơn</span><b>${money(gross)}</b></div><div class="lineitem"><span>Voucher</span><b class="plus">−${money(disc)}</b></div>` : ''}
    <div class="lineitem"><span>Trừ thẻ</span><b style="font-size:22px">${money(n)}</b></div>
    <div class="lineitem"><span>Số dư sau</span><b>${money(w.balance - n)}</b></div>${y.note ? `<div class="lineitem"><span>Ghi chú</span><b>${esc(y.note)}</b></div>` : ''}
    <div class="notice">Kiểm tra đúng số tiền hóa đơn trước khi xác nhận.</div>
    <div class="actions"><button class="btn ghost" data-action="closeModal" style="flex:1">Hủy</button><button class="btn" id="payCommit" data-action="payCommit" style="flex:2">Trừ ${money(n)} từ thẻ</button></div>`);
};
actions.payCommit = async (el) => {
  const y = PY();
  y.key ||= newKey(); // giữ nguyên key khi thử lại => không bao giờ trừ hai lần
  await busy(el, async () => {
    try {
      const pc = payCalc();
      const r = await post('/api/me/pay', { amount: pc.n, note: y.note || undefined, items: payCart() ? cartOrder('pay') : undefined, voucher_id: pc.v ? pc.v.id : undefined }, { 'Idempotency-Key': y.key }, 20000);
      closeModal();
      clearCart('pay');
      Object.assign(y, { done: r.receipt, amount: '', note: '', key: null, err: '', voucherId: null });
      render(); startPaidClock(); hooks.refresh();
    } catch (e) {
      closeModal();
      y.err = e.code === 'NETWORK_UNKNOWN' ? 'Mất kết nối, chưa rõ đã trừ tiền chưa. Bấm Thanh toán lại: hệ thống tự nhận ra và KHÔNG trừ hai lần.' : e.message;
      if (e.code !== 'NETWORK_UNKNOWN') y.key = null;
      if (e.code === 'VOUCHER_INVALID') { y.voucherId = null; try { D().loyalty = await get('/api/me/loyalty'); } catch { /* bỏ qua */ } }
      if (e.code === 'MENU_CHANGED') { try { await loadMenu(true); } catch { /* bỏ qua */ } onCart.pay(); }
      render();
    }
  });
};
actions.payDone = () => { PY().done = null; go('/app'); };

// ---------- Cấp độ thành viên & nhiệm vụ ----------
function loyaltyPanels(L) {
  const t = L.tier;
  const pctNext = t.next ? Math.min(100, Math.round(((t.total_topup - (L.tiers.find((x) => x.name === t.name)?.min_topup || 0)) / Math.max(1, t.next.min_topup - (L.tiers.find((x) => x.name === t.name)?.min_topup || 0))) * 100)) : 100;
  const tierPanel = `<div class="panel"><div class="headrow"><h2>Cấp độ thành viên</h2><span class="chip tierchip lv${t.level}">${esc(t.name)}</span></div>
    <p class="sub">Tổng đã nạp: <b>${money(t.total_topup)}</b>${t.extra_percent ? ` · đang được tặng thêm <b>${t.extra_percent}%</b> mỗi lần nạp` : ''}</p>
    ${t.next ? `<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctNext}"><span style="width:${pctNext}%"></span></div><p class="sub">Nạp thêm <b>${money(t.next.remaining)}</b> để lên hạng <b>${esc(t.next.name)}</b> (tặng thêm ${t.next.extra_percent}%).</p>` : '<p class="sub">Bạn đang ở hạng cao nhất. Cảm ơn bạn đã đồng hành cùng LAM!</p>'}
    <div class="tierlist">${L.tiers.map((x, i) => `<div class="${x.name === t.name ? 'on' : ''}"><b>${esc(x.name)}</b><small>${x.min_topup ? 'từ ' + money(x.min_topup) : 'khi mở thẻ'}</small><small>${x.extra_percent ? '+' + x.extra_percent + '% khi nạp' : (i ? '' : 'ưu đãi chung')}</small></div>`).join('')}</div></div>`;
  const ms = L.missions || [];
  const missionPanel = ms.length ? `<div class="panel"><div class="headrow"><h2>Nhiệm vụ</h2>${L.rewards_total ? `<span class="chip">Đã nhận ${money(L.rewards_total)}</span>` : ''}</div>
    ${ms.map((m) => { const pc = Math.round((m.progress / m.target) * 100); const money1 = m.key === 'spend_month'; return `<div class="mission${m.done ? ' done' : ''}"><div class="mtop"><div><b>${esc(m.title)}</b><br><small>${esc(m.period)} · ${esc(m.desc)}</small></div><span class="mreward">${m.done ? '✓ Đã nhận' : m.reward_type === 'cash' ? '+' + money(m.reward) : '🎁 −' + money(m.reward)}</span></div>
      <div class="progress"><span style="width:${pc}%"></span></div><small class="mcount">${money1 ? `${money(m.progress)} / ${money(m.target)}` : `${m.progress} / ${m.target}`} · ${esc(m.reward_text || '')}</small></div>`; }).join('')}
    ${voucherList(L.vouchers)}
    <div class="notice">Hoàn thành nhiệm vụ là nhận thưởng ngay. Voucher dùng khi thanh toán tại quầy (đưa mã QR thẻ) hoặc khi tự thanh toán bằng mã QR quán, trước ngày hết hạn.</div></div>` : '';
  return `<div class="grid section">${tierPanel}${missionPanel}</div>`;
}

// ---------- Mã QR chuyển khoản của quán (khách tự nhập số tiền) ----------
function bankPanel(q) {
  if (!S.me.store?.bank_transfer || !q) return '';
  return `<div class="panel bankpanel" style="text-align:center"><span class="eyebrow">Chuyển khoản cho quán</span><h2>Quét mã bằng app ngân hàng</h2>
    <div class="qrbox">${q.svg}</div>
    <div class="lineitem"><span>Ngân hàng</span><b>${esc(q.bank_name)}</b></div>
    <div class="lineitem"><span>Số tài khoản</span><b class="cardcode">${esc(q.bank_account)} <button class="link" data-action="copyText" data-v="${esc(q.bank_account)}">Sao chép</button></b></div>
    <div class="lineitem"><span>Chủ tài khoản</span><b>${esc(q.bank_holder)}</b></div>
    <div class="lineitem"><span>Nội dung</span><b class="cardcode">${esc(q.memo)} <button class="link" data-action="copyText" data-v="${esc(q.memo)}">Sao chép</button></b></div>
    <div class="notice">Bạn tự nhập số tiền muốn nạp trong app ngân hàng${S.me.store?.topup_min ? ` (tối thiểu ${money(S.me.store.topup_min)} để được cộng vào thẻ)` : ''}. Chuyển xong, báo nhân viên quầy: quầy kiểm tra tiền đã vào tài khoản rồi mới cộng vào thẻ (kèm ưu đãi). Mã này không tự cộng tiền.</div></div>`;
}
actions.copyText = async (el) => { try { await navigator.clipboard.writeText(el.dataset.v); toast('Đã sao chép ' + el.dataset.v); } catch { toast('Không sao chép được. Hãy chép tay: ' + el.dataset.v, 'error'); } };

function voucherList(vs) {
  if (!vs?.length) return '';
  return `<h3 class="section">Voucher của bạn</h3><div class="vlist">${vs.map((v) => { const days = Math.ceil((new Date(v.expires_at) - Date.now()) / 86400000); return `<div class="voucher${v.usable ? '' : ' off'}"><div class="vval">−${money(v.value)}</div><div><b>${esc(v.title)}</b><br><small>${v.min_order ? 'Đơn từ ' + money(v.min_order) + ' · ' : ''}${v.usable ? (days <= 1 ? '<b class="vsoon">Hết hạn hôm nay</b>' : `Còn ${days} ngày (HSD ${dshortTime(v.expires_at)})`) : v.status === 'used' ? 'Đã dùng' : 'Đã hết hạn'}</small></div></div>`; }).join('')}</div>`;
}

// ---------- Khách quét mã QR của quán ngay trong app (giống app ngân hàng / ví) ----------
function scanView(locked, lockedNote) {
  if (!S.me.store?.self_pay_enabled) return '<div class="panel"><h2>Quán đang tắt thanh toán bằng mã QR</h2><p class="sub">Vui lòng mở <b>Thẻ QR</b> để nhân viên quét tại quầy.</p><button class="btn full section" data-nav="/app/card">Mở mã QR thẻ</button></div>';
  if (locked) return lockedNote;
  const err = D().scanErr;
  return `<div class="grid"><div class="panel" style="text-align:center"><span class="eyebrow">Quét để trả tiền bằng thẻ LAM</span><h2>Đưa mã QR của quán vào khung</h2>
    <div class="scan section" id="custscan"><div><div class="scanframe">${icon('qr', 52)}</div><p style="margin-top:9px">Bấm “Mở camera” rồi quét mã QR dán ở quầy / trên bàn</p></div></div>
    ${err ? `<div class="notice error" role="alert">${esc(err)}</div>` : ''}
    <button class="btn full section" data-action="custScan" id="custScanBtn">${icon('camera', 20)} Mở camera</button>
    <button class="btn ghost full section" data-nav="/app/pay">Không quét được? Nhập số tiền luôn</button></div>
    <div class="panel"><h2>Cách trả tiền</h2><p class="sub">1. Quét mã QR của quán.</p><p class="sub">2. Chọn món hoặc nhập số tiền, chọn voucher nếu có.</p><p class="sub">3. Xác nhận: tiền trừ từ thẻ LAM của bạn. Đưa màn hình "Đã thanh toán" cho nhân viên xem.</p>
    <div class="notice">Chỉ quét mã QR của LAM COFFEE. Tiền chỉ trừ sau khi bạn bấm xác nhận.</div></div></div>`;
}
/** Mã QR của quán chứa đường dẫn .../pay của chính web này. */
function isStoreQr(text) {
  try { const u = new URL(text); return u.origin === location.origin && /^\/pay\/?$/.test(u.pathname); } catch { return /\/pay\/?$/.test(String(text)) && String(text).includes(location.host); }
}
actions.custScan = async (el) => {
  const d = D(); d.scanErr = '';
  el.disabled = true;
  try {
    await startCamera(document.getElementById('custscan'), (text) => {
      stopCamera();
      if (isStoreQr(text)) { toast('Đã nhận mã QR của quán'); go('/app/pay'); }
      else { d.scanErr = 'Đây không phải mã QR thanh toán của LAM COFFEE. Hãy quét mã dán tại quầy.'; render(); }
    });
  } catch (e) { d.scanErr = String(e.message || '').replace('Hãy nhập mã thẻ.', 'Bấm "Nhập số tiền luôn" bên dưới.'); render(); }
  finally { el.disabled = false; }
};
