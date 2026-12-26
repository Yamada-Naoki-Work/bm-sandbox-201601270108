// ============================================================================
// 05-palette.js
// JS 側の色パレット（three.js の色・Canvas 2D・インラインスタイルで共通に使う）
// 主な定義: BM_PALETTE, bmLookup, bmHex, bmCssCache, bmCss, bmRgba
// ※ 色名は css/style.css のパレット（--c-*）と同じ命名です（Tailwind CSS のパレット名に一致する色はその名前、独自色は役割名）。
//    CSS と JS の両方にある名前は、必ず同じ値にします。build.py が食い違いを検出してビルドを止めます。
// ※ 色を変えたいときは、この表を書き換えます。同じ名前が css/style.css にもあれば、そちらも同じ値にします。
// ※ 役割が不明な1回限りの色（市街地の地面の濃淡など）は、各ファイルにそのまま直接書いています。
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は index.html の <script>）。
// ============================================================================
'use strict';

const BM_PALETTE = {
  // 基本
  'white': 0xffffff,
  'black': 0x000000,
  // 起動画面（js/22-intro.js）
  'logo-orange': 0xbe7014,   // タイトルロゴの帯（リプレイの切り替わり）
  'intro-black': 0x050505,   // 起動時の注意・タイトル画面の背景
  // slate
  'slate-100': 0xf1f5f9,
  'slate-200': 0xe2e8f0,
  'slate-300': 0xcbd5e1,
  'slate-400': 0x94a3b8,
  'slate-500': 0x64748b,
  'slate-700': 0x334155,
  'slate-800': 0x1e293b,
  'slate-900': 0x0f172a,
  'slate-950': 0x020617,
  // stone
  'stone-800': 0x292524,
  // red
  'red-200': 0xfecaca,
  'red-300': 0xfca5a5,
  'red-400': 0xf87171,
  'red-500': 0xef4444,
  'red-600': 0xdc2626,
  'red-700': 0xb91c1c,
  'red-800': 0x991b1b,
  'red-900': 0x7f1d1d,
  'red-950': 0x450a0a,
  // orange
  'orange-50': 0xfff7ed,
  'orange-100': 0xffedd5,
  'orange-300': 0xfdba74,
  'orange-400': 0xfb923c,
  'orange-500': 0xf97316,
  'orange-700': 0xc2410c,
  'orange-800': 0x9a3412,
  'orange-900': 0x7c2d12,
  'orange-950': 0x431407,
  // amber
  'amber-100': 0xfef3c7,
  'amber-400': 0xfbbf24,
  'amber-500': 0xf59e0b,
  'amber-700': 0xb45309,
  // yellow
  'yellow-200': 0xfef08a,
  'yellow-300': 0xfde047,
  // green
  'green-500': 0x22c55e,
  // emerald
  'emerald-400': 0x34d399,
  // teal（青緑）
  'teal-400': 0x2dd4bf,
  // sky
  'sky-200': 0xbae6fd,
  'sky-300': 0x7dd3fc,
  'sky-400': 0x38bdf8,
  // blue
  'blue-400': 0x60a5fa,
  'blue-700': 0x1d4ed8,
  // violet（コミュニティマップの「腐れ縁」）
  'violet-400': 0xa78bfa,
  // pink
  'pink-400': 0xf472b6,
  // rose
  'rose-400': 0xfb7185,
  'rose-500': 0xf43f5e,
  // 独自色（役割名。CSS の style.css と同じ名前・同じ値）
  'alert-red': 0xff2a2a,
  'panel-bg-deep': 0x060a12,
  'panel-bg': 0x0a101d
};

function bmLookup(name) {
  const v = BM_PALETTE[name];
  if (v === undefined) throw new Error('未定義の色名: ' + name);
  return v;
}

// three.js 用: 0xRRGGBB の数値
function bmHex(name) {
  return bmLookup(name);
}

// CSS / Canvas 用: '#rrggbb'
const bmCssCache = Object.create(null);
function bmCss(name) {
  let c = bmCssCache[name];
  if (c === undefined) {
    c = '#' + bmLookup(name).toString(16).padStart(6, '0');
    bmCssCache[name] = c;
  }
  return c;
}

// CSS / Canvas 用: 'rgba(r, g, b, a)'
function bmRgba(name, alpha) {
  const v = bmLookup(name);
  return 'rgba(' + ((v >> 16) & 255) + ', ' + ((v >> 8) & 255) + ', ' + (v & 255) + ', ' + alpha + ')';
}
