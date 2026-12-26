// ============================================================================
// 11c-wreck-explosion.js
// 撃破された機体（敵・味方を問わない）の残骸と爆発
//
//   HP が 0 になる → 残骸として WRECK_EXPLODE_DELAY 秒（2秒）残る
//     ・とどめの攻撃で受けた勢いは爆発の直前まで残る（抵抗を小さくするので、吹き飛ばされて滑っていく。空中なら落下する）
//     ・そのあいだ、強烈な火花を断続的に噴き出す（爆発の予兆。爆発が近づくほど間隔が詰まる）
//   → 爆発。範囲は「モデルを包む球の半径」の3倍の半径の球（自機 約7.0m、敵 約7.4〜7.9m）
//   → 範囲に入った機体（発生源以外）に一律のダメージ。ダメージ量は球の直径に比例（連鎖しやすいよう強め）
//        ダメージ = max(100, 50 × 直径)   … 半径 10m（直径 20m）で 1000、最低 100
//   → 見た目はゲーム共通の範囲爆発エフェクト（07b-area-explosion.js の spawnAreaExplosion。炎が全周囲に広がる・地面に届けば砂煙）
//   範囲内の機体が撃破されれば、その機体も 2 秒後に爆発する（誘爆）。吹き飛んだ残骸が別の機体のそばで爆発すれば連鎖する。
//
// 爆発の時刻・範囲・ダメージ・残骸の動きは固定ステップの中で決まる（全端末で同じ結果になる）。火花や砂煙は見た目だけ（fxRandom）。
// 主な定義: BLAST_LIFT_BASE, BLAST_LIFT_RATIO, BLAST_LIFT_MAX, applyBlastLift, RESPAWN_DROP_HEIGHT, DROP_CONTROL_HEIGHT, updateDropControl, playerAsTarget, applyDamageToTarget, WRECK_EXPLODE_DELAY, WRECK_BLAST_RADIUS_SCALE, WRECK_BLAST_MIN_DAMAGE, WRECK_BLAST_DAMAGE_PER_DIAMETER, WRECK_BLAST_IMPACT_PER_DAMAGE, WRECK_GROUND_DRAG, WRECK_AIR_DRAG, getWreckBlastRadius, getWreckBlastDamage, startWreck, updateWrecks, detonateWreck, applyBlastToUnits
// ============================================================================
'use strict';

// ---- 再出撃（すべてのユニット共通）------------------------------------------------
// 再出撃は高度 RESPAWN_DROP_HEIGHT（地面から）からの自由落下。高度 DROP_CONTROL_HEIGHT 以下になると操作・攻撃できる
const RESPAWN_DROP_HEIGHT = 20;
const DROP_CONTROL_HEIGHT = 10;

// 機体（mechs の要素）の降下中の操作禁止を、高度 DROP_CONTROL_HEIGHT 以下で解く（simulateMech から毎ステップ）
function updateDropControl(m) {
  if (!m.dropLocked) return;
  const groundY = getSupportHeightAt(m.pos.x, m.pos.z, m.pos.y, m.pos.y, false, MESSIAH_SIZE);
  if (m.isGrounded || m.pos.y - groundY <= DROP_CONTROL_HEIGHT) {
    m.dropLocked = false;
    if (m.isLocal) showActionFeedback(tx('fb.drop_control'), bmCss('emerald-400'));
  }
}

// ---- 攻撃の対象（自機も敵と同じ形で狙えるようにする）---------------------------------
// ライバル機などが自機を狙うときの対象。敵と同じく alive / pos / vel / name を持つ
const playerAsTarget = {
  isPlayerTarget: true,
  name: 'PLAYER',
  get alive() { return !mech.isDestroyed; },
  get pos() { return mech.pos; },
  get vel() { return mech.vel; }
};

// 対象が自機なら damagePlayer、敵なら damageEnemy
function applyDamageToTarget(target, dmg, hitPos, colorHex, impactForce, impulseDir, attackerPos, attack = null, kind = 'bullet') {
  if (!target) return;
  if (target.isPlayerTarget) damagePlayer(dmg, attackerPos || hitPos, impactForce, impulseDir, attack, kind);
  else damageEnemy(target, dmg, hitPos, colorHex, impactForce, impulseDir, kind, attack);
}

// ---- 爆発の衝撃で吹き飛ぶ（すべての範囲爆発で共通）-----------------------------------
// 爆発に巻き込まれたユニットは、水平の吹き飛ばしに加えて上向きの勢いを受け、原則として宙に浮いて吹っ飛ぶ。
// 上向きの速さ = BLAST_LIFT_BASE + 水平の吹き飛ばしの強さ × BLAST_LIFT_RATIO（最大 BLAST_LIFT_MAX, m/秒）
const BLAST_LIFT_BASE = 8.0;
const BLAST_LIFT_RATIO = 0.3;
const BLAST_LIFT_MAX = 16.0;

