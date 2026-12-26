// ============================================================================
// 12-touch-input.js
// スワイプ/タップ/フリックの判定（機体へのコマンドに変換して積む）とポインタイベント登録
// 主な定義: swipeSmooth, SWIPE_SMOOTH_RATE, autoLevelIdleTimer, enqueueSwipeDelta, applySmoothSwipe, commitSwipeMode, moveSwipeAim, undoSwipeAim, triggerTapAction, beginTouchViz, updateActiveTouchViz, recordFlickViz, finishTouchViz, updateTouchViz, clearTouchViz, … (+9)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// 照準の回転の溜まり（自機の m.aim と同じもの。カメラなど自機の表示処理から参照される）
const swipeSmooth = mech.aim;
const SWIPE_SMOOTH_RATE = 24.0;
let autoLevelIdleTimer = 0;

// 指の癖の調整の状態（16e-finger-tune.js）
const fingerTune = {
  active: false, step: 0, count: 0, miss: 0, mix: false, samples: [], mixLog: [], params: null, landscape: false,
  ptr: null,          // 指が触れているあいだ: { id, g: 判定の状態, pts, t0, held }
  waitUntil: 0, next: null, askedAt: 0, saved: null,
  look: null,          // 「上（下）を向いて」のあいだ: { from: 頼んだときの上下の向き, wrong: 先に逆へ動いた }
  lookWrong: 0,        // 逆へ動いてから向いた回数（上下の反転を確かめるウィンドウで伝える）
  forTest: false       // テストモードを選んで始めた。終わったらテストモードの設定へ
};

// スワイプの移動量（画面px）を照準の回転（ラジアン）に変換して AIM コマンドを積む。
// 感度はこの端末のカメラの画角で決まるので、変換は入力側で行う
function getSwipeAngles(dx, dy) {
  const isLockedOrbit = Boolean(lockSystem.lockedTarget && orbitLockCamEnabled && !lockSystem.freeLook);
  const fovScale = isLockedOrbit
    ? 1.0
    : THREE.MathUtils.clamp(
        Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) /
        Math.tan(THREE.MathUtils.degToRad(BASE_FOV * 0.5)),
        0.85,
        1.45
      );
  const sens = BASE_SWIPE_SENS * tuning.cameraTurnSpeed * fovScale;
  // 操作設定の「上下入力の反転」はここだけで効かせる（指の動きの表示は画面上の実際の動きのまま）
  return { dYaw: -(dx * sens), dPitch: dy * sens * 0.85 * getAimPitchSign() };
}
function enqueueSwipeDelta(dx, dy) {
  const a = getSwipeAngles(dx, dy), cmd = { type: 'AIM', dYaw: a.dYaw, dPitch: a.dPitch, reset: false };
  queueMechCommand(mech, cmd);
  return cmd;
}

function applySmoothSwipe(dt, m = mech) {
  const aim = m.aim;
  const alpha = 1.0 - Math.exp(-SWIPE_SMOOTH_RATE * dt);
  let stepY = 0;
  let stepP = 0;
  if (Math.abs(aim.pendingYaw) > 1e-5) {
    stepY = aim.pendingYaw * alpha;
    m.yaw += stepY;
    aim.pendingYaw -= stepY;
  } else {
    aim.pendingYaw = 0;
  }
  if (Math.abs(aim.pendingPitch) > 1e-5) {
    stepP = aim.pendingPitch * alpha;
    m.pitch = THREE.MathUtils.clamp(m.pitch + stepP, FREE_PITCH_MIN, FREE_PITCH_MAX);
    aim.pendingPitch -= stepP;
  } else {
    aim.pendingPitch = 0;
  }
  const instantSpeed = Math.hypot(stepY, stepP) / Math.max(0.001, dt);
  aim.lastAngularSpeed += (instantSpeed - aim.lastAngularSpeed) * (1.0 - Math.exp(-16.0 * dt));
}

// タップ: 前ブースト／近接攻撃の TAP コマンドを積む（実行は次の固定ステップ。11b-mech-commands.js の execTap）
function triggerTapAction(clientX = null, clientY = null) {
  if (mech.isDestroyed || gameModeState.screen !== 'PLAYING') return;
  queueMechCommand(mech, { type: 'TAP', ui: (clientX !== null && clientY !== null) ? { x: clientX, y: clientY } : null });
}

