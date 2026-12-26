// ============================================================================
// 02e-arena-tokyo.js
// 東京・繁華街の雑居ビル街（半壊。試作）
//  - 機体 3.33m（実寸）が基準。道路は日本の道路構造令（第4種）と区画線の設置様式に合わせる。1階 = 3m、1スパン = 約3m。x = 東、z = 南
//  - ビルの高さは「連続ジャンプの回数」で決める: 1回 3.8m・2回 約7m・3回 約10m・ゲージ全部で約20m → 2階建て(6m)=2回、3階建て(9m)=3回 … 7階建て(21m)まで。ところどころに 10〜18 階の高層を混ぜる（TOKYO_LOT_FIXED）
//  - 街区（TOKYO_BLOCKS_X × TOKYO_BLOCKS_Z）を間口 12〜17m ほど の敷地に割り、決まった乱数で階数・外壁・看板を決める（毎回同じ街になる）
//  - ビルは 1 棟 1 回の描画。外壁・店先・看板の模様は 1 枚の画像（02f-tokyo-look.js）にまとめ、材質だけ棟ごとに複製する（カメラとの間に入ったら半透明にするため）
//  - 動けない部分は obstacles（箱）、瓦礫の山と陥没の坂は voxelTerrain.heights（1m の格子の高さ）で表す。見た目もその高さから作る
//  - 下をくぐれる障害物は passUnder: true
//  - 遠景に折れ曲がった東京スカイツリー（buildTokyoTree）
//  - 乗用車・街灯は壊れる小物（当たり判定なし・同期なし。updateAreaProps）。乗用車は弾の直撃でも壊れ（hitCarsByShot）、壊れると小さく爆発し、周りの全ユニットに弱いダメージと衝撃（detonateCar）
// 主な定義: TOKYO_ROAD_TYPES, TOKYO_ROADS_NS, TOKYO_BLOCKS_X, TOKYO_LOT_RULES, TOKYO_LAUNCH_POINTS, TOKYO_RAMPS, TokyoMesher, getTokyoLots, buildTokyoCityArena, resetAreaProps, updateAreaProps
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---------------------------------------------------------------- 配置（m）
// 道路の断面（m）。道路構造令の第4種（都市部の一般道路）の値に合わせる
//   lane 車線の幅（第1級 3.25・第2級 3.0・第4級は車道 4.0）、lanes 車線の数、median 中央帯（4車線以上。1.0 以上）、park 停車帯（標準 2.5・縮小 1.5）、shoulder 路肩（0.5）、walk 歩道（歩行者の多い道路 3.5。AVENUE は植樹帯 1.5 を足して 5.0）
//   LOCAL は歩道の無い生活道路: 車道 4.0 ＋ 両側の路側帯 1.0
const TOKYO_ROAD_TYPES = {
  AVENUE: { lane: 3.25, lanes: 4, median: 1, park: 2.5, shoulder: 0, walk: 5 },      // 大通り（第4種第1級）: 全幅 29m・車道側 19m
  STREET: { lane: 3.25, lanes: 4, median: 1, park: 0, shoulder: 0.5, walk: 3.5 },    // 幹線（第4種第1級）: 全幅 22m・車道側 15m
  MIDDLE: { lane: 3, lanes: 2, median: 0, park: 1.5, shoulder: 0, walk: 2.5 },       // 補助幹線（第4種第2級）: 全幅 14m・車道側 9m
  LOCAL: { lane: 4, lanes: 1, median: 0, park: 0, shoulder: 1, walk: 0 }             // 生活道路（第4種第4級）: 全幅 6m
};
for (const t of Object.values(TOKYO_ROAD_TYPES)) { t.half = (t.lane * t.lanes + t.median) / 2 + t.park + t.shoulder; t.width = t.half * 2 + t.walk * 2; }
// 道路の中心と種類。NS = 南北に走る道（x）、EW = 東西に走る道（z）。街区・歩道・白線・横断歩道はこの表から決まる
const TOKYO_ROADS_NS = [[-207.5, 'LOCAL'], [-167.5, 'MIDDLE'], [-127.5, 'LOCAL'], [-87.5, 'MIDDLE'], [-47.5, 'LOCAL'], [0, 'AVENUE'], [47.5, 'LOCAL'], [87.5, 'MIDDLE'], [127.5, 'LOCAL'], [167.5, 'MIDDLE'], [207.5, 'LOCAL']];
const TOKYO_ROADS_EW = [[-212, 'LOCAL'], [-170, 'MIDDLE'], [-122, 'LOCAL'], [-70, 'STREET'], [-24, 'LOCAL'], [14, 'LOCAL'], [48, 'LOCAL'], [90, 'STREET'], [137, 'LOCAL'], [180, 'MIDDLE'], [218, 'LOCAL']];
const TOKYO_FLOOR = 3;
// 道路のあいだの範囲。edge(道路の種類) = 道路の中心からの距離
function tokyoSpans(roads, edge, end) {
  const out = []; let a = -end;
  for (const [c, k] of roads) { const e = edge(TOKYO_ROAD_TYPES[k]); out.push([a, c - e]); a = c + e; }
  out.push([a, end]);
  return out;
}
const TOKYO_BLOCKS_X = tokyoSpans(TOKYO_ROADS_NS, (t) => t.width / 2, 240), TOKYO_BLOCKS_Z = tokyoSpans(TOKYO_ROADS_EW, (t) => t.width / 2, 246);
// 歩道と敷地の範囲（縁石の内側）
const TOKYO_WALK_X = tokyoSpans(TOKYO_ROADS_NS, (t) => t.half, 246), TOKYO_WALK_Z = tokyoSpans(TOKYO_ROADS_EW, (t) => t.half, 246);
const TOKYO_WALK_Y = 0.05, TOKYO_CURB = 0.15;   // 歩道の面は車道より 5cm、縁石は 15cm 高い（セミフラット形式）
// 階数の割合（合計 1）。0 = 空き地・駐車場、1 = 平屋の店（登り口になる）
const TOKYO_LOT_RULES = { floors: [[0, 0.08], [1, 0.10], [2, 0.24], [3, 0.25], [4, 0.17], [5, 0.10], [6, 0.04], [7, 0.02]], minFront: 12, maxFront: 17 };
// 決めておく敷地 [その敷地に入る点 x, z, 階数, 'broken' = 道路側が崩れている / 'none' = 建てない]
const TOKYO_BREAK_RATE = 0.5;   // 決めていない敷地（2階以上）と高層のうち、崩れたビルにする割合
const TOKYO_LOT_FIXED = [[30, -12, 0, 'none'], [66, 24, 0, 'none'], [30, 24, 6], [-30, 30, 5, 'broken'], [30, -45, 5, 'broken'], [-30, -92, 4, 'broken'], [30, -145, 5, 'broken'], [-30, 155, 4, 'broken'], [30, 108, 3], [-110, 0, 4, 'broken'], [110, -100, 5, 'broken'],
  [190, 30, 4, 'broken'], [-190, -45, 4, 'broken'], [66, 125, 4, 'broken'], [-66, -150, 4, 'broken'], [-150, 110, 5, 'broken'],
  // 高層ビル（10〜18階。周りの屋上から見上げる目印。地上からは一度に登れない）
  [30, 65, 12], [-30, -45, 14], [30, -95, 11], [-30, 108, 16], [66, 60, 13], [-66, -95, 10], [110, -45, 15], [-110, 62, 12], [-110, -145, 18], [145, 110, 14], [-145, -45, 11], [66, -140, 12], [150, -100, 17], [-66, 195, 12]];
// 倒れたビル: 根元の位置・傾き(度)・幅(x)・奥行き(z)・長さ(もとの高さ)
const TOKYO_TOPPLED = [
  { x: 14, y: 4.2, z: -12, deg: 84, w: 9, d: 13, len: 15, cell: 1, tint: 0xc9b79c },    // 大通りへ横倒し。上に乗れる（高さ約9〜10m）
  { x: 55.2, y: 1, z: 24, deg: 20, w: 10, d: 11, len: 18, cell: 0, tint: 0xb9bfc4 }      // 生活道路をまたいで向かいのビルに寄りかかる。下をくぐれる
];
// 陥没した大通り（地下鉄の跡）と、崩れた路面の坂。坂は [x0, x1, z0, z1, 高い側]（高い側の端が 0m、反対の端が底）
const TOKYO_HOLE = { x0: -9.5, x1: 9.5, z0: 111, z1: 149, depth: 6 };
const TOKYO_RAMPS = [[-9.2, 1.2, 131, 149, 'S'], [-1.2, 9.2, 111, 129, 'N']];
// 瓦礫の山 [x, z, 半径, 高さ, 破片の数]。崩れたビルの前には自動で足す（getTokyoLots）
const TOKYO_RUBBLE_FIXED = [[13, -12, 9, 3.2, 110], [-1, -8, 6, 1.4, 50], [53, 24, 6, 2.0, 60]];
let TOKYO_RUBBLE = TOKYO_RUBBLE_FIXED;
// コンクリートの障害物（高さ 1.8m。腰高の遮蔽物）[x0, x1, z]・[x, z0, z1]
const TOKYO_BARRIERS_X = [[-9, -1, -50], [1, 9, 32], [-9, -2, 66], [2, 9, -100], [-8, 0, -146], [1, 9, 196], [-91.5, -87.5, -40], [87.5, 91.5, 60], [-171.5, -167.5, 20], [163.5, 167.5, -110], [83.5, 87.5, -146], [-87.5, -83.5, 146]];
const TOKYO_BARRIERS_Z = [[-32, -77, -70], [40, -70, -63], [-112, -77, -70], [132, -70, -63], [34, 83, 90], [-44, 90, 97], [112, 90, 97], [-142, 83, 90]];
// 登り口になるコンテナ（高さ 2.6m） [x, z, 向き(0=南北 1=東西)]
const TOKYO_CONTAINERS = [[12.7, -104, 0], [-12.7, 24, 0], [12.7, 60, 0], [-12.7, -40, 0], [-12.7, -146, 0], [12.7, 202, 0], [-12.7, 204, 0], [62, -60.6, 1], [-68, 99.4, 1], [100, 99.4, 1], [-104, -60.6, 1], [8, -132, 0], [-8, 8, 0], [90.5, -36, 0], [-90.5, 36, 0], [-84.5, -100, 0], [170.5, 30, 0], [-164.5, 60, 0], [84.5, 122, 0]];
// 乗り物 [x, z, 向き(0=南北 1=東西), 種類]。bus・truck は動かない遮蔽物、car・van は壊れる小物。左側通行（x が負の側は北行き）、大通りの停車帯は x=±8.2
const TOKYO_VEHICLES = [
  [-8.1, 42, 0, 'bus'], [5.4, -38, 0, 'bus'], [-62, -64.6, 1, 'bus'], [66, 84.6, 1, 'bus'], [86, 22, 0, 'truck'], [-89, -112, 0, 'truck'], [5.4, -158, 0, 'truck'], [118, -75.4, 1, 'truck'], [-128, 95.4, 1, 'bus'], [-169, 72, 0, 'truck'], [169, -34, 0, 'truck'], [-5.4, 200, 0, 'bus'],
  [8.2, 14, 0, 'car'], [8.2, 22, 0, 'car'], [-2.1, 18, 0, 'car'], [2.1, 44, 0, 'car'], [5.4, 52, 0, 'van'], [-8.2, 58, 0, 'car'], [-5.4, -30, 0, 'car'], [-8.2, -22, 0, 'van'], [2.1, -48, 0, 'car'], [8.2, 68, 0, 'car'],
  [-8.2, -96, 0, 'car'], [-8.2, -104, 0, 'van'], [2.1, -114, 0, 'car'], [8.2, -122, 0, 'car'], [-5.4, -132, 0, 'car'], [2.1, -190, 0, 'car'], [-8.2, 162, 0, 'car'], [8.2, 166, 0, 'car'], [2.1, 208, 0, 'car'], [8.2, 214, 0, 'van'],
  [30, -75.4, 1, 'car'], [22, -64.6, 1, 'car'], [72, -67.9, 1, 'van'], [-30, 84.6, 1, 'car'], [-24, 95.4, 1, 'car'], [58, 95.4, 1, 'car'], [146, 84.6, 1, 'car'], [-150, -75.4, 1, 'car'], [160, -64.6, 1, 'van'], [-196, 87.9, 1, 'car'],
  [-83.8, 24, 0, 'car'], [-91.2, 60, 0, 'car'], [-89, -20, 0, 'car'], [83.8, -20, 0, 'car'], [91.2, 40, 0, 'van'], [89, -120, 0, 'car'], [-91.2, 120, 0, 'car'], [83.8, 160, 0, 'car'], [-163.8, -30, 0, 'car'], [171.2, 60, 0, 'car'], [171.2, -100, 0, 'car'], [-171.2, 130, 0, 'car'],
  [48.4, -44, 0, 'van'], [-46.6, 66, 0, 'car'], [128.4, 30, 0, 'car'], [-126.6, -100, 0, 'van'], [70, 14.8, 1, 'car'], [-110, -23.2, 1, 'car'], [30, -168.5, 1, 'car'], [-60, 178.5, 1, 'car']
];
// カタパルト射出の位置と着地の目標 [x, z, 目標x, 目標z]（道路の端から道路に沿って）
const TOKYO_LAUNCH_POINTS = [[0, -240, 0, -178], [-232, -70, -170, -70], [232, -70, 170, -70], [-224, 90, -162, 90], [224, 90, 162, 90],
  [-87.5, -224, -87.5, -162], [87.5, -224, 87.5, -162], [-87.5, 224, -87.5, 162], [87.5, 224, 87.5, 162]];

function tokyoRnd(i, salt = 0) { return cellHash(i, salt * 3 + 1, 50 + salt); }

