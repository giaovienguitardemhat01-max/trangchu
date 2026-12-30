// Trang chủ công khai: giới thiệu thẻ thành viên LAM + tính năng, dẫn tới đăng nhập.
import { S, actions, go } from '../core.js';
import { brand, card, esc, icon, money, bonusPct, estimateBonus, topupPresets, promoUntil, pointsOf, fmtPts } from '../ui.js';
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
  const gift = (n) => estimateBonus({ ...cfg, tiers: undefined }, n).amount;
  const ex = topupPresets(cfg).slice(0, 3).filter((n) => gift(n));
  const p0 = topupPresets(cfg)[0];
  const promoHero = pct ? `<div class="lpromo"><span class="lbadge">ƯU ĐÃI HIỆN TẠI</span><b>Tặng ${pct}% mỗi lần nạp</b><span>Nạp ${money(p0)} nhận ngay ${money(p0 + gift(p0))} vào thẻ${promoUntil(cfg) ? ` · đến hết ${promoUntil(cfg)}` : ''}</span></div>` : '';
  const tiers = (cfg.tiers || []).filter((t, i) => i === 0 || t.min_topup > 0);
  const MEDAL = ['☕', '🥈', '🥇', '💎'];
  const tierSec = tiers.length > 1 ? `<section class="lsec lalt" id="cap-do"><div class="lwrap"><div class="eyebrow">CẤP ĐỘ THẺ</div><h2>Tích điểm, lên hạng, tặng thêm khi nạp.</h2>
    <p class="sub">Mỗi 10.000 đ nạp vào thẻ = 1 điểm (không tính tiền được tặng). Đủ điểm là tự lên hạng ngay, giữ hạng mãi mãi.</p>
    <div class="ltiers">${tiers.map((t, i) => `<div class="panel ltier lv${i}"><div class="lmedal" aria-hidden="true">${MEDAL[i] || '💎'}</div><div class="ltiername">${esc(t.name)}</div>
      <div class="ltierneed">${t.min_topup ? fmtPts(pointsOf(t.min_topup)) : 'Khi mở thẻ'}</div><small>${t.min_topup ? 'tổng nạp ' + money(t.min_topup) : 'miễn phí, chỉ cần số điện thoại'}</small>
      <div class="ltierpct">${t.extra_percent ? '+' + t.extra_percent + '%' : '—'}</div><small>${t.extra_percent ? 'tặng thêm mỗi lần nạp' : 'hưởng ưu đãi chung của quán'}</small></div>`).join('')}</div>
    ${pct ? `<div class="notice promo-note ltiernote"><b>Đang có khuyến mãi:</b> tặng ${pct}% mỗi lần nạp${promoUntil(cfg) ? ' đến hết ' + promoUntil(cfg) : ''}, cộng thêm phần tặng theo hạng (ví dụ hạng Vàng: ${pct}% + 3% = ${pct + (tiers[2]?.extra_percent || 0)}%).</div>` : ''}</div></section>` : '';
  const ms = cfg.missions || [];
  const missionSec = ms.length ? `<section class="lsec" id="nhiem-vu"><div class="lwrap"><div class="eyebrow">CHUỖI CHECK-IN</div><h2>Check-in mỗi ngày, nhận voucher.</h2>
    <div class="lmissions">${ms.map((m) => `<div class="panel"><div class="lmreward">${m.reward_text?.includes('món ăn kèm') ? '🎁 Giảm món ăn kèm' : m.reward_text && !m.reward_text.startsWith('+') ? '🎁 Voucher −' + money(m.reward) : '+' + money(m.reward)}</div><h3>${esc(m.title)}</h3><p class="sub">${esc(m.desc)} · ${esc(m.period)}</p><p class="sub">${esc(m.reward_text || '')}</p></div>`).join('')}</div>
    <p class="sub">Mỗi ngày có thanh toán bằng thẻ LAM là 1 ngày check-in. Đạt mốc ngày liên tiếp là voucher tự vào tài khoản, dùng ở lần thanh toán sau trước ngày hết hạn.</p></div></section>` : '';
  const promoSec = pct && ex.length ? `<section class="lsec lpromosec" id="uu-dai"><div class="lwrap"><div class="eyebrow">ƯU ĐÃI HIỆN TẠI</div><h2>Nạp bao nhiêu, tặng thêm ${pct}%.</h2>${promoUntil(cfg) ? `<p class="sub">Chương trình áp dụng đến hết <b>${promoUntil(cfg)}</b>.</p>` : ''}
    <div class="lpromogrid">${ex.map((n) => `<div class="panel"><small>Nạp</small><div class="money">${money(n)}</div><small>Nhận vào thẻ</small><div class="money lget">${money(n + gift(n))}</div><span class="chip">+${money(gift(n))}</span></div>`).join('')}</div>
    <p class="sub">Tiền tặng được cộng ngay khi nhân viên xác nhận đã nhận tiền nạp. Tiền tặng dùng để mua sản phẩm tại quán, không quy đổi thành tiền mặt. Chương trình có thể thay đổi theo thông báo của quán.</p></div></section>` : '';
  const support = S.config?.support_phone;
  return `<div class="landing">
  <header class="lhead"><div class="lwrap">${brand()}<nav aria-label="Trang chủ">${pct ? '<a href="#uu-dai" class="hide-m">Ưu đãi</a>' : ''}${tiers.length > 1 ? '<a href="#cap-do" class="hide-m">Cấp độ</a>' : ''}${ms.length ? '<a href="#nhiem-vu" class="hide-m">Nhiệm vụ</a>' : ''}<a href="#tinh-nang" class="hide-m">Tính năng</a><a href="#cach-dung" class="hide-m">Cách dùng</a><button class="btn" data-action="goLogin">Đăng nhập</button></nav></div></header>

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

  ${promoSec}${tierSec}${missionSec}
  <section class="lsec" id="cach-dung"><div class="lwrap">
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
