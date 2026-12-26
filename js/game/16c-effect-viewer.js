// ============================================================================
// 16c-effect-viewer.js
// エフェクトビューワー（開発者向け。モデル・モーションビューワー 16b-model-viewer.js と同じ画面の「エフェクト」）
//  - 爆発・射撃・命中・シールド・機体の動きに付くエフェクトを、ゲームの関数そのもの（spawnAreaExplosion, updateProjectiles など）で出す。
//    数値や模様を直せば、ここにもそのまま出る
//  - 見た目の乱数（fxRandom）を決まった並びに差し替えるので、同じ「形」なら毎回同じに見える。コマ戻しは、最初から計算し直して作る
//  - エフェクトは three.js の場面 scene に出る作りなので、開いているあいだは scene の中のゲームの物を隠し、弾・敵・障害物などの一覧を
//    預かって（enterViewerFx）空の平らな場所として使い、閉じるときに全部戻す（leaveViewerFx）。その間ゲームは止まっている
// エフェクトを足すとき: VIEWER_EFFECTS に1行足し、docs/texts.md に viewer.e_<キー> を足す
// 主な定義: VIEWER_EFFECTS, viewerFx, enterViewerFx, leaveViewerFx, showViewerFxFrame
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const viewerFx = { active: false, stash: null, step: null, count: 0, m: null, trailSet: null, seed: 1, earth: false, bright: false, camSaved: null };

