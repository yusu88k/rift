// Weapon definitions and the deterministic per-command weapon simulation.
// Shot spread is seeded per (player, shot index) so the predicting client and
// the authoritative server produce identical rays.

import { BTN } from './constants.js';
import { GRENADE } from './grenade.js';
import { rng, dirFromAngles, clamp } from './math.js';

const deg = d => (d * Math.PI) / 180;

export const WEAPONS = Object.freeze({
  rifle: {
    id: 'rifle', name: 'VK-12', label: 'Tüfek', kind: 'hitscan', auto: true,
    damage: 25, headMul: 1.8, legMul: 0.8, fireInterval: 0.098, mag: 30, reloadTime: 1.85, drawTime: 0.38,
    pellets: 1, spreadHip: 0.011, spreadAds: 0.001, spreadMove: 0.012, spreadAir: 0.03, heatSpread: 0.0016,
    recoilPitch: deg(0.5), recoilYaw: deg(0.35), recoilRecover: 9,
    range: 200, falloffStart: 35, falloffEnd: 80, minDamageMul: 0.7,
    adsFov: 0.7, adsTime: 0.17, moveMul: 0.96, scope: false,
  },
  smg: {
    id: 'smg', name: 'HORNET', label: 'Hafif makineli', kind: 'hitscan', auto: true,
    damage: 18, headMul: 1.6, legMul: 0.85, fireInterval: 0.066, mag: 32, reloadTime: 1.55, drawTime: 0.3,
    pellets: 1, spreadHip: 0.016, spreadAds: 0.006, spreadMove: 0.004, spreadAir: 0.016, heatSpread: 0.0012,
    recoilPitch: deg(0.32), recoilYaw: deg(0.45), recoilRecover: 11,
    range: 160, falloffStart: 14, falloffEnd: 40, minDamageMul: 0.6,
    adsFov: 0.82, adsTime: 0.13, moveMul: 1.06, scope: false,
  },
  shotgun: {
    id: 'shotgun', name: 'MAUL', label: 'Pompalı', kind: 'hitscan', auto: false,
    damage: 12, headMul: 1.5, legMul: 0.9, fireInterval: 0.72, mag: 6, reloadTime: 2.1, drawTime: 0.4,
    pellets: 9, spreadHip: 0.065, spreadAds: 0.048, spreadMove: 0.005, spreadAir: 0.01, heatSpread: 0,
    recoilPitch: deg(3.2), recoilYaw: deg(1.0), recoilRecover: 7,
    range: 60, falloffStart: 8, falloffEnd: 26, minDamageMul: 0.25,
    adsFov: 0.85, adsTime: 0.16, moveMul: 1.0, scope: false,
  },
  sniper: {
    id: 'sniper', name: 'LONGSHOT', label: 'Keskin nişancı', kind: 'hitscan', auto: false,
    damage: 90, headMul: 2.4, legMul: 0.75, fireInterval: 1.05, mag: 5, reloadTime: 2.4, drawTime: 0.5,
    pellets: 1, spreadHip: 0.06, spreadAds: 0.0, spreadMove: 0.03, spreadAir: 0.06, heatSpread: 0,
    recoilPitch: deg(4.5), recoilYaw: deg(0.6), recoilRecover: 6,
    range: 400, falloffStart: 400, falloffEnd: 401, minDamageMul: 1,
    adsFov: 0.3, adsTime: 0.22, moveMul: 0.92, scope: true,
  },
  pistol: {
    id: 'pistol', name: 'P-9', label: 'Tabanca', kind: 'hitscan', auto: false,
    damage: 30, headMul: 1.9, legMul: 0.85, fireInterval: 0.14, mag: 12, reloadTime: 1.25, drawTime: 0.24,
    pellets: 1, spreadHip: 0.008, spreadAds: 0.0015, spreadMove: 0.006, spreadAir: 0.02, heatSpread: 0.003,
    recoilPitch: deg(1.4), recoilYaw: deg(0.45), recoilRecover: 12,
    range: 120, falloffStart: 20, falloffEnd: 50, minDamageMul: 0.65,
    adsFov: 0.82, adsTime: 0.12, moveMul: 1.04, scope: false,
  },
  knife: {
    id: 'knife', name: 'KARAMBİT', label: 'Bıçak', kind: 'melee', auto: true,
    damage: 55, headMul: 1.0, legMul: 1.0, fireInterval: 0.48, mag: 0, reloadTime: 0, drawTime: 0.2,
    pellets: 1, spreadHip: 0, spreadAds: 0, spreadMove: 0, spreadAir: 0, heatSpread: 0,
    recoilPitch: 0, recoilYaw: 0, recoilRecover: 10,
    range: 2.6, falloffStart: 99, falloffEnd: 100, minDamageMul: 1,
    adsFov: 1, adsTime: 0.1, moveMul: 1.12, scope: false, meleeRadius: 0.45,
  },
  burst: {
    id: 'burst', name: 'TRIDENT', label: 'Burst tüfek', kind: 'hitscan', auto: false, burst: 3, burstInterval: 0.062,
    damage: 30, headMul: 1.9, legMul: 0.8, fireInterval: 0.3, mag: 24, reloadTime: 1.9, drawTime: 0.38,
    pellets: 1, spreadHip: 0.012, spreadAds: 0.0012, spreadMove: 0.012, spreadAir: 0.03, heatSpread: 0.0012,
    recoilPitch: deg(0.55), recoilYaw: deg(0.25), recoilRecover: 10,
    range: 220, falloffStart: 40, falloffEnd: 90, minDamageMul: 0.72,
    adsFov: 0.66, adsTime: 0.18, moveMul: 0.96, scope: false,
  },
  rocket: {
    id: 'rocket', name: 'THUMPER', label: 'Roket atar', kind: 'projectile', auto: false, noAds: true,
    damage: 0, headMul: 1, legMul: 1, fireInterval: 0.95, mag: 2, reloadTime: 2.3, drawTime: 0.55,
    pellets: 1, spreadHip: 0.004, spreadAds: 0.0, spreadMove: 0.004, spreadAir: 0.006, heatSpread: 0,
    recoilPitch: deg(3.6), recoilYaw: deg(0.8), recoilRecover: 6,
    range: 200, falloffStart: 999, falloffEnd: 1000, minDamageMul: 1,
    adsFov: 0.8, adsTime: 0.2, moveMul: 0.9, scope: false,
  },
  akimbo: {
    id: 'akimbo', name: 'TWINS', label: 'Çift tabanca', kind: 'hitscan', auto: true, noAds: true,
    damage: 20, headMul: 1.8, legMul: 0.85, fireInterval: 0.09, mag: 26, reloadTime: 1.7, drawTime: 0.3,
    pellets: 1, spreadHip: 0.014, spreadAds: 0.014, spreadMove: 0.006, spreadAir: 0.016, heatSpread: 0.0016,
    recoilPitch: deg(0.55), recoilYaw: deg(0.55), recoilRecover: 12,
    range: 120, falloffStart: 16, falloffEnd: 40, minDamageMul: 0.6,
    adsFov: 1, adsTime: 0.1, moveMul: 1.08, scope: false,
  },
  katana: {
    id: 'katana', name: 'RONIN', label: 'Katana', kind: 'melee', auto: true, lunge: 5.5,
    damage: 70, headMul: 1.0, legMul: 1.0, fireInterval: 0.52, mag: 0, reloadTime: 0, drawTime: 0.28,
    pellets: 1, spreadHip: 0, spreadAds: 0, spreadMove: 0, spreadAir: 0, heatSpread: 0,
    recoilPitch: 0, recoilYaw: 0, recoilRecover: 10,
    range: 3.3, falloffStart: 99, falloffEnd: 100, minDamageMul: 1,
    adsFov: 1, adsTime: 0.1, moveMul: 1.16, scope: false, meleeRadius: 0.7,
  },
});

