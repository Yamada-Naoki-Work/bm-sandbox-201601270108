// ============================================================================
// 14f-boost-fx.js
// ブーストに点火した瞬間のエフェクト（見た目だけ。速さ・ブースト消費は変えない）
//  - 推力が急に変わった瞬間（m.thrusterKickSerial。14-simulation.js の updateThrusterFlames から）に、噴いている噴射口ごとに1回
//  - 噴射口に付いて動く: 白熱の噴流・点火の光芒。その場に残る: 火球・衝撃波の輪・光の筋・地面を後ろへ吹き飛ばす粉じん。まわりも照らす
//  - 大きさは推力の変化（kick）と、その噴射口が受け持つ割合に比例。自機・ライバル機・対人VS の相手で共通
// 主な定義: BOOST_FX, spawnThrusterIgnition, updateBoostFx, clearBoostFx
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const IGNITE_MIN = 0.3;                // この強さ（kick）より弱い変化では出さない
const IGNITE_PLUME = [9.5, 3.4];       // 噴流の長さと太さ（m。強さ 1 の背中の噴射口1つ）
const IGNITE_PLUME_LIFE = 0.18;
const IGNITE_STAR = 6;                 // 点火の光芒の大きさ（m）
const IGNITE_STAR_LIFE = 0.075;
const IGNITE_FACING = 0.72;            // カメラへ向かって噴くとき（前へのブースト）に薄くする割合。自機を隠さないため
const IGNITE_BALL = [3, 6.5];          // その場に残る火球の大きさ（m。出た瞬間 → 消えるとき）
const IGNITE_BALL_LIFE = 0.32;
const IGNITE_SIDE = 0.55;              // 肩・脹脛の小型スラスターの割合
const IGNITE_LIGHT = 5.5;              // まわりを照らす強さ（爆発の光の半径と同じ単位）

