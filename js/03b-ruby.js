// ============================================================================
// 03b-ruby.js
// 通話テキストのルビ（日本語表示だけ）
// 主な定義: RUBY_SCALE, parseRuby, stripRuby, rubyWidthEm, renderRubyText
// 書き方（docs/texts.md の call.* / callname.* の ja 欄）:
//   ｜積層型観測知性《アイドル》   … ｜から《 までにルビを振る
//   撃墜《げきつい》               … ｜を省くと、《 の直前の漢字の続きに振る
// 規則は build.py の RUBY_RE とそろえる
// ============================================================================
'use strict';

const RUBY_SCALE = 0.55;   // 本文に対するルビの文字の大きさ（css の .rt、build.py の RUBY_SCALE とそろえる）
const RUBY_RE = /｜([^｜《》\n]+)《([^《》\n]+)》|([々〆ヶ\u3400-\u9fff]+)《([^《》\n]+)》/g;

// '…' → [{ t: 文字, r: ルビ（無ければ ''） }]
function parseRuby(s) {
  const out = [];
  let i = 0;
  for (const m of s.matchAll(RUBY_RE)) {
    if (m.index > i) out.push({ t: s.slice(i, m.index), r: '' });
    out.push({ t: m[1] || m[3], r: m[2] || m[4] });
    i = m.index + m[0].length;
  }
  if (i < s.length) out.push({ t: s.slice(i), r: '' });
  return out;
}
function stripRuby(s) { return parseRuby(s).map((p) => p.t).join(''); }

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
  if (raw === undefined || !raw.includes('《')) { el.textContent = ja ? tx(key, vars) : stripRuby(tx(key, vars)); return false; }
  const fill = (s) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);
  let any = false;
  el.replaceChildren(...parseRuby(raw).map((p) => {
    if (!p.r) return document.createTextNode(fill(p.t));
    any = true;
    const rb = document.createElement('span'), rt = document.createElement('span'), q = { t: fill(p.t), r: fill(p.r) };
    rb.className = 'rb'; rt.className = 'rt';
    rt.setAttribute('aria-hidden', 'true');
    rt.textContent = q.r;
    rb.style.minWidth = `${rubyWidthEm(q).toFixed(2)}em`;
    rb.append(q.t, rt);
    return rb;
  }));
  return any;
}
