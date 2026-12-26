// ============================================================================
// 11e-rival.js
// 敵: ライバル機（自機と同じ性能のメカ。対人戦で駆け引きが成立するかを試すための相手）
//
//   ・機体は自機と同じ createMechState() で作り、同じ simulateMech()（ブースト・慣性・衝突・逆噴射など）で動く
//   ・操作は AI が自機と同じコマンド（TAP / FLICK / AIM / RETRO。11b-mech-commands.js）を積んで行う。プレイヤーにできない動きはしない
//   ・武装は自機の初期装備と同じ（左: BL ブレード、右: AR アサルトライフル）。照準合わせ・リロード・射程も自機と同じ処理（updateArmWeapon）
//   ・武器は、付けている物の中から距離に合わせて持ち替える（自機と同じ EQUIP コマンド。updateRivalSwap）
//   ・HP・被弾コリジョン・再出撃までの時間も自機と同じ
//   ・敵の一覧（enemies）には「敵ユニット」として入る。位置・速度は機体の状態をそのまま見せる（e.mech）
//   呼び出し方: テストモードの「ライバル機のみ」・対人VS（DUEL。ライバル機だけと戦う）、または設定の「ライバル機」ボタン（今の試合に加える）
// 主な定義: rivalSummoned, testRivalOnly, debugEnemyInvincible, createRivalUnit, detachRivalMech, onRivalDestroyed, respawnRivalUnit, updateRivalUnit, setRivalSummoned
// ============================================================================
'use strict';

const RIVAL_LOADOUT = { LEFT: 'BL', RIGHT: 'AR' };
let testLoadout = null;     // 武装を選んで始めた試合 { own: 始める前の自機の武装, rival: { LEFT, RIGHT }（標準なら null）, rivalCarry: 持ち込む武装 }（16-app-ui.js の startModeWithLoadout）
function getRivalLoadout() { return testLoadout && testLoadout.rival ? testLoadout.rival : RIVAL_LOADOUT; }
let netRivalFrame = null;   // 対人VS の相手が選んでいる機体（15b-net-match.js が入れる）。null なら自機と同じ機体
const RIVAL_PALETTE = { main: bmHex('slate-800'), sub: bmHex('slate-900'), accent: bmHex('amber-500'), visor: bmHex('red-500') };
const RIVAL_SPAWN_BY_AREA = {
  TEST_ARENA: { x: 0, z: -30 },
  VOXEL_CITY: { x: 10, z: -42 },
  TOKYO_CITY: { x: 0, z: -58 },
  KAWASAKI: { x: 0, z: -40 }
};
const RIVAL_DECIDE_MIN = 0.28;           // 動きを決め直す間隔（秒）
const RIVAL_DECIDE_MAX = 0.65;
const RIVAL_PREFERRED_RANGE = 34;        // 保とうとする距離（m）
const RIVAL_LOCK_FOV = 0.45;             // 正面からこの角度（ラジアン）以内で、射線が通り続けるとロックオン
const RIVAL_BOOST_RESERVE = 22;          // ブーストゲージがこれ以下なら回避・接近を控える

let rivalSummoned = false;               // 設定の「ライバル機」が ON（試合をやり直しても出す）
let testRivalOnly = false;               // テストモードで「ライバル機のみ」を選んだ（地上の敵メカ・ドローンを出さない）
// 操作テスト（16h-control-test.js）の状態。muzzle: 弾の出る位置
const controlTest = { active: false, starting: false, model: null, saved: null, muzzle: null };
let debugEnemyInvincible = false;        // デバッグ: 敵の HP が 1 より下がらない

function getRivalSpawn() {
  return RIVAL_SPAWN_BY_AREA[currentAreaKey] || RIVAL_SPAWN_BY_AREA.TEST_ARENA;
}

