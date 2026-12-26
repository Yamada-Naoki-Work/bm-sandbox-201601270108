// ============================================================================
// 07-ground-friction.js
// 接地摩擦エフェクト（火花・土煙・土塊・閃光）
// 主な定義: MAX_FRICTION_SPARKS, frictionSparks, frictionSparkPositions, frictionSparkColors, frictionSparkGeo, frictionSparkMat, frictionSparkLines, MAX_FRICTION_CLODS, frictionClods, frictionClodPositions, frictionClodColors, frictionClodGeo, frictionClodMat, frictionClodMesh, … (+23: blastDustPool, spawnBlastGroundDust, spawnWreckSparkBurst, spawnBlastSparkBurst, stepDustPuffs ほか)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// =====================================================================
// 敵・自機共通：接地面との摩擦力に比例した火花（金属/アスファルト/コンクリート）
// および土煙・土塊（土/砂）の強化エフェクトシステム
// =====================================================================
const MAX_FRICTION_SPARKS = 480;   // 摩擦の火花＋爆発予兆の火花（spawnWreckSparkBurst）
const frictionSparks = [];
// 1px制限のないカメラ正対リボンメッシュ（1パーティクル＝2三角形・6頂点）
const frictionSparkPositions = new Float32Array(MAX_FRICTION_SPARKS * 6 * 3);
const frictionSparkColors = new Float32Array(MAX_FRICTION_SPARKS * 6 * 3);
const frictionSparkGeo = new THREE.BufferGeometry();
frictionSparkGeo.setAttribute('position', new THREE.BufferAttribute(frictionSparkPositions, 3));
frictionSparkGeo.setAttribute('color', new THREE.BufferAttribute(frictionSparkColors, 3));
frictionSparkGeo.setDrawRange(0, 0);
frictionSparkGeo.frustumCulled = false;

const frictionSparkMat = new THREE.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 1.0,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide
});
const frictionSparkLines = new THREE.Mesh(frictionSparkGeo, frictionSparkMat);
frictionSparkLines.frustumCulled = false;
frictionSparkLines.renderOrder = 5;
scene.add(frictionSparkLines);

// 土・砂地面で土煙と同時に跳ね上がる土塊・砂利パーティクルメッシュ
const MAX_FRICTION_CLODS = 160;   // 摩擦の土くれ＋爆発の土くれ（spawnBlastGroundDust）
const frictionClods = [];
const frictionClodPositions = new Float32Array(MAX_FRICTION_CLODS * 6 * 3);
const frictionClodColors = new Float32Array(MAX_FRICTION_CLODS * 6 * 3);
const frictionClodGeo = new THREE.BufferGeometry();
frictionClodGeo.setAttribute('position', new THREE.BufferAttribute(frictionClodPositions, 3));
frictionClodGeo.setAttribute('color', new THREE.BufferAttribute(frictionClodColors, 3));
frictionClodGeo.setDrawRange(0, 0);
frictionClodGeo.frustumCulled = false;

const frictionClodMat = new THREE.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 0.92,
  depthWrite: false,
  side: THREE.DoubleSide
});
const frictionClodMesh = new THREE.Mesh(frictionClodGeo, frictionClodMat);
frictionClodMesh.frustumCulled = false;
frictionClodMesh.renderOrder = 4;
scene.add(frictionClodMesh);

// 足元の接地摩擦点そのものが白熱発光するアークフラッシュテクスチャ
function createProceduralSparkFlashTexture() {
  const size = 64;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, size, size);

  const g = c.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0.0, bmRgba('white', 1.0));
  g.addColorStop(0.22, 'rgba(255,238,170,0.92)');
  g.addColorStop(0.52, 'rgba(255,132,32,0.52)');
  g.addColorStop(1.0, 'rgba(255,60,0,0.0)');
  c.fillStyle = g;
  c.beginPath();
  c.arc(32, 32, 30, 0, Math.PI * 2);
  c.fill();

  // 十字のグレア筋
  c.strokeStyle = 'rgba(255,245,200,0.75)';
  c.lineWidth = 2.4;
  c.beginPath();
  c.moveTo(4, 32); c.lineTo(60, 32);
  c.moveTo(32, 8); c.lineTo(32, 56);
  c.stroke();

  const tex = new THREE.CanvasTexture(cv);
  tex.needsUpdate = true;
  return tex;
}

const MAX_FRICTION_FLASHES = 10;
const frictionFlashTex = createProceduralSparkFlashTexture();
const frictionFlashPool = [];
let frictionFlashCursor = 0;

