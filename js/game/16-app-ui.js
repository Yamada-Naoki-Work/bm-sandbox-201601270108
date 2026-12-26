// ============================================================================
// 16-app-ui.js
// リサイズ・リセット・エリア/モード切替・メニュー/ボタン配線
// 主な定義: resizeViewport, resetAll, updateAreaButtonsUI, switchBattleArea, startMode, openMainMenu, menuOpenErrLogBtn, enemyAttackBtn, updateFrameButtonsUI
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

function resizeViewport() {
  compassTopOffset = null;   // コンパスの位置は向きで変わるので測り直す（15-overlay2d.js）
  const { w, h } = getViewportSize();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const aspect = w / h;
  currentBaseFov = computeOrientationAdjustedFov(aspect);
  const targetLayout = getTargetHandedLayout(w, h);
  layoutState.isLandscape = targetLayout.isLandscape;
  layoutState.targetReticleFracX = targetLayout.reticleFracX;
  if (!springCam.initialized) {
    layoutState.currentReticleFracX = targetLayout.reticleFracX;
    springCam.currentShoulder = targetLayout.shoulder;
    springCam.lookLateralFactor = targetLayout.lookLateralFactor;
    springCam.camDistScale = targetLayout.camDistScale;
    springCam.camHeightBase = targetLayout.camHeight;
  }
  camera.aspect = aspect;
  applyCameraReticleViewOffset(w, h);
  syncRenderScaleMax();
  renderer.setPixelRatio(getRenderPixelRatio());   // 3D は自動調整された解像度（01-scene-setup.js）。HUD は dpr のまま
  renderer.setSize(w, h, false);
  overlay2d.width = Math.round(w * dpr);
  overlay2d.height = Math.round(h * dpr);
  applyHandedSwapButtonPosition();
}

window.addEventListener('resize', resizeViewport);
// iPhone は回転の直後に画面の大きさを遅れて報告することがあるので、少しあとにも測り直す（ページのずれも戻す）
window.addEventListener('orientationchange', () => {
  [80, 300, 700].forEach((ms) => setTimeout(() => {
    if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
    resizeViewport();
  }, ms));
});
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => resizeViewport());
if (typeof ResizeObserver !== 'undefined' && viewportEl) {
  new ResizeObserver(() => resizeViewport()).observe(viewportEl);
}
resizeViewport();

function resetAll(customFeedback = null) {
  dropReplayRecord();   // 試合の途中のやり直し（01b-replay.js）
  const areaCfg = BATTLE_AREAS[currentAreaKey] || BATTLE_AREAS.TEST_ARENA;
  const spawnY = getGroundHeightAt(areaCfg.spawnX, areaCfg.spawnZ);
  cancelActiveInput();
  cancelRadialSwapSession();
  setHudMinimized(true);
  setTipsVisible(false);
  clearAllProjectiles();
  clearAllGrenades();
  clearRangeSwapPulses();
  clearGroundFrictionEffects();
  floatingLabels.length = 0;
  hitIndicators.length = 0;
  destroyFlashTimer = 0;
  clearAllVaporTrails();
  for (const tr of getTrailSetList(playerTrailSet)) {
    tr.dead = false;
    tr.detached = false;
    tr.points.length = 0;
    scene.add(tr.mesh);
    scene.add(tr.lineMesh);
    vaporTrails.push(tr);
  }
  mech.pos.set(areaCfg.spawnX, spawnY, areaCfg.spawnZ);
  mech.vel.set(0, 0, 0);
  mech.yaw = 0;
  mech.pitch = DEFAULT_FREE_PITCH;
  mech.legYaw = 0;
  mech.isGrounded = true;
  mech.maxHp = MECH_PARAMS.ARMOR_MAX;
  mech.hp = mech.maxHp;
  resetMechDefense(mech);
  syncArmorHudImmediate(1.0);
  mech.state = 'IDLE';
  mech.boostSource = 'NONE';
  mech.lastSlideSign = 0;
  mech.lastSlideTime = 0;
  mech.slideBlendFactor = 1.0;
  mech.stateTimer = 0;
  mech.airBrakeActive = false;
  mech.airBrakeTimer = 0;
  mech.airBrakeRamp = 0;
  mech.stableBurst.phase = 'NONE';   // 安定射撃モードも解除（アンカーは引き込んだ状態から）
  exitCoverState(mech);                 // カバー状態も解除
  mech.coverPose = 0;
  mech.coverPopTimer = 0;
  mech.legYaw = null;
  mech.stableBurst.timer = 0;
  mech.stableBurst.still = 0;
  mech.stableAnchor = 0;
  mech.retroHoldTick = -1e9;
  mech.airBrakeParticleTimer = 0;
  // 切り返し・連続後退の判定時刻は simTime 基準。試合開始で simTime が 0 に戻るので、前の試合の値を消す
  mech.lastSlideSign = 0;
  mech.lastSlideTime = 0;
  mech.lastDownFlickTime = -Infinity;
  mech.boostGauge = 100;
  mech.overheated = false;
  mech.melee = null;
  mech.blow = null; mech.blowEndTick = undefined;
  mech.meleeSwingTimer = 0;
  mech.leftMeleeSwingTimer = 0;
  mech.rightMeleeSwingTimer = 0;
  mech.isDestroyed = false;
  mech.respawnTimer = 0;
  mech.wreckTimer = 0;
  mech.prevVelX = 0;
  mech.prevVelZ = 0;
  mech.landingImpactVy = 0;
  mech.frictionSparkAcc = 0;
  mech.frictionDustAcc = 0;
  applyHandedSwapButtonPosition();
  playerRig.root.visible = true;
  resetFrameMotion(playerRig);
  syncRigArmWeapons();

  resetLockState(null);
  lockSystem.left.recoilTimer = 0;
  lockSystem.left.recoilDuration = 0;
  lockSystem.left.pendingReload = false;
  lockSystem.left.reloadTimer = 0;
  lockSystem.right.recoilTimer = 0;
  lockSystem.right.recoilDuration = 0;
  lockSystem.right.pendingReload = false;
  lockSystem.right.reloadTimer = 0;
  lockSystem.manualUnlockCooldown = 0;
  swipeSmooth.pendingYaw = 0;
  swipeSmooth.pendingPitch = 0;
  swipeSmooth.lastAngularSpeed = 0;
  for (let i = 0; i < mechs.length; i++) mechs[i].commands.length = 0;
  autoLevelIdleTimer = 0;
  longTapPulse = null;
  input.longTapPreview = null;
  clearTouchViz();

  springCam.initialized = false;
  springCam.lockBlend = 0;
  springCam.lockEngageTimer = 0;
  springCam.lockAcquireElapsed = 0;
  springCam.lockOffsetQuat.identity();
  springCam.smoothedViewDir.set(0, 0, -1);
  springCam.lockViewVel.set(0, 0, 0);
  springCam.wasOrbitLocked = false;
  springCam.unlockOffset.set(0, 0, 0);
  springCam.localLag.set(0, 0, 0);
  springCam.vel.set(0, 0, 0);
  unlockDampTimer = 0;

  resetAreaProps();
  spawnEnemies();
  showActionFeedback(
    customFeedback || tx('fb.reset_done', { area: areaCfg.label }),
    bmCss('sky-400')
  );
}

