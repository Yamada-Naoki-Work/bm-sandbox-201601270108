// ============================================================================
// 14-simulation.js
// 機体リグ更新と物理シミュレーション本体
// 主な定義: playerTrailSet, updateMechRig, updateSimulation（毎フレームの各段階は update*/integrate*/recover* に分割）
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const playerTrailSet = createFighterMechTrailSet(true);

function updateMechRig(dt, elapsedSec) {
  if (!playerRig || mech.isDestroyed) return;

  const targetCrouch = mech.state === 'COVER' ? 1.0 : 0.0;
  mech.crouchFactor += (targetCrouch - mech.crouchFactor) * (1.0 - Math.exp(-12.0 * dt));

  mech.leftRecoil = Math.max(0, mech.leftRecoil - dt * 1.6);
  mech.rightRecoil = Math.max(0, mech.rightRecoil - dt * 1.6);
  mech.meleeSwingTimer = Math.max(0, mech.meleeSwingTimer - dt);
  mech.leftMeleeSwingTimer = Math.max(0, mech.leftMeleeSwingTimer - dt);
  mech.rightMeleeSwingTimer = Math.max(0, mech.rightMeleeSwingTimer - dt);

  const localVx = mech.vel.x * Math.cos(mech.yaw) + mech.vel.z * -Math.sin(mech.yaw);
  const localVz = mech.vel.x * -Math.sin(mech.yaw) + mech.vel.z * -Math.cos(mech.yaw);
  const horizSpeed = Math.hypot(mech.vel.x, mech.vel.z);

  const targetSlideBlend = mech.state === 'SLIDE' ? 1.0 : 0.0;
  const blendRate = mech.state === 'SLIDE' ? (6.5 + mech.slideBlendFactor * 9.5) : 10.0;
  mech.slideBlendFactor += (targetSlideBlend - mech.slideBlendFactor) * (1.0 - Math.exp(-blendRate * dt));

  playerRig.root.position.copy(mech.pos);
  playerRig.root.rotation.y = mech.yaw;

  const isRetroThrusting = mech.airBrakeActive && mech.airBrakeTimer > 0 && !mech.isGrounded;
  const isBoosting = mech.state === 'BOOST' || mech.state === 'SLIDE' || mech.state === 'JUMP' || mech.state === 'MELEE' || isRetroThrusting || horizSpeed > 14.0;
  const hoverBob = isBoosting ? Math.sin(elapsedSec * 14.0) * 0.03 : 0;
  playerRig.pelvisGroup.position.y = 0.84 - mech.crouchFactor * 0.28 + hoverBob;

  const targetPitchLean = THREE.MathUtils.clamp(-localVz * 0.011, -0.26, 0.22) - mech.crouchFactor * 0.18;
  const rollScale = mech.state === 'SLIDE' ? (0.0045 + 0.0095 * mech.slideBlendFactor) : 0.014;
  const targetRollLean = THREE.MathUtils.clamp(-localVx * rollScale, -0.24, 0.24);
  const torsoSmoothRate = mech.state === 'SLIDE' ? (7.0 + 7.0 * mech.slideBlendFactor) : 12.0;
  playerRig.torsoPivot.rotation.x += (targetPitchLean - playerRig.torsoPivot.rotation.x) * (1.0 - Math.exp(-12.0 * dt));
  playerRig.torsoPivot.rotation.z += (targetRollLean - playerRig.torsoPivot.rotation.z) * (1.0 - Math.exp(-torsoSmoothRate * dt));

  if (mech.crouchFactor > 0.15) {
    const cf = mech.crouchFactor;
    playerRig.leftLeg.legPivot.rotation.x = -0.65 * cf;
    playerRig.rightLeg.legPivot.rotation.x = -0.55 * cf;
    playerRig.leftLeg.shinGroup.rotation.x = 1.12 * cf;
    playerRig.rightLeg.shinGroup.rotation.x = 0.98 * cf;
  } else if (!mech.isGrounded || isBoosting) {
    playerRig.leftLeg.legPivot.rotation.x = 0.26;
    playerRig.rightLeg.legPivot.rotation.x = 0.14;
    playerRig.leftLeg.shinGroup.rotation.x = 0.34;
    playerRig.rightLeg.shinGroup.rotation.x = 0.24;
  } else if (horizSpeed > 0.6) {
    const stride = Math.sin(elapsedSec * 9.5) * Math.min(0.5, horizSpeed * 0.05);
    playerRig.leftLeg.legPivot.rotation.x = stride;
    playerRig.rightLeg.legPivot.rotation.x = -stride;
    playerRig.leftLeg.shinGroup.rotation.x = Math.max(0, -stride * 0.7);
    playerRig.rightLeg.shinGroup.rotation.x = Math.max(0, stride * 0.7);
  } else {
    playerRig.leftLeg.legPivot.rotation.x *= Math.exp(-10 * dt);
    playerRig.rightLeg.legPivot.rotation.x *= Math.exp(-10 * dt);
    playerRig.leftLeg.shinGroup.rotation.x *= Math.exp(-10 * dt);
    playerRig.rightLeg.shinGroup.rotation.x *= Math.exp(-10 * dt);
  }

  const coverAimLift = mech.crouchFactor * 0.36;
  const leftSwing = mech.leftMeleeSwingTimer > 0 ? Math.sin((1.0 - mech.leftMeleeSwingTimer / 0.34) * Math.PI) * 1.45 : 0;
  const rightSwing = mech.rightMeleeSwingTimer > 0 ? Math.sin((1.0 - mech.rightMeleeSwingTimer / 0.34) * Math.PI) * 1.45 : 0;
  playerRig.leftArmGroup.rotation.x = coverAimLift + mech.leftRecoil * 0.9 + leftSwing;
  playerRig.rightArmGroup.rotation.x = coverAimLift + mech.rightRecoil * 0.9 + rightSwing;

  if (playerRig.leftBladeMat) {
    playerRig.leftBladeMat.opacity = equippedArms.LEFT === 'BL'
      ? (mech.leftMeleeSwingTimer > 0 ? 0.98 : 0.38)
      : 0.0;
  }
  if (playerRig.rightBladeMat) {
    playerRig.rightBladeMat.opacity = equippedArms.RIGHT === 'BL'
      ? (mech.rightMeleeSwingTimer > 0 ? 0.98 : 0.38)
      : 0.0;
  }

  const flameOpacity = isBoosting ? THREE.MathUtils.clamp(0.45 + horizSpeed * 0.02, 0.45, 0.95) : 0.0;
  playerRig.flameMat.opacity += (flameOpacity - playerRig.flameMat.opacity) * (1.0 - Math.exp(-16.0 * dt));
  for (let i = 0; i < playerRig.thrusterFlames.length; i++) {
    const cone = playerRig.thrusterFlames[i];
    const pulse = 0.85 + Math.sin(elapsedSec * 36.0 + i * 1.7) * 0.22;
    cone.scale.set(1.0, isBoosting ? pulse * 1.25 : 0.4, 1.0);
  }
  for (let i = 0; i < playerRig.wingBinders.length; i++) {
    const wb = playerRig.wingBinders[i];
    const targetSpread = wb.baseZ + wb.side * (isBoosting ? -0.24 : 0.0);
    wb.pivot.rotation.z += (targetSpread - wb.pivot.rotation.z) * (1.0 - Math.exp(-10.0 * dt));
  }

  const mechSpeed = Math.hypot(mech.vel.x, mech.vel.y, mech.vel.z);
  const hasHighLoadManeuver =
    mech.state === 'SLIDE' ||
    mech.state === 'MELEE' ||
    mech.state === 'BRAKE' ||
    Math.abs(localVx) > 8.0 ||
    swipeSmooth.lastAngularSpeed > 1.8;
  updateFighterMechTrails(playerRig, playerTrailSet, {
    wingtipActive: mechSpeed > 6.5 && (hasHighLoadManeuver || !mech.isGrounded || isBoosting),
    strakeActive: isBoosting || mech.state === 'SLIDE' || mech.state === 'JUMP' || mechSpeed > 15.0,
    exhaustActive: isBoosting || isRetroThrusting || mechSpeed > 9.0
  });
}