function beginTouchViz(clientX, clientY, now) {
  if (!touchVizEnabled) return;
  const pt = toCanvasLocal(clientX, clientY);
  touchViz.active = {
    startX: pt.x,
    startY: pt.y,
    x: pt.x,
    y: pt.y,
    lastT: now,
    smoothSpeed: 0,
    points: [{ x: pt.x, y: pt.y, t: now, speed: 0 }]
  };
}

function updateActiveTouchViz(clientX, clientY, now) {
  if (!touchVizEnabled || !touchViz.active) return;
  const pt = toCanvasLocal(clientX, clientY);
  const dtMs = Math.max(4, now - touchViz.active.lastT);
  const stepDist = Math.hypot(pt.x - touchViz.active.x, pt.y - touchViz.active.y);
  const instSpeed = Math.min(3.2, stepDist / dtMs);
  touchViz.active.smoothSpeed = touchViz.active.smoothSpeed * 0.62 + instSpeed * 0.38;
  touchViz.active.x = pt.x;
  touchViz.active.y = pt.y;
  touchViz.active.lastT = now;

  const pts = touchViz.active.points;
  const lastPt = pts[pts.length - 1];
  if (!lastPt || Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) >= 2.5) {
    pts.push({ x: pt.x, y: pt.y, t: now, speed: touchViz.active.smoothSpeed });
    if (pts.length > 42) pts.shift();
  }
  while (pts.length > 2 && (now - pts[0].t) > 420) {
    pts.shift();
  }
}

function recordFlickViz(startX, startY, endX, endY, elapsedMs, color = bmCss('pink-400'), label = 'FLICK') {
  if (!touchVizEnabled) return;
  const s = toCanvasLocal(startX, startY);
  const e = toCanvasLocal(endX, endY);
  const dist = Math.hypot(e.x - s.x, e.y - s.y);
  const speedPxMs = Math.min(3.5, dist / Math.max(16, elapsedMs));
  const copiedPoints = touchViz.active && touchViz.active.points.length >= 2
    ? touchViz.active.points.map((p) => ({ x: p.x, y: p.y, speed: p.speed }))
    : [{ x: s.x, y: s.y, speed: speedPxMs }, { x: e.x, y: e.y, speed: speedPxMs }];
  const tail = copiedPoints[copiedPoints.length - 1];
  if (Math.hypot(e.x - tail.x, e.y - tail.y) > 2) {
    copiedPoints.push({ x: e.x, y: e.y, speed: speedPxMs });
  }
  touchViz.flickTrails.push({
    startX: s.x,
    startY: s.y,
    endX: e.x,
    endY: e.y,
    points: copiedPoints,
    speedPxMs,
    color,
    label,
    life: 0.42,
    maxLife: 0.42
  });
}

function finishTouchViz(wasSwipe) {
  if (touchVizEnabled && wasSwipe && touchViz.active && touchViz.active.points.length >= 2) {
    touchViz.fadingTrails.push({
      startX: touchViz.active.startX,
      startY: touchViz.active.startY,
      points: touchViz.active.points.map((p) => ({ x: p.x, y: p.y, speed: p.speed })),
      life: 0.30,
      maxLife: 0.30
    });
  }
  touchViz.active = null;
}

function updateTouchViz(dt) {
  const now = performance.now();
  if (touchViz.active) {
    if ((now - touchViz.active.lastT) > 24) {
      touchViz.active.smoothSpeed *= Math.exp(-14.0 * dt);
    }
    while (touchViz.active.points.length > 2 && (now - touchViz.active.points[0].t) > 420) {
      touchViz.active.points.shift();
    }
  }
  for (let i = touchViz.tapRipples.length - 1; i >= 0; i--) {
    touchViz.tapRipples[i].life -= dt;
    if (touchViz.tapRipples[i].life <= 0) touchViz.tapRipples.splice(i, 1);
  }
  for (let i = touchViz.flickTrails.length - 1; i >= 0; i--) {
    touchViz.flickTrails[i].life -= dt;
    if (touchViz.flickTrails[i].life <= 0) touchViz.flickTrails.splice(i, 1);
  }
  for (let i = touchViz.fadingTrails.length - 1; i >= 0; i--) {
    touchViz.fadingTrails[i].life -= dt;
    if (touchViz.fadingTrails[i].life <= 0) touchViz.fadingTrails.splice(i, 1);
  }
}

