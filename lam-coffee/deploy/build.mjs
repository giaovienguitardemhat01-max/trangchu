// Đóng gói BẢN ĐẦY ĐỦ (máy chủ + database) cho Vercel vào deploy-dist/.
// - Giao diện (public/) phục vụ tĩnh qua CDN; mọi /api/* chạy hàm serverless api/index.mjs (Fastify).
// - Cần biến môi trường trên Vercel: DATABASE_URL (Neon/Postgres), PUBLIC_URL, NODE_ENV=production, OWNER_PHONE.
import { build } from 'esbuild';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'deploy-dist');
const require = createRequire(import.meta.url);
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
await mkdir(path.join(out, 'vendor'), { recursive: true });
await cp(require.resolve('jsqr/dist/jsQR.js'), path.join(out, 'vendor/jsQR.js'));
await cp(path.join(root, 'migrations'), path.join(out, 'migrations'), { recursive: true });
await writeFile(path.join(out, 'package.json'), JSON.stringify({ name: 'lam-coffee', private: true, type: 'module', engines: { node: '>=20' } }, null, 2));
const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' blob:; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; form-action 'self' https://accounts.google.com";
await writeFile(path.join(out, 'vercel.json'), JSON.stringify({
  functions: { 'api/index.mjs': { includeFiles: '{migrations,public,vendor}/**', maxDuration: 15 } },
  rewrites: [
    { source: '/api/(.*)', destination: '/api/index.mjs' },
    { source: '/((?!css/|js/|icons/|fonts/|vendor/|sw\\.js|manifest\\.webmanifest|offline\\.html|public/).*)', destination: '/index.html' },
  ],
  headers: [
    { source: '/(.*)', headers: [
      { key: 'Content-Security-Policy', value: csp }, { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'no-referrer' }, { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      { key: 'Permissions-Policy', value: 'camera=(self)' },
    ] },
    { source: '/(index.html|sw.js|manifest.webmanifest)', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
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
