// Regression: the map drawn in a match must be the map the server simulates,
// whatever the lobby backdrop was showing (bug: saw CITADEL, collided with FOUNDRY).
import { chromium } from 'playwright';
const b = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
const errors = []; p.on('pageerror', e => errors.push(e.message));
await p.goto('http://localhost:5173');
const results = [];
for (const [lobby, play] of [['citadel', 'foundry'], ['skyline', 'foundry'], ['foundry', 'outpost'], ['docks', 'docks']]) {
  await p.evaluate(m => { window.__rift.settings.map = m; }, lobby);
  await p.waitForFunction(m => window.__rift.shownMapId === m, lobby, { timeout: 5000 });
  await p.evaluate(m => { window.__rift.settings.map = m; return window.__rift.startSession('local'); }, play);
  await p.waitForFunction(() => window.__rift.session?.alive);
  await p.waitForTimeout(300);
  const r = await p.evaluate(() => ({ shown: window.__rift.shownMapId, sim: window.__rift.session.map.id, room: window.__rift.session.transport.room.mapId }));
  results.push({ lobby, ...r, ok: r.shown === r.sim && r.sim === r.room });
  await p.evaluate(() => window.__rift.endSession());
}
const ok = results.every(r => r.ok) && errors.length === 0;
console.log(JSON.stringify({ ok, results, errors }));
await b.close();
process.exit(ok ? 0 : 1);
