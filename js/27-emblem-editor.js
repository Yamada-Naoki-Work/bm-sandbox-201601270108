// ============================================================================
// 27-emblem-editor.js
// エンブレムエディタ（パイロット登録の「エンブレムを作る」から開く）
//  - パーツを最大 16 枚重ねて作る。絵の上を1本指で動かし、2本指で大きさと回転を変える。細かい調整はスライダー
//  - 「決定」でパイロット登録に戻る（登録の「決定」を押すまでは保存しない）。作ったものは、8種に切り替えても残る
//  - 実際に出る小ささでの見え方を、横に並べて見せる
// 主な定義: openEmblemEditor, loadCustomEmblem, saveCustomEmblem
// ============================================================================
'use strict';

const CUSTOM_EMBLEM_KEY = 'bm.customEmblem.v1';
function loadCustomEmblem() {
  try { const v = localStorage.getItem(CUSTOM_EMBLEM_KEY); return decodeEmblem(v) ? v : null; } catch (_) { return null; }
}
function saveCustomEmblem(code) { try { localStorage.setItem(CUSTOM_EMBLEM_KEY, code); } catch (_) {} }

const emblemEditor = { layers: [], sel: 0, tab: 'part', undo: [], done: null, touches: new Map(), moved: false };
const emblemEl = (id) => document.getElementById(id);

function openEmblemEditor(start, onDone) {
  const E = emblemEditor;
  E.layers = (isCustomEmblem(start) && decodeEmblem(start)) || presetEmblemLayers(Number.isInteger(start) ? start : 0);
  E.sel = E.layers.length - 1; E.undo = []; E.done = onDone; E.tab = 'part'; E.touches.clear();
  emblemEl('emblemOverlay').classList.add('open');
  renderEmblemEditor();
}
function closeEmblemEditor() { emblemEl('emblemOverlay').classList.remove('open'); emblemEditor.done = null; }

// 変える前の状態を控える（同じ操作の途中では1回だけ呼ぶ）
function markEmblemUndo() {
  const E = emblemEditor, code = E.layers.length ? encodeEmblem(E.layers) : '';
  if (E.undo[E.undo.length - 1] !== code) E.undo.push(code);
  if (E.undo.length > 60) E.undo.shift();
}
function curEmblemLayer() { return emblemEditor.layers[emblemEditor.sel] || null; }
function clampEmblemLayer(l) {
  const c = (v, a, b) => Math.max(a, Math.min(b, v));
  l.x = c(l.x, -40, 40); l.y = c(l.y, -40, 40); l.w = c(l.w, 0.05, 2.55); l.h = c(l.h, 0.05, 2.55); l.r = ((l.r % 256) + 256) % 256;
}

