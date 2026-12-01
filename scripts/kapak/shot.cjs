// App Store kapak görseli (5244×2950): node scripts/kapak/shot.cjs "$PWD/scripts/kapak" → scripts/kapak/header.png
// Uygulamanın dünya dokularıyla (prototype/earth-*) WebGL'de çizilir; İstanbul'da radyo noktası ve halkalar.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 5244, height: 2950 }, deviceScaleFactor: 1 });
  p.on('console', m => console.log('console:', m.text())); p.on('pageerror', e => console.log('err:', e.message));
  await p.goto('file://' + process.argv[2] + '/index.html');
  await p.waitForFunction(() => window.done === true, null, { timeout: 240000 });
  await p.screenshot({ path: process.argv[2] + '/header.png' }); await b.close();
})();
