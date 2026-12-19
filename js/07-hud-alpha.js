// ============================================================================
// 07-hud-alpha.js
// HUDの透明度ルール：すべてのHUDの透明度は 最小20% ～ 最大80%（完全不透明なHUDは存在しない）
// 主な定義: HUD_ALPHA_MIN, HUD_ALPHA_MAX, hudAlpha
//   ・計算で求める値は hudAlpha(v) を通す（0 は「非表示」として許可）
//   ・固定値は 0.2〜0.8 の範囲で直接書く（build.py が範囲外を検出して止まる）
//   ・CSS 側の同じ値は :root の --hud-alpha-min / --hud-alpha-max
// ============================================================================
'use strict';

const HUD_ALPHA_MIN = 0.2;
const HUD_ALPHA_MAX = 0.8;

function hudAlpha(value) {
  if (!(value > 0)) return 0;
  return Math.min(HUD_ALPHA_MAX, Math.max(HUD_ALPHA_MIN, value));
}
