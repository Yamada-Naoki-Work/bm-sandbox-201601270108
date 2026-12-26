// ============================================================================
// 14d-melee-fx.js
// 近接攻撃（プラズマブレード BL・パイルバンカー PB）の派手なエフェクト（見た目だけ。ダメージ・当たり・時間は 11h-melee.js のまま）
//  - 振り: spawnBladeCrescent … 刃の通り道に沿って走る大きな三日月（左下 → 正面 → 右上）。刃の軌跡と散る火花は 05j-blade-weapon.js
//  - 命中: spawnMeleeHit … BL＝切り口の一閃と溶けた火花、PB＝相手を突き抜ける火柱・衝撃波・砂煙
//  - 杭の発射: spawnPileFire … 砲口の爆炎・前へ飛ぶ3つの衝撃波・後ろへの排気（05i-weapon-models.js から。空振りでも出る）
//  - 部品はすべて起動時に作る使い回し（MFX）。自機・ライバル機・対人VS の相手・エフェクトビューワーで共通
// 主な定義: MFX, spawnBladeCrescent, spawnMeleeHit, spawnPileFire, updateMeleeFx, clearMeleeFx
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const MELEE_FX = WEAPON_SIZE;          // エフェクトの大きさ（倍率）。武器の大きさ（05i）に合わせる。下の数値は倍率 1 のときの値で、板・輪・三日月・火花の速さと離れ方に掛かる
const CRESCENT_R = 5.8 * MELEE_FX;     // 三日月の外側の半径（m）
const CRESCENT_TILT = 0.42;            // 右上がりの傾き（rad）
const CRESCENT_CHOP = -1.12;           // 連続技の振り下ろし: 上から下への傾き（rad）
const CRESCENT_FROM = 3.75, CRESCENT_TO = 0.05;   // 始まりと終わりの角度（rad。0＝右、π/2＝正面、π＝左）
const CRESCENT_SWEEP = 0.085;          // 端から端まで走る時間（秒）
const CRESCENT_FADE = 0.3;             // 走り終わってから消えるまで（秒）
const MELEE_HIT_SHAKE = { BL: 0.7, PB: 1.25 };   // 当てた側（自機）のカメラの揺れ（被弾の揺れと同じ単位）
const PILE_FIRE_SHAKE = 0.5;
const CRESCENT_N = 44;
const MELEE_GAIN = 1.9;                // ブレード・杭の光の輝度の倍率（1 を超えると、白熱した部分が広がる）
const CRESCENT_GAIN = 2.2;             // 三日月の輝度の倍率
const CRESCENT_HALO = 0.75;            // 三日月の面と直交する光の幅（m）。後ろのカメラから見ても、線ではなく光る帯に見えるように

