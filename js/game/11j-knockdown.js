// ============================================================================
// 11j-knockdown.js
// 強い衝撃を受けたメサイアが、もんどりうって吹き飛び、ひっくり返って転がる（自機・ライバル機・対人VS の相手）
//
//   衝撃力が KNOCKDOWN_FORCE 以上 → startMechBlow: 受けた向きへ KNOCKDOWN_SPEED・上へ KNOCKDOWN_LIFT で飛ぶ
//   → 背中や肩から落ちて1回跳ね、滑って止まる（合わせて約10m）→ 起き上がる
//   そのあいだは操作できない。KNOCKDOWN_CANCEL 秒を過ぎたら、フリックで受け身を取って抜けられる（11b-mech-commands.js）
//   HP が 0 になる一撃（衝撃は FATAL_IMPACT_MUL 倍）で吹き飛んだら、気を失ったまま起き上がらずに転がり続け（b.dead）、
//   勢いが残っているうちに爆発する。撃破から爆発までは、どの倒れ方でも WRECK_EXPLODE_DELAY 秒（11c-wreck-explosion.js）
//   回転と姿勢は見た目だけ（05f-frame-motion.js の updateFrameBlow）。当たり判定は立っているときと同じ
// 主な定義: BLOW_PHASE, isMechBlown, startMechBlow, endMechBlow, updateMechBlow, canCancelMechBlow, settleFatalBlow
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
  if (b.fatal || b.t < BLOW_PHASE.rise) { b.dead = true; b.thud = 0; } else m.blow = null;
}
function updateFatalRoll(dt, m) {
  const b = m.blow;
  b.age += dt;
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

// 叩きつけられた瞬間の土煙と火花・カメラの揺れ（見た目だけ）
function emitBlowImpact(m, k) {
  const p = m.pos.clone(); p.y += 0.3;
  spawnParticles(p, new THREE.Vector3(m.blow.x * 3, 3.2 * k, m.blow.z * 3), bmHex('amber-400'), Math.round(12 * k), 6 * k);
  spawnParticles(p, new THREE.Vector3(0, 2.2 * k, 0), bmHex('slate-400'), Math.round(12 * k), 7 * k);
  if (m.isLocal) { kickSpringCamera(0, -4.5 * k, 0); triggerHaptic(Math.round(45 * k)); }
}
