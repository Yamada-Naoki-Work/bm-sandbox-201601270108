// ============================================================================
// 07b-area-explosion.js
// ゲーム共通の範囲爆発エフェクト（撃破された機体の爆発・手榴弾・重砲弾など、範囲ダメージを伴う爆発はすべてこれ）
//
//   spawnAreaExplosion(center, radius, { accentHex })
//     center : 爆心（ワールド座標）。radius : 爆発の球の半径（m）
//     ・炎の球が爆心から全周囲に膨らむ（外側の炎＋白熱した芯。加算合成で明るく光る）
//     ・炎の粒と火花の筋が全方向（上下左右）へ飛び散る。accentHex は武器ごとの差し色の粒
//     ・爆心に大きな閃光
//     ・爆発の球が真下の地面（屋上を含む）に届いていれば、球と地面が交わる円に衝撃波の輪と砂煙
//   見た目だけの処理（乱数は fxRandom）。ダメージは呼び出し側で決める。
// 主な定義: areaExplosions, spawnAreaExplosion, updateAreaExplosions, clearAreaExplosions
// ============================================================================
'use strict';

const AREA_EXPLOSION_LIFE = 0.62;           // 炎の球・衝撃波の輪が消えるまで（秒）
const AREA_EXPLOSION_FLASH_LIFE = 0.16;     // 閃光が消えるまで（秒）
const AREA_EXPLOSION_DEBRIS_VERTICAL = 1.0; // 破片（炎の粒）と火花の上下方向の速さの倍率（1 = 均等な球。球状の爆発範囲と上下の幅を揃える）
const areaFireballGeo = new THREE.SphereGeometry(1.0, 20, 14);
const areaShockRingGeo = new THREE.RingGeometry(0.8, 1.0, 64);
const areaExplosions = [];

function makeAreaExplosionMat(colorHex) {
  return new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
}

function spawnAreaExplosion(center, radius, opts = {}) {
  const accentHex = opts.accentHex ?? bmHex('amber-400');
  MechAudio.playExplosion();

  // ---- 炎の球（全周囲に膨らむ）----
  const group = new THREE.Group();
  group.position.copy(center);
  const outerMat = makeAreaExplosionMat(0xff5a1a);
  const outer = new THREE.Mesh(areaFireballGeo, outerMat);
  group.add(outer);
  const midMat = makeAreaExplosionMat(0xffa31a);
  const mid = new THREE.Mesh(areaFireballGeo, midMat);
  group.add(mid);
  const coreMat = makeAreaExplosionMat(0xfff2c4);
  const core = new THREE.Mesh(areaFireballGeo, coreMat);
  group.add(core);
  scene.add(group);

  // ---- 閃光 ----
  const flashMat = new THREE.SpriteMaterial({
    map: frictionFlashTex,
    color: 0xffe2a0,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const flash = new THREE.Sprite(flashMat);
  flash.position.copy(center);
  flash.renderOrder = 7;
  scene.add(flash);

  // ---- 地面（球が届いていれば衝撃波の輪と砂煙）----
  let ring = null;
  let ringMat = null;
  let groundRadius = 0;
  const groundY = getSupportHeightAt(center.x, center.z, center.y);
  const height = center.y - groundY;
  if (height < radius) {
    groundRadius = Math.sqrt(radius * radius - Math.max(0, height) * Math.max(0, height));
    ringMat = makeAreaExplosionMat(0xff7a2a);
    ring = new THREE.Mesh(areaShockRingGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(center.x, groundY + 0.12, center.z);
    scene.add(ring);
    const surf = getSurfaceInfoAt(center.x, groundY, center.z);
    spawnBlastGroundDust(center.x, groundY, center.z, groundRadius, surf.dustHex);
  }

  areaExplosions.push({
    group, outer, outerMat, mid, midMat, core, coreMat,
    flash, flashMat, ring, ringMat,
    radius, groundRadius,
    age: 0
  });

  // ---- 全方向に飛び散る炎の粒（破片）と火花 ----
  // 寿命のうちに半径くらいまで届く速さにする。上下方向は AREA_EXPLOSION_DEBRIS_VERTICAL 倍に抑え、高く舞い上がりすぎないようにする
  const spd = radius / 0.36;
  const vs = AREA_EXPLOSION_DEBRIS_VERTICAL;
  spawnRadialParticles(center, spd * 0.45, spd * 1.05, bmHex('red-500'), 34, 2.0, 0.32, 0.58, vs);
  spawnRadialParticles(center, spd * 0.35, spd * 0.95, bmHex('orange-500'), 34, 2.4, 0.30, 0.55, vs);
  spawnRadialParticles(center, spd * 0.25, spd * 0.75, bmHex('yellow-200'), 26, 1.8, 0.22, 0.42, vs);
  spawnRadialParticles(center, spd * 0.40, spd * 1.00, accentHex, 22, 1.6, 0.28, 0.50, vs);
  spawnBlastSparkBurst(center.x, center.y, center.z, groundY, Math.round(36 + radius * 4), 14 + radius * 1.6, 26 + radius * 2.4, vs);
}

function disposeAreaExplosion(fx) {
  scene.remove(fx.group);
  fx.outerMat.dispose();
  fx.midMat.dispose();
  fx.coreMat.dispose();
  scene.remove(fx.flash);
  fx.flashMat.dispose();
  if (fx.ring) {
    scene.remove(fx.ring);
    fx.ringMat.dispose();
  }
}

function updateAreaExplosions(dt) {
  for (let i = areaExplosions.length - 1; i >= 0; i--) {
    const fx = areaExplosions[i];
    fx.age += dt;
    if (fx.age >= AREA_EXPLOSION_LIFE) {
      disposeAreaExplosion(fx);
      areaExplosions.splice(i, 1);
      continue;
    }
    const prog = fx.age / AREA_EXPLOSION_LIFE;
    const grow = 1.0 - Math.pow(1.0 - Math.min(1, prog * 2.2), 3);   // 最初の 45% で一気に膨らむ
    const r = fx.radius;
    fx.outer.scale.setScalar(Math.max(0.2, r * 0.95 * grow));
    fx.outerMat.opacity = Math.pow(1.0 - prog, 1.4) * 0.85;
    fx.mid.scale.setScalar(Math.max(0.2, r * 0.72 * grow));
    fx.midMat.opacity = Math.pow(1.0 - prog, 1.8) * 0.95;
    fx.core.scale.setScalar(Math.max(0.15, r * 0.42 * Math.sin(Math.min(1, prog * 1.6) * Math.PI)));
    fx.coreMat.opacity = Math.pow(1.0 - prog, 2.4);

    const fp = Math.min(1, fx.age / AREA_EXPLOSION_FLASH_LIFE);
    const flashSize = r * (2.2 + 1.4 * fp);
    fx.flash.scale.set(flashSize, flashSize, 1);
    fx.flashMat.opacity = Math.pow(1.0 - fp, 1.5);
    fx.flash.visible = fp < 1;

    if (fx.ring) {
      const ringEase = 1.0 - Math.pow(1.0 - prog, 3);
      const rr = Math.max(0.2, fx.groundRadius * 1.15 * ringEase);
      fx.ring.scale.set(rr, rr, 1);
      fx.ringMat.opacity = (1.0 - prog) * 0.95;
    }
  }
}

function clearAreaExplosions() {
  for (let i = 0; i < areaExplosions.length; i++) disposeAreaExplosion(areaExplosions[i]);
  areaExplosions.length = 0;
}
