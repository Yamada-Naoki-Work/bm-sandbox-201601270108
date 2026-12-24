// ============================================================================
// 11h-melee.js
// 近接攻撃: タップで踏み込み（向きはその瞬間に固定）→ 刃が届く時間に、前方の範囲にいれば当たる
//  - タップした瞬間の相手の場所へ踏み込む。そのあと相手が動いても、機体（進む向き・体の向き・刃）は追わない。
//    m.yaw（視点・ロックオン・頭）は追い続ける。体の向きは getMechBodyYaw(m)
//  - だから受ける側は、刃が届く前にブースト移動すれば避けられる
//  - 時間はモーション（05f の FRAME_SPIN）と同じ時計（m.melee.t）。MELEE_WINDUP（タップから刃が届き始めるまで）を変えると、両方一緒に伸び縮みする
//  - 近接武器を足すときは MELEE_ATTACKS に1行と、05f に専用のモーション
// 主な定義: MELEE_ATTACKS, getMechBodyYaw, isMeleeAttacking, getMeleeRate, startMeleeAttack, cancelMeleeAttack, updateMeleeAttack, getMeleeArmSwing
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// 時間は秒（MELEE_WINDUP が hit[0] と同じときの値）。coil: 溜め（このあいだは MELEE_COIL_SPEED の速さ、終わりに一気に加速）、
// hit: 刃が当たる時間、release: 体の向きが視点へ戻り始める、width: 横へ届く幅（MELEE_HIT_WIDTH に対する割合。杭は細い）
const MELEE_ATTACKS = {
  BL: { coil: 0.14, hit: [0.54, 0.64], release: 0.80, width: 1 },
  PB: { coil: 0.12, hit: [PILE_FIRE_DELAY, PILE_FIRE_DELAY + 0.07], release: 0.78, width: 0.2 }
};
const MELEE_CRESCENT_LEAD = 0.05;      // 三日月を、刃が届く時間よりこれだけ早く走らせる（秒）
const MELEE_COIL_SPEED = 0.4;          // 溜めのあいだの速さ（踏み込みに対する割合）
const MELEE_DASH_MIN_SPEED = 8;        // 目の前の相手にも、これだけは踏み込む（m/秒）
const MELEE_BODY_RETURN = 0.22;        // 体の向きが視点の向きへ戻る時間（秒）
const MELEE_HIT_HEIGHT = 4.5;          // 当たる高さの差（m）
const MELEE_HIT_KEEP = 0.3;            // 当たったとき、踏み込みの速さのうち残る割合
const MELEE_LEAP_HEIGHT = 1.5;         // 相手との高さの差がこれを超えたら、跳んで（降りて）踏み込む（m）

function getMeleeAttack(m) { return MELEE_ATTACKS[m.melee && m.melee.weapon] || MELEE_ATTACKS.BL; }
function getMeleeRate() { return MELEE_ATTACKS.BL.hit[0] / Math.max(0.1, MECH_PARAMS.MELEE_WINDUP); }
// 体（腰から下・胴・腕）の向き。近接攻撃のあいだは、タップした瞬間の向きのまま
function getMechBodyYaw(m) { const a = m.melee; return a ? m.yaw + wrapAngle(a.yaw - m.yaw) * a.hold : m.yaw; }
// 踏み込みから刃が通り過ぎるまで（前への操作・射撃はできない）
function isMeleeAttacking(m) { const a = m.melee; return Boolean(a && !a.off && a.t < getMeleeAttack(m).hit[1]); }

// 踏み込みを合わせる時刻（秒）: 刃が当たる時間の初めのほう
function getMeleeContactTime(A) { return (A.hit[0] + (A.hit[1] - A.hit[0]) * 0.35) / getMeleeRate(); }
// 溜め → 加速の2段で、dist だけ進んで刃が届くような加速後の速さ
function solveMeleeDashSpeed(m, A, dist) {
  const rate = getMeleeRate(), tc = A.coil / rate, T = getMeleeContactTime(A);
  const k = Math.max(0.01, m.isGrounded ? MECH_PARAMS.BOOST_DRAG * tuning.groundDragFactor : MECH_PARAMS.AIR_DASH_DRAG);
  const run = (t) => (1 - Math.exp(-k * t)) / k;
  const c = MELEE_COIL_SPEED, unit = c * run(tc) + run(T - tc);
  return { v: THREE.MathUtils.clamp(Math.max(0, dist - MECH_PARAMS.MELEE_STOP_DIST) / unit, MELEE_DASH_MIN_SPEED, MECH_PARAMS.MELEE_DASH_MAX_SPEED), T };
}

