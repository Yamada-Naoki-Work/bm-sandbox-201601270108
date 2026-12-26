// ============================================================================
// 02g-arena-kawasaki.js
// 川崎・臨海の工業地帯（半壊。試作）。広さは東京と同じ（直径 492m の円形）。東 = +x、南 = +z
//  - 北: 貯蔵タンクと防油堤 / 中央: プラント（パイプラック・蒸留塔・加熱炉・建屋・球形タンク・煙突・フレアスタック）
//    南: 倉庫・コンテナ置き場・岸壁のクレーン / 運河（深さ 3.2m。橋・斜路・係留した貨物船）/ 対岸の岸壁
//  - 配置は下の表（KAWA_*）を直す。形・材質・影の焼き込み・壊れる小物の仕組みは東京と共通（02e-arena-tokyo.js・02f-tokyo-look.js）
//  - 実在の会社名・看板の文字は入れない。天候（昼・夕方・夜）は市街地と共通。夕方と夜は設備の灯りが点く
//  - パイプラックとクレーンの桁・球形タンクは頭上の障害物（下をくぐれる。passUnder）。上に乗れる
// 主な定義: KAWA_LAUNCH_POINTS, buildKawasakiArena
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---------------------------------------------------------------- 配置
// 運河（東西に横切る。底は地面より depth 低い）。橋は中央の道（x = x0〜x1。運河を東西に分ける土手）。斜路 [x0, x1, z0, z1, 高い側]
const KAWA_CANAL = { z0: 152, z1: 184, depth: 3.2, water: -1.4, bridge: [-8, 8] };
const KAWA_RAMPS = [[-60, -48, 152, 168, 'N'], [30, 42, 168, 184, 'S']];
// 道路（線を引くだけ。地面は全部舗装）[向き, 位置, 幅]
const KAWA_ROADS = [['NS', 0, 14], ['EW', -118, 14], ['EW', 62, 14], ['EW', 138, 10]];
// 貯蔵タンク [x, z, 半径, 高さ, 色（0 白・1 薄緑・2 焼けて上が落ちた）]
const KAWA_TANKS = [[-120, -168, 16, 15, 0], [-70, -192, 14, 14, 2], [-58, -152, 12, 12, 0], [58, -152, 12, 12, 2], [70, -192, 14, 14, 0], [120, -168, 16, 15, 2], [-172, -146, 12, 13, 2], [172, -146, 12, 13, 1]];
// 防油堤（腰高の壁）[x0, x1, z] と [x, z0, z1]
const KAWA_DIKES_X = [[-196, -150, -131], [-140, -66, -131], [-54, -30, -131], [30, 54, -131], [66, 140, -131], [150, 196, -131]];
const KAWA_DIKES_Z = [[-30, -214, -131], [30, -214, -131], [-148, -190, -131], [148, -190, -131]];
// 球形タンク [x, z]（半径 8m、脚の上。下をくぐれる）
const KAWA_SPHERES = [[150, -72], [182, -44], [150, -28]];
// パイプラック [向き, 位置, 始まり, 終わり]（幅 6m、配管の下 5.6m・上 8.2m）。KAWA_RACK_GAP は崩れ落ちた区間
const KAWA_RACKS = [['EW', -104, -208, 208], ['NS', -96, -100, 40], ['NS', 96, -100, 128], ['EW', 44, -92, 92]];
const KAWA_RACK_GAP = { rack: 3, a: 22, b: 54 };
// 蒸留塔 [x, z, 半径, 高さ]
// 激しく壊す（2026-12-26 ユーザー「東京も川崎も、もっと激しく建物を壊して」）
//   タンク 8 基のうち 4 基が焼けて上が落ちている（KAWA_TANKS の 5 番目が 2）
//   KAWA_TOWER_SNAP = 途中で折れた蒸留塔 { 番号: [残る高さの割合, 折れた先の向き(度)] }。折れた先は上で横に垂れている（見た目だけ）
//   KAWA_UNIT_HALF = 半分が崩れ落ちた倉庫の番号（東の半分。当たり判定も低い 2 段の箱）。波板の建屋・倉庫はどれも外壁が破れている
const KAWA_TOWER_SNAP = { 1: [0.55, 200], 2: [0.42, 70], 4: [0.5, 320] }, KAWA_UNIT_HALF = 6;
const KAWA_TOWERS = [[-62, -62, 2.6, 38], [-50, -48, 2.0, 30], [-68, -42, 3.0, 44], [42, -72, 2.6, 36], [54, -58, 2.2, 42]];
// 建屋 [x0, x1, z0, z1, 高さ, 種類]（furnace 加熱炉 / shed 波板の建屋 / control 計器室 / cooling 冷却塔 / warehouse 倉庫）
const KAWA_UNITS = [[-152, -128, -74, -52, 12, 'furnace'], [-44, -16, -34, -10, 9, 'shed'], [18, 42, -34, -14, 6, 'control'], [-172, -136, -22, 12, 10, 'shed'], [118, 146, 8, 34, 13, 'cooling'],
  [-90, -30, 84, 126, 10, 'warehouse'], [24, 84, 84, 126, 10, 'warehouse'], [-92, -32, 196, 224, 9, 'warehouse']];
// 熱交換器（横置きの円筒 2 段。腰高の遮蔽物）[x, z, 東西向きなら 1]
const KAWA_EXCHANGERS = [[-28, -70, 1], [-28, -84, 1], [22, -86, 1], [70, -30, 0], [80, -30, 0], [-120, -30, 0], [-112, 22, 1], [60, 10, 1], [60, 22, 1]];
// 煙突 [x, z, 半径, 高さ]・倒れた煙突（根元の残りと、東へ倒れた 2 つの胴）・フレアスタック
const KAWA_CHIMNEY = [-24, 14, 3.5, 85];
const KAWA_FALLEN = { stump: [-186, 92, 9], z: 92, r: 3.3, pieces: [[-180, -146], [-138, -104]] };
const KAWA_FLARE = [-196, 44, 70];
// 岸壁のクレーン（脚 4 本が岸壁の道をまたぐ。桁は運河の上まで伸びる）と、係留した貨物船
const KAWA_CRANE = { x0: 102, x1: 122, z0: 131, z1: 150, portal: 12, top: 26, boomZ0: 118, boomZ1: 184 };
const KAWA_SHIP = { x0: 56, x1: 156, z0: 158, z1: 178, deck: 3.4, house: [138, 154, 160, 176, 16], hatches: [70, 88, 106, 124] };
// 運河をまたぐ配管橋（下をくぐれる）[x, 幅]
const KAWA_PIPE_BRIDGE = { x: -130, w: 6, z0: 146, z1: 190 };
// コンテナの山 [x, z]（2 列 × 1〜3 段。段数は決まった乱数）
const KAWA_STACKS = [];
for (const z of [78, 90, 102, 114]) for (const x of [116, 128, 140, 152, 164, 176]) KAWA_STACKS.push([x, z]);
for (const [x, z] of [[24, 200], [36, 200], [48, 200], [60, 200], [110, 200], [122, 200], [24, 212], [36, 212], [48, 212]]) KAWA_STACKS.push([x, z]);
// コンクリートの障害物（腰高）[x0, x1, z] と [x, z0, z1]
const KAWA_BARRIERS_X = [[-7, -1, -60], [1, 7, -10], [-7, 0, 96], [0, 7, 120], [-7, -2.6, 206], [-7, -2, 162], [2, 7, 174], [2.6, 7, 214], [-84, -76, 138], [120, 128, 62], [-120, -112, 62]];
const KAWA_BARRIERS_Z = [[-40, -124, -116], [60, 56, 64], [-150, 57, 65], [140, -122, -114], [-96, -124, -116], [96, -121, -113], [40, 134, 142], [-180, -8, 0]];
// 瓦礫の山 [x, z, 半径, 高さ, 破片の数]
const KAWA_RUBBLE = [[38, 44, 8, 2.2, 70], [76, -144, 6, 1.6, 40], [-142, 92, 5, 1.8, 40]];
// 乗り物 [x, z, 東西向きなら 1, 種類]。トラックは動かない遮蔽物、乗用車とバンは壊れる小物
const KAWA_VEHICLES = [[4.6, -150, 0, 'truck'], [-4.6, 100, 0, 'truck'], [40, 59, 1, 'truck'], [-60, 138, 1, 'truck'], [80, 138, 1, 'truck'], [-4.6, 196, 0, 'truck'],
  [22, -6, 0, 'car'], [26, -6, 0, 'car'], [30, -6, 0, 'van'], [34, -6, 0, 'car'], [38, -6, 0, 'car'], [-24, 74, 1, 'car'], [-36, 74, 1, 'van'], [90, 74, 1, 'car'], [-106, -118, 1, 'car'], [3.5, 8, 0, 'van'], [-3.5, -30, 0, 'car'], [150, 62, 1, 'van']];
// ---- 追加の遮蔽物（2026-12-24 ユーザー「遮蔽物を増やして」）。腰高 = 機体の腰〜胸が隠れる（越えられる）／全身 = 全身が隠れる
// 単体のコンテナ（全身に近い 2.6m）[x, z, 東西向きなら 1]
const KAWA_BOXES = [[-5.5, -90, 0], [5.5, -30, 0], [5.5, 80, 0], [-60, -122, 1], [60, -114, 1], [20, 66, 1], [-50, 58, 1], [20, 141, 1], [-100, 135, 1], [-18, 100, 0], [16, 110, 0], [-110, 110, 1], [-140, 118, 0], [-90, 147, 1], [60, 147, 1], [-20, 190, 1], [-95, 166, 1]];
// ドラム缶の山（腰高 1.9m）[x, z]
const KAWA_DRUMS = [[-18, -200], [18, -170], [-18, -145], [100, 66], [50, 134], [-14, 128], [14, 76], [-110, -10], [-124, 40], [130, -92], [-120, 126], [12, 232], [30, 147], [-30, 147], [-82, 56], [86, -8]];
// 縦置きの小さな槽（全身 5.5m。半径 1.6m）[x, z]
const KAWA_VESSELS = [[-40, -170], [40, -170], [-95, -140], [95, -140], [-80, -80], [-40, -92], [-82, -20], [20, -60], [82, -90], [16, 30], [84, 30], [-116, -62], [-150, -92], [120, -60], [112, -20], [80, 214]];
// 横置きのタンク（全身 4.2m。長さ 12m・幅 3.4m）[x, z, 東西向きなら 1]
const KAWA_BULLETS = [[-70, -12, 1], [-55, 24, 1], [30, -52, 1], [75, -70, 0], [-185, -70, 0], [165, -5, 1], [-116, 198, 1]];
// 地面を這う配管の束（腰高 2.0m・幅 2.4m）[x0, x1, z] と [x, z0, z1]
const KAWA_PIPEBANKS_X = [[-103, -85, -178], [85, 103, -178], [-88, -72, -34], [40, 56, -40], [104, 118, 48], [-170, -150, 30]];
const KAWA_PIPEBANKS_Z = [[-112, -96, -78], [108, -96, -78], [-10, 176, 190]];
// 防爆壁（全身 4m のコンクリートの壁）[x0, x1, z] と [x, z0, z1]
const KAWA_WALLS_X = [[-52, -40, 52], [36, 48, 72], [-150, -138, -110], [150, 162, 52]];
const KAWA_WALLS_Z = [[12, -36, -24], [-12, 0, 12], [-104, 60, 72], [104, 130, 142]];
// 運河に沈みかけた台船（甲板は水面のすぐ上。運河から上がる足場になる）
const KAWA_BARGE = { x0: -110, x1: -80, z0: 160, z1: 176, top: -0.4 };

