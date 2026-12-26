// ============================================================================
// 16n-voice.js
// ボイス: 通話の文字（showComms）が出ると同時に、その台詞の声を鳴らす
//   - 声は assets/voice/ の1つの MP3 に全部の台詞を並べたもの。位置と長さは VOICE_CLIPS（tools/voice/pack.py が書き換える）
//   - 数字や方向が入れ替わる台詞は、声の無いまま文字だけ。「背後から被弾」だけは、数字を省いた声を付ける
//   - 次の通話が出たら、前の声は途中で止める。声のあいだは BGM を少し下げる
//   - 「ボイス: ON/OFF」は SE・BGM とは別（端末に保存）。読込中・読込失敗もボタンに出す。ON にすると1本だけ試しに鳴る
// 主な定義: VOICE_CLIPS, voice, playVoice, stopVoice, updateVoice, getBgmBus, getSeBus
// ============================================================================
'use strict';

const VOICE_FILE = 'shion.mp3';
// @voice-clips-begin（自動生成。手で直さない）
const VOICE_REV = 'd3dc8c69';
const VOICE_CLIPS = {
  'call.idol_ally_1': [0.1, 1.996],
  'call.idol_ally_2': [2.346, 2.331],
  'call.idol_ally_3': [4.927, 4.476],
  'call.idol_back_1': [9.653, 2.5],
  'call.idol_back_2': [12.403, 2.531],
  'call.idol_back_3': [15.185, 3.113],
  'call.idol_boost_out_1': [18.547, 3.933],
  'call.idol_boost_out_2': [22.731, 3.551],
  'call.idol_boost_out_3': [26.532, 3.631],
  'call.idol_down_1': [30.413, 3.736],
  'call.idol_down_2': [34.399, 3.131],
  'call.idol_down_3': [37.78, 3.237],
  'call.idol_kill_1': [41.267, 1.551],
  'call.idol_kill_2': [43.068, 1.99],
  'call.idol_kill_3': [45.308, 1.732],
  'call.idol_regen_1': [47.29, 2.196],
  'call.idol_regen_2': [49.735, 2.692],
  'call.idol_regen_3': [52.678, 3.789],
  'call.idol_shield_out_1': [56.717, 3.821],
  'call.idol_shield_out_2': [60.788, 4.349],
  'call.idol_shield_out_3': [65.387, 3.164],
  'call.idol_start_1': [68.802, 3.664],
  'call.idol_start_2': [72.716, 3.736],
  'call.idol_start_3': [76.702, 4.218]
};
// @voice-clips-end
const VOICE_STORE = 'bm.voice.v1';
const VOICE_GAIN = 1.4;
const VOICE_BGM_DUCK = 0.5;         // 声のあいだの BGM の大きさ
const VOICE_SE_DUCK = 0.7;          // 声のあいだの効果音の大きさ
const VOICE_TEXT_TAIL = 0.4;        // 声が終わってから文字が消えるまで（秒）
const VOICE_RETRY_MS = 6000;
const VOICE_STALL_MS = 20000;       // これだけ待っても読み込めなければ、読み直す
const VOICE_SAMPLE_KEY = 'call.idol_kill_1';   // ボイスを ON にしたときの試し聴き

const voice = { enabled: true, buffer: null, loading: false, failed: false, loadId: 0, retryAt: 0, sample: false, label: '', src: null, gain: null, dur: 0, key: '', bus: null, busCtx: null, se: null, seCtx: null };
try { voice.enabled = localStorage.getItem(VOICE_STORE) !== 'off'; } catch (_) { /* 保存できない環境 */ }

// 読み込みが途中で止まっても（電波の切れ目、スマホの復帰など）、VOICE_STALL_MS で見切りをつけて読み直す。遅れて届いた分も使う
async function loadVoice(ac) {
  const id = ++voice.loadId, again = voice.failed;
  voice.loading = true;
  const giveUp = () => {
    if (voice.loadId !== id || voice.buffer) return;
    voice.loading = false; voice.failed = true; voice.retryAt = performance.now() + VOICE_RETRY_MS;
  };
  const timer = setTimeout(giveUp, VOICE_STALL_MS);
  try {
    const up = document.getElementById('bm-game-bundle') ? '../' : '';   // dist/ の単一HTML版
    const res = await fetch(`${up}assets/voice/${VOICE_FILE}?v=${VOICE_REV}`, again ? { cache: 'reload' } : undefined);   // 端末に残った壊れたファイルを使い続けない
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.arrayBuffer();
    const buf = await new Promise((ok, ng) => { const p = ac.decodeAudioData(data, ok, ng); if (p && p.then) p.then(ok, ng); });
    voice.buffer = buf; voice.failed = false; voice.loading = false;
  } catch (_) { giveUp(); }
  clearTimeout(timer);
}

