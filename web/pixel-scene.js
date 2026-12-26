'use strict';
// 画素の重さの計測（Three.js r128）。pixel.gd（Godot 版）と同じ配置・同じ画素数。
(async () => {
  const BASE = 1179 * 2085, SCALES = [0.5, 0.75, 1, 1.5, 2], D = Math.PI / 180;
  const CASES = [['単純な材質', false, false, false], ['質感', true, false, false], ['質感＋影', true, true, false], ['質感＋影＋煙24枚', true, true, true]];
  const quick = new URLSearchParams(location.search).has('quick'), WARM = quick ? 200 : 1200, MEAS = quick ? 400 : 4000, STOP = quick ? 0 : 15, KEY = 'bm.webPixel.v1';
  document.body.insertAdjacentHTML('beforeend', '<div id="ui"><div id="live">読み込み中…</div><div id="log"></div><div class="btns"><button class="main" id="go" disabled>画素テストを始める（約2分）</button><button id="cp" disabled>結果をコピー</button><a class="b" href="./">一覧に戻る</a></div></div>');
  const $ = i => document.getElementById(i), canvas = $('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputEncoding = THREE.sRGBEncoding; renderer.shadowMap.type = THREE.BasicShadowMap;
  const data = await (await fetch('pixel/layout.json')).json(), L = new THREE.TextureLoader();
  const load = (n, srgb) => new Promise((ok, ng) => L.load('pixel/' + n + '.png', t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.encoding = THREE.sRGBEncoding; ok(t); }, undefined, ng));
  const mat = async n => { const [a, b, c] = await Promise.all([load(n + '_albedo', true), load(n + '_normal'), load(n + '_orm')]); return new THREE.MeshStandardMaterial({ map: a, normalMap: b, roughnessMap: c, metalnessMap: c, roughness: 1, metalness: 1 }); };
  const lin = (r, g, b) => new THREE.Color(r, g, b).convertSRGBToLinear(), plain = (r, g, b) => new THREE.MeshStandardMaterial({ color: lin(r, g, b), roughness: 0.8 });
  const [wall, road, sky, smokeTex] = await Promise.all([mat('wall'), mat('road'), load('sky', true), load('smoke', true)]), wall0 = plain(0.6, 0.57, 0.52), road0 = plain(0.3, 0.3, 0.3);
  const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(lin(0.6, 0.64, 0.68).getHex(), 0.006); scene.fog.color.copy(lin(0.6, 0.64, 0.68));
  sky.mapping = THREE.EquirectangularReflectionMapping; scene.background = sky; scene.environment = new THREE.PMREMGenerator(renderer).fromEquirectangular(sky).texture;
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  const dir = new THREE.Vector3(Math.sin(35 * D) * Math.cos(50 * D), Math.sin(50 * D), Math.cos(35 * D) * Math.cos(50 * D));
  sun.target.position.set(0, 0, -40); sun.position.copy(dir).multiplyScalar(120).add(sun.target.position); scene.add(sun, sun.target);
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.002; Object.assign(sun.shadow.camera, { left: -65, right: 65, top: 65, bottom: -65, near: 1, far: 260 });
  const cam = new THREE.PerspectiveCamera(75, 1, 0.05, 400); scene.add(cam);
  const box = (w, h, d, uv) => {
    const a = w / 2, c = d / 2, P = [], N = [], U = [], I = [];
    const Q = [[[-a, 0, c], [a, 0, c], [a, h, c], [-a, h, c], [0, 0, 1], w, h], [[a, 0, -c], [-a, 0, -c], [-a, h, -c], [a, h, -c], [0, 0, -1], w, h], [[a, 0, c], [a, 0, -c], [a, h, -c], [a, h, c], [1, 0, 0], d, h], [[-a, 0, -c], [-a, 0, c], [-a, h, c], [-a, h, -c], [-1, 0, 0], d, h], [[-a, h, c], [a, h, c], [a, h, -c], [-a, h, -c], [0, 1, 0], w, d]];
    Q.forEach((q, k) => { for (let i = 0; i < 4; i++) { P.push(...q[i]); N.push(...q[4]); } U.push(0, 0, q[5] / uv, 0, q[5] / uv, q[6] / uv, 0, q[6] / uv); const o = k * 4; I.push(o, o + 1, o + 2, o, o + 2, o + 3); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
  };
  const surf = [], add = (g, x, y, z, yaw, rich, simple) => { const m = new THREE.Mesh(g, rich); m.position.set(x, y, z); m.rotation.y = yaw; m.castShadow = m.receiveShadow = true; scene.add(m); surf.push([m, rich, simple]); };
  add(box(120, 0.01, 260, 6), 0, -0.01, -100, 0, road, road0);
  for (const b of data.buildings) add(box(b[2], b[4], b[3], 12), b[0], 0, b[1], 0, wall, wall0);
  for (const p of data.props) add(box(p[2], p[4], p[3], 3), p[0], 0, p[1], p[5], road, road0);
  const smoke = new THREE.Group(), sm = new THREE.MeshBasicMaterial({ map: smokeTex, transparent: true, depthWrite: false, fog: false }); cam.add(smoke);
  for (const q of data.smoke) { const m = new THREE.Mesh(new THREE.PlaneGeometry(q[3], q[3]), sm); m.position.set(q[0], q[1], q[2]); smoke.add(m); }
  let sNow = 1, clock = 0, last = 0, live = [], shown = 0, run = null, cpu = 0;
  const setScale = s => { sNow = s; const W = innerWidth, H = innerHeight; renderer.setPixelRatio(s * Math.sqrt(BASE / (W * H))); renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix(); };
  const setCase = i => { const c = CASES[i]; for (const q of surf) q[0].material = c[1] ? q[1] : q[2]; sun.castShadow = c[2]; renderer.shadowMap.enabled = c[2]; for (const m of [wall, road, wall0, road0]) m.needsUpdate = true; smoke.visible = c[3]; };
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'), gpu = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  setCase(3); setScale(1); addEventListener('resize', () => setScale(sNow));
  let text = ''; try { text = localStorage.getItem(KEY) || ''; } catch (e) { /* 保存なし */ }
  $('log').textContent = text || '低電力モードをオフにしてから始めてください。\n計測中は画面に触らないでください。'; $('go').disabled = false; $('cp').disabled = !text;
  const begin = () => { if (run.si === 0) { setCase(run.ci); text += `■${CASES[run.ci][0]}\n倍率%/fps/下位1%/描画ms/描画回数/画素\n`; } setScale(SCALES[run.si]); run.t0 = performance.now(); run.ms = []; cpu = 0; };
  $('go').onclick = () => { $('go').disabled = $('cp').disabled = true; text = `[画素テスト Three.js r${THREE.REVISION}] ${new Date().toLocaleString('ja-JP')}\n${navigator.userAgent}\nGPU=${gpu} 基準=${BASE}画素\n`; run = { ci: 0, si: 0 }; begin(); };
  $('cp').onclick = () => bmCopy(text, $('cp'));
  document.addEventListener('visibilitychange', () => { last = 0; if (document.hidden && run) { run = null; $('go').disabled = false; $('log').textContent = '画面が切り替わったため中断しました。もう一度始めてください。'; } });
  const tick = now => {
    requestAnimationFrame(tick); const ms = last ? now - last : 0; last = now; clock += ms / 1000;
    cam.position.set(Math.sin(clock * 0.4) * 2, 4.5, 6 + Math.sin(clock * 0.3) * 4); cam.rotation.set(0.05, Math.sin(clock * 0.5) * 0.35, 0, 'YXZ');
    const a = performance.now(); renderer.render(scene, cam); const b = performance.now(); if (ms <= 0) return;
    live.push(ms); if (live.length > 30) live.shift();
    if (now - shown > 250) { shown = now; const m = live.reduce((x, y) => x + y, 0) / live.length; $('live').textContent = `Three.js r${THREE.REVISION}\n${(1000 / m).toFixed(1)} fps（${m.toFixed(1)} ms） 倍率 ${sNow * 100}%`; }
    if (!run) return; const el = performance.now() - run.t0; if (el < WARM) return; run.ms.push(ms); cpu += b - a; if (el < WARM + MEAS) return;
    const s = bmStats(run.ms); text += `${SCALES[run.si] * 100}/${s.fps.toFixed(1)}/${s.low.toFixed(1)}/${(cpu / run.ms.length).toFixed(1)}/${renderer.info.render.calls}/${canvas.width}x${canvas.height}\n`;
    run.si++; if (run.si >= SCALES.length || s.fps < STOP) { run.si = 0; run.ci++; }
    if (run.ci >= CASES.length) { run = null; text += '完了\n'; try { localStorage.setItem(KEY, text); } catch (e) { /* 保存なし */ } setCase(3); setScale(1); $('go').disabled = $('cp').disabled = false; $('go').textContent = 'もう一度測る'; document.body.dataset.done = '1'; } else begin();
    $('log').textContent = text; $('log').scrollTop = 1e6;
  };
  requestAnimationFrame(tick);
})().catch(e => { document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;top:40%;padding:20px">起動できませんでした: ' + String(e && e.message || e).replace(/</g, '&lt;') + '</p>'); });
