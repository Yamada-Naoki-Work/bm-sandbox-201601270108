// ============================================================================
// 06-world-effects.js
// 予測線・ロックオンリング・蒸気トレイル・パーティクル・ワールドラベル
// 主な定義: leftPredMat, leftPredLine, rightPredMat, rightPredLine, lockGroundRingMat, lockGroundRing, routeLine, targetRing, slashArcMesh, slashEffectTimer, vaporTrails, _tmpWorldAnchor, createVaporTrail, createFighterMechTrailSet, … (+16)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const leftPredMat = new THREE.LineBasicMaterial({ color: bmHex('sky-400'), transparent: true, opacity: 0.78 });
const leftPredLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), leftPredMat);
leftPredLine.visible = false;
scene.add(leftPredLine);

const rightPredMat = new THREE.LineBasicMaterial({ color: bmHex('blue-400'), transparent: true, opacity: 0.78 });
const rightPredLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), rightPredMat);
rightPredLine.visible = false;
scene.add(rightPredLine);

const lockGroundRingMat = new THREE.MeshBasicMaterial({ color: bmHex('sky-400'), side: THREE.DoubleSide, transparent: true, opacity: 0.82 });
const lockGroundRing = new THREE.Mesh(new THREE.RingGeometry(1.45, 1.85, 32), lockGroundRingMat);
lockGroundRing.rotation.x = -Math.PI / 2;
lockGroundRing.position.y = 0.08;
lockGroundRing.visible = false;
scene.add(lockGroundRing);

const routeLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: bmHex('emerald-400') }));
routeLine.visible = false;
scene.add(routeLine);

// 経路線の頂点を、ジオメトリを作り直さずに更新する（頂点バッファは必要に応じて拡張）
let routeLineCapacity = 0;
function updateRouteLine(startPos, waypoints) {
  const count = 1 + waypoints.length;
  const geo = routeLine.geometry;
  if (count > routeLineCapacity) {
    routeLineCapacity = Math.max(32, count * 2);
    geo.dispose();
    routeLine.geometry = new THREE.BufferGeometry();
    routeLine.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(routeLineCapacity * 3), 3));
  }
  const attr = routeLine.geometry.attributes.position;
  const arr = attr.array;
  arr[0] = startPos.x; arr[1] = startPos.y + 0.24; arr[2] = startPos.z;
  for (let i = 0; i < waypoints.length; i++) {
    const w = waypoints[i];
    arr[(i + 1) * 3] = w.x; arr[(i + 1) * 3 + 1] = w.y + 0.24; arr[(i + 1) * 3 + 2] = w.z;
  }
  attr.needsUpdate = true;
  routeLine.geometry.setDrawRange(0, count);
  routeLine.frustumCulled = false;
}

const targetRing = new THREE.Mesh(
  new THREE.RingGeometry(0.65, 1.05, 24),
  new THREE.MeshBasicMaterial({ color: bmHex('emerald-400'), side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
);
targetRing.rotation.x = -Math.PI / 2;
targetRing.position.y = 0.06;
targetRing.visible = false;
scene.add(targetRing);

const slashArcMesh = new THREE.Mesh(
  new THREE.RingGeometry(1.2, 3.6, 24, 1, -Math.PI * 0.45, Math.PI * 0.9),
  new THREE.MeshBasicMaterial({ color: bmHex('orange-500'), side: THREE.DoubleSide, transparent: true, opacity: 0 })
);
slashArcMesh.rotation.x = -Math.PI / 2;
scene.add(slashArcMesh);
let slashEffectTimer = 0;

const vaporTrails = [];
const _tmpWorldAnchor = new THREE.Vector3();

function createVaporTrail(opts = {}) {
  const maxPoints = opts.maxPoints || 20;
  const minRecordDist = opts.minRecordDist || 0.28;
  const lifetime = opts.lifetime || 0.36;
  const colorHex = opts.color !== undefined ? opts.color : bmHex('slate-300');
  const baseOpacity = opts.opacity !== undefined ? opts.opacity : 0.24;
  const lineWidth = opts.lineWidth || 1.2;

  const quadCount = Math.max(1, maxPoints - 1);
  const positions = new Float32Array(quadCount * 6 * 3);
  const colors = new Float32Array(quadCount * 6 * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.frustumCulled = false;

  const mat = new THREE.MeshBasicMaterial({
    color: bmHex('white'),
    vertexColors: true,
    transparent: true,
    opacity: baseOpacity,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxPoints * 3), 3));
  lineGeo.setDrawRange(0, 0);
  const lineMat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: Math.min(0.32, baseOpacity * 0.85),
    depthWrite: false
  });
  const lineMesh = new THREE.Line(lineGeo, lineMat);
  lineMesh.visible = false;
  lineMesh.frustumCulled = false;
  scene.add(lineMesh);

  const trail = {
    points: [],
    maxPoints,
    minRecordDist,
    lifetime,
    baseColor: new THREE.Color(colorHex),
    baseOpacity,
    width: Math.max(0.018, lineWidth * 0.026),
    detached: false,
    dead: false,
    mesh,
    geo,
    mat,
    lineMesh,
    lineGeo,
    lineMat
  };
  vaporTrails.push(trail);
  return trail;
}

