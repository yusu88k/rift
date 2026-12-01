// Client game session: input -> predicted simulation -> server reconciliation,
// remote interpolation, combat feedback, camera and HUD.
import * as THREE from 'three';
import { CollisionWorld } from '../shared/world.js';
import { getMap } from '../shared/maps.js';
import { createMoveState, simulateMove, eyeHeight } from '../shared/movement.js';
import { createWeaponState, simulateWeapon, WEAPONS, spreadFor, PRIMARY_IDS } from '../shared/weapons.js';
import { rayPlayer } from '../shared/hitboxes.js';
import { weaponFromIndex, bodyBox, MODES, TEAM_NAMES } from '../shared/room.js';
import { BTN, INTERP_DELAY, MAX_CMD_DT, MOVE } from '../shared/constants.js';
import { clamp, damp, lerp, lerpAngle, wrapAngle, hashString } from '../shared/math.js';
import { ViewModel } from './render/viewmodel.js';
import { Character, Corpse } from './render/character.js';
import { Effects } from './render/effects.js';
import { animateMapView } from './render/map-view.js';
import { audio } from './audio.js';
import { Tutorial } from './tutorial.js';
import { createGrenade, stepGrenade, GRENADE } from '../shared/grenade.js';
import { createRocket, stepRocket } from '../shared/rocket.js';
import { HillView } from './render/hill.js';
import { OUTFITS, REWARD } from '../shared/cosmetics.js';

const NADE_GEO = new THREE.BoxGeometry(0.16, 0.2, 0.16);
const NADE_MAT = new THREE.MeshStandardMaterial({ color: 0x3c5a2e, roughness: 0.6, emissive: 0x220000 });
const ROCKET_GEO = new THREE.BoxGeometry(0.11, 0.11, 0.42);
const ROCKET_GLOW_GEO = new THREE.BoxGeometry(0.07, 0.07, 0.06);
const ROCKET_MAT = new THREE.MeshStandardMaterial({ color: 0x6f7a3a, roughness: 0.5, emissive: 0x331100 });
const ROCKET_GLOW = new THREE.MeshBasicMaterial({ color: 0xffc070 });

const SENS_BASE = 0.0022;
const SEND_INTERVAL = 1 / 60;
const STREAK_NAMES = { 3: 'SERİ ×3', 5: 'DURDURULAMAZ', 8: 'EFSANE', 12: 'TANRISAL' };
const MULTI_NAMES = { 2: 'ÇİFTE', 3: 'ÜÇLÜ', 4: 'DÖRTLÜ', 5: 'KATLİAM' };

function vfovFromH(hfovDeg, aspect) {
  const h = (hfovDeg * Math.PI) / 180;
  return (2 * Math.atan(Math.tan(h / 2) / aspect) * 180) / Math.PI;
}

function spring() { return { x: 0, v: 0 }; }
function stepSpring(s, k, c, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (-s.x * k - s.v * c) * h; s.x += s.v * h; }
}

export class GameSession {
  constructor({ rc, mapView, hud, input, settings, transport, onExit, onPauseChange, onMap, profile, tutorial }) {
    this.onMap = onMap;
    this.profile = profile || null;
    this.tutorial = null;
    this.wantTutorial = !!tutorial;
    this.mode = 'ffa';
    this.myTeam = -1;
    this.xpMatch = 0;
    this.coinsMatch = 0;
    this.rc = rc;
    this.mapView = mapView;
    this.hud = hud;
    this.input = input;
    this.settings = settings;
    this.transport = transport;
    this.onExit = onExit;
    this.onPauseChange = onPauseChange;

    this.map = getMap('foundry');
    this.world = new CollisionWorld(this.map);
    this.myId = null;
    this.seed = 0;
    this.move = createMoveState();
    this.weapons = createWeaponState(settings.primary);
    this.primary = settings.primary;
    this.alive = false;
    this.hp = 100;
    this.yaw = 0; this.pitch = 0;
    this.seq = 0;
    this.pending = [];
    this.outbox = [];
    this.sendAcc = 0;
    this.desiredSlot = 0;
    this.lastSlot = 1;
    this.clockOffset = null;
    this.remotes = new Map();
    this.names = new Map();     // id -> { name, color }
    this.corpses = [];
    this.nades = new Map();
    this.rockets = new Map();      // id -> { r, mesh, age }
    this.localRockets = [];        // predicted own rockets awaiting a server id
    this.scores = { list: [], state: 'playing', timeLeft: 0, killLimit: 30 };
    this.timeLeft = 0;
    this.matchEndT = 0;
    this.eyeH = 1.62;
    this.viewY = 0;
    this.smooth = new THREE.Vector3();
    this.punch = spring(); this.shake = spring(); this.landDip = spring();
    this.roll = 0;
    this.fovKick = 0;
    this.deathCam = null;
    this.predictedHits = new Map();
    this.recentKills = [];
    this.stepDist = 0;
    this.paused = false;
    this.chatOpen = false;
    this.lastLookDX = 0; this.lastLookDY = 0;
    this.fps = 0; this.fpsAcc = 0; this.fpsN = 0;
    this.killerId = null;
    this.ended = false;
    this.clock = performance.now() / 1000;
    this.stats = { snaps: 0, corrections: 0, maxErr: 0, predictedHits: 0, confirmedHits: 0 };

    this.effects = new Effects(rc.scene);
    this.hillView = new HillView(rc.scene);
    this.hill = null;
    this.viewmodel = new ViewModel(rc.vmScene, rc.vmCamera, 0x3a7bd5);
    this.viewmodel.setCamo(profile?.camo.accent ?? null);
    // First-person sleeves wear the equipped outfit (or the player colour).
    const fit = OUTFITS[profile?.cos?.[0] ?? 0];
    this.viewmodel.setColor(fit.suit ?? settings.color ?? 0x3a7bd5);
    this.viewmodel.setWeapon(this.weapons.loadout[0]);
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();

    // One persistent muzzle light (constant light count = no shader recompiles).
    this.muzzleLight = new THREE.PointLight(0xffc27a, 0, 9, 2);
    rc.scene.add(this.muzzleLight);
    this._warmShaders();
    transport.onMessage = (t, d) => this._onMessage(t, d);
    if (this.wantTutorial) { this.tutorial = new Tutorial(this); this.audioUi = () => audio.ui(); }
    document.getElementById('top').style.display = this.tutorial ? 'none' : '';
    if (transport.kind === 'online') transport.onDisconnect = () => this._disconnected();
  }

