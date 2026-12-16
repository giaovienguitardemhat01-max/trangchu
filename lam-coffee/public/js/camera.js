// Quét QR bằng camera sau. Ưu tiên BarcodeDetector; fallback jsQR (iOS Safari / Firefox).
// Chỉ mở camera sau thao tác của người dùng; luôn dừng stream khi rời màn hình.

let stream = null;
let run = 0;

function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = '/vendor/jsQR.js';
    s.onload = () => res(window.jsQR);
    s.onerror = () => rej(new Error('Không tải được bộ quét QR.'));
    document.head.appendChild(s);
  });
}

export function stopCamera() {
  run++;
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
}

export const cameraActive = () => !!stream;

/**
 * @param {HTMLElement} box vùng hiển thị video
 * @param {(text:string)=>void} onCode gọi một lần khi đọc được mã
 */
export async function startCamera(box, onCode) {
  if (!window.isSecureContext) throw new Error('Camera chỉ hoạt động trên HTTPS. Hãy nhập mã thẻ.');
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Trình duyệt không hỗ trợ camera. Hãy nhập mã thẻ.');
  stopCamera();
  const my = ++run;
  let s;
  try {
    s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    if (e?.name === 'NotAllowedError') throw new Error('Bạn đã từ chối quyền camera. Cấp quyền trong cài đặt trình duyệt hoặc nhập mã thẻ.', { cause: e });
    if (e?.name === 'NotFoundError') throw new Error('Không tìm thấy camera. Hãy nhập mã thẻ.', { cause: e });
    throw new Error('Không mở được camera. Hãy nhập mã thẻ.', { cause: e });
  }
  if (my !== run) { s.getTracks().forEach((t) => t.stop()); return; }
  stream = s;
  box.innerHTML = '<video autoplay playsinline muted aria-label="Camera quét mã QR"></video><canvas></canvas><div class="scanline"><div></div></div><button class="btn ghost camstop" type="button" data-action="stopCam" style="background:#fffaf4">Tắt camera</button>';
  const video = box.querySelector('video');
  const canvas = box.querySelector('canvas');
  video.srcObject = stream;
  await video.play().catch(() => undefined);

  let detector = null;
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats?.();
      if (!formats || formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    } catch { detector = null; }
  }
  const jsqr = detector ? null : await loadJsQR();
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const tick = async () => {
    if (my !== run || !stream) return;
    try {
      if (video.readyState >= 2) {
        let text = null;
        if (detector) {
          const codes = await detector.detect(video);
          text = codes[0]?.rawValue || null;
        } else {
          const w = Math.min(640, video.videoWidth), h = Math.round(video.videoHeight * (w / video.videoWidth));
          canvas.width = w; canvas.height = h;
          ctx.drawImage(video, 0, 0, w, h);
          const img = ctx.getImageData(0, 0, w, h);
          text = jsqr(img.data, w, h, { inversionAttempts: 'dontInvert' })?.data || null;
        }
        if (text) {
          stopCamera();
          if (navigator.vibrate) navigator.vibrate(60);
          onCode(text);
          return;
        }
      }
    } catch { /* khung hình lỗi: bỏ qua */ }
    setTimeout(tick, 180);
  };
  tick();
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stopCamera(); });
window.addEventListener('pagehide', stopCamera);
