// ============================================================================
// 14e-move-fx.js
// 機体の動きが周りの物に起こすエフェクト（見た目だけ。当たり・速さ・ダメージは変えない）
//  - 着地の衝撃: spawnLandingImpact … 落ちてきた速さで強さが、足もとの材質で中身（粉じん・破片・火花・ひび・水柱）が変わる
//  - 風圧: updateMoveWind … 高速で動く機体のそばの地面・壁に、粉じんを巻き上げる気流と、面に沿って流れる風の筋を出す
//  - どちらも 05-mech-rig.js の applyStepLift から毎刻み呼ぶ＝自機・ライバル機・対人VS の相手・ビューワーで共通
// 材質（getFxGround）: CONCRETE・ASPHALT・METAL・EARTH・WATER。建物などの箱の材質は obstacles の fx（02e の addTokyoCollider の opts.fx）
// 主な定義: MOVE_FX, getFxGround, spawnLandingImpact, updateMoveWind, updateMoveFx, clearMoveFx
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const LAND_FX_MIN = 5, LAND_FX_FULL = 30;       // 着地の落ちる速さ（m/秒）: 出始め・最大。普通のジャンプは約15、射出は約40
const LAND_CRACK_MIN = 0.5;                     // この強さから、硬い地面にひびが残る（落ちる速さ 17.5。1回のジャンプでは出ない）
const LAND_CRACK_LIFE = 6;                      // ひびが消えるまで（秒）
const WIND_MIN = 15, WIND_FULL = 32;            // 風圧の速さ（m/秒）: 出始め・最大。前ブーストは 27.5
const WIND_GROUND_H = 4.5;                      // 地面からこの高さまで、足もとの地面に風が当たる（m）
const WIND_WALL_D = 3.6;                        // 機体の中心から壁までの距離がこれ以下なら、壁に風が当たる（m）
const WIND_PUFF_RATE = 60, WIND_STREAK_RATE = 34;   // 1秒に出す数（最大の強さのとき）
// 材質ごとの見た目。dust: 粉じんの色、chip: 破片の色、puff: 粉じんの濃さ、chips・sparks: 着地の数（弱い着地, 最大で足す数）
const FX_GROUND = {
  CONCRETE: { dust: 0xd2cfc8, chip: 0xa8a7a2, puff: 0.72, chips: [6, 34], sparks: [3, 16], crack: 0x15171a, wind: 0.85 },
  ASPHALT: { dust: 0xbab7b0, chip: 0x34373b, puff: 0.66, chips: [6, 30], sparks: [4, 22], crack: 0x050607, wind: 0.8 },
  METAL: { dust: 0x9aa4ae, chip: 0x6b7178, puff: 0.24, chips: [0, 4], sparks: [20, 80], crack: 0, wind: 0.35 },
  EARTH: { dust: 0xb99d78, chip: 0x6d5a46, puff: 0.85, chips: [12, 48], sparks: [0, 0], crack: 0, wind: 1 },
  WATER: { dust: 0xdfeef5, chip: 0xcfe6f2, puff: 0.5, chips: [18, 64], sparks: [0, 0], crack: 0, wind: 0.85 }
};

