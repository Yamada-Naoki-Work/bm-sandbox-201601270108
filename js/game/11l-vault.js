// ============================================================================
// 11l-vault.js
// カバーからの乗り越え（パルクール）: カバー中にタップすると、遮蔽物に手をついて跳び越え、そのまま前へダッシュする
//   登り（VAULT_CLIMB_TIME 秒）: 遮蔽物の上端まで一気に体を引き上げる。このあいだだけ、その遮蔽物との当たりを見ない（10-movement-routing.js）
//   → 上端を越えたら、前ブースト（タップ）と同じ速さで飛び出す。そこから先はふだんの当たり判定（厚い遮蔽物なら上を滑ってから降りる）
//   タップの向き＝視点の正面が壁から大きく外れているとき・頭上がふさがっているときは、ふだんの前ブースト
//   登りのあいだのタップ・フリックは覚えておき、飛び出した瞬間に行う
// 手前の遮蔽物の乗り越え: 遮蔽物がカメラ側（視点の後ろ）にあるカバー中に下フリックすると、後ろへ乗り越え、反対側に降りてそのままカバーに入る（plan.back）
//   登りは同じ。そのあと上を渡って降りるまで（crossVaultBack）も、その遮蔽物との当たりを見ず、タップ・フリックは着地まで覚えておく
//   反対側に立てない（ふさがっている・高さが違う）とき・遮蔽物が厚すぎるときは、ふだんの後退
// 横の遮蔽物の乗り越え: カバー中に、遮蔽物のある側へ左右フリックすると、登って越え、そのまま横ダッシュが続く（plan.side・getSideVaultPlan）。遮蔽物に沿ったフリックは、ふだんの横スライド
// 横滑りからのカバー（位置の調整）: 左右のスライド中にタップしたとき、正面のすぐ前に腰高の遮蔽物があれば、その場で止まって張り付く（getCoverSnapPlan・startCoverSnap）
//   横滑りが終わって惰性で滑っているあいだも同じ。横の勢いが COVER_SNAP_SIDE_SPEED より遅くなっていれば、乗り越えになる
//   動き（見た目）は 05f-frame-motion.js の addFrameVaultPose。数値は docs/mech-params.md の「カバー」
// 主な定義: getVaultPlan, getSideVaultPlan, startMechVault, updateMechVault, isMechVaultClimbing, startMirroredVault, getCoverSnapPlan, startCoverSnap, updateCoverSnap, planCoverEdge, updateCoverEdge, isTapTakenByCover
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const VAULT_FACE = 0.42;          // 視点の正面と、壁へ向かう向きの一致（内積）がこれ以上なら乗り越える（壁の正面から約65度まで）
const VAULT_SIDE_FACE = 0.72;     // 左右フリックの向きは、これ以上（壁の正面から約44度まで）。遮蔽物の陰での横移動を邪魔しないように、タップより狭い
const VAULT_SIDE_BLEND = 0.68;    // 飛び出す速さ（スライドの速さに対する割合。空中のスライドの出だしと同じ）
const VAULT_CLEAR = 0.12;         // 上端からこれだけ高い所を越える（m）
const VAULT_LEAN_IN = 0.45;       // 登りきったとき、体の中心が遮蔽物の縁より手前にいる距離（m）
const VAULT_OVER_TIME = 0.32;     // 飛び出してから、乗り越えの姿勢を残す時間（秒）
const VAULT_BACK_MAX = 4;         // 後ろへ乗り越えられる遮蔽物の厚さ（m）
const VAULT_BACK_HOP = 0.25;      // 上を渡るときに、さらに浮く高さ（m）
const VAULT_BACK_DROP = 0.4;      // 体の中心が向こうの縁からこれだけ出たら、降り始める（m）

function isMechVaultClimbing(m) { return Boolean(m.vault && (!m.vault.over || m.vault.back) && !m.vault.mirror); }

