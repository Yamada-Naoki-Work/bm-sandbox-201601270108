// ============================================================================
// 11d-drone.js
// 敵: 空中浮遊ドローン（全マップ）
//   ・地面（屋上を含む、真下の一番高い面）から 5〜10m の高さに浮かび、ゆっくり高度を変えながら自機の周りを回り込む
//   ・武装は連射機銃（一発の威力が低い）。射程内で射線が通ると、短い間隔で連射して少し休む
//   ・撃破されると落下しながら予兆の火花を散らし、2秒後に爆発（11c-wreck-explosion.js 共通）
//   ・再出撃は高度 20m からの自由落下。高度 10m 以下でローターが効き始め、浮遊高度へ戻る
//   ・建物の手前では、先の面を見越して減速しながら上昇し、上空を越える（高さが足りないまま建物へ入らない。壁に沿って滑る）。
//     高度の基準面は、上がるときは素早く・下がるときはゆっくり追うので、屋上の縁で高さが跳ねない
//   位置 e.pos は他の敵と同じく「足元」の扱い（胴体の中心 = e.pos + TORSO_CORE_Y）。高度は胴体の中心で測る。
//   動きと射撃は固定ステップの中で決まる（simRandom）。ローターの回転などの見た目だけ別。
// 主な定義: DRONE_CONFIGS_BY_AREA, DRONE_ALT_MIN, DRONE_ALT_MAX, DRONE_LOOKAHEAD_*, getDroneLookaheadSurfaceY, buildDroneRig, createDroneUnit, updateDroneUnit, respawnDroneUnit, moveDroneWreck
// ============================================================================
'use strict';

const DRONE_ALT_MIN = 5;                 // 浮遊高度（真下の面から胴体の中心まで, m）
const DRONE_ALT_MAX = 10;
const DRONE_HP = 240;
const DRONE_HIT_RADIUS = 1.1;
const DRONE_BOUND_RADIUS = 1.72;        // 機体を包む球の半径（m）。撃破時の爆発の範囲の基準。00174 まで見た目のモデルから測っていた値
const DRONE_MAX_SPEED = 11;              // 水平の最高速度（m/秒）
const DRONE_ORBIT_RADIUS = 30;           // 自機の周りを回る半径（m）
const DRONE_ENGAGE_RANGE = 150;          // これより遠ければ持ち場の周りを巡回
// 建物を越える動き（高度の基準面と先読み）
const DRONE_LOOKAHEAD_TIME = 1.4;        // 進む先をこの秒数ぶん先まで見る
const DRONE_LOOKAHEAD_MIN = 6;           // 先読みの最短距離（m）
const DRONE_LOOKAHEAD_SAMPLES = 5;       // 先読みで面の高さを調べる点の数
const DRONE_LOOKAHEAD_MARGIN_TIME = 0.3; // 上昇が間に合う時間にこの余裕を足した範囲の面だけ、早めに上がる
const DRONE_ENTER_CLEARANCE = 1.4;       // この高さ（胴体の中心と面の差, m）がないと、その上へ水平に入らない
const DRONE_FLOOR_CLEARANCE = 0.9;       // 面にめり込まない最低の高さ（m）。入るときの条件より低いので、ふつうは働かない
const DRONE_CLIMB_SPEED = 8;             // 上昇の最高速度（m/秒）
const DRONE_DESCEND_SPEED = 5;           // 下降の最高速度（m/秒）
const DRONE_VERTICAL_RESPONSE = 6.4;     // 上下の速さが目標に追いつく速さ（/秒）。高さの差 × 1.6 の速さと合わせて行き過ぎない（臨界減衰）
const DRONE_BRAKE_RESPONSE = 7.5;        // 目標より大きく遅れているとき（再出撃の落下を止めるとき等）の追いつく速さ
const DRONE_BASE_RISE_RATE = 6.0;        // 高度の基準面が上がるときの追従の速さ（/秒）
const DRONE_BASE_FALL_RATE = 2.5;        // 下がるとき（下降は DRONE_DESCEND_SPEED で抑えるので、屋上の縁で高さが跳ねない）
// 連射機銃
const DRONE_MG_DAMAGE = 8;               // 一発のダメージ（地上の敵メカの砲は 58）
const DRONE_MG_INTERVAL = 0.08;          // 連射の間隔（秒）
const DRONE_MG_BURST = 7;                // 1回の連射の弾数。00172 で 14 → 7（半分）
const DRONE_MG_PAUSE_MIN = 2.6;          // 連射のあとの休み（秒）。00173 で 1.3〜2.2 → 2.6〜4.4（倍。連射の回数を半分に）
const DRONE_MG_PAUSE_MAX = 4.4;
const DRONE_MG_RANGE = 85;
const DRONE_MG_SPEED = 120;
const DRONE_MG_SPREAD = 0.045;
const DRONE_MG_IMPACT = 0.5;

