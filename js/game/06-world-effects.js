// ============================================================================
// 06-world-effects.js
// 予測線・ロックオンリング・蒸気トレイル・パーティクル・ワールドラベル
// 主な定義: spawnParticles, spawnRadialParticles, leftPredMat, leftPredLine, rightPredMat, rightPredLine, slashArcMesh, slashEffectTimer, vaporTrails, _tmpWorldAnchor, createVaporTrail, createFighterMechTrailSet, … (+16)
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

const slashArcMesh = new THREE.Mesh(
  new THREE.RingGeometry(1.2 * MESSIAH_SIZE, 3.6 * MESSIAH_SIZE, 24, 1, -Math.PI * 0.45, Math.PI * 0.9),
  new THREE.MeshBasicMaterial({ color: bmHex('orange-500'), side: THREE.DoubleSide, transparent: true, opacity: 0 })
);
slashArcMesh.rotation.x = -Math.PI / 2;
scene.add(slashArcMesh);
let slashEffectTimer = 0;
let slashArcMech = null;   // 斬撃の弧を出す機体（null = 自機。エフェクトビューワーが使う）

const vaporTrails = [];
const _tmpWorldAnchor = new THREE.Vector3();

function createVaporTrail(opts = {}) {
  const maxPoints = opts.maxPoints || 20;
  const minRecordDist = opts.minRecordDist || 0.28;
  const lifetime = opts.lifetime || 0.36;
  const colorHex = opts.color !== undefined ? opts.color : bmHex('slate-300');
  const baseOpacity = opts.opacity !== undefined ? opts.opacity : 0.24;
  const lineWidth = opts.lineWidth || 1.2;
  // additive: 加算合成で光らせる（弾の尾など）。尾の先へは暗く＝透明になる。通常の合成では尾の色の明るさを 0.78 倍に抑える
  const additive = opts.additive === true;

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
    side: THREE.DoubleSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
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
    opacity: additive ? baseOpacity * 0.85 : Math.min(0.32, baseOpacity * 0.85),
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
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
    colorGain: additive ? 1.0 : 0.78,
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

    const rA = trail.baseColor.r * ageFactorA * trail.colorGain;
    const gA = trail.baseColor.g * ageFactorA * trail.colorGain;
    const bA = trail.baseColor.b * ageFactorA * trail.colorGain;
    const rB = trail.baseColor.r * ageFactorB * trail.colorGain;
    const gB = trail.baseColor.g * ageFactorB * trail.colorGain;
    const bB = trail.baseColor.b * ageFactorB * trail.colorGain;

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

// ---- 火花・炎の粒（パーティクル）--------------------------------------------------
// 粒は 1 つの InstancedMesh にまとめて 1 回で描く（以前は粒ごとに Mesh を作っていて、爆発 1 回で百回以上の描画が増えていた）。
// 加算合成なので、色に「残り寿命の割合」を掛けると不透明度を下げたのと同じ見た目になる。
// particles[] は粒のデータ（位置 x,y,z・速度 vx,vy,vz・色 r,g,b・寿命）。描画用の行列と色は syncParticleInstances で書き込む。
const MAX_PARTICLES = 720;
const particles = [];
const particleGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
const particleMat = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  transparent: true,
  blending: THREE.AdditiveBlending,
  depthWrite: false
});
const particleMesh = new THREE.InstancedMesh(particleGeo, particleMat, MAX_PARTICLES);
particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
particleMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
particleMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
particleMesh.frustumCulled = false;   // 粒は画面中に散らばるので、まとめた形の外枠では判定できない
particleMesh.count = 0;
scene.add(particleMesh);
const particleTmpColor = new THREE.Color();

function pushParticle(x, y, z, vx, vy, vz, colorHex, life, maxLife, size) {
  if (particles.length >= MAX_PARTICLES) return;   // 上限を超えた分は出さない（見た目だけなので問題ない）
  particleTmpColor.setHex(colorHex);
  particles.push({
    x, y, z, vx, vy, vz,
    r: particleTmpColor.r, g: particleTmpColor.g, b: particleTmpColor.b,
    life, maxLife, size
  });
}

