// ============================================================================
// 16q-comms-ring.js
// 通話の着信音: セリフが出る直前に鳴る、ごく短い電子音。話者のカテゴリ（idol・enemy・friend）で音が違う
//   - 鳴り終わってから文字と声が出る（showComms が、返り値の秒数だけ待つ）
//   - 「SE: OFF」や、音がまだ使えないときは鳴らず、待ちもない
//   - 高い2音の上がり（ロックオン）、880→660Hz の矩形波（アーマー警告）と紛れない形にしてある
// 主な定義: COMMS_RINGS, COMMS_RING_LEAD, playCommsRing, scheduleCommsRing
// ============================================================================
'use strict';

const COMMS_RING_LEAD = 0.15;   // 鳴り始めから文字が出るまで（秒）
const COMMS_RING_GAIN = 0.55;
// notes: [始まり（秒）, 長さ（秒）, 高さ（Hz）, 終わりの高さ（Hz）]、over: 重ねる倍音 [倍率, 大きさ]、band: 通す帯域 [Hz, Q]、buzz: ざらつき（1秒の断続の回数）
const COMMS_RINGS = {
  // I.D.O.L.: 澄んだ鈴のような3音が駆け上がる
  idol:   { type: 'sine',     v: 0.26, notes: [[0, 0.045, 2093, 2093], [0.036, 0.045, 2637, 2637], [0.072, 0.065, 3136, 3136]], over: [2.01, 0.25] },
  // 敵: 割り込まれたような、ざらついた低い音が落ちる
  enemy:  { type: 'sawtooth', v: 0.62, notes: [[0, 0.135, 760, 300]], over: [1.06, 0.9], band: [1300, 0.7], buzz: 52 },
  // 味方・司令部: 無線機のような、同じ高さの2回
  friend: { type: 'triangle', v: 0.58, notes: [[0, 0.042, 1180, 1180], [0.075, 0.05, 1180, 1180]], over: [3, 0.18], band: [1500, 0.6] }
};

// ac の時刻 t0 から out へ鳴らす（テストでは OfflineAudioContext に書き出す）
function scheduleCommsRing(ac, out, cat, t0) {
  const R = COMMS_RINGS[cat] || COMMS_RINGS.friend;
  const bus = ac.createGain(); bus.gain.value = COMMS_RING_GAIN * R.v;
  let last = null;
  if (R.band) {
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = R.band[0]; f.Q.value = R.band[1];
    bus.connect(f); f.connect(out);
  } else bus.connect(out);
  for (const [at, len, f0, f1] of R.notes) {
    const a = t0 + at, end = a + len, env = ac.createGain();
    env.gain.setValueAtTime(0, a);
    env.gain.linearRampToValueAtTime(1, a + 0.003);
    env.gain.setValueAtTime(1, a + len * 0.55);
    env.gain.linearRampToValueAtTime(0, end);
    let into = env;
    if (R.buzz) {   // 矩形波で音を細かく切る
      const cut = ac.createGain(), lfo = ac.createOscillator(), depth = ac.createGain();
      cut.gain.value = 0.55; depth.gain.value = 0.45; lfo.type = 'square'; lfo.frequency.value = R.buzz;
      lfo.connect(depth); depth.connect(cut.gain); cut.connect(env); lfo.start(a); lfo.stop(end);
      into = cut;
    }
    env.connect(bus);
    for (const [mul, v] of [[1, 1], R.over]) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = R.type; g.gain.value = v;
      o.frequency.setValueAtTime(f0 * mul, a);
      o.frequency.exponentialRampToValueAtTime(f1 * mul, end);
      o.connect(g); g.connect(into); o.start(a); o.stop(end); last = o;
    }
  }
  last.addEventListener('ended', () => setTimeout(() => bus.disconnect(), 50));
}

// 返り値: 文字と声を待たせる秒数（鳴らさないときは 0）
function playCommsRing(cat) {
  const ac = MechAudio.getContext();
  if (!ac || ac.state !== 'running' || !MechAudio.isEnabled() || document.hidden) return 0;
  try { scheduleCommsRing(ac, getSoundOut(ac), cat, ac.currentTime + 0.005); } catch (_) { return 0; }
  return COMMS_RING_LEAD;
}
