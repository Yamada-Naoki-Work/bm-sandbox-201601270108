// ============================================================================
// 03-range-visuals.js
// 射程リング・グロー・パルス・三角表示
// 主な定義: rangeVisGroup, RANGE_RING_MID_Y, RANGE_GLOW_BASE_OPACITY, RANGE_GLOW_PEAK_OPACITY, RANGE_GLOW_ENABLED, computeScreenConsistentScale, createRangePulseRing, updateRangePulseRing, createRangeGlowBand, updateRangeGlowBand, rangeSwapPulses, SWAP_PULSE_DURATION, triggerRangeSwapPulse, updateRangeSwapPulses, … (+25)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const rangeVisGroup = new THREE.Group();
const RANGE_RING_MID_Y = 1.15; // 自機モデル高さの中間地点（TORSO_CORE_Y相当）に描画し起伏での視認性を確保
rangeVisGroup.position.y = RANGE_RING_MID_Y;
scene.add(rangeVisGroup);

const RANGE_GLOW_BASE_OPACITY = 0.07;
const RANGE_GLOW_PEAK_OPACITY = 0.20;
const RANGE_GLOW_ENABLED = false;

function computeScreenConsistentScale(ringRadius, radialOffset = 0) {
  let mechObj = null;
  try { mechObj = mech; } catch (_) { mechObj = null; }
  const basePos = (mechObj && mechObj.pos)
    ? mechObj.pos
    : { x: 0, y: 0, z: 0 };
  const refRadius = Math.max(0.15, ringRadius + radialOffset);
  const sampleX = basePos.x + refRadius;
  const sampleY = basePos.y + RANGE_RING_MID_Y + 0.012;
  const sampleZ = basePos.z;
  const camX = (camera && camera.position) ? camera.position.x : 0;
  const camY = (camera && camera.position) ? camera.position.y : 12;
  const camZ = (camera && camera.position) ? camera.position.z : 24;
  const distToCam = Math.max(2.0, Math.hypot(sampleX - camX, sampleY - camY, sampleZ - camZ));
  const fovRad = THREE.MathUtils.degToRad((camera && camera.fov) || BASE_FOV);
  const visibleHeightAtDist = 2.0 * distToCam * Math.tan(fovRad * 0.5);
  const refDist = 28.0;
  const refVisibleHeight = 2.0 * refDist * Math.tan(THREE.MathUtils.degToRad(BASE_FOV * 0.5));
  return THREE.MathUtils.clamp(visibleHeightAtDist / Math.max(1e-4, refVisibleHeight), 0.35, 3.2);
}

// 射程リング実線付近から内側(MAX)/外側(MIN)へ流れながら消える薄いパルス実線
function createRangePulseRing(colorHex, kind = 'MAX') {
  const geo = buildRangeRingGeometry(1.0, kind);
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.0,
    depthWrite: false
  });
  const line = new THREE.LineSegments(geo, mat);
  line.position.y = 0.012;
  line.renderOrder = 3;
  return { line, mat, kind };
}

function updateRangePulseRing(entry, radius, colorHex, visible, elapsedSec, phaseOffset = 0) {
  if (!entry) return;
  const active = Boolean(visible && radius > 0.25);
  entry.line.visible = active;
  if (!active) return;

  entry.mat.color.setHex(colorHex);

  const period = 1.45;
  const t = (((elapsedSec + phaseOffset) % period) + period) % period / period;
  const isInward = entry.kind === 'MAX';
  const screenScale = computeScreenConsistentScale(radius, isInward ? -0.6 : 0.6);
  const travel = THREE.MathUtils.clamp(radius * 0.14, 1.1, 6.5) * screenScale;

  const targetRadius = isInward
    ? Math.max(0.15, radius - 0.12 - t * travel)
    : radius + 0.12 + t * travel;

  const scale = targetRadius / Math.max(0.15, radius);
  entry.line.scale.set(scale, 1.0, scale);

  // 出現直後(t=0)から移動しながら透明度を強めて不可視(0.0)になるループ
  const fadeOut = Math.pow(1.0 - t, 1.85);
  entry.mat.opacity = 0.22 * fadeOut;
}

