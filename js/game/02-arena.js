// ============================================================================
// 02-arena.js
// バトルエリア（テストアリーナ／ボクセル市街地）・地形・障害物・環境
// 主な定義: BATTLE_AREAS, currentAreaKey, ARENA_HALF, arenaGroup, occluders, obstacles, raycastWalls, floorRaycastTargets, highlightedObstacle, voxelTerrain, getGroundHeightAt, getSurfaceInfoAt, getFootprintGroundHeightAt, MECH_RADIUS, … (+11)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const BATTLE_AREAS = {
  TEST_ARENA: {
    id: 'TEST_ARENA',
    label: 'TEST ARENA (1x)',
    shortLabel: '標準',
    halfSize: 110,
    bgHex: 0x060a12,
    fogDensity: 0.0042,
    hemiSky: 0x7dd3fc,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.82,
    dirColor: 0xffffff,
    dirIntensity: 1.05,
    spawnX: 0,
    spawnZ: 22
  },
  VOXEL_CITY: {
    id: 'VOXEL_CITY',
    label: '戦場市街地 (5x)',
    shortLabel: '市街地5x',
    halfSize: 246,
    bgHex: 0x0d1118,
    fogDensity: 0.0024,
    hemiSky: 0x9fb8cc,
    hemiGround: 0x261d17,
    hemiIntensity: 0.92,
    dirColor: 0xffe2c4,
    dirIntensity: 1.15,
    spawnX: 0,
    spawnZ: 48
  }
};

let currentAreaKey = 'TEST_ARENA';
let ARENA_HALF = BATTLE_AREAS.TEST_ARENA.halfSize;

const arenaGroup = new THREE.Group();
scene.add(arenaGroup);

const occluders = [];
const obstacles = [];
const raycastWalls = [];
const floorRaycastTargets = [];
let highlightedObstacle = null;

const voxelTerrain = {
  enabled: false,
  cellSize: 1.2,
  gridCount: 410,
  halfSpan: 246,
  heights: null,
  cellMats: null
};

function getGroundHeightAt(x, z) {
  if (!voxelTerrain.enabled || !voxelTerrain.heights) return 0;
  const gx = Math.floor((x + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const gz = Math.floor((z + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const cx = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gx));
  const cz = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gz));
  return voxelTerrain.heights[cz * voxelTerrain.gridCount + cx];
}

function getSurfaceInfoAt(x, y, z) {
  const pad = MECH_RADIUS + 0.15;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (
      x >= obs.x - obs.halfW - pad &&
      x <= obs.x + obs.halfW + pad &&
      z >= obs.z - obs.halfD - pad &&
      z <= obs.z + obs.halfD + pad &&
      Math.abs(y - obs.topY) <= 0.42
    ) {
      return { kind: 'HARD', dustHex: 0x94a3b8 };
    }
  }
  if (!voxelTerrain.enabled || !voxelTerrain.cellMats) {
    return { kind: 'HARD', dustHex: 0x94a3b8 };
  }
  const gx = Math.floor((x + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const gz = Math.floor((z + voxelTerrain.halfSpan) / voxelTerrain.cellSize);
  const cx = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gx));
  const cz = Math.max(0, Math.min(voxelTerrain.gridCount - 1, gz));
  const matId = voxelTerrain.cellMats[cz * voxelTerrain.gridCount + cx];
  // 0: コンクリート床, 1: アスファルト道路, 2: アスファルト白線, 3: コンクリート歩道 -> 火花
  if (matId === 0 || matId === 1 || matId === 2 || matId === 3) {
    return { kind: 'HARD', dustHex: 0x94a3b8 };
  }
  // 4,5: クレーター土壌, 6,7: 土砂・砂礫地, 8: 土・草地, 9: 焦土 -> 土煙
  let dustHex = 0xb99d78;
  if (matId === 4 || matId === 5) dustHex = 0x7d6c5e;
  else if (matId === 6 || matId === 7) dustHex = 0xc9ae86;
  else if (matId === 8) dustHex = 0x8f8466;
  else if (matId === 9) dustHex = 0xa87654;
  return { kind: 'EARTH', dustHex };
}

function getFootprintGroundHeightAt(x, z, radius = 0.85) {
  if (!voxelTerrain.enabled || !voxelTerrain.heights) return 0;
  const diag = radius * 0.7071;
  let maxH = getGroundHeightAt(x, z);
  const offsets = [
    [radius, 0], [-radius, 0], [0, radius], [0, -radius],
    [diag, diag], [diag, -diag], [-diag, diag], [-diag, -diag]
  ];
  for (let i = 0; i < offsets.length; i++) {
    const h = getGroundHeightAt(x + offsets[i][0], z + offsets[i][1]);
    if (h > maxH) maxH = h;
  }
  return maxH;
}

const MECH_RADIUS = 1.15;

function getSupportHeightAt(x, z, currentY, prevY = currentY) {
  let supportY = getFootprintGroundHeightAt(x, z, 0.78);
  const pad = MECH_RADIUS;
  const refY = Math.max(currentY, prevY);
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (
      x >= obs.x - obs.halfW - pad - 1e-4 &&
      x <= obs.x + obs.halfW + pad + 1e-4 &&
      z >= obs.z - obs.halfD - pad - 1e-4 &&
      z <= obs.z + obs.halfD + pad + 1e-4
    ) {
      if (refY >= obs.topY - 0.12 && obs.topY > supportY) {
        supportY = obs.topY;
      }
    }
  }
  return supportY;
}

function setHighlightedObstacle(obs) {
  if (highlightedObstacle && highlightedObstacle !== obs) {
    highlightedObstacle.outlineMesh.visible = false;
  }
  highlightedObstacle = obs;
  if (highlightedObstacle) {
    highlightedObstacle.outlineMesh.visible = true;
  }
}

