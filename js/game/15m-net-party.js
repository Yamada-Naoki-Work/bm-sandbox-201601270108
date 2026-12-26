// ============================================================================
// 15m-net-party.js
// 対人VS（ローカル通信）の 3 台以上の対戦（乱戦）。00524 から。2 台の対戦は今までどおり 15b-net-match.js（ホストが正解を持つ方式）
//
// 方式（2 台の方式とは違う）
//   ・機体は、それを操作している端末が動かす（自分の機体の位置・HP・撃破はその端末が正解）。
//     どの端末でも「自分＝自機（mech）」「ほかの全員＝ライバル機（e.netSlot が相手の席。AI は止める）」
//   ・当たりは撃った側の端末が決める（自分の弾・刃・榴弾・爆風が、ほかの機体に当たったら 'phit' で持ち主へ送る）。
//     受け取った端末は、その攻撃を自分の機体に当てる（シールド・向きの倍率・吹き飛びは受けた側で計算）。
//     ほかの人の弾は、見た目だけ撃ち直す（自分に当たっても減らない。p.visualOnly / g.visualOnly）
//   ・環境の爆発（車・残骸）は、各端末が自分の機体にだけ当てる（相手の機体への当たりは送らない＝二重に減らない）。
//     送るのは netHitScope が立っているあいだの当たりだけ（自分の弾・榴弾・刃・シールドの破裂）
//   ・参加者どうしは直接つながっていないので、ホストが中継する（状態・射撃・当たり）
//   ・時間・スコア・決着はホストが決めて 'pvs' で配る。撃破されたら、撃破された端末がだれにやられたかを 'pkill' で知らせる
//
// 送るもの
//   状態（state・欠落OK）20Hz: [種類 0x50|試合番号, 席, 番号 u16, ステップ u32, ロックオンしている席, 機体 28 バイト]（37 バイト）
//   ctrl: pstart（開始）/ shot・gren（射撃。s＝撃った席）/ phit（当たり。to＝受ける席）/ pkill（撃破）/ pvs（スコア）/ pfx（衝突）/ pping・ppong / pleave
// 主な定義: netParty, netPartyReady, netPartyStartAsHost, netPartyBegin, netPartyAfterStep, netPartyFrame, netPartyHit, netPartyOwnDeath,
//          netPartyStepVs, netPartyOpenResult, netPartyLeave
// ============================================================================
'use strict';

const NET_P_STATE = 0x50;
const NET_P_STATE_HDR = 9;                 // 種類 1・席 1・番号 2・ステップ 4・ロックオン 1
const NET_P_STATE_BYTES = NET_P_STATE_HDR + NET_MECH_BYTES;
const NET_P_NO_LOCK = 255;
const NET_P_PING_MS = 1000;
let netHitScope = false;                   // 自分の攻撃の当たりを処理しているあいだ true（11-combat.js / 13-combat-update.js / 11b / 11g）

const netParty = {
  on: false, host: false, observe: false, slot: 0, round: 0, len: 300,
  players: [],                             // 試合に出ている全員（[{ slot, pilot, mech, emblem, color, frame, load }]。観戦のホストは入らない）
  units: new Map(),                        // 席 → { slot, e, interp, tb, tbBase, delay, seq }
  seq: 0, lastSendTick: -1e9, sentDead: null,
  rtt: new Map(), clockOff: null, lastPing: -1e9,          // 往復時間（ms。ホストは参加者ごと、参加側はホストとの分を席 0 に）。clockOff: ホストの時計 − 自分の時計（参加側。通信ログ用）
  seats: new Map(), left: 0, overtime: false, winner: -1, feed: null, syncTick: 0
};
function netPartyReady() { return true; }  // 3 台以上の対戦ができる版（20-net-link.js の対戦開始ボタン）
const makePartySeat = () => ({ score: 0, kills: 0, deaths: 0, streak: 0, best: 0, streakPts: 0, stopPts: 0 });

// ---------------------------------------------------------------- 始める
// ホストの「対戦開始」（参加が 2 人以上のとき。15b-net-match.js の netHostStartMatch から）
function netPartyStartAsHost() {
  if (BMNet.role !== 'host' || !BMNet.isConnected()) return;
  const roster = netGetRoster().map(netPartyClean);
  const observe = netLobby.observe && BMNet.guestCount() >= 2;      // 00525: ホストは戦わずに観戦（参加が 2 人以上のとき）
  const players = observe ? roster.filter((q) => q.slot !== 0) : roster;
  const msg = { t: 'pstart', seed: makeMatchSeed(), area: currentAreaKey, weather: cityWeather, len: vsLength, obs: observe, log: netLogRequested(), players };
  BMNet.sendCtrl(msg);
  netPartyBegin(msg, true);
}
// 顔ぶれの1人分を、送る形にそろえる
function netPartyClean(q) {
  return { slot: q.slot | 0, pilot: String(q.pilot || ''), mech: String(q.mech || ''), emblem: q.emblem, color: typeof q.color === 'string' ? q.color : '',
    frame: typeof q.frame === 'string' && Object.hasOwn(FRAME_BODIES, q.frame) ? q.frame : 'FRAME', load: q.load || null, sid: typeof q.sid === 'string' ? q.sid : '' };
}
// 出撃地点: 席の並び順で、アリーナの中心のまわりに等間隔（市街地などの円形マップはカタパルトが外周のどこかから撃ち出す）
function netPartySpawn(i, n) {
  const a = (i / Math.max(1, n)) * Math.PI * 2, r = Math.min(70, ARENA_HALF * 0.55);
  return { x: Math.sin(a) * r, z: Math.cos(a) * r };
}

