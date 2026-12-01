// Procedural canvas textures: no downloads, crisp stylised surfaces.
import * as THREE from 'three';

function canvas(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

function noise(ctx, size, amount, alpha = 1) {
  // Always grain the full backing canvas (designs are drawn at 2x).
  size = ctx.canvas.width;
  amount *= 0.6;
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    d[i + 3] = d[i + 3] * alpha;
  }
  ctx.putImageData(img, 0, 0);
}

// Staggered block/brick pattern with per-block tone variation.
function blocks(ctx, s, base, rows, cols, stagger, mortar, grain) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, s, s);
  const rh = s / rows, cw = s / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * cw * stagger;
    for (let c = -1; c <= cols; c++) {
      const v = (Math.random() - 0.5) * 0.16;
      ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
      ctx.fillRect(c * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
    }
  }
  noise(ctx, s, grain);
  ctx.fillStyle = mortar;
  for (let r = 0; r <= rows; r++) ctx.fillRect(0, r * rh - 2, s, 4);
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * cw * stagger;
    for (let c = -1; c <= cols; c++) ctx.fillRect(c * cw + off - 2, r * rh, 4, rh);
  }
}

const painters = {
  // ---- CITADEL ----
  flagstone(ctx, s) { blocks(ctx, s, '#a39b8f', 3, 3, 0.5, 'rgba(60,52,44,0.5)', 20); },
  stone(ctx, s) { blocks(ctx, s, '#b7afa3', 3, 4, 0.5, 'rgba(70,62,52,0.55)', 20); },
  stoneDark(ctx, s) { blocks(ctx, s, '#6f675c', 2, 4, 0.5, 'rgba(25,22,18,0.6)', 20); },
  stoneStairs(ctx, s) {
    ctx.fillStyle = '#c9bea9'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 18);
    ctx.fillStyle = 'rgba(70,58,46,0.45)'; ctx.fillRect(0, 0, s, 5); ctx.fillRect(0, s - 5, s, 5);
  },
  plank(ctx, s) {
    ctx.fillStyle = '#8f6639'; ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 32) {
      const v = (Math.random() - 0.5) * 30;
      ctx.fillStyle = `rgb(${143 + v},${102 + v * 0.8},${57 + v * 0.5})`; ctx.fillRect(0, y + 2, s, 28);
      ctx.fillStyle = 'rgba(40,24,10,0.55)'; ctx.fillRect(0, y, s, 2);
      ctx.fillStyle = 'rgba(30,20,10,0.6)';
      const off = (y / 32) % 2 ? s / 2 : 0;
      ctx.fillRect(off, y, 2, 32);
      ctx.fillRect(off + 8, y + 8, 3, 3); ctx.fillRect(off + 8, y + 22, 3, 3);
    }
    ctx.strokeStyle = 'rgba(60,35,15,0.18)'; ctx.lineWidth = 1;
    for (let i = 0; i < 40; i++) { const y = Math.random() * s; ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(s / 3, y + 3, s / 2, y - 3, s, y + 1); ctx.stroke(); }
    noise(ctx, s, 14);
  },
  banner(ctx, s) {
    ctx.fillStyle = '#a3202a'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#e0b34a'; ctx.fillRect(0, 0, 14, s); ctx.fillRect(s - 14, 0, 14, s);
    ctx.save(); ctx.translate(s / 2, s / 2); ctx.rotate(Math.PI / 4);
    ctx.fillRect(-46, -46, 92, 92); ctx.fillStyle = '#a3202a'; ctx.fillRect(-30, -30, 60, 60);
    ctx.fillStyle = '#e0b34a'; ctx.fillRect(-12, -12, 24, 24); ctx.restore();
    noise(ctx, s, 10);
  },
  // ---- OUTPOST ----
  sand(ctx, s) {
    ctx.fillStyle = '#dcc08a'; ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(150,110,60,0.18)'; ctx.lineWidth = 3;
    for (let y = 10; y < s; y += 22) { ctx.beginPath(); ctx.moveTo(0, y); for (let x = 0; x <= s; x += 16) ctx.lineTo(x, y + Math.sin(x / 20 + y) * 4); ctx.stroke(); }
    noise(ctx, s, 22);
  },
  sandstone(ctx, s) { blocks(ctx, s, '#cfa36c', 4, 3, 0.35, 'rgba(110,70,30,0.45)', 18); },
  sandStairs(ctx, s) {
    ctx.fillStyle = '#d6b583'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 16);
    ctx.fillStyle = 'rgba(110,70,30,0.35)'; ctx.fillRect(0, 0, s, 5);
  },
  plaster(ctx, s) {
    ctx.fillStyle = '#eadcc1'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = `rgba(${150 + Math.random() * 40},${120 + Math.random() * 30},80,0.08)`;
      ctx.beginPath(); ctx.arc(Math.random() * s, Math.random() * s, 10 + Math.random() * 40, 0, Math.PI * 2); ctx.fill();
    }
    const g = ctx.createLinearGradient(0, s * 0.7, 0, s);
    g.addColorStop(0, 'rgba(120,85,45,0)'); g.addColorStop(1, 'rgba(120,85,45,0.35)');
    ctx.fillStyle = g; ctx.fillRect(0, s * 0.7, s, s * 0.3);
    noise(ctx, s, 14);
  },
  plasterTop(ctx, s) { ctx.fillStyle = '#d8c6a4'; ctx.fillRect(0, 0, s, s); noise(ctx, s, 18); },
  awning(ctx, s) {
    for (let x = 0; x < s; x += 32) { ctx.fillStyle = (x / 32) % 2 ? '#f1e4cc' : '#c8412f'; ctx.fillRect(x, 0, 32, s); }
    noise(ctx, s, 12);
  },
  palm(ctx, s) {
    ctx.fillStyle = '#3f7d33'; ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(25,60,20,0.6)'; ctx.lineWidth = 4;
    for (let i = 0; i < 18; i++) { const x = Math.random() * s; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 30, s); ctx.stroke(); }
    ctx.fillStyle = 'rgba(160,210,90,0.25)';
    for (let i = 0; i < 30; i++) ctx.fillRect(Math.random() * s, Math.random() * s, 18, 4);
    noise(ctx, s, 14);
  },
  palmTrunk(ctx, s) {
    ctx.fillStyle = '#8b6a45'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = 'rgba(50,32,15,0.45)';
    for (let y = 0; y < s; y += 20) ctx.fillRect(0, y, s, 5);
    noise(ctx, s, 18);
  },
  rust(ctx, s) {
    ctx.fillStyle = '#86492a'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(190,100,40,0.35)' : 'rgba(40,25,15,0.35)';
      ctx.beginPath(); ctx.arc(Math.random() * s, Math.random() * s, 6 + Math.random() * 26, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; for (let x = 0; x < s; x += 32) ctx.fillRect(x, 0, 4, s);
    noise(ctx, s, 22);
  },
  tire(ctx, s) {
    ctx.fillStyle = '#1e1f22'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#2c2d31'; for (let y = 0; y < s; y += 24) ctx.fillRect(0, y, s, 10);
  },
  // ---- SKYLINE ----
  facade(ctx, s) {
    ctx.fillStyle = '#23283a'; ctx.fillRect(0, 0, s, s);
    const cols = 4, rows = 4, cw = s / cols, rh = s / rows;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const lit = Math.random();
      ctx.fillStyle = lit < 0.38 ? '#ffd27a' : lit < 0.5 ? '#9fe8ff' : lit < 0.56 ? '#ff8ad0' : '#121522';
      ctx.fillRect(c * cw + 10, r * rh + 12, cw - 20, rh - 24);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(c * cw + 10, r * rh + rh / 2 - 1, cw - 20, 2);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.05)'; for (let r = 0; r < rows; r++) ctx.fillRect(0, r * rh, s, 4);
    noise(ctx, s, 8);
  },
  asphalt(ctx, s) {
    ctx.fillStyle = '#585c66'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 34);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, s - 3, s - 3);
  },
  glass(ctx, s) {
    ctx.fillStyle = '#2f5d7c'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = 'rgba(200,240,255,0.18)';
    for (let i = -s; i < s; i += 70) { ctx.beginPath(); ctx.moveTo(i, s); ctx.lineTo(i + 40, s); ctx.lineTo(i + 40 + s, 0); ctx.lineTo(i + s, 0); ctx.fill(); }
    ctx.strokeStyle = '#1a2a36'; ctx.lineWidth = 8; ctx.strokeRect(0, 0, s, s);
    ctx.beginPath(); ctx.moveTo(s / 2, 0); ctx.lineTo(s / 2, s); ctx.stroke();
  },
  neonPink(ctx, s) { ctx.fillStyle = '#ff3ea5'; ctx.fillRect(0, 0, s, s); },
  neonCyan(ctx, s) { ctx.fillStyle = '#2ef2ff'; ctx.fillRect(0, 0, s, s); },
  tank(ctx, s) {
    ctx.fillStyle = '#8f99a3'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; for (let y = 0; y < s; y += 42) ctx.fillRect(0, y, s, 6);
    ctx.fillStyle = 'rgba(120,60,30,0.25)'; for (let i = 0; i < 10; i++) ctx.fillRect(Math.random() * s, Math.random() * s, 4, 30);
    noise(ctx, s, 14);
  },
  street(ctx, s) {
    ctx.fillStyle = '#16181f'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 16);
    ctx.fillStyle = '#d9b23a'; for (let x = 0; x < s; x += 64) ctx.fillRect(x, s / 2 - 3, 36, 6);
  },
  helipad(ctx, s) {
    ctx.fillStyle = '#2d3138'; ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#f2c230'; ctx.lineWidth = 12;
    ctx.beginPath(); ctx.arc(s / 2, s / 2, s * 0.4, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(s * 0.33, s * 0.28, 22, s * 0.44); ctx.fillRect(s * 0.67 - 22, s * 0.28, 22, s * 0.44); ctx.fillRect(s * 0.33, s * 0.47, s * 0.34, 20);
  },
  billboard(ctx, s) {
    ctx.fillStyle = '#141726'; ctx.fillRect(0, 0, s, s);
    ctx.font = 'bold 120px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ff3ea5'; ctx.fillText('RIFT', s / 2, s / 2 + 6);
    ctx.fillStyle = '#2ef2ff'; ctx.fillRect(20, s - 40, s - 40, 10); ctx.fillRect(20, 30, s - 40, 10);
  },
  floor(ctx, s) {
    ctx.fillStyle = '#b9b2a4'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 14);
    ctx.strokeStyle = 'rgba(70,62,52,0.35)'; ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, s - 3, s - 3);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(s / 2, 0); ctx.lineTo(s / 2, s); ctx.moveTo(0, s / 2); ctx.lineTo(s, s / 2); ctx.stroke();
  },
  concrete(ctx, s) {
    ctx.fillStyle = '#d6d0c4'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 16);
    ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fillRect(0, s - 6, s, 6);
  },
  wall(ctx, s) {
    ctx.fillStyle = '#e7e1d3'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 12);
    ctx.fillStyle = '#5c6f73'; ctx.fillRect(0, 0, s, s * 0.32);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(0, s * 0.32, s, 3);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let x = 0; x < s; x += s / 4) ctx.fillRect(x, 0, 2, s);
  },
  outer(ctx, s) {
    ctx.fillStyle = '#3d4a52'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 10);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 4;
    for (let y = 0; y <= s; y += s / 2) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke(); }
    for (let x = 0; x <= s; x += s / 2) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, s); ctx.stroke(); }
    ctx.fillStyle = 'rgba(255,190,80,0.6)'; ctx.fillRect(0, s - 14, s, 6);
  },
  core(ctx, s) {
    ctx.fillStyle = '#2f8f8a'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 10);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, s - 20, s - 20);
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    for (let i = 0; i < 4; i++) ctx.fillRect(24 + i * 56, s / 2 - 3, 36, 6);
  },
  metal(ctx, s) {
    ctx.fillStyle = '#5d646b'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 14);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let y = 8; y < s; y += 32) for (let x = 8; x < s; x += 32) {
      ctx.save(); ctx.translate(x + 8, y + 8); ctx.rotate(((x + y) / 32) % 2 ? 0.8 : -0.8); ctx.fillRect(-9, -2, 18, 4); ctx.restore();
    }
  },
  trim(ctx, s) {
    ctx.fillStyle = '#2b2b2b'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#f2b51d';
    for (let i = -s; i < s * 2; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 32, 0); ctx.lineTo(i + 32 - s, s); ctx.lineTo(i - s, s); ctx.closePath(); ctx.fill();
    }
    noise(ctx, s, 18);
  },
  crate(ctx, s) {
    ctx.fillStyle = '#b07b45'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 22);
    ctx.fillStyle = 'rgba(60,35,15,0.35)';
    for (let y = 0; y < s; y += s / 5) ctx.fillRect(0, y, s, 3);
    ctx.strokeStyle = '#7a5129'; ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, s - 14, s - 14);
    ctx.beginPath(); ctx.moveTo(10, 10); ctx.lineTo(s - 10, s - 10); ctx.stroke();
  },
  catwalk(ctx, s) {
    ctx.fillStyle = '#4b5258'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#2c3135';
    for (let y = 4; y < s; y += 16) for (let x = 4; x < s; x += 16) ctx.fillRect(x, y, 10, 10);
  },
  rail(ctx, s) {
    ctx.fillStyle = '#f2b51d'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 12);
  },
  roof(ctx, s) {
    ctx.fillStyle = '#7d8187'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 14);
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    for (let x = 0; x < s; x += 32) ctx.fillRect(x, 0, 4, s);
  },
  stairs(ctx, s) {
    ctx.fillStyle = '#cfc8ba'; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 14);
  },
  container(ctx, s, color) {
    ctx.fillStyle = color; ctx.fillRect(0, 0, s, s);
    noise(ctx, s, 14);
    for (let x = 0; x < s; x += 16) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x, 0, 4, s);
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 6, 0, 3, s);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 0, s, 10); ctx.fillRect(0, s - 10, s, 10);
  },
  pad(ctx, s) {
    ctx.fillStyle = '#1a1f24'; ctx.fillRect(0, 0, s, s);
    const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
    g.addColorStop(0, '#9ff8ff'); g.addColorStop(0.5, '#1fc7d6'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#e8ffff'; ctx.lineWidth = 6;
    for (let r = 30; r < s / 2; r += 34) { ctx.beginPath(); ctx.arc(s / 2, s / 2, r, 0, Math.PI * 2); ctx.stroke(); }
  },
};

