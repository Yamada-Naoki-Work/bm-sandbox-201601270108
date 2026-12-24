// ============================================================================
// 11f-crash.js
// 衝突ダメージ（全ユニット: 自機・ライバル機・地上の敵メカ・ドローン）
//  - いまの水平の勢いのうち、自分の移動操作によらない分（被弾・爆風の吹き飛び＝外からの勢い）が CRASH_EXT_RATIO 以上で、
//    障害物（建物・遮蔽物・マップの外周）へぶつかる速さが CRASH_MIN_SPEED 以上なら、速さに応じたダメージを受ける
//  - ぶつかった面から、速さに応じた激しい破壊のエフェクト（火花・破片・砂煙・衝撃波）を出す
//  - 外からの勢い（unit.crashExt {x, z}）: 被弾・爆風で速さを受けたとき、その変化分を足す（addExternalVelocity）。
//    刻みごとに、水平の速さが落ちたら同じ割合で減らし、速さより大きくはしない（自分のダッシュで速くなれば割合が下がる）
//  - 上下（着地）は対象外。カタパルト射出の降下中・撃破中は対象外
//  - 数値は docs/mech-params.md の「衝突ダメージ」（パラメータエディタで調整できる）
// 主な定義: addExternalVelocity, noteCrashContact, updateCrashTracking, spawnCrashEffect
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const CRASH_COOLDOWN = 0.35;   // 同じユニットが続けてダメージを受けない時間（秒）

function crashExtOf(u) { return u.crashExt || (u.crashExt = { x: 0, z: 0, prevH: 0, cooldown: 0 }); }

// 外から受けた水平の速さの変化（被弾・爆風）
function addExternalVelocity(u, dvx, dvz) {
  if (!u) return;
  const c = crashExtOf(u);
  c.x += dvx; c.z += dvz;
}

// 刻みの最後に呼ぶ（全ユニット）
function updateCrashTracking(dt) {
  const units = [mech];
  for (const e of enemies) units.push(e.kind === 'RIVAL' && e.mech ? e.mech : e);
  for (const u of units) {
    if (!u || !u.vel) continue;
    const c = crashExtOf(u);
    if (c.cooldown > 0) c.cooldown = Math.max(0, c.cooldown - dt);
    const h = Math.hypot(u.vel.x, u.vel.z);
    const ext = Math.hypot(c.x, c.z);
    if (ext > 1e-6) {
      let k = 1;
      if (h < c.prevH && c.prevH > 1e-6) k = h / c.prevH;   // 抵抗・停止で遅くなったら外からの勢いも同じ割合で減る
      if (ext * k > h) k = h / ext;                          // 速さより大きくはしない
      c.x *= k; c.z *= k;
      if (Math.hypot(c.x, c.z) < 0.05) { c.x = 0; c.z = 0; }
    }
    c.prevH = h;
  }
}

// 障害物に当たって止められる直前に呼ぶ（速さを 0 にする前）。
//   (nx, nz): 面から外向きの向き（ユニットの側へ）、vInto: 面へ向かう速さ（m/秒、正）、(px, py, pz): 当たった点
function noteCrashContact(u, nx, nz, vInto, px, py, pz) {
  if (!u || !(vInto > 0) || u.isDestroyed || u.dropLocked || (u.alive === false)) return;
  const c = crashExtOf(u);
  if (c.cooldown > 0) return;
  const P = MECH_PARAMS;
  if (vInto < P.CRASH_MIN_SPEED) return;
  const h = Math.hypot(u.vel.x, u.vel.z);
  if (h < 1e-3) return;
  const ratio = Math.hypot(c.x, c.z) / h;
  if (ratio < P.CRASH_EXT_RATIO) return;
  c.cooldown = CRASH_COOLDOWN;
  c.x = 0; c.z = 0;
  const dmg = Math.round(P.CRASH_DAMAGE_BASE + (vInto - P.CRASH_MIN_SPEED) * P.CRASH_DAMAGE_PER_SPEED);
  const hit = new THREE.Vector3(px, py, pz);
  // 対人VS: 相手の機体の衝突エフェクトは相手の端末から届く（こちらの判定では出さない）。自分の機体の衝突は相手へ知らせる
  if (!netIsOpponentMech(u)) spawnCrashEffect(hit, nx, nz, vInto);
  if (u === mech && netMatch.active) netSendCrashFx(hit, nx, nz, vInto);
  if (u === mech) {
    damagePlayer(dmg, hit.clone().addScaledVector(new THREE.Vector3(-nx, 0, -nz), 2), 0, null, null, 'crash');
    triggerHitFeedback(vInto * 1.4);
  } else {
    const ent = u.kind ? u : enemies.find((e) => e.mech === u);
    if (ent && ent.alive) damageEnemy(ent, dmg, hit, bmHex('orange-400'), 0, null, 'crash');
  }
  u.lastCrash = { speed: vInto, damage: dmg, t: simTime };
}

