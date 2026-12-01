// Frag grenade: shared ballistic + bounce simulation (server authoritative,
// clients replay the same steps for display) and blast damage falloff.

export const GRENADE = Object.freeze({
  fuse: 2.1,
  throwSpeed: 18,
  throwUp: 3.2,
  inherit: 0.6,       // fraction of the thrower's velocity added
  gravity: 22,
  bounce: 0.38,
  friction: 0.72,
  radius: 6,
  maxDamage: 110,
  minDamage: 12,
  selfDamageMul: 0.5,
  cooldown: 7,
});

export function createGrenade(id, owner, x, y, z, vx, vy, vz) {
  return { id, owner, x, y, z, vx, vy, vz, t: 0, rest: false };
}

// Integrates one step; bounces off world boxes using a segment raycast.
export function stepGrenade(g, world, dt) {
  g.t += dt;
  if (g.rest) return;
  const n = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    g.vy -= GRENADE.gravity * h;
    const dx = g.vx * h, dy = g.vy * h, dz = g.vz * h;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-7) continue;
    const hit = world.raycast(g.x, g.y, g.z, dx / len, dy / len, dz / len, len + 0.06, _hit);
    if (hit) {
      // Move to just before the surface and reflect.
      const back = Math.max(0, hit.dist - 0.06);
      g.x += (dx / len) * back; g.y += (dy / len) * back; g.z += (dz / len) * back;
      const nx = hit.normal.x, ny = hit.normal.y, nz = hit.normal.z;
      const vn = g.vx * nx + g.vy * ny + g.vz * nz;
      g.vx -= (1 + GRENADE.bounce) * vn * nx;
      g.vy -= (1 + GRENADE.bounce) * vn * ny;
      g.vz -= (1 + GRENADE.bounce) * vn * nz;
      if (ny > 0.5) { g.vx *= GRENADE.friction; g.vz *= GRENADE.friction; }
      if (ny > 0.5 && Math.abs(g.vy) < 1.2 && Math.hypot(g.vx, g.vz) < 0.6) { g.rest = true; g.vx = g.vy = g.vz = 0; return; }
    } else {
      g.x += dx; g.y += dy; g.z += dz;
    }
  }
}

export function blastDamage(dist) {
  if (dist >= GRENADE.radius) return 0;
  const k = dist / GRENADE.radius;
  return GRENADE.maxDamage + (GRENADE.minDamage - GRENADE.maxDamage) * k * k;
}

const _hit = {};
