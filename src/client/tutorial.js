// Interactive tutorial on FOUNDRY (offline). Each step watches real game
// state (movement events, kills, reloads...) and spawns frozen target dummies
// in the local room when needed.
import { headCenter } from '../shared/hitboxes.js';
import { MAP_SCALE as S, getMap } from '../shared/maps.js';

const PAD = getMap('foundry').jumpPads[1];

const STEPS = [
  { id: 'look', text: 'Fareyle etrafına bak', need: 900 },
  { id: 'walk', text: '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> ile yürü', need: 8 },
  { id: 'sprint', text: '<kbd>Shift</kbd> basılı tutup koş', need: 1.6 },
  { id: 'jump', text: '<kbd>Space</kbd> ile zıpla — basılı tutarsan art arda zıplarsın', need: 3 },
  { id: 'slide', text: 'Koşarken <kbd>C</kbd>\'ye bas: <b>kayma</b>', need: 1 },
  { id: 'pad', text: 'İşaretli <b>jump pad</b>\'e bas, iskeleye fırla', need: 1, marker: [PAD.x, 0.6, PAD.z] },
  { id: 'shoot', text: 'Sol tık ile hedefleri vur', need: 3, targets: [[20 * S, 0, -6 * S], [17 * S, 0, 3 * S], [22 * S, 0, 11 * S]] },
  { id: 'head', text: 'Sağ tık ile nişan al ve bir hedefi <b>kafadan</b> vur', need: 1, targets: [[12 * S, 0, -10 * S]] },
  { id: 'reload', text: '<kbd>R</kbd> ile şarjör değiştir', need: 1 },
  { id: 'knife', text: '<kbd>3</kbd> ile bıçağa geç, yakındaki hedefi bıçakla', need: 1, near: 3.2 },
  { id: 'nade', text: '<kbd>G</kbd> ile bomba at, toplu hedefleri patlat', need: 1, cluster: 9 },
  { id: 'done', text: 'Eğitim tamam! Artık hazırsın. <b>+500 XP</b>', need: 0 },
];

export class Tutorial {
  constructor(session) {
    this.s = session;
    this.i = 0;
    this.progress = 0;
    this.targets = [];
    this.finishedT = 0;
    this.el = document.getElementById('tutorial');
    this.el.classList.remove('hidden');
    this.marker = document.getElementById('waypoint');
    this.started = false;
    this._render();
  }

  get step() { return STEPS[this.i]; }
  get room() { return this.s.transport.room; }

  // ---------------------------------------------------------------- hooks
  onMoveEvent(ev) {
    if (this.step.id === 'jump' && ev.jumped) this._add(1);
    if (this.step.id === 'slide' && ev.slid) this._add(1);
    if (this.step.id === 'pad' && ev.padded) this._add(1);
  }
  onReload() { if (this.step.id === 'reload') this._add(1); }
  onKill(ev) {
    if (!this.targets.includes(ev.v)) return;
    const id = this.step.id;
    if (id === 'shoot') this._add(1);
    else if (id === 'head' && ev.head) this._add(1);
    else if (id === 'knife' && ev.w === 'knife') this._add(1);
    else if (id === 'nade' && ev.w === 'grenade') this._add(1);
  }

  // ---------------------------------------------------------------- frame
  update(dt) {
    const s = this.s;
    if (!s.myId || !s.alive) return;
    if (!this.started) {
      this.started = true;
      const me = this.room.players.get(s.myId);
      Object.assign(me.move, { x: -6 * S, y: 0, z: 19 * S, vx: 0, vy: 0, vz: 0 });
      s.yaw = Math.PI * 0.25; s.pitch = 0;
    }
    const st = this.step;
    if (st.id === 'look') this._add(Math.abs(s.lastLookDX) + Math.abs(s.lastLookDY));
    if (st.id === 'walk' && s.move.onGround) this._add(Math.hypot(s.move.vx, s.move.vz) * dt);
    if (st.id === 'sprint' && s.move.sprinting) this._add(dt);
    // Keep dead dummies down and the player topped up.
    for (const id of this.targets) {
      const p = this.room.players.get(id);
      if (p && !p.alive) p.respawnAt = 1e9;
    }
    const me = this.room.players.get(s.myId);
    if (me) { me.hp = Math.max(me.hp, 100); me.weapons.nadeCd = Math.min(me.weapons.nadeCd, st.id === 'nade' ? 0 : me.weapons.nadeCd); }
    if (st.id === 'done') {
      this.finishedT += dt;
      if (this.finishedT > 6) this.s.onExit?.('tutorial');
    }
    this._marker();
  }