function disposeArenaGroup() {
  setHighlightedObstacle(null);
  const disposedGeos = new Set();
  const disposedMats = new Set();
  const disposedTexs = new Set();
  arenaGroup.traverse((obj) => {
    if (obj.geometry && !disposedGeos.has(obj.geometry)) {
      disposedGeos.add(obj.geometry);
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && !disposedMats.has(m)) {
          if (m.map && !disposedTexs.has(m.map)) {
            disposedTexs.add(m.map);
            m.map.dispose();
          }
          disposedMats.add(m);
          m.dispose();
        }
      }
    }
  });
  while (arenaGroup.children.length > 0) {
    arenaGroup.remove(arenaGroup.children[0]);
  }
  occluders.length = 0;
  obstacles.length = 0;
  raycastWalls.length = 0;
  floorRaycastTargets.length = 0;
  voxelTerrain.enabled = false;
  voxelTerrain.heights = null;
  voxelTerrain.cellMats = null;
}

function addArenaBorderWalls(halfSize, wallHeight, wallColor) {
  [
    { x: 0, z: -halfSize, w: halfSize * 2, d: 2.5 },
    { x: 0, z: halfSize, w: halfSize * 2, d: 2.5 },
    { x: -halfSize, z: 0, w: 2.5, d: halfSize * 2 },
    { x: halfSize, z: 0, w: 2.5, d: halfSize * 2 }
  ].forEach((b) => {
    const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.72, metalness: 0.35 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, wallHeight, b.d), wallMat);
    m.position.set(b.x, wallHeight / 2 - 2.0, b.z);
    arenaGroup.add(m);
    occluders.push({
      obs: null,
      minX: b.x - b.w / 2,
      maxX: b.x + b.w / 2,
      minY: -2.0,
      maxY: wallHeight - 2.0,
      minZ: b.z - b.d / 2,
      maxZ: b.z + b.d / 2,
      meshMat: wallMat,
      extraMats: [],
      trimMat: null,
      opacity: 1.0,
      isTransparent: false
    });
  });
}