// 武器選択ボタンの長押し判定（ゲージ表示とメニュー展開）
function updateRadialHold(now) {
  if (radialState.holdingButton && !radialState.menuOpen) {
    const holdElapsed = now - radialState.pressStartTime;
    const holdRatio = THREE.MathUtils.clamp(holdElapsed / RADIAL_LONG_TAP_MS, 0, 1);
    if (centerSwapProgress) centerSwapProgress.style.setProperty('--swap-deg', `${(holdRatio * 360).toFixed(1)}deg`);
    if (holdElapsed >= RADIAL_LONG_TAP_MS) {
      if (centerSwapBtn) centerSwapBtn.classList.remove('charging');
      if (centerSwapProgress) centerSwapProgress.style.setProperty('--swap-deg', '360deg');
      const originX = Number.isFinite(radialState.lastPointerX) ? radialState.lastPointerX : null;
      const originY = Number.isFinite(radialState.lastPointerY) ? radialState.lastPointerY : null;
      setRadialMenuOpen(true, originX, originY);
      MechAudio.playUiClick();
    }
  } else if (!radialState.holdingButton && centerSwapProgress && !radialState.menuOpen) {
    centerSwapProgress.style.setProperty('--swap-deg', '0deg');
  }
}

// 120秒モードのタイマーとペナルティ表示を進める。時間切れで終了したら false を返す
function updateGameModeTimer(dt) {
  let timerUiDirty = false;
  if (gameModeState.penaltyFlashTimer > 0) {
    gameModeState.penaltyFlashTimer = Math.max(0, gameModeState.penaltyFlashTimer - dt);
    timerUiDirty = true;
  }
  if (gameModeState.penaltyNoticeTimer > 0) {
    gameModeState.penaltyNoticeTimer = Math.max(0, gameModeState.penaltyNoticeTimer - dt);
    timerUiDirty = true;
  }

  if (gameModeState.mode === 'MODE_120' && gameModeState.screen === 'PLAYING') {
    gameModeState.timerRemaining = Math.max(0, gameModeState.timerRemaining - dt);
    syncMode120TimerHUD();
    if (gameModeState.timerRemaining <= 0) {
      finish120Mode();
      return false;
    }
  } else if (timerUiDirty) {
    syncMode120TimerHUD();
  }
  return true;
}

