// =====================================================================// 90-boot.js
// three.js の読込（CDN フォールバック）とゲーム本体パートの読込・起動
// ====================================================================='use strict';

// ---------------------------------------------------------------------------
// ゲーム本体（js/game/*.js）は three.js の読込完了後に、下記の順で1本ずつ読み込む。
// 各ファイルは1つのスクリプトスコープを共有する（const/let/function が互いに見える）。
// ※ 単一HTMLビルド（build.py）では、これらが <script id="bm-game-bundle"> に同梱される。
// ---------------------------------------------------------------------------
const GAME_PARTS = [
  'js/game/01-scene-setup.js',
  'js/game/01b-replay.js',
  'js/game/01c-replay-director.js',
  'js/game/01d-replay-info.js',
  'js/game/01e-replay-transition.js',
  'js/game/01f-title-replay.js',
  'js/game/01g-replay-library.js',
  'js/game/01h-replay-net.js',
  'js/game/02a-arena-state.js',
  'js/game/02b-arena-obstacles.js',
  'js/game/02c-arena-voxel-city.js',
  'js/game/02e-arena-tokyo.js',
  'js/game/02f-tokyo-look.js',
  'js/game/02g-arena-kawasaki.js',
  'js/game/02h-city-look.js',
  'js/game/02i-map-light.js',
  'js/game/02j-post-fx.js',
  'js/game/02d-arena-environment.js',
  'js/game/03-range-visuals.js',
  'js/game/04-weapon-radial.js',
  'js/game/05b-rig-batch.js',
  'js/game/05c-frame-data.js',
  'js/game/05c-hraesvelgr-data.js',
  'js/game/05d-frame-solver.js',
  'js/game/05h-weapon-ar.js',
  'js/game/05h-weapon-pb.js',
  'js/game/05h-weapon-sg.js',
  'js/game/05h-weapon-bl.js',
  'js/game/05h-weapon-atr.js',
  'js/game/05h-weapon-gr.js',
  'js/game/05d-shadow-proxy.js',
  'js/game/05i-weapon-models.js',
  'js/game/05j-blade-weapon.js',
  'js/game/05l-back-weapon.js',
  'js/game/05m-mortar.js',
  'js/game/05e-frame-body.js',
  'js/game/05f-frame-motion.js',
  'js/game/05g-frame-glow.js',
  'js/game/05k-mech-paint.js',
  'js/game/05-mech-rig.js',
  'js/game/06-world-effects.js',
  'js/game/07-ground-friction.js',
  'js/game/07b-area-explosion.js',
  'js/game/08-line-of-sight.js',
  'js/game/09-player-camera.js',
  'js/game/10-movement-routing.js',
  'js/game/11-combat.js',
  'js/game/11b-mech-commands.js',
  'js/game/11c-wreck-explosion.js',
  'js/game/11d-drone.js',
  'js/game/11e-rival.js',
  'js/game/11f-crash.js',
  'js/game/11g-shield.js',
  'js/game/11h-melee.js',
  'js/game/11i-shield-guard.js',
  'js/game/11j-knockdown.js',
  'js/game/11k-wreck-scatter.js',
  'js/game/11l-vault.js',
  'js/game/11m-corner-cover.js',
  'js/game/11n-rival-corner.js',
  'js/game/12-touch-input.js',
  'js/game/13-combat-update.js',
  'js/game/14-simulation.js',
  'js/game/14d-melee-fx.js',
  'js/game/14e-move-fx.js',
  'js/game/14f-boost-fx.js',
  'js/game/15-overlay2d.js',
  'js/game/15b-net-match.js',
  'js/game/15k-vs-match.js',
  'js/game/15m-net-party.js',
  'js/game/15n-vs-ffa.js',
  'js/game/15c-respawn-view.js',
  'js/game/15d-net-log.js',
  'js/game/15e-weapon-labels.js',
  'js/game/15f-melee-cue.js',
  'js/game/15g-swap-menu.js',
  'js/game/15h-hud-boot.js',
  'js/game/15i-vault-guide.js',
  'js/game/15j-foe-gauge.js',
  'js/game/15k-reticle.js',
  'js/game/16-app-ui.js',
  'js/game/16j-idol-calls.js',
  'js/game/16p-comms-glow.js',
  'js/game/16k-mech-sounds.js',
  'js/game/16m-bgm.js',
  'js/game/16n-voice.js',
  'js/game/16q-comms-ring.js',
  'js/game/16r-benchmark.js',
  'js/game/16b-model-viewer.js',
  'js/game/16g-viewer-design-model.js',
  'js/game/16i-design-weapons.js',
  'js/game/16c-effect-viewer.js',
  'js/game/16d-hud-editor.js',
  'js/game/16l-paint-editor.js',
  'js/game/16e-finger-tune.js',
  'js/game/16f-fire-lesson.js',
  'js/game/16h-control-test.js',
  'js/game/17-main-loop.js'
];

