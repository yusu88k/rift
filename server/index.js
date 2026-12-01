// RIFT multiplayer server: Express (static dist + health) + Socket.io rooms.
// Each room is a shared/room.js GameRoom — the exact simulation the client
// predicts with — ticked at TICK_RATE.
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { GameRoom, MODES } from '../src/shared/room.js';
import { TICK_RATE, MATCH } from '../src/shared/constants.js';
import { MAPS } from '../src/shared/maps.js';
import { AccountStore, rateLimiter } from './accounts.js';

const PORT = Number(process.env.PORT) || 3001;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const MAX_ROOMS = 60;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true },
  maxHttpBufferSize: 64 * 1024,
  pingInterval: 5000,
  pingTimeout: 8000,
  // WebSocket compression with context takeover: consecutive JSON snapshots
  // are near-identical, measured 40.7 -> 5.1 KB/s per client (10 players).
  perMessageDeflate: { threshold: 256, zlibDeflateOptions: { level: 3 }, concurrencyLimit: 16 },
});

const rooms = new Map(); // id -> GameRoom

function makeCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    if (![...rooms.values()].some(r => r.code === c)) return c;
  }
}

function createRoom({ isPublic, code, mapId, mode = 'ffa', bots = 0, botSkill = 'normal' }) {
  const room = new GameRoom({
    id: code ? `priv_${code}` : `pub_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    code: code || null,
    isPublic,
    mapId: MAPS[mapId] ? mapId : undefined,
    rotate: isPublic || !MAPS[mapId],
    mode: MODES[mode] ? mode : 'ffa',
    botSkill: ['easy', 'normal', 'hard'].includes(botSkill) ? botSkill : 'normal',
    // Private rooms: host chooses how many bots fill the room (0 = humans only).
    targetPlayers: isPublic ? MATCH.publicTargetPlayers : Math.max(0, Math.min(10, bots | 0)),
    onEmpty: r => setTimeout(() => { if (r.humanCount === 0) rooms.delete(r.id); }, 30000),
  });
  rooms.set(room.id, room);
  return room;
}

function findPublicRoom(mode = 'ffa') {
  if (!MODES[mode]) mode = 'ffa';
  let best = null;
  for (const r of rooms.values()) {
    if (!r.isPublic || r.isFull || r.mode !== mode) continue;
    if (!best || r.humanCount > best.humanCount) best = r;
  }
  return best || createRoom({ isPublic: true, mode });
}

io.on('connection', socket => {
  let room = null;
  let lastMsg = 0;
  let burst = 0;

  socket.on('join', (req, ack) => {
    if (typeof ack !== 'function') return;
    if (room) return ack({ ok: false, error: 'Zaten bir odadasın' });
    try {
      const info = req?.info && typeof req.info === 'object' ? { name: req.info.name, primary: req.info.primary, camo: req.info.camo } : {};
      if (req?.create) {
        if (rooms.size >= MAX_ROOMS) return ack({ ok: false, error: 'Sunucu dolu' });
        room = createRoom({ isPublic: false, code: makeCode(), mapId: typeof req.map === 'string' ? req.map : undefined, mode: req.mode, bots: Number(req.bots) || 0, botSkill: req.botSkill });
      } else if (typeof req?.room === 'string' && req.room !== 'public') {
        const code = req.room.toUpperCase().slice(0, 5);
        room = [...rooms.values()].find(r => r.code === code) || null;
        if (!room) return ack({ ok: false, error: 'Oda bulunamadı' });
        if (room.isFull) { room = null; return ack({ ok: false, error: 'Oda dolu' }); }
      } else {
        room = findPublicRoom(req?.mode);
      }
      room.addClient(socket.id, info, (type, data) => socket.emit('msg', type, data));
      ack({ ok: true, code: room.code, room: room.id });
    } catch (e) {
      console.error('[join]', e);
      room = null;
      ack({ ok: false, error: 'Sunucu hatası' });
    }
  });

  socket.on('msg', (type, data) => {
    if (!room || typeof type !== 'string') return;
    // Coarse flood guard: clients send ~60 msgs/s.
    const now = Date.now();
    if (now - lastMsg > 1000) { lastMsg = now; burst = 0; }
    if (++burst > 240) return;
    try {
      room.onMessage(socket.id, type, data);
      if (type === 'ping') {
        const p = room.players.get(`p_${socket.id}`);
        if (p && data && Number.isFinite(data.rtt)) p.ping = Math.max(0, Math.min(999, Math.round(data.rtt)));
      }
    } catch (e) {
      console.error('[msg]', type, e);
    }
  });

  socket.on('disconnect', () => {
    if (room) room.removeClient(socket.id);
    room = null;
  });
});

// Fixed-step tick loop for every room (drift corrected).
const STEP = 1 / TICK_RATE;
let acc = 0;
let prev = process.hrtime.bigint();
setInterval(() => {
  const now = process.hrtime.bigint();
  acc += Number(now - prev) / 1e9;
  prev = now;
  if (acc > 0.25) acc = 0.25;
  while (acc >= STEP) {
    for (const r of rooms.values()) {
      try { r.update(STEP); } catch (e) { console.error('[tick]', r.id, e); }
    }
    acc -= STEP;
  }
}, 1000 / TICK_RATE / 2);

// Room browser: public rooms plus private ones (codes are shareable anyway).
// ------------------------------------------------------------ accounts API
// DATA_DIR holds accounts.json (mount a volume there in production).
const accounts = new AccountStore(path.join(process.env.DATA_DIR || path.join(ROOT, 'data'), 'accounts.json'));
// Behind a reverse proxy set TRUST_PROXY=1 so req.ip is the client, not the proxy.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
const authLimit = rateLimiter(10, 5 * 60 * 1000);
const saveLimit = rateLimiter(40, 60 * 1000);
const api = express.Router();
api.use(express.json({ limit: '8kb' }));
const bearer = req => (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
const guard = (limit, bucket) => (req, res, next) => (limit(`${bucket}:${req.ip}`) ? next() : res.status(429).json({ ok: false, error: 'Çok fazla deneme, biraz bekle' }));
const wrap = fn => async (req, res) => {
  try {
    const r = await fn(req);
    res.status(r.error ? (r.auth === false ? 401 : 400) : 200).json({ ok: !r.error, ...r });
  } catch (e) {
    console.error('[api]', e.message);
    res.status(500).json({ ok: false, error: 'Sunucu hatası' });
  }
};
api.post('/register', guard(authLimit, 'auth'), wrap(req => accounts.register(req.body?.name, req.body?.password, req.body?.profile)));
api.post('/login', guard(authLimit, 'auth'), wrap(req => accounts.login(req.body?.name, req.body?.password)));
api.get('/me', wrap(req => { const u = accounts.userFor(bearer(req)); return u ? { name: u.name, profile: u.profile } : { error: 'Oturum geçersiz', auth: false }; }));
api.put('/profile', guard(saveLimit, 'save'), wrap(req => accounts.saveProfile(bearer(req), req.body?.profile)));
api.post('/logout', wrap(req => { accounts.logout(bearer(req)); return {}; }));
app.use('/api', api);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { try { accounts.flush(); } finally { process.exit(0); } });

app.get('/rooms', (_req, res) => {
  res.json([...rooms.values()].map(r => ({
    code: r.code, public: r.isPublic, mode: r.mode, map: r.mapId,
    humans: r.humanCount, bots: r.players.size - r.humanCount, max: r.maxPlayers, state: r.matchState,
    timeLeft: Math.round(r.matchT),
  })).sort((a, b) => b.humans - a.humans).slice(0, 50));
});

app.get('/health', (_req, res) => {
  let players = 0;
  for (const r of rooms.values()) players += r.humanCount;
  res.json({ ok: true, rooms: rooms.size, players, tickRate: TICK_RATE });
});

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST, { maxAge: '1h', index: 'index.html' }));
  app.get(/^\/(?!socket\.io|health|api\/).*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html')));
}

server.listen(PORT, () => {
  console.log(`[rift] server listening on :${PORT} (tick ${TICK_RATE} Hz)${fs.existsSync(DIST) ? ' — serving dist/' : ''}`);
});