function updateAreaButtonsUI() {
  const isTest = currentAreaKey === 'TEST_ARENA', isCity = !isTest;   // 市街地・東京は同じ琥珀色
  const cfg = BATTLE_AREAS[currentAreaKey];
  if (areaQuickBtn) {
    areaQuickBtn.textContent = tx('area.quick_btn', { area: cfg.shortLabel });
    areaQuickBtn.style.borderColor = isCity ? bmCss('amber-500') : '';
    areaQuickBtn.style.color = isCity ? bmCss('amber-100') : '';
  }
  if (areaStyleVal) {
    areaStyleVal.textContent = cfg.label;
  }
  if (areaTestBtn) {
    areaTestBtn.style.background = !isCity ? bmRgba('sky-400', 0.28) : '';
    areaTestBtn.style.borderColor = !isCity ? bmCss('sky-400') : '';
    areaTestBtn.style.color = !isCity ? bmCss('white') : '';
  }
  for (const [btn, key] of [[areaCityBtn, 'VOXEL_CITY'], [areaTokyoBtn, 'TOKYO_CITY'], [areaKawasakiBtn, 'KAWASAKI']]) {
    if (!btn) continue;
    const on = currentAreaKey === key;
    btn.style.background = on ? bmRgba('amber-500', 0.28) : '';
    btn.style.borderColor = on ? bmCss('amber-500') : '';
    btn.style.color = on ? bmCss('orange-50') : '';
  }
  if (menuAreaCurrentLabel) {
    menuAreaCurrentLabel.textContent = cfg.label;
    menuAreaCurrentLabel.style.color = isCity ? bmCss('amber-400') : bmCss('sky-400');
  }
  if (menuAreaTestBtn) {
    menuAreaTestBtn.classList.toggle('active', !isCity);
  }
  if (menuAreaCityBtn) {
    menuAreaCityBtn.classList.toggle('active', currentAreaKey === 'VOXEL_CITY');
  }
  if (menuAreaTokyoBtn) {
    menuAreaTokyoBtn.classList.toggle('active', currentAreaKey === 'TOKYO_CITY');
  }
  if (menuAreaKawasakiBtn) {
    menuAreaKawasakiBtn.classList.toggle('active', currentAreaKey === 'KAWASAKI');
  }
  updateWeatherButtonsUI();
}

// バトルエリアと天候の選択（#battleAreaPicker）を置く。netReady: 対人VS の準備画面（ホストだけ。エリアはホストが決める）、それ以外は出撃前のウィンドウ
function placeBattleAreaPicker(netReady = false) {
  const el = document.getElementById('battleAreaPicker'), before = document.getElementById(netReady ? 'netLenField' : 'testBattleTitle');
  if (netReady) before.before(el); else before.after(el);
}
// 市街地の天候の選択（市街地のときだけ出す）
function updateWeatherButtonsUI() {
  const row = document.getElementById('menuWeatherRow');
  if (!row) return;
  row.classList.toggle('hidden', !isWeatherArea());
  row.querySelectorAll('.menu-weather-btn').forEach((b) => b.classList.toggle('active', b.dataset.weather === cityWeather));
}
document.querySelectorAll('#menuWeatherRow .menu-weather-btn').forEach((b) => b.addEventListener('click', () => {
  MechAudio.unlock();
  MechAudio.playUiClick();
  setCityWeather(b.dataset.weather);
  updateWeatherButtonsUI();
}));

function switchBattleArea(areaKey) {
  if (!BATTLE_AREAS[areaKey] || currentAreaKey === areaKey) return;
  applyBattleAreaEnvironment(areaKey);
  updateAreaButtonsUI();
  const cfg = BATTLE_AREAS[areaKey];
  resetAll(
    areaKey === 'VOXEL_CITY'
      ? tx('fb.area_switch_city')
      : tx('fb.area_switch', { area: cfg.label })
  );
}

updateAreaButtonsUI();

// opts.seed: 試合のシード（対人VS ではホストが配る値を渡す。省略時は新しく作る）
// バトル開始時もカタパルト射出にするマップ（それ以外のマップは出撃地点の地上から始まる）
const BATTLE_START_CATAPULT_AREAS = ['VOXEL_CITY', 'TOKYO_CITY', 'KAWASAKI'];

function startMode(modeKey, opts = {}) {
  if (titleReplay.on && !titleReplay.building) stopTitleReplay();   // メニューの背景（01f-title-replay.js）
  if (!opts.testLoadout) leaveTestLoadout();
  endVsMatch();         // 対戦のスコアと時間（15k-vs-match.js）。対戦なら、このあと beginVsMatch で始まる
  leaveControlTest();   // 操作テスト中に別のモードを始めたら片づける（16h-control-test.js）
  replay.cur = null;
  vsAiCount = modeKey === 'DUEL' ? Math.max(1, Math.min(VS_AI_MAX, opts.vsAi | 0 || 1)) : 1;      // 対AI戦の AI の数（11e-rival.js・15n-vs-ffa.js）
  setMatchSeed(opts.seed ?? makeMatchSeed());
  resetMatchClock();
  if (resultOverlay) resultOverlay.classList.remove('open');
  if (mainMenuOverlay && !titleReplay.on) mainMenuOverlay.classList.add('hidden');
  gameModeState.mode = (modeKey === 'MODE_120' || modeKey === 'DUEL') ? modeKey : 'TEST';
  gameModeState.screen = 'PLAYING';
  gameModeState.timerRemaining = MODE_120_DURATION;
  gameModeState.kills = 0;
  gameModeState.deaths = 0;
  gameModeState.penaltyFlashTimer = 0;
  gameModeState.penaltyNoticeTimer = 0;
  syncMode120TimerHUD();

  const areaCfg = BATTLE_AREAS[currentAreaKey] || BATTLE_AREAS.TEST_ARENA;
  const replayConfig = getReplayConfig(gameModeState.mode, opts.vsLen);
  if (vsAiCount > 1) replayConfig.vsAi = vsAiCount;
  resetAll(
    gameModeState.mode === 'MODE_120'
      ? tx('fb.mode120_start', { area: areaCfg.label })
      : (gameModeState.mode === 'DUEL' ? tx('fb.duel_start', { area: areaCfg.label }) : tx('fb.test_start', { area: areaCfg.label }))
  );
  resetReplayBaseline();
  beginReplayRecord(replayConfig);   // リプレイの記録（01b-replay.js）
  startHudBoot();   // HUD が順番に立ち上がる（15h-hud-boot.js）
  // 市街地マップでは、バトル開始もカタパルト射出（マップ端の上空から出撃地点へ弾き出される。14-simulation.js の catapultLaunch）
  if (BATTLE_START_CATAPULT_AREAS.includes(currentAreaKey)) {
    catapultLaunch(mech, areaCfg.spawnX, areaCfg.spawnZ);
    for (const e of enemies) {
      if (e.kind === 'RIVAL' && e.mech) { const sp = e.spawn || getRivalSpawn(); catapultLaunch(e.mech, sp.x, sp.z); }
    }
  }
  // 開始時の司令部の通話。続けて相棒が話す（16j-idol-calls.js）
  showAllWeaponLabels(hudBoot.on ? HUD_BOOT.names[0] : 0);   // 機体に付いている武器の名前を全部出す（15e）
  resetIdolCalls();
  presentComms({ key: gameModeState.mode === 'MODE_120' ? 'call.hq_start_120' : 'call.hq_start_test', seconds: 3, speaker: 'callname.hq', prio: COMMS_PRIO_HQ });
  noteIdolEvent('start');
}

