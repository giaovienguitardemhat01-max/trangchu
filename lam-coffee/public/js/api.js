// Lớp gọi API: cookie phiên HttpOnly + token CSRF trong header; mọi lỗi trả {code, message}.
let csrf = '';
export const setCsrf = (t) => { csrf = t || ''; };

export class ApiError extends Error {
  constructor(code, message, status = 0, details) { super(message); this.code = code; this.status = status; this.details = details; }
}

export async function api(method, url, body, headers = {}, timeoutMs = 15000) {
  if (!navigator.onLine && method !== 'GET') throw new ApiError('OFFLINE', 'Mất kết nối mạng. Không thể thực hiện khi offline.');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const h = { Accept: 'application/json', ...headers };
  if (method !== 'GET') { h['Content-Type'] = 'application/json'; if (csrf) h['X-CSRF-Token'] = csrf; }
  let res;
  try {
    res = await fetch(url, { method, headers: h, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}), credentials: 'same-origin', signal: ctl.signal });
  } catch {
    // Không biết server đã xử lý hay chưa: phía gọi phải kiểm tra lại theo idempotency key.
    throw new ApiError('NETWORK_UNKNOWN', 'Mất kết nối hoặc hết thời gian chờ. Chưa xác định được kết quả.');
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try { data = await res.json(); } catch { /* không phải JSON */ }
  if (!res.ok) {
    const err = data?.error || {};
    throw new ApiError(err.code || 'INTERNAL', err.message || 'Có lỗi xảy ra. Vui lòng thử lại.', res.status, err.details);
  }
  return data;
}

export const get = (u) => api('GET', u);
export const post = (u, b, h) => api('POST', u, b, h);
export const patch = (u, b) => api('PATCH', u, b);
export const del = (u) => api('DELETE', u, {});

export function newKey() {
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  return 'k_' + Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
}
