// Map definitions. Everything solid is an axis aligned box so collision,
// line of sight, bot navigation and rendering share one source of truth.
// Box: { x, z (center), y (bottom), w, d, h, mat }

import { builder } from './map-builder.js';
import { buildCitadel, buildOutpost, buildSkyline } from './maps-extra.js';

function buildFoundry() {
  const B = builder();
  const { box, stairs, wallX, wallZ } = B;
  const H = 36;

  // Floor slab and outer walls (tall so jump pads can't escape the arena).
  box(0, 0, 2 * H + 4, 2 * H + 4, 1, -1, 'floor');
  box(0, -H - 0.5, 2 * H + 2, 1, 10, 0, 'outer');
  box(0, H + 0.5, 2 * H + 2, 1, 10, 0, 'outer');
  box(-H - 0.5, 0, 1, 2 * H, 10, 0, 'outer');
  box(H + 0.5, 0, 1, 2 * H, 10, 0, 'outer');
  // Invisible clip above the walls.
  for (const [x, z, w, d] of [[0, -H - 0.5, 2 * H + 2, 1], [0, H + 0.5, 2 * H + 2, 1], [-H - 0.5, 0, 1, 2 * H], [H + 0.5, 0, 1, 2 * H]]) {
    box(x, z, w, d, 40, 10, 'clip', { noShoot: true, invisible: true });
  }

  // --- Core: raised center platform with stairs east/west ---
  box(0, 0, 12, 12, 2.4, 0, 'core');
  stairs(-6, 0, -1, 0, 3.2, 8, 0.3, 0.5, 0);
  stairs(6, 0, 1, 0, 3.2, 8, 0.3, 0.5, 0);
  box(-3.2, -3.6, 0.6, 2.8, 1.1, 2.4, 'trim');
  box(3.2, 3.6, 0.6, 2.8, 1.1, 2.4, 'trim');
  box(0, 0, 1.4, 1.4, 1.6, 2.4, 'metal');
  box(-1.6, 4.9, 3, 0.6, 1.1, 2.4, 'trim');
  box(1.6, -4.9, 3, 0.6, 1.1, 2.4, 'trim');

  // --- Halls north (z<0) and south (z>0), mirrored ---
  for (const sgn of [-1, 1]) {
    const zIn = sgn * 22, zOut = sgn * 30;
    const zMid = (zIn + zOut) / 2;
    const tIn = zIn + sgn * 0.25, tOut = zOut - sgn * 0.25;
    const roofY = 4.2;
    // Back wall (alley side) with two windows.
    wallX(-16, 16, tOut, 0.5, roofY, [
      { x0: -9, x1: -6, y0: 1.3, y1: 2.5 },
      { x0: 6, x1: 9, y0: 1.3, y1: 2.5 },
    ], 'wall');
    // Front wall (arena side): three doors + two windows.
    wallX(-16, 16, tIn, 0.5, roofY, [
      { x0: -12.5, x1: -9.5, y0: 0, y1: 2.8 },
      { x0: -5.5, x1: -3, y0: 1.2, y1: 2.4 },
      { x0: -1.5, x1: 1.5, y0: 0, y1: 2.8 },
      { x0: 3, x1: 5.5, y0: 1.2, y1: 2.4 },
      { x0: 9.5, x1: 12.5, y0: 0, y1: 2.8 },
    ], 'wall');
    // Side walls with a door each.
    const zA = Math.min(zIn, zOut), zB = Math.max(zIn, zOut);
    wallZ(zA, zB, -15.75, 0.5, roofY, [{ z0: zMid - 1.5, z1: zMid + 1.5, y0: 0, y1: 2.8 }], 'wall');
    wallZ(zA, zB, 15.75, 0.5, roofY, [{ z0: zMid - 1.5, z1: zMid + 1.5, y0: 0, y1: 2.8 }], 'wall');
    box(0, zMid, 32, 8, 0.45, roofY, 'roof');
    // Interior cover.
    box(-6.5, zMid, 1.3, 1.3, 1.3, 0, 'crate');
    box(6.5, zMid - sgn * 0.6, 1.3, 1.3, 1.3, 0, 'crate');
    box(6.5, zMid - sgn * 0.6, 1.0, 1.0, 1.0, 1.3, 'crate');
    box(0, zMid + sgn * 1.4, 4, 0.5, 1.15, 0, 'trim');
    box(-12.8, zMid + sgn * 2, 2.2, 1.2, 1.0, 0, 'metal');
  }

  // --- Catwalks along east/west walls with stairs and jump pads ---
  const cwY = 3.6;
  for (const sgn of [-1, 1]) {
    const xc = sgn * 34.5;
    box(xc, 0, 3, 36, 0.4, cwY - 0.4, 'catwalk');
    // Low rail with a gap where the jump pad delivers players (pad z = -6 west, +6 east).
    const gap = sgn * 6;
    const railSegs = [[-18, gap - 3], [gap + 3, 18]];
    for (const [z0, z1] of railSegs) box(sgn * 33.05, (z0 + z1) / 2, 0.1, z1 - z0, 1.0, cwY, 'rail');
    for (let z = -16; z <= 16; z += 8) box(sgn * 33.4, z, 0.4, 0.4, cwY - 0.4, 0, 'metal');
    // Stairs: east at the south end, west at the north end.
    const zEnd = sgn > 0 ? 18 : -18;
    stairs(xc, zEnd, 0, sgn, 3, 12, 0.3, 0.45, 0);
  }
  // --- Containers & cover in the open ---
  box(20, -12, 2.5, 6, 2.6, 0, 'containerRed');
  box(-20, 12, 2.5, 6, 2.6, 0, 'containerBlue');
  box(-21, -10, 6, 2.5, 2.6, 0, 'containerYellow');
  box(21, 10, 6, 2.5, 2.6, 0, 'containerYellow');
  box(-24.5, 2.5, 2.5, 6, 2.6, 0, 'containerRed');
  box(24.5, -2.5, 2.5, 6, 2.6, 0, 'containerBlue');
  box(24.5, -2.5, 2.5, 3, 2.6, 2.6, 'containerRed');
  box(-24.5, 2.5, 2.5, 3, 2.6, 2.6, 'containerBlue');

  for (const [x, z, s, y] of [
    [9.5, 9, 1.4, 0], [9.5, 9, 1.0, 1.4], [-9.5, -9, 1.4, 0], [-9.5, -9, 1.0, 1.4],
    [-9.5, 9.5, 1.4, 0], [9.5, -9.5, 1.4, 0], [11, -9.5, 1.2, 0],
    [-27, -33, 1.4, 0], [27, 33, 1.4, 0], [-28.4, -33, 1.2, 0], [28.4, 33, 1.2, 0],
    [14, 33.5, 1.3, 0], [-14, -33.5, 1.3, 0],
  ]) box(x, z, s, s, s, y, 'crate');
  box(0, -15.5, 5, 0.6, 1.2, 0, 'trim');
  box(0, 15.5, 5, 0.6, 1.2, 0, 'trim');
  box(-14, 0, 0.6, 4.5, 1.2, 0, 'trim');
  box(14, 0, 0.6, 4.5, 1.2, 0, 'trim');

  const pads = [
    { x: -29.3, z: -6, r: 0.9, y: 0, vy: 14.2, vx: -5.4, vz: 0 },
    { x: 29.3, z: 6, r: 0.9, y: 0, vy: 14.2, vx: 5.4, vz: 0 },
  ];

  const spawns = [
    [-10, -26, 0], [10, -26, 0], [0, -33, 0], [-10, 26, Math.PI], [10, 26, Math.PI], [0, 33, Math.PI],
    [-30, -24, -Math.PI / 4], [30, 24, Math.PI * 0.75], [-30, 24, -Math.PI * 0.75], [30, -24, Math.PI / 4],
    [-34.5, 0, -Math.PI / 2, cwY], [34.5, 0, Math.PI / 2, cwY],
    [-18, 0, -Math.PI / 2], [18, 0, Math.PI / 2], [-3, 1, 0, 2.4], [-30, -33, 0], [30, 33, Math.PI],
  ].map(([x, z, , y = 0]) => ({ x, y, z, yaw: Math.atan2(x, z) })); // face the arena centre

  return {
    id: 'foundry', name: 'FOUNDRY', floorY: 0,
    bounds: { minX: -H - 1, maxX: H + 1, minZ: -H - 1, maxZ: H + 1 },
    solids: B.solids, jumpPads: pads, spawns,
    hills: [[0, 0, 2.4], [0, -26], [19, 5], [0, 26], [-19, -5]],
    sun: { dir: [-0.45, -0.8, -0.35] },
  };
}

