// Builds the visible map from the shared box list. Boxes are merged per
// material into a handful of draw calls. A small shader patch darkens block
// edges and the base of walls (fake AO) so the blocky world reads clearly.
import * as THREE from 'three';
import { getTexture, TEX_SCALE, EMISSIVE } from './textures.js';

const MAT_TINT = {
  floor: 0xffffff, concrete: 0xffffff, wall: 0xffffff, outer: 0xffffff, core: 0xffffff, metal: 0xffffff,
  trim: 0xffffff, crate: 0xffffff, catwalk: 0xffffff, rail: 0xffffff, roof: 0xffffff, stairs: 0xffffff,
};

const NO_SHADOW = new Set(['floor', 'sand', 'flagstone', 'street', 'helipad', 'neonPink', 'neonCyan']);

export function patchBlockShader(material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 faceInfo;\nvarying vec4 vFaceInfo;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvFaceInfo = faceInfo;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vFaceInfo;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          // vFaceInfo: xy = position on face (m) with y measured up from the face base,
          // zw = face size (m). Negative w marks horizontal faces (no AO).
          vec2 fs = abs(vFaceInfo.zw);
          float e = min(min(vFaceInfo.x, fs.x - vFaceInfo.x), min(vFaceInfo.y, fs.y - vFaceInfo.y));
          float edge = smoothstep(0.012, 0.07, e);
          diffuseColor.rgb *= mix(0.58, 1.0, edge);
          if (vFaceInfo.w > 0.0) diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 0.85, vFaceInfo.y));
        }`);
  };
  material.customProgramCacheKey = () => 'block-edges-v1';
}

// Faces: [normal, axis for u, axis for v]
const FACES = [
  { n: [1, 0, 0], side: true }, { n: [-1, 0, 0], side: true },
  { n: [0, 1, 0], side: false }, { n: [0, -1, 0], side: false },
  { n: [0, 0, 1], side: true }, { n: [0, 0, -1], side: true },
];

function pushBox(buf, b, texScale) {
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
  const y0 = b.y, y1 = b.y + b.h;
  const z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
  const s = 1 / texScale;
  for (const f of FACES) {
    const [nx, ny, nz] = f.n;
    if (ny < 0 && y0 <= 0.001) continue; // bottom faces on the floor are never seen
    let quad, uvs, info;
    if (nx !== 0) {
      const x = nx > 0 ? x1 : x0;
      // u along z, v along y
      const za = nx > 0 ? z1 : z0, zb = nx > 0 ? z0 : z1;
      quad = [[x, y0, za], [x, y0, zb], [x, y1, zb], [x, y1, za]];
      uvs = quad.map(p => [p[2] * s * -nx, p[1] * s]);
      const w = b.d, h = b.h;
      info = [[0, 0, w, h], [w, 0, w, h], [w, h, w, h], [0, h, w, h]];
    } else if (nz !== 0) {
      const z = nz > 0 ? z1 : z0;
      const xa = nz > 0 ? x0 : x1, xb = nz > 0 ? x1 : x0;
      quad = [[xa, y0, z], [xb, y0, z], [xb, y1, z], [xa, y1, z]];
      uvs = quad.map(p => [p[0] * s * nz, p[1] * s]);
      const w = b.w, h = b.h;
      info = [[0, 0, w, h], [w, 0, w, h], [w, h, w, h], [0, h, w, h]];
    } else {
      const y = ny > 0 ? y1 : y0;
      quad = ny > 0
        ? [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]]
        : [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];
      uvs = quad.map(p => [p[0] * s, -p[2] * s]);
      const w = b.w, h = b.d;
      info = ny > 0
        ? [[0, 0, w, -h], [w, 0, w, -h], [w, h, w, -h], [0, h, w, -h]]
        : [[0, h, w, -h], [w, h, w, -h], [w, 0, w, -h], [0, 0, w, -h]];
    }
    const base = buf.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      buf.pos.push(...quad[i]);
      buf.nor.push(nx, ny, nz);
      buf.uv.push(...uvs[i]);
      buf.info.push(...info[i]);
    }
    buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

export function buildMapView(map, { maxAnisotropy = 8, shadows = true } = {}) {
  const group = new THREE.Group();
  group.name = 'map';
  const byMat = new Map();
  for (const b of map.solids) {
    if (b.invisible) continue;
    if (!byMat.has(b.mat)) byMat.set(b.mat, { pos: [], nor: [], uv: [], info: [], idx: [] });
    pushBox(byMat.get(b.mat), b, TEX_SCALE[b.mat] || 3);
  }
  for (const [mat, buf] of byMat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
    g.setAttribute('faceInfo', new THREE.Float32BufferAttribute(buf.info, 4));
    g.setIndex(buf.idx);
    g.computeBoundingSphere();
    const tex = getTexture(mat, maxAnisotropy);
    const glow = EMISSIVE[mat] || 0;
    const shiny = mat === 'metal' || mat === 'catwalk' || mat === 'tank' || mat === 'glass';
    const m = new THREE.MeshStandardMaterial({
      map: tex, color: MAT_TINT[mat] ?? 0xffffff,
      roughness: mat === 'glass' ? 0.25 : shiny ? 0.6 : 0.92,
      metalness: mat === 'metal' || mat === 'tank' ? 0.25 : mat === 'glass' ? 0.4 : 0,
      emissive: glow ? 0xffffff : 0x000000, emissiveMap: glow ? tex : null, emissiveIntensity: glow || 1,
    });
    patchBlockShader(m);
    const mesh = new THREE.Mesh(g, m);
    mesh.name = `map:${mat}`;
    mesh.castShadow = shadows && !NO_SHADOW.has(mat);
    mesh.receiveShadow = shadows;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  // Jump pads: glowing discs + rising rings.
  const padMat = new THREE.MeshBasicMaterial({ map: getTexture('pad'), transparent: true });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x6ff3ff, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
  group.userData.pads = [];
  for (const p of map.jumpPads || []) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(p.r * 1.25, 32), padMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(p.x, p.y + 0.02, p.z);
    group.add(disc);
    const rings = [];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(p.r * 0.9, p.r * 1.05, 32), ringMat.clone());
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.x, p.y + 0.1, p.z);
      ring.userData.phase = i / 3;
      group.add(ring);
      rings.push(ring);
    }
    group.userData.pads.push({ p, rings });
  }
  return group;
}

export function animateMapView(group, t) {
  for (const { p, rings } of group.userData.pads || []) {
    for (const r of rings) {
      const k = (t * 0.8 + r.userData.phase) % 1;
      r.position.y = p.y + 0.1 + k * 2.4;
      r.material.opacity = 0.55 * (1 - k);
      r.scale.setScalar(1 - k * 0.35);
    }
  }
}