function createWindStreakTexture() {      // 面に沿って流れる風: 細い筋の束（横へ流れ、両端は消える）
  const W = 256, H = 64, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  for (const [y, w, x0, x1, a] of [[8, 3, 0.1, 0.8, 0.7], [20, 5, 0, 1, 1], [32, 14, 0.05, 0.95, 0.35], [42, 4, 0.25, 1, 0.9], [55, 3, 0, 0.7, 0.7]]) {
    const gr = g.createLinearGradient(x0 * W, 0, x1 * W, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.65, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x0 * W, y - w / 2, (x1 - x0) * W, w);
  }
  return new THREE.CanvasTexture(c);
}
function createLandCrackTexture() {       // 着地点から放射状に走るひび。形は決まった並び
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const soft = g.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S * 0.3);
  soft.addColorStop(0, 'rgba(255,255,255,0.75)'); soft.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = soft; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#ffffff'; g.lineCap = 'round';
  const line = (x, y, a, len, w) => {
    while (len > 0 && w > 0.4) {
      const l = 8 + rnd() * 12, nx = x + Math.cos(a) * l, ny = y + Math.sin(a) * l;
      g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
      if (rnd() < 0.3) line(nx, ny, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.6), len * 0.45, w * 0.6);
      x = nx; y = ny; a += (rnd() - 0.5) * 0.7; len -= l; w *= 0.86;
    }
  };
  for (let i = 0; i < 11; i++) line(S / 2, S / 2, i / 11 * Math.PI * 2 + rnd() * 0.4, S * (0.3 + rnd() * 0.17), 5.5);
  return new THREE.CanvasTexture(c);
}
const MOVE_FX = (() => {
  const add = (o, order) => { o.visible = false; o.renderOrder = order; scene.add(o); return o; };
  const plane = new THREE.PlaneGeometry(1, 1), streak = createWindStreakTexture(), crack = createLandCrackTexture(), ring = getSonicBoomTexture();
  const flat = (map, extra = {}) => new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, ...extra });
  const pool = (n, f) => Array.from({ length: n }, () => ({ on: false, t: 0, delay: 0, vel: new THREE.Vector3(), mesh: f() }));
  return {
    puffs: pool(80, () => add(new THREE.Sprite(new THREE.SpriteMaterial({ map: frictionDustTex, transparent: true, opacity: 0, depthWrite: false })), 3)),
    streaks: pool(30, () => add(new THREE.Mesh(plane, flat(streak)), 4)),
    rings: pool(8, () => add(new THREE.Mesh(plane, flat(ring)), 4)),
    cracks: pool(4, () => add(new THREE.Mesh(plane, flat(crack, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), 2))
  };
})();
const MOVE_FX_LISTS = Object.values(MOVE_FX);
const _mv = { x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), m: new THREE.Matrix4() };
function isMoveFxPart(o) { return MOVE_FX_LISTS.some((l) => l.some((s) => s.mesh === o)); }
function takeMoveFx(list, x, y, z, life, alpha, color, delay = 0) {
  const s = list.find((q) => !q.on) || list.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
  s.on = true; s.t = 0; s.delay = delay; s.life = life; s.alpha = alpha; s.vel.set(0, 0, 0);
  s.mesh.position.set(x, y, z); s.mesh.material.color.setHex(color); s.mesh.material.opacity = 0; s.mesh.visible = false;
  return s;
}
function spawnMovePuff(x, y, z, vx, vy, vz, size0, size1, life, alpha, color, delay = 0) {
  const s = takeMoveFx(MOVE_FX.puffs, x, y, z, life, alpha, color, delay);
  s.vel.set(vx, vy, vz); s.s0 = size0; s.s1 = size1;
  s.mesh.material.color.multiplyScalar(0.86 + fxRandom() * 0.22);
  s.mesh.material.rotation = fxRandom() * Math.PI * 2;
}
// 面に張り付いた風の筋。(dx,dy,dz): 流れる向き、(nx,ny,nz): 面の外向き（どちらも長さ 1、直角でなくてよい）
function spawnWindStreak(x, y, z, dx, dy, dz, nx, ny, nz, len, wid, speed, life, alpha, color) {
  const s = takeMoveFx(MOVE_FX.streaks, x, y, z, life, alpha, color);
  _mv.x.set(dx, dy, dz); _mv.z.set(nx, ny, nz); _mv.y.crossVectors(_mv.z, _mv.x).normalize(); _mv.x.crossVectors(_mv.y, _mv.z).normalize();
  s.mesh.quaternion.setFromRotationMatrix(_mv.m.makeBasis(_mv.x, _mv.y, _mv.z));
  s.vel.copy(_mv.x).multiplyScalar(speed); s.s0 = len; s.wid = wid;
  return s;
}
function spawnGroundRing(x, y, z, r0, r1, life, alpha, color, delay = 0) {
  const s = takeMoveFx(MOVE_FX.rings, x, y, z, life, alpha, color, delay);
  s.mesh.rotation.set(-Math.PI / 2, 0, 0); s.s0 = r0 * 2; s.s1 = r1 * 2;
}
function spawnMoveChips(x, y, z, n, hex, speed, up, size, spread = 0.7) {
  const base = new THREE.Color(hex);
  for (let i = 0; i < n; i++) {
    if (frictionClods.length >= MAX_FRICTION_CLODS) frictionClods.shift();
    const a = fxRandom() * Math.PI * 2, v = speed * (0.4 + fxRandom() * 0.8), k = 0.7 + fxRandom() * 0.45, life = 0.5 + fxRandom() * 0.5, r = fxRandom() * spread;
    frictionClods.push({ x: x + Math.cos(a) * r, y: y + 0.1, z: z + Math.sin(a) * r, vx: Math.cos(a) * v, vy: up * (0.35 + fxRandom() * 0.75), vz: Math.sin(a) * v, groundY: y, size: size * (0.5 + fxRandom()), angle: fxRandom() * 6.28, spin: (fxRandom() - 0.5) * 14, r: Math.min(1, base.r * k), g: Math.min(1, base.g * k), b: Math.min(1, base.b * k), life, maxLife: life });
  }
}

