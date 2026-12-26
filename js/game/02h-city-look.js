// ============================================================================
// 02h-city-look.js
// 市街地（VOXEL_CITY）の見た目。当たり判定（1.2m 格子の地面の高さ・建物と遮蔽物の箱）は 02c-arena-voxel-city.js のまま変えず、
// 見た目だけを東京ステージと同じ仕組み（02e-arena-tokyo.js の形の道具・02f-tokyo-look.js の模様と材質・影の焼き込み）で作る。
//  - 地面: 判定は 0.3m 刻みの段々だが、見た目は格子の角の高さ（まわり 4 マスの平均）をつないだなだらかな面。判定との差は最大 0.15m
//    道路＝アスファルト、歩道＝平板、ほか＝土と瓦礫（焦げ・草地は頂点の色でなじませる）。平らな所は大きな 1 枚にまとめる
//    遠くの区画ほど粗い目で描く（CITY_LOOK_LOD。1.2m → 2.4m → 4.8m）。瓦礫の破片は遠い区画では描かない
//  - 建物: 判定の箱と同じ大きさの雑居ビル（半壊）。屋上の 2 つの箱（塔屋・機械箱）も判定と同じ位置と大きさ
//    約 7 割は崩れたビル（cityBreakPlan。東京と同じ 2 段の形で、当たり判定も同じ 2 段の箱。屋上の箱は無い）。位置と平面の大きさは変えない
//  - 遮蔽物: 判定と同じ大きさのコンクリートの障害物
//  - 壊れる小物（車など）は置かない（当たりや爆発が増えて、このマップの遊びが変わるため）
// 主な定義: buildCityLook
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const CITY_LOOK_CHUNK = 72;            // 地面の 1 区画のマスの数（86.4m 四方。見えない区画は描かない。4 の倍数）
// 遠くの地面ほど粗く描く: 区画の中心までの距離がこれ未満なら [細かい 1.2m, 2.4m]、それより遠くは 4.8m の目
const CITY_LOOK_LOD = [110, 200];
const CITY_LOOK_DEBRIS_FAR = 170;      // 瓦礫の破片を描く距離（区画の中心まで）
const CITY_LOOK_TILE = [TOKYO_ROAD_TILE, 5, 6];     // 模様 1 枚の大きさ（m）: 道路・歩道・土
const CITY_LOOK_GROUND_Y = -1.6;       // 動ける範囲の外の地面の高さ
// 土の色（地面の種類 cellMats ごと。模様に掛ける）: 0 空き地 / 4 焦げた土 / 5・9 クレーターの底 / 6 瓦礫 / 7 高台 / 8 草地
const CITY_SOIL_RGB = { 0: [0.50, 0.48, 0.45], 4: [0.27, 0.22, 0.19], 5: [0.12, 0.11, 0.10], 9: [0.12, 0.11, 0.10], 6: [0.60, 0.58, 0.55], 7: [0.55, 0.51, 0.45], 8: [0.34, 0.41, 0.25] };
const cityGroundClass = (m) => (m === 1 || m === 2 ? 0 : m === 3 ? 1 : 2);   // 0 道路 / 1 歩道 / 2 土

// 格子の角の高さと、見た目の地面の高さ（角の高さをなめらかにつなぐ）
function cityLookCorners(G) {
  const { n, heights } = G, N1 = n + 1, Hc = new Float32Array(N1 * N1);
  for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
    let s = 0, c = 0;
    for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) if (a >= 0 && b >= 0 && a < n && b < n) { s += heights[b * n + a]; c++; }
    Hc[j * N1 + i] = s / c;
  }
  G.Hc = Hc;
  G.hAt = (x, z) => {
    const fx = THREE.MathUtils.clamp((x + G.half) / G.cs, 0, n - 0.001), fz = THREE.MathUtils.clamp((z + G.half) / G.cs, 0, n - 0.001), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, q = j * N1 + i;
    return (Hc[q] * (1 - u) + Hc[q + 1] * u) * (1 - v) + (Hc[q + N1] * (1 - u) + Hc[q + N1 + 1] * u) * v;
  };
}

