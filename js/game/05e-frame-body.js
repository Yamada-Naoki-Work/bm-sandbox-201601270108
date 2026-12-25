// ============================================================================
// 05e-frame-body.js
// 自機・ライバル機の見た目。05c-*-data.js（自動生成）の1つの網を、関節ごとに動かす（1機＝描画1回）
//  - 機体の一覧は FRAME_BODIES（FRAME＝内部フレームだけ、HRAESVELGR＝装甲つきのフレースヴェルグ）。骨は共通なので、動き・武器はどちらも同じ
//    機体を足すとき: データを GAME_PARTS に、ここと 05 の PLAYER_PALETTES・16b のモデル一覧・設定の自機フレームに1行ずつ足す
//  - buildMechRig(palette, 機体の名前) の rig.frame に入る。今までのリグ（IRONCLAD）は見えない骨組みとして残り、ゲームの値（銃口・航跡・噴射の計算）はそのまま
//  - ダンパー・人工筋肉（links）は、両端の関節の位置から毎回向きと長さを決める
//  - 内部フレームのスラスター・かかとの杭・前腕の銃は借りもの（設計では装甲の側に付く）
//  - 動きは 05f-frame-motion.js、姿勢の解き方は 05d-frame-solver.js
// 主な定義: FRAME_SCALE, FRAME_BODIES, FRAME_JOINTS, createFrameBody, attachFrameBody, updateFrameLinks, syncFrameParts
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const FRAME_SCALE = 1 / MESSIAH_SIZE; // 骨組みのリグ（rig.root）が MESSIAH_SIZE 倍なので、その中では打ち消して実寸（全高 3.33m）にする
const FRAME_GUN_LIFT = 0.09;          // 武器のマウントは装甲の籠手に合わせた位置なので、装甲の無い前腕に届くまで寄せる（m、実寸）
const FRAME_HIDDEN_LAYER = 7;         // 見えない骨組みにしたリグを入れておく描画の層
// 色（材質の番号順）: 装甲2・噴射口・板・差し色・暗い部分・鋼・黒・パイロット・頭部カメラ・仮の武器・手首のレンズ（カメラの光の色は 05g-frame-glow.js）
const FRAME_COLORS = [0x5c674f, 0x46513b, 0x2b2f34, 0x8b9196, 0x676d73, 0x3a3f44, 0xa4a9ad, 0x1c1e21, 0x2c3340, 0x0b0d10, 0x5b6067, 0x0b0d10];
const FRAME_JOINTS = ['root', 'pelvis', 'spine_lower', 'spine_01', 'neck', 'head',
  ...['clavicle', 'upperarm', 'upperarm_twist', 'lowerarm', 'hip', 'thigh', 'thigh_twist', 'shin', 'calf', 'foot', 'ball'].flatMap((n) => [n + '_l', n + '_r'])];
const FRAME_AIM_AXIS = { l: new THREE.Vector3(-0.925, 0.369, -0.09).normalize(), r: new THREE.Vector3(0.925, 0.369, -0.09).normalize() };   // 前腕の銃の向き（関節の座標）
const FRAME_CAM_AXIS = { l: new THREE.Vector3(-0.929, 0.369, 0).normalize(), r: new THREE.Vector3(0.929, 0.369, 0).normalize() };             // 手首の照準カメラ（関節 wristcam_l/r）のレンズの向き
// 機体ごとの形・色・武器の付け方。paint: 機体カラーの「標準」に出す6色（14c の並び）。続きの色の番号は 12 差し色・13 機番。copy: 写し（ライバル機）で色を寄せる材質と割合
const FRAME_BODIES = {
  FRAME: { data: FRAME_BODY_DATA, colors: FRAME_COLORS, gunLift: FRAME_GUN_LIFT, copy: { 3: 0.3, 4: 0.3 }, paint: MECH_PAINT_DEFAULT },
  HRAESVELGR: { data: HRAESVELGR_BODY_DATA, colors: [0x4a5058, 0x1f2226, 0x15171a, 0x6a7076, 0x4a5056, 0x3a3f44, 0xa4a9ad, 0x1c1e21, 0x2c3340, 0x0b0d10, 0x5b6067, 0x0b0d10, 0xd6261a, 0xe9e2cf], gunLift: 0.05, copy: { 0: 0.45, 3: 0.3, 4: 0.3 }, copyTrim: 12, paint: [0x4a5058, 0x22262b, 0x3a3f44, 0xd6261a, 0x9c8a6c, bmHex('red-500')].map(clampMechPaintColor) }
};
const frameGeoCache = new Map();