// カタパルト射出 [射出点 x, z, 着地の目標 x, z]（道路の端から道路に沿って）
const KAWA_LAUNCH_POINTS = [[0, -240, 0, -178], [-214, -118, -150, -118], [214, -118, 150, -118], [-236, 62, -172, 62], [236, 62, 170, 62], [0, 240, 0, 198]];

const KAWA_STEEL = 0x6b7074, KAWA_SILVER = 0xb9bec2, KAWA_RED = 0xb8402e, KAWA_WHITE = 0xe6e4de, KAWA_CRANE_HEX = 0xc2512c;

// ---------------------------------------------------------------- 地形（1m 格子の高さ）
function kawaCanalHeight(x, z) {
  const C = KAWA_CANAL;
  if (z <= C.z0 || z >= C.z1 || (x > C.bridge[0] && x < C.bridge[1])) return 0;
  let h = -C.depth;
  for (const R of KAWA_RAMPS) {
    if (x < R[0] || x > R[1] || z < R[2] || z > R[3]) continue;
    h = Math.max(h, -C.depth * (R[4] === 'S' ? (R[3] - z) / (R[3] - R[2]) : (z - R[2]) / (R[3] - R[2])));
  }
  return h;
}
function buildKawasakiTerrain(half) {
  const n = half * 2, heights = new Float32Array(n * n), cellMats = new Uint8Array(n * n);
  for (let gz = 0; gz < n; gz++) for (let gx = 0; gx < n; gx++) {
    const x = gx - half + 0.5, z = gz - half + 0.5, id = gz * n + gx;
    let h = kawaCanalHeight(x, z), mat = h < -0.01 ? 0 : 1;
    for (const R of KAWA_RUBBLE) { const r = tokyoRubbleHeight(R, x, z); if (r > 0.12) { h += r; mat = 6; } }
    heights[id] = h; cellMats[id] = mat;
  }
  Object.assign(voxelTerrain, { enabled: true, cellSize: 1, gridCount: n, halfSpan: half, heights, cellMats, look: (x, z) => kawaCanalHeight(x, z) + tokyoLookRubble(KAWA_RUBBLE, x, z) });
}

// ---------------------------------------------------------------- 共通の道具
const kawaMisc = (k) => TOKYO_REGION.misc(TOKYO_MISC[k]);
// 立った円柱を、約 band m ごとの帯に分けて鋼板の模様を貼る。hexAt(帯の番号) で色
function kawaColumn(M, x, z, r, y0, y1, seg, band, hexAt, cap = 1) {
  const n = Math.max(1, Math.round((y1 - y0) / band));
  for (let i = 0; i < n; i++) M.cyl(x, y0 + (y1 - y0) * (i + 0.5) / n, z, r, (y1 - y0) / n, seg, hexAt(i), 'y', false, kawaMisc('PLATE'));
  if (cap) M.cyl(x, y1 - 0.05, z, r - 0.02, 0.1, seg, _tkC.setHex(hexAt(n - 1)).multiplyScalar(0.62).getHex(), 'y', 1);   // 上の面は少し暗く
}
// 円い物の当たり判定（箱 3 つで八角形に近づける）
function kawaRoundCollider(x, z, r, y0, y1, opts) {
  return [[0.92, 0.38], [0.38, 0.92], [0.7, 0.7]].map(([a, b]) => addTokyoCollider(x - r * a, x + r * a, y0, y1, z - r * b, z + r * b, opts));
}
// 原点まわりに作った形 src を、(x, z) へ置いて M に足す（rot = 上から見た回転。東西向きに作って、南北向きは 90 度）
function kawaMerge(M, src, x, z, rot = 0) {
  const cs = Math.cos(rot), sn = Math.sin(rot), base = M.pos.length / 3;
  for (let v = 0; v < src.pos.length; v += 3) { M.pos.push(x + src.pos[v] * cs + src.pos[v + 2] * sn, src.pos[v + 1], z - src.pos[v] * sn + src.pos[v + 2] * cs); M.nor.push(src.nor[v] * cs + src.nor[v + 2] * sn, src.nor[v + 1], -src.nor[v] * sn + src.nor[v + 2] * cs); }
  M.uv.push(...src.uv); M.col.push(...src.col); for (const k of src.idx) M.idx.push(k + base);
}
// 灯り（夕方と夜に光る点）と、その下の路面の明るい円
function kawaLamp(L, x, y, z, size = 0.9, pool = 0) { L.push([x, y, z, size, pool]); }

// ---------------------------------------------------------------- 地面・運河・道路の線
function buildKawasakiGround(mats) {
  const road = new TokyoMesher(), line = new TokyoMesher(), con = new TokyoMesher(), water = new TokyoMesher(), C = KAWA_CANAL, far = 900, sea = 262;
  const flat = (M, x0, x1, z0, z1, y, tile, hex) => M.quad([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0], [[x0, z1], [x1, z1], [x1, z0], [x0, z0]].map(([u, v]) => [u / tile, v / tile]), hex);
  flat(road, -far, far, -far, C.z0, 0, TOKYO_ROAD_TILE); flat(road, -far, far, C.z1, sea, 0, TOKYO_ROAD_TILE); flat(road, C.bridge[0], C.bridge[1], C.z0, C.z1, 0, TOKYO_ROAD_TILE);
  // 運河の底・岸の壁・橋の土手・斜路
  flat(con, -far, far, C.z0, C.z1, -C.depth, 1, 0x4d4a44);
  con.quad([[-far, -C.depth, C.z0], [far, -C.depth, C.z0], [far, 0, C.z0], [-far, 0, C.z0]], [0, 0, 1], null, TOKYO_CONCRETE, [0.55, 0.95]);
  con.quad([[far, -C.depth, C.z1], [-far, -C.depth, C.z1], [-far, 0, C.z1], [far, 0, C.z1]], [0, 0, -1], null, TOKYO_CONCRETE, [0.55, 0.95]);
  for (const [x, n] of [[C.bridge[0], -1], [C.bridge[1], 1]]) con.quad(n > 0 ? [[x, -C.depth, C.z1], [x, -C.depth, C.z0], [x, 0, C.z0], [x, 0, C.z1]] : [[x, -C.depth, C.z0], [x, -C.depth, C.z1], [x, 0, C.z1], [x, 0, C.z0]], [n, 0, 0], null, TOKYO_CONCRETE, [0.55, 0.95]);
  for (const [x0, x1, z0, z1, high] of KAWA_RAMPS) {
    const zt = high === 'N' ? z0 : z1, zb = high === 'N' ? z1 : z0, s = Math.hypot(C.depth, z1 - z0);
    con.quad(high === 'N' ? [[x0, -C.depth, zb], [x1, -C.depth, zb], [x1, 0, zt], [x0, 0, zt]] : [[x1, -C.depth, zb], [x0, -C.depth, zb], [x0, 0, zt], [x1, 0, zt]], [0, (z1 - z0) / s, (high === 'N' ? 1 : -1) * C.depth / s], null, 0x6f6c66);
    for (const [x, n] of [[x0, -1], [x1, 1]]) con.poly(n * (high === 'N' ? 1 : -1) > 0 ? [[x, -C.depth, zb], [x, -C.depth, zt], [x, 0, zt]] : [[x, -C.depth, zt], [x, -C.depth, zb], [x, 0, zt]], [n, 0, 0], TOKYO_CONCRETE_DARK);
  }
  // 海（南の外側）と運河の水面
  con.quad([[-far, -6, sea], [far, -6, sea], [far, 0, sea], [-far, 0, sea]], [0, 0, 1], null, TOKYO_CONCRETE_DARK);
  flat(water, -far, C.bridge[0], C.z0, C.z1, C.water, 1); flat(water, C.bridge[1], far, C.z0, C.z1, C.water, 1); flat(water, -far, far, sea, far, C.water, 1);
  // 道路の線（外側線と、破線の中央線）。運河の上は橋だけ
  const paint = (x0, x1, z0, z1) => { if (Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) < 250) flat(line, x0, x1, z0, z1, 0.02, 1, _tkC.setScalar(0.6 + 0.4 * cellHash(Math.round(x0 * 3), Math.round(z0 * 3), 74)).getHex()); };
  for (const [dir, c, w] of KAWA_ROADS) for (let s = -244; s < 244; s += 10) {
    const onWater = dir === 'NS' ? false : c > C.z0 - 6 && c < C.z1 + 6;
    if (onWater) continue;
    for (const e of [-w / 2, w / 2]) { if (dir === 'NS') paint(c + e - 0.075, c + e + 0.075, s, s + 10); else if (Math.abs(s + 5) > 12) paint(s, s + 10, c + e - 0.075, c + e + 0.075); }
    if (dir === 'NS') paint(c - 0.075, c + 0.075, s, s + 5); else if (Math.abs(s + 5) > 12) paint(s, s + 5, c - 0.075, c + 0.075);
  }
  // 橋の欄干（低い縁）と、岸壁の車止め
  for (const x of C.bridge) con.box(x - 0.3, x + 0.3, 0, 0.5, C.z0, C.z1, TOKYO_CONCRETE, TK_NB | TK_ENDZ);
  for (const z of [C.z0 - 0.5, C.z1 + 0.5]) for (const [a, b] of [[-240, C.bridge[0] - 0.3], [C.bridge[1] + 0.3, 240]]) con.box(a, b, 0, 0.3, z - 0.25, z + 0.25, 0xb8a23a, TK_NB | TK_ENDX);
  road.mesh(mats.road, false); line.mesh(mats.line, false); con.mesh(mats.C, false);
  const wm = water.mesh(mats.water, false); wm.receiveShadow = false; wm.renderOrder = 1;
}

