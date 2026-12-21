// ============================================================================
// 21-param-editor.js
// パラメータエディタ（開発者向け。⚙ 設定 →「🐞 開発者向け」→「🛠 パラメータエディタ」から開く）
//  - 武器の数値（WEAPONS。元データ docs/weapons.md）と機体の動きの数値（MECH_PARAMS。元データ docs/mech-params.md）を
//    その場で変える。ゲームは毎回これらのオブジェクトから値を読むので、変えた値はすぐ効く
//  - 変えた値（docs の表の値との差分だけ）は、この端末の localStorage に保存し、次の起動でも当てる
//  - 「表を書き出す」で、docs の表にそのまま貼れる形（変えた行だけ）と変更点の一覧を出す。正本へはそれを貼って反映する
//  - 対人VS 中は、両方の端末で docs の表の値を使う（試合の始まりで差分を外し、終わったら戻す。エディタは変更不可）
// 主な定義: paramOverrides / applyParamOverrides / paramEditorSetSuspended / openParamEditor / buildParamExport
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は index.html の <script>）。
// ============================================================================
'use strict';

const PARAM_OVERRIDES_KEY = 'bm.paramOverrides.v1';
// 武器の数値のうち、エディタで扱う項目（数値で、色ではないもの。並びは docs/weapons.md の表の順）
const PARAM_WEAPON_KEYS = Object.keys(WEAPON_PARAM_LABELS).filter((k) =>
  k !== 'color' && Object.values(WEAPONS).every((w) => typeof w[k] === 'number'));
const PARAM_WEAPON_INT_KEYS = ['burstCount', 'pellets'];   // 1以上の整数（build.py の型 int）
// docs/weapons.md の値（エディタの差分と書き出しの基準）
const WEAPON_PARAM_DEFAULTS = Object.freeze(Object.fromEntries(Object.keys(WEAPONS).map((code) =>
  [code, Object.freeze(Object.fromEntries(PARAM_WEAPON_KEYS.map((k) => [k, WEAPONS[code][k]])))])));

// 保存する差分: { weapons: { AR: { maxRange: 160 } }, mech: { TAP_BOOST_SPEED: 30 } }
let paramOverrides = { weapons: {}, mech: {} };
let paramSuspended = false;   // 対人VS 中は true（docs の表の値で動かす）

function paramRound(v) { return Math.round(v * 10000) / 10000; }

