// ============================================================================
// 02i-map-light.js
// マップ（建物・道路・地面）の軽い質感。光の計算を画素ごとにやめ、次の3つに分ける（2026-12-25 ユーザー「画素毎の計算を別の方式にして軽く」）
//   - 頂点ごと: 太陽と空の光（建物の面は平らなので、画素ごとに計算しても結果は同じ）
//   - 作るときに1回: 凹凸の陰影・金属の色を模様に描き込む（bakeTokyoMap）。空の映り込みは丸い絵1枚（buildTokyoReflection）、窓の奥の部屋は壁・床・天井の絵1枚（createTokyoRoomTexture）
//   - 画素ごとに残すもの: 模様1回・建物の影の絵1回・機体の影・爆発の光（光っているときだけ）。窓と水たまりだけ、映り込みと部屋の絵を1回ずつ読む
// 模様の A: 1 = 棟ごとの色を掛ける壁 / 0.5 = 掛けない所（枠・看板） / 0 = ガラス。道路では 1 = 乾いた路面、小さいほど水たまり
// 主な定義: tokyoLitMaterial, isTokyoLitMaterial, bakeTokyoMap, buildTokyoReflection, createTokyoRoomTexture, patchTokyoLight
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const TOKYO_ENV_WALL = 0.55, TOKYO_ENV_ROAD = 0.2;      // 空の映り込み・照り返しの強さ
const TOKYO_ROOM_PX = 64, TOKYO_ROOM_VARIANTS = 4;      // 部屋の絵: 1面の大きさ・種類ごとの柄の数
const tokyoLight = { refl: { value: null }, rooms: { value: null }, ambWall: { value: new THREE.Color(0, 0, 0) }, ambRoad: { value: new THREE.Color(0, 0, 0) } };

// kind: 'wall' 外壁・看板・小物（ガラスあり） / 'road' 路面（水たまりあり） / 'plain' それ以外。userData は clone() でも写る
// ---------------------------------------------------------------- 計測用: ノーマルマップの切り替え（設定ドロワー。2026-12-26 ユーザー「テストしよう」）
// あり: 凹凸の陰影を模様に描き込まず、凹凸の向きの絵（normalMap）を画素ごとに読んで、太陽と空の光を画素ごとに計算する（質感「高」のときだけ）
// なし（既定）: 今までどおり（光は頂点ごと・凹凸は模様に描き込み）。実機で fps を比べるための仮の設定
const TOKYO_NORMAL_KEY = 'bm.envNormal.v1';
let tokyoNormalMap = false;
const tokyoNormalOf = new WeakMap();   // 模様の絵 → その凹凸の向きの絵
try { tokyoNormalMap = localStorage.getItem(TOKYO_NORMAL_KEY) === 'on'; } catch (_) {}
function syncTokyoNormalButton() {
  const btn = document.getElementById('tokyoNormalBtn');
  if (btn) btn.textContent = tokyoNormalMap ? tx('drawer.normal_map_on') : tx('drawer.normal_map_off');
}
function setTokyoNormalMap(on) {
  tokyoNormalMap = Boolean(on);
  try { localStorage.setItem(TOKYO_NORMAL_KEY, tokyoNormalMap ? 'on' : 'off'); } catch (_) {}
  syncTokyoNormalButton();
  if (isTokyoLookArea() && !netInAnyMatch()) { applyBattleAreaEnvironment(currentAreaKey); resetAll(); }
}
// 画素ごとの光の計算（ノーマルマップあり）。法線は世界の向きで作り、three.js の光（視点の向き）に合わせて直す
const TOKYO_NORMAL_GLSL = `
	vec3 tkNw = normalize( vTkNw );
	{
		vec3 tkQx = dFdx( vTkW ), tkQy = dFdy( vTkW ); vec2 tkSx = dFdx( vUv ), tkSy = dFdy( vUv );
		float tkDt = tkSx.x * tkSy.y - tkSy.x * tkSx.y;
		if ( abs( tkDt ) > 1e-12 ) {
			vec3 tkM = texture2D( tkNrm, vUv ).xyz * 2.0 - 1.0;
			vec3 tkTn = normalize( ( tkQx * tkSy.y - tkQy * tkSx.y ) * sign( tkDt ) ), tkBn = normalize( ( tkQy * tkSx.x - tkQx * tkSy.x ) * sign( tkDt ) );
			tkNw = normalize( tkTn * tkM.x + tkBn * tkM.y + tkNw * tkM.z );
		}
	}
	vec3 tkNv = normalize( ( viewMatrix * vec4( tkNw, 0.0 ) ).xyz ), tkDir = vec3( 0.0 ), tkInd = ambientLightColor * PI;
	#if NUM_DIR_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		tkDir += saturate( dot( tkNv, directionalLights[ i ].direction ) ) * directionalLights[ i ].color * PI;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_HEMI_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
		tkInd += mix( hemisphereLights[ i ].groundColor, hemisphereLights[ i ].skyColor, 0.5 * dot( tkNv, hemisphereLights[ i ].direction ) + 0.5 ) * PI;
	}
	#pragma unroll_loop_end
	#endif
`;

