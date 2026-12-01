// Soak test: a long offline match with many bots using every weapon while the
// local player is driven by the bot brain (autopilot). Watches for errors,
// GPU memory growth (leaks) and frame rate.
// Usage: node tools/soak.mjs [--seconds=90] [--map=skyline] [--mode=koth]
import { chromium } from 'playwright';

const arg = (k, d) => (process.argv.find(a => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=')[1];
const secs = Number(arg('seconds', 90)), map = arg('map', 'rotation'), mode = arg('mode', 'koth');
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:5173');
await page.evaluate(([m, mode]) => { const r = window.__rift; r.settings.map = m; r.settings.mode = mode; r.settings.botCount = 9; return r.startSession('local'); }, [map, mode]);
await page.waitForFunction(() => window.__rift.session?.alive);
await page.evaluate(async () => {
  const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false);
  const s = r.session, room = s.transport.room;
  const { createBrain, botThink } = await import('/src/shared/bot.js');
  const ids = ['rifle', 'smg', 'shotgun', 'sniper', 'burst', 'rocket', 'akimbo', 'katana'];
  let i = 0;
  for (const p of room.players.values()) { p.nextPrimary = ids[i++ % ids.length]; }
  // Drive the local player with the same bot brain (keeps it moving/fighting).
  const brain = createBrain('normal', Math.random);
  s.autopilot = dt => { const me = room.players.get(s.myId); return me?.alive ? botThink(me, brain, room, dt) : null; };
  window.__soak = { kills: 0, rkt: 0, maps: new Set() };
});
const samples = [];
const t0 = Date.now();
while (Date.now() - t0 < secs * 1000) {
  await page.waitForTimeout(10000);
  samples.push(await page.evaluate(() => {
    const s = window.__rift.session, info = s.rc.renderer.info;
    return { t: Math.round(performance.now() / 1000), fps: s.fps, geo: info.memory.geometries, tex: info.memory.textures, calls: info.render.calls, map: s.map.id, corpses: s.corpses.length, rockets: s.rockets.size + s.localRockets.length, score: s.scores.teamScore?.join(':') };
  }));
}
const g = samples.map(s => s.geo);
const res = { samples, errors: errors.slice(0, 10), geoGrowth: g[g.length - 1] - g[1] };
res.ok = errors.length === 0 && res.geoGrowth < 60 && Math.min(...samples.map(s => s.fps)) >= 30;
console.log(JSON.stringify(res, null, 1));
await browser.close();
process.exit(res.ok ? 0 : 1);
