// ============================================================================
// 13-hud-arcs.js
// 円弧HUD（装甲・ブースト等）と曲面レティクルHUD
// 主な定義: describeArc, ARC_RADIUS, ARMOR_ARC_RADIUS, armorArcPath, safeArcLength, armorArcLen, leftArcLen, rightArcLen, bottomArcLen, ARMOR_DAMAGE_HOLD_DURATION, ARMOR_DRAIN_SPEED, armorHudState, GAUGE_CHANGE_HOLD_DURATION, curvedGaugeChangeState, … (+4)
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
const ARMOR_ARC_RADIUS = ARC_RADIUS;
const armorArcPath = describeArc(ARMOR_ARC_RADIUS, -36, 36);
armorArcBorder.setAttribute('d', armorArcPath);
armorArcBg.setAttribute('d', armorArcPath);
armorArcDamage.setAttribute('d', armorArcPath);
armorArcFill.setAttribute('d', armorArcPath);

leftArcBg.setAttribute('d', describeArc(ARC_RADIUS, 232, 308));
leftArcFill.setAttribute('d', describeArc(ARC_RADIUS, 232, 308));
rightArcBg.setAttribute('d', describeArc(ARC_RADIUS, 128, 52));
rightArcFill.setAttribute('d', describeArc(ARC_RADIUS, 128, 52));
bottomArcBg.setAttribute('d', describeArc(ARC_RADIUS, 216, 144));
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

const armorArcLen = safeArcLength(armorArcFill, 72, ARMOR_ARC_RADIUS);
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

const ARMOR_DAMAGE_HOLD_DURATION = 0.42;
const ARMOR_DRAIN_SPEED = 0.85;
const armorHudState = {
  displayRatio: 1.0,
  flashTimer: 0
};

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
  armorHudState.displayRatio = Math.max(armorHudState.displayRatio, prevRatio);
  armorHudState.flashTimer = ARMOR_DAMAGE_HOLD_DURATION;
}

function syncArmorHudImmediate(ratio) {
  const clamped = Math.max(0, Math.min(1, ratio));
  armorHudState.displayRatio = clamped;
  armorHudState.flashTimer = 0;
}

