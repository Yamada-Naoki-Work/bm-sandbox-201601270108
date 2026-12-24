// ============================================================================
// 02d-arena-environment.js
// バトルエリア環境の適用と初期化
// 主な定義: applyBattleAreaEnvironment
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

function applyBattleAreaEnvironment(areaKey) {
  const cfg = BATTLE_AREAS[areaKey] || BATTLE_AREAS.TEST_ARENA;
  currentAreaKey = cfg.id;
  disposeArenaGroup();

  scene.background.setHex(cfg.bgHex);
  scene.fog.color.setHex(cfg.bgHex);
  scene.fog.density = cfg.fogDensity;

  hemiLight.color.setHex(cfg.hemiSky);
  hemiLight.groundColor.setHex(cfg.hemiGround);
  hemiLight.intensity = cfg.hemiIntensity;
  dirLight.color.setHex(cfg.dirColor);
  dirLight.intensity = cfg.dirIntensity;

  if (cfg.id === 'VOXEL_CITY') {
    buildVoxelCityArena();
  } else if (cfg.id === 'TOKYO_CITY') {
    buildTokyoCityArena();
  } else if (cfg.id === 'KAWASAKI') {
    buildKawasakiArena();
  } else {
    buildTestArena();
  }
}

applyBattleAreaEnvironment(currentAreaKey);
