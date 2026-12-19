// ============================================================================
// 12-touch-input.js
// スワイプ/タップ/フリック処理とポインタイベント登録
// 主な定義: swipeSmooth, SWIPE_SMOOTH_RATE, autoLevelIdleTimer, enqueueSwipeDelta, applySmoothSwipe, lastDownFlickTime, applyLowBoostHop, triggerTapAction, beginTouchViz, updateActiveTouchViz, recordFlickViz, finishTouchViz, updateTouchViz, clearTouchViz, … (+9)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const swipeSmooth = {
  pendingYaw: 0,
  pendingPitch: 0,
  lastAngularSpeed: 0
};
const SWIPE_SMOOTH_RATE = 24.0;
let autoLevelIdleTimer = 0;

function enqueueSwipeDelta(dx, dy) {
  const isLockedOrbit = Boolean(lockSystem.lockedTarget && orbitLockCamEnabled);
  const fovScale = isLockedOrbit
    ? 1.0
    : THREE.MathUtils.clamp(
        Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) /
        Math.tan(THREE.MathUtils.degToRad(BASE_FOV * 0.5)),
        0.85,
        1.45
      );
  const sens = BASE_SWIPE_SENS * tuning.cameraTurnSpeed * fovScale;
  swipeSmooth.pendingYaw -= dx * sens;
  const targetPitch = mech.pitch + swipeSmooth.pendingPitch + dy * sens * 0.85;
  const clampedTarget = THREE.MathUtils.clamp(targetPitch, FREE_PITCH_MIN, FREE_PITCH_MAX);
  swipeSmooth.pendingPitch = clampedTarget - mech.pitch;
}

function applySmoothSwipe(dt) {
  const alpha = 1.0 - Math.exp(-SWIPE_SMOOTH_RATE * dt);
  let stepY = 0;
  let stepP = 0;
  if (Math.abs(swipeSmooth.pendingYaw) > 1e-5) {
    stepY = swipeSmooth.pendingYaw * alpha;
    mech.yaw += stepY;
    swipeSmooth.pendingYaw -= stepY;
  } else {
    swipeSmooth.pendingYaw = 0;
  }
  if (Math.abs(swipeSmooth.pendingPitch) > 1e-5) {
    stepP = swipeSmooth.pendingPitch * alpha;
    mech.pitch = THREE.MathUtils.clamp(mech.pitch + stepP, FREE_PITCH_MIN, FREE_PITCH_MAX);
    swipeSmooth.pendingPitch -= stepP;
  } else {
    swipeSmooth.pendingPitch = 0;
  }
  const instantSpeed = Math.hypot(stepY, stepP) / Math.max(0.001, dt);
  swipeSmooth.lastAngularSpeed += (instantSpeed - swipeSmooth.lastAngularSpeed) * (1.0 - Math.exp(-16.0 * dt));
}

let lastDownFlickTime = 0;

function applyLowBoostHop(boostMul) {
  if (!mech.isGrounded) return;
  const isFlickBoosting = (mech.state === 'BOOST' || mech.state === 'SLIDE') && mech.boostSource === 'FLICK';
  if (isFlickBoosting) return;
  mech.vel.y = Math.max(mech.vel.y, 5.0 * Math.min(1.15, boostMul));
  mech.isGrounded = false;
}

