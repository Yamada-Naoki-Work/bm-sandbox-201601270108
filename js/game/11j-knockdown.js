// ============================================================================
// 11j-knockdown.js
// 強い衝撃を受けたメサイアが、もんどりうって吹き飛び、ひっくり返って転がる（自機・ライバル機・対人VS の相手）
//
//   衝撃力が KNOCKDOWN_FORCE 以上 → startMechBlow: 受けた向きへ KNOCKDOWN_SPEED・上へ KNOCKDOWN_LIFT で飛ぶ
//   → 背中や肩から落ちて1回跳ね、滑って止まる（合わせて約10m）→ 起き上がる
//   そのあいだは操作できない。KNOCKDOWN_CANCEL 秒を過ぎたら、フリックで受け身を取って抜けられる（11b-mech-commands.js）
//   HP が 0 になる一撃（衝撃は FATAL_IMPACT_MUL 倍）で吹き飛んだら、気を失ったまま起き上がらずに転がり続け（b.dead）、
//   勢いが残っているうちに爆発する。撃破から爆発までは、どの倒れ方でも WRECK_EXPLODE_DELAY 秒（11c-wreck-explosion.js）
//   とどめの倒れ方は、受けた衝撃（2倍したあと）で3段階:
//     強 KNOCKDOWN_FORCE 以上    吹き飛んで転がる（b.dead）
//     中 FATAL_SLIDE_FORCE 以上  立ったまま滑り、足を引っ掛けたように転倒する（b.slide。地上だけ）
//     弱                         その場で片膝から崩れる（05f の updateFrameWreck）
//   転がり・滑りの途中で障害物に止められたら、叩きつけられて、壁ぎわに崩れ落ちる（b.wall。startFatalWall）。爆発までの時間は同じ
//   回転と姿勢は見た目だけ（05f-frame-motion.js の updateFrameBlow）。当たり判定は立っているときと同じ
// 主な定義: BLOW_PHASE, isMechBlown, startMechBlow, endMechBlow, updateMechBlow, canCancelMechBlow, updateWreckGroundFx, settleFatalBlow, startFatalSlide, startFatalWall
// ============================================================================
'use strict';

// 動きの節目（秒）: 落ちて叩きつけられる・跳ねてもう一度落ちる・起き上がり始める・足が着く・終わり
const BLOW_PHASE = { hit: 0.60, down: 0.84, rise: 1.18, feet: 1.66, end: 1.9 };
const BLOW_GRACE = 1.0;            // 起きてからこの時間は、もう一度は吹き飛ばない（秒）
const BLOW_GRACE_FORCE = 19;       // そのあいだに強い衝撃を受けたときの、押される強さの上限
const BLOW_BOUNCE = [0.55, 3.0];   // 叩きつけられたとき: 残る水平の速さの割合・跳ね上がる速さ（m/秒）
const BLOW_NET_CANCEL_SLACK = 0.2; // 対人VS: 相手の操作は通信の遅れでずれるので、これだけ早いキャンセルも受け付ける（秒）

// とどめのあと: 落ちるたびに [残る水平の速さの割合, 跳ね上がる速さ]。以降は床を転がる
const FATAL_BOUNCES = [[0.78, 3.2], [0.9, 2.2], [0.95, 1.2]];
const FATAL_THUD_EVERY = 0.17;     // 転がりながら土煙と火花を上げる間隔（秒）

function isMechBlown(m) { return Boolean(m.blow); }

// 衝撃を受けた。吹き飛んだら true（ふつうの押され方はさせない）。force は踏ん張りを調べたあとの値、dir は押される向き
function startMechBlow(m, force, dir, fatal = false) {
  if (m.blow && !fatal) return true;                                        // もう吹き飛んでいる: 重ねて押さない
  if (!(force >= MECH_PARAMS.KNOCKDOWN_FORCE) || !dir || m.isDestroyed || (!fatal && (m.dropLocked || isInBlowGrace(m)))) return Boolean(m.blow);
  const h = Math.hypot(dir.x, dir.z);
  if (h < 1e-6) return Boolean(m.blow);
  beginMechBlow(m, dir.x / h, dir.z / h);
  const P = MECH_PARAMS, vx = m.vel.x, vz = m.vel.z, v = fatal ? P.FATAL_BLOW_SPEED : P.KNOCKDOWN_SPEED;
  m.blow.fatal = fatal;
  m.vel.x = m.blow.x * v; m.vel.z = m.blow.z * v; m.vel.y = P.KNOCKDOWN_LIFT;
  m.isGrounded = false;
  addExternalVelocity(m, m.vel.x - vx, m.vel.z - vz);             // 壁に叩きつけられれば衝突ダメージ（11f-crash.js）
  return true;
}
// 決まった速さで必ず弾き飛ばす（近接ガード。踏ん張り・起き上がり直後の猶予は効かない）
function throwMech(m, x, z, speed, lift) {
  if (m.isDestroyed) return;
  const h = Math.hypot(x, z) || 1, vx = m.vel.x, vz = m.vel.z;
  beginMechBlow(m, x / h, z / h);
  m.vel.set(m.blow.x * speed, lift, m.blow.z * speed);
  m.isGrounded = false;
  addExternalVelocity(m, m.vel.x - vx, m.vel.z - vz);
}
function isInBlowGrace(m) { return m.blowEndTick !== undefined && simTick >= m.blowEndTick && (simTick - m.blowEndTick) * SIM_DT < BLOW_GRACE; }

