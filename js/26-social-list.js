// ============================================================================
// 26-social-list.js
// プレイヤーリスト（コミュニティ画面の「リスト」）: 観測できた人を一覧で見る。中身はマップと同じ communityMap.store
//  - 並べ替え: 絆の深い順（既定）／更新の新しい順／名前順。絞り込み: 全員・会った人・友人の友人・今回の変化。名前と機体名で検索
//  - 「今回の変化」は直前の対戦と情報交換で、新しく増えた人・カードが更新された人。リストを開いたまま対戦して、マージの様子を見られる
//  - 行をタップすると詳細が開き、そこから「マップで見る」でその人を選んだ状態のマップへ移る
// 主な定義: setCommunityView, renderCommunityList, snapshotSocialRevs, noteSocialChanges
// ============================================================================
'use strict';

const communityList = { view: 'map', sort: 'bond', filter: 'all', query: '', openId: null, changes: new Map() };

// 対戦の前に更新番号を控え、あとで比べて「新規」「更新」「対戦」「観戦」を決める
function snapshotSocialRevs(store) {
  return new Map(Object.values(store.cards).map((c) => [c.id, c.rev]));
}
function noteSocialChanges(store, before, others, observers = []) {
  const met = new Set(others);
  communityList.changes = new Map();
  for (const c of Object.values(store.cards)) {
    if (c.id === store.meId) continue;
    const kind = !before.has(c.id) ? 'new' : observers.includes(c.id) ? 'observed' : met.has(c.id) ? 'met' : c.rev > before.get(c.id) ? 'updated' : null;
    if (kind) communityList.changes.set(c.id, kind);
  }
}

function communityListEntries() {
  const M = communityMap, L = communityList, out = [];
  const q = L.query.toLowerCase();
  for (const n of M.nodes.values()) {
    const card = M.store.cards[n.id];
    if (!n.hop || !card) continue;
    if (L.filter === 'met' && n.hop !== 1) continue;
    if (L.filter === 'fof' && n.hop !== 2) continue;
    if (L.filter === 'changed' && !L.changes.has(n.id)) continue;
    const name = pilotDisplayName(card.name, 'pilot'), mech = pilotDisplayName(card.mech, 'mech');
    if (q && !name.toLowerCase().includes(q) && !mech.toLowerCase().includes(q)) continue;
    const rec = n.hop === 1 ? M.store.contacts[socialPairKey(M.store.meId, n.id)] : null;
    // 友人の友人は、仲介している人と自分の絆の深い順
    const viaRec = n.hop === 2 ? M.store.contacts[socialPairKey(M.store.meId, n.parent)] : null;
    out.push({ n, card, name, mech, rec, bond: rec ? socialBondValue(rec) : -1, via: viaRec ? socialBondValue(viaRec) : 0 });
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'ja') || (a.n.id < b.n.id ? -1 : 1);
  if (L.sort === 'bond') out.sort((a, b) => b.bond - a.bond || b.via - a.via || byName(a, b));
  else if (L.sort === 'updated') out.sort((a, b) => (a.card.updated < b.card.updated ? 1 : a.card.updated > b.card.updated ? -1 : b.bond - a.bond || byName(a, b)));
  else out.sort(byName);
  return out;
}

function renderCommunityList() {
  const L = communityList, box = document.getElementById('communityRows');
  if (L.view !== 'list') return;
  document.querySelectorAll('#communityFilters [data-filter]').forEach((b) => {
    b.classList.toggle('selected', b.dataset.filter === L.filter);
    b.setAttribute('aria-pressed', String(b.dataset.filter === L.filter));
  });
  document.getElementById('communityChangedCount').textContent = String(L.changes.size);
  const list = communityListEntries();
  if (!list.length) {
    const why = !communityMap.graph || communityMap.nodes.size <= 1 ? tx('social.list_empty') : tx('social.list_none');
    box.innerHTML = `<div class="community-empty">${socialEsc(why)}</div>${banListButtonHtml()}`;
    return;
  }
  const badge = { new: tx('social.badge_new'), met: tx('social.badge_met'), observed: tx('social.badge_observed'), updated: tx('social.badge_updated') };
  box.innerHTML = list.map(({ n, card, name, mech, rec }) => {
    const rel = rec ? socialRelation(rec, communityMap.store.meId) : null, kind = L.changes.get(n.id), open = L.openId === n.id;
    const right = rec
      ? `<span class="community-row-rel" style="color:${bmCss(mapRelationColor(rel))}">${socialEsc(mapRelationName(rel))}</span>${bondLineHtml(rec, rel)}`
      : `<span class="community-row-via">${socialEsc(communityViaText(n))}</span>`;
    return `<div class="community-row${open ? ' open' : ''}">
      <button type="button" class="community-row-head" data-id="${n.id}" aria-expanded="${open}">
        ${pilotEmblemSvg(socialEmblem(communityMap.store, card), 'community-emblem')}
        <span class="community-row-main"><span class="community-row-name"><b>${socialEsc(name)}</b>${kind ? `<i class="${kind}">${socialEsc(badge[kind])}</i>` : ''}${visibleSnsLinks(snsLinksOf(n.id)).length ? '<i class="sns">SNS</i>' : ''}</span><span class="community-row-sub">${socialEsc(mech)}　${socialEsc(tx('social.row_record', { n: card.stats.matches, w: card.stats.wins }))}</span></span>
        <span class="community-row-right">${right}<span class="community-row-date">${card.updated.replace(/-/g, '.')}</span></span>
      </button>
      ${open ? `<div class="community-row-detail">${communityDetailRows(n.id, false)}${snsChipsHtml(n.id)}${recordButtonHtml(n.id)}<button type="button" class="menu-area-btn" data-map="${n.id}">${socialEsc(tx('social.show_on_map'))}</button> ${emblemHideButton(n.id)}${banButtonHtml(n.id)}</div>` : ''}
    </div>`;
  }).join('') + banListButtonHtml();
}

function setCommunityView(view) {
  const L = communityList, list = view === 'list';
  L.view = view;
  if (list) { endMapReplay(); selectMapNode(null); }
  document.getElementById('communityOverlay').classList.toggle('list-view', list);
  document.querySelectorAll('#communityTabs [data-view]').forEach((b) => {
    b.classList.toggle('selected', b.dataset.view === view);
    b.setAttribute('aria-pressed', String(b.dataset.view === view));
  });
  resizeCommunityMap();
  renderCommunityList();
}

document.addEventListener('DOMContentLoaded', () => {
  const L = communityList, rows = document.getElementById('communityRows');
  if (!rows) return;
  document.getElementById('communityTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (b) setCommunityView(b.dataset.view);
  });
  document.getElementById('communityFilters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    L.filter = b.dataset.filter;
    renderCommunityList();
    rows.scrollTop = 0;
  });
  document.getElementById('communitySort').addEventListener('change', (e) => { L.sort = e.target.value; renderCommunityList(); rows.scrollTop = 0; });
  const search = document.getElementById('communitySearch');
  search.placeholder = tx('social.search');
  search.addEventListener('input', () => { L.query = search.value.trim(); renderCommunityList(); });
  search.addEventListener('blur', () => setTimeout(() => { if (!isTextInputFocused()) resetPageScroll(); }, 0));
  rows.addEventListener('click', (e) => {
    const go = e.target.closest('[data-map]'), head = e.target.closest('[data-id]');
    if (go) { setCommunityView('map'); communityMap.auto = true; selectMapNode(go.dataset.map); return; }
    if (!head) return;
    L.openId = L.openId === head.dataset.id ? null : head.dataset.id;
    renderCommunityList();
  });
});
