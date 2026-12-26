// ============================================================================
// 15k-reticle.js
// レティクル（2Dオーバーレイ。描画ごと）。出撃時の演出（15h-hud-boot.js）で組み上がった、かぎ括弧と目盛りがそのまま残る
//  - かぎ括弧＝ロックオン: ふだんは画面の中心に開いていて、捕まえているあいだ回りながら縮み、ロックオンすると目標を囲む（drawLockBrackets）
//  - 目盛り＝ふだんは上下左右の4本だけ。捕まえているあいだは輪になり、進んだ分だけ上から左右へ点く。輪の半径は実際に捕まえる範囲（RETICLE_RING_RADIUS_PX）
//    ロックオン中は左半分＝左の武器、右半分＝右の武器（drawAimMarker）: 照準合わせの進みで上から点き、撃てるようになると赤（近接武器は黄色）
//  - 射程外の武器の側は、目盛りがオレンジになって外へ離れ、△ で向きを示す（drawRangeOutTicks）
//  - 近接攻撃をタップで出せるときは、全体が黄色。色の決まり: 赤＝ロックオン、黄色＝タップすれば斬れる、オレンジ＝射程の外
//  - 線の太さは RETICLE_W にまとめてある（暗い縁は、どの線にも RETICLE_EDGE だけ足す）。細いままで見えるように、芯を明るい色（RETICLE_CORE）、まわりを本来の色の狭く強い光にし、その下に暗いにじみを敷く
// 主な定義: reticleView, drawReticle, drawLockBrackets, drawAimMarker, drawRangeOutTicks, addReticleTicks, addReticleBrackets, strokeReticle
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const RETICLE_W = { tick: 0.7, tickMelee: 1, bracket: 0.8, bracketLock: 1.1, bracketMelee: 1.4, cross: 0.7 };   // 線の太さ（px）
const RETICLE_EDGE = 1.2;             // 明るい背景でも見えるように、下に敷く暗い線をどれだけ太くするか（px）
const RETICLE_BRACKET = 34;           // かぎ括弧の、中心から角までの横と縦の距離（px）。ふだん
const RETICLE_BRACKET_LOCK = 22;      // 〃 ロックオン中
const RETICLE_CORNER = 13;            // かぎ括弧の一辺の長さ（px）
const RETICLE_TICK_LOCK = 36;         // ロックオン中の目盛りの内側の半径（px）
const RETICLE_TICKS = 24;             // 上から下までの、片側の目盛りの数（6本ごとに長い）
const RETICLE_TICK_GAP = 3;           // ロックオン中、上下で空ける本数（左右の武器に分ける）
const RETICLE_TICK_LEN = [6, 12];      // 目盛りの長さ（短い・長い。px）
const RETICLE_CORE = { 'red-500': 'red-400', 'sky-200': 'white', 'orange-400': 'orange-300', 'yellow-300': 'yellow-200' };   // 線の芯の色
const RETICLE_GLOW = 0.3;             // 光とにじみの広がり（HUD の光彩の広がりに対する割合。狭いほど線がはっきりする）
const RETICLE_ALPHA = 0.8;            // ふだんの濃さ
const RETICLE_DIM = 0.35;             // まだ点いていない目盛りの濃さ
const RETICLE_FOLLOW = 18;            // 大きさが変わる速さ（1/秒）
const RETICLE_LABEL_GAP = 20;         // 目盛りの内側の縁から L・R の文字まで（px）
const reticleView = { time: 0, half: RETICLE_BRACKET, r: RETICLE_RING_RADIUS_PX, ring: 0, state: '', lit: 0 };

