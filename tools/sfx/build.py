#!/usr/bin/env python3
"""効果音を、録音素材（すべて CC0）を重ねて作り、1つの MP3（ステレオ）と位置の表（js/10c-sound-samples.js）を書き出す。

使い方: python3 tools/sfx/build.py <素材のフォルダ> [試し書きのフォルダ] [作る音の名前,...]   （要 ffmpeg・numpy・scipy。名前を書くと試し書きだけ）
素材のフォルダには、次を git clone しておく（assets/sfx/README.md）:
  CC0-Public-Domain-Sounds / opengameart-sound-effect-11 / m/opengameart-sound-effect-{3,4,8,9,10,12} / n/opengameart-sound-effect-{5,6}

考え方: 現実の音を土台に、映画のように大げさにする。1つの音を、役目の違う録音を重ねて作る
  頭（鋭い破裂）＋ 胴（録音をゆっくり再生して巨大にした本体）＋ 腹（低い打撃）＋ 機構（金属・油圧）＋ 尾（本物の反響・遠雷・破片）
  余韻は切らずに残し、そのうえで頭をいちばん強くする（尾を大きくするとぼける）
  割れた音にしない: 山は、波形の形を崩さずに押さえて 5dB まで（それより大きくしたければ、ほかの音を下げる）。割れている録音は load で直す
"""
import functools, hashlib, pathlib, subprocess, sys
import numpy as np
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import butter, sosfilt, sosfiltfilt, fftconvolve

ROOT, SRC, SR = pathlib.Path(__file__).resolve().parents[2], pathlib.Path(sys.argv[1]), 44100
rng = np.random.default_rng(7)
OG = lambda n: ('opengameart-sound-effect-11/' if n == 11 else f'{"n" if n in (5, 6) else "m"}/opengameart-sound-effect-{n}/')
C = 'CC0-Public-Domain-Sounds/'
GUN, SEA, SHOP = OG(10) + 'gunshots/', OG(9) + 'battle-at-sea/', OG(11) + '68-workshop-sounds/workshop/workshop/workshop - '
CAR, VAR, NAVAL = OG(5) + 'some-sounds-0/all-in-one_0/', OG(6) + 'various-sound-effects-0/', OG(12) + 'tiny-naval-battle-sounds-set/qubodup-NavalBattleSoundSet-cc0_0/qubodup-NavalBattleSoundSet-cc0/'
WM, BFH, BANG = C + '100-CC0-wood-metal-SFX/', C + '75-cc0-breaking-falling-hit-sfx/bfh1_', C + '25-CC0-bang-sfx/'
CLANG, CLASH = OG(11) + 'metal-clang-sounds/clangs/clang - Marker #', OG(9) + '20-sword-sound-effects-attacks-and-clashes/sword_clash_-_starninjas_0/sword_clash.'
BLADES, SWOSH = OG(8) + 'medieval-sound-effects-weapon-impacts/medieval_sfx_weapon_on_weapon_1_of_2/', OG(12) + 'swish-bamboo-stick-weapon-swhoshes/swoshes/swosh-'
FILE, CRUNCH, HISS = OG(11) + '31-pings-and-metal-filing-sounds/pings_and_scrapes/pings and scrapes/pings and scrapes - Marker #', OG(12) + '5-break-crunch-impacts/independent_nu_ljudbank-break_crunch_impact/impcrunch/impactcrunch', OG(12) + 'steam-release-sounds/steam_hisses/steam hisses - Marker #'
CHUNKY, THUNDER, MECHX = OG(11) + 'chunky-explosion/Chunky Explosion.mp3', OG(9) + 'rain-long-thunder/rain-thunder.ogg', OG(8) + 'mechanical-explosion/mechanical_explosion.wav'
LAUNCH, THRUSTER, FIRE = OG(12) + 'rocket-launch/launch/launch/launch.wav', OG(9) + 'thruster/space_ship_0.ogg', CAR + 'fire seamless.wav'
SHELLS, ELEC, CLICKS = OG(9) + 'shotgun-reload-sound-effects/shotgunsounds/ShotgunSounds/', OG(8) + 'electricity-game-sound-pack/', OG(12) + '7-mechanical-clicks-and-buzzes/mechanical/mechanical/mechanical_clicks-0'
STEP = OG(8) + 'metal-footsteps-on-concrete/metal_steps_48k24b/metal_steps_'

def declip(x):
    """録音の時点で割れている所（山が平らにつぶれている所）を、前後の形からなめらかに描き直す"""
    m = np.abs(x).max(); hot = np.abs(x) > .975 * m
    if m < 1e-6 or hot.sum() < 4: return x
    d = np.diff(np.concatenate([[0], hot.astype(int), [0]])); x = x.copy()
    for a, b in zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1)):
        n = b - a
        if n < 3 or a < 4 or b + 4 > len(x) or n > 80: continue
        y0, y1, L_ = x[a - 1], x[b], n + 1; s0, s1 = (x[a - 1] - x[a - 3]) / 2 * L_, (x[b + 2] - x[b]) / 2 * L_; t = np.arange(1, L_) / L_
        h = (2 * t**3 - 3 * t**2 + 1) * y0 + (t**3 - 2 * t**2 + t) * s0 + (-2 * t**3 + 3 * t**2) * y1 + (t**3 - t**2) * s1
        x[a:b] = np.sign(y0) * np.clip(np.abs(h), np.abs(x[a:b]), 2.0 * m)
    return x

@functools.lru_cache(200)
def load(f, p=1.0):
    """p 倍の速さで読む。ゆっくりにしても、96kHz・192kHz の録音なら高い音が残る"""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(SRC / f), '-ac', '2', '-ar', str(int(round(SR / p))), '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    x = np.stack([declip(c) for c in np.frombuffer(raw, np.float32).reshape(-1, 2).astype(float).T], 1)
    return x / (np.abs(x).max() + 1e-9)

def flt(x, kind, f, n=2): return sosfilt(butter(n, f, kind, fs=SR, output='sos'), x, axis=0)
def split(x, lo=170, hi=3200):                 # 3つの帯域。足すと元に戻る
    a = sosfiltfilt(butter(2, lo, 'lowpass', fs=SR, output='sos'), x, axis=0); c = sosfiltfilt(butter(2, hi, 'highpass', fs=SR, output='sos'), x, axis=0)
    return a, x - a - c, c
def fade(x, a, b):
    x = x.copy(); n = min(len(x), int(a * SR)); m = min(len(x), int(b * SR))
    if n: x[:n] *= np.linspace(0, 1, n)[:, None]
    if m: x[-m:] *= (np.cos(np.linspace(0, np.pi, m)) * .5 + .5)[:, None]
    return x