// ---------------------------------------------------------------- 足もとの面
// (x, z) の、高さ y から下にある面: { y: 面の高さ, mat: 材質, floor: 実際に足が着く高さ, obs }。返す値は使い回し（すぐに読むこと）
const _fxGround = { y: 0, mat: 'CONCRETE', floor: 0, obs: null };
function getFxGround(x, y, z) {
  const G = _fxGround;
  G.floor = getGroundHeightAt(x, z); G.obs = null;
  for (const o of obstacles) if (o.topY > G.floor && o.topY <= y + 0.6 && Math.abs(x - o.x) <= o.halfW + 0.3 && Math.abs(z - o.z) <= o.halfD + 0.3) { G.floor = o.topY; G.obs = o; }
  G.y = G.floor;
  if (G.obs) { G.mat = G.obs.fx || 'CONCRETE'; return G; }
  if (currentAreaKey === 'KAWASAKI' && voxelTerrain.enabled && G.floor < KAWA_CANAL.water - 0.1 && z > KAWA_CANAL.z0 - 2 && z < KAWA_CANAL.z1 + 2) { G.mat = 'WATER'; G.y = KAWA_CANAL.water; return G; }
  if (getSurfaceInfoAt(x, G.floor, z).kind === 'EARTH') { G.mat = 'EARTH'; return G; }
  if (!voxelTerrain.enabled || !voxelTerrain.cellMats) { G.mat = 'CONCRETE'; return G; }
  const n = voxelTerrain.gridCount, c = (v) => Math.max(0, Math.min(n - 1, Math.floor((v + voxelTerrain.halfSpan) / voxelTerrain.cellSize))), id = voxelTerrain.cellMats[c(z) * n + c(x)];
  G.mat = id === 1 || id === 2 ? 'ASPHALT' : 'CONCRETE';
  return G;
}
function getFxDustHex(mat, x, y, z) { return mat === 'EARTH' ? getSurfaceInfoAt(x, y, z).dustHex : FX_GROUND[mat].dust; }

