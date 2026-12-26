// ============================================================================
// 16e-finger-tune.js
// シンクロ＝指の癖の調整（試作。メインメニュー・⚙ 設定の「操作設定」→「シンクロ」と、テストモードを選んだときの確認から。ストーリーのプロローグに入れる予定）
//  - 相棒（シオン）は操作の名前を言わず、してほしい行動だけを頼む。頼んだ行動は1つなので、入れた動きが「何のつもり」かが分かる
//  - 観測のあいだは、動きが標準の判定と違っても、機体は頼まれた行動をする（明らかに違う動きだけ採らず、2回続いたら言い方を変える）
//  - 観測が終わったら値を学習し（19b-finger-profile.js の learnFingerParams）、いろいろ混ぜた「確認」はその値で判定する。最後に標準との比較を見せ、合わせるかを選ぶ
//  - 「上を向いて」「下を向いて」（LOOK）だけは、本番と同じ向きに視点が動く。両方できたら、上下の向きがこれでよいかを聞き、反転したらもう一度やらせる
//  - 敵のいないテストモードで動く。結果を決めると射撃の練習（16f-fire-lesson.js）へ続く。途中でやめるとメインメニューへ戻る
//    （テストモードの確認から始めたときは、どちらもテストモードの設定へ進む）
// 主な定義: FINGER_STEPS, FINGER_MIX, fingerTune, enterTuneStage, leaveTuneStage, startFingerTune, endFingerTune, openSyncAsk, updateFingerLook, fingerTuneDown, fingerTuneMove, fingerTuneUp, updateFingerTune
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const FINGER_STEPS = [
  { kind: 'SWIPE', say: 'look', hint: 'look', n: 3 },
  { kind: 'LOOK', dirs: ['U', 'D'], hint: 'pitch', n: 2 },
  { kind: 'TAP', say: 'near', hint: 'near', n: 5 },
  { kind: 'FLICK', dirs: ['R', 'L', 'R', 'L'], hint: 'flick', n: 4 },
  { kind: 'FLICK', dirs: ['U', 'D', 'U', 'D'], hint: 'flick', n: 4 }
];
const FINGER_MIX = [['FLICK', 'R'], ['TAP'], ['SWIPE'], ['FLICK', 'L'], ['TAP'], ['FLICK', 'U'], ['SWIPE'], ['FLICK', 'D'], ['TAP']];
const FINGER_SAY = { SWIPE: 'look', TAP: 'near', R: 'right', L: 'left', U: 'up', D: 'down' };
const FINGER_VEC = { R: [1, 0], L: [-1, 0], U: [0, -1], D: [0, 1] };
const FINGER_LOOK_RAD = 15 * Math.PI / 180;        // これだけ上（下）を向いたら、できたとみなす
const FINGER_LOOK_WRONG_RAD = 5 * Math.PI / 180;   // 先に逆へこれだけ動いたら、逆に感じているとみなす
const FINGER_HELLO_SEC = 2.6;       // 始まりの挨拶。このあいだの入力は採らない
const FINGER_NEXT_MS = 650;         // 1回採ってから次を頼むまで
const FINGER_IDLE_HINT_MS = 7000;   // 何もしないでいると、動かし方を言う

// 状態 fingerTune は 12-touch-input.js（読み込みの途中で指が触れても困らないよう、入力の側に置く）
const fingerEl = (id) => document.getElementById(id);