// ---------------------------------------------------------------- 地面
function buildCityLookTerrain(mats, G) {
  const { n, cs, half, cellMats, Hc } = G, N1 = n + 1;
  // 角ごとの土の色（まわりの土のマスの平均）と、向き
  const Cc = new Float32Array(N1 * N1 * 3), Ck = new Int32Array(N1 * N1), Nc = new Float32Array(N1 * N1 * 3);
  for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
    let r = 0, g = 0, b = 0, c = 0;
    for (const [a, e] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) if (a >= 0 && e >= 0 && a < n && e < n) { const m = cellMats[e * n + a], rgb = CITY_SOIL_RGB[m]; if (rgb) { r += rgb[0]; g += rgb[1]; b += rgb[2]; c++; } }
    const q = j * N1 + i, def = CITY_SOIL_RGB[0];
    Cc[q * 3] = c ? r / c : def[0]; Cc[q * 3 + 1] = c ? g / c : def[1]; Cc[q * 3 + 2] = c ? b / c : def[2];
    Ck[q] = Math.round(Cc[q * 3] * 63) * 4096 + Math.round(Cc[q * 3 + 1] * 63) * 64 + Math.round(Cc[q * 3 + 2] * 63);
    const hx = (Hc[j * N1 + Math.min(n, i + 1)] - Hc[j * N1 + Math.max(0, i - 1)]) / (2 * cs), hz = (Hc[Math.min(n, j + 1) * N1 + i] - Hc[Math.max(0, j - 1) * N1 + i]) / (2 * cs), l = 1 / Math.sqrt(hx * hx + hz * hz + 1);
    Nc[q * 3] = -hx * l; Nc[q * 3 + 1] = l; Nc[q * 3 + 2] = -hz * l;
  }
  const flat = (gx, gz, k) => {
    const q = gz * N1 + gx, h = Hc[q];
    if (Math.abs(Hc[q + 1] - h) > 1e-4 || Math.abs(Hc[q + N1] - h) > 1e-4 || Math.abs(Hc[q + N1 + 1] - h) > 1e-4) return false;
    return k !== 2 || (Ck[q + 1] === Ck[q] && Ck[q + N1] === Ck[q] && Ck[q + N1 + 1] === Ck[q]);
  };
  const matOf = [mats.road, mats.walk, mats.soil], per = CITY_LOOK_CHUNK, visited = new Int32Array(n * n);
  let stamp = 0;
  // 区画 (gx0〜gx1, gz0〜gz1) の、種類 k の地面の網。step = 目の粗さ（1, 2, 4 マス）
  //   粗い目: 起伏のある所を step×step マスの 1 枚にまとめる（種類がそろっている所だけ。道路の縁などは細かいまま）
  //   平らな所は、どの粗さでも大きな長方形 1 枚
  const build = (k, gx0, gx1, gz0, gz1, step) => {
    const pos = [], nor = [], uv = [], col = [], idx = [], tile = CITY_LOOK_TILE[k];
    stamp++;
    // 角 (i, j) の頂点を足す。up = 平らな面（真上向き）
    const vert = (i, j, up) => {
      const q = j * N1 + i, x = -half + i * cs, z = -half + j * cs;
      pos.push(x, Hc[q], z); uv.push(x / tile, z / tile);
      if (up) nor.push(0, 1, 0); else nor.push(Nc[q * 3], Nc[q * 3 + 1], Nc[q * 3 + 2]);
      if (k === 2) col.push(Cc[q * 3], Cc[q * 3 + 1], Cc[q * 3 + 2]); else col.push(1, 1, 1);
      return pos.length / 3 - 1;
    };
    // 傾いた四角（gx, gz から s マス）: 高さの差が小さいほうの対角で 2 つに割る
    const slope = (gx, gz, s) => {
      const q = gz * N1 + gx, v0 = vert(gx, gz + s, false), v1 = vert(gx + s, gz + s, false), v2 = vert(gx + s, gz, false), v3 = vert(gx, gz, false);
      if (Math.abs(Hc[q + N1 * s] - Hc[q + s]) <= Math.abs(Hc[q + N1 * s + s] - Hc[q])) idx.push(v0, v1, v2, v0, v2, v3); else idx.push(v1, v2, v3, v1, v3, v0);
    };
    if (step > 1) for (let gz = gz0; gz + step <= gz1; gz += step) for (let gx = gx0; gx + step <= gx1; gx += step) {
      let ok = true, allFlat = true;
      for (let b = 0; b < step && ok; b++) for (let a = 0; a < step; a++) { if (cityGroundClass(cellMats[(gz + b) * n + gx + a]) !== k) { ok = false; break; } if (!flat(gx + a, gz + b, k)) allFlat = false; }
      if (!ok || allFlat) continue;
      for (let b = 0; b < step; b++) for (let a = 0; a < step; a++) visited[(gz + b) * n + gx + a] = stamp;
      slope(gx, gz, step);
    }
    for (let gz = gz0; gz < gz1; gz++) for (let gx = gx0; gx < gx1; gx++) {
      const id = gz * n + gx;
      if (visited[id] === stamp || cityGroundClass(cellMats[id]) !== k) continue;
      if (flat(gx, gz, k)) {
        // 同じ高さ（土は同じ色）の平らなマスを、長方形にまとめて 1 枚に
        const h = Hc[gz * N1 + gx], key = Ck[gz * N1 + gx], same = (a, b) => a < gx1 && b < gz1 && visited[b * n + a] !== stamp && cityGroundClass(cellMats[b * n + a]) === k && flat(a, b, k) && Math.abs(Hc[b * N1 + a] - h) < 1e-4 && (k !== 2 || Ck[b * N1 + a] === key);
        let w = 1, d = 1;
        while (same(gx + w, gz)) w++;
        grow: while (gz + d < gz1) { for (let e = 0; e < w; e++) if (!same(gx + e, gz + d)) break grow; d++; }
        for (let b = 0; b < d; b++) for (let a = 0; a < w; a++) visited[(gz + b) * n + gx + a] = stamp;
        const v0 = vert(gx, gz + d, true), v1 = vert(gx + w, gz + d, true), v2 = vert(gx + w, gz, true), v3 = vert(gx, gz, true);
        idx.push(v0, v1, v2, v0, v2, v3);
      } else { visited[id] = stamp; slope(gx, gz, 1); }
    }
    if (!idx.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    return geo;
  };
  const tris = [0, 0, 0];
  for (let gz0 = 0; gz0 < n; gz0 += per) for (let gx0 = 0; gx0 < n; gx0 += per) for (let k = 0; k < 3; k++) {
    const gx1 = Math.min(n, gx0 + per), gz1 = Math.min(n, gz0 + per), geos = [1, 2, 4].map((step) => build(k, gx0, gx1, gz0, gz1, step));
    if (!geos[0]) continue;
    // 距離で網を切り替える（three.js の LOD。カメラから区画の中心までの距離）
    const lod = new THREE.LOD(), cx = -half + (gx0 + gx1) / 2 * cs, cz = -half + (gz0 + gz1) / 2 * cs;
    lod.position.set(cx, 0, cz);
    let last = Infinity;
    geos.forEach((geo, i) => {
      if (geo.index.count > last * 0.9) { geo.dispose(); return; }   // ほとんど減らない粗さは作らない（平らな道路など）
      last = geo.index.count;
      const m = new THREE.Mesh(geo, matOf[k]);
      m.position.set(-cx, 0, -cz); m.receiveShadow = true;
      lod.addLevel(m, i ? CITY_LOOK_LOD[i - 1] : 0);
      tris[i] += geo.index.count / 3;
    });
    arenaGroup.add(lod);
  }
  return tris;
}

