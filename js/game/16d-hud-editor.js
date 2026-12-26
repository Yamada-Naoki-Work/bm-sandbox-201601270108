// ============================================================================
// 16d-hud-editor.js
// HUDエディタ（開発者向け。メインメニューの「共有・その他」と、⚙ 設定 →「開発」から開く）
//  - 開いているあいだゲームは止まり、本物の HUD をそのまま画面に出す（ふだん出ていない部品は見本を出す）
//  - 部品を指で動かし、2本指かスライダーで大きさ、スライダーで濃さを変える。縦画面と横画面は別々（端末を回すと切り替わる）
//  - 2本指で長押しすると、画面ごと動かせる（操作パネルに隠れた部品を出すため。HUD の値は変わらない。閉じると戻る）
//  - 重ね順（前へ・後ろへは、重なっている部品を1つ越える）と、利き手で左右が入れ替わる部品の固定を、部品ごとに変えられる
//  - 変えた値はすぐ保存され、実際のゲームにも効く。書き出しは 07b-hud-layout.js の HUD_LAYOUT_BASE にそのまま貼れる形
//  - 武器に関わる部品（左右の武器・武器の名前・敵の武器の名前）を選ぶと、武器の欄が出る。1つ選ぶと、その武器を持った姿で、その武器の表示だけを出す（閉じると元の装備に戻る）
//    位置・大きさ・濃さは武器ごとではなく、部品ごとに共通
//  - 相手のまわりの表示とカバーの文字は、選んだときだけ見本を出す（HUD_EDIT_ONLY）
//  - クロスヘア（円と十字）は照準の位置・つかまえる範囲そのものなので、ここでは動かせない
// 部品の一覧と値の扱いは 07b-hud-layout.js
// 主な定義: hudEditor, HUD_EDIT_BOX, openHudEditor, closeHudEditor, updateHudEditorFrame, buildHudLayoutExport
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const hudEditor = {
  open: false, sel: 'gauge', preview: false,
  weapon: null,                   // 見ている武器: null 使用中 / 'ALL' 全部 / スロット { arm: 'LEFT'|'RIGHT', slot: 'upper'|'lower'|'shoulder' }。all: true なら、全部を出したまま、そのスロットを動かす
  pan: { x: 0, y: 0 },            // 2本指の長押しで画面ごとずらしている量（px）。見ているだけのとき（preview）は 0 で出す
  before: null,                   // 指を置く前に選んでいた部品と武器（画面を動かすだけなら、選び直さない）
  boxes: [],                      // 画面をずらす前の座標。{ key, sx, sy: 指の動き（px）→ x, y の値の倍率（向き込み）, x, y, w, h }
  undo: [], pointers: new Map(), drag: null, saved: null, panelFar: false
};
// 枠の大きさを測る要素（部品ごと。[要素の並び] が枠1つ。コンパスは描画の寸法から求める）
const HUD_EDIT_BOX = {
  oor: [['leftOorAlert'], ['rightOorAlert']],
  boost: [['bottomArcBg', 'lowBoostAlert']],
  locktag: [['reticleTag']],
  gauge: [['mechGaugeRing']],
  shield_pct: [['shieldArcPct']],
  armor_pct: [['armorArcPct']],
  shield_label: [['shieldGaugeLabel']],
  armor_label: [['armorGaugeLabel']],
  toast: [['actionToast']],
  comms: [['commsHud']],
  timer: [['mode120TimerBanner']],
  mcue: [['meleeCue']],
  swap: [['centerSwapBtn']],
  badge: [['pilotBadgeDock']],
  buttons: [['hudBtnRow1']],
  engage: [['respawnEngage']],
  killer: [['killerInfo']]
};
const HUD_EDIT_RESPAWN = ['engage', 'killer'];   // 撃破中だけ出る部品
const HUD_EDIT_ONLY = [HUD_EDIT_RESPAWN, ['foe_name', 'foe_wname', 'foe_gauge'], ['cover'], ['mcue'], ['vault'], ['oor']];   // 同じ組のどれかを選んだときだけ、見本と枠を出す
const HUD_EDIT_WEAPON_PARTS = ['wname', 'foe_wname'];   // 武器の欄を出す部品
const HUD_EDIT_TOUCH_MIN = 44;
const HUD_EDIT_HOLD_MS = 350;        // 2本指の長押しとみなす時間
const HUD_EDIT_PAN_MAX = 0.6;        // 画面をずらせる量（画面の幅・高さに対する割合）
const hudEditEl = (id) => document.getElementById(id);
const hudEditLabel = (key) => tx(`hudedit.p_${key}`);

// いま見本を出しているか（組に入っていない部品は、いつも出ている）
function isHudEditSample(key) {
  if (!hudEditor.open) return false;
  const g = HUD_EDIT_ONLY.find((q) => q.includes(key));
  return !g || g.includes(hudEditor.sel);
}

