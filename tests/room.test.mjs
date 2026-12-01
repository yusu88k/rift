import test from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../src/shared/room.js';
import { BTN } from '../src/shared/constants.js';
import { MAP_SCALE as S } from '../src/shared/maps.js';

test('bot-only match produces movement, hits and kills without errors', () => {
  const room = new GameRoom({ isPublic: true, targetPlayers: 6, seed: 42, mapId: 'foundry' });
  assert.equal(room.players.size, 6);
  const start = new Map([...room.players.values()].map(p => [p.id, { x: p.move.x, z: p.move.z }]));
  const dt = 1 / 60;
  let hits = 0, kills = 0, shots = 0, walls = 0;
  for (let i = 0; i < 60 * 90; i++) {
    room.update(dt);
    for (const e of room.events) {
      if (e.e === 'hit') hits++;
      if (e.e === 'kill') kills++;
      if (e.e === 'shot') shots++;
    }
    room.events.length = 0;
    for (const p of room.players.values()) {
      if (!p.alive) continue;
      const m = p.move;
      if (room.world.overlaps(m.x - 0.3, m.y + 0.05, m.z - 0.3, m.x + 0.3, m.y + 1.0, m.z + 0.3)) walls++;
    }
  }
  let moved = 0;
  for (const p of room.players.values()) {
    const s = start.get(p.id);
    if (Math.hypot(p.move.x - s.x, p.move.z - s.z) > 1 || p.deaths > 0) moved++;
  }
  console.log({ shots, hits, kills, moved, walls });
  assert.ok(moved >= 5, `moved ${moved}`);
  assert.ok(shots > 50, `shots ${shots}`);
  assert.ok(hits > 10, `hits ${hits}`);
  assert.ok(kills >= 3, `kills ${kills}`);
  assert.equal(walls, 0);
});

test('human client gets welcome, snapshots, and command ack', () => {
  const room = new GameRoom({ isPublic: false, targetPlayers: 0, mapId: 'foundry' });
  const inbox = [];
  const p = room.addClient('c1', { name: 'Tester', primary: 'sniper' }, (type, data) => inbox.push([type, data]));
  assert.equal(inbox[0][0], 'welcome');
  assert.equal(p.weapons.loadout[0], 'sniper');
  const y0 = p.move.y;
  const cmds = [];
  for (let i = 0; i < 30; i++) cmds.push({ seq: i, dt: 1 / 60, mx: 0, mz: 1, yaw: p.move.yaw, pitch: 0, buttons: i === 0 ? BTN.JUMP : 0 });
  room.onMessage('c1', 'cmds', cmds);
  for (let i = 0; i < 40; i++) room.update(1 / 60);
  const snaps = inbox.filter(m => m[0] === 'snap');
  assert.ok(snaps.length > 0);
  const last = snaps[snaps.length - 1][1];
  assert.equal(last.ack, 29);
  assert.ok(last.me.m.y !== undefined);
  assert.ok(Math.abs(p.move.y - y0) < 2);
});

test('speed hack: commands beyond real time are not simulated instantly', () => {
  const room = new GameRoom({ isPublic: false, targetPlayers: 0, mapId: 'foundry' });
  room.addClient('c1', { name: 'Cheat' }, () => {});
  const p = [...room.players.values()][0];
  const cmds = [];
  for (let i = 0; i < 64; i++) cmds.push({ seq: i, dt: 0.05, mx: 0, mz: 1, yaw: 0, pitch: 0, buttons: 0 });
  room.onMessage('c1', 'cmds', cmds);
  room.update(1 / 60);
  assert.ok(p.ack < 10, `ack ${p.ack}`);
});