// ブラウザや GitHub Pages のキャッシュで、新旧のファイルが混ざって読まれないよう、バージョン表記を ?v= に付ける
function getBuildCacheKey() {
  const el = document.getElementById('buildVersionFooter');
  return el ? encodeURIComponent(el.textContent.trim()) : '';
}

function getGamePartUrl(url) {
  const key = getBuildCacheKey();
  return key ? `${url}?v=${key}` : url;
}

// 先に全パートをまとめて取り寄せる（ブラウザのキャッシュに入れるだけ。実行は loadGamePart が順番に行う）。
// 1本ずつだと往復の待ちが本数ぶん重なり、1本でも返事が止まるといつまでも終わらない。止まったものは切ってやり直す
const PART_FETCH_STALL_MS = 10000;    // 1回の取り寄せを待つ時間
const PART_FETCH_TRIES = 4;
async function fetchGamePart(url) {
  for (let i = 1; ; i++) {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), PART_FETCH_STALL_MS * i);
    try {
      const res = await fetch(getGamePartUrl(url), { signal: ac.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await res.arrayBuffer();
      return;
    } catch (err) {
      if (i >= PART_FETCH_TRIES) throw new Error(`Network error: ${url} (${err && err.message})`);
      await new Promise((go) => setTimeout(go, 400 * i));
    } finally { clearTimeout(timer); }
  }
}
async function prefetchGameParts() {
  if (!/^https?:$/.test(window.location.protocol)) return;    // file:// では fetch できない（1本ずつ読む）
  let done = 0;
  showLoadProgress(0);
  await Promise.all(GAME_PARTS.map((url) => fetchGamePart(url).then(() => showLoadProgress(++done / GAME_PARTS.length))));
}
function showLoadProgress(k) {
  const el = document.getElementById('menuLoadingPct');
  if (el) el.textContent = `${Math.floor(k * 100)}%`;
}
// 通信が続かず読み込めなかった: 押すとやり直せるようにする
function showLoadFailed() {
  const box = document.getElementById('menuLoading');
  if (!box) return;
  box.classList.add('failed');
  box.querySelector('.menu-loading-text').textContent = tx('menu.load_failed');
  showLoadProgress(0); document.getElementById('menuLoadingPct').textContent = '';
  box.addEventListener('click', () => window.location.reload(), { once: true });
}

function loadGamePart(url) {
  return new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = getGamePartUrl(url);
    sc.onload = () => resolve();
    sc.onerror = () => reject(new Error(`Network error: ${url}`));
    document.head.appendChild(sc);
  });
}

async function loadGameParts() {
  // パート内の例外は window の error イベントとして記録済み（エラーログ・オーバーレイに表示される）。
  // ここでは「失敗したら後続パートを読み込まない」ために、失敗を検知して止める。
  let failure = null;
  const onError = (ev) => {
    if (!failure) failure = ev && ev.error ? ev.error : new Error(ev && ev.message ? ev.message : 'script error');
  };
  if (!document.getElementById('bm-game-bundle')) {
    await versionCheckReady;     // 新しい版が出ていれば、ここから先へは進まずに読み直す（17-version-check.js）
    try { await prefetchGameParts(); } catch (err) {
      showLoadFailed();
      if (typeof window.__BM_PUSH_ERROR_LOG__ === 'function') window.__BM_PUSH_ERROR_LOG__('load failed', err.message, true);   // 記録だけ。エラー画面はボタンに重なるので出さない
      err.alreadyReported = true;
      throw err;
    }
  }
  window.addEventListener('error', onError);
  try {
    const bundle = document.getElementById('bm-game-bundle');
    if (bundle) {
      const sc = document.createElement('script');
      sc.textContent = bundle.textContent;
      document.head.appendChild(sc);
    } else {
      for (const url of GAME_PARTS) {
        await loadGamePart(url);
        if (failure) {
          // 別ファイルの例外メッセージは file:// だとブラウザに隠される（"Script error."）ため、失敗したファイル名を必ず残す
          if (typeof window.__BM_PUSH_ERROR_LOG__ === 'function') {
            const hint = failure.message === 'Script error.'
              ? '\n' + tx('boot.file_hint')
              : '';
            window.__BM_PUSH_ERROR_LOG__('game part failed', tx('boot.part_failed', { url, msg: failure.message, hint }));
          }
          break;
        }
      }
    }
  } finally {
    window.removeEventListener('error', onError);
  }
  if (failure) {
    failure.alreadyReported = true;
    throw failure;
  }
  finishMenuLoading();
}

