// ============================================================================
// 05b-rig-batch.js
// 箱を組み合わせた機体（地上の敵メカ・ドローン）を、少ない描画回数で描く。
// 今までは部品（箱）1 つごとに 1 回描いていた（1 機で約 30 回）。同じ材質の部品を 1 つの網にまとめ、1 機を材質の数（約 5 回）で描く。
//  - まとめた網は「骨つきの網」で、骨＝元の部品そのもの。元の部品の位置・向き・大きさ・表示の切り替えは、今までどおりのコードで動く
//  - 元の部品は描かない（isMesh を外す）が、場面には残る。部品を隠す（visible = false・見えない層へ移す）と、まとめた網のその部分も消える
//  - 材質は元の部品と同じ物を使う（色や光り方を変えるコードはそのまま効く）
//  - 半透明の部品（噴射炎・ブレードの光・回転翼）はまとめず、今までどおり 1 つずつ描く
//  - 部品の材質を別の材質に付け替える・形（geometry）を差し替える・あとから部品を足す、には追従しない（必要なら batchRigMeshes を呼び直す）
//  - 半透明の材質は、透明度が 0 のあいだは描かない（skipClearMaterials。噴いていない噴射炎を 1 つずつ描いていたのを止める）
// 主な定義: batchRigMeshes, skipClearMaterials
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// 骨の行列を作ったあと、隠れている部品の行列を 0 にする（その部品の三角形はつぶれて描かれない）
class RigBatchSkeleton extends THREE.Skeleton {
  update() {
    super.update();
    const A = this.boneMatrices, top = this.batchRoot;
    for (let i = 0; i < this.bones.length; i++) {
      let o = this.bones[i], show = (o.layers.mask & 1) !== 0;
      while (show && o !== top) { if (!o.visible) show = false; o = o.parent; if (!o) show = false; }
      if (!show) A.fill(0, i * 16, i * 16 + 16);
    }
  }
}

// root 以下の半透明の材質を、透明度がほぼ 0 のあいだは描かないようにする（material.visible が opacity から決まるようにする）
function skipClearMaterials(root) {
  root.traverse((o) => {
    const m = o.material;
    // 描く直前に透明度を決める物（onBeforeRender を持つ。機体の発光など）は、描かないと透明度が変わらないので対象にしない
    if (!m || Array.isArray(m) || !m.transparent || m.userData.skipClear || !o.isMesh || o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return;
    m.userData.skipClear = true;
    Object.defineProperty(m, 'visible', { get() { return this.opacity > 0.004; }, set() {}, configurable: true });
  });
}

// root 以下の、まとめられる部品（不透明な Mesh）を材質ごとに 1 つの網にする。戻り値 = まとめた網の配列
function batchRigMeshes(root) {
  root.updateMatrixWorld(true);
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.userData.noBatch) return;
    const m = o.material, g = o.geometry;
    if (!m || Array.isArray(m) || m.transparent || m.blending !== THREE.NormalBlending || !g || !g.attributes.position || !g.attributes.normal || g.morphAttributes.position) return;
    if (!groups.has(m)) groups.set(m, []);
    groups.get(m).push(o);
  });
  const out = [];
  for (const [mat, parts] of groups) {
    if (parts.length < 2) continue;
    const pos = [], nor = [], uv = [], si = [], idx = [], useUv = parts.every((p) => p.geometry.attributes.uv);
    parts.forEach((p, b) => {
      const g = p.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, base = pos.length / 3, flip = p.matrixWorld.determinant() < 0;
      for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); if (useUv) uv.push(U.getX(i), U.getY(i)); si.push(b, 0, 0, 0); }
      const n = g.index ? g.index.count : P.count, at = (i) => base + (g.index ? g.index.getX(i) : i);
      for (let i = 0; i < n; i += 3) idx.push(at(i), at(flip ? i + 2 : i + 1), at(flip ? i + 1 : i + 2));   // 左右を反転した部品は、面の向きを直す
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (useUv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    const sw = new Float32Array(si.length); for (let i = 0; i < sw.length; i += 4) sw[i] = 1;
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geo.setIndex(idx);
    mat.skinning = true; mat.needsUpdate = true;
    const mesh = new THREE.SkinnedMesh(geo, mat), sk = new RigBatchSkeleton(parts, parts.map(() => new THREE.Matrix4()));
    sk.batchRoot = root;
    mesh.name = 'rig_batch'; mesh.userData.viewerSkip = true;
    mesh.castShadow = parts.some((p) => p.castShadow); mesh.receiveShadow = parts.some((p) => p.receiveShadow);
    mesh.frustumCulled = false; mesh.raycast = () => {};
    mesh.bind(sk, new THREE.Matrix4());
    for (const p of parts) { p.isMesh = false; p.userData.batched = mesh; }   // 元の部品は描かない（位置・表示の情報だけ残る）
    root.add(mesh);
    out.push(mesh);
  }
  return out;
}
