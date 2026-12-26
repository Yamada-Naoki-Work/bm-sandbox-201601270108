// ============================================================================
// 17-main-loop.js
// メインループ（固定ステップの stepFrame/animate）・ウォッチドッグ・起動
// 主な定義: SIM_HZ, SIM_DT, MAX_SIM_STEPS_PER_FRAME, lastFrameTime, lastTickWallMs, simAccumulator, simTime, simTick, resetMatchClock, stepFrame, animate, watchdogId
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---- 固定ステップ ---------------------------------------------------------------
// シミュレーションは常に SIM_DT（1/60秒）刻みで進める。画面の更新間隔（60Hz/120Hz・処理落ち）に
// 左右されないので、対人VS で全端末の挙動を揃えられる。描画は毎フレーム1回。
// 処理落ちで溜まった時間は1フレームあたり MAX_SIM_STEPS_PER_FRAME ステップまで消化し、残りは捨てる。
const SIM_HZ = 60;
const SIM_DT = 1 / SIM_HZ;
const MAX_SIM_STEPS_PER_FRAME = 5;
const MAX_FRAME_GAP_SEC = 0.25;

let lastFrameTime = performance.now();
let lastTickWallMs = lastFrameTime;
let reportedLoopError = false;
let simAccumulator = 0;
let simTime = 0;   // シミュレーションの経過秒（ステップの累計）
let simTick = 0;   // 経過ステップ数

// 試合開始時にシミュレーション時刻を 0 に戻す（全端末で敵の動きなどの位相を揃える）
function resetMatchClock() {
  simAccumulator = 0;
  simTime = 0;
  simTick = 0;
}

// 00284: 画面の更新間隔が SIM_DT（または半分）とほぼ同じなら、ちょうどその値として数える。
// 60Hz の画面で間隔が 16ms と 17ms に揺れると、ステップ数が「0 → 2」と交互になって動きがカクついていた（対人VS の通信ログで 30 秒に約 30 回）。
// ずれは 1.2ms 以内だけ丸めるので、時間の進みはほとんど変わらない
const FRAME_SNAP_TOLERANCE = 0.0012;
function snapFrameDtToSteps(dt) {
  const half = SIM_DT / 2;
  const k = Math.round(dt / half);
  return k >= 1 && k <= 4 && Math.abs(dt - k * half) < FRAME_SNAP_TOLERANCE ? k * half : dt;
}

// 固定ステップを1つ進める
function runSimStep() {
  if (benchmark.on) stepBenchmark(SIM_DT);   // ベンチマーク: 自機を AI が操縦する（16r-benchmark.js）
  replayBeforeStep();
  try {
    updateSimulation(SIM_DT, simTime);
    if (netMatch.active) netAfterSimStep();   // 対人VS の同期（15b-net-match.js）
    else if (netParty.on) netPartyAfterStep();   // 3 台以上の対戦（15m-net-party.js）
  } finally { replayAfterStep(); }
  noteBattleStep(SIM_DT);                   // 累積の戦闘時間（01d-replay-info.js）
  if (vsMatch.on) stepVsMatch(SIM_DT);      // 対戦の残り時間・決着（15k-vs-match.js）
  simTime += SIM_DT;
  simTick++;
}

