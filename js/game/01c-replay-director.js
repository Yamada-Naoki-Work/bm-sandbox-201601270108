// ============================================================================
// 01c-replay-director.js
// リプレイの視点「ドラマチック」: ロボットアニメの戦闘カットのように、メサイア（自機・ライバル機）を順に追って自動でカットを替える
//  - WIDE : 追っている機体の後ろの上空から、そのロックオン対象までを見渡す俯瞰。手前の機体は大きく、相手は遠くても枠と名前で分かる。
//           位置関係を見せるカットで、接写のあとは必ずここへ戻る
//  - LOW  : 機体の足元から、斜めに傾けて見上げる接写。少しずつ寄る
//  - BACK : 機体の背中ごしに相手を見る、低い接写
//  - 撃破は記録に残してあるので（replay.rec.marks）、少し前から撃った側へ、当たる直前に撃たれた側へ切り替え、爆発まで見せる
//  - 2機を結ぶ線の同じ側にカメラを置き続け、画面の左右が入れ替わらないようにする
//  - 見た目だけ。計算用のカメラ・乱数（simRandom）には触れない。カットの長さは実時間（速さを変えても、せわしなくならない）
// 主な定義: REPLAY_CUT, director, noteReplayKill, resetReplayDirector, updateReplayDirector, getReplayDirectorView
// ============================================================================
'use strict';

const REPLAY_CUT = {
  OPEN: 4.5, WIDE: [3.0, 3.8], LOW: [1.7, 2.2], BACK: [1.9, 2.5],      // カットの長さ（秒）
  KILL_LEAD: 1.6, KILL_SWITCH: 0.25, KILL_HOLD: 2.7,                   // 撃破の何秒前から撃った側を映すか／撃たれた側へ替えるのは何秒前か／撃破のあと映す秒（爆発は2秒後）
  UNIT_KILL_HOLD: 1.0, UNIT_KILL_GAP: 6,                               // メサイア以外の撃破: 映す秒と、前の撃破のカットからあける秒
  FOLLOW: 0.07, LOOK: 0.05,                                            // カメラと見る点が機体を追う遅れ（秒）
  NEAR_HALF: [2.8, 3.9], NEAR_PUSH: 1.4,                               // 接写で収める機体の大きさ（中心から横・縦へ m。武器の張り出しも入れる）と、カットのあいだに寄る距離（m）
  FOV_WIDE: [44, 72], FOV_NEAR: 58, ROLL: 0.2,                         // 画角（度。俯瞰は2機の開きに合わせる）と、接写の傾き（rad）
  LOST: 0.15,                                                          // 俯瞰でどちらかがこの秒数はみ出したら（射出で飛んでくるときなど）、相手の側からの俯瞰へ切り返す
  OCCLUDED: 0.5                                                        // この秒数隠れ続けたら、カットを替える
};
// 機体の番号: -1 は自機、0 以上は enemies の並び。a: 追っている機体、b: その相手
const director = {
  on: false, kind: '', a: -1, b: -1, t: 0, dur: 0, seq: 0, focus: 0, side: 1, az: 0, off: 0, el: 0, dist: 0, roll: 0, fov: 50, shake: 0, hidden: 0, lost: 0,
  mark: null, markPos: 0, lastKill: -1e9, lastFoe: -1, pos: new THREE.Vector3(), look: new THREE.Vector3(), anchor: new THREE.Vector3(), view: null
};
const _rdA = new THREE.Vector3(), _rdB = new THREE.Vector3(), _rdP = new THREE.Vector3(), _rdL = new THREE.Vector3(), _rdT = new THREE.Vector3(), _rdL2 = new THREE.Vector3();

