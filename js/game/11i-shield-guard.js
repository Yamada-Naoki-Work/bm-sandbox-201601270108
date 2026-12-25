// ============================================================================
// 11i-shield-guard.js
// 安定射撃モードの正面シールド: シールドを照準の正面だけに集めて、受けるダメージを減らす
//  - 長押しが成立した瞬間（m.guardHold）から、安定射撃モードを抜けるまで（isShieldGuardUp）。照準の向き（上半身。左右も上下も）から上下左右 SHIELD_GUARD_ANGLE 度の範囲で受けた分は、
//      SHIELD_GUARD_CUT の割合だけ減らしてシールドで受ける。範囲の外と、向きの無いダメージ（衝突）は、シールドを通り抜けてアーマーに当たる
//  - 弾は飛んできた向き（上下も）で、爆発は水平の向きだけで決める（足元で爆発した榴弾も、正面で起きたものは防ぐ）
//  - 近接ガード: 正面の範囲から来たブレード・杭は、盾が受け止める（guardMeleeStrike）。シールドは一撃で 0 になるが、アーマーへのダメージも衝撃も無く、
//      下の破裂で、斬り込んだ機体は必ず吹き飛ぶ。範囲の外からは、今までどおりシールドを無視してアーマーに当たる
//  - 割れたとき（弾でも近接でも）: 全周のシールドのパルスの代わりに、正面へ衝撃だけを放つ（breakShieldGuard。ダメージ無し）。見た目も専用（六角の破片と前への衝撃波）
//  - カバーだけのときは今までの全周のシールドのまま
//  - 盾の大きさは SHIELD_GUARD_SIZE（盾の球の半径。シールドの半径の何倍か）
//  - 判定はホスト・一人プレイ。見た目（金色の盾が開く）は状態から出すので、対人VS の両端末で出る
// 数値は docs/mech-params.md の「シールドとアーマー」
// 主な定義: isShieldGuardUp, getShieldGuard, isMeleeGuarded, guardMeleeStrike, breakShieldGuard, spawnGuardBreakFx, updateShieldGuardFx, disposeShieldGuardFx
// ============================================================================
'use strict';

const SHIELD_GUARD_HOVER = 1.2;      // 長押しで盾を開ける、床からの高さ（m。低く浮いた滑りと、着地の間際）
function isShieldGuardUp(m) { return !m.isDestroyed && (isStableBurstEngaged(m) || Boolean(m.guardHold)); }

// 'NONE'（ふだんの全周のシールド）・'FRONT'（正面の盾で受ける）・'OPEN'（盾の外）
// dir: 弾・爆風の進む向き（水平の単位ベクトル）。弾は dir.rise に、水平に 1 進むあいだに上がる量を入れておく
function getShieldGuard(m, dir) {
  if (!isShieldGuardUp(m)) return 'NONE';
  const h = dir ? Math.hypot(dir.x, dir.z) : 0;
  if (h < 1e-6) return 'OPEN';
  const s = Math.sin(m.yaw), c = Math.cos(m.yaw), sx = -dir.x / h, sz = -dir.z / h;   // s: 撃たれた側への向き
  let f = -sx * s - sz * c, up = 0;
  const side = sx * c - sz * s;
  if (Number.isFinite(dir.rise)) {
    const e = -(m.pitch || 0), y = -dir.rise, f0 = f;
    f = f0 * Math.cos(e) + y * Math.sin(e);
    up = y * Math.cos(e) - f0 * Math.sin(e);
  }
  const lim = THREE.MathUtils.degToRad(MECH_PARAMS.SHIELD_GUARD_ANGLE) + 1e-6;
  return Math.abs(Math.atan2(side, f)) <= lim && Math.abs(Math.atan2(up, f)) <= lim ? 'FRONT' : 'OPEN';
}