function getFrameGeometry(palette, copy, style = 'FRAME') {
  const S = FRAME_BODIES[style], key = style + (copy ? palette.main : '');
  if (frameGeoCache.has(key)) return frameGeoCache.get(key);
  const { meta, bin } = S.data;
  if (!S.bin) {
    const s = atob(bin);
    S.bin = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) S.bin[i] = s.charCodeAt(i);
  }
  const { nv, ni, scale } = meta, buf = S.bin.buffer;
  const sp = new Int16Array(buf, 0, nv * 3), idx = new Uint16Array(buf, nv * 6, ni), at = new Uint8Array(buf, nv * 6 + ni * 2, nv * 3);
  const tone = { mat: new Uint8Array(nv), shade: new Float32Array(nv) };   // 塗り替え用（05k-mech-paint.js）
  const pos = new Float32Array(nv * 3), col = new Uint8Array(nv * 3), si = new Uint8Array(nv * 4), sw = new Uint8Array(nv * 4), gl = new Uint8Array(nv);
  const hex = S.colors.slice();
  if (copy) for (const k in S.copy) hex[k] = new THREE.Color(hex[k]).lerp(new THREE.Color(palette.main), S.copy[k]).getHex();   // 自機の写し（ライバル機）は、板の色を少しだけ寄せて見分ける
  if (copy && S.copyTrim) hex[S.copyTrim] = palette.accent;
  for (let i = 0; i < nv; i++) {
    const m = at[i * 3], c = hex[m], k = 0.32 + 0.68 * Math.pow(at[i * 3 + 1] / 255, 0.7);
    for (let j = 0; j < 3; j++) pos[i * 3 + j] = sp[i * 3 + j] * scale;
    tone.mat[i] = m; tone.shade[i] = k;
    col[i * 3] = ((c >> 16) & 255) * k; col[i * 3 + 1] = ((c >> 8) & 255) * k; col[i * 3 + 2] = (c & 255) * k;
    si[i * 4] = at[i * 3 + 2]; sw[i * 4] = 255; gl[i] = markFrameGlow(m);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  g.setAttribute('glow', new THREE.BufferAttribute(gl, 1, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.userData.tone = tone;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.6, 0), 3);
  frameGeoCache.set(key, g);
  return g;
}