// ---------------------------------------------------------------- 武器を1つずつ見る
// 15e-weapon-labels.js が呼ぶ。w: getMountedWeapons の1つ
const isHudEditAllWeapons = () => hudEditor.weapon === 'ALL' || Boolean(hudEditor.weapon && hudEditor.weapon.all);
function isHudEditWeaponShown(w) {
  const V = hudEditor.weapon;
  if (isHudEditAllWeapons()) return true;
  if (!V) return w.active || isHudEditSample('foe_wname');      // 相手の分は、使っていない武器も出るのがふだんの姿
  return w.slot === V.slot && w.side === (V.arm === 'LEFT' ? -1 : 1);
}
// そのスロットの見本に持たせる武器: 持ち込んだ武装 → 使っている武器 → 武器の並びで先のもの（どれも、そこに付く武器だけ）
function getHudEditSlotWeapon({ arm, slot }) {
  const S = hudEditor.saved, own = S.carry && S.carry.loadout[arm][slot];
  return [own, S.arms[arm], ...ARM_WEAPON_POOLS[arm]].find((k) => WEAPONS[k] && WEAPONS[k].mount === slot);
}
// 位置を変える部品。武器の名前でスロットを選んでいるときは、そのスロットだけ（大きさ・濃さ・重ね順は、いつも選んでいる部品の全部）
function getHudEditPosKey() {
  const { sel, weapon: V } = hudEditor;
  return sel === 'wname' && V && V !== 'ALL' ? getHudSlotKey(V.arm, V.slot, V.all) : sel;
}
// 「この部品を元に」で戻す部品。武器の名前の全体では、スロットごとの位置も戻す
function getHudEditResetKeys() {
  const key = getHudEditPosKey();
  return key === 'wname' ? HUD_PARTS.filter((p) => p.key === key || p.slot).map((p) => p.key) : [key];
}
function setHudEditWeapon(view) {
  const E = hudEditor;
  E.weapon = view;
  equipHudEditArms({ ...E.saved.arms, ...(view && view !== 'ALL' && !view.all ? { [view.arm]: getHudEditSlotWeapon(view) } : {}) });
}
// 装備を見た目ごと入れ替える（ゲームの値は、閉じるときに戻す）。肩の武器は、構え終わった姿にする
function equipHudEditArms(arms) {
  if (arms.LEFT === equippedArms.LEFT && arms.RIGHT === equippedArms.RIGHT) return;
  equippedArms.LEFT = arms.LEFT; equippedArms.RIGHT = arms.RIGHT;
  syncRigArmWeapons();
  rebuildWeaponRangeVisuals();
  const B = playerRig.frame;
  if (!B) return;
  if (B.guns) syncFrameGuns(B, mech, 0);
  if (B.back && B.mo) for (let i = 0; i < 30; i++) updateBackWeapon(B, mech, 0.05);
}
function setHudEditCarry(carry) {
  if (playerCarry === carry) return;
  playerCarry = mech.carry = carry;
  rebuildWeaponRangeVisuals();
  if (playerRig.frame && playerRig.frame.guns) syncFrameGuns(playerRig.frame, mech, 0);
}
const getHudEditBack = () => Object.values((playerRig.frame && playerRig.frame.back) || {});
// 肩の武器の動きの途中の値（数・真偽だけ）を控えて、閉じるときに戻す
const saveHudEditBack = () => getHudEditBack().map((W) => Object.fromEntries(Object.entries(W).filter(([, v]) => typeof v === 'number' || typeof v === 'boolean')));
function restoreHudEditBack(list) {
  const B = playerRig.frame;
  getHudEditBack().forEach((W, i) => Object.assign(W, list[i]));
  if (B && B.back && B.mo) updateBackWeapon(B, mech, 0);
}
function buildHudEditWeaponChips() {
  const host = hudEditEl('hudEditWeapons'), E = hudEditor, on = HUD_EDIT_WEAPON_PARTS.includes(E.sel);
  host.hidden = !on;
  if (!on) return;
  const views = E.sel === 'foe_wname' ? [[null, tx('hudedit.w_all')]] : [[null, tx('hudedit.w_active')]];      // 相手の分は、いつも全部が出る
  if (E.sel === 'wname') views.push(['ALL', tx('hudedit.w_all')]);
  for (const arm of ['LEFT', 'RIGHT']) for (const slot of WEAPON_SLOTS) views.push([isHudEditAllWeapons() ? { arm, slot, all: true } : { arm, slot }, hudEditLabel(getHudSlotKey(arm, slot))]);      // 「全部」のときは、出したまま動かす武器を選ぶ
  const same = (a, b) => a === b || Boolean(a && b && a.slot && a.slot === b.slot && a.arm === b.arm);
  const at = host.scrollLeft, over = hudLayout.over[layoutState.isLandscape ? 'landscape' : 'portrait'];
  host.replaceChildren(...views.map(([v, label]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.className = `viewer-chip${same(v, E.weapon) || (v === 'ALL' && isHudEditAllWeapons()) ? ' on' : ''}${E.sel === 'wname' && v && v.slot && over[getHudSlotKey(v.arm, v.slot, v.all)] ? ' edited' : ''}`;
    b.dataset.weapon = v && v.slot ? `${v.arm}:${v.slot}` : v || '';
    b.addEventListener('click', () => { setHudEditWeapon(v); updateHudEditorFrame(0); placeHudEditPanel(); syncHudEditUi(); });
    return b;
  }));
  host.scrollLeft = at;
  scrollHudEditChip(host, [...host.querySelectorAll('.on')].pop());
}
// 選んでいるボタンが見えるところまで横に送る
function scrollHudEditChip(host, b) {
  const r = b.offsetLeft - host.offsetLeft;
  if (r < host.scrollLeft || r + b.offsetWidth > host.scrollLeft + host.clientWidth) host.scrollLeft = r - 40;
}

