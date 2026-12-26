// ============================================================================
// 09-player-camera.js
// 自機状態・ロックオン・スプリングカメラ・カメラ遮蔽
// 主な定義: GRAVITY, MIN_BOOST_THRESHOLD, MAX_RETICLE_PITCH_RAD, FREE_PITCH_MIN, FREE_PITCH_MAX, FREE_LOOK_DIST, DEFAULT_FREE_PITCH, createMechState, mech, mechs, getMechRig, getArmMuzzleWorldPos, createArmLockState, lockSystem, CAPTURE_HOLD_DURATION, RETICLE_RING_RADIUS_PX, RETICLE_HOLD_HYSTERESIS_PX, … (+29)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const GRAVITY = 28.0;
const MIN_BOOST_THRESHOLD = 15.0;
const MAX_RETICLE_PITCH_RAD = (60 * Math.PI) / 180;
const FREE_PITCH_MIN = -MAX_RETICLE_PITCH_RAD;
const FREE_PITCH_MAX = MAX_RETICLE_PITCH_RAD;
const FREE_LOOK_DIST = 23.5;
const DEFAULT_FREE_PITCH = 0.08;

// ---- 機体の状態 ----------------------------------------------------------------
// 対人VS に向けて、機体は createMechState() で何機でも作れるようにしてある。
//   mechs   : 試合に出ている全機体（今は自機1機だけ）
//   mech    : この端末で操作している機体（従来どおり各所から直接参照される）
// 機体ごとのシミュレーション関数は、最後の引数で対象の機体 m を受け取る（省略時は mech）。
// 画面表示・入力・カメラに関わる処理は m.isLocal のときだけ行う。
function createMechState(opts = {}) {
  const spawn = opts.spawn || { x: 0, y: 0, z: 22 };
  return {
    // 識別（対人VS 用）
    id: opts.id ?? 0,
    team: opts.team ?? 0,
    isLocal: opts.isLocal ?? false,
    displayName: opts.displayName ?? '',
    kills: 0,
    deaths: 0,
    rig: opts.rig ?? null,
    // 操作（入力とシミュレーションの境目）
    commands: [],                                   // 積まれた操作コマンド（11b-mech-commands.js）
    aim: { pendingYaw: 0, pendingPitch: 0, lastAngularSpeed: 0 },   // 照準の回転の溜まり
    equippedArms: opts.equippedArms ?? { LEFT: equippedArms.LEFT, RIGHT: equippedArms.RIGHT },
    carry: opts.carry ?? null,                      // 選んで持ち込んだ武装（js/14-weapons-config.js の playerCarry）。null は全部持っている
    lock: opts.lock ?? null,                        // ロックオン・腕ごとの射撃状態（自機は lockSystem）
    lastDownFlickTime: -Infinity,                   // 連続後退の判定用（simTime 秒）
    // 状態
    pos: new THREE.Vector3(spawn.x, spawn.y, spawn.z),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    pitch: DEFAULT_FREE_PITCH,
    legYaw: 0,
    isGrounded: true,
    hp: MECH_PARAMS.ARMOR_MAX,                      // アーマー（回復しない。0 で撃破）
    maxHp: MECH_PARAMS.ARMOR_MAX,
    shield: MECH_PARAMS.SHIELD_MAX,                 // バリスティックシールド（11g-shield.js）
    shieldMax: MECH_PARAMS.SHIELD_MAX,
    shieldDelay: 0,                                 // 回復が始まるまでの残り秒
    shieldFx: null,                                 // シールドの見た目
    state: 'IDLE',
    boostSource: 'NONE',
    lastSlideSign: 0,
    lastSlideTime: 0,
    slideBlendFactor: 1.0,
    stateTimer: 0,
    airBrakeActive: false,
    airBrakeTimer: 0,
    airBrakeRamp: 0,
    airBrakeParticleTimer: 0,
    retroHoldTick: -1e9,                            // 最後に逆噴射（長押し）コマンドを受けたステップ番号。長押しが続いているかの判定に使う
    stableBurst: { phase: 'NONE', timer: 0, still: 0 },  // 安定射撃モード（14-simulation.js）。phase: NONE / DEPLOYING（打ち込み中）/ ANCHORED
    stableAnchor: 0,                                // 踵のアンカーの伸び（0〜1、見た目だけ）
    cover: { active: false, obs: null, lostTimer: 0, baseYaw: 0 },   // カバー状態（腰高の遮蔽物に接触中。14-simulation.js の updateCoverState）
    coverPose: 0,                                   // カバー中の低い姿勢の度合い（0〜1、見た目だけ）
    coverPopTimer: 0,                               // 射撃の瞬間に通常の姿勢へ戻る残り時間（秒、見た目だけ）
    legYaw: null,                                   // 下半身の向き（見た目だけ。安定射撃モード中は固定し、上半身だけで照準する）
    boostGauge: 100,
    overheated: false,
    boostStage: 0,
    fovTarget: BASE_FOV,
    blow: null,                                     // 強い衝撃で吹き飛んでいる途中（11j-knockdown.js）
    melee: null,                                    // 近接攻撃の途中（11h-melee.js）
    meleeSwingTimer: 0,
    leftMeleeSwingTimer: 0,
    rightMeleeSwingTimer: 0,
    lastSlashArm: 'LEFT',
    leftRecoil: 0,
    rightRecoil: 0,
    isDestroyed: false,
    respawnTimer: 0,
    hitRadius: opts.hitRadius ?? PLAYER_HIT_RADIUS,
    catapultSkid: false,                            // カタパルト射出から、着地して滑り終わるまで（14-simulation.js）
    dropLocked: false,                              // 再出撃の降下中（高度 DROP_CONTROL_HEIGHT 以下になるまで操作不可）
    ownerUnit: null,                                // 敵として出ている機体（ライバル機）なら、その敵ユニット（11e-rival.js）  // 被弾のコリジョン半径（m）。爆発範囲の基準
    wreckTimer: 0,                                  // 撃破後、爆発までの残り秒（11c-wreck-explosion.js）
    wreckRadius: 0,                                 // 爆発の半径（m）
    wreckSparkTimer: 0,                             // 爆発予兆の火花を次に出すまでの秒（見た目だけ）
    prevVelX: 0,
    prevVelZ: 0,
    landingImpactVy: 0,
    frictionSparkAcc: 0,
    frictionDustAcc: 0
  };
}

