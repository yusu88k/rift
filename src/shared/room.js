// Authoritative game room. Runs inside the Node server for online play and
// inside the browser (loopback transport) for offline play with bots.
// Transport-agnostic: callers provide send(clientId, type, payload).

import { TICK_RATE, SNAPSHOT_RATE, MAX_REWIND, MAX_CMD_DT, PLAYER, MATCH, MOVE } from './constants.js';
import { CollisionWorld } from './world.js';
import { NavGrid } from './nav.js';
import { getMap, MAPS, MAP_ROTATION } from './maps.js';
import { createMoveState, simulateMove, eyeHeight } from './movement.js';
import { createWeaponState, simulateWeapon, WEAPONS, falloff, isPrimary, refillAmmo, PRIMARY_IDS } from './weapons.js';
import { rayPlayer } from './hitboxes.js';
import { hashString, rng, lerp, lerpAngle } from './math.js';
import { createBrain, botThink, notifyBotDamaged } from './bot.js';
import { GRENADE, createGrenade, stepGrenade, blastDamage } from './grenade.js';
import { chestCenter, headCenter } from './hitboxes.js';
import { ROCKET, createRocket, stepRocket, rocketDamage } from './rocket.js';
import { validCos, randomCos } from './cosmetics.js';

const BOT_NAMES = ['Kaya', 'Bora', 'Deniz', 'Atlas', 'Mira', 'Tuna', 'Ece', 'Volkan', 'Nova', 'Rüzgar', 'Arda', 'Lale', 'Toprak', 'Ayaz', 'Pars', 'Yağız'];
export const PLAYER_COLORS = ['#ff5a4e', '#ffb02e', '#3ecf6e', '#2ea8ff', '#9b6bff', '#ff5fb4', '#16d2c4', '#f2f2f2', '#ffd84a', '#8bd14f'];
const WEAPON_INDEX = ['rifle', 'smg', 'shotgun', 'sniper', 'pistol', 'knife', 'burst', 'rocket', 'akimbo', 'katana'];
export const weaponIndex = id => WEAPON_INDEX.indexOf(id);
export const weaponFromIndex = i => WEAPON_INDEX[i] || 'rifle';

// Game modes.
export const MODES = Object.freeze({
  ffa: { id: 'ffa', name: 'HERKES TEK', short: 'FFA', killLimit: 30, teams: false },
  tdm: { id: 'tdm', name: 'TAKIM SAVAŞI', short: 'TDM', killLimit: 60, teams: true },
  gungame: { id: 'gungame', name: 'GUN GAME', short: 'GG', killLimit: 0, teams: false },
  koth: { id: 'koth', name: 'BÖLGE', short: 'KOTH', killLimit: 0, scoreLimit: 150, teams: true, hill: true },
});
// King of the hill: a zone that moves around the map; a team scores one point
// per second while it holds the zone alone.
export const HILL = Object.freeze({ radius: 4.6, height: 2.8, moveEvery: 60 });
export const GUNGAME_LADDER = ['pistol', 'akimbo', 'smg', 'burst', 'shotgun', 'rifle', 'rocket', 'sniper', 'katana', 'knife'];
export const TEAM_COLORS = ['#ff4d4d', '#3c8cff'];
export const TEAM_NAMES = ['KIRMIZI', 'MAVİ'];

const HISTORY_LEN = Math.ceil(TICK_RATE * 0.6);
const r3 = v => Math.round(v * 1000) / 1000;
const r2 = v => Math.round(v * 100) / 100;

let roomSeq = 0;

// Nav grids are the costliest per-map structure; share them across rooms.
const NAV_CACHE = new Map();
function navFor(mapId, world) {
  if (!NAV_CACHE.has(mapId)) NAV_CACHE.set(mapId, new NavGrid(world));
  return NAV_CACHE.get(mapId);
}

export class GameRoom {
  constructor(opts = {}) {
    this.id = opts.id || `room${++roomSeq}`;
    this.code = opts.code || null;
    this.isPublic = opts.isPublic ?? true;
    this.mode = MODES[opts.mode] ? opts.mode : 'ffa';
    this.modeDef = MODES[this.mode];
    this.teamScore = [0, 0];
    // rotate: next map in MAP_ROTATION after each match (public rooms).
    this.rotate = opts.rotate ?? (opts.isPublic ?? true);
    this._setMap(MAPS[opts.mapId] ? opts.mapId : MAP_ROTATION[Math.floor(Math.random() * MAP_ROTATION.length)]);
    this.targetPlayers = opts.targetPlayers ?? (this.isPublic ? MATCH.publicTargetPlayers : 0);
    this.botSkill = opts.botSkill || 'normal';
    this.killLimit = opts.killLimit || this.modeDef.scoreLimit || this.modeDef.killLimit || MATCH.killLimit;
    this.duration = opts.duration || MATCH.duration;
    this.maxPlayers = opts.maxPlayers || MATCH.maxPlayers;
    this.players = new Map();
    this.clients = new Map(); // clientId -> { send, playerId }
    this.now = 0;
    this.events = [];
    this.snapAcc = 0;
    this.scoreAcc = 0;
    this.matchState = 'playing';
    this.matchT = this.duration;
    this.endT = 0;
    this.rand = rng(opts.seed ?? (Date.now() & 0xffffffff));
    this.botCounter = 0;
    this.grenades = [];
    this.rockets = [];
    this.nadeSeq = 0;
    this.onEmpty = opts.onEmpty || null;
    this._resetHill();
    this.syncBots();
  }

