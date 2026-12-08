"""The promo film's soundtrack: a cinematic trailer score, synthesised (no samples, nothing licensed).
Hits are locked to the film's scene cuts and text reveals (see compose.html), drums build through the film,
and a beat of silence lands the "Coming soon" impact.
   python3 scripts/promo/score.py <out.wav>"""
import sys, wave
import numpy as np

SR, DUR = 48000, 58.5
N = int(SR * DUR)
t = np.arange(N) / SR
rng = np.random.default_rng(11)
L = np.zeros((N, 2))          # dry mix
VERB = np.zeros(N)            # reverb send (mono)
DUCK = np.ones(N)             # sidechain: kicks and impacts push the pad and bass down

def at(s): return int(round(s * SR))
def add(sig, start, pan=0.0, gain=1.0, verb=0.0, bus=None):
    s = at(start)
    if s < 0: sig = sig[-s:]; s = 0
    e = min(N, s + len(sig))
    if e <= s: return
    x = sig[: e - s] * gain
    (bus if bus is not None else L)[s:e, 0] += x * np.sqrt(0.5 * (1 - pan))
    (bus if bus is not None else L)[s:e, 1] += x * np.sqrt(0.5 * (1 + pan))
    VERB[s:e] += x * verb
def duck(start, depth=0.6, release=0.35):
    s = at(start); n = at(release); e = min(N, s + n)
    DUCK[s:e] = np.minimum(DUCK[s:e], 1 - depth * (1 - np.linspace(0, 1, e - s)) ** 2)
def filt(x, lo=None, hi=None, order=4):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR) + 1e-9
    g = np.ones_like(f)
    if hi: g /= 1 + (f / hi) ** order
    if lo: g /= 1 + (lo / f) ** order
    return np.fft.irfft(X * g, len(x))
def noise(sec): return rng.standard_normal(at(sec))
def tt(sec): return np.arange(at(sec)) / SR
def hz(n): return 440 * 2 ** ((n - 69) / 12)
def saw(f, x): return 2 * ((f * x) % 1) - 1

# ------------------------------------------------------------------ instruments
def kick(punch=1.0):
    x = tt(0.5)
    body = np.sin(2 * np.pi * (45 * x + 110 * (1 - np.exp(-x * 28)) / 28)) * np.exp(-x * 7)
    click = filt(noise(0.5), lo=2000) * np.exp(-x * 220) * 0.5
    return np.tanh((body + click) * 1.6 * punch)
def snare():
    x = tt(0.35)
    return filt(noise(0.35), lo=900, hi=9000) * np.exp(-x * 16) * 0.8 + np.sin(2 * np.pi * 190 * x) * np.exp(-x * 25) * 0.5
def clap():
    out = np.zeros(at(0.3)); x = tt(0.3)
    for d in (0, 0.011, 0.023):
        out[at(d):] += filt(noise(0.3 - d), lo=1200, hi=7000) * np.exp(-x[: len(out) - at(d)] * 40)
    return out * 0.6
def hat(open_=False):
    d = 0.22 if open_ else 0.05; x = tt(d)
    return filt(noise(d), lo=7000) * np.exp(-x * (14 if open_ else 80)) * 0.5
def tom(f0=110):
    x = tt(0.6)
    return np.sin(2 * np.pi * (f0 * 0.7 * x + f0 * 0.6 * (1 - np.exp(-x * 9)) / 9)) * np.exp(-x * 5)
def impact(size=1.0):
    """trailer hit: sub drop + crack + metallic ring"""
    x = tt(3.5)
    sub = np.sin(2 * np.pi * (32 * x + 70 * (1 - np.exp(-x * 5)) / 5)) * np.exp(-x * 1.3)
    crack = filt(noise(3.5), hi=3500) * np.exp(-x * 9) * 0.9
    ring = sum(np.sin(2 * np.pi * f * x) * np.exp(-x * (2 + i)) for i, f in enumerate((233, 351, 517, 811))) * 0.12
    return np.tanh((sub * 1.2 + crack + ring) * size)
