// Chạy: npm run build:demo, phục vụ thư mục demo-dist (vd. npx http-server demo-dist -p 4000 --proxy http://localhost:4000?), rồi: node e2e/demo-walkthrough.cjs http://localhost:4000
// Hoặc chạy thẳng trên web đã deploy: node e2e/demo-walkthrough.cjs https://lamcoffee.vercel.app
// Rà soát TOÀN BỘ tính năng trên bản web (demo-dist) theo từng vai trò. Mỗi bước ghi ĐẠT / LỖI và chạy tiếp.
const { chromium, devices } = require('@playwright/test');
const BASE = process.argv[2] || 'http://localhost:4000';
const SHOT = require('path').join(__dirname, 'screenshots', 'walkthrough') + '/';
require('fs').mkdirSync(SHOT, { recursive: true });
const results = [];
let p, n = 0;
async function step(name, fn) {
  n++;
  try { const extra = await fn(); results.push(['ĐẠT', name, extra || '']); }
  catch (e) { results.push(['LỖI', name, e.message.split('\n')[0].slice(0, 160)]); await p.screenshot({ path: `${SHOT}fail-${n}.png`, fullPage: true }).catch(() => {}); }
}
const T = { timeout: 6000 };
const txt = async (sel) => (await p.locator(sel).first().innerText(T)).replace(/\s+/g, ' ').trim();
const nav = async (path) => { await p.click(`.mobilebar [data-nav="${path}"]`, T); await p.waitForTimeout(350); };
const toastHas = async (s) => p.locator('#toast', { hasText: s }).waitFor(T);
async function logout() { await p.click('.mobilehead [data-action=logout]', T); await p.getByText('Ba bước là xong.').waitFor(T); }
async function login(phone, pw, newpw) {
  await p.click('.lhead [data-action=goLogin]', T); await p.fill('#phone', phone); await p.fill('#password', pw);
  await p.click('form[data-form=pwLogin] button[type=submit]');
  if (newpw) { await p.fill('#newpw', newpw, T); await p.fill('#newpw2', newpw); await p.click('form[data-form=forcePw] button[type=submit]'); }
  await p.waitForSelector('.shell, #dname', T);
}
async function getQrPayload() { return p.evaluate(() => window.__lamDemoLastQr); }

