// Kinematic player controller (Quake/Source lineage) shared by client
// prediction, the authoritative server and bots. Pure functions over a plain
// state object so it can be replayed for reconciliation.

import { MOVE, PLAYER, BTN } from './constants.js';

export function createMoveState(x = 0, y = 0, z = 0, yaw = 0) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0,
    onGround: false, crouching: false, sliding: false,
    slideT: 0, slideCd: 0, coyote: 0, jumpBuf: 0,
    prevButtons: 0, landImpact: 0, sprinting: false,
  };
}

export const playerHeight = s => (s.crouching || s.sliding ? PLAYER.crouchHeight : PLAYER.height);
export const eyeHeight = s => (s.crouching || s.sliding ? PLAYER.crouchEyeHeight : PLAYER.eyeHeight);

const near = [];
const EPS = 1e-4;

// Sweep the player's AABB along one axis, clipping against static boxes.
// Returns the distance actually travelled (signed).
function sweep(world, s, axis, d, h, others) {
  if (d === 0) return 0;
  const hw = PLAYER.halfWidth;
  let minX = s.x - hw, maxX = s.x + hw, minY = s.y, maxY = s.y + h, minZ = s.z - hw, maxZ = s.z + hw;
  let qMinX = minX, qMaxX = maxX, qMinZ = minZ, qMaxZ = maxZ;
  if (axis === 0) { if (d > 0) qMaxX += d; else qMinX += d; }
  if (axis === 2) { if (d > 0) qMaxZ += d; else qMinZ += d; }
  world.query(qMinX, qMaxX, qMinZ, qMaxZ, near);
  if (others) for (let i = 0; i < others.length; i++) near.push(others[i]);
  for (let i = 0; i < near.length; i++) {
    const b = near[i];
    if (axis === 0) {
      if (maxY <= b.minY + EPS || minY >= b.maxY - EPS || maxZ <= b.minZ + EPS || minZ >= b.maxZ - EPS) continue;
      if (d > 0 && b.minX >= maxX - EPS) d = Math.min(d, b.minX - maxX);
      else if (d < 0 && b.maxX <= minX + EPS) d = Math.max(d, b.maxX - minX);
    } else if (axis === 1) {
      if (maxX <= b.minX + EPS || minX >= b.maxX - EPS || maxZ <= b.minZ + EPS || minZ >= b.maxZ - EPS) continue;
      if (d > 0 && b.minY >= maxY - EPS) d = Math.min(d, b.minY - maxY);
      else if (d < 0 && b.maxY <= minY + EPS) d = Math.max(d, b.maxY - minY);
    } else {
      if (maxY <= b.minY + EPS || minY >= b.maxY - EPS || maxX <= b.minX + EPS || minX >= b.maxX - EPS) continue;
      if (d > 0 && b.minZ >= maxZ - EPS) d = Math.min(d, b.minZ - maxZ);
      else if (d < 0 && b.maxZ <= minZ + EPS) d = Math.max(d, b.maxZ - minZ);
    }
  }
  if (axis === 0) s.x += d; else if (axis === 1) s.y += d; else s.z += d;
  return d;
}

// Horizontal move with Quake-style step up. Returns {hitX, hitZ}.
function slideMove(world, s, dx, dz, h, canStep, others) {
  const sx = s.x, sy = s.y, sz = s.z;
  const mx = sweep(world, s, 0, dx, h, others);
  const mz = sweep(world, s, 2, dz, h, others);
  let hitX = Math.abs(mx - dx) > 1e-5;
  let hitZ = Math.abs(mz - dz) > 1e-5;
  if (!(hitX || hitZ) || !canStep) return { hitX, hitZ };

  // Try the same move raised by step height, then settle back down.
  const flat = { x: s.x, y: s.y, z: s.z };
  s.x = sx; s.y = sy; s.z = sz;
  // Step-up only climbs world geometry, never other players.
  const up = sweep(world, s, 1, MOVE.stepHeight, h);
  const mx2 = sweep(world, s, 0, dx, h, others);
  const mz2 = sweep(world, s, 2, dz, h, others);
  const down = sweep(world, s, 1, -(up + 0.01), h);
  const landed = Math.abs(down) < up + 0.01 - 1e-5; // something stopped the descent
  const flatDist = (flat.x - sx) ** 2 + (flat.z - sz) ** 2;
  const stepDist = (s.x - sx) ** 2 + (s.z - sz) ** 2;
  if (landed && stepDist > flatDist + 1e-6 && s.y - sy > 1e-4) {
    return { hitX: Math.abs(mx2 - dx) > 1e-5, hitZ: Math.abs(mz2 - dz) > 1e-5, stepped: s.y - sy };
  }
  s.x = flat.x; s.y = flat.y; s.z = flat.z;
  return { hitX, hitZ };
}

