// End-to-end online test: two real browser clients in one private room.
// Verifies: room code join, mutual visibility, prediction error, hit
// registration through lag compensation, kill + respawn.
// Usage: node tools/e2e.mjs [url]   (needs `npm run dev` or `npm start`)
import { chromium } from 'playwright';
import { NavGrid } from '../src/shared/nav.js';
import { CollisionWorld } from '../src/shared/world.js';
import { getMap } from '../src/shared/maps.js';

const navs = {};
const navFor = id => (navs[id] ??= new NavGrid(new CollisionWorld(getMap(id))));
const mapArg = (process.argv.find(a => a.startsWith('--map=')) || '--map=foundry').split('=')[1];

const lag = Number((process.argv.find(a => a.startsWith('--lag=')) || '--lag=0').split('=')[1]);
const url = (process.argv.find(a => a.startsWith('http')) || 'http://localhost:5173') + (lag ? `/?lag=${lag}` : '');
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
async function client(name) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', e => errors.push(`${name}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`); });
  await page.goto(url);
  await page.evaluate(([n, m]) => { document.getElementById('name-input').value = n; window.__rift.settings.map = m; }, [name, mapArg]);
  return page;
}
const unlockFake = p => p.evaluate(() => { const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false); });
const result = { ok: false };
try {
  const A = await client('Alpha');
  const B = await client('Bravo');
  await A.evaluate(() => window.__rift.startSession('online', { create: true }));
  await A.waitForFunction(() => window.__rift.session?.alive, null, { timeout: 10000 });
  const code = await A.evaluate(() => window.__rift.session.roomCode);
  result.code = code;
  await B.evaluate(c => window.__rift.startSession('online', { room: c }), code);
  await B.waitForFunction(() => window.__rift.session?.alive, null, { timeout: 10000 });
  await unlockFake(A); await unlockFake(B);
  await B.evaluate(() => { const s = window.__rift.session; s.debugPred = new Map(); s.transport.send('dbg', {}); const o = s.transport.onMessage; s.transport.onMessage = (t, d) => { if (t === 'dbg') s.srvDbg = d; else o(t, d); }; const of = s.frame.bind(s); });
  // Both should see each other.
  await A.waitForFunction(() => window.__rift.session.remotes.size === 1, null, { timeout: 5000 });
  await B.waitForFunction(() => window.__rift.session.remotes.size === 1, null, { timeout: 5000 });
  result.mutualVisible = true;

  // B strafes + bunny-hops; A navigates toward B and shoots when in sight.
  await B.keyboard.down('KeyD');
  await B.keyboard.down('Space');
  let sawKill = false, path = null, pathT = 0, fired = 0;
  const hp0 = await B.evaluate(() => window.__rift.session.hp);
  const t0 = Date.now();
  while (!sawKill && Date.now() - t0 < 30000) {
    const st = await A.evaluate(() => {
      const s = window.__rift.session; const r = [...s.remotes.values()][0];
      return { map: s.map.id, me: { x: s.move.x, y: s.move.y, z: s.move.z }, eye: s.rc.camera.position.toArray(), b: r?.pose ? { x: r.pose.x, y: r.pose.y, z: r.pose.z } : null, vis: !!r?.visible, recoil: s.weapons.recoilP };
    });
    if (!st.b) { await A.waitForTimeout(50); continue; }
    if (st.vis) {
      const [ex, ey, ez] = st.eye;
      const yaw = Math.atan2(-(st.b.x - ex), -(st.b.z - ez));
      const pitch = Math.atan2(st.b.y + 1.05 - ey, Math.hypot(st.b.x - ex, st.b.z - ez)) - st.recoil;
      await A.evaluate(([yaw, pitch]) => { const s = window.__rift.session; s.yaw = yaw; s.pitch = pitch; window.__rift.input.mouse.left = true; }, [yaw, pitch]);
      await A.keyboard.up('KeyW');
      fired++;
    } else {
      if (!path || Date.now() - pathT > 500) { path = navFor(st.map).findPath(st.me, st.b); pathT = Date.now(); }
      while (path && path.length && Math.hypot(path[0].x - st.me.x, path[0].z - st.me.z) < 0.8) path.shift();
      const wp = path?.[Math.min(2, path.length - 1)];
      if (wp) {
        const yaw = Math.atan2(-(wp.x - st.me.x), -(wp.z - st.me.z));
        await A.evaluate(yaw => { const s = window.__rift.session; s.yaw = yaw; s.pitch = 0; window.__rift.input.mouse.left = false; }, yaw);
        await A.keyboard.down('KeyW');
      }
    }
    await A.waitForTimeout(30);
    sawKill = await B.evaluate(() => !window.__rift.session.alive);
  }
  result.aimFrames = fired;
  result.shotsA = await A.evaluate(() => window.__rift.session.weapons.shotIdx);
  result.timeToKill = (Date.now() - t0) / 1000;
  await A.keyboard.up('KeyW');
  await A.evaluate(() => { window.__rift.input.mouse.left = false; });
  await B.keyboard.up('KeyD'); await B.keyboard.up('Space');
  result.bKilled = sawKill;
  result.hpBefore = hp0;
  const sa = await A.evaluate(() => ({ ...window.__rift.session.stats, ping: window.__rift.session.transport.ping, kills: window.__rift.session.scores.list.map(p => `${p.name}:${p.k}/${p.d}`) }));
  await B.evaluate(() => window.__rift.session.transport.send('dbg', {}));
  await B.waitForTimeout(800);
  const sb = await B.evaluate(() => ({ ...window.__rift.session.stats, srv: window.__rift.session.srvDbg }));
  result.statsA = sa; result.statsB = sb;
  if (sawKill) {
    await B.waitForFunction(() => window.__rift.session.alive, null, { timeout: 6000 });
    result.bRespawned = true;
  }
  result.ok = result.mutualVisible && result.bKilled && result.bRespawned && errors.length === 0;
} catch (e) {
  result.error = e.message;
}
result.errors = errors.slice(0, 10);
console.log(JSON.stringify(result, null, 1));
await browser.close();
process.exit(result.ok ? 0 : 1);
