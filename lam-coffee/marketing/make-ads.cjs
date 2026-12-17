// Tạo bộ ảnh quảng cáo LAM COFFEE từ ảnh chụp giao diện thật (marketing/src/*.png).
// Chạy: node marketing/make-ads.cjs  → xuất PNG vào marketing/
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { chromium } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(__dirname, 'src');
const OUT = __dirname;
const SITE = 'https://lamcoffee.vercel.app';
// Nhúng ảnh và font dạng data: URI (trang dựng bằng setContent không được đọc file:// trực tiếp).
const img = (n) => 'data:image/png;base64,' + fs.readFileSync(path.join(SRC, n + '.png')).toString('base64');
const fontsCss = fs.readFileSync(path.join(ROOT, 'public/css/fonts.css'), 'utf8')
  .replace(/url\(\/fonts\/([^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, 'public/fonts', f)).toString('base64')})`);

const base = `
${fontsCss}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Be Vietnam Pro',sans-serif;color:#302018;-webkit-font-smoothing:antialiased}
.art{position:relative;overflow:hidden;background:#f7efe4}
.brand{font-family:Lora,serif;font-weight:600;letter-spacing:.32em;line-height:1}
.brand small{display:block;font-size:.34em;letter-spacing:.62em;margin-top:.45em}
.serif{font-family:Lora,serif;font-weight:500;letter-spacing:-.01em}
.phone{position:relative;background:#1d130d;border-radius:64px;padding:14px;box-shadow:0 40px 80px #2a160b55,0 0 0 2px #00000030 inset}
.phone img{display:block;width:100%;border-radius:52px}
.phone:after{content:'';position:absolute;top:26px;left:50%;transform:translateX(-50%);width:120px;height:32px;border-radius:20px;background:#1d130d}
.chip{display:inline-block;background:#f1d9b8;color:#4a2a16;border-radius:999px;font-weight:800}
.rings{position:absolute;border:2px solid #e9bc8330;border-radius:50%}
.qr{background:#fff;border-radius:24px;padding:18px}
.qr svg{display:block;width:100%;height:auto}
.dark{background:linear-gradient(150deg,#3f2416,#7a4523 60%,#9b6237)}
.dark,.dark .brand{color:#fff8ef}
.gold{color:#f1d9b8}
`;

async function qr(url) { return QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'Q', margin: 1, color: { dark: '#302018', light: '#ffffff' } }); }

(async () => {
  const qrPay = await qr(SITE + '/pay');
  const qrHome = await qr(SITE + '/');
  const ads = [
    // 1. Ưu đãi 20% — bài đăng Facebook/Instagram 4:5
    { name: '01-uu-dai-tang-20-phan-tram', w: 1080, h: 1350, html: `
<div class="art dark" style="width:1080px;height:1350px">
  <div class="rings" style="width:900px;height:900px;right:-380px;top:-260px"></div><div class="rings" style="width:1300px;height:1300px;right:-580px;top:-460px"></div>
  <div style="position:absolute;left:80px;top:80px"><div class="brand" style="font-size:54px">LAM<small>COFFEE</small></div></div>
  <div style="position:absolute;left:80px;top:250px;width:560px">
    <span class="chip" style="font-size:24px;padding:12px 24px;letter-spacing:.12em">ƯU ĐÃI THẺ THÀNH VIÊN</span>
    <div class="serif" style="font-size:96px;line-height:1.02;margin-top:34px">Nạp 100k<br>nhận <span class="gold">120k</span></div>
    <div style="font-size:34px;margin-top:30px;line-height:1.4;color:#f0e3d2">Tặng thêm <b style="color:#fff">20%</b> giá trị mỗi lần nạp thẻ LAM.</div>
    <div style="margin-top:44px;display:grid;gap:18px;font-size:27px;color:#f0e3d2">
      <div>✓&nbsp; Nạp 200k → thẻ nhận <b style="color:#fff">240k</b></div>
      <div>✓&nbsp; Nạp 500k → thẻ nhận <b style="color:#fff">600k</b></div>
      <div>✓&nbsp; Dùng ngay, không cần cài app</div>
    </div>
  </div>
  <div class="phone" style="position:absolute;width:420px;right:70px;top:230px;transform:rotate(4deg)"><img src="${img('customer-topup')}"></div>
  <div style="position:absolute;left:80px;right:80px;bottom:70px;display:flex;align-items:center;gap:30px;background:#fffaf4;color:#302018;border-radius:32px;padding:26px 30px">
    <div class="qr" style="width:170px;padding:10px;border-radius:16px;border:2px solid #e5d5c4">${qrHome}</div>
    <div><div style="font-size:34px;font-weight:800">Quét để đăng ký thẻ</div><div style="font-size:24px;color:#756356;margin-top:6px">${SITE.replace('https://', '')}</div><div style="font-size:19px;color:#756356;margin-top:10px">Ưu đãi áp dụng theo chương trình quán công bố tại thời điểm nạp.</div></div>
  </div>
</div>` },

    // 2. Quét QR tự thanh toán — 4:5
    { name: '02-quet-qr-tu-thanh-toan', w: 1080, h: 1350, html: `
<div class="art" style="width:1080px;height:1350px;background:#f7efe4">
  <div style="position:absolute;left:0;right:0;top:0;height:560px;background:linear-gradient(150deg,#3f2416,#7a4523)"></div>
  <div style="position:absolute;left:80px;top:78px;color:#fff8ef"><div class="brand" style="font-size:48px">LAM<small>COFFEE</small></div></div>
  <div style="position:absolute;left:80px;top:210px;right:80px;color:#fff8ef">
    <div class="serif" style="font-size:84px;line-height:1.05">Quét mã. Nhập tiền.<br><span class="gold">Xong.</span></div>
    <div style="font-size:32px;margin-top:22px;color:#f0e3d2">Tự thanh toán bằng thẻ LAM ngay tại bàn — chỉ vài giây.</div>
  </div>
  <div class="phone" style="position:absolute;width:380px;left:110px;top:560px;transform:rotate(-4deg)"><img src="${img('customer-pay')}"></div>
  <div class="phone" style="position:absolute;width:380px;right:110px;top:520px;transform:rotate(4deg)"><img src="${img('customer-paid')}"></div>
  <div style="position:absolute;left:80px;right:80px;bottom:60px;display:grid;grid-template-columns:repeat(3,1fr);gap:18px;font-size:24px;text-align:center">
    ${[['1', 'Quét mã QR của quán'], ['2', 'Nhập số tiền hóa đơn'], ['3', 'Đưa màn hình cho nhân viên']].map(([n, t]) => `<div style="background:#fffaf4;border:2px solid #e5d5c4;border-radius:24px;padding:20px 14px"><div style="width:52px;height:52px;border-radius:50%;background:#754323;color:#fff;display:grid;place-items:center;font-weight:800;font-size:26px;margin:0 auto 10px">${n}</div><b>${t}</b></div>`).join('')}
  </div>
</div>` },

    // 3. Giải pháp — banner 16:9 (slide giới thiệu / ảnh bìa)
    { name: '03-giai-phap-3-vai-tro', w: 1920, h: 1080, html: `
<div class="art" style="width:1920px;height:1080px;background:#f7efe4">
  <div style="position:absolute;left:0;top:0;bottom:0;width:640px" class="dark"></div>
  <div style="position:absolute;left:90px;top:90px;width:480px;color:#fff8ef">
    <div class="brand" style="font-size:56px">LAM<small>COFFEE</small></div>
    <div class="serif" style="font-size:64px;line-height:1.08;margin-top:70px">Thẻ thành viên trả trước cho quán cà phê</div>
    <div style="font-size:27px;line-height:1.5;margin-top:30px;color:#f0e3d2">Một web app cho khách, quầy và chủ quán. Không cần cài ứng dụng, không cần máy POS riêng.</div>
    <div style="margin-top:50px;display:grid;gap:16px;font-size:24px;color:#f0e3d2">
      <div>✓&nbsp; Nạp trước, tặng 20% mỗi lần nạp</div><div>✓&nbsp; Quét QR thanh toán trong vài giây</div><div>✓&nbsp; Dữ liệu đồng bộ trên mọi máy</div><div>✓&nbsp; Đối soát tự động, minh bạch</div>
    </div>
  </div>
  ${[['customer-home', 'Khách hàng', 'Xem số dư, mở QR, tự thanh toán, lịch sử'], ['pos-receipt', 'Quầy thu ngân', 'Gõ SĐT là nạp được, quét QR để trừ tiền'], ['owner-dash', 'Chủ quán', 'Tổng quan, báo cáo, phân quyền, ưu đãi']].map(([n, t, d], i) => `
  <div style="position:absolute;top:110px;left:${720 + i * 400}px;width:350px;text-align:center">
    <div class="phone" style="width:350px"><img src="${img(n)}"></div>
    <div style="margin-top:34px;font-size:32px;font-weight:800">${t}</div><div style="font-size:21px;color:#756356;margin-top:8px;line-height:1.4">${d}</div>
  </div>`).join('')}
</div>` },

    // 4. Story dọc 9:16 (Facebook/Instagram/Zalo story)
    { name: '04-story-dang-ky-the', w: 1080, h: 1920, html: `
<div class="art dark" style="width:1080px;height:1920px">
  <div class="rings" style="width:1100px;height:1100px;left:-300px;top:900px"></div><div class="rings" style="width:1500px;height:1500px;left:-500px;top:700px"></div>
  <div style="position:absolute;left:0;right:0;top:120px;text-align:center"><div class="brand" style="font-size:66px">LAM<small>COFFEE</small></div></div>
  <div style="position:absolute;left:80px;right:80px;top:330px;text-align:center">
    <span class="chip" style="font-size:28px;padding:14px 30px;letter-spacing:.1em">THẺ THÀNH VIÊN TRẢ TRƯỚC</span>
    <div class="serif" style="font-size:104px;line-height:1.03;margin-top:40px">Mỗi lần nạp<br>tặng thêm <span class="gold">20%</span></div>
    <div style="font-size:36px;margin-top:28px;color:#f0e3d2">Quét QR thanh toán · Không cần cài app</div>
  </div>
  <div class="phone" style="position:absolute;width:470px;left:305px;top:880px"><img src="${img('customer-home')}"></div>
  <div style="position:absolute;left:90px;right:90px;bottom:90px;display:flex;align-items:center;gap:34px;background:#fffaf4;color:#302018;border-radius:36px;padding:30px">
    <div class="qr" style="width:220px;padding:12px;border-radius:18px;border:2px solid #e5d5c4">${qrHome}</div>
    <div><div style="font-size:42px;font-weight:800;line-height:1.15">Quét để nhận thẻ LAM</div><div style="font-size:27px;color:#756356;margin-top:10px">${SITE.replace('https://', '')}</div></div>
  </div>
</div>` },

    // 5. Poster dán quầy/bàn — A5 dọc (in 2 tờ / A4), mã QR thanh toán thật của quán
    { name: '05-poster-qr-thanh-toan-tai-quay', w: 1748, h: 2480, html: `
<div class="art" style="width:1748px;height:2480px;background:#fffaf4">
  <div style="position:absolute;inset:60px;border:6px solid #754323;border-radius:60px"></div>
  <div style="position:absolute;left:0;right:0;top:170px;text-align:center"><div class="brand" style="font-size:120px">LAM<small>COFFEE</small></div></div>
  <div style="position:absolute;left:140px;right:140px;top:470px;text-align:center">
    <div class="serif" style="font-size:118px;line-height:1.05">Quét mã để thanh toán</div>
    <div style="font-size:52px;color:#756356;margin-top:26px">bằng thẻ thành viên LAM</div>
  </div>
  <div class="qr" style="position:absolute;left:424px;top:820px;width:900px;padding:40px;border-radius:48px;border:6px solid #e5d5c4">${qrPay}</div>
  <div style="position:absolute;left:150px;right:150px;top:1820px;display:grid;grid-template-columns:repeat(3,1fr);gap:40px;text-align:center;font-size:44px;line-height:1.3">
    ${[['1', 'Quét mã bằng camera điện thoại'], ['2', 'Nhập số tiền hóa đơn, bấm Thanh toán'], ['3', 'Đưa màn hình "Đã thanh toán" cho nhân viên']].map(([n, t]) => `<div><div style="width:110px;height:110px;border-radius:50%;background:#754323;color:#fff;display:grid;place-items:center;font-weight:800;font-size:56px;margin:0 auto 22px">${n}</div><b>${t}</b></div>`).join('')}
  </div>
  <div style="position:absolute;left:150px;right:150px;bottom:150px;text-align:center;background:#f3e3d1;border-radius:36px;padding:34px;font-size:40px"><b>Chưa có thẻ?</b> Quét mã → đăng ký bằng số điện thoại → nạp tại quầy, <b>tặng thêm 20%</b></div>
</div>` },

    // 6. Vì sao chọn giải pháp — vuông 1:1
    { name: '06-loi-ich-cho-quan', w: 1080, h: 1080, html: `
<div class="art" style="width:1080px;height:1080px;background:#f7efe4">
  <div style="position:absolute;left:70px;top:70px"><div class="brand" style="font-size:44px">LAM<small>COFFEE</small></div></div>
  <div class="serif" style="position:absolute;left:70px;top:190px;width:560px;font-size:62px;line-height:1.08">Quản lý thẻ trả trước gọn trong một trang web</div>
  <div class="phone" style="position:absolute;width:330px;right:60px;top:70px;transform:rotate(3deg)"><img src="${img('owner-reports')}"></div>
  <div style="position:absolute;left:70px;top:520px;width:600px;display:grid;gap:22px">
    ${[['Thu tiền trước', 'Khách nạp trước, quán có dòng tiền ngay.'], ['Thanh toán nhanh', 'Quét QR hoặc gõ số điện thoại, không cần tiền lẻ.'], ['Đối soát minh bạch', 'Tự tách tiền nạp, tiền tặng, tiền đã dùng. Sổ không sửa xóa được.'], ['Phân quyền rõ ràng', 'Chủ quán toàn quyền, quầy chỉ nạp, thanh toán, tạo thẻ.']].map(([t, d]) => `<div style="display:flex;gap:18px;align-items:flex-start"><div style="flex:none;width:46px;height:46px;border-radius:14px;background:#754323;color:#fff;display:grid;place-items:center;font-size:26px;font-weight:800">✓</div><div><div style="font-size:30px;font-weight:800">${t}</div><div style="font-size:22px;color:#756356;margin-top:4px;line-height:1.4">${d}</div></div></div>`).join('')}
  </div>
  <div style="position:absolute;left:70px;bottom:60px;font-size:24px;color:#756356">Web app chạy trên mọi điện thoại & máy tính · ${SITE.replace('https://', '')}</div>
</div>` },
  ];

  const b = await chromium.launch();
  for (const a of ads) {
    const p = await b.newPage({ viewport: { width: a.w, height: a.h }, deviceScaleFactor: 1 });
    await p.setContent(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><style>${base}</style></head><body>${a.html}</body></html>`, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, a.name + '.png') });
    await p.close();
    console.log('✓', a.name + '.png', `${a.w}×${a.h}`);
  }
  await b.close();
})();