// 関節の木（three.js の座標・実寸m）。設計中のモデル（16g）も同じ名前の関節を持つ
function buildFrameNodes(list) {
  const root = new THREE.Group();
  root.name = 'frame_root';
  const node = { root };
  for (const [n, p, o] of list) {
    const g = node[n] = new THREE.Group();
    g.name = n;
    g.position.fromArray(o);
    g.userData.rest = o;
    node[p].add(g);
  }
  for (const [n] of list) {
    const c = list.find((x) => x[1] === n && Math.hypot(...x[2]) > 0.1 && !/^(pilot|thruster|heel)/.test(x[0]));
    node[n].userData.tip = /^ball/.test(n) ? [0, 0, -0.3] : n === 'head' ? [0, 0.1, -0.35] : /^lowerarm/.test(n) ? FRAME_AIM_AXIS[n.slice(-1)].clone().multiplyScalar(0.7).toArray() : c ? c[2] : [0, 0.3, 0];
  }
  return node;
}
function createFrameBody(palette, copy = false, style = 'FRAME') {
  const { data: { meta }, gunLift } = FRAME_BODIES[style];
  const node = buildFrameNodes(meta.nodes), root = node.root;
  root.scale.setScalar(FRAME_SCALE);
  const linkBones = {}, bones = meta.bones.map((b) => {
    if (b[0] === 'L') return (linkBones[b] = new THREE.Object3D());   // ダンパーなどの端。場面には入れず、世界の行列を直接書く
    if (b.startsWith('w_')) { const g = node[b] = new THREE.Group(); node[b.slice(2)].add(g); return g; }
    return node[b];
  });
  const links = meta.links.map(([j, s, a, b, p, q, t, d, L]) => {
    const dir = new THREE.Vector3(...d);
    return { s, na: node[a], nb: node[b], p: new THREE.Vector3(...p), q: new THREE.Vector3(...q), t, L,
      ends: [linkBones[`L${j}_0`] || null, linkBones[`L${j}_1`] || null], d: dir, r0: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir) };
  });
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, skinning: true, roughness: 0.62, metalness: 0.18 });
  // 夜の市街地でも形が分かるように、自分の色で少し光らせ、輪郭にだけ薄い光を足す（自機は空色、ライバル機は橙）
  const glow = createGlowUniforms(palette.glow === undefined ? palette.visor : palette.glow);
  lightFrameMaterial(mat, glow, copy ? palette.accent : bmHex('sky-300'), 0.34, 0.3);
  const mesh = new THREE.SkinnedMesh(getFrameGeometry(palette, copy, style), mat);
  mesh.name = 'frame_mesh';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
  root.add(mesh);
  castBoneBoxShadows(mesh, bones);   // 影は関節ごとの箱で落とす（05d-shadow-proxy.js）
  // 銃の先（反動の光を出す所）
  const tip = {};
  for (const s of ['l', 'r']) tip[s] = getFrameGunTip(mesh.geometry, meta.bones.indexOf('w_lowerarm_' + s), FRAME_AIM_AXIS[s]);
  // カメラの光（頭部カメラ・手首の主レンズ）
  const lens = (bone, n) => getGlowPoint(node[bone], getFrameBonePoints(mesh.geometry, meta.bones.indexOf(bone), n), n);
  const glowFx = createFrameGlow({ eye: lens('head', new THREE.Vector3(0, 0, -1)), l: lens('wristcam_l', FRAME_CAM_AXIS.l), r: lens('wristcam_r', FRAME_CAM_AXIS.r) }, glow);
  return { root, node, links, mesh, tip, glow: glowFx, guns: attachDesignWeapons(node, gunLift), back: attachBackWeapons(node, style), thr: meta.thr, anchor: meta.anchor, anchorLen: meta.anchorLen, jointNames: FRAME_JOINTS, pose: createFramePose(), mo: null };
}
// 関節に付いた光る面の点。n の向きにいちばん前の束だけ（下の小さいレンズは除く）
function getFrameBonePoints(g, bone, n) {
  const a = g.attributes.position, si = g.attributes.skinIndex, gl = g.attributes.glow, v = new THREE.Vector3(), pts = [];
  for (let i = 0; i < a.count; i++) if (si.getX(i) === bone && gl.getX(i)) pts.push(v.fromBufferAttribute(a, i).clone());
  return getFrontPoints(pts, n);
}
function getFrontPoints(pts, n) {
  const far = Math.max(...pts.map((p) => p.dot(n)));
  return pts.filter((p) => p.dot(n) > far - 0.024);
}
function getFrameGunTip(g, bone, ax) {
  const a = g.attributes.position, si = g.attributes.skinIndex, v = new THREE.Vector3(), pts = [];
  for (let i = 0; i < a.count; i++) if (si.getX(i) === bone) pts.push(v.fromBufferAttribute(a, i).clone());
  return getFrontCenter(pts, ax);
}
// いちばん前にある点のうち、上のほうの束の中心
function getFrontCenter(pts, ax) {
  const best = Math.max(...pts.map((p) => p.dot(ax))), far = pts.filter((p) => p.dot(ax) > best - 0.02);
  const top = far.reduce((q, p) => (q.y > p.y ? q : p), far[0]), near = far.filter((p) => p.distanceTo(top) < 0.12);
  return near.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / near.length);
}
// 今までのリグを見えない骨組みにして、新しい機体を付ける（噴射の炎と粒・刃は見えるまま使う）
function attachFrameBody(rig, body) {
  const flames = new Set([...rig.backThrusters, ...rig.shoulderThrusters].flatMap((t) => [t.cone, t.core]));
  rig.root.traverse((o) => { if (o.isMesh && !flames.has(o)) o.layers.set(FRAME_HIDDEN_LAYER); });
  rig.frame = body;
  rig.root.add(body.root);
  rig.jointNames = body.jointNames;
  addThrusterBlooms(rig);     // 炎のにじみ（05g-frame-glow.js）
  for (const [s, blade] of [['l', rig.leftBladeMesh], ['r', rig.rightBladeMesh]]) if (blade) {
    const k = 1 / body.root.scale.x;
    blade.layers.set(0);
    body.node['lowerarm_' + s].add(blade);
    blade.scale.setScalar(k);
    blade.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), FRAME_AIM_AXIS[s]);
    blade.position.copy(body.tip[s]).addScaledVector(FRAME_AIM_AXIS[s], 0.55 * k);
  }
}
// 仮の銃は、ブレードのときと、武器のモデル（05i）が出ているときは隠す
function syncFrameParts(rig) {
  // 刃だけの仮の光は、ブレードのモデル（05j）が出ているときは隠す
  if (rig.leftBladeMesh) rig.leftBladeMesh.layers.set(getBladeGun(rig, rig.frame.m, 'l') ? FRAME_HIDDEN_LAYER : 0);
  if (rig.rightBladeMesh) rig.rightBladeMesh.layers.set(getBladeGun(rig, rig.frame.m, 'r') ? FRAME_HIDDEN_LAYER : 0);
  const N = rig.frame.node, set = (n, on) => { if (N[n]) N[n].scale.setScalar(on ? 1 : 1e-4); };
  set('w_lowerarm_l', (!rig.leftGunMesh || rig.leftGunMesh.visible) && !getFrameArmGun(rig.frame, 'l', rig.frame.m) && !isBackArm(rig.frame, 'l', rig.frame.m));
  set('w_lowerarm_r', (!rig.rightGunMesh || rig.rightGunMesh.visible) && !getFrameArmGun(rig.frame, 'r', rig.frame.m) && !isBackArm(rig.frame, 'r', rig.frame.m));
}

