// ============================================================================
// 13-combat-update.js
// 射撃・ロックオン更新・敵更新・弾更新・エフェクト更新
// 主な定義: fireArmShot, updateArmWeapon, updateLockOnAndOrbitCamera, updateEnemies, updateProjectiles, updateParticlesAndEffects
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// カメラの衝撃を従来の強さにする recoilKick の値（ATR 重ライフル）。これより小さい武器は比例して弱くなる
const CAM_KICK_REF_RECOILKICK = 27.5;
// 地上の敵メカの射撃（交戦距離 = 弾の最大ロック可能距離）
const ENEMY_MECH_ENGAGE_RANGE = 135;
const ENEMY_MECH_SHOT_SPEED = 42.0;
const ENEMY_GRENADE_ARC_RETRY = 0.6;   // 榴弾の放物線が塞がっていたときの再判定までの秒数

// shooter: 撃つ機体（省略時は自機）。自機以外（ライバル機）の弾は敵弾として飛び、自機に当たる
// target は敵（ロックオンした目標）
let lastLockLabelTarget = null;   // 「-LOCK ON-」を出した目標（同じ目標には続けて出さない）

// replay: 対人VS で相手の端末が撃った弾を、こちらで同じ位置・向きで撃ち直すとき（15b-net-match.js の netReplayShot）
//   { muzzle: Vector3, dirs: [Vector3...], lead: 秒 }。向きは届いたものを使い、乱数は使わない。lead 秒だけ弾を先に進める
function fireArmShot(armKey, weapon, target, shooter = mech, replay = null) {
  if (gameModeState.screen !== 'PLAYING') return;
  if (!replay && (!target || !target.alive)) return;
  const isLocal = shooter.isLocal;
  if (isLocal) triggerHaptic(weapon.vibrate);
  const muzzle = replay ? replay.muzzle.clone() : getArmMuzzleWorldPos(armKey, shooter);
  let baseDir;
  if (replay) {
    baseDir = replay.dirs[0].clone();
  } else {
    const aimPos = getEnemyCoreCenter(target);
    const dist = muzzle.distanceTo(aimPos);
    const tof = dist / weapon.bulletSpeed;
    aimPos.addScaledVector(target.vel, Math.min(0.6, tof * 0.72));
    compensateBulletDrop(muzzle, aimPos, weapon.bulletSpeed);   // 緩和された重力で落ちる分だけ上を狙う
    baseDir = aimPos.sub(muzzle).normalize();
  }
  const spreadMul = getStableBurstSpreadMul(shooter);   // 安定射撃モード（固定中）は弾がまとまる
  const dmgPerPellet = weapon.totalDamage / (weapon.pellets * weapon.burstCount);
  const impactPerPellet = (weapon.impactForce || 0) / (weapon.pellets * weapon.burstCount);
  const shotRecoil = weapon.recoil || 0.25;
  if (isCoverActive(shooter)) shooter.coverPopTimer = MECH_PARAMS.COVER_POP_TIME;   // カバー中は撃つ瞬間だけ通常の姿勢に戻る
  const armState = armKey === 'LEFT' ? shooter.lock.left : shooter.lock.right;
  armState.recoilDuration = shotRecoil;
  armState.recoilTimer = shotRecoil;

  const sentDirs = [];
  const pelletCount = replay ? replay.dirs.length : weapon.pellets;
  for (let i = 0; i < pelletCount; i++) {
    let dir;
    if (replay) {
      dir = replay.dirs[i].clone().normalize();
    } else {
      dir = baseDir.clone();
      const sp = weapon.spread * spreadMul;
      dir.x += (simRandom() - 0.5) * sp;
      dir.y += (simRandom() - 0.5) * sp;
      dir.z += (simRandom() - 0.5) * sp;
      dir.normalize();
    }
    sentDirs.push(dir);
    spawnProjectile(muzzle, dir, weapon.bulletSpeed, dmgPerPellet, weapon.color, isLocal, shooter.pos, impactPerPellet, weapon.maxRange, getCoverIgnoreObstacle(shooter));
    showProjectileFromBack(projectiles[projectiles.length - 1], armKey, shooter, target);   // 背部の武器: 見た目だけ砲口から出す（05l）
    if (weapon.pellets > 1) projectiles[projectiles.length - 1].volley = impactPerPellet * weapon.pellets;
    if (!isLocal) projectiles[projectiles.length - 1].attack = { mech: shooter, weapon: weapon.code };   // 撃破されたときの「とどめの武器」
    if (replay && replay.lead > 0) advanceProjectileForLead(projectiles[projectiles.length - 1], replay.lead);
    if (replay && replay.visual) projectiles[projectiles.length - 1].visualOnly = true;      // 3 台以上の対戦: ほかの人の弾は見た目だけ（15m-net-party.js）
  }
  // 対人VS: 自分の射撃は、撃った瞬間の位置・向きを相手の端末へ送る（相手の端末は自分では撃つかどうかを決めず、これで撃ち直す）
  if (isLocal && !replay && typeof netSendShot === 'function') netSendShot(armKey, weapon, muzzle, sentDirs);

  if (weapon.recoilKick && weapon.recoilKick > 0) {
    const kickMul = getBoostThrustMultiplier(shooter);
    // 安定射撃モード・カバー中は自分の射撃の反動で機体は動かない（カメラの揺れは残す）。カバーは、動くと撃つたびに解けるため
    const bodyKick = isBracedStance(shooter) || isCoverActive(shooter) ? 0 : 1;
    const kickSpeed = weapon.recoilKick * kickMul;
    const backX = -baseDir.x;
    const backZ = -baseDir.z;
    const horizLen = Math.hypot(backX, backZ);
    if (horizLen > 1e-4) {
      const nx = backX / horizLen;
      const nz = backZ / horizLen;
      shooter.vel.x += nx * kickSpeed * bodyKick;
      shooter.vel.z += nz * kickSpeed * bodyKick;
      // ばねカメラへの衝撃。ばねの座標はカメラ基準（x=横, z=前後）なので、押される向き（ワールド）を機体のヨーで回して渡す。
      // 大きさは recoilKick に比例させる（ATR=27.5 のとき従来の強さ。AR など小さな反動で大きく揺れないようにする）
      if (isLocal) {
        const camKickScale = Math.min(1, weapon.recoilKick / CAM_KICK_REF_RECOILKICK);
        const localKickX = nx * Math.cos(mech.yaw) + nz * -Math.sin(mech.yaw);
        const localKickZ = nx * -Math.sin(mech.yaw) + nz * -Math.cos(mech.yaw);
        kickSpringCamera(localKickX * 5.2 * kickMul * camKickScale, 0, localKickZ * 6.8 * kickMul * camKickScale);
        if (camKickScale >= 0.5) showActionFeedback(tx('fb.atheavy_recoil'), weapon.cssColor);   // 重ライフル級の反動だけ
      }
      // 反動の噴き返しの四角い粒（重力で落ちる）は廃止。発射の光はマズルフラッシュ（spawnMuzzleFlash）だけ
    }
  }

  if (armKey === 'LEFT') shooter.leftRecoil = Math.min(1.1, shotRecoil * 1.15);
  else shooter.rightRecoil = Math.min(1.1, shotRecoil * 1.15);
  if (isLocal) playMechSound(SHOT_SOUNDS[shooter.equippedArms[armKey]] || 'shotAR', mech);
  spawnMuzzleFlash(getFrameGunTipWorld(getMechRig(shooter) || (shooter.ownerUnit && shooter.ownerUnit.rig), armKey) || muzzle, baseDir, getMuzzleFlashImpact(weapon));   // マズルフラッシュ（衝撃力に比例して派手に、見えるのは一瞬。07-ground-friction.js）
}

