// ============================================================================
// 01b-replay.js
// リプレイ: 1試合（テストモード・120秒モード・対AI戦・対人VS）を記録し、同じ計算をやり直して見せる
//  - 残すのは、試合の始めの条件（シード・エリア・武装・敵の設定）と、機体への命令、ロックオンの解除など
//    「固定ステップの外で変わったもの」だけ。指の座標や軌跡は残さない。終わった試合は端末に残し、リプレイビューワーから再生できる（01g-replay-library.js）
//  - 再生は、記録した刻み（simTick）に同じ命令を積み直す。ロックオンは画面に映った位置で決まるので、
//    再生中の計算（replay.sim が true のあいだ）は、記録したときの画面の大きさ・向きで行う
//  - 視点は3つ: PLAY（プレイ時のまま）・DRAMA（自動のカット割り。01c-replay-director.js。00521 から既定）・ORBIT（自機のまわりを指で回す）。
//    PLAY 以外は、描画のあいだだけカメラを差し替える
//  - 最後まで来たら、少し止めてから最初に戻る（リピート。既定は ON）
//  - 固定ステップの外からゲームの状態を変える処理を足したら、replayNote か REPLAY_POLL / getReplaySettings にも足す（抜けはテスト項目153が見つける）
// 主な定義: replay, fxCamMatrix, beginReplayRecord, dropReplayRecord, finishReplayRecord, replayNote, replayBeforeStep, replayAfterStep, startReplay, exitReplay
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const REPLAY_MAX_TICKS = 60 * 60 * 15;     // 記録する長さの上限（15分）。過ぎた分は残さない
const REPLAY_MIN_TICKS = 60 * 2;           // これより短い試合は残さない
const REPLAY_REPEAT_WAIT = 1.2;            // リピート: 最後の場面で止めておく秒
const REPLAY_VIEWS = ['PLAY', 'DRAMA', 'ORBIT'];
const REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 4];
const REPLAY_ORBIT_DIST = [6, 45];         // ORBIT の距離の範囲（m）
const REPLAY_ORBIT_PITCH = [-1.35, 0.3];   // 視線の上下の範囲（rad。下向きが負）

const replay = {
  cur: null, last: null,                   // 記録中・再生できる記録
  sim: false,                              // 固定ステップの中
  on: false, rec: null, pos: 0, ended: false, paused: false, speed: 1, saved: null,
  vp: null,                                // 再生中の計算に使う画面 [幅, 高さ, 利き手]
  repeat: true, endWait: 0, mini: false,
  view: 'PLAY', orbit: { yaw: 0, pitch: -0.3, dist: 17 }, cam: null, touches: new Map(), hud: ''
};
replaySimSize = () => (replay.on && replay.sim ? { w: replay.vp[0], h: replay.vp[1] } : null);
// 00525 ホスト観戦（LIVE）: 3 台以上の対戦でホストが戦わずに見ているあいだ、リプレイと同じ見せ方（カメラ・俯瞰の情報・操作の帯）を使う。
// 計算は通信対戦のまま（やり直しはしない）。視点はドラマチックと自由（PLAY は無い）。15m-net-party.js が始めと終わりを呼ぶ
function isLiveCast() { return netParty.on && netParty.observe; }
function isReplayCast() { return replay.on || isLiveCast(); }
function enterLiveCast() {
  Object.assign(replay, { view: 'DRAMA', mini: true, hud: '' });      // 既定はリプレイと同じ: ドラマチック・使用武器のみ・操作の帯は最小化
  resetReplayDirector();
  replay.touches.clear();
  document.body.classList.add('replay', 'live');
  runLiveTransition();      // 01e-replay-transition.js
}
function leaveLiveCast() {
  document.body.classList.remove('replay', 'live', 'replay-orbit', 'replay-mini');
  replayInfoCanvas.hidden = true;
  director.on = false; director.view = null;
  replay.touches.clear(); replay.hud = '';
}
// 自由視点で回り込む機体: ドラマチックで追っていた機体か、まだ生きている最初の参加者
function getLiveFocusUnit() {
  const e = enemies[director.a];
  if (director.a >= 0 && e && e.alive) return e;
  return enemies.find((u) => u.netSlot !== undefined && u.alive) || enemies.find((u) => u.netSlot !== undefined) || mech;
}
// 最後に描いたカメラの向き。煙などの板を画面へ向けるのに使う（計算用のカメラは、描画のカメラと違うことがある）
const fxCamMatrix = new THREE.Matrix4(), fxCamMatrixInverse = new THREE.Matrix4();
function noteRenderedCamera() { fxCamMatrix.copy(camera.matrixWorld); fxCamMatrixInverse.copy(camera.matrixWorldInverse); }

