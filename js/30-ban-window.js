// ============================================================================
// 30-ban-window.js
// プレイヤーを消す（バン）: 不快な登録や問題のある相手を、この端末から完全に消して二度と入れない
//  - データの処理は 23-social-data.js の banSocialPlayer / unbanSocialPlayer。名前・エンブレム・SNS・戦績・接触記録をすべて消し、残すのはIDと日付だけ
//  - 消した相手は、ほかの人とリストを交換しても戻らない。対人VS でつながったら、名前を出さずにこちらから切る
//  - 相手にも、ほかの人にも知らせない。ほかの人の端末からは消えない（サーバーがないため）
//  - 取り消しはできるが、消したデータは戻らない（次に会うか、リストを交換したときに入り直す）
//  - 入口: カルネの詳細（マップ・リスト）と、対人VS の準備完了の画面。取り消しはリストのいちばん下から
// 主な定義: banButtonHtml, openBanConfirm, openBanList, banListButtonHtml, isNetPeerBanned, closeBannedNetPeer
// ============================================================================
'use strict';

const banWindow = { id: null, net: false, slot: -1 };
const banEl = (id) => document.getElementById(id);

function banButtonHtml(id) {
  return id === communityMap.store.meId ? '' : ` <button type="button" class="menu-area-btn community-hide ban-btn" data-ban="${id}">${socialEsc(tx('ban.btn'))}</button>`;
}
// 消した相手の {id, date}。カルネが架空のデータを表示している間も、対人VS で消した相手（本物のデータ）を取り消せるように両方を見る
function banStores() { return [...new Set([communityMap.store, socialSelf && socialSelf.store].filter(Boolean))]; }
function bannedPlayers() { return banStores().flatMap((st) => st.blocked.map((id) => ({ id, date: st.blockedAt[id] || '' }))); }
// リストのいちばん下。1人も消していなければ出さない
function banListButtonHtml() {
  const n = bannedPlayers().length;
  return n ? `<button type="button" class="menu-area-btn ban-list-btn" data-ban-list>${socialEsc(tx('ban.list_btn', { n }))}</button>` : '';
}

function openBanConfirm(id, name, net, slot = -1) {
  banWindow.id = id; banWindow.net = net; banWindow.slot = slot;      // slot: 対人VS で切る相手の席（00523。-1 は最初の相手）
  banEl('banWho').textContent = name;
  banEl('banDesc').textContent = net ? tx('ban.desc_net') : tx('ban.desc');
  banEl('banOverlay').classList.add('open');
}
function closeBanConfirm() { banEl('banOverlay').classList.remove('open'); banWindow.id = null; }

function refreshCommunityAfterBan() {
  const M = communityMap;
  if (!M.store) return;
  endMapReplay();
  selectMapNode(null);
  for (const id of [...communityList.changes.keys()]) if (!M.store.cards[id]) communityList.changes.delete(id);
  communityList.openId = null;
  rebuildMapGraph(performance.now());
  renderMapStats();
  renderCommunityList();
}
function confirmBan() {
  const { id, net, slot } = banWindow;
  if (id && typeof deleteReplaysWith === 'function') deleteReplaysWith(id);      // その人との試合のリプレイも消す（js/game/01g-replay-library.js）
  closeBanConfirm();
  if (net) {
    if (socialSelf && id) { banSocialPlayer(socialSelf.store, id, socialToday()); saveSocialData(); }
    closeBannedNetPeer(tx('ban.net_done'), slot);
    return;
  }
  const M = communityMap;
  if (!banSocialPlayer(M.store, id, M.demo && M.store === M.demo.store ? M.demo.date : socialToday())) return;
  if (socialSelf && M.store === socialSelf.store) saveSocialData();
  refreshCommunityAfterBan();
  showMapNote(tx('ban.done'));
}

// ---------------------------------------------------------------- 消したプレイヤーの一覧（名前は残していないので、日付とIDの先頭だけ）
function renderBanList() {
  const list = bannedPlayers().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  banEl('banRows').innerHTML = list.map(({ id, date }) => `<div class="ban-row"><span><b>${socialEsc((date || '—').replace(/-/g, '.'))}</b><i>ID ${socialEsc(id.slice(0, 10))}</i></span><button type="button" class="menu-area-btn" data-unban="${socialEsc(id)}">${socialEsc(tx('ban.undo'))}</button></div>`).join('') || `<div class="sns-desc">${socialEsc(tx('ban.none'))}</div>`;
}
function openBanList() { renderBanList(); banEl('banListOverlay').classList.add('open'); }

// ---------------------------------------------------------------- 対人VS
function isNetPeerBanned(hello) { return Boolean(socialSelf && hello && typeof hello.sid === 'string' && socialSelf.store.blocked.includes(hello.sid)); }
// 切って、最初の画面に戻す。相手には、ふつうの切断にしか見えない
// 00523: ホストで、ほかにも参加者がいるときは、その人だけ切る
function closeBannedNetPeer(text, slot = -1) {
  if (BMNet.role === 'host' && slot < 0 && BMNet.primary) slot = BMNet.primary.slot;
  if (BMNet.role === 'host' && slot > 0 && BMNet.peers.length > 1) { BMNet.closePeer(slot); netSetStatus(text); return; }
  BMNet.close();
  netShowPanel('choose');
  netSetStatus(text);
}

document.addEventListener('DOMContentLoaded', () => {
  if (!banEl('banOverlay')) return;
  banEl('communityOverlay').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ban]');
    if (b) { const c = communityMap.store.cards[b.dataset.ban]; openBanConfirm(b.dataset.ban, pilotDisplayName(c ? c.name : '', 'pilot'), false); }
    else if (e.target.closest('[data-ban-list]')) openBanList();
  });
  banEl('netBanBtn').addEventListener('click', () => {
    const p = BMNet.peerProfile;
    if (p) openBanConfirm(typeof p.sid === 'string' && SOCIAL_ID_RE.test(p.sid) ? p.sid : null, pilotDisplayName(p.pilot, 'pilot'), true);
  });
  banEl('banOkBtn').addEventListener('click', confirmBan);
  banEl('banCancelBtn').addEventListener('click', closeBanConfirm);
  banEl('banListCloseBtn').addEventListener('click', () => { banEl('banListOverlay').classList.remove('open'); renderCommunityList(); });
  banEl('banRows').addEventListener('click', (e) => {
    const b = e.target.closest('[data-unban]');
    if (!b) return;
    for (const st of banStores()) unbanSocialPlayer(st, b.dataset.unban);
    saveSocialData();
    renderBanList();
  });
});
