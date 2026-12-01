// Boot: lobby, settings, profile, session lifecycle.
// Self-hosted fonts: no third-party requests (works offline and on game portals).
import '@fontsource/chakra-petch/500.css';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import { createRenderContext } from './render/scene.js';
import { buildMapView, animateMapView } from './render/map-view.js';
import { renderWeaponIcons } from './render/icons.js';
import { getMap, MAP_ROTATION, MAPS } from '../shared/maps.js';
import { WEAPONS, PRIMARY_IDS } from '../shared/weapons.js';
import { ROCKET } from '../shared/rocket.js';
import { MODES } from '../shared/room.js';
import { loadSettings, saveSettings } from './settings.js';
import { Profile, CAMOS, xpForLevel } from './profile.js';
import { OUTFITS, HATS } from '../shared/cosmetics.js';
import { HeroPreview } from './render/hero.js';
import { Input } from './input.js';
import { Hud } from './ui/hud.js';
import { GameSession } from './game.js';
import { LocalTransport, OnlineTransport, serverAvailable } from './net.js';
import { audio } from './audio.js';
import { TouchControls, isTouchDevice } from './touch.js';
import { Music } from './music.js';
import { Account } from './account.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const settings = loadSettings();
if (!MODES[settings.mode]) settings.mode = 'ffa';
const TOUCH = isTouchDevice();
// Phones: lighter default graphics and aim assist on (set once).
if (TOUCH && !settings.touchDefaults) { settings.touchDefaults = true; settings.quality = 'medium'; settings.aimAssist = true; settings.aimAssistStrength = 0.8; saveSettings(settings); }
if (TOUCH) document.body.classList.add('touch');
const profile = new Profile();
const SERVER_URL = import.meta.env.VITE_MULTIPLAYER_URL || '';
// `npm run build:web`: static portal build (itch.io, GitHub Pages…): never
// probes for a server, offline bots only.
const OFFLINE_BUILD = import.meta.env.MODE === 'web';
// Online account (not in the serverless portal build).
const account = OFFLINE_BUILD ? null : new Account(profile, SERVER_URL);
if (OFFLINE_BUILD) document.body.classList.add('offline-build');

let session = null;
let shownMapId = null;   // map currently drawn (must equal session.map.id in a match)
let rc = createRenderContext($('viewport'), settings.quality);
const mapViews = new Map();
let mapView = null;
function showMap(id) {
  if (!mapViews.has(id)) mapViews.set(id, buildMapView(getMap(id), { maxAnisotropy: rc.quality.anisotropy, shadows: rc.quality.shadows }));
  const v = mapViews.get(id);
  shownMapId = id;
  if (mapView !== v) {
    if (mapView) rc.scene.remove(mapView);
    rc.scene.add(v); mapView = v;
    if (session) music.play('match', getMap(id).theme || 'day');
  }
  rc.setTheme(getMap(id).theme || 'day');
  return v;
}
const menuMap = () => (settings.map === 'rotation' ? MAP_ROTATION[Math.floor(performance.now() / 25000) % MAP_ROTATION.length] : settings.map);
showMap(menuMap());
const hud = new Hud();
hud.setCrosshairColor(settings.crosshairColor);
const input = new Input(rc.renderer.domElement);
input.touchMode = TOUCH;
const touch = TOUCH ? new TouchControls(input, { onMenu: () => input.unlock() }) : null;
let serverInfo = null;
let last = performance.now();

// ------------------------------------------------------------ helpers
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function setError(msg) { $('menu-error').textContent = msg || ''; }
function loading(show, text = 'Yükleniyor…') { $('loading').classList.toggle('hidden', !show); $('loading-text').textContent = text; }
function playerName() {
  const n = $('name-input').value.trim();
  return n || settings.name || `Oyuncu${Math.floor(Math.random() * 900 + 100)}`;
}

