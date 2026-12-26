// ============================================================================
// 02j-post-fx.js
// 画面の仕上げ（後掛けの処理）。2026-12-26 ユーザー「試してみて」（光のにじみ・周辺を少し暗く。重さを測るボタン付き）
//  - 3D の絵をいったん別の絵（画面と同じ大きさ）に描き、明るい所だけを 1/4 の大きさでぼかして重ねる（光のにじみ）。
//    四隅へ向かって少し暗くする（周辺減光）。全マップ・ビューワーにも掛かる。HUD（DOM）には掛からない
//  - 重さ: 画面全体をもう 1 回塗る（＋ 1/4 の大きさで 5 回）。描画回数 +6。三角形は増えない
//  - renderer.render を包む: 場面（scene）を画面へ描くときだけ仕上げを通す。別の絵へ描くとき・ほかの場面はそのまま
//  - 設定ドロワーの計測用「🧪 光のにじみ: あり／なし」（既定は あり。端末に保存しない）
// 主な定義: POST_FX, setPostFx
// ============================================================================
const POST_FX = { on: true, threshold: 0.62, knee: 0.22, strength: 0.85, vignette: 0.3, rt: null, a: null, b: null, w: 0, h: 0, busy: false };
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
    const qw = Math.max(2, w >> 2), qh = Math.max(2, h >> 2);
    P.a = new THREE.WebGLRenderTarget(qw, qh, Object.assign({ depthBuffer: false }, opt)); P.b = new THREE.WebGLRenderTarget(qw, qh, Object.assign({ depthBuffer: false }, opt));
    P.w = w; P.h = h;
  };
  const pass = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); base(quadScene, cam); };
  renderer.render = function (s, c) {
    if (!P.on || P.busy || s !== scene || renderer.getRenderTarget() !== null) return base(s, c);
    renderer.getDrawingBufferSize(size);
    if (size.x < 8 || size.y < 8) return base(s, c);
    if (size.x !== P.w || size.y !== P.h) resize(size.x, size.y);
    P.busy = true;
    const auto = renderer.info.autoReset; let restore = null;
    try {
      renderer.setRenderTarget(P.rt); base(s, c);
      const sm = renderer.shadowMap, drawShadows = sm.render;   // 仕上げの描画では影の処理を通さない（05d の影の描き直しの間隔を乱さない）
      sm.render = () => {}; restore = () => { sm.render = drawShadows; };
      renderer.info.autoReset = false;   // 仕上げの 6 回で、描画回数・三角形の数（renderer.info）を消さない
      bright.uniforms.tSrc.value = P.rt.texture; bright.uniforms.uPx.value.set(1 / size.x, 1 / size.y); bright.uniforms.uTh.value.set(P.threshold, P.knee); pass(bright, P.a);
      blur.uniforms.tSrc.value = P.a.texture; blur.uniforms.uDir.value.set(1 / P.a.width, 0); pass(blur, P.b);
      blur.uniforms.tSrc.value = P.b.texture; blur.uniforms.uDir.value.set(0, 1 / P.a.height); pass(blur, P.a);
      blur.uniforms.tSrc.value = P.a.texture; blur.uniforms.uDir.value.set(2.5 / P.a.width, 0); pass(blur, P.b);   // 2 回目は幅を広げる（やわらかく広がるにじみ）
      blur.uniforms.tSrc.value = P.b.texture; blur.uniforms.uDir.value.set(0, 2.5 / P.a.height); pass(blur, P.a);
      final.uniforms.tSrc.value = P.rt.texture; final.uniforms.tGlow.value = P.a.texture; final.uniforms.uK.value.set(P.strength, P.vignette); pass(final, null);
    } finally { if (restore) restore(); renderer.info.autoReset = auto; renderer.setRenderTarget(null); P.busy = false; }
  };
}
function setPostFx(on) {
  POST_FX.on = Boolean(on);
  const btn = document.getElementById('postFxBtn');
  if (btn) btn.textContent = POST_FX.on ? tx('drawer.post_on') : tx('drawer.post_off');
}
{ const b = document.getElementById('postFxBtn'); if (b) b.addEventListener('click', (e) => { e.stopPropagation(); MechAudio.playUiClick(); setPostFx(!POST_FX.on); }); }
