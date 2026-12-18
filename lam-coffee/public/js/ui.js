import { BRAND } from './brand.js';

export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (n) => new Intl.NumberFormat('vi-VN').format(Number(n) || 0) + ' đ';
export const num = (n) => new Intl.NumberFormat('vi-VN').format(Number(n) || 0);
const TZ = 'Asia/Ho_Chi_Minh';
export const dt = (d) => d ? new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(d)) : '';
export const dshort = (d) => new Intl.DateTimeFormat('vi-VN', { timeZone: TZ, day: '2-digit', month: '2-digit' }).format(new Date(d + 'T12:00:00+07:00'));
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());

const icons = {
  home: '<path d="M3 10 12 3l9 7v10h-6v-6H9v6H3z"/>',
  qr: '<rect x="3" y="3" width="6" height="6"/><rect x="15" y="3" width="6" height="6"/><rect x="3" y="15" width="6" height="6"/><path d="M15 15h3v3h3v3h-6z"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 8h18M16 14h2"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  chart: '<path d="M3 3v18h18M7 17v-5m5 5V8m5 9V5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3"/>',
  logout: '<path d="M10 4H4v16h6m4-12 4 4-4 4m-6-4h13"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8m-4-4v8"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2m2-15a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 5"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  coins: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
  cup: '<path d="M5 9h12v4a6 6 0 0 1-6 6h0a6 6 0 0 1-6-6z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M4 21h15M9 3c-1 1.2 1 2 0 3.2M13 3c-1 1.2 1 2 0 3.2"/>',
  store: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6zM9 20v-5h6v5"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  camera: '<path d="M4 7h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="4"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  refund: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
};
export function icon(k, size) {
  const s = size ? ` width="${size}" height="${size}"` : '';
  return `<svg${s} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false">${icons[k] || icons.home}</svg>`;
}

export const brand = () => `<div class="brand">${esc(BRAND.word)}<span>${esc(BRAND.sub)}</span></div>`;

const KIND = { TOPUP: 'Nạp tiền', DEBIT: 'Thanh toán tại LAM', REFUND: 'Hoàn tiền', BONUS: 'Tặng khi nạp' };
const KIND_SHORT = { TOPUP: 'Nạp tiền', DEBIT: 'Trừ tiền', REFUND: 'Hoàn tiền', BONUS: 'Tặng khi nạp' };
export const KINDS = ['TOPUP', 'BONUS', 'DEBIT', 'REFUND'];
/** % tặng khi nạp đang áp dụng (từ cấu hình cửa hàng). */
export const bonusPct = (cfg) => Number(cfg?.bonus_percent) || 0;
export const bonusOf = (cfg, amount) => { const p = bonusPct(cfg); if (!p || (cfg.bonus_min_topup && amount < cfg.bonus_min_topup)) return 0; return Math.floor((amount * p) / 100); };
/** Cấp độ theo tổng đã nạp (giống máy chủ). */
export function tierOf(store, total) {
  const ts = [...(store?.tiers || [{ name: 'Thành viên', min_topup: 0, extra_percent: 0 }])].sort((a, b) => a.min_topup - b.min_topup);
  let i = 0; ts.forEach((t, k) => { if (total >= t.min_topup) i = k; });
  return { ...ts[i], level: i, next: ts[i + 1] || null };
}
/** Ước tính tiền tặng khi nạp = % ưu đãi + % hạng (hạng tính cả lần nạp này). Máy chủ tính lại khi xác nhận. */
export function estimateBonus(store, amount, totalBefore = 0) {
  const base = bonusPct(store) && !(store.bonus_min_topup && amount < store.bonus_min_topup) ? bonusPct(store) : 0;
  const pct = base + (tierOf(store, totalBefore + amount).extra_percent || 0);
  return { amount: pct ? Math.floor((amount * pct) / 100) : 0, pct };
}
/** Nhãn voucher: giảm tiền đơn hoặc giảm % món ăn kèm. */
export const voucherLabel = (v) => (v.kind === 'side' ? `−${v.percent}% món ăn kèm` : `−${money(v.value)}`);
export const voucherCond = (v) => (v.kind === 'side' ? `tối đa ${money(v.value)}` : v.min_order ? `đơn từ ${money(v.min_order)}` : 'mọi đơn');
/** Ước tính giảm của voucher theo đơn (máy chủ tính lại khi xác nhận). lines: [{item:{price,category},qty}] */
export function voucherDiscount(v, gross, lines, sideCats) {
  if (!v) return { disc: 0 };
  if (v.min_order && gross < v.min_order) return { disc: 0, err: `Voucher chỉ dùng cho đơn từ ${money(v.min_order)}. Gợi ý gọi thêm món.` };
  if (v.kind === 'side') {
    if (!lines?.length) return { disc: 0, err: 'Voucher món ăn kèm: hãy chọn món trên menu để tính phần giảm.' };
    const side = lines.filter((l) => (sideCats || []).includes(l.item.category)).reduce((s, l) => s + l.item.price * l.qty, 0);
    if (!side) return { disc: 0, err: 'Đơn chưa có món ăn kèm (bánh, ăn vặt, topping). Gọi thêm một món ăn kèm để được giảm.' };
    return { disc: Math.min(v.value, Math.floor((side * v.percent) / 100)) };
  }
  if (gross <= v.value) return { disc: 0, err: 'Đơn phải lớn hơn giá trị voucher.' };
  return { disc: v.value };
}
export const promoUntil = (store) => (store?.bonus_until ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(store.bonus_until + 'T12:00:00+07:00')) : '');
/** Điểm tích lũy: 10.000 đ đã nạp = 1 điểm (dùng để lên hạng). */
export const POINT_VND = 10000;
export const pointsOf = (vnd) => Math.floor((Number(vnd) || 0) / POINT_VND);
export const fmtPts = (n) => new Intl.NumberFormat('vi-VN').format(n) + ' điểm';
export const topupPresets = (store) => (store?.topup_presets?.length ? store.topup_presets : [1000000, 2000000, 5000000]);
export const TIER_CLASS = ['', 'tier-silver', 'tier-gold', 'tier-diamond', 'tier-diamond', 'tier-diamond'];
export const kindLabel = (k, short) => (short ? KIND_SHORT : KIND)[k] || k;
export const sign = (k) => (k === 'DEBIT' ? '−' : '+');
export const methodLabel = (m) => ({ cash: 'Tiền mặt', bank_transfer_verified: 'Chuyển khoản (đã xác minh)' }[m] || '—');
export const statusChip = (s) => s === 'active' ? '<span class="chip">Hoạt động</span>' : s === 'locked' ? '<span class="chip bad">Đã khóa</span>' : s === 'revoked' ? '<span class="chip bad">Đã thu hồi</span>' : `<span class="chip warn">${esc(s)}</span>`;
export const initials = (name) => esc(String(name || '?').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase());