for (let i = 0; i < MAX_FRICTION_FLASHES; i++) {
  const fMat = new THREE.SpriteMaterial({
    map: frictionFlashTex,
    color: 0xffd166,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const sp = new THREE.Sprite(fMat);
  sp.visible = false;
  sp.renderOrder = 6;
  scene.add(sp);
  frictionFlashPool.push({
    active: false,
    sprite: sp,
    mat: fMat,
    age: 0,
    maxLife: 0.08,
    baseSize: 1.0,
    baseOpacity: 0.85
  });
}

function spawnFrictionFootFlash(fx, fy, fz, frictionNorm) {
  const fl = frictionFlashPool[frictionFlashCursor];
  frictionFlashCursor = (frictionFlashCursor + 1) % MAX_FRICTION_FLASHES;
  fl.active = true;
  fl.age = 0;
  fl.maxLife = 0.045 + frictionNorm * 0.045;
  fl.baseSize = (0.62 + frictionNorm * 1.3) * (0.8 + fxRandom() * 0.35);
  fl.baseOpacity = THREE.MathUtils.clamp(0.4 + frictionNorm * 0.5, 0.35, 0.9);
  fl.mat.rotation = (fxRandom() - 0.5) * 0.7;
  fl.mat.opacity = fl.baseOpacity;
  fl.sprite.position.set(
    fx + (fxRandom() - 0.5) * 0.14,
    fy + 0.10 + fxRandom() * 0.06,
    fz + (fxRandom() - 0.5) * 0.14
  );
  fl.sprite.scale.set(fl.baseSize * 1.15, fl.baseSize * 0.75, 1);
  fl.sprite.visible = true;
}

function createProceduralDustTexture() {
  const size = 64;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, size, size);

  const lobes = [
    { x: 32, y: 32, r: 29, a: 0.68 },
    { x: 23, y: 28, r: 22, a: 0.46 },
    { x: 41, y: 30, r: 21, a: 0.44 },
    { x: 30, y: 22, r: 20, a: 0.38 },
    { x: 34, y: 40, r: 20, a: 0.38 }
  ];
  for (let i = 0; i < lobes.length; i++) {
    const lb = lobes[i];
    const g = c.createRadialGradient(lb.x, lb.y, 1, lb.x, lb.y, lb.r);
    g.addColorStop(0.0, `rgba(255,252,245,${lb.a})`);
    g.addColorStop(0.52, `rgba(242,234,220,${(lb.a * 0.66).toFixed(3)})`);
    g.addColorStop(1.0, 'rgba(225,212,195,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(lb.x, lb.y, lb.r, 0, Math.PI * 2);
    c.fill();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.needsUpdate = true;
  return tex;
}

const MAX_FRICTION_DUST = 110;
const frictionDustTex = createProceduralDustTexture();
const frictionDustPool = [];
let frictionDustCursor = 0;

for (let i = 0; i < MAX_FRICTION_DUST; i++) {
  const dMat = new THREE.SpriteMaterial({
    map: frictionDustTex,
    color: 0xc2a882,
    transparent: true,
    opacity: 0,
    depthWrite: false
  });
  const sp = new THREE.Sprite(dMat);
  sp.visible = false;
  sp.renderOrder = 3;
  scene.add(sp);
  frictionDustPool.push({
    active: false,
    sprite: sp,
    mat: dMat,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    startSize: 0.8,
    endSize: 3.2,
    baseOpacity: 0.55,
    spin: 0,
    age: 0,
    maxLife: 0.75
  });
}

// ---- 爆発の砂煙（撃破された機体の爆発。11c-wreck-explosion.js から呼ぶ）-------------------
// 見た目は土の地面の摩擦で出る土煙（上の frictionDustPool と同じテクスチャ・色・動き）を元に、
// 爆心から全方向へ一気に押し広がる輪（地面を這うサージ）＋立ち上る柱＋四方へ飛ぶ土くれで爆発の勢いを出す。
const MAX_BLAST_DUST = 72;
const blastDustPool = [];
let blastDustCursor = 0;

for (let i = 0; i < MAX_BLAST_DUST; i++) {
  const dMat = new THREE.SpriteMaterial({
    map: frictionDustTex,
    color: 0xc2a882,
    transparent: true,
    opacity: 0,
    depthWrite: false
  });
  const sp = new THREE.Sprite(dMat);
  sp.visible = false;
  sp.renderOrder = 3;
  scene.add(sp);
  blastDustPool.push({
    active: false, sprite: sp, mat: dMat,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    startSize: 1, endSize: 4, baseOpacity: 0.5, spin: 0, age: 0, maxLife: 1
  });
}

function spawnBlastDustPuff(x, y, z, vx, vy, vz, startSize, endSize, opacity, maxLife, dustHex) {
  const puff = blastDustPool[blastDustCursor];
  blastDustCursor = (blastDustCursor + 1) % MAX_BLAST_DUST;
  puff.active = true;
  puff.x = x; puff.y = y; puff.z = z;
  puff.vx = vx; puff.vy = vy > 0 ? vy * FX_SMOKE_UP_SCALE : vy; puff.vz = vz;
  puff.startSize = startSize;
  puff.endSize = endSize;
  puff.baseOpacity = opacity;
  puff.spin = (fxRandom() - 0.5) * 2.2;
  puff.age = 0;
  puff.maxLife = maxLife;
  puff.mat.color.setHex(dustHex);
  const jitter = 0.84 + fxRandom() * 0.26;
  puff.mat.color.r = Math.min(1, puff.mat.color.r * jitter);
  puff.mat.color.g = Math.min(1, puff.mat.color.g * jitter);
  puff.mat.color.b = Math.min(1, puff.mat.color.b * jitter);
  puff.mat.rotation = fxRandom() * Math.PI * 2;
  puff.mat.opacity = 0;
  puff.sprite.position.set(x, y, z);
  puff.sprite.scale.set(startSize, startSize, 1);
  puff.sprite.visible = true;
}

// (x, y, z) = 爆発の球が地面と交わる円の中心。groundRadius = その円の半径（m）。
// 大きさと勢いは groundRadius に比例させる（3m を基準）。爆心が地面から離れているほど円が小さくなり、砂煙も弱くなる
function spawnBlastGroundDust(x, y, z, groundRadius, dustHex) {
  const s = Math.max(0.3, groundRadius / 3);
  // 地面を這って押し広がる輪（初速が大きく、空気抵抗で急に失速する）
  // 土煙は大きく広がって重なり合うので、枚数を描画の重さに直結する。枚数を抑え、その分だけ 1 枚を少し濃くする
  const ringCount = 20;
  for (let i = 0; i < ringCount; i++) {
    const ang = (i / ringCount) * Math.PI * 2 + (fxRandom() - 0.5) * 0.28;
    const cx = Math.cos(ang);
    const cz = Math.sin(ang);
    const out = (12.0 + fxRandom() * 7.0) * s;
    const startSize = (1.0 + fxRandom() * 0.6) * s;
    spawnBlastDustPuff(
      x + cx * 0.7 * s, y + 0.25 + fxRandom() * 0.35, z + cz * 0.7 * s,
      cx * out, 0.5 + fxRandom() * 1.4, cz * out,
      startSize, startSize + (3.6 + fxRandom() * 2.6) * s,
      0.56 + fxRandom() * 0.16, 1.05 + fxRandom() * 0.6, dustHex
    );
  }
  // 爆心から立ち上る柱
  const columnCount = 7;
  for (let i = 0; i < columnCount; i++) {
    const ang = fxRandom() * Math.PI * 2;
    const spread = (0.6 + fxRandom() * 2.0) * s;
    const startSize = (1.3 + fxRandom() * 0.7) * s;
    spawnBlastDustPuff(
      x + Math.cos(ang) * 0.4 * s, y + 0.4, z + Math.sin(ang) * 0.4 * s,
      Math.cos(ang) * spread, (5.5 + fxRandom() * 5.5) * s, Math.sin(ang) * spread,
      startSize, startSize + (4.0 + fxRandom() * 3.0) * s,
      0.46 + fxRandom() * 0.14, 1.3 + fxRandom() * 0.6, dustHex
    );
  }
  // 四方へ放物線を描いて飛ぶ土くれ（高く舞い上がりすぎないよう、上向きの速さは控えめにして上限を設ける）
  const clodCount = 40;
  const clodUpScale = Math.min(s, 1.6);
  const base = new THREE.Color(dustHex);
  for (let i = 0; i < clodCount; i++) {
    if (frictionClods.length >= MAX_FRICTION_CLODS) frictionClods.shift();
    const ang = fxRandom() * Math.PI * 2;
    const speed = (7.0 + fxRandom() * 10.0) * s;
    const shade = 0.5 + fxRandom() * 0.4;
    const maxLife = 0.65 + fxRandom() * 0.55;
    frictionClods.push({
      x: x + (fxRandom() - 0.5) * 0.8 * s,
      y: y + 0.1 + fxRandom() * 0.3,
      z: z + (fxRandom() - 0.5) * 0.8 * s,
      vx: Math.cos(ang) * speed,
      vy: (2.0 + fxRandom() * 3.5) * clodUpScale,
      vz: Math.sin(ang) * speed,
      groundY: y,
      size: (0.09 + fxRandom() * 0.15) * s,
      angle: fxRandom() * Math.PI * 2,
      spin: (fxRandom() - 0.5) * 14.0,
      r: Math.min(1, base.r * shade),
      g: Math.min(1, base.g * shade),
      b: Math.min(1, base.b * shade),
      life: maxLife,
      maxLife
    });
  }
}

// ---- 爆発予兆の火花（撃破されてから爆発するまでの残骸から、断続的に強く噴き出す）---------------
// 摩擦の火花と同じ描き方（光の筋・重力・地面で跳ねる）で、太く・速く・長く飛ぶ。発生点には閃光も出す
function spawnWreckSparkBurst(cx, cy, cz, groundY, count) {
  for (let i = 0; i < count; i++) {
    if (frictionSparks.length >= MAX_FRICTION_SPARKS) frictionSparks.shift();
    // 上向きに偏った全方向
    const ang = fxRandom() * Math.PI * 2;
    const up = 0.15 + fxRandom() * 0.85;
    const horiz = Math.sqrt(1 - up * up);
    const speed = 7.0 + fxRandom() * 11.0;
    const maxLife = 0.28 + fxRandom() * 0.34;
    frictionSparks.push({
      x: cx + (fxRandom() - 0.5) * 0.2,
      y: cy + (fxRandom() - 0.5) * 0.2,
      z: cz + (fxRandom() - 0.5) * 0.2,
      vx: Math.cos(ang) * horiz * speed,
      vy: up * speed * FX_SPARK_UP_SCALE,
      vz: Math.sin(ang) * horiz * speed,
      groundY,
      heat: 0.9 + fxRandom() * 0.1,
      width: 0.055 + fxRandom() * 0.04,
      streakScale: 0.045,
      life: maxLife,
      maxLife
    });
  }
  spawnFrictionFootFlash(cx, cy - 0.1, cz, 1.0);
}

// ---- 範囲爆発の火花（全方向へ放射状に飛ぶ光の筋。07b-area-explosion.js から呼ぶ）-------------------
function spawnBlastSparkBurst(cx, cy, cz, groundY, count, speedMin, speedMax, verticalScale = 1) {
  for (let i = 0; i < count; i++) {
    if (frictionSparks.length >= MAX_FRICTION_SPARKS) frictionSparks.shift();
    const u = fxRandom() * 2 - 1;
    const th = fxRandom() * Math.PI * 2;
    const h = Math.sqrt(1 - u * u);
    const speed = speedMin + (speedMax - speedMin) * fxRandom();
    const maxLife = 0.3 + fxRandom() * 0.35;
    frictionSparks.push({
      x: cx, y: cy, z: cz,
      vx: Math.cos(th) * h * speed,
      vy: u * speed * verticalScale,   // 範囲爆発の火花は球状の爆発範囲に合わせて上下も均等（FX_SPARK_UP_SCALE は掛けない）
      vz: Math.sin(th) * h * speed,
      groundY,
      heat: 1.0,
      width: 0.07 + fxRandom() * 0.05,
      streakScale: 0.05,
      life: maxLife,
      maxLife
    });
  }
}

// ---- 被弾の火花: 当たった点から小さな光の筋が短く散る（自機・敵・ライバル機）-------------------
//   (dx, dy, dz) は弾の進む向き（跳ね返る向きの基準）。上へはあまり飛ばさない
const HIT_SPARK_COUNT = 9;
function spawnHitSparks(x, y, z, dx = 0, dy = 0, dz = 0, count = HIT_SPARK_COUNT) {
  const len = Math.hypot(dx, dy, dz);
  const bx = len > 1e-4 ? -dx / len : 0, by = len > 1e-4 ? -dy / len : 0, bz = len > 1e-4 ? -dz / len : 0;
  for (let i = 0; i < count; i++) {
    if (frictionSparks.length >= MAX_FRICTION_SPARKS) frictionSparks.shift();
    const u = fxRandom() * 2 - 1;
    const th = fxRandom() * Math.PI * 2;
    const h = Math.sqrt(1 - u * u);
    const speed = 3.5 + fxRandom() * 6.5;
    // 全方向＋跳ね返る向きへ少し偏らせる
    let vx = Math.cos(th) * h * speed + bx * speed * 0.6;
    let vy = u * speed + by * speed * 0.6;
    let vz = Math.sin(th) * h * speed + bz * speed * 0.6;
    if (vy > 0) vy *= FX_SPARK_UP_SCALE;
    const maxLife = 0.07 + fxRandom() * 0.11;
    frictionSparks.push({
      x, y, z, vx, vy, vz,
      groundY: getGroundHeightAt(x, z),
      heat: 0.85 + fxRandom() * 0.15,
      width: 0.018 + fxRandom() * 0.016,
      streakScale: 0.018,
      life: maxLife,
      maxLife
    });
  }
}

// ---- 踵のアンカーが地面に刺さる瞬間（警戒射撃に入る動き。05-mech-rig.js の updateMessiahStance から）----
// 鋭い光芒（マズルフラッシュの仕組み、上向き）＋接地の閃光＋地面すれすれに放射状へ鋭く飛ぶ長い光の筋（白熱）
const ANCHOR_STRIKE_SPARKS = 22;        // 光の筋の数（片足。続けて出す 2 回はこの半分）
const ANCHOR_STRIKE_FLASH_LIFE = 0.1;   // 光芒が見えている時間（秒。銃口の光は 1〜2 フレームだが、これは目で追えるだけ残す）
const ANCHOR_STRIKE_IMPACT = 4;         // 光芒の強さ（マズルフラッシュの衝撃に換算。ATR が 19。大きすぎると機体が白く隠れる）
const anchorStrikeTmp = new THREE.Vector3(), anchorStrikeUp = new THREE.Vector3(0, 1, 0);
function spawnAnchorStrike(x, y, z, outX = 0, outZ = 0, followUp = false) {
  if (!followUp) {
    const fl = spawnMuzzleFlash(anchorStrikeTmp.set(x, y + 0.03, z), anchorStrikeUp, ANCHOR_STRIKE_IMPACT);
    if (fl) fl.maxLife = ANCHOR_STRIKE_FLASH_LIFE;
  }
  spawnFrictionFootFlash(x, y - 0.06, z, 1);
  const ol = Math.hypot(outX, outZ) || 1;
  const n = followUp ? ANCHOR_STRIKE_SPARKS / 2 : ANCHOR_STRIKE_SPARKS;
  for (let i = 0; i < n; i++) {
    if (frictionSparks.length >= MAX_FRICTION_SPARKS) frictionSparks.shift();
    const th = fxRandom() * Math.PI * 2;
    const speed = 11 + fxRandom() * 13;
    // 地面すれすれの放射状（機体の外側へ少し偏らせる）。上へは少しだけ跳ねる
    const vx = Math.cos(th) * speed + (outX / ol) * speed * 0.45;
    const vz = Math.sin(th) * speed + (outZ / ol) * speed * 0.45;
    const vy = (0.08 + fxRandom() * 0.32) * speed;
    const maxLife = 0.2 + fxRandom() * 0.2;
    frictionSparks.push({
      x, y: y + 0.03, z, vx, vy, vz,
      groundY: y,
      heat: 1,
      width: 0.026 + fxRandom() * 0.02,
      streakScale: 0.05,
      waitRender: true,
      life: maxLife,
      maxLife
    });
  }
}

// ---- マズルフラッシュ（実体弾の発射。見た目だけ）--------------------------------------
// 一瞬の発火: 銃口に鋭い光芒（尖った光の筋が放射状に伸びる星形）と、撃つ向きへ鋭く伸びる炎の舌、まっすぐ飛ぶ短い光の筋。
// 色は炎の色温度（中心は白熱、外へ黄→橙）。重力では落ちない（光の筋も重力・抵抗なしで直進して消える）。
// 派手さは発射の衝撃力（武器の impactForce）に比例（強さ s = √(衝撃 / MUZZLE_FLASH_REF_IMPACT)、MUZZLE_FLASH_MIN_S〜MAX_S）。
// 見えるのは 1〜2 フレーム（約 0.02〜0.04 秒）。出た瞬間が一番明るく大きく、すぐ消える
// 00184: 寿命は「最初に画面に描かれてから」数える（markMuzzleFlashesRendered を描画の直後に呼ぶ）。
//   以前は発射と同じシミュレーションの刻みで歳を取り、描かれる前にほぼ消えていた（1フレームに刻みが2回あると完全に消えていた）。
//   最初に描かれるフレームは必ず最大の明るさ・大きさ。光の筋も最初に描かれるまで寿命を減らさない
const MUZZLE_FLASH_REF_IMPACT = 19;     // この衝撃（ATR はいつもこれ。getMuzzleFlashImpact）で強さ 1
const MUZZLE_FLASH_MIN_S = 0.3;
const MUZZLE_FLASH_MAX_S = 1.25;
const MUZZLE_FLASH_LIFE = 0.02;         // 光の長さ（秒）＋強さ × MUZZLE_FLASH_LIFE_PER_S
const MUZZLE_FLASH_LIFE_PER_S = 0.016;
const MUZZLE_FLASH_SIZE = 0.5;          // 光芒の大きさ（m）＋強さ × MUZZLE_FLASH_SIZE_PER_S
const MUZZLE_FLASH_SIZE_PER_S = 1.9;
const MUZZLE_FLASH_TONGUE_LEN = 0.7;    // 炎の舌の長さ（m）＋強さ × MUZZLE_FLASH_TONGUE_LEN_PER_S
const MUZZLE_FLASH_TONGUE_LEN_PER_S = 2.4;
const MUZZLE_FLASH_TONGUE_WIDTH = 0.32; // 炎の舌の太さ（長さに対する割合）
const MUZZLE_FLASH_SCALE = 2.0;        // 光芒と炎の舌の大きさ全体の倍率（00183 で 2倍に）
// 輝度の倍率 g を、画面の仕上げ（02j の光のにじみ）に合わせて決める。にじみが足す明るさと重なると真っ白につぶれるので、「あり」のときは上乗せを控えめにする
const FX_GAIN_WITH_GLOW = 0.3;
function fxGain(g) { return POST_FX.on ? 1 + (g - 1) * FX_GAIN_WITH_GLOW : g; }
const MUZZLE_FLASH_GAIN = 2.0;         // 光芒と炎の舌の輝度の倍率（1 を超えると、白熱した部分が広がる）
const MUZZLE_FLASH_HALO = [1.7, 1.4];  // 銃口のまわりににじむ光: 大きさ（光芒の何倍）と濃さ
const MUZZLE_FLASH_LIGHT_MIN_S = 0.7;  // この強さから、まわりの地面や壁も一瞬照らす（重い弾だけ。空いている光源があるとき）
const MUZZLE_FLASH_LIGHT = { gain: 0.9, life: 0.075, rise: 0.001, spare: true };
const MAX_MUZZLE_FLASHES = 10;

// 光芒の模様: 白熱の芯と、尖った光の筋（太い4本＋細い4本）。外へ黄→橙で透明に
function createMuzzleStarTexture() {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  g.globalCompositeOperation = 'lighter';
  const spike = (len, w, rot) => {
    g.save();
    g.rotate(rot);
    const gr = g.createLinearGradient(0, 0, len, 0);
    gr.addColorStop(0, 'rgba(255,255,245,1)');
    gr.addColorStop(0.35, 'rgba(255,214,120,0.85)');
    gr.addColorStop(0.75, 'rgba(255,120,30,0.35)');
    gr.addColorStop(1, 'rgba(255,80,0,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, -w); g.lineTo(len, 0); g.lineTo(0, w);
    g.closePath();
    g.fill();
    g.restore();
  };
  for (let i = 0; i < 4; i++) spike(62, 6, i * Math.PI / 2 + 0.2);
  for (let i = 0; i < 4; i++) spike(40, 3.5, i * Math.PI / 2 + 0.2 + Math.PI / 4);
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 24);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.4, 'rgba(255,240,200,0.9)');
  core.addColorStop(0.75, 'rgba(255,170,60,0.35)');
  core.addColorStop(1, 'rgba(255,100,20,0)');
  g.fillStyle = core;
  g.beginPath(); g.arc(0, 0, 24, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}
// 炎の舌の模様: 根元（下端）が白熱で太く、先（上端）へ細く黄→橙で消える
function createMuzzleTongueTexture() {
  const W = 32, H = 128, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  for (let y = 0; y < H; y++) {
    const u = y / (H - 1);                 // 0 = 先、1 = 根元
    const half = (W / 2) * Math.pow(u, 0.6);
    const a = Math.pow(u, 0.7);
    const col = u > 0.75 ? `rgba(255,255,240,${a})` : (u > 0.4 ? `rgba(255,210,110,${a})` : `rgba(255,130,40,${a})`);
    const gr = g.createLinearGradient(W / 2 - half, 0, W / 2 + half, 0);
    gr.addColorStop(0, 'rgba(255,120,30,0)');
    gr.addColorStop(0.5, col);
    gr.addColorStop(1, 'rgba(255,120,30,0)');
    g.fillStyle = gr;
    g.fillRect(W / 2 - half, y, half * 2, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}
const muzzleStarTex = createMuzzleStarTexture();
const muzzleTongueTex = createMuzzleTongueTexture();
const muzzleHaloTex = (() => {           // にじむ光: 中心から外へ、なめらかに消える橙
  const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 64;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [u, col] of [[0, '255,244,214,1'], [0.18, '255,214,140,0.62'], [0.45, '255,150,60,0.24'], [0.75, '255,100,30,0.06'], [1, '255,80,20,0']]) gr.addColorStop(u, `rgba(${col})`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
// 炎の舌は、撃つ向き（+Z）に沿った十字の板2枚（どの向きから見ても細長く見える）。根元が原点
const muzzleTongueGeo = (() => {
  const a = new THREE.PlaneGeometry(1, 1);
  a.translate(0, 0.5, 0);
  a.rotateX(Math.PI / 2);         // +Y（模様の先）→ +Z（撃つ向き）
  const b = a.clone();
  b.rotateZ(Math.PI / 2);
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([...a.attributes.position.array, ...b.attributes.position.array]);
  const uv = new Float32Array([...a.attributes.uv.array, ...b.attributes.uv.array]);
  const ia = a.index.array, n = a.attributes.position.count;
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex([...ia, ...Array.from(ia, (i) => i + n)]);
  return g;
})();
const muzzleFlashPool = [];
let muzzleFlashCursor = 0;
for (let i = 0; i < MAX_MUZZLE_FLASHES; i++) {
  const starMat = new THREE.SpriteMaterial({ map: muzzleStarTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const star = new THREE.Sprite(starMat);
  star.visible = false;
  star.renderOrder = 7;
  scene.add(star);
  const tongueMat = new THREE.MeshBasicMaterial({ map: muzzleTongueTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const tongue = new THREE.Mesh(muzzleTongueGeo, tongueMat);
  tongue.visible = false;
  tongue.renderOrder = 7;
  scene.add(tongue);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: muzzleHaloTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.visible = false;
  halo.renderOrder = 7;
  scene.add(halo);
  muzzleFlashPool.push({ active: false, halo, star, starMat, tongue, tongueMat, age: 0, maxLife: 0.03, size: 1, len: 1, rendered: 0 });
}
function getMuzzleFlashStrength(impact) {
  return THREE.MathUtils.clamp(Math.sqrt(Math.max(0, impact) / MUZZLE_FLASH_REF_IMPACT), MUZZLE_FLASH_MIN_S, MUZZLE_FLASH_MAX_S);
}
const _mfLook = new THREE.Vector3();
// pos: 銃口（ワールド）、dir: 撃つ向き（単位ベクトル）、impact: 発射の衝撃力
// 重ライフル（ATR）の衝撃は吹き飛ばすために強くしたが、発射炎の大きさは元のまま
function getMuzzleFlashImpact(w) { return w === WEAPONS.ATR ? MUZZLE_FLASH_REF_IMPACT : w.impactForce || 0; }
function spawnMuzzleFlash(pos, dir, impact) {
  const s = getMuzzleFlashStrength(impact);
  const fl = muzzleFlashPool[muzzleFlashCursor];
  muzzleFlashCursor = (muzzleFlashCursor + 1) % MAX_MUZZLE_FLASHES;
  fl.active = true;
  fl.age = 0;
  fl.rendered = 0;
  fl.maxLife = MUZZLE_FLASH_LIFE + s * MUZZLE_FLASH_LIFE_PER_S;
  fl.size = (MUZZLE_FLASH_SIZE + s * MUZZLE_FLASH_SIZE_PER_S) * MUZZLE_FLASH_SCALE;
  fl.len = (MUZZLE_FLASH_TONGUE_LEN + s * MUZZLE_FLASH_TONGUE_LEN_PER_S) * MUZZLE_FLASH_SCALE;
  fl.size *= 0.85 + fxRandom() * 0.3;    // 毎回少しずつ形を変える
  fl.len *= 0.85 + fxRandom() * 0.3;
  fl.starMat.rotation = fxRandom() * Math.PI;
  fl.star.position.copy(pos);
  fl.halo.position.copy(pos);
  fl.tongue.position.copy(pos);
  _mfLook.copy(pos).add(dir);
  fl.tongue.lookAt(_mfLook);
  fl.tongue.rotateZ(fxRandom() * Math.PI);
  fl.star.visible = fl.tongue.visible = fl.halo.visible = true;
  if (s >= MUZZLE_FLASH_LIGHT_MIN_S && !worldFxMuted) startExplosionLight(pos, 4 * s, MUZZLE_FLASH_LIGHT);
  updateMuzzleFlash(fl, 0);
  // まっすぐ飛ぶ短い光の筋（重力・抵抗なし。頭が白熱、尾が橙）
  const groundY = getGroundHeightAt(pos.x, pos.z);
  const n = Math.round(3 + 7 * s);
  for (let i = 0; i < n; i++) {
    if (frictionSparks.length >= MAX_FRICTION_SPARKS) frictionSparks.shift();
    const cone = 0.22;
    let vx = dir.x + (fxRandom() - 0.5) * 2 * cone;
    let vy = dir.y + (fxRandom() - 0.5) * 2 * cone;
    let vz = dir.z + (fxRandom() - 0.5) * 2 * cone;
    const l = Math.hypot(vx, vy, vz) || 1;
    const speed = (40 + fxRandom() * 40) * (0.7 + 0.5 * s);
    vx = vx / l * speed; vy = vy / l * speed; vz = vz / l * speed;
    const maxLife = (0.014 + fxRandom() * 0.02) * (0.85 + 0.3 * s);
    frictionSparks.push({
      x: pos.x, y: pos.y, z: pos.z, vx, vy, vz,
      ox: pos.x, oy: pos.y, oz: pos.z,
      groundY,
      heat: 1.0,
      width: (0.02 + fxRandom() * 0.016) * (0.8 + 0.6 * s),
      streakScale: 0.03,
      noGravity: true,
      waitRender: true,
      life: maxLife,
      maxLife
    });
  }
  return fl;
}
// 出た瞬間が一番明るく大きい。光芒は少し開き、炎の舌は少し伸びながら急に消える
function updateMuzzleFlash(fl, dt) {
  if (fl.rendered > 0) fl.age += dt;   // まだ一度も描かれていなければ歳を取らない（最初のフレームは必ず最大で見える）
  if (fl.age >= fl.maxLife) { fl.active = false; fl.star.visible = fl.tongue.visible = fl.halo.visible = false; return; }
  const t = fl.age / fl.maxLife;
  const fade = Math.pow(1 - t, 2.5);
  const sc = fl.size * (1 + 0.25 * t);
  fl.star.scale.set(sc, sc, 1);
  fl.starMat.opacity = fade * fxGain(MUZZLE_FLASH_GAIN);
  // にじむ光の板は、地面で直線に切れないよう少しカメラへ寄せて描く（見かけの大きさは変えない）
  const cam = fxCamMatrix.elements, hs = sc * MUZZLE_FLASH_HALO[0];
  _mfLook.set(cam[12], cam[13], cam[14]).sub(fl.star.position);
  const far = _mfLook.length(), near = Math.min(hs * 0.45, far * 0.5);
  fl.halo.position.copy(fl.star.position).addScaledVector(_mfLook, near / Math.max(1e-3, far));
  fl.halo.scale.setScalar(hs * (far > 1e-3 ? 1 - near / far : 1));
  fl.halo.material.opacity = fade * MUZZLE_FLASH_HALO[1] * (POST_FX.on ? 0.55 : 1);
  const len = fl.len * (1 + 0.35 * t);
  const wid = len * MUZZLE_FLASH_TONGUE_WIDTH * (1 - 0.3 * t);
  fl.tongue.scale.set(wid, wid, len);
  fl.tongueMat.opacity = fade * fxGain(MUZZLE_FLASH_GAIN);
}
// 描画の直後に呼ぶ（17-main-loop.js）: 描かれたマズルフラッシュと光の筋を「描かれた」にする
function markMuzzleFlashesRendered() {
  for (let i = 0; i < MAX_MUZZLE_FLASHES; i++) {
    const fl = muzzleFlashPool[i];
    if (fl.active) fl.rendered++;
  }
  for (let i = 0; i < frictionSparks.length; i++) {
    if (frictionSparks[i].waitRender) frictionSparks[i].waitRender = false;
  }
}
function updateMuzzleFlashes(dt) {
  for (let i = 0; i < MAX_MUZZLE_FLASHES; i++) {
    const fl = muzzleFlashPool[i];
    if (fl.active) updateMuzzleFlash(fl, dt);
  }
}

function spawnFrictionSparkParticle(fx, fy, fz, slipDirX, slipDirZ, frictionNorm, sideSign = 1) {
  if (frictionSparks.length >= MAX_FRICTION_SPARKS) {
    frictionSparks.shift();
  }
  const fanBias = sideSign * (0.14 + fxRandom() * 0.28);
  const backAngle = Math.atan2(-slipDirZ, -slipDirX) + fanBias + (fxRandom() - 0.5) * 0.95;
  const backOffset = 0.36 + frictionNorm * 0.42;
  const isLongFlyer = fxRandom() < 0.14;
  const speed = (4.6 + frictionNorm * 12.2) * (isLongFlyer ? (1.05 + fxRandom() * 0.28) : (0.55 + fxRandom() * 0.65));
  const upSpeed = (1.6 + frictionNorm * 4.8) * (0.45 + fxRandom() * 0.8) * FX_SPARK_UP_SCALE;
  const maxLife = (isLongFlyer ? 0.15 : 0.095) + fxRandom() * (0.12 + frictionNorm * 0.13);
  frictionSparks.push({
    x: fx - slipDirX * backOffset + (fxRandom() - 0.5) * 0.14,
    y: fy + 0.03 + fxRandom() * 0.06,
    z: fz - slipDirZ * backOffset + (fxRandom() - 0.5) * 0.14,
    vx: Math.cos(backAngle) * speed,
    vy: upSpeed,
    vz: Math.sin(backAngle) * speed,
    groundY: fy,
    heat: THREE.MathUtils.clamp(0.68 + frictionNorm * 0.32 + fxRandom() * 0.15, 0.65, 1.0),
    width: (0.024 + frictionNorm * 0.028) * (isLongFlyer ? 1.08 : (0.72 + fxRandom() * 0.28)),
    streakScale: (0.022 + frictionNorm * 0.024) * (isLongFlyer ? 1.12 : 1.0),
    life: maxLife,
    maxLife
  });
}

function spawnFrictionDirtClod(fx, fy, fz, slipDirX, slipDirZ, frictionNorm, dustHex, sideSign = 1) {
  if (frictionClods.length >= MAX_FRICTION_CLODS) {
    frictionClods.shift();
  }
  const fanBias = sideSign * (0.18 + fxRandom() * 0.36);
  const backAngle = Math.atan2(-slipDirZ, -slipDirX) + fanBias + (fxRandom() - 0.5) * 1.0;
  const speed = (3.0 + frictionNorm * 8.6) * (0.55 + fxRandom() * 0.7);
  const upSpeed = (2.2 + frictionNorm * 5.2) * (0.55 + fxRandom() * 0.75);
  const maxLife = 0.22 + fxRandom() * (0.18 + frictionNorm * 0.16);
  const c = new THREE.Color(dustHex);
  const shade = 0.55 + fxRandom() * 0.38;
  frictionClods.push({
    x: fx + (fxRandom() - 0.5) * 0.26,
    y: fy + 0.06 + fxRandom() * 0.10,
    z: fz + (fxRandom() - 0.5) * 0.26,
    vx: Math.cos(backAngle) * speed,
    vy: upSpeed,
    vz: Math.sin(backAngle) * speed,
    groundY: fy,
    size: (0.048 + frictionNorm * 0.065) * (0.75 + fxRandom() * 0.5),
    angle: fxRandom() * Math.PI * 2,
    spin: (fxRandom() - 0.5) * 11.0,
    r: Math.min(1, c.r * shade),
    g: Math.min(1, c.g * shade),
    b: Math.min(1, c.b * shade),
    life: maxLife,
    maxLife
  });
}

function spawnFrictionDustPuff(fx, fy, fz, slipDirX, slipDirZ, frictionNorm, dustHex, sideSign = 1) {
  const puff = frictionDustPool[frictionDustCursor];
  frictionDustCursor = (frictionDustCursor + 1) % MAX_FRICTION_DUST;

  const fanBias = sideSign * (0.2 + fxRandom() * 0.36);
  const backAngle = Math.atan2(-slipDirZ, -slipDirX) + fanBias + (fxRandom() - 0.5) * 1.1;
  const outSpeed = (1.6 + frictionNorm * 5.8) * (0.55 + fxRandom() * 0.7);

  puff.active = true;
  puff.x = fx + (fxRandom() - 0.5) * 0.36;
  puff.y = fy + 0.16 + fxRandom() * 0.18;
  puff.z = fz + (fxRandom() - 0.5) * 0.36;
  puff.vx = Math.cos(backAngle) * outSpeed;
  puff.vy = (1.0 + frictionNorm * 2.4 + fxRandom() * 1.0) * FX_SMOKE_UP_SCALE;
  puff.vz = Math.sin(backAngle) * outSpeed;
  puff.startSize = (0.45 + frictionNorm * 0.55) * (0.8 + fxRandom() * 0.35);
  puff.endSize = puff.startSize + (1.15 + frictionNorm * 2.25) * (0.8 + fxRandom() * 0.38);
  puff.baseOpacity = THREE.MathUtils.clamp(0.18 + frictionNorm * 0.26, 0.16, 0.44);
  puff.spin = (fxRandom() - 0.5) * 2.6;
  puff.age = 0;
  puff.maxLife = 0.36 + frictionNorm * 0.36 + fxRandom() * 0.18;

  puff.mat.color.setHex(dustHex);
  const jitter = 0.88 + fxRandom() * 0.24;
  puff.mat.color.r = Math.min(1, puff.mat.color.r * jitter);
  puff.mat.color.g = Math.min(1, puff.mat.color.g * jitter);
  puff.mat.color.b = Math.min(1, puff.mat.color.b * jitter);
  puff.mat.rotation = fxRandom() * Math.PI * 2;
  puff.mat.opacity = puff.baseOpacity * 0.6;
  puff.sprite.position.set(puff.x, puff.y, puff.z);
  puff.sprite.scale.set(puff.startSize, puff.startSize, 1);
  puff.sprite.visible = true;
}

function emitMechGroundFriction(actor, pos, vel, yaw, isGrounded, muFactor, stateBonus, landingImpactVy, dt) {
  if (dt <= 0) return;
  const vx = vel.x;
  const vz = vel.z;
  const prevVx = Number.isFinite(actor.prevVelX) ? actor.prevVelX : vx;
  const prevVz = Number.isFinite(actor.prevVelZ) ? actor.prevVelZ : vz;
  const dvx = (vx - prevVx) / dt;
  const dvz = (vz - prevVz) / dt;
  actor.prevVelX = vx;
  actor.prevVelZ = vz;

  if (!isGrounded) {
    actor.frictionSparkAcc = 0;
    actor.frictionDustAcc = 0;
    return;
  }

  const horizSpeed = Math.hypot(vx, vz);
  const decelMag = Math.min(125.0, Math.hypot(dvx, dvz));
  const justLanded = landingImpactVy > 1.4;

  if (horizSpeed < 1.2 && (!justLanded || horizSpeed < 0.5)) {
    return;
  }

  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const latSpeed = Math.abs(vx * rightX + vz * rightZ);
  const lateralFactor = 1.0 + 0.7 * (latSpeed / (horizSpeed + 0.05));
  const mu = Math.max(0.3, muFactor) * stateBonus;
  const landingMul = justLanded ? (1.35 + Math.min(1.6, landingImpactVy * 0.14)) : 1.0;

  const slipTerm = Math.max(0, horizSpeed - 1.2) * (2.2 * mu) * lateralFactor;
  const shearTerm = horizSpeed > 0.9 ? decelMag * 0.3 * mu : 0;
  const frictionPower = (slipTerm + shearTerm) * landingMul;
  if (frictionPower <= 0.6) return;

  const frictionNorm = THREE.MathUtils.clamp(frictionPower / 90.0, 0.06, 1.0);
  const slipDirX = horizSpeed > 0.2 ? vx / horizSpeed : -Math.sin(yaw);
  const slipDirZ = horizSpeed > 0.2 ? vz / horizSpeed : -Math.cos(yaw);

  const footOffsets = [-0.36, 0.36].map((v) => v * getUnitCoreY(actor) / TORSO_CORE_Y);   // 足の開き（機体の大きさに合わせる）
  // 撃破されて倒れた体は、足ではなく、床に触れている所から出す（05f の noteWreckTouch）
  const touch = actor.isDestroyed && actor.wreckTouch && actor.wreckTouch.length ? actor.wreckTouch : null;
  for (let f = 0; f < 2; f++) {
    const side = footOffsets[f];
    const sideSign = side < 0 ? -1 : 1;
    const c = touch && touch[f % touch.length];
    const fx = pos.x + (c ? c.x : rightX * side);
    const fz = pos.z + (c ? c.z : rightZ * side);
    const fy = pos.y;
    const surf = getSurfaceInfoAt(fx, fy, fz);

    if (surf.kind === 'HARD') {
      const sparkRatePerFoot = frictionPower * 0.95;
      actor.frictionSparkAcc = (actor.frictionSparkAcc || 0) + sparkRatePerFoot * dt;
      const emitCount = Math.min(8, Math.floor(actor.frictionSparkAcc));
      actor.frictionSparkAcc -= emitCount;
      for (let k = 0; k < emitCount; k++) {
        spawnFrictionSparkParticle(fx, fy, fz, slipDirX, slipDirZ, frictionNorm, sideSign);
      }
      if (emitCount > 0 && (frictionNorm > 0.35 || justLanded) && fxRandom() < (0.22 + frictionNorm * 0.32)) {
        spawnFrictionFootFlash(fx, fy, fz, frictionNorm);
      }
    } else {
      const dustRatePerFoot = frictionPower * 0.38;
      actor.frictionDustAcc = (actor.frictionDustAcc || 0) + dustRatePerFoot * dt;
      const emitCount = Math.min(4, Math.floor(actor.frictionDustAcc));
      actor.frictionDustAcc -= emitCount;
      for (let k = 0; k < emitCount; k++) {
        spawnFrictionDustPuff(fx, fy, fz, slipDirX, slipDirZ, frictionNorm, surf.dustHex, sideSign);
        if (fxRandom() < 0.45 + frictionNorm * 0.35) {
          spawnFrictionDirtClod(fx, fy, fz, slipDirX, slipDirZ, frictionNorm, surf.dustHex, sideSign);
        }
      }
    }
  }
}

function updateGroundFrictionEffects(dt) {
  updateMuzzleFlashes(dt);
  const camX = camera.position.x;
  const camY = camera.position.y;
  const camZ = camera.position.z;

  let sparkVertCursor = 0;
  for (let i = frictionSparks.length - 1; i >= 0; i--) {
    const sp = frictionSparks[i];
    if (!sp.waitRender) sp.life -= dt;   // マズルフラッシュの光の筋は、最初に描かれるまで寿命を減らさない
    if (sp.life <= 0) {
      frictionSparks.splice(i, 1);
      continue;
    }
    if (!sp.noGravity) {   // マズルフラッシュの光の筋は重力・抵抗なしで直進する
      sp.vy -= 24.0 * dt;
      const drag = Math.exp(-2.4 * dt);
      sp.vx *= drag;
      sp.vz *= drag;
    }
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    sp.z += sp.vz * dt;

    const floorY = Math.max(sp.groundY, getGroundHeightAt(sp.x, sp.z)) + 0.025;
    if (sp.y < floorY && sp.vy < 0) {
      sp.y = floorY;
      sp.vy = -sp.vy * (0.46 + fxRandom() * 0.16);
      sp.vx *= 0.82;
      sp.vz *= 0.82;
    }

    const lifeRatio = THREE.MathUtils.clamp(sp.life / sp.maxLife, 0, 1);
    const tailDt = sp.streakScale * (0.55 + 0.65 * lifeRatio);
    let dx = sp.vx * tailDt;
    let dy = sp.vy * tailDt;
    let dz = sp.vz * tailDt;
    if (sp.ox !== undefined) {
      // 銃口から出た光の筋は、尾が銃口より後ろへ伸びない（出た直後に機体側へ筋が伸びて見えないように）
      const go = Math.hypot(sp.x - sp.ox, sp.y - sp.oy, sp.z - sp.oz);
      const tl = Math.hypot(dx, dy, dz);
      if (tl > go && tl > 1e-6) { const k = Math.max(0.05, go) / tl; dx *= k; dy *= k; dz *= k; }
    }
    const segLen = Math.hypot(dx, dy, dz);
    if (segLen < 0.03) {
      dy = 0.03;
    }
    const tx = sp.x - dx;
    const ty = Math.max(floorY, sp.y - dy);
    const tz = sp.z - dz;

    // カメラ視線と火花ベクトルからリボン横幅ベクトルを算出
    const sdx = sp.x - tx;
    const sdy = sp.y - ty;
    const sdz = sp.z - tz;
    const vxCam = camX - sp.x;
    const vyCam = camY - sp.y;
    const vzCam = camZ - sp.z;

    let rx = sdy * vzCam - sdz * vyCam;
    let ry = sdz * vxCam - sdx * vzCam;
    let rz = sdx * vyCam - sdy * vxCam;
    const rLen = Math.hypot(rx, ry, rz);
    if (rLen > 1e-5) {
      rx /= rLen;
      ry /= rLen;
      rz /= rLen;
    } else {
      rx = 0;
      ry = 1;
      rz = 0;
    }

    const wHead = sp.width * (0.45 + 0.55 * lifeRatio);
    const wTail = wHead * 0.22;

    const hLx = sp.x - rx * wHead, hLy = sp.y - ry * wHead, hLz = sp.z - rz * wHead;
    const hRx = sp.x + rx * wHead, hRy = sp.y + ry * wHead, hRz = sp.z + rz * wHead;
    const tRx = tx + rx * wTail,   tRy = ty + ry * wTail,   tRz = tz + rz * wTail;
    const tLx = tx - rx * wTail,   tLy = ty - ry * wTail,   tLz = tz - rz * wTail;

    const base = sparkVertCursor * 3;
    // Triangle 1: hL, hR, tR
    frictionSparkPositions[base]      = hLx; frictionSparkPositions[base + 1]  = hLy; frictionSparkPositions[base + 2]  = hLz;
    frictionSparkPositions[base + 3]  = hRx; frictionSparkPositions[base + 4]  = hRy; frictionSparkPositions[base + 5]  = hRz;
    frictionSparkPositions[base + 6]  = tRx; frictionSparkPositions[base + 7]  = tRy; frictionSparkPositions[base + 8]  = tRz;
    // Triangle 2: hL, tR, tL
    frictionSparkPositions[base + 9]  = hLx; frictionSparkPositions[base + 10] = hLy; frictionSparkPositions[base + 11] = hLz;
    frictionSparkPositions[base + 12] = tRx; frictionSparkPositions[base + 13] = tRy; frictionSparkPositions[base + 14] = tRz;
    frictionSparkPositions[base + 15] = tLx; frictionSparkPositions[base + 16] = tLy; frictionSparkPositions[base + 17] = tLz;

    const bright = Math.pow(lifeRatio, 0.45) * (1.08 + 0.34 * sp.heat);
    const hRCol = Math.min(1.0, 1.0 * bright);
    const hGCol = Math.min(1.0, (0.82 + 0.18 * sp.heat) * bright);
    const hBCol = Math.min(1.0, (0.48 + 0.48 * sp.heat * lifeRatio) * bright);

    const tailBright = bright * 0.8;
    const tRCol = Math.min(1.0, 1.0 * tailBright);
    const tGCol = Math.min(1.0, 0.42 * tailBright);
    const tBCol = Math.min(1.0, 0.08 * tailBright);

    // Triangle 1 colors (hL, hR, tR)
    frictionSparkColors[base]      = hRCol; frictionSparkColors[base + 1]  = hGCol; frictionSparkColors[base + 2]  = hBCol;
    frictionSparkColors[base + 3]  = hRCol; frictionSparkColors[base + 4]  = hGCol; frictionSparkColors[base + 5]  = hBCol;
    frictionSparkColors[base + 6]  = tRCol; frictionSparkColors[base + 7]  = tGCol; frictionSparkColors[base + 8]  = tBCol;
    // Triangle 2 colors (hL, tR, tL)
    frictionSparkColors[base + 9]  = hRCol; frictionSparkColors[base + 10] = hGCol; frictionSparkColors[base + 11] = hBCol;
    frictionSparkColors[base + 12] = tRCol; frictionSparkColors[base + 13] = tGCol; frictionSparkColors[base + 14] = tBCol;
    frictionSparkColors[base + 15] = tRCol; frictionSparkColors[base + 16] = tGCol; frictionSparkColors[base + 17] = tBCol;

    sparkVertCursor += 6;
  }

  frictionSparkGeo.setDrawRange(0, sparkVertCursor);
  if (sparkVertCursor > 0) {
    frictionSparkGeo.attributes.position.needsUpdate = true;
    frictionSparkGeo.attributes.color.needsUpdate = true;
    frictionSparkLines.visible = true;
  } else {
    frictionSparkLines.visible = false;
  }

  // 足元アークフラッシュの更新
  for (let i = 0; i < MAX_FRICTION_FLASHES; i++) {
    const fl = frictionFlashPool[i];
    if (!fl.active) continue;
    fl.age += dt;
    if (fl.age >= fl.maxLife) {
      fl.active = false;
      fl.sprite.visible = false;
      continue;
    }
    const t = fl.age / fl.maxLife;
    const fade = Math.pow(1.0 - t, 1.5);
    const s = fl.baseSize * (0.85 + 0.55 * t);
    fl.sprite.scale.set(s * 1.4, s * 0.85, 1);
    fl.mat.opacity = fl.baseOpacity * fade;
  }

  // 土塊・砂利飛散パーティクルの更新
  let clodVertCursor = 0;
  const camRightX = fxCamMatrix.elements[0];
  const camRightY = fxCamMatrix.elements[1];
  const camRightZ = fxCamMatrix.elements[2];
  const camUpX = fxCamMatrix.elements[4];
  const camUpY = fxCamMatrix.elements[5];
  const camUpZ = fxCamMatrix.elements[6];

  for (let i = frictionClods.length - 1; i >= 0; i--) {
    const cl = frictionClods[i];
    cl.life -= dt;
    if (cl.life <= 0) {
      frictionClods.splice(i, 1);
      continue;
    }
    cl.vy -= 25.0 * dt;
    const drag = Math.exp(-2.2 * dt);
    cl.vx *= drag;
    cl.vz *= drag;
    cl.x += cl.vx * dt;
    cl.y += cl.vy * dt;
    cl.z += cl.vz * dt;
    cl.angle += cl.spin * dt;

    const floorY = Math.max(cl.groundY, getGroundHeightAt(cl.x, cl.z)) + 0.03;
    if (cl.y < floorY && cl.vy < 0) {
      cl.y = floorY;
      cl.vy = -cl.vy * 0.32;
      cl.vx *= 0.65;
      cl.vz *= 0.65;
    }

    const lifeRatio = THREE.MathUtils.clamp(cl.life / cl.maxLife, 0, 1);
    const sz = cl.size * (0.45 + 0.55 * lifeRatio);
    const cosA = Math.cos(cl.angle) * sz;
    const sinA = Math.sin(cl.angle) * sz;

    const ux = camRightX * cosA + camUpX * sinA;
    const uy = camRightY * cosA + camUpY * sinA;
    const uz = camRightZ * cosA + camUpZ * sinA;
    const vx = -camRightX * sinA * 0.72 + camUpX * cosA * 0.72;
    const vy = -camRightY * sinA * 0.72 + camUpY * cosA * 0.72;
    const vz = -camRightZ * sinA * 0.72 + camUpZ * cosA * 0.72;

    const p0x = cl.x - ux - vx, p0y = cl.y - uy - vy, p0z = cl.z - uz - vz;
    const p1x = cl.x + ux - vx, p1y = cl.y + uy - vy, p1z = cl.z + uz - vz;
    const p2x = cl.x + ux + vx, p2y = cl.y + uy + vy, p2z = cl.z + uz + vz;
    const p3x = cl.x - ux + vx, p3y = cl.y - uy + vy, p3z = cl.z - uz + vz;

    const base = clodVertCursor * 3;
    frictionClodPositions[base]      = p0x; frictionClodPositions[base + 1]  = p0y; frictionClodPositions[base + 2]  = p0z;
    frictionClodPositions[base + 3]  = p1x; frictionClodPositions[base + 4]  = p1y; frictionClodPositions[base + 5]  = p1z;
    frictionClodPositions[base + 6]  = p2x; frictionClodPositions[base + 7]  = p2y; frictionClodPositions[base + 8]  = p2z;
    frictionClodPositions[base + 9]  = p0x; frictionClodPositions[base + 10] = p0y; frictionClodPositions[base + 11] = p0z;
    frictionClodPositions[base + 12] = p2x; frictionClodPositions[base + 13] = p2y; frictionClodPositions[base + 14] = p2z;
    frictionClodPositions[base + 15] = p3x; frictionClodPositions[base + 16] = p3y; frictionClodPositions[base + 17] = p3z;

    for (let v = 0; v < 6; v++) {
      const cb = base + v * 3;
      const vShade = v % 2 === 0 ? 1.0 : 0.76;
      frictionClodColors[cb]     = cl.r * vShade;
      frictionClodColors[cb + 1] = cl.g * vShade;
      frictionClodColors[cb + 2] = cl.b * vShade;
    }
    clodVertCursor += 6;
  }

  frictionClodGeo.setDrawRange(0, clodVertCursor);
  if (clodVertCursor > 0) {
    frictionClodGeo.attributes.position.needsUpdate = true;
    frictionClodGeo.attributes.color.needsUpdate = true;
    frictionClodMesh.visible = true;
  } else {
    frictionClodMesh.visible = false;
  }

  // 土煙スプライトの更新（摩擦の土煙と爆発の砂煙）
  stepDustPuffs(frictionDustPool, dt);
  stepDustPuffs(blastDustPool, dt);
}

// 土煙スプライトの動き：空気抵抗で失速しながら膨らみ、薄れて消える
// 薄れきった土煙（不透明度 DUST_PUFF_CULL_OPACITY 未満）は寿命の前でも消す。ほとんど見えないのに、
// 大きく広がったスプライトが何枚も重なって画面を覆い、描画が数倍重くなっていたため
const DUST_PUFF_CULL_OPACITY = 0.025;
function stepDustPuffs(pool, dt) {
  for (let i = 0; i < pool.length; i++) {
    const puff = pool[i];
    if (!puff.active) continue;
    puff.age += dt;
    if (puff.age >= puff.maxLife) {
      puff.active = false;
      puff.sprite.visible = false;
      continue;
    }
    const t = puff.age / puff.maxLife;
    const airDrag = Math.exp(-2.8 * dt);
    puff.vx *= airDrag;
    puff.vz *= airDrag;
    puff.vy *= Math.exp(-1.5 * dt);
    puff.x += puff.vx * dt;
    puff.y += puff.vy * dt;
    puff.z += puff.vz * dt;

    const easeOut = 1.0 - Math.pow(1.0 - t, 2.3);
    const curSize = THREE.MathUtils.lerp(puff.startSize, puff.endSize, easeOut);
    const fadeIn = Math.min(1.0, t / 0.10);
    const fadeOut = Math.pow(1.0 - t, 1.45);

    puff.sprite.position.set(puff.x, puff.y, puff.z);
    puff.sprite.scale.set(curSize * 1.08, curSize * 0.88, 1);
    puff.mat.rotation += puff.spin * dt;
    puff.mat.opacity = puff.baseOpacity * fadeIn * fadeOut;
    if (t > 0.3 && puff.mat.opacity < DUST_PUFF_CULL_OPACITY) {
      puff.active = false;
      puff.sprite.visible = false;
    }
  }
}

function clearGroundFrictionEffects() {
  frictionSparks.length = 0;
  frictionSparkGeo.setDrawRange(0, 0);
  frictionSparkLines.visible = false;

  frictionClods.length = 0;
  frictionClodGeo.setDrawRange(0, 0);
  frictionClodMesh.visible = false;

  for (let i = 0; i < MAX_FRICTION_FLASHES; i++) {
    const fl = frictionFlashPool[i];
    fl.active = false;
    fl.sprite.visible = false;
  }
  for (const fl of muzzleFlashPool) { fl.active = false; fl.star.visible = fl.tongue.visible = fl.halo.visible = false; }
  for (const puff of frictionDustPool.concat(blastDustPool)) {
    puff.active = false;
    puff.sprite.visible = false;
  }
}

function disposeGroundFrictionEffects() {
  clearGroundFrictionEffects();
  scene.remove(frictionSparkLines);
  frictionSparkGeo.dispose();
  frictionSparkMat.dispose();

  scene.remove(frictionClodMesh);
  frictionClodGeo.dispose();
  frictionClodMat.dispose();

  for (let i = 0; i < MAX_FRICTION_FLASHES; i++) {
    scene.remove(frictionFlashPool[i].sprite);
    frictionFlashPool[i].mat.dispose();
  }
  for (const fl of muzzleFlashPool) { scene.remove(fl.star); scene.remove(fl.tongue); scene.remove(fl.halo); fl.halo.material.dispose(); fl.starMat.dispose(); fl.tongueMat.dispose(); }
  muzzleStarTex.dispose(); muzzleTongueTex.dispose(); muzzleHaloTex.dispose();
  frictionFlashTex.dispose();

  for (const puff of frictionDustPool.concat(blastDustPool)) {
    scene.remove(puff.sprite);
    puff.mat.dispose();
  }
  frictionDustTex.dispose();
}
