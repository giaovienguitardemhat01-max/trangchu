import { S, render, actions, forms, inputs, changes, openModal, updateModal, closeModal, busy, field, cleanups, hooks } from '../core.js';
import { get, post, newKey, ApiError } from '../api.js';
import { esc, icon, money, toast, dt, kindLabel, methodLabel, statusChip, pager, num, KINDS, estimateBonus, topupPresets, voucherLabel, voucherCond, voucherDiscount, pointsOf, fmtPts } from '../ui.js';
import { startCamera, stopCamera } from '../camera.js';
import { loadMenu, menuPicker, cartLines, cartTotal, cartOrder, clearCart, onCart, PICKER_OPTS } from '../menu.js';

PICKER_OPTS.pos = { title: 'Chọn món', sub: 'Bấm món khách gọi, hệ thống tự cộng tiền. Không cần chọn món nếu chỉ nhập số tiền.' };
const useCart = () => P().mode === 'DEBIT' && can('pos.debit') && cartLines('pos').length > 0;
/** Đơn món đổi: số tiền = tổng đơn; vẽ lại khung giao dịch (không đụng camera). */
onCart.pos = () => {
  const p = P();
  if (p.mode === 'DEBIT') p.amount = cartLines('pos').length ? String(cartTotal('pos')) : '';
  const tx = document.getElementById('txpanel');
  if (tx) tx.outerHTML = txPanel(S.path === '/pos/lookup');
};
const orderLinesHTML = (items) => items?.length ? `<div class="orderlines">${items.map((l) => `${l.qty}× ${esc(l.name)}`).join(' · ')}</div>` : '';

const P = () => (S.data.p ||= { checkout: null, mode: 'DEBIT', amount: '', method: 'cash', ref: '', note: '', topupRequestId: null, receipt: null, history: null, histPage: 1, histKind: '', camError: '' });
const perms = () => S.me.permissions || [];
const can = (p) => perms().includes(p);

export function posTitle() {
  return { '/pos': 'Thanh toán tại quầy', '/pos/lookup': 'Tra cứu thẻ thành viên', '/pos/history': 'Giao dịch tại quầy', '/pos/profile': 'Tài khoản' }[S.path] || 'Quầy';
}

export async function loadPos(path) {
  const p = P();
  if (path === '/pos' && can('pos.debit') && S.me.store?.menu_enabled) { try { await loadMenu(true); } catch { /* vẫn nhập tiền tay được */ } }
  if (path === '/pos' && S.me.store?.self_pay_enabled) { try { p.selfPays = (await get('/api/pos/self-payments')).items; } catch { /* bỏ qua */ } startSelfPayPoll(); }
  if (path === '/pos/history') p.history = await get(`/api/pos/history?page=${p.histPage}${p.histKind ? '&kind=' + p.histKind : ''}`);
  if ((path === '/pos' || path === '/pos/lookup') && p.checkout && !p.receipt) {
    try { p.checkout = await get('/api/pos/checkouts/' + p.checkout.checkout_id); } catch { p.checkout = null; }
  }
  cleanups.add(stopCamera);
  startCheckoutTimer();
}

