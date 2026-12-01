// Records the raw footage for the RIFT trailer: drives the real game with a
// "director" overlay (titles, captions, letterbox) and scripted cameras.
// Writes artifacts/trailer/raw.webm + segments.json (cut list for edit).
// Usage: node tools/trailer.mjs   (dev server must be running)
import { chromium } from 'playwright';
import fs from 'node:fs';
import { NavGrid } from '../src/shared/nav.js';
import { CollisionWorld } from '../src/shared/world.js';
import { getMap } from '../src/shared/maps.js';

const URL = 'http://localhost:5173';
const OUT = 'artifacts/trailer';
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const navs = {};
const navFor = id => (navs[id] ??= new NavGrid(new CollisionWorld(getMap(id))));

const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
// 1080p, captured through Chrome's own screencast (high-quality JPEG frames
// written straight to disk) instead of Playwright's low-bitrate recorder.
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await ctx.newPage();
fs.mkdirSync(`${OUT}/frames`, { recursive: true });
const frames = [];
const cdp = await ctx.newCDPSession(page);
cdp.on('Page.screencastFrame', f => {
  const n = frames.length;
  const file = `f${String(n).padStart(6, '0')}.jpg`;
  fs.writeFileSync(`${OUT}/frames/${file}`, Buffer.from(f.data, 'base64'));
  frames.push({ file, ts: f.metadata.timestamp });
  cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
const t0 = Date.now();
const errors = [];
page.on('pageerror', e => { errors.push(e.message); console.log('PAGEERROR', e.message, (e.stack || '').slice(0, 300)); });
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
const segs = [];
const mark = (name) => { const t = (Date.now() - t0) / 1000; segs.push({ name, t, epoch: Date.now() / 1000 }); console.log(name, t.toFixed(1)); };
const wait = ms => page.waitForTimeout(ms);

await page.goto(URL);
// Director overlay.
await page.addStyleTag({ content: `
  #tr { position: fixed; inset: 0; pointer-events: none; z-index: 200; font-family: 'Chakra Petch', sans-serif; color: #fff; }
  #tr .bars::before, #tr .bars::after { content: ''; position: absolute; left: 0; right: 0; height: 10vh; background: #000; transition: transform .7s cubic-bezier(.16,1,.3,1); }
  #tr .bars::before { top: 0; transform: translateY(-100%); } #tr .bars::after { bottom: 0; transform: translateY(100%); }
  #tr.cine .bars::before, #tr.cine .bars::after { transform: none; }
  #tr .black { position: absolute; inset: 0; background: #000; opacity: 0; transition: opacity .6s; }
  #tr.dark .black { opacity: 1; }
  #tr .title { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; opacity: 0; transition: opacity .5s; }
  #tr .title.on { opacity: 1; }
  #tr .title h1 { margin: 0; font-size: 23vh; line-height: .85; letter-spacing: -0.02em; text-shadow: 0 10px 0 rgba(0,0,0,.35); }
  #tr .title h1 span { color: #ff7a2f; }
  #tr .title.on h1 { animation: trIn 1s cubic-bezier(.16,1,.3,1) both; }
  #tr .title p { margin: 18px 0 0; font-size: 3.6vh; letter-spacing: .4em; color: #2ee6d6; text-transform: uppercase; }
  #tr .title.on p { animation: trIn 1s .25s cubic-bezier(.16,1,.3,1) both; }
  #tr .title small { display: block; margin-top: 28px; font-family: Inter, sans-serif; font-size: 2.8vh; color: rgba(255,255,255,.75); letter-spacing: .05em; }
  #tr .title.on small { animation: trIn 1s .5s cubic-bezier(.16,1,.3,1) both; }
  @keyframes trIn { from { opacity: 0; transform: translateY(30px) scale(.96); filter: blur(6px); } }
  #tr .cap { position: absolute; left: 6vw; bottom: 15vh; display: flex; flex-direction: column; gap: 6px; }
  #tr .cap b { font-size: 7.5vh; line-height: 1; text-transform: uppercase; letter-spacing: .02em; text-shadow: 0 4px 0 rgba(0,0,0,.45); animation: capIn .6s cubic-bezier(.16,1,.3,1) both; }
  #tr .cap i { font-style: normal; font-size: 3vh; letter-spacing: .25em; color: #ff7a2f; text-transform: uppercase; animation: capIn .6s .12s cubic-bezier(.16,1,.3,1) both; }
  #tr .cap::before { content: ''; width: 90px; height: 6px; background: #2ee6d6; animation: barIn .5s cubic-bezier(.16,1,.3,1) both; transform-origin: left; }
  @keyframes capIn { from { opacity: 0; transform: translateX(-40px); } }
  @keyframes barIn { from { transform: scaleX(0); } }
` });
await page.evaluate(() => {
  const d = document.createElement('div');
  d.id = 'tr';
  d.innerHTML = '<div class="bars"></div><div class="black"></div><div class="title"></div><div class="cap"></div>';
  document.body.appendChild(d);
  window.__tr = {
    cine(on) { d.classList.toggle('cine', on); },
    dark(on) { d.classList.toggle('dark', on); },
    title(h, p = '', s = '') { const t = d.querySelector('.title'); t.innerHTML = h ? `<h1>${h}</h1><p>${p}</p>${s ? `<small>${s}</small>` : ''}` : ''; t.classList.toggle('on', !!h); },
    cap(b, i = '') { d.querySelector('.cap').innerHTML = b ? `<b>${b}</b><i>${i}</i>` : ''; },
  };
});
const tr = (fn, ...args) => page.evaluate(([fn, args]) => window.__tr[fn](...args), [fn, args]);
const hud = on => page.evaluate(on => { document.getElementById('hud').style.visibility = on ? '' : 'hidden'; }, on);

async function startLocal(opts) {
  await page.evaluate(o => {
    const r = window.__rift;
    // Automation: no real pointer lock (it can lock+unlock headless and pause the room).
    r.input.lock = async () => { r.input.locked = true; return true; };
    r.input.onLockChange = null;
    Object.assign(r.settings, { botCount: o.bots ?? 5, botSkill: o.skill || 'normal', map: o.map || 'foundry', mode: o.mode || 'ffa', aimAssist: false, showFps: false });
    return r.startSession('local', { tutorial: !!o.tutorial });
  }, opts);
  // Unpause before waiting: headless pointer-lock can fail and pause the offline room.
  await page.evaluate(() => { const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session?.setPaused(false); });
  try { await page.waitForFunction(() => window.__rift.session?.alive, null, { timeout: 15000 }); }
  catch (e) {
    console.log('STATE', await page.evaluate(() => { const s = window.__rift.session; return JSON.stringify({ has: !!s, my: s?.myId, alive: s?.alive, paused: s?.paused, snaps: s?.stats?.snaps, err: document.getElementById('menu-error').textContent, loading: !document.getElementById('loading').classList.contains('hidden'), menuHidden: document.getElementById('menu').classList.contains('hidden') }); }));
    throw e;
  }
  await page.evaluate(() => { const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false); });
}
const endSession = () => page.evaluate(() => window.__rift.endSession());

// Camera override helper: fn(t, session) returns {pos:[x,y,z], look:[x,y,z], fov}.
async function cinematic(src) {
  await page.evaluate(src => {
    const s = window.__rift.session;
    const f = new Function('t', 's', src);
    const base = s.constructor.prototype.frame;
    let t = 0;
    s.frame = dt => {
      t += dt; base.call(s, dt);
      const c = s.rc.camera, r = f(t, s);
      c.position.set(...r.pos); c.lookAt(...r.look); c.fov = r.fov || 55; c.updateProjectionMatrix();
      s.viewmodel.root.visible = false; s.rc.render();
    };
  }, src);
}

// Input-driven autoplayer (as in tools/playtest.mjs) with sprint/slide flair.
async function autoplay(seconds, { slideEvery = 2.5 } = {}) {
  let path = null, pathT = 0, lastSlide = 0;
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    const st = await page.evaluate(() => {
      const s = window.__rift.session; const eye = s.rc.camera.position;
      let best = null, bd = 1e9;
      for (const r of s.remotes.values()) {
        if (!r.alive || !r.pose || r.ally) continue;
        const d = Math.hypot(r.pose.x - eye.x, r.pose.z - eye.z);
        if (r.visible && d < bd) { bd = d; best = r; }
      }
      const any = [...s.remotes.values()].filter(r => r.alive && r.pose && !r.ally).map(r => ({ x: r.pose.x, y: r.pose.y, z: r.pose.z }));
      return { map: s.map.id, alive: s.alive, me: { x: s.move.x, y: s.move.y, z: s.move.z }, eye: eye.toArray(), recoil: [s.weapons.recoilP, s.weapons.recoilY],
        t: best ? { x: best.pose.x, y: best.pose.y, z: best.pose.z, vx: best.pose.vx, vz: best.pose.vz, d: bd } : null, any: any[0] };
    });
    if (!st.alive) { await wait(100); continue; }
    if (st.t) {
      const [ex, ey, ez] = st.eye;
      const tx = st.t.x + st.t.vx * 0.03, tz = st.t.z + st.t.vz * 0.03;
      const yaw = Math.atan2(-(tx - ex), -(tz - ez));
      const pitch = Math.atan2(st.t.y + 1.2 - ey, Math.hypot(tx - ex, tz - ez)) - st.recoil[0];
      await page.evaluate(([yaw, pitch, ads]) => { const s = window.__rift.session; const k = 0.35; const d = yaw - s.yaw; s.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * k; s.pitch += (pitch - s.pitch) * k; window.__rift.input.mouse.left = true; window.__rift.input.mouse.right = ads; }, [yaw - st.recoil[1], pitch, st.t.d > 14]);
      await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
      await page.keyboard.down(Math.floor(Date.now() / 700) % 2 ? 'KeyA' : 'KeyD');
    } else {
      await page.evaluate(() => { window.__rift.input.mouse.left = false; window.__rift.input.mouse.right = false; });
      await page.keyboard.up('KeyA'); await page.keyboard.up('KeyD');
      if (st.any) {
        if (!path || Date.now() - pathT > 700) { path = navFor(st.map).findPath(st.me, st.any); pathT = Date.now(); }
        while (path && path.length && Math.hypot(path[0].x - st.me.x, path[0].z - st.me.z) < 0.9) path.shift();
        const wp = path?.[Math.min(3, path.length - 1)];
        if (wp) {
          const yaw = Math.atan2(-(wp.x - st.me.x), -(wp.z - st.me.z));
          await page.evaluate(yaw => { const s = window.__rift.session; s.yaw += Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw)) * 0.4; s.pitch *= 0.8; }, yaw);
          await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
          if (path[0]?.type === 2) await page.keyboard.press('Space');
          if (Date.now() - lastSlide > slideEvery * 1000 && path.length > 6) { lastSlide = Date.now(); await page.keyboard.press('KeyC'); await wait(120); await page.keyboard.press('Space'); }
        }
      }
    }
    await wait(28);
  }
  for (const k of ['KeyW', 'KeyA', 'KeyD', 'ShiftLeft']) await page.keyboard.up(k);
  await page.evaluate(() => { window.__rift.input.mouse.left = false; window.__rift.input.mouse.right = false; });
}

