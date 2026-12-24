// ============================================================================
// 16i-design-weapons.js
// 設計中の武器のモデル。前腕の共通マウントに付ける（見た目だけ。武器の数値は docs/weapons.md のまま）
//  - データは assets/models/weapon-*.js（武器モデルスレの pack_*.py が書き出す）。設計中の機体と一緒に、選んだときだけ読み込む
//  - 座標: x=幅、y=上（マウントの面が 0、弾倉は −）、z=前が −、実寸 m。前腕への付き方 slots は左腕の値で、右腕は左右を反転する
//  - 1つの腕に出すのは、いま装備している武器だけ（前腕の下のマウント）。モデルがまだ無い武器では何も出さず、弾は腕の先から出る
//  - 武器を足すとき: データを置いて DESIGN_WEAPONS に1行足す
// 主な定義: DESIGN_WEAPONS, readDesignWeapon, buildDesignWeapon, attachDesignWeapon, buildDesignWeaponRig, getDesignWeaponMotions, bakeDesignWeaponClip
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const DESIGN_WEAPONS = {   // キーは docs/weapons.md の武器のキー
  AR: { file: 'weapon-ar', slot: 'lower', label: () => tx('viewer.model_weapon_ar') }
};
// 材質の番号順（wkit.py の TONE）: 外板の主・外板の副・弾倉など・溝の中・鋼・穴
const DESIGN_WEAPON_COLORS = [0x8a9389, 0x6a736f, 0x444a50, 0x555c63, 0xa9b0b6, 0x121417];
const WEAPON_KICK_BACK = 0.055;   // 1発ごとに後ろへ下がる量（m、実寸）
const WEAPON_KICK_RATE = 22;      // 戻る速さ（1/秒）

function readDesignWeapon(file) {
  const f = window.BM_MODEL_FILES[file], s = atob(f.bin), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  delete window.BM_MODEL_FILES[file];
  return { meta: f.meta, buf: b.buffer };
}
function buildDesignWeapon(key) {
  const { meta, buf } = designModel.weapons[key], n = meta.nv;
  const src = new Int16Array(buf, 0, n * 3), ca = new Uint8Array(buf, n * 6, n * 2), pos = new Float32Array(n * 3), col = new Uint8Array(n * 3);
  const rgb = DESIGN_WEAPON_COLORS.map((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
    pos[i * 3 + j] = src[i * 3 + j] * meta.scale;
    col[i * 3 + j] = rgb[ca[i * 2]][j] * (0.2 + 0.8 * ca[i * 2 + 1] / 255);   // 奥まった所を暗く（焼き込み済みの陰）
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, n * 8, meta.ni), 1));
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5, metalness: 0.3 }));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'weapon_' + key.toLowerCase();
  return mesh;
}
// 前腕（arm = lowerarm_l / lowerarm_r の関節）に付ける。戻り値の muzzle・back は前腕の座標
function attachDesignWeapon(key, arm, side) {
  const { meta } = designModel.weapons[key], S = meta.slots[DESIGN_WEAPONS[key].slot].map((v) => new THREE.Vector3(...v));
  const M = new THREE.Matrix4().makeBasis(S[0], S[1], S[2]).setPosition(S[3]);
  if (side === 'r') M.premultiply(new THREE.Matrix4().makeScale(-1, 1, 1));
  const mesh = buildDesignWeapon(key);
  M.decompose(mesh.position, mesh.quaternion, mesh.scale);
  arm.add(mesh);
  return { key, mesh, home: mesh.position.clone(), muzzle: new THREE.Vector3(...meta.muzzle).applyMatrix4(M), back: new THREE.Vector3(0, 0, 1).transformDirection(M), kick: 0, seen: 0 };
}
function kickDesignWeapon(w) { w.mesh.position.copy(w.home).addScaledVector(w.back, WEAPON_KICK_BACK * w.kick); }

// ---------------------------------------------------------------- モデル・モーションビューワーで、武器だけを見る
function getViewerDesignWeapons() {
  return Object.entries(DESIGN_WEAPONS).map(([k, w]) => ({ key: 'DESIGN_WEAPON_' + k, group: 'design', kind: 'WEAPON', weapon: k, label: w.label(), size: 1.75, focusY: 1.2 }));
}
function buildDesignWeaponRig(model) {
  const root = new THREE.Group(), gun = new THREE.Group();
  root.name = 'root';
  gun.name = 'weapon';
  gun.position.set(0, 1.35, 0.89);   // 見やすい高さへ。長さの真ん中を中心に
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