function triggerTapAction(clientX = null, clientY = null) {
  if (mech.isDestroyed || gameModeState.screen !== 'PLAYING') return;
  clearAutoRoute();

  const meleeArm = getReadyMeleeArm();
  const meleeTarget = meleeArm ? lockSystem.lockedTarget : null;
  if (meleeArm && meleeTarget && meleeTarget.alive) {
    consumeBoost(18);
    const boostMul = getBoostThrustMultiplier();
    const toE = meleeTarget.pos.clone().sub(mech.pos);
    const dist = Math.max(0.1, toE.length());
    toE.y = 0;
    if (toE.lengthSq() > 1e-4) toE.normalize();

    mech.yaw = Math.atan2(-toE.x, -toE.z);
    mech.vel.x = toE.x * Math.min(34.0, dist * 3.1) * boostMul;
    mech.vel.z = toE.z * Math.min(34.0, dist * 3.1) * boostMul;
    mech.state = 'MELEE';
    mech.boostSource = 'NONE';
    mech.stateTimer = 0.34;
    mech.meleeSwingTimer = 0.34;
    mech.lastSlashArm = meleeArm;
    if (meleeArm === 'LEFT') {
      mech.leftMeleeSwingTimer = 0.34;
      lockSystem.left.recoilDuration = WEAPONS.BL.recoil || 0.45;
      lockSystem.left.recoilTimer = lockSystem.left.recoilDuration;
      lockSystem.left.pendingReload = true;
      lockSystem.left.reloadTimer = 0;
      lockSystem.left.lockProgress = 0;
    } else {
      mech.rightMeleeSwingTimer = 0.34;
      lockSystem.right.recoilDuration = WEAPONS.BL.recoil || 0.45;
      lockSystem.right.recoilTimer = lockSystem.right.recoilDuration;
      lockSystem.right.pendingReload = true;
      lockSystem.right.reloadTimer = 0;
      lockSystem.right.lockProgress = 0;
    }
    slashEffectTimer = 0.28;
    kickSpringCamera(0, 0, 7.2 * boostMul);
    MechAudio.playBlade();
    if (clientX !== null && clientY !== null) {
      recordTapViz(clientX, clientY, bmCss('orange-400'), 'SLASH');
    }

    damageEnemy(meleeTarget, WEAPONS.BL.totalDamage, getEnemyCoreCenter(meleeTarget), WEAPONS.BL.color, WEAPONS.BL.impactForce, toE);
    showActionFeedback(tx('fb.melee_hit', { arm: (meleeArm === 'LEFT' ? tx('arm.left') : tx('arm.right')), target: meleeTarget.name }), bmCss('orange-400'));
    return;
  }

  consumeBoost(16);
  const boostMul = getBoostThrustMultiplier();
  const fwd = new THREE.Vector3(-Math.sin(mech.yaw), 0, -Math.cos(mech.yaw));
  const isReBoost = mech.state === 'BOOST' || mech.state === 'SLIDE' || mech.state === 'BRAKE';
  const power = (isReBoost ? 31.5 : 27.5) * boostMul;

  const curFwdVel = mech.vel.x * fwd.x + mech.vel.z * fwd.z;
  const curSideVel = mech.vel.x * (-fwd.z) + mech.vel.z * fwd.x;
  let effectiveFwdVel = curFwdVel;
  if (curFwdVel < 0) {
    const oppAtten = mech.isGrounded ? 0.55 : 0.20;
    effectiveFwdVel = curFwdVel * oppAtten;
  }
  const sideKeep = mech.isGrounded ? 0.75 : 0.45;

  applyLowBoostHop(boostMul);
  mech.vel.x = fwd.x * (power + effectiveFwdVel * 0.25) + (-fwd.z) * curSideVel * sideKeep;
  mech.vel.z = fwd.z * (power + effectiveFwdVel * 0.25) + (fwd.x) * curSideVel * sideKeep;
  mech.state = 'BOOST';
  mech.boostSource = 'TAP';
  mech.stateTimer = 0.42;
  mech.boostStage = isReBoost ? 2 : 1;
  kickSpringCamera(0, 0, (isReBoost ? 8.2 : 6.5) * boostMul);
  MechAudio.playBoost(isReBoost);
  if (clientX !== null && clientY !== null) {
    recordTapViz(clientX, clientY, isReBoost ? bmCss('amber-500') : bmCss('sky-400'), isReBoost ? 'RE-BOOST' : 'TAP');
  }
  spawnParticles(mech.pos.clone().addScaledVector(fwd, -0.8), fwd.clone().multiplyScalar(-10), bmHex('sky-400'), 12, 4);
  showActionFeedback(isReBoost ? tx('fb.reboost') : tx('fb.frontboost'), isReBoost ? bmCss('amber-500') : bmCss('sky-400'));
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

function triggerFlickAction(dx, dy, startX = null, startY = null, endX = null, endY = null, elapsedMs = 120) {
  if (mech.isDestroyed || gameModeState.screen !== 'PLAYING') return;
  clearAutoRoute();

  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  const boostMul = getBoostThrustMultiplier();
  const fwd = new THREE.Vector3(-Math.sin(mech.yaw), 0, -Math.cos(mech.yaw));
  const right = new THREE.Vector3(Math.cos(mech.yaw), 0, -Math.sin(mech.yaw));

  let vizColor = bmCss('pink-400');
  let vizLabel = 'FLICK';

  if (absX >= absY) {
    const dirSign = dx > 0 ? 1 : -1;
    const now = performance.now();
    const isReversal =
      mech.lastSlideSign !== 0 &&
      mech.lastSlideSign !== dirSign &&
      (now - mech.lastSlideTime) < 750;
    const prevSideVel = mech.vel.x * right.x + mech.vel.z * right.z;
    const isOppositeMomentum = prevSideVel * dirSign < -0.5;

    consumeBoost(15);
    applyLowBoostHop(boostMul);

    let baseSideVel = prevSideVel;
    if (prevSideVel * dirSign < 0) {
      const oppKeep = mech.isGrounded ? 0.42 : 0.14;
      baseSideVel = prevSideVel * oppKeep;
    }

    const baseSlideSpeed = (isReversal ? 20.5 : 26.5) * boostMul;
    const forwardCarry = (mech.vel.x * fwd.x + mech.vel.z * fwd.z) * (mech.isGrounded ? 0.50 : 0.30);
    const targetSideVel = dirSign * baseSlideSpeed;

    if (isReversal || isOppositeMomentum) {
      const blend = mech.isGrounded ? 0.34 : 0.58;
      const nextSideVel = baseSideVel + (targetSideVel - baseSideVel) * blend;
      const nextFwdVel = (mech.vel.x * fwd.x + mech.vel.z * fwd.z) * (mech.isGrounded ? 0.72 : 0.52) + forwardCarry * 0.28;
      mech.vel.x = right.x * nextSideVel + fwd.x * nextFwdVel;
      mech.vel.z = right.z * nextSideVel + fwd.z * nextFwdVel;
      mech.stateTimer = 0.44;
      mech.slideBlendFactor = mech.isGrounded ? 0.22 : 0.42;
      kickSpringCamera(dirSign * 0.55 * boostMul, 0, 0.2 * boostMul);
    } else {
      const blend = mech.isGrounded ? 0.54 : 0.68;
      const nextSideVel = baseSideVel + (targetSideVel - baseSideVel) * blend;
      const nextFwdVel = (mech.vel.x * fwd.x + mech.vel.z * fwd.z) * 0.45 + forwardCarry;
      mech.vel.x = right.x * nextSideVel + fwd.x * nextFwdVel;
      mech.vel.z = right.z * nextSideVel + fwd.z * nextFwdVel;
      mech.stateTimer = 0.38;
      mech.slideBlendFactor = 0.55;
      kickSpringCamera(dirSign * 1.4 * boostMul, 0, 0.45 * boostMul);
    }

    mech.lastSlideSign = dirSign;
    mech.lastSlideTime = now;
    mech.state = 'SLIDE';
    mech.boostSource = 'FLICK';
    MechAudio.playBoost(false);
    spawnParticles(mech.pos.clone().addScaledVector(right, -dirSign * 0.7), right.clone().multiplyScalar(-dirSign * 10), bmHex('pink-400'), 12, 4);
    showActionFeedback(
      isReversal ? (dirSign > 0 ? tx('fb.cutback_right') : tx('fb.cutback_left')) : (dirSign > 0 ? tx('fb.slide_right') : tx('fb.slide_left')),
      bmCss('pink-400')
    );
    vizColor = bmCss('pink-400');
    vizLabel = dirSign > 0 ? 'SLIDE R' : 'SLIDE L';
  } else if (dy < 0) {
    consumeBoost(18);
    const curFwdVel = mech.vel.x * fwd.x + mech.vel.z * fwd.z;
    if (curFwdVel < 0) {
      const oppKeep = mech.isGrounded ? 0.50 : 0.18;
      const sideVel = mech.vel.x * right.x + mech.vel.z * right.z;
      const dampedFwd = curFwdVel * oppKeep;
      mech.vel.x = fwd.x * dampedFwd + right.x * sideVel;
      mech.vel.z = fwd.z * dampedFwd + right.z * sideVel;
    }
    mech.vel.y = 14.8 * Math.min(1.18, boostMul);
    mech.vel.x += fwd.x * 8.5 * boostMul;
    mech.vel.z += fwd.z * 8.5 * boostMul;
    mech.isGrounded = false;
    mech.state = 'JUMP';
    mech.boostSource = 'FLICK';
    mech.stateTimer = 0.55;
    kickSpringCamera(0, 3.2 * boostMul, 2.0 * boostMul);
    MechAudio.playBoost(true);
    spawnParticles(mech.pos.clone(), new THREE.Vector3(0, -8, 0), bmHex('sky-400'), 14, 5);
    showActionFeedback(tx('fb.boost_jump'), bmCss('sky-400'));
    vizColor = bmCss('sky-400');
    vizLabel = 'JUMP';
  } else {
    const fwdSpeed = mech.vel.x * fwd.x + mech.vel.z * fwd.z;
    const now = performance.now();
    const isChainBack = (now - lastDownFlickTime) < 620;
    lastDownFlickTime = now;

    if (fwdSpeed > 13.5) {
      consumeBoost(10);
      mech.vel.x *= 0.14;
      mech.vel.z *= 0.14;
      mech.state = 'BRAKE';
      mech.boostSource = 'NONE';
      mech.stateTimer = 0.28;
      kickSpringCamera(0, 0, -3.6 * boostMul);
      MechAudio.playBoost(false);
      spawnParticles(mech.pos.clone().addScaledVector(fwd, 0.8), fwd.clone().multiplyScalar(8), bmHex('red-400'), 12, 4);
      showActionFeedback(tx('fb.hardbrake'), bmCss('red-400'));
      vizColor = bmCss('red-400');
      vizLabel = 'BRAKE';
    } else {
      consumeBoost(16);
      const backSpeed = (isChainBack ? 35.0 : 30.0) * boostMul;
      let dampedFwd = fwdSpeed;
      if (fwdSpeed > 0) {
        const oppKeep = mech.isGrounded ? 0.45 : 0.15;
        dampedFwd = fwdSpeed * oppKeep;
      }
      const sideVel = mech.vel.x * right.x + mech.vel.z * right.z;
      const sideKeep = mech.isGrounded ? 0.75 : 0.40;
      applyLowBoostHop(boostMul);
      mech.vel.x = fwd.x * dampedFwd + (-fwd.x) * backSpeed + right.x * sideVel * sideKeep;
      mech.vel.z = fwd.z * dampedFwd + (-fwd.z) * backSpeed + right.z * sideVel * sideKeep;
      mech.state = 'BOOST';
      mech.boostSource = 'FLICK';
      mech.stateTimer = 0.42;
      kickSpringCamera(0, 0, (isChainBack ? -5.6 : -4.4) * boostMul);
      MechAudio.playBoost(isChainBack);
      spawnParticles(mech.pos.clone().addScaledVector(fwd, 0.7), fwd.clone().multiplyScalar(10), bmHex('sky-400'), 12, 4);
      showActionFeedback(isChainBack ? tx('fb.chainback') : tx('fb.backboost'), bmCss('sky-400'));
      vizColor = bmCss('sky-400');
      vizLabel = isChainBack ? 'CHAIN BACK' : 'BACK';
    }
  }

  if (startX !== null && startY !== null && endX !== null && endY !== null) {
    recordFlickViz(startX, startY, endX, endY, elapsedMs, vizColor, vizLabel);
  }
}

function computeLongTapGaugeAnchor(tx, ty, cssW, cssH) {
  const radius = 26;
  const offsetY = ty < 96 ? 56 : -56;
  const gx = THREE.MathUtils.clamp(tx, radius + 14, Math.max(radius + 14, cssW - radius - 14));
  const gy = THREE.MathUtils.clamp(ty + offsetY, radius + 14, Math.max(radius + 14, cssH - radius - 14));
  return { gx, gy, radius };
}

function evaluateFlickEligibility(netDist, elapsedMs, pauseSinceMove, now) {
  if (netDist < FLICK_MIN_DIST) return false;
  if (elapsedMs > FLICK_MAX_DURATION || pauseSinceMove > FLICK_PAUSE_LIMIT) return false;
  const straightness = netDist / Math.max(1, input.totalTravel);
  if (straightness < FLICK_MIN_STRAIGHTNESS) return false;

  const oldest = input.samples[0];
  const winDt = oldest ? Math.max(16, now - oldest.t) : Math.max(16, elapsedMs);
  const recentDist = oldest ? Math.hypot(input.lastX - oldest.x, input.lastY - oldest.y) : netDist;
  const recentSpeed = recentDist / winDt;
  const avgSpeed = netDist / Math.max(16, elapsedMs);
  return recentSpeed >= FLICK_MIN_SPEED && avgSpeed >= FLICK_MIN_SPEED * 0.85;
}

function commitSwipeMode(now) {
  if (input.mode === 'SWIPE') return;
  input.mode = 'SWIPE';
  input.longTapPreview = null;
  const hadLock = Boolean(lockSystem.lockedTarget);
  if (hadLock) {
    clearLockPreservingView(tx('fb.swipe_unlock'), true);
    input.deferredDx = 0;
    input.deferredDy = 0;
    swipeSmooth.pendingYaw = 0;
    swipeSmooth.pendingPitch = 0;
  } else {
    if (Math.abs(input.deferredDx) > 0.01 || Math.abs(input.deferredDy) > 0.01) {
      enqueueSwipeDelta(input.deferredDx, input.deferredDy);
    }
    input.deferredDx = 0;
    input.deferredDy = 0;
  }
  input.lastMoveTime = now;
}

function cancelActiveInput() {
  if (input.pointerId !== null) {
    try { threeCanvas.releasePointerCapture(input.pointerId); } catch (_) {}
  }
  finishTouchViz(false);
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
  const activeHand = lastHandedSide === 'LEFT' ? 'LEFT' : 'RIGHT';
  // 横持ち時は中央から少し離し、左右とも画面端から約13%（最小84px〜最大162px）の対称距離に配置
  const thumbInset = Math.round(Math.max(84, Math.min(162, w * 0.13)));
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
  if (gameModeState.screen !== 'PLAYING') return;
  recordHandedSideFromClientX(e.clientX);
  const now = performance.now();
  if (input.active) {
    if (e.isPrimary || e.pointerId === input.pointerId || (now - input.lastMoveTime) > 800) {
      cancelActiveInput();
    } else {
      return;
    }
  }
  input.active = true;
  input.pointerId = e.pointerId;
  input.mode = 'PENDING';
  input.startX = e.clientX;
  input.startY = e.clientY;
  input.lastX = e.clientX;
  input.lastY = e.clientY;
  input.startTime = now;
  input.lastMoveTime = now;
  input.totalTravel = 0;
  input.deferredDx = 0;
  input.deferredDy = 0;
  input.samples = [{ x: e.clientX, y: e.clientY, t: now }];
  input.longTapFired = false;
  input.longTapPreview = !mech.isDestroyed
    ? (mech.isGrounded
        ? resolveLongPressDestination(e.clientX, e.clientY)
        : { type: 'BRAKE', dist: Math.hypot(mech.vel.x, mech.vel.z) * 0.45 })
    : null;
  syncCenterSwapDimState();
  beginTouchViz(e.clientX, e.clientY, now);
  autoLevelIdleTimer = 0;
  try { threeCanvas.setPointerCapture(e.pointerId); } catch (_) {}
});

