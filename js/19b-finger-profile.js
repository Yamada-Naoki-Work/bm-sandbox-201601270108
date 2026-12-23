// ============================================================================
// 19b-finger-profile.js
// 指の癖に合わせた操作の判定（タップ・フリック・スワイプ・長押しの境目）の値と、その学習
//  - 正本の値は FINGER_DEFAULTS（全員共通の標準）。調整（js/game/16e-finger-tune.js）をした端末だけ、縦画面・横画面別々に自分の値を持つ
//  - 学習は「何のつもりで入れた動きか」が分かっている見本から、その人の動きが正しく読める値を、決めた範囲の中で探す
//    （標準で読めるものは標準のまま。遅いフリックと速いスワイプのように境目が重なるときは、両方の見本が一番よく読める所にする）
//  - 判定の手順（createGesture / gestureMove / gestureTick / gestureUp）は実際の操作（12-touch-input.js）もこれを使う。長押しの成立だけは
//    14-simulation.js の updateLongTapInput にもある（tests/smoke.js の項目65で、一致することを確かめている）
//  - フリックかどうかは、指を離したときの動き全体で決める。途中でスワイプとして視点が動き始めていても、条件を満たせばフリックになる
//    （12-touch-input.js が、そのあいだに回った視点を戻す）
//  - この端末の操作の好みなので localStorage に保存する。判定したあとのコマンドだけを使うので、対人VS の同期には影響しない
//  - DOM には触らない。UE5 へ移すときもこの計算をそのまま使えるようにする
// 主な定義: FINGER_DEFAULTS, fingerProfile, getFingerParams, saveFingerParams, resetFingerParams, classifyGesture, correctFlickVector, learnFingerParams
// ============================================================================
'use strict';

const FINGER_PROFILE_KEY = 'bm.fingerProfile.v1';
const FINGER_DEFAULTS = Object.freeze({
  tapMaxDist: 14,        // タップとみなす動きの上限（px）
  flickMinDist: 18,      // フリックとみなす動きの下限（px）
  flickMaxMs: 280,       // フリックの最長時間（指が動き始めてから、動き終わるまで。触れて待っていた時間は数えない）
  flickPauseMs: 100,     // 払ったあと、指を離すまでに止まっていてよい時間
  flickStraight: 0.74,   // まっすぐさ（直線距離 ÷ 動いた道のり）
  flickMinSpeed: 0.24,   // 速さの下限（px/ミリ秒。動き始めから動き終わりまでの平均）
  stopMs: 50,            // 動いたあと指がこれだけ止まったら、視点を動かし始める
  holdMs: 460,           // 長押しが成立するまでの時間
  holdDrift: 9, holdTravel: 24,   // 長押し中の指のずれ・震えの上限（px）
  dirR: 0, dirL: 0, dirU: 0, dirD: 0   // フリックの向きの癖（度。画面の上で時計回りが +）
});
// 調整で動かせる範囲
const FINGER_LIMITS = Object.freeze({
  tapMaxDist: [6, 22], flickMinDist: [10, 26], flickMaxMs: [160, 360], flickStraight: [0.66, 0.84], flickMinSpeed: [0.16, 0.46],
  stopMs: [50, 120], holdMs: [300, 650], holdDrift: [9, 16], holdTravel: [24, 40], dir: [-25, 25]
});
const FLICK_DIRS = [['R', 0], ['D', 90], ['L', 180], ['U', -90]];

