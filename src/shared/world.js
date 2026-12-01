// Static collision world: axis aligned boxes in a uniform XZ grid.
// One instance is built from a map definition on both client and server so
// prediction, bot navigation, line of sight and hit validation all agree.

import { rayAabb, aabbNormalAt } from './math.js';

const CELL = 4;

export class CollisionWorld {
  constructor(map) {
    this.map = map;
    // ghost boxes are decoration only (drawn, never collided with).
    this.boxes = map.solids.filter(s => !s.ghost).map((s, i) => ({
      id: i,
      minX: s.x - s.w / 2, maxX: s.x + s.w / 2,
      minY: s.y, maxY: s.y + s.h,
      minZ: s.z - s.d / 2, maxZ: s.z + s.d / 2,
      noShoot: !!s.noShoot,   // e.g. invisible boundary clip walls block movement only
      stair: !!s.stair,
      stamp: 0,
    }));
    this.pads = (map.jumpPads || []).map(p => ({
      minX: p.x - p.r, maxX: p.x + p.r, minZ: p.z - p.r, maxZ: p.z + p.r,
      y: p.y, vx: p.vx || 0, vz: p.vz || 0, vy: p.vy, aim: !!p.aim,
    }));
    this.bounds = map.bounds; // {minX,maxX,minZ,maxZ}
    this._stamp = 0;
    this._buildGrid();
  }

  _buildGrid() {
    const b = this.bounds;
    this.gx0 = Math.floor((b.minX - 8) / CELL);
    this.gz0 = Math.floor((b.minZ - 8) / CELL);
    this.gw = Math.ceil((b.maxX + 8) / CELL) - this.gx0 + 1;
    this.gd = Math.ceil((b.maxZ + 8) / CELL) - this.gz0 + 1;
    this.cells = new Array(this.gw * this.gd);
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = [];
    for (const box of this.boxes) {
      const [x0, x1, z0, z1] = this._cellRange(box.minX, box.maxX, box.minZ, box.maxZ);
      for (let gz = z0; gz <= z1; gz++)
        for (let gx = x0; gx <= x1; gx++) this.cells[gz * this.gw + gx].push(box);
    }
  }

  _cellRange(minX, maxX, minZ, maxZ) {
    const cx = v => Math.max(0, Math.min(this.gw - 1, Math.floor(v / CELL) - this.gx0));
    const cz = v => Math.max(0, Math.min(this.gd - 1, Math.floor(v / CELL) - this.gz0));
    return [cx(minX), cx(maxX), cz(minZ), cz(maxZ)];
  }

  // Collect boxes whose XZ footprint overlaps the query rectangle.
  query(minX, maxX, minZ, maxZ, out) {
    out.length = 0;
    const stamp = ++this._stamp;
    const [x0, x1, z0, z1] = this._cellRange(minX, maxX, minZ, maxZ);
    for (let gz = z0; gz <= z1; gz++) {
      for (let gx = x0; gx <= x1; gx++) {
        const cell = this.cells[gz * this.gw + gx];
        for (let i = 0; i < cell.length; i++) {
          const b = cell[i];
          if (b.stamp === stamp) continue;
          b.stamp = stamp;
          out.push(b);
        }
      }
    }
    return out;
  }

  // Is an AABB intersecting any solid? (strict, small epsilon)
  overlaps(minX, minY, minZ, maxX, maxY, maxZ) {
    const list = this.query(minX, maxX, minZ, maxZ, _tmp);
    const e = 1e-4;
    for (const b of list) {
      if (minX < b.maxX - e && maxX > b.minX + e && minY < b.maxY - e && maxY > b.minY + e &&
          minZ < b.maxZ - e && maxZ > b.minZ + e) return true;
    }
    return false;
  }

  // Ray against world. Returns {dist, x,y,z, normal, box} or null.
  // Walks the grid with a DDA so long shots stay cheap.
  raycast(ox, oy, oz, dx, dy, dz, maxDist, out = {}) {
    let best = maxDist;
    let bestBox = null;
    const stamp = ++this._stamp;
    // DDA over XZ cells.
    let gx = Math.floor(ox / CELL) - this.gx0;
    let gz = Math.floor(oz / CELL) - this.gz0;
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = Math.abs(dx) > 1e-9 ? Math.abs(CELL / dx) : Infinity;
    const tDeltaZ = Math.abs(dz) > 1e-9 ? Math.abs(CELL / dz) : Infinity;
    const cellMinX = (gx + this.gx0) * CELL;
    const cellMinZ = (gz + this.gz0) * CELL;
    let tMaxX = Math.abs(dx) > 1e-9 ? ((dx > 0 ? cellMinX + CELL : cellMinX) - ox) / dx : Infinity;
    let tMaxZ = Math.abs(dz) > 1e-9 ? ((dz > 0 ? cellMinZ + CELL : cellMinZ) - oz) / dz : Infinity;
    let t = 0;
    for (let guard = 0; guard < 512; guard++) {
      if (gx >= 0 && gz >= 0 && gx < this.gw && gz < this.gd) {
        const cell = this.cells[gz * this.gw + gx];
        for (let i = 0; i < cell.length; i++) {
          const b = cell[i];
          if (b.stamp === stamp) continue;
          b.stamp = stamp;
          if (b.noShoot) continue;
          const d = rayAabb(ox, oy, oz, dx, dy, dz, b, best);
          if (d >= 0 && d < best) { best = d; bestBox = b; }
        }
      }
      // Nothing beyond the current cell boundary can be closer than best.
      t = Math.min(tMaxX, tMaxZ);
      if (t > best) break;
      if (tMaxX < tMaxZ) { gx += stepX; tMaxX += tDeltaX; } else { gz += stepZ; tMaxZ += tDeltaZ; }
      if (gx < -1 || gz < -1 || gx > this.gw || gz > this.gd) break;
    }
    // Floor plane (y = 0) for maps without an explicit floor box.
    if (this.map.floorY !== undefined && dy < -1e-6) {
      const d = (this.map.floorY - oy) / dy;
      if (d >= 0 && d < best) {
        best = d; bestBox = FLOOR_SENTINEL;
      }
    }
    if (!bestBox) return null;
    out.dist = best;
    out.x = ox + dx * best;
    out.y = oy + dy * best;
    out.z = oz + dz * best;
    out.box = bestBox;
    out.normal = bestBox === FLOOR_SENTINEL ? { x: 0, y: 1, z: 0 } : aabbNormalAt(bestBox, out.x, out.y, out.z);
    return out;
  }

  // Line of sight between two points.
  visible(ax, ay, az, bx, by, bz) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return true;
    return !this.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - 0.05, _rayTmp);
  }

  // Highest walkable surface under a point (within maxDrop), used by spawns/nav.
  groundHeight(x, z, fromY, halfWidth = 0) {
    let best = this.map.floorY ?? -Infinity;
    const list = this.query(x - halfWidth, x + halfWidth, z - halfWidth, z + halfWidth, _tmp);
    for (const b of list) {
      if (x + halfWidth <= b.minX || x - halfWidth >= b.maxX || z + halfWidth <= b.minZ || z - halfWidth >= b.maxZ) continue;
      if (b.maxY <= fromY + 1e-3 && b.maxY > best) best = b.maxY;
    }
    return best;
  }

  padAt(x, y, z) {
    for (const p of this.pads) {
      if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ && Math.abs(y - p.y) < 0.25) return p;
    }
    return null;
  }
}

const FLOOR_SENTINEL = { id: -1, floor: true };
const _tmp = [];
const _rayTmp = {};
