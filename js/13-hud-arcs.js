// ============================================================================
// 13-hud-arcs.js
// 円弧HUD（装甲・ブースト等）と曲面レティクルHUD
// 主な定義: describeArc, ARC_RADIUS, ARMOR_ARC_RADIUS, armorArcPath, safeArcLength, armorArcLen, leftArcLen, rightArcLen, bottomArcLen, ARMOR_HOLD_ON_DAMAGE, armorHudState, TRAIL_FLASH_DURATION, TRAIL_DRAIN_SPEED, boostTrailState, updateGaugeTrail, renderGaugeTrail, GAUGE_CHANGE_HOLD_DURATION, curvedGaugeChangeState, … (+4)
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
// アーマーとシールドは、自機から鍵形の線で引き出すゲージ（#mechGauge）。12時から一周、外周の円環＝シールド（反時計回りの線なので、減るときは12時から時計回りに欠ける）、内側の円グラフ＝アーマー（時計回りの線。逆に欠ける）。
// 円グラフは、半径の半分の円を、半径と同じ太さの線で描いたもの（css の .armor-pie とそろえる）
const ARMOR_PIE_RADIUS = 22;
const ARMOR_ARC_RADIUS = ARMOR_PIE_RADIUS / 2;
const SHIELD_GAUGE_WIDTH = 5;                // シールドの円環の太さ（css の .shield-ring とそろえる）。値が変わっているあいだは +1
const SHIELD_ARC_RADIUS = 27.5;
const SHIELD_ARC_OUTER = SHIELD_ARC_RADIUS + SHIELD_GAUGE_WIDTH / 2;   // 円環の外側の縁
const describeRing = (r, sweep = 1) => `M 0 ${-r} A ${r} ${r} 0 1 ${sweep} 0 ${r} A ${r} ${r} 0 1 ${sweep} 0 ${-r}`;
const armorArcPath = describeRing(ARMOR_ARC_RADIUS);
const shieldArcPath = describeRing(SHIELD_ARC_RADIUS, 0);
shieldArcBg.setAttribute('d', shieldArcPath);
shieldArcFill.setAttribute('d', shieldArcPath);
armorArcDamage.setAttribute('d', armorArcPath);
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

const armorArcLen = safeArcLength(armorArcFill, 360, ARMOR_ARC_RADIUS);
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
const armorHudState = {
  prevRatio: 1.0,
  holdTimer: 0,
  trail: { display: 1.0, flash: 0 }
};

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

function triggerArmorDamageEffect(prevRatio) {
  armorHudState.holdTimer = Math.max(armorHudState.holdTimer, ARMOR_HOLD_ON_DAMAGE);
  startGaugeTrailFlash(armorHudState.trail, prevRatio);
}

function syncArmorHudImmediate(ratio) {
  armorHudState.prevRatio = Math.max(0, Math.min(1, ratio));
  armorHudState.holdTimer = 0;
  armorHudState.trail.display = armorHudState.prevRatio;
  armorHudState.trail.flash = 0;
}

function updateArmorArcHUD(actualRatio, dt) {
  const clamped = Math.max(0, Math.min(1, actualRatio));
  const hpPct = clamped * 100;
  const isLow = hpPct < 30.0;

  const delta = clamped - armorHudState.prevRatio;
  if (delta < -0.00005) {
    armorHudState.holdTimer = Math.max(armorHudState.holdTimer, ARMOR_HOLD_ON_DAMAGE);
  } else if (delta > 0.00002) {
    armorHudState.holdTimer = Math.max(armorHudState.holdTimer, GAUGE_CHANGE_HOLD_DURATION);
  } else {
    armorHudState.holdTimer = Math.max(0, armorHudState.holdTimer - dt);
  }
  armorHudState.prevRatio = clamped;
  const isArmorChanging = armorHudState.holdTimer > 0;
  updateGaugeTrail(armorHudState.trail, clamped, dt);
  renderGaugeTrail(armorArcDamage, armorHudState.trail, clamped, armorArcLen);

  armorArcFill.style.strokeDashoffset = `${armorArcLen * (1 - clamped)}`;
  armorArcFill.style.stroke = bmCss(isLow ? 'red-500' : 'orange-500');
  const alpha = applyRingChangeBlink(armorHudState, isArmorChanging, dt, mechGaugeCore, armorArcFill, clamped <= 0.002, ARMOR_PIE_RADIUS, true);
  armorArcFill.classList.toggle('low-armor-blink', isLow && !isArmorChanging);   // 残りわずかの警告。変わっているあいだは下の点滅だけにする

  // 整数に切り上げ（生きているのに 0% と出さない）
  armorArcPct.textContent = `${Math.ceil(hpPct - 1e-6)}%`;
  armorArcPct.classList.toggle('low', isLow);
  armorArcPct.classList.toggle('changing', isArmorChanging);
  armorArcPct.style.opacity = alpha;
  armorArcPct.style.filter = isArmorChanging ? RING_CHANGE_GLOW : 'none';
}