// リング実線から内側（MAX）または外側（MIN）へ薄く短く減衰する頂点カラー帯を生成
function createRangeGlowBand(colorHex, kind = 'MAX') {
  const isInward = kind === 'MAX';
  const segs = 128;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const colors = new Float32Array((segs + 1) * 2 * 3);
  const indices = [];

  const baseColor = new THREE.Color(colorHex);
  const edgeR = baseColor.r * 0.42;
  const edgeG = baseColor.g * 0.42;
  const edgeB = baseColor.b * 0.42;

  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const vBase = i * 2 * 3;
    const cBase = vBase;

    // i*2: 実線側 (r = 0.0), i*2+1: 減衰端 (r = 1.0)
    positions[vBase] = cosA * 0.0;
    positions[vBase + 1] = 0.0;
    positions[vBase + 2] = sinA * 0.0;

    positions[vBase + 3] = cosA * 1.0;
    positions[vBase + 4] = 0.0;
    positions[vBase + 5] = sinA * 1.0;

    colors[cBase] = edgeR;
    colors[cBase + 1] = edgeG;
    colors[cBase + 2] = edgeB;

    colors[cBase + 3] = 0.0;
    colors[cBase + 4] = 0.0;
    colors[cBase + 5] = 0.0;

    if (i < segs) {
      const i0 = i * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      if (isInward) {
        indices.push(i0, i2, i1, i1, i2, i3);
      } else {
        indices.push(i0, i1, i2, i1, i3, i2);
      }
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: RANGE_GLOW_BASE_OPACITY,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.008;
  mesh.renderOrder = 2;
  return { mesh, mat, geo, kind };
}

function updateRangeGlowBand(entry, radius, colorHex, visible = true) {
  if (!entry) return;
  if (!RANGE_GLOW_ENABLED) {
    entry.mesh.visible = false;
    return;
  }
  entry.mesh.visible = Boolean(visible && radius > 0.25);
  if (!entry.mesh.visible) return;

  const baseColor = new THREE.Color(colorHex);
  const edgeR = baseColor.r * 0.42;
  const edgeG = baseColor.g * 0.42;
  const edgeB = baseColor.b * 0.42;

  const isInward = entry.kind === 'MAX';
  const screenScale = computeScreenConsistentScale(radius, isInward ? -0.5 : 0.5);
  const span = THREE.MathUtils.clamp(radius * 0.0425, 0.55, 2.2) * screenScale;
  const rSolid = Math.max(0.05, radius);
  const rEnd = isInward
    ? Math.max(0.05, radius - span)
    : radius + span;

  const segs = 128;
  const posAttr = entry.geo.getAttribute('position');
  const colAttr = entry.geo.getAttribute('color');
  const pArr = posAttr.array;
  const cArr = colAttr.array;

  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);
    const idx = i * 6;

    pArr[idx] = cosA * rSolid;
    pArr[idx + 1] = 0.0;
    pArr[idx + 2] = sinA * rSolid;

    pArr[idx + 3] = cosA * rEnd;
    pArr[idx + 4] = 0.0;
    pArr[idx + 5] = sinA * rEnd;

    cArr[idx] = edgeR;
    cArr[idx + 1] = edgeG;
    cArr[idx + 2] = edgeB;

    cArr[idx + 3] = 0.0;
    cArr[idx + 4] = 0.0;
    cArr[idx + 5] = 0.0;
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  entry.geo.computeBoundingSphere();
}

const rangeSwapPulses = [];
const SWAP_PULSE_DURATION = 1.0;

