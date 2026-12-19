// ============================================================================
// 17-main-loop.js
// メインループ（stepFrame/animate）・ウォッチドッグ・起動
// 主な定義: lastFrameTime, startTimeMs, lastTickWallMs, reportedLoopError, stepFrame, animate, watchdogId
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

let lastFrameTime = performance.now();
let startTimeMs = lastFrameTime;
let lastTickWallMs = lastFrameTime;
let reportedLoopError = false;

function stepFrame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;
  lastTickWallMs = performance.now();
  const elapsedSec = (now - startTimeMs) / 1000;

  try {
    updateSimulation(dt, elapsedSec);
    renderer.render(scene, camera);
    drawOverlay2D();
  } catch (err) {
    showActionFeedback(tx('boot.runtime_error', { msg: err.message }), bmCss('red-500'));
    if (!reportedLoopError && typeof window.__showRuntimeError === 'function') {
      reportedLoopError = true;
      window.__showRuntimeError('animate loop error', err && err.stack ? err.stack : String(err));
    }
  }
}

function animate(now) {
  requestAnimationFrame(animate);
  stepFrame(now);
}

resizeViewport();
stepFrame(performance.now());
showActionFeedback(tx('boot.done'), bmCss('emerald-400'));
setTimeout(resizeViewport, 80);
setTimeout(resizeViewport, 280);

requestAnimationFrame(animate);
const watchdogId = setInterval(() => {
  const now = performance.now();
  if (now - lastTickWallMs > 140) {
    stepFrame(now);
  }
}, 65);

window.addEventListener('pagehide', () => {
  clearInterval(watchdogId);
  try {
    clearRangeSwapPulses();
    clearAllGrenades();
    disposeGroundFrictionEffects();
    disposeArenaGroup();
    renderer.dispose();
  } catch (_) {}
}, { once: true });
