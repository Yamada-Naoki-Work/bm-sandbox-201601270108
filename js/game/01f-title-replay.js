// ============================================================================
// 01f-title-replay.js
// タイトル画面とメインメニューの背景: 直前の試合の途中を、リプレイの視点「ドラマチック」で、とても暗く流す（2026-12-26 ユーザーの指示）
//  - リプレイ（01b）は頭から計算し直す仕組みなので、見せたい場面まで裏で早送りしてから（SEEK）、ゆっくり映す（PLAY）
//  - 場面は撃破の少し前から。試合の最後まで来たら、別の場面へ移る（前の場面の静止画を重ねておき、早送りが終わったら溶かす）
//  - 画面に触れたら、その場面を静止画にして（STILL）、リプレイはすぐ片づける。メニューの操作（マップ・武装など）は、いつもの状態で行われる。
//    しばらく触らなければ、また動き出す。長く放っておいたときは静止画のまま（電池のため）
//  - 音・振動・HUD は出さない。描くのは 30fps・解像度 LOW（lowPowerView。01-scene-setup.js）
//  - 起動した直後など、直前の試合が無ければ、端末に残した試合（01g）から、いまのエリアと天候に合う新しいものを使う（getTitleRecord）
//  - タイトル画面（22-intro.js）: 注意とスタジオ名が出ているあいだに裏で早送りしておく。タイトルのタップでは止めず、そのままメニューの背景に続ける
//  - 使える記録が無い、マップや天候を変えた、メニューの上に別の画面が開いているときは出さない。
//    そのあいだと、最初の早送りのあいだは、市街地の俯瞰の画像（#titleDefaultImg、assets/ui/title-bg.webp）を同じ暗さで出しておく（index.html では最初から出ている）
//  - メニューの板の透け方と暗さは style.css の body.title-bg。暗さは TITLE_REPLAY.DIM（背景にかぶせる黒の濃さ）
// 主な定義: TITLE_REPLAY, titleReplay, updateTitleReplay, stopTitleReplay, isTitleReplayBlank
// ============================================================================
'use strict';

const TITLE_REPLAY = {
  WAIT_OPEN: 0.8, WAIT_TOUCH: 8, HOLD: 0.6,      // メニューが開いてから・触ってから、始めるまでの秒
  BUDGET_MS: 20,                      // 早送りに使う時間（1フレームあたり。30fps なので 33ms のうち）
  LEAD: 6, MAX_SEEK: 60 * 90,         // 撃破の何秒前から映すか／早送りする上限（刻み。先の場面ほど待ち時間が延びるため）
  FADE: 1.4, DIM: 0.5, END_HOLD: 0.6, MAX_IDLE: 300      // 溶かす秒、暗さ、最後の場面で止める秒、触らずに流し続ける上限（秒）
};
const titleReplay = { on: false, phase: 'OFF', wait: 0, target: 0, k: 0, end: 0, idle: 0, scene: -1, sound: true, building: false, still: false, check: 0, menu: null, saved: null, savedKey: '', hold: false, down: false, holdSec: 0 };      // hold: 触れてから押したと決まるまで、映像を止めて待っている
mainMenuOverlay.style.setProperty('--title-dim', TITLE_REPLAY.DIM);
const titleStillCanvas = document.getElementById('titleStillCanvas'), titleDefaultImg = document.getElementById('titleDefaultImg');

