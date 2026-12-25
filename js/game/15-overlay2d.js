// ============================================================================
// 15-overlay2d.js
// 2Dオーバーレイ描画（速度軌跡・タッチ可視化・ロックオンHUD）
// 主な定義: drawVelocityTrail, drawTouchInputVisualizer, drawCompassRing, drawOverlay2D
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

function drawVelocityTrail(ctx, points, startX, startY, alphaScale) {
  if (!points || points.length < 2) return;
  const first = points[0];
  const total = points.length - 1;

  ctx.save();
  ctx.strokeStyle = `rgba(148, 163, 184, ${(0.48 * alphaScale).toFixed(3)})`;
  ctx.fillStyle = `rgba(56, 189, 248, ${(0.42 * alphaScale).toFixed(3)})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(startX, startY, 5.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(startX, startY, 2.0, 0, Math.PI * 2);
  ctx.fill();

  if (Math.hypot(first.x - startX, first.y - startY) > 10) {
    ctx.setLineDash([2.5, 4.5]);
    ctx.strokeStyle = `rgba(148, 163, 184, ${(0.24 * alphaScale).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(first.x, first.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < total; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const progress = (i + 1) / total;
    const spdNorm = THREE.MathUtils.clamp((p1.speed || 0) / 1.4, 0, 1);
    const segAlpha = progress * (0.34 + 0.42 * spdNorm) * alphaScale;
    const segWidth = 1.2 + progress * (1.3 + 2.4 * spdNorm);

    const r = Math.round(56 + 170 * spdNorm);
    const g = Math.round(189 + 58 * spdNorm);
    const b = 250;
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${segAlpha.toFixed(3)})`;
    ctx.lineWidth = segWidth;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTouchInputVisualizer(ctx) {
  for (const tr of touchViz.fadingTrails) {
    const ratio = THREE.MathUtils.clamp(tr.life / tr.maxLife, 0, 1);
    drawVelocityTrail(ctx, tr.points, tr.startX, tr.startY, ratio * 0.72);
  }

  for (const rp of touchViz.tapRipples) {
    const ratio = THREE.MathUtils.clamp(rp.life / rp.maxLife, 0, 1);
    const prog = 1.0 - ratio;
    const easeOut = 1.0 - Math.pow(1.0 - prog, 3);
    const rOuter = 7 + easeOut * rp.maxRadius;
    const rInner = 4 + easeOut * (rp.maxRadius * 0.52);

    ctx.save();
    ctx.globalAlpha = ratio * 0.72;
    ctx.strokeStyle = rp.color;
    ctx.lineWidth = 1.8 * ratio + 0.6;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, rOuter, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = ratio * 0.42;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, rInner, 0, Math.PI * 2);
    ctx.stroke();

    ctx.globalAlpha = ratio * 0.8;
    ctx.fillStyle = bmCss('white');
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, 2.8 * ratio + 1.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = ratio * 0.78;
    ctx.fillStyle = rp.color;
    ctx.font = '800 9px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rp.label, rp.x, rp.y - 16 - easeOut * 8);
    ctx.restore();
  }

  for (const fl of touchViz.flickTrails) {
    const ratio = THREE.MathUtils.clamp(fl.life / fl.maxLife, 0, 1);
    const spdNorm = THREE.MathUtils.clamp(fl.speedPxMs / 1.8, 0.25, 1.0);
    const dx = fl.endX - fl.startX;
    const dy = fl.endY - fl.startY;
    const angle = Math.atan2(dy, dx);

    ctx.save();
    ctx.globalAlpha = ratio * 0.65;
    ctx.strokeStyle = fl.color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(fl.startX, fl.startY, 4.5, 0, Math.PI * 2);
    ctx.stroke();

    const grad = ctx.createLinearGradient(fl.startX, fl.startY, fl.endX, fl.endY);
    grad.addColorStop(0, bmRgba('white', 0.08));
    grad.addColorStop(0.55, fl.color);
    grad.addColorStop(1, bmCss('white'));

    ctx.globalAlpha = ratio * 0.8;
    ctx.strokeStyle = grad;
    ctx.lineWidth = (2.0 + 2.4 * spdNorm) * (0.55 + 0.45 * ratio);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    applyHudGlow(ctx, fl.color, spdNorm);
    ctx.beginPath();
    ctx.moveTo(fl.points[0].x, fl.points[0].y);
    for (let i = 1; i < fl.points.length; i++) {
      ctx.lineTo(fl.points[i].x, fl.points[i].y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;

    const chevrons = spdNorm > 0.65 ? 2 : 1;
    for (let c = 0; c < chevrons; c++) {
      const back = c * 8;
      const tipX = fl.endX - Math.cos(angle) * back;
      const tipY = fl.endY - Math.sin(angle) * back;
      const wing = 7.5 + 3.0 * spdNorm;
      ctx.globalAlpha = ratio * (c === 0 ? 0.8 : 0.48);
      ctx.strokeStyle = c === 0 ? bmCss('white') : fl.color;
      ctx.lineWidth = c === 0 ? 2.0 : 1.5;
      ctx.beginPath();
      ctx.moveTo(tipX - Math.cos(angle - 0.55) * wing, tipY - Math.sin(angle - 0.55) * wing);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(tipX - Math.cos(angle + 0.55) * wing, tipY - Math.sin(angle + 0.55) * wing);
      ctx.stroke();
    }

    ctx.globalAlpha = ratio * 0.8;
    ctx.fillStyle = fl.color;
    ctx.font = '800 9px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lblX = fl.endX + Math.cos(angle) * 18;
    const lblY = fl.endY + Math.sin(angle) * 18;
    ctx.fillText(fl.label, lblX, lblY);
    ctx.restore();
  }

  if (touchViz.active) {
    const act = touchViz.active;
    const distMoved = Math.hypot(act.x - act.startX, act.y - act.startY);
    const spdNorm = THREE.MathUtils.clamp(act.smoothSpeed / 1.4, 0, 1);

    if (distMoved > 6 && act.points.length >= 2) {
      drawVelocityTrail(ctx, act.points, act.startX, act.startY, 0.92);
    }

    ctx.save();
    ctx.strokeStyle = `rgba(186, 230, 253, ${(0.34 + 0.42 * spdNorm).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(act.x, act.y, 13 + spdNorm * 4, 0, Math.PI * 2);
    ctx.stroke();

    if (spdNorm > 0.05) {
      ctx.strokeStyle = `rgba(56, 189, 248, ${(0.45 + 0.45 * spdNorm).toFixed(3)})`;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(act.x, act.y, 17 + spdNorm * 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * spdNorm);
      ctx.stroke();
    }

    ctx.fillStyle = bmRgba('white', 0.72);
    ctx.beginPath();
    ctx.arc(act.x, act.y, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// コンパス：頭上に浮かぶ3D円環（60本の目盛り）を、画面上部に透視投影して描く
//   大目盛 = N/E/S/W（4方向・90°毎）、中目盛 = 12方向（30°毎）、小目盛 = 60方向（6°毎）
//   円環は機体のyawにだけ追従し、カメラのピッチでは傾かない（画面天辺が向いている方位を常に読める）
//   ワールド座標の方位: N = -Z、E = +X、S = +Z、W = -X（yaw=0 で北向き）
// ---------------------------------------------------------------------------
const COMPASS_ENABLED = true;
const compassChange = { prev: NaN, hold: 0, k: 0, time: 0 };
const COMPASS_TICK_COUNT = 60;
const COMPASS_VISIBLE_HALF_DEG = 58;   // これより正面から外れた目盛りは描かない（円環の後ろ側）
const COMPASS_FRONT_TOP_Y = 34;        // 円環の最前面（正面）の目盛り上端の画面Y(px)
const COMPASS_RING_RISE_PX = 34;       // 正面と地平線（円環の消失基準）の間の画面距離(px)
const COMPASS_PIVOT_Y = 18;            // 大きさを変えるときの中心（正面の目盛り上端から下へ px）
const COMPASS_CARDINALS = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
const _compassDir = new THREE.Vector3();
// 上部の UI の基準位置（安全領域＋iPhone 全画面のぼかし分。css の .ui-top-probe）。画面の向きや大きさが変わったら測り直す
// コンパスの縦位置: 普段は画面の上端近く（COMPASS_FRONT_TOP_Y）。
// 古い設定（black-translucent）のままホーム画面に追加された iPhone の縦画面では、ページがステータスバーの裏から始まり上端にぼかしが掛かるので、
// ステータスバーの下（安全領域＋COMPASS_TRANSLUCENT_GAP_PX）まで下げる（html.ios-translucent は js/16-home-install.js が付ける）
const COMPASS_TRANSLUCENT_GAP_PX = 11;
let compassTopOffset = null;
function getCompassTopOffset() {
  if (compassTopOffset === null) {
    compassTopOffset = 0;
    if (!layoutState.isLandscape && document.documentElement.classList.contains('ios-translucent')) {
      const probe = document.getElementById('safeTopProbe');
      compassTopOffset = (probe ? Math.max(0, probe.getBoundingClientRect().top) : 0) + COMPASS_TRANSLUCENT_GAP_PX;
    }
  }
  return compassTopOffset;
}
window.addEventListener('resize', () => { compassTopOffset = null; });
window.addEventListener('orientationchange', () => { compassTopOffset = null; });

// ---------------------------------------------------------------------------
// ロックオン表示  ◇ と左右の照準マーカー
//   ◇ : ロックオン成立のしるし。成立した時点で細い赤線で描く（遮られているときは破線）
//   照準マーカー : 左腕「＜・」= 水色・L、右腕「・＞」= 橙・R（色は武器換装のメニューと同じ）。
//     ◇から離れた自分の側の外（真横〜斜め下）に現れ、照準合わせ（firstShotRatio 0→1）に合わせて
//     手ブレしながら◇へ寄る。どの武器も同じ距離から出るので、照準合わせ時間の短い武器ほど速い。
//     ◇の中心に着いた瞬間が照準合わせの完了（手ブレも 0 になり、白く光って赤くなり線が太くなる）。両腕がそろうと ＜◇＞ になる。
//     リコイル中は◇から水平外側へはじかれ、リコイル終了の時点で元の位置に戻る。
// ---------------------------------------------------------------------------
const LOCK_HUD_LINE_WIDTH = 1.4;        // ◇の線の太さ（他のHUDと同じ細線）
const LOCK_CHEVRON_KICK = 8;            // リコイルではじかれる最大距離(px)
const LOCK_CHEVRON_KICK_OUT = 0.15;     // リコイル時間のうち、はじかれて外へ出るまでの割合（残りで戻る）

const AIM_MARKER_START_PX = 50;         // 現れる位置（◇の中心から）
const AIM_MARKER_ANGLE_UP = 0.1;        // 現れる向き: 真横から上へ／下へ（rad）。上は HP バーと敵の名前があるので下寄り
const AIM_MARKER_ANGLE_DOWN = 0.75;
const AIM_MARKER_EASE = 1.3;            // 寄り方。1 で等速、大きいほど始めが速く最後がゆっくり
const AIM_MARKER_SWAY_EASE = 0.55;      // 手ブレの収まり方。小さいほど最後まで揺れる
const AIM_MARKER_CHEVRON_W = 8;         // ＜＞ の横幅（px）
const AIM_MARKER_CHEVRON_H = 13;        // ＜＞ の上下の半分の高さ（px）
const AIM_MARKER_FLASH_TIME = 0.22;     // 完了の瞬間に光る時間（秒）
const AIM_MARKER_COLORS = { LEFT: 'sky-400', RIGHT: 'orange-400' };
const AIM_MARKER_DONE_COLOR = 'red-500';
const AIM_MARKER_MELEE_COLOR = 'yellow-300';   // 近接武器の完了（自動では撃たない。タップすれば斬れる）
// 照準合わせが完了していても、ほかの射撃条件（射程・射線・リロード・ロック進行など）がそろっていない間は半透明。
// リコイル中（外へ跳ねて戻るまで）は濃いまま。
// 条件がそろうとすぐ撃つので、濃くなるのは一瞬で、薄くなるのは AIM_MARKER_FADE_TIME かける（撃った瞬間が見えるように）
const AIM_MARKER_WAIT_ALPHA = HUD_ALPHA_IDLE;
const AIM_MARKER_FADE_TIME = 0.2;
const aimMarkerViews = { LEFT: { serial: 0 }, RIGHT: { serial: 0 } };

// 0〜1 の決まった値（乱数を消費しない。見た目の乱数の順番も変えないため）
function aimMarkerHash(n) {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
}

// ◇の中心から見た照準マーカーの位置。serial: 何回目の照準合わせか（現れる向きと揺れ方が毎回変わる）、t: 秒
// 手ブレ = 呼吸と構えのゆっくりした揺れ ＋ 鼓動の小さな跳ね ＋ 筋肉の細かい震え。中心に近づくほど収まり、完了で 0
function getAimMarkerOffset(armKey, ratio, t, serial) {
  const rest = 1 - THREE.MathUtils.clamp(ratio, 0, 1);
  if (rest <= 0) return { x: 0, y: 0 };
  const side = armKey === 'LEFT' ? -1 : 1;
  const seed = serial * 7 + (side < 0 ? 0 : 501);
  const ph = (k) => aimMarkerHash(seed + k) * Math.PI * 2;
  const wave = (hz, k) => Math.sin(t * hz * Math.PI * 2 + ph(k));
  const angle = -AIM_MARKER_ANGLE_UP + (AIM_MARKER_ANGLE_UP + AIM_MARKER_ANGLE_DOWN) * aimMarkerHash(seed);
  const dist = AIM_MARKER_START_PX * Math.pow(rest, AIM_MARKER_EASE);
  const beat = Math.exp(-9 * ((t * 1.25 + aimMarkerHash(seed + 6)) % 1));
  const swayX = 4.2 * wave(0.57, 1) + 2.4 * wave(1.31, 2) + 0.55 * wave(8.3, 3);
  const swayY = 5.0 * wave(0.46, 4) + 2.2 * wave(1.13, 5) + 0.55 * wave(9.7, 1) - 1.8 * beat;
  const sway = Math.pow(rest, AIM_MARKER_SWAY_EASE);
  return { x: side * Math.cos(angle) * dist + swayX * sway, y: Math.sin(angle) * dist + swayY * sway };
}

// 表示用の進み具合。進むときはそのまま、被弾で押し戻されたときは瞬間移動せずに素早く外へ流れる。
// 目標・武器が変わったとき、しばらく描いていなかったときは、新しい照準合わせとして出し直す
function updateAimMarkerView(armKey, armState) {
  const v = aimMarkerViews[armKey];
  const ratio = armState.firstShotRatio ?? 0;
  const weapon = equippedArms[armKey];
  const dt = simTime - v.time;
  if (!(dt >= 0 && dt < 0.15) || v.target !== armState.aimTarget || v.weapon !== weapon) {
    v.serial++;
    v.target = armState.aimTarget;
    v.weapon = weapon;
    v.ratio = ratio;
    v.flashAt = -1;
    v.solid = 0;
  } else if (ratio >= v.ratio) {
    if (ratio >= 1 && v.ratio < 1) v.flashAt = simTime;
    v.ratio = ratio;
  } else {
    v.ratio += (ratio - v.ratio) * (1 - Math.exp(-dt * 18));
  }
  // 濃さ（1 = 撃てる・照準合わせ中・リコイル中、0 = 完了したが条件待ち）
  if (v.ratio < 1 || armState.canShoot || armState.recoilTimer > 0) v.solid = 1;
  else if (dt > 0) v.solid = Math.max(0, v.solid - dt / AIM_MARKER_FADE_TIME);
  v.time = simTime;
  return v;
}

// リコイルの経過（0→1）から、照準マーカーが外側へずれる量（px）を返す。最初に素早く外へ跳ね、リコイル終了でちょうど 0 に戻る
function getLockChevronKick(armState) {
  const dur = armState.recoilDuration || 0;
  if (!(dur > 0) || !(armState.recoilTimer > 0)) return 0;
  const p = THREE.MathUtils.clamp(1 - armState.recoilTimer / dur, 0, 1);
  if (p < LOCK_CHEVRON_KICK_OUT) {
    return LOCK_CHEVRON_KICK * Math.sin((p / LOCK_CHEVRON_KICK_OUT) * Math.PI * 0.5);
  }
  const q = (p - LOCK_CHEVRON_KICK_OUT) / (1 - LOCK_CHEVRON_KICK_OUT);
  return LOCK_CHEVRON_KICK * (1 - q * q * (3 - 2 * q));
}

// 照準マーカーを1つ描く。cx, cy は◇の中心、r は中心から ＜＞ の先端までの距離
function drawAimMarker(ctx, armKey, armState, cx, cy, r) {
  if (!WEAPONS[equippedArms[armKey]]) return;   // 何も持たない腕
  const v = updateAimMarkerView(armKey, armState);
  const side = armKey === 'LEFT' ? -1 : 1;
  const off = getAimMarkerOffset(armKey, v.ratio, simTime, v.serial);
  const x = cx + off.x + side * getLockChevronKick(armState);
  const y = cy + off.y;
  const done = v.ratio >= 1;
  const flash = v.flashAt >= 0 ? THREE.MathUtils.clamp(1 - (simTime - v.flashAt) / AIM_MARKER_FLASH_TIME, 0, 1) : 0;
  const color = bmCss(done ? (WEAPONS[equippedArms[armKey]].isMelee ? AIM_MARKER_MELEE_COLOR : AIM_MARKER_DONE_COLOR) : AIM_MARKER_COLORS[armKey]);   // 完了で赤（左右は形・位置・L/R で見分ける）
  const shape = () => {
    ctx.beginPath();
    ctx.moveTo(x + side * (r - AIM_MARKER_CHEVRON_W), y - AIM_MARKER_CHEVRON_H);
    ctx.lineTo(x + side * r, y);
    ctx.lineTo(x + side * (r - AIM_MARKER_CHEVRON_W), y + AIM_MARKER_CHEVRON_H);
  };
  ctx.save();
  ctx.globalAlpha = AIM_MARKER_WAIT_ALPHA + (HUD_ALPHA_MAX - AIM_MARKER_WAIT_ALPHA) * v.solid;
  ctx.setLineDash([]);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // 明るい背景でも見えるように暗い線を下に敷く
  ctx.strokeStyle = bmRgba('slate-950', 0.6);
  ctx.lineWidth = done ? 4.6 : 3.8;
  shape(); ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = done ? 2.6 : 1.8;
  shape(); ctx.stroke();
  if (flash > 0) {
    ctx.strokeStyle = bmRgba('white', flash);
    ctx.lineWidth = 2.6 + 1.6 * flash;
    shape(); ctx.stroke();
  }
  // 狙っている点
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, 1.9, 0, Math.PI * 2);
  ctx.fill();
  // L / R
  ctx.font = '900 10px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = bmRgba('slate-950', 0.7);
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  const label = side < 0 ? 'L' : 'R', lx = x + side * (r + 9);
  ctx.strokeText(label, lx, y + 0.5);
  ctx.fillText(label, lx, y + 0.5);
  ctx.restore();
}

// ---- ロックオン中の相手が武器の射程（最小〜最大）の外にいるときの表示。左右の武器で別々に判定する --------------------
//   ◇ : 射程外の腕の側の半分（左腕＝左半分、右腕＝右半分）を半透明のオレンジにする
//   レティクルの円（ロックオン範囲円）: ◇と同じく、射程外の腕の側の半分を半透明のオレンジにする（css の .range-out-l / .range-out-r）
//   ( ) : 射程外の腕の側だけ、レティクルの円（ロックオン範囲円）の外側に半透明のオレンジで出す。左腕「(」、右腕「)」
//         近すぎ・遠すぎのどちらでも、射程から離れるほど円から遠ざかる
//   △ : 遠すぎるときは ( ) の内側に内向き（近づけ）、近すぎるときは ( ) の外側に外向き（離れろ）
const RANGE_OUT_COLOR = 'orange-400';
const RANGE_OUT_ALPHA = HUD_ALPHA_IDLE;
const RANGE_OUT_RING_PX = 32;          // レティクルの円の半径（css の .reticle-ring）
const RANGE_OUT_GAP_PX = 10;           // 射程の境目での円とのすき間（内側の △ が入る幅）
const RANGE_OUT_TRAVEL_PX = 32;        // いちばん遠ざかったときの移動量（武器の表示の弧に重ならない範囲）
const RANGE_OUT_SCALE_M = 50;          // 射程からこの距離（m）離れると、移動量の約63%まで遠ざかる
const RANGE_OUT_ARC = 0.7;             // 弧の上下の半分の角度（rad）
const RANGE_OUT_TRI_DEPTH = 4.5;       // △ の奥行き（px）。遠すぎ＝( ) の内側に内向き、近すぎ＝( ) の外側に外向き
const RANGE_OUT_TRI_HALF = 4;          // △ の底辺の半分（px）
const RANGE_OUT_TRI_GAP = 2.6;         // ( ) の線の中心と △ の底辺のすき間（px）
const RANGE_OUT_FADE_TIME = 0.12;      // 出る・消える時間（秒）
const rangeOutViews = { LEFT: { k: 0, off: 0, near: false, change: { prev: NaN, hold: 0, k: 0 } }, RIGHT: { k: 0, off: 0, near: false, change: { prev: NaN, hold: 0, k: 0 } }, time: 0 };

// 射程（最小〜最大）から外れている距離（m）。射程内なら 0
function getArmRangeExcess(armKey, dist) {
  const w = WEAPONS[mech.equippedArms[armKey]];
  return w ? Math.max(0, w.minRange - dist, dist - w.maxRange) : 0;
}

// 外れている距離 → 円から遠ざかる量（px）。離れるほど大きく、RANGE_OUT_TRAVEL_PX で頭打ち
function getRangeOutOffsetPx(excess) {
  return RANGE_OUT_TRAVEL_PX * (1 - Math.exp(-excess / RANGE_OUT_SCALE_M));
}

// レティクル（円・( )・武器とブーストの弧）の、画面の中心からのずれ。ロックオンしたまま視点だけ動かしているあいだ（lockSystem.freeLook）は
// 目標に付いていく。終わったら中央へ戻る:
//  - ロックオンを保ったまま（フリックだった）: 視点と一緒に目標が中央へ戻るので、それに付いていく
//  - ロックオンが外れた: 指の速さと向きを引き継いで飛び出し、曲がりながら中央へ吸い寄せられる（ばね）。戻るあいだの指の動きにも少し引かれる
const RETICLE_SHIFT_RETURN_RATE = 16;   // ロックオンを保ったときの戻る速さ（1/秒）
const RETICLE_SPRING_FREQ = 15;         // 外れたときのばねの速さ（rad/秒。約 0.3秒で落ち着く）
const RETICLE_SPRING_DAMP = 0.8;        // 1 より小さいので、わずかに行き過ぎてから止まる
const RETICLE_FINGER_FADE = 0.14;       // 指の動きに引かれる強さが弱まる時間（秒）
const RETICLE_FINGER_MAX = 1.5;         // 引き継ぐ速さの上限（ずれ × ばねの速さ に対する倍率。小さなずれで大きく飛び出さないように）
const reticleShift = { x: 0, y: 0, k: 0, tx: 0, ty: 0, time: 0, on: false, spring: false, vx: 0, vy: 0, t: 0, max: 0 };
function stepReticleSpring(v, dt, finger) {
  const w = RETICLE_SPRING_FREQ, len = Math.hypot(finger.x, finger.y), lim = len > v.max ? v.max / len : 1;
  for (let n = Math.max(1, Math.ceil(dt * 240)), h = dt / n; n > 0; n--) {
    const f = Math.exp(-v.t / RETICLE_FINGER_FADE) * lim, c = 2 * RETICLE_SPRING_DAMP * w;
    v.vx += (-w * w * v.x - c * (v.vx - finger.x * f)) * h;
    v.vy += (-w * w * v.y - c * (v.vy - finger.y * f)) * h;
    v.x += v.vx * h; v.y += v.vy * h; v.t += h;
  }
  if (v.t > 0.12 && Math.hypot(v.x, v.y) < 0.4 && Math.hypot(v.vx, v.vy) < 12) { v.x = v.y = 0; v.spring = false; }
}
function updateReticleShift(cssW, cssH) {
  const v = reticleShift, dt = THREE.MathUtils.clamp(simTime - v.time, 0, 0.1), target = lockSystem.lockedTarget, now = performance.now();
  v.time = simTime;
  const on = Boolean(lockSystem.freeLook && target && target.alive), x0 = v.x, y0 = v.y;
  if (on) { v.k = 1; v.spring = false; }
  else if (v.on && !target) {   // 今、ロックオンが外れた
    const f = getFingerVelocity(now), len = Math.hypot(f.x, f.y);
    v.max = RETICLE_FINGER_MAX * RETICLE_SPRING_FREQ * Math.max(24, Math.hypot(v.x, v.y));
    const lim = len > v.max ? v.max / len : 1;
    v.vx = f.x * lim; v.vy = f.y * lim;
    v.k = 0; v.t = 0; v.spring = true;
  }
  v.on = on;
  if (v.spring) stepReticleSpring(v, dt, input.active ? getFingerVelocity(now) : { x: 0, y: 0 });
  else {
    if (!on) v.k *= Math.exp(-RETICLE_SHIFT_RETURN_RATE * dt);
    if (v.k < 0.02) v.k = 0;
    if (v.k > 0 && target && target.alive) {
      const p = getEnemyCoreCenter(target).project(camera);
      if (p.z <= 1) { v.tx = (p.x * 0.5 + 0.5 - layoutState.currentReticleFracX) * cssW; v.ty = -p.y * 0.5 * cssH; }
    }
    v.x = v.tx * v.k; v.y = v.ty * v.k;
  }
  if (v.x !== x0 || v.y !== y0) reticleBox.style.translate = v.x || v.y ? `${v.x.toFixed(1)}px ${v.y.toFixed(1)}px` : '';
}

function drawRangeOutBrackets(ctx, cssW, cssH) {
  const target = lockSystem.lockedTarget && lockSystem.lockedTarget.alive ? lockSystem.lockedTarget : null;
  const dist = target ? target.pos.distanceTo(mech.pos) : 0;
  const dt = THREE.MathUtils.clamp(simTime - rangeOutViews.time, 0, 0.1);
  rangeOutViews.time = simTime;
  const cx = cssW * layoutState.currentReticleFracX + reticleShift.x, cy = cssH * 0.5 + reticleShift.y;
  for (const key of ['LEFT', 'RIGHT']) {
    const v = rangeOutViews[key];
    const excess = target ? getArmRangeExcess(key, dist) : 0;
    if (excess > 0) {
      v.near = dist < WEAPONS[mech.equippedArms[key]].minRange;
      const off = getRangeOutOffsetPx(excess);
      // 武器の切り替えなどで急に変わったときは滑らかに動かす
      v.off = v.k <= 0 ? off : v.off + (off - v.off) * (1 - Math.exp(-dt * 16));
    }
    v.k = THREE.MathUtils.clamp(v.k + (excess > 0 ? dt : -dt) / RANGE_OUT_FADE_TIME, 0, 1);
    // 射程から外れている距離が変わっているあいだ（1m/秒より速く）は濃くする
    const changing = updateHudChange(v.change, excess, 1, dt);
    if (v.k <= 0) continue;
    const side = key === 'LEFT' ? -1 : 1, mid = side < 0 ? Math.PI : 0;
    const arc = () => { ctx.beginPath(); ctx.arc(cx + side * v.off, cy, RANGE_OUT_RING_PX + RANGE_OUT_GAP_PX, mid - RANGE_OUT_ARC, mid + RANGE_OUT_ARC); };
    ctx.save();
    ctx.globalAlpha = hudChangeAlpha(changing) * v.k;
    ctx.lineCap = 'round';
    ctx.strokeStyle = bmRgba('slate-950', 0.6);
    ctx.lineWidth = 4.6;
    arc(); ctx.stroke();
    ctx.strokeStyle = bmCss(RANGE_OUT_COLOR);
    ctx.lineWidth = 2.6;
    arc(); ctx.stroke();
    const dir = v.near ? side : -side;   // △ の向き（画面の右 = 1）
    const baseX = cx + side * (v.off + RANGE_OUT_RING_PX + RANGE_OUT_GAP_PX) + dir * RANGE_OUT_TRI_GAP;
    ctx.beginPath();
    ctx.moveTo(baseX + dir * RANGE_OUT_TRI_DEPTH, cy);
    ctx.lineTo(baseX, cy - RANGE_OUT_TRI_HALF);
    ctx.lineTo(baseX, cy + RANGE_OUT_TRI_HALF);
    ctx.closePath();
    ctx.fillStyle = bmCss(RANGE_OUT_COLOR);
    ctx.fill();
    ctx.restore();
  }
}

// suppressed: 警戒射撃でサブターゲットを撃っているあいだ（メインターゲットの◇はオレンジ・半透明）
// outL, outR: 左・右の武器の射程外か（その側の半分をオレンジ・半透明にする）
function drawLockDiamond(ctx, cx, cy, r, occluded, suppressed = false, outL = false, outR = false) {
  ctx.save();
  ctx.lineWidth = LOCK_HUD_LINE_WIDTH;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (occluded) ctx.setLineDash([4, 3]);

  // ◇（ロックオン成立）。左半分＝左の武器、右半分＝右の武器
  for (const [side, out] of [[-1, outL], [1, outR]]) {
    ctx.globalAlpha = suppressed ? ALERT_MAIN_SUPPRESSED_ALPHA : out ? RANGE_OUT_ALPHA : HUD_ALPHA_MAX;
    ctx.strokeStyle = suppressed || out ? bmCss(RANGE_OUT_COLOR) : bmCss('red-500');
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + side * r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();
  }

  // 左右の照準マーカー。警戒射撃中は撃っているサブターゲットの側に出すので、ここでは出さない
  if (!suppressed) {
    drawAimMarker(ctx, 'LEFT', lockSystem.left, cx, cy, r + 7);
    drawAimMarker(ctx, 'RIGHT', lockSystem.right, cx, cy, r + 7);
  }
  ctx.restore();
}

// コンパスが画面に占める範囲（HUDエディタの枠。16d-hud-editor.js）
function getCompassRect(cssW) {
  const v = getHudPart('compass'), half = Math.min(cssW / 2, 230 * Math.tan((COMPASS_VISIBLE_HALF_DEG * Math.PI) / 180)) - 8;
  const cx = cssW * layoutState.currentReticleFracX + v.x, cy = COMPASS_FRONT_TOP_Y + getCompassTopOffset() + COMPASS_PIVOT_Y + v.y;
  return { x: cx - half * v.s, y: cy - 34 * v.s, w: half * 2 * v.s, h: 66 * v.s };
}

function drawCompassRing(ctx, cssW) {
  camera.getWorldDirection(_compassDir);
  if (Math.hypot(_compassDir.x, _compassDir.z) < 1e-4) return;
  // 画面中心方向の方位（北=0°から時計回り）
  const headingDeg = ((Math.atan2(_compassDir.x, -_compassDir.z) * 180) / Math.PI + 360) % 360;

  const cx = cssW * layoutState.currentReticleFracX;
  const f = THREE.MathUtils.clamp(cssW * 0.5 / Math.tan((COMPASS_VISIBLE_HALF_DEG * Math.PI) / 180), 120, 230);
  const horizonY = COMPASS_FRONT_TOP_Y + getCompassTopOffset() + COMPASS_RING_RISE_PX;
  const toRad = Math.PI / 180;

  ctx.save();
  const compassDt = THREE.MathUtils.clamp(simTime - compassChange.time, 0, 0.1);
  compassChange.time = simTime;
  const layout = getHudPart('compass');   // 位置・大きさ・濃さ（07b-hud-layout.js）
  if (layout.x || layout.y || layout.s !== 1) {
    const py = COMPASS_FRONT_TOP_Y + getCompassTopOffset() + COMPASS_PIVOT_Y;
    ctx.translate(cx + layout.x, py + layout.y);
    ctx.scale(layout.s, layout.s);
    ctx.translate(-cx, -py);
  }
  ctx.globalAlpha = hudChangeAlpha(updateHudChange(compassChange, headingDeg, 3, compassDt, 360), layout.a);   // 方位が変わっているあいだは濃く
  ctx.lineCap = 'round';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  // 円環本体（目盛り上端を結ぶ細線）
  ctx.lineWidth = 1;
  ctx.beginPath();
  let started = false;
  for (let d = -COMPASS_VISIBLE_HALF_DEG; d <= COMPASS_VISIBLE_HALF_DEG; d += 2) {
    const c = Math.cos(d * toRad);
    const x = cx + f * Math.tan(d * toRad);
    const y = horizonY - COMPASS_RING_RISE_PX / c;
    if (!started) { ctx.moveTo(x, y); started = true; } else { ctx.lineTo(x, y); }
  }
  ctx.strokeStyle = bmRgba('slate-300', 0.22);
  ctx.stroke();

  for (let i = 0; i < COMPASS_TICK_COUNT; i++) {
    const bearing = (i * 360) / COMPASS_TICK_COUNT;
    let rel = bearing - headingDeg;
    rel = ((rel + 540) % 360) - 180; // -180..180（正の値＝右側）
    if (Math.abs(rel) > COMPASS_VISIBLE_HALF_DEG) continue;

    const c = Math.cos(rel * toRad);
    const scale = Math.min(1.6, 1 / c);
    const x = cx + f * Math.tan(rel * toRad);
    const yTop = horizonY - COMPASS_RING_RISE_PX / c;
    const fade = 1 - Math.pow(Math.abs(rel) / COMPASS_VISIBLE_HALF_DEG, 2);

    const isMajor = i % 15 === 0;
    const isMid = i % 5 === 0;
    const len = (isMajor ? 15 : (isMid ? 10 : 6)) * scale;
    const isNorth = bearing === 0;

    ctx.lineWidth = isMajor ? 2.2 : (isMid ? 1.6 : 1.1);
    ctx.strokeStyle = isNorth
      ? bmRgba('alert-red', 0.95 * fade)
      : bmRgba(isMajor ? 'slate-100' : (isMid ? 'slate-300' : 'slate-400'), (isMajor ? 0.9 : (isMid ? 0.72 : 0.5)) * fade);
    ctx.beginPath();
    ctx.moveTo(x, yTop);
    ctx.lineTo(x, yTop + len);
    ctx.stroke();

    if (isMajor) {
      ctx.font = `900 ${(12 * scale).toFixed(1)}px -apple-system, sans-serif`;
      ctx.fillStyle = isNorth ? bmRgba('alert-red', fade) : bmRgba('slate-100', 0.92 * fade);
      ctx.fillText(COMPASS_CARDINALS[bearing], x, yTop + len + 2);
    } else if (isMid) {
      ctx.font = `800 ${(8 * scale).toFixed(1)}px -apple-system, sans-serif`;
      ctx.fillStyle = bmRgba('slate-300', 0.7 * fade);
      ctx.fillText(String(bearing), x, yTop + len + 2);
    }
  }

  // 正面（画面中心方向）の指標と方位角表示
  const frontTop = horizonY - COMPASS_RING_RISE_PX;
  ctx.fillStyle = bmRgba('yellow-300', 0.95);
  ctx.beginPath();
  ctx.moveTo(cx, frontTop + 30);
  ctx.lineTo(cx - 4, frontTop + 37);
  ctx.lineTo(cx + 4, frontTop + 37);
  ctx.closePath();
  ctx.fill();
  ctx.font = '800 10px -apple-system, sans-serif';
  ctx.fillStyle = bmRgba('slate-100', 0.9);
  ctx.fillText(`${String(Math.round(headingDeg) % 360).padStart(3, '0')}°`, cx, frontTop + 39);
  ctx.restore();
}

// ---- 敵メサイア名称情報（ロックオンした目標がメサイア＝ライバル機・対人VS の相手のとき）----
// 目標の近く（ロックオンの◇の右上）から、折れ曲がった細い線（鍵形のコネクター）を引き、その先にエンブレム・パイロット名・メサイア名。
// 視界をなるべく塞がないよう、背景の板は付けず、小さめの文字に暗い縁取りだけ。位置・大きさ・濃さ（元は 80%）は HUDエディタの「敵の名前」（foe_name）。
// 画面の右端に近いときは左側へ折り返す。エンブレムの絵は 15-pilot-profile.js の PILOT_EMBLEMS を画像にして使い回す
const foeInfoBox = { dir: 1, x: 0, y: 0, w: 0, h: 0 };      // 描いた範囲（HUDエディタの枠）
const ENEMY_MESSIAH_INFO_DIAG = 16;      // コネクターの斜めの部分（px）
const ENEMY_MESSIAH_INFO_RUN = 14;       // 水平の部分（px）
const ENEMY_MESSIAH_EMBLEM_PX = 22;
const _emblemImageCache = new Map();
// 起動時に全エンブレムの画像を作っておく（初めてロックオンした瞬間に絵が間に合わないため）
setTimeout(() => { for (let i = 0; i < PILOT_EMBLEMS.length; i++) getEmblemImage(i); }, 0);
function getEmblemImage(index, colorHex = '#bae6fd', accentHex = '#fbbf24') {
  const key = `${index}|${colorHex}|${accentHex}`;
  let img = _emblemImageCache.get(key);
  if (img) return img;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-32 -32 64 64" width="128" height="128" color="${colorHex}" fill="${colorHex}">` +
    `<style>.em-a{fill:${accentHex}}</style>${emblemMarkup(index)}</svg>`;
  img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  _emblemImageCache.set(key, img);
  return img;
}
function drawEnemyMessiahInfo(ctx, e, sx, sy, boxR, cssW) {
  const p = e.profile;
  if (!p) return;
  const flip = sx > cssW - 150;   // 右端に近いときは左へ
  const V = getHudPart('foe_name'), S = V.s;
  const dir = flip ? -1 : 1;
  const ax = sx + dir * boxR * 0.72, ay = sy - boxR * 0.72;
  const bx = ax + dir * (ENEMY_MESSIAH_INFO_DIAG + V.x), by = ay - ENEMY_MESSIAH_INFO_DIAG + V.y;
  const cx = bx + dir * ENEMY_MESSIAH_INFO_RUN;
  ctx.save();
  ctx.globalAlpha = hudAlpha(V.a);
  // コネクター（根元に小さな点、斜め → 水平に折れる）。暗い太線を下に敷いて、明るい背景でも見えるようにする（光彩ではない）
  const path = () => { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, by); };
  ctx.strokeStyle = bmRgba('slate-950', 0.85);
  ctx.lineWidth = 3;
  path(); ctx.stroke();
  ctx.strokeStyle = bmCss('sky-200');
  ctx.lineWidth = 1;
  path(); ctx.stroke();
  ctx.fillStyle = bmCss('sky-200');
  ctx.beginPath(); ctx.arc(ax, ay, 1.6, 0, Math.PI * 2); ctx.fill();
  // エンブレム（コネクターの先）と名前（文字は暗い縁取り）
  const em = ENEMY_MESSIAH_EMBLEM_PX * S;
  const img = getEmblemImage(p.emblem);
  const emX = flip ? cx - 3 - em : cx + 3;
  if (img.complete && img.naturalWidth > 0) ctx.drawImage(img, emX, by - em / 2, em, em);
  const tx0 = flip ? emX - 4 : emX + em + 4;
  ctx.textAlign = flip ? 'right' : 'left';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = bmRgba('slate-950', 0.85);
  ctx.lineWidth = 2.5;
  let tw = 0;
  for (const [text, font, dy, color] of [[p.pilot, `700 ${9 * S}px`, -2, 'slate-300'], [p.mech, `900 ${11 * S}px`, 10, 'white']]) {
    ctx.font = `${font} -apple-system, sans-serif`;
    ctx.strokeText(text, tx0, by + dy * S);
    ctx.fillStyle = bmCss(color);
    ctx.fillText(text, tx0, by + dy * S);
    tw = Math.max(tw, ctx.measureText(text).width);
  }
  ctx.restore();
  const far = tx0 + dir * tw, near = flip ? emX + em : emX;
  Object.assign(foeInfoBox, { dir, x: Math.min(near, far), y: by - em / 2, w: Math.abs(far - near), h: em + 2 * S });
}

// ---- カバーショット（カバー中＝遮蔽物越しに撃てるあいだ）------------------------------------------------------------
// 接触している遮蔽物の画面上の輪郭を光らせ、鍵形のコネクターで「SHOOT FROM COVER」を引き出す。
// 線の作りは敵メサイア名称情報（drawEnemyMessiahInfo）とそろえる。色は遮蔽物の縁と同じ emerald-400
const coverShotBox = { x: 0, y: 0, w: 0, h: 0 };      // 文字の範囲（HUDエディタの枠）
const COVER_SHOT_DIAG = 16;
const COVER_SHOT_RUN = 14;
const COVER_SHOT_TEXT_W = 128;           // 文字の幅の目安（画面の端で折り返す判定用。px）
const COVER_SHOT_FADE_TIME = 0.18;       // 出るとき・消えるときの時間（秒）
const coverShotView = { obs: null, k: 0, time: 0 };
const _coverV = new THREE.Vector3();

// 遮蔽物の箱を画面へ写した外形（凸包、反時計回りとは限らない）。カメラの後ろに回った部分は手前の面で切る
function getObstacleScreenOutline(o, cssW, cssH) {
  const near = 0.3, view = [], pts = [];
  camera.updateMatrixWorld();
  for (let i = 0; i < 8; i++) {
    _coverV.set(o.x + (i & 1 ? o.halfW : -o.halfW), i & 2 ? o.topY : o.baseY, o.z + (i & 4 ? o.halfD : -o.halfD));
    view.push(_coverV.clone().applyMatrix4(camera.matrixWorldInverse));
  }
  const add = (v) => {
    _coverV.copy(v).applyMatrix4(camera.projectionMatrix);
    pts.push({ x: (_coverV.x * 0.5 + 0.5) * cssW, y: (-_coverV.y * 0.5 + 0.5) * cssH });
  };
  for (let i = 0; i < 8; i++) {
    if (view[i].z <= -near) add(view[i]);
    for (const bit of [1, 2, 4]) {
      const j = i | bit;
      if (j === i || (view[i].z <= -near) === (view[j].z <= -near)) continue;
      add(view[i].clone().lerp(view[j], (-near - view[i].z) / (view[j].z - view[i].z)));
    }
  }
  if (pts.length < 3) return null;
  pts.sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const half = (list) => {
    const h = [];
    for (const p of list) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); }
    h.pop();
    return h;
  };
  return half(pts).concat(half(pts.slice().reverse()));
}

// 外形の、横位置 x での上側（bottom なら下側）の高さ
function getOutlineEdgeY(poly, x, bottom = false) {
  let best = NaN;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    if (x < Math.min(a.x, b.x) || x > Math.max(a.x, b.x)) continue;
    const y = Math.abs(b.x - a.x) < 1e-3 ? (bottom ? Math.max(a.y, b.y) : Math.min(a.y, b.y)) : a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
    if (!(bottom ? best > y : best < y)) best = y;
  }
  return best;
}

// sample: HUDエディタの見本の輪郭（遮蔽物の代わり）
function drawCoverShotHud(ctx, cssW, cssH, sample = null) {
  if (sample) { drawCoverShotShape(ctx, cssW, cssH, sample, 1); return; }
  const v = coverShotView;
  const on = isCoverActive(mech) && !mech.isDestroyed && gameModeState.screen === 'PLAYING';
  const dt = THREE.MathUtils.clamp(simTime - v.time, 0, 0.1);
  v.time = simTime;
  if (on) { if (v.obs !== mech.cover.obs) { v.obs = mech.cover.obs; v.k = 0; } }
  v.k = THREE.MathUtils.clamp(v.k + (on ? dt : -dt) / COVER_SHOT_FADE_TIME, 0, 1);
  if (!v.obs || v.k <= 0) { if (!on) v.obs = null; return; }
  const poly = getObstacleScreenOutline(v.obs, cssW, cssH);
  if (poly && poly.length >= 3) drawCoverShotShape(ctx, cssW, cssH, poly, v.k);
}
function drawCoverShotShape(ctx, cssW, cssH, poly, k) {
  const color = bmCss('emerald-400'), V = getHudPart('cover'), S = V.s;
  ctx.save();
  ctx.globalAlpha = hudAlpha(V.a) * k;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // 輪郭
  ctx.beginPath();
  poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = bmRgba('emerald-400', 0.07);
  ctx.fill();
  applyHudGlow(ctx, color);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.shadowBlur = 0;
  // コネクター: 縦画面は輪郭の下の辺から右下へ（上はレティクルと武器の表示に重なる）、横画面は上の辺から左上へ（下は通話の文字に重なる）。
  // 入りきらないときは反対の横向きへ
  const down = cssH > cssW;
  const minX = Math.min(...poly.map((p) => p.x)), maxX = Math.max(...poly.map((p) => p.x));
  const need = COVER_SHOT_DIAG + COVER_SHOT_RUN + 4 + COVER_SHOT_TEXT_W * S + 6;
  let dir = down ? 1 : -1, ax = THREE.MathUtils.clamp(dir > 0 ? cssW - need : need, minX, maxX);
  if (dir > 0 ? ax > cssW - need : ax < need) { dir = -dir; ax = THREE.MathUtils.clamp(dir > 0 ? cssW - need : need, minX, maxX); }
  const edgeY = getOutlineEdgeY(poly, ax, down);
  if (Number.isFinite(edgeY)) {
    const ay = THREE.MathUtils.clamp(edgeY, 60, down ? cssH * 0.76 : cssH - 60);
    const bx = ax + dir * COVER_SHOT_DIAG + V.x, by = ay + (down ? COVER_SHOT_DIAG : -COVER_SHOT_DIAG) + V.y, cx = bx + dir * COVER_SHOT_RUN;
    const path = () => { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, by); };
    ctx.strokeStyle = bmRgba('slate-950', 0.85); ctx.lineWidth = 3; path(); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = 1.2; path(); ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(ax, ay, 2, 0, Math.PI * 2); ctx.fill();
    ctx.font = `900 ${11 * S}px -apple-system, sans-serif`;
    ctx.textAlign = dir < 0 ? 'right' : 'left';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = bmRgba('slate-950', 0.85);
    ctx.lineWidth = 2.5;
    const label = tx('hud.cover_shot');
    ctx.strokeText(label, cx + dir * 4, by);
    ctx.fillText(label, cx + dir * 4, by);
    const w = ctx.measureText(label).width;
    Object.assign(coverShotBox, { x: dir < 0 ? cx - 4 - w : cx + 4, y: by - 7 * S, w, h: 14 * S });
  }
  ctx.restore();
}