// 状態だけを始める（対人VS で相手の端末から届いたときにも使う）
function beginMechBlow(m, x, z) {
  cancelMeleeAttack(m); clearMeleeState(m);
  exitStableBurstMode(m); exitCoverState(m);
  m.state = 'IDLE'; m.stateTimer = 0; m.boostSource = 'NONE'; m.catapultSkid = false;
  m.airBrakeActive = false; m.airBrakeTimer = 0; m.airBrakeRamp = 0;
  m.blow = { t: 0, age: 0, x, z, hits: 0 };
}
// 撃破された瞬間（11-combat.js）: とどめで吹き飛んだか、まだ倒れているあいだなら、気を失って転がる。起き上がりかけていたら、ふつうに崩れる
function settleFatalBlow(m) {
  const b = m.blow;
  if (!b) return;
  if (b.fatal || b.t < BLOW_PHASE.rise) { b.dead = true; b.thud = 0; b.pvx = m.vel.x; b.pvz = m.vel.z; } else m.blow = null;
}
// とどめの中くらいの衝撃: 押された向きへ、足で地面を削りながら滑り出す。始まったら true
//   dir.volley: 散弾のように同時に当たる弾を合わせた衝撃（13-combat-update.js）
const FATAL_TRIP = { at: 0.92, keep: 0.86, up: 4.4 };       // 足を引っ掛ける時刻（秒）・残る速さの割合・つんのめって浮く速さ（m/秒）
const FATAL_SLIDE_BOUNCES = [[0.82, 2.2], [0.9, 1.0]];
const FATAL_SLIDE_MAX_HEIGHT = 1.5;                         // これより高く浮いていたら滑らない（m）
function startFatalSlide(m, force, dir) {
  const h = dir ? Math.hypot(dir.x, dir.z) : 0, f = Math.max(force, ((dir && dir.volley) || 0) * MECH_PARAMS.FATAL_IMPACT_MUL);
  if (h < 1e-6 || f < MECH_PARAMS.FATAL_SLIDE_FORCE || m.isDestroyed || m.dropLocked) return false;
  if (!m.isGrounded && m.pos.y - getGroundHeightAt(m.pos.x, m.pos.z) > FATAL_SLIDE_MAX_HEIGHT) return false;
  beginMechBlow(m, dir.x / h, dir.z / h);
  m.blow.fatal = m.blow.slide = true;
  m.vel.set(m.blow.x * MECH_PARAMS.FATAL_SLIDE_SPEED, Math.min(0, m.vel.y), m.blow.z * MECH_PARAMS.FATAL_SLIDE_SPEED);
  return true;
}
function updateFatalSlide(dt, m) {
  const b = m.blow;
  if (!m.isGrounded) return;
  if (!b.trip) {
    if (b.age < FATAL_TRIP.at) return;
    b.trip = b.age;
    m.vel.x *= FATAL_TRIP.keep; m.vel.z *= FATAL_TRIP.keep; m.vel.y = FATAL_TRIP.up; m.isGrounded = false;
    emitBlowImpact(m, 0.5);
  } else if (b.hits < FATAL_SLIDE_BOUNCES.length) {
    const [keep, up] = FATAL_SLIDE_BOUNCES[b.hits++];
    m.vel.x *= keep; m.vel.z *= keep; m.vel.y = up; m.isGrounded = false;
    emitBlowImpact(m, b.hits === 1 ? 1 : 0.45);
  }
}
// 障害物に止められた（建物・遮蔽物・がれき・マップの端のどれでも、1刻みで失った速さから見つける。浅い角度でこすっただけなら続ける）
const FATAL_WALL = { speed: 4, stop: 0.6, stick: 0.14, fall: 5.5, hop: 1.4, seat: 0.5 };   // 起きる速さ（m/秒）・失った割合、張り付く時間（秒）、ずり落ちる速さの上限、転がっていたときに跳ね上がる速さ（m/秒）、腰が床に落ちる時刻（当たってからの秒。05f の FRAME_WALL に合わせる）
function findFatalWallHit(m) {
  const b = m.blow, v = Math.hypot(b.pvx, b.pvz), lx = b.pvx - m.vel.x, lz = b.pvz - m.vel.z, l = Math.hypot(lx, lz);
  if (v < FATAL_WALL.speed || l < v * FATAL_WALL.stop) return false;
  startFatalWall(m, -lx / l, -lz / l, l);
  return true;
}
// (nx, nz): 面から外向き。low: もう床に倒れていた（立ち上がらず、その場で壁ぎわに丸まる）
function startFatalWall(m, nx, nz, speed) {
  const b = m.blow, high = m.pos.y - (m.viewerGroundY !== undefined ? m.viewerGroundY : getGroundHeightAt(m.pos.x, m.pos.z));
  const low = high < 1 && (b.slide ? Boolean(b.trip) : b.hits > 0);
  let dist = MECH_RADIUS;      // 機体の中心から面まで（m）
  if (m.viewerGroundY === undefined) for (const h of [0.6, 1.2, MESSIAH_CORE_Y]) {
    const y = m.pos.y + h, t = segmentFirstTerrainHitT(m.pos.x, y, m.pos.z, m.pos.x - nx * 2.5, y, m.pos.z - nz * 2.5);
    if (t !== null) dist = Math.min(dist, t * 2.5);
  }
  b.wall = { at: b.age, nx, nz, dist, low, landed: m.isGrounded && !low };
  m.vel.set(0, low ? FATAL_WALL.hop : THREE.MathUtils.clamp(m.vel.y, -1, 1), 0);
  if (low) m.isGrounded = false;
  if (worldFxMuted) return;
  spawnCrashEffect(new THREE.Vector3(m.pos.x - nx * dist, m.pos.y + (low ? 0.8 : MESSIAH_CORE_Y), m.pos.z - nz * dist), nx, nz, Math.max(speed, MECH_PARAMS.CRASH_MIN_SPEED));
  if (m.isLocal) { triggerHitFeedback(speed * 1.6); triggerHaptic(60); }
}
function updateFatalWall(m) {
  const w = m.blow.wall, s = m.blow.age - w.at;
  m.vel.x = m.vel.z = 0;
  if (!m.isGrounded) { if (!w.low) m.vel.y = Math.max(m.vel.y, s < FATAL_WALL.stick ? -0.5 : -FATAL_WALL.fall); }      // 張り付いてから、ずり落ちる
  else if (!w.landed && s > 0.05) { w.landed = true; emitBlowImpact(m, w.low ? 0.4 : 0.7); w.seat = true; }
  if (!w.seat && s >= FATAL_WALL.seat) { w.seat = true; emitBlowImpact(m, 0.6); }      // 足が床に着いたまま当たった: 腰が床に落ちた瞬間
}
function updateFatalRoll(dt, m) {
  const b = m.blow;
  b.age += dt;
  if (b.wall || findFatalWallHit(m)) { updateFatalWall(m); return; }
  moveFatalWreck(dt, m);
  b.pvx = m.vel.x; b.pvz = m.vel.z;
}
function moveFatalWreck(dt, m) {
  const b = m.blow;
  if (b.slide) { updateFatalSlide(dt, m); return; }
  if (!m.isGrounded || b.age < 0.05) return;
  if (b.hits < FATAL_BOUNCES.length) {
    const [keep, up] = FATAL_BOUNCES[b.hits++];
    m.vel.x *= keep; m.vel.z *= keep; m.vel.y = up; m.isGrounded = false;
    emitBlowImpact(m, 1.1 - 0.25 * b.hits);
  } else if ((b.thud += dt) >= FATAL_THUD_EVERY && Math.hypot(m.vel.x, m.vel.z) > 3) { b.thud = 0; emitBlowImpact(m, 0.35); }
}
function endMechBlow(m) { m.blow = null; m.blowEndTick = simTick; }
function canCancelMechBlow(m) {
  return !m.isDestroyed && m.blow.age >= MECH_PARAMS.KNOCKDOWN_CANCEL - (m.ownerUnit && m.ownerUnit.netControlled ? BLOW_NET_CANCEL_SLACK : 0);
}

