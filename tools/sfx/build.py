#!/usr/bin/env python3
"""効果音を、録音素材（すべて CC0）を重ねて作り、1つの MP3 と位置の表（js/10c-sound-samples.js）を書き出す。

使い方: python3 tools/sfx/build.py <素材のフォルダ> [試し書きのフォルダ]    （要 ffmpeg・numpy・scipy）
素材のフォルダには、次の3つを git clone しておく（README.md）:
  CC0-Public-Domain-Sounds / opengameart-sound-effect-11 / m/opengameart-sound-effect-{3,4,8,9,10,12}
"""
import functools, hashlib, pathlib, re, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

ROOT, SRC, SR = pathlib.Path(__file__).resolve().parents[2], pathlib.Path(sys.argv[1]), 44100
C, O = 'CC0-Public-Domain-Sounds/', 'opengameart-sound-effect-11/'
M = lambda n: f'm/opengameart-sound-effect-{n}/'
W, SF, KI, WM, BFH, BG = C + 'warfork-cc0/sounds/weapons/', C + 'sci-fi-sounds/Audio/', C + 'kenney_impactsounds/Audio/', C + '100-CC0-wood-metal-SFX/', C + '75-cc0-breaking-falling-hit-sfx/bfh1_', C + '25-CC0-bang-sfx/'
DM = M(9) + '27-metal-audio-samples-sfx/27-Metal-Audio-Samples-blacklodgegames.com_/27-Metal-Audio-Samples-blacklodgegames.com/**/dull_metal_collision_'
GUN, CLANG = M(10) + 'gunshots/', O + 'metal-clang-sounds/clangs/clang - Marker #'
CANNON, CHUNKY, BOOM1, MECHX = M(9) + 'cannon-fire/cannon_fire_0.ogg', O + 'chunky-explosion/Chunky Explosion.mp3', M(9) + 'explosions-4/explosion1_0.ogg', M(8) + 'mechanical-explosion/mechanical_explosion.wav'
CLASH, BLADES = M(9) + '20-sword-sound-effects-attacks-and-clashes/sword_clash_-_starninjas_0/sword_clash.', M(8) + 'medieval-sound-effects-weapon-impacts/medieval_sfx_weapon_on_weapon_1_of_2/'
FILE, CRUNCH, HISS = O + '31-pings-and-metal-filing-sounds/pings_and_scrapes/pings and scrapes/pings and scrapes - Marker #', M(12) + '5-break-crunch-impacts/independent_nu_ljudbank-break_crunch_impact/impcrunch/impactcrunch', M(12) + 'steam-release-sounds/steam_hisses/steam hisses - Marker #'
rng = np.random.default_rng(7)
HEAVY = 2.5      # 重さ: 胸に来る打撃（thump）の増し分（dB）。上げすぎると輪郭がぼける
OVERTONE = .55   # 重さ: 低い音の倍音。低い音の出ないスマホのスピーカーでも重く聞こえる

@functools.lru_cache(None)
def load(f):
    hit = [SRC / f] if '**' not in f else sorted(SRC.glob(f + '*.wav'))[:1]
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(hit[0]), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)

def flt(x, kind, f, n=2): return sosfilt(butter(n, f, kind, fs=SR, output='sos'), x)
def fade(x, a, b):
    n = min(len(x), int(a * SR)); m = min(len(x), int(b * SR)); x = x.copy()
    if n: x[:n] *= np.linspace(0, 1, n)
    if m: x[-m:] *= np.linspace(1, 0, m) ** 1.5
    return x