function createObstacle(x, z, w, h, d, isWaistHigh = false, opts = null) {
  const baseY = opts && Number.isFinite(opts.baseY) ? opts.baseY : getGroundHeightAt(x, z);
  const group = new THREE.Group();
  group.position.set(x, baseY, z);

  const mainColor = (opts && opts.color !== undefined)
    ? opts.color
    : (isWaistHigh ? 0x132a2e : 0x1e293b);
  const trimColor = (opts && opts.trimColor !== undefined)
    ? opts.trimColor
    : (isWaistHigh ? 0x34d399 : 0x38bdf8);

  const sinkDepth = voxelTerrain.enabled ? 2.4 : 0.0;
  const visualH = h + sinkDepth;
  const boxGeo = new THREE.BoxGeometry(w, visualH, d);
  const meshMat = new THREE.MeshStandardMaterial({
    color: mainColor,
    roughness: opts && opts.roughness !== undefined ? opts.roughness : 0.45,
    metalness: opts && opts.metalness !== undefined ? opts.metalness : 0.55
  });
  const mesh = new THREE.Mesh(boxGeo, meshMat);
  mesh.position.y = (h - sinkDepth) / 2;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  const extraMats = [];
  const rooftopParts = [];

  if (opts && opts.ruinedBuilding) {
    const winMat = new THREE.MeshStandardMaterial({ color: 0x090e16, roughness: 0.92, metalness: 0.25 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: opts.pillarColor || 0x4b5360, roughness: 0.80, metalness: 0.22 });
    const cap1Mat = new THREE.MeshStandardMaterial({ color: opts.capColor || 0x454d58, roughness: 0.88, metalness: 0.22 });
    const cap2Mat = new THREE.MeshStandardMaterial({ color: opts.pillarColor || 0x4b5360, roughness: 0.80, metalness: 0.22 });
    const rebarMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.65, metalness: 0.70 });
    extraMats.push(winMat, pillarMat, rebarMat);

    const floorSteps = Math.max(2, Math.min(7, Math.floor((h - 1.8) / 2.8)));
    for (let f = 0; f < floorSteps; f++) {
      const wy = 2.0 + f * 2.8;
      if (wy > h - 1.4) break;
      const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, 1.05, d + 0.16), winMat);
      band.position.y = wy;
      group.add(band);
    }

    const pSize = 1.2;
    const pillarH = Math.max(0.5, h - 0.02);
    const pxOff = Math.max(0.6, w * 0.5 - pSize * 0.42);
    const pzOff = Math.max(0.6, d * 0.5 - pSize * 0.42);
    [
      [-pxOff, -pzOff], [pxOff, -pzOff],
      [-pxOff, pzOff], [pxOff, pzOff]
    ].forEach(([cx, cz]) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(pSize, pillarH, pSize), pillarMat);
      pillar.position.set(cx, pillarH * 0.5, cz);
      group.add(pillar);
    });

    const seed = Math.abs(Math.sin(x * 12.9898 + z * 78.233));
    const s2 = Math.abs(Math.sin(x * 39.346 + z * 11.135));
    const capW1 = Math.max(2.4, Math.round((w * (0.45 + (seed % 0.30))) / 1.2) * 1.2);
    const capD1 = Math.max(2.4, Math.round((d * (0.45 + (s2 % 0.30))) / 1.2) * 1.2);
    const capH1 = 1.2 + Math.floor((seed * 3) % 3) * 0.9;
    const signX = seed > 0.5 ? 1 : -1;
    const signZ = s2 > 0.5 ? 1 : -1;
    const c1OffX = signX * (w - capW1) * 0.44;
    const c1OffZ = signZ * (d - capD1) * 0.44;
    const cap1 = new THREE.Mesh(new THREE.BoxGeometry(capW1, capH1, capD1), cap1Mat);
    cap1.position.set(c1OffX, h + capH1 * 0.5 - 0.05, c1OffZ);
    cap1.castShadow = true;
    cap1.receiveShadow = true;
    group.add(cap1);
    rooftopParts.push({
      mesh: cap1,
      mat: cap1Mat,
      x: x + c1OffX,
      z: z + c1OffZ,
      w: capW1,
      h: capH1,
      d: capD1,
      baseY: baseY + h - 0.05,
      topY: baseY + h + capH1 - 0.05
    });

    const capW2 = Math.max(1.2, capW1 * 0.55);
    const capD2 = Math.max(1.2, capD1 * 0.55);
    const capH2 = 1.2 + Math.floor((s2 * 3) % 2) * 0.9;
    const c2OffX = signX * (w - capW2) * 0.46;
    const c2OffZ = signZ * (d - capD2) * 0.46;
    const cap2 = new THREE.Mesh(new THREE.BoxGeometry(capW2, capH2, capD2), cap2Mat);
    cap2.position.set(c2OffX, h + capH1 + capH2 * 0.5 - 0.08, c2OffZ);
    cap2.castShadow = true;
    cap2.receiveShadow = true;
    group.add(cap2);
    rooftopParts.push({
      mesh: cap2,
      mat: cap2Mat,
      x: x + c2OffX,
      z: z + c2OffZ,
      w: capW2,
      h: capH2,
      d: capD2,
      baseY: baseY + h + capH1 - 0.08,
      topY: baseY + h + capH1 + capH2 - 0.08
    });

    for (let r = 0; r < 2; r++) {
      const rebar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.8 + r * 0.6, 0.24), rebarMat);
      rebar.position.set(-signX * (w * 0.28 - r * 1.2), h + 0.9 + r * 0.3, -signZ * (d * 0.28));
      group.add(rebar);
    }

    if (opts.ember) {
      const emberMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
      extraMats.push(emberMat);
      const ember = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.10, 1.2), emberMat);
      ember.position.set(-signX * 1.2, h + 0.05, -signZ * 1.2);
      group.add(ember);
    }
  } else if (opts && opts.wreckCover) {
    const subMat = new THREE.MeshStandardMaterial({ color: opts.capColor || 0x4e473f, roughness: 0.88, metalness: 0.28 });
    const accentStripMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.75, metalness: 0.15 });
    extraMats.push(subMat, accentStripMat);
    const segCount = Math.max(2, Math.min(5, Math.floor(Math.max(w, d) / 1.8)));
    const isWideX = w >= d;
    for (let s = 0; s < segCount; s++) {
      const frac = (s + 0.5) / segCount - 0.5;
      const bw = isWideX ? (w / segCount) * 0.82 : w * 0.68;
      const bd = isWideX ? d * 0.68 : (d / segCount) * 0.82;
      const bh = 0.14 + (s % 2) * 0.10;
      const block = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), subMat);
      block.position.set(
        isWideX ? frac * w * 0.88 : 0,
        h + bh * 0.5 - 0.04,
        isWideX ? 0 : frac * d * 0.88
      );
      block.castShadow = true;
      group.add(block);
    }
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.22, d + 0.06), accentStripMat);
    stripe.position.y = h * 0.52;
    group.add(stripe);
  }

  const trimMat = new THREE.MeshBasicMaterial({ color: trimColor });
  const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08), trimMat);
  trim.position.y = h - 0.12;
  group.add(trim);

  const outlineBox = new THREE.BoxGeometry(w, h, d);
  const outlineMat = new THREE.LineBasicMaterial({
    color: isWaistHigh ? 0x34d399 : 0x38bdf8,
    transparent: true,
    opacity: 0.95
  });
  const outlineMesh = new THREE.LineSegments(new THREE.EdgesGeometry(outlineBox), outlineMat);
  outlineBox.dispose();
  outlineMesh.position.y = h / 2;
  outlineMesh.scale.set(1.015, 1.015, 1.015);
  outlineMesh.visible = false;
  group.add(outlineMesh);

  arenaGroup.add(group);
  const topY = baseY + h;
  const obsData = {
    mesh,
    outlineMesh,
    outlineMat,
    x,
    z,
    w,
    h,
    d,
    baseY,
    topY,
    halfW: w / 2,
    halfD: d / 2,
    isWaistHigh
  };
  mesh.userData.obstacle = obsData;
  obstacles.push(obsData);
  raycastWalls.push(mesh);
  occluders.push({
    obs: obsData,
    minX: x - w / 2,
    maxX: x + w / 2,
    minY: baseY - sinkDepth,
    maxY: topY,
    minZ: z - d / 2,
    maxZ: z + d / 2,
    meshMat,
    extraMats,
    trimMat,
    opacity: 1.0,
    isTransparent: false
  });

  for (let r = 0; r < rooftopParts.length; r++) {
    const rp = rooftopParts[r];
    const rpObs = {
      mesh: rp.mesh,
      outlineMesh,
      outlineMat,
      x: rp.x,
      z: rp.z,
      w: rp.w,
      h: rp.h,
      d: rp.d,
      baseY: rp.baseY,
      topY: rp.topY,
      halfW: rp.w / 2,
      halfD: rp.d / 2,
      isWaistHigh: false,
      isRooftopPart: true
    };
    rp.mesh.userData.obstacle = rpObs;
    obstacles.push(rpObs);
    raycastWalls.push(rp.mesh);
    occluders.push({
      obs: rpObs,
      minX: rp.x - rpObs.halfW,
      maxX: rp.x + rpObs.halfW,
      minY: rp.baseY,
      maxY: rp.topY,
      minZ: rp.z - rpObs.halfD,
      maxZ: rp.z + rpObs.halfD,
      meshMat: rp.mat,
      extraMats: [],
      trimMat: null,
      opacity: 1.0,
      isTransparent: false
    });
  }
}

function buildTestArena() {
  const half = BATTLE_AREAS.TEST_ARENA.halfSize;
  ARENA_HALF = half;
  voxelTerrain.enabled = false;
  voxelTerrain.heights = null;
  voxelTerrain.cellMats = null;

  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 2, half * 2),
    new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.85, metalness: 0.25 })
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.receiveShadow = true;
  arenaGroup.add(floorMesh);
  floorRaycastTargets.push(floorMesh);

  const gridHelper = new THREE.GridHelper(half * 2, 44, 0x1e3a5f, 0x111c30);
  gridHelper.position.y = 0.01;
  arenaGroup.add(gridHelper);

  addArenaBorderWalls(half, 6, 0x1e293b);

  createObstacle(0, -12, 7.5, 1.85, 1.4, true);
  createObstacle(-15, -6, 1.5, 1.85, 7.5, true);
  createObstacle(15, -6, 1.5, 1.85, 7.5, true);
  createObstacle(0, 16, 8.0, 1.85, 1.4, true);

  createObstacle(-14, -26, 6.0, 9.5, 6.0, false);
  createObstacle(14, -26, 6.0, 9.5, 6.0, false);
  createObstacle(-28, 4, 6.0, 11.0, 6.0, false);
  createObstacle(28, 4, 6.0, 11.0, 6.0, false);
  createObstacle(0, -45, 14.0, 8.5, 3.5, false);
}

