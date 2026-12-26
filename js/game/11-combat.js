// ============================================================================
// 11-combat.js
// 敵・手榴弾・ダメージ・弾丸
// 主な定義: enemies, activeGrenades, TRACER_*, createTracerMesh, updateTracerMesh, disposeTracerMesh, createGrenadeShellMesh, dangerZoneRingGeo, dangerZoneFillGeo, createGrenadeDangerMarker, applyImpactImpulseToEnemy, applyImpactImpulseToPlayer, finish120Mode, damageEnemy, … (+17)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const enemies = [];
const activeGrenades = [];

// ---- 弾の見た目（曳光弾）----
// 全ての弾（自機・ライバル機・敵メカ・ドローン・榴弾）を「飛ぶ向きに伸びた光の筋」で描く。
// 先端が太く丸く明るく、後ろへ細くなる形なので、止まって見える一瞬でも進む向きが分かる。
// 芯（白に寄せた色）＋外側の光（弾の色・加算合成）の2層。遠いほど太さだけを広げ、スマホの画面でも見失わない。
// 見た目だけの処理なので、弾の当たり判定・動きには関係しない。
const TRACER_LENGTH_PER_SPEED = 0.014;  // 筋の長さ = 弾速（m/秒）× これ（m）
const TRACER_LENGTH_MIN = 1.3;          // 遅い弾（敵メカの砲 42m/秒）でも向きが分かる長さ
const TRACER_LENGTH_MAX = 3.0;
const TRACER_RADIUS_PLAYER = 0.065;     // 先端の太さ（半径, m）: 自機・ライバル機の弾
const TRACER_RADIUS_ENEMY = 0.12;       // 敵メカ・ドローンの弾（危険が見えるよう太く）
const TRACER_RADIUS_HEAVY = 1.7;        // ATR 重ライフル弾は太さ × これ
const TRACER_RADIUS_PELLET = 0.75;      // 散弾は 8 発まとめて飛ぶので細め
const TRACER_CORE_WHITEN = 0.75;        // 芯の色を白へ寄せる割合（自機・ライバル機の武器の弾。白熱して見えるよう強め）
const TRACER_CORE_WHITEN_ENEMY = 0.42;  // 敵メカ・ドローンの弾（赤・橙が分かる程度に）
const TRACER_GLOW_SCALE = 2.6;          // 外側の光の太さ（芯の何倍）
const TRACER_GLOW_LENGTH = 1.12;        // 外側の光の長さ（芯の何倍）
const TRACER_GLOW_OPACITY = 0.78;
const TRACER_HALO_SCALE = 5.2;          // いちばん外側のにじむ光の太さ（芯の何倍）
const TRACER_HALO_LENGTH = 1.3;         // その長さ（芯の何倍）
const TRACER_HALO_OPACITY = 0.26;
// 弾の尾（航跡）: 加算合成で光らせる。色は武器の色を白へ少し寄せる
const BULLET_TRAIL_OPACITY = 0.62;
const BULLET_TRAIL_OPACITY_ENEMY = 0.55;
const BULLET_TRAIL_WHITEN = 0.3;
const TRACER_FAR_DIST = 22;             // カメラからこれより遠い弾は太さを広げる（m）
const TRACER_FAR_SCALE_MAX = 3.2;       // 広げる上限（倍）
const GRENADE_SHELL_RADIUS = 0.2;       // 榴弾の弾体の太さ（半径, m）
const GRENADE_SHELL_LENGTH = 0.95;      // 榴弾の弾体の長さ（m）
const TRACER_BODY_SCALE = 0.6;          // 弾体（筋の太さ・長さ）全体の倍率。爆風・着弾のエフェクトには掛けない
const TRACER_THICKNESS_SCALE = 0.5;     // 弾体の太さだけに掛ける倍率（長さは変えない）。全ての弾・榴弾に共通

// 先端（z=0）が丸く太く、後ろ（z=-1）へ細くなる長さ 1・太さ 1 の形（+Z が進む向き）
const tracerGeo = (() => {
  const prof = [
    new THREE.Vector2(0.0, -1.0),
    new THREE.Vector2(0.12, -1.0),
    new THREE.Vector2(0.55, -0.45),
    new THREE.Vector2(0.92, -0.08),
    new THREE.Vector2(1.0, 0.0),
    new THREE.Vector2(0.85, 0.06),
    new THREE.Vector2(0.5, 0.11),
    new THREE.Vector2(0.0, 0.13)
  ];
  const g = new THREE.LatheGeometry(prof, 8);
  g.rotateX(Math.PI / 2);
  return g;
})();
const _tracerMatCache = new Map();
function getTracerMaterials(colorHex, whiten) {
  const key = colorHex + '/' + whiten;
  let m = _tracerMatCache.get(key);
  if (!m) {
    const coreColor = new THREE.Color(colorHex).lerp(new THREE.Color(bmHex('white')), whiten);
    m = {
      core: new THREE.MeshBasicMaterial({ color: coreColor }),
      glow: new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: TRACER_GLOW_OPACITY,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      halo: new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: TRACER_HALO_OPACITY,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    };
    _tracerMatCache.set(key, m);
  }
  return m;
}

// radius: 先端の太さ（半径）、length: 筋の長さ、whiten: 芯を白へ寄せる割合。返す Group を進む向きへ向けて使う（updateTracerMesh）
function createTracerMesh(colorHex, radius, length, whiten = TRACER_CORE_WHITEN) {
  const mats = getTracerMaterials(colorHex, whiten);
  const root = new THREE.Group();
  radius *= TRACER_BODY_SCALE * TRACER_THICKNESS_SCALE;
  length *= TRACER_BODY_SCALE;
  const core = new THREE.Mesh(tracerGeo, mats.core);
  core.scale.set(radius, radius, length);
  const glow = new THREE.Mesh(tracerGeo, mats.glow);
  glow.scale.set(radius * TRACER_GLOW_SCALE, radius * TRACER_GLOW_SCALE, length * TRACER_GLOW_LENGTH);
  glow.renderOrder = 2;
  const halo = new THREE.Mesh(tracerGeo, mats.halo);
  halo.scale.set(radius * TRACER_HALO_SCALE, radius * TRACER_HALO_SCALE, length * TRACER_HALO_LENGTH);
  halo.renderOrder = 2;
  root.add(core);
  root.add(glow);
  root.add(halo);
  return root;
}

function getTracerLength(speed) {
  return THREE.MathUtils.clamp(speed * TRACER_LENGTH_PER_SPEED, TRACER_LENGTH_MIN, TRACER_LENGTH_MAX);
}

const _tracerLookTmp = new THREE.Vector3();
// 位置 pos に置き、向き dirVec（速度など）へ向ける。遠いほど太く見せる
function updateTracerMesh(mesh, pos, dirVec) {
  mesh.position.copy(pos);
  if (dirVec && dirVec.lengthSq() > 1e-8) {
    _tracerLookTmp.copy(pos).add(dirVec);
    mesh.lookAt(_tracerLookTmp);
  }
  const far = THREE.MathUtils.clamp(camera.position.distanceTo(pos) / TRACER_FAR_DIST, 1, TRACER_FAR_SCALE_MAX);
  mesh.scale.set(far, far, 1);
}

// 材質は色ごとに使い回すので、捨てるのは場面からの取り外しだけ
function disposeTracerMesh(mesh) {
  if (mesh) scene.remove(mesh);
}