function liftMech(m, lift, impactForce = Infinity) {
  if (m.blow) return;   // 吹き飛んでいる途中は、その軌道のまま（11j-knockdown.js）
  // 安定射撃モード: 弱い衝撃（BRACED_IMPACT_THRESHOLD 未満）では浮かない。強い衝撃ではアンカーが外れて吹き飛ぶ
  if (isBracedStance(m) && m.isGrounded) {
    if (resolveBracedImpact(m, impactForce) <= 0) {
      if (m.isLocal) kickSpringCamera(0, 0.4, 0);
      return;
    }
  }
  m.vel.y = Math.max(m.vel.y, lift);
  m.isGrounded = false;
  m.airBrakeActive = false;
  m.airBrakeTimer = 0;
  m.airBrakeRamp = 0;
  if (m.isLocal) kickSpringCamera(0, lift * 0.35, 0);
}

// target: 自機（playerAsTarget か mech）・敵ユニット（地上メカ・ドローン・ライバル機）。撃破された残骸も吹き飛ぶ
// liftSpeed: 上向きの速さを直接決めるとき（シールドのパルス）
function applyBlastLift(target, impactForce, liftSpeed = 0) {
  if (!target) return;
  { const w = target.isPlayerTarget ? mech : target; if (w.wreckTimer === WRECK_EXPLODE_DELAY) impactForce *= MECH_PARAMS.FATAL_IMPACT_MUL; }   // この爆発がとどめだった
  const lift = liftSpeed || THREE.MathUtils.clamp(BLAST_LIFT_BASE + (impactForce || 0) * BLAST_LIFT_RATIO, BLAST_LIFT_BASE, BLAST_LIFT_MAX);
  if (target.isPlayerTarget || target === mech) {
    liftMech(mech, lift, impactForce || 0);
  } else if (target.kind === 'RIVAL') {
    liftMech(target.mech, lift, impactForce || 0);
  } else if (target.kind === 'DRONE') {
    target.vy = Math.max(target.vy, lift);
  } else {
    // 地上の敵メカ: 着地するまで AI は動かず、勢いのまま飛ぶ（13-combat-update.js の落下処理）
    target.dropVy = Math.max(target.dropVy || 0, lift);
    target.falling = true;
    target.blown = true;
  }
}

const WRECK_EXPLODE_DELAY = 2.0;               // HP 0 から爆発までの秒数
const WRECK_BLAST_RADIUS_SCALE = 3.0;          // 爆発半径 = モデルを包む球の半径 × これ
const WRECK_BLAST_MIN_DAMAGE = 100;            // 最低ダメージ
const WRECK_BLAST_DAMAGE_PER_DIAMETER = 50;    // 直径 1m あたりのダメージ（直径 20m = 半径 10m で 1000）
const WRECK_BLAST_IMPACT_PER_DAMAGE = 0.012;   // ダメージ量に対する吹き飛ばしの強さ（約700ダメージで約8.5m/秒）
const WRECK_GROUND_DRAG = 0.6;                 // 残骸が地面を滑るときの抵抗（/秒。生きている機体は 2.4 前後）
const WRECK_AIR_DRAG = 0.35;                   // 残骸が空中を飛ぶときの抵抗（/秒）
const WRECK_DEFAULT_BOUND_RADIUS = 2.5;        // リグが無いときのモデルの大きさ（m）
const WRECK_SLIDE_FRICTION_BONUS = 2.6;        // 残骸が滑るときの摩擦エフェクト（火花・土煙）の強さ
// 爆発予兆の火花（見た目だけ）
const WRECK_SPARK_INTERVAL_MIN = 0.05;         // 噴き出す間隔（秒）。爆発が近づくほど短くなる
const WRECK_SPARK_INTERVAL_MAX = 0.22;
const WRECK_SPARK_COUNT_MIN = 8;               // 1回に出す火花の数
const WRECK_SPARK_COUNT_MAX = 18;

function getWreckBlastRadius(boundRadius) {
  return (boundRadius > 0 ? boundRadius : WRECK_DEFAULT_BOUND_RADIUS) * WRECK_BLAST_RADIUS_SCALE;
}

function getWreckBlastDamage(radius) {
  return Math.max(WRECK_BLAST_MIN_DAMAGE, WRECK_BLAST_DAMAGE_PER_DIAMETER * radius * 2);
}

