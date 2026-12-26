// ============================================================================
// 10b-sound-engine.js
// 機体の動きの音・武器・爆発・環境音
//   - ふだんは録音素材から作った音（assets/sfx/sfx.mp3、位置は 10c-sound-samples.js、作り方は tools/sfx/build.py）を鳴らす
//   - 読み込む前・読み込めない環境では、下の SOUND_RECIPES で合成した音を鳴らす
//   - 1回だけ鳴る音: engine.play(名前, { k: 強さ, pan: -1〜1, dist: m, delay: 秒 })  … SOUND_RECIPES
//   - 鳴り続ける音:   engine.loops.<名前>.set(強さ, 高さ)                               … createSoundLoops
//   いつ鳴らすかは js/game/16k-mech-sounds.js。ここはゲームの状態を読まない（OfflineAudioContext でも鳴らせる）
//   - 方向性: 計算機を通さない機体なので、電子音ではなく油圧・空気圧・金属・噴流の音で作る
//   - スマホのスピーカーは低い音がほとんど出ないので、重さは 150〜900Hz の倍音でも感じさせる
// 主な定義: SOUND_MIX, SOUND_RECIPES, SOUND_SPACES, buildSoundEngine
// ============================================================================
'use strict';

const SOUND_MIX = {
  master: 0.95, mech: 1.0, env: 0.8, rivalMul: 0.8, maxVoices: 84,
  drive: 1.1,                 // 機体の音の歪み。強くすると太るが、音の頭が丸まって輪郭がぼける
  trim: 0.34,                 // 歪みの手前の大きさ。上げすぎると全部の音が同じ大きさに潰れる
  low: 0, presence: 3, high: 2,   // 機体の音の低い側（150Hz 以下）・輪郭（2.2kHz 付近）・高い側（3.2kHz 以上）の増減（dB）
  sample: 0.90,               // 録音素材の音の大きさ
  sampleLow: 0, samplePitch: 1.0,   // 録音素材の低い側（120Hz 以下、dB）と、全体の高さ（低いほど重い）
  duck: 0.35                  // 重い音の瞬間、環境音と続く音をここまで下げる（重い音の前後に隙間を作る）
};
// 場所ごとの響き: len 残響の長さ（秒）、wet 量、lp 残響の明るさ（Hz）、slap 建物からの跳ね返り（秒）
// echo やまびこ: v 大きさ、taps [遅れ（秒）, 大きさ, 明るさ（Hz）, 左右]。遠い返りほど小さく、こもる。閉じた場所には付けない
const SOUND_SPACES = {
  HALL: { len: 1.7, wet: 0.15, lp: 3200, slap: [0.045, 0.071] },
  CITY: { len: 1.3, wet: 0.10, lp: 2800, slap: [0.11, 0.19, 0.31],
    echo: { v: 0.30, taps: [[0.46, 1, 2600, -0.55], [0.93, 0.62, 1700, 0.6], [1.52, 0.38, 1100, -0.25], [2.25, 0.22, 750, 0.35]] } }
};

