// ============================================================================
// 16d-hud-editor.js
// HUDエディタ（開発者向け。メインメニューの「共有・その他」と、⚙ 設定 →「開発」から開く）
//  - 開いているあいだゲームは止まり、本物の HUD をそのまま画面に出す（ふだん出ていない部品は見本を出す）
//  - 部品を指で動かし、2本指かスライダーで大きさ、スライダーで濃さを変える。縦画面と横画面は別々（端末を回すと切り替わる）
//  - 変えた値はすぐ保存され、実際のゲームにも効く。書き出しは 07b-hud-layout.js の HUD_LAYOUT_BASE にそのまま貼れる形
//  - クロスヘア（円と十字）は照準の位置・つかまえる範囲そのものなので、ここでは動かせない
// 部品の一覧と値の扱いは 07b-hud-layout.js
// 主な定義: hudEditor, HUD_EDIT_BOX, openHudEditor, closeHudEditor, updateHudEditorFrame, buildHudLayoutExport
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const hudEditor = {
  open: false, sel: 'weapon', preview: false,
  boxes: [],                      // { key, sx, sy: 指の動き（px）→ x, y の値の倍率（向き込み）, x, y, w, h }
  undo: [], pointers: new Map(), drag: null, saved: null, panelFar: false
};
// 枠の大きさを測る要素（部品ごと。[要素の並び] が枠1つ。コンパスは描画の寸法から求める）
const HUD_EDIT_BOX = {
  weapon: [['leftArcBg', 'leftArcLabel', 'leftEquippedTag', 'leftReloadStatusTag'], ['rightArcBg', 'rightArcLabel', 'rightEquippedTag', 'rightReloadStatusTag']],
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
  swap: [['centerSwapBtn']],
  badge: [['pilotBadgeDock']],
  buttons: [['hudBtnRow1']],
  engage: [['respawnEngage']],
  killer: [['killerInfo']]
};
const HUD_EDIT_RESPAWN = ['engage', 'killer'];   // 撃破中だけ出る部品。選んだときだけ見本を出す
const HUD_EDIT_TOUCH_MIN = 44;
const hudEditEl = (id) => document.getElementById(id);
const hudEditLabel = (key) => tx(`hudedit.p_${key}`);

// ---------------------------------------------------------------- 開く・閉じる
function openHudEditor() {
  const E = hudEditor;
  if (E.open || modelViewer.open || netMatch.active) return;
  cancelActiveInput();
  cancelRadialSwapSession();
  E.saved = {
    hand: lastHandedSide, frac: layoutState.currentReticleFracX, landscape: layoutState.isLandscape,
    reticleClass: reticleBox.className, tagText: reticleTag.textContent, tagClass: reticleTag.className,
    commsClass: commsHud.className, name: [...commsName.childNodes], nameClass: commsName.className, text: [...commsText.childNodes],
    killer: killerInfoEl.innerHTML, killerClass: killerInfoEl.className, count: respawnCountEl.textContent, countSize: respawnCountEl.style.fontSize,
    cam: { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov }, spring: Object.fromEntries(HUD_EDIT_CAM_KEYS.map((k) => [k, springCam[k]])),
    rig: { pos: playerRig.root.position.clone(), yaw: playerRig.root.rotation.y, visible: playerRig.root.visible },
    bodyClass: ['killcam', 'respawn-screen'].filter((c) => document.body.classList.contains(c))
  };
  E.open = true;
  E.preview = false; E.undo = []; E.drag = null; E.pointers.clear();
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
  E.open = false;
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
  syncPilotBadge(gameModeState.screen === 'PLAYING', layoutState.isLandscape, lastHandedSide);
  if (gameModeState.screen !== 'PLAYING') { ctx2d.clearRect(0, 0, overlay2d.width, overlay2d.height); }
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
  syncPilotBadge(true, layoutState.isLandscape, lastHandedSide);
  updateArmorArcHUD(1, dt);
  updateShieldArcHUD(1, dt);
  updateCurvedReticleHUD(1, true, false, 1, true, false, 1, false, false);
  renderer.render(scene, camera);
  updateCommsGlow(1 / 60);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ctx2d.clearRect(0, 0, overlay2d.width, overlay2d.height);
  ctx2d.save();
  ctx2d.scale(dpr, dpr);
  drawCompassRing(ctx2d, w);
  updateMechGauge(w, h);
  drawWeaponLabels(ctx2d, w, h);
  ctx2d.restore();
  measureHudBoxes(w);
  drawHudBoxes();
  const side = layoutState.isLandscape ? 'landscape' : 'portrait';
  if (hudEditEl('hudEditOverlay').dataset.side !== side) { hudEditEl('hudEditOverlay').dataset.side = side; placeHudEditPanel(); syncHudEditUi(); }
}

