// ============================================================================
// 05i-weapon-models.js
// 腕の武器のモデル。前腕の共通マウントに付ける（見た目だけ。武器の数値は docs/weapons.md のまま）
//  - 形のデータは 05h-weapon-*.js（武器モデルスレの pack_*.py が書き出す。手で直さない）
//  - 座標: x=幅、y=上（マウントの面が 0、弾倉は −）、z=前が −、実寸 m。前腕への付き方 slots は左腕の値で、右腕は左右を反転する
//  - 試合の機体（05e）・操作テストの設計中のモデル（16h）・ビューワー（16g・16i）が同じものを使う
//  - 付く場所は docs/weapons.md の mount（前腕の上面・下面・肩）。使っていない武器も付けたまま見せる。同じ場所の余剰の武器は、使っているときだけ出す（isWeaponShown）
//  - 肩（背中）に付く武器は 05l-back-weapon.js（BACK_WEAPONS）
//  - 武器を足すとき: データを置いて GAME_PARTS と DESIGN_WEAPONS に1行ずつ足す
// 主な定義: DESIGN_WEAPONS, buildDesignWeapon, attachDesignWeapon, attachDesignWeapons, kickDesignWeapon
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// 武器のモデルの大きさ（形のデータに対する倍率）。腕の武器はマウントの面、肩の武器は首振りの中心を基点に縮む。
// 変えたら、近接の届く距離（docs/mech-params.md の MELEE_REACH・MELEE_HIT_WIDTH）も、刃と杭の長さに合わせる。近接のエフェクト（14d）は自動で付いてくる
const WEAPON_SIZE = 0.7;

const DESIGN_WEAPONS = {   // キーは docs/weapons.md の武器のキー
  AR: { file: 'weapon-ar', label: () => tx('viewer.model_weapon_ar') },   // 05h-weapon-ar.js
  BL: { file: 'weapon-bl', label: () => tx('viewer.model_weapon_bl') },   // 05h-weapon-bl.js。刀身の折り畳みと光は 05j
  PB: { file: 'weapon-pb', label: () => tx('viewer.model_weapon_pb') },   // 05h-weapon-pb.js。パイルバンカー
  SG: { file: 'weapon-sg', label: () => tx('viewer.model_weapon_sg') },   // 05h-weapon-sg.js。撃つたびにポンプが前後に動く
};
// 材質の番号順（wkit.py の TONE）: 外板の主・外板の副・弾倉など・溝の中・鋼・穴
const DESIGN_WEAPON_COLORS = [0x9c8a6c, 0x74664f, 0x2c3036, 0x33373c, 0x666d75, 0x0c0e10];   // 機体（銀・緑）とも夜の背景とも見分けられる砂色と黒
const WEAPON_KICK_BACK = 0.1 * WEAPON_SIZE;   // 1発ごとに後ろへ下がる量（m、実寸）
const WEAPON_KICK_RATE = 22;      // 戻る速さ（1/秒）

const designWeaponGeo = new Map();
let designWeaponMat = null;