def smooth(x, n): return np.maximum(0, uniform_filter1d(x, int(n)))     # 丸めの誤差で負になると、平方根が壊れる
def shift(x, at): return np.concatenate([np.zeros((int(at * SR), 2)), x])
def level(x): return np.sqrt(smooth((x ** 2).mean(1), int(.03 * SR)).max()) + 1e-9
def mix(*ls):
    out = np.zeros((max(map(len, ls)), 2))
    for x in ls: out[:len(x)] += x
    return out

def len_ok(x): return x.shape[0] > 200

def L(f, g=0, at=0, p=1.0, t=None, len=None, hold=0, d=None, hp=None, lp=None, a=.0006, rev=False, w=1.0, pan=0):
    """素材1枚。g 大きさ（dB。いちばん強い 30ms の実効値でそろえてから）、at 遅れ、p 速さ、t 使い始め（元の録音の秒。無ければ音の頭を探す）、
    len 長さ、hold この秒数はそのまま・あとは時定数 d で減衰、w 左右の広がり、pan 左右"""
    x = load(f, p)
    if t is None: m = np.abs(x).max(1); i = max(0, int(np.argmax(m > .22)) - int(.0015 * SR))
    else: i = max(0, int((t / p - .003) * SR))
    x = x[i:] if len is None else x[i:i + int(len * SR)]
    if not len_ok(x): raise ValueError(f'録音の外を指している: {f} t={t} p={p}')
    if hp: x = flt(x, 'highpass', hp)
    if lp: x = flt(x, 'lowpass', lp)
    if rev: x = x[::-1]
    if d: x = x * np.exp(-np.maximum(0, np.arange(x.shape[0]) / SR - hold) / d)[:, None]
    m, s = x.mean(1), (x[:, 0] - x[:, 1]) / 2 * w
    x = np.stack([(m + s) * min(1, 1 - pan), (m - s) * min(1, 1 + pan)], 1)
    x = fade(x, a, min(.08, x.shape[0] / SR / 4))
    return shift(x / level(x) * .2 * 10 ** (g / 20), at)

def punch(f0, f1, d, g=0, at=0, drop=.028):    # 腹に来る打撃。高く始まって一気に落ちる低音（映画の「スイートナー」）
    n = int(d * SR); t = np.arange(n) / SR; f = f1 + (f0 - f1) * np.exp(-t / drop)
    x = np.tanh(.8 * np.sin(2 * np.pi * np.cumsum(f) / SR)) * np.exp(-t / (d / 3.4)); x = fade(np.stack([x, x], 1), .001, .04)
    return shift(x / level(x) * .2 * 10 ** (g / 20), at)

def velvet(sec, size, seed):                   # 街の響き: ビルからのまばらな跳ね返り → 密な尾。高い音ほど早く消える。左右は別々
    r = np.random.default_rng(seed); n = int(sec * SR); out = np.zeros((n, 2))
    for c in range(2):
        t = .011 * size
        while t < sec - .02:
            v = np.exp(-t / (.26 * size)) * r.choice([-1, 1]) * r.uniform(.5, 1); out[int(t * SR), c] += v * (1.6 if t < .16 * size else 1)
            t += size * (.0135 * r.uniform(.4, 1.6) if t < .16 * size else .0011 * r.uniform(.3, 1.7))
    t = np.arange(n)[:, None] / SR; lo, mid, hi = split(out, 300, 2600)
    return flt(mid * np.exp(-t / (1.2 * size)) + hi * np.exp(-t / (.13 * size)) * .7 + lo * .25, 'lowpass', 7000)
@functools.lru_cache(None)
def ir(size): x = velvet(1.5 * size, size, 11); return x / np.sqrt((x ** 2).sum() / 2)
def street(x, wet, size):
    if not wet: return x
    s = flt(x, 'highpass', 220); y = np.stack([fftconvolve(s[:, c], ir(size)[:, c]) for c in (0, 1)], 1)
    return mix(x, y * wet)

def crush(x, drive):                           # 帯域ごとに歪ませる。まとめて歪ませると音の頭が潰れてぼける
    lo, mid, hi = split(x); out = 0
    for b, k in ((lo, .55 * drive), (mid, .40 * drive), (hi, .22 * drive)):   # 太らせるだけ。これより強いと、ひび割れて聞こえる
        s = np.abs(b).max() + 1e-9; out = out + np.tanh(k * b / s) * s / np.tanh(k)
    # 低い音の倍音: 低音の出ないスマホのスピーカーでも、重さが聞こえる
    s = np.abs(lo).max() + 1e-9
    return out + .35 * flt(flt(np.tanh(1.5 * lo / s + .3) * s, 'highpass', 170, 3), 'lowpass', 520, 3)

def balance(x, want=-2.0, top=11):             # 低音に寄った音は、中高域（言葉と同じ帯域）を持ち上げる＝スマホのスピーカーでも迫力が残る
    P, f = (np.abs(np.fft.rfft(x.mean(1)[:int(.5 * SR)])) ** 2), np.fft.rfftfreq(min(len(x), int(.5 * SR)), 1 / SR); band = lambda a, b: 10 * np.log10(P[(f >= a) & (f < b)].sum() + 1e-12)
    up = np.clip(want - (band(300, 6000) - band(40, 300)), 0, top); return x + flt(x, 'highpass', 330) * (10 ** (up / 20) - 1)
def contour(x, tau):                           # 余韻が必ず減っていくようにする。山のあと 0.13 秒で約10dB 落ち、そこから時定数 tau で消える
    e = np.sqrt(smooth((x ** 2).mean(1), .03 * SR)) + 1e-9; k = int(np.argmax(e)); t = np.maximum(0, np.arange(len(x)) - k) / SR
    want = e[k] * (.70 * np.exp(-np.maximum(0, t - .03) / .06) + .30 * np.exp(-t / tau) + .035 * np.exp(-t / (tau * 2.6)))
    g = np.minimum(1, want / np.maximum(e, 1e-9)); g[:k] = 1; return x * smooth(g, .012 * SR)[:, None]

def loud(x):                                   # 耳で感じる大きさ（A 特性、80ms ごとの最大。dB）
    n, h, m = int(.08 * SR), int(.02 * SR), x.mean(1); m = np.pad(m, (0, max(0, n - len(m)))); f = np.fft.rfftfreq(n, 1 / SR); q = f * f + 1e-9
    w = 1.2589 * (12194 ** 2 * q ** 2) / ((q + 20.6 ** 2) * np.sqrt((q + 107.7 ** 2) * (q + 737.9 ** 2)) * (q + 12194 ** 2))
    return max(10 * np.log10(((np.abs(np.fft.rfft(m[i:i + n])) * w) ** 2).sum() * 2 / n ** 2 + 1e-12) for i in range(0, len(m) - n + 1, h))
