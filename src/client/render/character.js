// Blocky third-person character with two-bone IK arms locked to the weapon's
// grip and support points (no floating hands), procedural locomotion and a
// block ragdoll on death. Proportions mirror shared/hitboxes.js (CHAR).
import * as THREE from 'three';
import { buildWeaponModel, AKIMBO_DX } from './weapon-models.js';
import { faceTexture } from './textures.js';
import { damp, clamp } from '../../shared/math.js';
import { CHAR } from '../../shared/hitboxes.js';
import { vertexColorMaterial, mergeChildren, coloredBox, flattenWeapon } from './merge.js';
import { OUTFITS, HATS } from '../../shared/cosmetics.js';

const box = new THREE.BoxGeometry(1, 1, 1);
const SKINS = ['#f1c7a0', '#e0ac7e', '#c68c5a', '#8d5a3a', '#f5d3b5'];
const HAIR = [0x2a1d14, 0x4a2e1a, 0x111111, 0xc8a165, 0x7a3b1f];
const GUN_SCALE = 1.35;

// Where the gun sits in aim-space (origin between the shoulders) and where
// the support hand grabs it (weapon-local, before GUN_SCALE).
const HOLD = {
  rifle:   { grip: [0.16, -0.2, -0.26], support: [0, 0.0, -0.42] },
  smg:     { grip: [0.16, -0.2, -0.28], support: [0, -0.01, -0.22] },
  shotgun: { grip: [0.16, -0.2, -0.26], support: [0, 0.02, -0.48], pump: true },
  sniper:  { grip: [0.16, -0.19, -0.27], support: [0, 0.0, -0.44] },
  pistol:  { grip: [0.06, -0.14, -0.44], support: [-0.035, -0.035, 0.015] },
  knife:   { grip: [0.32, -0.5, -0.22], support: null },
  burst:   { grip: [0.16, -0.2, -0.26], support: [0, 0.0, -0.38] },
  rocket:  { grip: [0.13, -0.3, -0.2], support: [0, 0.0, -0.36] },
  akimbo:  { grip: [0.2, -0.16, -0.42], support: [AKIMBO_DX, -0.02, 0.03] },
  katana:  { grip: [0.18, -0.3, -0.3], support: [0, 0.0, 0.1] },
};

let flashMat = null;
function getFlashMat() {
  if (flashMat) return flashMat;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,250,220,1)'); g.addColorStop(0.4, 'rgba(255,190,80,0.8)'); g.addColorStop(1, 'rgba(255,120,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 32);
  flashMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  return flashMat;
}

