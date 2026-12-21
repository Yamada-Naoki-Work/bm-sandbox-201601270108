// ============================================================================
// 17-version-check.js
// 起動時に公開版の最新バージョン（version.json、build.py が書き出す）を調べ、表示中の版と違えば最新版を読み直す
//  - ブラウザやホーム画面アプリが古い index.html を覚えていても、最新版で始められるようにする
//  - 読み直しは、URL に ?r=<最新バージョン> を付けて開き直す（キャッシュされた古いページを避けるため）。読み込み後に URL から外す
//  - 同じ版へは1回しか読み直さない（キャッシュがまだ古いままのときに読み直しを繰り返さないため）
//  - ホーム画面アプリは閉じずに戻ってくることが多いので、メインメニューを表示中に画面へ戻ってきたときも調べる（プレイ中は調べない）
//  - 単一HTML版（file:// で開く）や、version.json が取れないときは何もしない
// 主な定義: checkLatestVersion
// ============================================================================
'use strict';

const VERSION_CHECK_RELOADED_KEY = 'bm.versionReloadedTo';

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

async function checkLatestVersion() {
  if (!/^https?:$/.test(window.location.protocol)) return;
  const running = getRunningVersion();
  if (!running) return;
  let latest = '';
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const j = await res.json();
    latest = String(j && j.version || '').trim();
  } catch (_) { return; }
  if (!latest || latest === running) return;
  let already = '';
  try { already = sessionStorage.getItem(VERSION_CHECK_RELOADED_KEY) || ''; } catch (_) {}
  if (already === latest) return;   // この版へは読み直し済み（まだ古いページが返ってくる）
  try { sessionStorage.setItem(VERSION_CHECK_RELOADED_KEY, latest); } catch (_) {}
  const u = new URL(window.location.href);
  u.searchParams.set('r', latest);
  window.location.replace(u.toString());
}

checkLatestVersion();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const menu = document.getElementById('mainMenuOverlay');
  if (menu && !menu.classList.contains('hidden')) checkLatestVersion();
});
