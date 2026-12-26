// ============================================================================
// 11h-melee.js
// 近接攻撃: タップで踏み込み（向きはその瞬間に固定）→ 刃が届く時間に、前方の範囲にいれば当たる
//  - タップした瞬間の相手の場所へ踏み込む。そのあと相手が動いても、機体（進む向き・体の向き・刃）は追わない。
//    m.yaw（視点・ロックオン・頭）は追い続ける。体の向きは getMechBodyYaw(m)
//  - だから受ける側は、刃が届く前にブースト移動すれば避けられる
//  - 時間はモーション（05f の FRAME_SPIN）と同じ時計（m.melee.t）。MELEE_WINDUP（タップから刃が届き始めるまで）を変えると、両方一緒に伸び縮みする
//  - 連続技: 両腕が近接武器なら、攻撃の途中のタップを先行入力として覚え（a.next）、刃が通り過ぎたあと（link）に反対の腕で続ける。
//    そのとき相手の場所へ向き直り、またそこで向きを固定する。当たる時間・範囲・威力は武器ごとの値のまま（違うのは動きだけ）
//  - ヒットストップ: 当たった瞬間、攻撃した機体だけが MELEE_HIT_STOP 秒止まる（位置・姿勢・攻撃の時計）。相手・弾・エフェクト・カメラなど周りの時間は進む。
//    フリック・逆噴射・吹き飛び・撃破では、そこで終わる
//  - 近接武器を足すときは MELEE_ATTACKS に1行と、05f に専用のモーション
// 主な定義: MELEE_ATTACKS, getMechBodyYaw, isMeleeAttacking, isMeleeHitStopped, getMeleeRate, queueMeleeCombo, startMeleeAttack, cancelMeleeAttack, updateMeleeAttack, getMeleeArmSwing
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// 時間は秒（MELEE_WINDUP が hit[0] と同じときの値）。coil: 溜め（このあいだは MELEE_COIL_SPEED の速さ、終わりに一気に加速）、
// hit: 刃が当たる時間、release: 体の向きが視点へ戻り始める、link: 反対の腕の連続技へつなぐ、width: 横へ届く幅（MELEE_HIT_WIDTH に対する割合。杭は細い）、stop: 当たったときに止まる長さ（MELEE_HIT_STOP に対する割合）
const MELEE_ATTACKS = {
  BL: { coil: 0.14, hit: [0.54, 0.64], release: 0.80, link: 0.70, width: 1, stop: 1 },
  PB: { coil: 0.12, hit: [PILE_FIRE_DELAY, PILE_FIRE_DELAY + 0.07], release: 0.78, link: 0.62, width: 0.2, stop: 1.4 }
};
const MELEE_COMBO_OPEN = 0.2;          // 連続技の先行入力を受け付け始める時刻（秒）。それより早い連打は無視する
const MELEE_CRESCENT_LEAD = 0.05;      // 三日月を、刃が届く時間よりこれだけ早く走らせる（秒）
const MELEE_COIL_SPEED = 0.4;          // 溜めのあいだの速さ（踏み込みに対する割合）
const MELEE_DASH_MIN_SPEED = 3;        // 目の前の相手にも、これだけは踏み込む（m/秒）
const MELEE_BODY_RETURN = 0.22;        // 体の向きが視点の向きへ戻る時間（秒）
const MELEE_HIT_HEIGHT = 4.5;          // 当たる高さの差（m）
const MELEE_HIT_KEEP = 0.45;           // 当たったとき、踏み込みの速さのうち残る割合。ヒットストップのあと、この勢いで前へ滑る
const MELEE_SLIDE = [9, 14];           // その速さの下限と上限（m/秒）。近くから斬っても少しは滑り、遠くから踏み込んでも滑りすぎない
const MELEE_SLIDE_PASSED = 0.75;       // 相手が後ろへ抜けたときに、1刻みごとに残る速さの割合
const MELEE_SLIDE_GAP = 1.9;           // 相手がその場に残っているとき、滑って近づいてよい間合い（m）
const MELEE_COMBO_STOP = 1.3;          // 連続技の続きの一撃は、ヒットストップをこれだけ長く（倍）
// 届くと決まったのに間合い（MELEE_STOP_DIST）より離れていれば、当てる前に詰めきる（相手が下がった・踏み込みが足りないとき）。当たるかどうかは、届いた瞬間に決まっている
const MELEE_CLOSE_SLACK = 0.35;        // 間合いからこれだけ離れていても、詰めずに当てる（m）
const MELEE_CLOSE_STEPS = 3;           // 詰めるのに使う刻み（1/60秒）
const MELEE_CLOSE_SPEED = 70;          // 詰める速さの上限（m/秒）
const MELEE_LEAP_HEIGHT = 1.5;         // 相手との高さの差がこれを超えたら、跳んで（降りて）踏み込む（m）

