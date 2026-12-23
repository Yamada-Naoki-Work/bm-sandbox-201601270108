// ============================================================================
// 19-controls-settings.js
// 操作設定（メインメニューの「操作設定」と、インゲームの ⚙ 設定 →「操作設定」から開くウィンドウ）
//  - 「指の癖に合わせる」（試作）: 調整を始める・標準に戻す（値は 19b-finger-profile.js、調整の画面は game/16e-finger-tune.js）
//  - 「上下入力の反転」: ON にすると、スワイプの上下で視点・照準が逆向きに動く
//    （反転するのはスワイプ → AIM コマンドの変換だけ。指の操作を見せる演出（入力表示）は、指の実際の動きのまま）
//  - この端末の好みなので localStorage に保存する（AIM コマンドには反転後の値が載るので、対人VS でもずれない）
// 主な定義: controlSettings / openControlSettings / getAimPitchSign
// ============================================================================
'use strict';

const CONTROL_SETTINGS_KEY = 'bm.controls.v1';
const controlSettings = { invertY: false };
try {
  const saved = JSON.parse(localStorage.getItem(CONTROL_SETTINGS_KEY) || 'null');
  if (saved && typeof saved === 'object') controlSettings.invertY = saved.invertY === true;
} catch (_) {}

function saveControlSettings() {
  try { localStorage.setItem(CONTROL_SETTINGS_KEY, JSON.stringify(controlSettings)); } catch (_) {}
}

// スワイプの上下を照準の上下に変換するときの向き（反転 ON なら -1）
function getAimPitchSign() {
  return controlSettings.invertY ? -1 : 1;
}

function renderControlSettings() {
  const btn = document.getElementById('controlsInvertYBtn');
  if (!btn) return;
  btn.textContent = controlSettings.invertY ? tx('controls.on') : tx('controls.off');
  btn.classList.toggle('on', controlSettings.invertY);
  btn.setAttribute('aria-pressed', controlSettings.invertY ? 'true' : 'false');
  // 指の癖に合わせる: 縦画面・横画面それぞれの状態
  const st = (o) => tx(fingerProfile[o] ? 'finger.tuned' : 'finger.standard');
  const text = document.getElementById('fingerStateText');
  if (text) text.textContent = tx('finger.state', { p: st('portrait'), l: st('landscape') });
  const reset = document.getElementById('fingerResetBtn');
  if (reset) reset.classList.toggle('hidden', !fingerProfile.portrait && !fingerProfile.landscape);
}

function openControlSettings() {
  const ov = document.getElementById('controlsOverlay');
  if (!ov) return;
  renderControlSettings();
  ov.classList.add('open');
}

document.addEventListener('DOMContentLoaded', () => {
  const menuBtn = document.getElementById('menuControlsBtn');
  if (menuBtn) menuBtn.addEventListener('click', openControlSettings);
  const drawerBtn = document.getElementById('drawerControlsBtn');
  if (drawerBtn) drawerBtn.addEventListener('click', openControlSettings);
  const inv = document.getElementById('controlsInvertYBtn');
  if (inv) inv.addEventListener('click', () => {
    controlSettings.invertY = !controlSettings.invertY;
    saveControlSettings();
    renderControlSettings();
  });
  const tune = document.getElementById('fingerTuneBtn');
  if (tune) tune.addEventListener('click', () => {
    if (startFingerTune()) document.getElementById('controlsOverlay').classList.remove('open');
  });
  const lesson = document.getElementById('fireLessonBtn');   // 射撃の練習（game/16f-fire-lesson.js）
  if (lesson) lesson.addEventListener('click', () => {
    if (startFireLesson()) document.getElementById('controlsOverlay').classList.remove('open');
  });
  const reset = document.getElementById('fingerResetBtn');
  if (reset) reset.addEventListener('click', () => { resetFingerParams(); renderControlSettings(); });
  const close = document.getElementById('controlsCloseBtn');
  if (close) close.addEventListener('click', () => document.getElementById('controlsOverlay').classList.remove('open'));
  renderControlSettings();
});
