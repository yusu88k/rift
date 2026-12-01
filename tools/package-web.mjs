// Zips dist-web/ into rift-web.zip (index.html at the archive root), the
// format itch.io / CrazyGames / Poki style uploads expect.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

if (!fs.existsSync('dist-web/index.html')) throw new Error('dist-web missing: run npm run build:web');
fs.rmSync('rift-web.zip', { force: true });
// bsdtar (Windows 10+, macOS) writes zip with -a; fall back to `zip` elsewhere.
try {
  execFileSync('tar', ['-a', '-c', '-f', '../rift-web.zip', '.'], { cwd: 'dist-web', stdio: 'inherit' });
} catch {
  execFileSync('zip', ['-qr', '../rift-web.zip', '.'], { cwd: 'dist-web', stdio: 'inherit' });
}
const kb = Math.round(fs.statSync('rift-web.zip').size / 1024);
console.log(`rift-web.zip ${kb} KB`);