// DOCKS: canal through the middle (crouch under the bridges, slide-jump
// across), climbable container stacks to the north, a warehouse with roof
// access and a crane tower sniper perch to the south.
function buildDocks() {
  const B = builder();
  const { box, stairs, wallX, wallZ } = B;
  const HX = 30, HZ = 26;
  const ground = -3;

  // Floors (thick so nothing can be walked under), canal bed, outer walls.
  box(0, -(HZ + 4) / 2, 2 * HX + 2, HZ - 2, 3, ground, 'floor');
  box(0, (HZ + 4) / 2, 2 * HX + 2, HZ - 2, 3, ground, 'floor');
  box(0, 0, 2 * HX + 2, 6, 1, ground, 'canal');
  box(0, -HZ - 0.5, 2 * HX + 2, 1, 12, ground, 'outer');
  box(0, HZ + 0.5, 2 * HX + 2, 1, 12, ground, 'outer');
  box(-HX - 0.5, 0, 1, 2 * HZ, 12, ground, 'outer');
  box(HX + 0.5, 0, 1, 2 * HZ, 12, ground, 'outer');
  for (const [x, z, w, d] of [[0, -HZ - 0.5, 2 * HX + 2, 1], [0, HZ + 0.5, 2 * HX + 2, 1], [-HX - 0.5, 0, 1, 2 * HZ], [HX + 0.5, 0, 1, 2 * HZ]]) {
    box(x, z, w, d, 40, 9, 'clip', { noShoot: true, invisible: true });
  }
  // Canal exits and bridges (1.6 m clearance underneath -> crouch only).
  stairs(-27, -3, 0, 1, 3, 7, 2 / 7, 0.6, -2);
  stairs(27, 3, 0, -1, 3, 7, 2 / 7, 0.6, -2);
  box(-10, 0, 3.5, 6, 0.4, -0.4, 'metal');
  box(12, 0, 3.5, 6, 0.4, -0.4, 'metal');
  box(-10, -2.6, 3.5, 0.3, 0.9, 0, 'rail');
  box(12, 2.6, 3.5, 0.3, 0.9, 0, 'rail');
  // Climb-out crates for the middle canal section (between the bridges).
  box(3, -2.3, 1.3, 1.3, 1.0, -2, 'crate');
  box(-4, 2.3, 1.3, 1.3, 1.0, -2, 'crate');

  // --- North container yard ---
  const cont = (x, z, w, d, levels, mats) => {
    for (let i = 0; i < levels; i++) box(x, z, w, d, 2.6, i * 2.6, mats[i % mats.length]);
  };
  cont(-20, -18, 6, 2.5, 2, ['containerBlue', 'containerRed']);
  cont(-20, -14.5, 6, 2.5, 1, ['containerYellow']);
  box(-16.3, -12.6, 1.3, 1.3, 1.3, 0, 'crate');
  cont(-6, -17, 2.5, 6, 1, ['containerRed']);
  box(-6, -12.9, 1.2, 1.2, 1.2, 0, 'crate');
  cont(6, -19, 2.5, 6, 2, ['containerYellow', 'containerBlue']);
  cont(8.5, -19, 2.5, 6, 1, ['containerRed']);
  box(10.4, -15.4, 1.3, 1.3, 1.3, 0, 'crate');
  cont(20, -9, 6, 2.5, 1, ['containerBlue']);
  cont(21, -21, 6, 2.5, 2, ['containerRed', 'containerYellow']);
  box(-27, -9, 1.4, 1.4, 1.4, 0, 'crate');
  box(-27, -9, 1, 1, 1, 1.4, 'crate');
  box(-12, -7, 4, 0.6, 1.2, 0, 'trim');
  box(4, -7.5, 0.6, 4, 1.2, 0, 'trim');
  box(26, -14, 1.4, 1.4, 1.4, 0, 'crate');

  // --- South warehouse with roof access ---
  const roofY = 4.5;
  wallX(-26, -6, 12.25, 0.5, roofY, [
    { x0: -23, x1: -20, y0: 0, y1: 2.8 }, { x0: -17.5, x1: -15, y0: 1.2, y1: 2.4 },
    { x0: -12.5, x1: -9.5, y0: 0, y1: 2.8 },
  ], 'wall');
  wallX(-26, -6, 23.75, 0.5, roofY, [{ x0: -18, x1: -14, y0: 1.3, y1: 2.5 }], 'wall');
  wallZ(12, 24, -25.75, 0.5, roofY, [{ z0: 16.5, z1: 19.5, y0: 0, y1: 2.8 }], 'wall');
  wallZ(12, 24, -6.25, 0.5, roofY, [{ z0: 14, z1: 17, y0: 0, y1: 2.8 }], 'wall');
  box(-16, 18, 20, 12, 0.45, roofY, 'roof');
  box(-21, 20.5, 1.4, 1.4, 1.4, 0, 'crate');
  box(-11, 15.5, 1.3, 1.3, 1.3, 0, 'crate');
  box(-16, 19, 3.5, 0.5, 1.15, 0, 'trim');
  stairs(-6, 21.5, 1, 0, 3, 15, 0.33, 0.45, 0);
  box(-19, 12.6, 14, 0.3, 0.8, roofY + 0.45, 'rail');        // roof parapet (cover)

  // --- Crane tower: platform at 5 m, stairs from the back ---
  const pY = 5;
  box(14, 14, 6, 6, 0.4, pY - 0.4, 'catwalk');
  for (const [x, z] of [[11.3, 11.3], [16.7, 11.3], [11.3, 16.7], [16.7, 16.7]]) box(x, z, 0.6, 0.6, pY - 0.4, 0, 'metal');
  stairs(14, 17, 0, 1, 2.6, 15, 1 / 3, 0.45, 0);
  box(14, 11.15, 6, 0.3, 1.0, pY, 'rail');
  box(11.15, 13, 0.3, 4, 1.0, pY, 'rail');
  box(16.85, 13, 0.3, 4, 1.0, pY, 'rail');

  cont(3, 17, 2.5, 6, 1, ['containerBlue']);
  cont(23, 7, 6, 2.5, 1, ['containerYellow']);
  box(-2, 6.5, 1.3, 1.3, 1.3, 0, 'crate');
  box(25, 18, 1.4, 1.4, 1.4, 0, 'crate');
  box(4.5, 9, 0.6, 4, 1.2, 0, 'trim');

  const pads = [
    { x: 1.5, z: -12.5, r: 0.9, y: 0, vy: 16, vx: 3.7, vz: -4.2 },
    { x: -2.5, z: 10.5, r: 0.9, y: 0, vy: 15, vx: -5, vz: 3.6 },
  ];
  const spawns = [
    [-26, -22], [-12, -23], [2, -24], [14, -23], [26, -24], [-26, -5.5], [26, -5.5], [14, -9],
    [-24, 8], [-16, 16], [-10, 21], [4, 23], [8, 7], [26, 22], [-28, 22], [-2, -2, -2],
  ].map(([x, z, y = 0]) => ({ x, y, z, yaw: Math.atan2(x, z) }));

  return {
    id: 'docks', name: 'DOCKS', floorY: ground,
    hills: [[-16, 18], [-12, -17], [14, -14], [14, 14, 5], [0, -6]],
    bounds: { minX: -HX - 1, maxX: HX + 1, minZ: -HZ - 1, maxZ: HZ + 1 },
    solids: B.solids, jumpPads: pads, spawns,
  };
}