def L(f, g=0, at=0, p=1, t=None, d=None, len=None, hp=None, lp=None, a=0.0008, rev=False, raw=False):
    """素材1枚。g: 大きさ（dB。頭 80ms の実効値でそろえてから）、at: 遅れ、p: 速さ（低いほど重い）、t: 使う発音の位置（秒）、d: 減衰の時定数"""
    x = load(f)
    if t is not None: x = x[max(0, int((t - .03) * SR)):int((t + .66) * SR) if len is None else None]
    if not raw:      # 音の頭を探して、そこから使う
        w = np.abs(x); i = int(np.argmax(w > .22 * w.max())); x = x[max(0, i - int(.0015 * SR)):]
    if p != 1: x = np.interp(np.arange(0, x.size - 1, p), np.arange(x.size), x)
    if len: x = x[:int(len * SR)]
    if hp: x = flt(x, 'highpass', hp)
    if lp: x = flt(x, 'lowpass', lp)
    if rev: x = x[::-1]
    if d: x = x * np.exp(-np.arange(x.size) / SR / d)
    h = x[:int(.08 * SR)] if not raw and a < .02 else x
    x = fade(x, a, min(.05, x.size / SR / 4)) / (np.sqrt(np.mean(h ** 2)) + 1e-9) * .2 * 10 ** (g / 20)
    return np.concatenate([np.zeros(int(at * SR)), x])