// ---------------------------------------------------------------- 着地の衝撃。fall: 落ちてきた速さ（m/秒）
function spawnLandingImpact(x, y, z, fall, local = false, mat = null) {
  if (worldFxMuted || fall < LAND_FX_MIN) return;
  const G = getFxGround(x, y + 0.3, z), M = mat || G.mat, C = FX_GROUND[M], gy = G.y, onTop = G.obs;
  const s = THREE.MathUtils.clamp((fall - LAND_FX_MIN) / (LAND_FX_FULL - LAND_FX_MIN), 0, 1), q = 0.35 + 0.65 * s, dust = getFxDustHex(M, x, G.floor, z);
  // 地面を這って押し広がる圧力の輪
  spawnGroundRing(x, gy + 0.12, z, 0.8, 2.4 + 5.6 * s, 0.24 + 0.16 * s, 0.4 + 0.55 * s, M === 'METAL' ? 0xffd9a0 : M === 'WATER' ? 0xf2fbff : 0xffffff);
  // 四方へ押し出される粉じん
  const n = Math.round(6 + 14 * s), a0 = fxRandom() * 6.28;
  for (let i = 0; i < n; i++) {
    const a = a0 + i / n * Math.PI * 2 + (fxRandom() - 0.5) * 0.3, v = (5 + 13 * s) * (0.75 + fxRandom() * 0.5), z0 = (0.6 + 0.5 * fxRandom()) * q;
    spawnMovePuff(x + Math.cos(a) * 0.9, gy + 0.3, z + Math.sin(a) * 0.9, Math.cos(a) * v, 0.6 + 1.6 * s * fxRandom(), Math.sin(a) * v, z0, z0 + (1.4 + 2.8 * fxRandom()) * q, 0.45 + 0.6 * s * (0.6 + 0.4 * fxRandom()), C.puff * (0.55 + 0.45 * s), dust);
  }
  spawnMoveChips(x, gy, z, Math.round(C.chips[0] * q + C.chips[1] * s), C.chip, M === 'WATER' ? 3 + 6 * s : 4 + 9 * s, M === 'WATER' ? 5 + 9 * s : 2.5 + 5 * s, M === 'WATER' ? 0.09 : 0.07 + 0.13 * s, 1.1);
  const sparks = Math.round(C.sparks[0] * q + C.sparks[1] * s);
  for (let i = 0; i < sparks; i++) {
    const a = fxRandom() * 6.28, cx = Math.cos(a), cz = Math.sin(a), v = (7 + 17 * s) * (0.5 + fxRandom() * 0.7), life = 0.16 + fxRandom() * (0.16 + 0.24 * s);
    if (frictionSparks.length >= MAX_FRICTION_SPARKS) frictionSparks.shift();
    frictionSparks.push({ x: x + cx * 0.9, y: gy + 0.12, z: z + cz * 0.9, vx: cx * v, vy: (1 + 6 * fxRandom()) * q, vz: cz * v, groundY: gy, heat: 0.85 + fxRandom() * 0.15, width: 0.03 + 0.025 * s, streakScale: 0.04, waitRender: true, life, maxLife: life });
  }
  if (M === 'METAL') for (const d of [-0.6, 0.6]) spawnFrictionFootFlash(x + d, gy, z, q);
  if (M === 'WATER') {          // 水柱と、広がる波紋
    for (let i = 0; i < 4 + 6 * s; i++) spawnMovePuff(x + (fxRandom() - 0.5) * 1.4, gy + 0.3, z + (fxRandom() - 0.5) * 1.4, (fxRandom() - 0.5) * 2.5, (4 + 9 * s) * (0.6 + 0.6 * fxRandom()), (fxRandom() - 0.5) * 2.5, 0.8 * q, (2 + 1.6 * fxRandom()) * q, 0.5 + 0.4 * s, 0.6, C.dust);
    for (let i = 1; i < 3; i++) spawnGroundRing(x, gy + 0.05, z, 0.6, 3 + 5 * s, 0.9, 0.4, 0xdff2fa, i * 0.16);
  } else if (M === 'EARTH' && s > 0.25) {      // 土は上へも舞い上がる
    for (let i = 0; i < 3 + 5 * s; i++) spawnMovePuff(x + (fxRandom() - 0.5) * 1.6, gy + 0.4, z + (fxRandom() - 0.5) * 1.6, (fxRandom() - 0.5) * 3, (2 + 5 * s) * (0.6 + 0.6 * fxRandom()), (fxRandom() - 0.5) * 3, q, 3.4 * q, 0.8 + 0.5 * s, 0.45, dust);
  }
  if (C.crack && s >= LAND_CRACK_MIN) {        // 硬い地面のひび。段差や屋上の縁からはみ出すときは出さない
    const r = 1.1 + 2.1 * s, flat = [[r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dz]) => (onTop ? Math.abs(x + dx - onTop.x) <= onTop.halfW && Math.abs(z + dz - onTop.z) <= onTop.halfD : Math.abs(getGroundHeightAt(x + dx, z + dz) - gy) < 0.08));
    if (flat) { const k = takeMoveFx(MOVE_FX.cracks, x, gy + 0.07, z, LAND_CRACK_LIFE, 0.9, C.crack); k.mesh.rotation.set(-Math.PI / 2, 0, fxRandom() * 6.28); k.s0 = r * 2; }
  }
  if (local && s > 0.25) hitFeedback.shake = Math.max(hitFeedback.shake, 0.1 + 0.55 * s);
}

