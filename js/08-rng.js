// ============================================================================
// 08-rng.js
// 乱数。対人VS で全端末の結果を揃えるため、用途で2系統に分ける。
//   simRandom() : 勝敗に関わる乱数（弾のばらつき、敵AIの射撃間隔など）。試合ごとのシードで決まる
//   fxRandom()  : 見た目だけの乱数（パーティクル、砂煙、効果音のノイズ、通話の選択など）。端末ごとに違ってよい
// Math.random() を直接使わない（build.py が検出して止まる。このファイルの fxRandom だけ例外）。
// 見た目の乱数を simRandom で取ると、描画の有無で消費数が端末ごとに変わり、結果がずれるので注意。
// 主な定義: createRng, simRng, simRandom, fxRandom, makeMatchSeed, setMatchSeed, getMatchSeed
// ============================================================================
'use strict';

// mulberry32: 32bit の状態だけで回せる高速な擬似乱数。状態をそのまま送れば別端末でも同じ列になる
function createRng(seed) {
  let state = seed >>> 0;
  return {
    next() {
      state = (state + 0x6D2B79F5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    getState() { return state >>> 0; },
    setState(s) { state = s >>> 0; }
  };
}

let matchSeed = 1;
const simRng = createRng(matchSeed);

function simRandom() {
  return simRng.next();
}

// エフェクトビューワー（16c-effect-viewer.js）が、毎回同じ見た目にするために差し替える。ふだんは null
let fxRandomSource = null;
function setFxRandomSource(fn) { fxRandomSource = fn; }
function fxRandom() {
  return fxRandomSource ? fxRandomSource() : Math.random();
}

// 新しい試合のシードを作る（ローカルの試合用。対人VS ではホストが作って全員に配る）
function makeMatchSeed() {
  return (Math.floor(fxRandom() * 4294967296) >>> 0) || 1;
}

function setMatchSeed(seed) {
  matchSeed = seed >>> 0;
  simRng.setState(matchSeed);
}

function getMatchSeed() {
  return matchSeed;
}