function mesh(mat, w, h, d, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(box, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

const _z = new THREE.Vector3(0, 0, 1);
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _tmp = new THREE.Vector3();

// Orient a unit box so it spans a -> b (both in the parent's space).
export function span(m, a, b, thick) {
  _d.copy(b).sub(a);
  const len = Math.max(0.01, _d.length());
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.scale.set(thick, thick, len + thick * 0.35);
  m.quaternion.setFromUnitVectors(_z, _d.divideScalar(len));
}

// Two-bone IK: returns the elbow position for shoulder S, hand T.
export function solveElbow(S, T, a, b, pole, out) {
  _d.copy(T).sub(S);
  let d = _d.length();
  d = clamp(d, Math.abs(a - b) + 1e-3, a + b - 1e-3);
  _d.normalize();
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  // Pole direction made perpendicular to the bone axis.
  _pole.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  return out.copy(S).addScaledVector(_d, x).addScaledVector(_pole, h);
}

export class Character {
  // cos: [outfitIndex, hatIndex] (shared/cosmetics.js). teamSuit: team modes
  // keep the suit in the team colour so sides stay readable.
  constructor({ color = '#ff5a4e', seed = 0, weapon = 'rifle', cos = null, teamSuit = false } = {}) {
    const skin = SKINS[seed % SKINS.length];
    const fit = OUTFITS[cos?.[0]] || OUTFITS[0];
    this.fit = fit;
    this.hatId = HATS[cos?.[1]] ? cos[1] : 0;
    const suit = new THREE.Color(teamSuit || fit.suit === null ? color : fit.suit);
    const suitDark = suit.clone().multiplyScalar(0.6);
    const solid = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, flatShading: true });
    this.mats = {
      suit: solid(suit),
      suitDark: solid(suitDark),
      accent: solid(fit.accent ?? suitDark),
      vest: solid(fit.vest),
      pants: solid(fit.pants),
      boots: solid(fit.boots),
      skin: new THREE.MeshStandardMaterial({ color: skin, roughness: 0.8, flatShading: true }),
      face: new THREE.MeshStandardMaterial({ map: faceTexture(skin), roughness: 0.8 }),
      hair: new THREE.MeshStandardMaterial({ color: HAIR[(seed >>> 3) % HAIR.length], roughness: 0.9, flatShading: true }),
      glove: new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.8, flatShading: true }),
    };
    // Everything except the face is drawn with ONE vertex-coloured material;
    // the colour materials above only seed the per-vertex colours.
    this.bodyMat = vertexColorMaterial({ roughness: 0.78, metalness: 0 });
    // Self-lit parts: glowing outfits' accents, neon visor.
    const glow = new THREE.Color(fit.glow ? fit.accent : 0x2ef2ff);
    this.glowMat = vertexColorMaterial({ roughness: 0.4, emissive: glow, emissiveIntensity: 1.3 });
    this.gunMat = vertexColorMaterial({ roughness: 0.5, metalness: 0.3 });
    this.flashMats = [this.bodyMat, this.gunMat, this.mats.face];
    this.geos = [];
    const M = this.mats;

    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);

    // --- Legs (hip -> knee -> boot) ---
    const thighL = CHAR.hipY / 2, shinL = CHAR.hipY / 2;
    this.legs = [-1, 1].map(side => {
      const hip = new THREE.Group();
      hip.position.set(side * CHAR.legGap, CHAR.hipY, 0);
      hip.add(mesh(M.pants, CHAR.legW, thighL + 0.04, 0.3, 0, -thighL / 2, 0));
      const knee = new THREE.Group();
      knee.position.set(0, -thighL, 0);
      hip.add(knee);
      knee.add(mesh(M.pants, CHAR.legW - 0.01, shinL - 0.1, 0.28, 0, -(shinL - 0.1) / 2, 0));
      knee.add(mesh(M.accent, CHAR.legW + 0.02, 0.08, 0.3, 0, -0.02, -0.005)); // knee pad
      knee.add(mesh(M.boots, CHAR.legW + 0.03, 0.13, 0.38, 0, -shinL + 0.065, -0.04));
      this._merge(hip); this._merge(knee);
      this.body.add(hip);
      return { hip, knee };
    });

    // --- Torso ---
    this.torso = new THREE.Group();
    this.torso.position.set(0, CHAR.hipY, 0);
    this.body.add(this.torso);
    const tH = CHAR.neckY - CHAR.hipY;
    this.torso.add(mesh(M.suit, CHAR.torsoW, tH, CHAR.torsoD, 0, tH / 2, 0));
    this.torso.add(mesh(M.vest, CHAR.torsoW + 0.05, tH * 0.6, CHAR.torsoD + 0.06, 0, tH * 0.55, 0));
    this.torso.add(mesh(M.accent, 0.2, 0.12, 0.05, -0.15, tH * 0.5, -CHAR.torsoD / 2 - 0.04)); // pouches
    this.torso.add(mesh(M.accent, 0.2, 0.12, 0.05, 0.15, tH * 0.5, -CHAR.torsoD / 2 - 0.04));
    this.torso.add(mesh(M.boots, CHAR.torsoW + 0.04, 0.08, CHAR.torsoD + 0.04, 0, 0.04, 0));  // belt
    this.torso.add(mesh(M.vest, 0.42, 0.34, 0.14, 0, tH * 0.55, CHAR.torsoD / 2 + 0.06));      // pack
    for (const side of [-1, 1]) this.torso.add(mesh(M.suit, 0.2, 0.14, 0.34, side * 0.38, tH - 0.06, 0)); // shoulders
    this._merge(this.torso);

    // --- Head ---
    this.head = new THREE.Group();
    this.head.position.set(0, tH, 0);
    this.torso.add(this.head);
    const hs = CHAR.headSize;
    this.head.add(mesh(M.skin, hs, hs, hs, 0, hs / 2 + 0.02, 0));
    this.head.add(mesh(M.hair, hs + 0.004, 0.02, hs + 0.004, 0, hs + 0.012, 0));
    // Face: a textured plane on the -Z (forward) side of the head block.
    const face = new THREE.Mesh(new THREE.PlaneGeometry(hs, hs), M.face);
    face.rotation.y = Math.PI;
    face.position.set(0, hs / 2 + 0.02, -hs / 2 - 0.002);
    this.geos.push(face.geometry);
    this._headgear(seed, M, hs);
    this._merge(this.head);
    this.head.add(face);

    // --- Weapon (aim pivot between the shoulders) ---
    this.aim = new THREE.Group();
    this.aim.position.set(0, CHAR.shoulderY - CHAR.hipY, 0);
    this.torso.add(this.aim);
    this.gunHolder = new THREE.Group();
    this.aim.add(this.gunHolder);
    this.weapons = {};
    this.weaponId = null;
    this.setWeapon(weapon);

    // --- Arms: upper + fore + glove, positioned by IK every frame ---
    this.shoulders = [new THREE.Vector3(-0.4, tH - 0.08, 0), new THREE.Vector3(0.4, tH - 0.08, 0)];
    const limb = c => { const g = coloredBox(c.color); this.geos.push(g); return g; };
    const gUpper = limb(M.suit), gFore = limb(M.suitDark), gHand = limb(M.glove);
    const part = (g, w, h, d) => { const m = new THREE.Mesh(g, this.bodyMat); m.scale.set(w, h, d); m.castShadow = true; return m; };
    this.arms = [0, 1].map(() => {
      const upper = part(gUpper, 1, 1, 1), fore = part(gFore, 1, 1, 1), hand = part(gHand, 0.13, 0.13, 0.15);
      this.torso.add(upper, fore, hand);
      return { upper, fore, hand };
    });
    this.upperLen = 0.34; this.foreLen = 0.34;

    this.muzzleFlash = new THREE.Sprite(getFlashMat());
    this.muzzleFlash.scale.setScalar(0.5);
    this.muzzleFlash.visible = false;
    this.flashLeft = 0;

    this.t = Math.random() * 10;
    this.walkPhase = 0; this.walkAmt = 0;
    this.crouchK = 0; this.slideK = 0; this.airK = 0; this.sprintK = 0; this.adsK = 0; this.reloadK = 0;
    this.reloadT = 0;
    this.fireK = 0; this.flinch = 0; this.flinchDir = 1;
    this.flashT = 0;
    this._s = new THREE.Vector3(); this._t = new THREE.Vector3(); this._el = new THREE.Vector3();
    this._poles = [new THREE.Vector3(-0.7, -1, 0.25), new THREE.Vector3(0.8, -1, 0.35)];
  }

  _merge(group) {
    const glowing = o => o.userData.glow || (this.fit.glow && o.material === this.mats.accent);
    const g = mergeChildren(group, this.glowMat, glowing);
    if (g) this.geos.push(g.geometry);
    const m = mergeChildren(group, this.bodyMat);
    if (m) this.geos.push(m.geometry);
  }

  // Purchased headgear; 0 = seed-based hair/hat (bots stay varied).
  _hat(id, M, hs) {
    const top = hs + 0.02, h = this.head;
    const tmp = c => new THREE.MeshStandardMaterial({ color: c });
    const add = (mat, w, hh, d, x, y, z, o = {}) => {
      const m = mesh(mat, w, hh, d, x, y, z);
      if (o.rz) m.rotation.z = o.rz;
      if (o.rx) m.rotation.x = o.rx;
      if (o.glow) m.userData.glow = true;
      h.add(m);
      return m;
    };
    const hair = () => add(M.hair, hs + 0.04, 0.1, hs + 0.04, 0, top + 0.03, 0);
    const eyeY = 0.02 + hs * 0.62;
    switch (HATS[id].id) {
      case 'cap':
        add(M.suit, hs + 0.05, 0.13, hs + 0.05, 0, top + 0.04, 0);
        add(M.suit, hs * 0.8, 0.04, 0.22, 0, top - 0.01, -hs / 2 - 0.09);
        add(M.accent, hs + 0.06, 0.03, hs + 0.06, 0, top - 0.01, 0);
        break;
      case 'beanie':
        add(M.suitDark, hs + 0.05, 0.2, hs + 0.05, 0, top + 0.03, 0);
        add(M.accent, hs + 0.06, 0.06, hs + 0.06, 0, top - 0.07, 0);
        add(M.suitDark, 0.08, 0.08, 0.08, 0, top + 0.17, 0);
        break;
      case 'helmet':
        add(M.vest, hs + 0.08, 0.2, hs + 0.08, 0, top + 0.02, 0);
        add(M.vest, hs + 0.08, 0.16, 0.06, 0, top - 0.12, hs / 2 + 0.03);
        add(M.accent, 0.12, 0.07, 0.05, 0, top + 0.03, -hs / 2 - 0.05);
        break;
      case 'headphones': {
        hair();
        const dark = tmp(0x1c1e22);
        add(dark, hs + 0.12, 0.05, 0.08, 0, top + 0.1, 0);
        for (const s of [-1, 1]) add(M.accent, 0.07, 0.17, 0.17, s * (hs / 2 + 0.05), eyeY - 0.02, 0.02);
        for (const s of [-1, 1]) add(dark, 0.04, 0.16, 0.05, s * (hs / 2 + 0.05), top + 0.02, 0);
        break;
      }
      case 'mask': {
        const cloth = tmp(0x1b1d22);
        add(cloth, hs + 0.05, 0.1, hs + 0.05, 0, top + 0.03, 0);
        add(cloth, hs + 0.03, hs * 0.42, hs + 0.03, 0, 0.02 + hs * 0.2, 0);   // lower face wrap
        add(M.accent, hs + 0.05, 0.05, hs + 0.05, 0, top - 0.06, 0);          // headband
        add(M.accent, 0.05, 0.22, 0.03, 0.06, top - 0.16, hs / 2 + 0.04, { rz: 0.3 }); // tails
        add(M.accent, 0.05, 0.2, 0.03, -0.02, top - 0.17, hs / 2 + 0.04, { rz: -0.2 });
        break;
      }
      case 'visor':
        hair();
        add(tmp(0x15171b), hs + 0.04, 0.11, 0.06, 0, eyeY, -hs / 2 - 0.02);
        add(M.accent, hs + 0.02, 0.05, 0.02, 0, eyeY, -hs / 2 - 0.055, { glow: true });
        for (const s of [-1, 1]) add(tmp(0x15171b), 0.04, 0.1, hs * 0.9, s * (hs / 2 + 0.02), eyeY, 0);
        break;
      case 'tophat': {
        const black = tmp(0x141416);
        add(black, hs + 0.2, 0.03, hs + 0.2, 0, top + 0.01, 0);
        add(black, hs - 0.02, 0.32, hs - 0.02, 0, top + 0.18, 0);
        add(M.accent, hs, 0.05, hs, 0, top + 0.06, 0);
        break;
      }
      case 'horns': {
        hair();
        const horn = tmp(0xe8dcc0);
        for (const s of [-1, 1]) {
          add(horn, 0.07, 0.16, 0.07, s * (hs / 2 - 0.02), top + 0.1, -0.02, { rz: -s * 0.5 });
          add(horn, 0.05, 0.12, 0.05, s * (hs / 2 + 0.05), top + 0.2, -0.02, { rz: -s * 1.0 });
        }
        break;
      }
      case 'crown': {
        hair();
        const gold = tmp(0xffc93a);
        add(gold, hs + 0.06, 0.07, hs + 0.06, 0, top + 0.1, 0);
        for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) add(gold, 0.06, 0.12, 0.06, x * hs / 2, top + 0.19, z * hs / 2);
        add(tmp(0xff3344), 0.05, 0.05, 0.03, 0, top + 0.1, -hs / 2 - 0.035);
        break;
      }
      default: hair();
    }
  }

  _headgear(seed, M, hs) {
    if (this.hatId > 0) { this._hat(this.hatId, M, hs); return; }
    const kind = (seed >>> 5) % 5;
    const top = hs + 0.02;
    if (kind === 0) {           // short hair
      this.head.add(mesh(M.hair, hs + 0.04, 0.1, hs + 0.04, 0, top + 0.03, 0.0));
      this.head.add(mesh(M.hair, hs + 0.04, 0.22, 0.08, 0, top - 0.1, hs / 2 + 0.01));
    } else if (kind === 1) {    // cap in player colour
      this.head.add(mesh(M.suit, hs + 0.05, 0.13, hs + 0.05, 0, top + 0.04, 0));
      this.head.add(mesh(M.suit, hs * 0.8, 0.04, 0.2, 0, top - 0.01, -hs / 2 - 0.08));
    } else if (kind === 2) {    // helmet
      this.head.add(mesh(M.vest, hs + 0.08, 0.2, hs + 0.08, 0, top + 0.02, 0));
      this.head.add(mesh(M.vest, hs + 0.08, 0.16, 0.06, 0, top - 0.12, hs / 2 + 0.03));
      this.head.add(mesh(M.suit, 0.1, 0.06, 0.04, 0, top + 0.02, -hs / 2 - 0.05));
    } else if (kind === 3) {    // beanie
      this.head.add(mesh(M.suitDark, hs + 0.05, 0.18, hs + 0.05, 0, top + 0.02, 0));
      this.head.add(mesh(M.suit, hs + 0.06, 0.05, hs + 0.06, 0, top - 0.07, 0));
    } else {                    // hair + headband
      this.head.add(mesh(M.hair, hs + 0.04, 0.12, hs + 0.04, 0, top + 0.04, 0));
      this.head.add(mesh(M.suit, hs + 0.05, 0.06, hs + 0.05, 0, top - 0.06, 0));
    }
    if ((seed >>> 9) % 3 === 0) this.head.add(mesh(M.boots, hs * 0.8, 0.08, 0.03, 0, hs * 0.58, -hs / 2 - 0.01)); // shades
  }

  setCamo(accent) {
    if (accent === this.camo) return;
    this.camo = accent;
    for (const m of Object.values(this.weapons)) m.removeFromParent();
    this.weapons = {};
    const id = this.weaponId;
    this.weaponId = null;
    if (id) this.setWeapon(id);
  }

  setWeapon(id) {
    if (id === this.weaponId) return;
    if (this.weaponId && this.weapons[this.weaponId]) this.weapons[this.weaponId].visible = false;
    if (!this.weapons[id]) {
      // One draw call per third-person gun (animated parts baked at rest).
      const m = flattenWeapon(buildWeaponModel(id, this.camo ?? null), this.gunMat);
      m.scale.setScalar(GUN_SCALE);
      m.traverse(o => { if (o.isMesh) { o.castShadow = true; this.geos.push(o.geometry); } });
      this.gunHolder.add(m);
      this.weapons[id] = m;
    }
    this.weapons[id].visible = true;
    this.weaponId = id;
  }

  flash(head) {
    this.flashT = 0.12;
    this.flashHead = head;
    this.flinch = head ? 1 : 0.6;
    this.flinchDir = Math.random() < 0.5 ? -1 : 1;
  }

  fired() {
    this.fireK = 1;
    if (this.weaponId === 'knife' || this.weaponId === 'katana') return;
    const m = this.weapons[this.weaponId]?.userData.muzzle;
    if (m) { m.add(this.muzzleFlash); this.muzzleFlash.visible = true; this.flashLeft = 0.05; this.muzzleFlash.material.rotation = Math.random() * 6; }
  }

  /** st: { x,y,z,yaw,pitch, vx,vz, crouching, sliding, onGround, sprinting, ads, reloading } */
  update(dt, st) {
    this.t += dt;
    this.root.position.set(st.x, st.y, st.z);
    this.root.rotation.y = st.yaw;
    const speed = Math.hypot(st.vx, st.vz);
    const fwdV = st.vx * -Math.sin(st.yaw) + st.vz * -Math.cos(st.yaw);
    const sideV = st.vx * Math.cos(st.yaw) - st.vz * Math.sin(st.yaw);
    const dir = fwdV >= -0.2 ? 1 : -1;

    const k = r => damp(r, dt);
    this.crouchK += ((st.crouching && !st.sliding ? 1 : 0) - this.crouchK) * k(14);
    this.slideK += ((st.sliding ? 1 : 0) - this.slideK) * k(14);
    this.airK += ((st.onGround ? 0 : 1) - this.airK) * k(10);
    this.sprintK += ((st.sprinting && st.onGround ? 1 : 0) - this.sprintK) * k(10);
    this.adsK += ((st.ads ? 1 : 0) - this.adsK) * k(12);
    this.reloadT = st.reloading ? this.reloadT + dt : 0;
    this.reloadK += ((st.reloading ? 1 : 0) - this.reloadK) * k(10);
    this.fireK *= Math.exp(-dt * 18);
    this.flinch *= Math.exp(-dt * 9);

    const walk = st.onGround && !st.sliding ? clamp(speed / 6, 0, 1.6) : 0;
    this.walkAmt += (walk - this.walkAmt) * k(10);
    this.walkPhase += dt * (2.6 + speed * 1.15) * dir;

    // --- Body height / legs ---
    const lowered = Math.max(this.crouchK, this.slideK);
    const bob = Math.abs(Math.sin(this.walkPhase)) * 0.045 * this.walkAmt;
    this.body.position.y = -lowered * CHAR.crouchDrop + bob - this.walkAmt * 0.02;
    const swingAmp = 0.55 + this.sprintK * 0.35;
    for (let i = 0; i < 2; i++) {
      const L = this.legs[i];
      const ph = this.walkPhase + (i === 0 ? 0 : Math.PI);
      const sw = Math.sin(ph) * swingAmp * this.walkAmt;
      let thigh = -sw - this.crouchK * 1.2 - this.airK * (i === 0 ? 0.9 : 0.35);
      let shin = Math.max(0, Math.cos(ph)) * 1.0 * this.walkAmt + this.crouchK * 2.1 + this.airK * (i === 0 ? 1.3 : 0.6);
      if (this.slideK > 0.01) {
        thigh = thigh * (1 - this.slideK) + (i === 0 ? -1.5 : -0.5) * this.slideK;
        shin = shin * (1 - this.slideK) + (i === 0 ? 0.1 : 1.8) * this.slideK;
      }
      L.hip.rotation.x = thigh;
      L.hip.rotation.z = (i === 0 ? 1 : -1) * 0.04 * this.walkAmt + clamp(sideV * 0.02, -0.1, 0.1);
      L.knee.rotation.x = shin;
    }

    // --- Torso: lean into motion, breathe, flinch ---
    const breathe = Math.sin(this.t * 2.2) * 0.012;
    this.torso.position.y = CHAR.hipY + breathe * 0.5;
    this.torso.rotation.x = -this.slideK * 0.45 + this.crouchK * 0.15 + this.sprintK * 0.22 - this.flinch * 0.25 + breathe;
    this.torso.rotation.z = clamp(-sideV * 0.02, -0.08, 0.08) + this.slideK * 0.12;
    this.torso.rotation.y = Math.sin(this.walkPhase) * 0.07 * this.walkAmt + this.flinch * 0.3 * this.flinchDir;

    // --- Aim: pitch, ADS raise, sprint "port arms", reload tilt, recoil ---
    const pitch = clamp(st.pitch, -1.2, 1.2);
    const hold = HOLD[this.weaponId] || HOLD.rifle;
    this.aim.rotation.x = (pitch - this.torso.rotation.x) * (1 - this.sprintK);
    this.head.rotation.x = pitch * 0.55 - this.torso.rotation.x * 0.5;
    this.head.rotation.y = -this.torso.rotation.y * 0.6;
    const g = hold.grip;
    const gx = g[0] - this.adsK * 0.07, gy = g[1] + this.adsK * 0.12, gz = g[2] + this.adsK * 0.06 + this.fireK * 0.06;
    this.gunHolder.position.set(gx - this.sprintK * 0.12, gy - this.sprintK * 0.12 - this.reloadK * 0.05, gz + this.sprintK * 0.1);
    this.gunHolder.rotation.set(
      -this.sprintK * 0.55 + this.reloadK * 0.35 + this.fireK * 0.12,
      this.sprintK * 0.85,
      this.reloadK * 0.55 + this.sprintK * 0.25,
    );
    if (this.weaponId === 'knife') this.gunHolder.rotation.x += 0.6 + this.fireK * -1.4;
    if (this.weaponId === 'katana') { this.gunHolder.rotation.x += 0.85 - this.fireK * 1.9; this.gunHolder.rotation.z += -0.3 + this.fireK * 0.8; }

    // --- IK arms ---
    this.root.updateMatrixWorld(true);
    const gun = this.weapons[this.weaponId];
    let leftT;
    if (hold.support) {
      const sup = _tmp.set(hold.support[0], hold.support[1], hold.support[2]);
      if (hold.pump && gun.userData.pump) sup.z = gun.userData.pump.position.z;
      // Reload: the support hand travels to the magazine and back.
      const mag = gun.userData.mag;
      if (this.reloadK > 0.05 && mag) {
        const r = Math.sin(clamp(this.reloadT / 1.4, 0, 1) * Math.PI);
        sup.lerp(_e.copy(mag.position).add(_d.set(0, -0.06, 0)), r * this.reloadK);
      }
      leftT = this.torso.worldToLocal(gun.localToWorld(this._t.copy(sup)));
    } else {
      // Free left hand hangs by the hip, swinging with the stride.
      leftT = this._t.set(-0.42, 0.12 + Math.cos(this.walkPhase) * 0.04, -0.1 - Math.sin(this.walkPhase) * 0.18 * this.walkAmt);
    }
    const rightT = this.torso.worldToLocal(gun.localToWorld(this._s.set(0, -0.02, 0.03)));
    for (let i = 0; i < 2; i++) {
      const T = i === 0 ? leftT : rightT;
      const S = this.shoulders[i];
      const E = solveElbow(S, T, this.upperLen, this.foreLen, this._poles[i], this._el);
      const arm = this.arms[i];
      span(arm.upper, S, E, 0.17);
      span(arm.fore, E, T, 0.155);
      arm.hand.position.copy(T);
      arm.hand.quaternion.copy(arm.fore.quaternion);
    }

    if (this.flashLeft > 0) { this.flashLeft -= dt; if (this.flashLeft <= 0) this.muzzleFlash.visible = false; }
    if (this.flashT > 0) {
      this.flashT -= dt;
      const f = Math.max(0, this.flashT / 0.12);
      for (const m of this.flashMats) m.emissive?.setRGB(f * 0.95, f * (this.flashHead ? 0.3 : 0.15), f * 0.1);
    }
  }

  dispose() {
    this.root.removeFromParent();
    // Corpse blocks may still be drawing these for a few seconds.
    const mats = [...this.flashMats, this.glowMat, ...Object.values(this.mats)], geos = this.geos;
    setTimeout(() => { for (const m of mats) m.dispose(); for (const g of geos) g.dispose(); }, 5000);
  }
}