// 一閃の模様: 細長い光の筋（中心は白、縁は橙、両端は尖って消える）
function createMeleeSlashTexture() {
  const W = 256, H = 32, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  for (let x = 0; x < W; x++) {
    const u = Math.abs(x / (W - 1) * 2 - 1), half = (H / 2) * Math.pow(1 - u, 0.8), a = Math.pow(1 - u, 0.5);
    if (half < 0.2) continue;
    const gr = g.createLinearGradient(0, H / 2 - half, 0, H / 2 + half);
    gr.addColorStop(0, 'rgba(255,90,10,0)'); gr.addColorStop(0.28, `rgba(255,140,40,${0.55 * a})`); gr.addColorStop(0.42, `rgba(255,250,235,${a})`);
    gr.addColorStop(0.58, `rgba(255,250,235,${a})`); gr.addColorStop(0.72, `rgba(255,140,40,${0.55 * a})`); gr.addColorStop(1, 'rgba(255,90,10,0)');
    g.fillStyle = gr;
    g.fillRect(x, H / 2 - half, 1, half * 2);
  }
  return new THREE.CanvasTexture(c);
}
const MFX = (() => {
  const add = (o, order) => { o.visible = false; o.renderOrder = order; scene.add(o); return o; };
  const mat = (K, map) => new K({ map, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const tex = { slash: createMeleeSlashTexture(), star: muzzleStarTex, glow: frictionFlashTex, ring: getSonicBoomTexture() }, plane = new THREE.PlaneGeometry(2, 2);
  return {
    tex,
    crescents: Array.from({ length: 3 }, () => {
      const g = new THREE.BufferGeometry(), idx = [];
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((CRESCENT_N + 1) * 27), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array((CRESCENT_N + 1) * 27), 3));
      for (let i = 0; i < CRESCENT_N; i++) for (const j of [0, 1, 2, 4, 5, 6, 7]) { const q = i * 9 + j; idx.push(q, q + 1, q + 9, q + 1, q + 10, q + 9); }
      g.setIndex(idx);
      const mesh = add(new THREE.Mesh(g, makeBladeLightMaterial()), 6);
      mesh.material.opacity = 1; mesh.frustumCulled = false; mesh.name = 'melee_crescent';
      return { mesh, on: false, t: 0, m: null };
    }),
    sprites: Array.from({ length: 18 }, () => ({ mesh: add(new THREE.Sprite(mat(THREE.SpriteMaterial, tex.glow)), 7), on: false, t: 0 })),
    rings: Array.from({ length: 10 }, () => ({ mesh: add(new THREE.Mesh(plane, mat(THREE.MeshBasicMaterial, tex.ring)), 6), on: false, t: 0 }))
  };
})();
const _mfx = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), z: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0) };
function isMeleeFxPart(o) { return MFX.crescents.some((x) => x.mesh === o) || MFX.sprites.some((x) => x.mesh === o) || MFX.rings.some((x) => x.mesh === o); }
function getMfxSlot(list) { return list.find((x) => !x.on) || list.reduce((a, b) => (a.t - a.delay > b.t - b.delay ? a : b)); }

// 光の板。size: [初め, 終わり]（m）、aspect: 縦横比（幅 = size、高さ = size × aspect の初めと終わり）、dir: 模様の横軸を合わせる向き（ワールド）、vel: 動く速さ
function spawnMfxSprite(key, pos, size, life, o = {}) {
  const s = getMfxSlot(MFX.sprites);
  Object.assign(s, { on: true, t: 0, life, size: size.map((v) => v * MELEE_FX), aspect: o.aspect || [1, 1], delay: o.delay || 0, alpha: o.alpha ?? 1, pow: o.pow || 1.6, dir: o.dir ? (s.dir || new THREE.Vector3()).copy(o.dir) : null, vel: o.vel ? o.vel.clone() : null });
  s.mesh.position.copy(pos);
  s.mesh.material.map = MFX.tex[key];
  s.mesh.material.color.setHex(o.color ?? 0xffffff);
  s.mesh.material.rotation = o.dir ? 0 : fxRandom() * Math.PI;
  s.mesh.material.opacity = 0; s.mesh.visible = false;
  return s;
}
function spawnMeleeLight(key, pos, size, life, o = {}) { return spawnMfxSprite(key, pos, size, life, { ...o, alpha: (o.alpha ?? 1) * MELEE_GAIN }); }      // ブレード・杭の光
// 向きのある衝撃波の輪（dir に垂直）。speed: dir へ進む速さ
function spawnMfxRing(pos, dir, size, life, o = {}) {
  const s = getMfxSlot(MFX.rings);
  Object.assign(s, { on: true, t: 0, life, size: size.map((v) => v * MELEE_FX), delay: o.delay || 0, alpha: o.alpha ?? 1, vel: dir.clone().multiplyScalar((o.speed || 0) * MELEE_FX) });
  s.mesh.position.copy(pos);
  s.mesh.quaternion.setFromUnitVectors(_mfx.z, dir);
  s.mesh.material.color.setHex(o.color ?? 0xffffff);
  s.mesh.material.opacity = 0; s.mesh.visible = false;
}
// 火花の束: dir を中心に spread（0＝まっすぐ、1＝ほぼ全方向）で飛ぶ。溶けた金属なので、重力で落ちて地面で跳ねる
function spawnMeltSparks(pos, dir, n, spread, speed, life, width, straight = false) {
  const groundY = getGroundHeightAt(pos.x, pos.z);
  for (let i = 0; i < n; i++) {
    if (frictionSparks.length >= MAX_FRICTION_SPARKS) frictionSparks.shift();
    const u = fxRandom() * 2 - 1, th = fxRandom() * Math.PI * 2, h = Math.sqrt(1 - u * u), v = (speed[0] + (speed[1] - speed[0]) * fxRandom()) * MELEE_FX;
    let x = dir.x + Math.cos(th) * h * spread, y = dir.y + u * spread, z = dir.z + Math.sin(th) * h * spread;
    const l = Math.hypot(x, y, z) || 1, maxLife = life[0] + (life[1] - life[0]) * fxRandom();
    frictionSparks.push({ x: pos.x, y: pos.y, z: pos.z, vx: x / l * v, vy: y / l * v, vz: z / l * v, groundY, heat: 0.92 + fxRandom() * 0.08, width: width * (0.6 + fxRandom() * 0.8), streakScale: 0.045, waitRender: true, noGravity: straight, life: maxLife, maxLife });
  }
}
function shakeForMelee(k) { hitFeedback.shake = Math.max(hitFeedback.shake, k); }