  // ------------------------------------------------------------- hill (KOTH)
  _resetHill() {
    this.hillIdx = 0;
    this.hillT = HILL.moveEvery;
    this.hillAcc = [0, 0];
    this.hillOwner = -1;
  }

  hillPos() {
    const hs = this.map.hills;
    return this.modeDef.hill && hs?.length ? hs[this.hillIdx % hs.length] : null;
  }

  inHill(p, h = this.hillPos()) {
    if (!h || !p.alive) return false;
    const m = p.move;
    return Math.hypot(m.x - h.x, m.z - h.z) < HILL.radius && m.y > h.y - 0.6 && m.y < h.y + HILL.height;
  }

  _updateHill(dt) {
    const h = this.hillPos();
    if (!h || this.matchState !== 'playing') return;
    this.hillT -= dt;
    if (this.hillT <= 0) {
      this.hillIdx = (this.hillIdx + 1) % this.map.hills.length;
      this.hillT = HILL.moveEvery;
      this._event({ e: 'hill', i: this.hillIdx });
      this._sendScores(true);
      return;
    }
    const n = [0, 0];
    for (const p of this.players.values()) {
      if (p.team < 0 || !this.inHill(p, h)) continue;
      n[p.team]++;
      p.hillTime = (p.hillTime || 0) + dt;
    }
    const owner = n[0] && n[1] ? 2 : n[0] ? 0 : n[1] ? 1 : -1;
    if (owner === 0 || owner === 1) {
      this.hillAcc[owner] += dt;
      const s = Math.floor(this.hillAcc[owner] + 1e-6); // 60 x (1/60) sums to 0.99999…
      if (s > this.teamScore[owner]) {
        this.teamScore[owner] = s;
        if (s >= this.killLimit) { this._endMatch(); return; }
      }
    }
    if (owner !== this.hillOwner) { this.hillOwner = owner; this._sendScores(true); }
  }

  _setMap(id) {
    this.mapId = id;
    this.map = getMap(id);
    this.world = new CollisionWorld(this.map);
    this.nav = navFor(id, this.world);
  }

  // ------------------------------------------------------------- clients
  get humanCount() { let n = 0; for (const p of this.players.values()) if (!p.isBot) n++; return n; }
  get isFull() { return this.humanCount >= this.maxPlayers; }

  addClient(clientId, info, send) {
    const name = sanitizeName(info?.name) || `Oyuncu${Math.floor(this.rand() * 900 + 100)}`;
    const p = this._createPlayer(`p_${clientId}`, name, false, info?.primary, info?.color);
    if (Number.isInteger(info?.camo) && info.camo >= 0 && info.camo <= 0xffffff) p.camo = info.camo;
    if (validCos(info?.cos)) p.cos = [...info.cos];
    this.clients.set(clientId, { send, playerId: p.id });
    p.clientId = clientId;
    this.syncBots();
    this._respawn(p);
    send('welcome', {
      id: p.id, seed: p.seed, map: this.mapId, mode: this.mode, room: this.id, code: this.code, team: p.team,
      t: this.now, tickRate: TICK_RATE, killLimit: this.killLimit,
    });
    this._event({ e: 'join', id: p.id, name: p.name });
    this._sendScores(true);
    return p;
  }

  removeClient(clientId) {
    const c = this.clients.get(clientId);
    if (!c) return;
    this.clients.delete(clientId);
    const p = this.players.get(c.playerId);
    if (p) {
      this.players.delete(p.id);
      this._event({ e: 'leave', id: p.id, name: p.name });
    }
    this.syncBots();
    this._sendScores(true);
    if (this.humanCount === 0 && this.onEmpty) this.onEmpty(this);
  }