function accelerate(s, wx, wz, wishSpeed, accel, dt) {
  const current = s.vx * wx + s.vz * wz;
  const add = wishSpeed - current;
  if (add <= 0) return;
  const a = Math.min(accel * dt * wishSpeed, add);
  s.vx += a * wx;
  s.vz += a * wz;
}

function applyFriction(s, friction, dt) {
  const speed = Math.hypot(s.vx, s.vz);
  if (speed < 1e-4) { s.vx = s.vz = 0; return; }
  const drop = Math.max(speed, MOVE.stopSpeed) * friction * dt;
  const ns = Math.max(0, speed - drop) / speed;
  s.vx *= ns;
  s.vz *= ns;
}

export function canStand(world, s) {
  const hw = PLAYER.halfWidth;
  return !world.overlaps(s.x - hw, s.y + 0.01, s.z - hw, s.x + hw, s.y + PLAYER.height, s.z + hw);
}

/**
 * Advance one input command.
 * cmd: { dt, mx, mz, yaw, pitch, buttons }  mx: strafe (+right), mz: forward (+fwd)
 * opts: { speedMul }
 * Returns event flags: { jumped, landed, slid, padded, stepped }
 */
export function simulateMove(s, cmd, world, opts = {}) {
  const dt = cmd.dt;
  const ev = { jumped: false, landed: 0, slid: false, padded: false, stepped: 0 };
  s.yaw = cmd.yaw;
  s.pitch = cmd.pitch;
  const btn = cmd.buttons | 0;
  const pressed = btn & ~s.prevButtons;
  s.prevButtons = btn;

  // Wish direction in world space.
  let mx = cmd.mx || 0, mz = cmd.mz || 0;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  let wx = -sy * mz + cy * mx;
  let wz = -cy * mz - sy * mx;
  const wl = Math.hypot(wx, wz);
  if (wl > 1e-6) { wx /= wl; wz /= wl; }

  s.slideCd = Math.max(0, s.slideCd - dt);
  s.coyote = s.onGround ? MOVE.coyoteTime : Math.max(0, s.coyote - dt);
  s.jumpBuf = (pressed & BTN.JUMP) ? MOVE.jumpBuffer : Math.max(0, s.jumpBuf - dt);

  // --- Crouch / slide state ---
  const wantCrouch = (btn & BTN.CROUCH) !== 0;
  // Sprint: Shift while moving forward; firing or aiming cancels it.
  s.sprinting = (btn & BTN.SPRINT) !== 0 && mz > 0.3 && !(btn & (BTN.FIRE | BTN.ADS)) && !s.crouching && !wantCrouch;
  const hSpeed = Math.hypot(s.vx, s.vz);
  if ((pressed & BTN.CROUCH) && s.onGround && !s.sliding && hSpeed > MOVE.slideMinSpeed && s.slideCd <= 0) {
    s.sliding = true;
    s.slideT = MOVE.slideTime;
    s.slideCd = MOVE.slideCooldown + MOVE.slideTime;
    const target = Math.min(MOVE.slideMaxEntry, hSpeed + MOVE.slideBoost);
    const k = target / hSpeed;
    s.vx *= k; s.vz *= k;
    ev.slid = true;
  }
  if (s.sliding) {
    s.slideT -= dt;
    if (s.slideT <= 0 || !wantCrouch || Math.hypot(s.vx, s.vz) < MOVE.crouchSpeed) s.sliding = false;
  }
  // Releasing crouch under a low ceiling keeps the player crouched.
  if (wantCrouch) s.crouching = true;
  else if (s.crouching && canStand(world, s)) s.crouching = false;

  // --- Jump --- (holding jump re-jumps on landing: arcade bunny hop)
  let jumped = false;
  const wantJump = (btn & BTN.JUMP) || s.jumpBuf > 0;
  if (wantJump && (s.onGround || s.coyote > 0)) {
    s.vy = MOVE.jumpVelocity;
    s.onGround = false;
    s.coyote = 0;
    s.jumpBuf = 0;
    if (s.sliding) { s.sliding = false; }
    if (s.crouching && canStand(world, s) && !wantCrouch) s.crouching = false;
    jumped = true;
    ev.jumped = true;
  }

  // --- Horizontal velocity ---
  const speedMul = opts.speedMul ?? 1;
  if (s.onGround && !jumped) {
    applyFriction(s, s.sliding ? MOVE.slideFriction : MOVE.friction, dt);
    if (s.sliding) {
      accelerate(s, wx, wz, 2.0, 3, dt); // slight steering only
    } else {
      const wish = (s.crouching ? MOVE.crouchSpeed : s.sprinting ? MOVE.runSpeed : MOVE.walkSpeed) * speedMul;
      if (wl > 1e-6) accelerate(s, wx, wz, wish, MOVE.groundAccel, dt);
    }
  } else if (wl > 1e-6) {
    accelerate(s, wx, wz, MOVE.airWishCap, MOVE.airAccel, dt);       // strafe gain
    accelerate(s, wx, wz, (s.sprinting ? MOVE.runSpeed : MOVE.walkSpeed) * speedMul * 0.92, 1.6, dt);  // light air control
  }
  const hs = Math.hypot(s.vx, s.vz);
  if (hs > MOVE.maxHorizontal) { const k = MOVE.maxHorizontal / hs; s.vx *= k; s.vz *= k; }

  // --- Vertical ---
  const wasGround = s.onGround;
  const prevVy = s.vy;
  s.vy -= MOVE.gravity * dt * 0.5;
  const h = playerHeight(s);

  // Player bodies only block on the ground: two players launched by the same
  // pad (or jumping into each other) must not stall mid-air and drop.
  const others = wasGround ? opts.others || null : null;
  const r = slideMove(world, s, s.vx * dt, s.vz * dt, h, wasGround && !jumped, others);
  if (r.hitX) s.vx = 0;
  if (r.hitZ) s.vz = 0;
  if (r.stepped) ev.stepped = r.stepped;

  const dy = s.vy * dt;
  const my = sweep(world, s, 1, dy, h, others);
  s.vy -= MOVE.gravity * dt * 0.5;
  s.onGround = false;
  if (Math.abs(my - dy) > 1e-6) {
    if (dy < 0) {
      s.onGround = true;
      if (!wasGround) { ev.landed = -prevVy; s.landImpact = -prevVy; }
    }
    s.vy = 0;
  }

  // Stick to the ground when walking down stairs / off small ledges.
  if (!s.onGround && wasGround && !jumped && s.vy <= 0) {
    const yBefore = s.y;
    const snap = sweep(world, s, 1, -MOVE.stepHeight, h);
    if (Math.abs(snap + MOVE.stepHeight) > 1e-5) { s.onGround = true; s.vy = 0; }
    else s.y = yBefore;
  }

  // Jump pads.
  if (s.onGround) {
    const pad = world.padAt(s.x, s.y, s.z);
    if (pad) {
      s.vy = pad.vy;
      // Aimed pads (narrow landing targets) replace the run-up speed so the
      // landing is the same however you arrive; classic pads add to it.
      if (pad.aim) { s.vx = pad.vx; s.vz = pad.vz; } else { s.vx += pad.vx; s.vz += pad.vz; }
      s.onGround = false;
      s.sliding = false;
      ev.padded = true;
    }
  }
  return ev;
}
