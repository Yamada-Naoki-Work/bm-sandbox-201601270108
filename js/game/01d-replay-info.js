// ============================================================================
// 01d-replay-info.js
// リプレイの視点「ドラマチック」の俯瞰（WIDE）に重ねる情報。追っている機体と、そのロックオン対象のメサイアの分を出す
//  - 表示の選択（端末に保存。bm.replayInfo.v2）: FULL＝武器＋射程円 / WEAPON＝武器だけ（00521 から既定）/ OFF＝なし
//    00521: 既定を変えたので保存の名前も v2 にした（以前の選択は引き継がず、全員が「武器だけ」から始める）
//  - 武器: 付いている全部を、鍵形のコネクターで引き出す。使っている武器は濃く、ほかは薄く（見た目は 15e-weapon-labels.js と同じ）
//  - 射程円: 使っている左右の武器の最大射程。最小射程があれば、内側に点線。色は武器の色。ロックオン対象の分は細い線
//  - 追っている機体の名前の下に、累積の戦闘時間と撃破数（23d-battle-totals.js）。この端末のプレイヤーだけ。AI には記録が無い
//  - 描画の直後、カメラを戻す前に描く（01b-replay.js の restoreReplayCameraAfterRender から）。ベンチマークでは出さない（計測の条件を変えないため）
// 主な定義: REPLAY_INFO_MODES, replayInfo, setReplayInfoMode, drawReplayInfo, getReplayFocusStats, noteBattleKill, noteBattleStep
// ============================================================================
'use strict';

const REPLAY_INFO_MODES = ['FULL', 'WEAPON', 'OFF'];
const REPLAY_INFO_KEY = 'bm.replayInfo.v2';
const REPLAY_INFO = {
  SCALE: [0.86, 0.74],             // 文字の大きさ（追っている機体・その相手）
  ACTIVE: 0.8, IDLE: 0.38,         // 濃さ（使っている武器・ほかの武器）
  OUT: 24, ROW: 12, FADE: 0.25     // 機体の端から文字まで（px）、文字どうしの間（px）、カットの始めに出る時間（秒）
};
const replayInfo = { mode: 'WEAPON', boxes: [[], []], circles: [], drawn: false };
try { const v = localStorage.getItem(REPLAY_INFO_KEY); if (REPLAY_INFO_MODES.includes(v)) replayInfo.mode = v; } catch (_) {}
function setReplayInfoMode(v) {
  replayInfo.mode = REPLAY_INFO_MODES.includes(v) ? v : 'WEAPON';
  try { localStorage.setItem(REPLAY_INFO_KEY, replayInfo.mode); } catch (_) {}
}

const replayInfoCanvas = document.getElementById('replayInfoCanvas'), ctxReplayInfo = replayInfoCanvas.getContext('2d');
const _riV = new THREE.Vector3(), _riW = new THREE.Vector3();
const isReplayInfoOn = () => isReplayCast() && director.view && director.kind === 'WIDE' && replayInfo.mode !== 'OFF';

