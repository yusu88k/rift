import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AccountStore, sanitizeProfile, plausible, freshProfile, rateLimiter } from '../server/accounts.js';

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rift-acc-')), 'accounts.json');

test('register, login, wrong password, duplicate name, token auth, logout', async () => {
  const file = tmpFile();
  const st = new AccountStore(file);
  const r = await st.register('Kaya_01', 'gizli123');
  assert.ok(r.token && r.token.length === 64, 'token issued');
  assert.equal(r.profile.coins, 150);
  assert.match((await st.register('kaya_01', 'baska123')).error, /alınmış/, 'names are case-insensitive unique');
  assert.match((await st.register('ab', 'gizli123')).error, /3-16/);
  assert.match((await st.register('<script>', 'gizli123')).error, /3-16/);
  assert.match((await st.register('Bora', '123')).error, /6-72/);
  assert.match((await st.login('Kaya_01', 'yanlis99')).error, /yanlış/);
  assert.match((await st.login('yokboyle', 'gizli123')).error, /yanlış/, 'same message for unknown users');
  const l = await st.login('KAYA_01', 'gizli123');
  assert.ok(l.token && l.token !== r.token);
  assert.equal(st.userFor(l.token).name, 'Kaya_01');
  assert.equal(st.userFor('f'.repeat(64)), null);
  st.logout(l.token);
  assert.equal(st.userFor(l.token), null);
  // Stored data never contains the password or raw tokens.
  st.flush();
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes('gizli123'));
  assert.ok(!raw.includes(r.token));
  // Reload from disk.
  const st2 = new AccountStore(file);
  assert.equal(st2.userFor(r.token).name, 'Kaya_01');
});

test('profile saves: plausible progress accepted, injected coins/items rejected', async () => {
  const st = new AccountStore(tmpFile());
  const { token, profile } = await st.register('Deniz', 'sifre123');
  // A normal match: some XP and coins.
  const ok = st.saveProfile(token, { ...profile, xp: 400, coins: profile.coins + 60, kills: 8 });
  assert.ok(!ok.error, ok.error);
  assert.equal(ok.profile.coins, 210);
  // Cheating: a million coins.
  const bad = st.saveProfile(token, { ...ok.profile, coins: 1e6 });
  assert.match(bad.error, /kredi/);
  assert.equal(bad.profile.coins, 210, 'server keeps its copy');
  // Buying something you can afford (outfit 'desert' = 300 > 210): rejected.
  const p = structuredClone(ok.profile);
  p.owned.outfit.push('desert');
  assert.match(st.saveProfile(token, p).error, /kredi/);
  // Affordable purchase with the price deducted: accepted.
  const p2 = structuredClone(ok.profile);
  p2.owned.hat.push('cap'); p2.coins -= 100; p2.hat = 'cap';
  const bought = st.saveProfile(token, p2);
  assert.ok(!bought.error, bought.error);
  assert.deepEqual(bought.profile.owned.hat, ['auto', 'cap']);
  // Level-locked camo cannot be "bought".
  const p3 = structuredClone(bought.profile); p3.owned.camo.push('gold');
  assert.match(st.saveProfile(token, p3).error, /bedava/);
  // XP jump of 50 levels in one save.
  assert.match(st.saveProfile(token, { ...bought.profile, level: 51 }).error, /XP/);
  assert.equal(st.saveProfile('x'.repeat(64), bought.profile).auth, false);
});

test('sanitizer drops unknown fields/ids and fixes types', () => {
  const s = sanitizeProfile({ coins: -5, level: 'x', owned: { outfit: ['gold', 'nope', 7], hat: 'cap' }, outfit: 'nope', evil: '<img>' });
  assert.equal(s.coins, 0);
  assert.equal(s.level, 1);
  assert.deepEqual(s.owned.outfit, ['std', 'gold']);
  assert.deepEqual(s.owned.hat, ['auto']);
  assert.equal(s.outfit, 'std');
  assert.equal(s.evil, undefined);
  assert.equal(plausible(freshProfile(), freshProfile(), 0), null);
});

test('rate limiter blocks after the limit within the window', () => {
  const lim = rateLimiter(3, 60000);
  assert.deepEqual([1, 2, 3, 4].map(() => lim('ip')), [true, true, true, false]);
  assert.equal(lim('other'), true);
});