// データ1つを、頂点・色・塗り替え用の情報（userData.tone）・索引にする（背部の武器 05l も使う）
function readDesignWeaponGeometry(file) {
  const f = window.BM_MODEL_FILES[file], s = atob(f.bin), b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  f.bin = null;
  const { meta } = f, buf = b.buffer, n = meta.nv;
  const src = new Int16Array(buf, 0, n * 3), ca = new Uint8Array(buf, n * 6, n * 2), pos = new Float32Array(n * 3), col = new Uint8Array(n * 3);
  const tone = { mat: new Uint8Array(n), shade: new Float32Array(n) };   // 塗り替え用（05k-mech-paint.js）
  for (let i = 0; i < n; i++) { tone.mat[i] = ca[i * 2]; tone.shade[i] = 0.2 + 0.8 * ca[i * 2 + 1] / 255; }   // 奥まった所を暗く（焼き込み済みの陰）
  const rgb = DESIGN_WEAPON_COLORS.map((h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
    pos[i * 3 + j] = src[i * 3 + j] * meta.scale;
    col[i * 3 + j] = rgb[tone.mat[i]][j] * tone.shade[i];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
  g.userData.tone = tone;
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, n * 8, meta.ni), 1));
  return g;
}
// 形は1つだけ作り、全部の機体で使い回す
function getDesignWeaponGeometry(key) {
  if (designWeaponGeo.has(key)) return designWeaponGeo.get(key);
  const g = readDesignWeaponGeometry(DESIGN_WEAPONS[key].file), ix = g.index.array, mv = window.BM_MODEL_FILES[DESIGN_WEAPONS[key].file].meta.move;
  if (mv) {
    g.setIndex(new THREE.BufferAttribute(ix.subarray(0, mv[0]), 1));
    // 動く部品（パイルバンカーの杭・ブレードの刀身）は、同じ頂点を使う別の形にする
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', g.attributes.position); q.setAttribute('color', g.attributes.color);
    q.setIndex(new THREE.BufferAttribute(ix.subarray(mv[0], mv[0] + mv[1]), 1));
    g.userData.move = q;
  }
  designWeaponGeo.set(key, g);
  return g;
}
function getDesignWeaponMaterial() {
  if (!designWeaponMat) {
    designWeaponMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5, metalness: 0.3 });
    lightFrameMaterial(designWeaponMat, createGlowUniforms(0), bmHex('sky-300'), 0.62, 0.2);   // 機体と同じく、夜の市街地でも形が分かるように少し光らせる
  }
  return designWeaponMat;
}
function buildDesignWeapon(key) {
  const mesh = new THREE.Mesh(getDesignWeaponGeometry(key), getDesignWeaponMaterial());
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.name = 'weapon_' + key.toLowerCase();
  castBoxShadow(mesh);   // 影は囲む箱で落とす（05d-shadow-proxy.js）
  if (mesh.geometry.userData.move) {
    const pile = new THREE.Mesh(mesh.geometry.userData.move, designWeaponMat);
    pile.castShadow = pile.receiveShadow = true;
    pile.name = mesh.name + '_pile';
    pile.castShadow = false;   // 本体の箱の影に入るので、動く部品は影を落とさない
    mesh.add(pile);
    mesh.userData.pile = pile;
  }
  return mesh;
}
// 前腕（arm = lowerarm_l / lowerarm_r の関節）に付ける。lift: マウントを前腕へ寄せる量（m）。戻り値の muzzle・back は前腕の座標
// mount: 付ける面（上面 upper・下面 lower）。ふだんは武器ごとの決まった面（docs/weapons.md）
function attachDesignWeapon(key, arm, side, lift = 0, mount = WEAPONS[key].mount) {
  const { meta } = window.BM_MODEL_FILES[DESIGN_WEAPONS[key].file], S = meta.slots[mount].map((v) => new THREE.Vector3(...v));
  const M = new THREE.Matrix4().makeBasis(S[0], S[1], S[2]).setPosition(S[3]);
  M.setPosition(S[3].addScaledVector(S[1], lift));
  M.scale(new THREE.Vector3(WEAPON_SIZE, WEAPON_SIZE, WEAPON_SIZE));
  if (side === 'r') M.premultiply(new THREE.Matrix4().makeScale(-1, 1, 1));
  const mesh = buildDesignWeapon(key);
  M.decompose(mesh.position, mesh.quaternion, mesh.scale);
  arm.add(mesh);
  const w = { key, mount, alt: mount !== WEAPONS[key].mount, lift, mesh, home: mesh.position.clone(), muzzle: new THREE.Vector3(...meta.muzzle).applyMatrix4(M), back: new THREE.Vector3(0, 0, 1).transformDirection(M), kick: 0, seen: 0, pile: null, swing: 0, pump: meta.pump ? 9 : null };
  if (meta.hinge) setupBladeWeapon(mesh, meta, w);   // 05j-blade-weapon.js
  return w;
}
// 付けている武器のうち、いま見せるもの: 使っている武器と、ほかのスロットに付いている武器（同じスロットに複数あれば、装備できる武器の並びで先のもの）
// 持ち込んだ武装（m.carry）があるときは、そのスロットに付けた武器だけ
function isWeaponShown(guns, w, m, s) {
  const arm = s === 'l' ? 'LEFT' : 'RIGHT', active = m && m.equippedArms ? m.equippedArms[arm] : null;
  if (active && active !== 'NONE' && m.carry) return m.carry.loadout[arm][w.mount] === w.key;
  if (w.alt) return false;
  if (w.key === active) return true;
  if (active === 'NONE' || (active && WEAPONS[active].mount === w.mount)) return false;      // 「なし」を選んだ側は、腕に何も付けない
  return Object.values(guns).find((q) => q.mount === w.mount) === w;
}
// 腕で使っている武器のモデル（肩の武器・何も無い腕は null）
function getArmGun(guns, m, s) {
  const arm = s === 'l' ? 'LEFT' : 'RIGHT', k = m.equippedArms[arm];
  return guns[s][`${k}@${getWeaponSlot(m, arm)}`] || guns[s][k] || null;
}
// 持ち込んだ武装で、ふだんと違う面に付ける腕の武器のモデルを足す（キーは「武器@面」）。形と塗りは、ふだんの面の物と同じ
function ensureCarriedGuns(B, m) {
  if (!m || !m.carry) return;
  for (const s of ['l', 'r']) for (const slot of ['upper', 'lower']) {
    const k = m.carry.loadout[s === 'l' ? 'LEFT' : 'RIGHT'][slot], base = B.guns[s][k];
    if (!base || base.mount === slot || B.guns[s][`${k}@${slot}`]) continue;
    const w = B.guns[s][`${k}@${slot}`] = attachDesignWeapon(k, B.node['lowerarm_' + s], s, base.lift, slot);
    w.mesh.geometry = base.mesh.geometry;
    if (w.mesh.userData.pile) w.mesh.userData.pile.geometry = base.mesh.userData.pile.geometry;
  }
}
// 杭を打ち出す。t: 打ってからの秒数（引き金の前は負）。戻り値は反動の強さ（0〜1）
const PILE_FIRE_DELAY = 0.42;    // タップしてから杭が出る（＝当たり始める）までの時間（秒。MELEE_WINDUP で伸び縮みする）。ダメージは 11h-melee.js
const PILE_OUT = 0.045, PILE_HOLD = 0.24, PILE_BACK = 0.55;   // 打ち出し・突き出たまま・戻る時間（秒）
function setDesignPile(mesh, key, t) {
  const L = window.BM_MODEL_FILES[DESIGN_WEAPONS[key].file].meta.stroke, b = THREE.MathUtils.clamp((t - PILE_OUT - PILE_HOLD) / PILE_BACK, 0, 1);
  const u = t < 0 ? -0.09 * THREE.MathUtils.smoothstep(t, -0.3, -0.08) : Math.min(1, t / PILE_OUT) * (1 - b * b * (3 - 2 * b));
  mesh.userData.pile.position.z = -L * u;
  return t < 0 ? 0 : Math.exp(-7 * t);
}
// 固定ステップごと。近接攻撃が始まったら時計を動かし、杭を出す。出た瞬間に閃光・衝撃波・火花・音（自機・ライバル機・対人VS の相手とも、ここから出す）
const _pile = { p: new THREE.Vector3(), q: new THREE.Vector3(), d: new THREE.Vector3() };
function updateDesignPile(w, m, side, dt, shown) {
  const sw = (side === 'l' ? m.leftMeleeSwingTimer : m.rightMeleeSwingTimer) || 0;
  if (shown && sw > w.swing + 1e-4) w.pile = -PILE_FIRE_DELAY;
  w.swing = sw;
  if (w.pile === null) { w.mesh.userData.pile.position.z = 0; return; }
  if (w.pile < 0 && m.melee && m.melee.off) { w.pile = null; return; }      // 途中でやめた
  const before = w.pile;
  w.pile += dt * getMeleeRate();
  w.kick = setDesignPile(w.mesh, w.key, w.pile) * 2.2;
  if (w.pile > PILE_OUT + PILE_HOLD + PILE_BACK || m.isDestroyed) w.pile = null;
  if (before < -1e-6 && w.pile !== null && w.pile >= -1e-6 && shown && !worldFxMuted) {
    const arm = w.mesh.parent, L = window.BM_MODEL_FILES[DESIGN_WEAPONS[w.key].file].meta.stroke;
    arm.updateWorldMatrix(true, false);
    const d = _pile.d.copy(w.back).negate().transformDirection(arm.matrixWorld), p = arm.localToWorld(_pile.p.copy(w.muzzle)).addScaledVector(d, L * 0.6 * WEAPON_SIZE);
    spawnPileFire(p, d, arm.localToWorld(_pile.q.copy(w.muzzle).addScaledVector(w.back, 1.6 * WEAPON_SIZE)), m);   // 14d-melee-fx.js
    playMechSound('pile', m);
  }
}
// ショットガンのポンプ。t: 撃ってからの秒数。反動が引いてから後ろへ引き、前へ戻す（見た目だけ。リロードの長さは docs/weapons.md のまま）
const PUMP_BACK = [0.16, 0.27], PUMP_FWD = [0.33, 0.46];
function setDesignPump(mesh, key, t) {
  const u = THREE.MathUtils.smoothstep(t, ...PUMP_BACK) - THREE.MathUtils.smoothstep(t, ...PUMP_FWD);
  mesh.userData.pile.position.z = window.BM_MODEL_FILES[DESIGN_WEAPONS[key].file].meta.pump * u;
}
function kickDesignWeapon(w) { w.mesh.position.copy(w.home).addScaledVector(w.back, WEAPON_KICK_BACK * w.kick); }
// 左右それぞれ、装備できる武器のモデルを全部付けておく（どれを見せるかは isWeaponShown。05f の syncFrameGuns）。戻り値は rig.frame.guns
function attachDesignWeapons(node, lift = 0) {
  const guns = { l: {}, r: {} };
  for (const s of ['l', 'r']) for (const k of ARM_WEAPON_POOLS[s === 'l' ? 'LEFT' : 'RIGHT']) {      // 並びは docs/weapons.md の「装備できる武器」の順
    if (DESIGN_WEAPONS[k]) guns[s][k] = attachDesignWeapon(k, node['lowerarm_' + s], s, lift);
  }
  return guns;
}
