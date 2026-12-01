// Rocket projectile: straight flight, explodes on the first world or player
// contact. Server authoritative; clients replay the same flight for display.
// Blast damage reuses the grenade falloff shape with its own numbers and
// pushes everyone in range (rocket jumps).

export const ROCKET = Object.freeze({
  speed: 34,
  life: 4,
  radius: 4.4,
  maxDamage: 120,
  minDamage: 16,
  selfDamageMul: 0.4,
  knockback: 13,       // m/s velocity change at the centre of the blast
  selfKnockMul: 1.15,  // rocket jumps feel better slightly stronger
  hitRadius: 0.16,
});

export function createRocket(id, owner, x, y, z, dx, dy, dz) {
  return { id, owner, x, y, z, vx: dx * ROCKET.speed, vy: dy * ROCKET.speed, vz: dz * ROCKET.speed, t: 0, dead: false };
}

/**
 * Advance one step. `hitPlayer(x,y,z,dx,dy,dz,len)` (optional) returns the
 * distance to the first player hit along the segment, or null.
 * Returns null while flying, or { x, y, z, nx, ny, nz, player } on impact.
 */
export function stepRocket(r, world, dt, hitPlayer = null) {
  if (r.dead) return null;
  r.t += dt;
  const dx = r.vx * dt, dy = r.vy * dt, dz = r.vz * dt;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-7) return null;
  const ux = dx / len, uy = dy / len, uz = dz / len;
  const wall = world.raycast(r.x, r.y, r.z, ux, uy, uz, len, _hit);
  let d = wall ? wall.dist : len;
  let n = wall ? { x: wall.normal.x, y: wall.normal.y, z: wall.normal.z } : null;
  let player = null;
  if (hitPlayer) {
    const pd = hitPlayer(r.x, r.y, r.z, ux, uy, uz, d);
    if (pd && pd.dist < d) { d = pd.dist; player = pd.id; n = { x: -ux, y: -uy, z: -uz }; }
  }
  if (wall || player || r.t >= ROCKET.life) {
    r.dead = true;
    // Detonate slightly in front of the surface so the blast is not occluded by it.
    const back = Math.max(0, d - 0.12);
    r.x += ux * back; r.y += uy * back; r.z += uz * back;
    return { x: r.x, y: r.y, z: r.z, nx: n?.x ?? 0, ny: n?.y ?? 1, nz: n?.z ?? 0, player };
  }
  r.x += dx; r.y += dy; r.z += dz;
  return null;
}

export function rocketDamage(dist) {
  if (dist >= ROCKET.radius) return 0;
  const k = dist / ROCKET.radius;
  return ROCKET.maxDamage + (ROCKET.minDamage - ROCKET.maxDamage) * k;
}

const _hit = {};
