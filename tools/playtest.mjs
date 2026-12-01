// Automated playtest: an input-driven "player" fights bots offline using the
// real input pipeline (keys + view angles). Saves frames + stats.
// Usage: node tools/playtest.mjs [url] [--seconds=30] [--skill=normal]
import { chromium } from 'playwright';
import fs from 'node:fs';
import { NavGrid } from '../src/shared/nav.js';
import { CollisionWorld } from '../src/shared/world.js';
import { getMap } from '../src/shared/maps.js';

const url = process.argv.find(a => a.startsWith('http')) || 'http://localhost:5173';
const secs = Number((process.argv.find(a => a.startsWith('--seconds=')) || '--seconds=30').split('=')[1]);
const skill = (process.argv.find(a => a.startsWith('--skill=')) || '--skill=normal').split('=')[1];
const out = 'artifacts/playtest';
fs.mkdirSync(out, { recursive: true });
const navs = {};
const navFor = id => (navs[id] ??= new NavGrid(new CollisionWorld(getMap(id))));
const mapArg = (process.argv.find(a => a.startsWith('--map=')) || '--map=foundry').split('=')[1];
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url);
await page.evaluate(([s, m]) => { window.__rift.settings.botSkill = s; window.__rift.settings.botCount = 5; window.__rift.settings.map = m; return window.__rift.startSession('local'); }, [skill, mapArg]);
await page.waitForFunction(() => window.__rift.session?.alive);
await page.evaluate(() => { const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false); });

let path = null, pathT = 0, frame = 0, lastShot = 0;
const t0 = Date.now();
const fpsSamples = [];
while (Date.now() - t0 < secs * 1000) {
  const st = await page.evaluate(() => {
    const s = window.__rift.session;
    const eye = s.rc.camera.position;
    let best = null, bd = 1e9;
    for (const r of s.remotes.values()) {
      if (!r.alive || !r.pose) continue;
      const d = Math.hypot(r.pose.x - eye.x, r.pose.z - eye.z);
      if (r.visible && d < bd) { bd = d; best = r; }
    }
    return { map: s.map.id, alive: s.alive, me: { x: s.move.x, y: s.move.y, z: s.move.z }, eye: eye.toArray(), fps: s.fps, recoil: [s.weapons.recoilP, s.weapons.recoilY],
      t: best ? { x: best.pose.x, y: best.pose.y, z: best.pose.z, vx: best.pose.vx, vz: best.pose.vz } : null,
      any: [...s.remotes.values()].filter(r => r.alive && r.pose).map(r => ({ x: r.pose.x, y: r.pose.y, z: r.pose.z }))[0] };
  });
  if (st.fps) fpsSamples.push(st.fps);
  if (!st.alive) { await page.waitForTimeout(100); continue; }
  if (st.t) {
    const [ex, ey, ez] = st.eye;
    const lead = 0.03;
    const tx = st.t.x + st.t.vx * lead, tz = st.t.z + st.t.vz * lead;
    const yaw = Math.atan2(-(tx - ex), -(tz - ez));
    const pitch = Math.atan2(st.t.y + 1.1 - ey, Math.hypot(tx - ex, tz - ez)) - st.recoil[0];
    await page.evaluate(([yaw, pitch]) => { const s = window.__rift.session; s.yaw = yaw - s.weapons.recoilY; s.pitch = pitch; window.__rift.input.mouse.left = true; }, [yaw, pitch]);
    await page.keyboard.down('KeyD');
    await page.keyboard.up('KeyW');
    lastShot = Date.now();
  } else {
    await page.evaluate(() => { window.__rift.input.mouse.left = false; });
    await page.keyboard.up('KeyD');
    const goal = st.any;
    if (goal) {
      if (!path || Date.now() - pathT > 700) { path = navFor(st.map).findPath(st.me, goal); pathT = Date.now(); }
      while (path && path.length && Math.hypot(path[0].x - st.me.x, path[0].z - st.me.z) < 0.8) path.shift();
      const wp = path?.[Math.min(3, path.length - 1)];
      if (wp) {
        const yaw = Math.atan2(-(wp.x - st.me.x), -(wp.z - st.me.z));
        await page.evaluate(yaw => { const s = window.__rift.session; s.yaw = yaw; s.pitch = 0; }, yaw);
        await page.keyboard.down('KeyW');
        if (path[0]?.type === 2) await page.keyboard.press('Space');
      }
    }
  }
  if (Date.now() - t0 > frame * 2500) {
    await page.screenshot({ path: `${out}/f${String(frame).padStart(2, '0')}.png` });
    frame++;
  }
  await page.waitForTimeout(30);
}
const res = await page.evaluate(() => {
  const s = window.__rift.session;
  return { scores: s.scores.list.map(p => `${p.name}${p.bot ? '' : '*'} ${p.k}/${p.d}`), stats: s.stats, mem: s.rc.renderer.info.memory };
});
fpsSamples.sort((a, b) => a - b);
console.log(JSON.stringify({ ...res, fpsMedian: fpsSamples[fpsSamples.length >> 1], fpsMin: fpsSamples[0], frames: frame, errors: errors.slice(0, 10) }, null, 1));
await browser.close();