// 撃破〜リスポーンの管理（武器選択ボタンの無効化、復帰処理）
function updatePlayerRespawn(dt) {
  // 撃破〜リスポーンの間は武器選択ボタンを半透明にする
  if (centerSwapBtn) centerSwapBtn.classList.toggle('destroyed-dim', mech.isDestroyed);
  // 撃破中に武器選択を操作していた場合はメニューを閉じて操作を無効化
  if (mech.isDestroyed && (radialState.menuOpen || radialState.holdingButton)) cancelRadialSwapSession();
  if (mech.isDestroyed) {
    mech.respawnTimer -= dt;
    if (mech.respawnTimer <= 0 && gameModeState.screen === 'PLAYING') {
      const areaCfg = BATTLE_AREAS[currentAreaKey] || BATTLE_AREAS.TEST_ARENA;
      const spawnY = getGroundHeightAt(areaCfg.spawnX, areaCfg.spawnZ);
      mech.isDestroyed = false;
      mech.hp = mech.maxHp;
      syncArmorHudImmediate(1.0);
      mech.boostGauge = 100;
      mech.overheated = false;
      mech.state = 'IDLE';
      mech.boostSource = 'NONE';
      mech.lastSlideSign = 0;
      mech.lastSlideTime = 0;
      mech.airBrakeActive = false;
      mech.airBrakeTimer = 0;
      mech.airBrakeRamp = 0;
      mech.pos.set(areaCfg.spawnX, spawnY, areaCfg.spawnZ);
      mech.vel.set(0, 0, 0);
      mech.isGrounded = true;
      playerRig.root.visible = true;
      showActionFeedback(tx('fb.redeploy_done'), bmCss('emerald-400'));
    }
  }
}

// 長押し・スワイプ確定などの入力判定
function updateLongTapInput(now) {
  if (gameModeState.screen === 'PLAYING' && input.active && input.mode === 'PENDING' && !input.longTapFired) {
    const drift = Math.hypot(input.lastX - input.startX, input.lastY - input.startY);
    const elapsedMs = now - input.startTime;
    if (drift < LONG_TAP_MAX_DRIFT && input.totalTravel <= LONG_TAP_MAX_TRAVEL) {
      if (elapsedMs >= LONG_TAP_DURATION) {
        input.longTapFired = true;
        input.mode = 'LONG_TAP';
        const res = handleLongPressDestination(input.startX, input.startY);
        if (res && res.type) {
          const pt = toCanvasLocal(input.startX, input.startY);
          longTapPulse = { x: pt.x, y: pt.y, type: res.type, life: 0.36, maxLife: 0.36 };
        }
        input.longTapPreview = null;
      }
    } else if ((now - input.lastMoveTime) > SWIPE_STOP_COMMIT_MS) {
      commitSwipeMode(now);
    }
  } else if (gameModeState.screen === 'PLAYING' && input.active && input.mode === 'LONG_TAP' && !mech.isDestroyed && !mech.isGrounded) {
    const drift = Math.hypot(input.lastX - input.startX, input.lastY - input.startY);
    if (drift < LONG_TAP_MAX_DRIFT * 1.5) {
      triggerAirInertiaCancel(input.lastX, input.lastY, false);
    }
  }
}

// 空中逆噴射（エアブレーキ）のタイマーと出力ランプ
function updateAirBrake(dt) {
  if (mech.airBrakeParticleTimer > 0) {
    mech.airBrakeParticleTimer = Math.max(0, mech.airBrakeParticleTimer - dt);
  }
  if (mech.airBrakeTimer > 0) {
    mech.airBrakeTimer = Math.max(0, mech.airBrakeTimer - dt);
    if (mech.airBrakeTimer <= 0 || mech.isGrounded) {
      mech.airBrakeActive = false;
      mech.airBrakeTimer = 0;
    }
  }

  const targetRetroRamp = (mech.airBrakeActive && mech.airBrakeTimer > 0 && !mech.isGrounded) ? 1.0 : 0.0;
  const retroRampRate = targetRetroRamp > mech.airBrakeRamp ? 6.5 : 8.5;
  mech.airBrakeRamp += (targetRetroRamp - mech.airBrakeRamp) * (1.0 - Math.exp(-retroRampRate * dt));
  if (Math.abs(mech.airBrakeRamp - targetRetroRamp) < 0.002) {
    mech.airBrakeRamp = targetRetroRamp;
  }
}

