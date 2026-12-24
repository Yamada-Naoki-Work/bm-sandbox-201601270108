// ============================================================================
// 17-version-check.js
// 起動時に公開版の最新バージョン（version.json、build.py が書き出す）を調べ、表示中の版と違えば最新版を読み直す
//  - ブラウザやホーム画面アプリが古い index.html を覚えていても、最新版で始められるようにする
//  - 読み直しは、URL に ?r=<最新バージョン> を付けて開き直す（キャッシュされた古いページを避けるため）。読み込み後に URL から外す
//  - 同じ版へは VERSION_RELOAD_MAX 回までしか読み直さない（キャッシュがまだ古いままのときに読み直しを繰り返さないため）
//  - ゲーム本体（js/90-boot.js）は、起動時のこの確認が済むまで読み込みを始めない（versionCheckReady）。
//    公開の直後に古い index.html で始めると、新旧のファイルが混ざって画面が真っ黒になる・読み込みの途中で読み直しが割り込む
//  - ホーム画面アプリは閉じずに戻ってくることが多いので、メインメニューを表示中に画面へ戻ってきたときも調べる（プレイ中は調べない）
//  - 単一HTML版（file:// で開く）や、version.json が取れないときは何もしない
// 主な定義: checkLatestVersion, versionCheckReady
// ============================================================================
'use strict';

const VERSION_CHECK_RELOADED_KEY = 'bm.versionReloadedTo';
const VERSION_RELOAD_MAX = 2;
const VERSION_CHECK_WAIT_MS = 4000;     // 返事がこれより遅ければ、待たずに今の版で始める

function getRunningVersion() {
  const el = document.getElementById('buildVersionFooter');
  return el ? el.textContent.trim() : '';
}

// URL から ?r= を外す（読み直しのあと、見た目の URL を元に戻す）
(function cleanReloadParam() {
  try {
    const u = new URL(window.location.href);
    if (u.searchParams.has('r')) {
      u.searchParams.delete('r');
      window.history.replaceState(null, '', u.pathname + (u.search ? u.search : '') + u.hash);
    }
  } catch (_) {}
})();

// 読み直しを始めたら true
async function checkLatestVersion() {
  if (!/^https?:$/.test(window.location.protocol)) return false;
  const running = getRunningVersion();
  if (!running) return false;
  let latest = '';
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const j = await res.json();
    latest = String(j && j.version || '').trim();
  } catch (_) { return false; }
  if (!latest || latest === running) return false;
  let n = 0;
  try {
    const [to, times] = (sessionStorage.getItem(VERSION_CHECK_RELOADED_KEY) || '').split('|');
    if (to === latest) n = Number(times) || 1;
    if (n >= VERSION_RELOAD_MAX) return false;   // この版へは読み直し済み（まだ古いページが返ってくる）
    sessionStorage.setItem(VERSION_CHECK_RELOADED_KEY, `${latest}|${n + 1}`);
  } catch (_) { return false; }                  // 回数を覚えられない環境では、繰り返さないよう読み直さない
  const u = new URL(window.location.href);
  u.searchParams.set('r', n ? `${latest}-${n + 1}` : latest);   // 2回目は別の URL にする（1回目の古い返事を使わない）
  window.location.replace(u.toString());
  return true;
}

// 起動時の確認。このまま始めてよくなったら済む（読み直すときは済まない）
const versionCheckReady = new Promise((go) => {
  let reloading = false;
  const timer = setTimeout(() => { if (!reloading) go(); }, VERSION_CHECK_WAIT_MS);
  checkLatestVersion().catch(() => false).then((r) => { reloading = r; clearTimeout(timer); if (!r) go(); });
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const menu = document.getElementById('mainMenuOverlay');
  if (menu && !menu.classList.contains('hidden')) checkLatestVersion();
});