const DRONE_CONFIGS_BY_AREA = {
  TEST_ARENA: [
    { name: 'DRONE-A1', x: -24, z: -8 },
    { name: 'DRONE-A2', x: 26, z: -44 }
  ],
  VOXEL_CITY: [
    { name: 'DRONE-C1', x: -30, z: -30 },
    { name: 'DRONE-C2', x: 40, z: -70 },
    { name: 'DRONE-C3', x: -60, z: -90 }
  ],
  TOKYO_CITY: [
    { name: 'DRONE-T1', x: 0, z: -110 },
    { name: 'DRONE-T2', x: -80, z: 90 },
    { name: 'DRONE-T3', x: 80, z: -70 }
  ],
  KAWASAKI: [
    { name: 'DRONE-K1', x: 0, z: -140 },
    { name: 'DRONE-K2', x: -110, z: 0 },
    { name: 'DRONE-K3', x: 110, z: 56 }
  ]
};

// 真下の一番高い面（地面・屋上）の高さ
function getDroneSurfaceY(x, z) {
  return getSupportHeightAt(x, z, 1e4, 1e4, true);
}
// ドローンが越えようとせず、壁として避ける所: 高いビル（DRONE_WALL_HEIGHT より上）と、頭上に張り出した障害物
const DRONE_WALL_HEIGHT = 45;   // m（エリアの droneWallHeight で変えられる）
function isDroneWallAt(x, z) {
  const wall = (BATTLE_AREAS[currentAreaKey] || {}).droneWallHeight || DRONE_WALL_HEIGHT;
  for (const o of obstacles) {
    if (!o.passUnder && o.topY - o.baseY <= wall) continue;
    if (Math.abs(x - o.x) <= o.halfW + UNIT_RADIUS && Math.abs(z - o.z) <= o.halfD + UNIT_RADIUS) return true;
  }
  return false;
}

// 進む先（向き dirX/dirZ、距離 dist まで）を調べ、今から上がり始めないと間に合わない面の高さ（needY）と、
// 高さが足りない最初の点までの距離（blockDist）を返す。
// speed: 今の水平の速さ。coreY: 胴体の中心の高さ。遠くて上昇が間に合う面は needY に入れない（手前で浮き上がり過ぎない）
function getDroneLookaheadSurfaceY(x, z, dirX, dirZ, dist, speed, coreY) {
  let needY = -Infinity;
  let blockDist = Infinity;
  const enterY = coreY - DRONE_ENTER_CLEARANCE;
  const spd = Math.max(1.0, speed);
  for (let i = 1; i <= DRONE_LOOKAHEAD_SAMPLES; i++) {
    const d = dist * (i / DRONE_LOOKAHEAD_SAMPLES);
    const { x: sx, z: sz } = clampArenaXZ(x + dirX * d, z + dirZ * d, 4);
    if (isDroneWallAt(sx, sz)) { if (blockDist === Infinity) blockDist = d; break; }
    const y = getDroneSurfaceY(sx, sz);
    if (y > enterY && blockDist === Infinity) blockDist = d;
    const climbTime = Math.max(0, y + DRONE_ALT_MIN - coreY) / DRONE_CLIMB_SPEED;
    if (d / spd <= climbTime + DRONE_LOOKAHEAD_MARGIN_TIME && y > needY) needY = y;
  }
  return { needY, blockDist };
}