const isTitleMenuShown = () => gameModeState.screen === 'MENU' && !modelViewer.open && !hudEditor.open && !mainMenuOverlay.classList.contains('hidden');
const isIntroOn = () => introState.stage !== 'done';      // 起動画面（注意〜タイトル）が、メニューの上に出ているあいだ
// 背景に使う記録。直前の試合、無ければ端末に残した試合のうち、いまのエリアと天候で再生できる新しいもの（エリアか天候が変わるまで、読むのは1回だけ）
function getTitleRecord() {
  const T = titleReplay, key = `${currentAreaKey}|${cityWeather}`;
  if (replay.last) return replay.last;
  if (T.savedKey !== key) { T.savedKey = key; T.saved = null; loadTitleRecord(key); }      // 中身の読み込みは非同期。届くまでは無いものとして扱う（1秒ごとに見直す）
  return T.saved;
}
async function loadTitleRecord(key) {
  readReplayList();
  const sig = getReplayParamSig(), netSig = getReplayParamSig(true), area = currentAreaKey, weather = cityWeather;
  for (const e of replayLibrary.list) {
    if (e.sig !== (e.mode === 'NET' ? netSig : sig) || e.area !== area) continue;
    const R = await loadArchivedReplay(e.id);
    if (titleReplay.savedKey !== key) return;      // 読むあいだに、エリアか天候が変わった
    if (R && R.config.weather === weather) { titleReplay.saved = R; return; }
  }
}
// メニューの上に、別の画面が開いていないか（起動画面は、背景を見せる側なので数えない）
function isTitleMenuOnTop() {
  if (isIntroOn()) return true;
  const { w, h } = getViewportSize();
  return [[0.5, 0.5], [0.5, 0.04], [0.02, 0.5]].every(([x, y]) => { const el = document.elementFromPoint(w * x, h * y); return el && mainMenuOverlay.contains(el); });
}
function canStartTitleReplay() {
  if (!isTitleMenuShown()) return false;
  const R = getTitleRecord();
  return canStartReplay(R) && !replayCut.on && !benchmark.on && !communityMap.open && !document.hidden && titleReplay.idle < TITLE_REPLAY.MAX_IDLE &&
    R.config.area === currentAreaKey && R.config.weather === cityWeather && isReplayCurrent(R) && isTitleMenuOnTop();
}
// 映し始める刻み。撃破の少し前（メサイアの撃破を優先し、同じ場面を続けない）。ほかに撃破が無ければ、試合の途中のどこか
function pickTitleScene(R) {
  const T = titleReplay, C = TITLE_REPLAY, near = (R.marks || []).filter((m) => m[0] <= C.MAX_SEEK), big = near.filter((m) => m[1] < 0 || (R.config.mode === 'DUEL')), list = (big.length ? big : near).map((m) => m[0]);
  const rest = list.filter((t) => t !== T.scene);
  T.scene = -1;
  if (!rest.length) return Math.round(Math.min(R.end * (0.25 + 0.35 * fxRandom()), C.MAX_SEEK));
  T.scene = rest[Math.min(rest.length - 1, Math.floor(fxRandom() * rest.length))];
  return Math.max(Math.min(120, R.end >> 2), T.scene - C.LEAD * 60);
}

function setTitleLowPower(on) {
  if (lowPowerView === on) return;
  lowPowerView = on;
  resizeViewport();
}
function beginTitleScene(R) {
  replay.view = 'PLAY'; replay.speed = 1; replay.repeat = false;
  titleReplay.building = true;      // startMode に、ほかから試合が始まったのではないと伝える
  try { playReplayFromStart(R); } finally { titleReplay.building = false; }
  titleReplay.target = pickTitleScene(R);
  titleReplay.phase = 'SEEK';
}
function startTitleReplay() {
  const T = titleReplay;
  T.on = true; T.sound = MechAudio.isEnabled();
  MechAudio.setEnabled(false);
  document.body.classList.add('title-live');
  replay.saved = { screen: 'MENU', mode: gameModeState.mode, area: currentAreaKey, weather: cityWeather, enemies: [testRivalOnly, rivalSummoned], settings: getReplaySettings(), hand: lastHandedSide, vs: null };
  try { setTitleLowPower(true); beginTitleScene(getTitleRecord()); } catch (e) { stopTitleReplay(); throw e; }
}
// いま映っている場面を、静止画として上に重ねる
function freezeTitleScene() {
  if (titleReplay.phase !== 'PLAY' || !replay.on) return;
  const c = titleStillCanvas, s = threeCanvas;
  drawTitleScene();      // WebGL の絵は、描いた直後でないと写し取れない
  c.width = s.width; c.height = s.height;
  c.getContext('2d').drawImage(s, 0, 0);
  c.style.opacity = '1'; c.hidden = false;
  titleReplay.still = true;
}
function drawTitleScene() {
  applyReplayCameraBeforeRender();
  renderer.render(scene, camera);
  restoreReplayCameraAfterRender();
}
// リプレイを片づけて、メニューのふだんの状態に戻す。映っていた場面は静止画で残す
function stopTitleReplay() {
  const T = titleReplay;
  T.wait = TITLE_REPLAY.WAIT_TOUCH;
  T.hold = false;
  if (!T.on) return;
  try { freezeTitleScene(); if (replay.on) exitReplay(); } finally {
    T.on = false; T.phase = T.still ? 'STILL' : 'OFF';
    MechAudio.setEnabled(T.sound);
    document.body.classList.remove('title-live');
    setTitleLowPower(false);
    if (!T.still) clearTitleReplay();
  }
}
// リプレイの絵を無くし、もとの画像に戻す
function clearTitleReplay() {
  const T = titleReplay;
  T.still = false; T.phase = 'OFF'; T.scene = -1;
  titleStillCanvas.hidden = true; titleStillCanvas.width = titleStillCanvas.height = 1;
  titleDefaultImg.style.opacity = ''; titleDefaultImg.hidden = false;
}
// リプレイを出し始めてからの割合 k（0〜1）。上に重なっている絵（静止画か、もとの画像）を溶かす
function fadeTitleCover(k) {
  const T = titleReplay, el = T.still ? titleStillCanvas : titleDefaultImg;
  if (T.still) titleDefaultImg.hidden = true;
  el.style.opacity = (1 - k).toFixed(3);
  if (k >= 1) { el.hidden = true; T.still = false; }
}
// 3D を描かなくてよいか（早送りのあいだと、静止画で覆われているとき）
const isTitleReplayBlank = () => titleReplay.phase === 'SEEK' || titleReplay.phase === 'STILL';

