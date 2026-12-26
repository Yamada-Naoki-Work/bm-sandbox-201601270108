// ============================================================================
// js/game/15d-net-log.js — 対人VS（ローカル）の通信ログ（00220）
// ----------------------------------------------------------------------------
// ホストが「対戦開始」で「通信ログを記録する」を選ぶと、両方の端末が試合のあいだ行動のタイミングを ms 単位で記録する。
// 画面にはログを出さない。試合中に右上の「LOG」ボタンを押すと、過去 NET_LOG_WINDOW_MS（30秒）の
// 両方の端末のログを1つのテキストにしてクリップボードへコピーする（通信同期の調整に使う。Claude に貼ってもらう）。
// 試合が終わると記録を止め、終わりの30秒を残す。結果画面の「通信ログをコピー」から、次の試合を始めるまでコピーできる。
// 相手の端末のログは、記録中は NET_LOG_SEND_MS ごとに ctrl で送り合って手元に貯めておく
// （ボタンを押した瞬間にコピーできるように。iPhone は押した操作の中でしかコピーできない）。
// 時刻は各端末の performance.now()。ホストの時計にそろえた時刻は、参加側の時刻 + 参加側が測った時計のずれ（ホスト − 参加側）。
// 3 台以上の乱戦（15m-net-party.js）: 参加者は自分のログをホストだけに送り、全員分がそろうのはホストの端末（参加者の端末は自分の分だけ）。
// 台数ぶん増えて貼れない長さになるので、状態の送受信と、正常なフレームは1件ずつ書かず、1秒ごとにまとめる（NET_LOG_PARTY_CODES の f・G）。
// 主な定義: NET_LOG_WINDOW_MS, NET_LOG_SEND_MS, NET_LOG_CODES, netLog, netLogEv, netLogStart, netLogStop, netLogFinish, netLogFrame, netLogWho, buildNetLogText, copyNetLog
// ============================================================================
'use strict';

const NET_LOG_WINDOW_MS = 30000;   // コピーする長さ（過去 30 秒）
const NET_LOG_SEND_MS = 500;       // 相手へ自分のログを送る間隔
const NET_LOG_STORAGE_KEY = 'bm.netLog.v1';
// ログの種類（コピーしたテキストの先頭にも説明を入れる）
const NET_LOG_CODES = {
  F: 'frame: steps(固定ステップの回数) dtMs(前のフレームからの時間)',
  Q: 'command queued (自機の操作が積まれた): type [initial]',
  X: 'command executed (操作が実行された): who(S=自機/O=相手) type tick',
  T: 'sent: kind(cmd/aim/snap/shot/gren/ping/pong) seq|bytes',
  R: 'received: kind seq|-  [leadMs=相手が送ってから届くまで（時計のずれで換算）]',
  P: 'replayed opponent shot/grenade: kind weapon leadMs',
  D: 'damage applied: target(S/O) dmg armorAfter shieldAfter',
  K: 'destroyed: S/O',
  W: 'respawned: S/O',
  E: 'client own-position correction (同じステップの自分の位置との差): errM snap|blend / 00287: 速度の差 dvMps vel',
  S: 'host: tick mapping shift (00287: 処理落ちでステップ番号の対応がずれた): shiftTicks newOffset',
  I: 'client opponent extrapolation (補間する次のスナップショットがまだ無い): ms',
  Y: 'rtt/clock: rttMs clockOffsetMs(相手 − 自分)'
};

// 乱戦のログの種類。s<番号> は席（s0＝ホスト）
const NET_LOG_PARTY_CODES = {
  f: '1 second summary of frames: frames maxDtMs steps',
  F: 'slow frame (25ms より長いフレームだけ): steps dtMs',
  G: '1 second summary of states received from a player: s<slot> n=届いた数(正常は約20) gap=届く間隔の最大ms lost=抜けた便の数 delay=補間の遅れms ex=先読みしたステップ数/最大ms',
  Q: NET_LOG_CODES.Q,
  X: 'command executed: S type tick',
  T: 'sent: kind [detail]',
  R: 'received: kind s<撃った・送った人の席> [detail]（参加者どうしはホストが中継）',
  P: 'replayed shot/grenade of another player: kind weapon s<slot> leadMs(見積もり)',
  D: 'damage applied to own mech: S dmg armorAfter shieldAfter',
  K: 'destroyed: S=自機 / s<slot>=ほかの人（その端末で見えた時刻）',
  W: 'respawned: S / s<slot>',
  V: 'host: kill scored: killer victim（killer -1=自滅など）',
  Y: 'rtt/clock: s<slot> rttMs clockOffsetMs(ホスト − 自分。参加者だけ)'
};
const NET_LOG_SLOW_FRAME_MS = 25;