function getMeleeAttack(m) { return MELEE_ATTACKS[m.melee && m.melee.weapon] || MELEE_ATTACKS.BL; }
function getMeleeRate() { return MELEE_ATTACKS.BL.hit[0] / Math.max(0.1, MECH_PARAMS.MELEE_WINDUP); }
// 体（腰から下・胴・腕）の向き。近接攻撃のあいだは、タップした瞬間の向きのまま
function getMechBodyYaw(m) { const a = m.melee; return a ? m.yaw + wrapAngle(a.yaw - m.yaw) * a.hold : m.yaw; }
// 踏み込みから刃が通り過ぎるまで（前への操作・射撃はできない）
function isMeleeAttacking(m) { const a = m.melee; return Boolean(a && !a.off && (a.t < getMeleeAttack(m).hit[1] || a.stop > 0)); }
// ヒットストップで止まっているか（姿勢の計算と移動を飛ばす。当たった刻みの姿勢を出してから止める）
function isMeleeHitStopped(m) { const a = m.melee; return Boolean(a && a.stop > 0 && a.frozen && !m.blow && !m.isDestroyed); }
function startMeleeHitStop(m, a) {
  a.stop = MECH_PARAMS.MELEE_HIT_STOP * getMeleeAttack(m).stop * (a.combo ? MELEE_COMBO_STOP : 1);
  if (a.stop <= 0 || a.mirror) return;
  a.keep = m.vel.clone();      // 止まる前の速さ。終わったら戻す
  m.vel.set(0, 0, 0);
  if (m.state === 'MELEE') m.stateTimer += a.stop;
}
function endMeleeHitStop(m) {
  const a = m.melee;
  if (!a || !(a.stop > 0)) return;
  a.stop = 0; a.frozen = false;
  if (a.keep) { m.vel.add(a.keep); a.keep = null; }
}

// ---------------------------------------------------------------- 連続技
const getOtherArm = (arm) => (arm === 'LEFT' ? 'RIGHT' : 'LEFT');
// 近接武器の腕が使えるようになるまでの時間（秒）
function getMeleeArmWait(m, arm) {
  const s = arm === 'LEFT' ? m.lock.left : m.lock.right, w = WEAPONS[m.equippedArms[arm]];
  return s.recoilTimer + (s.pendingReload ? w.reloadTime : s.reloadTimer);
}
// 途中のタップで、反対の腕の近接攻撃を続けて出せるなら覚える（つなぐ時刻までに再装填が終わるなら受け付ける）。受け付けたら true
function queueMeleeCombo(m) {
  if (!canQueueMeleeCombo(m)) return false;
  if (!m.melee.next) m.melee.next = getOtherArm(m.melee.arm);
  return true;
}
// いまのタップを連続技として受け付けるか（もう覚えているときも true）
function canQueueMeleeCombo(m) {
  const a = m.melee;
  if (!a || a.off || a.mirror || a.t < MELEE_COMBO_OPEN) return false;
  if (a.next) return true;
  const arm = getOtherArm(a.arm), w = WEAPONS[m.equippedArms[arm]], t = m.lock.lockedTarget;
  if (!w || !w.isMelee || !t || !t.alive || t.pos.distanceTo(m.pos) > w.maxRange) return false;
  if (getMeleeArmWait(m, arm) > Math.max(0, getMeleeAttack(m).link - a.t) / getMeleeRate() + SIM_DT) return false;
  return true;
}
// つなぐ時刻になった: 反対の腕で続ける。始まったら true
function linkMeleeCombo(m, a) {
  const arm = a.next;
  if (!a.target) { startMeleeAttack(m, arm, m.equippedArms[arm], null, 6, true); return true; }      // ビューワー
  const w = WEAPONS[m.equippedArms[arm]], t = m.lock.lockedTarget;
  if (!w || !w.isMelee || !t || !t.alive || t.pos.distanceTo(m.pos) > w.maxRange) { a.next = null; return false; }
  if (getMeleeArmWait(m, arm) > 0) return false;      // もう少しで使える: 待つ
  beginArmMelee(m, arm, t, true);      // 11b-mech-commands.js
  return true;
}
// 吹き飛んでいるメサイア（11j-knockdown.js）は操作できないので、T 秒後にいる場所を狙う。ふつうの相手なら null（いまの場所を狙う）
function predictBlownTarget(target, T) {
  const tm = target.isPlayerTarget ? mech : target.mech, b = tm && tm.blow;
  if (!b || b.dead) return null;
  const p = tm.pos.clone(), v = tm.vel.clone();
  let hits = b.hits, ground = tm.isGrounded;
  for (let t = 0; t < T; t += SIM_DT) {
    if (ground) { const s = Math.hypot(v.x, v.z), k = s > 0.01 ? Math.max(0, 1 - MECH_PARAMS.KNOCKDOWN_SLIDE_DECEL * SIM_DT / s) : 0; v.x *= k; v.z *= k; v.y = 0; } else v.y -= MECH_PARAMS.MECH_GRAVITY * SIM_DT;
    p.addScaledVector(v, SIM_DT);
    const g = getGroundHeightAt(p.x, p.z);
    if (!ground && p.y <= g && v.y < 0) {
      p.y = g; ground = hits > 0;
      if (hits < 2) { v.x *= BLOW_BOUNCE[0]; v.z *= BLOW_BOUNCE[0]; }
      v.y = hits === 0 ? BLOW_BOUNCE[1] : 0; hits++;
    }
  }
  return p;
}