// メインメニューの NOW LOADING… を消し、グレーアウトしていたボタンを押せるようにする（全パートの読込が成功したときだけ）
function finishMenuLoading() {
  const menu = document.getElementById('mainMenuOverlay');
  if (menu) menu.classList.remove('is-loading');
  document.querySelectorAll('button[data-wait-load]').forEach((b) => { b.disabled = false; });
}

const THREE_CDN_URLS = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js',
  'https://unpkg.com/three@0.128.0/build/three.min.js'
];

let booted = false;

let loaderActive = false;

function bootApp() {
  if (booted) return;
  if (typeof THREE === 'undefined') return;
  booted = true;
  loaderActive = false;
  if (typeof window.__BM_MARK_BOOT_REACHED__ === 'function') {
    window.__BM_MARK_BOOT_REACHED__();
  }
  loadGameParts().catch((err) => {
    if (err && err.alreadyReported) return;
    if (typeof window.__showRuntimeError === 'function') {
      window.__showRuntimeError('bootApp error', err && err.stack ? err.stack : String(err));
    } else if (actionToast) {
      actionToast.textContent = tx('boot.error', { msg: err.message });
      actionToast.style.borderLeftColor = '#ef4444';
      actionToast.classList.add('notice');
    }
  });
}

function loadScriptSequential(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (typeof THREE !== 'undefined') {
      resolve();
      return;
    }
    const sc = document.createElement('script');
    sc.async = true;
    // CDN（別サイト）のスクリプトは crossorigin を付けて読み込む。付けないと、そこで起きたエラーの中身が
    // "Script error." に伏せられて原因が分からない（CDN は CORS を許可しているので読み込みは変わらない）
    sc.crossOrigin = 'anonymous';
    sc.src = url;
    let settled = false;

    const cleanup = (removeTag) => {
      sc.onload = null;
      sc.onerror = null;
      if (removeTag && sc.parentNode) {
        sc.parentNode.removeChild(sc);
      }
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup(true);
      reject(new Error(`Timeout: ${url}`));
    }, timeoutMs);

    sc.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup(false);
      if (typeof THREE !== 'undefined') resolve();
      else reject(new Error(`Loaded without THREE: ${url}`));
    };
    sc.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup(true);
      reject(new Error(`Network error: ${url}`));
    };
    document.head.appendChild(sc);
  });
}

async function ensureThreeAndBoot() {
  if (booted) return;
  if (typeof THREE !== 'undefined') {
    bootApp();
    return;
  }
  if (loaderActive) return;
  loaderActive = true;

  for (let i = 0; i < THREE_CDN_URLS.length && typeof THREE === 'undefined'; i++) {
    if (actionToast) {
      actionToast.textContent = i === 0
        ? tx('boot.loading_3d')
        : tx('boot.cdn_switch', { n: i + 1, total: THREE_CDN_URLS.length });
      actionToast.style.borderLeftColor = '#f59e0b';
      actionToast.classList.add('notice');
    }
    try {
      await loadScriptSequential(THREE_CDN_URLS[i], i === 0 ? 3200 : 4500);
    } catch (_) {}
  }

  loaderActive = false;
  if (typeof THREE !== 'undefined') {
    bootApp();
  } else {
    if (actionToast) {
      actionToast.textContent = tx('boot.waiting');
      actionToast.style.borderLeftColor = '#ef4444';
      actionToast.classList.add('notice');
    }
    setTimeout(() => {
      if (!booted) ensureThreeAndBoot();
    }, 2000);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', ensureThreeAndBoot, { once: true });
} else {
  ensureThreeAndBoot();
}

window.addEventListener('load', () => {
  if (!booted) ensureThreeAndBoot();
}, { once: true });
