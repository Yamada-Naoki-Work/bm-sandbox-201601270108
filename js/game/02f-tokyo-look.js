// ============================================================================
// 02f-tokyo-look.js
// 東京ステージの質感: 模様（色・凹凸・つや・発光を 1 組で描く）・映り込み・材質・質感の設定（高／低）
//  - 外壁・店先・看板・小物の模様は 1 枚（1024px）にまとめる。看板に文字は入れない（色と図形だけ）
//  - 「高」: 凹凸（normalMap）・つや（roughnessMap / metalnessMap）・空と街並みの映り込み（envMap）を使う
//    「低」: 色と発光だけ。形と当たり判定は「高」と同じ（対人VS で端末ごとに違っても結果は変わらない）
//  - 映り込みは天候ごとに描いた 1 枚の絵（正距円筒）。その場の景色を写し直すことはしない（軽さを優先）
//  - 読み込み時には THREE の物（模様・材質）を作らない（見た目の乱数の並びが変わるため）。全部 createTokyoMaterials から
//  - 建物の影は焼き込み（bakeTokyoShadows）: ステージを作るときに 1 回だけ計算して 1 枚の絵にし、材質の計算で日なた・日かげを決める。毎フレームの影の描画には建物を入れない
// 主な定義: tokyoLookHigh, setTokyoLookHigh, TOKYO_FACADE_ORIGIN, TOKYO_REGION, TOKYO_MISC, createTokyoMaterials, updateTokyoLookForWeather, bakeTokyoShadows, patchTokyoBake, tokyoBakedShadowAt
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---------------------------------------------------------------- 質感の設定（この端末に保存）
const TOKYO_LOOK_KEY = 'bm.envDetail.v1';
let tokyoLookHigh = true;
try { tokyoLookHigh = localStorage.getItem(TOKYO_LOOK_KEY) !== 'low'; } catch (_) {}
const tokyoLook = { env: null, glow: null, glowMeshes: [], room: { value: 0.2 } };   // env = 映り込みの絵（WebGLRenderTarget）
// この質感の仕組み（模様・映り込み・焼き込み）を使うエリアか
function isTokyoLookArea(key = currentAreaKey) { return key === 'TOKYO_CITY' || key === 'KAWASAKI' || key === 'VOXEL_CITY'; }
function syncTokyoLookButton() {
  const btn = document.getElementById('tokyoLookBtn');
  if (btn) btn.textContent = tokyoLookHigh ? tx('drawer.tokyo_look_high') : tx('drawer.tokyo_look_low');
}
function setTokyoLookHigh(on) {
  tokyoLookHigh = Boolean(on);
  try { localStorage.setItem(TOKYO_LOOK_KEY, tokyoLookHigh ? 'high' : 'low'); } catch (_) {}
  syncTokyoLookButton();
  // 東京を表示中なら作り直す（対人VS 中は次に開いたときから）
  if (isTokyoLookArea() && !netMatch.active) { applyBattleAreaEnvironment(currentAreaKey); resetAll(); }
}
{
  const btn = document.getElementById('tokyoLookBtn');
  if (btn) btn.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setTokyoLookHigh(!tokyoLookHigh); });
  syncTokyoLookButton();
}

// ---------------------------------------------------------------- 模様の割り付け（1024px の中の位置。px）
// 外壁 4 種（8スパン × 6階。1枠 64px）: 0 タイル張り / 1 金属パネルと連窓 / 2 打ち放しコンクリート / 3 窓の無い壁（隣と接する側）
const TOKYO_FACADE_ORIGIN = [[0, 0], [512, 0], [0, 384], [512, 384]];
const TOKYO_FACADE_FLOORS = 6;
const TOKYO_REGION = {
  shop: (i) => [(((i % 16) + 16) % 16) * 64, 768, 64, 64],            // 店先 16 種（1スパン × 1階）
  signV: (i) => [(i % 8) * 64, 832, 64, 192],                         // 縦の看板 8 種
  signH: (i) => [512 + (i % 4) * 128, 832, 128, 64],                  // 横の看板 4 種
  misc: (i) => [512 + (i % 8) * 64, 896 + (i >> 3) * 64, 64, 64]      // 小物（TOKYO_MISC）
};
const TOKYO_MISC = { FLAT: 0, ROOF: 1, AC_TOP: 2, AC_SIDE: 3, DOOR: 4, TANK: 5, AWNING: 6, RAIL: 7, CONTAINER: 8, BARRIER: 9, GRATE: 10, BOARD: 11, STEEL: 12, PLATE: 13, PIPES: 14, LAMP: 15 };   // 13〜15 は工場用（川崎）
const TOKYO_SIGN_COLORS = [['#8e1f1c', '#f3ead6'], ['#1d3f74', '#f4f0df'], ['#e4d9bd', '#4a2a18'], ['#1f5a3c', '#f4efd9'], ['#d8a21e', '#24180d'], ['#e9ece9', '#1b5a8a'], ['#23262b', '#e8c04a'], ['#e6e1d2', '#a3261f']];

// 自然なむら（写実寄りの見た目のため。2026-12-26 ユーザー「もう少しフォトリアルなイメージを志向している」）:
// 四角や丸で描いた模様は作り物に見えるので、大きさの違うむらを重ねた雲のような濃淡（上下左右がつながる）を掛ける
// 戻り値 = 0〜1 の濃淡（S×S）。cells = いちばん大きいむらの数（1 辺あたり）
function tokyoFbm(S, seed, cells, octaves = 4) {
  const out = new Float32Array(S * S);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++, amp *= 0.5) {
    const n = cells << o, L = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) L[i] = cellHash(i % n, Math.floor(i / n), seed * 7 + o);
    for (let y = 0; y < S; y++) {
      const fy = y / S * n, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty), r0 = (iy % n) * n, r1 = ((iy + 1) % n) * n;
      for (let x = 0; x < S; x++) {
        const fx = x / S * n, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx), a = ix % n, b = (ix + 1) % n;
        out[y * S + x] += amp * ((L[r0 + a] * (1 - sx) + L[r0 + b] * sx) * (1 - sy) + (L[r1 + a] * (1 - sx) + L[r1 + b] * sx) * sy);
      }
    }
    total += amp;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
// 絵 c（S×S の canvas）に、濃淡を掛け算で重ねる。暗い所が lo 倍・明るい所が 1 倍。warm = 暗い所を少し茶色に寄せる
function tokyoNoiseLayer(c, S, seed, cells, lo, warm = 0) {
  if (!c) return;
  const N = tokyoFbm(S, seed, cells), cv = document.createElement('canvas'), x = cv.getContext('2d');
  cv.width = cv.height = S;
  const img = x.createImageData(S, S), D = img.data;
  for (let i = 0; i < N.length; i++) { const v = lo + (1 - lo) * THREE.MathUtils.smoothstep(N[i], 0.3, 0.7), d = (1 - v) * warm; D[i * 4] = 255 * Math.min(1, v + d * 0.3); D[i * 4 + 1] = 255 * v; D[i * 4 + 2] = 255 * Math.max(0, v - d * 0.5); D[i * 4 + 3] = 255; }
  x.putImageData(img, 0, 0);
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'multiply'; c.drawImage(cv, 0, 0); c.restore();
}
function tokyoCanvas(w, fill, h = w) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const c = cv.getContext('2d');
  c.fillStyle = fill; c.fillRect(0, 0, w, h);
  return c;
}
function tokyoTexture(ctx, repeat = false) {
  const t = new THREE.CanvasTexture(ctx.canvas);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = repeat ? tokyoMaxAnisotropy() : 4;
  return t;
}
const tokyoGray = (v) => { const n = Math.round(v * 255); return `rgb(${n},${n},${n})`; };
// 高さの絵（明るいほど手前に出る）から、凹凸の向きの模様（normalMap）を作る
function tokyoNormalFromHeight(hctx, strength) {
  const S = hctx.canvas.width, src = hctx.getImageData(0, 0, S, S).data, raw = new Float32Array(S * S), h = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) raw[i] = src[i * 4];
  // 3×3 でならす（1px の段がなめらかな縁になる）
  for (let y = 1; y < S - 1; y++) for (let x = 1, i = y * S + 1; x < S - 1; x++, i++) h[i] = (raw[i - S - 1] + raw[i - S] + raw[i - S + 1] + raw[i - 1] + raw[i] + raw[i + 1] + raw[i + S - 1] + raw[i + S] + raw[i + S + 1]) / 9;
  const out = tokyoCanvas(S, 'rgb(128,128,255)'), img = out.createImageData(S, S), d = img.data, k = strength / 255;
  for (let i = 0; i < S * S; i++) { d[i * 4] = d[i * 4 + 1] = 128; d[i * 4 + 2] = 255; d[i * 4 + 3] = 255; }
  for (let y = 2; y < S - 2; y++) for (let x = 2, i = y * S + 2; x < S - 2; x++, i++) {
    const nx = -(h[i + 1] - h[i - 1]) * k, ny = (h[i + S] - h[i - S]) * k, l = 1 / Math.sqrt(nx * nx + ny * ny + 1);
    d[i * 4] = (nx * l * 0.5 + 0.5) * 255; d[i * 4 + 1] = (ny * l * 0.5 + 0.5) * 255; d[i * 4 + 2] = (l * 0.5 + 0.5) * 255;
  }
  out.putImageData(img, 0, 0);
  return out;
}