// Death: the character breaks into its blocks, which tumble with the killing
// shot's momentum, bounce off the world and shrink away.
export class Corpse {
  constructor(character, world, { vx = 0, vz = 0, dx = 0, dz = 0, head = false } = {}) {
    this.world = world;
    this.obj = new THREE.Group();
    this.pieces = [];
    character.root.updateMatrixWorld(true);
    const center = new THREE.Vector3();
    character.root.getWorldPosition(center);
    center.y += 1;
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    character.root.traverse(o => {
      if (!o.isMesh) return;
      for (let p = o; p; p = p.parent) if (!p.visible && p !== character.root) return;
      o.matrixWorld.decompose(pos, quat, scl);
      const m = new THREE.Mesh(o.geometry, o.material);
      m.position.copy(pos); m.quaternion.copy(quat); m.scale.copy(scl);
      m.castShadow = true;
      this.obj.add(m);
      const out = pos.clone().sub(center);
      out.y = Math.max(0, out.y);
      const r = Math.max(0.04, Math.min(0.2, Math.min(scl.x, scl.y, scl.z) * 0.5));
      const punch = head && pos.y - center.y > 0.4 ? 5 : 2.5;
      this.pieces.push({
        m, r, base: scl.clone(),
        v: new THREE.Vector3(vx * 0.6 + dx * punch + out.x * 2.5 + (Math.random() - 0.5) * 1.5, 1.5 + Math.random() * 2.5 + out.y * 1.5, vz * 0.6 + dz * punch + out.z * 2.5 + (Math.random() - 0.5) * 1.5),
        w: new THREE.Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12),
        rest: false,
      });
    });
    this.t = 0;
    this._q = new THREE.Quaternion();
    this._eu = new THREE.Euler();
  }

  _blocked(p, x, y, z) {
    const r = p.r;
    return this.world.overlaps(x - r, y - r, z - r, x + r, y + r, z + r);
  }

  update(dt) {
    this.t += dt;
    const h = Math.min(dt, 0.033);
    for (const p of this.pieces) {
      if (!p.rest) {
        p.v.y -= 20 * h;
        const pos = p.m.position;
        // Axis-separated moves with bounce + friction against the world.
        for (const ax of ['x', 'y', 'z']) {
          const nx = ax === 'x' ? pos.x + p.v.x * h : pos.x;
          const ny = ax === 'y' ? pos.y + p.v.y * h : pos.y;
          const nz = ax === 'z' ? pos.z + p.v.z * h : pos.z;
          if (this._blocked(p, nx, ny, nz)) {
            p.v[ax] *= -0.28;
            if (ax === 'y') { p.v.x *= 0.7; p.v.z *= 0.7; p.w.multiplyScalar(0.6); }
          } else pos.set(nx, ny, nz);
        }
        this._q.setFromEuler(this._eu.set(p.w.x * h, p.w.y * h, p.w.z * h));
        p.m.quaternion.multiply(this._q);
        if (p.v.lengthSq() < 0.05 && this._blocked(p, pos.x, pos.y - 0.03, pos.z)) p.rest = true;
      }
      if (this.t > 3) {
        const s = Math.max(0, 1 - (this.t - 3) / 0.6);
        p.m.scale.copy(p.base).multiplyScalar(s);
      }
    }
    return this.t < 3.6;
  }
}
