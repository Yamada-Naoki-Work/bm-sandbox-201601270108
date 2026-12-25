// ============================================================================
// 11-dom-refs.js
// DOM要素の参照（HUD・メニュー・ボタン・スライダー）
// 主な定義: threeCanvas, overlay2d, ctx2d, mainMenuOverlay, menuAreaCurrentLabel, menuAreaTestBtn, menuAreaCityBtn, startTestModeBtn, start120ModeBtn, mode120TimerBanner, mode120TimerValue, mode120KillsHud, mode120HighHud, mode120PenaltyNotice, … (+80)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const threeCanvas = document.getElementById('threeCanvas');
const overlay2d = document.getElementById('overlay2d');
const ctx2d = overlay2d.getContext('2d');

const mainMenuOverlay = document.getElementById('mainMenuOverlay');
const menuAreaCurrentLabel = document.getElementById('menuAreaCurrentLabel');
const menuAreaTestBtn = document.getElementById('menuAreaTestBtn');
const menuAreaCityBtn = document.getElementById('menuAreaCityBtn');
const startTestModeBtn = document.getElementById('startTestModeBtn');
const start120ModeBtn = document.getElementById('start120ModeBtn');

const mode120TimerBanner = document.getElementById('mode120TimerBanner');
const mode120TimerValue = document.getElementById('mode120TimerValue');
const mode120KillsHud = document.getElementById('mode120KillsHud');
const mode120HighHud = document.getElementById('mode120HighHud');
const mode120PenaltyNotice = document.getElementById('mode120PenaltyNotice');

const resultOverlay = document.getElementById('resultOverlay');
const resultKillsVal = document.getElementById('resultKillsVal');
const resultDeathsVal = document.getElementById('resultDeathsVal');
const resultNewRecordBadge = document.getElementById('resultNewRecordBadge');
const retry120Btn = document.getElementById('retry120Btn');
const backToMenuBtn = document.getElementById('backToMenuBtn');

const highscoreBtn = document.getElementById('highscoreBtn');
const openMenuFromDrawerBtn = document.getElementById('openMenuFromDrawerBtn');
const hsSummaryVal = document.getElementById('hsSummaryVal');
const highscoreModalOverlay = document.getElementById('highscoreModalOverlay');
const closeHighscoreBtn = document.getElementById('closeHighscoreBtn');
const hsBestKills = document.getElementById('hsBestKills');
const hsBestDeaths = document.getElementById('hsBestDeaths');
const highscoreList = document.getElementById('highscoreList');

const mechGauge = document.getElementById('mechGauge');
const mechGaugeLineShade = document.getElementById('mechGaugeLineShade');
const mechGaugeLine = document.getElementById('mechGaugeLine');
const mechGaugeDot = document.getElementById('mechGaugeDot');
const mechGaugeRing = document.getElementById('mechGaugeRing');
const shieldArcFill = document.getElementById('shieldArcFill');
const armorArcFill = document.getElementById('armorArcFill');
const leftArcBg = document.getElementById('leftArcBg');
const leftArcFill = document.getElementById('leftArcFill');
const leftArcLabel = document.getElementById('leftArcLabel');
const rightArcBg = document.getElementById('rightArcBg');
const rightArcFill = document.getElementById('rightArcFill');
const rightArcLabel = document.getElementById('rightArcLabel');
const bottomArcBg = document.getElementById('bottomArcBg');
const bottomArcDamage = document.getElementById('bottomArcDamage');
const bottomArcFill = document.getElementById('bottomArcFill');
const armorArcPct = document.getElementById('armorArcPct');
const shieldArcPct = document.getElementById('shieldArcPct');
const shieldGaugeLabel = document.getElementById('shieldGaugeLabel');
const armorGaugeLabel = document.getElementById('armorGaugeLabel');