// ---------------------------------------------------------------- エフェクトの一覧
// at: [秒, 処理] の並び。each: 毎コマの処理(t, i)。dur: 長さ（秒）。size: 画面に収める大きさ（m）。focus: 見る点 [前, 高さ]
// motion: 機体の動き（VIEWER_MESSIAH_MOTIONS のキー）に付くエフェクトとして、機体ごと出す
const _vfC = (y, z = 0) => new THREE.Vector3(0, y, z);
const VIEWER_FX_SHOT_DIR = [0, -0.075, -1];   // 少し下へ撃って、約17m 先の地面に当てる
function viewerFxShot(speed, color, isPlayer, impact, range, spread, pellets, impactTotal) {
  const base = new THREE.Vector3(...VIEWER_FX_SHOT_DIR).normalize(), muzzle = _vfC(MESSIAH_CORE_Y + MUZZLE_UP_OFFSET);
  for (let i = 0; i < pellets; i++) {
    const d = base.clone();
    d.x += (fxRandom() - 0.5) * spread; d.y += (fxRandom() - 0.5) * spread; d.z += (fxRandom() - 0.5) * spread;
    spawnProjectile(muzzle, d.normalize(), speed, 0, color, isPlayer, null, impact, range);
  }
  spawnMuzzleFlash(muzzle, base, impactTotal);
}
// 武器の数値（連射の数・間隔・散弾の数・ばらつき）は、そのときの WEAPONS から読む
const vfWeapon = (code) => (t, i) => {
  const w = WEAPONS[code];
  for (let k = 0; k < w.burstCount; k++) {
    if (i === Math.round((0.1 + k * w.burstInterval) * VIEWER_FPS)) viewerFxShot(w.bulletSpeed, w.color, true, 0, w.maxRange, w.spread, w.pellets, getMuzzleFlashImpact(w));
  }
};
function vfDroneShots(t, i) {
  for (let k = 0; k < DRONE_MG_BURST; k++) {
    if (i === Math.round((0.1 + k * DRONE_MG_INTERVAL) * VIEWER_FPS)) viewerFxShot(DRONE_MG_SPEED, bmHex('amber-400'), false, 0, DRONE_MG_RANGE, DRONE_MG_SPREAD, 1, DRONE_MG_IMPACT);
  }
}
const vfBlast = (y, r, accent) => () => spawnAreaExplosion(_vfC(y), r(), { accentHex: accent() });
const vfShieldHit = (amount) => () => { const m = viewerFx.m; m.shield = Math.max(0, m.shield - m.shieldMax * amount); noteShieldHit(m, new THREE.Vector3(0.5, 0, 1)); };
const VIEWER_EFFECTS = [
  { key: 'BLAST_ATR', group: 'blast', dur: 1.9, size: 15, focus: [0, 2.5], at: [[0.1, vfBlast(0.6, () => ATR_BLAST_RADIUS, () => WEAPONS.ATR.color)]] },
  { key: 'BLAST_GRENADE', group: 'blast', dur: 1.9, size: 16, focus: [0, 2.5], at: [[0.1, vfBlast(0.6, () => ENEMY_GRENADE_SPEC.blastRadius, () => bmHex('red-500'))]] },
  { key: 'BLAST_WRECK', group: 'blast', dur: 1.9, size: 16, focus: [0, 2.5], at: [[0.1, vfBlast(MESSIAH_CORE_Y, () => getWreckBlastRadius(MECH_BOUND_RADIUS.FRAME * MESSIAH_SIZE), () => bmHex('amber-400'))]] },
  { key: 'BLAST_CAR', group: 'blast', dur: 1.2, size: 9, focus: [0, 1.6], at: [[0.1, vfBlast(0.8, () => MECH_PARAMS.CAR_BLAST_RADIUS, () => bmHex('amber-400'))]] },
  { key: 'BLAST_AIR', group: 'blast', dur: 1.2, size: 16, focus: [0, 7], at: [[0.1, vfBlast(8, () => getWreckBlastRadius(DRONE_BOUND_RADIUS), () => bmHex('amber-400'))]] },
  { key: 'DESTROY', group: 'blast', dur: WRECK_EXPLODE_DELAY + 1.9, size: 13, focus: [0, 2.2], motion: 'WRECK_R',
    each: (t) => { const m = viewerFx.m; if (t < WRECK_EXPLODE_DELAY) { m.wreckTimer = WRECK_EXPLODE_DELAY - t; emitWreckSparks(m, SIM_DT); } },
    at: [[0, () => { viewerFx.m.wreckSparkTimer = 0; spawnParticles(_vfC(MESSIAH_CORE_Y), new THREE.Vector3(0, 4, 0), bmHex('red-500'), 16, 8); }],
      [WRECK_EXPLODE_DELAY, () => { modelViewer.rig.root.visible = false; vfBlast(MESSIAH_CORE_Y, () => getWreckBlastRadius(modelViewer.rig.boundRadius), () => bmHex('amber-400'))(); }]] },

  { key: 'SHOT_AR', group: 'shot', dur: 0.8, size: 9, focus: [-4, 1.6], each: vfWeapon('AR') },
  { key: 'SHOT_SG', group: 'shot', dur: 0.7, size: 9, focus: [-4, 1.6], each: vfWeapon('SG') },
  { key: 'SHOT_ATR', group: 'shot', dur: 2.0, size: 20, focus: [-9, 1.5], each: vfWeapon('ATR') },
  { key: 'SHOT_ENEMY', group: 'shot', dur: 1.0, size: 9, focus: [-4, 1.6], at: [[0.1, () => viewerFxShot(ENEMY_MECH_SHOT_SPEED, bmHex('red-500'), false, 0, ENEMY_MECH_ENGAGE_RANGE, 0, 1, ENEMY_PROJECTILE_IMPACT_FORCE)]] },
  { key: 'SHOT_DRONE', group: 'shot', dur: 1.1, size: 9, focus: [-4, 1.6], each: vfDroneShots },
  { key: 'GRENADE', group: 'shot', dur: 0.1 + ENEMY_GRENADE_SPEC.flightTime + 1.9, size: 40, focus: [-14, 7], at: [[0.1, () => {
    spawnMechHostileGrenade(WEAPONS.GR, null, viewerFx.m || createMechState({ id: -1, spawn: { x: 0, y: 0, z: 0 } }), { start: _vfC(1.3), impact: _vfC(0, -28), lead: 0 });
    const g = activeGrenades[activeGrenades.length - 1];   // 自機の榴弾の色（spawnPlayerGrenade と同じ）
    g.isPlayerGrenade = true;
    g.trail.baseColor.setHex(bmHex('emerald-400'));
  }]] },

  { key: 'HIT_SPARKS', group: 'hit', dur: 0.4, size: 2.4, focus: [0, 1.69], at: [[0.05, () => spawnHitSparks(0, MESSIAH_CORE_Y, 0, 0, 0, -1)]] },
  { key: 'MELEE_HIT_BL', group: 'hit', dur: 0.8, size: 8, focus: [0, 1.7], at: [[0.05, () => spawnMeleeHit('BL', _vfC(MESSIAH_CORE_Y), new THREE.Vector3(0, 0, -1))]] },
  { key: 'MELEE_HIT_PB', group: 'hit', dur: 1.2, size: 11, focus: [1, 1.7], at: [[0.05, () => spawnMeleeHit('PB', _vfC(MESSIAH_CORE_Y), new THREE.Vector3(0, 0, -1))]] },
  { key: 'ANCHOR_STRIKE', group: 'hit', dur: 0.7, size: 4, focus: [0, 0.6], at: [[0.05, () => spawnAnchorStrike(0, 0, 0)], [0.1, () => spawnAnchorStrike(0, 0, 0, 0, 0, true)], [0.15, () => spawnAnchorStrike(0, 0, 0, 0, 0, true)]] },
  { key: 'CRASH', group: 'hit', dur: 1.7, size: 9, focus: [2, 1.5], at: [[0.05, () => spawnCrashEffect(_vfC(MESSIAH_CORE_Y), 0, 1, 24)]] },

  { key: 'SHIELD_HIT', group: 'shield', dur: 1.0, motion: 'IDLE', shield: 1, at: [[0.1, vfShieldHit(0.15)], [0.3, vfShieldHit(0.15)], [0.5, vfShieldHit(0.15)]] },
  { key: 'SHIELD_BREAK', group: 'shield', dur: 1.2, size: 13, motion: 'IDLE', shield: 0.2, at: [[0.1, vfShieldHit(1)]] },
  { key: 'SHIELD_REGEN', group: 'shield', dur: 2.2, motion: 'IDLE', shield: 0,
    each: (t) => { const m = viewerFx.m; if (t > 0.1) m.shield = Math.min(m.shieldMax, m.shield + m.shieldMax / Math.max(0.05, MECH_PARAMS.SHIELD_REGEN_TIME) * SIM_DT); } },

  { key: 'SHIELD_GUARD_BREAK', group: 'shield', dur: 2.2, size: 13, motion: 'STABLE_BURST', shield: 1, at: [[1.1, () => { viewerFx.m.shield = 0; viewerFx.m.guardBroke = true; }]] },
  { key: 'SHIELD_GUARD', group: 'shield', dur: 2.4, size: 9, motion: 'STABLE_BURST', shield: 1, at: [[1.1, vfShieldHit(0.05)], [1.25, vfShieldHit(0.05)], [1.4, vfShieldHit(0.05)]] },

  { key: 'LAND_CONCRETE', group: 'move', dur: 2.6, size: 13, focus: [0, 1.6], own: true, at: [[0.05, () => spawnLandingImpact(0, 0, 0, 14, 'CONCRETE')], [1, () => spawnLandingImpact(0, 0, 0, 40, 'CONCRETE')]] },
  { key: 'LAND_ASPHALT', group: 'move', dur: 2.6, size: 13, focus: [0, 1.6], own: true, at: [[0.05, () => spawnLandingImpact(0, 0, 0, 14, 'ASPHALT')], [1, () => spawnLandingImpact(0, 0, 0, 40, 'ASPHALT')]] },
  { key: 'LAND_METAL', group: 'move', dur: 2.2, size: 13, focus: [0, 1.6], own: true, at: [[0.05, () => spawnLandingImpact(0, 0, 0, 14, 'METAL')], [1, () => spawnLandingImpact(0, 0, 0, 40, 'METAL')]] },
  { key: 'LAND_EARTH', group: 'move', dur: 2.8, size: 13, focus: [0, 1.6], own: true, at: [[0.05, () => spawnLandingImpact(0, 0, 0, 14, 'EARTH')], [1.2, () => spawnLandingImpact(0, 0, 0, 40, 'EARTH')]] },
  { key: 'LAND_WATER', group: 'move', dur: 2.8, size: 13, focus: [0, 1.6], own: true, at: [[0.05, () => spawnLandingImpact(0, 0, 0, 14, 'WATER')], [1.2, () => spawnLandingImpact(0, 0, 0, 40, 'WATER')]] },
  ...['FRONT_BOOST', 'RE_BOOST', 'SLIDE_R', 'SLIDE_L', 'CUTBACK', 'JUMP', 'BACK_BOOST', 'CHAIN_BACK', 'HARD_BRAKE', 'RETRO_BRAKE', 'STABLE_BURST', 'SLASH_R', 'SLASH_L', 'PILE_L', 'LANDING']
    .map((k) => ({ key: 'MOVE_' + k, group: 'move', motion: k, size: 7.4, slash: k.startsWith('SLASH'),
      at: k === 'LANDING' ? [[0, () => { viewerFx.m.vel.z = -14; }]] : undefined }))   // 真下への着地では摩擦の火花・土煙が出ないので、前へ進みながら降りる
];
function viewerEffectLabel(e) { return e.group === 'move' && !e.own ? viewerMotionLabel(e.motion) : tx(`viewer.e_${e.key.toLowerCase()}`); }
function getViewerFxLength() {
  const e = modelViewer.effect;
  return Math.round((e.dur || VIEWER_MESSIAH_MOTIONS.find((x) => x.key === e.motion).dur) * VIEWER_FPS);
}

