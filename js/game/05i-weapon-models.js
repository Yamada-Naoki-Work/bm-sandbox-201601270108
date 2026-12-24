// ============================================================================
// 05i-weapon-models.js
// 腕の武器のモデル。前腕の共通マウントに付ける（見た目だけ。武器の数値は docs/weapons.md のまま）
//  - 形のデータは 05h-weapon-*.js（武器モデルスレの pack_*.py が書き出す。手で直さない）
//  - 座標: x=幅、y=上（マウントの面が 0、弾倉は −）、z=前が −、実寸 m。前腕への付き方 slots は左腕の値で、右腕は左右を反転する
//  - 試合の機体（05e）・操作テストの設計中のモデル（16h）・ビューワー（16g・16i）が同じものを使う
//  - 1つの腕に出すのは、いま装備している武器だけ（前腕の下のマウント）。モデルがまだ無い武器では、試合の機体は仮の銃を出す
//  - 武器を足すとき: データを置いて GAME_PARTS と DESIGN_WEAPONS に1行ずつ足す
// 主な定義: DESIGN_WEAPONS, buildDesignWeapon, attachDesignWeapon, attachDesignWeapons, kickDesignWeapon
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const DESIGN_WEAPONS = {   // キーは docs/weapons.md の武器のキー
  AR: { file: 'weapon-ar', slot: 'lower', label: () => tx('viewer.model_weapon_ar') }   // 05h-weapon-ar.js
};
// 材質の番号順（wkit.py の TONE）: 外板の主・外板の副・弾倉など・溝の中・鋼・穴
const DESIGN_WEAPON_COLORS = [0x9c8a6c, 0x74664f, 0x2c3036, 0x33373c, 0x666d75, 0x0c0e10];   // 機体（銀・緑）とも夜の背景とも見分けられる砂色と黒
const WEAPON_KICK_BACK = 0.14;   // 1発ごとに後ろへ下がる量（m、実寸）
const WEAPON_KICK_RATE = 22;      // 戻る速さ（1/秒）

const designWeaponGeo = new Map();
let designWeaponMat = null;

// 形は1つだけ作り、全部の機体で使い回す
function getDesignWeaponGeometry(key) {
  if (designWeaponGeo.has(key)) return designWeaponGeo.get(key);
  const f = window.BM_MODEL_FILES[DESIGN_WEAPONS[key].file], s = atob(f.bin), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  f.bin = null;
  const { meta } = f, buf = b.buffer, n = meta.nv;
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
  designWeaponGeo.set(key, g);
  return g;
}
function buildDesignWeapon(key) {
  if (!designWeaponMat) {
    designWeaponMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5, metalness: 0.3 });
    lightFrameMaterial(designWeaponMat, createGlowUniforms(0), bmHex('sky-300'), 0.62, 0.2);   // 機体と同じく、夜の市街地でも形が分かるように少し光らせる
  }
  const mesh = new THREE.Mesh(getDesignWeaponGeometry(key), designWeaponMat);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'weapon_' + key.toLowerCase();
  return mesh;
}
// 前腕（arm = lowerarm_l / lowerarm_r の関節）に付ける。lift: マウントを前腕へ寄せる量（m）。戻り値の muzzle・back は前腕の座標
function attachDesignWeapon(key, arm, side, lift = 0) {
  const { meta } = window.BM_MODEL_FILES[DESIGN_WEAPONS[key].file], S = meta.slots[DESIGN_WEAPONS[key].slot].map((v) => new THREE.Vector3(...v));
  const M = new THREE.Matrix4().makeBasis(S[0], S[1], S[2]).setPosition(S[3]);
  M.setPosition(S[3].addScaledVector(S[1], lift));
  if (side === 'r') M.premultiply(new THREE.Matrix4().makeScale(-1, 1, 1));
  const mesh = buildDesignWeapon(key);
  M.decompose(mesh.position, mesh.quaternion, mesh.scale);
  arm.add(mesh);
  return { key, mesh, home: mesh.position.clone(), muzzle: new THREE.Vector3(...meta.muzzle).applyMatrix4(M), back: new THREE.Vector3(0, 0, 1).transformDirection(M), kick: 0, seen: 0 };
}
function kickDesignWeapon(w) { w.mesh.position.copy(w.home).addScaledVector(w.back, WEAPON_KICK_BACK * w.kick); }
// 両腕に、その腕で装備できる武器のモデルを全部付けておく（出すのは装備中のものだけ。05f の syncFrameGuns）。戻り値は rig.frame.guns
function attachDesignWeapons(node, lift = 0) {
  const guns = { l: {}, r: {} };
  for (const s of ['l', 'r']) for (const k of Object.keys(DESIGN_WEAPONS)) {
    if (ARM_WEAPON_POOLS[s === 'l' ? 'LEFT' : 'RIGHT'].includes(k)) guns[s][k] = attachDesignWeapon(k, node['lowerarm_' + s], s, lift);
  }
  return guns;
}