const fingerProfile = { portrait: null, landscape: null };
function sanitizeFingerParams(p) {
  if (!p || typeof p !== 'object') return null;
  const out = {};
  for (const k of Object.keys(FINGER_DEFAULTS)) {
    const v = Number(p[k]), lim = FINGER_LIMITS[k.startsWith('dir') ? 'dir' : k];
    if (!Number.isFinite(v)) return null;
    out[k] = lim ? Math.min(lim[1], Math.max(lim[0], v)) : v;
  }
  out.flickPauseMs = Math.min(160, Math.max(85, out.flickPauseMs));
  return out;
}
try {
  const saved = JSON.parse(localStorage.getItem(FINGER_PROFILE_KEY) || 'null');
  if (saved && saved.v === 1) for (const o of ['portrait', 'landscape']) fingerProfile[o] = sanitizeFingerParams(saved[o]);
} catch (_) {}
function getFingerParams(landscape) { return fingerProfile[landscape ? 'landscape' : 'portrait'] || FINGER_DEFAULTS; }
function storeFingerProfile() {
  try { localStorage.setItem(FINGER_PROFILE_KEY, JSON.stringify({ v: 1, ...fingerProfile })); } catch (_) {}
}
function saveFingerParams(landscape, params) { fingerProfile[landscape ? 'landscape' : 'portrait'] = sanitizeFingerParams(params); storeFingerProfile(); }
function resetFingerParams() { fingerProfile.portrait = fingerProfile.landscape = null; storeFingerProfile(); }

// ---------------------------------------------------------------- 判定の手順（1本の指の、置いてから離すまで）
const GESTURE_START_PX = 3;        // これだけ動いたら「動き始めた」とみなす
const SWIPE_COMMIT_MS = 215;       // 動き始めからこれを過ぎたら、離すのを待たずに視点を動かし始める
const SWIPE_COMMIT_LOCKED_MS = 120; // ロックオン中。フリックだったら目標へ戻るので、早めに動かし始めてスワイプを軽くする（判定の結果は変わらない）
function createGesture(P, x, y, t, commitMs = SWIPE_COMMIT_MS) {
  return { P, commitMs, mode: 'PENDING', x0: x, y0: y, x, y, t0: t, last: t, moveStart: -1, lastMove: t, travel: 0 };
}
function gestureNet(g) { return Math.hypot(g.x - g.x0, g.y - g.y0); }
function gestureTick(g, t) {
  if (g.mode !== 'PENDING') return g.mode;
  const P = g.P;
  if (gestureNet(g) < P.holdDrift && g.travel <= P.holdTravel) {
    if (t - g.t0 >= P.holdMs) g.mode = 'HOLD';
  } else if (t - g.lastMove > P.stopMs) g.mode = 'SWIPE';
  return g.mode;
}
function gestureMove(g, x, y, t) {
  const step = Math.hypot(x - g.x, y - g.y), P = g.P;
  g.x = x; g.y = y; g.travel += step;
  const net = gestureNet(g);
  if (g.moveStart < 0 && net >= GESTURE_START_PX) g.moveStart = Math.max(g.last, t - 16);   // 止まっていた指からは移動の知らせが来ないので、最大でも1コマ前から
  g.last = t;
  if (step > 1.2) g.lastMove = t;
  if (g.mode !== 'PENDING' || net < P.flickMinDist * 0.85) return g.mode;
  const ms = Math.max(16, t - g.moveStart);
  if (ms > Math.min(g.commitMs, P.flickMaxMs) || (net >= P.flickMinDist && net / Math.max(1, g.travel) < P.flickStraight) ||
      (ms >= 75 && net / ms < P.flickMinSpeed)) g.mode = 'SWIPE';
  return g.mode;
}
function isFlickGesture(g, t) {
  const P = g.P, net = gestureNet(g), ms = Math.max(16, g.lastMove - g.moveStart);
  return g.moveStart >= 0 && net >= P.flickMinDist && ms <= P.flickMaxMs && t - g.lastMove <= P.flickPauseMs &&
    net / Math.max(1, g.travel) >= P.flickStraight && net / ms >= P.flickMinSpeed;
}
// 今すぐ離しても、この先動かしても、もうフリックにはならない（スワイプが確定した）
function isSwipeCertain(g, t) {
  const P = g.P;
  return g.moveStart >= 0 && (g.lastMove - g.moveStart > P.flickMaxMs || (t - g.moveStart > P.flickMaxMs && t - g.lastMove > P.flickPauseMs));
}
function gestureUp(g, t) {
  if (g.mode === 'HOLD') return g.mode;
  const P = g.P, net = gestureNet(g);
  if (g.mode === 'PENDING' && net <= P.tapMaxDist && g.travel <= P.tapMaxDist + 4 && t - g.t0 < P.holdMs) return (g.mode = 'TAP');
  if (isFlickGesture(g, t)) return (g.mode = 'FLICK');
  return (g.mode = g.mode === 'SWIPE' || net > P.tapMaxDist ? 'SWIPE' : 'NONE');
}