// BGM の出口。声のあいだだけ下げる
function getBgmBus(ac) {
  if (voice.busCtx !== ac) { voice.busCtx = ac; voice.bus = ac.createGain(); voice.bus.connect(getSoundOut(ac)); }
  return voice.bus;
}

// 効果音の出口。声のあいだは少し下げて、言葉を聞き取れるようにする
function getSeBus(ac) {
  if (voice.seCtx !== ac) { voice.seCtx = ac; voice.se = ac.createGain(); voice.se.connect(getSoundOut(ac)); }
  return voice.se;
}

function stopVoice() {
  const { src, gain } = voice;
  voice.src = null; voice.dur = 0; voice.key = ''; voice.sample = false;
  if (!src) return;
  const t = src.context.currentTime;
  gain.gain.cancelScheduledValues(t);
  gain.gain.setTargetAtTime(0, t, 0.012);
  try { src.stop(t + 0.06); } catch (_) { /* 終わっている */ }
  if (voice.bus) voice.bus.gain.setTargetAtTime(1, t, 0.15);
  if (voice.se) voice.se.gain.setTargetAtTime(1, t, 0.10);
}

// 通話の文字が出るたびに呼ぶ（16-app-ui.js の showComms）。声の無い台詞なら、前の声を止めるだけ。delay: 着信音を待つ秒数
function playVoice(key, delay = 0) {
  stopVoice();
  const clip = VOICE_CLIPS[key], ac = MechAudio.getContext();
  if (!clip || !ac || titleReplay.on || !voice.enabled || !voice.buffer || document.hidden) return;
  const src = ac.createBufferSource(), gain = ac.createGain();
  src.buffer = voice.buffer; gain.gain.value = VOICE_GAIN;
  src.connect(gain); gain.connect(getSoundOut(ac));
  src.addEventListener('ended', () => { src.disconnect(); gain.disconnect(); if (voice.src === src) stopVoice(); });
  src.start(ac.currentTime + delay, clip[0], clip[1]);
  Object.assign(voice, { src, gain, dur: clip[1], key });
  getBgmBus(ac).gain.setTargetAtTime(VOICE_BGM_DUCK, ac.currentTime, 0.05);
  if (voice.se) voice.se.gain.setTargetAtTime(VOICE_SE_DUCK, ac.currentTime, 0.04);
}

// 画面の更新ごとに1回（stepFrame の先頭）
function updateVoice() {
  if (voice.src && !voice.sample && (gameModeState.screen !== 'PLAYING' || modelViewer.open || hudEditor.open || document.hidden)) stopVoice();
  const ac = MechAudio.getContext();
  if (ac && voice.enabled && !voice.buffer && !voice.loading && performance.now() > voice.retryAt) loadVoice(ac);
  syncVoiceLabel();
}

const voiceToggleBtn = document.getElementById('voiceToggleBtn');
function setVoiceEnabled(on) {
  voice.enabled = Boolean(on);
  if (!on) stopVoice();
  try { localStorage.setItem(VOICE_STORE, on ? 'on' : 'off'); } catch (_) { /* 保存できない環境 */ }
  syncVoiceLabel();
}
function syncVoiceLabel() {
  if (!voiceToggleBtn) return;
  const label = !voice.enabled ? tx('btn.voice_off') : voice.buffer ? tx('btn.voice_on')
    : voice.failed ? tx('btn.voice_fail') : voice.loading ? tx('btn.voice_load') : tx('btn.voice_on');
  if (voice.label === label) return;
  voice.label = label; voiceToggleBtn.textContent = label;
  voiceToggleBtn.style.opacity = voice.enabled ? '' : '0.55';
}
if (voiceToggleBtn) {
  setVoiceEnabled(voice.enabled);
  voiceToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    MechAudio.unlock();
    MechAudio.playUiClick();
    setVoiceEnabled(!voice.enabled);
    if (!voice.enabled) return;
    voice.retryAt = 0;   // 失敗していたら、すぐ読み直す
    playVoice(VOICE_SAMPLE_KEY);
    voice.sample = Boolean(voice.src);
  });
}
