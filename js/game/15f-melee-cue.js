// ============================================================================
// 15f-melee-cue.js
// 近接攻撃の合図: 操作している手の側（親指の近く）に出す丸。銃は自動で撃つが、近接はタップしないと出ないことを伝える
//  - ready: いま画面をタップすれば斬り込める（黄色で「TAP」）。連続技を受け付けているあいだも出す
//  - far: 射程の外（MELEE_CUE_FAR_M 以内）。あと何 m か。輪は近づくほど満ちる
//  - wait: 射程の中だが、まだ使えない（再装填中）。輪は使えるようになるまでの進み
//  - 黄色（yellow-300）は「タップすれば斬れる」だけに使う（照準の円・照準マーカー・機体からの線も同じ）。オレンジは「射程の外」
//  - 押すのは画面のどこでもよい（この丸はボタンではない。触っても下の画面へ通る）。初めの MELEE_CUE_HINT_TAPS 回だけ、そう書いた文を添える
// 位置・大きさ・ふだんの濃さ（far・wait）は 07b-hud-layout.js の mcue、見た目は css の .melee-cue
// 主な定義: meleeCue, getMeleeCueState, updateMeleeCue, noteMeleeCueTap
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const MELEE_CUE_FAR_M = 40;           // 射程の端からこの距離（m）まで近づいたら出す
const MELEE_CUE_HINT_TAPS = 3;        // 「画面のどこでもOK」を添える回数（近接攻撃を出した回数で数える）
const MELEE_CUE_KEY = 'bm.meleeCue.v1';
const MELEE_CUE_RING = 2 * Math.PI * 61;   // 輪の長さ（index.html の #meleeCueRing の半径 61）
const meleeCueEl = document.getElementById('meleeCue');
const meleeCueParts = Object.fromEntries(['Ring', 'Main', 'Sub', 'Hint'].map((k) => [k, document.getElementById('meleeCue' + k)]));
const meleeCue = { state: '', arm: null, taps: 0, change: { prev: NaN, hold: 0, k: 0 }, time: 0, shown: '' };
try { meleeCue.taps = Number(localStorage.getItem(MELEE_CUE_KEY)) || 0; } catch (_) {}

// プレイヤーのタップで近接攻撃が出た（11b-mech-commands.js の execTap）
function noteMeleeCueTap() {
  if (meleeCue.taps >= MELEE_CUE_HINT_TAPS) return;
  meleeCue.taps++;
  try { localStorage.setItem(MELEE_CUE_KEY, String(meleeCue.taps)); } catch (_) {}
}

// いま出す合図 { state, arm, key, k: 輪の割合, left: 射程までの残り（m）, combo }。出さないときは null
function getMeleeCueState(m = mech) {
  if (gameModeState.screen !== 'PLAYING' || m.isDestroyed || m.dropLocked || isMechBlown(m) || radialState.menuOpen) return null;
  if (isMeleeAttacking(m)) {
    if (m.melee.next || !canQueueMeleeCombo(m)) return null;
    const arm = getOtherArm(m.melee.arm);
    return { state: 'ready', arm, key: m.equippedArms[arm], k: 1, left: 0, combo: true };
  }
  if (isTapTakenByCover(m)) return null;      // カバーのタップ（乗り越え・張り付き）が優先。斬れないので出さない
  const ready = getReadyMeleeArm(m);
  if (ready) return { state: 'ready', arm: ready, key: m.equippedArms[ready], k: 1, left: 0, combo: false };
  const t = m.lock.lockedTarget;
  if (!t || !t.alive) return null;
  const dist = t.pos.distanceTo(m.pos);
  let best = null;
  for (const arm of ['LEFT', 'RIGHT']) {
    const key = m.equippedArms[arm], w = WEAPONS[key];
    if (!w || !w.isMelee) continue;
    const left = dist - w.maxRange, wait = getMeleeArmWait(m, arm);
    if (left > MELEE_CUE_FAR_M) continue;
    const q = left > 0
      ? { state: 'far', arm, key, k: 1 - left / MELEE_CUE_FAR_M, left, combo: false }
      : { state: 'wait', arm, key, k: THREE.MathUtils.clamp(1 - wait / (w.recoil + w.reloadTime), 0, 1), left: 0, combo: false };
    if (!best || q.left < best.left || (q.left === best.left && q.k > best.k)) best = q;
  }
  return best;
}

// 描画ごと（17-main-loop.js、HUDエディタでは 16d-hud-editor.js）
function updateMeleeCue() {
  const C = meleeCue, P = meleeCueParts, now = performance.now(), dt = Math.min(0.05, Math.max(0, (now - C.time) / 1000)), editing = hudEditor.open;
  C.time = now;
  const q = editing ? (isHudEditSample('mcue') ? { state: 'ready', arm: 'LEFT', key: 'BL', k: 1, left: 0, combo: false } : null) : getMeleeCueState();
  C.state = q ? q.state : '';
  C.arm = q ? q.arm : null;
  if (!q) { if (C.shown !== '') { C.shown = ''; meleeCueEl.className = 'melee-cue'; C.change.prev = NaN; } return; }
  const cls = `melee-cue on ${q.state} ${getHudHand('mcue', lastHandedSide) === 'LEFT' ? 'left' : 'right'}${layoutState.isLandscape ? ' landscape' : ''}`;
  if (C.shown !== cls) { C.shown = cls; meleeCueEl.className = cls; C.change.prev = NaN; }
  const set = (el, s) => { if (el.textContent !== s) el.textContent = s; };
  const act = q.key === 'PB' ? tx('hud.melee_pb') : tx('hud.melee_bl');
  set(P.Main, q.state === 'ready' ? tx('hud.melee_tap') : q.state === 'far' ? tx('hud.melee_left', { m: Math.max(1, Math.ceil(q.left)) }) : tx('hud.melee_wait'));
  set(P.Sub, q.state === 'ready' ? (q.combo ? tx('hud.melee_combo') : act) : tx(`wcat.${q.key.toLowerCase()}`));
  P.Hint.hidden = !(q.state === 'ready' && (editing || C.taps < MELEE_CUE_HINT_TAPS));
  P.Ring.style.strokeDashoffset = String(MELEE_CUE_RING * (1 - q.k));
  // 濃さ: ready は上限。ほかは、値が変わっているあいだだけ上限
  const k = updateHudChange(C.change, q.state === 'wait' ? 0 : q.left, 1, dt);
  meleeCueEl.style.opacity = String(hudAlpha(q.state === 'ready' ? HUD_ALPHA_MAX : hudChangeAlpha(k, hudIdleAlpha('mcue'))));
}
