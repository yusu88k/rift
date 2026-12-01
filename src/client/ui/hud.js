// HUD DOM layer. All writes are diffed to avoid layout thrash per frame.
import { WEAPONS, PRIMARY_IDS } from '../../shared/weapons.js';
import { PLAYER } from '../../shared/constants.js';
import { xpForLevel } from '../profile.js';
import { MODES } from '../../shared/room.js';

const HILL_TEXT = { neutral: 'BÖLGE BOŞ', ally: 'BÖLGE SİZDE', enemy: 'BÖLGE RAKİPTE', contested: 'ÇEKİŞMELİ' };

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const WEAPON_SHORT = { rifle: 'VK-12', smg: 'HORNET', shotgun: 'MAUL', sniper: 'LONGSHOT', pistol: 'P-9', knife: 'BIÇAK', burst: 'TRIDENT', rocket: 'THUMPER', akimbo: 'TWINS', katana: 'RONIN', grenade: 'BOMBA', fall: 'DÜŞME' };

export class Hud {
  constructor() {
    this.root = $('hud');
    this.el = {
      hpNum: $('hp-num'), hpFill: $('hp-fill'), hpGhost: $('hp-ghost'), health: $('health'),
      ammoMag: $('ammo-mag'), ammoMax: $('ammo-max'), ammo: document.querySelector('#weapon .ammo'),
      wname: $('weapon-name'), slots: $('slots'), xh: $('crosshair'), hit: $('hitmarker'),
      ring: document.querySelector('#reload-ring'), ringC: document.querySelector('#reload-ring circle'),
      timer: $('timer'), rank: $('my-rank'), score: $('my-score'), limit: $('limit'),
      killfeed: $('killfeed'), banner: $('banner'), tags: $('tags'), nums: $('dmg-nums'), ind: $('dmg-ind'),
      flash: $('dmgflash'), vignette: $('vignette'), scope: $('scope'), netstat: $('netstat'), speed: $('speed'),
      chat: $('chat'), chatLog: $('chat-log'), chatInput: $('chat-input'),
      death: $('death'), killer: $('killer-name'), respawnT: $('respawn-t'), deathLoadout: $('death-loadout'),
      sb: $('scoreboard'), sbBody: $('sb-body'), sbCode: $('sb-code'), sbMap: $('sb-map'),
      me: $('matchend'), meBody: $('me-body'), meT: $('me-t'), meWinner: $('me-winner'), meTitle: $('me-title'),
      radar: $('radar'),
    };
    this.cache = {};
    this.hitT = 0;
    this.flashT = 0;
    this.tagEls = new Map();
    this.dmgAcc = new Map();
    this.radarCtx = this.el.radar.getContext('2d');
  }

