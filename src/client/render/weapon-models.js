// Procedural blocky weapon models. Origin = right-hand grip point, barrel
// points along -Z. userData: muzzle (Object3D), sightY/sightZ (sight line),
// animated parts (mag, slide, pump, bolt). Static parts are merged per
// material so a detailed gun costs only a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const mats = new Map();
function mat(color, rough = 0.55, metal = 0.3) {
  const key = `${color}:${rough}:${metal}`;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: true }));
  return mats.get(key);
}
const unit = new THREE.BoxGeometry(1, 1, 1);
export const AKIMBO_DX = -0.44; // second pistol offset (weapon space)

const C = {
  gun: 0x2e333a, dark: 0x16181b, light: 0x555e68, steel: 0xd2d8de, wood: 0x8d5a32, woodDark: 0x5e3a20,
  orange: 0xff7a2f, teal: 0x1fc2b4, olive: 0x6f7d4c, tan: 0xc9a774, glass: 0x7fd7ff, red: 0xff3344, poly: 0x23272c,
  purple: 0x8a5cff, gold: 0xd9a83a, chrome: 0xb8c0c8, sand: 0xb59a6a, warhead: 0x6f7a3a, silk: 0x1c1d2a,
};

// Builder kit: parts go into the merged static mesh unless parented to a
// dynamic sub-group.
function kit(name, accent) {
  const g = new THREE.Group();
  g.name = name;
  const A = accent ?? null;
  const k = {
    g,
    acc: def => (A === null ? def : A),
    box(w, h, d, color, x, y, z, o = {}) {
      const m = new THREE.Mesh(unit, mat(color, o.rough ?? 0.55, o.metal ?? 0.3));
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      if (o.rx) m.rotation.x = o.rx;
      if (o.ry) m.rotation.y = o.ry;
      if (o.rz) m.rotation.z = o.rz;
      (o.parent || g).add(m);
      if (!o.parent) m.userData.static = true;
      return m;
    },
    part(x, y, z) {
      const p = new THREE.Group();
      p.position.set(x, y, z);
      g.add(p);
      return p;
    },
    muzzle(z, y) {
      const m = new THREE.Object3D();
      m.position.set(0, y, z);
      g.add(m);
      g.userData.muzzle = m;
    },
    rail(x, y, z, len, color = C.dark) {
      k.box(0.03, 0.012, len, color, x, y, z);
      const n = Math.floor(len / 0.025);
      for (let i = 0; i < n; i++) k.box(0.034, 0.008, 0.012, color, x, y + 0.009, z - len / 2 + 0.0125 + i * 0.025);
    },
    mag(x, y, z, w, h, d, color, rx = 0) {
      const p = k.part(x, y, z);
      p.rotation.x = rx;
      k.box(w, h, d, color, 0, 0, 0, { parent: p });
      for (let i = 0; i < 3; i++) k.box(w + 0.004, 0.012, d * 0.7, C.light, 0, h * 0.3 - i * h * 0.25, 0, { parent: p });
      k.box(w + 0.006, 0.02, d + 0.006, C.dark, 0, -h / 2 + 0.01, 0, { parent: p });
      g.userData.mag = p;
      return p;
    },
    triggerGuard(z = -0.035) {
      k.box(0.012, 0.012, 0.07, C.dark, 0, 0.0, z - 0.005);
      k.box(0.012, 0.035, 0.012, C.dark, 0, 0.012, z - 0.04);
      k.box(0.008, 0.025, 0.008, C.steel, 0, 0.022, z - 0.012, { metal: 0.8 });
    },
  };
  return k;
}

// Merge static meshes per material (keeps animated parts separate).
function finalize(g) {
  g.updateMatrixWorld(true);
  const groups = new Map();
  for (const m of [...g.children]) {
    if (!m.isMesh || !m.userData.static) continue;
    const geo = m.geometry.clone();
    geo.applyMatrix4(m.matrix);
    if (!groups.has(m.material)) groups.set(m.material, []);
    groups.get(m.material).push(geo);
    g.remove(m);
  }
  for (const [material, geos] of groups) {
    const merged = mergeGeometries(geos, false);
    for (const geo of geos) geo.dispose();
    g.add(new THREE.Mesh(merged, material));
  }
  return g;
}

