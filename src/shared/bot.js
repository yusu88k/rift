// Bot brain: produces the same input commands a human client sends, so bots
// move with identical physics and fire through the identical weapon code.

import { BTN, MOVE } from './constants.js';
import { wrapAngle, clamp } from './math.js';
import { eyeHeight } from './movement.js';
import { headCenter, chestCenter } from './hitboxes.js';
import { currentWeapon } from './weapons.js';
import { EDGE } from './nav.js';
import { GRENADE } from './grenade.js';

export const BOT_SKILLS = {
  easy:   { reaction: 0.55, turnRate: 4.5, aimError: 0.1, settle: 2.0, headChance: 0.08, fireCone: 0.035, strafe: 0.45, jumpy: 0.08, recoilComp: 0.35 },
  normal: { reaction: 0.34, turnRate: 7.0, aimError: 0.07, settle: 3.4, headChance: 0.22, fireCone: 0.02, strafe: 0.75, jumpy: 0.18, recoilComp: 0.7 },
  hard:   { reaction: 0.2, turnRate: 11,  aimError: 0.05, settle: 5.5, headChance: 0.4, fireCone: 0.011, strafe: 1.0, jumpy: 0.3, recoilComp: 0.92 },
};

const PREFERRED_RANGE = { rifle: 16, smg: 9, shotgun: 5, sniper: 28, pistol: 12, knife: 1, burst: 18, rocket: 13, akimbo: 8, katana: 1 };
const ROCKET_SPEED = 34;

export function createBrain(skill = 'normal', rand = Math.random) {
  return {
    skill: BOT_SKILLS[skill] || BOT_SKILLS.normal,
    rand,
    targetId: null, seenT: 0, lastSeen: null, lostT: 0,
    aimYaw: 0, aimPitch: 0, errYaw: 0, errPitch: 0, aimHead: false,
    path: null, pathIdx: 0, pathGoal: null, repathT: 0,
    strafeDir: 1, strafeT: 0, thinkT: 0, crouchT: 0,
    stuckT: 0, lastPos: null, wanderGoal: null, attackerId: null, attackerT: 0,
  };
}

function angleTo(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), dist: Math.hypot(dx, dy, dz) };
}

/**
 * room exposes: world, nav, players (iterable), now
 * Returns a command { dt, mx, mz, yaw, pitch, buttons, slot }.
 */