PEAK, OVER = .86, 5.0                          # 山の上限（MP3 にすると少しはみ出すので余裕を持つ）と、押さえてよい量（dB）
def press(x):                                  # 山だけを、波形の形を崩さずに押さえる（前後 12ms の音量をゆっくり下げる。切り落とさない）
    pk = maximum_filter1d(np.abs(x).max(1), int(.024 * SR)); gr = smooth(np.minimum(1, PEAK / np.maximum(pk, 1e-6)), .012 * SR); return x * gr[:, None]

def tame(x):                                   # 飛び抜けた一瞬の尖りを、帯域ごとにならす。重ねた頭がそろうと 1ms だけ山が立ち、そのせいで全体を小さくするはめになるため
    lo = sosfiltfilt(butter(2, 700, 'lowpass', fs=SR, output='sos'), x, axis=0)
    def cut(b, ms, top):
        p = np.abs(b).max(1); e = np.sqrt(maximum_filter1d(smooth((b ** 2).mean(1), .04 * SR), int(.03 * SR))) * top + 1e-9
        w = int(ms * .001 * SR); return b * smooth(np.minimum(1, e / np.maximum(maximum_filter1d(p, 2 * w), 1e-9)), w)[:, None]
    return cut(lo, 9, 1.75) + cut(x - lo, 1.5, 2.7)

def master(x, lvl, drive=1.6, wet=.14, size=1.0, head=.45, up=.22, tail=None, hp=62, air=2.5, tau=.25, want=1.0):
    """lvl 仕上がりの大きさ（loud。dB）。音どうしの序列はここで決める。head 頭を立てる量、up 小さな音の持ち上げ（細部を聞かせる）、tail 長さの上限、tau 余韻の時定数（None なら触らない）、want 中高域と低域の差（dB）"""
    x = flt(x, 'highpass', hp, 3); x = x / (np.abs(x).max() + 1e-9)      # 62Hz より下はスマホのスピーカーを震わせて割るだけなので捨てる
    x = crush(x, drive)
    if want is not None: x = balance(x, want)
    e = smooth(np.abs(x).mean(1), int(.012 * SR)); s = np.sqrt(smooth(e ** 2, int(.35 * SR))) + 1e-4
    q = x / np.maximum(s, s.max() * .06)[:, None]; x = x + up * .12 * q / (np.abs(q).max() + 1e-9) * np.abs(x).max() * 4       # 並列の圧縮
    env = lambda c: sosfilt(butter(1, c, 'lowpass', fs=SR, output='sos'), np.abs(x).max(1))
    f, s = env(130), env(11); x = x * (1 + head * np.clip((f - s) / (f + .02), 0, 1) ** 1.5)[:, None]
    if tau: x = contour(x, tau)
    x = street(x, wet, size)
    x = x + (10 ** (air / 20) - 1) * flt(x, 'highpass', 4200)
    x = tame(x); g, y = 1 / np.abs(x).max(), x
    for _ in range(7):
        y = press(x * g); d = lvl - loud(y); g = min(g * 10 ** (min(d, 4) / 20), PEAK * 10 ** (OVER / 20) / np.abs(x).max())
        if abs(d) < .15: break
    x = y
    on = np.flatnonzero(np.sqrt(smooth((x ** 2).mean(1), 1500)) > .0032); x = x[:min(len(x), on[-1] + 1)]
    if tail: x = x[:int(tail * SR)]
    return fade(x, .0004, min(.45, len(x) / SR / 3))

# ---- 部品 --------------------------------------------------------------------------------------
BP, UN, MG = [.84, 2.27, 3.51], [.14, .60, 1.40], [.24, .94, 1.66]     # 録音の中の発砲の位置
def crack(i, g=0, at=0, p=.8, d=.05): return L(GUN + '22 Magnum.wav', g, at, p, t=MG[i % 3], len=.5, hp=1100, d=d)                 # 音速を超えた弾の破裂
def shot(i, g=0, at=0, p=.7, d=.2, hold=.04, len=1.4, **k): return L(GUN + '22 Pistol.wav', g, at, p, t=UN[i % 3], len=min(len, .33 / p), hold=hold, d=d, **k)   # 実銃の胴（同じ録音集の「Unkown」は割れているので使わない）
def powder(i, g=0, at=0, p=.6, d=.2, hold=.04, len=.95, **k): return L(GUN + 'Black Powder.wav', g, at, p, t=BP[i % 3], len=len, hold=hold, d=d, **k)   # 黒色火薬: 太い破裂
def shell(i, g=0, at=0, p=.9, len=2.6, **k): return L(SEA + 'cannon_hit_1.ogg', g, at, p * [1, .93, 1.07][i % 3], len=len, **k)   # 艦砲の着弾
def thunder(i, g=0, at=0, p=.9, len=2.4, a=.05, **k): return L(THUNDER, g, at, p, t=[22.5, 24.0, 22.0][i % 3], len=len, a=a, **k)   # 尾: 本物の雷
def armor(i, g=0, at=0, p=1.0, d=.35): return L(f'{CLANG}{[10, 8, 6, 11][i % 4]}.wav', g, at, p, d=d, len=min(2.2, d * 5), hp=70)
def slab(i, g=0, at=0, p=.7, **k): return L(SHOP + f'metal hammering {[5, 7, 6, 4][i % 4]}.wav', g, at, p, len=.45, **{'d': .12, **k})   # 厚い鋼を叩く
def gear(i, g=0, at=0, p=.8, **k): return L(CAR + f'gear{[1, 7, 6, 10, 11, 9][i % 6]:02d}.wav', g, at, p, **k)                    # 重い機構がはまる
def debris(i, g=0, at=0, p=.8): return mix(L(BFH + f'rock_falling_0{[3, 9, 1][i % 3]}.ogg', g, at, p, pan=-.3), L(BFH + f'metal_falling_0{[1, 2, 3][i % 3]}.ogg', g - 3, at + .17, p * .8, pan=.35), L(SHOP + 'metal clatter.wav', g - 5, at + .3, p * .75))
def roar(sec, p=1.0, g=0, d=None, a=.005, seed=1):   # 噴射: 炎のうなり＋ロケットの噴流。ゆっくりした揺らぎだけ付ける（速い揺らぎは、割れた音に聞こえる）
    r = np.random.default_rng(seed); n = int(sec * SR)
    x = mix(L(LAUNCH, 0, 0, .40 * p, t=.9 + .35 * (seed % 5), len=sec, a=a), L(THRUSTER, 1, 0, .62 * p, t=.6 + .5 * (seed % 4), len=sec, a=a), L(FIRE, 2, 0, 1.5 * p, t=.5 * (seed % 6), len=sec, a=a), L(LAUNCH, -3, 0, .75 * p, t=1.2, len=sec, a=a, hp=2500))[:n]
    m = flt(r.standard_normal((len(x), 1)), 'bandpass', [5, 16]); x = x * np.clip(1 + .4 * m / (np.abs(m).max() * .5), .4, 1.7)
    x = np.tanh(1.1 * x / np.abs(x).max())
    if d: x = x * np.exp(-np.arange(len(x)) / SR / d)[:, None]
    x = fade(x, a, min(.12, sec / 3)); return x / level(x) * .2 * 10 ** (g / 20)