// shooter: 撃つ機体（省略時は自機）。降下中（dropLocked）は撃たない
function updateArmWeapon(armKey, armState, target, dist, dt, shooter = mech) {
  const weaponCode = shooter.equippedArms[armKey];
  const w = WEAPONS[weaponCode];
  if (!w) return { ratio: 1, ready: true, outOfRange: false, firing: false };

  if (armState.recoilTimer > 0) {
    armState.recoilTimer = Math.max(0, armState.recoilTimer - dt);
  }
  if (armState.pendingReload && armState.recoilTimer <= 0) {
    armState.pendingReload = false;
    armState.reloadTimer = w.reloadTime;
  }

  if (armState.reloadTimer > 0) {
    armState.reloadTimer = Math.max(0, armState.reloadTimer - dt);
  }

  const hasTarget = Boolean(target && target.alive);
  // 照準合わせ（lockDuration）: ロックオン成立で残り時間を lockDuration にし、
  // ロックオン中かつリロードが終わっているあいだだけ減らす。0 になるまで射撃しない。
  // ロックが外れたら破棄し、次のロックオン（や武器換装）で数え直す。
  if (!hasTarget || w.isMelee) {
    armState.aimRemaining = null;
  } else {
    if (armState.aimRemaining === null) armState.aimRemaining = Math.max(0, w.lockDuration);
    armState.aimDuration = Math.max(0, w.lockDuration);   // 被弾で照準合わせを押し戻すときの上限（applyAimSetbackOnHit）
    const reloadFinished = armState.reloadTimer <= 0 && !armState.pendingReload &&
      armState.recoilTimer <= 0 && armState.burstRemaining <= 0;
    if (reloadFinished) {
      // 安定射撃モード（固定中）は照準時間が半分（減る速さが 2 倍）
      armState.aimRemaining = Math.max(0, armState.aimRemaining - dt * getStableBurstAimSpeedMul(shooter));
    }
  }
  const firstShotRatio = (w.isMelee || w.lockDuration <= 0)
    ? 1.0
    : (armState.aimRemaining === null ? 0.0 : THREE.MathUtils.clamp(1.0 - armState.aimRemaining / w.lockDuration, 0, 1));
  const firstShotReady = firstShotRatio >= 1.0;
  armState.canShoot = false;   // 射撃の条件が全部そろっているか（照準マーカーの濃さ用。表示だけに使う）
  armState.firstShotRatio = firstShotRatio; // レティクル（ロックオン菱形）の照準進捗表示用
  // 最小射程〜最大射程の中だけ撃つ（安定射撃モード・カバー中も同じ。00209 で射程外射撃を廃止）
  const inRange = hasTarget && dist >= w.minRange && dist <= w.maxRange && isInStableArc(shooter, target);   // 安定射撃モードでは、上半身を向けられない相手は撃たない
  const outOfRange = hasTarget && (dist < w.minRange || dist > w.maxRange);

  if (w.isMelee) {
    const isRecoiling = armState.recoilTimer > 0 || armState.pendingReload;
    const ready = !isRecoiling && armState.reloadTimer <= 0;
    const ratio = ready
      ? 1.0
      : (isRecoiling ? 0.0 : THREE.MathUtils.clamp(1.0 - armState.reloadTimer / w.reloadTime, 0, 1));
    armState.lockProgress = (hasTarget && inRange && ready) ? 1.0 : 0.0;
    armState.canShoot = armState.lockProgress >= 1.0 && !shooter.dropLocked && !isMechBlown(shooter);
    return { ratio, ready, outOfRange, firing: isRecoiling, firstShotRatio: 1.0 };
  }

  if (armState.burstRemaining > 0 && !shooter.netReplayOnly) {
    armState.canShoot = true;   // 連射の途中
    armState.burstTimer -= dt;
    if (armState.burstTimer <= 0) {
      fireArmShot(armKey, w, target, shooter);
      armState.burstRemaining--;
      armState.burstTimer = w.burstInterval;
      if (armState.burstRemaining <= 0) {
        armState.pendingReload = true;
        armState.lockProgress = 0;
        armState.acquireTimer = 0;
      }
    }
  } else if (target && target.alive && inRange) {
    // 射線判定は実際の弾の飛び方で行う（computeShotPath）
    const shotPath = computeShotPath(armKey, w, target, shooter);
    const clearShot = Boolean(shotPath && shotPath.clear);
    if (clearShot) {
      armState.acquireTimer += dt;
      if (armState.acquireTimer >= w.lockStartTime) {
        const lockSpan = Math.max(0.05, w.lockCompletionTime - w.lockStartTime);
        armState.lockProgress = Math.min(1.0, (armState.acquireTimer - w.lockStartTime) / lockSpan);
      }
      const canFire = (shooter.isLocal ? autoFire : true) && !shooter.dropLocked && !shooter.netReplayOnly && !isMeleeAttacking(shooter) && !isMechBlown(shooter);   // 近接攻撃の途中は撃たない。対人VS の相手は撃ち直しだけ
      if (canFire && gameModeState.screen === 'PLAYING' && armState.lockProgress >= 1.0 && firstShotReady && armState.reloadTimer <= 0 && !armState.pendingReload && armState.recoilTimer <= 0) {
        armState.canShoot = true;
        if (weaponCode === 'GR') {
          spawnPlayerGrenade(w, target, shooter);   // 自機以外は自機を狙う榴弾（11-combat.js の spawnMechHostileGrenade）
          armState.recoilDuration = w.recoil || 0.65;
          armState.recoilTimer = armState.recoilDuration;
          armState.pendingReload = true;
          armState.lockProgress = 0;
          armState.acquireTimer = 0;
        } else {
          fireArmShot(armKey, w, target, shooter);
          if (w.burstCount > 1) {
            armState.burstRemaining = w.burstCount - 1;
            armState.burstTimer = w.burstInterval;
          } else {
            armState.pendingReload = true;
            armState.lockProgress = 0;
            armState.acquireTimer = 0;
          }
        }
      }
    } else {
      armState.lockProgress = Math.max(0, armState.lockProgress - dt * 1.4);
    }
  } else {
    armState.acquireTimer = 0;
    armState.lockProgress = Math.max(0, armState.lockProgress - dt * 2.2);
  }

  const isRecoiling = armState.recoilTimer > 0 || armState.pendingReload;
  const isFiringBeforeReload = isRecoiling || armState.burstRemaining > 0;
  const isReloading = armState.reloadTimer > 0;
  // オート射撃OFF時でも、射撃/リコイル/リロード完了後は READY 状態とする
  const ready = !isFiringBeforeReload && !isReloading;
  const ratio = ready
    ? 1.0
    : (isFiringBeforeReload ? 0.0 : THREE.MathUtils.clamp(1.0 - armState.reloadTimer / w.reloadTime, 0, 1));
  return { ratio, ready, outOfRange, firing: isFiringBeforeReload, firstShotRatio };
}

const PRED_LINE_OPACITY = 0.78;
const PRED_LINE_BLOCKED_OPACITY = 0.28;   // 障害物に塞がれて撃てない射線
function drawArmShotLine(armKey, weapon, target, targetCore, dist, line, mat) {
  if (weapon === UNARMED_WEAPON) { line.visible = false; return; }
  mat.color.setHex(weapon.isMelee ? bmHex('yellow-300') : weapon.color);   // 黄色＝タップすれば斬れる（15f-melee-cue.js）
  if (weapon.isMelee) {
    line.visible = Boolean(targetCore) && dist <= weapon.maxRange;
    if (line.visible) line.geometry.setFromPoints([getArmMuzzleWorldPos(armKey), targetCore]);
    mat.opacity = PRED_LINE_OPACITY;
    return;
  }
  const path = computeShotPath(armKey, weapon, target, mech);
  line.visible = Boolean(path && path.points.length >= 2);
  if (!line.visible) return;
  line.geometry.setFromPoints(shiftPathToBack(path.points, armKey, mech));
  mat.opacity = path.clear ? PRED_LINE_OPACITY : PRED_LINE_BLOCKED_OPACITY;
}

// 装備している左右どちらかの武器の射程（最小〜最大）に入っているか。slack: 範囲を広げる余裕（m）
function isInEquippedWeaponRange(m, dist, slack = 0) {
  for (const key of ['LEFT', 'RIGHT']) {
    const w = WEAPONS[m.equippedArms[key]];
    if (w && dist >= w.minRange - slack && dist <= w.maxRange + slack) return true;
  }
  return false;
}
// 左右の武器の最大射程の長い方（m）
function getEquippedMaxRange(m) {
  return Math.max(...['LEFT', 'RIGHT'].map((key) => { const w = WEAPONS[m.equippedArms[key]]; return w ? w.maxRange : 0; }));
}
const LOCK_RANGE_HYSTERESIS_M = 3;   // 捕まえ始めた相手は、射程の境目を少し出入りしても射程内とみなす（m）