// 自機の武器は従来どおり equippedArms（js/06-weapons-data.js）そのものを使う
const mech = createMechState({ id: 0, isLocal: true, equippedArms });
const mechs = [mech];

// 機体の見た目（リグ）。自機は機体スタイル切替で作り直されるので、常に最新の playerRig を返す
function getMechRig(m) {
  return m.isLocal ? playerRig : m.rig;
}

// 弾の出る位置（ゲームの値）。見た目のモデルの銃口（ソケット muzzle_l/r）とは別に、機体の位置からの固定の距離で決める
// （モデルを差し替えても弾道・射線の判定が変わらないように。docs/rig-spec.md）
const MUZZLE_SIDE_OFFSET = 0.72 * MESSIAH_SIZE;   // 左右（m）
const MUZZLE_UP_OFFSET = 0.14 * MESSIAH_SIZE;     // 胴の中心（MESSIAH_CORE_Y）からの高さ（m）
const MUZZLE_FWD_OFFSET = 1.15 * MESSIAH_SIZE;    // 前（m）
function getArmMuzzleWorldPos(armKey, m = mech) {
  if (controlTest.muzzle && m === mech) return controlTest.muzzle[armKey].clone();   // 操作テストの設計中のモデル（16h-control-test.js）だけ、腕の先から出す
  const side = armKey === 'LEFT' ? -MUZZLE_SIDE_OFFSET : MUZZLE_SIDE_OFFSET;
  const fwd = new THREE.Vector3(-Math.sin(m.yaw), 0, -Math.cos(m.yaw));
  const right = new THREE.Vector3(Math.cos(m.yaw), 0, -Math.sin(m.yaw));
  const muzzleY = MESSIAH_CORE_Y + MUZZLE_UP_OFFSET;
  return m.pos.clone()
    .add(new THREE.Vector3(0, muzzleY, 0))
    .addScaledVector(right, side)
    .addScaledVector(fwd, MUZZLE_FWD_OFFSET);
}

function createArmLockState() {
  return {
    acquireTimer: 0,
    lockProgress: 0,
    aimRemaining: null,
    recoilTimer: 0,
    recoilDuration: 0,
    reloadTimer: 0,
    pendingReload: false,
    burstRemaining: 0,
    burstTimer: 0
  };
}

const lockSystem = {
  lockedTarget: null,
  freeLook: false,      // ロックオンしたまま、視点だけスワイプで動かしている（スワイプかフリックか決まるまで。12-touch-input.js）
  captureCandidate: null,
  captureTimer: 0,
  manualUnlockCooldown: 0,
  rangeBlocked: null,   // 武器の切り替えで射程外になって解除した相手（自動で捕まえ直さない。updateLockOnAndOrbitCamera で解ける）
  left: createArmLockState(),
  right: createArmLockState()
};
mech.lock = lockSystem;

const CAPTURE_HOLD_DURATION = 0.22;
const RETICLE_RING_RADIUS_PX = 46;
const RETICLE_HOLD_HYSTERESIS_PX = 14;
const CAPTURE_DECAY_RATE = 1.45;

function resetCaptureState() {
  lockSystem.captureCandidate = null;
  lockSystem.captureTimer = 0;
}

function resetArmLock(armState, armKey) {
  if (!armState) return;
  armState.acquireTimer = 0;
  armState.lockProgress = 0;
  // 照準合わせの残り時間。null = ロックオンしていない（成立した時点で lockDuration から数え直す）。0 になるまで射撃しない
  armState.aimRemaining = null;
  armState.recoilTimer = 0;
  armState.recoilDuration = 0;
  armState.pendingReload = false;
  armState.burstRemaining = 0;
  armState.burstTimer = 0;
}

function updateReticleConvergenceVisual(progress, isLocked) {
  if (!reticleConverge) return;
  if (isLocked) {
    reticleConverge.style.opacity = '0';
    reticleConverge.style.transform = 'scale(1.0)';
    return;
  }
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped <= 0) {
    reticleConverge.style.opacity = '0';
    reticleConverge.style.transform = 'scale(1.95)';
    return;
  }
  const scale = 1.95 - 0.95 * clamped;
  reticleConverge.style.opacity = `${hudAlpha(0.35 + 0.65 * clamped)}`;
  reticleConverge.style.transform = `scale(${scale.toFixed(4)})`;
}

const LOCK_ACQUIRE_SNAP_DURATION = 0.04;
const springCam = {
  localLag: new THREE.Vector3(0, 0, 0),
  vel: new THREE.Vector3(0, 0, 0),
  prevMechPos: new THREE.Vector3(0, 0, 22),
  currentShoulder: PORTRAIT_DOLLY_SHOULDER,
  lookLateralFactor: PORTRAIT_LOOK_LATERAL_FACTOR,
  camDistScale: PORTRAIT_CAM_DIST_SCALE,
  camHeightBase: PORTRAIT_CAM_HEIGHT,
  lockBlend: 0,
  lockEngageTimer: 0,
  lockAcquireElapsed: 0,
  lockOffsetQuat: new THREE.Quaternion(),
  tempQuat: new THREE.Quaternion(),
  smoothedViewDir: new THREE.Vector3(0, 0, -1),
  lockViewVel: new THREE.Vector3(0, 0, 0),
  lastLockLookPos: new THREE.Vector3(0, MESSIAH_CORE_Y, 0),
  smoothedLookPos: new THREE.Vector3(0, MESSIAH_CORE_Y, 0),
  wasOrbitLocked: false,
  unlockStartCamPos: null,
  unlockStartLookPos: null,
  unlockTransitionTimer: 0,
  unlockTransitionDuration: 0.28,
  unlockLookPos: null,
  unlockOffset: new THREE.Vector3(0, 0, 0),
  unlockFocalScale: 1.0,
  unlockViewDir: null,
  initialized: false
};

