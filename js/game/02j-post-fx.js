// ============================================================================
// 02j-post-fx.js
// 画面の仕上げ（後掛けの処理）。2026-12-26 ユーザー「試してみて」（光のにじみ・周辺を少し暗く。重さを測るボタン付き）
//  - 3D の絵をいったん別の絵（画面と同じ大きさ）に描き、明るい所だけを 1/4 の大きさでぼかして重ねる（光のにじみ）。
//    四隅へ向かって少し暗くする（周辺減光）。全マップ・ビューワーにも掛かる。HUD（DOM）には掛からない
//  - 重さ: 画面全体をもう 1 回塗る（＋ 1/4 の大きさで 5 回）。描画回数 +6。三角形は増えない
//  - renderer.render を包む: 場面（scene）を画面へ描くときだけ仕上げを通す。別の絵へ描くとき・ほかの場面はそのまま
//  - 設定ドロワーの計測用「🧪 光のにじみ: あり／なし」（既定は あり。端末に保存しない）
//  - モーションブラー（2026-12-26 ユーザーの指示。設定「一般」、既定 OFF、端末に保存）: カメラの動きの分だけ、流れた向きにぼかす。
//    奥行きの絵（WebGL2）から画面の各点の場所を求め、前のフレームでどこに見えていたかとの差を使う。シャッターの長さは時間で決める（MOTION_BLUR.shutter）ので、
//    30fps でも 60fps でも、同じ速さなら同じ長さにぼける。自機と近い敵（keep）はぼかさない（狙いやすさのため）。場面が切り替わった瞬間もぼかさない
// 主な定義: POST_FX, setPostFx, MOTION_BLUR, setMotionBlur
// ============================================================================
const POST_FX = { on: true, threshold: 0.62, knee: 0.22, strength: 0.85, vignette: 0.3, rt: null, a: null, b: null, w: 0, h: 0, busy: false };
const MOTION_BLUR_KEY = 'bm.motionBlur.v1';
const MOTION_BLUR = { on: false, ok: Boolean(renderer.capabilities.isWebGL2), shutter: 1 / 120, max: 0.04, keepR: 3.2, cutDist: 5, cutDot: 0.7, last: 0, prev: new THREE.Matrix4(), pos: new THREE.Vector3(), dir: new THREE.Vector3(), amount: 0 };
try { MOTION_BLUR.on = MOTION_BLUR.ok && localStorage.getItem(MOTION_BLUR_KEY) === 'on'; } catch (_) {}
{
  const P = POST_FX, size = new THREE.Vector2(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quadScene = new THREE.Scene();
  const VS = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
  const mk = (uniforms, fs) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: 'varying vec2 vUv;\n' + fs, depthTest: false, depthWrite: false, fog: false });
  // 明るい所だけ取り出して 1/4 に縮める（4 点の平均）
  const bright = mk({ tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uTh: { value: new THREE.Vector2(P.threshold, P.knee) } }, `uniform sampler2D tSrc; uniform vec2 uPx, uTh;
void main() {
	vec3 c = ( texture2D( tSrc, vUv + uPx * vec2( -1.0, -1.0 ) ).rgb + texture2D( tSrc, vUv + uPx * vec2( 1.0, -1.0 ) ).rgb + texture2D( tSrc, vUv + uPx * vec2( -1.0, 1.0 ) ).rgb + texture2D( tSrc, vUv + uPx ).rgb ) * 0.25;
	float l = max( c.r, max( c.g, c.b ) );
	gl_FragColor = vec4( c * smoothstep( uTh.x - uTh.y, uTh.x + uTh.y, l ), 1.0 );
}`);
  // ぼかし（9 点ぶんを 5 回の読み出しで）
  const blur = mk({ tSrc: { value: null }, uDir: { value: new THREE.Vector2() } }, `uniform sampler2D tSrc; uniform vec2 uDir;
void main() {
	vec3 c = texture2D( tSrc, vUv ).rgb * 0.2270270;
	c += ( texture2D( tSrc, vUv + uDir * 1.3846154 ).rgb + texture2D( tSrc, vUv - uDir * 1.3846154 ).rgb ) * 0.3162162;
	c += ( texture2D( tSrc, vUv + uDir * 3.2307692 ).rgb + texture2D( tSrc, vUv - uDir * 3.2307692 ).rgb ) * 0.0702703;
	gl_FragColor = vec4( c, 1.0 );
}`);
  // 仕上げ: もとの絵 ＋ にじみ、四隅を少し暗く
  const final = mk({ tSrc: { value: null }, tGlow: { value: null }, uK: { value: new THREE.Vector2(P.strength, P.vignette) } }, `uniform sampler2D tSrc, tGlow; uniform vec2 uK;
void main() {
	vec3 c = texture2D( tSrc, vUv ).rgb + texture2D( tGlow, vUv ).rgb * uK.x;
	vec2 d = vUv - 0.5;
	c *= 1.0 - uK.y * smoothstep( 0.2, 0.75, dot( d, d ) * 2.0 );
	gl_FragColor = vec4( c, 1.0 );
}`);
  // モーションブラー付きの仕上げ: もとの絵を、動いた向きに 8 点で平均する
  const MB = MOTION_BLUR, KEEP = 4;
  const finalBlur = mk({ tSrc: { value: null }, tGlow: { value: null }, tDepth: { value: null }, uK: { value: new THREE.Vector2() }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uAmt: { value: new THREE.Vector4() },
    uKeep: { value: Array.from({ length: KEEP }, () => new THREE.Vector4(0, -9999, 0, 1)) } }, `precision highp sampler2D;
uniform sampler2D tSrc, tGlow, tDepth; uniform vec2 uK; uniform mat4 uInv, uPrev; uniform vec4 uAmt, uKeep[ ${KEEP} ];
vec3 worldAt( vec2 uv ) { vec4 p = uInv * vec4( vec3( uv, texture2D( tDepth, uv ).r ) * 2.0 - 1.0, 1.0 ); return p.xyz / p.w; }
float keepAt( vec3 w ) {
	float k = 0.0;
	for ( int i = 0; i < ${KEEP}; i ++ ) k = max( k, 1.0 - smoothstep( 0.8, 1.15, length( ( w - uKeep[ i ].xyz ) * vec3( 1.0, 0.8, 1.0 ) ) / uKeep[ i ].w ) );
	return k;
}
void main() {
	vec3 c = texture2D( tSrc, vUv ).rgb, w = worldAt( vUv );
	vec4 q = uPrev * vec4( w, 1.0 );
	vec2 v = q.w > 0.01 ? ( vUv - ( q.xy / q.w * 0.5 + 0.5 ) ) * uAmt.x * ( 1.0 - keepAt( w ) ) : vec2( 0.0 );
	float len = length( v * vec2( uAmt.z, 1.0 ) );
	v *= min( 1.0, uAmt.y / max( len, 1e-6 ) );
	if ( len > uAmt.w ) {
		float n = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ), s = 1.0;
		for ( int i = 0; i < 8; i ++ ) {
			vec2 u = clamp( vUv + v * ( ( float( i ) + n ) / 8.0 - 0.5 ), 0.001, 0.999 );
			float a = 1.0 - keepAt( worldAt( u ) );      // ぼかさない機体の色を、まわりへにじませない
			c += texture2D( tSrc, u ).rgb * a; s += a;
		}
		c /= s;
	}
	c += texture2D( tGlow, vUv ).rgb * uK.x;
	vec2 d = vUv - 0.5;
	c *= 1.0 - uK.y * smoothstep( 0.2, 0.75, dot( d, d ) * 2.0 );
	gl_FragColor = vec4( c, 1.0 );
}`);
  const vp = new THREE.Matrix4(), camPos = new THREE.Vector3(), camDir = new THREE.Vector3(), nearUnits = [];
  // 前のフレームとの差を uniform に入れる。ぼかすときだけ true
  const setupBlur = (c, w, h) => {
    const now = performance.now(), dt = (now - MB.last) / 1000, u = finalBlur.uniforms;
    vp.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    camPos.setFromMatrixPosition(c.matrixWorld); c.getWorldDirection(camDir);
    const cut = !(dt > 0.001 && dt < 0.12) || camPos.distanceTo(MB.pos) > MB.cutDist || camDir.dot(MB.dir) < MB.cutDot;      // 場面の切り替わり・止まっていたあと
    MB.amount = cut || modelViewer.open || hudEditor.open ? 0 : Math.min(1, MB.shutter / dt);
    u.uPrev.value.copy(MB.prev); u.uInv.value.copy(vp).invert(); u.uAmt.value.set(MB.amount, MB.max, w / h, 0.75 / h);
    MB.prev.copy(vp); MB.pos.copy(camPos); MB.dir.copy(camDir); MB.last = now;
    if (!MB.amount) return false;
    nearUnits.length = 0;
    for (const e of enemies) if (e.pos && !e.isDestroyed) nearUnits.push(e);
    const far = (e) => (e === lockSystem.lockedTarget ? -1 : e.pos.distanceToSquared(camPos));      // ロックオンしている相手は必ず入れる
    nearUnits.sort((a, b) => far(a) - far(b));
    u.uKeep.value.forEach((k, i) => {
      if (i === 0) k.set(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z, MB.keepR);
      else if (nearUnits[i - 1]) { const p = getEnemyCoreCenter(nearUnits[i - 1]); k.set(p.x, p.y, p.z, MB.keepR); } else k.set(0, -9999, 0, 1);
    });
    return true;
  };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), final);
  quad.frustumCulled = false;
  quadScene.add(quad);
  const base = renderer.render.bind(renderer);
  const resize = (w, h) => {
    for (const k of ['rt', 'a', 'b']) if (P[k]) P[k].dispose();
    const opt = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, stencilBuffer: false };
    // 輪郭のぎざぎざを抑える描き方（アンチエイリアス）は、別の絵へ描くと効かなくなるので、WebGL2 では 4 倍の多重サンプルの絵にする
    const aa = renderer.capabilities.isWebGL2 && renderer.getContext().getContextAttributes().antialias;
    P.rt = aa ? new THREE.WebGLMultisampleRenderTarget(w, h, opt) : new THREE.WebGLRenderTarget(w, h, opt);
    P.deep = MB.on;
    if (MB.on) P.rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    const qw = Math.max(2, w >> 2), qh = Math.max(2, h >> 2);
    P.a = new THREE.WebGLRenderTarget(qw, qh, Object.assign({ depthBuffer: false }, opt)); P.b = new THREE.WebGLRenderTarget(qw, qh, Object.assign({ depthBuffer: false }, opt));
    P.w = w; P.h = h;
  };
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); base(quadScene, cam); };
  renderer.render = function (s, c) {
    if ((!P.on && !MB.on) || P.busy || s !== scene || renderer.getRenderTarget() !== null) return base(s, c);
    renderer.getDrawingBufferSize(size);
    if (size.x < 8 || size.y < 8) return base(s, c);
    if (size.x !== P.w || size.y !== P.h || MB.on !== P.deep) resize(size.x, size.y);
    P.busy = true;
    const auto = renderer.info.autoReset; let restore = null;
    try {
      renderer.setRenderTarget(P.rt); base(s, c);
      const sm = renderer.shadowMap, drawShadows = sm.render;   // 仕上げの描画では影の処理を通さない（05d の影の描き直しの間隔を乱さない）
      sm.render = () => {}; restore = () => { sm.render = drawShadows; };
      renderer.info.autoReset = false;   // 仕上げの 6 回で、描画回数・三角形の数（renderer.info）を消さない
      if (P.on) {
        bright.uniforms.tSrc.value = P.rt.texture; bright.uniforms.uPx.value.set(1 / size.x, 1 / size.y); bright.uniforms.uTh.value.set(P.threshold, P.knee); pass(bright, P.a);
        blur.uniforms.tSrc.value = P.a.texture; blur.uniforms.uDir.value.set(1 / P.a.width, 0); pass(blur, P.b);
        blur.uniforms.tSrc.value = P.b.texture; blur.uniforms.uDir.value.set(0, 1 / P.a.height); pass(blur, P.a);
        blur.uniforms.tSrc.value = P.a.texture; blur.uniforms.uDir.value.set(2.5 / P.a.width, 0); pass(blur, P.b);   // 2 回目は幅を広げる（やわらかく広がるにじみ）
        blur.uniforms.tSrc.value = P.b.texture; blur.uniforms.uDir.value.set(0, 2.5 / P.a.height); pass(blur, P.a);
      }
      const out = MB.on && setupBlur(c, size.x, size.y) ? finalBlur : final, u = out.uniforms;
      u.tSrc.value = P.rt.texture; u.tGlow.value = P.a.texture; u.uK.value.set(P.on ? P.strength : 0, P.on ? P.vignette : 0);
      if (out === finalBlur) u.tDepth.value = P.rt.depthTexture;
      pass(out, null);
    } finally { if (restore) restore(); renderer.info.autoReset = auto; renderer.setRenderTarget(null); P.busy = false; }
  };
}
function setPostFx(on) {
  POST_FX.on = Boolean(on);
  const btn = document.getElementById('postFxBtn');
  if (btn) btn.textContent = POST_FX.on ? tx('drawer.post_on') : tx('drawer.post_off');
}
{ const b = document.getElementById('postFxBtn'); if (b) b.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setPostFx(!POST_FX.on); }); }

// 設定「モーションブラー」。WebGL2 が使えない端末では、行ごと隠す
function setMotionBlur(on) {
  MOTION_BLUR.on = Boolean(on) && MOTION_BLUR.ok; MOTION_BLUR.last = 0;
  try { localStorage.setItem(MOTION_BLUR_KEY, MOTION_BLUR.on ? 'on' : 'off'); } catch (_) {}
  syncMotionBlurButton();
}
function syncMotionBlurButton() {
  const b = document.getElementById('motionBlurBtn');
  if (!b) return;
  b.textContent = MOTION_BLUR.on ? tx('drawer.mblur_on') : tx('drawer.mblur_off');
  b.style.opacity = MOTION_BLUR.on ? '' : '0.55';
  if (!MOTION_BLUR.ok) b.parentElement.style.display = 'none';
}
{ const b = document.getElementById('motionBlurBtn'); if (b) b.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setMotionBlur(!MOTION_BLUR.on); }); }
syncMotionBlurButton();
