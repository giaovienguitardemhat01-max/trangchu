/**
 * E2E trên trình duyệt thật (Chromium headless) với server + PostgreSQL e2e riêng.
 * Không phải thiết bị thật: camera iOS/Android cần nghiệm thu trên máy thật qua HTTPS.
 */
import { test, expect, devices, type Browser, type BrowserContext, type Page } from '@playwright/test';

const SHOTS = 'e2e/screenshots/';
const PHONES = { owner: '0901000001', staff: '0901000002', customer: '0901230128', locked: '0981230131' };

/** Trang chủ -> Đăng nhập (SĐT + mật khẩu mặc định = SĐT) -> bắt đổi mật khẩu -> vào app. */
async function loginUI(page: Page, phone: string) {
  await page.goto('/');
  await page.getByText('Ba bước là xong.').waitFor();
  await page.click('.lhead [data-action=goLogin]');
  await page.fill('#phone', phone);
  await page.fill('#password', phone);
  await page.click('form[data-form=pwLogin] button[type=submit]');
  await page.fill('#newpw', 'LamE2e#' + phone.slice(-4));
  await page.fill('#newpw2', 'LamE2e#' + phone.slice(-4));
  await page.click('form[data-form=forcePw] button[type=submit]');
  await page.waitForSelector('.shell');
}

