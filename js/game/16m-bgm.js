// ============================================================================
// 16m-bgm.js
// BGM: マップごとの曲を、試合のあいだ繰り返し鳴らす
//   - 曲は assets/bgm/（MP3。作り方は assets/bgm/README.md）。そのマップを選んだときに初めて読み込む
//   - 継ぎ目: ファイルは「1周ぶん＋余韻」。余韻が鳴っている上に、ちょうど loop 秒後から次の1周を重ねる
//   - 「BGM: ON/OFF」は SE とは別（端末に保存）。メニュー・結果・ビューワーではフェードアウトし、次の試合は頭から
//   - 読み込めない環境（file:// で開いた単一HTML版など）では、鳴らないだけで何も起きない
// 主な定義: BGM_TRACKS, bgm, updateBgm, setBgmEnabled
// ============================================================================
'use strict';

const BGM_TRACKS = {
  TOKYO_CITY: { file: 'tokyo.mp3', loop: 32 * 4 * 60 / 92, gain: 0.40 }   // 32小節、4/4、92
};
const BGM_STORE = 'bm.bgm.v1';
const BGM_FADE_IN = 1.2, BGM_FADE_OUT = 0.5;   // 秒
const BGM_AHEAD = 1.0;                         // 次の1周を何秒前に予約するか

const bgm = { enabled: true, key: null, buffer: null, loading: false, failed: null, out: null, sources: [], nextAt: 0, passes: 0 };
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
    if (bgm.key === key) bgm.failed = key;   // 同じ曲を何度も読みに行かない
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

function scheduleBgmPass(ac, at) {
  const s = ac.createBufferSource();
  s.buffer = bgm.buffer; s.connect(bgm.out); s.start(at);
  s.addEventListener('ended', () => { s.disconnect(); bgm.sources = bgm.sources.filter((x) => x !== s); });
  bgm.sources.push(s); bgm.passes++;
  bgm.nextAt = at + BGM_TRACKS[bgm.key].loop;
}

// 画面の更新ごとに1回（stepFrame の先頭）
function updateBgm() {
  const ac = MechAudio.getContext();   // 画面に触れて音が使えるようになるまでは null
  if (!ac) return;
  const track = BGM_TRACKS[currentAreaKey];
  if (bgm.out && (!track || bgm.key !== currentAreaKey)) stopBgm(ac);
  if (!track) { bgm.key = null; bgm.buffer = null; return; }   // 曲の無いマップではメモリを空ける
  if (!bgm.enabled) { stopBgm(ac); return; }
  if (bgm.key !== currentAreaKey) loadBgm(currentAreaKey, ac);   // メニューで選んだ時点で読み始める
  const live = gameModeState.screen === 'PLAYING' && !modelViewer.open && !hudEditor.open && !document.hidden;
  if (!live) { if (!document.hidden) stopBgm(ac); return; }       // 画面を離れているあいだは止まるだけで、続きから
  if (!bgm.buffer) return;
  if (!bgm.out) {
    bgm.out = ac.createGain();
    bgm.out.gain.setValueAtTime(0, ac.currentTime);
    bgm.out.gain.linearRampToValueAtTime(track.gain, ac.currentTime + BGM_FADE_IN);
    bgm.out.connect(ac.destination);
    bgm.passes = 0;
    scheduleBgmPass(ac, ac.currentTime + 0.05);
  } else if (ac.currentTime > bgm.nextAt - BGM_AHEAD) {
    scheduleBgmPass(ac, Math.max(bgm.nextAt, ac.currentTime));
  }
}

const bgmToggleBtn = document.getElementById('bgmToggleBtn');
function setBgmEnabled(on) {
  bgm.enabled = Boolean(on);
  try { localStorage.setItem(BGM_STORE, on ? 'on' : 'off'); } catch (_) { /* 保存できない環境 */ }
  if (bgmToggleBtn) { bgmToggleBtn.textContent = on ? tx('btn.bgm_on') : tx('btn.bgm_off'); bgmToggleBtn.style.opacity = on ? '' : '0.55'; }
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
