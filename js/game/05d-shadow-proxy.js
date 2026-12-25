// ============================================================================
// 05d-shadow-proxy.js
// 機体と武器の影を、影専用の簡単な形（箱）で落とす。影の描画の三角形を減らすため（機体 1 機で約 5.8万 → 数百）。
//  - 影専用の箱はふだんは見えない（visible = false）。影を描くあいだだけ見えるようにする（renderer.shadowMap.render を包む）
//  - 本物の網は影を落とさない（castShadow = false）。影を受けるのは今までどおり
//  - 箱は裏の面で影を描く（three.js の既定）ので、箱の中にある本物の面が自分の箱の影に入ることは無い
//  - 骨つきの網（機体。頂点は関節の座標で持つ）: 関節ごとに、その関節に付く頂点を囲む箱を関節へ付ける
//  - ふつうの網（武器の部品）: その網を囲む箱を網へ付ける（網を隠せば箱も影を落とさない）
// 主な定義: castBoxShadow, castBoneBoxShadows
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const SHADOW_PROXY_MIN = 0.29;   // いちばん大きい関節の箱に対して、対角の長さがこの割合より小さい関節の箱は作らない（小さな部品の影は出さない。描画回数を増やさないため）
const SHADOW_PROXY_SKIP = /^pilot/;   // 箱を作らない関節（機体の中に居るパイロット）
const shadowProxies = [];
let _shadowProxyGeo = null, _shadowProxyMat = null, _shadowProxyTick = 0;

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
// 骨つきの網: 影を、関節ごとの箱で落とす。bones[i] は skinIndex の i 番の関節（場面に入っていない関節は飛ばす）
function castBoneBoxShadows(mesh, bones) {
  const g = mesh.geometry;
  if (!g.userData.shadowBoxes) {
    const P = g.attributes.position, S = g.attributes.skinIndex, boxes = bones.map(() => null), v = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) { const b = S.getX(i); (boxes[b] || (boxes[b] = new THREE.Box3())).expandByPoint(v.fromBufferAttribute(P, i)); }
    const big = Math.max(...boxes.map((b) => (b ? b.min.distanceTo(b.max) : 0)));
    g.userData.shadowBoxes = boxes.map((b, i) => (b && b.min.distanceTo(b.max) >= big * SHADOW_PROXY_MIN && !(bones[i] && SHADOW_PROXY_SKIP.test(bones[i].name)) ? b : null));
  }
  mesh.castShadow = false;
  const out = [];
  g.userData.shadowBoxes.forEach((b, i) => { if (b && bones[i] && bones[i].parent) out.push(addShadowProxy(bones[i], b)); });
  return out;
}
// 影を描くあいだだけ、影専用の箱を見えるようにする
if (typeof renderer !== 'undefined' && renderer && renderer.shadowMap) {
  const sm = renderer.shadowMap, drawShadows = sm.render.bind(sm);
  sm.render = (lights, sc, cam) => {
    // ときどき、場面から外れた機体の箱を一覧から外す
    if (++_shadowProxyTick % 600 === 0) for (let i = shadowProxies.length - 1; i >= 0; i--) { let o = shadowProxies[i]; while (o.parent) o = o.parent; if (!o.isScene) shadowProxies.splice(i, 1); }
    for (const p of shadowProxies) p.visible = true;
    try { drawShadows(lights, sc, cam); } finally { for (const p of shadowProxies) p.visible = false; }
  };
}