let unlockDampTimer = 0;

function resetLockState(newTarget = null) {
  if (newTarget === null) replayNote('R');   // 01b-replay.js
  if (lockSystem.lockedTarget !== newTarget) resetLockCalm();
  lockSystem.lockedTarget = newTarget;
  lockSystem.freeLook = false;
  lockSystem.rangeBlocked = null;
  resetCaptureState();
  resetArmLock(lockSystem.left, 'LEFT');
  resetArmLock(lockSystem.right, 'RIGHT');
  springCam.lockEngageTimer = 0;
  springCam.lockAcquireElapsed = 0;
  springCam.lockOffsetQuat.identity();
  springCam.wasOrbitLocked = false;
  springCam.lockViewVel.set(0, 0, 0);
}

function getBoostThrustMultiplier(m = mech) {
  return (m.overheated ? MECH_PARAMS.OVERHEAT_THRUST_MUL : 1.0) * tuning.boostPowerScale;
}

function consumeBoost(amount, m = mech) {
  if (m.overheated) return true;
  m.boostGauge -= amount;
  if (m.boostGauge <= 0) {
    m.boostGauge = 0;
    m.overheated = true;
    if (m.isLocal) {
      MechAudio.playOverheat();
      showActionFeedback(tx('fb.overheat'), bmCss('red-500'));
    }
  }
  return true;
}

function getEffectiveCameraDistance() {
  const scale = Number.isFinite(springCam.camDistScale) ? springCam.camDistScale : 1.0;
  return Math.max(8.2, tuning.cameraDistance * scale);
}

function computeCameraFrame(yaw, pitch, shoulder) {
  const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const camDist = getEffectiveCameraDistance();
  const baseHeight = Number.isFinite(springCam.camHeightBase) ? springCam.camHeightBase : PORTRAIT_CAM_HEIGHT;
  const camHeight = baseHeight;
  const lookHeight = MESSIAH_CORE_Y + 0.55 * MESSIAH_SIZE;
  const lookLatFactor = Number.isFinite(springCam.lookLateralFactor)
    ? springCam.lookLateralFactor
    : PORTRAIT_LOOK_LATERAL_FACTOR;

  const sinP = Math.sin(pitch);
  const cosP = Math.cos(pitch);

  const baseCam = mech.pos.clone()
    .addScaledVector(fwd, -camDist * cosP)
    .addScaledVector(right, shoulder)
    .add(new THREE.Vector3(0, camHeight + sinP * camDist, 0));

  const freeLook = mech.pos.clone()
    .addScaledVector(fwd, FREE_LOOK_DIST * cosP)
    .addScaledVector(right, shoulder * lookLatFactor)
    .add(new THREE.Vector3(0, lookHeight - sinP * FREE_LOOK_DIST, 0));

  return { baseCam, freeLook, fwd, right };
}

