// ============================================================================
// 11-combat.js
// 敵・手榴弾・ダメージ・弾丸
// 主な定義: enemies, activeGrenades, grenadeMeshGeo, grenadeMat, dangerZoneRingGeo, dangerZoneFillGeo, blastShockwaveGeo, blastCoreGeo, blastEffects, createGrenadeDangerMarker, applyImpactImpulseToEnemy, applyImpactImpulseToPlayer, finish120Mode, damageEnemy, … (+17)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const enemies = [];
const activeGrenades = [];
const grenadeMeshGeo = new THREE.SphereGeometry(0.32, 10, 10);
const grenadeMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
const dangerZoneRingGeo = new THREE.RingGeometry(7.9, 8.4, 56);
const dangerZoneFillGeo = new THREE.CircleGeometry(7.9, 56);
const blastShockwaveGeo = new THREE.RingGeometry(1.0, 1.25, 56);
const blastCoreGeo = new THREE.SphereGeometry(1.0, 16, 16);
const blastEffects = [];

function createGrenadeDangerMarker(centerX, centerZ) {
  const group = new THREE.Group();
  const groundY = getGroundHeightAt(centerX, centerZ) + 0.09;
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

function applyImpactImpulseToEnemy(enemy, impactForce, impulseDir) {
  if (!enemy || !enemy.alive || !impactForce || impactForce <= 0) return;
  const dir = impulseDir && impulseDir.lengthSq() > 1e-6
    ? impulseDir.clone().normalize()
    : new THREE.Vector3(0, 0, -1);
  const maxKnockSpeed = 28.0;
  enemy.vel.x = THREE.MathUtils.clamp(enemy.vel.x + dir.x * impactForce, -maxKnockSpeed, maxKnockSpeed);
  enemy.vel.z = THREE.MathUtils.clamp(enemy.vel.z + dir.z * impactForce, -maxKnockSpeed, maxKnockSpeed);
}

function applyImpactImpulseToPlayer(impactForce, impulseDir) {
  if (mech.isDestroyed || !impactForce || impactForce <= 0) return;
  const dir = impulseDir && impulseDir.lengthSq() > 1e-6
    ? impulseDir.clone().normalize()
    : new THREE.Vector3(0, 0, 1);
  const coverDamp = mech.state === 'COVER' ? 0.35 : 1.0;
  const maxPlayerKnock = 26.0;
  mech.vel.x = THREE.MathUtils.clamp(mech.vel.x + dir.x * impactForce * coverDamp, -maxPlayerKnock, maxPlayerKnock);
  mech.vel.z = THREE.MathUtils.clamp(mech.vel.z + dir.z * impactForce * coverDamp, -maxPlayerKnock, maxPlayerKnock);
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
  clearAllProjectiles();
  clearAllGrenades();
  clearAutoRoute();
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

function damageEnemy(enemy, dmg, hitPos, colorHex = bmHex('sky-400'), impactForce = 0, impulseDir = null) {
  if (!enemy || !enemy.alive) return;
  if (gameModeState.screen !== 'PLAYING') return;
  applyImpactImpulseToEnemy(enemy, impactForce, impulseDir);
  enemy.hp = Math.max(0, enemy.hp - dmg);
  enemy.hitFlash = 0.14;
  MechAudio.playHit();
  spawnParticles(hitPos || getEnemyCoreCenter(enemy), new THREE.Vector3(0, 2.5, 0), colorHex, 7, 6);
  addWorldLabel(hitPos || getEnemyCoreCenter(enemy), `-${Math.round(dmg)}`, bmCss('amber-400'), dmg >= 280 ? 1.25 : 1.0);

  if (enemy.hp <= 0) {
    enemy.alive = false;
    enemy.respawnTimer = 6.5;
    enemy.rig.root.visible = false;
    if (gameModeState.mode === 'MODE_120' && gameModeState.screen === 'PLAYING') {
      gameModeState.kills += 1;
      syncMode120TimerHUD();
    }
    showGuerrillaKillComms();
    MechAudio.playExplosion();
    spawnParticles(getEnemyCoreCenter(enemy), new THREE.Vector3(0, 5.0, 0), bmHex('orange-500'), 26, 13);
    addWorldLabel(getEnemyCoreCenter(enemy), 'DESTROYED!', bmCss('orange-500'), 1.45);
    if (lockSystem.lockedTarget === enemy) {
      clearLockPreservingView(tx('fb.enemy_down', { name: enemy.name }), false);
    }
  }
}

function damagePlayer(dmg, sourceWorldPos, impactForce = 0, impulseDir = null) {
  if (mech.isDestroyed || gameModeState.screen !== 'PLAYING') return;
  applyImpactImpulseToPlayer(impactForce, impulseDir);
  const prevRatio = mech.hp / mech.maxHp;
  const dmgScale = mech.state === 'COVER' ? 0.45 : 1.0;
  const actual = dmg * dmgScale;
  mech.hp = Math.max(0, mech.hp - actual);
  triggerArmorDamageEffect(prevRatio);
  MechAudio.playPlayerDamage((mech.hp / mech.maxHp) < 0.30);
  hitIndicators.push({
    sourcePos: sourceWorldPos ? sourceWorldPos.clone() : mech.pos.clone(),
    life: 0.75,
    maxLife: 0.75
  });

  if (mech.hp <= 0) {
    mech.isDestroyed = true;
    mech.respawnTimer = 2.6;
    destroyFlashTimer = DESTROY_FLASH_DURATION;
    playerRig.root.visible = false;
    MechAudio.playExplosion();
    clearAutoRoute();
    clearLockPreservingView(tx('fb.armor_critical'), false);
    spawnParticles(mech.pos.clone().add(new THREE.Vector3(0, TORSO_CORE_Y, 0)), new THREE.Vector3(0, 6, 0), bmHex('red-500'), 32, 14);

    if (gameModeState.mode === 'MODE_120' && gameModeState.screen === 'PLAYING') {
      gameModeState.deaths += 1;
      gameModeState.timerRemaining = Math.max(0, gameModeState.timerRemaining - MODE_120_DEATH_PENALTY);
      gameModeState.penaltyFlashTimer = 0.65;
      gameModeState.penaltyNoticeTimer = PENALTY_NOTICE_DURATION;
      gameModeState.lastPenaltySec = MODE_120_DEATH_PENALTY;
      syncMode120TimerHUD();
      addWorldLabel(
        mech.pos.clone().add(new THREE.Vector3(0, 1.8, 0)),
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
}

function spawnGrenadeBlastEffect(impactPos, maxRadius) {
  const group = new THREE.Group();
  group.position.set(impactPos.x, impactPos.y + 0.14, impactPos.z);

  const shockMat = new THREE.MeshBasicMaterial({
    color: 0xff5a2a,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthWrite: false
  });
  const shockMesh = new THREE.Mesh(blastShockwaveGeo, shockMat);
  shockMesh.rotation.x = -Math.PI / 2;
  group.add(shockMesh);

  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0xffb703,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.78,
    depthWrite: false
  });
  const innerRingMesh = new THREE.Mesh(blastShockwaveGeo, innerRingMat);
  innerRingMesh.rotation.x = -Math.PI / 2;
  innerRingMesh.position.y = 0.02;
  group.add(innerRingMesh);

  const flashMat = new THREE.MeshBasicMaterial({
    color: bmHex('orange-100'),
    transparent: true,
    opacity: 0.85,
    depthWrite: false
  });
  const flashMesh = new THREE.Mesh(blastCoreGeo, flashMat);
  flashMesh.position.y = 1.0;
  group.add(flashMesh);

  scene.add(group);
  blastEffects.push({
    group,
    shockMesh,
    shockMat,
    innerRingMesh,
    innerRingMat,
    flashMesh,
    flashMat,
    maxRadius,
    life: 0.52,
    maxLife: 0.52
  });
}

function detonateGrenade(g) {
  const blastCenter = g.impactPos.clone().add(new THREE.Vector3(0, 0.4, 0));
  MechAudio.playExplosion();
  spawnParticles(blastCenter, new THREE.Vector3(0, 8.5, 0), 0xff3b30, 38, 16);
  spawnParticles(blastCenter, new THREE.Vector3(0, 6.0, 0), bmHex('amber-400'), 22, 13);
  spawnParticles(blastCenter, new THREE.Vector3(0, 3.5, 0), bmHex('orange-500'), 18, 10);
  spawnGrenadeBlastEffect(g.impactPos, g.radius);

  if (!mech.isDestroyed && gameModeState.screen === 'PLAYING') {
    const distToMech = Math.hypot(mech.pos.x - g.impactPos.x, mech.pos.z - g.impactPos.z);
    if (distToMech <= g.radius) {
      const falloff = 1.0 - 0.45 * THREE.MathUtils.clamp(distToMech / g.radius, 0, 1);
      const blastDir = new THREE.Vector3(mech.pos.x - g.impactPos.x, 0, mech.pos.z - g.impactPos.z);
      if (blastDir.lengthSq() < 1e-6) {
        blastDir.set(g.impactPos.x - g.sourceEnemyPos.x, 0, g.impactPos.z - g.sourceEnemyPos.z);
      }
      if (blastDir.lengthSq() > 1e-6) blastDir.normalize();
      const wasGrounded = mech.isGrounded;
      damagePlayer(g.damage * falloff, g.sourceEnemyPos, g.impactForce * falloff * 0.42, blastDir);
      if (wasGrounded && !mech.isDestroyed) {
        const upImpulse = THREE.MathUtils.clamp(4.2 + falloff * 3.4, 4.2, 7.6) * (mech.state === 'COVER' ? 0.65 : 1.0);
        mech.vel.y = Math.max(mech.vel.y, upImpulse);
        mech.isGrounded = false;
        mech.airBrakeActive = false;
        mech.airBrakeTimer = 0;
        mech.airBrakeRamp = 0;
        if (mech.state === 'AUTO_MOVE' || mech.routeWaypoints.length > 0) {
          clearAutoRoute();
        }
        kickSpringCamera(0, upImpulse * 0.35, 0);
      }
    }
  }
}

function cleanupGrenade(g) {
  if (!g) return;
  if (g.mesh) scene.remove(g.mesh);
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
  for (let i = blastEffects.length - 1; i >= 0; i--) {
    const fx = blastEffects[i];
    scene.remove(fx.group);
    fx.shockMat.dispose();
    fx.innerRingMat.dispose();
    fx.flashMat.dispose();
  }
  blastEffects.length = 0;
}

function spawnEnemyGrenade(enemy, targetPos) {
  const startPos = new THREE.Vector3(enemy.pos.x, enemy.pos.y + TORSO_CORE_Y + 0.45, enemy.pos.z);
  const gx = THREE.MathUtils.clamp(targetPos.x, -ARENA_HALF + 4, ARENA_HALF - 4);
  const gz = THREE.MathUtils.clamp(targetPos.z, -ARENA_HALF + 4, ARENA_HALF - 4);
  const gy = getGroundHeightAt(gx, gz);
  const impactPos = new THREE.Vector3(gx, gy, gz);

  const mesh = new THREE.Mesh(grenadeMeshGeo, grenadeMat);
  mesh.position.copy(startPos);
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

  MechAudio.playBoost(true);
  showActionFeedback(tx('fb.enemy_grenade', { name: enemy.name, r: ENEMY_GRENADE_SPEC.blastRadius.toFixed(1) }), bmCss('red-500'));
}

function spawnPlayerGrenade(weapon, target) {
  if (!target || !target.alive) return;
  const startPos = getArmMuzzleWorldPos('LEFT');
  const gx = THREE.MathUtils.clamp(target.pos.x, -ARENA_HALF + 4, ARENA_HALF - 4);
  const gz = THREE.MathUtils.clamp(target.pos.z, -ARENA_HALF + 4, ARENA_HALF - 4);
  const gy = getGroundHeightAt(gx, gz);
  const impactPos = new THREE.Vector3(gx, gy, gz);

  const mesh = new THREE.Mesh(grenadeMeshGeo, grenadeMat);
  mesh.position.copy(startPos);
  scene.add(mesh);

  const marker = createGrenadeDangerMarker(gx, gz);
  const flightTime = ENEMY_GRENADE_SPEC.flightTime;
  const trail = createVaporTrail({
    maxPoints: 52,
    minRecordDist: 0.24,
    lifetime: 1.15,
    color: bmHex('emerald-400'),
    opacity: 0.24,
    lineWidth: 1.3
  });
  appendVaporTrailPoint(trail, startPos, true);

  activeGrenades.push({
    isPlayerGrenade: true,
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
    trail
  });

  MechAudio.playShot('GR');
  showActionFeedback(tx('fb.grenade_throw', { r: ENEMY_GRENADE_SPEC.blastRadius.toFixed(1) }), weapon.cssColor);
}

function updateGrenadeBlastEffects(dt) {
  for (let i = blastEffects.length - 1; i >= 0; i--) {
    const fx = blastEffects[i];
    fx.life -= dt;
    if (fx.life <= 0) {
      scene.remove(fx.group);
      fx.shockMat.dispose();
      fx.innerRingMat.dispose();
      fx.flashMat.dispose();
      blastEffects.splice(i, 1);
      continue;
    }
    const prog = 1.0 - THREE.MathUtils.clamp(fx.life / fx.maxLife, 0, 1);
    const easeOut = 1.0 - Math.pow(1.0 - prog, 3);
    const targetOuterScale = fx.maxRadius / 1.25;
    const ringScale = Math.max(0.15, easeOut * targetOuterScale);
    fx.shockMesh.scale.set(ringScale, ringScale, 1.0);
    fx.shockMat.opacity = (1.0 - prog) * 0.92;

    const innerScale = Math.max(0.1, easeOut * (targetOuterScale * 0.78));
    fx.innerRingMesh.scale.set(innerScale, innerScale, 1.0);
    fx.innerRingMat.opacity = (1.0 - prog) * 0.76;

    const coreMaxR = fx.maxRadius * 0.34;
    const flashScale = Math.max(0.5, coreMaxR * Math.sin(Math.min(1.0, prog * 1.35) * Math.PI));
    fx.flashMesh.scale.set(flashScale, flashScale * 0.85, flashScale);
    fx.flashMat.opacity = Math.pow(1.0 - prog, 1.6) * 0.82;
  }
}

function updateGrenades(dt) {
  updateGrenadeBlastEffects(dt);
  for (let i = activeGrenades.length - 1; i >= 0; i--) {
    const g = activeGrenades[i];
    g.elapsed += dt;
    const t = THREE.MathUtils.clamp(g.elapsed / g.flightTime, 0, 1);
    const timeRemaining = Math.max(0, g.flightTime - g.elapsed);

    const px = THREE.MathUtils.lerp(g.startPos.x, g.impactPos.x, t);
    const pz = THREE.MathUtils.lerp(g.startPos.z, g.impactPos.z, t);
    const baseY = THREE.MathUtils.lerp(g.startPos.y, g.impactPos.y, t);
    const py = baseY + 4.0 * g.arcHeight * t * (1.0 - t);
    g.mesh.position.set(px, py, pz);
    g.mesh.rotation.x += 12.0 * dt;
    g.mesh.rotation.y += 9.0 * dt;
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
        const blastCenter = g.impactPos.clone().add(new THREE.Vector3(0, 0.4, 0));
        MechAudio.playExplosion();
        spawnParticles(blastCenter, new THREE.Vector3(0, 8.5, 0), bmHex('emerald-400'), 32, 14);
        spawnGrenadeBlastEffect(g.impactPos, g.radius);
        for (let j = 0; j < enemies.length; j++) {
          const e = enemies[j];
          if (!e.alive) continue;
          const distToE = Math.hypot(e.pos.x - g.impactPos.x, e.pos.z - g.impactPos.z);
          if (distToE <= g.radius) {
            const falloff = 1.0 - 0.45 * THREE.MathUtils.clamp(distToE / g.radius, 0, 1);
            const dir = new THREE.Vector3(e.pos.x - g.impactPos.x, 0, e.pos.z - g.impactPos.z);
            if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
            else dir.normalize();
            damageEnemy(e, g.damage * falloff, getEnemyCoreCenter(e), bmHex('emerald-400'), g.impactForce * falloff * 0.25, dir);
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
  ]
};

function spawnEnemies() {
  for (const e of enemies) {
    if (e.trailSet) {
      for (const tr of getTrailSetList(e.trailSet)) {
        releaseVaporTrail(tr);
      }
    }
    scene.remove(e.rig.root);
  }
  enemies.length = 0;

  const configs = ENEMY_CONFIGS_BY_AREA[currentAreaKey] || ENEMY_CONFIGS_BY_AREA.TEST_ARENA;
  configs.forEach((cfg, idx) => {
    const rig = buildMechRig(cfg.palette, cfg.style);
    const spawnY = getFootprintGroundHeightAt(cfg.x, cfg.z, 0.95) + 0.03;
    const enemy = {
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
    enemies.push(enemy);
  });
}
spawnEnemies();

const projectiles = [];
const playerBulletGeo = new THREE.BoxGeometry(0.14, 0.14, 1.35);
const enemyBulletGeo = new THREE.SphereGeometry(0.22, 8, 8);

function spawnProjectile(startPos, dir, speed, damage, colorHex, isPlayer, sourcePos = null, impactForce = 0) {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex });
  const mesh = new THREE.Mesh(isPlayer ? playerBulletGeo : enemyBulletGeo, mat);
  mesh.position.copy(startPos);
  if (isPlayer) {
    mesh.lookAt(startPos.clone().add(dir));
  }
  scene.add(mesh);
  const trail = createVaporTrail({
    maxPoints: isPlayer ? 16 : 14,
    minRecordDist: isPlayer ? 0.55 : 0.38,
    lifetime: isPlayer ? 0.18 : 0.24,
    color: isPlayer ? colorHex : bmHex('red-300'),
    opacity: isPlayer ? 0.22 : 0.20,
    lineWidth: isPlayer ? 0.95 : 1.05
  });
  appendVaporTrailPoint(trail, startPos, true);
  projectiles.push({
    mesh,
    pos: startPos.clone(),
    vel: dir.clone().multiplyScalar(speed),
    damage,
    impactForce,
    colorHex,
    isPlayer,
    isHeavyBlast: Boolean(isPlayer && colorHex === WEAPONS.ATR.color),
    blastRadius: (isPlayer && colorHex === WEAPONS.ATR.color) ? 7.0 : 0.0,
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
    scene.remove(p.mesh);
    p.mesh.material.dispose();
  }
  projectiles.length = 0;
}
