import { loadConfig } from './config.js';
import { buildApp } from './app.js';

const cfg = loadConfig();
const { app } = await buildApp(cfg, { logger: cfg.env === 'production' });
await app.listen({ port: cfg.port, host: '0.0.0.0' });
console.log(`LAM COFFEE đang chạy: ${cfg.publicUrl} (env=${cfg.env}, otp=${cfg.otpProvider})`);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { app.close().then(() => process.exit(0)); });
