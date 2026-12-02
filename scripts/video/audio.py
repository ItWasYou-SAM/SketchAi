# Sound design for the cinematic cut, synthesized from scratch on the edit's timeline:
# a chord pad that changes with each chapter, a soft pulse, whooshes on chapter cuts, UI ticks on
# real clicks, a riser into the build and an impact on the end card. The narration is mixed on top
# and the bed ducks under the voice.
import json, math, random, subprocess, wave, struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
B = ROOT / '.video-build'
tl = json.loads((B / 'timeline.json').read_text())
SR = 44100
T = tl['total']
n = int(T * SR) + SR
L = [0.0] * n
Rr = [0.0] * n
random.seed(7)

def add(i, l, r=None):
    if 0 <= i < n:
        L[i] += l
        Rr[i] += l if r is None else r

# ---- pad: one chord per chapter (A minor feel), slow swells, slight stereo detune
CHORDS = [[110, 164.81, 220, 261.63], [87.31, 130.81, 174.61, 220], [98, 146.83, 196, 246.94], [110, 164.81, 220, 329.63],
          [87.31, 130.81, 174.61, 261.63], [98, 146.83, 196, 293.66], [110, 164.81, 220, 277.18], [110, 164.81, 220, 277.18]]
starts = [0.0] + [c['start'] for c in tl['chapters']] + [tl['endStart']]
def chord_at(t):
    k = 0
    for j, s in enumerate(starts):
        if t >= s: k = j
    return k
for i in range(int(T * SR)):
    t = i / SR
    k = chord_at(t)
    since = t - starts[k]
    xf = min(1.0, since / 0.6)
    amp = 0.05 * (0.75 + 0.25 * math.sin(2 * math.pi * 0.2 * t))
    vl = vr = 0.0
    for ci, chord in ((k, CHORDS[min(k, len(CHORDS) - 1)]), (k - 1, CHORDS[max(0, k - 1)])):
        w = xf if ci == k else (1 - xf)
        if w <= 0: continue
        for m, f in enumerate(chord):
            g = w * (0.9 if m == 0 else 0.55)
            vl += g * math.sin(2 * math.pi * f * t)
            vr += g * math.sin(2 * math.pi * f * 1.003 * t + 0.4)
    L[i] += amp * vl
    Rr[i] += amp * vr

# ---- pulse (96 bpm) during the build: soft kick + off-beat hats
beat = 60 / 96
t = tl['introEnd']
lp = 0.0
while t < tl['endStart']:
    i0 = int(t * SR)
    for j in range(int(0.35 * SR)):
        tt = j / SR
        f = 40 + 60 * math.exp(-tt * 30)
        add(i0 + j, 0.32 * math.sin(2 * math.pi * f * tt) * math.exp(-tt * 9))
    h0 = int((t + beat / 2) * SR)
    prev = 0.0
    for j in range(int(0.05 * SR)):
        x = random.uniform(-1, 1)
        hp = x - prev; prev = x
        add(h0 + j, 0.035 * hp * math.exp(-j / SR * 70), 0.03 * hp * math.exp(-j / SR * 70))
    t += beat

def noise_burst(at, dur, gain, cutoff_from, cutoff_to, attack=0.12):
    i0 = int(at * SR)
    y = 0.0
    for j in range(int(dur * SR)):
        u = j / (dur * SR)
        fc = cutoff_from + (cutoff_to - cutoff_from) * u
        a = 1 - math.exp(-2 * math.pi * fc / SR)
        y += a * (random.uniform(-1, 1) - y)
        env = min(1, (j / SR) / attack) * (1 - u) ** 2
        pan = 0.5 + 0.4 * math.sin(math.pi * u)
        add(i0 + j, gain * env * y * (1 - pan) * 2, gain * env * y * pan * 2)

# ---- riser into the build, whooshes on every chapter cut
noise_burst(0.7, tl['introEnd'] - 0.7, 0.22, 300, 6000, attack=1.1)
for c in tl['chapters'][1:]:
    noise_burst(c['start'] - 0.22, 0.6, 0.2, 5000, 400)