const STABLE_ARC_UNLOCK_SLACK = 0.05;   // 端でロックオンが付いたり外れたりしないための余裕（rad）
function updateLockOnAndOrbitCamera(dt) {
  if (lockSystem.manualUnlockCooldown > 0) {
    lockSystem.manualUnlockCooldown = Math.max(0, lockSystem.manualUnlockCooldown - dt);
  }

  if (lockSystem.lockedTarget && !lockSystem.lockedTarget.alive) {
    clearLockPreservingView();
  }
  // 安定射撃モード: 上半身を向けられない所へ回り込まれたら外す（視点はそこで止まり、もう追えない）
  if (lockSystem.lockedTarget && !isInStableArc(mech, lockSystem.lockedTarget, STABLE_ARC_UNLOCK_SLACK)) clearLockPreservingView(tx('fb.stable_arc'), true);

  const { w, h } = getViewportSize();
  const cx = w * layoutState.currentReticleFracX;
  const cy = h * 0.5;
  const isFastPanning = input.mode === 'SWIPE' && swipeSmooth.lastAngularSpeed > 3.2;
  const allowCapture = gameModeState.screen === 'PLAYING' && !lockSystem.lockedTarget && lockSystem.manualUnlockCooldown <= 0 && !mech.isDestroyed;
  if (allowCapture) {
    let bestCandidate = null;
    let bestScore = Infinity;
    let bestInRange = false;
    let blockedInRing = false;

    for (const e of enemies) {
      if (!e.alive || !isInStableArc(mech, e)) continue;
      if (!hasLineOfSight(getSightPos(mech), e.pos, false, getCoverIgnoreObstacle(mech), MESSIAH_CORE_Y, getUnitCoreY(e))) continue;
      const core = getEnemyCoreCenter(e);
      const proj = core.clone().project(camera);
      if (proj.z < -1.0 || proj.z > 1.0) continue;

      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h;
      const sd = Math.hypot(sx - cx, sy - cy);

      const worldDist = Math.max(4.0, core.distanceTo(camera.position));
      const apparentBonus = THREE.MathUtils.clamp(380 / worldDist, 4, 18);
      const holdBonus = lockSystem.captureCandidate === e ? RETICLE_HOLD_HYSTERESIS_PX : 0;
      // 警戒射撃中は、警戒射撃範囲がそのままロックオンできる範囲になる（メインターゲットを捕まえる円）
      const baseRadius = alertFire.active ? Math.max(RETICLE_RING_RADIUS_PX, alertFire.radiusPx) : RETICLE_RING_RADIUS_PX;
      const effectiveRadius = baseRadius + apparentBonus + holdBonus;

      if (sd <= effectiveRadius) {
        // 武器の切り替えで射程外になって解除した相手は、射程に入るか、一度レティクルの円から外すまで捕まえ直さない
        if (lockSystem.rangeBlocked === e) {
          if (e.pos.distanceTo(mech.pos) > getEquippedMaxRange(mech)) { blockedInRing = true; continue; }
          lockSystem.rangeBlocked = null;
        }
        const score = sd - (lockSystem.captureCandidate === e ? 10 : 0);
        // 武器の射程内の相手を優先し、その中でレティクルに近い順。射程内にいなければ射程外の相手も捕まえる
        const inRange = isInEquippedWeaponRange(mech, e.pos.distanceTo(mech.pos), lockSystem.captureCandidate === e ? LOCK_RANGE_HYSTERESIS_M : 0);
        if (inRange === bestInRange ? score < bestScore : inRange) {
          bestScore = score;
          bestCandidate = e;
          bestInRange = inRange;
        }
      }
    }

    if (!blockedInRing) lockSystem.rangeBlocked = null;

    if (bestCandidate && !isFastPanning) {
      if (lockSystem.captureCandidate === bestCandidate) {
        lockSystem.captureTimer += dt;
      } else {
        lockSystem.captureCandidate = bestCandidate;
        lockSystem.captureTimer = Math.max(dt, lockSystem.captureTimer * 0.35);
      }

      if (lockSystem.captureTimer >= CAPTURE_HOLD_DURATION) {
        resetLockState(bestCandidate);
        MechAudio.playLock();
        showActionFeedback(tx('fb.target_locked', { name: bestCandidate.name }), bmCss('red-500'));
      }
    } else if (lockSystem.captureCandidate) {
      if (!lockSystem.captureCandidate.alive || !hasLineOfSight(getSightPos(mech), lockSystem.captureCandidate.pos, false, getCoverIgnoreObstacle(mech), MESSIAH_CORE_Y, getUnitCoreY(lockSystem.captureCandidate))) {
        resetCaptureState();
      } else {
        lockSystem.captureTimer = Math.max(0, lockSystem.captureTimer - dt * CAPTURE_DECAY_RATE);
        if (lockSystem.captureTimer <= 0) {
          resetCaptureState();
        }
      }
    }
  } else if (!lockSystem.lockedTarget) {
    resetCaptureState();
  }

  const target = lockSystem.lockedTarget;
  let dist = 0;
  // 撃つのはロックオンした目標だけ（安定射撃モードのロックオンなしの射撃＝マニュアル射撃は 00206 で削除）

  if (target && target.alive) {
    const targetCore = getEnemyCoreCenter(target);
    dist = target.pos.distanceTo(mech.pos);

    if (orbitLockCamEnabled && !lockSystem.freeLook) {
      const rampT = THREE.MathUtils.clamp(springCam.lockEngageTimer / 0.04, 0, 1);
      const engageEase = rampT * rampT * (3 - 2 * rampT);

      const toTarget = targetCore.clone().sub(mech.pos);
      const desiredYaw = Math.atan2(-toTarget.x, -toTarget.z);
      let yawDiff = desiredYaw - mech.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      const yawTrackRate = (18.0 + 42.0 * engageEase) * tuning.orbitTrackSpeed;
      mech.yaw += calmLockTurn(target, dist, yawDiff, yawDiff * (1.0 - Math.exp(-yawTrackRate * dt)), dt);

      const desiredPitch = solvePitchForWorldTarget(targetCore, springCam.currentShoulder);
      const pitchTrackRate = 18.0 + 42.0 * engageEase;
      const pitchMax = lockCalm.k > 0 ? THREE.MathUtils.degToRad(MECH_PARAMS.MELEE_CAM_PITCH + (1 - lockCalm.k) * 600) * dt : Infinity, pitchStep = (desiredPitch - mech.pitch) * (1.0 - Math.exp(-(pitchTrackRate - (pitchTrackRate - 7) * lockCalm.k) * dt));
      mech.pitch += THREE.MathUtils.clamp(pitchStep, -pitchMax, pitchMax);
      clampStableAim(mech);
    }

  }

  // 警戒射撃（安定射撃モードの固定中・カバー中）: メインターゲットを撃てない（射線が通らない・射程外）腕は、警戒射撃範囲のサブターゲットを撃つ
  updateAlertFire(target && target.alive ? target : null, dt);
  const armL = alertFire.arms.LEFT, armR = alertFire.arms.RIGHT;
  if (target && target.alive) {
    // 射線は実際の弾の飛び方に沿って描く（直射は重力で落ちる道筋、榴弾は放物線）。
    // 障害物に塞がれて撃てない射線は薄く描く。近接武器は届く距離のときだけ、まっすぐの線。警戒射撃中の腕はサブターゲットへ
    const wL = WEAPONS[equippedArms.LEFT] || UNARMED_WEAPON;
    const wR = WEAPONS[equippedArms.RIGHT] || UNARMED_WEAPON;
    drawArmShotLine('LEFT', wL, armL.target, getEnemyCoreCenter(armL.target), armL.dist, leftPredLine, leftPredMat);
    drawArmShotLine('RIGHT', wR, armR.target, getEnemyCoreCenter(armR.target), armR.dist, rightPredLine, rightPredMat);
  } else {
    leftPredLine.visible = false;
    rightPredLine.visible = false;
  }

  const armTarget = (target && target.alive) ? target : null;
  // 腕の狙う相手が変わったら照準合わせを最初から（警戒射撃に切り替える前は 0 から合わせ直す）
  for (const [key, st, a] of [['LEFT', lockSystem.left, armL], ['RIGHT', lockSystem.right, armR]]) {
    if (st.aimTarget !== a.target) { st.aimRemaining = null; st.aimTarget = a.target; }
  }
  const leftStatus = updateArmWeapon('LEFT', lockSystem.left, armL.target, armL.dist, dt);
  const rightStatus = updateArmWeapon('RIGHT', lockSystem.right, armR.target, armR.dist, dt);
  updateStableImpactPreview(armTarget, dt);

  const meleeTarget = getActiveMeleeTarget();
  const captureRatio = lockSystem.captureCandidate ? Math.min(1, lockSystem.captureTimer / CAPTURE_HOLD_DURATION) : 0;

  reticleBox.classList.toggle('locked', Boolean(target));
  reticleBox.classList.toggle('locking', !target && captureRatio > 0);
  reticleBox.classList.toggle('melee', Boolean(meleeTarget));

  // ロックオンした瞬間: 目標の位置に「-LOCK ON-」（撃破の表示と同じ書体・同じ位置。赤）
  if (target && target.alive && target !== lastLockLabelTarget) {
    addWorldLabel(getEnemyCoreCenter(target), '-LOCK ON-', bmCss('red-500'), 1.45);
    showFoeWeaponLabels(target);   // メサイアなら、付いている武器の名前を全部出す（15e）
  }
  lastLockLabelTarget = target && target.alive ? target : null;

  if (target && target.alive) {
    // 敵ユニットの名前は出さない（メサイアは「敵メサイア名称情報」を目標の近くに出す。15-overlay2d.js）
    // 距離も出さない（目標の枠の下に同じ距離が出ているため。15-overlay2d.js）
    reticleTag.textContent = '';
    reticleTag.classList.add('hidden');
    lockStageLabel.textContent = tx('lock.locked_label');
    lockTimerLabel.textContent = `${dist.toFixed(1)}m`;
    lockFill.style.width = `${Math.round(Math.max(lockSystem.left.lockProgress, lockSystem.right.lockProgress) * 100)}%`;
  } else if (lockSystem.captureCandidate) {
    reticleTag.textContent = tx('lock.capturing_tag', { pct: Math.round(captureRatio * 100) });
    reticleTag.classList.remove('hidden');
    lockStageLabel.textContent = tx('lock.capturing_label');
    lockTimerLabel.textContent = `${Math.round(captureRatio * 100)}%`;
    lockFill.style.width = `${Math.round(captureRatio * 100)}%`;
  } else {
    reticleTag.textContent = '';
    reticleTag.classList.add('hidden');
    lockStageLabel.textContent = tx('lock.scanning_label');
    lockTimerLabel.textContent = '--';
    lockFill.style.width = '0%';
  }

  const boostRatio = THREE.MathUtils.clamp(mech.boostGauge / 100, 0, 1);
  const isLowBoost = !mech.overheated && mech.boostGauge < MIN_BOOST_THRESHOLD;
  weaponLabels.load.LEFT = leftStatus; weaponLabels.load.RIGHT = rightStatus;      // 武器の名前の下の、リロードの棒（15e）
  updateCurvedReticleHUD(
    leftStatus.outOfRange,
    rightStatus.outOfRange,
    boostRatio * getHudBootFill('boost'),
    isLowBoost,
    mech.overheated
  );
}

