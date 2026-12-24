// ============================================================================
// 16i-design-weapons.js
// モデル・モーションビューワーで、武器だけを見る（置いて見る・撃つ）。武器のモデルそのものは 05i-weapon-models.js
// 主な定義: getViewerDesignWeapons, buildDesignWeaponRig, getDesignWeaponMotions, bakeDesignWeaponClip
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---------------------------------------------------------------- モデル・モーションビューワーで、武器だけを見る
const WEAPON_IS_BLADE = (k) => Boolean(window.BM_MODEL_FILES[DESIGN_WEAPONS[k].file].meta.hinge);
function getViewerDesignWeapons() {
  return Object.entries(DESIGN_WEAPONS).map(([k, w]) => ({ key: 'DESIGN_WEAPON_' + k, group: 'design', kind: 'WEAPON', weapon: k, label: w.label(), size: 2.6, focusY: 1.3 }));
}
function buildDesignWeaponRig(model) {
  const root = new THREE.Group(), gun = new THREE.Group();
  root.name = 'root';
  gun.name = 'weapon';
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
  const pile = modelViewer.model && modelViewer.model.weapon === 'PB';
  if (modelViewer.model && WEAPON_IS_BLADE(modelViewer.model.weapon)) return [{ key: 'W_STILL', dur: 1.0 }, { key: 'W_BLADE', dur: 2.0, blade: 0.3 }];
  return [{ key: 'W_STILL', dur: 1.0 }, pile ? { key: 'W_PILE', dur: 1.6, pile: 0.45 } : { key: modelViewer.model && modelViewer.model.weapon === 'SG' ? 'W_SHOT' : 'W_FIRE', dur: 1.0, fire: true }];
}
function bakeDesignWeaponClip() {
  const V = modelViewer, w = WEAPONS[V.model.weapon], frames = [], z = V.rig.gun.position.z;
  let kick = 0, shot = 0;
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