// 踏み込みを合わせる時刻（秒）: 刃が届き始める瞬間。当たりはこの瞬間に出て、そこで止まる（遅い時刻に合わせると、遠くから踏み込むほど手前で止まる）
function getMeleeContactTime(A) { return A.hit[0] / getMeleeRate(); }
// 溜め → 加速の2段で、dist だけ進んで刃が届くような加速後の速さ
function solveMeleeDashSpeed(m, A, dist) {
  const rate = getMeleeRate(), tc = A.coil / rate, T = getMeleeContactTime(A) - 1.5 * SIM_DT;      // 当たりは移動の前に見るので、その分だけ早く着く
  const k = Math.max(0.01, m.isGrounded ? MECH_PARAMS.BOOST_DRAG * tuning.groundDragFactor : MECH_PARAMS.AIR_DASH_DRAG);
  const run = (t) => (1 - Math.exp(-k * t)) / k;
  const c = MELEE_COIL_SPEED, unit = c * run(tc) + run(T - tc);
  return { v: THREE.MathUtils.clamp(Math.max(0, dist - MECH_PARAMS.MELEE_STOP_DIST) / unit, MELEE_DASH_MIN_SPEED, MECH_PARAMS.MELEE_DASH_MAX_SPEED), T };
}

// target: 相手（ビューワーでは null で、dist だけ渡す）。combo: 反対の腕からの続き（ブレードは低く跳んで距離を詰める）
function startMeleeAttack(m, arm, weapon, target, dist = 10, combo = false) {
  const A = MELEE_ATTACKS[weapon] || MELEE_ATTACKS.BL, rate = getMeleeRate(), mul = getBoostThrustMultiplier(m);
  let dy = 0, yaw = m.yaw;
  if (target) {
    // 地上の敵メカ・ドローンは、歩く分だけ先を狙う（歩くだけでは避けられない）。メサイアにはタップした瞬間の場所だけを狙う
    const lead = target.mech || target.isPlayerTarget ? 0 : getMeleeContactTime(A);
    const at = predictBlownTarget(target, getMeleeContactTime(A)) || target.pos;
    const dx = at.x + target.vel.x * lead - m.pos.x, dz = at.z + target.vel.z * lead - m.pos.z;
    dy = at.y - m.pos.y;
    dist = Math.hypot(dx, dz);
    if (dist > 0.01) yaw = Math.atan2(-dx, -dz);
    // 踏み込む向きは体（m.melee.yaw）が持つ。自機の視点は飛ばさず、カメラの追尾に任せる（連続技で大きく向き直るときに画面が飛ばない）
    if (!lead && (!m.isLocal || Math.abs(wrapAngle(yaw - m.yaw)) < 0.05)) m.yaw = yaw;
  }
  const leap = !m.isGrounded || dy > MELEE_LEAP_HEIGHT || (combo && weapon === 'BL');
  if (leap) m.isGrounded = false;
  const { v, T } = solveMeleeDashSpeed(m, A, dist);
  m.melee = { weapon, arm, target, combo, next: null, t: 0, yaw, speed: v * mul, hold: 1, burst: false, struck: false, off: false };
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
  const p = m.melee, combo = Boolean(p && !p.off && p.arm !== arm && p.t > MELEE_COMBO_OPEN);      // 反対の腕の途中から始まれば、連続技の動き
  m.melee = { combo, next: null, weapon: m.equippedArms[arm], arm, target: null, t: 0, yaw: m.yaw, speed: 0, hold: 1, burst: true, struck: true, off: false, mirror: true };
  m.meleeSwingTimer = m[arm === 'LEFT' ? 'leftMeleeSwingTimer' : 'rightMeleeSwingTimer'] = 0.34;
  m.lastSlashArm = arm;
}
// 途中でやめる（フリック・逆噴射・撃破）。刃は光らず、体の向きはすぐ戻る
function cancelMeleeAttack(m) {
  const a = m.melee;
  if (a) { a.next = null; endMeleeHitStop(m); }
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
  if (guardMeleeStrike(m, a.target, new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw)))) return;      // 正面の盾に弾き返された（11i-shield-guard.js）
  spawnMeleeHit(a.weapon, getMeleeTargetCore(a.target), new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw)), m.isLocal, a);   // 14d-melee-fx.js
  hitMeleeTarget(m, a.target, a.arm, a.weapon, new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw)));   // 11b-mech-commands.js
  // 勢いの一部を残し、刃を振り抜きながら前へ滑る（空振りなら、そのまま滑り抜ける）
  const slide = THREE.MathUtils.clamp(Math.max(a.speed, Math.hypot(m.vel.x, m.vel.z)) * MELEE_HIT_KEEP, ...MELEE_SLIDE);
  m.vel.x = -Math.sin(a.yaw) * slide; m.vel.z = -Math.cos(a.yaw) * slide;
  a.slide = true;
  startMeleeHitStop(m, a);
  if (m.isLocal) kickSpringCamera(0, a.combo ? -4 : 0, a.combo ? -5 : -3.5);      // 続きの一撃は、振り下ろす分だけ沈む
}

