// ============================================================================
// 04-weapon-radial.js
// ラジアル武器換装メニューと武器別射程表示の再構築
// 主な定義: RADIAL_CLOCK_SPECS, radialState, RADIAL_LONG_TAP_MS, radialCursorEl, getRadialSlotWeapons, positionRadialNodesAroundCenter, positionEquippedWeaponTags, positionRadialGroups, syncRadialWeaponLabels, updateRadialCursorVisual, updateRadialSelectionFromPointer, setRadialMenuOpen, applyEquippedWeaponForArm, cancelRadialSwapSession, rebuildWeaponRangeVisuals
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ラジアル換装の配置定義（7〜10＝左の上から4つ、2〜5＝右の上から4つ）。キーは表示の枠の番号（index.html の radialSlot*）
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
  cursorX: 0,
  cursorY: 0,
  highlightedSlot: null,
  highlightedArm: null,
  highlightedWeapon: null,
  highlightedCarrySlot: undefined,   // 持ち込んだ武装のスロット（無ければ undefined）
  geometry: null   // { cx, cy, radius }: スロット配置の中心（ビューポート座標）と半径
};
const RADIAL_LONG_TAP_MS = 180;
const radialCursorEl = document.getElementById('radialCursor');

function getRadialSlotWeapons() {
  return Object.fromEntries(Object.entries(getRadialSpecs()).map(([hour, spec]) => [hour, spec.weapon]));
}

function positionRadialNodesAroundCenter() {
  const rect = threeCanvas.getBoundingClientRect();
  const w = rect.width || window.innerWidth || 390;
  const h = rect.height || window.innerHeight || 844;
  const cx = rect.left + w * layoutState.currentReticleFracX;
  const cy = rect.top + h * 0.5;
  const radius = Math.min(138, Math.max(114, Math.min(w, h) * 0.34));
  radialState.geometry = { cx, cy, radius };

  const specs = getRadialSpecs();
  for (const hour in radialSlotNodes) if (radialSlotNodes[hour]) radialSlotNodes[hour].style.display = specs[hour] ? '' : 'none';
  Object.keys(specs).forEach((keyStr) => {
    const hour = Number(keyStr);
    const spec = specs[hour];
    const el = radialSlotNodes[hour];
    if (!el) return;
    const rad = ((spec.angleDeg - 90) * Math.PI) / 180;
    const x = cx + Math.cos(rad) * radius;
    const y = cy + Math.sin(rad) * radius;
    el.style.left = `${x.toFixed(1)}px`;
    el.style.top = `${y.toFixed(1)}px`;
    el.dataset.cx = (x - rect.left).toFixed(1);
    el.dataset.cy = (y - rect.top).toFixed(1);
  });
  positionEquippedWeaponTags();
  positionRadialGroups();
}

// 左腕用・右腕用のスロットを、クロスヘア中心・スロットと同じ半径の円弧トラックで囲む
const RADIAL_TRACK_PAD_DEG = 14;
function positionRadialGroups() {
  const geo = radialState.geometry;
  if (!geo) return;
  Object.keys(radialTrackPaths).forEach((arm) => {
    const angles = Object.values(getRadialSpecs()).filter((q) => q.arm === arm).map((q) => q.angleDeg);
    if (!angles.length) { radialTrackPaths[arm].forEach((el) => { if (el) el.setAttribute('d', ''); }); return; }
    const a1 = Math.min(...angles) - RADIAL_TRACK_PAD_DEG;
    const a2 = Math.max(...angles) + RADIAL_TRACK_PAD_DEG;
    const pt = (deg) => {
      const r = (deg * Math.PI) / 180;
      return `${(geo.cx + Math.sin(r) * geo.radius).toFixed(1)} ${(geo.cy - Math.cos(r) * geo.radius).toFixed(1)}`;
    };
    const d = `M ${pt(a1)} A ${geo.radius.toFixed(1)} ${geo.radius.toFixed(1)} 0 0 1 ${pt(a2)}`;
    radialTrackPaths[arm].forEach((el) => { if (el) el.setAttribute('d', d); });
  });
}

