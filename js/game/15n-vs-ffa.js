// ============================================================================
// 15n-vs-ffa.js
// 対AI戦の乱戦（00531）。AI を 2〜5 機にすると、対人VS の 3 台以上（15m-net-party.js）と同じルールで全員が全員と戦う。
// AI が 1 機なら、今までどおりの 1 対 1（15k-vs-match.js）。
//   ・AI はほかの AI も狙う（11e-rival.js の getRivalTarget: 少し前に撃ってきた相手、なければ近い相手）
//   ・AI の弾・榴弾・ATR の爆風は、撃った機体以外のほかの AI にも当たる（13-combat-update.js・11-combat.js から ffaFirstEnemyHit / ffaSplash）
//   ・だれの撃破かは、最後に当てたメサイア（2.5 秒以内。enemy.lastHit・playerLastHit）。自滅や車の爆発は、だれの得点にもならない
//   ・点の付け方・時間切れ・延長（同点の 1 位どうしの次の撃破）・帯と結果画面は 15m と同じ（表示の関数は 15m のものに vsFfa を渡す）
// 席: 自機 0、AI は 1〜（e.ffaKey）。計算は端末の中だけなので、リプレイにも残る（設定の vsAi）
// 主な定義: vsFfa, VS_AI_MAX, vsFfaBegin, vsFfaEnd, vsFfaNoteKill, vsFfaStep, ffaFirstEnemyHit, ffaSplash
// ============================================================================
'use strict';

const VS_AI_MAX = 5;
// 15m の表示の関数（netPartyRanking / netPartySyncVsView / netPartyOpenResult）が読む形にそろえてある
const vsFfa = { on: false, slot: 0, observe: false, host: true, len: 300, left: 0, overtime: false, winner: -1, feed: null, feedId: 0, seats: new Map(), players: [] };

// AI の数の選択（対AI戦の出撃前のウィンドウ。端末に保存）
const VS_AI_KEY = 'bm.vsAi.v1';
let vsAiPick = 1;
try { const n = Number(localStorage.getItem(VS_AI_KEY)); if (n >= 1 && n <= VS_AI_MAX) vsAiPick = n; } catch (_) {}
function getVsAiCount() { return vsAiPick; }
function renderVsAiCount() {
  document.querySelectorAll('[data-vs-ai]').forEach((b) => b.classList.toggle('selected', Number(b.dataset.vsAi) === vsAiPick));
  const note = document.getElementById('vsAiCountNote');
  if (note) note.textContent = tx(vsAiPick >= 2 ? 'vs.ai_count_ffa' : 'vs.ai_count_duel', { n: vsAiPick + 1 });
}
document.querySelectorAll('[data-vs-ai]').forEach((b) => b.addEventListener('click', () => {
  MechAudio.playUiClick();
  vsAiPick = Number(b.dataset.vsAi);
  try { localStorage.setItem(VS_AI_KEY, String(vsAiPick)); } catch (_) {}
  renderVsAiCount();
}));
renderVsAiCount();
document.addEventListener('bm-texts-changed', renderVsAiCount);

// 試合の始め（15k の beginVsMatch から。対AI戦で AI が 2 機以上のとき）
function vsFfaBegin(len) {
  const ais = enemies.filter((e) => e.ffaKey);
  Object.assign(vsFfa, { on: true, len, left: len, overtime: false, winner: -1, feed: null, feedId: 0,
    seats: new Map([[0, makePartySeat()], ...ais.map((e) => [e.ffaKey, makePartySeat()])]),
    players: ais.map((e) => ({ slot: e.ffaKey, get pilot() { return e.profile.pilot; } })) });
  netPartySyncVsView(vsFfa);
}
function vsFfaEnd() {
  if (!vsFfa.on) return;
  vsFfa.on = false;
  vsEl('vsBanner').classList.remove('multi');
  const box = vsEl('vsRest'); box.replaceChildren(); box.dataset.key = ''; vsEl('vsFeed').style.top = '';
  const meLabel = document.querySelector('#vsBanner .vs-side.me .vs-label'), foeLabel = document.querySelector('#vsBanner .vs-side.foe .vs-label');
  if (meLabel) meLabel.textContent = tx('vs.me');
  if (foeLabel) foeLabel.textContent = tx('vs.foe');
}
const ffaUnitKey = (u) => (u === playerAsTarget || u === 0 ? 0 : u && u.ffaKey ? u.ffaKey : -1);
const ffaAlive = (key) => (key === 0 ? !mech.isDestroyed : enemies.some((e) => e.ffaKey === key && e.alive));