// ------------------------------------------------------------ profile card
function renderProfile() {
  const d = profile.data;
  $('pc-level').textContent = `SV ${d.level}`;
  $('pc-xp').style.width = `${Math.round(profile.progress * 100)}%`;
  $('pc-xptext').textContent = `${d.xp} / ${xpForLevel(d.level)} XP`;
  $('pc-stats').innerHTML = [
    ['KILL', d.kills], ['K/Ö', profile.kd.toFixed(2)], ['KAFA', d.headshots], ['ZAFER', d.wins],
  ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('tut-badge').textContent = d.tutorialDone ? '' : 'YENİ';
  $('pc-coins').textContent = String(d.coins);
  const camo = profile.camo;
  $('avatar').style.background = camo.accent !== null ? `#${camo.accent.toString(16).padStart(6, '0')}` : 'var(--accent)';
}
let onProfileUi = null; // set once the locker UI exists
profile.onChange(() => { renderProfile(); onProfileUi?.(); });
renderProfile();
$('name-input').value = settings.name;
$('name-input').addEventListener('change', () => { settings.name = $('name-input').value.trim(); saveSettings(settings); });

// ------------------------------------------------------------ tabs
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.lobby-main .tab').forEach(t => t.classList.toggle('hidden', t.dataset.tab !== b.dataset.tab));
  if (b.dataset.tab === 'rooms') refreshRooms();
  if (b.dataset.tab === 'arsenal') renderLoadout($('loadout'), true);
  audio.ui();
}));

// ------------------------------------------------------------ modes
const MODE_INFO = {
  ffa: { glyph: 'FFA', text: 'Herkes herkese karşı. 30 kill ya da 8 dakika. Saf nişan ve hareket.' },
  tdm: { glyph: 'TDM', text: 'Kırmızı vs mavi. Takım arkadaşların duvar arkasından görünür. 60 takım kill.' },
  gungame: { glyph: 'GG', text: 'Her kill’de silahın değişir. Bıçakla son kill’i alan kazanır. Bıçaklanan seviye kaybeder.' },
  koth: { glyph: 'KOTH', text: 'Takımlar bölgeyi tutar: tek başına tutan takım saniyede 1 puan alır. Bölge her dakika yer değiştirir. 150 puan.' },
};
function renderModes() {
  $('mode-cards').innerHTML = Object.values(MODES).map(m => `<button type="button" class="mode-card ${settings.mode === m.id ? 'on' : ''}" data-mode="${m.id}" data-glyph="${MODE_INFO[m.id].glyph}" aria-pressed="${settings.mode === m.id}">
    <small>${m.teams ? '2 TAKIM' : 'TEK'}</small><b>${m.name}</b><p>${MODE_INFO[m.id].text}</p></button>`).join('');
  $('menu-foot').textContent = `${Object.values(MAPS).map(m => m.name).join(' · ')} · ${MODES[settings.mode].name}`;
}
$('mode-cards').addEventListener('click', e => {
  const b = e.target.closest('[data-mode]');
  if (!b) return;
  settings.mode = b.dataset.mode;
  saveSettings(settings);
  renderModes();
  probeServer();
  audio.ui();
});
renderModes();

function renderMapPick() {
  const opts = [['rotation', 'DÖNGÜ'], ...Object.values(MAPS).map(m => [m.id, m.name])];
  $('map-pick').innerHTML = opts.map(([id, label]) => `<button type="button" data-map="${id}" class="${settings.map === id ? 'on' : ''}" aria-pressed="${settings.map === id}">${label}</button>`).join('');
}
$('map-pick').addEventListener('click', e => {
  const b = e.target.closest('button[data-map]');
  if (!b) return;
  settings.map = b.dataset.map;
  saveSettings(settings);
  renderMapPick();
  audio.ui();
});
renderMapPick();