export const PRIMARY_IDS = ['rifle', 'smg', 'shotgun', 'sniper', 'burst', 'rocket', 'akimbo', 'katana'];
export const isPrimary = id => PRIMARY_IDS.includes(id);

export function createWeaponState(primary = 'rifle', custom = null) {
  const loadout = custom ? [...custom] : [isPrimary(primary) ? primary : 'rifle', 'pistol', 'knife'];
  return {
    loadout,
    slot: 0,
    ammo: loadout.map(id => WEAPONS[id].mag),
    cooldown: 0,
    reloadT: 0,
    drawT: WEAPONS[loadout[0]].drawTime,
    recoilP: 0,
    recoilY: 0,
    heat: 0,
    shotIdx: 0,
    adsT: 0,
    sinceShot: 9,
    triggerHeld: false,
    nadeCd: 0,
    nadeHeld: false,
    sprintT: 0,
    burstLeft: 0,
  };
}

export const currentWeapon = ws => WEAPONS[ws.loadout[ws.slot]];

export function refillAmmo(ws) {
  ws.ammo = ws.loadout.map(id => WEAPONS[id].mag);
  ws.reloadT = 0;
  ws.cooldown = 0;
  ws.recoilP = ws.recoilY = ws.heat = 0;
  ws.burstLeft = 0;
}