// ---------------------------------------------------------------- 近接ガード
// 近接攻撃 a（向き dir）を、相手 t の正面の盾が受け止めるか
function isMeleeGuarded(t, dir) { const d = t.isPlayerTarget ? mech : t.mech; return Boolean(d && d.shield > 0 && getShieldGuard(d, dir) === 'FRONT'); }
// 刃が届いた瞬間（11h の strikeMelee）。受け止めたら true: シールドは一撃で割れ、その破裂（breakShieldGuard）で攻撃した m が吹き飛ぶ
function guardMeleeStrike(m, t, dir) {
  if (!isMeleeGuarded(t, dir)) return false;
  const d = t.isPlayerTarget ? mech : t.mech;
  showMeleeGuard(d, dir);
  if (netIsClient()) pushByGuardBreak(d, t.isPlayerTarget ? null : m);      // 対人VS の参加側: 割れた値はホストから届く。自分が飛ばされる動きだけ先に出す
  else { d.shield = 0; d.shieldDelay = MECH_PARAMS.SHIELD_REGEN_DELAY; breakShieldGuard(d, m); }
  return true;
}
// 受け止めた手応え
function showMeleeGuard(d, dir) {
  noteShieldHit(d, dir);
  d.meleeGuardTick = simTick;
  if (d.isLocal) { shakeForMelee(0.7); triggerHaptic(40); showActionFeedback(tx('fb.melee_guard'), bmCss(SHIELD_GUARD_FX.color)); }
}

// ---------------------------------------------------------------- 正面シールドの破裂
// 正面の盾が割れた瞬間（弾でも近接攻撃でも）: 盾の正面へ衝撃だけを放つ。ダメージは無い。全周のシールドのパルス（11g の releaseShieldPulse）は出ない
//   届く範囲: 正面から左右 GUARD_BREAK_ARC 度、GUARD_BREAK_RANGE m まで。by: 斬り込んだ機体（範囲に関係なく必ず吹き飛ぶ）。ホスト・一人プレイだけ
const GUARD_BREAK_ARC = 60;
function breakShieldGuard(d, by = null) {
  d.guardBroke = true;      // 見た目の合図（11g の updateMechShieldFx）
  const c = getShieldCenter(d), f = getGuardForward(d), cos = Math.cos(THREE.MathUtils.degToRad(GUARD_BREAK_ARC));
  if (by) pushByGuardBreak(d, by);
  const inRange = (pos, r, h) => {
    const x = pos.x - c.x, y = pos.y + h - c.y, z = pos.z - c.z, l = Math.hypot(x, z);
    return Math.hypot(x, y, z) <= MECH_PARAMS.GUARD_BREAK_RANGE + r && (x * f.x + z * f.z) >= l * cos;
  };
  if (d !== mech && by !== mech && !mech.isDestroyed && inRange(mech.pos, mech.hitRadius || 1.2, MESSIAH_CORE_Y)) pushByGuardBreak(d, mech);
  for (const e of enemies) {
    if (!e.alive || e.dummy || (e.mech && (e.mech === d || e.mech === by)) || !inRange(e.pos, e.hitRadius || 1.2, getUnitCoreY(e))) continue;
    if (e.mech) { pushByGuardBreak(d, e.mech); continue; }
    const dir = new THREE.Vector3(e.pos.x - c.x, 0, e.pos.z - c.z);
    if (dir.lengthSq() < 1e-6) dir.copy(f);
    applyImpactImpulseToEnemy(e, MECH_PARAMS.GUARD_BREAK_SPEED, dir.normalize());
    applyBlastLift(e, MECH_PARAMS.GUARD_BREAK_SPEED, MECH_PARAMS.GUARD_BREAK_LIFT);
  }
}
function getGuardForward(m) { return new THREE.Vector3(-Math.sin(m.yaw), 0, -Math.cos(m.yaw)); }
// メサイア m を、盾の持ち主 d から離れる向きへ吹き飛ばす
function pushByGuardBreak(d, m) {
  if (!m) return;
  const x = m.pos.x - d.pos.x, z = m.pos.z - d.pos.z, f = getGuardForward(d), far = Math.hypot(x, z) > 0.3;
  throwMech(m, far ? x : f.x, far ? z : f.z, MECH_PARAMS.GUARD_BREAK_SPEED, MECH_PARAMS.GUARD_BREAK_LIFT);
  if (m.isLocal && m.blow) { kickSpringCamera(-m.blow.x * 11, 2, -m.blow.z * 16); triggerHaptic(60); triggerHitFeedback(MECH_PARAMS.GUARD_BREAK_SPEED); showActionFeedback(tx('fb.melee_repelled'), bmCss('red-400')); }
}