// HP が 0 になった時点で呼ぶ。entity は機体（mechs の要素）か敵、rig はその見た目。とどめの攻撃の勢い（vel）はそのまま残す
// 撃破から爆発までの崩れ落ちる姿勢（05-mech-rig.js の applyWreckCollapsePose）。地面に突く膝は撃破ごとに左右を入れ替える（見た目だけ）
const WRECK_AIR_POSE_RATE = 0.3;   // 空中では姿勢の崩れを遅く進める（落ちながら膝を突ききらない）
let wreckKneelToggle = 1;
function startWreck(entity, rig) {
  entity.wreckTimer = WRECK_EXPLODE_DELAY;
  entity.wreckPoseT = 0;
  // 立ち方の足した分はそのまま崩れる姿勢に含める（再出撃のあとで引かないように忘れる。05-mech-rig.js）
  { const ms = entity.messiahStance || (entity.mech && entity.mech.messiahStance); if (ms) ms.add.fill(0); }
  // 警戒射撃の立ち方（肩幅・アンカー・腰の沈み）は撃破された時点で解く（05-mech-rig.js）
  { const mm = entity.mech || entity; mm.wreckTouch = mm.wreckFx = null; if (mm.messiahStance) clearMessiahAlertPose(rig, mm); }
  wreckKneelToggle = -wreckKneelToggle;
  entity.wreckKneelSide = wreckKneelToggle;
  entity.wreckRadius = getWreckBlastRadius(rig ? rig.boundRadius : 0);
  entity.wreckSparkTimer = 0;
}

// 爆発予兆の火花（見た目だけ。間隔と数は fxRandom）
function emitWreckSparks(entity, dt) {
  entity.wreckSparkTimer -= dt;
  if (entity.wreckSparkTimer > 0) return;
  const urgency = 1 - THREE.MathUtils.clamp(entity.wreckTimer / WRECK_EXPLODE_DELAY, 0, 1);   // 0 → 1（爆発直前）
  const interval = THREE.MathUtils.lerp(WRECK_SPARK_INTERVAL_MIN, WRECK_SPARK_INTERVAL_MAX, fxRandom());
  entity.wreckSparkTimer = interval * (1 - 0.6 * urgency);
  const count = Math.round(THREE.MathUtils.lerp(WRECK_SPARK_COUNT_MIN, WRECK_SPARK_COUNT_MAX, fxRandom()) * (1 + 0.5 * urgency));
  const p = entity.pos;
  const k = getUnitCoreY(entity) / TORSO_CORE_Y;   // 機体の大きさ
  const x = p.x + (fxRandom() - 0.5) * 1.4 * k;
  const y = p.y + (TORSO_CORE_Y + (fxRandom() - 0.4) * 1.2) * k;
  const z = p.z + (fxRandom() - 0.5) * 1.4 * k;
  spawnWreckSparkBurst(x, y, z, getGroundHeightAt(x, z), count);
}

// 敵の残骸の動き（敵は地面に沿って動く）。とどめの勢いで滑り、障害物には当たって止まる
function moveEnemyWreck(e, dt) {
  if (e.kind === 'RIVAL') {
    // ライバル機の残骸の動きは機体のシミュレーション（integratePlayerMotion）。見た目だけ合わせる
    e.rig.root.position.copy(e.pos);
    e.rig.root.rotation.y = e.yaw;
    return;
  }
  if (e.kind === 'DRONE') {
    moveDroneWreck(e, dt);
    return;
  }
  const drag = Math.exp(-WRECK_GROUND_DRAG * dt);
  e.vel.x *= drag;
  e.vel.z *= drag;
  const nextX = e.pos.x + e.vel.x * dt;
  const nextZ = e.pos.z + e.vel.z * dt;
  const pad = MECH_RADIUS + 0.45;
  if (!pointCollidesObstacle2D(nextX, nextZ, pad)) {
    e.pos.x = nextX;
    e.pos.z = nextZ;
  } else if (!pointCollidesObstacle2D(nextX, e.pos.z, pad)) {
    e.pos.x = nextX;
    e.vel.z = 0;
  } else if (!pointCollidesObstacle2D(e.pos.x, nextZ, pad)) {
    e.pos.z = nextZ;
    e.vel.x = 0;
  } else {
    e.vel.x = 0;
    e.vel.z = 0;
  }
  { const c = clampArenaXZ(e.pos.x, e.pos.z, 3.0); e.pos.x = c.x; e.pos.z = c.z; }
  // 宙に浮いていれば（爆風で吹き飛んだ・落下中）重力で落ちる
  const groundY = getFootprintGroundHeightAt(e.pos.x, e.pos.z, 0.95 * MESSIAH_SIZE) + 0.03;
  let grounded = true;
  if ((e.dropVy || 0) > 0 || e.pos.y > groundY + 0.05) {
    e.dropVy = (e.dropVy || 0) - GRAVITY * dt;
    e.pos.y += e.dropVy * dt;
    if (e.pos.y <= groundY) {
      e.pos.y = groundY;
      e.dropVy = 0;
    } else {
      grounded = false;
    }
  } else {
    e.pos.y = groundY;
  }
  emitMechGroundFriction(e, e.pos, e.vel, e.yaw, grounded, tuning.groundDragFactor, WRECK_SLIDE_FRICTION_BONUS, 0, dt);
  e.rig.root.position.copy(e.pos);
}

