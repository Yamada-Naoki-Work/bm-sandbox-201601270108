// ============================================================================
// 16h-control-test.js
// 操作テスト: モデル・モーションビューワーで選んでいるモデルを、アリーナ（TEST_ARENA。東京を選んでいるときは TOKYO_CITY）で実際に操作する
//  - 敵のいないテストモードに、壊れないダミーターゲット（DUMMY_LAYOUT）を置く。ダミーは攻撃せず、当てたダメージの数字だけを出す
//  - 機体（自機・ライバル機・敵メカ）は、自機の見た目をそのモデルに替えるだけ
//  - 設計中のモデル（16g）は、見えなくした自機のリグが決めた動き（向き・傾き・立ち方・噴射）を読み、設計のポーズを混ぜて動かす（updateControlTestBody。描画ごと）
//    ・脚: 立つ＝基本姿勢、滑る・着地＝land、横滑りの制動＝brake（左右反転あり）、カバー＝kneel、空中＝run、安定射撃＝front＋アンカー
//    ・腕: ロックオン中・射撃中・安定射撃・カバーでは front / up / down を狙う高さで混ぜ、最後に前腕を的へ向ける
//    ・噴射炎は自機のリグのものを設計の噴射口へ移して使う。弾は設計の腕の先から出る（この操作テストだけ。ふだんの弾の出る位置は変えない）
//  - 状態 controlTest は 11e-rival.js（敵の配置・カメラ・銃口の計算から先に読まれるため）
// 主な定義: DUMMY_LAYOUT, startControlTest, endControlTest, leaveControlTest, spawnDummyTargets, updateDummyTarget, updateControlTestBody
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const CONTROL_TEST_FIT = 0.62;       // 設計のモデル（実寸 3.33m）を今の機体の背の高さに合わせる倍率
const CONTROL_TEST_CAM_REAL = 1.55;  // 実寸で動かすときの、カメラの距離・高さの倍率
const CONTROL_TEST_HIDDEN_LAYER = 7; // 見えなくした自機のリグを入れておく描画の層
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
  if (model.kind === 'DESIGN') buildControlTestBody(model);
  else setPlayerRig(buildMechRig(model.palette, model.style));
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
  fingerEl('controlTestSizeBtn').classList.toggle('hidden', !C.body);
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

// ---------------------------------------------------------------- 設計中のモデルを操作の動きに合わせる
const CT_LEG = /^(pelvis|hip|thigh|shin|calf|foot|ball|pilot_thigh|pilot_shin)/;
const CT_SKIP = /^(thruster|heel)/;
// 噴射口: 向き（モデルの座標。右は左右反転）と、首振りの中心から出口までの長さ（m、実寸）
const CT_NOZZLE = { back: [-0.160, -0.481, 0.862, 0.222], shoulder: [-0.130, -0.924, 0.360, 0.109], calf: [-0.092, -0.761, 0.642, 0.133] };
const _ct = { q: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion(), v: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(), e: new THREE.Euler(0, 0, 0, 'YXZ') };