// ======================================================= SHOTS
// 1. Logo over the lobby backdrop.
await page.evaluate(() => { document.getElementById('menu').style.visibility = 'hidden'; });
await tr('dark', true);
await wait(1200);
mark('intro');
await tr('cine', true);
await tr('dark', false);
await wait(700);
await tr('title', 'RIFT<span>/</span>', 'Hızlı · Bloklu · Acımasız', 'Tarayıcıda arena FPS');
await wait(3800);
await tr('title', '');
await wait(600);
mark('intro_end');

// 2. Lobby tour.
await tr('cine', false);
await page.evaluate(() => { document.getElementById('menu').style.visibility = ''; });
mark('lobby');
await tr('cap', 'Lobi', 'Mod seç · haritanı seç');
await wait(2200);
await page.click('[data-tab="arsenal"]');
await tr('cap', 'Cephanelik', '4 ana silah · tabanca · bıçak · bomba');
await wait(2600);
await page.click('[data-tab="rooms"]');
await tr('cap', 'Özel odalar', 'Kodla arkadaşını çağır · botları sen seç');
await wait(2200);
await page.click('[data-tab="play"]');
await tr('cap', '');
mark('lobby_end');

// 3. Tutorial.
await startLocal({ tutorial: true, map: 'foundry' });
mark('tutorial');
await tr('cap', 'Eğitim', 'Adım adım öğren');
await page.evaluate(() => { window.__rift.input.dx = 240; });
for (let i = 0; i < 20; i++) { await page.evaluate(() => { window.__rift.input.dx += 60; }); await wait(60); }
await page.keyboard.down('KeyW'); await wait(1600); await page.keyboard.down('ShiftLeft'); await wait(2200);
await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
await tr('cap', '');
mark('tutorial_end');
await endSession();

