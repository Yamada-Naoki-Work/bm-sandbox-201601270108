// ============================================================================
// 03b-ruby.js
// 通話テキストのルビ（日本語表示だけ）
// 主な定義: RUBY_SCALE, parseRuby, stripRuby, rubyWidthEm, renderRubyText
// 書き方（docs/texts.md の call.* / callname.* / record.idol の ja 欄）:
//   《積層型観測知性》   … 用語。《》ごと画面に出し、ルビは docs/terms.md の表（BM_TERMS）から付ける
//   [撃墜:げきつい]      … 用語ではない言葉のルビ。[ : ] は画面に出ない
// 規則は build.py の RUBY_RE とそろえる
// ============================================================================
'use strict';

const RUBY_SCALE = 0.55;   // 本文に対するルビの文字の大きさ（css の .rt、build.py の RUBY_SCALE とそろえる）
const RUBY_RE = /《([^《》\n]+)》|\[([^\[\]:\n]+):([^\[\]:\n]+)\]/g;

// '…' → [{ t: 文字, r: ルビ（無ければ ''） }]
function parseRuby(s) {
  const out = [], push = (t, r = '') => { const l = out[out.length - 1]; if (!t) return; if (!r && l && !l.r) l.t += t; else out.push({ t, r }); };
  let i = 0;
  for (const m of s.matchAll(RUBY_RE)) {
    push(s.slice(i, m.index));
    if (m[1]) { push('《'); push(m[1], Object.hasOwn(BM_TERMS, m[1]) ? BM_TERMS[m[1]] : ''); push('》'); }
    else push(m[2], m[3]);
    i = m.index + m[0].length;
  }
  push(s.slice(i));
  return out;
}
function stripRuby(s) { return parseRuby(s).map((p) => p.t).join(''); }

// 書き方の間違い（build.py の ruby_error と同じ規則）: 記号の残り・表に無い用語・括り忘れ・本文の「アイドル」
function hasRubyError(s, allowed) {
  if (!allowed) return /[《》]/.test(s) || s.includes('アイドル');
  const rest = s.replace(RUBY_RE, '\n'), terms = [...s.matchAll(RUBY_RE)].filter((m) => m[1]).map((m) => m[1]);
  return /[《》[\]]/.test(rest) || stripRuby(s).includes('アイドル') || terms.some((t) => !Object.hasOwn(BM_TERMS, t)) || Object.keys(BM_TERMS).some((t) => rest.includes(t));
}
const isRubyKey = (key) => /^(call|callname)\./.test(key) || key === 'record.idol';

// 全角1文字を1とした幅（半角は0.5）。ルビのほうが長いときは、ルビの幅になる
function jaTextWidth(s) {
  let w = 0;
  for (const ch of s) w += /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{1f300}-\u{1faff}]/u.test(ch) ? 1 : 0.5;
  return w;
}
function rubyWidthEm(p) { return Math.max(jaTextWidth(p.t), jaTextWidth(p.r) * RUBY_SCALE); }

// el の中身を、文言 key のルビ付きの文字にする。日本語以外の表示ではルビを付けない。返り値: ルビがあったか
// vars の値（プレイヤーが付けた名前など）は文字としてだけ入れる（ルビの記号としては読まない）
function renderRubyText(el, key, vars) {
  const ja = BM_LANG === 'ja', raw = ja ? BM_TEXTS.ja[key] : undefined;
  if (raw === undefined || !/[《[]/.test(raw)) { el.textContent = tx(key, vars); return false; }
  const fill = (s) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);
  let any = false;
  el.replaceChildren(...parseRuby(raw).map((p) => {
    if (!p.r) return document.createTextNode(fill(p.t));
    any = true;
    const rb = document.createElement('span'), rt = document.createElement('span'), q = { t: fill(p.t), r: fill(p.r) };
    rb.className = 'rb'; rt.className = 'rt';
    rt.setAttribute('aria-hidden', 'true');
    rt.textContent = q.r;
    rb.style.minWidth = `${(jaTextWidth(q.r) * RUBY_SCALE).toFixed(2)}em`;
    rb.append(q.t, rt);
    return rb;
  }));
  return any;
}
