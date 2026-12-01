// Checks a static (serverless) deployment: every request succeeds, the menu
// renders, quick play starts an offline bot match and frames keep running.
// Usage: node tools/static-check.mjs http://localhost:8123/games/rift/
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv[2] || 'http://localhost:8123/';
fs.mkdirSync('artifacts/shots', { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const failed = [], errors = [], external = [];
const origin = new URL(url).origin;
page.on('requestfailed', r => failed.push(`${r.url()} ${r.failure()?.errorText}`));
page.on('response', r => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
page.on('request', r => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url);
await page.waitForTimeout(1200);
const sub = await page.textContent('#quick-sub');
await page.click('#btn-quick');           // first click: tutorial suggestion toast
await page.click('#btn-quick');
await page.waitForFunction(() => window.__rift?.session?.alive, null, { timeout: 20000 });
await page.evaluate(() => { const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false); });
const f0 = await page.evaluate(() => window.__rift.session.fpsN + window.__rift.session.seq);
await page.waitForTimeout(3000);
const st = await page.evaluate(() => { const s = window.__rift.session; return { seq: s.seq, map: s.map.id, kind: s.transport.kind, remotes: s.remotes.size, fps: s.fps }; });
await page.screenshot({ path: 'artifacts/shots/static-ingame.png' });
const res = { url, quickSub: sub, ...st, advanced: st.seq > f0, failed, external, errors };
res.ok = res.advanced && st.kind === 'local' && failed.length === 0 && external.length === 0 && errors.length === 0;
console.log(JSON.stringify(res, null, 1));
await browser.close();
process.exit(res.ok ? 0 : 1);
