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
for (const d of ['css', 'icons']) await cp(path.join(root, 'public', d), path.join(out, d), { recursive: true });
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
console.log('Đã build bản demo vào demo-dist/');
