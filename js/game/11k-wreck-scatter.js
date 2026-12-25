// ============================================================================
// 11k-wreck-scatter.js
// メサイアの爆発四散: 残骸が爆発した瞬間、頭・胴・腰・両腕・両脚がばらばらに飛び散る（見た目だけ。当たり判定は無い）
//   新しい部品は作らず、機体の関節をそのまま別々に動かす。転がっていた勢い（vel）も引き継ぐ
//   WRECK_SCATTER.life 秒で消えて機体を隠す。再出撃・やり直しでは endWreckScatter が関節を元の場所へ戻す
// 主な定義: WRECK_SCATTER, startWreckScatter, updateWreckScatters, endWreckScatter
// ============================================================================
'use strict';

const WRECK_SCATTER = {
  parts: ['pelvis', 'spine_01', 'head', 'upperarm_l', 'lowerarm_l', 'upperarm_r', 'lowerarm_r', 'thigh_l', 'shin_l', 'thigh_r', 'shin_r'],   // 親から順に
  out: [7, 15], up: [6, 14], keep: 0.85,      // 外へ・上への速さ（m/秒）、転がっていた勢いを引き継ぐ割合
  spin: [6, 17], gravity: 26, floor: 0.35,    // 回転（rad/秒）、落ちる強さ、床に残る高さ（m）
  bounce: 0.38, drag: 0.62,                   // 床で跳ね返る割合・残る水平の速さ
  life: 1.7, fade: 0.35, fire: 0.05           // 消えるまで・縮んで消える時間・火の粉の間隔（秒）
};
const wreckScatters = [];
const _ws = { m: new THREE.Matrix4(), p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), up: new THREE.Vector3() };

// 飛び散らせたら true（新しい機体だけ。地上の敵メカとドローンは従来どおり消える）
function startWreckScatter(rig, center, vel) {
  const B = rig && rig.frame, Q = WRECK_SCATTER;
  if (!B || !B.mesh || worldFxMuted) return false;
  endWreckScatter(rig);
  const wall = B.m && B.m.blow && B.m.blow.wall;
  rig.root.updateMatrixWorld(true);
  const rnd = (r) => r[0] + (r[1] - r[0]) * fxRandom(), list = [];
  for (const n of Q.parts) {
    const node = B.node[n];
    if (!node) continue;
    const p = { node, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: new THREE.Vector3(), base: node.scale.clone() };
    node.matrixWorld.decompose(p.pos, p.quat, p.scale);
    const a = fxRandom() * Math.PI * 2, d = new THREE.Vector3(p.pos.x - center.x, 0, p.pos.z - center.z);
    if (d.lengthSq() > 1e-4) d.normalize();
    if (wall) { const k = d.x * wall.nx + d.z * wall.nz; if (k < 0) { d.x -= 2 * k * wall.nx; d.z -= 2 * k * wall.nz; } d.x += wall.nx * 0.8; d.z += wall.nz * 0.8; }      // 壁ぎわ: 壁と反対の側へ飛ばす
    d.x += Math.cos(a) * 0.7; d.z += Math.sin(a) * 0.7; d.normalize().multiplyScalar(rnd(Q.out));
    p.vel = new THREE.Vector3(d.x + vel.x * Q.keep, rnd(Q.up), d.z + vel.z * Q.keep);
    p.axis = new THREE.Vector3(fxRandom() - 0.5, fxRandom() - 0.5, fxRandom() - 0.5).normalize();
    p.spin = rnd(Q.spin); p.fire = fxRandom() * Q.fire;
    list.push(p);
  }
  for (const k of B.links) for (const e of k.ends) if (e) e.matrixWorld.makeScale(0, 0, 0);      // 部品どうしをつなぐダンパーは隠す
  for (const t of [...rig.backThrusters, ...rig.shoulderThrusters]) t.cone.visible = t.core.visible = false;
  wreckScatters.push({ rig, B, list, t: 0 });
  return true;
}

function updateWreckScatters(dt) {
  const Q = WRECK_SCATTER;
  for (let i = wreckScatters.length - 1; i >= 0; i--) {
    const S = wreckScatters[i];
    S.t += dt;
    if (S.t >= Q.life) { S.rig.root.visible = false; endWreckScatter(S.rig); continue; }
    const k = Math.min(1, (Q.life - S.t) / Q.fade);
    S.rig.root.updateMatrixWorld(true);
    for (const p of S.list) {
      p.vel.y -= Q.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      const floor = getGroundHeightAt(p.pos.x, p.pos.z) + Q.floor;
      if (p.pos.y < floor && p.vel.y < 0) {
        p.pos.y = floor; p.vel.y = p.vel.y < -3 ? -p.vel.y * Q.bounce : 0;
        p.vel.x *= Q.drag; p.vel.z *= Q.drag; p.spin *= p.vel.y > 0 ? 0.7 : 0.25;
      }
      p.quat.premultiply(_ws.q.setFromAxisAngle(p.axis, p.spin * dt));
      // 親の動きを打ち消して、世界の場所と向きに置く
      _ws.m.copy(p.node.parent.matrixWorld).invert().multiply(new THREE.Matrix4().compose(p.pos, p.quat, _ws.s.copy(p.scale).multiplyScalar(Math.max(0.001, k))));
      _ws.m.decompose(p.node.position, p.node.quaternion, p.node.scale);
      p.node.updateMatrixWorld(true);
      if (S.t < 0.9 && (p.fire -= dt) <= 0) { p.fire = Q.fire * (1 + S.t * 3); spawnParticles(_ws.p.copy(p.pos).setY(p.pos.y - 0.6), _ws.up.set(0, 0.6, 0), bmHex(fxRandom() < 0.5 ? 'orange-500' : 'amber-400'), 1, 1.2, 0.8); }
    }
  }
}

function endWreckScatter(rig) {
  for (let i = wreckScatters.length - 1; i >= 0; i--) {
    const S = wreckScatters[i];
    if (S.rig !== rig) continue;
    for (const p of S.list) { p.node.position.fromArray(p.node.userData.rest); p.node.quaternion.identity(); p.node.scale.copy(p.base); }
    wreckScatters.splice(i, 1);
  }
}