// 見た目: 盾の面が六角の破片に割れて前へ飛び散り、衝撃波が正面へ突き抜ける（全周のパルスの青い球とは別物）
const GUARD_SHARD = { cols: 10, rows: 7, size: 0.3, life: 0.8, speed: [12, 34], drag: 3.2, gravity: 9 };
function createGuardShards() {
  const n = GUARD_SHARD.cols * GUARD_SHARD.rows, geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6 * 3 * 3), 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: bmHex(SHIELD_GUARD_FX.color), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
  mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.visible = false;
  scene.add(mesh);
  return { mesh, t: -1, list: Array.from({ length: n }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), u: new THREE.Vector3(), w: new THREE.Vector3(), a: new THREE.Vector3(), spin: 0, s: 1 })) };
}
function spawnGuardBreakFx(m, fx) {
  if (!fx.guard) fx.guard = createShieldGuardFx();
  const G = fx.guard, Q = GUARD_SHARD, D = SHIELD_GUARD_FX, R = MECH_PARAMS.SHIELD_RADIUS * MECH_PARAMS.SHIELD_GUARD_SIZE, A = THREE.MathUtils.degToRad(Math.min(80, MECH_PARAMS.SHIELD_GUARD_ANGLE)), c = getShieldCenter(m), rot = new THREE.Euler(-(m.pitch || 0), m.yaw, 0, 'YXZ');
  G.k = 0; G.t = -1; G.mesh.visible = G.ring.visible = G.glow.visible = false;      // 盾そのものは、その瞬間に消える
  const S = G.shards || (G.shards = createGuardShards());
  S.t = 0;
  S.list.forEach((q, i) => {
    const col = i % Q.cols, row = Math.floor(i / Q.cols), x = Math.tan(((col + 0.5 + (row & 1 ? 0.25 : -0.25)) / Q.cols * 2 - 1) * A), y = Math.tan(((row + 0.5) / Q.rows * 2 - 1) * A);
    const n = new THREE.Vector3(x, y, -1).normalize().applyEuler(rot), front = 1 - 0.45 * Math.min(1, Math.hypot(x, y));
    q.p.copy(c).addScaledVector(n, R);
    q.u.set(1, 0, 0).applyEuler(rot).addScaledVector(n, -q.u.dot(n)).normalize(); q.w.crossVectors(n, q.u);
    q.v.copy(n).multiplyScalar((Q.speed[0] + (Q.speed[1] - Q.speed[0]) * fxRandom()) * front).add(_shardV.set(fxRandom() - 0.5, fxRandom() - 0.3, fxRandom() - 0.5).multiplyScalar(7));
    q.a.set(fxRandom() - 0.5, fxRandom() - 0.5, fxRandom() - 0.5).normalize(); q.spin = 6 + 16 * fxRandom(); q.s = Q.size * (0.55 + 0.75 * fxRandom());
  });
  if (!worldFxMuted) {
    const f = new THREE.Vector3(0, 0, -1).applyEuler(rot), p = c.clone().addScaledVector(f, R * 0.9), hot = bmHex(D.hot), gold = bmHex(D.color), g = getGroundHeightAt(p.x, p.z);
    spawnMfxSprite('star', p, [8, 11], 0.14, { pow: 1.2 });
    spawnMfxSprite('glow', p, [5, 9], 0.3, { color: gold });
    for (let i = 0; i < 3; i++) spawnMfxRing(p, f, [1.2 + i * 0.4, 9 - i * 1.8], 0.36 + i * 0.05, { delay: i * 0.045, speed: 12 + i * 11, color: i ? gold : hot, alpha: 1 - i * 0.2 });      // 正面へ突き抜ける衝撃波
    spawnMeltSparks(p, f, 60, 0.6, [18, 52], [0.18, 0.45], 0.045, true);
    if (c.y - g < 5) spawnBlastGroundDust(p.x + f.x * 1.5, g, p.z + f.z * 1.5, 1.2, getSurfaceInfoAt(p.x, g, p.z).dustHex);
    startExplosionLight(p, 6);
    playMechSound('shieldPulse', m);
  }
  if (netIsClient() && m !== mech && !mech.isDestroyed && !mech.blow && Math.hypot(mech.pos.x - c.x, mech.pos.z - c.z) < MECH_PARAMS.GUARD_BREAK_RANGE) triggerHitFeedback(MECH_PARAMS.GUARD_BREAK_SPEED);
}
const _shardV = new THREE.Vector3(), _shardQ = new THREE.Quaternion(), _shardU = new THREE.Vector3(), _shardW = new THREE.Vector3();
function updateGuardShards(G, dt, own) {
  const S = G && G.shards, Q = GUARD_SHARD;
  if (!S || S.t < 0) return;
  S.t += dt;
  if (S.t >= Q.life) { S.t = -1; S.mesh.visible = false; return; }
  const u = S.t / Q.life, P = S.mesh.geometry.attributes.position, k = Math.exp(-Q.drag * dt);
  let o = 0;
  for (const q of S.list) {
    q.v.multiplyScalar(k); q.v.y -= Q.gravity * dt; q.p.addScaledVector(q.v, dt);
    _shardQ.setFromAxisAngle(q.a, q.spin * dt); q.u.applyQuaternion(_shardQ); q.w.applyQuaternion(_shardQ);
    const s = q.s * (1 - u * u);
    _shardU.copy(q.u).multiplyScalar(s); _shardW.copy(q.w).multiplyScalar(s);
    for (let i = 0; i < 6; i++) {
      P.setXYZ(o++, q.p.x, q.p.y, q.p.z);
      for (const b of [i, i + 1]) { const cs = Math.cos(b * Math.PI / 3), sn = Math.sin(b * Math.PI / 3); P.setXYZ(o++, q.p.x + _shardU.x * cs + _shardW.x * sn, q.p.y + _shardU.y * cs + _shardW.y * sn, q.p.z + _shardU.z * cs + _shardW.z * sn); }
    }
  }
  P.needsUpdate = true;
  S.mesh.material.color.set(bmHex(SHIELD_GUARD_FX.color)).lerp(_shieldWhite, Math.max(0, 1 - u * 4) * 0.8);
  S.mesh.material.opacity = own * 0.9 * (1 - u);
  S.mesh.visible = true;
}