  // Compile every shader variant up front so the first enemy, explosion or
  // muzzle flash does not hitch the frame.
  _warmShaders() {
    const { renderer, scene, camera, vmScene, vmCamera } = this.rc;
    const dummy = new Character({ color: '#888888', seed: 1 });
    dummy.root.position.set(0, -50, 0);
    dummy.muzzleFlash.visible = true;
    scene.add(dummy.root);
    const nade = new THREE.Mesh(NADE_GEO, NADE_MAT);
    nade.position.set(0, -50, 0);
    scene.add(nade);
    const fx = [...this.effects.blasts.flatMap(b => [b.flash, b.ring]), ...this.effects.tracers.map(t => t.mesh), ...this.effects.decals];
    const was = fx.map(o => o.visible);
    fx.forEach(o => { o.visible = true; });
    const vmWas = Object.values(this.viewmodel.models).map(m => m.visible);
    Object.values(this.viewmodel.models).forEach(m => { m.visible = true; });
    this.viewmodel.flash.visible = true;
    try {
      renderer.compile(scene, camera);
      renderer.compile(vmScene, vmCamera);
    } catch { /* compile is an optimisation only */ }
    fx.forEach((o, i) => { o.visible = was[i]; });
    Object.values(this.viewmodel.models).forEach((m, i) => { m.visible = vmWas[i]; });
    this.viewmodel.flash.visible = false;
    dummy.dispose();
    nade.removeFromParent();
  }

  // ------------------------------------------------------------------ net
  _now() { return this.clock; }
  _serverNow() { return this._now() + (this.clockOffset ?? 0); }
  _renderTime() { return this._serverNow() - INTERP_DELAY; }

  _onMessage(type, d) {
    if (type === 'welcome') {
      this.myId = d.id;
      this.seed = d.seed;
      this.roomCode = d.code;
      // Always sync the visible map on join: the lobby backdrop may show a
      // different map than the one the server put us on.
      this.setMap(d.map, true);
      this.mode = d.mode || 'ffa';
      this.myTeam = d.team ?? -1;
      this.clockOffset = d.t - this._now();
    } else if (type === 'snap') this._onSnap(d);
    else if (type === 'scores') {
      this.scores = d;
      if (d.hill && this.hill && d.hill.i !== this.hill.i && this.myId) {
        this.hud.banner('BÖLGE TAŞINDI', 'yeni bölgeyi ele geçir', 'kill');
        audio.spawn();
      }
      this.hill = d.hill;
      this.hillTLocal = d.hill?.t ?? 0;
      this.timeLeft = d.timeLeft;
      this.matchEndT = d.endT;
      for (const p of d.list) this.names.set(p.id, { name: p.name, color: p.color });
    }
  }

  _onSnap(s) {
    // Clock: track server time with slow smoothing, snap on large drift.
    const sample = s.t - this._now();
    if (this.clockOffset === null || Math.abs(sample - this.clockOffset) > 0.25) this.clockOffset = sample;
    else this.clockOffset += (sample - this.clockOffset) * 0.04;

    // --- Own state reconciliation ---
    const me = s.me;
    const wasAlive = this.alive;
    this.hp = me.hp;
    this.alive = me.alive;
    this.respawnIn = me.respawnIn;
    this.spawnProtected = me.sp;
    if (me.killer) this.killerId = me.killer;
    while (this.pending.length && this.pending[0].seq <= s.ack) this.pending.shift();
    if (this.debugPred && this.debugPred.has(s.ack)) {
      const p = this.debugPred.get(s.ack), diffs = {};
      for (const k in me.m) if (typeof me.m[k] === 'number' ? Math.abs(me.m[k] - p.m[k]) > 1e-6 : me.m[k] !== p.m[k]) diffs[k] = [p.m[k], me.m[k]];
      for (const k in me.w) if (JSON.stringify(me.w[k]) !== JSON.stringify(p.w[k]) && !(typeof me.w[k] === 'number' && Math.abs(me.w[k] - p.w[k]) < 1e-6)) diffs['w.' + k] = [p.w[k], me.w[k]];
      if (Object.keys(diffs).length) (this.stats.diffs ??= []).push({ seq: s.ack, diffs });
      for (const k of this.debugPred.keys()) if (k <= s.ack) this.debugPred.delete(k);
    }
    const px = this.move.x, py = this.move.y, pz = this.move.z;
    Object.assign(this.move, me.m);
    const w = me.w;
    Object.assign(this.weapons, w, { loadout: [...w.loadout], ammo: [...w.ammo] });
    if (this.alive) for (const cmd of this.pending) this._simulate(cmd, true);
    const ex = px - this.move.x, ey = py - this.move.y, ez = pz - this.move.z;
    const err = Math.hypot(ex, ey, ez);
    this.stats.snaps++;
    if (wasAlive && this.alive && err > 0.02) {
      this.stats.corrections++; this.stats.maxErr = Math.max(this.stats.maxErr, err);
      (this.stats.log ??= []).push({ t: +s.t.toFixed(2), err: +err.toFixed(3), hp: me.hp, pend: this.pending.length, y: +this.move.y.toFixed(2), g: this.move.onGround, ex: +ex.toFixed(2), ey: +ey.toFixed(2), ez: +ez.toFixed(2) });
    }
    if (wasAlive && this.alive && err < 2) this.smooth.add(this._v.set(ex, ey, ez));
    else this.smooth.set(0, 0, 0);
    if (!wasAlive && this.alive) this._onLocalSpawn();
    if (wasAlive && !this.alive) this._onLocalDeath();

    // --- Remotes ---
    const seen = new Set();
    for (const e of s.ps) {
      const [id, x, y, z, yaw, pitch, flags, wi, hp, vx, vz, name, color, team, camo, cos] = e;
      if (id === this.myId) this.myTeam = team ?? -1;
      this.names.set(id, { name, color });
      if (id === this.myId) continue;
      seen.add(id);
      let r = this.remotes.get(id);
      // New player, or their look changed (outfit/hat/team colour): rebuild.
      const look = `${color}|${cos}|${MODES[this.mode]?.teams ? 1 : 0}`;
      if (r && r.look !== look) { r.char.dispose(); this.remotes.delete(id); r = null; }
      if (!r) { r = this._addRemote(id, name, color, cos); r.look = look; }
      const alive = (flags & 1) !== 0;
      const snap = { t: s.t, x, y, z, yaw, pitch, flags, w: weaponFromIndex(wi), hp, vx, vz, alive };
      const last = r.buf[r.buf.length - 1];
      if (last && last.alive !== alive) r.buf.length = 0; // no lerp across death/respawn
      r.buf.push(snap);
      if (r.buf.length > 40) r.buf.shift();
      r.name = name; r.color = color; r.team = team ?? -1; r.camo = camo ?? null;
      r.ally = MODES[this.mode]?.teams && r.team >= 0 && r.team === this.myTeam;
    }
    for (const [id, r] of this.remotes) if (!seen.has(id)) { r.char.dispose(); this.remotes.delete(id); }

    for (const ev of s.ev) this._onEvent(ev);
  }

  _addRemote(id, name, color, cos = null) {
    const char = new Character({ color, seed: hashString(id), cos, teamSuit: !!MODES[this.mode]?.teams });
    this.rc.scene.add(char.root);
    const r = { id, name, color, char, buf: [], pose: null, visible: false, losT: Math.random() * 0.2, lastFire: -9, stepDist: 0, alive: false, hp: 100 };
    this.remotes.set(id, r);
    return r;
  }

