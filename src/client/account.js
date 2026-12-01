// Optional online account: mirrors the local Profile to the server so XP,
// coins and cosmetics follow the player. Guest play keeps working without it.
const TOKEN_KEY = 'rift.token';

export class Account {
  constructor(profile, baseUrl = '') {
    this.profile = profile;
    this.base = baseUrl;
    this.name = null;
    this.onChange = null;
    this.onRejected = null;
    try { this.token = localStorage.getItem(TOKEN_KEY); } catch { this.token = null; }
    this._t = null;
    this._applying = false;
    profile.onChange(() => { if (this.name && !this._applying) this.sync(); });
  }

  get loggedIn() { return !!this.name; }

  async _req(method, path, body) {
    const res = await fetch(`${this.base}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON (no server) */ }
    if (!data) throw new Error('Sunucuya ulaşılamadı');
    return { status: res.status, ...data };
  }

  _apply(r) {
    this.name = r.name;
    this._applying = true;
    try { this.profile.load(r.profile); } finally { this._applying = false; }
    this.onChange?.();
  }

  _setToken(t) {
    this.token = t;
    try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
  }

  // Resume a saved session on startup.
  async restore() {
    if (!this.token) return false;
    try {
      const r = await this._req('GET', '/me');
      if (r.ok) { this._apply(r); return true; }
      if (r.status === 401) this._setToken(null);
    } catch { /* offline: stay a guest for now */ }
    return false;
  }

  async register(name, password) {
    // New accounts take over this device's guest progress (server caps it).
    const r = await this._req('POST', '/register', { name, password, profile: this.profile.data });
    if (!r.ok) throw new Error(r.error || 'Kayıt başarısız');
    this._setToken(r.token);
    this._apply(r);
  }

  async login(name, password) {
    const r = await this._req('POST', '/login', { name, password });
    if (!r.ok) throw new Error(r.error || 'Giriş başarısız');
    this._setToken(r.token);
    this._apply(r);
  }

  async logout() {
    try { await this._req('POST', '/logout'); } catch { /* best effort */ }
    this._setToken(null);
    this.name = null;
    this.onChange?.();
  }

  // Debounced upload of the local profile.
  sync() {
    if (!this.name) return;
    clearTimeout(this._t);
    this._t = setTimeout(async () => {
      try {
        const r = await this._req('PUT', '/profile', { profile: this.profile.data });
        if (r.status === 401) { this._setToken(null); this.name = null; this.onChange?.(); return; }
        if (!r.ok && r.profile) { this._apply(r); this.onRejected?.(r.error); }
      } catch { /* retry on the next change */ }
    }, 1200);
  }
}