const cloneReplayData = (v) => (v === null || v === undefined ? null : JSON.parse(JSON.stringify(v)));
function hashReplayText(s) { let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b) + a | 0; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }
// 武器・機体の数値の印。net: 対人VS（パラメータエディタの差分を外した、もとの表の値で戦う）
function getReplayParamSig(net = false) {
  if (!net) return hashReplayText(JSON.stringify([WEAPONS, MECH_PARAMS]));
  const W = Object.fromEntries(Object.entries(WEAPONS).map(([k, w]) => [k, { ...w, ...WEAPON_PARAM_DEFAULTS[k] }]));
  return hashReplayText(JSON.stringify([W, { ...MECH_PARAMS, ...MECH_PARAMS_DEFAULTS }]));
}
const isReplayCurrent = (R) => R.sig === getReplayParamSig(Boolean(R.config.net));
// 試合の途中でも変えられる設定
const REPLAY_TUNING = ['groundDragFactor', 'boostPowerScale', 'cameraDistance', 'springStiffness', 'orbitTrackSpeed'];
function getReplaySettings() { return [autoFire, orbitLockCamEnabled, enemyAttackEnabled, debugEnemyInvincible, ...REPLAY_TUNING.map((k) => tuning[k])]; }
function applyReplaySettings(v) {
  [autoFire, orbitLockCamEnabled, enemyAttackEnabled, debugEnemyInvincible] = v;
  REPLAY_TUNING.forEach((k, i) => { tuning[k] = v[4 + i]; });
}
// 刻みの始めに見て、前の刻みの終わりから変わっていたら残すもの。[読む, 書く]
const REPLAY_POLL = {
  C: [getReplaySettings, applyReplaySettings],
  V: [() => { const v = getViewportSize(); return [v.w, v.h, lastHandedSide]; }, (v) => { replay.vp = v; enterReplayViewport(); }],
  F: [() => lockSystem.freeLook, (v) => { lockSystem.freeLook = v; }],
  U: [() => lockSystem.manualUnlockCooldown, (v) => { lockSystem.manualUnlockCooldown = v; }],
  I: [() => autoLevelIdleTimer, (v) => { autoLevelIdleTimer = v; }],
  H: [() => [input.active, input.mode === 'SWIPE'], (v) => { input.active = v[0]; input.mode = v[1] ? 'SWIPE' : 'IDLE'; }]      // 視点を動かしている途中か（位置は残さない）
};