// フレームごと（17-main-loop.js。固定ステップの前）
function updateTitleReplay(frameDt) {
  const T = titleReplay, C = TITLE_REPLAY, menu = T.on || isTitleMenuShown();
  if (T.menu !== menu) { T.menu = menu; document.body.classList.toggle('title-bg', menu); }      // メニューの板を透かし、背景の絵を出す
  if (!T.on) {
    if (!menu) { if (T.phase !== 'OFF') clearTitleReplay(); T.wait = C.WAIT_OPEN; T.idle = 0; return; }
    T.wait -= frameDt;
    if (T.wait > 0) return;
    T.wait = 1;      // 始められないときは、1秒ごとに見直す
    if (canStartTitleReplay()) startTitleReplay();
    return;
  }
  if (!replay.on) { stopTitleReplay(); return; }
  if (T.hold) { if (!T.down && (T.holdSec += frameDt) > C.HOLD) stopTitleReplay(); return; }      // スクロールなど、押さずに離したときは少しあとで片づける
  T.idle += frameDt; T.check += frameDt;
  if (T.check > 0.5) { T.check = 0; if (T.idle >= C.MAX_IDLE || !isTitleMenuOnTop()) { stopTitleReplay(); return; } }
  if (document.hidden) return;
  if (T.phase === 'SEEK') {
    const t0 = performance.now(), end = Math.min(T.target, replay.rec.end - 1);
    while (simTick < end && performance.now() - t0 < C.BUDGET_MS) runSimStep();
    if (simTick < end) return;
    simAccumulator = 0;
    replay.view = 'DRAMA'; resetReplayDirector();
    T.phase = 'PLAY'; T.k = 0; T.end = 0;
  }
  if (T.k < 1) {
    T.k = Math.min(1, T.k + Math.min(frameDt, 0.05) / C.FADE);
    fadeTitleCover(T.k);
  }
  if (replay.ended) {
    T.end += frameDt;
    if (T.end >= C.END_HOLD) { freezeTitleScene(); beginTitleScene(replay.rec); }
  }
}
// 触れたとき: 指が触れた瞬間には、映像を止めるだけで画面の部品は変えない。片づけるのは click のとき（ボタンの処理より先）。
//   iPhone の Safari は、触れた瞬間（touchstart）に部品の表示が変わると、1回目のタップを「触れただけ」とみなして click を出さない（2回押さないと反応しない）。
//   同じ理由で、ここでは setTimeout も使わない（押したことにならなかったときの片づけは、updateTitleReplay の時計で）。起動画面のタップは、画面を送るだけなので止めない
function holdTitleReplay() {
  const T = titleReplay;
  T.idle = 0;
  if (isIntroOn()) return;
  if (!T.on) { T.wait = TITLE_REPLAY.WAIT_TOUCH; return; }
  T.hold = T.down = true; T.holdSec = 0;
  replay.paused = true;
}
for (const t of ['pointerdown', 'touchstart']) window.addEventListener(t, holdTitleReplay, { capture: true, passive: true });
for (const t of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) window.addEventListener(t, () => { titleReplay.down = false; titleReplay.holdSec = 0; }, { capture: true, passive: true });
for (const t of ['click', 'wheel', 'keydown']) window.addEventListener(t, () => { titleReplay.idle = 0; if (!isIntroOn()) stopTitleReplay(); }, { capture: true, passive: true });
