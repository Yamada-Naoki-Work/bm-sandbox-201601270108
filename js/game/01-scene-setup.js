// ============================================================================
// 01-scene-setup.js
// ビューポート・シーン・カメラ・レンダラー・ライト
// 主な定義: viewportEl, getViewportSize, vpInit, scene, BASE_FOV, camera, PORTRAIT_ASPECT_REF, currentBaseFov, lastHandedSide, LANDSCAPE_RETICLE_OFFSET, LANDSCAPE_DOLLY_SHOULDER, PORTRAIT_DOLLY_SHOULDER, LANDSCAPE_LOOK_LATERAL_FACTOR, PORTRAIT_LOOK_LATERAL_FACTOR, … (+13)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const viewportEl = document.getElementById('viewport');

let replaySimSize = () => null;   // リプレイの計算中だけ、記録したときの画面の大きさを返す（01b-replay.js が差し替える）
function getViewportSize() {
  if (replaySimSize()) return replaySimSize();   // リプレイの計算中は、記録したときの大きさ（01b-replay.js）
  const rect = viewportEl && typeof viewportEl.getBoundingClientRect === 'function'
    ? viewportEl.getBoundingClientRect()
    : null;
  const w = Math.max(1, Math.round((rect && rect.width) || (viewportEl && viewportEl.clientWidth) || window.innerWidth || 390));
  const h = Math.max(1, Math.round((rect && rect.height) || (viewportEl && viewportEl.clientHeight) || window.innerHeight || 844));
  return { w, h };
}

const vpInit = getViewportSize();
const scene = new THREE.Scene();
scene.background = new THREE.Color(bmHex('panel-bg-deep'));
scene.fog = new THREE.FogExp2(bmHex('panel-bg-deep'), 0.0042);

const BASE_FOV = 64;
const camera = new THREE.PerspectiveCamera(BASE_FOV, vpInit.w / vpInit.h, 0.2, 760);
const PORTRAIT_ASPECT_REF = 390 / 844;
let currentBaseFov = BASE_FOV;

// 利き腕状態（武器換装ボタン配置および横画面ドリー・レティクルオフセット共通）
let lastHandedSide = 'RIGHT'; // 'LEFT' | 'RIGHT'
const LANDSCAPE_RETICLE_OFFSET = 0.065; // 右手: 43.5% / 左手: 56.5%（レティクル・曲線HUD・換装ラジアルメニュー共通中心）
const LANDSCAPE_DOLLY_SHOULDER = 2.82;  // 自機を中央からもう一段外側へ寄せる肩越しドリー幅（右手: + / 左手: -）
const PORTRAIT_DOLLY_SHOULDER = 1.84;
const LANDSCAPE_LOOK_LATERAL_FACTOR = 0.74; // ドリー増加時も視線角度差(約1.19°)を据え置きダッシュ時のパース違和感を防止
const PORTRAIT_LOOK_LATERAL_FACTOR = 0.38;
const LANDSCAPE_CAM_DIST_SCALE = 0.71;  // 縦画面での自機の見かけサイズと一致するようわずかに引いた距離倍率
const PORTRAIT_CAM_DIST_SCALE = 1.0;
const LANDSCAPE_CAM_HEIGHT = 3.5;
const PORTRAIT_CAM_HEIGHT = 3.9;

const layoutState = {
  isLandscape: vpInit.w > vpInit.h * 1.08,
  targetReticleFracX: 0.5,
  currentReticleFracX: 0.5
};