// 乗り越えられるなら { obs, nx, nz（壁へ向かう向き）, dist（登りのあいだに進む距離） }、できなければ null
// back: 視点の後ろにある遮蔽物を、カメラ側へ越える。降りる場所 land { x, y, z } と、上を渡る距離 far が付く
function getVaultPlan(m, back = false, yaw = m.yaw, face = VAULT_FACE) {
  const o = getCoverIgnoreObstacle(m);
  if (!o || !m.isGrounded) return null;
  const dx = THREE.MathUtils.clamp(m.pos.x, o.x - o.halfW, o.x + o.halfW) - m.pos.x, dz = THREE.MathUtils.clamp(m.pos.z, o.z - o.halfD, o.z + o.halfD) - m.pos.z;
  const alongX = Math.abs(dx) > Math.abs(dz), nx = alongX ? Math.sign(dx) : 0, nz = alongX ? 0 : Math.sign(dz);
  if ((!nx && !nz) || (-Math.sin(yaw) * nx - Math.cos(yaw) * nz) * (back ? -1 : 1) < face) return null;
  const dist = Math.max(0.2, Math.abs(alongX ? dx : dz) - VAULT_LEAN_IN), y = o.topY + VAULT_CLEAR;
  const deep = 2 * (alongX ? o.halfW : o.halfD), far = VAULT_LEAN_IN + deep + MECH_RADIUS + COVER_SNAP_GAP;
  if (back && deep > VAULT_BACK_MAX) return null;
  // 登る所と、縁を越えた所の頭上・正面がふさがっていないか（後ろへは、降りる所まで）
  for (const d of back ? [dist * 0.5, dist, dist + deep * 0.5, dist + deep + VAULT_LEAN_IN] : [dist * 0.5, dist, dist + 1]) {
    const x = m.pos.x + nx * d, z = m.pos.z + nz * d;
    if (isOutsideArena(x, z, 2.45) || getFootprintGroundHeightAt(x, z, UNIT_FOOT_RADIUS * MESSIAH_SIZE) > o.topY + 0.05) return null;
    for (const b of obstacles) if (b !== o && b.topY > y && b.baseY < y + MECH_HEAD_Y && Math.abs(x - b.x) < b.halfW + MECH_RADIUS - 0.1 && Math.abs(z - b.z) < b.halfD + MECH_RADIUS - 0.1) return null;
  }
  if (!back) return { obs: o, nx, nz, dist };
  const x = m.pos.x + nx * (dist + far), z = m.pos.z + nz * (dist + far), gy = getFootprintGroundHeightAt(x, z, UNIT_FOOT_RADIUS * 0.5);
  if (isOutsideArena(x, z, 2.45) || gy > o.topY - 0.8 || gy < o.baseY - 0.9) return null;      // 降りた所でカバーになる高さか
  for (const b of obstacles) if (b !== o && b.topY > gy + 0.1 && b.baseY < gy + MECH_HEAD_Y && Math.abs(x - b.x) < b.halfW + MECH_RADIUS - 0.05 && Math.abs(z - b.z) < b.halfD + MECH_RADIUS - 0.05) return null;
  return { obs: o, nx, nz, dist, back: true, far, deep, land: { x, y: gy, z } };
}

// 左右フリック（sign: 右 1・左 −1）の向きに乗り越えられるなら、その計画。yaw: 視点の向き
function getSideVaultPlan(m, sign, yaw = m.yaw) {
  const go = yaw - sign * Math.PI / 2, plan = getVaultPlan(m, false, go, VAULT_SIDE_FACE);
  return plan && { ...plan, side: sign, yaw: go };
}

function startMechVault(m, plan) {
  const mul = getBoostThrustMultiplier(m), T = MECH_PARAMS.VAULT_CLIMB_TIME;
  consumeBoost(plan.back ? MECH_PARAMS.BACK_COST : plan.side ? MECH_PARAMS.SLIDE_COST : MECH_PARAMS.TAP_BOOST_COST, m);
  m.vault = { t: 0, over: 0, obs: plan.obs, x0: m.pos.x, y0: m.pos.y, z0: m.pos.z, nx: plan.nx, nz: plan.nz, dist: plan.dist, y1: plan.obs.topY + VAULT_CLEAR, power: MECH_PARAMS.TAP_BOOST_SPEED * mul, fx: -Math.sin(m.yaw), fz: -Math.cos(m.yaw), hand: false, next: null, mirror: false };
  if (plan.back) Object.assign(m.vault, { back: true, yaw: Math.atan2(-plan.nx, -plan.nz), far: plan.far, deep: plan.deep, land: plan.land });
  if (plan.side) Object.assign(m.vault, { side: plan.side, yaw: Math.atan2(-plan.nx, -plan.nz), power: MECH_PARAMS.SLIDE_SPEED * VAULT_SIDE_BLEND * mul, fx: -Math.sin(plan.yaw), fz: -Math.cos(plan.yaw) });
  m.vel.set(0, 0, 0);
  m.isGrounded = false;
  m.airBrakeActive = false; m.airBrakeTimer = 0;
  m.state = 'BOOST'; m.boostSource = 'TAP'; m.boostStage = 1; m.stateTimer = T + (plan.back ? 1.5 : 0.42);
  if (m.isLocal) { triggerHaptic(14); showActionFeedback(plan.back ? tx('fb.vault_back') : plan.side ? tx('fb.vault_side') : tx('fb.vault'), bmCss('emerald-400')); }
}

