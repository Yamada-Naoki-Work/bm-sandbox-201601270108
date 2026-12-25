'use strict';
// Godot 版（web.gd）と同じ場面。ゲーム本体と同じ Three.js r128。
(() => {
  const lin = c => new THREE.Color(c).convertSRGBToLinear(); // r128 は色を自動で変換しない
  const canvas = document.getElementById('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.type = THREE.BasicShadowMap;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#1a1d24');
  scene.add(new THREE.AmbientLight(lin('#6c7a90'), 0.8));
  const D = Math.PI / 180, sun = new THREE.DirectionalLight(0xffffff, 1.0);
  // 向きは Godot の rotation_degrees (-50, 35, 0) と同じ
  sun.position.set(Math.sin(35 * D) * Math.cos(50 * D), Math.sin(50 * D), Math.cos(35 * D) * Math.cos(50 * D)).multiplyScalar(80);
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 200 }); sun.shadow.bias = -0.001;
  scene.add(sun);
  const cam = new THREE.PerspectiveCamera(75, 1, 0.05, 400);
  cam.position.set(0, 26, 48); cam.rotation.set(-28 * D, 0, 0);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: lin('#3a3f48'), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.castShadow = true; scene.add(ground);
  const geo = new THREE.BoxGeometry(1, 1, 1), boxes = [];
  let moving = true, clock = 0, last = 0, st = { frames: 0, script: 0, render: 0, draws: 0 };
  const hsv = (h, s, v) => { const l = v * (1 - s / 2); return new THREE.Color().setHSL(h, l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l), l).convertSRGBToLinear(); };
  const place = () => {
    for (let i = 0; i < boxes.length; i++) {
      const a = i * 2.399963 + clock * 0.15, r = 0.2 * Math.sqrt(i) + 1, b = boxes[i];
      b.position.set(Math.cos(a) * r, 1 + (i % 12) * 1.6 + Math.sin(clock * 2 + i) * 0.8, Math.sin(a) * r); b.rotation.y = clock + i;
    }
  };
  const resize = () => { renderer.setPixelRatio(window.devicePixelRatio || 1); renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
  addEventListener('resize', resize); resize();
  const frame = now => {
    requestAnimationFrame(frame);
    const dt = last ? (now - last) / 1000 : 0; last = now;
    const t0 = performance.now(); if (moving) { clock += dt; place(); }
    const t1 = performance.now(); renderer.render(scene, cam);
    const t2 = performance.now(); st.frames++; st.script += t1 - t0; st.render += t2 - t1; st.draws = renderer.info.render.calls;
  };
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  requestAnimationFrame(frame);
  bmStart({
    key: 'three', name: () => 'Three.js r' + THREE.REVISION, gpu: () => gpu, size: () => canvas.width + 'x' + canvas.height,
    setCount(n) {
      while (boxes.length < n) { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: hsv((boxes.length * 0.618034) % 1, 0.45, 0.85), roughness: 0.6 })); m.castShadow = m.receiveShadow = true; scene.add(m); boxes.push(m); }
      while (boxes.length > n) { const m = boxes.pop(); scene.remove(m); m.material.dispose(); }
      place();
    },
    setShadow(b) { renderer.shadowMap.enabled = b; sun.castShadow = b; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); },
    setMoving(b) { moving = b; },
    take() { if (!st.frames) return null; const t = { frames: st.frames, script: st.script / st.frames, render: st.render / st.frames, draws: st.draws }; st = { frames: 0, script: 0, render: 0, draws: 0 }; return t; }
  });
})();
