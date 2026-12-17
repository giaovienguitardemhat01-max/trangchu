import { S, render, actions, forms, changes, openModal, updateModal, closeModal, busy, field, cleanups, hooks, go } from '../core.js';
import { get, post } from '../api.js';
import { card, esc, icon, money, txlist, toast, dt, kindLabel, sign, methodLabel, pager, KINDS, bonusPct, bonusOf } from '../ui.js';
import { sendOtp } from './auth.js';

const D = () => (S.data.c ||= { wallet: null, tx: null, txKind: '', txPage: 1, qr: null });

export function customerTitle() {
  const p = S.path;
  if (p === '/app') return `Chào ${S.me.user.display_name}!`;
  return { '/app/card': 'Thẻ thành viên của bạn', '/app/topup': 'Nạp tiền vào thẻ', '/app/history': 'Lịch sử giao dịch', '/app/profile': 'Tài khoản' }[p] || 'LAM COFFEE';
}

export async function loadCustomer(path) {
  const d = D();
  const jobs = [get('/api/me/wallet').then((w) => { d.wallet = w; })];
  if (path === '/app/history') jobs.push(get(`/api/me/transactions?page=${d.txPage}${d.txKind ? '&kind=' + d.txKind : ''}`).then((t) => { d.tx = t; }));
  await Promise.all(jobs);
  if (path === '/app') startHomePolling();
  if (path === '/app/card') queueMicrotask(() => startQr());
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
  const cardData = { name: me.display_name, code: w.card.code, balance: w.balance, status: w.card.status };
  const locked = w.card.status !== 'active';
  const lockedNote = locked ? `<div class="notice error" role="alert">Thẻ đang bị khóa. Số dư vẫn được giữ nguyên. Vui lòng liên hệ quầy${S.me.store?.support_phone ? ' (' + esc(S.me.store.support_phone) + ')' : ''}.</div>` : '';
  const p = S.path;

  if (p === '/app') {
    const pend = w.pending_topups.length ? `<div class="notice warnbox">Bạn có ${w.pending_topups.length} yêu cầu nạp đang chờ quầy xác nhận (${w.pending_topups.map((x) => money(x.amount)).join(', ')}). Số dư chỉ tăng sau khi nhân viên xác nhận đã nhận tiền.</div>` : '';
    const promo = bonusPct(S.me.store) ? `<button class="promo" data-nav="/app/topup"><b>Tặng ${bonusPct(S.me.store)}% khi nạp</b><span>Nạp 100.000 đ nhận ${money(100000 + bonusOf(S.me.store, 100000))} vào thẻ${S.me.store.bonus_min_topup ? ` · áp dụng từ ${money(S.me.store.bonus_min_topup)}` : ''}</span></button>` : '';
    return `${lockedNote}${promo}<div class="grid"><div>${card(cardData, { topupBtn: true })}<div class="quick four">
      <button data-nav="/app/card">${icon('qr')}Hiện mã QR</button><button data-nav="/app/topup">${icon('plus')}Nạp tiền</button><button data-nav="/app/history">${icon('history')}Lịch sử</button><button data-nav="/app/profile">${icon('card')}Thông tin thẻ</button></div>${pend}</div>
      <div class="panel"><div class="headrow"><h2>Thanh toán không tiền mặt</h2>${locked ? '<span class="chip bad">Thẻ khóa</span>' : '<span class="chip">Sẵn sàng</span>'}</div>
      <p class="muted">Khi gọi món, mở mã QR của thẻ để nhân viên quét. Bạn không cần đọc số điện thoại.</p>
      <button class="btn full section" data-nav="/app/card" ${locked ? 'disabled' : ''}>${icon('qr', 22)} Mở mã QR thanh toán</button>
      <div class="notice">Tiền chỉ bị trừ sau khi nhân viên nhập đúng hóa đơn và xác nhận.</div></div></div>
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

  if (p === '/app/topup') {
    const presets = [100000, 200000, 500000, 1000000];
    return `${lockedNote}<div class="grid"><div class="panel"><h2>Chọn số tiền nạp</h2><p class="sub">Số dư hiện tại: <b>${money(w.balance)}</b></p>
      ${bonusPct(S.me.store) ? `<div class="notice promo-note"><b>Ưu đãi: tặng ${bonusPct(S.me.store)}% mỗi lần nạp</b>${S.me.store.bonus_min_topup ? ` (từ ${money(S.me.store.bonus_min_topup)})` : ''}. Tiền tặng cộng ngay khi quầy xác nhận đã nhận tiền.</div>` : ''}
      <div class="quick four">${presets.map((n) => `<button type="button" data-action="presetTopup" data-v="${n}">${money(n)}${bonusOf(S.me.store, n) ? `<small class="getx">nhận ${money(n + bonusOf(S.me.store, n))}</small>` : ''}</button>`).join('')}</div>
      <form data-form="topupRequest" novalidate><div class="field"><label for="customerAmount">Số tiền khác (VNĐ)</label><input id="customerAmount" name="amount" inputmode="numeric" pattern="[0-9]*" placeholder="200000" required ${locked ? 'disabled' : ''}></div>
      <div class="field"><label for="payMethod">Phương thức</label><select id="payMethod" name="method"><option value="counter">Nạp tại quầy (tiền mặt / chuyển khoản tại quầy)</option><option disabled>Chuyển khoản QR ngân hàng (giai đoạn 2)</option></select></div>
      <button class="btn full" type="submit" ${locked ? 'disabled' : ''}>Tạo yêu cầu nạp tiền</button></form></div>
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
        ${bonusOf(S.me.store, r.amount) ? `<div class="notice promo-note">Khi quầy xác nhận, bạn được tặng thêm <b>${money(bonusOf(S.me.store, r.amount))}</b> (${bonusPct(S.me.store)}%) — tổng ${money(r.amount + bonusOf(S.me.store, r.amount))} vào thẻ.</div>` : ''}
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