function getTargetHandedLayout(w, h) {
  const isLandscape = w > h * 1.08;
  if (!isLandscape) {
    return {
      isLandscape: false,
      hand: lastHandedSide || 'RIGHT',
      shoulder: PORTRAIT_DOLLY_SHOULDER,
      lookLateralFactor: PORTRAIT_LOOK_LATERAL_FACTOR,
      camDistScale: PORTRAIT_CAM_DIST_SCALE,
      camHeight: PORTRAIT_CAM_HEIGHT,
      reticleFracX: 0.5
    };
  }
  const hand = lastHandedSide === 'LEFT' ? 'LEFT' : 'RIGHT';
  const handSign = hand === 'RIGHT' ? 1 : -1;
  return {
    isLandscape: true,
    hand,
    shoulder: handSign * LANDSCAPE_DOLLY_SHOULDER,
    lookLateralFactor: LANDSCAPE_LOOK_LATERAL_FACTOR,
    camDistScale: LANDSCAPE_CAM_DIST_SCALE,
    camHeight: LANDSCAPE_CAM_HEIGHT,
    reticleFracX: 0.5 - handSign * LANDSCAPE_RETICLE_OFFSET
  };
}

function applyCameraReticleViewOffset(w, h) {
  const shiftFrac = 0.5 - layoutState.currentReticleFracX;
  if (Math.abs(shiftFrac) > 0.0004) {
    camera.setViewOffset(w, h, shiftFrac * w, 0, w, h);
  } else if (camera.view && camera.view.enabled) {
    camera.clearViewOffset();
  } else {
    camera.updateProjectionMatrix();
  }
  if (reticleBox) {
    reticleBox.style.left = `${(layoutState.currentReticleFracX * 100).toFixed(3)}%`;
  }
  // 通話テキストHUDの左右中央は、クロスヘアの中心線に揃える（横画面で照準が左右にずれても連動）
  if (commsHud) {
    commsHud.style.left = `${(layoutState.currentReticleFracX * 100).toFixed(3)}%`;
  }
}

function computeOrientationAdjustedFov(aspect) {
  const safeAspect = Math.max(0.35, Number.isFinite(aspect) ? aspect : PORTRAIT_ASPECT_REF);
  // 縦画面基準のアスペクト比から横画面へ回転した際、水平視野が広がりすぎないよう縦基準FOVへ補正
  if (safeAspect <= 1.05) {
    return BASE_FOV;
  }
  const halfVertRad = THREE.MathUtils.degToRad(BASE_FOV * 0.5);
  const tanHalfVert = Math.tan(halfVertRad);
  const landscapeFactor = Math.pow(safeAspect / PORTRAIT_ASPECT_REF, 0.28);
  const adjustedTan = tanHalfVert / THREE.MathUtils.clamp(landscapeFactor, 1.0, 1.55);
  const deg = THREE.MathUtils.radToDeg(2.0 * Math.atan(adjustedTan));
  return THREE.MathUtils.clamp(deg, 46, BASE_FOV);
}

let renderer = null;
const contextOptsList = [
  // preserveDrawingBuffer は使わない（描画結果を読み出す処理が無く、有効だとスマホで毎フレームの転送が増える）
  { antialias: true, alpha: false, powerPreference: 'default' },
  { antialias: false, alpha: false, powerPreference: 'low-power' },
  { antialias: false, alpha: false }
];
for (let i = 0; i < contextOptsList.length && !renderer; i++) {
  try {
    renderer = new THREE.WebGLRenderer(Object.assign({ canvas: threeCanvas }, contextOptsList[i]));
  } catch (_) {}
}
if (!renderer) {
  throw new Error('WebGLRenderer を初期化できませんでした');
}

