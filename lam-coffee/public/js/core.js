// Trạng thái + điều hướng + modal dùng chung. Không có handler inline (CSP script-src 'self').
import { $, esc, icon } from './ui.js';

export const S = {
  me: null,          // /api/me
  config: null,      // /api/auth/config
  path: location.pathname,
  data: {},          // cache theo màn hình
  loading: false,
  online: navigator.onLine,
};

export const actions = {};  // data-action
export const forms = {};    // data-form (submit)
export const inputs = {};   // data-input (input)
export const changes = {};  // data-change (change)
export const cleanups = new Set(); // dọn khi rời màn hình (camera, timer)
/** Ô nhập (trong form) người dùng đang gõ dở: giữ lại khi trang tự vẽ lại do tải dữ liệu nền. */
export const dirty = new Map();
export function restoreDirty(root = document) {
  for (const [id, v] of dirty) {
    const el = root.querySelector('#' + CSS.escape(id));
    if (el && el.closest('form[data-form]') && el.value !== v) el.value = v;
  }
}

/** Hàm do main.js gắn vào để tránh import vòng. */
export const hooks = { refresh: async () => {}, loadMe: async () => {}, switchRole: async () => {} };

let renderFn = () => {};
export const setRender = (f) => { renderFn = f; };
export const render = () => renderFn();

export function runCleanups() {
  for (const f of cleanups) { try { f(); } catch { /* ignore */ } }
  cleanups.clear();
}

/** Đổi địa chỉ trình duyệt; trong khung nhúng (sandbox) có thể bị chặn — khi đó chỉ đổi trạng thái nội bộ. */
export function setUrl(path, replace = true) {
  try { if (replace) history.replaceState({}, '', path); else history.pushState({}, '', path); } catch { /* bị chặn: bỏ qua */ }
}

export function go(path, { replace = false } = {}) {
  if (path === S.path && !replace) { hooks.refresh(); return; }
  runCleanups();
  closeModal();
  dirty.clear();
  setUrl(path, replace);
  S.path = path;
  window.scrollTo(0, 0);
  render();
  hooks.refresh();
}

// ---------- Modal có focus trap + Escape ----------
let lastFocus = null;
let modalOnClose = null;
export function openModal(title, body, { onClose, wide } = {}) {
  const root = $('#modal-root');
  if (!root.innerHTML) lastFocus = document.activeElement;
  modalOnClose = onClose || null;
  root.innerHTML = `<div class="modalback" data-action="modalBackdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" ${wide ? 'style="width:min(640px,100%)"' : ''}>
    <div class="headrow"><h2 id="modal-title">${esc(title)}</h2><button class="btn ghost" data-action="closeModal" aria-label="Đóng">${icon('x', 18)}</button></div>
    <div id="modal-body">${body}</div></section></div>`;
  document.body.style.overflow = 'hidden';
  const first = root.querySelector('input:not([type=hidden]):not([disabled]),select,textarea,button.btn:not(.ghost)') || root.querySelector('button');
  first?.focus();
}
export function updateModal(body) {
  const b = $('#modal-body');
  if (b) b.innerHTML = body;
}
export function closeModal() {
  const root = $('#modal-root');
  if (!root || !root.innerHTML) return;
  root.innerHTML = '';
  document.body.style.overflow = '';
  const cb = modalOnClose; modalOnClose = null;
  cb?.();
  lastFocus?.focus?.();
}
export const modalOpen = () => !!$('#modal-root')?.innerHTML;

actions.closeModal = () => closeModal();
actions.modalBackdrop = (el, ev) => { if (ev.target === el) closeModal(); };

document.addEventListener('keydown', (e) => {
  if (!modalOpen()) return;
  if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
  if (e.key === 'Tab') {
    const f = [...$('#modal-root').querySelectorAll('button,input,select,textarea,a[href]')].filter((x) => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

// ---------- Uỷ quyền sự kiện ----------
document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-nav]');
  if (nav) { e.preventDefault(); go(nav.dataset.nav); return; }
  const a = e.target.closest('[data-action]');
  if (a && actions[a.dataset.action]) {
    if (a.tagName === 'A') e.preventDefault();
    actions[a.dataset.action](a, e);
  }
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('form[data-form]');
  // Đã gửi: giá trị trong form giờ là của máy chủ, không giữ bản gõ dở nữa.
  if (f) for (const el of f.elements) if (el.id) dirty.delete(el.id);
  if (f && forms[f.dataset.form]) { e.preventDefault(); forms[f.dataset.form](f, e); }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id && t.closest?.('form[data-form]') && t.type !== 'password' && t.type !== 'hidden') dirty.set(t.id, t.value);
  const i = e.target.closest('[data-input]');
  if (i && inputs[i.dataset.input]) inputs[i.dataset.input](i, e);
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id && t.closest?.('form[data-form]') && t.tagName === 'SELECT') dirty.set(t.id, t.value);
  const i = e.target.closest('[data-change]');
  if (i && changes[i.dataset.change]) changes[i.dataset.change](i, e);
});

/** Khóa nút trong lúc gửi để tránh double tap. */
export async function busy(btn, fn) {
  if (!btn || btn.dataset.busy) return;
  btn.dataset.busy = '1';
  const prev = btn.disabled;
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  try { return await fn(); } finally { delete btn.dataset.busy; btn.disabled = prev; btn.removeAttribute('aria-busy'); }
}

export const field = (f, name) => f.elements.namedItem(name)?.value?.trim() ?? '';