// 撃破を残す（11-combat.js から）。victim・killer は敵の並びの要素。自機は null
function noteReplayKill(victim, killer) {
  const R = replay.cur;
  if (R && !R.end) R.marks.push([simTick, victim ? enemies.indexOf(victim) : -1, killer ? enemies.indexOf(killer) : victim ? -1 : null]);
}
const getDirectorUnit = (i) => (i < 0 ? mech : enemies[i] || mech);
const isDirectorMessiah = (i) => i < 0 || Boolean(enemies[i] && enemies[i].mech);
function getDirectorCore(i, out) { const u = getDirectorUnit(i); return out.set(u.pos.x, u.pos.y + (i < 0 ? MESSIAH_CORE_Y : getUnitCoreY(u)), u.pos.z); }
// その機体のロックオン対象。自機がロックオンしていなければ、直前の相手 → いちばん近い敵
function getDirectorTarget(i) {
  if (i >= 0) {
    // ライバル機・対人VS の相手: ロックオンしている相手。観戦（自機がいない）では、ロックオンが無ければいちばん近い参加者
    const t = enemies[i] && enemies[i].mech ? enemies[i].mech.lock.lockedTarget : null, k = t ? enemies.indexOf(t) : -1;
    if (k >= 0 && k !== i) return k;
    if (!isLiveCast()) return -1;
    let best = null, dist = Infinity;
    enemies.forEach((e, j) => { const d = j !== i && e.mech && e.alive ? e.pos.distanceTo(enemies[i].pos) : Infinity; if (d < dist) { dist = d; best = j; } });
    return best;
  }
  const k = enemies.indexOf(lockSystem.lockedTarget), D = director;
  if (k >= 0) return (D.lastFoe = k);
  if (enemies[D.lastFoe] && enemies[D.lastFoe].alive) return D.lastFoe;
  let best = -1, dist = Infinity;
  enemies.forEach((e, j) => { const d = e.alive ? e.pos.distanceTo(mech.pos) : Infinity; if (d < dist) { dist = d; best = j; } });
  return best < 0 ? null : (D.lastFoe = best);
}

function resetReplayDirector() {
  Object.assign(director, { on: false, kind: '', t: 0, dur: 0, seq: 0, focus: 0, side: fxRandom() < 0.5 ? -1 : 1, mark: null, markPos: 0, lastKill: -1e9, lastFoe: -1, shake: 0, view: null });
}
// ---------------------------------------------------------------- 次のカットを決める
const pickCutSec = (r) => r[0] + (r[1] - r[0]) * fxRandom();
function cutReplayTo(kind, a, b, dur) {
  const D = director;
  Object.assign(D, { on: true, kind, a, b: b === null || b === undefined || b === a ? -2 : b, t: 0, dur, hidden: 0, lost: 0 });
  D.roll = kind === 'WIDE' ? 0 : REPLAY_CUT.ROLL * (0.6 + 0.4 * fxRandom()) * D.side;
  placeDirectorCut();
}
function nextReplayCut() {
  const D = director;
  if (!D.kind) { cutReplayTo('WIDE', -1, getDirectorTarget(-1), REPLAY_CUT.OPEN); return; }
  const players = isLiveCast() ? [] : [-1]; enemies.forEach((e, i) => { if (e.mech) players.push(i); });      // 観戦: 観ているホストの機体は追わない
  if (!players.length) return;
  // 1機につき: 俯瞰 → その機体の接写 → 相手の接写。終わったら次の機体へ
  const alive = (i) => i !== null && !(i < 0 ? mech.isDestroyed : !enemies[i] || !enemies[i].alive), step = D.seq % 3;
  let a = players[D.focus % players.length];
  if (!alive(a)) a = players.find(alive) ?? a;      // 再出撃を待っている機体は追わない
  let b = getDirectorTarget(a);
  if (!alive(b)) b = null;
  D.seq++;
  if (step === 2) D.focus++;
  if (step === 0 || !alive(a)) { cutReplayTo('WIDE', a, b, pickCutSec(REPLAY_CUT.WIDE)); return; }
  const [s, o] = step === 1 || !alive(b) ? [a, b] : [b, a], kind = fxRandom() < (step === 1 ? 0.45 : 0.25) && alive(o) ? 'BACK' : 'LOW';
  cutReplayTo(kind, s, o, pickCutSec(REPLAY_CUT[kind]));
}
// 撃破の前後。返り値: このフレームで切り替えたか
function directReplayKill() {
  if (!replay.on || !replay.rec || !replay.rec.marks) return false;      // 記録が無いとき（ベンチマーク）は、撃破の先読みをしない
  const D = director, C = REPLAY_CUT, marks = replay.rec.marks, at = (m) => (m[0] - simTick) / 60;
  if (D.mark) {
    const left = at(D.mark), [, victim, killer] = D.mark, big = isDirectorMessiah(victim);
    if (D.step === 0 && left <= C.KILL_SWITCH) { D.step = 1; if (big) cutReplayTo('LOW', victim, killer, Infinity); else cutReplayTo('WIDE', killer === null ? -1 : killer, victim, Infinity); return true; }
    if (D.step === 1 && left <= 0) { D.step = 2; D.shake = 1; }
    if (D.step === 2 && big && left <= -WRECK_EXPLODE_DELAY) { D.step = 3; D.shake = 1.6; }
    if (left > -(big ? C.KILL_HOLD : C.UNIT_KILL_HOLD)) return false;
    D.mark = null; D.lastKill = simTick / 60; D.dur = 0; D.seq = 0;      // 俯瞰に戻って、状況を見せる
  }
  while (D.markPos < marks.length && at(marks[D.markPos]) < C.KILL_SWITCH) D.markPos++;
  // 近い撃破が続くときは、メサイアの撃破を優先する
  const soon = marks.slice(D.markPos, D.markPos + 6).filter((m) => at(m) <= C.KILL_LEAD), m = soon.find((q) => isDirectorMessiah(q[1])) || soon[0];
  if (!m || (!isDirectorMessiah(m[1]) && simTick / 60 - D.lastKill < C.UNIT_KILL_GAP)) return false;
  D.mark = m; D.step = 0; D.markPos = marks.indexOf(m) + 1;
  const killer = m[2];
  cutReplayTo(killer === null ? 'WIDE' : 'BACK', killer === null ? m[1] : killer, killer === null ? null : m[1], Infinity);
  return true;
}