// ---------------------------------------------------------------- 道路の線（地面の起伏に沿わせる）
function buildCityLookLines(mats, G) {
  const M = new TokyoMesher(), cs = G.cs, lift = 0.035;
  // 長方形を、格子の線で切りながら地面に貼る
  const rect = (x0, x1, z0, z1) => {
    if (Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) > 245) return;
    const cut = (a, b) => { const out = [a]; for (let q = Math.ceil((a + 1e-6) / cs) * cs; q < b - 1e-6; q += cs) out.push(q); out.push(b); return out; }, xs = cut(x0, x1), zs = cut(z0, z1);
    const hex = _tkC.setScalar(0.62 + 0.38 * cellHash(Math.round(x0 * 3), Math.round(z0 * 3), 74)).getHex();
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
      const a = xs[i], b = xs[i + 1], c = zs[j], e = zs[j + 1];
      M.quad([[a, G.hAt(a, e) + lift, e], [b, G.hAt(b, e) + lift, e], [b, G.hAt(b, c) + lift, c], [a, G.hAt(a, c) + lift, c]], [0, 1, 0], null, hex);
    }
  };
  const crossing = (s) => Math.abs(s) < 22.5 || Math.abs(Math.abs(s) - 108) < 12.5;   // ほかの道と交わる所
  // 中央線（破線 5m・間隔 5m）: 大通り（x=0, z=0）と外周の通り（±108）
  for (const c of [0, -108, 108]) for (let s = -245; s < 245; s += 10) {
    if (crossing(s) || crossing(s + 5)) continue;
    rect(c - 0.075, c + 0.075, s, s + 5); rect(s, s + 5, c - 0.075, c + 0.075);
  }
  // 中央の交差点: 横断歩道（縞 0.45m）と停止線（左側通行。手前の車線だけ）
  for (const sgn of [-1, 1]) {
    for (let t = -11.7; t < 12; t += 0.9) { rect(sgn > 0 ? 15.6 : -19.2, sgn > 0 ? 19.2 : -15.6, t, t + 0.45); rect(t, t + 0.45, sgn > 0 ? 15.6 : -19.2, sgn > 0 ? 19.2 : -15.6); }
    rect(sgn * 21.4 - 0.225, sgn * 21.4 + 0.225, sgn > 0 ? 0.3 : -14.1, sgn > 0 ? 14.1 : -0.3);
    rect(sgn > 0 ? -14.1 : 0.3, sgn > 0 ? -0.3 : 14.1, sgn * 21.4 - 0.225, sgn * 21.4 + 0.225);
  }
  M.mesh(mats.line, false);
}

// ---------------------------------------------------------------- 瓦礫の破片（見た目だけ。数は以前の半分ほど）
function buildCityLookDebris(mats, G) {
  const { n, cs, half, cellMats } = G, per = CITY_LOOK_CHUNK, parts = new Map(), debrisMat = mats.C.clone();
  for (let gz = 6; gz < n - 6; gz += 5) for (let gx = 6; gx < n - 6; gx += 5) {
    const key = Math.floor(gz / per) * 100 + Math.floor(gx / per);
    if (!parts.has(key)) parts.set(key, new TokyoMesher());
    const M = parts.get(key);
    const r1 = cellHash(gx, gz, 21), wx = -half + (gx + 0.5) * cs, wz = -half + (gz + 0.5) * cs, mat = cellMats[gz * n + gx];
    if (r1 < 0.86 || Math.hypot(wx, wz - 48) < 14 || mat === 2 || Math.hypot(wx, wz) > 258) continue;
    const r2 = cellHash(gx, gz, 22), r3 = cellHash(gx, gz, 23), x = wx + (r2 - 0.5) * 2, z = wz + (r3 - 0.5) * 2, s = 0.5 + r2 * 0.9, g = 0.42 + r2 * 0.2;
    const hex = mat === 4 || mat === 5 || mat === 9 ? 0x3d2a22 : _tkC.setRGB(g + 0.03, g, g - 0.02).getHex();
    M.boxC(x, G.hAt(x, z) + s * 0.1, z, s, 0.2 + r3 * 0.3, 0.5 + r1 * 0.8, hex, [(r3 - 0.5) * 0.7, r2 * 6.28, (r1 - 0.93) * 3], null, null, TK_NB);
    if (r3 < 0.3) M.boxC(x + 0.5, G.hAt(x, z) + 0.5, z - 0.3, 0.06, 1.3, 0.06, TOKYO_REBAR, [(r1 - 0.9) * 6, 0, (r2 - 0.5) * 1.6], null, null, TK_SIDE);
  }
  // 区画ごとの網にして、遠い区画（CITY_LOOK_DEBRIS_FAR より先）は描かない
  for (const [key, M] of parts) {
    const m = M.mesh(debrisMat, false), lod = new THREE.LOD(), cx = -half + (key % 100 + 0.5) * per * cs, cz = -half + (Math.floor(key / 100) + 0.5) * per * cs;
    lod.position.set(cx, 0, cz); m.position.set(-cx, 0, -cz);
    lod.addLevel(m, 0); lod.addLevel(new THREE.Object3D(), CITY_LOOK_DEBRIS_FAR);
    arenaGroup.add(lod);
  }
}

