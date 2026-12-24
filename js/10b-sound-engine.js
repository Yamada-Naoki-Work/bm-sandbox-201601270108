// ============================================================================
// 10b-sound-engine.js
// 機体の動きの音と環境音の合成（WebAudio。音声ファイルは使わない）
//   - 1回だけ鳴る音: engine.play(名前, { k: 強さ, pan: -1〜1, dist: m, delay: 秒 })  … SOUND_RECIPES
//   - 鳴り続ける音:   engine.loops.<名前>.set(強さ, 高さ)                               … createSoundLoops
//   いつ鳴らすかは js/game/16k-mech-sounds.js。ここはゲームの状態を読まない（OfflineAudioContext でも鳴らせる）
//   - 方向性: 計算機を通さない機体なので、電子音ではなく油圧・空気圧・金属・噴流の音で作る
//   - スマホのスピーカーは低い音がほとんど出ないので、重さは 150〜900Hz の倍音でも感じさせる
// 主な定義: SOUND_MIX, SOUND_RECIPES, SOUND_SPACES, buildSoundEngine
// ============================================================================
'use strict';

const SOUND_MIX = { master: 0.9, mech: 1.0, env: 0.8, rivalMul: 0.8, maxVoices: 56 };
// 場所ごとの響き: len 残響の長さ（秒）、wet 量、lp 残響の明るさ（Hz）、slap 建物からの跳ね返り（秒）
const SOUND_SPACES = {
  HALL: { len: 1.9, wet: 0.24, lp: 2600, slap: [0.045, 0.071] },
  CITY: { len: 1.3, wet: 0.15, lp: 1900, slap: [0.11, 0.19, 0.31] }
};