  _add(n) {
    const st = this.step;
    if (!st.need) return;
    this.progress = Math.min(st.need, this.progress + n);
    if (this.progress >= st.need) this._next();
    else this._render();
  }

  _next() {
    this._clearTargets();
    this.i = Math.min(STEPS.length - 1, this.i + 1);
    this.progress = 0;
    const st = this.step;
    this.s.hud.banner(st.id === 'done' ? 'TEBRİKLER' : `ADIM ${this.i + 1}`, '', st.id === 'done' ? 'big' : 'kill');
    this.s.audioUi?.();
    if (st.targets) for (const t of st.targets) this._spawnTarget(t[0], t[2]);
    if (st.near) this._spawnAhead(st.near, 1);
    if (st.cluster) this._spawnAhead(st.cluster, 3);
    if (st.id === 'done') {
      this.s.profile?.completeTutorial();
      this.s.profile?.addXp(500);
    }
    this._render();
  }

  _spawnAhead(dist, n) {
    const s = this.s;
    const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 1.1;
      let x = s.move.x + fx * dist + fz * off, z = s.move.z + fz * dist - fx * off;
      // Snap to the nearest walkable cell so the dummy never spawns in a wall.
      const node = this.room.nav.nearest(x, s.move.y, z);
      if (node) { x = node.x; z = node.z; }
      this._spawnTarget(x, z, node?.y ?? s.move.y);
    }
  }

  _spawnTarget(x, z, y = 0) {
    const room = this.room;
    const id = `t_${Math.random().toString(36).slice(2, 7)}`;
    const p = room._createPlayer(id, 'HEDEF', true, 'rifle', '#ff7a2f');
    room._respawn(p);
    p.isFrozen = true;
    p.spawnProtect = 0;
    const yaw = Math.atan2(-(this.s.move.x - x), -(this.s.move.z - z));
    Object.assign(p.move, { x, y, z, vx: 0, vy: 0, vz: 0, yaw, onGround: true });
    this.targets.push(id);
  }

  _clearTargets() {
    for (const id of this.targets) this.room.players.delete(id);
    this.targets = [];
  }

  _marker() {
    const st = this.step;
    let pos = st.marker;
    if (!pos && this.targets.length) {
      const p = this.room.players.get(this.targets.find(t => this.room.players.get(t)?.alive) || '');
      if (p) { const h = headCenter(p.move); pos = [h.x, h.y + 0.6, h.z]; }
    }
    if (!pos) { this.marker.style.display = 'none'; return; }
    const sc = this.s._project(pos[0], pos[1], pos[2]);
    if (!sc) { this.marker.style.display = 'none'; return; }
    this.marker.style.display = '';
    this.marker.style.left = `${sc.x}px`;
    this.marker.style.top = `${sc.y}px`;
  }

  _render() {
    const st = this.step;
    const pct = st.need ? Math.round((this.progress / st.need) * 100) : 100;
    this.el.innerHTML = `<div class="tut-step">EĞİTİM ${this.i + 1}/${STEPS.length}</div><div class="tut-text">${st.text}</div><div class="tut-bar"><i style="width:${pct}%"></i></div>${st.id === 'done' ? '<div class="tut-sub">Menüye dönülüyor…</div>' : ''}`;
  }

  dispose() {
    this.el.classList.add('hidden');
    this.marker.style.display = 'none';
  }
}