function tokyoLitMaterial(kind, o) { const m = new THREE.MeshLambertMaterial(o); m.userData.tkLight = kind; return m; }
function isTokyoLitMaterial(m) { return Boolean(m && (m.isMeshStandardMaterial || m.userData.tkLight)); }

// 斜めから見た模様をくっきりさせる強さの上限（端末による。最大 16）
function tokyoMaxAnisotropy() { return Math.min(16, typeof renderer !== 'undefined' && renderer ? renderer.capabilities.getMaxAnisotropy() : 4); }
function tokyoDataTexture(data, w, h, mip, repeat = false) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.generateMipmaps = mip; t.needsUpdate = true;
  if (mip) { t.flipY = true; t.anisotropy = repeat ? tokyoMaxAnisotropy() : 4; }   // 地面の模様（くり返し）は、浅い角度で見てもぼやけないように端末の上限まで
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// 色の絵に、凹凸の陰影（上と左から光が当たった明るさ）と金属の色を描き込み、1枚の模様にする
function bakeTokyoMap(col, normal, orm, kind, repeat = false) {
  const S = col.canvas.width, c = col.getImageData(0, 0, S, S).data, n = normal.getImageData(0, 0, S, S).data, o = orm.getImageData(0, 0, S, S).data, out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S * 4; i += 4) {
    const nx = n[i] / 127.5 - 1, ny = n[i + 1] / 127.5 - 1, nz = n[i + 2] / 127.5 - 1, r = o[i + 1] / 255, m = o[i + 2] / 255, glass = kind === 'wall' && m > 0.93 && r < 0.16;
    const relief = tokyoNormalMap ? 1 : THREE.MathUtils.clamp(0.4 + 0.6 * nz + 0.62 * ny - 0.35 * nx, 0.38, 1.5), k = glass ? 0.1 : relief * (1 - 0.6 * m);
    for (let q = 0; q < 3; q++) out[i + q] = Math.min(255, c[i + q] * k);
    out[i + 3] = kind === 'wall' ? (glass ? 0 : o[i] > 127 ? 255 : 128) : kind === 'road' ? Math.min(255, Math.max(0, (r - 0.08) / 0.55) * 255) : 255;
  }
  const map = tokyoDataTexture(out, S, S, true, repeat);
  // 計測用: 凹凸の向きの絵も持たせる（材質の map から引く。patchTokyoLight）
  if (tokyoNormalMap) tokyoNormalOf.set(map, tokyoDataTexture(new Uint8Array(n), S, S, true, repeat));
  return map;
}

// 空と街並みの絵（正距円筒）を、反射の向きから1回で引ける丸い絵に直す。平均の色は、空からの照り返しとして全体に足す
function buildTokyoReflection(ctx) {
  const W = ctx.canvas.width, H = ctx.canvas.height, src = ctx.getImageData(0, 0, W, H).data, S = 256, out = new Uint8Array(S * S * 4), sum = [0, 0, 0], up = [0, 0, 0];
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const px = ((i + 0.5) / S - 0.5) * 2, pz = ((j + 0.5) / S - 0.5) * 2, r2 = Math.min(0.999, px * px + pz * pz), f = 2 * Math.sqrt(1 - r2);      // 中心 = 真上、縁 = 真下
    const x = px * f, z = pz * f, y = 1 - 2 * r2, u = Math.atan2(z, x) / (2 * Math.PI) + 0.5, v = Math.asin(THREE.MathUtils.clamp(y, -1, 1)) / Math.PI + 0.5;
    const a = Math.min(W - 1, Math.floor(u * W)), b = Math.min(H - 1, Math.floor((1 - v) * H)), s = (b * W + a) * 4, d = (j * S + i) * 4;
    for (let q = 0; q < 3; q++) out[d + q] = src[s + q];
    out[d + 3] = 255;
  }
  for (let b = 0; b < H; b += 4) { const w = Math.sin((b + 0.5) / H * Math.PI); for (let a = 0; a < W; a += 4) for (let q = 0; q < 3; q++) { const v = src[(b * W + a) * 4 + q] / 255 * w; sum[q] += v; if (b < H / 2) up[q] += v; } }
  const N = (W / 4) * (H / 4) * 2 / Math.PI;
  tokyoLight.ambWall.value.setRGB(...sum.map((v) => v / N * TOKYO_ENV_WALL)); tokyoLight.ambRoad.value.setRGB(...up.map((v) => v / (N / 2) * TOKYO_ENV_ROAD));
  if (tokyoLight.refl.value) tokyoLight.refl.value.dispose();
  tokyoLight.refl.value = tokyoDataTexture(out, S, S, false);
}