// ---------------------------------------------------------------- 外壁・店先・看板・小物（1 枚）
function createTokyoAtlasSet(hi) {
  const S = 1024, P = 64, col = tokyoCanvas(S, '#fff'), lit = tokyoCanvas(S / 2, '#000'), hgt = hi ? tokyoCanvas(S, tokyoGray(0.6)) : null, orm = hi ? tokyoCanvas(S, 'rgb(0,230,0)') : null;
  lit.scale(0.5, 0.5);
  // 1 回の指定で 色 c・発光 e・高さ h（0〜1）・粗さ r と金属 m をそろえて塗る。t: 1 = 棟ごとの色（頂点の色）を掛ける所（壁。窓や枠には掛けない。「高」だけ）
  const put = (x, y, w, h, o) => {
    if (o.c) { col.fillStyle = o.c; col.fillRect(x, y, w, h); }
    if (o.e) { lit.fillStyle = o.e; lit.fillRect(x, y, w, h); }
    if (!hi) return;
    if (o.h !== undefined) { hgt.fillStyle = tokyoGray(o.h); hgt.fillRect(x, y, w, h); }
    if (o.r !== undefined) { orm.fillStyle = `rgb(${o.t ? 255 : 0},${Math.round(o.r * 255)},${Math.round((o.m || 0) * 255)})`; orm.fillRect(x, y, w, h); }
  };
  // 色だけ明るく（a > 0）・暗く（a < 0）
  const shade = (x, y, w, h, a) => { col.fillStyle = a > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${-a})`; col.fillRect(x, y, w, h); };
  const FRAME = { c: 'rgb(118,120,120)', h: 0.72, r: 0.4, m: 0.75 };
  const glass = (j, e) => ({ c: `rgb(${208 + j},${226 + j},${238 + j})`, h: 0.3, r: 0.08, m: 1, e });
  // 窓 1 つ（枠・ガラス・水切り）。割れた窓・カーテン・ブラインド・明かりのついた窓が混じる
  const pane = (x, y, w, h, id, split = true) => {
    const r = (n) => tokyoRnd(id, n), k = r(1), j = Math.round((r(2) - 0.5) * 22);
    put(x - 2, y - 2, w + 4, h + 4, FRAME);
    if (k < 0.17) {
      put(x, y, w, h, { c: 'rgb(11,11,12)', h: 0.1, r: 1, e: '#000' });
      col.fillStyle = 'rgb(122,136,142)'; col.beginPath(); col.moveTo(x, y + h); col.lineTo(x + w * (0.3 + r(5) * 0.5), y + h); col.lineTo(x, y + h * r(6) * 0.7); col.fill();
    } else if (k < 0.36) {
      put(x, y, w, h, { c: `rgb(${190 + j},${182 + j},${164 + j})`, h: 0.34, r: 0.5, m: 0.2, e: r(3) < 0.3 ? 'rgb(150,112,64)' : null });
      for (let q = x + 3; q < x + w; q += 5) shade(q, y, 1, h, -0.12);
    } else {
      put(x, y, w, h, glass(j, r(3) < 0.16 ? (r(4) < 0.7 ? 'rgb(255,204,132)' : 'rgb(198,222,236)') : null));
      shade(x, y, w, 4, -0.34); shade(x, y, 2, h, -0.2);
      if (k < 0.6) { const bh = Math.round(h * (0.2 + r(8) * 0.6)); put(x, y, w, bh, { c: 'rgb(203,198,184)', h: 0.36, r: 0.6, m: 0.1 }); for (let q = y + 2; q < y + bh; q += 3) shade(x, q, w, 1, -0.14); }
    }
    if (split) put(x + w / 2 - 1, y - 1, 2, h + 2, FRAME);
    put(x - 3, y + h + 2, w + 6, 3, { c: 'rgb(170,168,160)', h: 0.84, r: 0.7 });
    // 汚し: 水切りの下の雨だれ（枠の下の端まで）と、割れた窓の上のすす
    const bottom = Math.floor(y / P) * P + P;
    for (let d = 0; d < 4; d++) {
      const dx = x - 2 + r(20 + d) * (w + 2), len = Math.min(bottom - (y + h + 5), 4 + r(24 + d) * 13), g = col.createLinearGradient(0, y + h + 5, 0, y + h + 5 + len);
      if (len < 2) continue;
      g.addColorStop(0, `rgba(34,29,23,${0.2 + r(28 + d) * 0.25})`); g.addColorStop(1, 'rgba(34,29,23,0)');
      col.fillStyle = g; col.fillRect(dx, y + h + 5, 1.2 + r(32 + d) * 2.2, len);
    }
    if (k < 0.17) { const g = col.createLinearGradient(0, y - 12, 0, y - 2); g.addColorStop(0, 'rgba(12,10,9,0)'); g.addColorStop(1, 'rgba(12,10,9,0.5)'); col.fillStyle = g; col.fillRect(x + w * 0.1, Math.max(bottom - P, y - 12), w * 0.8, Math.min(10, y - 2 - (bottom - P))); }
  };
  for (let kind = 0; kind < 4; kind++) for (let fy = 0; fy < TOKYO_FACADE_FLOORS; fy++) for (let bx = 0; bx < 8; bx++) {
    const X = TOKYO_FACADE_ORIGIN[kind][0] + bx * P, Y = TOKYO_FACADE_ORIGIN[kind][1] + fy * P, id = kind * 100 + fy * 8 + bx + 400, r = (n) => tokyoRnd(id, n), j = Math.round((r(9) - 0.5) * 10);
    if (kind === 0) {
      put(X, Y, P, P, { c: `rgb(${222 + j},${220 + j},${214 + j})`, h: 0.6, r: 0.55, t: 1 });
      for (let t = 0; t < 8; t++) { put(X, Y + t * 8, P, 1, { c: 'rgb(178,176,170)', h: 0.5, r: 0.9 }); for (let q = (t % 2) * 8; q < P; q += 16) put(X + q, Y + t * 8, 1, 8, { c: 'rgb(182,180,174)', h: 0.5 }); }
      pane(X + 12, Y + 12, 40, 34, id);
      if (r(13) < 0.3) { put(X + 42, Y + 51, 18, 11, { c: 'rgb(206,206,199)', h: 0.88, r: 0.6, m: 0.2 }); put(X + 44, Y + 53, 9, 7, { c: 'rgb(84,86,86)', h: 0.74, r: 0.7 }); }
    } else if (kind === 1) {
      put(X, Y, P, P, { c: `rgb(${200 + j},${204 + j},${206 + j})`, h: 0.6, r: 0.42, m: 0.55, t: 1 });
      put(X, Y, 1, P, { c: 'rgb(124,128,130)', h: 0.45 }); put(X, Y + 54, P, 1, { c: 'rgb(124,128,130)', h: 0.45 });
      pane(X + 3, Y + 10, 58, 36, id);
    } else if (kind === 2) {
      put(X, Y, P, P, { c: `rgb(${198 + j},${196 + j},${190 + j})`, h: 0.6, r: 0.92, t: 1 });
      put(X, Y + 31, P, 1, { c: 'rgb(162,160,154)', h: 0.5 }); put(X + 31, Y, 1, P, { c: 'rgb(166,164,158)', h: 0.5 });
      for (const [qx, qy] of [[8, 8], [24, 8], [40, 8], [56, 8], [8, 40], [56, 40]]) put(X + qx, Y + qy, 2, 2, { c: 'rgb(122,120,114)', h: 0.4 });
      if (bx % 2 === 0) pane(X + 9, Y + 15, 30, 30, id); else pane(X + 20, Y + 8, 36, 44, id, false);
    } else {
      put(X, Y, P, P, { c: `rgb(${188 + j},${186 + j},${180 + j})`, h: 0.6, r: 0.95, t: 1 });
      put(X, Y + 31, P, 1, { c: 'rgb(152,150,144)', h: 0.5 }); if (bx % 2 === 0) put(X, Y, 1, P, { c: 'rgb(156,154,148)', h: 0.5 });
      if (bx === 2 || bx === 6) { put(X + 28, Y, 5, P, { c: 'rgb(132,136,138)', h: 0.86, r: 0.5, m: 0.6 }); put(X + 26, Y + 20, 9, 3, { c: 'rgb(100,104,106)', h: 0.92 }); }
      if (r(14) < 0.14) { put(X + 10, Y + 18, 16, 12, { c: 'rgb(64,66,66)', h: 0.44, r: 0.8 }); for (let q = 20; q < 30; q += 3) shade(X + 10, Y + q, 16, 1, 0.16); }
    }
    if (r(10) < 0.5) { const gr = col.createLinearGradient(0, Y + 44, 0, Y + P); gr.addColorStop(0, 'rgba(46,38,28,0.4)'); gr.addColorStop(1, 'rgba(46,38,28,0)'); col.fillStyle = gr; col.fillRect(X + r(11) * 44, Y + 44, 5 + r(12) * 14, 20); }   // 雨だれ
    put(X, Y + 62, P, 2, { h: 0.5 }); shade(X, Y + 61, P, 3, -0.18);   // 階の目地
  }
  // 全体の汚れ（自然なむら: 数階ぶんの大きさと、タイル数枚ぶんの大きさ）
  tokyoNoiseLayer(col, S, 11, 5, 0.72, 1); tokyoNoiseLayer(col, S, 12, 34, 0.88, 0.6);
  for (let i = 0; i < 260; i++) { col.fillStyle = 'rgba(40,33,24,0.05)'; col.fillRect(tokyoRnd(i, 81) * S, tokyoRnd(i, 82) * 740, 20 + tokyoRnd(i, 83) * 70, 14 + tokyoRnd(i, 84) * 60); }
  // 店先（上の帯は文字の無い看板）
  for (let i = 0; i < 16; i++) {
    const [X, Y] = TOKYO_REGION.shop(i), t = i % 5, [bg, fg] = TOKYO_SIGN_COLORS[i % 8], on = i % 3 === 0;
    put(X, Y, P, P, { c: 'rgb(124,120,112)', h: 0.6, r: 0.85 });
    put(X + 1, Y + 1, 62, 13, { c: bg, h: 0.8, r: 0.35, e: on ? bg : null });
    put(X + 5, Y + 6, 54, 3, { c: fg, e: on ? fg : null });
    if (t === 0 || t === 2) {
      put(X + 4, Y + 16, 56, 46, { c: t ? 'rgb(132,136,136)' : 'rgb(106,116,120)', h: 0.5, r: 0.45, m: 0.7 });
      for (let l = 16; l < 60; l += 4) { put(X + 4, Y + l, 56, 2, { h: 0.62 }); shade(X + 4, Y + l + 3, 56, 1, -0.25); }
      put(X + 2, Y + 16, 2, 46, FRAME); put(X + 60, Y + 16, 2, 46, FRAME);
    } else if (t === 4) {
      put(X + 4, Y + 16, 56, 46, { c: 'rgb(13,13,14)', h: 0.08, r: 1 }); put(X + 2, Y + 16, 2, 46, FRAME); put(X + 60, Y + 16, 2, 46, FRAME);
    } else {
      const e = i % 2 ? 'rgb(210,160,96)' : null;
      put(X + 3, Y + 15, 58, 47, FRAME);
      put(X + 5, Y + 17, 25, 43, glass(-40, e)); put(X + 34, Y + 17, 25, 43, glass(-52, e)); shade(X + 5, Y + 17, 54, 6, -0.35);
      put(X + 5, Y + 50, 54, 10, { c: 'rgb(96,92,86)', h: 0.64, r: 0.8, e: '#000' });
    }
    put(X, Y + 60, P, 4, { c: 'rgb(84,82,78)', h: 0.68, r: 0.9, e: '#000' });
  }
  // 看板（文字は入れない。色と図形だけ）
  const motif = (c, x, y, w, h, fg, i) => {
    const tall = h > w, n = tall ? 4 : 3, step = (tall ? h : w) / n, s = Math.min(w, h, step) * 0.28;
    c.fillStyle = fg; c.strokeStyle = fg; c.lineWidth = 3;
    for (let k = 0; k < n; k++) {
      const cx = tall ? x + w / 2 : x + step * (k + 0.5), cy = tall ? y + step * (k + 0.5) : y + h / 2, kind = (i + k * 3) % 5;
      c.beginPath();
      if (kind === 0) c.arc(cx, cy, s, 0, Math.PI * 2);
      else if (kind === 1) c.rect(cx - s, cy - s, s * 2, s * 2);
      else if (kind === 2) { c.moveTo(cx, cy - s * 1.25); c.lineTo(cx + s * 1.25, cy); c.lineTo(cx, cy + s * 1.25); c.lineTo(cx - s * 1.25, cy); c.closePath(); }
      else if (kind === 3) for (const q of [-0.9, -0.2, 0.5]) c.rect(cx - s, cy + s * q, s * 2, s * 0.45);
      else { c.arc(cx, cy, s, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.arc(cx, cy, s * 0.4, 0, Math.PI * 2); }
      c.fill();
    }
  };
  const sign = (region, i, colors) => {
    const [X, Y, w, h] = region, [bg, fg] = colors, on = i % 3 !== 1;   // 3 つに 1 つは消えている
    put(X, Y, w, h, { c: bg, h: 0.62, r: 0.28, e: on ? bg : null });
    for (const [a, b, cw, ch] of [[X, Y, w, 3], [X, Y + h - 3, w, 3], [X, Y, 3, h], [X + w - 3, Y, 3, h]]) put(a, b, cw, ch, { c: 'rgb(58,60,64)', h: 0.82, r: 0.5, m: 0.6, e: '#000' });
    col.strokeStyle = fg; col.lineWidth = 2; col.strokeRect(X + 7, Y + 7, w - 14, h - 14);
    motif(col, X + 8, Y + 10, w - 16, h - 20, fg, i);
    if (on) motif(lit, X + 8, Y + 10, w - 16, h - 20, fg, i);
  };
  for (let i = 0; i < 8; i++) sign(TOKYO_REGION.signV(i), i, TOKYO_SIGN_COLORS[i]);
  for (let i = 0; i < 4; i++) sign(TOKYO_REGION.signH(i), i + 2, TOKYO_SIGN_COLORS[(i * 3 + 1) % 8]);
  // 看板の汚し: 上の縁からのさびだれ・下にたまった汚れ・色あせ・四隅の留め具のさび（色の絵だけ。夜の光り方は変えない）
  for (let i = 0; i < 12; i++) {
    const [X, Y, W, Hh] = i < 8 ? TOKYO_REGION.signV(i) : TOKYO_REGION.signH(i - 8), r = (n) => tokyoRnd(i + 900, n);
    col.save(); col.beginPath(); col.rect(X, Y, W, Hh); col.clip();
    col.fillStyle = 'rgba(58,50,40,0.2)'; col.fillRect(X, Y, W, Hh);   // 全体のくすみ
    for (let d = 0; d < (i < 8 ? 12 : 22); d++) {
      const x = X + 2 + r(40 + d) * (W - 4), len = Hh * (0.15 + r(52 + d) * 0.6), rust = r(64 + d) < 0.45, g = col.createLinearGradient(0, Y, 0, Y + len);
      g.addColorStop(0, rust ? `rgba(104,58,28,${0.55 + r(76 + d) * 0.35})` : `rgba(22,19,15,${0.45 + r(76 + d) * 0.35})`); g.addColorStop(1, 'rgba(40,30,22,0)');
      col.fillStyle = g; col.fillRect(x, Y, 2 + r(88 + d) * 5, len);
    }
    { const g = col.createLinearGradient(0, Y + Hh * 0.72, 0, Y + Hh); g.addColorStop(0, 'rgba(30,26,20,0)'); g.addColorStop(1, 'rgba(30,26,20,0.6)'); col.fillStyle = g; col.fillRect(X, Y + Hh * 0.72, W, Hh * 0.28); }
    for (let d = 0; d < 5; d++) { const w = W * (0.2 + r(100 + d) * 0.4), h = Hh * (0.06 + r(105 + d) * 0.16); col.fillStyle = `rgba(214,210,200,${0.08 + r(110 + d) * 0.1})`; col.fillRect(X + r(115 + d) * (W - w), Y + r(120 + d) * (Hh - h), w, h); }
    for (const [cx, cy] of [[X + 4, Y + 4], [X + W - 4, Y + 4], [X + 4, Y + Hh - 4], [X + W - 4, Y + Hh - 4]]) { const g = col.createRadialGradient(cx, cy, 0, cx, cy, 7); g.addColorStop(0, 'rgba(96,52,24,0.55)'); g.addColorStop(1, 'rgba(96,52,24,0)'); col.fillStyle = g; col.fillRect(cx - 7, cy - 7, 14, 14); }
    col.restore();
  }
  // 小物
  const cell = (k) => TOKYO_REGION.misc(k), MI = TOKYO_MISC;
  { const [X, Y] = cell(MI.FLAT); put(X, Y, P, P, { c: '#fff', h: 0.6, r: 0.9, t: 1 }); }
  { const [X, Y] = cell(MI.ROOF); put(X, Y, P, P, { c: 'rgb(150,152,150)', h: 0.58, r: 0.8, t: 1 }); for (const q of [0, 21, 42]) put(X + q, Y, 2, P, { c: 'rgb(116,118,116)', h: 0.72 }); for (let i = 0; i < 9; i++) shade(X + tokyoRnd(i, 85) * 50, Y + tokyoRnd(i, 86) * 50, 8 + tokyoRnd(i, 87) * 12, 6 + tokyoRnd(i, 88) * 10, -0.08); }
  { const [X, Y] = cell(MI.AC_TOP); put(X, Y, P, P, { c: 'rgb(206,206,200)', h: 0.62, r: 0.55, m: 0.3 });
    for (const [c, rad, hh, gc] of [[col, 24, 0, 'rgb(64,66,66)'], [col, 7, 0, 'rgb(120,122,122)'], [hgt, 24, 0.42, null], [hgt, 7, 0.6, null]]) if (c) { c.fillStyle = gc || tokyoGray(hh); c.beginPath(); c.arc(X + 32, Y + 32, rad, 0, Math.PI * 2); c.fill(); }
    for (let a = 0; a < 6; a++) { col.strokeStyle = 'rgb(150,152,152)'; col.lineWidth = 2; col.beginPath(); col.moveTo(X + 32, Y + 32); col.lineTo(X + 32 + Math.cos(a * 1.047) * 24, Y + 32 + Math.sin(a * 1.047) * 24); col.stroke(); } }
  { const [X, Y] = cell(MI.AC_SIDE); put(X, Y, P, P, { c: 'rgb(208,208,201)', h: 0.62, r: 0.55, m: 0.3 }); put(X + 8, Y + 8, 48, 46, { c: 'rgb(92,94,94)', h: 0.5, r: 0.7 }); for (let q = 10; q < 54; q += 4) put(X + 8, Y + q, 48, 2, { c: 'rgb(168,170,168)', h: 0.66 }); put(X, Y + 58, P, 6, { c: 'rgb(150,150,144)', h: 0.7 }); }
  { const [X, Y] = cell(MI.DOOR); put(X, Y, P, P, { c: 'rgb(116,124,128)', h: 0.56, r: 0.5, m: 0.6 }); for (const [a, b, w, h] of [[0, 0, P, 4], [0, 0, 4, P], [60, 0, 4, P]]) put(X + a, Y + b, w, h, FRAME); put(X + 12, Y + 10, 40, 20, { c: 'rgb(104,112,116)', h: 0.5 }); put(X + 12, Y + 36, 40, 20, { c: 'rgb(104,112,116)', h: 0.5 }); put(X + 49, Y + 31, 6, 3, { c: 'rgb(206,206,200)', h: 0.86, r: 0.3, m: 0.9 }); }
  { const [X, Y] = cell(MI.TANK); put(X, Y, P, P, { c: 'rgb(210,216,218)', h: 0.6, r: 0.5 }); for (const q of [0, 32]) { put(X + q, Y, 2, P, { c: 'rgb(170,176,178)', h: 0.76 }); put(X, Y + q, P, 2, { c: 'rgb(170,176,178)', h: 0.76 }); }
    for (const c of [col, hgt]) if (c) { c.strokeStyle = c === col ? 'rgba(90,96,98,0.35)' : tokyoGray(0.7); c.lineWidth = 2; for (const [a, b] of [[0, 0], [32, 0], [0, 32], [32, 32]]) { c.beginPath(); c.moveTo(X + a + 4, Y + b + 4); c.lineTo(X + a + 28, Y + b + 28); c.moveTo(X + a + 28, Y + b + 4); c.lineTo(X + a + 4, Y + b + 28); c.stroke(); } } }
  { const [X, Y] = cell(MI.AWNING); for (let q = 0; q < 8; q++) put(X + q * 8, Y, 8, P, { c: q % 2 ? 'rgb(255,255,255)' : 'rgb(190,190,190)', h: q % 2 ? 0.63 : 0.57, r: 0.85, t: 1 }); shade(X, Y + 50, P, 14, -0.12); }
  { const [X, Y] = cell(MI.RAIL); put(X, Y, P, P, { c: 'rgb(226,226,220)', h: 0.6, r: 0.5, m: 0.3, t: 1 }); for (let q = 4; q < P; q += 10) put(X + q, Y, 3, P, { c: 'rgb(196,196,190)', h: 0.74 }); put(X, Y, P, 5, { c: 'rgb(210,210,204)', h: 0.82 }); for (let i = 0; i < 5; i++) { col.fillStyle = 'rgba(120,70,40,0.3)'; col.fillRect(X + tokyoRnd(i, 89) * 56, Y + 40 + tokyoRnd(i, 90) * 20, 5, 6); } }
  { const [X, Y] = cell(MI.CONTAINER); for (let q = 0; q < 16; q++) put(X + q * 4, Y, 4, P, { c: q % 2 ? 'rgb(240,240,240)' : 'rgb(184,184,184)', h: q % 2 ? 0.74 : 0.48, r: 0.55, m: 0.45, t: 1 }); put(X, Y, P, 4, { c: 'rgb(170,170,170)', h: 0.82 }); put(X, Y + 60, P, 4, { c: 'rgb(150,150,150)', h: 0.82 }); for (let i = 0; i < 7; i++) { col.fillStyle = 'rgba(96,52,28,0.3)'; col.fillRect(X + tokyoRnd(i, 91) * 58, Y + tokyoRnd(i, 92) * 30, 3, 14 + tokyoRnd(i, 93) * 20); } }
  { const [X, Y] = cell(MI.BARRIER); put(X, Y, P, P, { c: 'rgb(198,196,188)', h: 0.6, r: 0.92 });
    col.save(); col.beginPath(); col.rect(X, Y + 4, P, 12); col.clip(); for (let q = -16; q < P + 16; q += 16) { col.fillStyle = 'rgb(214,170,40)'; col.beginPath(); col.moveTo(X + q, Y + 16); col.lineTo(X + q + 12, Y + 4); col.lineTo(X + q + 20, Y + 4); col.lineTo(X + q + 8, Y + 16); col.fill(); col.fillStyle = 'rgb(30,30,30)'; col.beginPath(); col.moveTo(X + q + 8, Y + 16); col.lineTo(X + q + 20, Y + 4); col.lineTo(X + q + 28, Y + 4); col.lineTo(X + q + 16, Y + 16); col.fill(); } col.restore();
    const gr = col.createLinearGradient(0, Y + 40, 0, Y + P); gr.addColorStop(0, 'rgba(40,34,26,0)'); gr.addColorStop(1, 'rgba(40,34,26,0.4)'); col.fillStyle = gr; col.fillRect(X, Y + 40, P, 24);
    for (let i = 0; i < 6; i++) put(X + tokyoRnd(i, 94) * 58, Y + 18 + tokyoRnd(i, 95) * 40, 4, 3, { c: 'rgb(150,148,140)', h: 0.45 }); }
  { const [X, Y] = cell(MI.GRATE); put(X, Y, P, P, { c: 'rgb(96,100,102)', h: 0.62, r: 0.5, m: 0.7 }); for (let q = 0; q < P; q += 4) { put(X + q, Y, 1, P, { c: 'rgb(48,50,52)', h: 0.4 }); if (q % 8 === 0) put(X, Y + q, P, 1, { c: 'rgb(48,50,52)', h: 0.4 }); } }
  { const [X, Y] = cell(MI.BOARD); put(X, Y, P, P, { c: 'rgb(230,230,230)', h: 0.6, r: 0.45, m: 0.3, t: 1 }); for (const [a, b, w, h, c] of [[5, 6, 24, 30, 'rgb(168,186,198)'], [33, 6, 26, 18, 'rgb(200,170,150)'], [33, 28, 26, 30, 'rgb(176,192,160)'], [5, 40, 24, 18, 'rgb(206,196,150)']]) put(X + a, Y + b, w, h, { c, h: 0.5, r: 0.2, e: c }); }
  { const [X, Y] = cell(MI.STEEL); put(X, Y, P, P, { c: 'rgb(88,92,96)', h: 0.6, r: 0.5, m: 0.7, t: 1 }); for (let q = 0; q < P; q += 16) put(X + q, Y, 2, P, { c: 'rgb(64,68,72)', h: 0.74 }); for (let q = 8; q < P; q += 24) put(X, Y + q, P, 2, { c: 'rgb(64,68,72)', h: 0.74 }); }
  // 工場用: 溶接した鋼板（継ぎ目・錆のたれ）／並んだ配管／灯り（夕方と夜に光る）
  { const [X, Y] = cell(MI.PLATE); put(X, Y, P, P, { c: 'rgb(232,232,228)', h: 0.6, r: 0.5, m: 0.35, t: 1 });
    for (const q of [0, 21, 42]) put(X, Y + q, P, 1, { c: 'rgb(186,186,182)', h: 0.48 });
    for (const [a, b] of [[0, 0], [32, 21], [12, 42], [48, 42]]) put(X + a, Y + b, 1, 21, { c: 'rgb(190,190,186)', h: 0.48 });
    for (let i = 0; i < 7; i++) { const gx = X + 3 + tokyoRnd(i, 96) * 56, gy = Y + tokyoRnd(i, 97) * 30, g = col.createLinearGradient(0, gy, 0, gy + 30); g.addColorStop(0, 'rgba(120,66,34,0.42)'); g.addColorStop(1, 'rgba(120,66,34,0)'); col.fillStyle = g; col.fillRect(gx, gy, 2 + tokyoRnd(i, 98) * 3, 30); } }
  { const [X, Y] = cell(MI.PIPES); put(X, Y, P, P, { c: 'rgb(60,62,64)', h: 0.3, r: 0.8, t: 1 });
    for (let q = 0; q < 4; q++) { const y = Y + 2 + q * 16; put(X, y, P, 12, { c: 'rgb(236,236,232)', h: 0.62, r: 0.38, m: 0.5, t: 1 }); put(X, y + 3, P, 5, { c: 'rgb(255,255,255)', h: 0.86, t: 1, r: 0.3, m: 0.5 }); put(X, y + 10, P, 2, { c: 'rgb(170,170,166)', h: 0.5, r: 0.5, m: 0.5, t: 1 }); put(X + 20 + q * 9, y, 3, 12, { c: 'rgb(150,150,146)', h: 0.92, r: 0.5, m: 0.6, t: 1 }); } }
  { const [X, Y] = cell(MI.LAMP); put(X, Y, P, P, { c: 'rgb(250,244,225)', h: 0.6, r: 0.4, e: 'rgb(255,236,190)' }); }
  return { map: hi ? bakeTokyoMap(col, tokyoNormalFromHeight(hgt, 4.5), orm, 'wall') : tokyoTexture(col), lit: tokyoTexture(lit) };
}

// ---------------------------------------------------------------- 路面（アスファルト 18m・歩道の平板 5m でくり返す）
const TOKYO_ROAD_TILE = 12;   // 路面の模様 1 枚の大きさ（m）。1024px なので 1px ≒ 1.2cm
function createTokyoRoadSet(hi) {
  const S = 1024, col = tokyoCanvas(S, 'rgb(76,76,79)'), hgt = hi ? tokyoCanvas(S, tokyoGray(0.5)) : null, orm = hi ? tokyoCanvas(S, 'rgb(0,222,0)') : null, r = tokyoRnd;
  for (let i = 0; i < 46000; i++) {   // 骨材の粒（1〜3cm）と、まばらな大きい粒
    const x = r(i, 43) * S, y = r(i, 44) * S, big = i % 9 === 0, s = big ? 2 + r(i, 45) * 2 : 1 + r(i, 45) * 1.3, dark = r(i, 42) < 0.5;
    col.fillStyle = dark ? `rgba(18,18,20,${big ? 0.13 : 0.2})` : `rgba(182,182,178,${big ? 0.09 : 0.13})`; col.fillRect(x, y, s, s);
    if (hi) { hgt.fillStyle = dark ? 'rgba(0,0,0,0.3)' : 'rgba(255,255,255,0.3)'; hgt.fillRect(x, y, s, s); }
  }
  for (let i = 0; i < 26; i++) {   // 広いむら（タイヤの通り道・油じみ）
    const x = r(i, 60) * S, y = r(i, 61) * S, rad = 60 + r(i, 62) * 150, v = r(i, 63) < 0.6 ? '20,20,22' : '150,150,146', g = col.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${v},0.14)`); g.addColorStop(1, `rgba(${v},0)`); col.fillStyle = g;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { col.save(); col.translate(ox, oy); col.fillRect(x - rad, y - rad, rad * 2, rad * 2); col.restore(); }
  }
  tokyoNoiseLayer(col, S, 21, 4, 0.7); tokyoNoiseLayer(col, S, 22, 24, 0.86); tokyoNoiseLayer(hgt, S, 22, 24, 0.82);   // 自然なむら
  // ここから下の模様（補修の跡・ひび・水たまり）は 512px の座標で描く
  for (const c of [col, hgt, orm]) if (c) c.scale(2, 2);
  { const S = 512;
  for (let n = 0; n < 3; n++) {   // 補修の跡（くり返しが目立つので少なめ）
    const x = 30 + r(n, 52) * 330, y = 30 + r(n, 53) * 330, w = 50 + r(n, 54) * 100, h = 30 + r(n, 55) * 70;
    col.fillStyle = n % 2 ? 'rgba(26,26,28,0.34)' : 'rgba(130,130,126,0.13)'; col.fillRect(x, y, w, h);
    col.strokeStyle = 'rgba(14,14,16,0.5)'; col.lineWidth = 1.5; col.strokeRect(x, y, w, h);
    if (hi) { hgt.strokeStyle = 'rgba(0,0,0,0.6)'; hgt.lineWidth = 2; hgt.strokeRect(x, y, w, h); orm.fillStyle = n % 2 ? 'rgba(0,170,0,0.7)' : 'rgba(0,240,0,0.7)'; orm.fillRect(x, y, w, h); }
  }
  for (let n = 0; n < 6; n++) {   // ひび
    let x = 40 + r(n, 47) * (S - 80), y = 40 + r(n, 48) * (S - 80); const a = r(n, 49) * 6.28, path = [[x, y]];
    for (let k = 0; k < 16; k++) { x += Math.cos(a) * 5 + (r(n * 20 + k, 50) - 0.5) * 11; y += Math.sin(a) * 5 + (r(n * 20 + k, 51) - 0.5) * 11; path.push([x, y]); }
    for (const c of [col, hgt]) if (c) { c.strokeStyle = c === col ? 'rgba(12,12,12,0.5)' : 'rgba(0,0,0,0.85)'; c.lineWidth = c === col ? 1.2 : 2; c.beginPath(); path.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.stroke(); }
  }
  for (let n = 0; n < 7; n++) {   // 水たまり（色を濃く・なめらかに・よく映る）
    const rad = 22 + r(n, 56) * 44, x = rad + r(n, 57) * (S - rad * 2), y = rad + r(n, 58) * (S - rad * 2);
    const blob = (c, rgb, a) => { if (!c) return; const g = c.createRadialGradient(x, y, rad * 0.25, x, y, rad); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.save(); c.translate(x, y); c.scale(1, 0.55 + r(n, 59) * 0.4); c.translate(-x, -y); c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2); c.restore(); };
    blob(col, '18,20,24', 0.55); blob(hgt, '128,128,128', 0.95); blob(orm, '0,14,0', 1);
  }
  }
  return { map: hi ? bakeTokyoMap(col, tokyoNormalFromHeight(hgt, 2.6), orm, 'road', true) : tokyoTexture(col, true) };
}
function createTokyoWalkSet(hi) {
  const S = 512, N = 16, P = S / N, col = tokyoCanvas(S, 'rgb(96,93,88)'), hgt = hi ? tokyoCanvas(S, tokyoGray(0.36)) : null, orm = hi ? tokyoCanvas(S, 'rgb(0,225,0)') : null;
  for (let i = 0; i < N * N; i++) {   // 平板（約 31cm 角）。目地 2px、角を少し落とす
    const x = (i % N) * P, y = Math.floor(i / N) * P, v = 132 + Math.round((tokyoRnd(i, 41) - 0.5) * 26), warm = tokyoRnd(i, 40) < 0.18 ? 10 : 0;
    col.fillStyle = `rgb(${v + 4 + warm},${v},${v - 6})`; col.fillRect(x + 1, y + 1, P - 2, P - 2);
    col.fillStyle = 'rgba(255,255,255,0.07)'; col.fillRect(x + 1, y + 1, P - 2, 2); col.fillStyle = 'rgba(0,0,0,0.1)'; col.fillRect(x + 1, y + P - 3, P - 2, 2);
    if (hi) { hgt.fillStyle = tokyoGray(0.58 + tokyoRnd(i, 39) * 0.08); hgt.fillRect(x + 2, y + 2, P - 4, P - 4); orm.fillStyle = `rgb(0,${190 + Math.round(tokyoRnd(i, 38) * 40)},0)`; orm.fillRect(x + 1, y + 1, P - 2, P - 2); }
  }
  for (let i = 0; i < 14000; i++) {   // 表面のざらつき
    const x = tokyoRnd(i, 33) * S, y = tokyoRnd(i, 32) * S, dark = tokyoRnd(i, 31) < 0.55;
    col.fillStyle = dark ? 'rgba(30,28,24,0.16)' : 'rgba(230,228,220,0.12)'; col.fillRect(x, y, 1.4, 1.4);
    if (hi) { hgt.fillStyle = dark ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.2)'; hgt.fillRect(x, y, 1.4, 1.4); }
  }
  for (let i = 0; i < 40; i++) { col.fillStyle = 'rgba(40,36,30,0.10)'; col.fillRect(tokyoRnd(i, 37) * S, tokyoRnd(i, 36) * S, 20 + tokyoRnd(i, 35) * 80, 16 + tokyoRnd(i, 34) * 60); }
  tokyoNoiseLayer(col, S, 31, 4, 0.76, 0.5); tokyoNoiseLayer(col, S, 32, 28, 0.88);   // 自然なむら
  return { map: hi ? bakeTokyoMap(col, tokyoNormalFromHeight(hgt, 2.2), orm, 'plain', true) : tokyoTexture(col, true) };
}

