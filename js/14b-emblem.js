// ============================================================================
// 14b-emblem.js
// エンブレムのデータと描画。エンブレムは次のどちらかで表す
//  - 整数 0〜7: 最初からある8種（15-pilot-profile.js の PILOT_EMBLEMS）
//  - 文字列 'e1.…': パーツを重ねて作ったもの。1枚 8 バイト（パーツ・横・縦・横幅・高さ・回転・色・反転）を最大 16 枚
//    数値だけなので画像は入らない（画像の読み込みは、著作権とストア審査の都合で作らない）。UE5 でも同じ数値から描ける
//  - 'hidden': 隠した相手の代わりに出す絵（この端末での表示専用。保存も通信もしない）
//  パーツと色の並び順は通信と保存に使うので、足すときは必ず末尾に足す（途中に入れたり並べ替えたりしない）
// 主な定義: EMBLEM_PARTS, EMBLEM_COLORS, encodeEmblem, decodeEmblem, isValidEmblem, emblemMarkup, presetEmblemLayers, makeRandomEmblem
// ============================================================================
'use strict';

const EMBLEM_MAX_LAYERS = 16;
const EMBLEM_PREFIX = 'e1.';
const EMBLEM_COLORS = ['white', 'slate-300', 'slate-500', 'slate-800', 'black', 'red-500', 'red-800', 'orange-500', 'amber-400', 'yellow-200', 'green-500', 'teal-400', 'sky-400', 'blue-700', 'violet-400', 'pink-400'];

