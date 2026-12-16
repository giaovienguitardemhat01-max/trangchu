// Build bản demo tĩnh vào demo-dist/ (deploy lên Vercel hoặc bất kỳ static hosting nào).
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'demo-dist');
const require = createRequire(import.meta.url);

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'js'), { recursive: true });
await build({ entryPoints: [path.join(root, 'demo/entry.js')], bundle: true, minify: true, format: 'iife', target: 'es2020', outfile: path.join(out, 'js/app.js'), logLevel: 'warning' });
for (const d of ['css', 'icons', 'fonts']) await cp(path.join(root, 'public', d), path.join(out, d), { recursive: true });
for (const f of ['manifest.webmanifest', 'offline.html', 'sw.js']) await cp(path.join(root, 'public', f), path.join(out, f));
await mkdir(path.join(out, 'vendor'), { recursive: true });
await cp(require.resolve('jsqr/dist/jsQR.js'), path.join(out, 'vendor/jsQR.js'));
let html = await readFile(path.join(root, 'public/index.html'), 'utf8');
html = html.replace('<script type="module" src="/js/main.js"></script>', '<script src="/js/app.js" defer></script>')
  .replace('<title>LAM COFFEE</title>', '<title>LAM COFFEE • Bản demo</title>\n<meta name="robots" content="noindex">');
await writeFile(path.join(out, 'index.html'), html);
await writeFile(path.join(out, 'vercel.json'), JSON.stringify({
  cleanUrls: false,
  rewrites: [{ source: '/((?!css/|js/|icons/|vendor/|sw\\.js|manifest\\.webmanifest|offline\\.html).*)', destination: '/index.html' }],
  headers: [{ source: '/(.*)', headers: [
    { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'" },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'no-referrer' },
    { key: 'Permissions-Policy', value: 'camera=(self)' },
  ] }],
}, null, 2));
// Bản một-file (CSS + JS gộp sẵn) để nhúng/chia sẻ như một trang đơn — không phụ thuộc file khác.
const css = (await Promise.all(['style.css', 'brand.css', 'app.css'].map((f) => readFile(path.join(root, 'public/css', f), 'utf8')))).join('\n');
const js = (await readFile(path.join(out, 'js/app.js'), 'utf8')).replace(/<\/script/gi, '<\\/script');
const single = html
  .replace(/<link rel="(manifest|icon|apple-touch-icon)"[^>]*>\n?/g, '')
  .replace('<link rel="preload" href="/css/fonts.css" as="style">\n<link rel="stylesheet" href="/css/fonts.css">\n', '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&family=Lora:wght@400;500;600&display=swap">\n')
  .replace(/<link rel="stylesheet" href="\/css\/style.css">\n<link rel="stylesheet" href="\/css\/brand.css">\n<link rel="stylesheet" href="\/css\/app.css">/, `<style>${css}</style>`)
  .replace('<script src="/js/app.js" defer></script>', '')
  .replace('<meta name="robots" content="noindex">', '<meta name="robots" content="noindex">\n<meta name="claude:search" content="Bản demo web app thẻ thành viên trả trước của quán cà phê: khách xem số dư và mở mã QR, quầy quét mã để trừ hoặc nạp tiền, chủ quán xem tổng quan, hoàn tiền và đối soát. Giao diện điện thoại tông nâu cà phê và kem, giống ví điện tử hoặc thẻ thành viên.">')
  .replace('</body>', `<script>${js}</script>\n</body>`);
await mkdir(path.join(root, 'demo-single'), { recursive: true });
await writeFile(path.join(root, 'demo-single/index.html'), single);
console.log('Đã build bản demo vào demo-dist/ và demo-single/index.html');
