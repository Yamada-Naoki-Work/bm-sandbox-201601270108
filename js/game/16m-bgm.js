// ============================================================================
// 16m-bgm.js
// BGM: タイトル画面・メインメニューと、試合のあいだ、曲を繰り返し鳴らす（2026-12-27 ユーザーの指示でタイトルにも）
//   - 曲は assets/bgm/（MP3。作り方は assets/bgm/README.md）。最初に画面に触れたときに読み込む。同じ曲のマップへ移っても読み直さない
//   - 継ぎ目: ファイルは「1周ぶん＋余韻」。余韻が鳴っている上に、ちょうど loop 秒後から次の1周を重ねる
//   - 「BGM: ON/OFF」は SE とは別（端末に保存）。結果・ビューワーではフェードアウト。メニューから試合へ移ると、いちど消えて試合用の始まりから
//   - 画面に1度も触れていないあいだは、ブラウザの決まりで音を出せない。注意やスタジオ名で触れればタイトルから、触れなければタイトルのタップで鳴り始める
//   - 読み込めない環境（file:// で開いた単一HTML版など）では、鳴らないだけで何も起きない（ボタンに「読込失敗」と出る）
// 主な定義: BGM_TRACKS, bgm, updateBgm, setBgmEnabled
// ============================================================================
'use strict';

// 曲。AREA_BGM に無いマップは main を流す（新しく足したマップも自動で main）。専用の曲を作ったら AREA_BGM に { マップ: 曲 } を足す
// loop: 次の1周を重ねるまでの秒。from: 2周目からは、曲のこの秒から始める（既定 0）。start・title: 試合・タイトルの始まり（秒）
const BGM_BAR = 1.64284;                       // main の1小節（146 BPM）
const BGM_TRACKS = {
  main: { file: 'depths.mp3', loop: 177.67 - (0.17 + 4 * BGM_BAR), from: 0.17 + 4 * BGM_BAR, start: 0.17 + 4 * BGM_BAR, title: 0.8, gain: 0.95 },   // 「深き淵より」。108小節。最後の一打に、5小節目（合唱の入り）を重ねて続ける
  tokyo: { file: 'tokyo.mp3', loop: 32 * 4 * 60 / 92, gain: 0.55, start: 2 * 4 * 60 / 92 }   // 32小節、4/4、92。start: 試合の始まりは3小節目から（約5秒で旋律に入る）
};
const AREA_BGM = {};
function getBgmKey() { return AREA_BGM[currentAreaKey] || 'main'; }
const BGM_STORE = 'bm.bgm.v1';
const BGM_FADE_IN = 1.2, BGM_FADE_OUT = 0.5;   // 秒
const BGM_RETRY_MS = 6000;                     // 読み込みに失敗したとき、次に試すまで（ミリ秒）
const BGM_AHEAD = 1.0;                         // 次の1周を何秒前に予約するか

const bgm = { enabled: true, scene: null, key: null, buffer: null, loading: false, failed: null, out: null, sources: [], nextAt: 0, passes: 0, retryAt: 0, label: '' };
try { bgm.enabled = localStorage.getItem(BGM_STORE) !== 'off'; } catch (_) { /* 保存できない環境 */ }

function bgmUrl(file) {
  const up = document.getElementById('bm-game-bundle') ? '../' : '';   // dist/ の単一HTML版は、1つ上のフォルダの assets/ を読む
  return `${up}assets/bgm/${file}`;
}

async function loadBgm(key, ac) {
  bgm.key = key; bgm.buffer = null; bgm.loading = true; bgm.failed = null;
  try {
    const res = await fetch(bgmUrl(BGM_TRACKS[key].file));
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.arrayBuffer();
    const buf = await new Promise((ok, ng) => { const p = ac.decodeAudioData(data, ok, ng); if (p && p.then) p.then(ok, ng); });
    if (bgm.key === key) bgm.buffer = buf;
  } catch (_) {
    if (bgm.key === key) { bgm.failed = key; bgm.retryAt = performance.now() + BGM_RETRY_MS; }   // 電波が悪いときなど。少し待って読み直す
  }
  if (bgm.key === key) bgm.loading = false;
}

function stopBgm(ac) {
  if (!bgm.out) return;
  const g = bgm.out, t = ac.currentTime;
  g.gain.cancelScheduledValues(t);
  g.gain.setTargetAtTime(0, t, BGM_FADE_OUT / 4);
  for (const s of bgm.sources) { try { s.stop(t + BGM_FADE_OUT); } catch (_) { /* 終わっている */ } }
  bgm.out = null; bgm.sources = [];
}

