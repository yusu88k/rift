// 2.5D navigation grid generated from the collision world. Each 1m cell can
// hold several walkable layers (floor, platform tops, catwalks). Edges cover
// walking (incl. stairs), dropping down, small jumps and jump pads.

import { PLAYER, MOVE } from './constants.js';
import { createMoveState, simulateMove } from './movement.js';

const CELL = 1;
const CLEAR = 0.32;     // half width used for standing clearance
export const EDGE = { WALK: 0, DROP: 1, JUMP: 2, PAD: 3 };
const MIN_SUPPORT = 0.1;  // m² of floor under the footprint (~22%)

class MinHeap {
  constructor() { this.a = []; }
  push(n, f) { const a = this.a; a.push([f, n]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top[1];
  }
  get size() { return this.a.length; }
}

export class NavGrid {
  constructor(world) {
    this.world = world;
    const b = world.bounds;
    this.x0 = Math.floor(b.minX); this.z0 = Math.floor(b.minZ);
    this.w = Math.ceil(b.maxX - b.minX); this.d = Math.ceil(b.maxZ - b.minZ);
    this.nodes = [];
    this.cells = new Array(this.w * this.d);
    this._build();
  }

  _standable(x, y, z) {
    return !this.world.overlaps(x - CLEAR, y + 0.02, z - CLEAR, x + CLEAR, y + PLAYER.height, z + CLEAR);
  }

  _build() {
    const world = this.world;
    const tops = [];
    const stairTops = new Set();
    for (let cz = 0; cz < this.d; cz++) {
      for (let cx = 0; cx < this.w; cx++) {
        const x = this.x0 + cx + 0.5, z = this.z0 + cz + 0.5;
        tops.length = 0;
        stairTops.clear();
        // Candidate surfaces: any top inside the player's footprint. On steep
        // stairs the footprint spans two steps and the player rests on the
        // higher one, so a centre-point sample would reject the cell.
        // Footprint slightly wider than the clearance box: a top that blocks
        // clearance must also be a candidate support (fixes steep stair cells).
        const F = CLEAR + 0.02;
        const list = world.query(x - F, x + F, z - F, z + F, []);
        // Support area per surface height: thin tops (railings, sign edges)
        // can hold a player in the physics but are not places to walk.
        const area = new Map();
        for (const bx of list) {
          if (x + F > bx.minX && x - F < bx.maxX && z + F > bx.minZ && z - F < bx.maxZ && bx.maxY < 9) {
            const y = Math.round(bx.maxY * 100) / 100;
            tops.push(bx.maxY);
            if (bx.stair) stairTops.add(y);
            const a = (Math.min(x + F, bx.maxX) - Math.max(x - F, bx.minX)) * (Math.min(z + F, bx.maxZ) - Math.max(z - F, bx.minZ));
            area.set(y, (area.get(y) || 0) + a);
          }
        }
        const layer = [];
        for (const y of [...new Set(tops.map(v => Math.round(v * 100) / 100))]) {
          if (!stairTops.has(y) && area.get(y) < MIN_SUPPORT) continue;
          if (this._standable(x, y, z)) {
            const n = { id: this.nodes.length, x, y, z, cx, cz, edges: [], stair: stairTops.has(y) };
            this.nodes.push(n);
            layer.push(n);
          }
        }
        this.cells[cz * this.w + cx] = layer;
      }
    }
    // Neighbour edges.
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const n of this.nodes) {
      for (const [dx, dz] of dirs) {
        const others = this._cell(n.cx + dx, n.cz + dz);
        if (!others) continue;
        for (const o of others) {
          const dy = o.y - n.y;
          let type = -1;
          // Steep stairs rise more than one step per 1 m cell; the movement
          // code climbs them step by step, so treat stair-to-stair as walkable.
          const stepLimit = (n.stair || o.stair) ? 0.95 : MOVE.stepHeight;
          if (Math.abs(dy) <= stepLimit) type = EDGE.WALK;
          else if (dy < 0 && dy >= -4.5) type = EDGE.DROP;
          else if (dy > 0 && dy <= 1.05 && dx * dz === 0) type = EDGE.JUMP;
          if (type < 0) continue;
          if (dx !== 0 && dz !== 0) {
            // No corner cutting: both orthogonal cells must be passable at this height.
            if (!this._layerNear(n.cx + dx, n.cz, n.y) || !this._layerNear(n.cx, n.cz + dz, n.y)) continue;
          }
          // Headroom check at the transition (higher of the two surfaces).
          const mx = (n.x + o.x) / 2, mz = (n.z + o.z) / 2, my = Math.max(n.y, o.y);
          if (type === EDGE.WALK && !this._standable(mx, my, mz)) continue;
          const len = Math.hypot(dx, dz, dy * 0.5);
          const cost = len * (type === EDGE.JUMP ? 2.5 : type === EDGE.DROP ? 1.3 : 1);
          n.edges.push({ to: o.id, type, cost });
        }
      }
    }
    // Jump pads: simulate the launch to find the landing node.
    for (const pad of this.world.pads) {
      const px = (pad.minX + pad.maxX) / 2, pz = (pad.minZ + pad.maxZ) / 2;
      const from = this.nearest(px, pad.y, pz);
      const s = createMoveState(px, pad.y + 0.01, pz);
      s.onGround = true;
      for (let i = 0; i < 240; i++) {
        simulateMove(s, { dt: 1 / 60, yaw: 0, pitch: 0, mx: 0, mz: 0, buttons: 0 }, this.world);
        if (i > 10 && s.onGround) break;
      }
      const to = this.nearest(s.x, s.y, s.z);
      if (from && to && to.id !== from.id) from.edges.push({ to: to.id, type: EDGE.PAD, cost: 4 });
    }
  }