// 手前の遮蔽物の上を渡り、反対側へ降りる。降りたら、その刻みからカバー状態
function crossVaultBack(dt, m, v) {
  v.over += dt;
  const u = v.over * MECH_PARAMS.VAULT_BACK_SPEED / v.far, edge = VAULT_LEAN_IN + v.deep + VAULT_BACK_DROP, sx = v.x0 + v.nx * v.dist, sz = v.z0 + v.nz * v.dist;
  if (u < 1) {
    const go = v.far * u * (1.25 - 0.25 * u), k = Math.min(1, go / edge), fall = Math.max(0, (go - edge) / (v.far - edge));
    const y = v.y1 + VAULT_BACK_HOP * Math.sin(k * Math.PI) + (v.land.y - v.y1) * fall ** 1.4;
    m.vel.set((sx + v.nx * go - m.pos.x) / dt, (y - m.pos.y) / dt + MECH_PARAMS.MECH_GRAVITY * dt * 0.5, (sz + v.nz * go - m.pos.z) / dt);
    m.isGrounded = false;
    return;
  }
  m.vault = null;
  if (Math.hypot(v.land.x - m.pos.x, v.land.z - m.pos.z) < 0.8) { m.pos.set(v.land.x, v.land.y, v.land.z); m.isGrounded = true; }      // 途中で何かに当たって届かなかったときは、その場から落ちるだけ
  m.vel.set(0, 0, 0);
  m.state = 'IDLE'; m.boostSource = 'NONE'; m.stateTimer = 0;
  spawnParticles(m.pos.clone(), new THREE.Vector3(v.nx * 2, 1.5, v.nz * 2), bmHex('slate-300'), 8, 3, 0.5);
  if (m.isLocal) triggerHaptic(18);
  m.coverSnapped = true;      // 05f: 肩を壁に当てる動きを出す
  updateCoverState(0, m);
  if (v.next) execMechCommand(m, v.next);
}

function updateMechVault(dt, m) {
  const v = m.vault;
  if (!v) return;
  if (m.isDestroyed || m.blow || m.dropLocked) { m.vault = null; return; }
  const T = MECH_PARAMS.VAULT_CLIMB_TIME;
  v.t += dt;
  if (v.back && !v.mirror && v.t >= T - 1e-6) { crossVaultBack(dt, m, v); return; }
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
  // 飛び出し: 前ブーストと同じ速さで、タップした向きへ（左右フリックなら、横スライドと同じ状態で横へ）
  v.over = dt;
  m.pos.y = Math.max(m.pos.y, v.obs.topY + 0.01);
  m.vel.set(v.fx * v.power, MECH_PARAMS.VAULT_HOP_SPEED, v.fz * v.power);
  m.isGrounded = false;
  m.state = 'BOOST'; m.stateTimer = 0.42;
  if (v.side) { m.state = 'SLIDE'; m.boostSource = 'FLICK'; m.stateTimer = 0.38; m.slideBlendFactor = 0.55; m.lastSlideSign = v.side; m.lastSlideTime = simTime; }
  if (!m.thrusterKickDir) m.thrusterKickDir = new THREE.Vector3();
  m.thrusterKick = m.thrusterFlash = Math.min(THRUSTER_KICK_MAX, v.power / THRUSTER_KICK_DV);
  m.thrusterKickDir.set(v.fx, 0, v.fz); m.thrusterKickSerial = (m.thrusterKickSerial || 0) + 1; m.thrusterKickType = v.side ? 'FLICK' : 'TAP';
  spawnParticles(m.pos.clone().add(new THREE.Vector3(-v.fx * 0.8, 0, -v.fz * 0.8)), new THREE.Vector3(-v.fx * 10, 0, -v.fz * 10), bmHex(v.side ? 'pink-400' : 'sky-400'), 12, 4, VERNIER_FX_SCALE);
  if (m.isLocal) kickSpringCamera(v.side ? v.side * 1.4 : 0, 0, v.side ? 0.45 : 6.5 * v.power / MECH_PARAMS.TAP_BOOST_SPEED);
  if (v.next) { const c = v.next; v.next = null; execMechCommand(m, c); }
}