const _fl = { p: new THREE.Vector3(), q: new THREE.Vector3(), d: new THREE.Vector3(), r: new THREE.Quaternion(), r2: new THREE.Quaternion(), s: new THREE.Vector3(), w: new THREE.Quaternion(), wi: new THREE.Quaternion() };
// ダンパー・人工筋肉を、両端の関節の今の位置に合わせる（関節の世界の行列を更新したあとに呼ぶ）
function updateFrameLinks(body) {
  const S = body.root.getWorldScale(_fl.s).x;
  body.root.getWorldQuaternion(_fl.w); _fl.wi.copy(_fl.w).invert();
  for (const k of body.links) {
    _fl.p.copy(k.p).applyMatrix4(k.na.matrixWorld);
    _fl.q.copy(k.q).applyMatrix4(k.nb.matrixWorld);
    _fl.d.copy(_fl.q).sub(_fl.p).normalize();
    _fl.p.addScaledVector(_fl.d, k.t[0] * S); _fl.q.addScaledVector(_fl.d, -k.t[1] * S);
    const len = _fl.p.distanceTo(_fl.q) / S;
    _fl.r.copy(_fl.w).multiply(_fl.r2.setFromUnitVectors(k.d, _fl.d.applyQuaternion(_fl.wi))).multiply(k.r0);
    for (let e = 0; e < 2; e++) if (k.ends[e]) k.ends[e].matrixWorld.compose(e ? _fl.q : _fl.p, _fl.r, _fl.s.set(S, k.s ? S * len / k.L : S, S));
  }
}