// ---------------------------------------------------------------- 試合の始まり
// 前の試合のカメラなどが残っていると、同じ命令でも結果が変わる。記録も再生も同じ状態から始める（startMode から、機体と敵を置いたあと）
function resetReplayBaseline() {
  const { w, h } = getViewportSize(), L = getTargetHandedLayout(w, h);
  Object.assign(springCam, { currentShoulder: L.shoulder, lookLateralFactor: L.lookLateralFactor, camDistScale: L.camDistScale, camHeightBase: L.camHeight });
  layoutState.currentReticleFracX = L.reticleFracX;
  currentBaseFov = computeOrientationAdjustedFov(w / h);
  camera.aspect = w / h; camera.fov = currentBaseFov;
  applyCameraReticleViewOffset(w, h);
  const f = computeCameraFrame(mech.yaw, mech.pitch, springCam.currentShoulder);
  camera.position.copy(f.baseCam); camera.lookAt(f.freeLook);
  for (const s of [lockSystem.left, lockSystem.right]) s.aimTarget = null;
}
function getReplayConfig(modeKey, vsLen = 0) {
  const T = testLoadout;
  return {
    mode: modeKey, vsLen, seed: getMatchSeed(), area: currentAreaKey, weather: cityWeather,
    enemies: [testRivalOnly, rivalSummoned], attack: enemyAttackEnabled,
    arms: { LEFT: equippedArms.LEFT, RIGHT: equippedArms.RIGHT }, carry: cloneReplayData(playerCarry),
    rival: cloneReplayData(T && T.rival), rivalCarry: cloneReplayData(T && T.rivalCarry), loadout: Boolean(T)
  };
}
function beginReplayRecord(config) {
  replay.cur = null;
  if (netParty.on) return;      // 3 台以上の対戦はまだ記録できない（15m-net-party.js）
  if (netMatch.active) config.net = cloneReplayData(netMatch.setup);
  if (replay.on || (config.mode === 'DUEL' && !config.vsLen && !config.net) || controlTest.active) return;
  replay.cur = { config, sig: getReplayParamSig(Boolean(config.net)), own: getDirectorProfile(-1), ev: [], marks: [], chk: [], seen: {}, end: 0, ...(config.net && { clk: [] }) };
}
// 途中でやり直した・敵を出し入れしたなど、始めからたどれなくなった試合は残さない
function dropReplayRecord() {
  if (!replay.cur) return;
  replay.cur = null; replay.last = null;
  syncReplayButtons();
}
// 試合の終わり（時間切れ・決着・メニューへ戻る）
function finishReplayRecord(end = simTick) {
  const R = replay.cur;
  replay.cur = null;
  if (R) {
    if (!R.end) R.end = end;
    if (R.end >= REPLAY_MIN_TICKS && isReplayCurrent(R)) { delete R.seen; replay.last = R; archiveReplay(R); } else replay.last = null;
  }
  syncReplayButtons();
}

// ---------------------------------------------------------------- 記録と再生（17-main-loop.js が刻みごとに呼ぶ）
// 固定ステップの外で起きたこと。M: 機体への命令、S: 視点を今の見え方に合わせ直す、R: ロックオンの解除
function replayNote(kind, v) {
  const R = replay.cur;
  if (R && !replay.sim && !R.end) R.ev.push([simTick, kind, v]);
}
function replayNoteCommand(cmd) {
  if (!replay.cur || replay.sim) return;
  const { ui, ...c } = cmd;      // ui は指の位置（画面の演出用）なので残さない
  replayNote('M', { ...c });
}
function replayBeforeStep() {
  if (replay.on) playReplayEvents();
  else if (replay.cur) {
    const R = replay.cur;
    if (fingerTune.active || fireLesson.active || controlTest.active) replay.cur = null;      // 練習は試合ではない
    else if (!R.end) {
      if (simTick >= REPLAY_MAX_TICKS) R.end = simTick;
      else for (const k of Object.keys(REPLAY_POLL)) {
        const v = REPLAY_POLL[k][0](), s = JSON.stringify(v);
        if (s !== R.seen[k]) replayNote(k, v);
      }
    }
  }
  replay.sim = true;
}
function replayAfterStep() {
  replay.sim = false;
  const R = replay.cur;
  if (replay.on) checkReplayDrift(); else if (R && !R.end) noteReplayCheck(R);
  if (R && !R.end) for (const k of Object.keys(REPLAY_POLL)) R.seen[k] = JSON.stringify(REPLAY_POLL[k][0]());
}
function playReplayEvents() {
  const ev = replay.rec.ev;
  for (; replay.pos < ev.length && ev[replay.pos][0] <= simTick; replay.pos++) {
    const [, k, v] = ev[replay.pos];
    if (k === 'M') mech.commands.push({ ...v });
    else if (k === 'S') syncFreeAimWithCurrentCamera();
    else if (k === 'R') resetLockState(null);
    else if (k === 'N') playNetInput(v);      // 対人VS で届いたもの（01h-replay-net.js）
    else REPLAY_POLL[k][1](v);
  }
}
// 計算のあいだは、記録したときの画面の形にする
function enterReplayViewport() {
  const [w, h, hand] = replay.vp;
  lastHandedSide = hand;
  currentBaseFov = computeOrientationAdjustedFov(w / h);
  camera.aspect = w / h;
  applyCameraReticleViewOffset(w, h);
}
// リピート（フレームの始めに呼ぶ）
function updateReplayRepeat(frameDt) {
  if (!replay.on || !replay.ended || !replay.repeat) { replay.endWait = 0; return; }
  replay.endWait += frameDt;
  if (replay.endWait >= REPLAY_REPEAT_WAIT) restartReplay();
}
// このフレームで進める時間の倍率。最後まで来たら止める
function getReplayRate() {
  if (!replay.on) return 1;
  if (titleReplay.phase === 'SEEK') return 0;      // 早送りは 01f-title-replay.js が進める
  if (!replay.ended && simTick >= replay.rec.end) replay.ended = true;
  return replay.paused || replay.ended || isReplayHeld() ? 0 : replay.speed;
}

