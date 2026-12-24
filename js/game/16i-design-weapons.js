// ============================================================================
// 16i-design-weapons.js
// モデル・モーションビューワーで、武器だけを見る（置いて見る・撃つ）。武器のモデルそのものは 05i-weapon-models.js
// 主な定義: getViewerDesignWeapons, buildDesignWeaponRig, getDesignWeaponMotions, bakeDesignWeaponClip
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// ---------------------------------------------------------------- モデル・モーションビューワーで、武器だけを見る
function getViewerDesignWeapons() {
  return Object.entries(DESIGN_WEAPONS).map(([k, w]) => ({ key: 'DESIGN_WEAPON_' + k, group: 'design', kind: 'WEAPON', weapon: k, label: w.label(), size: 3.6, focusY: 1.35 }));
}
function buildDesignWeaponRig(model) {
  const root = new THREE.Group(), gun = new THREE.Group();
  root.name = 'root';
  gun.name = 'weapon';
  gun.position.set(0, 1.8, 1.92);   // 見やすい高さへ。長さの真ん中を中心に
  root.userData.tip = [0, 2, 0];
  gun.userData.tip = [0, 0, -1];
  gun.add(buildDesignWeapon(model.weapon));
  root.add(gun);
  scene.add(root);
  return { root, gun, jointNames: ['root', 'weapon'] };
}
function getDesignWeaponMotions() { return [{ key: 'W_STILL', dur: 1.0 }, { key: 'W_FIRE', dur: 1.0, fire: true }]; }
function bakeDesignWeaponClip() {
  const V = modelViewer, w = WEAPONS[V.model.weapon], frames = [], z = V.rig.gun.position.z;
  let kick = 0, shot = 0;
  for (let i = 0, n = Math.round(V.motion.dur * VIEWER_FPS); i < n; i++) {
    const t = i / VIEWER_FPS;
    kick *= Math.exp(-WEAPON_KICK_RATE / VIEWER_FPS);
    if (V.motion.fire && shot < w.burstCount && t >= 0.2 + shot * w.burstInterval) { kick = 1; shot++; }
    V.rig.gun.position.z = z + WEAPON_KICK_BACK * kick;
    frames.push(captureViewerFrame());
  }
  V.rig.gun.position.z = z;
  return frames;
}