// ---------------------------------------------------------------- 始める・終わる
// 練習の舞台（敵のいないテストモード）に入る・出る。射撃の練習（16f-fire-lesson.js）と共通。返り値は、出るときに戻す元の設定
function enterTuneStage() {
  const saved = { attack: enemyAttackEnabled, rivalOnly: testRivalOnly, rival: rivalSummoned, area: currentAreaKey, viz: touchVizEnabled };
  tuningDrawer.classList.remove('open');
  if (currentAreaKey !== 'TEST_ARENA') switchBattleArea('TEST_ARENA');
  // 敵のいないテストモード
  enemyAttackEnabled = false; testRivalOnly = true; rivalSummoned = false;
  touchVizEnabled = true;
  startMode('TEST');
  stopHudBoot();   // 出撃ではないので、HUD の立ち上がりは出さない（15h）
  document.body.classList.add('finger-tune');
  return saved;
}
function leaveTuneStage(S) {
  clearTouchViz();
  enemyAttackEnabled = S.attack; testRivalOnly = S.rivalOnly; rivalSummoned = S.rival; touchVizEnabled = S.viz;
  document.body.classList.remove('finger-tune');
  commsState.remaining = 0; commsHud.classList.add('hidden');
  if (currentAreaKey !== S.area) switchBattleArea(S.area);
  openMainMenu();
}
function startFingerTune(forTest = false) {
  if (fingerTune.active || fireLesson.active || netMatch.active || modelViewer.open || hudEditor.open) return false;
  const T = fingerTune;
  T.saved = enterTuneStage();
  T.active = true;
  T.forTest = forTest;
  T.landscape = layoutState.isLandscape;
  resetFingerTune();
  return true;
}
function resetFingerTune() {
  const T = fingerTune;
  Object.assign(T, { step: 0, count: 0, miss: 0, mix: false, samples: [], mixLog: [], params: null, ptr: null, look: null, lookWrong: 0 });
  fingerEl('fingerResultOverlay').classList.remove('open');
  fingerEl('invertAskOverlay').classList.remove('open');
  showComms('call.tune_hello', 999, undefined, 'callname.idol');
  waitFingerTune(FINGER_HELLO_SEC * 1000, askFinger);
  renderFingerBar();
}
// toLesson: 結果を決めたあとは、そのまま射撃の練習へ続ける。途中でやめたときはメニューへ
function endFingerTune(toLesson = false) {
  const T = fingerTune;
  if (!T.active) return;
  T.active = false; T.ptr = null; T.next = null; T.look = null;
  fingerEl('fingerResultOverlay').classList.remove('open');
  fingerEl('invertAskOverlay').classList.remove('open');
  if (T.forTest) { leaveTuneStage(T.saved); openTestBattleOptions(); }
  else if (toLesson) startFireLesson(T.saved);
  else leaveTuneStage(T.saved);
}
function waitFingerTune(ms, fn) { fingerTune.waitUntil = performance.now() + ms; fingerTune.next = fn; }

// ---------------------------------------------------------------- 頼む
function currentFingerAsk() {
  const T = fingerTune;
  if (T.mix) { const [kind, dir] = FINGER_MIX[T.count]; return { kind, dir }; }
  const s = FINGER_STEPS[T.step];
  return { kind: s.kind, dir: s.dirs ? s.dirs[T.count] : undefined, hint: s.hint };
}
function askFinger() {
  const a = currentFingerAsk();
  fingerTune.askedAt = performance.now();
  if (a.kind === 'LOOK') startFingerLook(a.dir);
  showComms(`call.tune_${a.kind === 'LOOK' ? `look_${FINGER_SAY[a.dir]}` : FINGER_SAY[a.dir || a.kind]}`, 999, undefined, 'callname.idol');
  renderFingerBar();
}
function hintFinger() {
  const a = currentFingerAsk();
  fingerTune.askedAt = performance.now(); fingerTune.miss = 0;
  showComms(`call.tune_hint_${a.kind === 'FLICK' ? 'flick' : a.kind === 'LOOK' ? 'pitch' : FINGER_SAY[a.kind]}`, 999, undefined, 'callname.idol');
}
function renderFingerBar() {
  const T = fingerTune, all = T.mix ? FINGER_MIX.length : FINGER_STEPS[T.step].n;
  fingerEl('fingerTuneStep').textContent = T.mix ? tx('finger.step_mix') : tx('finger.step', { n: T.step + 1, all: FINGER_STEPS.length });
  fingerEl('fingerTuneDots').innerHTML = Array.from({ length: all }, (_, i) => `<i class="${i < T.count ? 'on' : ''}"></i>`).join('');
}