// ------------------------------------------------------------ arsenal
let icons = null;
let iconsCamo = undefined;
function weaponStats(w) {
  // Burst: rounds per full cycle; rockets: blast damage; melee: no magazine.
  const cycle = w.burst ? (w.burst - 1) * w.burstInterval + w.fireInterval : w.fireInterval;
  const rpm = Math.round((60 / cycle) * (w.burst || 1));
  const dmg = w.kind === 'projectile' ? ROCKET.maxDamage : w.damage * w.pellets;
  const melee = w.kind === 'melee';
  return [
    ['Hasar', Math.min(1, dmg / 110), w.kind === 'projectile' ? `${dmg} alan` : String(Math.round(dmg))],
    ['Atış/dk', Math.min(1, rpm / 950), String(rpm)],
    ['Şarjör', melee ? 1 : Math.min(1, w.mag / 34), melee ? '∞' : String(w.mag)],
    ['Menzil', Math.min(1, w.falloffEnd / 120), w.falloffEnd > 300 ? '∞' : `${w.falloffEnd}m`],
    ['Kafa', Math.min(1, (w.headMul - 1) / 1.5), `×${w.headMul}`],
    ['Hareket', Math.min(1, (w.moveMul - 0.85) / 0.25), `${Math.round(w.moveMul * 100)}%`],
  ];
}
function renderLoadout(el, withIcons = false) {
  const accent = profile.camo.accent;
  if (withIcons && (iconsCamo !== accent || !icons)) {
    try { icons = renderWeaponIcons(PRIMARY_IDS, accent); iconsCamo = accent; } catch { icons = null; }
  }
  const rich = el.id === 'loadout';
  el.innerHTML = PRIMARY_IDS.map(id => {
    const w = WEAPONS[id];
    const on = settings.primary === id;
    if (!rich) return `<button type="button" data-id="${id}" class="${on ? 'on' : ''}" aria-pressed="${on}"><b>${w.name}</b><small>${w.label}</small></button>`;
    const stats = weaponStats(w).map(([k, v, t]) => `<div class="wc-stat"><span>${k}</span><i style="--v:${Math.round(v * 100)}%"></i><em>${t}</em></div>`).join('');
    return `<button type="button" data-id="${id}" class="weapon-card ${on ? 'on' : ''}" aria-pressed="${on}">
      <div class="wc-head"><b>${w.name}</b><small>${w.label}</small></div>
      ${icons?.[id] ? `<img alt="${w.name}" src="${icons[id]}" />` : '<div style="height:96px"></div>'}
      <div class="wc-stats">${stats}</div></button>`;
  }).join('');
}
function choosePrimary(id) {
  settings.primary = id;
  saveSettings(settings);
  renderLoadout($('loadout'));
  renderLoadout($('pause-loadout'));
  session?.setPrimary(id);
  updateHero();
  audio.ui();
}
for (const el of [$('loadout'), $('pause-loadout')]) {
  el.addEventListener('click', e => {
    const b = e.target.closest('button[data-id]');
    if (b) choosePrimary(b.dataset.id);
  });
}
renderLoadout($('loadout'));
renderLoadout($('pause-loadout'));

// ------------------------------------------------------------ locker + hero preview
// Standard-outfit colours (also the colour other players see in FFA).
const PLAYER_SWATCHES = ['#ff5a4e', '#ffb02e', '#3ecf6e', '#2ea8ff', '#9b6bff', '#ff5fb4', '#16d2c4', '#f2f2f2', '#ffd84a', '#8bd14f'];
if (!PLAYER_SWATCHES.includes(settings.color)) settings.color = PLAYER_SWATCHES[0];
const hex = n => `#${n.toString(16).padStart(6, '0')}`;
let lockerCat = 'outfit';
let tryOn = null;     // { kind, id } previewed but not owned
let hero = null;
try { hero = new HeroPreview($('hero-canvas')); } catch { hero = null; } // no WebGL: lobby still works

function heroLook() {
  const cos = profile.cos;
  let camo = profile.camo.accent;
  if (tryOn?.kind === 'outfit') cos[0] = OUTFITS.findIndex(o => o.id === tryOn.id);
  if (tryOn?.kind === 'hat') cos[1] = HATS.findIndex(h => h.id === tryOn.id);
  if (tryOn?.kind === 'camo') camo = CAMOS.find(c => c.id === tryOn.id)?.accent ?? null;
  return { color: settings.color, cos, weapon: settings.primary, camo };
}
function updateHero() {
  const look = heroLook();
  hero?.setLook(look);
  $('hero-name').textContent = $('name-input').value.trim() || settings.name || 'Oyuncu';
  $('hero-look').textContent = `${OUTFITS[look.cos[0]].name} · ${HATS[look.cos[1]].name}`;
  $('hero-weapon').textContent = `${WEAPONS[settings.primary].name} · ${WEAPONS[settings.primary].label}`;
}

