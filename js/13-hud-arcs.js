// ============================================================================
// 13-hud-arcs.js
// 円弧HUD（装甲・ブースト等）と曲面レティクルHUD
// 主な定義: describeArc, ARC_RADIUS, SHIELD_RADIUS_MAX, ARMOR_RING_OUTER, armorArcPath, safeArcLength, armorArcLen, leftArcLen, rightArcLen, bottomArcLen, ARMOR_HOLD_ON_DAMAGE, armorHudState, TRAIL_FLASH_DURATION, TRAIL_DRAIN_SPEED, boostTrailState, updateGaugeTrail, renderGaugeTrail, GAUGE_CHANGE_HOLD_DURATION, curvedGaugeChangeState, … (+4)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

function describeArc(radius, startAngleDeg, endAngleDeg) {
  const toRad = (deg) => ((deg - 90) * Math.PI) / 180;
  const sx = radius * Math.cos(toRad(startAngleDeg));
  const sy = radius * Math.sin(toRad(startAngleDeg));
  const ex = radius * Math.cos(toRad(endAngleDeg));
  const ey = radius * Math.sin(toRad(endAngleDeg));
  const largeArc = Math.abs(endAngleDeg - startAngleDeg) > 180 ? 1 : 0;
  const sweep = endAngleDeg >= startAngleDeg ? 1 : 0;
  return `M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} ${sweep} ${ex.toFixed(2)} ${ey.toFixed(2)}`;
}

const ARC_RADIUS = 80;
// ゲージの線の太さ（装甲・ブースト・左右の武器のリロード共通）。css の .arc-fill・.arc-bg・.arc-damage などもそろえる
const GAUGE_WIDTH = '1.6';           // ふだん
const GAUGE_WIDTH_CHANGING = '2.4';   // 値が変わっているあいだ
// アーマーとシールドは、自機から鍵形の線で引き出すゲージ（#mechGauge）。外側の円＝シールド、内側の輪＝アーマー。
// シールドは円のまま小さくなり、0 でアーマーの輪の縁まで縮んで消える。アーマーは12時から反時計回りに欠ける
const SHIELD_RADIUS_MAX = 30;                             // 満タンのときのシールドの円
const SHIELD_FADE_WIDTH = 11.4;                           // 縁から内側へ透明になるまでの幅（アーマーの輪に近づくと、すき間に合わせて狭くなる）
const SHIELD_FADE_WIDTH_MIN = 2;
const SHIELD_SHRINK_RATE = 14;                            // 大きさが今の値に追いつく速さ（1/秒）
const ARMOR_RING_OUTER = 15;                              // アーマーの輪の外側の縁
const ARMOR_RING_WIDTH = 5;
const ARMOR_RING_RADIUS = ARMOR_RING_OUTER - ARMOR_RING_WIDTH / 2;
const describeRing = (r) => `M 0 ${-r} A ${r} ${r} 0 1 1 0 ${r} A ${r} ${r} 0 1 1 0 ${-r}`;
const armorArcPath = describeRing(ARMOR_RING_RADIUS);
armorArcFill.setAttribute('d', armorArcPath);

leftArcBg.setAttribute('d', describeArc(ARC_RADIUS, 232, 308));
leftArcFill.setAttribute('d', describeArc(ARC_RADIUS, 232, 308));
rightArcBg.setAttribute('d', describeArc(ARC_RADIUS, 128, 52));
rightArcFill.setAttribute('d', describeArc(ARC_RADIUS, 128, 52));
bottomArcBg.setAttribute('d', describeArc(ARC_RADIUS, 216, 144));
bottomArcDamage.setAttribute('d', describeArc(ARC_RADIUS, 216, 144));
bottomArcFill.setAttribute('d', describeArc(ARC_RADIUS, 216, 144));

function safeArcLength(pathEl, spanDeg, radius = ARC_RADIUS) {
  const fallback = radius * ((spanDeg * Math.PI) / 180);
  try {
    const len = pathEl.getTotalLength();
    return Number.isFinite(len) && len > 1 ? len : fallback;
  } catch (_) {
    return fallback;
  }
}

const armorArcLen = safeArcLength(armorArcFill, 360, ARMOR_RING_RADIUS);
const leftArcLen = safeArcLength(leftArcFill, 76);
const rightArcLen = safeArcLength(rightArcFill, 76);
const bottomArcLen = safeArcLength(bottomArcFill, 72);