// 対人VS の参加側の相手機: 姿勢だけ（位置はホストから届く）。遮蔽物が視点の後ろにあれば後ろへ、横にあれば横への乗り越え
function startMirroredVault(m) {
  m.vault = { t: 0, over: 0, mirror: true };
  let bd = MECH_RADIUS + 1;
  for (const o of obstacles) {
    if (!o.isWaistHigh || m.pos.y > o.topY + 0.5 || m.pos.y < o.baseY - 1) continue;
    const dx = THREE.MathUtils.clamp(m.pos.x, o.x - o.halfW, o.x + o.halfW) - m.pos.x, dz = THREE.MathUtils.clamp(m.pos.z, o.z - o.halfD, o.z + o.halfD) - m.pos.z, d = Math.hypot(dx, dz);
    if (d >= bd || d < 0.01) continue;
    bd = d;
    const alongX = Math.abs(dx) > Math.abs(dz), nx = alongX ? Math.sign(dx) : 0, nz = alongX ? 0 : Math.sign(dz);
    const f = -Math.sin(m.yaw) * nx - Math.cos(m.yaw) * nz;
    m.vault.back = f <= -VAULT_FACE; m.vault.side = Math.abs(f) < VAULT_FACE ? 1 : 0; m.vault.yaw = Math.atan2(-nx, -nz);
  }
}

// ---------------------------------------------------------------- 横滑りからのカバー
const COVER_SNAP_SIDE_SPEED = 3;  // 横の勢いがこれより速ければ、滑っているとみなす（m/秒）
const COVER_SNAP_FACE = 0.5;      // 視点の正面と、壁へ向かう向きの一致（内積。壁の正面から60度まで）
const COVER_SNAP_TIME = 0.1;      // 張り付くまでの時間（秒）
const COVER_SNAP_EDGE = 1.5;      // 遮蔽物の端からこれだけはみ出していても、端へ引き戻して張り付く（m）
const COVER_SNAP_GAP = 0.02;      // 張り付いたときの、当たりの面とのすき間（m）

// ---------------------------------------------------------------- 端の補正
// カバー中の横スライド・カバーに入ったときの惰性で、体が遮蔽物の端からはみ出さないように、端の手前で止める（はみ出していれば引き戻す）
//   もう端にいるときに、その向きへスライドすれば、ふだんどおり外へ出る（planCoverEdge）
const COVER_EDGE_RATE = 9;        // 端までの残り（m）× これ が、端へ向かう速さの上限（m/秒）
const COVER_EDGE_OUT = 0.6;       // 端までの残りがこれより短い所からのスライドは、外へ出る（m）
const COVER_EDGE_PULL = 6;        // 引き戻す速さの上限（m/秒）
const COVER_EDGE_JOIN = 0.6;      // すき間・面のずれがこれ以内で並んだ腰高の遮蔽物は、1つの続きとみなす（m）
const COVER_EDGE_OFF = 0.8;       // 当たりの面からこれより離れたら、止めるのをやめる（m）

