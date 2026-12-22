// ============================================================================
// 15-pilot-profile.js
// パイロット登録（パイロット名・バリスティック・メサイア名・機体エンブレム）
//  - メインメニューの初回表示時にフローティングウィンドウで入力する（登録済みなら出さない。メニューのボタンから再編集できる）
//  - 名前は全角13文字以内（半角は 0.5 文字として数える）。日本語も使える
//  - 登録内容はインゲーム中に常時表示（syncPilotBadge。17-main-loop.js が毎フレーム呼ぶ）
//      縦画面: 画面上部左側（上部HUDの列の先頭）／横画面: 画面下部の、操作している指と反対側
//      画面の端に近い側にエンブレム、その隣に 1行目パイロット名（小さめ）、2行目機体名
// 主な定義: PILOT_EMBLEMS, pilotProfile, getPilotProfile, openPilotSetup, syncPilotBadge
// ============================================================================
'use strict';

const PILOT_NAME_MAX_UNITS = 26;   // 全角13文字 = 26（全角 2・半角 1 で数える）
const PILOT_PROFILE_STORAGE_KEY = 'bm.pilotProfile.v1';

// 機体エンブレム（8種類）。viewBox は -32 -32 64 64。fill/stroke の currentColor が地の色、.em-a がアクセント色
const PILOT_EMBLEMS = [
  // 1. 翼剣: 縦の剣に一対の翼
  '<path d="M0-29L4.2-7 2.4 20 0 28-2.4 20-4.2-7Z"/><rect x="-11" y="-8" width="22" height="3.4" rx="1"/>' +
  '<path class="em-a" d="M-5-3C-13-12-24-12-31-3-25-5-19-4-15-1-21-1-26 2-29 7-22 3-15 3-5 6Z"/>' +
  '<path class="em-a" d="M5-3C13-12 24-12 31-3 25-5 19-4 15-1 21-1 26 2 29 7 22 3 15 3 5 6Z"/>',
  // 2. 光輪十字: 円環と十字、中心に菱形
  '<circle cx="0" cy="0" r="23" fill="none" stroke="currentColor" stroke-width="3.2"/>' +
  '<path d="M-4-30H4V-4H30V4H4V30H-4V4H-30V-4H-4Z"/>' +
  '<path class="em-a" d="M0-9L9 0 0 9-9 0Z"/>',
  // 3. 審判の眼: 三角と眼
  '<path d="M0-28L28 22H-28Z" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linejoin="round"/>' +
  '<path d="M-17 6C-9-6 9-6 17 6 9 17-9 17-17 6Z"/>' +
  '<circle class="em-a" cx="0" cy="6" r="5.2"/>',
  // 4. 雷鳴の山形: 二重の山形と稲妻
  '<path d="M-28-6L0-26 28-6V2L0-18-28 2Z"/><path d="M-28 12L0-8 28 12V20L0 0-28 20Z"/>' +
  '<path class="em-a" d="M4-30L-8 0H1L-5 30 10-6H1Z"/>',
  // 5. 鉄の王冠: 王冠と下向きの刃
  '<path d="M-26-20L-15-6-7-24 0-8 7-24 15-6 26-20 22 2H-22Z"/>' +
  '<path class="em-a" d="M-4 5H4L2 26 0 30-2 26Z"/><rect x="-14" y="5" width="28" height="3" rx="1"/>',
  // 6. 星の印章: 円の中の八芒星
  '<circle cx="0" cy="0" r="27" fill="none" stroke="currentColor" stroke-width="2.6"/>' +
  '<path d="M0-24L6-6 24 0 6 6 0 24-6 6-24 0-6-6Z"/>' +
  '<path class="em-a" d="M-14-14L-2-4 0 0-4-2ZM14-14L4-2 0 0 2-4ZM14 14L2 4 0 0 4 2ZM-14 14L-4 2 0 0-2 4Z"/>' +
  '<circle cx="0" cy="0" r="4" fill="none" stroke="currentColor" stroke-width="2"/>',
  // 7. 鴉: 広げた翼の鴉
  '<path d="M0-12C-6-12-9-7-8-2L-31-16C-28-4-20 4-9 6L-14 16-6 12 0 26 6 12 14 16 9 6C20 4 28-4 31-16L8-2C9-7 6-12 0-12Z"/>' +
  '<path class="em-a" d="M0-22L3-13H-3Z"/><circle class="em-a" cx="-3" cy="-6" r="1.6"/><circle class="em-a" cx="3" cy="-6" r="1.6"/>',
  // 8. 盾と槍: 盾を貫く槍
  '<path d="M-20-20H20V0C20 14 10 22 0 28-10 22-20 14-20 0Z" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linejoin="round"/>' +
  '<path d="M-12-12H12V0C12 9 6 14 0 18-6 14-12 9-12 0Z"/>' +
  '<path class="em-a" d="M-2.2-31H2.2L2.2 31H-2.2ZM0-32L6-22H-6Z"/>'
];