// 装備中の武器名タグを、ラジアルメニュー上でその武器が置かれている位置に対応する地点へ表示する
//（例: 左手の 10時スロットの武器を装備中ならレティクル左上）
function positionEquippedWeaponTags() {
  const rect = threeCanvas.getBoundingClientRect();
  const w = rect.width || window.innerWidth || 390;
  const h = rect.height || window.innerHeight || 844;
  const radius = Math.min(138, Math.max(114, Math.min(w, h) * 0.34));
  [['LEFT', leftEquippedTag], ['RIGHT', rightEquippedTag]].forEach(([arm, el]) => {
    if (!el) return;
    const spec = Object.values(getRadialSpecs()).find((q) => q.arm === arm && isRadialSpecEquipped(q));
    if (!spec) { el.style.visibility = 'hidden'; return; }
    const rad = ((spec.angleDeg - 90) * Math.PI) / 180;
    el.style.visibility = '';
    el.style.left = `calc(50% + ${(Math.cos(rad) * radius).toFixed(1)}px)`;
    el.style.top = `calc(50% + ${(Math.sin(rad) * radius).toFixed(1)}px)`;
  });
}

function syncRadialWeaponLabels() {
  const slotMap = getRadialSlotWeapons();
  const activeHour = radialState.highlightedSlot !== null ? Number(radialState.highlightedSlot) : null;
  const specs = getRadialSpecs();
  Object.keys(specs).forEach((keyStr) => {
    const hour = Number(keyStr);
    const wKey = slotMap[hour];
    const spec = specs[hour];
    const w = WEAPONS[wKey];
    const nodeEl = radialSlotNodes[hour];
    const nameEl = radialNameEls[hour];
    if (nameEl) {
      nameEl.textContent = getHudWeaponName(wKey);
      nameEl.style.color = w ? w.cssColor : bmCss('slate-200');
    }
    if (nodeEl) {
      const isHighlighted = activeHour === hour;
      const isEquipped = isRadialSpecEquipped(spec);
      const isSelectable = Boolean(spec && spec.role === 'SELECTABLE' && !isEquipped);
      nodeEl.classList.toggle('highlighted', isHighlighted);
      nodeEl.classList.toggle('current', isEquipped && !isHighlighted);
      nodeEl.classList.toggle('selectable', isSelectable);
      nodeEl.classList.toggle('dimmed-equipped', isEquipped && radialState.menuOpen && !isHighlighted);
    }
  });
}

function updateRadialCursorVisual(rawX, rawY) {
  const rect = threeCanvas.getBoundingClientRect();
  const cx = rect.left + rect.width * layoutState.currentReticleFracX;
  const cy = rect.top + rect.height * 0.5;
  const maxCursorDist = Math.min(156, Math.max(126, Math.min(rect.width, rect.height) * 0.37));
  const sensitivity = 1.65;

  const hasValidPointer = Number.isFinite(rawX) && Number.isFinite(rawY);
  if (hasValidPointer) {
    if (radialState.lastPointerX === null || radialState.lastPointerY === null) {
      radialState.lastPointerX = rawX;
      radialState.lastPointerY = rawY;
    } else {
      const ddx = rawX - radialState.lastPointerX;
      const ddy = rawY - radialState.lastPointerY;
      radialState.lastPointerX = rawX;
      radialState.lastPointerY = rawY;
      radialState.offsetX += ddx * sensitivity;
      radialState.offsetY += ddy * sensitivity;
    }
  }

  let dx = Number.isFinite(radialState.offsetX) ? radialState.offsetX : 0;
  let dy = Number.isFinite(radialState.offsetY) ? radialState.offsetY : 0;
  const dist = Math.hypot(dx, dy);
  if (dist > maxCursorDist && dist > 1e-5) {
    const scale = maxCursorDist / dist;
    dx *= scale;
    dy *= scale;
    radialState.offsetX = dx;
    radialState.offsetY = dy;
  }

  radialState.cursorX = cx + dx;
  radialState.cursorY = cy + dy;
  if (radialCursorEl) {
    radialCursorEl.style.left = `${radialState.cursorX.toFixed(1)}px`;
    radialCursorEl.style.top = `${radialState.cursorY.toFixed(1)}px`;
    radialCursorEl.classList.toggle('on-target', Boolean(radialState.highlightedSlot));
    radialCursorEl.classList.toggle('right-arm', radialState.highlightedArm === 'RIGHT');
  }
  return { x: radialState.cursorX, y: radialState.cursorY };
}