function createFighterMechTrailSet(isPlayer) {
  const tipColor = isPlayer ? bmHex('sky-200') : bmHex('red-200');
  const rootColor = isPlayer ? bmHex('slate-400') : 0xd6a3a3;
  const nozzleColor = isPlayer ? bmHex('sky-300') : bmHex('orange-300');
  return {
    leftTip: createVaporTrail({
      maxPoints: 24,
      minRecordDist: 0.28,
      lifetime: 0.42,
      color: tipColor,
      opacity: isPlayer ? 0.28 : 0.18,
      lineWidth: isPlayer ? 1.35 : 1.0
    }),
    rightTip: createVaporTrail({
      maxPoints: 24,
      minRecordDist: 0.28,
      lifetime: 0.42,
      color: tipColor,
      opacity: isPlayer ? 0.28 : 0.18,
      lineWidth: isPlayer ? 1.35 : 1.0
    }),
    leftRoot: createVaporTrail({
      maxPoints: 18,
      minRecordDist: 0.34,
      lifetime: 0.30,
      color: rootColor,
      opacity: isPlayer ? 0.18 : 0.12,
      lineWidth: isPlayer ? 1.0 : 0.8
    }),
    rightRoot: createVaporTrail({
      maxPoints: 18,
      minRecordDist: 0.34,
      lifetime: 0.30,
      color: rootColor,
      opacity: isPlayer ? 0.18 : 0.12,
      lineWidth: isPlayer ? 1.0 : 0.8
    }),
    leftNozzle: createVaporTrail({
      maxPoints: 16,
      minRecordDist: 0.30,
      lifetime: 0.25,
      color: nozzleColor,
      opacity: isPlayer ? 0.22 : 0.14,
      lineWidth: isPlayer ? 1.05 : 0.8
    }),
    rightNozzle: createVaporTrail({
      maxPoints: 16,
      minRecordDist: 0.30,
      lifetime: 0.25,
      color: nozzleColor,
      opacity: isPlayer ? 0.22 : 0.14,
      lineWidth: isPlayer ? 1.05 : 0.8
    })
  };
}

function getTrailSetList(trailSet) {
  if (!trailSet) return [];
  return [
    trailSet.leftTip,
    trailSet.rightTip,
    trailSet.leftRoot,
    trailSet.rightRoot,
    trailSet.leftNozzle,
    trailSet.rightNozzle
  ].filter(Boolean);
}

function updateFighterMechTrails(rig, trailSet, opts) {
  if (!rig || !trailSet) return;
  rig.root.updateMatrixWorld(true);
  const anchors = rig.trailAnchors || {};

  const recordAnchor = (trail, anchorObj, active) => {
    if (!trail || !anchorObj) return;
    anchorObj.getWorldPosition(_tmpWorldAnchor);
    appendVaporTrailPoint(trail, _tmpWorldAnchor, active);
  };

  recordAnchor(trailSet.leftTip, anchors.leftTip, opts.wingtipActive);
  recordAnchor(trailSet.rightTip, anchors.rightTip, opts.wingtipActive);
  recordAnchor(trailSet.leftRoot, anchors.leftRoot, opts.strakeActive);
  recordAnchor(trailSet.rightRoot, anchors.rightRoot, opts.strakeActive);
  recordAnchor(trailSet.leftNozzle, anchors.leftNozzle, opts.exhaustActive);
  recordAnchor(trailSet.rightNozzle, anchors.rightNozzle, opts.exhaustActive);
}

