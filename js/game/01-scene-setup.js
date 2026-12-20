// ============================================================================
// 01-scene-setup.js
// ビューポート・シーン・カメラ・レンダラー・ライト
// 主な定義: viewportEl, getViewportSize, vpInit, scene, BASE_FOV, camera, PORTRAIT_ASPECT_REF, currentBaseFov, lastHandedSide, LANDSCAPE_RETICLE_OFFSET, LANDSCAPE_DOLLY_SHOULDER, PORTRAIT_DOLLY_SHOULDER, LANDSCAPE_LOOK_LATERAL_FACTOR, PORTRAIT_LOOK_LATERAL_FACTOR, … (+13)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const viewportEl = document.getElementById('viewport');

function getViewportSize() {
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
const LANDSCAPE_DOLLY_SHOULDER = 1.92;  // 自機を中央からもう一段外側へ寄せる肩越しドリー幅（右手: +1.92m / 左手: -1.92m）
const PORTRAIT_DOLLY_SHOULDER = 1.25;
const LANDSCAPE_LOOK_LATERAL_FACTOR = 0.74; // ドリー増加時も視線角度差(約1.19°)を据え置きダッシュ時のパース違和感を防止
const PORTRAIT_LOOK_LATERAL_FACTOR = 0.38;
const LANDSCAPE_CAM_DIST_SCALE = 0.71;  // 縦画面での自機の見かけサイズと一致するようわずかに引いた距離倍率
const PORTRAIT_CAM_DIST_SCALE = 1.0;
const LANDSCAPE_CAM_HEIGHT = 2.38;
const PORTRAIT_CAM_HEIGHT = 2.65;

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
  { antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'default' },
  { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'low-power' },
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

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(vpInit.w, vpInit.h, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

threeCanvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  showActionFeedback(tx('webgl.waiting'), bmCss('amber-500'));
});
threeCanvas.addEventListener('webglcontextrestored', () => {
  resizeViewport();
  showActionFeedback(tx('webgl.restored'), bmCss('emerald-400'));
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
