// ============================================================================
// 15k-vs-match.js
// 対戦のルール（対人VS と対AI戦で共通）: 制限時間・スコア・連続撃破のボーナス・同点の延長・結果画面
//  - 決めるのは1台だけ（対人VS はホスト、対AI戦はこの端末）。参加側は、撃破のたびと1秒ごとに届く値（ctrl の 'vs'）を出すだけ
//  - 席（seats）: 0＝ホスト（対AI戦は自機）、1＝参加側（対AI戦はライバル機）。この端末の席は vsMySeat()
//  - 1撃破 VS_KILL_POINTS。撃破されないまま続けて撃破するとボーナス、連続撃破中の相手を倒してもボーナス。どちらも勝敗のスコアに入る
//  - 自滅・壁への衝突・車の爆発などで倒れたときも、相手の撃破に数える（1対1 なので、相手は1人しかいない）
//  - 時間切れで同点なら延長（VS の OVERTIME）: 次に撃破した側の勝ち
//  - 結果に出すお金は、ショップができるまで額だけ（貯めない）
// 主な定義: vsMatch, beginVsMatch, endVsMatch, stepVsMatch, noteVsKill, receiveVsState, getVsStreakBonus, getVsStopBonus, getVsCoins, startVsAi, vsOnPeerLeft
// ============================================================================
'use strict';

const VS_LENGTHS = [120, 300, 600];      // 選べる長さ（秒）
const VS_LEN_KEY = 'bm.vsLen.v1';
const VS_KILL_POINTS = 100;
const VS_COINS = { 120: 40, 300: 100, 600: 200 };      // 定額。ボーナスの分は、同じ額まで足す
const VS_STREAK_SHOWN = 3;               // この連続数から、相手の名前の横にも出す
const VS_URGENT_SEC = 30;
const VS_END_DELAY = 1.6;                // 決着から結果画面まで（秒）
const VS_FEED_SEC = 3;
const VS_SYNC_STEPS = 60;

// n 機目の連続撃破でもらう点（2連続から）／連続 n の相手を止めたときの点
function getVsStreakBonus(n) { return n < 2 ? 0 : n === 2 ? 10 : n === 3 ? 15 : n === 4 ? 20 : 25; }
function getVsStopBonus(n) { return n < 2 ? 0 : n * 10; }
function getVsCoins(len, seat) { const base = VS_COINS[len] || 0; return { base, bonus: Math.min(base, seat.streakPts + seat.stopPts) }; }

const makeVsSeat = () => ({ score: 0, kills: 0, streak: 0, best: 0, streakPts: 0, stopPts: 0 });
const vsMatch = { on: false, net: false, len: 300, left: 0, overtime: false, winner: -1, endTimer: 0, resultOpen: false, seats: [makeVsSeat(), makeVsSeat()], feed: null, feedTimer: 0, syncTick: 0, hud: '' };
let vsLength = 300;
try { const n = Number(localStorage.getItem(VS_LEN_KEY)); if (VS_LENGTHS.includes(n)) vsLength = n; } catch (_) {}

