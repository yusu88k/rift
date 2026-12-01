import test from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../src/shared/room.js';
import { BTN } from '../src/shared/constants.js';
import { createWeaponState, simulateWeapon, WEAPONS, PRIMARY_IDS } from '../src/shared/weapons.js';
import { createMoveState } from '../src/shared/movement.js';
import { ROCKET } from '../src/shared/rocket.js';

const DT = 1 / 60;
const still = () => ({ ...createMoveState(0, 0, 0, 0), onGround: true });
const eye = { x: 0, y: 1.6, z: 0 };

function run(ws, move, frames, buttons) {
  const shots = [];
  for (let i = 0; i < frames; i++) {
    const b = typeof buttons === 'function' ? buttons(i) : buttons;
    simulateWeapon(ws, { dt: DT, buttons: b, slot: 0 }, move, eye, 7, shots);
  }
  return shots;
}

test('every primary has a complete definition', () => {
  for (const id of PRIMARY_IDS) {
    const w = WEAPONS[id];
    assert.ok(w, id);
    for (const k of ['damage', 'fireInterval', 'mag', 'drawTime', 'range', 'moveMul', 'adsFov']) assert.ok(Number.isFinite(w[k]), `${id}.${k}`);
    assert.ok(['hitscan', 'melee', 'projectile'].includes(w.kind), id);
  }
});

test('burst rifle fires exactly 3 rounds per trigger pull, even on a tap', () => {
  const ws = createWeaponState('burst');
  const move = still();
  run(ws, move, 40, 0); // draw
  const tap = run(ws, move, 30, i => (i < 1 ? BTN.FIRE : 0));
  assert.equal(tap.length, 3);
  // Holding the trigger does not auto-repeat a semi-auto burst weapon.
  const held = run(ws, move, 90, BTN.FIRE);
  assert.equal(held.length, 3);
  assert.equal(ws.ammo[0], WEAPONS.burst.mag - 6);
});

test('akimbo cannot aim down sights; katana swings lunge forward', () => {
  const ak = createWeaponState('akimbo');
  run(ak, still(), 60, BTN.ADS);
  assert.equal(ak.adsT, 0);

  const kt = createWeaponState('katana');
  const move = still();
  run(kt, move, 30, 0);
  const swings = run(kt, move, 2, BTN.FIRE);
  assert.equal(swings.length, 1);
  // yaw 0 faces -Z.
  assert.ok(move.vz < -4, `lunge vz ${move.vz}`);
});

test('rocket: direct hit kills, splash pushes the shooter (rocket jump) with reduced self damage', () => {
  const room = new GameRoom({ isPublic: false, targetPlayers: 0, mapId: 'foundry', seed: 3 });
  const inbox = [];
  const a = room.addClient('a', { name: 'A', primary: 'rocket' }, () => {});
  const b = room.addClient('b', { name: 'B', primary: 'rifle' }, (t, d) => inbox.push([t, d]));
  for (const p of [a, b]) p.spawnProtect = 0;
  // Open floor south of the core: A at z=+20, B 10 m further north (yaw 0 = -Z).
  Object.assign(a.move, { x: 0, y: 0, z: 20, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: true });
  Object.assign(b.move, { x: 0, y: 0, z: 10, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: true });
  a.weapons.drawT = 0;
  // Aim at B's chest.
  const pitch = Math.atan2(1.2 - 1.62, 10);
  let seq = 0;
  const cmd = buttons => ({ seq: seq++, dt: DT, mx: 0, mz: 0, yaw: 0, pitch, buttons, slot: 0 });
  room.onMessage('a', 'cmds', [cmd(BTN.FIRE), cmd(0)]);
  let rkt = 0, boom = null, killed = false;
  for (let i = 0; i < 90; i++) {
    room.update(DT);
    for (const e of room.events) {
      if (e.e === 'rkt') rkt++;
      if (e.e === 'boom' && e.r) boom = e;
      if (e.e === 'kill' && e.v === b.id && e.w === 'rocket') killed = true;
    }
    room.events.length = 0;
  }
  assert.equal(rkt, 1);
  assert.ok(boom, 'rocket exploded');
  assert.ok(killed, 'direct hit kills');

  // Rocket jump: fire at your own feet.
  Object.assign(a.move, { x: 0, y: 0, z: 20, vx: 0, vy: 0, vz: 0, onGround: true });
  a.hp = 100;
  a.weapons.cooldown = 0; a.weapons.reloadT = 0; a.weapons.ammo[0] = 2;
  room.onMessage('a', 'cmds', [{ ...cmd(BTN.FIRE), pitch: -1.5 }, cmd(0)]);
  let maxVy = 0;
  for (let i = 0; i < 20; i++) { room.update(DT); room.events.length = 0; maxVy = Math.max(maxVy, a.move.vy); }
  assert.ok(maxVy > 6, `rocket jump vy ${maxVy}`);
  assert.ok(a.hp < 100 && a.hp > 100 - ROCKET.maxDamage * ROCKET.selfDamageMul - 1, `self damage hp ${a.hp}`);
});

test('bots with every primary play a match without errors', () => {
  for (const id of ['burst', 'rocket', 'akimbo', 'katana']) {
    const room = new GameRoom({ isPublic: true, targetPlayers: 4, seed: 9, mapId: 'foundry' });
    for (const p of room.players.values()) { p.nextPrimary = id; room._applyLoadout(p); }
    let shots = 0, hits = 0;
    for (let i = 0; i < 60 * 40; i++) {
      room.update(DT);
      for (const e of room.events) { if (e.e === 'shot' || e.e === 'rkt') shots++; if (e.e === 'hit') hits++; }
      room.events.length = 0;
    }
    assert.ok(shots > 5, `${id} shots ${shots}`);
    assert.ok(hits > 0, `${id} hits ${hits}`);
  }
});
