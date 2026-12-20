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
// 主な定義: WRECK_EXPLODE_DELAY, WRECK_BLAST_RADIUS_SCALE, WRECK_BLAST_MIN_DAMAGE, WRECK_BLAST_DAMAGE_PER_DIAMETER, WRECK_BLAST_IMPACT_PER_DAMAGE, WRECK_GROUND_DRAG, WRECK_AIR_DRAG, getWreckBlastRadius, getWreckBlastDamage, startWreck, updateWrecks, detonateWreck
// ============================================================================
'use strict';

const WRECK_EXPLODE_DELAY = 2.0;               // HP 0 から爆発までの秒数
const WRECK_BLAST_RADIUS_SCALE = 3.0;          // 爆発半径 = モデルを包む球の半径 × これ
const WRECK_BLAST_MIN_DAMAGE = 100;            // 最低ダメージ
const WRECK_BLAST_DAMAGE_PER_DIAMETER = 50;    // 直径 1m あたりのダメージ（直径 20m = 半径 10m で 1000）
const WRECK_BLAST_IMPACT_PER_DAMAGE = 0.012;   // ダメージ量に対する吹き飛ばしの強さ（約700ダメージで約8.5m/秒）
const WRECK_GROUND_DRAG = 0.6;                 // 残骸が地面を滑るときの抵抗（/秒。生きている機体は 2.4 前後）
const WRECK_AIR_DRAG = 0.35;                   // 残骸が空中を飛ぶときの抵抗（/秒）
const WRECK_DEFAULT_BOUND_RADIUS = 2.5;        // リグが無いときのモデルの大きさ（m）
const WRECK_SLIDE_FRICTION_BONUS = 1.6;        // 残骸が滑るときの摩擦エフェクト（火花・土煙）の強さ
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
function startWreck(entity, rig) {
  entity.wreckTimer = WRECK_EXPLODE_DELAY;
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
  const x = p.x + (fxRandom() - 0.5) * 1.4;
  const y = p.y + TORSO_CORE_Y + (fxRandom() - 0.4) * 1.2;
  const z = p.z + (fxRandom() - 0.5) * 1.4;
  spawnWreckSparkBurst(x, y, z, getGroundHeightAt(x, z), count);
}

// 敵の残骸の動き（敵は地面に沿って動く）。とどめの勢いで滑り、障害物には当たって止まる
function moveEnemyWreck(e, dt) {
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
  e.pos.x = THREE.MathUtils.clamp(e.pos.x, -ARENA_HALF + 3.0, ARENA_HALF - 3.0);
  e.pos.z = THREE.MathUtils.clamp(e.pos.z, -ARENA_HALF + 3.0, ARENA_HALF - 3.0);
  e.pos.y = getFootprintGroundHeightAt(e.pos.x, e.pos.z, 0.95) + 0.03;
  emitMechGroundFriction(e, e.pos, e.vel, e.yaw, true, tuning.groundDragFactor, WRECK_SLIDE_FRICTION_BONUS, 0, dt);
  e.rig.root.position.copy(e.pos);
}

// 固定ステップごとに呼ぶ。爆発する残骸を先に集めてから爆発させる（爆発で撃破された機体はこのステップでは数えない）
function updateWrecks(dt) {
  const blasts = [];
  for (let i = 0; i < mechs.length; i++) {
    const m = mechs[i];
    if (!m.isDestroyed || !(m.wreckTimer > 0)) continue;
    // 機体の残骸の動きは integratePlayerMotion（抵抗だけ残骸用）。ここでは見た目を合わせる
    const rig = getMechRig(m);
    if (rig) {
      rig.root.position.copy(m.pos);
      rig.root.rotation.y = m.yaw;
    }
    m.wreckTimer -= dt;
    if (m.wreckTimer <= 0) {
      m.wreckTimer = 0;
      blasts.push({ source: m, pos: m.pos.clone(), radius: m.wreckRadius, rig });
    } else {
      emitWreckSparks(m, dt);
    }
  }
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.alive || !(e.wreckTimer > 0)) continue;
    moveEnemyWreck(e, dt);
    e.wreckTimer -= dt;
    if (e.wreckTimer <= 0) {
      e.wreckTimer = 0;
      blasts.push({ source: e, pos: e.pos.clone(), radius: e.wreckRadius, rig: e.rig });
    } else {
      emitWreckSparks(e, dt);
    }
  }
  for (let i = 0; i < blasts.length; i++) detonateWreck(blasts[i]);
}

function detonateWreck(blast) {
  const { source, pos, radius, rig } = blast;
  const center = new THREE.Vector3(pos.x, pos.y + TORSO_CORE_Y, pos.z);
  const damage = getWreckBlastDamage(radius);
  const impact = damage * WRECK_BLAST_IMPACT_PER_DAMAGE;
  if (rig) rig.root.visible = false;

  // ---- 見た目（ゲーム共通の範囲爆発。地面に届けば砂煙も出る）----
  spawnAreaExplosion(center, radius, { accentHex: bmHex('amber-400') });

  // ---- ダメージ（爆発の球と、相手の被弾コリジョンの球が重なれば当たり） ----
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e === source || !e.alive) continue;
    const core = getEnemyCoreCenter(e);
    if (core.distanceTo(center) > radius + e.hitRadius) continue;
    const dir = new THREE.Vector3(core.x - center.x, 0, core.z - center.z);
    if (dir.lengthSq() > 1e-6) dir.normalize();
    damageEnemy(e, damage, core, bmHex('orange-500'), impact, dir);
  }
  if (mech !== source && !mech.isDestroyed) {
    const core = new THREE.Vector3(mech.pos.x, mech.pos.y + TORSO_CORE_Y, mech.pos.z);
    if (core.distanceTo(center) <= radius + mech.hitRadius) {
      const dir = new THREE.Vector3(core.x - center.x, 0, core.z - center.z);
      if (dir.lengthSq() > 1e-6) dir.normalize();
      damagePlayer(damage, center, impact, dir);
    }
  }
}
