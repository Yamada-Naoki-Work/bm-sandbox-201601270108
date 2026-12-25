// ============================================================================
// 04-weapon-radial.js
// 武器換装メニュー（SWAP を押しているあいだ）の選択と、武器別射程表示の再構築。見た目は 15g-swap-menu.js
// 主な定義: RADIAL_CLOCK_SPECS, getRadialSpecs, isRadialSpecEquipped, radialState, RADIAL_LONG_TAP_MS, getRadialSlotWeapons, getRadialRadius, moveRadialCursor, updateRadialSelectionFromPointer, setRadialMenuOpen, applyEquippedWeaponForArm, cancelRadialSwapSession, rebuildWeaponRangeVisuals
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ラジアル換装の配置定義（7〜10＝左の上から4つ、2〜5＝右の上から4つ）。キーは枠の番号。angleDeg は機体の中心から見た向き（0 が真上）
// 並びは、左右とも上から 腕の上面・腕の下面・肩（取り付け位置は docs/weapons.md の mount。下面は、左が余剰の PB、右が余剰の BL を含めて2つ）
const RADIAL_CLOCK_SPECS = {
  10: { arm: 'LEFT',  role: 'SELECTABLE',  weapon: 'AR',   angleDeg: -48 },
  9:  { arm: 'LEFT',  role: 'EQUIPPED',    weapon: 'BL',   angleDeg: -76 },
  8:  { arm: 'LEFT',  role: 'SELECTABLE',  weapon: 'PB',   angleDeg: -104 },
  7:  { arm: 'LEFT',  role: 'SELECTABLE',  weapon: 'GR',   angleDeg: -132 },
  2:  { arm: 'RIGHT', role: 'EQUIPPED',    weapon: 'AR',   angleDeg: 48 },
  3:  { arm: 'RIGHT', role: 'SELECTABLE',  weapon: 'SG',   angleDeg: 76 },
  4:  { arm: 'RIGHT', role: 'SELECTABLE',  weapon: 'BL',   angleDeg: 104 },
  5:  { arm: 'RIGHT', role: 'SELECTABLE',  weapon: 'ATR',  angleDeg: 132 }
};

// 持ち込んだ武装があるときは、付けたスロットだけを 上面・下面・背中 の順に並べる（空きは出さない）。無ければ上の表のまま
const RADIAL_CARRY_HOURS = { LEFT: [[10, -56], [9, -90], [8, -124]], RIGHT: [[2, 56], [3, 90], [4, 124]] };
function getRadialSpecs() {
  if (!playerCarry) return RADIAL_CLOCK_SPECS;
  const out = {};
  for (const arm in RADIAL_CARRY_HOURS) RADIAL_CARRY_HOURS[arm].forEach(([hour, angleDeg], i) => {
    const slot = WEAPON_SLOTS[i], weapon = playerCarry.loadout[arm][slot];
    if (WEAPONS[weapon]) out[hour] = { arm, role: 'SELECTABLE', weapon, slot, angleDeg };
  });
  return out;
}
// その枠の武器を、いま使っているか（同じ武器を2つ付けているときは、スロットまで見る）
const isRadialSpecEquipped = (spec) => Boolean(spec && equippedArms[spec.arm] === spec.weapon && (!spec.slot || playerCarry.slots[spec.arm] === spec.slot));

const radialState = {
  holdingButton: false,
  pointerId: null,
  pressStartTime: 0,
  menuOpen: false,
  lastPointerX: null,
  lastPointerY: null,
  offsetX: 0,
  offsetY: 0,
  highlightedSlot: null,
  highlightedArm: null,
  highlightedWeapon: null,
  highlightedCarrySlot: undefined    // 持ち込んだ武装のスロット（無ければ undefined）
};
const RADIAL_LONG_TAP_MS = 180;

function getRadialSlotWeapons() {
  return Object.fromEntries(Object.entries(getRadialSpecs()).map(([hour, spec]) => [hour, spec.weapon]));
}

// 画面の大きさ（短い辺）で決まる、枠の並ぶ円の半径
function getRadialRadius() {
  const { w, h } = getViewportSize();
  return Math.min(138, Math.max(114, Math.min(w, h) * 0.34));
}

// 指の動き（感度つき）を、中心からのずれ offsetX/Y に足す
function moveRadialCursor(rawX, rawY) {
  const S = radialState, { w, h } = getViewportSize(), max = Math.min(156, Math.max(126, Math.min(w, h) * 0.37)), sensitivity = 1.65;
  if (Number.isFinite(rawX) && Number.isFinite(rawY)) {
    if (S.lastPointerX !== null && S.lastPointerY !== null) {
      S.offsetX += (rawX - S.lastPointerX) * sensitivity;
      S.offsetY += (rawY - S.lastPointerY) * sensitivity;
    }
    S.lastPointerX = rawX; S.lastPointerY = rawY;
  }
  const dist = Math.hypot(S.offsetX, S.offsetY);
  if (dist > max) { S.offsetX *= max / dist; S.offsetY *= max / dist; }
}