  onMessage(clientId, type, data) {
    const c = this.clients.get(clientId);
    if (!c) return;
    const p = this.players.get(c.playerId);
    if (!p) return;
    if (type === 'cmds' && Array.isArray(data)) {
      for (const cmd of data.slice(0, 64)) {
        if (!validCmd(cmd)) continue;
        if (cmd.seq <= p.lastQueuedSeq) continue;
        p.lastQueuedSeq = cmd.seq;
        p.cmdQueue.push(cmd);
      }
      if (p.cmdQueue.length > 120) p.cmdQueue.splice(0, p.cmdQueue.length - 120);
    } else if (type === 'loadout' && data && isPrimary(data.primary)) {
      p.nextPrimary = data.primary;
      if (p.alive && p.spawnProtect > 0) this._applyLoadout(p);
    } else if (type === 'chat' && data && typeof data.text === 'string') {
      const text = data.text.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120);
      if (!text) return;
      if (this.now - (p.lastChat || -9) < 0.6) return;
      p.lastChat = this.now;
      this._event({ e: 'chat', id: p.id, name: p.name, text });
    } else if (type === 'dbg') {
      if (!p.dbg) p.dbg = [];
      else c.send('dbg', p.dbg);
    } else if (type === 'ping' && data) {
      c.send('pong', { c: data.c, t: this.now });
    } else if (type === 'cos' && data && validCos(data.cos)) {
      p.cos = [...data.cos];
      if (Number.isInteger(data.camo) && data.camo >= 0 && data.camo <= 0xffffff) p.camo = data.camo;
      else if (data.camo === null) p.camo = null;
    } else if (type === 'name' && data) {
      const n = sanitizeName(data.name);
      if (n) p.name = n;
    }
  }

  // ------------------------------------------------------------- players
  _createPlayer(id, name, isBot, primary, color) {
    const seed = hashString(id);
    const used = new Set([...this.players.values()].map(p => p.color));
    const col = color && /^#[0-9a-f]{6}$/i.test(color) ? color : (PLAYER_COLORS.find(c => !used.has(c)) || PLAYER_COLORS[seed % PLAYER_COLORS.length]);
    const prim = isPrimary(primary) ? primary : PRIMARY_IDS[Math.floor(this.rand() * PRIMARY_IDS.length)];
    const team = this.modeDef.teams ? this._smallerTeam() : -1;
    const p = {
      id, name, isBot, color: team >= 0 ? TEAM_COLORS[team] : col, seed, team, ggLevel: 0,
      move: createMoveState(), weapons: createWeaponState(prim), nextPrimary: prim,
      hp: PLAYER.maxHealth, alive: false, respawnAt: 0, spawnProtect: 0, lastDamageT: -99,
      kills: 0, deaths: 0, streak: 0, bestStreak: 0, headshots: 0,
      cmdQueue: [], lastQueuedSeq: -1, ack: -1, timeBudget: 0.1,
      history: [], lastShotT: -9, lastKiller: null, ping: 0,
      brain: isBot ? createBrain(this.botSkill, this.rand) : null,
      camo: null, cos: isBot ? randomCos(this.rand) : [0, 0],
    };
    this.players.set(id, p);
    return p;
  }

  _smallerTeam() {
    const n = [0, 0];
    for (const p of this.players.values()) if (p.team >= 0) n[p.team]++;
    return n[0] <= n[1] ? 0 : 1;
  }

  isEnemy(a, b) {
    if (a === b) return false;
    return !(this.modeDef.teams && a.team >= 0 && a.team === b.team);
  }

  syncBots() {
    const humans = this.humanCount;
    const want = Math.max(0, Math.min(this.maxPlayers, this.targetPlayers) - humans);
    const bots = [...this.players.values()].filter(p => p.isBot);
    while (bots.length > want) {
      // Team modes: drop a bot from the bigger team to keep sides even.
      let idx = bots.length - 1;
      if (this.modeDef.teams) {
        const n = [0, 0];
        for (const p of this.players.values()) if (p.team >= 0) n[p.team]++;
        const big = n[0] > n[1] ? 0 : 1;
        const j = bots.findIndex(x => x.team === big);
        if (j >= 0) idx = j;
      }
      const b = bots.splice(idx, 1)[0];
      this.players.delete(b.id);
      this._event({ e: 'leave', id: b.id, name: b.name });
    }
    while (bots.length < want) {
      const used = new Set([...this.players.values()].map(p => p.name));
      const free = BOT_NAMES.filter(n => !used.has(n));
      const name = free.length ? free[Math.floor(this.rand() * free.length)] : `Bot${this.botCounter}`;
      const b = this._createPlayer(`b_${++this.botCounter}`, name, true);
      bots.push(b);
      this._respawn(b);
      this._event({ e: 'join', id: b.id, name: b.name, bot: true });
    }
  }

  setBotConfig(count, skill) {
    this.targetPlayers = count;
    if (skill) this.botSkill = skill;
    for (const p of this.players.values()) if (p.isBot) this.players.delete(p.id);
    this.syncBots();
  }

  _applyLoadout(p) {
    if (this.mode === 'gungame') {
      const w = GUNGAME_LADDER[Math.min(p.ggLevel, GUNGAME_LADDER.length - 1)];
      p.weapons = createWeaponState(null, w === 'knife' ? ['knife'] : [w, 'knife']);
    } else p.weapons = createWeaponState(p.nextPrimary);
  }

  _pickSpawn(p) {
    const enemies = [...this.players.values()].filter(o => o.alive && this.isEnemy(p, o));
    const mates = this.modeDef.teams ? [...this.players.values()].filter(o => o !== p && o.alive && o.team === p.team) : [];
    const scored = this.map.spawns.map(sp => {
      let minD = 80;
      let seen = 0;
      // Team modes: each team owns one half of the map, plus a pull toward
      // living teammates.
      let teamBias = 0;
      if (this.modeDef.teams) {
        const side = (sp.x + sp.z * 0.3) < 0 ? 0 : 1;
        teamBias = side === p.team ? 25 : -25;
        for (const m of mates) teamBias += Math.max(0, 12 - Math.hypot(m.move.x - sp.x, m.move.z - sp.z) * 0.3);
      }
      for (const o of enemies) {
        const d = Math.hypot(o.move.x - sp.x, o.move.z - sp.z, (o.move.y - sp.y) * 2);
        minD = Math.min(minD, d);
        if (d < 40 && this.world.visible(sp.x, sp.y + 1.6, sp.z, o.move.x, o.move.y + 1.5, o.move.z)) seen++;
      }
      return { sp, score: minD - seen * 18 + teamBias + this.rand() * 8 };
    }).sort((a, b) => b.score - a.score);
    return scored[0].sp;
  }

  _respawn(p) {
    const sp = this._pickSpawn(p);
    p.move = createMoveState(sp.x, sp.y + 0.02, sp.z, sp.yaw);
    p.move.onGround = true;
    this._applyLoadout(p);
    p.hp = PLAYER.maxHealth;
    p.alive = true;
    p.spawnProtect = PLAYER.spawnProtection;
    p.lastDamageT = -99;
    p.history.length = 0;
    if (p.brain) {
      p.brain.aimYaw = sp.yaw; p.brain.aimPitch = 0;
      p.brain.path = null; p.brain.targetId = null; p.brain.lastSeen = null;
    }
    this._event({ e: 'spawn', id: p.id, x: r2(sp.x), y: r2(sp.y), z: r2(sp.z), yaw: r3(sp.yaw) });
  }

  // ------------------------------------------------------------- simulation
  update(dt) {
    this.now += dt;
    if (this.matchState === 'playing') {
      this.matchT -= dt;
      if (this.matchT <= 0) this._endMatch();
    } else if (this.matchState === 'ended') {
      this.endT -= dt;
      if (this.endT <= 0) this._restartMatch();
    }

    this._updateGrenades(dt);
    this._updateRockets(dt);
    this._updateHill(dt);
    for (const p of this.players.values()) {
      if (p.isBot) this._updateBot(p, dt);
      else this._updateHuman(p, dt);
      if (p.alive) {
        p.spawnProtect = Math.max(0, p.spawnProtect - dt);
        if (p.hp < PLAYER.maxHealth && this.now - p.lastDamageT > PLAYER.regenDelay) {
          p.hp = Math.min(PLAYER.maxHealth, p.hp + PLAYER.regenRate * dt);
        }
        if (p.move.y < (this.map.killY ?? MOVE.killY)) this._kill(p, null, 'fall', false);
      } else if (this.now >= p.respawnAt && this.matchState === 'playing') {
        this._respawn(p);
      }
      this._recordHistory(p);
    }

    this.snapAcc += dt;
    if (this.snapAcc >= 1 / SNAPSHOT_RATE - 1e-6) {
      this.snapAcc = 0;
      this._sendSnapshots();
    }
    this.scoreAcc += dt;
    if (this.scoreAcc >= 1) { this.scoreAcc = 0; this._sendScores(false); }
  }

  _updateHuman(p, dt) {
    p.timeBudget = Math.min(p.timeBudget + dt, 0.35);
    let processed = 0;
    while (p.cmdQueue.length && processed < 40) {
      const cmd = p.cmdQueue[0];
      const cdt = Math.min(cmd.dt, MAX_CMD_DT);
      if (p.timeBudget < cdt - 0.02) break; // speed-hack guard: no more sim time than real time
      p.cmdQueue.shift();
      p.timeBudget -= cdt;
      p.ack = cmd.seq;
      processed++;
      if (p.dbg) { p.dbg.push([cmd.seq, +cmd.dt.toFixed(5), !(!p.alive || cmd.d || this.matchState !== 'playing'), cmd.d|0, this.now.toFixed(3)]); if (p.dbg.length > 600) p.dbg.shift(); }
      // cmd.d: sent while the client still believed it was dead (respawn not
      // yet received) — it did not predict these, so they must not move us.
      if (!p.alive || cmd.d || this.matchState !== 'playing') {
        p.move.yaw = cmd.yaw; p.move.pitch = cmd.pitch;
        continue;
      }
      this._runCommand(p, { ...cmd, dt: cdt }, cmd.vt);
    }
  }

  _updateBot(p, dt) {
    if (!p.alive || p.isFrozen || this.matchState !== 'playing') return;
    const cmd = botThink(p, p.brain, this, dt);
    this._runCommand(p, cmd, this.now);
  }

  _runCommand(p, cmd, viewTime) {
    const w0 = WEAPONS[p.weapons.loadout[p.weapons.slot]];
    simulateMove(p.move, cmd, this.world, { speedMul: w0.moveMul * (1 - p.weapons.adsT * (1 - 0.68)), others: this._bodiesExcept(p) });
    const eye = { x: p.move.x, y: p.move.y + eyeHeight(p.move), z: p.move.z };
    const shots = [];
    const throws = [];
    simulateWeapon(p.weapons, cmd, p.move, eye, p.seed, shots, throws);
    for (const t of throws) this._throwGrenade(p, t);
    for (const shot of shots) {
      p.lastShotT = this.now;
      p.spawnProtect = 0;
      if (WEAPONS[shot.weapon].kind === 'projectile') this._fireRocket(p, shot);
      else this._resolveShot(p, shot, viewTime);
    }
  }

  _throwGrenade(p, t) {
    // Keep the spawn point out of walls (thrower hugging a wall).
    if (!this.world.visible(p.move.x, p.move.y + 1.5, p.move.z, t.x, t.y, t.z)) { t.x = p.move.x; t.z = p.move.z; t.y = p.move.y + 1.4; }
    const g = createGrenade(++this.nadeSeq, p.id, t.x, t.y, t.z, t.vx, t.vy, t.vz);
    this.grenades.push(g);
    p.spawnProtect = 0;
    this._event({ e: 'nade', id: g.id, o: p.id, p: [r3(g.x), r3(g.y), r3(g.z)], v: [r3(g.vx), r3(g.vy), r3(g.vz)] });
  }

  _updateGrenades(dt) {
    if (!this.grenades.length) return;
    const keep = [];
    for (const g of this.grenades) {
      stepGrenade(g, this.world, dt);
      if (g.t < GRENADE.fuse) { keep.push(g); continue; }
      this._event({ e: 'boom', id: g.id, p: [r2(g.x), r2(g.y), r2(g.z)] });
      this._blast(g.x, g.y, g.z, this.players.get(g.owner) || null, 'grenade', GRENADE.radius, blastDamage, GRENADE.selfDamageMul, 0, null);
    }
    this.grenades = keep;
  }

  // Area damage shared by grenades and rockets. `direct` (player id) takes
  // full damage regardless of distance (rocket direct hit).
  _blast(x, y, z, owner, weaponId, radius, dmgFn, selfMul, knock, direct) {
    for (const v of this.players.values()) {
      if (!v.alive) continue;
      const c = chestCenter(v.move), h = headCenter(v.move);
      let d = Math.min(Math.hypot(c.x - x, c.y - y, c.z - z), Math.hypot(v.move.x - x, v.move.y + 0.2 - y, v.move.z - z));
      if (v.id === direct) d = 0;
      if (d >= radius) continue;
      const exposed = v.id === direct || this.world.visible(x, y + 0.15, z, c.x, c.y, c.z) || this.world.visible(x, y + 0.15, z, h.x, h.y, h.z);
      if (!exposed) continue;
      // Knockback (rocket jumps): push away from the blast, mostly upward.
      if (knock > 0 && (v === owner || this.isEnemy(owner || v, v) || !owner)) {
        const kx = v.move.x - x, ky = v.move.y + 0.9 - y, kz = v.move.z - z;
        const kl = Math.hypot(kx, ky, kz) || 1;
        const f = knock * (1 - d / radius) * (v === owner ? ROCKET.selfKnockMul : 0.7);
        v.move.vx += (kx / kl) * f;
        v.move.vz += (kz / kl) * f;
        v.move.vy = Math.max(v.move.vy, 0) + Math.max(0.35, ky / kl) * f;
        v.move.onGround = false;
      }
      let dmg = dmgFn(d);
      if (v === owner) dmg *= selfMul;
      this._damage(v, owner, Math.round(dmg), false, weaponId, [r2(c.x), r2(c.y), r2(c.z)]);
    }
  }

  _fireRocket(p, shot) {
    const d = shot.dirs[0];
    // Start a little in front of the eye, but never inside a wall.
    let ox = shot.ox + d.x * 0.6, oy = shot.oy + d.y * 0.6 - 0.08, oz = shot.oz + d.z * 0.6;
    if (!this.world.visible(shot.ox, shot.oy, shot.oz, ox, oy, oz)) { ox = shot.ox; oy = shot.oy; oz = shot.oz; }
    const r = createRocket(++this.nadeSeq, p.id, ox, oy, oz, d.x, d.y, d.z);
    this.rockets.push(r);
    this._event({ e: 'rkt', id: r.id, o: p.id, p: [r3(r.x), r3(r.y), r3(r.z)], d: [r3(d.x), r3(d.y), r3(d.z)] });
  }

  _updateRockets(dt) {
    if (!this.rockets.length) return;
    const keep = [];
    for (const r of this.rockets) {
      const shooter = this.players.get(r.owner);
      const hitPlayer = (x, y, z, dx, dy, dz, maxD) => {
        let best = null;
        for (const o of this.players.values()) {
          if (!o.alive || o.id === r.owner || (shooter && !this.isEnemy(shooter, o))) continue;
          const h = rayPlayer(x, y, z, dx, dy, dz, o.move, maxD, ROCKET.hitRadius);
          if (h && (!best || h.dist < best.dist)) best = { dist: h.dist, id: o.id };
        }
        return best;
      };
      const hit = stepRocket(r, this.world, dt, hitPlayer);
      if (!hit) { keep.push(r); continue; }
      this._event({ e: 'boom', id: r.id, p: [r2(hit.x), r2(hit.y), r2(hit.z)], r: 1 });
      this._blast(hit.x, hit.y, hit.z, shooter || null, 'rocket', ROCKET.radius, rocketDamage, ROCKET.selfDamageMul, ROCKET.knockback, hit.player);
    }
    this.rockets = keep;
  }

  // Other living players as movement obstacles (slightly slimmer than the
  // world collider so crowds don't snag).
  _bodiesExcept(p) {
    const out = [];
    for (const o of this.players.values()) {
      if (o === p || !o.alive) continue;
      out.push(bodyBox(o.move));
    }
    return out;
  }

  _recordHistory(p) {
    const h = p.history;
    h.push({ t: this.now, x: p.move.x, y: p.move.y, z: p.move.z, yaw: p.move.yaw, crouching: p.move.crouching || p.move.sliding, alive: p.alive });
    if (h.length > HISTORY_LEN) h.shift();
  }

  _poseAt(p, t) {
    const h = p.history;
    if (!h.length || t >= h[h.length - 1].t) return { x: p.move.x, y: p.move.y, z: p.move.z, yaw: p.move.yaw, crouching: p.move.crouching || p.move.sliding, alive: p.alive };
    if (t <= h[0].t) return h[0];
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1], b = h[i];
      if (a.t <= t && t <= b.t) {
        const k = (t - a.t) / Math.max(1e-6, b.t - a.t);
        return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k), yaw: lerpAngle(a.yaw, b.yaw, k), crouching: k < 0.5 ? a.crouching : b.crouching, alive: a.alive && b.alive };
      }
    }
    return h[h.length - 1];
  }

  _resolveShot(shooter, shot, viewTime) {
    const w = WEAPONS[shot.weapon];
    const t = Math.max(this.now - MAX_REWIND, Math.min(this.now, Number.isFinite(viewTime) ? viewTime : this.now));
    const poses = [];
    for (const o of this.players.values()) {
      if (o === shooter || !o.alive) continue;
      const pose = this._poseAt(o, t);
      if (pose.alive) poses.push([o, pose]);
    }
    const perVictim = new Map();
    const ends = [];
    for (const d of shot.dirs) {
      const wall = this.world.raycast(shot.ox, shot.oy, shot.oz, d.x, d.y, d.z, w.range, {});
      let maxD = wall ? wall.dist : w.range;
      let hit = null;
      for (const [o, pose] of poses) {
        const r = rayPlayer(shot.ox, shot.oy, shot.oz, d.x, d.y, d.z, pose, maxD, w.meleeRadius || 0.02);
        if (r && r.dist < maxD) { maxD = r.dist; hit = { o, zone: r.zone, dist: r.dist }; }
      }
      const end = [r2(shot.ox + d.x * maxD), r2(shot.oy + d.y * maxD), r2(shot.oz + d.z * maxD)];
      ends.push(end);
      if (hit) {
        const mul = hit.zone === 'head' ? w.headMul : hit.zone === 'legs' ? w.legMul : 1;
        const dmg = w.damage * mul * falloff(w, hit.dist);
        const acc = perVictim.get(hit.o) || { dmg: 0, head: false, point: end };
        acc.dmg += dmg;
        acc.head = acc.head || hit.zone === 'head';
        perVictim.set(hit.o, acc);
      } else if (wall && w.kind !== 'melee') {
        end.push(1); // marks a surface impact for decals
      }
    }
    this._event({ e: 'shot', id: shooter.id, w: shot.weapon, o: [r2(shot.ox), r2(shot.oy), r2(shot.oz)], ends });
    for (const [victim, acc] of perVictim) this._damage(victim, shooter, Math.round(acc.dmg), acc.head, shot.weapon, acc.point);
  }

  _damage(victim, attacker, dmg, head, weaponId, point) {
    if (!victim.alive || dmg <= 0 || this.matchState !== 'playing') return;
    if (victim.spawnProtect > 0) return;
    if (attacker && attacker !== victim && !this.isEnemy(attacker, victim)) return;
    victim.hp -= dmg;
    victim.lastDamageT = this.now;
    if (victim.brain && attacker) notifyBotDamaged(victim.brain, attacker.id);
    this._event({
      e: 'hit', a: attacker?.id, v: victim.id, dmg, head, hp: Math.max(0, Math.round(victim.hp)),
      p: point, from: attacker ? [r2(attacker.move.x), r2(attacker.move.z)] : null,
    });
    if (victim.hp <= 0) this._kill(victim, attacker, weaponId, head);
  }

  _kill(victim, killer, weaponId, head) {
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.streak = 0;
    victim.respawnAt = this.now + PLAYER.respawnTime;
    victim.lastKiller = killer?.id || null;
    if (killer && killer !== victim) {
      killer.kills++;
      killer.streak++;
      killer.bestStreak = Math.max(killer.bestStreak, killer.streak);
      if (head) killer.headshots++;
      // Killing refunds a bit of health — rewards aggression.
      if (killer.alive) killer.hp = Math.min(PLAYER.maxHealth, killer.hp + 15);
    }
    this._event({
      e: 'kill', k: killer?.id || null, v: victim.id, w: weaponId, head: !!head,
      streak: killer?.streak || 0, x: r2(victim.move.x), y: r2(victim.move.y), z: r2(victim.move.z),
      vx: r2(victim.move.vx), vz: r2(victim.move.vz),
      ...killDir(killer, victim),
    });
    this._sendScores(true);
    if (killer && killer !== victim) {
      if (this.modeDef.hill) {
        // Kills score nothing for the team in KOTH (only the zone does).
      } else if (this.modeDef.teams && killer.team >= 0) {
        this.teamScore[killer.team]++;
        if (this.teamScore[killer.team] >= this.killLimit) this._endMatch();
      } else if (this.mode === 'gungame') {
        if (weaponId === 'knife' && victim.ggLevel > 0) victim.ggLevel--; // humiliation
        killer.ggLevel++;
        if (killer.ggLevel >= GUNGAME_LADDER.length) { killer.ggLevel = GUNGAME_LADDER.length - 1; this._endMatch(); return; }
        // Promote immediately: swap to the next weapon (with a draw).
        const nadeCd = killer.weapons.nadeCd;
        this._applyLoadout(killer);
        killer.weapons.nadeCd = nadeCd;
        this._event({ e: 'level', id: killer.id, lvl: killer.ggLevel, w: GUNGAME_LADDER[killer.ggLevel] });
      } else if (killer.kills >= this.killLimit) this._endMatch();
    }
  }

  _endMatch() {
    if (this.matchState === 'ended') return;
    this.matchState = 'ended';
    this.endT = MATCH.endScreenTime;
    const winTeam = this.modeDef.teams ? (this.teamScore[0] === this.teamScore[1] ? -1 : this.teamScore[0] > this.teamScore[1] ? 0 : 1) : null;
    this._event({ e: 'matchEnd', scores: this._scoreList(), winTeam, teamScore: [...this.teamScore] });
    this._sendScores(true);
  }

  _restartMatch() {
    if (this.rotate) {
      const i = MAP_ROTATION.indexOf(this.mapId);
      this._setMap(MAP_ROTATION[(i + 1) % MAP_ROTATION.length]);
    }
    this.matchState = 'playing';
    this.matchT = this.duration;
    this.grenades.length = 0;
    this.rockets.length = 0;
    this.teamScore = [0, 0];
    this._resetHill();
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.streak = 0; p.bestStreak = 0; p.headshots = 0; p.ggLevel = 0; p.hillTime = 0;
      this._respawn(p);
    }
    this._event({ e: 'matchStart', map: this.mapId });
    this._sendScores(true);
  }

  // ------------------------------------------------------------- network
  _event(ev) {
    ev.t = r3(this.now);
    this.events.push(ev);
  }

  _scoreList() {
    return [...this.players.values()]
      .map(p => ({ id: p.id, name: p.name, color: p.color, bot: p.isBot, k: p.kills, d: p.deaths, hs: p.headshots, bs: p.bestStreak, ping: p.ping | 0, team: p.team, lvl: p.ggLevel, ht: Math.floor(p.hillTime || 0) }))
      .sort((a, b) => (this.mode === 'gungame' ? b.lvl - a.lvl : 0) || b.k - a.k || a.d - b.d);
  }

  _sendScores(force) {
    const payload = {
      list: this._scoreList(), state: this.matchState, timeLeft: Math.max(0, Math.round(this.matchT)), endT: Math.max(0, Math.round(this.endT)),
      killLimit: this.killLimit, mode: this.mode, teamScore: this.teamScore, ladder: this.mode === 'gungame' ? GUNGAME_LADDER : null,
      hill: this.modeDef.hill ? { i: this.hillIdx, o: this.hillOwner, t: Math.max(0, Math.ceil(this.hillT)) } : null,
    };
    const key = JSON.stringify(payload);
    if (!force && key === this._lastScoreKey) return;
    this._lastScoreKey = key;
    for (const c of this.clients.values()) c.send('scores', payload);
  }

  _sendSnapshots() {
    const others = [];
    for (const p of this.players.values()) {
      const m = p.move;
      const flags = (p.alive ? 1 : 0) | (m.crouching ? 2 : 0) | (m.sliding ? 4 : 0) | (m.onGround ? 8 : 0) |
        (p.weapons.adsT > 0.5 ? 16 : 0) | (p.weapons.reloadT > 0 ? 32 : 0) | (p.spawnProtect > 0 ? 64 : 0) | (m.sprinting ? 128 : 0);
      others.push([p.id, r3(m.x), r3(m.y), r3(m.z), r3(m.yaw), r3(m.pitch), flags,
        weaponIndex(p.weapons.loadout[p.weapons.slot]), Math.round(p.hp), r2(m.vx), r2(m.vz), p.name, p.color, p.team, p.camo, p.cos]);
    }
    const events = this.events;
    this.events = [];
    for (const c of this.clients.values()) {
      const p = this.players.get(c.playerId);
      if (!p) continue;
      c.send('snap', { t: r3(this.now), ack: p.ack, me: serializeSelf(p, this.now), ps: others, ev: events });
    }
  }
}

