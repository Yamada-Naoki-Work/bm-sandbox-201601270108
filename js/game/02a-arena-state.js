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
    // 天候: 曇天の夜。月は雲に隠れ、地上の街明かりが雲の底をぼんやり照らす（空は addCityNightSky）
    bgHex: 0x1a1d24,        // 地平線付近の霞の色（霧と空の下端をこの色でそろえる）
    fogDensity: 0.0029,
    hemiSky: 0x6c7a90,      // 雲越しの薄い夜空の光
    hemiGround: 0x2a1e16,   // 地上の街明かりの照り返し（暖色）
    hemiIntensity: 0.78,
    dirColor: 0xa9b8d6,     // 雲越しの月明かり（弱く青白い）
    dirIntensity: 0.42,
    spawnX: 0,
    spawnZ: 48
  }
};

// 起動したときのバトルエリア（既定は市街地）。開発・テスト用に URL の ?area=TEST_ARENA（または test / city）で変えられる
const DEFAULT_BATTLE_AREA = 'VOXEL_CITY';
function getBootAreaKey() {
  try {
    const q = (new URLSearchParams(window.location.search).get('area') || '').trim();
    const key = { test: 'TEST_ARENA', city: 'VOXEL_CITY' }[q.toLowerCase()] || q.toUpperCase();
    if (BATTLE_AREAS[key]) return key;
  } catch (_) {}
  return DEFAULT_BATTLE_AREA;
}
let currentAreaKey = getBootAreaKey();
let ARENA_HALF = BATTLE_AREAS[currentAreaKey].halfSize;
// マップの形: false = 正方形（中心から ±ARENA_HALF）、true = 円形（中心から半径 ARENA_HALF）。市街地は円形（02c-arena-voxel-city.js）
let ARENA_CIRCLE = false;
// 位置 (x, z) を、マップの端から margin 内側に収める。返す値は使い回しの一時オブジェクト（すぐに読むこと）
const _arenaClampOut = { x: 0, z: 0 };
function clampArenaXZ(x, z, margin = 0) {
  const lim = ARENA_HALF - margin;
  if (ARENA_CIRCLE) {
    const r = Math.hypot(x, z);
    if (r > lim && r > 1e-6) { const k = lim / r; x *= k; z *= k; }
  } else {
    x = Math.max(-lim, Math.min(lim, x));
    z = Math.max(-lim, Math.min(lim, z));
  }
  _arenaClampOut.x = x; _arenaClampOut.z = z;
  return _arenaClampOut;
}
// 位置 (x, z) がマップの端から margin より外か（margin が負なら端の外側へ広げて判定）
function isOutsideArena(x, z, margin = 0) {
  const lim = ARENA_HALF - margin;
  return ARENA_CIRCLE ? Math.hypot(x, z) > lim : (Math.abs(x) > lim || Math.abs(z) > lim);
}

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