threeCanvas.addEventListener('pointermove', (e) => {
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
  if (stepDist > 1.2) {
    input.lastMoveTime = now;
  }
  updateActiveTouchViz(e.clientX, e.clientY, now);

  input.samples.push({ x: e.clientX, y: e.clientY, t: now });
  while (input.samples.length > 2 && (now - input.samples[0].t) > 120) {
    input.samples.shift();
  }

  if (input.mode === 'SWIPE') {
    enqueueSwipeDelta(dx, dy);
    return;
  }
  if (input.mode === 'LONG_TAP') {
    return;
  }

  input.deferredDx += dx;
  input.deferredDy += dy;

  const netDx = e.clientX - input.startX;
  const netDy = e.clientY - input.startY;
  const netDist = Math.hypot(netDx, netDy);
  const elapsed = now - input.startTime;

  if (netDist >= LONG_TAP_MAX_DRIFT || input.totalTravel > LONG_TAP_MAX_TRAVEL) {
    input.longTapPreview = null;
  }

  if (netDist >= FLICK_MIN_DIST * 0.85) {
    const straightness = netDist / Math.max(1, input.totalTravel);
    const oldest = input.samples[0];
    const winDt = oldest ? Math.max(16, now - oldest.t) : Math.max(16, elapsed);
    const recentSpeed = Math.hypot(e.clientX - oldest.x, e.clientY - oldest.y) / winDt;
    const avgSpeed = netDist / Math.max(16, elapsed);

    if (
      elapsed > FLICK_MAX_DURATION ||
      (netDist >= FLICK_MIN_DIST && straightness < FLICK_MIN_STRAIGHTNESS) ||
      (elapsed >= 75 && recentSpeed < FLICK_MIN_SPEED && avgSpeed < FLICK_MIN_SPEED)
    ) {
      commitSwipeMode(now);
    }
  }
});

