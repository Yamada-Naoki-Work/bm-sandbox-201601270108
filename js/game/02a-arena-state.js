// ============================================================================
// 02a-arena-state.js
// バトルエリア定義・アリーナ状態・地形/接地クエリ
// 主な定義: BATTLE_AREAS, currentAreaKey, ARENA_HALF, arenaGroup, occluders, obstacles, raycastWalls, floorRaycastTargets, voxelTerrain, getGroundHeightAt, getSurfaceInfoAt, getFootprintGroundHeightAt, MECH_RADIUS, PLAYER_HIT_RADIUS, ENEMY_HIT_RADIUS, getSupportHeightAt
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const BATTLE_AREAS = {
  TEST_ARENA: {
    id: 'TEST_ARENA',
    get label() { return tx('area.test.label'); },
    get shortLabel() { return tx('area.test.short'); },
    halfSize: 110,
    bgHex: bmHex('panel-bg-deep'),
    fogDensity: 0.0042,
    hemiSky: bmHex('sky-300'),
    hemiGround: bmHex('slate-900'),
    hemiIntensity: 0.82,
    dirColor: bmHex('white'),
    dirIntensity: 1.05,
    spawnX: 0,
    spawnZ: 22
  },
  VOXEL_CITY: {
    id: 'VOXEL_CITY',
    get label() { return tx('area.city.label'); },
    get shortLabel() { return tx('area.city.short'); },
    halfSize: 246,
    bgHex: 0x0d1118,
    fogDensity: 0.0024,
    hemiSky: 0x9fb8cc,
    hemiGround: 0x261d17,
    hemiIntensity: 0.92,
    dirColor: 0xffe2c4,
    dirIntensity: 1.15,
    spawnX: 0,
    spawnZ: 48
  }
};

let currentAreaKey = 'TEST_ARENA';
let ARENA_HALF = BATTLE_AREAS.TEST_ARENA.halfSize;

const arenaGroup = new THREE.Group();
scene.add(arenaGroup);

const occluders = [];
const obstacles = [];
const raycastWalls = [];
const floorRaycastTargets = [];

const voxelTerrain = {
  enabled: false,
  cellSize: 1.2,
  gridCount: 410,
  halfSpan: 246,
  heights: null,
  cellMats: null
};

function getGroundHeightAt(x, z) {
  if (!voxelTerrain.enabled || !voxelTerrain.heights) return 0;
  const gx = Math.floor((x + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const gz = Math.floor((z + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const cx = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gx));
  const cz = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gz));
  return voxelTerrain.heights[cz * voxelTerrain.gridCount + cx];
}

function getSurfaceInfoAt(x, y, z) {
  const pad = MECH_RADIUS + 0.15;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (
      x >= obs.x - obs.halfW - pad &&
      x <= obs.x + obs.halfW + pad &&
      z >= obs.z - obs.halfD - pad &&
      z <= obs.z + obs.halfD + pad &&
      Math.abs(y - obs.topY) <= 0.42
    ) {
      return { kind: 'HARD', dustHex: bmHex('slate-400') };
    }
  }
  if (!voxelTerrain.enabled || !voxelTerrain.cellMats) {
    return { kind: 'HARD', dustHex: bmHex('slate-400') };
  }
  const gx = Math.floor((x + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const gz = Math.floor((z + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const cx = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gx));
  const cz = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gz));
  const matId = voxelTerrain.cellMats[cz * voxelTerrain.gridCount + cx];
  // 0: コンクリート床, 1: アスファルト道路, 2: アスファルト白線, 3: コンクリート歩道 -> 火花
  if (matId === 0 || matId === 1 || matId === 2 || matId === 3) {
    return { kind: 'HARD', dustHex: bmHex('slate-400') };
  }
  // 4,5: クレーター土壌, 6,7: 土砂・砂礫地, 8: 土・草地, 9: 焦土 -> 土煙
  let dustHex = 0xb99d78;
  if (matId === 4 || matId === 5) dustHex = 0x7d6c5e;
  else if (matId === 6 || matId === 7) dustHex = 0xc9ae86;
  else if (matId === 8) dustHex = 0x8f8466;
  else if (matId === 9) dustHex = 0xa87654;
  return { kind: 'EARTH', dustHex };
}

function getFootprintGroundHeightAt(x, z, radius = 0.85) {
  if (!voxelTerrain.enabled || !voxelTerrain.heights) return 0;
  const diag = radius * 0.7071;
  let maxH = getGroundHeightAt(x, z);
  const offsets = [
    [radius, 0], [-radius, 0], [0, radius], [0, -radius],
    [diag, diag], [diag, -diag], [-diag, diag], [-diag, -diag]
  ];
  for (let i = 0; i < offsets.length; i++) {
    const h = getGroundHeightAt(x + offsets[i][0], z + offsets[i][1]);
    if (h > maxH) maxH = h;
  }
  return maxH;
}

const MECH_RADIUS = 1.15;
// 被弾のコリジョン（胴体の中心からこの半径に入った弾が当たる）。撃破時の爆発範囲の基準にもなる（11c-wreck-explosion.js）
const PLAYER_HIT_RADIUS = 1.35;
const ENEMY_HIT_RADIUS = 1.55;

function getSupportHeightAt(x, z, currentY, prevY = currentY) {
  let supportY = getFootprintGroundHeightAt(x, z, 0.78);
  const pad = MECH_RADIUS;
  const refY = Math.max(currentY, prevY);
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (
      x >= obs.x - obs.halfW - pad - 1e-4 &&
      x <= obs.x + obs.halfW + pad + 1e-4 &&
      z >= obs.z - obs.halfD - pad - 1e-4 &&
      z <= obs.z + obs.halfD + pad + 1e-4
    ) {
      if (refY >= obs.topY - 0.12 && obs.topY > supportY) {
        supportY = obs.topY;
      }
    }
  }
  return supportY;
}