function clearTouchViz() {
  touchViz.active = null;
  touchViz.tapRipples.length = 0;
  touchViz.flickTrails.length = 0;
  touchViz.fadingTrails.length = 0;
}

// フリック: FLICK コマンドを積む（yaw: 基準の向き。スワイプとして少し回った視点を戻しているときに、回る前の向き。実行は次の固定ステップ。11b-mech-commands.js の execFlick）
function triggerFlickAction(dx, dy, startX = null, startY = null, endX = null, endY = null, elapsedMs = 120, yaw = undefined) {
  if (mech.isDestroyed || gameModeState.screen !== 'PLAYING') return;
  queueMechCommand(mech, { type: 'FLICK', dx, dy, yaw, ui: { startX, startY, endX, endY, elapsedMs } });
}

function computeLongTapGaugeAnchor(tx, ty, cssW, cssH) {
  const radius = 26;
  const offsetY = ty < 96 ? 56 : -56;
  const gx = THREE.MathUtils.clamp(tx, radius + 14, Math.max(radius + 14, cssW - radius - 14));
  const gy = THREE.MathUtils.clamp(ty + offsetY, radius + 14, Math.max(radius + 14, cssH - radius - 14));
  return { gx, gy, radius };
}

// 安定射撃モード中のスワイプ（長押しの指のまま）
//   ロックオン中: レティクルは目標を追い続ける。指が STABLE_SWIPE_UNLOCK_PX 以上動いたら、通常のスワイプと同じく
//                 ロックオンを外して自由な視点へ（外したあとはレティクル方向へ撃てる。13-combat-update.js）
//   ロックオンなし: 通常のスワイプと同じく視点が回る
const STABLE_SWIPE_UNLOCK_PX = LONG_TAP_MAX_DRIFT * 1.5;
function handleStableBurstSwipe(dx, dy) {
  if (lockSystem.lockedTarget) {
    input.stableSwipeAccum += Math.hypot(dx, dy);
    if (input.stableSwipeAccum < STABLE_SWIPE_UNLOCK_PX) return;
    input.stableSwipeAccum = 0;
    clearLockPreservingView(tx('fb.swipe_unlock'), true);
    queueMechCommand(mech, { type: 'AIM', dYaw: 0, dPitch: 0, reset: true });
    return;
  }
  input.stableSwipeAccum = 0;
  enqueueSwipeDelta(dx, dy);
}