const RIVAL_EMBLEM = 6;   // 一人プレイのライバル機のエンブレム（鴉）
// 00531 対AI戦の乱戦: AI の数（1〜5。自機と合わせて最大 6 機）。2 機目からの AI は、名前に番号・別の色・別のエンブレム（15n-vs-ffa.js）
let vsAiCount = 1;
const VS_AI_EMBLEMS = [6, 3, 4, 1, 7];
const VS_AI_PAINTS = ['', 'rosso', 'sand', 'snow', 'violet'];      // 1 機目はふだんのライバル機の色
// 乱戦の AI を作る（spawnEnemies の 1VS1 から）。k: 1〜。出撃地点は、1 機目がエリアの決まった場所、2 機目からは中心のまわり
function createVsAiUnit(k, n) {
  if (k === 1) {
    const e = createRivalUnit(); e.ffaKey = 1;
    if (n >= 2) e.profile = { get pilot() { return tx('rival.pilot_n', { n: 1 }); }, get mech() { return tx('rival.mech'); }, emblem: RIVAL_EMBLEM };      // 乱戦では 1 機目にも番号（ほかと見分けるため）
    return e;
  }
  const a = ((k - 1) / n) * Math.PI * 2 + Math.PI / 2, r = Math.min(70, ARENA_HALF * 0.55);
  const e = createRivalUnit({ id: 100 + k - 1, spawn: { x: Math.sin(a) * r, z: Math.cos(a) * r } });
  e.ffaKey = k;
  e.profile = { get pilot() { return tx('rival.pilot_n', { n: k }); }, get mech() { return tx('rival.mech'); }, emblem: VS_AI_EMBLEMS[k - 1] };
  const p = MECH_PAINT_PRESETS.find((q) => q.key === VS_AI_PAINTS[k - 1]);
  if (p) applyMechPaint(e.rig, 'ai' + k, p.c, RIVAL_PALETTE);
  return e;
}
// 乱戦の AI が狙う相手: 少し前に撃ってきた相手、なければいちばん近い相手。決めた相手は 4 秒は変えない（倒れたら替える）
const RIVAL_FFA_KEEP = 4;
function getRivalTarget(e) {
  if (!vsFfa.on) return playerAsTarget;
  const cur = e.aiTarget, m = e.mech;
  if (cur && cur.alive && simTime - (e.aiTargetT || 0) < RIVAL_FFA_KEEP) return cur;
  const h = e.lastHit, by = h && simTime - h.t < 3 ? (h.by === 0 ? playerAsTarget : h.by) : null;
  let best = by && by !== e && by.alive ? by : null;
  if (!best) {
    let dist = Infinity;
    const list = [playerAsTarget, ...enemies.filter((u) => u !== e && u.mech && u.ffaKey)];
    for (const u of list) { if (!u.alive) continue; const d = u.pos.distanceTo(m.pos) * (0.85 + simRandom() * 0.3); if (d < dist) { dist = d; best = u; } }
  }
  if (best !== cur) { m.lock.lockedTarget = null; m.lock.left = createArmLockState(); m.lock.right = createArmLockState(); e.lockAcquire = 0; }
  e.aiTarget = best || playerAsTarget; e.aiTargetT = simTime;
  return e.aiTarget;
}
// opt = { id, spawn: { x, z } }: 2 機目からのライバル機（ベンチマーク。16r-benchmark.js）。ふだんは省略（1 機だけ・id 100・エリアごとの出撃地点）
function createRivalUnit(opt = null) {
  const sp = (opt && opt.spawn) || getRivalSpawn(), unitId = opt && opt.id ? opt.id : 100;
  const gy = getGroundHeightAt(sp.x, sp.z);
  const m = createMechState({
    id: unitId,
    isLocal: false,
    spawn: { x: sp.x, y: gy, z: sp.z },
    equippedArms: { ...getRivalLoadout() }, carry: testLoadout && testLoadout.rivalCarry ? { loadout: testLoadout.rivalCarry.loadout, slots: { ...testLoadout.rivalCarry.slots } } : null,   // 持ち替えで slots が変わるので写しを持つ
    lock: { lockedTarget: null, left: createArmLockState(), right: createArmLockState() }
  });
  m.yaw = Math.PI;   // 自機の方（+Z）を向く
  const rig = buildMessiahRig(RIVAL_PALETTE, netRivalFrame || playerFrameStyle);
  if (rig.leftGunMesh) rig.leftGunMesh.visible = false;
  if (rig.leftBladeMesh) rig.leftBladeMesh.visible = true;
  if (rig.rightGunMesh) rig.rightGunMesh.visible = true;
  if (rig.rightBladeMesh) rig.rightBladeMesh.visible = false;
  const e = {
    kind: 'RIVAL',
    id: unitId,
    spawn: (opt && opt.spawn) || null,
    name: 'RIVAL TA-17',
    // メサイアのパイロット情報（敵メサイア名称情報・撃破者の表示に使う）。一人プレイのライバル機は固定、対人VS は相手の登録内容（15b-net-match.js）
    profile: { get pilot() { return tx('rival.pilot'); }, get mech() { return tx('rival.mech'); }, emblem: RIVAL_EMBLEM },
    mech: m,
    homeX: sp.x,
    homeZ: sp.z,
    get pos() { return m.pos; },
    get vel() { return m.vel; },
    get yaw() { return m.yaw; },
    hp: m.maxHp,
    maxHp: m.maxHp,
    alive: true,
    respawnTimer: 0,
    hitRadius: m.hitRadius,
    wreckTimer: 0,
    wreckRadius: 0,
    wreckSparkTimer: 0,
    hitFlash: 0,
    decideTimer: 0.5,
    lockAcquire: 0,
    lockLostTimer: 0,
    slideSign: 1,
    rig,
    trailSet: createFighterMechTrailSet(false)
  };
  m.ownerUnit = e;
  mechs.push(m);
  rig.root.position.copy(m.pos);
  rig.root.rotation.y = m.yaw;
  return e;
}

// 敵の一覧から外すとき、機体を mechs からも外す
function detachRivalMech(e) {
  const i = mechs.indexOf(e.mech);
  if (i >= 0) mechs.splice(i, 1);
  e.mech.ownerUnit = null;
  disposeMechShieldFx(e.mech);
}

