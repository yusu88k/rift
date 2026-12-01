// Additional maps (built unscaled, MAP_SCALE is applied in maps.js).
//   CITADEL  sunset stone keep: three floors, open atrium, ramparts, bridges.
//   OUTPOST  desert village: market street, climbable flat roofs, plateau fort.
//   SKYLINE  night rooftops: gaps to the void, bridges, pads onto the HQ.
// Heights follow the movement tuning: step 0.62, jump ~1.45, door 2.8.

import { builder, arenaWalls, rect, crenels } from './map-builder.js';

const faceCentre = ([x, z, y = 0]) => ({ x, y, z, yaw: Math.atan2(x, z) });

// ---------------------------------------------------------------- CITADEL
export function buildCitadel() {
  const B = builder();
  const { box, stairs, wallX, wallZ } = B;
  const H = 22;
  const K = 7, T = 0.5;          // keep half-size, wall thickness
  const F2 = 3.6, RF = 7.2;      // second floor and roof walking heights

  box(0, 0, 2 * H + 4, 2 * H + 4, 1, -1, 'flagstone');
  arenaWalls(B, H, H, 0, 11, 'stoneDark');

  // --- Keep walls: ground floor (0..3.2) and upper floor (3.2..6.8) ---
  const door = { x0: -1.5, x1: 1.5, y0: 0, y1: 2.8 };
  const gWin = [{ x0: -5, x1: -3.5, y0: 1.2, y1: 2.2 }, { x0: 3.5, x1: 5, y0: 1.2, y1: 2.2 }];
  const uOpen = [
    { x0: -4.5, x1: -2.2, y0: 1.2, y1: 2.6 }, { x0: 2.2, x1: 4.5, y0: 1.2, y1: 2.6 },
    { x0: -1, x1: 1, y0: 0.4, y1: 3.2 }, // balcony door onto the bridge
  ];
  for (const sz of [-1, 1]) {
    wallX(-K - T / 2, K + T / 2, sz * K, T, 3.2, [...gWin, door], 'stone');
    wallX(-K - T / 2, K + T / 2, sz * K, T, 3.6, uOpen, 'stone', 3.2);
  }
  const zOpen = sx => [
    sx < 0 ? { z0: -5, z1: -2.5, y0: 0, y1: 2.8 } : { z0: 2.5, z1: 5, y0: 0, y1: 2.8 },
    sx < 0 ? { z0: 3, z1: 5, y0: 1.2, y1: 2.2 } : { z0: -5, z1: -3, y0: 1.2, y1: 2.2 },
  ];
  for (const sx of [-1, 1]) {
    wallZ(-K + T / 2, K - T / 2, sx * K, T, 3.2, zOpen(sx), 'stone');
    wallZ(-K + T / 2, K - T / 2, sx * K, T, 3.6, [{ z0: -4.5, z1: -2.2, y0: 1.2, y1: 2.6 }, { z0: 2.2, z1: 4.5, y0: 1.2, y1: 2.6 }], 'stone', 3.2);
  }
  // Banners on the outside of the upper walls (decor only).
  for (const sz of [-1, 1]) for (const x of [-4.2, 4.2]) box(x * 0.82, sz * (K + T / 2 + 0.03), 1.1, 0.05, 2.6, 3.4, 'banner', { ghost: true });

  // --- Second floor slab (y 3.2..3.6) around the atrium and stair holes ---
  const slab = (x0, x1, z0, z1) => rect(B, x0, x1, z0, z1, F2 - 0.4, 0.4, 'plank');
  slab(-6.75, 6.75, -6.75, -2.5);
  slab(-4.25, 6.75, 2.5, 6.75);
  slab(-6.75, -4.25, 4.4, 6.75);
  slab(-4.25, -2.5, -2.5, 2.5);
  slab(-6.75, -4.25, -2.5, -1.2);
  slab(2.5, 6.75, -2.5, 2.5);
  // Atrium rails (jump them to drop into the hall).
  rect(B, -2.5, 2.5, -2.6, -2.4, F2, 1.0, 'plank');
  rect(B, -2.5, 2.5, 2.4, 2.6, F2, 1.0, 'plank');
  rect(B, -2.6, -2.4, -2.4, 2.4, F2, 1.0, 'plank');
  rect(B, 2.4, 2.6, -2.4, 2.4, F2, 1.0, 'plank');
  for (const [x, z] of [[-2.95, -2.95], [2.95, -2.95], [-2.95, 2.95], [2.95, 2.95]]) box(x, z, 0.7, 0.7, F2 - 0.4, 0, 'stone');
  box(0, 0, 1.6, 1.6, 1.0, 0, 'stone');
  box(0, 0, 0.6, 0.6, 1.4, 1.0, 'banner');
  // Interior cover: ground floor and upper floor.
  box(4.5, -4.8, 1.3, 1.3, 1.3, 0, 'crate');
  box(-3.8, 5.2, 1.3, 1.3, 1.3, 0, 'crate');
  box(-3.8, 5.2, 1.0, 1.0, 1.0, 1.3, 'crate');
  box(-4.6, -4.8, 2.2, 0.6, 1.1, F2, 'plank');
  box(4.0, 5.2, 0.6, 2.2, 1.1, F2, 'plank');

  // --- Stairs: ground -> second floor (west), second -> roof (east) ---
  stairs(-5.4, -1.2, 0, 1, 2, 12, 0.3, 0.45, 0, 'stoneStairs');
  stairs(5.4, 1.2, 0, -1, 2, 12, 0.3, 0.45, F2, 'stoneStairs');

  // --- Roof (y 6.8..7.2), open skylight over the atrium, crenellated ---
  const roof = (x0, x1, z0, z1) => rect(B, x0, x1, z0, z1, RF - 0.4, 0.4, 'flagstone');
  roof(-7.25, 7.25, -7.25, -4.4);
  roof(-7.25, 4.25, -4.4, -2.5);
  roof(6.75, 7.25, -4.4, 1.2);
  roof(-7.25, -2.5, -2.5, 2.5);
  roof(2.5, 4.25, -2.5, 1.2);
  roof(2.5, 7.25, 1.2, 2.5);
  roof(-7.25, 7.25, 2.5, 7.25);
  for (const sz of [-1, 1]) wallX(-7.25, 7.25, sz * 7.05, 0.4, 1.0, crenels(-7.25, 7.25), 'stone', RF);
  for (const sx of [-1, 1]) wallZ(-6.85, 6.85, sx * 7.05, 0.4, 1.0, crenels(-6.85, 6.85), 'stone', RF);
  for (const [x, z] of [[-6.2, -6.2], [6.2, 6.2]]) box(x, z, 1.2, 1.2, 1.5, RF, 'stone');

  // --- Bridges from the balcony doors to the ramparts ---
  for (const sz of [-1, 1]) {
    rect(B, -1.2, 1.2, sz < 0 ? -19 : 7.25, sz < 0 ? -7.25 : 19, F2 - 0.4, 0.4, 'plank');
    for (const sx of [-1, 1]) rect(B, sx * 1.2 - 0.08, sx * 1.2 + 0.08, sz < 0 ? -18.8 : 7.6, sz < 0 ? -7.6 : 18.8, F2, 0.9, 'plank');
    // Rampart along the outer wall with stairs at both ends.
    rect(B, -16, 16, sz < 0 ? -22 : 19, sz < 0 ? -19 : 22, 0, F2, 'stone');
    const cut = [{ x0: -1.3, x1: 1.3, y0: 0, y1: 2 }, ...crenels(-16, -1.3), ...crenels(1.3, 16)];
    wallX(-16, 16, sz * 19.12, 0.25, 0.9, cut, 'stone', F2);
    for (const sx of [-1, 1]) stairs(sx * 16, sz * 20.5, sx, 0, 3, 12, 0.3, 0.45, 0, 'stoneStairs');
    box(0, sz * 13, 5, 0.6, 1.1, 0, 'stone'); // cover under the bridge
  }

  // --- Gatehouses east/west: 2.4 m platform, crenels toward the keep ---
  for (const sx of [-1, 1]) {
    rect(B, sx < 0 ? -20.5 : 15.5, sx < 0 ? -15.5 : 20.5, -5, 5, 0, 2.4, 'stone');
    wallZ(-5, 5, sx * 15.65, 0.3, 1.0, crenels(-5, 5, 2.5, 1.1), 'stone', 2.4);
    stairs(sx * 18, sx * 5, 0, sx, 2.5, 8, 0.3, 0.45, 0, 'stoneStairs');
  }

  // --- Courtyard cover ---
  const well = (x, z) => {
    rect(B, x - 1.2, x + 1.2, z - 1.2, z - 0.8, 0, 1.0, 'stone');
    rect(B, x - 1.2, x + 1.2, z + 0.8, z + 1.2, 0, 1.0, 'stone');
    rect(B, x - 1.2, x - 0.8, z - 0.8, z + 0.8, 0, 1.0, 'stone');
    rect(B, x + 0.8, x + 1.2, z - 0.8, z + 0.8, 0, 1.0, 'stone');
  };
  well(11, -11); well(-11, 11);
  for (const [x, z, h] of [[-10, -10, 2.6], [10, 10, 2.6], [-13.5, -8.5, 1.4], [13.5, 8.5, 1.4]]) box(x, z, 1, 1, h, 0, 'stone');
  for (const [x, z, s, y] of [
    [6, -16, 1.3, 0], [6, -16, 1.0, 1.3], [-6, 16, 1.3, 0], [-6, 16, 1.0, 1.3],
    [17.5, -11, 1.3, 0], [-17.5, 11, 1.3, 0], [11, -3, 1.3, 0], [-11, 3, 1.3, 0], [-16.5, -15.5, 1.2, 0], [16.5, 15.5, 1.2, 0],
  ]) box(x, z, s, s, s, y, 'crate');
  box(-4, -10, 2.5, 0.6, 1.1, 0, 'stone');
  box(4, 10, 2.5, 0.6, 1.1, 0, 'stone');

  // Jump pads in the side lanes launch onto the keep roof.
  const pads = [
    { x: 12, z: 4.5, r: 0.9, y: 0, vy: 20, vx: -6, vz: 0, aim: true },
    { x: -12, z: -4.5, r: 0.9, y: 0, vy: 20, vx: 6, vz: 0, aim: true },
  ];
  const spawns = [
    [-18, -15], [18, 15], [-18, 15], [18, -15], [-8, -17], [8, 17], [15, -8], [-15, 8],
    [-10, -20.5, F2], [10, 20.5, F2], [18, 0, 2.4], [-18, 0, 2.4],
    [-4.5, -4.2], [4.5, 4.5], [-4.5, -3.6, F2], [5.5, 4.5, F2], [0, -5.5, RF],
  ].map(faceCentre);

  return {
    id: 'citadel', name: 'CITADEL', floorY: 0, theme: 'sunset',
    hills: [[0, 0], [12, -8], [0, -20.5, 3.6], [-12, 8], [-4.8, 0, 7.2], [0, 20.5, 3.6]],
    bounds: { minX: -H - 1, maxX: H + 1, minZ: -H - 1, maxZ: H + 1 },
    solids: B.solids, jumpPads: pads, spawns,
  };
}