// ---------------------------------------------------------------- 形をまとめる入れ物（面を足していき、最後に 1 つのジオメトリにする）
const _tkV = new THREE.Vector3(), _tkN = new THREE.Vector3(), _tkM = new THREE.Matrix4(), _tkQ = new THREE.Quaternion(), _tkE = new THREE.Euler(), _tkP = new THREE.Vector3(), _tkS = new THREE.Vector3(), _tkC = new THREE.Color();
const TOKYO_BOX_FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((n) => {
  const u = n[1] ? [1, 0, 0] : [-n[2] || 0, 0, n[0] || 0].map((v) => -v), v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  return { n, c: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [0, 1, 2].map((i) => (n[i] + u[i] * a + v[i] * b) / 2)) };
});
// 箱の面（boxC の skip に和で渡す）: +x, -x, 上, 下, +z, -z。TK_SIDE = 上下なし（柱・棒）、TK_NB = 下なし（地面や屋上に置く物）
const TK_PX = 1, TK_NX = 2, TK_PY = 4, TK_NY = 8, TK_PZ = 16, TK_NZ = 32, TK_NB = 8, TK_SIDE = 12, TK_ENDX = 3, TK_ENDZ = 48;
class TokyoMesher {
  constructor(flat = TOKYO_FLAT_UV) { this.flat = flat; this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  // 4点（反時計回り）と法線・模様の座標・色
  //   shade は明るさ。[下, 上] で渡すと下の辺と上の辺で変えられる（足元を少し暗くする）
  quad(p, n, uv, hex = 0xffffff, shade = 1) {
    const b = this.pos.length / 3;
    _tkC.setHex(hex);
    for (let i = 0; i < 4; i++) {
      const k = shade.length ? shade[i >> 1] : shade;
      this.pos.push(p[i][0], p[i][1], p[i][2]); this.nor.push(n[0], n[1], n[2]);
      this.uv.push(uv ? uv[i][0] : this.flat[0], uv ? uv[i][1] : this.flat[1]); this.col.push(_tkC.r * k, _tkC.g * k, _tkC.b * k);
    }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  // 平らな凸多角形（3 点以上。反時計回り）。模様は無地
  poly(p, n, hex = 0xffffff, shade = 1) {
    const b = this.pos.length / 3;
    _tkC.setHex(hex);
    for (const q of p) { this.pos.push(q[0], q[1], q[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(this.flat[0], this.flat[1]); this.col.push(_tkC.r * shade, _tkC.g * shade, _tkC.b * shade); }
    for (let i = 1; i < p.length - 1; i++) this.idx.push(b, b + i, b + i + 1);
  }
  // 断面（z, y の凸多角形。+x から見て反時計回り）を x0〜x1 に押し出す（車体など）
  extrudeX(x0, x1, pts, hex) {
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const [z0, y0] = pts[i], [z1, y1] = pts[(i + 1) % n], l = Math.hypot(z1 - z0, y1 - y0) || 1;
      this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z1], [x1, y1, z1]], [0, -(z1 - z0) / l, (y1 - y0) / l], null, hex, y1 - y0 < -0.01 && Math.abs(z1 - z0) < 0.01 ? 1 : (z1 - z0) / l > 0.9 ? 0.7 : 1);
    }
    this.poly(pts.map(([z, y]) => [x1, y, z]), [1, 0, 0], hex);
    this.poly(pts.slice().reverse().map(([z, y]) => [x0, y, z]), [-1, 0, 0], hex);
  }
  // 円柱（seg 角形。側面の法線はなめらか）。axis: 'y' = 立てる / 'x' = 横倒し（車輪）
  //   region = 側面の模様（1 面ごとに 1 枚くり返す）
  cyl(x, y, z, r, len, seg, hex, axis = 'y', caps = true, region = null) {
    const at = (a, t) => { const c = Math.cos(a) * r, s = Math.sin(a) * r; return axis === 'y' ? [[x + c, y + t, z - s], [c / r, 0, -s / r]] : [[x + t, y + c, z + s], [0, c / r, s / r]]; };
    _tkC.setHex(hex);
    for (let i = 0; i < seg; i++) {
      const b = this.pos.length / 3, a0 = i / seg * 6.2832, a1 = (i + 1) / seg * 6.2832;
      const ruv = region ? tokyoAtlasUV(...region) : null; let c = 0;
      for (const [a, t] of [[a0, -len / 2], [a1, -len / 2], [a1, len / 2], [a0, len / 2]]) { const [q, n] = at(a, t), w = ruv ? ruv[c] : this.flat; c++; this.pos.push(q[0], q[1], q[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(w[0], w[1]); this.col.push(_tkC.r, _tkC.g, _tkC.b); }
      this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    if (!caps) return;   // caps: true = 両端 / 1 = +側だけ / -1 = -側だけ
    const ring = Array.from({ length: seg }, (_, i) => i / seg * 6.2832);
    if (caps !== -1) this.poly(ring.map((a) => at(a, len / 2)[0]), axis === 'y' ? [0, 1, 0] : [1, 0, 0], hex);
    if (caps !== 1) this.poly(ring.slice().reverse().map((a) => at(a, -len / 2)[0]), axis === 'y' ? [0, -1, 0] : [-1, 0, 0], hex, 0.7);
  }
  // 球（横 segW・縦 segH 分割。法線はなめらか）。region = 模様（1 面ごとに 1 枚）
  sphere(x, y, z, r, segW, segH, hex, region = null) {
    const ruv = region ? tokyoAtlasUV(...region) : null, at = (a, b) => { const s = Math.sin(b), n = [Math.cos(a) * s, Math.cos(b), -Math.sin(a) * s]; return [[x + n[0] * r, y + n[1] * r, z + n[2] * r], n]; };
    _tkC.setHex(hex);
    for (let j = 0; j < segH; j++) for (let i = 0; i < segW; i++) {
      const b = this.pos.length / 3, a0 = i / segW * 6.2832, a1 = (i + 1) / segW * 6.2832, b0 = (j + 1) / segH * Math.PI, b1 = j / segH * Math.PI, k = 0.72 + 0.28 * (1 - j / (segH - 1));
      [[a0, b0], [a1, b0], [a1, b1], [a0, b1]].forEach(([a, e], c) => { const [q, n] = at(a, e), w = ruv ? ruv[c] : this.flat; this.pos.push(q[0], q[1], q[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(w[0], w[1]); this.col.push(_tkC.r * k, _tkC.g * k, _tkC.b * k); });
      this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  // 中心と大きさ（と回転）で箱を足す
  //   region = 模様の中の位置（TOKYO_REGION。全部の面に同じ模様）、top = 上の面だけ別の模様
  //   skip = 作らない面（TK_PX などの和）。地面や壁に付いて見えない面は必ず外す（三角形の上限のため）
  boxC(x, y, z, w, h, d, hex, rot = null, region = null, top = null, skip = 0) {
    _tkQ.setFromEuler(rot ? _tkE.set(rot[0], rot[1], rot[2]) : _tkE.set(0, 0, 0));
    _tkM.compose(_tkP.set(x, y, z), _tkQ, _tkS.set(w, h, d));
    const uv = region ? tokyoAtlasUV(...region) : null, uvTop = top ? tokyoAtlasUV(...top) : uv;
    for (let i = 0; i < 6; i++) {
      if (skip & (1 << i)) continue;
      const f = TOKYO_BOX_FACES[i], n = _tkN.set(f.n[0], f.n[1], f.n[2]).applyQuaternion(_tkQ);
      this.quad(f.c.map((c) => { _tkV.set(c[0], c[1], c[2]).applyMatrix4(_tkM); return [_tkV.x, _tkV.y, _tkV.z]; }), [n.x, n.y, n.z], f.n[1] > 0 ? uvTop : uv, hex, f.n[1] < 0 ? 0.7 : 1);
    }
  }
  boxT(x0, x1, y0, y1, z0, z1, region, hex = 0xffffff, top = null, skip = 0) { this.boxC((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, hex, null, region, top, skip); }
  box(x0, x1, y0, y1, z0, z1, hex, skip = 0) { this.boxC((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, hex, null, null, null, skip); }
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
let tokyoFxMat = 'CONCRETE';   // 箱の材質の既定（着地と風圧のエフェクト用。14e-move-fx.js の FX_GROUND）。川崎は METAL
function addTokyoCollider(x0, x1, y0, y1, z0, z1, opts = {}) {
  const w = x1 - x0, h = y1 - y0, d = z1 - z0, x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
  mesh.position.set(x, (y0 + y1) / 2, z);
  mesh.visible = false;
  arenaGroup.add(mesh);
  mesh.updateMatrixWorld(true);
  const obs = { mesh, x, z, w, h, d, baseY: y0, topY: y1, halfW: w / 2, halfD: d / 2, isWaistHigh: Boolean(opts.waist), passUnder: Boolean(opts.passUnder), fx: opts.fx || tokyoFxMat };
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

// ---------------------------------------------------------------- 敷地とビル
// ---------------------------------------------------------------- 遠くほど粗く描く（見た目だけ。当たり判定には関係しない）
const TOKYO_LOD = { detail: 70, grass: 90, shrub: 160, building: 130, rubble: 150, pole: 170, wire: 150, chunk: 123 };   // 切り替える距離（m。カメラから、その物・区画の中心まで）と、区画の大きさ
// 近く用と遠く用の網を、距離で切り替わる 1 つにまとめる（three.js の LOD）。far = null なら、遠くでは描かない
// detail = いちばん近く用（detailDist より近いときだけ。無ければ 2 段）
function addTokyoLod(near, far, dist, detail = null, detailDist = 0) {
  near.geometry.computeBoundingSphere();
  const lod = new THREE.LOD(), c = near.geometry.boundingSphere.center.clone().add(near.position);
  lod.position.copy(c);
  for (const [m, d] of (detail ? [[detail, 0], [near, detailDist]] : [[near, 0]]).concat([[far || new THREE.Object3D(), dist]])) { m.position.sub(c); lod.addLevel(m, d); }
  arenaGroup.add(lod);
  return lod;
}
// 1 つの大きな網を、size（m）の格子の区画ごとの網に分ける（見えない区画を描かないため）。戻り値 = Map(区画の番号 → 網)
function splitTokyoMesh(mesh, size = TOKYO_LOD.chunk) {
  const g = mesh.geometry, P = g.attributes.position.array, I = g.index.array, names = Object.keys(g.attributes), parts = new Map();
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, key = (Math.floor((P[a] + P[b] + P[c]) / 3 / size) + 50) * 100 + Math.floor((P[a + 2] + P[b + 2] + P[c + 2]) / 3 / size) + 50;
    let q = parts.get(key);
    if (!q) { q = { map: new Map(), idx: [], at: {} }; for (const n of names) q.at[n] = []; parts.set(key, q); }
    for (let k = 0; k < 3; k++) {
      const v = I[t + k]; let w = q.map.get(v);
      if (w === undefined) { w = q.map.size; q.map.set(v, w); for (const n of names) { const A = g.attributes[n], s = A.itemSize; for (let e = 0; e < s; e++) q.at[n].push(A.array[v * s + e]); } }
      q.idx.push(w);
    }
  }
  const out = new Map();
  for (const [key, q] of parts) {
    const geo = new THREE.BufferGeometry();
    for (const n of names) geo.setAttribute(n, new THREE.Float32BufferAttribute(q.at[n], g.attributes[n].itemSize));
    geo.setIndex(q.idx);
    const m = new THREE.Mesh(geo, mesh.material);
    m.castShadow = mesh.castShadow; m.receiveShadow = mesh.receiveShadow; m.renderOrder = mesh.renderOrder;
    arenaGroup.add(m); out.set(key, m);
  }
  arenaGroup.remove(mesh); g.dispose();
  return out;
}
// 近く用・遠く用の大きな網を区画に分け、区画ごとに距離で切り替える。far = null なら、遠い区画は描かない
function addTokyoLodChunks(near, far, dist, size = TOKYO_LOD.chunk) {
  const N = splitTokyoMesh(near, size), F = far ? splitTokyoMesh(far, size) : new Map();
  for (const [key, m] of N) addTokyoLod(m, F.get(key) || null, dist);
  for (const [key, m] of F) if (!N.has(key)) arenaGroup.remove(m);
}
const TOKYO_CONCRETE = 0x8f8b83, TOKYO_CONCRETE_DARK = 0x5f5b55, TOKYO_REBAR = 0x6a4430, TOKYO_STEEL = 0x5a6064;
const TOKYO_TINTS = [0xd6cdb9, 0xb9b4aa, 0xa98f78, 0xc7c9c6, 0x9c6b58, 0xaeb7ba, 0xcbb894, 0x8f8a86];
const TOKYO_FLAT_UV = [544 / 1024, 1 - 928 / 1024];   // 模様の中の白い所（無地。発光しない。TOKYO_MISC.FLAT）
function tokyoAtlasUV(x, y, w, h) { const e = 0.6; return [[x + e, y + h - e], [x + w - e, y + h - e], [x + w - e, y + e], [x + e, y + e]].map(([u, v]) => [u / 1024, 1 - v / 1024]); }
const inTokyoBlock = (x, z) => TOKYO_BLOCKS_X.some(([a, b]) => x > a && x < b) && TOKYO_BLOCKS_Z.some(([a, b]) => z > a && z < b);
let tokyoLots = null;
// 敷地の一覧（最初に使うときに作る）: { x0, x1, z0, z1, floors, kind, id }
function getTokyoLots() {
  if (tokyoLots) return tokyoLots;
  const out = []; let id = 0;
  TOKYO_BLOCKS_X.forEach(([bx0, bx1]) => {
    const cols = bx1 - bx0 > 40 ? [[bx0, (bx0 + bx1) / 2 - 0.2], [(bx0 + bx1) / 2 + 0.2, bx1]] : [[bx0, bx1]];
    for (const [x0, x1] of cols) for (const [bz0, bz1] of TOKYO_BLOCKS_Z) {
      const len = bz1 - bz0, n = Math.max(2, Math.round(len / (TOKYO_LOT_RULES.minFront + tokyoRnd(id, 1) * (TOKYO_LOT_RULES.maxFront - TOKYO_LOT_RULES.minFront))));
      const w = Array.from({ length: n }, (_, i) => 0.85 + tokyoRnd(id * 9 + i, 2) * 0.3), sum = w.reduce((a, b) => a + b, 0);
      let z = bz0;
      for (let i = 0; i < n; i++) {
        const z1 = i === n - 1 ? bz1 : z + len * w[i] / sum, lot = { x0, x1, z0: z + (i ? 0.2 : 0), z1: z1 - (i === n - 1 ? 0 : 0.2), id: id++, kind: '' };
        z = z1;
        let t = tokyoRnd(lot.id, 3), floors = 3;
        for (const [f, p] of TOKYO_LOT_RULES.floors) { if (t < p) { floors = f; break; } t -= p; }
        // 角地まで含めて、動ける円の中に収まるものだけ
        if (Math.max(Math.hypot(lot.x0, lot.z0), Math.hypot(lot.x1, lot.z0), Math.hypot(lot.x0, lot.z1), Math.hypot(lot.x1, lot.z1)) > 262) continue;
        const fix = TOKYO_LOT_FIXED.find(([fx, fz]) => fx > lot.x0 && fx < lot.x1 && fz > lot.z0 && fz < lot.z1);
        if (fix) { floors = fix[2]; lot.kind = fix[3] || ''; }
        // 激しく壊す（2026-12-26 ユーザー「東京も川崎も、もっと激しく建物を壊して」）: 決めていない敷地の約半分と、高層の約半分を崩れたビルにする
        if (!lot.kind && floors >= 2 && (fix ? floors >= 10 : true) && tokyoRnd(lot.id, 60) < TOKYO_BREAK_RATE) { lot.kind = 'broken'; lot.auto = true; }
        // 敷地の奥行きを少し変える（道路の反対側を詰める）と、上から見て単調にならない
        lot.floors = floors;
        out.push(lot);
      }
    }
  });
  TOKYO_RUBBLE = TOKYO_RUBBLE_FIXED.concat(out.filter((l) => l.kind === 'broken' && !l.auto).map((l) => { const w = Math.abs(l.x0) < Math.abs(l.x1); return [w ? l.x0 - 0.5 : l.x1 + 0.5, (l.z0 + l.z1) / 2, 7.5, 2.6, 80]; }));
  TOKYO_RUBBLE = TOKYO_RUBBLE.concat(tokyoRoadHeaves(TOKYO_RUBBLE));
  return (tokyoLots = out);
}
// 窓の立体化（いちばん近く用の網だけ）: 模様の 1 枠（64px）の中の、窓（枠ごと）の位置 [x, y, 幅, 高さ]。外壁の種類ごと（02f-tokyo-look.js の createTokyoAtlasSet の pane と合わせる）
const TOKYO_WINDOW_PX = [() => [10, 10, 44, 38], () => [1, 8, 62, 40], (col) => (col % 2 === 0 ? [7, 13, 34, 34] : [18, 6, 40, 48])];
const TOKYO_WINDOW_DEPTH = 0.16, TOKYO_WINDOW_FLOORS = 8;   // 窓を引っ込める深さ（m）・立体にするのはこの階まで（高層の上の階は平らなまま）
let tokyoFacadeDetail = false;                              // true のあいだ、addTokyoFacade は窓を 1 つずつ立体で作る
// 面 1 枚に外壁の模様を貼る。a→b は面の下の辺（外から見て左→右）、f0〜f1 は階
function addTokyoFacade(M, ax, az, bx, bz, f0, f1, n, cell, tint, id, shade = 1, wide = false) {
  const N = TOKYO_FACADE_FLOORS;
  if (f1 - f0 > N) { addTokyoFacade(M, ax, az, bx, bz, f0, f0 + N, n, cell, tint, id, shade, wide); addTokyoFacade(M, ax, az, bx, bz, f0 + N, f1, n, cell, tint, id + 7, shade.length ? shade[1] : shade, wide); return; }   // 模様は 6 階分まで
  const len = Math.hypot(bx - ax, bz - az), bays = Math.max(1, Math.round(len / 3)), sf = Math.floor(tokyoRnd(id, 14) * (N + 1 - (f1 - f0)));
  // 窓の並びを棟（面）ごとに変える: 窓の無い列を混ぜる（0 = なし / 1 = 左端 / 2 = 右端 / 3 = 3 列ごと）。面の位置で決めるので、上の階・遠く用の網でも同じ並び
  const pat = cell < 3 && !wide && bays >= 4 ? Math.floor(cellHash(Math.round(ax * 3 + bx * 5), Math.round(az * 3 + bz * 5), 16) * 4) : 0, blankBay = (q) => (pat === 1 ? q === 0 : pat === 2 ? q === bays - 1 : pat === 3 ? q % 3 === 2 : false);
  for (let b = 0; b < bays;) {
    const blank = blankBay(b), sb = b || wide ? 0 : Math.floor(tokyoRnd(id, 15) * 5), [ox, oy] = TOKYO_FACADE_ORIGIN[blank ? 3 : cell];
    let m = Math.min(8 - sb, bays - b); for (let q = 1; q < m; q++) if (blankBay(b + q) !== blank) { m = q; break; }
    const t0 = b / bays, t1 = (b + m) / bays;
    const p = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t], y0 = f0 * TOKYO_FLOOR, y1 = f1 * TOKYO_FLOOR;
    if (tokyoFacadeDetail && cell < 3 && !blank && f0 < TOKYO_WINDOW_FLOORS) {
      // 窓を 1 つずつ: まわりの壁 4 枚・引っ込めた窓・奥行きの 4 面・水切り
      const F = TOKYO_FLOOR, D = TOKYO_WINDOW_DEPTH, T = [(bx - ax) / len, 0, (bz - az) / len], bX = ox + sb * 64, bY = oy + (N - sf - (f1 - f0)) * 64, e = 0.6, cw = len / bays;
      const sh = (y) => (shade.length ? shade[0] + (shade[1] - shade[0]) * (y - y0) / (y1 - y0) : shade);
      for (let f = f0; f < f1; f++) for (let j = 0; j < m; j++) {
        const X = bX + j * 64, Y = bY + (f1 - 1 - f) * 64, [wx, wy, ww, wh] = TOKYO_WINDOW_PX[cell](sb + j), u0 = wx / 64, u1 = (wx + ww) / 64, v0 = wy / 64, v1 = (wy + wh) / 64;
        const P = (u, v, off = 0) => { const t = (b + j + u) / bays; return [ax + (bx - ax) * t - n[0] * off, (f + 1 - v) * F, az + (bz - az) * t - n[2] * off]; };
        const UV = (u, v) => [Math.min(bX + m * 64 - e, Math.max(bX + e, X + u * 64)) / 1024, 1 - Math.min(bY + (f1 - f0) * 64 - e, Math.max(bY + e, Y + v * 64)) / 1024];
        const Q = (a, c, g, h, off = 0) => M.quad([P(a, h, off), P(c, h, off), P(c, g, off), P(a, g, off)], n, [UV(a, h), UV(c, h), UV(c, g), UV(a, g)], tint, [sh((f + 1 - h) * F), sh((f + 1 - g) * F)]);
        Q(0, u0, 0, 1); Q(u1, 1, 0, 1); Q(u0, u1, 0, v0); Q(u0, u1, v1, 1); Q(u0, u1, v0, v1, D);
        const k = sh((f + 0.5) * F), FR = 0x8a8c8c;
        M.quad([P(u0, v1), P(u0, v1, D), P(u0, v0, D), P(u0, v0)], T, null, FR, k * 0.7);
        M.quad([P(u1, v1, D), P(u1, v1), P(u1, v0), P(u1, v0, D)], [-T[0], 0, -T[2]], null, FR, k * 0.7);
        M.quad([P(u0, v0, D), P(u1, v0, D), P(u1, v0), P(u0, v0)], [0, -1, 0], null, FR, k * 0.5);
        M.quad([P(u0, v1), P(u1, v1), P(u1, v1, D), P(u0, v1, D)], [0, 1, 0], null, FR, k * 0.95);
        // 水切り（窓の下に少し出る）
        const c0 = P((u0 + u1) / 2, v1, -0.04), sw = (u1 - u0) * cw + 0.12;
        const back = n[2] > 0 ? TK_NZ : n[2] < 0 ? TK_PZ : n[0] > 0 ? TK_NX : TK_PX;
        M.boxC(c0[0], c0[1] - 0.03, c0[2], n[0] ? 0.08 : sw, 0.06, n[0] ? sw : 0.08, 0xaaa8a0, null, null, null, back);
        // 窓の下の室外機（約 6 つに 1 つ。窓の下に 0.6m 以上の壁があるとき）: 箱・前の格子・壁へ伸びる配管
        if ((1 - v1) * F > 0.6 && tokyoRnd(id * 31 + f * 8 + j, 19) < 0.17) {
          const q = P(u1 - 0.24 * 3 / cw, v1, -0.17), yy = q[1] - 0.42, g = P(u1 - 0.24 * 3 / cw, v1, -0.32);
          M.boxC(q[0], yy, q[2], n[0] ? 0.3 : 0.74, 0.5, n[0] ? 0.74 : 0.3, 0xb4b6b0, null, null, null, back);
          M.boxC(g[0], yy, g[2], n[0] ? 0.02 : 0.46, 0.34, n[0] ? 0.46 : 0.02, 0x3a3d3f, null, null, null, 63 - (n[2] > 0 ? TK_PZ : n[2] < 0 ? TK_NZ : n[0] > 0 ? TK_PX : TK_NX));
          const pp = P(u1 - 0.02, v1, -0.05); M.boxC(pp[0], (yy + 0.2 + (f + 1 - v0) * F) / 2, pp[2], 0.05, (f + 1 - v0) * F - yy - 0.2, 0.05, 0x9a9c98, null, null, null, TK_SIDE);
        }
      }
    } else M.quad([p(t0, y0), p(t1, y0), p(t1, y1), p(t0, y1)], n, tokyoAtlasUV(ox + sb * 64, oy + (N - sf - (f1 - f0)) * 64, m * 64, (f1 - f0) * 64), tint, shade);
    b += m;
  }
}
// 建物の 4 面 [下の辺の左, 右, 法線, 道路に面しているか]
function tokyoFaces({ x0, x1, z0, z1 }) {
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  return [[x0, z1, x1, z1, [0, 0, 1], !inTokyoBlock(mx, z1 + 5)], [x1, z0, x0, z0, [0, 0, -1], !inTokyoBlock(mx, z0 - 5)], [x1, z1, x1, z0, [1, 0, 0], !inTokyoBlock(x1 + 5, mz)], [x0, z0, x0, z1, [-1, 0, 0], !inTokyoBlock(x0 - 5, mz)]];
}
function addTokyoShopfront(M, face, id, tint) {
  const [ax, az, bx, bz, n] = face, len = Math.hypot(bx - ax, bz - az), bays = Math.max(1, Math.round(len / 3));
  for (let b = 0; b < bays; b++) {
    const i = Math.floor(tokyoRnd(id * 17 + b, 16) * 16), p = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t], t0 = b / bays, t1 = (b + 1) / bays;
    M.quad([p(t0, 0), p(t1, 0), p(t1, TOKYO_FLOOR), p(t0, TOKYO_FLOOR)], n, tokyoAtlasUV(...TOKYO_REGION.shop(i)), 0xffffff, [0.8, 1]);
  }
}
// 壁から突き出した縦看板・屋上の横看板・庇
// far = true: 遠く用（箱形の細部を省き、看板の板だけ）
function addTokyoSigns(M, lot, faces, h, cell, tint, far = false) {
  const MI = TOKYO_MISC, misc = TOKYO_REGION.misc, dark = _tkC.setHex(tint).multiplyScalar(0.78).getHex();
  let balcony = cell === 0 && lot.floors >= 3 && lot.floors < 10 && tokyoRnd(lot.id, 60) < 0.6;
  faces.forEach(([ax, az, bx, bz, n, street], s) => {
    if (!street) return;
    const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, r = (k) => tokyoRnd(lot.id * 5 + s, k);
    const at = (t, o) => [ax + dx * t + n[0] * o, az + dz * t + n[2] * o];
    // 壁の側の面（見えない）と、面に沿った両端
    const back = n[0] > 0 ? TK_NX : n[0] < 0 ? TK_PX : n[2] > 0 ? TK_NZ : TK_PZ, ends = n[0] ? TK_ENDZ : TK_ENDX;
    // 面に沿った箱（t0〜t1、壁から o0〜o1 の出、高さ y0〜y1）。壁の側の面は作らない
    const slab = (t0, t1, o0, o1, y0, y1, hex, region = null, top = null, skip = 0) => { if (far) return; const [x, z] = at((t0 + t1) / 2, (o0 + o1) / 2); M.boxC(x, (y0 + y1) / 2, z, n[0] ? o1 - o0 : t1 - t0, y1 - y0, n[0] ? t1 - t0 : o1 - o0, hex, null, region, top, back | skip); };
    // 庇（半分は色つきの日よけ）・両端の柱型・軒の帯
    if (r(35) < 0.5) slab(0.3, len - 0.3, 0, 1.1, TOKYO_FLOOR - 0.12, TOKYO_FLOOR + 0.1, [0x8e1f1c, 0x1f5a3c, 0x1d3f74, 0xc7882a, 0x6b3d2a, 0x2f6f73][Math.floor(r(36) * 6)], misc(MI.AWNING)); else slab(0, len, 0, 1, TOKYO_FLOOR - 0.02, TOKYO_FLOOR + 0.12, TOKYO_CONCRETE_DARK);
    if (lot.floors >= 2) { for (const t of [0, len - 0.4]) slab(t, t + 0.4, 0, 0.16, TOKYO_FLOOR + 0.12, h, dark, null, null, TK_SIDE); slab(0, len, 0, 0.22, h - 0.32, h + 0.08, dark, null, null, ends); }
    // 張り出したベランダ（タイル張りの建物の 1 面だけ）
    if (balcony && len > 9) { balcony = false; for (let f = 2; f <= Math.min(lot.floors, 7); f++) slab(1.2, len - 1.2, 0, 0.9, (f - 1) * TOKYO_FLOOR + 0.22, (f - 1) * TOKYO_FLOOR + 1.3, 0xffffff, misc(MI.RAIL), misc(MI.ROOF)); }
    // 自動販売機（庇の下）
    if (r(37) < 0.4 && len > 8) { const t = 1.5 + r(38) * (len - 4.2); slab(t, t + 1.05, 0.04, 0.72, getTokyoBaseHeight(...at(t, 2)), getTokyoBaseHeight(...at(t, 2)) + 1.85, [0xd9dde0, 0xb8443a, 0x3f6ea8][Math.floor(r(39) * 3)], misc(MI.BOARD), misc(MI.FLAT), TK_NB); }
    // 縦看板（路地の側は小さく）。両面の板と、そのあいだの枠（外の縁・上・下だけ）
    const count = lot.floors >= 3 ? (len > 18 ? 2 : 1) : r(20) < 0.5 ? 1 : 0;
    for (let i = 0; i < count; i++) {
      const sh = Math.min(h - TOKYO_FLOOR - 0.6, 3.2 + r(21 + i) * 4), t = i ? len - 1.2 : 1.2, k = Math.floor(r(24 + i) * 8), w = 1.1, y0 = TOKYO_FLOOR + 0.5 + r(27 + i) * Math.max(0, h - TOKYO_FLOOR - sh - 0.8);
      if (sh < 2) continue;
      const [x, z] = at(t, 0.08 + w / 2), a = [x - n[0] * w / 2, z - n[2] * w / 2], b = [x + n[0] * w / 2, z + n[2] * w / 2], uv = tokyoAtlasUV(...TOKYO_REGION.signV(k));
      for (const side of [1, -1]) {
        const ox = dx * 0.12 * side, oz = dz * 0.12 * side, [p, q] = side * (n[0] * dz - n[2] * dx) > 0 ? [a, b] : [b, a];
        M.quad([[p[0] + ox, y0, p[1] + oz], [q[0] + ox, y0, q[1] + oz], [q[0] + ox, y0 + sh, q[1] + oz], [p[0] + ox, y0 + sh, p[1] + oz]], [dx * side, 0, dz * side], uv);
      }
      if (!far) M.boxC(x, y0 + sh / 2, z, n[0] ? w + 0.06 : 0.24, sh + 0.1, n[0] ? 0.24 : w + 0.06, 0x3a3d40, null, null, null, back | ends);
    }
    // 壁の横看板（箱形で少し出る）
    if (h > 5 && r(30) < 0.55) {
      const w = Math.min(5, len - 4), k = Math.floor(r(31) * 4), t0 = 2.6 + r(32) * Math.max(0, len - w - 5), p = (t, y) => { const [x, z] = at(t, 0.3); return [x, y, z]; }, y = TOKYO_FLOOR + 0.35;
      slab(t0 - 0.05, t0 + w + 0.05, 0, 0.29, y - 0.05, y + w * 0.32 + 0.05, 0x3a3d40);
      M.quad([p(t0, y), p(t0 + w, y), p(t0 + w, y + w * 0.32), p(t0, y + w * 0.32)], n, tokyoAtlasUV(...TOKYO_REGION.signH(k)));
    }
  });
}
function addTokyoRoof(M, { x0, x1, z0, z1, id }, h, far = false) {
  const MI = TOKYO_MISC, misc = TOKYO_REGION.misc, w = x1 - x0, d = z1 - z0, r = (k) => tokyoRnd(id, k);
  // 防水シートの屋上（模様を 2×2 でくり返す）
  { const uv = tokyoAtlasUV(...misc(MI.ROOF)), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    if (far) M.quad([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], uv, 0x8e908c);
    else for (const [a, b] of [[x0, mx], [mx, x1]]) for (const [c, e] of [[z0, mz], [mz, z1]]) M.quad([[a, h, e], [b, h, e], [b, h, c], [a, h, c]], [0, 1, 0], uv, 0x8e908c); }
  // 低い立ち上がり（機体がまたげる高さ。当たり判定なし）。角で重なる面は作らない
  if (!far) { M.box(x0, x1, h, h + 0.45, z0, z0 + 0.25, TOKYO_CONCRETE, TK_NB); M.box(x0, x1, h, h + 0.45, z1 - 0.25, z1, TOKYO_CONCRETE, TK_NB); }
  if (!far) { M.box(x0, x0 + 0.25, h, h + 0.45, z0 + 0.25, z1 - 0.25, TOKYO_CONCRETE, TK_NB | TK_ENDZ); M.box(x1 - 0.25, x1, h, h + 0.45, z0 + 0.25, z1 - 0.25, TOKYO_CONCRETE, TK_NB | TK_ENDZ); }
  if (!far) for (let i = 0; i < 2; i++) M.boxC(x0 + 2 + r(40 + i) * (w - 4), h + 0.5, z0 + 2 + r(43 + i) * (d - 4), 1.1, 1.0, 0.8, 0xffffff, null, misc(MI.AC_SIDE), misc(MI.AC_TOP), TK_NB);   // 室外機
  if (!far && r(52) < 0.35) { const x = x0 + 1.5 + r(53) * (w - 3), z = z0 + 1.5 + r(54) * (d - 3); M.boxC(x, h + 2.2, z, 0.07, 4.4, 0.07, TOKYO_STEEL, null, null, null, TK_SIDE); M.boxC(x, h + 3.5, z, 1.2, 0.05, 0.05, TOKYO_STEEL, null, null, null, TK_ENDX); }   // アンテナ
  if (r(50) < 0.3) { const tx = x0 + w * 0.7, tz = z0 + d * 0.3; M.boxC(tx, h + 2.05, tz, 2, 2, 2, 0xffffff, null, misc(MI.TANK), null, TK_NB); if (!far) M.boxC(tx, h + 0.52, tz, 1.7, 1.05, 1.7, TOKYO_STEEL, null, misc(MI.STEEL), null, TK_SIDE); }   // 給水タンク（パネル組み）と架台
  else if (r(50) > 0.78) {   // 屋上の広告（道路の側の縁。裏は鉄骨）
    const out = Math.abs(x0) < Math.abs(x1) ? x0 + 0.5 : x1 - 0.5, n = out < (x0 + x1) / 2 ? -1 : 1, bw = Math.min(8, d - 1.5), z = (z0 + z1) / 2, k = Math.floor(r(51) * 4), y = h + 1.2, bh = bw * 0.42;
    for (const s of [n, -n]) M.quad([[out + s * 0.12, y, z + s * bw / 2], [out + s * 0.12, y, z - s * bw / 2], [out + s * 0.12, y + bh, z - s * bw / 2], [out + s * 0.12, y + bh, z + s * bw / 2]], [s, 0, 0], tokyoAtlasUV(...(s === n ? TOKYO_REGION.signH(k) : misc(MI.STEEL))));
    if (!far) for (const t of [-0.35, 0.35]) M.boxC(out, h + (1.2 + bh) / 2, z + bw * t, 0.14, 1.2 + bh, 0.14, TOKYO_STEEL, null, null, null, TK_SIDE);
  }
}
// ふつうのビル
function addTokyoBuilding(lot, mats) {
  const { x0, x1, z0, z1, floors, id } = lot, h = floors * TOKYO_FLOOR, tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 17) * 8)], tall = floors >= 10, cell = tall ? 1 + id % 2 : Math.floor(tokyoRnd(id, 18) * 3), faces = tokyoFaces(lot);
  // 塔屋（階段室）。屋上のさらに上に乗れる
  const pent = floors >= 3 && tokyoRnd(id, 46) < 0.4 ? [x0 + 3 + tokyoRnd(id, 47) * (x1 - x0 - 9), z0 + 2.5 + tokyoRnd(id, 48) * Math.max(0, z1 - z0 - 9)] : null;
  // 形を作る。far = 遠く用（外壁・屋上の面・看板の板・塔屋だけ。庇・柱型・笠木・室外機などを省く）。detail = いちばん近く用（道路側の窓を立体にする）
  const shape = (far, detail = false) => {
    const M = new TokyoMesher(TOKYO_FLAT_UV);
    faces.forEach((f, s) => {
      const [ax, az, bx, bz, n, street] = f;
      if (street) { addTokyoShopfront(M, f, id * 4 + s, tint); tokyoFacadeDetail = detail; if (floors > 1) addTokyoFacade(M, ax, az, bx, bz, 1, floors, n, cell, tint, id * 4 + s, [0.9, 1]); tokyoFacadeDetail = false; }
      else {   // 隣と接する壁は窓が無い。高層は隣より上に窓がある
        const top = tall ? 7 : floors;
        addTokyoFacade(M, ax, az, bx, bz, 0, top, n, 3, tint, id * 4 + s, [0.6, 0.74]);
        if (tall) addTokyoFacade(M, ax, az, bx, bz, top, floors, n, cell, tint, id * 4 + s);
      }
    });
    addTokyoRoof(M, lot, h, far);
    addTokyoSigns(M, lot, faces, h, cell, tint, far);
    // 雨どい（道路側の面の端に 1 本ずつ。遠く用の網には作らない）
    if (!far) faces.forEach(([ax, az, bx, bz, n, street], s) => { if (!street) return; const L = Math.hypot(bx - ax, bz - az), t = (s % 2 ? L - 0.4 : 0.4) / L; M.cyl(ax + (bx - ax) * t + n[0] * 0.09, h / 2 + 0.1, az + (bz - az) * t + n[2] * 0.09, 0.055, h - 0.2, 5, 0x8a8d8f, 'y', false); });
    if (pent) {
      const [px, pz] = pent;
      M.box(px, px + 4.5, h, h + 2.6, pz, pz + 4, TOKYO_CONCRETE, TK_NB);
      if (!far) M.quad([[px + 1.2, h, pz + 4.02], [px + 2.2, h, pz + 4.02], [px + 2.2, h + 2.05, pz + 4.02], [px + 1.2, h + 2.05, pz + 4.02]], [0, 0, 1], tokyoAtlasUV(...TOKYO_REGION.misc(TOKYO_MISC.DOOR)));
    }
    return M;
  };
  const parts = [addTokyoCollider(x0, x1, 0, h, z0, z1)];
  if (pent) parts.push(addTokyoCollider(pent[0], pent[0] + 4.5, h, h + 2.6, pent[1], pent[1] + 4));
  const mat = mats.B.clone();
  // 影は焼き込み（02f-tokyo-look.js の bakeTokyoShadows。当たり判定の箱から計算する）。遠くでは細部の無い網に切り替える
  addTokyoLod(shape(false).mesh(mat, false), shape(true).mesh(mat, false), TOKYO_LOD.building, shape(false, true).mesh(mat, false), TOKYO_LOD.detail);
  addTokyoOccluder(parts, [mat]);
  return mat;
}
// 崩れたビルの形: 約3m の格子で、残った外壁と、崩れた所のまわりの床・柱・鉄筋を作る。gone(i, f, k) = その枠が無い
function buildTokyoBrokenShape(M, x0, x1, z0, z1, nf, gone, cell, tint, seed, far = false, torn = false) {
  const nx = Math.max(2, Math.round((x1 - x0) / 3)), nz = Math.max(2, Math.round((z1 - z0) / 3)), cx = (x1 - x0) / nx, cz = (z1 - z0) / nz, F = TOKYO_FLOOR;
  const inside = (i, f, k) => i >= 0 && k >= 0 && f >= 0 && i < nx && k < nz && f < nf, has = (i, f, k) => inside(i, f, k) && !gone(i / nx, f, k / nz);
  const near = (i, f, k) => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(([a, b, c]) => inside(i + a, f + b, k + c) && !has(i + a, f + b, k + c));
  for (let f = 0; f < nf; f++) for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    if (!has(i, f, k)) continue;
    const X0 = x0 + i * cx, X1 = X0 + cx, Z0 = z0 + k * cz, Z1 = Z0 + cz, x = X0 + cx / 2, z = Z0 + cz / 2, y = f * F, nr = near(i, f, k), r = (n) => cellHash(i * 7 + f * 3, k * 5 + n, seed);
    if (!has(i, f + 1, k)) { M.boxC(x, y + F - 0.15, z, cx, 0.3, cz, torn ? 0x6a6660 : TOKYO_CONCRETE, null, null, null, TK_NB); }
    if (nr && !far) { M.boxC(x, y + 0.1, z, cx, 0.2, cz, TOKYO_CONCRETE_DARK, null, null, null, TK_NB); if ((i + k) % 2 === 0) M.boxC(x, y + F / 2, z, 0.6, F, 0.6, TOKYO_CONCRETE_DARK, null, null, null, TK_SIDE); }
    // 上の階がもぎ取られた所: 残った柱・割れ残りの壁・鉄筋が上へ突き出す（見た目だけ）
    if (torn && !has(i, f + 1, k)) {
      const edgeCell = i === 0 || k === 0 || i === nx - 1 || k === nz - 1, top = y + F;
      if (r(20) < (edgeCell ? 0.7 : 0.3)) { const hh = 0.5 + r(21) * (far ? 1.6 : 2.4); M.boxC(X0 + 0.3 + r(22) * (cx - 0.6), top + hh / 2, Z0 + 0.3 + r(23) * (cz - 0.6), 0.55, hh, 0.55, TOKYO_CONCRETE_DARK, [(r(24) - 0.5) * 0.3, 0, (r(25) - 0.5) * 0.3], null, null, TK_NB);
        if (!far) for (let q = 0; q < 2; q++) M.boxC(X0 + cx * r(26 + q), top + hh + 0.5, Z0 + cz * r(28 + q), 0.07, 1.5, 0.07, TOKYO_REBAR, [(r(30 + q) - 0.5) * 1.2, 0, (r(32 + q) - 0.5) * 1.2], null, null, TK_SIDE); }
      if (!far && r(34) < 0.6) M.boxC(x + (r(35) - 0.5) * cx * 0.6, top + 0.25, z + (r(36) - 0.5) * cz * 0.6, 0.6 + r(37) * 1.2, 0.3 + r(38) * 0.4, 0.5 + r(39) * 1.0, TOKYO_CONCRETE, [r(40) * 0.5, r(41) * 3, r(42) * 0.5], null, null, TK_NB);   // 床に積もった破片
    }
    // 外周 = 外壁、崩れて口が開いた側 = 部屋の中が見える暗い壁と、垂れた鉄筋
    const side = (di, dk, a, b, n, edge) => {
      if (edge && torn && !has(i, f + 1, k)) {   // 外壁の割れ残り（ぎざぎざ。表と裏）
        const ha = 0.2 + r(50 + di + dk * 2) * 1.9, hb = 0.2 + r(54 + di + dk * 2) * 1.9, T = y + F;
        M.quad([[a[0], T, a[1]], [b[0], T, b[1]], [b[0], T + hb, b[1]], [a[0], T + ha, a[1]]], n, null, tint, 0.9);
        M.quad([[b[0], T, b[1]], [a[0], T, a[1]], [a[0], T + ha, a[1]], [b[0], T + hb, b[1]]], [-n[0], 0, -n[2]], null, 0x4a4743);
      }
      if (edge) M.quad([[a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + F, b[1]], [a[0], y + F, a[1]]], n, f ? tokyoAtlasUV(TOKYO_FACADE_ORIGIN[cell][0] + ((i + k) % 8) * 64, TOKYO_FACADE_ORIGIN[cell][1] + (5 - f % 6) * 64, 64, 64) : tokyoAtlasUV(...TOKYO_REGION.shop(i * 3 + k * 5)), f ? tint : 0xffffff);
      else if (!has(i + di, f, k + dk)) {
        const inset = (p) => [p[0] - n[0] * 1.2, p[1] - n[2] * 1.2], A = inset(a), B = inset(b);
        M.quad([[A[0], y, A[1]], [B[0], y, B[1]], [B[0], y + F, B[1]], [A[0], y + F, A[1]]], n, null, 0x34302c);
        if (!far) for (let q = 0; q < 1; q++) M.boxC((a[0] + b[0]) / 2 + (r(q) - 0.5) * 2 + n[0] * 0.5, y + F - 0.5, (a[1] + b[1]) / 2 + (r(q + 3) - 0.5) * 2 + n[2] * 0.5, 0.07, 1.5, 0.07, TOKYO_REBAR, [(r(q + 6) - 0.5) * 1.6, 0, (r(q + 9) - 0.5) * 1.6], null, null, TK_SIDE);
      }
    };
    side(0, 1, [X0, Z1], [X1, Z1], [0, 0, 1], k === nz - 1); side(0, -1, [X1, Z0], [X0, Z0], [0, 0, -1], k === 0);
    side(1, 0, [X1, Z1], [X1, Z0], [1, 0, 0], i === nx - 1); side(-1, 0, [X0, Z0], [X0, Z1], [-1, 0, 0], i === 0);
  }
}
// 崩れたビル。低い側（low 階の床まで崩れた）と高い側（high 階まで残る）の 2 段。崩れた段から上の階へ登れる。当たり判定も同じ 2 段の箱
//   表で決めた敷地（TOKYO_LOT_FIXED の 'broken'）: 中心寄りの道路側が 2 階の床（6m）まで崩れ、反対側は元の高さ
//   自動で選んだ敷地（lot.auto）: 崩れる向き・割合・残る階数を敷地ごとに変える。上の階がもぎ取られた棟もある
function tokyoBreakPlan(lot) {
  const { x0, x1, z0, z1, floors, id } = lot;
  if (!lot.auto) return { axisX: true, front: Math.abs(x0) < Math.abs(x1), keep: 0.52, low: 2, high: floors };
  const streets = tokyoFaces(lot).filter((f) => f[5]), f = streets.length ? streets[Math.floor(tokyoRnd(id, 61) * streets.length)] : null, n = f ? f[4] : tokyoRnd(id, 61) < 0.5 ? [-1, 0, 0] : [0, 0, -1];
  const high = tokyoRnd(id, 62) < 0.45 ? floors : Math.max(2, Math.ceil(floors * (0.4 + tokyoRnd(id, 63) * 0.4)));
  const low = Math.max(1, Math.min(high - 1, Math.floor(high * (0.2 + tokyoRnd(id, 64) * 0.4))));
  return { axisX: n[0] !== 0, front: n[0] + n[2] < 0, keep: 0.3 + tokyoRnd(id, 65) * 0.4, low, high };
}
function addTokyoBrokenBuilding(lot, mats) {
  const { x0, x1, z0, z1, floors, id } = lot, F = TOKYO_FLOOR, P = tokyoBreakPlan(lot), { axisX, front, keep } = P, h = P.high * F, low = P.low * F;
  const tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 17) * 8)], cell = Math.floor(tokyoRnd(id, 18) * 3);
  const gone = (u, f, w) => { const t = axisX ? u : w; return f >= P.low && (front ? t : 1 - t - 0.1) < 1 - keep - 0.06 + (cellHash(Math.round(u * 40) + f, Math.round(w * 40), 90) - 0.5) * 0.16; };
  const shape = (far) => { const M = new TokyoMesher(TOKYO_FLAT_UV); buildTokyoBrokenShape(M, x0, x1, z0, z1, P.high, gone, cell, tint, 80 + id, far, Boolean(lot.auto)); return M; };
  const mat = mats.B.clone();
  addTokyoLod(shape(false).mesh(mat, false), shape(true).mesh(mat, false), TOKYO_LOD.building);
  const a0 = axisX ? x0 : z0, a1 = axisX ? x1 : z1, cut = front ? a0 + (a1 - a0) * (1 - keep) : a1 - (a1 - a0) * (1 - keep);
  const box = (p, q, top) => (axisX ? addTokyoCollider(p, q, 0, top, z0, z1) : addTokyoCollider(x0, x1, 0, top, p, q));
  const parts = front ? [box(cut, a1, h), box(a0, cut, low)] : [box(a0, cut, h), box(cut, a1, low)];
  addTokyoOccluder(parts, [mat]);
  return mat;
}
// 倒れたビル。x-z は軸に沿ったまま、z 軸まわりに傾ける（西へ倒れる）
function addTokyoToppled(L, i, mats) {
  const a = THREE.MathUtils.degToRad(L.deg), dirX = -Math.sin(a), dirY = Math.cos(a), hw = L.w / 2, M = new TokyoMesher(TOKYO_FLAT_UV), nf = Math.round(L.len / TOKYO_FLOOR);
  buildTokyoBrokenShape(M, -hw, hw, -L.d / 2, L.d / 2, nf, (u, f, w) => (f >= nf - 2 && w > 0.55 && cellHash(Math.round(u * 20), Math.round(w * 20) + f, 95) < 0.7), L.cell, L.tint, 70 + i);
  M.box(-hw, hw, -0.3, 0, -L.d / 2, L.d / 2, TOKYO_CONCRETE_DARK, TK_PY);
  const mat = mats.B.clone(), m = M.mesh(mat, false);
  mat.userData.noBake = true;   // 傾いた形と当たり判定の箱（階段状）が合わないので、自分には焼き込みの影を掛けない（まわりへは落とす）
  m.position.set(L.x, L.y, L.z); m.rotation.z = a;
  // 断面の四角形（傾いた長方形）を x 方向に 1m ずつ切り（粗いと、実寸の機体が下を通れる幅が残らない）、その下端〜上端を箱にする
  const c = [[-hw, 0], [hw, 0], [hw, L.len], [-hw, L.len]].map(([u, v]) => [L.x + u * dirY + v * dirX, L.y - u * dirX + v * dirY]);
  const span = (x) => {   // x での断面の高さの範囲
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 4; k++) {
      const p = c[k], q = c[(k + 1) % 4], t = (x - p[0]) / (q[0] - p[0]);
      if (t >= 0 && t <= 1) { const y = p[1] + (q[1] - p[1]) * t; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    }
    return [lo, hi];
  };
  const xMin = Math.min(...c.map((p) => p[0])), xMax = Math.max(...c.map((p) => p[0])), n = Math.round(xMax - xMin), parts = [];
  for (let k = 0; k < n; k++) {
    const X0 = xMin + (xMax - xMin) * k / n, X1 = xMin + (xMax - xMin) * (k + 1) / n, s = span((X0 + X1) / 2);
    if (!(s[1] > 0.5)) continue;
    const y0 = Math.max(0, s[0]);
    parts.push(addTokyoCollider(X0, X1, y0, s[1], L.z - L.d / 2, L.z + L.d / 2, { passUnder: y0 >= 3.4 }));
  }
  addTokyoOccluder(parts, [mat]);
  return mat;
}
function buildTokyoContainers(mats) {
  TOKYO_CONTAINERS.forEach(([x, z, r], i) => {
    const M = new TokyoMesher(), hex = [0x9a4a36, 0x3d6788, 0x71824f, 0xa39b8c][i % 4], y = getTokyoBaseHeight(x, z), hx = (r ? 6.1 : 2.4) / 2, hz = (r ? 2.4 : 6.1) / 2, reg = TOKYO_REGION.misc(TOKYO_MISC.CONTAINER);
    // 波板は模様（凹凸）で出す。長い面は 3 枚に分けて模様をくり返す
    for (let k = 0; k < 3; k++) { const a = -1 + k * 2 / 3, b = a + 2 / 3, inner = TK_NB | (k > 0 ? (r ? TK_NX : TK_NZ) : 0) | (k < 2 ? (r ? TK_PX : TK_PZ) : 0); if (r) M.boxT(x + hx * a, x + hx * b, y, y + 2.6, z - hz, z + hz, reg, hex, null, inner); else M.boxT(x - hx, x + hx, y, y + 2.6, z + hz * a, z + hz * b, reg, hex, null, inner); }
    const mat = mats.B.clone();
    M.mesh(mat, false);
    addTokyoOccluder([addTokyoCollider(x - hx, x + hx, y, y + 2.6, z - hz, z + hz, { fx: 'METAL' })], [mat]);
  });
}
// ---------------------------------------------------------------- 地面の高さ（1m の格子）
// 路面の隆起（地面の起伏。2026-12-26 ユーザー「地面の起伏が少ないので修正」）: 車道が下から押し上げられて盛り上がった所。
// 瓦礫の山と同じ仕組み（[x, z, 半径, 高さの係数, 破片の数, 'road']）なので、当たり判定の高さにも入る（乗り越えられる・弾をさえぎる）。
// 大通り・幹線・補助幹線の車道の中に、約 45m おきに置く。交差点・陥没・車・コンテナ・障害物・敵の初期位置・射出の通り道は避ける
function tokyoRoadHeaves(rubble) {
  const out = [], H = TOKYO_HOLE, far = (x, z, px, pz, d) => Math.hypot(x - px, z - pz) > d;
  const segDist = (x, z, [ax, az, bx, bz]) => { const dx = bx - ax, dz = bz - az, t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1); return Math.hypot(x - ax - dx * t, z - az - dz * t); };
  const spawns = [[0, 40], [0, -70], [-87.5, 14], [87.5, -70], [0, -120], [87.5, 90], [0, 60], [0, 0]];
  for (const ns of [true, false]) for (const [c, kind] of (ns ? TOKYO_ROADS_NS : TOKYO_ROADS_EW)) {
    if (kind === 'LOCAL') continue;
    const T = TOKYO_ROAD_TYPES[kind], id = Math.round(c) + (ns ? 0 : 7000), cross = (ns ? TOKYO_ROADS_EW : TOKYO_ROADS_NS);
    for (let p = -228 + tokyoRnd(id, 40) * 20, n = 0; p < 230; p += 24 + tokyoRnd(id + n, 41) * 16, n++) {
      if (tokyoRnd(id + n, 42) > 0.9) continue;
      const side = tokyoRnd(id + n, 43) < 0.5 ? -1 : 1, w = T.half - T.median / 2, o = T.median ? side * (T.median / 2 + w / 2) : (tokyoRnd(id + n, 44) - 0.5) * 1.2, r = (T.median ? w / 2 : T.half) + 0.9;
      const x = ns ? c + o : p, z = ns ? p : c + o, hgt = 1.5 + tokyoRnd(id + n, 45) * 1.0;
      if (Math.hypot(x, z) > 232) continue;
      if (cross.some(([q, k]) => Math.abs(p - q) < TOKYO_ROAD_TYPES[k].half + (k === 'LOCAL' ? 4 : 8))) continue;
      if (x > H.x0 - 12 && x < H.x1 + 12 && z > H.z0 - 14 && z < H.z1 + 14) continue;
      if (!TOKYO_VEHICLES.every(([vx, vz, , vk]) => far(x, z, vx, vz, r + (vk === 'bus' || vk === 'truck' ? 8 : 2.5))) || !TOKYO_CONTAINERS.every(([vx, vz]) => far(x, z, vx, vz, r + 4.5))) continue;
      if (!TOKYO_BARRIERS_X.every(([x0, x1, bz]) => far(x, z, (x0 + x1) / 2, bz, r + 5)) || !TOKYO_BARRIERS_Z.every(([bx, z0, z1]) => far(x, z, bx, (z0 + z1) / 2, r + 5))) continue;
      if (!rubble.every((R) => far(x, z, R[0], R[1], r + R[2] + 2)) || !out.every((R) => far(x, z, R[0], R[1], 26))) continue;
      if (!spawns.every(([sx, sz]) => far(x, z, sx, sz, 12)) || TOKYO_LAUNCH_POINTS.some((L) => segDist(x, z, L) < r + 3)) continue;
      out.push([x, z, r, hgt, 10, 'road']);
    }
  }
  return out;
}
function tokyoRubbleHeight(R, x, z) {
  const d = Math.hypot(x - R[0], z - R[1]) / (R[2] * 0.8);
  return d >= 1 ? 0 : R[3] * 0.6 * Math.pow(1 - d, 1.25) * (0.8 + 0.4 * cellHash(Math.floor(x), Math.floor(z), 61));
}
function tokyoRampHeight([x0, x1, z0, z1, high], x, z) {
  if (x < x0 || x > x1 || z < z0 || z > z1) return -Infinity;
  const t = high === 'S' ? (z1 - z) / (z1 - z0) : high === 'N' ? (z - z0) / (z1 - z0) : high === 'E' ? (x1 - x) / (x1 - x0) : (x - x0) / (x1 - x0);
  return -TOKYO_HOLE.depth * t;
}
function isTokyoSidewalk(x, z) {
  return TOKYO_WALK_X.some(([a, b]) => x > a && x < b) && TOKYO_WALK_Z.some(([a, b]) => z > a && z < b);
}
// 画面に見えている地面の高さ（buildTokyoGround・buildTokyoRubble と同じ面。瓦礫の細かい破片は入れない）
let tokyoMedians = [];   // 中央帯の縁石の箱 [x0, x1, z0, z1]
function tokyoLookRubble(list, x, z) {
  let top = 0;
  for (const R of list) {
    if (Math.abs(x - R[0]) > R[2] + 1 || Math.abs(z - R[1]) > R[2] + 1) continue;
    const i = Math.floor(x - 0.5), k = Math.floor(z - 0.5), u = x - 0.5 - i, v = z - 0.5 - k, H = (a, b) => tokyoRubbleHeight(R, a + 0.5, b + 0.5);
    const a = H(i, k), b = H(i + 1, k), c = H(i, k + 1), d = H(i + 1, k + 1);
    if (Math.max(a, b, c, d) >= 0.12) top = Math.max(top, (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v - 0.05);
  }
  return top;
}
function getTokyoLookHeight(x, z) {
  const H = TOKYO_HOLE;
  if (x > H.x0 && x < H.x1 && z > H.z0 && z < H.z1) { let h = -H.depth; for (const R of TOKYO_RAMPS) h = Math.max(h, tokyoRampHeight(R, x, z)); return h; }
  const base = getTokyoBaseHeight(x, z);
  if (base === 0) for (const [x0, x1, z0, z1] of tokyoMedians) if (x > x0 && x < x1 && z > z0 && z < z1) return Math.max(TOKYO_CURB, tokyoLookRubble(TOKYO_RUBBLE, x, z));
  return base + tokyoLookRubble(TOKYO_RUBBLE, x, z);
}
function buildTokyoTerrain(half) {
  const n = half * 2, heights = new Float32Array(n * n), cellMats = new Uint8Array(n * n), H = TOKYO_HOLE;
  for (let gz = 0; gz < n; gz++) for (let gx = 0; gx < n; gx++) {
    const x = gx - half + 0.5, z = gz - half + 0.5, id = gz * n + gx, walk = isTokyoSidewalk(x, z);
    let h = walk ? TOKYO_WALK_Y : 0, mat = walk ? 3 : 1;
    if (x > H.x0 && x < H.x1 && z > H.z0 && z < H.z1) {
      h = -H.depth; mat = 0;
      for (const R of TOKYO_RAMPS) h = Math.max(h, tokyoRampHeight(R, x, z));
    }
    for (const R of TOKYO_RUBBLE) { const r = tokyoRubbleHeight(R, x, z); if (r > 0.12) { h += r; mat = 6; } }
    heights[id] = h; cellMats[id] = mat;
  }
  Object.assign(voxelTerrain, { enabled: true, cellSize: 1, gridCount: n, halfSpan: half, heights, cellMats, look: getTokyoLookHeight });
}

// ---------------------------------------------------------------- 地面・瓦礫・乗り物・小物の見た目
function buildTokyoGround(mats) {
  tokyoMedians = [];
  const road = new TokyoMesher(), walk = new TokyoMesher(), line = new TokyoMesher(), con = new TokyoMesher(), H = TOKYO_HOLE;
  const flat = (M, x0, x1, z0, z1, y, tile, hex) => M.quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0], [[x0, z1], [x1, z1], [x1, z0], [x0, z0]].map(([u, v]) => [u / tile, v / tile]), hex);
  const far = 900;
  const RT = TOKYO_ROAD_TILE;
  flat(road, -far, H.x0, -far, far, 0, RT); flat(road, H.x1, far, -far, far, 0, RT); flat(road, H.x0, H.x1, -far, H.z0, 0, RT); flat(road, H.x0, H.x1, H.z1, far, 0, RT);
  for (const [a, b] of TOKYO_WALK_X) for (const [c, d] of TOKYO_WALK_Z) {
    flat(walk, a, b, c, d, TOKYO_WALK_Y, 5);
    // 縁石（幅 0.15m）
    const k = 0.15; for (const [x0, x1, z0, z1] of [[a, b, c, c + k], [a, b, d - k, d], [a, a + k, c, d], [b - k, b, c, d]]) if (Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) < 262) con.box(x0, x1, 0, TOKYO_CURB, z0, z1, TOKYO_CONCRETE, TK_NB);
    // 側溝（縁石の車道側に沿う幅 0.5m のコンクリートの帯。4m ごとに色が少し違う）と、20m おきの集水ます（格子のふた）
    const G = 0.5;
    for (const [ns, e, s0, s1, out] of [[false, c, a, b, -1], [false, d, a, b, 1], [true, a, c, d, -1], [true, b, c, d, 1]]) for (let p = s0; p < s1 - 0.01; p += 4) {
      const q = Math.min(s1, p + 4), u0 = out < 0 ? e - G : e, u1 = out < 0 ? e : e + G, [x0, x1, z0, z1] = ns ? [u0, u1, p, q] : [p, q, u0, u1], cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      if (Math.hypot(cx, cz) > 250 || (x1 > H.x0 && x0 < H.x1 && z1 > H.z0 && z0 < H.z1)) continue;
      flat(line, x0, x1, z0, z1, 0.012, 1, _tkC.setScalar(0.74 + 0.16 * cellHash(Math.round(cx * 2), Math.round(cz * 2), 75)).getHex());
      if (Math.round(p / 4) % 5 === 2 && q - p > 3.9) { const m = (p + q) / 2, [gx0, gx1, gz0, gz1] = ns ? [u0 + 0.05, u1 - 0.05, m - 0.25, m + 0.25] : [m - 0.25, m + 0.25, u0 + 0.05, u1 - 0.05]; flat(line, gx0, gx1, gz0, gz1, 0.016, 1, 0x2e3033); for (let t = 0.08; t < 0.5; t += 0.14) { if (ns) flat(line, gx0, gx1, gz0 + t - 0.025, gz0 + t + 0.025, 0.018, 1, 0x8a8e92); else flat(line, gx0 + t - 0.025, gx0 + t + 0.025, gz0, gz1, 0.018, 1, 0x8a8e92); } }
    }
  }
  // マンホール（車線の中ほど。約 30m おき。鉄のふたと枠）
  { const disc = (x, z, rad, y, hex) => { const pts = []; for (let i = 0; i < 10; i++) pts.push([x + Math.cos(i / 10 * 6.2832) * rad, y, z - Math.sin(i / 10 * 6.2832) * rad]); line.poly(pts, [0, 1, 0], hex); };
    for (const ns of [true, false]) for (const [c, kind] of (ns ? TOKYO_ROADS_NS : TOKYO_ROADS_EW)) {
      const T = TOKYO_ROAD_TYPES[kind], id = Math.round(c) + (ns ? 0 : 5000);
      for (let p = -236 + tokyoRnd(id, 76) * 20, n = 0; p < 240; p += 24 + tokyoRnd(id + n, 77) * 16, n++) {
        const o = (tokyoRnd(id + n, 78) < 0.5 ? -1 : 1) * (kind === 'LOCAL' ? 0.6 : T.median / 2 + T.lane * (0.5 + Math.floor(tokyoRnd(id + n, 79) * Math.max(1, T.lanes / 2)))), x = ns ? c + o : p, z = ns ? p : c + o;
        if (Math.hypot(x, z) > 246 || isTokyoSidewalk(x, z) || (x > H.x0 - 1 && x < H.x1 + 1 && z > H.z0 - 1 && z < H.z1 + 1)) continue;
        disc(x, z, 0.4, 0.014, 0x6a6c6e); disc(x, z, 0.33, 0.017, 0x34363a); disc(x, z, 0.1, 0.019, 0x50535a);
      }
    }
  }
  // 区画線（国の設置様式の標準値）: 線の幅 0.15、中央線の破線 5m・間隔 5m、車線境界線の破線 6m・間隔 9m。停止線は幅 0.45 で横断歩道の 2m 手前、横断歩道は奥行き 4m・縞 0.45m
  const W = 0.15;
  const mark = (ns, c, o0, o1, s0, s1) => {   // 道路の中心 c からの横のずれ o0〜o1、道に沿った位置 s0〜s1 に白く塗る
    const [x0, x1, z0, z1] = ns ? [c + o0, c + o1, s0, s1] : [s0, s1, c + o0, c + o1];
    if (x1 > H.x0 && x0 < H.x1 && z1 > H.z0 && z0 < H.z1) return;
    if (Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) < 258) flat(line, x0, x1, z0, z1, 0.02, 1, _tkC.setScalar(0.66 + 0.34 * cellHash(Math.round(x0 * 3), Math.round(z0 * 3), 74)).getHex());   // かすれ
  };
  const run = (ns, c, o, s0, s1, on, off) => { for (let p = s0; p < s1 - 0.5; p += on + off) mark(ns, c, o - W / 2, o + W / 2, p, Math.min(s1, p + on)); };
  for (const ns of [true, false]) {
    const roads = ns ? TOKYO_ROADS_NS : TOKYO_ROADS_EW, others = ns ? TOKYO_ROADS_EW : TOKYO_ROADS_NS;
    for (const [c, kind] of roads) {
      const T = TOKYO_ROAD_TYPES[kind], local = kind === 'LOCAL', stops = others.filter(([, k]) => local || k !== 'LOCAL');
      let from = -246;
      stops.concat([[246, null]]).forEach(([o, k], i) => {
        // 前の交差点を出た所（from）から、次の交差点の手前（to）まで
        const cw = !local && k, e = k ? TOKYO_ROAD_TYPES[k].half : 0, to = o - e - (cw ? 7 : k ? 1 : 0), prev = i ? stops[i - 1] : null;
        if (to - from > 4) {
          if (local) for (const side of [-1, 1]) run(ns, c, side * T.lane / 2, from, to, 5, 0);                 // 路側帯の線
          else {
            const inner = T.median / 2 + T.lane * T.lanes / 2;
            for (const side of [-1, 1]) {
              run(ns, c, side * inner, from, to, 5, 0);                                                         // 車道外側線
              for (let n = 1; n < T.lanes / 2; n++) run(ns, c, side * (T.median / 2 + T.lane * n), from, to, 6, 9);   // 車線境界線
            }
            if (T.median) {   // 中央帯（縁石で一段高い）。陥没と生活道路の口では切る
              const cuts = others.filter(([, q]) => q === 'LOCAL').map(([q]) => [q - 4, q + 4]);
              if (ns) cuts.push([H.z0 - 1, H.z1 + 1], [-20, -4]);
              { // つながった所は 1 つの箱にまとめる
                let s0 = null; const flush = (e) => { if (s0 !== null) { const q = ns ? [c - T.median / 2, c + T.median / 2, s0, e] : [s0, e, c - T.median / 2, c + T.median / 2]; con.box(q[0], q[1], 0, TOKYO_CURB, q[2], q[3], TOKYO_CONCRETE, TK_NB); tokyoMedians.push(q); } s0 = null; };
                for (let p = from; p < to; p += 2) { const ok = !cuts.some(([a, b]) => p + 2 > a && p < b) && Math.abs(p) < 240; if (ok && s0 === null) s0 = p; if (!ok) flush(p); }
                flush(to);
              }
            } else run(ns, c, 0, from, to, 5, 5);                                                                // 中央線
          }
        }
        if (k) {
          // 停止線（左側通行。南北の道で北へ向かう車は x が負の側、東西の道で東へ向かう車は z が負の側）。o の手前側は 南北=南行き・東西=東行き
          const L = T.median / 2 + (local ? T.lane / 2 : T.lane * T.lanes / 2), a = T.median / 2, major = !local || k !== 'LOCAL', d = cw ? 7 : 1;
          const near = ns ? 1 : -1;
          if (major) {
            const span = (sg) => (local ? [-L, L] : sg > 0 ? [a, L] : [-L, -a]);
            { const [p, q] = span(near); mark(ns, c, p, q, o - e - d, o - e - d + 0.45); }
            { const [p, q] = span(-near); mark(ns, c, p, q, o + e + d - 0.45, o + e + d); }
          }
          if (cw) for (const s0 of [o - e - 5, o + e + 1]) for (let t = -T.half + 0.4; t < T.half - 0.5; t += 0.9) mark(ns, c, t, t + 0.45, s0, s0 + 4);   // 横断歩道
          from = o + e + (cw ? 7 : 1);
        }
      });
    }
  }
  // 陥没: 壁・底・レール・坂（坂は高さの格子と同じ面。厚み 0.7m）
  const y = -H.depth;
  con.quad([[H.x0, y, H.z1], [H.x1, y, H.z1], [H.x1, y, H.z0], [H.x0, y, H.z0]], [0, 1, 0], null, TOKYO_CONCRETE_DARK);
  const wallQ = (p, n) => con.quad(p, n, null, 0x6b675f);
  wallQ([[H.x0, y, H.z1], [H.x0, y, H.z0], [H.x0, 0, H.z0], [H.x0, 0, H.z1]], [1, 0, 0]); wallQ([[H.x1, y, H.z0], [H.x1, y, H.z1], [H.x1, 0, H.z1], [H.x1, 0, H.z0]], [-1, 0, 0]);
  wallQ([[H.x0, y, H.z0], [H.x1, y, H.z0], [H.x1, 0, H.z0], [H.x0, 0, H.z0]], [0, 0, 1]); wallQ([[H.x1, y, H.z1], [H.x0, y, H.z1], [H.x0, 0, H.z1], [H.x1, 0, H.z1]], [0, 0, -1]);
  for (const x of [-6.6, -5.5, 5.5, 6.6]) con.box(x - 0.05, x + 0.05, y, y + 0.16, H.z0, H.z1, 0x8b8f93, TK_NB | TK_ENDZ);
  for (const R of TOKYO_RAMPS) {
    const [x0, x1, z0, z1] = R, e = 1e-4, h = (x, z) => tokyoRampHeight(R, THREE.MathUtils.clamp(x, x0 + e, x1 - e), THREE.MathUtils.clamp(z, z0 + e, z1 - e));
    const p = [[x0, z1], [x1, z1], [x1, z0], [x0, z0]].map(([x, z]) => [x, h(x, z), z]);
    const n = new THREE.Vector3(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]).cross(new THREE.Vector3(p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2])).normalize();
    road.quad(p, [n.x, n.y, n.z], p.map((q) => [q[0] / TOKYO_ROAD_TILE, q[2] / TOKYO_ROAD_TILE]));
    for (let i = 0; i < 4; i++) {   // 割れた断面
      const a = p[i], b = p[(i + 1) % 4], m = [(b[2] - a[2]), 0, -(b[0] - a[0])], l = Math.hypot(m[0], m[2]);
      con.quad([[a[0], y, a[2]], [b[0], y, b[2]], b, a], [-m[0] / l, 0, -m[2] / l], null, 0x4c4a47);
    }
  }
  // 歩道・区画線・縁石は区画ごとの網に分ける（見えない区画を描かない）
  road.mesh(mats.road, false); splitTokyoMesh(walk.mesh(mats.walk, false), 246);
  const lm = line.mesh(mats.line, false); lm.renderOrder = 1; splitTokyoMesh(lm, 246);
  splitTokyoMesh(con.mesh(mats.C.clone(), false), 246);
}
function buildTokyoRubble(mats, list = TOKYO_RUBBLE) {
  const mat = mats.C.clone(), Mr = new TokyoMesher();   // Mr = 路面の隆起の面（路面の材質。全部で 1 つの網）
  // 山ごとに 1 つの網。遠くでは破片を省いて、山の面だけ描く
  list.forEach((R, n) => { const heave = R[5] === 'road', meshes = [false, true].map((far) => {
    const M = new TokyoMesher();
    // 山そのもの（高さの格子と同じ面）
    const r = Math.ceil(R[2]), H = (x, z) => tokyoRubbleHeight(R, x + 0.5, z + 0.5), base = getTokyoBaseHeight;
    for (let i = -r; i < r; i++) for (let k = -r; k < r; k++) {
      const x = Math.floor(R[0]) + i, z = Math.floor(R[1]) + k, h = [H(x, z + 1), H(x + 1, z + 1), H(x + 1, z), H(x, z)];
      if (Math.max(...h) < 0.12) continue;
      const p = [[x, z + 1], [x + 1, z + 1], [x + 1, z], [x, z]].map(([a, b], j) => [a + 0.5, base(a, b) + h[j] - 0.05, b + 0.5]);
      const nx = (h[3] + h[0] - h[1] - h[2]) / 2, nz = (h[3] + h[2] - h[0] - h[1]) / 2, l = Math.hypot(nx, 1, nz);
      if (heave) { if (!far) Mr.quad(p, [nx / l, 1 / l, nz / l], p.map((q) => [q[0] / TOKYO_ROAD_TILE, q[2] / TOKYO_ROAD_TILE]), 0xffffff, 0.86 + 0.14 * cellHash(x, z, 62)); }
      else M.quad(p, [nx / l, 1 / l, nz / l], null, 0x57524b, 0.8 + 0.35 * cellHash(x, z, 62));
    }
    // 破片
    for (let i = 0; i < (far ? 0 : R[4] * 0.6); i++) {
      const q = (s) => cellHash(i, n * 13 + s, 63), a = q(1) * 6.283, d = Math.sqrt(q(2)) * R[2], k = 1 - d / R[2], x = R[0] + Math.cos(a) * d, z = R[1] + Math.sin(a) * d;
      const s = (0.35 + 0.8 * q(3)) * (0.6 + (q(4) < 0.12 ? 2.4 : 1) * k), y = base(x, z) + tokyoRubbleHeight(R, x, z);
      const g = heave ? Math.round(46 + q(5) * 22) : Math.round(110 + q(5) * 46), hex = (g << 16) | ((g - 4 * (heave ? 0 : 1)) << 8) | (g - (heave ? -3 : 11));   // 隆起のまわりは割れたアスファルトの板（暗い色）
      M.boxC(x, y + s * 0.12, z, s * (1 + q(6) * 1.2), s * (0.3 + q(7) * 0.4), s * (0.8 + q(8)), hex, [(q(9) - 0.5) * 1.3, q(10) * 6.28, (q(11) - 0.5) * 1.3], null, null, TK_NB);
      if (!heave && q(12) < 0.12) M.boxC(x, y + 0.7, z, 0.07, 1.4 + q(13) * 2, 0.07, TOKYO_REBAR, [(q(14) - 0.5) * 1.8, 0, (q(15) - 0.5) * 1.8], null, null, TK_SIDE);
    }
    return M.mesh(mat, false);   // 瓦礫は影を落とさない（三角形の上限のため）
  }); addTokyoLod(meshes[0], meshes[1], TOKYO_LOD.rubble); });
  if (Mr.pos.length) Mr.mesh(mats.road, false);
}
let tokyoFlatBase = false;   // true = 歩道の無い平らな地面（川崎。02g-arena-kawasaki.js）
function getTokyoBaseHeight(x, z) { return !tokyoFlatBase && isTokyoSidewalk(x, z) ? TOKYO_WALK_Y : 0; }