function rebuildVaporTrailGeometry(trail, camPos) {
  const pts = trail.points;
  if (!pts || pts.length < 2) {
    trail.mesh.visible = false;
    trail.lineMesh.visible = false;
    return;
  }

  const n = pts.length;
  const posAttr = trail.geo.getAttribute('position');
  const colAttr = trail.geo.getAttribute('color');
  const pArr = posAttr.array;
  const cArr = colAttr.array;

  let vIdx = 0;
  const segCount = Math.min(n - 1, trail.maxPoints - 1);
  const startIdx = (n - 1) - segCount;

  for (let i = startIdx; i < n - 1; i++) {
    const pA = pts[i];
    const pB = pts[i + 1];
    const ageFactorA = Math.pow(THREE.MathUtils.clamp(1.0 - pA.age / trail.lifetime, 0, 1), 1.45);
    const ageFactorB = Math.pow(THREE.MathUtils.clamp(1.0 - pB.age / trail.lifetime, 0, 1), 1.45);
    const spanFactorA = (i - startIdx) / Math.max(1, segCount);
    const spanFactorB = (i + 1 - startIdx) / Math.max(1, segCount);
    const wA = trail.width * ageFactorA * (0.15 + 0.85 * spanFactorA);
    const wB = trail.width * ageFactorB * (0.15 + 0.85 * spanFactorB);

    const dx = pB.pos.x - pA.pos.x;
    const dy = pB.pos.y - pA.pos.y;
    const dz = pB.pos.z - pA.pos.z;
    const segLenSq = dx * dx + dy * dy + dz * dz;
    if (segLenSq < 1e-8) continue;

    const midX = (pA.pos.x + pB.pos.x) * 0.5;
    const midY = (pA.pos.y + pB.pos.y) * 0.5;
    const midZ = (pA.pos.z + pB.pos.z) * 0.5;
    const vx = camPos.x - midX;
    const vy = camPos.y - midY;
    const vz = camPos.z - midZ;

    let sx = dy * vz - dz * vy;
    let sy = dz * vx - dx * vz;
    let sz = dx * vy - dy * vx;
    const sLen = Math.hypot(sx, sy, sz);
    if (sLen > 1e-6) {
      sx /= sLen;
      sy /= sLen;
      sz /= sLen;
    } else {
      sx = 0; sy = 1; sz = 0;
    }

    const ax0 = pA.pos.x - sx * wA, ay0 = pA.pos.y - sy * wA, az0 = pA.pos.z - sz * wA;
    const ax1 = pA.pos.x + sx * wA, ay1 = pA.pos.y + sy * wA, az1 = pA.pos.z + sz * wA;
    const bx0 = pB.pos.x - sx * wB, by0 = pB.pos.y - sy * wB, bz0 = pB.pos.z - sz * wB;
    const bx1 = pB.pos.x + sx * wB, by1 = pB.pos.y + sy * wB, bz1 = pB.pos.z + sz * wB;

    const rA = trail.baseColor.r * ageFactorA * 0.78;
    const gA = trail.baseColor.g * ageFactorA * 0.78;
    const bA = trail.baseColor.b * ageFactorA * 0.78;
    const rB = trail.baseColor.r * ageFactorB * 0.78;
    const gB = trail.baseColor.g * ageFactorB * 0.78;
    const bB = trail.baseColor.b * ageFactorB * 0.78;

    pArr[vIdx] = ax0; pArr[vIdx + 1] = ay0; pArr[vIdx + 2] = az0;
    cArr[vIdx] = rA;  cArr[vIdx + 1] = gA;  cArr[vIdx + 2] = bA;
    vIdx += 3;
    pArr[vIdx] = bx0; pArr[vIdx + 1] = by0; pArr[vIdx + 2] = bz0;
    cArr[vIdx] = rB;  cArr[vIdx + 1] = gB;  cArr[vIdx + 2] = bB;
    vIdx += 3;
    pArr[vIdx] = bx1; pArr[vIdx + 1] = by1; pArr[vIdx + 2] = bz1;
    cArr[vIdx] = rB;  cArr[vIdx + 1] = gB;  cArr[vIdx + 2] = bB;
    vIdx += 3;

    pArr[vIdx] = ax0; pArr[vIdx + 1] = ay0; pArr[vIdx + 2] = az0;
    cArr[vIdx] = rA;  cArr[vIdx + 1] = gA;  cArr[vIdx + 2] = bA;
    vIdx += 3;
    pArr[vIdx] = bx1; pArr[vIdx + 1] = by1; pArr[vIdx + 2] = bz1;
    cArr[vIdx] = rB;  cArr[vIdx + 1] = gB;  cArr[vIdx + 2] = bB;
    vIdx += 3;
    pArr[vIdx] = ax1; pArr[vIdx + 1] = ay1; pArr[vIdx + 2] = az1;
    cArr[vIdx] = rA;  cArr[vIdx + 1] = gA;  cArr[vIdx + 2] = bA;
    vIdx += 3;
  }

  const triCount = vIdx / 3;
  trail.geo.setDrawRange(0, triCount);
  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  trail.mesh.visible = triCount > 0;

  if (triCount > 0) {
    // 事前確保したバッファを書き換える（毎フレームの BufferGeometry 再生成を廃止）
    const lineAttr = trail.lineGeo.getAttribute('position');
    const lArr = lineAttr.array;
    let li = 0;
    for (let i = startIdx; i < n; i++) {
      const lp = pts[i].pos;
      lArr[li++] = lp.x;
      lArr[li++] = lp.y;
      lArr[li++] = lp.z;
    }
    trail.lineGeo.setDrawRange(0, n - startIdx);
    lineAttr.needsUpdate = true;
    trail.lineMesh.visible = true;
  } else {
    trail.lineMesh.visible = false;
  }
}