// フリックの向き: 癖のずれを引いて、一番近い上下左右を選ぶ。返り値は長さが同じで、選んだ向きにまっすぐなベクトル
const angleDiff = (a, b) => ((a - b + 540) % 360) - 180;
function flickDirection(dx, dy, P) {
  const a = Math.atan2(dy, dx) * 180 / Math.PI;
  let best = null, bestD = Infinity;
  for (const [k, base] of FLICK_DIRS) {
    const d = Math.abs(angleDiff(a, base + P['dir' + k]));
    if (d < bestD) { bestD = d; best = k; }
  }
  return best;
}
function correctFlickVector(dx, dy, P) {
  if (!P.dirR && !P.dirL && !P.dirU && !P.dirD) return { dx, dy };
  const len = Math.hypot(dx, dy), k = flickDirection(dx, dy, P);
  return k === 'R' ? { dx: len, dy: 0 } : k === 'L' ? { dx: -len, dy: 0 } : k === 'U' ? { dx: 0, dy: -len } : { dx: 0, dy: len };
}

// 見本: { kind: 'TAP'|'FLICK'|'SWIPE'|'HOLD', dir: 'R'|'L'|'U'|'D'|undefined, pts: [[t, x, y], …], end: 離した時刻 }（時刻は置いた瞬間から、位置は置いた所から）
function classifyGesture(s, P, stretch = 1) {
  const g = createGesture(P, s.pts[0][1], s.pts[0][2], 0);
  let t = 0;
  const run = (to) => { while (t + 16 < to) { t += 16; gestureTick(g, t); } };
  for (let i = 1; i < s.pts.length; i++) { const p = s.pts[i], pt = p[0] * stretch; run(pt); gestureMove(g, p[1], p[2], pt); }
  run(s.end * stretch);
  const type = gestureUp(g, s.end * stretch);
  return { type, dir: type === 'FLICK' ? flickDirection(g.x - g.x0, g.y - g.y0, P) : undefined };
}
function gestureMatches(s, P, stretch = 1) {
  const r = classifyGesture(s, P, stretch);
  return r.type === s.kind && (s.kind !== 'FLICK' || !s.dir || r.dir === s.dir);
}
function measureGesture(s) {
  let travel = 0, lastMove = 0, pause = 0, drift = 0;
  for (let i = 1; i < s.pts.length; i++) {
    const a = s.pts[i - 1], b = s.pts[i], d = Math.hypot(b[1] - a[1], b[2] - a[2]);
    travel += d; drift = Math.max(drift, Math.hypot(b[1] - s.pts[0][1], b[2] - s.pts[0][2]));
    if (d > 1.2) { if (travel > 8) pause = Math.max(pause, b[0] - lastMove); lastMove = b[0]; }
  }
  const e = s.pts[s.pts.length - 1], dx = e[1] - s.pts[0][1], dy = e[2] - s.pts[0][2], net = Math.hypot(dx, dy);
  if (travel > 8) pause = Math.max(pause, s.end - lastMove);
  return { dx, dy, net, travel, drift, ms: s.end, pause, straight: net / Math.max(1, travel) };
}

