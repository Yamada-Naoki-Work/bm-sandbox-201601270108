// ============================================================================
// 02h-city-look.js
// 市街地（VOXEL_CITY）の見た目。当たり判定（1.2m 格子の地面の高さ・建物と遮蔽物の箱）は 02c-arena-voxel-city.js のまま変えず、
// 見た目だけを東京ステージと同じ仕組み（02e-arena-tokyo.js の形の道具・02f-tokyo-look.js の模様と材質・影の焼き込み）で作る。
//  - 地面: 判定は 0.3m 刻みの段々だが、見た目は格子の角の高さ（まわり 4 マスの平均）をつないだなだらかな面。判定との差は最大 0.15m
//    道路＝アスファルト、歩道＝平板、ほか＝土と瓦礫（焦げ・草地は頂点の色でなじませる）。平らな所は大きな 1 枚にまとめる
//  - 建物: 判定の箱と同じ大きさの雑居ビル（半壊）。屋上の 2 つの箱（塔屋・機械箱）も判定と同じ位置と大きさ
//  - 遮蔽物: 判定と同じ大きさのコンクリートの障害物
//  - 壊れる小物（車など）は置かない（当たりや爆発が増えて、このマップの遊びが変わるため）
// 主な定義: buildCityLook
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const CITY_LOOK_CHUNKS = 4;            // 地面を縦横この数に分ける（見えない所を描かない）
const CITY_LOOK_TILE = [18, 5, 9];     // 模様 1 枚の大きさ（m）: 道路・歩道・土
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
  const matOf = [mats.road, mats.walk, mats.soil], per = Math.ceil(n / CITY_LOOK_CHUNKS), visited = new Uint8Array(n * n);
  let tris = 0;
  for (let cz = 0; cz < CITY_LOOK_CHUNKS; cz++) for (let cx = 0; cx < CITY_LOOK_CHUNKS; cx++) for (let k = 0; k < 3; k++) {
    const pos = [], nor = [], uv = [], col = [], idx = [], tile = CITY_LOOK_TILE[k], gx0 = cx * per, gx1 = Math.min(n, gx0 + per), gz0 = cz * per, gz1 = Math.min(n, gz0 + per);
    // 角 (i, j) の頂点を足す。up = 平らな面（真上向き）
    const vert = (i, j, up) => {
      const q = j * N1 + i, x = -half + i * cs, z = -half + j * cs;
      pos.push(x, Hc[q], z); uv.push(x / tile, z / tile);
      if (up) nor.push(0, 1, 0); else nor.push(Nc[q * 3], Nc[q * 3 + 1], Nc[q * 3 + 2]);
      if (k === 2) col.push(Cc[q * 3], Cc[q * 3 + 1], Cc[q * 3 + 2]); else col.push(1, 1, 1);
      return pos.length / 3 - 1;
    };
    for (let gz = gz0; gz < gz1; gz++) for (let gx = gx0; gx < gx1; gx++) {
      const id = gz * n + gx;
      if (visited[id] || cityGroundClass(cellMats[id]) !== k) continue;
      if (flat(gx, gz, k)) {
        // 同じ高さ（土は同じ色）の平らなマスを、長方形にまとめて 1 枚に
        const h = Hc[gz * N1 + gx], key = Ck[gz * N1 + gx], same = (a, b) => a < gx1 && b < gz1 && !visited[b * n + a] && cityGroundClass(cellMats[b * n + a]) === k && flat(a, b, k) && Math.abs(Hc[b * N1 + a] - h) < 1e-4 && (k !== 2 || Ck[b * N1 + a] === key);
        let w = 1, d = 1;
        while (same(gx + w, gz)) w++;
        grow: while (gz + d < gz1) { for (let e = 0; e < w; e++) if (!same(gx + e, gz + d)) break grow; d++; }
        for (let b = 0; b < d; b++) for (let a = 0; a < w; a++) visited[(gz + b) * n + gx + a] = 1;
        const v0 = vert(gx, gz + d, true), v1 = vert(gx + w, gz + d, true), v2 = vert(gx + w, gz, true), v3 = vert(gx, gz, true);
        idx.push(v0, v1, v2, v0, v2, v3);
      } else {
        // 傾いたマス: 高さの差が小さいほうの対角で 2 つに割る
        visited[id] = 1;
        const q = gz * N1 + gx, v0 = vert(gx, gz + 1, false), v1 = vert(gx + 1, gz + 1, false), v2 = vert(gx + 1, gz, false), v3 = vert(gx, gz, false);
        if (Math.abs(Hc[q + N1] - Hc[q + 1]) <= Math.abs(Hc[q + N1 + 1] - Hc[q])) idx.push(v0, v1, v2, v0, v2, v3); else idx.push(v1, v2, v3, v1, v3, v0);
      }
    }
    if (!idx.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, matOf[k]);
    m.receiveShadow = true;
    arenaGroup.add(m);
    tris += idx.length / 3;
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
  const { n, cs, half, cellMats } = G, M = new TokyoMesher();
  for (let gz = 6; gz < n - 6; gz += 5) for (let gx = 6; gx < n - 6; gx += 5) {
    const r1 = cellHash(gx, gz, 21), wx = -half + (gx + 0.5) * cs, wz = -half + (gz + 0.5) * cs, mat = cellMats[gz * n + gx];
    if (r1 < 0.86 || Math.hypot(wx, wz - 48) < 14 || mat === 2 || Math.hypot(wx, wz) > 258) continue;
    const r2 = cellHash(gx, gz, 22), r3 = cellHash(gx, gz, 23), x = wx + (r2 - 0.5) * 2, z = wz + (r3 - 0.5) * 2, s = 0.5 + r2 * 0.9, g = 0.42 + r2 * 0.2;
    const hex = mat === 4 || mat === 5 || mat === 9 ? 0x3d2a22 : _tkC.setRGB(g + 0.03, g, g - 0.02).getHex();
    M.boxC(x, G.hAt(x, z) + s * 0.1, z, s, 0.2 + r3 * 0.3, 0.5 + r1 * 0.8, hex, [(r3 - 0.5) * 0.7, r2 * 6.28, (r1 - 0.93) * 3], null, null, TK_NB);
    if (r3 < 0.3) M.boxC(x + 0.5, G.hAt(x, z) + 0.5, z - 0.3, 0.06, 1.3, 0.06, TOKYO_REBAR, [(r1 - 0.9) * 6, 0, (r2 - 0.5) * 1.6], null, null, TK_SIDE);
  }
  M.mesh(mats.C.clone(), false);
}