const TOKYO_VEHICLE_SIZE = { car: [1.75, 4.4, 1.45], van: [1.9, 4.8, 2.0], bus: [2.5, 10.5, 3.1], truck: [2.3, 8, 3.0] };
const TOKYO_CAR_COLORS = [0xd2d2d0, 0x26282b, 0x7d8286, 0x8c2a26, 0x2f4360, 0xbfb9a8];
// 乗り物の形（中心が原点・前が -z）。車体は白（色は instanceColor か hex を掛ける）
// 車体を、前から後ろへ並べた断面をつないで作る（写実寄り: 屋根へ向かってすぼまる・前後が丸い）。
// st = 断面の並び [z, 腰の高さ, 屋根の高さ, 腰の半幅, 屋根の半幅]（前が −z）。屋根の高さ = 腰の高さ の断面はボンネット・荷室。
// glassTop = 上の面がガラスになる区間の番号（前の窓・後ろの窓）。横は、屋根のある区間がガラス
function tokyoLoftBody(M, st, yb, hex, glass, glassTop) {
  const face = (pts, c, shade = 1) => {
    const a = pts[0], b = pts[1], d = pts[pts.length - 1], nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]), l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) return;
    const cx = pts.reduce((q, v) => q + v[0], 0) / pts.length, cy = pts.reduce((q, v) => q + v[1], 0) / pts.length - 0.75, cz = pts.reduce((q, v) => q + v[2], 0) / pts.length, out = nx * cx + ny * cy + nz * cz * 0.3 >= 0;
    const P = out ? pts : pts.slice().reverse(), k = out ? 1 / l : -1 / l;
    if (P.length === 4) M.quad(P, [nx * k, ny * k, nz * k], null, c, shade); else M.poly(P, [nx * k, ny * k, nz * k], c, shade);
  };
  for (let i = 0; i < st.length - 1; i++) {
    const [z0, b0, t0, w0, u0] = st[i], [z1, b1, t1, w1, u1] = st[i + 1], cabin = t0 - b0 > 0.05 || t1 - b1 > 0.05, top = glassTop.includes(i) ? glass : hex;
    for (const sx of [-1, 1]) {
      face([[sx * w0, yb, z0], [sx * w1, yb, z1], [sx * w1, b1, z1], [sx * w0, b0, z0]], hex, 0.92);                                  // 腰から下
      if (cabin) face([[sx * w0, b0, z0], [sx * w1, b1, z1], [sx * u1, t1, z1], [sx * u0, t0, z0]].filter((v, j, A) => !(j && Math.hypot(v[0] - A[j - 1][0], v[1] - A[j - 1][1], v[2] - A[j - 1][2]) < 1e-4)), glass);   // 横の窓
    }
    face([[-u0, t0, z0], [u0, t0, z0], [u1, t1, z1], [-u1, t1, z1]], top);                                                            // 上の面（ボンネット・窓・屋根・荷室）
  }
  { const [z, b, , w] = st[0]; face([[-w, yb, z], [w, yb, z], [w, b, z], [-w, b, z]], hex, 0.85); }
  { const [z, b, , w] = st[st.length - 1]; face([[-w, yb, z], [w, yb, z], [w, b, z], [-w, b, z]], hex, 0.85); }
}
function addTokyoVehicleShape(M, kind, hex) {
  const [w, l, h] = TOKYO_VEHICLE_SIZE[kind], glass = 0x15181b, tire = 0x101113, trim = 0x2a2c2f, hw = w / 2, hl = l / 2;
  const big = kind === 'bus' || kind === 'truck', r = big ? 0.48 : 0.33, ax = kind === 'bus' ? 0.3 : 0.31;
  // 車輪（ふたは外側だけ）
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { M.cyl(sx * (hw - 0.13), r, sz * l * ax, r, 0.24, big ? 8 : 10, tire, 'x', sx); M.boxC(sx * (hw - 0.005), r, sz * l * ax, 0.02, r * 0.9, r * 0.9, 0x8a8d90, [0.785, 0, 0], null, null, 63 - (sx > 0 ? TK_PX : TK_NX)); }
  // 前後のバンパー（外の面・上・下・両端）と灯火（板 1 枚ずつ）
  const ends = (y, hgt, wd) => { M.boxC(0, y, -hl - 0.03, wd, hgt, 0.1, trim, null, null, null, TK_PZ); M.boxC(0, y, hl + 0.03, wd, hgt, 0.1, trim, null, null, null, TK_NZ); };
  const lights = (y) => { for (const sx of [-1, 1]) { M.boxC(sx * (hw - 0.28), y, -hl - 0.012, 0.36, 0.14, 0.02, 0xe9e6d8, null, null, null, 63 - TK_NZ); M.boxC(sx * (hw - 0.28), y, hl + 0.012, 0.36, 0.14, 0.02, 0x8e1a16, null, null, null, 63 - TK_PZ); } };
  if (kind === 'car') {
    // セダン: 低いボンネット → 前の窓 → 屋根 → 後ろの窓 → 荷室。屋根へ向かって幅がすぼまる
    tokyoLoftBody(M, [[-hl, 0.6, 0.6, hw - 0.16, hw - 0.16], [-hl + 0.16, 0.7, 0.7, hw - 0.03, hw - 0.03], [-1.2, 0.82, 0.82, hw, hw - 0.04], [-0.5, 0.86, 1.37, hw, hw - 0.2], [0.75, 0.88, 1.43, hw, hw - 0.18], [1.3, 0.89, 1.37, hw, hw - 0.19],
      [1.78, 0.9, 0.92, hw, hw - 0.05], [hl - 0.14, 0.86, 0.86, hw - 0.03, hw - 0.03], [hl, 0.76, 0.76, hw - 0.15, hw - 0.15]], 0.28, hex, glass, [2, 5]);
    for (const sx of [-1, 1]) { for (const z of [-0.5, 0.42, 1.3]) M.boxC(sx * (hw - 0.1), 1.13, z, 0.07, 0.56, 0.07, hex, [z < 0 ? -0.6 : z > 1 ? 0.5 : 0, 0, sx * 0.3], null, null, TK_SIDE); M.boxC(sx * (hw + 0.07), 0.95, -0.62, 0.16, 0.1, 0.12, trim); }   // 窓の柱とドアミラー
    ends(0.4, 0.2, w - 0.1); lights(0.64);
  } else if (kind === 'van') {
    // 箱形のバン: 短い鼻先 → 立った前の窓 → 高い屋根
    tokyoLoftBody(M, [[-hl, 0.7, 0.7, hw - 0.14, hw - 0.14], [-hl + 0.14, 0.95, 0.95, hw - 0.02, hw - 0.02], [-hl + 0.62, 1.08, 1.08, hw, hw - 0.04], [-hl + 1.3, 1.1, 1.93, hw, hw - 0.12], [hl - 0.25, 1.1, 1.96, hw, hw - 0.1], [hl, 1.05, 1.9, hw - 0.04, hw - 0.14]], 0.32, hex, glass, [2]);
    M.boxC(0, 1.5, hl + 0.005, w - 0.5, 0.62, 0.02, glass, null, null, null, 63 - TK_PZ);                                              // 後ろの窓
    for (const sx of [-1, 1]) { M.boxC(sx * (hw - 0.02), 1.5, 0.9, 0.05, 0.86, 2.2, hex, [0, 0, sx * 0.11], null, null, 63 - (sx > 0 ? TK_PX : TK_NX)); M.boxC(sx * (hw + 0.08), 1.25, -hl + 1.05, 0.18, 0.2, 0.1, trim); }   // 荷室の横は板（窓なし）・ドアミラー
    ends(0.42, 0.22, w - 0.08); lights(0.82);
  } else if (kind === 'truck') {
    M.boxC(0, 0.62, 0.4, w * 0.62, 0.28, l - 1.2, trim, null, null, null, TK_PY);                                                     // 車台
    M.extrudeX(-hw * 0.95, hw * 0.95, [[-hl, 0.5], [-hl + 1.8, 0.5], [-hl + 1.8, 2.3], [-hl + 0.3, 2.3], [-hl, 1.5]], hex);              // 運転台
    M.boxC(0, 1.82, -hl + 0.13, w * 0.86, 0.72, 0.05, glass, [-0.36, 0, 0], null, null, 63 - TK_NZ);
    for (const sx of [-1, 1]) M.boxC(sx * hw * 0.95, 1.78, -hl + 1.05, 0.03, 0.6, 0.9, glass, null, null, null, 63 - (sx > 0 ? TK_PX : TK_NX));
    M.boxC(0, 1.95, 1.0, w, 2.3, l - 2.1, 0xc4c4be);                                                                                  // 荷箱
    M.boxC(0, 0.5, -hl - 0.03, w, 0.26, 0.1, trim, null, null, null, TK_PZ); lights(0.8);
  } else {
    M.boxC(0, 0.95, 0, w, 1.1, l, hex, null, null, null, TK_PY);                                                                      // 腰板
    M.boxC(0, 2.08, 0, w - 0.02, 1.16, l - 0.04, glass, null, null, null, TK_PY | TK_NY);                                             // 窓の帯
    M.boxC(0, 2.86, 0, w, 0.42, l, hex, null, null, null, TK_NB); M.boxC(0, 3.12, 0.6, w * 0.6, 0.14, 2.2, 0xb7bbbd, null, null, null, TK_NB);   // 屋根と冷房
    for (let z = -hl + 1.2; z < hl - 0.5; z += 1.45) for (const sx of [-1, 1]) M.boxC(sx * hw, 2.08, z, 0.05, 1.16, 0.1, hex, null, null, null, 63 - (sx > 0 ? TK_PX : TK_NX));   // 窓の柱（外の面だけ）
    for (const sz of [-1, 1]) for (const sx of [-1, 1]) M.boxC(sx * (hw - 0.06), 2.08, sz * (hl - 0.06), 0.12, 1.16, 0.12, hex, null, null, null, TK_SIDE);
    ends(0.46, 0.3, w); lights(0.86);
    M.boxC(0, 2.78, -hl - 0.01, w * 0.7, 0.26, 0.04, 0x1c1e20, null, null, null, 63 - TK_NZ);                                         // 行先の表示（消えている）
  }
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
function setAreaPropColor(p, hex) {
  const mesh = areaProps.meshes[p.kind];
  mesh.setColorAt(p.i, _tkC.setHex(hex));
  mesh.instanceColor.needsUpdate = true;
}
// マップの影は焼き込み（2026-12-25 ユーザー決定）。小物も毎フレームの影は落とさず、items の bake（[幅, 高さ, 奥行き]）の箱で焼き込む
function addAreaProps(kind, items, M, mat, colors) {
  const src = M.mesh(mat, false), mesh = new THREE.InstancedMesh(src.geometry, mat, items.length);
  arenaGroup.remove(src);
  for (const it of items) if (it.bake) tokyoBakeExtra.push({ x: it.x, z: it.z, halfW: it.bake[0] / 2, halfD: it.bake[2] / 2, baseY: it.y, topY: it.y + it.bake[1], bakeOnly: true });
  mesh.frustumCulled = false;
  arenaGroup.add(mesh);
  areaProps.meshes[kind] = mesh;
  items.forEach((it, i) => {
    const p = { kind, i, x: it.x, y: it.y, z: it.z, yaw: it.yaw, r: it.r, hit: false, fall: 0, fuse: 0, color: colors ? colors[i % colors.length] : null, dx: 0, dz: 1 };
    areaProps.list.push(p);
    if (colors) setAreaPropColor(p, p.color);
    setAreaPropMatrix(p);
  });
}
function clearAreaProps() { clearTokyoLook(); tokyoBakeExtra.length = 0; tokyoTree = null; tokyoFacadeMats = []; areaProps.list.length = 0; areaProps.meshes = {}; }
// 試合のやり直しで元に戻す（16-app-ui.js の resetAll）
function resetAreaProps() {
  for (const p of areaProps.list) if (p.hit) { p.hit = false; p.fall = 0; p.fuse = 0; setAreaPropMatrix(p); if (p.color !== null) setAreaPropColor(p, p.color); }
}
function hitAreaProp(p, fromX, fromZ, force) {
  p.hit = true;
  if (isCarProp(p)) p.fuse = CAR_BLAST_DELAY;
  const dx = p.x - fromX, dz = p.z - fromZ, l = Math.hypot(dx, dz) || 1;
  p.dx = dx / l; p.dz = dz / l;
  _tkP.set(p.x, p.y + 0.8, p.z);
  playMechSound(p.kind === 'lamp' ? 'lampFall' : 'carSmash', _tkP.clone());
  spawnParticles(_tkP, _tkN.set(p.dx, 0.8, p.dz), p.kind === 'lamp' ? bmHex('amber-400') : bmHex('slate-400'), p.kind === 'lamp' ? 4 : 9, 3 + force, 0.6);
}
// 乗用車の小爆発。数値は docs/mech-params.md の「車の爆発」。壊した本人も巻き込む。対人VS の HP はほかの爆発と同じくホストが決める
const CAR_BLAST_DELAY = 0.12;                 // 壊れてから爆発まで（秒）。並んだ車は順に誘爆する
const TOKYO_CAR_BURNT = 0x1c1a19;             // 焼けた車体の色
function isCarProp(p) { return p.kind === 'car' || p.kind === 'van'; }
function detonateCar(p) {
  const center = new THREE.Vector3(p.x, p.y + 0.8, p.z), R = MECH_PARAMS.CAR_BLAST_RADIUS;
  setAreaPropColor(p, TOKYO_CAR_BURNT);
  spawnAreaExplosion(center, R, { accentHex: bmHex('amber-400'), sound: 'carBlast' });
  applyBlastToUnits(center, R, MECH_PARAMS.CAR_BLAST_DAMAGE, MECH_PARAMS.CAR_BLAST_IMPACT, null, false);
}
// 弾が車に当たったか（11-combat.js の弾。13-combat-update.js の updateProjectiles から、1刻みに進んだ線分を渡す）。
// 誰の弾でも、1発で壊れて爆発する。弾は車を突き抜けて飛び続ける（車は遮蔽物ではない。射線の判定も車を見ない）
const CAR_SHOT_MARGIN = 0.45;                 // 車体の箱をこれだけ広げて当たりを見る（m。屋根すれすれの弾も当てる）
function hitCarsByShot(x0, y0, z0, x1, y1, z1) {
  if (modelViewer.open) return;   // エフェクトビューワーの弾で、隠している車を壊さない
  for (const p of areaProps.list) {
    if (p.hit || !isCarProp(p)) continue;
    const R = 4 + CAR_SHOT_MARGIN;            // 車体（長さの半分＋余裕）を包む大まかな範囲
    if (Math.min(x0, x1) > p.x + R || Math.max(x0, x1) < p.x - R || Math.min(z0, z1) > p.z + R || Math.max(z0, z1) < p.z - R) continue;
    const [w, l, h] = TOKYO_VEHICLE_SIZE[p.kind], c = Math.cos(p.yaw), s = Math.sin(p.yaw), m = CAR_SHOT_MARGIN;
    const lx = (x, z) => (x - p.x) * c - (z - p.z) * s, lz = (x, z) => (x - p.x) * s + (z - p.z) * c;   // 車の向きに合わせた座標
    if (segmentAABBEntryT(lx(x0, z0), y0, lz(x0, z0), lx(x1, z1), y1, lz(x1, z1), -w / 2 - m, p.y - 1, -l / 2 - m, w / 2 + m, p.y + h + m, l / 2 + m) !== null) hitAreaProp(p, x0, z0, 3);
  }
}
// 刻みごと: 機体が触れたか、範囲爆発に入った小物を壊す
function updateAreaProps(dt) {
  updateTokyoBakeUnits();   // 機体などが建物の日かげで暗くなるように（02f-tokyo-look.js）
  if (!areaProps.list.length) return;
  for (const p of areaProps.list) {
    if (p.fuse > 0) { p.fuse -= dt; if (p.fuse <= 0) { p.fuse = 0; detonateCar(p); } }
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
    const mat = mats.paint.clone(), m = one.mesh(mat, false);
    m.position.set(x, 0, z); m.rotation.y = r ? Math.PI / 2 : 0;
    const hx = (r ? l : w) / 2, hz = (r ? w : l) / 2;
    addTokyoOccluder([addTokyoCollider(x - hx, x + hx, 0, h, z - hz, z + hz, { fx: 'METAL' })], [mat]);
  });
  for (const kind of ['car', 'van']) {
    const M = new TokyoMesher();
    addTokyoVehicleShape(M, kind, 0xffffff);
    const list = TOKYO_VEHICLES.filter((v) => v[3] === kind);
    const [cw, cl, ch] = TOKYO_VEHICLE_SIZE[kind];   // 焼き込む影の箱は、向きを 90° 単位にそろえた車体（高さは屋根より少し低く）
    addAreaProps(kind, list.map(([x, z, r], i) => ({ x, y: 0, z, yaw: (r ? Math.PI / 2 : 0) + (tokyoRnd(i, 30) - 0.5) * 0.7, r: 1.5, bake: r ? [cl, ch * 0.85, cw] : [cw, ch * 0.85, cl] })), M, mats.paintInst, TOKYO_CAR_COLORS);
  }
  // 街灯（高さ 9m。車道の側へ腕を出す）。並木は置かない（2026-12-26 ユーザー「木は消そう」）
  const lamp = new TokyoMesher(), lamps = [];
  const shrub = new TokyoMesher(), LEAF = [0x43582f, 0x4d5f31, 0x3a4f29, 0x6a6c34];   // 自然物（低木。見た目だけ）
  lamp.cyl(0, 0.5, 0, 0.16, 1.0, 5, 0x4c5256, 'y', 1); lamp.cyl(0, 4.9, 0, 0.09, 7.8, 5, 0x5a6064, 'y', false); lamp.boxC(1.15, 8.86, 0, 2.5, 0.1, 0.1, 0x5a6064, [0, 0, 0.07], null, null, TK_ENDX); lamp.boxC(2.45, 8.88, 0, 0.9, 0.14, 0.34, 0x2a2d30); lamp.boxC(2.45, 8.8, 0, 0.7, 0.03, 0.24, 0xf2ead0, null, null, null, 63 - TK_NY);
  const major = TOKYO_ROADS_EW.filter(([, k]) => k !== 'LOCAL');
  const blocked = (x, z) => TOKYO_RUBBLE.some((R) => Math.hypot(x - R[0], z - R[1]) < R[2]) || TOKYO_CONTAINERS.some((C) => Math.hypot(x - C[0], z - C[1]) < 4.5) || (z > -21 && z < -3) || major.some(([c, k]) => Math.abs(z - c) < TOKYO_ROAD_TYPES[k].half + 7);
  for (let i = 0; i < 32; i++) for (const s of [-1, 1]) {
    const x = s * 10.4, z = -236 + i * 15;
    if (blocked(x, z) || Math.hypot(x, z) > 240) continue;
    // 植樹帯の低木（街灯のあいだ。伸び放題のかたまり）
    if (tokyoRnd(i * 2 + (s > 0 ? 1 : 0), 97) < 0.5 && !blocked(x, z + 7.5) && Math.hypot(x, z + 7.5) < 240) for (let c = 0; c < 3; c++) {
      const q = i * 8 + c + (s > 0 ? 4 : 0), r = 0.45 + tokyoRnd(q, 98) * 0.45;
      addTokyoLeafClump(shrub, x + (tokyoRnd(q, 99) - 0.5) * 0.5, TOKYO_WALK_Y + r * 0.55, z + 5.6 + c * 1.5 + (tokyoRnd(q, 89) - 0.5) * 0.6, r, q, LEAF);
    }
    if (i % 2) lamps.push({ x, y: TOKYO_WALK_Y, z, yaw: s > 0 ? Math.PI : 0, r: 0.4 });
  }
  addAreaProps('lamp', lamps, lamp, mats.paint.clone(), null);
  // 街灯の光（路面の円。夕方・夜だけ。倒した街灯の分も残る）
  { const G = new TokyoMesher([0.5, 0.5]);
    for (const p of lamps) { const x = p.x + (p.yaw ? -2.4 : 2.4); for (const [y, s] of [[TOKYO_WALK_Y + 0.03, 4], [0.035, 8]]) G.quad([[x - s, y, p.z + s], [x + s, y, p.z + s], [x + s, y, p.z - s], [x - s, y, p.z - s]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]); }
    const g = G.mesh(mats.glow, false); g.receiveShadow = false; g.renderOrder = 2; g.visible = getCityWeather().windowLight > 0.01; tokyoLook.glowMeshes.push(g); }
  buildTokyoStreetFurniture(mats);
  // 自然物: 低木・雑草（見た目だけ・当たりなし。汚しは掛けない）
  const natMat = mats.C.clone(); natMat.userData.noGrime = true;
  addTokyoLodChunks(shrub.mesh(natMat, false), null, TOKYO_LOD.shrub);
  buildTokyoWeeds(natMat, blocked);
}
// 低木のひとかたまり: 暗い芯（小さな球）のまわりに、葉の板（ひし形。表と裏）を 26 枚ほど散らす。球だけより茂みに見える
function addTokyoLeafClump(M, x, y, z, r, id, colors) {
  M.sphere(x, y - r * 0.1, z, r * 0.62, 5, 3, 0x232c1b);
  for (let k = 0; k < 26; k++) {
    const q = (n) => tokyoRnd(id * 31 + k, n), a = q(70) * 6.2832, e = Math.acos(1 - q(71) * 1.35), rr = r * (0.7 + q(72) * 0.42), dx = Math.sin(e) * Math.cos(a), dy = Math.cos(e), dz = Math.sin(e) * Math.sin(a);
    const cx = x + dx * rr, cy = y + dy * rr * 0.85, cz = z + dz * rr, s = r * (0.3 + q(73) * 0.28), b = q(74) * 6.2832;
    // 葉の面は、外向きから少し倒す。2 本の軸 u・v で作るひし形
    const ux = Math.cos(b) * dz - Math.sin(b) * dx * dy, uy = Math.sin(b) * (1 - dy * dy) + 0.25, uz = -Math.cos(b) * dx - Math.sin(b) * dz * dy, ul = Math.hypot(ux, uy, uz) || 1;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux, vl = Math.hypot(vx, vy, vz) || 1, U = [ux / ul * s, uy / ul * s, uz / ul * s], V = [vx / vl * s * 0.55, vy / vl * s * 0.55, vz / vl * s * 0.55];
    const P = [[cx - U[0], cy - U[1], cz - U[2]], [cx + V[0], cy + V[1], cz + V[2]], [cx + U[0], cy + U[1], cz + U[2]], [cx - V[0], cy - V[1], cz - V[2]]], n = [dx * 0.5, 0.82, dz * 0.5], hex = colors[(id + k) % colors.length], sh = 0.72 + q(75) * 0.5;
    M.poly(P, n, hex, sh); M.poly(P.slice().reverse(), n, hex, sh * 0.8);
  }
}
// 雑草（縁石ぎわ・中央帯・瓦礫のまわりに生えた草の株。細い三角の葉 6 枚ほど。90m より先は描かない）
function buildTokyoWeeds(mat, blocked) {
  const M = new TokyoMesher(), H = TOKYO_HOLE, GRASS = [0x5f6c36, 0x77793c, 0x4a5c2b, 0x6b6f40];
  const tuft = (x, y, z, id, big = 1) => {
    if (Math.hypot(x, z) > 246 || (x > H.x0 - 0.5 && x < H.x1 + 0.5 && z > H.z0 - 0.5 && z < H.z1 + 0.5)) return;
    const n = 5 + Math.floor(tokyoRnd(id, 61) * 4);
    for (let b = 0; b < n; b++) {
      const a = tokyoRnd(id * 7 + b, 62) * 6.2832, h = (0.22 + tokyoRnd(id * 7 + b, 63) * 0.42) * big, w = 0.035 + tokyoRnd(id * 7 + b, 64) * 0.04, lean = 0.1 + tokyoRnd(id * 7 + b, 65) * 0.3, ox = (tokyoRnd(id * 7 + b, 66) - 0.5) * 0.3, oz = (tokyoRnd(id * 7 + b, 67) - 0.5) * 0.3;
      const cx = x + ox, cz = z + oz, dx = Math.cos(a), dz = Math.sin(a), p0 = [cx - dz * w, y, cz + dx * w], p1 = [cx + dz * w, y, cz - dx * w], p2 = [cx + dx * lean, y + h, cz + dz * lean], hex = GRASS[(id + b) % 4];
      M.poly([p0, p1, p2], [0, 1, 0], hex, 0.8 + tokyoRnd(id + b, 68) * 0.3); M.poly([p1, p0, p2], [0, 1, 0], hex, 0.7);
    }
  };
  // 縁石ぎわ（車道側の側溝との境）
  let id = 1;
  for (const [a, b] of TOKYO_WALK_X) for (const [c, d] of TOKYO_WALK_Z) for (const [ns, e, s0, s1, out] of [[false, c, a, b, -1], [false, d, a, b, 1], [true, a, c, d, -1], [true, b, c, d, 1]]) for (let p = s0 + 1; p < s1 - 1; p += 2.5) {
    id++;
    if (tokyoRnd(id, 60) > 0.2) continue;
    const q = p + tokyoRnd(id, 59) * 2, u = e + out * 0.06, n = 1 + Math.floor(tokyoRnd(id, 58) * 3);
    for (let k = 0; k < n; k++) tuft(ns ? u : q + k * 0.35, 0.012, ns ? q + k * 0.35 : u, id * 5 + k);
  }
  // 中央帯の上
  for (const [x0, x1, z0, z1] of tokyoMedians) { const ns = z1 - z0 > x1 - x0; for (let p = (ns ? z0 : x0) + 0.5; p < (ns ? z1 : x1) - 0.5; p += 1.3) { id++; if (tokyoRnd(id, 60) < 0.45) tuft(ns ? (x0 + x1) / 2 + (tokyoRnd(id, 57) - 0.5) * 0.6 : p, TOKYO_CURB, ns ? p : (z0 + z1) / 2 + (tokyoRnd(id, 57) - 0.5) * 0.6, id * 5, 1.25); } }
  // 瓦礫の山のまわり
  TOKYO_RUBBLE.forEach((R, n) => { for (let k = 0; k < 7; k++) { id++; const a = tokyoRnd(id, 56) * 6.2832, rr = R[2] * (0.85 + tokyoRnd(id, 55) * 0.3); tuft(R[0] + Math.cos(a) * rr, isTokyoSidewalk(R[0] + Math.cos(a) * rr, R[1] + Math.sin(a) * rr) ? TOKYO_WALK_Y : 0.012, R[1] + Math.sin(a) * rr, id * 5, 1.3); } });
  addTokyoLodChunks(M.mesh(mat, false), null, TOKYO_LOD.grass);
}
// 電柱と電線（生活道路の片側）・信号機（大きな交差点）。見た目だけで、当たり判定は無い
function buildTokyoStreetFurniture(mats) {
  const P = new TokyoMesher(), Pf = new TokyoMesher(), Wm = new TokyoMesher(), H = TOKYO_HOLE, POLE = 0x6f6b64, half = (k) => TOKYO_ROAD_TYPES[k].half;
  const clear = (x, z) => Math.hypot(x, z) < 244 && !(x > H.x0 - 2 && x < H.x1 + 2 && z > H.z0 - 2 && z < H.z1 + 2) && !TOKYO_RUBBLE.some((R) => Math.hypot(x - R[0], z - R[1]) < R[2] + 1) && !TOKYO_TOPPLED.some((L) => Math.abs(x - L.x) < L.len + 4 && Math.abs(z - L.z) < L.d / 2 + 6);
  // 電線: a→b をたるませた細い縦の帯（裏も描く材質）
  const wire = (a, b, sag) => {
    const N = 3, pt = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, sx = -(b[2] - a[2]) / l * 0.03, sz = (b[0] - a[0]) / l * 0.03;
    for (let i = 0; i < N; i++) {
      const p = pt(i / N), q = pt((i + 1) / N);
      Wm.quad([[p[0], p[1] - 0.035, p[2]], [q[0], q[1] - 0.035, q[2]], [q[0], q[1] + 0.035, q[2]], [p[0], p[1] + 0.035, p[2]]], [sx / 0.03, 0, sz / 0.03], null, 0x1b1c1e);
    }
  };
  for (const ns of [true, false]) {
    const roads = ns ? TOKYO_ROADS_NS : TOKYO_ROADS_EW, cross = (ns ? TOKYO_ROADS_EW : TOKYO_ROADS_NS).filter(([, k]) => k !== 'LOCAL');
    roads.forEach(([c, kind], ri) => {
      if (kind !== 'LOCAL') return;
      const o = c + (ri % 2 ? 2.7 : -2.7), xz = (s) => (ns ? [o, s] : [s, o]); let prev = null;
      for (let s = -231; s <= 231; s += 33) {
        const [x, z] = xz(s), ok = clear(x, z) && !cross.some(([q, k]) => Math.abs(s - q) < half(k) + 1.5), y = getTokyoBaseHeight(x, z);
        if (!ok) { prev = null; continue; }
        P.cyl(x, y + 5.2, z, 0.15, 10.4, 5, POLE, 'y', false);
        Pf.boxC(x, y + 5.2, z, 0.26, 10.4, 0.26, POLE, null, null, null, TK_SIDE); Pf.boxC(x, y + 9.7, z, ns ? 1.9 : 0.09, 0.09, ns ? 0.09 : 1.9, 0x4f5356, null, null, null, ns ? TK_ENDX : TK_ENDZ);   // 遠く用: 柱と腕金 1 本
        for (const [h, w] of [[9.7, 1.9], [9.0, 1.5]]) P.boxC(x, y + h, z, ns ? w : 0.09, 0.09, ns ? 0.09 : w, 0x4f5356, null, null, null, ns ? TK_ENDX : TK_ENDZ);                                     // 腕金
        if (cellHash(ri + 7, s, 72) < 0.45) P.cyl(x + (ns ? 0.42 : 0), y + 8.1, z + (ns ? 0 : 0.42), 0.3, 0.95, 6, 0x8b9094, 'y', 1);                                 // 変圧器
        const tops = [[9.76, -0.8], [9.76, 0], [9.76, 0.8], [9.06, -0.6], [6.4, 0.18]].map(([h, q]) => (ns ? [x + q, y + h, z] : [x, y + h, z + q]));
        if (prev && cellHash(ri * 13 + s, 9, 73) < 0.88) tops.forEach((t, i) => wire(prev[i], t, i === 4 ? 1.1 : 0.55 + i * 0.07));
        prev = tops;
      }
    });
  }
  // 信号機: 大きな道どうしの交差点の四隅。腕を南北の道の上へ出す（下は 5.2m。消えている）
  for (const [cx, kx] of TOKYO_ROADS_NS) for (const [cz, kz] of TOKYO_ROADS_EW) {
    if (kx === 'LOCAL' || kz === 'LOCAL') continue;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = cx + sx * (half(kx) + 0.7), z = cz + sz * (half(kz) + 0.7), y = getTokyoBaseHeight(x, z), arm = Math.min(6, half(kx) * 0.55);
      if (!clear(x, z)) continue;
      P.cyl(x, y + 3.3, z, 0.13, 6.6, 5, 0x767a7d, 'y', false);
      P.boxC(x - sx * arm / 2, y + 6.3, z, arm, 0.12, 0.12, 0x767a7d, null, null, null, TK_ENDX);
      P.boxC(x - sx * (arm - 0.6), y + 5.85, z, 1.25, 0.45, 0.22, 0x2b2d30);
      Pf.boxC(x, y + 3.3, z, 0.22, 6.6, 0.22, 0x767a7d, null, null, null, TK_SIDE); Pf.boxC(x - sx * arm / 2, y + 6.3, z, arm, 0.12, 0.12, 0x767a7d, null, null, null, TK_ENDX); Pf.boxC(x - sx * (arm - 0.6), y + 5.85, z, 1.25, 0.45, 0.22, 0x2b2d30);
      for (let i = 0; i < 3; i++) P.boxC(x - sx * (arm - 0.6) + (i - 1) * 0.38, y + 5.85, z + sz * 0.12, 0.26, 0.26, 0.03, [0x1d3a2c, 0x4a3d17, 0x4a1b18][i], null, null, null, 63 - (sz > 0 ? TK_PZ : TK_NZ));
      P.boxC(x, y + 2.6, z + sz * 0.2, 0.3, 0.6, 0.2, 0x2b2d30, null, null, null, TK_SIDE);                                                                                               // 歩行者用
    }
  }
  // 区画ごとの網にして、遠くでは電柱・信号機を簡単な形に、電線は描かない
  const poleMat = mats.paint.clone(), wm = Wm.mesh(mats.wire, false); wm.receiveShadow = false;
  addTokyoLodChunks(P.mesh(poleMat, false), Pf.mesh(poleMat, false), TOKYO_LOD.pole);
  addTokyoLodChunks(wm, null, TOKYO_LOD.wire);
}
// コンクリートの障害物 1 つ（腰高 1.8m。約 3m ごとに継ぎ目）
function addTokyoBarrier(mats, x0, x1, z0, z1) {
  const BR = TOKYO_REGION.misc(TOKYO_MISC.BARRIER);
  const M = new TokyoMesher(), alongX = x1 - x0 > z1 - z0, n = Math.max(1, Math.round((alongX ? x1 - x0 : z1 - z0) / 3)), y = getTokyoBaseHeight((x0 + x1) / 2, (z0 + z1) / 2);
  for (let i = 0; i < n; i++) {
    const a = i / n, b = (i + 1) / n - 0.012;
    if (alongX) { const X0 = x0 + (x1 - x0) * a, X1 = x0 + (x1 - x0) * b; M.box(X0, X1, y, y + 0.35, z0, z1, TOKYO_CONCRETE, TK_NB); M.boxT(X0, X1, y + 0.35, y + 1.8, z0 + 0.22, z1 - 0.22, BR, 0xffffff, null, TK_NB); }
    else { const Z0 = z0 + (z1 - z0) * a, Z1 = z0 + (z1 - z0) * b; M.box(x0, x1, y, y + 0.35, Z0, Z1, TOKYO_CONCRETE, TK_NB); M.boxT(x0 + 0.22, x1 - 0.22, y + 0.35, y + 1.8, Z0, Z1, BR, 0xffffff, null, TK_NB); }
  }
  const mat = mats.B.clone();
  M.mesh(mat, false);
  addTokyoOccluder([addTokyoCollider(x0, x1, y, y + 1.8, z0, z1, { waist: true, fx: 'CONCRETE' })], [mat]);
}
function buildTokyoBarriers(mats) {
  const add = (x0, x1, z0, z1) => addTokyoBarrier(mats, x0, x1, z0, z1);
  for (const [a, b, z] of TOKYO_BARRIERS_X) add(a, b, z - 0.4, z + 0.4);
  for (const [x, a, b] of TOKYO_BARRIERS_Z) add(x - 0.4, x + 0.4, a, b);
  // 陥没の中に残った地下鉄の柱（坂に重なる所は除く）
  const H = TOKYO_HOLE, M = new TokyoMesher(), mat = mats.C.clone(), parts = [];
  for (let z = H.z0 + 5; z < H.z1; z += 9) for (const x of [-5, 5]) {
    if (TOKYO_RAMPS.some((R) => x + 2 > R[0] && x - 2 < R[1] && z + 2 > R[2] && z - 2 < R[3])) continue;
    const h = 3 + tokyoRnd(z + x, 34) * 2.4;
    M.box(x - 0.5, x + 0.5, -H.depth, -H.depth + h, z - 0.5, z + 0.5, TOKYO_CONCRETE, TK_NB);
    parts.push(addTokyoCollider(x - 0.5, x + 0.5, -H.depth, -H.depth + h, z - 0.5, z + 0.5));
  }
  if (parts.length) { M.mesh(mat, false); addTokyoOccluder(parts, [mat]); }
}
// 動けない外側の街並み（見た目だけ。同じ低さの雑居ビル。ところどころに高層が混じる）
function buildTokyoOutskirts(mats) {
  const M = new TokyoMesher(TOKYO_FLAT_UV);
  for (let gx = -21; gx <= 21; gx++) for (let gz = -21; gz <= 21; gz++) {
    const x = gx * 27, z = gz * 27, d = Math.hypot(x, z), id = (gx + 30) * 61 + gz + 30;
    if (d < 268 || d > 560 || Math.abs(x) < 27 || Math.abs(z + 70) < 23 || Math.abs(z - 90) < 23) continue;
    const w = 9 + tokyoRnd(id, 21) * 3, e = 9 + tokyoRnd(id, 22) * 3, nf = tokyoRnd(id, 26) < 0.07 ? 10 + Math.floor(tokyoRnd(id, 27) * 11) : Math.min(8, 2 + Math.floor(Math.pow(tokyoRnd(id, 23), 1.5) * (4 + d / 110))), h = nf * TOKYO_FLOOR, tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 25) * 8)], cell = Math.floor(tokyoRnd(id, 24) * 3);
    tokyoFaces({ x0: x - w, x1: x + w, z0: z - e, z1: z + e }).forEach(([ax, az, bx, bz, n], s) => { if (n[0] * x + n[2] * z < 0) addTokyoFacade(M, ax, az, bx, bz, 0, nf, n, cell, tint, id * 4 + s, 1, true); });   // 中心から見える面だけ
    M.quad([[x - w, h, z + e], [x + w, h, z + e], [x + w, h, z - e], [x - w, h, z - e]], [0, 1, 0], null, TOKYO_CONCRETE_DARK);
  }
  const m = mats.far.clone(); m.userData.noBake = true; M.mesh(m, false);
  return m;
}

