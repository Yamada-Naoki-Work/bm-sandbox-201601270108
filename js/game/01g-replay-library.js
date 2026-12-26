// ============================================================================
// 01g-replay-library.js
// リプレイビューワー（メインメニュー）: 残してある試合の一覧から選んで再生する
//  - 試合が終わるたびに自動で残す（finishReplayRecord から）。新しい順に REPLAY_KEEP_MAX 件、合計 REPLAY_KEEP_CHARS 文字まで。あふれたら、保護していない古いものから消す
//  - 端末の localStorage。一覧 bm.replayList.v1（見出しだけ）と、試合ごとの中身 bm.replayData.v1.<id>
//  - 計算をやり直す方式なので、ゲームが変わると同じ試合にならないことがある。武器・機体の数値が変わったものは再生できない。
//    版だけが違うものは再生できるが、途中の状態（rec.chk）を比べて、ずれたら知らせる（checkReplayDrift）
// 主な定義: replayLibrary, archiveReplay, loadArchivedReplay, deleteArchivedReplay, openReplayViewer, closeReplayViewer, renderReplayViewer
// ============================================================================
'use strict';

const REPLAY_KEEP_MAX = 20, REPLAY_KEEP_PINNED = 10, REPLAY_KEEP_CHARS = 1200000;
const REPLAY_LIST_KEY = 'bm.replayList.v1', REPLAY_DATA_KEY = 'bm.replayData.v1.';
const replayLibrary = { list: [], seq: 0, ask: '', askTimer: 0 };      // ask: 削除の確認を出している試合
// 一覧を読む。起動時ではなく使うときに毎回読む（別のタブで残した試合を消さないように）
function readReplayList() {
  try {
    const v = JSON.parse(localStorage.getItem(REPLAY_LIST_KEY) || '[]');
    if (Array.isArray(v)) replayLibrary.list = v.filter((e) => e && typeof e.id === 'string' && Number.isFinite(e.at) && Number.isFinite(e.sec) && Number.isFinite(e.size));
  } catch (_) {}
}
const getReplayVersion = () => (((document.getElementById('buildVersionFooter') || {}).textContent || '').match(/^Ver\.[\d.]+?\.(\d{5})\b/) || [])[1] || '';
const saveReplayList = () => { try { localStorage.setItem(REPLAY_LIST_KEY, JSON.stringify(replayLibrary.list)); return true; } catch (_) { return false; } };
const removeReplayData = (id) => { try { localStorage.removeItem(REPLAY_DATA_KEY + id); } catch (_) {} };

// 一覧に出す見出し
function describeReplay(R) {
  const C = R.config, V = vsMatch, vs = Boolean(C.vsLen && V.on), done = C.vsLen ? V.winner >= 0 : C.mode === 'MODE_120' ? gameModeState.timerRemaining <= 0 : true;
  return {
    mode: C.vsLen ? 'VS' : C.mode, vsLen: C.vsLen, area: C.area, sec: Math.round(R.end / 60), done, own: R.own,
    kills: R.marks.filter((q) => q[1] >= 0).length, downs: R.marks.filter((q) => q[1] === -1).length,
    score: vs ? [V.seats[0].score, V.seats[1].score] : null, won: vs && done ? V.winner === 0 : null
  };
}
// 試合が終わったとき。残せなければ（容量など）何もしない: 直前の1試合は replay.last で再生できる
function archiveReplay(R) {
  const L = replayLibrary, text = JSON.stringify(R), at = Date.now(), id = `${at.toString(36)}-${(L.seq++).toString(36)}`;
  if (text.length > REPLAY_KEEP_CHARS) return;
  readReplayList();
  const dropOldest = () => { for (let i = L.list.length - 1; i >= 0; i--) if (!L.list[i].keep) { removeReplayData(L.list[i].id); L.list.splice(i, 1); return true; } return false; };
  const size = () => L.list.reduce((n, e) => n + e.size, text.length);
  while (L.list.length >= REPLAY_KEEP_MAX || size() > REPLAY_KEEP_CHARS) if (!dropOldest()) break;
  const entry = { id, at, ver: getReplayVersion(), sig: R.sig, size: text.length, keep: false, ...describeReplay(R) };
  let ok = size() <= REPLAY_KEEP_CHARS;
  while (ok) {
    try { localStorage.setItem(REPLAY_DATA_KEY + id, text); break; } catch (_) { removeReplayData(id); ok = dropOldest(); }      // 端末の空きが足りない
  }
  if (ok) L.list.unshift(entry);
  if (!saveReplayList() && ok) { L.list.shift(); removeReplayData(id); saveReplayList(); }
}
function loadArchivedReplay(id) {
  try {
    const R = JSON.parse(localStorage.getItem(REPLAY_DATA_KEY + id));
    return R && R.config && BATTLE_AREAS[R.config.area] && Array.isArray(R.ev) && Array.isArray(R.marks) && ['C', 'V'].every((k) => R.ev.some((e) => e[1] === k)) && R.end > 0 ? R : null;
  } catch (_) { return null; }
}
function deleteArchivedReplay(id) {
  readReplayList();
  replayLibrary.list = replayLibrary.list.filter((e) => e.id !== id);
  removeReplayData(id); saveReplayList();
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
  const L = replayLibrary, sig = getReplayParamSig(), ver = getReplayVersion(), esc = socialEsc, two = (n) => String(n).padStart(2, '0');
  document.getElementById('replayViewerCount').textContent = tx('replay.lib_count', { n: L.list.length, max: REPLAY_KEEP_MAX });
  const pins = L.list.filter((e) => e.keep).length;
  document.getElementById('replayViewerList').innerHTML = L.list.length ? L.list.map((e) => {
    const d = new Date(e.at), stale = e.sig !== sig || !BATTLE_AREAS[e.area], own = e.own || {};
    const mode = e.mode === 'VS' ? `${tx('menu.vsai.title')} ${tx('replay.lib_min', { n: e.vsLen / 60 })}` : e.mode === 'MODE_120' ? tx('replay.lib_m120') : tx('menu.test.title');
    const area = BATTLE_AREAS[e.area] ? BATTLE_AREAS[e.area].shortLabel : e.area;
    const head = !e.done ? `<b>${esc(tx('replay.lib_quit'))}</b>` : e.score ? `<b class="${e.won ? 'win' : 'lose'}">${esc(tx(e.won ? 'vs.win' : 'vs.lose'))}</b>` : `<b>${esc(tx('replay.lib_kills', { n: e.kills }))}</b>`;
    const score = e.score ? `<span class="replay-lib-score">${e.score[0]} - ${e.score[1]}</span>` : '';
    const note = stale ? tx('replay.lib_stale') : e.ver !== ver ? tx('replay.lib_old') : '';
    return `<div class="replay-lib-item${stale ? ' stale' : ''}" data-id="${esc(e.id)}">
      <button type="button" class="replay-lib-play" data-act="play" ${stale ? 'disabled' : ''}>
        <span class="replay-lib-emblem">${pilotEmblemSvg(isValidEmblem(own.emblem) ? own.emblem : 0)}</span>
        <span class="replay-lib-info">
          <span class="replay-lib-meta">${esc(mode)}・${esc(area)}</span>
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
function playArchivedReplay(id) {
  stopTitleReplay();
  const R = loadArchivedReplay(id);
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