// ---- 描画解像度の自動調整 ---------------------------------------------------------
// 3D の描画コストは画面の画素数にほぼ比例する（端末の画素密度 2 だと 1 の約 3 倍）。
// フレーム時間を見て、重いときは 3D だけ解像度（ピクセル比）を段階的に下げ、余裕が戻れば上げ直す。
// HUD（overlay2d）は常に端末の画素密度で描くので、文字や線はくっきりしたまま。
//   ・0.5 秒ごとの平均フレーム時間が RENDER_SCALE_SLOW_MS を超えたら 1 段下げる（下限 getRenderScaleMin）
//   ・RENDER_SCALE_FAST_MS 未満が RENDER_SCALE_RAISE_SEC 続いたら 1 段上げる。ただし直前に重くなった段には
//     RENDER_SCALE_CEILING_RESET_SEC の間は戻さない（上げ下げを繰り返して画面がちらつかないように）
//   見た目だけの調整で、シミュレーションには影響しない（テストではフレーム時間が一定なので常に最高解像度）。
// 上限は設定「3Dの解像度」で選ぶ（縦横の割合。LOW 40% / NORMAL 60% / HIGH 80% / ULTRA 100%、既定 NORMAL、端末に保存。2026-12-26 ユーザーの指示）。
//   自動で下げるのは HIGH・ULTRA のときだけで、NORMAL の解像度まで。NORMAL・LOW は固定。
const RENDER_QUALITY = { LOW: 0.4, NORMAL: 0.6, HIGH: 0.8, ULTRA: 1.0 };
const RENDER_QUALITY_KEY = 'bm.renderQuality.v2';
let renderQuality = 'NORMAL';
// v1（00495 まで）の HIGH は 100% だったので、いまの ULTRA に読み替える
try { const old = localStorage.getItem('bm.renderQuality.v1'), q = localStorage.getItem(RENDER_QUALITY_KEY) || (old === 'HIGH' ? 'ULTRA' : old); if (Object.hasOwn(RENDER_QUALITY, q)) renderQuality = q; } catch (_) {}
// 1秒に描く枚数（設定「なめらかさ」。60 / 30、既定 60、端末に保存）。ゲームの進み（SIM_DT）は変わらず、描く回数だけが変わる
//   120Hz などの画面でも 60 が上限。予定の時刻（due）に合わせて描くので、画面の更新間隔が揺れても、割り切れなくても、平均はこの枚数になる
const FRAME_RATE_KEY = 'bm.frameRate.v1';
const frameRate = { fps: 60, due: 0 };
let lowPowerView = false;      // メインメニューの背景に試合を流しているあいだ（01f-title-replay.js）: 設定によらず 30fps・解像度 LOW
const getFrameRateCap = () => (lowPowerView ? 30 : frameRate.fps);
try { if (localStorage.getItem(FRAME_RATE_KEY) === '30') frameRate.fps = 30; } catch (_) {}
function isFrameDue(now) {
  const step = 1000 / getFrameRateCap(), F = frameRate;
  if (now < F.due - step * 0.35 && F.due - now < step * 2) return false;
  F.due = Math.abs(now - F.due) > step ? now + step : F.due + step;
  return true;
}
function getRenderScaleMin() { return Math.min(renderScale.max, Math.min(window.devicePixelRatio || 1, 2) * RENDER_QUALITY.NORMAL); }
const RENDER_SCALE_STEP = 0.25;
const RENDER_SCALE_WINDOW_SEC = 0.5;
const RENDER_SCALE_SLOW_MS = 21.0;      // これより遅い（約 48fps 未満）と下げる
const RENDER_SCALE_FAST_MS = 17.8;      // これより速い（ほぼ 60fps 以上）状態が続くと上げる
const RENDER_SCALE_RAISE_SEC = 4.0;
const RENDER_SCALE_CEILING_RESET_SEC = 30.0;
const RENDER_SCALE_COOLDOWN_SEC = 1.5;  // 解像度を変えた直後は描画バッファの作り直しで一瞬重くなるので測らない
const renderScale = {
  max: 1, current: 1, ceiling: 1,
  windowMs: 0, windowFrames: 0,
  fastSec: 0, sinceDropSec: 0, cooldownSec: 0
};
function getDeviceRenderScaleMax() {
  return Math.min(window.devicePixelRatio || 1, 2) * RENDER_QUALITY[lowPowerView ? 'LOW' : renderQuality];
}
function getRenderPixelRatio() {
  return Math.min(renderScale.current, renderScale.max);
}
function applyRenderScale(value) {
  const v = Math.max(getRenderScaleMin(), Math.min(renderScale.max, value));
  if (Math.abs(v - renderScale.current) < 1e-3) return false;
  renderScale.current = v;
  const { w, h } = getViewportSize();
  renderer.setPixelRatio(v);
  renderer.setSize(w, h, false);
  renderScale.cooldownSec = RENDER_SCALE_COOLDOWN_SEC;
  renderScale.windowMs = 0;
  renderScale.windowFrames = 0;
  return true;
}
// 端末の画素密度が変わったとき（画面の移動・拡大縮小）と、設定を変えたときに上限を合わせ直す
function syncRenderScaleMax() {
  const m = getDeviceRenderScaleMax();
  if (Math.abs(m - renderScale.max) < 1e-3) return;
  const wasMax = renderScale.current >= renderScale.max - 1e-3;
  renderScale.max = m;
  renderScale.ceiling = m;
  renderScale.current = wasMax ? m : Math.min(renderScale.current, m);
}
// frameMs: 前回の描画からの実時間（ミリ秒）。毎フレーム 1 回呼ぶ
function trackRenderScale(frameMs) {
  if (!(frameMs > 0) || frameMs > 250 || document.hidden) return;   // タブ切替・一時停止などの長い空白は数えない
  const sec = frameMs / 1000;
  renderScale.sinceDropSec += sec;
  if (renderScale.sinceDropSec >= RENDER_SCALE_CEILING_RESET_SEC) renderScale.ceiling = renderScale.max;
  if (renderScale.cooldownSec > 0) {
    renderScale.cooldownSec -= sec;
    return;
  }
  renderScale.windowMs += frameMs;
  renderScale.windowFrames++;
  if (renderScale.windowMs < RENDER_SCALE_WINDOW_SEC * 1000) return;
  const avg = renderScale.windowMs / renderScale.windowFrames;
  const windowSec = renderScale.windowMs / 1000;
  renderScale.windowMs = 0;
  renderScale.windowFrames = 0;
  const base = 1000 / getFrameRateCap() - 1000 / 60;      // 30fps にしているときは、その間隔を基準に重さを見る
  if (avg > RENDER_SCALE_SLOW_MS + base) {
    renderScale.fastSec = 0;
    const prev = renderScale.current;
    if (applyRenderScale(prev - RENDER_SCALE_STEP)) {
      renderScale.ceiling = Math.max(renderScale.current, prev - RENDER_SCALE_STEP * 0.5);
      renderScale.sinceDropSec = 0;
    }
  } else if (avg < RENDER_SCALE_FAST_MS + base) {
    renderScale.fastSec += windowSec;
    if (renderScale.fastSec >= RENDER_SCALE_RAISE_SEC) {
      renderScale.fastSec = 0;
      const next = Math.min(renderScale.ceiling, renderScale.current + RENDER_SCALE_STEP);
      if (next > renderScale.current + 1e-3) applyRenderScale(next);
    }
  } else {
    renderScale.fastSec = 0;
  }
}
renderScale.max = getDeviceRenderScaleMax();
renderScale.current = renderScale.max;
renderScale.ceiling = renderScale.max;
renderer.setPixelRatio(renderScale.current);
renderer.setSize(vpInit.w, vpInit.h, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

threeCanvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  showActionFeedback(tx('webgl.waiting'), bmCss('amber-500'), Infinity);
});
threeCanvas.addEventListener('webglcontextrestored', () => {
  resizeViewport();
  showActionFeedback(tx('webgl.restored'), bmCss('emerald-400'), 4);
});

const hemiLight = new THREE.HemisphereLight(bmHex('sky-300'), bmHex('slate-900'), 0.82);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(bmHex('white'), 1.05);
dirLight.position.set(35, 68, 25);
dirLight.castShadow = true;
const shadowSize = Math.min(vpInit.w, vpInit.h) < 768 ? 512 : 1024;
dirLight.shadow.mapSize.set(shadowSize, shadowSize);
dirLight.shadow.camera.near = 10;
dirLight.shadow.camera.far = 260;
dirLight.shadow.camera.left = -95;
dirLight.shadow.camera.right = 95;
dirLight.shadow.camera.top = 95;
dirLight.shadow.camera.bottom = -95;
scene.add(dirLight);
scene.add(dirLight.target);
