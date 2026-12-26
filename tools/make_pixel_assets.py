# 画素テスト用の配置と模様を作る（ゲームの素材は使わない）
import json, numpy as np
from PIL import Image
R = np.random.default_rng(7); N = 1024
def noise(oct_):
    a = np.zeros((N, N))
    for o in oct_:
        g = R.random((o, o)); im = Image.fromarray((g * 255).astype('uint8')).resize((N * 3, N * 3), Image.BICUBIC) if False else Image.fromarray((np.tile(g, (3, 3)) * 255).astype('uint8')).resize((N * 3, N * 3), Image.BICUBIC)
        a += np.asarray(im)[N:2 * N, N:2 * N] / 255.0
    return a / len(oct_)
def save(name, h, col, rough, metal, k):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    n = np.dstack([-gx, gy, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    Image.fromarray((np.clip(col, 0, 1) * 255).astype('uint8')).save(f'pixel/{name}_albedo.png')
    Image.fromarray(((n * 0.5 + 0.5) * 255).astype('uint8')).save(f'pixel/{name}_normal.png')
    Image.fromarray((np.clip(np.dstack([np.ones_like(h), rough, metal]), 0, 1) * 255).astype('uint8')).save(f'pixel/{name}_orm.png')
y, x = np.mgrid[0:N, 0:N]; n1 = noise([8, 32, 128]); n2 = noise([16, 64, 256])
# 外壁: タイルと窓（4 x 4 枠）
u, v = (x % 256) / 256, (y % 256) / 256; win = (u > .18) & (u < .82) & (v > .2) & (v < .8); tile = ((x % 32 < 2) | (y % 16 < 2)) & ~win
h = np.where(win, 0.0, 0.6) - tile * 0.15 + n2 * 0.06
col = np.dstack([.56 + .2 * n1, .52 + .2 * n1, .47 + .2 * n1]) * np.where(tile, .7, 1)[..., None]; col = np.where(win[..., None], np.dstack([.07 + .05 * n1, .09 + .05 * n1, .12 + .05 * n1]), col)
save('wall', h, col, np.where(win, .12 + .1 * n2, .7 + .25 * n2), np.where(win, .6, 0.0), 4)
# 路面
crack = np.abs(n1 - .5) < .012; h = n2 * .5 - crack * .3
save('road', h, np.dstack([.2 + .2 * n2] * 3) * np.where(crack, .5, 1)[..., None], .55 + .45 * n1, np.zeros((N, N)), 5)
# 空（映り込み用）と煙
v = np.linspace(0, 1, 256)[:, None]; w = np.linspace(0, 1, 512)[None, :]
c = np.clip(np.sin(w * 25 + np.sin(v * 18) * 2) * .06 + np.sin(w * 63 + v * 40) * .03, -1, 1)
sky = np.dstack([np.where(v < .5, .5 + .25 * v * 2, .22) + c, np.where(v < .5, .56 + .22 * v * 2, .21) + c, np.where(v < .5, .64 + .16 * v * 2, .2) + c])
Image.fromarray((np.clip(sky, 0, 1) * 255).astype('uint8')).save('pixel/sky.png')
s = 256; yy, xx = np.mgrid[0:s, 0:s] / (s - 1) * 2 - 1; r = np.hypot(xx, yy); a = np.clip(1 - r, 0, 1) ** 1.2 * (.55 + .7 * np.asarray(Image.fromarray((n2 * 255).astype('uint8')).resize((s, s))) / 255)
Image.fromarray((np.clip(np.dstack([np.full((s, s), .62), np.full((s, s), .57), np.full((s, s), .52), a * .55]), 0, 1) * 255).astype('uint8')).save('pixel/smoke.png')
b = []
for side in (-1, 1):
    z = 14.0
    while z > -170:
        d = float(R.uniform(8, 15)); wd = float(R.uniform(10, 16)); b.append([round(side * (9 + wd / 2), 2), round(z - d / 2, 2), round(wd, 2), round(d, 2), round(float(R.uniform(9, 30)), 2)]); z -= d + float(R.choice([0, 0, 2.5]))
p = [[round(float(R.uniform(-8, 8)), 2), round(float(R.uniform(-90, -4)), 2), round(float(R.uniform(.5, 2.2)), 2), round(float(R.uniform(.5, 2.2)), 2), round(float(R.uniform(.4, 1.8)), 2), round(float(R.uniform(0, 3)), 2)] for _ in range(150)]
q = [[round(float(R.uniform(-2.5, 2.5)), 2), round(float(R.uniform(-5, 5)), 2), round(float(R.uniform(-17, -13)), 2), round(float(R.uniform(9, 13)), 2)] for _ in range(24)]
json.dump({'buildings': b, 'props': p, 'smoke': q}, open('pixel/layout.json', 'w')); print(len(b), len(p), len(q))
