// Bộ chọn món dùng chung: quầy ('pos') và khách tự thanh toán ('pay'). Giá luôn được máy chủ tính lại khi thanh toán.
import { S, actions } from './core.js';
import { get } from './api.js';
import { esc, num, money } from './ui.js';

const carts = () => (S.data.carts ||= {});
export const cart = (ctx) => (carts()[ctx] ||= { lines: {}, cat: null });
/** Gọi lại khi đơn món đổi (màn hình tự cập nhật số tiền). */
export const onCart = {};

export async function loadMenu(force = false) {
  if (!S.data.menu || force) S.data.menu = (await get('/api/menu')).items;
  return S.data.menu;
}
export const menuItems = () => S.data.menu || [];
export const categories = () => [...new Set(menuItems().map((x) => x.category))];

export function cartLines(ctx) {
  const c = cart(ctx), byId = new Map(menuItems().map((x) => [x.id, x]));
  return Object.entries(c.lines).filter(([id, q]) => q > 0 && byId.has(id)).map(([id, qty]) => ({ item: byId.get(id), qty }));
}
export const cartCount = (ctx) => cartLines(ctx).reduce((s, l) => s + l.qty, 0);
export const cartTotal = (ctx) => cartLines(ctx).reduce((s, l) => s + l.item.price * l.qty, 0);
export const cartOrder = (ctx) => { const l = cartLines(ctx); return l.length ? l.map((x) => ({ id: x.item.id, qty: x.qty })) : undefined; };
export const clearCart = (ctx) => { cart(ctx).lines = {}; };
export const cartText = (ctx) => cartLines(ctx).map((l) => `${l.qty}× ${l.item.name}`).join(', ');

/** HTML bộ chọn món (nhóm món dạng tab + lưới món + đơn đang chọn). */
export function menuPicker(ctx, { title = 'Chọn món', sub = '' } = {}) {
  const items = menuItems();
  if (!items.length) return '';
  const c = cart(ctx), cats = categories();
  if (!cats.includes(c.cat)) c.cat = cats[0];
  const lines = cartLines(ctx), total = cartTotal(ctx);
  return `<div class="panel menupick" id="menupick-${ctx}"><div class="headrow"><div><h2>${esc(title)}</h2>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}</div>${lines.length ? `<button class="link" data-action="cartClear" data-ctx="${ctx}">Xóa đơn</button>` : ''}</div>
    <div class="cattabs" role="tablist">${cats.map((k) => `<button role="tab" type="button" aria-selected="${k === c.cat}" class="${k === c.cat ? 'on' : ''}" data-action="cartCat" data-ctx="${ctx}" data-cat="${esc(k)}">${esc(k)}</button>`).join('')}</div>
    <div class="menugrid">${items.filter((x) => x.category === c.cat).map((x) => { const q = c.lines[x.id] || 0; return `<button type="button" class="mitem${q ? ' on' : ''}" data-action="cartAdd" data-ctx="${ctx}" data-id="${esc(x.id)}" aria-label="Thêm ${esc(x.name)}, ${num(x.price)} đồng${q ? ', đang chọn ' + q : ''}">${q ? `<span class="mq">${q}</span>` : ''}<span class="mn">${esc(x.name)}</span><span class="mp">${num(x.price)}</span></button>`; }).join('')}</div>
    ${lines.length ? `<div class="cart" aria-live="polite">${lines.map((l) => `<div class="cline"><span class="cn">${esc(l.item.name)}<br><small>${num(l.item.price)} đ</small></span><span class="cq"><button type="button" aria-label="Bớt ${esc(l.item.name)}" data-action="cartDec" data-ctx="${ctx}" data-id="${esc(l.item.id)}">−</button><b>${l.qty}</b><button type="button" aria-label="Thêm ${esc(l.item.name)}" data-action="cartAdd" data-ctx="${ctx}" data-id="${esc(l.item.id)}">+</button></span><span class="ct number">${num(l.item.price * l.qty)}</span></div>`).join('')}
      <div class="ctotal"><span>Tổng ${cartCount(ctx)} món</span><b class="number" data-testid="cart-total-${ctx}">${money(total)}</b></div></div>` : '<p class="sub menuhint">Bấm món để thêm vào đơn. Bấm nhiều lần để tăng số lượng.</p>'}</div>`;
}

function changed(ctx) {
  const el = document.getElementById('menupick-' + ctx);
  if (el) el.outerHTML = menuPicker(ctx, el.dataset.opts ? JSON.parse(el.dataset.opts) : PICKER_OPTS[ctx] || {});
  onCart[ctx]?.();
}
/** Tiêu đề bộ chọn theo từng màn hình (để vẽ lại đúng khi cập nhật từng phần). */
export const PICKER_OPTS = {};

actions.cartAdd = (el) => { const c = cart(el.dataset.ctx); c.lines[el.dataset.id] = Math.min(99, (c.lines[el.dataset.id] || 0) + 1); changed(el.dataset.ctx); };
actions.cartDec = (el) => { const c = cart(el.dataset.ctx); const q = (c.lines[el.dataset.id] || 0) - 1; if (q > 0) c.lines[el.dataset.id] = q; else delete c.lines[el.dataset.id]; changed(el.dataset.ctx); };
actions.cartCat = (el) => { cart(el.dataset.ctx).cat = el.dataset.cat; changed(el.dataset.ctx); };
actions.cartClear = (el) => { clearCart(el.dataset.ctx); changed(el.dataset.ctx); };