const netLog = { on: false, own: [], peer: [], pending: [], peerInfo: null, lastSendMs: 0, ended: null, party: false, players: new Map(), sec: null };      // ended: 試合が終わったときの役割・時計・統計（結果画面からコピーするため）。party: 乱戦。players: 席 → { ev, off, rtt }（ホストだけ）。sec: 1秒のまとめ

// 記録（記録中だけ）。時刻は 0.1ms 単位
function netLogEv(code, ...data) {
  if (!netLog.on) return;
  const e = [Math.round(performance.now() * 10) / 10, code, ...data];
  netLog.own.push(e);
  netLog.pending.push(e);
}
// 機体が自機か相手か（相手＝対人VS の相手のライバル機）
function netLogWho(m) {
  if (m === mech) return 'S';
  if (netLog.party) return null;
  if (netMatch.rival && m === netMatch.rival.mech) return 'O';
  return null;
}

function netLogStart(party = false) {
  netLog.on = true;
  netLog.party = party;
  netLog.players.clear();
  netLog.sec = null;
  netLog.ended = null;
  netLog.own.length = 0; netLog.peer.length = 0; netLog.pending.length = 0;
  netLog.peerInfo = null;
  netLog.lastSendMs = performance.now();
  const b = document.getElementById('netLogCopyBtn');
  if (b) b.hidden = false;
}
function netLogStop() {
  netLog.on = false;
  netLog.pending.length = 0;
  const b = document.getElementById('netLogCopyBtn');
  if (b) b.hidden = true;
}

// 自分の分で、まだ送っていないものを相手へ
function netLogSend() {
  if (netLog.party) {      // 乱戦: 参加者 → ホスト。ホストは送らない
    if (!netParty.host) BMNet.sendCtrlTo(0, { t: 'logb', i: { off: netParty.clockOff, rtt: netR(netParty.rtt.get(0) || 0, 10) }, ev: netLog.pending });
    netLog.pending = [];
    return;
  }
  BMNet.sendCtrl({ t: 'logb', i: { role: netMatch.role, off: netMatch.clockOffsetMs, rtt: netR(netMatch.rttMs, 10) }, ev: netLog.pending });
  netLog.pending = [];
}
// 結果画面を開くとき（15k の openVsResult・15m の netPartyOpenResult）。記録していた対人VS なら、止めて残す（待っているあいだに古くなって消えないように）
function netLogFinish() {
  if (netLog.on && netLog.party && netParty.on) {
    netLogFlushSecond(performance.now());
    if (BMNet.isConnected()) netLogSend();
    netLogStop();
    netLog.ended = netLogPartyInfo();
  } else if (netLog.on && netMatch.active) {
    if (BMNet.isConnected()) netLogSend();      // 終わりの 0.5 秒ぶんも、相手の端末でそろうように
    const { role, clockOffsetMs, rttMs, interpDelayMs } = netMatch;
    netLogStop();
    netLog.ended = { role, clockOffsetMs, rttMs, interpDelayMs, stats: { ...netMatch.stats }, area: currentAreaKey };
  } else netLog.ended = null;
  const b = document.getElementById('vsNetLogBtn');
  b.hidden = !netLog.ended;
  b.textContent = tx(netLogResultKey());
}
const netLogResultKey = () => (netLog.party && netLog.ended && !netLog.ended.host ? 'net.log_result_btn_own' : 'net.log_result_btn');      // 乱戦の参加者は自分の分だけ

function netLogTrim(list, latest) {
  let i = 0;
  while (i < list.length && list[i][0] < latest - NET_LOG_WINDOW_MS) i++;
  if (i > 0) list.splice(0, i);
}

// 毎フレーム（17-main-loop.js の netFrame の後）: フレームの記録、相手へ送る、古いものを捨てる
function netLogFrame(now, steps, frameDtMs) {
  if (!netLog.on) return;
  const t = performance.now();
  if (netLog.party) netLogPartyFrame(t, steps, frameDtMs); else netLogEv('F', steps, Math.round(frameDtMs * 10) / 10);
  if (t - netLog.lastSendMs >= NET_LOG_SEND_MS && BMNet.isConnected()) {
    netLog.lastSendMs = t;
    netLogSend();
  }
  netLogTrim(netLog.own, t);
  if (netLog.peer.length) netLogTrim(netLog.peer, netLog.peer[netLog.peer.length - 1][0]);
  for (const q of netLog.players.values()) if (q.ev.length) netLogTrim(q.ev, q.ev[q.ev.length - 1][0]);
}

