// Đóng gói BẢN ĐẦY ĐỦ (máy chủ + database) cho Vercel vào deploy-dist/.
// - Giao diện (public/) phục vụ tĩnh qua CDN; mọi /api/* chạy hàm serverless api/index.mjs (Fastify).
// - Cần biến môi trường trên Vercel: DATABASE_URL (Neon/Postgres), PUBLIC_URL, NODE_ENV=production, OWNER_PHONE.
import { build } from 'esbuild';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'deploy-dist');
await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'api'), { recursive: true });
await build({
  entryPoints: [path.join(root, 'src/server/serverless.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node20',
  outfile: path.join(out, 'api/index.mjs'), external: ['pg-native'], logLevel: 'warning', legalComments: 'none',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
// Giao diện tĩnh ở gốc (CDN) + bản sao trong public/ cho Fastify (route dự phòng).
await cp(path.join(root, 'public'), out, { recursive: true });
await cp(path.join(root, 'public'), path.join(out, 'public'), { recursive: true });
await cp(path.join(root, 'migrations'), path.join(out, 'migrations'), { recursive: true });
// Tăng tốc tải: gộp + nén toàn bộ JS thành 1 file, CSS thành 1 file, tên có mã băm => trình duyệt cache lâu dài.
const js = await build({ entryPoints: [path.join(root, 'public/js/main.js')], bundle: true, format: 'esm', target: 'es2020', minify: true, write: false, entryNames: 'app-[hash]', outdir: path.join(out, 'js'), legalComments: 'none' });
const cssEntry = path.join(root, 'deploy/.app.css');
await writeFile(cssEntry, ['fonts', 'style', 'brand', 'app'].map((n) => `@import "../public/css/${n}.css";`).join('\n'));
const css = await build({ entryPoints: [cssEntry], bundle: true, minify: true, write: false, entryNames: 'app-[hash]', outdir: path.join(out, 'css'), external: ['/fonts/*', '/icons/*'], logLevel: 'warning' });
await rm(cssEntry);
const jsFile = js.outputFiles.find((f) => f.path.endsWith('.js')), cssFile = css.outputFiles.find((f) => f.path.endsWith('.css'));
await writeFile(jsFile.path, jsFile.contents); await writeFile(cssFile.path, cssFile.contents);
const jsName = path.basename(jsFile.path), cssName = path.basename(cssFile.path);
const { readFile } = await import('node:fs/promises');
for (const dir of [out, path.join(out, 'public')]) {
  let html = await readFile(path.join(dir, 'index.html'), 'utf8');
  html = html.replace(/<link rel="preload" href="\/css\/fonts.css" as="style">\n/, '')
    .replace(/(<link rel="stylesheet" href="\/css\/(fonts|style|brand|app)\.css">\n?)+/, `<link rel="stylesheet" href="/css/${cssName}">\n`)
    .replace('<script type="module" src="/js/main.js"></script>', `<script type="module" src="/js/${jsName}"></script>`);
  await writeFile(path.join(dir, 'index.html'), html);
  if (dir !== out) { await writeFile(path.join(dir, 'js', jsName), jsFile.contents); await writeFile(path.join(dir, 'css', cssName), cssFile.contents); }
  let sw = await readFile(path.join(dir, 'sw.js'), 'utf8');
  sw = sw.replace(/const VERSION = '[^']+';/, `const VERSION = 'lam-${jsName.slice(4, 12)}';`).replace(/const SHELL = \[[^\]]*\];/, `const SHELL = ['/offline.html', '/css/${cssName}', '/icons/icon.svg', '/manifest.webmanifest'];`);
  await writeFile(path.join(dir, 'sw.js'), sw);
}
console.log('Giao diện gọn:', jsName, (jsFile.contents.length / 1024).toFixed(0) + 'KB', cssName, (cssFile.contents.length / 1024).toFixed(0) + 'KB');
await writeFile(path.join(out, 'package.json'), JSON.stringify({ name: 'lam-coffee', private: true, type: 'module', engines: { node: '>=20' } }, null, 2));
const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; form-action 'self' https://accounts.google.com";
await writeFile(path.join(out, 'vercel.json'), JSON.stringify({
  // Singapore: gần database Neon và gần khách ở Việt Nam (mỗi truy vấn ~vài ms thay vì ~220ms từ Mỹ).
  regions: ['sin1'],
  functions: { 'api/index.mjs': { includeFiles: '{migrations,public}/**', maxDuration: 15 } },
  rewrites: [
    { source: '/api/(.*)', destination: '/api/index.mjs' },
    { source: '/((?!css/|js/|icons/|fonts/|\\.well-known/|sw\\.js|manifest\\.webmanifest|offline\\.html|privacy\\.html|public/).*)', destination: '/index.html' },
  ],
  headers: [
    { source: '/(.*)', headers: [
      { key: 'Content-Security-Policy', value: csp }, { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'no-referrer' }, { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      { key: 'Permissions-Policy', value: 'camera=(self)' },
    ] },
    { source: '/(index.html|sw.js|manifest.webmanifest)', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
    { source: '/(js|css)/app-(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    { source: '/fonts/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
    { source: '/icons/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }] },
    { source: '/.well-known/assetlinks.json', headers: [{ key: 'Content-Type', value: 'application/json' }, { key: 'Cache-Control', value: 'public, max-age=3600' }] },
  ],
}, null, 2));
await writeFile(path.join(out, 'README.md'), `# LAM COFFEE — bản đầy đủ (máy chủ + database)

Thư mục được tạo tự động từ repo mã nguồn (\`npm run build:deploy\`). Không sửa tay.

Cấu hình trên Vercel (Settings → Environment Variables):
- \`DATABASE_URL\`: chuỗi kết nối Postgres (tự có khi tạo Neon trong Vercel → Storage)
- \`NODE_ENV\` = \`production\`
- \`PUBLIC_URL\` = địa chỉ web, ví dụ \`https://lamcoffee.vercel.app\`
- \`OWNER_PHONE\` = số điện thoại chủ quán (tạo tài khoản chủ lần đầu; mật khẩu ban đầu = số điện thoại)
`);
console.log('Đã đóng gói bản đầy đủ vào deploy-dist/');