// 地上の敵メカの脚（歩き）。見た目だけ。モデル・モーションビューワーも同じ計算を使う
function applyGroundEnemyLegPose(rig, eSpd, elapsedSec, phase, dt) {
  if (eSpd > 0.35) {
    const stride = Math.sin(elapsedSec * 7.5 + phase) * 0.36;
    rig.leftLeg.legPivot.rotation.x = stride;
    rig.rightLeg.legPivot.rotation.x = -stride;
    rig.leftLeg.shinGroup.rotation.x = Math.max(0, -stride * 0.65);
    rig.rightLeg.shinGroup.rotation.x = Math.max(0, stride * 0.65);
  } else {
    rig.leftLeg.legPivot.rotation.x *= Math.exp(-8 * dt);
    rig.rightLeg.legPivot.rotation.x *= Math.exp(-8 * dt);
  }
}

function updateEnemies(dt, elapsedSec) {
  const canCombat = gameModeState.screen === 'PLAYING';
  for (const e of enemies) {
    if (!e.alive) {
      e.respawnTimer -= dt;
      if (e.respawnTimer <= 0 && !(e.wreckTimer > 0)) {
        // 再出撃は高度 RESPAWN_DROP_HEIGHT からの自由落下（11c-wreck-explosion.js）
        if (e.kind === 'RIVAL') {
          respawnRivalUnit(e);
        } else if (e.kind === 'DRONE') {
          respawnDroneUnit(e);
        } else {
          e.alive = true;
          e.hp = e.maxHp;
          e.pos.set(e.homeX, getFootprintGroundHeightAt(e.homeX, e.homeZ, 0.95 * MESSIAH_SIZE) + 0.03 + RESPAWN_DROP_HEIGHT, e.homeZ);
          e.vel.set(0, 0, 0);
          e.falling = true;
          e.blown = false;
          e.dropVy = 0;
          e.rig.root.visible = true;
        }
        spawnParticles(getEnemyCoreCenter(e), new THREE.Vector3(0, 3, 0), bmHex('sky-400'), 14, 7);
      }
      continue;
    }
    if (e.dummy) { updateDummyTarget(e, dt, elapsedSec); continue; }   // 操作テストのダミー（16h-control-test.js）
    if (e.kind === 'DRONE') {
      updateDroneUnit(e, dt, elapsedSec, canCombat);
      continue;
    }
    if (e.kind === 'RIVAL') {
      updateRivalUnit(e, dt, elapsedSec, canCombat);
      continue;
    }

    // 再出撃の自由落下。高度 DROP_CONTROL_HEIGHT より上では何もできない
    if (e.falling) {
      const fallGroundY = getFootprintGroundHeightAt(e.pos.x, e.pos.z, 0.95 * MESSIAH_SIZE) + 0.03;
      e.dropVy -= GRAVITY * dt;
      e.pos.y += e.dropVy * dt;
      if (e.pos.y <= fallGroundY) {
        e.pos.y = fallGroundY;
        e.falling = false;
        e.blown = false;
        e.dropVy = 0;
      } else if (e.blown || e.pos.y - fallGroundY > DROP_CONTROL_HEIGHT) {
        // 爆風で吹き飛んでいるあいだは AI を止め、受けた勢いのまま飛ぶ
        if (e.blown) {
          const drag = Math.exp(-WRECK_AIR_DRAG * dt);
          e.vel.x *= drag;
          e.vel.z *= drag;
          const bx = e.pos.x + e.vel.x * dt;
          const bz = e.pos.z + e.vel.z * dt;
          if (!pointCollidesObstacle2D(bx, bz, MECH_RADIUS + 0.45, null, e.pos.y)) {
            { const c = clampArenaXZ(bx, bz, 3.0); e.pos.x = c.x; e.pos.z = c.z; }
          } else {
            noteCrashUnitBlocked(e);   // 衝突ダメージの判定（11f-crash.js）
            e.vel.x = 0;
            e.vel.z = 0;
          }
        }
        e.rig.root.position.copy(e.pos);
        e.rig.root.rotation.y = e.yaw;
        continue;
      }
    }

    const ang = elapsedSec * 0.45 + e.phase;
    const { x: desiredX, z: desiredZ } = clampArenaXZ(e.homeX + Math.cos(ang) * e.patrolR, e.homeZ + Math.sin(ang * 0.7) * (e.patrolR * 0.65), 8);
    const dx = desiredX - e.pos.x;
    const dz = desiredZ - e.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.2) {
      const spd = Math.min(7.5, dist * 1.4);
      e.vel.x += ((dx / dist) * spd - e.vel.x) * (1.0 - Math.exp(-6.0 * dt));
      e.vel.z += ((dz / dist) * spd - e.vel.z) * (1.0 - Math.exp(-6.0 * dt));
    } else {
      e.vel.x *= Math.exp(-3.5 * dt);
      e.vel.z *= Math.exp(-3.5 * dt);
    }
    const nextX = e.pos.x + e.vel.x * dt;
    const nextZ = e.pos.z + e.vel.z * dt;
    const enemyPad = MECH_RADIUS + 0.45;
    if (!pointCollidesObstacle2D(nextX, nextZ, enemyPad)) {
      e.pos.x = nextX;
      e.pos.z = nextZ;
    } else if (!pointCollidesObstacle2D(nextX, e.pos.z, enemyPad)) {
      noteCrashUnitBlocked(e, 0, -Math.sign(e.vel.z), Math.abs(e.vel.z));
      e.pos.x = nextX;
      e.vel.z = 0;
    } else if (!pointCollidesObstacle2D(e.pos.x, nextZ, enemyPad)) {
      noteCrashUnitBlocked(e, -Math.sign(e.vel.x), 0, Math.abs(e.vel.x));
      e.pos.z = nextZ;
      e.vel.x = 0;
    } else {
      noteCrashUnitBlocked(e);
      e.vel.x = 0;
      e.vel.z = 0;
    }
    for (let j = 0; j < obstacles.length; j++) {
      const obs = obstacles[j];
      if (obs.isRooftopPart || obs.passUnder) continue;
      const minX = obs.x - obs.halfW - enemyPad;
      const maxX = obs.x + obs.halfW + enemyPad;
      const minZ = obs.z - obs.halfD - enemyPad;
      const maxZ = obs.z + obs.halfD + enemyPad;
      if (e.pos.x > minX && e.pos.x < maxX && e.pos.z > minZ && e.pos.z < maxZ) {
        const pL = e.pos.x - minX;
        const pR = maxX - e.pos.x;
        const pT = e.pos.z - minZ;
        const pB = maxZ - e.pos.z;
        const mp = Math.min(pL, pR, pT, pB);
        if (mp === pL) e.pos.x = minX;
        else if (mp === pR) e.pos.x = maxX;
        else if (mp === pT) e.pos.z = minZ;
        else e.pos.z = maxZ;
      }
    }
    { const c = clampArenaXZ(e.pos.x, e.pos.z, 3.0); e.pos.x = c.x; e.pos.z = c.z; }
    const targetGroundY = getFootprintGroundHeightAt(e.pos.x, e.pos.z, 0.95 * MESSIAH_SIZE) + 0.03;
    if (e.falling) {
      // 落下中（高度 DROP_CONTROL_HEIGHT 以下）は、高さは上の自由落下にまかせる
    } else if (targetGroundY >= e.pos.y) {
      e.pos.y = targetGroundY;
    } else {
      e.pos.y += (targetGroundY - e.pos.y) * (1.0 - Math.exp(-16.0 * dt));
      if (e.pos.y < targetGroundY) e.pos.y = targetGroundY;
    }

    const enemyGrounded = (e.pos.y - targetGroundY) <= 0.22;
    emitMechGroundFriction(
      e,
      e.pos,
      e.vel,
      e.yaw,
      enemyGrounded,
      tuning.groundDragFactor,
      1.0,
      0,
      dt
    );

    const toPlayer = mech.pos.clone().sub(e.pos);
    const distToPlayer = toPlayer.length();
    const hasLos = canCombat && !mech.isDestroyed && distToPlayer < ENEMY_MECH_ENGAGE_RANGE && hasLineOfSight(e.pos, mech.pos, false, null, MESSIAH_CORE_Y, MESSIAH_CORE_Y);

    const desiredYaw = hasLos
      ? Math.atan2(-toPlayer.x, -toPlayer.z)
      : (Math.hypot(e.vel.x, e.vel.z) > 0.3 ? Math.atan2(-e.vel.x, -e.vel.z) : e.yaw);
    let yawDiff = desiredYaw - e.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    e.yaw += yawDiff * (1.0 - Math.exp(-6.5 * dt));

    e.fireCooldown -= dt;
    if (enemyAttackEnabled && hasLos && e.fireCooldown <= 0) {
      e.fireCooldown = e.fireRate + simRandom() * 0.6;
      const muzzle = new THREE.Vector3(e.pos.x, e.pos.y + MESSIAH_CORE_Y + 0.18 * MESSIAH_SIZE, e.pos.z);
      const aimTarget = new THREE.Vector3(
        mech.pos.x + (simRandom() - 0.5) * 1.4,
        mech.pos.y + MESSIAH_CORE_Y + (simRandom() - 0.5) * 0.6,
        mech.pos.z + (simRandom() - 0.5) * 1.4
      );
      compensateBulletDrop(muzzle, aimTarget, ENEMY_MECH_SHOT_SPEED);
      const shotDir = aimTarget.sub(muzzle).normalize();
      spawnProjectile(muzzle, shotDir, ENEMY_MECH_SHOT_SPEED, 58, bmHex('red-500'), false, e.pos, ENEMY_PROJECTILE_IMPACT_FORCE, ENEMY_MECH_ENGAGE_RANGE);
      spawnMuzzleFlash(muzzle, shotDir, ENEMY_PROJECTILE_IMPACT_FORCE);
    }

    if (e.grenadeReloadTimer > 0) {
      e.grenadeReloadTimer = Math.max(0, e.grenadeReloadTimer - dt);
    }
    if (
      enemyAttackEnabled &&
      canCombat &&
      !mech.isDestroyed &&
      e.grenadeReloadTimer <= 0 &&
      distToPlayer >= ENEMY_GRENADE_SPEC.minRange &&
      distToPlayer <= ENEMY_GRENADE_SPEC.maxRange
    ) {
      const leadPos = new THREE.Vector3(
        mech.pos.x + mech.vel.x * 0.45,
        mech.pos.y,
        mech.pos.z + mech.vel.z * 0.45
      );
      // 射線判定は弾道で行う: 放物線が途中で建物や天井に当たるなら投げない（少し待って再判定）。
      // 逆に、まっすぐは見えなくても放物線が障害物を越えて届くなら投げる
      const gStart = new THREE.Vector3(e.pos.x, e.pos.y + MESSIAH_CORE_Y + 0.45 * MESSIAH_SIZE, e.pos.z);
      const { x: gx, z: gz } = clampArenaXZ(leadPos.x, leadPos.z, 4);
      const arc = traceGrenadeArc(gStart, new THREE.Vector3(gx, getGroundHeightAt(gx, gz), gz), ENEMY_GRENADE_SPEC.arcHeight);
      if (arc.blocked) {
        e.grenadeReloadTimer = ENEMY_GRENADE_ARC_RETRY;
      } else {
        e.grenadeReloadTimer = ENEMY_GRENADE_SPEC.reloadTime + simRandom() * 1.2;
        spawnEnemyGrenade(e, leadPos);
      }
    }

    if (e.hitFlash > 0) {
      e.hitFlash = Math.max(0, e.hitFlash - dt);
    }

    clearWreckCollapsePose(e.rig);   // 再出撃したら撃破の崩れた姿勢を戻す
    e.rig.root.position.copy(e.pos);
    e.rig.root.rotation.y = e.yaw;
    const eSpd = Math.hypot(e.vel.x, e.vel.z);
    applyGroundEnemyLegPose(e.rig, eSpd, elapsedSec, e.phase, dt);

    if (e.trailSet) {
      const eTurning = Math.abs(yawDiff) > 0.035;
      updateFighterMechTrails(e.rig, e.trailSet, {
        wingtipActive: eSpd > 4.5 && (eTurning || eSpd > 6.5),
        strakeActive: eSpd > 5.5,
        exhaustActive: eSpd > 3.8
      });
    }
  }
}

