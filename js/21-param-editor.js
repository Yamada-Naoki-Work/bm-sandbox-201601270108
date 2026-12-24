// ============================================================================
// 21-param-editor.js
// パラメータエディタ（開発者向け。⚙ 設定 →「🐞 開発者向け」→「🛠 パラメータエディタ」から開く）
//  - 武器の数値（WEAPONS。元データ docs/weapons.md）と機体の動きの数値（MECH_PARAMS。元データ docs/mech-params.md）を
//    その場で変える。ゲームは毎回これらのオブジェクトから値を読むので、変えた値はすぐ効く
//  - 変えた値（docs の表の値との差分だけ）は、この端末の localStorage に保存し、次の起動でも当てる
//  - 「表を書き出す」で、docs の表にそのまま貼れる形（変えた行だけ）と変更点の一覧を出す。正本へはそれを貼って反映する
//  - 対人VS 中は、両方の端末で docs の表の値を使う（試合の始まりで差分を外し、終わったら戻す。エディタは変更不可）
//  - テキスト（BM_TEXTS。元データ docs/texts.md）の ja / en も書き換えられる。文字は自分の画面にしか出ず対戦の結果に
//    関わらないので、対人VS 中もそのまま使え、変更もできる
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

// docs/texts.md の文言（テキストの差分と書き出しの基準）。改行は本物の改行で持つ
const TEXT_PARAM_LANGS = ['ja', 'en'];
const TEXT_PARAM_DEFAULTS = Object.freeze(Object.fromEntries(TEXT_PARAM_LANGS.map((l) => [l, Object.freeze({ ...BM_TEXTS[l] })])));
const TEXT_PARAM_SECTION_OF = Object.fromEntries(BM_TEXT_SECTIONS.flatMap(([t, ks]) => ks.map((k) => [k, t])));
// 通話の文言の上限（build.py の COMMS_* と同じ値）
const TEXT_COMMS_MAX_LINES = 2, TEXT_COMMS_JA_WIDTH = 22, TEXT_COMMS_EN_CHARS = 60;

// 保存する差分: { weapons: { AR: { maxRange: 160 } }, mech: { TAP_BOOST_SPEED: 30 }, texts: { 'menu.start': { ja: '…' } } }
let paramOverrides = { weapons: {}, mech: {}, texts: {} };
let paramSuspended = false;   // 対人VS 中は true（docs の表の値で動かす）

function paramRound(v) { return Math.round(v * 10000) / 10000; }