const vsEl = (id) => document.getElementById(id);
const vsMySeat = () => (netIsClient() ? 1 : 0);
const vsFoe = () => netMatch.rival || enemies.find((e) => e.kind === 'RIVAL') || null;
const vsClock = (sec) => { const s = Math.ceil(Math.max(0, sec) - 1e-6); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// ---------------------------------------------------------------- 始まりと終わり
function beginVsMatch(len, net) {
  Object.assign(vsMatch, { on: true, net, len: VS_LENGTHS.includes(len) ? len : 300, overtime: false, winner: -1, endTimer: 0, resultOpen: false, seats: [makeVsSeat(), makeVsSeat()], feed: null, feedTimer: 0, syncTick: 0, hud: '' });
  vsMatch.left = vsMatch.len;
  vsEl('vsResultOverlay').classList.remove('open');
  if (!net && gameModeState.mode === 'DUEL' && vsAiCount >= 2) vsFfaBegin(vsMatch.len);      // 対AI戦の乱戦（15n-vs-ffa.js）。リプレイの再生からも通る
  syncVsHud();
}
// 別のモードを始める・メニューへ戻る
function endVsMatch() {
  vsFfaEnd();
  vsMatch.on = vsMatch.resultOpen = false;
  vsEl('vsResultOverlay').classList.remove('open');
  syncVsHud();
}
// 対AI戦: 選んだ武装と長さで始める
function startVsAi() {
  applyEnemyOptions(true, 'NO_RIVAL');
  startModeWithLoadout('DUEL', testBattleOptions.rival, { vsLen: vsLength, vsAi: getVsAiCount() });   // vsLen・vsAi: リプレイに残す（01b-replay.js）
  beginVsMatch(vsLength, false);
}

// ---------------------------------------------------------------- 進行（固定ステップごと。17-main-loop.js から）
function stepVsMatch(dt) {
  if (netParty.on) { netPartyStepVs(dt); return; }      // 3 台以上の対戦はホストがすべて決める（15m-net-party.js）
  if (vsFfa.on) { vsFfaStep(dt); return; }      // 対AI戦の乱戦（15n-vs-ffa.js）
  const V = vsMatch;
  if (!V.on || V.resultOpen || (replay.on && replay.ended)) return;
  if (V.feedTimer > 0 && (V.feedTimer -= dt) <= 0) V.feed = null;
  if (V.winner >= 0) {      // 決着: 少しだけ見せてから結果へ
    if ((V.endTimer -= dt) <= 0) openVsResult();
  } else {
    V.left = Math.max(0, V.left - dt);
    if (!netIsClient()) {
      if (V.left <= 0 && !V.overtime) {
        const [a, b] = V.seats;
        if (a.score === b.score) { V.overtime = true; sendVsState(); }
        else decideVsMatch(a.score > b.score ? 0 : 1);
      }
      if (++V.syncTick >= VS_SYNC_STEPS) sendVsState();
    }
  }
  if (V.on && !V.resultOpen) syncVsHud();
}
function decideVsMatch(seat) {
  vsMatch.winner = seat;
  vsMatch.endTimer = VS_END_DELAY;
  sendVsState();
}

// 撃破を数える。mine: この端末の自機が撃破した／false: 自機が撃破された（11-combat.js から）
// victim: 撃破された敵（乱戦でだれの撃破かを決める。15n-vs-ffa.js）
function noteVsKill(mine, victim = null) {
  if (netParty.on) { if (!mine) netPartyOwnDeath(); return; }      // 3 台以上の対戦: 自分が撃破されたことだけ知らせる（15m-net-party.js）
  if (vsFfa.on) { vsFfaNoteKill(mine ? victim : null); return; }      // 対AI戦の乱戦: 倒したのは自機とは限らない
  const V = vsMatch;
  if (!V.on || V.winner >= 0 || V.resultOpen || netIsClient() || modelViewer.open) return;
  const seat = mine ? 0 : 1, K = V.seats[seat], D = V.seats[1 - seat], foe = vsFoe();
  const alive = mine ? !mech.isDestroyed : Boolean(foe && foe.alive);      // 相打ち・撃破されたあとに当たった弾では、連続撃破は始まらない
  const stopped = D.streak, stop = getVsStopBonus(stopped);
  D.streak = 0;
  if (alive) { K.streak++; K.best = Math.max(K.best, K.streak); }
  const run = alive ? getVsStreakBonus(K.streak) : 0;
  K.kills++; K.streakPts += run; K.stopPts += stop; K.score += VS_KILL_POINTS + run + stop;
  showVsFeed({ seat, streak: run ? K.streak : 0, run, stopped, stop });
  if (V.overtime) decideVsMatch(seat);
  else sendVsState(true);
}
function showVsFeed(f) { vsMatch.feed = f; vsMatch.feedTimer = VS_FEED_SEC; }

// ---------------------------------------------------------------- 対人VS の同期
function sendVsState(kill = false) {
  const V = vsMatch;
  V.syncTick = 0;
  if (!netIsHost() || !BMNet.isConnected()) return;
  BMNet.sendCtrl({ t: 'vs', s: V.seats.map((q) => [q.score, q.kills, q.streak, q.best, q.streakPts, q.stopPts]), l: netR(V.left), o: V.overtime, w: V.winner, ...((kill || V.winner >= 0) && V.feed && { f: V.feed }) });
}
function receiveVsState(m) {
  const V = vsMatch, int = (v) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
  if (!V.on || V.resultOpen || !netIsClient() || !Array.isArray(m.s) || m.s.length !== 2 || !m.s.every(Array.isArray)) return;
  V.seats = m.s.map((q) => ({ score: int(q[0]), kills: int(q[1]), streak: int(q[2]), best: int(q[3]), streakPts: int(q[4]), stopPts: int(q[5]) }));
  const left = Math.max(0, (Number.isFinite(m.l) ? m.l : V.left) - netEstimateOneWaySec());
  if (Math.abs(left - V.left) > 0.1) V.left = left;
  V.overtime = m.o === true;
  if (m.f && typeof m.f === 'object') showVsFeed({ seat: m.f.seat === 1 ? 1 : 0, streak: int(m.f.streak), run: int(m.f.run), stopped: int(m.f.stopped), stop: int(m.f.stop) });
  if (V.winner < 0 && (m.w === 0 || m.w === 1)) { V.winner = m.w; V.endTimer = VS_END_DELAY; }
}
// 結果画面を見ているあいだに相手が抜けた: 結果は残し、再戦だけできなくする
function vsOnPeerLeft(message) {
  if (!vsMatch.resultOpen) return false;
  vsMatch.net = false;
  for (const id of ['vsRematchBtn', 'vsResultLen', 'vsResultLoadoutBtn']) vsEl(id).hidden = true;
  vsEl('vsResultWait').textContent = message;
  vsEl('vsResultWait').hidden = false;
  if (isLoadoutOpen()) cancelTestBattleOptions();
  return true;
}

// ---------------------------------------------------------------- 画面
function syncVsHud() {
  const V = vsMatch, ban = vsEl('vsBanner'), show = V.on && !V.resultOpen;
  ban.classList.toggle('active', show);
  if (!show) { V.hud = ''; return; }
  const me = V.seats[vsMySeat()], foe = V.seats[1 - vsMySeat()], clock = V.winner >= 0 ? tx('vs.finish') : V.overtime ? tx('vs.overtime') : vsClock(V.left);
  const key = [me.score, me.streak, foe.score, foe.streak, clock, V.feedTimer > 0 ? V.feedTimer > VS_FEED_SEC - 0.1 : '', V.feed ? JSON.stringify(V.feed) : ''].join('|');
  if (key === V.hud) return;      // 文字が変わったときだけ書き換える
  V.hud = key;
  vsEl('vsTime').textContent = clock;
  vsEl('vsTime').classList.toggle('word', V.winner >= 0 || V.overtime);
  ban.classList.toggle('urgent', V.winner < 0 && (V.overtime || V.left <= VS_URGENT_SEC));
  for (const [id, q] of [['Me', me], ['Foe', foe]]) {
    vsEl(`vsScore${id}`).textContent = q.score;
    const s = vsEl(`vsStreak${id}`);
    s.textContent = q.streak >= 2 ? tx('vs.streak', { n: q.streak }) : '';
    s.classList.toggle('hot', q.streak >= VS_STREAK_SHOWN);
  }
  const f = V.feed, box = vsEl('vsFeed');
  box.classList.toggle('foe', Boolean(f) && f.seat !== vsMySeat());
  const lines = f ? [tx(f.seat === vsMySeat() ? 'vs.feed_kill' : 'vs.feed_killed', { p: VS_KILL_POINTS }), f.run && tx('vs.feed_streak', { n: f.streak, p: f.run }), f.stop && tx('vs.feed_stop', { n: f.stopped, p: f.stop })].filter(Boolean)
    : V.overtime && V.winner < 0 ? [tx('vs.overtime_note')] : [];
  box.replaceChildren(...lines.map((text) => Object.assign(document.createElement('span'), { textContent: text })));
}
// ロックオンした相手の名前の横に出す連続撃破（15-overlay2d.js）
function getVsFoeStreakLabel() {
  const n = vsMatch.on ? vsMatch.seats[1 - vsMySeat()].streak : 0;
  return n >= VS_STREAK_SHOWN ? ` ${tx('vs.streak', { n })}` : '';
}

function openVsResult() {
  const V = vsMatch, me = V.seats[vsMySeat()], foe = V.seats[1 - vsMySeat()], won = V.winner === vsMySeat(), leads = !netIsClient(), e = vsFoe();
  if (replay.on) { replay.ended = true; return; }   // リプレイ: 結果の画面は出さない
  if (netParty.on) { netPartyOpenResult(); return; }   // 3 台以上の対戦（15m-net-party.js）
  finishReplayRecord(simTick + 1);
  if (vsFfa.on) { netPartyOpenResult(vsFfa); return; }   // 対AI戦の乱戦（15n-vs-ffa.js）: 全員の順位
  V.resultOpen = true;
  gameModeState.screen = 'RESULT';
  cancelActiveInput();
  cancelRadialSwapSession();
  clearAllProjectiles();
  clearAllGrenades();
  clearLockPreservingView(null, false);
  syncVsHud();
  vsEl('vsResultTag').textContent = tx(V.overtime ? 'vs.result_tag_ot' : 'vs.result_tag', { min: V.len / 60 });
  const head = vsEl('vsResultHead');
  head.textContent = tx(won ? 'vs.win' : 'vs.lose');
  head.classList.toggle('lose', !won);
  vsEl('vsResultMeName').textContent = pilotDisplayName(getPilotProfile().pilot, 'pilot');
  vsEl('vsResultFoeName').textContent = e && e.profile ? e.profile.pilot : tx('vs.foe');
  vsEl('vsResultMe').textContent = me.score;
  vsEl('vsResultFoe').textContent = foe.score;
  const rows = [['vs.row_kills', (q) => tx('vs.row_kills_val', { n: q.kills, p: q.kills * VS_KILL_POINTS })], ['vs.row_streak', (q) => `+${q.streakPts}`], ['vs.row_stop', (q) => `+${q.stopPts}`], ['vs.row_best', (q) => q.best]];
  vsEl('vsResultRows').replaceChildren(...rows.map(([label, val]) => {
    const tr = document.createElement('tr');
    tr.append(...[val(me), tx(label), val(foe)].map((text) => Object.assign(document.createElement('td'), { textContent: text })));
    return tr;
  }));
  const coin = getVsCoins(V.len, me);
  vsEl('vsResultCoins').textContent = tx('vs.coins', { n: coin.base + coin.bonus, base: coin.base, bonus: coin.bonus });
  vsEl('vsRematchBtn').hidden = vsEl('vsResultLen').hidden = !leads;
  vsEl('vsResultLoadoutBtn').hidden = false;
  vsEl('vsResultWait').textContent = tx('vs.wait_rematch');
  vsEl('vsResultWait').hidden = leads;
  netLogFinish();      // 通信ログを記録していたら、コピーのボタンを出す（15d-net-log.js）
  renderVsLength();
  vsEl('vsResultOverlay').classList.add('open');
}

// 試合の長さ: 準備画面（ホスト）・対AI戦の設定・結果画面の3か所で、同じ値を選ぶ
function renderVsLength() {
  document.querySelectorAll('[data-vs-len]').forEach((b) => { const n = Number(b.dataset.vsLen); b.textContent = tx('vs.minutes', { n: n / 60 }); b.classList.toggle('selected', n === vsLength); });
}
(function wireVsMatch() {
  const ui = (fn) => (ev) => { ev.stopPropagation(); MechAudio.unlock(); MechAudio.playUiClick(); fn(ev); };
  document.querySelectorAll('[data-vs-len]').forEach((b) => b.addEventListener('click', ui(() => {
    vsLength = Number(b.dataset.vsLen);
    try { localStorage.setItem(VS_LEN_KEY, String(vsLength)); } catch (_) {}
    renderVsLength();
  })));
  renderVsLength();
  const ov = vsEl('vsResultOverlay');
  for (const evt of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'touchend']) ov.addEventListener(evt, (ev) => ev.stopPropagation());
  vsEl('vsRematchBtn').addEventListener('click', ui(() => { if (netParty.on) netPartyStartAsHost(); else if (netMatch.active) netHostStartMatch(); else startVsAi(); }));
  vsEl('vsResultLoadoutBtn').addEventListener('click', ui(() => openTestBattleOptions(netInAnyMatch() ? 'NET' : 'VS_AI')));
  vsEl('vsResultMenuBtn').addEventListener('click', ui(() => openMainMenu()));
  vsEl('startVsAiBtn').addEventListener('click', ui(() => openTestBattleOptions('VS_AI')));
})();