# ---- 音 ---------------------------------------------------------------------------------------
S = {
  'shotAR': (3, lambda i: master(mix(crack(i, 3, 0, .74, .05), shot(i, 6, 0, .62, .075, .05), powder(i, 5, 0, .66, .06, .03), L(BANG + 'cannon_04.ogg', 4, 0, .8, d=.08), punch(220, 60, .22, 7),
      L(OG(9) + 'gun-reload-sounds/assaultriflereload1_0.wav', -13, .045, 1.1, len=.14), shot(i + 1, -11, .02, .55, .22, .1, a=.03, lp=3200)), -20.3, 2.1, .17, .8, tail=.7, tau=.085)),
  'shotSG': (2, lambda i: pump(master(mix(crack(i, 6, 0, .6, .05), powder(i, 7, 0, .62, .16, .05), shot(i, 5, 0, .52, .16, .04), shell(i, 4, 0, 1.25, 1.2, d=.25), punch(210, 44, .36, 8),
      L(BANG + 'cannon_01.ogg', 2, 0, .7), thunder(i, -11, .06, 1.2, 1.3, lp=2600)), -15.8, 1.9, .20, 1.1, tail=1.6, tau=0.17))),
  'shotGR': (2, lambda i: master(mix(L(SEA + 'cannon_fire_1.ogg', 7, 0, 1.15, d=.16), L(OG(9) + 'iron-door/iron_door_0.ogg', 3, 0, .95, d=.10), powder(i, 3, 0, .5, .09), punch(170, 54, .30, 7),
      L(OG(9) + 'metal-impact-sounds/bong1.wav', -7, .005, .42, d=.30), L(HISS + f'{i + 2}.wav', -8, .03, .8, len=.6, d=.13), gear(i, -6, .20, .9), thunder(i, -15, .05, 1.4, .9, lp=1800)), -18.3, 1.7, .18, 1.0, tail=1.1, tau=0.12)),
  'shotATR': (2, lambda i: master(mix(crack(i, 8, 0, .5, .07), powder(i, 7, 0, .46, .26, .06), shot(i, 6, 0, .42, .30, .05), shell(i, 6, .004, .92, 2.6), L(MECHX, 2, .004, .62, d=.3), punch(250, 34, .62, 10),
      gear(i, -4, .05, .6), armor(i, -12, .02, .7, .5), thunder(i, -4, .07, .85, 2.6, .08), shot(2, -9, .16, .36, .5, .2, a=.05, lp=2400)), -14.6, 2.0, .24, 1.5, tail=2.5, tau=0.5)),
  'explosion': (3, lambda i: master(mix(crack(i, 3, 0, .42, .05), powder(i, 6, 0, .42, .22, .05), shell(i, 7, 0, .74, 3.0), L(CHUNKY, 5, .01, [.9, 1.0, .82][i], len=2.9), L(NAVAL + 'ExplosionMetal.wav', 3, .005, [.62, .7, .55][i]),
      L(SEA + 'ship_destroyed_short.ogg', 1, .10, .9, t=[1.42, 2.35, 1.42][i], len=1.6, d=.5), punch(190, 30, .85, 10), thunder(i, -2, .09, .78, 2.8, .1), L(BANG + 'fw_02.ogg', -13, .16, .7, hp=900), debris(i, -9, .42, .72)), -14.6, 2.0, .20, 1.5, tail=2.7, tau=0.55)),
  # マップに置いてある物。車の爆発: 窓が割れて車体が裂ける → 燃料に火が回る → 板金と部品が降ってくる
  'carBlast': (3, lambda i: master(mix(crack(i, 1, 0, .6, .04), powder(i, 5, 0, .52, .14, .04), shell(i, 4, 0, 1.05, 1.8, d=.45), L(CHUNKY, 4, .02, [1.2, 1.1, 1.32][i], len=2.0, d=.5), L(NAVAL + 'ExplosionMetal.wav', 5, 0, [.8, .9, .72][i]), punch(180, 48, .42, 7),
      L(OG(11) + 'crash-collision/qubodup-crash.ogg', 4, .01, [.8, .7, .9][i]), L(BFH + f'glass_breaking_0{[3, 4, 6][i]}.ogg', 2, .015, .85, w=1.4), L(OG(11) + 'fireball-1/105016__julien-matthey__jm-fx-fireball-01.wav', 2, .08, .8, len=1.4, d=.4), L(BFH + f'glass_falling_0{[2, 3, 4][i]}.ogg', -7, .38, .9, pan=.4), debris(i, -6, .45, .9), L(SHOP + 'loud clatter.wav', -7, .62, .8, pan=-.3), thunder(i, -10, .08, 1.1, 1.6)), -14.6, 1.5, .20, 1.2, tail=2.2, tau=.42)),
  'carSmash': (2, lambda i: master(mix(L(OG(11) + 'crash-collision/qubodup-crash.ogg', 6, 0, [.95, .82][i]), slab(i, 2, 0, .6, d=.12), L(BFH + f'glass_breaking_0{[1, 5][i]}.ogg', 2, .01, .9, w=1.4), L(CRUNCH + f'0{[2, 4][i]}.mp3.flac', 1, .02, .8, d=.2), punch(180, 65, .2, 4), L(SHOP + 'metal clatter.wav', -7, .12, .9)), -18, 1.4, .13, .9, tail=.9, tau=.2)),
  # 街灯: 根元を打つ → 柱がきしむ → 0.33 秒後に路面へ倒れる（02e の倒れる速さと同じ）
  'lampFall': (2, lambda i: master(mix(slab(i, 5, 0, .62, d=.25), armor(i, -2, 0, 1.1, .4), L(SHOP + 'dragging metal.wav', -6, .03, .9, t=[3.0, 6.0][i], len=.32, a=.05), slab(i + 1, 5, .33, .45, d=.3), armor(i + 2, 3, .33, .8, .6), L(OG(11) + 'crash-collision/qubodup-crash.ogg', 1, .33, .75, d=.12), L(BFH + f'glass_breaking_0{[2, 5][i]}.ogg', 0, .34, .9), punch(150, 62, .2, 4, .33)), -18.5, 1.3, .15, 1.0, tail=1.4, tau=None)),
  'thrust': (3, lambda i: master(mix(L(SEA + 'cannon_fire_1.ogg', 5, 0, [1.2, 1.1, 1.3][i], d=.07), powder(i, 2, 0, .55, .05, lp=5000), punch(190, 46, .30, 7), roar(.75, [1, .93, 1.07][i], 4, .20, seed=i + 1), L(OG(11) + 'fireball-1/105016__julien-matthey__jm-fx-fireball-01.wav', 1, 0, 1.2, len=.7, d=.2), gear(i, -9, .03, 1.0)), -19.2, 1.8, .12, .9, tail=.85, tau=0.17)),
  'jump': (2, lambda i: master(mix(gear(i + 1, 1, 0, .7), slab(i, -6, 0, .5), shift(mix(L(SEA + 'cannon_fire_1.ogg', 6, 0, 1.0, d=.11), powder(i, 3, 0, .45, .07), punch(200, 40, .42, 8), roar(1.3, .92 + .07 * i, 6, .36, seed=i + 5), L(OG(11) + 'fireball-1/105016__julien-matthey__jm-fx-fireball-01.wav', 3, 0, .95, len=1.2, d=.35)), .05)), -17, 1.9, .15, 1.1, tail=1.4, tau=0.32)),
  'retro': (2, lambda i: master(mix(powder(i, 3, 0, .7, .05), L(SEA + 'cannon_fire_1.ogg', 4, 0, 1.4, d=.05), punch(210, 58, .24, 5), roar(.6, 1.25 + .1 * i, 5, .15, seed=i + 7), L(HISS + f'{i + 1}.wav', -1, .01, .9, len=.6, d=.14), gear(i + 3, -5, .03, 1.1)), -19, 1.7, .11, .9, tail=.75, tau=0.12)),
  'catapult': (1, lambda i: master(mix(gear(0, 6, 0, .5), slab(1, 3, 0, .4, d=.3), L(OG(9) + 'iron-door/iron_door_0.ogg', 5, 0, .5), shell(0, 5, .05, 1.0, 1.8), punch(200, 34, .75, 9, .04), shift(roar(2.0, .85, 6, .55, seed=9), .06), L(SHOP + 'dragging metal.wav', -3, .06, 1.3, t=4.0, len=1.0, d=.3), thunder(1, -9, .1, 1.0, 1.9)), -15.8, 1.9, .20, 1.3, tail=2.0, tau=0.45)),
  'land': (3, lambda i: master(mix(L(OG(9) + 'iron-door/iron_door_0.ogg', 5, 0, [.5, .56, .45][i]), L(OG(11) + 'crash-collision/qubodup-crash.ogg', 4, .002, [.55, .62, .5][i], d=.14), shell(i, 4, 0, 1.15, 1.5, d=.4), slab(i, 1, 0, .42, d=.2), punch(170, 34, .55, 10), L(SEA + 'cannon_hit_wall_1.ogg', 2, .01, .9, len=1.0, d=.25),
      gear(i, 0, .11, .6), L(HISS + f'{i + 1}.wav', -9, .16, .7, len=.8, d=.2), debris(i, -13, .15, .9)), -16.2, 1.9, .16, 1.1, tail=1.3, tau=0.2)),
  'landS': (2, lambda i: master(mix(gear(i + 1, 3, 0, .62), slab(i, 0, 0, .5, d=.09), punch(150, 46, .24, 6), L(SHOP + 'low hammering.wav', 3, 0, .8, len=.3, d=.1), L(HISS + f'{i + 3}.wav', -14, .06, .9, len=.4, d=.1)), -20, 1.5, .10, .8, tail=.5, tau=0.08)),
  'step': (4, lambda i: master(mix(L(STEP + f'0{[7, 3, 9, 5][i]}.wav', 1, 0, .5), gear([0, 1, 2, 5][i], 1, 0, .72), punch(135, 50, .17, 5), slab(i, -7, 0, .55, d=.06), L(SHOP + 'low hammering.wav', 1, 0, .9 + .06 * i, len=.22, d=.07), L(HISS + f'{i + 1}.wav', -19, .05, 1.1, len=.2, d=.06)), -24, 1.4, .07, .7, tail=.36, tau=0.05)),
  'deploy': (1, lambda i: master(mix(L(OG(9) + 'elevatordoor/elevator_door.wav', 1, 0, 1.25, t=.1, len=.85, a=.03), L(VAR + 'powered_door.wav', -6, 0, .7, len=.8, a=.03), L(HISS + '2.wav', -4, .02, .9, len=.7, d=.25), gear(4, 3, .02, .8), gear(0, 6, .62, .62), slab(2, -3, .62, .55), punch(130, 52, .2, 4, .62)), -21.5, 1.5, .10, .9, tail=1.1, tau=None)),
  'anchor': (2, lambda i: master(mix(powder(i, 6, 0, .52, .07), crack(i, 1, 0, .5, .03), slab(i, 6, .004, .38, d=.3), L(OG(9) + 'iron-door/iron_door_0.ogg', 7, .004, .42), armor(i, 0, .006, .5, .8), shell(i, 4, .008, 1.05, 1.6, d=.5), punch(230, 32, .65, 11), L(SEA + 'cannon_hit_wall_1.ogg', 5, .012, .75, len=1.4, d=.35), L(BFH + 'rock_breaking_01.ogg', 1, .03, .6), debris(i, -10, .25, .8), thunder(i, -12, .06, 1.1, 1.4)), -15.2, 2.0, .20, 1.3, tail=1.7, tau=0.3)),
  'unanchor': (1, lambda i: master(mix(gear(1, 3, 0, .65), L(SHOP + 'scrape5.wav', 0, .02, .5, len=.4, a=.02), L(HISS + '4.wav', -3, .03, .8, len=.6, d=.2), gear(0, 5, .27, .6), slab(3, -2, .27, .5), punch(130, 52, .2, 4, .27)), -18.5, 1.6, .12, .9, tail=.8, tau=0.12)),
  'crash': (2, lambda i: master(mix(L(OG(11) + 'crash-collision/qubodup-crash.ogg', 7, 0, [.5, .58][i]), L(SEA + 'ship_ram_ship_1.ogg', 3, 0, .8, t=2.51, len=1.8, d=.6), slab(i, 4, 0, .36, d=.35), armor(1 + i, 0, .006, .5, .9), shell(i, 5, 0, .95, 2.0, d=.6), punch(190, 32, .7, 10), L(BFH + 'rock_breaking_01.ogg', 4, .015, .55), L(CRUNCH + f'0{3 + i}.mp3.flac', 1, .03, .5), debris(i, -4, .22, .72)), -15.2, 2.0, .18, 1.2, tail=2.1, tau=0.42)),
  'collapse': (1, lambda i: master(mix(L(VAR + 'powered_door.wav', -7, 0, .5, len=.9, a=.02), L(SHOP + 'dragging metal.wav', -3, .05, .6, t=2.0, len=.7, a=.1), L(ELEC + 'powerdown.wav', -11, 0, .55, len=1.2, lp=2500), L(OG(9) + 'iron-door/iron_door_0.ogg', 6, .5, .4), slab(0, 5, .5, .34, d=.35), shell(0, 5, .5, .9, 2.0, d=.6), punch(170, 30, .85, 10, .5), L(OG(11) + 'crash-collision/qubodup-crash.ogg', 3, .51, .45), gear(0, 2, .74, .5), debris(1, -4, .82, .65), L(HISS + '5.wav', -8, .9, .6, len=1.2, d=.4)), -16.2, 1.8, .16, 1.2, tail=2.4, tau=0.42)),
  # 振る音（当たっても外れても鳴る）。命中の打撃は bladeHit・pileHit
  'blade': (2, lambda i: master(mix(L(OG(12) + f'wind-hit-time-morph/qubodup-timehitwind/qubodup-megaswosh{i + 1}.wav', 5, 0, .75, a=.01), L(SWOSH + f'{[8, 21][i]:02d}.flac', 4, .02, .42, a=.01), L(C + f'Micro Pack - Organic Wooshes/Classic Swish {i + 1}.wav', 3, .04, .5, a=.01), L(ELEC + 'snaploop.wav', -4, .02, .7, t=.3 + i, len=.45, a=.03), L(FIRE, 1, .02, 2.2, t=1 + i, len=.45, a=.06, d=.2), L(CLASH + f'{[6, 2][i]}.ogg', -13, .01, .8, d=.2), punch(150, 60, .22, 3, .07)), -19.5, 1.6, .16, 1.0, head=.8, tail=.75, tau=0.12)),
  'pile': (2, lambda i: master(mix(powder(i, 7, 0, .55, .11, .04), crack(i, 4, 0, .6, .03), shell(i, 4, 0, 1.2, 1.0, d=.2), gear(0, 3, .02, .6), slab(i, 1, .03, .45, d=.15), punch(240, 42, .42, 9), L(HISS + f'{i + 1}.wav', -4, .06, .8, len=.7, d=.2), gear(4, -3, .32, .8), gear(0, 1, .60, .7), thunder(i, -13, .05, 1.2, 1.2)), -16.2, 1.9, .18, 1.1, tail=1.3, tau=0.2)),
  'shieldPulse': (1, lambda i: master(mix(shell(0, 7, 0, 1.0, 1.8), powder(0, 4, 0, .4, .12), L(BFH + 'glass_breaking_02.ogg', 3, 0, .55), L(ELEC + 'deathboom.wav', 1, 0, .6, len=1.2), L(ELEC + 'snaploop.wav', -2, .02, .55, t=1.0, len=1.1, d=.35), punch(280, 36, .7, 9), thunder(2, -5, .06, 1.1, 1.8)), -15.6, 1.9, .24, 1.4, tail=1.7, tau=0.34)),
  'hurt': (3, lambda i: master(mix(L(NAVAL + 'ExplosionMetal.wav', 5, 0, [.95, 1.1, .85][i], d=.10), L(OG(9) + 'iron-door/iron_door_0.ogg', 4, 0, [.8, .9, .72][i], d=.09), slab(i, 4, 0, .5, d=.12), L(OG(11) + 'crash-collision/qubodup-crash.ogg', 2, 0, .8, d=.09), punch(200, 54, .22, 7), L(CLASH + f'{[3, 7, 5][i]}.ogg', -7, .002, .55, d=.15), L(SHOP + 'loud clatter.wav', -11, .05, .8, len=.5, d=.15)), -17.3, 1.8, .10, .8, tail=.65, tau=0.09)),
  # 刃の命中: 激突 → 装甲を削り切る → 溶けた鉄の火花 → 破片
  'bladeHit': (3, lambda i: master(mix(L(CLASH + f'{[4, 8, 1][i]}.ogg', 8, 0, .48, d=.13), L(BLADES + ['Axe Katana Blade on Blade', 'Sabre Katana Blade on Blade', 'Dagger Katana Blade on Blade'][i] + '.wav', 4, .001, .5, len=1.1, d=.22), slab(i, 7, 0, .36, d=.16), powder(i, 5, 0, .5, .06), shell(i, 5, .004, 1.2, 1.4, d=.28), punch(240, 38, .42, 10),
      L(FILE + f'{[17, 21, 18][i]}.wav', 3, .03, .5, t=[.6, 1.1, .8][i], len=.55, d=.17, hp=350), L(CRUNCH + f'0{[2, 3, 1][i]}.mp3.flac', 2, .05, .52, d=.22), L(ELEC + 'snaploop.wav', -3, .06, .8, t=.5 + i, len=.8, d=.22), L(HISS + f'{i + 1}.wav', -6, .10, .65, len=1.1, d=.3), L(BANG + 'fw_02.ogg', -9, .12, [.9, 1.05, .8][i], hp=1200), debris(i, -11, .40, .85), thunder(i, -14, .06, 1.2, 1.2)), -14.8, 1.9, .17, 1.1, tail=1.5, tau=0.26)),
  # 杭の命中: 打ち抜く → 機体の内側で破裂 → 裂けた板と破片
  'pileHit': (3, lambda i: master(mix(powder(i, 8, .004, .42, .09), crack(i, 4, .004, .45, .04), slab(i, 8, .004, .32, d=.3), L(OG(9) + 'iron-door/iron_door_0.ogg', 7, .004, .4), L(OG(11) + 'crash-collision/qubodup-crash.ogg', 7, .006, [.5, .45, .55][i]), armor(i, 0, .008, .5, .8), punch(260, 32, .6, 12, .004), L(CRUNCH + f'0{[4, 5, 3][i]}.mp3.flac', 3, .05, .45),
      shift(mix(shell(i, 7, 0, .85, 2.2), powder(i + 1, 3, 0, .4, .15), L(CHUNKY, 3, 0, 1.0, len=2.0, d=.6), punch(150, 36, .4, 4)), .12), L(ELEC + 'snaploop.wav', -6, .2, .6, t=1 + i, len=.9, d=.3), debris(i, -6, .48, .66), thunder(i, -7, .16, .9, 2.0)), -14, 2.0, .20, 1.3, tail=2.2, tau=0.42)),
  'overheat': (1, lambda i: master(mix(*[mix(shift(roar(.18, .9 - .1 * k, 5 - 2.5 * k, .06, seed=k + 3), .13 * k), punch(130 - 12 * k, 50, .14, 4 - 2 * k, .13 * k), powder(k, -1 - 3 * k, .13 * k, .6, .04)) for k in range(4)], gear(0, 3, .52, .6), L(HISS + '3.wav', 3, .55, .55, len=1.0, d=.4), L(OG(3) + 'compressed-gas-leak-sfx/compressed_gas_leak_0.ogg', -3, .55, .8, len=.9, d=.35, a=.03)), -18.5, 1.6, .13, 1.0, tail=1.6, tau=None)),
  'recover': (1, lambda i: master(mix(gear(3, 4, 0, .8), gear(5, 2, .16, .9), shift(roar(.6, 1.1, 1, .16, a=.03, seed=2), .18), punch(120, 56, .16, 3)), -22.5, 1.4, .10, .9, tail=.8, tau=None)),
  # 敵に当てた手応え: 厚い装甲を弾が叩く
  'hitArmor': (4, lambda i: master(mix(slab(i, 6, 0, [.72, .82, .66, .77][i], d=.05), L(OG(9) + f'metal-impact-sounds/clink{["1_0", "2", "3", "2"][i]}.wav', 0, 0, [.62, .55, .7, .48][i]), L(VAR + 'snd_bullethit.wav', 5, 0, .85 + .07 * i), punch(210, 80, .10, 6), L(CLASH + f'{[2, 5, 9, 6][i]}.ogg', -10, .002, .7, d=.09), L(BFH + f'metal_hit_0{[1, 3, 4, 2][i]}.ogg', 0, 0, .9, d=.05)), -22.5, 1.8, .08, .7, tail=.32, tau=.06)),
  # シールドに当てた: 硬い膜にはじかれる
  'hitShield': (2, lambda i: master(mix(L(BFH + f'glass_breaking_0{i + 1}.ogg', 2, 0, [.8, .7][i], d=.06), L(OG(9) + f'metal-impact-sounds/{["bing1", "bong1"][i]}.wav', 0, 0, [.7, 1.5][i], d=.08), L(ELEC + 'snaploop.wav', 1, .004, .9, t=[1.2, 3.0][i], len=.25, d=.06), punch(260, 90, .12, 5), powder(i, -1, 0, .9, .03)), -22.5, 1.6, .12, .8, head=.8, tail=.4, tau=.09)),
  # シールドの再充填: 継電器が入る → （続く音 shield: 変圧器のうなりとガラスの共鳴が、たまるほど高くなる）→ 満ちて、ガラスが澄んで鳴る
  'shieldStart': (1, lambda i: master(mix(gear(3, 2, 0, 1.05, len=.2, d=.06), L(CLICKS + '5.flac', 1, .004, .7, len=.15), L(ELEC + 'snaploop.wav', -2, .03, .9, t=2.2, len=.35, d=.1), L(HISS + '2.wav', -8, .03, 1.1, len=.4, d=.12), punch(170, 80, .16, 1)), -20, 1.0, .10, .9, tail=.5, tau=.12)),
  'shieldFull': (1, lambda i: master(mix(L(C + 'BB_Retail Therapy Sample Pack/Glass Glasses 1.wav', 4, .01, 1.0, len=1.3, hold=.05, d=.32), L(C + 'BB_Retail Therapy Sample Pack/Glass Glasses 1.wav', 0, .07, 1.5, len=1.0, d=.28), L(C + '100-CC0-SFX/glass_04.ogg', -6, 0, .8, d=.2), gear(5, -1, 0, .9, len=.25, d=.07), L(HISS + '1.wav', -10, .02, .9, len=.5, d=.15), punch(210, 90, .18, 2)), -18, 1.0, .20, 1.1, head=.2, tail=1.2, tau=.35)),
  # 画面の音: 本物のスイッチ・リレー・警報
  'lock': (1, lambda i: master(mix(L(CLICKS + '5.flac', 4, 0, 1.25, len=.09), gear(2, -4, 0, 1.6, len=.09), L(CLICKS + '5.flac', 6, .065, 1.7, len=.12), L(OG(9) + '4-metal-dingsrings/ding_-_starninjas/ding.2.ogg', -5, .066, 1.35, len=.3, d=.07)), -32, 1.2, .04, .6, head=1.2, hp=120, tail=.3, tau=None, want=None)),
  'warn': (1, lambda i: master(mix(L(OG(12) + 'short-alarm/alarm_0.ogg', 3, 0, 1.0, t=.2, len=.12), L(OG(12) + 'short-alarm/alarm_0.ogg', 3, .16, 1.0, t=.2, len=.12), L(OG(9) + 'electric-buzz/buzz_0.ogg', -7, 0, .8, t=.2, len=.12), L(OG(9) + 'electric-buzz/buzz_0.ogg', -7, .16, .8, t=.2, len=.12)), -27, 1.5, .05, .6, head=0, hp=150, tail=.36, tau=None, want=None)),
  'ui': (2, lambda i: master(mix(L(OG(9) + f'10-clicks-and-switches/10_clicks_and_switches/10 Clicks and Switches/click.{[3, 7][i]}.ogg', 3, 0, .9), L(CLICKS + '4.flac', -5, 0, 1.4, len=.08)), -39, 1.1, .02, .5, head=.5, hp=150, tail=.14, tau=None, want=None)),
  # 環境
  'farBlast': (2, lambda i: master(mix(shell(i, 3, .02, .6, 2.6, lp=700), thunder(i, 2, 0, .72, 2.8, .04, lp=1500), L(OG(11) + 'muffled-distant-explosion/NenadSimic - Muffled Distant Explosion.wav', 0, 0, [1.2, 1.0, 1.4][i], len=2.6)), -19, 1.3, .30, 1.8, head=0, tail=2.5, tau=0.8, want=None, air=0)),
  'farGun': (2, lambda i: master(mix(*[shot(k, -2 * (k % 2), .105 * k + .012 * (k * 7 % 3), .8, .05, .02, len=.3, lp=1500, hp=150) for k in range(5 + 3 * i)], thunder(i, -14, .1, 1.3, 1.4, lp=900)), -20, 1.2, .8, 1.8, head=0, tail=1.9, tau=None, want=None, air=0)),
  'metalCreak': (2, lambda i: master(mix(L(SHOP + 'dragging metal.wav', 0, 0, .33, t=[2.5, 7.0][i], len=2.4, a=.5), L(OG(3) + 'creaky-door-hinge-spooky/' + CREAK, -5, .1, .4, len=2.2, a=.3)), -23, 1.2, .35, 1.5, head=0, up=.1, tail=2.5, tau=None, want=None, air=0)),
  'rubble': (2, lambda i: master(mix(debris(i, 0, 0, .7), L(VAR + 'break_stone.wav', -2, .05 * i, .7 + .1 * i, d=.4), L(BFH + f'rock_falling_0{[8, 2, 3][i]}.ogg', -2, .35, .65)), -22, 1.2, .22, 1.2, head=.5, tail=1.5, tau=None)),
  'ventKnock': (1, lambda i: master(mix(slab(2, 0, 0, .4, d=.3), L(OG(9) + 'iron-door/iron_door_0.ogg', 1, .01, .5)), -24, 1.2, .5, 1.6, head=0, tail=1.2, tau=0.3, want=None, air=0)),
  'spark': (2, lambda i: master(mix(L(ELEC + 'snaploop.wav', 3, 0, .8, t=[.4, 2.8][i], len=.5, d=.2), L(BANG + 'fw_02.ogg', -4, .03, 1.1, hp=1500, d=.2), L(OG(9) + 'electric-buzz/buzz_0.ogg', -6, 0, .7, len=.3)), -23, 1.4, .2, 1.2, tail=.7, tau=None)),
  'siren': (1, lambda i: fade(master(L(OG(11) + 'sirens-and-alarm-noise/siren_0.mp3', 0, 0, .9, t=4.0, len=3.6, a=.8, lp=1300, hp=250), -21, 1.1, .5, 1.8, head=0, up=0, tail=3.6, tau=None, want=None, air=0), .8, 1.2)),
}
CREAK = next((SRC / OG(3) / 'creaky-door-hinge-spooky').iterdir()).name