// ---------------------------------------------------------------- OUTPOST
// Flat-roofed house: walls, roof slab, parapet on three sides, exterior
// stairs along one side wall (`stair`: 'e' | 'w') arriving at the back.
function house(B, cx, cz, w, d, { doors = [], stair = 'e', back = -1 }) {
  const { box, stairs, wallX, wallZ } = B;
  const h = 3.0, t = 0.4, x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const doorX = { x0: cx - 0.8, x1: cx + 0.8, y0: 0, y1: 2.6 }, winX = { x0: cx - 0.7, x1: cx + 0.7, y0: 1.2, y1: 2.2 };
  const doorZ = { z0: cz - 0.8, z1: cz + 0.8, y0: 0, y1: 2.6 }, winZ = { z0: cz - 0.7, z1: cz + 0.7, y0: 1.2, y1: 2.2 };
  wallX(x0, x1, z0 + t / 2, t, h, [doors.includes('n') ? doorX : winX], 'plaster');
  wallX(x0, x1, z1 - t / 2, t, h, [doors.includes('s') ? doorX : winX], 'plaster');
  wallZ(z0 + t, z1 - t, x0 + t / 2, t, h, [doors.includes('w') ? doorZ : winZ], 'plaster');
  wallZ(z0 + t, z1 - t, x1 - t / 2, t, h, [doors.includes('e') ? doorZ : winZ], 'plaster');
  rect(B, x0, x1, z0, z1, h, 0.3, 'plasterTop');
  const top = h + 0.3;
  // Parapet everywhere except the stair side.
  rect(B, x0, x1, z0, z0 + 0.25, top, 0.55, 'plaster');
  rect(B, x0, x1, z1 - 0.25, z1, top, 0.55, 'plaster');
  if (stair !== 'w') rect(B, x0, x0 + 0.25, z0 + 0.25, z1 - 0.25, top, 0.55, 'plaster');
  if (stair !== 'e') rect(B, x1 - 0.25, x1, z0 + 0.25, z1 - 0.25, top, 0.55, 'plaster');
  const sx = stair === 'e' ? x1 + 0.8 : x0 - 0.8;
  // back = -1: top at the north end (house north of the street), +1: south.
  stairs(sx, back < 0 ? z0 + 0.3 : z1 - 0.3, 0, back < 0 ? 1 : -1, 1.6, 11, 0.3, 0.42, 0, 'sandStairs');
  box(cx + w * 0.2, cz + back * d * 0.15, 1.2, 1.2, 1.2, 0, 'crate');
}