// Meters covered by one texture repeat.
export const TEX_SCALE = {
  floor: 4, concrete: 3, wall: 4.2, outer: 10, core: 3, metal: 1.5, trim: 1.2, crate: 1.3,
  catwalk: 1, rail: 1, roof: 3, stairs: 2, containerRed: 2.6, containerBlue: 2.6, containerYellow: 2.6,
  flagstone: 3, stone: 3.2, stoneDark: 6, stoneStairs: 2, plank: 2.4, banner: 1.4,
  sand: 4, sandstone: 3.5, sandStairs: 2, plaster: 3.5, plasterTop: 3, awning: 2, palm: 2, palmTrunk: 1.2, rust: 2.5, tire: 1,
  facade: 6, asphalt: 3, glass: 2.5, neonPink: 4, neonCyan: 4, tank: 2.2, street: 8, helipad: 7.5, billboard: 7.5,
};
// Self-lit materials: the texture doubles as the emissive map at this intensity.
export const EMISSIVE = { facade: 1.1, neonPink: 2.2, neonCyan: 2.2, billboard: 1.4 };

const cache = new Map();
export function getTexture(kind, maxAnisotropy = 8) {
  if (cache.has(kind)) return cache.get(kind);
  const [c, ctx] = canvas(512);
  ctx.scale(2, 2);
  if (kind === 'containerRed') painters.container(ctx, 256, '#c2412f');
  else if (kind === 'containerBlue') painters.container(ctx, 256, '#2d6fb0');
  else if (kind === 'containerYellow') painters.container(ctx, 256, '#e2a72a');
  else (painters[kind] || painters.concrete)(ctx, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  cache.set(kind, tex);
  return tex;
}

// Face texture for the blocky character heads.
export function faceTexture(skin = '#f1c7a0') {
  const key = `face:${skin}`;
  if (cache.has(key)) return cache.get(key);
  const [c, ctx] = canvas(64);
  ctx.fillStyle = skin; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#1b1b22';
  ctx.fillRect(16, 22, 9, 11); ctx.fillRect(39, 22, 9, 11);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(18, 24, 3, 3); ctx.fillRect(41, 24, 3, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(24, 44, 16, 4);
  ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, 60, 64, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}