// ---------------------------------------------------------------- 風圧（1刻みごと、機体ごと）
function updateMoveWind(m, dt) {
  if (worldFxMuted || m.isDestroyed || dt <= 0) return;
  const w = m.windFx || (m.windFx = { puff: 0, streak: 0, wPuff: 0, wStreak: 0, side: 1 });
  const vx = m.vel.x, vz = m.vel.z, sp = Math.hypot(vx, vz);
  if (sp < WIND_MIN) { w.puff = w.streak = w.wPuff = w.wStreak = 0; return; }
  const k = Math.min(1.4, 0.3 + 0.7 * (sp - WIND_MIN) / (WIND_FULL - WIND_MIN)), dx = vx / sp, dz = vz / sp, rx = -dz, rz = dx, x = m.pos.x, y = m.pos.y, z = m.pos.z, flow = Math.min(sp, 45);
  // 足もとの地面: 左右へ押し分けられた風が、V字に後ろへ流れる
  const G = getFxGround(x, y, z), h = y - G.y, gy = G.y, mat = G.mat, C = FX_GROUND[mat], g = k * THREE.MathUtils.clamp(1 - h / WIND_GROUND_H, 0, 1);
  if (g > 0.05) {
    w.puff += g * WIND_PUFF_RATE * dt; w.streak += g * WIND_STREAK_RATE * 0.6 * dt;
    const hex = getFxDustHex(mat, x, G.floor, z);
    for (; w.puff >= 1; w.puff--) {
      const e = (w.side = -w.side), back = 0.4 + fxRandom() * 1.8, out = 0.9 + fxRandom() * 0.7, v = (5 + 6 * fxRandom()) * k, z0 = 0.9 + 0.5 * fxRandom();
      const px = x - dx * back + rx * e * out, pz = z - dz * back + rz * e * out;
      spawnMovePuff(px, gy + 0.25, pz, rx * e * v + vx * 0.16, 0.5 + fxRandom() * 1.2, rz * e * v + vz * 0.16, z0, z0 + 2.0 + 1.8 * fxRandom(), 0.4 + 0.3 * fxRandom(), C.wind * Math.min(1, 0.4 + 0.6 * g), hex);
      if (mat === 'WATER' || (mat !== 'METAL' && fxRandom() < 0.3)) spawnMoveChips(px, gy, pz, mat === 'WATER' ? 3 : 1, C.chip, 5, mat === 'WATER' ? 6 : 2.4, 0.055, 0.3);
    }
    for (; w.streak >= 1; w.streak--) {
      const e = fxRandom() < 0.5 ? -1 : 1, sl = 0.28 + fxRandom() * 0.22, l = Math.hypot(1, sl), out = 0.9 + fxRandom() * 1.6, back = fxRandom() * 3 - 0.5;
      spawnWindStreak(x - dx * back + rx * e * out, gy + 0.1, z - dz * back + rz * e * out, (dx - rx * e * sl) / l, 0, (dz - rz * e * sl) / l, 0, 1, 0, 4 + 4 * fxRandom(), 1.7 + 1.3 * fxRandom(), 0, 0.22 + 0.12 * fxRandom(), 0.95 * Math.min(1, g), 0xf4f8ff).vel.set(dx * flow * 0.25 + rx * e * 4, 0, dz * flow * 0.25 + rz * e * 4);
    }
  }
  // そばの壁: いちばん近い面だけ。ぶつかりに行く向き（面へまっすぐ）では出さない
  let best = null, bd = WIND_WALL_D, nx = 0, nz = 0, cx = 0, cz = 0;
  for (const o of obstacles) {
    if (o.topY < y + 0.6 || o.baseY > y + 3) continue;
    const qx = THREE.MathUtils.clamp(x, o.x - o.halfW, o.x + o.halfW), qz = THREE.MathUtils.clamp(z, o.z - o.halfD, o.z + o.halfD), d = Math.hypot(x - qx, z - qz);
    if (d < bd && d > 0.05) { best = o; bd = d; cx = qx; cz = qz; nx = (x - qx) / d; nz = (z - qz) / d; }
  }
  if (!best || Math.max(Math.abs(nx), Math.abs(nz)) < 0.9) return;       // 角をかすめているだけのときは、張り付く面が無い
  if (Math.abs(nx) > Math.abs(nz)) { nx = Math.sign(nx); nz = 0; } else { nz = Math.sign(nz); nx = 0; }
  const into = dx * nx + dz * nz, tx0 = dx - nx * into, tz0 = dz - nz * into, tl = Math.hypot(tx0, tz0);
  if (tl < 0.6) return;
  const tx = tx0 / tl, tz = tz0 / tl, W = k * THREE.MathUtils.clamp(1.25 - (bd - MECH_RADIUS) / (WIND_WALL_D - MECH_RADIUS), 0, 1), M = FX_GROUND[best.fx || 'CONCRETE'];
  const onFace = (px, pz) => Math.abs(px - best.x) <= best.halfW + 0.02 && Math.abs(pz - best.z) <= best.halfD + 0.02, yLo = Math.max(best.baseY, y) + 0.3, yHi = Math.min(best.topY, y + 4);
  w.wStreak += W * WIND_STREAK_RATE * dt; w.wPuff += W * WIND_PUFF_RATE * 0.6 * dt;
  for (; w.wStreak >= 1; w.wStreak--) {
    const back = fxRandom() * 3.5 - 0.5, len = 3.5 + 3.5 * fxRandom(), px = cx - tx * back, pz = cz - tz * back, py = yLo + (yHi - yLo) * fxRandom(), rise = (py - y - 1.7) * 0.07;
    if (onFace(px - tx * len / 2, pz - tz * len / 2) && onFace(px + tx * len / 2, pz + tz * len / 2)) spawnWindStreak(px + nx * 0.12, py, pz + nz * 0.12, tx, -rise, tz, nx, 0, nz, len, 1.4 + 1.2 * fxRandom(), flow * 0.3, 0.22 + 0.14 * fxRandom(), 0.95 * Math.min(1, W), 0xf4f8ff);
  }
  for (; w.wPuff >= 1; w.wPuff--) {
    const back = 0.5 + fxRandom() * 2, px = cx - tx * back, pz = cz - tz * back, py = yLo + (yHi - yLo) * fxRandom(), v = 2 + 3 * fxRandom();
    if (!onFace(px, pz)) continue;
    spawnMovePuff(px + nx * 0.3, py, pz + nz * 0.3, nx * v + tx * flow * 0.2, (fxRandom() - 0.3) * 2, nz * v + tz * flow * 0.2, 0.7, 2.4 + 1.2 * fxRandom(), 0.4 + 0.25 * fxRandom(), M.wind * Math.min(1, 0.4 + 0.6 * W), M.dust);
    if (M.chips[0] && fxRandom() < 0.35) spawnMoveChips(px + nx * 0.2, py, pz + nz * 0.2, 1, M.chip, 3, 1.5, 0.05, 0.1);
  }
}

