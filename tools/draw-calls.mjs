// Draw calls / triangles of the world pass with 9 characters lined up in view.
import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = []; p.on('pageerror', e => errors.push(e.message));
await p.goto('http://localhost:5173');
await p.evaluate(() => { const r = window.__rift; r.settings.map = 'foundry'; r.settings.botCount = 9; return r.startSession('local'); });
await p.waitForFunction(() => window.__rift.session?.alive);
const res = await p.evaluate(async () => {
  const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false);
  const s = r.session, R = s.rc.renderer, room = s.transport.room;
  let i = 0; for (const pl of room.players.values()) if (pl.isBot) { pl.isFrozen = true; pl.alive = true; pl.spawnProtect = 0; Object.assign(pl.move, { x: -8 + (i++) * 2, y: 0, z: 22, vx: 0, vz: 0, yaw: Math.PI }); }
  const me = room.players.get(s.myId); Object.assign(me.move, { x: 0, y: 0, z: 28 }); s.yaw = 0; s.pitch = -0.05;
  await new Promise(res => setTimeout(res, 800));
  R.info.autoReset = false; R.info.reset();
  R.render(s.rc.scene, s.rc.camera);
  const out = { calls: R.info.render.calls, tris: R.info.render.triangles };
  R.info.autoReset = true;
  let meshes = 0; for (const x of s.remotes.values()) x.char.root.traverse(o => { if (o.isMesh && o.visible) meshes++; });
  return { ...out, visibleCharMeshes: meshes, remotes: s.remotes.size };
});
await p.screenshot({ path: 'artifacts/shots/draw-calls.png' });
console.log(JSON.stringify({ ...res, errors }));
await b.close();