function openMainMenu() {
  if (replay.on) { exitReplay(); return; }
  finishReplayRecord();
  leaveControlTest();
  leaveTestLoadout();
  endVsMatch();
  netOnOpenMainMenu();   // 対人VS の試合中なら終わらせる（15b-net-match.js）
  gameModeState.screen = 'MENU';
  gameModeState.penaltyFlashTimer = 0;
  gameModeState.penaltyNoticeTimer = 0;
  setHudMinimized(true);
  setTipsVisible(false);
  syncMode120TimerHUD();
  updateAreaButtonsUI();
  if (resultOverlay) resultOverlay.classList.remove('open');
  if (mainMenuOverlay) mainMenuOverlay.classList.remove('hidden');
  cancelActiveInput();
  cancelRadialSwapSession();
}

if (menuAreaTestBtn) {
  menuAreaTestBtn.addEventListener('click', () => {
    MechAudio.unlock();
    MechAudio.playUiClick();
    switchBattleArea('TEST_ARENA');
  });
}

if (menuAreaCityBtn) {
  menuAreaCityBtn.addEventListener('click', () => {
    MechAudio.unlock();
    MechAudio.playUiClick();
    switchBattleArea('VOXEL_CITY');
  });
}

for (const btn of [menuAreaTokyoBtn, areaTokyoBtn]) {
  if (btn) btn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    switchBattleArea('TOKYO_CITY');
  });
}

for (const btn of [menuAreaKawasakiBtn, areaKawasakiBtn]) {
  if (btn) btn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    switchBattleArea('KAWASAKI');
  });
}

// ---- テストモードの設定（メインメニューで「テストモード」を押すと開くウィンドウ） ----
//   敵の攻撃: あり / なし
//   出現する敵: RIVAL_ONLY（ライバル機のみ）/ NO_RIVAL（ライバル機以外のみ＝従来のテストモード）/ ALL（全て）
// 選んだ内容はこの端末に保存し、次に開いたときの初期値にする
const TEST_BATTLE_KEY = 'bm.testBattle.v1';
const TEST_BATTLE_ENEMY_SETS = ['RIVAL_ONLY', 'NO_RIVAL', 'ALL'];
// 武装: 自機とライバル機の、左右それぞれのスロット（js/14-weapons-config.js の WEAPON_SLOTS）。腕の武器は上面・下面に2つまで（同じ武器でもよい）、背中の武器は1つまで
//   'NONE' は空き。start は、始めたときに使うスロット（全部空きなら null）。プリセットは docs/texts.md の testopt.preset_<キー>
const makeTestArm = (upper, lower, shoulder, start) => ({ upper, lower, shoulder, start });
const TEST_LOADOUT_PRESETS = {
  DEFAULT: { LEFT: makeTestArm('AR', 'BL', 'GR', 'lower'), RIGHT: makeTestArm('AR', 'SG', 'ATR', 'upper') },
  MELEE: { LEFT: makeTestArm('NONE', 'BL', 'NONE', 'lower'), RIGHT: makeTestArm('NONE', 'NONE', 'NONE', null) }
};
const TEST_LOADOUT_SIDES = ['own', 'rival'];
const getLoadoutSides = () => (loadoutMode === 'TEST' || loadoutMode === 'VS_AI' ? TEST_LOADOUT_SIDES : ['own']);      // いま開いているウィンドウで選べる側
const copyTestLoadout = (p) => ({ LEFT: { ...p.LEFT }, RIGHT: { ...p.RIGHT } });
const testBattleOptions = { attack: true, enemies: 'NO_RIVAL', own: copyTestLoadout(TEST_LOADOUT_PRESETS.DEFAULT), rival: copyTestLoadout(TEST_LOADOUT_PRESETS.DEFAULT) };
// そのスロットに付けられる武器（docs/weapons.md の「装備できる武器」と mount）
const getSlotWeapons = (arm, slot) => ARM_WEAPON_POOLS[arm].filter((k) => (WEAPONS[k].mount === 'shoulder') === (slot === 'shoulder'));
function readTestArm(arm, v, base) {
  if (v === 'NONE') return makeTestArm('NONE', 'NONE', 'NONE', null);
  if (typeof v === 'string') return ARM_WEAPON_POOLS[arm].includes(v) ? { ...base, [WEAPONS[v].mount]: v, start: WEAPONS[v].mount } : { ...base };      // 以前の保存（左右1つずつ）
  if (!v || !WEAPON_SLOTS.every((q) => v[q] === 'NONE' || getSlotWeapons(arm, q).includes(v[q]))) return { ...base };
  const a = makeTestArm(v.upper, v.lower, v.shoulder, v.start);
  fixTestArmStart(a);
  return a;
}
function fixTestArmStart(a) {
  if (!WEAPON_SLOTS.includes(a.start) || a[a.start] === 'NONE') a.start = WEAPON_SLOTS.find((q) => a[q] !== 'NONE') || null;
}
try {
  const saved = JSON.parse(localStorage.getItem(TEST_BATTLE_KEY) || 'null');
  if (saved) {
    if (typeof saved.attack === 'boolean') testBattleOptions.attack = saved.attack;
    if (TEST_BATTLE_ENEMY_SETS.includes(saved.enemies)) testBattleOptions.enemies = saved.enemies;
    for (const side of TEST_LOADOUT_SIDES) for (const arm of ['LEFT', 'RIGHT']) if (saved[side]) testBattleOptions[side][arm] = readTestArm(arm, saved[side][arm], TEST_LOADOUT_PRESETS.DEFAULT[arm]);
  }
} catch (_) {}

