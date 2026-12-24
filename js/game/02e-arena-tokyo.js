// ============================================================================
// 02e-arena-tokyo.js
// 東京・繁華街の雑居ビル街（半壊。試作）
//  - 機体 3.33m（実寸）が基準。1階 = 3m、1スパン = 約3m。x = 東、z = 南
//  - ビルの高さは「連続ジャンプの回数」で決める: 1回 3.8m・2回 約7m・3回 約10m・ゲージ全部で約20m → 2階建て(6m)=2回、3階建て(9m)=3回 … 7階建て(21m)が上限
//  - 街区（TOKYO_BLOCKS_X × TOKYO_BLOCKS_Z）を間口 10〜15m ほど の敷地に割り、決まった乱数で階数・外壁・看板を決める（毎回同じ街になる）
//  - ビルは 1 棟 1 回の描画。外壁・店先・看板の模様は 1 枚の画像（createTokyoAtlas）にまとめ、材質だけ棟ごとに複製する（カメラとの間に入ったら半透明にするため）
//  - 動けない部分は obstacles（箱）、瓦礫の山と陥没の坂は voxelTerrain.heights（1m の格子の高さ）で表す。見た目もその高さから作る
//  - 下をくぐれる障害物は passUnder: true
//  - 乗用車・街灯は壊れる小物（見た目だけ。当たり判定なし・同期なし。updateAreaProps）
// 主な定義: TOKYO_BLOCKS_X, TOKYO_LOT_RULES, TOKYO_LAUNCH_POINTS, TOKYO_RAMPS, TokyoMesher, getTokyoLots, buildTokyoCityArena, resetAreaProps, updateAreaProps
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---------------------------------------------------------------- 配置（m）
// 道幅（ビルの面から面まで）: 大通り x=0 が 64、横の大通り z=-70・90 が 48、中通り x=±124・z=-170・180 が 36、路地 x=±69・z=10 が 14〜16
const TOKYO_FLOOR = 3;
const TOKYO_BLOCKS_X = [[-240, -204], [-190, -142], [-106, -76], [-62, -32], [32, 62], [76, 106], [142, 190], [204, 240]];
const TOKYO_BLOCKS_Z = [[-240, -188], [-152, -94], [-46, 2], [18, 66], [114, 162], [198, 240]];
// 歩道（街区から車道の側へ広げた範囲。高さ 0.2m）
const TOKYO_WALK_X = [[-246, -204], [-190, -138], [-110, -76], [-62, -25], [25, 62], [76, 110], [138, 190], [204, 246]];
const TOKYO_WALK_Z = [[-246, -184], [-156, -88], [-52, 2], [18, 72], [108, 158], [202, 246]];
// 階数の割合（合計 1）。0 = 空き地・駐車場、1 = 平屋の店（登り口になる）
const TOKYO_LOT_RULES = { floors: [[0, 0.08], [1, 0.10], [2, 0.24], [3, 0.25], [4, 0.17], [5, 0.10], [6, 0.04], [7, 0.02]], minFront: 10.5, maxFront: 15 };
// 決めておく敷地 [その敷地に入る点 x, z, 階数, 'broken' = 道路側が崩れている / 'none' = 建てない]
const TOKYO_LOT_FIXED = [[40, -20, 0, 'none'], [80, 36, 0, 'none'], [80, 45, 0, 'none'], [40, -27, 0, 'none'], [55, 36, 5], [55, 45, 5], [-40, 50, 5, 'broken'], [40, 55, 4], [-40, -100, 4, 'broken'], [40, -140, 5, 'broken'], [-150, 30, 4, 'broken'], [150, 120, 5, 'broken'], [-40, 150, 3], [40, 150, 4, 'broken'], [-90, -30, 4, 'broken'], [90, -110, 5, 'broken']];
// 倒れたビル: 根元の位置・傾き(度)・幅(x)・奥行き(z)・長さ(もとの高さ)
const TOKYO_TOPPLED = [
  { x: 31, y: 4.2, z: -22, deg: 84, w: 9, d: 14, len: 21, cell: 1, tint: 0xc9b79c },    // 大通りへ横倒し。上に乗れる（高さ約9〜11m）
  { x: 79, y: -2, z: 40, deg: 35, w: 10, d: 13, len: 21, cell: 0, tint: 0xb9bfc4 }      // 路地をまたいで隣のビルに寄りかかる。下をくぐれる
];
// 陥没した大通り（地下鉄の跡）と、崩れた路面の坂。坂は [x0, x1, z0, z1, 高い側]（高い側の端が 0m、反対の端が底）
const TOKYO_HOLE = { x0: -18, x1: 18, z0: 118, z1: 156, depth: 6 };
const TOKYO_RAMPS = [[-16, 3, 138, 156, 'S'], [-3, 16, 118, 136, 'N'], [9, 18, 140, 151, 'E'], [-18, -9, 122, 133, 'W']];
// 瓦礫の山 [x, z, 半径, 高さ, 破片の数]
const TOKYO_RUBBLE = [[30, -22, 13, 4.2, 170], [10, -19, 8, 1.6, 70], [-27, 48, 12, 3.4, 150], [-27, -103, 12, 3.2, 140], [28, -138, 11, 3.0, 120], [-138, 30, 11, 2.8, 110], [138, 122, 11, 2.8, 110],
  [76, 40, 9, 2.6, 90], [28, 146, 9, 2.4, 80], [-108, -28, 9, 2.4, 80], [108, -112, 9, 2.4, 80]];
