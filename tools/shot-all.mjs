import { chromium } from '@playwright/test';
const out = process.argv[2];
const b = await chromium.launch();
for (const [w, h, tag] of [[1440, 900, 'd'], [390, 844, 'm']]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  const go = async () => { await p.goto('http://localhost:5173/'); await p.waitForTimeout(1200); };
  await go(); await p.screenshot({ path: `${out}/${tag}-home.png` });
  for (const [name, re] of [['modes', /^(MODES|РЕЖИМЫ)$/], ['heroes', /^(HEROES|ГЕРОИ)$/], ['stats', /^(STATS|СТАТИСТИКА)$/], ['settings', /^(SETTINGS|НАСТРОЙКИ)$/]]) {
    await go();
    await p.getByRole('button', { name: re }).first().click();
    await p.waitForTimeout(900);
    await p.screenshot({ path: `${out}/${tag}-${name}.png` });
  }
  await go();
  await p.getByRole('button', { name: /^(PLAY|ИГРАТЬ)$/ }).click();
  await p.waitForTimeout(600);
  await p.locator('.mode-card-draw').click();
  await p.locator('.guess-screen').waitFor({ timeout: 20000 });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${out}/${tag}-guess.png` });
  await p.close();
}
await b.close();