function syncEnemyAttackButton() {
  const btn = document.getElementById('enemyAttackBtn');
  if (!btn) return;
  btn.textContent = enemyAttackEnabled ? tx('drawer.enemy_atk_on') : tx('drawer.enemy_atk_off');
  btn.classList.toggle('green', enemyAttackEnabled);
  btn.classList.toggle('off', !enemyAttackEnabled);
}
function syncRivalButton() {
  if (rivalBtn) rivalBtn.textContent = rivalSummoned ? tx('drawer.rival_on') : tx('drawer.rival_off');
}
// 敵の攻撃と出現する敵をまとめて設定する（試合を始める前に呼ぶ。設定画面のボタン表示も合わせる）
function applyEnemyOptions(attack, enemySet) {
  enemyAttackEnabled = attack;
  testRivalOnly = enemySet === 'RIVAL_ONLY';
  rivalSummoned = enemySet !== 'NO_RIVAL';
  syncEnemyAttackButton();
  syncRivalButton();
}

function renderTestBattleOptions() {
  document.querySelectorAll('#testBattleOverlay [data-attack]').forEach((b) => b.classList.toggle('selected', (b.dataset.attack === 'on') === testBattleOptions.attack));
  document.querySelectorAll('#testBattleOverlay [data-enemies]').forEach((b) => b.classList.toggle('selected', b.dataset.enemies === testBattleOptions.enemies));
  document.querySelectorAll('#testBattleOverlay [data-preset]').forEach((b) => {
    const p = JSON.stringify(TEST_LOADOUT_PRESETS[b.dataset.preset]);
    b.classList.toggle('selected', getLoadoutSides().every((side) => JSON.stringify(testBattleOptions[side]) === p));
  });
  document.querySelectorAll('#testBattleOverlay .test-slot').forEach((b) => {
    const { side, arm, slot } = b.dataset, a = testBattleOptions[side][arm], E = testLoadoutEdit;
    b.textContent = a[slot] === 'NONE' ? tx('testopt.none') : getHudWeaponName(a[slot]);
    b.classList.toggle('empty', a[slot] === 'NONE');
    b.classList.toggle('selected', a.start === slot);
    b.classList.toggle('editing', Boolean(E) && E.side === side && E.arm === arm && E.slot === slot);
  });
  renderTestWeaponPicker();
  document.getElementById('testLoadoutRival').classList.toggle('unused', loadoutMode === 'TEST' && testBattleOptions.enemies === 'NO_RIVAL');
}
// 武装: スロットの枠を押すと、その枠に付けられる武器が下に並ぶ。武器の入った枠を押すと、それを最初に使う
let testLoadoutEdit = null;      // { side, arm, slot } 選んでいる枠
function buildTestLoadoutSlots() {
  document.querySelectorAll('#testBattleOverlay .test-slots').forEach((host) => {
    const { side } = host.dataset, head = document.createElement('div');
    head.className = 'test-arm head';
    head.append(document.createElement('span'), ...WEAPON_SLOTS.map((q) => Object.assign(document.createElement('div'), { textContent: tx(`testopt.slot_${q}`) })));
    host.append(head);
    for (const arm of ['LEFT', 'RIGHT']) {
      const row = document.createElement('div');
      row.className = 'test-arm';
      row.append(Object.assign(document.createElement('span'), { textContent: arm === 'LEFT' ? tx('testopt.arm_l') : tx('testopt.arm_r') }));
      for (const slot of WEAPON_SLOTS) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'test-opt-btn weapon test-slot';
        Object.assign(b.dataset, { side, arm, slot });
        b.addEventListener('click', () => {
          MechAudio.playUiClick();
          const a = testBattleOptions[side][arm];
          testLoadoutEdit = { side, arm, slot };
          if (a[slot] !== 'NONE') a.start = slot;
          renderTestBattleOptions();
        });
        row.append(b);
      }
      host.append(row);
    }
    host.append(Object.assign(document.createElement('div'), { className: 'test-pick' }));
  });
}
function renderTestWeaponPicker() {
  const E = testLoadoutEdit;
  document.querySelectorAll('#testBattleOverlay .test-slots').forEach((host) => {
    const pick = host.querySelector('.test-pick'), on = Boolean(E) && host.dataset.side === E.side;
    pick.hidden = !on;
    pick.replaceChildren(...(on ? [...getSlotWeapons(E.arm, E.slot), 'NONE'] : []).map((k) => {
      const b = document.createElement('button'), a = testBattleOptions[E.side][E.arm];
      b.type = 'button'; b.className = `test-opt-btn weapon${a[E.slot] === k ? ' selected' : ''}`;
      b.dataset.pick = k;
      b.textContent = k === 'NONE' ? tx('testopt.none') : getHudWeaponName(k);
      b.addEventListener('click', () => {
        MechAudio.playUiClick();
        a[E.slot] = k;
        if (k !== 'NONE') a.start = E.slot;
        fixTestArmStart(a);
        renderTestBattleOptions();
      });
      return b;
    }));
  });
}
// 選んだ武装 → 最初に使う武器 { LEFT, RIGHT } と、持ち込む武装（m.carry）
function resolveTestLoadout(sel) {
  const arms = {}, carry = { loadout: {}, slots: {} };
  for (const arm of ['LEFT', 'RIGHT']) {
    const { start, ...own } = sel[arm];
    arms[arm] = start ? own[start] : 'NONE';
    carry.loadout[arm] = own; carry.slots[arm] = start;
  }
  return { arms, carry };
}
function setPlayerArms(arms, carry = null) {
  equippedArms.LEFT = arms.LEFT; equippedArms.RIGHT = arms.RIGHT;
  playerCarry = mech.carry = carry;
  syncRigArmWeapons();
  rebuildWeaponRangeVisuals();
}
// 選んだ武装をやめて、始める前の自機の武装に戻す（メニューへ戻る・別のモードを始めるとき）
function leaveTestLoadout() {
  if (!testLoadout) return;
  const { own } = testLoadout;
  testLoadout = null;
  setPlayerArms(own);
}
// 同じウィンドウを4通りに使う。VS_AI: 対AI戦（試合の長さと両機の武装。15k-vs-match.js）／TEST: 敵と両機の武装 / MODE_120: 自機の武装だけ選んで出撃 / NET: 対人VS の準備中に自機の武装だけ決める
// 自機の武装（testBattleOptions.own）は、どのモードでも共通
let loadoutMode = 'TEST', loadoutBefore = null;
function openTestBattleOptions(mode = 'TEST') {
  loadoutMode = mode;
  loadoutBefore = copyTestLoadout(testBattleOptions.own);
  testLoadoutEdit = null;
  const ov = document.getElementById('testBattleOverlay');
  ov.dataset.mode = mode;
  if (mode !== 'NET') placeBattleAreaPicker();      // 対人VS の武装選びのあいだは、準備画面に置いたまま
  document.getElementById('testBattleTitle').textContent = mode === 'NET' ? tx('testopt.title_net') : mode === 'MODE_120' ? tx('testopt.title_120') : mode === 'VS_AI' ? tx('testopt.title_ai') : tx('testopt.title');
  document.getElementById('testBattleStartBtn').textContent = mode === 'NET' ? tx('testopt.decide') : tx('testopt.start');
  renderTestBattleOptions();
  ov.classList.add('open');
  ov.scrollTop = ov.querySelector('.pilot-setup-card').scrollTop = 0;
}
const isLoadoutOpen = () => document.getElementById('testBattleOverlay').classList.contains('open');
function closeTestBattleOptions() {
  document.getElementById('testBattleOverlay').classList.remove('open');
}
function cancelTestBattleOptions() {
  if (loadoutMode !== 'TEST' && loadoutBefore) testBattleOptions.own = loadoutBefore;      // 選び直す前に戻す
  closeTestBattleOptions();
}
function saveTestBattleOptions() {
  try { localStorage.setItem(TEST_BATTLE_KEY, JSON.stringify(testBattleOptions)); } catch (_) {}
}
// 選んだ武装を持って試合を始める。rivalSel: 相手の武装（ライバル機・対人VS の相手）。null なら標準
function startModeWithLoadout(modeKey, rivalSel, opts = {}) {
  leaveTestLoadout();
  const own = resolveTestLoadout(testBattleOptions.own), rival = rivalSel ? resolveTestLoadout(rivalSel) : null;
  testLoadout = { own: { ...equippedArms }, rival: rival && rival.arms, rivalCarry: rival && rival.carry };
  setPlayerArms(own.arms, own.carry);
  startMode(modeKey, { ...opts, testLoadout: true });
}
function startTestBattle() {
  saveTestBattleOptions();
  closeTestBattleOptions();
  applyEnemyOptions(testBattleOptions.attack, testBattleOptions.enemies);
  startModeWithLoadout('TEST', testBattleOptions.rival);
}
// 120秒モード（メインメニューの入口は廃止。始めるなら openTestBattleOptions('MODE_120')）は、テストモードで選んだ敵の設定を持ち込まず、標準（敵の攻撃あり・追加のライバル機なし）で始める
function start120Battle() {
  applyEnemyOptions(true, 'NO_RIVAL');
  startModeWithLoadout('MODE_120', null);
}
function decideLoadout() {
  if (loadoutMode === 'TEST') { startTestBattle(); return; }
  saveTestBattleOptions();
  closeTestBattleOptions();
  if (loadoutMode === 'MODE_120') start120Battle();
  else if (loadoutMode === 'VS_AI') startVsAi();
  else { netSendLoadout(); netRenderReady(); }
}
// 対人VS の準備画面に出す1行（左右とも 腕の上・腕の下・背中。空きは出さない）
function describeOwnLoadout() {
  const side = (arm) => { const a = testBattleOptions.own[arm], n = WEAPON_SLOTS.filter((q) => a[q] !== 'NONE').map((q) => getHudWeaponName(a[q])); return n.length ? n.join('・') : tx('testopt.none'); };
  return `${tx('testopt.arm_l')} ${side('LEFT')}\n${tx('testopt.arm_r')} ${side('RIGHT')}`;
}
// 相手から届いた武装（形がおかしければ標準）
function readPeerLoadout(v) {
  const D = TEST_LOADOUT_PRESETS.DEFAULT;
  return { LEFT: readTestArm('LEFT', v && v.LEFT, D.LEFT), RIGHT: readTestArm('RIGHT', v && v.RIGHT, D.RIGHT) };
}