def noise(d, f, g=0, at=0, a=.01, q=1.2):      # 噴流の芯。録音の下地に混ぜるだけ
    n = int(d * SR); x = rng.standard_normal(n); x = flt(flt(x, 'highpass', f / q), 'lowpass', f * q) * np.exp(-np.arange(n) / SR / (d / 4))
    return np.concatenate([np.zeros(int(at * SR)), fade(x / np.sqrt(np.mean(x[:n // 4] ** 2)) * .2 * 10 ** (g / 20), a, .05)])

def thump(f0, f1, d, g=0, at=0):               # 胸に来る打撃。高く始まって一気に落ちる
    n = int(d * SR); t = np.arange(n) / SR; f = f1 + (f0 - f1) * np.exp(-t / .022)
    return np.concatenate([np.zeros(int(at * SR)), fade(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (d / 3.2)) * .28 * 10 ** ((g + HEAVY) / 20), .001, .03)])

def mix(*ls):
    out = np.zeros(max(map(len, ls)))
    for x in ls: out[:len(x)] += x
    return out

def street(x, wet, size=1.0):                  # 街の跳ね返りと残響（低い音は響かせない）
    if not wet: return x
    n = int(1.1 * size * SR); r = np.random.default_rng(3).standard_normal(n) * np.exp(-np.arange(n) / SR / (.20 * size)); r[:int(.018 * SR)] = 0
    for s, v in ((.061, 9), (.113, 6), (.178, 4)): r[int(s * size * SR)] += v
    r = flt(flt(r, 'lowpass', 4200), 'highpass', 260); r /= np.sqrt(np.sum(r ** 2))
    return mix(x, fftconvolve(x, r) * wet)

def punch(x, amt):                             # 音の頭を立てる
    e = np.abs(x); f, s = (sosfilt(butter(1, c, 'lowpass', fs=SR, output='sos'), e) for c in (90, 9))
    return x * np.clip(1 + amt * np.clip((f - s) / (s + .02), 0, 2.5), 1, 4)

def balance(x, want=2.5, top=12):             # 低音ばかりの音は、中高域（言葉と同じ帯域）を持ち上げる＝スマホでも輪郭が残る
    P, f = np.abs(np.fft.rfft(x)) ** 2, np.fft.rfftfreq(len(x), 1 / SR); band = lambda a, b: 10 * np.log10(P[(f >= a) & (f < b)].sum() + 1e-12)
    up = np.clip(want - (band(300, 5000) - band(40, 300)), 0, top)
    return x + flt(x, 'highpass', 330) * (10 ** (up / 20) - 1)

def sheet(x):                                  # 鉄を削る音を太らせる: 歪ませて、鋼板が震える唸りを重ねる
    n = np.arange(x.size) / SR; top = np.abs(x).max() + 1e-9
    return np.tanh(3.5 * x / top) * top * (.72 + .28 * np.sin(2 * np.pi * (74 - 30 * np.minimum(1, n / .4)) * n))

def master(x, lvl, sat=1.6, wet=.25, size=1.0, pn=.35, tail=None):
    if pn: x = balance(x, -1.0)
    x = street(punch(flt(x, 'highpass', 38), pn), wet, size)
    x = x / (np.abs(x).max() + 1e-9)
    # 低い側だけ倍音を足す＝低い音の出ないスマホのスピーカーでも重さが残る
    lo = flt(x, 'lowpass', 170); h = flt(flt(np.tanh(3.2 * lo) , 'highpass', 200), 'lowpass', 900)
    x = np.tanh(sat * (x + OVERTONE * h)) / np.tanh(sat)
    e = sosfilt(butter(1, 14, 'lowpass', fs=SR, output='sos'), np.abs(x)); x = x * np.clip(e / (.38 * e.max()), .12, 1) ** (.55 if pn else 0)
    x += .35 * flt(x, 'highpass', 2600)
    n = int(.05 * SR); r = np.sqrt(np.convolve(x ** 2, np.ones(n) / n, 'same').max())
    x = x * 10 ** (lvl / 20) / r
    x = np.where(np.abs(x) > .7, np.sign(x) * (.7 + .27 * np.tanh((np.abs(x) - .7) / .27)), x)
    e = np.sqrt(np.convolve(x ** 2, np.ones(882) / 882, 'same')); on = np.flatnonzero(e > .0035)
    x = x[:min(len(x), on[-1] + 1)]
    if tail: x = x[:int(tail * SR)]
    return fade(x, .0005, min(.12, len(x) / SR / 5))

# ---- 音 ---------------------------------------------------------------------------------------
# 組み立て: 鋭い頭（実際の発砲・鋼の打撃）＋ 腹に来る打撃 ＋ その場の破裂・噴流 ＋ 装甲の鳴り ＋ 街の跳ね返り
BP = [.84, 2.26, 1.55]
def jet(i, g=0, len=.55, p=1.0):
    return mix(L(M(4) + 'rocket-engine/rocket_engine.001.wav', g - 1, p=1.55 * p, t=None, len=len, d=len / 2.2, a=.004, hp=90),
               L(SF + f'thrusterFire_00{i % 5}.ogg', g - 3, p=1.2 * p, len=len, d=len / 2, a=.004, hp=120), noise(len, 800 * p, g + 1, a=.004, q=2.6), noise(len * .7, 2800, g - 6, a=.003, q=2))
def armor(i, g=0, at=0, p=1.0, d=.35): return L(f'{CLANG}{[10, 8, 6, 11][i % 4]}.wav', g, at, p, d=d, len=min(2.2, d * 5), hp=70)
def clank(i, g=0, at=0, p=1.0): return L(f'{DM}{["05", "02", "03", "06"][i % 4]}', g, at, p)
S = {
  'shotAR': (3, lambda i: master(mix(
      L(GUN + 'Unkown.wav', 3, t=[2.31, 3.69, .26][i], len=.34, d=.075, hp=180), L(W + 'machinegun_fire.ogg', 0, p=.82 + .03 * i, d=.10), L(BG + f'cannon_0{[4, 1, 4][i]}.ogg', 0, p=1.15, d=.07),
      thump(210, 62, .16, 3), L(DM + '04', -13, .03, 1.3), L(WM + f'metal_hit_0{[1, 3, 4][i]}.ogg', -19, .05)), -10.5, sat=2.0, wet=.20, size=.8, tail=.75)),
  'shotSG': (2, lambda i: master(mix(
      L(GUN + 'Black Powder.wav', 4, t=BP[i], len=.7, d=.17, p=.9), L(W + 'riotgun_fire_strong.ogg', 2, p=.92, d=.30), L(CANNON, 1, p=1.35, d=.22, hp=60), thump(180, 46, .34, 4)), -8.5, sat=2.2, wet=.34)
      , lambda i: mix(L(M(9) + 'gun-reload-sounds/**/shotguncock_0', 0, raw=True))),
  'shotGR': (2, lambda i: master(mix(
      L(W + 'grenlaunch_strong.ogg', 2, p=.80 + .05 * i, d=.22), L(CANNON, 2, p=1.6, d=.12, lp=1800), L(BG + 'cannon_02.ogg', 0, p=.72, d=.14), thump(150, 58, .28, 4), armor(i, -12, .02, 1.3, .16), clank(1, -9, .16, .9)), -11, sat=1.8, wet=.24)),
  'shotATR': (2, lambda i: master(mix(
      L(GUN + 'Black Powder.wav', 6, t=BP[i], len=1.0, d=.20, p=.74), L(GUN + 'Unkown.wav', 2, t=2.31, len=.8, d=.22, p=.80), L(CANNON, 5, p=.95, d=.5), L(MECHX, 0, p=.8, d=.25), L(CHUNKY, -3, .03, 1.0, len=2.2, d=.55),
      thump(230, 38, .55, 6), armor(i, -13, .05, .8, .5)), -7, sat=2.2, wet=.4, size=1.5)),
  'explosion': (3, lambda i: master(mix(
      L(GUN + 'Black Powder.wav', 1, t=BP[i], len=.6, d=.10, p=.62), L(CHUNKY, 4, p=[.92, 1.0, .85][i], len=3.4, d=.9), L(BOOM1, 1, p=.86, len=2.6, d=.5), L(SF + f'explosionCrunch_00{[1, 3, 4][i]}.ogg', 2, p=.8, d=.7), L(CANNON, 3, p=.8, d=.5),
      thump(170, 33, .8, 6), L(BFH + f'rock_falling_0{[3, 9, 1][i]}.ogg', -10, .32), L(BFH + f'metal_falling_0{[1, 2, 3][i]}.ogg', -13, .5, .8)), -7.5, sat=2.0, wet=.34, size=1.4)),
  'thrust': (3, lambda i: master(mix(
      L(BG + f'cannon_0{[2, 1, 4][i]}.ogg', 1, p=.75, d=.07), thump(170, 48, .30, 4), jet(i, 4, .6, [1, .93, 1.07][i]), L(W + 'rocket_fire_strong.ogg', 0, p=.85, d=.16), armor(i, -14, .05, 1.1, .2)), -14, sat=1.7, wet=.16)),
  'jump': (2, lambda i: master(mix(
      clank(i, -2, 0, .75), L(WM + 'metal_close_01.ogg', -5, 0, .6), L(BG + 'cannon_02.ogg', 2, .05, .66, d=.10), thump(180, 42, .38, 5, .05), np.concatenate([np.zeros(int(.05 * SR)), jet(i, 5, 1.1, .9)]), L(W + 'rocket_fire_strong.ogg', 1, .05, .72, d=.25)), -13, sat=1.8, wet=.2)),
  'retro': (2, lambda i: master(mix(L(BG + 'cannon_04.ogg', 2, p=.9, d=.06), thump(190, 56, .24, 3), jet(i, 5, .5, 1.25), clank(2 + i, -8, .04, .85)), -12, sat=1.7, wet=.15)),
  'catapult': (1, lambda i: master(mix(
      armor(0, 4, 0, .7, .6), clank(1, 2, 0, .7), L(CANNON, 4, .02, .9, d=.5), thump(180, 36, .7, 5, .01), np.concatenate([np.zeros(int(.06 * SR)), jet(0, 3, 1.5, .8) * np.exp(-np.arange(len(jet(0, 3, 1.5, .8))) / SR / .45)]), L(WM + 'metal_sheet_03.ogg', -6, .1, .5), L(W + 'rocket_fly_strong.ogg', -3, .08, .9, d=.35)), -9, sat=2.0, wet=.35, size=1.3)),
  'land': (3, lambda i: master(mix(
      L(BFH + f'metal_hit_0{[5, 3, 4][i]}.ogg', 3, p=.72), clank(i, 1, 0, .62), thump(150, 36, .5, 7), L(KI + f'impactMining_00{i}.ogg', 3, p=.8, d=.3), L(BG + 'cannon_02.ogg', -1, p=.55, d=.12, lp=2500), armor(i, -4, .045, .82, .4), L(WM + 'metal_slam_01.ogg', -4, .09, .62), L(BFH + f'rock_falling_0{[2, 1, 4][i]}.ogg', -9, .12)), -9, sat=2.0, wet=.26)),
  'landS': (2, lambda i: master(mix(clank(2 + i, 0, 0, .75), thump(130, 48, .22, 5), L(KI + f'impactMetal_heavy_00{i}.ogg', 1, p=.8), armor(i, -12, .03, 1.1, .14), L(WM + 'metal_slam_01.ogg', -9, .07, .8)), -14, sat=1.5, wet=.12)),
  'step': (4, lambda i: master(mix(L(DM + ['03', '06', '01', '04'][i], 0, p=.78), thump(120, 52, .16, 4), L(KI + f'impactMetal_heavy_00{i}.ogg', 1, p=.85), L(WM + f'metal_hit_0{[1, 3, 4, 1][i]}.ogg', -13, .06, .7)), -19, sat=1.4, wet=.08)),
  'deploy': (1, lambda i: master(mix(L(C + '30-cc0-sfx-loops/machine_06.ogg', 0, p=.85, len=.5, a=.05), L(WM + 'metal_open_01.ogg', -5, 0, .7), clank(1, -7, .36, .8)), -19, sat=1.3, wet=.06)),
  'anchor': (2, lambda i: master(mix(
      L(GUN + 'Black Powder.wav', 0, t=BP[i], len=.4, d=.05, p=.8), L(BFH + f'metal_hit_0{[5, 4][i]}.ogg', 4, p=.6), armor(i, 4, .004, .62, .75), clank(0, 3, 0, .55), thump(210, 34, .6, 7), L(KI + 'impactMining_003.ogg', 3, p=.7), L(BFH + 'rock_breaking_01.ogg', -7, .04, .8)), -7.5, sat=2.2, wet=.34)),
  'unanchor': (1, lambda i: master(mix(clank(0, 0, 0, .8), L(DM + '10', -6, .03, .8, len=.3), L(WM + 'metal_open_01.ogg', -2, .05, .75), L(WM + 'metal_slam_01.ogg', -1, .22, .75), thump(120, 58, .18, 1, .22)), -15, sat=1.5, wet=.12)),
  'crash': (2, lambda i: master(mix(
      L(O + 'crash-collision/qubodup-crash.ogg', 4, p=.68), L(BFH + f'metal_hit_0{[2, 5][i]}.ogg', 3, p=.6), armor(1 + i, 1, .01, .66, .8), thump(170, 34, .6, 7), L(BFH + 'rock_breaking_01.ogg', 0, .02, .7), L(CHUNKY, -2, .02, .9, len=1.6, d=.35), L(BFH + f'rock_falling_0{[3, 9][i]}.ogg', -6, .2), L(WM + 'metal_falling_01.ogg', -13, .15, .7)), -8, sat=2.1, wet=.32)),
  'collapse': (1, lambda i: master(mix(
      L(M(10) + 'robotic-transformations/ROBOTIC_Transformation_Sweep_03_Up_stereo.wav', -8, 0, .8, len=1.1, rev=True, lp=1500, a=.03), L(DM + '10', -4, .1, .5, raw=True), L(BFH + 'metal_hit_05.ogg', 4, .5, .5), armor(3, 2, .51, .6, .9), clank(1, 3, .5, .5), thump(150, 32, .8, 7, .5), L(CHUNKY, -3, .5, .8, len=1.6, d=.4), L(BFH + 'metal_falling_02.ogg', -8, .85, .6), L(DM + '11', -9, 1.05, .5)), -9, sat=1.9, wet=.25)),
  # 振る音（当たっても外れても鳴る）。命中の打撃は bladeHit・pileHit に分けた
  'blade': (2, lambda i: master(mix(
      L(W + 'electrobolt_strong.ogg', 1, .05, .7, len=.7, d=.16, hp=300), L(M(12) + f'swishes-sound-pack/swishes/swishes/swish-{[9, 7][i]}.wav', 3, 0, .5, raw=True), L(M(12) + f'swishes-sound-pack/swishes/swishes/swish-{[7, 9][i]}.wav', 0, .03, .36, raw=True),
      thump(170, 58, .24, 0, .06), noise(.5, 1500, 3, .05, .01, 2.5), noise(.35, 4200, -5, .05, .006, 1.8)), -13.5, sat=1.8, wet=.2)),
  'pile': (2, lambda i: master(mix(
      L(GUN + 'Black Powder.wav', 5, t=BP[i], len=.7, d=.13, p=.8), L(CANNON, 3, p=1.1, d=.25), clank(1, 0, .035, .7), armor(i, -6, .04, 1.0, .25), thump(240, 42, .42, 6), L(DM + '10', -7, .3, .8, len=.35), L(WM + 'metal_slam_01.ogg', -4, .62, .7)), -9, sat=2.2, wet=.3)),
  'shieldPulse': (1, lambda i: master(mix(
      L(W + 'plasmagun_strong_explosion.ogg', 2, p=.6), L(SF + 'lowFrequency_explosion_000.ogg', 3, p=1.2, d=.5), L(BFH + 'glass_breaking_02.ogg', -3, 0, .7), L(W + 'electrobolt_strong.ogg', 0, 0, .6, d=.35), L(CANNON, 2, p=1.0, d=.4), thump(260, 40, .6, 5)), -8.5, sat=2.0, wet=.4, size=1.3)),
  'hurt': (3, lambda i: master(mix(
      L(BFH + f'metal_hit_0{[4, 2, 3][i]}.ogg', 3, p=.8), clank(i + 1, 1, 0, .85), L(KI + f'impactPlate_heavy_00{[0, 4, 2][i]}.ogg', 1, p=.9), thump(180, 56, .2, 5), L(WM + f'metal_hit_0{[4, 2, 5][i]}.ogg', -10, .01, .8), armor(i, -11, .02, 1.2, .2)), -13.5, sat=1.9, wet=.1)),
  # 命中。刃: 激突の頭 → 刃が装甲を削り切る（鉄をヤスリで削る録音を低くしたもの）→ 切り口が裂けて火花が噴く → 焼けた鉄の音と破片
  'bladeHit': (3, lambda i: master(mix(
      L(CLASH + f'{[4, 8, 1][i]}.ogg', 9, 0, .5, d=.09), L(BLADES + ['Axe Katana Blade on Blade', 'Sabre Katana Blade on Blade', 'Dagger Katana Blade on Blade'][i] + '.wav', 0, .002, .62, len=1.2, d=.13, hp=300), L(M(9) + 'cannon-hit-cannon/cannon_hit_cannon_0.ogg', 8, 0, [1.05, .96, 1.15][i], d=.10), L(BFH + f'metal_hit_0{[5, 2, 5][i]}.ogg', 7, 0, [.62, .7, .55][i]), thump(230, 40, .34, 9),
      sheet(L(FILE + f'{[17, 21, 18][i]}.wav', 2, .035, [.62, .55, .7][i], t=[.6, 1.1, .8][i], len=.5, d=.13, hp=420)), L(CRUNCH + f'0{[2, 3, 1][i]}.mp3.flac', -2, .06, [.62, .58, .7][i], d=.16), L(CHUNKY, -5, .05, 1.25, len=1.2, d=.16),
      L(BG + 'fw_02.ogg', -7, .12, [.9, 1.05, .8][i], len=1.0, d=.34, hp=900), L(HISS + f'{i + 1}.wav', -8, .12, .72, len=1.1, d=.30), L(M(8) + 'electricity-game-sound-pack/snaploop.wav', -9, .09, .8, t=[.4, 1.6, 2.8][i], len=.6, d=.2),
      L(BFH + f'metal_falling_0{[1, 2, 1][i]}.ogg', -13, [.42, .5, .36][i], [.8, .7, .95][i]), L(KI + f'impactPlate_heavy_00{[1, 3, 0][i]}.ogg', -15, .30, .7)), -6.5, sat=1.7, wet=.26, size=1.15)),
  # 杭: 装甲を打ち抜く破断 → 鋼の芯が鳴る → 機体の内側で破裂 → 裂けた板と破片が落ちる
  'pileHit': (3, lambda i: master(mix(
      L(O + 'crash-collision/qubodup-crash.ogg', 5, .008, [.72, .64, .8][i], d=.16), L(M(9) + 'cannon-hit-cannon/cannon_hit_cannon_0.ogg', 9, .008, [.82, .9, .76][i], d=.16), L(BFH + 'metal_hit_05.ogg', 9, .008, [.5, .56, .46][i]), L(CLASH + f'{[1, 4, 9][i]}.ogg', 7, .008, .42, d=.08), armor(i, 3, .012, [.6, .66, .55][i], .55), thump(250, 36, .45, 11, .008),
      L(CRUNCH + f'0{[4, 5, 3][i]}.mp3.flac', -1, .07, [.55, .6, .5][i], d=.2), L(CHUNKY, -2, .13, [1.05, .95, 1.15][i], len=1.8, d=.26), L(BOOM1, -3, .13, .95, len=1.4, d=.2), thump(160, 42, .28, -2, .13), L(WM + f'metal_sheet_0{[6, 3, 6][i]}.ogg', -8, .18, .5),
      L(M(8) + 'electricity-game-sound-pack/snaploop.wav', -9, .22, .7, t=[.9, 2.2, 3.4][i], len=.6, d=.22), L(HISS + f'{i + 3}.wav', -10, .25, .6, len=1.2, d=.4), L(BFH + f'metal_falling_0{[2, 1, 2][i]}.ogg', -14, [.5, .42, .58][i], .65), L(WM + 'metal_falling_01.ogg', -21, .72, .75), L(BFH + f'rock_falling_0{[3, 1, 9][i]}.ogg', -17, .45, .9)), -5.3, sat=1.8, wet=.28, size=1.3)),
  'overheat': (1, lambda i: master(mix(*[mix(np.concatenate([np.zeros(int(.13 * k * SR)), jet(k, 3 - 2.5 * k, .16, .9 - .1 * k)]), thump(120 - 12 * k, 50, .14, 3 - 2 * k, .13 * k)) for k in range(4)],
      clank(0, -3, .5, .8), noise(1.1, 2400, 0, .5, .05, 2), L(M(9) + 'thruster/space_ship_0.ogg', -8, .5, 1.3, t=4.2, len=.9, d=.35, hp=300)), -15, sat=1.6, wet=.15)),
  'recover': (1, lambda i: master(mix(clank(1, -2, 0, 1.0), L(WM + 'metal_close_01.ogg', -3, .02, .9), jet(0, -3, .5, 1.1)), -19, sat=1.4, wet=.1)),
  'farBlast': (3, lambda i: master(mix(L(O + 'muffled-distant-explosion/NenadSimic - Muffled Distant Explosion.wav', 0, p=[1.3, 1.1, 1.5][i], len=3, d=.9), L(CHUNKY, -4, .02, .7 + .1 * i, len=3, d=.7, lp=900)), -15, sat=1.4, wet=.5, size=1.9, pn=0)),
  'farGun': (2, lambda i: master(mix(*[L(GUN + 'Unkown.wav', -2 * (k % 2), .105 * k + .012 * (k * 7 % 3), .92, t=[2.31, .26, 3.69][k % 3], len=.3, d=.06, lp=1500, hp=180) for k in range(5 + 3 * i)]), -17, sat=1.2, wet=1.2, size=1.9, pn=0)),
  'metalCreak': (2, lambda i: master(mix(L(DM + ['10', '02'][i], 0, p=.42, raw=True), L(M(9) + '27-metal-audio-samples-sfx/27-Metal-Audio-Samples-blacklodgegames.com_/27-Metal-Audio-Samples-blacklodgegames.com/**/metal_grit_0' + '12'[i], -4, .1, .45, raw=True, lp=1800)), -19, sat=1.2, wet=.5, size=1.4, pn=0)),
  'rubble': (3, lambda i: master(mix(L(BFH + f'rock_falling_0{[3, 1, 9][i]}.ogg', 0, p=.8), L(BFH + f'rock_falling_0{[8, 2, 3][i]}.ogg', -3, .35, .7), L(C + f'80-CC0-RPG-SFX/stones_0{i + 1}.ogg', -5, .15, .75)), -19, sat=1.1, wet=.3, pn=0)),
  'ventKnock': (2, lambda i: master(mix(armor(2 + i, 0, 0, .8, .4), L(DM + '13', -3, 0, .6)), -19, sat=1.1, wet=.6, size=1.4, pn=0)),
}
def pump(x):   # SG: 撃ったあとの給弾（引く 0.17 秒・戻す 0.46 秒。05i の PUMP_BACK・PUMP_FWD と同じ時刻）
    f = M(9) + 'gun-reload-sounds/shotguncock_0.wav'; f = f if (SRC / f).exists() else str(next((SRC / M(9)).glob('gun-reload-sounds/**/shotguncock_0.wav')).relative_to(SRC))
    return mix(x, L(f, -5, .17, .85, len=.16, raw=True) * .5, L(f, -1, .43, .8, t=.24, len=.2) * .5, clank(1, -8, .45, .9) * .5)

def loop(x, sec):   # 継ぎ目の無い繰り返し。前後に同じ波形を足して、MP3 のずれを吸収する
    n, c = int(sec * SR), int(.35 * SR); y = x[:n].copy(); w = np.linspace(0, np.pi / 2, c); y[:c] = x[:c] * np.sin(w) + x[n:n + c] * np.cos(w)
    m = int(.15 * SR); return np.concatenate([y[-m:], y, y[:m]])
def tile(f, sec, p=1, hp=None, lp=None):
    x = load(f); x = np.interp(np.arange(0, x.size - 1, p), np.arange(x.size), x); c = int(.3 * SR); out = x; w = np.linspace(0, np.pi / 2, c)
    while out.size < (sec + .5) * SR: out = np.concatenate([out[:-c], out[-c:] * np.cos(w) + x[:c] * np.sin(w), x[c:]])
    if hp: out = flt(out, 'highpass', hp)
    if lp: out = flt(out, 'lowpass', lp)
    out = out[:int((sec + .4) * SR)]; return out / np.sqrt(np.mean(out ** 2)) * .2
def lp_jet():
    s = 3.0; x = tile(M(4) + 'rocket-engine/rocket_engine.001.wav', s, 1.5, hp=70) * .5 + tile(M(9) + 'thruster/space_ship_0.ogg', s, .8, hp=120, lp=5000) * .9 + tile(SF + 'spaceEngineLarge_003.ogg', s, 1.1, hp=90) * .3
    n = rng.standard_normal(x.size); x += .12 * flt(flt(n, 'highpass', 500), 'lowpass', 2600)
    return s, np.tanh(2.2 * x)
def lp_scrape():
    s = 2.4; g = f'{DM}'.replace('dull_metal_collision_', 'metal_grit_01'); x = tile(C + '30-cc0-sfx-loops/rolling.ogg', s, .8) * .6 + tile(g, s, .6, hp=150) * .8 + tile(C + '30-cc0-sfx-loops/noise_01.ogg', s, .7) * .35
    return s, np.tanh(2 * x)

def main():
    out, clips, at = [np.zeros(int(.1 * SR))], {}, int(.1 * SR)
    put = lambda x, gap=.12: (out.extend([x, np.zeros(int(gap * SR))]), len(x) + int(gap * SR))[1]
    for name, spec in S.items():
        clips[name] = []
        for i in range(spec[0]):
            x = spec[1](i)
            if name == 'shotSG': x = pump(x)
            clips[name].append([round(at / SR, 3), round(len(x) / SR, 3)])
            if len(sys.argv) > 2: subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', f'{sys.argv[2]}/{name}_{i}.wav'], input=x.astype('<f4').tobytes(), check=True)
            at += put(x)
    loops = {}
    for name, fn in (('jet', lp_jet), ('scrape', lp_scrape)):
        s, x = fn(); x = loop(x, s); x *= .16 / np.sqrt(np.mean(x ** 2)); loops[name] = [round(at / SR + .15, 3), s]; at += put(np.clip(x, -.95, .95))
    dst = ROOT / 'assets/sfx/sfx.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-b:a', '112k', str(dst)], input=np.concatenate(out).astype('<f4').tobytes(), check=True)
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
main()
