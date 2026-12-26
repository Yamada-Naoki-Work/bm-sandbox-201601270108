// ============================================================================
// 15i-vault-guide.js
// 乗り越えの案内: カバー中に、いま乗り越えられる向きだけを、機体のまわりの矢印と入力の名前で示す
//  - 前（遮蔽物が正面）＝上向きの矢印と「TAP」。手前（カメラ側）＝下向きと「下フリック」。横＝左右向きと「左フリック」「右フリック」
//  - 矢印の向き＝画面の上での指の向き。斜めを向いていて2通りできるときは、両方出す。ふさがっていて越えられない向きは出さない
//  - 角撃ちカバー（11m）で、タップで角から飛び出して前ダッシュできるときは、同じ形で「TAP 飛び出す」（向きの名前は dash）
//  - 判定は実際の入力と同じもの（11l-vault.js の getVaultPlan・getSideVaultPlan、11m の getCornerDashPlan）
// 位置・大きさ・濃さは 07b-hud-layout.js の vault（どの矢印も同じだけ動く）
// 主な定義: vaultGuide, getVaultWays, drawVaultGuide
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const VAULT_GUIDE_UP = 70;            // 機体の中心から、矢印の始まりまで（px）。上・下・左右
const VAULT_GUIDE_DASH = 100;         // 角からの飛び出し（立っているので高め。敵の名前より上）
const VAULT_GUIDE_DOWN = 62;
const VAULT_GUIDE_SIDE = 40;
const VAULT_GUIDE_SIDE_Y = 84;        // 左右の矢印の高さ（機体の中心から下へ px。武器の名前とゲージの下）
const VAULT_GUIDE_STEP = 13;          // 矢印（山形）の間隔（px）
const VAULT_GUIDE_FADE = 0.15;        // 出る・消える時間（秒）
// k: 向きごとの出ている度合い、ways: いま越えられる向き、boxes: 描いた案内 { way, x, y, w, h }
const vaultGuide = { k: { up: 0, dash: 0, down: 0, left: 0, right: 0 }, ways: [], tick: -1, time: 0, boxes: [] };

// いま乗り越えられる向き（'up' タップ・'dash' 角からの飛び出し・'down' 下フリック・'left'・'right'）
function getVaultWays(m = mech) {
  if (!isCoverActive(m) || m.vault || m.isDestroyed) return [];
  return [['up', () => getVaultPlan(m)], ['dash', () => getCornerDashPlan(m)], ['down', () => getVaultPlan(m, true)], ['left', () => getSideVaultPlan(m, -1)], ['right', () => getSideVaultPlan(m, 1)]].filter(([, plan]) => plan()).map(([way]) => way);
}

function drawVaultGuide(ctx, cssW, cssH, sample = null) {
  const G = vaultGuide, dt = THREE.MathUtils.clamp(simTime - G.time, 0, 0.1);
  G.time = simTime;
  G.boxes.length = 0;
  const on = gameModeState.screen === 'PLAYING' && !mech.isDestroyed && !isSwapMenuShown();
  if (!sample && G.tick !== simTick) { G.tick = simTick; G.ways = on ? getVaultWays() : []; }
  const V = getWeaponLabelBody(mech, cssW, cssH);
  for (const way of ['up', 'dash', 'down', 'left', 'right']) {
    const show = sample ? sample.includes(way) : on && G.ways.includes(way);
    G.k[way] = sample ? 0 : THREE.MathUtils.clamp(G.k[way] + (show ? dt : -dt) / VAULT_GUIDE_FADE, 0, 1);
    const k = sample ? (show ? 1 : 0) : G.k[way];
    if (k > 0 && V) drawVaultArrow(hudLayerCtx('vault', ctx), way, V.mx, V.my, cssW, cssH, k);
  }
}