const EMBLEM_PARTS = (() => {
  const poly = (n, r, rot = -90, r2 = 0) => {
    const pts = [], m = r2 ? n * 2 : n;
    for (let i = 0; i < m; i++) { const a = (rot + i * 360 / m) * Math.PI / 180, q = r2 && i % 2 ? r2 : r; pts.push((Math.cos(a) * q).toFixed(1) + ' ' + (Math.sin(a) * q).toFixed(1)); }
    return 'M' + pts.join('L') + 'Z';
  };
  const fill = (d) => `<path d="${d}"/>`;
  const line = (d, w = 4, cap = 'butt') => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="${cap}"/>`;
  const hole = (d) => `<path fill-rule="evenodd" d="${d}"/>`;
  const gear = () => { let d = ''; for (let i = 0; i < 8; i++) { const a = i * 45, p = (r, o) => { const q = (a + o) * Math.PI / 180; return (Math.cos(q) * r).toFixed(1) + ' ' + (Math.sin(q) * r).toFixed(1); }; d += (i ? 'L' : 'M') + p(19, -14) + 'L' + p(26, -9) + 'L' + p(26, 9) + 'L' + p(19, 14); } return d + 'Z'; };
  const ring = (r) => `M${-r} 0A${r} ${r} 0 1 0 ${r} 0A${r} ${r} 0 1 0 ${-r} 0Z`;
  return [
    // 図形
    fill(ring(24)), line(ring(22), 5), line(ring(24), 1.8), fill('M-24 0A24 24 0 0 1 24 0Z'),
    fill('M-22-22H22V22H-22Z'), line('M-20-20H20V20H-20Z', 5), fill('M-26-3.5H26V3.5H-26Z'), fill(poly(3, 27)),
    line(poly(3, 24), 4.5), fill('M0-27L18 0 0 27-18 0Z'), fill(poly(6, 25)), line(poly(6, 23), 4.5),
    fill('M10-23A24 24 0 1 0 10 23A19 19 0 1 1 10-23Z'), fill(poly(5, 26, -90, 10.5)), fill(poly(4, 28, -90, 7)), fill(poly(8, 27, -90, 13)),
    fill('M-26 6L0-16 26 6V16L0-6-26 16Z'), fill('M0-27L20-3H8V26H-8V-3H-20Z'), fill('M8-29L-14 3H-1L-9 29 15-6H2Z'), fill('M0-28C8-14 18-4 18 9A18 18 0 0 1-18 9C-18-4-8-14 0-28Z'),
    fill('M-6-26H6V-6H26V6H6V26H-6V6H-26V-6H-6Z'), line(ring(17), 3) + line('M0-29V-9M0 9V29M-29 0H-9M9 0H29', 3), hole(gear() + ring(8)), line('M-23 10A25 25 0 0 1 23 10', 5, 'round'),
    line('M-27 0C-20-12-13-12-9 0S2 12 9 0 20-12 27 0', 5, 'round'),
    // 紋章
    fill('M-22-24H22V0C22 15 11 23 0 29-11 23-22 15-22 0Z'), line('M-20-22H20V0C20 13 10 21 0 26-10 21-20 13-20 0Z', 4), fill('M0-30L4-22V10H13V15H4V24L0 30-4 24V15H-13V10H-4V-22Z'),
    fill('M0-31L7-17 2.4-11V30H-2.4V-11L-7-17Z'), fill('M-24 13C-20-10-2-24 28-24 22-18 18-15 13-13 20-13 22-13 26-14 20-6 15-4 9-3 14-2 17-2 21-4 14 5 8 6 2 6 5 8 8 8 11 7 4 15-10 18-24 13Z'),
    hole('M22-28C2-22-12-6-14 12L-24 27-20 29-10 16C8 14 20-2 22-28ZM14-16L-8 12-10 11 12-18Z'), fill('M-26-16L-14-3 0-22 14-3 26-16 21 16H-21Z'),
    hole('M-29 0C-16-19 16-19 29 0 16 19-16 19-29 0ZM-9 0A9 9 0 1 0 9 0 9 9 0 1 0-9 0Z'), fill('M2-30C6-18 20-10 18 8 17 20 9 28 0 28-10 28-18 20-18 9-18 2-14-4-10-9-9-4-7-1-4 0-8-12-4-22 2-30Z'),
    fill('M-22-26C-12-14-10 6-20 27-14 10-17-10-22-26ZM-4-28C6-14 8 8-2 29 4 10 2-12-4-28ZM14-26C24-12 26 6 16 27 22 10 20-10 14-26Z'), fill('M-10-26H10C12-6 6 14 0 29-6 14-12-6-10-26Z'),
    hole('M-20-6C-20-34 20-34 20-6 20 2 17 7 12 10V22H5V16H2V22H-2V16H-5V22H-12V10C-17 7-20 2-20-6ZM-13-5A5.5 5.5 0 1 0-2-5 5.5 5.5 0 1 0-13-5ZM2-5A5.5 5.5 0 1 0 13-5 5.5 5.5 0 1 0 2-5ZM0 3L-3 9H3Z'),
    fill('M-7 14C-22 12-30-4-24-26-20-12-12-6-4-4V14ZM7 14C22 12 30-4 24-26 20-12 12-6 4-4V14Z')
  ];
})();
const EMBLEM_BASE_PARTS = EMBLEM_PARTS.length;   // この後ろに、最初からある8種を「本体」「差し色」に分けたパーツが続く（8種 × 2）
function emblemPartMarkup(p) {
  if (p < EMBLEM_BASE_PARTS) return EMBLEM_PARTS[p];
  const k = p - EMBLEM_BASE_PARTS, src = PILOT_EMBLEMS[k >> 1];
  if (!src) return '';
  const els = src.match(/<[^>]+\/>/g) || [], accent = (k & 1) === 1;
  return els.filter((e) => e.includes('class="em-a"') === accent).join('').replace(/class="em-a" ?/g, '');
}
function emblemPartCount() { return EMBLEM_BASE_PARTS + PILOT_EMBLEMS.length * 2; }

// ---------------------------------------------------------------- 数値 ⇔ 文字列
// 1枚: { p: パーツ, x, y: 位置 -40〜40, w, h: 倍率 0.05〜2.55, r: 回転 0〜255（1周 256）, c: 色, f: 左右反転 0/1 }
function encodeEmblem(layers) {
  let s = '';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
  for (const l of layers.slice(0, EMBLEM_MAX_LAYERS)) {
    s += String.fromCharCode(l.p, clamp((l.x + 40) * 2, 0, 160), clamp((l.y + 40) * 2, 0, 160), clamp(l.w * 100, 5, 255), clamp(l.h * 100, 5, 255), ((Math.round(l.r) % 256) + 256) % 256, l.c, l.f ? 1 : 0);
  }
  return EMBLEM_PREFIX + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// 形が合わなければ null。知らないパーツ・色の番号は通す（新しい版の相手のもの。描くときに飛ばす）
function decodeEmblem(code) {
  if (typeof code !== 'string' || !code.startsWith(EMBLEM_PREFIX) || code.length > 180 || !/^[A-Za-z0-9_-]+$/.test(code.slice(3))) return null;
  let s;
  try { s = atob(code.slice(3).replace(/-/g, '+').replace(/_/g, '/')); } catch (_) { return null; }
  if (!s.length || s.length % 8 || s.length / 8 > EMBLEM_MAX_LAYERS) return null;
  const out = [];
  for (let i = 0; i < s.length; i += 8) {
    const b = (k) => s.charCodeAt(i + k);
    if (b(1) > 160 || b(2) > 160 || b(3) < 5 || b(4) < 5 || b(7) > 1) return null;
    out.push({ p: b(0), x: b(1) / 2 - 40, y: b(2) / 2 - 40, w: b(3) / 100, h: b(4) / 100, r: b(5), c: b(6), f: b(7) });
  }
  return out;
}
function isCustomEmblem(e) { return typeof e === 'string' && e.startsWith(EMBLEM_PREFIX); }
function isValidEmblem(e) {
  return Number.isInteger(e) ? e >= 0 && e < PILOT_EMBLEMS.length : Boolean(decodeEmblem(e));
}

// ---------------------------------------------------------------- 描画（<svg viewBox="-32 -32 64 64"> の中身）
function emblemLayerMarkup(l, attrs = '') {
  const color = bmCss(EMBLEM_COLORS[l.c] || 'white');
  return `<g ${attrs} fill="${color}" color="${color}" transform="translate(${l.x} ${l.y}) rotate(${(l.r * 360 / 256).toFixed(1)}) scale(${l.f ? -l.w : l.w} ${l.h})">${emblemPartMarkup(l.p)}</g>`;
}
function emblemMarkup(e) {
  if (e === 'hidden') return '<path d="M-22 0A22 22 0 1 0 22 0A22 22 0 1 0-22 0Z" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="7 5"/><path d="M-10-1.5H10V1.5H-10Z"/>';
  const layers = isCustomEmblem(e) ? decodeEmblem(e) : null;
  if (layers) return layers.map((l) => emblemLayerMarkup(l)).join('');
  return PILOT_EMBLEMS[Math.max(0, Math.min(PILOT_EMBLEMS.length - 1, e | 0))];
}

// 最初からある8種を、編集できる2枚（本体と差し色）にする
function presetEmblemLayers(i) {
  const l = (k, c) => ({ p: EMBLEM_BASE_PARTS + i * 2 + k, x: 0, y: 0, w: 1, h: 1, r: 0, c, f: 0 });
  return [l(0, 0), l(1, 8)];
}

// おまかせ: 地の形 ＋ 左右対称の飾り ＋ 中央の紋（rnd は 0〜1 を返す関数）
function makeRandomEmblem(rnd) {
  const pick = (a) => a[Math.floor(rnd() * a.length)], out = [];
  const base = pick([0, 4, 10, 25, 9, 7]), dark = pick([3, 6, 13, 2]), light = pick([0, 8, 9, 12, 1]), accent = pick([5, 7, 8, 11, 12, 14, 15].filter((c) => c !== light));
  const add = (p, c, o = {}) => out.push(Object.assign({ p, x: 0, y: 0, w: 1, h: 1, r: 0, c, f: 0 }, o));
  add(base, dark, { w: 1.1, h: 1.1 });
  if (rnd() < 0.6) add(pick([1, 2, 5, 11, 26]), accent, { w: 1.05, h: 1.05 });
  if (rnd() < 0.7) {
    const side = pick([29, 29, 30, 18, 34, 12]), s = 0.45 + rnd() * 0.2, x = 13 + rnd() * 4, y = -4 + rnd() * 8;
    add(side, light, { x, y, w: s, h: s }); add(side, light, { x: -x, y, w: s, h: s, f: 1 });
  }
  const s = 0.5 + rnd() * 0.25;
  add(pick([13, 14, 15, 18, 27, 28, 31, 32, 33, 35, 36, 37]), accent, { w: s, h: s, y: rnd() * 4 - 2 });
  return out;
}
