// usage: node tools/shot-bg.mjs outDir [times...]  — captures temple+colosseum reveals at frozen times (dev server :5180)
import { chromium } from '@playwright/test';
const out = process.argv[2];
const times = (process.argv[3] ?? '0.5,2.5').split(',').map(Number);
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });
for (const bg of (process.argv[4] ?? 'temple,colosseum').split(',')) {
  await p.goto('http://localhost:5180/');
  await p.evaluate((bg) => { localStorage.setItem('roulette.revealBg.v2', bg); }, bg);
  await p.goto('http://localhost:5180/');
  await p.waitForTimeout(800);
  await p.getByRole('button', { name: /^(SETTINGS|НАСТРОЙКИ)$/ }).first().click();
  await p.waitForTimeout(800);
  for (const t of times) {
    await p.evaluate((t) => { window.__revealT = t; window.__forceArt = 0; }, t);
    await p.locator('.reveal-test-btn').first().click();
    await p.waitForTimeout(2200);
    await p.screenshot({ path: `${out}/${bg}_${t}.png` });
    await p.mouse.click(5, 5);
    await p.waitForTimeout(400);
  }
}
await b.close();