def pump(x):   # SG: 撃ったあとの給弾（引く 0.17 秒・戻す 0.46 秒。05i の PUMP_BACK・PUMP_FWD と同じ時刻）。本物のポンプ
    k = .2
    return mix(x, L(SHELLS + 'Rack.mp3', 1, .17, .72, len=.17) * k, gear(1, 1, .17, .9) * k, L(OG(9) + 'gun-reload-sounds/shotguncock_0.wav', 2, .44, .7, t=.24, len=.22) * k, gear(0, 3, .45, .8) * k)[:int(1.25 * SR)]

def loop(x, sec):   # 継ぎ目の無い繰り返し。前後に同じ波形を足して、MP3 のずれを吸収する
    n, c = int(sec * SR), int(.35 * SR); y = x[:n].copy(); w = np.linspace(0, np.pi / 2, c)[:, None]; y[:c] = x[:c] * np.sin(w) + x[n:n + c] * np.cos(w)
    m = int(.15 * SR); return np.concatenate([y[-m:], y, y[:m]])
def bed(f, sec, p=1, t=0, hp=None, lp=None, g=0):   # 長い録音から sec 秒。大きさのむらをならす
    x = load(f, p)[int(t / p * SR):]
    n = int((sec + .4) * SR); c = int(.3 * SR); w = np.linspace(0, np.pi / 2, c)[:, None]; out = x
    while len(out) < n: out = np.concatenate([out[:-c], out[-c:] * np.cos(w) + x[:c] * np.sin(w), x[c:]])
    if hp: out = flt(out, 'highpass', hp)
    if lp: out = flt(out, 'lowpass', lp)
    out = out[:n]; e = np.sqrt(smooth((out ** 2).mean(1), int(.5 * SR))) + 1e-5; out = out / e[:, None]
    return out / np.sqrt(np.mean(out ** 2)) * .2 * 10 ** (g / 20)