  _set(key, el, prop, value) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    if (prop === 'text') el.textContent = value;
    else if (prop === 'html') el.innerHTML = value;
    else el.style[prop] = value;
  }

  show(v) { this.root.classList.toggle('hidden', !v); }
  setCrosshairColor(c) { document.documentElement.style.setProperty('--xh', c); }

  setHealth(hp) {
    const h = Math.max(0, Math.round(hp));
    this._set('hp', this.el.hpNum, 'text', String(h));
    const pct = `${(h / PLAYER.maxHealth) * 100}%`;
    this._set('hpw', this.el.hpFill, 'width', pct);
    this._set('hpg', this.el.hpGhost, 'width', pct);
    const low = h <= 35;
    if (this.cache.low !== low) { this.cache.low = low; this.el.health.classList.toggle('low', low); }
    this._set('vig', this.el.vignette, 'opacity', String(h <= 50 ? (1 - h / 50) * 0.9 : 0));
  }

  setWeapon(ws) {
    const id = ws.loadout[ws.slot];
    const w = WEAPONS[id];
    const mag = ws.ammo[ws.slot];
    this._set('wn', this.el.wname, 'text', w.name);
    if (w.kind === 'melee') {
      this._set('am', this.el.ammoMag, 'text', '∞');
      this._set('ax', this.el.ammoMax, 'text', '');
    } else {
      this._set('am', this.el.ammoMag, 'text', String(mag));
      this._set('ax', this.el.ammoMax, 'text', `/${w.mag}`);
    }
    const low = w.kind !== 'melee' && mag <= Math.ceil(w.mag * 0.25);
    if (this.cache.alow !== low) { this.cache.alow = low; this.el.ammo.classList.toggle('low', low); }
    const nade = ws.nadeCd > 0 ? Math.ceil(ws.nadeCd) : 0;
    const slotsKey = ws.loadout.join() + ws.slot + ':' + nade;
    if (this.cache.slots !== slotsKey) {
      this.cache.slots = slotsKey;
      const icon = wid => (this.icons?.[wid] ? `<img alt="" src="${this.icons[wid]}" />` : '');
      this.el.slots.innerHTML = ws.loadout.map((wid, i) => `<span class="slot ${i === ws.slot ? 'on' : ''}"><kbd>${i + 1}</kbd>${icon(wid)}<b>${WEAPON_SHORT[wid]}</b></span>`).join('') +
        `<span class="slot nade${nade ? ' cd' : ''}"><kbd>G</kbd><i class="nade-ico"></i><b>${nade ? nade + 's' : 'BOMBA'}</b></span>`;
    }
    const rf = ws.reloadT > 0 ? 1 - ws.reloadT / w.reloadTime : -1;
    this._set('ring', this.el.ring, 'opacity', rf >= 0 ? '1' : '0');
    if (rf >= 0) this.el.ringC.style.strokeDashoffset = String(100.5 * (1 - rf));
  }

  setCrosshair(gap, visible) {
    this._set('xg', this.el.xh, 'opacity', visible ? '1' : '0');
    const g = `${Math.round(Math.min(80, gap))}px`;
    if (this.cache.xgap !== g) { this.cache.xgap = g; this.el.xh.style.setProperty('--g', g); }
  }

  hitmarker(kind) {
    const el = this.el.hit;
    el.className = kind === 'head' ? 'head' : kind === 'kill' ? 'kill' : '';
    this.hitT = kind === 'kill' ? 0.4 : 0.2;
    el.style.opacity = '1';
    el.style.transform = `scale(${kind === 'kill' ? 1.4 : 1.15})`;
  }

  killPulse() {
    const el = document.getElementById('killpulse');
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }

  damageFlash(amount) {
    this.flashT = Math.min(0.5, 0.15 + amount / 100);
  }

  damageIndicator(angle) {
    const d = document.createElement('div');
    d.className = 'di';
    d.style.transform = `rotate(${angle}rad)`;
    this.el.ind.appendChild(d);
    setTimeout(() => d.remove(), 1200);
  }

  damageNumber(victimId, sx, sy, amount, head) {
    const now = performance.now();
    let acc = this.dmgAcc.get(victimId);
    if (acc && now - acc.t < 700 && acc.el.isConnected) {
      acc.total += amount;
      acc.t = now;
      acc.el.textContent = String(acc.total);
      if (head) acc.el.classList.add('head');
      acc.el.style.animation = 'none';
      void acc.el.offsetWidth;
      acc.el.style.animation = '';
    } else {
      const el = document.createElement('div');
      el.className = `dn${head ? ' head' : ''}`;
      el.textContent = String(amount);
      this.el.nums.appendChild(el);
      acc = { el, total: amount, t: now };
      this.dmgAcc.set(victimId, acc);
      setTimeout(() => el.remove(), 900);
    }
    acc.el.style.left = `${sx + (Math.random() - 0.5) * 20}px`;
    acc.el.style.top = `${sy - 20}px`;
  }

  killfeed(killer, victim, weapon, head, mine) {
    const d = document.createElement('div');
    d.className = `kf${mine ? ' me' : ''}`;
    const k = killer ? `<span style="color:${esc(killer.color)}">${esc(killer.name)}</span>` : '';
    d.innerHTML = `${k}<span class="w">${WEAPON_SHORT[weapon] || ''}</span>${head ? '<span class="hs">◆</span>' : ''}<span style="color:${esc(victim.color)}">${esc(victim.name)}</span>`;
    this.el.killfeed.prepend(d);
    while (this.el.killfeed.children.length > 6) this.el.killfeed.lastChild.remove();
    setTimeout(() => d.remove(), 6000);
  }

  banner(text, sub = '', cls = 'kill') {
    this.el.banner.innerHTML = `<div class="bn ${cls}">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  }

  setTimer(sec) {
    const s = Math.max(0, Math.floor(sec));
    this._set('tm', this.el.timer, 'text', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
  }

  setModeScore(o) {
    const key = JSON.stringify(o);
    if (this.cache.modeScore === key) return;
    this.cache.modeScore = key;
    const lead = document.getElementById('lead');
    if (MODES[o.mode]?.teams) {
      const [r, b] = o.teamScore;
      lead.innerHTML = `<span class="tm red${o.team === 0 ? ' mine' : ''}">${r}</span><span class="sep">${o.limit}</span><span class="tm blue${o.team === 1 ? ' mine' : ''}">${b}</span>` +
        (o.hill ? `<span class="hill-state ${o.hill}">${HILL_TEXT[o.hill]}</span>` : '');
    } else if (o.mode === 'gungame') {
      const L = o.ladder || [];
      const next = L[o.lvl + 1];
      lead.innerHTML = `<span id="my-rank">SV ${o.lvl + 1}/${L.length}</span><span class="sep">${next ? 'sonraki: ' + (WEAPON_SHORT[next] || next) : 'SON SİLAH'}</span>`;
    } else {
      lead.innerHTML = `<span id="my-rank">#${o.rank || 1}</span><span>${o.kills}</span><span class="sep">/</span><span>${o.limit}</span>`;
    }
  }

  xpPop(n, reason) {
    const el = document.createElement('div');
    el.className = 'xp';
    el.textContent = `+${n} XP  ${reason}`;
    document.getElementById('xp-pops').appendChild(el);
    setTimeout(() => el.remove(), 1600);
  }

  setScore(rank, kills, limit) {
    this._set('rk', this.el.rank, 'text', `#${rank}`);
    this._set('sc', this.el.score, 'text', String(kills));
    this._set('lm', this.el.limit, 'text', String(limit));
  }

  scoreboard(list, myId, visible, code, mapName = '', mode = 'ffa') {
    this.el.sb.classList.toggle('hidden', !visible);
    if (!visible) return;
    this._set('sbmap', this.el.sbMap, 'text', mapName);
    this._set('sbmode', document.getElementById('sb-mode'), 'text', { ffa: 'Herkes tek', tdm: 'Takım savaşı', gungame: 'Gun Game', koth: 'Bölge' }[mode] || '');
    if (MODES[mode]?.teams) list = [...list].sort((a, b) => a.team - b.team || b.k - a.k);
    this._set('code', this.el.sbCode, 'text', code ? `ODA KODU: ${code}` : '');
    const key = JSON.stringify(list) + myId;
    if (this.cache.sb === key) return;
    this.cache.sb = key;
    this.el.sbBody.innerHTML = list.map((p, i) => `<tr class="${p.id === myId ? 'me' : ''}"><td>${i + 1}</td>
      <td><span class="sw" style="background:${esc(p.color)}"></span>${esc(p.name)}${p.bot ? '<span class="bot">BOT</span>' : ''}</td>
      <td>${p.k}</td><td>${p.d}</td><td>${mode === 'gungame' ? 'SV ' + (p.lvl + 1) : mode === 'koth' ? (p.ht || 0) + ' sn' : (p.k / Math.max(1, p.d)).toFixed(2)}</td><td>${p.hs}</td><td>${p.bot ? '—' : p.ping}</td></tr>`).join('');
  }

  chat(name, color, text, system = false) {
    const d = document.createElement('div');
    if (system) { d.className = 'sys'; d.textContent = text; }
    else d.innerHTML = `<b style="color:${esc(color)}">${esc(name)}</b>${esc(text)}`;
    this.el.chatLog.appendChild(d);
    while (this.el.chatLog.children.length > 8) this.el.chatLog.firstChild.remove();
  }

  openChat(open) {
    this.el.chat.classList.toggle('open', open);
    if (open) { this.el.chatInput.value = ''; this.el.chatInput.focus(); } else this.el.chatInput.blur();
  }

  setIcons(icons) { this.icons = icons; this.cache.slots = null; }

  // Big weapon name that pops up briefly at the bottom centre after a switch.
  weaponSwitched(id, quiet = false) {
    const w = WEAPONS[id];
    if (!w || quiet) return;
    let el = this._wsEl;
    if (!el) {
      el = this._wsEl = document.createElement('div');
      el.id = 'wswitch';
      document.getElementById('hud')?.appendChild(el);
    }
    el.innerHTML = `${this.icons?.[id] ? `<img alt="" src="${this.icons[id]}" />` : ''}<b>${esc(w.name)}</b><small>${esc(w.label)}</small>`;
    el.classList.remove('show');
    void el.offsetWidth; // restart the CSS animation
    el.classList.add('show');
  }

  death(show, killerName = '', respawnIn = 0, primary = 'rifle') {
    this.el.death.classList.toggle('hidden', !show);
    if (!show) return;
    this._set('kn', this.el.killer, 'text', killerName || 'Dünya');
    this._set('rt', this.el.respawnT, 'text', respawnIn.toFixed(1));
    this.el.deathLoadout.parentElement.style.display = primary ? '' : 'none';
    if (!primary) return;
    const html = PRIMARY_IDS.map((id, i) => `<kbd>${i + 1}</kbd><span class="${id === primary ? 'on' : ''}">${WEAPONS[id].label}</span>`).join('');
    this._set('dl', this.el.deathLoadout, 'html', html);
  }

  matchEnd(show, list = [], myId = null, t = 0, extra = {}) {
    this.el.me.classList.toggle('hidden', !show);
    if (!show) return;
    this._set('met', this.el.meT, 'text', String(Math.max(0, Math.ceil(t))));
    const pr = extra.profile?.data;
    if (pr) {
      this._set('mexp', document.getElementById('me-xp'), 'html', `<b>+${extra.xp || 0} XP</b> · <b class="me-coins">+${extra.coins || 0} ₵</b> · Seviye ${pr.level} <i class="bar"><i style="width:${Math.round((pr.xp / xpForLevel(pr.level)) * 100)}%"></i></i>`);
    }
    const key = JSON.stringify(list) + JSON.stringify(extra.teamScore) + extra.winTeam;
    if (this.cache.me === key) return;
    this.cache.me = key;
    const win = list[0];
    if (MODES[extra.mode]?.teams) {
      const wt = extra.winTeam;
      this.el.meTitle.textContent = wt === -1 ? 'BERABERE' : wt === extra.myTeam ? 'ZAFER' : 'YENİLGİ';
      const ts = extra.teamScore || [0, 0];
      this.el.meWinner.innerHTML = `<span class="tm red">KIRMIZI ${ts[0]}</span> — <span class="tm blue">${ts[1]} MAVİ</span>`;
    } else {
      const iWon = win && win.id === myId;
      this.el.meTitle.textContent = iWon ? 'ZAFER' : 'MAÇ BİTTİ';
      this.el.meWinner.innerHTML = win ? `Kazanan: <b style="color:${esc(win.color)}">${esc(win.name)}</b> — ${extra.mode === 'gungame' ? 'Gun Game şampiyonu' : win.k + ' kill'}` : '';
    }
    this.el.meBody.innerHTML = list.map((p, i) => `<tr class="${p.id === myId ? 'me' : ''}"><td>${i + 1}</td><td><span class="sw" style="background:${esc(p.color)}"></span>${esc(p.name)}</td><td>${p.k}</td><td>${p.d}</td><td>${p.bs}</td></tr>`).join('');
  }

  // tags: [{ id, x, y, name, hp, color, show }]
  nametags(tags) {
    const seen = new Set();
    for (const t of tags) {
      seen.add(t.id);
      let el = this.tagEls.get(t.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'tag';
        el.innerHTML = `<span></span><div class="hb"><i></i></div>`;
        this.el.tags.appendChild(el);
        this.tagEls.set(t.id, el);
      }
      if (!t.show) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      if (el.style.display === 'none') el.style.display = '';
      el.style.left = `${t.x}px`;
      el.style.top = `${t.y}px`;
      const span = el.firstChild;
      if (span.textContent !== t.name) span.textContent = t.name;
      span.style.color = t.color;
      el.lastChild.firstChild.style.width = `${Math.max(0, t.hp)}%`;
      el.style.opacity = String(t.alpha ?? 1);
    }
    for (const [id, el] of this.tagEls) if (!seen.has(id)) { el.remove(); this.tagEls.delete(id); }
  }

  hint(text) {
    const el = document.getElementById('hint');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(this._hintT);
    this._hintT = setTimeout(() => el.classList.remove('show'), 7000);
  }

  netstat(text) { this._set('ns', this.el.netstat, 'text', text); }
  speed(text) { this._set('sp', this.el.speed, 'text', text); }
  scope(k) { this._set('scope', this.el.scope, 'opacity', String(k)); }

  // Radar: map footprint + self arrow + enemies that recently fired.
  // KOTH marker: { x, y, text, state, t } screen position, or null to hide.
  hillMarker(m) {
    let el = this._hillEl;
    if (!el) {
      el = this._hillEl = document.createElement('div');
      el.id = 'hill-marker';
      el.innerHTML = '<i></i><b></b><small></small>';
      document.getElementById('hud')?.appendChild(el);
    }
    if (!m) { if (this.cache.hm !== 'off') { this.cache.hm = 'off'; el.style.display = 'none'; } return; }
    this.cache.hm = 'on';
    el.style.display = '';
    el.style.transform = `translate(${Math.round(m.x)}px, ${Math.round(m.y)}px)`;
    if (this.cache.hms !== m.state) { this.cache.hms = m.state; el.className = m.state; }
    this._set('hmt', el.children[1], 'text', m.text);
    this._set('hmc', el.children[2], 'text', m.t <= 10 ? `taşınıyor ${m.t}` : '');
  }

  radar(map, me, yaw, blips, hill = null) {
    const ctx = this.radarCtx, S = this.el.radar.width, R = 42; // R meters radius shown
    const k = S / (2 * R);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(yaw);
    ctx.translate(-me.x * k, -me.z * k);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    for (const b of map.solids) {
      if (b.invisible || b.ghost || b.mat === 'floor' || b.mat === 'sand' || b.mat === 'flagstone' || b.h < 1) continue;
      ctx.fillStyle = b.y > 2 ? 'rgba(255,255,255,0.1)' : b.mat === 'outer' ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.2)';
      ctx.fillRect((b.x - b.w / 2) * k, (b.z - b.d / 2) * k, b.w * k, b.d * k);
    }
    if (hill) {
      ctx.strokeStyle = 'rgba(255,216,74,0.95)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(hill.x * k, hill.z * k, 4.6 * k, 0, Math.PI * 2); ctx.stroke();
    }
    for (const p of map.jumpPads || []) {
      ctx.fillStyle = 'rgba(46,230,214,0.8)';
      ctx.beginPath(); ctx.arc(p.x * k, p.z * k, 3, 0, Math.PI * 2); ctx.fill();
    }
    for (const b of blips) {
      ctx.fillStyle = b.ally ? `rgba(110,210,255,${b.a})` : `rgba(255,77,77,${b.a})`;
      ctx.beginPath(); ctx.arc(b.x * k, b.z * k, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = '#ff7a2f';
    ctx.beginPath(); ctx.moveTo(S / 2, S / 2 - 7); ctx.lineTo(S / 2 + 5, S / 2 + 5); ctx.lineTo(S / 2, S / 2 + 2); ctx.lineTo(S / 2 - 5, S / 2 + 5); ctx.closePath(); ctx.fill();
  }

  update(dt) {
    if (this.hitT > 0) {
      this.hitT -= dt;
      const k = Math.max(0, this.hitT / 0.2);
      this.el.hit.style.opacity = String(Math.min(1, k * 1.5));
      this.el.hit.style.transform = `scale(${1 + k * 0.15})`;
    }
    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt);
      this.el.flash.style.opacity = String(this.flashT * 2);
    }
  }

  reset() {
    this.el.killfeed.innerHTML = '';
    this.el.banner.innerHTML = '';
    this.el.nums.innerHTML = '';
    this.el.ind.innerHTML = '';
    this.el.chatLog.innerHTML = '';
    for (const el of this.tagEls.values()) el.remove();
    this.tagEls.clear();
    this.cache = {};
    this.death(false);
    this.matchEnd(false);
    this.scoreboard([], null, false);
  }
}

export { WEAPON_SHORT };