// ---------------------------------------------------------------- 指の入力
function fingerTuneDown(e, now) {
  const T = fingerTune;
  if (T.next || T.ptr) return;
  T.ptr = { id: e.pointerId, t0: now, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, pts: [[0, 0, 0]], swiping: false,
    g: createGesture(T.mix ? T.params : FINGER_DEFAULTS, 0, 0, 0) };
  beginTouchViz(e.clientX, e.clientY, now);
  try { threeCanvas.setPointerCapture(e.pointerId); } catch (_) {}
}
function fingerTuneMove(e, now) {
  const T = fingerTune, p = T.ptr;
  if (!p || e.pointerId !== p.id) return;
  if (e.pointerType === 'mouse' && e.buttons === 0) { fingerTuneUp(e, now); return; }
  const dx = e.clientX - p.lx, dy = e.clientY - p.ly;
  p.lx = e.clientX; p.ly = e.clientY;
  if (p.pts.length < 600) p.pts.push([now - p.t0, e.clientX - p.x0, e.clientY - p.y0]);
  updateActiveTouchViz(e.clientX, e.clientY, now);
  const mode = gestureMove(p.g, e.clientX - p.x0, e.clientY - p.y0, now - p.t0);
  // 視点: 観測では「周りを見て」のあいだ、確認では判定がスワイプになったら動かす
  if (T.mix ? mode === 'SWIPE' : ['SWIPE', 'LOOK'].includes(currentFingerAsk().kind)) {
    enqueueSwipeDelta(p.swiping || !T.mix ? dx : e.clientX - p.x0, p.swiping || !T.mix ? dy : e.clientY - p.y0);
    p.swiping = true;
  }
}
function updateFingerTune(now) {
  const T = fingerTune, p = T.ptr;
  mech.boostGauge = 100; mech.overheated = false;   // 続けて動いても息切れしない
  if (T.landscape !== layoutState.isLandscape && !fingerEl('fingerResultOverlay').classList.contains('open')) {
    T.landscape = layoutState.isLandscape;   // 端末を回したら、その向きで最初から
    resetFingerTune();
    return;
  }
  if (T.look) updateFingerLook();
  if (T.next && now >= T.waitUntil) { const f = T.next; T.next = null; f(); }
  if (!p) {
    if (!T.next && T.askedAt && now - T.askedAt > FINGER_IDLE_HINT_MS) hintFinger();
    return;
  }
  gestureTick(p.g, now - p.t0);   // 長押し（逆噴射・安定射撃モード）はここでは頼まず、機体にもさせない
}
function fingerTuneUp(e, now) {
  const T = fingerTune, p = T.ptr;
  if (!p || (e.pointerId !== undefined && e.pointerId !== p.id)) return;
  T.ptr = null;
  try { threeCanvas.releasePointerCapture(p.id); } catch (_) {}
  if (e.type === 'pointercancel') { finishTouchViz(false); return; }   // OS に取られた指は採らない
  const a = currentFingerAsk();
  if (a.kind === 'LOOK') { finishTouchViz(true); T.askedAt = now; return; }   // 指の動きではなく、向いた角度で決める（updateFingerLook）。学習の見本にも入れない
  const s = { kind: a.kind, dir: a.dir, pts: p.pts, end: now - p.t0 };
  if (!T.mix) {
    const ok = isPlausibleFinger(s);
    finishTouchViz(a.kind === 'SWIPE');
    if (!ok) { if (++T.miss >= 2) hintFinger(); return; }
    performFinger(a.kind, a.dir, p, s);
  } else {
    const type = gestureUp(p.g, s.end), got = { type, dir: type === 'FLICK' ? flickDirection(p.lx - p.x0, p.ly - p.y0, T.params) : undefined };
    finishTouchViz(type === 'SWIPE');
    if (type === 'TAP' || type === 'FLICK') performFinger(type, got.dir, p, s);
    if (!isPlausibleFinger(s)) { if (++T.miss >= 2) hintFinger(); return; }   // 頼みと明らかに違う動きは、確認の点数にも入れない
    T.mixLog.push(type === a.kind && got.dir === a.dir);
  }
  T.samples.push(s);
  T.miss = 0; T.count++;
  MechAudio.playUiClick();
  renderFingerBar();
  waitFingerTune(FINGER_NEXT_MS, nextFinger);
}
// 頼まれた行動を機体にさせる
function performFinger(kind, dir, p, s) {
  if (kind === 'TAP') triggerTapAction(p.lx, p.ly);
  else if (kind === 'FLICK') {
    const len = Math.max(40, Math.hypot(p.lx - p.x0, p.ly - p.y0)), v = FINGER_VEC[dir];
    triggerFlickAction(v[0] * len, v[1] * len, p.x0, p.y0, p.lx, p.ly, s.end);
  }
}
// 頼んだ行動のつもりとして採ってよい動きか（かなり緩い。別の操作としか読めないものだけ断る）
function isPlausibleFinger(s) {
  const q = measureGesture(s);
  if (s.kind === 'TAP') return q.net <= 30 && q.travel <= 45 && q.ms <= 800;
  if (s.kind === 'SWIPE') return q.travel >= 30 && q.ms >= 150;
  const base = FLICK_DIRS.find((d) => d[0] === s.dir)[1];
  return q.net >= 9 && q.ms <= 700 && q.straight >= 0.6 && Math.abs(angleDiff(Math.atan2(q.dy, q.dx) * 180 / Math.PI, base)) <= 55;
}
function nextFinger() {
  const T = fingerTune;
  if (T.count < (T.mix ? FINGER_MIX.length : FINGER_STEPS[T.step].n)) { askFinger(); return; }
  T.count = 0;
  if (T.mix) { showFingerResult(); return; }
  if (FINGER_STEPS[T.step].kind === 'LOOK') { openInvertAsk(); return; }
  if (T.step < FINGER_STEPS.length - 1) { T.step++; askFinger(); return; }
  T.params = learnFingerParams(T.samples);
  T.mix = true;
  showComms('call.tune_mix', 999, undefined, 'callname.idol');
  renderFingerBar();
  waitFingerTune(2200, askFinger);
}