function updateArmorArcHUD(actualRatio, dt) {
  const clamped = Math.max(0, Math.min(1, actualRatio));
  const hpPct = clamped * 100;
  const isLow = hpPct < 30.0;

  if (clamped >= armorHudState.displayRatio) {
    armorHudState.displayRatio = clamped;
    armorHudState.flashTimer = 0;
  } else if (armorHudState.flashTimer > 0) {
    armorHudState.flashTimer = Math.max(0, armorHudState.flashTimer - dt);
  } else {
    armorHudState.displayRatio = Math.max(clamped, armorHudState.displayRatio - ARMOR_DRAIN_SPEED * dt);
  }

  const isArmorChanging =
    armorHudState.flashTimer > 0 ||
    (armorHudState.displayRatio - clamped) > 0.002;

  armorArcFill.style.opacity = clamped <= 0.002 ? '0' : (isArmorChanging ? '0.28' : '0.88');
  armorArcFill.style.strokeDashoffset = `${armorArcLen * (1 - clamped)}`;
  armorArcFill.style.stroke = isLow ? bmCss('red-500') : bmCss('green-500');
  armorArcBorder.classList.toggle('low-glow', isLow);
  armorArcBorder.style.opacity = isLow ? (isArmorChanging ? '0.32' : '0.82') : (isArmorChanging ? '0.16' : '0.45');

  const damageSpan = armorHudState.displayRatio - clamped;
  if (damageSpan > 0.001) {
    const startLen = clamped * armorArcLen;
    const spanLen = damageSpan * armorArcLen;
    if (startLen <= 0.01) {
      armorArcDamage.style.strokeDasharray = `${spanLen.toFixed(2)} ${(armorArcLen + 10).toFixed(2)}`;
    } else {
      armorArcDamage.style.strokeDasharray = `0 ${startLen.toFixed(2)} ${spanLen.toFixed(2)} ${(armorArcLen + 10).toFixed(2)}`;
    }
    const isFlashing = armorHudState.flashTimer > 0;
    armorArcDamage.classList.toggle('flashing', isFlashing);
    armorArcDamage.classList.toggle('draining', !isFlashing);
    armorArcDamage.style.opacity = isFlashing ? '0.62' : '0.48';
  } else {
    armorArcDamage.classList.remove('flashing', 'draining');
    armorArcDamage.style.opacity = '0';
  }

  armorArcPct.textContent = `${hpPct.toFixed(2)}%`;
  armorArcPct.classList.toggle('low', isLow);
  armorArcPct.classList.toggle('damaged', !isLow && armorHudState.flashTimer > 0);
  armorArcPct.style.opacity = isArmorChanging ? '0.36' : '0.86';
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
  curvedGaugeChangeState.boostPrev = cB;

  const leftChanging = curvedGaugeChangeState.leftHoldTimer > 0;
  const rightChanging = curvedGaugeChangeState.rightHoldTimer > 0;
  const boostChanging = curvedGaugeChangeState.boostHoldTimer > 0;

  // リロードゲージ増加中は視認性を高め、リロード完了＆非変動時は半透明へ抑える
  const leftIncreasing = !leftReady && (deltaL > 0.0002 || leftChanging);
  const rightIncreasing = !rightReady && (deltaR > 0.0002 || rightChanging);

  leftArcFill.style.strokeDashoffset = `${leftArcLen * (1 - cL)}`;
  leftArcFill.style.stroke = leftOutOfRange ? bmCss('orange-500') : (leftReady ? bmCss('green-500') : bmCss('red-500'));
  leftArcFill.style.opacity = leftIncreasing ? '1.0' : (leftReady && !leftChanging ? '0.36' : '0.68');
  leftArcFill.style.strokeWidth = leftIncreasing ? '7.2' : '5.5';
  leftArcFill.style.filter = leftIncreasing ? ('drop-shadow(0 0 6px ' + bmRgba('red-500', 0.85) + ')') : 'none';
  leftArcLabel.style.fill = leftOutOfRange ? bmCss('orange-400') : bmCss('slate-300');
  leftOorAlert.classList.toggle('active', leftOutOfRange);

  rightArcFill.style.strokeDashoffset = `${rightArcLen * (1 - cR)}`;
  rightArcFill.style.stroke = rightOutOfRange ? bmCss('orange-500') : (rightReady ? bmCss('green-500') : bmCss('red-500'));
  rightArcFill.style.opacity = rightIncreasing ? '1.0' : (rightReady && !rightChanging ? '0.36' : '0.68');
  rightArcFill.style.strokeWidth = rightIncreasing ? '7.2' : '5.5';
  rightArcFill.style.filter = rightIncreasing ? ('drop-shadow(0 0 6px ' + bmRgba('red-500', 0.85) + ')') : 'none';
  rightArcLabel.style.fill = rightOutOfRange ? bmCss('orange-400') : bmCss('slate-300');
  rightOorAlert.classList.toggle('active', rightOutOfRange);

  const updateReloadTag = (el, isReady, isFiring) => {
    if (!el) return;
    if (isFiring) {
      el.textContent = 'FIRE';
      el.classList.add('active', 'firing');
      el.classList.remove('reloading', 'ready');
    } else if (!isReady) {
      el.textContent = 'RELOADING…';
      el.classList.add('active', 'reloading');
      el.classList.remove('ready', 'firing');
    } else if (!isLocked) {
      el.textContent = 'READY';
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
    bottomArcFill.style.opacity = '1.0';
    bottomArcFill.style.strokeWidth = '7.2';
    bottomArcFill.style.filter = ('drop-shadow(0 0 8px ' + bmRgba('alert-red', 0.92) + ')');
    bottomArcBg.style.stroke = '';
    bottomArcFill.classList.remove('low-boost-blink');
    bottomArcFill.classList.add('overheat-blink');
    bottomArcBg.classList.add('overheat-blink');
    lowBoostAlert.textContent = 'OVERHEAT';
    lowBoostAlert.classList.remove('active');
    lowBoostAlert.classList.add('overheat');
  } else if (isLowBoost) {
    bottomArcFill.style.stroke = bmCss('red-500');
    bottomArcFill.style.opacity = boostChanging ? '1.0' : '0.32';
    bottomArcFill.style.strokeWidth = boostChanging ? '7.2' : '5.5';
    bottomArcFill.style.filter = boostChanging ? ('drop-shadow(0 0 7px ' + bmRgba('red-500', 0.9) + ')') : 'none';
    bottomArcBg.style.stroke = boostChanging ? bmRgba('slate-900', 0.50) : '';
    bottomArcFill.classList.remove('overheat-blink');
    bottomArcFill.classList.add('low-boost-blink');
    bottomArcBg.classList.remove('overheat-blink');
    lowBoostAlert.textContent = 'LOW BOOST';
    lowBoostAlert.classList.remove('overheat');
    lowBoostAlert.classList.add('active');
  } else {
    bottomArcFill.style.stroke = bmCss('sky-400');
    bottomArcFill.style.opacity = boostChanging ? '1.0' : '0.24';
    bottomArcFill.style.strokeWidth = boostChanging ? '7.2' : '5.5';
    bottomArcFill.style.filter = boostChanging ? ('drop-shadow(0 0 7px ' + bmRgba('sky-400', 0.88) + ')') : 'none';
    bottomArcBg.style.stroke = boostChanging ? bmRgba('slate-900', 0.50) : '';
    bottomArcFill.classList.remove('low-boost-blink', 'overheat-blink');
    bottomArcBg.classList.remove('overheat-blink');
    lowBoostAlert.textContent = 'LOW BOOST';
    lowBoostAlert.classList.remove('active', 'overheat');
  }
}