function buildDroneRig() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = TORSO_CORE_Y;
  root.add(body);
  const hullMat = new THREE.MeshStandardMaterial({ color: bmHex('slate-700'), roughness: 0.45, metalness: 0.7 });
  const accentMat = new THREE.MeshStandardMaterial({ color: bmHex('red-700'), roughness: 0.4, metalness: 0.5 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: bmHex('red-500') });
  const rotorMat = new THREE.MeshBasicMaterial({ color: bmHex('slate-300'), transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });

  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.34, 1.15), hullMat);
  body.add(hull);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.7), accentMat);
  top.position.y = 0.24;
  body.add(top);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.06), eyeMat);
  eye.position.set(0, 0.02, -0.6);
  body.add(eye);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.7), hullMat);
  gun.position.set(0, -0.26, -0.35);
  body.add(gun);

  const rotors = [];
  [[-0.78, -0.78], [0.78, -0.78], [-0.78, 0.78], [0.78, 0.78]].forEach(([x, z]) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.9), hullMat);
    arm.position.set(x * 0.55, 0.04, z * 0.55);
    arm.rotation.y = Math.atan2(x, z);
    body.add(arm);
    const rotor = new THREE.Mesh(new THREE.CircleGeometry(0.42, 18), rotorMat);
    rotor.rotation.x = -Math.PI / 2;
    rotor.position.set(x, 0.16, z);
    body.add(rotor);
    rotors.push(rotor);
  });

  // 大きさ（撃破時の爆発の範囲の基準）は見た目から測らず固定（DRONE_BOUND_RADIUS）
  const boundRadius = DRONE_BOUND_RADIUS;
  scene.add(root);
  skipClearMaterials(root);
  const batches = batchRigMeshes(root);   // 同じ材質の部品をまとめて描く（05b-rig-batch.js）
  return { root, body, rotors, boundRadius, batches };
}

function createDroneUnit(cfg, id) {
  const rig = buildDroneRig();
  const alt = (DRONE_ALT_MIN + DRONE_ALT_MAX) * 0.5;
  const y = getDroneSurfaceY(cfg.x, cfg.z) + alt - TORSO_CORE_Y;
  const e = {
    kind: 'DRONE',
    id,
    name: cfg.name,
    homeX: cfg.x,
    homeZ: cfg.z,
    phase: id * 1.7,
    orbitDir: id % 2 === 0 ? 1 : -1,
    pos: new THREE.Vector3(cfg.x, y, cfg.z),
    vel: new THREE.Vector3(),
    vy: 0,
    baseY: getDroneSurfaceY(cfg.x, cfg.z),
    yaw: 0,
    hp: DRONE_HP,
    maxHp: DRONE_HP,
    alive: true,
    respawnTimer: 0,
    hitRadius: DRONE_HIT_RADIUS,
    wreckTimer: 0,
    wreckRadius: 0,
    wreckSparkTimer: 0,
    falling: false,
    burstLeft: 0,
    shotTimer: 0,
    fireCooldown: 1.0 + id * 0.4,
    hitFlash: 0,
    rig
  };
  rig.root.position.copy(e.pos);
  return e;
}

function updateDroneRigVisual(e, dt) {
  const spin = (e.alive ? 60 : 12) * dt;
  for (let i = 0; i < e.rig.rotors.length; i++) e.rig.rotors[i].rotation.z += (i % 2 === 0 ? spin : -spin);
  e.rig.root.position.copy(e.pos);
  e.rig.root.rotation.y = e.yaw;
  // 進む向きへ少し傾ける
  const fwd = e.vel.x * -Math.sin(e.yaw) + e.vel.z * -Math.cos(e.yaw);
  const side = e.vel.x * Math.cos(e.yaw) + e.vel.z * -Math.sin(e.yaw);
  e.rig.body.rotation.x += (THREE.MathUtils.clamp(-fwd * 0.03, -0.35, 0.35) - e.rig.body.rotation.x) * Math.min(1, dt * 6);
  e.rig.body.rotation.z += (THREE.MathUtils.clamp(-side * 0.03, -0.35, 0.35) - e.rig.body.rotation.z) * Math.min(1, dt * 6);
}