function pilotEmblemName(i) {
  const names = [tx('emblem.1'), tx('emblem.2'), tx('emblem.3'), tx('emblem.4'), tx('emblem.5'), tx('emblem.6'), tx('emblem.7'), tx('emblem.8')];
  return names[i] || names[0];
}

function pilotEmblemSvg(index, extraClass = '') {
  return `<svg class="pilot-emblem ${extraClass}" viewBox="-32 -32 64 64" aria-hidden="true">${emblemMarkup(index)}</svg>`;
}

// 全角 2・半角 1 で数える（半角: ASCII の表示文字と半角カナ）
function pilotNameUnits(s) {
  let u = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    u += ((c >= 0x20 && c <= 0x7e) || (c >= 0xff61 && c <= 0xff9f)) ? 1 : 2;
  }
  return u;
}
function cleanPilotName(s) {
  // 制御文字・改行を除き、前後の空白を落とす
  return String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
}
// 未入力（空欄）でもよい。長さだけ確かめる。空欄はインゲームの表示で既定の名前になる（pilotDisplayName）
function isValidPilotName(s) {
  return pilotNameUnits(cleanPilotName(s)) <= PILOT_NAME_MAX_UNITS;
}
function pilotDisplayName(s, kind) {
  const t = cleanPilotName(s);
  if (t) return t;
  return kind === 'mech' ? tx('pilot.default_mech') : tx('pilot.default_pilot');
}

