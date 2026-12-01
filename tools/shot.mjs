// Visual QA: drives the real game in Chromium (GPU) and saves screenshots.
// Usage: node tools/shot.mjs [url] [--headed]
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv.find(a => a.startsWith('http')) || 'http://localhost:5173';
const headed = process.argv.includes('--headed');
const out = 'artifacts/shots';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ headless: !headed, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
await page.goto(url);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/01-menu.png` });

await page.evaluate(() => window.__rift.startSession('local'));
await page.waitForFunction(() => window.__rift.session?.alive, null, { timeout: 15000 });
// Fake pointer lock so input is live without a user gesture.
const fake = () => page.evaluate(() => { const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false); });
await fake();
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/02-spawn.png` });

// Look toward the centre and walk a bit.
await page.evaluate(() => { const s = window.__rift.session; s.pitch = -0.05; });
await page.keyboard.down('KeyW');
await page.waitForTimeout(900);
await page.keyboard.up('KeyW');
await page.screenshot({ path: `${out}/03-walk.png` });

// ADS
await page.mouse.down({ button: 'right' });
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/04-ads.png` });
await page.mouse.up({ button: 'right' });

// Fire a burst.
await page.mouse.down();
await page.waitForTimeout(260);
await page.screenshot({ path: `${out}/05-fire.png` });
await page.waitForTimeout(400);
await page.mouse.up();

// Find a bot and look at it from 6m away (third-person character check).
const info = await page.evaluate(() => {
  const s = window.__rift.session;
  const r = [...s.remotes.values()].find(r => r.alive && r.pose);
  if (!r) return null;
  // Teleport self in front of it (client-side only for the screenshot).
  const yaw = r.pose.yaw;
  s.move.x = r.pose.x - Math.sin(yaw) * 5; s.move.z = r.pose.z - Math.cos(yaw) * 5; s.move.y = r.pose.y;
  s.yaw = Math.atan2(-(r.pose.x - s.move.x), -(r.pose.z - s.move.z)); s.pitch = -0.08;
  return { name: r.name, pose: r.pose };
});
await page.waitForTimeout(120);
await page.screenshot({ path: `${out}/06-bot-close.png` });

// Overview of performance.
const perf = await page.evaluate(async () => {
  const s = window.__rift.session;
  let n = 0; const t0 = performance.now();
  await new Promise(res => { const f = () => { n++; performance.now() - t0 < 3000 ? requestAnimationFrame(f) : res(); }; requestAnimationFrame(f); });
  const r = s.rc.renderer.info;
  return { fps: n / 3, remotes: s.remotes.size, scores: s.scores.list.map(p => `${p.name}:${p.k}/${p.d}`), programs: r.programs?.length, geometries: r.memory.geometries, textures: r.memory.textures };
});
await page.keyboard.down('Tab');
await page.waitForTimeout(150);
await page.screenshot({ path: `${out}/07-scoreboard.png` });
await page.keyboard.up('Tab');
console.log(JSON.stringify({ info, perf, logs: logs.slice(0, 20) }, null, 1));
await browser.close();
