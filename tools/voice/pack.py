#!/usr/bin/env python3
"""台詞ごとの WAV を1つの MP3 にまとめ、位置の表を js/game/16n-voice.js に書き込む。

使い方: python3 tools/voice/pack.py <WAV のフォルダ>   （要 ffmpeg・numpy・praat-parselmouth。ファイル名は <場面>_<番号>.wav）
        python3 tools/voice/pack.py <低くする前の shion.mp3>  （WAV が手元に無いとき。並びは今の VOICE_CLIPS と同じもの。
          元の高さの声は git show 7290a88:assets/voice/shion.mp3 で取り出せる）
声の高さは LOWER（半音）と FORMANT（声の太さ。1 で元のまま、小さいほど大人びる）で決める
"""
import hashlib, pathlib, re, subprocess, sys
import numpy as np
import parselmouth
from parselmouth.praat import call

ROOT = pathlib.Path(__file__).resolve().parents[2]
SR, GAP, RMS_DB, PEAK = 44100, 0.3, -17.0, 0.89
LOWER, FORMANT = 2.0, 0.96

def read(p):
    # 低いこもりを切り、言葉の輪郭を少し立てる
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(p), '-af', 'highpass=f=110,equalizer=f=3200:t=q:w=1:g=2.5',
                          '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).copy()

def lower(x, semi=LOWER, formant=FORMANT):
    """声を低くする。話す速さは変えない"""
    if not semi: return x
    snd = parselmouth.Sound(x.astype(np.float64), SR)
    f0 = call(call(snd, 'To Pitch', 0.0, 120, 600), 'Get quantile', 0, 0, 0.5, 'Hertz')
    return call(snd, 'Change gender', 120, 600, formant, f0 * 2 ** (-semi / 12), 1, 1).values[0].astype(np.float32)

def load(src):
    if src.is_dir():
        return [(f.stem, read(f)) for f in sorted(src.glob('*.wav'))]
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(src), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    d = np.frombuffer(raw, np.float32)
    clips = re.findall(r"'call\.idol_(\w+)': \[([\d.]+), ([\d.]+)\]", (ROOT / 'js/game/16n-voice.js').read_text('utf-8'))
    return [(k, d[max(0, int((float(a) - .05) * SR)):int((float(a) + float(n) + .1) * SR)].copy()) for k, a, n in clips]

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
    files = load(pathlib.Path(src))
    out, clips, at = [np.zeros(int(.1 * SR))], {}, int(.1 * SR)
    for name, x in files:
        x = finish(lower(x), name.startswith('down'))
        clips[f'call.idol_{name}'] = [round(at / SR, 3), round(len(x) / SR + .05, 3)]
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

if __name__ == '__main__':
    main(sys.argv[1])
