// ============================================================================
// 02e-arena-tokyo.js
// 東京・高層オフィス街（半壊）。ENVスレの配置図 案1 を、動いて確かめるための仮のステージ
//  - 寸法は機体 3.33m（新 IRONCLAD の実寸）が基準。1階・1スパンとも 4m。x = 東、z = 南
//  - ビルは 1 棟につき 2 回の描画（外壁・コンクリート）。外壁の模様は 3 種を全棟で共有し、材質だけ棟ごとに複製する（カメラとの間に入ったら半透明にするため）
//  - 動けない部分は obstacles（箱）、瓦礫の山と陥没の坂は voxelTerrain.heights（1m の格子の高さ）で表す。見た目もその高さから作る
//  - 倒れかけたビルは、頭上にある箱（passUnder: true）を階段状に並べて下をくぐれるようにする
//  - 乗用車・街灯は壊れる小物（見た目だけ。当たり判定なし・同期なし。updateAreaProps）
// 主な定義: TOKYO_BUILDINGS, TOKYO_LAUNCH_POINTS, TOKYO_RAMPS, TokyoMesher, buildTokyoCityArena, resetAreaProps, updateAreaProps
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---------------------------------------------------------------- 配置（m）
// [x0, x1, z0, z1, 高さ, 外壁(G=ガラス S=石張り R=横長窓), 低層部31mに塔が載る]
const TOKYO_BUILDINGS = [
  // 大通り沿い 中央
  [-60, -24, -42, 2, 120, 'G', 1], [-108, -68, -42, 2, 31, 'S'], [-60, -24, 10, 46, 88, 'S', 1], [-108, -68, 10, 46, 104, 'R'],
  [24, 56, -42, -14, 112, 'R'], [64, 108, -42, -6, 31, 'S'], [64, 108, 46, 82, 60, 'S'], [24, 56, 46, 82, 96, 'G', 1],
  // 北
  [-60, -24, -116, -78, 140, 'R'], [-108, -68, -116, -78, 48, 'S'], [-60, -24, -212, -172, 110, 'G', 1], [-108, -68, -206, -172, 72, 'R'],
  [24, 60, -120, -78, 31, 'S'], [68, 108, -120, -78, 118, 'G', 1], [24, 108, -168, -150, 24, 'R'], [24, 64, -216, -176, 128, 'S', 1], [72, 108, -206, -176, 56, 'R'],
  // 南
  [-64, -24, 118, 156, 31, 'S'], [-108, -72, 118, 156, 92, 'G'], [-60, -24, 164, 212, 124, 'R', 1], [-108, -68, 164, 204, 40, 'S'],
  [68, 108, 118, 160, 100, 'S', 1], [24, 108, 196, 214, 31, 'R'],
  // 西の外側
  [-172, -134, -42, -4, 64, 'S'], [-218, -180, -42, -4, 96, 'G'], [-222, -180, 4, 40, 72, 'R'], [-214, -134, 48, 82, 31, 'S'],
  [-176, -134, -120, -78, 104, 'G'], [-210, -184, -116, -78, 44, 'S'], [-184, -134, -164, -128, 56, 'R'], [-172, -134, 118, 156, 84, 'R'], [-206, -180, 118, 140, 36, 'S'],
  // 東の外側
  [134, 172, -42, -4, 88, 'R'], [180, 222, -42, -4, 48, 'S'], [134, 176, 4, 44, 31, 'S'], [184, 222, 4, 44, 112, 'G'], [134, 170, 52, 82, 64, 'S'], [178, 214, 52, 82, 31, 'R'],
  [134, 176, -120, -78, 40, 'S'], [184, 210, -116, -78, 80, 'G'], [134, 182, -164, -128, 96, 'S'], [184, 206, 118, 140, 60, 'R']
];
// 半壊したビル。bites: えぐれた球 [x, y, z, 半径]、solids: 当たり判定の箱 [x0, x1, z0, z1, 高さ]
const TOKYO_BROKEN = [
  { box: [-108, -24, 54, 82, 32, 'S'], bites: [[-24, 31, 68, 17]], solids: [[-108, -44, 54, 82, 32], [-44, -24, 54, 82, 12]] },
  { box: [64, 108, 2, 38, 136, 'G'], bites: [[64, 120, 20, 34], [64, 60, 2, 14]], solids: [[64, 108, 2, 38, 136]] },
  { box: [-108, -24, -164, -124, 32, 'S'], bites: [[-24, 31, -140, 16]], solids: [[-108, -44, -164, -124, 32], [-44, -24, -164, -124, 12]] },
  { box: [-172, -134, 4, 40, 32, 'S'], bites: [[-134, 30, 24, 15]], solids: [[-172, -150, 4, 40, 32], [-150, -134, 4, 40, 12]] },
  { box: [134, 176, 118, 156, 32, 'S'], bites: [[134, 31, 118, 17]], solids: [[150, 176, 118, 156, 32], [134, 150, 118, 156, 12]] }
];
// 大通りをまたいで西のビルへ寄りかかるビル（根元の位置・傾き・幅・長さ）
const TOKYO_LEAN = { x: 46, y: -6, z: 16, deg: 48, w: 28, d: 28, len: 92 };
// 陥没した大通り（地下鉄の跡）と、崩れた路面の坂。坂は [x0, x1, z0, z1, 高い側]（高い側の端が 0m、反対の端が底）
const TOKYO_HOLE = { x0: -13, x1: 13, z0: 118, z1: 172, depth: 6 };
const TOKYO_RAMPS = [[-11, 2, 155, 172, 'S'], [-1, 12, 118, 135, 'N'], [5, 13, 142, 153, 'E'], [-13, -6, 136, 147, 'W']];
// 瓦礫の山 [x, z, 半径, 高さ, 破片の数]
const TOKYO_RUBBLE = [[-19, 68, 14, 3.4, 190], [61, 20, 11, 3.6, 110], [-19, -140, 13, 3.0, 150], [-131, 24, 10, 2.8, 110], [132, 117, 11, 2.8, 110],
  [18, 2, 10, 2.2, 110], [18, 31, 11, 2.6, 130], [-20, 20, 11, 2.8, 150], [-6, 33, 7, 1.1, 60]];