// ---------------------------------------------------------------- 乱戦
const netLogPartyInfo = () => ({ party: true, host: netParty.host, observe: netParty.observe, slot: netParty.slot, clockOff: netParty.clockOff, rtt: netParty.rtt.get(0) || 0, slots: netParty.players.map((q) => `s${q.slot}:${q.frame}`), area: currentAreaKey });
function netLogSecond() { return netLog.sec || (netLog.sec = { from: performance.now(), frames: 0, maxDt: 0, steps: 0, rx: new Map() }); }
function netLogPartyFrame(t, steps, dtMs) {
  const S = netLogSecond();
  S.frames++; S.steps += steps; S.maxDt = Math.max(S.maxDt, dtMs);
  if (dtMs > NET_LOG_SLOW_FRAME_MS) netLogEv('F', steps, netR(dtMs, 10));
  if (t - S.from >= 1000) netLogFlushSecond(t);
}
function netLogRx(slot) {
  const S = netLogSecond();
  if (!S.rx.has(slot)) S.rx.set(slot, { n: 0, gap: 0, lost: 0, ex: 0, exMax: 0 });
  return S.rx.get(slot);
}
// 状態が届いた（15m の netPartyReceiveState。U.seq を更新する前に呼ぶ）
function netLogPartyState(U, seq) {
  if (!netLog.on) return;
  const q = netLogRx(U.slot), t = performance.now();
  q.n++;
  if (U.logAt) q.gap = Math.max(q.gap, t - U.logAt);
  if (U.seq >= 0) q.lost += ((seq - U.seq) & 0xffff) - 1;
  U.logAt = t;
}
// 次の状態がまだ届かず、速度で先読みした（15b の netApplyInterpTo）
function netLogExtrapolate(e, ms) {
  if (!netLog.on) return;
  if (!netLog.party) { netLogEv('I', netR(ms, 10)); return; }
  const q = netLogRx(e.netSlot);
  q.ex++; q.exMax = Math.max(q.exMax, ms);
}
function netLogFlushSecond(t) {
  const S = netLog.sec;
  if (!S) return;
  netLogEv('f', S.frames, netR(S.maxDt, 10), S.steps);
  for (const U of netParty.units.values()) {      // 1つも届かなかった相手も n=0 で書く
    const q = S.rx.get(U.slot) || { n: 0, gap: 0, lost: 0, ex: 0, exMax: 0 };
    netLogEv('G', 's' + U.slot, 'n=' + q.n, 'gap=' + netR(q.gap, 10), 'lost=' + q.lost, 'delay=' + netR(U.delay, 10), `ex=${q.ex}/${netR(q.exMax, 10)}`);
  }
  netLog.sec = null;
  netLogSecond().from = t;
}
// 全員分を、ホストの時計にそろえて1本に並べる（参加者の端末では自分の分だけ）
function buildPartyLogText() {
  const M = netLog.ended || netLogPartyInfo(), rows = [];
  const add = (ev, slot, off) => { for (const e of ev) rows.push([e[0] + (off || 0), slot, e]); };
  add(netLog.own, M.slot, M.host ? 0 : M.clockOff);
  for (const [slot, q] of netLog.players) add(q.ev, slot, q.off);
  rows.sort((a, b) => a[0] - b[0]);
  const from = rows.length ? rows[rows.length - 1][0] - NET_LOG_WINDOW_MS : 0, list = rows.filter((r) => r[0] >= from), t0 = list.length ? list[0][0] : 0;      // 途中で抜けた人の古い分は外す
  const ver = (document.getElementById('buildVersionFooter') || {}).textContent || '', clock = (slot, off, rtt) => `s${slot}: hostMs = ms + ${Number.isFinite(off) ? netR(off, 10) : '?'} rtt=${rtt}`;
  const lines = [
    `BM NETLOG v2 party | ${ver} | copied ${new Date().toISOString()} by s${M.slot}${M.host ? ' (host, all players)' : ' (own events only)'}`,
    `area=${M.area} players=${M.slots.join(',')}${M.observe ? ' host=observer' : ''} stateHz=${NET_SNAPSHOT_HZ} window=${NET_LOG_WINDOW_MS / 1000}s`,
    'clock: ' + (M.host ? [...netLog.players].map(([s, q]) => clock(s, q.off, q.rtt)).join(' | ') : clock(M.slot, M.clockOff, netR(M.rtt, 10))),
    'codes: ' + Object.entries(NET_LOG_PARTY_CODES).map(([k, v]) => `${k}=${v}`).join(' / '),
    'columns: tHost(ms, 先頭からの経過) player code data...',
    '---'
  ];
  for (const [t, slot, e] of list) lines.push(`${(t - t0).toFixed(1)} s${slot} ${e.slice(1).join(' ').trim()}`);
  return lines.join('\n');
}

