// ============================================================================
// 14-simulation.js
// 機体リグ更新と物理シミュレーション本体
// 主な定義: playerTrailSet, updateMechRig, updateLocalInput, simulateMech, updateSimulation（固定ステップの各段階は update*/integrate*/recover* に分割）
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const playerTrailSet = createFighterMechTrailSet(true);

function updateMechRig(dt, elapsedSec) {
  if (!playerRig || mech.isDestroyed) return;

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

  const isRetroThrusting = mech.airBrakeActive && mech.airBrakeTimer > 0;
  const isBoosting = mech.state === 'BOOST' || mech.state === 'SLIDE' || mech.state === 'JUMP' || mech.state === 'MELEE' || isRetroThrusting || horizSpeed > 14.0;
  const hoverBob = isBoosting ? Math.sin(elapsedSec * 14.0) * 0.03 : 0;
  playerRig.pelvisGroup.position.y = 0.84 + hoverBob;
  applyStableBurstAnchorPose(playerRig, mech.stableAnchor);

  const targetPitchLean = THREE.MathUtils.clamp(-localVz * 0.011, -0.26, 0.22);
  const rollScale = mech.state === 'SLIDE' ? (0.0045 + 0.0095 * mech.slideBlendFactor) : 0.014;
  const targetRollLean = THREE.MathUtils.clamp(-localVx * rollScale, -0.24, 0.24);
  const torsoSmoothRate = mech.state === 'SLIDE' ? (7.0 + 7.0 * mech.slideBlendFactor) : 12.0;
  playerRig.torsoPivot.rotation.x += (targetPitchLean - playerRig.torsoPivot.rotation.x) * (1.0 - Math.exp(-12.0 * dt));
  playerRig.torsoPivot.rotation.z += (targetRollLean - playerRig.torsoPivot.rotation.z) * (1.0 - Math.exp(-torsoSmoothRate * dt));

  if (!mech.isGrounded || isBoosting) {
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

  const leftSwing = mech.leftMeleeSwingTimer > 0 ? Math.sin((1.0 - mech.leftMeleeSwingTimer / 0.34) * Math.PI) * 1.45 : 0;
  const rightSwing = mech.rightMeleeSwingTimer > 0 ? Math.sin((1.0 - mech.rightMeleeSwingTimer / 0.34) * Math.PI) * 1.45 : 0;
  playerRig.leftArmGroup.rotation.x = mech.leftRecoil * 0.9 + leftSwing;
  playerRig.rightArmGroup.rotation.x = mech.rightRecoil * 0.9 + rightSwing;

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
function updatePlayerRespawn(dt, m = mech) {
  // 撃破〜リスポーンの間は武器選択ボタンを半透明にする
  if (m.isLocal) {
    if (centerSwapBtn) centerSwapBtn.classList.toggle('destroyed-dim', m.isDestroyed);
    // 撃破中に武器選択を操作していた場合はメニューを閉じて操作を無効化
    if (m.isDestroyed && (radialState.menuOpen || radialState.holdingButton)) cancelRadialSwapSession();
  }
  if (m.isDestroyed) {
    m.respawnTimer -= dt;
    if (m.respawnTimer <= 0 && !(m.wreckTimer > 0) && gameModeState.screen === 'PLAYING') {
      const areaCfg = BATTLE_AREAS[currentAreaKey] || BATTLE_AREAS.TEST_ARENA;
      // 再出撃は高度 RESPAWN_DROP_HEIGHT からの自由落下。高度 DROP_CONTROL_HEIGHT 以下で操作できるようになる
      const spawnY = getGroundHeightAt(areaCfg.spawnX, areaCfg.spawnZ) + RESPAWN_DROP_HEIGHT;
      m.isDestroyed = false;
      m.hp = m.maxHp;
      if (m.isLocal) syncArmorHudImmediate(1.0);
      m.boostGauge = 100;
      m.overheated = false;
      m.state = 'IDLE';
      m.boostSource = 'NONE';
      m.lastSlideSign = 0;
      m.lastSlideTime = 0;
      m.airBrakeActive = false;
      m.airBrakeTimer = 0;
      m.airBrakeRamp = 0;
      m.stableBurst.phase = 'NONE';   // 安定射撃モードも解除（アンカーは引き込んだ状態から）
      m.stableBurst.timer = 0;
      m.stableBurst.still = 0;
      m.stableAnchor = 0;
      m.retroHoldTick = -1e9;
      m.pos.set(areaCfg.spawnX, spawnY, areaCfg.spawnZ);
      m.vel.set(0, 0, 0);
      m.isGrounded = false;
      m.dropLocked = true;
      m.commands.length = 0;
      const rig = getMechRig(m);
      if (rig) rig.root.visible = true;
      if (m.isLocal) showActionFeedback(tx('fb.redeploy_done'), bmCss('emerald-400'));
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
  } else if (gameModeState.screen === 'PLAYING' && input.active && input.mode === 'LONG_TAP' && !mech.isDestroyed) {
    const drift = Math.hypot(input.lastX - input.startX, input.lastY - input.startY);
    // 安定射撃モード中は指を動かして視点を回すので、指が動いても長押しは続いている扱い
    if (drift < LONG_TAP_MAX_DRIFT * 1.5 || isStableBurstEngaged(mech)) {
      triggerRetroThrust(input.lastX, input.lastY, false);
    }
  }
}

// 逆噴射ブレーキ（地上・空中）のタイマーと出力ランプ
function updateAirBrake(dt, m = mech) {
  if (m.airBrakeParticleTimer > 0) {
    m.airBrakeParticleTimer = Math.max(0, m.airBrakeParticleTimer - dt);
  }
  if (m.airBrakeTimer > 0) {
    m.airBrakeTimer = Math.max(0, m.airBrakeTimer - dt);
    if (m.airBrakeTimer <= 0) {
      m.airBrakeActive = false;
      m.airBrakeTimer = 0;
    }
  }

  const targetRetroRamp = (m.airBrakeActive && m.airBrakeTimer > 0) ? 1.0 : 0.0;
  const retroRampRate = targetRetroRamp > m.airBrakeRamp ? 6.5 : 8.5;
  m.airBrakeRamp += (targetRetroRamp - m.airBrakeRamp) * (1.0 - Math.exp(-retroRampRate * dt));
  if (Math.abs(m.airBrakeRamp - targetRetroRamp) < 0.002) {
    m.airBrakeRamp = targetRetroRamp;
  }
}

// ブーストゲージの回復とオーバーヒート復帰
function updateBoostGauge(dt, m = mech) {
  if (m.overheated) {
    const ohRecov = m.isGrounded ? 26.0 : 18.0;
    m.boostGauge = Math.min(100, m.boostGauge + ohRecov * dt);
    if (m.boostGauge >= 100) {
      m.boostGauge = 100;
      m.overheated = false;
      if (m.isLocal) showActionFeedback(tx('fb.boost_recovered'), bmCss('emerald-400'));
    }
  } else {
    const isThrusting = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'MELEE' || m.airBrakeActive;
    if (!isThrusting) {
      const regen = m.isGrounded ? 28.0 : 10.0;
      m.boostGauge = Math.min(100, m.boostGauge + regen * dt);
    }
  }
}

// ---- 安定射撃モード（Stable Burst Mode）---------------------------------------------------
// 地上で慣性がほぼ無くなったあとも長押し（逆噴射）を続けると、踵から地面にアンカーを打ち込んで踏ん張る。
//   入る条件: 接地・長押しが続いている・水平速度 STABLE_BURST_ENTER_SPEED 未満が STABLE_BURST_SETTLE_TIME 続いた
//             （ブースト・スライド・ジャンプ・近接攻撃の最中や、再出撃の降下中は入らない）
//   打ち込み（DEPLOYING, STABLE_BURST_DEPLOY_TIME 秒）→ 固定（ANCHORED）
//   打ち込み中から: 逆噴射は止まる（ブーストゲージが回復する）・地面の抵抗が非常に大きくなる・
//                   被弾や爆風で押される勢い ×STABLE_BURST_KNOCK_MUL・自分の射撃の反動 ×STABLE_BURST_RECOIL_MUL・
//                   爆風の上向きの勢い ×STABLE_BURST_LIFT_MUL（STABLE_BURST_LIFT_HOLD_MAX 以下ならアンカーが持ちこたえて浮かない）
//   固定（ANCHORED）のあいだ: 照準時間（＜◇＞の照準合わせ）が半分（減る速さ ×STABLE_BURST_AIM_SPEED_MUL）、
//                             弾のばらつき ×STABLE_BURST_SPREAD_MUL
//   続く: 一度入れば、指を離しても続く（入るときだけ長押しが要る）
//   抜ける: タップやフリック（execTap / execFlick）・浮いた（爆風でアンカーごと吹き飛んだ）・撃破・再出撃・試合開始
const STABLE_BURST_ENTER_SPEED = 1.2;        // m/秒
const STABLE_BURST_SETTLE_TIME = 0.12;       // 秒
const STABLE_BURST_DEPLOY_TIME = 0.28;       // 秒
const STABLE_BURST_HOLD_GRACE = 0.12;        // 秒（長押しコマンドは描画フレームごとに来るので、フレームが遅れても途切れないよう少し待つ）
const STABLE_BURST_GROUND_DRAG = 14.0;       // 地面の抵抗（/秒。通常は 2.4 前後）
const STABLE_BURST_KNOCK_MUL = 0.25;
const STABLE_BURST_RECOIL_MUL = 0.2;
const STABLE_BURST_LIFT_MUL = 0.35;
const STABLE_BURST_LIFT_HOLD_MAX = 3.0;      // m/秒
const STABLE_BURST_AIM_SPEED_MUL = 2.0;
const STABLE_BURST_SPREAD_MUL = 0.5;
const STABLE_ANCHOR_RETRACT_RATE = 5.0; // アンカーの引き抜き（見た目。/秒）

function isStableBurstEngaged(m) { return m.stableBurst.phase !== 'NONE'; }
function isStableBurstAnchored(m) { return m.stableBurst.phase === 'ANCHORED'; }
function getStableBurstAimSpeedMul(m) { return isStableBurstAnchored(m) ? STABLE_BURST_AIM_SPEED_MUL : 1.0; }
function getStableBurstSpreadMul(m) { return isStableBurstAnchored(m) ? STABLE_BURST_SPREAD_MUL : 1.0; }

// 踵（アンカー）の位置（ワールド座標）。打ち込みの火花の位置に使う
function getStableBurstHeelPoints(m) {
  const pts = [];
  const c = Math.cos(m.yaw);
  const sn = Math.sin(m.yaw);
  for (const side of [-1, 1]) {
    const lx = side * 0.33;
    const lz = 0.16;
    pts.push(new THREE.Vector3(m.pos.x + lx * c + lz * sn, m.pos.y + 0.03, m.pos.z - lx * sn + lz * c));
  }
  return pts;
}

function enterStableBurstMode(m) {
  m.stableBurst.phase = 'DEPLOYING';
  m.stableBurst.timer = 0;
  m.airBrakeActive = false;
  m.airBrakeTimer = 0;
  const heels = getStableBurstHeelPoints(m);
  for (const h of heels) spawnParticles(h, new THREE.Vector3(0, 1.2, 0), bmHex('amber-400'), 5, 2.4);
  if (m.isLocal) {
    MechAudio.playAnchor();
    triggerHaptic(18);
    kickSpringCamera(0, -0.7, 0);
  }
}

// reason: 'RELEASE'（指を離した・動き出した）/ 'TORN'（爆風でアンカーごと吹き飛ばされた）
function exitStableBurstMode(m, reason = 'RELEASE') {
  if (m.stableBurst.phase === 'NONE') return;
  const wasAnchored = m.stableBurst.phase === 'ANCHORED';
  m.stableBurst.phase = 'NONE';
  m.stableBurst.timer = 0;
  m.stableBurst.still = 0;
  if (m.isLocal && reason === 'TORN') showActionFeedback(tx('fb.stable_torn'), bmCss('red-400'));
  else if (m.isLocal && wasAnchored && !m.isDestroyed) showActionFeedback(tx('fb.stable_release'), bmCss('slate-300'));
}

function updateStableBurstMode(dt, m = mech) {
  const t = m.stableBurst;
  const holding = (simTick - m.retroHoldTick) * SIM_DT <= STABLE_BURST_HOLD_GRACE;
  const busy = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.state === 'MELEE';
  // 固定を続けられる状態（指を離していても続く。抜けるのはタップ・フリックなど）
  const canStay = m.isGrounded && !m.isDestroyed && !m.dropLocked && !busy;
  const horiz = Math.hypot(m.vel.x, m.vel.z);

  if (t.phase === 'NONE') {
    // 入るときだけ、長押しが続いていることが要る
    if (holding && canStay && horiz < STABLE_BURST_ENTER_SPEED) {
      t.still += dt;
      if (t.still >= STABLE_BURST_SETTLE_TIME) enterStableBurstMode(m);
    } else {
      t.still = 0;
    }
  } else if (!canStay) {
    exitStableBurstMode(m);
  } else {
    t.timer += dt;
    if (t.phase === 'DEPLOYING' && t.timer >= STABLE_BURST_DEPLOY_TIME) {
      t.phase = 'ANCHORED';
      if (m.isLocal) showActionFeedback(tx('fb.stable_mode'), bmCss('amber-400'));
    }
  }

  // アンカーの伸び（見た目）: 打ち込み中は時間どおりに伸び、抜けると素早く引き込む
  if (t.phase === 'DEPLOYING') m.stableAnchor = Math.min(1, t.timer / STABLE_BURST_DEPLOY_TIME);
  else if (t.phase === 'ANCHORED') m.stableAnchor = 1;
  else m.stableAnchor = Math.max(0, m.stableAnchor - STABLE_ANCHOR_RETRACT_RATE * dt);
}

// ブースト・スライドなどの状態の継続時間
function updateActionStateTimer(dt, m = mech) {
  // 念のため: 接地しているのにジャンプ状態が残っていたら終える（着地の経路の取りこぼし対策）
  if (m.state === 'JUMP' && m.isGrounded && m.vel.y <= 0 && !(m.stateTimer > 0.45)) endJumpOnLanding(m);
  if (m.stateTimer > 0) {
    m.stateTimer = Math.max(0, m.stateTimer - dt);
    if (m.stateTimer <= 0 && (m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'BRAKE' || m.state === 'MELEE')) {
      m.state = 'IDLE';
      m.boostSource = 'NONE';
    }
  }
}

// 逆噴射ブレーキの効き（水平速度の減衰率 /秒。地上・空中共通。通常の抵抗に上乗せされる）
const RETRO_BRAKE_RATE = 2.1;

// 自機の速度・抵抗・サブステップ移動・衝突解決・地面摩擦
// 撃破後の残骸（爆発まで）も、重力・抵抗・衝突だけは働く（空中で撃破されれば落ちる）
function integratePlayerMotion(dt, m = mech) {
  if (!m.isDestroyed || m.wreckTimer > 0) {
    const isAirDash = !m.isGrounded && (m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.state === 'MELEE');
    let dragRate = 2.4 * tuning.groundDragFactor;
    if (!m.isGrounded) {
      dragRate = isAirDash ? 0.35 : 0.55;
    } else if (m.state === 'SLIDE') {
      dragRate = 2.65 * tuning.groundDragFactor;
    } else if (m.state === 'BOOST' || m.state === 'MELEE') {
      dragRate = 1.05 * tuning.groundDragFactor;
    } else if (m.state === 'BRAKE') {
      dragRate = 7.5 * tuning.groundDragFactor;

    }

    // 安定射撃モード: アンカーで地面に踏ん張る
    if (m.isGrounded && isStableBurstEngaged(m)) dragRate = STABLE_BURST_GROUND_DRAG;
    // 撃破後の残骸は抵抗を小さくし、とどめの攻撃で受けた勢いを爆発まで保つ
    if (m.isDestroyed) dragRate = m.isGrounded ? WRECK_GROUND_DRAG : WRECK_AIR_DRAG;

    const estDisp = Math.hypot(m.vel.x * dt, m.vel.y * dt, m.vel.z * dt);
    const subSteps = Math.min(10, Math.max(1, Math.ceil(estDisp / 0.38)));
    const subDt = dt / subSteps;
    const subDrag = Math.exp(-dragRate * subDt);
    const smoothRetro = m.airBrakeRamp * m.airBrakeRamp * (3 - 2 * m.airBrakeRamp);
    const retroFactor = smoothRetro > 0.001
      ? smoothRetro * getBoostThrustMultiplier(m)
      : 0;

    for (let step = 0; step < subSteps; step++) {
      m.vel.x *= subDrag;
      m.vel.z *= subDrag;
      if (retroFactor > 0) {
        const horizRetro = Math.exp(-RETRO_BRAKE_RATE * retroFactor * subDt);
        m.vel.x *= horizRetro;
        m.vel.z *= horizRetro;
      }
      if (!m.isGrounded) {
        m.vel.y -= GRAVITY * subDt;
      }

      const prevX = m.pos.x;
      const prevY = m.pos.y;
      const prevZ = m.pos.z;

      m.pos.x += m.vel.x * subDt;
      m.pos.z += m.vel.z * subDt;
      m.pos.y += m.vel.y * subDt;

      resolvePlayerSubstepCollision(prevX, prevY, prevZ, subDt, m);
    }

    let playerFrictionStateBonus = 1.0;
    if (m.state === 'BRAKE') playerFrictionStateBonus = 1.85;
    else if (m.state === 'SLIDE') playerFrictionStateBonus = 1.38;
    else if (m.state === 'BOOST' || m.state === 'MELEE') playerFrictionStateBonus = 1.15;

    emitMechGroundFriction(
      m,
      m.pos,
      m.vel,
      m.yaw,
      m.isGrounded,
      tuning.groundDragFactor,
      playerFrictionStateBonus,
      m.landingImpactVy,
      dt
    );
    m.landingImpactVy = 0;
  } else {
    m.prevVelX = 0;
    m.prevVelZ = 0;
    m.landingImpactVy = 0;
  }
}

// 座標や速度が NaN/Infinity になったときの復旧
function recoverInvalidPlayerState(m = mech) {
  if (
    !Number.isFinite(m.pos.x) || !Number.isFinite(m.pos.y) || !Number.isFinite(m.pos.z) ||
    !Number.isFinite(m.vel.x) || !Number.isFinite(m.vel.y) || !Number.isFinite(m.vel.z) ||
    !Number.isFinite(m.yaw) || !Number.isFinite(m.pitch)
  ) {
    const areaCfg = BATTLE_AREAS[currentAreaKey] || BATTLE_AREAS.TEST_ARENA;
    m.pos.set(areaCfg.spawnX, getGroundHeightAt(areaCfg.spawnX, areaCfg.spawnZ), areaCfg.spawnZ);
    m.vel.set(0, 0, 0);
    m.yaw = 0;
    m.pitch = DEFAULT_FREE_PITCH;
    m.isGrounded = true;
    if (m.isLocal) springCam.initialized = false;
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

// 入力が無いときのピッチ自動復帰（自機のみ）
// 照準の回転そのもの（applySmoothSwipe）は simulateMech で機体ごとに行う
function updateAimAutoLevel(dt) {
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
    const initFrame = computeCameraFrame(mech.yaw, mech.pitch, springCam.currentShoulder);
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
  const vpNow = updateCameraLayout(dt);
  // 安定射撃モードの肩越しズーム（09-player-camera.js）
  const zoomTarget = isStableBurstAiming() ? 1 : 0;
  springCam.stableZoom += (zoomTarget - springCam.stableZoom) * (1.0 - Math.exp(-STABLE_ZOOM_RATE * dt));
  if (Math.abs(springCam.stableZoom - zoomTarget) < 0.002) springCam.stableZoom = zoomTarget;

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

  const frame = computeCameraFrame(mech.yaw, mech.pitch, springCam.currentShoulder);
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
  mech.fovTarget = (currentBaseFov + fovBoost + lateralFovBoost) * (1 - STABLE_ZOOM_FOV * springCam.stableZoom);
  camera.fov += (mech.fovTarget - camera.fov) * (1.0 - Math.exp(-8.5 * dt));
  applyCameraReticleViewOffset(vpNow.w, vpNow.h);
}

// 速度・状態バッジ・装甲ゲージの表示更新
function updateStatusHud(dt) {
  updateCommsHud(dt);
  const speedKmh = Math.round(Math.hypot(mech.vel.x, mech.vel.z) * 3.6);
  speedVal.textContent = `${speedKmh}`;
  const stable = isStableBurstEngaged(mech);
  const displayState = stable ? 'STABLE' : (mech.airBrakeActive ? 'BRAKE' : mech.state);
  stateBadge.textContent = mech.isDestroyed ? tx('hud.destroyed') : displayState;
  stateBadge.className = 'state-badge';
  if (stable && !mech.isDestroyed) stateBadge.classList.add('stable');
  else if (mech.state === 'BOOST' || mech.state === 'JUMP') stateBadge.classList.add('boost');
  else if (mech.state === 'SLIDE') stateBadge.classList.add('slide');
  else if (mech.state === 'BRAKE' || mech.airBrakeActive || mech.isDestroyed) stateBadge.classList.add('brake');
  else if (mech.state === 'MELEE') stateBadge.classList.add('melee');

  updateArmorArcHUD(mech.hp / mech.maxHp, dt);
}

// この端末のタッチ入力のうち、時間の経過で確定するもの（長押し判定など）。
// 実時間（performance.now）で判定するので、固定ステップの外で1フレームに1回だけ呼ぶ。
function updateLocalInput(now) {
  updateRadialHold(now);
  updateLongTapInput(now);
}

// 機体1機ぶんのシミュレーション（固定ステップ）。対人VS では全機体に対して呼ぶ
function simulateMech(m, dt) {
  // 敵として出ている機体（ライバル機）の再出撃は敵側（11e-rival.js）で行う
  if (!m.ownerUnit) updatePlayerRespawn(dt, m);
  updateDropControl(m);
  updateAirBrake(dt, m);
  updateStableBurstMode(dt, m);
  updateBoostGauge(dt, m);
  updateActionStateTimer(dt, m);
  integratePlayerMotion(dt, m);
  recoverInvalidPlayerState(m);
  applySmoothSwipe(dt, m);
}

// 固定ステップ（SIM_DT 秒）ごとに1回呼ばれる。elapsedSec は試合の経過時間（実時間ではなくステップの累計）
function updateSimulation(dt, elapsedSec) {
  // 入力から積まれた操作コマンドを、各機体で実行する（機体の状態を変えるのはここから）
  for (let i = 0; i < mechs.length; i++) processMechCommands(mechs[i]);
  if (!updateGameModeTimer(dt)) return;
  for (let i = 0; i < mechs.length; i++) simulateMech(mechs[i], dt);
  updateRangeVisuals(dt, elapsedSec);
  updateAimAutoLevel(dt);

  updateLockOnAndOrbitCamera(dt);
  updateEnemies(dt, elapsedSec);
  updateGrenades(dt);
  updateProjectiles(dt);
  updateWrecks(dt);
  updateParticlesAndEffects(dt);
  updateMechRig(dt, elapsedSec);
  updateVaporTrails(dt, camera.position);

  updateChaseCamera(dt);
  updateStatusHud(dt);
}