// ---------------------------------------------------------------- 上を向く・下を向くと、上下の反転
// 照準の上下（mech.pitch）は、下を向くと増える
function startFingerLook(dir) {
  if (dir === 'U' && mech.pitch < -FINGER_LOOK_RAD * 1.6) { mech.pitch = DEFAULT_FREE_PITCH; mech.aim.pendingPitch = 0; }   // すでに真上近くを向いていると、それ以上向けない
  fingerTune.look = { from: mech.pitch, sign: dir === 'U' ? -1 : 1, wrong: false };
}
function updateFingerLook() {
  const T = fingerTune, L = T.look, turned = (mech.pitch - L.from) * L.sign;
  if (turned < -FINGER_LOOK_WRONG_RAD) L.wrong = true;
  if (turned < FINGER_LOOK_RAD || T.ptr) return;      // 指を離したときに決める
  T.look = null;
  if (L.wrong) T.lookWrong++;
  T.miss = 0; T.count++;
  MechAudio.playUiClick();
  renderFingerBar();
  waitFingerTune(FINGER_NEXT_MS, nextFinger);
}
function openInvertAsk() {
  const T = fingerTune;
  T.askedAt = 0;
  commsHud.classList.add('hidden');
  fingerEl('invertAskNow').textContent = tx(controlSettings.invertY ? 'sync.invert_now_on' : 'sync.invert_now_off');
  fingerEl('invertAskWrong').classList.toggle('hidden', !T.lookWrong);
  fingerEl('invertAskOverlay').classList.add('open');
}
function answerInvertAsk(flip) {
  const T = fingerTune;
  fingerEl('invertAskOverlay').classList.remove('open');
  T.count = 0; T.lookWrong = 0;
  if (flip) { controlSettings.invertY = !controlSettings.invertY; saveControlSettings(); renderControlSettings(); }   // もう一度、上と下を向かせて確かめる
  else T.step++;
  askFinger();
}
fingerEl('invertAskOkBtn').addEventListener('click', () => { MechAudio.playUiClick(); answerInvertAsk(false); });
fingerEl('invertAskFlipBtn').addEventListener('click', () => { MechAudio.playUiClick(); answerInvertAsk(true); });

// ---------------------------------------------------------------- テストモードを選んだときの確認
function openSyncAsk() {
  const st = (o) => tx(fingerProfile[o] ? 'finger.tuned' : 'finger.standard');
  fingerEl('syncAskState').textContent = tx('finger.state', { p: st('portrait'), l: st('landscape') });
  fingerEl('syncAskOverlay').classList.add('open');
}
const closeSyncAsk = () => fingerEl('syncAskOverlay').classList.remove('open');
fingerEl('syncAskYesBtn').addEventListener('click', () => { MechAudio.unlock(); MechAudio.playUiClick(); if (startFingerTune(true)) closeSyncAsk(); });
fingerEl('syncAskNoBtn').addEventListener('click', () => { MechAudio.unlock(); MechAudio.playUiClick(); closeSyncAsk(); openTestBattleOptions(); });
fingerEl('syncAskCancelBtn').addEventListener('click', () => { MechAudio.playUiClick(); closeSyncAsk(); });