// ずれの向きと近さで枠を選ぶ。使っている武器は選べない
function updateRadialSelectionFromPointer(clientX, clientY) {
  const S = radialState;
  if (!S.menuOpen) return;
  moveRadialCursor(clientX, clientY);
  const dx = S.offsetX, dy = S.offsetY, radius = getRadialRadius(), specs = getRadialSpecs();
  let matchedSlot = null;
  if (Math.hypot(dx, dy) >= 12) {
    const cursorAngle = Math.atan2(dy, dx);
    let bestScore = Infinity;
    for (const hour of [10, 9, 8, 7, 2, 3, 4, 5]) {
      const spec = specs[hour];
      if (!spec) continue;
      const rad = ((spec.angleDeg - 90) * Math.PI) / 180;
      let angleDiff = Math.abs(cursorAngle - Math.atan2(Math.sin(rad), Math.cos(rad)));
      if (angleDiff > Math.PI) angleDiff = Math.PI * 2 - angleDiff;
      const distToNode = Math.hypot(dx - Math.cos(rad) * radius, dy - Math.sin(rad) * radius);
      if (angleDiff > 0.62 && distToNode > 56) continue;
      const score = angleDiff * 95 + distToNode * 0.25 + (Number(S.highlightedSlot) === hour ? -0.14 : 0);
      if (score < bestScore) { bestScore = score; matchedSlot = hour; }
    }
  }
  const spec = matchedSlot !== null && !isRadialSpecEquipped(specs[matchedSlot]) ? specs[matchedSlot] : null;
  S.highlightedSlot = spec ? matchedSlot : null;
  S.highlightedArm = spec ? spec.arm : null;
  S.highlightedWeapon = spec ? spec.weapon : null;
  if (spec) S.highlightedCarrySlot = spec.slot;
}

function setRadialMenuOpen(open, originClientX = null, originClientY = null) {
  radialState.menuOpen = Boolean(open);
  if (!radialState.menuOpen) {
    radialState.highlightedSlot = null;
    radialState.highlightedArm = null;
    radialState.highlightedWeapon = null;
    radialState.lastPointerX = null;
    radialState.lastPointerY = null;
    radialState.offsetX = 0;
    radialState.offsetY = 0;
  } else {
    radialState.lastPointerX = Number.isFinite(originClientX) ? originClientX : null;
    radialState.lastPointerY = Number.isFinite(originClientY) ? originClientY : null;
    radialState.offsetX = 0;
    radialState.offsetY = 0;
  }
  if (centerSwapBtn) {
    centerSwapBtn.classList.toggle('selecting', radialState.menuOpen);
  }
  document.body.classList.toggle('swap-open', radialState.menuOpen);
}

// 武器の持ち替え: EQUIP コマンドを積む（実行は execEquip）
function applyEquippedWeaponForArm(armKey, weaponKey, slot) {
  if (!armKey || !ARM_WEAPON_POOLS[armKey] || !WEAPONS[weaponKey]) return;
  if (!ARM_WEAPON_POOLS[armKey].includes(weaponKey)) return;
  queueMechCommand(mech, { type: 'EQUIP', arm: armKey, weapon: weaponKey, ...(slot && { slot }) });
}

function cancelRadialSwapSession() {
  radialState.holdingButton = false;
  radialState.pointerId = null;
  radialState.pressStartTime = 0;
  if (centerSwapBtn) centerSwapBtn.classList.remove('charging');
  if (centerSwapProgress) centerSwapProgress.style.setProperty('--swap-deg', '0deg');
  setRadialMenuOpen(false);
}

