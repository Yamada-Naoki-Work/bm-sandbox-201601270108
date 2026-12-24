// ============================================================================
// 05g-frame-glow.js
// 新しい機体（内部フレーム）と設計中のモデル（16g）の、カメラの発光とにじみ（見た目だけ）
//  - 頭部カメラは強く光る。まわりが暗いほど、光のにじみ（ブラー）が大きく濃くなり、横に伸びる光も出る
//  - 手首の照準カメラのレンズは、同じ色で弱く光る
//  - **発光の色は setFrameGlowColor(rig, 色) の1か所で変えられる**（機体のカスタマイズ用。はじめの色は色の組の glow、無ければ visor）
//  - 光る所は、形のデータの頂点の印 glow（0〜1）で決まる。色は焼き込まない
//  - バーニアの炎にも、同じにじみを1枚ずつ重ねる（addThrusterBlooms。炎の色・長さ・強さにそのまま付いてくる。暗いほど大きく濃い）
//  - 暗さは、いまの場面の光の強さ（天候・エリア）と、機体に光が当たっているか（建物の陰か）から決める
// 主な定義: FRAME_GLOW, markFrameGlow, lightFrameMaterial, createFrameGlow, updateFrameGlow, addThrusterBlooms, setFrameGlowColor
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const FRAME_GLOW = {
  MAT_EYE: 9, MAT_LENS: 11,       // 光る材質の番号（頭部カメラ・手首のカメラ）
  LENS: 0.5,                      // 手首のレンズの明るさ（頭部カメラを 1 として）
  CORE: 0.36,                     // 芯の光の大きさ（m、実寸の機体で）
  HALO: 0.8, HALO_DARK: 1.7,      // にじみの大きさ: 明るい所と、暗い所で足す分
  HALO_ALPHA: 0.22, HALO_ALPHA_DARK: 0.68,
  STREAK: 3.4, STREAK_H: 0.13,    // 暗い所で横に伸びる光の長さと太さ
  FAR: 0.03,                      // 遠いほど、にじみを大きめに見せる割合（1mあたり）
  FLAME_WIDE: 2.4, FLAME_WIDE_DARK: 2.4,       // バーニアの炎のにじみの太さ（炎の太さの何倍か。暗い所で足す分）
  FLAME_ALPHA: 0.42, FLAME_ALPHA_DARK: 0.75,
  LEAK: 0.3,                      // 後ろから見たとき、頭のふちに漏れる光
  LIGHT_FULL: 1.0, LIGHT_RANGE: 0.75,   // この明るさ以上なら暗さ 0、そこからこの幅で 1 になる
  SHADE_EVERY: 0.25, SHADE_DIST: 60     // 陰の判定の間隔（秒）と、光の来るほうへ調べる距離（m）
};
const _fg = { p: new THREE.Vector3(), n: new THREE.Vector3(), d: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), r: new THREE.Quaternion(), c: new THREE.Color(), light: new THREE.Vector3(35, 68, 25).normalize() };

// 材質の番号 → 光る強さの印（0〜255）
function markFrameGlow(mat) { return mat === FRAME_GLOW.MAT_EYE ? 255 : mat === FRAME_GLOW.MAT_LENS ? Math.round(255 * FRAME_GLOW.LENS) : 0; }

// 機体の材質に、自分の色での弱い光・輪郭の光・カメラの発光を足す。glow: 機体ごとの { color, power }（uniform）
function lightFrameMaterial(mat, glow, rimHex, self, rimPower) {
  const rim = new THREE.Color(rimHex).multiplyScalar(rimPower);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { frameRim: { value: rim }, frameSelf: { value: self }, frameGlow: glow.color, framePower: glow.power });
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute float glow;\nvarying float vGlow;\nvoid main() {\n  vGlow = glow;');
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', 'uniform vec3 frameRim;\nuniform vec3 frameGlow;\nuniform float frameSelf;\nuniform float framePower;\nvarying float vGlow;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `float frFace = abs(dot(normal, normalize(vViewPosition)));
  float frRim = 1.0 - frFace;
  totalEmissiveRadiance += (diffuseColor.rgb * frameSelf + frameRim * frRim * frRim * frRim) * (1.0 - step(0.01, vGlow));
  totalEmissiveRadiance += mix(frameGlow, vec3(1.0), 0.6 * vGlow * vGlow * frFace) * vGlow * framePower * mix(2.2 * pow(frFace, 5.0), 1.6, step(0.9, vGlow));   // 手首のレンズは縁を暗く`);
  };
}
function createGlowUniforms(hex) { return { color: { value: new THREE.Color(hex) }, power: { value: 1 } }; }