// ---- 近接の間合いでの、ロックオンのカメラの回り方（酔い対策）
// 斬り込みですれ違う・避けられると、相手の方向が一瞬で大きく変わる。そのまま追うと画面が振り回されるので、
// 近接攻撃のあいだ（自分・相手）と、相手がすぐ近くにいるあいだは、回る速さに上限を付け、動き出しと止まりをなめらかにする。
// そのあいだも相手を画面から外さないことを優先し、外れそうな分だけカメラを後ろと横へ動かす（下の applyLockDolly）。
// 追尾は切らない。向き直り終わるまで上限を保ち（途中で急に速くならない）、相手がほぼ真後ろにいるあいだは、回る向きを変えない
const LOCK_CALM_DIST = 7;            // 相手がこれより近ければ抑える（m）
const LOCK_CALM_HOLD = 0.4;          // 条件が外れてからも抑えておく時間（秒）
const LOCK_CALM_SETTLED = 0.2;       // 向きの残りがこれより小さくなったら、抑えるのをやめてよい（rad）
const LOCK_CALM_KEEP_SIDE = 2.0;     // 向きの残りがこれより大きいあいだは、回る向きを変えない（rad）
const LOCK_CALM_VIEW = 0.2;          // 視線が機体の正面から相手の方へずれてよい角度（rad）
const lockCalm = { t: 0, k: 0, v: 0, side: 0 };      // t: 残り時間、k: 効き具合（0〜1）、v: 回る速さ（rad/秒）、side: 回っている向き
function resetLockCalm() { lockCalm.t = lockCalm.k = lockCalm.v = lockCalm.side = 0; lockDolly.d = lockDolly.dv = lockDolly.x = lockDolly.xv = 0; }
// ---- 近接の間合いで、相手を画面に収めるためのカメラの平行移動（ドリーとトラック）
// 回る速さには上限があるので、すれ違い・回避・背後への回り込みでは向きが間に合わない。その間は、視線の向きを保ったまま
// 後ろ（d）と横（x）へ動いて、機体と相手の両方を画面の内側に入れる（縦画面は横が狭いので、下がるだけでは足りない）。
// 動くのは速く、戻すのはゆっくり。引ける上限で両方が入らないときは、相手を優先する
const LOCK_DOLLY_FRAME = 0.55;        // 相手と機体を収める範囲（画面の中心から端までの割合）
const LOCK_DOLLY_NEAR = 5;           // 相手とカメラの奥行きの最小（m）。相手がカメラに張り付かないように
const LOCK_DOLLY_OUT = 30;           // 動くとき・戻すときの、ばねの速さ（1/秒）
const LOCK_DOLLY_BACK = 4.5;
const lockDolly = { d: 0, dv: 0, x: 0, xv: 0 };    // d: 引いている距離（m）、x: 右への移動（m）、dv・xv: その速さ
const _ldR = new THREE.Vector3(), _ldU = new THREE.Vector3(), _ldT = new THREE.Vector3();
// camPos: 動かすカメラの位置（書き換える）、dir: いまの視線、core: 相手の中心（いなければ null）
function applyLockDolly(camPos, dir, core, w, h, dt) {
  const L = lockDolly, clamp = THREE.MathUtils.clamp;
  _ldR.set(-dir.z, 0, dir.x).normalize();
  let d = 0, x = 0, hurry = false;      // hurry: いまの位置では、どちらかが枠の外（戻る向きでも速く動く）
  if (core && lockCalm.k > 0) {
    _ldU.crossVectors(_ldR, dir);
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), th = tv * w / h, shift = 2 * layoutState.currentReticleFracX - 1;      // shift: 横画面で視線の中心が左右にずれている分
    const a = th * Math.max(0.1, LOCK_DOLLY_FRAME - shift), b = th * Math.min(-0.1, -LOCK_DOLLY_FRAME - shift);      // 奥行き 1m あたりの、右端と左端
    _ldT.subVectors(core, camPos);
    const ex = _ldT.dot(_ldR), ey = _ldT.dot(_ldU), ez = _ldT.dot(dir);
    _ldT.set(mech.pos.x - camPos.x, mech.pos.y + MESSIAH_CORE_Y - camPos.y, mech.pos.z - camPos.z);
    const mx = _ldT.dot(_ldR), mz = _ldT.dot(dir);
    d = clamp(Math.max(LOCK_DOLLY_NEAR - ez, Math.abs(ey) / (tv * LOCK_DOLLY_FRAME) - ez, (ex - mx - a * ez + b * mz) / (a - b), (mx - ex - a * mz + b * ez) / (a - b)), 0, MECH_PARAMS.MELEE_CAM_DOLLY);
    const D = Math.max(d, L.d), me = Math.max(1, mz + D), en = Math.max(1, ez + D);      // 戻る途中で余っている距離も使う
    x = clamp(clamp(0, mx - a * me, mx - b * me), ex - a * en, ex - b * en) * lockCalm.k;
    hurry = L.x < Math.max(ex - a * en, mx - a * me) - 0.1 || L.x > Math.min(ex - b * en, mx - b * me) + 0.1;
    d *= lockCalm.k;
  }
  const step = (p, v, want) => {
    const rate = (p === 'x' && hurry) || Math.abs(want) > Math.abs(L[p]) || want * L[p] < 0 ? LOCK_DOLLY_OUT : LOCK_DOLLY_BACK;
    L[v] += (rate * rate * (want - L[p]) - 2 * rate * L[v]) * dt;
    L[p] += L[v] * dt;
    if (want === 0 && Math.abs(L[p]) < 0.01 && Math.abs(L[v]) < 0.1) L[p] = L[v] = 0;
  };
  step('d', 'dv', d); step('x', 'xv', x);
  camPos.addScaledVector(dir, -L.d).addScaledVector(_ldR, L.x);
}
// yawDiff: 向きの残り（−π〜π）。この刻みに回す角度を返す（step: 抑えないときの角度）
function calmLockTurn(target, dist, yawDiff, step, dt) {
  const L = lockCalm, close = dist < LOCK_CALM_DIST || Boolean(mech.melee && !mech.melee.mirror) || Boolean(target.mech && target.mech.melee && dist < 25);
  if (close) L.t = LOCK_CALM_HOLD;
  else if (Math.abs(yawDiff) < LOCK_CALM_SETTLED) L.t = Math.max(0, L.t - dt);
  L.k = L.t > 0 ? 1 : Math.max(0, L.k - dt / 0.3);
  if (L.k <= 0) { L.v = step / dt; L.side = 0; return step; }
  let diff = yawDiff;
  if (Math.abs(diff) > LOCK_CALM_KEEP_SIDE) {
    if (!L.side) L.side = Math.sign(diff);
    if (Math.sign(diff) !== L.side) diff += L.side * Math.PI * 2;
  } else L.side = 0;
  const max = THREE.MathUtils.degToRad(MECH_PARAMS.MELEE_CAM_TURN), want = THREE.MathUtils.clamp(diff * 7, -max, max);
  L.v += (want - L.v) * (1 - Math.exp(-12 * dt));
  const calm = Math.abs(L.v * dt) > Math.abs(diff) && L.v * diff > 0 ? diff : L.v * dt;
  return step + (calm - step) * L.k;
}

function solvePitchForWorldTarget(targetWorld, shoulder) {
  const toT = targetWorld.clone().sub(mech.pos);
  const targetYaw = Math.atan2(-toT.x, -toT.z);
  let lo = FREE_PITCH_MIN;
  let hi = FREE_PITCH_MAX;
  for (let i = 0; i < 16; i++) {
    const mid = 0.5 * (lo + hi);
    const f = computeCameraFrame(targetYaw, mid, shoulder);
    const rayDir = f.freeLook.clone().sub(f.baseCam).normalize();
    const toTargetDir = targetWorld.clone().sub(f.baseCam).normalize();
    if (rayDir.y > toTargetDir.y) lo = mid;
    else hi = mid;
  }
  return THREE.MathUtils.clamp(0.5 * (lo + hi), -MAX_RETICLE_PITCH_RAD, MAX_RETICLE_PITCH_RAD);
}

function stepSpringVector(curPos, curVel, targetPos, stiffness, dampingRatio, dt) {
  const subSteps = 4;
  const subDt = dt / subSteps;
  const damping = 2.0 * Math.sqrt(stiffness) * dampingRatio;
  for (let i = 0; i < subSteps; i++) {
    const ax = stiffness * (targetPos.x - curPos.x) - damping * curVel.x;
    const ay = stiffness * (targetPos.y - curPos.y) - damping * curVel.y;
    const az = stiffness * (targetPos.z - curPos.z) - damping * curVel.z;
    curVel.x += ax * subDt;
    curVel.y += ay * subDt;
    curVel.z += az * subDt;
    curPos.x += curVel.x * subDt;
    curPos.y += curVel.y * subDt;
    curPos.z += curVel.z * subDt;
  }
}