function cellHash(gx, gz, salt = 0) {
  const v = Math.sin(gx * 127.1 + gz * 311.7 + salt * 74.7) * 43758.5453;
  return v - Math.floor(v);
}

function createVoxelSurfaceTexture() {
  const size = 256;
  const tiles = 4;
  const tilePx = size / tiles;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const c = cv.getContext('2d');

  c.fillStyle = '#e8e8e8';
  c.fillRect(0, 0, size, size);

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const ox = tx * tilePx;
      const oy = ty * tilePx;
      const shade = Math.round(226 + (cellHash(tx, ty, 9) - 0.5) * 26);
      c.fillStyle = `rgb(${shade},${shade},${shade})`;
      c.fillRect(ox, oy, tilePx, tilePx);

      for (let py = 2; py < tilePx - 2; py += 4) {
        for (let px = 2; px < tilePx - 2; px += 4) {
          const n = cellHash(ox + px, oy + py, 17);
          if (n > 0.68) {
            c.fillStyle = 'rgba(255,255,255,0.06)';
            c.fillRect(ox + px, oy + py, 3, 3);
          } else if (n < 0.26) {
            c.fillStyle = 'rgba(0,0,0,0.08)';
            c.fillRect(ox + px, oy + py, 3, 3);
          }
        }
      }

      c.fillStyle = 'rgba(255,255,255,0.12)';
      c.fillRect(ox, oy, tilePx, 2);
      c.fillRect(ox, oy, 2, tilePx);
      c.fillStyle = 'rgba(0,0,0,0.22)';
      c.fillRect(ox, oy + tilePx - 2, tilePx, 2);
      c.fillRect(ox + tilePx - 2, oy, 2, tilePx);
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  if (renderer && renderer.capabilities && typeof renderer.capabilities.getMaxAnisotropy === 'function') {
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  }
  tex.needsUpdate = true;
  return tex;
}

function raycastVoxelTerrain(ray, maxDist) {
  if (!voxelTerrain.enabled || !voxelTerrain.heights) return null;
  const o = ray.origin;
  const d = ray.direction;
  const step = Math.max(0.55, voxelTerrain.cellSize * 0.5);
  let prevT = 0.4;
  let prevAbove = true;

  for (let t = 0.4; t <= maxDist; t += step) {
    const px = o.x + d.x * t;
    const py = o.y + d.y * t;
    const pz = o.z + d.z * t;
    if (Math.abs(px) > voxelTerrain.halfSpan || Math.abs(pz) > voxelTerrain.halfSpan) {
      prevT = t;
      continue;
    }
    const gh = getGroundHeightAt(px, pz);
    if (py <= gh) {
      let lo = prevT;
      let hi = t;
      if (prevAbove) {
        for (let k = 0; k < 6; k++) {
          const mid = 0.5 * (lo + hi);
          const mx = o.x + d.x * mid;
          const my = o.y + d.y * mid;
          const mz = o.z + d.z * mid;
          if (my <= getGroundHeightAt(mx, mz)) hi = mid;
          else lo = mid;
        }
      }
      const hitT = hi;
      const hx = o.x + d.x * hitT;
      const hz = o.z + d.z * hitT;
      const hy = getGroundHeightAt(hx, hz);
      return {
        distance: hitT,
        point: new THREE.Vector3(hx, hy, hz)
      };
    }
    prevT = t;
    prevAbove = true;
  }
  return null;
}

