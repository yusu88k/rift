// Draw-call reduction for third-person characters and weapons: meshes that
// move together are baked into one geometry whose per-vertex colour carries
// the original material colour, drawn with a single vertex-coloured material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new THREE.Matrix4();
const _inv = new THREE.Matrix4();

function colored(geo, matrix, color) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(matrix);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  g.morphAttributes = {};
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

export function vertexColorMaterial(opts = {}) {
  return new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.75, metalness: 0.05, ...opts });
}

/**
 * Replace the direct mesh children of `group` (single-material meshes only,
 * minus `except`) with one merged, vertex-coloured mesh.
 */
export function mergeChildren(group, material, filter = null) {
  const parts = group.children.filter(o => o.isMesh && !Array.isArray(o.material) && !o.userData.keep && (!filter || filter(o)));
  if (parts.length < 1) return null;
  const geos = parts.map(m => { m.updateMatrix(); return colored(m.geometry, m.matrix, m.material.color); });
  for (const m of parts) group.remove(m);
  const merged = new THREE.Mesh(mergeGeometries(geos, false), material);
  for (const g of geos) g.dispose();
  merged.castShadow = true;
  group.add(merged);
  return merged;
}

/** A unit box painted one colour (IK limbs keep their own transforms). */
export function coloredBox(color) {
  return colored(new THREE.BoxGeometry(1, 1, 1), _m.identity(), new THREE.Color(color));
}

/**
 * Flatten a whole weapon model (static + animated parts at rest) into one
 * mesh. Animated parts are kept as empty placeholders so code that reads
 * their positions (support-hand IK, muzzle) keeps working.
 */
export function flattenWeapon(model, material) {
  model.updateMatrixWorld(true);
  _inv.copy(model.matrixWorld).invert();
  const geos = [];
  model.traverse(o => {
    if (!o.isMesh) return;
    _m.multiplyMatrices(_inv, o.matrixWorld);
    geos.push(colored(o.geometry, _m, o.material.color));
  });
  const keep = new Set(Object.values(model.userData).filter(v => v?.isObject3D));
  for (const child of [...model.children]) {
    if (!keep.has(child)) { model.remove(child); continue; }
    const meshes = [];
    child.traverse(o => { if (o.isMesh) meshes.push(o); });
    for (const m of meshes) m.removeFromParent();
  }
  const mesh = new THREE.Mesh(mergeGeometries(geos, false), material);
  for (const g of geos) g.dispose();
  model.add(mesh);
  return model;
}
