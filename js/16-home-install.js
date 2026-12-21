// ============================================================================
// 16-home-install.js
// メインメニューの「ホーム画面に追加」ボタン
//  - Android の Chrome など: ブラウザのインストール確認（beforeinstallprompt）を出す
//  - iPhone / iPad の Safari: 仕組み上ボタンから追加できないので、共有ボタンからの手順を案内する
//  - それ以外・確認が出せないとき: ブラウザのメニューからの手順を案内する
//  - ホーム画面から起動しているとき（standalone / fullscreen）はボタンを出さない
// manifest.webmanifest と icons/ を使う（単一HTML版ではファイルが無いので、案内だけになる）
// 主な定義: openHomeInstallGuide
// ============================================================================
'use strict';

let homeInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();          // ブラウザが勝手に出すバナーは止め、ボタンから出す
  homeInstallPrompt = e;
});
window.addEventListener('appinstalled', () => {
  homeInstallPrompt = null;
  const btn = document.getElementById('menuHomeInstallBtn');
  if (btn) btn.classList.add('hidden');
});

function isRunningFromHomeScreen() {
  try {
    if (window.navigator.standalone === true) return true;   // iOS
    return ['standalone', 'fullscreen', 'minimal-ui'].some((m) => window.matchMedia && window.matchMedia(`(display-mode: ${m})`).matches);
  } catch (_) { return false; }
}
function isIOSDevice() {
  const ua = navigator.userAgent || '';
  // iPadOS は Mac と名乗るので、タッチ対応で見分ける
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function openHomeInstallGuide(kind) {
  const ov = document.getElementById('homeInstallOverlay');
  if (!ov) return;
  document.getElementById('homeInstallBody').innerHTML = kind === 'ios' ? tx('home.guide_ios') : tx('home.guide_other');
  ov.classList.add('open');
}

async function onHomeInstallClick() {
  if (homeInstallPrompt) {
    const p = homeInstallPrompt;
    homeInstallPrompt = null;   // 確認は1回しか出せない
    try {
      p.prompt();
      await p.userChoice;
    } catch (_) { openHomeInstallGuide('other'); }
    return;
  }
  openHomeInstallGuide(isIOSDevice() ? 'ios' : 'other');
}

document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('menuHomeInstallBtn');
  if (!btn) return;
  if (isRunningFromHomeScreen()) { btn.classList.add('hidden'); return; }
  btn.addEventListener('click', onHomeInstallClick);
  const close = document.getElementById('homeInstallCloseBtn');
  if (close) close.addEventListener('click', () => document.getElementById('homeInstallOverlay').classList.remove('open'));
});