  _onEvent(ev) {
    const mine = this.myId;
    switch (ev.e) {
      case 'shot': {
        if (ev.id === mine) break;
        const r = this.remotes.get(ev.id);
        const o = new THREE.Vector3(ev.o[0], ev.o[1], ev.o[2]);
        const from = o.clone();
        if (r && r.char.root.visible) {
          r.char.fired();
          r.lastFire = this._now();
          const m = r.char.weapons[r.char.weaponId]?.userData.muzzle;
          if (m) m.getWorldPosition(from);
        }
        if (ev.w !== 'knife' && ev.w !== 'katana') {
          ev.ends.forEach((end, i) => {
            const to = this._v2.set(end[0], end[1], end[2]);
            if (i < 3) this.effects.tracer(from, to, 0xffd08a, (ev.w === 'sniper' ? 0.04 : 0.02) * (this.fxScale || 1));
            if (end[3]) this._impactAt(o, to);
          });
        }
        audio.shot(ev.w, { x: ev.o[0], y: ev.o[1], z: ev.o[2] });
        break;
      }
      case 'hit': {
        if (ev.a === mine) {
          this.stats.confirmedHits++;
          const p = ev.p ? this._project(ev.p[0], ev.p[1], ev.p[2]) : null;
          if (p) this.hud.damageNumber(ev.v, p.x, p.y, ev.dmg, ev.head);
          const pred = this.predictedHits.get(ev.v);
          if (!pred || this._now() - pred > 0.4) { this.hud.hitmarker(ev.head ? 'head' : 'body'); audio.hit(ev.head); }
          this.predictedHits.delete(ev.v);
        }
        if (ev.v === mine) {
          this.hud.damageFlash(ev.dmg);
          audio.hurt();
          this.shake.v += 6 + ev.dmg * 0.12;
          if (ev.from) {
            const ang = Math.atan2(-(ev.from[0] - this.move.x), -(ev.from[1] - this.move.z));
            this.hud.damageIndicator(-wrapAngle(ang - this.yaw));
          }
        } else {
          const r = this.remotes.get(ev.v);
          if (r) {
            r.char.flash(ev.head);
            if (ev.a !== mine && ev.p) this.effects.hitBurst(ev.p[0], ev.p[1], ev.p[2], r.color, ev.head);
          }
        }
        break;
      }
      case 'kill': {
        const k = ev.k ? this.names.get(ev.k) : null;
        const v = this.names.get(ev.v) || { name: '?', color: '#fff' };
        this.hud.killfeed(k, v, ev.w, ev.head, ev.k === mine || ev.v === mine);
        if (ev.k === mine) this.tutorial?.onKill(ev);
        if (ev.k === mine && ev.v !== mine) {
          this._xp(100 + (ev.head ? 40 : 0) + (ev.streak >= 5 ? 50 : 0), ev.head ? 'Kafadan' : 'Kill');
          this._coins(REWARD.kill + (ev.head ? REWARD.headshot : 0));
          this.profile?.addKill(ev.head, ev.streak);
          this.hud.hitmarker('kill');
          this.hud.killPulse();
          this.fovKick = Math.max(this.fovKick, 0.6);
          audio.kill(ev.streak);
          const now = this._now();
          this.recentKills = this.recentKills.filter(t => now - t < 4);
          this.recentKills.push(now);
          const multi = MULTI_NAMES[Math.min(5, this.recentKills.length)];
          const streak = STREAK_NAMES[ev.streak];
          if (streak) this.hud.banner(streak, `${v.name} elendi`, 'big');
          else if (multi) this.hud.banner(`${multi} ÖLDÜRME`, `${v.name}${ev.head ? ' · kafadan' : ''}`, 'big');
          else this.hud.banner(`${v.name}`, ev.head ? 'KAFADAN ELENDİ' : 'ELENDİ', 'kill');
        }
        const r = this.remotes.get(ev.v);
        if (r) {
          const c = new Corpse(r.char, this.world, { vx: ev.vx, vz: ev.vz, dx: ev.dx, dz: ev.dz, head: ev.head });
          this.rc.scene.add(c.obj);
          this.corpses.push(c);
          r.char.root.visible = false;
          this.effects.deathBurst(ev.x, ev.y, ev.z, r.color);
        }
        break;
      }
      case 'nade': {
        const g = createGrenade(ev.id, ev.o, ev.p[0], ev.p[1], ev.p[2], ev.v[0], ev.v[1], ev.v[2]);
        const mesh = new THREE.Mesh(NADE_GEO, NADE_MAT);
        mesh.castShadow = true;
        mesh.position.set(g.x, g.y, g.z);
        this.rc.scene.add(mesh);
        this.nades.set(ev.id, { g, mesh, spin: (Math.random() - 0.5) * 20 });
        if (ev.o !== mine) audio.throwNade();
        break;
      }
      case 'rkt': {
        const dir = { x: ev.d[0], y: ev.d[1], z: ev.d[2] };
        if (ev.o === mine) {
          // Adopt the oldest predicted rocket (already flying on screen).
          const pre = this.localRockets.shift();
          if (pre) { this.rockets.set(ev.id, pre); break; }
        } else {
          const r = this.remotes.get(ev.o);
          if (r) { r.char.fired(); r.lastFire = this._now(); }
          audio.shot('rocket', { x: ev.p[0], y: ev.p[1], z: ev.p[2] });
        }
        this.rockets.set(ev.id, this._spawnRocketView(ev.p[0], ev.p[1], ev.p[2], dir));
        break;
      }
      case 'boom': {
        const n = this.nades.get(ev.id);
        if (n) { n.mesh.removeFromParent(); this.nades.delete(ev.id); }
        const rk = this.rockets.get(ev.id);
        if (rk) { rk.mesh.removeFromParent(); this.rockets.delete(ev.id); }
        const [x, y, z] = ev.p;
        this.effects.explosion(x, y, z);
        this.effects.explosionSmoke(x, y, z);
        audio.boom({ x, y, z });
        const d = Math.hypot(x - this.move.x, y - this.move.y, z - this.move.z);
        if (d < 18) this.shake.v += (18 - d) * 2.2;
        break;
      }
      case 'spawn':
        if (ev.id === mine) { this.yaw = ev.yaw; this.pitch = 0; }
        break;
      case 'join':
        if (ev.id !== mine) this.hud.chat('', '', `${ev.name} katıldı${ev.bot ? ' (bot)' : ''}`, true);
        break;
      case 'leave':
        this.hud.chat('', '', `${ev.name} ayrıldı`, true);
        break;
      case 'chat': {
        const n = this.names.get(ev.id);
        this.hud.chat(ev.name, n?.color || '#fff', ev.text);
        break;
      }
      case 'matchEnd': {
        this.scores.list = ev.scores;
        this.scores.state = 'ended';
        this.scores.winTeam = ev.winTeam;
        this.scores.teamScore = ev.teamScore || this.scores.teamScore;
        const rank = ev.scores.findIndex(p => p.id === mine);
        const won = MODES[this.mode]?.teams ? ev.winTeam === this.myTeam : rank === 0;
        this._xp(200, 'Maç'); if (won) this._xp(400, 'Galibiyet'); else if (rank >= 0 && rank < 3) this._xp(150, 'İlk 3');
        this._coins(REWARD.match + (won ? REWARD.win : rank >= 0 && rank < 3 ? REWARD.top3 : 0));
        this.onMatchReward?.();
        this.profile?.matchDone(won);
        break;
      }
      case 'level':
        if (ev.id === mine) {
          const w = WEAPONS[ev.w];
          this.hud.banner(`SEVİYE ${ev.lvl + 1}`, `${w.name} · ${w.label}`, 'big');
          audio.spawn();
        }
        break;
      case 'matchStart':
        this.scores.state = 'playing';
        if (ev.map) this.setMap(ev.map);
        this.hud.banner('YENİ MAÇ', `${this.map.name} · ${MODES[this.mode]?.name || ''}`, 'big');
        this.xpMatch = 0;
        this.coinsMatch = 0;
        break;
      default: break;
    }
  }

