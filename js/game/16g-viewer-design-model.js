// ============================================================================
// 16g-viewer-design-model.js
// モデル・モーションビューワーに出す「設計中のモデル」（装甲つき。試合の自機は、この内部フレームだけを軽くした 05c〜05f を使う）
//  - データは assets/models/ironclad-05.js（約4MB）。選んだときに初めて読み込む（起動の重さは変わらない。単一HTML版には入れない）
//  - 関節は設計の骨のまま（人の脚に見せる逆関節: もも → すね(shin) → 飛節から下(calf) → 足）。名前は docs/rig-spec.md に寄せている
//  - ダンパー・ばね・人工筋肉（links）は、両端の関節の位置から毎フレーム向きと長さを決める（updateDesignLinks）
//  - パイロットの手足は、機体のポーズごとに計算済みの向き。関節を手で動かしたときは付いてこない
// 主な定義: DESIGN_MODELS, loadDesignModelFile, getViewerDesignModels, buildDesignRig, getDesignMotions, bakeDesignClip, updateDesignLinks
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const DESIGN_MODEL_FILE = 'ironclad-05';
// parts: 出す部品の種類（0=装甲 1=内部フレーム 2=仮の武器 3=パイロット）
const DESIGN_MODELS = [
  // equip: 操作テストで、装備中の武器のモデル（16i-design-weapons.js）を前腕に付ける。show: ビューワーで付けて見せる武器
  { key: 'DESIGN_IRONCLAD', parts: [0, 1, 3], equip: true, label: () => tx('viewer.model_design') },
  { key: 'DESIGN_IRONCLAD_AR', parts: [0, 1, 3], equip: true, show: 'AR', label: () => tx('viewer.model_design_ar') },
  { key: 'DESIGN_IRONCLAD_ARMED', parts: [0, 1, 2, 3], label: () => tx('viewer.model_design_armed') },
  { key: 'DESIGN_FRAME', parts: [1, 3], label: () => tx('viewer.model_design_frame') }
];
const DESIGN_VIEW = { size: 4.4, focusY: 1.68 };     // 全高 3.33m（アンテナ込み 3.45m）が収まる大きさと、見る高さ
// 色（部品の材質の番号順。装甲と単眼は今の自機 IRONCLAD と同じ）: 装甲の主・装甲の副・噴射口など、骨組みの 板・差し色・暗い部分・鋼・黒、パイロット、頭部カメラ、仮の武器、手首のレンズ（カメラの光の色は 05g-frame-glow.js）
const DESIGN_COLORS = [PLAYER_PALETTES.IRONCLAD.main, PLAYER_PALETTES.IRONCLAD.accent, 0x2b2f34, 0x8b9196, 0x676d73, 0x3a3f44, 0xa4a9ad, 0x1c1e21, 0x2c3340, 0x0b0d10, 0x5b6067, 0x0b0d10];
const DESIGN_JOINTS = ['root', 'pelvis', 'spine_lower', 'spine_01', 'neck', 'head',
  ...['clavicle', 'upperarm', 'upperarm_twist', 'lowerarm', 'hip', 'thigh', 'thigh_twist', 'shin', 'calf', 'foot', 'ball', 'thruster_back', 'thruster_shoulder', 'thruster_calf'].flatMap((n) => [n + '_l', n + '_r'])];
// ポーズ（設計で当たりを確かめた姿勢）。基本姿勢から動いて、止まって、戻る
const DESIGN_POSES = ['idle', 'front', 'down', 'up', 'run', 'walk', 'land', 'brake', 'kneel', 'step', 'point', 'look', 'wave'];
const DESIGN_TIME = { wait: 0.2, move: 0.6, anchor: 0.25, hold: 1.2 };
const designModel = { data: null, weapons: {}, loading: null };

