// ============================================================================
// 16l-paint-editor.js
// 機体カラーの画面（メインメニューの「機体カラー」から開く）
//  - モデル・モーションビューワー（16b）の場面とカメラを借りて、本物の自機を見ながら塗る。1本指で回り込み、2本指で拡大・移動
//  - 色は、組み合わせの見本・色の見本・スライダー（色合い・鮮やかさ・明るさ）・番号（#RRGGBB。RGBA で貼っても可、透明度は使わない）で選ぶ
//  - 「決定」で保存。「やめる」なら開く前の色に戻る
// 主な定義: paintEditor, openPaintEditor, closePaintEditor
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const PAINT_SWATCHES = [
  0xe3e7ea, 0xa9b0b6, 0x767d84, 0x4a4f56, 0x2e3136, 0xb79a6b, 0x8a7350, 0x5a4a38, 0x66734f, 0x46513b, 0x2f5d4a, 0x2f8a78,
  0xb3201a, 0x7a1a18, 0xd9662b, 0xe0b040, 0xf0dc50, 0x7fd44a, 0x3aa7d8, 0x2f6fd0, 0x2f4a78, 0x5e4a86, 0xa04a8c, 0xe07aa0
];
const PAINT_GLOW_SWATCHES = [0xef4444, 0xff7a1a, 0xffb020, 0xffe066, 0x9dff5a, 0x34d399, 0x4fd6ff, 0x3aa7ff, 0x6a7bff, 0xb06aff, 0xff5ac8, 0xffffff];
const paintEditor = { open: false, colors: null, sel: 0, hsv: { h: 0, s: 0, v: 0 }, undo: [], before: null, keep: null };
const paintHex = (v) => '#' + v.toString(16).padStart(6, '0').toUpperCase();

function openPaintEditor() {
  const E = paintEditor, V = modelViewer;
  if (E.open || V.open || hudEditor.open || netMatch.active) return false;
  E.keep = { model: V.model, motion: V.motion, speed: V.speed, loop: V.loop, follow: V.follow, night: V.night };
  E.before = mechPaint.current;
  E.colors = (mechPaint.current || MECH_PAINT_PRESETS[0].c).slice();
  E.sel = 0; E.undo = [];
  E.open = true;
  document.body.classList.add('paint-open');
  V.model = getViewerModels().find((x) => x.key === 'PLAYER_' + playerFrameStyle);
  V.motion = null; V.speed = 1; V.loop = V.follow = true; V.night = false;
  viewerEl('paintPresets').querySelector('.paint-strip').innerHTML = MECH_PAINT_PRESETS[0].c.map((c) => `<i style="background:${paintHex(c)}"></i>`).join('');   // 標準の色は機体ごとに違う
  openModelViewer();
  setViewerStageLook(true);
  selectPaintPart(0);
  setViewerView(Math.PI - 0.6, 0.12);
  updateViewerCamera(true);
  return true;
}
function closePaintEditor(save) {
  const E = paintEditor, V = modelViewer;
  if (!E.open) return;
  const ok = save ? saveMechPaint(E.colors) : (mechPaint.current = E.before, true);
  E.open = false;
  closeModelViewer();
  document.body.classList.remove('paint-open');
  Object.assign(V, { speed: E.keep.speed, loop: E.keep.loop, follow: E.keep.follow, night: E.keep.night });
  if (E.keep.model) { V.model = E.keep.model; V.motion = E.keep.motion; }
  setViewerStageLook(true);
  applyMechPaint(playerRig, 'self', mechPaint.current);
  resetPageScroll();
  if (!ok) showActionFeedback(tx('paint.save_fail'), bmCss('amber-400'), 4);
}

// ---------------------------------------------------------------- 色を変える
function markPaintUndo() {
  const E = paintEditor, last = E.undo[E.undo.length - 1];
  if (!last || last.some((v, i) => v !== E.colors[i])) E.undo.push(E.colors.slice());
  if (E.undo.length > 60) E.undo.shift();
}
function refreshPaint() {
  const E = paintEditor;
  mechPaint.current = isDefaultMechPaint(E.colors) ? null : E.colors;
  applyMechPaint(modelViewer.rig, 'self', mechPaint.current);
  renderPaintEditor();
}
function setPaintColor(hex, keepHsv = false) {
  const E = paintEditor;
  E.colors[E.sel] = clampMechPaintColor(hex, E.sel);
  if (!keepHsv) E.hsv = hexToHsv(E.colors[E.sel]);
  refreshPaint();
}
function setPaintAll(colors) {
  const E = paintEditor;
  markPaintUndo();
  E.colors = colors.map(clampMechPaintColor);
  E.hsv = hexToHsv(E.colors[E.sel]);
  refreshPaint();
}
function selectPaintPart(i) {
  const E = paintEditor;
  E.sel = i; E.hsv = hexToHsv(E.colors[i]);
  renderPaintEditor();
}
// おまかせ: 主と副は同じ系統の落ち着いた色、差し色と光は離れた色合いにして、まとまりを保つ
function makeRandomPaint(rnd) {
  const h = rnd() * 360, s = 8 + rnd() * 62, v = 32 + rnd() * 56, turn = (d) => (h + d + 360) % 360;
  return [
    { h, s, v }, { h: turn(rnd() * 30 - 15), s: s * 0.85, v: v * (0.55 + rnd() * 0.2) }, { h, s: s * 0.3, v: 18 + rnd() * 14 },
    { h: turn(120 + rnd() * 120), s: 60 + rnd() * 35, v: 70 + rnd() * 28 }, { h: turn(rnd() * 60 - 30), s: s * 0.4, v: 36 + rnd() * 28 }, { h: turn(120 + rnd() * 120), s: 60 + rnd() * 30, v: 100 }
  ].map((c, i) => clampMechPaintColor(hsvToHex(c), i));
}