function setPlayerRig(rig) {
  const vis = playerRig.root.visible;
  scene.remove(playerRig.root);
  playerRig = rig;
  playerRig.root.visible = vis;
  syncRigArmWeapons();
}
// a → b へ w（0〜1）だけ寄せた姿勢を作る。leg: 'leg' 脚だけ・'arm' 上半身だけ・null 全部
function mixDesignPose(out, b, w, part = null) {
  if (w <= 0) return;
  for (const n of controlTest.body.names) {
    if (part && CT_LEG.test(n) !== (part === 'leg')) continue;
    out.q[n].slerp(b.q[n], w);
  }
  if (part !== 'arm') out.p.lerp(b.p, w);
}
function buildControlTestBody(model) {
  const { meta } = designModel.data;
  const rig = buildDesignRig(model);
  const names = meta.nodes.map((n) => n.n).filter((n) => !CT_SKIP.test(n));
  const idx = names.map((n) => meta.nodes.findIndex((x) => x.n === n));
  const load = (k) => ({ p: new THREE.Vector3(...k.p), q: Object.fromEntries(names.map((n, i) => [n, new THREE.Quaternion(...k.q[idx[i]]).normalize()])) });
  // 左右を入れ替えた姿勢
  const flip = (P) => ({ p: new THREE.Vector3(-P.p.x, P.p.y, P.p.z), q: Object.fromEntries(names.map((n) => {
    const s = P.q[n.replace(/_([lr])$/, (_, c) => (c === 'l' ? '_r' : '_l'))];
    return [n, new THREE.Quaternion(s.x, -s.y, -s.z, s.w)];
  })) });
  const base = load(meta.base), clips = {};
  for (const c of ['front', 'up', 'down', 'run', 'land', 'brake', 'kneel']) clips[c] = [base, ...meta.clips[c].map(load)];
  clips.brakeR = clips.brake.map(flip);
  const B = controlTest.body = { rig, names, base, clips, node: rig.node, cur: { p: base.p.clone(), q: Object.fromEntries(names.map((n) => [n, base.q[n].clone()])) },
    k: { aim: 0, glide: 0, cover: 0, land: 0, front: 0, brake: 0, air: 0, lean: 0 }, elev: 0, soles: [], aimAxis: {}, tip: {}, blades: {}, guns: { l: {}, r: {} } };
  // 足の裏の点（低いほうの頂点から、8方向の端を拾う）。床に合わせるのに使う
  poseDesignBody(base);
  rig.root.updateMatrixWorld(true);
  const w = new THREE.Vector3();
  for (const f of ['foot_l', 'ball_l', 'foot_r', 'ball_r']) {
    const pts = [];
    for (const m of B.node[f].children) if (m.isMesh) {
      const a = m.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) { w.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); if (w.y < 0.08) pts.push([new THREE.Vector3().fromBufferAttribute(a, i), w.clone()]); }
    }
    for (let d = 0; d < 8 && pts.length; d++) {
      const x = Math.cos(d * Math.PI / 4), z = Math.sin(d * Math.PI / 4);
      B.soles.push([B.node[f], pts.reduce((s, p) => (p[1].x * x + p[1].z * z - p[1].y * 2 > s[1].x * x + s[1].z * z - s[1].y * 2 ? p : s))[0]]);
    }
  }
  // 前腕の銃の向き（front の姿勢で真ん前を向く軸）と、腕の先（弾の出る所）
  poseDesignBody(clips.front[clips.front.length - 1]);
  rig.root.updateMatrixWorld(true);
  for (const s of ['l', 'r']) {
    const arm = B.node['lowerarm_' + s], ax = B.aimAxis[s] = new THREE.Vector3(0, 0, -1).applyQuaternion(arm.getWorldQuaternion(new THREE.Quaternion()).invert());
    let best = -1e9, sum = new THREE.Vector3(), n = 0;
    const armed = model.parts.includes(2), pts = [];
    for (const m of arm.children) if (m.isMesh && (!armed || m.userData.part === 2)) {
      const a = m.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(a, i));
    }
    for (const p of pts) best = Math.max(best, p.dot(ax));
    const far = pts.filter((p) => p.dot(ax) > best - 0.02), top = far.reduce((q, p) => (q.y > p.y ? q : p), far[0]);
    for (const p of far) if (p.distanceTo(top) < 0.12) { sum.add(p); n++; }
    B.tip[s] = sum.multiplyScalar(1 / Math.max(1, n));
  }
  // 設計した武器のモデル（腕の先を調べたあとで付ける）
  if (model.equip) for (const s of ['l', 'r']) for (const k of Object.keys(DESIGN_WEAPONS)) {
    if (ARM_WEAPON_POOLS[s === 'l' ? 'LEFT' : 'RIGHT'].includes(k)) B.guns[s][k] = attachDesignWeapon(k, B.node['lowerarm_' + s], s);
  }
  B.hiddenRig = null;
  applyControlTestSize();
  updateControlTestBody(0);
}
function poseDesignBody(P) {
  const B = controlTest.body, { meta } = designModel.data;
  for (const n of B.names) B.node[n].quaternion.copy(P.q[n]);
  const o = meta.nodes.find((n) => n.n === 'pelvis').o;
  B.node.pelvis.position.set(o[0] + P.p.x, o[1] + P.p.y, o[2] + P.p.z);
}
function disposeControlTestBody() {
  const C = controlTest;
  C.camMul = 1; C.muzzle = null;
  if (!C.body) return;
  const root = C.body.rig.root;
  if (root.parent) root.parent.remove(root);
  root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  C.body = null;
}
function applyControlTestSize() {
  const C = controlTest;
  if (!C.body) return;
  C.body.rig.root.scale.setScalar(C.real ? 1 : CONTROL_TEST_FIT);
  C.camMul = C.real ? CONTROL_TEST_CAM_REAL : 1;
  C.body.hiddenRig = null;   // 刃の大きさも合わせ直す
}
// 自機のリグを見えなくする（噴射炎と粒は残す）。刃は設計の前腕へ移す
function hideRigForControlTest() {
  const B = controlTest.body, R = playerRig;
  const flames = new Set([...R.backThrusters, ...R.shoulderThrusters].flatMap((t) => [t.cone, t.core]));
  R.root.traverse((o) => { if (o.isMesh && !flames.has(o)) o.layers.set(CONTROL_TEST_HIDDEN_LAYER); });
  for (const [s, blade] of [['l', R.leftBladeMesh], ['r', R.rightBladeMesh]]) if (blade) {
    const k = 1 / B.rig.root.scale.x, old = B.blades[s];
    if (old && old !== blade && old.parent) old.parent.remove(old);
    B.blades[s] = blade;
    blade.layers.set(0);
    B.node['lowerarm_' + s].add(blade);
    blade.scale.setScalar(k);
    blade.quaternion.setFromUnitVectors(_ct.v.set(0, 0, -1), B.aimAxis[s]);
    blade.position.copy(B.tip[s]).addScaledVector(B.aimAxis[s], 0.9 * k);
  }
  B.hiddenRig = R;
}
const ctSample = (keys, w) => { const f = THREE.MathUtils.clamp(w, 0, 1) * (keys.length - 1), i = Math.min(Math.floor(f), keys.length - 2); return [keys[i], keys[i + 1], f - i]; };
// 途中の姿勢（足の接地を解いてある10段階）を w まで進めて、今の姿勢に重ねる
function layerDesignClip(keys, w, part) {
  if (w < 0.004) return;
  const cur = controlTest.body.cur, [a, b, t] = ctSample(keys, w), f = Math.min(1, w * 3);
  // a と b の間を先に混ぜてから、今の姿勢へ
  for (const n of controlTest.body.names) {
    if (part && CT_LEG.test(n) !== (part === 'leg')) continue;
    cur.q[n].slerp(_ct.q.copy(a.q[n]).slerp(b.q[n], t), f);
  }
  if (part !== 'arm') cur.p.lerp(_ct.v.copy(a.p).lerp(b.p, t), f);
}
// 描画ごと（17-main-loop.js の stepFrame）
function updateControlTestBody(dt) {
  const C = controlTest, B = C.body;
  if (!B) return;
  if (B.hiddenRig !== playerRig) hideRigForControlTest();
  const m = mech, R = playerRig, root = B.rig.root, cur = B.cur, K = B.k, S = root.scale.x, st = messiahStanceState(m);
  const to = (key, v, rate) => { K[key] += (v - K[key]) * (dt > 0 ? 1 - Math.exp(-rate * dt) : 1); return K[key]; };
  root.visible = R.root.visible;

  // ---- 何をしているか
  const spd = Math.hypot(m.vel.x, m.vel.z), alert = isAlertStance(m), cover = isCoverActive(m), tgt = lockSystem.lockedTarget;
  const boost = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'MELEE' || spd > 14;
  const firing = m.leftRecoil > 0 || m.rightRecoil > 0 || m.leftMeleeSwingTimer > 0 || m.rightMeleeSwingTimer > 0;
  const aim = to('aim', (tgt && tgt.alive) || alert || cover || firing ? 1 : 0, 9);
  const air = to('air', m.isGrounded ? 0 : 1, 10);
  const glide = to('glide', m.isGrounded && boost ? 0.42 : 0, 8);
  const crouch = m.stepLift ? m.stepLift.crouch : 0;
  const brake = st.brake / Math.max(0.01, MECH_PARAMS.BRAKE_BANK_MAX);
  const front = to('front', alert ? 1 : 0, 9);

  // ---- 脚: 基本姿勢から順に重ねる
  cur.p.copy(B.base.p);
  for (const n of B.names) cur.q[n].copy(B.base.q[n]);
  layerDesignClip(B.clips.land, Math.max(glide, crouch) * (1 - air), null);
  layerDesignClip(brake > 0 ? B.clips.brakeR : B.clips.brake, Math.min(1, Math.abs(brake)) * (1 - air), 'leg');
  layerDesignClip(B.clips.kneel, coverPoseEase(m.coverPose || 0), 'leg');
  layerDesignClip(B.clips.run, air * THREE.MathUtils.clamp(0.35 + 0.65 * spd / 26, 0, 1), 'leg');
  layerDesignClip(B.clips.front, front, 'leg');

  // ---- 上半身: 狙う高さで front / up / down を混ぜる
  const shY = m.pos.y + 2.7 * S;
  let elev = -m.pitch, aimDist = 60;
  _ct.v3.set(-Math.sin(m.yaw), 0, -Math.cos(m.yaw));
  if (tgt && tgt.alive) {
    const c = getEnemyCoreCenter(tgt);
    _ct.v3.set(c.x - m.pos.x, c.y - shY, c.z - m.pos.z);
    aimDist = Math.max(8, _ct.v3.length());
    _ct.v3.normalize();
    elev = Math.asin(THREE.MathUtils.clamp(_ct.v3.y, -1, 1));
  } else _ct.v3.set(-Math.sin(m.yaw) * Math.cos(elev), Math.sin(elev), -Math.cos(m.yaw) * Math.cos(elev));
  const aimDir = B.aimDir || (B.aimDir = _ct.v3.clone());
  aimDir.lerp(_ct.v3, dt > 0 ? 1 - Math.exp(-16 * dt) : 1).normalize();
  elev = Math.asin(THREE.MathUtils.clamp(aimDir.y, -1, 1));
  const fr = B.clips.front, side = elev > 0 ? B.clips.up : B.clips.down, el = Math.min(1, Math.abs(elev) / (elev > 0 ? Math.PI / 2 : Math.PI / 3));
  mixDesignPose(cur, fr[fr.length - 1], aim, 'arm');
  mixDesignPose(cur, side[side.length - 1], aim * el, 'arm');
  poseDesignBody(cur);

  // ---- 機体の向きと傾き。制動の姿勢は、それ自体が傾いているので重ねない
  const bankZ = R.root.rotation.z - st.brake * (1 - st.air);
  root.quaternion.setFromEuler(_ct.e.set(R.root.rotation.x, R.root.rotation.y, bankZ));
  const lean = R.torsoPivot.rotation;
  B.node.spine_lower.quaternion.premultiply(_ct.q.setFromEuler(_ct.e.set(lean.x * (1 - 0.6 * front), lean.y, lean.z * (1 - Math.abs(brake)))));
  // かかとの杭
  poseDesignAnchors(B.rig, getAnchorVisual(m));

  // ---- 足の裏を床に合わせる
  root.position.set(m.pos.x, m.pos.y + (m.stepLift ? m.stepLift.offset : 0), m.pos.z);
  root.updateMatrixWorld(true);
  let low = 1e9;
  for (const [node, p] of B.soles) low = Math.min(low, _ct.v.copy(p).applyMatrix4(node.matrixWorld).y);
  root.position.y -= (low - root.position.y) * (1 - air);
  root.updateMatrixWorld(true);

  // ---- 頭: 狙う向きを見る（上下は首、左右は頭の軸。設計の範囲 上22°・下73°・左右75° まで）
  _ct.v.copy(aimDir).applyQuaternion(B.node.spine_01.getWorldQuaternion(_ct.q).invert());
  const hp = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(_ct.v.y, -1, 1)), -1.27, 1.0), hy = THREE.MathUtils.clamp(Math.atan2(-_ct.v.x, -_ct.v.z), -1.3, 1.3);
  B.node.neck.quaternion.setFromAxisAngle(_ct.v2.set(1, 0, 0), hp);
  B.node.head.quaternion.setFromAxisAngle(_ct.v2.set(0, 1, 0), hy);

  // ---- 腕: 前腕を的へ向ける。反動で跳ね上げ、斬撃で振る
  for (const [s, rec, swing] of [['l', m.leftRecoil, m.leftMeleeSwingTimer], ['r', m.rightRecoil, m.rightMeleeSwingTimer]]) {
    if (aim < 0.01) continue;
    const up = B.node['upperarm_' + s], arm = B.node['lowerarm_' + s];
    const kick = Math.min(0.5, rec * 0.22) + (swing > 0 ? Math.sin((1 - swing / 0.34) * Math.PI) * 1.1 : 0);
    _ct.v.copy(aimDir);
    const gun = B.guns[s][m.equippedArms[s === 'l' ? 'LEFT' : 'RIGHT']];
    if (gun) {   // 武器は腕の下にずれて付くので、銃口から的へ向ける
      _ct.v.multiplyScalar(aimDist);
      _ct.v.x += m.pos.x; _ct.v.y += shY; _ct.v.z += m.pos.z;
      _ct.v.sub(arm.localToWorld(_ct.v2.copy(gun.muzzle))).normalize();
    }
    _ct.v.applyAxisAngle(_ct.v2.set(Math.cos(m.yaw), 0, -Math.sin(m.yaw)), kick);
    _ct.v2.copy(B.aimAxis[s]).applyQuaternion(arm.getWorldQuaternion(_ct.q));
    _ct.q2.identity().slerp(_ct.q3.setFromUnitVectors(_ct.v2.normalize(), _ct.v.normalize()), aim);
    // 肩の関節で回す（世界の回転を、親の向きに直して掛ける）
    up.parent.getWorldQuaternion(_ct.q3);
    up.quaternion.premultiply(_ct.q3.clone().invert().multiply(_ct.q2).multiply(_ct.q3));
  }

  // ---- 噴射: 炎を設計の噴射口へ移し、噴射口を炎の向きへ振る
  root.updateMatrixWorld(true);
  R.root.updateMatrixWorld(true);
  const seen = {};
  for (const t of [...R.backThrusters, ...R.shoulderThrusters]) {
    const kind = t.kind || 'back', node = B.node[`thruster_${kind}_${t.side < 0 ? 'l' : 'r'}`], N = CT_NOZZLE[kind];
    if (!node || seen[node.name]) { t.cone.visible = t.core.visible = false; continue; }   // 余った炎（今の機体のほうが噴射口が多いとき）は出さない
    seen[node.name] = true;
    const par = t.cone.parent;
    par.worldToLocal(t.pivot.copy(node.getWorldPosition(_ct.v)));
    t.mouth = N[3] * S + THRUSTER_MOUTH_GAP;
    placeThrusterAtMouth(t);
    _ct.v.set(0, 1, 0).applyQuaternion(t.cone.quaternion).applyQuaternion(par.getWorldQuaternion(_ct.q));
    node.parent.getWorldQuaternion(_ct.q).invert();
    _ct.v2.set(N[0] * (t.side < 0 ? 1 : -1), N[1], N[2]).normalize();
    // 付け根の向きから 50° まで
    _ct.v.applyQuaternion(_ct.q);
    const ang = _ct.v.angleTo(_ct.v2);
    node.quaternion.identity().slerp(_ct.q2.setFromUnitVectors(_ct.v2, _ct.v), ang > 0.87 ? 0.87 / ang : 1);
  }
  updateDesignLinks(B.rig);

  // 弾の出る位置（09-player-camera.js の getArmMuzzleWorldPos）
  C.muzzle = C.muzzle || { LEFT: new THREE.Vector3(), RIGHT: new THREE.Vector3() };
  for (const [s, key, rec] of [['l', 'LEFT', m.leftRecoil], ['r', 'RIGHT', m.rightRecoil]]) {
    const g = syncControlTestGun(B, s, m.equippedArms[key], rec, dt);
    B.node['lowerarm_' + s].localToWorld(C.muzzle[key].copy(g ? g.muzzle : B.tip[s]));   // 武器のモデルがあれば銃口、無ければ腕の先
  }
}
// 装備中の武器のモデルだけを出し、撃つたびに後ろへ下げる
function syncControlTestGun(B, s, weaponKey, recoil, dt) {
  for (const g of Object.values(B.guns[s])) {
    g.mesh.visible = g.key === weaponKey;
    g.kick *= Math.exp(-WEAPON_KICK_RATE * dt);
    if (g.mesh.visible && recoil > g.seen + 1e-4) g.kick = 1;
    g.seen = recoil;
    kickDesignWeapon(g);
  }
  return B.guns[s][weaponKey] || null;
}
// 固定ステップごと（14-simulation.js の updateSimulation の最後）。自機は撃破されない
function updateControlTest() {
  mech.hp = mech.maxHp;
}
