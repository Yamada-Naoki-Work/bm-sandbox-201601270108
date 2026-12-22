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
const COMPASS_OPACITY = 0.5;           // コンパス全体の不透明度（半透明）
const COMPASS_TICK_COUNT = 60;
const COMPASS_VISIBLE_HALF_DEG = 58;   // これより正面から外れた目盛りは描かない（円環の後ろ側）
const COMPASS_FRONT_TOP_Y = 34;        // 円環の最前面（正面）の目盛り上端の画面Y(px)
const COMPASS_RING_RISE_PX = 34;       // 正面と地平線（円環の消失基準）の間の画面距離(px)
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
// ロックオン表示  ＜◇＞
//   ◇   : ロックオン成立のしるし。成立した時点で細い赤線で描く（遮られているときは破線）
//   ＜＞ : 左「＜」= 左腕、右「＞」= 右腕の照準合わせ（firstShotRatio 0→1）。
//          始まる前は青（ロックオン前の□と同じ色）。経過とともに先端（上下の中央）から上下の端へ向かって赤くなり
//          （青との境目に白い点）、完了で全体が赤。
//          リコイル中は◇から水平外側へはじかれ、リコイル終了の時点で元の位置に戻る。
// ---------------------------------------------------------------------------
const LOCK_HUD_LINE_WIDTH = 1.4;        // ◇と＜＞の線の太さ（他のHUDと同じ細線）
const LOCK_CHEVRON_GAP = 5;             // ◇の左右の頂点から＜＞の先端までの距離(px)
const LOCK_CHEVRON_WIDTH = 6;           // ＜＞の横幅(px)
const LOCK_CHEVRON_HALF_HEIGHT = 10;    // ＜＞の上下の半分の高さ(px)
const LOCK_CHEVRON_KICK = 8;            // リコイルではじかれる最大距離(px)
const LOCK_CHEVRON_KICK_OUT = 0.15;     // リコイル時間のうち、はじかれて外へ出るまでの割合（残りで戻る）

// リコイルの経過（0→1）から、＜＞が外側へずれる量（px）を返す。最初に素早く外へ跳ね、リコイル終了でちょうど 0 に戻る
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

// ＜ または ＞ を1つ描く。tipX は先端（◇側と反対を向く頂点）の x、dir は外向き（＜ = -1、＞ = +1）
//   照準合わせ前: 青（ロックオン前の□と同じ色）
//   照準合わせ中: 先端から上下の端へ赤が伸び、青との境目に白い点を置く
//   完了: 全体が赤
const LOCK_CHEVRON_EDGE_DOT_RADIUS = 1.0;   // 青と赤の境目の白い点の半径(px)