// ---- 安定射撃モード: 範囲ダメージの弾の予想着弾地点（予兆円）-------------------------------
// 固定中、着弾地点に範囲ダメージを及ぼす武器（ATR 重ライフル弾・GR 榴弾）を持つ腕ごとに、
// いまの照準（ロックオン目標か、レティクルの指す地点）で撃ったときの着弾地点に、爆発半径の円を表示する。
//   ATR: 弾の飛び方（重力の緩和を含む）を先に計算して、地面・建物・敵に最初に当たる地点（弾のばらつきは含めない）
//   GR : 放物線の終点（computePlayerGrenadeImpact）
const STABLE_PREVIEW_MARKER_BASE_RADIUS = 8.15;   // 危険域表示のもとの半径（11-combat.js の dangerZone 図形）
const stableImpactPreview = { LEFT: null, RIGHT: null, time: 0 };

function getWeaponBlastRadius(code) {
  if (code === 'ATR') return ATR_BLAST_RADIUS;
  if (code === 'GR') return ENEMY_GRENADE_SPEC.blastRadius;
  return 0;
}

// ---- 射線（実際の弾の飛び方）と射線判定 ----------------------------------------------------------
// このゲームの射線は、実際の弾の飛び方に沿う。撃てるかどうか（射線判定）も、その飛び方で決める。
//   直射の弾: 重力（ロック可能距離までは緩和）で落ちる道筋を計算し、狙った相手に届く前に地面・建物に当たるなら撃たない
//   GR 榴弾 : 一定の高さの放物線。途中で建物や天井に当たるなら撃たない。逆に、まっすぐは見えなくても
//             放物線が障害物を越えて届くなら撃てる
// 結果は射線の表示・予兆円にも使う。同じステップの中では腕ごとに一度だけ計算する（shotPathCache）。
const SHOT_PATH_MAX_TIME = 2.6;          // 弾の寿命（秒。spawnProjectile の life と同じ）
const shotPathCache = new Map();

// 直射の弾の道筋。opts: { targetCenter, targetRadius, targetEnemy, hitEnemies, ignoreObs, points }
//   返り値 { kind, point, traveled }: kind = 'TARGET'（狙った相手）/ 'ENEMY'（ほかの敵）/ 'BLOCKED'（地面・建物）/
//   'OUT'（闘技場の外）/ 'NONE'（寿命内に何にも当たらない）
function simulateBulletPath(start, dir, speed, lockRange, opts = {}) {
  const dt = 1 / 60;
  const pos = start.clone();
  const v = dir.clone().multiplyScalar(speed);
  const pts = opts.points || null;
  const tc = opts.targetCenter || null;
  const tr = opts.targetRadius || 1.2;
  if (pts) pts.push(start.clone());
  let step = 0;
  for (let t = 0; t < SHOT_PATH_MAX_TIME; t += dt, step++) {
    if (pts && step > 0 && step % 3 === 0) pts.push(pos.clone());
    v.y -= getBulletGravityAt(pos.distanceTo(start), lockRange) * dt;
    const nx = pos.x + v.x * dt, ny = pos.y + v.y * dt, nz = pos.z + v.z * dt;
    let hitT = segmentFirstTerrainHitT(pos.x, pos.y, pos.z, nx, ny, nz, opts.ignoreObs || null);
    let kind = hitT !== null ? 'BLOCKED' : null;
    if (hitT === null) hitT = 2.0;
    if (tc) {
      const res = segmentPointClosest(pos.x, pos.y, pos.z, nx, ny, nz, tc.x, tc.y, tc.z);
      if (res.distSq < tr * tr && res.t <= hitT) { hitT = res.t; kind = 'TARGET'; }
    }
    if (opts.hitEnemies) {
      for (let j = 0; j < enemies.length; j++) {
        const e = enemies[j];
        if (!e.alive || e === opts.targetEnemy) continue;
        const c = getEnemyCoreCenter(e);
        const res = segmentPointClosest(pos.x, pos.y, pos.z, nx, ny, nz, c.x, c.y, c.z);
        const hr = getUnitHitRadius(e);
        if (res.distSq < hr * hr && res.t < hitT) { hitT = res.t; kind = 'ENEMY'; }
      }
    }
    if (kind) {
      const point = new THREE.Vector3(pos.x + (nx - pos.x) * hitT, pos.y + (ny - pos.y) * hitT, pos.z + (nz - pos.z) * hitT);
      if (pts) pts.push(point.clone());
      return { kind, point, traveled: point.distanceTo(start) };
    }
    pos.set(nx, ny, nz);
    if (isOutsideArena(pos.x, pos.z, -4)) {
      if (pts) pts.push(pos.clone());
      return { kind: 'OUT', point: pos.clone(), traveled: pos.distanceTo(start) };
    }
  }
  if (pts) pts.push(pos.clone());
  return { kind: 'NONE', point: pos.clone(), traveled: pos.distanceTo(start) };
}