function appendVaporTrailPoint(trail, worldPos, active = true) {
  if (!trail || trail.dead) return;
  if (active) {
    const last = trail.points[trail.points.length - 1];
    if (!last || last.pos.distanceToSquared(worldPos) >= trail.minRecordDist * trail.minRecordDist) {
      trail.points.push({ pos: worldPos.clone(), age: 0 });
      if (trail.points.length > trail.maxPoints) {
        trail.points.shift();
      }
    } else if (last) {
      last.pos.lerp(worldPos, 0.35);
    }
  }
}

function releaseVaporTrail(trail) {
  if (!trail || trail.dead) return;
  trail.detached = true;
}

function disposeVaporTrail(trail) {
  if (!trail) return;
  trail.dead = true;
  scene.remove(trail.mesh);
  scene.remove(trail.lineMesh);
  trail.geo.dispose();
  trail.mat.dispose();
  trail.lineGeo.dispose();
  trail.lineMat.dispose();
}

function clearAllVaporTrails() {
  for (let i = vaporTrails.length - 1; i >= 0; i--) {
    disposeVaporTrail(vaporTrails[i]);
  }
  vaporTrails.length = 0;
}

function updateVaporTrails(dt, camPos) {
  for (let i = vaporTrails.length - 1; i >= 0; i--) {
    const tr = vaporTrails[i];
    if (tr.dead) {
      vaporTrails.splice(i, 1);
      continue;
    }
    for (let j = tr.points.length - 1; j >= 0; j--) {
      tr.points[j].age += dt;
      if (tr.points[j].age >= tr.lifetime) {
        tr.points.splice(j, 1);
      }
    }
    if (tr.detached && tr.points.length < 2) {
      disposeVaporTrail(tr);
      vaporTrails.splice(i, 1);
      continue;
    }
    rebuildVaporTrailGeometry(tr, camPos);
  }
}

const particles = [];
const particleGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);

// パーティクルの材質は使い回す（爆発のたびに数十個を作って捨てない）
const particleMatPool = [];
function acquireParticleMaterial(colorHex) {
  const mat = particleMatPool.pop() || new THREE.MeshBasicMaterial({ transparent: true });
  mat.color.setHex(colorHex);
  mat.opacity = 1.0;
  return mat;
}
function releaseParticleMaterial(mat) {
  particleMatPool.push(mat);
}

function spawnParticles(pos, velBase, colorHex, count, spread = 5) {
  for (let i = 0; i < count; i++) {
    const mat = acquireParticleMaterial(colorHex);
    const mesh = new THREE.Mesh(particleGeo, mat);
    mesh.position.copy(pos);
    mesh.position.x += (Math.random() - 0.5) * 0.5;
    mesh.position.y += 0.4 + Math.random() * 0.8;
    mesh.position.z += (Math.random() - 0.5) * 0.5;
    scene.add(mesh);

    particles.push({
      mesh,
      vx: velBase.x + (Math.random() - 0.5) * spread,
      vy: velBase.y + Math.random() * (spread * 0.7),
      vz: velBase.z + (Math.random() - 0.5) * spread,
      life: 0.25 + Math.random() * 0.25,
      maxLife: 0.5
    });
  }
}

const floatingLabels = [];
const hitIndicators = [];
const DESTROY_FLASH_DURATION = 0.65;
let destroyFlashTimer = 0;

function addWorldLabel(worldPos, text, color = bmCss('amber-400'), scale = 1.0) {
  floatingLabels.push({
    pos: worldPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.7, (Math.random() - 0.5) * 0.6)),
    text,
    color,
    scale,
    vy: 1.8,
    life: 0.85,
    maxLife: 0.85
  });
}
