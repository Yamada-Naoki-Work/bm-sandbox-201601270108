// ============================================================================
// 05m-mortar.js
// 左の背部の迫撃砲（GM-08 衝撃榴弾ランチャー、武器キー GR）の動き（見た目だけ。武器の数値・榴弾の出る位置・弧は変えない）
//  - 選んでいないあいだは、縮めて背中に立てておく。選ぶと前へ倒れて砲身が伸び、砲弾を込める
//  - 装填: 爪が弾倉の砲弾を1発つかむ → 前へ伸びる → 回して砲口の上へ → 落とし込む → 爪が戻る。撃ったあとは、次に撃てるまでの時間に合わせて込める
//  - 砲身の角度は、榴弾が飛び出す実際の角度（MORTAR_PITCH の範囲）。目標が無いときは MORTAR_IDLE_PITCH
//  - 部品の組み立て・取り付けの共通部分は 05l-back-weapon.js。形のデータは 05h-weapon-gr.js
// 主な定義: buildMortar, setMortarPose, updateMortar, noteMortarShot, getGrenadeShownOffset
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const MORTAR_PITCH = [12, 72];               // 砲身の角度の範囲（度。水平が 0）
const MORTAR_IDLE_PITCH = 55;                // 目標が無いときの角度
const MORTAR_YAW = 50;                       // 上体の向きから振る範囲（度）
const MORTAR_FIRST_LOAD = 1.0;               // 開いて最初の1発を込める時間（秒）
const MORTAR_LOAD = 2.2;                     // 撃ったあとに込める時間（秒）。次に撃てる時刻の少し前に終わる
const MORTAR_RECOIL = [0.04, 0.12, 0.6];     // 撃ってから、下がりきる・戻り始める・戻りきる（秒）
const MORTAR_SEATS = [54, 126, -18, 198];    // 弾倉の席の角度（度）。使う順。砲身は -90 度の席にある
const MORTAR_REFILL = 0.5;                   // 4発使い切ったあと、弾倉が埋まる時間（秒）

