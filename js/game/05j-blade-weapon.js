// ============================================================================
// 05j-blade-weapon.js
// プラズマブレード VB-01（BL）の見た目: 刀身の折り畳み・プラズマの刃・斬撃の軌跡（見た目だけ。ダメージ・射程・突進は docs/weapons.md と 11b のまま）
//  - ふだんは刀身を根元の軸で180度、機体の外側へ畳んでおく。斬撃のあいだだけ展開する（いつ・どれだけ開くかは 05f の FRAME_SPIN と updateFrameSpin）
//  - 形のデータは 05h-weapon-bl.js。動く部品（mesh.userData.pile）が刀身で、meta.hinge [x,z] を軸に y まわりに回す
//  - 軌跡は場面に置く使い回しの帯。モーションビューワー（worldFxMuted）では出さない
// 主な定義: setupBladeWeapon, setBladeWeapon, getBladeGun, updateBladeTrails
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const BLADE_GLOW_W = 0.85;             // プラズマの光が刃先から広がる幅（m）
const BLADE_TRAIL_TIME = 0.32;         // 軌跡が消えるまで（秒）
const BLADE_TRAIL_N = 24, BLADE_TRAIL_SUB = 4;   // 覚える刻みの数と、そのあいだの分割
const BLADE_TRAIL_ALPHA = 3.2;         // 軌跡の輝度（1 を超えると白熱する）
const BLADE_GLOW_GAIN = 1.8;           // 刃の光の輝度
const BLADE_DRIP_SPARKS = 3;           // 振っているあいだ、刃先から散る火花の数（1刻み）
const _bl = { a: new THREE.Vector3(), b: new THREE.Vector3(), p: Array.from({ length: 4 }, () => new THREE.Vector3()) };

// プラズマの刃: 刃先に沿う細い芯（白に近い橙）と、刀身の面と、それに直交する面の光。加算で重ねるので、黒は見えない
let bladePlasmaGeo = null;
function getBladePlasmaGeometry(meta) {
  if (bladePlasmaGeo) return bladePlasmaGeo;
  const [z0, z1, x, y] = meta.edge, pos = [], col = [], idx = [], hot = new THREE.Color(0xffffff).lerp(new THREE.Color(bmHex('orange-300')), 0.35), base = new THREE.Color(bmHex('orange-500'));
  const zs = [z0, z0 - 0.12, (z0 + z1) / 2, z1 + 0.05, z1 - 0.03], ks = [0, 1, 1, 1, 0];
  const strip = (at, n, color) => {      // at(i, z, k) → [x, y]。i=0..n-1 の折れ線を z に沿って伸ばす
    const s = pos.length / 3;
    zs.forEach((z, j) => { for (let i = 0; i < n; i++) { const [px, py] = at(i, ks[j]); pos.push(px, py, z); const [c, k] = color[i]; col.push(c.r * k * ks[j], c.g * k * ks[j], c.b * k * ks[j]); } });
    for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < n - 1; i++) { const q = s + j * n + i; idx.push(q, q + 1, q + n, q + 1, q + n + 1, q + n); }
  };
  strip((i, k) => [x + 0.045 + [0, -0.045, 0, 0.055, 0][i] * k, y + [0.016, 0, -0.016, 0, 0.016][i] * k], 5, Array(5).fill([hot, 1]));
  const W = BLADE_GLOW_W, fall = [[base, 0], [base, 0.16], [base, 0.6], [base, 0.16], [base, 0]];
  strip((i) => [x + 0.05 + [-0.5, -0.2, 0, 0.35, 1][i] * W, y], 5, fall);
  strip((i) => [x + 0.05, y + [-0.7, -0.25, 0, 0.25, 0.7][i] * W], 5, fall);
  const g = bladePlasmaGeo = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
const makeBladeLightMaterial = () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });

// 武器のモデルに、刀身の軸とプラズマを用意する。w があれば（腕に付けたとき）、展開したときの先の位置も求める
function setupBladeWeapon(mesh, meta, w) {
  const blade = mesh.userData.pile, light = new THREE.Mesh(getBladePlasmaGeometry(meta), makeBladeLightMaterial());
  light.name = mesh.name + '_plasma';
  light.renderOrder = 4;
  blade.add(light);
  mesh.userData.blade = { blade, light, meta };
  if (w) {
    const [z0, z1, x, y] = meta.edge;
    mesh.updateMatrix();
    w.blade = mesh.userData.blade;
    w.tip = [w.muzzle.clone(), new THREE.Vector3(0, y, z1).applyMatrix4(mesh.matrix)];   // 畳んだとき・展開したときの、いちばん前
    w.edge = [new THREE.Vector3(x, y, z0 - 0.25), new THREE.Vector3(x + 0.05, y, z1)];
    w.trail = null;
  }
  setBladeWeapon(mesh, 0, 0);
}
// open: 0 畳む〜1 展開。power: プラズマの強さ（0〜1）
function setBladeWeapon(mesh, open, power) {
  const { blade, light, meta } = mesh.userData.blade, a = Math.PI * (1 - open), [hx, hz] = meta.hinge, c = Math.cos(a), s = Math.sin(a);
  blade.rotation.y = a;
  blade.position.set(hx - (c * hx + s * hz), 0, hz - (-s * hx + c * hz));
  light.material.opacity = power * BLADE_GLOW_GAIN;
  light.visible = power > 0.004;
}
function getBladeGun(rig, m, s) { const g = rig && rig.frame ? getFrameGun(rig.frame, s, m) : null; return g && g.blade ? g : null; }

