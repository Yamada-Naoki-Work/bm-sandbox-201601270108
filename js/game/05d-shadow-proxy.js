// ============================================================================
// 05d-shadow-proxy.js
// 機体と武器の影を、影専用の簡単な形（箱）で落とす。影の描画の三角形を減らすため（機体 1 機で約 5.8万 → 数百）。
//  - 影専用の箱はふだんは見えない（visible = false）。影を描くあいだだけ見えるようにする（renderer.shadowMap.render を包む）
//  - 本物の網は影を落とさない（castShadow = false）。影を受けるのは今までどおり
//  - 箱は裏の面で影を描く（three.js の既定）ので、箱の中にある本物の面が自分の箱の影に入ることは無い
//  - 骨つきの網（機体。頂点は関節の座標で持つ）: 関節ごとに、その関節に付く頂点を囲む箱を作り、全部を 1 つの骨つきの網にまとめる（描画 1 回）
//  - 影の絵を描き直すのは 2 フレームに 1 回（shadowUpdateEvery）。描かないフレームは前の絵をそのまま使う
//  - ふつうの網（武器の部品）: その網を囲む箱を網へ付ける（網を隠せば箱も影を落とさない）
// 主な定義: castBoxShadow, castBoneBoxShadows
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const SHADOW_PROXY_MIN = 0.29;   // いちばん大きい関節の箱に対して、対角の長さがこの割合より小さい関節の箱は作らない（小さな部品の影は出さない。描画回数を増やさないため）
const SHADOW_PROXY_SKIP = /^pilot/;   // 箱を作らない関節（機体の中に居るパイロット）
const SHADOW_BACK_PARTS = /^(tur|gun|bar)$/;   // 背部の武器で影を落とす部品（砲塔・砲身・支え。ほかは小さいので省く）
const shadowProxies = [];
let _shadowProxyGeo = null, _shadowProxyMat = null, _shadowProxySkinMat = null, _shadowProxyTick = 0, _shadowFrame = 0;
let shadowUpdateEvery = 2;        // 影の絵を描き直す間隔（描画の回数。2 = 2 フレームに 1 回。影は最大 1 フレーム遅れる。1 = 毎フレーム）

function addShadowProxy(parent, box) {
  if (!_shadowProxyGeo) { _shadowProxyGeo = new THREE.BoxGeometry(1, 1, 1); _shadowProxyMat = new THREE.MeshBasicMaterial(); }
  const m = new THREE.Mesh(_shadowProxyGeo, _shadowProxyMat);
  m.name = 'shadow_proxy';
  box.getCenter(m.position); box.getSize(m.scale);
  m.scale.set(Math.max(m.scale.x, 0.02), Math.max(m.scale.y, 0.02), Math.max(m.scale.z, 0.02));
  m.castShadow = true; m.visible = false; m.frustumCulled = false;
  m.raycast = () => {};
  parent.add(m);
  shadowProxies.push(m);
  return m;
}
// ふつうの網: 影を、その網を囲む箱 1 つで落とす
function castBoxShadow(mesh) {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  mesh.castShadow = false;
  return addShadowProxy(mesh, g.boundingBox);
}
// 骨つきの網: 影を、関節ごとの箱で落とす。箱は全部まとめて 1 つの骨つきの網（描画 1 回）。bones[i] は skinIndex の i 番の関節
function castBoneBoxShadows(mesh, bones) {
  const g = mesh.geometry;
  if (!g.userData.shadowGeo) {
    const P = g.attributes.position, S = g.attributes.skinIndex, boxes = bones.map(() => null), v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) { const b = S.getX(i); (boxes[b] || (boxes[b] = new THREE.Box3())).expandByPoint(v.fromBufferAttribute(P, i)); }
    const big = Math.max(...boxes.map((b) => (b ? b.min.distanceTo(b.max) : 0)));
    // 箱の 8 つの角を、その関節に付く頂点として並べる（頂点は関節の座標。本物の網と同じ持ち方）
    const pos = [], si = [], sw = [], idx = [], F = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
    boxes.forEach((b, i) => {
      if (!b || b.min.distanceTo(b.max) < big * SHADOW_PROXY_MIN || (bones[i] && SHADOW_PROXY_SKIP.test(bones[i].name))) return;
      const o = pos.length / 3;
      for (let k = 0; k < 8; k++) { pos.push(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z); si.push(i, 0, 0, 0); sw.push(1, 0, 0, 0); }
      for (const f of F) idx.push(o + f);
    });
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sg.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); sg.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    sg.setIndex(idx);
    g.userData.shadowGeo = sg;
  }
  if (!_shadowProxySkinMat) _shadowProxySkinMat = new THREE.MeshBasicMaterial({ skinning: true });
  const m = new THREE.SkinnedMesh(g.userData.shadowGeo, _shadowProxySkinMat);
  m.name = 'shadow_proxy'; m.userData.shadowOf = mesh;   // 本物の網を隠しているあいだは、影も落とさない
  m.castShadow = true; m.visible = false; m.frustumCulled = false; m.raycast = () => {};
  m.bind(mesh.skeleton, mesh.bindMatrix);
  mesh.castShadow = false;
  mesh.parent.add(m);
  shadowProxies.push(m);
  return m;
}
// 影を描くあいだだけ、影専用の箱を見えるようにする。ゲームの場面の影は shadowUpdateEvery 回の描画に 1 回だけ描き直す
if (typeof renderer !== 'undefined' && renderer && renderer.shadowMap) {
  const sm = renderer.shadowMap, drawShadows = sm.render.bind(sm);
  sm.autoUpdate = false;
  sm.render = (lights, sc, cam) => {
    // ときどき、場面から外れた機体の箱を一覧から外す
    if (++_shadowProxyTick % 600 === 0) for (let i = shadowProxies.length - 1; i >= 0; i--) { let o = shadowProxies[i]; while (o.parent) o = o.parent; if (!o.isScene) shadowProxies.splice(i, 1); }
    // ゲームの場面（scene）以外（モデルビューワーなど）は毎回描く
    if (sc !== scene || shadowUpdateEvery <= 1 || ++_shadowFrame % shadowUpdateEvery === 1) sm.needsUpdate = true;
    if (!sm.needsUpdate) return;
    for (const p of shadowProxies) p.visible = !p.userData.shadowOf || p.userData.shadowOf.visible;
    try { drawShadows(lights, sc, cam); } finally { for (const p of shadowProxies) p.visible = false; }
  };
}
