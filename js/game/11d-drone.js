// ============================================================================
// 11d-drone.js
// 敵: 空中浮遊ドローン（全マップ）
//   ・地面（屋上を含む、真下の一番高い面）から 5〜10m の高さに浮かび、ゆっくり高度を変えながら自機の周りを回り込む
//   ・武装は連射機銃（一発の威力が低い）。射程内で射線が通ると、短い間隔で連射して少し休む
//   ・撃破されると落下しながら予兆の火花を散らし、2秒後に爆発（11c-wreck-explosion.js 共通）
//   ・再出撃は高度 20m からの自由落下。高度 10m 以下でローターが効き始め、浮遊高度へ戻る
//   位置 e.pos は他の敵と同じく「足元」の扱い（胴体の中心 = e.pos + TORSO_CORE_Y）。高度は胴体の中心で測る。
//   動きと射撃は固定ステップの中で決まる（simRandom）。ローターの回転などの見た目だけ別。
// 主な定義: DRONE_CONFIGS_BY_AREA, DRONE_ALT_MIN, DRONE_ALT_MAX, buildDroneRig, createDroneUnit, updateDroneUnit, respawnDroneUnit, moveDroneWreck
// ============================================================================
'use strict';

const DRONE_ALT_MIN = 5;                 // 浮遊高度（真下の面から胴体の中心まで, m）
const DRONE_ALT_MAX = 10;
const DRONE_HP = 240;
const DRONE_HIT_RADIUS = 1.1;
const DRONE_MAX_SPEED = 11;              // 水平の最高速度（m/秒）
const DRONE_ORBIT_RADIUS = 30;           // 自機の周りを回る半径（m）
const DRONE_ENGAGE_RANGE = 150;          // これより遠ければ持ち場の周りを巡回
// 連射機銃
const DRONE_MG_DAMAGE = 8;               // 一発のダメージ（地上の敵メカの砲は 58）
const DRONE_MG_INTERVAL = 0.08;          // 連射の間隔（秒）
const DRONE_MG_BURST = 14;               // 1回の連射の弾数
const DRONE_MG_PAUSE_MIN = 1.3;          // 連射のあとの休み（秒）
const DRONE_MG_PAUSE_MAX = 2.2;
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
  ]
};

// 真下の一番高い面（地面・屋上）の高さ
function getDroneSurfaceY(x, z) {
  return getSupportHeightAt(x, z, 1e4);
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

  root.updateMatrixWorld(true);
  const boundRadius = Math.round(new THREE.Box3().setFromObject(body).getBoundingSphere(new THREE.Sphere()).radius * 100) / 100;
  scene.add(root);
  return { root, body, rotors, boundRadius };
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

  // 進む先の面が高ければ（建物）、高度を上げるまで水平移動を止める
  const nx = THREE.MathUtils.clamp(e.pos.x + e.vel.x * dt, -ARENA_HALF + 4, ARENA_HALF - 4);
  const nz = THREE.MathUtils.clamp(e.pos.z + e.vel.z * dt, -ARENA_HALF + 4, ARENA_HALF - 4);
  const aheadY = getDroneSurfaceY(nx + e.vel.x * 0.5, nz + e.vel.z * 0.5);
  if (aheadY > coreY - 1.5) {
    e.vel.x *= 0.2;
    e.vel.z *= 0.2;
  } else {
    e.pos.x = nx;
    e.pos.z = nz;
  }

  // ---- 高度: 5〜10m の間をゆっくり上下する（真下と進む先の高い方の面から測る）----
  const alt = DRONE_ALT_MIN + (DRONE_ALT_MAX - DRONE_ALT_MIN) * (0.5 + 0.5 * Math.sin(elapsedSec * 0.45 + e.phase));
  const baseY = Math.max(surfaceY, aheadY);
  const targetCoreY = baseY + alt;
  e.vy += ((targetCoreY - coreY) * 6.0 - e.vy * 3.2) * dt;
  e.pos.y += e.vy * dt;
  // 面にめり込まない
  const minFeetY = baseY + DRONE_ALT_MIN * 0.5 - TORSO_CORE_Y;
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
  const playerCore = new THREE.Vector3(mech.pos.x, mech.pos.y + TORSO_CORE_Y, mech.pos.z);
  const inRange = engage && core.distanceTo(playerCore) <= DRONE_MG_RANGE;
  if (e.burstLeft <= 0 && e.fireCooldown <= 0 && inRange && enemyAttackEnabled && hasLineOfSight(e.pos, mech.pos, false)) {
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
  e.pos.x = THREE.MathUtils.clamp(e.pos.x + e.vel.x * dt, -ARENA_HALF + 3, ARENA_HALF - 3);
  e.pos.z = THREE.MathUtils.clamp(e.pos.z + e.vel.z * dt, -ARENA_HALF + 3, ARENA_HALF - 3);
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