function stepSphericalViewSpring(curDir, curVel, targetDir, stiffness, dampingRatio, dt) {
  const subSteps = 4;
  const subDt = dt / subSteps;
  const damping = 2.0 * Math.sqrt(stiffness) * dampingRatio;
  for (let i = 0; i < subSteps; i++) {
    const ax = stiffness * (targetDir.x - curDir.x) - damping * curVel.x;
    const ay = stiffness * (targetDir.y - curDir.y) - damping * curVel.y;
    const az = stiffness * (targetDir.z - curDir.z) - damping * curVel.z;
    curVel.x += ax * subDt;
    curVel.y += ay * subDt;
    curVel.z += az * subDt;
    curDir.x += curVel.x * subDt;
    curDir.y += curVel.y * subDt;
    curDir.z += curVel.z * subDt;

    if (curDir.lengthSq() > 1e-6) curDir.normalize();
    else curDir.copy(targetDir);
    const radial = curVel.dot(curDir);
    curVel.addScaledVector(curDir, -radial);
  }
}

function softLimit(val, maxAbs) {
  if (maxAbs <= 1e-5) return 0;
  return maxAbs * Math.tanh(val / maxAbs);
}

function getAppliedAxialLag(rawLagZ) {
  const distScale = Number.isFinite(springCam.camDistScale) ? springCam.camDistScale : 1.0;
  return rawLagZ >= 0
    ? softLimit(rawLagZ, 4.4 * (0.75 + 0.25 * distScale))
    : softLimit(rawLagZ, 3.6 * distScale);
}

function kickSpringCamera(vx, vy, vz) {
  springCam.vel.x += vx;
  springCam.vel.y += vy;
  springCam.vel.z += vz;
}

function syncFreeAimWithCurrentCamera() {
  replayNote('S');   // 01b-replay.js
  if (!springCam.initialized) return;
  const curCamPos = camera.position.clone();
  const curDir = new THREE.Vector3();
  camera.getWorldDirection(curDir);
  if (curDir.lengthSq() < 1e-6) return;
  curDir.normalize();

  const horizLen = Math.hypot(curDir.x, curDir.z);
  const baseViewYaw = horizLen > 1e-4 ? Math.atan2(-curDir.x, -curDir.z) : mech.yaw;
  const lookLatFactor = Number.isFinite(springCam.lookLateralFactor)
    ? springCam.lookLateralFactor
    : PORTRAIT_LOOK_LATERAL_FACTOR;
  const effCamDist = getEffectiveCameraDistance();

  // 肩越しパララックス角（左右ドリー分）も含めて解除前後で視線ベクトルが完全一致するyaw/pitchを逆算
  for (let pass = 0; pass < 2; pass++) {
    const cosEst = Math.max(0.2, Math.cos(mech.pitch));
    const forwardSpan = (effCamDist + FREE_LOOK_DIST) * cosEst;
    const lateralDelta = springCam.currentShoulder * (lookLatFactor - 1.0);
    const parallaxYaw = Math.atan2(lateralDelta, forwardSpan);
    if (horizLen > 1e-4) {
      mech.yaw = baseViewYaw + parallaxYaw;
    }

    let lo = FREE_PITCH_MIN;
    let hi = FREE_PITCH_MAX;
    for (let i = 0; i < 18; i++) {
      const mid = 0.5 * (lo + hi);
      const f = computeCameraFrame(mech.yaw, mid, springCam.currentShoulder);
      const testDir = f.freeLook.clone().sub(f.baseCam).normalize();
      if (testDir.y > curDir.y) lo = mid;
      else hi = mid;
    }
    mech.pitch = THREE.MathUtils.clamp(0.5 * (lo + hi), FREE_PITCH_MIN, FREE_PITCH_MAX);
  }

  const nextFrame = computeCameraFrame(mech.yaw, mech.pitch, springCam.currentShoulder);
  const appliedLagZ = getAppliedAxialLag(springCam.localLag.z);
  const appliedLagX = softLimit(springCam.localLag.x, 2.4);
  const appliedLagY = softLimit(springCam.localLag.y, 1.5);
  const lateralWorldLag = nextFrame.right.clone()
    .multiplyScalar(-appliedLagX)
    .add(new THREE.Vector3(0, -appliedLagY, 0));

  const nextFreeViewDir = nextFrame.freeLook.clone().sub(nextFrame.baseCam).normalize();
  const predictedCam = nextFrame.baseCam.clone()
    .add(lateralWorldLag)
    .addScaledVector(nextFreeViewDir, -appliedLagZ);

  springCam.unlockOffset.copy(curCamPos).sub(predictedCam);
  if (springCam.unlockOffset.length() > 8.5) {
    springCam.unlockOffset.setLength(8.5);
  }

  springCam.lockBlend = 0;
  springCam.lockEngageTimer = 0;
  springCam.lockAcquireElapsed = 0;
  springCam.lockOffsetQuat.identity();
  springCam.lockViewVel.set(0, 0, 0);
  springCam.wasOrbitLocked = false;
  springCam.unlockFocalScale = 1.0;
  unlockDampTimer = 0.35;
}

function clearLockPreservingView(feedbackMsg = null, setManualCooldown = false) {
  const hadLock = Boolean(lockSystem.lockedTarget);
  if (hadLock && orbitLockCamEnabled) {
    syncFreeAimWithCurrentCamera();
  }
  resetLockState(null);
  if (setManualCooldown) {
    lockSystem.manualUnlockCooldown = 0.42;
  }
  if (feedbackMsg) {
    showActionFeedback(feedbackMsg, bmCss('sky-400'));
  }
}