function netPartyBegin(msg, isHost) {
  if (isLoadoutOpen()) { saveTestBattleOptions(); closeTestBattleOptions(); }   // 武装を選んでいる途中で始まったら、いまの選択で出る
  closeModelViewer();
  if (CITY_WEATHERS[msg.weather] && msg.weather !== cityWeather) { setCityWeather(msg.weather, false); if (typeof updateWeatherButtonsUI === 'function') updateWeatherButtonsUI(); }
  closeNetLobby(true);
  paramEditorSetSuspended(true);           // 全員 docs の表の値で
  leaveControlTest();
  const me = BMNet.mySlot, players = (Array.isArray(msg.players) ? msg.players : []).map(netPartyClean);
  for (const U of netParty.units.values()) netPartyDisposeUnit(U, false);
  Object.assign(netParty, { on: true, host: isHost, observe: isHost && msg.obs === true, slot: me, round: netParty.round + 1, len: VS_LENGTHS.includes(msg.len) ? msg.len : 300, players,
    units: new Map(), seq: 0, lastSendTick: -1e9, sentDead: null, clockOff: null, lastPing: -1e9, seats: new Map(players.map((q) => [q.slot, makePartySeat()])), overtime: false, winner: -1, feed: null, feedId: 0, syncTick: 0 });
  netParty.left = netParty.len;
  applyEnemyOptions(true, 'NO_RIVAL');
  if (BATTLE_AREAS[msg.area] && currentAreaKey !== msg.area) switchBattleArea(msg.area);
  const others = players.filter((q) => q.slot !== me);
  netRivalFrame = others[0] ? others[0].frame : null;
  startModeWithLoadout('DUEL', readPeerLoadout(others[0] && others[0].load), { seed: msg.seed >>> 0 });
  const first = enemies.find((u) => u.kind === 'RIVAL');
  others.forEach((q, i) => {
    let e = i === 0 ? first : null;
    if (!e) {
      netRivalFrame = q.frame;
      const sp = netPartySpawn(players.indexOf(q), players.length);
      e = createRivalUnit({ id: 100 + q.slot, spawn: sp });
      enemies.push(e);
    }
    netPartySetupUnit(e, q);
  });
  netRivalFrame = null;
  // 自分の機体: 並び順の出撃地点へ。観戦のホストは出さない（撃破された状態のまま隠し、当たらない・狙われない・再出撃しない）
  const mine = players.findIndex((q) => q.slot === me);
  if (mine >= 0) { const sp = netPartySpawn(mine, players.length); catapultLaunch(mech, sp.x, sp.z); }
  if (netParty.observe) netPartyPark();
  beginVsMatch(netParty.len, true);        // 時間と表示の枠は 15k-vs-match.js を使い、中身はここで決める
  netPartySyncVsView();
  if (msg.log === true) netLogStart(true); else netLogStop();   // 通信ログ（15d-net-log.js）
  if (netParty.observe) enterLiveCast(); else leaveLiveCast();      // 観戦はリプレイと同じ見せ方（01b-replay.js）
  showActionFeedback(tx('fb.net_start', { area: (BATTLE_AREAS[currentAreaKey] || {}).label || '' }), bmCss('emerald-400'));
}
function netPartyPark() {
  mech.isDestroyed = true; mech.respawnTimer = 1e9; mech.wreckTimer = 0; mech.hp = 0;
  mech.vel.set(0, 0, 0); mech.commands.length = 0;
  playerRig.root.visible = false;
  clearLockPreservingView(null, false);
}
function netPartySetupUnit(e, q) {
  e.netControlled = true;
  e.netSlot = q.slot;
  e.id = 100 + q.slot;
  e.mech.netMirror = false; e.mech.netPrevVis = 0; e.mech.netKickSerial = undefined;
  e.name = pilotDisplayName(q.pilot, 'pilot');
  e.profile = { pilot: e.name, mech: pilotDisplayName(q.mech, 'mech'), get emblem() { return netPeerEmblem(q); } };
  applyMechPaint(e.rig, 'peer' + q.slot, decodeMechPaint(q.color), RIVAL_PALETTE);
  const L = resolveTestLoadout(readPeerLoadout(q.load));
  Object.assign(e.mech.equippedArms, L.arms);
  e.mech.carry = L.carry;
  netParty.units.set(q.slot, { slot: q.slot, e, interp: [], tb: [], tbBase: null, delay: NET_INTERP_DELAY_MS, seq: -1 });
}
// 抜けた人の機体を片づける（試合のあいだ）。show: 抜けたことを知らせる
function netPartyDisposeUnit(U, show) {
  const e = U.e, i = enemies.indexOf(e);
  if (i >= 0) {
    if (lockSystem.lockedTarget === e) clearLockPreservingView(null, false);
    enemies.splice(i, 1);
    detachRivalMech(e);
    if (e.rig && e.rig.root.parent) e.rig.root.parent.remove(e.rig.root);
  }
  if (show) showActionFeedback(tx('net.party_left', { name: e.name }), bmCss('amber-400'), 3);
}
function netPartyDropSlot(slot) {
  const U = netParty.units.get(slot);
  if (!U) return;
  netPartyDisposeUnit(U, true);
  netParty.units.delete(slot);
  netParty.seats.delete(slot);
  netParty.players = netParty.players.filter((q) => q.slot !== slot);
  if (netParty.host && netParty.units.size === 0 && !netParty.observe) { netPartyEnd(tx('net.peer_left')); return; }      // 相手がいなくなった
  if (netParty.host) netPartySendVs();
}