// 炎のにじみの模様: 下（噴射口）が丸く明るく、上（炎の先）へ細く消える。外側ほどなめらかに薄い
function makeFlameBloomTexture() {
  const W = 64, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), im = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = 1 - (y + 0.5) / H, u = Math.abs((x + 0.5) / W * 2 - 1);          // v: 噴射口 0 → 炎の先 1
    const w = v < 0.22 ? 1 : 1 - 0.62 * ((v - 0.22) / 0.78);   // その高さでの幅。噴射口の側は円くぼかす
    const r = v < 0.22 ? Math.hypot(u, (0.22 - v) / 0.22) : u / w, a = r >= 1 ? 0 : (0.55 * (1 - r) ** 2 + 0.45 * (1 - r) ** 5) * (v < 0.22 ? 1 : (1 - (v - 0.22) / 0.78) ** 1.4);
    const i = (y * W + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; im.data[i + 3] = Math.round(255 * a);
  }
  g.putImageData(im, 0, 0);
  return new THREE.CanvasTexture(c);
}
let frameGlowTex = null;
function getFrameGlowTextures() {
  if (frameGlowTex) return frameGlowTex;
  const make = (stops) => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [t, a] of stops) r.addColorStop(t, `rgba(255,255,255,${a})`);
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  };
  frameGlowTex = {
    flame: makeFlameBloomTexture(),
    core: make([[0, 1], [0.16, 0.95], [0.34, 0.45], [0.62, 0.12], [1, 0]]),
    halo: make([[0, 0.9], [0.07, 0.55], [0.17, 0.25], [0.34, 0.085], [0.6, 0.022], [1, 0]])
  };
  return frameGlowTex;
}

// 光の板を付ける。points: { eye, l, r } それぞれ { node, p, n }（関節の座標での中心と、レンズの向き）
function createFrameGlow(points, glow) {
  const T = getFrameGlowTextures(), G = { glow, shade: 0, shadeTo: 0, shadeT: 0, sprites: [], eye: new THREE.Group() };
  const add = (map, kind, parent, pt) => {
    const mat = new THREE.SpriteMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const s = new THREE.Sprite(mat);
    s.userData.viewerSkip = true;
    s.userData.soft = kind !== 'core';
    s.renderOrder = 3;
    s.frustumCulled = false;
    s.onBeforeRender = (r, sc, cam) => placeFrameGlow(G, s, kind, pt, cam);
    parent.add(s);
    G.sprites.push(s);
  };
  // 光の強さは eye の拡大率に入れる（ビューワーのコマの記録に、そのまま残るように）
  G.eye.name = 'eye_glow';
  points.eye.node.add(G.eye);
  add(T.halo, 'halo', G.eye, points.eye); add(T.core, 'core', G.eye, points.eye); add(T.halo, 'streak', G.eye, points.eye);
  for (const k of ['l', 'r']) if (points[k]) add(T.core, 'lens', points[k].node, points[k]);
  setFrameGlowColor(G, glow.color.value);
  return G;
}
// 色を変える（rig・rig.frame・createFrameGlow の戻り値のどれでもよい）
function setFrameGlowColor(target, color) {
  const G = target.sprites ? target : (target.frame || target).glow;
  if (!G) return;
  G.glow.color.value.set(color);
  // にじみは芯より濃い色にする（重ねても白っぽくならないように）
  for (const s of G.sprites) { const c = s.material.color.set(color); if (s.userData.soft) c.setRGB(c.r * c.r, c.g * c.g, c.b * c.b).multiplyScalar(1 / Math.max(0.25, c.r, c.g, c.b)); }
}