// 固定ステップごと（simulateMech から、移動のあと）
function updateMechBlow(dt, m) {
  const b = m.blow, Q = BLOW_PHASE;
  if (!b) return;
  if (m.isDestroyed && b.dead) { updateFatalRoll(dt, m); return; }
  if (m.isDestroyed || b.dead) { m.blow = null; return; }      // 起き上がりかけで撃破された・再出撃した
  b.age += dt;
  const hold = b.hits === 0 ? Q.hit : b.hits === 1 ? Q.down : Q.end;   // 高い所から落ちているあいだは、落ちるまで先へ進まない
  b.t = Math.min(b.t + dt, hold);
  if (m.netMirror) { if (b.t >= Q.hit && b.hits < 2) b.hits = 2; return; }   // 相手機の位置と終わりはホストから届く
  if (m.isGrounded && b.age > 0.05) {
    if (b.hits === 0) {
      b.hits = 1; b.t = Q.hit;
      m.vel.x *= BLOW_BOUNCE[0]; m.vel.z *= BLOW_BOUNCE[0]; m.vel.y = BLOW_BOUNCE[1]; m.isGrounded = false;
      emitBlowImpact(m, 1);
    } else if (b.hits === 1) {
      b.hits = 2; b.t = Q.down;
      m.vel.x *= BLOW_BOUNCE[0]; m.vel.z *= BLOW_BOUNCE[0];
      emitBlowImpact(m, 0.5);
    }
  }
  if (b.t >= Q.end && m.isGrounded) endMechBlow(m);
}