// ---------------------------------------------------------------- 読み込み
function loadDesignModelFile() {
  const D = designModel;
  if (D.data) return Promise.resolve(D.data);
  if (D.loading) return D.loading;
  const read = (url) => new Promise((resolve, reject) => {
    const sc = document.createElement('script'), key = getBuildCacheKey();
    sc.src = key ? `${url}?v=${key}` : url;
    sc.onload = () => { sc.remove(); resolve(); };
    sc.onerror = () => { sc.remove(); reject(new Error(url)); };
    document.head.appendChild(sc);
  });
  const up = document.getElementById('bm-game-bundle') ? '../' : '';   // dist/ の単一HTML版は、1つ上のフォルダの assets/ を読む
  const path = (f) => `${up}assets/models/${f}.js`;
  D.loading = Promise.all([DESIGN_MODEL_FILE, ...Object.values(DESIGN_WEAPONS).map((w) => w.file)].map((f) => read(path(f))))
    .then(() => {
      for (const [k, w] of Object.entries(DESIGN_WEAPONS)) D.weapons[k] = readDesignWeapon(w.file);
      const f = window.BM_MODEL_FILES[DESIGN_MODEL_FILE], s = atob(f.bin), b = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
      delete window.BM_MODEL_FILES[DESIGN_MODEL_FILE];
      D.data = { meta: f.meta, buf: b.buffer };
      return D.data;
    }).finally(() => { D.loading = null; });
  return D.loading;
}
function getViewerDesignModels() {
  return DESIGN_MODELS.map((m) => ({ key: m.key, group: 'design', kind: 'DESIGN', label: m.label(), parts: m.parts, equip: m.equip, show: m.show, ...DESIGN_VIEW })).concat(getViewerDesignWeapons());
}
// まだ読み込んでいなければ読み込んでから選び直す（true: いまは切り替えない）
function deferDesignModel(model) {
  if ((model.kind !== 'DESIGN' && model.kind !== 'WEAPON') || designModel.data) return false;
  showViewerMsg(tx('viewer.design_loading'));
  loadDesignModelFile().then(() => {
    if (modelViewer.open && viewerEl('viewerModel').value === model.key) { setViewerModel(model.key); showViewerMsg(tx('viewer.design_loaded')); }
  }, () => {
    showViewerMsg(tx('viewer.design_fail'));
    if (modelViewer.open && modelViewer.model) viewerEl('viewerModel').value = modelViewer.model.key;
  });
  return true;
}