// スワイプ: 視点を動かし始める。指を離したときにフリックと分かったら undoSwipeAim で戻す。
// ロックオン中も同じように視点が動くが、ロックオンはスワイプと確定するまで外さない（lockSystem.freeLook。
// レティクルは目標に付いていく。15-overlay2d.js の updateReticleShift）。フリックやタップの震えだったら、ロックオンの視点に戻る
// 指の速さ（向き込み）。直近の約 40ms をならす。レティクルの戻る動き（15-overlay2d.js の updateReticleShift）が使う
const FINGER_VEL_TAU_MS = 40;
const FINGER_VEL_STALE_MS = 70;   // これだけ動いていなければ止まっている
function trackFingerVelocity(dx, dy, now) {
  input.velDx += dx; input.velDy += dy;
  const ms = now - input.velTime;
  if (ms < 4) return;   // 同じ時刻にまとめて届いた分は合わせてから計算する
  const k = 1 - Math.exp(-ms / FINGER_VEL_TAU_MS);
  input.velX += (input.velDx * 1000 / ms - input.velX) * k;
  input.velY += (input.velDy * 1000 / ms - input.velY) * k;
  input.velDx = input.velDy = 0;
  input.velTime = now;
}
function getFingerVelocity(now) {
  return now - input.velTime > FINGER_VEL_STALE_MS ? { x: 0, y: 0 } : { x: input.velX, y: input.velY };
}
function commitSwipeMode(now) {
  if (input.mode === 'SWIPE') return;
  input.mode = 'SWIPE';
  swipeCaught.target = null;
  if (input.g && input.g.mode === 'PENDING') input.g.mode = 'SWIPE';
  input.longTapPreview = null;
  input.swipeYaw = mech.yaw + mech.aim.pendingYaw;
  if (lockSystem.lockedTarget) {
    if (orbitLockCamEnabled) syncFreeAimWithCurrentCamera();   // 今の見え方のまま、自由な視点へ
    lockSystem.freeLook = true;
    queueMechCommand(mech, { type: 'AIM', dYaw: 0, dPitch: 0, reset: true });
  }
  moveSwipeAim(input.deferredDx, input.deferredDy);
  input.deferredDx = 0;
  input.deferredDy = 0;
  input.lastMoveTime = now;
}
// スワイプの途中でロックオンした（敵を捉えたあとも指を離していない）とき: 視点は目標に吸い付く。
// ロックオンから SWIPE_CAUGHT_GRACE_MS たったあと、指が触れたまま SWIPE_MOVE_UNLOCK_MS 動き続けたら（量や速さは問わない）
// ロックオンを外して、視点の続きを動かす
const SWIPE_CAUGHT_GRACE_MS = 100;
const SWIPE_MOVE_UNLOCK_MS = 250;
const swipeCaught = { target: null, t: 0 };
function isSwipeCaught(now) {
  const C = swipeCaught, target = lockSystem.freeLook ? null : lockSystem.lockedTarget;
  if (!target) { C.target = null; return false; }
  if (C.target !== target) { C.target = target; C.t = now; }
  if (now - C.t <= SWIPE_CAUGHT_GRACE_MS) { resetFingerMoving(now); return true; }
  if (input.movedMs < SWIPE_MOVE_UNLOCK_MS) return true;
  C.target = null;
  clearLockPreservingView(tx('fb.swipe_unlock'), true);
  queueMechCommand(mech, { type: 'AIM', dYaw: 0, dPitch: 0, reset: true });
  return false;
}
// 指を動かし続けている時間。どんなに遅くても動いていれば数え、FINGER_REST_MS 止まったら 0 に戻す。
// 置いているだけの指の細かい揺れ（FINGER_MOVE_NOISE_PX 未満）は動きとみなさない
const FINGER_MOVE_NOISE_PX = 0.5;
const FINGER_MOVE_GAP_MS = 50;    // 移動の知らせの間隔のうち、動いていたとみなす上限
const FINGER_REST_MS = 150;
function resetFingerMoving(now) { input.movedMs = 0; input.moveTick = now; input.moveX = input.lastX; input.moveY = input.lastY; }
function trackFingerMoving(now) {
  if (Math.hypot(input.lastX - input.moveX, input.lastY - input.moveY) < FINGER_MOVE_NOISE_PX) return;
  const gap = now - input.moveTick;
  if (gap > FINGER_REST_MS) input.movedMs = 0;
  input.movedMs += Math.min(gap, FINGER_MOVE_GAP_MS);
  input.moveTick = now;
  input.moveX = input.lastX;
  input.moveY = input.lastY;
}
function moveSwipeAim(dx, dy) {
  if (Math.abs(dx) <= 0.01 && Math.abs(dy) <= 0.01) return;
  const c = enqueueSwipeDelta(dx, dy);
  input.aimYaw += c.dYaw;
  input.aimPitch += c.dPitch;
}
// スワイプと確定したらロックオンを外す（視点はそのまま続く）。released: 指を離して、フリックではなかった
function updateSwipeLock(now, released = false) {
  if (!lockSystem.freeLook) { if (!released) isSwipeCaught(now); return; }
  const g = input.g, P = g.P;
  const moving = !released && input.movedMs >= Math.max(SWIPE_MOVE_UNLOCK_MS, P.flickMaxMs);   // フリックの時間を過ぎても動かし続けている（量や速さは問わない）
  if (!moving) {
    if (gestureNet(g) <= P.tapMaxDist && g.travel <= P.tapMaxDist * 3) return;   // 叩くつもりの指の震えでは外さない
    if (!released && !isSwipeCertain(g, now)) return;
  }
  resetLockState(null);
  lockSystem.manualUnlockCooldown = 0.42;
  showActionFeedback(tx('fb.swipe_unlock'), bmCss('sky-400'));
}
// ロックオンの視点に戻す（フリックだった・指を離した・入力が取り消された）
function endSwipeFreeLook() {
  if (!lockSystem.freeLook) return;
  lockSystem.freeLook = false;
  queueMechCommand(mech, { type: 'AIM', dYaw: 0, dPitch: 0, reset: true });
}
function undoSwipeAim() {
  if (lockSystem.freeLook) endSwipeFreeLook();   // ロックオン中は、目標を追う視点が戻してくれる
  else if (input.aimYaw || input.aimPitch) queueMechCommand(mech, { type: 'AIM', dYaw: -input.aimYaw, dPitch: -input.aimPitch, reset: false });
}

