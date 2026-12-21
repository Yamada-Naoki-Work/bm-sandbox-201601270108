// ============================================================================
// 16-home-install.js
// メインメニューの「ホーム画面に追加」ボタン
//  - Android の Chrome など: ブラウザのインストール確認（beforeinstallprompt）を出す
//  - iPhone / iPad の Safari: 仕組み上ボタンから追加できないので、共有ボタンからの手順を案内する
//  - それ以外・確認が出せないとき: ブラウザのメニューからの手順を案内する
//  - アプリ内ブラウザ（LINE・X・Instagram・Gmail など）はホーム画面に追加できないので、Safari / Chrome で開き直す方法を案内する
//    （LINE は外部ブラウザで開くボタン、それ以外は URL のコピー）
//  - ホーム画面から起動しているとき（standalone / fullscreen）はボタンを出さない。アプリ内ブラウザは同じ判定に引っかかることがあるので除く
// manifest.webmanifest と icons/ を使う（単一HTML版ではファイルが無いので、案内だけになる）
// 主な定義: openHomeInstallGuide
// ============================================================================
'use strict';

// iPhone / iPad のホーム画面から全画面で起動したとき: 上端のぼかしに掛からないよう上部の UI を下げる（css の --ui-top-extra）
if (window.navigator.standalone === true) document.documentElement.classList.add('ios-fullscreen');
// iPhone の全画面起動では、ページの高さ（100% や 100vh・innerHeight）がステータスバーの分だけ短く報告され、
// 画面下部にゲーム画面の無い帯ができる。画面そのものの高さ（screen。向きで縦横を入れ替える）を --ios-app-h に入れて、ゲーム画面の高さに使う
function updateIosAppHeight() {
  if (!document.documentElement.classList.contains('ios-fullscreen')) return;
  const portrait = window.matchMedia ? window.matchMedia('(orientation: portrait)').matches : window.innerHeight >= window.innerWidth;
  const a = window.screen.width, b = window.screen.height;
  const h = Math.max(portrait ? Math.max(a, b) : Math.min(a, b), window.innerHeight);
  document.documentElement.style.setProperty('--ios-app-h', `${h}px`);
}
updateIosAppHeight();
window.addEventListener('resize', updateIosAppHeight);
window.addEventListener('orientationchange', () => { [0, 80, 300, 700].forEach((ms) => setTimeout(updateIosAppHeight, ms)); });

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

// アプリ内ブラウザ（アプリの中で開いたページ）か。'line' / 'other' / ''
function detectInAppBrowser() {
  const ua = navigator.userAgent || '';
  if (/\bLine\//i.test(ua)) return 'line';
  if (/FBAN|FBAV|FB_IAB|Instagram|Twitter|MicroMessenger|KAKAOTALK|GSA\/|; wv\)/i.test(ua)) return 'other';
  // iPhone / iPad で "Safari/" を名乗らないのはアプリ内の WebView（Chrome・Firefox・Edge の iOS 版は除く）
  if (/iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua)) return 'other';
  return '';
}
function isRunningFromHomeScreen() {
  try {
    if (window.navigator.standalone === true) return true;   // iOS のホーム画面から起動
    if (detectInAppBrowser()) return false;
    return ['standalone', 'fullscreen'].some((m) => window.matchMedia && window.matchMedia(`(display-mode: ${m})`).matches);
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
  const body = kind === 'ios' ? tx('home.guide_ios')
    : kind === 'inapp' ? (isIOSDevice() ? tx('home.guide_inapp_ios') : tx('home.guide_inapp_android'))
    : tx('home.guide_other');
  document.getElementById('homeInstallBody').innerHTML = body;
  const inApp = detectInAppBrowser();
  const extBtn = document.getElementById('homeInstallExternalBtn');
  const copyBtn = document.getElementById('homeInstallCopyBtn');
  if (extBtn) extBtn.classList.toggle('hidden', !(kind === 'inapp' && inApp === 'line'));
  if (copyBtn) { copyBtn.classList.toggle('hidden', kind !== 'inapp'); copyBtn.textContent = tx('home.copy_url'); }
  ov.classList.add('open');
}
// LINE は URL に openExternalBrowser=1 を付けると外部ブラウザで開く
function openInExternalBrowser() {
  const u = new URL(window.location.href);
  u.searchParams.set('openExternalBrowser', '1');
  window.location.href = u.toString();
}
async function copyPageUrl() {
  const btn = document.getElementById('homeInstallCopyBtn');
  const url = window.location.href.split('#')[0];
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch (_) {
    try {   // 古い WebView 向け
      const ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
    } catch (_) {}
  }
  if (btn) btn.textContent = ok ? tx('home.copied') : url;
}

async function onHomeInstallClick() {
  if (detectInAppBrowser()) { openHomeInstallGuide('inapp'); return; }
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
  const ext = document.getElementById('homeInstallExternalBtn');
  if (ext) ext.addEventListener('click', openInExternalBrowser);
  const copy = document.getElementById('homeInstallCopyBtn');
  if (copy) copy.addEventListener('click', copyPageUrl);
  const close = document.getElementById('homeInstallCloseBtn');
  if (close) close.addEventListener('click', () => document.getElementById('homeInstallOverlay').classList.remove('open'));
});
