// ============================================================================
// 16h-control-test.js
// 操作テスト: モデル・モーションビューワーで選んでいるモデルを、アリーナ（TEST_ARENA。東京を選んでいるときは TOKYO_CITY）で実際に操作する
//  - 敵のいないテストモードに、壊れないダミーターゲット（DUMMY_LAYOUT）を置く。ダミーは攻撃せず、当てたダメージの数字だけを出す
//  - 機体（自機・ライバル機・敵メカ）は、自機の見た目をそのモデルに替えるだけ
//  - 設計中のモデル（16g）は、新しい機体と同じモーション（05f-frame-motion.js）で動かす
//  - 新しい機体と設計中のモデルは、大きさを「今の機体」と「実寸 3.33m」で切り替えられる。実寸のときと武器のモデル（16i）が付くときは、弾もその銃口・腕の先から出す（ふだんの弾の出る位置は変えない）
//  - 状態 controlTest は 11e-rival.js（敵の配置・カメラ・銃口の計算から先に読まれるため）
// 主な定義: DUMMY_LAYOUT, startControlTest, endControlTest, leaveControlTest, spawnDummyTargets, updateDummyTarget, buildControlTestBody
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const CONTROL_TEST_CAM_REAL = 1.55;  // 実寸で動かすときの、カメラの距離・高さの倍率
// 出発点から見た位置（右 +・前 +）。move: 左右に往復する幅（m）と1往復の秒数、fly: 浮く高さ（m）
const DUMMY_LAYOUT = [
  { x: 0, ahead: 26 },
  { x: -14, ahead: 40, move: 7, sec: 6 },
  { x: 14, ahead: 44, fly: 11 },
  { x: 0, ahead: 66 },
  { x: 24, ahead: 84, move: 12, sec: 5 }
];
const DUMMY_HP = 1000;

// ---------------------------------------------------------------- 始める・終わる
function canControlTest(model) { return Boolean(model) && model.kind !== 'DRONE' && model.kind !== 'WEAPON'; }
function startControlTest(model = modelViewer.model) {
  const C = controlTest;
  if (C.active || !canControlTest(model) || netMatch.active || fingerTune.active || fireLesson.active) return false;
  if (model.kind === 'DESIGN' && !designModel.data) return false;
  closeModelViewer();
  tuningDrawer.classList.remove('open');
  C.saved = { attack: enemyAttackEnabled, rivalOnly: testRivalOnly, rival: rivalSummoned, area: currentAreaKey };
  C.model = model;
  C.active = C.starting = true;
  applyEnemyOptions(false, 'RIVAL_ONLY');
  rivalSummoned = false; syncRivalButton();
  // 東京（試作のステージ）を選んでいるときはそのまま、実寸で始める。ほかは標準アリーナで行う
  if (currentAreaKey === 'TOKYO_CITY') C.real = true;
  else if (currentAreaKey !== 'TEST_ARENA') switchBattleArea('TEST_ARENA');
  if (model.kind === 'DESIGN') setPlayerRig(buildMechRig(PLAYER_PALETTES.FRAME, 'FRAME', buildControlTestBody(model)));
  else setPlayerRig(buildMechRig(model.palette, model.style));
  applyControlTestSize();
  startMode('TEST');
  C.starting = false;
  commsState.remaining = 0; commsHud.classList.add('hidden');   // 司令部の通話は出さない
  document.body.classList.add('control-test');
  syncControlTestBar();
  showActionFeedback(tx('ctest.start', { model: model.label }), bmCss('sky-400'));
  return true;
}
// 片づけて、ふだんの自機と設定に戻す（ほかのモードを始めた・メニューへ戻ったときも、そこから呼ばれる）
function leaveControlTest() {
  const C = controlTest;
  if (!C.active || C.starting) return;
  C.active = false;
  document.body.classList.remove('control-test');
  disposeControlTestBody();
  setPlayerRig(buildMechRig(PLAYER_PALETTES[playerFrameStyle], playerFrameStyle));
  applyEnemyOptions(C.saved.attack, C.saved.rivalOnly ? 'RIVAL_ONLY' : 'NO_RIVAL');
  rivalSummoned = C.saved.rival; syncRivalButton();
  if (currentAreaKey !== C.saved.area) switchBattleArea(C.saved.area);
  else spawnEnemies();   // ダミーを片づける
}
function endControlTest() {
  if (!controlTest.active) return;
  openMainMenu();        // この中で leaveControlTest を呼ぶ
  openModelViewer();     // 同じモデルを選んだまま開く
}
function syncControlTestBar() {
  const C = controlTest;
  fingerEl('controlTestSizeBtn').classList.toggle('hidden', !playerRig.frame);
  fingerEl('controlTestSizeBtn').textContent = C.real ? tx('ctest.size_real') : tx('ctest.size_fit');
}
fingerEl('viewerTestBtn').addEventListener('click', () => { MechAudio.unlock(); MechAudio.playUiClick(); startControlTest(); });
fingerEl('controlTestQuitBtn').addEventListener('click', () => { MechAudio.playUiClick(); endControlTest(); });
fingerEl('controlTestSizeBtn').addEventListener('click', () => {
  MechAudio.playUiClick();
  controlTest.real = !controlTest.real;
  applyControlTestSize();
  syncControlTestBar();
});

