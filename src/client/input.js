// Keyboard / mouse state with pointer lock. Mouse deltas are accumulated and
// consumed once per frame so aim is never tied to frame timing.
import { BTN } from '../shared/constants.js';

export class Input {
  constructor(element) {
    this.el = element;
    this.keys = new Set();
    this.mouse = { left: false, right: false };
    this.dx = 0; this.dy = 0;
    this.locked = false;
    this.enabled = true;
    this.wheel = 0;
    this.pressedOnce = new Set();
    this.onLockChange = null;
    // Touch mode: no pointer lock; "locked" just means the game has input.
    this.touchMode = false;
    this.touchAxes = [0, 0];
    this._bind();
  }

  _bind() {
    this._kd = e => {
      if (!this.enabled) return;
      if (e.code === 'Tab' || e.code === 'Space' || (e.code.startsWith('Digit') && this.locked)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressedOnce.add(e.code);
      this.keys.add(e.code);
    };
    this._ku = e => { this.keys.delete(e.code); };
    this._md = e => {
      if (!this.locked) return;
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 2) this.mouse.right = true;
      if (e.button === 1) { this.mouse.middle = true; e.preventDefault(); }
    };
    this._mu = e => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
      if (e.button === 1) this.mouse.middle = false;
    };
    this._mm = e => {
      if (!this.locked) return;
      // Ignore absurd spikes some browsers emit on lock/unlock.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    };
    this._wh = e => { if (this.locked) this.wheel += Math.sign(e.deltaY); };
    this._plc = () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) this.releaseAll();
      this.onLockChange?.(this.locked);
    };
    this._blur = () => this.releaseAll();
    window.addEventListener('keydown', this._kd);
    window.addEventListener('keyup', this._ku);
    window.addEventListener('mousedown', this._md);
    window.addEventListener('mouseup', this._mu);
    window.addEventListener('mousemove', this._mm);
    window.addEventListener('wheel', this._wh, { passive: true });
    window.addEventListener('blur', this._blur);
    document.addEventListener('pointerlockchange', this._plc);
    this._ctx = e => e.preventDefault();
    this.el.addEventListener('contextmenu', this._ctx);
  }

  async lock() {
    if (this.locked) return true;
    if (this.touchMode) {
      this.locked = true;
      this.onLockChange?.(true);
      try {
        if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
        await screen.orientation?.lock?.('landscape');
      } catch { /* not allowed everywhere (iOS) */ }
      return true;
    }
    try {
      // unadjustedMovement gives raw input (no OS acceleration) where supported.
      await this.el.requestPointerLock({ unadjustedMovement: true });
    } catch {
      try { await this.el.requestPointerLock(); } catch { return false; }
    }
    return true;
  }

  unlock() {
    if (this.touchMode) {
      if (this.locked) { this.locked = false; this.releaseAll(); this.onLockChange?.(false); }
      return;
    }
    if (document.pointerLockElement) document.exitPointerLock();
  }

  releaseAll() {
    this.keys.clear();
    this.mouse.left = this.mouse.right = this.mouse.middle = false;
    this.dx = this.dy = 0;
  }

  consumeMouse() {
    const d = [this.dx, this.dy];
    this.dx = this.dy = 0;
    return d;
  }

  consumePressed(code) {
    if (this.pressedOnce.has(code)) { this.pressedOnce.delete(code); return true; }
    return false;
  }

  clearPressed() { this.pressedOnce.clear(); }

  down(code) { return this.keys.has(code); }

  moveAxes() {
    let mx = 0, mz = 0;
    if (this.down('KeyW') || this.down('ArrowUp')) mz += 1;
    if (this.down('KeyS') || this.down('ArrowDown')) mz -= 1;
    if (this.down('KeyD') || this.down('ArrowRight')) mx += 1;
    if (this.down('KeyA') || this.down('ArrowLeft')) mx -= 1;
    mx += this.touchAxes[0]; mz += this.touchAxes[1];
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    return [mx, mz];
  }

  buttons() {
    let b = 0;
    if (!this.locked) return 0;
    if (this.down('Space')) b |= BTN.JUMP;
    if (this.down('ShiftLeft') || this.down('ShiftRight')) b |= BTN.SPRINT;
    if (this.down('KeyC') || this.down('ControlLeft')) b |= BTN.CROUCH;
    if (this.mouse.left) b |= BTN.FIRE;
    if (this.mouse.right) b |= BTN.ADS;
    if (this.down('KeyR')) b |= BTN.RELOAD;
    if (this.down('KeyG') || this.mouse.middle) b |= BTN.NADE;
    return b;
  }

  dispose() {
    window.removeEventListener('keydown', this._kd);
    window.removeEventListener('keyup', this._ku);
    window.removeEventListener('mousedown', this._md);
    window.removeEventListener('mouseup', this._mu);
    window.removeEventListener('mousemove', this._mm);
    window.removeEventListener('wheel', this._wh);
    window.removeEventListener('blur', this._blur);
    document.removeEventListener('pointerlockchange', this._plc);
    this.el.removeEventListener('contextmenu', this._ctx);
  }
}