// ---------------------------------------------------------------- 組み立て
function buildDesignRig(model) {
  const { meta, buf } = designModel.data;
  const root = new THREE.Group();
  root.name = 'root';
  const node = { root };
  for (const n of meta.nodes) {
    const o = node[n.n] = new THREE.Group();
    o.name = n.n;
    o.position.fromArray(n.o);
    node[n.p].add(o);
  }
  // 引っぱって回すときの「関節から先」の位置: 子の関節（無ければ親からの延長）
  for (const n of meta.nodes) {
    const c = meta.nodes.find((x) => x.p === n.n && Math.hypot(...x.o) > 0.1 && !/^(pilot|thruster|heel)/.test(x.n));
    node[n.n].userData.tip = /^thruster/.test(n.n) ? [0, 0, 0.3] : /^ball/.test(n.n) ? [0, 0, -0.3] : n.n === 'head' ? [0, 0.1, -0.35] : /^lowerarm/.test(n.n) ? [n.o[0] * 1.2, 0, 0] : c ? c.o : [0, 0.3, 0];
  }
  root.userData.tip = [0, 2.6, 0];
  const frameOnly = !model.parts.includes(0);
  const rgb = DESIGN_COLORS.map((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
  const mats = [
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.6, metalness: 0.15 }),
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.68, metalness: 0.1 })
  ];
  const glow = createGlowUniforms(PLAYER_PALETTES.FRAME.glow), lens = {};
  for (const t of mats) lightFrameMaterial(t, glow, 0, 0, 0);
  const links = meta.links.map((k) => ({ ...k, na: node[k.a], nb: node[k.b], p: new THREE.Vector3(...k.p), q: new THREE.Vector3(...k.q), d: new THREE.Vector3(...k.d), ends: [null, null],
    r0: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...k.d)) }));
  for (const m of meta.meshes) {
    if (!model.parts.includes(m.k)) continue;
    const count = frameOnly ? m.n2 : m.n1;   // 並びは「装甲つきでも見える面 → フレームだけのときに見える面」
    if (!count) continue;
    const g = new THREE.BufferGeometry();
    const src = new Uint8Array(buf, m.c, m.nv * 4), col = new Uint8Array(m.nv * 3), gl = new Uint8Array(m.nv);
    for (let i = 0; i < m.nv; i++) {
      const c = rgb[src[i * 4]], ao = src[i * 4 + (frameOnly ? 2 : 1)] / 255, k = 0.16 + 0.84 * Math.pow(ao, 0.7);   // 奥まった所を暗く（焼き込み済みの陰）
      for (let j = 0; j < 3; j++) col[i * 3 + j] = c[j] * k;
      gl[i] = markFrameGlow(src[i * 4]);
    }
    const pos = new Float32Array(m.nv * 3), sp = new Int16Array(buf, m.p, m.nv * 4);
    for (let i = 0; i < m.nv; i++) for (let j = 0; j < 3; j++) pos[i * 3 + j] = sp[i * 4 + j] * meta.scale;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    g.setAttribute('glow', new THREE.BufferAttribute(gl, 1, true));
    if (m.n && m.k === 1) for (let i = 0; i < m.nv; i++) if (gl[i]) (lens[m.n] = lens[m.n] || []).push(new THREE.Vector3().fromBufferAttribute(g.attributes.position, i));
    g.setIndex(new THREE.BufferAttribute(m.w ? new Uint32Array(buf, m.i, count) : new Uint16Array(buf, m.i, count), 1));
    const mesh = new THREE.Mesh(g, mats[m.k === 0 ? 0 : 1]);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.part = m.k;
    mesh.userData.viewerSkip = true;   // コマの記録には関節だけを入れる
    if (m.l) { mesh.frustumCulled = false; root.add(mesh); links[m.l[0]].ends[m.l[1]] = mesh; } else node[m.n].add(mesh);
  }
  for (const s of ['l', 'r']) node['heel_claw_' + s].visible = false;
  if (model.show && !controlTest.starting) for (const s of ['l', 'r']) attachDesignWeapon(model.show, node['lowerarm_' + s], s).mesh.userData.viewerSkip = true;
  scene.add(root);   // ほかの機体と同じく、作った時点ではゲームの場面に入れる
  const pt = (n, ax) => getGlowPoint(node[n], getFrontPoints(lens[n], ax), ax);
  const rig = { root, node, links, jointNames: DESIGN_JOINTS, design: true, glow: createFrameGlow({ eye: pt('head', new THREE.Vector3(0, 0, -1)), l: pt('wristcam_l', FRAME_CAM_AXIS.l), r: pt('wristcam_r', FRAME_CAM_AXIS.r) }, glow) };
  poseDesignRig(rig, meta.base, meta.base, 0, 0, 0);
  return rig;
}