// ---------------------------------------------------------------- 相手とカバーの見本
// ロックオンした相手が照準の位置にいるつもりの、画面上の位置と大きさ（相手はこちらを向いているので、左右の武器は逆に見える）
function getHudEditFoeBody(w, h) { return { mx: w * layoutState.currentReticleFracX, my: h * 0.5, body: 24, face: -1 }; }
const HUD_EDIT_FOE = { hp: 1, maxHp: 1, mech: { shield: 1, shieldMax: 1 } };      // 敵のゲージの見本（満タン）
function drawHudEditSamples(w, h) {
  if (isHudEditSample('foe_name')) {
    const { mx, my } = getHudEditFoeBody(w, h);
    ctx2d.save();
    ctx2d.globalAlpha = HUD_ALPHA_MAX;
    drawLockBrackets(ctx2d, mx, my, false);
    ctx2d.restore();
    drawEnemyMessiahInfo(ctx2d, { profile: { pilot: 'ACTOR', mech: 'MESSIAH', emblem: pilotProfile ? pilotProfile.emblem : 0 } }, mx, my, 13, w);
    drawFoeGauge(ctx2d, HUD_EDIT_FOE, mx, my, 13, 24, w, h);
  }
  if (isHudEditSample('vault')) drawVaultGuide(ctx2d, w, h, ['up', 'down', 'left', 'right']);
  if (isHudEditSample('cover')) {
    const [x0, x1, y0, y1] = h > w ? [0.18, 0.82, 0.6, 0.7] : [0.3, 0.7, 0.62, 0.86];
    drawCoverShotHud(ctx2d, w, h, [{ x: w * x0, y: h * y0 }, { x: w * x1, y: h * y0 }, { x: w * x1, y: h * y1 }, { x: w * x0, y: h * y1 }]);
  }
}

// ---------------------------------------------------------------- 開く・閉じる
function openHudEditor() {
  const E = hudEditor;
  if (E.open || modelViewer.open || netMatch.active) return;
  cancelActiveInput();
  cancelRadialSwapSession();
  E.saved = {
    arms: { LEFT: equippedArms.LEFT, RIGHT: equippedArms.RIGHT }, carry: playerCarry, back: saveHudEditBack(),
    hand: lastHandedSide, frac: layoutState.currentReticleFracX, landscape: layoutState.isLandscape,
    reticleClass: reticleBox.className, tagText: reticleTag.textContent, tagClass: reticleTag.className,
    commsClass: commsHud.className, name: [...commsName.childNodes], nameClass: commsName.className, text: [...commsText.childNodes],
    killer: killerInfoEl.innerHTML, killerClass: killerInfoEl.className, count: respawnCountEl.textContent, countSize: respawnCountEl.style.fontSize,
    cam: { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov }, spring: Object.fromEntries(HUD_EDIT_CAM_KEYS.map((k) => [k, springCam[k]])),
    rig: { pos: playerRig.root.position.clone(), yaw: playerRig.root.rotation.y, visible: playerRig.root.visible },
    bodyClass: ['killcam', 'respawn-screen', 'mech-down', 'hud-boot'].filter((c) => document.body.classList.contains(c))
  };
  E.open = true;
  E.weapon = null;
  setHudEditCarry(null);      // 武器を1つずつ見られるように、テストモードで外した武器も持っていることにする
  E.pan = { x: 0, y: 0 }; E.preview = false; E.undo = []; E.drag = null; E.pointers.clear();
  document.body.classList.remove(...E.saved.bodyClass);
  document.body.classList.add('hud-edit');
  // 見本
  reticleBox.className = 'reticle-box';
  reticleTag.className = 'reticle-tag'; reticleTag.textContent = tx('lock.capturing_tag', { pct: 50 });
  commsHud.className = 'comms-hud';
  commsName.className = 'comms-name'; commsName.textContent = tx('hudedit.sample_name');
  commsText.textContent = tx('hudedit.sample_text');
  syncCommsRule();
  killerInfoEl.className = 'killer-info';
  killerInfoEl.querySelector('.killer-emblem').innerHTML = pilotEmblemSvg(pilotProfile ? pilotProfile.emblem : 0);
  killerInfoEl.querySelector('.killer-pilot').textContent = 'PILOT';
  killerInfoEl.querySelector('.killer-mech').textContent = 'MESSIAH';
  killerInfoEl.querySelector('.killer-weapon').textContent = WEAPONS.AR.name;
  respawnCountEl.textContent = '03.00s';
  hudEditEl('hudEditOverlay').classList.add('open');
  settleHudRings(1, 1);
  selectHudPart(E.sel);
  fitRespawnCountdown();
  updateHudEditorFrame(0);
}
function closeHudEditor() {
  const E = hudEditor, S = E.saved;
  if (!E.open) return;
  endHudDrag();
  E.pan = { x: 0, y: 0 }; applyHudEditPan();
  leftOorAlert.classList.remove('active'); rightOorAlert.classList.remove('active');
  E.weapon = null;
  equipHudEditArms(S.arms);
  setHudEditCarry(S.carry);
  restoreHudEditBack(S.back);
  E.open = false;
  weaponLabelTop.hidden = true;
  updateMeleeCue();
  E.pointers.clear();
  hudEditEl('hudEditOverlay').classList.remove('open');
  document.body.classList.remove('hud-edit', 'hud-edit-respawn');
  document.body.classList.add(...S.bodyClass);
  reticleBox.className = S.reticleClass;
  reticleTag.className = S.tagClass; reticleTag.textContent = S.tagText;
  commsHud.className = S.commsClass;
  commsName.className = S.nameClass; commsName.replaceChildren(...S.name); commsText.replaceChildren(...S.text);
  syncCommsRule();
  killerInfoEl.innerHTML = S.killer; killerInfoEl.className = S.killerClass;
  respawnCountEl.textContent = S.count; respawnCountEl.style.fontSize = S.countSize;
  lastHandedSide = S.hand;
  if (S.landscape === layoutState.isLandscape) { layoutState.currentReticleFracX = S.frac; Object.assign(springCam, S.spring); }
  camera.position.copy(S.cam.pos); camera.quaternion.copy(S.cam.quat); camera.fov = S.cam.fov;
  playerRig.root.position.copy(S.rig.pos); playerRig.root.rotation.y = S.rig.yaw; playerRig.root.visible = S.rig.visible;
  syncHudLayout(layoutState.isLandscape, lastHandedSide);
  syncPilotBadge(gameModeState.screen === 'PLAYING', layoutState.isLandscape, getHudHand('badge', lastHandedSide));
  applyHandedSwapButtonPosition();
  if (gameModeState.screen !== 'PLAYING') { ctx2d.clearRect(0, 0, overlay2d.width, overlay2d.height); beginHudLayers(); endHudLayers(); }
  respawnView.band = null;   // 部品の位置が変わったので、機体を入れる範囲を測り直す（15c-respawn-view.js）
  settleHudRings(mech.hp / mech.maxHp, mech.shieldMax > 0 && !mech.isDestroyed ? mech.shield / mech.shieldMax : 0);
  simAccumulator = 0;
  resizeViewport();
}