// ---------------------------------------------------------------- 窓の奥の部屋の絵
// 部屋は 4 種類（事務所・店・住居・荒れた部屋）× 柄 4。横に 奥の壁・左右の壁・床・天井 の 4 面。明るさは半分にして入れる（灯りが 1 を超えるため）
const TOKYO_ROOM_TYPES = ['事務所', '店', '住居', '荒れた部屋'];
function tokyoRoomColor(type, rnd, seed, face, x, y) {
  const fr = (v) => v - Math.floor(v), st = (a, b) => (b >= a ? 1 : 0), g = (v) => [v, v, v], mul = (c, k) => c.map((v) => v * k), mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), hash = (a, b) => tokyoRnd(Math.floor(a) * 31 + Math.floor(b) * 7 + seed * 113, 71);
  const back = face === 0, floor = face === 2, ceil = face === 3;      // 壁: x = 横（左右の壁では奥行き）, y = 高さ。床・天井: x = 横, y = 奥行き
  if (type === 0) {      // 事務所: 灰色の壁・扉・机の列・天井の四角い灯り
    if (ceil) return g(0.7 + 0.9 * (Math.abs(x - 0.5) <= 0.22 && fr(y * 2 + 0.2) <= 0.5 ? 1 : 0));
    if (floor) return [0.3, 0.3, 0.32];
    if (y < 0.3) return mix([0.2, 0.21, 0.24], [0.55, 0.6, 0.66], st(0.2, y) * (fr(x * 4) <= 0.45 ? 1 : 0));
    const c = back ? mix([0.56, 0.54, 0.5], [0.44, 0.49, 0.54], rnd) : [0.47, 0.46, 0.44];
    return back && Math.abs(x - 0.25 - rnd * 0.5) < 0.13 && y < 0.72 ? mul(c, 0.55) : c;
  }
  if (type === 1) {      // 店: 棚と商品・明るい天井・市松の床
    if (ceil) return g(0.82 + 0.8 * (fr(y * 3) <= 0.3 ? 1 : 0));
    if (floor) return mul([0.5, 0.5, 0.47], (Math.floor(x * 6) + Math.floor(y * 6)) % 2 ? 1 : 0.85);
    if (y > 0.78) return [0.6, 0.58, 0.54];
    if (fr(y * 5) < 0.14) return [0.62, 0.6, 0.56];
    const h = hash(x * 11, y * 5), k = hash(x * 11 + 40, y * 5);
    return fr(y * 5) > 0.55 + 0.35 * k ? [0.2, 0.19, 0.18] : [0.25 + 0.6 * h, 0.25 + 0.55 * k, 0.22 + 0.5 * fr(h * 7.3)];
  }
  if (type === 2) {      // 住居: 暖かい色の壁・額・低い家具・板の床・丸い灯り
    if (ceil) return Math.hypot(x - 0.5, y - 0.5) < 0.13 ? [1.68, 1.51, 1.2] : [0.68, 0.66, 0.6];
    if (floor) return mul([0.4, 0.28, 0.18], 0.8 + 0.2 * st(0.1, fr(x * 6)));
    if (y < 0.27 && fr(x * 1.3 + rnd) < 0.7) return rnd >= 0.5 ? [0.3, 0.34, 0.42] : [0.34, 0.22, 0.15];
    if (back && Math.abs(x - 0.3 - rnd * 0.4) < 0.1 && Math.abs(y - 0.62) < 0.09) return [0.3 + 0.4 * fr(rnd * 57.31), 0.3 + 0.4 * rnd, 0.3 + 0.4 * fr(rnd * 9.1)];
    return mul(mix([0.64, 0.56, 0.44], [0.58, 0.6, 0.52], rnd), back ? 1 : 0.86);
  }
  if (ceil) return g(0.16 * (0.6 + 0.6 * st(0.5, hash(x * 3, y * 3))));      // 荒れた部屋: 暗く、壁が抜け、床に瓦礫
  if (floor) return mul([0.2, 0.19, 0.17], 0.6 + 0.8 * hash(x * 7, y * 7));
  const gap = hash(x * 4, y * 4 + 20);
  return gap < 0.32 ? g(0.03) : mul([0.2, 0.19, 0.18], 0.7 + 0.5 * gap);
}
function createTokyoRoomTexture() {
  const P = TOKYO_ROOM_PX, V = TOKYO_ROOM_VARIANTS, w = P * 4, h = P * 4 * V, out = new Uint8Array(w * h * 4);
  for (let t = 0; t < 4; t++) for (let v = 0; v < V; v++) for (let f = 0; f < 4; f++) for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) {
    const c = tokyoRoomColor(t, (v + 0.4) / V, t * V + v, f, (i + 0.5) / P, (j + 0.5) / P), d = (((t * V + v) * P + j) * w + f * P + i) * 4;
    for (let q = 0; q < 3; q++) out[d + q] = Math.min(255, c[q] * 127.5);
    out[d + 3] = 255;
  }
  return tokyoDataTexture(out, w, h, false);
}