  _xp(n, reason) {
    if (!this.profile || this.tutorial) return;
    this.xpMatch += n;
    const ups = this.profile.addXp(n);
    this.hud.xpPop(n, reason);
    if (ups > 0) { this.hud.banner(`SEVİYE ${this.profile.data.level}`, 'yeni seviyeye ulaştın', 'big'); audio.kill(6); }
  }

  _coins(n) {
    if (!this.profile || this.tutorial || n <= 0) return;
    this.coinsMatch += n;
    this.profile.addCoins(n);
  }

  setMap(id, force = false) {
    if (!id || (id === this.map?.id && !force)) return;
    this.map = getMap(id);
    this.world = new CollisionWorld(this.map);
    const view = this.onMap?.(id);
    if (view) this.mapView = view;
    this.effects.clear();
    for (const n of this.nades.values()) n.mesh.removeFromParent();
    this.nades.clear();
    this._clearRockets();
  }

  _clearRockets() {
    for (const v of this.rockets.values()) v.mesh.removeFromParent();
    for (const v of this.localRockets) v.mesh.removeFromParent();
    this.rockets.clear();
    this.localRockets.length = 0;
  }

  _disconnected() {
    if (this.ended) return;
    this.hud.chat('', '', 'Sunucu bağlantısı koptu.', true);
    setTimeout(() => this.onExit?.('Sunucu bağlantısı koptu.'), 1200);
  }

  // ------------------------------------------------------------------ simulation
  _speedMul() {
    const w = WEAPONS[this.weapons.loadout[this.weapons.slot]];
    return w.moveMul * (1 - this.weapons.adsT * (1 - 0.68));
  }

  _simulate(cmd, replay) {
    const ev = simulateMove(this.move, cmd, this.world, { speedMul: this._speedMul(), others: this._bodies() });
    const eye = { x: this.move.x, y: this.move.y + eyeHeight(this.move), z: this.move.z };
    const shots = [];
    const prevSlot = this.weapons.slot;
    const wasReloading = this.weapons.reloadT > 0;
    const prevNade = this.weapons.nadeCd || 0;
    simulateWeapon(this.weapons, cmd, this.move, eye, this.seed, shots);
    if (replay) return;
    if (this.move.onGround && !this.move.sliding) {
      this.stepDist += Math.hypot(this.move.vx, this.move.vz) * cmd.dt;
      if (this.stepDist > 2.3) { this.stepDist = 0; audio.step(null, this.move.crouching ? 0.04 : 0.09); }
    }
    this.tutorial?.onMoveEvent(ev);
    if (ev.jumped) audio.jump();
    if (ev.landed > 3) { audio.land(ev.landed); this.viewmodel.onLand(ev.landed); this.landDip.v -= Math.min(ev.landed, 14) * 0.09; }
    if (ev.slid) { audio.slide(); }
    if (ev.padded) { audio.pad(); this.effects.padBurst(this.move.x, this.move.y, this.move.z); this.fovKick = 1; }
    if (this.weapons.nadeCd > prevNade + 1) { this.viewmodel.onThrow(); audio.throwNade(); }
    if (this.weapons.slot !== prevSlot) { audio.swap(); this.hud.weaponSwitched?.(this.weapons.loadout[this.weapons.slot]); }
    if (!wasReloading && this.weapons.reloadT > 0) { audio.reload(this.weapons.loadout[this.weapons.slot]); this.tutorial?.onReload(); }
    for (const shot of shots) this._onLocalShot(shot);
  }