// ブーストゲージの回復とオーバーヒート復帰
function updateBoostGauge(dt) {
  if (mech.overheated) {
    const ohRecov = mech.isGrounded ? 26.0 : 18.0;
    mech.boostGauge = Math.min(100, mech.boostGauge + ohRecov * dt);
    if (mech.boostGauge >= 100) {
      mech.boostGauge = 100;
      mech.overheated = false;
      showActionFeedback(tx('fb.boost_recovered'), bmCss('emerald-400'));
    }
  } else {
    const isThrusting = mech.state === 'BOOST' || mech.state === 'SLIDE' || mech.state === 'MELEE' || mech.airBrakeActive;
    if (!isThrusting) {
      const regen = mech.isGrounded ? (mech.state === 'COVER' ? 36.0 : 28.0) : 10.0;
      mech.boostGauge = Math.min(100, mech.boostGauge + regen * dt);
    }
  }
}

// ブースト・スライドなどの状態の継続時間
function updateActionStateTimer(dt) {
  if (mech.stateTimer > 0) {
    mech.stateTimer = Math.max(0, mech.stateTimer - dt);
    if (mech.stateTimer <= 0 && (mech.state === 'BOOST' || mech.state === 'SLIDE' || mech.state === 'BRAKE' || mech.state === 'MELEE')) {
      mech.state = 'IDLE';
      mech.boostSource = 'NONE';
    }
  }
}

// 自動移動（カバー・ポイント移動）の経路追従と到達判定
function updateAutoMove(dt) {
  if (!mech.isDestroyed && !mech.isGrounded && (mech.state === 'AUTO_MOVE' || mech.routeWaypoints.length > 0)) {
    clearAutoRoute();
    mech.state = 'IDLE';
    mech.boostSource = 'NONE';
  }

  if (!mech.isDestroyed && mech.isGrounded && mech.state === 'AUTO_MOVE' && mech.routeWaypoints.length > 0) {
    const movedSinceCheck = Math.hypot(
      mech.pos.x - mech.autoMoveLastPos.x,
      mech.pos.z - mech.autoMoveLastPos.z
    );
    if (movedSinceCheck > 0.35) {
      mech.autoMoveLastPos.copy(mech.pos);
      mech.autoMoveStuckTimer = 0;
    } else {
      mech.autoMoveStuckTimer += dt;
    }

    const wp = mech.routeWaypoints[0];
    const toWpX = wp.x - mech.pos.x;
    const toWpZ = wp.z - mech.pos.z;
    const distWp = Math.hypot(toWpX, toWpZ);
    const isLast = mech.routeWaypoints.length === 1;

    if (mech.autoMoveStuckTimer > 0.75) {
      const nearCover = Boolean(
        mech.routeTargetObstacle &&
        Math.hypot(mech.pos.x - mech.routeTargetObstacle.x, mech.pos.z - mech.routeTargetObstacle.z) <=
          Math.max(mech.routeTargetObstacle.halfW, mech.routeTargetObstacle.halfD) + MECH_RADIUS + 2.2
      );
      clearAutoRoute();
      mech.state = nearCover ? 'COVER' : 'IDLE';
      mech.boostSource = 'NONE';
    } else if (distWp < (isLast ? 1.05 : 2.15)) {
      mech.routeWaypoints.shift();
      mech.autoMoveStuckTimer = 0;
      mech.autoMoveLastPos.copy(mech.pos);
      if (mech.routeWaypoints.length === 0) {
        const arrivedCover = Boolean(mech.routeTargetObstacle);
        mech.vel.x *= 0.2;
        mech.vel.z *= 0.2;
        mech.state = arrivedCover ? 'COVER' : 'IDLE';
        mech.boostSource = 'NONE';
        routeLine.visible = false;
        targetRing.visible = false;
        if (!arrivedCover) setHighlightedObstacle(null);
        showActionFeedback(
          arrivedCover ? tx('fb.arrived_cover') : tx('fb.arrived_point'),
          arrivedCover ? bmCss('emerald-400') : bmCss('sky-400')
        );
      }
    } else {
      const dirX = toWpX / distWp;
      const dirZ = toWpZ / distWp;
      const targetSpd = Math.min(23.5, Math.max(9.0, distWp * 4.5));
      const accelAlpha = 1.0 - Math.exp(-8.5 * dt);
      mech.vel.x += (dirX * targetSpd - mech.vel.x) * accelAlpha;
      mech.vel.z += (dirZ * targetSpd - mech.vel.z) * accelAlpha;

      if (routeLine.visible) {
        updateRouteLine(mech.pos, mech.routeWaypoints);
      }
    }
  }
}

