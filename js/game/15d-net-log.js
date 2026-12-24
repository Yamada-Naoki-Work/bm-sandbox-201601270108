// ============================================================================
// js/game/15d-net-log.js — 対人VS（ローカル）の通信ログ（00220）
// ----------------------------------------------------------------------------
// ホストが「対戦開始」で「通信ログを記録する」を選ぶと、両方の端末が試合のあいだ行動のタイミングを ms 単位で記録する。
// 画面にはログを出さない。試合中に右上の「LOG」ボタンを押すと、過去 NET_LOG_WINDOW_MS（30秒）の
// 両方の端末のログを1つのテキストにしてクリップボードへコピーする（通信同期の調整に使う。Claude に貼ってもらう）。
// 相手の端末のログは、記録中は NET_LOG_SEND_MS ごとに ctrl で送り合って手元に貯めておく
// （ボタンを押した瞬間にコピーできるように。iPhone は押した操作の中でしかコピーできない）。
// 時刻は各端末の performance.now()。ホストの時計にそろえた時刻は、参加側の時刻 + 参加側が測った時計のずれ（ホスト − 参加側）。
// 主な定義: NET_LOG_WINDOW_MS, NET_LOG_SEND_MS, NET_LOG_CODES, netLog, netLogEv, netLogStart, netLogStop, netLogFrame, netLogWho, buildNetLogText, copyNetLog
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

const netLog = { on: false, own: [], peer: [], pending: [], peerInfo: null, lastSendMs: 0 };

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
  if (netMatch.rival && m === netMatch.rival.mech) return 'O';
  return null;
}

function netLogStart() {
  netLog.on = true;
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

function netLogTrim(list, latest) {
  let i = 0;
  while (i < list.length && list[i][0] < latest - NET_LOG_WINDOW_MS) i++;
  if (i > 0) list.splice(0, i);
}

// 毎フレーム（17-main-loop.js の netFrame の後）: フレームの記録、相手へ送る、古いものを捨てる
function netLogFrame(now, steps, frameDtMs) {
  if (!netLog.on) return;
  netLogEv('F', steps, Math.round(frameDtMs * 10) / 10);
  const t = performance.now();
  if (t - netLog.lastSendMs >= NET_LOG_SEND_MS && BMNet.isConnected()) {
    netLog.lastSendMs = t;
    BMNet.sendCtrl({ t: 'logb', i: { role: netMatch.role, off: netMatch.clockOffsetMs, rtt: netR(netMatch.rttMs, 10) }, ev: netLog.pending });
    netLog.pending = [];
  }
  netLogTrim(netLog.own, t);
  if (netLog.peer.length) netLogTrim(netLog.peer, netLog.peer[netLog.peer.length - 1][0]);
}

BMNet.on('ctrl', (m) => {
  if (m.t !== 'logb' || !netLog.on || !Array.isArray(m.ev)) return;
  netLog.peerInfo = m.i || null;
  for (const e of m.ev) netLog.peer.push(e);
});

// コピーするテキスト: 両方の端末のログを、ホストの時計にそろえた時刻で1本に並べる
function buildNetLogText() {
  const myRole = netMatch.role || '?';
  const peerRole = myRole === 'host' ? 'client' : 'host';
  // 参加側の時刻 → ホストの時刻: + 参加側が測った時計のずれ（ホスト − 参加側）
  let clientToHost = null;
  if (myRole === 'client') clientToHost = netMatch.clockOffsetMs;
  else if (netLog.peerInfo && Number.isFinite(netLog.peerInfo.off)) clientToHost = netLog.peerInfo.off;
  else if (netMatch.clockOffsetMs !== null) clientToHost = -netMatch.clockOffsetMs;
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
    `area=${currentAreaKey} snapHz=${NET_SNAPSHOT_HZ}(every ${NET_SNAP_EVERY_STEPS} steps) aimHz=${NET_AIM_HZ}(every ${NET_AIM_EVERY_STEPS} steps) interpDelayMs=${netR(netMatch.interpDelayMs, 10)}(auto ${NET_INTERP_DELAY_MIN}-${NET_INTERP_DELAY_MAX}) tickOff=${netMatch.remoteTickOff} simDt=${SIM_DT}`,
    `clock: hostMs = clientMs + ${clientToHost === null ? '?' : netR(clientToHost, 10)} | rtt(${myRole})=${netR(netMatch.rttMs, 10)}ms rtt(${peerRole})=${netLog.peerInfo ? netLog.peerInfo.rtt : '?'}ms`,
    `events: H(host)=${rows.filter((r) => r[1] === 'H').length} C(client)=${rows.filter((r) => r[1] === 'C').length} | own stats ${JSON.stringify(netMatch.stats)}`,
    'codes: ' + Object.entries(NET_LOG_CODES).map(([k, v]) => `${k}=${v}`).join(' / '),
    'columns: tHost(ms, 先頭からの経過) dev code data... (rawMs=その端末の時計)',
    '---'
  ];
  for (const [th, dev, e] of rows) lines.push(`${(th - t0).toFixed(1)} ${dev} ${e[1]} ${e.slice(2).join(' ')} raw=${e[0]}`);
  return lines.join('\n');
}

// 右上の「LOG」ボタン: その場でクリップボードへ（押した操作の中で書く）
function copyNetLog() {
  const text = buildNetLogText();
  const n = netLog.own.length + netLog.peer.length;
  const done = () => showActionFeedback(tx('net.log_copied', { n }), bmCss('emerald-400'), 4);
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
    if (ok) done(); else showActionFeedback(tx('net.log_copy_fail'), bmCss('amber-400'), 4);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
  else fallback();
  return text;
}

(function wireNetLog() {
  const b = document.getElementById('netLogCopyBtn');
  if (b) b.addEventListener('click', (e) => { e.stopPropagation(); copyNetLog(); });
})();
