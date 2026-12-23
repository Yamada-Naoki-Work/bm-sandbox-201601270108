// ============================================================================
// 07-hud-alpha.js
// HUDの透明度ルール：すべてのHUDの透明度は 最小20% ～ 最大80%（完全不透明なHUDは存在しない）
// HUDの光彩（グロー）ルール：全HUD共通のぼかし幅と透明度（ロックオン中の照準リングの光彩が基準）。色だけ各HUDで変える
// 主な定義: HUD_ALPHA_MIN, HUD_ALPHA_MAX, hudAlpha, HUD_GLOW_BLUR_PX, HUD_GLOW_ALPHA, hudGlowRgba, hudGlowFilter, applyHudGlow
//   ・計算で求める値は hudAlpha(v) を通す（0 は「非表示」として許可）
//   ・固定値は 0.2〜0.8 の範囲で直接書く（build.py が範囲外を検出して止まる）
//   ・CSS 側の同じ値は :root の --hud-alpha-min / --hud-alpha-max
//   ・光彩は CSS では --hud-glow-blur / --hud-glow-alpha、JS では下の hudGlowFilter / applyHudGlow を使う（build.py が直書きを検出して止まる）
// ============================================================================
'use strict';

const HUD_ALPHA_MIN = 0.2;
const HUD_ALPHA_MAX = 0.8;
const HUD_ALPHA_IDLE = 0.2;   // 値を表す HUD の、値が変わっていないときの不透明度（変わっているあいだは HUD_ALPHA_MAX。css の値もそろえる）

function hudAlpha(value) {
  if (!(value > 0)) return 0;
  return Math.min(HUD_ALPHA_MAX, Math.max(HUD_ALPHA_MIN, value));
}

// ---- 光彩（グロー）----------------------------------------------------------
// CSS の box-shadow / drop-shadow のぼかし幅と Canvas の shadowBlur は、どちらも ぼかし幅 = 2σ のガウス分布なので同じ値で揃う
const HUD_GLOW_BLUR_PX = 16;
const HUD_GLOW_ALPHA = 0.8;

// 色（パレットの色名 または '#rrggbb'）を光彩用の rgba にする
function hudGlowRgba(color) {
  if (typeof color === 'string' && color[0] === '#') {
    const v = parseInt(color.slice(1, 7), 16);
    return 'rgba(' + ((v >> 16) & 255) + ', ' + ((v >> 8) & 255) + ', ' + (v & 255) + ', ' + HUD_GLOW_ALPHA + ')';
  }
  return bmRgba(color, HUD_GLOW_ALPHA);
}

// SVG・HTML 要素の style.filter 用
function hudGlowFilter(color) {
  return 'drop-shadow(0 0 ' + HUD_GLOW_BLUR_PX + 'px ' + hudGlowRgba(color) + ')';
}

// Canvas 用。scale でぼかし幅だけを弱められる（速度に応じて出す演出など）。使い終わったら ctx.shadowBlur = 0
function applyHudGlow(ctx, color, scale = 1) {
  ctx.shadowColor = hudGlowRgba(color);
  ctx.shadowBlur = HUD_GLOW_BLUR_PX * scale;
}

// ---- 値が変わっているHUDは不透明度を上限（0.8）にする -------------------------------------------------------------
// ふだんは控えめな濃さの HUD も、表している値が変わっているあいだ（変化が止まってから HUD_CHANGE_HOLD 秒まで）は HUD_ALPHA_MAX で描く。
// v: 状態 { prev, hold, k }、value: 今の値、minRate: これより速い変化だけを「変わった」とみなす（1秒あたり）、dt: 秒、wrap: 角度など一周する値の周期
// 戻り値 k: 1 = 変わっている、0 = 落ち着いている（あいだは HUD_CHANGE_FADE 秒で薄くなる）
const HUD_CHANGE_HOLD = 0.28;
const HUD_CHANGE_FADE = 0.2;
function updateHudChange(v, value, minRate, dt, wrap = 0) {
  if (!(dt > 0)) return v.k;
  let d = Number.isFinite(v.prev) ? Math.abs(value - v.prev) : 0;
  if (wrap > 0) d = Math.min(d % wrap, wrap - (d % wrap));
  v.prev = value;
  if (d / dt > minRate) { v.hold = HUD_CHANGE_HOLD; v.k = 1; }
  else if (v.hold > 0) v.hold = Math.max(0, v.hold - dt);
  else v.k = Math.max(0, v.k - dt / HUD_CHANGE_FADE);
  return v.k;
}
// 値が変わっていないときの濃さと上限のあいだを k で混ぜる
function hudChangeAlpha(k, idle = HUD_ALPHA_IDLE) {
  return idle + (HUD_ALPHA_MAX - idle) * k;
}
