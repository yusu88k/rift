"""Turns artifacts/cinema/frames (exact 60 fps) into the final trailer:
128 BPM synthesised score (cuts are already on the beat), gun + impact hits on
every slow-mo kill, whooshes on cuts. Output: artifacts/cinema/rift-cinematic.mp4
Usage: python tools/edit-cinema.py
"""
import json, subprocess, wave, os
import numpy as np
from scipy.signal import lfilter, butter

OUT = 'artifacts/cinema'
meta = json.load(open(f'{OUT}/cuts.json'))
FPS = meta['fps']
total = meta['frames'] / FPS
SR = 44100
N = int(SR * (total + 0.5))
beat = 60 / 128
mix = np.zeros(N)
rng = np.random.default_rng(3)
tt = np.arange(N) / SR

def env(n, a=0.002, d=0.2):
    x = np.arange(n) / SR
    return np.minimum(1, x / a) * np.exp(-x / d)
def place(sig, at, gain=1.0):
    i = int(at * SR)
    if i < 0 or i >= N: return
    j = min(N, i + len(sig)); mix[i:j] += sig[: j - i] * gain
def filt(x, fc, kind):
    b, a = butter(2, fc / (SR / 2), kind); return lfilter(b, a, x)
def mtof(m): return 440 * 2 ** ((m - 69) / 12)

kx = np.arange(int(0.4 * SR)) / SR
kick = np.sin(2 * np.pi * (42 * kx + 120 * (1 - np.exp(-kx * 28)) / 28)) * np.exp(-kx * 8)
clap = filt(rng.standard_normal(int(0.2 * SR)), 1000, 'high') * env(int(0.2 * SR), 0.001, 0.06)
hat = filt(rng.standard_normal(int(0.05 * SR)), 7500, 'high') * env(int(0.05 * SR), 0.0005, 0.014)
prog = [41, 41, 44, 39, 41, 41, 46, 44]
bars = int(total / (beat * 4)) + 2
for bar in range(bars):
    root = prog[bar % len(prog)]
    intro = bar < 2
    for b in range(4):
        tb = (bar * 4 + b) * beat
        place(kick, tb, 0.95 if not intro or b == 0 else 0)
        if not intro:
            if b in (1, 3): place(clap, tb, 0.4)
            place(hat, tb + beat / 2, 0.2); place(hat, tb + beat * 0.75, 0.08)
        n = int(beat * 0.42 * SR); x = np.arange(n) / SR
        for half in (0.5, 0.75) if not intro else (0.5,):
            saw = 2 * ((x * mtof(root - 12)) % 1) - 1
            place(filt(saw, 520, 'low') * env(n, 0.004, 0.1), tb + beat * half, 0.3)
    if bar >= 1:
        chord = [root + 12, root + 16 if bar % 2 else root + 15, root + 19, root + 24]
        for s16 in range(16):
            n = int(beat / 4 * 0.85 * SR); x = np.arange(n) / SR
            f = mtof(chord[(s16 * 3) % 4] + 12)
            sig = np.sign(np.sin(2 * np.pi * f * x)) * 0.45 + np.sin(4 * np.pi * f * x) * 0.3
            place(filt(sig, 2600, 'low') * env(n, 0.002, 0.05), bar * 4 * beat + s16 * beat / 4, 0.055)
# Riser into the first drop and a sub hit on the drop.
rn = int(beat * 8 * SR)
riser = filt(rng.standard_normal(rn), 2000, 'high') * np.linspace(0, 1, rn) ** 2
place(riser, 0, 0.12)

def load(p):
    with wave.open(p) as w:
        d = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float) / 32768; sr = w.getframerate()
    return np.interp(np.arange(0, len(d), sr / SR), np.arange(len(d)), d)
shots = [load(f'public/audio/{n}.wav') for n in ('sniper-1', 'sniper-2', 'smg-1')]
for i, k in enumerate(meta['kills']):
    place(shots[i % 2], k, 0.8)
    sub = np.sin(2 * np.pi * 50 * kx) * np.exp(-kx * 5)
    place(sub, k + 0.02, 0.7)
    tail = filt(rng.standard_normal(int(1.2 * SR)), 300, 'low') * env(int(1.2 * SR), 0.01, 0.4)
    place(tail, k, 0.5)
for c in meta['cuts'][1:]:
    wn = int(0.35 * SR)
    place(filt(rng.standard_normal(wn), 2500, 'low') * np.hanning(wn), c['t'] - 0.2, 0.18)
mix *= 0.92 / np.max(np.abs(mix))
fo = int(2 * SR); mix[-fo:] *= np.linspace(1, 0, fo)
with wave.open(f'{OUT}/score.wav', 'w') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(mix, -1, 1) * 32767).astype(np.int16).tobytes())

subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', os.environ.get('FRAMES_DIR', f'{OUT}/frames') + '/f%06d.jpg', '-i', f'{OUT}/score.wav',
                '-vf', f'fade=t=in:st=0:d=0.5,fade=t=out:st={total - 1.2:.2f}:d=1.2,format=yuv420p',
                '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-tune', 'film', '-r', str(FPS), '-movflags', '+faststart',
                '-c:a', 'aac', '-b:a', '192k', '-shortest', f'{OUT}/rift-cinematic.mp4'], check=True)
print(json.dumps({'seconds': round(total, 1), 'kills': len(meta['kills']), 'cuts': len(meta['cuts'])}))