function updateRadialSelectionFromPointer(clientX, clientY) {
  if (!radialState.menuOpen) return;
  const rect = threeCanvas.getBoundingClientRect();
  const cx = rect.left + rect.width * layoutState.currentReticleFracX;
  const cy = rect.top + rect.height * 0.5;
  const cursorPt = updateRadialCursorVisual(clientX, clientY);
  const dx = cursorPt.x - cx;
  const dy = cursorPt.y - cy;
  const distFromCenter = Math.hypot(dx, dy);

  const slotMap = getRadialSlotWeapons(), specs = getRadialSpecs();
  let matchedSlot = null;
  if (distFromCenter >= 12) {
    const cursorAngle = Math.atan2(dy, dx);
    let bestScore = Infinity;
    const candidateHours = [10, 9, 8, 7, 2, 3, 4, 5];

    for (let i = 0; i < candidateHours.length; i++) {
      const hour = candidateHours[i];
      const spec = specs[hour];
      const wKey = slotMap[hour];
      if (!spec || !wKey) continue;
      const nodeEl = radialSlotNodes[hour];
      let nodeX = cx;
      let nodeY = cy;
      if (nodeEl && nodeEl.dataset.cx !== undefined && nodeEl.dataset.cy !== undefined) {
        nodeX = rect.left + parseFloat(nodeEl.dataset.cx);
        nodeY = rect.top + parseFloat(nodeEl.dataset.cy);
      } else {
        const radius = Math.min(138, Math.max(114, Math.min(rect.width, rect.height) * 0.34));
        const rad = ((spec.angleDeg - 90) * Math.PI) / 180;
        nodeX = cx + Math.cos(rad) * radius;
        nodeY = cy + Math.sin(rad) * radius;
      }

      const nodeAngle = Math.atan2(nodeY - cy, nodeX - cx);
      let angleDiff = Math.abs(cursorAngle - nodeAngle);
      if (angleDiff > Math.PI) angleDiff = Math.PI * 2 - angleDiff;

      const distToNode = Math.hypot(cursorPt.x - nodeX, cursorPt.y - nodeY);
      const isPrev = Number(radialState.highlightedSlot) === hour;
      const hysteresis = isPrev ? -0.14 : 0;

      if (angleDiff <= 0.62 || distToNode <= 56) {
        const score = angleDiff * 95 + distToNode * 0.25 + hysteresis;
        if (score < bestScore) {
          bestScore = score;
          matchedSlot = hour;
        }
      }
    }
  }

  const spec = matchedSlot !== null ? specs[matchedSlot] : null;
  const candidateWeapon = matchedSlot !== null ? (slotMap[matchedSlot] || null) : null;
  const isAlreadyEquipped = isRadialSpecEquipped(spec);
  if (spec && candidateWeapon && !isAlreadyEquipped) {
    const arm = spec.arm;
    radialState.highlightedSlot = matchedSlot;
    radialState.highlightedArm = arm;
    radialState.highlightedWeapon = candidateWeapon;
    radialState.highlightedCarrySlot = spec.slot;
  } else {
    radialState.highlightedSlot = null;
    radialState.highlightedArm = null;
    radialState.highlightedWeapon = null;
  }
  if (radialCursorEl) {
    radialCursorEl.classList.toggle('on-target', Boolean(radialState.highlightedSlot));
    radialCursorEl.classList.toggle('right-arm', radialState.highlightedArm === 'RIGHT');
  }
  syncRadialWeaponLabels();
}