// ---------------------------------------------------------------- 状態の送受信
const netPartyType = (t) => t | (netParty.round & 15);
// 自分の機体の状態（固定ステップ 3 回ごと。撃破・再出撃はすぐ）
function netPartyFrame(nowMs) {
  if (!BMNet.isConnected()) return;
  netPartyPing(nowMs);
  if (netParty.observe) return;
  const dead = mech.isDestroyed ? 1 : 0;
  if (simTick - netParty.lastSendTick < NET_SNAP_EVERY_STEPS && dead === netParty.sentDead) return;
  netParty.lastSendTick = simTick; netParty.sentDead = dead;
  const buf = new ArrayBuffer(NET_P_STATE_BYTES), v = new DataView(buf);
  v.setUint8(0, netPartyType(NET_P_STATE));
  v.setUint8(1, netParty.slot);
  v.setUint16(2, netParty.seq = (netParty.seq + 1) & 0xffff);
  v.setUint32(4, Math.max(0, simTick - 1) >>> 0);
  const t = lockSystem.lockedTarget;
  v.setUint8(8, t && t.netSlot !== undefined && t.alive ? t.netSlot : NET_P_NO_LOCK);
  netWriteMech(v, NET_P_STATE_HDR, mech, mech.hp, mech.isDestroyed ? NET_F_DESTROYED : 0);
  BMNet.sendState(buf);
}
function netPartyReceiveState(buf, from) {
  if (!netParty.on || buf.byteLength < NET_P_STATE_BYTES) return;
  const v = new DataView(buf);
  if (v.getUint8(0) !== netPartyType(NET_P_STATE)) return;
  const slot = v.getUint8(1);
  if (netParty.host && slot !== from) return;      // 参加者は自分の分しか送らない
  if (netParty.host) BMNet.sendState(buf, from);   // ほかの参加者へ中継
  if (slot === netParty.slot) return;
  const U = netParty.units.get(slot);
  if (!U) return;
  const seq = v.getUint16(2);
  if (!netSeqNewer(seq, U.seq)) return;
  netLogPartyState(U, seq);
  U.seq = seq;
  const tick = v.getUint32(4), lock = v.getUint8(8), s = netReadMech(v, NET_P_STATE_HDR);
  netPartyNoteTiming(U, tick, performance.now());
  netPartyApplyUnit(U, s, tick, lock);
}
// 届き方の揺れから補間の遅れを決める（2 台の方式と同じ考え方を、相手ごとに）
function netPartyNoteTiming(U, tick, nowMs) {
  const a = U.tb;
  a.push(nowMs - tick * SIM_DT * 1000);
  if (a.length > NET_JITTER_WINDOW) a.shift();
  let base = Infinity;
  for (let i = Math.max(0, a.length - NET_TIMEBASE_WINDOW); i < a.length; i++) base = Math.min(base, a[i]);
  U.tbBase = base;
  const late = a.map((x) => x - base).sort((p, q) => p - q), p98 = late[Math.min(late.length - 1, Math.floor(late.length * 0.98))];
  U.delay = Math.max(NET_INTERP_DELAY_MIN, Math.min(NET_INTERP_DELAY_MAX, 1000 / NET_SNAPSHOT_HZ + Math.max(10, p98) + 6));
}
function netPartyLockTarget(slot) {
  if (slot === NET_P_NO_LOCK) return null;
  if (slot === netParty.slot) return playerAsTarget.alive ? playerAsTarget : null;
  const U = netParty.units.get(slot);
  return U && U.e.alive ? U.e : null;
}
function netPartyApplyUnit(U, s, tick, lockSlot) {
  const e = U.e, m = e.mech;
  e.hp = s.hp;
  if (!s.destroyed) m.shield = s.shield * m.shieldMax;
  m.state = s.state; m.boostGauge = s.boost; m.overheated = s.overheated;
  netApplyArm(m, 'LEFT', s.left);
  netApplyArm(m, 'RIGHT', s.right);
  if (s.destroyed && e.alive) {
    e.hp = 0;
    netApplyFatalBlow(m, s);
    onEnemyHpDepleted(e);
    netLogEv('K', 's' + U.slot);
    e.respawnTimer = 1e9;                  // 再出撃は持ち主の合図（撃破の印が消えたとき）
  } else if (!s.destroyed && !e.alive) {
    if (e.respawnTimer > 0) netLogEv('W', 's' + U.slot);
    e.respawnTimer = 0;
    U.interp.length = 0;
  }
  const want = s.destroyed ? null : netPartyLockTarget(lockSlot), lock = m.lock;
  if (lock.lockedTarget !== want) { lock.lockedTarget = want; if (!want) { lock.left = createArmLockState(); lock.right = createArmLockState(); } }
  if (s.destroyed) return;
  U.interp.push({ tick, t: 0, x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, yaw: s.yaw, pitch: s.pitch, grounded: s.grounded, drop: s.drop,
    vis: s.vis, blow: s.blow, kickSerial: s.kickSerial, kick: s.kick, kickYaw: s.kickYaw, kickY: s.kickY });
  if (U.interp.length > 32) U.interp.splice(0, U.interp.length - 32);
}
// 固定ステップごと（17-main-loop.js から）: ほかの全員の機体を、届いた状態から補間して置く
function netPartyAfterStep() {
  const now = performance.now();
  if (netParty.observe) { mech.respawnTimer = 1e9; playerRig.root.visible = false; }      // 観戦のホストの機体は出さないまま
  for (const U of netParty.units.values()) {
    if (U.tbBase === null) continue;
    netApplyInterpTo(U.e, U.interp, now - U.delay - U.tbBase);
  }
}