// ---------------------------------------------------------------- 振り（刃が届く直前から。空振りでも出る）
// chop: 連続技の振り下ろし（反対の向きへ、上から下へ走る）
function spawnBladeCrescent(m, yaw, right = false, chop = false) {
  if (worldFxMuted) return;
  const s = getMfxSlot(MFX.crescents);
  Object.assign(s, { on: true, t: 0, delay: 0, m, yaw, right: chop ? !right : right, tilt: chop ? CRESCENT_CHOP : CRESCENT_TILT, up: chop ? 1.0 : 0.25 });
}
function updateCrescent(s, dt) {
  s.t += dt;
  const u = s.t / CRESCENT_SWEEP, fade = s.t <= CRESCENT_SWEEP ? 1 : 1 - (s.t - CRESCENT_SWEEP) / CRESCENT_FADE;
  if (fade <= 0) { s.on = false; s.mesh.visible = false; return; }
  const head = Math.min(1, u), P = s.mesh.geometry.attributes.position, C = s.mesh.geometry.attributes.color, side = s.right ? -1 : 1;
  const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), rx = -fz * side, rz = fx * side, ct = Math.cos(s.tilt), st = Math.sin(s.tilt), R = CRESCENT_R * (1 + 0.12 * Math.max(0, u - 1) / 3);
  for (let i = 0, v = 0; i <= CRESCENT_N; i++) {
    const q = i / CRESCENT_N, a = CRESCENT_FROM + (CRESCENT_TO - CRESCENT_FROM) * q, ca = Math.cos(a), sa = Math.sin(a), thick = Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + q * 0.94)), 0.7) * (0.25 + 0.75 * fade);
    const age = Math.max(0, head - q), k = q > head ? 0 : fade * (0.25 + 0.75 * Math.pow(1 - age, 1.4));
    for (const [r, cr, cg, cb] of [[1 - 0.46 * thick, 0, 0, 0], [1 - 0.2 * thick, 1, 0.4, 0.08], [1 - 0.03 * thick, 1.6, 1.35, 1], [1 + 0.07 * thick, 0, 0, 0]]) {
      const x = ca * R * r, z = sa * R * r;
      P.setXYZ(v, rx * x * ct + fx * z, x * st, rz * x * ct + fz * z);
      C.setXYZ(v, cr * k * CRESCENT_GAIN, cg * k * CRESCENT_GAIN, cb * k * CRESCENT_GAIN);
      v++;
    }
    const x = ca * R * (1 - 0.05 * thick), z = sa * R * (1 - 0.05 * thick);
    for (const [h, cr, cg, cb] of [[-1, 0, 0, 0], [-0.22, 0.5, 0.2, 0.05], [0, 1.4, 1, 0.6], [0.22, 0.5, 0.2, 0.05], [1, 0, 0, 0]]) {
      const w = h * CRESCENT_HALO * thick;
      P.setXYZ(v, rx * x * ct + fx * z + st * fz * w, x * st + ct * side * w, rz * x * ct + fz * z - st * fx * w);
      C.setXYZ(v, cr * k, cg * k, cb * k);
      v++;
    }
  }
  P.needsUpdate = C.needsUpdate = true;
  s.mesh.position.set(s.m.pos.x, s.m.pos.y + MESSIAH_CORE_Y + s.up, s.m.pos.z);
  s.mesh.visible = true;
}

