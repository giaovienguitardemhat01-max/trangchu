import { S, render, actions, forms, changes, openModal, updateModal, closeModal, busy, field, hooks } from '../core.js';
import { get, post, patch, del, newKey } from '../api.js';
import { esc, icon, money, num, toast, dt, dshort, kindLabel, methodLabel, statusChip, txlist, metric, pager, today, KINDS } from '../ui.js';
import { PERM_LABEL, presetCheckout, presetMode } from './pos.js';
import { go } from '../core.js';

const O = () => (S.data.o ||= { range: 'today', from: '', to: '', dash: null, members: null, mq: '', mstatus: '', mpage: 1, tx: null, tkind: '', tcard: '', tpage: 1, trange: 'month', rec: null, rrange: 'today', staff: null, settings: null, audit: null });

export function ownerTitle() {
  return { '/admin': 'Tổng quan cửa hàng', '/admin/members': 'Quản lý thành viên', '/admin/transactions': 'Giao dịch', '/admin/reports': 'Báo cáo đối soát', '/admin/menu': 'Menu món & giá', '/admin/settings': 'Cài đặt & phân quyền' }[S.path] || 'Quản trị';
}

const rangeQs = (r, from, to) => (r === 'custom' && from && to ? `from=${from}&to=${to}` : `range=${r}`);

let loadToken = 0;
/** Tải dữ liệu màn chủ quán. Chỉ nhận kết quả của lần tải MỚI NHẤT (lần cũ về muộn không được ghi đè). */
export async function loadOwner(path) {
  const my = ++loadToken;
  const o = O();
  const q = (u) => get(u);
  let patch = {};
  if (path === '/admin') { const [d, pr] = await Promise.all([q('/api/admin/dashboard?' + rangeQs(o.range, o.from, o.to)), q('/api/admin/password-resets')]); patch = { dash: d, resets: pr.items }; }
  if (path === '/admin/members') patch = { members: await q(`/api/admin/members?page=${o.mpage}&q=${encodeURIComponent(o.mq)}&status=${o.mstatus}`) };
  if (path === '/admin/transactions') patch = { tx: await q(`/api/admin/transactions?${rangeQs(o.trange, o.from, o.to)}&page=${o.tpage}&kind=${o.tkind}&card=${encodeURIComponent(o.tcard)}`) };
  if (path === '/admin/menu') patch = { menu: (await q('/api/menu?all=1')).items };
  if (path === '/admin/reports') patch = { rec: await q('/api/admin/reports/reconciliation?' + rangeQs(o.rrange, o.from, o.to)) };
  if (path === '/admin/settings') {
    const [st, se, au, pr] = await Promise.all([q('/api/admin/staff'), q('/api/admin/settings'), q('/api/admin/audit'), q('/api/admin/password-resets')]);
    patch = { staff: st, settings: se, audit: au, resets: pr.items };
  }
  if (my === loadToken) Object.assign(o, patch);
}

const loading = '<div class="mainload"><div class="spinner" role="status" aria-label="Đang tải"></div></div>';

function rangePicker(cur, changeName) {
  const o = O();
  return `<div class="filters"><div class="field"><label for="${changeName}">Khoảng thời gian</label><select id="${changeName}" data-change="${changeName}">
    ${[['today', 'Hôm nay'], ['week', '7 ngày'], ['month', 'Tháng này'], ['all', 'Toàn bộ'], ['custom', 'Tùy chọn…']].map(([v, t]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    ${cur === 'custom' ? `<div class="field"><label for="rfrom">Từ ngày</label><input type="date" id="rfrom" value="${esc(o.from || today())}" max="${today()}"></div><div class="field"><label for="rto">Đến ngày</label><input type="date" id="rto" value="${esc(o.to || today())}" max="${today()}"></div><button class="btn alt" data-action="applyCustom" data-target="${changeName}">Áp dụng</button>` : ''}</div>`;
}

function kpis(k) {
  return `<div class="grid four">${metric('Tiền khách nạp', money(k.topup), k.bonus ? `Tặng thêm ${money(k.bonus)}${k.reward ? ` (gồm ${money(k.reward)} thưởng nhiệm vụ)` : ' (khuyến mãi)'}. Không phải doanh thu` : 'Nạp đã xác nhận trong kỳ (không phải doanh thu)', 'coins', 't1')}${metric('Tiền sử dụng ròng', money(k.net_usage), `Trừ ${money(k.debit)} − hoàn ${money(k.refund)}${k.vouchers_used ? ` · ${k.vouchers_used} voucher giảm ${money(k.discount)}` : ''}`, 'card', 't2')}${metric('Số dư còn lại', money(k.total_balance), 'Nghĩa vụ trên toàn bộ thẻ (gồm thẻ khóa)', 'wallet', 't3')}${metric('Thành viên', num(k.members), `+${num(k.new_members)} mới trong kỳ`, 'users', 't4')}</div>`;
}

function chart(series) {
  const max = Math.max(1, ...series.map((d) => Math.max(d.topup, d.debit, d.refund)));
  const h = (v) => Math.max(v > 0 ? 4 : 0, Math.round((v / max) * 140));
  const total = series.reduce((a, d) => a + d.topup + d.debit + d.refund, 0);
  if (!total) return '<div class="empty">Chưa có giao dịch trong khoảng thời gian này.</div>';
  return `<div class="legend"><span><i style="background:#ab7447"></i>Nạp</span><span><i style="background:#d7b48e"></i>Trừ</span><span><i style="background:#8aa784"></i>Hoàn</span></div>
    <div class="barwrap" role="img" aria-label="Biểu đồ nạp, trừ, hoàn theo ngày">${series.map((d) => `<div class="barcol" title="${dshort(d.day)}: nạp ${money(d.topup)}, trừ ${money(d.debit)}, hoàn ${money(d.refund)}"><div class="bars"><div class="bar topup" style="height:${h(d.topup)}px"></div><div class="bar debit" style="height:${h(d.debit)}px"></div><div class="bar refund" style="height:${h(d.refund)}px"></div></div><small>${dshort(d.day)}</small></div>`).join('')}</div>`;
}