function getEnemyCoreCenter(enemy) {
  return new THREE.Vector3(enemy.pos.x, enemy.pos.y + getUnitCoreY(enemy), enemy.pos.z);
}

function segmentAABBEntryT(ax, ay, az, bx, by, bz, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0.0;
  let tmax = 1.0;

  const dx = bx - ax;
  if (Math.abs(dx) < 1e-7) {
    if (ax < minX || ax > maxX) return null;
  } else {
    let t1 = (minX - ax) / dx;
    let t2 = (maxX - ax) / dx;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  const dy = by - ay;
  if (Math.abs(dy) < 1e-7) {
    if (ay < minY || ay > maxY) return null;
  } else {
    let t1 = (minY - ay) / dy;
    let t2 = (maxY - ay) / dy;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  const dz = bz - az;
  if (Math.abs(dz) < 1e-7) {
    if (az < minZ || az > maxZ) return null;
  } else {
    let t1 = (minZ - az) / dz;
    let t2 = (maxZ - az) / dz;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return (tmax >= 0.0 && tmin <= 1.0) ? Math.max(0.0, tmin) : null;
}

function pointCollidesObstacle2D(x, z, pad = MECH_RADIUS, ignoreObs = null, clearanceY = null) {
  for (const obs of obstacles) {
    if (obs === ignoreObs || obs.passUnder) continue;
    if (clearanceY !== null && obs.topY <= clearanceY + 0.35) continue;
    if (
      x > obs.x - obs.halfW - pad &&
      x < obs.x + obs.halfW + pad &&
      z > obs.z - obs.halfD - pad &&
      z < obs.z + obs.halfD + pad
    ) {
      return true;
    }
  }
  return false;
}

function getReadyMeleeArm(m = mech) {
  const lock = m.lock;
  if (!lock || !lock.lockedTarget || !lock.lockedTarget.alive) return null;
  const dist = lock.lockedTarget.pos.distanceTo(m.pos);
  for (const [key, a] of [['LEFT', lock.left], ['RIGHT', lock.right]]) {
    const w = WEAPONS[m.equippedArms[key]];
    if (w && w.isMelee && dist <= w.maxRange && a.reloadTimer <= 0 && !a.pendingReload && a.recoilTimer <= 0) return key;
  }
  return null;
}

function getActiveMeleeTarget(m = mech) {
  const arm = isTapTakenByCover(m) ? null : getReadyMeleeArm(m);
  if (arm && m.lock.lockedTarget && m.lock.lockedTarget.alive) {
    return m.lock.lockedTarget;
  }
  return null;
}

function segmentIntersectsBox2D(ax, az, bx, bz, obs, pad) {
  const minX = obs.x - obs.halfW - pad;
  const maxX = obs.x + obs.halfW + pad;
  const minZ = obs.z - obs.halfD - pad;
  const maxZ = obs.z + obs.halfD + pad;

  let tmin = 0.0;
  let tmax = 1.0;
  const dx = bx - ax;
  const dz = bz - az;

  if (Math.abs(dx) < 1e-6) {
    if (ax < minX || ax > maxX) return false;
  } else {
    let tx1 = (minX - ax) / dx;
    let tx2 = (maxX - ax) / dx;
    if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (az < minZ || az > maxZ) return false;
  } else {
    let tz1 = (minZ - az) / dz;
    let tz2 = (maxZ - az) / dz;
    if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
    tmin = Math.max(tmin, tz1);
    tmax = Math.min(tmax, tz2);
    if (tmin > tmax) return false;
  }
  return tmax >= 0 && tmin <= 1;
}

function segmentClearOfObstacles2D(ax, az, bx, bz, pad = MECH_RADIUS + 0.55, ignoreObs = null, clearanceY = null) {
  for (const obs of obstacles) {
    if (obs === ignoreObs || obs.passUnder) continue;
    if (clearanceY !== null && obs.topY <= clearanceY + 0.35) continue;
    if (segmentIntersectsBox2D(ax, az, bx, bz, obs, pad)) {
      return false;
    }
  }
  return true;
}

function segmentIntersectsAABB3D(ax, ay, az, bx, by, bz, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0.0;
  let tmax = 1.0;

  const dx = bx - ax;
  if (Math.abs(dx) < 1e-6) {
    if (ax < minX || ax > maxX) return false;
  } else {
    let tx1 = (minX - ax) / dx;
    let tx2 = (maxX - ax) / dx;
    if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
    if (tmin > tmax) return false;
  }

  const dy = by - ay;
  if (Math.abs(dy) < 1e-6) {
    if (ay < minY || ay > maxY) return false;
  } else {
    let ty1 = (minY - ay) / dy;
    let ty2 = (maxY - ay) / dy;
    if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
    tmin = Math.max(tmin, ty1);
    tmax = Math.min(tmax, ty2);
    if (tmin > tmax) return false;
  }

  const dz = bz - az;
  if (Math.abs(dz) < 1e-6) {
    if (az < minZ || az > maxZ) return false;
  } else {
    let tz1 = (minZ - az) / dz;
    let tz2 = (maxZ - az) / dz;
    if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
    tmin = Math.max(tmin, tz1);
    tmax = Math.min(tmax, tz2);
    if (tmin > tmax) return false;
  }

  return tmax >= 0.02 && tmin <= 0.98;
}

function updateCameraOcclusion(dt) {
  // 撃破者カメラ（15c-respawn-view.js）のあいだは、そのカメラと撃破者のあいだの障害物を半透明にする
  const rv = getReplayOrbitView() || getRespawnCamView();
  const cx = rv ? rv.pos.x : camera.position.x;
  const cy = rv ? rv.pos.y : camera.position.y;
  const cz = rv ? rv.pos.z : camera.position.z;
  const tx = rv ? rv.target.x : mech.pos.x;
  const ty = rv ? rv.target.y : mech.pos.y + MESSIAH_CORE_Y;
  const tz = rv ? rv.target.z : mech.pos.z;
  const fadeAlpha = 1.0 - Math.exp(-14.0 * dt);

  for (let i = 0; i < occluders.length; i++) {
    const occ = occluders[i];
    let isStandingOnThis = false;
    if (occ.obs && !rv) {
      const o = occ.obs;
      const pad = MECH_RADIUS + 0.25;
      if (
        mech.pos.y >= o.topY - 0.25 &&
        mech.pos.x >= o.x - o.halfW - pad &&
        mech.pos.x <= o.x + o.halfW + pad &&
        mech.pos.z >= o.z - o.halfD - pad &&
        mech.pos.z <= o.z + o.halfD + pad
      ) {
        isStandingOnThis = true;
      }
    }

    // parts: いくつかの箱でできた建物（東京の崩れたビルなど）。全体の外接箱に掛かったときだけ、箱ごとに調べる
    const hitParts = (by) => !occ.parts || occ.parts.some((p) => segmentIntersectsAABB3D(cx, cy, cz, tx, by, tz, p.minX, p.minY, p.minZ, p.maxX, p.maxY, p.maxZ));
    let blocking = !isStandingOnThis && segmentIntersectsAABB3D(
      cx, cy, cz,
      tx, ty, tz,
      occ.minX, occ.minY, occ.minZ,
      occ.maxX, occ.maxY, occ.maxZ
    ) && hitParts(ty);
    // 撃破者カメラでは機体の頭と足元への線も見る（機体のどこかが隠れたら半透明に）
    if (rv && !blocking) {
      for (const dy of [rv.halfHeight * 0.85, -rv.halfHeight * 0.85]) {
        if (segmentIntersectsAABB3D(cx, cy, cz, tx, ty + dy, tz, occ.minX, occ.minY, occ.minZ, occ.maxX, occ.maxY, occ.maxZ) && hitParts(ty + dy)) { blocking = true; break; }
      }
    }

    const targetOpacity = blocking ? 0.24 : 1.0;
    occ.opacity += (targetOpacity - occ.opacity) * fadeAlpha;
    if (Math.abs(occ.opacity - targetOpacity) < 0.008) {
      occ.opacity = targetOpacity;
    }

    const wantTransparent = occ.opacity < 0.995;
    const applyMat = (m) => {
      if (!m) return;
      if (m.transparent !== wantTransparent) {
        m.transparent = wantTransparent;
        m.depthWrite = !wantTransparent;
        m.needsUpdate = true;
      }
      m.opacity = occ.opacity;
    };

    applyMat(occ.meshMat);
    applyMat(occ.trimMat);
    if (occ.extraMats) {
      for (let k = 0; k < occ.extraMats.length; k++) {
        applyMat(occ.extraMats[k]);
      }
    }
    occ.isTransparent = wantTransparent;
  }
}


// ---------------------------------------------------------------- 被弾のフィードバック（見た目だけ）
// 自機が被弾したとき: 受けた衝撃（impactForce）に比例したカメラシェイクと、レティクル HUD 全体を赤くして激しく点滅させる
// カメラシェイクは描画の直前に足して、描画のあとで元に戻す（照準やシミュレーションには影響させない）
const HIT_SHAKE_PER_FORCE = 1 / 40;    // 衝撃力 40 で強さ 1（敵の弾 6.5→0.16、近接・重ライフル 60→1.5、榴弾の爆風 約27〜48→0.7〜1.2）
const HIT_SHAKE_MIN = 0.08;            // どんな被弾でも少しは揺らす
const HIT_SHAKE_MAX = 2.0;
const HIT_SHAKE_ANGLE = 0.031;         // 強さ 1 の揺れの角度（ラジアン。00249 で 1.4倍）
const HIT_SHAKE_OFFSET = 0.1;          // 強さ 1 の揺れの位置（m。00249 で 1.4倍）
const HIT_SHAKE_DECAY = 0.11;          // 揺れが引く速さ（秒。指数で減衰）
const HIT_FLICKER_BASE = 0.22;         // レティクルの赤い点滅の長さ（秒）
const HIT_FLICKER_PER_STRENGTH = 0.3;  // 強さ 1 あたりに足す長さ（秒）
const HIT_FLICKER_STEP = 0.035;        // 表示・非表示を切り替える間隔（秒）
const hitFeedback = { shake: 0, flicker: 0, stepTimer: 0, visible: true, saved: false, pos: new THREE.Vector3(), quat: new THREE.Quaternion() };

function triggerHitFeedback(impactForce) {
  const s = THREE.MathUtils.clamp((impactForce || 0) * HIT_SHAKE_PER_FORCE, HIT_SHAKE_MIN, HIT_SHAKE_MAX);
  hitFeedback.shake = Math.max(hitFeedback.shake, s);
  hitFeedback.flicker = Math.max(hitFeedback.flicker, HIT_FLICKER_BASE + Math.min(1, s) * HIT_FLICKER_PER_STRENGTH);
}

const _hitShakeEuler = new THREE.Euler();
const _hitShakeQ = new THREE.Quaternion();
// 描画の直前に呼ぶ（frameDt は実時間の秒）
function applyHitFeedbackBeforeRender(frameDt) {
  hitFeedback.shake *= Math.exp(-frameDt / HIT_SHAKE_DECAY);
  if (hitFeedback.shake < 0.004) hitFeedback.shake = 0;
  hitFeedback.saved = false;
  if (hitFeedback.shake > 0) {
    const s = hitFeedback.shake;
    hitFeedback.pos.copy(camera.position);
    hitFeedback.quat.copy(camera.quaternion);
    hitFeedback.saved = true;
    _hitShakeEuler.set((fxRandom() - 0.5) * 2 * HIT_SHAKE_ANGLE * s, (fxRandom() - 0.5) * 2 * HIT_SHAKE_ANGLE * s, (fxRandom() - 0.5) * 2 * HIT_SHAKE_ANGLE * s * 0.6);
    camera.quaternion.multiply(_hitShakeQ.setFromEuler(_hitShakeEuler));
    camera.position.x += (fxRandom() - 0.5) * 2 * HIT_SHAKE_OFFSET * s;
    camera.position.y += (fxRandom() - 0.5) * 2 * HIT_SHAKE_OFFSET * s;
    camera.position.z += (fxRandom() - 0.5) * 2 * HIT_SHAKE_OFFSET * s;
  }
  // レティクル HUD の赤い点滅
  if (hitFeedback.flicker > 0) {
    hitFeedback.flicker = Math.max(0, hitFeedback.flicker - frameDt);
    hitFeedback.stepTimer -= frameDt;
    if (hitFeedback.stepTimer <= 0) {
      hitFeedback.stepTimer = HIT_FLICKER_STEP * (0.6 + fxRandom() * 0.8);
      hitFeedback.visible = !hitFeedback.visible;
    }
    const on = hitFeedback.flicker > 0;
    reticleBox.classList.toggle('hit-red', on);
    reticleBox.classList.toggle('hit-off', on && !hitFeedback.visible);
  } else if (reticleBox.classList.contains('hit-red')) {
    reticleBox.classList.remove('hit-red', 'hit-off');
    hitFeedback.visible = true;
  }
}
// 描画のあとで呼ぶ（カメラを元に戻す）
function restoreCameraAfterHitShake() {
  if (!hitFeedback.saved) return;
  camera.position.copy(hitFeedback.pos);
  camera.quaternion.copy(hitFeedback.quat);
  hitFeedback.saved = false;
}


// ---------------------------------------------------------------- 段差・押し戻しの吸収（見た目だけ）
// 段差を登る（最大 1.25m）・壁から押し戻される・カメラの床からの持ち上げなど、速度と関係なく座標が飛んだ分だけを
// 逆向きのずれ（camJump.offset）として持ち、跳ね返らないばねで 0 へ戻す。ふだんの移動（速度の分）には効かない。
// ずれはカメラの位置にだけ描画の直前に足し、直後に戻す（向きは変えないので照準・射撃・同期・挙動の記録に影響しない）。
// 時間と上限は docs/mech-params.md の CAM_JUMP_*（パラメータエディタの「機体の動き」で調整できる）
const CAM_JUMP_NOISE = 0.01;      // 1 刻みでこれ未満の飛びは無視（計算の誤差）
const CAM_JUMP_TELEPORT = 6.0;    // 1 刻みでこれ以上動いたら吸収しない（再出撃・カタパルト・試合の開始）
const CAM_JUMP_FLOOR_SLACK = 0.2; // 吸収中でも、カメラが床（持ち上げの高さ）からこれ以上潜らない
const camJump = {
  offset: new THREE.Vector3(),
  vel: new THREE.Vector3(),
  prevPos: null,
  prevLift: 0,
  floorY: -Infinity,
  saved: null
};

function resetCameraJump() {
  camJump.offset.set(0, 0, 0);
  camJump.vel.set(0, 0, 0);
  camJump.prevPos = null;
  camJump.prevLift = 0;
}

// 追従カメラの更新の最後に呼ぶ（シミュレーションの刻みごと）。lift: 床からの持ち上げ量、floorY: 持ち上げの高さ
const _cjD = new THREE.Vector3();
function updateCameraJumpAbsorb(dt, lift, floorY) {
  camJump.floorY = floorY;
  if (!camJump.prevPos) {
    camJump.prevPos = mech.pos.clone();
    camJump.prevLift = lift;
    return;
  }
  // 実際に動いた量 − 速度で動くはずの量 ＝ 飛んだ分
  _cjD.copy(mech.pos).sub(camJump.prevPos).addScaledVector(mech.vel, -dt);
  camJump.prevPos.copy(mech.pos);
  const liftJump = lift - camJump.prevLift;
  camJump.prevLift = lift;
  if (_cjD.length() >= CAM_JUMP_TELEPORT || mech.isDestroyed) { camJump.offset.set(0, 0, 0); camJump.vel.set(0, 0, 0); return; }
  if (_cjD.length() >= CAM_JUMP_NOISE) camJump.offset.sub(_cjD);
  if (Math.abs(liftJump) >= CAM_JUMP_NOISE) camJump.offset.y -= liftJump;
  const max = Math.max(0, MECH_PARAMS.CAM_JUMP_MAX);
  if (camJump.offset.length() > max) camJump.offset.setLength(max);
  // 跳ね返らないばね（臨界減衰）。吸収する時間 T で残り約 1 割
  const step = (axis, T) => {
    const w = 4 / Math.max(0.02, T);
    const x = camJump.offset[axis], v = camJump.vel[axis];
    const a = -w * w * x - 2 * w * v;
    camJump.vel[axis] = v + a * dt;
    camJump.offset[axis] = x + camJump.vel[axis] * dt;
  };
  step('x', MECH_PARAMS.CAM_JUMP_TIME_H);
  step('z', MECH_PARAMS.CAM_JUMP_TIME_H);
  step('y', MECH_PARAMS.CAM_JUMP_TIME_V);
  if (camJump.offset.lengthSq() < 1e-6 && camJump.vel.lengthSq() < 1e-6) { camJump.offset.set(0, 0, 0); camJump.vel.set(0, 0, 0); }
}

// 描画の直前・直後（17-main-loop.js）
function applyCameraJumpBeforeRender() {
  if (camJump.offset.lengthSq() === 0 || isRespawnScreenShown()) return;
  camJump.saved = camera.position.clone();
  camera.position.add(camJump.offset);
  const minY = camJump.floorY - CAM_JUMP_FLOOR_SLACK;
  if (camera.position.y < minY) camera.position.y = Math.min(camJump.saved.y, minY);
}
function restoreCameraAfterJump() {
  if (!camJump.saved) return;
  camera.position.copy(camJump.saved);
  camJump.saved = null;
}