// コンクリートの障害物（高さ 1.8m。腰高の遮蔽物）[x0, x1, z]・[x, z0, z1]
const TOKYO_BARRIERS_X = [[-1, 11, -26], [-14, -5, -8], [-4, 11, 76], [-13, -4, 50], [-12, 0, -100], [2, 12, -150], [-80, -70, -60], [70, 80, 100], [-90, -80, 96]];
const TOKYO_BARRIERS_Z = [[60, -68, -56], [-60, 94, 106], [-121, -30, -21], [121, 40, 49], [160, -66, -57], [-170, 95, 104]];
// 乗り物 [x, z, 向き(0=南北 1=東西), 種類]。bus・truck は動かない遮蔽物、car・van は壊れる小物
const TOKYO_VEHICLES = [
  [-9.6, 60, 0, 'bus'], [-90, -65, 1, 'bus'], [9, 100, 0, 'bus'], [6, -104, 0, 'truck'], [-50, 106, 1, 'truck'], [90, -54, 1, 'truck'], [121, 92, 0, 'bus'],
  [8, -8, 0, 'car'], [-6, -17, 0, 'car'], [9.6, -33, 0, 'van'], [-9.4, -36, 0, 'car'], [5.6, 56, 0, 'car'], [9.4, 68, 0, 'car'], [6, 40, 1, 'van'], [-4, 44, 0, 'car'], [12, 47, 0, 'car'],
  [-9, -92, 0, 'car'], [8, -128, 0, 'car'], [-7, -170, 0, 'van'], [-60, -55, 1, 'car'], [48, -66, 1, 'car'], [72, -64, 1, 'van'], [60, 93, 1, 'car'], [-30, 95, 1, 'car'], [-124, 10, 0, 'car'],
  [-118, -20, 0, 'car'], [124, 60, 0, 'van'], [118, -10, 0, 'car'], [-11, 190, 0, 'car'], [9, 206, 0, 'car'], [6, 184, 0, 'car'], [150, 100, 1, 'car'], [-160, -60, 1, 'car']
];
// カタパルト射出の位置と着地の目標 [x, z, 目標x, 目標z]。高いビルに囲まれているので、道路の端から道路に沿って射出する
const TOKYO_LAUNCH_POINTS = [[0, -240, 0, -178], [-234, -60, -172, -60], [234, -60, 172, -60], [-220, 100, -158, 100], [220, 100, 158, 100],
  [-121, -212, -121, -150], [121, -212, 121, -150], [-121, 212, -121, 150], [121, 212, 121, 150]];

function tokyoRnd(i, salt = 0) { return cellHash(i, salt * 3 + 1, 50 + salt); }

// ---------------------------------------------------------------- 模様
function tokyoCanvasTexture(size, draw) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  draw(cv.getContext('2d'), size);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
// 外壁: 8×8 の枠（1枠 = 幅4m × 階高4m）。lit = 窓明かり（発光の模様）
function createTokyoFacadeTexture(kind, lit) {
  const P = lit ? 32 : 64, k = P / 64, salt = { G: 1, S: 2, R: 3 }[kind];
  return tokyoCanvasTexture(P * 8, (c, size) => {
    if (lit) { c.fillStyle = bmCss('black'); c.fillRect(0, 0, size, size); }
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const X = x * P, Y = y * P, id = y * 8 + x, r = (s) => tokyoRnd(id, salt * 10 + s);
      const broken = r(1) < 0.14, j = Math.round((r(2) - 0.5) * 16);
      const windows = kind === 'G' ? [[2, 2, 29, 46], [33, 2, 29, 46]] : kind === 'S' ? [[9, 14, 20, 36], [35, 14, 20, 36]] : [[0, 16, 31, 32], [33, 16, 31, 32]];
      if (lit) {
        if (broken || r(3) > 0.09) continue;
        c.fillStyle = r(4) < 0.6 ? 'rgb(255,206,140)' : 'rgb(190,214,235)';
        const w = windows[r(5) < 0.5 ? 0 : 1];
        c.fillRect(X + w[0] * k, Y + w[1] * k, w[2] * k, w[3] * k);
        continue;
      }
      c.fillStyle = { G: 'rgb(84,94,101)', S: `rgb(${150 + j},${143 + j},${131 + j})`, R: `rgb(${166 + j},${167 + j},${165 + j})` }[kind];
      c.fillRect(X, Y, P, P);
      windows.forEach(([wx, wy, ww, wh], n) => {
        c.fillStyle = broken ? 'rgb(12,13,14)' : `rgb(${50 + j},${62 + j},${71 + j})`;
        c.fillRect(X + wx, Y + wy, ww, wh);
        if (broken) {   // 割れ残ったガラス
          const fx = r(6 + n) < 0.5, fy = r(8 + n) < 0.4, cx = X + wx + (fx ? ww : 0), cy = Y + wy + (fy ? wh : 0);
          c.fillStyle = 'rgb(118,132,138)';
          c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + (fx ? -1 : 1) * ww * (0.25 + r(10 + n) * 0.5), cy); c.lineTo(cx, cy + (fy ? -1 : 1) * wh * (0.25 + r(12 + n) * 0.5)); c.fill();
        } else {
          c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(X + wx, Y + wy, ww, 3);
          if (r(14 + n) < 0.4) { c.fillStyle = 'rgba(186,186,176,0.45)'; c.fillRect(X + wx, Y + wy, ww, wh * (0.15 + r(16 + n) * 0.45)); }   // ブラインド
        }
      });
      if (kind === 'G') { c.fillStyle = 'rgb(56,66,73)'; c.fillRect(X + 2, Y + 50, 60, 12); }
      else { c.fillStyle = 'rgba(0,0,0,0.2)'; c.fillRect(X, Y + 62, P, 2); if (kind === 'S') c.fillRect(X, Y, 1, P); }
    }
  });
}
function createTokyoGroundTexture(paved) {
  return tokyoCanvasTexture(paved ? 256 : 512, (c, size) => {
    if (paved) {
      for (let i = 0; i < 64; i++) {
        const v = 128 + Math.round((tokyoRnd(i, 41) - 0.5) * 26);
        c.fillStyle = 'rgb(108,105,100)'; c.fillRect((i % 8) * 32, (i >> 3) * 32, 32, 32);
        c.fillStyle = `rgb(${v + 4},${v},${v - 6})`; c.fillRect((i % 8) * 32 + 1, (i >> 3) * 32 + 1, 30, 30);
      }
      return;
    }
    c.fillStyle = 'rgb(78,78,80)'; c.fillRect(0, 0, size, size);
    for (let i = 0; i < 5000; i++) {
      c.fillStyle = tokyoRnd(i, 42) < 0.5 ? 'rgba(20,20,20,0.12)' : 'rgba(170,170,170,0.08)';
      c.fillRect(tokyoRnd(i, 43) * size, tokyoRnd(i, 44) * size, 1 + tokyoRnd(i, 45) * 3, 1 + tokyoRnd(i, 46) * 3);
    }
    c.strokeStyle = 'rgba(14,14,14,0.45)';
    for (let n = 0; n < 4; n++) {   // ひび
      let x = tokyoRnd(n, 47) * size, y = tokyoRnd(n, 48) * size; const a = tokyoRnd(n, 49) * 6.28;
      c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 18; k++) { x += Math.cos(a) * 5 + (tokyoRnd(n * 20 + k, 50) - 0.5) * 11; y += Math.sin(a) * 5 + (tokyoRnd(n * 20 + k, 51) - 0.5) * 11; c.lineTo(x, y); }
      c.stroke();
    }
  });
}