function itemCard(kind, it) {
  const owned = profile.owns(kind, it.id);
  const on = kind === 'camo' ? profile.camo.id === it.id : profile.data[kind] === it.id;
  const trying = tryOn?.kind === kind && tryOn.id === it.id;
  let chips = '';
  if (kind === 'outfit') chips = [it.suit ?? parseInt(settings.color.slice(1), 16), it.vest, it.pants, it.accent ?? it.vest].map(c => `<i style="background:${hex(c)}"></i>`).join('');
  else if (kind === 'camo') chips = `<i style="background:${it.accent === null ? 'var(--accent)' : hex(it.accent)}"></i>`;
  else chips = `<i class="hat-glyph">${it.id === 'auto' ? '✂' : it.id === 'crown' ? '♛' : '◆'}</i>`;
  const tag = on ? 'GİYİLİ' : owned ? 'SAHİP' : it.price ? `₵ ${it.price}` : `SV ${it.level}`;
  return `<button type="button" class="item ${on ? 'on' : ''} ${owned ? 'owned' : 'locked'} ${trying ? 'trying' : ''}" data-kind="${kind}" data-id="${it.id}">
    <span class="chips">${chips}</span><b>${esc(it.name)}</b><em>${tag}</em></button>`;
}
function renderLocker() {
  document.querySelectorAll('#locker-cats [data-cat]').forEach(b => b.classList.toggle('on', b.dataset.cat === lockerCat));
  const grid = $('locker-grid');
  if (lockerCat === 'color') {
    grid.innerHTML = PLAYER_SWATCHES.map(c => `<button type="button" class="item swatch ${settings.color === c ? 'on' : ''}" data-color="${c}"><span class="chips"><i style="background:${c}"></i></span><b>${c.toUpperCase()}</b><em>${settings.color === c ? 'SEÇİLİ' : 'ÜCRETSİZ'}</em></button>`).join('');
    $('locker-msg').textContent = '"Standart" kostümün ve Herkes Tek modunda isminin rengi.';
  } else {
    const list = { outfit: OUTFITS, hat: HATS, camo: CAMOS }[lockerCat];
    grid.innerHTML = list.map(it => itemCard(lockerCat, it)).join('');
  }
  const buy = $('locker-buy');
  if (tryOn && profile.buyable(tryOn.kind, tryOn.id)) {
    const it = profile.item(tryOn.kind, tryOn.id);
    const can = profile.data.coins >= it.price;
    buy.classList.remove('hidden');
    buy.disabled = !can;
    buy.textContent = can ? `SATIN AL · ₵ ${it.price}` : `₵ ${it.price - profile.data.coins} EKSİK`;
    $('locker-msg').textContent = `${it.name} deneniyor.`;
  } else {
    buy.classList.add('hidden');
    if (lockerCat !== 'color' && !tryOn) $('locker-msg').textContent = 'Bir eşyaya tıkla: karakterinde dene. Kredi maçlarda kazanılır.';
  }
  $('pc-coins').textContent = String(profile.data.coins);
}
$('locker-cats').addEventListener('click', e => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  lockerCat = b.dataset.cat; tryOn = null;
  renderLocker(); updateHero(); audio.ui();
});
$('locker-grid').addEventListener('click', e => {
  const sw = e.target.closest('[data-color]');
  if (sw) { settings.color = sw.dataset.color; saveSettings(settings); renderLocker(); updateHero(); audio.ui(); return; }
  const b = e.target.closest('[data-kind]');
  if (!b) return;
  const { kind, id } = b.dataset;
  if (profile.owns(kind, id)) { tryOn = null; profile.equip(kind, id); }
  else if (profile.item(kind, id)?.level && !profile.item(kind, id)?.price) { tryOn = { kind, id }; $('locker-msg').textContent = `Seviye ${profile.item(kind, id).level}'de açılır.`; }
  else tryOn = { kind, id };
  renderLocker(); updateHero(); audio.ui();
  if (kind === 'camo') renderLoadout($('loadout'), true);
});
$('locker-buy').addEventListener('click', () => {
  if (!tryOn) return;
  if (profile.buy(tryOn.kind, tryOn.id)) {
    profile.equip(tryOn.kind, tryOn.id);
    toast(`${profile.item(tryOn.kind, tryOn.id).name} artık senin!`);
    audio.kill(3);
    tryOn = null;
    account?.sync();
  }
  renderLocker(); updateHero();
});
renderLocker();
updateHero();
onProfileUi = () => { renderLocker(); updateHero(); };
$('name-input').addEventListener('input', updateHero);