function cancelActiveInput() {
  if (replay.on && !replay.sim) return;   // リプレイの再生中（画面を離れたときなど）は、記録した状態を変えない
  if (input.pointerId !== null) {
    try { threeCanvas.releasePointerCapture(input.pointerId); } catch (_) {}
  }
  finishTouchViz(false);
  endSwipeFreeLook();
  input.active = false;
  input.pointerId = null;
  input.mode = 'IDLE';
  input.deferredDx = 0;
  input.deferredDy = 0;
  input.longTapPreview = null;
  input.longTapFired = false;
  syncCenterSwapDimState();
}

function syncCenterSwapDimState() {
  if (!centerSwapBtn) return;
  const dim = Boolean(input.active && !radialState.holdingButton && !radialState.menuOpen);
  centerSwapBtn.classList.toggle('world-touch-dim', dim);
}

function applyHandedSwapButtonPosition() {
  if (!centerSwapBtn) return;
  const { w, h } = getViewportSize();
  const isLandscape = w > h * 1.08;
  if (!isLandscape) {
    centerSwapBtn.classList.remove('handed-positioned');
    centerSwapBtn.style.removeProperty('--swap-left');
    return;
  }
  const activeHand = getHudHand('swap', lastHandedSide, true);   // HUDエディタで左右を固定できる
  // 横持ち時は利き腕（操作している手）側を基準に、縦画面と同じ位置に置く:
  // 縦画面ではボタンが画面の左右中央＝手の側の端から「縦画面の幅の半分」にある。横画面の縦画面の幅は今の高さ h なので、
  // 手の側の端から h / 2 の位置にする（親指の付け根からの距離が縦画面と同じになる）。高さも縦画面と同じ（CSS）
  const thumbInset = Math.round(Math.max(84, h / 2));
  const targetLeft = activeHand === 'RIGHT'
    ? Math.round(w - thumbInset)
    : thumbInset;
  centerSwapBtn.classList.add('handed-positioned');
  centerSwapBtn.style.setProperty('--swap-left', `${targetLeft}px`);
}

function recordHandedSideFromClientX(clientX) {
  if (!Number.isFinite(clientX)) return;
  const rect = threeCanvas.getBoundingClientRect();
  const midX = rect.left + rect.width * 0.5;
  lastHandedSide = clientX >= midX ? 'RIGHT' : 'LEFT';
  applyHandedSwapButtonPosition();
}

threeCanvas.addEventListener('pointerdown', (e) => {
  MechAudio.unlock();
  if (isReplayCast()) return;   // 指は視点を回すのに使う（01b-replay.js。観戦も）
  if (gameModeState.screen !== 'PLAYING') return;
  recordHandedSideFromClientX(e.clientX);
  const now = performance.now();
  if (fingerTune.active) { fingerTuneDown(e, now); return; }   // 指の癖の調整中（16e-finger-tune.js）
  applyFingerParams(getFingerParams(layoutState.isLandscape));
  if (input.active) {
    if (e.isPrimary || e.pointerId === input.pointerId || (now - input.lastMoveTime) > 800) {
      cancelActiveInput();
    } else {
      return;
    }
  }
  input.active = true;
  input.orbit = isDownCamActive();
  input.pointerId = e.pointerId;
  input.mode = 'PENDING';
  input.startX = e.clientX;
  input.startY = e.clientY;
  input.lastX = e.clientX;
  input.lastY = e.clientY;
  input.startTime = now;
  input.velX = input.velY = input.velDx = input.velDy = 0;
  input.velTime = now;
  resetFingerMoving(now);
  input.lastMoveTime = now;
  input.totalTravel = 0;
  input.stableSwipeAccum = 0;
  input.deferredDx = 0;
  input.deferredDy = 0;
  input.g = createGesture(activeFingerParams, e.clientX, e.clientY, now, lockSystem.lockedTarget ? SWIPE_COMMIT_LOCKED_MS : SWIPE_COMMIT_MS);
  input.swipeLocked = false;
  input.aimYaw = input.aimPitch = 0;
  input.longTapFired = false;
  input.longTapPreview = !mech.isDestroyed ? { type: 'BRAKE' } : null;
  syncCenterSwapDimState();
  beginTouchViz(e.clientX, e.clientY, now);
  autoLevelIdleTimer = 0;
  try { threeCanvas.setPointerCapture(e.pointerId); } catch (_) {}
});