// ---------------------------------------------------------------- 計算式
const TOKYO_REFLECT_GLSL = 'uniform sampler2D tkRefl;\nvec3 tkSky( vec3 d ) { return texture2D( tkRefl, d.xz / ( 2.0 * sqrt( d.x * d.x + d.z * d.z + ( d.y + 1.0 ) * ( d.y + 1.0 ) ) + 1e-4 ) + 0.5 ).rgb; }\n';
// ガラスの画素だけ。窓 1 枠（1スパン × 1階）ごとに奥行き 3.5m の箱の部屋があるものとして、視線が当たる面を求め、部屋の絵を1回読む。遠くて小さい窓は、平均の明るさだけにする
const TOKYO_GLASS_GLSL = `
	vec3 tkShine = vec3( 0.0 );
	vec3 tkPx = dFdx( vTkW ), tkPy = dFdy( vTkW );
	vec2 tkUx = dFdx( vUv ), tkUy = dFdy( vUv );
	if ( tkGlass > 0.02 ) {
		vec3 tkV = normalize( vTkW - cameraPosition ), tkN = normalize( cross( tkPx, tkPy ) );
		if ( dot( tkN, tkV ) > 0.0 ) tkN = - tkN;
		tkShine = tkSky( reflect( tkV, tkN ) ) * vec3( 0.52, 0.57, 0.62 ) * ${TOKYO_ENV_WALL.toFixed(2)} * tkShade;
		vec3 tkIn = vec3( tkRoom * 0.35 );
		float tkDet = ( tkUx.x * tkUy.y - tkUy.x * tkUx.y ) * 16.0;
		if ( max( dot( tkUx, tkUx ), dot( tkUy, tkUy ) ) < 0.0002 && abs( tkDet ) > 1e-9 ) {
			vec3 tkT = ( tkPx * tkUy.y - tkPy * tkUx.y ) / tkDet, tkB = ( tkPy * tkUx.x - tkPx * tkUy.x ) / tkDet;
			vec3 tkO = vec3( fract( vUv * 16.0 ), 0.0 );
			float tkTT = dot( tkT, tkT ), tkBB = dot( tkB, tkB );
			vec3 tkD = vec3( dot( tkV, tkT ) / tkTT, dot( tkV, tkB ) / tkBB, - dot( tkV, tkN ) / 3.5 );
			tkD += vec3( 1e-5 ) * ( step( 0.0, tkD ) * 2.0 - 1.0 );
			vec3 tkS = ( step( 0.0, tkD ) - tkO ) / tkD;
			float tkHit = min( min( tkS.x, tkS.y ), tkS.z );
			vec3 tkH = tkO + tkHit * tkD;
			// 部屋ごとの乱数: 壁に沿った何枠目か・何階か・どの壁かで決める（1 つの窓の中では変わらない）
			vec2 tkSeed = vec2( floor( dot( vTkW, tkT ) / tkTT - tkO.x + 0.5 ), floor( dot( vTkW, tkB ) / tkBB - tkO.y + 0.5 ) ) + floor( abs( dot( vTkW, tkN ) ) * 0.5 + 0.5 ) * vec2( 7.0, 3.0 );
			float tkRnd = fract( sin( dot( tkSeed, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), tkRnd2 = fract( tkRnd * 57.31 );
			// 種類: 0 事務所 / 1 店（1階の店先）/ 2 住居 / 3 荒れた部屋。外壁の種類（模様の中の位置）で割合を変える
			vec2 tkAt = vec2( vUv.x, 1.0 - vUv.y ) * 1024.0;
			float tkType = tkRnd2 < 0.16 ? 3.0 : ( tkAt.y >= 768.0 && tkAt.y < 832.0 ? 1.0 : ( tkAt.y < 384.0 ? ( tkAt.x < 512.0 && tkRnd2 < 0.86 ? 2.0 : 0.0 ) : ( tkRnd2 < 0.6 ? 2.0 : 0.0 ) ) );
			vec3 tkP = tkHit == tkS.z ? vec3( tkH.xy, 0.0 ) : ( tkHit == tkS.y ? vec3( tkH.xz, tkD.y > 0.0 ? 3.0 : 2.0 ) : vec3( tkH.zy, 1.0 ) );
			tkP.xy = clamp( tkP.xy, 0.01, 0.99 );
			vec3 tkCol = texture2D( tkRooms, vec2( ( tkP.x + tkP.z ) * 0.25, ( tkP.y + tkType * ${TOKYO_ROOM_VARIANTS}.0 + floor( tkRnd * ${TOKYO_ROOM_VARIANTS}.0 ) ) * ${(1 / (4 * TOKYO_ROOM_VARIANTS)).toFixed(6)} ) ).rgb * mix( 2.0, 1.2, tkH.z );
			if ( tkType > 2.5 ) totalEmissiveRadiance *= 1.0 - 0.88 * tkGlass;
			totalEmissiveRadiance *= mix( vec3( 1.0 ), 0.16 + 1.7 * dot( tkCol, vec3( 0.3333 ) ) * tkCol, tkGlass );
			tkIn = tkCol * tkRoom;
		}
		tkShine = ( tkShine + tkIn ) * tkGlass;
	}
`;