// ---------------------------------------------------------------- 場所を借りる・返す
const viewerFxLists = () => [projectiles, activeGrenades, areaExplosions, particles, frictionSparks, frictionClods, vaporTrails, floatingLabels, hitIndicators, obstacles, enemies];
// 使い回しのエフェクトの部品（出ていないときは自分で隠れる）。隠す対象から外す
function isViewerFxPart(o) {
  return o === particleMesh || o === frictionSparkLines || o === frictionClodMesh || o === slashArcMesh || bladeTrails.some((x) => x.mesh === o) || isMeleeFxPart(o) || isMoveFxPart(o) || isBoostFxPart(o) ||
    explosionLights.some((x) => x.light === o) || sonicBooms.some((x) => x.group === o) ||
    frictionFlashPool.some((x) => x.sprite === o) || muzzleFlashPool.some((x) => x.star === o || x.tongue === o || x.halo === o) ||
    frictionDustPool.some((x) => x.sprite === o) || blastDustPool.some((x) => x.sprite === o);
}
function enterViewerFx() {
  const F = viewerFx, V = modelViewer;
  if (F.active) return;
  F.stash = {
    lists: viewerFxLists().map((a) => a.splice(0)),
    hidden: scene.children.filter((o) => !isViewerFxPart(o)).map((o) => [o, o.visible]),
    terrain: { ...voxelTerrain }, background: scene.background, fog: scene.fog,
    simTime, simTick, slash: slashEffectTimer, flash: destroyFlashTimer, rng: simRng.getState(), sound: MechAudio.isEnabled(),
    cam: { p: camera.position.clone(), q: camera.quaternion.clone() }
  };
  F.active = true;
  for (const [o] of F.stash.hidden) o.visible = false;
  MechAudio.setEnabled(false);
  scene.fog = new THREE.FogExp2(0x000000, 0);   // 霧の種類は変えない（材質の作り直しを避ける）
  scene.add(V.stageGroup);
  if (V.rig) scene.add(V.rig.root);
  clearViewerFx();
  applyViewerFxPlace();
}
function leaveViewerFx() {
  const F = viewerFx, V = modelViewer, S = F.stash;
  if (!F.active) return;
  clearViewerFx();
  V.scene.add(V.stageGroup);
  if (V.rig) {
    V.scene.add(V.rig.root);
    if (V.rig.jetSprays) for (const s of V.rig.jetSprays) s.points.visible = false;
  }
  viewerFxLists().forEach((a, i) => { a.length = 0; a.push(...S.lists[i]); });
  for (const [o, vis] of S.hidden) o.visible = vis;
  Object.assign(voxelTerrain, S.terrain);
  scene.background = S.background; scene.fog = S.fog;
  simTime = S.simTime; simTick = S.simTick;
  slashEffectTimer = S.slash; destroyFlashTimer = S.flash;
  simRng.setState(S.rng);
  MechAudio.setEnabled(S.sound);
  camera.position.copy(S.cam.p); camera.quaternion.copy(S.cam.q); camera.updateMatrixWorld(true);
  setFxRandomSource(null);
  F.active = false; F.stash = null;
  setViewerStageLook(true);
}
// 地面の種類（硬い＝火花、土＝土煙）と明るさ
function applyViewerFxPlace() {
  const F = viewerFx;
  Object.assign(voxelTerrain, { enabled: true, cellSize: 1, look: null, gridCount: 1, halfSpan: 0, heights: new Float32Array(1), cellMats: new Uint8Array([F.earth ? 6 : 0]) });
  setViewerStageLook(F.bright);
  scene.background = modelViewer.scene.background;
}
// 出ているエフェクトを全部片付ける
function clearViewerFx() {
  const F = viewerFx;
  clearAllProjectiles();
  clearAllGrenades();
  clearAllVaporTrails();
  particles.length = 0;
  syncParticleInstances();
  clearGroundFrictionEffects();
  frictionFlashCursor = frictionDustCursor = blastDustCursor = muzzleFlashCursor = 0;   // 枠の使う順（＝重なり順）も毎回同じにする
  for (const b of sonicBooms) { b.active = false; b.t = 0; b.group.visible = false; }
  slashEffectTimer = 0; slashArcMesh.visible = false; slashArcMech = null;
  clearBladeTrails(); clearShellCasings();
  floatingLabels.length = hitIndicators.length = 0;
  if (F.m) disposeMechShieldFx(F.m);
  F.m = null; F.trailSet = null; F.step = null; F.count = 0;
}