// ---------------------------------------------------------------- 建物（判定の箱と同じ大きさの雑居ビル。半壊）
// 崩れ方を決める（見た目だけ。当たり判定の箱は欠けた所にも残る）。上の階ほど大きく欠ける「角の欠け」か「片側の階が落ちる」
// 戻り値 = null（無傷）か { fk: 欠け始める階, sx, sz: 欠ける角（-1 = x0・z0 の側）, wx[], wz[]: 階ごとの欠けの大きさ（fk 階から上へ） }
// 崩れ方（2026-12-26 ユーザー「市街地も同じ方向性で作り直して。配置自体は変えない」）。null = 崩れていない
//   東京の崩れたビルと同じ: 低い側（low 階の床まで）と高い側（high 階まで）の 2 段。約半分は上の階ももぎ取られている
//   戻り値の hi・lo = 当たり判定の箱 [中心 x, 中心 z, 幅, 高さ, 奥行き]
const CITY_BREAK_RATE = 0.7;
function cityBreakPlan(b, i) {
  const id = 700 + i * 7, F = TOKYO_FLOOR, floors = Math.max(1, Math.floor(b.h / F + 0.01));
  if (floors < 2 || tokyoRnd(id, 40) >= CITY_BREAK_RATE) return null;
  const axisX = tokyoRnd(id, 41) < (b.w >= b.d ? 0.7 : 0.3), front = tokyoRnd(id, 42) < 0.5, keep = 0.3 + tokyoRnd(id, 43) * 0.4;
  const high = tokyoRnd(id, 44) < 0.45 ? floors : Math.max(2, Math.ceil(floors * (0.4 + tokyoRnd(id, 45) * 0.4))), low = Math.max(1, Math.min(high - 1, Math.floor(high * (0.2 + tokyoRnd(id, 46) * 0.4))));
  const L = axisX ? b.w : b.d, c = axisX ? b.x : b.z, a0 = c - L / 2, a1 = c + L / 2, cut = front ? a0 + L * (1 - keep) : a1 - L * (1 - keep);
  const box = (p, q, h) => (axisX ? [(p + q) / 2, b.z, q - p, h, b.d] : [b.x, (p + q) / 2, b.w, h, q - p]);
  return { axisX, front, keep, high, low, hi: front ? box(cut, a1, high * F) : box(a0, cut, high * F), lo: front ? box(a0, cut, low * F) : box(cut, a1, low * F) };
}
// 崩れたビル。res = [高い側, 低い側] の createObstacle の戻り値
function buildCityLookBroken(mats, b, res, P, i, embers) {
  const M = new TokyoMesher(TOKYO_FLAT_UV), x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, base = res[0].obs.baseY, id = 700 + i * 7;
  const tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 17) * 8)], cell = Math.floor(tokyoRnd(id, 18) * 3);
  const gone = (u, f, w) => { const t = P.axisX ? u : w; return f >= P.low && (P.front ? t : 1 - t - 0.1) < 1 - P.keep - 0.06 + (cellHash(Math.round(u * 40) + f, Math.round(w * 40), 90) - 0.5) * 0.16; };
  buildTokyoBrokenShape(M, x0, x1, z0, z1, P.high, gone, cell, tint, 80 + id, false, true);
  for (const [ax, az, bx, bz, nn] of tokyoFaces({ x0, x1, z0, z1 })) M.quad([[ax, -2.6, az], [bx, -2.6, bz], [bx, 0, bz], [ax, 0, az]], nn, null, TOKYO_CONCRETE_DARK, 0.7);   // 地面より下（まわりが低い所で見える基礎）
  if (b.ember) { const [ex, ez] = P.lo; embers.push([ex, base + P.low * TOKYO_FLOOR + 0.3, ez, 1.6], [ex + 0.8, base + P.low * TOKYO_FLOOR + 0.3, ez + 1.1, 0.9]); }
  const mat = mats.B.clone(), m = M.mesh(mat, false);
  m.position.y = base;
  addTokyoOccluder([res[0].parts[0], res[1].parts[0]], [mat]);
  return mat;
}
// b = 02c の配置（x, z, w, h, d, ember）、res = createObstacle の戻り値（obs・parts。parts[1], [2] は屋上の箱）
function buildCityLookBuilding(mats, b, res, i, embers, G) {
  const M = new TokyoMesher(), F = TOKYO_FLOOR, x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, h = b.h, base = res.obs.baseY;
  const floors = Math.max(1, Math.floor(h / F + 0.01)), top = floors * F, id = 700 + i * 7, tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 17) * 8)], cell = Math.floor(tokyoRnd(id, 18) * 3), dark = _tkC.setHex(tint).multiplyScalar(0.7).getHex();
  const lot = { x0, x1, z0, z1, floors, id }, MI = TOKYO_MISC, misc = TOKYO_REGION.misc, flat = tokyoAtlasUV(...misc(MI.FLAT)), roofUV = tokyoAtlasUV(...misc(MI.ROOF));
  const brk = null, fk = floors;   // 見た目だけの欠け（当たり判定が残る）は 2026-12-26 にやめた。崩れた棟は buildCityLookBroken
  // 欠けの範囲（階 f）: [xa, xb, za, zb]。欠けていなければ null
  const notch = (f) => { if (!brk || f < fk) return null; const l = Math.min(f, floors - 1) - fk, wx = brk.wx[l], wz = brk.wz[l]; return [brk.sx < 0 ? x0 : x1 - wx, brk.sx < 0 ? x0 + wx : x1, brk.sz < 0 ? z0 : z1 - wz, brk.sz < 0 ? z0 + wz : z1]; };
  // 面 s（0:+z 1:-z 2:+x 3:-x）の、座標 c の位置で lo〜hi の壁 [下の辺の左, 右, 法線]
  const NRM = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0]];
  const wall = (s, c, lo, hi) => (s === 0 ? [lo, c, hi, c] : s === 1 ? [hi, c, lo, c] : s === 2 ? [c, hi, c, lo] : [c, lo, c, hi]).concat([NRM[s]]);
  // 階 f の外壁の残る範囲（面ごと）
  const spans = (f) => {
    const N = notch(f), out = [[x0, x1], [x0, x1], [z0, z1], [z0, z1]];
    if (N) {
      const cutX = (r) => (brk.sx < 0 ? [N[1], r[1]] : [r[0], N[0]]), cutZ = (r) => (brk.sz < 0 ? [N[3], r[1]] : [r[0], N[2]]);
      out[brk.sz > 0 ? 0 : 1] = cutX(out[0]); out[brk.sx > 0 ? 2 : 3] = cutZ(out[2]);
    }
    return out;
  };
  const edge = [z1, z0, x1, x0];
  // 形は足元を y = 0 として作り、あとで網ごと地面の高さへ上げる
  const faces = [0, 1, 2, 3].map((s) => wall(s, edge[s], s < 2 ? x0 : z0, s < 2 ? x1 : z1));
  faces.forEach((f, s) => {
    const [ax, az, bx, bz, nn] = f, p = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t];
    addTokyoShopfront(M, f, id * 4 + s, tint);
    if (fk > 1) addTokyoFacade(M, ax, az, bx, bz, 1, fk, nn, cell, tint, id * 4 + s, [0.9, 1]);
    M.quad([p(0, -2.6), p(1, -2.6), p(1, 0), p(0, 0)], nn, null, TOKYO_CONCRETE_DARK, 0.7);                               // 地面より下（まわりが低い所で見える基礎）
    if (!brk && h - top > 0.05) M.quad([p(0, top), p(1, top), p(1, h), p(0, h)], nn, flat, dark);                         // いちばん上の帯（階の高さの端数）
  });
  // 欠けのある階: 残った外壁・欠けの奥に見える断面（暗い壁と床の厚み）・むき出しの床
  if (brk) for (let f = Math.max(1, fk); f < floors; f++) {
    const N = notch(f), P = notch(f - 1), sp = spans(f), ya = f * F, yb = f === floors - 1 ? h : ya + F, last = f === floors - 1;
    sp.forEach(([lo, hi], s) => {
      if (hi - lo < 0.3) return;
      const [ax, az, bx, bz, nn] = wall(s, edge[s], lo, hi), p = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t];
      addTokyoFacade(M, ax, az, bx, bz, f, f + 1, nn, cell, tint, id * 4 + s + f * 13, 1);
      if (last && h - top > 0.05) M.quad([p(0, top), p(1, top), p(1, h), p(0, h)], nn, flat, dark);
    });
    // 断面: 欠けの奥の 2 面（片側の階が丸ごと落ちた形では 1 面）
    const sZ = brk.sz > 0 ? 0 : 1, sX = brk.sx > 0 ? 2 : 3, cz = brk.sz > 0 ? N[2] : N[3], cx = brk.sx > 0 ? N[0] : N[1];
    for (const [s, c, lo, hi] of [[sZ, cz, N[0], N[1]], [sX, cx, N[2], N[3]]]) {
      if (s === sX && N[1] - N[0] > b.w - 0.01) continue;
      const [ax, az, bx, bz, nn] = wall(s, c, lo, hi), p = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t];
      const len = hi - lo, bays = Math.max(1, Math.round(len / 3)), o = 0.04, q = (t, y) => { const v = p(t, y); return [v[0] + nn[0] * o, y, v[2] + nn[2] * o]; };
      M.quad([p(0, ya), p(1, ya), p(1, yb), p(0, yb)], nn, flat, 0x77756f, [0.85, 0.6]);
      // 部屋の中が見える暗い口（柱・梁・床の厚みを残す）
      for (let k = 0; k < bays; k++) { const t0 = (k + 0.12) / bays, t1 = (k + 0.88) / bays; M.quad([q(t0, ya + 0.3), q(t1, ya + 0.3), q(t1, yb - 0.45), q(t0, yb - 0.45)], nn, flat, 0x121314, [1, 0.55]); }
    }
    // 外壁の割れ残り: 立っている壁の側が高く、角へ向かって低くなるぎざぎざ（表と裏）
    for (const [s, c, r0, r1, stand] of [[sZ, edge[sZ], P ? (brk.sx < 0 ? P[1] : N[0]) : N[0], P ? (brk.sx < 0 ? N[1] : P[0]) : N[1], N[1] - N[0] > b.w - 0.01 ? null : cx], [sX, edge[sX], P ? (brk.sz < 0 ? P[3] : N[2]) : N[2], P ? (brk.sz < 0 ? N[3] : P[2]) : N[3], cz]]) {
      const len = r1 - r0, n = Math.max(1, Math.round(len / 1.1));
      if (len < 0.4) continue;
      const hgt = (k) => { const u = r0 + len * k / n, dist = stand === null ? 9 : Math.abs(u - stand), w = tokyoRnd(id * 3 + s + f * 5, 100 + k); return Math.min(yb - ya, 0.12 + w * 0.5 + (yb - ya) * 0.95 * Math.pow(Math.max(0, 1 - dist / Math.min(len, 4.5)), 1.4) * (0.75 + w * 0.25)); };
      for (let k = 0; k < n; k++) {
        const [ax, az, bx, bz, nn] = wall(s, c, r0 + len * k / n, r0 + len * (k + 1) / n), flip = s === 1 || s === 2, ha = hgt(flip ? k + 1 : k), hb = hgt(flip ? k : k + 1), i2 = [ax - nn[0] * 0.22, az - nn[2] * 0.22, bx - nn[0] * 0.22, bz - nn[2] * 0.22];
        M.quad([[ax, ya, az], [bx, ya, bz], [bx, ya + hb, bz], [ax, ya + ha, az]], nn, flat, tint, 0.92);
        M.quad([[i2[2], ya, i2[3]], [i2[0], ya, i2[1]], [i2[0], ya + ha, i2[1]], [i2[2], ya + hb, i2[3]]], [-nn[0], 0, -nn[2]], flat, 0x6b6965, 0.8);
        M.quad([[ax, ya + ha, az], [bx, ya + hb, bz], [i2[2], ya + hb, i2[3]], [i2[0], ya + ha, i2[1]]], [0, 1, 0], flat, 0x8a8782);
      }
    }
    // むき出しの床に積もった瓦礫
    for (let r = 0; r < Math.min(5, Math.ceil((N[1] - N[0]) * (N[3] - N[2]) / 14)); r++) {
      const u = tokyoRnd(id + f * 3, 110 + r), v = tokyoRnd(id + f * 3, 116 + r);
      M.boxC(N[0] + 0.8 + u * Math.max(0, N[1] - N[0] - 1.6), ya + 0.14, N[2] + 0.8 + v * Math.max(0, N[3] - N[2] - 1.6), 0.9 + v * 1.3, 0.22 + u * 0.2, 0.7 + u * 1.1, r % 2 ? TOKYO_CONCRETE : 0x6b6965, [(u - 0.5) * 0.5, v * 6.28, (v - 0.5) * 0.5], null, null, TK_NB);
    }
    // むき出しの床（この階で新しく欠けた範囲）と、縁の鉄筋・垂れた床のかけら
    const floorQ = (a, c, e, g) => { if (c - a > 0.05 && g - e > 0.05) M.quad([[a, ya, g], [c, ya, g], [c, ya, e], [a, ya, e]], [0, 1, 0], flat, 0x6f6c66); };
    if (!P) floorQ(N[0], N[1], N[2], N[3]);
    else { floorQ(brk.sx < 0 ? P[1] : N[0], brk.sx < 0 ? N[1] : P[0], N[2], N[3]); floorQ(P[0], P[1], brk.sz < 0 ? P[3] : N[2], brk.sz < 0 ? N[3] : P[2]); }
    for (let r = 0; r < 3; r++) {
      const u = tokyoRnd(id + f, 80 + r), onZ = r !== 1 || N[1] - N[0] > b.w - 0.01, rx = onZ ? N[0] + 0.5 + u * (N[1] - N[0] - 1) : cx - brk.sx * 0.5, rz = onZ ? cz - brk.sz * 0.5 : N[2] + 0.5 + u * (N[3] - N[2] - 1);
      M.boxC(rx, ya + 0.75, rz, 0.07, 1.5, 0.07, TOKYO_REBAR, [onZ ? brk.sz * (0.5 + u * 0.7) : (u - 0.5), 0, onZ ? (u - 0.5) : -brk.sx * (0.5 + u * 0.7)], null, null, TK_SIDE);
    }
    if (f === fk) { const mxn = (N[0] + N[1]) / 2; M.boxC(mxn + (tokyoRnd(id, 83) - 0.5) * 2, ya + 0.35, brk.sz > 0 ? N[3] - 1 : N[2] + 1, Math.min(3.2, N[1] - N[0] - 0.4), 0.24, 2, TOKYO_CONCRETE, [brk.sz * 0.42, 0, (tokyoRnd(id, 84) - 0.5) * 0.3]); }
  }
  // 足元に落ちたかけら（見た目だけ。低いので遮蔽物にはならない）
  if (brk) {
    const cx = brk.sx < 0 ? x0 : x1, cz = brk.sz < 0 ? z0 : z1;
    for (let r = 0; r < 6; r++) {
      const u = tokyoRnd(id, 86 + r), v = tokyoRnd(id, 92 + r), along = r % 2 === 0, px = along ? cx - brk.sx * (u * brk.wx[brk.wx.length - 1] * 0.9) : cx + brk.sx * (0.6 + v * 2.6), pz = along ? cz + brk.sz * (0.6 + v * 2.6) : cz - brk.sz * (u * brk.wz[brk.wz.length - 1] * 0.9);
      M.boxC(px, G.hAt(px, pz) - base + 0.16, pz, 1.1 + u * 1.5, 0.24, 0.9 + v * 1.1, r % 3 ? TOKYO_CONCRETE : dark, [(v - 0.5) * 0.5, u * 6.28, (u - 0.5) * 0.5], null, null, TK_NB);
    }
  }
  // 看板・庇は欠けの掛からない面だけ
  { const sp = spans(floors - 1); addTokyoSigns(M, lot, faces.map((f, s) => f.concat([!brk || sp[s][1] - sp[s][0] > (s < 2 ? b.w : b.d) - 0.01])), h, cell, tint); }
  // 屋上: 防水シート・立ち上がり・判定と同じ 2 つの箱（塔屋と、その上の機械箱）・むき出しの鉄筋
  { const N = notch(floors - 1), sp = spans(floors - 1), roofQ = (a, c, e, g) => { if (c - a > 0.05 && g - e > 0.05) M.quad([[a, h, g], [c, h, g], [c, h, e], [a, h, e]], [0, 1, 0], roofUV, 0x7d7f7b); };
    if (!N) { for (const [a, c] of [[x0, b.x], [b.x, x1]]) for (const [e, g] of [[z0, b.z], [b.z, z1]]) roofQ(a, c, e, g); }
    else { roofQ(brk.sx < 0 ? N[1] : x0, brk.sx < 0 ? x1 : N[0], z0, z1); roofQ(N[0], N[1], brk.sz < 0 ? N[3] : z0, brk.sz < 0 ? z1 : N[2]); }
    sp.forEach(([lo, hi], s) => {
      if (hi - lo < 0.6) return;
      const c = edge[s], t = 0.25;
      if (s < 2) M.box(lo, hi, h, h + 0.4, s === 0 ? c - t : c, s === 0 ? c : c + t, TOKYO_CONCRETE, TK_NB); else M.box(s === 2 ? c - t : c, s === 2 ? c : c + t, h, h + 0.4, lo + t, hi - t, TOKYO_CONCRETE, TK_NB);
    });
    res.parts.slice(1).forEach((q, k) => {
      const y0 = q.minY - base, y1 = q.maxY - base;
      if (k === 0) { M.box(q.minX, q.maxX, y0, y1, q.minZ, q.maxZ, TOKYO_CONCRETE, TK_NB); M.quad([[q.minX + 0.6, y0, q.maxZ + 0.02], [q.minX + 1.6, y0, q.maxZ + 0.02], [q.minX + 1.6, Math.min(y1, y0 + 2.05), q.maxZ + 0.02], [q.minX + 0.6, Math.min(y1, y0 + 2.05), q.maxZ + 0.02]], [0, 0, 1], tokyoAtlasUV(...misc(MI.DOOR))); }
      else M.boxT(q.minX, q.maxX, y0, y1, q.minZ, q.maxZ, misc(MI.TANK), 0xdfe3e2, misc(MI.ROOF), TK_NB);
    });
    if (!brk) for (let r = 0; r < 3; r++) { const rx = x0 + 1 + tokyoRnd(id, 61 + r) * (b.w - 2), rz = z0 + 1 + tokyoRnd(id, 64 + r) * (b.d - 2); M.boxC(rx, h + 0.8, rz, 0.07, 1.9, 0.07, TOKYO_REBAR, [(tokyoRnd(id, 67 + r) - 0.5) * 0.9, 0, (tokyoRnd(id, 70 + r) - 0.5) * 0.9], null, null, TK_SIDE); }
    if (b.ember) { const N0 = notch(fk), ex = N0 ? (N0[0] + N0[1]) / 2 : x0 + b.w * 0.3, ez = N0 ? (N0[2] + N0[3]) / 2 : z0 + b.d * 0.3, ey = base + (N0 ? fk * F : h) + 0.08; embers.push([ex, ey, ez, 1.6], [ex + 0.8, ey, ez + 1.1, 0.9]); }
  }
  const mat = mats.B.clone(), m = M.mesh(mat, false);
  m.position.y = base;
  addTokyoOccluder(res.parts, [mat]);
  return mat;
}