// v: 道具（n: ノイズ、o: 音程のある音、metal: 金属の響き）、k: 強さ（0〜1.6 くらい）、r: 0〜1 の乱数
//   n({ b:'w'白/'b'低い, ty:フィルター, f:[始め,終わり], q, d:長さ, v:音量, at:遅れ, a:立ち上がり })
const SOUND_RECIPES = {
  // --- 推力 -----------------------------------------------------------------
  thrust(v, k, r) {        // 踏み込みの「ドンッ」: 点火の破裂 → 噴流 → 空気の尾
    v.n({ ty: 'highpass', f: [2600, 1500], q: 0.5, d: 0.035, v: 0.40 * k });
    v.n({ ty: 'bandpass', f: [1500 + 500 * r, 340], q: 0.7, d: 0.24 + 0.1 * k, v: 0.95 * k });
    v.n({ b: 'b', ty: 'lowpass', f: [520, 110], q: 0.8, d: 0.34, v: 0.95 * k });
    v.o({ w: 'triangle', f: [190, 46], d: 0.2, v: 0.42 * k });
    v.n({ ty: 'bandpass', f: [3400, 1300], q: 0.6, d: 0.42, v: 0.15 * k, at: 0.05, a: 0.05 });
  },
  jump(v, k, r) {          // 脚の油圧が伸びきる音を先に、続けて下向きの噴流
    v.o({ w: 'sawtooth', f: [120, 330], d: 0.12, v: 0.10, lp: 1400 });
    v.metal(310 + 40 * r, 0.16, 0.14);
    SOUND_RECIPES.thrust(v, k * 1.05, r);
    v.n({ ty: 'bandpass', f: [700, 1900], q: 0.8, d: 0.5, v: 0.20 * k, at: 0.03, a: 0.08 });
  },
  retro(v, k, r) {         // 逆噴射: 短く詰まった「プシュゥッ」
    v.n({ ty: 'bandpass', f: [2900, 1700], q: 0.9, d: 0.09, v: 0.42 * k });
    v.n({ ty: 'bandpass', f: [900, 520], q: 1.0, d: 0.30, v: 0.46 * k, a: 0.015 });
    v.n({ b: 'b', ty: 'lowpass', f: [420, 200], q: 0.7, d: 0.26, v: 0.5 * k });
    v.metal(520 + 60 * r, 0.09, 0.07);
  },
  catapult(v, k, r) {      // 射出: 錠が外れる金属音 → レールの加速 → 最大の噴流
    v.metal(176, 0.7, 0.34);
    v.n({ ty: 'highpass', f: [1800, 900], q: 0.5, d: 0.07, v: 0.4 });
    v.n({ ty: 'bandpass', f: [300, 2600], q: 1.4, d: 0.6, v: 0.34, a: 0.12 });
    SOUND_RECIPES.thrust(v, 1.35, r);
    v.n({ b: 'b', ty: 'lowpass', f: [700, 90], q: 0.7, d: 1.2, v: 0.7, at: 0.05 });
  },
  overheat(v) {            // 推力切れ: 息切れして蒸気が抜ける
    for (let i = 0; i < 4; i++) v.n({ b: 'b', ty: 'bandpass', f: [420 - i * 60, 180], q: 1.2, d: 0.07, v: 0.7 - i * 0.12, at: i * 0.085 });
    v.n({ ty: 'bandpass', f: [4200, 2300], q: 0.8, d: 1.0, v: 0.20, at: 0.22, a: 0.04 });
  },
  recover(v) {             // 推力の回復: 弁が閉じて圧が戻る
    v.metal(690, 0.07, 0.07);
    v.n({ ty: 'bandpass', f: [600, 1700], q: 2.0, d: 0.28, v: 0.10, a: 0.12 });
  },
  // --- 足まわり ---------------------------------------------------------------
  step(v, k, r) {          // 踏み替え: 足裏の接地と、関節の小さな油圧
    v.o({ w: 'triangle', f: [150 + 20 * r, 55], d: 0.09, v: 0.34 * k });
    v.n({ ty: 'bandpass', f: [620 + 200 * r, 260], q: 0.9, d: 0.07, v: 0.30 * k });
    v.metal(430 + 90 * r, 0.05, 0.045 * k);
    v.n({ ty: 'bandpass', f: [2600, 1900], q: 1.6, d: 0.10, v: 0.035 * k, at: 0.03, a: 0.02 });
  },
  land(v, k, r) {          // 着地: 質量 → 装甲の鳴り → 緩衝の油圧 → 強ければ破片
    v.o({ w: 'triangle', f: [170, 38], d: 0.18 + 0.16 * k, v: 0.75 * k });
    v.n({ b: 'b', ty: 'lowpass', f: [900, 120], q: 0.7, d: 0.22 + 0.2 * k, v: 1.15 * k });
    v.n({ ty: 'bandpass', f: [1300, 380], q: 0.7, d: 0.11, v: 0.50 * k });
    v.metal(228 + 40 * r, 0.22 + 0.25 * k, 0.17 * k, 0.012);
    v.n({ ty: 'bandpass', f: [2300, 900], q: 1.2, d: 0.34, v: 0.13 * k, at: 0.09, a: 0.05 });
    if (k > 0.65) v.debris(6, 0.13, 0.5, 0.12 * k);
  },
  stomp(v, k, r) { SOUND_RECIPES.land(v, 0.55 * k, r); },
  deploy(v) {              // 構えに入る: 油圧が動き出す
    v.o({ w: 'sawtooth', f: [92, 168], d: 0.34, v: 0.10, a: 0.05, lp: 900 });
    v.n({ ty: 'bandpass', f: [1500, 2300], q: 1.8, d: 0.30, v: 0.07, a: 0.08 });
  },
  anchor(v, k, r) {        // アンカー打ち込み: 空気圧の破裂 → 鋼が刺さる → 地面が砕ける
    v.n({ ty: 'highpass', f: [1900, 1100], q: 0.6, d: 0.05, v: 0.50 });
    v.o({ w: 'square', f: [260, 58], d: 0.12, v: 0.24, lp: 1300 });
    v.o({ w: 'triangle', f: [140, 36], d: 0.26, v: 0.60 });
    v.metal(196 + 14 * r, 0.75, 0.32, 0.004);
    v.metal(212 + 14 * r, 0.6, 0.20, 0.035);
    v.debris(8, 0.05, 0.45, 0.14);
  },
  unanchor(v, k, r) {      // アンカーを抜く: 錠が外れ、擦れて戻る
    v.metal(330 + 40 * r, 0.12, 0.16);
    v.n({ ty: 'bandpass', f: [900, 2400], q: 1.6, d: 0.16, v: 0.17, at: 0.02 });
    v.metal(470, 0.10, 0.12, 0.15);
  },
  // --- 壊れる -----------------------------------------------------------------
  crash(v, k, r) {         // 壁への衝突
    v.n({ ty: 'lowpass', f: [2600, 200], q: 0.6, d: 0.32, v: 0.75 * k });
    v.o({ w: 'triangle', f: [150, 34], d: 0.3, v: 0.7 * k });
    v.metal(147 + 20 * r, 0.8, 0.34 * k);
    v.debris(12, 0.08, 0.8, 0.18 * k);
  },
  collapse(v, k, r) {      // 撃破: 動力が落ちる → 装甲がきしむ → 片膝が落ちる（約0.5秒後）
    v.o({ w: 'sawtooth', f: [230, 34], d: 1.25, v: 0.17, lp: 900 });
    v.n({ ty: 'bandpass', f: [2600, 500], q: 1.0, d: 1.3, v: 0.16, a: 0.05 });
    v.creak(0.12, 0.42, 0.16);
    v.o({ w: 'triangle', f: [130, 34], d: 0.34, v: 0.8, at: 0.5 });
    v.n({ b: 'b', ty: 'lowpass', f: [800, 110], q: 0.7, d: 0.4, v: 1.0, at: 0.5 });
    v.metal(181 + 20 * r, 0.8, 0.30, 0.51);
    v.creak(0.95, 0.55, 0.11);
  },
  // --- 環境（遠くで起きること） ---------------------------------------------------
  farBlast(v, k, r) {      // 遠くの砲声
    v.n({ b: 'b', ty: 'lowpass', f: [420, 90], q: 0.8, d: 1.7, v: 1.0, a: 0.03 });
    v.n({ ty: 'bandpass', f: [380, 160], q: 0.8, d: 1.1, v: 0.16, a: 0.04 });
    if (r > 0.5) v.n({ b: 'b', ty: 'lowpass', f: [340, 80], q: 0.8, d: 1.5, v: 0.7, at: 0.5 + r * 0.4, a: 0.04 });
  },
  farGun(v, k, r) {        // 遠くの連射
    const n = 4 + Math.floor(r * 6);
    for (let i = 0; i < n; i++) v.n({ ty: 'bandpass', f: [900, 420], q: 1.1, d: 0.07, v: 0.22 * (0.7 + 0.3 * v.rnd()), at: i * (0.085 + 0.012 * v.rnd()) });
  },
  metalCreak(v, k, r) { v.creak(0, 0.9 + r * 0.7, 0.24); if (r > 0.6) v.metal(240, 0.5, 0.06, 1.1); },
  rubble(v, k, r) { v.debris(9 + Math.floor(r * 8), 0, 1.3, 0.20); v.n({ b: 'b', ty: 'lowpass', f: [500, 160], q: 0.7, d: 0.5, v: 0.28, a: 0.05 }); },
  spark(v, k, r) {         // 切れた電線
    const n = 3 + Math.floor(r * 5);
    for (let i = 0; i < n; i++) v.n({ ty: 'highpass', f: [3200, 2400], q: 1.0, d: 0.025 + 0.03 * v.rnd(), v: 0.17, at: i * 0.07 * (0.4 + v.rnd()) });
    v.o({ w: 'sawtooth', f: [100, 100], d: 0.3, v: 0.06, lp: 1600 });
  },
  siren(v) {               // 街に残ったサイレン（ごく遠く）
    for (let i = 0; i < 3; i++) { v.o({ w: 'triangle', f: [430, 640], d: 1.5, v: 0.10, at: i * 3, a: 0.5, lin: true }); v.o({ w: 'triangle', f: [640, 430], d: 1.5, v: 0.10, at: i * 3 + 1.45, a: 0.1, lin: true }); }
  },
  ventKnock(v, k, r) { v.metal(120 + 60 * r, 0.9, 0.20); v.n({ b: 'b', ty: 'lowpass', f: [300, 120], q: 0.8, d: 0.5, v: 0.4 }); }   // 屋内の配管
};

