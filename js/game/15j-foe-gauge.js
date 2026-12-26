// ============================================================================
// 15j-foe-gauge.js
// ロックオンした敵メサイアのゲージ: 自機のゲージ（13-hud-arcs.js・index.html の #mechGauge）と同じ見た目と動きを、キャンバスに描く
//  - 外側の円＝シールド（色は残量で青→赤。減るほど小さくなる）、内側の輪＝アーマー（30% 未満で赤く明滅）、下に % と SHIELD・ARMOR、鍵形の線
//  - 濃さ・減ったときの点滅・文字の配置も自機と同じ値を使う（自機の側を変えれば、こちらも変わる）
//  - 敵メカ・ドローン（メサイア以外）は、これまでどおり横棒（15-overlay2d.js）
// 位置・大きさ・濃さは 07b-hud-layout.js の foe_gauge（元の位置は相手の左上）
// 主な定義: foeGauge, drawFoeGauge
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const FOE_GAUGE_OUT = 64;             // 相手の体の横の端から、円の中心まで（px）
const FOE_GAUGE_BODY_MAX = 60;        // 体の幅の上限（近いときに離れすぎないように。px）
const FOE_GAUGE_UP = 74;              // 相手の中心から上へ（px）
const newFoeGaugeState = () => ({ prev: NaN, hold: 0, hit: 0, blink: 0 });
// e: いま映している相手、shown: 表示中のシールドの割合（大きさは少し遅れて追いつく）、box: 描いた範囲（HUDエディタの枠・テスト）
const foeGauge = { e: null, time: 0, shown: 1, shield: newFoeGaugeState(), armor: newFoeGaugeState(), box: { x: 0, y: 0, w: 0, h: 0 }, last: null };

// 値の変化（13-hud-arcs.js の updateMechGaugePie と同じ規則）
function stepFoeGauge(st, ratio, dt) {
  const d = Number.isFinite(st.prev) ? ratio - st.prev : 0;
  st.hold = d < -0.00005 ? ARMOR_HOLD_ON_DAMAGE : d > 0.00002 ? Math.max(st.hold, GAUGE_CHANGE_HOLD_DURATION) : Math.max(0, st.hold - dt);
  st.hit = d < -0.00005 ? ARMOR_HOLD_ON_DAMAGE : Math.max(0, st.hit - dt);
  st.prev = ratio;
  st.blink = st.hit > 0 ? st.blink + dt : 0;
  return st.hit > 0 && Math.floor(st.blink / RING_BLINK_INTERVAL) % 2 === 1 ? RING_BLINK_DARK : 1;
}

