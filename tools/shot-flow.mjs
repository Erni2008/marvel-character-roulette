import { chromium } from '@playwright/test';
const out = process.argv[2];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://localhost:5173/'); await p.waitForTimeout(800);
await p.getByRole('button', { name: /^(PLAY|ИГРАТЬ)$/ }).click(); await p.waitForTimeout(500);
await p.locator('.mode-card-draw').click(); await p.waitForTimeout(1800);
await p.screenshot({ path: `${out}/f-draw.png` });
await p.locator('.guess-screen').waitFor({ timeout: 20000 }); await p.waitForTimeout(800);
await p.locator('.correct-control').click(); await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}/f-after-correct.png` });
await p.locator('.finish-session').click(); await p.waitForTimeout(800);
await p.screenshot({ path: `${out}/f-finish.png` });
const confirm = p.getByRole('button', { name: /(FINISH|ЗАВЕРШИТЬ|ИТОГИ)/ }).last();
if (await confirm.isVisible().catch(() => false)) { await confirm.click(); await p.waitForTimeout(1200); }
await p.screenshot({ path: `${out}/f-summary.png` });
await b.close();