// ---------------------------------------------------------------- 腰高の遮蔽物（判定と同じ大きさのコンクリートの障害物）
function buildCityLookCover(mats, c, res) {
  const M = new TokyoMesher(), h = res.obs.h, x0 = c.x - c.w / 2, x1 = c.x + c.w / 2, z0 = c.z - c.d / 2, z1 = c.z + c.d / 2, alongX = c.w >= c.d, BR = TOKYO_REGION.misc(TOKYO_MISC.BARRIER);
  const n = Math.max(1, Math.round((alongX ? c.w : c.d) / 2.8)), in0 = 0.16;
  M.box(x0, x1, -2.6, 0.38, z0, z1, TOKYO_CONCRETE, TK_NB);
  for (let i = 0; i < n; i++) {
    const a = i / n, e = (i + 1) / n, gap = 0.03;
    if (alongX) M.boxT(x0 + c.w * a + gap, x0 + c.w * e - gap, 0.38, h, z0 + in0, z1 - in0, BR, 0xffffff, TOKYO_REGION.misc(TOKYO_MISC.FLAT), TK_NB);
    else M.boxT(x0 + in0, x1 - in0, 0.38, h, z0 + c.d * a + gap, z0 + c.d * e - gap, BR, 0xffffff, TOKYO_REGION.misc(TOKYO_MISC.FLAT), TK_NB);
  }
  const mat = mats.B.clone(), m = M.mesh(mat, false);
  m.position.y = res.obs.baseY;
  addTokyoOccluder(res.parts, [mat]);
}