// 土と瓦礫の地面（市街地 02h-city-look.js。色は頂点の色で変えるので、模様は明るめの灰色）
function createTokyoSoilSet(hi) {
  // 絵は 512px（下の模様は 256px の座標で描いて 2 倍に写す）。6m に 1 枚（CITY_LOOK_TILE）なので 1px ≒ 1.2cm
  const S = 256, col = tokyoCanvas(S * 2, 'rgb(196,192,186)'), hgt = hi ? tokyoCanvas(S * 2, tokyoGray(0.5)) : null, orm = hi ? tokyoCanvas(S * 2, 'rgb(0,240,0)') : null, r = tokyoRnd;
  for (let i = 0; i < 16000; i++) {   // 細かい砂つぶ（512px の座標）
    const x = r(i, 71) * S * 2, y = r(i, 72) * S * 2, dark = r(i, 73) < 0.55;
    col.fillStyle = dark ? 'rgba(60,52,44,0.22)' : 'rgba(250,246,238,0.2)'; col.fillRect(x, y, 1.3, 1.3);
    if (hi) { hgt.fillStyle = dark ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.25)'; hgt.fillRect(x, y, 1.3, 1.3); }
  }
  for (const c of [col, hgt, orm]) if (c) c.scale(2, 2);
  const wrap = (x, y, f) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) f(x + ox, y + oy); };
  for (let i = 0; i < 90; i++) {   // 大きなむら
    const x = r(i, 81) * S, y = r(i, 82) * S, rad = 14 + r(i, 83) * 34, v = r(i, 84) < 0.5 ? '70,62,52' : '236,232,224', up = r(i, 85);
    wrap(x, y, (X, Y) => {
      const g = col.createRadialGradient(X, Y, 0, X, Y, rad); g.addColorStop(0, `rgba(${v},0.22)`); g.addColorStop(1, `rgba(${v},0)`); col.fillStyle = g; col.fillRect(X - rad, Y - rad, rad * 2, rad * 2);
      if (hi) { const q = Math.round(60 + up * 150), e = hgt.createRadialGradient(X, Y, 0, X, Y, rad); e.addColorStop(0, `rgba(${q},${q},${q},0.5)`); e.addColorStop(1, `rgba(${q},${q},${q},0)`); hgt.fillStyle = e; hgt.fillRect(X - rad, Y - rad, rad * 2, rad * 2); }
    });
  }
  for (let i = 0; i < 2600; i++) {   // 砂つぶ
    const x = r(i, 86) * S, y = r(i, 87) * S, v = 110 + Math.round(r(i, 88) * 130), w = 1 + Math.floor(r(i, 89) * 2);
    col.fillStyle = `rgba(${v + 4},${v},${v - 6},0.5)`; col.fillRect(x, y, w, w);
    if (hi) { hgt.fillStyle = tokyoGray(0.3 + r(i, 90) * 0.5); hgt.fillRect(x, y, w, w); }
  }
  for (let i = 0; i < 150; i++) {   // コンクリートのかけら
    const x = r(i, 91) * S, y = r(i, 92) * S, w = 3 + r(i, 93) * 9, h = 3 + r(i, 94) * 7, a = r(i, 95) * 3.14, v = 150 + Math.round(r(i, 96) * 80);
    wrap(x, y, (X, Y) => {
      for (const [c, fill] of [[col, `rgb(${v + 3},${v},${v - 5})`], [hgt, tokyoGray(0.72 + r(i, 97) * 0.25)], [orm, `rgb(0,${200 + Math.round(r(i, 98) * 40)},0)`]]) {
        if (!c) continue;
        c.save(); c.translate(X, Y); c.rotate(a); c.fillStyle = fill; c.fillRect(-w / 2, -h / 2, w, h);
        if (c === col) { c.fillStyle = 'rgba(30,26,22,0.35)'; c.fillRect(-w / 2, h / 2 - 1, w, 1.5); }
        c.restore();
      }
    });
  }
  tokyoNoiseLayer(col, S * 2, 41, 4, 0.7, 0.8); tokyoNoiseLayer(col, S * 2, 42, 20, 0.85); tokyoNoiseLayer(hgt, S * 2, 42, 20, 0.8);   // 自然なむら
  return { map: hi ? bakeTokyoMap(col, tokyoNormalFromHeight(hgt, 3.2), orm, 'plain', true) : tokyoTexture(col, true) };
}
// 材質の一式に、土の地面（mats.soil）を足す。道路と歩道も頂点の色を受けるようにはしない（白のまま）
function addTokyoSoilMaterial(mats) {
  mats.soil = tokyoLitMaterial('plain', { color: bmHex('white'), vertexColors: true, map: createTokyoSoilSet(tokyoLookHigh).map });
  return mats.soil;
}

