// Local progression: XP, levels, coins, lifetime stats and owned/equipped
// cosmetics. Stored in localStorage (guarded); when logged in, account.js
// mirrors it to the server. Purely cosmetic, never affects balance.
import { CAMOS, OUTFITS, HATS } from '../shared/cosmetics.js';

export { CAMOS };
const KEY = 'rift.profile.v1';

export const xpForLevel = lvl => 500 + (lvl - 1) * 250;

const FRESH = {
  xp: 0, level: 1, kills: 0, deaths: 0, headshots: 0, wins: 0, matches: 0, bestStreak: 0, tutorialDone: false,
  camo: 'stock', coins: 150, outfit: 'std', hat: 'auto',
  owned: { outfit: ['std'], hat: ['auto'], camo: [] },
};
const CATALOG = { outfit: OUTFITS, hat: HATS, camo: CAMOS };

export class Profile {
  constructor() {
    this.data = structuredClone(FRESH);
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.load(JSON.parse(raw), false);
    } catch { /* storage unavailable */ }
    this.listeners = new Set();
  }

  // Accepts stored or server data, tolerating missing/unknown fields.
  load(d, notify = true) {
    const fresh = structuredClone(FRESH);
    const o = d?.owned || {};
    this.data = {
      ...fresh, ...d,
      owned: {
        outfit: [...new Set(['std', ...(Array.isArray(o.outfit) ? o.outfit : [])])].filter(id => OUTFITS.some(x => x.id === id)),
        hat: [...new Set(['auto', ...(Array.isArray(o.hat) ? o.hat : [])])].filter(id => HATS.some(x => x.id === id)),
        camo: [...new Set(Array.isArray(o.camo) ? o.camo : [])].filter(id => CAMOS.some(x => x.id === id)),
      },
    };
    if (!Number.isFinite(this.data.coins) || this.data.coins < 0) this.data.coins = 0;
    if (notify) this.save();
  }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* ignore */ }
    for (const fn of this.listeners) fn(this.data);
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  // Returns how many levels were gained.
  addXp(n) {
    const d = this.data;
    d.xp += n;
    let ups = 0;
    while (d.xp >= xpForLevel(d.level)) { d.xp -= xpForLevel(d.level); d.level++; ups++; }
    this.save();
    return ups;
  }

  addCoins(n) { this.data.coins = Math.max(0, Math.round(this.data.coins + n)); this.save(); }

  addKill(head, streak) {
    this.data.kills++;
    if (head) this.data.headshots++;
    this.data.bestStreak = Math.max(this.data.bestStreak, streak || 0);
    this.save();
  }

  addDeath() { this.data.deaths++; this.save(); }
  matchDone(won) { this.data.matches++; if (won) this.data.wins++; this.save(); }
  completeTutorial() { this.data.tutorialDone = true; this.save(); }

  get kd() { return this.data.kills / Math.max(1, this.data.deaths); }
  get progress() { return this.data.xp / xpForLevel(this.data.level); }

  // ---- cosmetics -------------------------------------------------------
  item(kind, id) { return CATALOG[kind]?.find(x => x.id === id) || null; }
  owns(kind, id) {
    const it = this.item(kind, id);
    if (!it) return false;
    if (kind === 'camo' && it.level && this.data.level >= it.level) return true;
    if (!it.price && !it.level) return true;
    return this.data.owned[kind].includes(id);
  }
  // Level-locked camos cannot be bought.
  buyable(kind, id) { const it = this.item(kind, id); return !!it?.price && !this.owns(kind, id); }
  buy(kind, id) {
    const it = this.item(kind, id);
    if (!it || !this.buyable(kind, id) || this.data.coins < it.price) return false;
    this.data.coins -= it.price;
    this.data.owned[kind].push(id);
    this.save();
    return true;
  }
  equip(kind, id) {
    if (!this.owns(kind, id)) return false;
    this.data[kind] = id;
    this.save();
    return true;
  }
  unlocked(camo) { return this.owns('camo', camo.id); }
  get camo() { return CAMOS.find(c => c.id === this.data.camo && this.owns('camo', c.id)) || CAMOS[0]; }
  setCamo(id) { this.equip('camo', id); }
  get cos() {
    const o = OUTFITS.findIndex(x => x.id === this.data.outfit && this.owns('outfit', x.id));
    const h = HATS.findIndex(x => x.id === this.data.hat && this.owns('hat', x.id));
    return [Math.max(0, o), Math.max(0, h)];
  }
}
