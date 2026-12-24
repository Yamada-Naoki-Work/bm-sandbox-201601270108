// ============================================================================
// 16i-design-weapons.js
// モデル・モーションビューワーで、武器だけを見る（置いて見る・撃つ）。武器のモデルそのものは 05i-weapon-models.js
// 主な定義: getViewerDesignWeapons, buildDesignWeaponRig, getDesignWeaponMotions, bakeDesignWeaponClip
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---------------------------------------------------------------- モデル・モーションビューワーで、武器だけを見る
const WEAPON_IS_BLADE = (k) => DESIGN_WEAPONS[k] && Boolean(window.BM_MODEL_FILES[DESIGN_WEAPONS[k].file].meta.hinge);
function getViewerDesignWeapons() {
  return Object.entries(DESIGN_WEAPONS).map(([k, w]) => ({ key: 'DESIGN_WEAPON_' + k, group: 'design', kind: 'WEAPON', weapon: k, label: w.label(), size: 2.6, focusY: 1.3 }))
    .concat(Object.entries(BACK_WEAPONS).map(([k, w]) => ({ key: 'DESIGN_WEAPON_' + k, group: 'design', kind: 'WEAPON', weapon: k, label: w.label(), size: 4.2, focusY: 1.5 })));
}
function buildDesignWeaponRig(model) {
  const root = new THREE.Group(), gun = new THREE.Group();
  root.name = 'root';
  gun.name = 'weapon';
  if (BACK_WEAPONS[model.weapon]) {      // 背部の武器（05l）は、砲塔から先だけを置く
    const back = buildBackWeapon(model.weapon);
    gun.position.set(0, 1.4, 0);
    root.userData.tip = [0, 2, 0]; gun.userData.tip = [0, 0, -1];
    gun.add(back.gimbal); root.add(gun); scene.add(root);
    if (back.mortar) { gun.position.y = 1.0; back.gimbal.rotation.x = MORTAR_IDLE_PITCH / 57.29578; addMortarLegs(back, gun, [[0.13, -0.19, -0.05], [-0.13, -0.19, -0.05]]); setMortarPose(back, 1, 0, 0, 1, 9); }
    else setBackWeaponPose(back, 1, 0, 9);
    return { root, gun, back, jointNames: ['root', 'weapon'] };
  }
  const mesh = buildDesignWeapon(model.weapon);
  mesh.geometry.computeBoundingBox();
  gun.position.set(0, 1.6, -mesh.geometry.boundingBox.min.z / 2);   // 見やすい高さへ。長さの真ん中を中心に
  root.userData.tip = [0, 2, 0];
  gun.userData.tip = [0, 0, -1];
  gun.add(mesh);
  if (WEAPON_IS_BLADE(model.weapon)) setupBladeWeapon(mesh, window.BM_MODEL_FILES[DESIGN_WEAPONS[model.weapon].file].meta);
  root.add(gun);
  scene.add(root);
  return { root, gun, mesh, jointNames: ['root', 'weapon'] };
}
function getDesignWeaponMotions() {
  if (modelViewer.model && BACK_WEAPONS[modelViewer.model.weapon]) return [{ key: 'W_STILL', dur: 1.0 }, BACK_WEAPONS[modelViewer.model.weapon].mortar ? { key: 'W_MORTAR', dur: 6.0, deploy: true } : { key: 'W_DEPLOY', dur: 5.0, deploy: true }];
  const pile = modelViewer.model && modelViewer.model.weapon === 'PB';
  if (modelViewer.model && WEAPON_IS_BLADE(modelViewer.model.weapon)) return [{ key: 'W_STILL', dur: 1.0 }, { key: 'W_BLADE', dur: 2.0, blade: 0.3 }];
  return [{ key: 'W_STILL', dur: 1.0 }, pile ? { key: 'W_PILE', dur: 1.6, pile: 0.45 } : { key: modelViewer.model && modelViewer.model.weapon === 'SG' ? 'W_SHOT' : 'W_FIRE', dur: 1.0, fire: true }];
}
function bakeDesignWeaponClip() {
  const V = modelViewer, w = WEAPONS[V.model.weapon], frames = [], z = V.rig.gun.position.z;
  let kick = 0, shot = 0;
  if (V.rig.back) {      // 開く → 砲身を伸ばす → 撃つ → 縮める → 畳む
    for (let i = 0, n = Math.round(V.motion.dur * VIEWER_FPS); i < n; i++) {
      const t = i / VIEWER_FPS, st = THREE.MathUtils.smoothstep, on = V.motion.deploy;
      if (V.rig.back.mortar) {      // 起こす → 込める → 撃つ → 畳む
        const o = on ? THREE.MathUtils.clamp((t - 0.3) / BACK_WEAPON_OPEN, 0, 1) * (1 - THREE.MathUtils.clamp((t - 4.9) / BACK_WEAPON_OPEN, 0, 1)) : 1, L = on ? THREE.MathUtils.clamp((t - 1.1) / MORTAR_LOAD, 0, 1) : 0;
        V.rig.back.gimbal.rotation.x = (85 + (MORTAR_IDLE_PITCH - 85) * st(o, 0, 0.8)) / 57.29578;
        setMortarPose(V.rig.back, o, L < 1 ? L : 0, L < 1 ? 0 : 1, 1, on && t >= 3.7 ? t - 3.7 : 9);
        frames.push(captureViewerFrame());
        continue;
      }
      setBackWeaponPose(V.rig.back, on ? THREE.MathUtils.clamp((t - 0.3) / BACK_WEAPON_OPEN, 0, 1) * (1 - THREE.MathUtils.clamp((t - 4.1) / BACK_WEAPON_OPEN, 0, 1)) : 1, on ? st(t, 1.1, 2.0) - st(t, 3.2, 4.1) : 0, on && t >= 2.2 ? t - 2.2 : 9);
      frames.push(captureViewerFrame());
    }
    return frames;
  }
  for (let i = 0, n = Math.round(V.motion.dur * VIEWER_FPS); i < n; i++) {
    const t = i / VIEWER_FPS;
    kick *= Math.exp(-WEAPON_KICK_RATE / VIEWER_FPS);
    if (V.motion.fire && shot < w.burstCount && t >= 0.2 + shot * w.burstInterval) { kick = 1; shot++; }
    if (V.motion.pile) kick = setDesignPile(V.rig.mesh, V.model.weapon, t - V.motion.pile);
    if (V.model.weapon === 'SG') setDesignPump(V.rig.mesh, 'SG', V.motion.fire ? t - 0.2 : 9);
    if (V.rig.mesh.userData.blade) { const q = getFrameSpin(V.motion.blade ? t - V.motion.blade : 0, {}); setBladeWeapon(V.rig.mesh, q.open, q.light); }
    V.rig.gun.position.z = z + WEAPON_KICK_BACK * kick;
    frames.push(captureViewerFrame());
  }
  V.rig.gun.position.z = z;
  return frames;
}