// ---------------------------------------------------------------- 見た目
const SHIELD_GUARD_FX = {
  color: 'amber-400', hot: 'yellow-200',
  wide: 0.16, tall: [0.1, 0.3],   // 展開: 横に開ききる時刻、縦に開き始める・開ききる時刻（秒）
  flash: 0.55,               // 展開の輝きが引くまで（秒）
  hold: 0.26, hit: 0.95,     // 開いているあいだの濃さ・受けた瞬間の濃さ
  close: 0.16,               // 閉じるまで（秒）
  ring: 0.34                 // 開ききったときに広がる輪の時間（秒）
};
const SHIELD_GUARD_SEG = 14;
let shieldGuardTexture = null;
function getShieldGuardTexture() {
  if (shieldGuardTexture) return shieldGuardTexture;
  const N = 512, c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = c.height = N;
  const gr = g.createRadialGradient(N / 2, N / 2, N * 0.1, N / 2, N / 2, N * 0.72);
  gr.addColorStop(0, 'rgba(255,255,255,0.05)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.16)'); gr.addColorStop(1, 'rgba(255,255,255,0.5)');
  g.fillStyle = gr; g.fillRect(0, 0, N, N);
  g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,0.5)';
  const s = 32, w = s * Math.sqrt(3);
  for (let row = -1; row * s * 1.5 < N + s; row++) for (let col = -1; col * w < N + w; col++) {
    const x = col * w + (row & 1 ? w / 2 : 0), y = row * s * 1.5;
    g.beginPath();
    for (let k = 0; k < 6; k++) g[k ? 'lineTo' : 'moveTo'](x + s * Math.sin(Math.PI / 3 * k), y + s * Math.cos(Math.PI / 3 * k));
    g.closePath(); g.stroke();
  }
  // 縁取りと、四隅の太いかぎ
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 7; g.strokeRect(5, 5, N - 10, N - 10);
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 20;
  for (const [x, y, a, b] of [[10, 10, 1, 1], [N - 10, 10, -1, 1], [10, N - 10, 1, -1], [N - 10, N - 10, -1, -1]]) { g.beginPath(); g.moveTo(x + a * 84, y); g.lineTo(x, y); g.lineTo(x, y + b * 84); g.stroke(); }
  return (shieldGuardTexture = new THREE.CanvasTexture(c));
}
function createShieldGuardFx() {
  const geo = new THREE.PlaneGeometry(2, 2, SHIELD_GUARD_SEG, SHIELD_GUARD_SEG);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: getShieldGuardTexture(), color: bmHex(SHIELD_GUARD_FX.color), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
  mesh.rotation.order = 'YXZ';
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;
  const make = (map) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: bmHex(SHIELD_GUARD_FX.color), transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    sp.renderOrder = 5; sp.visible = false;
    return sp;
  };
  const ring = make(getSonicBoomTexture()), glow = make(shieldSpotTexture);   // 広がる輪・展開の瞬間の輝き（地面で切れないよう、奥行きは見ない）
  mesh.visible = false;
  scene.add(mesh, ring, glow);
  return { mesh, ring, glow, uv: Float32Array.from(geo.attributes.position.array), t: -1, k: 0, shape: '' };
}
// 盾の形: 中心から見て左右・上下に ±（角度 × 開き具合）の、球の一部
function shapeShieldGuard(G, wide, tall) {
  const key = wide.toFixed(3) + tall.toFixed(3) + MECH_PARAMS.SHIELD_GUARD_SIZE;
  if (G.shape === key) return;
  G.shape = key;
  const A = THREE.MathUtils.degToRad(Math.min(80, MECH_PARAMS.SHIELD_GUARD_ANGLE)), p = G.mesh.geometry.attributes.position, R = MECH_PARAMS.SHIELD_RADIUS * MECH_PARAMS.SHIELD_GUARD_SIZE;
  for (let i = 0; i < p.count; i++) {
    const x = Math.tan(G.uv[i * 3] * A * wide), y = Math.tan(G.uv[i * 3 + 1] * A * tall), l = R / Math.hypot(x, y, 1);
    p.setXYZ(i, x * l, y * l, -l);
  }
  p.needsUpdate = true;
}
// 1刻みごと（11g の updateMechShieldFx から）。on: 盾を出しているか。glow: 受けた・回復中の明るさ（0〜1）。盾が出ていれば true
function updateShieldGuardFx(m, fx, on, glow, dt) {
  const F = SHIELD_GUARD_FX;
  if (!fx.guard) { if (!on) return false; fx.guard = createShieldGuardFx(); }
  const G = fx.guard, ease = (x) => 1 - Math.pow(1 - THREE.MathUtils.clamp(x, 0, 1), 3);
  if (on) { if (G.t < 0) G.t = 0; else G.t += dt; G.k = 1; }
  else { G.k = m.isDestroyed || fx.pulse >= 0 ? 0 : Math.max(0, G.k - dt / F.close); if (G.k <= 0) { G.t = -1; G.mesh.visible = G.ring.visible = G.glow.visible = false; return false; } }
  const own = m.isLocal ? SHIELD_LOCAL_ALPHA_MUL : 1, tall = ease((G.t - F.tall[0]) / (F.tall[1] - F.tall[0])), f = Math.max(0, 1 - G.t / F.flash);
  shapeShieldGuard(G, Math.max(0.02, ease(G.t / F.wide)) * (0.4 + 0.6 * G.k), Math.max(0.03, tall) * G.k + 0.001);
  G.mesh.position.copy(getShieldCenter(m));
  G.mesh.rotation.set(-(m.pitch || 0), m.yaw, 0);
  G.mesh.visible = true;
  G.mesh.material.color.set(bmHex(F.color)).lerp(_shieldGuardHot, Math.max(f, glow * 0.7));
  G.mesh.material.opacity = own * G.k * Math.max(F.hold, f, F.hit * glow);
  // 開ききった瞬間に、正面へ輪が広がる
  const u = (G.t - F.tall[1] * 0.7) / F.ring;
  G.ring.visible = on && u > 0 && u < 1;
  G.glow.visible = on && f > 0;
  G.ring.position.set(0, 0, -MECH_PARAMS.SHIELD_RADIUS * MECH_PARAMS.SHIELD_GUARD_SIZE).applyEuler(G.mesh.rotation).add(G.mesh.position);
  G.glow.position.copy(G.ring.position);
  if (G.glow.visible) {
    const d = MECH_PARAMS.SHIELD_RADIUS * (2 + 2.4 * ease(G.t / F.tall[1]));
    G.glow.scale.set(d * 1.25, d, 1);
    G.glow.material.opacity = own * 0.8 * f * f;
  }
  if (G.ring.visible) {
    const R = MECH_PARAMS.SHIELD_RADIUS, d = 2 * R * (0.7 + 1.5 * ease(u));
    G.ring.scale.set(d, d, 1);
    G.ring.material.opacity = own * (1 - u) * (1 - u);
  }
  return true;
}
const _shieldGuardHot = new THREE.Color(bmHex(SHIELD_GUARD_FX.hot));
function disposeShieldGuardFx(fx) {
  const G = fx.guard;
  if (!G) return;
  scene.remove(G.mesh); scene.remove(G.ring); scene.remove(G.glow); G.glow.material.dispose();
  G.mesh.geometry.dispose(); G.mesh.material.dispose(); G.ring.material.dispose();
  if (G.shards) { scene.remove(G.shards.mesh); G.shards.mesh.geometry.dispose(); G.shards.mesh.material.dispose(); }
  fx.guard = null;
}