def braam(notes=(33, 45, 52), dur=1.6):
    """deep brass swell: detuned saws, the filter opening then closing"""
    x = tt(dur); y = np.zeros_like(x)
    for n in notes:
        for d in (-0.12, 0, 0.11):
            y += saw(hz(n + d), x)
    # filter sweep by blending a dark and a bright version
    dark, bright = filt(y, hi=180), filt(y, hi=1400)
    k = np.clip(x / 0.25, 0, 1) * np.exp(-np.maximum(x - 0.25, 0) * 2.2)
    out = dark * (1 - k) + bright * k
    return np.tanh(out * 0.35) * np.minimum(1, x / 0.03) * np.clip((dur - x) / 0.4, 0, 1)
def swell(dur=1.0):
    """reverse cymbal / air rising into a cut"""
    x = tt(dur)
    return filt(noise(dur), lo=800, hi=12000) * (x / dur) ** 3.5 * 0.7
def pluck(note, dur=0.32):
    x = tt(dur); f = hz(note)
    return filt(saw(f, x) + 0.5 * saw(f * 1.005, x), hi=2600) * np.exp(-x * 11) * 0.35
def tick():
    x = tt(0.03)
    return filt(noise(0.03), lo=3000, hi=9000) * np.exp(-x * 160)
def riser(dur, f0=90, f1=1400):
    x = tt(dur); k = x / dur
    tone = np.sin(2 * np.pi * np.cumsum(f0 * (f1 / f0) ** k) / SR) * 0.3
    air = filt(noise(dur), lo=600, hi=11000) * 0.5
    return (tone + air) * k ** 2.4

# ------------------------------------------------------------------ the harmony
BPM = 110; BEAT = 60 / BPM; BAR = 4 * BEAT
CHORDS = [(45, [57, 60, 64, 67, 71]), (41, [53, 57, 60, 64, 69]), (36, [55, 60, 64, 67, 72]), (43, [55, 59, 62, 67, 71])]  # Am9 Fmaj7 C G
def chord_at(s): return CHORDS[int(max(0, s) / (2 * BAR)) % 4]

# pad (whole film) and sub bass (from the designs on)
pad = np.zeros(N)
s = 0.0
while s < DUR:
    n = at(min(2 * BAR, DUR - s)) + at(1.5); x = np.arange(n) / SR
    root, notes = chord_at(s + 0.01)
    c = sum(0.5 * np.sin(2 * np.pi * hz(m + d) * x) + 0.16 * saw(hz(m + d), x) for m in notes for d in (-0.08, 0, 0.08))
    c *= np.minimum(1, x / 1.2) * np.clip((n / SR - x) / 1.5, 0, 1)
    e = min(N, at(s) + n); pad[at(s):e] += c[: e - at(s)]
    s += 2 * BAR
pad = filt(pad, hi=1600) * 0.03 * np.clip(t / 1.2, 0, 1)

bass = np.zeros(N)
s = 15.3
while s < 52.6:
    root, _ = chord_at(s)
    x = tt(BEAT * 0.95)
    note = np.tanh(2.2 * (np.sin(2 * np.pi * hz(root - 12) * x) + 0.3 * saw(hz(root - 12), x))) * np.minimum(1, x / 0.01) * np.exp(-x * 1.6)
    e = min(N, at(s) + len(x)); bass[at(s):e] += note[: e - at(s)]
    s += BEAT / 2 if 32.1 <= s < 37.6 else BEAT
bass = filt(bass, hi=420) * 0.32

# ------------------------------------------------------------------ the timeline (seconds, from compose.html)
CUTS = [4.2, 8.6, 11.4, 12.7, 14.0, 15.3, 20.9, 26.5, 32.1, 37.6, 47.6, 50.3]

# 1 · intro: shimmer, logo hit, tagline hit
for i, n in enumerate([76, 79, 83, 86, 88]):
    add(pluck(n, 0.6), 0.25 + i * 0.13, pan=-0.5 + i * 0.25, gain=0.35, verb=0.6)
add(swell(0.9), 0.3)
add(impact(0.8), 1.15, gain=0.55, verb=0.5); duck(1.15)
add(tom(90), 2.1, gain=0.5, verb=0.4)
add(swell(1.2), 3.0, gain=0.8)