// いまの場面の暗さ（0〜1）
function getSceneDarkness(shade) {
  const V = typeof modelViewer !== 'undefined' && modelViewer.open ? modelViewer : null, hemi = V ? V.hemi : hemiLight, dir = V ? V.light : dirLight;
  const lum = (l) => (l.color.r * 0.3 + l.color.g * 0.59 + l.color.b * 0.11) * l.intensity;
  return THREE.MathUtils.clamp((FRAME_GLOW.LIGHT_FULL - 0.62 * lum(hemi) - 0.62 * lum(dir) * (1 - shade)) / FRAME_GLOW.LIGHT_RANGE, 0, 1);
}
// 描く直前: カメラとの向き・距離・暗さから、大きさと濃さを決める
function placeFrameGlow(G, s, kind, pt, cam) {
  const K = FRAME_GLOW, power = Math.min(1, G.eye.scale.x);
  G.glow.power.value = power;
  const S = pt.node.getWorldScale(_fg.s).x, dark = getSceneDarkness(G.shade);
  pt.node.localToWorld(_fg.p.copy(pt.p));
  _fg.n.copy(pt.n).applyQuaternion(pt.node.getWorldQuaternion(_fg.q));
  _fg.d.setFromMatrixPosition(cam.matrixWorld).sub(_fg.p);
  const dist = _fg.d.length(); _fg.d.multiplyScalar(1 / Math.max(0.01, dist));
  const front = THREE.MathUtils.smoothstep(_fg.n.dot(_fg.d), -0.1, 0.55), far = 1 + dist * K.FAR;
  let w = 0, h = 0, a = 0;
  if (kind === 'halo') { w = h = (K.HALO + K.HALO_DARK * dark) * far; a = (K.HALO_ALPHA + K.HALO_ALPHA_DARK * dark) * Math.max(front, K.LEAK * dark); }
  else if (kind === 'core') { w = h = K.CORE * (1 + 0.5 * dark) * far; a = front; }
  else if (kind === 'streak') { w = K.STREAK * (0.4 + 0.6 * dark) * far; h = K.STREAK_H * far; a = 0.85 * dark * front; }
  else { w = h = 0.2 * (1 + 0.8 * dark) * far; a = (0.3 + 0.45 * dark) * front; }
  s.material.opacity = Math.min(1, a) * power;
  _fg.p.addScaledVector(_fg.d, 0.1 * S * front);     // 自分のレンズのふちに隠れないよう、少し手前へ
  s.matrixWorld.compose(_fg.p, _fg.r, _fg.s.set(w * S, h * S, 1));
}