// ---------------------------------------------------------------- 汚し（2026-12-26 ユーザー「全体的にテクスチャの汚しが足りない」）
// 模様とは別に、場所（世界の座標）で決まる汚れを掛ける。同じ模様のビルでも汚れ方が 1 棟ずつ違い、くり返さない
//   壁: 上から下へ流れる雨だれ・大きなしみ・地面から約 2.5m までの泥はね。上を向いた面（屋上・路面・障害物の上）: しみ
//   絵は 256px 1 枚（R 雨だれ・G しみ・B 細かいむら。白 = きれい）。画素ごとに 2 回読む。質感「高」だけ
const TOKYO_GRIME = { amount: 0.9, glass: 0.3, road: 0.55, on: true };   // 強さ・ガラスに掛ける割合・路面に掛ける割合・on = 設定ドロワーの計測用の切り替え（保存しない）
function setTokyoGrime(on) {
  TOKYO_GRIME.on = Boolean(on);
  const btn = document.getElementById('tokyoGrimeBtn');
  if (btn) btn.textContent = TOKYO_GRIME.on ? tx('drawer.grime_on') : tx('drawer.grime_off');
  if (isTokyoLookArea() && !netInAnyMatch()) { applyBattleAreaEnvironment(currentAreaKey); resetAll(); }
}
function createTokyoGrimeTexture() {
  const S = 256, c = tokyoCanvas(S, 'rgb(255,255,255)'), r = tokyoRnd;
  const each = (f) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { c.save(); c.translate(ox, oy); f(); c.restore(); } };
  c.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 64; i++) {   // R: 雨だれ（上が濃く、下へ薄くなる縦の筋）
    const x = r(i, 201) * S, y = r(i, 202) * S, len = 18 + r(i, 203) * 110, w = 1 + r(i, 204) * (i % 7 === 0 ? 9 : 3.5), a = 0.2 + r(i, 205) * 0.45;
    each(() => { const g = c.createLinearGradient(0, y, 0, y + len); g.addColorStop(0, `rgba(${Math.round(255 * (1 - a))},255,255,1)`); g.addColorStop(1, 'rgba(255,255,255,1)'); c.fillStyle = g; c.fillRect(x, y, w, len); });
  }
  for (let i = 0; i < 5200; i++) {   // B: 細かいむら
    const x = r(i, 221) * S, y = r(i, 222) * S, s = 1 + r(i, 223) * 3;
    c.fillStyle = `rgba(255,255,${Math.round(255 * (0.35 + r(i, 224) * 0.5))},1)`; c.fillRect(x, y, s, s);
  }
  c.globalCompositeOperation = 'source-over';
  // G: しみ。丸い斑ではなく、雲のような形（自然なむら）の濃い所をしみにする
  const img = c.getImageData(0, 0, S, S), N = tokyoFbm(S, 51, 5);
  for (let i = 0; i < N.length; i++) img.data[i * 4 + 1] = 255 * (1 - 0.8 * THREE.MathUtils.clamp((N[i] - 0.46) * 4.2, 0, 1));
  return tokyoDataTexture(new Uint8Array(img.data), S, S, true, true);
}
// 色あせ（2026-12-26 ユーザー「全体的にビビットな色調に見える。もっと寂れさせて」）: マップの物の色の鮮やかさを落とし、ほこりっぽい灰色へ寄せる。
// 絵は読まない（計算だけ）。質感の高・低どちらでも掛かる。機体・敵・エフェクト・空には掛けない（見分けやすさを残す）
const TOKYO_FADE = { sat: 0.42, tint: [0.95, 0.93, 0.89], dark: 1.0, glow: 0.6 };   // 鮮やかさ（1 = そのまま）・寄せる色・明るさ・光る所（窓明かり・看板）の鮮やかさ
const TOKYO_FADE_GLSL = `
	{
		float tkLum = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
		diffuseColor.rgb = mix( vec3( tkLum ), diffuseColor.rgb, ${TOKYO_FADE.sat.toFixed(2)} ) * vec3( ${TOKYO_FADE.tint.map((v) => (v * TOKYO_FADE.dark).toFixed(3)).join(', ')} );
	}
`;
const TOKYO_FADE_GLOW_GLSL = `
	totalEmissiveRadiance = mix( vec3( dot( totalEmissiveRadiance, vec3( 0.299, 0.587, 0.114 ) ) ), totalEmissiveRadiance, ${TOKYO_FADE.glow.toFixed(2)} );
`;
const TOKYO_GRIME_GLSL = (kind) => `
	{
		vec3 tkGn = normalize( cross( dFdx( vTkW ), dFdy( vTkW ) ) );
		float tkDirt;
		if ( abs( tkGn.y ) > 0.7 ) {
			vec2 tkG = texture2D( tkGrime, vTkW.xz * 0.071 ).gb;
			tkDirt = ( 1.0 - tkG.x ) * 0.7 + ( 1.0 - tkG.y ) * 0.22;${kind === 'road' ? `\n\t\t\ttkDirt *= ${TOKYO_GRIME.road.toFixed(2)};` : ''}
		} else {
			float tkAl = abs( tkGn.x ) > abs( tkGn.z ) ? vTkW.z : vTkW.x;
			float tkSt = texture2D( tkGrime, vec2( tkAl * 0.19, vTkW.y * 0.068 ) ).r;
			vec2 tkG = texture2D( tkGrime, vec2( tkAl, vTkW.y ) * 0.083 + 0.37 ).gb;
			float tkLow = 1.0 - smoothstep( 0.1, 2.6, vTkW.y );
			tkDirt = ( 1.0 - tkSt ) * 0.8 + ( 1.0 - tkG.x ) * 0.5 + tkLow * ( 0.16 + 0.42 * ( 1.0 - tkG.y ) );
		}
		tkDirt = clamp( tkDirt, 0.0, 1.0 ) * tkGrimeK${kind === 'wall' ? ` * mix( 1.0, ${TOKYO_GRIME.glass.toFixed(2)}, tkGlass )` : ''};
		diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.40, 0.36, 0.31 ), tkDirt );
	}
`;