// target: 相手（ビューワーでは null で、dist だけ渡す）
function startMeleeAttack(m, arm, weapon, target, dist = 10) {
  const A = MELEE_ATTACKS[weapon] || MELEE_ATTACKS.BL, rate = getMeleeRate(), mul = getBoostThrustMultiplier(m);
  let dy = 0, yaw = m.yaw;
  if (target) {
    // 地上の敵メカ・ドローンは、歩く分だけ先を狙う（歩くだけでは避けられない）。メサイアにはタップした瞬間の場所だけを狙う
    const lead = target.mech || target.isPlayerTarget ? 0 : getMeleeContactTime(A);
    const dx = target.pos.x + target.vel.x * lead - m.pos.x, dz = target.pos.z + target.vel.z * lead - m.pos.z;
    dy = target.pos.y - m.pos.y;
    dist = Math.hypot(dx, dz);
    if (dist > 0.01) yaw = Math.atan2(-dx, -dz);
    if (!lead) m.yaw = yaw;
  }
  const leap = !m.isGrounded || dy > MELEE_LEAP_HEIGHT;
  if (leap) m.isGrounded = false;
  const { v, T } = solveMeleeDashSpeed(m, A, dist);
  m.melee = { weapon, arm, target, t: 0, yaw, speed: v * mul, hold: 1, burst: false, struck: false, off: false };
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  m.vel.x = fx * v * mul * MELEE_COIL_SPEED;
  m.vel.z = fz * v * mul * MELEE_COIL_SPEED;
  if (leap) m.vel.y = THREE.MathUtils.clamp(dy / T + MECH_PARAMS.MECH_GRAVITY * T / 2, -26, 26);
  m.state = 'MELEE';
  m.boostSource = 'NONE';
  m.stateTimer = A.hit[1] / rate;
  m.meleeSwingTimer = 0.34;
  m[arm === 'LEFT' ? 'leftMeleeSwingTimer' : 'rightMeleeSwingTimer'] = 0.34;
  m.lastSlashArm = arm;
}
// 対人VS の参加側: 相手機の見た目だけ（位置と当たりはホストが決める）
function mirrorMeleeAttack(m, arm) {
  m.melee = { weapon: m.equippedArms[arm], arm, target: null, t: 0, yaw: m.yaw, speed: 0, hold: 1, burst: true, struck: true, off: false, mirror: true };
  m.meleeSwingTimer = m[arm === 'LEFT' ? 'leftMeleeSwingTimer' : 'rightMeleeSwingTimer'] = 0.34;
  m.lastSlashArm = arm;
}
// 途中でやめる（フリック・逆噴射・撃破）。刃は光らず、体の向きはすぐ戻る
function cancelMeleeAttack(m) {
  const a = m.melee;
  if (!a || a.off || a.t >= getMeleeAttack(m).hit[1]) return;
  a.off = true;
  limitMeleeSpeed(m);
}
// 撃破されたら全部忘れる。振りの残り時間は姿勢の計算の中で減るので、撃破中は止まる。残すと、再出撃した瞬間に斬撃の動きが始まる
function clearMeleeState(m) {
  m.melee = null;
  m.meleeSwingTimer = m.leftMeleeSwingTimer = m.rightMeleeSwingTimer = 0;
}
// 遠くから踏み込むほど速いので、外したときに滑りすぎないよう抑える
function limitMeleeSpeed(m) {
  const v = Math.hypot(m.vel.x, m.vel.z), k = v > MECH_PARAMS.MELEE_MISS_SPEED ? MECH_PARAMS.MELEE_MISS_SPEED / v : 1;
  m.vel.x *= k; m.vel.z *= k;
}

// 相手が刃の届く範囲にいるか: 機体から前へ MELEE_REACH の線から、横幅＋相手の半径まで
function isInMeleeReach(m, a, target) {
  const dx = target.pos.x - m.pos.x, dz = target.pos.z - m.pos.z, s = Math.sin(a.yaw), c = Math.cos(a.yaw);
  const f = -dx * s - dz * c, r = dx * c - dz * s;
  if (Math.abs(target.pos.y + getUnitCoreY(target) - m.pos.y - getUnitCoreY(m)) > MELEE_HIT_HEIGHT) return false;
  const near = THREE.MathUtils.clamp(f, 0, MECH_PARAMS.MELEE_REACH);
  return Math.hypot(f - near, r) <= MECH_PARAMS.MELEE_HIT_WIDTH * getMeleeAttack(m).width + (target.isPlayerTarget ? getUnitHitRadius(mech) : getUnitHitRadius(target));
}
function getMeleeTargetCore(t) { return t.isPlayerTarget ? new THREE.Vector3(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z) : getEnemyCoreCenter(t).clone(); }
function strikeMelee(m, a) {
  a.struck = true;
  spawnMeleeHit(a.weapon, getMeleeTargetCore(a.target), new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw)), m.isLocal);   // 14d-melee-fx.js
  hitMeleeTarget(m, a.target, a.arm, a.weapon, new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw)));   // 11b-mech-commands.js
  m.vel.x *= MELEE_HIT_KEEP; m.vel.z *= MELEE_HIT_KEEP;   // 勢いを相手に渡して止まる（空振りなら、そのまま滑り抜ける）
  if (m.isLocal) kickSpringCamera(0, 0, -3.5);
}