armorArcFill.style.strokeDasharray = `${armorArcLen}`;
armorArcFill.style.strokeDashoffset = '0';
leftArcFill.style.strokeDasharray = `${leftArcLen}`;
leftArcFill.style.strokeDashoffset = '0';
rightArcFill.style.strokeDasharray = `${rightArcLen}`;
rightArcFill.style.strokeDashoffset = '0';
bottomArcFill.style.strokeDasharray = `${bottomArcLen}`;
bottomArcFill.style.strokeDashoffset = '0';

// 装甲（HP）ゲージの変動演出はブーストゲージと同じルール：
// 減少時は ARMOR_HOLD_ON_DAMAGE、回復時は GAUGE_CHANGE_HOLD_DURATION の間「変動中」とみなす（表示は applyRingChangeBlink）
const ARMOR_HOLD_ON_DAMAGE = 0.6;
const armorHudState = { prev: 1, hold: 0, hit: 0, blink: 0 };
const shieldHudState = { prev: 1, hold: 0, hit: 0, blink: 0 };

// 装甲・ブーストゲージ共通の「減少の軌跡」演出：
// 減った瞬間、減った量ぶんの区間を白く点滅（TRAIL_FLASH_DURATION）させ、そのあと現在値まで TRAIL_DRAIN_SPEED で縮める
const TRAIL_FLASH_DURATION = 0.42;
const TRAIL_DRAIN_SPEED = 0.85;
const boostTrailState = { display: 1.0, flash: 0 };

function startGaugeTrailFlash(trail, prevRatio) {
  trail.display = Math.max(trail.display, prevRatio);
  trail.flash = TRAIL_FLASH_DURATION;
}

function updateGaugeTrail(trail, actual, dt) {
  if (actual >= trail.display) {
    trail.display = actual;
    trail.flash = 0;
  } else if (trail.flash > 0) {
    trail.flash = Math.max(0, trail.flash - dt);
  } else {
    trail.display = Math.max(actual, trail.display - TRAIL_DRAIN_SPEED * dt);
  }
}

// 減った区間（actual〜display）を damageEl に描く。区間が無ければ非表示
function renderGaugeTrail(damageEl, trail, actual, arcLen) {
  const span = trail.display - actual;
  if (span > 0.001) {
    // 先頭に長さ0の破線を置くと丸キャップが円弧の始点に点として残るため、破線は1本のみとし dashoffset で開始位置へずらす
    damageEl.style.strokeDasharray = `${(span * arcLen).toFixed(2)} ${(arcLen + 10).toFixed(2)}`;
    damageEl.style.strokeDashoffset = `${(-actual * arcLen).toFixed(2)}`;
    const isFlashing = trail.flash > 0;
    damageEl.classList.toggle('flashing', isFlashing);
    damageEl.classList.toggle('draining', !isFlashing);
    damageEl.style.opacity = '0.8';   // 減った分＝値の変化そのものなので上限の濃さ
  } else {
    damageEl.classList.remove('flashing', 'draining');
    damageEl.style.opacity = '0';
  }
}

const GAUGE_CHANGE_HOLD_DURATION = 0.28;
const curvedGaugeChangeState = {
  leftPrev: 1.0,
  leftHoldTimer: 0,
  rightPrev: 1.0,
  rightHoldTimer: 0,
  boostPrev: 1.0,
  boostHoldTimer: 0,
  lastFrameTime: 0
};

function triggerArmorDamageEffect() {
  armorHudState.hold = armorHudState.hit = ARMOR_HOLD_ON_DAMAGE;
}

function syncArmorHudImmediate(ratio) {
  Object.assign(armorHudState, { prev: Math.max(0, Math.min(1, ratio)), hold: 0, hit: 0 });
}

// 自機のゲージの濃さ: 全体で、ふだんは 0.4（07b-hud-layout.js の gauge）、シールドかアーマーの値が変わっているあいだは HUD_ALPHA_MAX。
// 減ったときは、減った側の円がその色の光彩を出して激しく点滅する（回復のときは濃くなるだけ）
const RING_BLINK_INTERVAL = 0.05;       // 明 → 暗 → 明 … の間隔（秒）
const RING_BLINK_DARK = HUD_ALPHA_MIN / HUD_ALPHA_MAX;   // 暗いときの濃さ（全体の 0.8 に掛けて 0.2 になる）