// カメラはふだんの追従カメラの位置に置く（メニューから開いても、自機と自機ゲージが試合中と同じ所に見える）
const HUD_EDIT_CAM_KEYS = ['currentShoulder', 'lookLateralFactor', 'camDistScale', 'camHeightBase', 'stableZoom'];
function placeHudEditCamera(w, h) {
  const L = getTargetHandedLayout(w, h);
  layoutState.isLandscape = L.isLandscape;
  layoutState.currentReticleFracX = layoutState.targetReticleFracX = L.reticleFracX;
  Object.assign(springCam, { currentShoulder: L.shoulder, lookLateralFactor: L.lookLateralFactor, camDistScale: L.camDistScale, camHeightBase: L.camHeight, stableZoom: 0 });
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
  const E = hudEditor;
  E.boxes = [];
  for (const p of HUD_PARTS) {
    if (HUD_EDIT_RESPAWN.includes(p.key) && !HUD_EDIT_RESPAWN.includes(E.sel)) continue;
    if (p.key === 'compass') {
      const r = getCompassRect(w);
      E.boxes.push({ key: p.key, sx: 1, sy: 1, ...r });
      continue;
    }
    if (p.key === 'wname') { E.boxes.push(...getWeaponLabelBoxes()); continue; }
    HUD_EDIT_BOX[p.key].forEach((ids, n) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const id of ids) {
        const el = hudEditEl(id);
        if (!el || el.style.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) continue;
        x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
      }
      const k = p.svg ? 1 / getHudPart('gauge').s : 1;   // 自機ゲージの文字は、円と一緒に拡大縮小される
      if (x1 > x0) E.boxes.push({ key: p.key, sx: k * (p.key === 'weapon' && n === 0 ? -1 : getHudSign(p.key)), sy: k, x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    });
  }
}

function drawHudBoxes() {
  const E = hudEditor, host = hudEditEl('hudEditBoxes');
  while (host.children.length < E.boxes.length) host.appendChild(document.createElement('div'));
  [...host.children].forEach((el, i) => {
    const b = E.boxes[i];
    el.hidden = !b;
    if (!b) return;
    const v = hudLayout.over[layoutState.isLandscape ? 'landscape' : 'portrait'][b.key];
    el.className = `hud-edit-box${b.key === E.sel ? ' on' : ''}${v ? ' edited' : ''}`;
    el.style.left = `${b.x - 4}px`; el.style.top = `${b.y - 4}px`; el.style.width = `${b.w + 8}px`; el.style.height = `${b.h + 8}px`;
  });
}