// v: 道具（n: ノイズ、o: 音程のある音、metal: 金属の響き）、k: 強さ（0〜1.6 くらい）、r: 0〜1 の乱数
//   n({ b:'w'白/'b'低い, ty:フィルター, f:[始め,終わり], q, d:長さ, v:音量, at:遅れ, a:立ち上がり })
const SOUND_RECIPES = {
  // 重い音の組み立て: ①輪郭 v.edge（音の頭の鋭い一瞬） ②質量 v.mass（短く締まった低い打撃） ③破裂・噴流 ④装甲 v.metal ⑤低い余韻 v.boom（控えめに）
  //   重さは低音の量ではなく、①と②の落差と、鳴ったあとの静けさで出す。低い打撃を続けて重ねると輪郭がぼける
  // --- 推力 -----------------------------------------------------------------
  thrust(v, k, r) {        // 踏み込みの「ドゴォッ」
    v.edge(0.50 * k);
    v.mass(46, 0.42, 0.85 * k);
    v.n({ ty: 'lowpass', f: [2400, 260], q: 0.6, d: 0.20, v: 0.60 * k });
    v.n({ ty: 'bandpass', f: [1100 + 260 * r, 380], q: 0.7, d: 0.34, v: 0.70 * k, a: 0.012 });
    v.boom(0.85, 0.95 * k, 0.03);
    v.metal(118 + 14 * r, 0.34, 0.16 * k, 0.065);
    v.n({ ty: 'bandpass', f: [1500, 600], q: 0.6, d: 0.6, v: 0.09 * k, at: 0.08, a: 0.08 });
  },
  jump(v, k, r) {          // 沈み込み → 脚の油圧が伸びきる → 真下への噴流
    v.o({ w: 'sawtooth', f: [58, 150], d: 0.16, v: 0.22, lp: 620 });
    v.metal(132 + 16 * r, 0.40, 0.22, 0.05);
    SOUND_RECIPES.thrust(v, k * 1.15, r);
    v.n({ ty: 'bandpass', f: [260, 760], q: 0.7, d: 0.75, v: 0.34 * k, at: 0.05, a: 0.12 });
  },
  retro(v, k, r) {         // 逆噴射: 圧の塊を前へ叩きつける
    v.edge(0.50 * k);
    v.mass(54, 0.30, 0.62 * k);
    v.n({ ty: 'lowpass', f: [3000, 500], q: 0.7, d: 0.10, v: 0.50 * k });
    v.n({ ty: 'bandpass', f: [1000, 460], q: 0.9, d: 0.28, v: 0.62 * k, a: 0.02 });
    v.boom(0.6, 0.7 * k, 0.02);
    v.metal(168 + 20 * r, 0.24, 0.12, 0.05);
  },
  catapult(v, k, r) {      // 射出: 大きな錠が外れる → レールのうなり → 最大の噴流
    v.edge(0.60);
    v.mass(38, 0.8, 1.0);
    v.metal(74, 1.6, 0.42);
    v.n({ ty: 'bandpass', f: [130, 900], q: 1.2, d: 0.8, v: 0.55, a: 0.18 });
    SOUND_RECIPES.thrust(v, 1.3, r);
    v.boom(1.9, 1.1, 0.05);
  },
  overheat(v) {            // 推力切れ: 息切れして蒸気が抜ける
    for (let i = 0; i < 4; i++) { v.mass(60 - i * 5, 0.13, 0.55 - i * 0.1, i * 0.11); v.n({ b: 'b', ty: 'bandpass', f: [300 - i * 40, 120], q: 1.0, d: 0.10, v: 0.9 - i * 0.15, at: i * 0.11 }); }
    v.n({ ty: 'bandpass', f: [2200, 1000], q: 0.7, d: 1.3, v: 0.22, at: 0.30, a: 0.06 });
    v.metal(92, 0.9, 0.12, 0.42);
  },
  recover(v) {             // 推力の回復: 弁が閉じて圧が戻る
    v.mass(62, 0.16, 0.24);
    v.metal(188, 0.22, 0.12);
    v.n({ ty: 'bandpass', f: [240, 700], q: 1.4, d: 0.42, v: 0.16, a: 0.18 });
  },
  // --- 足まわり ---------------------------------------------------------------
  step(v, k, r) {          // 踏み替え: かかとの質量 → つま先と足首の鋼が遅れて鳴る
    v.edge(0.26 * k);
    v.mass(50 + 5 * r, 0.20, 0.42 * k);
    v.n({ b: 'b', ty: 'lowpass', f: [700, 200], q: 0.7, d: 0.09, v: 0.30 * k });
    v.n({ ty: 'bandpass', f: [980 + 260 * r, 420], q: 0.9, d: 0.06, v: 0.34 * k });
    v.metal(142 + 26 * r, 0.20, 0.07 * k, 0.055);
    v.n({ ty: 'bandpass', f: [900, 520], q: 1.2, d: 0.20, v: 0.05 * k, at: 0.08, a: 0.04 });
  },
  land(v, k, r) {          // 着地: 質量 → 地面が鳴る → 装甲が一拍遅れて沈む → 緩衝の油圧
    v.edge(0.75 * k);
    v.mass(34 + 10 * (1 - Math.min(1, k)), 0.34 + 0.42 * k, 1.05 * k);
    v.n({ ty: 'lowpass', f: [1500, 150], q: 0.6, d: 0.16 + 0.12 * k, v: 0.70 * k });
    v.boom(0.55 + 0.9 * k, 1.25 * k, 0.015);
    v.metal(84 + 12 * r, 0.45 + 0.7 * k, 0.26 * k, 0.05);
    v.metal(131 + 12 * r, 0.3 + 0.3 * k, 0.12 * k, 0.10);
    v.n({ ty: 'bandpass', f: [820, 300], q: 1.0, d: 0.55, v: 0.18 * k, at: 0.14, a: 0.09 });
    if (k > 0.55) v.debris(8, 0.16, 0.9, 0.16 * k);
  },
  stomp(v, k, r) { SOUND_RECIPES.land(v, 0.62 * k, r); },
  deploy(v) {              // 構えに入る: 太い油圧が動き出す
    v.o({ w: 'sawtooth', f: [44, 78], d: 0.42, v: 0.26, a: 0.07, lp: 460 });
    v.n({ ty: 'bandpass', f: [520, 860], q: 1.3, d: 0.38, v: 0.12, a: 0.10 });
  },
  anchor(v, k, r) {        // アンカー打ち込み: 杭打ち機。破裂 → 鋼が地面へ → 長い鳴り
    v.edge(1.10);
    v.mass(32, 0.75, 1.15);
    v.n({ ty: 'lowpass', f: [3600, 300], q: 0.6, d: 0.12, v: 0.75 });
    v.boom(1.3, 1.2, 0.01);
    v.metal(71 + 5 * r, 1.7, 0.60, 0.004);
    v.metal(77 + 5 * r, 1.4, 0.26, 0.045);
    v.debris(12, 0.08, 0.8, 0.18);
  },
  unanchor(v, k, r) {      // アンカーを抜く: 錠が外れ、擦れて戻り、収まる
    v.edge(0.40);
    v.mass(56, 0.18, 0.40);
    v.metal(108 + 12 * r, 0.36, 0.26);
    v.n({ ty: 'bandpass', f: [320, 900], q: 1.3, d: 0.24, v: 0.28, at: 0.03 });
    v.mass(64, 0.15, 0.32, 0.22);
    v.metal(146, 0.26, 0.18, 0.22);
  },
  // --- 壊れる -----------------------------------------------------------------
  crash(v, k, r) {         // 壁への衝突
    v.edge(0.90 * k);
    v.mass(33, 0.75, 1.15 * k);
    v.n({ ty: 'lowpass', f: [2200, 150], q: 0.6, d: 0.45, v: 0.95 * k });
    v.boom(1.4, 1.2 * k, 0.02);
    v.metal(63 + 8 * r, 1.6, 0.44 * k);
    v.debris(16, 0.10, 1.2, 0.22 * k);
  },
  collapse(v, k, r) {      // 撃破: 動力が落ちる → 装甲がきしむ → 片膝が落ちる（約0.5秒後）
    v.o({ w: 'sawtooth', f: [120, 22], d: 1.6, v: 0.34, lp: 520 });
    v.n({ ty: 'bandpass', f: [1200, 260], q: 0.9, d: 1.5, v: 0.20, a: 0.06 });
    v.creak(0.12, 0.42, 0.20);
    v.edge(0.70, 0.5);
    v.mass(32, 0.8, 1.15, 0.5);
    v.boom(1.6, 1.3, 0.51);
    v.metal(69 + 7 * r, 1.7, 0.42, 0.52);
    v.creak(1.0, 0.7, 0.18);
  },
  // --- 武器・爆発 ---------------------------------------------------------------
  shotAR(v, k, r) {        // 大口径の連射: 1発ごとに短い質量
    v.edge(0.75);
    v.mass(74 + 8 * r, 0.10, 0.50);
    v.n({ ty: 'lowpass', f: [3800, 420], q: 0.6, d: 0.075, v: 0.55 });
    v.n({ ty: 'bandpass', f: [520, 200], q: 0.7, d: 0.17, v: 0.34 });
    v.metal(330 + 40 * r, 0.05, 0.05, 0.03);
  },
  shotSG(v, k, r) {
    v.edge(0.90);
    v.mass(48, 0.36, 0.95);
    v.n({ ty: 'lowpass', f: [3200, 240], q: 0.6, d: 0.26, v: 1.0 });
    v.boom(0.8, 0.95, 0.01);
    v.metal(126 + 14 * r, 0.24, 0.14, 0.16);
    // ポンプを引く・戻す（時刻は 05i の PUMP_BACK・PUMP_FWD）
    v.n({ ty: 'bandpass', f: [900, 1500], q: 1.1, d: 0.11, v: 0.20, at: 0.17, a: 0.03 }); v.edge(0.30, 0.27);
    v.n({ ty: 'bandpass', f: [1500, 900], q: 1.1, d: 0.12, v: 0.20, at: 0.34, a: 0.03 }); v.edge(0.42, 0.46); v.metal(168 + 16 * r, 0.16, 0.12, 0.46);
  },
  shotGR(v, k, r) {        // 擲弾: 太い筒の「ボフッ」と、給弾の鋼
    v.edge(0.45);
    v.mass(56, 0.32, 0.80);
    v.n({ ty: 'lowpass', f: [900, 180], q: 0.9, d: 0.26, v: 0.85 });
    v.boom(0.6, 0.6, 0.01);
    v.metal(134 + 14 * r, 0.28, 0.16, 0.13);
  },
  shotATR(v, k, r) {       // 対装甲ライフル: 鋭い破裂 → 腹に来る質量 → 街に残る余韻
    v.edge(1.20);
    v.n({ ty: 'highpass', f: [1700, 900], q: 0.5, d: 0.05, v: 0.60 });
    v.mass(36, 0.75, 1.2);
    v.n({ ty: 'lowpass', f: [4200, 190], q: 0.6, d: 0.36, v: 1.1 });
    v.boom(1.8, 1.25, 0.01);
    v.metal(88 + 8 * r, 0.8, 0.24, 0.10);
  },
  blade(v, k, r) {         // 大質量の刃を振る → 断ち切る
    v.n({ ty: 'bandpass', f: [240, 1300], q: 1.1, d: 0.16, v: 0.60, a: 0.06 });
    v.edge(0.80, 0.07);
    v.mass(42, 0.45, 0.95, 0.07);
    v.n({ ty: 'lowpass', f: [3000, 300], q: 0.6, d: 0.20, v: 0.65, at: 0.07 });
    v.metal(157 + 14 * r, 0.8, 0.26, 0.075);
    v.boom(0.6, 0.6, 0.08);
  },
  pile(v, k, r) {          // パイルバンカー: 薬莢の破裂 → 杭が装甲を貫く → 太い鋼の余韻と、杭が戻る音
    v.edge(1.15);
    v.mass(38, 0.55, 1.2);
    v.n({ ty: 'lowpass', f: [3600, 220], q: 0.6, d: 0.24, v: 1.0 });
    v.edge(0.80, 0.045);
    v.metal(98 + 10 * r, 1.1, 0.34, 0.05);
    v.boom(1.0, 1.0, 0.02);
    v.metal(170 + 14 * r, 0.25, 0.14, 0.62);
  },
  bladeHit(v, k, r) {      // 刃の命中: 激突 → 削り切る → 火花と焼けた鉄
    v.edge(1.2 * k);
    v.mass(40, 0.5, 1.1 * k);
    v.metal(188 + 20 * r, 0.9, 0.36 * k, 0.004);
    v.n({ ty: 'bandpass', f: [2600, 900], q: 1.6, d: 0.42, v: 0.70 * k, at: 0.02, a: 0.01 });
    v.n({ ty: 'highpass', f: [4200, 3000], q: 0.7, d: 0.7, v: 0.16 * k, at: 0.10, a: 0.03 });
    v.debris(14, 0.10, 0.8, 0.24 * k);
  },
  pileHit(v, k, r) {       // 杭の命中: 打ち抜く → 内側で破裂 → 破片
    v.edge(1.3 * k, 0.01);
    v.mass(34, 0.7, 1.25 * k, 0.01);
    v.metal(82 + 8 * r, 1.6, 0.55 * k, 0.015);
    v.n({ ty: 'lowpass', f: [3000, 160], q: 0.6, d: 0.55, v: 1.0 * k, at: 0.11 });
    v.boom(1.5, 1.2 * k, 0.12);
    v.debris(16, 0.30, 1.1, 0.24 * k);
  },
  carBlast(v, k, r) { SOUND_RECIPES.explosion(v, k * 0.9, r); v.debris(12, 0.35, 0.9, 0.24 * k); },   // 車の爆発
  carSmash(v, k, r) { v.edge(k); v.mass(48, 0.25, 0.8 * k); v.metal(210 + 30 * r, 0.4, 0.3 * k); v.debris(10, 0.05, 0.5, 0.2 * k); },   // 車がつぶれる
  lampFall(v, k, r) { v.metal(320 + 40 * r, 0.6, 0.3 * k); v.mass(52, 0.2, 0.7 * k, 0.33); v.metal(180, 0.8, 0.4 * k, 0.33); },   // 街灯が倒れる
  explosion(v, k, r) {     // 爆発: 圧 → 火球 → 長い地鳴り → 破片
    v.edge(0.95 * k);
    v.mass(29, 1.0, 1.25 * k);
    v.n({ ty: 'lowpass', f: [2600, 120], q: 0.6, d: 0.60, v: 1.15 * k });
    v.boom(2.3, 1.5 * k, 0.02);
    v.n({ ty: 'bandpass', f: [760, 240], q: 0.7, d: 0.8, v: 0.42 * k, at: 0.05, a: 0.05 });
    v.debris(12, 0.25, 1.5, 0.15 * k);
  },
  shieldPulse(v) {         // シールドが割れて放つ瞬間（11g-shield.js）
    v.edge(0.80);
    v.mass(36, 0.8, 1.15);
    v.n({ ty: 'lowpass', f: [3400, 240], q: 0.7, d: 0.42, v: 0.90 });
    v.n({ ty: 'bandpass', f: [180, 900], q: 1.0, d: 0.5, v: 0.40, a: 0.03 });
    v.boom(1.5, 1.1, 0.01);
  },
  hurt(v, k, r) {          // 自機の被弾: 装甲を殴られる
    v.edge(0.70 * k);
    v.mass(58, 0.20, 0.62 * k);
    v.n({ ty: 'lowpass', f: [1900, 320], q: 0.7, d: 0.11, v: 0.55 * k });
    v.metal(152 + 40 * r, 0.32, 0.20 * k);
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

// 録音素材の鳴らし方: full この強さで元の大きさ（既定 1）、choke 次の1発が鳴ったら前の余韻を消す（連射が濁らない）、fixed 高さを変えない（画面の音）
const SAMPLE_PLAY = { step: { full: 1.3 }, shotSG: { full: 0.8 }, shotATR: { full: 0.8 }, pile: { full: 0.8 }, pileHit: { full: 0.8 }, anchor: { full: 0.85 }, collapse: { full: 0.85 }, shotAR: { choke: 0.035 }, thrust: { choke: 0.09 }, hurt: { choke: 0.05 }, hitArmor: { choke: 0.03 }, hitShield: { choke: 0.03 }, lock: { fixed: true }, warn: { fixed: true }, ui: { fixed: true } };
// やまびこになる音と、その割合。小さな音や続けて鳴る音は少なめ（返りが重なると濁る）
const SOUND_ECHO = { explosion: 1, carBlast: 0.8, lampFall: 0.3, shotATR: 1.1, shotSG: 0.75, shotGR: 0.45, shotAR: 0.28, pile: 0.6, bladeHit: 0.6, pileHit: 1, anchor: 0.8, crash: 0.8, collapse: 0.6, shieldPulse: 0.8, catapult: 0.45, land: 0.45, blade: 0.2, thrust: 0.14, jump: 0.2 };
// 遠くまで届く音: この距離（m）で大きさが半分になる（既定 14）。爆発が小さな音と同じように消えないように
const SOUND_CARRY = { explosion: 48, carBlast: 48, shotATR: 30, pileHit: 26, shieldPulse: 30, collapse: 26, crash: 22, lampFall: 22, carSmash: 20 };
const SOUND_CARRY_BASE = 14;
// 強さで別の録音を使う音
function getSampleName(name, k) {
  if (name === 'stomp') return 'landS';
  return name === 'land' && k < 0.5 ? 'landS' : name;
}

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
  function duck(amount) {
    const t = ac.currentTime, g = duckBus.gain, low = 1 - (1 - SOUND_MIX.duck) * Math.min(1, amount);
    g.cancelScheduledValues(t); g.setTargetAtTime(low, t, 0.012); g.setTargetAtTime(1, t + 0.12, 0.28);
  }
  const NOISE = { w: makeNoise(2.3, false), b: makeNoise(3.7, true) };

  const gainNode = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const shaper = (drive, to) => {   // なめらかな歪み（出力は ±1 に収まる）
    const w = ac.createWaveShaper(), c = new Float32Array(1025), top = Math.tanh(drive);
    for (let i = 0; i < c.length; i++) c[i] = Math.tanh(drive * (i / 512 - 1)) / top;
    w.curve = c; w.oversample = '2x'; w.connect(to); return w;
  };
  const shelf = (type, f, db, to) => { const x = ac.createBiquadFilter(); x.type = type; x.frequency.value = f; x.gain.value = db; x.connect(to); return x; };
  const out = gainNode(SOUND_MIX.master, dest);
  const master = ac.createDynamicsCompressor();   // 打撃の頭は通し、あとを押さえる（立ち上がりを潰すと軽くなる）
  master.threshold.value = -8; master.knee.value = 8; master.ratio.value = 3; master.attack.value = 0.012; master.release.value = 0.22;
  // この部品は、押さえた分を自動で持ち上げて返す。その分を戻してから出す。歪ませて丸めると、重なったときにひび割れて聞こえる
  master.connect(gainNode(0.72, out));
  const heavy = shelf('lowshelf', 150, SOUND_MIX.low, shelf('peaking', 2200, SOUND_MIX.presence, shelf('highshelf', 3200, SOUND_MIX.high, master)));
  const rumble = ac.createBiquadFilter(); rumble.type = 'highpass'; rumble.frequency.value = 42; rumble.connect(heavy);   // 聞こえない低さは捨てる（音量の余裕を食うだけ）
  const mechBus = gainNode(SOUND_MIX.trim, shaper(SOUND_MIX.drive, rumble));
  const duckBus = gainNode(1, master);            // 続く音と環境音。重い音の瞬間だけ下がる
  const loopBus = gainNode(0.55, shelf('lowshelf', 160, -2, duckBus)), envBus = gainNode(SOUND_MIX.env, duckBus);
  const wet = gainNode(0, master), conv = ac.createConvolver(), send = gainNode(1, conv), dry = ac.createBiquadFilter(), sendMech = gainNode(SOUND_MIX.trim * 1.6, dry);
  dry.type = 'highpass'; dry.frequency.value = 320; dry.connect(conv);   // 低い音は響かせない（残響に低音が溜まると全体がぼける）
  conv.connect(wet);

  const sampleBus = gainNode(SOUND_MIX.sample, shelf('lowshelf', 120, SOUND_MIX.sampleLow, master));   // 録音素材は、歪みと残響を付けて書き出してあるので、そのまま

  // やまびこ: 遅れて何度か返る。duckBus を通すので、次の重い音が鳴れば引く
  const echoIn = ac.createBiquadFilter(), echoOut = gainNode(0, duckBus), echoSmear = gainNode(0.5, conv);
  echoIn.type = 'highpass'; echoIn.frequency.value = 140;
  let echoNodes = [];
  function setEcho(E) {
    echoOut.gain.value = E ? E.v : 0;
    echoIn.disconnect(); for (const n of echoNodes) n.disconnect();
    echoNodes = [];
    if (!E) return;
    for (const [at, v, lp, pan] of E.taps) {
      const d = ac.createDelay(3), f = ac.createBiquadFilter(), g = gainNode(v), p = ac.createStereoPanner ? ac.createStereoPanner() : gainNode(1);
      d.delayTime.value = at; f.type = 'lowpass'; f.frequency.value = lp; if (p.pan) p.pan.value = pan;
      echoIn.connect(d); d.connect(f); f.connect(g); g.connect(p); p.connect(echoOut); g.connect(echoSmear);
      echoNodes.push(d, f, g, p);
    }
  }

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
    setEcho(S.echo);
  }

  const GRIT = new Float32Array(513);   // 左右で効き方の違う歪み＝偶数・奇数の倍音が両方出る
  for (let i = 0; i < 513; i++) { const x = i / 256 - 1; GRIT[i] = Math.tanh(5 * x + 0.9) - Math.tanh(0.9); }

  // ---- 1回だけ鳴る音 ----
  const DUCKING = { thrust: 0.55, jump: 0.7, catapult: 1, land: 1, stomp: 0.6, anchor: 1, crash: 1, collapse: 1, shotSG: 0.7, shotATR: 1, explosion: 1, carBlast: 0.9, shieldPulse: 1, blade: 0.5, bladeHit: 1, pile: 0.8, pileHit: 1 };
  let voices = 0;
  function toolkit(bus, t0) {
    let end = t0, last = null;
    const env = (g, t, a, d, v, lin) => {
      g.setValueAtTime(0.0001, t); g.linearRampToValueAtTime(v, t + a);
      if (lin) g.linearRampToValueAtTime(0.0001, t + d); else g.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.004, d));
    };
    const start = (src, t, d, offset) => {
      if (offset === undefined) src.start(t); else src.start(t, offset);
      src.stop(t + d + 0.03); voices++;
      src.addEventListener('ended', () => { voices--; });
      if (t + d >= end) { end = t + d; last = src; }
    };
    const v = {
      rnd,
      n({ b = 'w', ty, f, q = 0.7, d, v: vol, at = 0, a = 0.001 }) {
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
      // 輪郭: 音の頭の鋭い一瞬。硬い破裂（約8ミリ秒）と、中高音の打撃（約30ミリ秒）
      edge(vol, at = 0) {
        v.n({ ty: 'highpass', f: [3000, 2600], q: 0.5, d: 0.012, v: 0.75 * vol, at, a: 0.0004 });
        v.n({ ty: 'bandpass', f: [2300, 1100], q: 0.8, d: 0.036, v: 1.05 * vol, at, a: 0.0006 });
      },
      // 質量: 高く始まり一気に落ちる、締まった低い打撃。歪ませた倍音で、低い音が出ないスピーカーにも打撃を残す
      mass(f, d, vol, at = 0) {
        const t = t0 + at, src = ac.createOscillator(), g = ac.createGain(), dirt = gainNode(0.40 * vol, bus), body = gainNode(0.74 * vol, bus), lp = ac.createBiquadFilter(), hp = ac.createBiquadFilter();
        f *= 1.3; d = 0.05 + d * 0.62;
        src.frequency.setValueAtTime(f * 5, t); src.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.03); src.frequency.exponentialRampToValueAtTime(f, t + d);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(1, t + 0.0015); g.gain.setValueAtTime(1, t + 0.018); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        lp.type = 'lowpass'; lp.frequency.value = 2400; hp.type = 'highpass'; hp.frequency.value = 170; lp.connect(hp); hp.connect(dirt);
        src.connect(g); g.connect(body);
        const w = ac.createWaveShaper(); w.curve = GRIT; g.connect(w); w.connect(lp);
        start(src, t, d);
      },
      // 低い余韻（地鳴り）
      boom(d, vol, at = 0) { v.n({ b: 'b', ty: 'lowpass', f: [420, 130], q: 0.6, d: d * 0.75, v: vol * 0.28, at, a: 0.02 }); },
      // 整数倍でない倍音＝鋼板の響き。高い倍音ほど早く消える
      metal(f, d, vol, at = 0) {
        [[1, 0.7], [2.32, 0.8], [3.87, 0.6], [5.61, 0.45], [8.93, 0.3]].forEach(([m, k], i) => v.o({ f: [f * 1.6 * m * (1 + 0.012 * (rnd() - 0.5)), f * 1.6 * m * 0.995], d: 0.65 * d / (1 + i * 0.45), v: vol * k, at, a: 0.0006 }));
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

  // ---- 録音素材 ----
  let samples = null;
  let tails = [];
  const lastTake = {}, lastTail = {}, sampleLoops = {};
  function playSample(name, clips, k, to, t, done, self, near) {
    const P = SAMPLE_PLAY[name] || {}, s = Math.min(1.25, k / (P.full || 1));
    // 同じ録音を続けない。高さも毎回わずかに変え、強いほど少し低く（重く）
    let i = Math.floor(rnd() * clips.length);
    if (clips.length > 1 && i === lastTake[name]) i = (i + 1) % clips.length;
    lastTake[name] = i;
    const src = ac.createBufferSource(), g = ac.createGain(), rate = P.fixed ? 1 : SOUND_MIX.samplePitch * (1 + 0.07 * (rnd() - 0.5)) * (1 + 0.10 * (1 - Math.min(1.2, s)));
    src.buffer = samples; src.playbackRate.value = rate; g.gain.value = Math.pow(s, 0.85);
    if (s < 0.75) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 2200 + 11000 * s; src.connect(fl); fl.connect(g); } else src.connect(g);   // 弱い音は丸く
    g.connect(to);
    if (P.choke && self) { const p = lastTail[name]; if (p && p.end > t) p.g.setTargetAtTime(0.0001, t, P.choke); lastTail[name] = { g: g.gain, end: t + clips[i][1] / rate }; }
    const weight = (DUCKING[name] || 0) * s * near;   // 重い音が鳴ったら、鳴り残っている軽い音・余韻を引かせる
    for (const p of tails) if (p.end > t && weight > 0.5 && t - p.at > 0.05) p.g.setTargetAtTime(p.v * 0.4, t, 0.03);
    tails = tails.filter((p) => p.end > t); tails.push({ g: g.gain, v: g.gain.value, at: t, end: t + clips[i][1] / rate });
    src.start(t, clips[i][0], clips[i][1]); voices += 3;
    src.addEventListener('ended', () => { voices -= 3; src.disconnect(); g.disconnect(); done(); });
  }
  function setSamples(buffer) {
    if (samples || !buffer) return;
    samples = buffer;
    for (const n in SOUND_LOOP_CLIPS) {
      const src = ac.createBufferSource(), g = gainNode(0, n === 'wind' ? envBus : loopBus), [a, d] = SOUND_LOOP_CLIPS[n];
      src.buffer = buffer; src.loop = true; src.loopStart = a; src.loopEnd = a + d; src.connect(g); src.start(ac.currentTime, a + rnd() * d);
      sampleLoops[n] = { g: g.gain, r: src.playbackRate };
    }
  }

  // 返り値: 鳴らしたか
  function play(name, { k = 1, pan = 0, dist = 0, delay = 0, bus = 'mech', gain = 1 } = {}) {
    const recipe = SOUND_RECIPES[name];
    const clips = samples && SOUND_CLIPS[getSampleName(name, k)];
    if (!(recipe || clips) || voices > SOUND_MIX.maxVoices + (SOUND_CARRY[name] ? 36 : 0)) return false;   // 爆発などは、撃ち合いで音が多くても落とさない
    // 遠いほど小さく、こもる
    const C = SOUND_CARRY[name] || SOUND_CARRY_BASE, near = C / (C + Math.max(0, dist));
    if (near * k * gain < 0.012) return false;
    const g = ac.createGain(); g.gain.value = gain * near;
    let head = g;
    if (dist > 6) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = Math.max(700, 15000 * Math.exp(-dist / (30 + 1.8 * C))); g.connect(fl); head = fl; }
    if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-0.85, Math.min(0.85, pan)); head.connect(p); head = p; }
    if (clips) {
      head.connect(bus === 'env' ? envBus : sampleBus);
      if (DUCKING[name]) duck(DUCKING[name] * Math.min(1, k * gain * near * 1.3));
      const ev = SOUND_ECHO[name] || 0;
      if (ev && bus !== 'env' && k > 0.45) { const e = gainNode(ev, echoIn); head.connect(e); }
      playSample(name, clips, k, g, ac.currentTime + delay + 0.002, () => { g.disconnect(); head.disconnect(); }, dist === 0, near);
      return true;
    }
    head.connect(bus === 'env' ? envBus : mechBus);
    head.connect(bus === 'env' ? send : sendMech);
    const { v, done } = toolkit(g, ac.currentTime + delay + 0.002);
    if (DUCKING[name]) duck(DUCKING[name] * Math.min(1, k * gain * near * 1.3));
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
    const jetMid = noiseLoop('w', 'bandpass', 620, 0.6, loopBus), jetLow = noiseLoop('b', 'lowpass', 260, 0.8, loopBus), jetTone = oscLoop('sawtooth', 74, 420, loopBus);
    const scrapeHi = noiseLoop('w', 'bandpass', 2300, 1.3, loopBus), scrapeLo = noiseLoop('b', 'bandpass', 420, 0.9, loopBus), scrapeTone = oscLoop('sawtooth', 58, 700, loopBus);
    const air = noiseLoop('w', 'bandpass', 700, 0.8, loopBus);
    const servo = oscLoop('sawtooth', 50, 520, loopBus), servoHi = noiseLoop('w', 'bandpass', 1900, 3, loopBus);
    const idleA = oscLoop('sawtooth', 52, 240, loopBus), idleB = noiseLoop('b', 'bandpass', 180, 1.2, loopBus);
    const wind = noiseLoop('b', 'bandpass', 380, 0.5, envBus), whistle = noiseLoop('w', 'bandpass', 820, 9, envBus);
    const city = noiseLoop('b', 'lowpass', 170, 0.6, envBus);
    const ventA = noiseLoop('w', 'bandpass', 340, 0.9, envBus), ventB = oscLoop('triangle', 100, 500, envBus);
    const fieldA = oscLoop('sawtooth', 120, 620, envBus), fieldB = oscLoop('sine', 243, 1200, envBus);
    return {
      jet: { set(s) { s = Math.min(1.4, s); const L = sampleLoops.jet; if (L) { to(L.g, 0.62 * s, 0.05); to(L.r, 0.82 + 0.26 * s, 0.08); s = 0; } to(jetMid.g, 0.20 * s, 0.05); to(jetMid.f, 420 + 560 * s, 0.05); to(jetLow.g, 0.40 * s, 0.05); to(jetTone.g, 0.07 * s, 0.06); to(jetTone.f, 38 + 18 * s, 0.09); } },
      scrape: { set(s, sp = 0) { const L = sampleLoops.scrape; if (L) { to(L.g, 0.55 * s, 0.04); to(L.r, 0.72 + 0.5 * sp, 0.06); s = 0; } to(scrapeHi.g, 0.09 * s, 0.03); to(scrapeHi.f, 1300 + 1100 * sp, 0.05); to(scrapeLo.g, 0.40 * s, 0.04); to(scrapeLo.f, 210 + 160 * sp, 0.06); to(scrapeTone.g, 0.11 * s, 0.04); to(scrapeTone.f, 27 + 30 * sp, 0.07); } },
      air: { set(s) { to(air.g, 0.10 * s * s, 0.12); to(air.f, 260 + 520 * s, 0.14); } },
      servo: { set(s) { const L = sampleLoops.servo; if (L) { to(L.g, 0.34 * s, 0.05); to(L.r, 0.70 + 0.55 * s, 0.09); s = 0; } to(servo.g, 0.060 * s, 0.05); to(servo.f, 42 + 40 * s, 0.09); to(servoHi.g, 0.024 * s, 0.07); to(servoHi.f, 1000 + 800 * s, 0.07); } },
      idle: { set(s, load = 0) { const L = sampleLoops.idle; if (L) { to(L.g, 0.06 * s * (1 + 0.8 * load), 0.25); to(L.r, 0.85 + 0.35 * load, 0.35); s = 0; } to(idleA.g, 0.016 * s, 0.25); to(idleA.f, 34 + 8 * load, 0.35); to(idleB.g, 0.035 * s, 0.25); } },
      shield: { set(s, ratio = 0) { const L = sampleLoops.shield; if (!L) return; to(L.g, 0.34 * s * (0.55 + 0.45 * ratio), s ? 0.06 : 0.04); to(L.r, 0.72 + 0.85 * ratio, 0.03); } },   // シールドの再充填: たまるほど高くなる
      wind: { set(s, high = 0) { const L = sampleLoops.wind; if (L) { to(L.g, 0.20 * s + 0.07 * high, 0.7); to(L.r, 0.85 + 0.22 * s + 0.15 * high, 0.9); s = high = 0; } to(wind.g, 0.15 * s, 0.7); to(wind.f, 280 + 330 * s + 200 * high, 0.8); to(whistle.g, 0.055 * Math.max(0, s - 0.55) + 0.02 * high, 0.9); to(whistle.f, 560 + 520 * s, 1.1); } },
      city: { set(s) { to(city.g, 0.09 * s, 1.0); } },
      vent: { set(s) { to(ventA.g, 0.035 * s, 0.8); to(ventB.g, 0.012 * s, 0.8); } },
      field: { set(s) { to(fieldA.g, 0.030 * s, 0.1); to(fieldB.g, 0.022 * s, 0.1); to(fieldA.f, 118 + 16 * s, 0.15); } }
    };
  }
  const loops = createSoundLoops();
  setSpace('CITY');
  return { play, loops, setSpace, setSamples, rnd, hush() { tauMax = 0.12; for (const k in loops) loops[k].set(0); tauMax = 9; }, voices: () => voices };
}