const MECH_GAUGE_ALPHA = [[document.getElementById('mechGaugeBody'), 'gauge'], [shieldArcPct, 'shield_pct'], [armorArcPct, 'armor_pct'], [shieldGaugeLabel, 'shield_label'], [armorGaugeLabel, 'armor_label']];
const PCT_WHITEN = 0.6;   // 文字は、薄いときも読めるように、円の色を白へ寄せる
function whitenCss(hex, k) {   // '#rrggbb' を白へ k だけ寄せる（このファイルは three.js より先に読まれる）
  const v = parseInt(hex.slice(1), 16), f = (c) => Math.round(c + (255 - c) * k);
  return `rgb(${f(v >> 16)}, ${f((v >> 8) & 255)}, ${f(v & 255)})`;
}

// state: { prev, hold（変化中の残り秒）, hit（点滅の残り秒）, blink }
function updateMechGaugePie(state, ratio, dt, fillEl, pctEl, labelEl, color, empty) {
  const d = ratio - state.prev;
  state.hold = d < -0.00005 ? ARMOR_HOLD_ON_DAMAGE : d > 0.00002 ? Math.max(state.hold, GAUGE_CHANGE_HOLD_DURATION) : Math.max(0, state.hold - dt);
  state.hit = d < -0.00005 ? ARMOR_HOLD_ON_DAMAGE : Math.max(0, state.hit - dt);
  state.prev = ratio;
  const hit = state.hit > 0;
  state.blink = hit ? state.blink + dt : 0;
  fillEl.style.opacity = empty ? 0 : hit && Math.floor(state.blink / RING_BLINK_INTERVAL) % 2 === 1 ? RING_BLINK_DARK : 1;
  fillEl.style.filter = hit ? `${hudGlowFilter(color)} ${hudGlowFilter(color)}` : 'none';   // 光彩の強さは共通なので、重ねて強くする
  pctEl.textContent = `${Math.ceil(ratio * 100 - 1e-6)}%`;   // 整数に切り上げ（残っているのに 0% と出さない）
  pctEl.style.fill = labelEl.style.fill = whitenCss(color, PCT_WHITEN);
  const changing = armorHudState.hold > 0 || shieldHudState.hold > 0;
  for (const [el, key] of MECH_GAUGE_ALPHA) el.style.opacity = changing ? HUD_ALPHA_MAX : hudIdleAlpha(key);
}

const ARMOR_LOW_RATIO = 0.3;   // これを下回ると赤で点滅
function updateArmorArcHUD(actualRatio, dt) {
  const r = Math.max(0, Math.min(1, actualRatio)), low = r < ARMOR_LOW_RATIO;
  const color = bmCss(low ? 'red-500' : 'emerald-400');
  armorArcFill.style.strokeDashoffset = `${armorArcLen * (1 - r)}`;
  armorArcFill.style.stroke = color;
  updateMechGaugePie(armorHudState, r, dt, armorArcFill, armorArcPct, armorGaugeLabel, color, r <= 0.002);
  armorArcFill.classList.toggle('low-armor-blink', low && armorHudState.hit <= 0);   // 減った直後は上の激しい点滅だけにする
}

// シールドの色は残量で変わる（11g-shield.js の getShieldColor）
const shieldPieFade = document.getElementById('shieldPieFade'), shieldPieInner = document.getElementById('shieldPieInner');
let shieldShown = 1;   // 表示中の大きさ（0〜1）。一度に減っても、縮んでいくのが見えるように少し遅れて追いつく
function updateShieldArcHUD(ratio, dt) {
  const r = Math.max(0, Math.min(1, ratio)), color = '#' + getShieldColor(r).getHexString();
  shieldShown = dt > 0 && Math.abs(r - shieldShown) > 0.002 ? shieldShown + (r - shieldShown) * (1 - Math.exp(-SHIELD_SHRINK_RATE * dt)) : r;
  const gap = (SHIELD_RADIUS_MAX - ARMOR_RING_OUTER) * shieldShown, radius = ARMOR_RING_OUTER + gap;
  const fade = Math.max(SHIELD_FADE_WIDTH_MIN, Math.min(SHIELD_FADE_WIDTH, gap));
  shieldArcFill.setAttribute('r', radius.toFixed(2));
  shieldPieFade.setAttribute('r', radius.toFixed(2));
  shieldPieInner.setAttribute('offset', (1 - fade / radius).toFixed(3));
  shieldArcFill.style.fill = color;
  updateMechGaugePie(shieldHudState, r, dt, shieldArcFill, shieldArcPct, shieldGaugeLabel, color, shieldShown <= 0.002);
}