// ---------------------------------------------------------------- 貯蔵タンク・防油堤・球形タンク
function buildKawasakiTanks(mats, L) {
  const hexes = [0xd9dcd8, 0xb9c9bd, 0x3a3632];
  KAWA_TANKS.forEach(([x, z, r, h, kind], i) => {
    const M = new TokyoMesher(), seg = 18, burnt = kind === 2, top = burnt ? h * 0.45 : h, hex = hexes[kind];
    if (burnt) {
      // 焼けて上が落ちた: 壁は高さがふぞろいで、中に落ちた屋根が見える
      for (let s = 0; s < seg; s++) {
        const a0 = s / seg * 6.2832, a1 = (s + 1) / seg * 6.2832, hh = h * (0.45 + 0.3 * tokyoRnd(i * 20 + s, 70)), p = (a, y) => [x + Math.cos(a) * r, y, z - Math.sin(a) * r], am = (a0 + a1) / 2;
        M.quad([p(a0, 0), p(a1, 0), p(a1, hh), p(a0, hh)], [Math.cos(am), 0, -Math.sin(am)], tokyoAtlasUV(...kawaMisc('PLATE')), hex, [0.9, 1.2]);
        M.quad([p(a1, top), p(a0, top), p(a0, hh), p(a1, hh)], [-Math.cos(am), 0, Math.sin(am)], null, 0x181614);
      }
      M.cyl(x, top - 0.1, z, r - 0.05, 0.2, seg, 0x1f1c1a, 'y', 1);
    } else {
      kawaColumn(M, x, z, r, 0, h, seg, 5, () => hex);
      M.cyl(x, h + 0.12, z, r + 0.18, 0.3, seg, _tkC.setHex(hex).multiplyScalar(0.72).getHex(), 'y', false);   // 上の縁
      // らせん階段（踏み板だけ）と、上の通気口
      for (let k = 0; k < 12; k++) { const a = i * 1.7 + k * 0.17, y = (k + 0.5) * h / 12; M.boxC(x + Math.cos(a) * (r + 0.6), y, z - Math.sin(a) * (r + 0.6), 1.1, 0.12, 1.6, KAWA_STEEL, [0, a, 0], null, null, TK_NB); }
      M.cyl(x, h + 0.5, z, 0.8, 1.0, 6, KAWA_STEEL, 'y', 1);
      kawaLamp(L, x + r * 0.72, h + 1.6, z + r * 0.72, 0.8); kawaLamp(L, x - r - 0.8, 3.2, z, 0.9, 5);
    }
    const mat = mats.B.clone();
    M.mesh(mat, false);
    addTokyoOccluder(kawaRoundCollider(x, z, r, 0, top), [mat]);
  });
  for (const [a, b, z] of KAWA_DIKES_X) kawaDike(mats, a, b, z - 0.3, z + 0.3);
  for (const [x, a, b] of KAWA_DIKES_Z) kawaDike(mats, x - 0.3, x + 0.3, a, b);
  // 球形タンク: 脚 8 本の上の球。下をくぐれる
  KAWA_SPHERES.forEach(([x, z], i) => {
    const M = new TokyoMesher(), r = 8, cy = 12;
    M.sphere(x, cy, z, r, 14, 8, 0xe2e4df, kawaMisc('PLATE'));
    for (let k = 0; k < 8; k++) { const a = k * 0.7854 + 0.39; M.cyl(x + Math.cos(a) * r * 0.82, cy / 2 - 0.4, z - Math.sin(a) * r * 0.82, 0.34, cy - 0.8, 5, KAWA_STEEL, 'y', false); }
    M.cyl(x, cy + r + 0.1, z, 2.4, 0.2, 8, KAWA_STEEL, 'y', 1); M.boxC(x + r + 0.5, cy, z, 0.5, 2 * r + 4, 0.9, KAWA_STEEL, [0, 0, 0.34], null, null, TK_NB);
    kawaLamp(L, x, cy + r + 1.4, z, 0.8); kawaLamp(L, x + 5, 3.4, z + 5, 0.8, 4);
    const mat = mats.B.clone();
    M.mesh(mat, false);
    addTokyoOccluder([addTokyoCollider(x - 6.4, x + 6.4, 5, cy + r, z - 6.4, z + 6.4, { passUnder: true })], [mat]);
  });
}
// 防油堤（腰高 1.9m のコンクリートの壁）
function kawaDike(mats, x0, x1, z0, z1) {
  const M = new TokyoMesher(), mat = mats.B.clone(), alongX = x1 - x0 > z1 - z0, n = Math.max(1, Math.round((alongX ? x1 - x0 : z1 - z0) / 4)), BR = kawaMisc('BARRIER');
  for (let i = 0; i < n; i++) {
    const a = i / n, b = (i + 1) / n;
    if (alongX) M.boxT(x0 + (x1 - x0) * a, x0 + (x1 - x0) * b, 0, 1.9, z0, z1, BR, 0xd8d4c8, kawaMisc('FLAT'), TK_NB | (i > 0 ? TK_NX : 0) | (i < n - 1 ? TK_PX : 0));
    else M.boxT(x0, x1, 0, 1.9, z0 + (z1 - z0) * a, z0 + (z1 - z0) * b, BR, 0xd8d4c8, kawaMisc('FLAT'), TK_NB | (i > 0 ? TK_NZ : 0) | (i < n - 1 ? TK_PZ : 0));
  }
  M.mesh(mat, false);
  addTokyoOccluder([addTokyoCollider(x0, x1, 0, 1.9, z0, z1, { waist: true, fx: 'CONCRETE' })], [mat]);
}

// ---------------------------------------------------------------- パイプラック（頭上の配管の橋。下をくぐれる）
function buildKawasakiRacks(mats, L) {
  const PIPE = [0xc9ccce, 0xc9ccce, 0xb9a23a, 0xc9ccce, 0x8a3a2c, 0xaeb6ba], Y0 = 5.6, Y1 = 8.2, W = 6;
  KAWA_RACKS.forEach(([dir, c, a, b], ri) => {
    const ew = dir === 'EW', gap = KAWA_RACK_GAP.rack === ri ? KAWA_RACK_GAP : null;
    for (let s0 = a; s0 < b - 0.5; s0 += 40) {
      const s1 = Math.min(b, s0 + 40);
      // 崩れた区間を除いた範囲ごとに 1 つ
      const spans = gap ? [[s0, Math.min(s1, gap.a)], [Math.max(s0, gap.b), s1]].filter(([p, q]) => q - p > 1) : [[s0, s1]];
      for (const [p, q] of spans) {
        const M = new TokyoMesher(), mat = mats.B.clone(), P = (s, o, y) => (ew ? [s, y, c + o] : [c + o, y, s]);
        const bar = (s0b, s1b, o0, o1, y0, y1, hex, skip = 0, region = null) => { const A = P(s0b, o0, y0), B = P(s1b, o1, y1); M.boxC((A[0] + B[0]) / 2, (y0 + y1) / 2, (A[2] + B[2]) / 2, Math.abs(B[0] - A[0]), y1 - y0, Math.abs(B[2] - A[2]), hex, null, region, null, skip); };
        // 柱と梁（8m ごと。中央の道をまたぐ所には柱を立てない）
        for (let s = Math.ceil(p / 8) * 8; s <= q + 0.01; s += 8) {
          const [fx, , fz] = P(s, 0, 0), onRoad = KAWA_ROADS.some(([d, rc, rw]) => (d === 'NS' ? ew && Math.abs(s - rc) < rw / 2 + 1 : !ew && Math.abs(s - rc) < rw / 2 + 1));
          if (!onRoad) for (const o of [-W / 2 + 0.2, W / 2 - 0.2]) bar(s - 0.2, s + 0.2, o - 0.2, o + 0.2, 0, Y1 - 0.4, KAWA_STEEL, TK_SIDE);
          for (const y of [Y0 - 0.3, Y1 - 1.1]) bar(s - 0.15, s + 0.15, -W / 2, W / 2, y, y + 0.3, KAWA_STEEL, ew ? TK_ENDZ : TK_ENDX);
          if (!onRoad && Math.round(s / 8) % 2 === 0) kawaLamp(L, fx, Y0 - 0.7, fz, 0.8, 5.5);
        }
        // 配管の束（上下 2 段。模様 1 枚に配管 4 本）と、色つきの太い配管 2 本
        for (const [y, hex] of [[Y0, 0xd8dadb], [Y1 - 0.8, 0xc8cbcd]]) {
          const n = Math.max(1, Math.round((q - p) / 4));
          for (let i = 0; i < n; i++) { const u0 = p + (q - p) * i / n, u1 = p + (q - p) * (i + 1) / n, A = P(u0, -W / 2 + 0.5, y + 0.45), B = P(u1, W / 2 - 0.5, y + 0.45);
            M.quad(ew ? [[A[0], A[1], B[2]], [B[0], A[1], B[2]], [B[0], A[1], A[2]], [A[0], A[1], A[2]]] : [[A[0], A[1], B[2]], [B[0], A[1], B[2]], [B[0], A[1], A[2]], [A[0], A[1], A[2]]], [0, 1, 0], ew ? tokyoAtlasUV(...kawaMisc('PIPES')) : tokyoAtlasUV(...kawaMisc('PIPES')).map((_, k, uv) => uv[[3, 0, 1, 2][k]]), hex); }
          bar(p, q, -W / 2 + 0.5, W / 2 - 0.5, y, y + 0.45, 0x4a4d50, TK_PY | (ew ? TK_ENDX : TK_ENDZ));
        }
        if (ew) for (const [o, k] of [[-W / 2 + 0.9, 2], [W / 2 - 1.0, 4]]) { const A = P((p + q) / 2, o, Y1 + 0.05); M.cyl(A[0], A[1], A[2], 0.42, q - p, 6, PIPE[(k + ri) % 6], 'x', false); }
        const m = M.mesh(mat, false);
        // 南北向きの太い配管は、立てた円柱を寝かせて置き直す
        if (!ew) kawaLayPipesNS(m, c, p, q, W, Y1, PIPE, ri);
        const x0 = ew ? p : c - W / 2, x1 = ew ? q : c + W / 2, z0 = ew ? c - W / 2 : p, z1 = ew ? c + W / 2 : q;
        addTokyoOccluder([addTokyoCollider(x0, x1, Y0, Y1, z0, z1, { passUnder: true })], [mat]);
      }
    }
  });
  // 崩れ落ちた区間: 斜めに落ちた配管と梁（見た目だけ。足元は瓦礫の山）
  { const G = KAWA_RACK_GAP, [, c] = KAWA_RACKS[G.rack], M = new TokyoMesher();
    for (let i = 0; i < 5; i++) M.cyl((G.a + G.b) / 2 + (i - 2) * 0.6, 2.6 - i * 0.2, c - 2 + i, 0.36, G.b - G.a - 3 - i * 2, 6, PIPE[i], 'x', true);
    for (const s of [G.a + 6, G.b - 8]) M.boxC(s, 1.4, c, 0.4, 0.4, 6.4, KAWA_STEEL, [0.5, 0.3, 0.2]);
    const m = M.mesh(mats.paint.clone(), false); m.rotation.z = -0.13; m.position.y = 3.2; m.position.x = -0.4; }
}
// 南北向きのパイプラックの太い配管（cyl は x か y の向きしか作れないので、別の網で作って z 向きに回す）
function kawaLayPipesNS(parent, c, p, q, W, Y1, PIPE, ri) {
  const M = new TokyoMesher();
  for (const [o, k] of [[-W / 2 + 0.9, 2], [W / 2 - 1.0, 4]]) M.cyl(0, Y1 + 0.05, -(c + o), 0.42, q - p, 6, PIPE[(k + ri) % 6], 'x', false);
  const m = M.mesh(parent.material, false);
  m.rotation.y = -Math.PI / 2; m.position.z = (p + q) / 2;
}