function rebuildWeaponRangeVisuals() {
  const wL = WEAPONS[equippedArms.LEFT] || UNARMED_WEAPON;
  const wR = WEAPONS[equippedArms.RIGHT] || UNARMED_WEAPON;
  // 何も持たない腕は、武器のゲージを出さない
  for (const [id, w] of [['hudArmLeft', wL], ['hudArmRight', wR]]) document.getElementById(id).style.visibility = w === UNARMED_WEAPON ? 'hidden' : '';

  if (typeof leftOuterLine !== 'undefined' && leftOuterLine && typeof leftOuterMat !== 'undefined') {
    leftOuterLine.geometry.dispose();
    leftOuterLine.geometry = buildRangeRingGeometry(wL.maxRange, 'MAX');
    leftOuterMat.color.setHex(wL.color);
  }
  if (typeof leftOuterPulse !== 'undefined' && leftOuterPulse) {
    leftOuterPulse.line.geometry.dispose();
    leftOuterPulse.line.geometry = buildRangeRingGeometry(wL.maxRange, 'MAX');
    leftOuterPulse.mat.color.setHex(wL.color);
  }
  if (typeof leftOuterGlow !== 'undefined' && leftOuterGlow) {
    updateRangeGlowBand(leftOuterGlow, wL.maxRange, wL.color, true);
  }
  if (typeof leftOuterTri !== 'undefined' && leftOuterTri) {
    leftOuterTri.mat.color.setHex(wL.color);
    leftOuterTri.mesh.visible = wL !== UNARMED_WEAPON;
  }

  if (typeof leftInnerLine !== 'undefined' && leftInnerLine && typeof leftInnerMat !== 'undefined') {
    if (wL.minRange > 0.5) {
      leftInnerLine.visible = true;
      leftInnerLine.geometry.dispose();
      leftInnerLine.geometry = buildRangeRingGeometry(wL.minRange, 'MIN');
      leftInnerMat.color.setHex(wL.color);
    } else {
      leftInnerLine.visible = false;
    }
  }
  if (typeof leftInnerPulse !== 'undefined' && leftInnerPulse) {
    if (wL.minRange > 0.5) {
      leftInnerPulse.line.visible = true;
      leftInnerPulse.line.geometry.dispose();
      leftInnerPulse.line.geometry = buildRangeRingGeometry(wL.minRange, 'MIN');
      leftInnerPulse.mat.color.setHex(wL.color);
    } else {
      leftInnerPulse.line.visible = false;
    }
  }
  if (typeof leftInnerGlow !== 'undefined' && leftInnerGlow) {
    updateRangeGlowBand(leftInnerGlow, wL.minRange, wL.color, wL.minRange > 0.5);
  }
  if (typeof leftInnerTri !== 'undefined' && leftInnerTri) {
    leftInnerTri.mat.color.setHex(wL.color);
    leftInnerTri.mesh.visible = wL.minRange > 0.5;
  }

  if (typeof rightOuterLine !== 'undefined' && rightOuterLine && typeof rightOuterMat !== 'undefined') {
    rightOuterLine.geometry.dispose();
    rightOuterLine.geometry = buildRangeRingGeometry(wR.maxRange, 'MAX');
    rightOuterMat.color.setHex(wR.color);
  }
  if (typeof rightOuterPulse !== 'undefined' && rightOuterPulse) {
    rightOuterPulse.line.geometry.dispose();
    rightOuterPulse.line.geometry = buildRangeRingGeometry(wR.maxRange, 'MAX');
    rightOuterPulse.mat.color.setHex(wR.color);
  }
  if (typeof rightOuterGlow !== 'undefined' && rightOuterGlow) {
    updateRangeGlowBand(rightOuterGlow, wR.maxRange, wR.color, true);
  }
  if (typeof rightOuterTri !== 'undefined' && rightOuterTri) {
    rightOuterTri.mat.color.setHex(wR.color);
    rightOuterTri.mesh.visible = wR !== UNARMED_WEAPON;
  }

  if (typeof rightInnerLine !== 'undefined' && rightInnerLine && typeof rightInnerMat !== 'undefined') {
    if (wR.minRange > 0.5) {
      rightInnerLine.visible = true;
      rightInnerLine.geometry.dispose();
      rightInnerLine.geometry = buildRangeRingGeometry(wR.minRange, 'MIN');
      rightInnerMat.color.setHex(wR.color);
    } else {
      rightInnerLine.visible = false;
    }
  }
  if (typeof rightInnerPulse !== 'undefined' && rightInnerPulse) {
    if (wR.minRange > 0.5) {
      rightInnerPulse.line.visible = true;
      rightInnerPulse.line.geometry.dispose();
      rightInnerPulse.line.geometry = buildRangeRingGeometry(wR.minRange, 'MIN');
      rightInnerPulse.mat.color.setHex(wR.color);
    } else {
      rightInnerPulse.line.visible = false;
    }
  }
  if (typeof rightInnerGlow !== 'undefined' && rightInnerGlow) {
    updateRangeGlowBand(rightInnerGlow, wR.minRange, wR.color, wR.minRange > 0.5);
  }
  if (typeof rightInnerTri !== 'undefined' && rightInnerTri) {
    rightInnerTri.mat.color.setHex(wR.color);
    rightInnerTri.mesh.visible = wR.minRange > 0.5;
  }

  if (weaponSpecBox) {
    weaponSpecBox.innerHTML =
      `<div><b>[L-ARM] ${wL.name}</b> ${tx('spec.stats', { min: wL.minRange, max: wL.maxRange, dmg: wL.totalDamage, imp: wL.impactForce })}</div>` +
      `<div style="margin-top:3px;"><b>[R-ARM] ${wR.name}</b> ${tx('spec.stats', { min: wR.minRange, max: wR.maxRange, dmg: wR.totalDamage, imp: wR.impactForce })}</div>` +
      `<div style="color:${bmCss('slate-400')};margin-top:4px;">${tx('spec.note')}</div>`;
  }
}
rebuildWeaponRangeVisuals();
