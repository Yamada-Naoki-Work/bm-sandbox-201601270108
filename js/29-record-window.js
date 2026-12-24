// ============================================================================
// 29-record-window.js
// 戦績画面: 自分の全部（メインメニューの「戦績」）と、直接会った人の公開分（カルネの詳細の「戦績を見る」）
//  - 自分: 名刺（名前・機体・アイドル・アセンブル・SNS）、ストーリー／対戦の切り替え、対戦はルール別・ストーリーは任務別の表
//  - 会った人: 対戦の分だけ。前に会ったときの内容なので、その日付を出す。友人の友人には、そもそも届かない
//  - 今は試作で、数字は架空（画面にもそう表示する）
// 主な定義: openOwnRecord, openPersonRecord, recordButtonHtml
// ============================================================================
'use strict';

const recordView = { mode: 'vs', data: null, demoOwn: null };
const recEl = (id) => document.getElementById(id);

const recNum = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const recPct = (r) => (r === null ? '—' : (r * 100).toFixed(1) + '%');
function recTime(sec) {
  const m = Math.round(sec / 60);
  return m >= 60 ? tx('record.hm', { h: Math.floor(m / 60), m: m % 60 }) : tx('record.m', { m });
}
const recWeapon = (k) => (WEAPONS[k] ? WEAPONS[k].name : k);

function recTile(label, value, sub = '') {
  return `<div class="record-tile"><span>${socialEsc(label)}</span><b>${socialEsc(value)}</b>${sub ? `<i>${socialEsc(sub)}</i>` : ''}</div>`;
}
// 横棒。1系列なので色は1つ、値は棒の右に文字で出す。長さはどの表も 0〜100%。rate が null なら棒なしの「—」
function recBars(rows) {
  return `<div class="record-bars">${rows.map((r) => `<div class="record-bar"><span class="record-bar-name">${socialEsc(r.name)}</span><span class="record-bar-track">${r.rate === null ? '' : `<span class="record-bar-fill" style="width:${(Math.max(0.01, r.rate) * 100).toFixed(1)}%"></span>`}</span><span class="record-bar-value">${recPct(r.rate)}</span></div>`).join('')}</div>`;
}
function recSection(title, note, body) {
  return `<section class="record-sec"><h3>${socialEsc(title)}</h3>${note ? `<p>${socialEsc(note)}</p>` : ''}${body}</section>`;
}

// 任務別の表。1つの任務を2行（名前・数字）にして、スマホの幅でも5項目を並べる
function recMissions(story) {
  const names = {
    KI1: tx('record.m_ki1'), KI2: tx('record.m_ki2'), KI3: tx('record.m_ki3'), SHO1: tx('record.m_sho1'), SHO2: tx('record.m_sho2'), SHO3: tx('record.m_sho3'),
    SHO4: tx('record.m_sho4'), SHO5: tx('record.m_sho5'), SHO6: tx('record.m_sho6'), SHO7: tx('record.m_sho7'), SHO8: tx('record.m_sho8')
  };
  const chapter = (id) => (id.startsWith('KI') ? tx('record.ch_ki', { n: id.slice(2) }) : tx('record.ch_sho', { n: id.slice(3) }));
  const head = [tx('record.sorties'), tx('record.clears'), tx('record.kills'), tx('record.hit_rate'), tx('record.evasion')];
  return `<table class="record-table record-missions"><thead><tr>${head.map((h) => `<th scope="col">${socialEsc(h)}</th>`).join('')}</tr></thead>${missionRows(story).map((m) => `<tbody><tr><th colspan="5" scope="rowgroup"><i>${socialEsc(chapter(m.id))}</i>${socialEsc(names[m.id])}</th></tr><tr><td>${recNum(m.sorties)}</td><td>${recNum(m.clears)}</td><td>${recNum(m.kills)}</td><td>${recPct(m.hit)}</td><td>${recPct(m.evasion)}</td></tr></tbody>`).join('')}</table>`;
}