// 絵だけを描き直す（動かしている間はこれだけ呼ぶ）
function renderEmblemStage() {
  const E = emblemEditor;
  const body = E.layers.map((l, i) => emblemLayerMarkup(l, `data-i="${i}"`)).join('');
  emblemEl('emblemStage').innerHTML = `<svg viewBox="-32 -32 64 64" aria-hidden="true"><path class="emblem-guide" d="M0-32V32M-32 0H32"/>${body}${curEmblemLayer() ? '<g id="emblemFrame"></g>' : ''}</svg>`;
  // 選んでいるパーツの囲み
  const g = emblemEl('emblemStage').querySelector(`[data-i="${E.sel}"]`), frame = emblemEl('emblemFrame');
  if (g && frame) {
    const b = g.getBBox(), m = 2;
    frame.setAttribute('transform', g.getAttribute('transform'));
    frame.innerHTML = `<rect class="emblem-frame" vector-effect="non-scaling-stroke" x="${b.x - m}" y="${b.y - m}" width="${b.width + m * 2}" height="${b.height + m * 2}"/>`;
  }
  const small = `<svg viewBox="-32 -32 64 64" aria-hidden="true">${body}</svg>`;
  document.querySelectorAll('.emblem-mini').forEach((el) => { el.innerHTML = small; });
}
function renderEmblemEditor() {
  const E = emblemEditor, l = curEmblemLayer(), n = E.layers.length;
  renderEmblemStage();
  emblemEl('emblemCount').textContent = tx('emblemed.count', { n, max: EMBLEM_MAX_LAYERS });
  emblemEl('emblemLayers').innerHTML = E.layers.map((x, i) => `<button type="button" class="${i === E.sel ? 'selected' : ''}" data-layer="${i}" aria-label="${tx('emblemed.layer', { n: i + 1 })}"><svg viewBox="-32 -32 64 64">${emblemLayerMarkup(Object.assign({}, x, { x: 0, y: 0, w: 0.9, h: 0.9 * Math.min(2, Math.max(0.4, x.h / x.w)) }))}</svg></button>`).join('') +
    `<button type="button" class="add" id="emblemAddBtn" ${n >= EMBLEM_MAX_LAYERS ? 'disabled' : ''}>＋</button>`;
  document.querySelectorAll('#emblemTabs [data-tab]').forEach((b) => { b.classList.toggle('selected', b.dataset.tab === E.tab); b.setAttribute('aria-pressed', String(b.dataset.tab === E.tab)); });
  document.querySelectorAll('[data-emblem-panel]').forEach((p) => { p.hidden = p.dataset.emblemPanel !== E.tab; });
  if (E.tab === 'part') {
    const count = emblemPartCount();
    emblemEl('emblemParts').innerHTML = Array.from({ length: count }, (_, i) => `<button type="button" class="${l && l.p === i ? 'selected' : ''}" data-part="${i}" aria-label="${tx('emblemed.part', { n: i + 1 })}"><svg viewBox="-32 -32 64 64">${emblemPartMarkup(i)}</svg></button>`).join('');
  } else if (E.tab === 'color') {
    emblemEl('emblemColors').innerHTML = EMBLEM_COLORS.map((c, i) => `<button type="button" class="${l && l.c === i ? 'selected' : ''}" data-color="${i}" style="background:${bmCss(c)}" aria-label="${tx('emblemed.color', { n: i + 1 })}"></button>`).join('');
  } else syncEmblemSliders();
  for (const id of ['emblemDupBtn', 'emblemMirrorBtn']) emblemEl(id).disabled = !l || n >= EMBLEM_MAX_LAYERS;
  emblemEl('emblemFlipBtn').disabled = emblemEl('emblemDelBtn').disabled = !l;
  emblemEl('emblemUpBtn').disabled = !l || E.sel >= n - 1;
  emblemEl('emblemDownBtn').disabled = !l || E.sel <= 0;
  emblemEl('emblemUndoBtn').disabled = !E.undo.length;
  emblemEl('emblemOkBtn').disabled = !n;
}
function syncEmblemSliders() {
  const l = curEmblemLayer();
  document.querySelectorAll('#emblemSliders input').forEach((el) => {
    el.disabled = !l;
    if (!l) return;
    const k = el.dataset.k;
    el.value = k === 's' ? Math.sqrt(l.w * l.h) * 100 : k === 'r' ? (l.r > 128 ? l.r - 256 : l.r) : k === 'w' || k === 'h' ? l[k] * 100 : l[k];
  });
}
function addEmblemLayer(layer) {
  const E = emblemEditor;
  if (E.layers.length >= EMBLEM_MAX_LAYERS) return;
  markEmblemUndo();
  E.layers.splice(E.sel + 1, 0, layer);
  E.sel = Math.min(E.sel + 1, E.layers.length - 1);
  renderEmblemEditor();
}