function buildVoxelCityArena() {
  const cfg = BATTLE_AREAS.VOXEL_CITY;
  ARENA_HALF = cfg.halfSize;

  const cellSize = 1.2;
  const gridCount = 410;
  const halfSpan = (gridCount * cellSize) / 2;
  const yStep = 0.3;
  const heights = new Float32Array(gridCount * gridCount);
  const cellMats = new Uint8Array(gridCount * gridCount);

  voxelTerrain.enabled = true;
  voxelTerrain.cellSize = cellSize;
  voxelTerrain.gridCount = gridCount;
  voxelTerrain.halfSpan = halfSpan;
  voxelTerrain.heights = heights;
  voxelTerrain.cellMats = cellMats;

  const cityBuildings = [
    { x: -42, z: -42, w: 19.2, h: 16.8, d: 19.2, color: 0x333b47, ember: true },
    { x: 42,  z: -42, w: 16.8, h: 21.6, d: 20.4, color: 0x3c3937 },
    { x: -44, z: 42,  w: 20.4, h: 14.4, d: 16.8, color: 0x2f3742 },
    { x: 44,  z: 42,  w: 19.2, h: 19.2, d: 19.2, color: 0x373c44, ember: true },

    { x: -24, z: -26, w: 10.8, h: 6.0,  d: 9.6,  color: 0x3b4048 },
    { x: 25,  z: -24, w: 9.6,  h: 7.2,  d: 10.8, color: 0x3e3b38 },
    { x: -25, z: 24,  w: 9.6,  h: 4.8,  d: 9.6,  color: 0x343a44 },
    { x: 24,  z: 25,  w: 10.8, h: 6.0,  d: 8.4,  color: 0x3c3734 },
    { x: -60, z: -18, w: 12.0, h: 6.0,  d: 9.6,  color: 0x353b45 },
    { x: 60,  z: 18,  w: 9.6,  h: 4.8,  d: 12.0, color: 0x3d3835 },
    { x: -22, z: -64, w: 10.8, h: 7.2,  d: 9.6,  color: 0x323943 },
    { x: 24,  z: -66, w: 9.6,  h: 6.0,  d: 10.8, color: 0x3a3633 },

    { x: -78, z: -36, w: 16.8, h: 13.2, d: 21.6, color: 0x3c3633 },
    { x: 78,  z: -36, w: 20.4, h: 16.8, d: 16.8, color: 0x2d3542 },
    { x: -76, z: 76,  w: 19.2, h: 18.0, d: 19.2, color: 0x343a44 },
    { x: 76,  z: 76,  w: 16.8, h: 15.6, d: 20.4, color: 0x3e3935 },
    { x: -46, z: -86, w: 21.6, h: 24.0, d: 16.8, color: 0x2e3642, ember: true },
    { x: 46,  z: -86, w: 19.2, h: 15.6, d: 19.2, color: 0x3b3836 },
    { x: -46, z: 90,  w: 19.2, h: 14.4, d: 19.2, color: 0x323944 },
    { x: 48,  z: 92,  w: 20.4, h: 20.4, d: 16.8, color: 0x393532 },

    { x: -148, z: -136, w: 24.0, h: 26.4, d: 21.6, color: 0x2b333f },
    { x: 148,  z: -136, w: 21.6, h: 22.8, d: 24.0, color: 0x383431, ember: true },
    { x: -148, z: 138,  w: 22.8, h: 21.6, d: 21.6, color: 0x2f3743 },
    { x: 148,  z: 140,  w: 24.0, h: 25.2, d: 20.4, color: 0x373432 },
    { x: 0,    z: -168, w: 26.4, h: 28.8, d: 19.2, color: 0x29313d },
    { x: -168, z: 0,    w: 19.2, h: 20.4, d: 25.2, color: 0x353941 },
    { x: 168,  z: 0,    w: 19.2, h: 22.8, d: 25.2, color: 0x3a3633 }
  ];

  const craters = [
    { x: -9,   z: 12,   r: 6.5,  depth: 0.6, rim: 0.3 },
    { x: 11,   z: -9,   r: 7.5,  depth: 0.6, rim: 0.3 },
    { x: -24,  z: -16,  r: 13.0, depth: 0.6, rim: 0.3 },
    { x: 54,   z: -38,  r: 17.0, depth: 0.9, rim: 0.3 },
    { x: -66,  z: 32,   r: 19.0, depth: 0.9, rim: 0.3 },
    { x: 26,   z: 74,   r: 15.0, depth: 0.9, rim: 0.3 },
    { x: -34,  z: -96,  r: 20.0, depth: 0.9, rim: 0.6 },
    { x: 96,   z: 44,   r: 18.0, depth: 0.9, rim: 0.6 },
    { x: -120, z: -56,  r: 22.0, depth: 1.2, rim: 0.6 },
    { x: 112,  z: -116, r: 20.0, depth: 0.9, rim: 0.6 },
    { x: 8,    z: -52,  r: 9.5,  depth: 0.6, rim: 0.3 },
    { x: -58,  z: -6,   r: 11.0, depth: 0.6, rim: 0.3 },
    { x: 64,   z: 10,   r: 10.5, depth: 0.6, rim: 0.3 }
  ];

  const MAT_PALETTE = [
    [0.24, 0.26, 0.30],
    [0.14, 0.16, 0.20],
    [0.62, 0.66, 0.72],
    [0.34, 0.37, 0.42],
    [0.18, 0.14, 0.12],
    [0.10, 0.08, 0.08],
    [0.36, 0.31, 0.26],
    [0.35, 0.33, 0.30],
    [0.18, 0.24, 0.18],
    [0.68, 0.24, 0.09]
  ];

  for (let gz = 0; gz < gridCount; gz++) {
    const wz = -halfSpan + (gz + 0.5) * cellSize;
    const absZ = Math.abs(wz);
    const ringZ = Math.abs(absZ - 108);

    for (let gx = 0; gx < gridCount; gx++) {
      const wx = -halfSpan + (gx + 0.5) * cellSize;
      const absX = Math.abs(wx);
      const ringX = Math.abs(absX - 108);
      const idx = gz * gridCount + gx;
      const distCenter = Math.hypot(wx, wz);

      const onMainRoadX = absX <= 14.4;
      const onMainRoadZ = absZ <= 14.4;
      const onRingRoadX = ringX <= 8.4;
      const onRingRoadZ = ringZ <= 8.4;
      const isRoad = onMainRoadX || onMainRoadZ || onRingRoadX || onRingRoadZ;

      const onSidewalkBand =
        !isRoad && (
          (absX <= 19.2) || (absZ <= 19.2) ||
          (ringX <= 12.0) || (ringZ <= 12.0)
        );

      let rawH =
        Math.sin(wx * 0.017) * 0.95 +
        Math.cos(wz * 0.015) * 0.90 +
        Math.sin((wx - wz) * 0.012) * 1.10 +
        Math.sin(wx * 0.048) * Math.cos(wz * 0.048) * 0.30;

      if (distCenter > 125) {
        rawH += ((distCenter - 125) / 121) * 2.2;
      }

      if (distCenter < 38) {
        rawH *= 0.16;
      } else if (absX <= 19.2 && Math.abs(wz - 48) <= 22) {
        rawH *= 0.12;
      } else if (isRoad) {
        rawH *= 0.45;
      }

      let craterState = 0;
      for (let c = 0; c < craters.length; c++) {
        const cr = craters[c];
        const outerR = cr.r * 1.28;
        const dxCr = wx - cr.x;
        if (dxCr > outerR || dxCr < -outerR) continue;
        const dzCr = wz - cr.z;
        if (dzCr > outerR || dzCr < -outerR) continue;
        const d = Math.hypot(dxCr, dzCr);
        if (d < outerR) {
          if (d < cr.r) {
            const t = 1.0 - d / cr.r;
            rawH -= cr.depth * (t * t);
            if (d < cr.r * 0.34) craterState = 3;
            else if (d < cr.r * 0.85) craterState = Math.max(craterState, 2);
          } else {
            const rt = 1.0 - (d - cr.r) / (cr.r * 0.28);
            rawH += cr.rim * Math.sin(rt * Math.PI);
            if (craterState === 0 && rt > 0.32) craterState = 1;
          }
        }
      }

      const h = THREE.MathUtils.clamp(Math.round(rawH / yStep) * yStep, -1.2, 3.6);
      heights[idx] = h;

      let matId = 0;
      if (craterState === 3) {
        matId = cellHash(gx, gz, 4) > 0.86 ? 9 : 5;
      } else if (craterState === 2) {
        matId = 4;
      } else if (craterState === 1) {
        matId = 6;
      } else if (isRoad) {
        matId = 1;
        const nearCrossX = absX >= 15.6 && absX <= 19.2 && absZ <= 12.0;
        const nearCrossZ = absZ >= 15.6 && absZ <= 19.2 && absX <= 12.0;
        if (nearCrossX && (gz % 2 === 0)) {
          matId = 2;
        } else if (nearCrossZ && (gx % 2 === 0)) {
          matId = 2;
        } else if (onMainRoadX && !onMainRoadZ && absX < 0.7 && (gz % 5 < 3)) {
          matId = 2;
        } else if (onMainRoadZ && !onMainRoadX && absZ < 0.7 && (gx % 5 < 3)) {
          matId = 2;
        } else if (onRingRoadX && !onRingRoadZ && ringX < 0.65 && (gz % 6 < 3)) {
          matId = 2;
        } else if (onRingRoadZ && !onRingRoadX && ringZ < 0.65 && (gx % 6 < 3)) {
          matId = 2;
        }
      } else if (onSidewalkBand) {
        matId = 3;
      } else if (h >= 2.4) {
        matId = 7;
      } else if (
        (wx > 56 && wx < 98 && wz > 22 && wz < 58) ||
        (wx < -56 && wx > -98 && wz < -54 && wz > -92)
      ) {
        matId = 8;
      }
      cellMats[idx] = matId;
    }
  }

  for (let b = 0; b < cityBuildings.length; b++) {
    const bld = cityBuildings[b];
    const minGx = Math.max(1, Math.floor((bld.x - bld.w * 0.5 - 4.8 + halfSpan) / cellSize));
    const maxGx = Math.min(gridCount - 2, Math.ceil((bld.x + bld.w * 0.5 + 4.8 + halfSpan) / cellSize));
    const minGz = Math.max(1, Math.floor((bld.z - bld.d * 0.5 - 4.8 + halfSpan) / cellSize));
    const maxGz = Math.min(gridCount - 2, Math.ceil((bld.z + bld.d * 0.5 + 4.8 + halfSpan) / cellSize));
    for (let gz = minGz; gz <= maxGz; gz++) {
      const wz = -halfSpan + (gz + 0.5) * cellSize;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const wx = -halfSpan + (gx + 0.5) * cellSize;
        const dxOut = Math.max(0, Math.abs(wx - bld.x) - bld.w * 0.5);
        const dzOut = Math.max(0, Math.abs(wz - bld.z) - bld.d * 0.5);
        const dEdge = Math.hypot(dxOut, dzOut);
        if (dEdge > 0.05 && dEdge <= 4.2) {
          const n = cellHash(gx, gz, 11);
          const mound = Math.round(((1.0 - dEdge / 4.2) * (0.45 + n * 0.65)) / yStep) * yStep;
          if (mound >= yStep) {
            const idx = gz * gridCount + gx;
            heights[idx] = Math.min(5.4, heights[idx] + mound);
            if (cellMats[idx] !== 1 && cellMats[idx] !== 2) {
              cellMats[idx] = 6;
            }
          }
        }
      }
    }
  }

  for (let pass = 0; pass < 4; pass++) {
    for (let gz = 1; gz < gridCount - 1; gz++) {
      for (let gx = 1; gx < gridCount - 1; gx++) {
        const idx = gz * gridCount + gx;
        const cur = heights[idx];
        const avg = (heights[idx - 1] + heights[idx + 1] + heights[idx - gridCount] + heights[idx + gridCount]) * 0.25;
        if (Math.abs(cur - avg) > 0.45) {
          heights[idx] = Math.round(((cur + avg) * 0.5) / yStep) * yStep;
        }
      }
    }
  }

  const CHUNKS = 5;
  const chunkCells = Math.ceil(gridCount / CHUNKS);
  const voxelTex = createVoxelSurfaceTexture();
  const terrainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: voxelTex,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.12,
    side: THREE.DoubleSide
  });
  const uvScale = 1.0 / (cellSize * 4.0);

  function pushQuad(positions, normals, uvs, colors, v0, v1, v2, v3, nx, ny, nz, uv0, uv1, uv2, uv3, r, g, b, indices) {
    const base = positions.length / 3;
    positions.push(
      v0[0], v0[1], v0[2],
      v1[0], v1[1], v1[2],
      v2[0], v2[1], v2[2],
      v3[0], v3[1], v3[2]
    );
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1], uv3[0], uv3[1]);
    colors.push(r, g, b, r, g, b, r, g, b, r, g, b);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  for (let cz = 0; cz < CHUNKS; cz++) {
    const zStart = cz * chunkCells;
    const zEnd = Math.min(gridCount, zStart + chunkCells);
    const zLen = zEnd - zStart;

    for (let cx = 0; cx < CHUNKS; cx++) {
      const xStart = cx * chunkCells;
      const xEnd = Math.min(gridCount, xStart + chunkCells);
      const xLen = xEnd - xStart;

      const positions = [];
      const normals = [];
      const uvs = [];
      const colors = [];
      const indices = [];

      const visited = new Uint8Array(xLen * zLen);
      for (let lz = 0; lz < zLen; lz++) {
        const gz = zStart + lz;
        for (let lx = 0; lx < xLen; lx++) {
          const lIdx = lz * xLen + lx;
          if (visited[lIdx]) continue;
          const gx = xStart + lx;
          const gIdx = gz * gridCount + gx;
          const h = heights[gIdx];
          const matId = cellMats[gIdx];

          let wCells = 1;
          while (lx + wCells < xLen) {
            const nLIdx = lz * xLen + (lx + wCells);
            if (visited[nLIdx]) break;
            const nGIdx = gz * gridCount + (gx + wCells);
            if (heights[nGIdx] !== h || cellMats[nGIdx] !== matId) break;
            wCells++;
          }

          let dCells = 1;
          while (lz + dCells < zLen) {
            let rowMatch = true;
            const rowG = (gz + dCells) * gridCount;
            const rowL = (lz + dCells) * xLen;
            for (let k = 0; k < wCells; k++) {
              if (visited[rowL + lx + k]) { rowMatch = false; break; }
              const nGIdx = rowG + gx + k;
              if (heights[nGIdx] !== h || cellMats[nGIdx] !== matId) { rowMatch = false; break; }
            }
            if (!rowMatch) break;
            dCells++;
          }

          for (let dz = 0; dz < dCells; dz++) {
            const rowL = (lz + dz) * xLen + lx;
            for (let dx = 0; dx < wCells; dx++) {
              visited[rowL + dx] = 1;
            }
          }

          const x0 = -halfSpan + gx * cellSize;
          const x1 = x0 + wCells * cellSize;
          const z0 = -halfSpan + gz * cellSize;
          const z1 = z0 + dCells * cellSize;
          const col = MAT_PALETTE[matId] || MAT_PALETTE[0];

          pushQuad(
            positions, normals, uvs, colors,
            [x0, h, z0], [x0, h, z1], [x1, h, z1], [x1, h, z0],
            0, 1, 0,
            [x0 * uvScale, z0 * uvScale],
            [x0 * uvScale, z1 * uvScale],
            [x1 * uvScale, z1 * uvScale],
            [x1 * uvScale, z0 * uvScale],
            col[0], col[1], col[2],
            indices
          );
        }
      }

      for (let lx = 0; lx < xLen; lx++) {
        const gx = xStart + lx;
        if (gx >= gridCount - 1) continue;
        const px = -halfSpan + (gx + 1) * cellSize;

        let lz = 0;
        while (lz < zLen) {
          const gz = zStart + lz;
          const gA = gz * gridCount + gx;
          const gB = gA + 1;
          const hA = heights[gA];
          const hB = heights[gB];
          if (Math.abs(hA - hB) < 0.01) {
            lz++;
            continue;
          }
          const dir = hA > hB ? 1 : -1;
          const yTop = dir > 0 ? hA : hB;
          const yBot = dir > 0 ? hB : hA;
          const matId = dir > 0 ? cellMats[gA] : cellMats[gB];

          let run = 1;
          while (lz + run < zLen) {
            const ngz = zStart + lz + run;
            const ngA = ngz * gridCount + gx;
            const ngB = ngA + 1;
            const nhA = heights[ngA];
            const nhB = heights[ngB];
            const ndir = nhA > nhB ? 1 : (nhA < nhB ? -1 : 0);
            if (ndir !== dir) break;
            const nyTop = dir > 0 ? nhA : nhB;
            const nyBot = dir > 0 ? nhB : nhA;
            const nMat = dir > 0 ? cellMats[ngA] : cellMats[ngB];
            if (nyTop !== yTop || nyBot !== yBot || nMat !== matId) break;
            run++;
          }

          const z0 = -halfSpan + gz * cellSize;
          const z1 = z0 + run * cellSize;
          const col = MAT_PALETTE[matId] || MAT_PALETTE[0];
          const shade = 0.72;

          if (dir > 0) {
            pushQuad(
              positions, normals, uvs, colors,
              [px, yTop, z1], [px, yBot, z1], [px, yBot, z0], [px, yTop, z0],
              1, 0, 0,
              [z1 * uvScale, yTop * uvScale],
              [z1 * uvScale, yBot * uvScale],
              [z0 * uvScale, yBot * uvScale],
              [z0 * uvScale, yTop * uvScale],
              col[0] * shade, col[1] * shade, col[2] * shade,
              indices
            );
          } else {
            pushQuad(
              positions, normals, uvs, colors,
              [px, yTop, z0], [px, yBot, z0], [px, yBot, z1], [px, yTop, z1],
              -1, 0, 0,
              [z0 * uvScale, yTop * uvScale],
              [z0 * uvScale, yBot * uvScale],
              [z1 * uvScale, yBot * uvScale],
              [z1 * uvScale, yTop * uvScale],
              col[0] * shade, col[1] * shade, col[2] * shade,
              indices
            );
          }
          lz += run;
        }
      }

      for (let lz = 0; lz < zLen; lz++) {
        const gz = zStart + lz;
        if (gz >= gridCount - 1) continue;
        const pz = -halfSpan + (gz + 1) * cellSize;

        let lx = 0;
        while (lx < xLen) {
          const gx = xStart + lx;
          const gA = gz * gridCount + gx;
          const gB = gA + gridCount;
          const hA = heights[gA];
          const hB = heights[gB];
          if (Math.abs(hA - hB) < 0.01) {
            lx++;
            continue;
          }
          const dir = hA > hB ? 1 : -1;
          const yTop = dir > 0 ? hA : hB;
          const yBot = dir > 0 ? hB : hA;
          const matId = dir > 0 ? cellMats[gA] : cellMats[gB];

          let run = 1;
          while (lx + run < xLen) {
            const ngx = xStart + lx + run;
            const ngA = gz * gridCount + ngx;
            const ngB = ngA + gridCount;
            const nhA = heights[ngA];
            const nhB = heights[ngB];
            const ndir = nhA > nhB ? 1 : (nhA < nhB ? -1 : 0);
            if (ndir !== dir) break;
            const nyTop = dir > 0 ? nhA : nhB;
            const nyBot = dir > 0 ? nhB : nhA;
            const nMat = dir > 0 ? cellMats[ngA] : cellMats[ngB];
            if (nyTop !== yTop || nyBot !== yBot || nMat !== matId) break;
            run++;
          }

          const x0 = -halfSpan + gx * cellSize;
          const x1 = x0 + run * cellSize;
          const col = MAT_PALETTE[matId] || MAT_PALETTE[0];
          const shade = 0.66;

          if (dir > 0) {
            pushQuad(
              positions, normals, uvs, colors,
              [x0, yTop, pz], [x0, yBot, pz], [x1, yBot, pz], [x1, yTop, pz],
              0, 0, 1,
              [x0 * uvScale, yTop * uvScale],
              [x0 * uvScale, yBot * uvScale],
              [x1 * uvScale, yBot * uvScale],
              [x1 * uvScale, yTop * uvScale],
              col[0] * shade, col[1] * shade, col[2] * shade,
              indices
            );
          } else {
            pushQuad(
              positions, normals, uvs, colors,
              [x1, yTop, pz], [x1, yBot, pz], [x0, yBot, pz], [x0, yTop, pz],
              0, 0, -1,
              [x1 * uvScale, yTop * uvScale],
              [x1 * uvScale, yBot * uvScale],
              [x0 * uvScale, yBot * uvScale],
              [x0 * uvScale, yTop * uvScale],
              col[0] * shade, col[1] * shade, col[2] * shade,
              indices
            );
          }
          lx += run;
        }
      }

      if (positions.length > 0 && indices.length > 0) {
        const chunkGeo = new THREE.BufferGeometry();
        chunkGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        chunkGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        chunkGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        chunkGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        chunkGeo.setIndex(indices);
        chunkGeo.computeBoundingBox();
        chunkGeo.computeBoundingSphere();

        const chunkMesh = new THREE.Mesh(chunkGeo, terrainMat);
        chunkMesh.receiveShadow = true;
        chunkMesh.castShadow = false;
        chunkMesh.frustumCulled = false;
        arenaGroup.add(chunkMesh);
      }
    }
  }

  const debrisTransforms = [];
  for (let gz = 6; gz < gridCount - 6; gz += 5) {
    const wz = -halfSpan + (gz + 0.5) * cellSize;
    for (let gx = 6; gx < gridCount - 6; gx += 5) {
      const wx = -halfSpan + (gx + 0.5) * cellSize;
      const r1 = cellHash(gx, gz, 21);
      if (r1 < 0.72) continue;
      if (Math.hypot(wx, wz - 48) < 14) continue;
      const idx = gz * gridCount + gx;
      const matId = cellMats[idx];
      if (matId === 2) continue;
      const r2 = cellHash(gx, gz, 22);
      const r3 = cellHash(gx, gz, 23);
      const h = heights[idx];
      debrisTransforms.push({
        x: wx + (r2 - 0.5) * 2.0,
        y: h,
        z: wz + (r3 - 0.5) * 2.0,
        sx: 0.35 + r2 * 0.65,
        sy: 0.14 + r3 * 0.18,
        sz: 0.35 + r1 * 0.65,
        matId,
        rnd: r2
      });
    }
  }

  if (debrisTransforms.length > 0) {
    const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.16
    });
    const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, debrisTransforms.length);
    debrisMesh.castShadow = false;
    debrisMesh.receiveShadow = true;
    debrisMesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    for (let i = 0; i < debrisTransforms.length; i++) {
      const d = debrisTransforms[i];
      dummy.position.set(d.x, d.y + d.sy * 0.5, d.z);
      dummy.rotation.set(0, Math.floor(d.rnd * 4) * (Math.PI * 0.5), 0);
      dummy.scale.set(d.sx, d.sy, d.sz);
      dummy.updateMatrix();
      debrisMesh.setMatrixAt(i, dummy.matrix);
      if (d.matId === 4 || d.matId === 5) {
        tmpCol.setRGB(0.24, 0.16, 0.13);
      } else if (d.matId === 9) {
        tmpCol.setRGB(0.88, 0.34, 0.12);
      } else {
        const g = 0.28 + d.rnd * 0.16;
        tmpCol.setRGB(g + 0.03, g, g - 0.02);
      }
      debrisMesh.setColorAt(i, tmpCol);
    }
    debrisGeo.computeBoundingSphere();
    debrisMesh.instanceMatrix.needsUpdate = true;
    if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
    arenaGroup.add(debrisMesh);
  }

  addArenaBorderWalls(halfSpan, 14, 0x262c36);

  for (const b of cityBuildings) {
    createObstacle(b.x, b.z, b.w, b.h, b.d, false, {
      color: b.color,
      trimColor: b.ember ? 0xf97316 : 0x64748b,
      roughness: 0.78,
      metalness: 0.25,
      ruinedBuilding: true,
      ember: Boolean(b.ember)
    });
  }

  const cityCovers = [
    { x: 0,    z: 28.8,  w: 8.4, d: 1.8 },
    { x: -12,  z: 14.4,  w: 1.8, d: 7.2 },
    { x: 12,   z: 14.4,  w: 1.8, d: 7.2 },
    { x: 0,    z: -18.0, w: 9.6, d: 1.8 },
    { x: -14.4, z: -4.8, w: 7.2, d: 1.8 },
    { x: 14.4,  z: -4.8, w: 7.2, d: 1.8 },

    { x: -57.6, z: 6.0,   w: 2.4, d: 8.4 },
    { x: 57.6,  z: -6.0,  w: 2.4, d: 8.4 },
    { x: -102,  z: -8.4,  w: 2.4, d: 9.6 },
    { x: 102,   z: 8.4,   w: 2.4, d: 9.6 },
    { x: -8.4,  z: -63.6, w: 8.4, d: 1.8 },
    { x: 8.4,   z: -108,  w: 9.6, d: 2.4 },
    { x: -9.6,  z: 75.6,  w: 8.4, d: 1.8 },
    { x: 12.0,  z: 111.6, w: 9.6, d: 2.4 },

    { x: -96,   z: -72,   w: 8.4, d: 2.4 },
    { x: 96,    z: -72,   w: 8.4, d: 2.4 },
    { x: -96,   z: 72,    w: 8.4, d: 2.4 },
    { x: 96,    z: 72,    w: 8.4, d: 2.4 }
  ];

  for (const c of cityCovers) {
    createObstacle(c.x, c.z, c.w, 1.42, c.d, true, {
      color: 0x3b413d,
      trimColor: 0x34d399,
      capColor: 0x564f46,
      roughness: 0.85,
      metalness: 0.25,
      wreckCover: true
    });
  }
}

function applyBattleAreaEnvironment(areaKey) {
  const cfg = BATTLE_AREAS[areaKey] || BATTLE_AREAS.TEST_ARENA;
  currentAreaKey = cfg.id;
  disposeArenaGroup();

  scene.background.setHex(cfg.bgHex);
  scene.fog.color.setHex(cfg.bgHex);
  scene.fog.density = cfg.fogDensity;

  hemiLight.color.setHex(cfg.hemiSky);
  hemiLight.groundColor.setHex(cfg.hemiGround);
  hemiLight.intensity = cfg.hemiIntensity;
  dirLight.color.setHex(cfg.dirColor);
  dirLight.intensity = cfg.dirIntensity;

  if (cfg.id === 'VOXEL_CITY') {
    buildVoxelCityArena();
  } else {
    buildTestArena();
  }
}

applyBattleAreaEnvironment(currentAreaKey);