// ---------------------------------------------------------------- 形をまとめる入れ物（面を足していき、最後に 1 つのジオメトリにする）
const _tkV = new THREE.Vector3(), _tkN = new THREE.Vector3(), _tkM = new THREE.Matrix4(), _tkQ = new THREE.Quaternion(), _tkE = new THREE.Euler(), _tkP = new THREE.Vector3(), _tkS = new THREE.Vector3(), _tkC = new THREE.Color();
const TOKYO_BOX_FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((n) => {
  const u = n[1] ? [1, 0, 0] : [-n[2] || 0, 0, n[0] || 0].map((v) => -v), v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  return { n, c: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [0, 1, 2].map((i) => (n[i] + u[i] * a + v[i] * b) / 2)) };
});
class TokyoMesher {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  // 4点（反時計回り）と法線・模様の座標・色
  quad(p, n, uv, hex = 0xffffff, shade = 1) {
    const b = this.pos.length / 3;
    _tkC.setHex(hex);
    for (let i = 0; i < 4; i++) {
      this.pos.push(p[i][0], p[i][1], p[i][2]); this.nor.push(n[0], n[1], n[2]);
      this.uv.push(uv ? uv[i][0] : 0, uv ? uv[i][1] : 0); this.col.push(_tkC.r * shade, _tkC.g * shade, _tkC.b * shade);
    }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  // 中心と大きさ（と回転）で箱を足す
  boxC(x, y, z, w, h, d, hex, rot = null) {
    _tkQ.setFromEuler(rot ? _tkE.set(rot[0], rot[1], rot[2]) : _tkE.set(0, 0, 0));
    _tkM.compose(_tkP.set(x, y, z), _tkQ, _tkS.set(w, h, d));
    for (const f of TOKYO_BOX_FACES) {
      const n = _tkN.set(f.n[0], f.n[1], f.n[2]).applyQuaternion(_tkQ);
      this.quad(f.c.map((c) => { _tkV.set(c[0], c[1], c[2]).applyMatrix4(_tkM); return [_tkV.x, _tkV.y, _tkV.z]; }), [n.x, n.y, n.z], null, hex, f.n[1] < 0 ? 0.7 : 1);
    }
  }
  box(x0, x1, y0, y1, z0, z1, hex) { this.boxC((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, hex); }
  // 外壁の 4 面（模様は 1枠 4m に合わせる）
  walls(x0, x1, y0, y1, z0, z1, off = 0) {
    const f0 = y0 / 32, f1 = f0 + Math.max(1, Math.round((y1 - y0) / 4)) / 8;
    const wx = Math.max(1, Math.round((x1 - x0) / 4)) / 8, wz = Math.max(1, Math.round((z1 - z0) / 4)) / 8;
    const uv = (w) => [[off, f0], [off + w, f0], [off + w, f1], [off, f1]];
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], uv(wx));
    this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], uv(wx));
    this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], uv(wz));
    this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], uv(wz));
  }
  mesh(mat, shadow = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = shadow; m.receiveShadow = true;
    arenaGroup.add(m);
    return m;
  }
}

// ---------------------------------------------------------------- 当たり判定
// 箱を1つ登録する。視線の判定（raycastWalls）には、描かない箱の網を使う
//   opts.waist: 腰高の遮蔽物 / opts.passUnder: 頭上にあり、下をくぐれる
function addTokyoCollider(x0, x1, y0, y1, z0, z1, opts = {}) {
  const w = x1 - x0, h = y1 - y0, d = z1 - z0, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
  mesh.position.set(x, (y0 + y1) / 2, z);
  mesh.visible = false;
  arenaGroup.add(mesh);
  mesh.updateMatrixWorld(true);
  const obs = { mesh, x, z, w, h, d, baseY: y0, topY: y1, halfW: w / 2, halfD: d / 2, isWaistHigh: Boolean(opts.waist), passUnder: Boolean(opts.passUnder) };
  if (opts.passUnder) obs.hitMinY = y0;   // 弾が当たる下端（ふだんは地面の下 2m まで伸ばしている）
  mesh.userData.obstacle = obs;
  obstacles.push(obs);
  raycastWalls.push(mesh);
  return { obs, minX: x0, maxX: x1, minY: y0, maxY: y1, minZ: z0, maxZ: z1 };
}
// カメラと機体のあいだに入ったら半透明にする（parts のどれかに掛かったら、mats 全部）
function addTokyoOccluder(parts, mats) {
  const lo = (k) => Math.min(...parts.map((p) => p[k])), hi = (k) => Math.max(...parts.map((p) => p[k]));
  occluders.push({ obs: parts.length === 1 ? parts[0].obs : null, parts: parts.length > 1 ? parts : null, minX: lo('minX'), maxX: hi('maxX'), minY: lo('minY'), maxY: hi('maxY'), minZ: lo('minZ'), maxZ: hi('maxZ'),
    meshMat: mats[0], extraMats: mats.slice(1), trimMat: null, opacity: 1.0, isTransparent: false });
}