// 材質に、焼き込みの影・映り込み・部屋・爆発の光の計算を入れる（patchTokyoBake から。もとの onBeforeCompile は先に呼ぶ）
// 空からの光の回り込み（2026-12-26 ユーザー「どちらも」＝空と光・画面全体の色の出し方）
//   side = 太陽のある側の空を向いた面ほど、空の光を明るく・背を向けた面ほど暗く（曇り空でも太陽の側が明るい）。頂点ごとに計算
//   bounce = 壁の下のほうに、地面からの照り返しを足す（高さ 4m で半分）
const TOKYO_SKY_WRAP = { side: 0.2, bounce: 0.3, dir: [0.76, 0.35, 0.54] };   // dir = 太陽の方位（dirLight の 35,68,25）を低めに倒した向き
function patchTokyoLight(material, prev) {
  const kind = tokyoLookHigh ? material.userData.tkLight : 'plain', wall = kind === 'wall', road = kind === 'road';
  const nrm = tokyoLookHigh && tokyoNormalMap && !material.userData.noNormal && material.map && tokyoNormalOf.get(material.map) || null;
  const rep = tokyoLookHigh && Boolean(material.map) && material.map.wrapS === THREE.RepeatWrapping;   // くり返す模様（路面・歩道・土）
  const grime = tokyoLookHigh && TOKYO_GRIME.on && TOKYO_GRIME.amount > 0 && !material.userData.noGrime;
  material.extensions = Object.assign({}, material.extensions, { derivatives: wall || Boolean(nrm) || grime });
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    const U = shader.uniforms, C = THREE.ShaderChunk, V = 'varying vec3 vTkW;\nvarying float vTkSkyK;\n#if NUM_POINT_LIGHTS > 0\nvarying vec3 vTkV;\nvarying vec3 vTkN;\n#endif\n' + (nrm ? 'varying vec3 vTkNw;\n' : '');
    if (nrm) U.tkNrm = { value: nrm };
    if (grime) { if (!tokyoLight.grime) tokyoLight.grime = { value: createTokyoGrimeTexture() }; U.tkGrime = tokyoLight.grime; U.tkGrimeK = { value: TOKYO_GRIME.amount }; }
    U.tkBake = tokyoBake.uniforms.tkBake; U.tkBakeP = tokyoBake.uniforms.tkBakeP; U.tkRefl = tokyoLight.refl; U.tkRooms = tokyoLight.rooms; U.tkRoom = tokyoLook.room; U.tkAmb = road ? tokyoLight.ambRoad : tokyoLight.ambWall;
    shader.vertexShader = shader.vertexShader.replace('void main() {', V + 'void main() {')
      .replace('#include <lights_lambert_vertex>', TOKYO_WORLD_GLSL + '\tvTkSkyK = 1.0 + ' + TOKYO_SKY_WRAP.side.toFixed(2) + ' * dot( inverseTransformDirection( transformedNormal, viewMatrix ), vec3( ' + TOKYO_SKY_WRAP.dir.map((v) => v.toFixed(3)).join(', ') + ' ) );\n#if NUM_POINT_LIGHTS > 0\n\tvTkV = mvPosition.xyz; vTkN = transformedNormal;\n#endif\n' + (nrm ? '\tvTkNw = normalize( mat3( modelMatrix ) * objectNormal );\n' : '') + C.lights_lambert_vertex.replace('#if NUM_POINT_LIGHTS > 0', '#if 0'));
    let f = shader.fragmentShader.replace('void main() {', V + TOKYO_BAKE_GLSL() + (wall || road ? 'uniform vec3 tkAmb;\n' + TOKYO_REFLECT_GLSL : '') + (wall ? 'uniform sampler2D tkRooms;\nuniform float tkRoom;\n' : '') + 'void main() {');
    // くり返す模様には、同じ絵を約 7 倍に引き伸ばした濃淡を重ねる（数 m の大きさのむら。遠くがのっぺりしない・くり返しが目立たない）
    if (wall || road || rep) f = f.replace('#include <map_fragment>', 'vec4 tkMap = texture2D( map, vUv );\n' + (rep ? '\t{ vec2 tkU2 = vUv.yx * 0.137 + 0.21; tkMap.rgb *= mix( 1.0, clamp( texture2D( map, tkU2, 2.0 ).g / max( 0.02, texture2D( map, tkU2, 8.0 ).g ), 0.55, 1.6 ), 0.65 ); }\n' : '') + '\tdiffuseColor.rgb *= tkMap.rgb;');
    if (wall) f = f.replace('#include <color_fragment>', 'float tkShade = 1.0, tkGlass = clamp( 1.0 - tkMap.a * 2.0, 0.0, 1.0 );\n#ifdef USE_COLOR\n\ttkShade = min( 1.0, max( vColor.r, max( vColor.g, vColor.b ) ) * 1.25 );\n\tdiffuseColor.rgb *= mix( vec3( tkShade ), vColor, clamp( tkMap.a * 2.0 - 1.0, 0.0, 1.0 ) );\n#endif')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + TOKYO_GLASS_GLSL);
    if (grime) f = f.replace('void main() {', 'uniform sampler2D tkGrime;\nuniform float tkGrimeK;\nvoid main() {').replace('#include <alphatest_fragment>', TOKYO_GRIME_GLSL(kind) + '#include <alphatest_fragment>');
    if (!material.userData.noFade) f = f.replace('#include <alphatest_fragment>', TOKYO_FADE_GLSL + '#include <alphatest_fragment>').replace('#include <lights_lambert_vertex>', '#include <lights_lambert_vertex>').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + TOKYO_FADE_GLOW_GLSL);
    f = f.replace('#include <lightmap_fragment>', 'vec2 tkLit = tkBakeLit();\n' + (wall || road ? '\treflectedLight.indirectDiffuse += tkAmb * PI;\n' : '') + (wall ? '\treflectedLight.indirectDiffuse += tkAmb * PI * vec3( 1.08, 1.0, 0.9 ) * ( ' + TOKYO_SKY_WRAP.bounce.toFixed(2) + ' * exp2( -max( vTkW.y, 0.0 ) * 0.25 ) );\n' : '') + '\treflectedLight.indirectDiffuse *= tkLit.y * vTkSkyK;')
      // 日かげの画素と、太陽に背を向けた面では、機体の影の絵を読まない
      .replace('* getShadowMask();', `* tkLit.x;
	if ( tkLit.x > 0.02 && reflectedLight.directDiffuse.g > 0.0005 ) reflectedLight.directDiffuse *= getShadowMask();
	#if NUM_POINT_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		if ( pointLights[ i ].color.r > 0.0 ) {
			vec3 tkL = pointLights[ i ].position - vTkV; float tkLd = length( tkL );
			reflectedLight.directDiffuse += diffuseColor.rgb * pointLights[ i ].color * punctualLightIntensityToIrradianceFactor( tkLd, pointLights[ i ].distance, pointLights[ i ].decay ) * max( 0.0, dot( normalize( vTkN ), tkL / tkLd ) );
		}
	}
	#pragma unroll_loop_end
	#endif`);
    if (wall) f = f.replace('#include <envmap_fragment>', (material.userData.noFade ? '' : `\ttkShine = mix( vec3( dot( tkShine, vec3( 0.299, 0.587, 0.114 ) ) ), tkShine, ${TOKYO_FADE.glow.toFixed(2)} );\n`) + '\toutgoingLight += tkShine;');   // 窓の奥の部屋・映り込みも色あせさせる
    // 計測用: 太陽と空の光を、頂点ごとの値の代わりに画素ごとに計算する
    if (nrm) f = f.replace('void main() {', 'uniform sampler2D tkNrm;\nvoid main() {').replace('#include <specularmap_fragment>', TOKYO_NORMAL_GLSL)
      .split('( gl_FrontFacing ) ? vIndirectFront : vIndirectBack').join('tkInd').split('( gl_FrontFacing ) ? vLightFront : vLightBack').join('tkDir')
      .split('reflectedLight.indirectDiffuse += vIndirectFront;').join('reflectedLight.indirectDiffuse += tkInd;').split('reflectedLight.directDiffuse = vLightFront;').join('reflectedLight.directDiffuse = tkDir;');
    if (road) f = f.replace('#include <envmap_fragment>', `	float tkWet = 1.0 - tkMap.a;
	if ( tkWet > 0.02 ) { vec3 tkV = normalize( vTkW - cameraPosition ); float tkF = 1.0 - abs( tkV.y ); tkF *= tkF; outgoingLight = mix( outgoingLight, tkSky( vec3( tkV.x, abs( tkV.y ), tkV.z ) ), tkWet * ( 0.04 + 0.45 * tkF * tkF ) ); }`);
    shader.fragmentShader = f;
  };
  return 'tkLight:' + kind + (nrm ? ':n' : '') + (rep ? ':r' : '') + (grime ? ':g' : '') + (material.userData.noFade ? '' : ':f');
}


