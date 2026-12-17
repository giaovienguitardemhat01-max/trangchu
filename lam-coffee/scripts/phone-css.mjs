// Sinh public/css/phone.css: áp các quy tắc giao diện điện thoại (@media max-width ≤ 760px) cho MỌI màn hình,
// để web luôn hiển thị dạng điện thoại (căn giữa trên máy tính). Chạy lại khi sửa style.css / app.css.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = (await Promise.all(['style.css', 'app.css'].map((f) => readFile(path.join(root, 'public/css', f), 'utf8')))).join('\n');

/** Lấy nội dung các khối @media(max-width:Npx) với N ≤ 760 (theo thứ tự xuất hiện). */
function mobileBlocks(src) {
  const out = [];
  const re = /@media\s*\(\s*max-width\s*:\s*(\d+)px\s*\)\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    if (Number(m[1]) > 760 || Number(m[1]) < 400) continue; // ≤380px là màn rất nhỏ: giữ nguyên media query
    let depth = 1, i = re.lastIndex;
    for (; i < src.length && depth; i++) { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; }
    out.push(src.slice(re.lastIndex, i - 1));
  }
  return out;
}
/** Thêm tiền tố "html.phone " cho mọi selector trong một khối quy tắc phẳng. */
function prefix(block) {
  return block.replace(/([^{}]+)\{([^{}]*)\}/g, (_, sel, body) => {
    const s = sel.split(',').map((x) => x.trim()).filter(Boolean).map((x) => (x.startsWith('html') ? x.replace(/^html/, 'html.phone') : x === 'body' ? 'html.phone body' : 'html.phone ' + x)).join(',');
    return `${s}{${body}}`;
  });
}
const blocks = mobileBlocks(css).map(prefix).join('\n');
const frame = `
/* ---- Khung điện thoại căn giữa trên màn hình rộng ---- */
@media(min-width:521px){
  html.phone body{background:#e9dccd}
  html.phone #app{max-width:460px;margin:0 auto;min-height:100vh;background:var(--cream);box-shadow:0 0 0 1px #00000008,0 20px 60px #4e2d1822}
  html.phone .mobilebar,html.phone .offline{left:50%!important;right:auto!important;width:460px;transform:translateX(-50%)}
  html.phone #toast{left:50%!important;right:auto!important;width:430px;transform:translateX(-50%)}
  html.phone .modalback{padding:0}
  html.phone .modal{width:460px!important;max-width:460px}
  html.phone .lhead{position:sticky}
}
html.phone .grid.four{grid-template-columns:repeat(2,minmax(0,1fr))}
html.phone .ownerquick{grid-template-columns:1fr 1fr}
html.phone .lgrid{grid-template-columns:1fr}
html.phone .lfeat,html.phone .lsteps,html.phone .lroles,html.phone .lpromogrid{grid-template-columns:1fr}
`;
await writeFile(path.join(root, 'public/css/phone.css'), `/* TỰ SINH bởi scripts/phone-css.mjs — không sửa tay. */\n${blocks}\n${frame}`);
console.log('Đã tạo public/css/phone.css');