// ------------------------------------------------------------ settings modal
const S = {
  sens: ['sensitivity', v => Number(v), v => v.toFixed(2)],
  adssens: ['adsSensitivity', v => Number(v), v => v.toFixed(2)],
  fov: ['fov', v => Number(v), v => `${v}°`],
  vol: ['volume', v => Number(v), v => `${Math.round(v * 100)}%`],
  music: ['music', v => Number(v), v => `${Math.round(v * 100)}%`],
  bots: ['botCount', v => Number(v), v => String(v)],
  assistpow: ['aimAssistStrength', v => Number(v), v => `${Math.round(v * 100)}%`],
};
function syncSettingsUI() {
  for (const [k, [key, , fmt]] of Object.entries(S)) {
    $(`s-${k}`).value = settings[key];
    $(`o-${k}`).textContent = fmt(settings[key]);
  }
  $('s-quality').value = settings.quality;
  $('s-skill').value = settings.botSkill;
  $('s-xcolor').value = settings.crosshairColor;
  $('s-fps').checked = settings.showFps;
  $('s-assist').checked = settings.aimAssist;
  $('s-invert').checked = settings.invertY;
  $('bot-sum').textContent = `${settings.botCount} bot · ${({ easy: 'kolay', normal: 'normal', hard: 'zor' })[settings.botSkill]} · ${MODES[settings.mode].short}`;
}
for (const [k, [key, parse, fmt]] of Object.entries(S)) {
  $(`s-${k}`).addEventListener('input', e => {
    settings[key] = parse(e.target.value);
    $(`o-${k}`).textContent = fmt(settings[key]);
    if (key === 'volume') audio.setVolume(settings.volume);
    if (key === 'music') music.setVolume(settings.music);
    saveSettings(settings);
    syncSettingsUI();
  });
}
$('s-quality').addEventListener('change', e => { settings.quality = e.target.value; saveSettings(settings); if (!session) rebuildRenderer(); });
$('s-skill').addEventListener('change', e => { settings.botSkill = e.target.value; saveSettings(settings); syncSettingsUI(); });
$('s-xcolor').addEventListener('input', e => { settings.crosshairColor = e.target.value; hud.setCrosshairColor(e.target.value); saveSettings(settings); });
$('s-fps').addEventListener('change', e => { settings.showFps = e.target.checked; saveSettings(settings); });
$('s-assist').addEventListener('change', e => { settings.aimAssist = e.target.checked; saveSettings(settings); });
$('s-invert').addEventListener('change', e => { settings.invertY = e.target.checked; saveSettings(settings); });
syncSettingsUI();
audio.setVolume(settings.volume);

// Music: browsers only allow audio after a user gesture, so the lobby track
// starts on the first click/key/touch.
const music = new Music(audio);
music.setVolume(settings.music ?? 0.5);
function unlockAudio() {
  // init() creates the context synchronously; sample decoding continues in
  // the background (procedural music does not need it).
  audio.init();
  audio.resume();
  music.setVolume(settings.music ?? 0.5);
  music.play(session ? 'match' : 'menu', session ? getMap(session.map.id).theme || 'day' : 'day');
}
for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlockAudio, { once: true, capture: true });

function openModal(id) { $(id).classList.remove('hidden'); }
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('.modal').classList.add('hidden')));
$('btn-settings').addEventListener('click', () => openModal('settings'));