// ---------------------------------------------------------------- 遠景: 折れ曲がった東京スカイツリー（見た目だけ）
// 高さ 634m の塔が TOKYO_TREE の位置にあるものとして描く。描画の範囲（カメラの far 760m）より遠いので、カメラから TOKYO_TREE_DRAW の距離に縮めて置く（見える大きさと方向は変わらない）
// 空の次に描いてから奥行きを消すので、街のビルは必ず手前に出る。霧はかけず、天候の霞の色を頂点の色に混ぜておく（setTokyoTreeHaze）
// ※ 実在の建物。商品として出す前に、名称・形の使用の可否を確かめる
const TOKYO_TREE = { x: 75, z: -1080, bend: 372, angle: 118, lean: 3 };   // bend: 折れた高さ（m）、angle: 折れた上の部分の傾き（度。90 で水平、180 で真下）
const TOKYO_TREE_DRAW = 600;
let tokyoTree = null;
function buildTokyoTree() {
  const M = new TokyoMesher(), steel = 0xd9e0e6, dark = 0x59636c, RAD = Math.PI / 180, up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const beam = (a, b, w, hex) => { v.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = v.length(); if (l < 0.1) return; e.setFromQuaternion(q.setFromUnitVectors(up, v.multiplyScalar(1 / l))); M.boxC((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, w, l, w, hex, [e.x, e.y, e.z], null, null, TK_SIDE); };
  // 断面: 足元は一辺 68m の三角形、上へいくほど円になる
  const N = 12, radius = (a, h) => { const t = Math.min(1, h / 300), R = 34 - 17 * t, k = ((a % (Math.PI * 2 / 3)) + Math.PI * 2 / 3) % (Math.PI * 2 / 3) - Math.PI / 3, tri = 19.6 / Math.cos(k); return THREE.MathUtils.lerp(Math.min(39, tri), R, t); };
  // 折れた所より上は、折れ目を中心に西（大通りの側）へ倒す
  const la = TOKYO_TREE.lean * RAD, ba = TOKYO_TREE.angle * RAD, B = TOKYO_TREE.bend;
  const low = (p) => [p[0] * Math.cos(la) - p[1] * Math.sin(la), p[0] * Math.sin(la) + p[1] * Math.cos(la), p[2]], hinge = low([-12, B, 0]);
  const high = (p) => { const x = p[0] + 12, y = p[1] - B; return [hinge[0] + x * Math.cos(ba) - y * Math.sin(ba), hinge[1] + x * Math.sin(ba) + y * Math.cos(ba), p[2]]; };
  const ring = (h, i, r = null) => { const a = i / N * Math.PI * 2, R = r ?? radius(a, h); return [Math.cos(a) * R, h, Math.sin(a) * R]; };
  // 鋼管の格子
  const lattice = (h0, h1, step, tf, w, r = null, miss = 0) => {
    for (let h = h0, k = 0; h < h1 - 1; h += step, k++) for (let i = 0; i < N; i++) {
      const t = Math.min(h1, h + step), j = (i + 1) % N;
      if (tokyoRnd(k * 40 + i, 71) < miss) continue;
      beam(tf(ring(h, i, r)), tf(ring(t, i, r)), w, steel);
      beam(tf(ring(h, (k + i) % 2 ? i : j, r)), tf(ring(t, (k + i) % 2 ? j : i, r)), w * 0.7, steel);
      if (k % 2 === 0) beam(tf(ring(h, i, r)), tf(ring(h, j, r)), w * 0.7, steel);
    }
  };
  // 回転体（心柱・展望台）: [[高さ, 半径], …]
  const lathe = (pts, tf, hex) => {
    for (let k = 0; k < pts.length - 1; k++) for (let i = 0; i < N; i++) {
      const p = [ring(pts[k][0], i + 1, pts[k][1]), ring(pts[k][0], i, pts[k][1]), ring(pts[k + 1][0], i, pts[k + 1][1]), ring(pts[k + 1][0], i + 1, pts[k + 1][1])].map(tf), a = (i + 0.5) / N * Math.PI * 2;
      M.quad(p, [Math.cos(a), 0, Math.sin(a)], null, hex, 0.78 + 0.22 * Math.cos(a - 2.2));
    }
  };
  lattice(0, 336, 14, low, 3.4);
  lathe([[0, 11], [336, 10]], low, 0x8b959d);
  lathe([[334, 17], [346, 28], [350, 30], [362, 30], [366, 26], [371, 25]], low, steel);          // 第1展望台
  lathe([[349, 30.6], [357, 30.6]], low, dark);
  lattice(B - 4, B + 16, 10, low, 2.2, 13, 0.55);                                              // 折れ残って上へ突き出た骨組み
  lattice(B + 6, 444, 13, high, 3, 12.5, 0.1);
  lathe([[B + 14, 6], [444, 7.5]], high, 0x8b959d);
  lathe([[442, 12], [449, 19], [452, 20], [460, 20], [464, 13]], high, steel);                     // 第2展望台
  lathe([[451, 20.5], [456, 20.5]], high, dark);
  lattice(464, 497, 11, high, 2.4, 9); lathe([[497, 6], [560, 5.4], [562, 4.2], [612, 3.6], [634, 1.2]], high, steel);   // ゲイン塔
  // 折れ目で引きちぎれて垂れた鋼管
  for (let i = 0; i < 16; i++) { const a = low(ring(B, i % N, 13)), b = high(ring(B + 8 + tokyoRnd(i, 72) * 10, (i * 5) % N, 11)), m = [(a[0] + b[0]) / 2 + (tokyoRnd(i, 73) - 0.5) * 18, (a[1] + b[1]) / 2 - tokyoRnd(i, 74) * 22, (a[2] + b[2]) / 2 + (tokyoRnd(i, 75) - 0.5) * 14]; beam(a, m, 1.6, dark); if (i % 3) beam(m, b, 1.6, dark); }
  const base = M.pos.length / 3;
  // 消え残った赤い障害灯
  for (const p of [ring(160, 2), ring(160, 7), ring(335, 5, 19), ring(362, 3, 31), ring(362, 9, 31), ring(388, 6, 13)]) { const c = low(p); M.boxC(c[0], c[1], c[2], 4.5, 4.5, 4.5, 0xff3a26); }
  const mesh = M.mesh(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }), false);
  mesh.receiveShadow = false; mesh.frustumCulled = false; mesh.renderOrder = -999;
  mesh.onBeforeRender = (_r, _s, cam) => {
    const dx = TOKYO_TREE.x - cam.position.x, dy = -cam.position.y, dz = TOKYO_TREE.z - cam.position.z, k = TOKYO_TREE_DRAW / Math.hypot(dx, dz);
    mesh.position.set(cam.position.x + dx * k, cam.position.y + dy * k, cam.position.z + dz * k);
    mesh.scale.setScalar(k);
    mesh.updateMatrixWorld();
  };
  mesh.onAfterRender = (r) => r.clearDepth();
  tokyoTree = { mesh, src: Float32Array.from(M.col), lights: base };
  setTokyoTreeHaze();
}
// 天候の霞の色を混ぜる（低い所ほど濃い）。夜は輪郭がわずかに分かる程度
function setTokyoTreeHaze() {
  if (!tokyoTree) return;
  const g = tokyoTree.mesh.geometry, col = g.attributes.color, y = g.attributes.position, w = getCityWeather(), haze = new THREE.Color(w.bgHex), lit = Math.min(1, w.hemiIntensity * 0.62), tone = new THREE.Color(w.hemiSky).lerp(new THREE.Color(w.dirColor), 0.4);
  for (let i = 0; i < col.count; i++) {
    const s = tokyoTree.src, lamp = i >= tokyoTree.lights, k = lamp ? 0.15 : THREE.MathUtils.clamp(0.6 - y.getY(i) / 1000, 0.22, 0.6);
    const c = [tone.r, tone.g, tone.b].map((t, j) => s[i * 3 + j] * (lamp ? 1 : t * lit));
    col.setXYZ(i, c[0] + (haze.r - c[0]) * k, c[1] + (haze.g - c[1]) * k, c[2] + (haze.b - c[2]) * k);
  }
  col.needsUpdate = true;
}

