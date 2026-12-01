// Map overview + first-person views for a given map. Usage: node tools/shot-map.mjs docks
import { chromium } from 'playwright';
import fs from 'node:fs';
const map = process.argv[2] || 'docks';
const out = 'artifacts/shots';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:5173');
const mode = (process.argv.find(a => a.startsWith('--mode=')) || '--mode=ffa').slice(7);
await p.evaluate(([m, mode]) => { const r = window.__rift; r.settings.map = m; r.settings.mode = mode; r.settings.botCount = 7; return r.startSession('local'); }, [map, mode]);
await p.waitForFunction(() => window.__rift.session?.alive);
await p.evaluate(() => { const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false); });
await p.waitForTimeout(1500);
const views = await p.evaluate(() => window.__rift.session.map.spawns.slice(0, 16));
const pick = [0, 4, 8, 9, 12, 15];
for (const i of pick) {
  const sp = views[i]; if (!sp) continue;
  await p.evaluate(sp => {
    const s = window.__rift.session; const room = s.transport.room; const me = room.players.get(s.myId);
    Object.assign(me.move, { x: sp.x, y: sp.y, z: sp.z, vx: 0, vy: 0, vz: 0 }); s.yaw = sp.yaw; s.pitch = -0.04;
  }, sp);
  await p.waitForTimeout(350);
  await p.screenshot({ path: `${out}/map-${map}-${i}.png` });
}
// Elevated overview.
await p.evaluate(() => { const s = window.__rift.session; s.frame = (dt => { const f = s.constructor.prototype.frame; return dt2 => { f.call(s, dt2); const c = s.rc.camera; c.position.set(30, 38, 34); c.lookAt(0, 0, 0); c.fov = 60; c.updateProjectionMatrix(); s.rc.render(); }; })(); });
await p.waitForTimeout(300);
await p.screenshot({ path: `${out}/map-${map}-overview.png` });
console.log(map, errs.slice(0, 5));
await b.close();