// ---------------------------------------------------------------- 蒸留塔・建屋・熱交換器
function buildKawasakiPlant(mats, L) {
  KAWA_TOWERS.forEach(([x, z, r, h0], i) => {
    const M = new TokyoMesher(), mat = mats.B.clone();
    const snap = KAWA_TOWER_SNAP[i], H = h0; let h = h0;
    if (snap) {
      // 途中で折れた塔: 残った下の部分（縁はぎざぎざ・中は黒い）と、折れて横へ垂れた上の部分
      h = Math.round(H * snap[0]);
      kawaColumn(M, x, z, r, 0, h, 12, Math.max(2, Math.round(6 * snap[0])), () => KAWA_SILVER);
      M.cyl(x, 0.6, z, r + 0.5, 1.2, 12, TOKYO_CONCRETE, 'y', 1);
      for (let q = 0; q < 12; q++) { const a0 = q / 12 * 6.2832, a1 = (q + 1) / 12 * 6.2832, am = (a0 + a1) / 2, pt = (a, y) => [x + Math.cos(a) * r, y, z - Math.sin(a) * r], ha = h + tokyoRnd(i * 30 + q, 71) * 2.4, hb = h + tokyoRnd(i * 30 + q + 1, 71) * 2.4;
        M.quad([pt(a0, h), pt(a1, h), pt(a1, hb), pt(a0, ha)], [Math.cos(am), 0, -Math.sin(am)], tokyoAtlasUV(...kawaMisc('PLATE')), 0x8a8780); M.quad([pt(a1, h), pt(a0, h), pt(a0, ha), pt(a1, hb)], [-Math.cos(am), 0, Math.sin(am)], null, 0x1a1816); }
      M.cyl(x, h - 0.3, z, r - 0.08, 0.2, 12, 0x141312, 'y', 1);
      for (let y = 8; y < h - 2; y += 9) { M.cyl(x, y, z, r + 1.3, 0.14, 10, 0x3f4346, 'y', true); M.cyl(x, y + 0.6, z, r + 1.3, 1.1, 10, 0xb9a23a, 'y', false, kawaMisc('RAIL')); }
      const one = new TokyoMesher(), len = Math.min(H - h, 16);
      one.cyl(r + len / 2 - 0.6, h + r * 0.55, 0, r, len, 12, 0x9a9790, 'x', true, kawaMisc('PLATE'));
      one.cyl(r + len * 0.55, h + r * 0.55, 0, r + 1.3, 0.14, 10, 0x3f4346, 'x', true);
      one.boxC(r + len - 0.2, h - 1.4, 0, 0.3, 4.2, 0.7, KAWA_STEEL, [0, 0, 0.5], null, null, TK_NB);
      kawaMerge(M, one, x, z, THREE.MathUtils.degToRad(snap[1]));
    } else {
      kawaColumn(M, x, z, r, 0, h, 12, 6, () => KAWA_SILVER);
      M.cyl(x, 0.6, z, r + 0.5, 1.2, 12, TOKYO_CONCRETE, 'y', 1);                                   // 基礎
      for (let y = 8; y < h - 2; y += 9) {                                                        // 点検の足場（格子の床と手すり）
        M.cyl(x, y, z, r + 1.3, 0.14, 10, 0x3f4346, 'y', true); M.cyl(x, y + 0.6, z, r + 1.3, 1.1, 10, 0xb9a23a, 'y', false, kawaMisc('RAIL'));
        kawaLamp(L, x + (r + 1.1) * Math.cos(i + y), y + 1.6, z + (r + 1.1) * Math.sin(i + y), 0.75);
      }
      M.boxC(x + r + 0.25, h / 2, z, 0.3, h, 0.7, KAWA_STEEL, null, null, null, TK_NB | TK_NX);       // はしごの囲い
      M.cyl(x, h + 1.2, z, 0.5, 2.4, 6, KAWA_SILVER, 'y', 1); M.cyl(x + 1.4, h + 2.1, z, 0.45, 2.8, 6, KAWA_SILVER, 'x', true);   // 塔頂の配管
      kawaLamp(L, x, h + 3, z, 1.0);
    }
    M.mesh(mat, false);
    addTokyoOccluder([addTokyoCollider(x - r, x + r, 0, h, z - r, z + r)], [mat]);
  });
  KAWA_UNITS.forEach(([x0, X1, z0, z1, h, kind], i) => {
    const half = i === KAWA_UNIT_HALF, x1 = half ? (x0 + X1) / 2 : X1, torn = kind === 'shed' || kind === 'warehouse';
    const M = new TokyoMesher(), mat = mats.B.clone(), parts = [addTokyoCollider(x0, x1, 0, h, z0, z1)], w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, lot = { x0, x1, z0, z1, id: 900 + i };
    const siding = (hex, band) => tokyoFaces(lot).forEach(([ax, az, bx, bz, n]) => {
      const len = Math.hypot(bx - ax, bz - az), bays = Math.max(1, Math.round(len / 5));
      for (let b = 0; b < bays; b++) { const p = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t], t0 = b / bays, t1 = (b + 1) / bays;
        // 破れた外壁: 上のほうがはがれ落ち、ぎざぎざの縁の奥に暗い中が見える
        if (torn && tokyoRnd(i * 50 + b, 80 + Math.round(n[0] * 2 + n[2])) < 0.45) {
          const q = (t, y) => { const v = p(t, y); return [v[0] - n[0] * 0.6, y, v[2] - n[2] * 0.6]; }, base = h * (0.25 + 0.4 * tokyoRnd(i * 50 + b, 84));
          M.quad([q(t0, 1.1), q(t1, 1.1), q(t1, h), q(t0, h)], n, null, 0x141516, 0.7);
          for (let k = 0; k < 3; k++) { const u0 = t0 + (t1 - t0) * k / 3, u1 = t0 + (t1 - t0) * (k + 1) / 3, ha = Math.min(h, base + (tokyoRnd(i * 50 + b * 4 + k, 85) - 0.5) * h * 0.3), hb = Math.min(h, base + (tokyoRnd(i * 50 + b * 4 + k + 1, 85) - 0.5) * h * 0.3);
            M.quad([p(u0, 0), p(u1, 0), p(u1, hb), p(u0, ha)], n, tokyoAtlasUV(...kawaMisc(band)), hex, [0.72, 0.9]); }
          continue;
        }
        M.quad([p(t0, 0), p(t1, 0), p(t1, h), p(t0, h)], n, tokyoAtlasUV(...kawaMisc(band)), hex, [0.72, 1]); }
    });
    if (kind === 'control') {
      // 計器室: 窓の少ないコンクリートの 2 階建て
      tokyoFaces(lot).forEach(([ax, az, bx, bz, n], s) => { addTokyoShopfront(M, [ax, az, bx, bz, n], 800 + i * 4 + s, 0xc7c9c6); addTokyoFacade(M, ax, az, bx, bz, 1, 2, n, 2, 0xc7c9c6, 800 + i * 4 + s, [0.9, 1]); });
      addTokyoRoof(M, lot, h);
    } else if (kind === 'furnace') {
      // 加熱炉: 鋼板の箱と 2 本の排気筒
      siding(0x8d8a84, 'PLATE');
      M.quad([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], tokyoAtlasUV(...kawaMisc('ROOF')), 0x6e6c68);
      for (const o of [-0.25, 0.25]) { const sh = o > 0 ? 6 : 16; kawaColumn(M, cx + w * o, cz, 1.4, h, h + sh, 8, o > 0 ? 2 : 6, () => 0x7d7a74); parts.push(addTokyoCollider(cx + w * o - 1.4, cx + w * o + 1.4, h, h + sh, cz - 1.4, cz + 1.4)); if (o > 0) M.cyl(cx + w * o, h + sh - 0.2, cz, 1.3, 0.2, 8, 0x141312, 'y', 1); else kawaLamp(L, cx + w * o, h + 16.8, cz, 0.8); }   // 片方の排気筒は折れている
      M.boxT(x0 - 0.4, x1 + 0.4, 3.2, 3.5, z0 - 1.2, z1 + 1.2, kawaMisc('GRATE'), 0x9a9d9f);                                           // まわりの足場
    } else if (kind === 'cooling') {
      // 冷却塔: 板張りの箱の上に送風機の筒
      siding(0xa39c8c, 'CONTAINER');
      M.quad([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], tokyoAtlasUV(...kawaMisc('ROOF')), 0x77756f);
      for (const o of [-0.28, 0.28]) { M.cyl(cx + w * o, h + 1.4, cz, Math.min(w, d) * 0.2, 2.8, 12, 0xb4b6b2, 'y', false, kawaMisc('PLATE')); M.cyl(cx + w * o, h + 2.2, cz, Math.min(w, d) * 0.19, 0.1, 12, 0x2c2e30, 'y', 1); }
    } else {
      // 波板の建屋・倉庫: 平らな屋根に明かり取りの箱が 2 本
      const hex = [0xb8c4cc, 0xcfc8b4, 0x9fb0a6][i % 3];
      siding(hex, 'CONTAINER');
      tokyoFaces(lot).forEach(([ax, az, bx, bz, n], s) => {   // 下の帯（コンクリートの腰壁）と、搬入口のシャッター
        const len = Math.hypot(bx - ax, bz - az), p = (t, y, o = 0.03) => [ax + (bx - ax) * t + n[0] * o, y, az + (bz - az) * t + n[2] * o];
        M.quad([p(0, 0), p(1, 0), p(1, 1.1), p(0, 1.1)], n, null, 0x8d8a84, 0.8);
        if (len > 30) for (const t of [0.25, 0.75]) { const a = t - 3 / len, b = t + 3 / len; M.quad([p(a, 0, 0.06), p(b, 0, 0.06), p(b, 5, 0.06), p(a, 5, 0.06)], n, tokyoAtlasUV(...TOKYO_REGION.shop(s % 2 ? 0 : 2)), 0xffffff, [0.8, 1]); kawaLamp(L, ...p(t, 5.8, 0.5), 0.8, 5); }
      });
      const nx = Math.max(1, Math.round(w / 6)), nz = Math.max(1, Math.round(d / 6)), uv = tokyoAtlasUV(...kawaMisc('ROOF'));
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) M.quad([[x0 + w * a / nx, h, z0 + d * (b + 1) / nz], [x0 + w * (a + 1) / nx, h, z0 + d * (b + 1) / nz], [x0 + w * (a + 1) / nx, h, z0 + d * b / nz], [x0 + w * a / nx, h, z0 + d * b / nz]], [0, 1, 0], uv, tokyoRnd(i * 40 + a * 7 + b, 88) < 0.3 ? 0x3d3a37 : 0x86888a);
      for (const o of [0.3, 0.7]) {   // 明かり取り（上に乗れる）
        const a = w > d ? [x0 + 3, x1 - 3, cz - d / 2 + d * o - 1.5, cz - d / 2 + d * o + 1.5] : [cx - w / 2 + w * o - 1.5, cx - w / 2 + w * o + 1.5, z0 + 3, z1 - 3];
        M.boxT(a[0], a[1], h, h + 1.6, a[2], a[3], kawaMisc('LAMP'), 0xffffff, kawaMisc('ROOF'), TK_NB);
        parts.push(addTokyoCollider(a[0], a[1], h, h + 1.6, a[2], a[3]));
      }
    }
    if (half) {
      // 東の半分が崩れ落ちた: 低い割れ残りの壁・斜めに落ちた屋根・瓦礫。当たり判定は 2 段の低い箱（上に乗れる）
      const xm = (x1 + X1) / 2, uvW = tokyoAtlasUV(...kawaMisc('CONTAINER')), uvR = tokyoAtlasUV(...kawaMisc('ROOF')), hex = [0xb8c4cc, 0xcfc8b4, 0x9fb0a6][i % 3], R = (k) => tokyoRnd(i * 90 + k, 89);
      const both = (pts, n, uv, c, sh) => { M.quad(pts, n, uv, c, sh); M.quad([pts[1], pts[0], pts[3], pts[2]], [-n[0], -n[1], -n[2]], null, 0x2a2826); };
      M.quad([[x1, 0, z0], [x1, 0, z1], [x1, h, z1], [x1, h, z0]], [1, 0, 0], null, 0x121314, 0.7);                                   // 残った半分の切り口（暗い中）
      const wallRun = (ax, az, bx, bz, n, k0) => { const len = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(len / 3));
        for (let k = 0; k < m; k++) { const pp = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t], ha = 0.8 + R(k0 + k) * 3.6, hb = 0.8 + R(k0 + k + 1) * 3.6; both([pp(k / m, 0), pp((k + 1) / m, 0), pp((k + 1) / m, hb), pp(k / m, ha)], n, uvW, hex, 0.85); } };
      wallRun(x1, z1, X1, z1, [0, 0, 1], 0); wallRun(X1, z0, x1, z0, [0, 0, -1], 20); wallRun(X1, z1, X1, z0, [1, 0, 0], 40);
      const nzs = Math.max(2, Math.round(d / 6));
      for (let b = 0; b < nzs; b++) {   // 屋根は帯ごとに落ち方が違う（残った半分の側が高い）
        const za = z0 + d * b / nzs + 0.15, zb = z0 + d * (b + 1) / nzs - 0.15, ya = h - 1.2 - R(60 + b) * 3, yb = 2.4 + R(70 + b) * 1.6, xe = X1 - 1 - R(80 + b) * 5, nrm = [0.25, 0.97, 0];
        if (R(90 + b) < 0.2) continue;
        both([[x1 + 0.3, ya, zb], [xe, yb, zb], [xe, yb, za], [x1 + 0.3, ya, za]], nrm, uvR, R(95 + b) < 0.4 ? 0x3d3a37 : 0x86888a, 0.9);
      }
      for (let k = 0; k < 26; k++) M.boxC(x1 + 1 + R(100 + k) * (X1 - x1 - 2), 0.3 + R(130 + k) * 1.8, z0 + 1 + R(160 + k) * (d - 2), 0.8 + R(190 + k) * 2.4, 0.3 + R(220 + k) * 0.7, 0.8 + R(250 + k) * 2.0, k % 3 ? TOKYO_CONCRETE_DARK : KAWA_STEEL, [R(280 + k) * 0.7, R(310 + k) * 3, R(340 + k) * 0.7], null, null, TK_NB);
      parts.push(addTokyoCollider(x1, xm, 0, 5.5, z0, z1), addTokyoCollider(xm, X1, 0, 3, z0, z1));
    }
    M.mesh(mat, false);
    addTokyoOccluder(parts, [mat]);
    tokyoFacadeMats.push(mat);
  });
  // 熱交換器（腰高の遮蔽物）: まとめて 1 つの網
  { const M = new TokyoMesher(), mat = mats.B.clone(), parts = [];
    KAWA_EXCHANGERS.forEach(([x, z, ew], i) => {
      const hx = ew ? 4 : 1.2, hz = ew ? 1.2 : 4, one = new TokyoMesher();
      for (const y of [0.95, 2.05]) one.cyl(0, y + 0.2, 0, 0.55 + (y < 1 ? 0.35 : 0.3), 7.4, 8, i % 3 ? KAWA_SILVER : 0xb9a23a, 'x', true, kawaMisc('PLATE'));
      for (const s of [-2.6, 2.6]) one.boxC(s, 0.5, 0, 0.5, 1.0, 1.9, TOKYO_CONCRETE, null, null, null, TK_NB);
      kawaMerge(M, one, x, z, ew ? 0 : Math.PI / 2);   // 東西向きはそのまま、南北向きは 90 度回して足す
      parts.push(addTokyoCollider(x - hx, x + hx, 0, 2.1, z - hz, z + hz, { waist: true }));
    });
    M.mesh(mat, false);
    for (const q of parts) addTokyoOccluder([q], [mat]);
  }
}

