// End-to-end: buy in the locker, register, log in from a second "device",
// try to inject coins (must be rejected), then the equipped look reaches the
// server room. Needs the dev server (npm run dev). Usage: node tools/account-test.mjs
import { chromium } from 'playwright';

const url = process.argv.find(a => a.startsWith('http')) || 'http://localhost:5173';
const name = `T${Date.now().toString(36).slice(-7)}`;
const pass = 'test-pass-123';
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const errors = [];
const res = {};
async function device() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(url);
  await p.waitForTimeout(800);
  return { ctx, p };
}
const coins = p => p.evaluate(() => window.__rift.profile.data.coins);

// Device A: buy a cap as a guest.
const A = await device();
res.startCoins = await coins(A.p);
await A.p.click('.tabs [data-tab="locker"]');
await A.p.click('#locker-cats [data-cat="hat"]');
await A.p.click('#locker-grid [data-id="cap"]');
await A.p.click('#locker-buy');
res.afterBuy = await coins(A.p);
res.hatEquipped = await A.p.evaluate(() => window.__rift.profile.data.hat);
// Register.
await A.p.click('#btn-account');
await A.p.click('#acc-mode [data-m="register"]');
await A.p.fill('#acc-name', name);
await A.p.fill('#acc-pass', pass);
await A.p.click('#acc-submit');
await A.p.waitForFunction(() => document.getElementById('acc-state').textContent.includes('●'), null, { timeout: 8000 });
res.registered = await A.p.textContent('#acc-state');

// Device B: log in, progress arrives.
const B = await device();
await B.p.click('#btn-account');
await B.p.fill('#acc-name', name);
await B.p.fill('#acc-pass', 'wrong-pass-1');
await B.p.click('#acc-submit');
await B.p.waitForFunction(() => document.getElementById('acc-error').textContent.length > 0, null, { timeout: 8000 });
res.wrongPassError = await B.p.textContent('#acc-error');
await B.p.fill('#acc-pass', pass);
await B.p.click('#acc-submit');
await B.p.waitForFunction(() => document.getElementById('acc-state').textContent.includes('●'), null, { timeout: 8000 });
res.deviceB = await B.p.evaluate(() => ({ coins: window.__rift.profile.data.coins, hat: window.__rift.profile.data.hat, owned: window.__rift.profile.data.owned.hat }));

// Cheat attempt on B: add a fortune locally -> server rejects, value restored.
await B.p.evaluate(() => window.__rift.profile.addCoins(999999));
await B.p.waitForTimeout(2500);
res.afterCheat = await coins(B.p);

// Equipped look reaches the server room in a match.
await B.p.evaluate(() => { window.__rift.settings.botCount = 0; return window.__rift.startSession('local'); });
await B.p.waitForFunction(() => window.__rift.session?.alive);
res.roomCos = await B.p.evaluate(() => { const s = window.__rift.session; return s.transport.room.players.get(s.myId).cos; });
res.profileCos = await B.p.evaluate(() => window.__rift.profile.cos);

res.ok = res.afterBuy === res.startCoins - 100 && res.hatEquipped === 'cap' && res.deviceB.coins === res.afterBuy &&
  res.deviceB.hat === 'cap' && /yanlış/.test(res.wrongPassError) && res.afterCheat === res.afterBuy &&
  JSON.stringify(res.roomCos) === JSON.stringify(res.profileCos) && errors.length === 0;
console.log(JSON.stringify({ ...res, errors }, null, 1));
await browser.close();
process.exit(res.ok ? 0 : 1);