// 4. FFA action on FOUNDRY.
await startLocal({ mode: 'ffa', map: 'foundry', bots: 7, skill: 'normal' });
mark('ffa');
await tr('cap', 'Herkes tek', 'FOUNDRY');
await autoplay(4);
await tr('cap', '');
await autoplay(10);
mark('ffa_end');

// 5. Movement: jump pad + slide jump (scripted).
mark('move');
await tr('cap', 'Koş · kay · uç', 'Shift · C · Space · jump pad');
await page.evaluate(() => {
  const s = window.__rift.session; const room = s.transport.room; const me = room.players.get(s.myId);
  const pad = s.map.jumpPads[1];
  Object.assign(me.move, { x: pad.x - 9, y: 0, z: pad.z, vx: 0, vy: 0, vz: 0 }); me.hp = 100; me.spawnProtect = 3;
  s.yaw = -Math.PI / 2; s.pitch = 0.05;
});
await wait(150);
await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
await wait(900);
await wait(1600);
await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
await page.evaluate(() => { const s = window.__rift.session; s.yaw = Math.PI / 2; });
await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft'); await wait(700);
await page.keyboard.press('KeyC'); await wait(250); await page.keyboard.down('Space'); await wait(1400); await page.keyboard.up('Space');
await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
await tr('cap', '');
mark('move_end');

