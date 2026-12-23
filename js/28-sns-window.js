// ============================================================================
// 28-sns-window.js
// SNS の画面: 自分のIDの登録（アクター登録の「SNSを登録」から）と、相手の SNS を開く前の確認
//  - 既定は非公開。IDを入れただけでは公開されず、1つずつ「公開」にする
//  - 開くときは必ず確認を挟む（ゲームの外に出ること・本人の申告であること・行き先の URL を見せる）
//  - 架空のプレイヤーのIDは開けない（たまたま同じIDの実在の人へ飛ばないようにする）
// 主な定義: openSnsSetup, snsChipsHtml, openSnsConfirm
// ============================================================================
'use strict';

const snsWindow = { draft: {}, opening: null };
const snsEl = (id) => document.getElementById(id);

function renderSnsSetup() {
  snsEl('snsRows').innerHTML = Object.entries(SNS_SERVICES).map(([k, s]) => `<div class="sns-row" data-kind="${k}">
      <label for="snsInput_${k}">${s.name}</label>
      <input type="text" class="pilot-input" id="snsInput_${k}" value="${socialEsc(snsWindow.draft[k].text)}" placeholder="${socialEsc(k === 'bluesky' ? 'name.bsky.social' : tx('sns.placeholder'))}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="200" enterkeyhint="done">
      <button type="button" class="controls-toggle" data-toggle="${k}"></button>
      <div class="sns-row-msg"></div>
    </div>`).join('');
  syncSnsSetup();
}
function syncSnsSetup() {
  let ok = true;
  for (const [k, s] of Object.entries(SNS_SERVICES)) {
    const d = snsWindow.draft[k], row = document.querySelector(`#snsRows [data-kind="${k}"]`), btn = row.querySelector('[data-toggle]'), msg = row.querySelector('.sns-row-msg');
    const id = normalizeSnsId(k, d.text), bad = Boolean(d.text.trim()) && !id;
    if (!id) d.on = false;
    if (bad) ok = false;
    btn.disabled = !id;
    btn.classList.toggle('on', d.on);
    btn.setAttribute('aria-pressed', String(d.on));
    btn.textContent = d.on ? tx('sns.public') : tx('sns.private');
    msg.classList.toggle('bad', bad);
    msg.textContent = bad ? tx('sns.bad') : id ? (s.url ? snsUrl(k, id).replace('https://', '') : tx('sns.copy_only')) : '';
  }
  snsEl('snsOkBtn').disabled = !ok;
}
function openSnsSetup() {
  const own = loadOwnSns();
  for (const k of Object.keys(SNS_SERVICES)) snsWindow.draft[k] = own[k] ? { text: own[k].id, on: own[k].on } : { text: '', on: false };
  renderSnsSetup();
  snsEl('snsOverlay').classList.add('open');
}
function closeSnsSetup() { snsEl('snsOverlay').classList.remove('open'); resetPageScroll(); renderSnsSummary(); }
// アクター登録のボタンに、公開している数を出す
function renderSnsSummary() {
  const n = Object.keys(publicOwnSns()).length;
  snsEl('snsSetupBtn').textContent = n ? tx('sns.setup_n', { n }) : tx('sns.setup');
}