// ---------------------------------------------------------------- 命中
// at: 相手の胴の中心、dir: 攻撃の向き（水平）
// a: 攻撃（m.melee）。切り口の向きを、振った向きに合わせる
function spawnMeleeHit(weapon, at, dir, local = false, a = null) {
  if (worldFxMuted) return;
  const p = _mfx.a.copy(at).addScaledVector(dir, -0.9), tilt = a && a.combo ? CRESCENT_CHOP : CRESCENT_TILT, sw = a && (a.arm === 'RIGHT') !== a.combo ? -1 : 1, cut = _mfx.b.set(-dir.z * Math.cos(tilt) * sw, Math.sin(tilt), dir.x * Math.cos(tilt) * sw).normalize();   // 切り口の向き（右上がり）
  if (local) shakeForMelee(MELEE_HIT_SHAKE[weapon] || 0.7);
  playMechSound(weapon === 'PB' ? 'pileHit' : 'bladeHit', local ? mech : at.clone(), a && a.combo ? 1.15 : 1);   // 当たったときだけの音（振る音は blade・pile）
  if (weapon === 'PB') {
    const g = getGroundHeightAt(at.x, at.z), back = _mfx.c.copy(at).addScaledVector(dir, 1.0);
    spawnMeleeLight('star', p, [6.5, 8.5], 0.12, { pow: 1.2 });
    spawnMeleeLight('glow', p, [5, 8], 0.26, { color: 0xffa040 });
    spawnMeleeLight('slash', back.clone().addScaledVector(dir, 3.2 * MELEE_FX), [9, 14], 0.2, { aspect: [0.16, 0.05], dir });       // 突き抜けた火柱
    spawnMfxRing(p, dir, [1, 6.5], 0.3, { color: 0xffe2b0 });
    spawnMfxRing(back, dir, [0.6, 4.6], 0.34, { delay: 0.04, speed: 9, color: 0xffb060 });
    spawnMeltSparks(back, dir, 70, 0.42, [16, 46], [0.22, 0.6], 0.055);      // 背中側へ抜ける火花
    spawnMeltSparks(p, dir.clone().negate(), 26, 0.95, [8, 22], [0.15, 0.4], 0.045);
    spawnParticles(back, dir.clone().multiplyScalar(9 * MELEE_FX).setY(3), bmHex('slate-700'), 14, 7);   // 装甲の破片
    if (at.y - g < 4) spawnBlastGroundDust(at.x, g, at.z, 2.0 * MELEE_FX, getSurfaceInfoAt(at.x, g, at.z).dustHex);
    startExplosionLight(p, 6);
  } else {
    spawnMeleeLight('slash', p, [13, 15], 0.22, { aspect: [0.16, 0.012], dir: cut, pow: 0.9 });      // 一閃
    spawnMeleeLight('slash', at, [6, 7.5], 0.42, { aspect: [0.1, 0.02], dir: cut, alpha: 0.8, color: 0xff8a30 });   // 赤熱した切り口が残る
    spawnMeleeLight('star', p, [6, 7.5], 0.1, { pow: 1.2 });
    spawnMeleeLight('glow', p, [3.6, 6], 0.24, { color: 0xff8830 });
    spawnMfxRing(p, dir, [0.8, 4.2], 0.24, { alpha: 0.6, color: 0xffc080 });
    spawnMeltSparks(p, cut, 48, 0.3, [14, 38], [0.2, 0.55], 0.05);           // 刃の抜ける向きへ
    spawnMeltSparks(p, cut.clone().negate(), 16, 0.4, [8, 20], [0.15, 0.4], 0.04);
    startExplosionLight(p, 5);
  }
}