noise_burst(tl['endStart'] - 0.3, 0.7, 0.24, 6000, 300)

# ---- UI ticks on real clicks (only where the footage is not flying by)
for c in tl['clicks']:
    if c['speed'] > 5: continue
    i0 = int(c['at'] * SR)
    for j in range(int(0.03 * SR)):
        tt = j / SR
        add(i0 + j, 0.09 * math.sin(2 * math.pi * 1900 * tt) * math.exp(-tt * 160))

# ---- a low hit on every chapter cut
for c in tl['chapters'][1:]:
    i0 = int(c['start'] * SR)
    for j in range(int(0.5 * SR)):
        tt = j / SR
        add(i0 + j, 0.28 * math.sin(2 * math.pi * (45 + 70 * math.exp(-tt * 25)) * tt) * math.exp(-tt * 7))

# ---- numbers landing: a bright two-note chime for good news, a dull thud for bad
for c in tl['chapters']:
    for j, st in enumerate(c['stats']):
        at = c['start'] + 0.9 + j * 0.3 + 1.0
        i0 = int(at * SR)
        if st['tone'] == 'good':
            for n0, f in ((0, 1318.5), (int(0.07 * SR), 1975.5)):
                for q in range(int(0.35 * SR)):
                    tt = q / SR
                    add(i0 + n0 + q, 0.07 * math.sin(2 * math.pi * f * tt) * math.exp(-tt * 9), 0.06 * math.sin(2 * math.pi * f * 1.002 * tt) * math.exp(-tt * 9))
        elif st['tone'] == 'bad':
            for q in range(int(0.4 * SR)):
                tt = q / SR
                add(i0 + q, 0.3 * math.sin(2 * math.pi * (70 - 30 * tt) * tt) * math.exp(-tt * 8) + 0.05 * random.uniform(-1, 1) * math.exp(-tt * 30))

# ---- impact on the end card
i0 = int(tl['endStart'] * SR)
for j in range(int(1.4 * SR)):
    tt = j / SR
    add(i0 + j, 0.5 * math.sin(2 * math.pi * (38 + 40 * math.exp(-tt * 12)) * tt) * math.exp(-tt * 3.2))

# ---- duck the bed under the narration (−9 dB, smoothed), fade in/out
vo = tl['vo']
duck = [1.0] * n
for v in vo:
    a, b = int((v['at'] - 0.08) * SR), int((v['at'] + v['dur'] + 0.1) * SR)
    for i in range(max(0, a), min(n, b)):
        duck[i] = 0.355
sm = 1.0
k = 1 - math.exp(-1 / (0.12 * SR))
for i in range(n):
    sm += k * (duck[i] - sm)
    fade = min(1, i / (0.4 * SR)) * max(0, min(1, (T - i / SR) / 0.5))
    L[i] *= sm * fade
    Rr[i] *= sm * fade

with wave.open(str(B / 'bed.wav'), 'w') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(b''.join(struct.pack('<hh', int(max(-1, min(1, l)) * 32000), int(max(-1, min(1, r)) * 32000)) for l, r in zip(L, Rr)))

# ---- mix narration (slight warmth + room) over the bed, loudness-normalised for web
args = ['ffmpeg', '-v', 'error', '-y', '-i', str(B / 'bed.wav')]
for v in vo: args += ['-i', v['file']]
chains, labels = [], []
for j, v in enumerate(vo):
    d = int(v['at'] * 1000)
    chains.append(f"[{j + 1}:a]aresample=44100,aformat=channel_layouts=stereo,highpass=f=70,equalizer=f=180:t=q:w=1:g=2,aecho=0.8:0.7:28:0.12,adelay={d}|{d},volume=1.6[v{j}]")
    labels.append(f'[v{j}]')
chains.append(f"[0:a]{''.join(labels)}amix=inputs={len(vo) + 1}:normalize=0,atrim=0:{T:.3f},loudnorm=I=-16:TP=-1.5:LRA=11[out]")
args += ['-filter_complex', ';'.join(chains), '-map', '[out]', '-ar', '48000', str(B / 'mix.wav')]
subprocess.run(args, check=True)
print('audio →', B / 'mix.wav')