// 生きている粒を InstancedMesh に書き込む（位置・大きさ・色×残り寿命）
function syncParticleInstances() {
  const n = particles.length;
  const m = particleMesh.instanceMatrix.array;
  const c = particleMesh.instanceColor.array;
  for (let i = 0; i < n; i++) {
    const pt = particles[i];
    const ratio = Math.min(1, Math.max(0, pt.life / pt.maxLife));
    const sc = (0.4 + ratio * 0.9) * (pt.size || 1);
    const o = i * 16;
    m[o] = sc;  m[o + 1] = 0;  m[o + 2] = 0;  m[o + 3] = 0;
    m[o + 4] = 0;  m[o + 5] = sc;  m[o + 6] = 0;  m[o + 7] = 0;
    m[o + 8] = 0;  m[o + 9] = 0;  m[o + 10] = sc;  m[o + 11] = 0;
    m[o + 12] = pt.x;  m[o + 13] = pt.y;  m[o + 14] = pt.z;  m[o + 15] = 1;
    const k = i * 3;
    c[k] = pt.r * ratio;  c[k + 1] = pt.g * ratio;  c[k + 2] = pt.b * ratio;
  }
  particleMesh.count = n;
  particleMesh.visible = n > 0;
  if (n > 0) {
    particleMesh.instanceMatrix.needsUpdate = true;
    particleMesh.instanceColor.needsUpdate = true;
  }
}

// 被弾・バーニアの粒ひとつひとつの大きさの倍率（散らばり・速さ・数は変えない）
// 火花・煙が上へ吹き上がる速さの倍率（上向きの成分だけに掛ける。横・下はそのまま）
const FX_SPARK_UP_SCALE = 0.8;    // 火花（残骸・摩擦・粒。範囲爆発の火花は球状で上下均等）
const FX_SMOKE_UP_SCALE = 0.8;    // 煙（土煙・爆発の煙）
const VERNIER_FX_SCALE = 0.5;   // バーニア（ダッシュ・スライド・ジャンプ・後退・逆噴射の噴射粒）

// size: 粒ひとつの大きさの倍率（1 = 従来）
// true のあいだは、場面に置くエフェクト（粒・土煙・アンカーの火花・ソニックブーム）を出さない。ビューワーがモーションを記録するあいだだけ立てる
let worldFxMuted = false;
function spawnParticles(pos, velBase, colorHex, count, spread = 5, size = 1) {
  if (worldFxMuted) return;
  for (let i = 0; i < count; i++) {
    const x = pos.x + (fxRandom() - 0.5) * 0.5;
    const y = pos.y + 0.4 + fxRandom() * 0.8;
    const z = pos.z + (fxRandom() - 0.5) * 0.5;
    const vx = velBase.x + (fxRandom() - 0.5) * spread;
    const vy = (velBase.y > 0 ? velBase.y * FX_SPARK_UP_SCALE : velBase.y) + fxRandom() * (spread * 0.7) * FX_SPARK_UP_SCALE;
    const vz = velBase.z + (fxRandom() - 0.5) * spread;
    pushParticle(x, y, z, vx, vy, vz, colorHex, 0.25 + fxRandom() * 0.25, 0.5, size);
  }
}

// 全方向（上下左右）へ均等に飛び散る粒。爆発の炎に使う（07b-area-explosion.js）
//   speedMin/Max: 初速（m/秒）、size: 粒の大きさの倍率、lifeMin/Max: 寿命（秒）
//   verticalScale: 上下方向の速さの倍率（1 = 均等な球。小さいほど横に広がる）
function spawnRadialParticles(pos, speedMin, speedMax, colorHex, count, size, lifeMin, lifeMax, verticalScale = 1) {
  for (let i = 0; i < count; i++) {
    // 球面上に均等な向き
    const u = fxRandom() * 2 - 1;
    const th = fxRandom() * Math.PI * 2;
    const h = Math.sqrt(1 - u * u);
    const sp = speedMin + (speedMax - speedMin) * fxRandom();
    const life = lifeMin + (lifeMax - lifeMin) * fxRandom();
    const sz = size * (0.7 + fxRandom() * 0.6);
    pushParticle(pos.x, pos.y, pos.z, Math.cos(th) * h * sp, u * sp * verticalScale, Math.sin(th) * h * sp, colorHex, life, life, sz);
  }
}

const floatingLabels = [];
const hitIndicators = [];
const DESTROY_FLASH_DURATION = 0.65;
let destroyFlashTimer = 0;

function addWorldLabel(worldPos, text, color = bmCss('amber-400'), scale = 1.0) {
  floatingLabels.push({
    pos: worldPos.clone().add(new THREE.Vector3((fxRandom() - 0.5) * 0.6, 0.7, (fxRandom() - 0.5) * 0.6)),
    text,
    color,
    scale,
    vy: 1.8,
    life: 0.85,
    maxLife: 0.85
  });
}
