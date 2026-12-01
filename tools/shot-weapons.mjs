// Visual QA for every viewmodel weapon (hip + ADS) and a close third-person bot.
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv.find(a => a.startsWith('http')) || 'http://localhost:5173';
const out = 'artifacts/shots';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
page.on('console', m => { if (m.type() === 'error') logs.push(m.text()); });
await page.goto(url);
await page.evaluate(() => { window.__rift.settings.botCount = 1; return window.__rift.startSession('local'); });
await page.waitForFunction(() => window.__rift.session?.alive);
await page.evaluate(() => {
  const r = window.__rift; r.input.locked = true; document.getElementById('pause').classList.add('hidden'); r.session.setPaused(false);
  // Freeze bots for stable shots.
  const room = r.session.transport.room;
  for (const p of room.players.values()) if (p.isBot) p.alive = false, p.respawnAt = 1e9;
  const me = room.players.get(r.session.myId);
  Object.assign(me.move, { x: 0, y: 0, z: 25, vx: 0, vz: 0 });
  r.session.yaw = 0; r.session.pitch = 0;
});
await page.waitForTimeout(500);
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
const ids = only || ['rifle', 'smg', 'shotgun', 'sniper', 'burst', 'rocket', 'akimbo', 'katana'];
for (const id of ids) {
  await page.evaluate(id => {
    const s = window.__rift.session; const room = s.transport.room; const me = room.players.get(s.myId);
    me.nextPrimary = id; room._applyLoadout(me); me.weapons.drawT = 0;
  }, id);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/vm-${id}-hip.png` });
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${out}/vm-${id}-ads.png` });
  await page.mouse.up({ button: 'right' });
  // Mid-action frame (swing / launch / muzzle flash).
  await page.mouse.down();
  await page.waitForTimeout(110);
  await page.screenshot({ path: `${out}/vm-${id}-fire.png` });
  await page.mouse.up();
  await page.waitForTimeout(900);
}
for (const [slot, name] of [['Digit2', 'pistol'], ['Digit3', 'knife']]) {
  await page.keyboard.press(slot);
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/vm-${name}-hip.png` });
}
// Third-person: place a bot 4m in front, facing us, then 12m.
const tpIds = only || ['rifle', 'burst', 'rocket', 'akimbo', 'katana'];
for (const [dist, wid] of [[12, 'rifle'], ...tpIds.map(w => [4, w])]) {
  await page.evaluate(([dist, wid]) => {
    const s = window.__rift.session; const room = s.transport.room;
    const bot = [...room.players.values()].find(p => p.isBot);
    bot.nextPrimary = wid; room._applyLoadout(bot);
    bot.alive = true; bot.hp = 100; bot.brain.thinkT = 1e9;
    Object.assign(bot.move, { x: 0, y: 0, z: 25 - dist, vx: 0, vz: 0, yaw: Math.PI, pitch: 0 });
    bot.brain.aimYaw = Math.PI; bot.brain.aimPitch = 0; bot.brain.path = null;
    bot.isFrozen = true;
  }, [dist, wid]);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/tp-bot-${dist}m-${wid}.png` });
}
console.log(JSON.stringify(logs.slice(0, 10)));
await browser.close();