// ---------------------------------------------------------------- 画面全体の色の出し方（フィルム調。2026-12-26 ユーザー「どちらも」）
// 明るい所を白飛びさせず、なだらかに丸める（0.75 より上を圧縮: 1.0 → 約 0.93、1.5 → 約 1.0）。暗い所は少し締める。中間は変えない
// 3D の絵すべて（マップ・機体・敵・エフェクト）に掛かる。HUD（DOM）と空（専用のシェーダー）には掛からない
// 光の計算そのもの（リニア空間）には変えていない: ゲーム中の全部の色の調整し直しが要るため
// 強さは renderer.toneMappingExposure（1 = あり、0 = なし）で切り替える（シェーダーの作り直しが要らない）
const FILM_TONE = { on: true };
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\(\s*vec3 color\s*\)\s*\{[^}]*\}/, `vec3 CustomToneMapping( vec3 color ) {
	vec3 tkX = max( color, 0.0 ) * 1.04;
	vec3 tkY = mix( tkX, 0.75 + 0.25 * ( 1.0 - exp( -( tkX - 0.75 ) * 4.0 ) ), step( 0.75, tkX ) );
	tkY = mix( tkY, tkY * tkY * ( 3.0 - 2.0 * tkY ), 0.18 );
	return mix( color, tkY, toneMappingExposure );
}`);
renderer.toneMapping = THREE.CustomToneMapping;
function setFilmTone(on) {
  FILM_TONE.on = Boolean(on);
  renderer.toneMappingExposure = FILM_TONE.on ? 1 : 0;
  const btn = document.getElementById('filmToneBtn');
  if (btn) btn.textContent = FILM_TONE.on ? tx('drawer.film_on') : tx('drawer.film_off');
}
setFilmTone(true);

