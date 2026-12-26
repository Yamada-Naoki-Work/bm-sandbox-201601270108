// ============================================================================
// 02c-arena-voxel-city.js
// ボクセル市街地（地形生成・テクスチャ・レイキャスト）
// 主な定義: cellHash, raycastVoxelTerrain, buildVoxelCityArena（見た目は 02h-city-look.js）
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

function cellHash(gx, gz, salt = 0) {
  const v = Math.sin(gx * 127.1 + gz * 311.7 + salt * 74.7) * 43758.5453;
  return v - Math.floor(v);
}


function raycastVoxelTerrain(ray, maxDist) {
  if (!voxelTerrain.enabled || !voxelTerrain.heights) return null;
  const o = ray.origin;
  const d = ray.direction;
  const step = Math.max(0.55, voxelTerrain.cellSize * 0.5);
  let prevT = 0.4;
  let prevAbove = true;

  for (let t = 0.4; t <= maxDist; t += step) {
    const px = o.x + d.x * t;
    const py = o.y + d.y * t;
    const pz = o.z + d.z * t;
    if (Math.abs(px) > voxelTerrain.halfSpan || Math.abs(pz) > voxelTerrain.halfSpan) {
      prevT = t;
      continue;
    }
    const gh = getGroundHeightAt(px, pz);
    if (py <= gh) {
      let lo = prevT;
      let hi = t;
      if (prevAbove) {
        for (let k = 0; k < 6; k++) {
          const mid = 0.5 * (lo + hi);
          const mx = o.x + d.x * mid;
          const my = o.y + d.y * mid;
          const mz = o.z + d.z * mid;
          if (my <= getGroundHeightAt(mx, mz)) hi = mid;
          else lo = mid;
        }
      }
      const hitT = hi;
      const hx = o.x + d.x * hitT;
      const hz = o.z + d.z * hitT;
      const hy = getGroundHeightAt(hx, hz);
      return {
        distance: hitT,
        point: new THREE.Vector3(hx, hy, hz)
      };
    }
    prevT = t;
    prevAbove = true;
  }
  return null;
}

// ---------------------------------------------------------------- 境界の青い壁（見た目だけ）
// 円形の境界に沿った半透明の青い壁。自機から遠い所は完全に透明で、近づくほど見え、最大で不透明度 30%。
// 透明度は壁の各点と自機の水平距離で決める（自機の近くだけが浮かび上がる）。細い格子の線で壁らしさを出す
const BOUNDARY_FIELD_HEIGHT = 60;        // 壁の高さ（m、地面の少し下から）
const BOUNDARY_FIELD_MAX_OPACITY = 0.3;  // 最も近いときの不透明度
const BOUNDARY_FIELD_FULL_DIST = 8;      // この距離（m）以内で最大
const BOUNDARY_FIELD_FADE_DIST = 45;     // この距離（m）より遠いと完全に透明
// 触れたときの波紋: 触れた点から同心円の波が壁の上を広がり、格子の線も一緒に揺れる
const BOUNDARY_RIPPLE_MAX = 6;           // 同時に出る波紋の数（足りないときは一番古いものを使い回す）
const BOUNDARY_RIPPLE_LIFE = 1.3;        // 消えるまで（秒）
const BOUNDARY_RIPPLE_SPEED = 13;        // 波の先頭が広がる速さ（m/秒）
const BOUNDARY_RIPPLE_OPACITY = 0.8;     // 波の山の不透明度（最も強いとき）
const BOUNDARY_RIPPLE_SLIDE_M = 5;       // 壁に沿って滑るとき、この距離（m）ごとに弱い波紋を1つ
const boundaryRipples = Array.from({ length: BOUNDARY_RIPPLE_MAX }, () => new THREE.Vector4(0, 0, -1, 0));   // x: 円周に沿った位置（m）、y: 高さ、z: 経った時間（-1 = 空き）、w: 強さ
let boundaryField = null;                // 今のステージの壁（無いステージでは arenaGroup に付いていない）