// ---------------------------------------------------------------- 動けない外側（地面・大通りの続き・遠くの街並み）
function buildCityLookOutskirts(mats) {
  const G = new TokyoMesher(), R = new TokyoMesher(), far = 1100, y = CITY_LOOK_GROUND_Y, soil = _tkC.setRGB(...CITY_SOIL_RGB[0]).getHex(), t = CITY_LOOK_TILE;
  // 外側の地面は、地面の格子（±246m）のまわりの 4 枚。格子の下には、深いクレーターより低い面を 1 枚敷く（粗い網のすき間から空が見えないように）
  const gq = (x0, x1, z0, z1, yy) => G.quad([[x0, yy, z1], [x1, yy, z1], [x1, yy, z0], [x0, yy, z0]], [0, 1, 0], [[x0 / t[2], z1 / t[2]], [x1 / t[2], z1 / t[2]], [x1 / t[2], z0 / t[2]], [x0 / t[2], z0 / t[2]]], soil), q = 245;
  gq(-far, far, -far, -q, y); gq(-far, far, q, far, y); gq(-far, -q, -q, q, y); gq(q, far, -q, q, y); gq(-q, q, -q, q, -4.2);
  for (const [a, b, c, e] of [[-14.4, 14.4, 244, far], [-14.4, 14.4, -far, -244], [244, far, -14.4, 14.4], [-far, -244, -14.4, 14.4]]) R.quad([[a, y + 0.05, e], [b, y + 0.05, e], [b, y + 0.05, c], [a, y + 0.05, c]], [0, 1, 0], [[a / t[0], e / t[0]], [b / t[0], e / t[0]], [b / t[0], c / t[0]], [a / t[0], c / t[0]]]);
  G.mesh(mats.soil, false); R.mesh(mats.road, false);
  // 遠くの街並み（中心から見える面だけ。大通りと外周の通りの先には建てない）
  const M = new TokyoMesher(TOKYO_FLAT_UV);
  for (let gx = -21; gx <= 21; gx++) for (let gz = -21; gz <= 21; gz++) {
    const x = gx * 27, z = gz * 27, d = Math.hypot(x, z), id = (gx + 30) * 67 + gz + 30;
    if (d < 268 || d > 560 || Math.abs(x) < 26 || Math.abs(z) < 26 || Math.abs(Math.abs(x) - 108) < 14 || Math.abs(Math.abs(z) - 108) < 14) continue;
    const w = 9 + tokyoRnd(id, 21) * 3, e = 9 + tokyoRnd(id, 22) * 3, nf = tokyoRnd(id, 26) < 0.07 ? 10 + Math.floor(tokyoRnd(id, 27) * 11) : Math.min(8, 2 + Math.floor(Math.pow(tokyoRnd(id, 23), 1.5) * (4 + d / 110))), h = nf * TOKYO_FLOOR;
    const tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 24) * 8)], cell = nf >= 10 ? 1 + id % 2 : Math.floor(tokyoRnd(id, 25) * 3);
    [[x - w, z + e, x + w, z + e, [0, 0, 1]], [x + w, z - e, x - w, z - e, [0, 0, -1]], [x + w, z + e, x + w, z - e, [1, 0, 0]], [x - w, z - e, x - w, z + e, [-1, 0, 0]]].forEach(([ax, az, bx, bz, nn], s) => { if (nn[0] * x + nn[2] * z < 0) addTokyoFacade(M, ax, az, bx, bz, 0, nf, nn, cell, tint, id * 4 + s, 1, true); });
    M.quad([[x - w, h, z + e], [x + w, h, z + e], [x + w, h, z - e], [x - w, h, z - e]], [0, 1, 0], null, TOKYO_CONCRETE_DARK);
  }
  const mat = mats.far.clone(), mesh = M.mesh(mat, false);
  mat.userData.noBake = true;
  mesh.position.y = y;
  return mat;
}

