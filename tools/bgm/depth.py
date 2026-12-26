# 祈りの曲（assets/bgm/depths.mp3）を組む: Suno で作った曲から、ソロの声だけを消して合唱を残し、継ぎ目なく繰り返せるようにする
#   python3 tools/bgm/depth.py <素材のフォルダ> <書き出し先.wav>
#   素材（48kHz ステレオ float32 の生データ）: inst.f32 = 歌なし版（合唱は残っている） / ld.f32 = 主役の声 / bk.f32 = 控えの声（合唱）
import sys, numpy as np
from scipy.io import wavfile
from scipy.signal import stft, istft
SR = 48000; src, out = sys.argv[1:3]
rd = lambda k: np.fromfile(f'{src}/{k}.f32', '<f4').reshape(-1, 2)
I, V, B = rd('inst'), rd('ld'), rd('bk'); n = min(map(len, (I, V, B))); I, V, B = I[:n], V[:n], B[:n]
BAR = 1.64284; T0 = 0.17                       # 1小節の長さ（146 BPM）と、最初の小節の頭（秒）
LEAK, FLOOR = 0.10, 0.22                       # 歌なし版に残ったソロの大きさ（主役の声の何倍か。電力）と、削る下限
CHOIR = 0.40                                   # 合唱を足す量
LIFT = [(21.0, 35.8, 6.0), (92.4, 101.8, 2.5), (105.4, 112.8, 1.5)]   # ソロが抜けて薄くなる所の持ち上げ（始まり, 終わり, dB）
y = np.zeros_like(I)
for c in (0, 1):
    kw = dict(fs=SR, nperseg=4096, noverlap=3072)
    _, _, Zi = stft(I[:, c], **kw); _, _, Zv = stft(V[:, c], **kw)
    G = np.sqrt(np.clip(1 - LEAK * abs(Zv) ** 2 / (abs(Zi) ** 2 + 1e-12), FLOOR ** 2, 1))
    G[1:-1] = (G[:-2] + 2 * G[1:-1] + G[2:]) / 4   # となりの高さとならして、水っぽい音を防ぐ
    y[:, c] = istft(Zi * G, **kw)[1][:n]
y += CHOIR * B
t = np.arange(n) / SR; g = np.zeros(n)
for a, b, d in LIFT: g += d * np.clip((t - a) / 0.8, 0, 1) * np.clip((b - t) / 1.2, 0, 1)
y *= (10 ** (g / 20))[:, None]
f = int(1.0 * SR); y[-f:] *= np.linspace(1, 0, f)[:, None] ** 2     # 余韻の終わり
y *= 0.80 / abs(y).max()
wavfile.write(out, SR, y.astype('<f4'))
print('長さ', n / SR, '平均dB', round(10 * np.log10((y ** 2).mean()), 1))
