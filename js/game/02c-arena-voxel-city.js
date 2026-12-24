// ============================================================================
// 02c-arena-voxel-city.js
// ボクセル市街地（地形生成・テクスチャ・レイキャスト）
// 主な定義: cellHash, createVoxelSurfaceTexture, raycastVoxelTerrain, buildVoxelCityArena
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

function cellHash(gx, gz, salt = 0) {
  const v = Math.sin(gx * 127.1 + gz * 311.7 + salt * 74.7) * 43758.5453;
  return v - Math.floor(v);
}

function createVoxelSurfaceTexture() {
  const size = 256;
  const tiles = 4;
  const tilePx = size / tiles;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const c = cv.getContext('2d');

  c.fillStyle = '#e8e8e8';
  c.fillRect(0, 0, size, size);

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const ox = tx * tilePx;
      const oy = ty * tilePx;
      const shade = Math.round(226 + (cellHash(tx, ty, 9) - 0.5) * 26);
      c.fillStyle = `rgb(${shade},${shade},${shade})`;
      c.fillRect(ox, oy, tilePx, tilePx);

      for (let py = 2; py < tilePx - 2; py += 4) {
        for (let px = 2; px < tilePx - 2; px += 4) {
          const n = cellHash(ox + px, oy + py, 17);
          if (n > 0.68) {
            c.fillStyle = bmRgba('white', 0.06);
            c.fillRect(ox + px, oy + py, 3, 3);
          } else if (n < 0.26) {
            c.fillStyle = bmRgba('black', 0.08);
            c.fillRect(ox + px, oy + py, 3, 3);
          }
        }
      }

      c.fillStyle = bmRgba('white', 0.12);
      c.fillRect(ox, oy, tilePx, 2);
      c.fillRect(ox, oy, 2, tilePx);
      c.fillStyle = bmRgba('black', 0.22);
      c.fillRect(ox, oy + tilePx - 2, tilePx, 2);
      c.fillRect(ox + tilePx - 2, oy, 2, tilePx);
    }
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  if (renderer && renderer.capabilities && typeof renderer.capabilities.getMaxAnisotropy === 'function') {
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  }
  tex.needsUpdate = true;
  return tex;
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

// ---------------------------------------------------------------- 夜景の窓
// 外周の建物の窓明かり。暗い壁に、点いている窓（暖色・白・青白）がまばらに並ぶ。決まった並び（cellHash）
function createCityWindowTexture() {
  const cols = 8, rows = 24, cw = 8, ch = 8;
  const c = document.createElement('canvas');
  c.width = cols * cw; c.height = rows * ch;
  const g = c.getContext('2d');
  g.fillStyle = '#000000';
  g.fillRect(0, 0, c.width, c.height);
  const lit = ['#ffb766', '#ffd9a0', '#e8eef8', '#9fc4ff', '#ffc884'];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (x === 0 && y === rows - 1) continue;   // 左下は消灯のまま（屋上・底面用）
      const on = cellHash(x, y, 41);
      if (on > 0.34) continue;
      g.globalAlpha = 0.35 + cellHash(x, y, 42) * 0.55;
      g.fillStyle = lit[Math.floor(cellHash(x, y, 43) * lit.length) % lit.length];
      g.fillRect(x * cw + 2, y * ch + 2, cw - 4, ch - 3);
    }
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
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
let citySkyMat = null;      // 空の材質（天候を変えたとき色を差し替える）
let cityWindowMat = null;   // 外周のビルの材質（窓明かりの強さ）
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
        col = mix(col, cloudCol, cover * 0.92);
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