// ---------------------------------------------------------------- 往復時間（射撃を先に進める時間に使う）
function netPartyPing(nowMs) {
  if (nowMs - netParty.lastPing < NET_P_PING_MS) return;
  netParty.lastPing = nowMs;
  BMNet.sendCtrl({ t: 'pping', ts: performance.now() });
}
function netPartyLead(from) {
  const one = (slot) => ((netParty.rtt.get(slot) || 40) / 2) / 1000;
  const sec = netParty.host ? one(from) : from === 0 ? one(0) : one(0) * 2;      // 参加者どうしはホストを経由する
  return Math.min(NET_LEAD_MAX, sec);
}

// ---------------------------------------------------------------- 射撃（見た目だけ撃ち直す）・当たり・撃破
function netPartySendCtrl(msg) {
  if (!netParty.on || !BMNet.isConnected()) return;
  BMNet.sendCtrl({ ...msg, s: netParty.slot });
  netLogEv('T', msg.t, netLogPartyDetail(msg));
}
// 通信ログに書く中身（15d-net-log.js）
const netLogPartyDetail = (m) => (m.t === 'shot' || m.t === 'gren' ? m.w : m.t === 'phit' ? `to=s${m.to} ${m.d} ${m.k}` : m.t === 'pkill' ? `by=${m.k}` : m.t === 'pvs' ? `left=${m.l}` : '');
function netPartyReplayShot(m) {
  const U = netParty.units.get(m.s), e = U && U.e;
  if (!e || !e.alive || !WEAPONS[m.w]) return;
  const lead = netPartyLead(m.s);
  netLogEv('P', m.t, m.w, 's' + m.s, netR(lead * 1000, 10));
  if (m.t === 'gren') {
    if (!Array.isArray(m.s0) || !Array.isArray(m.i)) return;
    spawnMechHostileGrenade(WEAPONS[m.w], null, e.mech, { start: new THREE.Vector3(m.s0[0], m.s0[1], m.s0[2]), impact: new THREE.Vector3(m.i[0], m.i[1], m.i[2]), lead, visual: true });
    e.mech.leftRecoil = Math.min(1.1, (WEAPONS[m.w].recoil || 0.65) * 1.15);
    return;
  }
  if (!Array.isArray(m.d) || !m.d.length || !Array.isArray(m.m)) return;
  fireArmShot(m.a === 0 ? 'LEFT' : 'RIGHT', WEAPONS[m.w], null, e.mech, {
    muzzle: new THREE.Vector3(m.m[0], m.m[1], m.m[2]), dirs: m.d.map((d) => new THREE.Vector3(d[0], d[1], d[2])), lead, visual: true
  });
}
// 自分の攻撃がほかの機体に当たった（11-combat.js の damageEnemy から）。HP は持ち主が減らすので、ここでは見た目だけ
function netPartyHit(enemy, dmg, hitPos, impactForce, impulseDir, kind) {
  if (!netHitScope || !(dmg > 0) || gameModeState.screen !== 'PLAYING') return;      // 車や残骸の爆発は、各端末が自分の機体にだけ当てる
  const d = impulseDir || new THREE.Vector3();
  const msg = { t: 'phit', to: enemy.netSlot, d: netR(dmg, 10), k: kind, f: netR(impactForce || 0, 10), x: netR(d.x, 1000), z: netR(d.z, 1000), r: netR(d.rise || 0, 1000), v: netR(d.volley || 0, 10) };
  if (netParty.host) { BMNet.sendCtrlTo(enemy.netSlot, { ...msg, s: netParty.slot }); netLogEv('T', 'phit', netLogPartyDetail(msg)); } else netPartySendCtrl(msg);
  enemy.hitFlash = 0.14;
  MechAudio.playHit(false);
  const hp = hitPos || getEnemyCoreCenter(enemy);
  spawnHitSparks(hp.x, hp.y, hp.z, d.x, d.y, d.z);
  addWorldLabel(hp, `-${Math.round(dmg)}`, bmCss('amber-400'), dmg >= 280 ? 1.25 : 1.0);
}
// 当たりを受けた（この端末の機体に）
function netPartyReceiveHit(m) {
  if (mech.isDestroyed || !(m.d > 0)) return;
  const U = netParty.units.get(m.s), dir = new THREE.Vector3(m.x || 0, 0, m.z || 0);
  dir.rise = m.r || 0; dir.volley = m.v || 0;
  const kind = ['bullet', 'melee', 'blast', 'crash'].includes(m.k) ? m.k : 'bullet';
  damagePlayer(m.d, U ? U.e.mech.pos.clone() : mech.pos.clone(), m.f || 0, dir, U ? { mech: U.e.mech, weapon: null } : null, kind);
  if (kind === 'blast') applyBlastLift(playerAsTarget, m.f || 0);
}
// この端末の機体が撃破された（15k-vs-match.js の noteVsKill から）。だれにやられたかをホストへ
function netPartyOwnDeath() {
  const h = playerLastHit && simTime - playerLastHit.t <= KILLER_HIT_MEMORY ? playerLastHit : null, by = h && h.entity && h.entity.netSlot !== undefined ? h.entity.netSlot : -1;
  if (netParty.host) netPartyScoreKill(netParty.slot, by); else netPartySendCtrl({ t: 'pkill', v: netParty.slot, k: by });
}

