// Cinematic trailer capture. The game is stepped frame-by-frame (exact 60 fps,
// independent of capture speed) while an in-page "director" finds real bot
// firefights and films them: over-the-shoulder, side tracking, hero low
// angle, chase, bot POV with viewmodel, aerial. Cuts land on the music beat;
// kills trigger slow motion. Output: artifacts/cinema/frames + cuts.json.
// Usage: node tools/cinema.mjs   (dev server running)
import { chromium } from 'playwright';
import fs from 'node:fs';

const OUT = 'artifacts/cinema';
const FPS = 60;
fs.rmSync(`${OUT}/frames`, { recursive: true, force: true });
fs.mkdirSync(`${OUT}/frames`, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
page.on('pageerror', e => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:5173');
await page.waitForTimeout(1500);

await page.addStyleTag({ content: `
  body:not(.gp) #hud { display: none !important; }
  #hint, #netstat, #tutorial { display: none !important; }
  body.gp #tr .bars, body.gp #tr .vig { display: none; }
  body.gp #viewport canvas { filter: contrast(1.05) saturate(1.12); }
  #viewport canvas { filter: contrast(1.08) saturate(1.18) brightness(1.02); }
  #tr { position: fixed; inset: 0; pointer-events: none; z-index: 200; font-family: 'Chakra Petch', sans-serif; color: #fff; }
  #tr .bars::before, #tr .bars::after { content: ''; position: absolute; left: 0; right: 0; height: 10.5vh; background: #000; }
  #tr .bars::before { top: 0; } #tr .bars::after { bottom: 0; }
  #tr .vig { position: absolute; inset: 0; background: radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,.45) 100%); }
  #tr .flash { position: absolute; inset: 0; background: #fff; opacity: 0; }
  #tr .title { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; }
  #tr .title h1 { margin: 0; font-size: 24vh; line-height: .85; letter-spacing: -0.02em; text-shadow: 0 1.2vh 0 rgba(0,0,0,.35); }
  #tr .title h1 span { color: #ff7a2f; }
  #tr .title p { margin: 2vh 0 0; font-size: 3.6vh; letter-spacing: .4em; color: #2ee6d6; text-transform: uppercase; }
  #tr .cap { position: absolute; left: 6vw; bottom: 15vh; display: flex; flex-direction: column; gap: .8vh; }
  #tr .cap::before { content: ''; width: 9vh; height: .7vh; background: #2ee6d6; }
  #tr .cap:empty { display: none; }
  #tr .cap b { font-size: 8vh; line-height: 1; text-transform: uppercase; text-shadow: 0 .5vh 0 rgba(0,0,0,.45); }
  #tr .cap i { font-style: normal; font-size: 3.6vh; font-weight: 600; letter-spacing: .18em; color: #fff; text-transform: uppercase; text-shadow: 0 .3vh 0 rgba(0,0,0,.6); border-left: .6vh solid #ff7a2f; padding-left: 1.2vh; }
` });

// ---------------------------------------------------------------- director
await page.evaluate(({ FPS }) => {
  const R = window.__rift;
  const ov = document.createElement('div');
  ov.id = 'tr';
  ov.innerHTML = '<div class="vig"></div><div class="bars"></div><div class="title"></div><div class="cap"></div><div class="flash"></div>';
  document.body.appendChild(ov);
  const $t = ov.querySelector('.title'), $c = ov.querySelector('.cap'), $f = ov.querySelector('.flash');
  const BEAT = 60 / 128;
  const V = (x = 0, y = 0, z = 0) => ({ x, y, z });
  const lerp = (a, b, k) => a + (b - a) * k;
  const damp = (r, dt) => 1 - Math.exp(-r * dt);
  const D = window.__cine = {
    vt: 0, cuts: [], kills: [], titleUntil: 0, capUntil: 0, flash: 0,
    slow: 1, slowUntil: 0, shot: null, nextCut: 0, cam: { p: V(), l: V(), fov: 50 }, snap: true,
    title(h, p, dur) {
      this.locked = !!h; $t.innerHTML = h ? `<h1>${h}</h1><p>${p || ''}</p>` : ''; this.titleUntil = this.vt + (dur || 0); },
    cap(b, i, dur) { $c.innerHTML = b ? `<b>${b}</b><i>${i || ''}</i>` : ''; this.capUntil = this.vt + (dur || 0); },
    get s() { return R.session; },
    get room() { return R.session.transport.room; },

    // Gameplay segment: the real first-person view + HUD, driven by a bot brain.
    // Gameplay scene: the local player plays the whole scene on autopilot;
    // the screen shows their first-person view while they are fighting and
    // the director's cinematic otherwise.
    async gameplay(on) {
      const s = this.s, room = this.room, me = room.players.get(s.myId);
      this.B ??= await import('/src/shared/bot.js');
      this.gpScene = on;
      if (on) {
        if (!me.alive) room._respawn(me);
        me.spawnProtect = 0.5;
        // Drop the hero next to the hottest fight (but not on top of it).
        const f = this.pickFight();
        const A = f && room.players.get(f.a);
        if (A) {
          let best = null, bd = 1e9;
          for (const sp of room.map.spawns) {
            const d = Math.hypot(sp.x - A.move.x, sp.z - A.move.z);
            if (d > 8 && d < bd && Math.abs(sp.y - A.move.y) < 1) { bd = d; best = sp; }
          }
          if (best) Object.assign(me.move, { x: best.x, y: best.y + 0.02, z: best.z, vx: 0, vy: 0, vz: 0, yaw: Math.atan2(-(A.move.x - best.x), -(A.move.z - best.z)) });
        }
        const brain = this.B.createBrain('hard', Math.random);
        brain.aimYaw = me.move.yaw;
        this.apBrain = brain;
        s.autopilot = dt => {
          if (!me.alive) return null;
          const c = this.B.botThink(me, brain, room, dt);
          c.pitch = Math.max(-0.5, Math.min(0.35, c.pitch));
          return c;
        };
        this.enterGp();
      } else {
        this.exitGp();
        s.autopilot = null;
        me.alive = false; me.hp = 0; me.respawnAt = 1e12;
      }
    },
    enterGp() {
      const s = this.s;
      document.body.classList.add('gp');
      s._updateCamera = s.constructor.prototype._updateCamera;
      s._updateViewmodel = s.constructor.prototype._updateViewmodel;
      s.deathCam = null;
      this.gp = true; this.gpSwitchT = this.vt; this.gpIdle = 0;
      this.cuts.push({ t: this.vt, kind: 'gameplay' });
    },
    exitGp() {
      const s = this.s;
      document.body.classList.remove('gp');
      s._updateCamera = dt => this.camera(dt);
      s._updateViewmodel = dt => this.viewmodel(dt);
      if (this.gp) { this.shot = null; this.nextCut = this.vt; this.snap = true; this.gpSwitchT = this.vt; }
      this.gp = false;
    },

    // Gameplay is only interesting once the player is engaging someone.
    gpReady() {
      const b = this.apBrain, t = b?.targetId && this.room.players.get(b.targetId);
      return !!(t && t.alive && b.seenT > 0.1);
    },

    install(mode) {
      const s = this.s;
      this.mode = mode;
      this.shot = null; this.nextCut = this.vt; this.snap = true;
      // Spectator: the local player sits out (dead, never respawns).
      const me = this.room.players.get(s.myId);
      me.alive = false; me.hp = 0; me.respawnAt = 1e12;
      s._updateCamera = dt => this.camera(dt);
      s._updateViewmodel = dt => this.viewmodel(dt);
      s.fxScale = 2.2;
      this.gp = false;
      const onEv = s._onEvent.bind(s);
      s._onEvent = ev => {
        onEv(ev);
        // Hero kill in first person: short slow-mo punch.
        if (ev.e === 'kill' && this.gp && ev.k === s.myId && ev.v !== s.myId) {
          this.kills.push(this.vt); this.slow = 0.45; this.slowUntil = this.vt + 0.5; this.flash = 0.15;
        }
        if (ev.e === 'kill' && !this.gp && !this.locked && this.shot && (ev.v === this.shot.b || ev.k === this.shot.a)) {
          this.slow = 0.28; this.slowUntil = this.vt + 1.25;
          this.kills.push(this.vt);
          this.flash = 0.35;
          this.shot.killAt = [ev.x, ev.y, ev.z];
          this.nextCut = Math.max(this.nextCut, this.vt + 1.0);
        }
        if (ev.e === 'shot' && this.shot?.kind === 'pov' && ev.id === this.shot.a) s.viewmodel.onFire();
        // A bot lobs a grenade: follow it to the blast.
        if (!this.gp && !this.locked && ev.e === 'nade' && this.vt > this.slowUntil && Math.random() < 0.7) {
          this.shot = { kind: 'nade', id: ev.id, t: 0, side: Math.random() < 0.5 ? 1 : -1 };
          this.nextCut = this.vt + 3.2; this.snap = true; this.cuts.push({ t: this.vt, kind: 'nade' });
        }
        if (!this.gp && ev.e === 'boom' && this.shot?.kind === 'nade' && this.shot.id === ev.id) {
          this.shot.boomAt = ev.p; this.flash = 0.25; this.slow = 0.4; this.slowUntil = this.vt + 0.6;
          this.kills.push(this.vt); this.nextCut = this.vt + 1.1;
        }
      };
    },

    pose(id) { const r = this.s.remotes.get(id); return r?.alive && r.pose ? r.pose : null; },

    // Pick the most cinematic live firefight from the room's ground truth.
    pickFight() {
      const room = this.room, now = room.now;
      let best = null, bs = -1e9;
      for (const a of room.players.values()) {
        if (!a.isBot || !a.alive || !a.brain?.targetId) continue;
        const b = room.players.get(a.brain.targetId);
        if (!b?.alive) continue;
        const d = Math.hypot(a.move.x - b.move.x, a.move.z - b.move.z);
        const firing = now - a.lastShotT < 0.5 ? 10 : 0;
        const backfire = now - b.lastShotT < 0.6 ? 6 : 0;
        const mutual = b.brain?.targetId === a.id ? 8 : 0;
        const los = room.world.visible(a.move.x, a.move.y + 1.6, a.move.z, b.move.x, b.move.y + 1.2, b.move.z) ? 6 : -20;
        const score = firing + backfire + mutual + los - Math.abs(d - 12) * 0.6 + Math.random() * 3 + (this.shot && a.id === this.shot.a ? -6 : 0);
        if (score > bs && this.pose(a.id) && this.pose(b.id)) { bs = score; best = { a: a.id, b: b.id, score }; }
      }
      return best;
    },

    nextShot() {
      const f = this.pickFight();
      const kinds = ['ots', 'pov', 'chase', 'ots', 'side', 'pov', 'ots', 'hero'];  // hero is rare
      if (!f) {
        // No fight right now: track a running bot instead of a static aerial.
        const bots = [...this.room.players.values()].filter(p => p.isBot && p.alive && this.pose(p.id));
        const a = bots[Math.floor(Math.random() * bots.length)];
        return a ? { kind: 'chase', a: a.id, b: a.id, t: 0, side: Math.random() < 0.5 ? 1 : -1 } : { kind: 'aerial', t: 0 };
      }
      let kind = kinds[Math.floor(Math.random() * kinds.length)];
      if (this.safeNext) { this.safeNext = false; kind = f.score >= 20 && this.shot?.kind !== 'pov' ? 'pov' : 'ots'; }
      if (kind === 'pov' && f.score < 20) kind = 'ots';   // POV only in a hot, visible fight
      if (this.shot && kind === this.shot.kind) kind = kinds[(kinds.indexOf(kind) + 3) % kinds.length];
      // ~25% of shots keep a dramatic low angle; the rest stay above head height.
      return { kind, ...f, t: 0, side: Math.random() < 0.5 ? 1 : -1, low: kind !== 'pov' && Math.random() < 0.25 };
    },

    // Keep the camera out of walls: pull it toward the subject until visible.
    clear(p, target) {
      const w = this.s.world;
      for (let k = 0; k < 8; k++) {
        if (w.visible(p.x, p.y, p.z, target.x, target.y, target.z)) return p;
        p = V(lerp(p.x, target.x, 0.25), Math.max(p.y, target.y + 0.4), lerp(p.z, target.z, 0.25));
      }
      return p;
    },

    camera(dt) {
      const prev = this.shot;
      this._camera(dt);
      if (this.shot !== prev && this.shot?.kind !== 'aerial' && !this.locked) {
        for (let i = 0; i < 4 && !this.seenNow().seen; i++) {
          this.nextCut = this.vt - 1;
          this.safeNext = i === 0;
          this._camera(0);
        }
      }
    },

    _camera(dt) {
      const s = this.s, c = s.rc.camera;
      // Cuts on the beat.
      if (!this.shot || this.vt >= this.nextCut || (this.shot.kind !== 'aerial' && !this.pose(this.shot.a) && !this.shot.killAt)) {
        this.shot = this.nextShot();
        const beats = this.shot.kind === 'pov' ? 8 : [4, 6, 8][Math.floor(Math.random() * 3)];
        const t = this.vt + beats * BEAT;
        this.nextCut = Math.round(t / BEAT) * BEAT;
        this.cuts.push({ t: this.vt, kind: this.shot.kind });
        this.snap = true;
      }
      const sh = this.shot;
      sh.t += dt;
      if (sh.kind !== 'aerial' && sh.t > 4.5 && this.vt + 0.05 < this.nextCut) this.nextCut = this.vt;
      if ((sh.kind === 'nade' || sh.killAt) && sh.t > 0.3) {
        const cp = this.cam.p, L = this.cam.l;
        if (!s.world.visible(cp.x, cp.y, cp.z, L.x, L.y + 0.3, L.z)) { sh.blind2 = (sh.blind2 || 0) + dt; if (sh.blind2 > 0.3) this.nextCut = Math.min(this.nextCut, this.vt); }
      }
      // Dead air guard: if neither fighter is visible from the camera, cut soon.
      if (sh.kind !== 'aerial' && sh.kind !== 'nade' && !sh.killAt) {
        const pa = this.pose(sh.a), pb = this.pose(sh.b), cp = this.cam.p, w = s.world;
        const cf = { x: this.cam.l.x - cp.x, y: this.cam.l.y - cp.y, z: this.cam.l.z - cp.z };
        const cfl = Math.hypot(cf.x, cf.y, cf.z) || 1;
        const seen = q => {
          if (!q) return false;
          const dx = q.x - cp.x, dy = q.y + 1.2 - cp.y, dz = q.z - cp.z, d = Math.hypot(dx, dy, dz) || 1;
          const inFrame = (dx * cf.x + dy * cf.y + dz * cf.z) / (d * cfl) > Math.cos((this.cam.fov * Math.PI) / 180 * 0.8);
          return inFrame && d < 32 && w.visible(cp.x, cp.y, cp.z, q.x, q.y + 1.2, q.z);
        };
        sh.blind = (sh.kind === 'pov' ? !seen(pb) : !(seen(pa) || seen(pb))) ? (sh.blind || 0) + dt : 0;
        if (sh.blind > 0.25 && this.vt + 0.05 < this.nextCut) this.nextCut = this.vt;
      }
      const A = this.pose(sh.a), B = this.pose(sh.b);
      let p = this.cam.p, l = this.cam.l, fov = 50;
      const head = q => V(q.x, q.y + (q.crouching || q.sliding ? 1.25 : 1.75), q.z);
      const chest = q => V(q.x, q.y + (q.crouching || q.sliding ? 0.75 : 1.2), q.z);
      let want = null, look = null;
      if (sh.kind === 'nade') {
        const n = s.nades.get(sh.id);
        const g = n ? n.g : null;
        const c0 = g ? V(g.x, g.y, g.z) : sh.boomAt ? V(sh.boomAt[0], sh.boomAt[1], sh.boomAt[2]) : this.cam.l;
        sh.last = c0;
        want = V(c0.x + 5.5 * sh.side, c0.y + 3.2, c0.z + 4.5); look = V(c0.x, c0.y + 0.4, c0.z); fov = 50;
        want = this.clear(want, look);
      } else if (sh.killAt && !B) {
        // Linger on the breakup after a kill.
        // Follow the centre of the flying blocks (newest corpse).
        let k = sh.killAt;
        const cp = s.corpses[s.corpses.length - 1];
        if (cp && cp.pieces.length) {
          let x = 0, y = 0, z = 0;
          for (const pc of cp.pieces) { x += pc.m.position.x; y += pc.m.position.y; z += pc.m.position.z; }
          const n = cp.pieces.length; k = [x / n, Math.max(k[1], y / n - 0.5), z / n];
        }
        const a = sh.t * 0.4;
        want = V(k[0] + Math.cos(a) * 3.4, k[1] + 1.8, k[2] + Math.sin(a) * 3.4);
        look = V(k[0], k[1] + 0.5, k[2]);
        want = this.clear(want, look);
        fov = 42;
      } else if (sh.kind === 'aerial' || !A || !B) {
        const a = this.vt * 0.12;
        want = V(Math.cos(a) * 44, 22, Math.sin(a) * 44); look = V(0, 0, 0); fov = 50;
        if (this.titleUntil < this.vt && sh.t > 1.2) this.nextCut = Math.min(this.nextCut, this.vt);
      } else {
        const dx = B.x - A.x, dz = B.z - A.z, dl = Math.hypot(dx, dz) || 1;
        const fx = dx / dl, fz = dz / dl, rx = -fz, rz = fx;
        const sd = sh.side;
        if (sh.kind === 'ots' && dl > 18) sh.kind = 'hero';
        if (sh.kind === 'ots') {
          const h = head(A);
          want = V(h.x - fx * 3.2 + rx * 1.05 * sd, h.y + 0.6, h.z - fz * 3.2 + rz * 1.05 * sd);
          look = chest(B); fov = 48;
          want = this.clear(want, h);
        } else if (sh.kind === 'side') {
          const m = V((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
          const off = Math.min(14, dl * 0.55 + 3.5);
          want = V(m.x + rx * off * sd, m.y + 2.4, m.z + rz * off * sd);
          look = V(m.x, m.y + 1.1, m.z); fov = 46;
          want = this.clear(want, chest(A));
        } else if (sh.kind === 'hero') {
          const a = sh.t * 0.25 * sd;
          const ox = fx * Math.cos(a) - rx * Math.sin(a), oz = fz * Math.cos(a) - rz * Math.sin(a);
          want = V(A.x + ox * 2.9, A.y + (sh.low ? 0.7 : 2.15), A.z + oz * 2.9);
          look = chest(A); fov = 52;
          want = this.clear(want, chest(A));
        } else if (sh.kind === 'chase') {
          // Side-front tracking: see the face and the gun, not the back.
          const yaw = A.yaw, ffx = -Math.sin(yaw), ffz = -Math.cos(yaw), rrx = Math.cos(yaw), rrz = -Math.sin(yaw);
          want = V(A.x + rrx * 3.0 * sd + ffx * 1.6, A.y + 2.1, A.z + rrz * 3.0 * sd + ffz * 1.6);
          look = V(A.x + ffx * 2, A.y + 1.2, A.z + ffz * 2); fov = 55;
          want = this.clear(want, head(A));
        } else if (sh.kind === 'pov') {
          // Through the bot's eyes, with its weapon in hand.
          const r = s.remotes.get(sh.a);
          r.char.root.visible = false;
          const eyeY = A.y + (A.crouching || A.sliding ? 1.0 : 1.62);
          c.position.set(A.x, eyeY, A.z);
          c.rotation.set(A.pitch, A.yaw, 0, 'YXZ');
          c.fov = 68; c.updateProjectionMatrix();
          this.cam.p = V(A.x, eyeY, A.z);
          this.snap = true;
          return;
        }
      }
      for (const r of s.remotes.values()) r.char.muzzleFlash.scale.setScalar(1.1);
      // Never film from below the fighters' heads.
      if (A && !sh.killAt && sh.kind !== 'aerial') want = V(want.x, sh.low ? Math.max(A.y + 0.6, want.y - 1.4) : Math.max(want.y, A.y + 2.0), want.z);
      // Never park the lens inside a character.
      for (const r of s.remotes.values()) {
        if (!r.alive || !r.pose) continue;
        const q = r.pose, dx = want.x - q.x, dz = want.z - q.z, d = Math.hypot(dx, dz);
        if (d < 1.4 && want.y > q.y - 0.2 && want.y < q.y + 2.6) { const k2 = (1.4 - d) / Math.max(d, 1e-3); want = V(want.x + dx * k2, want.y, want.z + dz * k2); }
      }
      const k = this.snap ? 1 : damp(sh.kind === 'side' ? 5 : 9, dt);
      this.snap = false;
      this.cam.p = V(lerp(p.x, want.x, k), lerp(p.y, want.y, k), lerp(p.z, want.z, k));
      this.cam.l = V(lerp(l.x, look.x, k * 1.2 > 1 ? 1 : k * 1.2), lerp(l.y, look.y, Math.min(1, k * 1.2)), lerp(l.z, look.z, Math.min(1, k * 1.2)));
      this.cam.fov = lerp(this.cam.fov, fov, k);
      // Subtle handheld drift.
      const sway = 0.03;
      c.position.set(this.cam.p.x + Math.sin(this.vt * 1.7) * sway, this.cam.p.y + Math.sin(this.vt * 2.3) * sway, this.cam.p.z + Math.cos(this.vt * 1.3) * sway);
      c.lookAt(this.cam.l.x, this.cam.l.y, this.cam.l.z);
      c.fov = this.cam.fov; c.updateProjectionMatrix();
    },

    viewmodel(dt) {
      const s = this.s, vm = s.viewmodel;
      const sh = this.shot;
      if (sh?.kind !== 'pov') { vm.root.visible = false; return; }
      const r = s.remotes.get(sh.a);
      if (!r?.pose) { vm.root.visible = false; return; }
      vm.setWeapon(r.char.weaponId);
      vm.update(dt, { adsT: r.pose.ads ? 1 : 0, reloadT: 0, drawT: 0, sprintT: r.pose.sprinting ? 1 : 0, speed: Math.hypot(r.pose.vx, r.pose.vz), onGround: r.pose.onGround, sliding: r.pose.sliding, crouching: r.pose.crouching, lookDX: 0, lookDY: 0, alive: true });
      vm.root.visible = true;
    },

    // One output frame: advance video time and the game (slow-mo aware).
    // Per-frame quality metrics (also drive emergency cuts).
    // empty: no fighter / kill / grenade on screen; block: a character fills the lens.
    q: { frames: 0, empty: 0, block: 0, gp: 0, titles: 0, emptyRun: 0 },
    project(c, x, y, z) {
      const m = c.matrixWorldInverse.elements, p = c.projectionMatrix.elements;
      const vx = m[0] * x + m[4] * y + m[8] * z + m[12], vy = m[1] * x + m[5] * y + m[9] * z + m[13], vz = m[2] * x + m[6] * y + m[10] * z + m[14];
      if (vz > -0.05) return null;
      const cx = p[0] * vx + p[4] * vy + p[8] * vz + p[12], cy = p[1] * vx + p[5] * vy + p[9] * vz + p[13], cw = p[3] * vx + p[7] * vy + p[11] * vz + p[15];
      return { x: cx / cw, y: cy / cw, d: -vz };
    },
    // Is any fighter / kill / grenade actually on screen right now?
    seenNow() {
      const s = this.s, c = s.rc.camera, w = s.world;
      c.updateMatrixWorld(true);
      const P = c.position;
      let seen = false, block = false, size = 0;
      const look = (x, y, z, maxD = 34) => {
        const pr = this.project(c, x, y, z);
        return pr && Math.abs(pr.x) < 0.92 && Math.abs(pr.y) < 0.8 && pr.d < maxD && w.visible(P.x, P.y, P.z, x, y, z);
      };
      for (const r of s.remotes.values()) {
        if (!r.alive || !r.pose || !r.char.root.visible) continue;
        const q2 = r.pose;
        // Lens block: camera close to any part of the body (legs, chest, head).
        for (const hy of [0.5, 1.2, 1.8]) if (Math.hypot(q2.x - P.x, q2.y + hy - P.y, q2.z - P.z) < 1.3) block = true;
        const md = this.gp ? 55 : 34;
        const vis = look(q2.x, q2.y + 1.2, q2.z, md) || (this.gp && look(q2.x, q2.y + 1.75, q2.z, md));
        if (vis) {
          seen = true;
          const a = this.project(c, q2.x, q2.y + 2.0, q2.z), b = this.project(c, q2.x, q2.y, q2.z);
          if (a && b) size = Math.max(size, Math.abs(a.y - b.y) / 2);
        }
      }
      const sh = this.shot;
      if (!seen && sh?.killAt) seen = look(sh.killAt[0], sh.killAt[1] + 0.5, sh.killAt[2], 12);
      if (!seen && sh?.kind === 'nade' && sh.last) seen = look(sh.last.x, sh.last.y + 0.3, sh.last.z, 25);
      if (!seen && s.corpses?.length) for (const cp of s.corpses) { const o = cp.obj.children[0]; if (o && look(o.position.x, o.position.y, o.position.z, 14)) { seen = true; break; } }
      if (!seen && sh?.kind === 'aerial') seen = true;
      return { seen, block, size };
    },
    measure() {
      const s = this.s, c = s.rc.camera, q = this.q;
      q.frames++;
      if (this.titleUntil > this.vt) { q.titles++; q.emptyRun = 0; return; }
      if (this.gp) q.gp++;
      const sh = this.shot;
      const { seen, block, size } = this.seenNow();
      // Perceptible dead air: only runs of >= 6 frames (0.1 s) count.
      if (!seen) { q.deadRun = (q.deadRun || 0) + 1; if (q.deadRun === 6) q.dead = (q.dead || 0) + 6; else if (q.deadRun > 6) q.dead++; } else q.deadRun = 0;
      if (!seen) { q.empty++; q.emptyRun++; const k = this.gp ? 'gameplay' : (sh?.killAt ? 'kill' : sh?.kind || 'none'); (q.by ??= {})[k] = (q.by[k] || 0) + 1; } else q.emptyRun = 0;
      { const k = this.gp ? 'gameplay' : (sh?.killAt ? 'kill' : sh?.kind || 'none'); (q.all ??= {})[k] = (q.all[k] || 0) + 1; }
      if (block) q.block++;
      // Tiny subject: a fight shot where nobody is >= 8% of screen height.
      const fightShot = !this.gp && sh && sh.kind !== 'aerial' && sh.kind !== 'nade' && !sh.killAt;
      // Gameplay: a far, tiny enemy is not a fight worth showing.
      if (this.gp && seen && size < 0.07) { q.gpTiny = (q.gpTiny || 0) + 1; if (q.gpTiny > 18 && this.vt - this.gpSwitchT > 0.3) { this.exitGp(); q.gpTiny = 0; this.safeNext = true; } } else q.gpTiny = 0;
      if (fightShot && seen && size < 0.08) { q.tiny = (q.tiny || 0) + 1; q.tinyRun = (q.tinyRun || 0) + 1; } else q.tinyRun = 0;
      if (q.tinyRun >= 18 && this.vt + 0.02 < this.nextCut) { this.nextCut = this.vt; q.tinyRun = 0; }
      // Emergency cut: 3 empty frames or a lens-blocking character.
      if (!this.gp && (q.emptyRun >= 2 || block) && this.vt + 0.02 < this.nextCut) { this.nextCut = this.vt; q.emptyRun = 0; this.safeNext = true; }
      if (this.gp && q.emptyRun >= 6 && this.vt - this.gpSwitchT > 0.3) { this.exitGp(); q.emptyRun = 0; this.safeNext = true; }
    },

    tick() {
      if (this.gpScene && !this.locked) {
        const me = this.room.players.get(this.s.myId);
        // Trailer hero: takes hits but never drops below 60 hp (no death, no red vignette).
        const room = this.room;
        if (!room._heroWrapped) {
          room._heroWrapped = true;
          const orig = room._damage.bind(room);
          room._damage = (v, a, dmg, ...rest) => orig(v, a, v.id === this.s.myId && this.gpScene ? Math.min(dmg, Math.max(0, v.hp - 60)) : dmg, ...rest);
        }
        let engaged = me?.alive && this.gpReady();
        if (engaged) {
          // Only cut to first person when the target is already on screen.
          const t = this.room.players.get(this.apBrain.targetId);
          const ya = Math.atan2(-(t.move.x - me.move.x), -(t.move.z - me.move.z));
          const dy = Math.abs(Math.atan2(Math.sin(ya - this.s.yaw), Math.cos(ya - this.s.yaw)));
          engaged = dy < 0.9 && Math.hypot(t.move.x - me.move.x, t.move.z - me.move.z) < 40;
        }
        this.gpIdle = engaged ? 0 : (this.gpIdle || 0) + 1 / FPS;
        if (!this.gp && engaged && this.vt - this.gpSwitchT > 1.6 && (!this.shot || this.shot.t > 1.2)) this.enterGp();
        else if (this.gp && (this.gpIdle > 0.5 || !me?.alive) && this.vt - this.gpSwitchT > 1.6) this.exitGp();
      }
      const dtv = 1 / FPS;
      if (this.vt >= this.slowUntil) this.slow = Math.min(1, this.slow + dtv * 3);
      R.step(dtv * this.slow);
      this.measure();
      this.vt += dtv;
      if (this.flash > 0) { this.flash -= dtv; $f.style.opacity = String(Math.max(0, this.flash) * 0.6); }
      if (this.titleUntil && this.vt > this.titleUntil) { $t.innerHTML = ''; this.titleUntil = 0; this.locked = false; }
      if (this.capUntil && this.vt > this.capUntil) { $c.innerHTML = ''; this.capUntil = 0; }
    },
  };
}, { FPS });

let frameNo = 0;
async function capture(seconds) {
  const n = Math.round(seconds * FPS);
  for (let i = 0; i < n; i++) {
    await page.evaluate(() => window.__cine.tick());
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 90, fromSurface: true });
    fs.writeFileSync(`${OUT}/frames/f${String(frameNo++).padStart(6, '0')}.jpg`, Buffer.from(data, 'base64'));
  }
}
// Advance the game without recording (lets bots find each other).
const preroll = sec => page.evaluate(sec => { for (let i = 0; i < sec * 60; i++) window.__rift.step(1 / 60); }, sec);

async function scene({ mode, map, bots, skill }) {
  await page.evaluate(async o => {
    const r = window.__rift;
    r.input.lock = async () => { r.input.locked = true; return true; };
    r.input.onLockChange = null;
    if (r.session) r.endSession();
    Object.assign(r.settings, { botCount: o.bots, botSkill: o.skill, map: o.map, mode: o.mode, aimAssist: false, showFps: false, primary: 'smg', fov: 85 });
    await r.startSession('local');
    document.getElementById('pause').classList.add('hidden');
    r.session.setPaused(false);
    r.setManual(true);
  }, { mode, map, bots, skill });
  await page.evaluate(() => { for (let i = 0; i < 30; i++) window.__rift.step(1 / 60); });
  await page.evaluate(m => window.__cine.install(m), mode);
  await preroll(5);
}

const t0 = Date.now();
const cap = (b, i, d = 2.6) => page.evaluate(([b, i, d]) => window.__cine.cap(b, i, d), [b, i, d]);
const gameplay = async on => {
  await page.evaluate(on => window.__cine.gameplay(on), on);
  // Pre-roll (unrecorded) until the player is actually in a fight.
  if (on) await page.evaluate(() => { for (let i = 0; i < 360 && !window.__cine.gpReady(); i++) window.__rift.step(1 / 60); });
};
// 1. Title over FOUNDRY, then first-person gameplay, then cinematic.
await scene({ mode: 'ffa', map: 'foundry', bots: 9, skill: 'hard' });
await page.evaluate(() => { const c = window.__cine; c.shot = { kind: 'aerial', t: 0 }; c.nextCut = c.vt + 8 * 60 / 128; c.title('RIFT<span>/</span>', 'Hızlı · Bloklu · Acımasız', 3.6); });
await capture(3.75);
await gameplay(true);
await cap('Herkes tek', 'FOUNDRY');
await capture(16.5);
await gameplay(false);
// 2. DOCKS team deathmatch, director only.
await scene({ mode: 'tdm', map: 'docks', bots: 9, skill: 'hard' });
await cap('Takım savaşı', 'DOCKS · kırmızı vs mavi');
await capture(15);
// 3. Gun Game with gameplay.
await scene({ mode: 'gungame', map: 'foundry', bots: 9, skill: 'normal' });
await gameplay(true);
await cap('Gun Game', 'her kill · yeni silah');
await capture(13);
await gameplay(false);
// 4. Outro.
await page.evaluate(() => { const c = window.__cine; c.shot = { kind: 'aerial', t: 0 }; c.nextCut = c.vt + 16; c.cap('', '', 0); c.title('RIFT<span>/</span>', '3 mod · 2 harita · botlar · online', 4.5); });
await capture(4.7);

const meta = await page.evaluate(() => ({ cuts: window.__cine.cuts, kills: window.__cine.kills, quality: window.__cine.q }));
fs.writeFileSync(`${OUT}/cuts.json`, JSON.stringify({ fps: FPS, frames: frameNo, ...meta }));
console.log(JSON.stringify({ frames: frameNo, seconds: frameNo / FPS, cuts: meta.cuts.length, kills: meta.kills.length, minutes: ((Date.now() - t0) / 60000).toFixed(1) }));
await browser.close();