// ---------------------------------------------------------------- 杭の発射。p: 杭の先のあたり、d: 打つ向き、tail: 武器の後ろ
function spawnPileFire(p, d, tail, m) {
  spawnMuzzleFlash(p, d, 30 * MELEE_FX * MELEE_FX).maxLife = 0.075;
  spawnMeleeLight('glow', p, [3, 5.5], 0.2, { color: 0xff9a3c });
  spawnMeleeLight('slash', p.clone().addScaledVector(d, 1.6 * MELEE_FX), [5.5, 8], 0.14, { aspect: [0.24, 0.05], dir: d });   // 前へ伸びる爆炎
  for (let i = 0; i < 3; i++) spawnMfxRing(p.clone().addScaledVector(d, i * 0.9 * MELEE_FX), d, [0.5, 3.6 - i * 0.7], 0.26, { delay: i * 0.03, speed: 7, alpha: 1 - i * 0.2, color: i ? 0xffd9a0 : 0xffffff });
  spawnMeltSparks(p, d, 30, 0.35, [18, 44], [0.12, 0.34], 0.045);
  // 燃焼ガスの排気: 後ろへ炎と煙
  const b = d.clone().negate();
  spawnMeleeLight('slash', tail.clone().addScaledVector(b, 0.9 * MELEE_FX), [3.4, 5], 0.18, { aspect: [0.3, 0.08], dir: b, color: 0xffb070 });
  spawnMeltSparks(tail, b, 18, 0.5, [8, 20], [0.12, 0.3], 0.035);
  // 踏みしめた足もとの砂煙
  const g = getGroundHeightAt(m.pos.x, m.pos.z);
  if (m.isGrounded && m.pos.y - g < 1.5) spawnBlastGroundDust(m.pos.x, g, m.pos.z, 1.0 * MELEE_FX, getSurfaceInfoAt(m.pos.x, g, m.pos.z).dustHex);
  if (m.isLocal) shakeForMelee(PILE_FIRE_SHAKE);
}

// 1刻みごと（05j の updateBladeTrails から）
function updateMeleeFx(dt) {
  for (const s of MFX.crescents) if (s.on) updateCrescent(s, dt);
  const e = fxCamMatrix.elements;
  for (const list of [MFX.sprites, MFX.rings]) for (const s of list) {
    if (!s.on) continue;
    const u = Math.max(0, s.t - s.delay) / s.life, o = s.mesh, waiting = s.t < s.delay;
    s.t += dt;
    if (u >= 1) { s.on = false; o.visible = false; continue; }
    o.visible = !waiting;
    if (waiting) continue;
    const ease = 1 - Math.pow(1 - u, 3), z = s.size[0] + (s.size[1] - s.size[0]) * ease;
    if (s.vel) o.position.addScaledVector(s.vel, dt * (1 - u));
    if (list === MFX.rings) { o.scale.setScalar(z); o.material.opacity = s.alpha * (1 - u) * (1 - u); continue; }
    const asp = s.aspect[0] + (s.aspect[1] - s.aspect[0]) * u;
    o.scale.set(z, z * asp, 1);
    if (s.dir) o.material.rotation = Math.atan2(s.dir.x * e[4] + s.dir.y * e[5] + s.dir.z * e[6], s.dir.x * e[0] + s.dir.y * e[1] + s.dir.z * e[2]);   // 画面の上での向き
    o.material.opacity = s.alpha * Math.pow(1 - u, s.pow);
  }
}
function clearMeleeFx() { for (const l of [MFX.crescents, MFX.sprites, MFX.rings]) for (const s of l) { s.on = false; s.t = 0; s.mesh.visible = false; } }