const leftEquippedTag = document.getElementById('leftEquippedTag');
const rightEquippedTag = document.getElementById('rightEquippedTag');
const weaponRadialOverlay = document.getElementById('weaponRadialOverlay');
const radialTrackPaths = {
  LEFT:  [document.getElementById('radialBandLeft'),  document.getElementById('radialRailLeft')],
  RIGHT: [document.getElementById('radialBandRight'), document.getElementById('radialRailRight')]
};
const radialSlotNodes = {
  10: document.getElementById('radialSlot10'),
  9:  document.getElementById('radialSlot9'),
  8:  document.getElementById('radialSlot8'),
  7:  document.getElementById('radialSlot7'),
  2:  document.getElementById('radialSlot2'),
  3:  document.getElementById('radialSlot3'),
  4:  document.getElementById('radialSlot4'),
  5:  document.getElementById('radialSlot5')
};
const radialNameEls = {
  10: document.getElementById('radialName10'),
  9:  document.getElementById('radialName9'),
  8:  document.getElementById('radialName8'),
  7:  document.getElementById('radialName7'),
  2:  document.getElementById('radialName2'),
  3:  document.getElementById('radialName3'),
  4:  document.getElementById('radialName4'),
  5:  document.getElementById('radialName5')
};
const centerSwapBtn = document.getElementById('centerSwapBtn');
const centerSwapProgress = document.getElementById('centerSwapProgress');

const reticleBox = document.getElementById('reticleBox');
const reticleConverge = document.getElementById('reticleConverge');
const reticleTag = document.getElementById('reticleTag');
const lowBoostAlert = document.getElementById('lowBoostAlert');
const leftOorAlert = document.getElementById('leftOorAlert');
const rightOorAlert = document.getElementById('rightOorAlert');
const leftReloadStatusTag = document.getElementById('leftReloadStatusTag');
const rightReloadStatusTag = document.getElementById('rightReloadStatusTag');

const hudTopLeft = document.getElementById('hudTopLeft');
const hudTopRight = document.getElementById('hudTopRight');
const hudMinToggleBtn = document.getElementById('hudMinToggleBtn');
const tipsToggleBtn = document.getElementById('tipsToggleBtn');

const stateBadge = document.getElementById('stateBadge');
const speedVal = document.getElementById('speedVal');
const lockStageLabel = document.getElementById('lockStageLabel');
const lockTimerLabel = document.getElementById('lockTimerLabel');
const lockFill = document.getElementById('lockFill');
const actionToast = document.getElementById('actionToast');

const orbitCamBtn = document.getElementById('orbitCamBtn');
const autoFireBtn = document.getElementById('autoFireBtn');
const areaQuickBtn = document.getElementById('areaQuickBtn');
const audioToggleBtn = document.getElementById('audioToggleBtn');
const vibrateToggleBtn = document.getElementById('vibrateToggleBtn');
const commsHud = document.getElementById('commsHud');
const commsName = document.getElementById('commsName');
const commsText = document.getElementById('commsText');
const touchVizBtn = document.getElementById('touchVizBtn');
const rangeVisBtn = document.getElementById('rangeVisBtn');
const actionToastBtn = document.getElementById('actionToastBtn');
const resetBtn = document.getElementById('resetBtn');
const commsDebugBtn = document.getElementById('commsDebugBtn');
const invincibleDebugBtn = document.getElementById('invincibleDebugBtn');
const rivalBtn = document.getElementById('rivalBtn');
const startDuelModeBtn = document.getElementById('startDuelModeBtn');
const tuningResetBtn = document.getElementById('tuningResetBtn');
const tuningBtn = document.getElementById('tuningBtn');
const tuningDrawer = document.getElementById('tuningDrawer');
const weaponSpecBox = document.getElementById('weaponSpecBox');
const areaStyleVal = document.getElementById('areaStyleVal');
const areaTestBtn = document.getElementById('areaTestBtn');
const areaCityBtn = document.getElementById('areaCityBtn');
const areaTokyoBtn = document.getElementById('areaTokyoBtn');
const menuAreaTokyoBtn = document.getElementById('menuAreaTokyoBtn');
const areaKawasakiBtn = document.getElementById('areaKawasakiBtn');
const menuAreaKawasakiBtn = document.getElementById('menuAreaKawasakiBtn');
const frameStyleVal = document.getElementById('frameStyleVal');
const frameNewBtn = document.getElementById('frameNewBtn');
const frameHraesvelgrBtn = document.getElementById('frameHraesvelgrBtn');

const sensSlider = document.getElementById('sensSlider');
const inertiaSlider = document.getElementById('inertiaSlider');
const boostPowSlider = document.getElementById('boostPowSlider');
const distSlider = document.getElementById('distSlider');
const springSlider = document.getElementById('springSlider');

const sensVal = document.getElementById('sensVal');
const inertiaVal = document.getElementById('inertiaVal');
const boostPowVal = document.getElementById('boostPowVal');
const distVal = document.getElementById('distVal');
const springVal = document.getElementById('springVal');

const hintBar = document.getElementById('hintBar');
const closeHintBtn = document.getElementById('closeHintBtn');
