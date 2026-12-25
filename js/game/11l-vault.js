// ============================================================================
// 11l-vault.js
// カバーからの乗り越え（パルクール）: カバー中にタップすると、遮蔽物に手をついて跳び越え、そのまま前へダッシュする
//   登り（VAULT_CLIMB_TIME 秒）: 遮蔽物の上端まで一気に体を引き上げる。このあいだだけ、その遮蔽物との当たりを見ない（10-movement-routing.js）
//   → 上端を越えたら、前ブースト（タップ）と同じ速さで飛び出す。そこから先はふだんの当たり判定（厚い遮蔽物なら上を滑ってから降りる）
//   タップの向き＝視点の正面が壁から大きく外れているとき・頭上がふさがっているときは、ふだんの前ブースト
//   登りのあいだのタップ・フリックは覚えておき、飛び出した瞬間に行う
//   動き（見た目）は 05f-frame-motion.js の addFrameVaultPose。数値は docs/mech-params.md の「カバー」
// 主な定義: getVaultPlan, startMechVault, updateMechVault, isMechVaultClimbing, startMirroredVault
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const VAULT_FACE = 0.42;          // 視点の正面と、壁へ向かう向きの一致（内積）がこれ以上なら乗り越える（壁の正面から約65度まで）
const VAULT_CLEAR = 0.12;         // 上端からこれだけ高い所を越える（m）
const VAULT_LEAN_IN = 0.45;       // 登りきったとき、体の中心が遮蔽物の縁より手前にいる距離（m）
const VAULT_OVER_TIME = 0.32;     // 飛び出してから、乗り越えの姿勢を残す時間（秒）

function isMechVaultClimbing(m) { return Boolean(m.vault && !m.vault.over && !m.vault.mirror); }

// 乗り越えられるなら { obs, nx, nz（壁へ向かう向き）, dist（登りのあいだに進む距離） }、できなければ null
function getVaultPlan(m) {
  const o = getCoverIgnoreObstacle(m);
  if (!o || !m.isGrounded) return null;
  const dx = THREE.MathUtils.clamp(m.pos.x, o.x - o.halfW, o.x + o.halfW) - m.pos.x, dz = THREE.MathUtils.clamp(m.pos.z, o.z - o.halfD, o.z + o.halfD) - m.pos.z;
  const alongX = Math.abs(dx) > Math.abs(dz), nx = alongX ? Math.sign(dx) : 0, nz = alongX ? 0 : Math.sign(dz);
  if ((!nx && !nz) || -Math.sin(m.yaw) * nx - Math.cos(m.yaw) * nz < VAULT_FACE) return null;
  const dist = Math.max(0.2, Math.abs(alongX ? dx : dz) - VAULT_LEAN_IN), y = o.topY + VAULT_CLEAR;
  // 登る所と、縁を越えた所の頭上・正面がふさがっていないか
  for (const d of [dist * 0.5, dist, dist + 1]) {
    const x = m.pos.x + nx * d, z = m.pos.z + nz * d;
    if (isOutsideArena(x, z, 2.45) || getFootprintGroundHeightAt(x, z, UNIT_FOOT_RADIUS * MESSIAH_SIZE) > o.topY + 0.05) return null;
    for (const b of obstacles) if (b !== o && b.topY > y && b.baseY < y + MECH_HEAD_Y && Math.abs(x - b.x) < b.halfW + MECH_RADIUS - 0.1 && Math.abs(z - b.z) < b.halfD + MECH_RADIUS - 0.1) return null;
  }
  return { obs: o, nx, nz, dist };
}

