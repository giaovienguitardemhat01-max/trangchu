import { S, render, actions, forms, changes, openModal, updateModal, closeModal, busy, field, hooks } from '../core.js';
import { get, post, patch, del, newKey } from '../api.js';
import { esc, icon, money, num, toast, dt, dshort, kindLabel, methodLabel, statusChip, txlist, metric, pager, today } from '../ui.js';
import { PERM_LABEL, presetCheckout, presetMode } from './pos.js';
import { go } from '../core.js';

const O = () => (S.data.o ||= { range: 'week', from: '', to: '', dash: null, members: null, mq: '', mstatus: '', mpage: 1, tx: null, tkind: '', tcard: '', tpage: 1, trange: 'month', rec: null, rrange: 'today', staff: null, settings: null, audit: null });

export function ownerTitle() {
  return { '/admin': 'Tổng quan cửa hàng', '/admin/members': 'Quản lý thành viên', '/admin/transactions': 'Giao dịch', '/admin/reports': 'Báo cáo đối soát', '/admin/menu': 'Menu món & giá', '/admin/settings': 'Cài đặt & phân quyền' }[S.path] || 'Quản trị';
}

const txQs = (o) => (o.trange === 'custom' && o.tfrom && o.tto ? `from=${o.tfrom}&to=${o.tto}` : `range=${o.trange}`);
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
  if (path === '/admin/transactions') patch = { tx: await q(`/api/admin/transactions?${txQs(o)}&page=${o.tpage}&kind=${o.tkind}&card=${encodeURIComponent(o.tcard)}`) };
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
    const quickPos = `<div class="ownerquick"><button class="btn" data-action="ownerPos" data-mode="TOPUP">${icon('plus', 20)} Nạp tiền cho khách</button><button class="btn alt" data-action="ownerPos" data-mode="DEBIT">${icon('qr', 20)} Thanh toán (trừ tiền)</button><button class="btn ghost" data-action="ownerNewMember">+ Tạo thẻ khách</button><button class="btn ghost" data-action="showStoreQr">${icon('store', 18)} Mã QR của quán</button></div>`;
    return `${quickPos}${o.resets?.length ? `<div class="notice warnbox" role="status"><b>${o.resets.length} yêu cầu đặt lại mật khẩu</b> đang chờ. <button class="link" data-nav="/admin/settings">Xem và xử lý</button></div>` : ''}<div class="headrow">${rangePicker(o.range, 'dashRange')}</div>${kpis(d.kpi)}
      <div class="section"><div class="panel"><div class="headrow"><h2>Hoạt động thẻ</h2><span class="chip">${dshort(d.range.from)} – ${dshort(d.range.to)}</span></div>${chart(d.series)}<p class="sub">Số liệu thật từ sổ giao dịch. Tiền nạp là tiền nhận trước, không cộng trùng với giá trị hàng đã bán.</p></div>
</div>
      <div class="panel section"><div class="headrow"><h2>Giao dịch mới nhất</h2><button class="link" data-nav="/admin/transactions">Xem tất cả</button></div>${txlist(d.latest, { empty: 'Chưa có giao dịch.' })}</div>`;
  }

  if (p === '/admin/members') {
    const m = o.members;
    return `<div class="panel"><div class="headrow"><div><h2>Danh sách thành viên</h2><p class="sub">${m ? num(m.total) + ' thẻ' : ''}</p></div><button class="btn" data-action="newMember">+ Tạo thẻ</button></div>
      <form data-form="memberSearch" class="filters"><div class="field"><label for="memberQuery">Tìm theo mã thẻ, tên hoặc SĐT</label><input id="memberQuery" name="q" value="${esc(o.mq)}" placeholder="LC… / Minh Anh / 0128" type="search"></div>
      <div class="field"><label for="mstatus">Trạng thái</label><select id="mstatus" name="status"><option value="">Tất cả</option><option value="active" ${o.mstatus === 'active' ? 'selected' : ''}>Hoạt động</option><option value="locked" ${o.mstatus === 'locked' ? 'selected' : ''}>Đã khóa</option></select></div><button class="btn alt" type="submit">${icon('search', 18)} Tìm</button></form>
      ${!m ? loading : m.items.length ? `<div class="tablewrap section"><table class="stack cards mem"><thead><tr><th>Thành viên</th><th>Mã thẻ</th><th>Số dư</th><th>Trạng thái</th><th class="hide-m">Tham gia</th><th></th></tr></thead><tbody>
      ${m.items.map((x) => `<tr class="clickable" data-action="memberDetail" data-id="${esc(x.card_id)}" tabindex="0"><td><b>${esc(x.display_name)}</b><br><small>${esc(x.phone_masked || x.email_masked || '')}</small></td><td class="cardcode">${esc(x.card_code)}</td><td class="number">${money(x.balance)}</td><td>${statusChip(x.status)}</td><td class="hide-m">${dt(x.joined_at)}</td><td>${x.status === 'active' ? `<button class="btn alt rowtopup" data-action="ownerTopupCard" data-code="${esc(x.card_code)}">Nạp</button>` : ''}</td></tr>`).join('')}</tbody></table></div>${pager(m.page, m.total, 25, 'memberPage')}` : '<div class="empty">Không tìm thấy thành viên phù hợp.</div>'}</div>`;
  }

  if (p === '/admin/transactions') {
    const t = o.tx;
    const bk = t?.by_kind || {};
    const KC = [['', 'Tất cả'], ['DEBIT', 'Mua hàng'], ['TOPUP', 'Nạp tiền'], ['BONUS', 'Tặng / thưởng'], ['REFUND', 'Hoàn tiền']];
    const cnt = (k) => (k ? bk[k]?.count || 0 : Object.values(bk).reduce((a, x) => a + x.count, 0));
    const RC = [['today', 'Hôm nay'], ['yesterday', 'Hôm qua'], ['week', '7 ngày'], ['month', 'Tháng này'], ['lastmonth', 'Tháng trước'], ['all', 'Tất cả']];
    const sel = bk[o.tkind];
    const rangeTxt = t ? (t.range.from === t.range.to ? dshort(t.range.from) : `${dshort(t.range.from)} – ${dshort(t.range.to)}`) : '';
    return `<div class="panel"><div class="headrow"><div><h2>${t ? num(t.total) + ' giao dịch' : 'Giao dịch'}</h2><p class="sub">${rangeTxt}${o.tcard ? ' · thẻ ' + esc(o.tcard.toUpperCase()) : ''}</p></div><a class="btn alt" href="/api/admin/reports/transactions.csv?${txQs(o)}&kind=${o.tkind}&card=${encodeURIComponent(o.tcard)}" download>Xuất CSV</a></div>
      <div class="fchips" role="group" aria-label="Loại giao dịch">${KC.map(([k, l]) => `<button type="button" class="${o.tkind === k ? 'on' : ''}" data-action="txKindChip" data-k="${k}">${l}${t ? ` <small>${cnt(k)}</small>` : ''}</button>`).join('')}</div>
      <div class="fchips dates" role="group" aria-label="Khoảng ngày">${RC.map(([k, l]) => `<button type="button" class="${o.trange === k ? 'on' : ''}" data-action="txRangeChip" data-r="${k}">${l}</button>`).join('')}</div>
      <div class="datepick"><div class="field"><label for="tfrom">Từ ngày</label><input type="date" id="tfrom" value="${esc(o.trange === 'custom' ? o.tfrom : t?.range.from || today())}" max="${today()}" data-change="txDate"></div><div class="field"><label for="tto">Đến ngày</label><input type="date" id="tto" value="${esc(o.trange === 'custom' ? o.tto : t?.range.to || today())}" max="${today()}" data-change="txDate"></div>
      <details class="adv txcard" ${o.tcard ? 'open' : ''}><summary>Tìm theo mã thẻ${o.tcard ? ': ' + esc(o.tcard.toUpperCase()) : ''}</summary><form data-form="txCard" style="display:flex;gap:6px;margin-top:6px"><input id="tcard" name="card" value="${esc(o.tcard)}" placeholder="LC… (bỏ trống = tất cả)" aria-label="Mã thẻ"><button class="btn ghost" type="submit" aria-label="Lọc theo mã thẻ">${icon('search', 18)}</button></form></details></div>
      ${t ? `<div class="txsum">${o.tkind ? `<div><small>${esc(KC.find(([k]) => k === o.tkind)[1])}</small><b>${money(sel?.amount || 0)}</b><small>${num(sel?.count || 0)} giao dịch</small></div>` : `<div><small>Mua hàng</small><b>${money(bk.DEBIT?.amount || 0)}</b><small>${num(bk.DEBIT?.count || 0)} giao dịch</small></div><div><small>Nạp tiền</small><b>${money(bk.TOPUP?.amount || 0)}</b><small>${num(bk.TOPUP?.count || 0)} giao dịch</small></div><div><small>Tặng / thưởng</small><b>${money(bk.BONUS?.amount || 0)}</b><small>${num(bk.BONUS?.count || 0)} giao dịch</small></div><div><small>Hoàn tiền</small><b>${money(bk.REFUND?.amount || 0)}</b><small>${num(bk.REFUND?.count || 0)} giao dịch</small></div>`}</div>` : ''}
      ${!t ? loading : t.items.length ? `<div class="tablewrap section"><table class="stack cards txc"><thead><tr><th>Mã GD / Thời gian</th><th>Thẻ</th><th>Loại</th><th>Số tiền</th><th class="hide-m">Trước → Sau</th><th class="hide-m">Thực hiện</th></tr></thead><tbody>
      ${t.items.map((x) => `<tr class="clickable" data-action="adminTxDetail" data-id="${esc(x.id)}" tabindex="0"><td><b>${esc(x.code)}</b><br><small>${dt(x.created_at)}</small></td><td>${esc(x.card_code)}<br><small>${esc(x.customer_name)}</small></td><td>${x.kind === 'DEBIT' ? 'Mua hàng' : kindLabel(x.kind, true)}${x.refunded ? '<br><span class="chip warn">Đã hoàn</span>' : ''}</td><td class="number ${x.kind === 'DEBIT' ? 'minus' : 'plus'}">${x.kind === 'DEBIT' ? '−' : '+'}${money(x.amount)}</td><td class="hide-m">${money(x.balance_before)} → ${money(x.balance_after)}</td><td class="hide-m">${esc(x.actor_name)}</td></tr>`).join('')}</tbody></table></div>${pager(t.page, t.total, 30, 'adminTxPage')}` : '<div class="empty">Không có giao dịch phù hợp.</div>'}</div>`;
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
</div></div>
      ${S.me.store?.menu_enabled ? '' : '<!--'}<div class="panel section"><div class="headrow"><div><h2>Món bán chạy</h2><p class="sub">Từ các đơn bấm món tại quầy và khách tự thanh toán (không tính đơn đã hoàn).</p></div><button class="link" data-nav="/admin/menu">Sửa menu</button></div>
      ${r.top_items?.length ? `<div class="tablewrap"><table class="stack"><thead><tr><th>#</th><th>Món</th><th>Số ly</th><th>Doanh thu</th></tr></thead><tbody>${r.top_items.map((x, i) => `<tr><td>${i + 1}</td><td><b>${esc(x.name)}</b></td><td class="number">${num(x.qty)}</td><td class="number">${money(x.revenue)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Chưa có đơn bấm món trong kỳ.</div>'}</div>${S.me.store?.menu_enabled ? '' : '-->'}`;
  }

  if (p === '/admin/menu') return menuAdminView();

  // Cài đặt
  const st = o.staff, se = o.settings, au = o.audit;
  if (!st || !se) return loading;
  const s = se.settings;
  const resets = o.resets || [];
  const resetPanel = `<div class="panel" id="resets"><div class="headrow"><h2>Yêu cầu đặt lại mật khẩu</h2>${resets.length ? `<span class="chip warn">${resets.length} chờ xử lý</span>` : ''}</div>
    ${resets.length ? resets.map((r) => `<div class="lineitem"><div><b>${esc(r.display_name || 'SĐT chưa có tài khoản')}</b><br><small>${esc(r.phone_masked)}${r.card_code ? ' · ' + esc(r.card_code) : ''} · ${dt(r.created_at)}</small>${r.note ? `<br><small>“${esc(r.note)}”</small>` : ''}</div>
      <div class="actions" style="justify-content:flex-end">${r.has_account ? `<button class="btn" data-action="resolveReset" data-id="${esc(r.id)}" data-do="reset">Đặt lại</button>` : ''}<button class="btn ghost" data-action="resolveReset" data-id="${esc(r.id)}" data-do="reject">Từ chối</button></div></div>`).join('') : '<div class="empty">Không có yêu cầu nào.</div>'}
    <div class="notice">Chỉ đặt lại sau khi đã xác minh đúng chủ thẻ (gặp tại quầy hoặc gọi lại đúng số). Sau khi đặt lại, mật khẩu = số điện thoại và khách bắt buộc đổi khi đăng nhập.</div>
    <button class="btn alt full section" data-action="changePw">Đổi mật khẩu của tôi</button></div>`;
  return `${resets.length ? resetPanel : ''}
    <details class="setsec" data-sec="shop" ${secOpen('shop')}><summary>${icon('store', 20)} Cửa hàng & nạp tiền</summary><div class="panel"><form data-form="settings" novalidate>
      <div class="field"><label for="sname">Tên cửa hàng</label><input id="sname" name="name" value="${esc(se.name)}" maxlength="60"></div>
      <div class="field"><label for="sphone">Hotline hỗ trợ</label><input id="sphone" name="support_phone" value="${esc(s.support_phone || '')}" maxlength="20" placeholder="Chưa thiết lập"></div>
      <div class="field"><label for="tmin">Nạp tối thiểu (đ)</label><input id="tmin" name="topup_min" inputmode="numeric" value="${s.topup_min ? num(s.topup_min) : ''}" placeholder="Không giới hạn"></div>
      <div class="field"><label>Các nút nạp nhanh (đ) — quầy và khách bấm chọn nhanh</label><div class="grid four">${[0, 1, 2, 3].map((i) => `<input name="preset${i}" inputmode="numeric" aria-label="Mức nạp nhanh ${i + 1}" value="${s.topup_presets?.[i] ? num(s.topup_presets[i]) : ''}" placeholder="${i < 3 ? '' : 'Bỏ trống'}">`).join('')}</div></div>
      <div class="grid"><div class="field"><label for="bpct">Ưu đãi tặng khi nạp (%)</label><input id="bpct" name="bonus_percent" inputmode="numeric" value="${s.bonus_percent ?? 0}" placeholder="0 = tắt"></div><div class="field"><label for="buntil">Áp dụng đến hết ngày</label><input id="buntil" name="bonus_until" type="date" value="${esc(s.bonus_until || '')}"></div></div>
      ${s.bonus_until && s.bonus_until < today() ? '<div class="notice error">Ưu đãi đã hết hạn: hiện chỉ còn tặng theo cấp độ thẻ.</div>' : !s.bonus_until && s.bonus_percent ? '<p class="sub">Chưa đặt ngày kết thúc: ưu đãi chạy đến khi bạn tắt.</p>' : ''}
      <h3 class="section">Khách tự thanh toán bằng mã QR quán</h3>
      <label class="check"><input type="checkbox" name="self_pay_enabled" ${s.self_pay_enabled ? 'checked' : ''}> <span>Cho phép khách quét mã QR của quán để tự trừ tiền từ thẻ</span></label>
      <button type="button" class="btn alt full" data-action="showStoreQr">${icon('qr', 18)} Xem / in mã QR của quán</button>
      <details class="adv section"><summary>Nâng cao</summary>
      <label class="check"><input type="checkbox" name="menu_enabled" ${s.menu_enabled ? 'checked' : ''}> <span>Bật <b>menu món</b>: quầy và khách bấm món để tính tiền, có thêm nhiệm vụ "đơn từ 2 món" và voucher món ăn kèm</span></label>
      <div class="grid"><div class="field"><label for="tmax">Nạp tối đa / lần (đ)</label><input id="tmax" name="topup_max" inputmode="numeric" value="${s.topup_max ? num(s.topup_max) : ''}" placeholder="Không giới hạn"></div><div class="field"><label for="dmax">Trừ tối đa / giao dịch (đ)</label><input id="dmax" name="debit_max" inputmode="numeric" value="${s.debit_max ? num(s.debit_max) : ''}" placeholder="Không giới hạn"></div></div>
      <div class="grid"><div class="field"><label for="bmin">Chỉ tặng khi nạp từ (đ)</label><input id="bmin" name="bonus_min_topup" inputmode="numeric" value="${s.bonus_min_topup ? num(s.bonus_min_topup) : ''}" placeholder="Mọi mức"></div><div class="field"><label for="spmax">Khách tự thanh toán tối đa / lần (đ)</label><input id="spmax" name="self_pay_max" inputmode="numeric" value="${s.self_pay_max ? num(s.self_pay_max) : ''}" placeholder="Theo hạn mức trừ"></div></div></details>
      <button class="btn full" type="submit">Lưu cài đặt</button></form>
      <button class="btn alt full section" data-action="changePw">Đổi mật khẩu của tôi</button></div></details>
    <details class="setsec" data-sec="staff" ${secOpen('staff')}><summary>${icon('users', 20)} Thu ngân & phân quyền</summary><div class="panel"><div class="headrow"><h2>Thu ngân & phân quyền</h2><button class="btn" data-action="newCashier">+ Tạo tài khoản</button></div>
      ${st.members.map((m) => `<div class="lineitem"><div><b>${esc(m.display_name)}</b>${m.is_self ? ' <small>(bạn)</small>' : ''}<br><small>${m.role === 'owner' ? 'Chủ cửa hàng' : 'Nhân viên'} · ${esc(m.phone_masked || m.email_masked || '')}</small><br><span class="badgegroup">${m.permissions.map((x) => `<span class="chip warn">${esc(PERM_LABEL[x] || x)}</span>`).join('')}</span></div>
        <div style="text-align:right">${statusChip(m.status)}${m.role === 'staff' ? `<br><button class="link" data-action="editStaff" data-id="${esc(m.id)}">Sửa quyền</button>` : ''}</div></div>`).join('')}
      ${st.invitations.length ? `<h3 class="section">Lời mời đang chờ</h3>${st.invitations.map((i) => `<div class="lineitem"><div><b>${esc(i.display_name || i.identity_value)}</b><br><small>${i.provider === 'phone' ? 'SĐT' : 'Google'} ${esc(i.identity_value)} · hết hạn ${dt(i.expires_at)}</small></div><button class="btn ghost" data-action="cancelInvite" data-id="${esc(i.id)}">Hủy</button></div>`).join('')}` : ''}
      <div class="notice">Thu ngân đăng nhập bằng <b>số điện thoại</b>; lần đầu mật khẩu chính là số điện thoại và bắt buộc đổi. Quên mật khẩu: bấm <b>Sửa quyền → Đặt lại mật khẩu</b>. Thu hồi quyền sẽ đăng xuất người đó ngay.</div></details>
    <details class="setsec" data-sec="loyalty" ${secOpen('loyalty')}><summary>${icon('chart', 20)} Cấp độ thành viên, nhiệm vụ & voucher</summary><div class="panel">${loyaltySettings(s)}</div></details>
    <details class="setsec" data-sec="audit" ${secOpen('audit')}><summary>${icon('history', 20)} Nâng cao: nhật ký hệ thống</summary><div class="panel"><div class="tablewrap"><table class="stack"><thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th class="hide-m">Đối tượng</th></tr></thead><tbody>
      ${(au?.items || []).map((a) => `<tr><td>${dt(a.created_at)}</td><td>${esc(a.actor_name || 'Hệ thống')}</td><td>${esc(AUDIT_LABEL[a.action] || a.action)}${a.metadata?.reason ? `<br><small>${esc(a.metadata.reason)}</small>` : ''}${a.metadata?.code ? `<br><small>${esc(a.metadata.code)} · ${money(a.metadata.amount)}</small>` : ''}</td><td class="hide-m"><small>${esc(a.target_type || '')}</small></td></tr>`).join('')}</tbody></table></div></div></details>`;
}

const AUDIT_LABEL = {
  'tx.topup': 'Nạp tiền', 'tx.debit': 'Trừ tiền', 'tx.refund': 'Hoàn tiền', 'card.locked': 'Khóa thẻ', 'card.unlocked': 'Mở khóa thẻ', 'card.replaced': 'Thay thẻ',
  'member.created': 'Tạo thẻ thành viên', 'staff.created': 'Tạo tài khoản thu ngân', 'owner.created': 'Tạo tài khoản quản trị', 'staff.invited': 'Mời nhân viên', 'staff.granted': 'Cấp quyền nhân viên', 'staff.revoked': 'Thu hồi quyền', 'staff.updated': 'Cập nhật quyền',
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
actions.txKindChip = (el) => { const o = O(); o.tkind = el.dataset.k; o.tpage = 1; hooks.refresh(); };
actions.txRangeChip = (el) => { const o = O(); o.trange = el.dataset.r; o.tpage = 1; hooks.refresh(); };
changes.txDate = () => {
  const o = O(), f = document.getElementById('tfrom').value, t = document.getElementById('tto').value;
  if (!f || !t) return;
  if (f > t) return toast('Ngày bắt đầu phải trước ngày kết thúc.', 'error');
  Object.assign(o, { trange: 'custom', tfrom: f, tto: t, tpage: 1 }); hooks.refresh();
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
actions.newCashier = () => openModal('Tạo tài khoản thu ngân / quản trị', `<form data-form="newCashier" novalidate>
  <div class="field"><label for="cn">Tên thu ngân</label><input id="cn" name="display_name" maxlength="60" required placeholder="Ví dụ: Lan - ca sáng" autocomplete="off"></div>
  <div class="field"><label for="cp">Số điện thoại</label><input id="cp" name="phone" type="tel" inputmode="tel" required placeholder="090 123 4567" autocomplete="off"></div>
  <div class="field"><label for="crole">Vai trò</label><select id="crole" name="role"><option value="staff">Thu ngân (chỉ dùng màn quầy)</option><option value="owner">Quản trị (toàn quyền như chủ quán)</option></select></div>
  <b>Quyền được cấp (cho thu ngân)</b>${permChecks(['pos.debit', 'pos.topup', 'pos.lookup', 'pos.member_create'])}
  <div class="notice">Thu ngân đăng nhập ngay bằng số điện thoại này. <b>Mật khẩu lần đầu = số điện thoại</b>, hệ thống bắt đổi mật khẩu riêng khi đăng nhập.</div>
  <button class="btn full" type="submit">Tạo tài khoản</button></form>`);
forms.newCashier = async (f) => {
  await busy(f.querySelector('button[type=submit]'), async () => {
    try {
      const r = await post('/api/admin/staff', { display_name: field(f, 'display_name'), phone: field(f, 'phone'), role: f.elements.namedItem('role').value, permissions: [...f.querySelectorAll('input[name=perm]:checked')].map((x) => x.value) });
      closeModal();
      const rl = r.role === 'owner' ? 'quản trị' : 'thu ngân';
      toast(r.status === 'created' ? `Đã tạo tài khoản ${rl} ${r.phone_masked}. Mật khẩu lần đầu = số điện thoại.` : `Số ${r.phone_masked} đã có tài khoản: đã cấp quyền ${rl}.`);
      await hooks.refresh();
    } catch (e) { toast(e.message, 'error'); }
  });
};
actions.resetStaffPw = async (el) => {
  await busy(el, async () => {
    try { await post(`/api/admin/staff/${el.dataset.id}/reset-password`); closeModal(); toast('Đã đặt lại mật khẩu: mật khẩu mới = số điện thoại của thu ngân.'); }
    catch (e) { toast(e.message, 'error'); }
  });
};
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
    <div class="section"><button class="btn alt full" data-action="resetStaffPw" data-id="${esc(m.id)}">Đặt lại mật khẩu (về số điện thoại)</button></div><div class="section">${m.status === 'active' ? `<button class="btn danger full" data-action="revokeStaff" data-id="${esc(m.id)}" data-to="revoked">Thu hồi quyền & đăng xuất</button>` : `<button class="btn alt full" data-action="revokeStaff" data-id="${esc(m.id)}" data-to="active">Kích hoạt lại</button>`}</div>`);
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
    try { const saved = await patch('/api/admin/settings', { name: field(f, 'name'), support_phone: field(f, 'support_phone'), topup_min: v('topup_min') || null, topup_max: v('topup_max') || null, debit_max: v('debit_max') || null, bonus_percent: v('bonus_percent') || 0, bonus_until: field(f, 'bonus_until') || null, bonus_min_topup: v('bonus_min_topup') || null, self_pay_enabled: f.elements.namedItem('self_pay_enabled').checked, menu_enabled: f.elements.namedItem('menu_enabled').checked, self_pay_max: v('self_pay_max') || null, topup_presets: [0, 1, 2, 3].map((i) => v('preset' + i)).filter(Boolean) }); loadToken++; O().settings = saved; render(); toast('Đã lưu cài đặt.'); try { S.config = await get('/api/auth/config'); } catch { /* bỏ qua */ } await hooks.loadMe(); await hooks.refresh(); }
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

// Nhớ mục cài đặt đang mở (không tự đóng lại sau khi lưu).
const secOpen = (k) => ((O().secs ||= new Set(['shop'])).has(k) ? 'open' : '');
document.addEventListener('toggle', (e) => { const d = e.target; if (d instanceof HTMLDetailsElement && d.dataset.sec) { const set = (O().secs ||= new Set(['shop'])); if (d.open) set.add(d.dataset.sec); else set.delete(d.dataset.sec); } }, true);

// ---------- Cài đặt cấp độ thành viên & nhiệm vụ ----------
function loyaltySettings(s) {
  const ts = s.tiers || [];
  const ms = s.missions || [];
  const row = (t, i) => `<div class="tieredit"><div class="field"><label for="tn${i}">Tên hạng ${i + 1}</label><input id="tn${i}" name="tn${i}" maxlength="30" value="${esc(t?.name || '')}" placeholder="${i ? 'Bỏ trống = không dùng' : 'Thành viên'}"></div>
    <div class="field"><label for="tm${i}">Tổng nạp từ (đ)</label><input id="tm${i}" name="tm${i}" inputmode="numeric" value="${t ? num(t.min_topup) : ''}" ${i === 0 ? 'readonly' : ''}></div>
    <div class="field"><label for="tx${i}">Tặng thêm %</label><input id="tx${i}" name="tx${i}" inputmode="numeric" value="${t ? t.extra_percent : ''}"></div></div>`;
  return `<form data-form="loyaltySettings" novalidate class="section"><h3>Cấp độ thành viên</h3><p class="sub">Hạng tính theo tổng tiền khách đã nạp (không tính tiền tặng). % tặng thêm cộng vào ưu đãi ${s.bonus_percent || 0}% chung.</p>
    ${[0, 1, 2, 3, 4].map((i) => row(ts[i], i)).join('')}
    <h3 class="section">Chuỗi check-in & voucher</h3><p class="sub">Mỗi ngày khách có thanh toán bằng thẻ = 1 ngày check-in. Đạt mốc ngày liên tiếp là nhận thưởng ngay (mỗi mốc một lần mỗi chuỗi; đứt chuỗi thì đếm lại). Voucher có mức đơn tối thiểu và hạn dùng.</p>
    ${ms.map((m) => `<div class="missedit"><label class="check"><input type="checkbox" name="me_${m.key}" ${m.enabled ? 'checked' : ''}> <span><b>${esc(m.title)}</b> · ${esc(m.period)}</span></label>
      <div class="grid"><div class="field"><label>Số ngày liên tiếp</label><input name="mt_${m.key}" inputmode="numeric" value="${m.target}"></div>
      <div class="field"><label>Loại thưởng</label><select name="mk_${m.key}"><option value="voucher" ${m.reward_type === 'voucher' || !m.reward_type ? 'selected' : ''}>Voucher giảm tiền đơn</option>${s.menu_enabled ? `<option value="side" ${m.reward_type === 'side' ? 'selected' : ''}>Voucher giảm % món ăn kèm</option>` : ''}<option value="cash" ${m.reward_type === 'cash' ? 'selected' : ''}>Tiền vào thẻ</option></select></div>
      ${s.menu_enabled ? `<div class="field"><label>Món ăn kèm: giảm (%)</label><input name="mp_${m.key}" inputmode="numeric" value="${m.percent ?? 50}"></div>` : ''}
      <div class="field"><label>Giá trị / tối đa (đ)</label><input name="mr_${m.key}" inputmode="numeric" value="${num(m.reward)}"></div>
      <div class="field"><label>Voucher: đơn từ (đ)</label><input name="mo_${m.key}" inputmode="numeric" value="${num(m.min_order || 0)}"></div>
      <div class="field"><label>Voucher: hạn dùng (ngày)</label><input name="md_${m.key}" inputmode="numeric" value="${m.valid_days || 7}"></div></div></div>`).join('')}
    <button class="btn full" type="submit">Lưu cấp độ & nhiệm vụ</button></form>`;
}
forms.loyaltySettings = async (f) => {
  const v = (n) => (f.elements.namedItem(n)?.value || '').replace(/[.\s,đ%]/g, '');
  const tiers = [0, 1, 2, 3, 4].map((i) => ({ name: (f.elements.namedItem('tn' + i)?.value || '').trim(), min_topup: Number(v('tm' + i) || 0), extra_percent: Number(v('tx' + i) || 0) })).filter((t, i) => t.name || i === 0);
  const missions = (O().settings?.settings?.missions || []).map((m) => ({ key: m.key, enabled: !!f.elements.namedItem('me_' + m.key)?.checked, reward: Number(v('mr_' + m.key)), reward_type: f.elements.namedItem('mk_' + m.key)?.value || 'voucher', percent: Number(v('mp_' + m.key) || 50), min_order: Number(v('mo_' + m.key) || 0), valid_days: Number(v('md_' + m.key) || 7), ...(f.elements.namedItem('mt_' + m.key) ? { target: Number(v('mt_' + m.key)) } : {}), ...(f.elements.namedItem('mi_' + m.key) ? { min_items: Number(v('mi_' + m.key)) } : {}) }));
  await busy(f.querySelector('button[type=submit]'), async () => {
    try { const saved = await patch('/api/admin/settings', { tiers, missions }); loadToken++; O().settings = saved; render(); toast('Đã lưu cấp độ & nhiệm vụ.'); await hooks.loadMe(); }
    catch (e) { toast(e.message, 'error'); }
  });
};