// ---------------------------------------------------------------- ビル
const TOKYO_CONCRETE = 0x8f8b83, TOKYO_CONCRETE_DARK = 0x5f5b55, TOKYO_SHUTTER = 0x1b1d20, TOKYO_REBAR = 0x6a4430;
function addTokyoBuilding([x0, x1, z0, z1, h, kind, podium], i, mats) {
  const wall = new TokyoMesher(), low = podium ? new TokyoMesher() : null, con = new TokyoMesher(), off = Math.floor(tokyoRnd(i, 1) * 8) / 8;
  const y0 = 5.2;   // 1階（柱とシャッター）の上から外壁
  if (podium) {
    low.walls(x0, x1, y0, 32, z0, z1, off);
    con.box(x0 - 0.5, x1 + 0.5, 32, 33.2, z0 - 0.5, z1 + 0.5, TOKYO_CONCRETE);
    wall.walls(x0 + 5, x1 - 5, 33.2, h, z0 + 5, z1 - 5, off);
    con.box(x0 + 4.8, x1 - 4.8, h, h + 0.8, z0 + 4.8, z1 - 4.8, TOKYO_CONCRETE);
    con.box(x0 + 9, x1 - 9, h + 0.8, h + 5, z0 + 9, z1 - 9, TOKYO_CONCRETE_DARK);
  } else {
    wall.walls(x0, x1, y0, h, z0, z1, off);
    con.box(x0 - 0.3, x1 + 0.3, h, h + 1, z0 - 0.3, z1 + 0.3, TOKYO_CONCRETE);
    con.box(x0 + 6, x1 - 6, h + 1, h + 4.5, z0 + 6, z1 - 6, TOKYO_CONCRETE_DARK);
  }
  addTokyoGroundFloor(con, x0, x1, z0, z1);
  const used = [mats[kind].clone(), mats.C.clone()];
  wall.mesh(used[0]);
  con.mesh(used[1]);
  if (low) { used.push(mats.S.clone()); low.mesh(used[2]); }
  const parts = [addTokyoCollider(x0, x1, 0, podium ? 33.2 : h + 1, z0, z1)];
  if (podium) parts.push(addTokyoCollider(x0 + 5, x1 - 5, 33.2, h + 0.8, z0 + 5, z1 - 5));
  addTokyoOccluder(parts, used);
  return used;
}
function addTokyoGroundFloor(con, x0, x1, z0, z1) {
  con.box(x0 + 0.4, x1 - 0.4, 0, 4.6, z0 + 0.4, z1 - 0.4, TOKYO_SHUTTER);
  con.box(x0 - 0.3, x1 + 0.3, 4.6, 5.2, z0 - 0.3, z1 + 0.3, TOKYO_CONCRETE);
  const nx = Math.round((x1 - x0) / 8), nz = Math.round((z1 - z0) / 8);
  for (let i = 0; i <= nx; i++) for (const z of [z0 + 0.5, z1 - 0.5]) con.boxC(x0 + 0.5 + (x1 - x0 - 1) * i / nx, 2.3, z, 1, 4.6, 1, TOKYO_CONCRETE);
  for (let i = 1; i < nz; i++) for (const x of [x0 + 0.5, x1 - 0.5]) con.boxC(x, 2.3, z0 + 0.5 + (z1 - z0 - 1) * i / nz, 1, 4.6, 1, TOKYO_CONCRETE);
}
// えぐれたビルの形: 4m の格子で、残った外壁と、えぐれた所のまわりの床・柱・鉄筋を作る
function buildTokyoBrokenShape(x0, x1, z0, z1, h, bites, seed) {
  const wall = new TokyoMesher(), con = new TokyoMesher();
  const nx = Math.round((x1 - x0) / 4), nz = Math.round((z1 - z0) / 4), nf = Math.round(h / 4), cx = (x1 - x0) / nx, cz = (z1 - z0) / nz;
  const gone = (i, f, k, shrink = 0) => {
    const x = x0 + (i + 0.5) * cx, y = f * 4 + 2, z = z0 + (k + 0.5) * cz, n = (cellHash(i * 7 + f, k * 5 + f, seed) - 0.5) * 8;
    return bites.some((b) => Math.hypot(x - b[0], y - b[1], z - b[2]) + n < b[3] - shrink);
  };
  for (let f = 0; f < nf; f++) for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    const x = x0 + (i + 0.5) * cx, y = f * 4, z = z0 + (k + 0.5) * cz, g = gone(i, f, k), near = gone(i, f, k, -8);
    if (f === nf - 1 ? !g : near && !gone(i, f, k, 3)) con.boxC(x, y + 3.8, z, cx, 0.4, cz, g ? TOKYO_CONCRETE_DARK : TOKYO_CONCRETE);
    if (near && !g && (i + k) % 2 === 0) con.boxC(x, y + 1.8, z, 0.8, 3.6, 0.8, TOKYO_CONCRETE_DARK);
    if (near && g && !gone(i, f, k, 4)) for (let r = 0; r < 2; r++) con.boxC(x + (cellHash(i + r, k, seed + 1) - 0.5) * 3, y + 3, z + (cellHash(i, k + r, seed + 2) - 0.5) * 3, 0.08, 1.8, 0.08, TOKYO_REBAR, [(cellHash(i, f + r, seed + 3) - 0.5) * 1.2, 0, (cellHash(f + r, k, seed + 4) - 0.5) * 1.2]);
    if (g) continue;
    const X0 = x - cx / 2, X1 = x + cx / 2, Z0 = z - cz / 2, Z1 = z + cz / 2, uv = (u) => [[u / 8, f / 8], [(u + 1) / 8, f / 8], [(u + 1) / 8, (f + 1) / 8], [u / 8, (f + 1) / 8]];
    // 外周と、えぐれて口が開いた側の面（内側は暗い壁）
    const side = (edge, open, p, n, u) => { if (edge) wall.quad(p, n, uv(u)); else if (open()) con.quad(p, n, null, 0x2c2a28); };
    side(k === nz - 1, () => gone(i, f, k + 1), [[X0, y, Z1], [X1, y, Z1], [X1, y + 4, Z1], [X0, y + 4, Z1]], [0, 0, 1], i);
    side(k === 0, () => gone(i, f, k - 1), [[X1, y, Z0], [X0, y, Z0], [X0, y + 4, Z0], [X1, y + 4, Z0]], [0, 0, -1], i);
    side(i === nx - 1, () => gone(i + 1, f, k), [[X1, y, Z1], [X1, y, Z0], [X1, y + 4, Z0], [X1, y + 4, Z1]], [1, 0, 0], k);
    side(i === 0, () => gone(i - 1, f, k), [[X0, y, Z0], [X0, y, Z1], [X0, y + 4, Z1], [X0, y + 4, Z0]], [-1, 0, 0], k);
  }
  return { wall, con };
}
function addTokyoLeaningTower(mats) {
  const L = TOKYO_LEAN, a = THREE.MathUtils.degToRad(L.deg), dirX = -Math.sin(a), dirY = Math.cos(a), hw = L.w / 2;
  const { wall, con } = buildTokyoBrokenShape(-hw, hw, -L.d / 2, L.d / 2, L.len, [[-hw, 48, 10, 11], [hw, 70, -14, 13], [hw, L.len, 14, 15]], 71);
  con.box(-hw + 0.2, hw - 0.2, 0, 0.4, -L.d / 2 + 0.2, L.d / 2 - 0.2, TOKYO_CONCRETE_DARK);
  const used = [mats.R.clone(), mats.C.clone()];
  for (const m of [wall.mesh(used[0]), con.mesh(used[1])]) { m.position.set(L.x, L.y, L.z); m.rotation.z = a; }
  // 断面の四角形（傾いた長方形）を x 方向に 4m ずつ切り、その下端〜上端を箱にする
  const c = [[-hw, 0], [hw, 0], [hw, L.len], [-hw, L.len]].map(([u, v]) => [L.x + u * dirY + v * dirX, L.y - u * dirX + v * dirY]);
  const span = (x) => {   // x での断面の高さの範囲
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 4; i++) {
      const p = c[i], q = c[(i + 1) % 4], t = (x - p[0]) / (q[0] - p[0]);
      if (t >= 0 && t <= 1) { const y = p[1] + (q[1] - p[1]) * t; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    }
    return [lo, hi];
  };
  const xMin = Math.min(...c.map((p) => p[0])), xMax = Math.max(...c.map((p) => p[0])), n = Math.round((xMax - xMin) / 4), parts = [];
  for (let i = 0; i < n; i++) {
    const X0 = xMin + (xMax - xMin) * i / n, X1 = xMin + (xMax - xMin) * (i + 1) / n, m = span((X0 + X1) / 2);
    if (m[1] < 0.5) continue;
    const y0 = Math.max(0, m[0]);
    parts.push(addTokyoCollider(X0, X1, y0, m[1], L.z - L.d / 2, L.z + L.d / 2, { passUnder: y0 >= 3.6 }));
  }
  addTokyoOccluder(parts, used);
  return used;
}