threeCanvas.addEventListener('pointermove', (e) => {
  if (fingerTune.active) { fingerTuneMove(e, performance.now()); return; }
  if (!input.active || e.pointerId !== input.pointerId || gameModeState.screen !== 'PLAYING') return;
  if (e.pointerType === 'mouse' && e.buttons === 0) {
    handlePointerEnd(e);
    return;
  }
  const now = performance.now();
  const dx = e.clientX - input.lastX;
  const dy = e.clientY - input.lastY;
  const stepDist = Math.hypot(dx, dy);
  input.lastX = e.clientX;
  input.lastY = e.clientY;
  input.totalTravel += stepDist;
  trackFingerVelocity(dx, dy, now);
  trackFingerMoving(now);
  if (stepDist > 1.2) {
    input.lastMoveTime = now;
  }
  updateActiveTouchViz(e.clientX, e.clientY, now);

  // 撃破されてから再出撃まで: 指の動きはそのまま、自機・撃破者のまわりを回るカメラになる（15c-respawn-view.js）。機体の操作には使わない
  if (isDownCamActive()) { input.orbit = true; moveDownCam(dx, dy); return; }
  if (input.orbit) resumeInputAfterDown(now);

  const judged = gestureMove(input.g, e.clientX, e.clientY, now);

  if (input.mode === 'SWIPE') {
    if (!isSwipeCaught(now)) moveSwipeAim(dx, dy);
    updateSwipeLock(now);
    return;
  }
  if (input.mode === 'LONG_TAP') {
    // 安定射撃モード中は、長押しの指をそのまま動かして視点を動かせる（長押しは続いたまま）
    if (isBracedStance(mech) && !mech.isDestroyed) handleStableBurstSwipe(dx, dy);
    return;
  }

  input.deferredDx += dx;
  input.deferredDy += dy;

  if (gestureNet(input.g) >= LONG_TAP_MAX_DRIFT || input.totalTravel > LONG_TAP_MAX_TRAVEL) input.longTapPreview = null;
  if (judged === 'SWIPE') commitSwipeMode(now);
});

// 撃破中の指を離さずに再出撃した: 続きの動きは、ふだんのスワイプ（視点）として扱う。撃破中の動きは、タップ・フリック・長押しに数えない
function resumeInputAfterDown(now) {
  input.orbit = false;
  input.g = createGesture(activeFingerParams, input.lastX, input.lastY, now, SWIPE_COMMIT_MS);
  input.startX = input.lastX; input.startY = input.lastY; input.startTime = now;
  input.totalTravel = input.deferredDx = input.deferredDy = input.aimYaw = input.aimPitch = 0;
  input.mode = 'PENDING';
  commitSwipeMode(now);
}

