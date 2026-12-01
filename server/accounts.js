// Player accounts: username + password, profile (XP, coins, cosmetics) stored
// server side so progress follows the player across devices.
// - Passwords: scrypt with a per-user random salt; compared in constant time.
// - Sessions: random 32-byte tokens; only their SHA-256 is stored; 30 days.
// - Profiles from clients are sanitised and checked for plausibility: coins/XP
//   cannot grow faster than play allows and new items must be paid for.
// Storage is a JSON file written atomically (fine for a small game server).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { OUTFITS, HATS, CAMOS } from '../src/shared/cosmetics.js';

const TOKEN_TTL = 30 * 24 * 3600 * 1000;
const NAME_RE = /^[\p{L}\p{N}_.\-]{3,16}$/u;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const CATALOG = { outfit: OUTFITS, hat: HATS, camo: CAMOS };
// Plausibility caps (generous for real play, useless for injected values).
const COIN_PER_SEC = 4, COIN_SLACK = 150;
const XP_PER_SEC = 40, XP_SLACK = 2500;
const IMPORT_MAX = { level: 60, coins: 25000 };

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const xpForLevel = lvl => 500 + (lvl - 1) * 250;
const totalXp = p => { let t = p.xp; for (let l = 1; l < p.level; l++) t += xpForLevel(l); return t; };
const int = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d);

function scrypt(password, salt) {
  return new Promise((res, rej) => crypto.scrypt(password, salt, 64, SCRYPT, (e, k) => (e ? rej(e) : res(k))));
}

export function freshProfile() {
  return {
    xp: 0, level: 1, kills: 0, deaths: 0, headshots: 0, wins: 0, matches: 0, bestStreak: 0, tutorialDone: false,
    camo: 'stock', coins: 150, outfit: 'std', hat: 'auto', owned: { outfit: ['std'], hat: ['auto'], camo: [] },
  };
}

// Shape-only cleanup: known fields, sane types and ranges, catalogue ids.
export function sanitizeProfile(p) {
  const f = freshProfile();
  if (!p || typeof p !== 'object') return f;
  const big = 1e9;
  const out = {
    xp: int(p.xp, 0, big, 0), level: int(p.level, 1, 999, 1), coins: int(p.coins, 0, big, 0),
    kills: int(p.kills, 0, big, 0), deaths: int(p.deaths, 0, big, 0), headshots: int(p.headshots, 0, big, 0),
    wins: int(p.wins, 0, big, 0), matches: int(p.matches, 0, big, 0), bestStreak: int(p.bestStreak, 0, 9999, 0),
    tutorialDone: p.tutorialDone === true, owned: {},
  };
  for (const k of ['outfit', 'hat', 'camo']) {
    const ids = new Set(CATALOG[k].map(x => x.id));
    const arr = Array.isArray(p.owned?.[k]) ? p.owned[k] : [];
    out.owned[k] = [...new Set([...f.owned[k], ...arr.filter(id => typeof id === 'string' && ids.has(id))])];
  }
  out.outfit = OUTFITS.some(x => x.id === p.outfit) ? p.outfit : 'std';
  out.hat = HATS.some(x => x.id === p.hat) ? p.hat : 'auto';
  out.camo = CAMOS.some(x => x.id === p.camo) ? p.camo : 'stock';
  return out;
}

// Plausibility of going from `prev` to `next` in `dtSec` seconds.
export function plausible(prev, next, dtSec) {
  const dt = Math.max(0, Math.min(dtSec, 3 * 3600));
  let spent = 0;
  for (const k of ['outfit', 'hat', 'camo']) {
    for (const id of next.owned[k]) {
      if (prev.owned[k].includes(id)) continue;
      const it = CATALOG[k].find(x => x.id === id);
      if (!it?.price) return 'bedava olmayan eşya';
      spent += it.price;
    }
  }
  const earned = next.coins + spent - prev.coins;
  // Coins actually gained = new balance + what new items cost - old balance.
  if (earned > COIN_SLACK + dt * COIN_PER_SEC) return 'kredi çok hızlı arttı';
  if (totalXp(next) - totalXp(prev) > XP_SLACK + dt * XP_PER_SEC) return 'XP çok hızlı arttı';
  return null;
}

