import { chromium } from '@playwright/test';
const out = process.argv[2] || '.';
const b = await chromium.launch();
for (const [w,h,tag] of [[1440,900,'desk'],[390,844,'phone']]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.goto('http://localhost:5173/');
  await p.getByRole('button', { name: /^(PLAY|ИГРАТЬ)$/  }).click();
  await p.waitForTimeout(600);
  await p.screenshot({ path: `${out}/${tag}-mode.png` });
  await p.locator('.mode-roulette').click();
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${out}/${tag}-spin.png` });
  await p.locator('.selection-ready').waitFor({ timeout: 15000 });
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/${tag}-ready.png` });
  await p.close();
}
await b.close();
