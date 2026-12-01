// First-person arms + weapon. Lives in its own scene/camera (no wall clipping).
// All motion is spring/exponential based and frame-rate independent.
import * as THREE from 'three';
import { buildWeaponModel, AKIMBO_DX } from './weapon-models.js';
import { WEAPONS } from '../../shared/weapons.js';
import { damp, clamp } from '../../shared/math.js';
import { span, solveElbow } from './character.js';

const POSE = {
  //        hip position            left hand (weapon space)     adsZ   kickZ  kickRot
  rifle:   { hip: [0.17, -0.19, -0.42], left: [0.0, 0.0, -0.44], adsZ: -0.4, kick: 0.045, rot: 0.06 },
  smg:     { hip: [0.16, -0.18, -0.38], left: [0.0, -0.03, -0.26], adsZ: -0.38, kick: 0.03, rot: 0.04 },
  shotgun: { hip: [0.17, -0.19, -0.44], left: [0.0, 0.02, -0.48], adsZ: -0.42, kick: 0.11, rot: 0.2 },
  sniper:  { hip: [0.18, -0.2, -0.46], left: [0.0, 0.0, -0.46], adsZ: -0.24, kick: 0.1, rot: 0.16 },
  pistol:  { hip: [0.115, -0.105, -0.31], left: [-0.035, -0.035, 0.02], adsZ: -0.4, kick: 0.04, rot: 0.14 },
  knife:   { hip: [0.17, -0.15, -0.34], left: null, adsZ: -0.3, kick: 0, rot: 0 },
  burst:   { hip: [0.17, -0.19, -0.42], left: [0.0, 0.0, -0.38], adsZ: -0.4, kick: 0.04, rot: 0.05 },
  rocket:  { hip: [0.2, -0.25, -0.34], left: [0.0, 0.0, -0.36], adsZ: -0.3, kick: 0.16, rot: 0.14 },
  akimbo:  { hip: [0.15, -0.14, -0.33], left: [AKIMBO_DX, -0.02, 0.03], adsZ: -0.33, kick: 0.035, rot: 0.12 },
  katana:  { hip: [0.22, -0.27, -0.42], left: [0.0, 0.0, 0.1], adsZ: -0.38, kick: 0, rot: 0 },
};

const SKIN = 0xf0c39c;
const VM_SCALE = 0.68; // weapon/arms size relative to real metres

function spring() { return { x: 0, v: 0 }; }
function stepSpring(s, target, k, c, dt) {
  // Semi-implicit Euler with sub-steps for stability at low fps.
  const n = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    const a = (target - s.x) * k - s.v * c;
    s.v += a * h;
    s.x += s.v * h;
  }
}

// IK arm: upper arm + forearm + hand, solved each frame from an off-screen
// shoulder to a point on the weapon, so hands never float off the gun.
function makeArm(sleeveColor) {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const skin = new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.8, flatShading: true });
  const sleeve = new THREE.MeshStandardMaterial({ color: sleeveColor, roughness: 0.75, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(sleeveColor).multiplyScalar(0.62), roughness: 0.8, flatShading: true });
  const glove = new THREE.MeshStandardMaterial({ color: 0x24282d, roughness: 0.8, flatShading: true });
  const upper = new THREE.Mesh(box, sleeve), fore = new THREE.Mesh(box, dark);
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(box, skin); palm.scale.set(0.055, 0.06, 0.075); hand.add(palm);
  const cuff = new THREE.Mesh(box, glove); cuff.scale.set(0.062, 0.066, 0.03); cuff.position.z = 0.045; hand.add(cuff);
  return { upper, fore, hand, sleeve, dark, all: [upper, fore, hand] };
}