// ---------------------------------------------------------------- カメラを置く
const isDirectorBlocked = (p, q) => { const t = segmentFirstTerrainHitT(p.x, p.y, p.z, q.x, q.y, q.z); return t !== null && t < 0.93; };
// いまのカットの位置と見る点。az: 見る点から見たカメラの方角、u: カットの進み具合（0〜1）
function solveDirectorCamera(az, el, u, pos, look) {
  const D = director, A = getDirectorCore(D.a, _rdA), B = D.b === -2 ? null : getDirectorCore(D.b, _rdB);
  const { w, h } = getViewportSize(), aspect = w / h;
  if (D.kind === 'WIDE') {      // el: 高さの倍率（建物に隠れるときは上へ）
    const span = B ? Math.min(160, Math.hypot(B.x - A.x, B.z - A.z)) : 0, d = 13 + span * 0.05, a = az - D.side * (aspect < 1 ? 0.12 : 0.25) * u;
    pos.set(A.x + Math.sin(a) * d, A.y + (8 + span * 0.05) * el, A.z + Math.cos(a) * d);
    // 2機への向きの真ん中を見る。開きが大きいほど広い画角にする
    _rdT.copy(A).sub(pos).normalize(); look.copy(_rdT);
    if (B) { _rdL2.copy(B).sub(pos).normalize(); look.add(_rdL2); }
    look.normalize();
    const gap = B ? _rdT.angleTo(_rdL2) : 0;
    D.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(gap) + 24, ...REPLAY_CUT.FOV_WIDE);
    look.multiplyScalar(d + 4).add(pos);
  } else {
    const back = D.kind === 'BACK', tan = Math.tan(THREE.MathUtils.degToRad(REPLAY_CUT.FOV_NEAR / 2)), [hx, hy] = REPLAY_CUT.NEAR_HALF,
      d = Math.max(hx / (tan * aspect), hy / tan) * (back ? 1.08 : 1) + REPLAY_CUT.NEAR_PUSH * (1 - u),      // 寄りきったときに、機体全体が収まる距離
      foot = getDirectorUnit(D.a).pos.y, a = az + D.side * 0.12 * u;
    pos.set(A.x + Math.sin(a) * d, foot + (back ? 1.3 : 0.45), A.z + Math.cos(a) * d);
    look.set(A.x, A.y + (aspect > 1 ? -0.7 : back ? 0.4 : 0.2), A.z);      // 横画面は、下の操作の帯に足が隠れないように、機体を上へ寄せる
    if (back && B) {      // 相手の方へ寄せて、両方を入れる。横へは、手前の機体が画面から出ない分だけ
      _rdT.copy(B).sub(A);
      const n = _rdT.length(), side = Math.abs(Math.sin(a - Math.atan2(_rdT.x, _rdT.z))), room = Math.max(0, d * tan * aspect - hx * 0.85);
      if (n > 0.1) look.addScaledVector(_rdT, Math.min(6, n * 0.5, room / Math.max(0.1, side)) / n);
    }
  }
  pos.y = Math.max(pos.y, getVisibleGroundHeightAt(pos.x, pos.z) + 0.4);
}
// カットの始め: 線の同じ側で、機体が隠れない角度を選ぶ
function placeDirectorCut() {
  const D = director, A = getDirectorCore(D.a, _rdA), B = D.b === -2 ? null : getDirectorCore(D.b, _rdB), { w, h } = getViewportSize();
  const line = B && Math.hypot(B.x - A.x, B.z - A.z) > 0.5 ? Math.atan2(B.x - A.x, B.z - A.z) : getDirectorUnit(D.a).yaw + Math.PI || 0;      // 相手のいる方角
  // 俯瞰は、2機を縦に並べる（縦画面はほぼ真後ろ、横画面は少し横から）
  const az = D.kind === 'WIDE' ? (w > h ? [2.5, 2.75, 2.2] : [2.88, 2.96, 2.78]) : D.kind === 'BACK' ? [2.75, 2.9, 2.5] : [0.62, 0.95, 0.4, 1.3];
  const els = D.kind === 'WIDE' ? [1, 1.7, 2.6] : [0];
  let best = null;
  search: for (const el of els) for (const side of [D.side, -D.side]) for (const z of az) {
    const a = line + z * side;
    D.az = a; D.el = el;
    solveDirectorCamera(a, el, 0, _rdP, _rdL);
    const p = _rdP.clone(), l = _rdL.clone(), bad = (isDirectorBlocked(p, getDirectorCore(D.a, _rdA)) ? 2 : 0) + (B && D.kind !== 'LOW' && isDirectorBlocked(p, getDirectorCore(D.b, _rdB)) ? 1 : 0);
    if (!best || bad < best.bad) best = { bad, a, el, side, p, l };
    if (!bad) break search;
  }
  D.az = best.a; D.off = wrapAngle(best.a - line); D.el = best.el; D.roll *= best.side * D.side; D.side = best.side;
  D.pos.copy(best.p); D.look.copy(best.l); getDirectorCore(D.a, D.anchor);
}

