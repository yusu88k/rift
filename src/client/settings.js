// Persistent per-browser settings (localStorage, guarded).
const KEY = 'rift.settings.v2';
const QUALITY_VERSION = 2; // bump to re-apply the default graphics preset once

export const DEFAULTS = Object.freeze({
  name: '',
  primary: 'rifle',
  sensitivity: 1.0,     // multiplier on 0.0022 rad per pixel
  adsSensitivity: 0.85,
  fov: 95,
  volume: 0.7,
  music: 0.5,
  quality: 'high',
  qv: 2,
  showFps: true,
  invertY: false,
  crosshairColor: '#ffffff',
  botSkill: 'normal',
  botCount: 5,
  map: 'rotation',
  aimAssist: true,
  aimAssistStrength: 0.6,
});

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = { ...DEFAULTS, ...JSON.parse(raw) };
      if ((v.qv || 0) < QUALITY_VERSION) { v.quality = DEFAULTS.quality; v.qv = QUALITY_VERSION; }
      return v;
    }
  } catch { /* private mode etc. */ }
  return { ...DEFAULTS };
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