// 自機の速度・抵抗・サブステップ移動・衝突解決・地面摩擦
function integratePlayerMotion(dt) {
  if (!mech.isDestroyed) {
    const isAirDash = !mech.isGrounded && (mech.state === 'BOOST' || mech.state === 'SLIDE' || mech.state === 'JUMP' || mech.state === 'MELEE');
    let dragRate = 2.4 * tuning.groundDragFactor;
    if (!mech.isGrounded) {
      dragRate = isAirDash ? 0.35 : 0.55;
    } else if (mech.state === 'SLIDE') {
      dragRate = 2.65 * tuning.groundDragFactor;
    } else if (mech.state === 'BOOST' || mech.state === 'MELEE') {
      dragRate = 1.05 * tuning.groundDragFactor;
    } else if (mech.state === 'BRAKE' || mech.state === 'COVER') {
      dragRate = 7.5 * tuning.groundDragFactor;
    } else if (mech.state === 'AUTO_MOVE') {
      dragRate = 0.8;
    }

    const estDisp = Math.hypot(mech.vel.x * dt, mech.vel.y * dt, mech.vel.z * dt);
    const subSteps = Math.min(10, Math.max(1, Math.ceil(estDisp / 0.38)));
    const subDt = dt / subSteps;
    const subDrag = Math.exp(-dragRate * subDt);
    const smoothRetro = mech.airBrakeRamp * mech.airBrakeRamp * (3 - 2 * mech.airBrakeRamp);
    const retroFactor = (!mech.isGrounded && smoothRetro > 0.001)
      ? smoothRetro * getBoostThrustMultiplier()
      : 0;

    for (let step = 0; step < subSteps; step++) {
      mech.vel.x *= subDrag;
      mech.vel.z *= subDrag;
      if (retroFactor > 0) {
        const horizRetro = Math.exp(-2.1 * retroFactor * subDt);
        mech.vel.x *= horizRetro;
        mech.vel.z *= horizRetro;
      }
      if (!mech.isGrounded) {
        mech.vel.y -= GRAVITY * subDt;
      }

      const prevX = mech.pos.x;
      const prevY = mech.pos.y;
      const prevZ = mech.pos.z;

      mech.pos.x += mech.vel.x * subDt;
      mech.pos.z += mech.vel.z * subDt;
      mech.pos.y += mech.vel.y * subDt;

      resolvePlayerSubstepCollision(prevX, prevY, prevZ, subDt);
    }

    let playerFrictionStateBonus = 1.0;
    if (mech.state === 'BRAKE') playerFrictionStateBonus = 1.85;
    else if (mech.state === 'SLIDE') playerFrictionStateBonus = 1.38;
    else if (mech.state === 'COVER') playerFrictionStateBonus = 1.42;
    else if (mech.state === 'BOOST' || mech.state === 'MELEE') playerFrictionStateBonus = 1.15;

    emitMechGroundFriction(
      mech,
      mech.pos,
      mech.vel,
      mech.yaw,
      mech.isGrounded,
      tuning.groundDragFactor,
      playerFrictionStateBonus,
      mech.landingImpactVy,
      dt
    );
    mech.landingImpactVy = 0;
  } else {
    mech.prevVelX = 0;
    mech.prevVelZ = 0;
    mech.landingImpactVy = 0;
  }
}

// 座標や速度が NaN/Infinity になったときの復旧
function recoverInvalidPlayerState() {
  if (
    !Number.isFinite(mech.pos.x) || !Number.isFinite(mech.pos.y) || !Number.isFinite(mech.pos.z) ||
    !Number.isFinite(mech.vel.x) || !Number.isFinite(mech.vel.y) || !Number.isFinite(mech.vel.z) ||
    !Number.isFinite(mech.yaw) || !Number.isFinite(mech.pitch)
  ) {
    const areaCfg = BATTLE_AREAS[currentAreaKey] || BATTLE_AREAS.TEST_ARENA;
    mech.pos.set(areaCfg.spawnX, getGroundHeightAt(areaCfg.spawnX, areaCfg.spawnZ), areaCfg.spawnZ);
    mech.vel.set(0, 0, 0);
    mech.yaw = 0;
    mech.pitch = DEFAULT_FREE_PITCH;
    mech.isGrounded = true;
    springCam.initialized = false;
  }
}