function stall(B, x, z, face) {
  const { box } = B;
  box(x, z, 2.4, 1, 1.0, 0, 'crate');
  const az = z + face * 0.5;
  box(x, az, 3, 2.0, 0.12, 2.5, 'awning');
  for (const [dx, dz] of [[-1.4, -0.9], [1.4, -0.9], [-1.4, 0.9], [1.4, 0.9]]) box(x + dx, az + dz, 0.12, 0.12, 2.5, 0, 'palmTrunk');
}

export function buildOutpost() {
  const B = builder();
  const { box, stairs, wallX } = B;
  const HX = 30, HZ = 26;
  box(0, 0, 2 * HX + 4, 2 * HZ + 4, 1, -1, 'sand');
  arenaWalls(B, HX, HZ, 0, 10, 'sandstone');

  // --- Houses along the market street (z -4..4) ---
  house(B, -20, -10, 8, 8, { doors: ['s', 'w'], stair: 'e', back: -1 });
  house(B, -6, -10, 10, 8, { doors: ['s', 'n'], stair: 'e', back: -1 });
  house(B, 8, -10, 8, 8, { doors: ['s'], stair: 'e', back: -1 });
  house(B, 21, -10, 8, 8, { doors: ['s', 'w'], stair: 'e', back: -1 });
  house(B, -18, 10, 10, 8, { doors: ['n', 'e'], stair: 'w', back: 1 });
  house(B, -3, 10, 8, 8, { doors: ['n', 's'], stair: 'e', back: 1 });
  house(B, 11, 10, 10, 8, { doors: ['n'], stair: 'w', back: 1 });
  house(B, 24, 10, 6, 8, { doors: ['n', 's'], stair: 'w', back: 1 });

  // --- Street furniture: well, stalls, palms, gates ---
  rect(B, 0.3, 2.7, -1.2, -0.8, 0, 1.0, 'sandstone');
  rect(B, 0.3, 2.7, 0.8, 1.2, 0, 1.0, 'sandstone');
  rect(B, 0.3, 0.7, -0.8, 0.8, 0, 1.0, 'sandstone');
  rect(B, 2.3, 2.7, -0.8, 0.8, 0, 1.0, 'sandstone');
  for (const x of [-24, -9, 17]) stall(B, x, -3.3, 1);
  for (const x of [-20, -5, 19]) stall(B, x, 3.3, -1);
  for (const [x, z] of [[-11.5, 2.5], [13, -2.5]]) {
    box(x, z, 0.5, 0.5, 4, 0, 'palmTrunk');
    box(x, z, 3.2, 3.2, 0.45, 4, 'palm');
    box(x, z, 1.4, 4.4, 0.3, 4.1, 'palm', { ghost: true });
    box(x, z, 4.4, 1.4, 0.3, 4.1, 'palm', { ghost: true });
  }
  for (const sx of [-1, 1]) {
    box(sx * 27, -4.6, 1.2, 1.2, 4, 0, 'sandstone');
    box(sx * 27, 4.6, 1.2, 1.2, 4, 0, 'sandstone');
    box(sx * 27, 0, 1.2, 10.4, 0.8, 4, 'sandstone');
  }

  // --- North plateau with fort ruins and a watchtower ---
  rect(B, -HX, HX, -HZ, -20, 0, 2.4, 'sandstone');
  for (const x of [-9, 19]) stairs(x, -20, 0, 1, 3, 8, 0.3, 0.45, 0, 'sandStairs');
  for (const [x0, x1, h] of [[-27, -23, 2.6], [-21, -18, 1.3], [-16, -12, 2.2], [-10.5, -8, 1.2], [12, 15, 1.6], [24, 28, 2.4]]) {
    rect(B, x0, x1, -24.8, -24.2, 2.4, h, 'sandstone');
  }
  for (const [x, z] of [[-14, -22], [22, -22]]) box(x, z, 1.3, 1.3, 1.3, 2.4, 'crate');
  // Watchtower: platform at 5.4 on four pillars, stairs from the plateau.
  rect(B, 6, 10, -25, -21, 5.0, 0.4, 'plank');
  for (const [x, z] of [[6.3, -24.7], [9.7, -24.7], [6.3, -21.3], [9.7, -21.3]]) box(x, z, 0.5, 0.5, 2.6, 2.4, 'palmTrunk');
  stairs(6, -23, -1, 0, 1.8, 10, 0.3, 0.45, 2.4, 'sandStairs');
  rect(B, 6, 10, -25, -24.85, 5.4, 0.9, 'plank');
  rect(B, 9.85, 10, -24.85, -21, 5.4, 0.9, 'plank');
  rect(B, 7.2, 10, -21.15, -21, 5.4, 0.9, 'plank');

  // --- South dunes, wreck, arch ---
  const dune = (x, z) => {
    box(x, z, 8, 6, 0.5, 0, 'sand');
    box(x + 0.5, z, 5.5, 4, 0.5, 0.5, 'sand');
    box(x + 1, z + 0.3, 3, 2.4, 0.5, 1.0, 'sand');
  };
  dune(-12, 20); dune(13, 21.5); dune(-1, 22.5);
  box(-24, 19, 5.2, 2.3, 1.6, 0.4, 'rust');
  box(-20.6, 19, 1.8, 2.3, 2.2, 0.4, 'rust');
  for (const [x, z] of [[-25.6, 17.8], [-22.4, 17.8], [-25.6, 20.2], [-22.4, 20.2], [-20.6, 17.8], [-20.6, 20.2]]) box(x, z, 0.9, 0.35, 0.9, 0, 'tire');
  box(-27, 23, 1.3, 1.3, 1.3, 0, 'crate');
  box(2.3, 18.5, 1, 1, 3.2, 0, 'sandstone');
  box(5.7, 18.5, 1, 1, 3.2, 0, 'sandstone');
  box(4, 18.5, 5, 1, 0.6, 3.2, 'sandstone');
  box(24, 21, 1.4, 1.4, 1.4, 0, 'crate');
  box(25.4, 21, 1.2, 1.2, 1.2, 0, 'crate');

  const pads = [{ x: 2.2, z: -10, r: 0.9, y: 0, vy: 14, vx: 0, vz: -12, aim: true }];
  const spawns = [
    [-24, 0], [24, 0], [-8, 1.5], [8, -1.5], [-13.5, -10], [14.5, -10], [-10, 10], [18.5, 10],
    [-20, -10, 3.3], [11, 10, 3.3], [-18, -23, 2.4], [19.5, -22.5, 2.4], [8, -23, 5.4],
    [-6, 21], [20, 22], [-6, -10.5], [-18, 10.5],
  ].map(faceCentre);

  return {
    id: 'outpost', name: 'OUTPOST', floorY: 0, theme: 'desert',
    hills: [[-4, 0], [-18, -23, 2.4], [0, 21], [22, 0], [14, -22.5, 2.4], [-22, 0]],
    bounds: { minX: -HX - 1, maxX: HX + 1, minZ: -HZ - 1, maxZ: HZ + 1 },
    solids: B.solids, jumpPads: pads, spawns,
  };
}