// ---------------------------------------------------------------- 映り込みの絵（空・雲・街並みの影。天候ごと）と、街灯の光
function createTokyoEnvTexture() {
  const W = getCityWeather(), c = tokyoCanvas(512, '#000', 256), css = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k).getStyle();
  const sky = c.createLinearGradient(0, 0, 0, 128);
  sky.addColorStop(0, css(W.skyZenith)); sky.addColorStop(0.55, css(W.cloudHigh)); sky.addColorStop(1, css(W.cloudLow));
  c.fillStyle = sky; c.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 46; i++) {   // 雲のむら
    const x = tokyoRnd(i, 61) * 512, y = 10 + tokyoRnd(i, 62) * 100, rx = 30 + tokyoRnd(i, 63) * 60;
    c.fillStyle = css(i % 2 ? W.cloudLow : W.cloudHigh); c.globalAlpha = 0.22;
    for (const o of [-512, 0, 512]) { c.beginPath(); c.ellipse(x + o, y, rx, rx * 0.3, 0, 0, Math.PI * 2); c.fill(); }
  }
  c.globalAlpha = 1;
  const light = Math.min(1, W.hemiIntensity * 0.42 + W.dirIntensity * 0.2), ground = c.createLinearGradient(0, 128, 0, 256);
  ground.addColorStop(0, css(W.bgHex, 0.8)); ground.addColorStop(1, css(0x4c4c4f, light));
  c.fillStyle = ground; c.fillRect(0, 128, 512, 128);
  for (let i = 0; i < 70; i++) {   // 街並み
    const x = tokyoRnd(i, 64) * 512, w = 8 + tokyoRnd(i, 65) * 22, h = 5 + Math.pow(tokyoRnd(i, 66), 2) * 34;
    c.fillStyle = css([0x9a968e, 0x8a8f94, 0x8e7f72][i % 3], light * (0.7 + tokyoRnd(i, 67) * 0.4)); c.fillRect(x, 129 - h, w, h + 2);
    if (W.windowLight > 0) for (let k = 0; k < 4; k++) if (tokyoRnd(i * 4 + k, 68) < 0.5) { c.fillStyle = css(0xffc880, W.windowLight); c.fillRect(x + 2 + tokyoRnd(i * 4 + k, 69) * (w - 4), 129 - h + 2 + tokyoRnd(i * 4 + k, 70) * (h - 4), 2, 2); }
  }
  // 粗い面ではぼやけて映るように、粗さごとの絵を作っておく（three.js の PMREM。作るのは天候が変わったときだけ）
  buildTokyoReflection(c);      // 建物の窓と水たまり用（02i-map-light.js）
  const t = new THREE.CanvasTexture(c.canvas), gen = new THREE.PMREMGenerator(renderer), target = gen.fromEquirectangular(t);
  gen.dispose(); t.dispose();
  return target;
}
function createTokyoGlowTexture() {
  const c = tokyoCanvas(64, '#000'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgb(255,255,255)'); g.addColorStop(0.25, 'rgb(120,120,120)'); g.addColorStop(0.6, 'rgb(28,28,28)'); g.addColorStop(1, 'rgb(0,0,0)');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c.canvas);
}
const TOKYO_GLOW_OPACITY = 0.6;   // 夜の街灯の光の濃さ（夕方は窓明かりと同じ割合で弱める）

// ---------------------------------------------------------------- 材質
//   B: 外壁・看板・小物（模様 1 枚） / far: 動けない外側の街並み（凹凸・映り込みなし） / C: 模様の無いコンクリート / paint: 車体・鉄
//   paintInst: 同じ形を並べて描く乗用車（白い所だけ、1 台ごとの色を掛ける） / wire: 電柱と電線（裏も描く） / road・walk・line: 路面 / glow: 街灯の光
function createTokyoMaterials() {
  const hi = tokyoLookHigh, W = getCityWeather(), A = createTokyoAtlasSet(hi), R = createTokyoRoadSet(hi), K = createTokyoWalkSet(hi), white = bmHex('white');
  const envTarget = hi ? createTokyoEnvTexture() : null, env = envTarget ? envTarget.texture : null, std = (o) => new THREE.MeshStandardMaterial(o);
  if (hi && !tokyoLight.rooms.value) tokyoLight.rooms.value = createTokyoRoomTexture();
  const wall = { color: white, vertexColors: true, map: A.map, emissive: white, emissiveMap: A.lit, emissiveIntensity: W.windowLight }, plain = (o) => tokyoLitMaterial('plain', o);
  const mats = {
    B: tokyoLitMaterial('wall', wall),
    far: plain(wall),
    C: plain({ color: white, vertexColors: true }),
    paint: std({ color: white, vertexColors: true, roughness: hi ? 0.4 : 0.5, metalness: hi ? 0.3 : 0.2, envMap: env, envMapIntensity: 0.5 }),
    wire: plain({ color: white, vertexColors: true, side: THREE.DoubleSide }),
    road: tokyoLitMaterial('road', { map: R.map }),
    walk: plain({ map: K.map }),
    line: plain({ color: 0xb9b7ae, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false }),
    glow: new THREE.MeshBasicMaterial({ map: createTokyoGlowTexture(), color: 0xffd9a6, transparent: true, opacity: TOKYO_GLOW_OPACITY * W.windowLight, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })
  };
  mats.far.userData.noNormal = true;   // 計測用のノーマルマップは、動けない外側の街並みには使わない
  mats.paint.userData.tkGrime = true;   // 車・街灯・電柱などにも汚しを掛ける（複製にも引き継がれる）
  mats.paintInst = mats.paint.clone();
  mats.paintInst.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', 'vColor = color;\n#ifdef USE_INSTANCING_COLOR\n\tif ( color.r + color.g + color.b > 2.94 ) vColor *= instanceColor.xyz;\n#endif');
  };
  tokyoLook.env = envTarget;
  tokyoLook.room.value = 0.4 * (1 - 0.85 * Math.min(1, W.windowLight));
  tokyoLook.glow = mats.glow;
  tokyoLook.glowMeshes = [];
  return mats;
}
// 天候が変わったとき: 映り込みの絵を描き直して差し替え、街灯の光の濃さを合わせる（setTokyoWindowLight から）
function updateTokyoLookForWeather() {
  const W = getCityWeather();
  tokyoLook.room.value = 0.4 * (1 - 0.85 * Math.min(1, W.windowLight));   // 窓の奥の部屋に入る外の光
  if (tokyoLook.glow) {
    tokyoLook.glow.opacity = TOKYO_GLOW_OPACITY * W.windowLight;
    for (const m of tokyoLook.glowMeshes) m.visible = W.windowLight > 0.01;
  }
  if (tokyoLook.env) {
    const old = tokyoLook.env, env = createTokyoEnvTexture();
    arenaGroup.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.envMap === old.texture) m.envMap = env.texture; });
    old.dispose();
    tokyoLook.env = env;
  }
}
function clearTokyoLook() { clearTokyoBake(); setRealtimeShadowRange(REALTIME_SHADOW_RANGE_DEFAULT); if (tokyoLook.env) tokyoLook.env.dispose(); tokyoLook.env = null; tokyoLook.glow = null; tokyoLook.glowMeshes = []; }