function learnFingerParams(samples) {
  const P = { ...FINGER_DEFAULTS }, D = FINGER_DEFAULTS, L = FINGER_LIMITS;
  const clamp = (k, v) => Math.min(L[k][1], Math.max(L[k][0], v));
  const of = (kind) => samples.filter((s) => s.kind === kind);
  const m = (list) => list.map(measureGesture);
  const taps = m(of('TAP')), flicks = m(of('FLICK'));
  const max = (l, f) => l.reduce((a, x) => Math.max(a, f(x)), 0), min = (l, f) => l.reduce((a, x) => Math.min(a, f(x)), Infinity);
  // タップとフリックの距離の境目
  if (taps.length) P.tapMaxDist = clamp('tapMaxDist', Math.max(D.tapMaxDist, max(taps, (x) => Math.max(x.net * 1.25 + 1, x.travel * 1.15 - 4))));
  if (flicks.length) P.flickMinDist = clamp('flickMinDist', Math.min(D.flickMinDist, min(flicks, (x) => x.net) * 0.75));
  if (P.flickMinDist < P.tapMaxDist + 2) {
    const mid = flicks.length && taps.length ? (max(taps, (x) => x.net) + min(flicks, (x) => x.net)) / 2 : (P.tapMaxDist + P.flickMinDist) / 2;
    P.tapMaxDist = clamp('tapMaxDist', Math.min(P.tapMaxDist, Math.max(mid - 1, P.flickMinDist - 2)));
    P.flickMinDist = clamp('flickMinDist', Math.max(P.flickMinDist, P.tapMaxDist + 2));
  }
  // 長押しは頼まない（標準のまま）。ゆっくり叩く人だけ、タップが長押しにならないように延ばす
  const needMs = max(taps, (x) => x.ms) * 1.4;
  if (needMs > D.holdMs) P.holdMs = clamp('holdMs', needMs);
  // フリックの途中・最後に指が止まる癖
  if (flicks.length) P.stopMs = clamp('stopMs', max(flicks, (x) => x.pause) * 1.25);
  P.flickPauseMs = Math.max(D.flickPauseMs, P.stopMs + 35);
  // 向きの癖: 向きごとの平均のずれ（小さいものは直さない）
  for (const [k, base] of FLICK_DIRS) {
    const list = m(samples.filter((s) => s.kind === 'FLICK' && s.dir === k));
    if (!list.length) continue;
    const off = list.reduce((a, x) => a + angleDiff(Math.atan2(x.dy, x.dx) * 180 / Math.PI, base), 0) / list.length;
    if (Math.abs(off) > 4) P['dir' + k] = Math.round(Math.min(L.dir[1], Math.max(L.dir[0], off)) * 10) / 10;
  }
  // フリックとスワイプの境目（時間・速さ・まっすぐさ）: 少し遅いフリック・少し速いスワイプも読める値を選ぶ。同じ点数なら標準に近い方
  const tests = [];
  for (const s of of('FLICK')) tests.push([s, 1, 2], [s, 1.15, 1]);
  for (const s of of('SWIPE')) tests.push([s, 1, 2], [s, 0.88, 1]);
  let best = null;
  const range = (lo, hi, step) => { const a = []; for (let v = lo; v <= hi + 1e-9; v += step) a.push(Math.round(v * 1000) / 1000); return a; };
  const msList = [D.flickMaxMs, ...range(L.flickMaxMs[0], L.flickMaxMs[1], 15)], spList = [D.flickMinSpeed, ...range(L.flickMinSpeed[0], L.flickMinSpeed[1], 0.03)];
  for (const flickStraight of [D.flickStraight, 0.84, 0.79, 0.7, 0.66]) for (const flickMaxMs of msList) for (const flickMinSpeed of spList) {
    const Q = { ...P, flickMaxMs, flickMinSpeed, flickStraight };
    let score = 0;
    for (const [s, k, w] of tests) if (gestureMatches(s, Q, k)) score += w;
    score -= 0.02 * (Math.abs(flickMaxMs - D.flickMaxMs) / 125 + Math.abs(flickMinSpeed - D.flickMinSpeed) / 0.18 + Math.abs(D.flickStraight - flickStraight) / 0.18);
    if (!best || score > best.score + 1e-9) best = { score, flickMaxMs, flickMinSpeed, flickStraight };
  }
  Object.assign(P, { flickMaxMs: best.flickMaxMs, flickMinSpeed: best.flickMinSpeed, flickStraight: best.flickStraight });
  for (const k of ['tapMaxDist', 'flickMinDist', 'holdMs', 'stopMs', 'flickPauseMs']) P[k] = Math.round(P[k] * 10) / 10;
  return sanitizeFingerParams(P);
}