startTestModeBtn.addEventListener('click', () => {
  MechAudio.unlock();
  MechAudio.playUiClick();
  // 先にシンクロ（指の癖の調整）をするかを聞く（16e-finger-tune.js）。テストは window.BM_SKIP_SYNC_ASK = true で飛ばす
  if (window.BM_SKIP_SYNC_ASK) openTestBattleOptions();
  else openSyncAsk();
});
document.querySelectorAll('#testBattleOverlay [data-attack]').forEach((b) => b.addEventListener('click', () => {
  MechAudio.playUiClick();
  testBattleOptions.attack = b.dataset.attack === 'on';
  renderTestBattleOptions();
}));
document.querySelectorAll('#testBattleOverlay [data-enemies]').forEach((b) => b.addEventListener('click', () => {
  MechAudio.playUiClick();
  testBattleOptions.enemies = b.dataset.enemies;
  renderTestBattleOptions();
}));
buildTestLoadoutSlots();
document.querySelectorAll('#testBattleOverlay [data-preset]').forEach((b) => b.addEventListener('click', () => {
  MechAudio.playUiClick();
  for (const side of getLoadoutSides()) testBattleOptions[side] = copyTestLoadout(TEST_LOADOUT_PRESETS[b.dataset.preset]);
  testLoadoutEdit = null;
  renderTestBattleOptions();
}));
document.getElementById('testBattleStartBtn').addEventListener('click', () => { MechAudio.unlock(); MechAudio.playUiClick(); decideLoadout(); });
document.getElementById('testBattleCancelBtn').addEventListener('click', () => { MechAudio.playUiClick(); cancelTestBattleOptions(); });