// ---------------------------------------------------------------- 操作
function selectHudPart(key) {
  hudEditor.sel = key;
  document.body.classList.toggle('hud-edit-respawn', HUD_EDIT_RESPAWN.includes(key));
  measureHudBoxes(getViewportSize().w);
  placeHudEditPanel();
  syncHudEditUi();
}
// 操作パネルは、選んだ部品と反対側へ置く（縦画面は上下、横画面は左右）
function placeHudEditPanel() {
  const E = hudEditor, { w, h } = getViewportSize(), bs = E.boxes.filter((b) => b.key === E.sel);
  if (bs.length) {
    const c = layoutState.isLandscape
      ? bs.reduce((a, b) => a + b.x + b.w / 2, 0) / bs.length / w
      : bs.reduce((a, b) => a + b.y + b.h / 2, 0) / bs.length / h;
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
  setHudPart(hudEditor.sel, { x: from.x + lim(dx, cx, w) * box.sx, y: from.y + lim(dy, cy, h) * box.sy });
}

function hitHudBox(px, py) {
  let best = null, bestScore = Infinity;
  for (const b of hudEditor.boxes) {
    const ex = Math.max(6, (HUD_EDIT_TOUCH_MIN - b.w) / 2), ey = Math.max(6, (HUD_EDIT_TOUCH_MIN - b.h) / 2);
    if (px < b.x - ex || px > b.x + b.w + ex || py < b.y - ey || py > b.y + b.h + ey) continue;
    // 重なっているときは、選んでいる部品 → 枠の中に触れた小さい部品 → 枠が近い部品の順
    const off = Math.hypot(Math.max(b.x - px, 0, px - b.x - b.w), Math.max(b.y - py, 0, py - b.y - b.h));
    const score = b.key === hudEditor.sel ? -1 : off > 0 ? 1e6 + off : b.w * b.h + (b.key === 'wname' ? 1e5 : 0);      // 武器の名前は、ほかの部品と重なっていれば後回し
    if (score < bestScore) { best = b; bestScore = score; }
  }
  return best;
}
function endHudDrag() {
  const E = hudEditor;
  if (!E.drag) return;
  const changed = E.drag.moved;
  E.drag = null;
  hudEditEl('hudEditOverlay').classList.remove('dragging');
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
    const b = hitHudBox(e.clientX, e.clientY);
    if (!b) return;
    if (b.key !== E.sel) selectHudPart(b.key);
    E.drag = { box: { ...b }, x: e.clientX, y: e.clientY, from: getHudPart(b.key), moved: false };
  } else if (E.pointers.size === 2) {
    // 2本指: 選んでいる部品の大きさ
    const [p, q] = [...E.pointers.values()];
    E.drag = { pinch: Math.max(20, Math.hypot(p.x - q.x, p.y - q.y)), from: getHudPart(E.sel), moved: Boolean(E.drag && E.drag.moved) };
  }
}
function onHudEditMove(e) {
  const E = hudEditor, p = E.pointers.get(e.pointerId), D = E.drag;
  if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (!D) return;
  const dx = e.clientX - D.x, dy = e.clientY - D.y;
  let dist = 0;
  if (D.pinch) { const [a, b] = [...E.pointers.values()]; if (!b) return; dist = Math.hypot(a.x - b.x, a.y - b.y); }
  if (!D.moved) {
    if (D.pinch ? Math.abs(dist - D.pinch) < 6 : Math.hypot(dx, dy) < 4) return;   // 触れただけでは動かさない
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
  if (E.drag && (E.drag.pinch || E.pointers.size === 0)) endHudDrag();
}
function setHudEditPreview(on) {
  hudEditor.preview = on;
  hudEditEl('hudEditOverlay').classList.toggle('preview', on);
}

// ---------------------------------------------------------------- 表示
function syncHudEditValues() {
  const v = getHudPart(hudEditor.sel);
  hudEditEl('hudEditScale').value = v.s;
  hudEditEl('hudEditAlpha').value = v.a;
  hudEditEl('hudEditScaleVal').textContent = `×${v.s.toFixed(2)}`;
  hudEditEl('hudEditAlphaVal').textContent = `${Math.round(v.a * 100)}%`;
  hudEditEl('hudEditPos').textContent = `x ${v.x}  y ${v.y}`;
}
function syncHudEditUi() {
  const E = hudEditor, land = layoutState.isLandscape, over = hudLayout.over[land ? 'landscape' : 'portrait'];
  hudEditEl('hudEditSide').textContent = tx(land ? 'hudedit.landscape' : 'hudedit.portrait');
  hudEditEl('hudEditHandBtn').textContent = lastHandedSide === 'LEFT' ? tx('hudedit.hand_left') : tx('hudedit.hand_right');
  const host = hudEditEl('hudEditParts');
  if (!host.children.length) {
    for (const p of HUD_PARTS) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.part = p.key;
      host.appendChild(b);
    }
  }
  for (const b of host.children) {
    b.className = `viewer-chip${b.dataset.part === E.sel ? ' on' : ''}${over[b.dataset.part] ? ' edited' : ''}`;
    b.textContent = hudEditLabel(b.dataset.part);
    if (b.dataset.part === E.sel && b.scrollIntoView) {
      const r = b.offsetLeft - host.offsetLeft;
      if (r < host.scrollLeft || r + b.offsetWidth > host.scrollLeft + host.clientWidth) host.scrollLeft = r - 40;
    }
  }
  hudEditEl('hudEditUndoBtn').disabled = !E.undo.length;
  hudEditEl('hudEditResetBtn').disabled = !over[E.sel];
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
      const v = getHudPart(p.key, land), b = getHudBase(p.key, land), d = { x: 0, y: 0, s: 1, a: p.a };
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
      if (box) moveHudPart(getHudPart(E.sel), box, dx, dy);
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
  on('hudEditResetBtn', () => { pushHudUndo(); setHudPart(E.sel, getHudBase(E.sel)); commitHudEdit(); });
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