document.addEventListener('DOMContentLoaded', () => {
  const E = emblemEditor, stage = emblemEl('emblemStage');
  if (!stage) return;
  const on = (id, fn) => emblemEl(id).addEventListener('click', fn);
  on('emblemCancelBtn', closeEmblemEditor);
  on('emblemOkBtn', () => { const code = encodeEmblem(E.layers), done = E.done; saveCustomEmblem(code); closeEmblemEditor(); if (done) done(code); });
  on('emblemUndoBtn', () => {
    if (!E.undo.length) return;
    E.layers = decodeEmblem(E.undo.pop()) || [];
    E.sel = Math.max(0, Math.min(E.sel, E.layers.length - 1));
    renderEmblemEditor();
  });
  on('emblemRandomBtn', () => { markEmblemUndo(); E.layers = decodeEmblem(encodeEmblem(makeRandomEmblem(fxRandom))); E.sel = E.layers.length - 1; renderEmblemEditor(); });
  on('emblemDupBtn', () => { const l = curEmblemLayer(); if (l) addEmblemLayer(Object.assign({}, l, { x: Math.min(40, l.x + 4), y: Math.min(40, l.y + 4) })); });
  // 左右対称の位置に、反転した写しを置く
  on('emblemMirrorBtn', () => { const l = curEmblemLayer(); if (l) addEmblemLayer(Object.assign({}, l, { x: -l.x, r: (256 - l.r) % 256, f: l.f ? 0 : 1 })); });
  on('emblemFlipBtn', () => { const l = curEmblemLayer(); if (!l) return; markEmblemUndo(); l.f = l.f ? 0 : 1; renderEmblemEditor(); });
  on('emblemDelBtn', () => { if (!curEmblemLayer()) return; markEmblemUndo(); E.layers.splice(E.sel, 1); E.sel = Math.max(0, E.sel - 1); renderEmblemEditor(); });
  const swap = (d) => { const j = E.sel + d; if (!curEmblemLayer() || !E.layers[j]) return; markEmblemUndo(); [E.layers[E.sel], E.layers[j]] = [E.layers[j], E.layers[E.sel]]; E.sel = j; renderEmblemEditor(); };
  on('emblemUpBtn', () => swap(1));
  on('emblemDownBtn', () => swap(-1));
  emblemEl('emblemTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { E.tab = b.dataset.tab; renderEmblemEditor(); } });
  emblemEl('emblemLayers').addEventListener('click', (e) => {
    const b = e.target.closest('[data-layer]');
    if (b) { E.sel = Number(b.dataset.layer); renderEmblemEditor(); return; }
    if (e.target.closest('#emblemAddBtn')) { E.tab = 'part'; const l = curEmblemLayer(); addEmblemLayer({ p: 0, x: 0, y: 0, w: 0.6, h: 0.6, r: 0, c: l ? (l.c + 8) % EMBLEM_COLORS.length : 0, f: 0 }); }
  });
  emblemEl('emblemParts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-part]');
    if (!b) return;
    const p = Number(b.dataset.part), l = curEmblemLayer();
    if (!l) { addEmblemLayer({ p, x: 0, y: 0, w: 0.8, h: 0.8, r: 0, c: 0, f: 0 }); return; }
    markEmblemUndo(); l.p = p; renderEmblemEditor();
  });
  emblemEl('emblemColors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]'), l = curEmblemLayer();
    if (!b || !l) return;
    markEmblemUndo(); l.c = Number(b.dataset.color); renderEmblemEditor();
  });
  // スライダー: つまんでいる間は「元に戻す」1回分
  let sliding = false;
  emblemEl('emblemSliders').addEventListener('input', (e) => {
    const l = curEmblemLayer(), k = e.target.dataset.k, v = Number(e.target.value);
    if (!l || !k) return;
    if (!sliding) { markEmblemUndo(); sliding = true; }
    if (k === 's') { const q = v / 100 / Math.sqrt(l.w * l.h); l.w *= q; l.h *= q; } else if (k === 'w' || k === 'h') l[k] = v / 100; else l[k] = v;
    clampEmblemLayer(l);
    renderEmblemStage();
  });
  emblemEl('emblemSliders').addEventListener('change', () => { sliding = false; renderEmblemEditor(); });

  // 絵の上の操作
  stage.addEventListener('pointerdown', (e) => {
    try { stage.setPointerCapture(e.pointerId); } catch (_) {}
    if (!E.touches.size) { E.moved = false; const hit = document.elementFromPoint(e.clientX, e.clientY), g = hit && hit.closest('[data-i]'); E.hit = g ? Number(g.dataset.i) : null; }
    E.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
  });
  stage.addEventListener('pointermove', (e) => {
    const t = E.touches.get(e.pointerId), l = curEmblemLayer();
    if (!t || !l) return;
    if (!E.moved) {
      if (Math.hypot(e.clientX - t.x0, e.clientY - t.y0) < 5) return;
      E.moved = true; markEmblemUndo(); E.free = { x: l.x, y: l.y };
    }
    const unit = 64 / stage.clientWidth, other = [...E.touches.values()].find((q) => q !== t), share = other ? 0.5 : 1;
    if (other) {
      const a0 = Math.atan2(t.y - other.y, t.x - other.x), a1 = Math.atan2(e.clientY - other.y, e.clientX - other.x);
      const q = Math.hypot(e.clientX - other.x, e.clientY - other.y) / Math.max(20, Math.hypot(t.x - other.x, t.y - other.y));
      l.w *= q; l.h *= q; l.r += (a1 - a0) / (Math.PI * 2) * 256;
    }
    E.free.x += (e.clientX - t.x) * unit * share; E.free.y += (e.clientY - t.y) * unit * share;
    // 中心の近くでは吸い付く（左右対称に置きやすくする）
    l.x = Math.abs(E.free.x) < 1.2 ? 0 : E.free.x; l.y = Math.abs(E.free.y) < 1.2 ? 0 : E.free.y;
    clampEmblemLayer(l);
    t.x = e.clientX; t.y = e.clientY;
    renderEmblemStage();
  });
  const up = (e) => {
    if (!E.touches.delete(e.pointerId) || E.touches.size) return;
    if (!E.moved && e.type === 'pointerup' && E.hit !== null) E.sel = E.hit;   // 動かさなければ、触ったパーツを選ぶ
    renderEmblemEditor();
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
});