// ---------------------------------------------------------------- 結果
function fingerScore(P) { return fingerTune.samples.filter((s) => gestureMatches(s, P)).length; }
function getFingerRows(P) {
  const sec = (v) => (v / 1000).toFixed(2), n = (v) => String(Math.round(v));
  const tilt = (Q) => Math.max(...['dirR', 'dirL', 'dirU', 'dirD'].map((k) => Math.abs(Q[k])));
  const D = FINGER_DEFAULTS;
  return [
    ['r_flick_time', (Q) => tx('finger.u_sec_max', { v: sec(Q.flickMaxMs) })], ['r_flick_dist', (Q) => tx('finger.u_px_min', { v: n(Q.flickMinDist) })],
    ['r_flick_speed', (Q) => tx('finger.u_speed', { v: n(Q.flickMinSpeed * 1000) })], ['r_flick_dir', (Q) => (tilt(Q) ? tx('finger.u_tilt', { v: n(tilt(Q)) }) : tx('finger.u_none'))],
    ['r_tap', (Q) => tx('finger.u_px_max', { v: n(Q.tapMaxDist) })], ...(P.holdMs !== D.holdMs ? [['r_hold', (Q) => tx('finger.u_sec', { v: sec(Q.holdMs) })]] : [])   // ゆっくり叩く人だけ、長押しと間違えないよう延びる
  ].map(([key, f]) => ({ label: tx(`finger.${key}`), from: f(D), to: f(P) }));
}
function showFingerResult() {
  const T = fingerTune;
  T.params = learnFingerParams(T.samples);   // 確認の動きも見本に足して、もう一度
  const all = T.samples.length, std = fingerScore(FINGER_DEFAULTS), you = fingerScore(T.params);
  const same = Object.keys(FINGER_DEFAULTS).every((k) => FINGER_DEFAULTS[k] === T.params[k]);
  fingerEl('fingerResultSay').textContent = tx(same ? 'finger.result_same' : 'finger.result_say');
  fingerEl('fingerResultScore').innerHTML = [['score_std', std, ''], ['score_you', you, 'you']]
    .map(([k, n, c]) => `<div class="${c}">${tx(`finger.${k}`)}<b>${tx('finger.score', { n, all })}</b></div>`).join('');
  fingerEl('fingerResultTable').innerHTML = getFingerRows(T.params)
    .map((r) => `<tr><td>${r.label}</td><td class="${r.from !== r.to ? 'chg' : ''}">${r.from !== r.to ? `${r.from} → ${r.to}` : r.from}</td></tr>`).join('');
  fingerEl('fingerApplyBtn').classList.toggle('hidden', same);
  commsHud.classList.add('hidden');
  T.askedAt = 0;
  fingerEl('fingerResultOverlay').classList.add('open');
}
// 実機の動きを Claude が見て、学習の決め方を直すための書き出し
function buildFingerExport() {
  const T = fingerTune, r = (v) => Math.round(v * 10) / 10;
  const list = T.samples.map((s, i) => { const q = measureGesture(s); return [i + 1, s.kind + (s.dir || ''), `${r(q.ms)}ms`, `${r(q.net)}px`, `travel ${r(q.travel)}`, `pause ${r(q.pause)}`,
    s.kind === 'FLICK' ? `angle ${r(Math.atan2(q.dy, q.dx) * 180 / Math.PI)}` : '', `std ${classifyGesture(s, FINGER_DEFAULTS).type}`, `you ${classifyGesture(s, T.params).type}`].filter(Boolean).join(' / '); });
  const pack = T.samples.map((s) => [s.kind, s.dir || '', r(s.end), s.pts.map((p) => p.map(r).join(',')).join(';')]);
  return [`FINGER TUNE ${document.getElementById('buildVersionFooter').textContent} ${T.landscape ? 'landscape' : 'portrait'} ${window.innerWidth}x${window.innerHeight} dpr ${window.devicePixelRatio}`,
    navigator.userAgent, `params ${JSON.stringify(T.params)}`, `std ${fingerScore(FINGER_DEFAULTS)} you ${fingerScore(T.params)} all ${T.samples.length} mix ${T.mixLog.filter(Boolean).length}/${T.mixLog.length}`,
    ...list, `raw ${JSON.stringify(pack)}`].join('\n');
}
fingerEl('fingerTuneQuitBtn').addEventListener('click', () => { endFingerTune(); endFireLesson(); });
fingerEl('fingerKeepBtn').addEventListener('click', () => endFingerTune(true));
fingerEl('fingerRetryBtn').addEventListener('click', resetFingerTune);
fingerEl('fingerApplyBtn').addEventListener('click', () => {
  saveFingerParams(fingerTune.landscape, fingerTune.params);
  renderControlSettings();
  endFingerTune(true);
});
fingerEl('fingerCopyBtn').addEventListener('click', async () => {
  const text = buildFingerExport();
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (_) {}
    ta.remove();
  }
  if (ok) {
    fingerEl('fingerCopyBtn').textContent = tx('finger.copied');
    setTimeout(() => { fingerEl('fingerCopyBtn').textContent = tx('finger.copy'); }, 1500);
  }
});
