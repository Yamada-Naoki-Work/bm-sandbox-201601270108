// ============================================================================
// 01g-replay-library.js
// リプレイビューワー（メインメニュー）: 残してある試合の一覧から選んで再生する
//  - 試合が終わるたびに自動で残す（finishReplayRecord から）。新しい順に REPLAY_KEEP_MAX 件、合計 REPLAY_KEEP_CHARS 文字まで。あふれたら、保護していない古いものから消す
//  - 一覧（見出しだけ）は localStorage の bm.replayList.v1、試合ごとの中身は IndexedDB の bm.replays
//  - 計算をやり直す方式なので、ゲームが変わると同じ試合にならないことがある。武器・機体の数値が変わったものは再生できない。
//    版だけが違うものは再生できるが、途中の状態（rec.chk）を比べて、ずれたら知らせる（checkReplayDrift）
// 主な定義: replayLibrary, archiveReplay, loadArchivedReplay, deleteArchivedReplay, openReplayViewer, closeReplayViewer, renderReplayViewer
// ============================================================================
'use strict';

const REPLAY_KEEP_MAX = 20, REPLAY_KEEP_PINNED = 10, REPLAY_KEEP_CHARS = 12000000;
const REPLAY_LIST_KEY = 'bm.replayList.v1', REPLAY_DATA_KEY = 'bm.replayData.v1.';
const replayLibrary = { list: [], seq: 0, pending: new Map(), loading: false, ask: '', askTimer: 0 };      // ask: 削除の確認を出している試合
// 一覧を読む。起動時ではなく使うときに毎回読む（別のタブで残した試合を消さないように）
function readReplayList() {
  try {
    const v = JSON.parse(localStorage.getItem(REPLAY_LIST_KEY) || '[]');
    if (Array.isArray(v)) replayLibrary.list = v.filter((e) => e && typeof e.id === 'string' && Number.isFinite(e.at) && Number.isFinite(e.sec) && Number.isFinite(e.size));
  } catch (_) {}
}
const getReplayVersion = () => (((document.getElementById('buildVersionFooter') || {}).textContent || '').match(/^Ver\.[\d.]+?\.(\d{5})\b/) || [])[1] || '';
const saveReplayList = () => { try { localStorage.setItem(REPLAY_LIST_KEY, JSON.stringify(replayLibrary.list)); return true; } catch (_) { return false; } };
// 試合の中身は IndexedDB に置く（対人VS は1試合で 1MB を超えることがあり、localStorage には入りきらない）。
// 書き終わるまでは replayLibrary.pending に持つ。00512 で localStorage に残した分も読める
let replayDbOpen = null;
function openReplayDb() {
  return replayDbOpen || (replayDbOpen = new Promise((ok, ng) => {
    const q = indexedDB.open('bm.replays', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('data');
    q.onsuccess = () => ok(q.result);
    q.onerror = () => { replayDbOpen = null; ng(q.error); };
  }));
}
async function useReplayDb(mode, fn) {
  const t = (await openReplayDb()).transaction('data', mode), q = fn(t.objectStore('data'));
  return new Promise((ok, ng) => { t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => ng(t.error); });
}
function removeReplayData(id) {
  replayLibrary.pending.delete(id);
  try { localStorage.removeItem(REPLAY_DATA_KEY + id); } catch (_) {}
  useReplayDb('readwrite', (s) => s.delete(id)).catch(() => {});
}

// 一覧に出す見出し
function describeReplay(R) {
  const C = R.config, V = vsMatch, len = C.net ? C.net.len : C.vsLen, me = C.net && C.net.role === 'client' ? 1 : 0, vs = Boolean(len && V.on), done = len ? V.winner >= 0 : C.mode === 'MODE_120' ? gameModeState.timerRemaining <= 0 : true;
  return {
    mode: C.net ? 'NET' : C.vsLen ? 'VS' : C.mode, vsLen: len, area: C.area, sec: Math.round(R.end / 60), done, own: R.own,
    ...(C.net && { foe: C.net.peer.pilot, sid: C.net.peer.sid }),
    kills: R.marks.filter((q) => q[1] >= 0).length, downs: R.marks.filter((q) => q[1] === -1).length,
    score: vs ? [V.seats[me].score, V.seats[1 - me].score] : null, won: vs && done ? V.winner === me : null
  };
}
// 試合が終わったとき。残せなければ（容量など）一覧から外す: 直前の1試合は replay.last で再生できる
function archiveReplay(R) {
  const L = replayLibrary, text = JSON.stringify(R), at = Date.now(), id = `${at.toString(36)}-${(L.seq++).toString(36)}`;
  if (text.length > REPLAY_KEEP_CHARS) return;
  readReplayList();
  const dropOldest = () => { for (let i = L.list.length - 1; i >= 0; i--) if (!L.list[i].keep) { removeReplayData(L.list[i].id); L.list.splice(i, 1); return true; } return false; };
  const size = () => L.list.reduce((n, e) => n + e.size, text.length);
  while (L.list.length >= REPLAY_KEEP_MAX || size() > REPLAY_KEEP_CHARS) if (!dropOldest()) return;
  L.list.unshift({ id, at, ver: getReplayVersion(), sig: R.sig, size: text.length, keep: false, ...describeReplay(R) });
  if (!saveReplayList()) { L.list.shift(); return; }
  L.pending.set(id, text);
  useReplayDb('readwrite', (s) => s.put(text, id)).then(() => L.pending.delete(id), () => { if (L.pending.has(id)) deleteArchivedReplay(id); });
}
async function loadArchivedReplay(id) {
  try {
    const R = JSON.parse(replayLibrary.pending.get(id) || localStorage.getItem(REPLAY_DATA_KEY + id) || await useReplayDb('readonly', (s) => s.get(id)) || 'null');
    return R && R.config && BATTLE_AREAS[R.config.area] && Array.isArray(R.ev) && Array.isArray(R.marks) && ['C', 'V'].every((k) => R.ev.some((e) => e[1] === k)) && R.end > 0 && (!R.config.net || Array.isArray(R.clk)) ? R : null;
  } catch (_) { return null; }
}
function deleteArchivedReplay(id) {
  readReplayList();
  replayLibrary.list = replayLibrary.list.filter((e) => e.id !== id);
  removeReplayData(id); saveReplayList();
}
// 相手を BAN したとき: その人の名前が残る試合も消す（js/30-ban-window.js から）
function deleteReplaysWith(sid) {
  readReplayList();
  if (sid) for (const e of replayLibrary.list.filter((q) => q.sid === sid)) deleteArchivedReplay(e.id);
  titleReplay.saved = null; titleReplay.savedKey = '';
  if (replay.last && replay.last.config.net && replay.last.config.net.peer.sid === sid) { replay.last = null; syncReplayButtons(); }
}

// ---------------------------------------------------------------- 記録とのずれ
// 5秒ごとの状態。記録では残し、再生では比べる（replayAfterStep から）
const REPLAY_CHECK_TICKS = 300;
const getReplayCheck = () => hashReplayText(JSON.stringify([simRng.getState(), mech.pos.x, mech.pos.y, mech.pos.z, mech.hp, enemies.map((e) => [e.pos.x, e.pos.z, e.hp])]));
function noteReplayCheck(R) { if (simTick % REPLAY_CHECK_TICKS === 0) R.chk.push(getReplayCheck()); }
function checkReplayDrift() {
  const R = replay.rec, i = simTick / REPLAY_CHECK_TICKS;
  if (replay.drift || !R.chk || !Number.isInteger(i) || i >= R.chk.length || R.chk[i] === getReplayCheck()) return;
  replay.drift = true;
  if (titleReplay.on) return;      // メニューの背景では知らせない（01f-title-replay.js）
  showActionFeedback(tx('replay.drift'), bmCss('amber-400'), 5);
}

// ---------------------------------------------------------------- 画面
const replayViewerEl = document.getElementById('replayViewer'), isReplayViewerOpen = () => replayViewerEl.classList.contains('open');
function openReplayViewer() { replayLibrary.ask = ''; readReplayList(); renderReplayViewer(); replayViewerEl.classList.add('open'); }
function closeReplayViewer() { replayViewerEl.classList.remove('open'); }
function renderReplayViewer() {
  const L = replayLibrary, sig = getReplayParamSig(), netSig = getReplayParamSig(true), ver = getReplayVersion(), esc = socialEsc, two = (n) => String(n).padStart(2, '0');
  document.getElementById('replayViewerCount').textContent = tx('replay.lib_count', { n: L.list.length, max: REPLAY_KEEP_MAX });
  const pins = L.list.filter((e) => e.keep).length;
  document.getElementById('replayViewerList').innerHTML = L.list.length ? L.list.map((e) => {
    const d = new Date(e.at), stale = e.sig !== (e.mode === 'NET' ? netSig : sig) || !BATTLE_AREAS[e.area], own = e.own || {};
    const mode = e.mode === 'NET' ? `${tx('replay.lib_net')} ${tx('replay.lib_min', { n: e.vsLen / 60 })}` : e.mode === 'VS' ? `${tx('menu.vsai.title')} ${tx('replay.lib_min', { n: e.vsLen / 60 })}` : e.mode === 'MODE_120' ? tx('replay.lib_m120') : tx('menu.test.title');
    const area = BATTLE_AREAS[e.area] ? BATTLE_AREAS[e.area].shortLabel : e.area;
    const head = !e.done ? `<b>${esc(tx('replay.lib_quit'))}</b>` : e.score ? `<b class="${e.won ? 'win' : 'lose'}">${esc(tx(e.won ? 'vs.win' : 'vs.lose'))}</b>` : `<b>${esc(tx('replay.lib_kills', { n: e.kills }))}</b>`;
    const score = e.score ? `<span class="replay-lib-score">${e.score[0]} - ${e.score[1]}</span>` : '';
    const note = stale ? tx('replay.lib_stale') : e.ver !== ver ? tx('replay.lib_old') : '';
    return `<div class="replay-lib-item${stale ? ' stale' : ''}" data-id="${esc(e.id)}">
      <button type="button" class="replay-lib-play" data-act="play" ${stale ? 'disabled' : ''}>
        <span class="replay-lib-emblem">${pilotEmblemSvg(isValidEmblem(own.emblem) ? own.emblem : 0)}</span>
        <span class="replay-lib-info">
          <span class="replay-lib-meta">${esc(mode)}・${esc(area)}${e.foe ? `・vs ${esc(e.foe)}` : ''}</span>
          <span class="replay-lib-result">${head}${score}</span>
          <span class="replay-lib-meta">${esc(tx('replay.lib_stats', { k: e.kills, d: e.downs }))}　${formatReplayTime(e.sec * 60)}　${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}</span>
          ${note ? `<span class="replay-lib-note">${esc(note)}</span>` : ''}
        </span>
        <span class="replay-lib-mark" aria-hidden="true">${stale ? '' : '▶'}</span>
      </button>
      <div class="replay-lib-side">
        <button type="button" data-act="keep" class="${e.keep ? 'on' : ''}" aria-pressed="${e.keep}" ${!e.keep && pins >= REPLAY_KEEP_PINNED ? 'disabled' : ''}>${esc(tx(e.keep ? 'replay.lib_kept' : 'replay.lib_keep'))}</button>
        <button type="button" data-act="delete" class="${L.ask === e.id ? 'ask' : ''}">${esc(tx(L.ask === e.id ? 'replay.lib_delete_ask' : 'replay.lib_delete'))}</button>
      </div>
    </div>`;
  }).join('') : `<div class="replay-lib-empty">${esc(tx('replay.lib_empty'))}</div>`;
}
async function playArchivedReplay(id) {
  if (replayLibrary.loading) return;
  replayLibrary.loading = true;
  const R = await loadArchivedReplay(id);
  replayLibrary.loading = false;
  if (!isReplayViewerOpen()) return;      // 読み込むあいだに閉じた
  stopTitleReplay();
  if (!R) { deleteArchivedReplay(id); renderReplayViewer(); showActionFeedback(tx('replay.lib_broken'), bmCss('amber-400'), 4); return; }
  if (canStartReplay(R)) runReplayTransition(() => { if (startReplay(R)) { replay.saved.viewer = true; closeReplayViewer(); } });
}
(function wireReplayViewer() {
  const click = (el, fn) => el.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.unlock(); MechAudio.playUiClick(); fn(e); });
  click(document.getElementById('menuReplayViewerBtn'), openReplayViewer);
  click(document.getElementById('replayViewerCloseBtn'), closeReplayViewer);
  document.getElementById('replayViewerList').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]'), item = b && b.closest('[data-id]');
    if (!item || b.disabled) return;
    const L = replayLibrary, id = item.dataset.id, act = b.dataset.act;
    MechAudio.unlock(); MechAudio.playUiClick();
    if (act === 'play') { L.ask = ''; playArchivedReplay(id); return; }
    if (act === 'keep') { const e = L.list.find((q) => q.id === id); if (e) { e.keep = !e.keep; saveReplayList(); } L.ask = ''; }
    else if (L.ask === id) { L.ask = ''; deleteArchivedReplay(id); }
    else { L.ask = id; clearTimeout(L.askTimer); L.askTimer = setTimeout(() => { if (L.ask === id) { L.ask = ''; if (isReplayViewerOpen()) renderReplayViewer(); } }, 3000); }
    renderReplayViewer();
  });
})();