let coTimer;
function startCheckoutTimer() {
  clearInterval(coTimer);
  coTimer = setInterval(() => {
    const c = P().checkout;
    const el = document.getElementById('coLeft');
    if (!c || !el) return;
    const left = Math.max(0, Math.round((new Date(c.expires_at).getTime() - Date.now()) / 1000));
    el.textContent = left > 0 ? `Phiên quét còn ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Phiên quét đã hết hạn — quét lại mã của khách';
    if (left <= 0) { el.classList.add('nonzero'); const b = document.getElementById('confirmBtn'); if (b) b.disabled = true; }
  }, 1000);
  cleanups.add(() => clearInterval(coTimer));
}

const PRESETS = { DEBIT: [35000, 45000, 55000], get TOPUP() { return topupPresets(S.me.store).slice(0, 4); } };

function evaluate() {
  const p = P(), c = p.checkout;
  const raw = String(p.amount).replace(/[.\s,]/g, '');
  const n = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
  if (!c) return { ok: false, msg: '' };
  if (c.card.status !== 'active') return { ok: false, msg: 'Thẻ bị khóa. Không thể giao dịch.', bad: true };
  if (p.mode === 'DEBIT' && !c.debit_allowed) return { ok: false, msg: 'Tra cứu bằng mã thẻ không có mã xác nhận: chỉ được nạp tiền. Để trừ tiền, quét QR hoặc nhập mã xác nhận 6 số trên màn hình khách.', bad: true };
  if (!(n > 0)) return { ok: false, msg: raw ? 'Số tiền phải là số nguyên dương (VNĐ).' : 'Nhập số tiền để kiểm tra số dư sau giao dịch.' };
  const v = p.mode === 'DEBIT' ? (c.vouchers || []).find((x) => x.id === p.voucherId) : null;
  if (v) {
    const vd = voucherDiscount(v, n, useCart() ? cartLines('pos') : null, S.me.store?.side_categories);
    if (vd.err) return { ok: false, msg: vd.err + ' Hoặc bỏ chọn voucher.', bad: true };
    const ch = n - vd.disc; if (ch > c.balance) return { ok: false, msg: `Số dư không đủ. Thiếu ${money(ch - c.balance)}.`, bad: true };
    return { ok: true, n: ch, gross: n, disc: vd.disc, v, bonus: 0, after: c.balance - ch, msg: `Tổng ${money(n)} − voucher ${money(vd.disc)} = trừ thẻ ${money(ch)}. Số dư sau: ${money(c.balance - ch)}` };
  }
  if (p.mode === 'DEBIT' && n > c.balance) return { ok: false, msg: `Số dư không đủ. Thiếu ${money(n - c.balance)}.`, bad: true };
  if (p.mode === 'TOPUP' && S.me.store?.topup_min && n < S.me.store.topup_min) return { ok: false, msg: `Nạp tối thiểu ${money(S.me.store.topup_min)}.`, bad: true };
  const eb = p.mode === 'TOPUP' ? estimateBonus(S.me.store, n, c.tier?.total_topup || 0) : { amount: 0, pct: 0 };
  const bonus = eb.amount;
  const after = c.balance + (p.mode === 'DEBIT' ? -n : n) + bonus;
  return { ok: true, n, bonus, after, msg: bonus ? `Tặng thêm ${money(bonus)} (${eb.pct}%). Số dư sau giao dịch: ${money(after)}` : `Số dư sau giao dịch: ${money(after)}` };
}

function identifyPanel(isLookup) {
  const p = P();
  return `<div class="panel identify"><div class="headrow"><h2>${isLookup ? 'Tra cứu thẻ' : 'Bước 1 · Tìm khách'}</h2><span class="chip hide-m">${esc(S.me.store?.name || 'Quầy LAM')}</span></div>
    <form data-form="lookup" novalidate autocomplete="off"><div class="field"><label for="lookup">Số điện thoại hoặc mã thẻ của khách</label>
      <div style="display:flex;gap:8px"><input id="lookup" name="card_code" type="search" inputmode="tel" placeholder="090 123 4567 hoặc LC…" spellcheck="false" required style="flex:1"><button class="btn" type="submit">${icon('search', 18)} Tìm</button></div></div>
      <details class="smallprint"><summary>Trừ tiền bằng số điện thoại? Cần mã 6 số của khách</summary><div class="field"><label for="shortcode">Mã xác nhận 6 số trên màn hình QR của khách</label><input id="shortcode" name="short_code" inputmode="numeric" maxlength="7" placeholder="123 456"></div></details></form>
    ${p.camError ? `<div class="notice error" role="alert">${esc(p.camError)}</div>` : ''}
    <div class="divider">hoặc quét mã QR của khách</div>
    <div class="scan" id="scanbox"><div><div class="scanframe">${icon('qr', 52)}</div><p style="margin-top:9px">Bấm “Mở camera” rồi đưa mã QR vào khung</p></div></div>
    <div class="actions section"><button class="btn alt" data-action="startCam" id="camBtn">${icon('camera', 20)} Mở camera</button>${S.config?.dev ? `<button class="btn ghost" data-action="pasteQr">${S.config.demo ? 'Quét mã khách (demo)' : 'Dán mã QR (dev)'}</button>` : ''}</div>
    ${can('pos.member_create') ? '<button class="btn ghost full section" data-action="newMemberPos">+ Tạo thẻ khách mới</button>' : ''}
    <div class="notice">Nạp tiền: chỉ cần số điện thoại. Thanh toán (trừ tiền): quét QR hoặc nhập mã 6 số trên điện thoại khách để chắc đúng người.</div></div>`;
}

function cardSummary(c) {
  return `<div class="summary"><div><b>${esc(c.customer.display_name)}</b><br><small class="cardcode">${esc(c.card.code)}</small>${c.customer.phone_masked ? `<br><small>${esc(c.customer.phone_masked)}</small>` : ''}<br>${c.tier ? `<span class="chip tierchip lv${c.tier.level}">${esc(c.tier.name)} · ${fmtPts(pointsOf(c.tier.total_topup))}</span> ` : ''}${statusChip(c.card.status)} ${c.debit_allowed ? '<span class="chip">Đã xác minh khách</span>' : '<span class="chip warn">Chưa xác minh</span>'}</div>
    <div style="text-align:right"><small>Số dư hiện tại</small><div class="money balance-good" style="font-size:24px" data-testid="pos-balance">${money(c.balance)}</div></div></div>
    <p class="sub" id="coLeft" aria-live="off"></p>`;
}

function receiptBox(r) {
  return `<div class="receipt" role="status" data-testid="receipt"><span class="tick">${icon('check')}</span><div><b>${r.kind === 'DEBIT' ? 'Thanh toán thành công!' : 'Nạp tiền thành công!'}</b><br>${r.kind === 'DEBIT' ? 'Đã trừ' : 'Đã nạp'} <b>${money(r.amount)}</b> · ${esc(r.card_code)}${orderLinesHTML(r.items)}${r.bonus ? `<br>Tặng thêm <b>${money(r.bonus.amount)}</b> (khuyến mãi)` : ''}${r.discount ? `<br>Voucher −${money(r.discount)}` : ''}${r.vouchers_earned?.length ? r.vouchers_earned.map((v) => `<br>🎁 Khách nhận voucher ${voucherLabel(v)} (${esc(v.title)})`).join('') : ''}${r.rewards?.length ? r.rewards.map((x) => `<br>🎉 ${esc(String(x.note).replace('Thưởng nhiệm vụ: ', 'Nhiệm vụ: '))} <b>+${money(x.amount)}</b>`).join('') : ''}<br>Số dư mới: <b data-testid="receipt-balance">${money(r.bonus ? r.bonus.balance_after : r.rewards?.length ? r.rewards[r.rewards.length - 1].balance_after : r.balance_after)}</b><br><small>${esc(r.code)} · ${dt(r.created_at)}</small></div></div>
    <button class="btn full section" data-action="nextTx">Giao dịch tiếp theo</button>`;
}

function txPanel(isLookup) {
  const p = P(), c = p.checkout;
  if (p.receipt) return `<div class="panel" id="txpanel"><div class="headrow"><h2>Kết quả</h2></div>${receiptBox(p.receipt)}</div>`;
  if (!c) return `<div class="panel emptystep" id="txpanel"><div class="headrow"><h2>Bước 2 · ${isLookup ? 'Thông tin thẻ' : 'Xử lý giao dịch'}</h2></div><div class="empty">Quét hoặc nhập mã thẻ để hiển thị tên khách hàng và số dư.</div></div>`;
  if (isLookup) return `<div class="panel" id="txpanel"><div class="headrow"><h2>Thông tin thẻ</h2><button class="link" data-action="clearCheckout">Đổi khách</button></div>${cardSummary(c)}
    ${c.pending_topups.length ? `<div class="notice warnbox">Khách có yêu cầu nạp đang chờ: ${c.pending_topups.map((r) => money(r.amount)).join(', ')}</div>` : ''}
    <button class="btn full section" data-nav="/pos">Chuyển sang thanh toán</button></div>`;
  const ev = evaluate();
  const modes = [can('pos.debit') && 'DEBIT', can('pos.topup') && 'TOPUP'].filter(Boolean);
  if (!modes.includes(p.mode)) p.mode = modes[0] || 'DEBIT';
  const fromCart = useCart();
  return `<div class="panel" id="txpanel"><div class="headrow"><h2>Bước 2 · Xử lý giao dịch</h2><button class="link" data-action="clearCheckout">Đổi khách</button></div>${cardSummary(c)}
    <div class="tabs section" role="tablist">${modes.map((m) => `<button role="tab" aria-selected="${p.mode === m}" class="${p.mode === m ? 'active' : ''}" data-action="posMode" data-mode="${m}">${m === 'DEBIT' ? 'Thanh toán' : 'Nạp tiền'}</button>`).join('')}</div>
    ${p.mode === 'TOPUP' && c.pending_topups.length ? `<div class="notice warnbox"><b>Yêu cầu nạp của khách:</b> ${c.pending_topups.map((r) => `<button class="link" data-action="useRequest" data-id="${esc(r.id)}" data-amount="${r.amount}">${money(r.amount)}${p.topupRequestId === r.id ? ' ✓' : ''}</button>`).join(' · ')}<br><small>Chọn để khớp yêu cầu; chỉ xác nhận sau khi nhận đủ tiền.</small></div>` : ''}
    <div class="field"><label for="amount">${p.mode === 'DEBIT' ? (fromCart ? 'Tổng tiền theo đơn món' : 'Số tiền hóa đơn') : 'Số tiền đã nhận'} (VNĐ)</label><input id="amount" class="amountbig" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="${p.amount ? num(p.amount) : ''}" data-input="amount" placeholder="${p.mode === 'DEBIT' ? 'Nhập số tiền' : 'Nhập số tiền nạp'}" ${fromCart ? 'readonly aria-readonly="true"' : ''}></div>
    ${fromCart ? `${orderLinesHTML(cartLines('pos').map((l) => ({ qty: l.qty, name: l.item.name })))}<p class="sub">Sửa đơn ở khung <b>Chọn món</b>. Muốn nhập số tiền tay: bấm “Xóa đơn”.</p>` : `<div class="quick">${PRESETS[p.mode].map((v) => `<button type="button" class="${String(v) === String(p.amount) ? 'on' : ''}" data-action="preset" data-v="${v}">${num(v)}</button>`).join('')}</div>`}
    ${p.mode === 'TOPUP' ? `<div class="field"><label for="method">Phương thức nhận tiền</label><select id="method" data-change="method"><option value="cash" ${p.method === 'cash' ? 'selected' : ''}>Tiền mặt tại quầy</option><option value="bank_transfer_verified" ${p.method === 'bank_transfer_verified' ? 'selected' : ''}>Chuyển khoản — đã kiểm tra tiền vào tài khoản</option></select></div>
      ${p.method === 'bank_transfer_verified' ? `<p class="sub">Khách chuyển qua mã QR của quán thường ghi nội dung <b>LAM ${esc(c.card.code)}</b>. Mở app ngân hàng của quán, thấy tiền vào rồi mới xác nhận.</p>` : ''}
      <div class="field"><label for="ref">Mã tham chiếu (nếu có)</label><input id="ref" maxlength="80" value="${esc(p.ref)}" data-input="ref" placeholder="Mã GD ngân hàng / số phiếu"></div>` :
      `<div class="field"><label for="note">Mã hóa đơn / ghi chú (tuỳ chọn)</label><input id="note" maxlength="200" value="${esc(p.note)}" data-input="note" placeholder="HD-0123"></div>`}
    ${p.mode === 'DEBIT' && c.debit_allowed && c.vouchers?.length ? `<div class="field"><label>Voucher của khách</label><div class="vpick">${c.vouchers.map((v) => `<button type="button" class="vchip${v.id === p.voucherId ? ' on' : ''}" data-action="posVoucher" data-id="${esc(v.id)}"><b>${voucherLabel(v)}</b><small>${voucherCond(v)} · ${esc(v.title)}</small></button>`).join('')}</div></div>` : ''}
    <div class="notice ${ev.bad ? 'error' : ''}" id="amountInfo" aria-live="polite">${esc(ev.msg)}</div>
    <button id="confirmBtn" class="btn full" ${ev.ok && S.online ? '' : 'disabled'} data-action="openConfirm">${p.mode === 'DEBIT' ? `Thanh toán${ev.ok ? ' ' + money(ev.n) : ''}` : `Nạp${ev.ok ? ' ' + money(ev.n) : ' tiền'}`}</button></div>`;
}

export function posView() {
  const p = P();
  if (S.path === '/pos/history') {
    const h = p.history;
    return `<div class="panel"><div class="headrow"><div><h2>Nhật ký giao dịch</h2><p class="sub">${h ? (h.scope === 'mine' ? 'Giao dịch do bạn thực hiện' : 'Toàn bộ cửa hàng') + ' · ' + h.total + ' giao dịch' : ''}</p></div>
      <select style="width:auto" aria-label="Lọc giao dịch" data-change="posHistKind"><option value="">Tất cả</option>${KINDS.map((k) => `<option value="${k}" ${p.histKind === k ? 'selected' : ''}>${kindLabel(k, true)}</option>`).join('')}</select></div>
      ${!h ? '<div class="mainload"><div class="spinner"></div></div>' : h.items.length ? `<div class="tablewrap"><table class="stack cards txc"><thead><tr><th>Mã GD / Thời gian</th><th>Thẻ</th><th>Loại</th><th>Số tiền</th><th class="hide-m">Trước → Sau</th><th class="hide-m">Thực hiện</th></tr></thead><tbody>
      ${h.items.map((t) => `<tr class="clickable" data-action="posTxDetail" data-id="${esc(t.id)}" tabindex="0"><td><b>${esc(t.code)}</b><br><small>${dt(t.created_at)}</small></td><td>${esc(t.card_code)}</td><td>${kindLabel(t.kind, true)}</td><td class="number">${money(t.amount)}</td><td class="hide-m">${money(t.balance_before)} → ${money(t.balance_after)}</td><td class="hide-m">${esc(t.actor_name)}</td></tr>`).join('')}</tbody></table></div>${pager(h.page, h.total, 30, 'posHistPage')}` : '<div class="empty">Chưa có giao dịch.</div>'}
      <div class="notice">Nhân viên không sửa/xóa/hoàn giao dịch. Cần hoàn tiền: báo chủ cửa hàng kèm mã GD.</div></div>`;
  }
  if (S.path === '/pos/profile') {
    const me = S.me;
    return `<div class="grid"><div class="panel"><h2>Thông tin tài khoản</h2><div class="lineitem"><span>Họ tên</span><b>${esc(me.user.display_name)}</b></div>
      <div class="lineitem"><span>Số điện thoại</span><b>${esc(me.identities.phone?.masked || 'Chưa liên kết')}</b></div><div class="lineitem"><span>Google</span><b>${esc(me.identities.google?.masked || 'Chưa liên kết')}</b></div>
      <div class="lineitem"><span>Quyền được cấp</span><span class="badgegroup">${perms().map((x) => `<span class="chip">${esc(PERM_LABEL[x] || x)}</span>`).join('')}</span></div></div>
      <div class="panel"><h2>Ngữ cảnh làm việc</h2><p class="sub">Bạn có thể chuyển sang ví khách hàng của chính mình.</p><div class="actions section">${me.roles.filter((r) => r !== me.active_role).map((r) => `<button class="btn alt" data-action="switchRole" data-role="${r}">${r === 'customer' ? 'Thẻ của tôi (khách hàng)' : r === 'owner' ? 'Chủ cửa hàng' : 'Quầy'}</button>`).join('')}</div>
      <p class="sub section">Không dùng chung tài khoản nhân viên. Đăng xuất khi hết ca.</p><button class="btn alt full section" data-action="changePw">Đổi mật khẩu</button><button class="btn ghost full section" data-action="logout">Đăng xuất</button></div></div>`;
  }
  const isLookup = S.path === '/pos/lookup';
  const picker = S.me.store?.menu_enabled && !isLookup && p.mode === 'DEBIT' && can('pos.debit') && !p.receipt ? menuPicker('pos', PICKER_OPTS.pos) : '';
  return `${picker}<div class="grid${p.checkout || p.receipt ? ' hasco' : ''}${picker ? ' section' : ''}">${identifyPanel(isLookup)}${txPanel(isLookup)}</div>${selfPayPanel()}`;
}

export const PERM_LABEL = { 'pos.debit': 'Thanh toán (trừ tiền)', 'pos.topup': 'Nạp tiền', 'pos.lookup': 'Tra cứu thẻ', 'pos.member_create': 'Tạo thẻ khách mới', 'pos.history_all': 'Xem mọi giao dịch' };

// ---------- Nhận diện ----------
/** Mở sẵn phiên quầy cho thẻ (dùng khi chủ quán bấm "Nạp tiền vào thẻ này" từ chi tiết thành viên). */
export function presetCheckout(c, mode) {
  const p = P();
  Object.assign(p, { checkout: c, amount: '', ref: '', note: '', topupRequestId: null, receipt: null, camError: '', mode: mode || (c.debit_allowed ? 'DEBIT' : 'TOPUP') });
}
export function presetMode(mode) { const p = P(); Object.assign(p, { checkout: null, receipt: null, amount: '', mode }); }

function setCheckout(c) {
  const p = P();
  Object.assign(p, { checkout: c, amount: useCart() ? String(cartTotal('pos')) : '', ref: '', note: '', topupRequestId: null, receipt: null, camError: '', voucherId: null });
  // Giữ chế độ đang chọn (vd. chủ quán bấm "Nạp tiền cho khách"); chưa xác minh khách thì chỉ nạp được.
  if (!c.debit_allowed && can('pos.topup')) p.mode = 'TOPUP';
  else if (!can(p.mode === 'TOPUP' ? 'pos.topup' : 'pos.debit')) p.mode = can('pos.debit') ? 'DEBIT' : 'TOPUP';
  if (useCart()) p.amount = String(cartTotal('pos'));
  render();
  startCheckoutTimer();
  if (S.path === '/pos') document.getElementById('amount')?.focus();
}

async function scanPayload(text) {
  try {
    const c = await post('/api/pos/scan', { payload: text });
    setCheckout(c);
    toast('Đã nhận diện thẻ ' + c.card.code);
  } catch (e) {
    P().camError = e.message; render();
  }
}

actions.startCam = async (el) => {
  const p = P();
  p.camError = '';
  const box = document.getElementById('scanbox');
  el.disabled = true;
  try {
    await startCamera(box, (text) => scanPayload(text));
  } catch (e) {
    p.camError = e.message; render();
    document.getElementById('lookup')?.focus();
  } finally { el.disabled = false; }
};
actions.stopCam = () => { stopCamera(); render(); };
actions.pasteQr = () => openModal('Dán nội dung QR (chỉ môi trường dev)', `<form data-form="pasteQr"><div class="field"><label for="qrtext">Nội dung mã QR</label><input id="qrtext" name="qr" placeholder="LAM1.xxxxx" value="${esc(window.__lamDemoLastQr || '')}" required></div>${window.__lamDemoLastQr ? '<div class="notice">Bản demo: đã điền sẵn mã QR mới nhất của khách (thay cho việc quét bằng camera).</div>' : ''}<button class="btn full">Xác minh mã</button></form>`);
forms.pasteQr = async (f) => { const t = field(f, 'qr'); closeModal(); await scanPayload(t); };

forms.lookup = async (f) => {
  stopCamera();
  const code = field(f, 'card_code');
  const short = field(f, 'short_code').replace(/\s/g, '');
  if (!code) return toast('Nhập mã thẻ.', 'error');
  await busy(f.querySelector('button[type=submit]'), async () => {
    try { setCheckout(await post('/api/pos/lookup', { card_code: code, short_code: short || undefined })); }
    catch (e) { P().camError = e.message; render(); }
  });
};
actions.clearCheckout = () => { Object.assign(P(), { checkout: null, amount: useCart() ? String(cartTotal('pos')) : '', receipt: null, topupRequestId: null }); render(); };
actions.nextTx = () => { clearCart('pos'); Object.assign(P(), { checkout: null, amount: '', receipt: null, topupRequestId: null, note: '', ref: '' }); render(); document.getElementById('camBtn')?.focus(); };

// ---------- Nhập tiền ----------
function refreshAmountUI() {
  const ev = evaluate();
  const info = document.getElementById('amountInfo');
  const btn = document.getElementById('confirmBtn');
  if (info) { info.textContent = ev.msg; info.classList.toggle('error', !!ev.bad); }
  if (btn) { btn.disabled = !(ev.ok && S.online); btn.textContent = P().mode === 'DEBIT' ? `Thanh toán${ev.ok ? ' ' + money(ev.n) : ''}` : `Nạp${ev.ok ? ' ' + money(ev.n) : ' tiền'}`; }
}
inputs.amount = (el) => {
  const p = P();
  if (useCart()) return;
  p.amount = el.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);
  const shown = p.amount ? num(p.amount) : '';
  if (el.value !== shown) el.value = shown;
  p.topupRequestId = null;
  refreshAmountUI();
};
inputs.ref = (el) => { P().ref = el.value; };
inputs.note = (el) => { P().note = el.value; };
changes.method = (el) => { P().method = el.value; const tx = document.getElementById('txpanel'); if (tx) tx.outerHTML = txPanel(S.path === '/pos/lookup'); };
actions.preset = (el) => { const p = P(); p.amount = el.dataset.v; p.topupRequestId = null; render(); };
actions.posVoucher = (el) => { const p = P(); p.voucherId = p.voucherId === el.dataset.id ? null : el.dataset.id; const tx = document.getElementById('txpanel'); if (tx) tx.outerHTML = txPanel(false); };
actions.posMode = (el) => { const p = P(); p.mode = el.dataset.mode; p.amount = useCart() ? String(cartTotal('pos')) : ''; p.topupRequestId = null; render(); };
actions.useRequest = (el) => { const p = P(); p.amount = el.dataset.amount; p.topupRequestId = el.dataset.id; render(); };

// ---------- Xác nhận & ghi giao dịch ----------
let pending = null; // { key, body, preview }

function confirmBody(err) {
  const { body, preview } = pending;
  const c = P().checkout;
  return `<div class="lineitem"><span>Khách hàng</span><b>${esc(c.customer.display_name)}</b></div>
    <div class="lineitem"><span>Mã thẻ</span><b class="cardcode">${esc(c.card.code)}</b></div>
    <div class="lineitem"><span>Số dư trước</span><b>${money(preview.balance_before)}</b></div>
    ${preview.discount ? `<div class="lineitem"><span>Tổng hóa đơn</span><b>${money(preview.gross)}</b></div><div class="lineitem"><span>Voucher</span><b class="plus">−${money(preview.discount)}</b></div>` : ''}
    ${preview.items?.length ? `<div class="lineitem"><span>Đơn món</span><b style="text-align:right;font-weight:600">${preview.items.map((l) => `${l.qty}× ${esc(l.name)}`).join('<br>')}</b></div>` : ''}
    <div class="lineitem"><span>${body.kind === 'DEBIT' ? 'Số tiền trừ' : 'Số tiền nạp'}</span><b style="font-size:20px">${money(body.amount)}</b></div>
    ${preview.bonus ? `<div class="lineitem"><span>Tặng khi nạp (${preview.bonus_percent || ''}%${preview.tier_after ? ' · hạng ' + esc(preview.tier_after) : ''})</span><b class="plus">+${money(preview.bonus)}</b></div>` : ''}
    <div class="lineitem"><span>Số dư sau</span><b>${money(preview.balance_after)}</b></div>
    ${body.kind === 'TOPUP' ? `<div class="lineitem"><span>Phương thức</span><b>${esc(methodLabel(body.payment_method))}</b></div>` : ''}
    <div class="notice ${body.kind === 'TOPUP' ? 'warnbox' : ''}">${body.kind === 'TOPUP' ? 'Chỉ xác nhận sau khi đã nhận <b>đủ</b> tiền. Không xác nhận dựa vào ảnh chụp chuyển khoản.' : 'Mời khách xem lại số tiền trên màn hình trước khi xác nhận.'}</div>
    ${err ? `<div class="notice error" role="alert">${esc(err)}</div>` : ''}
    <div class="actions"><button class="btn ghost" data-action="closeModal" style="flex:1">Hủy</button><button class="btn" id="commitBtn" data-action="commit" style="flex:2">${body.kind === 'DEBIT' ? 'Xác nhận trừ ' : 'Xác nhận nạp '}${money(body.amount)}</button></div>`;
}

actions.openConfirm = async (el) => {
  const p = P(), c = p.checkout, ev = evaluate();
  if (!ev.ok || !c) return;
  const body = { checkout_id: c.checkout_id, kind: p.mode, amount: ev.n };
  if (p.mode === 'TOPUP') Object.assign(body, { payment_method: p.method, external_reference: p.ref || undefined, topup_request_id: p.topupRequestId || undefined });
  else { if (p.note) body.note = p.note; if (useCart()) body.items = cartOrder('pos'); if (ev.v) body.voucher_id = ev.v.id; }
  await busy(el, async () => {
    try {
      const preview = await post('/api/pos/transactions/preview', body);
      // Key tạo MỘT lần cho lần xác nhận này; mọi lần thử lại dùng lại key (không trừ hai lần).
      pending = { key: newKey(), body, preview };
      openModal(p.mode === 'DEBIT' ? 'Xác nhận trừ tiền' : 'Xác nhận đã nhận tiền', confirmBody(), { onClose: () => { if (pending && !pending.inflight) pending = null; } });
    } catch (e) { handleTxError(e); }
  });
};

function handleTxError(e) {
  const p = P();
  if (e.code === 'MENU_CHANGED') { toast(e.message, 'error'); loadMenu(true).then(() => { onCart.pos(); render(); }).catch(() => undefined); return; }
  if (e.code === 'VOUCHER_INVALID') p.voucherId = null;
  if (['VOUCHER_INVALID', 'CARD_LOCKED', 'INSUFFICIENT_BALANCE', 'CHECKOUT_CONSUMED', 'CHECKOUT_EXPIRED', 'CONFLICT_BALANCE'].includes(e.code)) {
    toast(e.message, 'error');
    if (p.checkout) get('/api/pos/checkouts/' + p.checkout.checkout_id).then((c) => { p.checkout = c; render(); }).catch(() => undefined);
  } else toast(e.message, 'error');
}

actions.commit = async (el) => {
  if (!pending || pending.inflight) return;
  pending.inflight = true;
  el.disabled = true; el.textContent = 'Đang xử lý…';
  try {
    const r = await post('/api/pos/transactions', pending.body, { 'Idempotency-Key': pending.key }, 20000);
    onCommitted(r.receipt);
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'NETWORK_UNKNOWN' || e.status >= 500)) showUnknown();
    else { pending.inflight = false; if (e.code === 'MENU_CHANGED') { closeModal(); pending = null; return handleTxError(e); } updateModal(confirmBody(e.message)); if (['CARD_LOCKED', 'CHECKOUT_CONSUMED', 'CHECKOUT_EXPIRED'].includes(e.code)) handleTxError(e); }
  }
};

function onCommitted(receipt) {
  const p = P();
  pending = null;
  p.voucherId = null;
  if (receipt.kind === 'DEBIT') clearCart('pos');
  closeModal();
  Object.assign(p, { receipt, amount: '', note: '', ref: '', topupRequestId: null });
  if (p.checkout) p.checkout = { ...p.checkout, balance: receipt.bonus ? receipt.bonus.balance_after : receipt.rewards?.length ? receipt.rewards[receipt.rewards.length - 1].balance_after : receipt.balance_after, consumed: true };
  render();
  toast(receipt.kind === 'DEBIT' ? 'Thanh toán thành công' : 'Nạp tiền thành công');
}

/** T16: không rõ kết quả -> kiểm tra theo key trước khi thao tác lại, luôn dùng lại key cũ. */
function showUnknown(msg) {
  updateModal(`<div class="notice warnbox" role="alert"><b>Chưa xác định được kết quả.</b><br>Mạng bị gián đoạn khi gửi giao dịch ${money(pending.body.amount)}. Giao dịch có thể đã được ghi.</div>
    ${msg ? `<div class="notice">${esc(msg)}</div>` : ''}<p class="sub">Không tạo giao dịch mới. Bấm kiểm tra để hỏi lại máy chủ bằng cùng mã yêu cầu.</p>
    <button class="btn full section" data-action="checkUnknown">Kiểm tra lại trạng thái</button>`);
}
actions.checkUnknown = async (el) => {
  if (!pending) return;
  await busy(el, async () => {
    try {
      const st = await get('/api/transactions/by-request/' + pending.key);
      if (st.status === 'posted') return onCommitted(st.receipt);
      // Chưa có: gửi lại với CÙNG key (idempotent) — server trả lỗi/thành công thật.
      const r = await post('/api/pos/transactions', pending.body, { 'Idempotency-Key': pending.key }, 20000);
      onCommitted(r.receipt);
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'NETWORK_UNKNOWN' || e.code === 'OFFLINE' || e.status >= 500)) showUnknown('Vẫn chưa kết nối được. Thử lại khi có mạng.');
      else { pending.inflight = false; updateModal(confirmBody(e.message)); }
    }
  });
};

// ---------- Lịch sử quầy ----------
changes.posHistKind = (el) => { const p = P(); p.histKind = el.value; p.histPage = 1; hooks.refresh(); };
actions.posHistPage = (el) => { P().histPage = Number(el.dataset.page); hooks.refresh(); };
actions.posTxDetail = (el) => {
  const t = P().history?.items.find((x) => x.id === el.dataset.id);
  if (!t) return;
  openModal('Chi tiết ' + t.code, `<div class="lineitem"><span>Thẻ</span><b>${esc(t.card_code)}</b></div><div class="lineitem"><span>Loại</span><b>${kindLabel(t.kind, true)}</b></div>
    <div class="lineitem"><span>Số tiền</span><b>${money(t.amount)}</b></div><div class="lineitem"><span>Trước / Sau</span><b>${money(t.balance_before)} / ${money(t.balance_after)}</b></div>
    ${t.payment_method ? `<div class="lineitem"><span>Phương thức</span><b>${esc(methodLabel(t.payment_method))}</b></div>` : ''}
    <div class="lineitem"><span>Thực hiện</span><b>${esc(t.actor_name)}</b></div><div class="lineitem"><span>Thời gian</span><b>${dt(t.created_at)}</b></div>
    ${t.note ? `<p class="sub">${esc(t.note)}</p>` : ''}<div class="notice">Cần hoàn tiền? Báo chủ cửa hàng kèm mã ${esc(t.code)}.</div>`);
};

// ---------- Quầy tạo thẻ khách mới ----------
actions.newMemberPos = () => openModal('Tạo thẻ khách mới', `<form data-form="newMemberPos" novalidate>
  <div class="field"><label for="pmname">Tên khách</label><input id="pmname" name="display_name" maxlength="60" autocomplete="off" required placeholder="Ví dụ: Minh Anh"></div>
  <div class="field"><label for="pmphone">Số điện thoại</label><input id="pmphone" name="phone" type="tel" inputmode="tel" autocomplete="off" required placeholder="090 123 4567"></div>
  <div class="notice">Thẻ mới có số dư 0 đ. Khách đăng nhập bằng <b>số điện thoại</b>, mật khẩu ban đầu cũng là <b>số điện thoại</b> (hệ thống bắt khách đổi ở lần đầu).</div>
  <button class="btn full" type="submit">Tạo thẻ</button></form>`);
forms.newMemberPos = async (f) => {
  await busy(f.querySelector('button[type=submit]'), async () => {
    try {
      const c = await post('/api/pos/members', { display_name: field(f, 'display_name'), phone: field(f, 'phone') });
      closeModal();
      setCheckout(c);
      toast('Đã tạo thẻ ' + c.card.code + '. Có thể nạp tiền ngay.');
    } catch (e) { toast(e.message, 'error'); }
  });
};

// ---------- Khách tự thanh toán bằng mã QR quán: quầy theo dõi để đối chiếu ----------
function selfPayPanel() {
  const items = P().selfPays;
  if (!S.me.store?.self_pay_enabled || !items) return '';
  return `<div class="panel section" id="selfpays"><div class="headrow"><div><h2>Khách vừa tự thanh toán</h2><p class="sub">Khách quét mã QR của quán. Đối chiếu số tiền với màn hình "Đã thanh toán" của khách (đồng hồ phải đang chạy).</p></div><span class="chip">Tự cập nhật</span></div>
    ${items.length ? items.map((t) => `<div class="lineitem ${t.fresh ? 'freshpay' : ''}"><div class="tx"><span class="txicon" aria-hidden="true">${icon('store', 18)}</span><div><b>${esc(t.customer_name)}</b> <small>${esc(t.phone_masked || '')} · ${esc(t.card_code || '')}</small><br><small>${dt(t.created_at)} · ${esc(t.code)}${t.note ? ' · ' + esc(String(t.note).replace(/^Khách tự thanh toán( · )?/, '')) : ''}</small></div></div>
      <div style="text-align:right"><b class="minus number">−${money(t.amount)}</b>${t.refunded ? '<br><span class="chip warn">Đã hoàn</span>' : ''}</div></div>`).join('') : '<div class="empty">Chưa có khách tự thanh toán trong 12 giờ qua.</div>'}</div>`;
}
let spTimer;
function startSelfPayPoll() {
  clearInterval(spTimer);
  spTimer = setInterval(async () => {
    if (S.path !== '/pos' || document.visibilityState !== 'visible' || !navigator.onLine) return;
    try {
      const items = (await get('/api/pos/self-payments')).items;
      const p = P(), old = new Set((p.selfPays || []).map((x) => x.id));
      const fresh = items.filter((x) => !old.has(x.id));
      if (!fresh.length && items.length === (p.selfPays || []).length) return;
      items.forEach((x) => { x.fresh = fresh.some((f) => f.id === x.id); });
      p.selfPays = items;
      const box = document.getElementById('selfpays');
      if (box) box.outerHTML = selfPayPanel();
      if (fresh[0] && old.size) toast(`${fresh[0].customer_name} vừa tự thanh toán ${money(fresh[0].amount)}`);
    } catch { /* thử lại lần sau */ }
  }, 5000);
  cleanups.add(() => clearInterval(spTimer));
}
