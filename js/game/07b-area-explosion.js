// ============================================================================
// 07b-area-explosion.js
// ゲーム共通の範囲爆発エフェクト（撃破された機体の爆発・手榴弾・重砲弾など、範囲ダメージを伴う爆発はすべてこれ）
//
//   spawnAreaExplosion(center, radius, { accentHex, sound })   sound: 専用の爆発音の名前（10b。無ければ 'explosion'）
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
const AREA_EXPLOSION_FLASH_LIFE = 0.2;      // 閃光が消えるまで（秒）
const AREA_SONIC_BOOM_LIFE = 0.3;           // 爆発のソニックブームが消えるまで（秒）
const AREA_SONIC_BOOM_RADIUS = 2.6;         // 広がり終わりの半径（爆発の半径の何倍）
const AREA_SONIC_BOOM_START = 0.25;         // 広がり始めの半径（爆発の半径の何倍）
const AREA_SONIC_BOOM_COLOR = 0xdcebff;     // 白〜青白
const AREA_EXPLOSION_DEBRIS_VERTICAL = 1.0; // 破片（炎の粒）と火花の上下方向の速さの倍率（1 = 均等な球。球状の爆発範囲と上下の幅を揃える）
const areaFireballGeo = new THREE.SphereGeometry(1.0, 20, 14);
const areaShockRingGeo = new THREE.RingGeometry(0.8, 1.0, 64);
const areaExplosions = [];

// 炎の球: 球を正面から見たときの明るさ（中心ほど明るく芯の色、縁へなめらかに外周の色へ移って透明）を描いた模様の Sprite。
// どこから見ても球に見え、縁の段差が出ない。加算合成なので3層が重なっても境目が目立たない。
// 00186: 以前は専用のシェーダー（ShaderMaterial）で描いていたが、最初の爆発の瞬間に作成に失敗することがあったため、
//        すでに使っている Sprite の仕組みで同じ見た目を出す。
//   centerHex: 中心の色、edgeHex: 縁の色、soft: 縁の透明への落ち方（大きいほど縁が早く消える）
const _areaFireTexCache = new Map();
function getAreaFireTexture(centerHex, edgeHex, soft) {
  const key = `${centerHex}/${edgeHex}/${soft}`;
  let tex = _areaFireTexCache.get(key);
  if (tex) return tex;
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const cc = new THREE.Color(centerHex), ec = new THREE.Color(edgeHex);
  const sm = (x) => x * x * (3 - 2 * x);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (x + 0.5) / S * 2 - 1, dy = (y + 0.5) / S * 2 - 1;
      const d2 = dx * dx + dy * dy;
      const o = (y * S + x) * 4;
      if (d2 >= 1) { img.data[o + 3] = 0; continue; }
      const f = Math.sqrt(1 - d2);             // 球の面の向きと視線の角度（1 = 中心、0 = 縁）
      const t = sm(f);
      const k = t * t;
      img.data[o] = Math.round((ec.r + (cc.r - ec.r) * k) * 255);
      img.data[o + 1] = Math.round((ec.g + (cc.g - ec.g) * k) * 255);
      img.data[o + 2] = Math.round((ec.b + (cc.b - ec.b) * k) * 255);
      img.data[o + 3] = Math.round(Math.pow(t, soft) * 255);
    }
  }
  g.putImageData(img, 0, 0);
  tex = new THREE.CanvasTexture(c);
  _areaFireTexCache.set(key, tex);
  return tex;
}
function makeAreaFireMat(centerHex, edgeHex, soft) {
  return new THREE.SpriteMaterial({ map: getAreaFireTexture(centerHex, edgeHex, soft), transparent: true, opacity: 1.0, blending: THREE.AdditiveBlending, depthWrite: false });
}

