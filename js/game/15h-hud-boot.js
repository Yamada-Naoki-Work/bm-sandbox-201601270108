// ============================================================================
// 15h-hud-boot.js
// 出撃（試合開始）と再出撃のときに、照準・ゲージ・武器の HUD を順番に立ち上げる演出（撃破から再出撃まで、これらは消えている。15c-respawn-view.js の body.mech-down）
//  1. 照準の中心から光の線が左右へ走り、四隅のかぎ括弧が回りながら集まって、照準の円と十字が組み上がる
//  2. 左右の武器とブーストの弧が満ちる
//  3. 機体から線が伸びて自機ゲージが開き、シールドとアーマーが 0% から今の値まで上がる
//  4. 機体の武器から線が伸び、名前が1文字ずつ出る。SWAP ボタンが開き、「-ENGAGE-」で締める
//  - 見た目だけ。ゲージの本当の値・操作できるまでの時間には触らない（表示する値に getHudBootFill を掛けるだけ）
//  - HTML・SVG の部品の動きは css の body.hud-boot、キャンバスの部品はここと 15e（drawWeaponLabel の grow）
//  - 時刻の割り当ては HUD_BOOT。css の animation-delay とそろえる。css の動きの時計も hudBoot.t に合わせる（試合開始の重いフレームで、css だけ先に進まないように）
//  - マップや射出の有無に関係なく出す。指の癖の調整・操作テストは出撃ではないので出さない
//  - テストは window.BM_SKIP_HUD_BOOT = true で飛ばす（tests/smoke.js の openPage）
// 主な定義: hudBoot, startHudBoot, stopHudBoot, updateHudBoot, getHudBootFill, getHudBootGrow, drawHudBoot
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const HUD_BOOT = {      // [始まり, 長さ]（秒）
  line: [0.0, 0.5], brackets: [0.1, 0.55], ticks: [0.3, 0.75], markers: [0.8, 0], arms: [0.4, 0.55], boost: [0.55, 0.55],
  shield: [0.8, 0.6], armor: [0.9, 0.6], names: [0.6, 0.4], pulse: [1.15, 0.45], word: [0.95, 0.85], end: [1.8, 0]
};
const HUD_BOOT_NAME_STEP = 0.09;      // 武器の名前を1つずつ遅らせる時間（秒）
const hudBoot = { on: false, t: 0, anims: null };      // anims: css の動き（Animation）

const hudBootK = (key) => { const [a, d] = HUD_BOOT[key]; return THREE.MathUtils.clamp((hudBoot.t - a) / (d || 1e-6), 0, 1); };
const hudBootEase = (k) => 1 - Math.pow(1 - k, 3);

// 自機が出撃した瞬間（再出撃は 14-simulation.js の updatePlayerRespawn、試合開始は 16-app-ui.js の startMode）
function startHudBoot() {
  stopHudBoot();
  if (window.BM_SKIP_HUD_BOOT) return;
  hudBoot.on = true; hudBoot.t = 0;
  // 0 から満ちるように、表示中の値を空にする（減ったとみなして点滅させない）
  syncArmorHudImmediate(0);
  Object.assign(shieldHudState, { prev: 0, hold: 0, hit: 0 });
  Object.assign(curvedGaugeChangeState, { leftPrev: 0, rightPrev: 0, boostPrev: 0 });
  Object.assign(boostTrailState, { display: 0, flash: 0 });
  void document.body.offsetWidth;      // 途中からのやり直しでも、css の動きを始めから
  document.body.classList.add('hud-boot');
  hudBoot.anims = document.getAnimations ? document.getAnimations().filter((a) => /^hudBoot/.test(a.animationName || '')) : [];
  for (const a of hudBoot.anims) { a.pause(); a.currentTime = 0; }
}
function stopHudBoot() {
  hudBoot.on = false; hudBoot.anims = null;
  document.body.classList.remove('hud-boot');
}
// 描画ごと（17-main-loop.js）
function updateHudBoot(frameDt) {
  if (!hudBoot.on) return;
  hudBoot.t += frameDt;
  if (hudBoot.t >= HUD_BOOT.end[0] || mech.isDestroyed || gameModeState.screen !== 'PLAYING') { stopHudBoot(); return; }
  for (const a of hudBoot.anims) a.currentTime = hudBoot.t * 1000;
}
// 弧とゲージに見せる値に掛ける割合。part: 'arms' | 'boost' | 'shield' | 'armor'
function getHudBootFill(part) { return hudBoot.on ? hudBootEase(hudBootK(part)) : 1; }
// i 番目の武器の名前の、線と文字の出具合（0〜1）
function getHudBootGrow(i) {
  return hudBoot.on ? THREE.MathUtils.clamp((hudBoot.t - HUD_BOOT.names[0] - i * HUD_BOOT_NAME_STEP) / HUD_BOOT.names[1], 0, 1) : 1;
}
// 敵の枠などを出してよいか（照準が組み上がってから）
function isHudBootReady() { return !hudBoot.on || hudBoot.t >= HUD_BOOT.markers[0]; }