// ---------------------------------------------------------------- 壊れないダミーターゲット
function buildDummyRig(cfg) {
  const root = new THREE.Group();
  const std = (hex, em = 0) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.7, metalness: 0.1, emissive: hex, emissiveIntensity: em });
  const white = std(bmHex('slate-100'), 0.12), orange = std(bmHex('orange-500'), 0.35), dark = std(bmHex('slate-700'));
  const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; root.add(m); return m; };
  add(new THREE.CylinderGeometry(0.5, 0.62, 0.14, 8), dark, 0, 0.07, 0);                       // 台
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.75, 6), dark, 0, 0.45, 0);
  add(new THREE.CylinderGeometry(0.62, 0.62, 0.16, 8), white, 0, TORSO_CORE_Y, 0, Math.PI / 2);   // 胴の的（機体の胴の中心の高さ）
  add(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 8), white, 0, TORSO_CORE_Y + 0.86, 0, Math.PI / 2);
  for (const [r, mat, d] of [[0.44, orange, 0.17], [0.28, white, 0.18], [0.13, orange, 0.19]]) add(new THREE.CylinderGeometry(r, r, d, 16), mat, 0, TORSO_CORE_Y, 0, Math.PI / 2);
  if (cfg.fly) add(new THREE.ConeGeometry(0.34, 0.6, 8), orange, 0, -0.3, 0, Math.PI);          // 浮いている印
  scene.add(root);
  return { root, mats: [white, orange] };
}
// 障害物に重ならず、出発点から見える場所へ置く（重なるときは左右へずらす）
function placeDummy(cfg, sx, sz) {
  const span = cfg.move || 0;
  const free = (x, z) => [-1, -0.5, 0, 0.5, 1].every((k) => {
    const px = x + span * k, y = getGroundHeightAt(px, z) + (cfg.fly || 0);
    return !isOutsideArena(px, z, 3) && (cfg.fly || !pointCollidesObstacle2D(px, z, MECH_RADIUS + 0.6)) && hasLineOfSight(new THREE.Vector3(sx, getGroundHeightAt(sx, sz), sz), new THREE.Vector3(px, y, z), false);
  });
  for (let i = 0; i < 24; i++) {
    const x = sx + cfg.x + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 2, z = sz - cfg.ahead;
    if (free(x, z)) return [x, z];
  }
  const c = clampArenaXZ(sx + cfg.x, sz - cfg.ahead, 4);
  return [c.x, c.z];
}
function spawnDummyTargets() {
  const area = BATTLE_AREAS[currentAreaKey];
  DUMMY_LAYOUT.forEach((cfg, idx) => {
    const [x, z] = placeDummy(cfg, area.spawnX, area.spawnZ);
    const pos = new THREE.Vector3(x, getGroundHeightAt(x, z) + (cfg.fly || 0), z);
    const e = {
      kind: 'MECH', dummy: cfg, id: idx + 1, name: tx('ctest.dummy', { n: idx + 1 }), homeX: x, homeZ: z, patrolR: 0, phase: idx * 1.3,
      pos, vel: new THREE.Vector3(), yaw: 0, hp: DUMMY_HP, maxHp: DUMMY_HP, alive: true, respawnTimer: 0, hitRadius: ENEMY_HIT_RADIUS,
      wreckTimer: 0, wreckRadius: 0, wreckSparkTimer: 0, falling: false, blown: false, dropVy: 0, fireCooldown: 0, fireRate: 0, grenadeReloadTimer: 0, hitFlash: 0,
      prevVelX: 0, prevVelZ: 0, frictionSparkAcc: 0, frictionDustAcc: 0, rig: buildDummyRig(cfg), trailSet: null
    };
    updateDummyTarget(e, 0, 0);
    enemies.push(e);
  });
}
// 刻みごと（13-combat-update.js の updateEnemies）。吹き飛ばしは受けず、決まった場所で動く
function updateDummyTarget(e, dt, elapsedSec) {
  const D = e.dummy;
  e.falling = e.blown = false;
  e.vel.set(0, 0, 0);
  e.pos.set(e.homeX, 0, e.homeZ);
  if (D.move) {
    const w = Math.PI * 2 / D.sec, a = elapsedSec * w + e.phase;
    e.pos.x += Math.sin(a) * D.move;
    e.vel.x = Math.cos(a) * D.move * w;
  }
  e.pos.y = getGroundHeightAt(e.pos.x, e.pos.z) + (D.fly ? D.fly + Math.sin(elapsedSec * 1.6 + e.phase) * 0.25 : 0);
  e.yaw = Math.atan2(e.pos.x - mech.pos.x, e.pos.z - mech.pos.z);   // いつも自機のほうを向く
  e.rig.root.position.copy(e.pos);
  e.rig.root.rotation.y = e.yaw;
  e.hitFlash = Math.max(0, e.hitFlash - dt);
  e.rig.mats[0].emissiveIntensity = e.hitFlash > 0 ? 0.9 : 0.12;    // 当たると光る
}

