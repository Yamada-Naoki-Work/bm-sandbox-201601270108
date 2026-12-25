// ============================================================================
// 02b-arena-obstacles.js
// 破棄・外壁・障害物生成・テストアリーナ構築
// 主な定義: disposeArenaGroup, addArenaBorderWalls, createObstacle, buildTestArena
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

function disposeArenaGroup() {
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
          // 地図・発光の模様・シェーダーに渡した模様（市街地の窓や雲）も解放する
          const texs = [m.map, m.emissiveMap];
          if (m.uniforms) for (const k in m.uniforms) texs.push(m.uniforms[k] && m.uniforms[k].value);
          for (const t of texs) {
            if (t && t.isTexture && !disposedTexs.has(t)) {
              disposedTexs.add(t);
              t.dispose();
            }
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
  voxelTerrain.enabled = false; voxelTerrain.look = null;
  voxelTerrain.heights = null;
  voxelTerrain.cellMats = null;
  clearAreaProps();   // 壊れる小物（02e-arena-tokyo.js）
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

// 円形のマップの外周の壁（半径 radius の円の外側に、細い板を segments 枚並べる）。描画は 1 つのメッシュにまとめる。
// 視線の遮り（occluders）は板ごとの外接箱で登録する（板が短いので、外接箱が内側へはみ出すのは 1m 程度）
function addArenaCircleWall(radius, wallHeight, wallColor, segments = 320) {
  const wallMat = new THREE.MeshStandardMaterial({ color: wallColor, roughness: 0.72, metalness: 0.35 });
  const thick = 2.5;
  const rc = radius + thick / 2;
  const segLen = 2 * Math.PI * rc / segments * 1.04;   // 継ぎ目に隙間が出ないよう少し長く
  const boxes = [];
  const geos = [];
  for (let i = 0; i < segments; i++) {
    const a = (i + 0.5) / segments * Math.PI * 2;
    const cx = Math.cos(a) * rc, cz = Math.sin(a) * rc;
    const g = new THREE.BoxGeometry(segLen, wallHeight, thick);
    g.rotateY(-a + Math.PI / 2);
    g.translate(cx, wallHeight / 2 - 2.0, cz);
    geos.push(g);
    const ex = Math.abs(Math.cos(a)) * thick / 2 + Math.abs(Math.sin(a)) * segLen / 2;
    const ez = Math.abs(Math.sin(a)) * thick / 2 + Math.abs(Math.cos(a)) * segLen / 2;
    boxes.push({ minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez });
  }
  // 1 つのジオメトリにまとめる
  const merged = new THREE.BufferGeometry();
  const pos = [], nor = [], idx = [];
  let base = 0;
  for (const g of geos) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, ix = g.index.array;
    for (let k = 0; k < p.length; k++) { pos.push(p[k]); nor.push(n[k]); }
    for (let k = 0; k < ix.length; k++) idx.push(ix[k] + base);
    base += p.length / 3;
    g.dispose();
  }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  merged.setIndex(idx);
  const mesh = new THREE.Mesh(merged, wallMat);
  arenaGroup.add(mesh);
  for (const b of boxes) {
    occluders.push({ obs: null, minX: b.minX, maxX: b.maxX, minY: -2.0, maxY: wallHeight - 2.0, minZ: b.minZ, maxZ: b.maxZ, meshMat: wallMat, extraMats: [], trimMat: null, opacity: 1.0, isTransparent: false });
  }
}

// 複数の箱（軸に沿った直方体）を頂点色つきの 1 つのジオメトリにまとめる。
// 建物の窓の帯・柱・鉄筋など、同じ建物の細かい部品を 1 回の描画で済ませるために使う（部品ごとの Mesh は描画回数が増えて重い）。
//   boxes: [{ w, h, d, x, y, z, color }]（x, y, z は箱の中心。color は 0xRRGGBB）
function buildMergedBoxGeometry(boxes) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const col = new THREE.Color();
  for (let b = 0; b < boxes.length; b++) {
    const bx = boxes[b];
    const g = new THREE.BoxGeometry(bx.w, bx.h, bx.d);
    const pos = g.attributes.position.array;
    const nor = g.attributes.normal.array;
    const uv = g.attributes.uv.array;
    const idx = g.index.array;
    const base = positions.length / 3;
    col.setHex(bx.color);
    for (let i = 0; i < pos.length; i += 3) {
      positions.push(pos[i] + bx.x, pos[i + 1] + bx.y, pos[i + 2] + bx.z);
      normals.push(nor[i], nor[i + 1], nor[i + 2]);
      colors.push(col.r, col.g, col.b);
    }
    for (let i = 0; i < uv.length; i++) uvs.push(uv[i]);
    for (let i = 0; i < idx.length; i++) indices.push(idx[i] + base);
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

// opts.bare = true: 当たり判定だけ作る（箱は見えない。見た目は呼び出し側で作る。市街地 02h-city-look.js）。
//   そのときは { obs, parts } を返す（parts は半透明にする範囲。addTokyoOccluder に渡す）
function createObstacle(x, z, w, h, d, isWaistHigh = false, opts = null) {
  const bare = Boolean(opts && opts.bare);
  const baseY = opts && Number.isFinite(opts.baseY) ? opts.baseY : getGroundHeightAt(x, z);
  const group = new THREE.Group();
  group.position.set(x, baseY, z);

  const mainColor = (opts && opts.color !== undefined)
    ? opts.color
    : (isWaistHigh ? 0x132a2e : bmHex('slate-800'));
  const trimColor = (opts && opts.trimColor !== undefined)
    ? opts.trimColor
    : (isWaistHigh ? bmHex('emerald-400') : bmHex('sky-400'));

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
  if (bare) mesh.visible = false;
  group.add(mesh);

  const extraMats = [];
  const rooftopParts = [];

  if (opts && opts.ruinedBuilding) {
    // 窓の帯・柱・鉄筋は 1 つのジオメトリ（頂点色）にまとめ、材質も 1 つにする（下の detailBoxes）
    const winColor = 0x090e16;
    const pillarColor = opts.pillarColor || 0x4b5360;
    const rebarColor = 0x262b33;
    const detailMat = new THREE.MeshStandardMaterial({ color: bmHex('white'), vertexColors: true, roughness: 0.85, metalness: 0.24 });
    const detailBoxes = [];
    const cap1Mat = new THREE.MeshStandardMaterial({ color: opts.capColor || 0x454d58, roughness: 0.88, metalness: 0.22 });
    const cap2Mat = new THREE.MeshStandardMaterial({ color: opts.pillarColor || 0x4b5360, roughness: 0.80, metalness: 0.22 });
    extraMats.push(detailMat);

    const floorSteps = Math.max(2, Math.min(7, Math.floor((h - 1.8) / 2.8)));
    for (let f = 0; f < floorSteps; f++) {
      const wy = 2.0 + f * 2.8;
      if (wy > h - 1.4) break;
      detailBoxes.push({ w: w + 0.16, h: 1.05, d: d + 0.16, x: 0, y: wy, z: 0, color: winColor });
    }

    const pSize = 1.2;
    const pillarH = Math.max(0.5, h - 0.02);
    const pxOff = Math.max(0.6, w * 0.5 - pSize * 0.42);
    const pzOff = Math.max(0.6, d * 0.5 - pSize * 0.42);
    [
      [-pxOff, -pzOff], [pxOff, -pzOff],
      [-pxOff, pzOff], [pxOff, pzOff]
    ].forEach(([cx, cz]) => {
      detailBoxes.push({ w: pSize, h: pillarH, d: pSize, x: cx, y: pillarH * 0.5, z: cz, color: pillarColor });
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
    if (bare) cap1.visible = false;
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
    if (bare) cap2.visible = false;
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
      detailBoxes.push({
        w: 0.24, h: 1.8 + r * 0.6, d: 0.24,
        x: -signX * (w * 0.28 - r * 1.2), y: h + 0.9 + r * 0.3, z: -signZ * (d * 0.28),
        color: rebarColor
      });
    }
    if (!bare) group.add(new THREE.Mesh(buildMergedBoxGeometry(detailBoxes), detailMat));

    if (opts.ember && !bare) {
      const emberMat = new THREE.MeshBasicMaterial({ color: bmHex('orange-500') });
      extraMats.push(emberMat);
      const ember = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.10, 1.2), emberMat);
      ember.position.set(-signX * 1.2, h + 0.05, -signZ * 1.2);
      group.add(ember);
    }
  } else if (opts && opts.wreckCover) {
    // 上に載せたブロックと帯は 1 つのジオメトリ（頂点色）にまとめる
    const subColor = opts.capColor || 0x4e473f;
    const accentColor = bmHex('amber-700');
    const coverDetailMat = new THREE.MeshStandardMaterial({ color: bmHex('white'), vertexColors: true, roughness: 0.84, metalness: 0.24 });
    extraMats.push(coverDetailMat);
    const coverBoxes = [];
    const segCount = Math.max(2, Math.min(5, Math.floor(Math.max(w, d) / 1.8)));
    const isWideX = w >= d;
    for (let s = 0; s < segCount; s++) {
      const frac = (s + 0.5) / segCount - 0.5;
      const bw = isWideX ? (w / segCount) * 0.82 : w * 0.68;
      const bd = isWideX ? d * 0.68 : (d / segCount) * 0.82;
      const bh = 0.14 + (s % 2) * 0.10;
      coverBoxes.push({
        w: bw, h: bh, d: bd,
        x: isWideX ? frac * w * 0.88 : 0,
        y: h + bh * 0.5 - 0.04,
        z: isWideX ? 0 : frac * d * 0.88,
        color: subColor
      });
    }
    coverBoxes.push({ w: w + 0.06, h: 0.22, d: d + 0.06, x: 0, y: h * 0.52, z: 0, color: accentColor });
    const coverDetail = new THREE.Mesh(buildMergedBoxGeometry(coverBoxes), coverDetailMat);
    coverDetail.castShadow = true;
    if (!bare) group.add(coverDetail);
  }

  const trimMat = new THREE.MeshBasicMaterial({ color: trimColor });
  const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08), trimMat);
  trim.position.y = h - 0.12;
  if (!bare) group.add(trim);


  arenaGroup.add(group);
  const topY = baseY + h;
  const obsData = {
    mesh,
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
  const bareParts = [{ obs: obsData, minX: x - w / 2, maxX: x + w / 2, minY: baseY - sinkDepth, maxY: topY, minZ: z - d / 2, maxZ: z + d / 2 }];
  if (!bare) occluders.push({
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
    bareParts.push({ obs: rpObs, minX: rp.x - rpObs.halfW, maxX: rp.x + rpObs.halfW, minY: rp.baseY, maxY: rp.topY, minZ: rp.z - rpObs.halfD, maxZ: rp.z + rpObs.halfD });
    if (!bare) occluders.push({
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
  return bare ? { obs: obsData, parts: bareParts } : undefined;
}

function buildTestArena() {
  const half = BATTLE_AREAS.TEST_ARENA.halfSize;
  ARENA_HALF = half;
  ARENA_CIRCLE = false;
  voxelTerrain.enabled = false; voxelTerrain.look = null;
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

  // 移動が分かるよう、5m間隔の細線と20m間隔の太め（明るい）線を重ねる
  const minorGrid = new THREE.GridHelper(half * 2, Math.round(half * 2 / 5), bmHex('slate-500'), bmHex('slate-500'));
  minorGrid.position.y = 0.01;
  minorGrid.material.transparent = true;
  minorGrid.material.opacity = 0.55;
  arenaGroup.add(minorGrid);

  const majorGrid = new THREE.GridHelper(half * 2, Math.round(half * 2 / 20), bmHex('sky-400'), bmHex('sky-400'));
  majorGrid.position.y = 0.02;
  majorGrid.material.transparent = true;
  majorGrid.material.opacity = 0.7;
  arenaGroup.add(majorGrid);

  addArenaBorderWalls(half, 6, bmHex('slate-800'));

  // 腰高の遮蔽物（実寸の機体の、立ったときの頭より少し低い高さ）
  createObstacle(0, -12, 7.5, 2.7, 1.4, true);
  createObstacle(-15, -6, 1.5, 2.7, 7.5, true);
  createObstacle(15, -6, 1.5, 2.7, 7.5, true);
  createObstacle(0, 16, 8.0, 2.7, 1.4, true);

  createObstacle(-14, -26, 6.0, 9.5, 6.0, false);
  createObstacle(14, -26, 6.0, 9.5, 6.0, false);
  createObstacle(-28, 4, 6.0, 11.0, 6.0, false);
  createObstacle(28, 4, 6.0, 11.0, 6.0, false);
  createObstacle(0, -45, 14.0, 8.5, 3.5, false);
}