export function spreadFor(w, ws, move) {
  const ads = ws.adsT;
  const base = w.spreadHip + (w.spreadAds - w.spreadHip) * ads;
  const hs = Math.hypot(move.vx, move.vz);
  const moving = clamp(hs / 7, 0, 1) * (1 - ads * 0.6);
  let s = base + w.spreadMove * moving + w.heatSpread * ws.heat;
  if (!move.onGround) s += w.spreadAir;
  // First shot from a standstill is exact for precise weapons.
  if (w.pellets === 1 && ws.sinceShot > 0.35 && hs < 0.6 && move.onGround) s = w.scope ? s * (ads > 0.95 ? 0 : 1) : s * 0.25;
  return s;
}

/**
 * Advance weapon state for one command. Pushes shot descriptions into `shots`:
 * { weapon, ox, oy, oz, dirs: [{x,y,z}], shotIdx }
 * eye: {x,y,z} eye position after movement this command.
 */
export function simulateWeapon(ws, cmd, move, eye, seed, shots, throws = null) {
  const dt = cmd.dt;
  const btn = cmd.buttons | 0;
  ws.sinceShot += dt;

  // Grenade throw on key press (edge), independent of the gun.
  ws.nadeCd = Math.max(0, (ws.nadeCd || 0) - dt);
  const nade = (btn & BTN.NADE) !== 0;
  if (nade && !ws.nadeHeld && ws.nadeCd <= 0) {
    ws.nadeCd = GRENADE.cooldown;
    if (throws) {
      const f = dirFromAngles(move.yaw, move.pitch);
      throws.push({
        x: eye.x + f.x * 0.5, y: eye.y + f.y * 0.5 - 0.1, z: eye.z + f.z * 0.5,
        vx: f.x * GRENADE.throwSpeed + move.vx * GRENADE.inherit,
        vy: f.y * GRENADE.throwSpeed + GRENADE.throwUp + Math.max(0, move.vy) * GRENADE.inherit,
        vz: f.z * GRENADE.throwSpeed + move.vz * GRENADE.inherit,
      });
    }
  }
  ws.nadeHeld = nade;

  // Weapon switch.
  const wantSlot = cmd.slot ?? ws.slot;
  if (wantSlot !== ws.slot && wantSlot >= 0 && wantSlot < ws.loadout.length) {
    ws.slot = wantSlot;
    ws.reloadT = 0;
    ws.drawT = WEAPONS[ws.loadout[wantSlot]].drawTime;
    ws.cooldown = Math.max(ws.cooldown, 0);
    ws.adsT = 0;
    ws.heat = 0;
    ws.burstLeft = 0;
  }
  const w = currentWeapon(ws);
  ws.drawT = Math.max(0, ws.drawT - dt);
  // Keep a little negative carry while the trigger is held so the fire rate
  // stays exact regardless of the command rate.
  ws.cooldown = (btn & BTN.FIRE) ? Math.max(-0.05, ws.cooldown - dt) : Math.max(0, ws.cooldown - dt);

  // Reload.
  if (ws.reloadT > 0) {
    ws.reloadT -= dt;
    if (ws.reloadT <= 0) { ws.reloadT = 0; ws.ammo[ws.slot] = w.mag; }
  }
  const mag = ws.ammo[ws.slot];
  if (w.kind !== 'melee' && ws.reloadT <= 0 && ws.drawT <= 0 && !(ws.burstLeft > 0) &&
      (((btn & BTN.RELOAD) && mag < w.mag) || (mag === 0 && ws.cooldown <= 0))) {
    ws.reloadT = w.reloadTime;
  }

  // ADS blend.
  // Sprinting lowers the gun; it comes back up quickly when sprint stops.
  ws.sprintT = move.sprinting ? Math.min(1, (ws.sprintT || 0) + dt / 0.16) : Math.max(0, (ws.sprintT || 0) - dt / 0.11);
  const wantAds = (btn & BTN.ADS) && ws.reloadT <= 0 && ws.drawT <= 0 && w.kind !== 'melee' && !w.noAds;
  ws.adsT = clamp(ws.adsT + (wantAds ? 1 : -1) * (dt / w.adsTime), 0, 1);

  // Recoil recovery while not firing.
  if (ws.sinceShot > w.fireInterval * 1.2) {
    const k = Math.exp(-w.recoilRecover * dt);
    ws.recoilP *= k;
    ws.recoilY *= k;
    ws.heat *= Math.exp(-6 * dt);
    if (ws.recoilP < 1e-5) ws.recoilP = 0;
  }

  const firing = (btn & BTN.FIRE) !== 0;
  let trigger = firing && (w.auto || !ws.triggerHeld);
  ws.triggerHeld = firing;
  // Burst weapons: one pull fires `burst` rounds; the rest of the burst keeps
  // going even if the trigger is released.
  if (w.burst) {
    if (ws.burstLeft > 0) trigger = true;
    else if (trigger && ws.cooldown <= 0 && ws.drawT <= 0 && ws.reloadT <= 0 && ws.sprintT <= 0.35 && ws.ammo[ws.slot] > 0) ws.burstLeft = w.burst;
  }
  if (!trigger || ws.cooldown > 0 || ws.drawT > 0 || ws.reloadT > 0 || ws.sprintT > 0.35) return;
  if (w.kind !== 'melee' && ws.ammo[ws.slot] <= 0) { ws.burstLeft = 0; return; }

  // Fire. Direction uses the current aim (incl. accumulated recoil) BEFORE
  // this shot's kick is added.
  const r = rng((seed ^ Math.imul(ws.shotIdx + 1, 2654435761)) >>> 0);
  const spread = w.kind === 'melee' ? 0 : spreadFor(w, ws, move);
  const yaw = move.yaw + ws.recoilY;
  const pitch = move.pitch + ws.recoilP;
  const fwd = dirFromAngles(yaw, pitch);
  // Camera basis for the spread cone: right is horizontal, up is d(fwd)/d(pitch).
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const upx = -Math.sin(yaw) * -Math.sin(pitch), upy = Math.cos(pitch), upz = -Math.cos(yaw) * -Math.sin(pitch);
  const dirs = [];
  for (let p = 0; p < w.pellets; p++) {
    // Uniform disk sample scaled by spread radius (radians ~ tangent offset).
    const a = r() * Math.PI * 2;
    const m = Math.sqrt(r()) * spread;
    const ox = Math.cos(a) * m, oy = Math.sin(a) * m;
    let dx = fwd.x + rx * ox + upx * oy;
    let dy = fwd.y + upy * oy;
    let dz = fwd.z + rz * ox + upz * oy;
    const l = Math.hypot(dx, dy, dz);
    dirs.push({ x: dx / l, y: dy / l, z: dz / l });
  }
  shots.push({ weapon: w.id, ox: eye.x, oy: eye.y, oz: eye.z, dirs, shotIdx: ws.shotIdx });

  ws.shotIdx++;
  if (w.burst) {
    ws.burstLeft--;
    ws.cooldown += ws.burstLeft > 0 ? w.burstInterval : w.fireInterval;
  } else ws.cooldown += w.fireInterval;
  ws.sinceShot = 0;
  // Katana: each swing lunges forward (shared, deterministic on both ends).
  if (w.lunge) {
    const fx = -Math.sin(move.yaw), fz = -Math.cos(move.yaw);
    const along = move.vx * fx + move.vz * fz;
    const add = Math.max(0, Math.min(w.lunge, 11 - along));
    move.vx += fx * add; move.vz += fz * add;
  }
  if (w.kind !== 'melee') {
    ws.ammo[ws.slot]--;
    const adsMul = 1 - ws.adsT * 0.35;
    ws.recoilP = Math.min(ws.recoilP + w.recoilPitch * adsMul, 0.12);
    ws.recoilY += (r() - 0.5) * 2 * w.recoilYaw * adsMul;
    ws.recoilY = clamp(ws.recoilY, -0.05, 0.05);
    ws.heat = Math.min(ws.heat + 1, 10);
  }
}

// Distance falloff multiplier.
export function falloff(w, dist) {
  if (dist <= w.falloffStart) return 1;
  if (dist >= w.falloffEnd) return w.minDamageMul;
  const t = (dist - w.falloffStart) / (w.falloffEnd - w.falloffStart);
  return 1 + (w.minDamageMul - 1) * t;
}