// ---------------------------------------------------------------- 煙突・フレアスタック
function buildKawasakiStacks(mats, L, flames) {
  // 立っている煙突（赤白の帯。航空障害灯）
  { const [x, z, r, h] = KAWA_CHIMNEY, M = new TokyoMesher(), mat = mats.B.clone(), red = [4, 840, 2, 100];
    kawaColumn(M, x, z, r, 0, h, 14, 9.5, (i) => (i % 2 ? KAWA_WHITE : KAWA_RED));
    M.cyl(x, h - 0.2, z, r - 0.5, 0.2, 14, 0x141312, 'y', 1);
    for (const y of [h * 0.5, h - 1]) { M.cyl(x, y, z, r + 0.9, 0.12, 12, 0x3f4346, 'y', true); for (let k = 0; k < 4; k++) M.boxC(x + Math.cos(k * 1.571 + 0.6) * (r + 0.3), y + 0.7, z + Math.sin(k * 1.571 + 0.6) * (r + 0.3), 0.5, 0.5, 0.5, 0xffffff, null, red); }
    M.mesh(mat, false);
    addTokyoOccluder(kawaRoundCollider(x, z, r, 0, h), [mat]);
    tokyoFacadeMats.push(mat);
  }
  // 倒れた煙突（根元の残りと、東へ倒れた胴 2 つ。上に乗れる）
  { const F = KAWA_FALLEN, M = new TokyoMesher(), mat = mats.B.clone(), parts = [], [sx, sz, sh] = F.stump;
    kawaColumn(M, sx, sz, 3.5, 0, sh, 12, 4.5, (i) => (i % 2 ? KAWA_WHITE : KAWA_RED), false);
    M.cyl(sx, sh - 1.2, sz, 3.0, 0.2, 12, 0x141312, 'y', 1);
    parts.push(...kawaRoundCollider(sx, sz, 3.5, 0, sh));
    F.pieces.forEach(([a, b], p) => {
      const n = Math.max(1, Math.round((b - a) / 8.5));
      for (let i = 0; i < n; i++) M.cyl(a + (b - a) * (i + 0.5) / n, F.r - 0.25, F.z, F.r, (b - a) / n, 12, (i + p) % 2 ? KAWA_WHITE : KAWA_RED, 'x', i === 0 ? -1 : i === n - 1 ? 1 : false, kawaMisc('PLATE'));
      for (const e of [a + 0.3, b - 0.3]) M.cyl(e, F.r - 0.25, F.z, F.r - 0.5, 0.1, 12, 0x141312, 'x', true);
      parts.push(addTokyoCollider(a, b, 0, F.r * 2 - 0.5, F.z - F.r * 0.62, F.z + F.r * 0.62), addTokyoCollider(a, b, 0, F.r * 1.2, F.z - F.r * 0.95, F.z + F.r * 0.95));
    });
    M.mesh(mat, false);
    addTokyoOccluder(parts, [mat]);
  }
  // フレアスタック（鉄塔と中央の管。先で炎が燃えている）
  { const [x, z, h] = KAWA_FLARE, M = new TokyoMesher(), mat = mats.paint.clone();
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const a = new THREE.Vector3(x + sx * 4.5, 0, z + sz * 4.5), b = new THREE.Vector3(x + sx * 1.1, h - 4, z + sz * 1.1), v = b.clone().sub(a), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize()), e = new THREE.Euler().setFromQuaternion(q);
      M.boxC((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, 0.3, v.length(), 0.3, KAWA_CRANE_HEX, [e.x, e.y, e.z], null, null, TK_SIDE);
    }
    for (let y = 8; y < h - 4; y += 10) { const k = 4.5 - 3.4 * y / (h - 4); for (const [bx, bz, bw, bd] of [[0, -k, k * 2, 0.2], [0, k, k * 2, 0.2], [-k, 0, 0.2, k * 2], [k, 0, 0.2, k * 2]]) M.boxC(x + bx, y, z + bz, bw, 0.2, bd, KAWA_CRANE_HEX, null, null, null, bw > bd ? TK_ENDX : TK_ENDZ); if (y % 20 === 8) kawaLamp(L, x + k, y + 0.6, z + k, 0.7); }
    M.cyl(x, h / 2, z, 0.5, h, 6, 0x8a8d90, 'y', false); M.cyl(x, h + 0.6, z, 0.9, 1.2, 8, 0x3a3836, 'y', false);
    M.mesh(mat, false);
    addTokyoOccluder([addTokyoCollider(x - 1, x + 1, 0, h, z - 1, z + 1)], [mat]);
    flames.push([x, h + 1, z, 7]);
  }
}

