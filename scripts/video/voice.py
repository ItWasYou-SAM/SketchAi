# Generates the narration with Piper (offline neural TTS) and writes per-line WAVs + durations.
#   .venv-tts/bin/python scripts/video/voice.py
import json, subprocess, sys, wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / '.video-build' / 'vo'
OUT.mkdir(parents=True, exist_ok=True)
MODEL = ROOT / '.tts-voices' / 'en_US-ryan-high.onnx'
LINES = json.loads((ROOT / 'scripts' / 'video' / 'narration.json').read_text())
PIPER = ROOT / '.venv-tts' / 'bin' / 'piper'

durs = []
for i, text in enumerate(LINES):
    f = OUT / f'{i:02d}.wav'
    subprocess.run([str(PIPER), '-m', str(MODEL), '--length_scale', '1.0', '--sentence_silence', '0.3', '-f', str(f)], input=text.encode(), check=True, capture_output=True)
    # trim leading/trailing silence so lines can be placed tightly on the edit
    t = OUT / f'{i:02d}.trim.wav'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(f), '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=0.04', str(t)], check=True)
    t.replace(f)
    with wave.open(str(f)) as w:
        durs.append(round(w.getnframes() / w.getframerate(), 3))
    print(f'{durs[-1]:5.2f}s  {text}')
(OUT / 'durations.json').write_text(json.dumps(durs))
print('total', round(sum(durs), 2))