// フレームごと（描画の前）。viewDt: 再生の速さを掛けた秒、frameDt: 実時間の秒。止めているあいだは、カットも止まる
function updateReplayDirector(viewDt, frameDt) {
  const D = director;
  // リプレイの視点「ドラマチック」か、ベンチマークの視点「ドラマチック」（16r-benchmark.js）のあいだだけ動く
  if (!(isReplayCast() && getReplayView() === 'DRAMA') && !(typeof isBenchDynamicView === 'function' && isBenchDynamicView())) { D.on = false; D.view = null; return; }
  const dt = viewDt > 0 ? frameDt : 0;
  D.t += dt;
  if (!D.on) { D.mark = null; D.markPos = 0; D.dur = 0; }      // ほかの視点から替えたとき
  if (!directReplayKill() && !D.mark && (!D.on || D.t >= D.dur)) nextReplayCut();
  const near = D.kind !== 'WIDE', u = fSmooth(Math.min(1, D.t / (Number.isFinite(D.dur) ? D.dur : 3)));
  if (!near && D.b !== -2) {      // 俯瞰: 2機の並びが変わったら、カメラも回り込んで両方を収め続ける
    const A = getDirectorCore(D.a, _rdA), B = getDirectorCore(D.b, _rdB);
    if (Math.hypot(B.x - A.x, B.z - A.z) > 3) D.az += THREE.MathUtils.clamp(wrapAngle(Math.atan2(B.x - A.x, B.z - A.z) + D.off - D.az) * (1 - Math.exp(-9 * viewDt)), -5 * viewDt, 5 * viewDt);
  }
  solveDirectorCamera(D.az, D.el, u, _rdP, _rdL);
  if (near) {      // 機体の動きに少しだけ遅れて付いていく。遅れすぎて画面から出ないように
    const kp = 1 - Math.exp(-viewDt / REPLAY_CUT.FOLLOW), kl = 1 - Math.exp(-viewDt / REPLAY_CUT.LOOK);
    if (D.pos.distanceTo(_rdP) > 12) { D.pos.copy(_rdP); D.look.copy(_rdL); }
    D.pos.lerp(_rdP, kp); D.look.lerp(_rdL, kl);
    _rdL.copy(D.pos).sub(_rdP); if (_rdL.length() > 2.5) D.pos.copy(_rdP).add(_rdL.setLength(2.5));
  } else if (D.pos.distanceTo(_rdP) > 25) { D.pos.copy(_rdP); D.look.copy(_rdL); }
  else { const k = 1 - Math.exp(-viewDt / 0.1); D.pos.lerp(_rdP, k); D.look.lerp(_rdL, k); }
  D.pos.y = Math.max(D.pos.y, getVisibleGroundHeightAt(D.pos.x, D.pos.z) + 0.4);
  D.hidden = isDirectorBlocked(D.pos, getDirectorCore(D.a, _rdA)) ? D.hidden + dt : 0;
  if (D.hidden > REPLAY_CUT.OCCLUDED) { D.hidden = 0; if (D.mark) placeDirectorCut(); else D.dur = 0; }
  if (!near && D.b !== -2 && !D.mark) {      // 画面に入っているか: 見る向きを基準にした左右の開きで調べる
    const { w, h } = getViewportSize(), T = Math.tan(THREE.MathUtils.degToRad(D.fov / 2)) * w / h, yaw = Math.atan2(D.look.x - D.pos.x, D.look.z - D.pos.z);
    const out = [getDirectorCore(D.a, _rdA), getDirectorCore(D.b, _rdB)].some((q) => Math.abs(wrapAngle(Math.atan2(q.x - D.pos.x, q.z - D.pos.z) - yaw)) > Math.atan(T));
    D.lost = out ? D.lost + dt : 0;
    if (D.lost > REPLAY_CUT.LOST && D.t > 0.5) { D.lost = 0; cutReplayTo('WIDE', D.b, D.a, Math.max(1.4, D.dur - D.t)); }
  }
  D.shake *= Math.exp(-viewDt * 5);
  const s = 0.004 + 0.03 * D.shake, q = D.t * (near ? 1 : 0.5) + D.seq * 7;      // 手持ちの揺れ
  D.view = {
    pos: D.pos, target: D.look, halfHeight: 1.6, fov: D.kind === 'WIDE' ? D.fov : REPLAY_CUT.FOV_NEAR,
    roll: D.roll * (D.kind === 'WIDE' ? 1 : 1 + 0.25 * u) + s * Math.sin(q * 5.3 + 20 * D.shake), yaw: s * Math.sin(q * 6.1), pitch: s * Math.sin(q * 7.7 + 1)
  };
}
function getReplayDirectorView() { return director.view; }
// 名前とエンブレム { pilot, mech, emblem }。メサイア以外は null
function getDirectorProfile(i) {
  if (i === -2 || !isDirectorMessiah(i)) return null;
  if (i >= 0) return enemies[i].profile || null;
  if (replay.on && replay.rec.own) return replay.rec.own;      // 記録したときの名前とエンブレム
  const p = getPilotProfile() || {};
  return { pilot: pilotDisplayName(p.pilot, 'pilot'), mech: pilotDisplayName(p.mech, 'mech'), emblem: p.emblem || 0 };
}
// 対戦の点。対戦でなければ空
function getDirectorScore(i) {
  if (!vsMatch.on || i === -2 || !isDirectorMessiah(i)) return '';
  const q = netParty.on ? netParty.seats.get(i < 0 ? netParty.slot : enemies[i].netSlot) : vsFfa.on ? vsFfa.seats.get(i < 0 ? 0 : enemies[i].ffaKey) : vsMatch.seats[i < 0 ? vsMySeat() : 1 - vsMySeat()];
  return q ? tx('replay.points', { n: q.score }) : '';
}
const getDirectorName = (i) => (getDirectorProfile(i) || {}).pilot || '';
// エンブレム・パイロット名・メサイア名の札（並びは、ロックオン中の敵の名前＝15 の drawEnemyMessiahInfo と同じ）。変わったときだけ書き換える
// score: その機体の点（対戦だけ。getDirectorScore）
function setReplayNamePlate(el, p, score = '') {
  const key = p ? JSON.stringify([p.pilot, p.mech, p.emblem, score]) : '';
  if (el.dataset.key === key) return false;
  el.dataset.key = key;
  el.replaceChildren();
  if (!p) return true;
  el.innerHTML = `<span class="replay-emblem">${pilotEmblemSvg(p.emblem)}</span><span class="replay-names"><i></i><b></b><em></em></span>`;
  el.querySelector('i').textContent = p.pilot; el.querySelector('b').textContent = p.mech; el.querySelector('em').textContent = score;
  return true;
}
// 俯瞰のカットで、2機の位置に枠と名前を出す（描画の直後、カメラを戻す前に呼ぶ）
const replayTagEls = [document.getElementById('replayTagA'), document.getElementById('replayTagB')], replayTagHalf = [0, 0];      // half: 札の幅の半分（px）
function syncReplayTags() {
  const D = director, on = isReplayCast() && D.view && D.kind === 'WIDE', { w, h } = getViewportSize();
  [D.a, D.b].forEach((i, k) => {
    const el = replayTagEls[k], u = i === -2 ? null : getDirectorUnit(i), show = Boolean(on && u && (i < 0 ? !mech.isDestroyed : u.alive));
    if (show) getDirectorCore(i, _rdL).project(camera);
    el.classList.toggle('on', show && _rdL.z < 1 && Math.abs(_rdL.x) < 1 && Math.abs(_rdL.y) < 1);
    if (!show) return;
    el.style.transform = `translate(${((_rdL.x + 1) / 2 * w).toFixed(1)}px, ${((1 - _rdL.y) / 2 * h).toFixed(1)}px)`;
    el.classList.toggle('foe', i >= 0);
    const plate = el.firstElementChild;
    if (setReplayNamePlate(plate, getDirectorProfile(i), getDirectorScore(i)) || !replayTagHalf[k]) replayTagHalf[k] = plate.offsetWidth / 2;
    const x = (_rdL.x + 1) / 2 * w, m = Math.min(replayTagHalf[k] + 6, w / 2);
    getDirectorCore(i, _rdP); _rdP.y += 2.6; _rdP.project(camera);      // 近い機体では、札を頭の上まで上げる
    el.style.setProperty('--body', `${Math.max(0, (_rdP.y - _rdL.y) / 2 * h + 20).toFixed(1)}px`);
    el.style.setProperty('--dx', `${(THREE.MathUtils.clamp(x, m, w - m) - x).toFixed(1)}px`);      // 画面の端では、札だけ内側へ寄せる
  });
}
// 接写で映している機体の名前（左下）。俯瞰では、2機とも枠に名前が付くので出さない。メサイア以外の敵の名前は画面に出さない
function getReplayDirectorLabel() {
  return director.view && director.kind !== 'WIDE' ? [...Object.values(getDirectorProfile(director.a) || {}), getDirectorScore(director.a)].join('/') : '';
}
