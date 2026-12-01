// Close-up QA of the third-person character: every weapon, several angles,
// and movement states. Usage: node tools/shot-char.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
const out = 'artifacts/char';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 900, height: 600 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:5173');
await p.evaluate(() => { const r = window.__rift; r.settings.map = 'foundry'; r.settings.botCount = 1; return r.startSession('local'); });
await p.waitForFunction(() => window.__rift.session?.alive && window.__rift.session.remotes.size > 0);
await p.evaluate(() => {
  const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false);
  document.getElementById('hud').style.display = 'none';
  const s = r.session; const room = s.transport.room;
  const bot = [...room.players.values()].find(q => q.isBot);
  bot.isFrozen = true; bot.spawnProtect = 0;
  Object.assign(bot.move, { x: 0, y: 0, z: 22, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: true });
  window.__bot = bot;
  const me = room.players.get(s.myId); me.isGod = true;
  // Camera override: orbit the bot.
  s.__cam = { a: 0, d: 2.6, h: 1.3 };
  const f = s.constructor.prototype.frame;
  s.frame = dt => { f.call(s, dt); const c = s.rc.camera; const m = bot.move; c.position.set(m.x - Math.sin(s.__cam.a) * s.__cam.d, m.y + s.__cam.h, m.z - Math.cos(s.__cam.a) * s.__cam.d); c.lookAt(m.x, m.y + 1.05, m.z); c.fov = 50; c.updateProjectionMatrix(); s.viewmodel.root.visible = false; s.rc.render(); };
});
const setW = id => p.evaluate(id => { const room = window.__rift.session.transport.room; const bot = window.__bot; bot.nextPrimary = ['rifle','smg','shotgun','sniper'].includes(id) ? id : 'rifle'; room._applyLoadout(bot); bot.weapons.slot = id === 'pistol' ? 1 : id === 'knife' ? 2 : 0; bot.weapons.drawT = 0; }, id);
const ang = (a, d = 2.6, h = 1.3) => p.evaluate(([a, d, h]) => { window.__rift.session.__cam = { a, d, h }; }, [a, d, h]);
for (const w of ['rifle', 'smg', 'shotgun', 'sniper', 'pistol', 'knife']) {
  await setW(w);
  for (const [name, a] of [['front', 0], ['side', -Math.PI / 2], ['q', -Math.PI * 0.25]]) {
    await ang(a, 2.1, 1.35); await p.waitForTimeout(250);
    await p.screenshot({ path: `${out}/${w}-${name}.png` });
  }
}
await setW('rifle');
for (const [st, props] of [['crouch', { crouching: true }], ['sprint', { sprinting: true, vx: 0, vz: -9 }], ['air', { onGround: false, vy: 3 }], ['slide', { sliding: true, crouching: true, vz: -10 }]]) {
  await p.evaluate(props => { Object.assign(window.__bot.move, { crouching: false, sprinting: false, sliding: false, onGround: true, vx: 0, vz: 0 }, props); }, props);
  await ang(-Math.PI * 0.35, 2.6, 1.2); await p.waitForTimeout(400);
  await p.screenshot({ path: `${out}/state-${st}.png` });
}
// Death breakup sequence.
await p.evaluate(() => { Object.assign(window.__bot.move, { crouching: false, sprinting: false, sliding: false, onGround: true, vx: 0, vz: 0 }); });
await ang(-Math.PI * 0.3, 4, 1.6); await p.waitForTimeout(300);
await p.evaluate(() => { const s = window.__rift.session; const room = s.transport.room; const me = room.players.get(s.myId); Object.assign(me.move, { x: 0, z: 30 }); room._damage(window.__bot, me, 300, true, 'rifle', [0, 1.8, 22]); });
for (const t of [80, 350, 900, 2000]) { await p.waitForTimeout(t === 80 ? 80 : t - (t === 350 ? 80 : t === 900 ? 350 : 900)); await p.screenshot({ path: `${out}/death-${t}.png` }); }
console.log(errs.slice(0, 5));
await b.close();
