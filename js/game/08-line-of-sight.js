// ============================================================================
// 08-line-of-sight.js
// 視線・弾道クリア判定、敵の視認判定
// 主な定義: losRaycaster, isBlockedByVoxelTerrain, hasLineOfSight, hasBulletPathClear, _visEnd, _visDir, computeEnemyVisibleFromCamera, isEnemyVisibleFromCamera
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const losRaycaster = new THREE.Raycaster();

function isBlockedByVoxelTerrain(start, end) {
  if (!voxelTerrain.enabled || !voxelTerrain.heights) return false;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.8) return false;
  const sampleStep = Math.max(0.6, voxelTerrain.cellSize * 0.5);
  const steps = Math.min(480, Math.max(4, Math.ceil(dist / sampleStep)));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sx = start.x + dx * t;
    const sy = start.y + dy * t;
    const sz = start.z + dz * t;
    if (sy < getGroundHeightAt(sx, sz) + 0.04) {
      return true;
    }
  }
  return false;
}

function hasLineOfSight(fromPos, toPos, observerCrouching = false) {
  const start = new THREE.Vector3(fromPos.x, fromPos.y + (observerCrouching ? 0.85 : TORSO_CORE_Y + 0.45), fromPos.z);
  const end = new THREE.Vector3(toPos.x, toPos.y + TORSO_CORE_Y + 0.35, toPos.z);
  const dir = end.clone().sub(start);
  const dist = dir.length();
  if (dist < 0.5) return true;
  dir.normalize();

  losRaycaster.set(start, dir);
  losRaycaster.far = dist - 0.3;
  const hits = losRaycaster.intersectObjects(raycastWalls, false);
  if (hits.length > 0) return false;

  if (isBlockedByVoxelTerrain(start, end)) return false;
  return true;
}

function hasBulletPathClear(startWorld, targetPos) {
  const end = new THREE.Vector3(targetPos.x, targetPos.y + TORSO_CORE_Y + 0.22, targetPos.z);
  const dir = end.clone().sub(startWorld);
  const dist = dir.length();
  if (dist < 0.4) return true;
  dir.normalize();

  losRaycaster.set(startWorld, dir);
  losRaycaster.far = dist - 0.35;
  const hits = losRaycaster.intersectObjects(raycastWalls, false);
  if (hits.length > 0) return false;
  if (isBlockedByVoxelTerrain(startWorld, end)) return false;
  return true;
}

const _visEnd = new THREE.Vector3();
const _visDir = new THREE.Vector3();

function computeEnemyVisibleFromCamera(enemy) {
  const camPos = camera.position;
  for (let i = 0; i < 2; i++) {
    const y = i === 0 ? enemy.pos.y + TORSO_CORE_Y + 0.25 : enemy.pos.y + 1.85;
    _visEnd.set(enemy.pos.x, y, enemy.pos.z);
    if (isBlockedByVoxelTerrain(camPos, _visEnd)) continue;
    _visDir.copy(_visEnd).sub(camPos);
    const dist = _visDir.length();
    if (dist < 0.5) return true;
    _visDir.normalize();
    losRaycaster.set(camPos, _visDir);
    losRaycaster.far = dist - 0.4;
    const hits = losRaycaster.intersectObjects(raycastWalls, false);
    if (hits.length === 0) return true;
  }
  return false;
}

// 敵ごとに結果をキャッシュし、約0.09〜0.14秒おきに再判定する（毎フレームのレイキャストを廃止）
function isEnemyVisibleFromCamera(enemy) {
  const now = performance.now();
  if (enemy._visNextAt !== undefined && now < enemy._visNextAt) return enemy._visCached;
  enemy._visCached = computeEnemyVisibleFromCamera(enemy);
  enemy._visNextAt = now + 90 + Math.random() * 50;
  return enemy._visCached;
}
