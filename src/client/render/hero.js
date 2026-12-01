// Lobby character preview: the player's character with the equipped outfit,
// headgear and weapon on a lit pedestal. Own small renderer; drag to turn.
import * as THREE from 'three';
import { Character } from './character.js';

export class HeroPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.position.set(0, 1.35, 5.4);
    this.camera.lookAt(0, 1.0, 0);
    this.scene.add(new THREE.HemisphereLight(0xdfeaff, 0x3a3028, 1.5));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.4);
    key.position.set(2.5, 4, 3);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x6fe8ff, 1.6);
    rim.position.set(-3, 2.5, -3);
    this.scene.add(rim);

    // Pedestal: dark disc + glowing ring + soft light pool.
    const ped = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.16, 48), new THREE.MeshStandardMaterial({ color: 0x1a2028, roughness: 0.6, metalness: 0.3 }));
    disc.position.y = -0.08;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.025, 8, 64), new THREE.MeshBasicMaterial({ color: 0xff7a2f }));
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.005;
    const pool = new THREE.Mesh(new THREE.CircleGeometry(1.6, 48), new THREE.MeshBasicMaterial({ color: 0xff7a2f, transparent: true, opacity: 0.12, depthWrite: false }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = -0.17;
    ped.add(disc, this.ring, pool);
    this.scene.add(ped);

    this.yaw = 0.5; this.spin = 0.35; this.drag = null; this.t = 0;
    this.char = null; this.key = '';
    canvas.addEventListener('pointerdown', e => { this.drag = { x: e.clientX, yaw: this.yaw }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => { if (this.drag) this.yaw = this.drag.yaw + (e.clientX - this.drag.x) * 0.012; });
    const end = () => { this.drag = null; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  // look: { color, cos, weapon, camo }
  setLook(look) {
    const key = JSON.stringify(look);
    if (key === this.key) return;
    this.key = key;
    if (this.char) this.char.dispose();
    this.char = new Character({ color: look.color, seed: 7, cos: look.cos, weapon: look.weapon });
    this.char.setCamo(look.camo ?? null);
    this.char.setWeapon(look.weapon);
    this.scene.add(this.char.root);
    this.ring.material.color.set(look.color);
  }

  render(dt) {
    const c = this.canvas;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h || !this.char) return;
    if (c.width !== Math.round(w * this.renderer.getPixelRatio()) || c.height !== Math.round(h * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.t += dt;
    if (!this.drag) this.yaw += this.spin * dt;
    this.char.update(dt, {
      x: 0, y: 0, z: 0, yaw: this.yaw, pitch: Math.sin(this.t * 0.7) * 0.05,
      vx: 0, vz: 0, crouching: false, sliding: false, onGround: true, sprinting: false, ads: false, reloading: false,
    });
    this.renderer.render(this.scene, this.camera);
  }
}