// ---------------------------------------------------------------- スコア（ホストが決める）
function netPartyAlive(slot) { if (slot === netParty.slot) return !mech.isDestroyed; const U = netParty.units.get(slot); return Boolean(U && U.e.alive); }
function netPartyScoreKill(victim, killer) {
  const P = netParty, D = P.seats.get(victim);
  if (!vsMatch.on || P.winner >= 0 || vsMatch.resultOpen || !D) return;
  netLogEv('V', killer, victim);
  const stopped = D.streak, stop = killer >= 0 && killer !== victim ? getVsStopBonus(stopped) : 0;
  D.streak = 0; D.deaths++;
  const K = killer >= 0 && killer !== victim ? P.seats.get(killer) : null;
  let run = 0;
  if (K) {
    if (netPartyAlive(killer)) { K.streak++; K.best = Math.max(K.best, K.streak); run = getVsStreakBonus(K.streak); }
    K.kills++; K.streakPts += run; K.stopPts += stop; K.score += VS_KILL_POINTS + run + stop;
  }
  P.feed = { id: (P.feedId || 0) + 1, k: K ? killer : -1, v: victim, run, streak: K ? K.streak : 0, stop, stopped };
  P.feedId = P.feed.id;
  if (K && killer === P.slot) noteMyPartyKill();
  vsMatch.feedTimer = VS_FEED_SEC;
  if (P.overtime && K && netPartyLeaders().includes(killer)) netPartyDecide(killer);
  else netPartySendVs();
  netPartySyncVsView();
}
function netPartyLeaders() {
  let best = -Infinity;
  for (const q of netParty.seats.values()) best = Math.max(best, q.score);
  return [...netParty.seats].filter(([, q]) => q.score === best).map(([s]) => s);
}
function netPartyDecide(slot) {
  netParty.winner = slot;
  vsMatch.winner = slot === netParty.slot ? 0 : 1;
  vsMatch.endTimer = VS_END_DELAY;
  netPartySendVs();
}
function netPartySendVs() {
  netParty.syncTick = 0;
  if (!netParty.host || !BMNet.isConnected()) return;
  const P = netParty;
  netLogEv('T', 'pvs', `left=${netR(P.left)}`);
  BMNet.sendCtrl({ t: 'pvs', s: [...P.seats].map(([slot, q]) => [slot, q.score, q.kills, q.deaths, q.streak, q.best, q.streakPts, q.stopPts]), l: netR(P.left), o: P.overtime, w: P.winner, ...(P.feed && vsMatch.feedTimer > VS_FEED_SEC - 0.2 && { f: P.feed }) });
}
function netPartyReceiveVs(m) {
  const P = netParty, int = (v) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
  if (!vsMatch.on || vsMatch.resultOpen || P.host || !Array.isArray(m.s)) return;
  for (const q of m.s) if (Array.isArray(q) && P.seats.has(q[0])) Object.assign(P.seats.get(q[0]), { score: int(q[1]), kills: int(q[2]), deaths: int(q[3]), streak: int(q[4]), best: int(q[5]), streakPts: int(q[6]), stopPts: int(q[7]) });
  const left = Math.max(0, (Number.isFinite(m.l) ? m.l : P.left) - netPartyLead(0));
  if (Math.abs(left - P.left) > 0.1) P.left = left;
  P.overtime = m.o === true;
  if (m.f && typeof m.f === 'object' && m.f.id !== P.feedId) {
    P.feedId = m.f.id;
    P.feed = { k: m.f.k | 0, v: m.f.v | 0, run: int(m.f.run), streak: int(m.f.streak), stop: int(m.f.stop), stopped: int(m.f.stopped) }; vsMatch.feedTimer = VS_FEED_SEC;
    if (P.feed.k === P.slot) noteMyPartyKill();
  }
  if (P.winner < 0 && Number.isInteger(m.w) && m.w >= 0) netPartyDecide(m.w);
  netPartySyncVsView();
}
// 固定ステップごと（15k-vs-match.js の stepVsMatch から。乱戦のときはこちらだけ）
function netPartyStepVs(dt) {
  const V = vsMatch, P = netParty;
  if (!V.on || V.resultOpen) return;
  if (V.feedTimer > 0 && (V.feedTimer -= dt) <= 0) P.feed = null;
  if (P.winner >= 0) { if ((V.endTimer -= dt) <= 0) openVsResult(); return; }
  P.left = Math.max(0, P.left - dt);
  if (P.host) {
    if (P.left <= 0 && !P.overtime) {
      const top = netPartyLeaders();
      if (top.length === 1) netPartyDecide(top[0]); else { P.overtime = true; netPartySendVs(); }
    }
    if (++P.syncTick >= VS_SYNC_STEPS) netPartySendVs();
  }
  netPartySyncVsView();
}
// 累積の撃破数（01d-replay-info.js）: ほかの機体の撃破は、だれが倒したかがホストから届いてから数える
function noteMyPartyKill() { if (isBattleCounted() && gameModeState.screen === 'PLAYING') addBattleKill(); noteIdolEvent('kill'); }
// 席ごとの順位（同点は同じ順位）
// P: 15m の netParty か、対AI戦の乱戦の vsFfa（15n-vs-ffa.js）。表示の関数はどちらにも使う
function netPartyRanking(P = netParty) {
  const list = [...P.seats].map(([slot, q]) => ({ slot, q })).sort((a, b) => b.q.score - a.q.score || b.q.kills - a.q.kills || a.q.deaths - b.q.deaths || a.slot - b.slot);
  list.forEach((r, i) => { r.rank = i > 0 && list[i - 1].q.score === r.q.score ? list[i - 1].rank : i + 1; });
  return list;
}
function netPartyName(slot, P = netParty) {
  if (slot === P.slot) return pilotDisplayName(getPilotProfile().pilot, 'pilot');
  const q = P.players.find((p) => p.slot === slot);
  return q ? pilotDisplayName(q.pilot, 'pilot') : '?';
}
// 上の帯（15k-vs-match.js の表示）に、自分と、自分以外でいちばん点の高い人を出す
function netPartySyncVsView(P = netParty) {
  const V = vsMatch, rank = netPartyRanking(P);
  const meRow = P.observe ? rank[0] : rank.find((r) => r.slot === P.slot), top = rank.find((r) => r !== meRow);      // 観戦: 1位と2位
  V.left = P.left; V.overtime = P.overtime;
  V.seats = [meRow ? { ...meRow.q } : makeVsSeat(), top ? { ...top.q } : makeVsSeat()];
  const f = P.feed;
  V.feed = !f ? null : f.k === P.slot ? { seat: 0, streak: f.run ? f.streak : 0, run: f.run, stopped: f.stopped, stop: f.stop } : f.v === P.slot && f.k >= 0 ? { seat: 1, streak: 0, run: 0, stopped: 0, stop: 0 } : null;
  const meLabel = document.querySelector('#vsBanner .vs-side.me .vs-label'), foeLabel = document.querySelector('#vsBanner .vs-side.foe .vs-label');
  if (meLabel) meLabel.textContent = P.observe && meRow ? tx('vs.party_top', { name: netPartyName(meRow.slot, P) }) : meRow ? tx('vs.party_me', { n: meRow.rank }) : tx('vs.me');
  if (foeLabel) foeLabel.textContent = top ? tx('vs.party_top', { name: netPartyName(top.slot, P) }) : tx('vs.foe');
  // 00534: 観戦・リプレイ（3 人以上が戦うとき）は、帯に入らない残りの全員の順位・名前・点を帯の下に並べる（最大 4 行）。
  // 帯の左右は名前が長くても時間に重ならないよう、名前を省略して幅を広げる（css の .vs-banner.multi）
  vsEl('vsBanner').classList.toggle('multi', rank.length > 2);
  const rest = P.observe || isReplayCast() ? rank.filter((r) => r !== meRow && r !== top).map((r) => [String(r.rank), netPartyName(r.slot, P), String(r.q.score), r.slot === P.slot && !P.observe ? 'me' : '']) : [], box = vsEl('vsRest'), key = rest.map((r) => r.join(',')).join('|');
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.replaceChildren(...rest.map(([n, name, score, me]) => {
      const row = document.createElement('div');
      row.className = 'vs-rest-row' + (me ? ' me' : '');
      row.append(...[tx('vs.party_rank', { n }), name, score].map((t) => Object.assign(document.createElement('span'), { textContent: t })));
      return row;
    }));
    vsEl('vsFeed').style.top = rest.length ? `calc(100% + ${19 + rest.length * 16 + 4}px)` : '';      // 撃破の知らせは並びの下へ
  }
  if (V.on && !V.resultOpen) syncVsHud();
}