// ---------------------------------------------------------------- 建物（判定の箱と同じ大きさの雑居ビル。半壊）
// b = 02c の配置（x, z, w, h, d, ember）、res = createObstacle の戻り値（obs・parts。parts[1], [2] は屋上の箱）
function buildCityLookBuilding(mats, b, res, i, embers) {
  const M = new TokyoMesher(), F = TOKYO_FLOOR, x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, h = b.h, base = res.obs.baseY;
  const floors = Math.max(1, Math.floor(h / F + 0.01)), top = floors * F, id = 700 + i * 7, tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 17) * 8)], cell = Math.floor(tokyoRnd(id, 18) * 3), dark = _tkC.setHex(tint).multiplyScalar(0.7).getHex();
  const lot = { x0, x1, z0, z1, floors, id }, MI = TOKYO_MISC, misc = TOKYO_REGION.misc;
  const faces = [[x0, z1, x1, z1, [0, 0, 1], true], [x1, z0, x0, z0, [0, 0, -1], true], [x1, z1, x1, z0, [1, 0, 0], true], [x0, z0, x0, z1, [-1, 0, 0], true]];
  // 形は足元を y = 0 として作り、あとで網ごと地面の高さへ上げる
  faces.forEach((f, s) => {
    const [ax, az, bx, bz, nn] = f, p = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t];
    addTokyoShopfront(M, f, id * 4 + s, tint);
    if (floors > 1) addTokyoFacade(M, ax, az, bx, bz, 1, floors, nn, cell, tint, id * 4 + s, [0.9, 1]);
    if (h - top > 0.05) M.quad([p(0, top), p(1, top), p(1, h), p(0, h)], nn, tokyoAtlasUV(...misc(MI.FLAT)), dark);        // いちばん上の帯（階の高さの端数）
    M.quad([p(0, -2.6), p(1, -2.6), p(1, 0), p(0, 0)], nn, null, TOKYO_CONCRETE_DARK, 0.7);                               // 地面より下（まわりが低い所で見える基礎）
  });
  addTokyoSigns(M, lot, faces, h, cell, tint);
  // 屋上: 防水シート・立ち上がり・判定と同じ 2 つの箱（塔屋と、その上の機械箱）・むき出しの鉄筋
  { const uv = tokyoAtlasUV(...misc(MI.ROOF)), mx = b.x, mz = b.z;
    for (const [a, c] of [[x0, mx], [mx, x1]]) for (const [e, g] of [[z0, mz], [mz, z1]]) M.quad([[a, h, g], [c, h, g], [c, h, e], [a, h, e]], [0, 1, 0], uv, 0x7d7f7b);
    M.box(x0, x1, h, h + 0.4, z0, z0 + 0.25, TOKYO_CONCRETE, TK_NB); M.box(x0, x1, h, h + 0.4, z1 - 0.25, z1, TOKYO_CONCRETE, TK_NB);
    M.box(x0, x0 + 0.25, h, h + 0.4, z0 + 0.25, z1 - 0.25, TOKYO_CONCRETE, TK_NB | TK_ENDZ); M.box(x1 - 0.25, x1, h, h + 0.4, z0 + 0.25, z1 - 0.25, TOKYO_CONCRETE, TK_NB | TK_ENDZ);
    res.parts.slice(1).forEach((q, k) => {
      const y0 = q.minY - base, y1 = q.maxY - base;
      if (k === 0) { M.box(q.minX, q.maxX, y0, y1, q.minZ, q.maxZ, TOKYO_CONCRETE, TK_NB); M.quad([[q.minX + 0.6, y0, q.maxZ + 0.02], [q.minX + 1.6, y0, q.maxZ + 0.02], [q.minX + 1.6, Math.min(y1, y0 + 2.05), q.maxZ + 0.02], [q.minX + 0.6, Math.min(y1, y0 + 2.05), q.maxZ + 0.02]], [0, 0, 1], tokyoAtlasUV(...misc(MI.DOOR))); }
      else M.boxT(q.minX, q.maxX, y0, y1, q.minZ, q.maxZ, misc(MI.TANK), 0xdfe3e2, misc(MI.ROOF), TK_NB);
    });
    for (let r = 0; r < 3; r++) { const rx = x0 + 1 + tokyoRnd(id, 61 + r) * (b.w - 2), rz = z0 + 1 + tokyoRnd(id, 64 + r) * (b.d - 2); M.boxC(rx, h + 0.8, rz, 0.07, 1.9, 0.07, TOKYO_REBAR, [(tokyoRnd(id, 67 + r) - 0.5) * 0.9, 0, (tokyoRnd(id, 70 + r) - 0.5) * 0.9], null, null, TK_SIDE); }
    if (b.ember) embers.push([x0 + b.w * 0.3, base + h + 0.08, z0 + b.d * 0.3, 1.6], [x0 + b.w * 0.34, base + h + 0.08, z0 + b.d * 0.36, 0.9]);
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
  G.quad([[-far, y, far], [far, y, far], [far, y, -far], [-far, y, -far]], [0, 1, 0], [[-far / t[2], far / t[2]], [far / t[2], far / t[2]], [far / t[2], -far / t[2]], [-far / t[2], -far / t[2]]], soil);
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
  addObstacles((b, res) => tokyoFacadeMats.push(buildCityLookBuilding(mats, b, res, bi++, embers)), (c, res) => buildCityLookCover(mats, c, res));
  buildCityLookLights(mats, G, embers);
  // 影と隅の暗がりを焼き込み、材質に反映する（東京と同じ）
  bakeTokyoShadows();
  patchTokyoBakeIn(arenaGroup);
  applyTokyoWallShade(arenaGroup);
  setRealtimeShadowRange(REALTIME_SHADOW_RANGE_TOKYO);
}
