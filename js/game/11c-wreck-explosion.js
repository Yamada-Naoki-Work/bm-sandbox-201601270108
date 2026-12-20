// ============================================================================
// 11c-wreck-explosion.js
// 撃破された機体（敵・味方を問わない）の残骸と爆発
//
//   HP が 0 になる → 残骸として WRECK_EXPLODE_DELAY 秒（2秒）残る（空中なら落下する）
//   → 爆発。爆発の範囲は「モデルの大きさ（モデルを包む球の半径）」の2倍の半径の球
//   → 範囲に入った機体（発生源以外）に一律のダメージ。ダメージ量は球の直径に比例
//        ダメージ = max(100, 25 × 直径)   … 半径 10m（直径 20m）で 500、最低 100
//   → 爆発の時点で発生源が接地していれば、地面に砂煙を上げる（07-ground-friction.js の spawnBlastGroundDust）
//   範囲内の機体が撃破されれば、その機体も 2 秒後に爆発する（誘爆）。
//
// 爆発の時刻・範囲・ダメージは固定ステップの中で決まる（全端末で同じ結果になる）。見た目だけ fxRandom を使う。
// 主な定義: WRECK_EXPLODE_DELAY, WRECK_BLAST_RADIUS_SCALE, WRECK_BLAST_MIN_DAMAGE, WRECK_BLAST_DAMAGE_PER_DIAMETER, WRECK_BLAST_IMPACT_PER_DAMAGE, getWreckBlastRadius, getWreckBlastDamage, startWreck, updateWrecks, detonateWreck
// ============================================================================
'use strict';

const WRECK_EXPLODE_DELAY = 2.0;               // HP 0 から爆発までの秒数
const WRECK_BLAST_RADIUS_SCALE = 2.0;          // 爆発半径 = モデルを包む球の半径 × これ
const WRECK_BLAST_MIN_DAMAGE = 100;            // 最低ダメージ
const WRECK_BLAST_DAMAGE_PER_DIAMETER = 25;    // 直径 1m あたりのダメージ（直径 20m = 半径 10m で 500）
const WRECK_BLAST_IMPACT_PER_DAMAGE = 0.03;    // ダメージ量に対する吹き飛ばしの強さ
const WRECK_DEFAULT_BOUND_RADIUS = 2.5;        // リグが無いときのモデルの大きさ（m）

function getWreckBlastRadius(boundRadius) {
  return (boundRadius > 0 ? boundRadius : WRECK_DEFAULT_BOUND_RADIUS) * WRECK_BLAST_RADIUS_SCALE;
}

function getWreckBlastDamage(radius) {
  return Math.max(WRECK_BLAST_MIN_DAMAGE, WRECK_BLAST_DAMAGE_PER_DIAMETER * radius * 2);
}

// HP が 0 になった時点で呼ぶ。entity は機体（mechs の要素）か敵
function startWreck(entity, rig) {
  entity.wreckTimer = WRECK_EXPLODE_DELAY;
  entity.wreckRadius = getWreckBlastRadius(rig ? rig.boundRadius : 0);
}

// 固定ステップごとに呼ぶ。爆発する残骸を先に集めてから爆発させる（爆発で撃破された機体はこのステップでは数えない）
function updateWrecks(dt) {
  const blasts = [];
  for (let i = 0; i < mechs.length; i++) {
    const m = mechs[i];
    if (!m.isDestroyed || !(m.wreckTimer > 0)) continue;
    const rig = getMechRig(m);
    if (rig) {
      rig.root.position.copy(m.pos);
      rig.root.rotation.y = m.yaw;
    }
    m.wreckTimer -= dt;
    if (m.wreckTimer <= 0) {
      m.wreckTimer = 0;
      blasts.push({ source: m, pos: m.pos.clone(), grounded: m.isGrounded, radius: m.wreckRadius, rig });
    }
  }
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e.alive || !(e.wreckTimer > 0)) continue;
    e.wreckTimer -= dt;
    if (e.wreckTimer <= 0) {
      e.wreckTimer = 0;
      // 敵は常に地面の上を移動する
      blasts.push({ source: e, pos: e.pos.clone(), grounded: true, radius: e.wreckRadius, rig: e.rig });
    }
  }
  for (let i = 0; i < blasts.length; i++) detonateWreck(blasts[i]);
}

function detonateWreck(blast) {
  const { source, pos, grounded, radius, rig } = blast;
  const center = new THREE.Vector3(pos.x, pos.y + TORSO_CORE_Y, pos.z);
  const damage = getWreckBlastDamage(radius);
  const impact = damage * WRECK_BLAST_IMPACT_PER_DAMAGE;
  if (rig) rig.root.visible = false;

  // ---- 見た目 ----
  MechAudio.playExplosion();
  spawnParticles(center, new THREE.Vector3(0, 9.0, 0), bmHex('red-500'), 34, 17);
  spawnParticles(center, new THREE.Vector3(0, 6.5, 0), bmHex('amber-400'), 26, 14);
  spawnParticles(center, new THREE.Vector3(0, 4.0, 0), bmHex('orange-500'), 22, 11);
  spawnGrenadeBlastEffect(pos, radius);
  if (grounded) {
    const surf = getSurfaceInfoAt(pos.x, pos.y, pos.z);
    spawnBlastGroundDust(pos.x, pos.y, pos.z, radius, surf.dustHex);
  }

  // ---- ダメージ（球と、相手の胴体の中心から MECH_RADIUS の範囲が重なれば当たり） ----
  const reach = radius + MECH_RADIUS;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (e === source || !e.alive) continue;
    const core = getEnemyCoreCenter(e);
    if (core.distanceTo(center) > reach) continue;
    const dir = new THREE.Vector3(core.x - center.x, 0, core.z - center.z);
    if (dir.lengthSq() > 1e-6) dir.normalize();
    damageEnemy(e, damage, core, bmHex('orange-500'), impact, dir);
  }
  if (mech !== source && !mech.isDestroyed) {
    const core = new THREE.Vector3(mech.pos.x, mech.pos.y + TORSO_CORE_Y, mech.pos.z);
    if (core.distanceTo(center) <= reach) {
      const dir = new THREE.Vector3(core.x - center.x, 0, core.z - center.z);
      if (dir.lengthSq() > 1e-6) dir.normalize();
      damagePlayer(damage, center, impact, dir);
    }
  }
}