// 射程リング・グロー・三角マーカーの更新と、平行光源の追従
function updateRangeVisuals(dt, elapsedSec) {
  rangeVisGroup.visible = rangeVisEnabled && !mech.isDestroyed;
  rangeVisGroup.position.set(mech.pos.x, mech.pos.y + RANGE_RING_MID_Y, mech.pos.z);
  if (rangeVisGroup.visible) {
    if (RANGE_GLOW_ENABLED) {
      // 緩やかなサイン波で半減したピーク透明度(0.50)とベース透明度(0.17)を往復させる
      const glowWave = 0.5 - 0.5 * Math.cos(elapsedSec * Math.PI * 1.4);
      const glowOpacity = THREE.MathUtils.lerp(RANGE_GLOW_BASE_OPACITY, RANGE_GLOW_PEAK_OPACITY, glowWave);
      if (leftOuterGlow && leftOuterGlow.mat) leftOuterGlow.mat.opacity = glowOpacity;
      if (leftInnerGlow && leftInnerGlow.mat) leftInnerGlow.mat.opacity = glowOpacity;
      if (rightOuterGlow && rightOuterGlow.mat) rightOuterGlow.mat.opacity = glowOpacity;
      if (rightInnerGlow && rightInnerGlow.mat) rightInnerGlow.mat.opacity = glowOpacity;
    } else {
      if (leftOuterGlow && leftOuterGlow.mesh) leftOuterGlow.mesh.visible = false;
      if (leftInnerGlow && leftInnerGlow.mesh) leftInnerGlow.mesh.visible = false;
      if (rightOuterGlow && rightOuterGlow.mesh) rightOuterGlow.mesh.visible = false;
      if (rightInnerGlow && rightInnerGlow.mesh) rightInnerGlow.mesh.visible = false;
    }

    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    camDir.y = 0;
    if (camDir.lengthSq() < 1e-6) {
      camDir.set(-Math.sin(mech.yaw), 0, -Math.cos(mech.yaw));
    } else {
      camDir.normalize();
    }
    const wL = WEAPONS[equippedArms.LEFT];
    const wR = WEAPONS[equippedArms.RIGHT];
    updateRangeGlowBand(leftOuterGlow, wL.maxRange, wL.color, true);
    updateRangeGlowBand(leftInnerGlow, wL.minRange, wL.color, wL.minRange > 0.5);
    updateRangeGlowBand(rightOuterGlow, wR.maxRange, wR.color, true);
    updateRangeGlowBand(rightInnerGlow, wR.minRange, wR.color, wR.minRange > 0.5);
    updateRangeTrianglePlacement(leftOuterTri, wL.maxRange, 'MAX', camDir);
    updateRangeTrianglePlacement(leftInnerTri, wL.minRange, 'MIN', camDir);
    updateRangeTrianglePlacement(rightOuterTri, wR.maxRange, 'MAX', camDir);
    updateRangeTrianglePlacement(rightInnerTri, wR.minRange, 'MIN', camDir);

    updateRangePulseRing(leftOuterPulse, wL.maxRange, wL.color, true, elapsedSec, 0.0);
    updateRangePulseRing(leftInnerPulse, wL.minRange, wL.color, wL.minRange > 0.5, elapsedSec, 0.35);
    updateRangePulseRing(rightOuterPulse, wR.maxRange, wR.color, true, elapsedSec, 0.18);
    updateRangePulseRing(rightInnerPulse, wR.minRange, wR.color, wR.minRange > 0.5, elapsedSec, 0.53);
  }
  updateRangeSwapPulses(dt);
  dirLight.position.set(mech.pos.x + 35, mech.pos.y + 68, mech.pos.z + 25);
  dirLight.target.position.copy(mech.pos);
  dirLight.target.updateMatrixWorld();
}

// スワイプ入力の反映と、入力が無いときのピッチ自動復帰
function updateAimAutoLevel(dt) {
  applySmoothSwipe(dt);
  if (
    !lockSystem.lockedTarget &&
    !input.active &&
    Math.abs(swipeSmooth.pendingPitch) < 1e-4 &&
    Math.abs(swipeSmooth.pendingYaw) < 1e-4
  ) {
    autoLevelIdleTimer += dt;
    if (autoLevelIdleTimer > 1.2) {
      mech.pitch += (DEFAULT_FREE_PITCH - mech.pitch) * (1.0 - Math.exp(-2.6 * dt));
    }
  } else {
    autoLevelIdleTimer = 0;
  }
}

