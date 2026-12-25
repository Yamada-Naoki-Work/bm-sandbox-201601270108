// ============================================================================
// 02a-arena-state.js
// バトルエリア定義・アリーナ状態・地形/接地クエリ
// 主な定義: BATTLE_AREAS, currentAreaKey, ARENA_HALF, arenaGroup, occluders, obstacles, raycastWalls, floorRaycastTargets, voxelTerrain, getGroundHeightAt, getSurfaceInfoAt, getFootprintGroundHeightAt, MECH_RADIUS, PLAYER_HIT_RADIUS, ENEMY_HIT_RADIUS, getSupportHeightAt
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---- 市街地の天候（夜・夕方・昼の曇天。天候以外は同じ）------------------------------------
// バトル開始前にメインメニューで選ぶ（この端末に保存）。対人VS はホストの天候に揃える（開始の合図で送る）。
// 光（月・太陽は雲越し）・空と雲の色・霧・外周のビルの窓明かりが変わる。光の向きや街の形は変えない
const CITY_WEATHER_KEY = 'bm.cityWeather.v1';
const CITY_WEATHERS = {
  // 曇天の夜（00161 からの既定）: 月は雲に隠れ、地上の街明かりが雲の底をぼんやり照らす
  NIGHT: { bgHex: 0x1a1d24, fogDensity: 0.0029, hemiSky: 0x6c7a90, hemiGround: 0x2a1e16, hemiIntensity: 0.78, dirColor: 0xa9b8d6, dirIntensity: 0.42,
    skyZenith: 0x07080c, cloudLow: 0x3a3230, cloudHigh: 0x1a1c24, windowLight: 1.0 },
  // 曇天の夕方: 雲の切れ目の低い夕日が雲の底を橙に染める。街明かりはつき始め
  DUSK: { bgHex: 0x6b5a55, fogDensity: 0.0026, hemiSky: 0xb39c94, hemiGround: 0x3e2e24, hemiIntensity: 0.95, dirColor: 0xffb27a, dirIntensity: 0.78,
    skyZenith: 0x2a2d3a, cloudLow: 0xc5826a, cloudHigh: 0x4b4653, windowLight: 0.55 },
  // 曇天の昼: 一面の灰色の雲。影は薄く、窓明かりは消えている
  DAY: { bgHex: 0x9aa3ad, fogDensity: 0.0024, hemiSky: 0xc8d0d8, hemiGround: 0x5c5852, hemiIntensity: 1.15, dirColor: 0xe9edf2, dirIntensity: 0.85,
    skyZenith: 0x7d8894, cloudLow: 0xbac0c8, cloudHigh: 0x969fa9, windowLight: 0.0 }
};
const CITY_WEATHER_KEYS = ['NIGHT', 'DUSK', 'DAY'];
let cityWeather = 'NIGHT';
try { const w = localStorage.getItem(CITY_WEATHER_KEY); if (CITY_WEATHERS[w]) cityWeather = w; } catch (_) {}
function getCityWeather() { return CITY_WEATHERS[cityWeather] || CITY_WEATHERS.NIGHT; }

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
    // 天候（夜・夕方・昼の曇天）で変わる光と霧。値は CITY_WEATHERS（空は addCityNightSky）
    get bgHex() { return getCityWeather().bgHex; },          // 地平線付近の霞の色（霧と空の下端をこの色でそろえる）
    get fogDensity() { return getCityWeather().fogDensity; },
    get hemiSky() { return getCityWeather().hemiSky; },
    get hemiGround() { return getCityWeather().hemiGround; },
    get hemiIntensity() { return getCityWeather().hemiIntensity; },
    get dirColor() { return getCityWeather().dirColor; },
    get dirIntensity() { return getCityWeather().dirIntensity; },
    spawnX: 0,
    spawnZ: 48
  },
  // 東京・繁華街の雑居ビル街（半壊）。試作中のステージ（02e-arena-tokyo.js）。天候は市街地と共通
  TOKYO_CITY: {
    id: 'TOKYO_CITY',
    get label() { return tx('area.tokyo.label'); },
    get shortLabel() { return tx('area.tokyo.short'); },
    halfSize: 246,
    get bgHex() { return getCityWeather().bgHex; },
    get fogDensity() { return getCityWeather().fogDensity; },
    get hemiSky() { return getCityWeather().hemiSky; },
    get hemiGround() { return getCityWeather().hemiGround; },
    get hemiIntensity() { return getCityWeather().hemiIntensity; },
    get dirColor() { return getCityWeather().dirColor; },
    get dirIntensity() { return getCityWeather().dirIntensity; },
    get launchPoints() { return TOKYO_LAUNCH_POINTS; },   // カタパルト射出は道路の端から（14-simulation.js の catapultLaunch）
    spawnX: 0,
    spawnZ: 226
  },
  // 川崎・臨海の工業地帯（半壊）。試作中のステージ（02g-arena-kawasaki.js）。広さは東京と同じ。天候は市街地と共通
  KAWASAKI: {
    id: 'KAWASAKI',
    get label() { return tx('area.kawasaki.label'); },
    get shortLabel() { return tx('area.kawasaki.short'); },
    halfSize: 246,
    get bgHex() { return getCityWeather().bgHex; },
    get fogDensity() { return getCityWeather().fogDensity; },
    get hemiSky() { return getCityWeather().hemiSky; },
    get hemiGround() { return getCityWeather().hemiGround; },
    get hemiIntensity() { return getCityWeather().hemiIntensity; },
    get dirColor() { return getCityWeather().dirColor; },
    get dirIntensity() { return getCityWeather().dirIntensity; },
    get launchPoints() { return KAWA_LAUNCH_POINTS; },   // カタパルト射出は道路の端から
    spawnX: 0,
    spawnZ: 226
  }
};
// 天候（CITY_WEATHERS）を使うエリアか
function isWeatherArea(key = currentAreaKey) { return key === 'VOXEL_CITY' || key === 'TOKYO_CITY' || key === 'KAWASAKI'; }