// 激しい破壊のエフェクト。(nx, nz) は面から外向き。強さは速さに比例
const _crashTmp = new THREE.Vector3();
function spawnCrashEffect(p, nx, nz, speed) {
  playMechSound('crash', p.distanceTo(mech.pos) < 4 ? mech : p.clone(), Math.min(1.2, 0.5 + speed / 40));
  const s = THREE.MathUtils.clamp((speed - MECH_PARAMS.CRASH_MIN_SPEED) / 15 + 0.35, 0.35, 1.6);
  const gy = getGroundHeightAt(p.x, p.z);
  // 火花: 面から外へ扇状に飛び散る
  const sparks = Math.round(18 + 46 * s);
  for (let i = 0; i < sparks; i++) {
    if (frictionSparks.length >= MAX_FRICTION_SPARKS) frictionSparks.shift();
    const sp = (8 + fxRandom() * 18) * (0.6 + 0.5 * s);
    const tx = -nz, tz = nx;   // 面に沿う向き
    const side = (fxRandom() - 0.5) * 2.2, up = (fxRandom() - 0.25) * 1.4;
    const len = Math.hypot(1, side, up);
    const maxLife = 0.18 + fxRandom() * 0.3;
    frictionSparks.push({
      x: p.x, y: p.y, z: p.z,
      vx: (nx + tx * side) / len * sp, vy: up / len * sp * FX_SPARK_UP_SCALE, vz: (nz + tz * side) / len * sp,
      groundY: gy, heat: 0.9 + fxRandom() * 0.1, width: 0.04 + fxRandom() * 0.05, streakScale: 0.035,
      life: maxLife, maxLife
    });
  }
  // 壁の破片: 灰色の塊が面から外へ
  _crashTmp.set(nx * (5 + 9 * s), 2 + 3 * s, nz * (5 + 9 * s));
  spawnParticles(p, _crashTmp, bmHex('slate-400'), Math.round(10 + 26 * s), 7 + 7 * s, 1.3 + 0.6 * s);
  spawnParticles(p, _crashTmp, bmHex('stone-800'), Math.round(6 + 14 * s), 6 + 6 * s, 1.6 + 0.8 * s);
  // 砂煙: 面に沿って広がる
  const puffs = Math.round(4 + 8 * s);
  for (let i = 0; i < puffs; i++) {
    const a = (fxRandom() - 0.5) * 2.4;
    const vx = nx * (2 + 4 * s) + -nz * a * 3, vz = nz * (2 + 4 * s) + nx * a * 3;
    spawnBlastDustPuff(p.x + nx * 0.4, p.y - 0.4 + fxRandom() * 1.2, p.z + nz * 0.4, vx, 0.6 + fxRandom() * 1.5, vz,
      1.2 + 0.6 * s, 3.5 + 3 * s, 0.55, 0.9 + fxRandom() * 0.6, bmHex('slate-500'));
  }
  // 衝撃の閃光と衝撃波の輪（面と平行）
  spawnRadialParticles(p, 4, 10 + 8 * s, bmHex('orange-300'), Math.round(6 + 10 * s), 1.1 + 0.4 * s, 0.08, 0.18, 0.8);
  if (typeof spawnSonicBoom === 'function') spawnSonicBoom(p.clone(), new THREE.Vector3(nx, 0, nz), 0.5 + 0.6 * s, new THREE.Color(bmHex('white')));
}

// 地上の敵メカ・ドローン: 動けなかったとき（障害物に止められたとき）に呼ぶ。
// 面の向きが分からないときは、進んでいた向きの逆を面の外向きとし、速さ全体をぶつかる速さとする
function noteCrashUnitBlocked(e, nx = 0, nz = 0, vInto = -1) {
  const h = Math.hypot(e.vel.x, e.vel.z);
  if (h < 1e-3) return;
  if (vInto < 0 || (nx === 0 && nz === 0)) { nx = -e.vel.x / h; nz = -e.vel.z / h; vInto = h; }
  const r = e.kind === 'DRONE' ? 1.1 : MECH_RADIUS;
  const y = e.kind === 'DRONE' ? e.pos.y + TORSO_CORE_Y : e.pos.y + TORSO_CORE_Y;
  noteCrashContact(e, nx, nz, vInto, e.pos.x - nx * r, y, e.pos.z - nz * r);
}