// ---------------------------------------------------------------- 建物の影の焼き込み
// 光の向きは天候で変わらない（14-simulation.js の dirLight: 機体から (35, 68, 25) の方向）ので、ステージを作るときに 1 回だけ計算する。
// 絵の 1 点 = 光に沿った 1 本の線（地面 y=0 を通る点 g で表す）。その線が箱（当たり判定の箱）の中を通るいちばん高い所 D(g) を持つ。
//   ある点 (x, y, z) は、同じ線の上で自分より高い所に箱があれば（y < D）日かげ。
//   絵の R = D を 0〜63.75m で、G = 地面（y≒0）用の、縁をぼかした日かげの濃さ、B = 地面の「隅の暗がり」（建物のそば・狭い路地ほど濃い。空からの光を弱める）。
//   壁の隅の暗がりは、同じ計算を頂点の色に掛けておく（applyTokyoWallShade。絵を読む回数を増やさない）。
// 材質の側では、太陽の光（平行光）だけをこの値で弱める。機体や車が落とす毎フレームの影とは掛け算になり、二重に暗くはならない。
const TOKYO_BAKE = { size: 640, lx: 35 / 68, lz: 25 / 68, maxH: 63.75, bias: 1.0, soft: 1.5, ao: 0.85, wallAo: 0.62 };
const tokyoBake = { tex: null, neutral: null, uniforms: { tkBake: { value: null }, tkBakeP: { value: null } }, D: null, A: null, wide: null, ao: null, n: 0, tick: 0 };
// 箱ぼかし（半径 r マス。縦横に 1 回ずつ）
function tokyoBoxBlur(src, n, r) {
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n), w = 2 * r + 1;
  for (let j = 0; j < n; j++) { let sum = 0; const q = j * n; for (let i = -r; i < n; i++) { if (i + r < n) sum += src[q + i + r]; if (i - r - 1 >= 0) sum -= src[q + i - r - 1]; if (i >= 0) tmp[q + i] = sum / w; } }
  for (let i = 0; i < n; i++) { let sum = 0; for (let j = -r; j < n; j++) { if (j + r < n) sum += tmp[(j + r) * n + i]; if (j - r - 1 >= 0) sum -= tmp[(j - r - 1) * n + i]; if (j >= 0) out[j * n + i] = sum / w; } }
  return out;
}
// 当たり判定の箱のほかに、影を焼き込む箱（車・並木など、当たり判定の無い物）。{ x, z, halfW, halfD, baseY, topY }。隅の暗がりには入れない
const tokyoBakeExtra = [];
function bakeTokyoShadows() {
  const n = tokyoLookHigh ? 1280 : 1024, S = TOKYO_BAKE.size, k = n / S, { lx, lz } = TOKYO_BAKE, D = new Float32Array(n * n), occ = new Float32Array(n * n);
  for (const o of obstacles.concat(tokyoBakeExtra)) {
    const x0 = o.x - o.halfW, x1 = o.x + o.halfW, z0 = o.z - o.halfD, z1 = o.z + o.halfD, y0 = o.baseY, y1 = o.topY;
    if (y1 <= 0.3) continue;
    if (y0 < 0.5 && !o.bakeOnly) {   // 地面に立っている物の範囲（隅の暗がり用。低い物は半分）
      const v = y1 - Math.max(0, y0) >= 2.5 ? 1 : 0.5, a0 = Math.max(0, Math.round((x0 + S / 2) * k)), a1 = Math.min(n, Math.round((x1 + S / 2) * k)), b0 = Math.max(0, Math.round((z0 + S / 2) * k)), b1 = Math.min(n, Math.round((z1 + S / 2) * k));
      for (let j = b0; j < b1; j++) for (let i = a0; i < a1; i++) if (occ[j * n + i] < v) occ[j * n + i] = v;
    }
    const i0 = Math.max(0, Math.floor((x0 - lx * y1 + S / 2) * k)), i1 = Math.min(n - 1, Math.ceil((x1 - lx * y0 + S / 2) * k));
    const j0 = Math.max(0, Math.floor((z0 - lz * y1 + S / 2) * k)), j1 = Math.min(n - 1, Math.ceil((z1 - lz * y0 + S / 2) * k));
    for (let j = j0; j <= j1; j++) {
      const gz = (j + 0.5) / k - S / 2, za = (z0 - gz) / lz, zb = (z1 - gz) / lz;
      for (let i = i0; i <= i1; i++) {
        const gx = (i + 0.5) / k - S / 2, lo = Math.max(y0, (x0 - gx) / lx, za), hi = Math.min(y1, (x1 - gx) / lx, zb);
        if (hi > lo && hi > D[j * n + i]) D[j * n + i] = hi;
      }
    }
  }
  // 地面の日かげ: 0 か 1 にしてから 2 回ぼかす（曇り空のやわらかい縁）
  let A = new Float32Array(n * n), T = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) A[i] = D[i] > 0.3 ? 1 : 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < n; j++) for (let i = 1, q = j * n + 1; i < n - 1; i++, q++) T[q] = (A[q - 1] + 2 * A[q] + A[q + 1]) / 4;
    for (let j = 1; j < n - 1; j++) for (let i = 0, q = j * n; i < n; i++, q++) A[q] = (T[q - n] + 2 * T[q] + T[q + n]) / 4;
  }
  // 隅の暗がり: 壁ぎわ（約 1.5m）と、建物に囲まれた度合い（約 7m）を混ぜる
  const tight = tokyoBoxBlur(tokyoBoxBlur(occ, n, Math.round(1.5 * k)), n, 1), wide = tokyoBoxBlur(tokyoBoxBlur(occ, n, Math.round(7 * k)), n, 2), ao = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) ao[i] = Math.min(1, 0.6 * tight[i] + 0.55 * wide[i]);
  const data = new Uint8Array(n * n * 3);
  for (let i = 0; i < n * n; i++) { data[i * 3] = Math.min(255, Math.round(D[i] / TOKYO_BAKE.maxH * 255)); data[i * 3 + 1] = Math.round(A[i] * 255); data[i * 3 + 2] = Math.round(ao[i] * 255); }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBFormat);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
  if (!tokyoBake.neutral) { tokyoBake.neutral = new THREE.DataTexture(new Uint8Array(3), 1, 1, THREE.RGBFormat); tokyoBake.neutral.unpackAlignment = 1; tokyoBake.neutral.needsUpdate = true; tokyoBake.uniforms.tkBakeP.value = new THREE.Vector4(lx, lz, 1 / S, 1); }
  if (tokyoBake.tex) tokyoBake.tex.dispose();
  Object.assign(tokyoBake, { tex, D, A, wide, ao, n });
  tokyoBake.uniforms.tkBake.value = tex;
}
// ほかのエリアへ移るとき: 影の絵を捨て、何も無い絵に差し替える（書き換えた材質はそのまま使える）
function clearTokyoBake() {
  if (tokyoBake.tex) { tokyoBake.tex.dispose(); tokyoBake.tex = null; tokyoBake.D = tokyoBake.A = tokyoBake.wide = tokyoBake.ao = null; tokyoBake.uniforms.tkBake.value = tokyoBake.neutral; }
}
// 材質に「焼き込んだ影で太陽の光を弱める」計算を足す（マップの軽い材質は 02i-map-light.js の patchTokyoLight、機体・車などの MeshStandardMaterial はここ。もとの onBeforeCompile は先に呼ぶ）
const TOKYO_WORLD_GLSL = '\tvec4 tkW = vec4( transformed, 1.0 );\n\t#ifdef USE_INSTANCING\n\t\ttkW = instanceMatrix * tkW;\n\t#endif\n\tvTkW = ( modelMatrix * tkW ).xyz;\n';
const TOKYO_BAKE_GLSL = () => `uniform sampler2D tkBake;\nuniform vec4 tkBakeP;\nvec2 tkBakeLit() {\n\t#ifdef TK_NO_BAKE\n\treturn vec2( 1.0 );\n\t#else\n\tvec4 t = texture2D( tkBake, ( vTkW.xz - tkBakeP.xy * vTkW.y ) * tkBakeP.z + 0.5 );\n\tfloat high = clamp( ( t.r * ${TOKYO_BAKE.maxH.toFixed(2)} - vTkW.y - ${TOKYO_BAKE.bias.toFixed(2)} ) / ${TOKYO_BAKE.soft.toFixed(2)}, 0.0, 1.0 );\n\treturn vec2( 1.0 - mix( t.g, high, smoothstep( 0.35, 1.2, vTkW.y ) ) * tkBakeP.w, 1.0 - ${TOKYO_BAKE.ao.toFixed(2)} * t.b * ( 1.0 - smoothstep( 0.3, 3.0, vTkW.y ) ) );\n\t#endif\n}\n`;
function patchTokyoBake(material) {
  if (!isTokyoLitMaterial(material) || material.userData.tkBake) return false;
  const prev = material.onBeforeCompile;
  material.userData.tkBake = true;
  if (material.userData.noBake) material.defines = Object.assign({}, material.defines, { TK_NO_BAKE: 1 });   // 影は受けない（位置の受け渡しだけ使う）
  let name = 'tkBake';
  // マップの小物（車・街灯・電柱など。userData.tkGrime）には、場所で決まる汚しも掛ける（02i-map-light.js。機体には掛けない）
  const grime = Boolean(material.userData.tkGrime) && !material.userData.tkLight && tokyoLookHigh && TOKYO_GRIME.on && TOKYO_GRIME.amount > 0;
  if (grime) { material.extensions = Object.assign({}, material.extensions, { derivatives: true }); name += ':g'; }
  const fade = Boolean(material.userData.tkGrime) && !material.userData.tkLight;
  if (fade) name += ':f';
  if (material.userData.tkLight) name = patchTokyoLight(material, prev);
  else material.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    if (grime) { if (!tokyoLight.grime) tokyoLight.grime = { value: createTokyoGrimeTexture() }; shader.uniforms.tkGrime = tokyoLight.grime; shader.uniforms.tkGrimeK = { value: TOKYO_GRIME.amount }; }
    shader.uniforms.tkBake = tokyoBake.uniforms.tkBake; shader.uniforms.tkBakeP = tokyoBake.uniforms.tkBakeP;
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vTkW;\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\n' + TOKYO_WORLD_GLSL);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying vec3 vTkW;\n' + TOKYO_BAKE_GLSL() + 'void main() {')
      .replace('#include <lights_fragment_begin>', 'vec2 tkLit = tkBakeLit();\n' + THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalDirectLightIrradiance( directionalLight, geometry, directLight );', 'getDirectionalDirectLightIrradiance( directionalLight, geometry, directLight );\n\t\tdirectLight.color *= tkLit.x;'))
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n\treflectedLight.indirectDiffuse *= tkLit.y;\n\treflectedLight.indirectSpecular *= tkLit.y;');
    if (grime) shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform sampler2D tkGrime;\nuniform float tkGrimeK;\nvoid main() {').replace('#include <alphatest_fragment>', TOKYO_GRIME_GLSL('plain') + '#include <alphatest_fragment>');
    if (fade) shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', TOKYO_FADE_GLSL + '#include <alphatest_fragment>');   // 色あせ（マップの小物だけ）
  };
  const key = name + ':' + (prev ? String(prev) : '');
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
  return true;
}
function patchTokyoBakeIn(root) { root.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material || [])) patchTokyoBake(m); }); }
// 機体・敵など動く物: 建物の日かげに入ったら暗くなるように、ときどき見回って材質に同じ計算を足す（13-combat-update.js → updateAreaProps から毎刻み）
function updateTokyoBakeUnits() {
  if (!tokyoBake.tex || tokyoBake.tick++ % 20) return;
  for (const c of scene.children) if (c !== arenaGroup) patchTokyoBakeIn(c);
}
// 日かげの濃さ 0〜1（テストと確認用。材質の計算と同じ式で、いちばん近い 1 点だけを見る）
function tokyoBakedShadowAt(x, y, z) {
  if (!tokyoBake.D) return 0;
  const { size: S, lx, lz, bias, soft } = TOKYO_BAKE, n = tokyoBake.n, i = Math.floor((x - lx * y + S / 2) * n / S), j = Math.floor((z - lz * y + S / 2) * n / S);
  if (i < 0 || j < 0 || i >= n || j >= n) return 0;
  const high = THREE.MathUtils.clamp((tokyoBake.D[j * n + i] - y - bias) / soft, 0, 1), t = THREE.MathUtils.smoothstep(y, 0.35, 1.2);
  return tokyoBake.A[j * n + i] * (1 - t) + high * t;
}

