// Tạo dự án Android (Trusted Web Activity) cho LAM COFFEE từ web app.
import bw from '@bubblewrap/core';
const { TwaManifest, TwaGenerator, ConsoleLog } = bw;
const m = new TwaManifest({
  packageId: 'com.lamcoffee.member',
  host: 'lamcoffee.vercel.app',
  name: 'LAM COFFEE – Thẻ thành viên',
  launcherName: 'LAM COFFEE',
  display: 'standalone',
  orientation: 'portrait',
  themeColor: '#754323',
  themeColorDark: '#302018',
  navigationColor: '#754323',
  navigationColorDark: '#302018',
  navigationDividerColor: '#754323',
  navigationDividerColorDark: '#302018',
  backgroundColor: '#f7efe4',
  enableNotifications: false,
  startUrl: '/',
  iconUrl: 'http://localhost:8099/icons/icon-512.png',
  maskableIconUrl: 'http://localhost:8099/icons/icon-maskable-512.png',
  splashScreenFadeOutDuration: 300,
  signingKey: { path: '../android-keys/lamcoffee-upload.jks', alias: 'upload' },
  appVersionName: '1.0.0',
  appVersionCode: 1,
  shortcuts: [],
  generatorApp: 'bubblewrap-cli',
  webManifestUrl: 'https://lamcoffee.vercel.app/manifest.webmanifest',
  fallbackType: 'customtabs',
  features: {},
  enableSiteSettingsShortcut: false,
  isChromeOSOnly: false,
  isMetaQuest: false,
  fullScopeUrl: 'https://lamcoffee.vercel.app/',
  minSdkVersion: 21,
  fingerprints: [],
  additionalTrustedOrigins: [],
  retainedBundles: [],
  protocolHandlers: [],
  fileHandlers: [],
  launchHandlerClientMode: '',
  displayOverride: [],
  appVersion: '1.0.0',
});
const v = await m.validate(); if (v) { console.error('Lỗi cấu hình:', v); process.exit(1); }
await new TwaGenerator().createTwaProject('./lamcoffee-twa', m, new ConsoleLog('gen'));
await m.saveToFile('./lamcoffee-twa/twa-manifest.json');
console.log('Đã tạo dự án Android');
