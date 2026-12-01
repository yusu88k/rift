import test from 'node:test';
import assert from 'node:assert/strict';
import { CollisionWorld } from '../src/shared/world.js';
import { getMap } from '../src/shared/maps.js';
import { createMoveState, simulateMove } from '../src/shared/movement.js';
import { BTN, MOVE, PLAYER } from '../src/shared/constants.js';
import { MAP_SCALE as S } from '../src/shared/maps.js';

const world = new CollisionWorld(getMap('foundry'));

function run(s, seconds, cmd, hz = 60) {
  const dt = 1 / hz;
  const evs = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) evs.push(simulateMove(s, { dt, yaw: s.yaw, pitch: 0, mx: 0, mz: 0, buttons: 0, ...cmd }, world));
  return evs;
}

test('player falls and lands on the floor', () => {
  const s = createMoveState(-20 * S, 3, 0);
  run(s, 1.5, {});
  assert.ok(s.onGround);
  assert.ok(Math.abs(s.y) < 1e-3, `y=${s.y}`);
});

test('running reaches run speed and is frame-rate independent', () => {
  const ends = [30, 60, 144, 240].map(hz => {
    const s = createMoveState(-20 * S, 0, 30 * S);
    run(s, 0.05, {}, hz);
    run(s, 1.0, { mz: 1, yaw: Math.PI / 2, buttons: BTN.SPRINT }, hz); // yaw pi/2 faces -X
    return s;
  });
  for (const s of ends) {
    const sp = Math.hypot(s.vx, s.vz);
    assert.ok(Math.abs(sp - MOVE.runSpeed) < 0.15, `speed ${sp}`);
  }
  const xs = ends.map(s => s.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 0.25, `x spread ${xs}`);
});

test('jump height matches tuning', () => {
  const s = createMoveState(-20 * S, 0, 30 * S);
  run(s, 0.1, {});
  let maxY = 0;
  simulateMove(s, { dt: 1 / 60, yaw: 0, pitch: 0, mx: 0, mz: 0, buttons: BTN.JUMP }, world);
  for (let i = 0; i < 90; i++) {
    simulateMove(s, { dt: 1 / 60, yaw: 0, pitch: 0, mx: 0, mz: 0, buttons: 0 }, world);
    maxY = Math.max(maxY, s.y);
  }
  const expected = MOVE.jumpVelocity ** 2 / (2 * MOVE.gravity);
  assert.ok(Math.abs(maxY - expected) < 0.08, `apex ${maxY} vs ${expected}`);
  assert.ok(s.onGround);
});

test('walls block movement (no tunnelling at low fps)', () => {
  const s = createMoveState(-7 * S, 0, -20 * S);
  run(s, 0.05, {});
  // Run north (-Z) into the north hall's front wall (no door at this x).
  run(s, 3, { mz: 1, yaw: 0, buttons: BTN.SPRINT }, 20);
  const wallFace = -22.25 * S + 0.25 * S;
  assert.ok(Math.abs(s.z - (wallFace + PLAYER.halfWidth)) < 0.05, `z=${s.z} face=${wallFace}`);
});

test('player climbs stairs onto the core platform', () => {
  const s = createMoveState(-13 * S, 0, 0, Math.PI * -0.5); // yaw -pi/2 faces +X
  run(s, 0.1, {});
  run(s, 2.2, { mz: 1, yaw: -Math.PI / 2 });
  assert.ok(s.y > 2.3, `y=${s.y} x=${s.x}`);
});

test('slide boosts speed then decays', () => {
  const s = createMoveState(-20 * S, 0, 30 * S, Math.PI / 2);
  run(s, 0.05, {});
  run(s, 0.8, { mz: 1, yaw: Math.PI / 2, buttons: BTN.SPRINT });
  const before = Math.hypot(s.vx, s.vz);
  const ev = simulateMove(s, { dt: 1 / 60, yaw: Math.PI / 2, pitch: 0, mx: 0, mz: 1, buttons: BTN.CROUCH }, world);
  assert.ok(ev.slid);
  const after = Math.hypot(s.vx, s.vz);
  assert.ok(after > before + 2, `${before} -> ${after}`);
  run(s, 1.2, { mz: 1, yaw: Math.PI / 2, buttons: BTN.CROUCH });
  assert.ok(!s.sliding);
  assert.ok(s.crouching);
});

test('jump pad launches onto the catwalk', () => {
  const pad = world.map.jumpPads[0];
  const s = createMoveState(pad.x, 0.5, pad.z);
  run(s, 2.5, {});
  assert.ok(s.y > 3.5, `ended at y=${s.y} x=${s.x}`);
  assert.ok(s.x < -33 * S, `x=${s.x}`);
});

test('walking down stairs stays grounded', () => {
  const s = createMoveState(-3 * S, 2.4, 0);
  run(s, 0.1, {});
  let airFrames = 0;
  for (let i = 0; i < 120; i++) {
    simulateMove(s, { dt: 1 / 60, yaw: Math.PI / 2, pitch: 0, mx: 0, mz: 1, buttons: 0 }, world);
    if (!s.onGround) airFrames++;
  }
  assert.ok(s.y < 0.01, `y=${s.y}`);
  assert.ok(airFrames < 10, `air frames ${airFrames}`);
});