export class AccountStore {
  constructor(file) {
    this.file = file;
    this.db = { users: {}, tokens: {} };
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (d && typeof d.users === 'object' && typeof d.tokens === 'object') this.db = d;
    } catch { /* first run */ }
    this._timer = null;
  }

  _persist() {
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      try {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(this.db));
        try { fs.renameSync(tmp, this.file); } catch { fs.copyFileSync(tmp, this.file); fs.rmSync(tmp, { force: true }); }
      } catch (e) { console.error('[accounts] save failed', e.message); }
    }, 300);
  }

  // Immediate write (shutdown, tests).
  flush() {
    if (!this._timer) return;
    clearTimeout(this._timer);
    this._timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.db));
  }

  _issue(key) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    for (const [h, t] of Object.entries(this.db.tokens)) if (t.exp < now) delete this.db.tokens[h];
    this.db.tokens[sha(token)] = { user: key, exp: now + TOKEN_TTL };
    return token;
  }

  _public(u) { return { name: u.name, profile: u.profile }; }

  async register(name, password, importProfile = null) {
    if (typeof name !== 'string' || !NAME_RE.test(name)) return { error: 'Kullanıcı adı 3-16 karakter: harf, rakam, _ . -' };
    if (typeof password !== 'string' || password.length < 6 || password.length > 72) return { error: 'Şifre 6-72 karakter olmalı' };
    const key = name.toLowerCase();
    if (this.db.users[key]) return { error: 'Bu kullanıcı adı alınmış' };
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = (await scrypt(password, salt)).toString('hex');
    if (this.db.users[key]) return { error: 'Bu kullanıcı adı alınmış' }; // raced
    // One-time import of the guest profile on this device (capped).
    let profile = freshProfile();
    if (importProfile) {
      const p = sanitizeProfile(importProfile);
      p.level = Math.min(p.level, IMPORT_MAX.level);
      p.coins = Math.min(p.coins, IMPORT_MAX.coins);
      profile = p;
    }
    const now = Date.now();
    this.db.users[key] = { name, salt, hash, profile, created: now, updated: now };
    const token = this._issue(key);
    this._persist();
    return { token, ...this._public(this.db.users[key]) };
  }

  async login(name, password) {
    const u = typeof name === 'string' ? this.db.users[name.toLowerCase()] : null;
    // Always run scrypt so response time does not reveal whether a user exists.
    const salt = u?.salt || 'x'.repeat(32);
    const got = await scrypt(typeof password === 'string' ? password.slice(0, 72) : '', salt);
    const want = Buffer.from(u?.hash || '0'.repeat(128), 'hex');
    if (!u || !crypto.timingSafeEqual(got, want)) return { error: 'Kullanıcı adı ya da şifre yanlış' };
    const token = this._issue(name.toLowerCase());
    this._persist();
    return { token, ...this._public(u) };
  }

  userFor(token) {
    if (typeof token !== 'string' || token.length !== 64) return null;
    const t = this.db.tokens[sha(token)];
    if (!t || t.exp < Date.now()) return null;
    return this.db.users[t.user] || null;
  }

  logout(token) {
    if (typeof token === 'string') delete this.db.tokens[sha(token)];
    this._persist();
  }

  saveProfile(token, profile) {
    const u = this.userFor(token);
    if (!u) return { error: 'Oturum geçersiz', auth: false };
    const next = sanitizeProfile(profile);
    const why = plausible(u.profile, next, (Date.now() - u.updated) / 1000);
    if (why) return { error: `Profil reddedildi: ${why}`, ...this._public(u) };
    u.profile = next;
    u.updated = Date.now();
    this._persist();
    return this._public(u);
  }
}

// Fixed-window rate limiter keyed by IP + bucket.
export function rateLimiter(max, windowMs) {
  const hits = new Map();
  return key => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || now - h.t > windowMs) { hits.set(key, { t: now, n: 1 }); return true; }
    h.n++;
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > windowMs) hits.delete(k);
    return h.n <= max;
  };
}