function scheduleBgmPass(ac, at, offset = 0) {
  const s = ac.createBufferSource();
  const g = ac.createGain();   // 曲の途中から始めても、ぷつっと鳴らないように、ごく短く立ち上げる
  g.gain.setValueAtTime(offset ? 0 : 1, at); g.gain.linearRampToValueAtTime(1, at + 0.04);
  s.buffer = bgm.buffer; s.connect(g); g.connect(bgm.out); s.start(at, offset);
  s.addEventListener('ended', () => { s.disconnect(); g.disconnect(); bgm.sources = bgm.sources.filter((x) => x !== s); });
  bgm.sources.push(s); bgm.passes++;
  const T = BGM_TRACKS[bgm.key];
  bgm.nextAt = at + (T.from || 0) + T.loop - offset;
}

// いま曲を流す場面: 'TITLE'（タイトルとメインメニュー）／'BATTLE'（試合・リプレイの再生）／null（流さない）
const BGM_INTRO_SILENT = ['idle', 'black', 'notice', 'notice-out', 'studio', 'studio-out'];   // 起動画面のうち、タイトルより前（22-intro.js）
function getBgmScene() {
  if (modelViewer.open || hudEditor.open || document.hidden) return null;
  if (titleReplay.on || gameModeState.screen === 'MENU') return BGM_INTRO_SILENT.includes(introState.stage) ? null : 'TITLE';
  return gameModeState.screen === 'PLAYING' ? 'BATTLE' : null;
}

// 画面の更新ごとに1回（stepFrame の先頭）
function updateBgm() {
  refreshBgmLabel();
  const ac = MechAudio.getContext();   // 画面に触れて音が使えるようになるまでは null
  if (!ac) return;
  const key = getBgmKey(), track = BGM_TRACKS[key];
  if (bgm.out && bgm.key !== key) stopBgm(ac);
  if (!bgm.enabled) { stopBgm(ac); return; }
  if (bgm.key !== key || (bgm.failed && !bgm.loading && performance.now() > bgm.retryAt)) loadBgm(key, ac);   // メニューにいるうちに読み始める
  const scene = getBgmScene();
  if (bgm.out && scene && bgm.scene !== scene) stopBgm(ac);       // メニュー → 試合
  if (!scene) { if (!document.hidden) stopBgm(ac); return; }       // 画面を離れているあいだは止まるだけで、続きから
  if (!bgm.buffer) return;
  if (!bgm.out) {
    bgm.out = ac.createGain();
    bgm.out.gain.setValueAtTime(0, ac.currentTime);
    bgm.out.gain.linearRampToValueAtTime(track.gain, ac.currentTime + BGM_FADE_IN);
    bgm.out.connect(getBgmBus(ac));   // 声のあいだだけ下がる（16n-voice.js）
    bgm.passes = 0; bgm.scene = scene;
    scheduleBgmPass(ac, ac.currentTime + 0.05, (scene === 'TITLE' ? track.title : track.start) || 0);
  } else if (ac.currentTime > bgm.nextAt - BGM_AHEAD) {
    scheduleBgmPass(ac, Math.max(bgm.nextAt, ac.currentTime), track.from || 0);
  }
}

const bgmToggleBtn = document.getElementById('bgmToggleBtn');
// ボタンに今の状態を出す（鳴らない理由が分かるように）: OFF／読込中／読込失敗／ON
function refreshBgmLabel() {
  if (!bgmToggleBtn) return;
  const label = !bgm.enabled ? tx('btn.bgm_off')
    : bgm.failed ? tx('btn.bgm_fail') : bgm.loading ? tx('btn.bgm_load') : tx('btn.bgm_on');
  if (label === bgm.label) return;
  bgm.label = label; bgmToggleBtn.textContent = label;
  bgmToggleBtn.style.opacity = bgm.enabled ? '' : '0.55';
}
function setBgmEnabled(on) {
  bgm.enabled = Boolean(on);
  try { localStorage.setItem(BGM_STORE, on ? 'on' : 'off'); } catch (_) { /* 保存できない環境 */ }
  refreshBgmLabel();
}
if (bgmToggleBtn) {
  setBgmEnabled(bgm.enabled);
  bgmToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    setBgmEnabled(!bgm.enabled);
  });
}