// 索敵範囲（m）。敵の枠・◇・距離を表示する距離の上限。
// 将来は I.D.O.L. の固有パラメーターになる。装備した I.D.O.L. の値を返すように、ここだけを差し替える
function getSearchRange(m) {
  return MECH_PARAMS.SEARCH_RANGE;
}

// ---- 自機のゲージ（外側の円＝シールド、内側の円＝アーマー、下辺に両方の%）--------------------------------------------------
// 自機の胴の横から鍵形の線（斜め → 水平）で引き出す円環。操作している手と反対側に出し、手が変わったら反対側へ滑らせる。
// 値・色・濃さは 13-hud-arcs.js（updateArmorArcHUD・updateShieldArcHUD）、ここは位置と線だけ
const MECH_GAUGE_BODY_M = 1.18;          // 円環の位置の基準（胴の中心から横へ。m）
const MECH_GAUGE_ANCHOR = 0.45;         // 線の根元（上の基準に対する割合。0＝胴の中心）
const MECH_GAUGE_MIN_DROP = 8;          // 線の根元と円環の中心の高さの差の下限（px）。線が必ず一度曲がるようにする
const MECH_GAUGE_MIN_LEG = 6;           // 曲がり角の前後の長さの下限（px）
const MECH_GAUGE_DIAG = 14;             // 斜めの部分（px）
const MECH_GAUGE_RUN = 10;              // 水平の部分（px）
const MECH_GAUGE_MARGIN = 8;            // 画面の端との間（px）
const MECH_GAUGE_SWITCH_RATE = 9;       // 反対側へ移る速さ（1/秒）
// 円環は、線の根元（機体）の動きと視点の回転に、ばねで少し遅れて付いてくる（線の根元は機体に付いたまま、線が伸び縮みする）
const MECH_GAUGE_SPRING_FREQ = 13;      // ばねの速さ（rad/秒）。小さいほど遅れが大きい
const MECH_GAUGE_SPRING_DAMP = 0.62;    // 1 未満で、止まるときに少し行き過ぎて戻る
const MECH_GAUGE_TURN_PX = 110;         // 視点を 1rad 回したときに置いていかれる量（px）
const MECH_GAUGE_LAG_MAX = 20;          // 遅れの上限（px）
const mechGaugeView = { side: 0, time: 0, cx: 0, cy: 0, r: 0 };
const mechGaugeLag = { x: 0, y: 0, vx: 0, vy: 0, ax: 0, ay: 0, yaw: 0, pitch: 0, w: 0 };
const _mgV = new THREE.Vector3(), _mgR = new THREE.Vector3();
// ax, ay: 機体の画面上の位置。reset: 遅れを 0 に戻す（出た直後・HUDエディタ中）
function updateMechGaugeLag(ax, ay, cssW, dt, reset) {
  const g = mechGaugeLag, dir = camera.getWorldDirection(_mgR);
  const yaw = Math.atan2(-dir.x, -dir.z), pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
  const dYaw = Math.atan2(Math.sin(yaw - g.yaw), Math.cos(yaw - g.yaw)), dPitch = pitch - g.pitch;
  const dx = g.ax - ax, dy = g.ay - ay;
  // 画面の回転・再出撃などの飛びは追いかけない
  const jump = reset || g.w !== cssW || Math.hypot(dx, dy) > 90 || Math.abs(dYaw) > 0.6;
  Object.assign(g, { ax, ay, yaw, pitch, w: cssW });
  if (jump) { g.x = g.y = g.vx = g.vy = 0; return; }
  g.x += dx + dYaw * MECH_GAUGE_TURN_PX;
  g.y += dy + dPitch * MECH_GAUGE_TURN_PX;
  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, w = MECH_GAUGE_SPRING_FREQ, c = 2 * MECH_GAUGE_SPRING_DAMP * w;
  for (let i = 0; i < n; i++) {
    g.vx += (-w * w * g.x - c * g.vx) * h; g.x += g.vx * h;
    g.vy += (-w * w * g.y - c * g.vy) * h; g.y += g.vy * h;
  }
  const over = Math.hypot(g.x, g.y) / MECH_GAUGE_LAG_MAX;
  if (over > 1) { g.x /= over; g.y /= over; }
}
// 線の根元 (ax, ay) から円環（中心 cx, cy・半径 r）の縁までの点。必ず一度だけ曲がる。根元が円環に隠れているときは null
function getMechGaugeLine(ax, ay, cx, cy, r) {
  const dir = cx < ax ? -1 : 1, ex = cx - dir * r, w = dir * (ex - ax);
  if (w >= MECH_GAUGE_MIN_LEG * 2 && Math.abs(cy - ay) >= 1) {   // 斜め45度 → 水平
    return [[ax, ay], [ax + dir * THREE.MathUtils.clamp(Math.abs(cy - ay), MECH_GAUGE_MIN_LEG, w - MECH_GAUGE_MIN_LEG), cy], [ex, cy]];
  }
  // 円環が真上・真下に近いとき（HUDエディタで動かした・画面の端）: 縁までの途中を横へ折る
  const len = Math.hypot(cx - ax, cy - ay), gap = len - r;
  if (gap < 2) return null;
  const ux = (cx - ax) / len, uy = (cy - ay) / len, k = Math.min(MECH_GAUGE_DIAG, gap) * 0.5;
  return [[ax, ay], [ax + ux * gap * 0.5 - uy * k, ay + uy * gap * 0.5 + ux * k], [ax + ux * gap, ay + uy * gap]];
}
function updateMechGauge(cssW, cssH) {
  const now = performance.now(), dt = Math.min(0.05, Math.max(0, (now - mechGaugeView.time) / 1000));
  mechGaugeView.time = now;
  _mgV.set(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z);
  _mgR.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(MECH_GAUGE_BODY_M).add(_mgV);
  _mgV.project(camera);
  _mgR.project(camera);
  const show = !mech.isDestroyed && _mgV.z < 1;
  mechGauge.style.visibility = show ? 'visible' : 'hidden';
  if (!show) { mechGaugeView.side = 0; mechGaugeView.r = 0; return; }
  const target = lastHandedSide === 'LEFT' ? 1 : -1;
  const appeared = !mechGaugeView.side;
  if (appeared) mechGaugeView.side = target;
  mechGaugeView.side += (target - mechGaugeView.side) * (1 - Math.exp(-MECH_GAUGE_SWITCH_RATE * dt));
  const layout = getHudPart('gauge');   // 位置・大きさ（07b-hud-layout.js）
  const s = mechGaugeView.side, r = SHIELD_RADIUS_MAX * layout.s;
  const mx = (_mgV.x * 0.5 + 0.5) * cssW, my = (-_mgV.y * 0.5 + 0.5) * cssH;
  const body = Math.min(cssW * 0.2, Math.abs(_mgR.x - _mgV.x) * 0.5 * cssW);
  const pad = r + MECH_GAUGE_MARGIN;
  updateMechGaugeLag(mx, my, cssW, dt, appeared || hudEditor.open);
  const ax = mx + s * body * MECH_GAUGE_ANCHOR, ay = my;
  const cx = THREE.MathUtils.clamp(mx + s * body + s * (MECH_GAUGE_DIAG + MECH_GAUGE_RUN + SHIELD_RADIUS_MAX) - s * layout.x + mechGaugeLag.x, pad, cssW - pad);
  // 遅れて付いてくるあいだも、根元と同じ高さにはしない（線がまっすぐになるため）
  const drop = MECH_GAUGE_DIAG + layout.y, below = drop >= 0;
  const cy = THREE.MathUtils.clamp(ay + (below ? Math.max(MECH_GAUGE_MIN_DROP, drop + mechGaugeLag.y) : Math.min(-MECH_GAUGE_MIN_DROP, drop + mechGaugeLag.y)), pad, cssH - pad);
  Object.assign(mechGaugeView, { cx, cy, r });   // 武器の名前（15e）が避ける
  const f = (v) => v.toFixed(1);
  const pts = getMechGaugeLine(ax, ay, cx, cy, r);
  const d = pts ? 'M ' + pts.map((q) => `${f(q[0])} ${f(q[1])}`).join(' L ') : '';
  mechGaugeDot.style.visibility = pts ? '' : 'hidden';
  mechGaugeLine.setAttribute('d', d);
  mechGaugeLineShade.setAttribute('d', d);
  mechGaugeDot.setAttribute('cx', f(ax));
  mechGaugeDot.setAttribute('cy', f(ay));
  const t = `translate(${f(cx)} ${f(cy)})${layout.s !== 1 ? ` scale(${layout.s})` : ''}`;
  mechGaugeRing.setAttribute('transform', t);
  mechGaugeTexts.setAttribute('transform', t);
}

