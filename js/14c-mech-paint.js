// ============================================================================
// 14c-mech-paint.js
// 機体カラーのデータ（塗り分ける場所・組み合わせの見本・色と文字列の変換・保存）
//  - 塗る場所は6つ（MECH_PAINT_PARTS）。1つの配色は、その順に並べた6色（0xRRGGBB）の配列。標準の配色は null で表す
//  - 文字列 `c1.` ＋ 6桁×6 の形で、この端末に保存し、対人VS の相手に送る。**並び順は保存と通信に使うので、足すときは末尾に足し、c2 にする**
//  - 夜の市街地で見えなくなる真っ黒は使えない（MECH_PAINT_MIN まで明るくする）。相手から届いた色にも同じ決まりを当てる
//  - 機体への反映は js/game/05k-mech-paint.js、塗る画面は js/game/16l-paint-editor.js
// 主な定義: MECH_PAINT_PARTS, MECH_PAINT_PRESETS, mechPaint, decodeMechPaint, encodeMechPaint, saveMechPaint
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は index.html の <script>）。
// ============================================================================
'use strict';

const MECH_PAINT_KEY = 'bm.mechColor.v1';
const MECH_PAINT_PARTS = ['main', 'sub', 'frame', 'accent', 'weapon', 'glow'];   // 主装甲・副装甲・骨格・差し色・武器・カメラの光
const MECH_PAINT_MIN = 0x26;        // いちばん明るい成分の下限
const MECH_PAINT_GLOW_MIN = 0xb0;   // カメラの光は、光って見える明るさを保つ
// 組み合わせの見本。先頭が標準（文言は paint.p_<キー>）
const MECH_PAINT_PRESETS = [
  { key: 'std',    c: [0x8b9196, 0x676d73, 0x3a3f44, 0xa4a9ad, 0x9c8a6c, bmHex('red-500')] },
  { key: 'olive',  c: [0x66734f, 0x46513b, 0x2f342b, 0xb3261e, 0x7d7458, 0xffb020] },
  { key: 'rosso',  c: [0xb3201a, 0x7a1a18, 0x33343a, 0xd8d4c8, 0x4a4d54, 0xffe066] },
  { key: 'sand',   c: [0xb79a6b, 0x8a7350, 0x453d33, 0xd9662b, 0x5d5a50, 0x4fd6ff] },
  { key: 'snow',   c: [0xe3e7ea, 0xa9b4be, 0x4b545e, 0x2f6fd0, 0x7b858f, 0x3aa7ff] },
  { key: 'navy',   c: [0x2f4a78, 0x24365a, 0x2b2f3a, 0xe0b040, 0x6a7487, 0x66e0ff] },
  { key: 'black',  c: [0x3a3d44, 0x2c2e34, 0x26272b, 0xc9302c, 0x4a4c52, 0xff3030] },
  { key: 'violet', c: [0x5e4a86, 0x40335e, 0x2d2a38, 0x7fd44a, 0x565064, 0x9dff5a] }
];
const MECH_PAINT_DEFAULT = MECH_PAINT_PRESETS[0].c;   // 新フレームの標準
function setMechPaintStandard(c) { MECH_PAINT_PRESETS[0].c = c; }   // 標準の色は機体ごとに違う（05e の FRAME_BODIES の paint）

// 暗すぎる色を、色合いを保ったまま下限まで明るくする
function clampMechPaintColor(hex, i) {
  const min = MECH_PAINT_PARTS[i] === 'glow' ? MECH_PAINT_GLOW_MIN : MECH_PAINT_MIN;
  const c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255], top = Math.max(...c);
  if (top >= min) return hex & 0xffffff;
  if (top === 0) return min * 0x010101;
  const [r, g, b] = c.map((v) => Math.min(255, Math.round(v * min / top)));
  return (r << 16) | (g << 8) | b;
}
function isDefaultMechPaint(p) { return !p || p.every((v, i) => v === MECH_PAINT_PRESETS[0].c[i]); }
function encodeMechPaint(p) { return isDefaultMechPaint(p) ? '' : 'c1.' + p.map((v) => (v & 0xffffff).toString(16).padStart(6, '0')).join(''); }
// 読めない文字列・標準の配色は null
function decodeMechPaint(code) {
  if (typeof code !== 'string' || !/^c1\.[0-9a-f]{36}$/.test(code)) return null;
  const p = MECH_PAINT_PARTS.map((_, i) => clampMechPaintColor(parseInt(code.substr(3 + i * 6, 6), 16), i));
  return isDefaultMechPaint(p) ? null : p;
}

// 自機のいまの配色（塗る画面を開いているあいだは、試している色）
const mechPaint = { current: null };
try { mechPaint.current = decodeMechPaint(localStorage.getItem(MECH_PAINT_KEY)); } catch (_) {}
function saveMechPaint(p) {
  mechPaint.current = isDefaultMechPaint(p) ? null : p.slice();
  try { localStorage.setItem(MECH_PAINT_KEY, encodeMechPaint(p)); return true; } catch (_) { return false; }
}

// 色の変換（塗る画面のスライダー用）。h 0〜360、s・v 0〜100
function hexToHsv(hex) {
  const r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255, v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = d === 0 ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: v === 0 ? 0 : d / v * 100, v: v * 100 };
}
function hsvToHex({ h, s, v }) {
  const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * (v / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)))); };
  return (f(5) << 16) | (f(3) << 8) | f(1);
}