function startMechVault(m, plan) {
  const mul = getBoostThrustMultiplier(m), T = MECH_PARAMS.VAULT_CLIMB_TIME;
  consumeBoost(MECH_PARAMS.TAP_BOOST_COST, m);
  m.vault = { t: 0, over: 0, obs: plan.obs, x0: m.pos.x, y0: m.pos.y, z0: m.pos.z, nx: plan.nx, nz: plan.nz, dist: plan.dist, y1: plan.obs.topY + VAULT_CLEAR, power: MECH_PARAMS.TAP_BOOST_SPEED * mul, fx: -Math.sin(m.yaw), fz: -Math.cos(m.yaw), hand: false, next: null, mirror: false };
  m.vel.set(0, 0, 0);
  m.isGrounded = false;
  m.airBrakeActive = false; m.airBrakeTimer = 0;
  m.state = 'BOOST'; m.boostSource = 'TAP'; m.boostStage = 1; m.stateTimer = T + 0.42;
  if (m.isLocal) { triggerHaptic(14); showActionFeedback(tx('fb.vault'), bmCss('emerald-400')); }
}

function updateMechVault(dt, m) {
  const v = m.vault;
  if (!v) return;
  if (m.isDestroyed || m.blow || m.dropLocked) { m.vault = null; return; }
  const T = MECH_PARAMS.VAULT_CLIMB_TIME;
  v.t += dt;
  if (v.over || v.mirror) {      // 飛び出したあと（姿勢の残り）
    if (v.t >= T) v.over += dt;
    if (v.over >= VAULT_OVER_TIME) m.vault = null;
    return;
  }
  if (!v.hand && v.t >= T * 0.35) {      // 手をついた所から土ぼこり
    v.hand = true;
    spawnParticles(new THREE.Vector3(m.pos.x + v.nx * (v.dist + VAULT_LEAN_IN), v.obs.topY, m.pos.z + v.nz * (v.dist + VAULT_LEAN_IN)), new THREE.Vector3(-v.nx * 2, 2.5, -v.nz * 2), bmHex('slate-300'), 6, 2.4, 0.5);
    if (m.isLocal) triggerHaptic(10);
  }
  if (v.t < T - 1e-6) {
    // 先に体を引き上げ、遅れて前へ出る。速さは「次の刻みにいたい場所」から決める（重力の分は足しておく）
    const u = Math.min(1, v.t / T), up = 1 - (1 - u) * (1 - u), go = u ** 1.7 * v.dist;
    m.vel.set((v.x0 + v.nx * go - m.pos.x) / dt, (v.y0 + (v.y1 - v.y0) * up - m.pos.y) / dt + MECH_PARAMS.MECH_GRAVITY * dt * 0.5, (v.z0 + v.nz * go - m.pos.z) / dt);
    m.isGrounded = false;
    return;
  }
  // 飛び出し: 前ブーストと同じ速さで、タップした向きへ
  v.over = dt;
  m.pos.y = Math.max(m.pos.y, v.obs.topY + 0.01);
  m.vel.set(v.fx * v.power, MECH_PARAMS.VAULT_HOP_SPEED, v.fz * v.power);
  m.isGrounded = false;
  m.state = 'BOOST'; m.stateTimer = 0.42;
  if (!m.thrusterKickDir) m.thrusterKickDir = new THREE.Vector3();
  m.thrusterKick = m.thrusterFlash = Math.min(THRUSTER_KICK_MAX, v.power / THRUSTER_KICK_DV);
  m.thrusterKickDir.set(v.fx, 0, v.fz); m.thrusterKickSerial = (m.thrusterKickSerial || 0) + 1; m.thrusterKickType = 'TAP';
  spawnParticles(m.pos.clone().add(new THREE.Vector3(-v.fx * 0.8, 0, -v.fz * 0.8)), new THREE.Vector3(-v.fx * 10, 0, -v.fz * 10), bmHex('sky-400'), 12, 4, VERNIER_FX_SCALE);
  if (m.isLocal) kickSpringCamera(0, 0, 6.5 * v.power / MECH_PARAMS.TAP_BOOST_SPEED);
  if (v.next) { const c = v.next; v.next = null; execMechCommand(m, c); }
}

// 対人VS の参加側の相手機: 姿勢だけ（位置はホストから届く）
function startMirroredVault(m) { m.vault = { t: 0, over: 0, mirror: true }; }