// 固定ステップごと（simulateMech から、移動の前）
function updateMeleeAttack(dt, m) {
  if (m.isDestroyed) { clearMeleeState(m); return; }
  const a = m.melee;
  if (!a) return;
  if (m.equippedArms[a.arm] !== a.weapon) cancelMeleeAttack(m);   // 持ち替えたら取り消し
  const A = getMeleeAttack(m), prev = a.t;
  a.t += dt * getMeleeRate();
  // 溜め終わり: 一気に加速する
  if (!a.off && !a.burst && a.t >= A.coil) {
    a.burst = true;
    const dv = a.speed * (1 - MELEE_COIL_SPEED), fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw), kick = THREE.MathUtils.clamp(dv / THRUSTER_KICK_DV * 1.6, 0.5, THRUSTER_KICK_MAX);
    m.vel.x += fx * dv; m.vel.z += fz * dv;
    m.thrusterKick = Math.max(m.thrusterKick || 0, kick);
    m.thrusterFlash = Math.max(m.thrusterFlash || 0, kick);
    if (!m.thrusterKickDir) m.thrusterKickDir = new THREE.Vector3();
    m.thrusterKickDir.set(fx, 0, fz);
    m.thrusterKickSerial = (m.thrusterKickSerial || 0) + 1;
    m.thrusterKickType = 'TAP';
    if (m.isLocal) kickSpringCamera(0, 0, 7.2);
  }
  // 見た目だけ: 三日月は刃が届く少し前から。対人VS の参加側の相手機は、当たりをホストが決めるので、範囲にいれば命中のエフェクトだけ出す
  if (!a.off && a.weapon === 'BL' && prev < A.hit[0] - MELEE_CRESCENT_LEAD && a.t >= A.hit[0] - MELEE_CRESCENT_LEAD) spawnBladeCrescent(m, a.yaw, a.arm === 'RIGHT');
  if (a.mirror && !a.off && prev < A.hit[0] && a.t >= A.hit[0] && !mech.isDestroyed && isInMeleeReach(m, a, playerAsTarget)) spawnMeleeHit(a.weapon, getMeleeTargetCore(playerAsTarget), new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw)));
  // 刃が通っているあいだに範囲へ入っていれば当たる（1回だけ）
  if (!a.off && !a.struck && a.t >= A.hit[0]) {
    if (prev < A.hit[0] && m.isLocal) {
      if (a.weapon === 'PB') { kickSpringCamera(0, 0.6, -9); triggerHaptic(WEAPONS.PB.vibrate); }
      else slashEffectTimer = 0.28;
      if (a.weapon === 'BL' && !getBladeGun(playerRig, m, a.arm === 'LEFT' ? 'l' : 'r')) playMechSound('blade', m);   // ブレードのモデルがあれば、刃が光る瞬間に鳴らす（05j）
    }
    const t = a.target;
    if (t && t.alive && isInMeleeReach(m, a, t)) strikeMelee(m, a);
    else if (a.t >= A.hit[1]) {
      a.struck = true;
      limitMeleeSpeed(m);
      if (t && t.alive) {      // 避けられた
        if (m.isLocal) showActionFeedback(tx('fb.melee_miss'), bmCss('slate-300'));
        else if (t.isPlayerTarget) showActionFeedback(tx('fb.melee_dodged'), bmCss('sky-400'));
      }
    }
  }
  // 体の向きを視点の向きへ戻す
  if (a.off || a.t >= A.release) {
    a.hold = Math.max(0, a.hold - dt * getMeleeRate() / (a.off ? MELEE_BODY_RETURN * 0.5 : MELEE_BODY_RETURN));
    if (a.hold <= 0) m.melee = null;
  }
}

// 以前の機体（箱の機体）の、斬る腕の振り。0〜1
function getMeleeArmSwing(m, arm) {
  const a = m.melee;
  if (!a || a.arm !== arm || a.off) return 0;
  const x = (a.t - 0.30) / 0.36;
  return x > 0 && x < 1 ? Math.sin(x * Math.PI) : 0;
}