BMNet.on('ctrl', (m, from) => {
  if (m.t !== 'logb' || !(netLog.on || netLog.ended) || !Array.isArray(m.ev)) return;
  if (netLog.party) {
    if (BMNet.role !== 'host') return;
    const q = netLog.players.get(from) || { ev: [], off: null, rtt: '?' };
    netLog.players.set(from, q);
    if (m.i && Number.isFinite(m.i.off)) { q.off = m.i.off; q.rtt = m.i.rtt; }
    for (const e of m.ev) if (Array.isArray(e) && Number.isFinite(e[0])) q.ev.push(e);
    return;
  }
  netLog.peerInfo = m.i || null;
  for (const e of m.ev) netLog.peer.push(e);
});

// コピーするテキスト: 両方の端末のログを、ホストの時計にそろえた時刻で1本に並べる
function buildNetLogText() {
  if (netLog.party) return buildPartyLogText();
  const M = netLog.ended || netMatch;      // 試合のあとは、決着したときの値
  const myRole = M.role || '?';
  const peerRole = myRole === 'host' ? 'client' : 'host';
  // 参加側の時刻 → ホストの時刻: + 参加側が測った時計のずれ（ホスト − 参加側）
  let clientToHost = null;
  if (myRole === 'client') clientToHost = M.clockOffsetMs;
  else if (netLog.peerInfo && Number.isFinite(netLog.peerInfo.off)) clientToHost = netLog.peerInfo.off;
  else if (M.clockOffsetMs !== null) clientToHost = -M.clockOffsetMs;
  const toHost = (role, t) => (role === 'client' ? t + (clientToHost || 0) : t);
  const rows = [];
  const add = (list, role) => { for (const e of list) rows.push([toHost(role, e[0]), role === 'host' ? 'H' : 'C', e]); };
  add(netLog.own, myRole);
  add(netLog.peer, peerRole);
  rows.sort((a, b) => a[0] - b[0]);
  const t0 = rows.length ? rows[0][0] : 0;
  const ver = (document.getElementById('buildVersionFooter') || {}).textContent || '';
  const lines = [
    `BM NETLOG v1 | ${ver} | copied ${new Date().toISOString()} by ${myRole}`,
    `area=${M.area || currentAreaKey} snapHz=${NET_SNAPSHOT_HZ}(every ${NET_SNAP_EVERY_STEPS} steps) aimHz=${NET_AIM_HZ}(every ${NET_AIM_EVERY_STEPS} steps) interpDelayMs=${netR(M.interpDelayMs, 10)}(auto ${NET_INTERP_DELAY_MIN}-${NET_INTERP_DELAY_MAX}) tickOff=${M.remoteTickOff} simDt=${SIM_DT}`,
    `clock: hostMs = clientMs + ${clientToHost === null ? '?' : netR(clientToHost, 10)} | rtt(${myRole})=${netR(M.rttMs, 10)}ms rtt(${peerRole})=${netLog.peerInfo ? netLog.peerInfo.rtt : '?'}ms`,
    `events: H(host)=${rows.filter((r) => r[1] === 'H').length} C(client)=${rows.filter((r) => r[1] === 'C').length} | own stats ${JSON.stringify(M.stats)}`,
    'codes: ' + Object.entries(NET_LOG_CODES).map(([k, v]) => `${k}=${v}`).join(' / '),
    'columns: tHost(ms, 先頭からの経過) dev code data... (rawMs=その端末の時計)',
    '---'
  ];
  for (const [th, dev, e] of rows) lines.push(`${(th - t0).toFixed(1)} ${dev} ${e[1]} ${e.slice(2).join(' ')} raw=${e[0]}`);
  return lines.join('\n');
}

// 右上の「LOG」ボタン: その場でクリップボードへ（押した操作の中で書く）
// note: 結果の知らせ方（文, 成功したか）。省くと照準の上の帯に出す
function copyNetLog(note = (msg, ok) => showActionFeedback(msg, bmCss(ok ? 'emerald-400' : 'amber-400'), 4)) {
  const text = buildNetLogText();
  const n = netLog.party ? text.split('\n---\n')[1].split('\n').length : netLog.own.length + netLog.peer.length;
  const done = () => note(tx('net.log_copied', { n }), true);
  const fallback = () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    if (ok) done(); else note(tx('net.log_copy_fail'), false);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
  else fallback();
  return text;
}

(function wireNetLog() {
  const b = document.getElementById('netLogCopyBtn');
  if (b) b.addEventListener('click', (e) => { e.stopPropagation(); copyNetLog(); });
  // 結果画面のボタン。帯は結果画面に隠れるので、ボタンの文字で知らせる
  const v = document.getElementById('vsNetLogBtn');
  let timer = 0;
  v.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock(); MechAudio.playUiClick();
    copyNetLog((msg) => { v.textContent = msg; clearTimeout(timer); timer = setTimeout(() => { v.textContent = tx(netLogResultKey()); }, 3000); });
  });
})();
