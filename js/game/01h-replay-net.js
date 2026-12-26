// ============================================================================
// 01h-replay-net.js
// 対人VS のリプレイ。ホストでも参加側でも、その端末で見えていた試合をそのまま再現する
//  - 相手から届いて試合を変えたもの（操作・向き・スナップショット・射撃・スコア・往復時間）を、当てた刻みと一緒に残す（種類 'N'）。
//    再生では、通信せずに同じ刻みへ入れ直す（15b-net-match.js の runNetInput）。自機の操作は、ほかのモードと同じ 'M'
//  - 参加側は、相手機を「ホストの時刻」で補間して映す。その時刻は端末の時計で決まるので、1刻みごとの進み（0.1ms 単位）を R.clk に残す
//  - パラメータエディタの差分は、試合と同じく外して計算する。相手の名前・エンブレム・機体カラーは config.net.peer
//  - 再生中は netMatch.active のまま replay.on。送信・切断の処理は、replay.on を見て止める
//  - 量の目安: 5分の試合で、ホスト 約0.7MB・参加側 約1.1MB（JSON の文字数）
// 主な定義: noteNetInput, noteNetClock, playNetInput, enterNetReplay, setupNetReplay, leaveNetReplay
// ============================================================================
'use strict';

const packReplayBytes = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unpackReplayBytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

// ---------------------------------------------------------------- 記録
const getNetRecord = () => (replay.cur && replay.cur.config.net && !replay.cur.end ? replay.cur : null);
function noteNetInput(v, buf) {
  const R = getNetRecord();
  if (R) R.ev.push([simTick, 'N', buf ? { b: v.b, d: packReplayBytes(buf) } : cloneReplayData(v)]);
}
function noteNetClock(d) { const R = getNetRecord(); if (R) R.clk[simTick] = d; }

// ---------------------------------------------------------------- 再生
function playNetInput(v) { runNetInput(v, v.d ? unpackReplayBytes(v.d) : undefined); }
// 試合を作る前: 通信の状態を、試合の始めと同じにする
function enterNetReplay(net) {
  paramEditorSetSuspended(true);
  resetNetMatchState(net.role);
  netRivalFrame = net.peer.frame;
}
// 試合を作ったあと
function setupNetReplay(net) {
  setupNetRival(net.role, net.peer);
  beginVsMatch(net.len, true);
}
function leaveNetReplay() {
  if (!netMatch.active) return;
  netMatch.active = false; netMatch.role = null; netMatch.rival = null;
  netRivalFrame = null;
  paramEditorSetSuspended(false);
}