// コンクリートの障害物（高さ 1.8m。腰高の遮蔽物）[x0, x1, z]・[x, z0, z1]
const TOKYO_BARRIERS_X = [[-14, -2, -44], [8, 17, 30], [-19, -10, 14], [-6, 6, 58], [6, 18, -108], [-16, -4, -134], [-12, 0, 104], [6, 18, 176], [-118, -109, -60], [116, 128, 60], [-130, -121, 130], [118, 130, -140]];
const TOKYO_BARRIERS_Z = [[56, -82, -71], [-60, 80, 91], [-90, -78, -68], [92, 84, 95], [170, -80, -70], [-172, 88, 98], [69, -30, -23], [-69, 40, 47]];
// 登り口になるコンテナ（高さ 2.6m） [x, z, 向き(0=南北 1=東西)]
const TOKYO_CONTAINERS = [[21, 20, 0], [-22, -20, 0], [22, 62, 1], [-21, 84, 0], [20, -84, 1], [-60, 100, 1], [66, -58, 1], [-112, 52, 0], [113, 34, 0], [112, -28, 0], [-134, -110, 0], [70, 130, 0], [-69, -120, 0], [22, 190, 0], [-22, 206, 0]];
// 乗り物 [x, z, 向き(0=南北 1=東西), 種類]。bus・truck は動かない遮蔽物、car・van は壊れる小物
const TOKYO_VEHICLES = [
  [-12, 34, 0, 'bus'], [-94, -78, 1, 'bus'], [12, 100, 1, 'bus'], [13, -60, 0, 'truck'], [-44, 82, 1, 'truck'], [96, -62, 1, 'truck'], [128, 100, 0, 'bus'], [-12, -160, 0, 'truck'], [120, -178, 1, 'bus'], [-128, 176, 1, 'truck'],
  [12, 6, 0, 'car'], [-6, -8, 0, 'car'], [19, 44, 0, 'van'], [-19, -52, 0, 'car'], [5, 46, 0, 'car'], [12, 76, 0, 'car'], [-19, 66, 0, 'van'], [-5, 22, 0, 'car'], [19, 2, 0, 'car'],
  [-12, -92, 0, 'car'], [12, -122, 0, 'car'], [-19, -176, 0, 'van'], [-60, -64, 1, 'car'], [48, -76, 1, 'car'], [72, -84, 1, 'van'], [60, 82, 1, 'car'], [-34, 98, 1, 'car'], [-128, 10, 0, 'car'], [-119, 78, 0, 'car'],
  [-119, -24, 0, 'car'], [129, 56, 0, 'van'], [119, -8, 0, 'car'], [-12, 186, 0, 'car'], [12, 210, 0, 'car'], [5, 172, 0, 'car'], [150, 84, 1, 'car'], [-160, -76, 1, 'car'], [170, -62, 1, 'van'], [124, 150, 0, 'car'], [-124, 130, 0, 'car'], [60, -176, 1, 'car'], [-70, -164, 1, 'car'], [60, 176, 1, 'car']
];
// カタパルト射出の位置と着地の目標 [x, z, 目標x, 目標z]（道路の端から道路に沿って）
const TOKYO_LAUNCH_POINTS = [[0, -240, 0, -178], [-232, -70, -170, -70], [232, -70, 170, -70], [-224, 90, -162, 90], [224, 90, 162, 90],
  [-124, -208, -124, -146], [124, -208, 124, -146], [-124, 208, -124, 146], [124, 208, 124, 146]];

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
// 1 枚にまとめた模様（1024px。発光は 512px）。左上・右上・左下 = 外壁 3 種（8スパン × 8階。1枠 64px）、右下 = 店先 16種・縦看板 8種・横看板 4種・無地の白
//   色は棟ごとの頂点の色を掛ける（外壁は白っぽく描いておく）
const TOKYO_SIGN_V = ['居酒屋', 'カラオケ', '喫茶', '麻雀', '酒場', '歯科', '質', '薬局'];
const TOKYO_SIGN_H = ['ラーメン', '大衆食堂', '中古レコード', '時計修理'];
const TOKYO_SIGN_COLORS = [['#8e1f1c', '#f3ead6'], ['#1d3f74', '#f4f0df'], ['#e4d9bd', '#4a2a18'], ['#1f5a3c', '#f4efd9'], ['#d8a21e', '#24180d'], ['#e9ece9', '#1b5a8a'], ['#23262b', '#e8c04a'], ['#e6e1d2', '#a3261f']];
function createTokyoAtlas(lit) {
  const S = lit ? 512 : 1024, k = S / 1024, P = 64;
  return tokyoCanvasTexture(S, (c) => {
    c.scale(k, k);
    c.fillStyle = lit ? 'rgb(0,0,0)' : 'rgb(255,255,255)'; c.fillRect(0, 0, 1024, 1024);
    const box = (x, y, w, h, f) => { c.fillStyle = f; c.fillRect(x, y, w, h); };
    const pane = (x, y, w, h, id, blind) => {
      const r = (n) => tokyoRnd(id, n), broken = r(1) < 0.2;
      if (lit) { if (!broken && r(3) < 0.12) box(x, y, w, h, r(4) < 0.7 ? 'rgb(255,200,128)' : 'rgb(196,220,232)'); return; }
      const j = Math.round((r(2) - 0.5) * 18);
      box(x - 2, y - 2, w + 4, h + 4, 'rgb(92,90,86)');
      box(x, y, w, h, broken ? 'rgb(12,12,13)' : `rgb(${58 + j},${68 + j},${74 + j})`);
      if (broken) { c.fillStyle = 'rgb(120,130,134)'; c.beginPath(); c.moveTo(x, y + h); c.lineTo(x + w * (0.3 + r(5) * 0.5), y + h); c.lineTo(x, y + h * r(6) * 0.7); c.fill(); }
      else { box(x, y, w, 2, 'rgba(0,0,0,0.4)'); if (blind && r(7) < 0.5) box(x, y, w, h * (0.2 + r(8) * 0.6), 'rgba(205,198,180,0.55)'); }
      box(x + w / 2 - 1, y, 2, h, 'rgb(104,104,102)');
    };
    for (let cell = 0; cell < 3; cell++) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const X = (cell % 2) * 512 + x * P, Y = (cell >> 1) * 512 + y * P, id = cell * 100 + y * 8 + x + 400;
      if (!lit) {
        const j = Math.round((tokyoRnd(id, 9) - 0.5) * 12);
        box(X, Y, P, P, `rgb(${214 + j},${212 + j},${206 + j})`);
        if (cell === 0) { c.fillStyle = 'rgba(0,0,0,0.10)'; for (let t = 0; t < 8; t++) { c.fillRect(X, Y + t * 8, P, 1); c.fillRect(X + ((t * 16) % P), Y + (t % 2) * 8, 1, P); } }   // タイル
        if (tokyoRnd(id, 10) < 0.45) { const g = c.createLinearGradient(0, Y + 46, 0, Y + P); g.addColorStop(0, 'rgba(48,38,28,0.42)'); g.addColorStop(1, 'rgba(48,38,28,0)'); c.fillStyle = g; c.fillRect(X + tokyoRnd(id, 11) * 44, Y + 46, 6 + tokyoRnd(id, 12) * 14, 18); }   // 雨だれ
        box(X, Y + 61, P, 3, 'rgba(0,0,0,0.20)');
      }
      if (cell === 0) pane(X + 12, Y + 14, 40, 32, id, true);
      else if (cell === 1) { pane(X + 4, Y + 12, 56, 34, id, true); }
      else { if (x % 2 === 0) pane(X + 8, Y + 16, 30, 30, id, true); else pane(X + 20, Y + 8, 36, 46, id, false); }
      if (!lit && cell !== 1 && tokyoRnd(id, 13) < 0.3) { box(X + 44, Y + 48, 14, 11, 'rgb(196,196,190)'); box(X + 46, Y + 50, 8, 7, 'rgb(96,98,98)'); }   // 室外機
    }
    // 店先（1スパン × 1階）
    for (let i = 0; i < 16; i++) {
      const X = 512 + (i % 8) * P, Y = 512 + (i >> 3) * P, t = i % 5, col = TOKYO_SIGN_COLORS[i % 8];
      if (lit) { if (t === 1 || (t === 3 && i % 2)) box(X + 5, Y + 18, 54, 38, 'rgb(200,150,90)'); if (i % 3 === 0) box(X + 2, Y + 2, 60, 12, col[0]); continue; }
      box(X, Y, P, P, 'rgb(122,118,110)');
      box(X + 2, Y + 2, 60, 12, col[0]);
      if (t === 0 || t === 2) { box(X + 4, Y + 16, 56, 48, t ? 'rgb(124,128,128)' : 'rgb(98,108,112)'); c.fillStyle = 'rgba(0,0,0,0.22)'; for (let l = 18; l < 62; l += 4) c.fillRect(X + 4, Y + l, 56, 1); if (i % 4 === 0) { c.strokeStyle = 'rgba(150,40,40,0.7)'; c.lineWidth = 3; c.beginPath(); c.arc(X + 26, Y + 40, 9, 0, 5); c.lineTo(X + 48, Y + 32); c.stroke(); } }   // シャッター
      else if (t === 4) box(X + 4, Y + 16, 56, 48, 'rgb(14,14,15)');   // 割れて口の開いた店
      else { box(X + 4, Y + 16, 56, 44, 'rgb(46,54,58)'); box(X + 31, Y + 16, 2, 44, 'rgb(150,150,146)'); box(X + 6, Y + 44, 22, 16, 'rgba(180,150,100,0.35)'); }
    }
    // 看板
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const dark = (i) => lit && i % 3 === 1;   // 消えている看板
    TOKYO_SIGN_V.forEach((w, i) => {
      const X = 512 + i * P, Y = 640, [bg, fg] = TOKYO_SIGN_COLORS[i];
      if (dark(i)) return;
      box(X, Y, P, 256, bg); if (!lit) { c.strokeStyle = fg; c.lineWidth = 2; c.strokeRect(X + 4, Y + 4, P - 8, 248); }
      c.fillStyle = fg; c.font = `900 ${w.length > 3 ? 46 : 54}px sans-serif`;
      [...w].forEach((ch, n) => c.fillText(ch, X + 32, Y + 256 * (n + 0.5) / w.length));
    });
    TOKYO_SIGN_H.forEach((w, i) => {
      const X = 512 + i * 128, Y = 896, [bg, fg] = TOKYO_SIGN_COLORS[(i * 3 + 1) % 8];
      if (dark(i)) return;
      box(X, Y, 128, P, bg); c.fillStyle = fg; c.font = `900 ${w.length > 4 ? 20 : 28}px sans-serif`; c.fillText(w, X + 64, Y + 33, 120);
    });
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
    c.fillStyle = 'rgb(82,82,84)'; c.fillRect(0, 0, size, size);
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
  constructor(flat = [0, 0]) { this.flat = flat; this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  // 4点（反時計回り）と法線・模様の座標・色
  quad(p, n, uv, hex = 0xffffff, shade = 1) {
    const b = this.pos.length / 3;
    _tkC.setHex(hex);
    for (let i = 0; i < 4; i++) {
      this.pos.push(p[i][0], p[i][1], p[i][2]); this.nor.push(n[0], n[1], n[2]);
      this.uv.push(uv ? uv[i][0] : this.flat[0], uv ? uv[i][1] : this.flat[1]); this.col.push(_tkC.r * shade, _tkC.g * shade, _tkC.b * shade);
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

// ---------------------------------------------------------------- 敷地とビル
const TOKYO_CONCRETE = 0x8f8b83, TOKYO_CONCRETE_DARK = 0x5f5b55, TOKYO_REBAR = 0x6a4430, TOKYO_STEEL = 0x5a6064;
const TOKYO_TINTS = [0xd6cdb9, 0xb9b4aa, 0xa98f78, 0xc7c9c6, 0x9c6b58, 0xaeb7ba, 0xcbb894, 0x8f8a86];
const TOKYO_FLAT_UV = [0.51, 0.02];   // 模様の右下の白い所（無地。発光しない）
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
        // 敷地の奥行きを少し変える（道路の反対側を詰める）と、上から見て単調にならない
        lot.floors = floors;
        out.push(lot);
      }
    }
  });
  return (tokyoLots = out);
}
// 面 1 枚に外壁の模様を貼る。a→b は面の下の辺（外から見て左→右）、f0〜f1 は階
function addTokyoFacade(M, ax, az, bx, bz, f0, f1, n, cell, tint, id) {
  const len = Math.hypot(bx - ax, bz - az), bays = Math.max(1, Math.round(len / 3)), sf = Math.floor(tokyoRnd(id, 14) * (9 - (f1 - f0)));
  for (let b = 0; b < bays;) {
    const sb = b ? 0 : Math.floor(tokyoRnd(id, 15) * 5), m = Math.min(8 - sb, bays - b), t0 = b / bays, t1 = (b + m) / bays;
    const p = (t, y) => [ax + (bx - ax) * t, y, az + (bz - az) * t], y0 = f0 * TOKYO_FLOOR, y1 = f1 * TOKYO_FLOOR;
    M.quad([p(t0, y0), p(t1, y0), p(t1, y1), p(t0, y1)], n, tokyoAtlasUV((cell % 2) * 512 + sb * 64, (cell >> 1) * 512 + (8 - sf - (f1 - f0)) * 64, m * 64, (f1 - f0) * 64), tint);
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
    M.quad([p(t0, 0), p(t1, 0), p(t1, TOKYO_FLOOR), p(t0, TOKYO_FLOOR)], n, tokyoAtlasUV(512 + (i % 8) * 64, 512 + (i >> 3) * 64, 64, 64), 0xffffff);
  }
}
// 壁から突き出した縦看板・屋上の横看板・庇
function addTokyoSigns(M, lot, faces, h) {
  faces.forEach(([ax, az, bx, bz, n, street], s) => {
    if (!street) return;
    const len = Math.hypot(bx - ax, bz - az), dx = (bx - ax) / len, dz = (bz - az) / len, r = (k) => tokyoRnd(lot.id * 5 + s, k);
    const at = (t, o) => [ax + dx * t + n[0] * o, az + dz * t + n[2] * o];
    // 庇
    { const [x, z] = at(len / 2, 0.5); M.boxC(x, TOKYO_FLOOR + 0.05, z, n[0] ? 1 : len, 0.14, n[0] ? len : 1, TOKYO_CONCRETE_DARK); }
    // 縦看板（路地の側は小さく）
    const count = lot.floors >= 3 ? (len > 18 ? 2 : 1) : r(20) < 0.5 ? 1 : 0;
    for (let i = 0; i < count; i++) {
      const sh = Math.min(h - TOKYO_FLOOR - 0.6, 3.2 + r(21 + i) * 4), t = i ? len - 1.2 : 1.2, k = Math.floor(r(24 + i) * 8), w = 1.1, y0 = TOKYO_FLOOR + 0.5 + r(27 + i) * Math.max(0, h - TOKYO_FLOOR - sh - 0.8);
      if (sh < 2) continue;
      const [x, z] = at(t, 0.2 + w / 2), a = [x - n[0] * w / 2, z - n[2] * w / 2], b = [x + n[0] * w / 2, z + n[2] * w / 2], uv = tokyoAtlasUV(512 + k * 64, 640, 64, 256);
      for (const side of [1, -1]) {
        const ox = dx * 0.12 * side, oz = dz * 0.12 * side, [p, q] = side * (n[0] * dz - n[2] * dx) > 0 ? [a, b] : [b, a];
        M.quad([[p[0] + ox, y0, p[1] + oz], [q[0] + ox, y0, q[1] + oz], [q[0] + ox, y0 + sh, q[1] + oz], [p[0] + ox, y0 + sh, p[1] + oz]], [dx * side, 0, dz * side], uv);
      }
      M.boxC(x, y0 + sh / 2, z, n[0] ? w + 0.06 : 0.2, sh + 0.1, n[0] ? 0.2 : w + 0.06, 0x3a3d40);
    }
    // 壁の横看板
    if (h > 5 && r(30) < 0.55) {
      const w = Math.min(5, len - 4), k = Math.floor(r(31) * 4), t0 = 2.6 + r(32) * Math.max(0, len - w - 5), p = (t, y) => { const [x, z] = at(t, 0.12); return [x, y, z]; }, y = TOKYO_FLOOR + 0.35;
      M.quad([p(t0, y), p(t0 + w, y), p(t0 + w, y + w * 0.32), p(t0, y + w * 0.32)], n, tokyoAtlasUV(512 + k * 128, 896, 128, 64));
    }
  });
}
function addTokyoRoof(M, { x0, x1, z0, z1, id }, h) {
  M.quad([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], null, TOKYO_CONCRETE_DARK);
  // 低い立ち上がり（機体がまたげる高さ。当たり判定なし）
  for (const [a, b, c, d] of [[x0, x1, z0, z0 + 0.25], [x0, x1, z1 - 0.25, z1], [x0, x0 + 0.25, z0, z1], [x1 - 0.25, x1, z0, z1]]) M.box(a, b, h, h + 0.45, c, d, TOKYO_CONCRETE);
  const w = x1 - x0, d = z1 - z0, r = (k) => tokyoRnd(id, k);
  for (let i = 0; i < 3; i++) M.boxC(x0 + 2 + r(40 + i) * (w - 4), h + 0.45, z0 + 2 + r(43 + i) * (d - 4), 1.1, 0.9, 0.8, 0xb5b5ae);   // 室外機
  if (r(50) < 0.3) { const tx = x0 + w * 0.7, tz = z0 + d * 0.3; M.boxC(tx, h + 1.9, tz, 1.8, 1.7, 1.8, 0xa9b3b4); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.boxC(tx + a * 0.8, h + 0.5, tz + b * 0.8, 0.12, 1.1, 0.12, TOKYO_STEEL); }   // 給水タンク
  else if (r(50) > 0.78) {   // 屋上の広告（道路の側の縁）
    const out = Math.abs(x0) < Math.abs(x1) ? x0 + 0.5 : x1 - 0.5, n = out < (x0 + x1) / 2 ? -1 : 1, bw = Math.min(8, d - 1.5), z = (z0 + z1) / 2, k = Math.floor(r(51) * 4), y = h + 1.2, bh = bw * 0.42, uv = tokyoAtlasUV(512 + k * 128, 896, 128, 64);
    for (const s of [n, -n]) M.quad([[out + s * 0.12, y, z + s * bw / 2], [out + s * 0.12, y, z - s * bw / 2], [out + s * 0.12, y + bh, z - s * bw / 2], [out + s * 0.12, y + bh, z + s * bw / 2]], [s, 0, 0], uv);
    for (const t of [-0.35, 0.35]) M.boxC(out, h + (1.2 + bh) / 2, z + bw * t, 0.14, 1.2 + bh, 0.14, TOKYO_STEEL);
  }
}
// ふつうのビル
function addTokyoBuilding(lot, mats) {
  const { x0, x1, z0, z1, floors, id } = lot, h = floors * TOKYO_FLOOR, M = new TokyoMesher(TOKYO_FLAT_UV), tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 17) * 8)], cell = Math.floor(tokyoRnd(id, 18) * 3), faces = tokyoFaces(lot);
  faces.forEach((f, s) => {
    const [ax, az, bx, bz, n, street] = f;
    if (street) { addTokyoShopfront(M, f, id * 4 + s, tint); if (floors > 1) addTokyoFacade(M, ax, az, bx, bz, 1, floors, n, cell, tint, id * 4 + s); }
    else M.quad([[ax, 0, az], [bx, 0, bz], [bx, h, bz], [ax, h, az]], n, null, tint, 0.62);   // 隣と接する壁は無地
  });
  addTokyoRoof(M, lot, h);
  addTokyoSigns(M, lot, faces, h);
  const parts = [addTokyoCollider(x0, x1, 0, h, z0, z1)];
  // 塔屋（階段室）。屋上のさらに上に乗れる
  if (floors >= 3 && tokyoRnd(id, 46) < 0.4) {
    const px = x0 + 3 + tokyoRnd(id, 47) * (x1 - x0 - 9), pz = z0 + 2.5 + tokyoRnd(id, 48) * Math.max(0, z1 - z0 - 9);
    M.box(px, px + 4.5, h, h + 2.6, pz, pz + 4, TOKYO_CONCRETE);
    parts.push(addTokyoCollider(px, px + 4.5, h, h + 2.6, pz, pz + 4));
  }
  const mat = mats.B.clone();
  M.mesh(mat);
  addTokyoOccluder(parts, [mat]);
  return mat;
}
// 崩れたビルの形: 約3m の格子で、残った外壁と、崩れた所のまわりの床・柱・鉄筋を作る。gone(i, f, k) = その枠が無い
function buildTokyoBrokenShape(M, x0, x1, z0, z1, nf, gone, cell, tint, seed) {
  const nx = Math.max(2, Math.round((x1 - x0) / 3)), nz = Math.max(2, Math.round((z1 - z0) / 3)), cx = (x1 - x0) / nx, cz = (z1 - z0) / nz, F = TOKYO_FLOOR;
  const inside = (i, f, k) => i >= 0 && k >= 0 && f >= 0 && i < nx && k < nz && f < nf, has = (i, f, k) => inside(i, f, k) && !gone(i / nx, f, k / nz);
  const near = (i, f, k) => [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(([a, b, c]) => inside(i + a, f + b, k + c) && !has(i + a, f + b, k + c));
  for (let f = 0; f < nf; f++) for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
    if (!has(i, f, k)) continue;
    const X0 = x0 + i * cx, X1 = X0 + cx, Z0 = z0 + k * cz, Z1 = Z0 + cz, x = X0 + cx / 2, z = Z0 + cz / 2, y = f * F, nr = near(i, f, k), r = (n) => cellHash(i * 7 + f * 3, k * 5 + n, seed);
    if (!has(i, f + 1, k)) { M.boxC(x, y + F - 0.15, z, cx, 0.3, cz, TOKYO_CONCRETE); }
    if (nr) { M.boxC(x, y + 0.1, z, cx, 0.2, cz, TOKYO_CONCRETE_DARK); if ((i + k) % 2 === 0) M.boxC(x, y + F / 2, z, 0.6, F, 0.6, TOKYO_CONCRETE_DARK); }
    // 外周 = 外壁、崩れて口が開いた側 = 部屋の中が見える暗い壁と、垂れた鉄筋
    const side = (di, dk, a, b, n, edge) => {
      if (edge) M.quad([[a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + F, b[1]], [a[0], y + F, a[1]]], n, f ? tokyoAtlasUV((cell % 2) * 512 + ((i + k) % 8) * 64, (cell >> 1) * 512 + (7 - f % 8) * 64, 64, 64) : tokyoAtlasUV(512 + ((i * 3 + k * 5) % 8) * 64, 512, 64, 64), f ? tint : 0xffffff);
      else if (!has(i + di, f, k + dk)) {
        const inset = (p) => [p[0] - n[0] * 1.2, p[1] - n[2] * 1.2], A = inset(a), B = inset(b);
        M.quad([[A[0], y, A[1]], [B[0], y, B[1]], [B[0], y + F, B[1]], [A[0], y + F, A[1]]], n, null, 0x34302c);
        for (let q = 0; q < 2; q++) M.boxC((a[0] + b[0]) / 2 + (r(q) - 0.5) * 2 + n[0] * 0.5, y + F - 0.5, (a[1] + b[1]) / 2 + (r(q + 3) - 0.5) * 2 + n[2] * 0.5, 0.07, 1.5, 0.07, TOKYO_REBAR, [(r(q + 6) - 0.5) * 1.6, 0, (r(q + 9) - 0.5) * 1.6]);
      }
    };
    side(0, 1, [X0, Z1], [X1, Z1], [0, 0, 1], k === nz - 1); side(0, -1, [X1, Z0], [X0, Z0], [0, 0, -1], k === 0);
    side(1, 0, [X1, Z1], [X1, Z0], [1, 0, 0], i === nx - 1); side(-1, 0, [X0, Z0], [X0, Z1], [-1, 0, 0], i === 0);
  }
}
// 道路側が 2 階の床（6m）まで崩れたビル。崩れた段から上の階へ登れる
function addTokyoBrokenBuilding(lot, mats) {
  const { x0, x1, z0, z1, floors, id } = lot, M = new TokyoMesher(TOKYO_FLAT_UV), h = floors * TOKYO_FLOOR, keep = 0.52, low = 2 * TOKYO_FLOOR;
  const west = Math.abs(x0) < Math.abs(x1) ? x0 : x1, front = west === x0;   // 広い道路に近い側（中心寄り）が崩れている
  const tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 17) * 8)];
  buildTokyoBrokenShape(M, x0, x1, z0, z1, floors, (u, f, w) => f >= 2 && (front ? u : 1 - u - 0.1) < 1 - keep - 0.06 + (cellHash(Math.round(u * 40) + f, Math.round(w * 40), 90) - 0.5) * 0.16, Math.floor(tokyoRnd(id, 18) * 3), tint, 80 + id);
  const cut = front ? x0 + (x1 - x0) * (1 - keep) : x1 - (x1 - x0) * (1 - keep), mat = mats.B.clone();
  M.mesh(mat);
  addTokyoOccluder([front ? addTokyoCollider(cut, x1, 0, h, z0, z1) : addTokyoCollider(x0, cut, 0, h, z0, z1), front ? addTokyoCollider(x0, cut, 0, low, z0, z1) : addTokyoCollider(cut, x1, 0, low, z0, z1)], [mat]);
  return mat;
}
// 倒れたビル。x-z は軸に沿ったまま、z 軸まわりに傾ける（西へ倒れる）
function addTokyoToppled(L, i, mats) {
  const a = THREE.MathUtils.degToRad(L.deg), dirX = -Math.sin(a), dirY = Math.cos(a), hw = L.w / 2, M = new TokyoMesher(TOKYO_FLAT_UV), nf = Math.round(L.len / TOKYO_FLOOR);
  buildTokyoBrokenShape(M, -hw, hw, -L.d / 2, L.d / 2, nf, (u, f, w) => (f >= nf - 2 && w > 0.55 && cellHash(Math.round(u * 20), Math.round(w * 20) + f, 95) < 0.7), L.cell, L.tint, 70 + i);
  M.box(-hw, hw, -0.3, 0, -L.d / 2, L.d / 2, TOKYO_CONCRETE_DARK);
  const mat = mats.B.clone(), m = M.mesh(mat);
  m.position.set(L.x, L.y, L.z); m.rotation.z = a;
  // 断面の四角形（傾いた長方形）を x 方向に 2.5m ずつ切り、その下端〜上端を箱にする
  const c = [[-hw, 0], [hw, 0], [hw, L.len], [-hw, L.len]].map(([u, v]) => [L.x + u * dirY + v * dirX, L.y - u * dirX + v * dirY]);
  const span = (x) => {   // x での断面の高さの範囲
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 4; k++) {
      const p = c[k], q = c[(k + 1) % 4], t = (x - p[0]) / (q[0] - p[0]);
      if (t >= 0 && t <= 1) { const y = p[1] + (q[1] - p[1]) * t; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    }
    return [lo, hi];
  };
  const xMin = Math.min(...c.map((p) => p[0])), xMax = Math.max(...c.map((p) => p[0])), n = Math.round((xMax - xMin) / 2.5), parts = [];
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
    const M = new TokyoMesher(), hex = [0x6f3b2c, 0x2f4d63, 0x55613f, 0x7a7466][i % 4], y = getTokyoBaseHeight(x, z), hx = (r ? 6.1 : 2.4) / 2, hz = (r ? 2.4 : 6.1) / 2;
    M.box(x - hx, x + hx, y, y + 2.6, z - hz, z + hz, hex);
    for (let k = 0; k < 9; k++) { const t = -2.8 + k * 0.7; if (r) M.boxC(x + t, y + 1.3, z, 0.12, 2.3, 2.5, hex); else M.boxC(x, y + 1.3, z + t, 2.5, 2.3, 0.12, hex); }
    const mat = mats.paint.clone();
    M.mesh(mat);
    addTokyoOccluder([addTokyoCollider(x - hx, x + hx, y, y + 2.6, z - hz, z + hz)], [mat]);
  });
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
function isTokyoSidewalk(x, z) {
  return TOKYO_WALK_X.some(([a, b]) => x > a && x < b) && TOKYO_WALK_Z.some(([a, b]) => z > a && z < b);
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
  for (const [a, b] of TOKYO_WALK_X) for (const [c, d] of TOKYO_WALK_Z) {
    flat(walk, a, b, c, d, 0.2, 5);
    // 縁石（側面だけ）
    for (const [p, q, n] of [[[a, d], [b, d], [0, 0, 1]], [[b, c], [a, c], [0, 0, -1]], [[b, d], [b, c], [1, 0, 0]], [[a, c], [a, d], [-1, 0, 0]]]) con.quad([[p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], 0.2, q[1]], [p[0], 0.2, p[1]]], n, null, TOKYO_CONCRETE);
  }
  // 白線（車線・外側線・横断歩道）
  const cross = (z) => [[-94, -46], [66, 114], [-190, -150], [156, 204]].some(([a, b]) => z > a && z < b), hole = (z) => z > H.z0 - 4 && z < H.z1 + 4;
  for (let z = -244; z < 240; z += 10) if (!cross(z) && !cross(z + 6)) {
    if (!hole(z) && !hole(z + 5)) for (const x of [-16, -8, 8, 16]) flat(line, x - 0.09, x + 0.09, z, z + 5, 0.02, 1);
    if (!hole(z) && !hole(z + 10)) for (const x of [-0.35, 0.35]) flat(line, x - 0.09, x + 0.09, z, z + 10, 0.02, 1);
    for (const x of [-23.6, 23.6]) flat(line, x - 0.08, x + 0.08, z, z + 10, 0.02, 1);
    for (const x of [-124, 124]) flat(line, x - 0.09, x + 0.09, z, z + 5, 0.02, 1);
  }
  for (let x = -240; x < 240; x += 10) for (const z of [-170, -78, -70, -62, 82, 90, 98, 180]) if (Math.abs(x + 2) > 32 && Math.abs(Math.abs(x + 2) - 124) > 20) flat(line, x, x + 5, z - 0.09, z + 0.09, 0.02, 1);
  for (const z of [-91, -49, 69, 111]) for (let x = -23; x < 23; x += 1.1) flat(line, x, x + 0.55, z - 2.2, z + 2.2, 0.02, 1);
  for (const x of [-28.5, 28.5]) for (const Z of [-70, 90]) for (let z = -16; z < 16; z += 1.1) flat(line, x - 2.2, x + 2.2, Z + z, Z + z + 0.55, 0.02, 1);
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
  const blocked = (x, z) => TOKYO_RUBBLE.some((R) => Math.hypot(x - R[0], z - R[1]) < R[2]) || TOKYO_CONTAINERS.some((C) => Math.hypot(x - C[0], z - C[1]) < 4.5) || (x > 0 && z > -34 && z < -10) || [[-94, -46], [66, 114], [-190, -150], [156, 204]].some(([a, b]) => z > a && z < b);
  for (let i = 0; i < 32; i++) for (const s of [-1, 1]) {
    const x = s * 26.4, z = -236 + i * 15;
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
// 動けない外側の街並み（見た目だけ。同じ低さの雑居ビル。遠くにだけ中層が混じる）
function buildTokyoOutskirts(mats) {
  const M = new TokyoMesher(TOKYO_FLAT_UV);
  for (let gx = -21; gx <= 21; gx++) for (let gz = -21; gz <= 21; gz++) {
    const x = gx * 27, z = gz * 27, d = Math.hypot(x, z), id = (gx + 30) * 61 + gz + 30;
    if (d < 268 || d > 560 || Math.abs(x) < 46 || Math.abs(z + 70) < 36 || Math.abs(z - 90) < 36) continue;
    const w = 9 + tokyoRnd(id, 21) * 3, e = 9 + tokyoRnd(id, 22) * 3, nf = Math.min(8, 2 + Math.floor(Math.pow(tokyoRnd(id, 23), 1.5) * (4 + d / 110))), h = nf * TOKYO_FLOOR, tint = TOKYO_TINTS[Math.floor(tokyoRnd(id, 25) * 8)], cell = Math.floor(tokyoRnd(id, 24) * 3);
    tokyoFaces({ x0: x - w, x1: x + w, z0: z - e, z1: z + e }).forEach(([ax, az, bx, bz, n], s) => { if (n[0] * x + n[2] * z < 0) addTokyoFacade(M, ax, az, bx, bz, 0, nf, n, cell, tint, id * 4 + s); });   // 中心から見える面だけ
    M.quad([[x - w, h, z + e], [x + w, h, z + e], [x + w, h, z - e], [x - w, h, z - e]], [0, 1, 0], null, TOKYO_CONCRETE_DARK);
  }
  const m = mats.B.clone(); M.mesh(m, false);
  return m;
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
  mats.B = new THREE.MeshStandardMaterial({ color: bmHex('white'), vertexColors: true, map: createTokyoAtlas(false), emissive: bmHex('white'), emissiveMap: createTokyoAtlas(true), emissiveIntensity: getCityWeather().windowLight, roughness: 0.86, metalness: 0.04 });

  buildTokyoGround(mats);
  buildTokyoRubble(mats);
  tokyoFacadeMats = [buildTokyoOutskirts(mats)];
  for (const lot of getTokyoLots()) if (lot.floors > 0) tokyoFacadeMats.push(lot.kind === 'broken' ? addTokyoBrokenBuilding(lot, mats) : addTokyoBuilding(lot, mats));
  TOKYO_TOPPLED.forEach((L, i) => tokyoFacadeMats.push(addTokyoToppled(L, i, mats)));
  buildTokyoBarriers(mats);
  buildTokyoContainers(mats);
  buildTokyoVehiclesAndProps(mats);
  addCityNightSky();
  addArenaBoundaryField(cfg.halfSize);
}