// 吹き飛ばずに撃破されたとき（片膝から崩れる）の衝撃: 落ちてきて床に着いた瞬間（落ちる速さに比例）と、膝が床を打った瞬間。見た目だけ
const WRECK_SLAM_FALL = [4, 14];        // 強さ k（0〜1）の衝撃を、着地の落ちる速さ（m/秒）に直す: 下限・k に掛ける分
const WRECK_KNEE_HIT = 0.5;             // 膝が着く時刻（秒。05f の updateFrameWreck の崩れ方に合わせる）
function updateWreckGroundFx(m) {
  if (!m.isDestroyed || !(m.wreckTimer > 0)) { m.wreckFx = null; return; }
  const t = (m.ownerUnit || m).wreckPoseT || 0, f = m.wreckFx || (m.wreckFx = { air: !m.isGrounded, vy: m.vel.y, knee: false });
  if (!m.blow) {
    if (m.isGrounded && f.air && f.vy < -WRECK_SLAM_FALL[0]) emitBlowImpact(m, Math.min(1.3, (-f.vy - WRECK_SLAM_FALL[0]) / WRECK_SLAM_FALL[1]));
    if (m.isGrounded && !f.knee && t >= WRECK_KNEE_HIT) { f.knee = true; emitBlowImpact(m, 0.45); }
  }
  f.air = !m.isGrounded; f.vy = m.vel.y;
}

// 叩きつけられた瞬間の土煙と火花・カメラの揺れ（見た目だけ）
function emitBlowImpact(m, k) {
  const p = m.pos.clone();
  if (m.isDestroyed) {      // 撃破された体: 床に当たった所に、着地と同じ衝撃（地面の材質ごとの粉じん・破片・火花・圧力の輪・ひび。14e-move-fx.js）
    const L = m.wreckTouch || [];
    for (const c of L) { p.x += c.x / L.length; p.z += c.z / L.length; }
    const fall = WRECK_SLAM_FALL[0] + WRECK_SLAM_FALL[1] * k, s = Math.min(1, (fall - 5) / 25);
    spawnLandingImpact(p.x, p.y, p.z, fall);
    if (m.isLocal && s > 0.25) hitFeedback.shake = Math.max(hitFeedback.shake, 0.1 + 0.55 * s);      // ふだんの着地では揺らさない
  }
  p.y += 0.3;
  spawnParticles(p, new THREE.Vector3(m.blow ? m.blow.x * 3 : 0, 3.2 * k, m.blow ? m.blow.z * 3 : 0), bmHex('amber-400'), Math.round(12 * k), 6 * k);
  spawnParticles(p, new THREE.Vector3(0, 2.2 * k, 0), bmHex('slate-400'), Math.round(12 * k), 7 * k);
  if (m.isLocal) { kickSpringCamera(0, -4.5 * k, 0); triggerHaptic(Math.round(45 * k)); }
}