// ---------------------------------------------------------------- 地面の高さ（1m の格子）
function tokyoRubbleHeight(R, x, z) {
  const d = Math.hypot(x - R[0], z - R[1]) / (R[2] * 0.8);
  return d >= 1 ? 0 : R[3] * 0.6 * Math.pow(1 - d, 1.25) * (0.8 + 0.4 * cellHash(Math.floor(x), Math.floor(z), 61));
}
function tokyoRampHeight([x0, x1, z0, z1, high], x, z) {
  if (x < x0 || x > x1 || z < z0 || z > z1) return -Infinity;
  const t = high === 'S' ? (z1 - z) / (z1 - z0) : high === 'N' ? (z - z0) / (z1 - z0) : high === 'E' ? (x1 - x) / (x1 - x0) : (x - x0) / (x1 - x0);
  return -TOKYO_HOLE.depth * t;
}
const TOKYO_SIDEWALK_X = [[-246, -125], [-117, -15], [15, 117], [125, 246]], TOKYO_SIDEWALK_Z = [[-246, -69], [-51, 91], [109, 246]];
function isTokyoSidewalk(x, z) {
  return TOKYO_SIDEWALK_X.some(([a, b]) => x > a && x < b) && TOKYO_SIDEWALK_Z.some(([a, b]) => z > a && z < b);
}
function buildTokyoTerrain(half) {
  const n = half * 2, heights = new Float32Array(n * n), cellMats = new Uint8Array(n * n), H = TOKYO_HOLE;
  for (let gz = 0; gz < n; gz++) for (let gx = 0; gx < n; gx++) {
    const x = gx - half + 0.5, z = gz - half + 0.5, id = gz * n + gx, walk = isTokyoSidewalk(x, z);
    let h = walk ? 0.2 : 0, mat = walk ? 3 : 1;
    if (x > H.x0 && x < H.x1 && z > H.z0 && z < H.z1) {
      h = -H.depth; mat = 0;
      for (const R of TOKYO_RAMPS) h = Math.max(h, tokyoRampHeight(R, x, z));
    }
    for (const R of TOKYO_RUBBLE) { const r = tokyoRubbleHeight(R, x, z); if (r > 0.12) { h += r; mat = 6; } }
    heights[id] = h; cellMats[id] = mat;
  }
  Object.assign(voxelTerrain, { enabled: true, cellSize: 1, gridCount: n, halfSpan: half, heights, cellMats });
}