// 画面レイアウト（持ち手・縦横）に応じたカメラ設定の補間。ビューポートサイズを返す
function updateCameraLayout(dt) {
  const vpNow = getViewportSize();
  const targetLayout = getTargetHandedLayout(vpNow.w, vpNow.h);
  layoutState.isLandscape = targetLayout.isLandscape;
  layoutState.targetReticleFracX = targetLayout.reticleFracX;

  if (!springCam.initialized) {
    springCam.initialized = true;
    springCam.currentShoulder = targetLayout.shoulder;
    springCam.lookLateralFactor = targetLayout.lookLateralFactor;
    springCam.camDistScale = targetLayout.camDistScale;
    springCam.camHeightBase = targetLayout.camHeight;
    layoutState.currentReticleFracX = targetLayout.reticleFracX;
    applyCameraReticleViewOffset(vpNow.w, vpNow.h);
    springCam.prevMechPos.copy(mech.pos);
    springCam.localLag.set(0, 0, 0);
    springCam.vel.set(0, 0, 0);
    const initFrame = computeCameraFrame(mech.yaw, mech.pitch, springCam.currentShoulder, springCam.coverLockDolly);
    camera.position.copy(initFrame.baseCam);
    camera.lookAt(initFrame.freeLook);
    springCam.smoothedViewDir.copy(initFrame.freeLook).sub(initFrame.baseCam).normalize();
  } else {
    const layoutBlend = 1.0 - Math.exp(-7.5 * dt);
    springCam.currentShoulder += (targetLayout.shoulder - springCam.currentShoulder) * layoutBlend;
    springCam.lookLateralFactor += (targetLayout.lookLateralFactor - springCam.lookLateralFactor) * layoutBlend;
    springCam.camDistScale += (targetLayout.camDistScale - springCam.camDistScale) * layoutBlend;
    springCam.camHeightBase += (targetLayout.camHeight - springCam.camHeightBase) * layoutBlend;
    const prevReticleX = layoutState.currentReticleFracX;
    layoutState.currentReticleFracX += (targetLayout.reticleFracX - layoutState.currentReticleFracX) * layoutBlend;
    if (Math.abs(layoutState.currentReticleFracX - targetLayout.reticleFracX) < 0.0002) {
      layoutState.currentReticleFracX = targetLayout.reticleFracX;
    }
    if (Math.abs(layoutState.currentReticleFracX - prevReticleX) > 1e-5) {
      if (radialState.menuOpen) {
        positionRadialNodesAroundCenter();
      }
    }
  }
  return vpNow;
}

// 追従カメラ（ばね・遮蔽・ロックオン視点・FOV）の更新
function updateChaseCamera(dt) {
  const localVx = mech.vel.x * Math.cos(mech.yaw) + mech.vel.z * -Math.sin(mech.yaw);
  const localVz = mech.vel.x * -Math.sin(mech.yaw) + mech.vel.z * -Math.cos(mech.yaw);

  const isOrbitLocked = Boolean(lockSystem.lockedTarget && lockSystem.lockedTarget.alive && orbitLockCamEnabled);
  const targetCoverDolly = (mech.state === 'COVER' && Boolean(lockSystem.lockedTarget && lockSystem.lockedTarget.alive)) ? 1.0 : 0.0;
  springCam.coverLockDolly += (targetCoverDolly - springCam.coverLockDolly) * (1.0 - Math.exp(-7.5 * dt));
  const vpNow = updateCameraLayout(dt);

  const isFlickSlide = mech.state === 'SLIDE' && mech.boostSource === 'FLICK';
  const targetLag = new THREE.Vector3(
    localVx * (isFlickSlide ? 0.018 : 0.068),
    mech.vel.y * 0.055,
    localVz * 0.115
  );
  const camStiffness = isFlickSlide ? Math.max(tuning.springStiffness, 56.0) : tuning.springStiffness;
  const camDamping = isFlickSlide ? 1.12 : 0.92;
  stepSpringVector(springCam.localLag, springCam.vel, targetLag, camStiffness, camDamping, dt);

  if (unlockDampTimer > 0) {
    unlockDampTimer = Math.max(0, unlockDampTimer - dt);
  }
  springCam.unlockOffset.multiplyScalar(Math.exp(-8.5 * dt));
  if (springCam.unlockOffset.lengthSq() < 1e-5) {
    springCam.unlockOffset.set(0, 0, 0);
  }

  const frame = computeCameraFrame(mech.yaw, mech.pitch, springCam.currentShoulder, springCam.coverLockDolly);
  const appliedLagZ = getAppliedAxialLag(springCam.localLag.z);
  const appliedLagX = softLimit(springCam.localLag.x, 2.4);
  const appliedLagY = softLimit(springCam.localLag.y, 1.5);
  const lateralWorldLag = frame.right.clone()
    .multiplyScalar(-appliedLagX)
    .add(new THREE.Vector3(0, -appliedLagY, 0));

  const freeViewDir = frame.freeLook.clone().sub(frame.baseCam).normalize();
  const camPos = frame.baseCam.clone()
    .add(lateralWorldLag)
    .addScaledVector(freeViewDir, -appliedLagZ)
    .add(springCam.unlockOffset);
  let camGroundMinY = Math.max(
    getFootprintGroundHeightAt(camPos.x, camPos.z, 0.55) + 0.85,
    getGroundHeightAt((camPos.x + mech.pos.x) * 0.5, (camPos.z + mech.pos.z) * 0.5) + 0.55
  );
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (
      mech.pos.y >= obs.topY - 0.35 &&
      camPos.x >= obs.x - obs.halfW - 0.3 &&
      camPos.x <= obs.x + obs.halfW + 0.3 &&
      camPos.z >= obs.z - obs.halfD - 0.3 &&
      camPos.z <= obs.z + obs.halfD + 0.3
    ) {
      camGroundMinY = Math.max(camGroundMinY, obs.topY + 0.85);
    }
  }
  if (camPos.y < camGroundMinY) {
    camPos.y = camGroundMinY;
  }

  let lookTarget;
  if (isOrbitLocked) {
    springCam.lockEngageTimer += dt;
    const targetCore = getEnemyCoreCenter(lockSystem.lockedTarget);
    const desiredDir = targetCore.clone().sub(camPos).normalize();
    if (!springCam.wasOrbitLocked) {
      camera.getWorldDirection(springCam.smoothedViewDir);
      if (springCam.smoothedViewDir.lengthSq() < 1e-6) {
        springCam.smoothedViewDir.copy(freeViewDir);
      } else {
        springCam.smoothedViewDir.normalize();
      }
      springCam.lockViewVel.set(0, 0, 0);
      springCam.wasOrbitLocked = true;
    }
    const rampT = THREE.MathUtils.clamp(springCam.lockEngageTimer / LOCK_ACQUIRE_SNAP_DURATION, 0, 1);
    const viewStiffness = 220.0 + 480.0 * (rampT * rampT * (3 - 2 * rampT));
    stepSphericalViewSpring(springCam.smoothedViewDir, springCam.lockViewVel, desiredDir, viewStiffness, 1.0, dt);
    lookTarget = camPos.clone().addScaledVector(springCam.smoothedViewDir, 24.0);
  } else {
    springCam.wasOrbitLocked = false;
    lookTarget = frame.freeLook.clone().add(springCam.unlockOffset);
    springCam.smoothedViewDir.copy(lookTarget).sub(camPos).normalize();
  }

  camera.position.copy(camPos);
  camera.lookAt(lookTarget);
  updateCameraOcclusion(dt);

  // 横画面では既に水平視野が広いため、ダッシュ時のFOV拡大量を抑えて広角歪み（縦画面とのパース差）を防ぐ
  const fovDashScale = layoutState.isLandscape ? 0.54 : 1.0;
  const fovBoost = (localVz >= 0
    ? Math.min(11.5, localVz * 0.34)
    : Math.min(7.5, Math.abs(localVz) * 0.22)) * fovDashScale;
  const lateralFovBoost = Math.min(4.0, Math.abs(localVx) * 0.12) * fovDashScale;
  mech.fovTarget = currentBaseFov + fovBoost + lateralFovBoost;
  camera.fov += (mech.fovTarget - camera.fov) * (1.0 - Math.exp(-8.5 * dt));
  applyCameraReticleViewOffset(vpNow.w, vpNow.h);
}

