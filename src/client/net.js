// Transports. Both expose: connect(info) -> Promise, send(type, data),
// update(dt), onMessage(type, data), close(), kind, ping (ms).
import { GameRoom } from '../shared/room.js';
import { TICK_RATE } from '../shared/constants.js';

// Offline: the authoritative room runs inside the page.
export class LocalTransport {
  constructor({ botCount = 5, botSkill = 'normal', map = 'rotation', mode = 'ffa', tutorial = false } = {}) {
    this.kind = 'local';
    this.ping = 0;
    this.inbox = [];
    this.onMessage = null;
    this.acc = 0;
    this.botCount = tutorial ? 0 : botCount;
    this.room = new GameRoom({ isPublic: false, targetPlayers: 0, botSkill, id: 'offline', mapId: tutorial ? 'foundry' : map, rotate: !tutorial && map === 'rotation', mode, duration: tutorial ? 1e9 : undefined });
  }
  async connect(info) {
    this.room.addClient('local', info, (type, data) => this.inbox.push([type, data]));
    // Bots join after the player so nobody is kicked to make room.
    this.room.targetPlayers = this.botCount + 1;
    this.room.syncBots();
    return true;
  }
  send(type, data) { this.room.onMessage('local', type, data); }
  update(dt) {
    this.acc += Math.min(dt, 0.25);
    const step = 1 / TICK_RATE;
    let n = 0;
    while (this.acc >= step && n++ < 15) { this.room.update(step); this.acc -= step; }
    const box = this.inbox;
    this.inbox = [];
    for (const [t, d] of box) this.onMessage?.(t, d);
  }
  close() { this.room.removeClient('local'); }
}

// Online: Socket.io to the Node server (same origin by default).
export class OnlineTransport {
  constructor({ url = '', room = 'public', create = false, map = 'rotation', mode = 'ffa', bots = 0, botSkill = 'normal' } = {}) {
    this.map = map; this.mode = mode; this.bots = bots; this.botSkill = botSkill;
    this.kind = 'online';
    this.url = url;
    this.roomReq = room;
    this.create = create;
    this.ping = 0;
    this.inbox = [];
    this.onMessage = null;
    this.onDisconnect = null;
    // QA: ?lag=80 simulates 80 ms one-way latency (+/-15% jitter) on both directions.
    this.lag = Number(new URLSearchParams(location.search).get('lag')) || 0;
  }
  _delay(fn, dir = 'out') {
    if (!this.lag) return fn();
    // FIFO per direction: jitter without ever reordering (like TCP/WebSocket).
    const q = (this[`_q_${dir}`] ??= []);
    const last = q.length ? q[q.length - 1].at : 0;
    q.push({ at: Math.max(last, performance.now() + this.lag * (0.85 + Math.random() * 0.3)), fn });
    const pump = () => {
      while (q.length && q[0].at <= performance.now() + 0.5) q.shift().fn();
      if (q.length) setTimeout(pump, Math.max(0, q[0].at - performance.now()));
    };
    if (q.length === 1) setTimeout(pump, Math.max(0, q[0].at - performance.now()));
  }
  async connect(info) {
    const { io } = await import('socket.io-client');
    this.socket = io(this.url || undefined, { transports: ['websocket'], reconnection: false, timeout: 5000 });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Sunucuya bağlanılamadı')), 6000);
      this.socket.once('connect', () => { clearTimeout(t); resolve(); });
      this.socket.once('connect_error', e => { clearTimeout(t); reject(e); });
    });
    this.socket.on('msg', (type, data) => this._delay(() => {
      if (type === 'pong') { this.ping = Math.round(performance.now() - data.c); return; }
      this.inbox.push([type, data]);
    }, 'in'));
    this.socket.on('disconnect', () => this.onDisconnect?.());
    const joined = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Odaya katılınamadı')), 6000);
      this.socket.emit('join', { room: this.roomReq, create: this.create, map: this.map, mode: this.mode, bots: this.bots, botSkill: this.botSkill, info }, res => {
        clearTimeout(t);
        if (res?.ok) resolve(res); else reject(new Error(res?.error || 'Odaya katılınamadı'));
      });
    });
    this.roomCode = joined.code;
    this.pingTimer = setInterval(() => this.send('ping', { c: performance.now(), rtt: this.ping }), 2000);
    return true;
  }
  send(type, data) { this._delay(() => this.socket?.emit('msg', type, data)); }
  update() {
    const box = this.inbox;
    this.inbox = [];
    for (const [t, d] of box) this.onMessage?.(t, d);
  }
  close() {
    clearInterval(this.pingTimer);
    this.socket?.disconnect();
  }
}

export async function serverAvailable(url = '') {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(`${url}/health`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}
