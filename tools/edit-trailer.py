"""Edits artifacts/trailer/raw.webm into a finished trailer:
cuts the scripted segments, joins them with crossfades, synthesises a
128 BPM soundtrack (+ whooshes / gun hits on cuts) and encodes H.264 MP4.
Usage: python tools/edit-trailer.py   (needs ffmpeg on PATH, numpy, scipy)
"""
import json, subprocess, os, wave
import numpy as np
from scipy.signal import lfilter, butter

OUT = 'artifacts/trailer'
SEG = json.load(open(f'{OUT}/segments.json'))
FRAMES = json.load(open(f'{OUT}/frames.json'))
T0 = FRAMES[0]['ts']
# Assemble the screencast frames (variable rate) into a constant 30 fps master.
with open(f'{OUT}/frames.txt', 'w') as fl:
    for i, f in enumerate(FRAMES):
        nxt = FRAMES[i + 1]['ts'] if i + 1 < len(FRAMES) else f['ts'] + 1 / 30
        fl.write(f"file 'frames/{f['file']}'\nduration {max(0.001, nxt - f['ts']):.4f}\n")
    fl.write(f"file 'frames/{FRAMES[-1]['file']}'\n")
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', f'{OUT}/frames.txt',
                '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', f'{OUT}/master.mp4'], check=True)
t = {s['name']: s['epoch'] - T0 for s in SEG}
ORDER = ['intro', 'lobby', 'tutorial', 'ffa', 'move', 'nade', 'docks', 'char', 'tdm', 'gg', 'outro']
# (start offset, end offset) tweaks per segment in seconds.
TRIM = {'intro': (0.0, 0.0), 'lobby': (0.2, 0.0), 'tutorial': (0.6, 0.0), 'ffa': (0.3, 0.0), 'docks': (0.2, 0.0), 'char': (0.2, 0.0), 'tdm': (0.3, 0.0), 'gg': (0.3, 0.0)}
XF = 0.4
clips = []
for name in ORDER:
    a, b = t[name], t[name + '_end']
    da, db = TRIM.get(name, (0.0, 0.0))
    clips.append((name, a + da, b + db))

# ---------------------------------------------------------------- video
inputs, filters = [], []
for i, (name, a, b) in enumerate(clips):
    inputs += ['-ss', f'{a:.3f}', '-to', f'{b:.3f}', '-i', f'{OUT}/master.mp4']
    filters.append(f'[{i}:v]fps=30,scale=1920:1080:flags=lanczos,setsar=1,format=yuv420p,settb=AVTB,setpts=PTS-STARTPTS[v{i}]')
cur, offset = 'v0', clips[0][2] - clips[0][1]
cut_times = []
for i in range(1, len(clips)):
    dur = clips[i][2] - clips[i][1]
    off = offset - XF
    cut_times.append(off + XF / 2)
    trans = 'fadewhite' if clips[i][0] in ('ffa', 'tdm', 'gg') else 'smoothleft' if clips[i][0] in ('lobby', 'docks') else 'fade'
    filters.append(f'[{cur}][v{i}]xfade=transition={trans}:duration={XF}:offset={off:.3f}[x{i}]')
    cur = f'x{i}'
    offset = off + dur
total = offset
filters.append(f'[{cur}]fade=t=in:st=0:d=0.6,fade=t=out:st={total - 1.0:.3f}:d=1.0[vout]')

# ---------------------------------------------------------------- music
SR = 44100
N = int(SR * (total + 0.5))
bpm = 128
beat = 60 / bpm
mix = np.zeros(N)
rng = np.random.default_rng(7)
tt = np.arange(N) / SR

def env(n, a=0.002, d=0.2):
    x = np.arange(n) / SR
    return np.minimum(1, x / a) * np.exp(-x / d)

def place(sig, at, gain=1.0):
    i = int(at * SR)
    if i >= N: return
    j = min(N, i + len(sig))
    mix[i:j] += sig[: j - i] * gain

def lp(x, fc):
    b, a = butter(2, fc / (SR / 2), 'low')
    return lfilter(b, a, x)

def hp(x, fc):
    b, a = butter(2, fc / (SR / 2), 'high')
    return lfilter(b, a, x)