// ---------------------------------------------------------------- 計測用: fps の表示（設定ドロワー。端末に保存しない）
// 画面の左上に「fps / 1 枚の時間 ms / 描く解像度の倍率」を出す。遅いと解像度が自動で下がるので、倍率も並べて見る
const perfReadout = { on: false, el: null, frames: 0, last: 0, raf: 0 };
function setPerfReadout(on) {
  const P = perfReadout;
  P.on = Boolean(on);
  const btn = document.getElementById('perfReadoutBtn');
  if (btn) btn.textContent = P.on ? tx('drawer.perf_readout_on') : tx('drawer.perf_readout_off');
  if (P.on && !P.el) {
    P.el = document.createElement('div');
    P.el.id = 'perfReadout';
    P.el.style.cssText = 'position:fixed;left:6px;top:6px;z-index:9999;padding:2px 6px;border-radius:4px;background:rgba(5,5,5,0.6);color:rgba(255,255,255,0.8);font:11px/1.3 monospace;pointer-events:none;';
    document.body.appendChild(P.el);
  }
  if (P.el) P.el.style.display = P.on ? 'block' : 'none';
  cancelAnimationFrame(P.raf);
  if (!P.on) return;
  P.frames = 0; P.last = performance.now();
  const tick = (now) => {      // frames は stepFrame（17）が数える
    if (now - P.last >= 1000) {
      const ms = (now - P.last) / Math.max(1, P.frames);
      P.el.textContent = `${(1000 / ms).toFixed(1)} fps  ${ms.toFixed(1)} ms  x${renderScale.current.toFixed(2)}`;
      P.frames = 0; P.last = now;
    }
    P.raf = requestAnimationFrame(tick);
  };
  P.raf = requestAnimationFrame(tick);
}
{
  const nb = document.getElementById('tokyoNormalBtn'), pb = document.getElementById('perfReadoutBtn'), gb = document.getElementById('tokyoGrimeBtn');
  { const fb = document.getElementById('filmToneBtn'); if (fb) fb.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setFilmTone(!FILM_TONE.on); }); }
  if (gb) gb.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setTokyoGrime(!TOKYO_GRIME.on); });
  if (nb) nb.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setTokyoNormalMap(!tokyoNormalMap); });
  if (pb) pb.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setPerfReadout(!perfReadout.on); });
  syncTokyoNormalButton();
}