function drawOverlay2D() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = overlay2d.width / dpr;
  const cssH = overlay2d.height / dpr;
  ctx2d.clearRect(0, 0, overlay2d.width, overlay2d.height);
  ctx2d.save();
  ctx2d.scale(dpr, dpr);

  updateReticleShift(cssW, cssH);
  if (COMPASS_ENABLED && gameModeState.screen === 'PLAYING') drawCompassRing(ctx2d, cssW);
  if (alertFire.active && !(respawnView.active && respawnView.killer)) drawAlertFireRange(ctx2d, cssW, cssH);

  // 以降の2D HUD（ロックオン枠・敵マーカー・ダメージ数字など）は最大不透明度を HUD_ALPHA_MAX に制限する
  ctx2d.globalAlpha = HUD_ALPHA_MAX;

  // 撃破者を映しているあいだ（15c-respawn-view.js）は敵の枠を描かない
  const killcam = respawnView.active && respawnView.killer;
  updateMechGauge(cssW, cssH);
  drawWeaponLabels(ctx2d, cssW, cssH);   // 武器の名前（15e-weapon-labels.js）
  if (!killcam) drawCoverShotHud(ctx2d, cssW, cssH);
  if (!killcam) drawRangeOutBrackets(ctx2d, cssW, cssH);
  const searchRange = getSearchRange(mech);
  for (const e of enemies) {
    if (!e.alive || killcam) continue;
    const dist = e.pos.distanceTo(mech.pos);
    // 索敵範囲の外は表示しない（ロックオン中・警戒射撃で狙っている相手は除く）
    if (dist > searchRange && lockSystem.lockedTarget !== e && !(alertFire.active && isAlertFiringAt(e))) continue;
    const core = getEnemyCoreCenter(e);
    const proj = core.clone().project(camera);
    if (proj.z > 1.0) continue;

    const sx = (proj.x * 0.5 + 0.5) * cssW;
    const sy = (-proj.y * 0.5 + 0.5) * cssH;
    if (sx < -40 || sx > cssW + 40 || sy < -40 || sy > cssH + 40) continue;

    const isLocked = lockSystem.lockedTarget === e;
    const isVisible = isEnemyVisibleFromCamera(e);
    const boxR = isLocked ? 13 : 16; // ロック中は小さな◇（半対角 boxR）、未ロックは□（半辺 boxR）

    if (!isVisible && !isLocked) {
      ctx2d.save();
      ctx2d.strokeStyle = bmRgba('slate-400', 0.45);
      ctx2d.lineWidth = 1.2;
      ctx2d.setLineDash([3, 3]);
      ctx2d.beginPath();
      ctx2d.moveTo(sx, sy - 9);
      ctx2d.lineTo(sx + 9, sy);
      ctx2d.lineTo(sx, sy + 9);
      ctx2d.lineTo(sx - 9, sy);
      ctx2d.closePath();
      ctx2d.stroke();
      ctx2d.setLineDash([]);

      ctx2d.fillStyle = bmRgba('slate-400', 0.65);
      ctx2d.font = '700 9px -apple-system, sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.fillText(`${dist.toFixed(0)}m`, sx, sy + 18);
      ctx2d.restore();
      continue;
    }

    const isSub = alertFire.active && alertFire.subs.includes(e);
    if (isLocked) {
      drawLockDiamond(ctx2d, sx, sy, boxR, !isVisible, isAlertFiring(), getArmRangeExcess('LEFT', dist) > 0, getArmRangeExcess('RIGHT', dist) > 0);
    } else if (isSub) {
      drawAlertSubMarker(ctx2d, sx, sy, isAlertFiringAt(e), e);
    } else {
      ctx2d.save();
      ctx2d.strokeStyle = bmRgba('sky-400', 0.78);
      ctx2d.lineWidth = 1.4;
      ctx2d.strokeRect(sx - boxR, sy - boxR, boxR * 2, boxR * 2);
      ctx2d.restore();
    }

    if (isLocked) {
      const barW = 46;
      const barH = 5;
      const hpRatio = Math.max(0, e.hp / e.maxHp);
      ctx2d.fillStyle = bmRgba('slate-900', 0.85);
      ctx2d.fillRect(sx - barW / 2, sy - boxR - 14, barW, barH);
      ctx2d.fillStyle = bmCss('red-500');
      ctx2d.fillRect(sx - barW / 2, sy - boxR - 14, barW * hpRatio, barH);
      // メサイアはその上にシールド（色は残量で青→赤）
      if (e.mech && e.mech.shieldMax > 0) {
        const sr = THREE.MathUtils.clamp(e.mech.shield / e.mech.shieldMax, 0, 1);
        ctx2d.fillStyle = bmRgba('slate-900', 0.85);
        ctx2d.fillRect(sx - barW / 2, sy - boxR - 18, barW, 3);
        ctx2d.fillStyle = '#' + getShieldColor(sr).getHexString();
        ctx2d.fillRect(sx - barW / 2, sy - boxR - 18, barW * sr, 3);
      }
    }

    ctx2d.fillStyle = bmCss('slate-200');
    ctx2d.font = '700 10px -apple-system, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.fillText(`${dist.toFixed(0)}m`, sx, sy + boxR + 12);

    // 敵メサイア名称情報（ロックオン中のメサイアだけ）
    if (isLocked && e.profile) drawEnemyMessiahInfo(ctx2d, e, sx, sy, boxR, cssW);
  }

  for (const lbl of floatingLabels) {
    const proj = lbl.pos.clone().project(camera);
    if (proj.z > 1.0) continue;
    const sx = (proj.x * 0.5 + 0.5) * cssW;
    const sy = (-proj.y * 0.5 + 0.5) * cssH;
    const alpha = THREE.MathUtils.clamp(lbl.life / lbl.maxLife, 0, 1);
    ctx2d.globalAlpha = alpha * HUD_ALPHA_MAX;
    ctx2d.fillStyle = lbl.color;
    ctx2d.font = `900 ${Math.round(14 * lbl.scale)}px -apple-system, sans-serif`;
    ctx2d.textAlign = 'center';
    ctx2d.fillText(lbl.text, sx, sy);
  }
  ctx2d.globalAlpha = HUD_ALPHA_MAX;

  const hitArcRadius = Math.min(138, Math.min(cssW, cssH) * 0.36);
  for (const ind of hitIndicators) {
    const toSrc = ind.sourcePos.clone().sub(mech.pos);
    const srcYaw = Math.atan2(-toSrc.x, -toSrc.z);
    const relAngle = mech.yaw - srcYaw;
    const alpha = THREE.MathUtils.clamp(ind.life / ind.maxLife, 0, 1);
    ctx2d.save();
    ctx2d.translate(cssW * layoutState.currentReticleFracX, cssH * 0.5);
    ctx2d.rotate(relAngle);
    ctx2d.strokeStyle = `rgba(239, 68, 68, ${(alpha * 0.85).toFixed(3)})`;
    ctx2d.lineWidth = 6;
    ctx2d.beginPath();
    ctx2d.arc(0, 0, hitArcRadius, -Math.PI * 0.62, -Math.PI * 0.38);
    ctx2d.stroke();
    ctx2d.restore();
  }

  // 6方向ラジアル換装中：クロスヘアを原点としたカーソル＆カギ線コネクタ演出
  if (radialState.menuOpen) {
    const canvasRect = threeCanvas.getBoundingClientRect();
    const overlayRect = overlay2d.getBoundingClientRect();
    const ox = overlayRect.left || 0;
    const oy = overlayRect.top || 0;
    const cx = (canvasRect.left + canvasRect.width * layoutState.currentReticleFracX) - ox;
    const cy = (canvasRect.top + canvasRect.height * 0.5) - oy;
    const radius = Math.min(138, Math.max(114, Math.min(cssW, cssH) * 0.34));
    const curX = Number.isFinite(radialState.cursorX) ? (radialState.cursorX - ox) : cx;
    const curY = Number.isFinite(radialState.cursorY) ? (radialState.cursorY - oy) : cy;
    const curDx = curX - cx;
    const curDy = curY - cy;
    const curDist = Math.hypot(curDx, curDy);
    const activeSlot = radialState.highlightedSlot;
    const activeSpec = activeSlot !== null ? getRadialSpecs()[activeSlot] : null;
    const hasActiveSlot = Boolean(activeSpec);

    ctx2d.save();
    ctx2d.strokeStyle = bmRgba('slate-400', 0.25);
    ctx2d.lineWidth = 1.2;
    ctx2d.setLineDash([4, 4]);
    ctx2d.beginPath();
    ctx2d.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx2d.stroke();
    ctx2d.setLineDash([]);

    if (hasActiveSlot) {
      const accent = activeSpec.arm === 'RIGHT' ? bmCss('orange-400') : bmCss('sky-400');
      const rad = ((activeSpec.angleDeg - 90) * Math.PI) / 180;
      const nodeX = cx + Math.cos(rad) * radius;
      const nodeY = cy + Math.sin(rad) * radius;
      const dirX = activeSpec.arm === 'RIGHT' ? 1 : -1;
      const elbowX = cx + dirX * Math.max(34, Math.min(radius - 28, Math.abs(curDx) || 56));
      const elbowY = nodeY;

      // クロスヘア原点 → カギ線折れ点 → 対象武器スロットへ接続
      ctx2d.strokeStyle = accent;
      ctx2d.lineWidth = 2.4;
      ctx2d.lineJoin = 'round';
      ctx2d.lineCap = 'round';
      applyHudGlow(ctx2d, accent);
      ctx2d.beginPath();
      ctx2d.moveTo(cx, cy);
      ctx2d.lineTo(elbowX, elbowY);
      ctx2d.lineTo(nodeX, nodeY);
      ctx2d.stroke();
      ctx2d.shadowBlur = 0;

      ctx2d.fillStyle = bmCss('white');
      ctx2d.beginPath();
      ctx2d.arc(elbowX, elbowY, 3.4, 0, Math.PI * 2);
      ctx2d.fill();

      ctx2d.fillStyle = accent;
      ctx2d.beginPath();
      ctx2d.arc(nodeX, nodeY, 5.2, 0, Math.PI * 2);
      ctx2d.fill();
    } else if (curDist > 1e-4) {
      const tipX = cx + (curDx / curDist) * Math.min(radius, curDist);
      const tipY = cy + (curDy / curDist) * Math.min(radius, curDist);
      ctx2d.strokeStyle = bmRgba('yellow-300', 0.65);
      ctx2d.lineWidth = 1.6;
      ctx2d.beginPath();
      ctx2d.moveTo(cx, cy);
      ctx2d.lineTo(tipX, tipY);
      ctx2d.stroke();

      ctx2d.fillStyle = bmCss('yellow-300');
      ctx2d.beginPath();
      ctx2d.arc(tipX, tipY, 3.8, 0, Math.PI * 2);
      ctx2d.fill();
    }
    ctx2d.restore();
  }

  const now = performance.now();
  if (isStationaryLongTapCandidate(now) && input.longTapPreview) {
    const elapsed = now - input.startTime;
    const p = THREE.MathUtils.clamp(
      (elapsed - LONG_TAP_GAUGE_DELAY) / Math.max(1, LONG_TAP_DURATION - LONG_TAP_GAUGE_DELAY),
      0,
      1
    );
    const fadeIn = THREE.MathUtils.clamp((elapsed - LONG_TAP_GAUGE_DELAY) / 55, 0, 1);
    const accentHex = bmCss('sky-400');
    const accentRgb = '56, 189, 248';
    const pt = toCanvasLocal(input.startX, input.startY);
    const tx = pt.x;
    const ty = pt.y;
    const { gx, gy, radius } = computeLongTapGaugeAnchor(tx, ty, cssW, cssH);

    ctx2d.save();
    ctx2d.globalAlpha = fadeIn * HUD_ALPHA_MAX;

    ctx2d.strokeStyle = `rgba(${accentRgb}, 0.65)`;
    ctx2d.lineWidth = 1.4;
    ctx2d.setLineDash([3, 3]);
    ctx2d.beginPath();
    ctx2d.moveTo(tx, ty);
    ctx2d.lineTo(gx, gy + (gy < ty ? radius : -radius));
    ctx2d.stroke();
    ctx2d.setLineDash([]);

    ctx2d.fillStyle = accentHex;
    ctx2d.beginPath();
    ctx2d.arc(tx, ty, 3.2, 0, Math.PI * 2);
    ctx2d.fill();

    ctx2d.fillStyle = bmRgba('panel-bg', 0.84);
    ctx2d.beginPath();
    ctx2d.arc(gx, gy, radius, 0, Math.PI * 2);
    ctx2d.fill();

    ctx2d.strokeStyle = bmRgba('slate-400', 0.28);
    ctx2d.lineWidth = 4.2;
    ctx2d.beginPath();
    ctx2d.arc(gx, gy, radius - 3, 0, Math.PI * 2);
    ctx2d.stroke();

    ctx2d.strokeStyle = accentHex;
    ctx2d.lineWidth = 4.5;
    ctx2d.lineCap = 'round';
    applyHudGlow(ctx2d, accentHex);
    ctx2d.beginPath();
    ctx2d.arc(gx, gy, radius - 3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
    ctx2d.stroke();
    ctx2d.shadowBlur = 0;

    ctx2d.fillStyle = accentHex;
    ctx2d.font = '900 9px -apple-system, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.textBaseline = 'middle';
    ctx2d.fillText('BRAKE', gx, gy - 5);

    ctx2d.fillStyle = bmCss('slate-200');
    ctx2d.font = '800 10px -apple-system, sans-serif';
    ctx2d.fillText(`${Math.round(p * 100)}%`, gx, gy + 7);
    ctx2d.restore();
  }

  if (longTapPulse) {
    const ratio = THREE.MathUtils.clamp(longTapPulse.life / longTapPulse.maxLife, 0, 1);
    const progress = 1.0 - ratio;
    const { gx, gy, radius } = computeLongTapGaugeAnchor(longTapPulse.x, longTapPulse.y, cssW, cssH);
    const pulseColor = '56, 189, 248';
    ctx2d.save();
    ctx2d.strokeStyle = `rgba(${pulseColor}, ${(ratio * 0.9).toFixed(3)})`;
    ctx2d.lineWidth = 3.0 * ratio + 1.0;
    ctx2d.beginPath();
    ctx2d.arc(gx, gy, radius + progress * 22, 0, Math.PI * 2);
    ctx2d.stroke();
    ctx2d.restore();
  }

  if (touchVizEnabled) {
    drawTouchInputVisualizer(ctx2d);
  }

  if (destroyFlashTimer > 0) {
    const ratio = destroyFlashTimer / DESTROY_FLASH_DURATION;
    ctx2d.fillStyle = `rgba(220, 38, 38, ${(ratio * 0.42).toFixed(3)})`;
    ctx2d.fillRect(0, 0, cssW, cssH);
  }

  ctx2d.restore();
}


