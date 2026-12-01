// Pooled combat effects: tracers, particle bursts, bullet-hole decals.
import * as THREE from 'three';

class ParticleSystem {
  constructor(scene, max, { additive = false, size = 0.08, gravity = 12 } = {}) {
    this.max = max;
    this.gravity = gravity;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.base = new Float32Array(max * 3);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({
      size, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.points.frustumCulled = false;
    for (let i = 0; i < max; i++) this.pos[i * 3 + 1] = -9999;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, life, r, g, b) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.base[i * 3] = r; this.base[i * 3 + 1] = g; this.base[i * 3 + 2] = b;
    this.life[i] = this.maxLife[i] = life;
  }
  update(dt) {
    const p = this.pos, v = this.vel, c = this.col;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { p[i * 3 + 1] = -9999; continue; }
      v[i * 3 + 1] -= this.gravity * dt;
      const drag = Math.exp(-2.5 * dt);
      v[i * 3] *= drag; v[i * 3 + 2] *= drag;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      const k = this.life[i] / this.maxLife[i];
      c[i * 3] = this.base[i * 3] * k; c[i * 3 + 1] = this.base[i * 3 + 1] * k; c[i * 3 + 2] = this.base[i * 3 + 2] * k;
    }
    if (any || this._dirty) {
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.color.needsUpdate = true;
    }
    this._dirty = any;
  }
  clear() { this.life.fill(0); for (let i = 0; i < this.max; i++) this.pos[i * 3 + 1] = -9999; this._dirty = true; }
}

function decalTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(10,10,10,0.95)');
  g.addColorStop(0.35, 'rgba(25,22,20,0.8)');
  g.addColorStop(0.6, 'rgba(60,55,50,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.sparks = new ParticleSystem(scene, 700, { additive: true, size: 0.07, gravity: 14 });
    this.debris = new ParticleSystem(scene, 700, { additive: false, size: 0.11, gravity: 16 });
    this.smoke = new ParticleSystem(scene, 500, { additive: false, size: 0.42, gravity: -1.4 });

    // Tracers.
    this.tracers = [];
    const tg = new THREE.BoxGeometry(1, 1, 1);
    tg.translate(0, 0, -0.5); // grows along -Z from origin
    this.tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 64; i++) {
      const m = new THREE.Mesh(tg, this.tracerMat.clone());
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.tracers.push({ mesh: m, t: 0, dur: 0, len: 0, from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0 });
    }
    this.tracerIdx = 0;

    // Decals.
    this.decals = [];
    const dg = new THREE.PlaneGeometry(0.13, 0.13);
    const dm = new THREE.MeshBasicMaterial({ map: decalTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    for (let i = 0; i < 120; i++) {
      const m = new THREE.Mesh(dg, dm);
      m.visible = false;
      m.matrixAutoUpdate = true;
      scene.add(m);
      this.decals.push(m);
    }
    this.decalIdx = 0;

    // Explosion flashes + shockwave rings.
    const fc = document.createElement('canvas');
    fc.width = fc.height = 64;
    const fctx = fc.getContext('2d');
    const fg = fctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    fg.addColorStop(0, 'rgba(255,255,230,1)'); fg.addColorStop(0.3, 'rgba(255,200,90,0.9)'); fg.addColorStop(0.7, 'rgba(255,100,20,0.35)'); fg.addColorStop(1, 'rgba(255,60,0,0)');
    fctx.fillStyle = fg; fctx.fillRect(0, 0, 64, 64);
    const ftex = new THREE.CanvasTexture(fc);
    this.blasts = [];
    for (let i = 0; i < 4; i++) {
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: ftex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      flash.visible = ring.visible = false;
      scene.add(flash, ring);
      this.blasts.push({ flash, ring, t: 9 });
    }
    this.blastIdx = 0;
    this._n = new THREE.Vector3();
    this._q = new THREE.Vector3();
  }

  tracer(from, to, color = 0xffe2a0, width = 0.022) {
    const t = this.tracers[this.tracerIdx];
    this.tracerIdx = (this.tracerIdx + 1) % this.tracers.length;
    t.from.copy(from);
    t.dir.copy(to).sub(from);
    t.dist = t.dir.length();
    if (t.dist < 0.5) return;
    t.dir.divideScalar(t.dist);
    t.speed = 420;
    t.len = Math.min(5, t.dist * 0.5);
    t.t = 0;
    t.dur = t.dist / t.speed + 0.03;
    t.width = width;
    t.mesh.material.color.setHex(color);
    t.mesh.visible = true;
    t.mesh.position.copy(from);
    // lookAt aims +Z along the shot; the geometry trails behind along -Z.
    t.mesh.lookAt(this._q.copy(from).add(t.dir));
  }

  impact(x, y, z, nx, ny, nz, { decal = true, color = [1, 0.8, 0.45], dust = [0.55, 0.5, 0.45] } = {}) {
    for (let i = 0; i < 7; i++) {
      const s = 3 + Math.random() * 5;
      this.sparks.emit(x + nx * 0.02, y + ny * 0.02, z + nz * 0.02,
        (nx + (Math.random() - 0.5) * 1.4) * s, (ny + Math.random() * 0.8) * s, (nz + (Math.random() - 0.5) * 1.4) * s,
        0.18 + Math.random() * 0.2, color[0], color[1], color[2]);
    }
    for (let i = 0; i < 5; i++) {
      const s = 1 + Math.random() * 2;
      this.debris.emit(x + nx * 0.04, y + ny * 0.04, z + nz * 0.04,
        (nx + (Math.random() - 0.5)) * s, (ny + Math.random()) * s, (nz + (Math.random() - 0.5)) * s,
        0.35 + Math.random() * 0.3, dust[0], dust[1], dust[2]);
    }
    if (decal) {
      const d = this.decals[this.decalIdx];
      this.decalIdx = (this.decalIdx + 1) % this.decals.length;
      d.visible = true;
      d.position.set(x + nx * 0.012, y + ny * 0.012, z + nz * 0.012);
      this._n.set(nx, ny, nz);
      d.lookAt(this._q.set(x + nx, y + ny, z + nz));
      d.rotation.z = Math.random() * Math.PI;
      d.scale.setScalar(0.8 + Math.random() * 0.5);
    }
  }

  // Stylised hit puff in the victim's colour (no gore).
  hitBurst(x, y, z, color, head) {
    const c = new THREE.Color(color);
    const n = head ? 16 : 9;
    for (let i = 0; i < n; i++) {
      const s = 2 + Math.random() * 3;
      this.debris.emit(x, y, z, (Math.random() - 0.5) * s, Math.random() * s, (Math.random() - 0.5) * s, 0.35 + Math.random() * 0.25, c.r, c.g, c.b);
    }
    for (let i = 0; i < (head ? 10 : 4); i++) {
      const s = 3 + Math.random() * 4;
      this.sparks.emit(x, y, z, (Math.random() - 0.5) * s, Math.random() * s, (Math.random() - 0.5) * s, 0.2, 1, head ? 0.85 : 1, head ? 0.3 : 1);
    }
  }

  deathBurst(x, y, z, color) {
    const c = new THREE.Color(color);
    for (let i = 0; i < 26; i++) {
      const s = 2 + Math.random() * 5;
      this.debris.emit(x + (Math.random() - 0.5) * 0.6, y + 0.4 + Math.random() * 1.2, z + (Math.random() - 0.5) * 0.6,
        (Math.random() - 0.5) * s, Math.random() * s * 0.8, (Math.random() - 0.5) * s, 0.6 + Math.random() * 0.5, c.r, c.g, c.b);
    }
  }

  explosion(x, y, z) {
    for (let i = 0; i < 60; i++) {
      const s = 4 + Math.random() * 10;
      const a = Math.random() * Math.PI * 2, u = Math.random() * 0.9 + 0.1;
      this.sparks.emit(x, y + 0.2, z, Math.cos(a) * s * (1 - u * 0.5), u * s, Math.sin(a) * s * (1 - u * 0.5), 0.35 + Math.random() * 0.35, 1, 0.6 + Math.random() * 0.3, 0.2);
    }
    for (let i = 0; i < 40; i++) {
      const s = 1.5 + Math.random() * 4;
      const a = Math.random() * Math.PI * 2;
      const g = 0.25 + Math.random() * 0.2;
      this.debris.emit(x + (Math.random() - 0.5), y + 0.3 + Math.random(), z + (Math.random() - 0.5), Math.cos(a) * s, 1 + Math.random() * 4, Math.sin(a) * s, 0.8 + Math.random() * 0.8, g, g, g);
    }
    const b = this.blasts[this.blastIdx];
    this.blastIdx = (this.blastIdx + 1) % this.blasts.length;
    b.t = 0;
    b.flash.position.set(x, y + 0.6, z);
    b.ring.position.set(x, y + 0.08, z);
    b.flash.visible = b.ring.visible = true;
  }

  // Rocket motor: bright core sparks + grey smoke puffs left behind.
  trail(x, y, z) {
    const g = 0.55 + Math.random() * 0.2;
    this.smoke.emit(x + (Math.random() - 0.5) * 0.1, y + (Math.random() - 0.5) * 0.1, z + (Math.random() - 0.5) * 0.1,
      (Math.random() - 0.5) * 0.6, Math.random() * 0.4, (Math.random() - 0.5) * 0.6, 0.7 + Math.random() * 0.5, g, g, g * 1.02);
    this.sparks.emit(x, y, z, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 0.12, 1, 0.75, 0.3);
  }
  explosionSmoke(x, y, z) {
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 2.5;
      const g = 0.3 + Math.random() * 0.25;
      this.smoke.emit(x, y + 0.4, z, Math.cos(a) * s, 0.5 + Math.random() * 2, Math.sin(a) * s, 1.2 + Math.random() * 0.8, g, g, g);
    }
  }
  padBurst(x, y, z) {
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 2;
      this.sparks.emit(x + Math.cos(a) * 0.6, y + 0.1, z + Math.sin(a) * 0.6, Math.cos(a) * s, 4 + Math.random() * 6, Math.sin(a) * s, 0.5, 0.4, 0.95, 1);
    }
  }

  update(dt) {
    this.sparks.update(dt);
    this.debris.update(dt);
    this.smoke.update(dt);
    for (const b of this.blasts) {
      if (!b.flash.visible) continue;
      b.t += dt;
      const k = b.t / 0.45;
      if (k >= 1) { b.flash.visible = b.ring.visible = false; continue; }
      b.flash.scale.setScalar(2 + 7 * Math.sqrt(k));
      b.flash.material.opacity = 1 - k;
      b.ring.scale.setScalar(0.5 + 6.5 * Math.sqrt(k));
      b.ring.material.opacity = 0.7 * (1 - k);
    }
    for (const t of this.tracers) {
      if (!t.mesh.visible) continue;
      t.t += dt;
      if (t.t >= t.dur) { t.mesh.visible = false; continue; }
      const head = Math.min(t.dist, t.t * t.speed);
      const tail = Math.max(0, head - t.len);
      t.mesh.position.copy(t.from).addScaledVector(t.dir, head);
      t.mesh.scale.set(t.width, t.width, Math.max(0.01, head - tail));
      t.mesh.material.opacity = 0.9 * (1 - t.t / t.dur * 0.5);
    }
  }

  clear() {
    this.sparks.clear();
    this.debris.clear();
    this.smoke.clear();
    for (const t of this.tracers) t.mesh.visible = false;
    for (const d of this.decals) d.visible = false;
    for (const b of this.blasts) b.flash.visible = b.ring.visible = false;
  }
}