function drawVaultArrow(ctx, way, mx, my, cssW, cssH, k) {
  const P = getHudPart('vault'), S = P.s, dx = { left: -1, right: 1 }[way] || 0, dy = { up: -1, dash: -1, down: 1 }[way] || 0, color = bmCss('emerald-400'), step = VAULT_GUIDE_STEP * S;
  // 矢印の始まり
  const x = mx + dx * VAULT_GUIDE_SIDE + P.x, y = my + (dx ? VAULT_GUIDE_SIDE_Y : way === 'dash' ? -VAULT_GUIDE_DASH : dy < 0 ? -VAULT_GUIDE_UP : VAULT_GUIDE_DOWN) + P.y;
  const alpha = (a) => { ctx.globalAlpha = hudAlpha(P.a * a) * k; };
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  // 山形を3つ。機体から外へ、順に光が流れる
  const run = (simTime * 2.2) % 1.6, wide = 13 * S, tall = 8 * S;
  for (let i = 0; i < 3; i++) {
    const cx = x + dx * i * step, cy = y + dy * i * step, lit = Math.max(0, 1 - Math.abs(run - 0.2 - i * 0.35) / 0.4);
    ctx.beginPath();
    if (dy) { ctx.moveTo(cx - wide, cy); ctx.lineTo(cx, cy + dy * tall); ctx.lineTo(cx + wide, cy); }
    else { ctx.moveTo(cx, cy - wide); ctx.lineTo(cx + dx * tall, cy); ctx.lineTo(cx, cy + wide); }
    alpha(0.5 + 0.5 * lit);
    ctx.strokeStyle = bmRgba('slate-950', 0.85); ctx.lineWidth = 7 * S; ctx.stroke();
    applyHudGlow(ctx, color);
    ctx.strokeStyle = color; ctx.lineWidth = 4 * S; ctx.stroke();
    ctx.shadowBlur = 0;
  }
  // 入力の名前（緑の札）と、何が起きるか
  const input = tx(`hud.vault_${way}`), act = way === 'dash' ? tx('hud.corner_dash_act') : tx('hud.vault_act'), H = 18 * S, pad = 6 * S, gap = 5 * S;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.font = `900 ${12 * S}px -apple-system, sans-serif`;
  const w1 = ctx.measureText(input).width + pad * 2;
  ctx.font = `800 ${11 * S}px -apple-system, sans-serif`;
  const w2 = ctx.measureText(act).width, w = w1 + gap + w2;
  const lx = THREE.MathUtils.clamp((dx ? x + dx * step : x) - w / 2, 6, cssW - 6 - w), ly = dy < 0 ? y - 2 * step - tall - 9 * S - H : dy > 0 ? y + 2 * step + tall + 9 * S : y + wide + 9 * S;
  alpha(1);
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(lx, ly, w1, H, 5 * S); ctx.fill();
  ctx.fillStyle = bmCss('slate-950');
  ctx.font = `900 ${12 * S}px -apple-system, sans-serif`;
  ctx.fillText(input, lx + pad, ly + H / 2 + 0.5);
  ctx.font = `800 ${11 * S}px -apple-system, sans-serif`;
  ctx.strokeStyle = bmRgba('slate-950', 0.85); ctx.lineWidth = 3;
  ctx.strokeText(act, lx + w1 + gap, ly + H / 2 + 0.5);
  ctx.fillStyle = bmCss('white');
  ctx.fillText(act, lx + w1 + gap, ly + H / 2 + 0.5);
  ctx.restore();
  const x0 = Math.min(lx, dx ? Math.min(x, x + dx * (2 * step + tall)) : x - wide), x1 = Math.max(lx + w, dx ? Math.max(x, x + dx * (2 * step + tall)) : x + wide);
  const y0 = dy < 0 ? ly : dy > 0 ? y : y - wide, y1 = dy < 0 ? y : ly + H;
  vaultGuide.boxes.push({ way, x: x0, y: y0, w: x1 - x0, h: y1 - y0, alpha: k });
}