const menuOpenErrLogBtn = document.getElementById('menuOpenErrLogBtn');
if (menuOpenErrLogBtn) {
  menuOpenErrLogBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    if (typeof window.__BM_OPEN_ERROR_LOG__ === 'function') {
      window.__BM_OPEN_ERROR_LOG__();
    }
  });
}
if (areaQuickBtn) {
  areaQuickBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    const keys = Object.keys(BATTLE_AREAS);
    const nextArea = keys[(keys.indexOf(currentAreaKey) + 1) % keys.length];
    switchBattleArea(nextArea);
  });
}
if (areaTestBtn) {
  areaTestBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    switchBattleArea('TEST_ARENA');
  });
}
if (areaCityBtn) {
  areaCityBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    switchBattleArea('VOXEL_CITY');
  });
}
if (audioToggleBtn) {
  audioToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = !MechAudio.isEnabled();
    MechAudio.setEnabled(next);
    if (next) {
      MechAudio.unlock();
      MechAudio.playUiClick();
    }
    audioToggleBtn.textContent = next ? '🔊 SE: ON' : '🔇 SE: OFF';
    audioToggleBtn.style.opacity = next ? '' : '0.55';
  });
}
// 通話テキストHUD（文言は docs/texts.md の call.* ）。表示時間はシミュレーション時間で数える
const commsState = { remaining: 0, prio: 0, wait: 0 };   // prio: 出ている通話の優先度（16j-idol-calls.js）。wait: 着信音のあいだ、文字を待たせる残り（秒。16q-comms-ring.js）
// speakerKey は話者名のキー（callname.*）。省略すると話者名なし。
// callname.idol・callname.idol_* は I.D.O.L.（黄色）、それ以外は人間（白）。ルビは js/03b-ruby.js
// 話者のカテゴリ（名前の上の小さな文字）: 敵は SPEAKER_ENEMY_KEYS に足すか callname.enemy_* の形のキーにする。
// 同じ人が敵味方を行き来する場面では、showComms の最後の引数 cat（'enemy'・'friend'・'idol'）で台詞ごとに指定する
const SPEAKER_CATEGORY_TEXTS = { enemy: () => tx('comms.cat_enemy'), friend: () => tx('comms.cat_friend'), idol: () => tx('comms.cat_idol') };
const SPEAKER_ENEMY_KEYS = new Set(['callname.guerrilla']);
const isIdolSpeaker = (key) => /^callname\.idol(_|$)/.test(key || '');
function getSpeakerCategory(key) {
  if (isIdolSpeaker(key)) return 'idol';
  return SPEAKER_ENEMY_KEYS.has(key) || /^callname\.enemy_/.test(key) ? 'enemy' : 'friend';
}
function showComms(key, seconds = 4, vars, speakerKey, cat) {
  if (!commsHud || !commsText) return;
  if (replay.on) { commsState.remaining = commsState.wait = commsState.prio = 0; return; }      // リプレイでは、だれの通話も出さない（字幕・着信音・声。01b-replay.js）
  const category = cat || getSpeakerCategory(speakerKey);
  let ruby = renderRubyText(commsText, key, vars);
  // 表示の瞬間の白い光彩アニメーションを毎回やり直す
  commsHud.classList.remove('glow-in');
  void commsHud.offsetWidth;
  if (commsName) {
    if (speakerKey) ruby = renderRubyText(commsName, speakerKey) || ruby;
    else commsName.textContent = '';
    commsName.classList.toggle('hidden', !speakerKey);
    if (speakerKey) commsName.dataset.cat = SPEAKER_CATEGORY_TEXTS[category]();
  }
  commsHud.classList.toggle('idol', isIdolSpeaker(speakerKey));
  commsHud.classList.toggle('has-ruby', ruby);
  commsHud.classList.remove('hidden');
  commsState.wait = playCommsRing(category);   // 着信音 → 文字と声
  commsHud.classList.toggle('ringing', commsState.wait > 0);
  if (commsState.wait <= 0) commsHud.classList.add('glow-in');
  commsState.remaining = seconds;
  commsState.prio = 0;
  playVoice(key, commsState.wait);   // 声のある台詞だけ（16n-voice.js）
  syncCommsRule();
}
// 話者名の下の罫線を、本文のいちばん長い行の幅にそろえる（文字の大きさに対する割合で持つので、画面を回しても合う）
function syncCommsRule() {
  if (!commsName || !commsText) return;
  const range = document.createRange();
  range.selectNodeContents(commsText);
  const box = commsText.getBoundingClientRect(), scale = box.width / (commsText.offsetWidth || 1) || 1;
  const font = parseFloat(getComputedStyle(commsText).fontSize) || 14;
  commsHud.style.setProperty('--comms-rule', (range.getBoundingClientRect().width / scale / font).toFixed(3));
}
// 敵（ゲリラ兵）を倒すたびに流す、強いプレイヤーへの恐れ・嫉妬のセリフ（8種類。直前と同じものは続けない）
const GUERRILLA_KILL_CALLS = [
  'call.guerrilla_kill_1', 'call.guerrilla_kill_2', 'call.guerrilla_kill_3', 'call.guerrilla_kill_4',
  'call.guerrilla_kill_5', 'call.guerrilla_kill_6', 'call.guerrilla_kill_7', 'call.guerrilla_kill_8'
];
let lastGuerrillaCallIdx = -1;
function showGuerrillaKillComms() {
  if (fireLesson.active) return;   // 射撃の練習の標的は喋らない（16f-fire-lesson.js）
  let idx = Math.floor(fxRandom() * GUERRILLA_KILL_CALLS.length);
  if (idx === lastGuerrillaCallIdx) idx = (idx + 1 + Math.floor(fxRandom() * (GUERRILLA_KILL_CALLS.length - 1))) % GUERRILLA_KILL_CALLS.length;
  lastGuerrillaCallIdx = idx;
  // 相棒の撃破の報告のあとに流れる（続けて倒したら新しいほうだけ）
  idolCalls.queue = idolCalls.queue.filter((q) => q.speaker !== 'callname.guerrilla');
  idolCalls.queue.push({ key: GUERRILLA_KILL_CALLS[idx], seconds: 3.5, speaker: 'callname.guerrilla', prio: COMMS_PRIO_GUERRILLA, until: simTime + 4 });
}
// デバッグ: 通話テキストを、全セリフからランダムに常時再生する（設定ドロワーのボタンで ON/OFF）
const COMMS_DEBUG_LINES = [
  ['call.hq_start_test', 'callname.hq'], ['call.hq_start_120', 'callname.hq'],
  ['call.debug_ruby_human', 'callname.hq'], ['call.debug_ruby_idol', 'callname.idol'], ['call.debug_ruby_name', 'callname.hq'], ['call.debug_ruby_nick', 'callname.hq'],   // 色とルビの見本
  ['call.idol_ally_1', 'callname.idol'], ['call.idol_ally_2', 'callname.idol'], ['call.idol_ally_3', 'callname.idol'],   // 味方機はまだ居ないので、ここでだけ見られる
  ...GUERRILLA_KILL_CALLS.map((k) => [k, 'callname.guerrilla'])
];
const commsDebug = { enabled: false, timer: 0 };
function updateCommsDebug(dt) {
  if (!commsDebug.enabled) return;
  commsDebug.timer -= dt;
  if (commsDebug.timer > 0) return;
  commsDebug.timer = 3.0;
  const [key, speaker] = COMMS_DEBUG_LINES[Math.floor(fxRandom() * COMMS_DEBUG_LINES.length)];
  showComms(key, 2.6, undefined, speaker);
}
if (commsDebugBtn) {
  commsDebugBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    commsDebug.enabled = !commsDebug.enabled;
    commsDebug.timer = 0;
    commsDebugBtn.textContent = commsDebug.enabled ? tx('drawer.comms_debug_on') : tx('drawer.comms_debug_off');
    commsDebugBtn.style.opacity = commsDebug.enabled ? '' : '0.55';
  });
  commsDebugBtn.style.opacity = '0.55';
}
if (invincibleDebugBtn) {
  invincibleDebugBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    debugEnemyInvincible = !debugEnemyInvincible;
    invincibleDebugBtn.textContent = debugEnemyInvincible ? tx('drawer.invincible_on') : tx('drawer.invincible_off');
    invincibleDebugBtn.style.opacity = debugEnemyInvincible ? '' : '0.55';
  });
  invincibleDebugBtn.style.opacity = '0.55';
}
if (rivalBtn) {
  rivalBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    setRivalSummoned(!rivalSummoned);
    syncRivalButton();
    showActionFeedback(rivalSummoned ? tx('fb.rival_on') : tx('fb.rival_off'), rivalSummoned ? bmCss('amber-400') : bmCss('slate-400'));
  });
}

