// Map construction kit shared by every map module. Everything solid is an
// axis aligned box: { x, z (center), y (bottom), w, d, h, mat, ...flags }.
// Flags: stair (nav/step logic), noShoot (blocks movement only), invisible
// (collision only, not drawn), ghost (drawn only, no collision).

export function builder() {
  const solids = [];
  const box = (x, z, w, d, h, y = 0, mat = 'concrete', extra = {}) => {
    solids.push({ x, z, w, d, h, y, mat, ...extra });
  };
  // Stairs that climb toward (x0,z0) from direction (dx,dz) (unit axis vector
  // pointing AWAY from the top). The top step is flush with baseY+count*rise.
  const stairs = (x0, z0, dx, dz, width, count, rise, run, baseY = 0, mat = 'stairs') => {
    for (let k = 0; k < count; k++) {
      const top = baseY + rise * (count - k);
      const mid = (k + 0.5) * run;
      const cx = x0 + dx * mid, cz = z0 + dz * mid;
      const w = dx !== 0 ? run : width;
      const d = dz !== 0 ? run : width;
      box(cx, cz, w, d, top - baseY, baseY, mat, { stair: true });
    }
  };
  // Wall along X (horizontal in top view) with openings [{x0,x1,y0,y1}].
  const wallX = (x0, x1, z, t, h, openings = [], mat = 'wall', y = 0) => {
    const cuts = openings.slice().sort((a, b) => a.x0 - b.x0);
    let cursor = x0;
    for (const o of cuts) {
      if (o.x0 > cursor) box((cursor + o.x0) / 2, z, o.x0 - cursor, t, h, y, mat);
      if (o.y0 > 0) box((o.x0 + o.x1) / 2, z, o.x1 - o.x0, t, o.y0, y, mat);
      if (o.y1 < h) box((o.x0 + o.x1) / 2, z, o.x1 - o.x0, t, h - o.y1, y + o.y1, mat);
      cursor = o.x1;
    }
    if (x1 > cursor) box((cursor + x1) / 2, z, x1 - cursor, t, h, y, mat);
  };
  const wallZ = (z0, z1, x, t, h, openings = [], mat = 'wall', y = 0) => {
    const cuts = openings.slice().sort((a, b) => a.z0 - b.z0);
    let cursor = z0;
    for (const o of cuts) {
      if (o.z0 > cursor) box(x, (cursor + o.z0) / 2, t, o.z0 - cursor, h, y, mat);
      if (o.y0 > 0) box(x, (o.z0 + o.z1) / 2, t, o.z1 - o.z0, o.y0, y, mat);
      if (o.y1 < h) box(x, (o.z0 + o.z1) / 2, t, o.z1 - o.z0, h - o.y1, y + o.y1, mat);
      cursor = o.z1;
    }
    if (z1 > cursor) box(x, (cursor + z1) / 2, t, z1 - cursor, h, y, mat);
  };
  return { solids, box, stairs, wallX, wallZ };
}

// Outer walls + invisible clip above them so jump pads can't escape the arena.
export function arenaWalls(B, HX, HZ, y0, h, mat = 'outer', clipTop = 40) {
  const { box } = B;
  box(0, -HZ - 0.5, 2 * HX + 2, 1, h, y0, mat);
  box(0, HZ + 0.5, 2 * HX + 2, 1, h, y0, mat);
  box(-HX - 0.5, 0, 1, 2 * HZ, h, y0, mat);
  box(HX + 0.5, 0, 1, 2 * HZ, h, y0, mat);
  for (const [x, z, w, d] of [[0, -HZ - 0.5, 2 * HX + 2, 1], [0, HZ + 0.5, 2 * HX + 2, 1], [-HX - 0.5, 0, 1, 2 * HZ], [HX + 0.5, 0, 1, 2 * HZ]]) {
    box(x, z, w, d, clipTop, y0 + h, 'clip', { noShoot: true, invisible: true });
  }
}

// Axis-aligned rectangle given by its edges instead of centre + size.
export function rect(B, x0, x1, z0, z1, y, h, mat, extra) {
  B.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, h, y, mat, extra);
}

// Crenellated parapet openings for wallX/wallZ: notches of `notch` metres
// every `pitch` metres between a and b, cut down to `low` metres.
export function crenels(a, b, pitch = 2.4, notch = 1.2, low = 0.5, top = 1.0) {
  const out = [];
  for (let p = a + (pitch - notch) / 2; p + notch <= b; p += pitch) out.push({ x0: p, x1: p + notch, z0: p, z1: p + notch, y0: low, y1: top + 1 });
  return out;
}