function drawLockChevron(ctx, tipX, cy, dir, ratio) {
  const endX = tipX - dir * LOCK_CHEVRON_WIDTH;
  const h = LOCK_CHEVRON_HALF_HEIGHT;
  const pointAt = (toY, t) => [tipX + (endX - tipX) * t, cy + (toY - cy) * t];
  const arm = (toY, t) => {
    const [x, y] = pointAt(toY, t);
    ctx.moveTo(tipX, cy);
    ctx.lineTo(x, y);
  };
  // 下地（青）
  ctx.strokeStyle = bmRgba('sky-400', 0.78);
  ctx.beginPath();
  arm(cy - h, 1);
  arm(cy + h, 1);
  ctx.stroke();
  // 照準合わせの進捗（赤）: 先端から上下の端へ伸びる
  const t = THREE.MathUtils.clamp(ratio, 0, 1);
  if (t > 0) {
    ctx.strokeStyle = bmCss('red-500');
    ctx.beginPath();
    arm(cy - h, t);
    arm(cy + h, t);
    ctx.stroke();
  }
  // 青と赤の境目（照準合わせ中だけ）
  if (t > 0 && t < 1) {
    ctx.fillStyle = bmRgba('white', 0.95);
    [cy - h, cy + h].forEach((toY) => {
      const [x, y] = pointAt(toY, t);
      ctx.beginPath();
      ctx.arc(x, y, LOCK_CHEVRON_EDGE_DOT_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

// suppressed: 警戒射撃でサブターゲットを撃っているあいだ（メインターゲットの◇はオレンジ・半透明）
function drawLockDiamond(ctx, cx, cy, r, occluded, suppressed = false) {
  const lRatio = lockSystem.left.firstShotRatio ?? 0;
  const rRatio = lockSystem.right.firstShotRatio ?? 0;
  ctx.save();
  ctx.globalAlpha = suppressed ? ALERT_MAIN_SUPPRESSED_ALPHA : HUD_ALPHA_MAX;
  ctx.lineWidth = LOCK_HUD_LINE_WIDTH;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (occluded) ctx.setLineDash([4, 3]);

  // ◇（ロックオン成立）
  ctx.strokeStyle = suppressed ? bmCss('orange-400') : bmCss('red-500');
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.stroke();

  // ＜＞（左腕・右腕の照準合わせとリコイル）。警戒射撃中は撃っているサブターゲットの側に出すので、ここでは出さない
  ctx.setLineDash([]);
  if (suppressed) { ctx.restore(); return; }
  const leftTip = cx - r - LOCK_CHEVRON_GAP - LOCK_CHEVRON_WIDTH - getLockChevronKick(lockSystem.left);
  const rightTip = cx + r + LOCK_CHEVRON_GAP + LOCK_CHEVRON_WIDTH + getLockChevronKick(lockSystem.right);
  drawLockChevron(ctx, leftTip, cy, -1, lRatio);
  drawLockChevron(ctx, rightTip, cy, 1, rRatio);
  ctx.restore();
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
  ctx.globalAlpha = COMPASS_OPACITY;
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
// 視界をなるべく塞がないよう、背景の板は付けず、小さめの文字に暗い縁取りだけ。不透明度は 80%（ENEMY_MESSIAH_INFO_ALPHA）。
// 画面の右端に近いときは左側へ折り返す。エンブレムの絵は 15-pilot-profile.js の PILOT_EMBLEMS を画像にして使い回す
const ENEMY_MESSIAH_INFO_ALPHA = 0.8;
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
  const i = Math.max(0, Math.min(PILOT_EMBLEMS.length - 1, index | 0));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-32 -32 64 64" width="128" height="128" color="${colorHex}" fill="${colorHex}">` +
    `<style>.em-a{fill:${accentHex}}</style>${PILOT_EMBLEMS[i]}</svg>`;
  img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  _emblemImageCache.set(key, img);
  return img;
}
function drawEnemyMessiahInfo(ctx, e, sx, sy, boxR, cssW) {
  const p = e.profile;
  if (!p) return;
  const flip = sx > cssW - 150;   // 右端に近いときは左へ
  const dir = flip ? -1 : 1;
  const ax = sx + dir * boxR * 0.72, ay = sy - boxR * 0.72;
  const bx = ax + dir * ENEMY_MESSIAH_INFO_DIAG, by = ay - ENEMY_MESSIAH_INFO_DIAG;
  const cx = bx + dir * ENEMY_MESSIAH_INFO_RUN;
  ctx.save();
  ctx.globalAlpha = ENEMY_MESSIAH_INFO_ALPHA;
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
  const em = ENEMY_MESSIAH_EMBLEM_PX;
  const img = getEmblemImage(p.emblem);
  const emX = flip ? cx - 3 - em : cx + 3;
  if (img.complete && img.naturalWidth > 0) ctx.drawImage(img, emX, by - em / 2, em, em);
  const tx0 = flip ? emX - 4 : emX + em + 4;
  ctx.textAlign = flip ? 'right' : 'left';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = bmRgba('slate-950', 0.85);
  ctx.lineWidth = 2.5;
  ctx.font = '700 9px -apple-system, sans-serif';
  ctx.strokeText(p.pilot, tx0, by - 2);
  ctx.fillStyle = bmCss('slate-300');
  ctx.fillText(p.pilot, tx0, by - 2);
  ctx.font = '900 11px -apple-system, sans-serif';
  ctx.strokeText(p.mech, tx0, by + 10);
  ctx.fillStyle = bmCss('white');
  ctx.fillText(p.mech, tx0, by + 10);
  ctx.restore();
}

function drawOverlay2D() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = overlay2d.width / dpr;
  const cssH = overlay2d.height / dpr;
  ctx2d.clearRect(0, 0, overlay2d.width, overlay2d.height);
  ctx2d.save();
  ctx2d.scale(dpr, dpr);

  if (COMPASS_ENABLED && gameModeState.screen === 'PLAYING') drawCompassRing(ctx2d, cssW);
  if (alertFire.active && !(respawnView.active && respawnView.killer)) drawAlertFireRange(ctx2d, cssW, cssH);

  // 以降の2D HUD（ロックオン枠・敵マーカー・ダメージ数字など）は最大不透明度を HUD_ALPHA_MAX に制限する
  ctx2d.globalAlpha = HUD_ALPHA_MAX;

  // 撃破者を映しているあいだ（15c-respawn-view.js）は敵の枠を描かない
  const killcam = respawnView.active && respawnView.killer;
  for (const e of enemies) {
    if (!e.alive || killcam) continue;
    const core = getEnemyCoreCenter(e);
    const proj = core.clone().project(camera);
    if (proj.z > 1.0) continue;

    const sx = (proj.x * 0.5 + 0.5) * cssW;
    const sy = (-proj.y * 0.5 + 0.5) * cssH;
    if (sx < -40 || sx > cssW + 40 || sy < -40 || sy > cssH + 40) continue;

    const isLocked = lockSystem.lockedTarget === e;
    const isVisible = isEnemyVisibleFromCamera(e);
    const dist = e.pos.distanceTo(mech.pos);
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
      drawLockDiamond(ctx2d, sx, sy, boxR, !isVisible, isAlertFiring());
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
    const activeSpec = activeSlot !== null ? RADIAL_CLOCK_SPECS[activeSlot] : null;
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
  const cx = cssW * layoutState.currentReticleFracX, cy = cssH * 0.5, r = alertFire.radiusPx;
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
// 撃っているあいだは、その相手を撃っている腕の照準合わせ（＜＞）もここに出す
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
    ctx.lineWidth = LOCK_HUD_LINE_WIDTH;
    if (alertFire.arms.LEFT.sub && alertFire.arms.LEFT.target === e) {
      drawLockChevron(ctx, sx - h - LOCK_CHEVRON_GAP - LOCK_CHEVRON_WIDTH - getLockChevronKick(lockSystem.left), sy, -1, lockSystem.left.firstShotRatio ?? 0);
    }
    if (alertFire.arms.RIGHT.sub && alertFire.arms.RIGHT.target === e) {
      drawLockChevron(ctx, sx + h + LOCK_CHEVRON_GAP + LOCK_CHEVRON_WIDTH + getLockChevronKick(lockSystem.right), sy, 1, lockSystem.right.firstShotRatio ?? 0);
    }
  }
  ctx.restore();
}