// 暗いにじみと縁を敷いてから、光る細い線を描く。strong: 光を重ねて強くする
function strokeReticle(ctx, add, color, w, alpha, strong = false) {
  ctx.save();
  ctx.globalAlpha = hudAlpha(alpha);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); add();
  applyHudGlow(ctx, bmCss('slate-950'), RETICLE_GLOW);
  ctx.strokeStyle = bmRgba('slate-950', 0.8); ctx.lineWidth = w + RETICLE_EDGE; ctx.stroke();
  applyHudGlow(ctx, bmCss(color), RETICLE_GLOW);
  ctx.strokeStyle = bmCss(RETICLE_CORE[color] || color); ctx.lineWidth = w; ctx.stroke();
  if (strong) ctx.stroke();
  ctx.restore();
}
// 目盛り。side: 左 -1・右 1、i: 真上 0 〜 真下 RETICLE_TICKS の from 番目から to 番目の手前まで
function addReticleTicks(ctx, cx, cy, r, side, from, to, every = 1, short = RETICLE_TICK_LEN[0], long = RETICLE_TICK_LEN[1]) {
  for (let i = from; i < to; i++) {
    if (i % every || (side < 0 && i % RETICLE_TICKS === 0)) continue;      // 真上と真下は右側だけで描く
    const a = -Math.PI / 2 + side * i * Math.PI / RETICLE_TICKS, c = Math.cos(a), s = Math.sin(a), len = i % 6 === 0 ? long : short;
    ctx.moveTo(cx + c * r, cy + s * r); ctx.lineTo(cx + c * (r + len), cy + s * (r + len));
  }
}
function addReticleBrackets(ctx, cx, cy, h, sides = [-1, 1], rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot), P = (x, y) => [cx + x * c - y * s, cy + x * s + y * c], n = Math.min(RETICLE_CORNER, h);
  for (const x of sides) for (const y of [-1, 1]) {
    ctx.moveTo(...P(x * h, y * (h - n))); ctx.lineTo(...P(x * h, y * h)); ctx.lineTo(...P(x * (h - n), y * h));
  }
}

// 画面の中心の分。o.locked: HUDエディタの見本で、ロックオン中の形にする
function drawReticle(ctx, cssW, cssH, o = {}) {
  const V = reticleView, dt = THREE.MathUtils.clamp(simTime - V.time, 0, 0.1), target = lockSystem.lockedTarget, editing = hudEditor.open;
  V.time = simTime;
  V.state = '';
  if (mech.isDestroyed && !editing) return;
  const locked = editing ? Boolean(o.locked) : Boolean(target && target.alive) && isHudBootReady();
  const cap = !locked && !editing && lockSystem.captureCandidate ? THREE.MathUtils.clamp(lockSystem.captureTimer / CAPTURE_HOLD_DURATION, 0, 1) : 0;
  const near = (v, to, rate = RETICLE_FOLLOW) => (editing ? to : v + (to - v) * (1 - Math.exp(-rate * dt)));
  V.half = near(V.half, locked ? RETICLE_BRACKET_LOCK : THREE.MathUtils.lerp(RETICLE_BRACKET, RETICLE_BRACKET_LOCK, cap), cap > 0 ? 60 : RETICLE_FOLLOW);
  V.r = near(V.r, locked ? RETICLE_TICK_LOCK : RETICLE_RING_RADIUS_PX);
  V.ring = near(V.ring, cap > 0 ? 1 : 0);
  const hit = hitFeedback.flicker > 0;      // 被弾: 全体が赤く、激しく点滅する（09-player-camera.js）
  if (hit && !hitFeedback.visible) return;
  const col = (name) => (hit ? 'red-500' : name), cx = cssW * layoutState.currentReticleFracX + reticleShift.x, cy = cssH * 0.5 + reticleShift.y;
  if (locked) {
    V.state = 'locked';
    if (editing) { strokeReticle(ctx, () => { for (const d of [-1, 1]) addReticleTicks(ctx, cx, cy, V.r, d, RETICLE_TICK_GAP, RETICLE_TICKS - RETICLE_TICK_GAP + 1); }, 'red-500', RETICLE_W.tick, HUD_ALPHA_MAX); return; }
    if (isMeleeReticle()) {
      V.state = 'melee';
      strokeReticle(ctx, () => { for (const d of [-1, 1]) addReticleTicks(ctx, cx, cy, V.r, d, RETICLE_TICK_GAP, RETICLE_TICKS - RETICLE_TICK_GAP + 1); }, col('yellow-300'), RETICLE_W.tickMelee, HUD_ALPHA_MAX, true);
      for (const key of ['LEFT', 'RIGHT']) if (WEAPONS[equippedArms[key]] && WEAPONS[equippedArms[key]].isMelee) drawReticleLabel(ctx, key, cx, cy, V.r, col('yellow-300'), HUD_ALPHA_MAX);
      return;
    }
    // 警戒射撃で別の相手を撃っている腕の目盛りは、その相手の側に出す（drawAlertSubMarker）
    for (const [key, st] of [['LEFT', lockSystem.left], ['RIGHT', lockSystem.right]]) {
      const k = 1 - rangeOutViews[key].k;
      if (k > 0 && !(alertFire.arms[key] && alertFire.arms[key].sub)) drawAimMarker(ctx, key, st, cx, cy, V.r, k, hit);
    }
    return;
  }
  // 出撃の演出の途中は、演出の括弧と目盛りが集まり終わったところから引き継ぐ
  const boot = (a, d) => (hudBoot.on ? THREE.MathUtils.clamp((hudBoot.t - a) / d, 0, 1) : 1);
  const b = hudBoot.on ? (hudBootK('brackets') >= 1 ? 1 : 0) : 1, t4 = boot(0.75, 0.3), cr = boot(0.5, 0.2);
  V.state = cap > 0 ? 'capture' : 'idle';
  const active = cap > 0, rot = cap * Math.PI / 2;      // 90度回ると、同じ向きに戻る
  if (b > 0) strokeReticle(ctx, () => addReticleBrackets(ctx, cx, cy, V.half, [-1, 1], rot), col('sky-200'), RETICLE_W.bracket, active ? HUD_ALPHA_MAX : RETICLE_ALPHA, active);
  V.lit = Math.round(cap * RETICLE_TICKS);
  const both = (from, to, every) => () => { for (const d of [-1, 1]) addReticleTicks(ctx, cx, cy, V.r, d, from, to, every); };
  if (V.ring > 0.05) strokeReticle(ctx, both(V.lit, RETICLE_TICKS + 1), col('sky-200'), RETICLE_W.tick, RETICLE_DIM * V.ring);
  if (V.lit > 0) strokeReticle(ctx, both(0, V.lit), col('sky-200'), RETICLE_W.tick, HUD_ALPHA_MAX, true);
  if (!active && t4 > 0) strokeReticle(ctx, both(0, RETICLE_TICKS + 1, RETICLE_TICKS / 2), col('sky-200'), RETICLE_W.tick, RETICLE_ALPHA * t4);
  if (cr > 0) strokeReticle(ctx, () => { const n = 6 * cr; ctx.moveTo(cx - n, cy); ctx.lineTo(cx + n, cy); ctx.moveTo(cx, cy - n); ctx.lineTo(cx, cy + n); }, col('sky-200'), RETICLE_W.cross, RETICLE_ALPHA);
}
function isMeleeReticle() { return reticleBox.classList.contains('melee'); }
function drawReticleLabel(ctx, armKey, cx, cy, r, color, alpha) {
  const side = armKey === 'LEFT' ? -1 : 1, text = side < 0 ? 'L' : 'R', x = cx + side * (r + RETICLE_LABEL_GAP);
  ctx.save();
  ctx.globalAlpha = hudAlpha(alpha);
  ctx.font = '900 10px -apple-system, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.strokeStyle = bmRgba('slate-950', 0.7); ctx.lineWidth = 2.5;
  ctx.strokeText(text, x, cy + 0.5);
  ctx.fillStyle = bmCss(color); ctx.fillText(text, x, cy + 0.5);
  ctx.restore();
}