export class ViewModel {
  constructor(scene, camera, color = 0x3a7bd5) {
    this.camera = camera;
    this.root = new THREE.Group();
    camera.add(this.root);
    this.sway = new THREE.Group();
    this.root.add(this.sway);
    this.holder = new THREE.Group();
    this.sway.add(this.holder);
    this.models = {};
    for (const id of Object.keys(POSE)) {
      const m = buildWeaponModel(id);
      m.visible = false;
      this.holder.add(m);
      this.models[id] = m;
    }
    this.rightArm = makeArm(color);
    this.leftArm = makeArm(color);
    for (const a of [this.rightArm, this.leftArm]) for (const m of a.all) this.sway.add(m);
    this.holder.scale.setScalar(VM_SCALE);
    this.shoulderR = new THREE.Vector3(0.27, -0.46, 0.14);
    this.shoulderL = new THREE.Vector3(-0.22, -0.5, 0.06);
    this.poleR = new THREE.Vector3(0.7, -1, 0.15);
    this.poleL = new THREE.Vector3(-0.8, -1, 0.0);
    this._el = new THREE.Vector3(); this._tr = new THREE.Vector3(); this._tl = new THREE.Vector3();

    // Muzzle flash: two crossed additive quads + core sprite.
    const flashTex = makeFlashTexture();
    const fm = new THREE.MeshBasicMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xffd28a });
    this.flash = new THREE.Group();
    for (let i = 0; i < 2; i++) {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), fm);
      q.rotation.y = Math.PI / 2;
      q.rotation.x = i * Math.PI / 2;
      q.position.z = -0.08;
      this.flash.add(q);
    }
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), fm);
    this.flash.add(front);
    this.flash.visible = false;
    this.flashT = 0;

    this.weaponId = null;
    this.kickZ = spring(); this.kickRot = spring(); this.kickRoll = spring();
    this.swayX = spring(); this.swayY = spring();
    this.dip = spring();
    this.bobPhase = 0;
    this.bobAmt = 0;
    this.knifeT = 1;
    this.throwT = 1;
    this.lastShot = 9;
    this.slideTilt = 0;
    this.visible = true;
    this.tmp = new THREE.Vector3();
  }

  setColor(color) {
    for (const a of [this.rightArm, this.leftArm]) { a.sleeve.color.set(color); a.dark.color.set(color).multiplyScalar(0.62); }
  }

  setCamo(accent) {
    if (accent === this.camo) return;
    this.camo = accent;
    for (const [id, old] of Object.entries(this.models)) {
      const m = buildWeaponModel(id, accent);
      m.visible = id === this.weaponId;
      old.removeFromParent();
      this.holder.add(m);
      this.models[id] = m;
      if (id === this.weaponId) m.userData.muzzle.add(this.flash);
    }
  }

  // Weapon switch: the current gun drops out of view first (visual only, the
  // simulation's draw time already runs), then the new one is raised.
  setWeapon(id, instant = false) {
    if (id === this.weaponId) { this.pendingId = null; return; }
    if (this.weaponId && this.visible && !instant) {
      if (this.pendingId !== id) { this.pendingId = id; this.holsterT = 0; }
      return;
    }
    this._swapTo(id);
  }

  _swapTo(id) {
    this.pendingId = null;
    if (this.weaponId) this.models[this.weaponId].visible = false;
    this.weaponId = id;
    this.drawSettle = 1;
    this.knifeT = 1;
    const m = this.models[id];
    m.visible = true;
    m.userData.muzzle.add(this.flash);
    this.flash.visible = false;
    for (const m of this.leftArm.all) m.visible = !!POSE[id].left;
  }

  onFire() {
    const p = POSE[this.weaponId];
    this.kickZ.v += p.kick * 28;
    this.kickRot.v += p.rot * 26;
    this.kickRoll.v += (Math.random() - 0.5) * p.rot * 14;
    this.lastShot = 0;
    if (this.weaponId === 'knife' || this.weaponId === 'katana') { this.knifeT = 0; this.swingSide = -(this.swingSide || 1); return; }
    const m = this.models[this.weaponId];
    if (this.weaponId === 'akimbo') {
      // Alternate hands; the flash jumps to the gun that fired.
      this.akimboLeft = !this.akimboLeft;
      (this.akimboLeft ? m.userData.muzzle2 : m.userData.muzzle).add(this.flash);
      if (this.akimboLeft) this.lastShotL = 0; else this.lastShotR = 0;
    }
    if (this.weaponId === 'rocket') this.rocketT = 0;
    this.flash.visible = true;
    this.flashT = 0.045;
    this.flash.rotation.z = Math.random() * Math.PI;
    const s = this.weaponId === 'shotgun' || this.weaponId === 'sniper' ? 1.6 : this.weaponId === 'rocket' ? 1.3 : this.weaponId === 'pistol' || this.weaponId === 'akimbo' ? 0.8 : 1;
    this.flash.scale.setScalar(s * (0.85 + Math.random() * 0.3));
  }

  onThrow() { this.throwT = 0; }

  onLand(impact) {
    this.dip.v -= clamp(impact, 0, 14) * 0.035;
  }

  /**
   * st: { adsT, reloadT, drawT, speed, onGround, sliding, crouching, lookDX, lookDY, alive }
   */
  update(dt, st) {
    const id = this.weaponId;
    if (!id) return;
    const w = WEAPONS[id];
    const pose = POSE[id];
    const model = this.models[id];
    this.lastShot += dt;

    // Springs.
    stepSpring(this.kickZ, 0, 220, 22, dt);
    stepSpring(this.kickRot, 0, 200, 20, dt);
    stepSpring(this.kickRoll, 0, 180, 18, dt);
    stepSpring(this.dip, 0, 120, 14, dt);
    const ads = st.adsT;
    const swayScale = 1 - ads * 0.85;
    stepSpring(this.swayX, clamp(-st.lookDX * 0.0009, -0.06, 0.06) * swayScale, 90, 13, dt);
    stepSpring(this.swayY, clamp(st.lookDY * 0.0009, -0.05, 0.05) * swayScale, 90, 13, dt);

    // Bob.
    const moving = st.onGround && !st.sliding ? clamp(st.speed / 7, 0, 1.3) : 0;
    this.bobAmt += (moving - this.bobAmt) * damp(10, dt);
    this.bobPhase += dt * (5 + st.speed * 0.95) * (st.onGround ? 1 : 0.3);
    const bob = this.bobAmt * (1 - ads * 0.9);
    const bx = Math.sin(this.bobPhase) * 0.011 * bob;
    const by = -Math.abs(Math.cos(this.bobPhase)) * 0.012 * bob;
    const idle = Math.sin(performance.now() / 900) * 0.0025 * (1 - ads);

    // Slide / crouch tilt.
    const tiltTarget = st.sliding ? 0.32 : 0;
    this.slideTilt += (tiltTarget - this.slideTilt) * damp(10, dt);

    // Base: hip -> ADS.
    const hip = pose.hip;
    const sightY = model.userData.sightY * VM_SCALE;
    const ax = -(model.userData.sightX || 0) * VM_SCALE, ay = -sightY, az = pose.adsZ;
    let px = hip[0] + (ax - hip[0]) * ads;
    let py = hip[1] + (ay - hip[1]) * ads;
    let pz = hip[2] + (az - hip[2]) * ads;
    let rx = 0, ry = 0, rz = 0;

    // Sprint: gun swings down and across, bob gets bigger.
    const sk = st.sprintT || 0;
    if (sk > 0) {
      const sb = Math.sin(this.bobPhase) * 0.02 * sk;
      px += -0.03 * sk + sb; py += -0.06 * sk - Math.abs(sb) * 0.6; pz += 0.03 * sk;
      rx += -0.32 * sk; ry += 0.62 * sk; rz += 0.28 * sk;
    }

    // Draw animation.
    // Holster the old gun, then the draw: swing up from low-right with a
    // small overshoot once it arrives.
    if (this.pendingId) {
      this.holsterT += dt;
      const h = clamp(this.holsterT / 0.11, 0, 1);
      const he = h * h;
      py -= he * 0.32; rx -= he * 0.7; rz -= he * 0.35; px += he * 0.06;
      if (h >= 1) { this._swapTo(this.pendingId); return; }
    }
    const drawK = w.drawTime > 0 ? clamp(st.drawT / w.drawTime, 0, 1) : 0;
    const de = drawK * drawK * (3 - 2 * drawK);
    py -= de * 0.3; rx -= de * 0.85; rz += de * 0.45; px += de * 0.05; ry += de * 0.25;
    if (this.drawSettle > 0 && drawK < 0.05) {
      // Arrival: a little upward kick that springs back (feels "racked").
      this.kickRot.v += 1.6; this.dip.v += 0.25; this.drawSettle = 0;
    }

    // Reload animation: tilt, mag out/in.
    let reloadK = 0;
    if (st.reloadT > 0 && w.reloadTime > 0) {
      const p = 1 - st.reloadT / w.reloadTime;
      reloadK = Math.sin(clamp(p, 0, 1) * Math.PI);
      rz += reloadK * 0.55; rx += reloadK * 0.32; py -= reloadK * 0.05; px -= reloadK * 0.03;
      if (model.userData.mag) {
        const magDrop = p < 0.5 ? clamp((p - 0.15) / 0.2, 0, 1) : 1 - clamp((p - 0.55) / 0.2, 0, 1);
        model.userData.mag.position.y = (model.userData.magY ??= model.userData.mag.position.y) - magDrop * 0.25;
        model.userData.mag.visible = magDrop < 0.95;
      }
      if (model.userData.pump) model.userData.pump.position.z = -0.48 + Math.sin(p * Math.PI * 6) * 0.04 * reloadK;
    } else if (model.userData.mag && model.userData.magY !== undefined) {
      model.userData.mag.position.y = model.userData.magY;
      model.userData.mag.visible = true;
    }

    // Weapon-specific actions after a shot.
    if (model.userData.slide2) {
      this.lastShotL = (this.lastShotL ?? 9) + dt; this.lastShotR = (this.lastShotR ?? 9) + dt;
      model.userData.slide.position.z = -0.06 + clamp(1 - this.lastShotR / 0.08, 0, 1) * 0.05;
      model.userData.slide2.position.z = -0.06 + clamp(1 - this.lastShotL / 0.08, 0, 1) * 0.05;
    } else if (model.userData.slide) {
      const k = clamp(1 - this.lastShot / 0.08, 0, 1);
      model.userData.slide.position.z = -0.07 + k * 0.05;
    }
    // Rocket: warhead gone after firing, back in once reloaded.
    if (model.userData.warhead) model.userData.warhead.visible = (st.ammo ?? 1) > 0 && !(st.reloadT > 0 && st.reloadT > (w.reloadTime * 0.4));
    if (model.userData.pump && !(st.reloadT > 0)) {
      const t = this.lastShot;
      const k = t > 0.18 && t < 0.55 ? Math.sin(((t - 0.18) / 0.37) * Math.PI) : 0;
      model.userData.pump.position.z = -0.48 + k * 0.1;
    }
    if (model.userData.bolt) {
      const t = this.lastShot;
      const k = t > 0.25 && t < 0.85 ? Math.sin(((t - 0.25) / 0.6) * Math.PI) : 0;
      model.userData.bolt.position.z = 0.05 + k * 0.08;
      model.userData.bolt.rotation.z = k * 1.2;
      rz += k * 0.12 * (1 - ads);
    }

    // Grenade throw: drop the weapon briefly while the off hand throws.
    if (this.throwT < 1) {
      this.throwT = Math.min(1, this.throwT + dt / 0.45);
      const k = Math.sin(this.throwT * Math.PI);
      py -= k * 0.22; rx -= k * 0.6; rz -= k * 0.25;
    }

    // Katana: two-handed diagonal slashes, alternating sides.
    if (id === 'katana') {
      // Rest: blade up and leaning in. Swing: the blade drops forward and
      // sweeps across the screen (alternating direction each swing).
      this.knifeT = Math.min(1, this.knifeT + dt / 0.38);
      const t = this.knifeT;
      const side = this.swingSide || 1;
      // Blend in fast, hold through the cut, ease back to rest.
      const a = t >= 1 ? 0 : Math.min(1, t / 0.1) * (t > 0.7 ? (1 - t) / 0.3 : 1);
      const u = 1 - (1 - Math.min(1, t / 0.7)) ** 2;      // eased cut progress
      // Diagonal cut: the hand travels from high on one side to low on the
      // other while the blade rotates through the screen plane.
      const sx = side * (0.3 - 0.6 * u), sy = 0.04 - 0.3 * u;
      const srz = side * (-0.8 + 2.5 * u);
      rx += 0.95 + (1.25 - 0.95) * a;
      ry += -0.1 * (1 - a);
      rz += 0.35 + (srz - 0.35) * a;
      px += (sx - px) * a; py += (sy - py) * a; pz -= 0.06 * a;
    }
    // Knife swing.
    if (id === 'knife') {
      this.knifeT = Math.min(1, this.knifeT + dt / 0.32);
      const k = Math.sin(this.knifeT * Math.PI);
      px -= k * 0.16; py += k * 0.04; pz -= k * 0.12;
      ry += k * 1.2; rz += k * 0.6; rx -= k * 0.4;
      rx += -0.25; ry += 0.55; rz += -0.35;
    }

    this.holder.position.set(px + bx + this.swayX.x * 0.6, py + by + idle + this.dip.x - this.swayY.x * 0.4, pz + this.kickZ.x);
    this.holder.rotation.order = id === 'katana' ? 'ZXY' : 'XYZ'; // katana rolls in the screen plane
    this.holder.rotation.set(rx + this.kickRot.x + this.swayY.x * 2, ry + this.swayX.x * 2.5, rz + this.kickRoll.x + this.slideTilt * (1 - ads));
    this.sway.rotation.z = bx * 2;

    // IK: right hand on the grip, left hand on the support point (to the
    // magazine during reload). Targets are taken from the weapon itself.
    this.sway.updateMatrixWorld(true);
    const toSway = v => this.sway.worldToLocal(model.localToWorld(v));
    const RT = toSway(this._tr.set(0, -0.02, 0.03));
    this._solveArm(this.rightArm, this.shoulderR, RT, this.poleR);
    if (pose.left) {
      const L = this._tl.set(pose.left[0], pose.left[1], pose.left[2]);
      if (model.userData.pump && id === 'shotgun') L.z = model.userData.pump.position.z;
      const mag = model.userData.mag;
      if (reloadK > 0 && mag) L.lerp(this.tmp.copy(mag.position).add(new THREE.Vector3(0, -0.05, 0)), reloadK);
      const LT = toSway(L);
      // While aiming, drop the shoulder so the forearm stays under the sights.
      const sL = this.tmp.copy(this.shoulderL); sL.y -= ads * 0.12; sL.x += ads * 0.06;
      this._solveArm(this.leftArm, sL, LT, this.poleL);
    }

    // Flash lifetime.
    if (this.flash.visible) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
    }
    // Scoped sniper: hide the gun when fully zoomed.
    this.root.visible = this.visible && st.alive && !(w.scope && ads > 0.92);
  }

  _solveArm(arm, S, T, pole) {
    const up = 0.3, fo = 0.3;
    const E = solveElbow(S, T, up, fo, pole, this._el);
    span(arm.upper, S, E, 0.085);
    span(arm.fore, E, T, 0.075);
    arm.hand.position.copy(T);
    arm.hand.quaternion.copy(arm.fore.quaternion);
  }

  // World-space point that appears where the muzzle is on screen.
  muzzleWorld(mainCamera, out = new THREE.Vector3()) {
    // The flash sits on whichever muzzle fired last (akimbo alternates).
    const m = this.flash.parent || this.models[this.weaponId]?.userData.muzzle;
    if (!m) return out.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
    m.getWorldPosition(out);              // in vmCamera space (vm camera sits at origin)
    out.project(this.camera);              // -> NDC
    out.z = 0.3;
    out.unproject(mainCamera);
    // Pull it to ~0.6m in front of the eye to avoid starting inside walls.
    const eye = mainCamera.position;
    const dir = out.sub(eye).normalize();
    return out.copy(eye).addScaledVector(dir, 0.6);
  }
}

function makeFlashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,240,1)');
  g.addColorStop(0.25, 'rgba(255,220,120,0.9)');
  g.addColorStop(0.6, 'rgba(255,140,40,0.35)');
  g.addColorStop(1, 'rgba(255,100,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = i % 2 ? 12 : 32;
    ctx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