// ---------------------------------------------------------------- 組み立て
let tokyoFacadeMats = [];   // 窓明かりを持つ材質（天候で明るさを変える）
function setTokyoWindowLight(v) { setTokyoTreeHaze(); updateTokyoLookForWeather(); for (const m of tokyoFacadeMats) m.emissiveIntensity = v; }
function buildTokyoCityArena() {
  const cfg = BATTLE_AREAS.TOKYO_CITY;
  ARENA_HALF = cfg.halfSize;
  ARENA_CIRCLE = true;
  tokyoFxMat = 'CONCRETE';
  tokyoFlatBase = false;
  clearAreaProps();
  getTokyoLots();   // 敷地と瓦礫の位置を先に決める
  buildTokyoTerrain(cfg.halfSize);

  const mats = createTokyoMaterials();   // 02f-tokyo-look.js

  buildTokyoGround(mats);
  buildTokyoRubble(mats);
  tokyoFacadeMats = [buildTokyoOutskirts(mats)];
  for (const lot of getTokyoLots()) if (lot.floors > 0) tokyoFacadeMats.push(lot.kind === 'broken' ? addTokyoBrokenBuilding(lot, mats) : addTokyoBuilding(lot, mats));
  TOKYO_TOPPLED.forEach((L, i) => tokyoFacadeMats.push(addTokyoToppled(L, i, mats)));
  buildTokyoBarriers(mats);
  buildTokyoContainers(mats);
  buildTokyoVehiclesAndProps(mats);
  // 建物・遮蔽物の影を焼き込み、このステージの材質に反映する（毎フレームの影に残るのは 車・街灯・並木 と機体だけ）
  bakeTokyoShadows();
  patchTokyoBakeIn(arenaGroup);
  applyTokyoWallShade(arenaGroup);   // 壁の隅の暗がり（頂点の色）
  setRealtimeShadowRange(REALTIME_SHADOW_RANGE_TOKYO);
  addCityNightSky();
  buildTokyoTree();
  addArenaBoundaryField(cfg.halfSize);
}