let pilotProfile = null;   // { pilot, mech, emblem } 未登録なら null
(function loadPilotProfile() {
  try {
    const raw = window.localStorage && window.localStorage.getItem(PILOT_PROFILE_STORAGE_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (p && isValidPilotName(p.pilot) && isValidPilotName(p.mech) && isValidEmblem(p.emblem)) {
      pilotProfile = { pilot: cleanPilotName(p.pilot), mech: cleanPilotName(p.mech), emblem: p.emblem };
    }
  } catch (_) { /* 保存領域が使えない環境では毎回入力になる */ }
})();
function getPilotProfile() { return pilotProfile; }
function savePilotProfile(p) {
  pilotProfile = p;
  try { window.localStorage && window.localStorage.setItem(PILOT_PROFILE_STORAGE_KEY, JSON.stringify(p)); } catch (_) {}
  renderPilotBadge();
}

// ---------------------------------------------------------------- 登録ウィンドウ
let pilotSetupEmblem = 0;
function openPilotSetup() {
  const ov = document.getElementById('pilotSetupOverlay');
  if (!ov) return;
  const nameIn = document.getElementById('pilotNameInput');
  const mechIn = document.getElementById('pilotMechInput');
  nameIn.placeholder = tx('pilot.name_ph');
  mechIn.placeholder = tx('pilot.mech_ph');
  nameIn.value = pilotProfile ? pilotProfile.pilot : '';
  mechIn.value = pilotProfile ? pilotProfile.mech : '';
  pilotSetupEmblem = pilotProfile ? pilotProfile.emblem : 0;
  renderPilotSetupEmblems();
  validatePilotSetup();
  ov.classList.add('open');
}
function closePilotSetup() {
  const ov = document.getElementById('pilotSetupOverlay');
  if (ov) ov.classList.remove('open');
  resetPageScroll();
}
// iPhone（特にホーム画面からの全画面起動）では、文字入力でキーボードが出るとページ全体が上へずらされ、
// キーボードを閉じても戻らないことがある。見た目と押せる位置がずれる（触った所より上のボタンが反応する）ので、元に戻す
function resetPageScroll() {
  const fix = () => {
    if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
    const se = document.scrollingElement || document.documentElement;
    if (se && se.scrollTop !== 0) se.scrollTop = 0;
    if (document.body && document.body.scrollTop !== 0) document.body.scrollTop = 0;
  };
  fix();
  setTimeout(fix, 60);    // キーボードが閉じる動きのあとにもう一度
  setTimeout(fix, 350);
}
function isTextInputFocused() {
  const a = document.activeElement;
  return Boolean(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'));
}
function renderPilotSetupEmblems() {
  const grid = document.getElementById('pilotEmblemGrid');
  if (!grid) return;
  grid.innerHTML = PILOT_EMBLEMS.map((_, i) =>
    `<button type="button" class="pilot-emblem-btn${i === pilotSetupEmblem ? ' selected' : ''}" data-emblem="${i}" aria-label="${pilotEmblemName(i)}">${pilotEmblemSvg(i)}</button>`
  ).join('');
  // 自分で作ったエンブレム（あれば）と、エディタを開くボタン
  const mine = isCustomEmblem(pilotSetupEmblem) ? pilotSetupEmblem : loadCustomEmblem();
  grid.insertAdjacentHTML('beforeend', (mine ? `<button type="button" class="pilot-emblem-btn${mine === pilotSetupEmblem ? ' selected' : ''}" data-custom="${mine}" aria-label="${tx('emblemed.mine')}">${pilotEmblemSvg(mine)}</button>` : '') +
    `<button type="button" class="menu-area-btn pilot-emblem-make" id="pilotEmblemMakeBtn">${mine ? tx('emblemed.edit') : tx('emblemed.make')}</button>`);
  const nameEl = document.getElementById('pilotEmblemName');
  if (nameEl) nameEl.textContent = isCustomEmblem(pilotSetupEmblem) ? tx('emblemed.mine') : pilotEmblemName(pilotSetupEmblem);
}
function updatePilotCounter(input, counter) {
  const u = pilotNameUnits(cleanPilotName(input.value));
  counter.textContent = tx('pilot.count', { n: (u / 2).toString() });
  const over = u > PILOT_NAME_MAX_UNITS;
  counter.classList.toggle('over', over);
  return over;
}
function validatePilotSetup() {
  const nameIn = document.getElementById('pilotNameInput');
  const mechIn = document.getElementById('pilotMechInput');
  const overA = updatePilotCounter(nameIn, document.getElementById('pilotNameCount'));
  const overB = updatePilotCounter(mechIn, document.getElementById('pilotMechCount'));
  const msg = document.getElementById('pilotSetupMsg');
  if (msg) msg.textContent = (overA || overB) ? tx('pilot.too_long') : '';
  const ok = isValidPilotName(nameIn.value) && isValidPilotName(mechIn.value);
  document.getElementById('pilotSetupOkBtn').disabled = !ok;
  return ok;
}

document.addEventListener('DOMContentLoaded', () => {
  const ov = document.getElementById('pilotSetupOverlay');
  if (!ov) return;
  ['pilotNameInput', 'pilotMechInput'].forEach((id) => {
    const el = document.getElementById(id);
    el.addEventListener('input', validatePilotSetup);
    el.addEventListener('compositionend', validatePilotSetup);
    // 入力欄から離れたら（キーボードが閉じたら）ページのずれを戻す。次の入力欄へ移ったときはそのまま
    el.addEventListener('blur', () => setTimeout(() => { if (!isTextInputFocused()) resetPageScroll(); }, 0));
  });
  // 画面の見える範囲が変わったとき（キーボードの開閉・回転）も、入力中でなければずれを戻す
  if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { if (!isTextInputFocused()) resetPageScroll(); });
  window.addEventListener('scroll', () => { if (!isTextInputFocused() && (window.scrollY !== 0 || window.scrollX !== 0)) window.scrollTo(0, 0); });
  document.getElementById('pilotEmblemGrid').addEventListener('click', (e) => {
    if (e.target.closest('#pilotEmblemMakeBtn')) {
      openEmblemEditor(isCustomEmblem(pilotSetupEmblem) ? pilotSetupEmblem : loadCustomEmblem() || pilotSetupEmblem, (code) => { pilotSetupEmblem = code; renderPilotSetupEmblems(); });
      return;
    }
    const b = e.target.closest('[data-emblem], [data-custom]');
    if (!b) return;
    pilotSetupEmblem = b.dataset.custom || Number(b.dataset.emblem) || 0;
    renderPilotSetupEmblems();
  });
  document.getElementById('pilotSetupOkBtn').addEventListener('click', () => {
    if (!validatePilotSetup()) return;
    savePilotProfile({
      pilot: cleanPilotName(document.getElementById('pilotNameInput').value),
      mech: cleanPilotName(document.getElementById('pilotMechInput').value),
      emblem: pilotSetupEmblem
    });
    closePilotSetup();
  });
  const editBtn = document.getElementById('menuPilotSetupBtn');
  if (editBtn) editBtn.addEventListener('click', openPilotSetup);
  renderPilotBadge();
  // 初回（未登録）は、メインメニューの表示と同時に登録ウィンドウを出す
  if (!pilotProfile) openPilotSetup();
});

// ---------------------------------------------------------------- インゲームの常時表示
function renderPilotBadge() {
  const badge = document.getElementById('pilotBadge');
  if (!badge) return;
  const p = pilotProfile;
  if (!p) { badge.innerHTML = ''; return; }
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  badge.innerHTML = pilotEmblemSvg(p.emblem, 'pilot-badge-emblem') +
    `<div class="pilot-badge-text"><div class="pilot-badge-pilot">${esc(pilotDisplayName(p.pilot, 'pilot'))}</div><div class="pilot-badge-mech">${esc(pilotDisplayName(p.mech, 'mech'))}</div></div>`;
}
// 毎フレーム呼ぶ。playing: 試合中か、landscape: 横画面か、hand: 操作している手（'LEFT'／'RIGHT'）
let pilotBadgeState = '';
function syncPilotBadge(playing, landscape, hand) {
  const badge = document.getElementById('pilotBadge');
  if (!badge) return;
  const show = Boolean(playing && pilotProfile);
  // 縦画面: 下部の左右中央（画面下部のバージョン表記の上辺が下限。エンブレムは名前の上）。横画面: 下部の、操作している指と反対側
  const side = landscape ? (hand === 'LEFT' ? 'right' : 'left') : 'left';
  const key = `${show}|${landscape}|${side}`;
  if (key === pilotBadgeState) return;
  pilotBadgeState = key;
  badge.classList.toggle('hidden', !show);
  const dock = document.getElementById('pilotBadgeDock');
  if (dock && badge.parentNode !== dock) dock.insertBefore(badge, dock.firstChild);
  badge.classList.toggle('side-right', side === 'right');
  if (dock) {
    dock.classList.toggle('side-right', side === 'right');
    dock.classList.toggle('portrait', !landscape);
  }
}