// ---------------------------------------------------------------- 岸壁: クレーン・貨物船・配管橋・コンテナ
function buildKawasakiQuay(mats, L) {
  // クレーン（脚 4 本が道をまたぐ門形。桁は陸から運河の上まで）
  { const K = KAWA_CRANE, M = new TokyoMesher(), mat = mats.paint.clone(), parts = [], cx = (K.x0 + K.x1) / 2, H = KAWA_CRANE_HEX;
    for (const x of [K.x0, K.x1]) for (const z of [K.z0, K.z1]) { M.box(x - 0.8, x + 0.8, 0, K.top, z - 0.8, z + 0.8, H, TK_NB | TK_PY); M.box(x - 1.3, x + 1.3, 0, 0.9, z - 1.8, z + 1.8, 0x3a3d40, TK_NB); parts.push(addTokyoCollider(x - 0.8, x + 0.8, 0, K.top, z - 0.8, z + 0.8)); }
    for (const z of [K.z0, K.z1]) for (const y of [K.portal, K.top - 1.6]) M.box(K.x0 + 0.8, K.x1 - 0.8, y, y + 1.6, z - 0.6, z + 0.6, H, TK_ENDX);              // 門の梁
    for (const x of [K.x0, K.x1]) { M.box(x - 0.6, x + 0.6, K.portal, K.portal + 1.4, K.z0 + 0.8, K.z1 - 0.8, H, TK_ENDZ); M.box(x - 0.6, x + 0.6, K.top - 1.6, K.top, K.z0 + 0.8, K.z1 - 0.8, H, TK_ENDZ); }
    M.box(cx - 3, cx + 3, K.top, K.top + 3.2, K.boomZ0, K.boomZ1, H);                                                                                    // 桁
    M.box(cx - 6, cx + 6, K.top + 3.2, K.top + 8.4, K.boomZ0 + 2, K.boomZ0 + 16, 0xd8d6cf, TK_NB);                                                        // 機械室
    for (const s of [-1, 1]) { M.boxC(cx + s * 2.6, K.top + 12, K.z1 - 6, 0.6, 18.5, 0.6, H, [0.28, 0, 0], null, null, TK_SIDE); M.boxC(cx + s * 2.6, K.top + 12, K.z1 + 6, 0.6, 18.5, 0.6, H, [-0.28, 0, 0], null, null, TK_SIDE);
      M.boxC(cx + s * 2.6, K.top + 12.4, (K.z1 + K.boomZ1) / 2 + 3, 0.2, 0.2, 37, 0x3a3d40, [0.47, 0, 0], null, null, TK_ENDZ); M.boxC(cx + s * 2.6, K.top + 12.6, (K.z1 + K.boomZ0) / 2 - 3, 0.2, 0.2, 35, 0x3a3d40, [-0.49, 0, 0], null, null, TK_ENDZ); }
    M.box(cx - 2.4, cx + 2.4, K.top - 2.6, K.top, 166, 171, 0x4a4d50);                                                                                    // 吊り具を下げた台車
    for (const s of [-1, 1]) for (const e of [-1, 1]) M.boxC(cx + s * 1.8, K.top - 9, 168.5 + e * 1.8, 0.08, 13, 0.08, 0x2a2c2e, null, null, null, TK_SIDE);
    M.box(cx - 3.1, cx + 3.1, K.top - 16.2, K.top - 15.6, 167.2, 169.8, 0xb9a23a);
    for (const [y, z] of [[K.top + 21, K.z1], [K.top + 3.6, K.boomZ1 - 1], [K.top + 3.6, K.boomZ0 + 1], [K.portal - 0.6, K.z0], [K.portal - 0.6, K.z1]]) kawaLamp(L, cx, y, z, 1.0, y < 20 ? 7 : 0);
    M.mesh(mat, false);
    parts.push(addTokyoCollider(cx - 3, cx + 3, K.top, K.top + 3.2, K.boomZ0, K.boomZ1, { passUnder: true }));
    addTokyoOccluder(parts, [mat]);
  }
  // 貨物船（船首は西。甲板に乗れる）
  { const S = KAWA_SHIP, C = KAWA_CANAL, M = new TokyoMesher(), mat = mats.B.clone(), parts = [], zc = (S.z0 + S.z1) / 2, HULL = 0x2a3440, [hx0, hx1, hz0, hz1, hh] = S.house;
    for (const [n, z] of [[-1, S.z0], [1, S.z1]]) for (let i = 0; i < 10; i++) { const a = S.x0 + (S.x1 - S.x0) * i / 10, b = S.x0 + (S.x1 - S.x0) * (i + 1) / 10; M.quad(n > 0 ? [[a, -C.depth, z], [b, -C.depth, z], [b, S.deck, z], [a, S.deck, z]] : [[b, -C.depth, z], [a, -C.depth, z], [a, S.deck, z], [b, S.deck, z]], [0, 0, n], tokyoAtlasUV(...kawaMisc('PLATE')), HULL, [0.7, 1]); }
    M.quad([[S.x1, -C.depth, S.z1], [S.x1, -C.depth, S.z0], [S.x1, S.deck, S.z0], [S.x1, S.deck, S.z1]], [1, 0, 0], tokyoAtlasUV(...kawaMisc('PLATE')), HULL);
    for (const [n, z] of [[-1, S.z0], [1, S.z1]]) { const p = [[S.x0, -C.depth, z], [S.x0 - 7, -C.depth, zc], [S.x0 - 7, S.deck + 0.8, zc], [S.x0, S.deck, z]]; M.quad(n > 0 ? [p[1], p[0], p[3], p[2]] : p, [-0.82, 0, n * 0.57], tokyoAtlasUV(...kawaMisc('PLATE')), HULL); }
    M.poly([[S.x0, S.deck, S.z1], [S.x0, S.deck, S.z0], [S.x0 - 7, S.deck + 0.8, zc]], [0, 1, 0], 0x6b4a3a);
    M.quad([[S.x0, S.deck, S.z1], [S.x1, S.deck, S.z1], [S.x1, S.deck, S.z0], [S.x0, S.deck, S.z0]], [0, 1, 0], null, 0x6b4a3a);
    for (const z of [S.z0 + 0.15, S.z1 - 0.15]) M.box(S.x0, S.x1, S.deck, S.deck + 0.9, z - 0.15, z + 0.15, HULL, TK_NB | TK_ENDX);
    for (const x of S.hatches) { M.boxT(x - 7, x + 7, S.deck, S.deck + 1.4, zc - 7, zc + 7, kawaMisc('PLATE'), 0x76806f, null, TK_NB); parts.push(addTokyoCollider(x - 7, x + 7, S.deck, S.deck + 1.4, zc - 7, zc + 7)); }
    // 船橋（白い箱に窓の帯）と煙突
    tokyoFaces({ x0: hx0, x1: hx1, z0: hz0, z1: hz1 }).forEach(([ax, az, bx, bz, n], s) => {
      const p = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t];
      M.quad([p(0, S.deck), p(1, S.deck), p(1, hh), p(0, hh)], n, null, 0xe4e2dc, [0.85, 1]);
      for (const y of [S.deck + 4, S.deck + 8]) { const q = (t) => { const a = p(t, y); return [a[0] + n[0] * 0.05, a[1], a[2] + n[2] * 0.05]; }, r = (t) => { const a = q(t); return [a[0], a[1] + 1.6, a[2]]; }; M.quad([q(0.06), q(0.94), r(0.94), r(0.06)], n, tokyoAtlasUV(TOKYO_FACADE_ORIGIN[1][0] + 4, TOKYO_FACADE_ORIGIN[1][1] + 64 * (s % 3) + 14, 248, 30)); }
    });
    M.quad([[hx0, hh, hz1], [hx1, hh, hz1], [hx1, hh, hz0], [hx0, hh, hz0]], [0, 1, 0], tokyoAtlasUV(...kawaMisc('ROOF')), 0x8a8c8a);
    M.cyl((hx0 + hx1) / 2 + 2, hh + 2.5, zc, 2.0, 5, 10, 0x8a2f24, 'y', 1, kawaMisc('PLATE'));
    kawaLamp(L, hx0 - 0.6, hh - 1, zc, 1.0, 0); kawaLamp(L, S.x0 + 2, S.deck + 5, zc, 0.9, 0); M.boxC(S.x0 + 2, S.deck + 2.5, zc, 0.25, 5, 0.25, KAWA_STEEL, null, null, null, TK_SIDE);
    M.mesh(mat, false);
    parts.push(addTokyoCollider(S.x0, S.x1, -C.depth, S.deck, S.z0, S.z1), addTokyoCollider(hx0, hx1, S.deck, hh, hz0, hz1));
    addTokyoOccluder(parts, [mat]);
    tokyoFacadeMats.push(mat);
  }
  // 運河をまたぐ配管橋（下をくぐれる）
  { const B = KAWA_PIPE_BRIDGE, M = new TokyoMesher(), mat = mats.B.clone(), x0 = B.x - B.w / 2, x1 = B.x + B.w / 2;
    for (const z of [B.z0 + 1, B.z1 - 1]) for (const x of [x0 + 0.4, x1 - 0.4]) M.box(x - 0.4, x + 0.4, 0, 6.2, z - 0.4, z + 0.4, KAWA_STEEL, TK_NB | TK_PY);
    for (const x of [x0 + 0.2, x1 - 0.2]) { M.box(x - 0.2, x + 0.2, 5.0, 5.4, B.z0, B.z1, KAWA_STEEL); M.box(x - 0.15, x + 0.15, 6.4, 6.6, B.z0, B.z1, KAWA_STEEL); }
    const n = Math.round((B.z1 - B.z0) / 4), uv = tokyoAtlasUV(...kawaMisc('PIPES'));
    for (let i = 0; i < n; i++) { const a = B.z0 + (B.z1 - B.z0) * i / n, b = B.z0 + (B.z1 - B.z0) * (i + 1) / n; M.quad([[x0 + 0.5, 5.85, b], [x1 - 0.5, 5.85, b], [x1 - 0.5, 5.85, a], [x0 + 0.5, 5.85, a]], [0, 1, 0], uv, 0xd8dadb);
      if (i % 2 === 0) for (const x of [x0 + 0.2, x1 - 0.2]) M.boxC(x, 5.9, (a + b) / 2 + 2, 0.12, 0.12, 4.3, KAWA_STEEL, [0.24, 0, 0], null, null, TK_ENDZ); }
    M.box(x0 + 0.5, x1 - 0.5, 5.4, 5.85, B.z0, B.z1, 0x4a4d50, TK_PY);
    kawaLamp(L, B.x, 4.6, B.z0 + 2, 0.8, 5); kawaLamp(L, B.x, 4.6, B.z1 - 2, 0.8, 5);
    M.mesh(mat, false);
    addTokyoOccluder([addTokyoCollider(x0, x1, 5, 6.6, B.z0, B.z1, { passUnder: true })], [mat]);
  }
  // コンテナの山（2 列。1〜3 段。近いもの 6 山ずつで 1 つの網）
  { const HEX = [0x9a4a36, 0x3d6788, 0x71824f, 0xa39b8c, 0x8a7a3a, 0x5c4a6a], reg = kawaMisc('CONTAINER');
    for (let g = 0; g < KAWA_STACKS.length; g += 6) {
      const M = new TokyoMesher(), mat = mats.B.clone(), parts = [];
      KAWA_STACKS.slice(g, g + 6).forEach(([x, z], k) => {
        const id = g + k, n = 1 + Math.floor(tokyoRnd(id, 75) * 3);
        for (let lv = 0; lv < n; lv++) for (const s of [-1, 1]) {
          if (lv === n - 1 && n > 1 && s > 0 && tokyoRnd(id, 76) < 0.4) continue;   // いちばん上は片側だけのことがある
          const cx = x + s * 1.25, hex = HEX[Math.floor(tokyoRnd(id * 7 + lv * 2 + s, 77) * 6)];
          for (let q = 0; q < 3; q++) M.boxT(cx - 1.2, cx + 1.2, lv * 2.6, lv * 2.6 + 2.6, z - 3.05 + q * 2.033, z - 3.05 + (q + 1) * 2.033, reg, hex, null, (lv ? TK_NY : TK_NB) | (q > 0 ? TK_NZ : 0) | (q < 2 ? TK_PZ : 0));
        }
        const top = tokyoRnd(id, 76) < 0.4 && n > 1 ? n - 1 : n;
        parts.push(addTokyoCollider(x - 2.45, x + 2.45, 0, top * 2.6, z - 3.05, z + 3.05));
        if (top < n) parts.push(addTokyoCollider(x - 2.45, x - 0.05, top * 2.6, n * 2.6, z - 3.05, z + 3.05));
      });
      M.mesh(mat, false);
      for (const q of parts) addTokyoOccluder([q], [mat]);
    }
  }
}