// ---------------------------------------------------------------- 地面・瓦礫・乗り物・小物の見た目
function buildTokyoGround(mats) {
  const road = new TokyoMesher(), walk = new TokyoMesher(), line = new TokyoMesher(), con = new TokyoMesher(), H = TOKYO_HOLE;
  const flat = (M, x0, x1, z0, z1, y, tile, hex) => M.quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0], [[x0, z1], [x1, z1], [x1, z0], [x0, z0]].map(([u, v]) => [u / tile, v / tile]), hex);
  const far = 900;
  flat(road, -far, H.x0, -far, far, 0, 18); flat(road, H.x1, far, -far, far, 0, 18); flat(road, H.x0, H.x1, -far, H.z0, 0, 18); flat(road, H.x0, H.x1, H.z1, far, 0, 18);
  for (const [a, b] of TOKYO_SIDEWALK_X) for (const [c, d] of TOKYO_SIDEWALK_Z) {
    flat(walk, a, b, c, d, 0.2, 5);
    // 縁石（側面だけ）
    for (const [p, q, n] of [[[a, d], [b, d], [0, 0, 1]], [[b, c], [a, c], [0, 0, -1]], [[b, d], [b, c], [1, 0, 0]], [[a, c], [a, d], [-1, 0, 0]]]) con.quad([[p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], 0.2, q[1]], [p[0], 0.2, p[1]]], n, null, TOKYO_CONCRETE);
  }
  // 白線（車線・外側線・横断歩道）
  const cross = (z) => (z > -80 && z < -40) || (z > 80 && z < 120), hole = (z) => z > H.z0 - 4 && z < H.z1 + 4;
  for (let z = -244; z < 240; z += 10) if (!cross(z) && !cross(z + 6)) {
    if (!hole(z) && !hole(z + 5)) for (const x of [-7.4, 7.4]) flat(line, x - 0.09, x + 0.09, z, z + 5, 0.02, 1);
    for (const x of [-14, 14]) flat(line, x - 0.08, x + 0.08, z, z + 10, 0.02, 1);
  }
  for (let x = -240; x < 240; x += 10) for (const z of [-60, 100]) if (Math.abs(x + 2) > 26 && Math.abs(Math.abs(x + 2) - 121) > 12) flat(line, x, x + 5, z - 0.09, z + 0.09, 0.02, 1);
  for (const z of [-74, -46, 86, 114]) if (!hole(z)) for (let x = -14; x < 14; x += 1) flat(line, x, x + 0.5, z - 2, z + 2, 0.02, 1);
  for (const x of [-20, 20]) for (const Z of [-60, 100]) for (let z = -8.5; z < 8.5; z += 1) flat(line, x - 2, x + 2, Z + z, Z + z + 0.5, 0.02, 1);
  // 陥没: 壁・底・レール・坂（坂は高さの格子と同じ面。厚み 0.7m）
  const y = -H.depth;
  con.quad([[H.x0, y, H.z1], [H.x1, y, H.z1], [H.x1, y, H.z0], [H.x0, y, H.z0]], [0, 1, 0], null, TOKYO_CONCRETE_DARK);
  const wallQ = (p, n) => con.quad(p, n, null, 0x6b675f);
  wallQ([[H.x0, y, H.z1], [H.x0, y, H.z0], [H.x0, 0, H.z0], [H.x0, 0, H.z1]], [1, 0, 0]); wallQ([[H.x1, y, H.z0], [H.x1, y, H.z1], [H.x1, 0, H.z1], [H.x1, 0, H.z0]], [-1, 0, 0]);
  wallQ([[H.x0, y, H.z0], [H.x1, y, H.z0], [H.x1, 0, H.z0], [H.x0, 0, H.z0]], [0, 0, 1]); wallQ([[H.x1, y, H.z1], [H.x0, y, H.z1], [H.x0, 0, H.z1], [H.x1, 0, H.z1]], [0, 0, -1]);
  for (const x of [-9.6, -8.4, 8.4, 9.6]) con.box(x - 0.05, x + 0.05, y, y + 0.16, H.z0, H.z1, 0x8b8f93);
  for (const R of TOKYO_RAMPS) {
    const [x0, x1, z0, z1] = R, e = 1e-4, h = (x, z) => tokyoRampHeight(R, THREE.MathUtils.clamp(x, x0 + e, x1 - e), THREE.MathUtils.clamp(z, z0 + e, z1 - e));
    const p = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]].map(([x, z]) => [x, h(x, z), z]);
    const n = new THREE.Vector3(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]).cross(new THREE.Vector3(p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2])).normalize();
    road.quad(p, [n.x, n.y, n.z], p.map((q) => [q[0] / 18, q[2] / 18]));
    for (let i = 0; i < 4; i++) {   // 割れた断面
      const a = p[i], b = p[(i + 1) % 4], m = [(b[2] - a[2]), 0, -(b[0] - a[0])], l = Math.hypot(m[0], m[2]);
      con.quad([[a[0], y, a[2]], [b[0], y, b[2]], b, a], [-m[0] / l, 0, -m[2] / l], null, 0x4c4a47);
    }
  }
  road.mesh(mats.road, false); walk.mesh(mats.walk, false);
  const lm = line.mesh(mats.line, false); lm.renderOrder = 1;
  con.mesh(mats.C.clone());
}
function buildTokyoRubble(mats) {
  const M = new TokyoMesher();
  TOKYO_RUBBLE.forEach((R, n) => {
    // 山そのもの（高さの格子と同じ面）
    const r = Math.ceil(R[2]), H = (x, z) => tokyoRubbleHeight(R, x + 0.5, z + 0.5), base = getTokyoBaseHeight;
    for (let i = -r; i < r; i++) for (let k = -r; k < r; k++) {
      const x = Math.floor(R[0]) + i, z = Math.floor(R[1]) + k, h = [H(x, z + 1), H(x + 1, z + 1), H(x + 1, z), H(x, z)];
      if (Math.max(...h) < 0.12) continue;
      const p = [[x, z + 1], [x + 1, z + 1], [x + 1, z], [x, z]].map(([a, b], j) => [a + 0.5, base(a, b) + h[j] - 0.05, b + 0.5]);
      const nx = (h[3] + h[0] - h[1] - h[2]) / 2, nz = (h[3] + h[2] - h[0] - h[1]) / 2, l = Math.hypot(nx, 1, nz);
      M.quad(p, [nx / l, 1 / l, nz / l], null, 0x57524b, 0.8 + 0.35 * cellHash(x, z, 62));
    }
    // 破片
    for (let i = 0; i < R[4]; i++) {
      const q = (s) => cellHash(i, n * 13 + s, 63), a = q(1) * 6.283, d = Math.sqrt(q(2)) * R[2], k = 1 - d / R[2], x = R[0] + Math.cos(a) * d, z = R[1] + Math.sin(a) * d;
      const s = (0.35 + 0.8 * q(3)) * (0.6 + (q(4) < 0.12 ? 2.4 : 1) * k), y = base(x, z) + tokyoRubbleHeight(R, x, z);
      const g = Math.round(110 + q(5) * 46), hex = (g << 16) | ((g - 4) << 8) | (g - 11);
      M.boxC(x, y + s * 0.12, z, s * (1 + q(6) * 1.2), s * (0.3 + q(7) * 0.4), s * (0.8 + q(8)), hex, [(q(9) - 0.5) * 1.3, q(10) * 6.28, (q(11) - 0.5) * 1.3]);
      if (q(12) < 0.12) M.boxC(x, y + 0.7, z, 0.07, 1.4 + q(13) * 2, 0.07, TOKYO_REBAR, [(q(14) - 0.5) * 1.8, 0, (q(15) - 0.5) * 1.8]);
    }
  });
  M.mesh(mats.C.clone());
}
function getTokyoBaseHeight(x, z) { return isTokyoSidewalk(x, z) ? 0.2 : 0; }