// 見本の値との切り替えを「値が変わった」とみなして点滅させない
function settleHudRings(armor, shield) {
  syncArmorHudImmediate(armor);
  Object.assign(shieldHudState, { prev: shield, hold: 0, hit: 0 });
  updateArmorArcHUD(armor, 0); updateShieldArcHUD(shield, 0);
}

// ---------------------------------------------------------------- 毎フレーム（ゲームの代わりに stepFrame が呼ぶ）
function updateHudEditorFrame(dt) {
  const E = hudEditor;
  const { w, h } = getViewportSize();
  placeHudEditCamera(w, h);
  syncHudLayout(layoutState.isLandscape, lastHandedSide);
  syncPilotBadge(true, layoutState.isLandscape, getHudHand('badge', lastHandedSide));
  applyHandedSwapButtonPosition();
  if (reticleShift.layered !== hudLayers.on) placeReticleShift();
  updateArmorArcHUD(1, dt);
  updateShieldArcHUD(1, dt);
  updateCurvedReticleHUD(isHudEditSample('oor'), isHudEditSample('oor'), 1, false, false);
  renderer.render(scene, camera);
  updateCommsGlow(1 / 60);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  beginHudLayers();
  ctx2d.clearRect(0, 0, overlay2d.width, overlay2d.height);
  ctx2d.save();
  ctx2d.scale(dpr, dpr);
  drawCompassRing(ctx2d, w);
  drawReticle(ctx2d, w, h, { locked: isHudEditSample('foe_name') });
  updateMechGauge(w, h);
  drawWeaponLabels(ctx2d, w, h);
  drawHudEditSamples(w, h);
  updateMeleeCue();
  ctx2d.restore();
  endHudLayers();
  measureHudBoxes(w);
  drawHudBoxes();
  const side = layoutState.isLandscape ? 'landscape' : 'portrait';
  if (hudEditEl('hudEditOverlay').dataset.side !== side) { hudEditEl('hudEditOverlay').dataset.side = side; placeHudEditPanel(); syncHudEditUi(); }
}

// カメラはふだんの追従カメラの位置に置く（メニューから開いても、自機と自機ゲージが試合中と同じ所に見える）
const HUD_EDIT_CAM_KEYS = ['currentShoulder', 'lookLateralFactor', 'camDistScale', 'camHeightBase'];
function placeHudEditCamera(w, h) {
  const L = getTargetHandedLayout(w, h);
  layoutState.isLandscape = L.isLandscape;
  layoutState.currentReticleFracX = layoutState.targetReticleFracX = L.reticleFracX;
  Object.assign(springCam, { currentShoulder: L.shoulder, lookLateralFactor: L.lookLateralFactor, camDistScale: L.camDistScale, camHeightBase: L.camHeight });
  const f = computeCameraFrame(mech.yaw, mech.pitch, L.shoulder);
  camera.fov = currentBaseFov;
  camera.position.copy(f.baseCam);
  camera.lookAt(f.freeLook);
  applyCameraReticleViewOffset(w, h);
  camera.updateMatrixWorld();
  playerRig.root.position.copy(mech.pos);
  playerRig.root.rotation.y = mech.yaw;
  playerRig.root.visible = !mech.isDestroyed;
}

function measureHudBoxes(w) {
  const E = hudEditor, pan = getHudEditPan();
  E.boxes = [];
  for (const p of HUD_PARTS) {
    if (p.slot || !isHudEditSample(p.key)) continue;
    if (p.key === 'compass') {
      const r = getCompassRect(w);
      E.boxes.push({ key: p.key, sx: 1, sy: 1, ...r });
      continue;
    }
    if (p.key === 'wname' || p.key === 'foe_wname') { E.boxes.push(...getWeaponLabelBoxes(p.key)); continue; }
    if (p.key === 'foe_name') { const { dir, ...r } = foeInfoBox; E.boxes.push({ key: p.key, sx: dir, sy: 1, ...r }); continue; }
    if (p.key === 'foe_gauge') { E.boxes.push({ key: p.key, sx: 1, sy: 1, ...foeGauge.box }); continue; }
    if (p.key === 'vault') { E.boxes.push(...vaultGuide.boxes.map(({ x, y, w: bw, h: bh }) => ({ key: p.key, sx: 1, sy: 1, x, y, w: bw, h: bh }))); continue; }
    if (p.key === 'cover') { E.boxes.push({ key: p.key, sx: 1, sy: 1, ...coverShotBox }); continue; }
    HUD_EDIT_BOX[p.key].forEach((ids, n) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const id of ids) {
        const el = hudEditEl(id);
        if (!el || el.style.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) continue;
        x0 = Math.min(x0, r.left - pan.x); y0 = Math.min(y0, r.top - pan.y); x1 = Math.max(x1, r.right - pan.x); y1 = Math.max(y1, r.bottom - pan.y);
      }
      const k = p.svg ? 1 / getHudPart('gauge').s : 1;   // 自機ゲージの文字は、円と一緒に拡大縮小される
      if (x1 > x0) E.boxes.push({ key: p.key, sx: k * (p.key === 'oor' && n === 0 ? -1 : getHudSign(p.key)), sy: k, x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    });
  }
}