// ---------------------------------------------------------------- 追加の遮蔽物（コンテナ・ドラム缶・小さな槽・横置きタンク・配管の束・防爆壁・台船）
function buildKawasakiCover(mats, L) {
  // 単体のコンテナ（1 つずつ別の網。カメラをさえぎると半透明になる）
  KAWA_BOXES.forEach(([x, z, ew], i) => {
    const M = new TokyoMesher(), one = new TokyoMesher(), mat = mats.B.clone(), hex = [0x9a4a36, 0x3d6788, 0x71824f, 0xa39b8c, 0x8a7a3a][i % 5];
    for (let q = 0; q < 3; q++) one.boxT(-3.05 + q * 2.033, -3.05 + (q + 1) * 2.033, 0, 2.6, -1.2, 1.2, kawaMisc('CONTAINER'), hex, null, TK_NB | (q > 0 ? TK_NX : 0) | (q < 2 ? TK_PX : 0));
    kawaMerge(M, one, x, z, ew ? 0 : Math.PI / 2);
    const m = M.mesh(mat, false), on = kawaCanalHeight(x, z) < 0 ? KAWA_BARGE.top : 0;
    m.position.y = on;
    addTokyoOccluder([addTokyoCollider(x - (ew ? 3.05 : 1.2), x + (ew ? 3.05 : 1.2), on, on + 2.6, z - (ew ? 1.2 : 3.05), z + (ew ? 1.2 : 3.05))], [mat]);
  });
  // ドラム缶の山（2 段。腰高）: まとめて 1 つの網
  { const M = new TokyoMesher(), DR = [0x2f5f8a, 0x9a3a2e, 0xb9a23a, 0x6f7478];
    KAWA_DRUMS.forEach(([x, z], i) => {
      M.box(x - 1.25, x + 1.25, 0, 0.14, z - 1.25, z + 1.25, 0x7a6248, TK_NB);
      for (let lv = 0; lv < 2; lv++) for (const [a, b] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) { if (lv && tokyoRnd(i * 9 + a * 3 + b, 84) < 0.25) continue; M.cyl(x + a, 0.14 + lv * 0.92 + 0.45, z + b, 0.56, 0.9, 6, DR[Math.floor(tokyoRnd(i * 8 + lv * 4 + a + b * 2, 85) * 4)], 'y', lv ? 1 : false); }
      addTokyoCollider(x - 1.2, x + 1.2, 0, 1.95, z - 1.2, z + 1.2, { waist: true });
    });
    M.mesh(mats.paint.clone(), false);
  }
  // 縦置きの小さな槽（全身）
  KAWA_VESSELS.forEach(([x, z], i) => {
    const M = new TokyoMesher(), mat = mats.B.clone(), r = 1.6, h = 5.5;
    M.cyl(x, 0.35, z, r + 0.25, 0.7, 10, TOKYO_CONCRETE, 'y', 1);
    kawaColumn(M, x, z, r, 0.7, h, 10, 2.6, () => (i % 4 === 0 ? 0xb9c9bd : KAWA_SILVER));
    M.cyl(x, h + 0.35, z, 0.45, 0.7, 6, KAWA_STEEL, 'y', 1); M.cyl(x, 3.4, z, r + 0.06, 0.3, 10, 0xb9a23a, 'y', false);
    M.boxC(x + r + 0.2, h / 2, z, 0.25, h, 0.6, KAWA_STEEL, null, null, null, TK_NB | TK_NX);
    if (i % 3 === 0) kawaLamp(L, x, h + 1.2, z, 0.7);
    M.mesh(mat, false);
    addTokyoOccluder([addTokyoCollider(x - r, x + r, 0, h, z - r, z + r)], [mat]);
  });
  // 横置きのタンク（全身。受け台の上）
  KAWA_BULLETS.forEach(([x, z, ew], i) => {
    const M = new TokyoMesher(), one = new TokyoMesher(), mat = mats.B.clone(), n = 4;
    for (let k = 0; k < n; k++) one.cyl(-6 + 12 * (k + 0.5) / n, 2.5, 0, 1.7, 12 / n, 10, k === 1 && i % 2 ? 0xb9a23a : 0xdcdedb, 'x', k === 0 ? -1 : k === n - 1 ? 1 : false, kawaMisc('PLATE'));
    for (const sx of [-3.6, 3.6]) one.boxC(sx, 0.75, 0, 0.8, 1.5, 3.0, TOKYO_CONCRETE, null, null, null, TK_NB);
    one.boxC(0, 4.3, 0, 0.5, 0.3, 0.5, KAWA_STEEL, null, null, null, TK_NB); one.boxC(0, 4.25, 0, 8, 0.08, 0.9, 0x3f4346);
    kawaMerge(M, one, x, z, ew ? 0 : Math.PI / 2);
    M.mesh(mat, false);
    addTokyoOccluder([addTokyoCollider(x - (ew ? 6 : 1.7), x + (ew ? 6 : 1.7), 0, 4.2, z - (ew ? 1.7 : 6), z + (ew ? 1.7 : 6))], [mat]);
  });
  // 地面を這う配管の束（腰高）: まとめて 1 つの網
  { const M = new TokyoMesher(), add = (x0, x1, z0, z1) => {
      const alongX = x1 - x0 > z1 - z0, len = alongX ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(len / 4)), one = new TokyoMesher(), uv = tokyoAtlasUV(...kawaMisc('PIPES'));
      for (let i = 0; i < n; i++) { const a = -len / 2 + len * i / n, b = -len / 2 + len * (i + 1) / n;
        one.quad([[a, 2.0, 1.1], [b, 2.0, 1.1], [b, 2.0, -1.1], [a, 2.0, -1.1]], [0, 1, 0], uv, 0xd8dadb);
        one.quad([[a, 0.5, 1.2], [b, 0.5, 1.2], [b, 2.0, 1.2], [a, 2.0, 1.2]], [0, 0, 1], uv, 0xc4c7c9, [0.75, 1]); one.quad([[b, 0.5, -1.2], [a, 0.5, -1.2], [a, 2.0, -1.2], [b, 2.0, -1.2]], [0, 0, -1], uv, 0xc4c7c9, [0.75, 1]); }
      for (let q = -len / 2 + 1; q < len / 2; q += 4) one.boxC(q, 0.5, 0, 0.5, 1.0, 2.7, TOKYO_CONCRETE, null, null, null, TK_NB);
      one.boxC(0, 1.25, 0, len, 1.5, 2.3, 0x3c3e40, null, null, null, TK_NB | TK_PY | TK_PZ | TK_NZ);
      kawaMerge(M, one, (x0 + x1) / 2, (z0 + z1) / 2, alongX ? 0 : Math.PI / 2);
      addTokyoCollider(x0, x1, 0, 2.0, z0, z1, { waist: true });
    };
    for (const [a, b, z] of KAWA_PIPEBANKS_X) add(a, b, z - 1.2, z + 1.2);
    for (const [x, a, b] of KAWA_PIPEBANKS_Z) add(x - 1.2, x + 1.2, a, b);
    M.mesh(mats.B.clone(), false);
  }
  // 防爆壁（全身 4m）
  { const add = (x0, x1, z0, z1) => {
      const M = new TokyoMesher(), mat = mats.B.clone(), alongX = x1 - x0 > z1 - z0, n = Math.max(1, Math.round((alongX ? x1 - x0 : z1 - z0) / 3)), BR = kawaMisc('BARRIER');
      for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n;
        if (alongX) M.boxT(x0 + (x1 - x0) * a, x0 + (x1 - x0) * b, 0, 4, z0, z1, BR, 0xcfcbbf, kawaMisc('FLAT'), TK_NB | (i > 0 ? TK_NX : 0) | (i < n - 1 ? TK_PX : 0));
        else M.boxT(x0, x1, 0, 4, z0 + (z1 - z0) * a, z0 + (z1 - z0) * b, BR, 0xcfcbbf, kawaMisc('FLAT'), TK_NB | (i > 0 ? TK_NZ : 0) | (i < n - 1 ? TK_PZ : 0)); }
      if (alongX) for (const x of [x0 + 0.6, x1 - 0.6]) M.boxC(x, 1.6, (z0 + z1) / 2, 0.5, 3.2, 2.4, TOKYO_CONCRETE_DARK, null, null, null, TK_NB); else for (const z of [z0 + 0.6, z1 - 0.6]) M.boxC((x0 + x1) / 2, 1.6, z, 2.4, 3.2, 0.5, TOKYO_CONCRETE_DARK, null, null, null, TK_NB);   // 控え壁
      M.mesh(mat, false);
      addTokyoOccluder([addTokyoCollider(x0, x1, 0, 4, z0, z1, { fx: 'CONCRETE' })], [mat]);
    };
    for (const [a, b, z] of KAWA_WALLS_X) add(a, b, z - 0.4, z + 0.4);
    for (const [x, a, b] of KAWA_WALLS_Z) add(x - 0.4, x + 0.4, a, b);
  }
  // 台船
  { const G = KAWA_BARGE, C = KAWA_CANAL, M = new TokyoMesher(), mat = mats.B.clone();
    M.boxT(G.x0, G.x1, -C.depth, G.top, G.z0, G.z1, kawaMisc('PLATE'), 0x5a4636, kawaMisc('GRATE'), TK_NB);
    for (const z of [G.z0 + 0.2, G.z1 - 0.2]) M.box(G.x0, G.x1, G.top, G.top + 0.35, z - 0.2, z + 0.2, 0x3f3a34, TK_NB);
    M.mesh(mat, false);
    addTokyoOccluder([addTokyoCollider(G.x0, G.x1, -C.depth, G.top, G.z0, G.z1)], [mat]);
  }
}