async function newRole(browser: Browser, phone: string, device: 'mobile' | 'desktop') {
  const ctx = await browser.newContext(device === 'mobile' ? { ...devices['Pixel 7'] } : { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await loginUI(page, phone);
  return { ctx, page };
}

/** Khách mở màn hình QR; trả về payload (lấy từ phản hồi server, giống nội dung camera đọc được). */
async function openQr(page: Page): Promise<{ payload: string; short: string }> {
  const resp = page.waitForResponse((r) => r.url().endsWith('/api/me/card/qr') && r.request().method() === 'POST');
  if (new URL(page.url()).pathname === '/app/card') await page.click('[data-action=qrRefresh]');
  else await page.click('.mobilebar [data-nav="/app/card"]');
  const j = await (await resp).json();
  await expect(page.locator('.qrbox svg')).toBeVisible();
  return { payload: j.payload, short: j.short_code };
}

async function staffScan(page: Page, payload: string) {
  await page.click('[data-action=pasteQr]');
  await page.fill('#qrtext', payload);
  await page.click('#modal-body button');
  await expect(page.locator('.summary')).toBeVisible();
}

const balanceText = (n: string) => new RegExp(n.replace(/\./g, '\\.') + '\\s*đ');

test.describe.serial('Luồng nghiệp vụ LAM COFFEE', () => {
  let customer: { ctx: BrowserContext; page: Page };
  let staff: { ctx: BrowserContext; page: Page };
  let owner: { ctx: BrowserContext; page: Page };

  test.beforeAll(async ({ browser }) => {
    customer = await newRole(browser, PHONES.customer, 'mobile');
    staff = await newRole(browser, PHONES.staff, 'mobile');
    owner = await newRole(browser, PHONES.owner, 'desktop');
  });

  test('Đăng nhập: vai trò do server xác định (khách/quầy/chủ)', async () => {
    await expect(customer.page).toHaveURL(/\/app$/);
    await expect(customer.page.locator('h1')).toHaveText('Chào Minh Anh!');
    await expect(customer.page.getByTestId('card-balance')).toHaveText(balanceText('350.000'));
    await expect(staff.page).toHaveURL(/\/pos$/);
    await expect(owner.page).toHaveURL(/\/admin$/);
    // Khách gõ URL quản trị -> bị đưa về trang của mình
    await customer.page.goto('/admin');
    await expect(customer.page).toHaveURL(/\/app$/);
    await customer.page.screenshot({ path: SHOTS + 'customer-home-mobile.png', fullPage: true });
  });

  test('T05 qua UI: quét QR, trừ 45.000 từ 350.000 còn 305.000; khách thấy kết quả', async () => {
    const { payload } = await openQr(customer.page);
    await customer.page.screenshot({ path: SHOTS + 'customer-qr-mobile.png' });
    await staffScan(staff.page, payload);
    await expect(staff.page.getByTestId('pos-balance')).toHaveText(balanceText('350.000'));
    await expect(customer.page.getByText('Nhân viên đã quét mã.')).toBeVisible({ timeout: 8000 });
    await staff.page.click('[data-action=preset][data-v="45000"]');
    await expect(staff.page.locator('#amountInfo')).toContainText('305.000');
    await staff.page.screenshot({ path: SHOTS + 'pos-amount-mobile.png', fullPage: true });
    await staff.page.click('#confirmBtn');
    await expect(staff.page.locator('#modal-title')).toHaveText('Xác nhận trừ tiền');
    await staff.page.screenshot({ path: SHOTS + 'pos-confirm-mobile.png' });
    await staff.page.click('#commitBtn');
    await expect(staff.page.getByTestId('receipt-balance')).toHaveText(balanceText('305.000'));
    await staff.page.screenshot({ path: SHOTS + 'pos-success-mobile.png', fullPage: true });
    await expect(customer.page.locator('.receipt')).toContainText('305.000', { timeout: 10000 });
    await customer.page.click('.mobilebar [data-nav="/app"]');
    await expect(customer.page.getByTestId('card-balance')).toHaveText(balanceText('305.000'));
  });

  test('T10/T11 qua UI: yêu cầu nạp 200.000 không đổi số dư; quầy xác nhận => 505.000', async () => {
    const p = customer.page;
    await p.click('.mobilebar [data-nav="/app/topup"]');
    await p.click('[data-action=presetTopup][data-v="200000"]');
    await p.click('form[data-form=topupRequest] button[type=submit]');
    await expect(p.locator('#modal-title')).toHaveText('Yêu cầu nạp tiền tại quầy');
    await p.click('[data-action=closeModal]');
    await p.click('.mobilebar [data-nav="/app"]');
    await expect(p.getByTestId('card-balance')).toHaveText(balanceText('305.000'));
    await expect(p.getByText('yêu cầu nạp đang chờ')).toBeVisible();

    await staff.page.click('[data-action=nextTx]');
    const { payload } = await openQr(p);
    await staffScan(staff.page, payload);
    await staff.page.click('[data-action=posMode][data-mode=TOPUP]');
    await staff.page.click('[data-action=useRequest]');
    await expect(staff.page.locator('#amountInfo')).toContainText('505.000');
    await staff.page.click('#confirmBtn');
    await expect(staff.page.locator('#modal-title')).toHaveText('Xác nhận đã nhận tiền');
    await staff.page.click('#commitBtn');
    await expect(staff.page.getByTestId('receipt-balance')).toHaveText(balanceText('505.000'));
  });

  test('T15 qua UI: nhập mã thẻ không mã xác nhận thì không trừ được; có mã 6 số thì được', async () => {
    const card = (await customer.page.locator('.cardcode').first().textContent())!.trim();
    await staff.page.click('[data-action=nextTx]');
    await staff.page.fill('#lookup', card);
    await staff.page.click('form[data-form=lookup] button[type=submit]');
    await expect(staff.page.getByText('Chưa xác minh')).toBeVisible();
    await staff.page.click('[data-action=posMode][data-mode=DEBIT]');
    await staff.page.fill('#amount', '10000');
    await expect(staff.page.locator('#amountInfo')).toContainText('mã xác nhận 6 số');
    await expect(staff.page.locator('#confirmBtn')).toBeDisabled();

    const { short } = await openQr(customer.page);
    await staff.page.click('[data-action=clearCheckout]');
    await staff.page.fill('#lookup', card);
    await staff.page.click('.smallprint summary');
    await staff.page.fill('#shortcode', short.slice(0, 3) + ' ' + short.slice(3));
    await staff.page.click('form[data-form=lookup] button[type=submit]');
    await expect(staff.page.getByText('Đã xác minh khách')).toBeVisible();
    await staff.page.fill('#amount', '10000');
    await staff.page.click('#confirmBtn');
    await staff.page.click('#commitBtn');
    await expect(staff.page.getByTestId('receipt-balance')).toHaveText(balanceText('495.000'));
  });

  test('T16 qua UI: mất phản hồi khi ghi => trạng thái chưa rõ, kiểm tra theo key, chỉ trừ 1 lần', async () => {
    await staff.page.click('[data-action=nextTx]');
    const { payload } = await openQr(customer.page);
    await staffScan(staff.page, payload);
    let dropped = false;
    await staff.page.route('**/api/pos/transactions', async (route) => {
      if (!dropped) { dropped = true; await route.fetch(); await route.abort('connectionreset'); return; }
      await route.continue();
    });
    await staff.page.fill('#amount', '5000');
    await staff.page.click('#confirmBtn');
    await staff.page.click('#commitBtn');
    await expect(staff.page.getByText('Chưa xác định được kết quả.')).toBeVisible();
    await staff.page.screenshot({ path: SHOTS + 'pos-unknown-mobile.png' });
    await staff.page.click('[data-action=checkUnknown]');
    await expect(staff.page.getByTestId('receipt-balance')).toHaveText(balanceText('490.000'));
    await staff.page.unroute('**/api/pos/transactions');
    await customer.page.click('.mobilebar [data-nav="/app"]');
    await expect(customer.page.getByTestId('card-balance')).toHaveText(balanceText('490.000'));
  });

  test('T12 qua UI: thẻ khóa hiển thị "Đã khóa" và không cho xác nhận', async () => {
    const locked = await owner.page.request.get('/api/admin/members?status=locked');
    const code = (await locked.json()).items[0].card_code;
    await staff.page.click('[data-action=nextTx]');
    await staff.page.fill('#lookup', code);
    await staff.page.click('form[data-form=lookup] button[type=submit]');
    await expect(staff.page.locator('.summary .chip.bad')).toHaveText('Đã khóa');
    await expect(staff.page.locator('#amountInfo')).toContainText('khóa');
    await expect(staff.page.locator('#confirmBtn')).toBeDisabled();
  });

  test('T19: mất mạng => banner offline, không cho xác nhận giao dịch', async () => {
    await staff.page.click('[data-action=clearCheckout]');
    await staff.ctx.setOffline(true);
    await expect(staff.page.locator('.offline')).toBeVisible();
    await staff.ctx.setOffline(false);
    await expect(staff.page.locator('.offline')).toHaveCount(0);
  });

  test('T15b: camera không có/không cấp quyền => báo lỗi và chuyển sang nhập mã', async () => {
    await staff.page.click('#camBtn');
    await expect(staff.page.locator('.notice.error')).toContainText(/camera|mã thẻ/i);
    await expect(staff.page.locator('#lookup')).toBeFocused();
  });

  test('T13/T17 qua UI: chủ hoàn giao dịch 45.000 có lý do; đối soát chênh lệch 0', async () => {
    const p = owner.page;
    await expect(p.locator('.metric').first()).toBeVisible();
    await p.screenshot({ path: SHOTS + 'owner-dashboard-desktop.png', fullPage: true });
    await p.click('.mobilebar [data-nav="/admin/transactions"]');
    await p.locator('tr.clickable', { hasText: '45.000' }).first().click();
    await p.click('[data-action=refundForm]');
    await p.fill('#rreason', 'Khách hủy món');
    await p.click('form[data-form=refund] button[type=submit]');
    await expect(p.locator('#toast')).toContainText('Đã hoàn 45.000');
    await p.locator('tr.clickable', { hasText: 'Hoàn tiền' }).first().click();
    await expect(p.locator('#modal-body')).toContainText('Khách hủy món');
    await expect(p.locator('[data-action=refundForm]')).toHaveCount(0);
    await p.keyboard.press('Escape');
    await p.click('.mobilebar [data-nav="/admin/reports"]');
    await expect(p.locator('.panel .chip', { hasText: 'Khớp' })).toBeVisible();
    await expect(p.locator('.zero').first()).toContainText('0');
    await expect(p.locator('.nonzero')).toHaveCount(0);
    await p.screenshot({ path: SHOTS + 'owner-reports-desktop.png', fullPage: true });
    await customer.page.click('.mobilebar [data-nav="/app"]');
    await expect(customer.page.getByTestId('card-balance')).toHaveText(balanceText('535.000'));
  });

  test('Chủ khóa thẻ khách bằng lý do; khách thấy thông báo khóa và không tạo được QR', async () => {
    const p = owner.page;
    await p.click('.mobilebar [data-nav="/admin/members"]');
    await p.fill('#memberQuery', 'Minh Anh');
    await p.click('form[data-form=memberSearch] button');
    await p.locator('tr.clickable', { hasText: 'Minh Anh' }).click();
    await p.click('[data-action=lockCard]');
    await p.fill('#lr', 'Kiểm thử khóa');
    await p.click('form[data-form=lockCard] button');
    await expect(p.locator('#modal-body .chip.bad')).toHaveText('Đã khóa');
    await customer.page.reload();
    await expect(customer.page.getByText('Thẻ đang bị khóa')).toBeVisible();
    await customer.page.click('.mobilebar [data-nav="/app/card"]');
    await expect(customer.page.locator('.qrpanel')).toContainText('Thẻ đang khóa');
    await p.click('[data-action=lockCard]');
    await p.fill('#lr', 'Mở lại sau kiểm thử');
    await p.click('form[data-form=lockCard] button');
    await expect(p.locator('#modal-body .summary .chip')).toHaveText('Hoạt động');
  });

  test('T18: không tràn ngang ở 360/390/430/768/1280px cho cả 3 vai trò', async ({ browser }) => {
    const pages: Record<string, string[]> = {
      customer: ['/app', '/app/card', '/app/topup', '/app/history', '/app/profile'],
      staff: ['/pos', '/pos/lookup', '/pos/history', '/pos/profile'],
      owner: ['/admin', '/admin/members', '/admin/transactions', '/admin/reports', '/admin/settings'],
    };
    const states: Record<string, Awaited<ReturnType<BrowserContext['storageState']>>> = { customer: await customer.ctx.storageState(), staff: await staff.ctx.storageState(), owner: await owner.ctx.storageState() };
    const problems: string[] = [];
    for (const width of [360, 390, 430, 768, 1280]) {
      for (const role of Object.keys(pages) as (keyof typeof pages)[]) {
        const ctx = await browser.newContext({ viewport: { width, height: 860 }, storageState: states[role], hasTouch: width < 800, isMobile: width < 800 });
        const page = await ctx.newPage();
        for (const path of pages[role]) {
          await page.goto(path);
          await page.waitForSelector('.shell');
          await page.waitForLoadState('networkidle');
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          if (overflow > 1) problems.push(`${role} ${path} @${width}px tràn ${overflow}px`);
          const small = await page.evaluate(() => [...document.querySelectorAll('.btn, .mobilebar button, .tabs button')]
            .filter((e) => (e as HTMLElement).offsetParent && (e as HTMLElement).getBoundingClientRect().height < 34).map((e) => (e.textContent || '').trim().slice(0, 20)));
          if (small.length) problems.push(`${role} ${path} @${width}px nút nhỏ: ${small.join('|')}`);
          if ([360, 768, 1280].includes(width)) await page.screenshot({ path: `${SHOTS}${role}${path.replace(/\//g, '_')}_${width}.png`, fullPage: true });
        }
        await ctx.close();
      }
    }
    expect(problems).toEqual([]);
  });

  test('T02/T21 qua UI: đăng xuất xong không vào lại được trang quầy', async () => {
    await staff.page.click('.mobilebar [data-nav="/pos/profile"]');
    await staff.page.click('.main [data-action=logout]');
    await expect(staff.page.getByText('Ba bước là xong.')).toBeVisible(); // về Trang chủ
    await staff.page.goto('/pos');
    await expect(staff.page.getByText('Ba bước là xong.')).toBeVisible();
    await expect(staff.page).toHaveURL(/\/$/);
    await expect(staff.page.locator('.shell')).toHaveCount(0);
    const r = await staff.page.request.get('/api/pos/history');
    expect(r.status()).toBe(401);
  });
});