LOOPS = {
  'jet': (3.0, lambda s: roar(s + .4, 1.0, 0, a=0, seed=4) + bed(OG(4) + 'rocket-engine/rocket_engine.001.wav', s, 1.4, g=-4, hp=50)),
  'scrape': (2.4, lambda s: (.6 * (bed(SHOP + 'dragging metal.wav', s, .8, 3, 90) + bed(SHOP + 'scrapes.wav', s, .55, 1, 150, g=-2) + bed(FIRE, s, 1.4, g=-6)))),
  'servo': (2.0, lambda s: bed(CAR + 'motorseamless05.wav', s, .62, hp=70, lp=5200) + bed(OG(9) + 'elevatordoor/elevator_door.wav', s, .9, .8, 90, g=-5)),
  'idle': (3.0, lambda s: bed(OG(12) + 'steam-boiler-sound-loop/generator_loop.wav', s, .9, 2) + bed(CAR + 'motorseamless12.wav', s, .7, g=-7)),
  'shield': (2.4, lambda s: bed(OG(9) + 'electric-buzz/buzz_0.ogg', s, .55, .08, 110, 2600, g=-3) + bed(C + 'BB_Retail Therapy Sample Pack/Glass Glasses 1.wav', s, .8, .25, 200) + bed(CAR + 'spacestationhum01seamless.wav', s, 1.6, hp=110, g=-4)),
  'wind': (6.0, lambda s: bed(OG(3) + 'windy-ambient-noise/windy_ambiance_0.ogg', s, .9, 20, 110)),
}