export function botThink(bot, brain, room, dt) {
  const s = bot.move;
  const R = brain.rand;
  const sk = brain.skill;
  const eye = { x: s.x, y: s.y + eyeHeight(s), z: s.z };
  let buttons = 0;
  let wish = null; // world-space desired move direction {x,z}
  let pitchOverride = null;

  // --- Perception (8 Hz) ---
  brain.thinkT -= dt;
  if (brain.thinkT <= 0) {
    brain.thinkT = 0.12 + R() * 0.04;
    let best = null, bestScore = Infinity;
    for (const o of room.players.values()) {
      if (!o.alive || !room.isEnemy(bot, o)) continue;
      const c = chestCenter(o.move);
      const a = angleTo(eye, c);
      if (a.dist > 70) continue;
      const facing = Math.abs(wrapAngle(a.yaw - s.yaw));
      const aware = facing < 1.9 || o.id === brain.attackerId || (o.lastShotT && room.now - o.lastShotT < 0.6 && a.dist < 30);
      if (!aware) continue;
      const h = headCenter(o.move);
      const visChest = room.world.visible(eye.x, eye.y, eye.z, c.x, c.y, c.z);
      const visHead = visChest ? true : room.world.visible(eye.x, eye.y, eye.z, h.x, h.y, h.z);
      if (!visChest && !visHead) continue;
      const score = a.dist + facing * 6 + (o.id === brain.targetId ? -8 : 0) + (o.isBot ? 4 : 0);
      if (score < bestScore) { bestScore = score; best = o; brain.visChest = visChest; }
    }
    if (best) {
      if (best.id !== brain.targetId) {
        brain.targetId = best.id;
        brain.seenT = -sk.reaction * (0.75 + R() * 0.5);
        brain.errYaw = (R() - 0.5) * 2 * sk.aimError * 2.2;
        brain.errPitch = (R() - 0.5) * 2 * sk.aimError;
        brain.aimHead = R() < sk.headChance;
      }
      brain.lastSeen = { x: best.move.x, y: best.move.y, z: best.move.z };
      brain.lostT = 0;
    } else if (brain.targetId) {
      brain.lostT += 0.14;
      if (brain.lostT > 0.5) brain.targetId = null;
    }
  }
  brain.attackerT -= dt;
  if (brain.attackerT <= 0) brain.attackerId = null;

  const target = brain.targetId ? room.players.get(brain.targetId) : null;
  const w = currentWeapon(bot.weapons);

  if (target && target.alive) {
    brain.seenT += dt;
    // --- Aim: smooth turn toward target with decaying error ---
    // Only the head peeks over cover? Aim there instead of into the crate.
    const aimPt = brain.aimHead || !brain.visChest ? headCenter(target.move) : chestCenter(target.move);
    // Lead slightly by target velocity (rockets: by flight time, aimed at the feet).
    let lead = 0.06;
    if (w.kind === 'projectile') {
      const dist0 = Math.hypot(aimPt.x - eye.x, aimPt.z - eye.z);
      lead = Math.min(0.8, dist0 / ROCKET_SPEED) * 0.8;
      if (target.move.onGround && brain.visChest) aimPt.y = target.move.y + 0.25;
    }
    aimPt.x += target.move.vx * lead; aimPt.z += target.move.vz * lead;
    const a = angleTo(eye, aimPt);
    const decay = Math.exp(-sk.settle * dt);
    brain.errYaw *= decay; brain.errPitch *= decay;
    // Moving targets keep some error alive.
    const tSpeed = Math.hypot(target.move.vx, target.move.vz);
    const jitter = sk.aimError * 0.15 * (tSpeed / MOVE.runSpeed);
    const wantYaw = a.yaw + brain.errYaw + (R() - 0.5) * jitter;
    const wantPitch = a.pitch + brain.errPitch + (R() - 0.5) * jitter * 0.5;
    const maxTurn = sk.turnRate * dt;
    brain.aimYaw = s.yaw + clamp(wrapAngle(wantYaw - s.yaw), -maxTurn, maxTurn);
    brain.aimPitch = s.pitch + clamp(wantPitch - s.pitch, -maxTurn, maxTurn);

    // --- Recoil control: pull the view against the weapon's climb ---
    const ws = bot.weapons;
    brain.aimPitch -= (ws.recoilP - (brain.lastRecoilP ?? 0)) * sk.recoilComp;
    brain.lastRecoilP = ws.recoilP;

    // --- Fire decision (on the real barrel direction incl. recoil) ---
    const errAng = Math.abs(wrapAngle(a.yaw - (brain.aimYaw + ws.recoilY))) + Math.abs(a.pitch - (brain.aimPitch + ws.recoilP));
    // Fire once the aim error is within the target's angular size (plus a
    // skill-based slack so weaker bots spray earlier).
    const cone = Math.max(sk.fireCone, Math.atan2(0.28, a.dist));
    const inRange = w.kind === 'melee' ? a.dist < w.range + 0.4 : w.kind === 'projectile' ? a.dist > 3.5 && a.dist < 45 : a.dist < w.range;
    if (brain.seenT > 0 && errAng < cone && inRange && !target.spawnProtect) {
      // Semi-auto weapons: release between shots so the trigger re-arms.
      if (w.auto || bot.weapons.cooldown <= 0) buttons |= BTN.FIRE;
      if (w.auto && R() < 0.02) buttons &= ~BTN.FIRE;
    }
    // Occasional grenade at mid range, lobbed on a ballistic arc.
    if (brain.seenT > 0.4 && a.dist > 7 && a.dist < 22 && bot.weapons.nadeCd <= 0 && R() < 0.006 * (sk.jumpy * 3 + 0.4)) {
      const v = GRENADE.throwSpeed;
      const theta = 0.5 * Math.asin(Math.min(1, (a.dist * GRENADE.gravity) / (v * v))) - 0.08;
      buttons |= BTN.NADE;
      pitchOverride = clamp(theta + Math.atan2(target.move.y - s.y, a.dist) * 0.5, -0.2, 1.0);
      buttons &= ~BTN.FIRE;
    }
    if (w.scope && a.dist > 10 && brain.seenT > 0) buttons |= BTN.ADS;
    if ((w.id === 'rifle' || w.id === 'burst') && a.dist > 22 && brain.seenT > 0.2) buttons |= BTN.ADS;

    // --- Combat movement: hold preferred range and strafe ---
    const pref = PREFERRED_RANGE[w.id] || 12;
    const toT = { x: target.move.x - s.x, z: target.move.z - s.z };
    const tl = Math.hypot(toT.x, toT.z) || 1;
    toT.x /= tl; toT.z /= tl;
    brain.strafeT -= dt;
    if (brain.strafeT <= 0) {
      brain.strafeT = 0.35 + R() * 0.9;
      brain.strafeDir = R() < 0.5 ? -1 : 1;
      if (R() < sk.jumpy) buttons |= BTN.JUMP;
    }
    const fwd = tl > pref * 1.3 ? 1 : tl < pref * 0.6 ? -0.7 : 0;
    const side = sk.strafe * brain.strafeDir;
    wish = { x: toT.x * fwd + -toT.z * side, z: toT.z * fwd + toT.x * side };
    // Follow nav if far and fwd, otherwise free strafe (check for walls ahead).
    if (fwd > 0 && tl > pref * 2) wish = null;
    if (w.kind === 'melee') wish = { x: toT.x, z: toT.z };
    // Free combat movement ignores the nav graph: never step off a ledge
    // (rooftops over the void, catwalks). Try the other strafe side first.
    if (wish && dropAhead(room.world, s, wish)) {
      brain.strafeDir *= -1;
      const alt = { x: toT.x * fwd + toT.z * side, z: toT.z * fwd - toT.x * side };
      wish = dropAhead(room.world, s, alt) ? { x: 0, z: 0 } : alt;
    }
    brain.lastSeen = { x: target.move.x, y: target.move.y, z: target.move.z };
  } else {
    // --- Look where we walk ---
    brain.aimPitch *= Math.exp(-4 * dt);
    if (bot.weapons.ammo[bot.weapons.slot] < w.mag * 0.5 && w.kind !== 'melee') buttons |= BTN.RELOAD;
  }

  // --- KOTH: without a target, go to (and hold) the zone ---
  const hill = room.hillPos?.() || null;
  if (hill && !target) {
    brain.lastSeen = null;
    const wg = brain.wanderGoal;
    if (wg && Math.hypot(wg.x - hill.x, wg.z - hill.z) > 3.5) { brain.wanderGoal = null; brain.path = null; }
  }

  // --- Navigation toward goal when not free-strafing ---
  if (!wish) {
    const goal = target?.alive ? brain.lastSeen : (brain.lastSeen || brain.wanderGoal);
    brain.repathT -= dt;
    // A path left over from combat (or a pad flight) can point at a node far
    // away; walking straight at it cuts across gaps, so plan again.
    const cur = brain.path?.[brain.pathIdx];
    const stale = cur && (Math.hypot(cur.x - s.x, cur.z - s.z) > 2.6 || Math.abs(cur.y - s.y) > 2.5);
    const needPath = !brain.path || brain.pathIdx >= brain.path.length || brain.repathT <= 0 || (stale && s.onGround);
    if (needPath) {
      let g = goal;
      if (!g || (!target && Math.hypot(g.x - s.x, g.z - s.z) < 2)) {
        brain.lastSeen = null;
        // Wander toward a random hotspot, biased to where players are.
        const others = [...room.players.values()].filter(o => o.alive && room.isEnemy(bot, o));
        if (hill) {
          const a = R() * Math.PI * 2, r = R() * 3;
          g = { x: hill.x + Math.cos(a) * r, y: hill.y, z: hill.z + Math.sin(a) * r };
        } else if (others.length && R() < 0.6) {
          const o = others[Math.floor(R() * others.length)];
          g = { x: o.move.x + (R() - 0.5) * 10, y: o.move.y, z: o.move.z + (R() - 0.5) * 10 };
        } else {
          const n = room.nav.randomNode(R);
          g = { x: n.x, y: n.y, z: n.z };
        }
        brain.wanderGoal = g;
      }
      brain.path = room.nav.findPath(s, g);
      brain.pathIdx = 0;
      brain.repathT = 0.9 + R() * 0.6;
      if (!brain.path) brain.wanderGoal = null;
    }
    if (brain.path && brain.pathIdx < brain.path.length) {
      // Advance along the path.
      let node = brain.path[brain.pathIdx];
      while (node && Math.hypot(node.x - s.x, node.z - s.z) < 0.7 && Math.abs(node.y - s.y) < 1.2) {
        brain.pathIdx++;
        node = brain.path[brain.pathIdx];
      }
      if (node) {
        // Look ahead a few nodes on the same level for smoother lines.
        let aim = node;
        for (let k = brain.pathIdx + 1; k < Math.min(brain.path.length, brain.pathIdx + 4); k++) {
          const n2 = brain.path[k];
          if (n2.type !== EDGE.WALK || Math.abs(n2.y - s.y) > 0.1) break;
          aim = n2;
        }
        const dx = aim.x - s.x, dz = aim.z - s.z;
        const l = Math.hypot(dx, dz) || 1;
        wish = { x: dx / l, z: dz / l };
        if (!target) buttons |= BTN.SPRINT; // travel at sprint speed
        if (node.type === EDGE.JUMP && Math.hypot(node.x - s.x, node.z - s.z) < 1.4) buttons |= BTN.JUMP;
        if (!target) {
          const yaw = Math.atan2(-wish.x, -wish.z);
          const maxTurn = 6 * dt;
          brain.aimYaw = s.yaw + clamp(wrapAngle(yaw - s.yaw), -maxTurn, maxTurn);
        }
      }
    }
  }
  if (!target && brain.attackerId) {
    // Turn toward whoever is shooting us.
    const att = room.players.get(brain.attackerId);
    if (att) {
      const a = angleTo(eye, chestCenter(att.move));
      brain.aimYaw = s.yaw + clamp(wrapAngle(a.yaw - s.yaw), -8 * dt, 8 * dt);
    }
  }

  // --- Stuck detection ---
  brain.stuckT += dt;
  if (brain.stuckT > 1.2) {
    if (brain.lastPos && wish && Math.hypot(s.x - brain.lastPos.x, s.z - brain.lastPos.z) < 0.8) {
      buttons |= BTN.JUMP;
      brain.path = null;
      brain.wanderGoal = null;
      brain.strafeDir *= -1;
    }
    brain.lastPos = { x: s.x, z: s.z };
    brain.stuckT = 0;
  }

  // Occasional slide when running fast in combat.
  if (target && wish && Math.hypot(s.vx, s.vz) > 6.5 && R() < 0.004 * sk.strafe) buttons |= BTN.CROUCH;

  // Ballistic flight (jump pads, rocket jumps): don't steer, the launch is
  // aimed; plan a fresh path once landed.
  if (!s.onGround && Math.hypot(s.vx, s.vz) > 10) { wish = null; brain.path = null; }

  // World wish -> command axes relative to the (new) yaw.
  const yaw = brain.aimYaw;
  let mx = 0, mz = 0;
  if (wish) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    mz = wish.x * fx + wish.z * fz;
    mx = wish.x * rx + wish.z * rz;
  }
  return { dt, mx, mz, yaw: wrapAngle(yaw), pitch: pitchOverride ?? clamp(brain.aimPitch, -1.4, 1.4), buttons, slot: bot.weapons.slot };
}

// True when walking ~1 m along `dir` would leave the floor for a drop of more
// than 2 m (or into the void).
function dropAhead(world, s, dir) {
  const l = Math.hypot(dir.x, dir.z);
  if (l < 1e-3 || !s.onGround) return false;
  for (const d of [0.6, 1.1]) {
    const x = s.x + (dir.x / l) * d, z = s.z + (dir.z / l) * d;
    if (world.groundHeight(x, z, s.y + 0.65, 0.05) < s.y - 2) return true;
  }
  return false;
}

export function notifyBotDamaged(brain, attackerId) {
  brain.attackerId = attackerId;
  brain.attackerT = 2.5;
}