// ---------------------------------------------------------------- 画面
function renderPaintEditor() {
  const E = paintEditor, cur = E.colors[E.sel], glow = MECH_PAINT_PARTS[E.sel] === 'glow';
  viewerEl('paintPresets').querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', MECH_PAINT_PRESETS[i].c.every((v, k) => v === E.colors[k])));
  viewerEl('paintParts').querySelectorAll('button').forEach((b, i) => {
    b.classList.toggle('on', i === E.sel); b.setAttribute('aria-pressed', String(i === E.sel));
    b.querySelector('i').style.background = paintHex(E.colors[i]);
  });
  const sw = viewerEl('paintSwatches'), list = glow ? PAINT_GLOW_SWATCHES : PAINT_SWATCHES, kind = glow ? 'glow' : 'body';
  if (sw.dataset.kind !== kind) {
    sw.dataset.kind = kind;
    sw.innerHTML = list.map((c) => `<button type="button" data-color="${c}" style="background:${paintHex(c)}" aria-label="${paintHex(c)}"></button>`).join('');
  }
  sw.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.color) === cur));
  const { h, s, v } = E.hsv, css = (o) => paintHex(hsvToHex(Object.assign({ h, s, v }, o)));
  for (const k of ['h', 's', 'v']) { const el = viewerEl('paint_' + k); if (document.activeElement !== el || Math.abs(Number(el.value) - E.hsv[k]) > 1) el.value = E.hsv[k]; }
  viewerEl('paint_h').style.background = `linear-gradient(90deg,${[0, 60, 120, 180, 240, 300, 360].map((x) => paintHex(hsvToHex({ h: x % 360, s: 85, v: 90 }))).join(',')})`;
  viewerEl('paint_s').style.background = `linear-gradient(90deg,${css({ s: 0, v: Math.max(v, 45) })},${css({ s: 100, v: Math.max(v, 45) })})`;
  viewerEl('paint_v').style.background = `linear-gradient(90deg,${css({ v: 0 })},${css({ v: 100 })})`;
  const hex = viewerEl('paintHexInput');
  if (document.activeElement !== hex) hex.value = paintHex(cur);
  viewerEl('paintUndoBtn').disabled = !E.undo.length;
  viewerEl('paintNightBtn').classList.toggle('on', Boolean(modelViewer.night));
}

(function wirePaintEditor() {
  const E = paintEditor, on = (id, fn) => viewerEl(id).addEventListener('click', fn);
  viewerEl('paintPresets').innerHTML = MECH_PAINT_PRESETS.map((p) => `<button type="button" class="viewer-chip"><span class="paint-strip">${p.c.map((c) => `<i style="background:${paintHex(c)}"></i>`).join('')}</span>${tx(`paint.p_${p.key}`)}</button>`).join('');
  viewerEl('paintParts').innerHTML = MECH_PAINT_PARTS.map((k) => `<button type="button" class="viewer-btn toggle"><i></i>${tx(`paint.part_${k}`)}</button>`).join('');
  const pick = (id, fn) => viewerEl(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) fn(b, [...viewerEl(id).children].indexOf(b)); });
  pick('paintPresets', (b, i) => setPaintAll(MECH_PAINT_PRESETS[i].c));
  pick('paintParts', (b, i) => selectPaintPart(i));
  pick('paintSwatches', (b) => { markPaintUndo(); setPaintColor(Number(b.dataset.color)); });
  on('menuPaintBtn', openPaintEditor);
  on('paintCancelBtn', () => closePaintEditor(false));
  on('paintOkBtn', () => closePaintEditor(true));
  on('paintRandomBtn', () => setPaintAll(makeRandomPaint(fxRandom)));
  on('paintUndoBtn', () => { if (!E.undo.length) return; E.colors = E.undo.pop(); E.hsv = hexToHsv(E.colors[E.sel]); refreshPaint(); });
  on('paintNightBtn', () => { modelViewer.night = !modelViewer.night; setViewerStageLook(true); renderPaintEditor(); });
  for (const k of ['h', 's', 'v']) {
    const el = viewerEl('paint_' + k);
    let editing = false;
    el.addEventListener('input', () => {
      if (!editing) { markPaintUndo(); editing = true; }
      E.hsv[k] = Number(el.value);
      setPaintColor(hsvToHex(E.hsv), true);   // 灰色や暗い色でも、色合いの位置を忘れない
    });
    el.addEventListener('change', () => { editing = false; });
  }
  // 番号: #RRGGBB・#RRGGBBAA（# は省ける）。読めない間は何もしない
  const hex = viewerEl('paintHexInput');
  hex.addEventListener('input', () => {
    const m = hex.value.trim().match(/^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i);
    if (!m) return;
    markPaintUndo();
    setPaintColor(parseInt(m[1], 16));
  });
  hex.addEventListener('keydown', (e) => { if (e.key === 'Enter') hex.blur(); });
  hex.addEventListener('blur', () => { renderPaintEditor(); hex.value = paintHex(E.colors[E.sel]); setTimeout(() => { if (!isTextInputFocused()) resetPageScroll(); }, 0); });
})();