function drawHudBoot(ctx, cssW, cssH) {
  if (!hudBoot.on) return;
  const cx = cssW * layoutState.currentReticleFracX + reticleShift.x, cy = cssH * 0.5 + reticleShift.y;
  const alpha = (k) => { ctx.globalAlpha = HUD_ALPHA_MAX * THREE.MathUtils.clamp(k, 0, 1); };
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = bmCss('sky-200'); ctx.fillStyle = bmCss('sky-200');
  ctx.lineCap = 'round';
  // 光の線: 中心から左右へ走り、内側から消えていく
  const l = hudBootK('line');
  if (l < 1) {
    const reach = Math.min(cssW * 0.42, 260), out = reach * hudBootEase(Math.min(1, l / 0.6)), tail = reach * hudBootEase(Math.max(0, (l - 0.4) / 0.6));
    alpha(1.2 - l);
    applyHudGlow(ctx, 'sky-400');
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const d of [-1, 1]) { ctx.moveTo(d * tail, 0); ctx.lineTo(d * out, 0); }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  // かぎ括弧: 外から回りながら集まり、円の外で止まって消える
  const b = hudBootK('brackets'), bOut = THREE.MathUtils.clamp((hudBoot.t - 0.75) / 0.25, 0, 1);
  if (b > 0 && bOut < 1) {
    const e = hudBootEase(b), r = THREE.MathUtils.lerp(150, 40, e), c = 13;
    ctx.save();
    ctx.rotate((1 - e) * -Math.PI * 0.5);
    alpha(Math.min(1, b * 3) * (1 - bOut));
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(x * r, y * (r - c)); ctx.lineTo(x * r, y * r); ctx.lineTo(x * (r - c), y * r); }
    ctx.stroke();
    ctx.restore();
  }
  // 目盛りの輪: 上から左右へ分かれて並び、外へ広がって消える
  const k = hudBootK('ticks');
  if (k > 0 && k < 1) {
    const N = 24, shown = hudBootEase(Math.min(1, k / 0.6)) * N, away = Math.max(0, (k - 0.6) / 0.4), r = 52 + 26 * away * away;
    alpha(1 - away);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < shown; i++) for (const d of i ? [-1, 1] : [1]) {
      const a = -Math.PI / 2 + d * i * Math.PI / N, len = i % 6 === 0 ? 9 : 4;
      ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); ctx.lineTo(Math.cos(a) * (r + len), Math.sin(a) * (r + len));
    }
    ctx.stroke();
  }
  // 締め: 円から広がる輪と「-ENGAGE-」（字間が詰まりながら出て、消える）
  const p = hudBootK('pulse');
  if (p > 0 && p < 1) {
    alpha(1 - p);
    applyHudGlow(ctx, 'sky-400');
    ctx.lineWidth = 2.5 * (1 - p) + 0.5;
    ctx.beginPath(); ctx.arc(0, 0, 32 + 70 * hudBootEase(p), 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
  }
  const w = hudBootK('word');
  if (w > 0 && w < 1) {
    const text = [...tx('hud.boot_engage')], gap = 9 + 16 * (1 - hudBootEase(Math.min(1, w / 0.45)));
    alpha(Math.min(1, w / 0.2) * Math.min(1, (1 - w) / 0.3));
    ctx.font = '900 15px -apple-system, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.strokeStyle = bmRgba('slate-950', 0.85); ctx.lineWidth = 3;
    const ws = text.map((q) => ctx.measureText(q).width), total = ws.reduce((q, v) => q + v, 0) + (gap - 6) * (text.length - 1);
    let x = -total / 2;
    text.forEach((q, i) => { ctx.strokeText(q, x + ws[i] / 2, -78); ctx.fillText(q, x + ws[i] / 2, -78); x += ws[i] + gap - 6; });
  }
  ctx.restore();
}