// 体の中心がいてよい範囲。faceX: 面が X の向き（面に沿うのは Z）。at: 機体の、面に直交する向きの位置
function getCoverSpan(o, faceX, at) {
  const C = faceX ? 'z' : 'x', H = faceX ? 'halfD' : 'halfW', N = faceX ? 'x' : 'z', M = faceX ? 'halfW' : 'halfD', s = Math.sign(at - o[N]) || 1, face = o[N] + s * o[M];
  let lo = o[C] - o[H], hi = o[C] + o[H];
  for (let grew = true; grew;) {
    grew = false;
    for (const b of obstacles) {
      if (b === o || !b.isWaistHigh || Math.abs(b.topY - o.topY) > 0.6 || Math.abs(b.baseY - o.baseY) > 0.6 || Math.abs(b[N] + s * b[M] - face) > COVER_EDGE_JOIN) continue;
      const a = b[C] - b[H], z = b[C] + b[H];
      if (a > hi + COVER_EDGE_JOIN || z < lo - COVER_EDGE_JOIN || (a >= lo && z <= hi)) continue;
      lo = Math.min(lo, a); hi = Math.max(hi, z); grew = true;
    }
  }
  const mid = (lo + hi) / 2;
  return hi - lo > MECH_RADIUS * 2 ? { lo: lo + MECH_RADIUS, hi: hi - MECH_RADIUS } : { lo: mid, hi: mid };      // 体より狭い遮蔽物は、まん中
}
function getCoverEdge(m, o) {
  const ex = Math.abs(m.pos.x - o.x) - o.halfW, ez = Math.abs(m.pos.z - o.z) - o.halfD, faceX = ex > ez;
  return { obs: o, faceX, ...getCoverSpan(o, faceX, faceX ? m.pos.x : m.pos.z) };
}
// カバー中（または端へ寄せている途中）に始める横スライド。(rx, rz): 滑る向き。端まで余裕があれば、そこで止める
function planCoverEdge(m, rx, rz) {
  const o = isCoverActive(m) ? m.cover.obs : m.coverEdge && m.coverEdge.obs;
  if (!o || o === (m.cover.corner && m.cover.corner.obs)) return null;      // 角撃ち（11m）からは、ふだんのスライドで抜ける
  const e = getCoverEdge(m, o), dir = Math.sign(e.faceX ? rz : rx), p = e.faceX ? m.pos.z : m.pos.x;
  return dir && (dir > 0 ? e.hi - p : p - e.lo) > COVER_EDGE_OUT ? e : null;
}
function updateCoverEdge(dt, m) {
  if (m.netMirror) { m.coverEdge = null; return; }      // 対人VS の参加側で映す相手機: 位置はホストから届く（接触している遮蔽物 m.cover.obs も無い）
  if (m.isDestroyed || m.blow || m.dropLocked || m.vault || m.coverSnap || m.state === 'JUMP' || m.state === 'MELEE') { m.coverEdge = null; return; }
  let e = m.coverEdge;
  if (isCoverActive(m)) e = m.coverEdge = findTouchingCoverObstacle(m) && !isStableBurstEngaged(m) ? getCoverEdge(m, m.cover.obs) : null;
  else if (m.state === 'BOOST' && m.isGrounded) {      // 前ブーストで壁に突き当たっているあいだも、横へ流れて抜けないように
    const o = findTouchingCoverObstacle(m), q = o && getCoverEdge(m, o), p = q && (q.faceX ? m.pos.z : m.pos.x);
    const into = q && (q.faceX ? Math.sin(m.yaw) * Math.sign(m.pos.x - o.x) : Math.cos(m.yaw) * Math.sign(m.pos.z - o.z));
    e = m.coverEdge = q && into > VAULT_SIDE_FACE && p >= q.lo - MECH_RADIUS && p <= q.hi + MECH_RADIUS ? q : null;
  } else if (m.state !== 'SLIDE' && !findTouchingCoverObstacle(m)) e = m.coverEdge = null;
  if (!e) return;
  const o = e.obs, off = e.faceX ? Math.abs(m.pos.x - o.x) - o.halfW : Math.abs(m.pos.z - o.z) - o.halfD;
  if (off - MECH_RADIUS > COVER_EDGE_OFF || m.pos.y >= o.topY - 0.1) { m.coverEdge = null; return; }
  const P = e.faceX ? 'z' : 'x', p = m.pos[P];
  const out = p > e.hi ? e.hi - p : p < e.lo ? e.lo - p : 0;
  if (Math.abs(out) > 0.01) {
    const v = THREE.MathUtils.clamp(out * COVER_EDGE_RATE, -COVER_EDGE_PULL, COVER_EDGE_PULL);
    if (m.state !== 'SLIDE' || m.vel[P] * out <= 0) m.vel[P] += (v - m.vel[P]) * (1 - Math.exp(-30 * dt));
  } else m.vel[P] = THREE.MathUtils.clamp(m.vel[P], Math.min(0, (e.lo - p) * COVER_EDGE_RATE), Math.max(0, (e.hi - p) * COVER_EDGE_RATE));
}

function isMechSliding(m) {
  if (m.state === 'SLIDE') return true;
  if (m.state !== 'IDLE') return false;
  const f = -m.vel.x * Math.sin(m.yaw) - m.vel.z * Math.cos(m.yaw), r = m.vel.x * Math.cos(m.yaw) - m.vel.z * Math.sin(m.yaw);
  return Math.abs(r) > COVER_SNAP_SIDE_SPEED && Math.abs(r) > Math.abs(f);
}