function stepFrame(now) {
  trackRenderScale(now - lastFrameTime);
  const frameDt = Math.min(MAX_FRAME_GAP_SEC, Math.max(0, (now - lastFrameTime) / 1000));
  lastFrameTime = now;
  lastTickWallMs = performance.now();
  perfReadout.frames++;        // fps表示（02i）: 実際に描いた枚数

  try {
    updateTitleReplay(frameDt);      // メインメニューの背景に、直前の試合を流す（01f-title-replay.js）
    updateBgm();                 // マップの曲（16m-bgm.js）
    updateVoice();               // 通話の声（16n-voice.js）
    updateSoundscape(frameDt);   // 鳴り続ける音と環境音（16k-mech-sounds.js）
    if (modelViewer.open) { updateModelViewerFrame(frameDt); return; }   // ビューワーを開いているあいだ、ゲームは止める（16b-model-viewer.js）
    if (hudEditor.open) { updateHudEditorFrame(frameDt); return; }   // HUDエディタも同じ（16d-hud-editor.js）
    updateReplayTransition(frameDt);   // リプレイの始まりの切り替わり（01e-replay-transition.js）
    updateReplayRepeat(frameDt);
    const rate = getReplayRate(), viewDt = frameDt * rate;   // リプレイの速さ（ふだんは 1。01b-replay.js）
    if (!isReplayCast()) updateLocalInput(now);
    simAccumulator += snapFrameDtToSteps(frameDt) * rate;
    let steps = 0;
    const maxSteps = netInAnyMatch() ? NET_MAX_SIM_STEPS : MAX_SIM_STEPS_PER_FRAME;   // 00287: 対戦中は処理落ちから追いつく
    while (simAccumulator >= SIM_DT && steps < maxSteps && !(replay.on && simTick >= replay.rec.end)) {
      runSimStep();
      simAccumulator -= SIM_DT;
      steps++;
    }
    if (steps === maxSteps && simAccumulator >= SIM_DT) simAccumulator = 0;
    if (netMatch.active && !replay.on) netFrame(now);   // 対人VS: 操作・照準・スナップショットの送信
    else if (netParty.on && !replay.on) netPartyFrame(now);   // 3 台以上の対戦: 自分の機体の状態
    if (netLog.on) netLogFrame(now, steps, frameDt * 1000);   // 対人VS の通信ログ（15d-net-log.js）
    syncParticleInstances();   // 粒の描画データはフレームに 1 回だけ書き込む（06-world-effects.js）
    syncHudLayout(layoutState.isLandscape, lastHandedSide);   // HUD の位置・大きさ（js/07b-hud-layout.js）
    applyCameraJumpBeforeRender();           // 段差・押し戻しの飛びを吸収（09-player-camera.js）
    applyHitFeedbackBeforeRender(viewDt);   // 被弾のカメラシェイク・レティクルの赤い点滅（09-player-camera.js）
    updateRespawnView(viewDt);              // 撃破〜再出撃の待機の表示（15c-respawn-view.js）
    updateHudBoot(viewDt);                  // 再出撃の射出中に HUD を立ち上げる（15h-hud-boot.js）
    applyRespawnCameraBeforeRender();        // 撃破したメサイアを正面から映す（描画のあいだだけカメラを差し替える）
    applySwapFocusBeforeRender(frameDt);     // 武器換装メニューのあいだ、機体を画面の中央へ寄せる（15g-swap-menu.js）
    if (benchmark.on) updateBenchDirector(viewDt, frameDt); else updateReplayDirector(viewDt, frameDt);   // 視点「ドラマチック」（01c-replay-director.js）
    applyReplayCameraBeforeRender();         // リプレイの視点（01b-replay.js）
    applyBenchCameraBeforeRender();          // ベンチマークの視点「ドラマチック」（16r-benchmark.js）
    if (!communityMap.open && !isTitleReplayBlank()) renderer.render(scene, camera);   // コミュニティマップは画面全体を覆うので、裏の3Dは描かない
    noteRenderedCamera();
    if (benchmark.on) benchmarkFrame(now);   // ベンチマークの fps の記録（16r-benchmark.js）
    markMuzzleFlashesRendered();   // マズルフラッシュの寿命は描かれてから数える（07-ground-friction.js）
    updateCommsGlow(frameDt);      // 通話の文字の光彩を後ろの明るさに合わせる（16p-comms-glow.js）
    if (!titleReplay.on) drawOverlay2D();
    restoreBenchCameraAfterRender();
    restoreReplayCameraAfterRender();
    restoreSwapFocusAfterRender();
    restoreRespawnCameraAfterRender();
    restoreCameraAfterHitShake();
    restoreCameraAfterJump();
    // パイロット名・機体名・エンブレムの常時表示（js/15-pilot-profile.js）
    syncPilotBadge(gameModeState.screen === 'PLAYING', layoutState.isLandscape, getHudHand('badge', lastHandedSide));
    if (!titleReplay.on) syncReplayHud();
    syncCastTag();      // 左上の REPLAY・LIVE
    updateMeleeCue();   // 近接攻撃の合図（15f）
  } catch (err) {
    showActionFeedback(tx('boot.runtime_error', { msg: err.message }), bmCss('red-500'), 8);
    if (!reportedLoopError && typeof window.__showRuntimeError === 'function') {
      reportedLoopError = true;
      window.__showRuntimeError('animate loop error', err && err.stack ? err.stack : String(err));
    }
  }
}

function animate(now) {
  requestAnimationFrame(animate);
  if (isFrameDue(now)) stepFrame(now);      // 設定「なめらかさ」（60 / 30 fps。01-scene-setup.js）
}

resizeViewport();
stepFrame(performance.now());
actionToast.classList.remove('notice');   // 読み込み中の知らせを消す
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