// (x, z) の方向の壁の、高さ y の点から波紋を出す。strength は 0〜1
function spawnBoundaryRipple(x, y, z, strength) {
  if (!boundaryField || boundaryField.parent !== arenaGroup || worldFxMuted) return false;
  const slot = boundaryRipples.find((r) => r.z < 0) || boundaryRipples.reduce((a, b) => (a.z >= b.z ? a : b));
  slot.set(Math.atan2(z, x) * boundaryField.userData.radius, y, 0, Math.min(1, strength));
  return true;
}

// 1刻みごと: 波紋の時間を進め、壁に触れたユニットを探す。位置だけで決めるので、対人VS の両端末で同じように出る（見た目だけ）
//   margin: 端からこの距離で止められる（機体は 10-movement-routing.js、地上の敵は 13、ドローンは 11d の値）
function noteBoundaryTouch(u, margin, coreY, dt) {
  const r = Math.hypot(u.pos.x, u.pos.z), gap = ARENA_HALF - r - margin, ang = Math.atan2(u.pos.z, u.pos.x);
  const b = u.boundaryTouch || (u.boundaryTouch = { on: true, r, ang, slide: 0 });   // 現れた瞬間は「触れた」としない
  const vOut = (r - b.r) / dt, along = Math.abs(Math.atan2(Math.sin(ang - b.ang), Math.cos(ang - b.ang))) * r;
  b.r = r; b.ang = ang;
  if (gap > (b.on ? 0.5 : 0.03)) { b.on = false; return; }
  if (!b.on) {
    b.on = true; b.slide = 0;
    spawnBoundaryRipple(u.pos.x, u.pos.y + coreY, u.pos.z, 0.4 + Math.max(0, vOut) / 40);
  } else if ((b.slide += Math.min(along, 2)) >= BOUNDARY_RIPPLE_SLIDE_M) {
    b.slide = 0;
    spawnBoundaryRipple(u.pos.x, u.pos.y + coreY, u.pos.z, 0.3);
  }
}
function updateBoundaryRipples(dt) {
  for (const r of boundaryRipples) if (r.z >= 0 && (r.z += dt) >= BOUNDARY_RIPPLE_LIFE) r.z = -1;
  if (!boundaryField || boundaryField.parent !== arenaGroup) return;
  if (!mech.isDestroyed) noteBoundaryTouch(mech, 2.45, MESSIAH_CORE_Y, dt);
  for (const e of enemies) {
    if (!e.alive) continue;
    if (e.mech) noteBoundaryTouch(e.mech, 2.45, MESSIAH_CORE_Y, dt);
    else noteBoundaryTouch(e, e.kind === 'DRONE' ? 4 : 3, getUnitCoreY(e), dt);
  }
}
function addArenaBoundaryField(radius) {
  const geo = new THREE.CylinderGeometry(radius, radius, BOUNDARY_FIELD_HEIGHT, 256, 1, true);
  geo.translate(0, BOUNDARY_FIELD_HEIGHT / 2 - 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(bmHex('sky-400')) },
      uPlayer: { value: new THREE.Vector3() },
      uMaxOpacity: { value: BOUNDARY_FIELD_MAX_OPACITY },
      uNear: { value: BOUNDARY_FIELD_FULL_DIST },
      uFar: { value: BOUNDARY_FIELD_FADE_DIST },
      uRadius: { value: radius },
      uRipples: { value: boundaryRipples }
    },
    vertexShader: `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform vec3 uColor, uPlayer;
      uniform float uMaxOpacity, uNear, uFar, uRadius;
      uniform vec4 uRipples[${BOUNDARY_RIPPLE_MAX}];
      varying vec3 vWorld;
      void main() {
        vec2 wall = vec2(atan(vWorld.z, vWorld.x) * uRadius, vWorld.y);
        // 波紋: 先頭が広がり、後ろに輪が続いて弱まる。crest = 山の明るさ、bend = 格子の線をずらす量（m）
        float crest = 0.0;
        vec2 bend = vec2(0.0);
        for (int i = 0; i < ${BOUNDARY_RIPPLE_MAX}; i++) {
          vec4 r = uRipples[i];
          if (r.z < 0.0) continue;
          vec2 q = wall - r.xy;
          float turn = 6.2831853 * uRadius;
          q.x -= turn * floor(q.x / turn + 0.5);
          float d = length(q);
          float back = r.z * ${BOUNDARY_RIPPLE_SPEED.toFixed(1)} + 0.6 - d;   // 波の先頭からの遅れ（m）
          if (back < 0.0) continue;
          float f = 1.0 - r.z / ${BOUNDARY_RIPPLE_LIFE.toFixed(2)};
          float amp = r.w * f * f * exp(-back * 0.32) * smoothstep(0.0, 0.5, back) / (1.0 + d * 0.06);
          float w = cos((back - 0.6) * 3.3);
          crest += amp * pow(0.5 + 0.5 * w, 3.0);
          bend += (d > 0.01 ? q / d : vec2(0.0)) * amp * w * 0.9;
        }
        crest = min(crest * 1.5, 1.0);
        float d = distance(vWorld.xz, uPlayer.xz);
        float vis = 1.0 - smoothstep(uNear, uFar, d);
        // 自機より高い所は高さの差でも薄れる（見上げたときに空まで青くならない）
        float above = max(vWorld.y - uPlayer.y, 0.0);
        vis *= 1.0 - smoothstep(uNear, uFar, above);
        if (vis <= 0.0 && crest <= 0.004) discard;
        // 細い格子（約 4m 間隔）。面は薄く、線は濃く。合計は最大値を超えない
        vec2 cell = (wall + bend) / 4.0;
        vec2 g = abs(fract(cell - 0.5) - 0.5) / fwidth(cell);
        float line = 1.0 - clamp(min(g.x, g.y), 0.0, 1.0);
        float a = uMaxOpacity * vis * mix(0.45, 1.0, line);
        a += (${BOUNDARY_RIPPLE_OPACITY.toFixed(2)} - a) * crest;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), crest * 0.55), a);
      }`,
    extensions: { derivatives: true },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false
  });
  const field = new THREE.Mesh(geo, mat);
  field.renderOrder = 10;
  field.userData.radius = radius;
  boundaryField = field;
  for (const r of boundaryRipples) r.z = -1;
  field.onBeforeRender = () => { mat.uniforms.uPlayer.value.copy(mech.pos); };
  arenaGroup.add(field);
}