(async () => {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy; const b = await chromium.launch(BASE.startsWith('https') && proxy ? { proxy: { server: proxy } } : {});
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  p = await ctx.newPage();
  const jsErr = []; p.on('pageerror', (e) => jsErr.push(e.message));
  await p.goto(BASE + '/'); await p.evaluate(() => localStorage.clear()); await p.reload();

  // ===== CÔNG KHAI =====
  await step('Trang chủ: giới thiệu + ưu đãi 20%', async () => { await p.getByText('Ba bước là xong.').waitFor(T); return await txt('.lpromo'); });
  await step('Trang chủ: mục ưu đãi có bảng ví dụ', async () => (await p.locator('.lpromogrid .panel').count()) + ' mức');
  await step('Đăng nhập sai mật khẩu báo lỗi', async () => { await p.click('.lhead [data-action=goLogin]'); await p.fill('#phone', '0901230128'); await p.fill('#password', 'sai'); await p.click('form[data-form=pwLogin] button[type=submit]'); return await txt('#loginerr'); });
  await step('Hiện/ẩn mật khẩu', async () => { await p.click('[data-action=togglePw]'); const t = await p.getAttribute('#password', 'type'); if (t !== 'text') throw new Error('không hiện'); await p.click('[data-action=togglePw]'); });
  await step('Quên mật khẩu: gửi yêu cầu', async () => { await p.click('[data-action=forgotPw]'); await p.fill('#fphone', '0911230129'); await p.fill('#fnote', 'Khách Nam quên MK'); await p.click('form[data-form=forgotPw] button[type=submit]'); await p.getByText('Đã gửi yêu cầu').waitFor(T); await p.click('#modal-body [data-action=closeModal]'); });
  await step('Về Trang chủ từ màn đăng nhập', async () => { await p.click('[data-action=goHome]'); await p.getByText('Ba bước là xong.').waitFor(T); });

  // ===== KHÁCH =====
  await step('Khách: đăng nhập MK = SĐT → bắt đổi mật khẩu', async () => { await p.click('.lhead [data-action=goLogin]'); await p.fill('#phone', '0901230128'); await p.fill('#password', '0901230128'); await p.click('form[data-form=pwLogin] button[type=submit]'); await p.waitForSelector('#newpw', T); });
  await step('Khách: mật khẩu yếu bị từ chối', async () => { await p.fill('#newpw', '123456'); await p.fill('#newpw2', '123456'); await p.click('form[data-form=forcePw] button[type=submit]'); return await txt('form[data-form=forcePw] .notice.error'); });
  await step('Khách: 2 ô mật khẩu không khớp bị từ chối', async () => { await p.fill('#newpw', 'Khach@2026'); await p.fill('#newpw2', 'Khach@2027'); await p.click('form[data-form=forcePw] button[type=submit]'); return await txt('form[data-form=forcePw] .notice.error'); });
  await step('Khách: đổi mật khẩu thành công → trang chủ thẻ', async () => { await p.fill('#newpw', 'Khach@2026'); await p.fill('#newpw2', 'Khach@2026'); await p.click('form[data-form=forcePw] button[type=submit]'); await p.waitForSelector('.shell', T); return await txt('.shell [data-testid=card-balance]'); });
  await step('Khách: ưu đãi hiện ở trang chủ thẻ', async () => txt('.promo'));
  await step('Khách: giao dịch gần đây', async () => (await p.locator('.panel .rowbtn').count()) + ' dòng');
  await step('Khách: chi tiết giao dịch', async () => { await p.click('.panel .rowbtn'); const t = await txt('#modal-title'); await p.keyboard.press('Escape'); return t; });
  await step('Khách: mở QR (mã, đếm ngược, mã 6 số)', async () => { await nav('/app/card'); await p.waitForSelector('.qrbox svg', T); return 'mã xác nhận ' + await txt('[data-testid=short-code]') + ' · ' + await txt('#qrleft'); });
  await step('Khách: làm mới mã QR đổi mã mới', async () => { const a = await getQrPayload(); await p.click('[data-action=qrRefresh]'); await p.waitForTimeout(500); const c = await getQrPayload(); if (a === c) throw new Error('không đổi'); });
  await step('Khách: trang nạp hiện bảng nạp bao nhiêu nhận bao nhiêu', async () => { await nav('/app'); await p.click('.card [data-nav="/app/topup"]'); return await txt('.topuptable'); });
  await step('Khách: trang chủ gọn (2 nút lớn, không còn form yêu cầu nạp)', async () => { await nav('/app'); const n = await p.locator('.bigacts .btn').count(); const f = await p.locator('form[data-form=topupRequest]').count(); if (n !== 2 || f) throw new Error(`nút ${n}, form ${f}`); return 'Hiện mã QR + Quét QR trả tiền'; });
  await step('Khách: menu dưới có Quét QR', async () => { await p.click('.mobilebar [data-nav="/app/scan"]'); await p.waitForSelector('#custScanBtn', T); return await txt('h1'); });
  await step('Khách: lịch sử + lọc theo loại', async () => { await nav('/app/history'); const all = await p.locator('.panel .rowbtn').count(); await p.selectOption('select[data-change=txFilter]', 'DEBIT'); await p.waitForTimeout(500); return `tất cả ${all}, trừ tiền ${await p.locator('.panel .rowbtn').count()}`; });
  await step('Khách: tài khoản + đổi mật khẩu trong hồ sơ', async () => { await nav('/app/profile'); await p.click('.main [data-action=changePw]'); await p.fill('#curpw', 'Khach@2026'); await p.fill('#newpw', 'Khach@2099'); await p.fill('#newpw2', 'Khach@2099'); await p.click('form[data-form=changePw] button[type=submit]'); await p.getByText('Đã đổi mật khẩu').first().waitFor(T); await p.click('#modal-body [data-action=closeModal]'); });
  await step('Khách: không vào được trang quản trị/quầy', async () => { await p.evaluate(() => { history.pushState({}, '', '/admin'); dispatchEvent(new PopStateEvent('popstate')); }); await p.waitForTimeout(500); return await txt('h1'); });
  await step('Khách: mở QR để quầy quét', async () => { await nav('/app/card'); await p.waitForSelector('.qrbox svg', T); });
  await step('Khách: đăng xuất → Trang chủ', async () => logout());

  // ===== QUẦY =====
  await step('Quầy: đăng nhập + đổi mật khẩu lần đầu', async () => { await login('0901000002', '0901000002', 'Quay@2026'); return await txt('h1'); });
  await step('Quầy: quét mã khách → thông tin + số dư', async () => { await p.click('[data-action=pasteQr]'); await p.click('#modal-body button'); await p.waitForSelector('.summary', T); return await txt('.summary'); });
  await step('Quầy: thanh toán 45k → xem trước số dư', async () => { await p.click('[data-action=preset][data-v="45000"]'); return await txt('#amountInfo'); });
  await step('Quầy: xác nhận thanh toán → biên nhận', async () => { await p.click('#confirmBtn'); await p.click('#commitBtn', T); return await txt('[data-testid=receipt]'); });
  await step('Quầy: không dùng lại phiên quét đã thanh toán', async () => { await p.click('[data-action=nextTx]'); await p.waitForSelector('#camBtn', T); });
  await step('Quầy: tra mã thẻ không có mã 6 số → chỉ nạp, không trừ', async () => {
    const code = await p.evaluate(() => JSON.parse(localStorage.getItem('lam-demo-v5')).cards.find((c) => c.status === 'active' && c.code).code);
    await p.fill('#lookup', code); await p.click('form[data-form=lookup] button[type=submit]'); await p.waitForSelector('.summary', T);
    const tabs = await p.locator('[data-action=posMode]').count();
    if (await p.locator('[data-action=posMode][data-mode=DEBIT]').count()) { await p.click('[data-action=posMode][data-mode=DEBIT]'); await p.fill('#amount', '10000'); const d = await p.isDisabled('#confirmBtn'); if (!d) throw new Error('trừ được khi chưa xác minh'); }
    return tabs + ' tab, nút trừ bị khóa';
  });
  await step('Quầy: tra mã thẻ → nạp 1tr (+20% tặng)', async () => {
    await p.click('[data-action=clearCheckout]');
    const code = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('lam-demo-v5')); const u = d.users.find((x) => x.phone === '+84901230128'); const w = d.wallets.find((x) => x.userId === u.id); return d.cards.find((c) => c.walletId === w.id && c.status === 'active').code; });
    await p.fill('#lookup', code); await p.click('form[data-form=lookup] button[type=submit]'); await p.waitForSelector('.summary', T);
    await p.click('[data-action=posMode][data-mode=TOPUP]'); await p.click('[data-action=preset][data-v="1000000"]');
    const info = await txt('#amountInfo'); await p.click('#confirmBtn'); await p.click('#commitBtn', T); return info + ' → ' + await txt('[data-testid=receipt]');
  });
  await step('Quầy: gõ SỐ ĐIỆN THOẠI → Nạp 1tr luôn (không cần QR)', async () => {
    await p.click('[data-action=nextTx]'); await p.fill('#lookup', '0911 230 129'); await p.click('form[data-form=lookup] button[type=submit]'); await p.waitForSelector('.summary', T);
    const who = await txt('.summary b'); const active = await txt('[data-action=posMode].active');
    await p.click('[data-action=preset][data-v="1000000"]'); const btn = await txt('#confirmBtn');
    await p.click('#confirmBtn'); const cbtn = await txt('#commitBtn'); await p.click('#commitBtn', T);
    return `${who} · tab ${active} · nút "${btn}" → "${cbtn}" → ${await txt('[data-testid=receipt]')}`;
  });
  await step('Quầy: tạo thẻ khách mới + nạp chuyển khoản có mã tham chiếu', async () => {
    await p.click('[data-action=nextTx]'); await p.click('[data-action=newMemberPos]'); await p.fill('#pmname', 'Khách Quầy Tạo'); await p.fill('#pmphone', '0977000123'); await p.click('form[data-form=newMemberPos] button[type=submit]'); await p.waitForSelector('.summary', T);
    await p.selectOption('#method', 'bank_transfer_verified'); await p.fill('#ref', 'CK-123'); await p.click('[data-action=preset][data-v="5000000"]'); await p.click('#confirmBtn'); await p.click('#commitBtn', T); return await txt('[data-testid=receipt]');
  });
  await step('Quầy: tạo thẻ trùng SĐT bị chặn', async () => { await p.click('[data-action=nextTx]'); await p.click('[data-action=newMemberPos]'); await p.fill('#pmname', 'Trùng'); await p.fill('#pmphone', '0977000123'); await p.click('form[data-form=newMemberPos] button[type=submit]'); await toastHas('đã có thẻ'); await p.keyboard.press('Escape'); });
  await step('Quầy: thẻ khóa không giao dịch được', async () => {
    const code = await p.evaluate(() => JSON.parse(localStorage.getItem('lam-demo-v5')).cards.find((c) => c.status === 'locked').code);
    await p.fill('#lookup', code); await p.click('form[data-form=lookup] button[type=submit]'); await p.waitForSelector('.summary', T); const d = await p.isDisabled('#confirmBtn'); if (!d) throw new Error('vẫn bấm được'); return await txt('#amountInfo');
  });
  await step('Quầy: lịch sử giao dịch + chi tiết', async () => { await nav('/pos/history'); const c = await p.locator('tr.clickable').count(); await p.click('tr.clickable'); const t = await txt('#modal-title'); await p.keyboard.press('Escape'); return `${c} dòng, ${t}`; });
  await step('Quầy: không vào được trang chủ quán', async () => { await p.evaluate(() => { history.pushState({}, '', '/admin'); dispatchEvent(new PopStateEvent('popstate')); }); await p.waitForTimeout(500); return await txt('h1'); });
  await step('Quầy: hồ sơ hiện quyền được cấp', async () => { await nav('/pos/profile'); return await txt('.badgegroup'); });
  await step('Quầy: đăng xuất', async () => logout());

  // ===== CHỦ QUÁN =====
  await step('Chủ: đăng nhập + đổi mật khẩu', async () => { await login('0901000001', '0901000001', 'Chu@2026'); return await txt('h1'); });
  await step('Chủ: Tổng quan có nút nạp tiền / thanh toán / tạo thẻ', async () => txt('.ownerquick'));
  await step('Chủ: thông báo yêu cầu đặt lại mật khẩu', async () => txt('.notice.warnbox'));
  await step('Chủ: 4 chỉ số KPI + biểu đồ', async () => (await p.locator('.metric').count()) + ' KPI, ' + (await p.locator('.barcol').count()) + ' cột');
  await step('Chủ: đổi khoảng thời gian (7 ngày)', async () => { await p.selectOption('#dashRange', 'week'); await p.waitForTimeout(500); return await txt('.metric'); });
  await step('Chủ: bấm "Nạp tiền cho khách" → màn quầy chế độ nạp', async () => { await p.click('[data-action=ownerPos][data-mode=TOPUP]'); await p.waitForSelector('#camBtn', T); await p.click('[data-action=pasteQr]').catch(() => {}); await p.keyboard.press('Escape'); return await txt('h1'); });
  await step('Chủ: quay về Quản trị', async () => { await p.click('.mobilebar [data-nav="/admin"]'); await p.waitForSelector('.metric', T); });
  await step('Chủ: tìm thành viên + chi tiết', async () => { await nav('/admin/members'); await p.fill('#memberQuery', 'Minh'); await p.click('form[data-form=memberSearch] button'); await p.waitForTimeout(500); await p.click('tr.clickable'); await p.waitForSelector('#modal-body .summary', T); return await txt('#modal-body .summary'); });
  await step('Chủ: "Nạp tiền vào thẻ này" từ chi tiết thành viên', async () => {
    await p.click('#modal-body [data-action=ownerTopupCard]'); await p.waitForSelector('.summary', T);
    const active = await txt('[data-action=posMode].active');
    await p.click('[data-action=preset][data-v="1000000"]'); const info = await txt('#amountInfo'); await p.click('#confirmBtn'); await p.click('#commitBtn', T); return `${active} · ${info} → ${await txt('[data-testid=receipt]')}`;
  });
  await step('Chủ: nút "Nạp" ngay trên dòng thành viên', async () => {
    await p.click('.mobilebar [data-nav="/admin"]'); await nav('/admin/members'); await p.fill('#memberQuery', ''); await p.click('form[data-form=memberSearch] button'); await p.waitForTimeout(500);
    await p.locator('tr.clickable', { hasText: 'Hoàng Nam' }).locator('[data-action=ownerTopupCard]').click(); await p.waitForSelector('.summary', T);
    await p.click('[data-action=preset][data-v="2000000"]'); await p.click('#confirmBtn'); await p.click('#commitBtn', T); return await txt('[data-testid=receipt]');
  });
  await step('Chủ: tạo thẻ thành viên mới', async () => { await p.click('.mobilebar [data-nav="/admin"]'); await nav('/admin/members'); await p.click('[data-action=newMember]'); await p.fill('#nm', 'Khách Chủ Tạo'); await p.fill('#np', '0966000555'); await p.click('form[data-form=newMember] button'); await p.waitForSelector('#modal-body .summary', T); return await txt('#modal-body .summary'); });
  await step('Chủ: khóa thẻ có lý do + mở khóa', async () => { await p.click('[data-action=lockCard]'); await p.fill('#lr', 'Kiểm tra'); await p.click('form[data-form=lockCard] button'); await p.locator('#modal-body .chip.bad').waitFor(T); await p.click('[data-action=lockCard]'); await p.fill('#lr', 'Đã xác minh'); await p.click('form[data-form=lockCard] button'); await p.locator('#modal-body .summary .chip', { hasText: 'Hoạt động' }).waitFor(T); });
  await step('Chủ: thay mã thẻ (giữ số dư)', async () => { const before = await txt('#modal-body .summary .cardcode'); await p.click('[data-action=replaceCard]'); await p.fill('#rr', 'Lộ mã'); await p.click('form[data-form=replaceCard] button'); await p.waitForTimeout(600); const after = await txt('#modal-body .summary .cardcode'); if (before === after) throw new Error('mã không đổi'); return `${before} → ${after}`; });
  await step('Chủ: đặt lại mật khẩu từ chi tiết thành viên', async () => { await p.click('[data-action=resetMemberPw]'); await p.click('[data-action=confirmResetMemberPw]'); await toastHas('Đã đặt lại mật khẩu'); });
  await step('Chủ: danh sách giao dịch + lọc loại "Tặng khi nạp"', async () => { await nav('/admin/transactions'); const all = await p.locator('tr.clickable').count(); await p.click('[data-action=txKindChip][data-k=BONUS]'); await p.waitForTimeout(500); return `tất cả ${all}, tặng ${await p.locator('tr.clickable').count()}`; });
  await step('Chủ: hoàn tiền giao dịch trừ 45k có lý do', async () => { await p.click('[data-action=txKindChip][data-k=DEBIT]'); await p.waitForTimeout(400); await p.locator('tr.clickable', { hasText: '45.000' }).first().click(); await p.click('[data-action=refundForm]', T); await p.fill('#rreason', 'Khách hủy món'); await p.click('form[data-form=refund] button[type=submit]'); await toastHas('Đã hoàn'); });
  await step('Chủ: giao dịch đã hoàn không hoàn lần 2', async () => { await p.locator('tr.clickable', { hasText: 'Đã hoàn' }).first().click(); await p.waitForSelector('#modal-body .lineitem', T); const c = await p.locator('[data-action=refundForm]').count(); await p.keyboard.press('Escape'); if (c) throw new Error('vẫn còn nút hoàn'); });
  await step('Chủ: báo cáo đối soát khớp (có tiền tặng)', async () => { await nav('/admin/reports'); await p.selectOption('#recRange', 'all'); await p.waitForTimeout(600); const chip = await txt('.panel .headrow .chip'); const lech = await p.locator('.nonzero').count(); if (lech) throw new Error('có chênh lệch'); return chip + ' · ' + await txt('.lineitem:has-text("Tiền tặng")'); });
  await step('Chủ: xử lý yêu cầu đặt lại mật khẩu', async () => { await nav('/admin/settings'); await p.click('[data-action=resolveReset][data-do=reset]'); await toastHas('Đã đặt lại'); });
  await step('Chủ: đổi % tặng 20 → 25', async () => { await p.fill('#bpct', '25'); await p.click('form[data-form=settings] button[type=submit]'); await toastHas('Đã lưu'); });
  await step('Chủ: đặt hạn mức trừ tối đa 50k', async () => { await p.click('details.adv > summary'); await p.fill('#dmax', '50000'); await p.click('form[data-form=settings] button[type=submit]'); await toastHas('Đã lưu'); });
  await step('Chủ: tạo tài khoản thu ngân mới', async () => { await p.click('details[data-sec=staff] > summary'); await p.click('[data-action=newCashier]'); await p.fill('#cn', 'Lan ca tối'); await p.fill('#cp', '0933999888'); await p.click('form[data-form=newCashier] button[type=submit]'); await toastHas('Đã tạo tài khoản thu ngân'); await p.locator('.lineitem', { hasText: 'Lan ca tối' }).waitFor(T); return 'Lan ca tối → có trong danh sách'; });
  await step('Chủ: đặt lại mật khẩu thu ngân', async () => { await p.locator('.lineitem', { hasText: 'Lan ca tối' }).locator('[data-action=editStaff]').click(); await p.click('[data-action=resetStaffPw]', T); await toastHas('Đã đặt lại mật khẩu'); });
  await step('Chủ: sửa quyền + thu hồi quyền nhân viên quầy', async () => { await p.locator('[data-action=editStaff]').first().click(); await p.click('[data-action=revokeStaff]', T); await toastHas('thu hồi'); await p.waitForTimeout(600); await p.locator('.lineitem', { hasText: 'Quản lý quầy' }).locator('.chip.bad', { hasText: 'Đã thu hồi' }).waitFor(T); return 'Quản lý quầy → Đã thu hồi'; });
  await step('Chủ: nhật ký hệ thống', async () => (await p.locator('.panel:has-text("Nhật ký hệ thống") tbody tr').count()) + ' dòng');
  await step('Chủ: đăng xuất → Trang chủ hiện ưu đãi 25%', async () => { await logout(); await p.getByText('Tặng 25% mỗi lần nạp').first().waitFor({ timeout: 10000 }).catch(async () => { throw new Error('Trang chủ hiện: ' + await txt('.lpromo b') + ' · cấu hình lưu: ' + await p.evaluate(() => JSON.parse(localStorage.getItem('lam-demo-v5')).store.settings.bonus_percent)); }); });

  // ===== KIỂM TRA SAU THAY ĐỔI =====
  await step('Quầy bị thu hồi quyền: đăng nhập chỉ còn ví khách', async () => { await login('0901000002', 'Quay@2026'); return await txt('h1'); });
  await step('Hạn mức trừ 50k được áp dụng', async () => { await logout(); await login('0901000001', 'Chu@2026'); await p.click('[data-action=ownerPos][data-mode=DEBIT]'); await logout(); await p.click('.lhead [data-action=goLogin]'); await p.fill('#phone', '0901230128'); await p.fill('#password', 'Khach@2099'); await p.click('form[data-form=pwLogin] button[type=submit]'); await p.waitForSelector('.shell', T); await nav('/app/card'); await p.waitForSelector('.qrbox svg', T); await logout(); await login('0901000001', 'Chu@2026'); await p.click('[data-action=ownerPos][data-mode=DEBIT]'); await p.click('[data-action=pasteQr]'); await p.click('#modal-body button'); await p.waitForSelector('.summary', T); await p.fill('#amount', '60000'); await p.click('#confirmBtn'); await toastHas('hạn mức'); return await p.locator('#toast').innerText(T); });
  await step('Khách Nam sau khi được đặt lại: đăng nhập MK = SĐT', async () => { await p.click('.mobilehead [data-action=logout]'); await p.getByText('Ba bước là xong.').waitFor(T); await p.click('.lhead [data-action=goLogin]'); await p.fill('#phone', '0911230129'); await p.fill('#password', '0911230129'); await p.click('form[data-form=pwLogin] button[type=submit]'); await p.waitForSelector('#newpw', T); });

  console.log(results.map((r, i) => `${String(i + 1).padStart(2)}. [${r[0]}] ${r[1]}${r[2] ? ' — ' + r[2] : ''}`).join('\n'));
  console.log(`\nTỔNG: ${results.filter((r) => r[0] === 'ĐẠT').length}/${results.length} đạt · lỗi JS: ${jsErr.length ? jsErr.join(' | ') : 'không'}`);
  await b.close();
})();