function updateCommsHud(dt) {
  updateCommsDebug(dt);
  if (commsState.remaining <= 0) return;
  if (commsState.wait > 0) {   // 着信音が鳴っているあいだは、まだ文字を出さない
    commsState.wait -= dt;
    if (commsState.wait > 0) return;
    commsHud.classList.remove('ringing');
    commsHud.classList.add('glow-in');
  }
  commsState.remaining -= dt;
  if (commsState.remaining <= 0 && commsHud) commsHud.classList.add('hidden');
}

// 発射時の振動（Vibration API。iPhone の Safari などは非対応）
const hapticState = { enabled: true, supported: typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' };
function triggerHaptic(ms) {
  if (titleReplay.on || !hapticState.enabled || !hapticState.supported || !(ms > 0)) return;
  try { navigator.vibrate(ms); } catch (_) { /* 非対応・ユーザー操作前などは無視 */ }
}
if (vibrateToggleBtn) {
  const refreshVibrateBtn = () => {
    if (!hapticState.supported) {
      vibrateToggleBtn.textContent = tx('btn.vibe_na');
      vibrateToggleBtn.style.opacity = '0.4';
      return;
    }
    vibrateToggleBtn.textContent = hapticState.enabled ? tx('btn.vibe_on') : tx('btn.vibe_off');
    vibrateToggleBtn.style.opacity = hapticState.enabled ? '' : '0.55';
  };
  vibrateToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!hapticState.supported) return;
    hapticState.enabled = !hapticState.enabled;
    if (hapticState.enabled) triggerHaptic(30);
    refreshVibrateBtn();
  });
  refreshVibrateBtn();
}
if (highscoreBtn && highscoreModalOverlay) {
  highscoreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    refreshHighscoreUI();
    highscoreModalOverlay.classList.add('open');
  });
}
if (closeHighscoreBtn && highscoreModalOverlay) {
  closeHighscoreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    highscoreModalOverlay.classList.remove('open');
  });
}
if (openMenuFromDrawerBtn) {
  openMenuFromDrawerBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    openMainMenu();
  });
}
if (retry120Btn) {
  retry120Btn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    start120Battle();      // もう一度: 同じ武装で
  });
}
if (backToMenuBtn) {
  backToMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    openMainMenu();
  });
}

orbitCamBtn.addEventListener('click', () => {
  MechAudio.unlock();
  MechAudio.playUiClick();
  orbitLockCamEnabled = !orbitLockCamEnabled;
  orbitCamBtn.textContent = orbitLockCamEnabled ? tx('cam.auto') : tx('cam.free');
  orbitCamBtn.classList.toggle('off', !orbitLockCamEnabled);
  if (!orbitLockCamEnabled && lockSystem.lockedTarget) {
    syncFreeAimWithCurrentCamera();
  }
});

autoFireBtn.addEventListener('click', () => {
  MechAudio.unlock();
  MechAudio.playUiClick();
  autoFire = !autoFire;
  autoFireBtn.textContent = autoFire ? tx('autofire.on') : tx('autofire.off');
  autoFireBtn.classList.toggle('off', !autoFire);
});

const enemyAttackBtn = document.getElementById('enemyAttackBtn');
if (enemyAttackBtn) {
  enemyAttackBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    enemyAttackEnabled = !enemyAttackEnabled;
    syncEnemyAttackButton();
    showActionFeedback(
      enemyAttackEnabled ? tx('fb.enemy_ai_on') : tx('fb.enemy_ai_off'),
      enemyAttackEnabled ? bmCss('emerald-400') : bmCss('slate-400')
    );
  });
}

if (touchVizBtn) {
  touchVizBtn.addEventListener('click', () => {
    MechAudio.unlock();
    MechAudio.playUiClick();
    touchVizEnabled = !touchVizEnabled;
    if (!touchVizEnabled) clearTouchViz();
    touchVizBtn.textContent = touchVizEnabled ? tx('btn.touch_on') : tx('btn.touch_off');
    touchVizBtn.style.opacity = touchVizEnabled ? '' : '0.55';
  });
}

function syncRangeVisButton() {
  rangeVisBtn.textContent = rangeVisEnabled ? tx('btn.range_on') : tx('btn.range_off');
  rangeVisBtn.style.opacity = rangeVisEnabled ? '' : '0.55';
}
// 3D の解像度（HIGH / NORMAL / LOW。HUD は常に端末の解像度）。割合と保存は 01-scene-setup.js
const renderQualityBtns = [...document.querySelectorAll('#renderQualityBtns [data-quality]')];
function syncRenderQualityButtons() {
  for (const b of renderQualityBtns) {
    const on = b.dataset.quality === renderQuality;
    b.classList.toggle('secondary', !on);
    b.setAttribute('aria-pressed', String(on));
    b.style.opacity = on ? '' : '0.55';
  }
}
function setRenderQuality(q) {
  if (!Object.hasOwn(RENDER_QUALITY, q)) return;
  renderQuality = q;
  try { localStorage.setItem(RENDER_QUALITY_KEY, q); } catch (_) {}
  renderScale.current = renderScale.max;   // 自動で下がっていても、選び直したらその設定の上限から始める
  resizeViewport();
  renderScale.cooldownSec = RENDER_SCALE_COOLDOWN_SEC;
  renderScale.windowMs = renderScale.windowFrames = renderScale.fastSec = 0;
  syncRenderQualityButtons();
}
for (const b of renderQualityBtns) b.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setRenderQuality(b.dataset.quality); });
syncRenderQualityButtons();

// なめらかさ（60 / 30 fps。01-scene-setup.js の frameRate）
const frameRateBtns = [...document.querySelectorAll('#frameRateBtns [data-fps]')];
function syncFrameRateButtons() {
  for (const b of frameRateBtns) {
    const on = Number(b.dataset.fps) === frameRate.fps;
    b.classList.toggle('secondary', !on);
    b.setAttribute('aria-pressed', String(on));
    b.style.opacity = on ? '' : '0.55';
  }
}
function setFrameRate(fps) {
  frameRate.fps = fps === 30 ? 30 : 60;
  try { localStorage.setItem(FRAME_RATE_KEY, String(frameRate.fps)); } catch (_) {}
  renderScale.cooldownSec = RENDER_SCALE_COOLDOWN_SEC;
  renderScale.windowMs = renderScale.windowFrames = renderScale.fastSec = 0;
  syncFrameRateButtons();
}
for (const b of frameRateBtns) b.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setFrameRate(Number(b.dataset.fps)); });
syncFrameRateButtons();