// 6. Grenade.
mark('nade');
await page.evaluate(() => {
  const s = window.__rift.session; const room = s.transport.room; const me = room.players.get(s.myId);
  Object.assign(me.move, { x: -6, y: 0, z: 25, vx: 0, vz: 0 }); me.hp = 100; me.weapons.nadeCd = 0; me.spawnProtect = 3;
  s.yaw = 0.15; s.pitch = 0.18;
});
await tr('cap', 'El bombası', 'G · sek · patlat');
await wait(400);
await page.keyboard.down('KeyG'); await wait(80); await page.keyboard.up('KeyG');
await wait(2900);
await tr('cap', '');
mark('nade_end');
await endSession();

// 7. DOCKS flyover.
await startLocal({ mode: 'ffa', map: 'docks', bots: 6 });
await hud(false);
await tr('cine', true);
await cinematic('const a = t * 0.18 + 0.6; return { pos: [Math.cos(a) * 44, 20 - t * 0.8, Math.sin(a) * 40], look: [0, 1, 0], fov: 50 };');
mark('docks');
await tr('cap', 'DOCKS', 'Kanal · konteynerler · vinç kulesi');
await wait(5200);
await tr('cap', '');
mark('docks_end');
await endSession();
await hud(true);
await tr('cine', false);