// 榴弾の弾体（飛ぶ向きに向く短い光の筋）
function createGrenadeShellMesh(colorHex) {
  return createTracerMesh(colorHex, GRENADE_SHELL_RADIUS, GRENADE_SHELL_LENGTH, TRACER_CORE_WHITEN_ENEMY);
}
const dangerZoneRingGeo = new THREE.RingGeometry(7.9, 8.4, 56);
const dangerZoneFillGeo = new THREE.CircleGeometry(7.9, 56);

// surfaceY: 着弾面の高さ（建物の屋上など）。省略時はその位置の地面
function createGrenadeDangerMarker(centerX, centerZ, surfaceY = null) {
  const group = new THREE.Group();
  const groundY = (surfaceY !== null ? surfaceY : getGroundHeightAt(centerX, centerZ)) + 0.09;
  group.position.set(centerX, groundY, centerZ);

  const fillMat = new THREE.MeshBasicMaterial({
    color: bmHex('red-500'),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.08,
    depthWrite: false
  });
  const fillMesh = new THREE.Mesh(dangerZoneFillGeo, fillMat);
  fillMesh.rotation.x = -Math.PI / 2;
  group.add(fillMesh);

  const ringMat = new THREE.MeshBasicMaterial({
    color: bmHex('alert-red'),
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.36,
    depthWrite: false
  });
  const ringMesh = new THREE.Mesh(dangerZoneRingGeo, ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.01;
  group.add(ringMesh);

  scene.add(group);
  return { group, fillMat, ringMat };
}

// fatal: この一撃で HP が 0 になる（衝撃は呼ぶ側で FATAL_IMPACT_MUL 倍にしてある）
function applyImpactImpulseToEnemy(enemy, impactForce, impulseDir, fatal = false) {
  if (!enemy || !enemy.alive || !impactForce || impactForce <= 0) return;
  // ライバル機（自機と同じ機体）も、安定射撃モードでは弱い衝撃を受けない
  if (enemy.kind === 'RIVAL' && enemy.mech) {
    impactForce = resolveBracedImpact(enemy.mech, impactForce);
    if (impactForce <= 0 || startMechBlow(enemy.mech, impactForce, impulseDir, fatal) || (fatal && startFatalSlide(enemy.mech, impactForce, impulseDir))) return;
    if (isInBlowGrace(enemy.mech)) impactForce = Math.min(impactForce, BLOW_GRACE_FORCE);
    noteFrameHit(enemy.mech, impactForce, impulseDir);   // よろめき（見た目だけ。05f-frame-motion.js）
  }
  const dir = impulseDir && impulseDir.lengthSq() > 1e-6
    ? impulseDir.clone().normalize()
    : new THREE.Vector3(0, 0, -1);
  const maxKnockSpeed = 28.0;
  const vx0 = enemy.vel.x, vz0 = enemy.vel.z;
  enemy.vel.x = THREE.MathUtils.clamp(enemy.vel.x + dir.x * impactForce, -maxKnockSpeed, maxKnockSpeed);
  enemy.vel.z = THREE.MathUtils.clamp(enemy.vel.z + dir.z * impactForce, -maxKnockSpeed, maxKnockSpeed);
  // 外から受けた勢い（衝突ダメージの判定。11f-crash.js）
  addExternalVelocity(enemy.kind === 'RIVAL' && enemy.mech ? enemy.mech : enemy, enemy.vel.x - vx0, enemy.vel.z - vz0);
}

function applyImpactImpulseToPlayer(impactForce, impulseDir, fatal = false) {
  if (mech.isDestroyed || !impactForce || impactForce <= 0) return;
  // 安定射撃モード: 弱い衝撃は無効（その場から全くズレない）。強い衝撃は受けてアンカーが外れる
  const braced = isBracedStance(mech);
  impactForce = resolveBracedImpact(mech, impactForce);
  if (impactForce <= 0) {
    if (braced) kickSpringCamera(0, 0.15, 0);   // 受け止めた手応えだけ
    return;
  }
  if (startMechBlow(mech, impactForce, impulseDir, fatal)) { kickSpringCamera(-impulseDir.x * 11, 2, -impulseDir.z * 16); return; }
  if (fatal && startFatalSlide(mech, impactForce, impulseDir)) { kickSpringCamera(-impulseDir.x * 7, 0.5, -impulseDir.z * 10); return; }
  if (isInBlowGrace(mech)) impactForce = Math.min(impactForce, BLOW_GRACE_FORCE);
  noteFrameHit(mech, impactForce, impulseDir);   // よろめき（見た目だけ。05f-frame-motion.js）
  const dir = impulseDir && impulseDir.lengthSq() > 1e-6
    ? impulseDir.clone().normalize()
    : new THREE.Vector3(0, 0, 1);
  const maxPlayerKnock = 26.0;
  const vx0 = mech.vel.x, vz0 = mech.vel.z;
  mech.vel.x = THREE.MathUtils.clamp(mech.vel.x + dir.x * impactForce, -maxPlayerKnock, maxPlayerKnock);
  mech.vel.z = THREE.MathUtils.clamp(mech.vel.z + dir.z * impactForce, -maxPlayerKnock, maxPlayerKnock);
  addExternalVelocity(mech, mech.vel.x - vx0, mech.vel.z - vz0);   // 外から受けた勢い（衝突ダメージの判定。11f-crash.js）
  kickSpringCamera(-dir.x * impactForce * 0.25, 0, -dir.z * impactForce * 0.35);
}

function finish120Mode() {
  if (gameModeState.mode !== 'MODE_120' || gameModeState.screen === 'RESULT') return;
  gameModeState.timerRemaining = 0;
  gameModeState.screen = 'RESULT';
  gameModeState.penaltyFlashTimer = 0;
  gameModeState.penaltyNoticeTimer = 0;
  syncMode120TimerHUD();
  cancelActiveInput();
  cancelRadialSwapSession();
  if (replay.on) { replay.ended = true; return; }   // リプレイ: 結果の画面も記録も出さない
  finishReplayRecord(simTick + 1);
  clearAllProjectiles();
  clearAllGrenades();
  clearLockPreservingView(null, false);

  const isNewBest = recordSessionHighScore(gameModeState.kills, gameModeState.deaths);
  if (resultKillsVal) resultKillsVal.textContent = `${gameModeState.kills}`;
  if (resultDeathsVal) resultDeathsVal.textContent = `${gameModeState.deaths}`;
  if (resultNewRecordBadge) {
    resultNewRecordBadge.classList.toggle('visible', isNewBest);
  }
  if (resultOverlay) {
    resultOverlay.classList.add('open');
  }
  showActionFeedback(tx('fb.mode120_end', { kills: gameModeState.kills, deaths: gameModeState.deaths }), bmCss('red-400'));
}

// 被弾で照準合わせを押し戻す: 受けた衝撃力に比例して、照準合わせの進み（照準の目盛りが点いた分）を減らす。
// 衝撃力 AIM_SETBACK_FULL_FORCE で照準合わせが最初からやり直しになる（敵の弾 6.5 → 33%、近接・重ライフル・榴弾の爆風 → 最初から）
// ロックオン中の腕だけが対象（照準合わせ中でなければ何もしない）。自機とライバル機（同じ機体の仕組み）に効く
const AIM_SETBACK_FULL_FORCE = 20;
function applyAimSetbackOnHit(m, impactForce) {
  if (!m || !m.lock || !(impactForce > 0)) return;
  const frac = Math.min(1, impactForce / AIM_SETBACK_FULL_FORCE);
  for (const arm of [m.lock.left, m.lock.right]) {
    if (!arm || arm.aimRemaining === null || arm.aimRemaining === undefined || !(arm.aimDuration > 0)) continue;
    arm.aimRemaining = Math.min(arm.aimDuration, arm.aimRemaining + arm.aimDuration * frac);
  }
}

// kind: 'bullet'（弾の直撃）・'melee'・'blast'・'crash'。メサイアのシールドと方向の倍率に使う（11g-shield.js）
// attack: 攻撃したメサイア（{ mech, weapon }。乱戦で AI どうしが当てたとき。15n-vs-ffa.js がだれの撃破かを決めるのに使う）
function damageEnemy(enemy, dmg, hitPos, colorHex = bmHex('sky-400'), impactForce = 0, impulseDir = null, kind = 'bullet', attack = null) {
  if (!enemy || !enemy.alive) return;
  if (gameModeState.screen !== 'PLAYING') return;
  if (netHitScope) enemy.lastHit = { by: 0, t: simTime };      // 自分の攻撃（乱戦の撃破の数え方。15n-vs-ffa.js）
  else if (attack && attack.mech && attack.mech.ownerUnit && attack.mech.ownerUnit !== enemy) enemy.lastHit = { by: attack.mech.ownerUnit, t: simTime };
  if (netParty.on && enemy.netSlot !== undefined) { netPartyHit(enemy, dmg, hitPos, impactForce, impulseDir, kind); return; }      // 3 台以上の対戦: HP は持ち主が減らす（15m-net-party.js）
  const guard = enemy.mech ? getShieldGuard(enemy.mech, impulseDir) : 'NONE';      // 衝撃でアンカーが外れる前に調べる（11i-shield-guard.js）
  const def = enemy.mech ? resolveMechDamage(enemy.mech, dmg, kind, impulseDir, guard) : null;
  if (def) dmg = def.shield ? def.taken : def.armor;
  const armorDmg = def && def.shield ? 0 : dmg;
  // とどめの一撃は衝撃が強くなる（対人VS のクライアントは、とどめかどうかをホストから聞く）
  const fatal = !netIsClient() && !enemy.dummy && !debugEnemyInvincible && enemy.hp - armorDmg <= 0;
  if (fatal) impactForce *= MECH_PARAMS.FATAL_IMPACT_MUL;
  if (!enemy.dummy) applyImpactImpulseToEnemy(enemy, impactForce, impulseDir, fatal);
  if (enemy.mech) applyAimSetbackOnHit(enemy.mech, impactForce);   // ライバル機
  // デバッグ「敵無敵」: HP は 1 より下がらない
  // 対人VS のクライアントは HP を減らさない（HP と撃破はホストが決めて、スナップショットで届く。15b-net-match.js）
  // 操作テストのダミー（16h-control-test.js）は壊れない
  if (!netIsClient() && !enemy.dummy) enemy.hp = Math.max(debugEnemyInvincible ? Math.min(1, enemy.hp) : 0, enemy.hp - armorDmg);
  if (netLog.on && enemy === netMatch.rival) netLogEv('D', 'O', netR(dmg, 10), netR(enemy.hp, 10), netR(enemy.mech.shield, 10));
  enemy.hitFlash = 0.14;
  MechAudio.playHit(Boolean(def && def.shield));
  { const hp = hitPos || getEnemyCoreCenter(enemy); spawnHitSparks(hp.x, hp.y, hp.z, impulseDir ? impulseDir.x : 0, impulseDir ? impulseDir.y : 0, impulseDir ? impulseDir.z : 0); }
  addWorldLabel(hitPos || getEnemyCoreCenter(enemy), `-${Math.round(dmg)}`,
    def && def.shield ? bmCss('sky-300') : def && def.mul >= 2 ? bmCss('red-500') : bmCss('amber-400'), dmg >= 280 ? 1.25 : 1.0);   // シールド＝水色、背面＝赤

  if (enemy.hp <= 0) onEnemyHpDepleted(enemy);
}

// 敵の HP が 0 になったとき（撃破）。対人VS のクライアントはスナップショットの撃破の印から呼ぶ
function onEnemyHpDepleted(enemy) {
  noteBattleKill(enemy);         // 累積の撃破数（01d-replay-info.js）
  noteReplayKill(enemy, null);   // リプレイの見せ場（01c-replay-director.js）
  enemy.alive = false;
  if (netLog.on && enemy === netMatch.rival) netLogEv('K', 'O');
  // ライバル機は自機と同じ時間で再出撃する
  enemy.respawnTimer = enemy.kind === 'RIVAL' ? getPlayerRespawnWait() : 6.5;   // ライバル機は自機と同じ
  // 機体は残骸として 2 秒残り、そのあと爆発する（11c-wreck-explosion.js）
  startWreck(enemy, enemy.rig);
  if (enemy.kind === 'RIVAL') { onRivalDestroyed(enemy); noteVsKill(true, enemy); }   // 対戦のスコア（15k-vs-match.js）
  if (gameModeState.mode === 'MODE_120' && gameModeState.screen === 'PLAYING') {
    gameModeState.kills += 1;
    syncMode120TimerHUD();
  }
  if (enemy.netSlot === undefined) {      // 3 台以上の対戦: だれが倒したかはホストから届く（15m-net-party.js の noteMyPartyKill）
    noteIdolEvent('kill');       // 相棒の通話（16j-idol-calls.js）。敵の声はそのあと
    showGuerrillaKillComms();
  }
  spawnParticles(getEnemyCoreCenter(enemy), new THREE.Vector3(0, 4.0, 0), bmHex('orange-500'), 14, 8);
  // 撃破の表示（以前の「DESTROYED!」と同じ書体・同じ位置。青緑）
  addWorldLabel(getEnemyCoreCenter(enemy), '-TARGET NEUTRALIZED-', bmCss('teal-400'), 1.45);
  if (lockSystem.lockedTarget === enemy) {
    clearLockPreservingView(tx('fb.enemy_down', { name: enemy.name }), false);
  }
}

// attack: 攻撃したメサイア（ライバル機・対人VS の相手）の { mech, weapon: 武器コード }。撃破されたときに「誰に・何で」を出すのに使う
let playerLastHit = null;   // { entity, weapon, t }（最後にメサイアから受けた攻撃）
const KILLER_HIT_MEMORY = 2.5;            // 撃破の何秒前までのメサイアの攻撃を「とどめ」とみなすか
function damagePlayer(dmg, sourceWorldPos, impactForce = 0, impulseDir = null, attack = null, kind = 'bullet') {
  if (mech.isDestroyed || gameModeState.screen !== 'PLAYING') return;
  if (attack && attack.mech) {
    const ent = enemies.find((u) => u.mech === attack.mech);
    if (ent && ent.profile) playerLastHit = { entity: ent, weapon: attack.weapon, t: simTime };
  }
  const guard = getShieldGuard(mech, impulseDir);      // 衝撃でアンカーが外れる前に調べる（11i-shield-guard.js）
  const def = resolveMechDamage(mech, dmg, kind, impulseDir, guard);
  const fatal = !netIsClient() && mech.hp - def.armor <= 0;      // とどめの一撃は衝撃が強くなる
  if (fatal) impactForce *= MECH_PARAMS.FATAL_IMPACT_MUL;
  applyImpactImpulseToPlayer(impactForce, impulseDir, fatal);
  triggerHitFeedback(impactForce);   // 衝撃に比例したカメラシェイク＋レティクルの赤い点滅（見た目だけ）
  applyAimSetbackOnHit(mech, impactForce);   // 衝撃に比例して照準合わせを押し戻す
  const actual = def.armor;   // アーマーに通るダメージ（シールドで受けたら 0）
  if (!netIsClient()) mech.hp = Math.max(0, mech.hp - actual);   // 対人VS のクライアントは HP を減らさない（ホストが決める）
  netLogEv('D', 'S', netR(def.shield ? def.taken : actual, 10), netR(mech.hp, 10), netR(mech.shield, 10));
  if (actual > 0) triggerArmorDamageEffect();
  noteIdolPlayerHit(def, sourceWorldPos, kind);   // 相棒の通話（16j-idol-calls.js）
  playMechSound('hurt', mech);
  MechAudio.playPlayerDamage((mech.hp / mech.maxHp) < 0.30);
  hitIndicators.push({
    sourcePos: sourceWorldPos ? sourceWorldPos.clone() : mech.pos.clone(),
    life: 0.75,
    maxLife: 0.75
  });

  if (mech.hp <= 0) destroyPlayerMech();
}

// 自機の HP が 0 になったとき（撃破）。対人VS のクライアントはスナップショットの撃破の印から呼ぶ
function destroyPlayerMech() {
  mech.isDestroyed = true;
  netLogEv('K', 'S');
  noteVsKill(false);            // 対戦のスコア（15k-vs-match.js）
  mech.respawnTimer = getPlayerRespawnWait();   // 爆発（2秒）＋1秒＋「-ENGAGE READY-」の 3 秒（15c-respawn-view.js）
  // 撃破したのがメサイアなら、待機のあいだその機体を正面から映し、パイロットととどめの武器を出す（15c-respawn-view.js）
  const killer = (playerLastHit && simTime - playerLastHit.t <= KILLER_HIT_MEMORY) ? playerLastHit : null;
  playerLastHit = null;
  noteReplayKill(null, killer && killer.entity);   // リプレイの見せ場（01c-replay-director.js）
  startRespawnView(killer ? killer.entity : null, killer ? killer.weapon : null);
  cancelRadialSwapSession();   // 武器換装メニューを開いていたら閉じる
  destroyFlashTimer = DESTROY_FLASH_DURATION;
  // 機体は残骸として 2 秒残り、そのあと爆発する（11c-wreck-explosion.js）
  settleFatalBlow(mech);   // 吹き飛んでいれば、気を失って転がる（11j-knockdown.js）
  startWreck(mech, playerRig);
  clearLockPreservingView(tx('fb.armor_critical'), false);
  spawnParticles(mech.pos.clone().add(new THREE.Vector3(0, MESSIAH_CORE_Y, 0)), new THREE.Vector3(0, 4, 0), bmHex('red-500'), 16, 8);

  if (gameModeState.mode === 'MODE_120' && gameModeState.screen === 'PLAYING') {
    gameModeState.deaths += 1;
    gameModeState.timerRemaining = Math.max(0, gameModeState.timerRemaining - MODE_120_DEATH_PENALTY);
    gameModeState.penaltyFlashTimer = 0.65;
    gameModeState.penaltyNoticeTimer = PENALTY_NOTICE_DURATION;
    gameModeState.lastPenaltySec = MODE_120_DEATH_PENALTY;
    syncMode120TimerHUD();
    addWorldLabel(
      mech.pos.clone().add(new THREE.Vector3(0, 1.8 * MESSIAH_SIZE, 0)),
      `-${MODE_120_DEATH_PENALTY.toFixed(0)}s PENALTY!`,
      bmCss('red-500'),
      1.35
    );
    showActionFeedback(tx('fb.death_penalty', { sec: MODE_120_DEATH_PENALTY.toFixed(0) }), bmCss('red-500'));
    if (gameModeState.timerRemaining <= 0) {
      finish120Mode();
    }
  }
}

function detonateGrenade(g) {
  spawnAreaExplosion(g.impactPos.clone().add(new THREE.Vector3(0, 0.6, 0)), g.radius, { accentHex: bmHex('red-500') });

  if (!g.visualOnly && !mech.isDestroyed && gameModeState.screen === 'PLAYING') {      // visualOnly: 3 台以上の対戦で撃ち直したほかの人の榴弾（当たりは撃った端末が決める）
    const distToMech = Math.hypot(mech.pos.x - g.impactPos.x, mech.pos.z - g.impactPos.z);
    if (distToMech <= g.radius) {
      const falloff = 1.0 - 0.45 * THREE.MathUtils.clamp(distToMech / g.radius, 0, 1);
      const blastDir = new THREE.Vector3(mech.pos.x - g.impactPos.x, 0, mech.pos.z - g.impactPos.z);
      if (blastDir.lengthSq() < 1e-6) {
        blastDir.set(g.impactPos.x - g.sourceEnemyPos.x, 0, g.impactPos.z - g.sourceEnemyPos.z);
      }
      if (blastDir.lengthSq() > 1e-6) blastDir.normalize();
      const impact = g.impactForce * falloff * (g.impactScale ?? 0.42);
      damagePlayer(g.damage * falloff, g.sourceEnemyPos, impact, blastDir, g.attack || null, 'blast');
      applyBlastLift(playerAsTarget, impact);
    }
  }
  if (!g.visualOnly && vsFfa.on) ffaSplash(g.impactPos, g.radius, g.damage, g.impactForce * (g.impactScale ?? 0.42), g.attack);      // 乱戦: ほかの AI にも（15n-vs-ffa.js）
}

function cleanupGrenade(g) {
  if (!g) return;
  if (g.mesh) disposeTracerMesh(g.mesh);
  if (g.marker && g.marker.group) {
    scene.remove(g.marker.group);
    if (g.marker.fillMat) g.marker.fillMat.dispose();
    if (g.marker.ringMat) g.marker.ringMat.dispose();
  }
}

function clearAllGrenades() {
  for (let i = activeGrenades.length - 1; i >= 0; i--) {
    if (activeGrenades[i].trail) disposeVaporTrail(activeGrenades[i].trail);
    cleanupGrenade(activeGrenades[i]);
  }
  activeGrenades.length = 0;
  clearAreaExplosions();
}

// ---- 弾道の当たり判定（射線判定・榴弾の飛行・射線の表示で共通）------------------------------------
// 線分 a→b が地面か建物に最初に当たる位置（0〜1）。当たらなければ null
// ignoreObs: 無視する障害物（カバー中の機体が接触している遮蔽物。その遮蔽物越しに撃てる）
function segmentFirstTerrainHitT(ax, ay, az, bx, by, bz, ignoreObs = null) {
  let hitT = null;
  const seg = Math.hypot(bx - ax, by - ay, bz - az);
  const steps = Math.max(1, Math.min(24, Math.ceil(seg / 0.8)));
  for (let k = 1; k <= steps; k++) {
    const u = k / steps;
    const sx = ax + (bx - ax) * u, sy = ay + (by - ay) * u, sz = az + (bz - az) * u;
    if (sy <= getGroundHeightAt(sx, sz) + 0.05) { hitT = u; break; }
  }
  for (let j = 0; j < obstacles.length; j++) {
    const obs = obstacles[j];
    if (obs === ignoreObs) continue;
    const th = segmentAABBEntryT(ax, ay, az, bx, by, bz,
      obs.x - obs.halfW, obs.hitMinY ?? obs.baseY - 2.0, obs.z - obs.halfD, obs.x + obs.halfW, obs.topY, obs.z + obs.halfD);
    if (th !== null && (hitT === null || th < hitT)) hitT = th;
  }
  return hitT;
}

// 榴弾の放物線（一定の高さ arcHeight。updateGrenades と同じ式）上の点
function getGrenadeArcPoint(start, end, arcHeight, t, out = new THREE.Vector3()) {
  return out.set(
    THREE.MathUtils.lerp(start.x, end.x, t),
    THREE.MathUtils.lerp(start.y, end.y, t) + 4.0 * arcHeight * t * (1.0 - t),
    THREE.MathUtils.lerp(start.z, end.z, t)
  );
}

// 榴弾の放物線の道筋を、地面・建物に当たるところまで求める。
//   返り値 { points, end, blocked }: blocked = 終点（狙った着弾点）に着く前に建物や天井に当たった
//   終点の近く（GRENADE_ARC_CLEAR_TOLERANCE 以内）で当たるのは、狙いどおりの着弾として扱う
const GRENADE_ARC_SEGMENTS = 32;
const GRENADE_ARC_CLEAR_TOLERANCE = 1.5;   // m
function traceGrenadeArc(start, end, arcHeight, ignoreObs = null) {
  const points = [start.clone()];
  let prev = start.clone();
  for (let i = 1; i <= GRENADE_ARC_SEGMENTS; i++) {
    const cur = getGrenadeArcPoint(start, end, arcHeight, i / GRENADE_ARC_SEGMENTS);
    const th = segmentFirstTerrainHitT(prev.x, prev.y, prev.z, cur.x, cur.y, cur.z, ignoreObs);
    if (th !== null) {
      const hit = prev.clone().lerp(cur, th);
      points.push(hit);
      return { points, end: hit, blocked: hit.distanceTo(end) > GRENADE_ARC_CLEAR_TOLERANCE };
    }
    points.push(cur);
    prev = cur;
  }
  return { points, end: end.clone(), blocked: false };
}

function spawnEnemyGrenade(enemy, targetPos) {
  const startPos = new THREE.Vector3(enemy.pos.x, enemy.pos.y + MESSIAH_CORE_Y + 0.45 * MESSIAH_SIZE, enemy.pos.z);
  const { x: gx, z: gz } = clampArenaXZ(targetPos.x, targetPos.z, 4);
  const gy = getGroundHeightAt(gx, gz);
  const impactPos = new THREE.Vector3(gx, gy, gz);

  const mesh = createGrenadeShellMesh(bmHex('red-500'));
  updateTracerMesh(mesh, startPos, impactPos.clone().sub(startPos).setY(0));
  scene.add(mesh);

  const marker = createGrenadeDangerMarker(gx, gz);
  const flightTime = ENEMY_GRENADE_SPEC.flightTime;
  const trail = createVaporTrail({
    maxPoints: 52,
    minRecordDist: 0.24,
    lifetime: 1.15,
    color: bmHex('orange-300'),
    opacity: 0.24,
    lineWidth: 1.3
  });
  appendVaporTrailPoint(trail, startPos, true);

  activeGrenades.push({
    isPlayerGrenade: false,
    sourceEnemyPos: enemy.pos.clone(),
    startPos,
    impactPos,
    radius: ENEMY_GRENADE_SPEC.blastRadius,
    arcHeight: ENEMY_GRENADE_SPEC.arcHeight,
    damage: ENEMY_GRENADE_SPEC.damage,
    impactForce: ENEMY_GRENADE_SPEC.impactForce,
    elapsed: 0,
    flightTime,
    mesh,
    marker,
    trail
  });

  playMechSound('shotGR', startPos.clone());
  showActionFeedback(tx('fb.enemy_grenade', { name: enemy.name, r: ENEMY_GRENADE_SPEC.blastRadius.toFixed(1) }), bmCss('red-500'));
}

// target: 敵（真下の地面に落とす）
function computePlayerGrenadeImpact(weapon, target) {
  const { x: tx0, z: tz0 } = clampArenaXZ(target.pos.x, target.pos.z, 4);
  return new THREE.Vector3(tx0, getGroundHeightAt(tx0, tz0), tz0);
}

// shooter: 投げる機体（省略時は自機）。自機以外（ライバル機・対人VS の相手）の榴弾は敵の榴弾として飛び、自機に当たる
// （以前は自機以外の GR は弾丸として撃たれ、放物線も爆発も無かった。00187）
function spawnPlayerGrenade(weapon, target, shooter = mech) {
  if (!target || !target.alive) return;
  if (!shooter.isLocal) return spawnMechHostileGrenade(weapon, target, shooter);
  const startPos = getArmMuzzleWorldPos('LEFT');
  const impactPos = computePlayerGrenadeImpact(weapon, target);
  const gx = impactPos.x;
  const gz = impactPos.z;

  const mesh = createGrenadeShellMesh(weapon.color);
  updateTracerMesh(mesh, startPos, new THREE.Vector3(gx - startPos.x, 0, gz - startPos.z));
  scene.add(mesh);

  const marker = createGrenadeDangerMarker(gx, gz, null);
  const flightTime = ENEMY_GRENADE_SPEC.flightTime;
  const trail = createVaporTrail({
    maxPoints: 52,
    minRecordDist: 0.24,
    lifetime: 1.15,
    color: bmHex('emerald-400'),
    opacity: 0.24,
    lineWidth: 1.3
  });
  const shown = getGrenadeShownOffset(mech, startPos);   // 迫撃砲（05m）: 見た目だけ砲口から出す
  if (shown) updateTracerMesh(mesh, startPos.clone().add(shown), null);
  appendVaporTrailPoint(trail, shown ? mesh.position : startPos, true);

  if (isCoverActive(mech)) mech.coverPopTimer = MECH_PARAMS.COVER_POP_TIME;   // カバー中は撃つ瞬間だけ立ち上がる
  // 対人VS: 投げた瞬間の出発点と着弾点を相手の端末へ送る（相手の端末はこれで同じ榴弾を投げ、着弾の時刻を合わせる）
  if (typeof netSendGrenade === 'function') netSendGrenade(weapon, startPos, impactPos);
  activeGrenades.push({
    isPlayerGrenade: true,
    ignoreObs: getCoverIgnoreObstacle(mech),   // カバー中は接触している遮蔽物を越えて飛ぶ
    targetEnemy: target,
    sourceEnemyPos: mech.pos.clone(),
    startPos,
    impactPos,
    radius: ENEMY_GRENADE_SPEC.blastRadius,
    arcHeight: ENEMY_GRENADE_SPEC.arcHeight,
    damage: weapon.totalDamage,
    impactForce: weapon.impactForce || ENEMY_GRENADE_SPEC.impactForce,
    elapsed: 0,
    flightTime,
    mesh,
    marker,
    trail,
    shown
  });
  noteMortarShot(mech);

  playMechSound('shotGR', mech);
  showActionFeedback(tx('fb.grenade_throw', { r: ENEMY_GRENADE_SPEC.blastRadius.toFixed(1) }), weapon.cssColor);
}

// 自機以外の機体（ライバル機・対人VS の相手）の GR: 敵の榴弾と同じく自機を狙って飛び、爆発で自機にダメージ（detonateGrenade）。
// 数値は武器（GR）の値。衝撃の倍率は自機の榴弾と同じ 0.25
// replay: 対人VS で相手の端末が投げた榴弾を撃ち直すとき { start, impact, lead }（出発点・着弾点は相手の端末の値、lead 秒だけ先に進める）
function spawnMechHostileGrenade(weapon, target, shooter, replay = null) {
  const startPos = replay ? replay.start.clone() : getArmMuzzleWorldPos('LEFT', shooter);
  let impactPos;
  if (replay) impactPos = replay.impact.clone();
  else { const c = clampArenaXZ(target.pos.x, target.pos.z, 4); impactPos = new THREE.Vector3(c.x, getGroundHeightAt(c.x, c.z), c.z); }
  const gx = impactPos.x, gz = impactPos.z;
  const mesh = createGrenadeShellMesh(weapon.color);
  updateTracerMesh(mesh, startPos, new THREE.Vector3(gx - startPos.x, 0, gz - startPos.z));
  scene.add(mesh);
  const marker = createGrenadeDangerMarker(gx, gz);
  const trail = createVaporTrail({ maxPoints: 52, minRecordDist: 0.24, lifetime: 1.15, color: bmHex('orange-300'), opacity: 0.24, lineWidth: 1.3 });
  const shown = getGrenadeShownOffset(shooter, startPos);   // 迫撃砲（05m）: 見た目だけ砲口から出す
  if (shown) updateTracerMesh(mesh, startPos.clone().add(shown), null);
  appendVaporTrailPoint(trail, shown ? mesh.position : startPos, true);
  if (isCoverActive(shooter)) shooter.coverPopTimer = MECH_PARAMS.COVER_POP_TIME;
  activeGrenades.push({
    isPlayerGrenade: false,
    ignoreObs: getCoverIgnoreObstacle(shooter),
    sourceEnemyPos: shooter.pos.clone(),
    startPos,
    impactPos,
    radius: ENEMY_GRENADE_SPEC.blastRadius,
    arcHeight: ENEMY_GRENADE_SPEC.arcHeight,
    damage: weapon.totalDamage,
    impactForce: weapon.impactForce || ENEMY_GRENADE_SPEC.impactForce,
    impactScale: 0.25,
    attack: { mech: shooter, weapon: weapon.code },
    elapsed: replay ? Math.max(0, replay.lead || 0) : 0,
    visualOnly: Boolean(replay && replay.visual),
    flightTime: ENEMY_GRENADE_SPEC.flightTime,
    mesh,
    marker,
    trail,
    shown
  });
  noteMortarShot(shooter);
  playMechSound('shotGR', startPos.clone());
}

function updateGrenades(dt) {
  updateAreaExplosions(dt);
  for (let i = activeGrenades.length - 1; i >= 0; i--) {
    const g = activeGrenades[i];
    g.elapsed += dt;
    const t = THREE.MathUtils.clamp(g.elapsed / g.flightTime, 0, 1);
    const timeRemaining = Math.max(0, g.flightTime - g.elapsed);

    const px = THREE.MathUtils.lerp(g.startPos.x, g.impactPos.x, t);
    const pz = THREE.MathUtils.lerp(g.startPos.z, g.impactPos.z, t);
    const baseY = THREE.MathUtils.lerp(g.startPos.y, g.impactPos.y, t);
    const py = baseY + 4.0 * g.arcHeight * t * (1.0 - t);
    // 飛んでいる途中で建物・天井・地面に当たったら、そこで爆発する（以前は建物をすり抜けていた）。
    // 狙った着弾点の近くで当たるのは、ふつうの着弾として扱う
    if (!g.lastPos) g.lastPos = g.startPos.clone();
    if (g.elapsed < g.flightTime) {
      const th = segmentFirstTerrainHitT(g.lastPos.x, g.lastPos.y, g.lastPos.z, px, py, pz, g.ignoreObs || null);
      if (th !== null) {
        const hit = g.lastPos.clone().lerp(new THREE.Vector3(px, py, pz), th);
        if (hit.distanceTo(g.impactPos) > GRENADE_ARC_CLEAR_TOLERANCE) {
          g.impactPos.copy(hit);
          g.hitObstacle = true;
        }
        g.elapsed = g.flightTime;
      }
    }
    // 弾体は飛ぶ向き（前の位置から今の位置へ）に向ける
    _grenadeDirTmp.set(px - g.lastPos.x, py - g.lastPos.y, pz - g.lastPos.z);
    g.lastPos.set(px, py, pz);
    updateTracerMesh(g.mesh, g.hitObstacle ? g.impactPos : g.lastPos, g.hitObstacle ? null : _grenadeDirTmp);
    if (g.shown && !g.hitObstacle) g.mesh.position.addScaledVector(g.shown, 1 - t);
    if (g.trail) {
      appendVaporTrailPoint(g.trail, g.mesh.position, true);
    }

    if (g.marker) {
      if (timeRemaining <= ENEMY_GRENADE_SPEC.flashLeadTime) {
        const urgentRatio = 1.0 - timeRemaining / ENEMY_GRENADE_SPEC.flashLeadTime;
        const blinkFreq = 12.0 + urgentRatio * 14.0;
        const smoothWave = 0.5 + 0.5 * Math.sin(g.elapsed * Math.PI * 2.0 * blinkFreq - Math.PI * 0.5);
        g.marker.fillMat.opacity = 0.03 + smoothWave * 0.16;
        g.marker.ringMat.opacity = 0.14 + smoothWave * 0.42;
        const pulseScale = 0.985 + smoothWave * 0.025;
        g.marker.group.scale.set(pulseScale, 1.0, pulseScale);
      } else {
        const gentlePulse = 0.07 + 0.02 * Math.sin(g.elapsed * 5.0);
        g.marker.fillMat.opacity = gentlePulse;
        g.marker.ringMat.opacity = 0.32 + 0.06 * Math.sin(g.elapsed * 5.0);
        g.marker.group.scale.set(1.0, 1.0, 1.0);
      }
    }

    if (g.elapsed >= g.flightTime) {
      if (g.isPlayerGrenade) {
        spawnAreaExplosion(g.impactPos.clone().add(new THREE.Vector3(0, 0.6, 0)), g.radius, { accentHex: bmHex('emerald-400') });
        for (let j = 0; j < enemies.length; j++) {
          const e = enemies[j];
          if (!e.alive) continue;
          const distToE = Math.hypot(e.pos.x - g.impactPos.x, e.pos.z - g.impactPos.z);
          if (distToE <= g.radius) {
            const falloff = 1.0 - 0.45 * THREE.MathUtils.clamp(distToE / g.radius, 0, 1);
            const dir = new THREE.Vector3(e.pos.x - g.impactPos.x, 0, e.pos.z - g.impactPos.z);
            if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
            else dir.normalize();
            netHitScope = true;      // 自分の榴弾（3 台以上の対戦では当たりを持ち主へ送る）
            damageEnemy(e, g.damage * falloff, getEnemyCoreCenter(e), bmHex('emerald-400'), g.impactForce * falloff * 0.25, dir, 'blast');
            netHitScope = false;
            applyBlastLift(e, g.impactForce * falloff * 0.25);
          }
        }
      } else {
        detonateGrenade(g);
      }
      if (g.trail) releaseVaporTrail(g.trail);
      cleanupGrenade(g);
      activeGrenades.splice(i, 1);
    }
  }
}

const ENEMY_CONFIGS_BY_AREA = {
  TEST_ARENA: [
    { name: 'UNIT-01 ASSAULT', x: -12, z: -20, patrolR: 10, hp: 900, fireRate: 2.3, style: 'VANGUARD', palette: { main: bmHex('red-600'), sub: bmHex('slate-700'), accent: bmHex('red-900'), visor: bmHex('yellow-200') } },
    { name: 'UNIT-02 STRIKER', x: 14, z: -32, patrolR: 13, hp: 1050, fireRate: 2.7, style: 'IRONCLAD', palette: { main: bmHex('red-800'), sub: bmHex('slate-800'), accent: bmHex('red-950'), visor: bmHex('orange-500') } },
    { name: 'UNIT-03 SNIPER', x: 0, z: -56, patrolR: 15, hp: 850, fireRate: 3.3, style: 'VANGUARD', palette: { main: bmHex('red-700'), sub: bmHex('slate-800'), accent: bmHex('orange-900'), visor: bmHex('sky-400') } }
  ],
  VOXEL_CITY: [
    { name: 'CITY-01 VANGUARD', x: -6,   z: -24,  patrolR: 12, hp: 920,  fireRate: 2.3, style: 'VANGUARD', palette: { main: bmHex('red-600'), sub: bmHex('slate-700'), accent: bmHex('red-900'), visor: bmHex('yellow-200') } },
    { name: 'CITY-02 BRAWLER',  x: 10,   z: -42,  patrolR: 12, hp: 1100, fireRate: 2.5, style: 'IRONCLAD', palette: { main: bmHex('red-800'), sub: bmHex('slate-800'), accent: bmHex('red-950'), visor: bmHex('orange-500') } },
    { name: 'CITY-03 FLANKER',  x: -82,  z: 10,   patrolR: 14, hp: 960,  fireRate: 2.6, style: 'VANGUARD', palette: { main: bmHex('orange-700'), sub: bmHex('slate-800'), accent: bmHex('orange-900'), visor: bmHex('sky-400') } },
    { name: 'CITY-04 HEAVY',    x: 84,   z: -10,  patrolR: 14, hp: 1250, fireRate: 2.8, style: 'IRONCLAD', palette: { main: bmHex('red-900'), sub: bmHex('stone-800'), accent: bmHex('red-950'), visor: bmHex('yellow-200') } },
    { name: 'CITY-05 LONGBOW',  x: 0,    z: -124, patrolR: 18, hp: 880,  fireRate: 3.1, style: 'VANGUARD', palette: { main: bmHex('red-700'), sub: bmHex('slate-800'), accent: bmHex('orange-900'), visor: bmHex('sky-400') } },
    { name: 'CITY-06 OVERWATCH', x: -108, z: -102, patrolR: 16, hp: 940,  fireRate: 3.0, style: 'IRONCLAD', palette: { main: bmHex('orange-800'), sub: bmHex('slate-800'), accent: bmHex('orange-950'), visor: bmHex('amber-500') } }
  ],
  // 東京: 道路の上だけに置く（02e-arena-tokyo.js の配置）
  TOKYO_CITY: [
    { name: 'TOKYO-01 VANGUARD', x: 0, z: 40, patrolR: 8,  hp: 920,  fireRate: 2.3, style: 'VANGUARD', palette: { main: bmHex('red-600'), sub: bmHex('slate-700'), accent: bmHex('red-900'), visor: bmHex('yellow-200') } },
    { name: 'TOKYO-02 BRAWLER',  x: 0, z: -70, patrolR: 12, hp: 1100, fireRate: 2.5, style: 'IRONCLAD', palette: { main: bmHex('red-800'), sub: bmHex('slate-800'), accent: bmHex('red-950'), visor: bmHex('orange-500') } },
    { name: 'TOKYO-03 FLANKER',  x: -87.5, z: 14, patrolR: 4,  hp: 960,  fireRate: 2.6, style: 'VANGUARD', palette: { main: bmHex('orange-700'), sub: bmHex('slate-800'), accent: bmHex('orange-900'), visor: bmHex('sky-400') } },
    { name: 'TOKYO-04 HEAVY',    x: 87.5, z: -70, patrolR: 9,  hp: 1250, fireRate: 2.8, style: 'IRONCLAD', palette: { main: bmHex('red-900'), sub: bmHex('stone-800'), accent: bmHex('red-950'), visor: bmHex('yellow-200') } },
    { name: 'TOKYO-05 LONGBOW',  x: 0, z: -120, patrolR: 8, hp: 880,  fireRate: 3.1, style: 'VANGUARD', palette: { main: bmHex('red-700'), sub: bmHex('slate-800'), accent: bmHex('orange-900'), visor: bmHex('sky-400') } },
    { name: 'TOKYO-06 OVERWATCH', x: 87.5, z: 90, patrolR: 9,  hp: 940,  fireRate: 3.0, style: 'IRONCLAD', palette: { main: bmHex('orange-800'), sub: bmHex('slate-800'), accent: bmHex('orange-950'), visor: bmHex('amber-500') } }
  ],
  // 川崎: 道路と開けた舗装の上に置く（02g-arena-kawasaki.js の配置）
  KAWASAKI: [
    { name: 'KAWASAKI-01 VANGUARD', x: 0, z: 30, patrolR: 8,  hp: 920,  fireRate: 2.3, style: 'VANGUARD', palette: { main: bmHex('red-600'), sub: bmHex('slate-700'), accent: bmHex('red-900'), visor: bmHex('yellow-200') } },
    { name: 'KAWASAKI-02 BRAWLER',  x: 0, z: -118, patrolR: 10, hp: 1100, fireRate: 2.5, style: 'IRONCLAD', palette: { main: bmHex('red-800'), sub: bmHex('slate-800'), accent: bmHex('red-950'), visor: bmHex('orange-500') } },
    { name: 'KAWASAKI-03 FLANKER',  x: -130, z: 62, patrolR: 4,  hp: 960,  fireRate: 2.6, style: 'VANGUARD', palette: { main: bmHex('orange-700'), sub: bmHex('slate-800'), accent: bmHex('orange-900'), visor: bmHex('sky-400') } },
    { name: 'KAWASAKI-04 HEAVY',    x: 126, z: -118, patrolR: 5,  hp: 1250, fireRate: 2.8, style: 'IRONCLAD', palette: { main: bmHex('red-900'), sub: bmHex('stone-800'), accent: bmHex('red-950'), visor: bmHex('yellow-200') } },
    { name: 'KAWASAKI-05 LONGBOW',  x: -20, z: 138, patrolR: 4, hp: 880,  fireRate: 3.1, style: 'VANGUARD', palette: { main: bmHex('red-700'), sub: bmHex('slate-800'), accent: bmHex('orange-900'), visor: bmHex('sky-400') } },
    { name: 'KAWASAKI-06 OVERWATCH', x: 76, z: 62, patrolR: 5,  hp: 940,  fireRate: 3.0, style: 'IRONCLAD', palette: { main: bmHex('orange-800'), sub: bmHex('slate-800'), accent: bmHex('orange-950'), visor: bmHex('amber-500') } }
  ]
};

// 地上の敵メカ1機を作る（cfg は ENEMY_CONFIGS_BY_AREA の形。射撃の練習の標的 16f-fire-lesson.js も使う）
function createGroundEnemyUnit(cfg, idx) {
  const rig = buildMessiahRig(cfg.palette, cfg.style);
  const spawnY = getFootprintGroundHeightAt(cfg.x, cfg.z, 0.95 * MESSIAH_SIZE) + 0.03;
  const enemy = {
    kind: 'MECH',
    id: idx + 1,
    name: cfg.name,
    homeX: cfg.x,
    homeZ: cfg.z,
    patrolR: cfg.patrolR,
    phase: idx * 2.1,
    pos: new THREE.Vector3(cfg.x, spawnY, cfg.z),
    vel: new THREE.Vector3(),
    yaw: 0,
    hp: cfg.hp,
    maxHp: cfg.hp,
    alive: true,
    respawnTimer: 0,
    hitRadius: ENEMY_HIT_RADIUS,
    wreckTimer: 0,
    wreckRadius: 0,
    wreckSparkTimer: 0,
    falling: false,
    blown: false,
    dropVy: 0,
    fireCooldown: 1.5 + idx * 0.7,
    fireRate: cfg.fireRate,
    grenadeReloadTimer: 2.2 + idx * 1.1,
    hitFlash: 0,
    prevVelX: 0,
    prevVelZ: 0,
    frictionSparkAcc: 0,
    frictionDustAcc: 0,
    rig,
    trailSet: createFighterMechTrailSet(false)
  };
  rig.root.position.copy(enemy.pos);
  return enemy;
}

function spawnEnemies() {
  for (const e of enemies) {
    if (e.trailSet) {
      for (const tr of getTrailSetList(e.trailSet)) {
        releaseVaporTrail(tr);
      }
    }
    scene.remove(e.rig.root);
    if (e.kind === 'RIVAL') detachRivalMech(e);
  }
  enemies.length = 0;
  if (controlTest.active) { spawnDummyTargets(); return; }   // 操作テスト（16h-control-test.js）は壊れないダミーだけ

  // 1VS1 はライバル機だけ。それ以外は、地上の敵メカ＋空中ドローン（＋オプションで呼んだライバル機）
  if (gameModeState.mode === 'DUEL') {
    if (netMatch.active || netParty.on) { enemies.push(createRivalUnit()); return; }
    for (let k = 1; k <= vsAiCount; k++) enemies.push(createVsAiUnit(k, vsAiCount));      // 対AI戦: AI は 1〜5 機（15n-vs-ffa.js）
    return;
  }
  // テストモードの「ライバル機のみ」: 地上の敵メカ・ドローンは出さない（設定の「ライバル機」を OFF にすると敵なし）
  if (gameModeState.mode === 'TEST' && testRivalOnly) {
    if (rivalSummoned) enemies.push(createRivalUnit());
    return;
  }
  const configs = ENEMY_CONFIGS_BY_AREA[currentAreaKey] || ENEMY_CONFIGS_BY_AREA.TEST_ARENA;
  configs.forEach((cfg, idx) => enemies.push(createGroundEnemyUnit(cfg, idx)));
  const droneConfigs = DRONE_CONFIGS_BY_AREA[currentAreaKey] || DRONE_CONFIGS_BY_AREA.TEST_ARENA;
  droneConfigs.forEach((cfg, idx) => enemies.push(createDroneUnit(cfg, configs.length + idx + 1)));
  if (rivalSummoned) enemies.push(createRivalUnit());
}
// 敵の初期配置は、ドローン・ライバル機の定義のあと（11e-rival.js の最後）で行う

// ---- 弾の重力 -----------------------------------------------------------------------
// 全ての弾は重力で落ちる。発射地点から「最大ロック可能距離」（自機・ライバル機は武器の最大射程、敵は交戦距離）までは
// 重力が BULLET_GRAVITY_IN_LOCK_RANGE 倍に緩和されて落ちにくく、それより先は BULLET_GRAVITY のまま落ちていく。
// 撃つ側は、緩和された重力で落ちる分だけ少し上を狙う（compensateBulletDrop）ので、ロック可能距離の中なら狙った所に届く。
// ロック可能距離より遠くへ飛んだ弾は、途中から本来の重力で落ちていく。
const BULLET_GRAVITY = 9.8;                  // m/秒²
const BULLET_GRAVITY_IN_LOCK_RANGE = 0.1;    // ロック可能距離の中での倍率
function getBulletGravityAt(distFromOrigin, lockRange) {
  return distFromOrigin <= lockRange ? BULLET_GRAVITY * BULLET_GRAVITY_IN_LOCK_RANGE : BULLET_GRAVITY;
}
// aimPos を、緩和された重力で落ちる分だけ持ち上げる（aimPos を書き換えて返す）
function compensateBulletDrop(muzzle, aimPos, speed) {
  if (!(speed > 0)) return aimPos;
  const t = muzzle.distanceTo(aimPos) / speed;
  aimPos.y += 0.5 * BULLET_GRAVITY * BULLET_GRAVITY_IN_LOCK_RANGE * t * t;
  return aimPos;
}

const ATR_BLAST_RADIUS = 7.0;               // ATR 重ライフル弾の爆発半径（着弾地点の範囲ダメージ）

const projectiles = [];
const _grenadeDirTmp = new THREE.Vector3();

// 対人VS で遅れて届いた相手の弾を、届くまでの時間（lead 秒）だけ先に進める（見た目と当たりの時刻を相手の端末に合わせる）。
// 途中の当たりは調べない（lead は 0.1 秒以下なので、進む距離は弾速 × 0.1 秒まで）
function advanceProjectileForLead(p, lead) {
  if (!p || !(lead > 0)) return;
  p.pos.addScaledVector(p.vel, lead);
  p.life -= lead;
  updateTracerMesh(p.mesh, getShownProjectilePos(p), p.vel);
}

// lockRange: 最大ロック可能距離（m）。発射地点からこの距離までは重力が緩和される
// ignoreObs: この弾が無視する障害物（カバー中の機体が撃った弾は、接触している遮蔽物を通り抜ける）
function spawnProjectile(startPos, dir, speed, damage, colorHex, isPlayer, sourcePos = null, impactForce = 0, lockRange = 0, ignoreObs = null) {
  // 自機・ライバル機の弾は isPlayer が「自分の弾か」なので、太さは撃った側ではなく色（武器）で決める
  const isMechWeapon = Object.keys(WEAPONS).some((k) => WEAPONS[k].color === colorHex);
  let radius = isMechWeapon ? TRACER_RADIUS_PLAYER : TRACER_RADIUS_ENEMY;
  if (WEAPONS.ATR && colorHex === WEAPONS.ATR.color) radius *= TRACER_RADIUS_HEAVY;
  if (WEAPONS.SG && colorHex === WEAPONS.SG.color) radius *= TRACER_RADIUS_PELLET;
  const mesh = createTracerMesh(colorHex, radius, getTracerLength(speed), isMechWeapon ? TRACER_CORE_WHITEN : TRACER_CORE_WHITEN_ENEMY);
  updateTracerMesh(mesh, startPos, dir);
  scene.add(mesh);
  const trailColor = new THREE.Color(isPlayer ? colorHex : bmHex('red-300')).lerp(new THREE.Color(bmHex('white')), BULLET_TRAIL_WHITEN);   // 敵（ライバル機を含む）の弾の尾は赤
  const trail = createVaporTrail({
    maxPoints: isPlayer ? 16 : 16,
    minRecordDist: isPlayer ? 0.55 : 0.42,
    lifetime: isPlayer ? 0.22 : 0.30,
    color: trailColor.getHex(),
    opacity: isPlayer ? BULLET_TRAIL_OPACITY : BULLET_TRAIL_OPACITY_ENEMY,
    lineWidth: isPlayer ? 1.1 : 1.2,
    additive: true
  });
  appendVaporTrailPoint(trail, startPos, true);
  projectiles.push({
    mesh,
    pos: startPos.clone(),
    origin: startPos.clone(),
    lockRange,
    ignoreObs,
    vel: dir.clone().multiplyScalar(speed),
    damage,
    impactForce,
    colorHex,
    isPlayer,
    // ATR 重ライフル弾は着弾で爆発する（自機の弾は敵に、自機以外＝ライバル機・対人VS の相手の弾は自機に範囲ダメージ）。
    // 以前は自機の弾だけで、相手の ATR は爆発もしなかった（00187）
    isHeavyBlast: Boolean(colorHex === WEAPONS.ATR.color),
    blastRadius: (colorHex === WEAPONS.ATR.color) ? ATR_BLAST_RADIUS : 0.0,
    sourcePos: sourcePos ? sourcePos.clone() : startPos.clone(),
    life: 2.6,
    trail
  });
}

function segmentPointClosest(ax, ay, az, bx, by, bz, px, py, pz) {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const dx = ax + abx * t - px;
  const dy = ay + aby * t - py;
  const dz = az + abz * t - pz;
  return { t, distSq: dx * dx + dy * dy + dz * dz };
}

function clearAllProjectiles() {
  for (const p of projectiles) {
    if (p.trail) disposeVaporTrail(p.trail);
    disposeTracerMesh(p.mesh);
  }
  projectiles.length = 0;
}