// 片方の武器の、照準の目盛り。cx, cy: 狙う相手（またはレティクルの中心）、r: 内側の半径、k: 濃さの割合
function drawAimMarker(ctx, armKey, armState, cx, cy, r, k = 1, hit = false) {
  const w = WEAPONS[equippedArms[armKey]];
  if (!w) return;   // 何も持たない腕
  const v = updateAimMarkerView(armKey, armState), side = armKey === 'LEFT' ? -1 : 1, x = cx + side * getLockChevronKick(armState);
  const done = v.ratio >= 1, from = RETICLE_TICK_GAP, end = RETICLE_TICKS - RETICLE_TICK_GAP + 1, lit = done ? end : from + Math.round((end - from) * v.ratio);
  const color = hit ? 'red-500' : done ? (w.isMelee ? AIM_MARKER_MELEE_COLOR : AIM_MARKER_DONE_COLOR) : AIM_MARKER_COLOR;
  const alpha = (AIM_MARKER_WAIT_ALPHA + (HUD_ALPHA_MAX - AIM_MARKER_WAIT_ALPHA) * v.solid) * k;
  if (lit < end) strokeReticle(ctx, () => addReticleTicks(ctx, x, cy, r, side, lit, end), color, RETICLE_W.tick, RETICLE_DIM * k);
  if (lit > from) strokeReticle(ctx, () => addReticleTicks(ctx, x, cy, r, side, from, lit), color, RETICLE_W.tick, alpha, true);
  const flash = v.flashAt >= 0 ? THREE.MathUtils.clamp(1 - (simTime - v.flashAt) / AIM_MARKER_FLASH_TIME, 0, 1) : 0;
  if (flash > 0) strokeReticle(ctx, () => addReticleTicks(ctx, x, cy, r, side, from, end), 'white', RETICLE_W.tick + 0.6 * flash, HUD_ALPHA_MAX * flash * k);
  drawReticleLabel(ctx, armKey, x, cy, r, color, alpha);
}

