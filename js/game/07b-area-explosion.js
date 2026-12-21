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
//     ・ソニックブーム: 爆心から球状の衝撃波が炎の球より速く広がる（どこから見ても円に見えるよう、カメラを向く輪で描く。
//       推力のソニックブーム（14-simulation.js）と同じ輪の模様。白〜青白の外輪と、少し遅れて広がる淡い内輪）
//   見た目だけの処理（乱数は fxRandom）。ダメージは呼び出し側で決める。
// 主な定義: areaExplosions, spawnAreaExplosion, updateAreaExplosions, clearAreaExplosions
// ============================================================================
'use strict';

const AREA_EXPLOSION_LIFE = 0.62;           // 炎の球・衝撃波の輪が消えるまで（秒）
const AREA_EXPLOSION_FLASH_LIFE = 0.16;     // 閃光が消えるまで（秒）
const AREA_SONIC_BOOM_LIFE = 0.3;           // 爆発のソニックブームが消えるまで（秒）
const AREA_SONIC_BOOM_RADIUS = 2.6;         // 広がり終わりの半径（爆発の半径の何倍）
const AREA_SONIC_BOOM_START = 0.25;         // 広がり始めの半径（爆発の半径の何倍）
const AREA_SONIC_BOOM_COLOR = 0xdcebff;     // 白〜青白
const AREA_EXPLOSION_DEBRIS_VERTICAL = 1.0; // 破片（炎の粒）と火花の上下方向の速さの倍率（1 = 均等な球。球状の爆発範囲と上下の幅を揃える）
const areaFireballGeo = new THREE.SphereGeometry(1.0, 20, 14);
const areaShockRingGeo = new THREE.RingGeometry(0.8, 1.0, 64);
const areaExplosions = [];

// 炎の球の材質: 球の中心ほど明るく芯の色、縁へなめらかに外周の色へ移って透明になる（縁の段差が出ないよう、
// 視線と面の向きの角度でグラデーションを付ける。加算合成なので、3層の球が重なっても境目が目立たない）
//   centerHex: 中心の色、edgeHex: 縁の色、soft: 縁の透明への落ち方（大きいほど縁が早く消える）
const AREA_FIRE_VERT = `
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const AREA_FIRE_FRAG = `
  uniform vec3 uCenter;
  uniform vec3 uEdge;
  uniform float uOpacity;
  uniform float uSoft;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);   // 1 = 球の中心、0 = 縁
    float c = smoothstep(0.0, 1.0, f);
    vec3 col = mix(uEdge, uCenter, c * c);
    float a = pow(smoothstep(0.0, 1.0, f), uSoft) * uOpacity;
    gl_FragColor = vec4(col, a);
  }
`;
function makeAreaFireMat(centerHex, edgeHex, soft) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCenter: { value: new THREE.Color(centerHex) },
      uEdge: { value: new THREE.Color(edgeHex) },
      uOpacity: { value: 1.0 },
      uSoft: { value: soft }
    },
    vertexShader: AREA_FIRE_VERT,
    fragmentShader: AREA_FIRE_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
}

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
  // 外側の炎（中心 橙 → 縁 暗い赤）・中間（黄橙 → 橙）・白熱の芯（白 → 淡い黄）。どれも縁へなめらかに透明になる
  const outerMat = makeAreaFireMat(0xff7424, 0x9c1c06, 0.9);
  const outer = new THREE.Mesh(areaFireballGeo, outerMat);
  group.add(outer);
  const midMat = makeAreaFireMat(0xffb43c, 0xff5a1a, 1.3);
  const mid = new THREE.Mesh(areaFireballGeo, midMat);
  group.add(mid);
  const coreMat = makeAreaFireMat(0xffffff, 0xffd27a, 1.8);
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

  // ---- ソニックブーム（球状の衝撃波。カメラを向く輪）----
  const mkBoom = (opacity) => {
    const mat = new THREE.SpriteMaterial({ map: getSonicBoomTexture(), color: AREA_SONIC_BOOM_COLOR, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(center);
    sp.renderOrder = 7;
    scene.add(sp);
    return { sp, mat };
  };
  const boom = mkBoom(1.0), boomInner = mkBoom(0.6);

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
    flash, flashMat, ring, ringMat, boom, boomInner,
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
  for (const b of [fx.boom, fx.boomInner]) { scene.remove(b.sp); b.mat.dispose(); }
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
    fx.outerMat.uniforms.uOpacity.value = Math.pow(1.0 - prog, 1.4) * 0.9;
    fx.mid.scale.setScalar(Math.max(0.2, r * 0.72 * grow));
    fx.midMat.uniforms.uOpacity.value = Math.pow(1.0 - prog, 1.8) * 0.95;
    fx.core.scale.setScalar(Math.max(0.15, r * 0.42 * Math.sin(Math.min(1, prog * 1.6) * Math.PI)));
    fx.coreMat.uniforms.uOpacity.value = Math.pow(1.0 - prog, 2.4);

    const fp = Math.min(1, fx.age / AREA_EXPLOSION_FLASH_LIFE);
    const flashSize = r * (2.2 + 1.4 * fp);
    fx.flash.scale.set(flashSize, flashSize, 1);
    fx.flashMat.opacity = Math.pow(1.0 - fp, 1.5);
    fx.flash.visible = fp < 1;

    // ソニックブーム: 一気に広がって減速しながら消える。内輪は少し遅れて小さく
    for (const [b, delay, scale, peak] of [[fx.boom, 0, 1, 1.0], [fx.boomInner, 0.04, 0.68, 0.55]]) {
      const u = (fx.age - delay) / AREA_SONIC_BOOM_LIFE;
      if (u < 0 || u >= 1) { b.sp.visible = false; continue; }
      b.sp.visible = true;
      const ease = 1 - Math.pow(1 - u, 3);
      const br = r * scale * (AREA_SONIC_BOOM_START + (AREA_SONIC_BOOM_RADIUS - AREA_SONIC_BOOM_START) * ease);
      b.sp.scale.set(br * 2, br * 2, 1);   // 輪の模様は板の端（半径 1 の板）にあるので直径で渡す
      b.mat.opacity = peak * (1 - u) * (1 - u);
    }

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