// ---------------------------------------------------------------- 始める・終わる
function canStartReplay(R = replay.last) {
  return Boolean(R) && !replay.on && !netInAnyMatch() && !modelViewer.open && !hudEditor.open && gameModeState.screen !== 'PLAYING';
}
function startReplay(R = replay.last) {
  stopTitleReplay();                       // メニューの背景で流していたら片づける
  if (!canStartReplay(R)) return false;
  if (!isReplayCurrent(R)) { showActionFeedback(tx('replay.changed'), bmCss('amber-400'), 4); return false; }
  cancelActiveInput(); cancelRadialSwapSession();
  replay.saved = {
    screen: gameModeState.screen, mode: gameModeState.mode, area: currentAreaKey, weather: cityWeather,
    enemies: [testRivalOnly, rivalSummoned], settings: getReplaySettings(), hand: lastHandedSide,
    vs: vsMatch.resultOpen ? cloneReplayData(vsMatch) : null
  };
  tuningDrawer.classList.remove('open');
  // 00521（ユーザーの指示）: リプレイと観戦の既定は ドラマチック・使用武器のみ（01d）・操作の帯は最小化
  replay.view = 'DRAMA'; replay.speed = 1; replay.repeat = true; replay.mini = true; replay.hud = '';
  resetReplayDirector();
  Object.assign(replay.orbit, { yaw: mech.yaw + 0.6, pitch: -0.3, dist: 17 });
  playReplayFromStart(R);
  document.body.classList.add('replay');
  return true;
}
// 切り替わりの演出（01e-replay-transition.js）を挟んで始める・最初に戻す
function openReplay() {
  if (canStartReplay() && isReplayCurrent(replay.last)) runReplayTransition(() => startReplay()); else startReplay();
}
function restartReplay() { runReplayTransition(() => { if (replay.on) playReplayFromStart(replay.rec); }); }
function playReplayFromStart(R) {
  const C = R.config;
  replay.on = false;                       // 前の再生の片づけが、命令として扱われないように
  if (commsState.remaining > 0) { commsState.remaining = 0; commsHud.classList.add('hidden'); }      // 試合の終わりの通話を持ち越さない
  stopVoice();
  leaveNetReplay();
  leaveTestLoadout();
  if (currentAreaKey !== C.area) switchBattleArea(C.area);
  if (cityWeather !== C.weather) setCityWeather(C.weather, false);
  [testRivalOnly, rivalSummoned] = C.enemies;
  const first = (k) => R.ev.find((e) => e[1] === k)[2];
  applyReplaySettings(first('C'));
  enemyAttackEnabled = C.attack;
  if (C.loadout) testLoadout = { own: { ...equippedArms }, rival: cloneReplayData(C.rival), rivalCarry: cloneReplayData(C.rivalCarry) };
  setPlayerArms(C.arms, cloneReplayData(C.carry));
  Object.assign(replay, { on: true, rec: R, pos: 0, ended: false, paused: false, endWait: 0, drift: false, vp: first('V') });
  resetReplayDirector();
  lastHandedSide = replay.vp[2];
  if (C.net) enterNetReplay(C.net);        // 対人VS（01h-replay-net.js）
  replay.sim = true;                       // 記録したときの画面の大きさで始める
  try { startMode(C.mode, { seed: C.seed, testLoadout: C.loadout, vsLen: C.vsLen, vsAi: C.vsAi }); if (C.net) setupNetReplay(C.net); else if (C.vsLen) beginVsMatch(C.vsLen, false); } finally { replay.sim = false; }
  syncReplayHud();
}
function exitReplay() {
  if (!replay.on) return;
  const S = replay.saved, kills = gameModeState.kills;
  replay.on = replay.ended = replay.paused = false; replay.rec = null; replay.vp = null; replay.cam = null; replay.touches.clear();
  document.body.classList.remove('replay', 'replay-orbit', 'replay-mini');
  replayInfoCanvas.hidden = true;
  director.on = false; director.view = null;
  leaveNetReplay();
  applyReplaySettings(S.settings);
  lastHandedSide = S.hand;
  openMainMenu();                          // 武装もここで元に戻る
  [testRivalOnly, rivalSummoned] = S.enemies;
  if (cityWeather !== S.weather) setCityWeather(S.weather, false);
  if (currentAreaKey !== S.area) switchBattleArea(S.area); else resetAll();
  updateWeatherButtonsUI();
  resizeViewport();
  if (S.screen === 'RESULT') {             // 結果の画面から来たら、そこへ戻る
    gameModeState.screen = 'RESULT'; gameModeState.mode = S.mode; gameModeState.kills = kills;
    mainMenuOverlay.classList.add('hidden');
    if (S.vs) { Object.assign(vsMatch, S.vs); vsEl('vsResultOverlay').classList.add('open'); } else resultOverlay.classList.add('open');
  }
  if (S.viewer) openReplayViewer();        // リプレイビューワーから来たら、一覧へ戻る
}