// 起動したときのバトルエリア（既定は市街地）。開発・テスト用に URL の ?area=TEST_ARENA（または test / city / tokyo）で変えられる
const DEFAULT_BATTLE_AREA = 'VOXEL_CITY';
function getBootAreaKey() {
  try {
    const q = (new URLSearchParams(window.location.search).get('area') || '').trim();
    const key = { test: 'TEST_ARENA', city: 'VOXEL_CITY', tokyo: 'TOKYO_CITY', kawasaki: 'KAWASAKI' }[q.toLowerCase()] || q.toUpperCase();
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
  cellMats: null,
  look: null            // 画面に見えている地面の高さ (x, z) → y。マップを作る所で入れる（当たりの heights は段々なので、足の接地はこちらを使う）
};

function getGroundHeightAt(x, z) {
  if (!voxelTerrain.enabled || !voxelTerrain.heights) return 0;
  const gx = Math.floor((x + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const gz = Math.floor((z + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const cx = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gx));
  const cz = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gz));
  return voxelTerrain.heights[cz * voxelTerrain.gridCount + cx];
}

// 画面に見えている地面の高さ（坂・瓦礫・なだらかな起伏）。見た目だけに使う。当たり判定は getGroundHeightAt
function getVisibleGroundHeightAt(x, z) {
  return voxelTerrain.enabled && voxelTerrain.look ? voxelTerrain.look(x, z) : getGroundHeightAt(x, z);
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

// 機体（自機・ライバル機・対人VS の相手・地上の敵メカ）の大きさ。メサイアの全高 3.33m（実寸）に合わせた倍率。
// 機体まわりの値（当たり・胴の高さ・弾の出る位置・骨組みのリグ）は、もともと全高 約2.26m の機体に合わせて決めたもので、それにこの倍率を掛けて使う。
// ドローンだけは対象外（もとの大きさのまま）
const MESSIAH_SIZE = 1 / 0.68;
const UNIT_RADIUS = 1.15;                          // 障害物との当たりの半径（m）: ドローン
const MECH_RADIUS = UNIT_RADIUS * MESSIAH_SIZE;    // 同: 機体（約1.69m）
const UNIT_FOOT_RADIUS = 0.78;                     // 足元の地面の高さを調べる半径（m）
// 被弾のコリジョン（胴体の中心からこの半径に入った弾が当たる）。撃破時の爆発範囲の基準にもなる（11c-wreck-explosion.js）
const PLAYER_HIT_RADIUS = 2.0;
const ENEMY_HIT_RADIUS = 2.3;

// skipOverhead: 下をくぐれる頭上の障害物（passUnder）の上面を数えない
// size: 乗っている物の大きさ（メサイアは MESSIAH_SIZE）
function getSupportHeightAt(x, z, currentY, prevY = currentY, skipOverhead = false, size = 1) {
  let supportY = getFootprintGroundHeightAt(x, z, UNIT_FOOT_RADIUS * size);
  const pad = UNIT_RADIUS * size;
  const refY = Math.max(currentY, prevY);
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (skipOverhead && obs.passUnder) continue;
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