# 2 · the wall: big boom; half-time drums; hits on "Run it live."
add(impact(1.2), 4.2, gain=0.9, verb=0.6); duck(4.2, 0.8, 0.8)
for k, w in enumerate([4.9, 5.2, 5.55, 5.8, 6.05]):
    add(tom(140 - k * 12), w, pan=(-0.4, 0.4)[k % 2], gain=0.45, verb=0.3)
b = 4.2 + BEAT * 2
while b < 8.4:
    add(kick(0.9), b, gain=0.6); duck(b, 0.5)
    add(clap(), b + BEAT, gain=0.35, verb=0.4)
    b += BEAT * 2
add(swell(0.8), 7.8)

# 3 · count-up: a clock that speeds up, then a hit when 232 lands
add(impact(0.9), 8.6, gain=0.6, verb=0.5); duck(8.6)
c = 8.75; gap = 0.16
while c < 10.05:
    add(tick(), c, pan=float(rng.uniform(-0.3, 0.3)), gain=0.9); c += gap; gap = max(0.035, gap * 0.86)
add(kick(1.2), 10.1, gain=0.8); add(snare(), 10.1, gain=0.5, verb=0.6); duck(10.1, 0.7)
add(swell(0.7), 10.7)

# 4 · three statements: a braam each, rising
for k, s0 in enumerate([11.4, 12.7, 14.0]):
    add(braam((33 + k * 2, 45 + k * 2, 52 + k * 2), 1.3), s0, gain=0.75, verb=0.35); duck(s0, 0.7, 0.6)
    add(impact(0.7), s0, gain=0.4)
add(riser(1.3, 120, 2200), 14.0, gain=0.4)
add(swell(1.2), 14.1, gain=0.9)

# 5 · the designs: the full beat drops; arpeggio pulse; a swell + hit on every design change
add(impact(1.3), 15.3, gain=1.0, verb=0.6); duck(15.3, 0.85, 0.9)
b = 15.3
while b < 32.0:
    k = round((b - 15.3) / BEAT)
    add(kick(), b, gain=0.75); duck(b, 0.55)
    if k % 4 in (1, 3): add(snare(), b, gain=0.42, verb=0.35)
    if k % 8 == 7: add(tom(150), b + BEAT / 2, gain=0.35)
    for h in range(2): add(hat(open_=(h == 1 and k % 2 == 1)), b + h * BEAT / 2, pan=0.3, gain=0.22)
    b += BEAT
a = 15.3
while a < 32.0:
    _, notes = chord_at(a); idx = int(round((a - 15.3) / (BEAT / 4)))
    add(pluck(notes[(idx * 3) % len(notes)] + 12, 0.22), a, pan=0.45 * np.sin(idx * 0.7), gain=0.28, verb=0.35)
    a += BEAT / 4
for s0 in (20.9, 26.5):
    add(swell(1.0), s0 - 1.0, gain=0.9); add(impact(1.0), s0, gain=0.7, verb=0.5); duck(s0, 0.75, 0.6)
add(riser(1.6, 80, 1800), 30.5, gain=0.45)

# 6 · where it breaks: driving pulse, an alarm that climbs as the bottleneck appears
add(impact(1.2), 32.1, gain=0.9, verb=0.5); duck(32.1, 0.8, 0.6)
b = 32.1
while b < 37.4:
    add(kick(1.1), b, gain=0.75); duck(b, 0.5)
    for h in range(4): add(hat(), b + h * BEAT / 4, pan=-0.3, gain=0.18 + 0.05 * ((b - 32.1) / 5.3))
    if round((b - 32.1) / BEAT) % 2: add(clap(), b, gain=0.4, verb=0.3)
    b += BEAT
x = tt(5.0); k = x / 5.0
alarm = np.sin(2 * np.pi * np.cumsum(440 * 2 ** (k * 1.0) * (1 + 0.012 * np.sin(2 * np.pi * 6 * x))) / SR) * (0.5 + 0.5 * (np.sin(2 * np.pi * 4 * x) > 0)) * k ** 1.6
add(filt(np.tanh(alarm * 2), hi=3000), 32.3, gain=0.12, verb=0.3)
add(swell(1.0), 36.6, gain=0.9)