// ---------------------------------------------------------------- SKYLINE
const SK_COLS = [[-28, -12], [-9, 9], [12, 28]];
const SK_ROWS = [[-24, -11], [-8, 8], [11, 24]];

export function buildSkyline() {
  const B = builder();
  const { box, stairs } = B;
  const HX = 28, HZ = 24, BASE = -24;
  const topOf = (i, j) => (i === 1 && j === 1 ? 2.4 : i === 1 || j === 1 ? 1.2 : 0);

  // Buildings: lit facade body + asphalt roof cap + neon edge strip.
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const [x0, x1] = SK_COLS[i], [z0, z1] = SK_ROWS[j];
    const top = topOf(i, j);
    rect(B, x0, x1, z0, z1, BASE, top - 0.3 - BASE, 'facade');
    rect(B, x0, x1, z0, z1, top - 0.3, 0.3, 'asphalt');
    const neon = (i + j) % 2 ? 'neonPink' : 'neonCyan';
    for (const [a, b, c, d] of [[x0, x1, z0, z0 + 0.08], [x0, x1, z1 - 0.08, z1], [x0, x0 + 0.08, z0, z1], [x1 - 0.08, x1, z0, z1]]) {
      rect(B, a, b, c, d, top - 0.42, 0.12, neon, { ghost: true });
    }
    // Parapets on the arena's outer edges.
    if (i === 0) rect(B, x0, x0 + 0.3, z0, z1, top, 1.0, 'concrete');
    if (i === 2) rect(B, x1 - 0.3, x1, z0, z1, top, 1.0, 'concrete');
    if (j === 0) rect(B, x0, x1, z0, z0 + 0.3, top, 1.0, 'concrete');
    if (j === 2) rect(B, x0, x1, z1 - 0.3, z1, top, 1.0, 'concrete');
  }
  // The street far below (decor only: falling in still kills).
  box(0, 0, 2 * HX + 8, 2 * HZ + 8, 0.5, BASE - 1, 'street', { ghost: true });
  // Clip around the arena so nobody leaves sideways.
  for (const [x, z, w, d] of [[0, -HZ - 0.5, 2 * HX + 2, 1], [0, HZ + 0.5, 2 * HX + 2, 1], [-HX - 0.5, 0, 1, 2 * HZ], [HX + 0.5, 0, 1, 2 * HZ]]) {
    box(x, z, w, d, 70, BASE - 6, 'clip', { noShoot: true, invisible: true });
  }

  // Bridges over the gaps. axis 'x': gap spans x a..b at z; 'z': spans z.
  // The low side gets two 0.6 m steps up to the bridge.
  const bridge = (axis, a, b, at, lowTop, highTop, lowFirst) => {
    const w = 2;
    if (axis === 'x') rect(B, a, b, at - w / 2, at + w / 2, highTop - 0.3, 0.3, 'catwalk');
    else rect(B, at - w / 2, at + w / 2, a, b, highTop - 0.3, 0.3, 'catwalk');
    if (highTop - lowTop > 0.01) {
      const edge = lowFirst ? a : b, dir = lowFirst ? -1 : 1;
      if (axis === 'x') stairs(edge, at, dir, 0, w, 2, (highTop - lowTop) / 2, 0.6, lowTop, 'catwalk');
      else stairs(at, edge, 0, dir, w, 2, (highTop - lowTop) / 2, 0.6, lowTop, 'catwalk');
    }
    // Rails.
    if (axis === 'x') { rect(B, a, b, at - w / 2 - 0.06, at - w / 2, highTop, 0.9, 'rail'); rect(B, a, b, at + w / 2, at + w / 2 + 0.06, highTop, 0.9, 'rail'); }
    else { rect(B, at - w / 2 - 0.06, at - w / 2, a, b, highTop, 0.9, 'rail'); rect(B, at + w / 2, at + w / 2 + 0.06, a, b, highTop, 0.9, 'rail'); }
  };
  for (const s of [-1, 1]) {
    // Corner (0) <-> edge (1.2) around the ring.
    bridge('x', -12, -9, s * 17.5, 0, 1.2, true);
    bridge('x', 9, 12, s * 17.5, 0, 1.2, false);
    bridge('z', -11, -8, s * 20, 0, 1.2, true);
    bridge('z', 8, 11, s * 20, 0, 1.2, false);
  }
  // Edge (1.2) <-> centre HQ (2.4), slightly off-centre so the lanes differ.
  bridge('z', -11, -8, 3, 1.2, 2.4, true);
  bridge('z', 8, 11, -3, 1.2, 2.4, false);
  bridge('x', -12, -9, -3, 1.2, 2.4, true);
  bridge('x', 9, 12, 3, 1.2, 2.4, false);

  // --- Rooftop props (cover). Corner props mirrored to all four corners ---
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const P = (x, z) => [sx * -x, sz * -z];
    let [x, z] = P(-24, -20); box(x, z, 1.6, 1.2, 1.2, 0, 'metal');
    [x, z] = P(-18.5, -21); box(x, z, 2.2, 2.2, 0.6, 0, 'metal'); box(x, z, 2, 2, 2.0, 0.6, 'tank');
    [x, z] = P(-22, -14); box(x, z, 1, 1, 0.9, 0, 'metal');
    [x, z] = P(-15, -19.5); box(x, z, 2.5, 1.5, 0.6, 0, 'glass');
    [x, z] = P(-25.5, -13); box(x, z, 1.3, 1.3, 1.3, 0, 'crate');
  }
  for (const sz of [-1, 1]) {
    // Edge blocks north/south: billboard frame + vents.
    box(0, sz * 22.6, 6, 0.4, 2.2, 1.2, 'billboard');
    box(-2.6, sz * 22.6, 0.25, 0.25, 4.2, 1.2, 'metal');
    box(2.6, sz * 22.6, 0.25, 0.25, 4.2, 1.2, 'metal');
    box(0, sz * 22.35, 6.2, 0.06, 0.08, 3.5, 'neonPink', { ghost: true });
    box(-5, sz * 15.5, 1.6, 1.2, 1.2, 1.2, 'metal');
    box(5.5, sz * 18.5, 1.6, 1.2, 1.2, 1.2, 'metal');
    box(3, sz * 13.2, 1, 1, 0.9, 1.2, 'metal');
  }
  for (const sx of [-1, 1]) {
    // Edge blocks east/west: helipad marking, crates, AC.
    box(sx * 20, 0, 6, 6, 0.02, 1.2, 'helipad', { ghost: true });
    box(sx * 24.5, -5, 1.3, 1.3, 1.3, 1.2, 'crate');
    box(sx * 24.5, -5, 1.0, 1.0, 1.0, 2.5, 'crate');
    box(sx * 15.5, 4.5, 1.6, 1.2, 1.2, 1.2, 'metal');
    box(sx * 22, 5.5, 2.5, 0.6, 1.1, 1.2, 'concrete');
  }
  // Centre HQ: stairwell block with a perch on top (crate step), low walls.
  box(0, 0, 3, 3, 2.6, 2.4, 'concrete');
  box(0, 0, 3.1, 3.1, 0.1, 5.0, 'neonCyan', { ghost: true });
  box(2.2, 0.2, 1.2, 1.2, 1.2, 2.4, 'crate');
  box(0, 0.9, 0.15, 0.15, 3, 5.0, 'metal');
  for (const [x, z, w, d] of [[-6, -5.5, 2.5, 0.6], [6, 5.5, 2.5, 0.6], [5.5, -6, 0.6, 2.5], [-5.5, 6, 0.6, 2.5]]) box(x, z, w, d, 1.1, 2.4, 'concrete');

  // Corner pads launch diagonally onto the HQ.
  const pads = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pads.push({ x: sx * 15, z: sz * 14, r: 0.9, y: 0, vy: 14, vx: -sx * 11.2, vz: -sz * 11.2, aim: true });

  const spawns = [
    [-20, -18], [20, 18], [-20, 18], [20, -18], [-24, -22.5], [24, 22.5],
    [0, -17, 1.2], [0, 17, 1.2], [-20, 0, 1.2], [20, 0, 1.2], [-6, -18, 1.2], [7.5, 16, 1.2],
    [-4, -4, 2.4], [4, 4, 2.4], [-24, 6, 1.2], [24, -6, 1.2],
  ].map(faceCentre);

  return {
    id: 'skyline', name: 'SKYLINE', theme: 'night', killY: -10,
    hills: [[-4, 4, 2.4], [-20, -18], [20, 0, 1.2], [20, 18], [0, -17, 1.2], [-20, 18], [-20, 0, 1.2], [20, -18], [0, 17, 1.2]],
    bounds: { minX: -HX - 1, maxX: HX + 1, minZ: -HZ - 1, maxZ: HZ + 1 },
    solids: B.solids, jumpPads: pads, spawns,
  };
}
