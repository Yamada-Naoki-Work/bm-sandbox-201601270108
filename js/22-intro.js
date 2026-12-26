// ============================================================================
// 22-intro.js
// 起動画面: 黒い画面（0.5秒）→ 注意（#bootNotice）→ スタジオ名（#studioScreen）→ タイトル（#titleScreen）→ メインメニュー。起動したときだけ（メニューへ戻るときは出さない）
//  - 黒い画面: 何も出さず真っ黒（#000000）。タップは受け付けない
//  - 注意: 0.3秒で表示 → 表示しきってからタップか 3秒で 0.3秒かけて消え、スタジオ名へ
//  - スタジオ名: 真っ黒の中央に「STUDIO APOPTOSIS」。黒から 0.6秒で浮かび、2秒出して、0.6秒で黒へ消えてタイトルへ。表示しきってからはタップで飛ばせる（2026-12-26 ユーザーの指示）
//  - タイトル: 背景はメインメニューと同じ（試合のリプレイか、市街地の画像。js/game/01f-title-replay.js）。その上に薄い黒と極細の格子（style.css の .title-screen::before）、ロゴの画像（assets/ui/title-logo.webp）。
//    body.title-front のあいだは、背景とタイトルのほかを隠す（メニューの板は、タイトルが消えるのと一緒に浮かぶ）。フェードで表示、「TAP TO START」がゆっくり点滅、下端にコピーライト（intro.copyright）とバージョン表記（インゲームと同じ位置）。タップで消えてメインメニュー
//  - メインメニューとゲーム本体の読み込みは裏で進む（NOW LOADING はメニューに出たまま）
//  - テストは window.BM_SKIP_INTRO = true で飛ばす（tests/smoke.js の openPage）
// 主な定義: introState, startIntro, skipIntro
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は index.html の <script>）。
// ============================================================================
'use strict';

const INTRO_BLACK_HOLD = 0.5;    // 起動直後の黒い画面（秒）。画面に黒が出た時刻（index.html の BM_BOOT_AT）から数える
const INTRO_NOTICE_FADE = 0.3;   // 注意の表示・消える時間（秒）。css の .boot-notice と同じ
const INTRO_NOTICE_HOLD = 3.0;   // 注意を出しておく時間（秒、表示しきってから）
const INTRO_STUDIO_FADE = 0.6;   // スタジオ名の表示・消える時間（秒）。css の .studio-screen と同じ
const INTRO_STUDIO_HOLD = 2.0;   // スタジオ名を出しておく時間（秒、表示しきってから）
const INTRO_TITLE_FADE = 0.6;    // タイトルの表示・消える時間（秒）。css の .title-screen と同じ

const introState = { stage: 'idle', timer: 0, startedAt: 0, readyAt: 0 };
// 表示しきるまで（フェードの途中）はタップを受け付けない。連打すると、出かけの画面がすぐ消えて
// もう一度アニメーションしたように見えるため（readyAt: その画面のタップを受け付け始める時刻、Date.now）   // startedAt: 注意を出し始めた時刻（Date.now、テスト用）

function introEl(id) { return document.getElementById(id); }

function introShow(el) {
  el.classList.remove('gone');
  void el.offsetWidth;   // 表示の切り替えを確定させてからフェードを始める
  el.classList.add('shown');
}

// フェードで消して、消えきったら画面から外す（消えているあいだもタップは受け止め、下の画面へ通さない）
function introHide(el, sec, done) {
  el.classList.remove('shown');
  setTimeout(() => { el.classList.add('gone'); if (done) done(); }, sec * 1000);
}

function introTapReady() { return Date.now() >= introState.readyAt; }

function introToStudio(ev) {
  if (introState.stage !== 'notice') return;
  if (ev && !introTapReady()) return;   // タップは表示しきってから（3秒の自動はそのまま）
  introState.stage = 'notice-out';
  clearTimeout(introState.timer);
  introHide(introEl('bootNotice'), INTRO_NOTICE_FADE, () => {
    introState.stage = 'studio';
    introState.readyAt = Date.now() + INTRO_STUDIO_FADE * 1000;
    introEl('introBackdrop').classList.add('boot-black');   // スタジオ名の背景は黒一色（#000000）
    introShow(introEl('studioScreen'));
    introState.timer = setTimeout(introToTitle, (INTRO_STUDIO_FADE + INTRO_STUDIO_HOLD) * 1000);
  });
}

function introToTitle(ev) {
  if (introState.stage !== 'studio') return;
  if (ev && !introTapReady()) return;
  introState.stage = 'studio-out';
  clearTimeout(introState.timer);
  introHide(introEl('studioScreen'), INTRO_STUDIO_FADE, () => {
    const footer = introEl('buildVersionFooter');
    introEl('titleVersion').textContent = footer ? footer.textContent : '';
    introState.stage = 'title';
    introState.readyAt = Date.now() + INTRO_TITLE_FADE * 1000;
    document.body.classList.add('title-front');
    introEl('introBackdrop').classList.add('fading');   // 黒が引いて、背景が見えてくる
    introShow(introEl('titleScreen'));
  });
}

function introToMenu() {
  if (introState.stage !== 'title' || !introTapReady()) return;
  introState.stage = 'title-out';
  document.body.classList.remove('title-front');
  introHide(introEl('titleScreen'), INTRO_TITLE_FADE, () => { introEl('introBackdrop').classList.add('gone'); introState.stage = 'done'; });
}

function introShowNotice() {
  if (introState.stage !== 'black') return;
  introState.stage = 'notice';
  introState.startedAt = Date.now();
  introState.readyAt = introState.startedAt + INTRO_NOTICE_FADE * 1000;
  introEl('introBackdrop').classList.remove('boot-black');
  introShow(introEl('bootNotice'));
  introState.timer = setTimeout(introToStudio, (INTRO_NOTICE_FADE + INTRO_NOTICE_HOLD) * 1000);
}

function startIntro() {
  const notice = introEl('bootNotice'), title = introEl('titleScreen');
  if (!notice || !title) return;
  notice.addEventListener('click', introToStudio);
  introEl('studioScreen').addEventListener('click', introToTitle);
  title.addEventListener('click', introToMenu);
  introState.stage = 'black';
  const passed = Math.max(0, Date.now() - (window.BM_BOOT_AT || Date.now()));   // 読み込みで既に黒かった分は引く
  introState.timer = setTimeout(introShowNotice, Math.max(0, INTRO_BLACK_HOLD * 1000 - passed));
}

// すぐにメインメニューを出す（テスト用）
function skipIntro() {
  clearTimeout(introState.timer);
  for (const id of ['introBackdrop', 'bootNotice', 'studioScreen', 'titleScreen']) {
    const el = introEl(id);
    if (el) { el.classList.remove('shown'); el.classList.add('gone'); }
  }
  document.body.classList.remove('title-front');
  introState.stage = 'done';
}

if (window.BM_SKIP_INTRO) skipIntro();
else startIntro();
