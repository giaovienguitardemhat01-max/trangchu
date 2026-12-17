// Phải được import TRƯỚC mọi module khác của máy chủ trong bản serverless:
// chỉ đường dẫn tới các file đi kèm hàm (public/, migrations/) theo thư mục làm việc của Vercel.
import path from 'node:path';
process.env.LAM_PUBLIC_DIR ??= path.join(process.cwd(), 'public');
process.env.LAM_MIGRATIONS_DIR ??= path.join(process.cwd(), 'migrations');
process.env.PG_POOL_MAX ??= '3';
export {};