export function ownerView() {
  const o = O();
  const p = S.path;
  if (p === '/admin') {
    const d = o.dash;
    if (!d) return loading;
    const quickPos = `<div class="ownerquick"><button class="btn" data-action="ownerPos" data-mode="TOPUP">${icon('plus', 20)} Nạp tiền cho khách</button><button class="btn alt" data-action="ownerPos" data-mode="DEBIT">${icon('qr', 20)} Thanh toán (trừ tiền)</button><button class="btn ghost" data-action="ownerNewMember">+ Tạo thẻ khách</button></div>`;
    return `${quickPos}${o.resets?.length ? `<div class="notice warnbox" role="status"><b>${o.resets.length} yêu cầu đặt lại mật khẩu</b> đang chờ. <button class="link" data-nav="/admin/settings">Xem và xử lý</button></div>` : ''}<div class="headrow">${rangePicker(o.range, 'dashRange')}</div>${kpis(d.kpi)}
      <div class="grid section"><div class="panel"><div class="headrow"><h2>Hoạt động thẻ</h2><span class="chip">${dshort(d.range.from)} – ${dshort(d.range.to)}</span></div>${chart(d.series)}<p class="sub">Số liệu thật từ sổ giao dịch. Tiền nạp là tiền nhận trước, không cộng trùng với giá trị hàng đã bán.</p></div>
      <div class="panel"><div class="headrow"><h2>Quản trị nhanh</h2></div><div class="menulist">
        <button data-nav="/admin/members">${icon('users')}<span><b>Quản lý thành viên</b><br><small>Tạo thẻ, khóa/mở thẻ, xem số dư</small></span><span class="chev">${icon('chev')}</span></button>
        <button data-nav="/admin/transactions">${icon('history')}<span><b>Giao dịch & hoàn tiền</b><br><small>Lọc, xem chi tiết, hoàn về thẻ</small></span><span class="chev">${icon('chev')}</span></button>
        <button data-nav="/admin/reports">${icon('chart')}<span><b>Báo cáo đối soát</b><br><small>Đầu kỳ + nạp − trừ + hoàn, xuất CSV</small></span><span class="chev">${icon('chev')}</span></button>
        <button data-nav="/admin/settings">${icon('settings')}<span><b>Cài đặt hệ thống</b><br><small>Nhân viên, phân quyền, hạn mức</small></span><span class="chev">${icon('chev')}</span></button>
        <button data-action="showStoreQr">${icon('store')}<span><b>Mã QR của quán</b><br><small>In dán quầy · khách tự quét, tự thanh toán</small></span><span class="chev">${icon('chev')}</span></button>
        <button data-nav="/pos">${icon('qr')}<span><b>Quầy thanh toán</b><br><small>Quét QR, trừ/nạp tiền</small></span><span class="chev">${icon('chev')}</span></button></div></div></div>
      <div class="panel section"><div class="headrow"><h2>Giao dịch mới nhất</h2><button class="link" data-nav="/admin/transactions">Xem tất cả</button></div>${txlist(d.latest, { empty: 'Chưa có giao dịch.' })}</div>`;
  }

  if (p === '/admin/members') {
    const m = o.members;
    return `<div class="panel"><div class="headrow"><div><h2>Danh sách thành viên</h2><p class="sub">${m ? num(m.total) + ' thẻ' : ''}</p></div><button class="btn" data-action="newMember">+ Tạo thẻ</button></div>
      <form data-form="memberSearch" class="filters"><div class="field"><label for="memberQuery">Tìm theo mã thẻ, tên hoặc SĐT</label><input id="memberQuery" name="q" value="${esc(o.mq)}" placeholder="LC… / Minh Anh / 0128" type="search"></div>
      <div class="field"><label for="mstatus">Trạng thái</label><select id="mstatus" name="status"><option value="">Tất cả</option><option value="active" ${o.mstatus === 'active' ? 'selected' : ''}>Hoạt động</option><option value="locked" ${o.mstatus === 'locked' ? 'selected' : ''}>Đã khóa</option></select></div><button class="btn alt" type="submit">${icon('search', 18)} Tìm</button></form>
      ${!m ? loading : m.items.length ? `<div class="tablewrap section"><table class="stack"><thead><tr><th>Thành viên</th><th>Mã thẻ</th><th>Số dư</th><th>Trạng thái</th><th class="hide-m">Tham gia</th><th></th></tr></thead><tbody>
      ${m.items.map((x) => `<tr class="clickable" data-action="memberDetail" data-id="${esc(x.card_id)}" tabindex="0"><td><b>${esc(x.display_name)}</b><br><small>${esc(x.phone_masked || x.email_masked || '')}</small></td><td class="cardcode">${esc(x.card_code)}</td><td class="number">${money(x.balance)}</td><td>${statusChip(x.status)}</td><td class="hide-m">${dt(x.joined_at)}</td><td>${x.status === 'active' ? `<button class="btn alt rowtopup" data-action="ownerTopupCard" data-code="${esc(x.card_code)}">Nạp</button>` : ''}</td></tr>`).join('')}</tbody></table></div>${pager(m.page, m.total, 25, 'memberPage')}` : '<div class="empty">Không tìm thấy thành viên phù hợp.</div>'}</div>`;
  }

  if (p === '/admin/transactions') {
    const t = o.tx;
    return `<div class="panel"><div class="headrow"><div><h2>Nhật ký giao dịch</h2><p class="sub">${t ? num(t.total) + ' giao dịch' : ''}</p></div><a class="btn alt" href="/api/admin/reports/transactions.csv?${rangeQs(o.trange, o.from, o.to)}&kind=${o.tkind}&card=${encodeURIComponent(o.tcard)}" download>Xuất CSV</a></div>
      <div class="filters">${rangePicker(o.trange, 'txRange')}<div class="field"><label for="tkind">Loại</label><select id="tkind" data-change="txKind"><option value="">Tất cả</option>${KINDS.map((k) => `<option value="${k}" ${o.tkind === k ? 'selected' : ''}>${kindLabel(k, true)}</option>`).join('')}</select></div>
      <form data-form="txCard" class="field txcard" style="display:flex;flex-direction:row;gap:6px;align-items:flex-end"><div style="flex:1"><label for="tcard" style="font-size:12px;font-weight:700">Mã thẻ</label><input id="tcard" name="card" value="${esc(o.tcard)}" placeholder="LC…"></div><button class="btn ghost" type="submit" aria-label="Lọc theo mã thẻ">${icon('search', 18)}</button></form></div>
      ${!t ? loading : t.items.length ? `<div class="tablewrap section"><table class="stack"><thead><tr><th>Mã GD / Thời gian</th><th>Thẻ</th><th>Loại</th><th>Số tiền</th><th class="hide-m">Trước → Sau</th><th class="hide-m">Thực hiện</th></tr></thead><tbody>
      ${t.items.map((x) => `<tr class="clickable" data-action="adminTxDetail" data-id="${esc(x.id)}" tabindex="0"><td><b>${esc(x.code)}</b><br><small>${dt(x.created_at)}</small></td><td>${esc(x.card_code)}<br><small>${esc(x.customer_name)}</small></td><td>${kindLabel(x.kind, true)}${x.refunded ? '<br><span class="chip warn">Đã hoàn</span>' : ''}</td><td class="number ${x.kind === 'DEBIT' ? 'minus' : 'plus'}">${x.kind === 'DEBIT' ? '−' : '+'}${money(x.amount)}</td><td class="hide-m">${money(x.balance_before)} → ${money(x.balance_after)}</td><td class="hide-m">${esc(x.actor_name)}</td></tr>`).join('')}</tbody></table></div>${pager(t.page, t.total, 30, 'adminTxPage')}` : '<div class="empty">Không có giao dịch phù hợp.</div>'}</div>`;
  }

  if (p === '/admin/reports') {
    const r = o.rec;
    if (!r) return loading;
    const zero = (v) => (v === 0 ? `<b class="zero">${money(0)} ✓</b>` : `<b class="nonzero">${money(v)} ⚠</b>`);
    return `<div class="headrow">${rangePicker(o.rrange, 'recRange')}<a class="btn alt" href="/api/admin/reports/transactions.csv?${rangeQs(o.rrange, o.from, o.to)}" download>Xuất CSV</a></div>
      <div class="grid four">${metric('Tiền khách nạp', money(r.topup), `Tiền mặt ${money(r.topup_cash)} · CK ${money(r.topup_bank)}`, 'coins', 't1')}${metric('Tiền trừ', money(r.debit), 'Thanh toán bằng thẻ', 'card', 't2')}${metric('Tiền hoàn', money(r.refund), 'Hoàn về thẻ', 'refund', 't3')}${metric('Số dư cuối kỳ', money(r.closing_ledger), 'Theo sổ cái', 'wallet', 't4')}</div>
      <div class="grid section"><div class="panel"><div class="headrow"><div><h2>Đối soát thẻ</h2><p class="sub">${dshort(r.range.from)} – ${dshort(r.range.to)} · giờ Việt Nam</p></div>${r.period_discrepancy === 0 && r.wallet_ledger_discrepancy === 0 ? '<span class="chip">Khớp</span>' : '<span class="chip bad">Có chênh lệch</span>'}</div>
        <div class="lineitem"><span>Số dư đầu kỳ</span><b>${money(r.opening)}</b></div>
        <div class="lineitem"><span>+ Tiền nạp</span><b>${money(r.topup)}</b></div>
        <div class="lineitem"><span>− Tiền trừ</span><b>${money(r.debit)}</b></div>
        <div class="lineitem"><span>+ Tiền tặng khi nạp (khuyến mãi)</span><b>${money(r.bonus || 0)}</b></div>
        <div class="lineitem"><span>+ Tiền hoàn</span><b>${money(r.refund)}</b></div>
        <div class="lineitem"><span>= Số dư cuối kỳ dự kiến</span><b>${money(r.expected_closing)}</b></div>
        <div class="lineitem"><span>Số dư cuối kỳ theo sổ cái</span><b>${money(r.closing_ledger)}</b></div>
        <div class="lineitem"><span>Chênh lệch kỳ</span>${zero(r.period_discrepancy)}</div>
        ${r.closing_vs_wallets_discrepancy !== null ? `<div class="lineitem"><span>Chênh lệch với tổng số dư ví hiện tại</span>${zero(r.closing_vs_wallets_discrepancy)}</div>` : ''}
        <div class="lineitem"><span>Tổng ví = tổng sổ cái (toàn thời gian)</span>${zero(r.wallet_ledger_discrepancy)}</div>
        <div class="lineitem"><span>Số dư trên thẻ đang khóa</span><b>${money(r.locked_balance)}</b></div>
        ${r.mismatched_wallets ? `<div class="notice error">${r.mismatched_wallets} ví lệch sổ cái — cần kiểm tra ngay.</div>` : ''}
        <div class="notice">Tiền nạp là dòng tiền nhận trước, không cộng trùng với giá trị hàng hóa đã bán. Tiền tặng là khuyến mãi: không có tiền mặt tương ứng — đối chiếu két chỉ dùng cột Nạp TM / Nạp CK.</div></div>
      <div class="panel"><h2>Theo người thực hiện</h2>${r.by_staff.length ? `<div class="tablewrap"><table class="stack"><thead><tr><th>Người thực hiện</th><th>Nạp TM</th><th>Nạp CK</th><th>Tặng</th><th>Trừ</th><th>Hoàn</th></tr></thead><tbody>${r.by_staff.map((s) => `<tr><td>${esc(s.actor_name)}<br><small>${s.tx_count} GD</small></td><td>${money(s.topup_cash)}</td><td>${money(s.topup_bank)}</td><td>${money(s.bonus || 0)}</td><td>${money(s.debit)}</td><td>${money(s.refund)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Không có giao dịch trong kỳ.</div>'}
        <h3 class="section">Yêu cầu nạp đang chờ (chưa ghi sổ)</h3>${r.pending_topups.length ? r.pending_topups.map((x) => `<div class="lineitem"><div><b>${esc(x.display_name)}</b><br><small>${esc(x.card_code)} · ${dt(x.created_at)}</small></div><b>${money(x.amount)}</b></div>`).join('') : '<div class="empty">Không có.</div>'}</div></div>
      <div class="panel section"><div class="headrow"><div><h2>Món bán chạy</h2><p class="sub">Từ các đơn bấm món tại quầy và khách tự thanh toán (không tính đơn đã hoàn).</p></div><button class="link" data-nav="/admin/menu">Sửa menu</button></div>
      ${r.top_items?.length ? `<div class="tablewrap"><table class="stack"><thead><tr><th>#</th><th>Món</th><th>Số ly</th><th>Doanh thu</th></tr></thead><tbody>${r.top_items.map((x, i) => `<tr><td>${i + 1}</td><td><b>${esc(x.name)}</b></td><td class="number">${num(x.qty)}</td><td class="number">${money(x.revenue)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Chưa có đơn bấm món trong kỳ.</div>'}</div>`;
  }

  if (p === '/admin/menu') return menuAdminView();

  // Cài đặt
  const st = o.staff, se = o.settings, au = o.audit;
  if (!st || !se) return loading;
  const s = se.settings;
  const pol = (v) => (v === 'phase2' ? '<span class="chip warn">Giai đoạn 2</span>' : '<span class="chip warn">Chờ chốt</span>');
  const resets = o.resets || [];
  const resetPanel = `<div class="panel" id="resets"><div class="headrow"><h2>Yêu cầu đặt lại mật khẩu</h2>${resets.length ? `<span class="chip warn">${resets.length} chờ xử lý</span>` : ''}</div>
    ${resets.length ? resets.map((r) => `<div class="lineitem"><div><b>${esc(r.display_name || 'SĐT chưa có tài khoản')}</b><br><small>${esc(r.phone_masked)}${r.card_code ? ' · ' + esc(r.card_code) : ''} · ${dt(r.created_at)}</small>${r.note ? `<br><small>“${esc(r.note)}”</small>` : ''}</div>
      <div class="actions" style="justify-content:flex-end">${r.has_account ? `<button class="btn" data-action="resolveReset" data-id="${esc(r.id)}" data-do="reset">Đặt lại</button>` : ''}<button class="btn ghost" data-action="resolveReset" data-id="${esc(r.id)}" data-do="reject">Từ chối</button></div></div>`).join('') : '<div class="empty">Không có yêu cầu nào.</div>'}
    <div class="notice">Chỉ đặt lại sau khi đã xác minh đúng chủ thẻ (gặp tại quầy hoặc gọi lại đúng số). Sau khi đặt lại, mật khẩu = số điện thoại và khách bắt buộc đổi khi đăng nhập.</div>
    <button class="btn alt full section" data-action="changePw">Đổi mật khẩu của tôi</button></div>`;
  return `${resetPanel}<div class="grid section"><div class="panel"><div class="headrow"><h2>Nhân viên & phân quyền</h2><button class="btn" data-action="invite">Mời nhân viên</button></div>
      ${st.members.map((m) => `<div class="lineitem"><div><b>${esc(m.display_name)}</b>${m.is_self ? ' <small>(bạn)</small>' : ''}<br><small>${m.role === 'owner' ? 'Chủ cửa hàng' : 'Nhân viên'} · ${esc(m.phone_masked || m.email_masked || '')}</small><br><span class="badgegroup">${m.permissions.map((x) => `<span class="chip warn">${esc(PERM_LABEL[x] || x)}</span>`).join('')}</span></div>
        <div style="text-align:right">${statusChip(m.status)}${m.role === 'staff' ? `<br><button class="link" data-action="editStaff" data-id="${esc(m.id)}">Sửa quyền</button>` : ''}</div></div>`).join('')}
      ${st.invitations.length ? `<h3 class="section">Lời mời đang chờ</h3>${st.invitations.map((i) => `<div class="lineitem"><div><b>${esc(i.display_name || i.identity_value)}</b><br><small>${i.provider === 'phone' ? 'SĐT' : 'Google'} ${esc(i.identity_value)} · hết hạn ${dt(i.expires_at)}</small></div><button class="btn ghost" data-action="cancelInvite" data-id="${esc(i.id)}">Hủy</button></div>`).join('')}` : ''}
      <div class="notice">Nhân viên chỉ có quyền khi được chủ quán mời/cấp. Thu hồi quyền sẽ đăng xuất mọi phiên của người đó.</div></div>
    <div class="panel"><h2>Thông tin cửa hàng & hạn mức</h2><form data-form="settings" novalidate>
      <div class="field"><label for="sname">Tên cửa hàng</label><input id="sname" name="name" value="${esc(se.name)}" maxlength="60"></div>
      <div class="field"><label for="sphone">Hotline hỗ trợ</label><input id="sphone" name="support_phone" value="${esc(s.support_phone || '')}" maxlength="20" placeholder="Chưa thiết lập"></div>
      <div class="grid"><div class="field"><label for="tmin">Nạp tối thiểu (đ)</label><input id="tmin" name="topup_min" inputmode="numeric" value="${s.topup_min ?? ''}" placeholder="Chưa chốt"></div><div class="field"><label for="tmax">Nạp tối đa / lần (đ)</label><input id="tmax" name="topup_max" inputmode="numeric" value="${s.topup_max ?? ''}" placeholder="Chưa chốt"></div></div>
      <div class="field"><label>Các nút nạp nhanh (đ) — quầy và khách bấm chọn nhanh</label><div class="grid four">${[0, 1, 2, 3].map((i) => `<input name="preset${i}" inputmode="numeric" aria-label="Mức nạp nhanh ${i + 1}" value="${s.topup_presets?.[i] ? num(s.topup_presets[i]) : ''}" placeholder="${i < 3 ? '' : 'Bỏ trống'}">`).join('')}</div></div>
      <div class="grid"><div class="field"><label for="bpct">Tặng khi nạp (%)</label><input id="bpct" name="bonus_percent" inputmode="numeric" value="${s.bonus_percent ?? 0}" placeholder="0 = tắt"></div><div class="field"><label for="bmin">Áp dụng từ mức nạp (đ)</label><input id="bmin" name="bonus_min_topup" inputmode="numeric" value="${s.bonus_min_topup ?? ''}" placeholder="Mọi mức"></div></div>
      <h3 class="section">Tài khoản nhận chuyển khoản</h3><p class="sub">Khách thấy mã VietQR của quán ở trang Nạp tiền, tự nhập số tiền khi chuyển. Quầy kiểm tra tiền vào rồi mới cộng vào thẻ.</p>
      <div class="field"><label for="bbin">Ngân hàng</label><select id="bbin" name="bank_bin"><option value="">— Chưa cài —</option>${(se.banks || []).map((b) => `<option value="${b.bin}" ${s.bank_bin === b.bin ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>
      <div class="grid"><div class="field"><label for="bacct">Số tài khoản</label><input id="bacct" name="bank_account" inputmode="numeric" maxlength="24" value="${esc(s.bank_account || '')}" autocomplete="off"></div><div class="field"><label for="bholder">Tên chủ tài khoản (không dấu)</label><input id="bholder" name="bank_holder" maxlength="50" value="${esc(s.bank_holder || '')}" autocomplete="off" style="text-transform:uppercase"></div></div>
      ${se.bank ? '<button type="button" class="btn alt full" data-action="showBankQr">Xem / in mã QR chuyển khoản</button>' : ''}
      <h3 class="section">Khách tự thanh toán bằng mã QR quán</h3>
      <label class="check"><input type="checkbox" name="self_pay_enabled" ${s.self_pay_enabled ? 'checked' : ''}> <span>Cho phép khách quét mã QR của quán để tự trừ tiền từ thẻ</span></label>
      <div class="field"><label for="spmax">Tối đa mỗi lần khách tự thanh toán (đ)</label><input id="spmax" name="self_pay_max" inputmode="numeric" value="${s.self_pay_max ?? ''}" placeholder="Theo hạn mức trừ chung"></div>
      <button type="button" class="btn alt full" data-action="showStoreQr">${icon('qr', 18)} Xem / in mã QR của quán</button>
      <div class="field section"><label for="dmax">Trừ tối đa / giao dịch (đ)</label><input id="dmax" name="debit_max" inputmode="numeric" value="${s.debit_max ?? ''}" placeholder="Không giới hạn"></div>
      <button class="btn full" type="submit">Lưu cài đặt</button></form>
      ${loyaltySettings(s)}
      <h3 class="section">Chính sách thẻ</h3><div class="lineitem"><span>Đơn vị tiền</span><b>VND</b></div><div class="lineitem"><span>Nạp tại quầy</span><span class="chip">Bật</span></div>
      <div class="lineitem"><span>Nạp online (cổng thanh toán)</span>${pol(se.policies.online_topup)}</div><div class="lineitem"><span>Ưu đãi tặng khi nạp</span>${s.bonus_percent ? `<span class="chip">Đang bật ${s.bonus_percent}%</span>` : '<span class="chip warn">Tắt</span>'}</div>
      <div class="lineitem"><span>Thời hạn số dư</span>${pol(se.policies.expiry)}</div><div class="lineitem"><span>Hoàn tiền mặt</span>${pol(se.policies.cash_refund)}</div>
      <div class="notice">Tiền tặng cộng vào thẻ cùng lúc với lần nạp, ghi thành giao dịch riêng và tách riêng trong báo cáo. Hệ thống không tự hết hạn số dư hay hoàn tiền mặt (chưa có chính sách).</div></div></div>
    <div class="panel section"><h2>Nhật ký hệ thống</h2><div class="tablewrap"><table class="stack"><thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th class="hide-m">Đối tượng</th></tr></thead><tbody>
      ${(au?.items || []).map((a) => `<tr><td>${dt(a.created_at)}</td><td>${esc(a.actor_name || 'Hệ thống')}</td><td>${esc(AUDIT_LABEL[a.action] || a.action)}${a.metadata?.reason ? `<br><small>${esc(a.metadata.reason)}</small>` : ''}${a.metadata?.code ? `<br><small>${esc(a.metadata.code)} · ${money(a.metadata.amount)}</small>` : ''}</td><td class="hide-m"><small>${esc(a.target_type || '')}</small></td></tr>`).join('')}</tbody></table></div></div>`;
}

const AUDIT_LABEL = {
  'tx.topup': 'Nạp tiền', 'tx.debit': 'Trừ tiền', 'tx.refund': 'Hoàn tiền', 'card.locked': 'Khóa thẻ', 'card.unlocked': 'Mở khóa thẻ', 'card.replaced': 'Thay thẻ',
  'member.created': 'Tạo thẻ thành viên', 'staff.invited': 'Mời nhân viên', 'staff.granted': 'Cấp quyền nhân viên', 'staff.revoked': 'Thu hồi quyền', 'staff.updated': 'Cập nhật quyền',
  'staff.invitation_accepted': 'Nhận lời mời', 'staff.invitation_cancelled': 'Hủy lời mời', 'settings.updated': 'Cập nhật cài đặt', 'report.exported': 'Xuất báo cáo CSV',
  'auth.login': 'Đăng nhập', 'auth.logout': 'Đăng xuất', 'auth.role_denied': 'Từ chối đổi vai trò', 'user.registered': 'Đăng ký mới', 'user.onboarded': 'Hoàn thiện hồ sơ',
  'pos.scan': 'Quét QR', 'pos.lookup': 'Tra cứu thẻ', 'pos.manual_code_failed': 'Sai mã xác nhận', 'topup_request.created': 'Khách tạo yêu cầu nạp', 'identity.linked': 'Liên kết đăng nhập',
  'identity.link_conflict': 'Liên kết bị trùng', 'owner.bootstrapped': 'Khởi tạo chủ cửa hàng',
};

// ---------- Bộ lọc ----------
const setRange = (key) => (el) => { const o = O(); o[key] = el.value; if (el.value !== 'custom') { o.tpage = 1; hooks.refresh(); } else render(); };
changes.dashRange = setRange('range');
changes.txRange = setRange('trange');
changes.recRange = setRange('rrange');
actions.applyCustom = () => {
  const o = O();
  o.from = document.getElementById('rfrom').value; o.to = document.getElementById('rto').value;
  if (!o.from || !o.to || o.from > o.to) return toast('Khoảng ngày không hợp lệ.', 'error');
  hooks.refresh();
};
changes.txKind = (el) => { const o = O(); o.tkind = el.value; o.tpage = 1; hooks.refresh(); };
forms.txCard = (f) => { const o = O(); o.tcard = field(f, 'card'); o.tpage = 1; hooks.refresh(); };
actions.adminTxPage = (el) => { O().tpage = Number(el.dataset.page); hooks.refresh(); };
forms.memberSearch = (f) => { const o = O(); o.mq = field(f, 'q'); o.mstatus = f.elements.namedItem('status').value; o.mpage = 1; hooks.refresh(); };
actions.memberPage = (el) => { O().mpage = Number(el.dataset.page); hooks.refresh(); };

// ---------- Thành viên ----------
actions.newMember = () => openModal('Tạo thẻ thành viên', `<form data-form="newMember" novalidate><div class="field"><label for="nm">Tên thành viên</label><input id="nm" name="display_name" maxlength="60" required></div>
  <div class="field"><label for="np">Số điện thoại</label><input id="np" name="phone" type="tel" inputmode="tel" required></div>
  <div class="notice">Thẻ số dư 0 đ. Khách đăng nhập bằng OTP số này để nhận thẻ. Mỗi SĐT chỉ một tài khoản.</div><button class="btn full" type="submit">Tạo thẻ số dư 0</button></form>`);
forms.newMember = async (f) => {
  await busy(f.querySelector('button'), async () => {
    try { const r = await post('/api/admin/members', { display_name: field(f, 'display_name'), phone: field(f, 'phone') }); closeModal(); toast('Đã tạo thẻ.'); await hooks.refresh(); openMember(r.card_id); }
    catch (e) { toast(e.message, 'error'); }
  });
};

async function openMember(id) {
  openModal('Chi tiết thành viên', loading, { wide: true });
  try {
    const m = await get('/api/admin/members/' + id);
    updateModal(`<div class="summary"><div><b>${esc(m.display_name)}</b><br><small class="cardcode">${esc(m.card_code)}</small><br>${m.tier ? `<span class="chip tierchip lv${m.tier.level}">Hạng ${esc(m.tier.name)}</span> ` : ''}${statusChip(m.status)}</div><div style="text-align:right"><small>Số dư</small><div class="money" style="font-size:24px">${money(m.balance)}</div></div></div>
      <div class="lineitem"><span>Số điện thoại</span><b>${esc(m.phone_masked || '—')}${m.phone_masked && !m.phone_verified ? ' <small>(chờ khách xác minh)</small>' : ''}</b></div>
      ${m.tier ? `<div class="lineitem"><span>Tổng đã nạp</span><b>${money(m.tier.total_topup)}${m.tier.next ? ` <small>(còn ${money(m.tier.next.remaining)} lên ${esc(m.tier.next.name)})</small>` : ''}</b></div>` : ''}
      <div class="lineitem"><span>Google</span><b>${esc(m.email_masked || '—')}</b></div><div class="lineitem"><span>Tham gia</span><b>${dt(m.joined_at)}</b></div>
      ${m.status_reason ? `<div class="lineitem"><span>Lý do trạng thái</span><b>${esc(m.status_reason)}</b></div>` : ''}
      ${m.replaced_cards.length ? `<div class="lineitem"><span>Mã thẻ cũ</span><b>${m.replaced_cards.map((c) => esc(c.public_code)).join(', ')}</b></div>` : ''}
      <div class="actions section"><button class="btn ${m.status === 'active' ? 'danger' : 'alt'}" data-action="lockCard" data-id="${esc(m.card_id)}" data-to="${m.status === 'active' ? 'locked' : 'active'}">${m.status === 'active' ? 'Khóa thẻ' : 'Mở khóa thẻ'}</button><button class="btn ghost" data-action="replaceCard" data-id="${esc(m.card_id)}">Thay mã thẻ</button><button class="btn ghost" data-action="resetMemberPw" data-id="${esc(m.card_id)}">Đặt lại mật khẩu</button></div>
      ${m.status === 'active' ? `<button class="btn full section" data-action="ownerTopupCard" data-code="${esc(m.card_code)}">${icon('plus', 20)} Nạp tiền vào thẻ này</button>` : '<div class="notice error section">Thẻ đang khóa: mở khóa trước khi nạp tiền.</div>'}
      <h3 class="section">Lịch sử giao dịch</h3>${txlist(m.transactions, { empty: 'Chưa có giao dịch.' })}`);
  } catch (e) { updateModal(`<div class="notice error">${esc(e.message)}</div>`); }
}
actions.memberDetail = (el) => openMember(el.dataset.id);

actions.lockCard = (el) => {
  const to = el.dataset.to, id = el.dataset.id;
  openModal(to === 'locked' ? 'Khóa thẻ' : 'Mở khóa thẻ', `<form data-form="lockCard" data-id="${esc(id)}" data-to="${to}" novalidate><p class="sub">${to === 'locked' ? 'Khóa không xóa số dư. Thẻ khóa không thể thanh toán/nạp và không tạo mã QR mới.' : 'Mở khóa sau khi đã xác minh chủ thẻ.'}</p>
    <div class="field"><label for="lr">Lý do (bắt buộc)</label><input id="lr" name="reason" maxlength="200" required placeholder="${to === 'locked' ? 'Ví dụ: khách báo mất điện thoại' : 'Ví dụ: đã xác minh CCCD tại quầy'}"></div>
    <button class="btn ${to === 'locked' ? 'danger' : ''} full" type="submit">Xác nhận</button></form>`);
};
forms.lockCard = async (f) => {
  const reason = field(f, 'reason');
  if (!reason) return toast('Cần nhập lý do.', 'error');
  await busy(f.querySelector('button'), async () => {
    try { await patch(`/api/admin/cards/${f.dataset.id}/status`, { status: f.dataset.to, reason }); toast('Đã cập nhật trạng thái thẻ.'); await hooks.refresh(); openMember(f.dataset.id); }
    catch (e) { toast(e.message, 'error'); }
  });
};
actions.replaceCard = (el) => openModal('Thay mã thẻ', `<form data-form="replaceCard" data-id="${esc(el.dataset.id)}" novalidate><p class="sub">Tạo mã thẻ mới, giữ nguyên ví, số dư và lịch sử. Mã cũ không dùng được nữa.</p>
  <div class="field"><label for="rr">Lý do (bắt buộc)</label><input id="rr" name="reason" maxlength="200" required placeholder="Ví dụ: lộ mã thẻ"></div><button class="btn full" type="submit">Thay mã thẻ</button></form>`);
forms.replaceCard = async (f) => {
  await busy(f.querySelector('button'), async () => {
    try { const r = await post(`/api/admin/cards/${f.dataset.id}/replace`, { reason: field(f, 'reason') }); toast('Đã thay mã thẻ.'); await hooks.refresh(); openMember(r.card_id); }
    catch (e) { toast(e.message, 'error'); }
  });
};

// ---------- Giao dịch & hoàn tiền ----------
async function openTx(id) {
  openModal('Chi tiết giao dịch', loading);
  try {
    const t = await get('/api/admin/transactions/' + id);
    const canRefund = t.kind === 'DEBIT' && !t.refund_code;
    updateModal(`<div class="lineitem"><span>Mã GD</span><b>${esc(t.code)}</b></div><div class="lineitem"><span>Loại</span><b>${kindLabel(t.kind, true)}</b></div>
      <div class="lineitem"><span>Khách / Thẻ</span><b>${esc(t.customer_name)} · ${esc(t.card_code)}</b></div><div class="lineitem"><span>Số tiền</span><b>${money(t.amount)}</b></div>
      <div class="lineitem"><span>Trước / Sau</span><b>${money(t.balance_before)} / ${money(t.balance_after)}</b></div>
      ${t.payment_method ? `<div class="lineitem"><span>Phương thức</span><b>${esc(methodLabel(t.payment_method))}</b></div>` : ''}${t.external_reference ? `<div class="lineitem"><span>Tham chiếu</span><b>${esc(t.external_reference)}</b></div>` : ''}
      <div class="lineitem"><span>Thực hiện</span><b>${esc(t.actor_name)}</b></div><div class="lineitem"><span>Thời gian</span><b>${dt(t.created_at)}</b></div>
      ${t.original_code ? `<div class="lineitem"><span>Hoàn cho GD</span><b>${esc(t.original_code)}</b></div>` : ''}${t.refund_code ? `<div class="lineitem"><span>Đã hoàn bởi GD</span><b>${esc(t.refund_code)}</b></div>` : ''}
      ${t.reason || t.note ? `<p class="sub section">${esc(t.reason || t.note)}</p>` : ''}
      ${canRefund ? `<button class="btn ghost full section" data-action="refundForm" data-id="${esc(t.id)}" data-amount="${t.amount}" data-card="${esc(t.card_code)}">${icon('refund', 18)} Hoàn tiền giao dịch</button>` : ''}`);
  } catch (e) { updateModal(`<div class="notice error">${esc(e.message)}</div>`); }
}
actions.adminTxDetail = (el) => openTx(el.dataset.id);

let refundKey = null;
actions.refundForm = (el) => {
  refundKey = newKey();
  updateModal(`<p>Hoàn toàn bộ <b>${money(el.dataset.amount)}</b> về thẻ <b>${esc(el.dataset.card)}</b>. Giao dịch gốc vẫn được lưu; tạo giao dịch hoàn liên kết.</p>
    <form data-form="refund" data-id="${esc(el.dataset.id)}" novalidate><div class="field"><label for="rreason">Lý do hoàn tiền (bắt buộc)</label><input id="rreason" name="reason" maxlength="200" required placeholder="Ví dụ: hủy hóa đơn, nhập sai số tiền"></div>
    <div class="notice">Hoàn về số dư thẻ — không hoàn tiền mặt (chính sách chưa chốt).</div><button class="btn full" type="submit">Xác nhận hoàn tiền</button></form>`);
  document.getElementById('rreason')?.focus();
};
forms.refund = async (f) => {
  const reason = field(f, 'reason');
  if (reason.length < 3) return toast('Nhập lý do hoàn tiền.', 'error');
  await busy(f.querySelector('button'), async () => {
    try {
      const r = await post(`/api/admin/transactions/${f.dataset.id}/refund`, { reason }, { 'Idempotency-Key': refundKey });
      closeModal(); toast(`Đã hoàn ${money(r.receipt.amount)} · ${r.receipt.code}`); await hooks.refresh();
    } catch (e) { toast(e.message, 'error'); }
  });
};

// ---------- Nhân viên ----------
const permChecks = (sel) => `<div class="checks">${Object.entries(PERM_LABEL).map(([k, v]) => `<label><input type="checkbox" name="perm" value="${k}" ${sel.includes(k) ? 'checked' : ''}> ${esc(v)}</label>`).join('')}</div>`;
actions.invite = () => openModal('Mời nhân viên', `<form data-form="invite" novalidate><div class="field"><label for="iv">Số điện thoại hoặc email Google</label><input id="iv" name="identity" required placeholder="0901234567 hoặc ten@gmail.com"></div>
  <div class="field"><label for="ivn">Tên hiển thị (tuỳ chọn)</label><input id="ivn" name="display_name" maxlength="60"></div><b>Quyền được cấp</b>${permChecks(['pos.debit', 'pos.topup', 'pos.lookup', 'pos.member_create'])}
  <div class="notice">Người được mời đăng nhập bằng đúng SĐT (OTP) hoặc Google này để nhận quyền. Lời mời hết hạn sau 7 ngày.</div><button class="btn full" type="submit">Gửi lời mời</button></form>`);
const checkedPerms = (f) => [...f.querySelectorAll('input[name=perm]:checked')].map((x) => x.value);
forms.invite = async (f) => {
  await busy(f.querySelector('button[type=submit]'), async () => {
    try { const r = await post('/api/admin/staff/invitations', { identity: field(f, 'identity'), display_name: field(f, 'display_name'), permissions: checkedPerms(f) }); closeModal(); toast(r.status === 'granted' ? 'Đã cấp quyền cho tài khoản hiện có.' : 'Đã tạo lời mời.'); await hooks.refresh(); }
    catch (e) { toast(e.message, 'error'); }
  });
};
actions.cancelInvite = async (el) => { await busy(el, async () => { try { await post(`/api/admin/staff/invitations/${el.dataset.id}/cancel`); toast('Đã hủy lời mời.'); await hooks.refresh(); } catch (e) { toast(e.message, 'error'); } }); };
actions.editStaff = (el) => {
  const m = O().staff.members.find((x) => x.id === el.dataset.id);
  openModal('Quyền của ' + m.display_name, `<form data-form="editStaff" data-id="${esc(m.id)}" novalidate>${permChecks(m.permissions)}<button class="btn full" type="submit">Lưu quyền</button></form>
    <div class="section">${m.status === 'active' ? `<button class="btn danger full" data-action="revokeStaff" data-id="${esc(m.id)}" data-to="revoked">Thu hồi quyền & đăng xuất</button>` : `<button class="btn alt full" data-action="revokeStaff" data-id="${esc(m.id)}" data-to="active">Kích hoạt lại</button>`}</div>`);
};
forms.editStaff = async (f) => {
  await busy(f.querySelector('button'), async () => {
    try { await patch('/api/admin/staff/' + f.dataset.id, { permissions: checkedPerms(f) }); closeModal(); toast('Đã cập nhật quyền.'); await hooks.refresh(); }
    catch (e) { toast(e.message, 'error'); }
  });
};
actions.revokeStaff = async (el) => {
  await busy(el, async () => {
    try { await patch('/api/admin/staff/' + el.dataset.id, { status: el.dataset.to }); closeModal(); toast(el.dataset.to === 'revoked' ? 'Đã thu hồi quyền.' : 'Đã kích hoạt lại.'); await hooks.refresh(); }
    catch (e) { toast(e.message, 'error'); }
  });
};

forms.settings = async (f) => {
  const v = (n) => field(f, n).replace(/[.\s,đ]/g, '');
  await busy(f.querySelector('button'), async () => {
    try { const saved = await patch('/api/admin/settings', { name: field(f, 'name'), support_phone: field(f, 'support_phone'), topup_min: v('topup_min') || null, topup_max: v('topup_max') || null, debit_max: v('debit_max') || null, bonus_percent: v('bonus_percent') || 0, bonus_min_topup: v('bonus_min_topup') || null, self_pay_enabled: f.elements.namedItem('self_pay_enabled').checked, self_pay_max: v('self_pay_max') || null, topup_presets: [0, 1, 2, 3].map((i) => v('preset' + i)).filter(Boolean), bank_bin: field(f, 'bank_bin'), bank_account: field(f, 'bank_account'), bank_holder: field(f, 'bank_holder') }); loadToken++; O().settings = saved; render(); toast('Đã lưu cài đặt.'); await hooks.loadMe(); await hooks.refresh(); }
    catch (e) { toast(e.message, 'error'); }
  });
};

// ---------- Đặt lại mật khẩu ----------
actions.resolveReset = async (el) => {
  const reset = el.dataset.do === 'reset';
  await busy(el, async () => {
    try {
      await post('/api/admin/password-resets/' + el.dataset.id, { action: el.dataset.do });
      toast(reset ? 'Đã đặt lại: mật khẩu của khách giờ là số điện thoại.' : 'Đã từ chối yêu cầu.');
      await hooks.refresh();
    } catch (e) { toast(e.message, 'error'); }
  });
};
actions.resetMemberPw = (el) => openModal('Đặt lại mật khẩu', `<p class="sub">Mật khẩu của khách sẽ trở về <b>số điện thoại</b>; mọi phiên đăng nhập hiện tại bị đăng xuất và khách phải đổi mật khẩu khi vào lại. Chỉ làm sau khi đã xác minh đúng chủ thẻ.</p>
  <div class="actions"><button class="btn ghost" data-action="closeModal" style="flex:1">Hủy</button><button class="btn" data-action="confirmResetMemberPw" data-id="${esc(el.dataset.id)}" style="flex:2">Đặt lại mật khẩu</button></div>`);
actions.confirmResetMemberPw = async (el) => {
  await busy(el, async () => {
    try { await post(`/api/admin/members/${el.dataset.id}/reset-password`); closeModal(); toast('Đã đặt lại mật khẩu về số điện thoại.'); }
    catch (e) { toast(e.message, 'error'); }
  });
};

// ---------- Chủ quán dùng chức năng quầy ----------
actions.ownerPos = (el) => { presetMode(el.dataset.mode); go('/pos'); };
actions.ownerNewMember = () => { presetMode('TOPUP'); go('/pos'); setTimeout(() => actions.newMemberPos?.(), 50); };
actions.ownerTopupCard = async (el) => {
  await busy(el, async () => {
    try {
      // Chủ quán nhập mã thẻ từ danh sách: phiên tra cứu cho phép nạp; trừ tiền vẫn cần QR / mã 6 số của khách.
      const c = await post('/api/pos/lookup', { card_code: el.dataset.code });
      closeModal();
      presetCheckout(c, 'TOPUP');
      go('/pos');
    } catch (e) { toast(e.message, 'error'); }
  });
};

// ---------- Mã QR của quán (in dán ở quầy) ----------
actions.showStoreQr = async () => {
  openModal('Mã QR thanh toán của quán', loading);
  try {
    const q = await get('/api/admin/store-qr');
    updateModal(`<div class="printqr"><div class="pq-brand">LAM<span>COFFEE</span></div><div class="pq-title">Quét mã để thanh toán bằng thẻ LAM</div>
      <div class="pq-code">${q.svg}</div><div class="pq-steps">Mở camera điện thoại → quét mã → nhập số tiền hóa đơn → Thanh toán<br>Đưa màn hình "Đã thanh toán" cho nhân viên xem</div><div class="pq-url">${esc(q.url)}</div></div>
      ${q.enabled ? '' : '<div class="notice error">Tính năng tự thanh toán đang TẮT. Bật trong Cài đặt trước khi dán mã.</div>'}
      <div class="notice">Mã này cố định, không chứa thông tin khách hay số tiền: khách phải đăng nhập và tự xác nhận trên điện thoại của mình. Nên dán ở nơi nhân viên nhìn thấy được.</div>
      <button class="btn full" data-action="printQr">In mã QR</button>`);
  } catch (e) { updateModal(`<div class="notice error">${esc(e.message)}</div>`); }
};
actions.showBankQr = async () => {
  openModal('Mã QR chuyển khoản của quán', loading);
  try {
    const q = await get('/api/admin/bank-qr');
    updateModal(`<div class="printqr"><div class="pq-brand">LAM<span>COFFEE</span></div><div class="pq-title">Chuyển khoản cho LAM COFFEE</div>
      <div class="pq-code">${q.svg}</div><div class="pq-steps"><b>${esc(q.bank_name)}</b> · ${esc(q.bank_account)}<br>${esc(q.bank_holder)}</div></div>
      <div class="notice">Mã tĩnh: khách tự nhập số tiền. Khách nạp thẻ thì nên ghi nội dung "LAM + mã thẻ" (trang Nạp tiền của khách đã điền sẵn). Chuyển khoản không tự cộng vào thẻ: quầy kiểm tra rồi nạp với phương thức "Chuyển khoản".</div>
      <button class="btn full" data-action="printQr">In mã QR</button>`);
  } catch (e) { updateModal(`<div class="notice error">${esc(e.message)}</div>`); }
};
actions.printQr = () => { try { window.print(); } catch { toast('Trình duyệt không cho in. Hãy chụp màn hình mã QR.', 'error'); } };

// ---------- Menu món & giá ----------
function menuAdminView() {
  const items = O().menu;
  if (!items) return loading;
  const cats = [...new Set(items.map((x) => x.category))];
  const on = items.filter((x) => x.active).length;
  return `<div class="panel"><div class="headrow"><div><h2>Menu của quán</h2><p class="sub">${on} món đang bán${items.length > on ? ` · ${items.length - on} món đang ẩn` : ''}. Quầy bấm món để tính tiền; khách quét mã QR quán cũng chọn được món.</p></div>
    <button class="btn" data-action="menuNew">${icon('plus', 18)} Thêm món</button></div>
    ${cats.map((c) => `<div class="mcat"><h3>${esc(c)}</h3>${items.filter((x) => x.category === c).map((x) => `<div class="mrow${x.active ? '' : ' off'}"><div><b class="mname">${esc(x.name)}</b>${x.active ? '' : ' <span class="chip warn">Đang ẩn</span>'}</div><span class="mprice">${money(x.price)}</span>
      <span class="macts"><button class="btn alt" data-action="menuEdit" data-id="${esc(x.id)}">Sửa</button><button class="btn ghost" data-action="menuToggle" data-id="${esc(x.id)}">${x.active ? 'Ẩn' : 'Bán lại'}</button><button class="btn ghost" data-action="menuDelete" data-id="${esc(x.id)}" aria-label="Xóa ${esc(x.name)}">Xóa</button></span></div>`).join('')}</div>`).join('') || '<div class="empty">Chưa có món nào. Bấm “Thêm món”.</div>'}
    <div class="notice section">Đổi giá có hiệu lực ngay cho đơn mới. Giao dịch cũ giữ nguyên tên món và giá lúc bán. Món tạm hết: bấm <b>Ẩn</b> thay vì xóa.</div></div>`;
}

function menuForm(x) {
  const cats = [...new Set((O().menu || []).map((m) => m.category))];
  return `<form data-form="menuSave" novalidate data-id="${esc(x?.id || '')}">
    <div class="field"><label for="mcat">Nhóm món</label><input id="mcat" name="category" list="mcats" maxlength="40" required value="${esc(x?.category || cats[0] || '')}" autocomplete="off"><datalist id="mcats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist><small>Chọn nhóm có sẵn hoặc gõ tên nhóm mới.</small></div>
    <div class="field"><label for="mname">Tên món</label><input id="mname" name="name" maxlength="60" required value="${esc(x?.name || '')}" placeholder="Ví dụ: Bạc Xỉu Đá" autocomplete="off"></div>
    <div class="field"><label for="mprice">Giá (VNĐ)</label><input id="mprice" name="price" inputmode="numeric" required value="${x ? num(x.price) : ''}" placeholder="45.000" autocomplete="off"></div>
    <button class="btn full" type="submit">${x ? 'Lưu thay đổi' : 'Thêm món'}</button></form>`;
}
const menuById = (id) => (O().menu || []).find((x) => x.id === id);
const reloadMenu = async () => { O().menu = (await get('/api/menu?all=1')).items; S.data.menu = null; render(); };

actions.menuNew = () => openModal('Thêm món', menuForm(null));
actions.menuEdit = (el) => { const x = menuById(el.dataset.id); if (x) openModal('Sửa món', menuForm(x)); };
forms.menuSave = async (f) => {
  const id = f.dataset.id;
  const body = { category: field(f, 'category'), name: field(f, 'name'), price: field(f, 'price').replace(/\D/g, '') };
  await busy(f.querySelector('button[type=submit]'), async () => {
    try {
      if (id) await patch('/api/admin/menu/' + id, body); else await post('/api/admin/menu', body);
      closeModal(); toast(id ? 'Đã lưu món ' + body.name : 'Đã thêm món ' + body.name);
      await reloadMenu();
    } catch (e) { toast(e.message, 'error'); }
  });
};
actions.menuToggle = async (el) => {
  const x = menuById(el.dataset.id);
  if (!x) return;
  await busy(el, async () => {
    try { await patch('/api/admin/menu/' + x.id, { active: !x.active }); toast(x.active ? `Đã ẩn "${x.name}"` : `Đã bán lại "${x.name}"`); await reloadMenu(); }
    catch (e) { toast(e.message, 'error'); }
  });
};
actions.menuDelete = (el) => {
  const x = menuById(el.dataset.id);
  if (!x) return;
  openModal('Xóa món?', `<p>Xóa <b>${esc(x.name)}</b> (${money(x.price)}) khỏi menu?</p><div class="notice">Giao dịch cũ vẫn giữ tên món và giá đã bán. Nếu chỉ tạm hết, nên bấm <b>Ẩn</b>.</div>
    <div class="actions"><button class="btn ghost" data-action="closeModal" style="flex:1">Hủy</button><button class="btn danger" data-action="menuDeleteYes" data-id="${esc(x.id)}" style="flex:1">Xóa món</button></div>`);
};
actions.menuDeleteYes = async (el) => {
  await busy(el, async () => {
    try { await del('/api/admin/menu/' + el.dataset.id); closeModal(); toast('Đã xóa món'); await reloadMenu(); }
    catch (e) { toast(e.message, 'error'); }
  });
};

// ---------- Cài đặt cấp độ thành viên & nhiệm vụ ----------
function loyaltySettings(s) {
  const ts = s.tiers || [];
  const ms = s.missions || [];
  const row = (t, i) => `<div class="tieredit"><div class="field"><label for="tn${i}">Tên hạng ${i + 1}</label><input id="tn${i}" name="tn${i}" maxlength="30" value="${esc(t?.name || '')}" placeholder="${i ? 'Bỏ trống = không dùng' : 'Thành viên'}"></div>
    <div class="field"><label for="tm${i}">Tổng nạp từ (đ)</label><input id="tm${i}" name="tm${i}" inputmode="numeric" value="${t ? num(t.min_topup) : ''}" ${i === 0 ? 'readonly' : ''}></div>
    <div class="field"><label for="tx${i}">Tặng thêm %</label><input id="tx${i}" name="tx${i}" inputmode="numeric" value="${t ? t.extra_percent : ''}"></div></div>`;
  return `<form data-form="loyaltySettings" novalidate class="section"><h3>Cấp độ thành viên</h3><p class="sub">Hạng tính theo tổng tiền khách đã nạp (không tính tiền tặng). % tặng thêm cộng vào ưu đãi ${s.bonus_percent || 0}% chung.</p>
    ${[0, 1, 2, 3, 4].map((i) => row(ts[i], i)).join('')}
    <h3 class="section">Nhiệm vụ & voucher</h3><p class="sub">Hệ thống tự chấm sau mỗi lần khách thanh toán và trao thưởng ngay (mỗi nhiệm vụ một lần mỗi kỳ). Voucher có mức đơn tối thiểu để khách gọi thêm món, và hết hạn sau số ngày đã đặt.</p>
    ${ms.map((m) => `<div class="missedit"><label class="check"><input type="checkbox" name="me_${m.key}" ${m.enabled ? 'checked' : ''}> <span><b>${esc(m.title)}</b> · ${esc(m.period)}</span></label>
      <div class="grid${m.key === 'combo_month' ? ' three' : ''}">${m.key === 'visits_week' ? `<div class="field"><label>Số lần ghé / tuần</label><input name="mt_${m.key}" inputmode="numeric" value="${m.target}"></div>` : ''}${m.key === 'spend_month' ? `<div class="field"><label>Chi tiêu / tháng (đ)</label><input name="mt_${m.key}" inputmode="numeric" value="${num(m.target)}"></div>` : ''}${m.key === 'combo_month' ? `<div class="field"><label>Số đơn / tháng</label><input name="mt_${m.key}" inputmode="numeric" value="${m.target}"></div><div class="field"><label>Mỗi đơn từ (món)</label><input name="mi_${m.key}" inputmode="numeric" value="${m.min_items}"></div>` : ''}
      <div class="field"><label>Loại thưởng</label><select name="mk_${m.key}"><option value="voucher" ${m.reward_type !== 'cash' ? 'selected' : ''}>Voucher giảm giá</option><option value="cash" ${m.reward_type === 'cash' ? 'selected' : ''}>Tiền vào thẻ</option></select></div>
      <div class="field"><label>Giá trị (đ)</label><input name="mr_${m.key}" inputmode="numeric" value="${num(m.reward)}"></div>
      <div class="field"><label>Voucher: đơn từ (đ)</label><input name="mo_${m.key}" inputmode="numeric" value="${num(m.min_order || 0)}"></div>
      <div class="field"><label>Voucher: hạn dùng (ngày)</label><input name="md_${m.key}" inputmode="numeric" value="${m.valid_days || 7}"></div></div></div>`).join('')}
    <button class="btn full" type="submit">Lưu cấp độ & nhiệm vụ</button></form>`;
}
forms.loyaltySettings = async (f) => {
  const v = (n) => (f.elements.namedItem(n)?.value || '').replace(/[.\s,đ%]/g, '');
  const tiers = [0, 1, 2, 3, 4].map((i) => ({ name: (f.elements.namedItem('tn' + i)?.value || '').trim(), min_topup: Number(v('tm' + i) || 0), extra_percent: Number(v('tx' + i) || 0) })).filter((t, i) => t.name || i === 0);
  const missions = (O().settings?.settings?.missions || []).map((m) => ({ key: m.key, enabled: !!f.elements.namedItem('me_' + m.key)?.checked, reward: Number(v('mr_' + m.key)), reward_type: f.elements.namedItem('mk_' + m.key)?.value || 'voucher', min_order: Number(v('mo_' + m.key) || 0), valid_days: Number(v('md_' + m.key) || 7), ...(f.elements.namedItem('mt_' + m.key) ? { target: Number(v('mt_' + m.key)) } : {}), ...(f.elements.namedItem('mi_' + m.key) ? { min_items: Number(v('mi_' + m.key)) } : {}) }));
  await busy(f.querySelector('button[type=submit]'), async () => {
    try { const saved = await patch('/api/admin/settings', { tiers, missions }); loadToken++; O().settings = saved; render(); toast('Đã lưu cấp độ & nhiệm vụ.'); await hooks.loadMe(); }
    catch (e) { toast(e.message, 'error'); }
  });
};