// ロックオンした目標を囲む、かぎ括弧。左の2つ＝左の武器、右の2つ＝右の武器。occluded: 物陰に隠れている、suppressed: 警戒射撃で別の相手を撃っている
function drawLockBrackets(ctx, cx, cy, occluded, suppressed = false, outL = false, outR = false) {
  const melee = !hudEditor.open && isMeleeReticle(), h = Math.max(RETICLE_BRACKET_LOCK, reticleView.half);
  for (const [side, out] of [[-1, outL], [1, outR]]) {
    const off = !melee && (suppressed || out), color = melee ? 'yellow-300' : off ? RANGE_OUT_COLOR : 'red-500';
    ctx.save();
    if (occluded) ctx.setLineDash([3, 2.5]);
    strokeReticle(ctx, () => addReticleBrackets(ctx, cx, cy, h, [side]), color, melee ? RETICLE_W.bracketMelee : RETICLE_W.bracketLock, off ? RANGE_OUT_ALPHA : HUD_ALPHA_MAX, true);
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha = suppressed ? RANGE_OUT_ALPHA : HUD_ALPHA_MAX;
  ctx.fillStyle = bmCss(melee ? 'yellow-300' : suppressed ? RANGE_OUT_COLOR : 'red-500');
  ctx.beginPath(); ctx.arc(cx, cy, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// 射程外の武器の側の目盛り。オレンジで、射程から離れるほど外へ。△ は遠すぎ＝目盛りの内側に内向き、近すぎ＝外側に外向き
function drawRangeOutTicks(ctx, cssW, cssH) {
  const target = lockSystem.lockedTarget && lockSystem.lockedTarget.alive ? lockSystem.lockedTarget : null, dist = target ? target.pos.distanceTo(mech.pos) : 0;
  const dt = THREE.MathUtils.clamp(simTime - rangeOutViews.time, 0, 0.1);
  rangeOutViews.time = simTime;
  const cx = cssW * layoutState.currentReticleFracX + reticleShift.x, cy = cssH * 0.5 + reticleShift.y;
  for (const key of ['LEFT', 'RIGHT']) {
    const v = rangeOutViews[key], excess = target ? getArmRangeExcess(key, dist) : 0;
    if (excess > 0) {
      v.near = dist < WEAPONS[mech.equippedArms[key]].minRange;
      const off = getRangeOutOffsetPx(excess);
      v.off = v.k <= 0 ? off : v.off + (off - v.off) * (1 - Math.exp(-dt * 16));      // 武器の切り替えなどで急に変わったときは滑らかに動かす
    }
    v.k = THREE.MathUtils.clamp(v.k + (excess > 0 ? dt : -dt) / RANGE_OUT_FADE_TIME, 0, 1);
    const changing = updateHudChange(v.change, excess, 1, dt);      // 射程から外れている距離が変わっているあいだ（1m/秒より速く）は濃くする
    if (v.k <= 0 || (isMeleeReticle() && target)) continue;
    const side = key === 'LEFT' ? -1 : 1, x = cx + side * (RANGE_OUT_GAP_PX + v.off), r = RETICLE_TICK_LOCK, alpha = hudChangeAlpha(changing, RANGE_OUT_ALPHA) * v.k;
    strokeReticle(ctx, () => addReticleTicks(ctx, x, cy, r, side, RETICLE_TICK_GAP, RETICLE_TICKS - RETICLE_TICK_GAP + 1), RANGE_OUT_COLOR, RETICLE_W.tick, alpha, true);
    const dir = v.near ? side : -side, base = x + side * (v.near ? r + RANGE_OUT_TRI_OUT : r - RANGE_OUT_TRI_IN);      // △ の向き（画面の右 = 1）
    ctx.save();
    ctx.globalAlpha = hudAlpha(alpha);
    ctx.fillStyle = bmCss(RANGE_OUT_COLOR);
    ctx.beginPath(); ctx.moveTo(base + dir * RANGE_OUT_TRI_DEPTH, cy); ctx.lineTo(base, cy - RANGE_OUT_TRI_HALF); ctx.lineTo(base, cy + RANGE_OUT_TRI_HALF); ctx.closePath(); ctx.fill();
    ctx.restore();
    drawReticleLabel(ctx, key, x + side * (v.near ? 8 : 0), cy, r, RANGE_OUT_COLOR, alpha);
  }
}