// ------------------------------------------------------------ account modal
let accMode = 'login';
function renderAccount() {
  const on = !!account?.loggedIn;
  $('btn-account').classList.toggle('hidden', !account);
  $('btn-account').classList.toggle('on', on);
  $('acc-state').textContent = on ? `● ${account.name}` : 'Misafir';
  $('acc-action').textContent = on ? 'Hesap' : 'Giriş yap';
  $('acc-form').classList.toggle('hidden', on);
  $('acc-mode').classList.toggle('hidden', on);
  $('acc-logged').classList.toggle('hidden', !on);
  $('acc-user').textContent = account?.name || '';
  $('acc-submit').textContent = accMode === 'login' ? 'GİRİŞ' : 'KAYIT OL';
  $('acc-pass').autocomplete = accMode === 'login' ? 'current-password' : 'new-password';
  document.querySelectorAll('#acc-mode [data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === accMode));
  if (on) { $('name-input').value = account.name; settings.name = account.name; saveSettings(settings); updateHero(); }
}
if (account) {
  account.onChange = renderAccount;
  account.onRejected = msg => toast(msg || 'Profil sunucuyla eşitlendi', 4000);
  account.restore();
}
$('btn-account').addEventListener('click', () => { $('acc-error').textContent = ''; renderAccount(); openModal('account'); if (!account?.loggedIn) $('acc-name').focus(); });
$('acc-mode').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) { accMode = b.dataset.m; $('acc-error').textContent = ''; renderAccount(); } });
for (const id of ['acc-close', 'acc-close2']) $(id).addEventListener('click', () => $('account').classList.add('hidden'));
$('acc-form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('acc-name').value.trim(), pass = $('acc-pass').value;
  $('acc-error').textContent = '';
  $('acc-submit').disabled = true;
  try {
    if (accMode === 'login') await account.login(name, pass); else await account.register(name, pass);
    $('acc-pass').value = '';
    $('account').classList.add('hidden');
    toast(accMode === 'login' ? `Hoş geldin, ${account.name}!` : `Hesap açıldı: ${account.name}. İlerlemen artık kayıtlı.`, 3500);
  } catch (err) {
    $('acc-error').textContent = err.message;
  } finally {
    $('acc-submit').disabled = false;
  }
});
$('acc-logout').addEventListener('click', async () => { await account?.logout(); $('account').classList.add('hidden'); toast('Çıkış yapıldı. Misafir olarak devam ediyorsun.'); });
renderAccount();
$('btn-controls').addEventListener('click', () => openModal('controls'));
$('btn-pause-settings').addEventListener('click', () => openModal('settings'));

function rebuildRenderer() {
  input.dispose();
  rc.dispose();
  mapViews.clear();
  mapView = null;
  rc = createRenderContext($('viewport'), settings.quality);
  showMap(menuMap());
  input.el = rc.renderer.domElement;
  input._bind();
}

// ------------------------------------------------------------ server + rooms
async function probeServer() {
  serverInfo = OFFLINE_BUILD ? null : await serverAvailable(SERVER_URL);
  const sub = $('quick-sub');
  const mode = MODES[settings.mode].name;
  if (serverInfo) sub.textContent = `Çevrimiçi · ${mode} · ${serverInfo.players ?? 0} oyuncu`;
  else sub.textContent = OFFLINE_BUILD ? `${mode} · botlarla anında başla` : `Sunucu yok · ${mode} botlarla başlar`;
  $('btn-create').disabled = !serverInfo;
  $('btn-join').disabled = !serverInfo;
  $('rooms-count').textContent = serverInfo?.rooms ? String(serverInfo.rooms) : '';
}
probeServer();

async function refreshRooms() {
  const el = $('room-list');
  if (!serverInfo) { el.innerHTML = '<div class="room-empty">Sunucuya bağlı değilsin. Botlarla çevrimdışı oynayabilirsin.</div>'; return; }
  try {
    const res = await fetch(`${SERVER_URL}/rooms`);
    const rooms = await res.json();
    if (!rooms.length) { el.innerHTML = '<div class="room-empty">Henüz oda yok. "Hemen oyna" ile bir tane başlat ya da özel oda aç.</div>'; return; }
    el.innerHTML = rooms.map(r => `<div class="room-row">
      <b>${esc(MODES[r.mode]?.name || r.mode)}</b>
      <span>${esc(MAPS[r.map]?.name || r.map)} <span class="muted">${r.public ? 'açık' : 'özel · ' + esc(r.code)}</span></span>
      <span>${r.humans} oyuncu <span class="muted">+${r.bots} bot</span></span>
      <span class="muted">${r.state === 'ended' ? 'bitiyor' : Math.floor(r.timeLeft / 60) + ' dk kaldı'}</span>
      <button class="btn small" data-join="${r.public ? 'public' : esc(r.code)}" data-mode="${esc(r.mode)}" ${r.humans >= r.max ? 'disabled' : ''}>KATIL</button></div>`).join('');
  } catch { el.innerHTML = '<div class="room-empty">Oda listesi alınamadı.</div>'; }
}
$('btn-refresh').addEventListener('click', refreshRooms);
$('room-list').addEventListener('click', e => {
  const b = e.target.closest('[data-join]');
  if (!b) return;
  if (b.dataset.join === 'public') { settings.mode = b.dataset.mode; saveSettings(settings); renderModes(); startSession('online'); }
  else startSession('online', { room: b.dataset.join });
});
setInterval(() => { if (!session && !$('menu').classList.contains('hidden') && !document.querySelector('[data-tab="rooms"].tab').classList.contains('hidden')) refreshRooms(); }, 5000);

