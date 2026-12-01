// Renderer, world scene, lighting and the separate viewmodel scene.
import * as THREE from 'three';

export const QUALITY = {
  low: { pixelRatio: 0.75, shadows: false, shadowSize: 1024, antialias: false, anisotropy: 2 },
  medium: { pixelRatio: 1, shadows: true, shadowSize: 2048, antialias: true, anisotropy: 8 },
  high: { pixelRatio: 1.35, shadows: true, shadowSize: 4096, antialias: true, anisotropy: 16 },
};

// Per-map lighting moods. sun: direction the light comes FROM (normalised later).
export const THEMES = {
  day: {
    sky: [0x4f8fdc, 0xb3d4f2, 0xf3dcc0], fog: [0xcfdcea, 70, 230], hemi: [0xcfe6ff, 0x8a7a66, 1.15],
    sun: [0xfff1dc, 2.4, [36, 64, 28]], clouds: 0xffffff, cloudGlow: 0xb8c8dc, exposure: 1.05,
  },
  sunset: {
    sky: [0x2d3f86, 0xf09a6a, 0xffd3a1], fog: [0xe2a982, 60, 210], hemi: [0xffd9bd, 0x6b4a3c, 1.0],
    sun: [0xffb47a, 2.6, [62, 30, 22]], clouds: 0xffd0b0, cloudGlow: 0xe08a6a, exposure: 1.0,
  },
  desert: {
    sky: [0x3c86de, 0xcde2f2, 0xf2dcae], fog: [0xead9b8, 75, 240], hemi: [0xfff0d6, 0xb08a5a, 1.2],
    sun: [0xfff0d0, 2.9, [-30, 70, 20]], clouds: 0xffffff, cloudGlow: 0xd8d0c0, exposure: 1.0,
  },
  night: {
    sky: [0x060a1c, 0x281f4f, 0x6a3f7a], fog: [0x2a2446, 50, 175], hemi: [0x9aaae0, 0x4a3f65, 1.4],
    sun: [0xb4c8ff, 1.6, [-30, 60, -40]], clouds: 0x3a3560, cloudGlow: 0x2a2850, exposure: 1.1, stars: true,
  },
};

function makeStars() {
  const n = 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2;
    const y = Math.abs(u) * 0.85 + 0.15, r = Math.sqrt(1 - y * y);
    pos[i * 3] = Math.cos(a) * r * 380; pos[i * 3 + 1] = y * 380; pos[i * 3 + 2] = Math.sin(a) * r * 380;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false }));
  pts.frustumCulled = false;
  pts.renderOrder = -1;
  return pts;
}

function makeSky() {
  const geo = new THREE.SphereGeometry(400, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x4f8fdc) },
      mid: { value: new THREE.Color(0xb3d4f2) },
      bottom: { value: new THREE.Color(0xf3dcc0) },
      sunDir: { value: new THREE.Vector3(0.45, 0.8, 0.35).normalize() },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sunDir; varying vec3 vDir;
      void main(){
        float h = vDir.y;
        vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : mix(mid, bottom, smoothstep(0.0, -0.25, h));
        c = mix(c, bottom, (1.0 - smoothstep(0.0, 0.12, abs(h))) * 0.55);
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        c += vec3(1.0, 0.85, 0.6) * (pow(s, 600.0) * 3.0 + pow(s, 12.0) * 0.18);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return sky;
}

function makeClouds() {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xb8c8dc, emissiveIntensity: 0.45, fog: false });
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const rand = (a, b) => a + Math.random() * (b - a);
  for (let i = 0; i < 26; i++) {
    const c = new THREE.Group();
    const n = 3 + Math.floor(Math.random() * 4);
    for (let j = 0; j < n; j++) {
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(rand(14, 34), rand(4, 8), rand(10, 22));
      m.position.set(rand(-18, 18), rand(-2, 3), rand(-10, 10));
      c.add(m);
    }
    const a = Math.random() * Math.PI * 2, r = rand(130, 260);
    c.position.set(Math.cos(a) * r, rand(70, 120), Math.sin(a) * r);
    group.add(c);
  }
  return group;
}

export function createRenderContext(container, quality = 'medium') {
  const q = QUALITY[quality] || QUALITY.medium;
  const renderer = new THREE.WebGLRenderer({ antialias: q.antialias, powerPreference: 'high-performance', stencil: false });
  const basePixelRatio = Math.min(1.75, Math.min(window.devicePixelRatio || 1, 2) * q.pixelRatio);
  renderer.setPixelRatio(basePixelRatio);
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = q.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.autoClear = false;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xcfdcea, 70, 230);
  const sky = makeSky();
  const clouds = makeClouds();
  const stars = makeStars();
  stars.visible = false;
  scene.add(sky, clouds, stars);

  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x8a7a66, 1.15);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  sun.position.set(36, 64, 28);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = q.shadows;
  sun.shadow.mapSize.set(q.shadowSize, q.shadowSize);
  const sc = sun.shadow.camera;
  sc.left = -62; sc.right = 62; sc.top = 62; sc.bottom = -62; sc.near = 10; sc.far = 170;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(90, container.clientWidth / container.clientHeight, 0.05, 900);
  scene.add(camera);

  // Viewmodel renders in its own pass so the gun never clips into walls.
  const vmScene = new THREE.Scene();
  const vmCamera = new THREE.PerspectiveCamera(66, camera.aspect, 0.01, 10);
  vmScene.add(new THREE.HemisphereLight(0xdfeeff, 0x6a5a4a, 1.6));
  const vmSun = new THREE.DirectionalLight(0xfff1dc, 1.8);
  vmSun.position.set(0.6, 1, 0.4);
  vmScene.add(vmSun);
  vmScene.add(vmCamera);

  const ctx = { renderer, scene, camera, vmScene, vmCamera, sun, quality: q, basePixelRatio, theme: null };
  ctx.setTheme = name => {
    const t = THEMES[name] || THEMES.day;
    if (ctx.theme === t) return;
    ctx.theme = t;
    const u = sky.material.uniforms;
    u.top.value.set(t.sky[0]); u.mid.value.set(t.sky[1]); u.bottom.value.set(t.sky[2]);
    const d = new THREE.Vector3(...t.sun[2]).normalize();
    u.sunDir.value.copy(d);
    scene.fog.color.set(t.fog[0]); scene.fog.near = t.fog[1]; scene.fog.far = t.fog[2];
    hemi.color.set(t.hemi[0]); hemi.groundColor.set(t.hemi[1]); hemi.intensity = t.hemi[2];
    sun.color.set(t.sun[0]); sun.intensity = t.sun[1];
    sun.position.copy(d).multiplyScalar(75);
    const cm = clouds.children[0]?.children[0]?.material;
    if (cm) { cm.color.set(t.clouds); cm.emissive.set(t.cloudGlow); }
    stars.visible = !!t.stars;
    renderer.toneMappingExposure = t.exposure;
  };
  ctx.setTheme('day');
  ctx.resize = () => {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = vmCamera.aspect = w / h;
    camera.updateProjectionMatrix();
    vmCamera.updateProjectionMatrix();
  };
  ctx.render = () => {
    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(vmScene, vmCamera);
  };
  ctx.dispose = () => {
    window.removeEventListener('resize', ctx.resize);
    renderer.dispose();
    renderer.domElement.remove();
  };
  window.addEventListener('resize', ctx.resize);
  return ctx;
}