// e: 相手（mech を持つ敵）、sx, sy・boxR: ロックオンのかぎ括弧の中心と大きさ、body: 相手の体の半分の幅（px）
function drawFoeGauge(ctx, e, sx, sy, boxR, body, cssW, cssH) {
  const G = foeGauge, m = e.mech, now = simTime, clamp = THREE.MathUtils.clamp;
  let dt = clamp(now - G.time, 0, 0.1);
  // 相手が替わった・しばらく映していなかった: 点滅させずに今の値から
  if (G.e !== e || now - G.time > 0.3 || now < G.time) { G.e = e; G.shown = NaN; dt = 0; Object.assign(G.shield, newFoeGaugeState()); Object.assign(G.armor, newFoeGaugeState()); }
  G.time = now;
  const armor = clamp(e.hp / e.maxHp, 0, 1), shield = m.shieldMax > 0 ? clamp(m.shield / m.shieldMax, 0, 1) : 0;
  const blinkS = stepFoeGauge(G.shield, shield, dt), blinkA = stepFoeGauge(G.armor, armor, dt);
  G.shown = Number.isFinite(G.shown) ? G.shown + (shield - G.shown) * (1 - Math.exp(-SHIELD_SHRINK_RATE * dt)) : shield;
  const P = getHudPart('foe_gauge'), S = P.s, R = SHIELD_RADIUS_MAX * S, pad = R + MECH_GAUGE_MARGIN;
  const cx = clamp(sx - Math.min(body, FOE_GAUGE_BODY_MAX) - FOE_GAUGE_OUT + P.x, pad, cssW - pad), cy = clamp(sy - FOE_GAUGE_UP + P.y, pad, cssH - pad);
  const changing = G.shield.hold > 0 || G.armor.hold > 0, alpha = changing ? HUD_ALPHA_MAX : P.a;
  const low = armor < ARMOR_LOW_RATIO, colorS = '#' + getShieldColor(shield).getHexString(), colorA = bmCss(low ? 'red-500' : 'emerald-400');
  ctx = hudLayerCtx('foe_gauge', ctx);
  ctx.save();
  ctx.globalAlpha = hudAlpha(alpha);
  ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  // 鍵形の線（目標の左の脇から）
  const pts = getMechGaugeLine(cx < sx ? sx - boxR : sx + boxR, sy, cx, cy, R);
  if (pts) {
    for (const [color, w] of [[bmCss('slate-950'), 3], [bmCss('sky-200'), 1]]) {
      ctx.strokeStyle = color; ctx.lineWidth = w;
      ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.stroke();
    }
    ctx.fillStyle = bmCss('sky-200'); ctx.beginPath(); ctx.arc(...pts[0], 1.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.translate(cx, cy);
  ctx.scale(S, S);
  // 円の縁
  ctx.strokeStyle = bmRgba('slate-400', 0.5); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, SHIELD_RADIUS_MAX - 0.5, 0, Math.PI * 2); ctx.stroke();
  // シールド: 縁から内側へ短く透明になる円
  if (G.shown > 0.002) {
    const gap = (SHIELD_RADIUS_MAX - ARMOR_RING_OUTER) * G.shown, r = ARMOR_RING_OUTER + gap, fade = Math.max(SHIELD_FADE_WIDTH_MIN, Math.min(SHIELD_FADE_WIDTH, gap));
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, colorS + '00'); g.addColorStop(1 - fade / r, colorS + '00'); g.addColorStop(1, colorS + 'ff');
    ctx.save();
    ctx.globalAlpha = hudAlpha(alpha * blinkS);
    if (G.shield.hit > 0) applyHudGlow(ctx, colorS, 2);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // アーマー: 上から時計回りの輪
  if (armor > 0.002 && !(low && G.armor.hit <= 0 && simTime % 0.5 >= 0.25)) {
    ctx.save();
    ctx.globalAlpha = hudAlpha(alpha * blinkA);
    if (G.armor.hit > 0) applyHudGlow(ctx, colorA, 2);
    ctx.strokeStyle = colorA; ctx.lineWidth = ARMOR_RING_WIDTH;
    ctx.beginPath(); ctx.arc(0, 0, ARMOR_RING_RADIUS, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * armor); ctx.stroke();
    ctx.restore();
  }
  // 文字。円の中での配置は自機と同じ（HUDエディタで自機の文字を動かせば、こちらも動く）
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const pct = (v) => `${Math.ceil(v * 100 - 1e-6)}%`, whiten = (c) => whitenCss('#' + new THREE.Color(c).getHexString(), PCT_WHITEN), rows = [['shield_pct', pct(shield), 10, 3.6, colorS], ['armor_pct', pct(armor), 10, 3.6, colorA], ['shield_label', tx('hud.gauge_shield'), 7, 2.5, colorS], ['armor_label', tx('hud.gauge_armor'), 7, 2.5, colorA]];
  let bottom = SHIELD_RADIUS_MAX;
  for (const [key, text, size, dy, color] of rows) {
    const q = getHudPart(key), [, x, y] = HUD_PART_BY_KEY[key].svg;
    ctx.font = `900 ${size * q.s}px -apple-system, sans-serif`;
    ctx.strokeStyle = bmCss('slate-950'); ctx.lineWidth = size > 8 ? 2.5 : 2;
    ctx.strokeText(text, x + q.x, y + q.y + dy * q.s);
    ctx.fillStyle = whiten(color);
    ctx.fillText(text, x + q.x, y + q.y + dy * q.s);
    bottom = Math.max(bottom, y + q.y + dy * q.s + 1);
  }
  ctx.restore();
  Object.assign(G.box, { x: cx - R, y: cy - R, w: R * 2, h: R + bottom * S });
  G.last = { shield, armor, alpha: hudAlpha(alpha), hit: G.shield.hit > 0 || G.armor.hit > 0, low, text: [pct(shield), pct(armor)], time: simTime };
}