// 撃破（15k の noteVsKill から）。victim: 撃破された AI（自機なら null）
function vsFfaNoteKill(victim) {
  const P = vsFfa, V = vsMatch;
  if (!V.on || P.winner >= 0 || V.resultOpen || modelViewer.open) return;
  let killer = -1, vkey = 0;
  if (victim) {
    vkey = victim.ffaKey;
    const h = victim.lastHit;
    if (h && simTime - h.t <= KILLER_HIT_MEMORY) killer = ffaUnitKey(h.by);
  } else if (playerLastHit && simTime - playerLastHit.t <= KILLER_HIT_MEMORY) killer = ffaUnitKey(playerLastHit.entity);
  const D = P.seats.get(vkey);
  if (!D) return;
  const K = killer >= 0 && killer !== vkey ? P.seats.get(killer) : null, stopped = D.streak, stop = K ? getVsStopBonus(stopped) : 0;
  D.streak = 0; D.deaths++;
  let run = 0;
  if (K) {
    if (ffaAlive(killer)) { K.streak++; K.best = Math.max(K.best, K.streak); run = getVsStreakBonus(K.streak); }
    K.kills++; K.streakPts += run; K.stopPts += stop; K.score += VS_KILL_POINTS + run + stop;
  }
  P.feed = { id: ++P.feedId, k: K ? killer : -1, v: vkey, run, streak: K ? K.streak : 0, stop, stopped };
  V.feedTimer = VS_FEED_SEC;
  if (P.overtime && K && ffaLeaders().includes(killer)) ffaDecide(killer);
  netPartySyncVsView(P);
}
function ffaLeaders() {
  let best = -Infinity;
  for (const q of vsFfa.seats.values()) best = Math.max(best, q.score);
  return [...vsFfa.seats].filter(([, q]) => q.score === best).map(([k]) => k);
}
function ffaDecide(key) {
  vsFfa.winner = key;
  vsMatch.winner = key === 0 ? 0 : 1;
  vsMatch.endTimer = VS_END_DELAY;
}
// 固定ステップごと（15k の stepVsMatch から）
function vsFfaStep(dt) {
  const V = vsMatch, P = vsFfa;
  if (!V.on || V.resultOpen || (replay.on && replay.ended)) return;
  if (V.feedTimer > 0 && (V.feedTimer -= dt) <= 0) P.feed = null;
  if (P.winner >= 0) { if ((V.endTimer -= dt) <= 0) openVsResult(); return; }
  P.left = Math.max(0, P.left - dt);
  if (P.left <= 0 && !P.overtime) {
    const top = ffaLeaders();
    if (top.length === 1) ffaDecide(top[0]); else P.overtime = true;
  }
  netPartySyncVsView(P);
}

// ---------------------------------------------------------------- 当たり（AI の攻撃がほかの AI に）
// AI の弾が、この刻みで最初に当たるほかの AI（撃った機体は除く）。{ e, t } か null
function ffaFirstEnemyHit(p, x0, y0, z0, x1, y1, z1, wallT) {
  const own = p.attack && p.attack.mech ? p.attack.mech.ownerUnit : null;
  let best = null, bestT = wallT;
  for (const e of enemies) {
    if (!e.alive || e === own || !e.ffaKey) continue;
    const c = getEnemyCoreCenter(e), r = segmentPointClosest(x0, y0, z0, x1, y1, z1, c.x, c.y, c.z), hr = getUnitHitRadius(e);
    if (r.distSq < hr * hr && r.t <= bestT) { bestT = r.t; best = e; }
  }
  return best ? { e: best, t: bestT } : null;
}
// AI の榴弾の爆風: 撃った機体以外のほかの AI（自機の分は呼び出し側で当てている）
function ffaSplash(at, radius, damage, impact, attack) {
  const own = attack && attack.mech ? attack.mech.ownerUnit : null;
  for (const e of enemies) {
    if (!e.alive || e === own || !e.ffaKey) continue;
    const d = Math.hypot(e.pos.x - at.x, e.pos.z - at.z);
    if (d > radius) continue;
    const falloff = 1.0 - 0.45 * THREE.MathUtils.clamp(d / radius, 0, 1), dir = new THREE.Vector3(e.pos.x - at.x, 0, e.pos.z - at.z);
    if (dir.lengthSq() > 1e-6) dir.normalize();
    damageEnemy(e, damage * falloff, getEnemyCoreCenter(e), bmHex('red-500'), impact * falloff, dir, 'blast', attack);
    applyBlastLift(e, impact * falloff);
  }
}