function triggerRangeSwapPulse(armKey, weaponKey) {
  const w = WEAPONS[weaponKey];
  if (!w) return;

  const maxR = Math.max(1.0, w.maxRange || 10.0);
  const minR = Math.max(0.0, Math.min(maxR - 0.25, w.minRange || 0.0));

  const group = new THREE.Group();
  group.position.set(mech.pos.x, mech.pos.y + RANGE_RING_MID_Y, mech.pos.z);

  const bandInner = minR > 0.05 ? minR : 0.05;
  const bandGeo = new THREE.RingGeometry(bandInner, maxR, 96);
  const bandMat = new THREE.MeshBasicMaterial({
    color: w.color,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.30,
    depthWrite: false
  });
  const bandMesh = new THREE.Mesh(bandGeo, bandMat);
  bandMesh.rotation.x = -Math.PI / 2;
  group.add(bandMesh);

  const ringGeo = new THREE.RingGeometry(Math.max(0.05, maxR - 0.75), maxR, 96);
  const ringMat = new THREE.MeshBasicMaterial({
    color: w.color,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.96,
    depthWrite: false
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.015;
  group.add(ringMesh);

  group.scale.set(0.02, 1.0, 0.02);
  scene.add(group);

  rangeSwapPulses.push({
    armKey,
    elapsed: 0,
    duration: SWAP_PULSE_DURATION,
    group,
    bandMesh,
    bandMat,
    bandGeo,
    ringMesh,
    ringMat,
    ringGeo
  });
}

function updateRangeSwapPulses(dt) {
  for (let i = rangeSwapPulses.length - 1; i >= 0; i--) {
    const p = rangeSwapPulses[i];
    p.elapsed += dt;
    const t = THREE.MathUtils.clamp(p.elapsed / p.duration, 0, 1);

    if (t >= 1.0 || mech.isDestroyed) {
      scene.remove(p.group);
      p.bandGeo.dispose();
      p.bandMat.dispose();
      p.ringGeo.dispose();
      p.ringMat.dispose();
      rangeSwapPulses.splice(i, 1);
      continue;
    }

    // 0.0〜0.55 で地面にリングを広げ、0.55〜1.0 で塗りつぶし範囲をフェードアウト
    const expandT = THREE.MathUtils.clamp(t / 0.55, 0, 1);
    const easeOut = 1.0 - Math.pow(1.0 - expandT, 3);
    const scaleXZ = 0.02 + 0.98 * easeOut;

    const fadeT = t <= 0.55 ? 0 : (t - 0.55) / 0.45;
    const bandAlpha = t <= 0.55 ? 0.30 : (1.0 - fadeT) * 0.30;
    const ringAlpha = t <= 0.55 ? 0.96 : (1.0 - fadeT * 0.82) * 0.96;

    p.group.position.set(mech.pos.x, mech.pos.y + RANGE_RING_MID_Y, mech.pos.z);
    p.group.scale.set(scaleXZ, 1.0, scaleXZ);
    p.bandMat.opacity = bandAlpha;
    p.ringMat.opacity = ringAlpha;
  }
}

function clearRangeSwapPulses() {
  for (let i = rangeSwapPulses.length - 1; i >= 0; i--) {
    const p = rangeSwapPulses[i];
    scene.remove(p.group);
    p.bandGeo.dispose();
    p.bandMat.dispose();
    p.ringGeo.dispose();
    p.ringMat.dispose();
  }
  rangeSwapPulses.length = 0;
}

function buildCircleLoopPoints(radius, segs = 128) {
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  return pts;
}

// 塗りつぶしを使わず、最大射程＝連続リング＋内側三角、最低射程＝連続リング＋外側三角で判別する
function buildRangeRingGeometry(radius, kind = 'MAX') {
  const pts = [];
  const segs = 128;

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    pts.push(
      new THREE.Vector3(Math.cos(a0) * radius, 0, Math.sin(a0) * radius),
      new THREE.Vector3(Math.cos(a1) * radius, 0, Math.sin(a1) * radius)
    );
  }

  return new THREE.BufferGeometry().setFromPoints(pts);
}

// カメラ正面方向へ追従する鋭角二等辺三角形（半透明塗りつぶし・武器カラー）を生成する
function createRangeTriangleMesh(colorHex, kind = 'MAX') {
  const baseLen = 1.3;
  const height = 4.4;
  const halfBase = baseLen * 0.5;

  // ローカル座標系で +Z を「リング外側」、-Z を「リング内側」とする
  const geo = new THREE.BufferGeometry();
  const verts = kind === 'MAX'
    ? new Float32Array([
        -halfBase, 0, 0,
         halfBase, 0, 0,
         0,        0, -height
      ])
    : new Float32Array([
        -halfBase, 0, 0,
         halfBase, 0, 0,
         0,        0, height
      ]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.225,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, mat, geo };
}

function updateRangeTrianglePlacement(entry, radius, kind, camForwardXZ) {
  if (!entry || !entry.mesh || !entry.mesh.visible) return;
  const dirX = camForwardXZ.x;
  const dirZ = camForwardXZ.z;
  const isMax = kind === 'MAX';

  // カメラからリング上の三角形位置までの距離とFOVから、画面上で一定サイズになるスケールを算出
  const radialOffset = isMax ? (radius - 0.25) : (radius + 0.25);
  const triWorldX = mech.pos.x + dirX * radialOffset;
  const triWorldZ = mech.pos.z + dirZ * radialOffset;
  const triWorldY = mech.pos.y + RANGE_RING_MID_Y + 0.015;
  const distToCam = Math.max(
    2.0,
    Math.hypot(triWorldX - camera.position.x, triWorldY - camera.position.y, triWorldZ - camera.position.z)
  );
  const fovRad = THREE.MathUtils.degToRad(camera.fov || BASE_FOV);
  const visibleHeightAtDist = 2.0 * distToCam * Math.tan(fovRad * 0.5);
  const desiredWorldHeight = visibleHeightAtDist * 0.052;
  const baseHeight = 4.4;
  const scale = THREE.MathUtils.clamp(desiredWorldHeight / baseHeight, 0.22, 6.5);

  entry.mesh.position.set(dirX * radialOffset, 0.015, dirZ * radialOffset);
  entry.mesh.scale.set(scale, 1, scale);

  // 三角形のローカル頂点は MAX=-Z（内側）、MIN=+Z（外側）なので、
  // カメラ正面方向(dirX, dirZ)を向く outAngle = atan2(dirX, dirZ) をそのまま適用する
  const outAngle = Math.atan2(dirX, dirZ);
  entry.mesh.rotation.y = outAngle;
}

const leftOuterMat = new THREE.LineBasicMaterial({ color: bmHex('orange-500'), transparent: false, opacity: 1.0 });
let leftOuterLine = new THREE.LineSegments(buildRangeRingGeometry(15.0, 'MAX'), leftOuterMat);
rangeVisGroup.add(leftOuterLine);
const leftOuterGlow = createRangeGlowBand(bmHex('orange-500'), 'MAX');
leftOuterGlow.mesh.visible = false;
rangeVisGroup.add(leftOuterGlow.mesh);
const leftOuterTri = createRangeTriangleMesh(bmHex('orange-500'), 'MAX');
rangeVisGroup.add(leftOuterTri.mesh);
const leftOuterPulse = createRangePulseRing(bmHex('orange-500'), 'MAX');
rangeVisGroup.add(leftOuterPulse.line);

const leftInnerMat = new THREE.LineBasicMaterial({ color: bmHex('orange-500'), transparent: false, opacity: 1.0 });
let leftInnerLine = new THREE.LineSegments(buildRangeRingGeometry(0.5, 'MIN'), leftInnerMat);
leftInnerLine.visible = false;
rangeVisGroup.add(leftInnerLine);
const leftInnerGlow = createRangeGlowBand(bmHex('orange-500'), 'MIN');
leftInnerGlow.mesh.visible = false;
rangeVisGroup.add(leftInnerGlow.mesh);
const leftInnerTri = createRangeTriangleMesh(bmHex('orange-500'), 'MIN');
leftInnerTri.mesh.visible = false;
rangeVisGroup.add(leftInnerTri.mesh);
const leftInnerPulse = createRangePulseRing(bmHex('orange-500'), 'MIN');
leftInnerPulse.line.visible = false;
rangeVisGroup.add(leftInnerPulse.line);

const rightOuterMat = new THREE.LineBasicMaterial({ color: bmHex('sky-400'), transparent: false, opacity: 1.0 });
let rightOuterLine = new THREE.LineSegments(buildRangeRingGeometry(54.0, 'MAX'), rightOuterMat);
rightOuterLine.position.y = 0.01;
rangeVisGroup.add(rightOuterLine);
const rightOuterGlow = createRangeGlowBand(bmHex('sky-400'), 'MAX');
rightOuterGlow.mesh.visible = false;
rangeVisGroup.add(rightOuterGlow.mesh);
const rightOuterTri = createRangeTriangleMesh(bmHex('sky-400'), 'MAX');
rangeVisGroup.add(rightOuterTri.mesh);
const rightOuterPulse = createRangePulseRing(bmHex('sky-400'), 'MAX');
rangeVisGroup.add(rightOuterPulse.line);

const rightInnerMat = new THREE.LineBasicMaterial({ color: bmHex('sky-400'), transparent: false, opacity: 1.0 });
let rightInnerLine = new THREE.LineSegments(buildRangeRingGeometry(0.5, 'MIN'), rightInnerMat);
rightInnerLine.position.y = 0.01;
rightInnerLine.visible = false;
rangeVisGroup.add(rightInnerLine);
const rightInnerGlow = createRangeGlowBand(bmHex('sky-400'), 'MIN');
rightInnerGlow.mesh.visible = false;
rangeVisGroup.add(rightInnerGlow.mesh);
const rightInnerTri = createRangeTriangleMesh(bmHex('sky-400'), 'MIN');
rightInnerTri.mesh.visible = false;
rangeVisGroup.add(rightInnerTri.mesh);
const rightInnerPulse = createRangePulseRing(bmHex('sky-400'), 'MIN');
rightInnerPulse.line.visible = false;
rangeVisGroup.add(rightInnerPulse.line);