// 速度・状態バッジ・装甲ゲージの表示更新
function updateStatusHud(dt) {
  updateCommsHud(dt);
  const speedKmh = Math.round(Math.hypot(mech.vel.x, mech.vel.z) * 3.6);
  speedVal.textContent = `${speedKmh}`;
  const displayState = mech.airBrakeActive && !mech.isGrounded ? 'BRAKE' : mech.state;
  stateBadge.textContent = mech.isDestroyed ? tx('hud.destroyed') : displayState;
  stateBadge.className = 'state-badge';
  if (mech.state === 'BOOST' || mech.state === 'JUMP') stateBadge.classList.add('boost');
  else if (mech.state === 'SLIDE') stateBadge.classList.add('slide');
  else if (mech.state === 'COVER' || mech.state === 'AUTO_MOVE') stateBadge.classList.add('cover');
  else if (mech.state === 'BRAKE' || mech.airBrakeActive || mech.isDestroyed) stateBadge.classList.add('brake');
  else if (mech.state === 'MELEE') stateBadge.classList.add('melee');

  updateArmorArcHUD(mech.hp / mech.maxHp, dt);
}

function updateSimulation(dt, elapsedSec) {
  const now = performance.now();

  updateRadialHold(now);
  if (!updateGameModeTimer(dt)) return;
  updatePlayerRespawn(dt);
  updateLongTapInput(now);
  updateAirBrake(dt);
  updateBoostGauge(dt);
  updateActionStateTimer(dt);
  updateAutoMove(dt);
  integratePlayerMotion(dt);
  recoverInvalidPlayerState();
  updateRangeVisuals(dt, elapsedSec);
  updateAimAutoLevel(dt);

  updateLockOnAndOrbitCamera(dt);
  updateEnemies(dt, elapsedSec);
  updateGrenades(dt);
  updateProjectiles(dt);
  updateParticlesAndEffects(dt);
  updateMechRig(dt, elapsedSec);
  updateVaporTrails(dt, camera.position);

  updateChaseCamera(dt);
  updateStatusHud(dt);
}