function renderRecord() {
  const v = recordView, d = v.data, m = v.mode === 'story' && d.story ? d.story : d.vs, vs = m === d.vs;
  recEl('recordTabs').hidden = !d.story;
  document.querySelectorAll('#recordTabs [data-mode]').forEach((b) => { const on = b.dataset.mode === (vs ? 'vs' : 'story'); b.classList.toggle('selected', on); b.setAttribute('aria-pressed', String(on)); });
  // 名刺
  const asm = [['record.asm_frame', { FRAME: tx('frame.new.btn'), HRAESVELGR: tx('frame.hraesvelgr.btn') }[d.asm.frame] || d.asm.frame], ['record.asm_left', recWeapon(d.asm.left)], ['record.asm_right', recWeapon(d.asm.right)], ['record.idol', d.idol || '—']];
  const label = { 'record.asm_frame': tx('record.asm_frame'), 'record.asm_left': tx('record.asm_left'), 'record.asm_right': tx('record.asm_right'), 'record.idol': tx('record.idol') };
  const sns = visibleSnsLinks(d.sns).map(([k, id]) => `<span class="record-sns"><b>${SNS_SERVICES[k].name}</b> ${socialEsc(snsLabel(k, id))}</span>`).join('');
  recEl('recordCard').innerHTML = `<div class="record-who">${pilotEmblemSvg(d.emblem, 'record-emblem')}<div><div class="community-name">${socialEsc(d.name)}</div><div class="community-mech">${socialEsc(d.mech)}</div></div></div>` +
    `<dl class="record-asm">${asm.map(([k, x]) => `<div><dt${k === 'record.idol' ? ' data-ruby="record.idol"' : ''}>${socialEsc(label[k])}</dt><dd>${socialEsc(x)}</dd></div>`).join('')}</dl>` +
    (sns || d.own ? `<div class="record-sns-row">${sns}${d.own ? `<button type="button" class="sns-chip" id="recordSnsBtn"><b>${socialEsc(tx('sns.setup'))}</b></button>` : ''}</div>` : '') +
    (d.own ? `<div class="record-total">${socialEsc(tx('record.total_time'))} <b>${socialEsc(recTime(d.story.time + d.vs.time))}</b></div>` : `<div class="record-total">${socialEsc(tx('record.as_of', { date: d.updated.replace(/-/g, '.') }))}</div>`);
  recEl('recordCard').querySelectorAll('[data-ruby]').forEach((el) => renderRubyText(el, el.dataset.ruby));
  // 本文
  const evade = recTile(tx('record.evasion'), recPct(recordRate(m.evaded, m.aimed)));
  let tiles;
  if (vs) { const t = d.totals; tiles = recTile(tx('record.sorties'), recNum(t.sorties)) + recTile(tx('record.wins'), recNum(t.wins)) + recTile(tx('record.kills'), recNum(t.kills)) + evade; }
  else tiles = recTile(tx('record.sorties'), recNum(m.sorties)) + recTile(tx('record.clears'), recNum(missionTotals(m).clears)) + recTile(tx('record.kills'), recNum(m.kills)) + evade;
  let html = `<div class="record-tiles">${tiles}</div>`;
  if (vs && m.rules) {
    const names = { FFA: tx('record.rule_ffa'), TEAM: tx('record.rule_team') };
    html += recSection(tx('record.by_rule'), tx('record.by_rule_note'), `<table class="record-table"><thead><tr><th></th><th>${socialEsc(tx('record.sorties'))}</th><th>${socialEsc(tx('record.wins'))}</th><th>${socialEsc(tx('record.kills'))}</th></tr></thead><tbody>${RECORD_RULES.map((r) => `<tr><th>${socialEsc(names[r])}</th><td>${recNum(m.rules[r].sorties)}</td><td>${recNum(m.rules[r].wins)}</td><td>${recNum(m.rules[r].kills)}</td></tr>`).join('')}</tbody></table>`);
  }
  if (!vs) html += recSection(tx('record.by_mission'), tx('record.by_mission_note'), recMissions(m));
  const top = topWeapons(m.weapons).map((x) => ({ name: recWeapon(x.key), rate: x.share }));
  html += recSection(tx('record.usage', { n: RECORD_TOP_WEAPONS }), tx('record.usage_note'), top.length ? recBars(top) : '<p>—</p>');
  html += recSection(tx('record.accuracy'), tx('record.accuracy_note', { n: RECORD_MIN_COUNT }), recBars(weaponHitRows(m.weapons).map((x) => ({ name: recWeapon(x.key), rate: x.rate }))));
  html += `<p class="record-foot">${socialEsc(tx('record.evasion_note'))}</p>`;
  recEl('recordBody').innerHTML = html;
}
function showRecord(data) {
  recordView.data = data;
  recordView.mode = 'vs';
  renderRecord();
  recEl('recordOverlay').classList.add('open');
  recEl('recordScroll').scrollTop = 0;
}
function openOwnRecord() {
  const v = recordView, p = getPilotProfile() || { pilot: '', mech: '', emblem: 0 };
  if (!v.demoOwn) {
    let s = 77; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    v.demoOwn = { record: makeDemoRecord(rnd, 214, 117, 486), asm: { frame: 'HRAESVELGR', left: equippedArms.LEFT, right: equippedArms.RIGHT } };
  }
  const r = v.demoOwn.record;
  showRecord({ own: true, name: pilotDisplayName(p.pilot, 'pilot'), mech: pilotDisplayName(p.mech, 'mech'), emblem: p.emblem, asm: v.demoOwn.asm, idol: tx('record.idol_default'), sns: publicOwnSns(), story: r.story, vs: r.vs, totals: ruleTotals(r.vs) });
}
// 会った人の公開分。無ければ null
function personRecord(id) {
  const M = communityMap, n = M.nodes.get(id), c = M.store.cards[id], p = M.store.profiles[id];
  if (!n || n.hop !== 1 || !c || !p || M.store.blocked.includes(id)) return null;
  return { own: false, name: pilotDisplayName(c.name, 'pilot'), mech: pilotDisplayName(c.mech, 'mech'), emblem: socialEmblem(M.store, c), asm: p.asm, idol: p.idol, sns: snsLinksOf(id), story: null, vs: p.vs, totals: { sorties: c.stats.matches, wins: c.stats.wins, kills: c.stats.kills }, updated: p.updated };
}
function openPersonRecord(id) { const d = personRecord(id); if (d) showRecord(d); }
function recordButtonHtml(id) {
  return personRecord(id) ? `<button type="button" class="menu-area-btn community-hide" data-record="${id}">${socialEsc(tx('record.open'))}</button> ` : '';
}

document.addEventListener('DOMContentLoaded', () => {
  if (!recEl('recordOverlay')) return;
  recEl('menuRecordBtn').addEventListener('click', openOwnRecord);
  recEl('recordCloseBtn').addEventListener('click', () => recEl('recordOverlay').classList.remove('open'));
  recEl('recordTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) { recordView.mode = b.dataset.mode; renderRecord(); } });
  recEl('recordCard').addEventListener('click', (e) => { if (e.target.closest('#recordSnsBtn')) openSnsSetup(); });
  recEl('snsOkBtn').addEventListener('click', () => { if (recEl('recordOverlay').classList.contains('open') && recordView.data.own) { recordView.data.sns = publicOwnSns(); renderRecord(); } });
  recEl('communityOverlay').addEventListener('click', (e) => { const b = e.target.closest('[data-record]'); if (b) openPersonRecord(b.dataset.record); });
});
