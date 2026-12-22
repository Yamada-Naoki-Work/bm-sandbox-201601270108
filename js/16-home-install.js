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

// 古い設定（ステータスバーの裏まで描く black-translucent）のまま追加されたアイコンかどうか。
// iOS はアイコンを追加した時点の設定を覚えていて、その場合は画面下部に何も描けない帯が残る（WebKit の不具合）。
// 縦画面でページの上端に安全領域（ステータスバーの高さ）があれば、その設定で動いている。見つけたら、表示を合わせて入れ直しを案内する
// 判定は起動時に縦画面で1回だけ（横画面で起動したら、最初に縦画面になったとき）。
// 回転の途中は向きの判定と安全領域の値が一時的に食い違い、正しい設定でも上端に余白があるように見えることがあるため、
// 回転のたびには調べない。さらに 0.5 秒あけて 2 回測り、両方ともステータスバーの高さ（20px 超）があるときだけ古い設定とみなす
let translucentChecked = false;
function readSafeTopProbe() {
  const portrait = window.matchMedia ? window.matchMedia('(orientation: portrait)').matches : window.innerHeight >= window.innerWidth;
  const probe = document.getElementById('safeTopProbe');
  if (!portrait || !probe || window.innerHeight < window.innerWidth) return null;
  return probe.getBoundingClientRect().top;
}
function detectTranslucentStatusBar() {
  if (translucentChecked || window.navigator.standalone !== true) return;
  const first = readSafeTopProbe();
  if (first === null) return;   // 横画面: 縦画面になってから調べる
  translucentChecked = true;
  if (first <= 20) return;
  setTimeout(() => {
    const second = readSafeTopProbe();
    if (second === null || second <= 20 || document.documentElement.classList.contains('ios-translucent')) return;
    document.documentElement.classList.add('ios-translucent');
    if (typeof compassTopOffset !== 'undefined') compassTopOffset = null;
    let shown = false;
    try { shown = sessionStorage.getItem('bm.reinstallNotice') === '1'; sessionStorage.setItem('bm.reinstallNotice', '1'); } catch (_) {}
    // 案内はメインメニューにいるときだけ（バトル中は出さない）
    const playing = typeof gameModeState !== 'undefined' && gameModeState.screen === 'PLAYING';
    if (!shown && !playing) openHomeInstallGuide('reinstall');
  }, 500);
}
// 横画面で起動したときだけ、最初に縦画面になったところで調べる（回転が落ち着いてから）
window.addEventListener('orientationchange', () => { if (!translucentChecked) setTimeout(detectTranslucentStatusBar, 800); });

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
  const body = kind === 'reinstall' ? tx('home.reinstall')
    : kind === 'ios' ? tx('home.guide_ios')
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

let homeInstallOverlayWired = false;
function wireHomeInstallOverlay() {
  if (homeInstallOverlayWired) return;
  homeInstallOverlayWired = true;
  const ext = document.getElementById('homeInstallExternalBtn');
  if (ext) ext.addEventListener('click', openInExternalBrowser);
  const copy = document.getElementById('homeInstallCopyBtn');
  if (copy) copy.addEventListener('click', copyPageUrl);
  const close = document.getElementById('homeInstallCloseBtn');
  if (close) close.addEventListener('click', () => document.getElementById('homeInstallOverlay').classList.remove('open'));
}

document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('menuHomeInstallBtn');
  if (!btn) return;
  if (isRunningFromHomeScreen()) { btn.classList.add('hidden'); wireHomeInstallOverlay(); detectTranslucentStatusBar(); return; }
  btn.addEventListener('click', onHomeInstallClick);
  detectTranslucentStatusBar();
  wireHomeInstallOverlay();
});