// ---------------------------------------------------------------- 毎フレームの影の範囲
// 建物の影は焼き込みなので、東京では毎フレームの影（機体・車・街灯・並木）を機体のまわり 50m に絞る（2026-12-24 ユーザー承認）。
// 同じ大きさの影の絵を狭い範囲に使うので、機体の影がくっきりする。ほかのエリアは 01-scene-setup.js の 95m のまま。
const REALTIME_SHADOW_RANGE_DEFAULT = 95, REALTIME_SHADOW_RANGE_TOKYO = 50;
function setRealtimeShadowRange(r) {
  const c = dirLight.shadow.camera;
  if (c.right === r) return;
  c.left = -r; c.right = r; c.top = r; c.bottom = -r;
  c.updateProjectionMatrix();
}

// 隅の暗がりの濃さ 0〜1（地面の高さ。テストと確認用）
function tokyoBakedAoAt(x, z) {
  if (!tokyoBake.ao) return 0;
  const S = TOKYO_BAKE.size, n = tokyoBake.n, i = Math.floor((x + S / 2) * n / S), j = Math.floor((z + S / 2) * n / S);
  return i < 0 || j < 0 || i >= n || j >= n ? 0 : tokyoBake.ao[j * n + i];
}
// 壁の隅の暗がり: 建物に囲まれた所の壁の下のほうを、頂点の色で暗くする（ステージを作るときに 1 回。地面・屋根・並べて描く小物は除く）
function applyTokyoWallShade(root) {
  const S = TOKYO_BAKE.size, n = tokyoBake.n, W = tokyoBake.wide, v = new THREE.Vector3(), nm = new THREE.Vector3(), m3 = new THREE.Matrix3();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || !o.visible || !isTokyoLitMaterial(o.material) || !o.material.vertexColors || !o.geometry.attributes.color) return;
    const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, C = o.geometry.attributes.color;
    o.updateMatrixWorld(); m3.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < P.count; i++) {
      nm.fromBufferAttribute(N, i).applyMatrix3(m3).normalize();
      if (Math.abs(nm.y) > 0.5) continue;
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
      const a = Math.floor((v.x + nm.x * 1.5 + S / 2) * n / S), b = Math.floor((v.z + nm.z * 1.5 + S / 2) * n / S);
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const f = 1 - TOKYO_BAKE.wallAo * Math.min(1, W[b * n + a] * 1.25) * Math.exp(-Math.max(0, v.y) / 5);
      C.setXYZ(i, C.getX(i) * f, C.getY(i) * f, C.getZ(i) * f);
    }
    C.needsUpdate = true;
  });
}