// 結果画面（15k-vs-match.js の openVsResult から）
function netPartyOpenResult(P = netParty) {
  const V = vsMatch, rank = netPartyRanking(P), meRow = rank.find((r) => r.slot === P.slot), top = rank.find((r) => r.slot !== P.slot);
  leaveLiveCast();
  V.resultOpen = true;
  gameModeState.screen = 'RESULT';
  cancelActiveInput(); cancelRadialSwapSession(); clearAllProjectiles(); clearAllGrenades(); clearLockPreservingView(null, false);
  syncVsHud();
  vsEl('vsResultTag').textContent = tx(P.overtime ? 'vs.result_tag_ot' : 'vs.result_tag', { min: P.len / 60 });
  const head = vsEl('vsResultHead'), won = meRow && meRow.rank === 1;
  head.textContent = meRow ? (won ? tx('vs.win') : tx('vs.party_rank', { n: meRow.rank })) : tx('vs.party_watch');
  head.classList.toggle('lose', !won);
  const [a, b] = meRow ? [meRow, top] : [rank[0], rank[1]];      // 観戦: 1位と2位
  vsEl('vsResultMeName').textContent = a ? netPartyName(a.slot, P) : '-';
  vsEl('vsResultFoeName').textContent = b ? netPartyName(b.slot, P) : tx('vs.foe');
  vsEl('vsResultMe').textContent = a ? a.q.score : '-';
  vsEl('vsResultFoe').textContent = b ? b.q.score : '-';
  // 全員の順位: 順位と名前・点・撃破／被撃破
  vsEl('vsResultRows').replaceChildren(...rank.map((r) => {
    const tr = document.createElement('tr');
    if (r.slot === P.slot) tr.className = 'me';
    tr.append(...[tx('vs.party_row', { n: r.rank, name: netPartyName(r.slot, P) }), String(r.q.score), tx('vs.party_kd', { k: r.q.kills, d: r.q.deaths })].map((text) => Object.assign(document.createElement('td'), { textContent: text })));
    return tr;
  }));
  const coin = getVsCoins(P.len, meRow ? meRow.q : makeVsSeat());
  vsEl('vsResultCoins').textContent = meRow ? tx('vs.coins', { n: coin.base + coin.bonus, base: coin.base, bonus: coin.bonus }) : '';
  vsEl('vsRematchBtn').hidden = vsEl('vsResultLen').hidden = !P.host;
  vsEl('vsResultLoadoutBtn').hidden = P.observe;
  vsEl('vsResultWait').textContent = tx('vs.wait_rematch');
  vsEl('vsResultWait').hidden = P.host;
  netLogFinish();      // 通信ログを記録していたら、コピーのボタンを出す（15d-net-log.js）
  renderVsLength();
  vsEl('vsResultOverlay').classList.add('open');
}

