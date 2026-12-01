// Renders the procedural weapon models into PNG data URLs for the lobby.
import * as THREE from 'three';
import { buildWeaponModel } from './weapon-models.js';

let renderer = null;

export function renderWeaponIcons(ids, accent = null, w = 360, h = 150) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
  }
  renderer.setSize(w, h, false);
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x40362c, 1.8));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(1.5, 2, 2.5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x7fe9ff, 1.2);
  rim.position.set(-2, 1, -2);
  scene.add(rim);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
  const out = {};
  for (const id of ids) {
    const m = buildWeaponModel(id, accent);
    // Side profile, barrel pointing right, slight 3/4 turn.
    m.rotation.set(0.04, Math.PI / 2 - 0.22, 0);
    scene.add(m);
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m);
    const center = box.getCenter(new THREE.Vector3());
    cam.position.set(center.x, center.y + 0.12, center.z + 3);
    cam.lookAt(center);
    cam.updateMatrixWorld(true);
    // Fit the projected bounds exactly (ortho), with a small margin.
    const inv = cam.matrixWorldInverse;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(inv);
      minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    let hw = (maxX - minX) / 2 * 1.06, hh = (maxY - minY) / 2 * 1.06;
    const aspect = w / h;
    if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect;
    cam.left = cx - hw; cam.right = cx + hw; cam.top = cy + hh; cam.bottom = cy - hh;
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
    out[id] = renderer.domElement.toDataURL('image/png');
    scene.remove(m);
  }
  return out;
}