// ---------------------------------------------------------------- 乗り物・障害物・灯り・炎
function buildKawasakiProps(mats, L, flames) {
  KAWA_VEHICLES.filter((v) => v[3] === 'truck').forEach(([x, z, r], i) => {
    const one = new TokyoMesher(), [w, l, h] = TOKYO_VEHICLE_SIZE.truck;
    addTokyoVehicleShape(one, 'truck', [0x5b6a78, 0x8a8f72, 0x7c5a4a][i % 3]);
    const mat = mats.paint.clone(), m = one.mesh(mat, false);
    m.position.set(x, 0, z); m.rotation.y = r ? Math.PI / 2 : 0;
    const hx = (r ? l : w) / 2, hz = (r ? w : l) / 2;
    addTokyoOccluder([addTokyoCollider(x - hx, x + hx, 0, h, z - hz, z + hz)], [mat]);
  });
  for (const kind of ['car', 'van']) {
    const M = new TokyoMesher();
    addTokyoVehicleShape(M, kind, 0xffffff);
    const list = KAWA_VEHICLES.filter((v) => v[3] === kind);
    addAreaProps(kind, list.map(([x, z, r], i) => ({ x, y: 0, z, yaw: (r ? Math.PI / 2 : 0) + (tokyoRnd(i, 30) - 0.5) * 0.5, r: 1.5 })), M, mats.paintInst, TOKYO_CAR_COLORS);
  }
  for (const [a, b, z] of KAWA_BARRIERS_X) addTokyoBarrier(mats, a, b, z - 0.4, z + 0.4);
  for (const [x, a, b] of KAWA_BARRIERS_Z) addTokyoBarrier(mats, x - 0.4, x + 0.4, a, b);
  // 道路の照明（柱と灯り。当たり判定なし）
  { const P = new TokyoMesher();
    for (const [dir, c, w] of KAWA_ROADS) for (let s = -220; s <= 220; s += 44) {
      const o = c + w / 2 + 1.2, x = dir === 'NS' ? o : s, z = dir === 'NS' ? s : o;
      if (Math.hypot(x, z) > 238 || kawaCanalHeight(x, z) < 0 || obstacles.some((ob) => Math.abs(x - ob.x) < ob.halfW + 1 && Math.abs(z - ob.z) < ob.halfD + 1 && ob.baseY < 1)) continue;
      P.cyl(x, 4.5, z, 0.11, 9, 5, 0x5a6064, 'y', false);
      if (dir === 'NS') P.boxC(x - 1.1, 8.95, z, 2.2, 0.1, 0.1, 0x5a6064, null, null, null, TK_ENDX); else P.boxC(x, 8.95, z - 1.1, 0.1, 0.1, 2.2, 0x5a6064, null, null, null, TK_ENDZ);
      kawaLamp(L, dir === 'NS' ? x - 2.2 : x, 8.8, dir === 'NS' ? z : z - 2.2, 0.9, 8);
    }
    P.mesh(mats.paint.clone(), false);
  }
  // 灯り: 十字に組んだ光の板（どこから見ても点に見える）と、路面の明るい円。夕方と夜だけ出す
  { const G = new TokyoMesher([0.5, 0.5]), uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const [x, y, z, s, pool] of L) {
      G.quad([[x - s, y - s, z], [x + s, y - s, z], [x + s, y + s, z], [x - s, y + s, z]], [0, 0, 1], uv);
      G.quad([[x, y - s, z - s], [x, y - s, z + s], [x, y + s, z + s], [x, y + s, z - s]], [1, 0, 0], uv);
      if (pool && kawaCanalHeight(x, z) === 0) G.quad([[x - pool, 0.04, z + pool], [x + pool, 0.04, z + pool], [x + pool, 0.04, z - pool], [x - pool, 0.04, z - pool]], [0, 1, 0], uv);
    }
    const g = G.mesh(mats.glow, false); g.receiveShadow = false; g.renderOrder = 2; g.visible = getCityWeather().windowLight > 0.01; tokyoLook.glowMeshes.push(g);
  }
  // フレアスタックの炎（いつも燃えている。光の板を十字に 2 組）
  { const F = new TokyoMesher([0.5, 0.5]), uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const [x, y, z, s] of flames) for (const [k, hh] of [[1, 1.7], [0.55, 1.1]]) {
      const w = s * k, h = s * hh;
      F.quad([[x - w, y - h * 0.25, z], [x + w, y - h * 0.25, z], [x + w, y + h, z], [x - w, y + h, z]], [0, 0, 1], uv);
      F.quad([[x, y - h * 0.25, z - w], [x, y - h * 0.25, z + w], [x, y + h, z + w], [x, y + h, z - w]], [1, 0, 0], uv);
    }
    const m = F.mesh(new THREE.MeshBasicMaterial({ map: mats.glow.map, color: 0xff8a2c, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }), false);
    m.receiveShadow = false; m.renderOrder = 2;
  }
}

// ---------------------------------------------------------------- 動けない外側（見た目だけ）: 遠くのタンク・建屋・煙突
function buildKawasakiOutskirts(mats) {
  const M = new TokyoMesher(), red = [4, 840, 2, 100];
  for (let gx = -9; gx <= 9; gx++) for (let gz = -9; gz <= 4; gz++) {
    const id = (gx + 20) * 53 + gz + 20, x = gx * 58 + (tokyoRnd(id, 78) - 0.5) * 20, z = gz * 58 + (tokyoRnd(id, 79) - 0.5) * 20, d = Math.hypot(x, z), k = tokyoRnd(id, 80);
    if (d < 290 || d > 560 || (z > KAWA_CANAL.z0 - 22 && z < KAWA_CANAL.z1 + 22) || z > 236 || Math.abs(x) < 16 || Math.abs(z + 118) < 16 || Math.abs(z - 62) < 16) continue;
    if (k < 0.42) { const r = 10 + tokyoRnd(id, 81) * 9, h = 9 + tokyoRnd(id, 82) * 9; M.cyl(x, h / 2, z, r, h, 10, [0xd9dcd8, 0xb9c9bd, 0xc9c4b4][id % 3], 'y', 1, kawaMisc('PLATE')); }
    else if (k < 0.72) { const w = 14 + tokyoRnd(id, 81) * 16, e = 10 + tokyoRnd(id, 82) * 12, h = 8 + tokyoRnd(id, 83) * 8; M.boxT(x - w, x + w, 0, h, z - e, z + e, kawaMisc('CONTAINER'), [0xb8c4cc, 0xcfc8b4, 0x9fb0a6][id % 3], kawaMisc('ROOF'), TK_NB); }
    else if (k < 0.86) { const h = 60 + tokyoRnd(id, 81) * 60, n = Math.round(h / 12); for (let i = 0; i < n; i++) M.cyl(x, h * (i + 0.5) / n, z, 3.2, h / n, 6, i % 2 ? KAWA_WHITE : KAWA_RED, 'y', false); M.boxC(x, h + 0.5, z, 1.6, 1.6, 1.6, 0xffffff, null, red); }
    else { const h = 30 + tokyoRnd(id, 81) * 20; M.cyl(x, h / 2, z, 2.4, h, 6, KAWA_SILVER, 'y', 1, kawaMisc('PLATE')); M.boxC(x, h + 0.4, z, 1.2, 1.2, 1.2, 0xffffff, null, kawaMisc('LAMP')); }
  }
  const m = mats.far.clone(); m.userData.noBake = true; M.mesh(m, false);
  return m;
}

// ---------------------------------------------------------------- 組み立て
function buildKawasakiArena() {
  const cfg = BATTLE_AREAS.KAWASAKI;
  ARENA_HALF = cfg.halfSize;
  ARENA_CIRCLE = true;
  tokyoFxMat = 'METAL';
  tokyoFlatBase = true;   // 歩道の無い平らな地面
  clearAreaProps();
  buildKawasakiTerrain(cfg.halfSize);

  const mats = createTokyoMaterials(), lamps = [], flames = [];   // 02f-tokyo-look.js（模様・材質は東京と共通）
  // 水面: 暗く、空がよく映る
  mats.water = new THREE.MeshStandardMaterial({ color: 0x16232a, roughness: 0.12, metalness: 0.75, envMap: mats.paint.envMap, envMapIntensity: 1.0, transparent: true, opacity: 0.86, depthWrite: false });

  buildKawasakiGround(mats);
  buildTokyoRubble(mats, KAWA_RUBBLE);
  tokyoFacadeMats = [buildKawasakiOutskirts(mats)];
  buildKawasakiTanks(mats, lamps);
  buildKawasakiRacks(mats, lamps);
  buildKawasakiPlant(mats, lamps);
  buildKawasakiStacks(mats, lamps, flames);
  buildKawasakiQuay(mats, lamps);
  buildKawasakiCover(mats, lamps);
  buildKawasakiProps(mats, lamps, flames);
  // 影と隅の暗がりを焼き込み、材質に反映する（仕組みは東京と同じ）
  bakeTokyoShadows();
  patchTokyoBakeIn(arenaGroup);
  applyTokyoWallShade(arenaGroup);
  setRealtimeShadowRange(REALTIME_SHADOW_RANGE_TOKYO);
  addCityNightSky();
  addArenaBoundaryField(cfg.halfSize);
}