rangeVisBtn.addEventListener('click', () => {
  MechAudio.unlock();
  MechAudio.playUiClick();
  rangeVisEnabled = !rangeVisEnabled;
  try { localStorage.setItem(RANGE_VIS_KEY, rangeVisEnabled ? 'on' : 'off'); } catch (_) {}
  syncRangeVisButton();
});
syncRangeVisButton();

function syncActionToastButton() {
  actionToastBtn.textContent = actionToastEnabled ? tx('btn.toast_on') : tx('btn.toast_off');
  actionToastBtn.style.opacity = actionToastEnabled ? '' : '0.55';
}
actionToastBtn.addEventListener('click', () => {
  MechAudio.unlock();
  MechAudio.playUiClick();
  actionToastEnabled = !actionToastEnabled;
  try { localStorage.setItem(ACTION_TOAST_KEY, actionToastEnabled ? 'on' : 'off'); } catch (_) {}
  syncActionToastVisible();
  syncActionToastButton();
});
syncActionToastButton();

resetBtn.addEventListener('click', () => {
  MechAudio.unlock();
  MechAudio.playUiClick();
  if (gameModeState.mode === 'MODE_120' && gameModeState.screen === 'PLAYING') {
    gameModeState.timerRemaining = MODE_120_DURATION;
    gameModeState.kills = 0;
    gameModeState.deaths = 0;
    gameModeState.penaltyFlashTimer = 0;
    gameModeState.penaltyNoticeTimer = 0;
    syncMode120TimerHUD();
    resetAll(tx('fb.mode120_reset'));
  } else if (vsMatch.on) {
    if (!netInAnyMatch()) startVsAi();   // 対AI戦は最初からやり直す。対人VS では、相手とずれるので効かない
  } else {
    resetAll();
  }
});
// 設定はカテゴリごとのタブ（一般・操作感・バトル・開発）。最後に開いたタブを覚えておく（この起動のあいだ）
let drawerTab = 'general';
function setDrawerTab(tab) {
  drawerTab = tab;
  tuningDrawer.querySelectorAll('.drawer-tab').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  tuningDrawer.querySelectorAll('.drawer-tab-panel').forEach((p) => p.classList.toggle('on', p.dataset.tab === tab));
  tuningDrawer.scrollTop = 0;
  fitTuningDrawer();
}
// 設定の高さを画面の下端までに収める（はみ出す分は中でスクロール）。
// vh は使わない（iPhone のホーム画面アプリでは実際より大きく報告される）。開いた位置から、実際の表示領域の下端まで測る
const DRAWER_BOTTOM_GAP = 12;   // px
function fitTuningDrawer() {
  if (!tuningDrawer.classList.contains('open')) return;
  const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const top = tuningDrawer.getBoundingClientRect().top;
  tuningDrawer.style.maxHeight = `${Math.max(160, Math.floor(vh - top - DRAWER_BOTTOM_GAP))}px`;
}
tuningBtn.addEventListener('click', () => {
  MechAudio.unlock();
  MechAudio.playUiClick();
  tuningDrawer.classList.toggle('open');
  if (tuningDrawer.classList.contains('open')) setDrawerTab(drawerTab);
});
tuningDrawer.querySelectorAll('.drawer-tab').forEach((b) => b.addEventListener('click', () => {
  MechAudio.playUiClick();
  setDrawerTab(b.dataset.tab);
}));
window.addEventListener('resize', fitTuningDrawer);
window.addEventListener('orientationchange', () => setTimeout(fitTuningDrawer, 300));
if (window.visualViewport) window.visualViewport.addEventListener('resize', fitTuningDrawer);

const FRAME_BUTTONS = [[frameHraesvelgrBtn, 'HRAESVELGR', () => tx('frame.hraesvelgr.val')], [frameNewBtn, 'FRAME', () => tx('frame.new.val')]];
function updateFrameButtonsUI() {
  for (const [btn, style, label] of FRAME_BUTTONS) {
    const on = playerFrameStyle === style;
    if (on) frameStyleVal.textContent = label();
    btn.style.background = on ? bmRgba('sky-400', 0.28) : '';
    btn.style.borderColor = on ? bmCss('sky-400') : '';
    btn.style.color = on ? bmCss('white') : '';
  }
}
for (const [btn, style] of FRAME_BUTTONS) btn.addEventListener('click', () => {
  MechAudio.unlock();
  MechAudio.playUiClick();
  switchPlayerFrameStyle(style);
  updateFrameButtonsUI();
});
updateFrameButtonsUI();

// 設定スライダーをすべて初期値（TUNING_DEFAULTS）に戻す。スライダーの input を発火させ、表示と tuning を同時に更新する
if (tuningResetBtn) {
  tuningResetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    const map = [
      [sensSlider, 'cameraTurnSpeed'], [inertiaSlider, 'groundDragFactor'], [boostPowSlider, 'boostPowerScale'],
      [distSlider, 'cameraDistance'], [springSlider, 'springStiffness']
    ];
    for (const [slider, key] of map) {
      slider.value = String(TUNING_DEFAULTS[key]);
      slider.dispatchEvent(new Event('input'));
    }
    tuning.orbitTrackSpeed = TUNING_DEFAULTS.orbitTrackSpeed;
    showActionFeedback(tx('fb.settings_reset'));
  });
}

sensSlider.addEventListener('input', () => {
  tuning.cameraTurnSpeed = parseFloat(sensSlider.value);
  sensVal.textContent = `${tuning.cameraTurnSpeed.toFixed(1)}x`;
});
inertiaSlider.addEventListener('input', () => {
  tuning.groundDragFactor = parseFloat(inertiaSlider.value);
  inertiaVal.textContent = `${tuning.groundDragFactor.toFixed(1)}x`;
});
boostPowSlider.addEventListener('input', () => {
  tuning.boostPowerScale = parseFloat(boostPowSlider.value);
  boostPowVal.textContent = `${tuning.boostPowerScale.toFixed(1)}x`;
});
distSlider.addEventListener('input', () => {
  tuning.cameraDistance = parseFloat(distSlider.value);
  distVal.textContent = `${tuning.cameraDistance.toFixed(1)} m`;
});
springSlider.addEventListener('input', () => {
  tuning.springStiffness = parseFloat(springSlider.value);
  springVal.textContent = tuning.springStiffness <= 32 ? tx('spring.soft') : (tuning.springStiffness <= 58 ? tx('spring.normal') : tx('spring.hard'));
});