// 全部を出しているあいだにスロットを選んでいれば、そのスロットの枠だけ
function isHudEditBoxPicked(b) { const V = hudEditor.weapon; return !(V && V.all && b.slot) || (b.slot.arm === V.arm && b.slot.slot === V.slot); }
function drawHudBoxes() {
  const E = hudEditor, host = hudEditEl('hudEditBoxes');
  while (host.children.length < E.boxes.length) host.appendChild(document.createElement('div'));
  [...host.children].forEach((el, i) => {
    const b = E.boxes[i];
    el.hidden = !b;
    if (!b) return;
    const v = hudLayout.over[layoutState.isLandscape ? 'landscape' : 'portrait'][b.key];
    el.className = `hud-edit-box${b.key === E.sel && isHudEditBoxPicked(b) ? ' on' : ''}${v ? ' edited' : ''}`;
    el.style.left = `${b.x - 4}px`; el.style.top = `${b.y - 4}px`; el.style.width = `${b.w + 8}px`; el.style.height = `${b.h + 8}px`;
  });
}

// ---------------------------------------------------------------- 操作
function selectHudPart(key) {
  hudEditor.sel = key;
  if (hudEditor.weapon && (!HUD_EDIT_WEAPON_PARTS.includes(key) || (key !== 'wname' && isHudEditAllWeapons()))) setHudEditWeapon(null);
  document.body.classList.toggle('hud-edit-respawn', HUD_EDIT_RESPAWN.includes(key));
  updateHudEditorFrame(0);   // 見本を描いてから枠を測る
  placeHudEditPanel();
  syncHudEditUi();
}
// 操作パネルは、選んだ部品と反対側へ置く（縦画面は上下、横画面は左右）
function placeHudEditPanel() {
  hudEditEl('hudEditPanel').classList.toggle('slots', isHudEditAllWeapons());      // 全部の武器: 名前が画面の中ほどに並ぶので、共通の設定（大きさなど。「使用中」で変える）を隠してパネルを小さく
  const E = hudEditor, { w, h } = getViewportSize(), bs = E.boxes.filter((b) => b.key === E.sel && isHudEditBoxPicked(b));
  if (bs.length) {
    const c = layoutState.isLandscape
      ? (bs.reduce((a, b) => a + b.x + b.w / 2, 0) / bs.length + E.pan.x) / w
      : (bs.reduce((a, b) => a + b.y + b.h / 2, 0) / bs.length + E.pan.y) / h;
    if (c > 0.52) E.panelFar = true; else if (c < 0.48) E.panelFar = false;
  }
  hudEditEl('hudEditPanel').classList.toggle('far', E.panelFar);
}
function pushHudUndo() {
  const s = JSON.stringify(hudLayout.over);
  if (hudEditor.undo[hudEditor.undo.length - 1] !== s) hudEditor.undo.push(s);
  if (hudEditor.undo.length > 100) hudEditor.undo.shift();
}
// 1回の操作のあと: 何も変わっていなければ「戻す」の記録を捨て、保存する
function commitHudEdit() {
  const u = hudEditor.undo;
  if (u.length && u[u.length - 1] === JSON.stringify(hudLayout.over)) u.pop();
  saveHudLayout();
  syncHudEditUi();
}
// 指・ボタンの動き（px）を、部品の中心が画面の外へ出ない範囲に収めて当てる
function moveHudPart(from, box, dx, dy) {
  const { w, h } = getViewportSize(), m = 16, cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const lim = (d, c, size) => Math.min(Math.max(size - m - c, 0), Math.max(Math.min(m - c, 0), d));
  // 画面の端で止まっている武器の名前は、内側へ動かしたら、止まっている所から動かす（1つだけ選んでいるとき）
  const key = getHudEditPosKey(), ox = lim(dx, cx, w) * box.sx, cut = key !== hudEditor.sel && ox < 0 ? box.cut || 0 : 0;
  setHudPart(key, { x: from.x - cut + ox, y: from.y + lim(dy, cy, h) * box.sy });
}