// ---------------------------------------------------------------- 設計中のモデル（16g）を、新しい機体と同じモーション（05f）で動かす
function buildControlTestBody(model) {
  const { meta } = designModel.data, D = buildDesignRig(model), node = D.node;
  scene.remove(D.root);
  for (const n of meta.nodes) node[n.n].userData.rest = n.o;
  const tip = {}, armed = model.parts.includes(2);
  for (const s of ['l', 'r']) {
    const pts = [];
    for (const m of node['lowerarm_' + s].children) if (m.isMesh && (!armed || m.userData.part === 2)) {
      const a = m.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(a, i));
    }
    tip[s] = getFrontCenter(pts, FRAME_AIM_AXIS[s]);
  }
  // 設計した武器のモデル（16i。腕の先を調べたあとで付ける）。装備中のものだけを 05f の syncFrameGuns が出す
  const guns = { l: {}, r: {} };
  if (model.equip) for (const s of ['l', 'r']) for (const k of Object.keys(DESIGN_WEAPONS)) {
    if (ARM_WEAPON_POOLS[s === 'l' ? 'LEFT' : 'RIGHT'].includes(k)) guns[s][k] = attachDesignWeapon(k, node['lowerarm_' + s], s);
  }
  D.root.scale.setScalar(FRAME_SCALE);
  return { root: D.root, node, design: D, glow: D.glow, tip, guns: model.equip ? guns : null, thr: FRAME_BODY_DATA.meta.thr, anchor: meta.anchor, anchorLen: meta.anchorLen, keepAnchor: model.parts.includes(0), jointNames: FRAME_JOINTS, pose: createFramePose(), mo: null };
}
function disposeControlTestBody() {
  const C = controlTest;
  C.camMul = 1; C.muzzle = null;
  if (playerRig.frame && playerRig.frame.design) playerRig.frame.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
}
function applyControlTestSize() {
  const C = controlTest, B = playerRig.frame;
  C.camMul = 1; C.muzzle = null;
  if (!B) return;
  B.root.scale.setScalar(C.real ? 1 : FRAME_SCALE);
  B.mo = null;
  if (C.real) C.camMul = CONTROL_TEST_CAM_REAL;
  if (C.real || B.guns) { C.muzzle = {}; updateControlTest(); }
}
// 固定ステップごと（14-simulation.js の updateSimulation の最後）。自機は撃破されない。実寸のときと武器のモデルがあるときは、弾も銃口（無ければ腕の先）から出す
function updateControlTest() {
  mech.hp = mech.maxHp;
  if (controlTest.muzzle) for (const a of ['LEFT', 'RIGHT']) controlTest.muzzle[a] = getFrameGunTipWorld(playerRig, a);
}
