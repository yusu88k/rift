// Player damage volumes. The character mesh (client/render/character.js) is
// built from the same numbers (via CHAR), so what you see is what you hit.
// Characters are drawn ~12% larger than the movement collider for
// readability; hit volumes follow the visible model, not the collider.

import { rayAabb } from './math.js';

// Shared proportions (metres, standing, origin at feet, -Z forward).
export const CHAR = Object.freeze({
  hipY: 0.86, shoulderY: 1.42, neckY: 1.5, headSize: 0.54,
  torsoW: 0.66, torsoD: 0.38, legW: 0.27, legGap: 0.15,
  crouchDrop: 0.42,
});

export const BODY = Object.freeze({
  stand: {
    legs: { y0: 0, y1: CHAR.hipY, w: 0.6, d: 0.4 },
    body: { y0: CHAR.hipY, y1: CHAR.neckY, w: 0.8, d: 0.46 },
    head: { y0: CHAR.neckY, y1: CHAR.neckY + CHAR.headSize + 0.04, w: 0.6, d: 0.6 },
  },
  crouch: {
    legs: { y0: 0, y1: CHAR.hipY - CHAR.crouchDrop, w: 0.64, d: 0.66 },
    body: { y0: CHAR.hipY - CHAR.crouchDrop, y1: CHAR.neckY - CHAR.crouchDrop, w: 0.8, d: 0.5 },
    head: { y0: CHAR.neckY - CHAR.crouchDrop, y1: CHAR.neckY - CHAR.crouchDrop + CHAR.headSize + 0.04, w: 0.6, d: 0.6 },
  },
});

const ZONES = ['head', 'body', 'legs'];
const tmpBox = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };

/**
 * Ray vs one player's hit volumes.
 * p: { x, y, z, yaw, crouching|sliding }
 * Returns { dist, zone } of the nearest volume or null.
 */
export function rayPlayer(ox, oy, oz, dx, dy, dz, p, maxDist, inflate = 0) {
  const set = p.crouching || p.sliding ? BODY.crouch : BODY.stand;
  // world = R(yaw) * local  ->  local = R(-yaw) * world
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
  const tx = ox - p.x, ty = oy - p.y, tz = oz - p.z;
  const lox = tx * c - tz * s, loz = tx * s + tz * c;
  const ldx = dx * c - dz * s, ldz = dx * s + dz * c;
  let best = maxDist, zone = null;
  for (const name of ZONES) {
    const v = set[name];
    tmpBox.minX = -v.w / 2 - inflate; tmpBox.maxX = v.w / 2 + inflate;
    tmpBox.minY = v.y0 - inflate; tmpBox.maxY = v.y1 + inflate;
    tmpBox.minZ = -v.d / 2 - inflate; tmpBox.maxZ = v.d / 2 + inflate;
    const d = rayAabb(lox, ty, loz, ldx, dy, ldz, tmpBox, best);
    if (d >= 0 && d < best) { best = d; zone = name; }
  }
  return zone ? { dist: best, zone } : null;
}

export function headCenter(p) {
  const set = p.crouching || p.sliding ? BODY.crouch : BODY.stand;
  return { x: p.x, y: p.y + (set.head.y0 + set.head.y1) / 2, z: p.z };
}

export function chestCenter(p) {
  const set = p.crouching || p.sliding ? BODY.crouch : BODY.stand;
  return { x: p.x, y: p.y + (set.body.y0 + set.body.y1) / 2, z: p.z };
}
