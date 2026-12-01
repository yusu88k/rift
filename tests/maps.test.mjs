// Structural checks every map must pass: spawns are free and grounded, jump
// pads land on something, the nav graph connects all spawns, and bots can
// play a match on it without ending up inside walls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, MAP_ROTATION } from '../src/shared/maps.js';
import { CollisionWorld } from '../src/shared/world.js';
import { NavGrid } from '../src/shared/nav.js';
import { createMoveState, simulateMove, canStand } from '../src/shared/movement.js';
import { GameRoom } from '../src/shared/room.js';
import { MOVE } from '../src/shared/constants.js';

const DT = 1 / 60;

test('rotation lists every map once', () => {
  assert.deepEqual([...MAP_ROTATION].sort(), Object.keys(MAPS).sort());
});

for (const [id, map] of Object.entries(MAPS)) {
  const world = new CollisionWorld(map);

  test(`${id}: spawns are free, grounded and inside the arena`, () => {
    for (const [i, sp] of map.spawns.entries()) {
      const s = createMoveState(sp.x, sp.y + 0.02, sp.z);
      assert.ok(canStand(world, s), `${id} spawn ${i} (${sp.x.toFixed(1)},${sp.y},${sp.z.toFixed(1)}) overlaps a solid`);
      const g = world.groundHeight(sp.x, sp.z, sp.y + 0.05, 0.3);
      assert.ok(Math.abs(g - sp.y) < 0.05, `${id} spawn ${i} floats/sinks: ground ${g} vs ${sp.y}`);
      const b = map.bounds;
      assert.ok(sp.x > b.minX && sp.x < b.maxX && sp.z > b.minZ && sp.z < b.maxZ, `${id} spawn ${i} out of bounds`);
    }
  });

  test(`${id}: every jump pad lands the player on a surface`, () => {
    for (const [i, p] of map.jumpPads.entries()) {
      const s = createMoveState(p.x, p.y + 0.01, p.z);
      s.onGround = true;
      let launched = false, landedY = null;
      for (let f = 0; f < 60 * 4; f++) {
        const ev = simulateMove(s, { dt: DT, mx: 0, mz: 0, yaw: 0, pitch: 0, buttons: 0 }, world);
        if (ev.padded) launched = true;
        if (launched && f > 10 && s.onGround) { landedY = s.y; break; }
        assert.ok(s.y > (map.killY ?? MOVE.killY), `${id} pad ${i} throws the player into the void`);
      }
      assert.ok(launched, `${id} pad ${i} did not launch`);
      assert.ok(landedY !== null, `${id} pad ${i} never landed`);
      assert.ok(landedY >= p.y + 1.5, `${id} pad ${i} landed at ${landedY.toFixed(2)} (not up on anything)`);
      // Aimed pads must land the same whatever the run-up speed and direction.
      if (!p.aim) continue;
      for (let a = 0; a < 8; a++) {
        const yaw = (a / 8) * Math.PI * 2;
        const r = createMoveState(p.x + Math.sin(yaw) * 0.5, p.y + 0.01, p.z + Math.cos(yaw) * 0.5);
        Object.assign(r, { onGround: true, vx: -Math.sin(yaw) * 9.2, vz: -Math.cos(yaw) * 9.2 });
        let launched2 = false, ok = false;
        for (let f = 0; f < 60 * 4; f++) {
          // Run in holding forward, let go once launched (air control is the player's choice).
          const ev = simulateMove(r, { dt: DT, mx: 0, mz: launched2 ? 0 : 1, yaw, pitch: 0, buttons: 0 }, world);
          if (ev.padded) launched2 = true;
          if (launched2 && f > 10 && r.onGround) { ok = r.y >= p.y + 1.5; break; }
          if (r.y < (map.killY ?? MOVE.killY)) break;
        }
        assert.ok(launched2 && ok, `${id} pad ${i}: sprinting in from ${a * 45}° does not land up top`);
      }
    }
  });

  test(`${id}: KOTH zones sit on floors the bots can reach`, () => {
    assert.ok(map.hills.length >= 4, `${id} has ${map.hills.length} zones`);
    const nav = new NavGrid(world);
    for (const [i, h] of map.hills.entries()) {
      const g = world.groundHeight(h.x, h.z, h.y + 0.05, 0.3);
      assert.ok(Math.abs(g - h.y) < 0.05, `${id} zone ${i} not on a floor (ground ${g}, zone ${h.y})`);
      const path = nav.findPath(map.spawns[0], h, 60000);
      assert.ok(path && path.length, `${id} zone ${i} unreachable`);
    }
  });

  test(`${id}: nav connects every spawn`, () => {
    const nav = new NavGrid(world);
    const from = map.spawns[0];
    for (const [i, sp] of map.spawns.entries()) {
      if (i === 0) continue;
      const path = nav.findPath(from, sp, 60000);
      assert.ok(path && path.length, `${id}: no path from spawn 0 to spawn ${i} (${sp.x.toFixed(1)},${sp.y},${sp.z.toFixed(1)})`);
    }
  });

  test(`${id}: bot match runs without wall clipping`, () => {
    const room = new GameRoom({ isPublic: true, targetPlayers: 6, seed: 11, mapId: id });
    room.rotate = false;
    let kills = 0, shots = 0, walls = 0, falls = 0;
    for (let i = 0; i < 60 * 60; i++) {
      room.update(DT);
      for (const e of room.events) {
        if (e.e === 'kill') { kills++; if (e.w === 'fall') falls++; }
        if (e.e === 'shot' || e.e === 'rkt') shots++;
      }
      room.events.length = 0;
      for (const p of room.players.values()) {
        if (!p.alive) continue;
        const m = p.move;
        if (room.world.overlaps(m.x - 0.3, m.y + 0.05, m.z - 0.3, m.x + 0.3, m.y + 1.0, m.z + 0.3)) walls++;
      }
    }
    console.log(id, { shots, kills, falls, walls });
    assert.equal(walls, 0);
    assert.ok(shots > 30, `${id} shots ${shots}`);
    assert.ok(kills >= 2, `${id} kills ${kills}`);
    assert.ok(falls <= Math.max(2, kills * 0.3), `${id}: bots keep falling (${falls}/${kills})`);
  });
}