// 撃破時（damageEnemy から）: 機体も撃破状態にして、とどめの勢いのまま残骸として動かす
function onRivalDestroyed(e) {
  const m = e.mech;
  m.isDestroyed = true;
  settleFatalBlow(m);   // 吹き飛んでいれば、気を失って転がる（11j-knockdown.js）
  m.wreckTimer = WRECK_EXPLODE_DELAY;
  m.commands.length = 0;
  m.lock.lockedTarget = null;
}

function respawnRivalUnit(e) {
  const m = e.mech;
  if (e === netMatch.rival) netLogEv('W', 'O');
  const sp = e.spawn || getRivalSpawn();
  m.melee = null;
  m.blow = null; m.blowEndTick = undefined;
  m.isDestroyed = false;
  m.wreckTimer = 0;
  m.hp = m.maxHp;
  resetMechDefense(m);
  m.boostGauge = 100;
  m.overheated = false;
  m.state = 'IDLE';
  m.boostSource = 'NONE';
  m.airBrakeActive = false;
  m.airBrakeTimer = 0;
  m.airBrakeRamp = 0;
  m.stableBurst.phase = 'NONE';   // 安定射撃モードも解除（アンカーは引き込んだ状態から）
  exitCoverState(m);                 // カバー状態も解除
  m.coverPose = 0;
  m.coverPopTimer = 0;
  m.legYaw = null;
  m.stableBurst.timer = 0;
  m.stableBurst.still = 0;
  m.stableAnchor = 0;
  m.retroHoldTick = -1e9;
  m.aim.pendingYaw = 0;
  m.aim.pendingPitch = 0;
  m.commands.length = 0;
  catapultLaunch(m, sp.x, sp.z);   // 自機と同じくマップ端の上空からカタパルト射出（14-simulation.js）
  m.lock.lockedTarget = null;
  m.lock.left = createArmLockState();
  m.lock.right = createArmLockState();
  e.hp = e.maxHp;
  e.alive = true;
  e.lockAcquire = 0;
  e.corner = null;
  e.rig.root.visible = true;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// ロックオン: 自機が正面近くに見えて射線が通り続けたらロック（自機が照準を合わせ続けるのと同じ時間）
function updateRivalLock(e, dt, target, dist) {
  const lock = e.mech.lock;
  const m = e.mech;
  const toX = target.pos.x - m.pos.x;
  const toZ = target.pos.z - m.pos.z;
  const facing = Math.abs(wrapAngle(Math.atan2(-toX, -toZ) - m.yaw)) < RIVAL_LOCK_FOV;
  const visible = target.alive && dist < Math.max(WEAPONS.AR.maxRange, getEquippedMaxRange(m)) && hasLineOfSight(getSightPos(m), target.pos, false, null, MESSIAH_CORE_Y, getUnitCoreY(target));
  if (lock.lockedTarget) {
    e.lockLostTimer = visible ? 0 : e.lockLostTimer + dt;
    if (!target.alive || e.lockLostTimer > 0.6) {
      lock.lockedTarget = null;
      lock.left = createArmLockState();
      lock.right = createArmLockState();
      e.lockAcquire = 0;
    }
  } else if (visible && facing) {
    e.lockAcquire += dt;
    if (e.lockAcquire >= CAPTURE_HOLD_DURATION) {
      lock.lockedTarget = target;
      e.lockLostTimer = 0;
    }
  } else {
    e.lockAcquire = Math.max(0, e.lockAcquire - dt * CAPTURE_DECAY_RATE);
  }
}

// 機体から見た方向（右 sx・前 fz）への空き。0（すぐ壁・マップの外）〜1（RIVAL_DODGE_ROOM まで空いている）
function getRivalRoom(m, sx, fz) {
  const c = Math.cos(m.yaw), s = Math.sin(m.yaw), x = m.pos.x + (c * sx - s * fz) * RIVAL_DODGE_ROOM, z = m.pos.z - (s * sx + c * fz) * RIVAL_DODGE_ROOM, y = m.pos.y + MESSIAH_CORE_Y;
  if (isOutsideArena(x, z, 3)) return 0;
  const t = segmentFirstTerrainHitT(m.pos.x, y, m.pos.z, x, y, z);
  return t === null ? 1 : t;
}
// 踏み込みの道が空いているか（刃が届く間合いまで、機体の幅で。乗り越えられる段差は通れる）
function isMeleePathClear(m, target) {
  const dx = target.pos.x - m.pos.x, dz = target.pos.z - m.pos.z, d = Math.hypot(dx, dz), run = d - MECH_PARAMS.MELEE_STOP_DIST;
  if (run <= 0) return true;
  const ux = dx / d, uz = dz / d, h = MAX_GROUND_STEP_UP + 0.3, y1 = m.pos.y + (target.pos.y - m.pos.y) * run / d + h;
  for (const w of [-MECH_RADIUS * 0.8, 0, MECH_RADIUS * 0.8]) {
    const x = m.pos.x - uz * w, z = m.pos.z + ux * w;
    if (segmentFirstTerrainHitT(x, m.pos.y + h, z, x + ux * run, y1, z + uz * run) !== null) return false;
  }
  return true;
}

// 自機を撃破したあと、撃破者カメラの前で煽る: 小刻みな横スライドの切り返し・ジャンプ・前後のブースト。
// S/R: 横（R は直前と逆）、J: ジャンプ、F: 前、B: 後ろ。数字は次の動きまでの秒。その場の近くを行き来する。
// 残骸の爆発（撃破の2秒後）に巻き込まれる近さなら、先に離れる
const RIVAL_TAUNT_START = 0.4;           // 撃破してから始めるまで（秒）
const RIVAL_TAUNT_STAY = 5;              // 始めた場所から横へこれ以上離れたら、戻る向きを選ぶ（m）
const RIVAL_TAUNTS = [
  [['S', 0.30], ['R', 0.30], ['R', 0.30], ['J', 0.80]],
  [['J', 0.55], ['R', 0.34], ['R', 0.60]],
  [['F', 0.42], ['B', 0.46], ['S', 0.28], ['J', 0.75]]
];
function updateRivalTaunt(e, dt) {
  const m = e.mech;
  const t = e.taunt || (e.taunt = { wait: RIVAL_TAUNT_START, set: null, i: 0, last: -1, side: e.slideSign, x: 0, z: 0 });
  t.wait -= dt;
  if (t.wait > 0 || isMeleeAttacking(m)) return;
  m.boostGauge = 100; m.overheated = false;      // 息切れで止まらないように（相手はもういない。再出撃までには、ふだんでも回復しきる）
  if (mech.wreckTimer > 0 && m.pos.distanceTo(mech.pos) < mech.wreckRadius + 10) {
    t.wait = 0.36; t.set = null;
    if (getRivalRoom(m, 0, -1) < 0.6) t.side = getRivalRoom(m, 1, 0) >= getRivalRoom(m, -1, 0) ? 1 : -1;
    queueMechCommand(m, getRivalRoom(m, 0, -1) >= 0.6 ? { type: 'FLICK', dx: 0, dy: 90 } : { type: 'FLICK', dx: 90 * t.side, dy: 0 });
    return;
  }
  if (!t.set) { t.x = m.pos.x; t.z = m.pos.z; }
  if (!t.set || t.i >= t.set.length) {
    t.last = (t.last + 1 + Math.floor(simRandom() * (RIVAL_TAUNTS.length - 1))) % RIVAL_TAUNTS.length;   // 同じ並びは続けない
    t.set = RIVAL_TAUNTS[t.last]; t.i = 0;
  }
  const [step, wait] = t.set[t.i++], dx = t.x - m.pos.x, dz = t.z - m.pos.z, c = Math.cos(m.yaw), s = Math.sin(m.yaw);
  const homeR = dx * c - dz * s, homeF = -dx * s - dz * c;      // 始めた場所は、右・前へ何 m か
  t.wait = wait * (0.9 + simRandom() * 0.25);
  let cmd = { type: 'FLICK', dx: 0, dy: -90 };
  if (step === 'S' || step === 'R') {
    let side = step === 'R' ? -t.side : simRandom() < 0.5 ? 1 : -1;
    if (Math.abs(homeR) > RIVAL_TAUNT_STAY) side = Math.sign(homeR);
    if (getRivalRoom(m, side, 0) < 0.6) side = -side;
    if (getRivalRoom(m, side, 0) >= 0.6) { t.side = side; cmd = { type: 'FLICK', dx: 90 * side, dy: 0 }; }
  } else if (step !== 'J') {
    let f = step === 'F' ? 1 : -1;
    if (Math.abs(homeF) > 2) f = Math.sign(homeF);
    if (getRivalRoom(m, 0, f) >= 0.6) cmd = f > 0 ? { type: 'TAP' } : { type: 'FLICK', dx: 0, dy: 90 };
  }
  queueMechCommand(m, cmd);
}

// 近接攻撃を見て避ける（一人プレイのライバル機だけ）。攻撃1回につき、気づくかどうかと反応の遅さを1度だけ決める。
// 避け方はプレイヤーと同じフリック: 空いている側へ横スライド、ときどき後退。返り値 true のあいだは、ほかの動きを決めない
const RIVAL_DODGE_ROOM = 9;              // 横へ避けるのに要る広さ（m）
function updateRivalDodge(e, dt) {
  const atk = e.aiTarget && e.aiTarget.mech && e.aiTarget !== playerAsTarget ? e.aiTarget.mech : mech;      // 乱戦では、狙っている相手の刃も見る
  const m = e.mech, a = atk.melee, d = e.dodge;
  if (!a || a.target !== e || !isMeleeAttacking(atk)) { e.dodge = null; return false; }
  if (!d || d.attack !== a) {
    const seen = simRandom() < MECH_PARAMS.RIVAL_DODGE_CHANCE;
    const wait = MECH_PARAMS.RIVAL_REACT_MIN + (MECH_PARAMS.RIVAL_REACT_MAX - MECH_PARAMS.RIVAL_REACT_MIN) * simRandom();
    e.dodge = { attack: a, wait, back: simRandom() < 0.2, done: !seen };
    return true;
  }
  if (d.done) return true;
  d.wait -= dt;
  if (d.wait > 0) return true;
  d.done = true;
  if (m.overheated || m.boostGauge <= RIVAL_BOOST_RESERVE || isMeleeAttacking(m)) return true;   // 息切れ・自分も斬りかかっている途中は避けられない
  const r = getRivalRoom(m, 1, 0), l = getRivalRoom(m, -1, 0), side = Math.abs(r - l) > 0.05 ? (r > l ? 1 : -1) : e.slideSign;
  if (d.back || Math.max(r, l) < 0.5) queueMechCommand(m, { type: 'FLICK', dx: 0, dy: 90 });
  else { queueMechCommand(m, { type: 'FLICK', dx: 90 * side, dy: 0 }); e.slideSign = -side; }
  e.decideTimer = RIVAL_DECIDE_MIN;      // 避けたら、すぐ次の手（間合いなら斬り返す）を考える
  return true;
}

// 両腕が近接武器のライバル機: 攻撃1回につき1度だけ、続けて斬るかを決める（刃が届くころにタップを積む）
const RIVAL_COMBO_CHANCE = 0.75;
function updateRivalCombo(m) {
  const a = m.melee, w = a && !a.off && !a.asked && a.t >= getMeleeAttack(m).hit[0] - 0.1 && WEAPONS[m.equippedArms[getOtherArm(a.arm)]];
  if (!w || !w.isMelee) return;
  a.asked = true;
  if (simRandom() < RIVAL_COMBO_CHANCE) queueMechCommand(m, { type: 'TAP' });
}

// 武器の持ち替え: 腕ごとに、付けている武器（腕の上面・下面・背中）から距離に合う物を選ぶ
//   ・使っている武器が射程の外になって 0.8秒たつと、届く武器に替える。そうでなくても、しばらく使ったら別の武器も試す
//   ・攻め方を「詰める」と「離れる」で交互に切り替え、詰めるときは近接とショットガン、離れるときは銃と背中の武器を選びやすい
//   ・撃っている途中・反動中・近接攻撃の途中は替えない。背中の武器（照準が遅い）は、反対の腕で使っていれば選びにくい
const RIVAL_WEAPON_BANDS = { PB: [0, 11], BL: [0, 31], SG: [0, 32], AR: [16, 120], GR: [44, 170], ATR: [24, 190] };   // 選ぶ距離（m）。近接は飛び込む前の間合いまで
const RIVAL_SWAP_LATE = 0.8;             // 射程の外になってから替えるまで（秒）
const RIVAL_FAR_RANGE = 58;              // 背中の武器を使っているあいだ保とうとする距離（m）
const RIVAL_NEAR_RANGE = 22;             // 詰めるときに保とうとする距離（m）
const RIVAL_NEAR_WEAPONS = ['PB', 'BL', 'SG'];
const RIVAL_NEAR_EARLY = 18;             // 詰めるときは、この分だけ遠くから近い間合いの武器に替えておく（m）
const RIVAL_STANCE_SEC = [8, 14];        // 攻め方を切り替える間隔（秒）
const isRivalBandOk = (key, dist, near) => dist >= RIVAL_WEAPON_BANDS[key][0] && dist <= RIVAL_WEAPON_BANDS[key][1] + (near && RIVAL_NEAR_WEAPONS.includes(key) ? RIVAL_NEAR_EARLY : 0);
function getRivalSlotWeapons(m, arm) {
  return WEAPON_SLOTS.map((slot) => ({ slot, key: m.carry ? m.carry.loadout[arm][slot] : ARM_WEAPON_POOLS[arm].find((k) => WEAPONS[k].mount === slot) })).filter((q) => WEAPONS[q.key]);
}
function updateRivalSwap(e, dt, dist) {
  const m = e.mech, S = e.swap || (e.swap = { near: true, stance: RIVAL_STANCE_SEC[0], LEFT: { hold: 5, late: 0 }, RIGHT: { hold: 5, late: 0 } });
  S.stance -= dt;
  if (S.stance <= 0) {
    S.near = !S.near;
    S.stance = RIVAL_STANCE_SEC[0] + (RIVAL_STANCE_SEC[1] - RIVAL_STANCE_SEC[0]) * simRandom();
    S.LEFT.hold = Math.min(S.LEFT.hold, 0.3); S.RIGHT.hold = Math.min(S.RIGHT.hold, 0.8);
  }
  for (const arm of ['LEFT', 'RIGHT']) {
    const q = S[arm], now = m.equippedArms[arm], w = WEAPONS[now], lock = arm === 'LEFT' ? m.lock.left : m.lock.right;
    q.hold -= dt;
    if (!w) continue;      // 「なし」の腕
    const corner = isRivalCornering(e);      // 角撃ちのあいだは、腕の銃だけを使う
    if (corner && isRivalCornerGun(now, dist)) continue;
    q.late = isRivalBandOk(now, dist, S.near) ? 0 : q.late + dt;
    if ((!corner && q.hold > 0 && q.late < RIVAL_SWAP_LATE) || isMeleeAttacking(m) || isMechBlown(m) || lock.burstRemaining > 0 || lock.recoilTimer > 0 || lock.pendingReload) continue;
    const other = WEAPONS[m.equippedArms[arm === 'LEFT' ? 'RIGHT' : 'LEFT']], cur = getWeaponSlot(m, arm);
    let best = null, score = -1;
    for (const c of getRivalSlotWeapons(m, arm)) {
      if (c.slot === cur || c.key === now || !(corner ? isRivalCornerGun(c.key, dist) : isRivalBandOk(c.key, dist, S.near))) continue;
      const v = simRandom() + (RIVAL_NEAR_WEAPONS.includes(c.key) === S.near ? 0.7 : 0) - (other && other.mount === 'shoulder' && WEAPONS[c.key].mount === 'shoulder' ? 0.6 : 0);
      if (v > score) { best = c; score = v; }
    }
    q.late = 0;
    q.hold = MECH_PARAMS.RIVAL_SWAP_MIN + (MECH_PARAMS.RIVAL_SWAP_MAX - MECH_PARAMS.RIVAL_SWAP_MIN) * simRandom();
    if (!corner && best && RIVAL_NEAR_WEAPONS.includes(now) === S.near && RIVAL_NEAR_WEAPONS.includes(best.key) !== S.near && isRivalBandOk(now, dist, S.near)) best = null;      // 攻め方に合っている武器は、合わない物に替えない
    if (!best) { q.hold = 1; continue; }      // 距離に合う物がほかに無い
    q.hold += WEAPONS[best.key].lockDuration;
    queueMechCommand(m, { type: 'EQUIP', arm, weapon: best.key, ...(m.carry && { slot: best.slot }) });
  }
}

// 地面より低い所（東京の陥没・川崎の運河）から出る: 相手が上にいれば、相手の方へ続けて跳ぶ（壁は歩いて上がれない）。
// 底に立っているときは、縁を越えるまで跳べるゲージが貯まるのを待つ。返り値 true のあいだは、ほかの動きを決めない
const RIVAL_CLIMB_GAUGE = 62;            // 跳び始めるゲージ（ジャンプ 3 回分と少し）
const RIVAL_CLIMB_INTERVAL = 0.36;       // 次に跳ぶまで（秒）
function climbRivalOutOfHole(e, target) {
  const m = e.mech;
  if (getFootprintGroundHeightAt(m.pos.x, m.pos.z, UNIT_FOOT_RADIUS * MESSIAH_SIZE) >= -MAX_GROUND_STEP_UP || target.pos.y < m.pos.y + MAX_GROUND_STEP_UP) return false;
  if (!m.overheated && m.boostGauge >= (m.isGrounded ? RIVAL_CLIMB_GAUGE : 1)) {
    queueMechCommand(m, { type: 'FLICK', dx: 0, dy: -90 });
    e.decideTimer = RIVAL_CLIMB_INTERVAL;
  }
  return true;
}

// 自機と同じコマンドで動かす AI。乱数は simRandom（全端末で同じ動き）
function decideRivalMove(e, target, dist) {
  const m = e.mech;
  const boostOk = !m.overheated && m.boostGauge > RIVAL_BOOST_RESERVE;
  const r = simRandom();
  if (getReadyMeleeArm(m)) {
    if (isMeleePathClear(m, target)) queueMechCommand(m, { type: 'TAP' });            // 近接攻撃（ブレードが届く・使える）
    else if (boostOk) {      // 間に壁や遮蔽物: 斬り込まず、空いている側へ回り込むか、跳ぶ
      const R = getRivalRoom(m, 1, 0), L = getRivalRoom(m, -1, 0);
      if (Math.abs(R - L) > 0.05) e.slideSign = R > L ? 1 : -1;
      queueMechCommand(m, r < 0.25 && m.isGrounded || Math.max(R, L) < 0.4 ? { type: 'FLICK', dx: 0, dy: -90 } : { type: 'FLICK', dx: 90 * e.slideSign, dy: 0 });
    }
    return;
  }
  if (!boostOk) {
    if (!m.isGrounded && m.vel.y < -4 && r < 0.4) queueMechCommand(m, { type: 'RETRO', initial: true });
    return;
  }
  const arms = Object.values(m.equippedArms).map((k) => WEAPONS[k]).filter(Boolean), reach = Math.max(0, ...arms.filter((w) => w.isMelee).map((w) => w.maxRange));
  if (reach > 0 && arms.every((w) => w.isMelee)) {      // 銃を持たない: 届く距離まで詰め、再装填のあいだは横へ動いて待つ
    if (dist > reach && r < 0.8) queueMechCommand(m, { type: 'TAP' });
    else {
      if (simRandom() < 0.35) e.slideSign = -e.slideSign;
      queueMechCommand(m, dist < 8 && r < 0.5 ? { type: 'FLICK', dx: 0, dy: 90 } : { type: 'FLICK', dx: 90 * e.slideSign, dy: 0 });
    }
    return;
  }
  const nearArm = Object.values(m.equippedArms).some((k) => RIVAL_NEAR_WEAPONS.includes(k)), S = e.swap;
  const keep = S && S.near && nearArm ? RIVAL_NEAR_RANGE : arms.some((w) => w.mount === 'shoulder') ? RIVAL_FAR_RANGE : RIVAL_PREFERRED_RANGE;      // 攻め方と、使っている武器で決まる
  if (dist > keep * 1.3) {
    if (r < 0.75) queueMechCommand(m, { type: 'TAP' });   // 詰める
    else queueMechCommand(m, { type: 'FLICK', dx: 90 * e.slideSign, dy: 0 });
  } else if (reach > 0 && dist < reach + 6 && m.lock.lockedTarget) {
    // ブレードの間合いの少し外: 飛び込むか、離れるか
    if (r < 0.5) queueMechCommand(m, { type: 'TAP' });
    else queueMechCommand(m, { type: 'FLICK', dx: 0, dy: 90 });
  } else if (dist < keep * 0.55) {
    queueMechCommand(m, { type: 'FLICK', dx: 0, dy: 90 });   // 後退
  } else if (r < 0.55) {
    if (simRandom() < 0.35) e.slideSign = -e.slideSign;       // 横に滑って弾を避ける（ときどき切り返す）
    queueMechCommand(m, { type: 'FLICK', dx: 90 * e.slideSign, dy: 0 });
  } else if (r < 0.68 && m.isGrounded) {
    queueMechCommand(m, { type: 'FLICK', dx: 0, dy: -90 });  // ジャンプ
  } else if (r < 0.78 && !m.isGrounded) {
    queueMechCommand(m, { type: 'RETRO', initial: true });     // 空中で止まって撃つ
  }
}

// 固定ステップごと（updateEnemies から）。機体そのものの動きは simulateMech が行う
function updateRivalUnit(e, dt, elapsedSec, canCombat) {
  const m = e.mech;
  const target = e.netControlled ? playerAsTarget : getRivalTarget(e);      // 乱戦の AI はほかの AI も狙う（15n-vs-ffa.js）
  const dist = target.alive ? m.pos.distanceTo(target.pos) : 0;

  if (e.netControlled) {
    // 対人VS: 相手のプレイヤーが動かす（操作・向き・ロックオンは通信で届く。15b-net-match.js）。AI は動かさない
    if (!target.alive) m.lock.lockedTarget = null;
  } else if (!m.dropLocked && canCombat && target.alive) {
    // 照準: 自機の方へ向ける（自機がロックオン時にカメラが追従するのと同じく、すぐ向く）
    if (enemyAttackEnabled) updateRivalCombo(m);
    const desiredYaw = Math.atan2(-(target.pos.x - m.pos.x), -(target.pos.z - m.pos.z));
    const diff = wrapAngle(desiredYaw - (m.yaw + m.aim.pendingYaw));
    if (Math.abs(diff) > 0.002) queueMechCommand(m, { type: 'AIM', dYaw: diff, dPitch: 0, reset: false });

    updateRivalLock(e, dt, target, dist);
    if (enemyAttackEnabled && !m.catapultSkid) updateRivalSwap(e, dt, dist);
    const dodging = enemyAttackEnabled && !m.catapultSkid && updateRivalDodge(e, dt);
    const cornering = enemyAttackEnabled && !m.catapultSkid && !dodging && updateRivalCorner(e, dt, target, dist);      // 角へ駆け込んで撃つ（11n-rival-corner.js）
    if (!dodging && !cornering) e.decideTimer -= dt;
    if (e.decideTimer <= 0) {
      e.decideTimer = RIVAL_DECIDE_MIN + (RIVAL_DECIDE_MAX - RIVAL_DECIDE_MIN) * simRandom();
      if (enemyAttackEnabled && !m.catapultSkid && !isMeleeAttacking(m) && !climbRivalOutOfHole(e, target)) decideRivalMove(e, target, dist);
    }
  } else if (!target.alive) {
    m.lock.lockedTarget = null;
    if (canCombat && enemyAttackEnabled && !m.dropLocked && !m.catapultSkid && respawnView.killer === e) updateRivalTaunt(e, dt);
  }
  if (target.alive) e.taunt = null; else e.corner = null;

  // 武装（自機と同じ処理。敵の攻撃 OFF のときは撃たない）
  // 対人VS の相手は、こちらでは弾を撃つかどうかを決めない（相手の端末が撃った弾が届いたら撃ち直す。15b-net-match.js の netReplayShot）。
  // 近接（ブレード）の準備は進める（TAP の斬撃は操作コマンドで届き、ここで準備ができていれば斬る）
  m.netReplayOnly = Boolean(e.netControlled);
  const lockedTarget = enemyAttackEnabled ? m.lock.lockedTarget : null;
  updateArmWeapon('LEFT', m.lock.left, lockedTarget, dist, dt, m);
  updateArmWeapon('RIGHT', m.lock.right, lockedTarget, dist, dt, m);

  // 見た目
  if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
  applyRivalRigPose(m, e.rig, dt, elapsedSec);
  const spd = Math.hypot(m.vel.x, m.vel.z);   // 航跡の出し方に使う
  if (e.trailSet) {
    const boosting = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.airBrakeActive;
    updateFighterMechTrails(e.rig, e.trailSet, { wingtipActive: spd > 6.5, strakeActive: spd > 5.5, exhaustActive: boosting || spd > 9 });
  }
}

// ライバル機（対人VS の相手も）の姿勢。見た目だけ。モデル・モーションビューワー（16b-model-viewer.js）も同じ計算を使う
function applyRivalRigPose(m, rig, dt, elapsedSec) {
  if (isMeleeHitStopped(m)) return;      // ヒットストップ（11h-melee.js）
  const viewYaw = m.yaw; m.yaw = getMechBodyYaw(m);   // 近接攻撃のあいだ、体は相手を追わない（11h-melee.js）
  clearWreckCollapsePose(rig);   // 再出撃したら撃破の崩れた姿勢を戻す
  removeMessiahStanceOffsets(rig, m);   // 前の刻みの立ち方の分を戻してから脚の姿勢を決める
  rig.root.position.copy(m.pos);
  applyStepLift(m, rig, dt);   // 段差の上下の飛びをモデルだけ滑らかに（05-mech-rig.js）
  updateLegYawPose(rig, m, dt);
  rig.pelvisGroup.position.y = 0.84;
  applyStableBurstAnchorPose(rig, getAnchorVisual(m));
  rig.torsoPivot.rotation.x = -COVER_TORSO_LEAN * coverPoseEase(m.coverPose);
  // 脚を前後へ振る歩きの動きは廃止（00218、自機と同じ）。空中は滑る姿勢の角度（脚の振りは updateMessiahStance）
  if (m.isGrounded) {
    for (const leg of [rig.leftLeg, rig.rightLeg]) { leg.legPivot.rotation.x *= Math.exp(-8 * dt); leg.shinGroup.rotation.x *= Math.exp(-10 * dt); }
  } else {
    rig.leftLeg.legPivot.rotation.x = GLIDE_THIGH_L; rig.rightLeg.legPivot.rotation.x = GLIDE_THIGH_R;
    rig.leftLeg.shinGroup.rotation.x = -GLIDE_THIGH_L * 1.6; rig.rightLeg.shinGroup.rotation.x = -GLIDE_THIGH_R * 1.6;
  }
  applyCoverPose(rig, m.coverPose);
  applyCrouchPose(rig, m);   // 段差・着地で膝を曲げる（05-mech-rig.js）
  updateMessiahStance(rig, m, dt);   // 立ち方（05-mech-rig.js）
  updateRivalArmFx({ rig }, m, dt);   // 射撃の反動・ブレードの斬撃と光（00222）
  // 噴射炎・噴射の粒・「ドンッ」・ソニックブーム（00222。自機と同じ。以前は炎が透明のままだった）
  updateThrusterFlames(dt, elapsedSec, m.airBrakeActive && m.airBrakeTimer > 0, m, rig);
  updateFrameBody(rig, m, dt);   // 新しい機体のモーション（05f-frame-motion.js）
  m.yaw = viewYaw;
}

// 腕の見た目（自機の updateMechRig と同じ）: 射撃の反動で腕が跳ね、ブレードは装備中に薄く光り、斬撃の瞬間に強く光って腕を振る
function updateRivalArmFx(e, m, dt) {
  m.leftRecoil = Math.max(0, (m.leftRecoil || 0) - dt * 1.6);
  m.rightRecoil = Math.max(0, (m.rightRecoil || 0) - dt * 1.6);
  m.meleeSwingTimer = Math.max(0, (m.meleeSwingTimer || 0) - dt);
  m.leftMeleeSwingTimer = Math.max(0, (m.leftMeleeSwingTimer || 0) - dt);
  m.rightMeleeSwingTimer = Math.max(0, (m.rightMeleeSwingTimer || 0) - dt);
  const rig = e.rig;
  if (rig.leftArmGroup) rig.leftArmGroup.rotation.x = m.leftRecoil * 0.9 + getMeleeArmSwing(m, 'LEFT') * 1.45;
  if (rig.rightArmGroup) rig.rightArmGroup.rotation.x = m.rightRecoil * 0.9 + getMeleeArmSwing(m, 'RIGHT') * 1.45;
  if (rig.leftBladeMat) rig.leftBladeMat.opacity = m.equippedArms.LEFT === 'BL' ? (getMeleeArmSwing(m, 'LEFT') > 0 ? 0.98 : 0.38) : 0;
  if (rig.rightBladeMat) rig.rightBladeMat.opacity = m.equippedArms.RIGHT === 'BL' ? (getMeleeArmSwing(m, 'RIGHT') > 0 ? 0.98 : 0.38) : 0;
}

// 設定の「ライバル機」ボタン: 今の試合に出す／外す（ON のあいだは試合をやり直しても出る）
function setRivalSummoned(on) {
  dropReplayRecord();
  rivalSummoned = on;
  if (gameModeState.mode === 'DUEL') return;
  const idx = enemies.findIndex((e) => e.kind === 'RIVAL');
  if (on && idx < 0) {
    enemies.push(createRivalUnit());
  } else if (!on && idx >= 0) {
    const e = enemies[idx];
    if (lockSystem.lockedTarget === e) clearLockPreservingView(null, false);
    if (e.trailSet) for (const tr of getTrailSetList(e.trailSet)) releaseVaporTrail(tr);
    scene.remove(e.rig.root);
    detachRivalMech(e);
    enemies.splice(idx, 1);
  }
}

// 敵の初期配置（地上の敵メカ・ドローン・ライバル機の定義がそろってから行う）
spawnEnemies();