const builders = {
  rifle(k) {
    const A = k.acc(C.orange);
    k.box(0.072, 0.05, 0.44, C.gun, 0, 0.088, -0.12);
    k.box(0.068, 0.05, 0.3, C.poly, 0, 0.04, -0.06);
    k.box(0.074, 0.02, 0.2, A, 0, 0.12, -0.16);
    k.box(0.02, 0.026, 0.06, C.dark, 0.038, 0.09, -0.04);
    k.box(0.03, 0.012, 0.03, C.steel, 0.045, 0.1, -0.02, { metal: 0.8 });
    k.box(0.07, 0.07, 0.26, C.poly, 0, 0.06, -0.46);
    for (let i = 0; i < 4; i++) k.box(0.074, 0.018, 0.028, C.dark, 0, 0.07, -0.37 - i * 0.055);
    k.box(0.072, 0.012, 0.26, A, 0, 0.022, -0.46);
    k.box(0.03, 0.03, 0.22, C.dark, 0, 0.07, -0.69);
    k.box(0.05, 0.05, 0.08, C.gun, 0, 0.07, -0.82);
    k.box(0.054, 0.014, 0.02, C.dark, 0, 0.07, -0.8);
    k.box(0.054, 0.014, 0.02, C.dark, 0, 0.07, -0.84);
    k.box(0.016, 0.05, 0.016, C.dark, 0, 0.115, -0.6);
    k.box(0.054, 0.05, 0.12, C.gun, 0, 0.07, 0.15);
    k.box(0.056, 0.11, 0.14, C.poly, 0, 0.04, 0.26);
    k.box(0.058, 0.03, 0.12, C.gun, 0, 0.11, 0.25);
    k.box(0.06, 0.12, 0.02, C.dark, 0, 0.04, 0.34);
    k.box(0.042, 0.11, 0.055, C.poly, 0, -0.035, 0.005, { rx: -0.28 });
    k.triggerGuard(-0.04);
    k.rail(0, 0.123, -0.12, 0.22);
    k.box(0.05, 0.05, 0.075, C.dark, 0, 0.16, -0.1);
    k.box(0.058, 0.012, 0.08, A, 0, 0.19, -0.1);
    k.box(0.034, 0.03, 0.004, C.glass, 0, 0.165, -0.138, { rough: 0.05, metal: 0.6 });
    k.box(0.006, 0.006, 0.002, C.red, 0, 0.165, -0.134, { rough: 0.2 });
    k.mag(0, -0.065, -0.19, 0.046, 0.17, 0.085, C.dark, 0.22);
    k.g.userData.sightY = 0.165; k.g.userData.sightZ = -0.1;
    k.muzzle(-0.87, 0.07);
  },
  smg(k) {
    const A = k.acc(C.teal);
    k.box(0.068, 0.07, 0.3, C.gun, 0, 0.065, -0.08);
    k.box(0.07, 0.022, 0.24, A, 0, 0.11, -0.08);
    k.box(0.064, 0.04, 0.2, C.poly, 0, 0.02, -0.06);
    k.box(0.02, 0.022, 0.05, C.dark, 0.036, 0.075, -0.02);
    k.box(0.05, 0.05, 0.2, C.dark, 0, 0.065, -0.33);
    for (let i = 0; i < 3; i++) k.box(0.054, 0.054, 0.012, C.light, 0, 0.065, -0.26 - i * 0.07);
    k.box(0.038, 0.09, 0.04, C.poly, 0, -0.03, -0.22);
    k.box(0.044, 0.016, 0.046, A, 0, -0.07, -0.22);
    k.box(0.016, 0.016, 0.24, C.light, 0.024, 0.07, 0.15, { metal: 0.6 });
    k.box(0.016, 0.016, 0.24, C.light, -0.024, 0.07, 0.15, { metal: 0.6 });
    k.box(0.064, 0.08, 0.025, C.poly, 0, 0.05, 0.28);
    k.box(0.04, 0.11, 0.05, C.poly, 0, -0.04, 0.02, { rx: -0.22 });
    k.triggerGuard(-0.02);
    k.box(0.044, 0.04, 0.055, C.dark, 0, 0.125, -0.06);
    k.box(0.05, 0.01, 0.06, A, 0, 0.15, -0.06);
    k.box(0.026, 0.022, 0.004, C.glass, 0, 0.13, -0.09, { rough: 0.05, metal: 0.6 });
    k.mag(0, -0.09, -0.1, 0.04, 0.2, 0.052, C.dark, 0.05);
    k.g.userData.sightY = 0.132; k.g.userData.sightZ = -0.06;
    k.muzzle(-0.44, 0.065);
  },
  shotgun(k) {
    const A = k.acc(C.wood);
    k.box(0.074, 0.095, 0.32, C.gun, 0, 0.05, -0.1);
    k.box(0.02, 0.03, 0.08, C.dark, 0.038, 0.06, -0.08);
    k.box(0.05, 0.05, 0.64, C.dark, 0, 0.088, -0.52);
    k.box(0.054, 0.012, 0.6, C.light, 0, 0.116, -0.52, { metal: 0.6 });
    k.box(0.044, 0.044, 0.5, C.gun, 0, 0.035, -0.47);
    k.box(0.06, 0.06, 0.03, C.gun, 0, 0.06, -0.78);
    k.box(0.014, 0.022, 0.014, C.orange, 0, 0.13, -0.82);
    const pump = k.part(0, 0.04, -0.48);
    k.box(0.07, 0.07, 0.18, A, 0, 0, 0, { parent: pump, rough: 0.8, metal: 0 });
    for (let i = 0; i < 4; i++) k.box(0.074, 0.074, 0.012, C.woodDark, 0, 0, -0.06 + i * 0.04, { parent: pump, rough: 0.9, metal: 0 });
    k.g.userData.pump = pump;
    k.box(0.06, 0.1, 0.14, A, 0, 0.03, 0.12, { rough: 0.8, metal: 0, rx: 0.06 });
    k.box(0.062, 0.12, 0.16, A, 0, 0.0, 0.26, { rough: 0.8, metal: 0, rx: 0.1 });
    k.box(0.066, 0.13, 0.03, C.dark, 0, -0.01, 0.35, { rx: 0.1 });
    k.box(0.046, 0.1, 0.05, A, 0, -0.04, 0.02, { rx: -0.3, rough: 0.8, metal: 0 });
    k.triggerGuard(-0.03);
    k.g.userData.sightY = 0.13; k.g.userData.sightZ = -0.1;
    k.muzzle(-0.84, 0.088);
  },
  sniper(k) {
    const A = k.acc(C.olive);
    k.box(0.074, 0.08, 0.5, A, 0, 0.055, -0.12, { rough: 0.7 });
    k.box(0.076, 0.03, 0.46, C.gun, 0, 0.0, -0.12);
    k.box(0.034, 0.034, 0.6, C.dark, 0, 0.07, -0.66);
    k.box(0.04, 0.008, 0.4, C.light, 0, 0.09, -0.6, { metal: 0.6 });
    k.box(0.06, 0.06, 0.11, C.gun, 0, 0.07, -0.99);
    for (let i = 0; i < 3; i++) k.box(0.064, 0.02, 0.016, C.dark, 0, 0.07, -0.96 - i * 0.03);
    k.box(0.012, 0.012, 0.2, C.dark, 0.02, 0.02, -0.5);
    k.box(0.012, 0.012, 0.2, C.dark, -0.02, 0.02, -0.5);
    k.box(0.064, 0.13, 0.3, A, 0, 0.0, 0.25, { rough: 0.7 });
    k.box(0.068, 0.05, 0.14, C.tan, 0, 0.09, 0.22, { rough: 0.8 });
    k.box(0.07, 0.04, 0.06, C.dark, 0, -0.02, 0.13);
    k.box(0.07, 0.14, 0.025, C.dark, 0, 0.0, 0.4);
    k.box(0.042, 0.11, 0.055, C.poly, 0, -0.045, 0.02, { rx: -0.25 });
    k.triggerGuard(-0.03);
    k.box(0.06, 0.06, 0.34, C.dark, 0, 0.16, -0.14);
    k.box(0.08, 0.08, 0.075, C.gun, 0, 0.16, -0.33);
    k.box(0.074, 0.074, 0.06, C.gun, 0, 0.16, 0.04);
    k.box(0.03, 0.03, 0.03, C.light, 0, 0.2, -0.14, { metal: 0.6 });
    k.box(0.03, 0.03, 0.03, C.light, 0.04, 0.16, -0.14, { metal: 0.6 });
    k.box(0.064, 0.064, 0.004, C.glass, 0, 0.16, -0.37, { rough: 0.05, metal: 0.6 });
    k.box(0.022, 0.06, 0.03, C.gun, 0, 0.11, -0.24);
    k.box(0.022, 0.06, 0.03, C.gun, 0, 0.11, -0.04);
    const bolt = k.part(0.05, 0.08, 0.05);
    k.box(0.06, 0.02, 0.02, C.steel, 0, 0, 0, { parent: bolt, metal: 0.8, rough: 0.3 });
    k.box(0.03, 0.03, 0.03, C.dark, 0.03, 0, 0, { parent: bolt });
    k.g.userData.bolt = bolt;
    k.mag(0, -0.03, -0.14, 0.05, 0.08, 0.1, C.dark);
    k.g.userData.sightY = 0.16; k.g.userData.sightZ = -0.1;
    k.muzzle(-1.05, 0.07);
  },
  pistol(k) {
    const A = k.acc(C.orange);
    const slide = k.part(0, 0.088, -0.07);
    k.box(0.036, 0.046, 0.2, C.gun, 0, 0, 0, { parent: slide });
    k.box(0.038, 0.012, 0.19, A, 0, 0.026, 0, { parent: slide });
    for (let i = 0; i < 4; i++) k.box(0.04, 0.03, 0.006, C.dark, 0, 0, 0.06 + i * 0.012, { parent: slide });
    k.box(0.01, 0.014, 0.01, C.dark, 0, 0.03, -0.088, { parent: slide });
    k.box(0.024, 0.014, 0.01, C.dark, 0, 0.03, 0.09, { parent: slide });
    k.g.userData.slide = slide;
    k.box(0.034, 0.032, 0.17, C.poly, 0, 0.05, -0.06);
    k.box(0.036, 0.008, 0.06, C.dark, 0, 0.034, -0.12);
    k.box(0.036, 0.115, 0.058, C.poly, 0, -0.01, 0.0, { rx: -0.2 });
    k.box(0.038, 0.06, 0.04, A, 0, -0.02, 0.005, { rx: -0.2 });
    k.triggerGuard(-0.03);
    k.mag(0, -0.07, 0.014, 0.028, 0.03, 0.046, C.light, -0.2);
    k.g.userData.sightY = 0.12; k.g.userData.sightZ = -0.05;
    k.muzzle(-0.18, 0.088);
  },
  knife(k) {
    const A = k.acc(C.orange);
    k.box(0.036, 0.042, 0.12, C.poly, 0, 0, 0.0, { rough: 0.85, metal: 0 });
    for (let i = 0; i < 3; i++) k.box(0.038, 0.012, 0.012, C.dark, 0, -0.022, -0.03 + i * 0.03);
    k.box(0.04, 0.046, 0.02, A, 0, 0, 0.07);
    k.box(0.05, 0.075, 0.016, C.dark, 0, 0.005, -0.068);
    const blade = new THREE.Group();
    blade.position.set(0, 0.006, -0.08);
    k.g.add(blade);
    k.box(0.012, 0.05, 0.19, C.steel, 0, 0.0, -0.095, { parent: blade, metal: 0.9, rough: 0.2 });
    k.box(0.016, 0.012, 0.19, C.light, 0, 0.026, -0.095, { parent: blade, metal: 0.6, rough: 0.35 });
    k.box(0.008, 0.016, 0.19, 0xeef3f7, 0, -0.024, -0.095, { parent: blade, metal: 1, rough: 0.1 });
    k.box(0.012, 0.036, 0.05, C.steel, 0, -0.008, -0.205, { parent: blade, metal: 0.9, rough: 0.2, rx: 0.42 });
    k.box(0.014, 0.016, 0.04, A, 0, 0.005, -0.03, { parent: blade });
    k.g.userData.sightY = 0; k.g.userData.sightZ = 0;
    k.muzzle(-0.25, 0);
  },
  burst(k) {
    // Bullpup-ish 3-round burst rifle: long top rail, holo sight, chunky shroud.
    const A = k.acc(C.purple);
    k.box(0.074, 0.075, 0.38, C.poly, 0, 0.07, -0.05);
    k.box(0.076, 0.02, 0.3, A, 0, 0.115, -0.08);
    k.box(0.07, 0.04, 0.2, C.gun, 0, 0.025, -0.02);
    k.box(0.08, 0.08, 0.28, C.gun, 0, 0.07, -0.4);
    for (let i = 0; i < 5; i++) k.box(0.084, 0.012, 0.03, C.dark, 0, 0.1, -0.29 - i * 0.05);
    k.box(0.082, 0.014, 0.28, A, 0, 0.032, -0.4);
    k.box(0.028, 0.028, 0.18, C.dark, 0, 0.07, -0.62);
    k.box(0.05, 0.05, 0.07, C.gun, 0, 0.07, -0.73);
    for (let i = 0; i < 3; i++) k.box(0.054, 0.012, 0.012, C.dark, 0, 0.07, -0.705 - i * 0.022);
    k.box(0.06, 0.1, 0.16, C.poly, 0, 0.05, 0.2);
    k.box(0.064, 0.04, 0.1, A, 0, 0.11, 0.2);
    k.box(0.066, 0.12, 0.024, C.dark, 0, 0.04, 0.29);
    k.box(0.042, 0.11, 0.055, C.poly, 0, -0.035, 0.005, { rx: -0.28 });
    k.box(0.04, 0.07, 0.04, C.poly, 0, 0.0, -0.38, { rx: 0.15 });
    k.triggerGuard(-0.04);
    k.rail(0, 0.128, -0.16, 0.34);
    // Holo sight: open frame.
    k.box(0.05, 0.012, 0.07, C.dark, 0, 0.142, -0.1);
    k.box(0.008, 0.05, 0.07, C.dark, 0.025, 0.168, -0.1);
    k.box(0.008, 0.05, 0.07, C.dark, -0.025, 0.168, -0.1);
    k.box(0.05, 0.008, 0.07, A, 0, 0.196, -0.1);
    k.box(0.042, 0.042, 0.003, C.glass, 0, 0.168, -0.13, { rough: 0.05, metal: 0.6 });
    k.box(0.005, 0.005, 0.002, C.red, 0, 0.168, -0.126, { rough: 0.2 });
    k.mag(0, -0.06, 0.1, 0.044, 0.15, 0.08, C.dark, 0.1);
    k.g.userData.sightY = 0.168; k.g.userData.sightZ = -0.1;
    k.muzzle(-0.77, 0.07);
  },
  rocket(k) {
    // Shoulder launcher: fat tube above the grip, visible warhead in the muzzle.
    const A = k.acc(C.olive);
    const ty = 0.15;
    k.box(0.13, 0.13, 1.0, A, 0, ty, -0.22, { rough: 0.75 });
    k.box(0.142, 0.142, 0.06, C.dark, 0, ty, -0.71);
    k.box(0.142, 0.142, 0.06, C.dark, 0, ty, 0.27);
    k.box(0.15, 0.15, 0.1, C.gun, 0, ty, 0.33);
    for (let i = 0; i < 3; i++) k.box(0.136, 0.136, 0.02, C.dark, 0, ty, -0.45 + i * 0.22);
    k.box(0.134, 0.03, 0.4, C.orange, 0, ty + 0.06, -0.2, { rough: 0.6 });
    k.box(0.05, 0.08, 0.24, C.gun, 0, 0.05, -0.08);
    k.box(0.042, 0.11, 0.055, C.poly, 0, -0.035, 0.005, { rx: -0.28 });
    k.box(0.04, 0.11, 0.05, C.poly, 0, 0.0, -0.36, { rx: 0.1 });
    k.triggerGuard(-0.04);
    // Side sight.
    k.box(0.02, 0.07, 0.03, C.dark, -0.08, ty + 0.05, -0.12);
    k.box(0.05, 0.05, 0.12, C.dark, -0.1, ty + 0.1, -0.12);
    k.box(0.04, 0.04, 0.004, C.glass, -0.1, ty + 0.1, -0.182, { rough: 0.05, metal: 0.6 });
    const head = k.part(0, ty, -0.74);
    k.box(0.09, 0.09, 0.08, C.warhead, 0, 0, 0, { parent: head, rough: 0.6 });
    k.box(0.06, 0.06, 0.06, C.warhead, 0, 0, -0.06, { parent: head, rough: 0.6 });
    k.box(0.03, 0.03, 0.04, C.red, 0, 0, -0.1, { parent: head, rough: 0.4 });
    k.g.userData.warhead = head;
    k.g.userData.sightY = ty + 0.1; k.g.userData.sightX = -0.1; k.g.userData.sightZ = -0.12;
    k.muzzle(-0.8, ty);
  },
  akimbo(k) {
    // Two chrome/gold compact pistols, the second offset to the left
    // (AKIMBO_DX). Viewmodel + character put the left hand on the second grip.
    const A = k.acc(C.gold);
    const slides = [], muzzles = [];
    for (const dx of [0, AKIMBO_DX]) {
      const slide = k.part(dx, 0.084, -0.06);
      k.box(0.036, 0.044, 0.18, C.chrome, 0, 0, 0, { parent: slide, metal: 0.8, rough: 0.25 });
      k.box(0.038, 0.012, 0.17, A, 0, 0.025, 0, { parent: slide, metal: 0.6 });
      for (let i = 0; i < 4; i++) k.box(0.04, 0.03, 0.006, C.dark, 0, 0, 0.05 + i * 0.012, { parent: slide });
      k.box(0.01, 0.014, 0.01, C.dark, 0, 0.028, -0.08, { parent: slide });
      slides.push(slide);
      k.box(0.034, 0.032, 0.15, C.poly, dx, 0.048, -0.05);
      k.box(0.04, 0.03, 0.05, C.dark, dx, 0.05, -0.15);
      k.box(0.036, 0.115, 0.058, C.poly, dx, -0.01, 0.0, { rx: -0.2 });
      k.box(0.038, 0.06, 0.04, A, dx, -0.02, 0.005, { rx: -0.2, metal: 0.6 });
      k.box(0.012, 0.012, 0.07, C.dark, dx, 0.0, -0.075);
      k.box(0.012, 0.035, 0.012, C.dark, dx, 0.012, -0.11);
      const m = new THREE.Object3D();
      m.position.set(dx, 0.084, -0.17);
      k.g.add(m);
      muzzles.push(m);
    }
    k.mag(0, -0.075, 0.016, 0.028, 0.05, 0.046, C.light, -0.2);
    k.g.userData.slide = slides[0];
    k.g.userData.slide2 = slides[1];
    k.g.userData.muzzle = muzzles[0];
    k.g.userData.muzzle2 = muzzles[1];
    k.g.userData.sightY = 0.12; k.g.userData.sightZ = -0.05;
  },
  katana(k) {
    const A = k.acc(C.red);
    // Handle (tsuka) with wrap, guard (tsuba), long slightly curved blade.
    k.box(0.04, 0.046, 0.26, C.silk, 0, 0, 0.02, { rough: 0.9, metal: 0 });
    for (let i = 0; i < 6; i++) k.box(0.044, 0.05, 0.012, A, 0, 0, -0.08 + i * 0.04, { rough: 0.8, metal: 0, rx: i % 2 ? 0.4 : -0.4 });
    k.box(0.046, 0.05, 0.03, C.gold, 0, 0, 0.16, { metal: 0.7, rough: 0.3 });
    k.box(0.1, 0.1, 0.016, C.dark, 0, 0.005, -0.12, { metal: 0.6 });
    k.box(0.05, 0.06, 0.03, C.gold, 0, 0.005, -0.14, { metal: 0.7, rough: 0.3 });
    const blade = new THREE.Group();
    blade.position.set(0, 0.008, -0.15);
    k.g.add(blade);
    const segs = 6, segLen = 0.13;
    let y = 0, z = 0, a = 0;
    for (let i = 0; i < segs; i++) {
      const cz = z - Math.cos(a) * segLen / 2, cy = y + Math.sin(a) * segLen / 2;
      k.box(0.01, 0.042, segLen + 0.004, C.steel, 0, cy, cz, { parent: blade, metal: 0.95, rough: 0.15, rx: a });
      k.box(0.006, 0.012, segLen + 0.004, 0xf4f8fb, 0, cy - 0.022 * Math.cos(a), cz - 0.022 * Math.sin(a), { parent: blade, metal: 1, rough: 0.05, rx: a });
      z -= Math.cos(a) * segLen; y += Math.sin(a) * segLen;
      a += 0.035;
    }
    k.box(0.008, 0.03, 0.05, C.steel, 0, y - 0.005, z - 0.01, { parent: blade, metal: 0.95, rough: 0.15, rx: a + 0.5 });
    k.g.userData.sightY = 0; k.g.userData.sightZ = 0;
    k.muzzle(-0.6, 0.02);
  },
};

// accent: optional camo colour that replaces the weapon's accent parts.
export function buildWeaponModel(id, accent = null) {
  const k = kit(id, accent);
  (builders[id] || builders.rifle)(k);
  return finalize(k.g);
}

export const WEAPON_COLORS = C;