function loadParamOverrides() {
  try {
    const saved = JSON.parse(localStorage.getItem(PARAM_OVERRIDES_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return;
    const out = { weapons: {}, mech: {}, texts: {} };
    for (const [code, vals] of Object.entries(saved.weapons || {})) {
      if (!WEAPON_PARAM_DEFAULTS[code] || !vals || typeof vals !== 'object') continue;
      for (const [k, v] of Object.entries(vals)) {
        if (PARAM_WEAPON_KEYS.includes(k) && Number.isFinite(v) && v >= 0) (out.weapons[code] = out.weapons[code] || {})[k] = v;
      }
    }
    for (const [k, v] of Object.entries(saved.mech || {})) {
      if (k in MECH_PARAMS_DEFAULTS && Number.isFinite(v) && v >= 0) out.mech[k] = v;
    }
    for (const [k, vals] of Object.entries(saved.texts || {})) {
      if (!(k in TEXT_PARAM_DEFAULTS.ja) || !vals || typeof vals !== 'object') continue;
      for (const l of TEXT_PARAM_LANGS) {
        if (typeof vals[l] === 'string' && vals[l] !== TEXT_PARAM_DEFAULTS[l][k]) (out.texts[k] = out.texts[k] || {})[l] = vals[l];
      }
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

// テキストの差分を当てる（docs の文言に戻してから）。画面の固定の文字も書き直す
function applyTextOverrides() {
  for (const l of TEXT_PARAM_LANGS) {
    Object.assign(BM_TEXTS[l], TEXT_PARAM_DEFAULTS[l]);
    for (const [k, vals] of Object.entries(paramOverrides.texts)) if (l in vals) BM_TEXTS[l][k] = vals[l];
  }
  try { applyStaticTexts(); } catch (_) {}
  syncParamEditorButton();
  // 文字を作り直す画面（メニューのボタン表示など）へ知らせる
  try { document.dispatchEvent(new CustomEvent('bm-texts-changed')); } catch (_) {}
}

function getTextValue(key, lang) {
  const o = paramOverrides.texts[key];
  return o && lang in o ? o[lang] : TEXT_PARAM_DEFAULTS[lang][key];
}

// 文言を変える（docs の文言と同じなら差分から外す）。すぐ反映して保存する
function setTextValue(key, lang, value) {
  if (!(key in TEXT_PARAM_DEFAULTS[lang]) || typeof value !== 'string') return;
  value = value.replace(/\r\n?/g, '\n');
  const bag = paramOverrides.texts[key] || (paramOverrides.texts[key] = {});
  if (value === TEXT_PARAM_DEFAULTS[lang][key]) delete bag[lang];
  else bag[lang] = value;
  if (!Object.keys(bag).length) delete paramOverrides.texts[key];
  saveParamOverrides();
  applyTextOverrides();
}

// 通話の1行の幅（ルビの記号は数えず、ルビのほうが長い所はルビの幅で数える。js/03b-ruby.js）
function textJaWidth(s) { return parseRuby(s).reduce((w, p) => w + rubyWidthEm(p), 0); }

// 書き出した表がビルドで止まる文言なら、その理由（docs/texts.md の規則と build.py の検査に合わせる）
function textIssue(key) {
  const ja = getTextValue(key, 'ja'), en = getTextValue(key, 'en');
  if (/\|/.test(ja) || /\|/.test(en)) return tx('param.warn_pipe');
  if (!ja.trim() || !en.trim()) return tx('param.warn_empty');
  const vars = (s) => [...new Set((s.match(/\{(\w+)\}/g) || []))].sort().join(' ');
  const want = vars(TEXT_PARAM_DEFAULTS.ja[key]);
  if (vars(ja) !== want || vars(en) !== want) return tx('param.warn_vars', { vars: want || '—' });
  const comms = key.startsWith('call.') ? TEXT_COMMS_MAX_LINES : key.startsWith('callname.') ? 1 : 0;
  if (/[｜《》]/.test(en) || /[｜《》]/.test(comms ? stripRuby(ja) : ja)) return tx('param.warn_ruby');
  if (comms) {
    const bad = (s, isJa) => {
      const lines = s.split('\n');
      return lines.length > comms || lines.some((ln) => (isJa ? textJaWidth(ln) > TEXT_COMMS_JA_WIDTH : ln.length > TEXT_COMMS_EN_CHARS));
    };
    if (bad(ja, true) || bad(en, false)) return tx('param.warn_comms', { lines: comms, ja: TEXT_COMMS_JA_WIDTH, en: TEXT_COMMS_EN_CHARS });
  }
  return '';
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
  let n = Object.keys(paramOverrides.mech).length + Object.keys(paramOverrides.texts).length;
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
  // テキスト: docs/texts.md の見出しごとに、変えた行を「| キー | ja | en |」の形で（改行は \n と書く）
  const esc = (s) => s.replace(/\n/g, '\\n');
  for (const [title, keys] of BM_TEXT_SECTIONS) {
    const ks = keys.filter((k) => paramOverrides.texts[k]);
    if (!ks.length) continue;
    if (out.length) out.push('');
    out.push(`■ docs/texts.md「## ${title}」の、次の行を置き換える`);
    out.push('| キー | ja | en |');
    out.push('|---|---|---|');
    for (const k of ks) {
      out.push(`| ${k} | ${esc(getTextValue(k, 'ja'))} | ${esc(getTextValue(k, 'en'))} |`);
      for (const l of TEXT_PARAM_LANGS) {
        if (l in paramOverrides.texts[k]) changes.push(`- ${k} (${l}): ${esc(TEXT_PARAM_DEFAULTS[l][k])} → ${esc(paramOverrides.texts[k][l])}`);
      }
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
const paramEditorState = { open: false, tab: 'weapons', weapon: null, textSection: '', textQuery: '' };
const TEXT_LIST_MAX = 60;   // 検索で一度に並べる数（多いと重いので）
const TEXT_SECTION_CHANGED = '__changed__';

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

// テキストの1行: キー・リセット・ja と en の入力欄（打つたびに反映、欄を離れたら表示を整える）
function makeTextRow(key) {
  const row = document.createElement('div');
  row.className = 'param-row param-text-row';
  row.dataset.key = key;
  const head = document.createElement('div');
  head.className = 'param-text-head';
  const lab = document.createElement('div');
  lab.className = 'param-row-sub param-text-key';
  lab.textContent = key;
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'param-reset';
  reset.textContent = '↺';
  reset.title = tx('param.reset_item');
  reset.setAttribute('aria-label', tx('param.reset_item'));
  head.append(lab, reset);
  const warn = document.createElement('div');
  warn.className = 'param-row-warn';
  row.append(head);

  const fields = {};
  const refresh = () => {
    const changed = Boolean(paramOverrides.texts[key]);
    const issue = textIssue(key);
    row.classList.toggle('changed', changed);
    row.classList.toggle('warn', Boolean(issue));
    reset.disabled = !changed;
    warn.textContent = issue;
    warn.classList.toggle('hidden', !issue);
    for (const l of TEXT_PARAM_LANGS) fields[l].wrap.classList.toggle('changed', l in (paramOverrides.texts[key] || {}));
    const cnt = document.getElementById('paramCount');
    const n = countParamOverrides();
    if (cnt) cnt.textContent = n ? tx('param.changed_count', { n }) : '';
    const box = document.getElementById('paramExportBox');
    if (box && !box.classList.contains('hidden')) refreshParamExport();
  };
  for (const l of TEXT_PARAM_LANGS) {
    const wrap = document.createElement('label');
    wrap.className = 'param-text-field';
    const tag = document.createElement('span');
    tag.className = 'param-text-lang';
    tag.textContent = l.toUpperCase();
    const ta = document.createElement('textarea');
    ta.className = 'param-text-input';
    ta.rows = 1;
    ta.spellcheck = false;
    ta.value = getTextValue(key, l);
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight + 2) + 'px'; };
    ta.addEventListener('input', () => { setTextValue(key, l, ta.value); fit(); refresh(); });
    wrap.append(tag, ta);
    row.append(wrap);
    fields[l] = { wrap, ta, fit };
  }
  row.append(warn);
  reset.addEventListener('click', () => {
    for (const l of TEXT_PARAM_LANGS) { setTextValue(key, l, TEXT_PARAM_DEFAULTS[l][key]); fields[l].ta.value = TEXT_PARAM_DEFAULTS[l][key]; fields[l].fit(); }
    refresh();
  });
  refresh();
  requestAnimationFrame(() => { for (const l of TEXT_PARAM_LANGS) fields[l].fit(); });
  return row;
}

// テキスト欄に並べるキー: 検索語があれば全体から（キー・ja・en・見出しに含む）、なければ選んだ見出し
function getTextListKeys() {
  const st = paramEditorState;
  const q = st.textQuery.trim().toLowerCase();
  const all = BM_TEXT_SECTIONS.flatMap(([, ks]) => ks);
  if (q) {
    return all.filter((k) => k.includes(q) || TEXT_PARAM_LANGS.some((l) => getTextValue(k, l).toLowerCase().includes(q) ||
      TEXT_PARAM_DEFAULTS[l][k].toLowerCase().includes(q)) || TEXT_PARAM_SECTION_OF[k].toLowerCase().includes(q));
  }
  if (st.textSection === TEXT_SECTION_CHANGED) return all.filter((k) => paramOverrides.texts[k]);
  const sec = BM_TEXT_SECTIONS.find(([t]) => t === st.textSection) || BM_TEXT_SECTIONS[0];
  st.textSection = sec[0];
  return sec[1];
}

function renderTextSectionPicker() {
  const sel = document.getElementById('paramTextSection');
  if (!sel) return;
  const st = paramEditorState;
  sel.textContent = '';
  const add = (value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; sel.append(o); };
  const nChanged = Object.keys(paramOverrides.texts).length;
  add(TEXT_SECTION_CHANGED, tx('param.text_changed') + (nChanged ? ` (${nChanged})` : ''));
  for (const [t, ks] of BM_TEXT_SECTIONS) {
    const n = ks.filter((k) => paramOverrides.texts[k]).length;
    add(t, t + (n ? ` (${n})` : ''));
  }
  if (!st.textSection) st.textSection = BM_TEXT_SECTIONS[0][0];
  sel.value = st.textSection;
  const search = document.getElementById('paramTextSearch');
  search.placeholder = tx('param.text_search');
  if (search.value !== st.textQuery) search.value = st.textQuery;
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
  const textTab = st.tab === 'texts';
  document.getElementById('paramTextTools').classList.toggle('hidden', !textTab);
  if (textTab) renderTextSectionPicker();
  document.getElementById('paramNetNote').classList.toggle('hidden', !paramSuspended || textTab);

  const scrollTop = list.scrollTop;
  list.textContent = '';
  if (textTab) {
    const note = document.createElement('div');
    note.className = 'param-text-note';
    note.textContent = tx('param.text_note');
    list.append(note);
    const keys = getTextListKeys();
    if (st.textQuery.trim()) {
      const h = document.createElement('div');
      h.className = 'param-group';
      h.textContent = tx('param.text_hits', { n: keys.length });
      list.append(h);
    }
    for (const k of keys.slice(0, TEXT_LIST_MAX)) list.append(makeTextRow(k));
    if (keys.length > TEXT_LIST_MAX) {
      const more = document.createElement('div');
      more.className = 'param-text-note';
      more.textContent = tx('param.text_more', { n: keys.length - TEXT_LIST_MAX });
      list.append(more);
    }
  } else if (st.tab === 'weapons') {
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
  document.getElementById('paramResetPageBtn').disabled = paramSuspended && !textTab;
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
  if (paramEditorState.tab === 'texts') {   // 今並んでいる文言だけ戻す
    for (const k of getTextListKeys()) delete paramOverrides.texts[k];
    saveParamOverrides();
    applyTextOverrides();
    renderParamEditor();
    return;
  }
  if (paramSuspended) return;
  if (paramEditorState.tab === 'weapons') delete paramOverrides.weapons[paramEditorState.weapon];
  else paramOverrides.mech = {};
  saveParamOverrides();
  applyParamOverrides();
  renderParamEditor();
}

function resetAllParams() {
  if (paramSuspended) return;
  paramOverrides = { weapons: {}, mech: {}, texts: {} };
  saveParamOverrides();
  applyParamOverrides();
  applyTextOverrides();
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
applyTextOverrides();

document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('paramEditorBtn');
  if (btn) btn.addEventListener('click', openParamEditor);
  document.querySelectorAll('#paramOverlay .param-tab').forEach((b) => b.addEventListener('click', () => {
    paramEditorState.tab = b.dataset.tab;
    document.getElementById('paramList').scrollTop = 0;
    renderParamEditor();
  }));
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
  const sel = document.getElementById('paramTextSection');
  if (sel) sel.addEventListener('change', () => {
    paramEditorState.textSection = sel.value;
    paramEditorState.textQuery = '';
    document.getElementById('paramList').scrollTop = 0;
    renderParamEditor();
  });
  const search = document.getElementById('paramTextSearch');
  if (search) {
    let timer = 0;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { paramEditorState.textQuery = search.value; document.getElementById('paramList').scrollTop = 0; renderParamEditor(); }, 180);
    });
    search.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') search.blur(); });
  }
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
