// Touch controls for phones/tablets. Everything is fed into the regular Input
// object (keys, mouse buttons, look deltas) so the game code has a single
// input path. Left side: floating joystick (push to the rim to sprint).
// Right side: drag to look; the fire button also looks while held.

const LOOK_GAIN = 2.3;      // touch pixels -> mouse counts
const STICK_R = 58;         // joystick radius (px)
const SPRINT_AT = 0.93;     // deflection that triggers sprint

const BUTTONS = [
  // id, label, kind, target, class
  ['fire', 'ATEŞ', 'mouse', 'left', 'big'],
  ['ads', 'NİŞAN', 'toggle', 'right', ''],
  ['jump', 'ZIPLA', 'key', 'Space', ''],
  ['crouch', 'EĞİL', 'key', 'KeyC', ''],
  ['reload', 'R', 'key', 'KeyR', 'small'],
  ['nade', 'G', 'key', 'KeyG', 'small'],
  ['swap', '⇄', 'wheel', 1, 'small'],
  ['score', 'TAB', 'key', 'Tab', 'small top'],
  ['menu', '❚❚', 'menu', null, 'small top'],
];

export const isTouchDevice = () =>
  (window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia?.('(pointer: fine)').matches) ||
  /[?&]touch=1/.test(location.search);

export class TouchControls {
  constructor(input, { onMenu } = {}) {
    this.input = input;
    this.onMenu = onMenu;
    this.stick = null;   // { id, x0, y0 }
    this.look = null;    // { id, x, y }
    this.held = new Map(); // touch id -> button def
    this.root = document.createElement('div');
    this.root.id = 'touch';
    this.root.className = 'hidden';
    this.root.innerHTML = `<div class="stick-base"><div class="stick-knob"></div></div>${
      BUTTONS.map(([id, label, , , cls]) => `<button type="button" data-tb="${id}" class="tb tb-${id} ${cls}">${label}</button>`).join('')}`;
    document.body.appendChild(this.root);
    this.base = this.root.querySelector('.stick-base');
    this.knob = this.root.querySelector('.stick-knob');
    this.defs = new Map(BUTTONS.map(b => [b[0], b]));
    this.adsOn = false;
    for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) this.root.addEventListener(t, e => this._on(e), { passive: false });
  }

  show(v) {
    this.root.classList.toggle('hidden', !v);
    if (!v) this.reset();
  }

  reset() {
    const inp = this.input;
    this.stick = this.look = null;
    this.held.clear();
    this.adsOn = false;
    inp.touchAxes = [0, 0];
    inp.mouse.left = inp.mouse.right = false;
    for (const [, , kind, target] of BUTTONS) if (kind === 'key') inp.keys.delete(target);
    inp.keys.delete('ShiftLeft');
    this.base.style.opacity = '0.35';
    this.knob.style.transform = 'translate(-50%,-50%)';
    this.root.querySelector('.tb-ads').classList.remove('on');
  }

  _on(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (e.type === 'touchstart') this._start(t);
      else if (e.type === 'touchmove') this._move(t);
      else this._end(t);
    }
  }

  _start(t) {
    const btn = t.target.closest?.('[data-tb]');
    const inp = this.input;
    if (btn) {
      const def = this.defs.get(btn.dataset.tb);
      const [id, , kind, target] = def;
      btn.classList.add('down');
      this.held.set(t.identifier, { def, btn, x: t.clientX, y: t.clientY });
      if (kind === 'mouse') inp.mouse[target] = true;
      else if (kind === 'key') { if (!inp.keys.has(target)) inp.pressedOnce.add(target); inp.keys.add(target); }
      else if (kind === 'wheel') inp.wheel += target;
      else if (kind === 'toggle') { this.adsOn = !this.adsOn; inp.mouse.right = this.adsOn; btn.classList.toggle('on', this.adsOn); }
      else if (kind === 'menu') this.onMenu?.();
      if (id === 'fire' && !this.look) this.look = { id: t.identifier, x: t.clientX, y: t.clientY };
      return;
    }
    if (t.clientX < window.innerWidth * 0.42 && !this.stick) {
      this.stick = { id: t.identifier, x0: t.clientX, y0: t.clientY };
      this.base.style.left = `${t.clientX}px`;
      this.base.style.top = `${t.clientY}px`;
      this.base.style.opacity = '0.9';
    } else if (!this.look) {
      this.look = { id: t.identifier, x: t.clientX, y: t.clientY };
    }
  }

  _move(t) {
    const inp = this.input;
    if (this.stick && t.identifier === this.stick.id) {
      let dx = t.clientX - this.stick.x0, dy = t.clientY - this.stick.y0;
      const l = Math.hypot(dx, dy);
      if (l > STICK_R) { dx *= STICK_R / l; dy *= STICK_R / l; }
      this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      const k = Math.min(1, l / STICK_R);
      inp.touchAxes = [dx / STICK_R, -dy / STICK_R];
      // Sprint when pushed hard and mostly forward.
      if (k > SPRINT_AT && -dy > Math.abs(dx)) inp.keys.add('ShiftLeft'); else inp.keys.delete('ShiftLeft');
    }
    if (this.look && t.identifier === this.look.id) {
      inp.dx += (t.clientX - this.look.x) * LOOK_GAIN;
      inp.dy += (t.clientY - this.look.y) * LOOK_GAIN;
      this.look.x = t.clientX; this.look.y = t.clientY;
    }
  }

  _end(t) {
    const inp = this.input;
    if (this.stick && t.identifier === this.stick.id) {
      this.stick = null;
      inp.touchAxes = [0, 0];
      inp.keys.delete('ShiftLeft');
      this.knob.style.transform = 'translate(-50%,-50%)';
      this.base.style.opacity = '0.35';
    }
    if (this.look && t.identifier === this.look.id) this.look = null;
    const h = this.held.get(t.identifier);
    if (h) {
      this.held.delete(t.identifier);
      h.btn.classList.remove('down');
      const [, , kind, target] = h.def;
      if (kind === 'mouse') inp.mouse[target] = false;
      else if (kind === 'key') inp.keys.delete(target);
    }
  }
}