// ---- 警戒射撃（13-combat-update.js の alertFire）--------------------------------------------------------
// 警戒射撃範囲: レティクルと同じ見た目（sky-400 の細い円・共通の光彩）で、点線の大きな円。上下左右に小さな目盛り
const ALERT_MAIN_SUPPRESSED_ALPHA = 0.4;   // サブターゲットを撃っているあいだのメインターゲットの◇
const ALERT_SUB_HALF = 15;                 // サブターゲットのマーカーの大きさ（半辺 px）
const ALERT_SUB_CORNER = 6;                // 角の長さ（px）
// ロックオンしていない間（captureRing）は、この円がメインターゲットを捕まえる円になるので、
// レティクルのロックオン範囲の円と同じ光彩を付ける（レティクルの円の光彩は消す。css の .reticle-box.alert-capture）
function drawAlertFireRange(ctx, cssW, cssH) {
  const cx = cssW * layoutState.currentReticleFracX + reticleShift.x, cy = cssH * 0.5 + reticleShift.y, r = alertFire.radiusPx;
  if (!(r > 0)) return;
  ctx.save();
  ctx.globalAlpha = HUD_ALPHA_MAX;
  ctx.strokeStyle = bmRgba('sky-400', 0.42);
  ctx.lineWidth = 1.2;
  ctx.setLineDash([6, 7]);
  if (alertFire.captureRing) {
    applyHudGlow(ctx, bmCss('sky-400'));
    ctx.strokeStyle = bmRgba('sky-400', 0.55);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([]);
  }
  // 点線と目盛りは一定の速さで回り続ける（alertFire.spin）
  ctx.lineDashOffset = -alertFire.spin * r;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.strokeStyle = bmRgba('sky-400', 0.7);
  ctx.beginPath();
  for (let k = 0; k < 4; k++) {
    const a = alertFire.spin + k * Math.PI / 2, dx = Math.cos(a), dy = Math.sin(a);
    ctx.moveTo(cx + dx * (r - 6), cy + dy * (r - 6));
    ctx.lineTo(cx + dx * (r + 6), cy + dy * (r + 6));
  }
  ctx.stroke();
  ctx.restore();
}
// サブターゲットのマーカー: 四隅のかぎ括弧と中心の小さな点。撃っているあいだは赤
// 撃っているあいだは、その相手を撃っている腕の照準マーカーもここに出す
function drawAlertSubMarker(ctx, sx, sy, attacking, e) {
  const h = ALERT_SUB_HALF, c = ALERT_SUB_CORNER;
  ctx.save();
  ctx.globalAlpha = HUD_ALPHA_MAX;
  ctx.strokeStyle = attacking ? bmCss('red-500') : bmRgba('sky-300', 0.9);
  ctx.lineWidth = attacking ? 2 : 1.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [ax, ay] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = sx + ax * h, y = sy + ay * h;
    ctx.moveTo(x, y - ay * c); ctx.lineTo(x, y); ctx.lineTo(x - ax * c, y);
  }
  ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle;
  ctx.beginPath();
  ctx.arc(sx, sy, attacking ? 2.4 : 1.6, 0, Math.PI * 2);
  ctx.fill();
  if (attacking) {
    for (const [key, st] of [['LEFT', lockSystem.left], ['RIGHT', lockSystem.right]]) {
      if (alertFire.arms[key].sub && alertFire.arms[key].target === e) drawAimMarker(ctx, key, st, sx, sy, h + 9);
    }
  }
  ctx.restore();
}