function respawnDroneUnit(e) {
  e.alive = true;
  e.hp = e.maxHp;
  e.pos.set(e.homeX, getDroneSurfaceY(e.homeX, e.homeZ) + RESPAWN_DROP_HEIGHT - TORSO_CORE_Y, e.homeZ);
  e.vel.set(0, 0, 0);
  e.vy = 0;
  e.baseY = getDroneSurfaceY(e.homeX, e.homeZ);
  e.falling = true;
  e.burstLeft = 0;
  e.fireCooldown = 1.0;
  e.rig.root.visible = true;
  e.rig.body.rotation.set(0, 0, 0);
}

function updateDroneUnit(e, dt, elapsedSec, canCombat) {
  const coreY = e.pos.y + TORSO_CORE_Y;
  const surfaceY = getDroneSurfaceY(e.pos.x, e.pos.z);

  // 再出撃の自由落下（高度 DROP_CONTROL_HEIGHT 以下でローターが効く）
  if (e.falling) {
    if (coreY - surfaceY > DROP_CONTROL_HEIGHT) {
      e.vy -= GRAVITY * dt;
      e.pos.y += e.vy * dt;
      updateDroneRigVisual(e, dt);
      return;
    }
    e.falling = false;
  }

  // ---- 水平の動き: 自機の周りを回り込む（遠ければ持ち場を巡回）----
  const toPlayerX = mech.pos.x - e.pos.x;
  const toPlayerZ = mech.pos.z - e.pos.z;
  const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);
  const engage = canCombat && !mech.isDestroyed && Math.hypot(mech.pos.x - e.homeX, mech.pos.z - e.homeZ) < DRONE_ENGAGE_RANGE;
  let goalX, goalZ;
  if (engage) {
    const ang = Math.atan2(e.pos.z - mech.pos.z, e.pos.x - mech.pos.x) + e.orbitDir * 0.5;
    goalX = mech.pos.x + Math.cos(ang) * DRONE_ORBIT_RADIUS;
    goalZ = mech.pos.z + Math.sin(ang) * DRONE_ORBIT_RADIUS;
  } else {
    const ang = elapsedSec * 0.3 + e.phase;
    goalX = e.homeX + Math.cos(ang) * 14;
    goalZ = e.homeZ + Math.sin(ang) * 14;
  }
  const gx = goalX - e.pos.x;
  const gz = goalZ - e.pos.z;
  const gd = Math.hypot(gx, gz);
  const spd = Math.min(DRONE_MAX_SPEED, gd * 1.2);
  const tvx = gd > 0.1 ? (gx / gd) * spd : 0;
  const tvz = gd > 0.1 ? (gz / gd) * spd : 0;
  const a = 1.0 - Math.exp(-2.5 * dt);
  e.vel.x += (tvx - e.vel.x) * a;
  e.vel.z += (tvz - e.vel.z) * a;

  // ---- 建物を越える: 進む先を先読みし、高さが足りない面の手前では減速しながら上昇する ----
  // （以前は面の上へそのまま入り込み、真下の面にめり込まないよう高さを一気に持ち上げていたため、座標が跳んでいた）
  const hSpd = Math.hypot(e.vel.x, e.vel.z);
  const goalSpd = Math.hypot(tvx, tvz);
  let dirX = 0, dirZ = 0;
  if (hSpd > 0.3) { dirX = e.vel.x / hSpd; dirZ = e.vel.z / hSpd; }
  else if (goalSpd > 0.3) { dirX = tvx / goalSpd; dirZ = tvz / goalSpd; }
  const lookDist = Math.max(DRONE_LOOKAHEAD_MIN, Math.max(hSpd, goalSpd) * DRONE_LOOKAHEAD_TIME);
  const ahead = (dirX !== 0 || dirZ !== 0)
    ? getDroneLookaheadSurfaceY(e.pos.x, e.pos.z, dirX, dirZ, lookDist, hSpd, coreY)
    : { needY: surfaceY, blockDist: Infinity };
  // 向かう先（目標の向き）も見て、両方の向きで行く手を塞ぐ面のときだけ早めに上がる
  // （曲がりながら飛ぶとき、横をかすめるだけの建物のために浮き上がらない。ぶつかりそうなら下の減速・壁沿いで止まる）
  let needY = ahead.needY;
  if (goalSpd > 0.3 && (dirX * tvx + dirZ * tvz) / goalSpd < 0.98) {
    const aheadGoal = getDroneLookaheadSurfaceY(e.pos.x, e.pos.z, tvx / goalSpd, tvz / goalSpd, lookDist, hSpd, coreY);
    needY = Math.min(needY, aheadGoal.needY);
  }
  const aheadY = Math.max(surfaceY, needY);
  if (ahead.blockDist < Infinity && hSpd > 1e-3) {
    // 上昇しきるまでに着く速さまで落とす（壁の 1m 手前で止まれる速さ）
    const bc = clampArenaXZ(e.pos.x + dirX * ahead.blockDist, e.pos.z + dirZ * ahead.blockDist, 4);
    const blockY = getDroneSurfaceY(bc.x, bc.z);
    const need = Math.max(aheadY, blockY) + DRONE_ENTER_CLEARANCE - coreY;
    const climbTime = Math.max(0.05, need / DRONE_CLIMB_SPEED);
    const cap = Math.max(0, ahead.blockDist - 1.0) / climbTime;
    if (hSpd > cap) {
      const k = cap / hSpd;
      e.vel.x *= k;
      e.vel.z *= k;
    }
  }

  // 水平に動かす。高さが足りない面へは入らず、入れる軸だけ動いて壁に沿って滑る
  const enterLimitY = coreY - DRONE_ENTER_CLEARANCE;
  const { x: nx, z: nz } = clampArenaXZ(e.pos.x + e.vel.x * dt, e.pos.z + e.vel.z * dt, 4);
  if (getDroneSurfaceY(nx, nz) <= enterLimitY) {
    e.pos.x = nx;
    e.pos.z = nz;
  } else if (getDroneSurfaceY(nx, e.pos.z) <= enterLimitY) {
    noteCrashUnitBlocked(e, 0, -Math.sign(e.vel.z), Math.abs(e.vel.z));   // 衝突ダメージの判定（11f-crash.js）
    e.pos.x = nx;
    e.vel.z = 0;
  } else if (getDroneSurfaceY(e.pos.x, nz) <= enterLimitY) {
    noteCrashUnitBlocked(e, -Math.sign(e.vel.x), 0, Math.abs(e.vel.x));
    e.pos.z = nz;
    e.vel.x = 0;
  } else {
    noteCrashUnitBlocked(e);
    e.vel.x = 0;
    e.vel.z = 0;
  }

  // ---- 高度: 5〜10m の間をゆっくり上下する ----
  // 基準面 = 真下と進む先の高い方。上がるときは素早く、下がるときはゆっくり追う
  const baseTarget = aheadY;
  if (!Number.isFinite(e.baseY)) e.baseY = baseTarget;
  const baseRate = baseTarget > e.baseY ? DRONE_BASE_RISE_RATE : DRONE_BASE_FALL_RATE;
  e.baseY += (baseTarget - e.baseY) * (1.0 - Math.exp(-baseRate * dt));
  const alt = DRONE_ALT_MIN + (DRONE_ALT_MAX - DRONE_ALT_MIN) * (0.5 + 0.5 * Math.sin(elapsedSec * 0.45 + e.phase));
  const targetCoreY = Math.max(e.baseY, surfaceY) + alt;
  // 目標の高さへ向かう上下の速さ（上昇・下降の最高速度で抑える）。爆風で浮いた勢いは少しずつ収まる
  const desiredVy = THREE.MathUtils.clamp((targetCoreY - coreY) * 1.6, -DRONE_DESCEND_SPEED, DRONE_CLIMB_SPEED);
  const vResp = (desiredVy - e.vy) > 6 ? DRONE_BRAKE_RESPONSE : DRONE_VERTICAL_RESPONSE;
  e.vy += (desiredVy - e.vy) * (1.0 - Math.exp(-vResp * dt));
  e.pos.y += e.vy * dt;
  // 面にめり込まない（高さの足りない面へは水平に入らないので、ふつうは働かない）
  const minFeetY = getDroneSurfaceY(e.pos.x, e.pos.z) + DRONE_FLOOR_CLEARANCE - TORSO_CORE_Y;
  if (e.pos.y < minFeetY) {
    e.pos.y = minFeetY;
    if (e.vy < 0) e.vy = 0;
  }

  // ---- 向き: 自機を見る（遠ければ進む向き）----
  const desiredYaw = engage
    ? Math.atan2(-toPlayerX, -toPlayerZ)
    : (Math.hypot(e.vel.x, e.vel.z) > 0.3 ? Math.atan2(-e.vel.x, -e.vel.z) : e.yaw);
  let yawDiff = desiredYaw - e.yaw;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  e.yaw += yawDiff * (1.0 - Math.exp(-5.0 * dt));

  // ---- 連射機銃 ----
  if (e.fireCooldown > 0) e.fireCooldown -= dt;
  const core = getEnemyCoreCenter(e);
  const playerCore = new THREE.Vector3(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z);
  const inRange = engage && core.distanceTo(playerCore) <= DRONE_MG_RANGE;
  if (e.burstLeft <= 0 && e.fireCooldown <= 0 && inRange && enemyAttackEnabled && hasLineOfSight(e.pos, mech.pos, false, null, TORSO_CORE_Y, MESSIAH_CORE_Y)) {
    e.burstLeft = DRONE_MG_BURST;
    e.shotTimer = 0;
  }
  if (e.burstLeft > 0) {
    e.shotTimer -= dt;
    if (e.shotTimer <= 0) {
      e.shotTimer = DRONE_MG_INTERVAL;
      e.burstLeft--;
      if (inRange && enemyAttackEnabled) {
        const muzzle = core.clone().add(new THREE.Vector3(0, -0.28, 0)).addScaledVector(new THREE.Vector3(-Math.sin(e.yaw), 0, -Math.cos(e.yaw)), 0.7);
        const aimPt = compensateBulletDrop(muzzle, playerCore.clone().addScaledVector(mech.vel, 0.12), DRONE_MG_SPEED);
        const dir = aimPt.sub(muzzle).normalize();
        dir.x += (simRandom() - 0.5) * DRONE_MG_SPREAD;
        dir.y += (simRandom() - 0.5) * DRONE_MG_SPREAD;
        dir.z += (simRandom() - 0.5) * DRONE_MG_SPREAD;
        dir.normalize();
        spawnProjectile(muzzle, dir, DRONE_MG_SPEED, DRONE_MG_DAMAGE, bmHex('amber-400'), false, e.pos, DRONE_MG_IMPACT, DRONE_MG_RANGE);
        spawnMuzzleFlash(muzzle, dir, DRONE_MG_IMPACT);
      }
      if (e.burstLeft <= 0) {
        e.fireCooldown = DRONE_MG_PAUSE_MIN + (DRONE_MG_PAUSE_MAX - DRONE_MG_PAUSE_MIN) * simRandom();
      }
    }
  }

  if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
  updateDroneRigVisual(e, dt);
}

// 撃破されたドローンの残骸: 重力で落ち、とどめの勢いで流れる。面に落ちたら滑る
function moveDroneWreck(e, dt) {
  const drag = Math.exp(-WRECK_AIR_DRAG * dt);
  e.vel.x *= drag;
  e.vel.z *= drag;
  e.vy -= GRAVITY * dt;
  { const c = clampArenaXZ(e.pos.x + e.vel.x * dt, e.pos.z + e.vel.z * dt, 3); e.pos.x = c.x; e.pos.z = c.z; }
  e.pos.y += e.vy * dt;
  const floorFeetY = getSupportHeightAt(e.pos.x, e.pos.z, e.pos.y + TORSO_CORE_Y) - TORSO_CORE_Y + 0.25;
  if (e.pos.y < floorFeetY) {
    e.pos.y = floorFeetY;
    e.vy = 0;
    const g = Math.exp(-WRECK_GROUND_DRAG * 3 * dt);
    e.vel.x *= g;
    e.vel.z *= g;
  }
  updateDroneRigVisual(e, dt);
}