function handlePointerEnd(e) {
  if (!input.active || e.pointerId !== input.pointerId) return;
  const now = performance.now();
  const netDx = e.clientX - input.startX;
  const netDy = e.clientY - input.startY;
  const netDist = Math.hypot(netDx, netDy);
  const elapsed = now - input.startTime;
  const pauseSinceMove = now - input.lastMoveTime;
  const wasSwipe = input.mode === 'SWIPE';

  if (gameModeState.screen === 'PLAYING' && input.mode === 'PENDING' && !input.longTapFired) {
    if (netDist <= TAP_MAX_DIST && input.totalTravel <= TAP_MAX_DIST + 4 && elapsed < LONG_TAP_DURATION) {
      triggerTapAction(e.clientX, e.clientY);
    } else if (evaluateFlickEligibility(netDist, elapsed, pauseSinceMove, now)) {
      triggerFlickAction(netDx, netDy, input.startX, input.startY, e.clientX, e.clientY, elapsed);
    } else if (netDist > TAP_MAX_DIST) {
      commitSwipeMode(now);
    }
  }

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
    if (gameModeState.screen !== 'PLAYING' || mech.isDestroyed) return;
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
      applyEquippedWeaponForArm(radialState.highlightedArm, radialState.highlightedWeapon);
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