// ---------------------------------------------------------------- 描画のカメラ
// 画面の向き（縦・横）が記録と違うと、プレイ時の視点は形が合わないので、自由な視点で見せる
function isReplayRotated() {
  const { w, h } = getViewportSize(), [rw, rh] = replay.vp;
  return (w > h * 1.08) !== (rw > rh * 1.08);
}
function getReplayView() {
  if (!replay.on && isLiveCast()) return replay.view === 'ORBIT' ? 'ORBIT' : 'DRAMA';      // 観戦: プレイ時の視点は無い
  return replay.view === 'PLAY' && isReplayRotated() ? 'ORBIT' : replay.view;
}
function isReplayOrbit() { return isReplayCast() && getReplayView() !== 'PLAY'; }      // プレイ時ではないカメラで映しているか
const _rpPos = new THREE.Vector3(), _rpTarget = new THREE.Vector3();
function getReplayOrbitView() {
  if (!isReplayOrbit()) return null;
  if (getReplayView() === 'DRAMA' && getReplayDirectorView()) return getReplayDirectorView();
  const O = replay.orbit, c = Math.cos(O.pitch), f = replay.on ? mech : getLiveFocusUnit();
  _rpTarget.set(f.pos.x, f.pos.y + MESSIAH_CORE_Y, f.pos.z);
  _rpPos.set(_rpTarget.x + Math.sin(O.yaw) * c * O.dist, _rpTarget.y - Math.sin(O.pitch) * O.dist, _rpTarget.z + Math.cos(O.yaw) * c * O.dist);
  _rpPos.y = Math.max(_rpPos.y, getVisibleGroundHeightAt(_rpPos.x, _rpPos.z) + 0.5);
  return { pos: _rpPos, target: _rpTarget, halfHeight: 1.6 };
}
function applyReplayCameraBeforeRender() {
  if (!isReplayCast()) return;
  const { w, h } = getViewportSize(), v = getReplayOrbitView();
  replay.cam = { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov };
  camera.aspect = w / h;
  if (v) {
    camera.position.copy(v.pos); camera.lookAt(v.target);
    if (v.roll !== undefined) { camera.rotateY(v.yaw); camera.rotateX(v.pitch); camera.rotateZ(v.roll); }
    camera.fov = v.fov || computeOrientationAdjustedFov(w / h);
    camera.clearViewOffset();
  } else applyCameraReticleViewOffset(w, h);
}
function restoreReplayCameraAfterRender() {
  syncReplayTags();
  drawReplayInfo();      // 俯瞰に重ねる武器と射程円（01d-replay-info.js）
  const S = replay.cam;
  if (!S || !isReplayCast()) return;
  camera.position.copy(S.pos); camera.quaternion.copy(S.quat); camera.fov = S.fov;
  replay.cam = null;
  if (replay.on) enterReplayViewport(); else { const { w, h } = getViewportSize(); applyCameraReticleViewOffset(w, h); }      // 観戦: ふだんの画面の形に戻す
}