// ---------------------------------------------------------------- ポーズ
const _dq1 = new THREE.Quaternion(), _dq2 = new THREE.Quaternion();
// a〜b の途中 t の姿勢。anchor: 0〜1 かかとの杭、flick: 0〜1 左ふくらはぎの噴射口をはね上げる（片膝で床に当たるため）
function poseDesignRig(rig, a, b, t, anchor, flick) {
  const { meta } = designModel.data;
  meta.nodes.forEach((n, i) => {
    const o = rig.node[n.n];
    o.quaternion.fromArray(a.q[i]).normalize().slerp(_dq1.fromArray(b.q[i]).normalize(), t);
    o.position.fromArray(n.o);
    if (n.n === 'pelvis') for (let j = 0; j < 3; j++) o.position.setComponent(j, n.o[j] + a.p[j] + (b.p[j] - a.p[j]) * t);
  });
  poseDesignAnchors(rig, anchor);
  if (flick) rig.node.thruster_calf_l.quaternion.slerpQuaternions(_dq1.identity(), _dq2.setFromUnitVectors(_vv1.fromArray(meta.calf[0]), _vv2.fromArray(meta.calf[1])), flick);
}
function poseDesignAnchors(rig, anchor) {
  const { meta } = designModel.data;
  for (const s of ['l', 'r']) {
    rig.node['heel_anchor_' + s].position.fromArray(meta.nodes.find((n) => n.n === 'heel_anchor_' + s).o);
    // データの杭は打ち込んだ位置にある。しまうときは軸に沿って引き上げる
    rig.node['heel_anchor_' + s].position.addScaledVector(_vv1.fromArray(meta.anchor[s]), meta.anchorLen * (1 - anchor));
    rig.node['heel_claw_' + s].visible = anchor > 0.98;
  }
}
function getDesignMotions() {
  const T = DESIGN_TIME, out = [{ key: 'D_BASE', dur: 1.0 }];
  for (const p of DESIGN_POSES) out.push({ key: 'D_' + p.toUpperCase(), pose: p, dur: T.wait + (T.move + (p === 'front' ? T.anchor : 0)) * 2 + T.hold });
  return out;
}
// 全コマを記録する。ポーズへの行き帰りは、設計側で足の接地を解き直した途中の姿勢（10段階）をつなぐ
function bakeDesignClip() {
  const V = modelViewer, mo = V.motion, T = DESIGN_TIME, { meta } = designModel.data, frames = [];
  const keys = mo.pose ? [meta.base, ...meta.clips[mo.pose]] : [meta.base], last = keys.length - 1;
  const anc = mo.pose === 'front' ? T.anchor : 0;
  const ease = (x) => { x = THREE.MathUtils.clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  for (let i = 0, n = Math.max(2, Math.round(mo.dur * VIEWER_FPS)); i < n; i++) {
    const t = i / VIEWER_FPS, back = mo.dur - 1 / VIEWER_FPS - t;
    const k = mo.pose ? Math.min(ease((t - T.wait) / T.move), ease(back / T.move)) : 0;
    const a = anc ? THREE.MathUtils.clamp(Math.min(t - T.wait - T.move, back - T.move) / (anc * 0.4), 0, 1) : 0;
    const f = k * last, j = Math.min(Math.floor(f), Math.max(0, last - 1));
    poseDesignRig(V.rig, keys[j], keys[Math.min(j + 1, last)], f - j, a, mo.pose === 'kneel' ? k : 0);
    frames.push(captureViewerFrame());
  }
  return frames;
}

// ダンパー・ばね・人工筋肉を、両端の関節の今の位置に合わせる（描く直前に呼ぶ）
const _dp = new THREE.Vector3(), _dqv = new THREE.Vector3(), _dd = new THREE.Vector3(), _dm = new THREE.Matrix4();
function updateDesignLinks(rig) {
  rig.root.updateMatrixWorld(true);
  _dm.copy(rig.root.matrixWorld).invert();
  for (const k of rig.links) {
    if (!k.ends[0] && !k.ends[1]) continue;
    _dp.copy(k.p).applyMatrix4(k.na.matrixWorld).applyMatrix4(_dm);
    _dqv.copy(k.q).applyMatrix4(k.nb.matrixWorld).applyMatrix4(_dm);
    _dd.copy(_dqv).sub(_dp).normalize();
    _dp.addScaledVector(_dd, k.t[0]); _dqv.addScaledVector(_dd, -k.t[1]);
    const len = _dp.distanceTo(_dqv);
    _dq1.setFromUnitVectors(k.d, _dd).multiply(k.r0);
    k.ends.forEach((m, e) => {
      if (!m) return;
      m.position.copy(e ? _dqv : _dp); m.quaternion.copy(_dq1);
      m.scale.set(1, k.s ? len / k.L : 1, 1);
    });
  }
}