// ---------------------------------------------------------------- 相手の詳細に出すボタン
// 直接会った人（と自分）だけ。友人の友人の分は、そもそも届かない
function snsLinksOf(id) {
  const M = communityMap, n = M.nodes.get(id);
  if (id === M.store.meId) return publicOwnSns();
  const rec = n && n.hop === 1 && !M.store.blocked.includes(id) ? M.store.sns[id] : null;
  return rec ? rec.links : null;
}
function snsChipsHtml(id) {
  const me = id === communityMap.store.meId, list = visibleSnsLinks(snsLinksOf(id));
  const chips = list.map(([k, v]) => `<button type="button" class="sns-chip" data-sns="${k}" data-sns-of="${id}"><b>${SNS_SERVICES[k].name}</b><span>${socialEsc(snsLabel(k, v))}</span></button>`).join('');
  if (me) return `<div class="community-line dim">${socialEsc(tx('sns.own_note'))}</div><div class="sns-chips">${chips}<button type="button" class="sns-chip" data-sns-setup><b>${socialEsc(tx('sns.setup'))}</b></button></div>`;
  return chips ? `<div class="sns-chips">${chips}</div>` : '';
}
function openSnsConfirm(personId, kind) {
  const links = snsLinksOf(personId), id = links && links[kind];
  if (!isValidSnsId(kind, id)) return;
  const url = snsUrl(kind, id), me = personId === communityMap.store.meId, demo = !me && Boolean(communityMap.demo) && communityMap.store === communityMap.demo.store;
  snsWindow.opening = id;
  const c = communityMap.store.cards[personId];
  snsEl('snsOpenWho').textContent = `${me ? tx('social.you') : pilotDisplayName(c ? c.name : '', 'pilot')} ／ ${SNS_SERVICES[kind].name}`;
  snsEl('snsOpenId').textContent = snsLabel(kind, id);
  snsEl('snsOpenUrl').textContent = url;
  snsEl('snsOpenNote').textContent = demo ? tx('sns.demo_note') : url ? tx('sns.leave_note') : tx('sns.copy_note');
  const go = snsEl('snsOpenGo');
  if (url && !demo) go.setAttribute('href', url); else go.removeAttribute('href');
  go.hidden = !url || demo;
  snsEl('snsCopyBtn').textContent = tx('sns.copy');
  snsEl('snsOpenOverlay').classList.add('open');
}
function closeSnsConfirm() { snsEl('snsOpenOverlay').classList.remove('open'); snsEl('snsOpenGo').removeAttribute('href'); snsWindow.opening = null; }

document.addEventListener('DOMContentLoaded', () => {
  if (!snsEl('snsOverlay')) return;
  snsEl('snsSetupBtn').addEventListener('click', openSnsSetup);
  snsEl('snsCancelBtn').addEventListener('click', closeSnsSetup);
  snsEl('snsRows').addEventListener('input', (e) => { const row = e.target.closest('[data-kind]'); if (row) { snsWindow.draft[row.dataset.kind].text = e.target.value; syncSnsSetup(); } });
  snsEl('snsRows').addEventListener('focusout', () => setTimeout(() => { if (!isTextInputFocused()) resetPageScroll(); }, 0));
  snsEl('snsRows').addEventListener('click', (e) => { const b = e.target.closest('[data-toggle]'); if (b) { const d = snsWindow.draft[b.dataset.toggle]; d.on = !d.on; syncSnsSetup(); } });
  snsEl('snsOkBtn').addEventListener('click', () => {
    const own = {};
    for (const k of Object.keys(SNS_SERVICES)) { const id = normalizeSnsId(k, snsWindow.draft[k].text); if (id) own[k] = { id, on: snsWindow.draft[k].on }; }
    saveOwnSns(own);
    refreshOwnSnsRecord().catch((e) => console.warn('sns record', e));
    closeSnsSetup();
    if (communityMap.open && communityMap.selected) selectMapNode(communityMap.selected);
  });
  snsEl('communityOverlay').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sns]');
    if (b) openSnsConfirm(b.dataset.snsOf, b.dataset.sns);
    else if (e.target.closest('[data-sns-setup]')) openSnsSetup();
  });
  snsEl('snsOpenCancelBtn').addEventListener('click', closeSnsConfirm);
  snsEl('snsOpenGo').addEventListener('click', () => setTimeout(closeSnsConfirm, 0));
  snsEl('snsCopyBtn').addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(snsWindow.opening || ''); ok = true; } catch (_) {}
    snsEl('snsCopyBtn').textContent = ok ? tx('sns.copied') : tx('sns.copy_fail');
  });
  renderSnsSummary();
});