// Characters are drawn ~12% larger than the collider, so layouts are
// stretched horizontally (heights untouched: steps, jumps and cover heights
// keep their tuning). Pad pushes scale too, so landings stay on target.
export const MAP_SCALE = 1.25;
function scaleMap(m, S = MAP_SCALE) {
  m.solids = m.solids.map(b => ({ ...b, x: b.x * S, z: b.z * S, w: b.w * S, d: b.d * S }));
  m.jumpPads = m.jumpPads.map(p => ({ ...p, x: p.x * S, z: p.z * S, vx: (p.vx || 0) * S, vz: (p.vz || 0) * S, r: p.r * 1.1 }));
  m.spawns = m.spawns.map(sp => ({ ...sp, x: sp.x * S, z: sp.z * S }));
  m.hills = (m.hills || []).map(([x, z, y = 0]) => ({ x: x * S, y, z: z * S }));
  const b = m.bounds;
  m.bounds = { minX: b.minX * S, maxX: b.maxX * S, minZ: b.minZ * S, maxZ: b.maxZ * S };
  return m;
}

export const MAPS = {
  foundry: scaleMap(buildFoundry()), docks: scaleMap(buildDocks()),
  citadel: scaleMap(buildCitadel()), outpost: scaleMap(buildOutpost()), skyline: scaleMap(buildSkyline()),
};
export const MAP_ROTATION = ['foundry', 'citadel', 'docks', 'outpost', 'skyline'];
export const DEFAULT_MAP = 'foundry';
export const getMap = id => MAPS[id] || MAPS[DEFAULT_MAP];