function updateCurvedReticleHUD(
  leftRatio,
  leftReady,
  leftOutOfRange,
  rightRatio,
  rightReady,
  rightOutOfRange,
  boostRatio,
  isLowBoost,
  isOverheated,
  isLocked = false,
  leftFiring = false,
  rightFiring = false
) {
  const now = performance.now();
  const dt = curvedGaugeChangeState.lastFrameTime > 0
    ? Math.min(0.08, Math.max(0.001, (now - curvedGaugeChangeState.lastFrameTime) / 1000))
    : 0.016;
  curvedGaugeChangeState.lastFrameTime = now;

  const cL = Math.max(0, Math.min(1, leftRatio));
  const cR = Math.max(0, Math.min(1, rightRatio));
  const cB = Math.max(0, Math.min(1, boostRatio));

  const prevL = curvedGaugeChangeState.leftPrev;
  const deltaL = cL - prevL;
  if (Math.abs(deltaL) > 0.0015) {
    curvedGaugeChangeState.leftHoldTimer = GAUGE_CHANGE_HOLD_DURATION;
  } else {
    curvedGaugeChangeState.leftHoldTimer = Math.max(0, curvedGaugeChangeState.leftHoldTimer - dt);
  }
  curvedGaugeChangeState.leftPrev = cL;

  const prevR = curvedGaugeChangeState.rightPrev;
  const deltaR = cR - prevR;
  if (Math.abs(deltaR) > 0.0015) {
    curvedGaugeChangeState.rightHoldTimer = GAUGE_CHANGE_HOLD_DURATION;
  } else {
    curvedGaugeChangeState.rightHoldTimer = Math.max(0, curvedGaugeChangeState.rightHoldTimer - dt);
  }
  curvedGaugeChangeState.rightPrev = cR;

  const prevB = curvedGaugeChangeState.boostPrev;
  const deltaB = cB - prevB;
  if (deltaB < -0.00005) {
    // ブースト消費時は単発アクションでも視認しやすいようホールド時間を確保
    curvedGaugeChangeState.boostHoldTimer = Math.max(curvedGaugeChangeState.boostHoldTimer, 0.45);
  } else if (deltaB > 0.00002) {
    // 時間経過による回復中（120Hz等の微小フレーム増分を含む）も継続して視認性を維持
    curvedGaugeChangeState.boostHoldTimer = Math.max(curvedGaugeChangeState.boostHoldTimer, GAUGE_CHANGE_HOLD_DURATION);
  } else {
    curvedGaugeChangeState.boostHoldTimer = Math.max(0, curvedGaugeChangeState.boostHoldTimer - dt);
  }
  // ブーストが減った瞬間（軌跡が完全に追いついている状態からの減少）に白点滅を開始する
  if (deltaB < -0.0003 && boostTrailState.flash <= 0 && boostTrailState.display - prevB < 0.002) {
    startGaugeTrailFlash(boostTrailState, prevB);
  }
  updateGaugeTrail(boostTrailState, cB, dt);
  renderGaugeTrail(bottomArcDamage, boostTrailState, cB, bottomArcLen);
  curvedGaugeChangeState.boostPrev = cB;

  const leftChanging = curvedGaugeChangeState.leftHoldTimer > 0;
  const rightChanging = curvedGaugeChangeState.rightHoldTimer > 0;
  const boostChanging = curvedGaugeChangeState.boostHoldTimer > 0;

  // 値が変わっているあいだ（リロードの増加・発射で減った直後）は上限の濃さ・太線・発光、落ち着いたら半透明へ抑える

  leftArcFill.style.strokeDashoffset = `${leftArcLen * (1 - cL)}`;
  leftArcFill.style.stroke = leftOutOfRange ? bmCss('orange-500') : (leftReady ? bmCss('green-500') : bmCss('red-500'));
  leftArcFill.style.opacity = leftChanging ? HUD_ALPHA_MAX : hudIdleAlpha('weapon');
  leftArcFill.style.strokeWidth = leftChanging ? GAUGE_WIDTH_CHANGING : GAUGE_WIDTH;
  leftArcFill.style.filter = leftChanging ? hudGlowFilter(leftOutOfRange ? 'orange-500' : (leftReady ? 'green-500' : 'red-500')) : 'none';
  leftArcLabel.style.fillOpacity = leftChanging ? '1' : '';
  leftArcLabel.style.fill = leftOutOfRange ? bmCss('orange-400') : bmCss('slate-300');
  leftOorAlert.classList.toggle('active', leftOutOfRange && !(meleeCue.state === 'far' && meleeCue.arm === 'LEFT'));   // 近接の合図に残りの距離が出ているあいだは出さない（15f）

  rightArcFill.style.strokeDashoffset = `${rightArcLen * (1 - cR)}`;
  rightArcFill.style.stroke = rightOutOfRange ? bmCss('orange-500') : (rightReady ? bmCss('green-500') : bmCss('red-500'));
  rightArcFill.style.opacity = rightChanging ? HUD_ALPHA_MAX : hudIdleAlpha('weapon');
  rightArcFill.style.strokeWidth = rightChanging ? GAUGE_WIDTH_CHANGING : GAUGE_WIDTH;
  rightArcFill.style.filter = rightChanging ? hudGlowFilter(rightOutOfRange ? 'orange-500' : (rightReady ? 'green-500' : 'red-500')) : 'none';
  rightArcLabel.style.fillOpacity = rightChanging ? '1' : '';
  rightArcLabel.style.fill = rightOutOfRange ? bmCss('orange-400') : bmCss('slate-300');
  rightOorAlert.classList.toggle('active', rightOutOfRange && !(meleeCue.state === 'far' && meleeCue.arm === 'RIGHT'));

  const updateReloadTag = (el, isReady, isFiring) => {
    if (!el) return;
    if (isFiring) {
      el.textContent = tx('hud.fire');
      el.classList.add('active', 'firing');
      el.classList.remove('reloading', 'ready');
    } else if (!isReady) {
      el.textContent = tx('hud.reloading');
      el.classList.add('active', 'reloading');
      el.classList.remove('ready', 'firing');
    } else if (!isLocked) {
      el.textContent = tx('hud.ready');
      el.classList.add('active', 'ready');
      el.classList.remove('reloading', 'firing');
    } else {
      el.classList.remove('active', 'reloading', 'ready', 'firing');
    }
  };
  updateReloadTag(leftReloadStatusTag, leftReady, leftFiring);
  updateReloadTag(rightReloadStatusTag, rightReady, rightFiring);

  bottomArcFill.style.strokeDashoffset = `${bottomArcLen * (1 - cB)}`;
  if (isOverheated) {
    bottomArcFill.style.stroke = bmCss('alert-red');
    bottomArcFill.style.opacity = '0.8';
    bottomArcFill.style.strokeWidth = GAUGE_WIDTH_CHANGING;
    bottomArcFill.style.filter = hudGlowFilter('alert-red');
    bottomArcBg.style.stroke = '';
    bottomArcFill.classList.remove('low-boost-blink');
    bottomArcFill.classList.add('overheat-blink');
    bottomArcBg.classList.add('overheat-blink');
    lowBoostAlert.textContent = tx('hud.overheat');
    lowBoostAlert.classList.remove('active');
    lowBoostAlert.classList.add('overheat');
  } else if (isLowBoost) {
    bottomArcFill.style.stroke = bmCss('red-500');
    bottomArcFill.style.opacity = boostChanging ? HUD_ALPHA_MAX : hudIdleAlpha('boost');
    bottomArcFill.style.strokeWidth = boostChanging ? GAUGE_WIDTH_CHANGING : GAUGE_WIDTH;
    bottomArcFill.style.filter = boostChanging ? hudGlowFilter('red-500') : 'none';
    bottomArcBg.style.stroke = boostChanging ? bmRgba('slate-900', 0.50) : '';
    bottomArcFill.classList.remove('overheat-blink');
    bottomArcFill.classList.add('low-boost-blink');
    bottomArcBg.classList.remove('overheat-blink');
    lowBoostAlert.textContent = tx('hud.low_boost');
    lowBoostAlert.classList.remove('overheat');
    lowBoostAlert.classList.add('active');
  } else {
    bottomArcFill.style.stroke = bmCss('sky-400');
    bottomArcFill.style.opacity = boostChanging ? HUD_ALPHA_MAX : hudIdleAlpha('boost');
    bottomArcFill.style.strokeWidth = boostChanging ? GAUGE_WIDTH_CHANGING : GAUGE_WIDTH;
    bottomArcFill.style.filter = boostChanging ? hudGlowFilter('sky-400') : 'none';
    bottomArcBg.style.stroke = boostChanging ? bmRgba('slate-900', 0.50) : '';
    bottomArcFill.classList.remove('low-boost-blink', 'overheat-blink');
    bottomArcBg.classList.remove('overheat-blink');
    lowBoostAlert.textContent = tx('hud.low_boost');
    lowBoostAlert.classList.remove('active', 'overheat');
  }
}