// ---- 爆発の光（周囲を照らす）----------------------------------------------------
// 点光源を EXPLOSION_LIGHT_COUNT 個だけ最初から置いておき、ふだんは明るさ 0 で待たせる
// （three.js は光源の数が変わると光の計算の仕組みを作り直し、その瞬間に固まるため。影は付けない＝点光源の影は 6 方向ぶん描くので重い）。
// 爆発のたびに空いている光源（なければ一番古いもの）を使う。光は一瞬で強くなり、白熱→橙→赤へ冷めながら消える。
// あわせて、爆心の下の地面に加算合成の光の円（光源を使わないので軽い）。
// 設定の「開発」タブの「💡 爆発の光」で OFF にすると、光源を場面から外す（重さの比較用。切り替えた瞬間に一度だけ作り直しが起きる）
// 輝度の倍率。加算で重ねる板の不透明度に掛ける（1 を超えると、中心の白熱した部分が広がり、長く光って見える）
const EXPLOSION_GAIN = { outer: 1.35, mid: 1.7, core: 2.2, flash: 2.0, ring: 1.5, light: 1.7 };
const EXPLOSION_LIGHT_COUNT = 2;
const EXPLOSION_LIGHT_LIFE = 0.6;            // 消えるまで（秒）
const EXPLOSION_LIGHT_RISE = 0.03;           // 最大になるまで（秒）
const EXPLOSION_LIGHT_INTENSITY = 6.0;       // 最大の明るさ
const EXPLOSION_LIGHT_RANGE = 5.0;           // 届く距離（爆発の半径の何倍。最低 EXPLOSION_LIGHT_RANGE_MIN m）
const EXPLOSION_LIGHT_RANGE_MIN = 24;
const EXPLOSION_LIGHT_DECAY = 1.5;           // 距離による弱まり方
const EXPLOSION_LIGHT_HOT = new THREE.Color(0xfff1cc);   // 最初の白熱
const EXPLOSION_LIGHT_COOL = new THREE.Color(0xff4a12);  // 消える前の赤橙
const EXPLOSION_GLOW_RADIUS = 2.6;           // 地面の光の円の半径（爆発の半径の何倍）
const EXPLOSION_GLOW_OPACITY = 1.25;
const EXPLOSION_LIGHT_KEY = 'bm.explosionLight.v1';
let explosionLightEnabled = true;
try { explosionLightEnabled = localStorage.getItem(EXPLOSION_LIGHT_KEY) !== 'off'; } catch (_) {}
const explosionLights = [];
for (let i = 0; i < EXPLOSION_LIGHT_COUNT; i++) {
  const light = new THREE.PointLight(0xffb060, 0, EXPLOSION_LIGHT_RANGE_MIN, EXPLOSION_LIGHT_DECAY);
  light.castShadow = false;
  if (explosionLightEnabled) scene.add(light);
  explosionLights.push({ light, age: 0, life: 0, active: false, peak: 0 });
}
function setExplosionLightEnabled(on) {
  explosionLightEnabled = Boolean(on);
  try { localStorage.setItem(EXPLOSION_LIGHT_KEY, explosionLightEnabled ? 'on' : 'off'); } catch (_) {}
  for (const el of explosionLights) {
    el.active = false;
    el.light.intensity = 0;
    if (explosionLightEnabled) scene.add(el.light); else scene.remove(el.light);
  }
  syncExplosionLightButton();
}
function syncExplosionLightButton() {
  const btn = document.getElementById('explosionLightBtn');
  if (!btn) return;
  btn.textContent = explosionLightEnabled ? tx('drawer.explosion_light_on') : tx('drawer.explosion_light_off');
  btn.style.opacity = explosionLightEnabled ? '' : '0.55';
}
{
  const btn = document.getElementById('explosionLightBtn');
  if (btn) btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (typeof MechAudio !== 'undefined') MechAudio.playUiClick();
    setExplosionLightEnabled(!explosionLightEnabled);
  });
  syncExplosionLightButton();
}
// o.gain: 明るさの倍率、o.life: 消えるまで（秒）、o.rise: 最大になるまで（秒）、o.hot・o.cool: 最初と最後の色（THREE.Color）、o.spare: 空いている光源があるときだけ使う（本物の爆発の光を横取りしない）
function startExplosionLight(center, radius, o = {}) {
  if (!explosionLightEnabled || (o.spare && explosionLights.every((x) => x.active))) return;
  let el = explosionLights.find((x) => !x.active);
  if (!el) el = explosionLights.reduce((a, b) => (a.age > b.age ? a : b));
  el.active = true;
  el.age = 0;
  el.life = o.life || EXPLOSION_LIGHT_LIFE;
  el.rise = o.rise || EXPLOSION_LIGHT_RISE;
  el.hot = o.hot || EXPLOSION_LIGHT_HOT; el.cool = o.cool || EXPLOSION_LIGHT_COOL;
  el.peak = EXPLOSION_LIGHT_INTENSITY * THREE.MathUtils.clamp(radius / 7, 0.6, 1.4) * (o.gain ?? fxGain(EXPLOSION_GAIN.light));
  el.light.position.set(center.x, center.y + Math.min(2.5, radius * 0.3), center.z);
  el.light.distance = Math.max(EXPLOSION_LIGHT_RANGE_MIN, radius * EXPLOSION_LIGHT_RANGE);
  el.light.color.copy(el.hot);
  el.light.intensity = 0;
}
function updateExplosionLights(dt) {
  for (const el of explosionLights) {
    if (!el.active) continue;
    el.age += dt;
    if (el.age >= el.life) { el.active = false; el.light.intensity = 0; continue; }
    const rise = Math.min(1, el.age / el.rise);
    const u = Math.max(0, (el.age - el.rise) / (el.life - el.rise));
    el.light.intensity = el.peak * rise * Math.pow(1 - u, 2);
    el.light.color.copy(el.hot).lerp(el.cool, Math.min(1, u * 1.6));
  }
}
// 地面の光の円の模様（中心が明るく、外へなめらかに消える）
const explosionGlowTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,235,190,1)');
  gr.addColorStop(0.3, 'rgba(255,170,80,0.55)');
  gr.addColorStop(0.65, 'rgba(255,100,30,0.18)');
  gr.addColorStop(1, 'rgba(255,60,10,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const explosionGlowGeo = new THREE.PlaneGeometry(2, 2);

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
  playMechSound(opts.sound || 'explosion', center.clone(), opts.sound ? 1 : THREE.MathUtils.clamp(radius / 7, 0.75, 1.25));

  // ---- 炎の球（全周囲に膨らむ）----
  const group = new THREE.Group();
  group.position.copy(center);
  // 外側の炎（中心 橙 → 縁 暗い赤）・中間（黄橙 → 橙）・白熱の芯（白 → 淡い黄）。どれも縁へなめらかに透明になる
  const outerMat = makeAreaFireMat(0xff7424, 0x9c1c06, 0.9);
  const outer = new THREE.Sprite(outerMat);
  group.add(outer);
  const midMat = makeAreaFireMat(0xffb43c, 0xff5a1a, 1.3);
  const mid = new THREE.Sprite(midMat);
  group.add(mid);
  const coreMat = makeAreaFireMat(0xffffff, 0xffd27a, 1.8);
  const core = new THREE.Sprite(coreMat);
  group.add(core);
  // 爆発の砂煙・土煙（renderOrder 3）より後に描く。砂煙に覆われて炎の球が見えなくなっていた（00187）
  outer.renderOrder = mid.renderOrder = core.renderOrder = 4;
  scene.add(group);

  // ---- 閃光 ----
  const flashMat = new THREE.SpriteMaterial({
    map: muzzleHaloTex,      // 十字の筋の無い、なめらかな光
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

  // ---- 周囲を照らす光（点光源）と、地面の光の円 ----
  startExplosionLight(center, radius);
  let glow = null, glowMat = null;
  const glowReach = radius * EXPLOSION_GLOW_RADIUS;
  if (height < glowReach) {
    glowMat = new THREE.MeshBasicMaterial({ map: explosionGlowTex, color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    glow = new THREE.Mesh(explosionGlowGeo, glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(center.x, groundY + 0.08, center.z);
    glow.renderOrder = 5;
    scene.add(glow);
  }

  areaExplosions.push({
    group, outer, outerMat, mid, midMat, core, coreMat,
    flash, flashMat, ring, ringMat, boom, boomInner, glow, glowMat,
    glowStrength: glow ? 1 - Math.max(0, height) / glowReach : 0,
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
  if (fx.glow) {
    scene.remove(fx.glow);
    fx.glowMat.dispose();
  }
}

const AREA_FIRE_FRONT = 0.9;   // 炎の球の板をカメラ側へ寄せる量（半径の何倍）
const _fireToCam = new THREE.Vector3();
function updateAreaExplosions(dt) {
  updateExplosionLights(dt);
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
    // Sprite の模様は直径いっぱいに球を描いているので、大きさは直径（半径 × 2）で渡す
    const rOuter = Math.max(0.2, r * 0.95 * grow), rMid = Math.max(0.2, r * 0.72 * grow);
    const rCore = Math.max(0.15, r * 0.42 * Math.sin(Math.min(1, prog * 1.6) * Math.PI));
    // 炎の球は平らな板なので、爆心に置くと手前の機体・地面・瓦礫に隠れる（球なら手前の半分が見えていた）。
    // 球の手前の面の位置へ、カメラの方向に半径ぶん寄せて描く（00187）
    _fireToCam.copy(camera.position).sub(fx.group.position);
    const camDist = _fireToCam.length();
    if (camDist > 1e-3) _fireToCam.multiplyScalar(1 / camDist);
    const near = (rr) => Math.min(rr * AREA_FIRE_FRONT, camDist * 0.5);
    fx.outer.position.copy(_fireToCam).multiplyScalar(near(rOuter));
    fx.mid.position.copy(_fireToCam).multiplyScalar(near(rMid));
    fx.core.position.copy(_fireToCam).multiplyScalar(near(rCore));
    // 寄せた分だけ手前で大きく見えるので、見かけの大きさが変わらないよう縮める
    const keep = (rr) => (camDist > 1e-3 ? (camDist - near(rr)) / camDist : 1);
    fx.outer.scale.setScalar(2 * rOuter * keep(rOuter));
    fx.outerMat.opacity = Math.pow(1.0 - prog, 1.4) * 0.9 * fxGain(EXPLOSION_GAIN.outer);
    fx.mid.scale.setScalar(2 * rMid * keep(rMid));
    fx.midMat.opacity = Math.pow(1.0 - prog, 1.8) * 0.95 * fxGain(EXPLOSION_GAIN.mid);
    fx.core.scale.setScalar(2 * rCore * keep(rCore));
    fx.coreMat.opacity = Math.pow(1.0 - prog, 2.4) * fxGain(EXPLOSION_GAIN.core);

    const fp = Math.min(1, fx.age / AREA_EXPLOSION_FLASH_LIFE);
    const flashSize = r * (3.8 + 2.0 * fp);
    fx.flash.scale.set(flashSize, flashSize, 1);
    fx.flashMat.opacity = Math.pow(1.0 - fp, 1.5) * fxGain(EXPLOSION_GAIN.flash);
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

    if (fx.glow) {
      // 地面の光の円: 一気に広がり、炎より少し長く残って消える
      const gp = Math.min(1, fx.age / (AREA_EXPLOSION_LIFE * 0.95));
      const gr = Math.max(0.3, r * EXPLOSION_GLOW_RADIUS * (1 - Math.pow(1 - Math.min(1, gp * 3), 3)));
      fx.glow.scale.set(gr, gr, 1);
      fx.glowMat.opacity = fxGain(EXPLOSION_GLOW_OPACITY) * fx.glowStrength * Math.min(1, fx.age / 0.03) * Math.pow(1 - gp, 1.6);
    }

    if (fx.ring) {
      const ringEase = 1.0 - Math.pow(1.0 - prog, 3);
      const rr = Math.max(0.2, fx.groundRadius * 1.15 * ringEase);
      fx.ring.scale.set(rr, rr, 1);
      fx.ringMat.opacity = (1.0 - prog) * 0.95 * fxGain(EXPLOSION_GAIN.ring);
    }
  }
}

function clearAreaExplosions() {
  for (let i = 0; i < areaExplosions.length; i++) disposeAreaExplosion(areaExplosions[i]);
  areaExplosions.length = 0;
  for (const el of explosionLights) { el.active = false; el.light.intensity = 0; }
}

// 起動時に、爆発・粒の材質の描画の仕組み（シェーダー）を先に作っておく（00186）。
// 最初の爆発で粒・光の円・ソニックブームなどの仕組みが一度に作られると、その瞬間に固まる。
// 爆発の光（点光源）の分も含めて、起動のときに作っておく。
(function warmUpExplosionShaders() {
  if (!renderer) return;
  const tmp = new THREE.Group();
  const mats = [makeAreaExplosionMat(0xff7a2a),
    new THREE.MeshBasicMaterial({ map: explosionGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })];
  for (const m of mats) tmp.add(new THREE.Mesh(areaFireballGeo, m));
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: explosionGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  tmp.add(sp);
  tmp.position.set(0, -1000, 0);
  scene.add(tmp);
  const pmVis = particleMesh.visible;
  particleMesh.visible = true;
  try { renderer.compile(scene, camera); } catch (_) {}
  particleMesh.visible = pmVis;
  scene.remove(tmp);
  for (const m of mats) m.dispose();
  sp.material.dispose();
})();