def main():
    only = sys.argv[3].split(',') if len(sys.argv) > 3 else None
    def save(name, x):
        if len(sys.argv) > 2: subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', f'{sys.argv[2]}/{name}.wav'], input=x.astype('<f4').tobytes(), check=True)
    out, clips, at = [np.zeros((int(.1 * SR), 2))], {}, int(.1 * SR)
    put = lambda x, gap=.09: (out.extend([x, np.zeros((int(gap * SR), 2))]), len(x) + int(gap * SR))[1]
    for name, (n, fn) in S.items():
        if only and name not in only: continue
        clips[name] = []
        for i in range(n):
            x = fn(i); save(f'{name}_{i}', x)
            clips[name].append([round(at / SR, 3), round(len(x) / SR, 3)]); at += put(x)
    loops = {}
    for name, (s, fn) in LOOPS.items():
        if only and name not in only: continue
        x = loop(fn(s), s); x *= .16 / np.sqrt(np.mean(x ** 2)); save(name, x); loops[name] = [round(at / SR + .15, 3), s]; at += put(np.clip(x, -.95, .95))
    if only: return
    dst = ROOT / 'assets/sfx/sfx.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-b:a', '160k', '-map_metadata', '-1', str(dst)], input=np.concatenate(out).astype('<f4').tobytes(), check=True)
    rows = ',\n'.join(f"  {k}: {v}" for k, v in clips.items())
    (ROOT / 'js/10c-sound-samples.js').write_text(f"""// ============================================================================
// 10c-sound-samples.js（自動生成。手で直さない。tools/sfx/build.py）
// 効果音の MP3（assets/sfx/sfx.mp3）の中の位置と長さ（秒）。同じ名前に何本かあれば、鳴らすたびに替える
// 主な定義: SOUND_FILE, SOUND_CLIPS, SOUND_LOOP_CLIPS
// ============================================================================
'use strict';

const SOUND_FILE = 'assets/sfx/sfx.mp3?v={hashlib.sha1(dst.read_bytes()).hexdigest()[:8]}';
const SOUND_CLIPS = {{
{rows}
}};
const SOUND_LOOP_CLIPS = {{ {', '.join(f'{k}: {v}' for k, v in loops.items())} }};
""", 'utf-8')
    print(sum(map(len, clips.values())), 'clips', round(at / SR, 1), 's', dst.stat().st_size, 'bytes')
if __name__ == '__main__': main()
