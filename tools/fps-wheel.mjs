import { chromium } from '@playwright/test';
const b = await chromium.launch({ args: ['--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://localhost:5173/'); await p.waitForTimeout(800);
await p.getByRole('button', { name: /^(PLAY|ИГРАТЬ)$/ }).click(); await p.waitForTimeout(500);
if (process.argv[2]) await p.addStyleTag({ content: process.argv[2] });
await p.locator('.mode-roulette').click();
await p.waitForTimeout(900);
const r = await p.evaluate(() => new Promise((res) => {
  const t0 = performance.now(); let n = 0, worst = 0, last = t0;
  const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < 3000) requestAnimationFrame(f); else res({ fps: Math.round(n / ((t - t0) / 1000)), worstMs: Math.round(worst) }); };
  requestAnimationFrame(f);
}));
console.log(JSON.stringify(r));
await b.close();