function createPlumeTexture() {        // 噴流: 左端が噴射口。白い芯 → 青白 → 橙の尾へ、なめらかに細くなって消える
  const W = 256, H = 96, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), im = g.createImageData(W, H);
  for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) {
    const u = x / (W - 1), v = Math.abs(y / (H - 1) * 2 - 1), w = 0.12 + 0.8 * Math.pow(Math.min(1, u / 0.22), 0.6) * Math.pow(1 - u, 0.75);
    const r = v / w, soft = Math.exp(-r * r * 2.6) * Math.max(0, 1 - Math.pow(v, 6)), core = Math.exp(-r * r * 14), along = Math.min(1, u / 0.05) * Math.pow(1 - u, 1.1), k = (y * W + x) * 4;
    const a = Math.min(1, soft * along * 1.25), hot = Math.min(1, core * 1.2 + 0.25 * (1 - u));
    im.data[k] = 255 * Math.min(1, 0.62 + 0.38 * hot + u * 0.5); im.data[k + 1] = 255 * Math.min(1, 0.8 + 0.2 * hot - u * 0.42 * (1 - core)); im.data[k + 2] = 255 * Math.max(0, 1 - u * 0.9 * (1 - core * 0.6)); im.data[k + 3] = 255 * a;
  }
  g.putImageData(im, 0, 0);
  return new THREE.CanvasTexture(c);
}
const BOOST_FX = (() => {
  const tex = { plume: createPlumeTexture(), star: muzzleStarTex, ball: frictionFlashTex };
  return { tex, list: Array.from({ length: 24 }, () => {
    const mesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.ball, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    mesh.visible = false; mesh.renderOrder = 7; scene.add(mesh);
    return { mesh, on: false, t: 0, life: 1, dir: new THREE.Vector3(), vel: new THREE.Vector3() };
  }) };
})();
const _ig = { p: new THREE.Vector3(), d: new THREE.Vector3(), q: new THREE.Quaternion(), hot: new THREE.Color(0xeaf6ff), cool: new THREE.Color(0xff8a2c) };
function isBoostFxPart(o) { return BOOST_FX.list.some((s) => s.mesh === o); }
function takeBoostFx(kind, cone, size, life, alpha) {
  const s = BOOST_FX.list.find((q) => !q.on) || BOOST_FX.list.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
  Object.assign(s, { on: true, t: 0, kind, cone, size, life, alpha });
  s.mesh.position.copy(_ig.p); s.dir.copy(_ig.d); s.vel.set(0, 0, 0);
  s.mesh.material.map = BOOST_FX.tex[kind]; s.mesh.material.rotation = kind === 'star' ? fxRandom() * Math.PI : 0; s.mesh.material.opacity = 0; s.mesh.visible = false;
  s.mesh.material.depthTest = kind !== 'ball';      // 火球は地面で直線に切れないように、奥行きを見ない
  return s;
}
function readNozzle(cone) {            // 噴射口の位置 _ig.p と、噴く向き _ig.d（ワールド）
  cone.updateWorldMatrix(true, false);
  _ig.p.setFromMatrixPosition(cone.matrixWorld);
  _ig.d.set(0, 1, 0).applyQuaternion(cone.getWorldQuaternion(_ig.q));
}
// 点火の予約。噴射口の位置は機体の姿勢が決まってからでないと1刻み古いので、同じ刻みの最後（updateBoostFx）で出す
const boostIgnitions = [];
function queueThrusterIgnition(m, rig, kick, exhaust, back, shares) {
  if (!worldFxMuted && kick >= IGNITE_MIN) boostIgnitions.push([m, rig, kick, exhaust.clone(), back, shares]);
}
// kick: 推力の変化の強さ（0〜1.6）、exhaust: 排気の向き（ワールド）、back: 背中の強さの割合、shares: 小型スラスターごとの割合
function spawnThrusterIgnition(m, rig, kick, exhaust, back, shares) {
  if (worldFxMuted || kick < IGNITE_MIN || m.isDestroyed) return;
  const K = Math.min(1.35, 0.35 + 0.75 * kick), jets = [...rig.backThrusters.map((t) => [t, K * back, true]), ...rig.shoulderThrusters.map((t, i) => [t, K * IGNITE_SIDE * shares[i], false])];
  let bx = 0, by = 0, bz = 0, n = 0;
  for (const [t, k, main] of jets) {
    if (k < 0.16) continue;
    readNozzle(t.cone);
    bx += _ig.p.x * k; by += _ig.p.y * k; bz += _ig.p.z * k; n += k;
    takeBoostFx('plume', t.cone, [IGNITE_PLUME[0] * k, IGNITE_PLUME[1] * k], IGNITE_PLUME_LIFE, 1);
    takeBoostFx('star', t.cone, [IGNITE_STAR * k, IGNITE_STAR * k * 0.7], IGNITE_STAR_LIFE, 1);
    if (main) spawnMfxRing(_ig.p.clone().addScaledVector(_ig.d, 0.6), _ig.d, [0.5, 3.4 * k], 0.22, { speed: 9, alpha: 0.75, color: 0xd6ecff });
    spawnMeltSparks(_ig.p, _ig.d, Math.round((main ? 14 : 5) * k), 0.22, [18, 40], [0.1, 0.26], 0.035, true);
  }
  if (!n) return;
  // その場に残る火球: 機体が飛び出した跡に、炎のかたまりが置き去りになる
  _ig.p.set(bx / n, by / n, bz / n).addScaledVector(exhaust, 1.4); _ig.d.copy(exhaust);
  takeBoostFx('ball', null, [IGNITE_BALL[0] * K, IGNITE_BALL[1] * K], IGNITE_BALL_LIFE, 0.8).vel.copy(exhaust).multiplyScalar(7);
  if (explosionLights.some((e) => !e.active)) startExplosionLight(_ig.p, IGNITE_LIGHT * K);      // 本物の爆発の光は横取りしない
  // 地面の粉じんを、排気の向きへ扇形に吹き飛ばす（真下へ噴くときは四方へ）
  const G = getFxGround(m.pos.x, m.pos.y, m.pos.z), h = m.pos.y - G.y, near = THREE.MathUtils.clamp(1 - h / 4, 0, 1), C = FX_GROUND[G.mat], gy = G.y, mat = G.mat;
  if (near > 0.1) {
    const hex = getFxDustHex(mat, m.pos.x, G.floor, m.pos.z), flat = Math.hypot(exhaust.x, exhaust.z), a0 = Math.atan2(exhaust.x, exhaust.z), cnt = Math.round(14 * K * near);
    for (let i = 0; i < cnt; i++) {
      const a = a0 + (fxRandom() - 0.5) * (flat > 0.5 ? 1.5 : Math.PI * 2), dx = Math.sin(a), dz = Math.cos(a), v = (12 + 16 * fxRandom()) * K, z0 = 0.7 + 0.5 * fxRandom();
      spawnMovePuff(m.pos.x + dx * 1.3, gy + 0.3, m.pos.z + dz * 1.3, dx * v, 0.8 + 1.6 * fxRandom(), dz * v, z0, z0 + 2.4 + 2 * fxRandom(), 0.5 + 0.35 * fxRandom(), Math.min(0.9, C.puff * 1.1) * near, hex);
      if (i % 3 === 0 && mat !== 'METAL') spawnMoveChips(m.pos.x + dx * 1.3, gy, m.pos.z + dz * 1.3, 1, C.chip, 9 * K, 3.5, 0.08, 0.3);
    }
  }
}
// 1刻みごと（05j の updateBladeTrails から）
function updateBoostFx(dt) {
  for (const a of boostIgnitions.splice(0)) spawnThrusterIgnition(...a);
  const e = camera.matrixWorld.elements;
  for (const s of BOOST_FX.list) {
    if (!s.on) continue;
    const u = s.t / s.life, o = s.mesh, M = o.material;
    s.t += dt;
    if (u >= 1) { s.on = false; s.cone = null; o.visible = false; continue; }
    o.visible = true;
    if (s.cone) { readNozzle(s.cone); o.position.copy(_ig.p); s.dir.copy(_ig.d); }     // 噴射口に付いて動く
    const face = Math.max(0, s.dir.x * e[8] + s.dir.y * e[9] + s.dir.z * e[10]), thin = 1 - IGNITE_FACING * face * face * Math.min(1, u * 5);     // 出た瞬間だけは薄くしない
    if (s.kind === 'plume') {        // 一気に伸びて、細くなりながら消える
      const len = s.size[0] * (0.72 + 0.28 * Math.min(1, u * 4)) * (1 - 0.35 * u), wid = s.size[1] * (1 - 0.75 * u);
      const px = s.dir.x * e[0] + s.dir.y * e[1] + s.dir.z * e[2], py = s.dir.x * e[4] + s.dir.y * e[5] + s.dir.z * e[6], seen = Math.max(0.3, Math.hypot(px, py));   // カメラへ向かって噴くときは短く見える
      M.rotation = Math.atan2(py, px); o.scale.set(len * seen, wid, 1);
      o.position.addScaledVector(s.dir, len * 0.5);
      M.color.copy(_ig.hot).lerp(_ig.cool, u * u); M.opacity = s.alpha * Math.pow(1 - u, 0.9) * thin;
    } else if (s.kind === 'star') {
      o.position.addScaledVector(s.dir, 0.35); o.scale.setScalar(s.size[0] + (s.size[1] - s.size[0]) * u); M.color.copy(_ig.hot); M.opacity = s.alpha * (1 - u * u) * (1 - 0.3 * face);
    } else {
      o.position.addScaledVector(s.vel, dt * (1 - u)); o.scale.setScalar(s.size[0] + (s.size[1] - s.size[0]) * (1 - (1 - u) * (1 - u)));
      M.color.copy(_ig.hot).lerp(_ig.cool, Math.min(1, u * 1.8)); M.opacity = s.alpha * Math.pow(1 - u, 1.7) * thin;
    }
  }
}
function clearBoostFx() { boostIgnitions.length = 0; for (const s of BOOST_FX.list) { s.on = false; s.cone = null; s.mesh.visible = false; } }
