// 今の機体（js/game/05-mech-rig.js の箱のモデル）と動きを、Blender 用の make_blend.py が読む JSON に書き出す
//   node tools/blender/export-rig.js 出力先フォルダ
// dist/BallisticMessiah.html を Chrome（Playwright）で開き、モデル・モーションビューワーの記録（1/60秒ごと）をそのまま使う
// 環境変数 THREE_JS に three r128 の three.min.js のパスを渡す（tests/smoke.js と同じ）
'use strict';
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const out = path.resolve(process.argv[2] || '.');

(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => { window.BM_SKIP_INTRO = true; window.requestAnimationFrame = () => 0; });
  if (process.env.THREE_JS) await p.route(/three(\.min)?\.js/, (r) => r.fulfill({ contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(process.env.THREE_JS) }));
  await p.goto('file://' + path.resolve(__dirname, '../../dist/BallisticMessiah.html') + '?area=TEST_ARENA');
  await p.waitForFunction(() => typeof openModelViewer === 'function', null, { polling: 200 });
  for (const style of ['IRONCLAD', 'VANGUARD']) {
    const data = await p.evaluate((style) => {
      const V = modelViewer;
      renderer.render = () => {};
      if (!V.open) openModelViewer();
      const palette = PLAYER_PALETTES[style];
      const bones = [...RIG_BONES, 'wing_l', 'wing_r'];
      const boneOf = (o) => { for (; o; o = o.parent) if (bones.includes(o.name)) return o; return null; };
      const mat = (m) => [...m.elements].map((v) => +v.toFixed(6));
      // 基準の姿勢（全部の関節の回転が 0）の部品・骨・ソケット
      const rig = buildMechRig(palette, style);
      rig.root.updateMatrixWorld(true);
      const slots = { main: palette.main, sub: palette.sub, accent: palette.accent, visor: palette.visor, frame: bmHex('slate-800') };
      const special = new Map([[rig.leftGunMesh, 'gun_l'], [rig.rightGunMesh, 'gun_r'], [rig.leftBladeMesh, 'blade_l'], [rig.rightBladeMesh, 'blade_r']]);
      const flames = new Set([...rig.thrusterFlames, ...rig.thrusterCores, ...rig.shoulderThrusters.flatMap((t) => [t.cone, t.core])]);
      const parts = [], rest = {}, sockets = {};
      rig.root.traverse((o) => {
        if (bones.includes(o.name)) rest[o.name] = mat(o.matrixWorld);
        if (!o.isMesh || flames.has(o)) return;
        for (let q = o; q; q = q.parent) if (/^heel_anchor_/.test(q.name)) return;   // アンカーはゲーム側の演出
        const hex = o.material.color.getHex(), kind = special.get(o) || 'body';
        const slot = kind.startsWith('blade') ? 'blade' : (Object.entries(slots).find(([, c]) => new THREE.Color(c).getHex() === hex) || ['frame'])[0];
        const g = o.geometry;
        parts.push({ bone: boneOf(o).name, kind, slot, box: g.type === 'BoxGeometry', matrix: mat(o.matrixWorld),
          pos: [...g.attributes.position.array].map((v) => +v.toFixed(6)), idx: [...g.index.array] });
      });
      for (const [n, o] of Object.entries(rig.sockets)) sockets[n] = { bone: boneOf(o).name, pos: new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).toArray().map((v) => +v.toFixed(5)) };
      rig.root.parent.remove(rig.root);
      // 動き: 骨ごとの、機体の置き場所から見た行列（1/60秒ごと）
      setViewerModel('PLAYER_' + style);
      const motions = [];
      for (const mo of VIEWER_MESSIAH_MOTIONS) {
        setViewerMotion(mo.key);
        V.playing = true;
        const frames = [];
        for (let f = 0; f < V.clip.length; f++) {
          setViewerFrame(f);
          V.rig.root.updateMatrixWorld(true);
          const fr = {};
          for (const n of Object.keys(rest)) fr[n] = mat(V.nodes.find((o) => o.name === n).matrixWorld);
          frames.push(fr);
        }
        motions.push({ key: mo.key, label: viewerMotionLabel(mo.key), frames });
      }
      return { style, fps: VIEWER_FPS, colors: slots, rest, parts, sockets, motions };
    }, style);
    data.version = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../version.json'), 'utf8')).version;
    fs.writeFileSync(path.join(out, `rig_${style}.json`), JSON.stringify(data));
    console.log(style, '部品', data.parts.length, 'ソケット', Object.keys(data.sockets).length, '動き', data.motions.length, 'コマ', data.motions.reduce((a, m) => a + m.frames.length, 0));
  }
  if (errors.length) { console.error(errors); process.exitCode = 1; }
  await b.close();
})();