kick_n = int(0.35 * SR)
kx = np.arange(kick_n) / SR
kick = np.sin(2 * np.pi * (45 * kx + 110 * (1 - np.exp(-kx * 30)) / 30)) * np.exp(-kx * 9)
clap = hp(rng.standard_normal(int(0.18 * SR)), 900) * env(int(0.18 * SR), 0.001, 0.05)
hat = hp(rng.standard_normal(int(0.05 * SR)), 7000) * env(int(0.05 * SR), 0.0005, 0.012)
notes = [41, 41, 44, 39]  # F, F, Ab, Eb (MIDI) per bar
def mtof(m): return 440 * 2 ** ((m - 69) / 12)

bars = int(total / (beat * 4)) + 2
intro_beats = 8  # sparse first 2 bars
for bar in range(bars):
    root = notes[bar % 4]
    for b in range(4):
        tb = (bar * 4 + b) * beat
        beat_i = bar * 4 + b
        if beat_i >= intro_beats or b == 0: place(kick, tb, 0.9)
        if beat_i >= intro_beats and b in (1, 3): place(clap, tb, 0.35)
        if beat_i >= intro_beats:
            for h in (0.5,): place(hat, tb + h * beat, 0.18)
            place(hat, tb, 0.07)
        # Bass: offbeat saw.
        n = int(beat * 0.45 * SR)
        f = mtof(root - 12)
        x = np.arange(n) / SR
        saw = 2 * ((x * f) % 1) - 1
        place(lp(saw, 600) * env(n, 0.005, 0.12), tb + beat * 0.5, 0.28 if beat_i >= intro_beats else 0.12)
    # Arp on 16ths in the chord.
    chord = [root + 12, root + 15, root + 19, root + 24]
    for s16 in range(16):
        if bar < 1: continue
        tb = bar * 4 * beat + s16 * beat / 4
        n = int(beat / 4 * 0.9 * SR)
        f = mtof(chord[s16 % 4] + 12)
        x = np.arange(n) / SR
        sq = np.sign(np.sin(2 * np.pi * f * x)) * 0.5 + np.sin(2 * np.pi * f * 2 * x) * 0.3
        place(lp(sq, 2400) * env(n, 0.003, 0.06), tb, 0.06)
# Pad swell under everything.
pad = np.zeros(N)
for k, m in enumerate([53, 56, 60]):
    pad += np.sin(2 * np.pi * mtof(m) * tt + k) * 0.5
pad = lp(pad, 900) * (0.5 + 0.5 * np.sin(2 * np.pi * tt / (beat * 8)))
mix += pad * 0.05

# SFX on cuts: whoosh + a gunshot sample.
def load_wav(p):
    with wave.open(p) as w:
        d = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float64) / 32768
        sr = w.getframerate()
    idx = np.arange(0, len(d), sr / SR)
    return np.interp(idx, np.arange(len(d)), d)
shots = [load_wav(f'public/audio/{n}.wav') for n in ('sniper-1', 'smg-1', 'pistol-1')]
for i, c in enumerate(cut_times):
    wn = int(0.5 * SR)
    sweep = lp(rng.standard_normal(wn), 3000) * np.hanning(wn)
    place(sweep, c - 0.3, 0.25)
    place(shots[i % len(shots)], c, 0.55)
mix *= 0.9 / max(1e-6, np.max(np.abs(mix)))
fade = np.ones(N)
fo = int(1.5 * SR)
fade[-fo:] = np.linspace(1, 0, fo)
mix *= fade
pcm = (np.clip(mix, -1, 1) * 32767).astype(np.int16)
with wave.open(f'{OUT}/music.wav', 'w') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())

# ---------------------------------------------------------------- encode
cmd = ['ffmpeg', '-y', '-loglevel', 'error', *inputs, '-i', f'{OUT}/music.wav',
       '-filter_complex', ';'.join(filters), '-map', '[vout]', '-map', f'{len(clips)}:a',
       '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-tune', 'film', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
       '-c:a', 'aac', '-b:a', '192k', '-shortest', f'{OUT}/rift-trailer.mp4']
subprocess.run(cmd, check=True)
print(json.dumps({'duration': round(total, 1), 'clips': [(c[0], round(c[2] - c[1], 1)) for c in clips]}))