// ---------------------------------------------------------------- 外周の街並み（見た目だけ）
// マップの端（円形の壁）から外を見回しても街が続いているように見せる。動けない場所なので当たり判定は持たない。
//  - 地面: 壁の少し内側から CITY_OUTSKIRTS_GROUND_R まで、地形と同じ模様の平らな輪（地形より少し低いので、地形の内側には顔を出さない）
//  - 大通り: マップの十字の大通りを、輪の上へまっすぐ延ばす
//  - 建物: 壁の外 CITY_OUTSKIRTS_MIN_R〜MAX_R に、低い箱から高層の箱までを並べる（1 回の描画にまとめる）。遠いほど霧で薄れる
const CITY_RIM_WALL_HEIGHT = 3.5;   // 外周の壁の高さ（下端は地面の 2m 下なので、地面から約 1.5m）
const CITY_OUTSKIRTS_GROUND_R = 1100;
const CITY_OUTSKIRTS_MIN_R = 262;
const CITY_OUTSKIRTS_MAX_R = 900;
const CITY_OUTSKIRTS_COUNT = 420;
function addCityOutskirts(innerR) {
  // 地面
  const groundTex = createVoxelSurfaceTexture();
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  const tile = 4.8;   // 地形と同じ模様の大きさ（m）
  groundTex.repeat.set((CITY_OUTSKIRTS_GROUND_R * 2) / tile, (CITY_OUTSKIRTS_GROUND_R * 2) / tile);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x3d424d, map: groundTex, roughness: 0.92, metalness: 0.1 });
  const ring = new THREE.Mesh(new THREE.RingGeometry(innerR - 6, CITY_OUTSKIRTS_GROUND_R, 160, 1), groundMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -1.6;
  arenaGroup.add(ring);
  // 大通り（十字）
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x23272f, roughness: 0.95, metalness: 0.05 });
  const roadLen = CITY_OUTSKIRTS_GROUND_R - innerR;
  for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(28.8, roadLen), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.rotation.z = Math.atan2(ax, az);
    const mid = innerR + roadLen / 2;
    road.position.set(ax * mid, -1.55, az * mid);
    arenaGroup.add(road);
  }
  // 建物（決まった並び。cellHash を使うので毎回同じ街になる）
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  // 屋上と底面は窓の模様を使わない（窓テクスチャの左下＝消灯の画素を指す）
  const uv = geo.attributes.uv;
  for (let v = 8; v < 16; v++) uv.setXY(v, 0.001, 0.001);
  uv.needsUpdate = true;
  const windowTex = createCityWindowTexture();
  const mat = new THREE.MeshStandardMaterial({
    color: bmHex('white'), roughness: 0.85, metalness: 0.25,
    emissive: bmHex('white'), emissiveMap: windowTex, emissiveIntensity: getCityWeather().windowLight
  });
  cityWindowMat = mat;
  const mesh = new THREE.InstancedMesh(geo, mat, CITY_OUTSKIRTS_COUNT);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let n = 0;
  for (let i = 0; i < CITY_OUTSKIRTS_COUNT * 3 && n < CITY_OUTSKIRTS_COUNT; i++) {
    const a = cellHash(i, 7, 31) * Math.PI * 2;
    const t = Math.pow(cellHash(i, 11, 32), 0.8);
    const r = CITY_OUTSKIRTS_MIN_R + (CITY_OUTSKIRTS_MAX_R - CITY_OUTSKIRTS_MIN_R) * t;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.min(Math.abs(x), Math.abs(z)) < 22) continue;   // 大通りの上には建てない
    const w = 10 + cellHash(i, 13, 33) * 20;
    const d = 10 + cellHash(i, 17, 34) * 20;
    const h = 8 + Math.pow(cellHash(i, 19, 35), 2.2) * (30 + 40 * t);   // 遠いほど高層が混じる
    dummy.position.set(x, -1.6, z);
    dummy.rotation.set(0, Math.round(cellHash(i, 23, 36) * 3) * 0.25 * Math.PI * (cellHash(i, 29, 37) < 0.7 ? 0 : 1), 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    mesh.setMatrixAt(n, dummy.matrix);
    const g = 0.17 + cellHash(i, 31, 38) * 0.12;
    col.setRGB(g, g + 0.01, g + 0.03);
    mesh.setColorAt(n, col);
    n++;
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  arenaGroup.add(mesh);
}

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

  const MAT_PALETTE = [
    [0.24, 0.26, 0.30],
    [0.14, 0.16, 0.20],
    [0.62, 0.66, 0.72],
    [0.34, 0.37, 0.42],
    [0.18, 0.14, 0.12],
    [0.10, 0.08, 0.08],
    [0.36, 0.31, 0.26],
    [0.35, 0.33, 0.30],
    [0.18, 0.24, 0.18],
    [0.68, 0.24, 0.09]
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
        Math.sin(wx * 0.048) * Math.cos(wz * 0.048) * 0.30;

      if (distCenter > 125) {
        rawH += ((distCenter - 125) / 121) * 2.2;
      }

      if (distCenter < 38) {
        rawH *= 0.16;
      } else if (absX <= 19.2 && Math.abs(wz - 48) <= 22) {
        rawH *= 0.12;
      } else if (isRoad) {
        rawH *= 0.45;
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
            rawH -= cr.depth * (t * t);
            if (d < cr.r * 0.34) craterState = 3;
            else if (d < cr.r * 0.85) craterState = Math.max(craterState, 2);
          } else {
            const rt = 1.0 - (d - cr.r) / (cr.r * 0.28);
            rawH += cr.rim * Math.sin(rt * Math.PI);
            if (craterState === 0 && rt > 0.32) craterState = 1;
          }
        }
      }

      const h = THREE.MathUtils.clamp(Math.round(rawH / yStep) * yStep, -1.2, 3.6);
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
            heights[idx] = Math.min(5.4, heights[idx] + mound);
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

  const CHUNKS = 5;
  const chunkCells = Math.ceil(gridCount / CHUNKS);
  const voxelTex = createVoxelSurfaceTexture();
  const terrainMat = new THREE.MeshStandardMaterial({
    color: bmHex('white'),
    map: voxelTex,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.12,
    side: THREE.DoubleSide
  });
  const uvScale = 1.0 / (cellSize * 4.0);

  function pushQuad(positions, normals, uvs, colors, v0, v1, v2, v3, nx, ny, nz, uv0, uv1, uv2, uv3, r, g, b, indices) {
    const base = positions.length / 3;
    positions.push(
      v0[0], v0[1], v0[2],
      v1[0], v1[1], v1[2],
      v2[0], v2[1], v2[2],
      v3[0], v3[1], v3[2]
    );
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    uvs.push(uv0[0], uv0[1], uv1[0], uv1[1], uv2[0], uv2[1], uv3[0], uv3[1]);
    colors.push(r, g, b, r, g, b, r, g, b, r, g, b);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  for (let cz = 0; cz < CHUNKS; cz++) {
    const zStart = cz * chunkCells;
    const zEnd = Math.min(gridCount, zStart + chunkCells);
    const zLen = zEnd - zStart;

    for (let cx = 0; cx < CHUNKS; cx++) {
      const xStart = cx * chunkCells;
      const xEnd = Math.min(gridCount, xStart + chunkCells);
      const xLen = xEnd - xStart;

      const positions = [];
      const normals = [];
      const uvs = [];
      const colors = [];
      const indices = [];

      const visited = new Uint8Array(xLen * zLen);
      for (let lz = 0; lz < zLen; lz++) {
        const gz = zStart + lz;
        for (let lx = 0; lx < xLen; lx++) {
          const lIdx = lz * xLen + lx;
          if (visited[lIdx]) continue;
          const gx = xStart + lx;
          const gIdx = gz * gridCount + gx;
          const h = heights[gIdx];
          const matId = cellMats[gIdx];

          let wCells = 1;
          while (lx + wCells < xLen) {
            const nLIdx = lz * xLen + (lx + wCells);
            if (visited[nLIdx]) break;
            const nGIdx = gz * gridCount + (gx + wCells);
            if (heights[nGIdx] !== h || cellMats[nGIdx] !== matId) break;
            wCells++;
          }

          let dCells = 1;
          while (lz + dCells < zLen) {
            let rowMatch = true;
            const rowG = (gz + dCells) * gridCount;
            const rowL = (lz + dCells) * xLen;
            for (let k = 0; k < wCells; k++) {
              if (visited[rowL + lx + k]) { rowMatch = false; break; }
              const nGIdx = rowG + gx + k;
              if (heights[nGIdx] !== h || cellMats[nGIdx] !== matId) { rowMatch = false; break; }
            }
            if (!rowMatch) break;
            dCells++;
          }

          for (let dz = 0; dz < dCells; dz++) {
            const rowL = (lz + dz) * xLen + lx;
            for (let dx = 0; dx < wCells; dx++) {
              visited[rowL + dx] = 1;
            }
          }

          const x0 = -halfSpan + gx * cellSize;
          const x1 = x0 + wCells * cellSize;
          const z0 = -halfSpan + gz * cellSize;
          const z1 = z0 + dCells * cellSize;
          const col = MAT_PALETTE[matId] || MAT_PALETTE[0];

          pushQuad(
            positions, normals, uvs, colors,
            [x0, h, z0], [x0, h, z1], [x1, h, z1], [x1, h, z0],
            0, 1, 0,
            [x0 * uvScale, z0 * uvScale],
            [x0 * uvScale, z1 * uvScale],
            [x1 * uvScale, z1 * uvScale],
            [x1 * uvScale, z0 * uvScale],
            col[0], col[1], col[2],
            indices
          );
        }
      }

      for (let lx = 0; lx < xLen; lx++) {
        const gx = xStart + lx;
        if (gx >= gridCount - 1) continue;
        const px = -halfSpan + (gx + 1) * cellSize;

        let lz = 0;
        while (lz < zLen) {
          const gz = zStart + lz;
          const gA = gz * gridCount + gx;
          const gB = gA + 1;
          const hA = heights[gA];
          const hB = heights[gB];
          if (Math.abs(hA - hB) < 0.01) {
            lz++;
            continue;
          }
          const dir = hA > hB ? 1 : -1;
          const yTop = dir > 0 ? hA : hB;
          const yBot = dir > 0 ? hB : hA;
          const matId = dir > 0 ? cellMats[gA] : cellMats[gB];

          let run = 1;
          while (lz + run < zLen) {
            const ngz = zStart + lz + run;
            const ngA = ngz * gridCount + gx;
            const ngB = ngA + 1;
            const nhA = heights[ngA];
            const nhB = heights[ngB];
            const ndir = nhA > nhB ? 1 : (nhA < nhB ? -1 : 0);
            if (ndir !== dir) break;
            const nyTop = dir > 0 ? nhA : nhB;
            const nyBot = dir > 0 ? nhB : nhA;
            const nMat = dir > 0 ? cellMats[ngA] : cellMats[ngB];
            if (nyTop !== yTop || nyBot !== yBot || nMat !== matId) break;
            run++;
          }

          const z0 = -halfSpan + gz * cellSize;
          const z1 = z0 + run * cellSize;
          const col = MAT_PALETTE[matId] || MAT_PALETTE[0];
          const shade = 0.72;

          if (dir > 0) {
            pushQuad(
              positions, normals, uvs, colors,
              [px, yTop, z1], [px, yBot, z1], [px, yBot, z0], [px, yTop, z0],
              1, 0, 0,
              [z1 * uvScale, yTop * uvScale],
              [z1 * uvScale, yBot * uvScale],
              [z0 * uvScale, yBot * uvScale],
              [z0 * uvScale, yTop * uvScale],
              col[0] * shade, col[1] * shade, col[2] * shade,
              indices
            );
          } else {
            pushQuad(
              positions, normals, uvs, colors,
              [px, yTop, z0], [px, yBot, z0], [px, yBot, z1], [px, yTop, z1],
              -1, 0, 0,
              [z0 * uvScale, yTop * uvScale],
              [z0 * uvScale, yBot * uvScale],
              [z1 * uvScale, yBot * uvScale],
              [z1 * uvScale, yTop * uvScale],
              col[0] * shade, col[1] * shade, col[2] * shade,
              indices
            );
          }
          lz += run;
        }
      }

      for (let lz = 0; lz < zLen; lz++) {
        const gz = zStart + lz;
        if (gz >= gridCount - 1) continue;
        const pz = -halfSpan + (gz + 1) * cellSize;

        let lx = 0;
        while (lx < xLen) {
          const gx = xStart + lx;
          const gA = gz * gridCount + gx;
          const gB = gA + gridCount;
          const hA = heights[gA];
          const hB = heights[gB];
          if (Math.abs(hA - hB) < 0.01) {
            lx++;
            continue;
          }
          const dir = hA > hB ? 1 : -1;
          const yTop = dir > 0 ? hA : hB;
          const yBot = dir > 0 ? hB : hA;
          const matId = dir > 0 ? cellMats[gA] : cellMats[gB];

          let run = 1;
          while (lx + run < xLen) {
            const ngx = xStart + lx + run;
            const ngA = gz * gridCount + ngx;
            const ngB = ngA + gridCount;
            const nhA = heights[ngA];
            const nhB = heights[ngB];
            const ndir = nhA > nhB ? 1 : (nhA < nhB ? -1 : 0);
            if (ndir !== dir) break;
            const nyTop = dir > 0 ? nhA : nhB;
            const nyBot = dir > 0 ? nhB : nhA;
            const nMat = dir > 0 ? cellMats[ngA] : cellMats[ngB];
            if (nyTop !== yTop || nyBot !== yBot || nMat !== matId) break;
            run++;
          }

          const x0 = -halfSpan + gx * cellSize;
          const x1 = x0 + run * cellSize;
          const col = MAT_PALETTE[matId] || MAT_PALETTE[0];
          const shade = 0.66;

          if (dir > 0) {
            pushQuad(
              positions, normals, uvs, colors,
              [x0, yTop, pz], [x0, yBot, pz], [x1, yBot, pz], [x1, yTop, pz],
              0, 0, 1,
              [x0 * uvScale, yTop * uvScale],
              [x0 * uvScale, yBot * uvScale],
              [x1 * uvScale, yBot * uvScale],
              [x1 * uvScale, yTop * uvScale],
              col[0] * shade, col[1] * shade, col[2] * shade,
              indices
            );
          } else {
            pushQuad(
              positions, normals, uvs, colors,
              [x1, yTop, pz], [x1, yBot, pz], [x0, yBot, pz], [x0, yTop, pz],
              0, 0, -1,
              [x1 * uvScale, yTop * uvScale],
              [x1 * uvScale, yBot * uvScale],
              [x0 * uvScale, yBot * uvScale],
              [x0 * uvScale, yTop * uvScale],
              col[0] * shade, col[1] * shade, col[2] * shade,
              indices
            );
          }
          lx += run;
        }
      }

      if (positions.length > 0 && indices.length > 0) {
        const chunkGeo = new THREE.BufferGeometry();
        chunkGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        chunkGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        chunkGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        chunkGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        chunkGeo.setIndex(indices);
        chunkGeo.computeBoundingBox();
        chunkGeo.computeBoundingSphere();

        const chunkMesh = new THREE.Mesh(chunkGeo, terrainMat);
        chunkMesh.receiveShadow = true;
        chunkMesh.castShadow = false;
        chunkMesh.frustumCulled = false;
        arenaGroup.add(chunkMesh);
      }
    }
  }

  const debrisTransforms = [];
  for (let gz = 6; gz < gridCount - 6; gz += 5) {
    const wz = -halfSpan + (gz + 0.5) * cellSize;
    for (let gx = 6; gx < gridCount - 6; gx += 5) {
      const wx = -halfSpan + (gx + 0.5) * cellSize;
      const r1 = cellHash(gx, gz, 21);
      if (r1 < 0.72) continue;
      if (Math.hypot(wx, wz - 48) < 14) continue;
      const idx = gz * gridCount + gx;
      const matId = cellMats[idx];
      if (matId === 2) continue;
      const r2 = cellHash(gx, gz, 22);
      const r3 = cellHash(gx, gz, 23);
      const h = heights[idx];
      debrisTransforms.push({
        x: wx + (r2 - 0.5) * 2.0,
        y: h,
        z: wz + (r3 - 0.5) * 2.0,
        sx: 0.35 + r2 * 0.65,
        sy: 0.14 + r3 * 0.18,
        sz: 0.35 + r1 * 0.65,
        matId,
        rnd: r2
      });
    }
  }

  if (debrisTransforms.length > 0) {
    const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: bmHex('white'),
      roughness: 0.92,
      metalness: 0.16
    });
    const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, debrisTransforms.length);
    debrisMesh.castShadow = false;
    debrisMesh.receiveShadow = true;
    debrisMesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    for (let i = 0; i < debrisTransforms.length; i++) {
      const d = debrisTransforms[i];
      dummy.position.set(d.x, d.y + d.sy * 0.5, d.z);
      dummy.rotation.set(0, Math.floor(d.rnd * 4) * (Math.PI * 0.5), 0);
      dummy.scale.set(d.sx, d.sy, d.sz);
      dummy.updateMatrix();
      debrisMesh.setMatrixAt(i, dummy.matrix);
      if (d.matId === 4 || d.matId === 5) {
        tmpCol.setRGB(0.24, 0.16, 0.13);
      } else if (d.matId === 9) {
        tmpCol.setRGB(0.88, 0.34, 0.12);
      } else {
        const g = 0.28 + d.rnd * 0.16;
        tmpCol.setRGB(g + 0.03, g, g - 0.02);
      }
      debrisMesh.setColorAt(i, tmpCol);
    }
    debrisGeo.computeBoundingSphere();
    debrisMesh.instanceMatrix.needsUpdate = true;
    if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
    arenaGroup.add(debrisMesh);
  }

  // 外周の壁は低い縁石程度（地面から約 1.5m）にして、壁越しに外の街並みが見えるようにする（動ける範囲は ARENA_CIRCLE で別に制限）
  addArenaCircleWall(circleR, CITY_RIM_WALL_HEIGHT, 0x3a414d);
  addCityOutskirts(circleR);
  addCityNightSky();
  addArenaBoundaryField(circleR);

  for (const b of cityBuildings) {
    createObstacle(b.x, b.z, b.w, b.h, b.d, false, {
      color: b.color,
      trimColor: b.ember ? bmHex('orange-500') : bmHex('slate-500'),
      roughness: 0.78,
      metalness: 0.25,
      ruinedBuilding: true,
      ember: Boolean(b.ember)
    });
  }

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

  for (const c of cityCovers) {
    createObstacle(c.x, c.z, c.w, 1.42 * MESSIAH_SIZE, c.d, true, {
      color: 0x3b413d,
      trimColor: bmHex('emerald-400'),
      capColor: 0x564f46,
      roughness: 0.85,
      metalness: 0.25,
      wreckCover: true
    });
  }
}