function handlePointerEnd(e) {
  if (fingerTune.active) { fingerTuneUp(e, performance.now()); return; }
  if (!input.active || e.pointerId !== input.pointerId) return;
  const now = performance.now(), g = input.g;
  let wasSwipe = input.mode === 'SWIPE';

  // 離したときに決める: 途中でスワイプとして視点が動いていても、動き全体がフリックならフリック（回った視点は戻す）
  if (gameModeState.screen === 'PLAYING' && (input.mode === 'PENDING' || wasSwipe) && !input.longTapFired && !input.orbit) {
    const type = gestureUp(g, now);
    if (type === 'TAP') {
      triggerTapAction(e.clientX, e.clientY);
    } else if (type === 'FLICK') {
      const v = correctFlickVector(g.x - g.x0, g.y - g.y0, g.P);   // 向きの癖を直す（調整していなければそのまま）
      if (wasSwipe) undoSwipeAim();
      triggerFlickAction(v.dx, v.dy, g.x0, g.y0, g.x, g.y, now - g.t0, wasSwipe && input.aimYaw ? input.swipeYaw : undefined);
      wasSwipe = false;
    } else if (type === 'SWIPE') {
      commitSwipeMode(now);
      updateSwipeLock(now, true);
    }
  }
  endSwipeFreeLook();

  finishTouchViz(wasSwipe);

  input.active = false;
  input.pointerId = null;
  input.mode = 'IDLE';
  input.deferredDx = 0;
  input.deferredDy = 0;
  input.longTapPreview = null;
  syncCenterSwapDimState();
  try { threeCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
}

threeCanvas.addEventListener('pointerup', handlePointerEnd);
threeCanvas.addEventListener('pointercancel', handlePointerEnd);
threeCanvas.addEventListener('lostpointercapture', handlePointerEnd);
window.addEventListener('pointerup', handlePointerEnd);
window.addEventListener('pointercancel', handlePointerEnd);
window.addEventListener('blur', function () {
  cancelActiveInput();
  cancelRadialSwapSession();
});
document.addEventListener('visibilitychange', function () {
  if (document.hidden) {
    cancelActiveInput();
    cancelRadialSwapSession();
  }
});
window.addEventListener('touchcancel', function () {
  cancelActiveInput();
  cancelRadialSwapSession();
}, { passive: true });
window.addEventListener('touchend', function (e) {
  if (input.active && e.touches && e.touches.length === 0) {
    cancelActiveInput();
  }
}, { passive: true });

// 画面下部中央の換装ボタン：ロングタップで6方向ラジアル表示、中央基準スワイプで選択、リリースで換装完了
if (centerSwapBtn) {
  ['touchstart', 'touchmove', 'touchend'].forEach((evt) => {
    centerSwapBtn.addEventListener(evt, (e) => e.stopPropagation());
  });

  centerSwapBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    // 撃破中・再出撃の降下中でも武器交換はできる
    if (gameModeState.screen !== 'PLAYING') return;
    cancelActiveInput();
    radialState.holdingButton = true;
    radialState.pointerId = e.pointerId;
    radialState.pressStartTime = performance.now();
    radialState.highlightedSlot = null;
    radialState.highlightedArm = null;
    radialState.highlightedWeapon = null;
    setRadialMenuOpen(true, e.clientX, e.clientY);
    centerSwapBtn.classList.remove('charging');
    if (centerSwapProgress) centerSwapProgress.style.setProperty('--swap-deg', '360deg');
    MechAudio.playUiClick();
    syncCenterSwapDimState();
    try { centerSwapBtn.setPointerCapture(e.pointerId); } catch (_) {}
  });

  const onRadialPointerMove = (e) => {
    if (!radialState.holdingButton || e.pointerId !== radialState.pointerId) return;
    e.stopPropagation();
    if (!radialState.menuOpen) {
      setRadialMenuOpen(true, e.clientX, e.clientY);
    }
    if (radialState.menuOpen) {
      updateRadialSelectionFromPointer(e.clientX, e.clientY);
    }
  };

  const onRadialPointerEnd = (e) => {
    if (!radialState.holdingButton) return;
    if (e && e.pointerId !== undefined && radialState.pointerId !== null && e.pointerId !== radialState.pointerId) return;
    if (e) e.stopPropagation();

    if (radialState.menuOpen && radialState.highlightedArm && radialState.highlightedWeapon) {
      applyEquippedWeaponForArm(radialState.highlightedArm, radialState.highlightedWeapon, radialState.highlightedCarrySlot);
      MechAudio.playLock();
    } else if (radialState.menuOpen) {
      showActionFeedback(tx('fb.swap_cancel'), bmCss('slate-400'));
    }

    try {
      if (radialState.pointerId !== null) centerSwapBtn.releasePointerCapture(radialState.pointerId);
    } catch (_) {}
    cancelRadialSwapSession();
  };

  centerSwapBtn.addEventListener('pointermove', onRadialPointerMove);
  centerSwapBtn.addEventListener('pointerup', onRadialPointerEnd);
  centerSwapBtn.addEventListener('pointercancel', onRadialPointerEnd);
  centerSwapBtn.addEventListener('lostpointercapture', onRadialPointerEnd);
  window.addEventListener('pointermove', onRadialPointerMove);
  window.addEventListener('pointerup', onRadialPointerEnd);
  window.addEventListener('pointercancel', onRadialPointerEnd);
}