// ---------------------------------------------------------------- 曇天の夜空
// カメラを中心に付いて回る空の球（霧は使わず、下端を霧の色にそろえてつなぐ）。
// 雲は一枚の高い雲の層として、方向から雲の層の位置を求めて模様を引く。雲の底は街明かりで暖かく、上ほど暗い。ゆっくり流れる
const CITY_SKY_RADIUS = 700;   // カメラの far（760）より内側
const CITY_CLOUD_DRIFT = [0.0035, 0.0012];   // 雲が流れる速さ（模様の単位/秒）
function createCityCloudTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  // 繰り返してもつなぎ目が出ない値ノイズを重ねる
  const noise = (x, y, period, salt) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const h = (ix, iy) => cellHash(((ix % period) + period) % period, ((iy % period) + period) % period, salt);
    const a = h(x0, y0), b = h(x0 + 1, y0), cc = h(x0, y0 + 1), d = h(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (cc - a) * sy + (a - b - cc + d) * sx * sy;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0, amp = 0.5, total = 0;
      for (let o = 0; o < 5; o++) {
        const period = 4 << o;
        v += noise(x / size * period, y / size * period, period, 50 + o) * amp;
        total += amp; amp *= 0.5;
      }
      v /= total;
      const k = (y * size + x) * 4;
      const byte = Math.max(0, Math.min(255, Math.round(v * 255)));
      img.data[k] = img.data[k + 1] = img.data[k + 2] = byte;
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
const CITY_SKY_SUN = 0.42;   // 雲ごしの明るみの強さ（光の色 × 光の強さ × これ）
let citySkyMat = null;      // 空の材質（天候を変えたとき色を差し替える）
let cityWindowMat = null;   // 外周のビルの材質（窓明かりの強さ。02h-city-look.js が入れる）
// 天候を変える（メインメニュー・対人VS の開始の合図から）。市街地・東京を表示中なら、作り直さずに光・霧・空・窓明かりだけ差し替える
function setCityWeather(key, save = true) {
  if (!CITY_WEATHERS[key]) return;
  cityWeather = key;
  if (save) { try { localStorage.setItem(CITY_WEATHER_KEY, key); } catch (_) {} }
  if (!isWeatherArea()) return;
  const w = getCityWeather();
  scene.background.setHex(w.bgHex);
  scene.fog.color.setHex(w.bgHex);
  scene.fog.density = w.fogDensity;
  hemiLight.color.setHex(w.hemiSky);
  hemiLight.groundColor.setHex(w.hemiGround);
  hemiLight.intensity = w.hemiIntensity;
  dirLight.color.setHex(w.dirColor);
  dirLight.intensity = w.dirIntensity;
  if (citySkyMat) {
    citySkyMat.uniforms.uHorizon.value.setHex(w.bgHex);
    citySkyMat.uniforms.uZenith.value.setHex(w.skyZenith);
    citySkyMat.uniforms.uCloudLow.value.setHex(w.cloudLow);
    citySkyMat.uniforms.uCloudHigh.value.setHex(w.cloudHigh);
    citySkyMat.uniforms.uSunCol.value.setHex(w.dirColor).multiplyScalar(w.dirIntensity * CITY_SKY_SUN);
  }
  if (cityWindowMat) cityWindowMat.emissiveIntensity = w.windowLight;
  setTokyoWindowLight(w.windowLight);
}

function addCityNightSky() {
  const cfg = BATTLE_AREAS.VOXEL_CITY;
  const cloudTex = createCityCloudTexture();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uClouds: { value: cloudTex },
      uHorizon: { value: new THREE.Color(cfg.bgHex) },
      uZenith: { value: new THREE.Color(getCityWeather().skyZenith) },
      uCloudLow: { value: new THREE.Color(getCityWeather().cloudLow) },    // 雲の底（地平線寄り。夜は街明かり、夕方は夕日を受ける）
      uCloudHigh: { value: new THREE.Color(getCityWeather().cloudHigh) },  // 頭上の雲
      uSunDir: { value: new THREE.Vector3(35, 68, 25).normalize() },   // 光の来る向き（dirLight と同じ。雲の明るい側・雲ごしの明るみ）
      uSunCol: { value: new THREE.Color(getCityWeather().dirColor).multiplyScalar(getCityWeather().dirIntensity * CITY_SKY_SUN) },
      uDrift: { value: new THREE.Vector2(0, 0) }
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D uClouds;
      uniform vec3 uHorizon, uZenith, uCloudLow, uCloudHigh;
      uniform vec2 uDrift;
      uniform vec3 uSunDir, uSunCol;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(up, 0.45));
        // 雲の層: 方向を高い平面へ投影した位置で模様を引く（地平線ほど細かく遠い）
        vec2 p = d.xz / (d.y + 0.08) * 0.35 + uDrift;
        float n = texture2D(uClouds, p).r * 0.65 + texture2D(uClouds, p * 2.7 + 0.31).r * 0.35;
        float cover = smoothstep(0.30, 0.72, n);
        vec3 cloudCol = mix(uCloudLow, uCloudHigh, smoothstep(0.0, 0.55, up));
        // 雲の濃淡: 光の来る側が薄い所は明るく、厚い所と光の反対側は暗く（のっぺりした一色の雲にしない）
        float toSun = texture2D(uClouds, p + normalize(uSunDir.xz) * 0.035).r;
        float lit = clamp(0.5 + (n - toSun) * 2.6, 0.0, 1.0);
        cloudCol *= mix(0.74, 1.2, lit) * mix(1.0, 0.8, smoothstep(0.55, 0.9, n));
        col = mix(col, cloudCol, cover * 0.92);
        // 雲ごしの明るみ: 光の来る方向の空がぼんやり明るい
        float sunDot = max(dot(d, uSunDir), 0.0);
        col += uSunCol * (pow(sunDot, 8.0) * 0.6 + sunDot * sunDot * 0.22) * (1.0 - cover * 0.35);
        // 地平線付近は霞（霧の色）に溶かす
        col = mix(uHorizon, col, smoothstep(-0.02, 0.16, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false
  });
  citySkyMat = mat;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(CITY_SKY_RADIUS, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  sky.onBeforeRender = (_r, _s, cam) => {
    sky.position.copy(cam.position);
    sky.updateMatrixWorld();
    const t = performance.now() / 1000;
    mat.uniforms.uDrift.value.set(t * CITY_CLOUD_DRIFT[0], t * CITY_CLOUD_DRIFT[1]);
  };
  arenaGroup.add(sky);
}

const CITY_RIM_WALL_HEIGHT = 3.5;   // 外周の壁の高さ（下端は地面の 2m 下なので、地面から約 1.5m）

function buildVoxelCityArena() {
  const cfg = BATTLE_AREAS.VOXEL_CITY;
  ARENA_HALF = cfg.halfSize;
  ARENA_CIRCLE = true;   // 市街地は円形（動ける範囲と外周の壁は半径 halfSize の円。円の外も地面と瓦礫は描く）

  const cellSize = 1.2;
  const gridCount = 410;
  const halfSpan = (gridCount * cellSize) / 2;
  const yStep = 0.3;
  const heights = new Float32Array(gridCount * gridCount);
  const cellMats = new Uint8Array(gridCount * gridCount);

  voxelTerrain.enabled = true;
  voxelTerrain.cellSize = cellSize;
  voxelTerrain.gridCount = gridCount;
  voxelTerrain.halfSpan = halfSpan;
  voxelTerrain.heights = heights;
  voxelTerrain.cellMats = cellMats;

  const cityBuildings = [
    { x: -42, z: -42, w: 19.2, h: 16.8, d: 19.2, color: 0x333b47, ember: true },
    { x: 42,  z: -42, w: 16.8, h: 21.6, d: 20.4, color: 0x3c3937 },
    { x: -44, z: 42,  w: 20.4, h: 14.4, d: 16.8, color: 0x2f3742 },
    { x: 44,  z: 42,  w: 19.2, h: 19.2, d: 19.2, color: 0x373c44, ember: true },

    { x: -24, z: -26, w: 10.8, h: 6.0,  d: 9.6,  color: 0x3b4048 },
    { x: 25,  z: -24, w: 9.6,  h: 7.2,  d: 10.8, color: 0x3e3b38 },
    { x: -25, z: 24,  w: 9.6,  h: 4.8,  d: 9.6,  color: 0x343a44 },
    { x: 24,  z: 25,  w: 10.8, h: 6.0,  d: 8.4,  color: 0x3c3734 },
    { x: -60, z: -18, w: 12.0, h: 6.0,  d: 9.6,  color: 0x353b45 },
    { x: 60,  z: 18,  w: 9.6,  h: 4.8,  d: 12.0, color: 0x3d3835 },
    { x: -22, z: -64, w: 10.8, h: 7.2,  d: 9.6,  color: 0x323943 },
    { x: 24,  z: -66, w: 9.6,  h: 6.0,  d: 10.8, color: 0x3a3633 },

    { x: -78, z: -36, w: 16.8, h: 13.2, d: 21.6, color: 0x3c3633 },
    { x: 78,  z: -36, w: 20.4, h: 16.8, d: 16.8, color: 0x2d3542 },
    { x: -76, z: 76,  w: 19.2, h: 18.0, d: 19.2, color: 0x343a44 },
    { x: 76,  z: 76,  w: 16.8, h: 15.6, d: 20.4, color: 0x3e3935 },
    { x: -46, z: -86, w: 21.6, h: 24.0, d: 16.8, color: 0x2e3642, ember: true },
    { x: 46,  z: -86, w: 19.2, h: 15.6, d: 19.2, color: 0x3b3836 },
    { x: -46, z: 90,  w: 19.2, h: 14.4, d: 19.2, color: 0x323944 },
    { x: 48,  z: 92,  w: 20.4, h: 20.4, d: 16.8, color: 0x393532 },

    { x: -148, z: -136, w: 24.0, h: 26.4, d: 21.6, color: 0x2b333f },
    { x: 148,  z: -136, w: 21.6, h: 22.8, d: 24.0, color: 0x383431, ember: true },
    { x: -148, z: 138,  w: 22.8, h: 21.6, d: 21.6, color: 0x2f3743 },
    { x: 148,  z: 140,  w: 24.0, h: 25.2, d: 20.4, color: 0x373432 },
    { x: 0,    z: -168, w: 26.4, h: 28.8, d: 19.2, color: 0x29313d },
    { x: -168, z: 0,    w: 19.2, h: 20.4, d: 25.2, color: 0x353941 },
    { x: 168,  z: 0,    w: 19.2, h: 22.8, d: 25.2, color: 0x3a3633 }
  ];

  const craters = [
    { x: -9,   z: 12,   r: 6.5,  depth: 0.6, rim: 0.3 },
    { x: 11,   z: -9,   r: 7.5,  depth: 0.6, rim: 0.3 },
    { x: -24,  z: -16,  r: 13.0, depth: 0.6, rim: 0.3 },
    { x: 54,   z: -38,  r: 17.0, depth: 0.9, rim: 0.3 },
    { x: -66,  z: 32,   r: 19.0, depth: 0.9, rim: 0.3 },
    { x: 26,   z: 74,   r: 15.0, depth: 0.9, rim: 0.3 },
    { x: -34,  z: -96,  r: 20.0, depth: 0.9, rim: 0.6 },
    { x: 96,   z: 44,   r: 18.0, depth: 0.9, rim: 0.6 },
    { x: -120, z: -56,  r: 22.0, depth: 1.2, rim: 0.6 },
    { x: 112,  z: -116, r: 20.0, depth: 0.9, rim: 0.6 },
    { x: 8,    z: -52,  r: 9.5,  depth: 0.6, rim: 0.3 },
    { x: -58,  z: -6,   r: 11.0, depth: 0.6, rim: 0.3 },
    { x: 64,   z: 10,   r: 10.5, depth: 0.6, rim: 0.3 }
  ];

  for (let gz = 0; gz < gridCount; gz++) {
    const wz = -halfSpan + (gz + 0.5) * cellSize;
    const absZ = Math.abs(wz);
    const ringZ = Math.abs(absZ - 108);

    for (let gx = 0; gx < gridCount; gx++) {
      const wx = -halfSpan + (gx + 0.5) * cellSize;
      const absX = Math.abs(wx);
      const ringX = Math.abs(absX - 108);
      const idx = gz * gridCount + gx;
      const distCenter = Math.hypot(wx, wz);

      const onMainRoadX = absX <= 14.4;
      const onMainRoadZ = absZ <= 14.4;
      const onRingRoadX = ringX <= 8.4;
      const onRingRoadZ = ringZ <= 8.4;
      const isRoad = onMainRoadX || onMainRoadZ || onRingRoadX || onRingRoadZ;

      const onSidewalkBand =
        !isRoad && (
          (absX <= 19.2) || (absZ <= 19.2) ||
          (ringX <= 12.0) || (ringZ <= 12.0)
        );

      let rawH =
        Math.sin(wx * 0.017) * 0.95 +
        Math.cos(wz * 0.015) * 0.90 +
        Math.sin((wx - wz) * 0.012) * 1.10 +
        Math.sin(wx * 0.048) * Math.cos(wz * 0.048) * 0.30 +
        // 起伏を強める（2026-12-26 ユーザー「地面の起伏が少ないので修正」）: 25〜70m の大きさのうねり
        Math.sin(wx * 0.21 + 0.7) * Math.sin(wz * 0.19 + 2.1) * 0.55 +
        Math.sin((wx * 0.8 + wz) * 0.09 + 1.1) * 0.7 +
        Math.cos((wx - wz * 0.6) * 0.13) * 0.45;

      if (distCenter > 125) {
        rawH += ((distCenter - 125) / 121) * 2.2;
      }

      // 道路・中央・出撃地点のまわりは起伏を弱める。境目で段差にならないよう、弱め方は 9〜14m かけてなだらかに変える
      {
        const ss = THREE.MathUtils.smoothstep;
        const roadF = 0.62 + 0.38 * ss(Math.min(absX - 14.4, absZ - 14.4, ringX - 8.4, ringZ - 8.4), 0, 9);
        const centerF = 0.3 + 0.7 * ss(distCenter, 38, 52);
        const spawnF = 0.12 + 0.88 * ss(Math.max(absX - 19.2, Math.abs(wz - 48) - 22), 0, 10);
        rawH *= Math.min(roadF, centerF, spawnF);
      }

      let craterState = 0;
      for (let c = 0; c < craters.length; c++) {
        const cr = craters[c];
        const outerR = cr.r * 1.28;
        const dxCr = wx - cr.x;
        if (dxCr > outerR || dxCr < -outerR) continue;
        const dzCr = wz - cr.z;
        if (dzCr > outerR || dzCr < -outerR) continue;
        const d = Math.hypot(dxCr, dzCr);
        if (d < outerR) {
          if (d < cr.r) {
            const t = 1.0 - d / cr.r;
            rawH -= cr.depth * 2.2 * (t * t);   // クレーターは前の 2.2 倍の深さ
            if (d < cr.r * 0.34) craterState = 3;
            else if (d < cr.r * 0.85) craterState = Math.max(craterState, 2);
          } else {
            const rt = 1.0 - (d - cr.r) / (cr.r * 0.28);
            rawH += cr.rim * 1.6 * Math.sin(rt * Math.PI);   // 縁の盛り上がりは 1.6 倍
            if (craterState === 0 && rt > 0.32) craterState = 1;
          }
        }
      }

      const h = THREE.MathUtils.clamp(Math.round(rawH / yStep) * yStep, -3.6, 6);
      heights[idx] = h;

      let matId = 0;
      if (craterState === 3) {
        matId = cellHash(gx, gz, 4) > 0.86 ? 9 : 5;
      } else if (craterState === 2) {
        matId = 4;
      } else if (craterState === 1) {
        matId = 6;
      } else if (isRoad) {
        matId = 1;
        const nearCrossX = absX >= 15.6 && absX <= 19.2 && absZ <= 12.0;
        const nearCrossZ = absZ >= 15.6 && absZ <= 19.2 && absX <= 12.0;
        if (nearCrossX && (gz % 2 === 0)) {
          matId = 2;
        } else if (nearCrossZ && (gx % 2 === 0)) {
          matId = 2;
        } else if (onMainRoadX && !onMainRoadZ && absX < 0.7 && (gz % 5 < 3)) {
          matId = 2;
        } else if (onMainRoadZ && !onMainRoadX && absZ < 0.7 && (gx % 5 < 3)) {
          matId = 2;
        } else if (onRingRoadX && !onRingRoadZ && ringX < 0.65 && (gz % 6 < 3)) {
          matId = 2;
        } else if (onRingRoadZ && !onRingRoadX && ringZ < 0.65 && (gx % 6 < 3)) {
          matId = 2;
        }
      } else if (onSidewalkBand) {
        matId = 3;
      } else if (h >= 2.4) {
        matId = 7;
      } else if (
        (wx > 56 && wx < 98 && wz > 22 && wz < 58) ||
        (wx < -56 && wx > -98 && wz < -54 && wz > -92)
      ) {
        matId = 8;
      }
      cellMats[idx] = matId;
    }
  }

  for (let b = 0; b < cityBuildings.length; b++) {
    const bld = cityBuildings[b];
    const minGx = Math.max(1, Math.floor((bld.x - bld.w * 0.5 - 4.8 + halfSpan) / cellSize));
    const maxGx = Math.min(gridCount - 2, Math.ceil((bld.x + bld.w * 0.5 + 4.8 + halfSpan) / cellSize));
    const minGz = Math.max(1, Math.floor((bld.z - bld.d * 0.5 - 4.8 + halfSpan) / cellSize));
    const maxGz = Math.min(gridCount - 2, Math.ceil((bld.z + bld.d * 0.5 + 4.8 + halfSpan) / cellSize));
    for (let gz = minGz; gz <= maxGz; gz++) {
      const wz = -halfSpan + (gz + 0.5) * cellSize;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const wx = -halfSpan + (gx + 0.5) * cellSize;
        const dxOut = Math.max(0, Math.abs(wx - bld.x) - bld.w * 0.5);
        const dzOut = Math.max(0, Math.abs(wz - bld.z) - bld.d * 0.5);
        const dEdge = Math.hypot(dxOut, dzOut);
        if (dEdge > 0.05 && dEdge <= 4.2) {
          const n = cellHash(gx, gz, 11);
          const mound = Math.round(((1.0 - dEdge / 4.2) * (0.45 + n * 0.65)) / yStep) * yStep;
          if (mound >= yStep) {
            const idx = gz * gridCount + gx;
            heights[idx] = Math.min(7.5, heights[idx] + mound);
            if (cellMats[idx] !== 1 && cellMats[idx] !== 2) {
              cellMats[idx] = 6;
            }
          }
        }
      }
    }
  }

  for (let pass = 0; pass < 4; pass++) {
    for (let gz = 1; gz < gridCount - 1; gz++) {
      for (let gx = 1; gx < gridCount - 1; gx++) {
        const idx = gz * gridCount + gx;
        const cur = heights[idx];
        const avg = (heights[idx - 1] + heights[idx + 1] + heights[idx - gridCount] + heights[idx + gridCount]) * 0.25;
        if (Math.abs(cur - avg) > 0.45) {
          heights[idx] = Math.round(((cur + avg) * 0.5) / yStep) * yStep;
        }
      }
    }
  }

  // 円形のマップ: 動ける範囲と外周の壁は半径 halfSize の円。円の外側も地面と瓦礫は描く（壁の向こうに街並みが続いて見える）
  const circleR = cfg.halfSize;

  // 外周の壁は低い縁石程度（地面から約 1.5m）にして、壁越しに外の街並みが見えるようにする（動ける範囲は ARENA_CIRCLE で別に制限）
  addArenaCircleWall(circleR, CITY_RIM_WALL_HEIGHT, 0x3a414d);
  addCityNightSky();
  addArenaBoundaryField(circleR);

  const cityCovers = [
    { x: 0,    z: 28.8,  w: 8.4, d: 1.8 },
    { x: -12,  z: 14.4,  w: 1.8, d: 7.2 },
    { x: 12,   z: 14.4,  w: 1.8, d: 7.2 },
    { x: 0,    z: -18.0, w: 9.6, d: 1.8 },
    { x: -14.4, z: -4.8, w: 7.2, d: 1.8 },
    { x: 14.4,  z: -4.8, w: 7.2, d: 1.8 },

    { x: -57.6, z: 6.0,   w: 2.4, d: 8.4 },
    { x: 57.6,  z: -6.0,  w: 2.4, d: 8.4 },
    { x: -102,  z: -8.4,  w: 2.4, d: 9.6 },
    { x: 102,   z: 8.4,   w: 2.4, d: 9.6 },
    { x: -8.4,  z: -63.6, w: 8.4, d: 1.8 },
    { x: 8.4,   z: -108,  w: 9.6, d: 2.4 },
    { x: -9.6,  z: 75.6,  w: 8.4, d: 1.8 },
    { x: 12.0,  z: 111.6, w: 9.6, d: 2.4 },

    { x: -96,   z: -72,   w: 8.4, d: 2.4 },
    { x: 96,    z: -72,   w: 8.4, d: 2.4 },
    { x: -96,   z: 72,    w: 8.4, d: 2.4 },
    { x: 96,    z: 72,    w: 8.4, d: 2.4 }
  ];

  // 当たり判定（建物 27 棟 → 遮蔽物 18 個の順。箱は見えない）を作りながら、見た目を作る（02h-city-look.js）
  buildCityLook({ n: gridCount, cs: cellSize, half: halfSpan, heights, cellMats }, (buildingLook, coverLook) => {
    cityBuildings.forEach((b, i) => {
      // 崩れたビル（02h の cityBreakPlan）は、高い側と低い側の 2 つの箱。位置と平面の大きさは元の 1 棟と同じ。底の高さも元の箱と同じ
      const plan = cityBreakPlan(b, i);
      if (!plan) { buildingLook(b, createObstacle(b.x, b.z, b.w, b.h, b.d, false, { color: b.color, roughness: 0.78, metalness: 0.25, ruinedBuilding: true, ember: Boolean(b.ember), bare: true }), null); return; }
      const baseY = getGroundHeightAt(b.x, b.z);
      buildingLook(b, [plan.hi, plan.lo].map(([x, z, w, h, d]) => createObstacle(x, z, w, h, d, false, { color: b.color, roughness: 0.78, metalness: 0.25, bare: true, baseY })), plan);
    });
    for (const c of cityCovers) {
      coverLook(c, createObstacle(c.x, c.z, c.w, 1.42 * MESSIAH_SIZE, c.d, true, { color: 0x3b413d, capColor: 0x564f46, roughness: 0.85, metalness: 0.25, wreckCover: true, bare: true }));
    }
  });
}
