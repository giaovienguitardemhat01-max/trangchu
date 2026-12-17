// Trang chủ công khai: giới thiệu thẻ thành viên LAM + tính năng, dẫn tới đăng nhập.
import { S, actions, go } from '../core.js';
import { brand, card, esc, icon, money, bonusPct, bonusOf } from '../ui.js';
import { BRAND } from '../brand.js';

const FEATURES = [
  ['wallet', 'Nạp trước, được tặng thêm', 'Nạp tại quầy bằng tiền mặt hoặc chuyển khoản. Số dư và tiền tặng theo chương trình ưu đãi cộng ngay khi nhân viên xác nhận.'],
  ['qr', 'Quét QR thanh toán', 'Mở mã QR trên điện thoại, nhân viên quét và trừ đúng số tiền hóa đơn. Không cần tiền lẻ, không cần thẻ nhựa.'],
  ['history', 'Lịch sử minh bạch', 'Xem từng lần nạp, thanh toán, hoàn tiền với số dư trước và sau. Có mã giao dịch để đối chiếu.'],
  ['shield', 'An toàn số dư', 'Mã QR đổi liên tục, dùng một lần. Mất điện thoại? Báo quán khóa thẻ — số dư vẫn được giữ nguyên.'],
];

const STEPS = [
  ['Đăng nhập', 'Bằng số điện thoại. Lần đầu mật khẩu chính là số điện thoại, sau đó bạn đổi mật khẩu riêng.'],
  ['Nạp tiền tại quầy', 'Đưa mã thẻ cho nhân viên, thanh toán, số dư hiện ngay trong tài khoản.'],
  ['Quét mã khi gọi món', 'Mở mã QR, nhân viên quét và xác nhận đúng số tiền hóa đơn.'],
];

const ROLES = [
  ['user', 'Khách hàng', 'Xem số dư, mở mã QR, nạp tiền tại quầy, xem lịch sử giao dịch.'],
  ['store', 'Quầy / nhân viên', 'Quét QR hoặc tra cứu thẻ, tạo thẻ khách mới, nạp tiền và thanh toán.'],
  ['chart', 'Chủ cửa hàng', 'Toàn quyền: tổng quan, thành viên, hoàn tiền, đối soát, phân quyền nhân viên.'],
];

export function landingView() {
  const year = new Date().getFullYear();
  const cfg = S.config || {};
  const pct = bonusPct(cfg);
  const ex = [100000, 200000, 500000].filter((n) => bonusOf(cfg, n));
  const promoHero = pct ? `<div class="lpromo"><span class="lbadge">ƯU ĐÃI HIỆN TẠI</span><b>Tặng ${pct}% mỗi lần nạp</b><span>Nạp ${money(100000)} nhận ngay ${money(100000 + bonusOf(cfg, 100000))} vào thẻ${cfg.bonus_min_topup ? ` · áp dụng từ ${money(cfg.bonus_min_topup)}` : ''}</span></div>` : '';
  const promoSec = pct && ex.length ? `<section class="lsec lpromosec" id="uu-dai"><div class="lwrap"><div class="eyebrow">ƯU ĐÃI HIỆN TẠI</div><h2>Nạp bao nhiêu, tặng thêm ${pct}%.</h2>
    <div class="lpromogrid">${ex.map((n) => `<div class="panel"><small>Nạp</small><div class="money">${money(n)}</div><small>Nhận vào thẻ</small><div class="money lget">${money(n + bonusOf(cfg, n))}</div><span class="chip">+${money(bonusOf(cfg, n))}</span></div>`).join('')}</div>
    <p class="sub">Tiền tặng được cộng ngay khi nhân viên xác nhận đã nhận tiền nạp. Tiền tặng dùng để mua sản phẩm tại quán, không quy đổi thành tiền mặt. Chương trình có thể thay đổi theo thông báo của quán.</p></div></section>` : '';
  const support = S.config?.support_phone;
  return `<div class="landing">
  <header class="lhead"><div class="lwrap">${brand()}<nav aria-label="Trang chủ">${pct ? '<a href="#uu-dai" class="hide-m">Ưu đãi</a>' : ''}<a href="#tinh-nang" class="hide-m">Tính năng</a><a href="#cach-dung" class="hide-m">Cách dùng</a><button class="btn" data-action="goLogin">Đăng nhập</button></nav></div></header>

  <section class="lhero"><div class="lwrap lgrid">
    <div><div class="eyebrow" style="color:#d9c291">THẺ THÀNH VIÊN TRẢ TRƯỚC</div>
      ${promoHero}<h1>${esc(BRAND.tagline)}</h1>
      <p>${esc(BRAND.intro)}</p>
      <div class="actions section"><button class="btn lcta" data-action="goLogin">Đăng nhập / Đăng ký thẻ</button><a class="btn lghost" href="#tinh-nang">Xem tính năng</a></div>
      <p class="lsmall">Không cần cài ứng dụng — dùng ngay trên trình duyệt điện thoại.</p></div>
    <div class="lcard">${card({ name: 'Thành viên LAM', code: 'LC••••••••', balance: 350000, status: 'active' })}</div>
  </div></section>

  <section class="lsec" id="tinh-nang"><div class="lwrap">
    <div class="eyebrow">TÍNH NĂNG</div><h2>Cà phê ngon, thanh toán gọn.</h2>
    <div class="lfeat">${FEATURES.map(([i, t, d]) => `<div class="panel"><div class="mi t4">${icon(i)}</div><h3>${esc(t)}</h3><p class="sub">${esc(d)}</p></div>`).join('')}</div>
  </div></section>

  ${promoSec}
  <section class="lsec lalt" id="cach-dung"><div class="lwrap">
    <div class="eyebrow">CÁCH DÙNG</div><h2>Ba bước là xong.</h2>
    <ol class="lsteps">${STEPS.map(([t, d], i) => `<li><span class="lnum">${i + 1}</span><div><h3>${esc(t)}</h3><p class="sub">${esc(d)}</p></div></li>`).join('')}</ol>
  </div></section>

  <section class="lsec"><div class="lwrap">
    <div class="eyebrow">MỘT HỆ THỐNG, BA VAI TRÒ</div><h2>Cho khách, cho quầy, cho chủ quán.</h2>
    <div class="lroles">${ROLES.map(([i, t, d]) => `<div class="panel"><div class="lrole">${icon(i)}<div><h3>${esc(t)}</h3><p class="sub">${esc(d)}</p></div></div></div>`).join('')}</div>
    <p class="sub">Nhân viên và chủ quán đăng nhập cùng một trang; quyền do chủ quán cấp, khách không tự chọn được vai trò.</p>
  </div></section>

  <section class="lband"><div class="lwrap"><h2>Sẵn sàng cho ly cà phê tiếp theo?</h2><button class="btn lcta" data-action="goLogin">Đăng nhập ngay</button></div></section>

  <footer class="lfoot"><div class="lwrap">${brand()}<p class="sub">Tiền nạp chỉ dùng mua sản phẩm tại ${esc(S.config?.store_name || BRAND.name)} theo chính sách được công bố. Không chuyển tiền giữa người dùng, không rút tiền tự động.${support ? ' Hỗ trợ: ' + esc(support) + '.' : ''}</p>
    <p class="sub"><button class="link" data-action="showTerms">Điều khoản & Chính sách bảo mật</button> · © ${year} ${esc(BRAND.name)}</p></div></footer>
  </div>`;
}

actions.goLogin = () => go('/login');
