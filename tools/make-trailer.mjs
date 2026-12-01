// One-command trailer: `npm run trailer`
// Starts the dev server if needed, captures (tools/cinema.mjs), scores the
// take against the quality bar, retries bad takes, edits the best one
// (tools/edit-cinema.py) and writes artifacts/cinema/rift-cinematic.mp4.
// Options: --tries=N (default 4)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const tries = Number((process.argv.find(a => a.startsWith('--tries=')) || '--tries=8').split('=')[1]);
const BAR = { empty: 0.01, block: 0.01, tiny: 0.1, minKills: 15, gpMin: 0.18, gpMax: 0.42 };
const up = async () => { try { return (await fetch('http://localhost:5173/health')).ok; } catch { return false; } };

let server = null;
if (!(await up())) {
  console.log('[trailer] starting dev server…');
  server = spawn(process.execPath, ['tools/dev.mjs'], { stdio: 'ignore' });
  for (let i = 0; i < 60 && !(await up()); i++) await new Promise(r => setTimeout(r, 500));
  if (!(await up())) { console.error('[trailer] dev server did not start'); process.exit(1); }
}

function score(meta) {
  const q = meta.quality, n = Math.max(1, q.frames - q.titles);
  const r = { tiny: (q.tiny || 0) / n, empty: (q.dead || 0) / n, rawEmpty: q.empty / n, block: q.block / n, kills: meta.kills.length, gameplay: q.gp / n, cuts: meta.cuts.length };
  r.pass = r.tiny <= BAR.tiny && r.empty <= BAR.empty && r.block <= BAR.block && r.kills >= BAR.minKills && r.gameplay >= BAR.gpMin && r.gameplay <= BAR.gpMax;
  // 10-point score: 10 when every bar is met; each overshoot costs points.
  r.score = 10 - Math.max(0, r.empty - BAR.empty) * 150 - Math.max(0, r.block - BAR.block) * 200
    - Math.max(0, r.tiny - BAR.tiny) * 20 - Math.max(0, BAR.minKills - r.kills) * 0.3 - (r.gameplay < BAR.gpMin || r.gameplay > BAR.gpMax ? 1.5 : 0);
  r.score = Math.max(0, Math.round(r.score * 10) / 10);
  return r;
}

let best = null;
for (let t = 1; t <= tries; t++) {
  console.log(`[trailer] take ${t}/${tries}: capturing…`);
  const cap = spawnSync(process.execPath, ['tools/cinema.mjs'], { stdio: 'inherit' });
  if (cap.status !== 0) { console.error('[trailer] capture failed'); continue; }
  const meta = JSON.parse(fs.readFileSync('artifacts/cinema/cuts.json', 'utf8'));
  const r = score(meta);
  console.log(`[trailer] take ${t}: score ${r.score}/10 · empty ${(r.empty * 100).toFixed(1)}% · block ${(r.block * 100).toFixed(1)}% · tiny ${(r.tiny * 100).toFixed(1)}% · kills ${r.kills} · gameplay ${(r.gameplay * 100).toFixed(0)}% · cuts ${r.cuts}`);
  if (!best || r.score > best.score) {
    best = r;
    fs.rmSync('artifacts/cinema/best', { recursive: true, force: true });
    try { fs.renameSync('artifacts/cinema/frames', 'artifacts/cinema/best'); } catch { fs.cpSync('artifacts/cinema/frames', 'artifacts/cinema/best', { recursive: true }); }
    fs.copyFileSync('artifacts/cinema/cuts.json', 'artifacts/cinema/best.json');
  }
  if (r.pass) break;
}
if (!best) { server?.kill(); process.exit(1); }
fs.copyFileSync('artifacts/cinema/best.json', 'artifacts/cinema/cuts.json');
console.log('[trailer] editing best take…');
const ed = spawnSync('python', ['tools/edit-cinema.py'], { stdio: 'inherit', env: { ...process.env, FRAMES_DIR: 'artifacts/cinema/best' } });
for (const d of ['frames', 'best']) try { fs.rmSync(`artifacts/cinema/${d}`, { recursive: true, force: true }); } catch { /* locked: left for next run */ }
fs.writeFileSync('artifacts/cinema/report.json', JSON.stringify(best, null, 1));
console.log(`[trailer] done → artifacts/cinema/rift-cinematic.mp4 (score ${best.score}/10)`);
server?.kill();
process.exit(ed.status || 0);