// 張り付けるなら { obs, x, z, yaw }、できなければ null
function getCoverSnapPlan(m) {
  if (!isMechSliding(m)) return null;
  const fx = -Math.sin(m.yaw), fz = -Math.cos(m.yaw), R = MECH_RADIUS + COVER_SNAP_GAP;
  let best = null, bd = MECH_PARAMS.COVER_SNAP_RANGE;
  for (const o of obstacles) {
    if (!o.isWaistHigh || m.pos.y >= o.topY - 0.1 || m.pos.y < o.baseY - 1) continue;
    for (const [nx, nz] of [[Math.sign(fx), 0], [0, Math.sign(fz)]]) {
      if (fx * nx + fz * nz < COVER_SNAP_FACE) continue;
      // d: 当たりの面までのすき間。side: 面に沿った向きの、遮蔽物の中心からのずれ
      const d = nx ? (o.x - nx * o.halfW - m.pos.x) * nx - MECH_RADIUS : (o.z - nz * o.halfD - m.pos.z) * nz - MECH_RADIUS;
      const half = nx ? o.halfD : o.halfW, side = nx ? m.pos.z - o.z : m.pos.x - o.x, sp = getCoverSpan(o, Boolean(nx), nx ? m.pos.x : m.pos.z);
      if (d < -0.3 || d > bd || Math.abs(side) > half + COVER_SNAP_EDGE) continue;
      const to = THREE.MathUtils.clamp(nx ? m.pos.z : m.pos.x, sp.lo, sp.hi), x = nx ? o.x - nx * (o.halfW + R) : to, z = nx ? to : o.z - nz * (o.halfD + R);
      if (isOutsideArena(x, z, 2.45) || Math.abs(getFootprintGroundHeightAt(x, z, UNIT_FOOT_RADIUS * 0.5) - getGroundHeightAt(m.pos.x, m.pos.z)) > MAX_GROUND_STEP_UP) continue;
      // 間や張り付く場所に、ほかの障害物があれば張り付かない
      if (obstacles.some((b) => b !== o && b.topY > m.pos.y + 0.1 && b.baseY < m.pos.y + MECH_HEAD_Y && Math.abs(x - b.x) < b.halfW + MECH_RADIUS - 0.05 && Math.abs(z - b.z) < b.halfD + MECH_RADIUS - 0.05)) continue;
      best = { obs: o, x, z }; bd = d;
    }
  }
  return best;
}

// いまタップすると、近接攻撃ではなく乗り越え・張り付きになるか（近接攻撃の合図を出さないために使う）
function isTapTakenByCover(m) { return isMechVaultClimbing(m) || Boolean(m.coverSnap || m.cornerDash || getVaultPlan(m) || getCornerDashPlan(m) || getCoverSnapPlan(m)); }

function startCoverSnap(m, plan) {
  m.coverSnap = { t: 0, x: plan.x, z: plan.z, next: null };
  m.state = 'BRAKE'; m.boostSource = 'NONE'; m.stateTimer = COVER_SNAP_TIME + 0.05;
  m.airBrakeActive = false; m.airBrakeTimer = 0;
  if (m.isLocal) triggerHaptic(18);
}

// 滑っていた勢いを殺しながら、狙った場所へ一気に寄せる。着いたら、その刻みからカバー状態
function updateCoverSnap(dt, m) {
  const s = m.coverSnap;
  if (!s) return;
  if (m.isDestroyed || m.blow || m.dropLocked || m.vault) { m.coverSnap = null; return; }
  s.t += dt;
  const left = COVER_SNAP_TIME - s.t, gy = getGroundHeightAt(m.pos.x, m.pos.z);
  if (left > dt * 0.5) {
    const k = Math.min(1, dt / (left + dt) * 1.7) / dt;      // 初めに大きく寄せる
    m.vel.set((s.x - m.pos.x) * k, m.isGrounded ? 0 : Math.min(0, (gy - m.pos.y) * k), (s.z - m.pos.z) * k);
    return;
  }
  m.coverSnap = null;
  m.vel.set(0, 0, 0);
  if (Math.hypot(s.x - m.pos.x, s.z - m.pos.z) < 0.6) { m.pos.x = s.x; m.pos.z = s.z; }      // 途中で何かに当たって届かなかったときは、その場で止まるだけ
  if (!m.isGrounded && m.pos.y - gy < 1.2) { m.pos.y = gy; m.isGrounded = true; }
  m.state = 'IDLE'; m.stateTimer = 0;
  m.coverSnapped = true;      // 05f: 肩を壁に当てる動きを出す
  updateCoverState(0, m);
  if (s.next) execMechCommand(m, s.next);
}