function serializeSelf(p, now) {
  const m = p.move, w = p.weapons;
  return {
    m: { x: m.x, y: m.y, z: m.z, vx: m.vx, vy: m.vy, vz: m.vz, onGround: m.onGround, crouching: m.crouching, sliding: m.sliding, sprinting: m.sprinting, slideT: m.slideT, slideCd: m.slideCd, coyote: m.coyote, jumpBuf: m.jumpBuf, prevButtons: m.prevButtons },
    w: { loadout: w.loadout, slot: w.slot, ammo: w.ammo, cooldown: w.cooldown, reloadT: w.reloadT, drawT: w.drawT, recoilP: w.recoilP, recoilY: w.recoilY, heat: w.heat, shotIdx: w.shotIdx, adsT: w.adsT, sinceShot: w.sinceShot, triggerHeld: w.triggerHeld, nadeCd: w.nadeCd, nadeHeld: w.nadeHeld, sprintT: w.sprintT, burstLeft: w.burstLeft },
    hp: Math.round(p.hp), alive: p.alive, respawnIn: p.alive ? 0 : Math.max(0, Math.round((p.respawnAt - now) * 10) / 10), killer: p.lastKiller, sp: p.spawnProtect > 0,
  };
}

function killDir(killer, victim) {
  if (!killer || killer === victim) return { dx: 0, dz: 0 };
  const dx = victim.move.x - killer.move.x, dz = victim.move.z - killer.move.z;
  const l = Math.hypot(dx, dz) || 1;
  return { dx: r2(dx / l), dz: r2(dz / l) };
}

export function bodyBox(m) {
  const hw = 0.3, h = m.crouching || m.sliding ? PLAYER.crouchHeight : PLAYER.height;
  return { minX: m.x - hw, maxX: m.x + hw, minY: m.y, maxY: m.y + h, minZ: m.z - hw, maxZ: m.z + hw };
}

function validCmd(c) {
  return c && Number.isInteger(c.seq) && Number.isFinite(c.dt) && c.dt > 0 && c.dt <= 0.25 &&
    Number.isFinite(c.yaw) && Number.isFinite(c.pitch) && Math.abs(c.pitch) <= 1.6 &&
    Number.isFinite(c.mx ?? 0) && Number.isFinite(c.mz ?? 0) && Math.abs(c.mx ?? 0) <= 1.01 && Math.abs(c.mz ?? 0) <= 1.01 &&
    Number.isInteger(c.buttons ?? 0) && (c.slot === undefined || (Number.isInteger(c.slot) && c.slot >= 0 && c.slot <= 2));
}

export function sanitizeName(n) {
  if (typeof n !== 'string') return '';
  return n.replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 16);
}

export { refillAmmo };