function drawReplayInfo() {
  const I = replayInfo, on = isReplayInfoOn(), ctx = ctxReplayInfo;
  I.boxes[0].length = I.boxes[1].length = I.circles.length = 0;
  replayInfoCanvas.hidden = !on;
  if (!on) { for (const el of replayTagEls) el.style.removeProperty('--lift'); return; }
  const { w, h } = getViewportSize(), dpr = Math.min(window.devicePixelRatio || 1, 2), W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (replayInfoCanvas.width !== W || replayInfoCanvas.height !== H) { replayInfoCanvas.width = W; replayInfoCanvas.height = H; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const fade = Math.min(1, director.t / REPLAY_INFO.FADE);
  const units = [director.a, director.b].map((i) => {
    if (i === -2 || !isDirectorMessiah(i)) return null;
    const u = getDirectorUnit(i), m = i < 0 ? mech : u.mech, rig = i < 0 ? playerRig : u.rig;
    return (i < 0 ? !mech.isDestroyed : u.alive) && rig && rig.frame ? { m, weapons: getMountedWeapons(rig.frame, m) } : null;
  });
  if (I.mode === 'FULL') units.forEach((u, k) => { if (u) drawReplayRanges(ctx, u, k, w, h, fade); });
  units.forEach((u, k) => { if (u) drawReplayWeapons(ctx, u, k, w, h, fade); });
  // 枠に付く名前は、武器の名前より上へ（上のスコアには重ねない）
  units.forEach((u, k) => {
    const top = Math.min(...I.boxes[k].map((b) => b.y)), V = u && I.boxes[k].length ? getWeaponLabelBody(u.m, w, h) : null;
    replayTagEls[k].style.setProperty('--lift', `${V ? Math.max(30, Math.round(Math.min(V.my - top + 18, V.my - 66))) : 30}px`);
  });
}

// 使っている武器の射程円。左右が同じ武器なら1本
function drawReplayRanges(ctx, u, k, w, h, fade) {
  for (const key of new Set(u.weapons.filter((q) => q.active).map((q) => q.key))) {
    const W = WEAPONS[key];
    drawReplayCircle(ctx, u.m, W.maxRange, W.cssColor, k ? 1.2 : 2, false, w, h, fade);
    if (W.minRange > 0.5) drawReplayCircle(ctx, u.m, W.minRange, W.cssColor, k ? 1 : 1.5, true, w, h, fade);
    replayInfo.circles.push([k, key, W.maxRange]);
  }
}
function drawReplayCircle(ctx, m, radius, color, width, dashed, w, h, fade) {
  const n = 160, pt = (i) => { const a = i / n * Math.PI * 2; return new THREE.Vector3(m.pos.x + Math.cos(a) * radius, m.pos.y + 0.3, m.pos.z + Math.sin(a) * radius).applyMatrix4(camera.matrixWorldInverse); };
  const at = (v) => { _riV.copy(v).applyMatrix4(camera.projectionMatrix); return [(_riV.x + 1) / 2 * w, (1 - _riV.y) / 2 * h]; };
  const NEAR = -1;      // カメラの後ろへ回る所は、手前で切る
  ctx.save();
  ctx.beginPath();
  for (let i = 0, p = pt(0); i < n; i++) {
    const q = pt(i + 1);
    let a = p, b = q;
    p = q;
    if (a.z > NEAR && b.z > NEAR) continue;
    if (a.z > NEAR) a = _riW.copy(a).lerp(b, (NEAR - a.z) / (b.z - a.z)).clone();
    else if (b.z > NEAR) b = _riW.copy(b).lerp(a, (NEAR - b.z) / (a.z - b.z)).clone();
    ctx.moveTo(...at(a)); ctx.lineTo(...at(b));
  }
  ctx.globalAlpha = hudAlpha(0.8) * fade; ctx.lineCap = 'round';
  if (dashed) ctx.setLineDash([5, 6]);
  ctx.strokeStyle = bmRgba('slate-950', 0.6); ctx.lineWidth = width + 2; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  ctx.restore();
}

// 付いている武器の名前。機体の左右に縦に並べ、画面の中と操作の帯の上に収める
function drawReplayWeapons(ctx, u, k, w, h, fade) {
  const V = getWeaponLabelBody(u.m, w, h);
  if (!V || V.mx < 0 || V.mx > w || V.my < 0 || V.my > h) return;
  const S = REPLAY_INFO.SCALE[k], H = WEAPON_LABEL_H * S, rows = { '-1': [], 1: [] };
  for (const q of u.weapons) {
    const p = q.at.project(camera);
    if (p.z >= 1) continue;
    rows[q.side * V.face].push({ key: q.key, slot: q.slot, dir: q.side * V.face, back: q.slot === 'shoulder', active: q.active, tag: ` ${WEAPONS[q.key].maxRange}m`, ax: (p.x + 1) / 2 * w, ay: (1 - p.y) / 2 * h });
  }
  const bar = replay.mini ? 0 : replayEl('replayBar').offsetHeight, bottomLim = h - 24 - bar - (k ? 0 : 60);      // 追っている機体の名前の行の分もあける
  for (const dir of [-1, 1]) {
    const R = rows[dir];
    if (!R.length) continue;
    R.sort((a, b) => a.back - b.back || (a.slot < b.slot ? -1 : 1));      // 上から 背中・腕の上・腕の下
    const pitch = H + REPLAY_INFO.ROW, total = R.length * pitch, x = V.mx + dir * (V.body + REPLAY_INFO.OUT);
    let low = V.my + total / 2 - H - (k ? 0 : 6);      // いちばん下の行の高さ
    // もう一方の機体の名前と重なるときは、相手の分を上へ逃がす
    for (const r of R) measureWeaponLabel(ctx, r, x, S, w);
    if (k) for (const b of replayInfo.boxes[0]) if (R.some((r) => r.x0 < b.x + b.w + 4 && r.x0 + r.w > b.x - 4) && low + H > b.y - 4 && low - total < b.y + b.h) low = Math.min(low, b.y - 6 - H);
    low = Math.max(total + 8, Math.min(low, bottomLim - H));
    R.sort((a, b) => a.back - b.back || (a.slot > b.slot ? 0 : 1)).forEach((r, i) => {
      r.y = low - i * pitch;
      ctx.save();
      drawWeaponLabel(ctx, r, S, (r.active ? REPLAY_INFO.ACTIVE : REPLAY_INFO.IDLE) * Math.max(0.55, fade), replayInfo.boxes[k]);
      ctx.restore();
      replayInfo.boxes[k][replayInfo.boxes[k].length - 1].active = r.active;
    });
  }
}

// 追っている機体の累積。この端末のプレイヤーなら [戦闘時間, 撃破数]、AI なら null
function formatBattleTime(sec) { const s = Math.floor(sec); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
function getReplayFocusStats() {
  if (!isReplayInfoOn()) return '';
  const who = getDirectorName(director.a), of = (s) => (who ? `${who}　${s}` : s);      // 名前の札は枠に付くので、だれの戦績かを文字で添える
  return director.a < 0 ? of(tx('replay.totals', { time: formatBattleTime(battleTotals.time), kills: String(battleTotals.kills).replace(/\B(?=(\d{3})+$)/g, ',') })) : isDirectorMessiah(director.a) ? (enemies[director.a].netControlled ? who || '' : of(tx('replay.totals_ai'))) : '';      // 通信対戦の相手は人なので「AI」とは書かない（その人の累積はこの端末に無い）
}

// ---------------------------------------------------------------- 累積を数える
const isBattleCounted = () => !replay.on && !benchmark.on && !modelViewer.open && !fingerTune.active && !fireLesson.active && !controlTest.active;
function noteBattleKill(enemy) { if (!enemy.dummy && enemy.netSlot === undefined && isBattleCounted() && gameModeState.screen === 'PLAYING') addBattleKill(); }      // 11-combat.js から
function noteBattleStep(dt) {                                                                                                           // 固定ステップごと（17-main-loop.js から）
  if (vsMatch.on && vsMatch.winner < 0 && gameModeState.screen === 'PLAYING' && !mech.isDestroyed && !mech.dropLocked && isBattleCounted()) addBattleTime(dt);
}