// ---------------------------------------------------------------- 斬撃の軌跡
const bladeTrails = Array.from({ length: 3 }, () => {
  const n = (BLADE_TRAIL_N - 1) * BLADE_TRAIL_SUB + 1, g = new THREE.BufferGeometry(), idx = [];
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 9), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 9), 3));
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < 2; j++) { const q = i * 3 + j; idx.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); }
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, makeBladeLightMaterial());
  mesh.material.opacity = 1; mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 4; mesh.name = 'blade_trail';
  scene.add(mesh);
  return { mesh, pts: [], owner: null };
});
// 刃が光っているあいだ、刃の根元と先の場所を覚える（05f の syncFrameGuns から、刻みごと）
function noteBladeTrail(B, s, gun, power) {
  if (worldFxMuted || power < 0.3) { gun.trail = null; return; }
  if (!gun.trail || gun.trail.owner !== gun) {
    const t = bladeTrails.find((q) => !q.owner) || bladeTrails.reduce((a, b) => (a.pts.length < b.pts.length ? a : b));
    t.owner = gun; t.pts.length = 0; gun.trail = t;
    if (B.m && B.m.isLocal) playMechSound('blade', B.m);      // 刃が光って振り抜く瞬間に鳴らす
  }
  const arm = B.node['lowerarm_' + s];
  gun.trail.pts.push({ a: arm.localToWorld(gun.edge[0].clone().applyMatrix4(gun.mesh.matrix)), b: arm.localToWorld(gun.edge[1].clone().applyMatrix4(gun.mesh.matrix)), age: 0, k: power });
  if (gun.trail.pts.length > BLADE_TRAIL_N) gun.trail.pts.shift();
  const n = gun.trail.pts.length;
  if (n > 1) {      // 刃先の動く向きへ、溶けた火花を振りまく（14d-melee-fx.js）
    const p = gun.trail.pts[n - 1].b, d = _bl.a.copy(p).sub(gun.trail.pts[n - 2].b);
    if (d.lengthSq() > 1e-4) spawnMeltSparks(p, d.normalize(), BLADE_DRIP_SPARKS, 0.35, [6, 20], [0.12, 0.34], 0.032);
  }
}
function clearBladeTrails() { for (const t of bladeTrails) { t.pts.length = 0; t.owner = null; t.mesh.visible = false; } clearMeleeFx(); clearMoveFx(); clearBoostFx(); }
function catmull(out, p, x) {
  const x2 = x * x, x3 = x2 * x;
  return out.set(0, 0, 0).addScaledVector(p[0], 0.5 * (-x3 + 2 * x2 - x)).addScaledVector(p[1], 0.5 * (3 * x3 - 5 * x2 + 2)).addScaledVector(p[2], 0.5 * (-3 * x3 + 4 * x2 + x)).addScaledVector(p[3], 0.5 * (x3 - x2));
}
function updateBladeTrails(dt) {
  updateMeleeFx(dt);   // 三日月・命中・杭の発射（14d-melee-fx.js）
  updateMoveFx(dt);    // 着地の衝撃・風圧（14e-move-fx.js）
  updateBoostFx(dt);   // ブーストの点火（14f-boost-fx.js）
  const base = bmHex('orange-500'), cr = (base >> 16) / 255, cg = ((base >> 8) & 255) / 255, cb = (base & 255) / 255;
  for (const t of bladeTrails) {
    if (!t.owner) continue;
    for (const p of t.pts) p.age += dt;
    while (t.pts.length && t.pts[0].age >= BLADE_TRAIL_TIME) t.pts.shift();
    if (t.pts.length < 2) { t.mesh.visible = false; if (!t.pts.length) t.owner = null; continue; }
    const P = t.mesh.geometry.attributes.position, C = t.mesh.geometry.attributes.color, n = t.pts.length, at = (i) => t.pts[Math.min(n - 1, Math.max(0, i))];
    let v = 0;
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < BLADE_TRAIL_SUB + (i === n - 2 ? 1 : 0); j++) {
      const x = j / BLADE_TRAIL_SUB, q = [at(i - 1), at(i), at(i + 1), at(i + 2)], a = catmull(_bl.a, q.map((o) => o.a), x), b = catmull(_bl.b, q.map((o) => o.b), x);
      const f = Math.max(0, 1 - (q[1].age + (q[2].age - q[1].age) * x) / BLADE_TRAIL_TIME), k = BLADE_TRAIL_ALPHA * f * f * (q[1].k + (q[2].k - q[1].k) * x);
      for (const [u, w, h] of [[0, 0, 0], [0.62, 0.45, 0.12], [1, 1, 0.7]]) {      // 根元は薄く、先ほど明るい
        P.setXYZ(v, a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u);
        C.setXYZ(v, (cr + (1 - cr) * h) * w * k, (cg + (1 - cg) * h) * w * k, (cb + (1 - cb) * h) * w * k);
        v++;
      }
    }
    P.needsUpdate = C.needsUpdate = true;
    t.mesh.geometry.setDrawRange(0, (v / 3 - 1) * 12);
    t.mesh.visible = true;
  }
}
