// UI QA: lobby tabs, pause menu, small screens. Usage: node tools/shot-ui.mjs [url]
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv.find(a => a.startsWith('http')) || 'http://localhost:5173';
const out = 'artifacts/shots';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const logs = [];

for (const [name, vp, mobile] of [['desk', { width: 1280, height: 720 }, false], ['laptop', { width: 1024, height: 640 }, false], ['phone', { width: 844, height: 390 }, true]]) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: mobile ? 2 : 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => logs.push(`[${name}] ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') logs.push(`[${name}] ${m.text()}`); });
  await page.goto(url);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/ui-${name}-menu.png` });
  for (const tab of ['arsenal', 'locker', 'rooms']) {
    await page.evaluate(t => document.querySelector(`.tabs button[data-tab="${t}"]`)?.click(), tab);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/ui-${name}-${tab}.png` });
  }
  if (name !== 'laptop') {
    await page.evaluate(() => document.querySelector('.tabs button[data-tab="play"], .tabs button')?.click());
    await page.evaluate(() => window.__rift.startSession('local'));
    await page.waitForFunction(() => window.__rift.session?.alive, null, { timeout: 15000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/ui-${name}-ingame.png` });
  }
  await ctx.close();
}
console.log(JSON.stringify(logs.slice(0, 20)));
await browser.close();