// Portrait phones: ask to rotate (the game needs landscape).
function checkOrientation() {
  $('rotate-hint')?.classList.toggle('hidden', !(TOUCH && session && window.innerHeight > window.innerWidth));
}
window.addEventListener('resize', checkOrientation);

// ------------------------------------------------------------ sessions
async function startSession(kind, opts = {}) {
  if (session) return;
  setError('');
  await audio.init();
  audio.resume();
  settings.name = playerName();
  $('name-input').value = settings.name;
  saveSettings(settings);
  const info = { name: settings.name, primary: settings.primary, camo: profile.camo.accent ?? undefined, cos: profile.cos, color: settings.color };
  let transport;
  loading(true, kind === 'online' ? 'Sunucuya bağlanılıyor…' : opts.tutorial ? 'Eğitim hazırlanıyor…' : 'Arena hazırlanıyor…');
  try {
    if (kind === 'online') {
      transport = new OnlineTransport({
        url: SERVER_URL, room: opts.room || 'public', create: !!opts.create, map: settings.map,
        mode: opts.mode || settings.mode, bots: opts.bots ?? 0, botSkill: opts.botSkill || settings.botSkill,
      });
    } else {
      transport = new LocalTransport({ botCount: settings.botCount, botSkill: settings.botSkill, map: settings.map, mode: opts.tutorial ? 'ffa' : settings.mode, tutorial: !!opts.tutorial });
    }
    await transport.connect(info);
  } catch (e) {
    loading(false);
    transport?.close?.();
    setError(e?.message || 'Bağlantı kurulamadı');
    return;
  }
  loading(false);
  session = new GameSession({
    rc, mapView, hud, input, settings, transport, profile, tutorial: !!opts.tutorial, onMap: id => showMap(id),
    onExit: msg => {
      endSession();
      if (msg === 'tutorial') { toast('Eğitim tamamlandı! +500 XP — şimdi gerçek maça.', 4500); return; }
      if (msg) toast(msg);
    },
  });
  hud.reset();
  hud.show(true);
  try { hud.setIcons(renderWeaponIcons(Object.keys(WEAPONS), profile.camo.accent, 240, 100)); } catch { /* icons are optional */ }
  music.play('match', session.map.theme || 'day');
  $('menu').classList.add('hidden');
  $('pause-room').textContent = transport.roomCode ? `Oda kodu: ${transport.roomCode} — arkadaşına gönder` : opts.tutorial ? 'Eğitim' : transport.kind === 'local' ? 'Çevrimdışı maç (botlar)' : 'Herkese açık maç';
  if (transport.roomCode) toast(`Oda kodu: ${transport.roomCode}`, 5000);
  await input.lock();
  if (!input.locked) showPause(true);
  else touch?.show(true);
  checkOrientation();
}

function endSession() {
  if (!session) return;
  session.dispose();
  session = null;
  input.unlock();
  touch?.show(false);
  checkOrientation();
  music.play('menu');
  hud.reset();
  hud.show(false);
  $('pause').classList.add('hidden');
  $('menu').classList.remove('hidden');
  renderProfile();
  probeServer();
}

function showPause(show) {
  $('pause').classList.toggle('hidden', !show);
  session?.setPaused(show);
  touch?.show(!show && !!session);
}

input.onLockChange = locked => {
  if (!session) return;
  if (locked) showPause(false);
  else if (!session.chatOpen) showPause(true);
};