// 8. Character showcase + block death.
await startLocal({ mode: 'ffa', map: 'foundry', bots: 1 });
await hud(false);
await tr('cine', true);
await page.evaluate(() => {
  const s = window.__rift.session; const room = s.transport.room;
  const bot = [...room.players.values()].find(q => q.isBot);
  bot.isFrozen = true; bot.spawnProtect = 0; bot.nextPrimary = 'rifle'; room._applyLoadout(bot);
  Object.assign(bot.move, { x: 0, y: 0, z: 22, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: true });
  window.__bot = bot;
  const me = room.players.get(s.myId); Object.assign(me.move, { x: 0, y: 0, z: 34 }); me.spawnProtect = 99;
});
await cinematic('const b = window.__bot.move; const a = -0.4 + t * 0.35; return { pos: [b.x + Math.sin(a) * 3.2, b.y + 1.5 + Math.sin(t) * 0.1, b.z - Math.cos(a) * 3.2], look: [b.x, b.y + 1.15, b.z], fov: 45 };');
mark('char');
await tr('cap', 'Karakterler', 'IK kollar · silahı tam tutar');
const poses = [{}, { sprinting: true, vz: -9 }, { crouching: true }, { sliding: true, crouching: true, vz: -11 }, { onGround: false, vy: 3 }];
for (const p of poses) {
  await page.evaluate(p => Object.assign(window.__bot.move, { sprinting: false, crouching: false, sliding: false, onGround: true, vx: 0, vz: 0 }, p), p);
  await wait(1000);
}
await page.evaluate(() => Object.assign(window.__bot.move, { sprinting: false, crouching: false, sliding: false, onGround: true, vx: 0, vz: 0 }));
await tr('cap', 'Bloklara ayrılan ölüm', '');
await wait(500);
await page.evaluate(() => { const s = window.__rift.session; const room = s.transport.room; const me = room.players.get(s.myId); room._damage(window.__bot, me, 300, true, 'sniper', [0, 1.8, 22]); });
await wait(2600);
await tr('cap', '');
mark('char_end');
await endSession();
await hud(true);
await tr('cine', false);

// 9. TDM.
await startLocal({ mode: 'tdm', map: 'docks', bots: 7, skill: 'normal' });
mark('tdm');
await tr('cap', 'Takım savaşı', 'Kırmızı vs Mavi');
await autoplay(3);
await tr('cap', '');
await autoplay(6);
mark('tdm_end');
await endSession();

// 10. Gun Game.
await startLocal({ mode: 'gungame', map: 'foundry', bots: 5, skill: 'easy' });
mark('gg');
await tr('cap', 'Gun Game', 'Her kill · yeni silah');
await autoplay(3);
await tr('cap', '');
await autoplay(6);
mark('gg_end');
await endSession();

// 11. Outro.
await page.evaluate(() => { document.getElementById('menu').style.visibility = 'hidden'; });
await tr('cine', true);
mark('outro');
await tr('title', 'RIFT<span>/</span>', '3 mod · 2 harita · botlar · online', 'npm run dev  →  localhost:5173');
await wait(4500);
await tr('dark', true);
await wait(900);
mark('outro_end');

await cdp.send('Page.stopScreencast').catch(() => {});
await page.close();
await ctx.close();
fs.writeFileSync(`${OUT}/frames.json`, JSON.stringify(frames));
fs.writeFileSync(`${OUT}/segments.json`, JSON.stringify(segs, null, 1));
console.log('frames', frames.length, 'avg fps', (frames.length / (frames.at(-1).ts - frames[0].ts)).toFixed(1));
console.log(JSON.stringify({ segs: segs.length, errors: errors.slice(0, 5) }));
await browser.close();