// その腕でいま撃ったときの弾の道筋と射線判定。
//   返り値 { points, end, endKind, clear }（target がいない・近接武器なら null）
//   clear: 狙った相手に届く（射程外の相手は、最大射程までの間に障害物がない）
function computeShotPath(armKey, weapon, target, shooter = mech) {
  if (!target || !target.alive || !weapon || weapon.isMelee) return null;
  const key = (shooter.isLocal ? 'L' : (shooter.id || 'R')) + ':' + armKey;
  const cached = shotPathCache.get(key);
  const tpos = target.pos;
  const corner = isCornerCover(shooter) ? shooter.cover.corner : null, ignoreObs = getCoverIgnoreObstacle(shooter);   // カバー中は接触している遮蔽物越しに撃てる
  if (cached && cached.tick === simTick && cached.target === target && cached.code === weapon.code &&
      cached.tpos.equals(tpos) && cached.spos.equals(shooter.pos) && cached.ignoreObs === ignoreObs && cached.corner === corner) {
    return cached.res;
  }
  let res;
  if (weapon.code === 'GR') {
    // 榴弾は左腕の銃口から放物線で飛ぶ（spawnPlayerGrenade）。自機以外（ライバル機・対人VS の相手）も同じく放物線で判定する
    // （以前は自機以外の GR をまっすぐな弾として判定していて、間の遮蔽物で「撃てない」になり、相手の画面で榴弾が出なかった。00188）
    const start = getArmMuzzleWorldPos('LEFT', shooter);
    let impact;
    if (shooter.isLocal) impact = computePlayerGrenadeImpact(weapon, target);
    else { const c = clampArenaXZ(target.pos.x, target.pos.z, 4); impact = new THREE.Vector3(c.x, getGroundHeightAt(c.x, c.z), c.z); }
    const arc = traceGrenadeArc(start, impact, ENEMY_GRENADE_SPEC.arcHeight, ignoreObs);
    res = { points: arc.points, end: arc.end, endKind: arc.blocked ? 'BLOCKED' : 'TARGET', clear: !arc.blocked };
  } else {
    const muzzle = getArmMuzzleWorldPos(armKey, shooter);
    const core = getEnemyCoreCenter(target);
    const aimPos = core.clone();
    const tof = muzzle.distanceTo(aimPos) / weapon.bulletSpeed;
    aimPos.addScaledVector(target.vel, Math.min(0.6, tof * 0.72));
    compensateBulletDrop(muzzle, aimPos, weapon.bulletSpeed);
    const dir = aimPos.sub(muzzle).normalize();
    const points = [];
    const r = simulateBulletPath(muzzle, dir, weapon.bulletSpeed, weapon.maxRange, {
      targetCenter: core,
      targetRadius: getUnitHitRadius(target.isPlayerTarget ? mech : target),
      targetEnemy: target,
      hitEnemies: shooter.isLocal,   // 自機の弾はほかの敵にも当たる（敵弾は自機にだけ当たる）
      ignoreObs,
      points
    });
    const targetDist = muzzle.distanceTo(core);
    const clear = r.kind === 'TARGET' || r.kind === 'ENEMY' ||
      r.traveled >= Math.min(targetDist, weapon.maxRange) - 0.5;
    res = { points, end: r.point, endKind: r.kind, clear };
  }
  shotPathCache.set(key, { tick: simTick, target, code: weapon.code, tpos: tpos.clone(), spos: shooter.pos.clone(), ignoreObs, corner, res });
  return res;
}

// 範囲ダメージの弾の着弾地点（予兆円用）。重ライフル弾は寿命切れでは爆発しないので、何にも当たらなければ null
function predictArmImpactPoint(armKey, weapon, target) {
  if (!target || !target.alive) return null;
  if (weapon.code !== 'GR' && weapon.code !== 'ATR') return null;
  const path = computeShotPath(armKey, weapon, target, mech);
  if (!path || path.endKind === 'NONE') return null;
  return path.end;
}

function updateStableImpactPreview(target, dt) {
  stableImpactPreview.time += dt;
  const active = isStableBurstAnchored(mech) && !mech.isDestroyed && gameModeState.screen === 'PLAYING';
  for (const armKey of ['LEFT', 'RIGHT']) {
    const w = WEAPONS[mech.equippedArms[armKey]];
    const radius = w ? getWeaponBlastRadius(w.code) : 0;
    const point = (active && radius > 0) ? predictArmImpactPoint(armKey, w, target) : null;
    let mk = stableImpactPreview[armKey];
    if (!point) {
      if (mk) mk.group.visible = false;
      continue;
    }
    if (!mk) {
      mk = createGrenadeDangerMarker(0, 0, 0);
      stableImpactPreview[armKey] = mk;
    }
    mk.group.visible = true;
    mk.group.position.set(point.x, point.y + 0.09, point.z);
    const sc = radius / STABLE_PREVIEW_MARKER_BASE_RADIUS;
    const pulse = 0.5 + 0.5 * Math.sin(stableImpactPreview.time * 6.0 + (armKey === 'LEFT' ? 0 : 1.4));
    mk.group.scale.set(sc, 1, sc);
    mk.ringMat.color.setHex(w.color);
    mk.fillMat.color.setHex(w.color);
    mk.ringMat.opacity = 0.30 + 0.25 * pulse;
    mk.fillMat.opacity = 0.05 + 0.06 * pulse;
  }
}