const _mo = { v: new THREE.Vector3(), w: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ'), z: new THREE.Vector3(0, 0, -1), c: new THREE.Color() };

// 部品の名前は「形の名前」か「形の名前#番号」（同じ形を何個も使うもの）
function buildMortar(key) {
  const { meta } = window.BM_MODEL_FILES[BACK_WEAPONS[key].file], G = getBackWeaponGeometry(key).userData.parts, mat = getDesignWeaponMaterial();
  const glow = new THREE.MeshBasicMaterial({ color: bmHex('orange-500') }), meshes = {}, gimbal = new THREE.Group();
  gimbal.name = `weapon_${key.toLowerCase()}`;
  const part = (n, parent, lit, shadow = true) => {
    const o = new THREE.Mesh(G[n.split('#')[0]], lit ? glow : mat);
    o.name = `${gimbal.name}_${n.replace('#', '_')}`; o.castShadow = false; o.receiveShadow = !lit;
    if (shadow && !lit && /^(yoke|plate|tube)$/.test(n)) castBoxShadow(o);   // 影は大きい部品だけ、囲む箱で落とす（05d-shadow-proxy.js）
    parent.add(o); meshes[n] = o;
    return o;
  };
  part('yoke', gimbal); part('plate', gimbal); part('tube', gimbal); part('tg', meshes.tube, true); part('bar', gimbal); part('bg', meshes.bar, true);
  for (const i of [0, 1, 2]) part('sh' + i, gimbal, false, false);
  part('claw', gimbal, false, false);
  for (const i of [0, 1, 2, 3]) part('bomb#' + i, gimbal, false, false);
  return { key, mortar: true, meta, gimbal, meshes, glow, part, legs: [], open: 0, shot: 9, seen: 0, yaw: 0, pitch: MORTAR_IDLE_PITCH / 57.29578, load: 0, loaded: false, first: true, next: 0, fill: 1 };
}
// 二脚。base: 下の端の場所（parent の座標。右・左）
function addMortarLegs(W, parent, base) {
  base.forEach((p, i) => { W.legs.push({ s: i ? -1 : 1, base: new THREE.Vector3(...p).sub(W.gimbal.position).multiplyScalar(WEAPON_SIZE).add(W.gimbal.position), a: W.part('legA#' + i, parent, false, false), b: W.part('legB#' + i, parent, false, false) }); });
  for (const l of W.legs) for (const o of [l.a, l.b]) o.scale.setScalar(WEAPON_SIZE);
}
function placeMortarLegs(W) {
  const [x, y, z] = W.meta.legTop;
  for (const l of W.legs) {
    const top = _mo.a.set(l.s * x, y, z).multiplyScalar(WEAPON_SIZE).applyQuaternion(W.gimbal.quaternion).add(W.gimbal.position), d = _mo.b.copy(top).sub(l.base).normalize();
    l.a.position.copy(l.base); l.a.quaternion.setFromUnitVectors(_mo.z, d);
    l.b.position.copy(top); l.b.quaternion.setFromUnitVectors(_mo.z, d.negate());
  }
}

const moRise = (t, a, b) => THREE.MathUtils.smoothstep(t, a, b);
const getMortarRecoil = (t) => (t < MORTAR_RECOIL[0] ? t / MORTAR_RECOIL[0] : 1 - moRise(t, MORTAR_RECOIL[1], MORTAR_RECOIL[2]));
// 形だけを決める。open: 0 畳む〜1 開く、load: 装填の進み 0〜1、next: つかむ席の番号、fill: 使い切った弾倉が埋まる度合い、shot: 撃ってからの秒数
function setMortarPose(W, open, load, next, fill, shot) {
  const { meta, meshes: P } = W, u = moRise(open, 0.3, 1), si = meta.sin * (1 - u), r = meta.rec * getMortarRecoil(shot), k = (d) => d / 57.29578;
  P.plate.position.z = -si;
  P.tube.position.z = -Math.max(0, si - 0.09) + r;
  P.bar.position.z = -meta.ext * u - si * 0.44 + r;
  // 爪: つかむ席 → 前へ伸びる → 砲口の上（-90 度）→ 放して、次の席へ回りながら戻る
  const seat = MORTAR_SEATS[next % 4], after = MORTAR_SEATS[(next + 1) % 4], go = moRise(load, 0.42, 0.57), back = moRise(load, 0.7, 0.84), turn = (a) => { let d = -90 - a; if (d < -180) d += 360; return d; };
  const a = load < 0.7 ? seat + turn(seat) * go : -90 - turn(after) * back;
  const x = meta.lift * (moRise(load, 0.06, 0.42) - moRise(load, 0.8, 1));
  P.claw.rotation.z = -k(a); P.claw.position.set(0, meta.axis, meta.clawZ - x);
  for (let i = 0; i < 3; i++) { P['sh' + i].visible = x > 0.02; P['sh' + i].position.z = -x * (i + 1) / 3; }
  const drop = Math.max(0, load - 0.58) / 0.12;
  for (let i = 0; i < 4; i++) {
    const b = P['bomb#' + i], held = i === next && load > 0, q = k(held ? Math.min(load, 0.6) === load || load < 0.7 ? seat + turn(seat) * go : -90 : MORTAR_SEATS[i]);
    b.visible = held ? load < 0.7 : i >= next || fill < 1;
    b.scale.setScalar(i < next && fill < 1 ? Math.max(1e-3, fill) : 1);
    b.position.set(-meta.seat * Math.cos(q), meta.axis + meta.seat * Math.sin(q), meta.bombZ - (held ? x - 0.95 * drop * drop : 0));
  }
  const hot = Math.exp(-5 * shot);
  W.glow.color.setHex(bmHex('orange-500')).multiplyScalar(0.1 + 0.9 * u * (load >= 1 ? 1 : 0.25 + 0.75 * moRise(load, 0.66, 0.8))).lerp(_mo.c.setHex(bmHex('white')), Math.min(1, hot * 0.9));
  placeMortarLegs(W);
}

// 固定ステップごと（05l の updateBackWeapon から）
function updateMortar(B, m, W, dt) {
  const mo = B.mo, s = getBackWeapon(B, 'l', m) === W ? 'l' : getBackWeapon(B, 'r', m) === W ? 'r' : null, on = s !== null && !m.isDestroyed, w = WEAPONS[W.key];
  W.shot = Math.min(99, W.shot + dt);
  const busy = !W.loaded && W.load > 0;      // 爪が出ているあいだは畳まない（込める前なら砲弾を戻し、込めたあとなら爪だけ戻す）
  if (on || !busy) W.open = THREE.MathUtils.clamp(W.open + (on ? dt : -dt) / BACK_WEAPON_OPEN, 0, 1);
  if (W.fill < 1) { W.fill = Math.min(1, W.fill + dt / MORTAR_REFILL); if (W.fill >= 1) W.next = 0; }
  if (!W.loaded && W.fill >= 1) {
    if (!on) { if (W.load > 0) W.load = W.load < 0.58 ? Math.max(0, W.load - dt * 2.5) : W.load + dt * 2.5; }
    else if (W.open >= 0.7 && (W.first || W.shot > w.recoil + w.reloadTime - MORTAR_LOAD - 0.15)) W.load += dt / (W.first ? MORTAR_FIRST_LOAD : MORTAR_LOAD);
    if (W.load >= 1) { W.load = 0; W.loaded = true; W.first = false; W.next++; }
  }
  setMortarPose(W, W.open, W.loaded ? 0 : W.load, W.next, W.fill, W.shot);
  if (W.loaded) for (let i = 0; i < W.next; i++) W.meshes['bomb#' + i].visible = false;
  // 向き: 畳んでいるときは体に固定、開くと世界の水平を基準に、榴弾の飛び出す角度へ
  const u = moRise(W.open, 0, 0.8);
  W.bone.getWorldQuaternion(_mo.q);
  if (u > 0) {
    const f = _mo.v.set(0, 0, -1).applyQuaternion(_mo.q3.copy(_mo.q).multiply(_mo.q2.fromArray(W.meta.level))), body = Math.atan2(-f.x, -f.z), lock = m.lock && m.lock.lockedTarget;
    let yaw = 0, pitch = MORTAR_IDLE_PITCH;
    if (mo && lock && lock.alive !== false && lock.pos) {
      const p = W.gimbal.getWorldPosition(_mo.w), dx = lock.pos.x - p.x, dz = lock.pos.z - p.z, d = Math.max(1, Math.hypot(dx, dz));
      yaw = THREE.MathUtils.clamp(fWrap((Math.atan2(-dx, -dz) - body) * FDEG), -MORTAR_YAW, MORTAR_YAW) / FDEG;
      pitch = Math.atan2(getGroundHeightAt(lock.pos.x, lock.pos.z) - p.y + 4 * ENEMY_GRENADE_SPEC.arcHeight, d) * FDEG;
    }
    pitch = THREE.MathUtils.clamp(pitch, ...MORTAR_PITCH) / FDEG;
    const k = dt > 0 ? 1 - Math.exp(-9 * dt) : 1;
    W.yaw += (yaw - W.yaw) * k; W.pitch += (pitch - W.pitch) * k;
    _mo.q2.setFromEuler(_mo.e.set(W.pitch, body + W.yaw, 0));
    W.gimbal.quaternion.copy(W.fold).slerp(_mo.q.invert().multiply(_mo.q2), u);
  } else { W.gimbal.quaternion.copy(W.fold); W.yaw = 0; W.pitch = MORTAR_IDLE_PITCH / FDEG; }
  placeMortarLegs(W);
}

// ---------------------------------------------------------------- 榴弾を、見た目だけ砲口から出す（11-combat.js の spawnPlayerGrenade・spawnMechHostileGrenade から）
const getMechMortar = (m) => { const rig = m && (getMechRig(m) || (m.ownerUnit && m.ownerUnit.rig)), B = rig && rig.frame; return B && B.mo && B.back && B.back.GR && B.back.GR.mortar && getBackWeapon(B, 'l', m) ? B.back.GR : null; };
// 砲口と、榴弾の本当の出る位置（start）との差。着弾までに 0 にする。迫撃砲が開いていなければ null
function getGrenadeShownOffset(m, start) {
  const W = worldFxMuted ? null : getMechMortar(m);
  return W && W.open > 0.5 ? getBackMuzzle(W, new THREE.Vector3()).sub(start) : null;
}
// 撃った: 砲身を後ろへ下げ、砲口に閃光を出し、機体を少し沈ませる
function noteMortarShot(m) {
  const W = getMechMortar(m);
  if (!W) return;
  if (!W.loaded) { W.next = Math.min(4, W.next + 1); W.first = false; }      // 込め終わる前に撃ったときも、その1発を使ったことにする
  W.shot = 0; W.loaded = false; W.load = 0;
  if (W.next >= 4) { W.fill = 0; W.next = 4; }
  m.leftRecoil = Math.max(m.leftRecoil || 0, 0.6);
  if (worldFxMuted || W.open <= 0.5) return;
  const p = getBackMuzzle(W, new THREE.Vector3()), d = new THREE.Vector3(0, 0, -1).transformDirection(W.gimbal.matrixWorld);
  spawnMuzzleFlash(p, d, 9);
}