// ---------------------------------------------------------------- 1刻みごと（05j の updateBladeTrails から）
function updateMoveFx(dt) {
  for (const list of MOVE_FX_LISTS) for (const s of list) {
    if (!s.on) continue;
    const o = s.mesh, t = s.t - s.delay, u = t / s.life;
    s.t += dt;
    if (u >= 1) { s.on = false; o.visible = false; continue; }
    o.visible = t >= 0;
    if (t < 0) continue;
    if (list === MOVE_FX.cracks) { o.scale.setScalar(s.s0 * Math.min(1, 0.5 + t / 0.08)); o.material.opacity = s.alpha * Math.min(1, (1 - u) * 2.5); continue; }
    if (list === MOVE_FX.rings) { o.scale.setScalar(s.s0 + (s.s1 - s.s0) * (1 - Math.pow(1 - u, 2.4))); o.material.opacity = s.alpha * Math.pow(1 - u, 1.4); continue; }
    o.position.addScaledVector(s.vel, dt);
    if (list === MOVE_FX.streaks) { o.scale.set(s.s0 * (0.6 + 0.6 * u), s.wid, 1); o.material.opacity = s.alpha * Math.sin(Math.PI * Math.min(1, 0.25 + 0.75 * u)); continue; }
    s.vel.multiplyScalar(Math.exp(-4.2 * dt));      // 粉じん: 空気の抵抗ですぐ失速し、ふくらみながら消える
    const z = s.s0 + (s.s1 - s.s0) * (1 - Math.pow(1 - u, 2)); o.scale.set(z, z, 1);
    o.material.opacity = s.alpha * Math.min(1, u * 8) * Math.pow(1 - u, 1.3);
  }
}
function clearMoveFx() { for (const l of MOVE_FX_LISTS) for (const s of l) { s.on = false; s.t = 0; s.mesh.visible = false; } }