function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    // 重力（発射地点から最大ロック可能距離までは緩和。11-combat.js）
    p.vel.y -= getBulletGravityAt(p.pos.distanceTo(p.origin), p.lockRange) * dt;

    const prevX = p.pos.x;
    const prevY = p.pos.y;
    const prevZ = p.pos.z;
    const nextX = prevX + p.vel.x * dt;
    const nextY = prevY + p.vel.y * dt;
    const nextZ = prevZ + p.vel.z * dt;

    let wallT = 2.0;

    const segLen = Math.hypot(nextX - prevX, nextY - prevY, nextZ - prevZ);
    const terrSteps = Math.max(1, Math.min(24, Math.ceil(segLen / 0.6)));
    for (let s = 1; s <= terrSteps; s++) {
      const t = s / terrSteps;
      const sx = prevX + (nextX - prevX) * t;
      const sy = prevY + (nextY - prevY) * t;
      const sz = prevZ + (nextZ - prevZ) * t;
      if (sy <= getGroundHeightAt(sx, sz) + 0.05) {
        wallT = t;
        break;
      }
    }

    for (let j = 0; j < obstacles.length; j++) {
      const obs = obstacles[j];
      if (obs === p.ignoreObs) continue;   // カバー中に撃った弾は、その遮蔽物を通り抜ける
      const tHit = segmentAABBEntryT(
        prevX, prevY, prevZ,
        nextX, nextY, nextZ,
        obs.x - obs.halfW, obs.hitMinY ?? obs.baseY - 2.0, obs.z - obs.halfD,
        obs.x + obs.halfW, obs.topY, obs.z + obs.halfD
      );
      if (tHit !== null && tHit < wallT) {
        wallT = tHit;
      }
    }

    let remove = false;
    let contactPos = null;
    let directHit = null;   // 弾が直接当たった相手（ATR は爆発でダメージを与えるが、直撃した相手には弾として方向の倍率をかける）
    const impDir = new THREE.Vector3(p.vel.x, 0, p.vel.z);
    { const h = impDir.length(); if (h > 1e-3) { impDir.divideScalar(h); impDir.rise = p.vel.y / h; } }      // rise: 上下の傾き（正面の盾の判定。11i-shield-guard.js）
    impDir.volley = p.volley || 0;      // 散弾: 1射ぶんを合わせた衝撃（とどめの倒れ方を決める。11j-knockdown.js）

    if (p.isPlayer) {
      let hitEnemy = null;
      let bestEnemyT = wallT;
      for (let j = 0; j < enemies.length; j++) {
        const e = enemies[j];
        if (!e.alive) continue;
        const core = getEnemyCoreCenter(e);
        const res = segmentPointClosest(prevX, prevY, prevZ, nextX, nextY, nextZ, core.x, core.y, core.z);
        const hr = getUnitHitRadius(e);   // メサイアはシールドの球で受ける（11g-shield.js）
        if (res.distSq < hr * hr && res.t <= bestEnemyT) {
          bestEnemyT = res.t;
          hitEnemy = e;
        }
      }
      if (hitEnemy) {
        p.pos.set(
          prevX + (nextX - prevX) * bestEnemyT,
          prevY + (nextY - prevY) * bestEnemyT,
          prevZ + (nextZ - prevZ) * bestEnemyT
        );
        contactPos = p.pos.clone();
        directHit = hitEnemy;
        if (!p.isHeavyBlast) {
          netHitScope = true;
          damageEnemy(hitEnemy, p.damage, p.pos, p.colorHex, p.impactForce || 0, impDir);
          netHitScope = false;
        }
        remove = true;
      }
    } else if (gameModeState.screen === 'PLAYING') {
      // 乱戦（15n-vs-ffa.js）: AI の弾は、撃った機体以外のほかの AI にも当たる。自機より手前で当たった方が先
      const ffa = vsFfa.on && !p.visualOnly ? ffaFirstEnemyHit(p, prevX, prevY, prevZ, nextX, nextY, nextZ, wallT) : null;
      const pCoreY = mech.pos.y + MESSIAH_CORE_Y;
      const res = mech.isDestroyed ? { distSq: Infinity, t: Infinity } : segmentPointClosest(prevX, prevY, prevZ, nextX, nextY, nextZ, mech.pos.x, pCoreY, mech.pos.z);
      const hr = getUnitHitRadius(mech);
      if (ffa && !(res.distSq < hr * hr && res.t <= ffa.t)) {
        p.pos.set(prevX + (nextX - prevX) * ffa.t, prevY + (nextY - prevY) * ffa.t, prevZ + (nextZ - prevZ) * ffa.t);
        contactPos = p.pos.clone();
        directHit = ffa.e;
        if (!p.isHeavyBlast) { damageEnemy(ffa.e, p.damage, p.pos, p.colorHex, p.impactForce || 0, impDir, 'bullet', p.attack || null); spawnHitSparks(p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z); }
        remove = true;
      } else if (res.distSq < hr * hr && res.t <= wallT) {
        p.pos.set(
          prevX + (nextX - prevX) * res.t,
          prevY + (nextY - prevY) * res.t,
          prevZ + (nextZ - prevZ) * res.t
        );
        if (p.isHeavyBlast) {
          contactPos = p.pos.clone();   // ATR は爆発のダメージだけ（下の爆発の処理）
          directHit = mech;
        } else {
          if (!p.visualOnly) damagePlayer(p.damage, p.sourcePos, p.impactForce || 0, impDir, p.attack || null);
          spawnHitSparks(p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z);
        }
        remove = true;
      }
    }

    if (!remove && wallT <= 1.0) {
      p.pos.set(
        prevX + (nextX - prevX) * wallT,
        prevY + (nextY - prevY) * wallT,
        prevZ + (nextZ - prevZ) * wallT
      );
      contactPos = p.pos.clone();
      if (!p.isHeavyBlast) {
        spawnParticles(p.pos, new THREE.Vector3(0, 2.4, 0), p.colorHex, 4, 4);
      }
      remove = true;
    }

    if (!remove) {
      p.pos.set(nextX, nextY, nextZ);
      // 曳光弾は飛ぶ向き（落ちていく向き）に合わせて傾ける（11-combat.js の updateTracerMesh）
      updateTracerMesh(p.mesh, getShownProjectilePos(p), p.vel);
      if (p.trail) {
        appendVaporTrailPoint(p.trail, getShownProjectilePos(p), true);
      }
      if (
        p.life <= 0 ||
        isOutsideArena(p.pos.x, p.pos.z, -4)
      ) {
        if (p.isHeavyBlast && p.life > 0) {
          contactPos = p.pos.clone();
        }
        remove = true;
      }
    }

    if (areaProps.list.length) hitCarsByShot(prevX, prevY, prevZ, p.pos.x, p.pos.y, p.pos.z);   // 車に当たれば爆発（02e-arena-tokyo.js。弾は突き抜ける）

    if (remove) {
      if (p.isHeavyBlast && contactPos) {
        const blastR = p.blastRadius || 7.0;
        const blastGroundPos = new THREE.Vector3(
          contactPos.x,
          Math.max(getGroundHeightAt(contactPos.x, contactPos.z), contactPos.y - 0.5),
          contactPos.z
        );
        spawnAreaExplosion(contactPos.clone().setY(Math.max(blastGroundPos.y + 0.6, contactPos.y)), blastR, { accentHex: p.colorHex });

        // 自機以外（ライバル機・対人VS の相手）の ATR: 爆発の範囲に自機がいればダメージ（距離で 55% まで減る）
        if (!p.isPlayer && !p.visualOnly && !mech.isDestroyed && gameModeState.screen === 'PLAYING') {
          const core = new THREE.Vector3(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z);
          const distToBlast = core.distanceTo(contactPos);
          if (distToBlast <= blastR) {
            const falloff = 1.0 - 0.45 * THREE.MathUtils.clamp(distToBlast / blastR, 0, 1);
            const dir = core.clone().sub(contactPos);
            dir.y = 0;
            if (dir.lengthSq() < 1e-6) dir.copy(impDir);
            else dir.normalize();
            const direct = directHit === mech;
            damagePlayer(p.damage * falloff, p.sourcePos, (p.impactForce || 0) * falloff, direct ? impDir : dir, p.attack || null, direct ? 'bullet' : 'blast');
            applyBlastLift(playerAsTarget, (p.impactForce || 0) * falloff);
          }
        }
        const ffaOwner = !p.isPlayer && vsFfa.on && !p.visualOnly && p.attack && p.attack.mech ? p.attack.mech.ownerUnit : undefined;      // 乱戦: AI の ATR の爆風は、撃った機体以外の AI にも
        for (let j = 0; (p.isPlayer || ffaOwner !== undefined) && j < enemies.length; j++) {
          const e = enemies[j];
          if (!e.alive || e === ffaOwner) continue;
          const core = getEnemyCoreCenter(e);
          const distToBlast = core.distanceTo(contactPos);
          if (distToBlast <= blastR) {
            const falloff = 1.0 - 0.45 * THREE.MathUtils.clamp(distToBlast / blastR, 0, 1);
            const dir = core.clone().sub(contactPos);
            dir.y = 0;
            if (dir.lengthSq() < 1e-6) dir.copy(impDir);
            else dir.normalize();
            netHitScope = p.isPlayer;
            damageEnemy(
              e,
              p.damage * falloff,
              core,
              p.colorHex,
              (p.impactForce || 0) * falloff,
              directHit === e && e.mech ? impDir : dir,
              directHit === e ? 'bullet' : 'blast',
              p.isPlayer ? null : p.attack
            );
            netHitScope = false;
            applyBlastLift(e, (p.impactForce || 0) * falloff);
          }
        }
      }
      if (p.trail) releaseVaporTrail(p.trail);
      disposeTracerMesh(p.mesh);
      projectiles.splice(i, 1);
    }
  }
}

function updateParticlesAndEffects(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.life -= dt;
    if (pt.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    pt.vy -= 9.5 * dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.z += pt.vz * dt;
  }

  for (let i = floatingLabels.length - 1; i >= 0; i--) {
    const lbl = floatingLabels[i];
    lbl.life -= dt;
    lbl.pos.y += lbl.vy * dt;
    if (lbl.life <= 0) floatingLabels.splice(i, 1);
  }

  for (let i = hitIndicators.length - 1; i >= 0; i--) {
    hitIndicators[i].life -= dt;
    if (hitIndicators[i].life <= 0) hitIndicators.splice(i, 1);
  }

  if (slashEffectTimer > 0) {
    slashEffectTimer = Math.max(0, slashEffectTimer - dt);
    const ratio = slashEffectTimer / 0.28;
    const sm = slashArcMech || mech;
    slashArcMesh.visible = !getBladeGun(slashArcMech ? modelViewer.rig : playerRig, sm, sm.lastSlashArm === 'LEFT' ? 'l' : 'r');   // ブレードのモデルがあれば、刃の軌跡（05j）で見せる
    slashArcMesh.position.set(sm.pos.x, sm.pos.y + MESSIAH_CORE_Y, sm.pos.z);
    slashArcMesh.rotation.z = sm.yaw + (sm.lastSlashArm === 'LEFT' ? 1 : -1) * (1.0 - ratio) * 1.4;
    slashArcMesh.material.opacity = ratio * 0.92;
  } else {
    slashArcMesh.visible = false;
    slashArcMesh.material.opacity = 0;
  }

  if (longTapPulse) {
    longTapPulse.life -= dt;
    if (longTapPulse.life <= 0) longTapPulse = null;
  }

  if (destroyFlashTimer > 0) {
    destroyFlashTimer = Math.max(0, destroyFlashTimer - dt);
  }

  updateGroundFrictionEffects(dt);
  updateAreaProps(dt);   // 壊れる小物（02e-arena-tokyo.js）
  updateTouchViz(dt);
}