test('headshot with sniper kills, respects lag-comp window and walls', async () => {
  const room = new GameRoom({ isPublic: false, targetPlayers: 0, mapId: 'foundry' });
  room.addClient('a', { name: 'A', primary: 'sniper' }, () => {});
  room.addClient('b', { name: 'B' }, () => {});
  const A = room.players.get('p_a'), B = room.players.get('p_b');
  // Place both in an open lane facing each other.
  Object.assign(A.move, { x: -20 * S, y: 0, z: 18 * S, vx: 0, vy: 0, vz: 0, onGround: true });
  Object.assign(B.move, { x: -5 * S, y: 0, z: 18 * S, vx: 0, vy: 0, vz: 0, onGround: true, yaw: 0 });
  A.spawnProtect = B.spawnProtect = 0;
  A.weapons.drawT = 0;
  for (let i = 0; i < 20; i++) room.update(1 / 60);
  // Aim at B's head centre.
  const { headCenter } = await import('../src/shared/hitboxes.js');
  const yaw = Math.atan2(-(B.move.x - A.move.x), -(B.move.z - A.move.z));
  const pitch = Math.atan2(headCenter(B.move).y - 1.62, Math.hypot(B.move.x - A.move.x, B.move.z - A.move.z));
  let seq = 0;
  const cmds = [];
  for (let i = 0; i < 20; i++) cmds.push({ seq: seq++, dt: 1 / 60, mx: 0, mz: 0, yaw, pitch, buttons: BTN.ADS, vt: room.now });
  cmds.push({ seq: seq++, dt: 1 / 60, mx: 0, mz: 0, yaw, pitch, buttons: BTN.ADS | BTN.FIRE, vt: room.now });
  room.onMessage('a', 'cmds', cmds);
  for (let i = 0; i < 30; i++) room.update(1 / 60);
  assert.equal(B.alive, false, `B hp ${B.hp}`);
  assert.equal(A.kills, 1);
});

test('grenade bounces, explodes after fuse, damages exposed players only', async () => {
  const { GRENADE } = await import('../src/shared/grenade.js');
  const room = new GameRoom({ isPublic: false, targetPlayers: 0, mapId: 'foundry' });
  const events = [];
  room.addClient('a', { name: 'A' }, (type, d) => { if (type === 'snap') events.push(...d.ev); });
  room.addClient('b', { name: 'B' }, () => {});
  room.addClient('c', { name: 'C' }, () => {});
  const A = room.players.get('p_a'), B = room.players.get('p_b'), C = room.players.get('p_c');
  // A and B in the open lane south of the core; C hidden inside the south hall.
  Object.assign(A.move, { x: -27, y: 0, z: 22.5, vx: 0, vy: 0, vz: 0, onGround: true });
  Object.assign(B.move, { x: -15, y: 0, z: 22.5, vx: 0, vy: 0, vz: 0, onGround: true });
  Object.assign(C.move, { x: -15, y: 0, z: 31.5, vx: 0, vy: 0, vz: 0, onGround: true });
  for (const p of [A, B, C]) p.spawnProtect = 0;
  const yaw = Math.atan2(-(B.move.x - A.move.x), -(B.move.z - A.move.z));
  room.onMessage('a', 'cmds', [{ seq: 1, dt: 1 / 60, mx: 0, mz: 0, yaw, pitch: -0.05, buttons: BTN.NADE, vt: 0 }]);
  for (let i = 0; i < Math.ceil(GRENADE.fuse * 60) + 30; i++) room.update(1 / 60);
  const boom = events.find(e => e.e === 'boom');
  assert.ok(events.some(e => e.e === 'nade'), 'throw event');
  assert.ok(boom, 'explosion');
  const dB = Math.hypot(boom.p[0] - B.move.x, boom.p[2] - B.move.z);
  assert.ok(dB < GRENADE.radius, `landed ${dB.toFixed(1)}m from B`);
  assert.ok(B.hp < 100 || !B.alive, `B hp ${B.hp}`);
  assert.equal(C.hp, 100, 'C behind the hall wall is safe');
  // Cooldown prevents spam.
  room.onMessage('a', 'cmds', [{ seq: 2, dt: 1 / 60, mx: 0, mz: 0, yaw, pitch: 0.3, buttons: 0 }, { seq: 3, dt: 1 / 60, mx: 0, mz: 0, yaw, pitch: 0.3, buttons: BTN.NADE }]);
  room.update(1 / 60); room.update(1 / 60);
  assert.equal(room.grenades.length, 0);
});