  // Rendered remote players as obstacles (matches what the server collides with
  // closely enough; any difference is reconciled and smoothed).
  // Nearest visible enemy inside a small cone around the crosshair.
  // Returns the view angles (recoil-compensated) to its chest/head.
  _assistTarget() {
    const cam = this.rc.camera.position;
    const vy = this.yaw + this.weapons.recoilY, vp = this.pitch + this.weapons.recoilP;
    let best = null, bestErr = Infinity;
    for (const r of this.remotes.values()) {
      if (!r.alive || !r.pose || !r.visible || r.protected || r.ally) continue;
      const dx = r.pose.x - cam.x, dz = r.pose.z - cam.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 60 || dist < 0.5) continue;
      const crouch = r.pose.crouching || r.pose.sliding;
      const chestY = r.pose.y + (crouch ? 0.72 : 1.18);
      const yaw = Math.atan2(-dx, -dz);
      const pitch = Math.atan2(chestY - cam.y, dist);
      const err = Math.hypot(wrapAngle(yaw - vy), pitch - vp);
      const cone = Math.atan2(0.75, dist) + 0.025;
      if (err < cone && err < bestErr) { bestErr = err; best = { yaw: yaw - this.weapons.recoilY, pitch: pitch - this.weapons.recoilP, weight: 1 - err / cone }; }
    }
    return best;
  }

  _bodies() {
    const out = [];
    for (const r of this.remotes.values()) if (r.alive && r.pose) out.push(bodyBox(r.pose));
    return out;
  }

  _spawnRocketView(x, y, z, dir) {
    const r = createRocket(0, null, x, y, z, dir.x, dir.y, dir.z);
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(ROCKET_GEO, ROCKET_MAT);
    body.castShadow = true;
    const glow = new THREE.Mesh(ROCKET_GLOW_GEO, ROCKET_GLOW);
    glow.position.z = 0.24;
    mesh.add(body, glow);
    mesh.position.set(x, y, z);
    mesh.lookAt(x - dir.x, y - dir.y, z - dir.z);
    this.rc.scene.add(mesh);
    return { r, mesh, age: 0 };
  }

  _stepRocketView(v, dt) {
    v.age += dt;
    if (v.r.dead) { v.mesh.visible = false; return; }
    stepRocket(v.r, this.world, dt);
    v.mesh.position.set(v.r.x, v.r.y, v.r.z);
    if (v.offset) v.mesh.position.addScaledVector(v.offset, Math.max(0, 1 - v.age / 0.18));
    if (v.age < 0.06) return; // no smoke in the shooter's face
    const n = Math.ceil(dt / 0.012);
    for (let i = 0; i < n; i++) {
      const k = i / n;
      this.effects.trail(v.r.x - v.r.vx * dt * k, v.r.y - v.r.vy * dt * k, v.r.z - v.r.vz * dt * k);
    }
  }

  _updateRockets(dt) {
    // Ages past 5 s never happen normally (the server boom removes them).
    for (const [id, v] of this.rockets) {
      this._stepRocketView(v, dt);
      if (v.age > 5) { v.mesh.removeFromParent(); this.rockets.delete(id); }
    }
    for (const v of this.localRockets) this._stepRocketView(v, dt);
    while (this.localRockets.length && this.localRockets[0].age > 2) this.localRockets.shift().mesh.removeFromParent();
  }

  _onLocalShot(shot) {
    const w = WEAPONS[shot.weapon];
    this.viewmodel.onFire();
    audio.shot(w.id);
    if (w.kind === 'projectile') {
      this.punch.v += 3.2;
      this.shake.v += 5;
      this.muzzleLight.intensity = 30; this.muzzleLightT = 0.07;
      this.muzzleLight.position.copy(this.viewmodel.muzzleWorld(this.rc.camera, this._v.clone()));
      const d = shot.dirs[0];
      // Same spawn point the server uses so the predicted flight lines up.
      let ox = shot.ox + d.x * 0.6, oy = shot.oy + d.y * 0.6 - 0.08, oz = shot.oz + d.z * 0.6;
      if (!this.world.visible(shot.ox, shot.oy, shot.oz, ox, oy, oz)) { ox = shot.ox; oy = shot.oy; oz = shot.oz; }
      const v = this._spawnRocketView(ox, oy, oz, d);
      // Draw it leaving the launcher tube, converging onto the true path.
      const m = this.viewmodel.muzzleWorld(this.rc.camera, this._v2.clone());
      v.offset = new THREE.Vector3(m.x - ox, m.y - oy, m.z - oz);
      this.localRockets.push(v);
      return;
    }
    if (w.id === 'shotgun') audio.pump(0.15);
    this.punch.v += (w.id === 'sniper' ? 2.6 : w.id === 'shotgun' ? 2.4 : w.id === 'pistol' ? 1.1 : 0.75) * (1 - this.weapons.adsT * 0.5);
    this.shake.v += w.id === 'shotgun' || w.id === 'sniper' ? 4 : w.kind === 'melee' ? 0 : 1.2;
    if (w.kind !== 'melee') { this.muzzleLight.intensity = w.id === 'shotgun' || w.id === 'sniper' ? 26 : 14; this.muzzleLightT = 0.05; }
    const muzzle = this.viewmodel.muzzleWorld(this.rc.camera, this._v.clone());
    this.muzzleLight.position.copy(muzzle);
    for (const d of shot.dirs) {
      const wall = this.world.raycast(shot.ox, shot.oy, shot.oz, d.x, d.y, d.z, w.range, {});
      let maxD = wall ? wall.dist : w.range;
      let hit = null;
      for (const r of this.remotes.values()) {
        if (!r.pose || !r.alive || r.ally) continue;
        const h = rayPlayer(shot.ox, shot.oy, shot.oz, d.x, d.y, d.z, r.pose, maxD, w.meleeRadius || 0.02);
        if (h && h.dist < maxD) { maxD = h.dist; hit = { r, zone: h.zone }; }
      }
      const end = new THREE.Vector3(shot.ox + d.x * maxD, shot.oy + d.y * maxD, shot.oz + d.z * maxD);
      if (w.kind !== 'melee') this.effects.tracer(muzzle, end, 0xffe6a8, w.id === 'sniper' ? 0.045 : 0.025);
      if (hit) {
        this.effects.hitBurst(end.x, end.y, end.z, hit.r.color, hit.zone === 'head');
        if (!this.predictedHits.has(hit.r.id) || this._now() - this.predictedHits.get(hit.r.id) > 0.05) {
          this.hud.hitmarker(hit.zone === 'head' ? 'head' : 'body');
          audio.hit(hit.zone === 'head');
        }
        this.predictedHits.set(hit.r.id, this._now());
        this.stats.predictedHits++;
      } else if (wall && w.kind !== 'melee') {
        this._impactAt(this._v2.set(shot.ox, shot.oy, shot.oz), end, wall.normal);
      }
    }
  }

  _impactAt(origin, end, normal) {
    let n = normal;
    if (!n) {
      // Recover the surface normal by re-casting toward the end point.
      const d = this._v.copy(end).sub(origin);
      const len = d.length();
      if (len < 0.01) return;
      d.divideScalar(len);
      const r = this.world.raycast(origin.x, origin.y, origin.z, d.x, d.y, d.z, len + 0.5, {});
      if (!r) return;
      n = r.normal;
      end = { x: r.x, y: r.y, z: r.z };
    }
    this.effects.impact(end.x, end.y, end.z, n.x, n.y, n.z);
  }

  _onLocalSpawn() {
    if (!this.hintShown) {
      this.hintShown = true;
      this.hud.hint(this.input.touchMode
        ? 'Sol: hareket (sonuna kadar it = koş) · Sağ: sürükle = nişan · ATEŞ basılıyken de nişan alınır'
        : 'WASD hareket · Shift koş · Space zıpla · C kay/eğil · G bomba · 1-3 silah');
    }
    this.deathCam = null;
    this.smooth.set(0, 0, 0);
    this.viewY = this.move.y;
    this.pending.length = 0;
    this.desiredSlot = 0;
    this.hud.death(false);
    this.viewmodel.setWeapon(this.weapons.loadout[0], true);
    this.hud.weaponSwitched?.(this.weapons.loadout[0], true);
    audio.spawn();
  }

  _onLocalDeath() {
    if (!this.tutorial) this.profile?.addDeath();
    const cam = this.rc.camera;
    this.deathCam = { pos: cam.position.clone(), t: 0, yaw: this.yaw };
    this.input.mouse.left = false;
    audio.hurt();
  }

  // ------------------------------------------------------------------ frame
  setPaused(p) {
    this.paused = p;
    if (p) this.input.releaseAll();
  }

  frame(dt) {
    this.clock += dt;
    const input = this.input;
    this.transport.update(this.paused && this.transport.kind === 'local' ? 0 : dt);
    if (!this.myId) { this.rc.render(); return; }

    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = Math.round(this.fpsN / this.fpsAcc); this.fpsAcc = 0; this.fpsN = 0; }

    // --- Keys that are not part of commands ---
    if (!this.chatOpen) this._handleKeys();

    // --- Look ---
    const w = WEAPONS[this.weapons.loadout[this.weapons.slot]];
    const [mdx, mdy] = input.consumeMouse();
    const adsK = this.weapons.adsT;
    const zoomSens = lerp(1, this.settings.adsSensitivity * w.adsFov, adsK);
    let sens = SENS_BASE * this.settings.sensitivity * zoomSens;
    const assist = this.settings.aimAssist && this.alive && !this.paused && w.kind === 'hitscan' ? this._assistTarget() : null;
    if (assist) sens *= 1 - 0.4 * this.settings.aimAssistStrength * assist.weight;   // friction
    if (this.alive && !this.paused) {
      this.yaw = wrapAngle(this.yaw - mdx * sens);
      this.pitch = clamp(this.pitch - mdy * sens * (this.settings.invertY ? -1 : 1), -1.52, 1.52);
      // Magnetism only while the player is actively aiming/shooting.
      const active = mdx !== 0 || mdy !== 0 || input.mouse.left || (this.weapons.adsT > 0 && this.weapons.adsT < 1);
      if (assist && active) {
        const rate = (adsK > 0.3 ? 7 : 3.5) * this.settings.aimAssistStrength * assist.weight;
        const k = damp(rate, dt);
        this.yaw = wrapAngle(this.yaw + wrapAngle(assist.yaw - this.yaw) * k);
        this.pitch += (assist.pitch - this.pitch) * k;
      }
    }
    this.lastLookDX = mdx; this.lastLookDY = mdy;

    // --- Commands (split long frames so the sim step stays small) ---
    let [mx, mz] = this.chatOpen || this.paused ? [0, 0] : input.moveAxes();
    let buttons = this.chatOpen || this.paused ? 0 : input.buttons();
    // Optional autopilot (trailer capture / attract mode): a bot brain drives
    // the local player through the same command path as a human.
    if (this.autopilot && this.alive) {
      const ap = this.autopilot(dt);
      if (ap) { mx = ap.mx; mz = ap.mz; buttons = ap.buttons; this.yaw = ap.yaw; this.pitch = ap.pitch; if (ap.slot !== undefined) this.desiredSlot = ap.slot; }
    }
    let remaining = Math.min(dt, 0.25);
    while (remaining > 1e-5) {
      const cdt = Math.min(remaining, MAX_CMD_DT);
      remaining -= cdt;
      const cmd = { seq: this.seq++, dt: cdt, mx, mz, yaw: this.yaw, pitch: this.pitch, buttons, slot: this.desiredSlot, vt: Math.round(this._renderTime() * 1000) / 1000, d: this.alive ? 0 : 1 };
      if (this.alive && this.scores.state !== 'ended') {
        this._simulate(cmd, false);
        this.pending.push(cmd);
        if (this.debugPred) this.debugPred.set(cmd.seq, { m: { ...this.move }, w: JSON.parse(JSON.stringify(this.weapons)) });
      }
      this.outbox.push(cmd);
    }
    this.sendAcc += dt;
    if (this.sendAcc >= SEND_INTERVAL || this.outbox.length >= 6) {
      this.sendAcc = 0;
      this.transport.send('cmds', this.outbox);
      this.outbox = [];
    }
    if (this.pending.length > 240) this.pending.splice(0, this.pending.length - 240);

    this._updateRemotes(dt);
    this._updateCamera(dt);
    this._updateViewmodel(dt);
    this.effects.update(dt);
    if (this.muzzleLightT > 0) { this.muzzleLightT -= dt; if (this.muzzleLightT <= 0) this.muzzleLight.intensity = 0; }
    this._updateNades(dt);
    this._updateRockets(dt);
    this._updateHill(dt);
    this.corpses = this.corpses.filter(c => { const keep = c.update(dt); if (!keep) c.obj.removeFromParent(); return keep; });
    animateMapView(this.mapView, this._now());
    this.tutorial?.update(dt);
    this._updateHud(dt);
    const cam = this.rc.camera;
    audio.setListener(cam.position, cam.getWorldDirection(this._v));
    this.rc.render();
    input.clearPressed();
  }

  _hillPos() {
    const hs = this.map.hills;
    return this.hill && hs?.length ? hs[this.hill.i % hs.length] : null;
  }

  _hillState() {
    const o = this.hill?.o ?? -1;
    return o === 2 ? 'contested' : o < 0 ? 'neutral' : o === this.myTeam ? 'ally' : 'enemy';
  }

  _updateHill(dt) {
    const pos = this._hillPos();
    this.hillView.update(pos, this._hillState(), this._now());
    if (!pos) { this.hud.hillMarker(null); return; }
    this.hillTLocal = Math.max(0, (this.hillTLocal ?? 0) - dt);
    // On-screen marker (clamped to the screen edge when behind/off-screen).
    const cam = this.rc.camera;
    const v = this._v2.set(pos.x, pos.y + 1.4, pos.z).project(cam);
    const behind = v.z > 1;
    let x = v.x, y = v.y;
    if (behind) { x = -x; y = -y; }
    const off = behind || Math.abs(x) > 0.92 || Math.abs(y) > 0.86;
    if (off) { const k = Math.min(0.92 / Math.max(Math.abs(x), 1e-4), 0.86 / Math.max(Math.abs(y), 1e-4)); x *= k; y *= k; }
    const el = this.rc.renderer.domElement;
    const d = Math.hypot(pos.x - this.move.x, pos.z - this.move.z);
    const inside = d < 4.6 && this.move.y > pos.y - 0.6 && this.move.y < pos.y + 2.8;
    this.hud.hillMarker({
      x: (x * 0.5 + 0.5) * el.clientWidth, y: (-y * 0.5 + 0.5) * el.clientHeight,
      text: inside ? 'BÖLGEDESİN' : `${Math.round(d)} m`, state: this._hillState(), t: Math.ceil(this.hillTLocal),
    });
  }

  _updateNades(dt) {
    for (const n of this.nades.values()) {
      const g = n.g;
      const vy0 = g.vy;
      stepGrenade(g, this.world, dt);
      if (vy0 < -2 && g.vy > 0) audio.bounce({ x: g.x, y: g.y, z: g.z });
      n.mesh.position.set(g.x, g.y + 0.08, g.z);
      if (!g.rest) { n.mesh.rotation.x += n.spin * dt; n.mesh.rotation.z += n.spin * 0.6 * dt; }
      // Blink faster as the fuse runs out.
      const left = GRENADE.fuse - g.t;
      n.mesh.material.emissiveIntensity = 1;
      n.mesh.scale.setScalar(Math.sin(g.t * (left < 0.7 ? 40 : 14)) > 0.6 ? 1.15 : 1);
      if (g.t > GRENADE.fuse + 1.5) { n.mesh.removeFromParent(); this.nades.delete(g.id); }
    }
  }

  _handleKeys() {
    const input = this.input;
    if (!this.alive) {
      // Pick the next primary while dead.
      PRIMARY_IDS.forEach((id, i) => {
        if (input.consumePressed(`Digit${i + 1}`)) this.setPrimary(id);
      });
      return;
    }
    const set = s => { if (s !== this.desiredSlot) { this.lastSlot = this.desiredSlot; this.desiredSlot = s; } };
    if (input.consumePressed('Digit1')) set(0);
    if (input.consumePressed('Digit2')) set(1);
    if (input.consumePressed('Digit3')) set(2);
    if (input.consumePressed('KeyQ')) set(this.lastSlot);
    if (input.wheel) {
      set((this.desiredSlot + (input.wheel > 0 ? 1 : 2)) % 3);
      input.wheel = 0;
    }
    const ammo = this.weapons.ammo[this.weapons.slot];
    const wid = this.weapons.loadout[this.weapons.slot];
    if (input.mouse.left && WEAPONS[wid].kind !== 'melee' && ammo === 0 && this.weapons.reloadT <= 0 && !this._dryT) {
      audio.dry(); this._dryT = true; setTimeout(() => { this._dryT = false; }, 250);
    }
  }

  setPrimary(id) {
    if (!PRIMARY_IDS.includes(id)) return;
    this.primary = id;
    this.settings.primary = id;
    this.transport.send('loadout', { primary: id });
    audio.ui();
  }

  sendChat(text) { if (text.trim()) this.transport.send('chat', { text }); }

  _interpolate(r, rt) {
    const b = r.buf;
    if (!b.length) return null;
    let a = b[0], c = b[b.length - 1];
    if (rt <= a.t) return { ...a };
    if (rt >= c.t) {
      // Short extrapolation hides a late packet.
      const ex = Math.min(rt - c.t, 0.08);
      return { ...c, x: c.x + c.vx * ex, z: c.z + c.vz * ex };
    }
    for (let i = b.length - 1; i > 0; i--) {
      if (b[i - 1].t <= rt) { a = b[i - 1]; c = b[i]; break; }
    }
    const k = (rt - a.t) / Math.max(1e-4, c.t - a.t);
    return {
      x: lerp(a.x, c.x, k), y: lerp(a.y, c.y, k), z: lerp(a.z, c.z, k),
      yaw: lerpAngle(a.yaw, c.yaw, k), pitch: lerp(a.pitch, c.pitch, k),
      vx: lerp(a.vx, c.vx, k), vz: lerp(a.vz, c.vz, k), flags: k < 0.5 ? a.flags : c.flags,
      w: k < 0.5 ? a.w : c.w, hp: c.hp, alive: a.alive && c.alive,
    };
  }

  _updateRemotes(dt) {
    const rt = this._renderTime();
    const cam = this.rc.camera.position;
    for (const r of this.remotes.values()) {
      const p = this._interpolate(r, rt);
      if (!p) continue;
      const fl = p.flags;
      r.alive = p.alive;
      r.hp = p.hp;
      r.pose = { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, crouching: (fl & 2) !== 0, sliding: (fl & 4) !== 0, onGround: (fl & 8) !== 0, sprinting: (fl & 128) !== 0, ads: (fl & 16) !== 0, vx: p.vx, vz: p.vz };
      r.protected = (fl & 64) !== 0;
      r.char.root.visible = r.alive;
      if (!r.alive) continue;
      r.char.setCamo(r.camo);
      r.char.setWeapon(p.w);
      r.char.update(dt, { ...r.pose, reloading: (fl & 32) !== 0 });
      // Footsteps.
      if (r.pose.onGround && !r.pose.sliding) {
        r.stepDist += Math.hypot(p.vx, p.vz) * dt;
        if (r.stepDist > 2.4) {
          r.stepDist = 0;
          const d = Math.hypot(p.x - cam.x, p.z - cam.z);
          if (d < 28) audio.step({ x: p.x, y: p.y, z: p.z }, 0.25);
        }
      }
      // Line of sight for name tags (throttled).
      r.losT -= dt;
      if (r.losT <= 0) {
        r.losT = 0.15;
        r.visible = this.world.visible(cam.x, cam.y, cam.z, p.x, p.y + 1.5, p.z) || this.world.visible(cam.x, cam.y, cam.z, p.x, p.y + 0.6, p.z);
      }
    }
  }

  _updateCamera(dt) {
    const cam = this.rc.camera;
    const m = this.move;
    const w = WEAPONS[this.weapons.loadout[this.weapons.slot]];
    stepSpring(this.punch, 260, 22, dt);
    stepSpring(this.shake, 300, 18, dt);
    stepSpring(this.landDip, 160, 16, dt);
    this.smooth.multiplyScalar(Math.exp(-dt * 14));
    if (this.smooth.lengthSq() < 1e-8) this.smooth.set(0, 0, 0);

    if (this.deathCam) {
      // Death camera: rise above the body and turn toward the killer.
      const dc = this.deathCam;
      dc.t += dt;
      const k = Math.min(1, dc.t / 0.8);
      const ease = 1 - Math.pow(1 - k, 3);
      cam.position.set(dc.pos.x, dc.pos.y + ease * 2.2, dc.pos.z);
      const killer = this.killerId ? this.remotes.get(this.killerId) : null;
      let yaw = dc.yaw + dt * 0.3, pitch = -0.35 * ease;
      if (killer?.pose) {
        const dx = killer.pose.x - cam.position.x, dz = killer.pose.z - cam.position.z, dy = killer.pose.y + 1.2 - cam.position.y;
        yaw = Math.atan2(-dx, -dz);
        pitch = Math.atan2(dy, Math.hypot(dx, dz));
      }
      dc.yaw = lerpAngle(dc.yaw, yaw, damp(4, dt));
      dc.pitch = lerp(dc.pitch ?? 0, pitch, damp(4, dt));
      cam.rotation.set(dc.pitch, dc.yaw, 0.12 * ease, 'YXZ');
    } else {
      const eyeTarget = eyeHeight(m);
      this.eyeH += (eyeTarget - this.eyeH) * damp(16, dt);
      // Smooth stair steps (only upward while grounded).
      if (m.onGround && m.y > this.viewY && m.y - this.viewY < 0.8) this.viewY += (m.y - this.viewY) * damp(20, dt);
      else this.viewY = m.y;
      cam.position.set(m.x + this.smooth.x, this.viewY + this.eyeH + this.smooth.y + this.landDip.x, m.z + this.smooth.z);
      // Subtle strafe roll + slide tilt.
      const rightVel = m.vx * Math.cos(this.yaw) + m.vz * -Math.sin(this.yaw);
      const rollTarget = clamp(-rightVel * 0.0035, -0.025, 0.025) + (m.sliding ? 0.05 : 0);
      this.roll += (rollTarget - this.roll) * damp(8, dt);
      const shake = this.shake.x * 0.004;
      cam.rotation.set(
        this.pitch + this.weapons.recoilP + this.punch.x * 0.012 + shake,
        this.yaw + this.weapons.recoilY + shake * 0.6,
        this.roll + shake * 0.5,
        'YXZ',
      );
    }
    // FOV: horizontal setting -> vertical, ADS zoom, speed kick.
    const base = vfovFromH(this.settings.fov, cam.aspect);
    const speed = Math.hypot(m.vx, m.vz);
    this.fovKick = Math.max(0, this.fovKick - dt * 1.5);
    const speedK = 1 + clamp((speed - MOVE.runSpeed) / 12, 0, 0.08) + this.fovKick * 0.05;
    const zoom = lerp(1, w.adsFov, this.weapons.adsT);
    const vf = 2 * Math.atan(Math.tan((base * Math.PI) / 360) * zoom * speedK) * 180 / Math.PI;
    if (Math.abs(cam.fov - vf) > 0.01) { cam.fov = vf; cam.updateProjectionMatrix(); }
  }

  _updateViewmodel(dt) {
    const vm = this.viewmodel;
    const wid = this.weapons.loadout[this.weapons.slot];
    vm.setWeapon(wid);
    vm.update(dt, {
      adsT: this.weapons.adsT, reloadT: this.weapons.reloadT, ammo: this.weapons.ammo[this.weapons.slot], drawT: this.weapons.drawT, sprintT: this.weapons.sprintT || 0,
      speed: Math.hypot(this.move.vx, this.move.vz), onGround: this.move.onGround, sliding: this.move.sliding,
      crouching: this.move.crouching, lookDX: this.lastLookDX / Math.max(dt * 60, 0.5), lookDY: this.lastLookDY / Math.max(dt * 60, 0.5),
      alive: this.alive && !this.deathCam,
    });
  }

  _project(x, y, z) {
    const v = this._v2.set(x, y, z).project(this.rc.camera);
    if (v.z > 1 || v.z < -1) return null;
    const el = this.rc.renderer.domElement;
    return { x: (v.x * 0.5 + 0.5) * el.clientWidth, y: (-v.y * 0.5 + 0.5) * el.clientHeight };
  }

  _updateHud(dt) {
    const hud = this.hud;
    hud.update(dt);
    hud.setHealth(this.hp);
    hud.setWeapon(this.weapons);
    const w = WEAPONS[this.weapons.loadout[this.weapons.slot]];
    // Crosshair gap reflects the real spread cone.
    const cam = this.rc.camera;
    const spread = w.kind === 'melee' ? 0.01 : spreadFor(w, this.weapons, this.move);
    const gap = (Math.tan(spread) / Math.tan((cam.fov * Math.PI) / 360)) * (window.innerHeight / 2) + 4;
    const adsHide = this.weapons.adsT > 0.6 && w.id !== 'shotgun';
    hud.setCrosshair(gap, this.alive && !adsHide && !this.deathCam);
    hud.scope(w.scope ? clamp((this.weapons.adsT - 0.75) / 0.2, 0, 1) : 0);

    // Timer / score.
    if (this.scores.state === 'playing') this.timeLeft = Math.max(0, this.timeLeft - dt);
    else this.matchEndT = Math.max(0, this.matchEndT - dt);
    hud.setTimer(this.timeLeft);
    const list = this.scores.list;
    const idx = list.findIndex(p => p.id === this.myId);
    const me = idx >= 0 ? list[idx] : null;
    hud.setModeScore({ mode: this.mode, rank: idx + 1, kills: me?.k || 0, limit: this.scores.killLimit || 30, team: this.myTeam, teamScore: this.scores.teamScore || [0, 0], teamNames: TEAM_NAMES, lvl: me?.lvl || 0, ladder: this.scores.ladder, hill: this.hill ? this._hillState() : null });
    hud.scoreboard(list, this.myId, this.input.down('Tab') && !this.chatOpen && this.scores.state !== 'ended', this.roomCode, this.map.name, this.mode);
    hud.matchEnd(this.scores.state === 'ended', list, this.myId, this.matchEndT, { mode: this.mode, winTeam: this.scores.winTeam, teamScore: this.scores.teamScore, myTeam: this.myTeam, xp: this.xpMatch, coins: this.coinsMatch, profile: this.profile });

    // Death screen.
    if (!this.alive && this.scores.state !== 'ended') {
      const k = this.killerId ? this.names.get(this.killerId) : null;
      hud.death(true, k?.name || '', this.respawnIn ?? 0, this.mode === 'gungame' ? null : this.primary);
      this.respawnIn = Math.max(0, (this.respawnIn ?? 0) - dt);
    } else hud.death(false);

    // Name tags.
    const tags = [];
    const now = this._now();
    for (const r of this.remotes.values()) {
      if (!r.alive || !r.pose) { tags.push({ id: r.id, show: false }); continue; }
      const d = Math.hypot(r.pose.x - cam.position.x, r.pose.z - cam.position.z);
      const p = (r.visible || d < 5 || r.ally) && d < 90 ? this._project(r.pose.x, r.pose.y + (r.pose.crouching || r.pose.sliding ? 1.85 : 2.3), r.pose.z) : null;
      tags.push({ id: r.id, show: !!p, x: p?.x, y: p?.y, name: r.ally ? `◆ ${r.name}` : r.name, color: r.ally ? '#7fd8ff' : r.color, hp: r.hp, alpha: r.protected ? 0.5 : (r.ally && !r.visible ? 0.65 : 1) });
    }
    hud.nametags(tags);
    // Radar: enemies who fired recently.
    const blips = [];
    for (const r of this.remotes.values()) {
      const age = now - r.lastFire;
      if (r.alive && r.pose && r.ally) blips.push({ x: r.pose.x, z: r.pose.z, a: 0.9, ally: true });
      else if (r.alive && r.pose && age < 2.5) blips.push({ x: r.pose.x, z: r.pose.z, a: 1 - age / 2.5 });
    }
    hud.radar(this.map, this.move, this.yaw, blips, this._hillPos());

    if (this.settings.showFps) hud.netstat(`${this.fps} FPS${this.transport.kind === 'online' ? ` · ${this.transport.ping} ms` : ' · çevrimdışı'}`);
    else hud.netstat('');
    const sp = Math.hypot(this.move.vx, this.move.vz);
    hud.speed(sp > MOVE.runSpeed + 1 ? `${sp.toFixed(1)} m/s` : '');
  }

  dispose() {
    this.ended = true;
    this.tutorial?.dispose();
    document.getElementById('top').style.display = '';
    this.transport.onMessage = null;
    this.transport.close();
    for (const r of this.remotes.values()) r.char.dispose();
    this.remotes.clear();
    for (const c of this.corpses) c.obj.removeFromParent();
    for (const n of this.nades.values()) n.mesh.removeFromParent();
    this.nades.clear();
    this._clearRockets();
    this.effects.clear();
    this.hillView.dispose();
    this.hud.hillMarker(null);
    for (const o of [this.effects.sparks.points, this.effects.debris.points, this.effects.smoke.points]) o.removeFromParent();
    for (const t of this.effects.tracers) t.mesh.removeFromParent();
    for (const d of this.effects.decals) d.removeFromParent();
    this.viewmodel.root.removeFromParent();
    this.muzzleLight.removeFromParent();
  }
}