function hitHudBox(sx, sy) {
  const pan = getHudEditPan(), px = sx - pan.x, py = sy - pan.y;
  let best = null, bestScore = Infinity;
  for (const b of hudEditor.boxes) {
    const ex = Math.max(6, (HUD_EDIT_TOUCH_MIN - b.w) / 2), ey = Math.max(6, (HUD_EDIT_TOUCH_MIN - b.h) / 2);
    if (px < b.x - ex || px > b.x + b.w + ex || py < b.y - ey || py > b.y + b.h + ey) continue;
    // 重なっているときは、選んでいる部品 → 枠の中に触れた小さい部品 → 枠が近い部品の順
    const off = Math.hypot(Math.max(b.x - px, 0, px - b.x - b.w), Math.max(b.y - py, 0, py - b.y - b.h));
    const score = b.key === hudEditor.sel ? -1e6 + off * 1e3 + Math.hypot(px - b.x - b.w / 2, py - b.y - b.h / 2) - (isHudEditAllWeapons() && isHudEditBoxPicked(b) ? 0.5 : 0) : off > 0 ? 1e6 + off : b.w * b.h + (b.key === 'wname' || b.key === 'foe_wname' ? 1e5 : 0);      // 武器の名前は、ほかの部品と重なっていれば後回し
    if (score < bestScore) { best = b; bestScore = score; }
  }
  return best;
}
function endHudDrag() {
  const E = hudEditor;
  if (!E.drag) return;
  const changed = E.drag.moved;
  clearTimeout(E.drag.timer);
  E.drag = null;
  hudEditEl('hudEditOverlay').classList.remove('dragging', 'panning');
  if (!changed) return;
  commitHudEdit();
  measureHudBoxes(getViewportSize().w);
  placeHudEditPanel();
}
function onHudEditDown(e) {
  const E = hudEditor;
  if (E.preview) { setHudEditPreview(false); return; }
  E.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try { hudEditEl('hudEditStage').setPointerCapture(e.pointerId); } catch (_) {}
  if (E.pointers.size === 1) {
    E.before = { sel: E.sel, weapon: E.weapon };
    const b = hitHudBox(e.clientX, e.clientY);
    if (!b) return;
    if (b.key !== E.sel) selectHudPart(b.key);
    if (b.key === 'wname' && b.slot && isHudEditAllWeapons()) { setHudEditWeapon({ ...b.slot, all: true }); drawHudBoxes(); syncHudEditUi(); }      // 全部を出しているときは、触れた武器だけを動かす
    E.drag = { box: { ...b }, x: e.clientX, y: e.clientY, from: getHudPart(getHudEditPosKey()), moved: false };
  } else if (E.pointers.size === 2) {
    // 2本指: 開く・閉じると選んでいる部品の大きさ、止めたまま（長押し）か、そろえて動かすと画面ごと移動
    endHudDrag();
    const t = getHudEditTwo();
    E.drag = { two: t, pinch: Math.max(20, t.d), from: getHudPart(E.sel), moved: false, timer: setTimeout(startHudEditPan, HUD_EDIT_HOLD_MS) };
  }
}
// 2本の指の間隔 d と真ん中 x, y
function getHudEditTwo() {
  const [p, q] = [...hudEditor.pointers.values()];
  return { d: Math.hypot(p.x - q.x, p.y - q.y), x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
}
function startHudEditPan() {
  const E = hudEditor, B = E.before;
  if (!E.drag || !E.drag.two || E.pointers.size < 2) return;
  clearTimeout(E.drag.timer);
  // 先に置いた指が部品に触れて選び直していたら、元の選択に戻す
  if (B && (B.sel !== E.sel || B.weapon !== E.weapon)) { if (B.sel !== E.sel) selectHudPart(B.sel); if (B.weapon) { setHudEditWeapon(B.weapon); updateHudEditorFrame(0); syncHudEditUi(); } }
  E.drag = { pan: { ...E.pan }, at: getHudEditTwo(), moved: false };
  hudEditEl('hudEditOverlay').classList.add('panning');
  triggerHaptic(20);
}
// 画面をずらす量。見ているだけのときは、ずらさない本当の位置
function getHudEditPan() { return hudEditor.preview ? { x: 0, y: 0 } : hudEditor.pan; }
function applyHudEditPan() {
  const { x, y } = getHudEditPan(), on = x !== 0 || y !== 0, at = (a, b) => (on ? `${a}px ${b}px` : '');
  document.body.classList.toggle('hud-edit-panned', on);
  viewportEl.style.translate = at(x, y);
  hudEditEl('hudEditOverlay').style.translate = at(-x, -y);
  hudEditEl('hudEditBoxes').style.translate = at(x, y);
  hudEditEl('hudEditPanResetBtn').hidden = !(hudEditor.pan.x || hudEditor.pan.y);
}
function setHudEditPan(x, y) {
  const { w, h } = getViewportSize(), lim = (v, size) => Math.round(Math.min(size * HUD_EDIT_PAN_MAX, Math.max(-size * HUD_EDIT_PAN_MAX, v)));
  hudEditor.pan = { x: lim(x, w), y: lim(y, h) };
  applyHudEditPan();
}
function onHudEditMove(e) {
  const E = hudEditor, p = E.pointers.get(e.pointerId), D = E.drag;
  if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (!D) return;
  const dx = e.clientX - D.x, dy = e.clientY - D.y;
  let dist = 0;
  if (D.pinch || D.pan) {
    if (E.pointers.size < 2) return;
    const t = getHudEditTwo();
    if (D.pan) { setHudEditPan(D.pan.x + t.x - D.at.x, D.pan.y + t.y - D.at.y); return; }
    dist = t.d;
    if (!D.moved && Math.abs(dist - D.pinch) < 6 && Math.hypot(t.x - D.two.x, t.y - D.two.y) >= 10) { startHudEditPan(); return; }
  }
  if (!D.moved) {
    if (D.pinch ? Math.abs(dist - D.pinch) < 6 : Math.hypot(dx, dy) < 4) return;   // 触れただけでは動かさない
    clearTimeout(D.timer);
    pushHudUndo();
    D.moved = true;
  }
  hudEditEl('hudEditOverlay').classList.add('dragging');
  if (D.pinch) setHudPart(E.sel, { s: D.from.s * dist / D.pinch });
  else moveHudPart(D.from, D.box, dx, dy);
  syncHudEditValues();
}
function onHudEditUp(e) {
  const E = hudEditor;
  if (!E.pointers.delete(e.pointerId)) return;
  if (E.drag && (E.drag.pinch || E.drag.pan || E.pointers.size === 0)) endHudDrag();
}
// 重ね順を変える。前へ・後ろへは、いま重なっている部品のうち次のものを越える（重なっている部品が無ければ、並びの次を越える）
function moveHudLayer(op) {
  const E = hudEditor, key = E.sel, L = getHudOrder(), i = L.indexOf(key), mine = E.boxes.filter((b) => b.key === key);
  const hits = (k) => E.boxes.some((b) => b.key === k && mine.some((a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));
  let j = { top: L.length - 1, bottom: 0 }[op];
  if (op === 'up') { j = L.findIndex((k, n) => n > i && hits(k)); if (j < 0) j = i + 1; }
  if (op === 'down') { j = i - 1; for (let n = i - 1; n >= 0; n--) if (hits(L[n])) { j = n; break; } }
  if (j === i || j < 0 || j >= L.length) return;
  const rest = L.filter((k) => k !== key), z = (k) => getHudPart(k).z, lo = rest[j - 1], hi = rest[j];
  const want = [...rest.slice(0, j), key, ...rest.slice(j)].join();
  pushHudUndo();
  setHudPart(key, { z: getHudBase(key).z });      // 元の値で同じ並びになるなら、変えていないことにする
  if (getHudOrder().join() !== want) setHudPart(key, { z: lo && hi ? (z(lo) + z(hi)) / 2 : lo ? z(lo) + 1 : z(hi) - 1 });
  updateHudEditorFrame(0);
  commitHudEdit();
}
// 利き手で左右が入れ替わる部品を、いま出ている側で固定する・固定をやめる
function toggleHudSwapHand() {
  const E = hudEditor;
  if (!canHudSwapHand(E.sel)) return;
  pushHudUndo();
  setHudPart(E.sel, { h: getHudPart(E.sel).h ? 0 : lastHandedSide === 'LEFT' ? -1 : 1 });
  updateHudEditorFrame(0);
  commitHudEdit();
}
function setHudEditPreview(on) {
  hudEditor.preview = on;
  applyHudEditPan();
  hudEditEl('hudEditOverlay').classList.toggle('preview', on);
}

// ---------------------------------------------------------------- 表示
function syncHudEditValues() {
  const v = getHudPart(hudEditor.sel), at0 = getHudPart(getHudEditPosKey());
  hudEditEl('hudEditScale').value = v.s;
  hudEditEl('hudEditAlpha').value = v.a;
  hudEditEl('hudEditScaleVal').textContent = `×${v.s.toFixed(2)}`;
  hudEditEl('hudEditAlphaVal').textContent = `${Math.round(v.a * 100)}%`;
  hudEditEl('hudEditPos').textContent = `x ${at0.x}  y ${at0.y}`;
  const order = getHudOrder(), at = order.indexOf(hudEditor.sel);
  hudEditEl('hudEditLayerVal').textContent = `${at + 1}/${order.length}`;
  document.querySelectorAll('#hudEditPanel [data-layer]').forEach((b) => { b.disabled = b.dataset.layer === 'top' || b.dataset.layer === 'up' ? at === order.length - 1 : at === 0; });
  const btn = hudEditEl('hudEditSwapHandBtn'), can = canHudSwapHand(hudEditor.sel);
  btn.disabled = !can;
  btn.classList.toggle('on', can && v.h !== 0);
  btn.textContent = !can ? tx('hudedit.swap_none') : v.h === 0 ? tx('hudedit.swap_on') : v.h < 0 ? tx('hudedit.swap_fix_left') : tx('hudedit.swap_fix_right');
}
function syncHudEditUi() {
  const E = hudEditor, land = layoutState.isLandscape, over = hudLayout.over[land ? 'landscape' : 'portrait'];
  hudEditEl('hudEditSide').textContent = tx(land ? 'hudedit.landscape' : 'hudedit.portrait');
  hudEditEl('hudEditHandBtn').textContent = lastHandedSide === 'LEFT' ? tx('hudedit.hand_left') : tx('hudedit.hand_right');
  const host = hudEditEl('hudEditParts');
  if (!host.children.length) {
    for (const p of HUD_PARTS) {
      if (p.slot) continue;      // 武器のスロットは、下の段で選ぶ
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.part = p.key;
      host.appendChild(b);
    }
  }
  for (const b of host.children) {
    b.className = `viewer-chip${b.dataset.part === E.sel ? ' on' : ''}${over[b.dataset.part] || (b.dataset.part === 'wname' && HUD_PARTS.some((p) => p.slot && over[p.key])) ? ' edited' : ''}`;
    b.textContent = hudEditLabel(b.dataset.part);
    if (b.dataset.part === E.sel) scrollHudEditChip(host, b);
  }
  buildHudEditWeaponChips();
  hudEditEl('hudEditUndoBtn').disabled = !E.undo.length;
  hudEditEl('hudEditResetBtn').disabled = !getHudEditResetKeys().some((k) => over[k]);
  hudEditEl('hudEditResetAllBtn').disabled = !Object.keys(over).length;
  syncHudEditValues();
}

// ---------------------------------------------------------------- 書き出し
function buildHudLayoutExport() {
  const sides = [['portrait', tx('hudedit.portrait')], ['landscape', tx('hudedit.landscape')]];
  const changes = [], code = [];
  for (const [side, label] of sides) {
    const land = side === 'landscape', rows = [];
    for (const p of HUD_PARTS) {
      const v = getHudPart(p.key, land), b = getHudBase(p.key, land), d = { x: 0, y: 0, s: 1, a: p.a, z: HUD_ORDER.indexOf(p.key), h: 0 };
      const diff = Object.keys(d).filter((k) => v[k] !== d[k]);
      if (diff.length) rows.push(`    ${p.key}: { ${diff.map((k) => `${k}: ${v[k]}`).join(', ')} }`);
      if (hudLayout.over[side][p.key]) changes.push(`- ${label} ${hudEditLabel(p.key)}: ` + Object.keys(d).filter((k) => v[k] !== b[k]).map((k) => `${k} ${b[k]} → ${v[k]}`).join(', '));
    }
    code.push(`  ${side}: {${rows.length ? `\n${rows.join(',\n')}\n  ` : ''}}`);
  }
  if (!changes.length) return '';
  const { w, h } = getViewportSize();
  return `BallisticMessiah ${tx('hudedit.title')}（${getParamBuildLabel()}、${Math.round(w)}×${Math.round(h)}）\n\n` +
    `■ js/07b-hud-layout.js\nconst HUD_LAYOUT_BASE = {\n${code.join(',\n')}\n};\n\n■ ${tx('hudedit.changes')}\n${changes.join('\n')}\n`;
}

// ---------------------------------------------------------------- 操作の配線
(function wireHudEditor() {
  const E = hudEditor;
  const on = (id, fn) => hudEditEl(id).addEventListener('click', fn);
  on('menuHudEditBtn', openHudEditor);
  on('drawerHudEditBtn', openHudEditor);
  on('hudEditCloseBtn', closeHudEditor);
  on('hudEditPreviewBtn', () => setHudEditPreview(true));
  on('hudEditPanResetBtn', () => { setHudEditPan(0, 0); placeHudEditPanel(); });
  on('hudEditSwapHandBtn', toggleHudSwapHand);
  document.querySelectorAll('#hudEditPanel [data-layer]').forEach((b) => b.addEventListener('click', () => moveHudLayer(b.dataset.layer)));
  on('hudEditHandBtn', () => {
    lastHandedSide = lastHandedSide === 'LEFT' ? 'RIGHT' : 'LEFT';
    resizeViewport();
    updateHudEditorFrame(0);
    placeHudEditPanel();
    syncHudEditUi();
  });
  hudEditEl('hudEditParts').addEventListener('click', (e) => { if (e.target.dataset.part) selectHudPart(e.target.dataset.part); });
  for (const [id, k] of [['hudEditScale', 's'], ['hudEditAlpha', 'a']]) {
    const el = hudEditEl(id);
    let editing = false;
    el.addEventListener('input', () => {
      if (!editing) { pushHudUndo(); editing = true; }
      setHudPart(E.sel, { [k]: Number(el.value) });
      syncHudEditValues();
    });
    el.addEventListener('change', () => { editing = false; commitHudEdit(); });
  }
  // 1px ずつ動かす（押し続けると続けて動く）
  document.querySelectorAll('#hudEditPanel [data-nudge]').forEach((b) => {
    const [dx, dy] = b.dataset.nudge.split(',').map(Number);
    let timer = 0;
    const step = () => {
      measureHudBoxes(getViewportSize().w);
      const box = E.boxes.filter((x) => x.key === E.sel).pop();   // 左右の武器は右側を基準（x は外向き）
      if (box) moveHudPart(getHudPart(getHudEditPosKey()), box, dx, dy);
      syncHudEditValues();
    };
    const stop = () => { if (!timer) return; clearTimeout(timer); timer = 0; commitHudEdit(); };
    const repeat = () => { step(); timer = setTimeout(repeat, 40); };
    b.addEventListener('pointerdown', () => { stop(); pushHudUndo(); step(); timer = setTimeout(repeat, 400); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, stop);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  on('hudEditUndoBtn', () => {
    if (!E.undo.length) return;
    hudLayout.over = parseHudOverrides(JSON.parse(E.undo.pop()));
    applyHudLayout(); saveHudLayout(); syncHudEditUi();
  });
  on('hudEditResetBtn', () => { pushHudUndo(); for (const k of getHudEditResetKeys()) setHudPart(k, getHudBase(k)); commitHudEdit(); });
  on('hudEditResetAllBtn', () => { pushHudUndo(); hudLayout.over[layoutState.isLandscape ? 'landscape' : 'portrait'] = {}; applyHudLayout(); commitHudEdit(); });
  on('hudEditCopyBtn', (e) => {
    const text = buildHudLayoutExport(), btn = e.currentTarget;
    const say = (msg) => { btn.textContent = msg; setTimeout(() => { btn.textContent = tx('hudedit.copy'); }, 1600); };
    if (!text) { say(tx('hudedit.no_change')); return; }
    copyTextToClipboard(text).then((ok) => say(ok ? tx('hudedit.copied') : tx('viewer.copy_fail')));
  });
  const stage = hudEditEl('hudEditStage');
  stage.addEventListener('pointerdown', onHudEditDown);
  stage.addEventListener('pointermove', onHudEditMove);
  stage.addEventListener('pointerup', onHudEditUp);
  stage.addEventListener('pointercancel', onHudEditUp);
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
})();
