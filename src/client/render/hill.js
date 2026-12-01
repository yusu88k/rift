// KOTH zone marker: floor ring + translucent wall + tall beacon, coloured by
// who holds it (neutral / my team / enemy / contested).
import * as THREE from 'three';
import { HILL } from '../../shared/room.js';

const COLORS = { neutral: 0xffd84a, ally: 0x3cc8ff, enemy: 0xff4d4d, contested: 0xc070ff };

export class HillView {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.visible = false;
    const R = HILL.radius;
    this.mat = new THREE.MeshBasicMaterial({ color: COLORS.neutral, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.ringMat = new THREE.MeshBasicMaterial({ color: COLORS.neutral, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false });
    this.beamMat = new THREE.MeshBasicMaterial({ color: COLORS.neutral, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, HILL.height, 48, 1, true), this.mat);
    wall.position.y = HILL.height / 2;
    const ring = new THREE.Mesh(new THREE.RingGeometry(R - 0.18, R, 64), this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R - 0.18, 48), this.mat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.03;
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 60, 12, 1, true), this.beamMat);
    this.beam.position.y = 30;
    for (const m of [wall, ring, disc, this.beam]) { m.renderOrder = 2; m.frustumCulled = false; }
    this.group.add(wall, ring, disc, this.beam);
    scene.add(this.group);
    this.state = 'neutral';
  }

  // pos: {x,y,z} or null; state: neutral | ally | enemy | contested
  update(pos, state, t) {
    this.group.visible = !!pos;
    if (!pos) return;
    this.group.position.set(pos.x, pos.y, pos.z);
    if (state !== this.state) {
      this.state = state;
      for (const m of [this.mat, this.ringMat, this.beamMat]) m.color.setHex(COLORS[state]);
    }
    const pulse = 0.5 + 0.5 * Math.sin(t * (state === 'contested' ? 9 : 3));
    this.mat.opacity = 0.1 + pulse * 0.08;
    this.beamMat.opacity = 0.16 + pulse * 0.1;
  }

  dispose() { this.group.removeFromParent(); }
}