// バーニアの炎のにじみ。炎（円錐）の今の向き・大きさ・濃さを読み、カメラを向く板を炎に沿って置く
const _fb = { a: new THREE.Vector3(), b: new THREE.Vector3(), d: new THREE.Vector3(), x: new THREE.Vector3(), y: new THREE.Vector3(), m: new THREE.Matrix4(), s: new THREE.Vector3() };
let thrusterBloomGeo = null;
function addThrusterBlooms(rig) {
  if (!thrusterBloomGeo) thrusterBloomGeo = new THREE.PlaneGeometry(1, 1);
  const map = getFrameGlowTextures().flame;
  rig.thrusterBlooms = [];
  for (const t of [...rig.backThrusters, ...rig.shoulderThrusters]) {
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    const q = new THREE.Mesh(thrusterBloomGeo, mat);
    t.cone.geometry.computeBoundingBox();
    const box = t.cone.geometry.boundingBox, size = { len: box.max.y, r: box.max.x };
    q.frustumCulled = false; q.renderOrder = 3; q.userData.viewerSkip = true;
    q.onBeforeRender = (r, sc, cam) => placeThrusterBloom(rig, t, q, size, cam);
    rig.root.add(q);
    rig.thrusterBlooms.push(q);
  }
}
function placeThrusterBloom(rig, t, q, size, cam) {
  const K = FRAME_GLOW, o = t.cone.visible ? t.cone.material.opacity : 0, B = _fb;
  if (o < 0.015) { q.material.opacity = 0; q.matrixWorld.makeScale(0, 0, 0); return; }
  const dark = getSceneDarkness(rig.frame && rig.frame.glow ? rig.frame.glow.shade : 0);
  B.a.setFromMatrixPosition(t.cone.matrixWorld);                                                // 噴射口
  B.b.set(0, size.len, 0).applyMatrix4(t.cone.matrixWorld).sub(B.a);                            // 炎の先へ
  const len = B.b.length(), wide = B.s.setFromMatrixScale(t.cone.matrixWorld).x * size.r * 2;
  B.d.setFromMatrixPosition(cam.matrixWorld).sub(B.a); const dist = B.d.length(); B.d.multiplyScalar(1 / Math.max(0.01, dist));
  // 太さは炎の太さ＋暗さ。長さは炎を画面に映した長さ（真後ろから見ると丸くなる）
  const w = (wide * (K.FLAME_WIDE + K.FLAME_WIDE_DARK * dark) + 0.16 + 0.42 * dark) * (1 + dist * K.FAR * 0.5);
  B.y.copy(B.b).addScaledVector(B.d, -B.b.dot(B.d)); const seen = B.y.length();
  if (seen > 1e-3) B.y.multiplyScalar(1 / seen); else B.y.set(0, 1, 0).applyQuaternion(cam.quaternion);
  B.x.crossVectors(B.y, B.d).normalize();
  const h = Math.max(w, seen * (1.12 + 0.2 * dark) + w * 0.55);
  q.material.color.copy(t.cone.material.color);
  q.material.opacity = Math.min(1, o * (K.FLAME_ALPHA + K.FLAME_ALPHA_DARK * dark)) / (1 + Math.max(0, w - 1.1) * 0.9);     // 噴き始めの大きな炎では、機体を白く隠さないよう薄める
  B.a.addScaledVector(B.y, h / 2 - w * 0.34).addScaledVector(B.d, 0.05);
  q.matrixWorld.makeBasis(B.x, B.y, B.d).scale(B.s.set(w, h, 1)).setPosition(B.a);
}

// 固定ステップごと: 建物の陰に入っているかを調べ、撃破されたら消す
function updateFrameGlow(B, m, dt, wreckT = -1) {
  const G = B.glow;
  if (!G) return;
  // 撃破: またたいて消える
  const x = wreckT, on = x < 0 ? 1 : x > 1.3 ? 0 : (Math.sin(x * 61) + Math.sin(x * 37 + 1) > 0.9 * x ? 1 : 0.15) * (1 - x / 1.3);
  G.eye.scale.setScalar(Math.max(1e-3, on));
  if (!m || m.viewerGroundY !== undefined) { G.shade = 0; return; }
  if ((G.shadeT -= dt) <= 0) {
    G.shadeT = FRAME_GLOW.SHADE_EVERY;
    const y = m.pos.y + 1.7 * MESSIAH_SIZE, L = _fg.light, D = FRAME_GLOW.SHADE_DIST;
    G.shadeTo = segmentFirstTerrainHitT(m.pos.x, y, m.pos.z, m.pos.x + L.x * D, y + L.y * D, m.pos.z + L.z * D) === null ? 0 : 1;
  }
  G.shade += (G.shadeTo - G.shade) * (1 - Math.exp(-5 * dt));
}

// 頂点の印から、光る面の中心と向きを出す。list: [{ x, y, z, g }]（関節の座標）。いちばん大きい面の束だけを見る
function getGlowPoint(node, pts, normal) {
  const c = pts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, pts.length));
  return { node, p: c, n: normal.clone() };
}