// ---------------------------------------------------------------- 街灯（見た目だけ）と、残り火の光
function buildCityLookLights(mats, G, embers) {
  const P = new TokyoMesher(), L = new TokyoMesher([0.5, 0.5]), uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const ns of [true, false]) for (const side of [-1, 1]) for (let s = -226; s <= 226; s += 41) {
    const o = side * 16.8, x = ns ? o : s, z = ns ? s : o;
    if (Math.abs(s) < 24 || Math.abs(Math.abs(s) - 108) < 14 || Math.hypot(x, z) > 240 || obstacles.some((q) => Math.abs(x - q.x) < q.halfW + 1.5 && Math.abs(z - q.z) < q.halfD + 1.5)) continue;
    const y = G.hAt(x, z) - 0.2, hx = ns ? x - side * 2.3 : x, hz = ns ? z : z - side * 2.3;
    P.cyl(x, y + 4.6, z, 0.11, 9.2, 5, 0x5a6064, 'y', false);
    P.boxC((x + hx) / 2, y + 9.1, (z + hz) / 2, ns ? 2.3 : 0.1, 0.1, ns ? 0.1 : 2.3, 0x5a6064, null, null, null, ns ? TK_ENDX : TK_ENDZ);
    P.boxC(hx, y + 9.05, hz, ns ? 0.9 : 0.34, 0.14, ns ? 0.34 : 0.9, 0x2a2d30);
    // 灯り（十字の光の板）と、路面の明るい円
    L.quad([[hx - 0.8, y + 8.1, hz], [hx + 0.8, y + 8.1, hz], [hx + 0.8, y + 9.7, hz], [hx - 0.8, y + 9.7, hz]], [0, 0, 1], uv);
    L.quad([[hx, y + 8.1, hz - 0.8], [hx, y + 8.1, hz + 0.8], [hx, y + 9.7, hz + 0.8], [hx, y + 9.7, hz - 0.8]], [1, 0, 0], uv);
    const gy = Math.max(G.hAt(hx - 6, hz), G.hAt(hx + 6, hz), G.hAt(hx, hz - 6), G.hAt(hx, hz + 6), G.hAt(hx, hz)) + 0.06;
    L.quad([[hx - 7, gy, hz + 7], [hx + 7, gy, hz + 7], [hx + 7, gy, hz - 7], [hx - 7, gy, hz - 7]], [0, 1, 0], uv);
  }
  P.mesh(mats.paint.clone(), false);
  const g = L.mesh(mats.glow, false); g.receiveShadow = false; g.renderOrder = 2; g.visible = getCityWeather().windowLight > 0.01; tokyoLook.glowMeshes.push(g);
  // 残り火（クレーターの底と、燃えた建物の屋上）: いつも光る
  if (embers.length) {
    const E = new TokyoMesher([0.5, 0.5]);
    for (const [x, y, z, s] of embers) E.quad([[x - s, y, z + s], [x + s, y, z + s], [x + s, y, z - s], [x - s, y, z - s]], [0, 1, 0], uv);
    const m = E.mesh(new THREE.MeshBasicMaterial({ map: mats.glow.map, color: 0xff6a22, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), false);
    m.receiveShadow = false; m.renderOrder = 2;
  }
}