$('btn-quick').addEventListener('click', () => {
  // First-timers get the tutorial suggestion once.
  if (!profile.data.tutorialDone && !settings.tutorialOffered) {
    settings.tutorialOffered = true; saveSettings(settings);
    toast('İlk kez mi oynuyorsun? Soldaki EĞİTİM 2 dakika sürer. Bir daha bas: maça gir.', 4500);
    $('btn-tutorial').focus();
    return;
  }
  startSession(serverInfo ? 'online' : 'local');
});
$('btn-offline').addEventListener('click', () => startSession('local'));
$('btn-tutorial').addEventListener('click', () => startSession('local', { tutorial: true }));
$('btn-create').addEventListener('click', () => startSession('online', { create: true, mode: $('cr-mode').value, bots: Number($('cr-bots').value), botSkill: $('cr-skill').value }));
$('btn-join').addEventListener('click', () => {
  const code = $('code-input').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,5}$/.test(code)) { setError('Geçerli bir oda kodu yaz (4-5 karakter).'); return; }
  startSession('online', { room: code });
});
$('code-input').addEventListener('keydown', e => { if (e.key === 'Enter') $('btn-join').click(); });
$('btn-resume').addEventListener('click', async () => { audio.resume(); await input.lock(); });
$('btn-leave').addEventListener('click', () => endSession());
$('viewport').addEventListener('click', () => { if (session && !input.locked && !session.chatOpen) input.lock(); });

// Chat.
window.addEventListener('keydown', e => {
  if (!session) return;
  if (e.code === 'Enter' && !session.chatOpen && input.locked) {
    e.preventDefault();
    session.chatOpen = true;
    input.enabled = false;
    input.releaseAll();
    hud.openChat(true);
  } else if (e.code === 'Enter' && session.chatOpen) {
    e.preventDefault();
    session.sendChat($('chat-input').value);
    session.chatOpen = false;
    input.enabled = true;
    hud.openChat(false);
  } else if (e.code === 'Escape' && session.chatOpen) {
    session.chatOpen = false;
    input.enabled = true;
    hud.openChat(false);
  }
});

// ------------------------------------------------------------ main loop
let frameErrors = 0;
let manual = false;           // offline rendering: frames are stepped from outside
// Dynamic resolution: keep the frame rate up by trading render resolution.
const dynRes = { acc: 0, n: 0, scale: 1 };
function adaptResolution(dt) {
  dynRes.acc += dt; dynRes.n++;
  if (dynRes.acc < 1) return;
  const avg = dynRes.acc / dynRes.n;
  dynRes.acc = 0; dynRes.n = 0;
  let s = dynRes.scale;
  if (avg > 1 / 55) s = Math.max(0.55, s - 0.1);
  else if (avg < 1 / 90) s = Math.min(1, s + 0.05);
  if (s !== dynRes.scale) { dynRes.scale = s; rc.renderer.setPixelRatio(rc.basePixelRatio * s); rc.resize(); }
}
function loop(now) {
  // Keep the RAF chain alive no matter what: one bad frame must never freeze the game.
  requestAnimationFrame(loop);
  if (manual) return;
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (session && document.visibilityState === 'visible') adaptResolution(dt);
  try {
    frame(now, dt);
  } catch (e) {
    if (frameErrors++ < 5) console.error('[frame]', e);
  }
}
function frame(now, dt) {
  if (session) {
    session.frame(dt);
  } else {
    // Lobby backdrop: slow orbit over the arena.
    const t = now / 1000;
    const cam = rc.camera;
    cam.fov = 60; cam.updateProjectionMatrix();
    cam.position.set(Math.cos(t * 0.05) * 46, 22, Math.sin(t * 0.05) * 46);
    cam.lookAt(0, 2, 0);
    showMap(menuMap());
    animateMapView(mapView, t);
    if (!$('menu').classList.contains('hidden')) hero?.render(dt);
    rc.render();
  }
}
requestAnimationFrame(loop);

// Debug/test hook (used by automated browser tests).
window.__rift = {
  get session() { return session; }, get shownMapId() { return shownMapId; }, input, settings, audio, music, profile, startSession, endSession, dynRes,
  // Offline rendering hooks.
  setManual(on) { manual = on; },
  step(dt) { last += dt * 1000; frame(last, dt); },
};
