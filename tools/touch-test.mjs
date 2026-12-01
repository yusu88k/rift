// Touch controls check on a phone-sized viewport using real CDP touch events:
// joystick moves the player, right-side drag turns, the fire button shoots,
// the pause button pauses. Usage: node tools/touch-test.mjs [url]
import { chromium } from 'playwright';

const url = process.argv.find(a => a.startsWith('http')) || 'http://localhost:5173';
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(url);
await page.evaluate(() => { window.__rift.settings.botCount = 0; return window.__rift.startSession('local'); });
await page.waitForFunction(() => window.__rift.session?.alive);
await page.waitForTimeout(500);
const cdp = await ctx.newCDPSession(page);
const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id })) });
const state = () => page.evaluate(() => { const s = window.__rift.session; return { x: s.move.x, z: s.move.z, yaw: s.yaw, shots: s.weapons.shotIdx, paused: s.paused, sprint: s.move.sprinting }; });

const res = {};
const s0 = await state();
// 1) Joystick: push forward (up) for 1 s.
await touch('touchStart', [[150, 280, 1]]);
for (let i = 1; i <= 6; i++) { await touch('touchMove', [[150, 280 - i * 7, 1]]); await page.waitForTimeout(16); }
await page.waitForTimeout(900);
const s1 = await state();
res.walked = +Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(2);
// Push to the rim -> sprint.
await touch('touchMove', [[150, 200, 1]]);
await page.waitForTimeout(500);
res.sprinting = (await state()).sprint;
await touch('touchEnd', []);
// 2) Look: drag on the right half.
const y0 = (await state()).yaw;
await touch('touchStart', [[600, 150, 2]]);
for (let i = 1; i <= 10; i++) { await touch('touchMove', [[600 + i * 12, 150, 2]]); await page.waitForTimeout(16); }
await touch('touchEnd', []);
await page.waitForTimeout(100);
{ let d = (await state()).yaw - y0; d = Math.atan2(Math.sin(d), Math.cos(d)); res.turned = +d.toFixed(3); } // wrapped
// 3) Fire button.
const fire = await page.evaluate(() => { const r = document.querySelector('[data-tb="fire"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
const shots0 = (await state()).shots;
await touch('touchStart', [[fire[0], fire[1], 3]]);
await page.waitForTimeout(600);
await touch('touchEnd', []);
res.shots = (await state()).shots - shots0;
// 4) Pause button.
const menu = await page.evaluate(() => { const r = document.querySelector('[data-tb="menu"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
await touch('touchStart', [[menu[0], menu[1], 4]]);
await touch('touchEnd', []);
await page.waitForTimeout(200);
res.paused = (await state()).paused;
res.ok = res.walked > 3 && res.sprinting && res.turned < -0.2 && res.shots >= 3 && res.paused && errors.length === 0;
console.log(JSON.stringify({ ...res, errors }));
await browser.close();
process.exit(res.ok ? 0 : 1);