// ---------------------------------------------------------------- 操作の帯
const replayEl = (id) => document.getElementById(id);
const formatReplayTime = (ticks) => { const s = Math.floor(ticks / 60); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function syncReplayButtons() {
  for (const id of ['resultReplayBtn', 'vsReplayBtn']) { const b = replayEl(id); if (b) b.classList.toggle('hidden', !replay.last || netInAnyMatch()); }      // 対人VS は、つながっているあいだは再生できない（相手と再戦するかもしれないため）
}
// 左上の表示。リプレイ中（メニューの背景は除く）は REPLAY、通信対戦を観戦しているホストは LIVE
let castTagShown = '';
function syncCastTag() {
  const now = replay.on && !titleReplay.on ? 'replay' : isLiveCast() || (netMatch.active && netMatch.role === 'host' && netMatch.observe) ? 'live' : '';
  if (now === castTagShown) return;
  castTagShown = now;
  const el = document.getElementById('castTag');
  el.hidden = !now;
  document.body.classList.toggle('cast-on', Boolean(now));      // 縦画面では、スコアと残り時間を一段下げる（style.css）
  el.classList.toggle('live', now === 'live');
  el.querySelector('b').textContent = now ? tx(`cast.${now}`) : '';
}
function syncReplayHud() {
  if (!replay.on) { if (isLiveCast()) syncLiveHud(); return; }
  const view = getReplayView(), orbit = view !== 'PLAY', label = view === 'DRAMA' ? getReplayDirectorLabel() : '', stats = view === 'DRAMA' ? getReplayFocusStats() : '', stopped = replay.paused || replay.ended, end = replay.rec.end, now = Math.min(simTick, end);
  document.body.classList.toggle('replay-orbit', orbit);
  document.body.classList.toggle('replay-mini', replay.mini);
  replayEl('replayFill').style.width = `${(now / end * 100).toFixed(2)}%`;
  const key = [formatReplayTime(now), stopped, replay.ended, replay.speed, view, label, stats, replayInfo.mode, replay.repeat, BM_LANG].join();
  if (key === replay.hud) return;          // 変わったときだけ書き換える
  replay.hud = key;
  replayEl('replayTime').textContent = `${formatReplayTime(now)} / ${formatReplayTime(end)}`;
  replayEl('replayPlayBtn').textContent = stopped ? '▶' : '❚❚';
  replayEl('replayPlayBtn').setAttribute('aria-label', stopped ? tx('replay.play') : tx('replay.pause'));
  replayEl('replaySpeedBtn').textContent = `${replay.speed}x`;
  replayEl('replayViewBtn').textContent = tx(`replay.view_${view.toLowerCase()}`);
  replayEl('replayRepeatBtn').classList.toggle('off', !replay.repeat);
  replayEl('replayRepeatBtn').setAttribute('aria-pressed', String(replay.repeat));
  replayEl('replayMiniBtn').setAttribute('aria-label', tx('replay.minimize'));
  replayEl('replayInfoBtn').hidden = view !== 'DRAMA';
  replayEl('replayInfoBtn').textContent = tx(`replay.info_${replayInfo.mode.toLowerCase()}`);
  replayEl('replayExitBtn').textContent = tx('replay.exit');
  document.querySelector('#replayBar .replay-tag').textContent = 'REPLAY'; replayEl('replayOpenBtn').textContent = 'REPLAY ▴';
  setReplayNamePlate(replayEl('replayFocusName'), label ? getDirectorProfile(director.a) : null, getDirectorScore(director.a));
  replayEl('replayFocus').classList.toggle('foe', director.a >= 0);
  replayEl('replayFocusStats').textContent = stats;
}
// 観戦の操作の帯: 時間の帯・最初から・再生・速さ・リピートは無い（css の body.live）。視点・俯瞰の情報・最小化・終了だけ
function syncLiveHud() {
  const view = getReplayView(), label = view === 'DRAMA' ? getReplayDirectorLabel() : '', stats = view === 'DRAMA' ? getReplayFocusStats() : '';
  document.body.classList.add('replay-orbit');
  document.body.classList.toggle('replay-mini', replay.mini);
  const key = ['live', view, label, stats, replayInfo.mode, director.a, BM_LANG].join();
  if (key === replay.hud) return;
  replay.hud = key;
  replayEl('replayViewBtn').textContent = tx(`replay.view_${view.toLowerCase()}`);
  replayEl('replayMiniBtn').setAttribute('aria-label', tx('replay.minimize'));
  replayEl('replayInfoBtn').hidden = view !== 'DRAMA';
  replayEl('replayInfoBtn').textContent = tx(`replay.info_${replayInfo.mode.toLowerCase()}`);
  replayEl('replayExitBtn').textContent = tx('cast.live_exit');
  document.querySelector('#replayBar .replay-tag').textContent = 'LIVE'; replayEl('replayOpenBtn').textContent = 'LIVE ▴';
  setReplayNamePlate(replayEl('replayFocusName'), label ? getDirectorProfile(director.a) : null, getDirectorScore(director.a));
  replayEl('replayFocus').classList.toggle('foe', director.a >= 0);
  replayEl('replayFocusStats').textContent = stats;
}
(function wireReplay() {
  const press = (id, fn) => { const b = replayEl(id); if (b) b.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.unlock(); MechAudio.playUiClick(); fn(); syncReplayHud(); }); };
  press('resultReplayBtn', openReplay);
  press('vsReplayBtn', openReplay);
  press('replayRestartBtn', restartReplay);
  press('replayPlayBtn', () => { if (replay.ended) restartReplay(); else replay.paused = !replay.paused; });
  press('replaySpeedBtn', () => { replay.speed = REPLAY_SPEEDS[(REPLAY_SPEEDS.indexOf(replay.speed) + 1) % REPLAY_SPEEDS.length]; });
  press('replayRepeatBtn', () => { replay.repeat = !replay.repeat; });
  press('replayInfoBtn', () => { setReplayInfoMode(REPLAY_INFO_MODES[(REPLAY_INFO_MODES.indexOf(replayInfo.mode) + 1) % REPLAY_INFO_MODES.length]); });
  press('replayMiniBtn', () => { replay.mini = true; });
  press('replayOpenBtn', () => { replay.mini = false; });
  press('replayViewBtn', () => {
    if (!replay.on && isLiveCast()) { replay.view = getReplayView() === 'DRAMA' ? 'ORBIT' : 'DRAMA'; return; }      // 観戦はドラマチックと自由の2つ
    replay.view = REPLAY_VIEWS[(REPLAY_VIEWS.indexOf(getReplayView()) + 1) % REPLAY_VIEWS.length];
    if (replay.view === 'PLAY' && isReplayRotated()) { replay.view = 'DRAMA'; showActionFeedback(tx('replay.rotate'), bmCss('amber-400'), 3); }
  });
  press('replayExitBtn', () => { if (!replay.on && isLiveCast()) openMainMenu(); else exitReplay(); });      // 観戦の終了は、対戦そのものを終える（ホストが抜けると全員が終わる）
  // 1本指で回す、2本指で寄る・引く。ほかの視点のときは、動かし始めたら自由な視点に替える
  const T = replay.touches, spread = () => { const [a, b] = [...T.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  threeCanvas.addEventListener('pointerdown', (e) => { if (isReplayCast() && T.size < 2) T.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 }); });
  window.addEventListener('pointermove', (e) => {
    const p = isReplayCast() && T.get(e.pointerId);
    if (!p) return;
    const O = replay.orbit, dx = e.clientX - p.x, dy = e.clientY - p.y, before = T.size === 2 ? spread() : 0;
    p.x = e.clientX; p.y = e.clientY; p.moved += Math.hypot(dx, dy);
    if (getReplayView() !== 'ORBIT') {
      if (p.moved < 12) return;
      const f = new THREE.Vector3(), V = getReplayDirectorView(); if (V) f.copy(V.target).sub(V.pos).normalize(); else camera.getWorldDirection(f);      // 今の見え方の向きから回し始める
      O.yaw = Math.atan2(-f.x, -f.z); O.pitch = Math.asin(THREE.MathUtils.clamp(f.y, -1, 1));
      replay.view = 'ORBIT';
    }
    if (before > 0) O.dist = THREE.MathUtils.clamp(O.dist * before / Math.max(1, spread()), ...REPLAY_ORBIT_DIST);
    else { O.yaw -= dx * 0.008; O.pitch = THREE.MathUtils.clamp(O.pitch - dy * 0.006, ...REPLAY_ORBIT_PITCH); }
  });
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, (e) => T.delete(e.pointerId));
})();