# 7 · every page: the beat comes back; a hit on every page swap
add(impact(1.0), 37.6, gain=0.75, verb=0.5); duck(37.6, 0.7)
b = 37.6
while b < 47.4:
    kk = round((b - 37.6) / BEAT)
    add(kick(), b, gain=0.7); duck(b, 0.5)
    if kk % 4 in (1, 3): add(snare(), b, gain=0.4, verb=0.35)
    for h in range(2): add(hat(), b + h * BEAT / 2, pan=0.3, gain=0.2)
    b += BEAT
for p in range(1, 8):
    s0 = 37.6 + p * 1.2
    add(tom(170 - p * 8), s0, pan=(-0.5, 0.5)[p % 2], gain=0.35, verb=0.3)
    add(swell(0.35), s0 - 0.35, gain=0.45)

# 8 · search and share: lighter groove, typing clicks, a hit on the share
add(impact(0.8), 47.6, gain=0.55, verb=0.5); duck(47.6, 0.6)
for i in range(9): add(tick(), 48.1 + i * 0.09, gain=0.7)
b = 47.6
while b < 50.6:
    add(kick(0.8), b, gain=0.55); duck(b, 0.4); add(hat(), b + BEAT / 2, gain=0.2); b += BEAT
add(impact(0.8), 50.3, gain=0.5, verb=0.5)

# 9 · roll + riser → a beat of silence → BOOM → "Coming soon." hit
r = 50.8; gap = BEAT / 2
while r < 52.55:
    add(snare(), r, gain=0.25 + 0.3 * (r - 50.8) / 1.75, verb=0.3); r += gap; gap = max(0.045, gap * 0.82)
add(riser(2.0, 70, 2600), 50.6, gain=0.55)
add(impact(1.6), 52.8, gain=1.0, verb=0.8); duck(52.8, 0.9, 1.2)
add(braam((28, 40, 47), 2.4), 52.8, gain=0.6, verb=0.4)
add(kick(1.3), 54.3, gain=0.7); add(impact(1.0), 54.3, gain=0.55, verb=0.6)
add(impact(1.1), 54.85, gain=0.7, verb=0.7); add(snare(), 54.85, gain=0.4, verb=0.8)
bell = np.zeros(at(4.5)); bx = tt(4.5)
for i, n in enumerate([69, 72, 76, 79, 83]):
    for h, a_ in ((1, 1), (2.76, 0.3), (5.4, 0.12)):
        bell += a_ * np.sin(2 * np.pi * hz(n) * h * bx) * np.exp(-bx * (1.0 + h * 0.6)) * (bx > i * 0.06)
add(bell / 5, 54.85, gain=0.5, verb=0.7)

# ------------------------------------------------------------------ mix: pad + bass under the sidechain, reverb, master
silence = 1 - ((t > 52.55) & (t < 52.8))                       # the beat of silence before the end card
music = (pad + bass) * DUCK * silence
L[:, 0] += music; L[:, 1] += np.roll(music, 300)
# reverb: a stereo decaying-noise impulse, FFT convolution
ir_n = at(2.6); irx = np.arange(ir_n) / SR
irL = rng.standard_normal(ir_n) * np.exp(-irx * 2.6); irR = rng.standard_normal(ir_n) * np.exp(-irx * 2.6)
irL, irR = filt(irL, lo=200, hi=6000), filt(irR, lo=200, hi=6000)
M = 1 << int(np.ceil(np.log2(N + ir_n)))
V = np.fft.rfft(VERB, M)
L[:, 0] += np.fft.irfft(V * np.fft.rfft(irL, M), M)[:N] * 0.012
L[:, 1] += np.fft.irfft(V * np.fft.rfft(irR, M), M)[:N] * 0.012
L *= silence[:, None] + (1 - silence[:, None]) * 0.0
L *= np.clip((DUR - t) / 1.6, 0, 1)[:, None]                  # tail fade
peak = np.max(np.abs(L))
L = np.tanh(L / peak * 1.8) / np.tanh(1.8) * 0.92                 # glue + soft limit
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((L * 32767).astype('<i2').tobytes())
print('wrote', sys.argv[1])