function buildSoundEngine(ac, dest) {
  // 効果音だけの乱数（ゲームの乱数を消費しない）
  let seed = 0x5EED;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  const sr = ac.sampleRate;
  function makeNoise(sec, low) {
    const buf = ac.createBuffer(1, Math.floor(sr * sec), sr), d = buf.getChannelData(0);
    let y = 0;
    for (let i = 0; i < d.length; i++) { const w = rnd() * 2 - 1; if (low) { y = (y + 0.03 * w) / 1.03; d[i] = y * 5.5; } else d[i] = w; }
    // 継ぎ目を隠す（終わりを始めへ溶かす）
    const n = Math.floor(sr * 0.05); for (let i = 0; i < n; i++) { const a = i / n, j = d.length - n + i; d[j] = d[j] * (1 - a) + d[i] * a; }
    return buf;
  }
  const NOISE = { w: makeNoise(2.3, false), b: makeNoise(3.7, true) };

  const gainNode = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const master = ac.createDynamicsCompressor();   // 音が重なったときの割れ止め
  master.threshold.value = -14; master.knee.value = 10; master.ratio.value = 6; master.attack.value = 0.003; master.release.value = 0.18;
  const out = gainNode(SOUND_MIX.master, dest);
  master.connect(out);
  const mechBus = gainNode(SOUND_MIX.mech, master), envBus = gainNode(SOUND_MIX.env, master);
  const wet = gainNode(0, master), conv = ac.createConvolver(), send = gainNode(1, conv);
  conv.connect(wet);

  let space = null;
  function setSpace(key) {
    const S = SOUND_SPACES[key];
    if (!S || space === key) return;
    space = key;
    const buf = ac.createBuffer(2, Math.floor(sr * S.len), sr), k = 1 - Math.exp(-2 * Math.PI * S.lp / sr);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c); let y = 0;
      for (let i = 0; i < d.length; i++) { const t = i / d.length; y += k * ((rnd() * 2 - 1) - y); d[i] = y * Math.pow(1 - t, 3.2) * Math.min(1, i / (sr * 0.012)); }
      for (const s of S.slap) { const j = Math.floor(sr * (s + c * 0.007)); for (let i = 0; i < 220; i++) d[j + i] += (rnd() * 2 - 1) * 0.9 * (1 - i / 220); }
    }
    conv.buffer = buf;
    wet.gain.value = S.wet;
  }

  // ---- 1回だけ鳴る音 ----
  let voices = 0;
  function toolkit(bus, t0) {
    let end = t0, last = null;
    const env = (g, t, a, d, v, lin) => {
      g.setValueAtTime(0.0001, t); g.linearRampToValueAtTime(v, t + a);
      if (lin) g.linearRampToValueAtTime(0.0001, t + d); else g.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, d));
    };
    const start = (src, t, d, offset) => {
      if (offset === undefined) src.start(t); else src.start(t, offset);
      src.stop(t + d + 0.03); voices++;
      src.addEventListener('ended', () => { voices--; });
      if (t + d >= end) { end = t + d; last = src; }
    };
    const v = {
      rnd,
      n({ b = 'w', ty, f, q = 0.7, d, v: vol, at = 0, a = 0.003 }) {
        const t = t0 + at, src = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = ac.createGain();
        src.buffer = NOISE[b]; src.loop = true;
        fl.type = ty; fl.Q.value = q; fl.frequency.setValueAtTime(f[0], t); fl.frequency.exponentialRampToValueAtTime(f[1], t + d);
        env(g.gain, t, a, d, vol);
        src.connect(fl); fl.connect(g); g.connect(bus);
        start(src, t, d, rnd() * 2);
      },
      o({ w = 'sine', f, d, v: vol, at = 0, a = 0.003, lp = 0, lin = false }) {
        const t = t0 + at, src = ac.createOscillator(), g = ac.createGain();
        src.type = w; src.frequency.setValueAtTime(f[0], t);
        if (lin) src.frequency.linearRampToValueAtTime(f[1], t + d); else src.frequency.exponentialRampToValueAtTime(f[1], t + d);
        env(g.gain, t, a, d, vol, lin);
        if (lp) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; src.connect(fl); fl.connect(g); } else src.connect(g);
        g.connect(bus);
        start(src, t, d);
      },
      // 整数倍でない倍音＝鋼板の響き。高い倍音ほど早く消える
      metal(f, d, vol, at = 0) {
        [[1, 1], [2.32, 0.7], [3.87, 0.45], [5.61, 0.28]].forEach(([m, k], i) => v.o({ f: [f * m * (1 + 0.012 * (rnd() - 0.5)), f * m * 0.995], d: d / (1 + i * 0.55), v: vol * k, at, a: 0.001 }));
      },
      debris(n, at, spread, vol) {
        for (let i = 0; i < n; i++) { const x = rnd(); v.n({ ty: 'bandpass', f: [900 + 2600 * rnd(), 700], q: 3.5, d: 0.03 + 0.05 * rnd(), v: vol * (1 - 0.6 * x) * (0.6 + 1.4 * rnd()), at: at + spread * x }); }
      },
      creak(at, d, vol) {   // きしみ: 低い鋸波を狭い帯域で鳴らし、音程を揺らす
        const t = t0 + at, src = ac.createOscillator(), fl = ac.createBiquadFilter(), g = ac.createGain(), base = 46 + 26 * rnd();
        src.type = 'sawtooth'; fl.type = 'bandpass'; fl.Q.value = 7;
        src.frequency.setValueAtTime(base, t); fl.frequency.setValueAtTime(620, t);
        for (let i = 1; i <= 5; i++) { src.frequency.linearRampToValueAtTime(base * (0.75 + 0.7 * rnd()), t + d * i / 5); fl.frequency.linearRampToValueAtTime(420 + 620 * rnd(), t + d * i / 5); }
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol * 3, t + d * 0.3); g.gain.linearRampToValueAtTime(0.0001, t + d);
        src.connect(fl); fl.connect(g); g.connect(bus);
        start(src, t, d);
      }
    };
    return { v, done: (fn) => { if (last) last.addEventListener('ended', fn); else fn(); } };
  }

  // 返り値: 鳴らしたか
  function play(name, { k = 1, pan = 0, dist = 0, delay = 0, bus = 'mech', gain = 1 } = {}) {
    const recipe = SOUND_RECIPES[name];
    if (!recipe || voices > SOUND_MIX.maxVoices) return false;
    // 遠いほど小さく、こもる
    const near = 14 / (14 + Math.max(0, dist));
    if (near * k * gain < 0.012) return false;
    const g = ac.createGain(); g.gain.value = gain * near;
    let head = g;
    if (dist > 6) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = Math.max(700, 15000 * Math.exp(-dist / 55)); g.connect(fl); head = fl; }
    if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-0.85, Math.min(0.85, pan)); head.connect(p); head = p; }
    head.connect(bus === 'env' ? envBus : mechBus);
    head.connect(send);
    const { v, done } = toolkit(g, ac.currentTime + delay + 0.002);
    recipe(v, k, rnd());
    done(() => { g.disconnect(); head.disconnect(); });
    return true;
  }

  // ---- 鳴り続ける音 ----
  function noiseLoop(b, ty, f, q, to) {
    const src = ac.createBufferSource(), fl = ac.createBiquadFilter(), g = gainNode(0);
    src.buffer = NOISE[b]; src.loop = true; fl.type = ty; fl.frequency.value = f; fl.Q.value = q;
    src.connect(fl); fl.connect(g); g.connect(to); src.start(ac.currentTime, rnd() * 2);
    return { f: fl.frequency, g: g.gain };
  }
  function oscLoop(w, f, lp, to) {
    const src = ac.createOscillator(), fl = ac.createBiquadFilter(), g = gainNode(0);
    src.type = w; src.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = lp;
    src.connect(fl); fl.connect(g); g.connect(to); src.start();
    return { f: src.frequency, g: g.gain, lp: fl.frequency };
  }
  const seen = new Map();   // 同じ値を何度も書かない
  let tauMax = 9;            // 止めるときは、環境音もすぐ消す
  const to = (param, value, tau) => {
    const p = seen.get(param);
    if (p !== undefined && Math.abs(p - value) <= Math.max(1e-4, Math.abs(p) * 0.02)) return;
    seen.set(param, value); param.setTargetAtTime(value, ac.currentTime, Math.min(tau, tauMax));
  };
  function createSoundLoops() {
    const jetMid = noiseLoop('w', 'bandpass', 620, 0.6, mechBus), jetLow = noiseLoop('b', 'lowpass', 260, 0.8, mechBus), jetTone = oscLoop('sawtooth', 74, 420, mechBus);
    const scrapeHi = noiseLoop('w', 'bandpass', 2300, 1.3, mechBus), scrapeLo = noiseLoop('b', 'bandpass', 420, 0.9, mechBus), scrapeTone = oscLoop('sawtooth', 58, 700, mechBus);
    const air = noiseLoop('w', 'bandpass', 700, 0.8, mechBus);
    const servo = oscLoop('sawtooth', 110, 900, mechBus), servoHi = noiseLoop('w', 'bandpass', 1900, 3, mechBus);
    const idleA = oscLoop('sawtooth', 52, 240, mechBus), idleB = noiseLoop('b', 'bandpass', 180, 1.2, mechBus);
    const wind = noiseLoop('b', 'bandpass', 380, 0.5, envBus), whistle = noiseLoop('w', 'bandpass', 820, 9, envBus);
    const city = noiseLoop('b', 'lowpass', 170, 0.6, envBus);
    const ventA = noiseLoop('w', 'bandpass', 340, 0.9, envBus), ventB = oscLoop('triangle', 100, 500, envBus);
    const fieldA = oscLoop('sawtooth', 120, 620, envBus), fieldB = oscLoop('sine', 243, 1200, envBus);
    return {
      jet: { set(s) { s = Math.min(1.4, s); to(jetMid.g, 0.17 * s, 0.035); to(jetMid.f, 480 + 620 * s, 0.05); to(jetLow.g, 0.42 * s, 0.04); to(jetTone.g, 0.045 * s, 0.04); to(jetTone.f, 66 + 34 * s, 0.06); } },
      scrape: { set(s, sp = 0) { to(scrapeHi.g, 0.085 * s, 0.03); to(scrapeHi.f, 1500 + 1300 * sp, 0.05); to(scrapeLo.g, 0.42 * s, 0.03); to(scrapeTone.g, 0.05 * s, 0.03); to(scrapeTone.f, 40 + 55 * sp, 0.05); } },
      air: { set(s) { to(air.g, 0.10 * s * s, 0.12); to(air.f, 420 + 950 * s, 0.12); } },
      servo: { set(s) { to(servo.g, 0.028 * s, 0.04); to(servo.f, 84 + 95 * s, 0.05); to(servoHi.g, 0.028 * s, 0.05); to(servoHi.f, 1400 + 1100 * s, 0.06); } },
      idle: { set(s, load = 0) { to(idleA.g, 0.020 * s, 0.25); to(idleA.f, 50 + 9 * load, 0.3); to(idleB.g, 0.055 * s, 0.25); } },
      wind: { set(s, high = 0) { to(wind.g, 0.15 * s, 0.7); to(wind.f, 280 + 330 * s + 200 * high, 0.8); to(whistle.g, 0.055 * Math.max(0, s - 0.55) + 0.02 * high, 0.9); to(whistle.f, 560 + 520 * s, 1.1); } },
      city: { set(s) { to(city.g, 0.09 * s, 1.0); } },
      vent: { set(s) { to(ventA.g, 0.035 * s, 0.8); to(ventB.g, 0.012 * s, 0.8); } },
      field: { set(s) { to(fieldA.g, 0.030 * s, 0.1); to(fieldB.g, 0.022 * s, 0.1); to(fieldA.f, 118 + 16 * s, 0.15); } }
    };
  }
  const loops = createSoundLoops();
  setSpace('CITY');
  return { play, loops, setSpace, rnd, hush() { tauMax = 0.12; for (const k in loops) loops[k].set(0); tauMax = 9; }, voices: () => voices };
}