function loadParamOverrides() {
  try {
    const saved = JSON.parse(localStorage.getItem(PARAM_OVERRIDES_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return;
    const out = { weapons: {}, mech: {} };
    for (const [code, vals] of Object.entries(saved.weapons || {})) {
      if (!WEAPON_PARAM_DEFAULTS[code] || !vals || typeof vals !== 'object') continue;
      for (const [k, v] of Object.entries(vals)) {
        if (PARAM_WEAPON_KEYS.includes(k) && Number.isFinite(v) && v >= 0) (out.weapons[code] = out.weapons[code] || {})[k] = v;
      }
    }
    for (const [k, v] of Object.entries(saved.mech || {})) {
      if (k in MECH_PARAMS_DEFAULTS && Number.isFinite(v) && v >= 0) out.mech[k] = v;
    }
    paramOverrides = out;
  } catch (_) {}
}

function saveParamOverrides() {
  try { localStorage.setItem(PARAM_OVERRIDES_KEY, JSON.stringify(paramOverrides)); } catch (_) {}
}

// docs の表の値に戻してから、差分を当てる（suspended なら当てない）
function applyParamOverrides() {
  for (const code of Object.keys(WEAPON_PARAM_DEFAULTS)) Object.assign(WEAPONS[code], WEAPON_PARAM_DEFAULTS[code]);
  Object.assign(MECH_PARAMS, MECH_PARAMS_DEFAULTS);
  if (!paramSuspended) {
    for (const [code, vals] of Object.entries(paramOverrides.weapons)) Object.assign(WEAPONS[code], vals);
    Object.assign(MECH_PARAMS, paramOverrides.mech);
  }
  // 射程リング・武器スペック表示は武器の値から作るので作り直す（ゲーム本体の読み込み前は何もしない）
  if (typeof rebuildWeaponRangeVisuals === 'function') {
    try { rebuildWeaponRangeVisuals(); } catch (_) {}
  }
  syncParamEditorButton();
}

// 対人VS の始まり（true）と終わり（false）。15b-net-match.js から呼ぶ
function paramEditorSetSuspended(on) {
  on = Boolean(on);
  if (paramSuspended === on) return;
  paramSuspended = on;
  applyParamOverrides();
  if (paramEditorState.open) renderParamEditor();
}

function countParamOverrides() {
  let n = Object.keys(paramOverrides.mech).length;
  for (const vals of Object.values(paramOverrides.weapons)) n += Object.keys(vals).length;
  return n;
}

function getParamDefault(scope, code, key) {
  return scope === 'mech' ? MECH_PARAMS_DEFAULTS[key] : WEAPON_PARAM_DEFAULTS[code][key];
}
function getParamOverride(scope, code, key) {
  const bag = scope === 'mech' ? paramOverrides.mech : (paramOverrides.weapons[code] || {});
  return key in bag ? bag[key] : undefined;
}
function getParamValue(scope, code, key) {
  const o = getParamOverride(scope, code, key);
  return o === undefined ? getParamDefault(scope, code, key) : o;
}

// 値を変える（docs の値と同じなら差分から外す）。すぐ反映して保存する
function setParamValue(scope, code, key, value) {
  if (paramSuspended || !Number.isFinite(value)) return;
  const isInt = scope === 'weapon' && PARAM_WEAPON_INT_KEYS.includes(key);
  value = isInt ? Math.max(1, Math.round(value)) : Math.max(0, paramRound(value));
  const def = getParamDefault(scope, code, key);
  if (scope === 'mech') {
    if (value === def) delete paramOverrides.mech[key];
    else paramOverrides.mech[key] = value;
  } else {
    const bag = paramOverrides.weapons[code] || (paramOverrides.weapons[code] = {});
    if (value === def) delete bag[key];
    else bag[key] = value;
    if (!Object.keys(bag).length) delete paramOverrides.weapons[code];
  }
  saveParamOverrides();
  applyParamOverrides();
}

// 増減ボタンの刻み（初期値の桁の1つ下。整数の項目は 1）
function getParamStep(scope, code, key) {
  if (scope === 'weapon' && PARAM_WEAPON_INT_KEYS.includes(key)) return 1;
  const ref = Math.abs(getParamDefault(scope, code, key)) || Math.abs(getParamValue(scope, code, key));
  if (!(ref > 0)) return 0.01;
  return Math.pow(10, Math.floor(Math.log10(ref)) - 1);
}

function syncParamEditorButton() {
  const btn = document.getElementById('paramEditorBtn');
  if (!btn) return;
  const n = countParamOverrides();
  btn.textContent = n > 0 ? tx('drawer.param_editor_n', { n }) : tx('drawer.param_editor');
  btn.classList.toggle('secondary', n === 0);
}

// ---------------------------------------------------------------- 書き出し
function paramFmt(v) { return String(paramRound(v)); }

// docs の表に貼れる形（変えた行だけ）＋変更点の一覧。変更が無ければ空文字
function buildParamExport() {
  const out = [];
  const changes = [];
  const codes = Object.keys(WEAPON_PARAM_DEFAULTS);
  const wRows = PARAM_WEAPON_KEYS.filter((k) => codes.some((c) => getParamOverride('weapon', c, k) !== undefined));
  if (wRows.length) {
    out.push('■ docs/weapons.md「## 武器の一覧」の、次の行を置き換える');
    out.push('| 項目 | ' + codes.map((c) => `**${c}**`).join(' | ') + ' |');
    out.push('|---|' + codes.map(() => '---').join('|') + '|');
    for (const k of wRows) {
      out.push(`| ${WEAPON_PARAM_LABELS[k]} \`${k}\` | ` + codes.map((c) => paramFmt(getParamValue('weapon', c, k))).join(' | ') + ' |');
      for (const c of codes) {
        const o = getParamOverride('weapon', c, k);
        if (o !== undefined) changes.push(`- ${c} ${k}: ${paramFmt(WEAPON_PARAM_DEFAULTS[c][k])} → ${paramFmt(o)}`);
      }
    }
  }
  for (const g of MECH_PARAM_GROUPS) {
    const items = g.items.filter((it) => paramOverrides.mech[it.key] !== undefined);
    if (!items.length) continue;
    if (out.length) out.push('');
    out.push(`■ docs/mech-params.md「## ${g.title}」の、次の行を置き換える`);
    out.push('| 項目 | 値 |');
    out.push('|---|---|');
    for (const it of items) {
      out.push(`| ${it.label} \`${it.key}\` | ${paramFmt(paramOverrides.mech[it.key])} |`);
      changes.push(`- ${it.key}: ${paramFmt(MECH_PARAMS_DEFAULTS[it.key])} → ${paramFmt(paramOverrides.mech[it.key])}`);
    }
  }
  if (!changes.length) return '';
  return `BallisticMessiah パラメータエディタ（${getParamBuildLabel()}）\n\n` +
    out.join('\n') + '\n\n■ 変更点（docs の値 → 試した値）\n' + changes.join('\n') + '\n';
}

function getParamBuildLabel() {
  const el = document.getElementById('buildVersionFooter');
  return el ? el.textContent.trim() : '';
}

// ---------------------------------------------------------------- 画面
const paramEditorState = { open: false, tab: 'weapons', weapon: null };

function paramWeaponIssue(code, key) {
  const v = (k) => getParamValue('weapon', code, k);
  if ((key === 'minRange' || key === 'maxRange') && v('minRange') > v('maxRange')) return tx('param.warn_range');
  if ((key === 'lockStartTime' || key === 'lockCompletionTime') && v('lockStartTime') > v('lockCompletionTime')) return tx('param.warn_lock');
  return '';
}

function makeParamRow(scope, code, key, label) {
  const row = document.createElement('div');
  row.className = 'param-row';
  row.dataset.scope = scope;
  row.dataset.code = code || '';
  row.dataset.key = key;
  const changed = getParamOverride(scope, code, key) !== undefined;
  const issue = scope === 'weapon' ? paramWeaponIssue(code, key) : '';
  row.classList.toggle('changed', changed);
  row.classList.toggle('warn', Boolean(issue));

  const text = document.createElement('div');
  text.className = 'param-row-text';
  const lab = document.createElement('div');
  lab.className = 'param-row-label';
  lab.textContent = label;
  const sub = document.createElement('div');
  sub.className = 'param-row-sub';
  sub.textContent = key + (changed ? ' ・ ' + tx('param.default_val', { v: paramFmt(getParamDefault(scope, code, key)) }) : '');
  text.append(lab, sub);
  if (issue) {
    const w = document.createElement('div');
    w.className = 'param-row-warn';
    w.textContent = issue;
    text.append(w);
  }

  const minus = document.createElement('button');
  minus.type = 'button';
  minus.className = 'param-step';
  minus.textContent = '−';
  minus.dataset.dir = '-1';
  const input = document.createElement('input');
  input.className = 'param-input';
  input.type = 'number';
  input.inputMode = 'decimal';
  input.min = '0';
  input.step = 'any';
  input.value = paramFmt(getParamValue(scope, code, key));
  const plus = document.createElement('button');
  plus.type = 'button';
  plus.className = 'param-step';
  plus.textContent = '+';
  plus.dataset.dir = '1';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'param-reset';
  reset.textContent = '↺';
  reset.title = tx('param.reset_item');
  reset.setAttribute('aria-label', tx('param.reset_item'));
  reset.disabled = !changed;

  const locked = paramSuspended;
  minus.disabled = plus.disabled = input.disabled = locked;
  if (locked) reset.disabled = true;

  const commit = (v) => { setParamValue(scope, code, key, v); renderParamEditor(); };
  const stepBy = (dir) => {
    const step = getParamStep(scope, code, key);
    commit(getParamValue(scope, code, key) + dir * step);
  };
  minus.addEventListener('click', () => stepBy(-1));
  plus.addEventListener('click', () => stepBy(1));
  input.addEventListener('change', () => {
    const v = parseFloat(input.value);
    if (Number.isFinite(v)) commit(v);
    else input.value = paramFmt(getParamValue(scope, code, key));
  });
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') input.blur(); });
  reset.addEventListener('click', () => commit(getParamDefault(scope, code, key)));

  row.append(text, minus, input, plus, reset);
  return row;
}

function renderParamEditor() {
  const list = document.getElementById('paramList');
  if (!list) return;
  const st = paramEditorState;
  if (!st.weapon || !WEAPON_PARAM_DEFAULTS[st.weapon]) st.weapon = equippedArms.RIGHT in WEAPONS ? equippedArms.RIGHT : Object.keys(WEAPONS)[0];

  document.querySelectorAll('#paramOverlay .param-tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === st.tab));
  const pick = document.getElementById('paramWeaponPick');
  pick.classList.toggle('hidden', st.tab !== 'weapons');
  pick.textContent = '';
  for (const code of Object.keys(WEAPON_PARAM_DEFAULTS)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'param-wpn' + (code === st.weapon ? ' on' : '');
    b.dataset.code = code;
    b.style.color = WEAPONS[code].cssColor;
    b.textContent = code;
    const n = Object.keys(paramOverrides.weapons[code] || {}).length;
    if (n) {
      const dot = document.createElement('span');
      dot.className = 'param-dot';
      dot.textContent = String(n);
      b.append(dot);
    }
    b.addEventListener('click', () => { st.weapon = code; renderParamEditor(); });
    pick.append(b);
  }
  document.getElementById('paramNetNote').classList.toggle('hidden', !paramSuspended);

  const scrollTop = list.scrollTop;
  list.textContent = '';
  if (st.tab === 'weapons') {
    for (const k of PARAM_WEAPON_KEYS) list.append(makeParamRow('weapon', st.weapon, k, WEAPON_PARAM_LABELS[k]));
  } else {
    for (const g of MECH_PARAM_GROUPS) {
      const h = document.createElement('div');
      h.className = 'param-group';
      h.textContent = g.title;
      list.append(h);
      for (const it of g.items) list.append(makeParamRow('mech', null, it.key, it.label));
    }
  }
  list.scrollTop = scrollTop;

  const n = countParamOverrides();
  document.getElementById('paramCount').textContent = n ? tx('param.changed_count', { n }) : '';
  document.getElementById('paramResetPageBtn').disabled = paramSuspended;
  document.getElementById('paramResetAllBtn').disabled = paramSuspended;
  const box = document.getElementById('paramExportBox');
  if (!box.classList.contains('hidden')) refreshParamExport();
}

function refreshParamExport() {
  const text = buildParamExport();
  document.getElementById('paramExportText').value = text || tx('param.export_none');
  document.getElementById('paramCopyBtn').disabled = !text;
}

function openParamEditor() {
  const ov = document.getElementById('paramOverlay');
  if (!ov) return;
  paramEditorState.open = true;
  document.getElementById('paramExportBox').classList.add('hidden');
  renderParamEditor();
  ov.classList.add('open');
}

function closeParamEditor() {
  paramEditorState.open = false;
  const ov = document.getElementById('paramOverlay');
  if (ov) ov.classList.remove('open');
  if (typeof resetPageScroll === 'function') resetPageScroll();   // 数値入力でずれたページを戻す（iPhone）
}

function resetParamPage() {
  if (paramSuspended) return;
  if (paramEditorState.tab === 'weapons') delete paramOverrides.weapons[paramEditorState.weapon];
  else paramOverrides.mech = {};
  saveParamOverrides();
  applyParamOverrides();
  renderParamEditor();
}

function resetAllParams() {
  if (paramSuspended) return;
  paramOverrides = { weapons: {}, mech: {} };
  saveParamOverrides();
  applyParamOverrides();
  renderParamEditor();
  if (typeof showActionFeedback === 'function') showActionFeedback(tx('fb.param_reset'), bmCss('amber-400'));
}

async function copyParamExport() {
  const ta = document.getElementById('paramExportText');
  const btn = document.getElementById('paramCopyBtn');
  let ok = false;
  try {
    await navigator.clipboard.writeText(ta.value);
    ok = true;
  } catch (_) {
    try { ta.select(); ok = document.execCommand('copy'); } catch (_) {}
  }
  if (ok) {
    btn.textContent = tx('param.copied');
    setTimeout(() => { btn.textContent = tx('param.copy'); }, 1400);
  }
}

// 起動時: 保存してある差分を当てる（武器・機体の値は、ゲーム本体より先に読み込まれている）
loadParamOverrides();
applyParamOverrides();

document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('paramEditorBtn');
  if (btn) btn.addEventListener('click', openParamEditor);
  document.querySelectorAll('#paramOverlay .param-tab').forEach((b) => b.addEventListener('click', () => {
    paramEditorState.tab = b.dataset.tab;
    document.getElementById('paramList').scrollTop = 0;
    renderParamEditor();
  }));
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
  on('paramResetPageBtn', resetParamPage);
  on('paramResetAllBtn', resetAllParams);
  on('paramExportBtn', () => {
    const box = document.getElementById('paramExportBox');
    box.classList.toggle('hidden');
    if (!box.classList.contains('hidden')) refreshParamExport();
  });
  on('paramCopyBtn', copyParamExport);
  on('paramCloseBtn', closeParamEditor);
  syncParamEditorButton();
});
