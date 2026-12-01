import test from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom, GUNGAME_LADDER } from '../src/shared/room.js';

test('TDM: balanced teams, no friendly fire, team score and win', () => {
  const room = new GameRoom({ isPublic: false, targetPlayers: 8, mode: 'tdm', mapId: 'foundry', seed: 5 });
  room.addClient('h', { name: 'H' }, () => {});
  const ps = [...room.players.values()];
  const n = [0, 0];
  for (const p of ps) n[p.team]++;
  assert.ok(Math.abs(n[0] - n[1]) <= 1, `teams ${n}`);
  const [a, b] = ps.filter(p => p.team === 0);
  const enemy = ps.find(p => p.team === 1);
  for (const p of ps) p.spawnProtect = 0;
  room._damage(b, a, 50, false, 'rifle', null);
  assert.equal(b.hp, 100, 'friendly fire blocked');
  room._damage(enemy, a, 200, false, 'rifle', null);
  assert.equal(enemy.alive, false);
  assert.equal(room.teamScore[0], 1);
  room.teamScore[0] = room.killLimit - 1;
  const e2 = ps.find(p => p.team === 1 && p.alive);
  e2.spawnProtect = 0;
  room._damage(e2, a, 200, false, 'rifle', null);
  assert.equal(room.matchState, 'ended');
});

test('Gun Game: kills climb the ladder, knife kill demotes, final knife kill wins', () => {
  const room = new GameRoom({ isPublic: false, targetPlayers: 0, mode: 'gungame', mapId: 'foundry' });
  room.addClient('a', { name: 'A' }, () => {});
  room.addClient('b', { name: 'B' }, () => {});
  const A = room.players.get('p_a'), B = room.players.get('p_b');
  assert.deepEqual(A.weapons.loadout, [GUNGAME_LADDER[0], 'knife']);
  const kill = (k, v, w) => { v.alive = true; v.hp = 100; v.spawnProtect = 0; room._damage(v, k, 999, false, w, null); };
  kill(A, B, 'pistol');
  assert.equal(A.ggLevel, 1);
  assert.equal(A.weapons.loadout[0], GUNGAME_LADDER[1]);
  B.ggLevel = 3;
  kill(A, B, 'knife');
  assert.equal(B.ggLevel, 2, 'knife kill demotes');
  A.ggLevel = GUNGAME_LADDER.length - 1;
  room._applyLoadout(A);
  assert.deepEqual(A.weapons.loadout, ['knife']);
  kill(A, B, 'knife');
  assert.equal(room.matchState, 'ended');
});

test('bots never target teammates in TDM', () => {
  const room = new GameRoom({ isPublic: false, targetPlayers: 6, mode: 'tdm', mapId: 'docks', seed: 9, botSkill: 'hard' });
  const events = [];
  room.addClient('spy', { name: 'Spy' }, (t, d) => { if (t === 'snap') events.push(...d.ev); });
  for (let i = 0; i < 60 * 40; i++) room.update(1 / 60);
  const team = id => room.players.get(id)?.team;
  const hits = events.filter(e => e.e === 'hit' && e.a && e.a !== e.v);
  assert.ok(hits.length > 5, `hits ${hits.length}`);
  assert.equal(hits.filter(e => team(e.a) === team(e.v)).length, 0);
});

test('KOTH: lone team in the zone scores 1/s, contested scores nothing, zone moves every 60 s', async () => {
  const { GameRoom, HILL } = await import('../src/shared/room.js');
  const room = new GameRoom({ isPublic: false, targetPlayers: 0, mapId: 'foundry', mode: 'koth', seed: 1 });
  const a = room.addClient('a', { name: 'A' }, () => {});
  const b = room.addClient('b', { name: 'B' }, () => {});
  assert.notEqual(a.team, b.team);
  const h = room.hillPos();
  const place = (p, x, z) => Object.assign(p.move, { x, y: h.y, z, vx: 0, vy: 0, vz: 0, onGround: true });
  place(a, h.x, h.z);
  place(b, h.x + 30, h.z + 30);
  for (let i = 0; i < 60 * 5; i++) room.update(1 / 60);
  assert.equal(room.teamScore[a.team], 5);
  assert.equal(room.teamScore[b.team], 0);
  place(b, h.x + 1, h.z);          // contest
  for (let i = 0; i < 60 * 5; i++) room.update(1 / 60);
  assert.equal(room.teamScore[a.team], 5);
  assert.equal(room.hillOwner, 2);
  for (let i = 0; i < 60 * (HILL.moveEvery - 9); i++) room.update(1 / 60);
  assert.equal(room.hillIdx, 1);
  // Kills do not add team score in KOTH.
  const before = [...room.teamScore];
  room._kill(b, a, 'rifle', false);
  assert.deepEqual(room.teamScore, before);
});