// 円環・円グラフの濃さと点滅: ふだんは HUD_ALPHA_MAX（07b-hud-layout.js の gauge）。値が変わっているあいだは、赤い光彩を付けて激しく点滅させる
const RING_BLINK_INTERVAL = 0.05;       // 明 → 暗 → 明 … の間隔（秒）
const RING_DAMAGE_HOLD = ARMOR_HOLD_ON_DAMAGE;   // 減ったあと点滅を続ける時間（秒）
const RING_CHANGE_GLOW = [1, 2, 3].map(() => hudGlowFilter('red-500')).join(' ');   // 光彩の強さは共通なので、重ねて強くする
// pie: アーマーの円グラフ（下地は線ではなく塗りの色を変える）
function applyRingChangeBlink(state, changing, dt, bgEl, fillEl, empty, width, pie = false) {
  state.blink = changing ? (state.blink || 0) + dt : 0;
  const alpha = !changing ? hudIdleAlpha('gauge') : Math.floor(state.blink / RING_BLINK_INTERVAL) % 2 === 1 ? HUD_ALPHA_MIN : HUD_ALPHA_MAX;
  fillEl.style.opacity = empty ? '0' : alpha;
  fillEl.style.strokeWidth = width;
  fillEl.style.filter = changing ? RING_CHANGE_GLOW : 'none';
  // 残りが少なくても全体が光るように、下地の円も赤く光らせる
  bgEl.style[pie ? 'fill' : 'stroke'] = changing ? bmCss('red-500') : '';
  bgEl.style.opacity = changing ? hudAlpha(alpha * 0.6) : '';
  bgEl.style.filter = changing ? RING_CHANGE_GLOW : 'none';
  return alpha;
}

// シールドのゲージ。色は残量で青→赤（11g-shield.js の getShieldColor）
const shieldArcLen = safeArcLength(shieldArcFill, 360, SHIELD_ARC_RADIUS);
shieldArcFill.style.strokeDasharray = `${shieldArcLen}`;
const shieldHudState = { prev: 1, hold: 0 };
function updateShieldArcHUD(ratio, dt) {
  const r = Math.max(0, Math.min(1, ratio));
  const d = r - shieldHudState.prev;
  shieldHudState.hold = d < -0.00005 ? RING_DAMAGE_HOLD : d > 0.00005 ? Math.max(shieldHudState.hold, GAUGE_CHANGE_HOLD_DURATION) : Math.max(0, shieldHudState.hold - dt);
  shieldHudState.prev = r;
  shieldArcFill.style.strokeDashoffset = `${shieldArcLen * (1 - r)}`;
  shieldArcFill.style.stroke = '#' + getShieldColor(r).getHexString();
  applyRingChangeBlink(shieldHudState, shieldHudState.hold > 0, dt, shieldArcBg, shieldArcFill, r <= 0.002, SHIELD_GAUGE_WIDTH + (shieldHudState.hold > 0 ? 1 : 0));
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
  leftOorAlert.classList.toggle('active', leftOutOfRange);

  rightArcFill.style.strokeDashoffset = `${rightArcLen * (1 - cR)}`;
  rightArcFill.style.stroke = rightOutOfRange ? bmCss('orange-500') : (rightReady ? bmCss('green-500') : bmCss('red-500'));
  rightArcFill.style.opacity = rightChanging ? HUD_ALPHA_MAX : hudIdleAlpha('weapon');
  rightArcFill.style.strokeWidth = rightChanging ? GAUGE_WIDTH_CHANGING : GAUGE_WIDTH;
  rightArcFill.style.filter = rightChanging ? hudGlowFilter(rightOutOfRange ? 'orange-500' : (rightReady ? 'green-500' : 'red-500')) : 'none';
  rightArcLabel.style.fillOpacity = rightChanging ? '1' : '';
  rightArcLabel.style.fill = rightOutOfRange ? bmCss('orange-400') : bmCss('slate-300');
  rightOorAlert.classList.toggle('active', rightOutOfRange);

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