function setRadialMenuOpen(open, originClientX = null, originClientY = null) {
  radialState.menuOpen = Boolean(open);
  // メニュー展開中はスロット自体が同じ位置に出るため、HUD側の装備武器名は隠す
  [leftEquippedTag, rightEquippedTag].forEach((el) => { if (el) el.classList.toggle('menu-open', radialState.menuOpen); });
  if (!radialState.menuOpen) {
    radialState.highlightedSlot = null;
    radialState.highlightedArm = null;
    radialState.highlightedWeapon = null;
    radialState.lastPointerX = null;
    radialState.lastPointerY = null;
    radialState.offsetX = 0;
    radialState.offsetY = 0;
  } else {
    positionRadialNodesAroundCenter();
    const rect = threeCanvas.getBoundingClientRect();
    const cx = rect.left + rect.width * layoutState.currentReticleFracX;
    const cy = rect.top + rect.height * 0.5;
    radialState.lastPointerX = Number.isFinite(originClientX) ? originClientX : null;
    radialState.lastPointerY = Number.isFinite(originClientY) ? originClientY : null;
    radialState.offsetX = 0;
    radialState.offsetY = 0;
    radialState.cursorX = cx;
    radialState.cursorY = cy;
    if (radialCursorEl) {
      radialCursorEl.style.left = `${radialState.cursorX.toFixed(1)}px`;
      radialCursorEl.style.top = `${radialState.cursorY.toFixed(1)}px`;
      radialCursorEl.classList.remove('on-target', 'right-arm');
    }
  }
  syncRadialWeaponLabels();
  if (weaponRadialOverlay) {
    weaponRadialOverlay.classList.toggle('active', radialState.menuOpen);
  }
  if (centerSwapBtn) {
    centerSwapBtn.classList.toggle('selecting', radialState.menuOpen);
  }
  if (reticleBox) reticleBox.classList.toggle('radial-menu-open', radialState.menuOpen);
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

// 装備中の武器名を書き換え、変わったときは少しのあいだ濃く出す
const EQUIPPED_TAG_CHANGED_MS = 1200;
function markEquippedTagChanged(el, name) {
  const first = el._weaponName === undefined;   // 起動時の最初の書き込みは「変わった」に数えない
  if (el._weaponName === name) return;
  el._weaponName = name;
  el.textContent = name;
  if (first) return;
  el.classList.add('changed');
  clearTimeout(el._changedTimer);
  el._changedTimer = setTimeout(() => el.classList.remove('changed'), EQUIPPED_TAG_CHANGED_MS);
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

  if (leftEquippedTag) {
    markEquippedTagChanged(leftEquippedTag, getHudWeaponName(equippedArms.LEFT));
    leftEquippedTag.style.color = wL.cssColor;
    leftEquippedTag.style.borderColor = wL.cssColor;
  }
  if (rightEquippedTag) {
    markEquippedTagChanged(rightEquippedTag, getHudWeaponName(equippedArms.RIGHT));
    rightEquippedTag.style.color = wR.cssColor;
    rightEquippedTag.style.borderColor = wR.cssColor;
  }

  if (weaponSpecBox) {
    weaponSpecBox.innerHTML =
      `<div><b>[L-ARM] ${wL.name}</b> ${tx('spec.stats', { min: wL.minRange, max: wL.maxRange, dmg: wL.totalDamage, imp: wL.impactForce })}</div>` +
      `<div style="margin-top:3px;"><b>[R-ARM] ${wR.name}</b> ${tx('spec.stats', { min: wR.minRange, max: wR.maxRange, dmg: wR.totalDamage, imp: wR.impactForce })}</div>` +
      `<div style="color:${bmCss('slate-400')};margin-top:4px;">${tx('spec.note')}</div>`;
  }

  positionEquippedWeaponTags();
  syncRadialWeaponLabels();
}
rebuildWeaponRangeVisuals();