// ---- 警戒射撃（安定射撃モードの固定中と、カバー中）-------------------------------------------------------------
// 警戒射撃範囲: レティクルを中心に、ロックオンできる範囲（RETICLE_RING_RADIUS_PX）の ALERT_FIRE_RANGE_MUL 倍の円（画面上）。
// 範囲内のメインターゲット以外の敵＝サブターゲット（15-overlay2d.js が専用のマーカーと距離を描く）。
// メインターゲットを撃てない（射線が通らない・射程外）腕は、範囲内で射程内（最大射程より遠いサブは撃たない）・射線の通るサブターゲットのうち、
// 自機に近いものを撃つ。狙う相手が変わると照準合わせは最初から（updateLockOnAndOrbitCamera）
const ALERT_FIRE_RANGE_MUL = 3;
const alertFire = {
  active: false,           // 警戒射撃範囲を出している（安定射撃モードの固定中・カバー中）
  radiusPx: 0,             // いまの半径（入ったときはロックオン範囲の円から広がる）
  grow: 0,                 // 広がるアニメーションの進み（0〜1）
  spin: 0,                 // 円の目盛り・点線の回転（ラジアン。一定の速さで回り続ける）
  captureRing: false,      // メインターゲットを捕まえる円になっている（ロックオンしていない間）＝光彩を付ける
  subs: [],                // サブターゲット（敵）
  arms: { LEFT: { target: null, dist: 0, sub: false }, RIGHT: { target: null, dist: 0, sub: false } },
  // 腕ごとの切り替えの待ち（秒）: メインを撃てる／撃てない状態が続いた時間、狙っているサブターゲットと撃てない時間
  hold: {
    LEFT: { main: null, sub: null, mainOkFor: 0, mainNgFor: 0, subNgFor: 0 },
    RIGHT: { main: null, sub: null, mainOkFor: 0, mainNgFor: 0, subNgFor: 0 }
  }
};
const ALERT_SWITCH_DELAY = 0.25;     // 撃てる／撃てないがこの時間続いたら狙う相手を切り替える（秒）
const ALERT_SUB_NEARER_M = 8;        // 狙っているサブターゲットより、これ以上近い相手がいたらすぐ切り替える（m）
const _alertTmp = new THREE.Vector3();

const ALERT_FIRE_SPIN_RATE = 0.45;   // 警戒射撃範囲の円の回る速さ（ラジアン/秒、時計回り）
const ALERT_FIRE_GROW_TIME = 0.35;   // 警戒射撃に入ったとき、ロックオン範囲の円から警戒射撃範囲へ広がる時間（秒）
function updateAlertFire(mainTarget, dt = 0) {
  const stance = gameModeState.screen === 'PLAYING' && !mech.isDestroyed && canAlertFire(mech);
  alertFire.active = stance;
  alertFire.grow = stance ? Math.min(1, alertFire.grow + dt / ALERT_FIRE_GROW_TIME) : 0;
  alertFire.spin = (alertFire.spin + dt * ALERT_FIRE_SPIN_RATE) % (Math.PI * 2);
  const g = 1 - Math.pow(1 - alertFire.grow, 3);   // はじめ速く、終わりはゆっくり
  alertFire.radiusPx = stance ? THREE.MathUtils.lerp(RETICLE_RING_RADIUS_PX, RETICLE_RING_RADIUS_PX * ALERT_FIRE_RANGE_MUL, g) : 0;
  alertFire.captureRing = stance && !mainTarget;
  alertFire.subs.length = 0;
  const mainDist = mainTarget ? mainTarget.pos.distanceTo(mech.pos) : 0;
  for (const key of ['LEFT', 'RIGHT']) { const a = alertFire.arms[key]; a.target = mainTarget; a.dist = mainDist; a.sub = false; }
  if (!stance || !mainTarget) for (const key of ['LEFT', 'RIGHT']) { const o = alertFire.hold[key]; o.main = null; o.sub = null; o.subNgFor = 0; }
  if (!stance) return;
  const { w, h } = getViewportSize();
  const cx = w * layoutState.currentReticleFracX, cy = h * 0.5;
  const cand = [];
  for (const e of enemies) {
    if (!e.alive || e === mainTarget || !isInStableArc(mech, e)) continue;
    _alertTmp.copy(getEnemyCoreCenter(e)).project(camera);
    if (_alertTmp.z < -1 || _alertTmp.z > 1) continue;
    const sd = Math.hypot((_alertTmp.x * 0.5 + 0.5) * w - cx, (-_alertTmp.y * 0.5 + 0.5) * h - cy);
    if (sd <= alertFire.radiusPx) cand.push({ e, sd });
  }
  cand.sort((a, b) => a.sd - b.sd);
  for (const c of cand) alertFire.subs.push(c.e);
  if (!mainTarget) return;
  for (const key of ['LEFT', 'RIGHT']) {
    const wpn = WEAPONS[mech.equippedArms[key]];
    if (!wpn || wpn.isMelee) continue;
    const a = alertFire.arms[key], hold = alertFire.hold[key];
    // メインを撃てる = 射程内で射線が通る。一瞬だけ塞がった・通っただけでは切り替えない（照準合わせがやり直しになるため）
    const mainPath = computeShotPath(key, wpn, mainTarget, mech);
    const mainOk = mainDist >= wpn.minRange && mainDist <= wpn.maxRange && isInStableArc(mech, mainTarget) && Boolean(mainPath && mainPath.clear);
    if (hold.main !== mainTarget) { hold.main = mainTarget; hold.mainOkFor = 0; hold.mainNgFor = ALERT_SWITCH_DELAY; }
    hold.mainOkFor = mainOk ? hold.mainOkFor + dt : 0;
    hold.mainNgFor = mainOk ? 0 : hold.mainNgFor + dt;
    if (!hold.sub && hold.mainNgFor < ALERT_SWITCH_DELAY) continue;
    if (hold.sub && hold.mainOkFor >= ALERT_SWITCH_DELAY) { hold.sub = null; continue; }
    if (!hold.sub && mainOk) continue;
    // 近い順に、射程内（最小射程〜最大射程。安定射撃モードでも最大射程より遠いサブは撃たない）で射線が通るものを撃つ
    const inRange = (d) => d >= wpn.minRange && d <= wpn.maxRange;
    const clearTo = (e) => { const sp = computeShotPath(key, wpn, e, mech); return Boolean(sp && sp.clear); };
    let best = null, bestD = Infinity;
    for (const e of alertFire.subs) {
      const d = e.pos.distanceTo(mech.pos);
      if (d < bestD && inRange(d) && clearTo(e)) { best = e; bestD = d; }
    }
    // いま狙っているサブターゲットは、はっきり近い相手がいるか、しばらく撃てなくなるまで変えない
    const cur = hold.sub;
    if (cur && cur !== best) {
      const curD = cur.alive && cur !== mainTarget ? cur.pos.distanceTo(mech.pos) : Infinity;
      const curOk = inRange(curD) && alertFire.subs.includes(cur) && clearTo(cur);
      hold.subNgFor = curOk ? 0 : hold.subNgFor + dt;
      if (inRange(curD) && hold.subNgFor < ALERT_SWITCH_DELAY && !(best && bestD < curD - ALERT_SUB_NEARER_M)) { best = cur; bestD = curD; }
    }
    if (best !== cur) hold.subNgFor = 0;
    else if (best && alertFire.subs.includes(best) && clearTo(best)) hold.subNgFor = 0;
    hold.sub = best;
    if (best) { a.target = best; a.dist = bestD; a.sub = true; }
  }
}
function isAlertFiringAt(e) {
  return (alertFire.arms.LEFT.sub && alertFire.arms.LEFT.target === e) || (alertFire.arms.RIGHT.sub && alertFire.arms.RIGHT.target === e);
}
function isAlertFiring() { return alertFire.arms.LEFT.sub || alertFire.arms.RIGHT.sub; }
