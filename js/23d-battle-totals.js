// ============================================================================
// 23d-battle-totals.js
// この端末の累積（インストールしてから今まで）: 対戦の戦闘時間と、敵の撃破数。リプレイの俯瞰で、自機の名前と一緒に出す
//  - 戦闘時間: 対戦（対人VS・対AI戦）で、機体を操作できる時間だけ。撃破されてから操作できる高さに降りるまでと、決着のあとは数えない
//  - 撃破数: モードを問わない（テストモード・120秒モードも含む）。練習・操作テスト・ベンチマーク・リプレイの再生中は数えない
//  - 記録を始めたのは 2026-12-26 の版から。それより前の分は残っていない
//  - localStorage bm.battleTotals.v1 { v, since: 記録を始めた日, time: 秒, kills }。数えるきっかけは 01d-replay-info.js
// 主な定義: battleTotals, addBattleTime, addBattleKill, saveBattleTotals
// ============================================================================
'use strict';

const BATTLE_TOTALS_KEY = 'bm.battleTotals.v1', BATTLE_TOTALS_SAVE_SEC = 10;
const battleTotals = { v: 1, since: new Date().toISOString().slice(0, 10), time: 0, kills: 0 };
let battleTotalsUnsaved = 0;      // まだ保存していない秒
try {
  const s = JSON.parse(localStorage.getItem(BATTLE_TOTALS_KEY) || 'null');
  if (s && Number.isFinite(s.time) && s.time >= 0 && Number.isInteger(s.kills) && s.kills >= 0) Object.assign(battleTotals, { time: s.time, kills: s.kills, since: typeof s.since === 'string' ? s.since : battleTotals.since });
} catch (_) {}
function saveBattleTotals() {
  battleTotalsUnsaved = 0;
  try { localStorage.setItem(BATTLE_TOTALS_KEY, JSON.stringify(battleTotals)); } catch (_) {}
}
function addBattleTime(sec) {
  battleTotals.time += sec;
  if ((battleTotalsUnsaved += sec) >= BATTLE_TOTALS_SAVE_SEC) saveBattleTotals();
}
function addBattleKill() { battleTotals.kills++; saveBattleTotals(); }
for (const [t, ev] of [[window, 'pagehide'], [document, 'visibilitychange']]) t.addEventListener(ev, () => { if (battleTotalsUnsaved > 0) saveBattleTotals(); });
