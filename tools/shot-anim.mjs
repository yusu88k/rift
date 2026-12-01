// Frame strip of one weapon action (viewmodel), stepped with the virtual clock.
// Usage: node tools/shot-anim.mjs katana [frames=8] [stepMs=45]
import { chromium } from 'playwright';
import fs from 'node:fs';
const [id = 'katana', frames = '8', step = '45'] = process.argv.slice(2);
const out = 'artifacts/shots';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://localhost:5173');
await p.evaluate(() => { window.__rift.settings.botCount = 0; return window.__rift.startSession('local'); });
await p.waitForFunction(() => window.__rift.session?.alive);
await p.evaluate(id => {
  const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false);
  const s = r.session, room = s.transport.room, me = room.players.get(s.myId);
  me.nextPrimary = id; room._applyLoadout(me); s.pitch = 0.35;
}, id);
await p.waitForTimeout(900);
await p.mouse.down();
for (let i = 0; i < +frames; i++) {
  await p.waitForTimeout(+step);
  if (i === 1) await p.mouse.up();
  await p.screenshot({ path: `${out}/anim-${id}-${i}.png` });
}
console.log(errs);
await b.close();