// ---------------------------------------------------------------- 終わる
// メインメニューへ戻るとき（15b-net-match.js の netOnOpenMainMenu から）
function netPartyLeave() {
  if (!netParty.on) return;
  netPartyClear();
  BMNet.sendCtrl({ t: 'pleave' });
  setTimeout(() => BMNet.close(), 300);
}
function netPartyEnd(message) {
  if (!netParty.on) return;
  netPartyClear();
  BMNet.close();
  syncReplayButtons();
  if (vsOnPeerLeft(message)) return;
  openMainMenu();
  showActionFeedback(message, bmCss('amber-400'), 4);
}
function netPartyClear() {
  netParty.on = false;
  vsEl('vsBanner').classList.remove('multi');
  const restBox = vsEl('vsRest'); restBox.replaceChildren(); restBox.dataset.key = ''; vsEl('vsFeed').style.top = '';
  netLogStop();
  vsEl('vsRest').replaceChildren(); vsEl('vsRest').dataset.key = '';
  leaveLiveCast();
  playerRig.root.visible = true;
  paramEditorSetSuspended(false);
  const meLabel = document.querySelector('#vsBanner .vs-side.me .vs-label'), foeLabel = document.querySelector('#vsBanner .vs-side.foe .vs-label');
  if (meLabel) meLabel.textContent = tx('vs.me');
  if (foeLabel) foeLabel.textContent = tx('vs.foe');
}