  _cell(cx, cz) {
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.d) return null;
    return this.cells[cz * this.w + cx];
  }

  _layerNear(cx, cz, y) {
    const c = this._cell(cx, cz);
    return !!c && c.some(o => Math.abs(o.y - y) <= MOVE.stepHeight);
  }

  // Node under/near a world position (prefers the layer at or just below y).
  nearest(x, y, z) {
    const cx = Math.floor(x - this.x0), cz = Math.floor(z - this.z0);
    let best = null, bestScore = Infinity;
    for (let r = 0; r <= 3; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const c = this._cell(cx + dx, cz + dz);
          if (!c) continue;
          for (const n of c) {
            const dyp = y - n.y;
            const score = Math.hypot(n.x - x, n.z - z) + (dyp < -0.7 ? 20 : Math.abs(dyp) * 1.5);
            if (score < bestScore) { bestScore = score; best = n; }
          }
        }
      }
      if (best && bestScore < r + 1) break;
    }
    return best;
  }

  // A* returning an array of { x, y, z, type } (type = edge used to reach it).
  findPath(fromPos, toPos, maxIter = 20000) {
    const start = this.nearest(fromPos.x, fromPos.y, fromPos.z);
    const goal = this.nearest(toPos.x, toPos.y, toPos.z);
    if (!start || !goal) return null;
    if (start === goal) return [{ x: goal.x, y: goal.y, z: goal.z, type: EDGE.WALK }];
    const g = new Map(), came = new Map(), via = new Map();
    const open = new MinHeap();
    const h = n => Math.hypot(n.x - goal.x, n.z - goal.z) + Math.abs(n.y - goal.y);
    g.set(start.id, 0);
    open.push(start.id, h(start));
    const closed = new Set();
    let iter = 0;
    while (open.size && iter++ < maxIter) {
      const id = open.pop();
      if (id === goal.id) break;
      if (closed.has(id)) continue;
      closed.add(id);
      const n = this.nodes[id];
      const gn = g.get(id);
      for (const e of n.edges) {
        const ng = gn + e.cost;
        if (ng < (g.get(e.to) ?? Infinity)) {
          g.set(e.to, ng);
          came.set(e.to, id);
          via.set(e.to, e.type);
          open.push(e.to, ng + h(this.nodes[e.to]));
        }
      }
    }
    if (!came.has(goal.id)) return null;
    const path = [];
    let cur = goal.id;
    while (cur !== start.id) {
      const n = this.nodes[cur];
      path.push({ x: n.x, y: n.y, z: n.z, type: via.get(cur) });
      cur = came.get(cur);
    }
    path.reverse();
    return path;
  }

  randomNode(rand = Math.random) {
    return this.nodes[Math.floor(rand() * this.nodes.length)];
  }
}