const TOKYO_VEHICLE_SIZE = { car: [1.75, 4.4, 1.45], van: [1.9, 4.8, 2.0], bus: [2.5, 10.5, 3.1], truck: [2.3, 8, 3.0] };
const TOKYO_CAR_COLORS = [0xd2d2d0, 0x26282b, 0x7d8286, 0x8c2a26, 0x2f4360, 0xbfb9a8];
// 乗り物の形（中心が原点・前が -z）。車体は白（色は instanceColor か hex を掛ける）
function addTokyoVehicleShape(M, kind, hex) {
  const [w, l, h] = TOKYO_VEHICLE_SIZE[kind], glass = 0x15181b;
  if (kind === 'car') {
    M.boxC(0, 0.58, 0, w, 0.52, l, hex);
    M.boxC(0, 1.12, 0.2, w * 0.86, 0.56, l * 0.5, glass);
    M.boxC(0, 1.41, 0.2, w * 0.8, 0.08, l * 0.42, hex);
  } else if (kind === 'truck') {
    M.boxC(0, 1.3, -l / 2 + 0.9, w * 0.95, 1.9, 1.8, hex); M.boxC(0, 1.75, -l / 2 + 0.75, w * 0.97, 0.7, 1.56, glass);
    M.boxC(0, 1.75, 0.95, w, 2.5, l - 2, 0xb9b9b4);
  } else {
    M.boxC(0, h / 2 + 0.17, 0, w, h - 0.35, l, hex);
    M.boxC(0, h * 0.66, -0.05, w + 0.04, h * 0.32, l * 0.96, glass);
  }
  const r = kind === 'bus' || kind === 'truck' ? 0.48 : 0.33;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) M.boxC(sx * w * 0.45, r, sz * l * 0.32, 0.26, r * 2, r * 2, 0x101113);
}
// 壊れる小物: 同じ形を 1 回で描く。props の1つずつに状態を持つ
const areaProps = { list: [], meshes: {}, used: 0, dirty: false };
let _apO = null;   // 使うときに作る（読み込み時に作ると、見た目の乱数の並びが変わる）
function setAreaPropMatrix(p) {
  if (!_apO) _apO = new THREE.Object3D();
  _apO.position.set(p.x, p.y, p.z);
  _apO.scale.set(1, 1, 1);
  if (p.kind === 'lamp') { _apO.rotation.set(0, 0, 0); _apO.quaternion.setFromAxisAngle(_tkV.set(p.dz, 0, -p.dx), p.fall * 1.5); _apO.quaternion.multiply(_tkQ.setFromAxisAngle(_tkN.set(0, 1, 0), p.yaw)); }
  else { _apO.rotation.set(0, p.yaw, 0); _apO.scale.set(1 + 0.12 * p.fall, 1 - 0.55 * p.fall, 1 + 0.05 * p.fall); }
  _apO.updateMatrix();
  areaProps.meshes[p.kind].setMatrixAt(p.i, _apO.matrix);
  areaProps.meshes[p.kind].instanceMatrix.needsUpdate = true;
}
function addAreaProps(kind, items, M, mat, colors) {
  const src = M.mesh(mat), mesh = new THREE.InstancedMesh(src.geometry, mat, items.length);
  arenaGroup.remove(src);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  arenaGroup.add(mesh);
  areaProps.meshes[kind] = mesh;
  items.forEach((it, i) => {
    const p = { kind, i, x: it.x, y: it.y, z: it.z, yaw: it.yaw, r: it.r, hit: false, fall: 0, dx: 0, dz: 1 };
    areaProps.list.push(p);
    if (colors) mesh.setColorAt(i, _tkC.setHex(colors[i % colors.length]));
    setAreaPropMatrix(p);
  });
}
function clearAreaProps() { areaProps.list.length = 0; areaProps.meshes = {}; }
// 試合のやり直しで元に戻す（16-app-ui.js の resetAll）
function resetAreaProps() {
  for (const p of areaProps.list) if (p.hit) { p.hit = false; p.fall = 0; setAreaPropMatrix(p); }
}
function hitAreaProp(p, fromX, fromZ, force) {
  p.hit = true;
  const dx = p.x - fromX, dz = p.z - fromZ, l = Math.hypot(dx, dz) || 1;
  p.dx = dx / l; p.dz = dz / l;
  _tkP.set(p.x, p.y + 0.8, p.z);
  spawnParticles(_tkP, _tkN.set(p.dx, 0.8, p.dz), p.kind === 'lamp' ? bmHex('amber-400') : bmHex('slate-400'), p.kind === 'lamp' ? 4 : 9, 3 + force, 0.6);
}
// 刻みごと: 機体が触れたか、範囲爆発に入った小物を壊す（見た目だけ。勝敗に関わる値は変えない）
function updateAreaProps(dt) {
  if (!areaProps.list.length) return;
  for (const p of areaProps.list) {
    if (p.hit) { if (p.fall < 1) { p.fall = Math.min(1, p.fall + dt * (p.kind === 'lamp' ? 1.2 + p.fall * 5 : 9)); setAreaPropMatrix(p); } continue; }
    const touch = (pos) => Math.abs(pos.y - p.y) < 1.6 && Math.hypot(pos.x - p.x, pos.z - p.z) < p.r + MECH_RADIUS * 0.6;
    if (!mech.isDestroyed && touch(mech.pos)) { hitAreaProp(p, mech.pos.x, mech.pos.z, 2); continue; }
    const e = enemies.find((u) => u.alive && u.kind !== 'DRONE' && touch(u.pos));
    if (e) { hitAreaProp(p, e.pos.x, e.pos.z, 2); continue; }
    const b = areaExplosions.find((x) => x.age < 0.2 && x.group.position.distanceTo(_tkP.set(p.x, p.y + 0.8, p.z)) < (x.radius || 0) + p.r * 0.5);
    if (b) { hitAreaProp(p, b.group.position.x, b.group.position.z, 5); }
  }
}