// 当てる前に、間合いまで詰める。まだ詰めている途中なら true
function closeMeleeGap(m, a, t) {
  const dx = t.pos.x - m.pos.x, dz = t.pos.z - m.pos.z, d = Math.hypot(dx, dz), gap = d - MECH_PARAMS.MELEE_STOP_DIST;
  if (!a.close) a.close = MELEE_CLOSE_STEPS + 1;
  if (--a.close <= 0 || gap <= MELEE_CLOSE_SLACK) return false;
  const v = Math.min(MELEE_CLOSE_SPEED, gap / (a.close * SIM_DT));
  m.vel.x = dx / d * v; m.vel.z = dz / d * v;
  return true;
}
// 踏み込みの途中: 向かってくる相手を追い越さない（刃が届く前に、間合いまで来たら進むのをやめる）。向きは変えないので、避けやすさは変わらない
function holdMeleeDash(m, a) {
  const t = a.target;
  if (!t || !t.alive) return;
  const dx = t.pos.x - m.pos.x, dz = t.pos.z - m.pos.z, fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw), f = dx * fx + dz * fz;
  if (f < -1 || Math.abs(dx * fz - dz * fx) > MECH_PARAMS.MELEE_HIT_WIDTH + getUnitHitRadius(t.isPlayerTarget ? mech : t)) return;
  const v = m.vel.x * fx + m.vel.z * fz, max = Math.max(0, f - MECH_PARAMS.MELEE_STOP_DIST) / SIM_DT + Math.max(0, t.vel.x * fx + t.vel.z * fz);
  if (v > max) { m.vel.x -= fx * (v - max); m.vel.z -= fz * (v - max); }
}
// 当てたあとの滑り: 相手が吹き飛ばずに残っていれば、めり込む手前で止まる。すれ違って後ろへ抜けられたら、離れていかないようにすぐ止まる
function limitMeleeSlide(m, a) {
  const t = a.target;
  if (!t || !t.alive) return;
  const dx = t.pos.x - m.pos.x, dz = t.pos.z - m.pos.z, d = Math.hypot(dx, dz), tv = t.vel || m.vel;
  if (d < 0.01 || d > 8) return;
  if (-dx * Math.sin(a.yaw) - dz * Math.cos(a.yaw) < 0) { m.vel.x *= MELEE_SLIDE_PASSED; m.vel.z *= MELEE_SLIDE_PASSED; return; }
  const ux = dx / d, uz = dz / d, v = m.vel.x * ux + m.vel.z * uz, max = Math.max(0, tv.x * ux + tv.z * uz) + Math.max(0, d - MELEE_SLIDE_GAP) * 9;      // 相手も離れていくなら、その分は付いていける
  if (v > max) { m.vel.x -= ux * (v - max); m.vel.z -= uz * (v - max); }
}
// 固定ステップごと（simulateMech から、移動の前）
function updateMeleeAttack(dt, m) {
  if (m.isDestroyed) { clearMeleeState(m); return; }
  const a = m.melee;
  if (!a) return;
  if (m.equippedArms[a.arm] !== a.weapon) cancelMeleeAttack(m);   // 持ち替えたら取り消し
  if (a.stop > 0) {      // ヒットストップ: 攻撃の時計を進めない
    a.frozen = true; a.stop -= dt;
    if (a.stop > 1e-6) return;
    a.stop = 1e-6; endMeleeHitStop(m);
  }
  if (a.slide) limitMeleeSlide(m, a);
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
  if (!a.off && a.burst && !a.struck && !a.mirror && a.t < A.hit[0]) holdMeleeDash(m, a);
  // 見た目だけ: 三日月は刃が届く少し前から。対人VS の参加側の相手機は、当たりをホストが決めるので、範囲にいれば命中のエフェクトだけ出す
  if (!a.off && a.weapon === 'BL' && prev < A.hit[0] - MELEE_CRESCENT_LEAD && a.t >= A.hit[0] - MELEE_CRESCENT_LEAD) spawnBladeCrescent(m, a.yaw, a.arm === 'RIGHT', a.combo);
  if (a.mirror && !a.off && prev < A.hit[0] && a.t >= A.hit[0] && !mech.isDestroyed && isInMeleeReach(m, a, playerAsTarget)) {
    const dir = new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw));
    if (isMeleeGuarded(playerAsTarget, dir)) { a.off = true; showMeleeGuard(mech, dir); }      // 弾き飛ばされる動きはホストから届く
    else { spawnMeleeHit(a.weapon, getMeleeTargetCore(playerAsTarget), new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw)), false, a); startMeleeHitStop(m, a); }
  }
  // 刃が通っているあいだに範囲へ入っていれば当たる（1回だけ）
  if (!a.off && !a.struck && a.t >= A.hit[0]) {
    if (prev < A.hit[0] && m.isLocal) {
      if (a.weapon === 'PB') { kickSpringCamera(0, 0.6, -9); triggerHaptic(WEAPONS.PB.vibrate); }
      else slashEffectTimer = 0.28;
      if (a.weapon === 'BL' && !getBladeGun(playerRig, m, a.arm === 'LEFT' ? 'l' : 'r')) playMechSound('blade', m);   // ブレードのモデルがあれば、刃が光る瞬間に鳴らす（05j）
    }
    const t = a.target;
    if (t && t.alive && (a.close || isInMeleeReach(m, a, t))) { if (!closeMeleeGap(m, a, t)) strikeMelee(m, a); }
    else if (a.t >= A.hit[1]) {
      a.struck = true;
      limitMeleeSpeed(m);
      if (t && t.alive) {      // 避けられた
        if (m.isLocal) showActionFeedback(tx('fb.melee_miss'), bmCss('slate-300'));
        else if (t.isPlayerTarget) showActionFeedback(tx('fb.melee_dodged'), bmCss('sky-400'));
      }
    }
  }
  // 連続技: 刃を振り上げたところから、反対の腕へ
  if (a.next && !a.off && a.t >= A.link && linkMeleeCombo(m, a)) return;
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
