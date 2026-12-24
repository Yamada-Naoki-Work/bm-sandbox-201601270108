#!/usr/bin/env python3
"""台詞ごとの WAV を1つの MP3 にまとめ、位置の表を js/game/16n-voice.js に書き込む。

使い方: python3 tools/voice/pack.py <WAV のフォルダ>   （要 ffmpeg・numpy。ファイル名は <場面>_<番号>.wav）
"""
import hashlib, pathlib, re, subprocess, sys
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
SR, GAP, RMS_DB, PEAK = 44100, 0.3, -17.0, 0.89

def read(p):
    # 低いこもりを切り、言葉の輪郭を少し立てる
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-af', 'highpass=f=110,equalizer=f=3200:t=q:w=1:g=2.5',
                          '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).copy()

def finish(x, cut):
    loud = np.flatnonzero(np.abs(x) > 0.012 * np.abs(x).max())
    a, b = max(0, loud[0] - int(.02 * SR)), min(len(x), loud[-1] + int((.0 if cut else .06) * SR))
    x = x[a:b]
    n = int((.008 if cut else .03) * SR)          # 途切れる台詞は、すぱっと切る
    x[-n:] *= np.linspace(1, 0, n)
    voiced = x[np.abs(x) > 0.05 * np.abs(x).max()]
    x *= 10 ** (RMS_DB / 20) / np.sqrt(np.mean(voiced ** 2))
    return np.where(np.abs(x) > .6, np.sign(x) * (.6 + (PEAK - .6) * np.tanh((np.abs(x) - .6) / (PEAK - .6))), x)

def main(src):
    files = sorted(pathlib.Path(src).glob('*.wav'))
    out, clips, at = [np.zeros(int(.1 * SR))], {}, int(.1 * SR)
    for f in files:
        x = finish(read(f), f.stem.startswith('down'))
        clips[f'call.idol_{f.stem}'] = [round(at / SR, 3), round(len(x) / SR + .05, 3)]
        gap = np.zeros(int(GAP * SR)); out += [x, gap]; at += len(x) + len(gap)
    pcm = np.concatenate(out).astype('<f4').tobytes()
    dst = ROOT / 'assets/voice/shion.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-b:a', '80k', str(dst)], input=pcm, check=True)
    rev = hashlib.sha1(dst.read_bytes()).hexdigest()[:8]
    table = '\n'.join(f"  '{k}': {v}," for k, v in clips.items()).rstrip(',')
    js = ROOT / 'js/game/16n-voice.js'
    s = js.read_text('utf-8')
    s = re.sub(r"(// @voice-clips-begin[^\n]*\n).*?(// @voice-clips-end)", lambda m: f"{m[1]}const VOICE_REV = '{rev}';\nconst VOICE_CLIPS = {{\n{table}\n}};\n{m[2]}", s, flags=re.S)
    js.write_text(s, 'utf-8')
    print(len(files), 'clips', round(at / SR, 1), 's', dst.stat().st_size, 'bytes', rev)

main(sys.argv[1])