function buildTokyoVehiclesAndProps(mats) {
  const solid = new TokyoMesher();
  TOKYO_VEHICLES.filter((v) => v[3] === 'bus' || v[3] === 'truck').forEach(([x, z, r, kind], i) => {
    const one = new TokyoMesher(), [w, l, h] = TOKYO_VEHICLE_SIZE[kind];
    addTokyoVehicleShape(one, kind, kind === 'bus' ? [0xb8b4a6, 0x8d9ba3, 0x9c8f6e][i % 3] : 0x5b6a78);
    const mat = mats.paint.clone(), m = one.mesh(mat);
    m.position.set(x, 0, z); m.rotation.y = r ? Math.PI / 2 : 0;
    const hx = (r ? l : w) / 2, hz = (r ? w : l) / 2;
    addTokyoOccluder([addTokyoCollider(x - hx, x + hx, 0, h, z - hz, z + hz)], [mat]);
  });
  for (const kind of ['car', 'van']) {
    const M = new TokyoMesher();
    addTokyoVehicleShape(M, kind, 0xffffff);
    const list = TOKYO_VEHICLES.filter((v) => v[3] === kind);
    addAreaProps(kind, list.map(([x, z, r], i) => ({ x, y: 0, z, yaw: (r ? Math.PI / 2 : 0) + (tokyoRnd(i, 30) - 0.5) * 0.7, r: 1.5 })), M, mats.paint, TOKYO_CAR_COLORS);
  }
  // 街灯（高さ 9m。車道の側へ腕を出す）と、葉の落ちた並木
  const lamp = new TokyoMesher(), lamps = [], tree = new TokyoMesher();
  lamp.boxC(0, 4.5, 0, 0.18, 9, 0.18, 0x5a6064); lamp.boxC(1.2, 8.95, 0, 2.4, 0.12, 0.12, 0x5a6064); lamp.boxC(2.3, 8.84, 0, 1.0, 0.12, 0.3, 0x1c1e20);
  const blocked = (x, z) => TOKYO_RUBBLE.some((R) => Math.hypot(x - R[0], z - R[1]) < R[2]) || (x > 10 && z > -14 && z < 46) || (z > -84 && z < -36) || (z > 76 && z < 124);
  for (let i = 0; i < 32; i++) for (const s of [-1, 1]) {
    const x = s * 16.6, z = -236 + i * 15;
    if (blocked(x, z) || Math.hypot(x, z) > 240) continue;
    if (i % 2) lamps.push({ x, y: 0.2, z, yaw: s > 0 ? Math.PI : 0, r: 0.4 });
    else {
      const grow = (px, py, pz, l, r, ax, az, d, id) => {
        const v = new THREE.Vector3(Math.sin(ax), Math.cos(ax) * Math.cos(az), Math.sin(az)).normalize(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v), e = new THREE.Euler().setFromQuaternion(q);
        tree.boxC(px + v.x * l / 2, py + v.y * l / 2, pz + v.z * l / 2, r, l, r, 0x4a4139, [e.x, e.y, e.z]);
        if (d) for (let c = 0; c < 3; c++) { const t = 0.8 + tokyoRnd(id * 3 + c, 31) * 0.2; grow(px + v.x * l * t, py + v.y * l * t, pz + v.z * l * t, l * 0.68, r * 0.55, ax + (tokyoRnd(id * 3 + c, 32) - 0.5) * 1.6, az + (tokyoRnd(id * 3 + c, 33) - 0.5) * 1.6, d - 1, id * 3 + c + 1); }
      };
      grow(x, 0.2, z, 3.2, 0.34, 0, 0, 3, i * 4 + s + 2);
    }
  }
  addAreaProps('lamp', lamps, lamp, mats.paint.clone(), null);
  tree.mesh(mats.C.clone());
}
function buildTokyoBarriers(mats) {
  const add = (x0, x1, z0, z1) => {
    const M = new TokyoMesher(), alongX = x1 - x0 > z1 - z0, n = Math.max(1, Math.round((alongX ? x1 - x0 : z1 - z0) / 3)), y = getTokyoBaseHeight((x0 + x1) / 2, (z0 + z1) / 2);
    for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n - 0.012;
      if (alongX) { const X0 = x0 + (x1 - x0) * a, X1 = x0 + (x1 - x0) * b; M.box(X0, X1, y, y + 0.35, z0, z1, TOKYO_CONCRETE); M.box(X0, X1, y + 0.35, y + 1.8, z0 + 0.22, z1 - 0.22, TOKYO_CONCRETE); }
      else { const Z0 = z0 + (z1 - z0) * a, Z1 = z0 + (z1 - z0) * b; M.box(x0, x1, y, y + 0.35, Z0, Z1, TOKYO_CONCRETE); M.box(x0 + 0.22, x1 - 0.22, y + 0.35, y + 1.8, Z0, Z1, TOKYO_CONCRETE); }
    }
    const mat = mats.C.clone();
    M.mesh(mat);
    addTokyoOccluder([addTokyoCollider(x0, x1, y, y + 1.8, z0, z1, { waist: true })], [mat]);
  };
  for (const [a, b, z] of TOKYO_BARRIERS_X) add(a, b, z - 0.4, z + 0.4);
  for (const [x, a, b] of TOKYO_BARRIERS_Z) add(x - 0.4, x + 0.4, a, b);
  // 陥没の中に残った地下鉄の柱（坂に重なる所は除く）
  const H = TOKYO_HOLE, M = new TokyoMesher(), mat = mats.C.clone(), parts = [];
  for (let z = H.z0 + 5; z < H.z1; z += 9) for (const x of [-5, 5]) {
    if (TOKYO_RAMPS.some((R) => x + 2 > R[0] && x - 2 < R[1] && z + 2 > R[2] && z - 2 < R[3])) continue;
    const h = 3 + tokyoRnd(z + x, 34) * 2.4;
    M.box(x - 0.5, x + 0.5, -H.depth, -H.depth + h, z - 0.5, z + 0.5, TOKYO_CONCRETE);
    parts.push(addTokyoCollider(x - 0.5, x + 0.5, -H.depth, -H.depth + h, z - 0.5, z + 0.5));
  }
  M.mesh(mat);
  if (parts.length) addTokyoOccluder(parts, [mat]);
}
// 動けない外側の街並み（見た目だけ）。外壁の種類ごとに 1 回で描く
function buildTokyoOutskirts(mats) {
  const W = { G: new TokyoMesher(), S: new TokyoMesher(), R: new TokyoMesher() }, roof = new TokyoMesher(), keys = ['G', 'S', 'R'];
  for (let gx = -13; gx <= 13; gx++) for (let gz = -13; gz <= 13; gz++) {
    const x = gx * 48, z = gz * 48, d = Math.hypot(x, z), id = (gx + 20) * 41 + gz + 20;
    if (d < 292 || d > 640 || Math.abs(x) < 44 || Math.abs(z + 60) < 34 || Math.abs(z - 100) < 34) continue;
    const w = 14 + tokyoRnd(id, 21) * 5, e = 14 + tokyoRnd(id, 22) * 5, h = Math.round((8 + Math.pow(tokyoRnd(id, 23), 1.4) * 30)) * 4;
    W[keys[Math.floor(tokyoRnd(id, 24) * 3)]].walls(x - w, x + w, 0, h, z - e, z + e, Math.floor(tokyoRnd(id, 25) * 8) / 8);
    roof.quad([[x - w, h, z + e], [x + w, h, z + e], [x + w, h, z - e], [x - w, h, z - e]], [0, 1, 0], null, TOKYO_CONCRETE_DARK);
  }
  for (const k of keys) W[k].mesh(mats[k], false);
  roof.mesh(mats.C.clone(), false);
}

// ---------------------------------------------------------------- 組み立て
let tokyoFacadeMats = [];   // 窓明かりを持つ材質（天候で明るさを変える）
function setTokyoWindowLight(v) { for (const m of tokyoFacadeMats) m.emissiveIntensity = v; }
function buildTokyoCityArena() {
  const cfg = BATTLE_AREAS.TOKYO_CITY;
  ARENA_HALF = cfg.halfSize;
  ARENA_CIRCLE = true;
  clearAreaProps();
  buildTokyoTerrain(cfg.halfSize);

  const mats = { C: new THREE.MeshStandardMaterial({ color: bmHex('white'), vertexColors: true, roughness: 0.92, metalness: 0.05 }), paint: new THREE.MeshStandardMaterial({ color: bmHex('white'), vertexColors: true, roughness: 0.5, metalness: 0.2 }),
    road: new THREE.MeshStandardMaterial({ map: createTokyoGroundTexture(false), roughness: 0.9, metalness: 0.03 }), walk: new THREE.MeshStandardMaterial({ map: createTokyoGroundTexture(true), roughness: 0.92, metalness: 0.03 }),
    line: new THREE.MeshStandardMaterial({ color: 0xb9b7ae, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false }) };
  const light = getCityWeather().windowLight;
  for (const k of ['G', 'S', 'R']) mats[k] = new THREE.MeshStandardMaterial({ map: createTokyoFacadeTexture(k, false), emissive: bmHex('white'), emissiveMap: createTokyoFacadeTexture(k, true), emissiveIntensity: light, roughness: k === 'G' ? 0.55 : 0.82, metalness: k === 'G' ? 0.3 : 0.05 });

  buildTokyoGround(mats);
  buildTokyoRubble(mats);
  const used = [mats.G, mats.S, mats.R];
  TOKYO_BUILDINGS.forEach((b, i) => used.push(...addTokyoBuilding(b, i, mats)));
  TOKYO_BROKEN.forEach((b, i) => {
    const [x0, x1, z0, z1, h, kind] = b.box, S = buildTokyoBrokenShape(x0, x1, z0, z1, h, b.bites, 80 + i * 6), m = [mats[kind].clone(), mats.C.clone()];
    S.wall.mesh(m[0]); S.con.mesh(m[1]);
    addTokyoOccluder(b.solids.map(([a, c, d, e, t]) => addTokyoCollider(a, c, 0, t, d, e)), m);
    used.push(...m);
  });
  used.push(...addTokyoLeaningTower(mats));
  tokyoFacadeMats = used.filter((m) => m.emissiveMap);
  buildTokyoBarriers(mats);
  buildTokyoVehiclesAndProps(mats);
  buildTokyoOutskirts(mats);
  addCityNightSky();
  addArenaBoundaryField(cfg.halfSize);
}