// ---------------------------------------------------------------- 組み立て（02c の buildVoxelCityArena から。地面の高さができたあと）
// G = { n: 格子の数, cs: 1 マスの大きさ, half: 格子の半分の幅, heights, cellMats }
// addObstacles(buildingLook, coverLook) = 判定を作りながら、見た目を作る関数を呼ぶ（判定を作る順番は 02c が決める）
function buildCityLook(G, addObstacles) {
  clearAreaProps();
  const mats = createTokyoMaterials(), embers = [];
  addTokyoSoilMaterial(mats);
  cityLookCorners(G);
  voxelTerrain.look = G.hAt;
  G.tris = buildCityLookTerrain(mats, G);
  buildCityLookLines(mats, G);
  buildCityLookDebris(mats, G);
  tokyoFacadeMats = [buildCityLookOutskirts(mats)];
  cityWindowMat = tokyoFacadeMats[0];   // 天候の切替（setCityWeather）が窓明かりを合わせる材質
  // クレーターの底の残り火
  for (let gz = 0; gz < G.n; gz++) for (let gx = 0; gx < G.n; gx++) if (G.cellMats[gz * G.n + gx] === 9) { const x = -G.half + (gx + 0.5) * G.cs, z = -G.half + (gz + 0.5) * G.cs; embers.push([x, G.hAt(x, z) + 0.07, z, 1.1]); }
  let bi = 0;
  addObstacles((b, res, plan) => { const i = bi++; tokyoFacadeMats.push(plan ? buildCityLookBroken(mats, b, res, plan, i, embers) : buildCityLookBuilding(mats, b, res, i, embers, G)); }, (c, res) => buildCityLookCover(mats, c, res));
  buildCityLookLights(mats, G, embers);
  // 影と隅の暗がりを焼き込み、材質に反映する（東京と同じ）
  bakeTokyoShadows();
  patchTokyoBakeIn(arenaGroup);
  applyTokyoWallShade(arenaGroup);
  setRealtimeShadowRange(REALTIME_SHADOW_RANGE_TOKYO);
}