// ---------------------------------------------------------------- 受信
BMNet.on('ctrl', (m, from) => {
  if (m.t === 'pstart' && BMNet.role === 'client') { netPartyBegin(m, false); return; }
  if (m.t === 'loadout' && BMNet.role === 'host') {      // 参加者ごとの武装（2 人目からも。開始の合図の顔ぶれに入れる）
    const p = BMNet.peerAt(from);
    if (p && p.profile) { p.profile.load = m.load; netSendRoster(); }
    return;
  }
  if (!netParty.on) return;
  if (m.t === 'pping') { BMNet.sendCtrlTo(from, { t: 'ppong', ts: m.ts, rt: performance.now() }); return; }
  if (m.t === 'ppong' && Number.isFinite(m.ts)) {
    const now = performance.now(), r = Math.max(0, now - m.ts), o = netParty.rtt.get(from);
    netParty.rtt.set(from, o ? o * 0.8 + r * 0.2 : r);
    if (!netParty.host && Number.isFinite(m.rt)) { const off = m.rt - (m.ts + now) / 2; netParty.clockOff = netParty.clockOff === null ? off : netParty.clockOff * 0.8 + off * 0.2; }
    netLogEv('Y', 's' + from, netR(r, 10), netParty.clockOff === null ? '-' : netR(netParty.clockOff, 10));
    return;
  }
  if (netParty.host && Number.isInteger(m.s) && m.s !== from) return;      // ほかの人になりすました便は捨てる
  if (netLog.on && m.t !== 'logb') netLogEv('R', m.t, 's' + (Number.isInteger(m.s) ? m.s : from), netLogPartyDetail(m));
  if (m.t === 'shot' || m.t === 'gren' || m.t === 'pfx') {
    if (netParty.host) BMNet.sendCtrl(m, from);
    if (m.t === 'pfx') { if (Array.isArray(m.p)) spawnCrashEffect(new THREE.Vector3(m.p[0], m.p[1], m.p[2]), m.n[0], m.n[1], m.sp); }
    else netPartyReplayShot(m);
  } else if (m.t === 'phit') {
    if (m.to === netParty.slot) netPartyReceiveHit(m);
    else if (netParty.host) BMNet.sendCtrlTo(m.to, m);
  } else if (m.t === 'pkill' && netParty.host) netPartyScoreKill(m.v, m.k);
  else if (m.t === 'pvs') netPartyReceiveVs(m);
  else if (m.t === 'pleave') { if (netParty.host) { BMNet.sendCtrl({ t: 'pgone', g: from }, from); netPartyDropSlot(from); } else if (from === 0) netPartyEnd(tx('net.peer_left')); }
  else if (m.t === 'pgone' && !netParty.host) netPartyDropSlot(m.g);
});
BMNet.on('state', (buf, from) => { if (netParty.on) netPartyReceiveState(buf, from); });
BMNet.on('lost', (_, slot) => {
  if (!netParty.on) return;
  if (BMNet.role === 'host') { BMNet.sendCtrl({ t: 'pgone', g: slot }); netPartyDropSlot(slot); }
  else netPartyEnd(tx('net.lost'));
});
