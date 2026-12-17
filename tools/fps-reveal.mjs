// usage: node tools/fps-reveal.mjs [bg,...] — frame-time stats of reveals on the production preview (:4180)
import { chromium } from '@playwright/test';
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2 });
for (const bg of (process.argv[2] ?? 'temple,colosseum').split(',')) {
  await p.goto('http://localhost:4180/');
  await p.evaluate((bg) => localStorage.setItem('roulette.revealBg.v2', bg), bg);
  await p.goto('http://localhost:4180/');
  await p.waitForTimeout(1500);
  await p.getByRole('button', { name: /^(SETTINGS|НАСТРОЙКИ)$/ }).first().click();
  await p.waitForTimeout(2500);
  for (let run = 0; run < 2; run++) {
    const stats = await p.evaluate(async () => {
      const ts = [];
      let last = performance.now();
      const loop = (n) => { ts.push(n - last); last = n; if (ts.length < 330) requestAnimationFrame(loop); };
      document.querySelector('.reveal-test-btn').click();
      await new Promise((r) => requestAnimationFrame((n) => { last = n; requestAnimationFrame(loop); r(); }));
      await new Promise((r) => setTimeout(r, 6000));
      const s = ts.slice(1).sort((a, b) => a - b);
      return { n: s.length, med: s[s.length >> 1].toFixed(1), p95: s[Math.floor(s.length * 0.95)].toFixed(1), max: s[s.length - 1].toFixed(1), over20: s.filter((x) => x > 20).length };
    });
    console.log(bg, 'run', run, JSON.stringify(stats));
    await p.mouse.click(5, 5);
    await p.waitForTimeout(800);
  }
}
await b.close();