// ---------------------------------------------------------------- 計算
function startViewerFx() {
  const F = viewerFx, V = modelViewer, e = V.effect;
  clearViewerFx();
  setFxRandomSource(createRng(F.seed * 7919).next);
  simTime = 0; simTick = 0;
  applyViewerFrameData(V.rest);
  V.rig.wreckFrom = null; V.rig.thrusterKickSeen = 0;
  resetFrameMotion(V.rig);   // 見えている機体の揺れ・傾きの続きも持ち越さない（噴射口の位置が変わり、点火の火花がずれる）
  V.rig.root.visible = Boolean(e.motion);
  if (V.rig.jetSprays) for (const s of V.rig.jetSprays) { s.points.visible = true; s.n = 0; s.acc = []; s.geo.setDrawRange(0, 0); }
  if (!e.motion) return;
  F.step = makeViewerMessiahStepper(VIEWER_MESSIAH_MOTIONS.find((x) => x.key === e.motion), true);
  F.m = F.step.m;
  if (e.shield !== undefined) F.m.shield = F.m.shieldMax * e.shield;
  else F.m.shield = F.m.shieldMax;
  worldFxMuted = true;
  runViewerAsPlaying(() => { for (let i = 0; i < VIEWER_WARMUP; i++) { F.step(-1); simTime += SIM_DT; simTick++; } });
  worldFxMuted = false;
  F.trailSet = createFighterMechTrailSet(V.model.kind === 'PLAYER');
}
// 操作コマンドはプレイ中しか受け付けないので、そのあいだだけプレイ中にする
function runViewerAsPlaying(fn) {
  const screen = gameModeState.screen;
  gameModeState.screen = 'PLAYING';
  try { fn(); } finally { gameModeState.screen = screen; }
}
function stepViewerFx() {
  const F = viewerFx, V = modelViewer, e = V.effect, i = F.count, t = i / VIEWER_FPS, dt = SIM_DT;
  if (i > 0) markMuzzleFlashesRendered();   // 前のコマは描かれたものとして、一瞬の光の寿命を進める
  if (F.step) {
    runViewerAsPlaying(() => F.step(i));
    if (e.slash && i === Math.round(0.2 * VIEWER_FPS) && V.model.kind === 'PLAYER') { slashEffectTimer = 0.28; slashArcMech = F.m; F.m.lastSlashArm = e.motion === 'SLASH_L' ? 'LEFT' : 'RIGHT'; }
  }
  if (e.at) for (const [at, fn] of e.at) if (Math.round(at * VIEWER_FPS) === i) fn();
  if (e.each) e.each(t, i);
  // ゲームと同じ順番（updateSimulation）。敵も障害物も居ないので、弾は地面にだけ当たる
  const screen = gameModeState.screen;
  gameModeState.screen = 'MENU';
  try {
    updateGrenades(dt);
    updateProjectiles(dt);
    updateParticlesAndEffects(dt);
    updateBladeTrails(dt);
    updateSonicBooms(dt);
    if (F.trailSet && !(e.motion || '').startsWith('WRECK')) updateViewerFxTrails(F.m);
    updateVaporTrails(dt, camera.position);
    if (e.shield !== undefined) updateMechShieldFx(F.m, dt);
  } finally { gameModeState.screen = screen; }
  simTime += dt; simTick++;
  F.count++;
}
// 航跡を出す条件は updateMechRig と同じ
function updateViewerFxTrails(m) {
  const sp = Math.hypot(m.vel.x, m.vel.y, m.vel.z), localVx = m.vel.x * Math.cos(m.yaw) - m.vel.z * Math.sin(m.yaw);
  const retro = m.airBrakeActive && m.airBrakeTimer > 0;
  const boosting = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.state === 'MELEE' || retro || Math.hypot(m.vel.x, m.vel.z) > 14;
  const load = m.state === 'SLIDE' || m.state === 'MELEE' || m.state === 'BRAKE' || Math.abs(localVx) > 8;
  updateFighterMechTrails(modelViewer.rig, viewerFx.trailSet, {
    wingtipActive: sp > 6.5 && (load || !m.isGrounded || boosting),
    strakeActive: boosting || sp > 15,
    exhaustActive: boosting || retro || sp > 9
  });
}
// 見ているカメラの位置を、エフェクトの計算（カメラを向く板など）に使うカメラへ写す
function syncViewerFxCamera() {
  const c = modelViewer.camera;
  camera.position.copy(c.position); camera.quaternion.copy(c.quaternion); camera.updateMatrixWorld(true);
}
// コマ f（0 から）の状態にする。前へは続きから、後ろへは最初から計算し直す
function showViewerFxFrame(f) {
  syncViewerFxCamera();
  if (f + 1 < viewerFx.count || viewerFx.count === 0) startViewerFx();
  while (viewerFx.count < f + 1) stepViewerFx();
}
// 描く直前: 止めたままカメラを動かしても、カメラを向く部品の向きが合うように作り直す（時間は進めない）
function renderViewerFx() {
  syncViewerFxCamera();
  updateAreaExplosions(0);
  updateGroundFrictionEffects(0);
  updateVaporTrails(0, camera.position);
  syncParticleInstances();
  renderer.render(scene, modelViewer.camera);
}