export function card({ name, code, balance, status, tier }, opts = {}) {
  return `<div class="card${status === 'locked' ? ' locked' : ''} ${tier ? TIER_CLASS[tier.level] || '' : ''}">
    <div class="cardtop">${brand()}<span class="tiertag">${tier ? (tier.level ? 'HẠNG ' + esc(tier.name.toUpperCase()) : 'THÀNH VIÊN') + ' · ' + esc(fmtPts(pointsOf(tier.total_topup))) : 'MEMBER CARD'}</span></div>
    <div class="eyebrow" style="margin-top:26px">Số dư khả dụng</div>
    <div class="balrow"><div class="money" data-testid="card-balance">${balance == null ? '—' : money(balance)}</div>
    ${opts.topupBtn && status === 'active' ? `<button class="pill" data-nav="/app/topup">Nạp tiền ${icon('plus')}</button>` : ''}</div>
    <div class="cardbottom"><div><small>CHỦ THẺ</small><br><b>${esc(name)}</b></div>
    <div style="text-align:right"><small>MÃ THẺ</small><br><b class="cardcode">${esc(code || '—')}</b></div></div>
  </div>`;
}

export function txlist(txs, opts = {}) {
  if (!txs?.length) return `<div class="empty">${esc(opts.empty || 'Chưa có giao dịch phù hợp.')}</div>`;
  return txs.map((t) => `<button class="rowbtn" data-action="txDetail" data-id="${esc(t.id)}"><div class="lineitem"><div class="tx"><span class="txicon" aria-hidden="true">${t.kind === 'TOPUP' ? '+' : t.kind === 'REFUND' ? '↶' : t.kind === 'BONUS' ? '%' : '−'}</span><div><b>${kindLabel(t.kind)}</b><br><small>${dt(t.created_at)} · ${esc(t.code)}</small></div></div><div style="text-align:right"><div class="${t.kind === 'DEBIT' ? 'minus' : 'plus'} number">${sign(t.kind)}${money(t.amount)}</div><small>Còn ${money(t.balance_after)}</small></div></div></button>`).join('');
}

export function metric(label, value, sub, ic, tone) {
  return `<div class="panel metric"><div class="mi ${tone}">${icon(ic)}</div><small>${esc(label)}</small><div class="money">${value}</div><p class="sub">${esc(sub)}</p></div>`;
}

let toastTimer;
export function toast(t, kind) {
  const e = $('#toast');
  e.textContent = t;
  e.style.display = 'block';
  e.style.background = kind === 'error' ? '#8f3a33' : '#59351f';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { e.style.display = 'none'; }, 3600);
}

export function pager(page, total, size, action) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages <= 1) return '';
  return `<div class="pager"><button class="btn ghost" data-action="${action}" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>‹ Trước</button><small>Trang ${page}/${pages} · ${num(total)} mục</small><button class="btn ghost" data-action="${action}" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>Sau ›</button></div>`;
}