// 固定ステップごとに呼ぶ。爆発する残骸を先に集めてから爆発させる（爆発で撃破された機体はこのステップでは数えない）
function updateWrecks(dt) {
  const blasts = [];
  for (let i = 0; i < mechs.length; i++) {
    const m = mechs[i];
    if (m.ownerUnit || !m.isDestroyed || !(m.wreckTimer > 0)) continue;   // 敵として出ている機体は敵の側で数える
    // 機体の残骸の動きは integratePlayerMotion（抵抗だけ残骸用）。ここでは見た目を合わせる
    const rig = getMechRig(m);
    if (rig) {
      rig.root.position.copy(m.pos);
      rig.root.rotation.y = m.yaw;
    }
    m.wreckTimer -= dt;
    if (m.wreckTimer <= 0) {
      m.wreckTimer = 0;
      blasts.push({ source: m, pos: m.pos.clone(), vel: m.vel.clone(), radius: m.wreckRadius, rig });
    } else {
      emitWreckSparks(m, dt);
    }
  }
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.alive || !(e.wreckTimer > 0)) continue;
    moveEnemyWreck(e, dt);
    if (e.kind !== 'DRONE' && e.rig && e.rig.leftLeg) {
      // 機体（地上の敵メカ・ライバル機）は片膝から崩れ落ちて項垂れる。航跡は止めずに消えていかせる
      const grounded = e.mech ? e.mech.isGrounded : true;
      e.wreckPoseT = (e.wreckPoseT || 0) + dt * (grounded ? 1 : WRECK_AIR_POSE_RATE);
      applyWreckCollapsePose(e.rig, e.wreckPoseT, e.wreckKneelSide || 1);
      if (e.trailSet) updateFighterMechTrails(e.rig, e.trailSet, { wingtipActive: false, strakeActive: false, exhaustActive: false });
      if (e.kind === 'RIVAL' && e.mech) updateThrusterFlames(dt, simTime, false, e.mech, e.rig, true);   // 噴射炎は消えていく（00222）
    }
    e.wreckTimer -= dt;
    if (e.wreckTimer <= 0) {
      e.wreckTimer = 0;
      blasts.push({ source: e, pos: e.pos.clone(), vel: new THREE.Vector3(e.vel.x, 0, e.vel.z), radius: e.wreckRadius, rig: e.rig });
    } else {
      emitWreckSparks(e, dt);
    }
  }
  updateWreckScatters(dt);
  for (let i = 0; i < blasts.length; i++) detonateWreck(blasts[i]);
}

function detonateWreck(blast) {
  const { source, pos, radius, rig } = blast;
  const center = new THREE.Vector3(pos.x, pos.y + getUnitCoreY(source), pos.z);
  const damage = getWreckBlastDamage(radius);
  const impact = damage * WRECK_BLAST_IMPACT_PER_DAMAGE;
  if (rig && !startWreckScatter(rig, center, blast.vel)) rig.root.visible = false;   // メサイアは手足がばらばらに飛び散る（11k-wreck-scatter.js）

  // ---- 見た目（ゲーム共通の範囲爆発。地面に届けば砂煙も出る）----
  spawnAreaExplosion(center, radius, { accentHex: bmHex('amber-400') });

  applyBlastToUnits(center, radius, damage, impact, source);
}

// 爆発の範囲に入った全ユニットに一律のダメージと水平の衝撃（残骸の爆発・車の小爆発）。source: 対象から外すユニット、lift: 宙に浮かせるか
function applyBlastToUnits(center, radius, damage, impact, source = null, lift = true) {
  // ---- ダメージ（爆発の球と、相手の被弾コリジョンの球が重なれば当たり） ----
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e === source || !e.alive) continue;
    const core = getEnemyCoreCenter(e);
    if (core.distanceTo(center) > radius + e.hitRadius) continue;
    const dir = new THREE.Vector3(core.x - center.x, 0, core.z - center.z);
    if (dir.lengthSq() > 1e-6) dir.normalize();
    damageEnemy(e, damage, core, bmHex('orange-500'), impact, dir, 'blast');
    if (lift) applyBlastLift(e, impact);
  }
  if (mech !== source && !mech.isDestroyed) {
    const core = new THREE.Vector3(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z);
    if (core.distanceTo(center) <= radius + mech.hitRadius) {
      const dir = new THREE.Vector3(core.x - center.x, 0, core.z - center.z);
      if (dir.lengthSq() > 1e-6) dir.normalize();
      damagePlayer(damage, center, impact, dir, null, 'blast');
      if (lift) applyBlastLift(playerAsTarget, impact);
    }
  }
}
