// ============================================================================
// 11i-shield-guard.js
// 安定射撃モードの正面シールド: シールドを照準の正面だけに集めて、受けるダメージを減らす
//  - 長押しが成立した瞬間（m.guardHold）から、安定射撃モードを抜けるまで（isShieldGuardUp）。照準の向き（上半身。左右も上下も）から上下左右 SHIELD_GUARD_ANGLE 度の範囲で受けた分は、
//      SHIELD_GUARD_CUT の割合だけ減らしてシールドで受ける。範囲の外と、向きの無いダメージ（衝突）は、シールドを通り抜けてアーマーに当たる
//  - 弾は飛んできた向き（上下も）で、爆発は水平の向きだけで決める（足元で爆発した榴弾も、正面で起きたものは防ぐ）
//  - 近接ガード: 正面の範囲から来たブレード・杭は、盾が受け止める（guardMeleeStrike）。シールドは一撃で 0 になるが、アーマーへのダメージも衝撃も無く、
//      斬り込んだ機体を GUARD_REPEL_SPEED で弾き飛ばす（11j の吹き飛び）。範囲の外からは、今までどおりシールドを無視してアーマーに当たる
//  - カバーだけのときは今までの全周のシールドのまま
//  - 盾の大きさは SHIELD_GUARD_SIZE（盾の球の半径。シールドの半径の何倍か）
//  - 判定はホスト・一人プレイ。見た目（金色の盾が開く）は状態から出すので、対人VS の両端末で出る
// 数値は docs/mech-params.md の「シールドとアーマー」
// 主な定義: isShieldGuardUp, getShieldGuard, isMeleeGuarded, guardMeleeStrike, updateShieldGuardFx, disposeShieldGuardFx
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
// 刃が届いた瞬間（11h の strikeMelee）。受け止めたら true: シールドは割れ（そのあとのパルスはいつもどおり）、攻撃した m は弾き飛ばされる
function guardMeleeStrike(m, t, dir) {
  if (!isMeleeGuarded(t, dir)) return false;
  const d = t.isPlayerTarget ? mech : t.mech, P = MECH_PARAMS;
  showMeleeGuard(d, dir);
  if (!netIsClient()) { d.shield = 0; d.shieldPulse = SHIELD_PULSE_DELAY; d.shieldDelay = P.SHIELD_REGEN_DELAY; }      // 対人VS の参加側には、割れた値がホストから届く
  throwMech(m, -dir.x, -dir.z, P.GUARD_REPEL_SPEED, P.GUARD_REPEL_LIFT);
  if (m.isLocal) { kickSpringCamera(dir.x * 11, 2, dir.z * 16); triggerHaptic(60); showActionFeedback(tx('fb.melee_repelled'), bmCss('red-400')); }
  return true;
}
// 受け止めた見た目: 盾の面で金色に弾ける
function showMeleeGuard(d, dir) {
  noteShieldHit(d, dir);
  d.meleeGuardTick = simTick;
  const p = getShieldCenter(d).addScaledVector(dir, -MECH_PARAMS.SHIELD_RADIUS * MECH_PARAMS.SHIELD_GUARD_SIZE), out = dir.clone().negate();
  if (!worldFxMuted) {
    spawnMfxSprite('star', p, [8, 11], 0.16, { pow: 1.2 });
    spawnMfxSprite('glow', p, [5, 9], 0.34, { color: bmHex(SHIELD_GUARD_FX.color) });
    spawnMfxRing(p, out, [1, 8], 0.34, { color: bmHex(SHIELD_GUARD_FX.hot), speed: 8 });
    spawnMfxRing(p, out, [0.6, 5.5], 0.42, { delay: 0.05, color: bmHex(SHIELD_GUARD_FX.color), speed: 16 });
    spawnMeltSparks(p, out, 70, 0.8, [14, 44], [0.2, 0.6], 0.05);
    startExplosionLight(p, 5);
  }
  if (d.isLocal) { shakeForMelee(0.7); triggerHaptic(40); showActionFeedback(tx('fb.melee_guard'), bmCss(SHIELD_GUARD_FX.color)); }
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
  fx.guard = null;
}
