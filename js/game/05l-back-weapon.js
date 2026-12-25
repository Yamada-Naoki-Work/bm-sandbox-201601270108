// ============================================================================
// 05l-back-weapon.js
// 背部の武器のモデルの共通部分と、ATR-99 対戦車重ライフル（右の背部マウント）の動き。左の背部の迫撃砲 GR は 05m-mortar.js（見た目だけ。武器の数値と弾の出る位置は変えない）
//  - 選んでいないあいだは、背中に畳んで見せておく。選ぶと 起こす → 砲身を前へ倒し砲尾を伸ばす の順に開き、持ち替えると逆に畳む
//  - 照準合わせの進みに合わせて砲身が前へ伸び、終わると伸びきる。撃つと砲尾と砲身が後ろへ下がり、砲塔の上のふたから薬莢が飛び出す
//  - 砲塔は、体が前かがみでも水平を保つ。目標が上下にいるときだけ、砲塔ごと傾ける（BACK_WEAPON_PITCH まで）
//  - 形のデータは 05h-weapon-atr.js（meta.parts＝部品ごとの索引の範囲）。砲塔・ふた・外筒・砲身・砲尾は、ジンバルの中心が原点
//  - 弾の出る位置と当たりの判定は腕の武器と同じまま。弾と射線は、見た目だけ砲口から出して少しずつ本当の道筋に重ねる
//  - 選んでいるあいだ、その腕は構えない。腕の武器は付けたまま（05f の isBackArm・getFrameArmGun）
// 主な定義: BACK_WEAPONS, attachBackWeapon, updateBackWeapon, setBackWeaponPose, getBackMuzzle, showProjectileFromBack, shiftPathToBack, updateShellCasings
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const BACK_WEAPONS = {
  ATR: { file: 'weapon-atr', label: () => tx('viewer.model_weapon_atr') },
  GR: { file: 'weapon-gr', mortar: true, label: () => tx('viewer.model_weapon_gr') }      // 左の背部の迫撃砲。動きは 05m-mortar.js
};
const BACK_WEAPON_OPEN = 0.75;               // 開く・畳むのにかかる時間（秒）
const BACK_WEAPON_STOW = 1.1;                // 照準が外れたとき、伸びた砲身が縮みきるまでの時間（秒）
const BACK_WEAPON_PITCH = [-16, 28];         // 砲塔を傾ける範囲（度。上が+）
const BACK_WEAPON_YAW = 50;                  // 上体の向きから砲塔を振る範囲（度）
const BACK_RECOIL = [0.05, 0.16, 0.85];      // 撃ってから、下がりきる・戻り始める・戻りきる（秒）
const BACK_LID = [0.08, 0.16, 0.7, 0.95];    // ふたが開き始める・開ききる・閉じ始める・閉じる（秒）
const BACK_EJECT_AT = 0.14;                  // 薬莢が飛び出す（秒）
const BACK_PARTS = ['tur', 'lid', 'gun', 'bar', 'tail'];

const backWeaponGeo = new Map();
// 頂点は1つだけ作り、部品ごとの索引だけを分ける。userData.parts={名前: 形}
function getBackWeaponGeometry(key) {
  if (backWeaponGeo.has(key)) return backWeaponGeo.get(key);
  const { meta } = window.BM_MODEL_FILES[BACK_WEAPONS[key].file], g = readDesignWeaponGeometry(BACK_WEAPONS[key].file);
  g.userData.parts = {};
  for (const [n, [at, num]] of Object.entries(meta.parts)) {
    const q = g.userData.parts[n] = new THREE.BufferGeometry();
    for (const k of ['position', 'color']) q.setAttribute(k, g.attributes[k]);
    q.setIndex(new THREE.BufferAttribute(g.index.array.subarray(at, at + num), 1));
    setBackPartSphere(q);
  }
  backWeaponGeo.set(key, g);
  return g;
}
// 頂点を共有しているので、部品が使う頂点だけで、画面の外かどうかを見る球を決める
function setBackPartSphere(q) {
  const box = new THREE.Box3(), v = new THREE.Vector3(), p = q.attributes.position;
  for (const i of q.index.array) box.expandByPoint(v.fromBufferAttribute(p, i));
  q.boundingBox = box;
  q.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
}

// 部品を組み立てる。戻り値の gimbal は、砲塔から先（開くと水平になる）
function buildBackWeapon(key) {
  if (BACK_WEAPONS[key].mortar) return buildMortar(key);
  const { meta } = window.BM_MODEL_FILES[BACK_WEAPONS[key].file], G = getBackWeaponGeometry(key).userData.parts, mat = getDesignWeaponMaterial();
  const glow = new THREE.MeshBasicMaterial({ color: bmHex('orange-500') }), meshes = {};
  const part = (n, parent, lit) => {
    const o = new THREE.Mesh(G[n], lit ? glow : mat);
    o.name = `weapon_${key.toLowerCase()}_${n}`; o.castShadow = o.receiveShadow = !lit;
    if (!lit && SHADOW_BACK_PARTS.test(n)) castBoxShadow(o); else o.castShadow = false;   // 影は大きい部品だけ、囲む箱で落とす（05d-shadow-proxy.js）
    parent.add(o); meshes[n] = o;
    return o;
  };
  const gimbal = new THREE.Group(), arm = new THREE.Group();
  gimbal.name = `weapon_${key.toLowerCase()}`; arm.name = gimbal.name + '_arm';
  part('tur', gimbal); part('tg', gimbal, true); part('lid', gimbal); part('tail', gimbal); part('kg', meshes.tail, true);
  gimbal.add(arm); part('gun', arm); part('bar', arm); part('bg', meshes.bar, true);
  return { key, meta, gimbal, arm, meshes, glow, open: 0, ext: 0, shot: 9, seen: 0, cased: true, yaw: 0, pitch: 0 };
}

const _bk = { v: new THREE.Vector3(), w: new THREE.Vector3(), c: new THREE.Color(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion(), e: new THREE.Euler(0, 0, 0, 'YXZ') };
const bkRise = (t, a, b) => THREE.MathUtils.smoothstep(t, a, b);
// 撃ってから t 秒での後退（0〜1）
const getBackRecoil = (t) => (t < BACK_RECOIL[0] ? t / BACK_RECOIL[0] : 1 - bkRise(t, BACK_RECOIL[1], BACK_RECOIL[2]));
// 形だけを決める。open: 0 畳む〜1 開く、ext: 砲身の伸び 0〜1、shot: 撃ってからの秒数
function setBackWeaponPose(W, open, ext, shot) {
  const { meta, meshes: P, arm } = W, u = bkRise(open, 0.35, 1), a = Math.PI * (1 - u), c = Math.cos(a), s = Math.sin(a), [hy, hz] = meta.hinge, r = getBackRecoil(shot);
  arm.rotation.x = a;                                                   // 砲身は、砲塔の上の蝶番で後ろへ折り返す
  arm.position.set(0, hy - (c * hy - s * hz), hz - (s * hy + c * hz));
  P.bar.position.z = -meta.stroke * ext + meta.rec * r;
  P.tail.position.z = -meta.tin * (1 - u) + meta.rec * r;
  const k = bkRise(shot, BACK_LID[0], BACK_LID[1]) - bkRise(shot, BACK_LID[2], BACK_LID[3]), b = 105 / 57.29578 * k, cb = Math.cos(b), sb = Math.sin(b), [lx, ly] = meta.lidAxis;
  P.lid.rotation.z = b;
  P.lid.position.set(lx - (cb * lx - sb * ly), ly - (sb * lx + cb * ly), 0);
  // 光: 砲身が伸びるほど明るく、撃った瞬間に白く、そのあと冷めていく
  const hot = Math.exp(-5 * shot), lv = 0.1 + 0.9 * u * (0.22 + 0.78 * ext * ext);
  W.glow.color.setHex(bmHex('orange-500')).multiplyScalar(lv).lerp(_bk.c.setHex(bmHex('white')), Math.min(1, hot * 0.9));
}

// 背部に付ける（左右は形のデータの支柱と pivot で決まる）。支柱は体に固定。bone: 胸の関節。style: 機体の名前（支柱の形が違う）
function attachBackWeapon(key, bone, style) {
  const W = buildBackWeapon(key), G = getBackWeaponGeometry(key).userData.parts, n = style === 'HRAESVELGR' ? 'pyH' : 'pyF';
  W.bone = bone; W.fold = new THREE.Quaternion(...W.meta.fold);
  W.mount = W.meshes[n] = new THREE.Mesh(G[n], getDesignWeaponMaterial());
  W.mount.name = W.gimbal.name + '_mount'; W.mount.castShadow = W.mount.receiveShadow = true; castBoxShadow(W.mount);
  W.gimbal.position.fromArray(W.meta.pivot); W.gimbal.quaternion.copy(W.fold);
  W.gimbal.scale.setScalar(WEAPON_SIZE);      // 支柱は機体の側の部品なので、大きさはそのまま
  bone.add(W.mount, W.gimbal);
  if (W.mortar) { addMortarLegs(W, bone, W.meta.legBase); setMortarPose(W, 0, 0, 0, 1, 9); }
  else setBackWeaponPose(W, 0, 0, 9);
  return W;
}
function attachBackWeapons(node, style) {
  const back = {};
  for (const k of Object.keys(BACK_WEAPONS)) if (['LEFT', 'RIGHT'].some((a) => ARM_WEAPON_POOLS[a].includes(k))) back[k] = attachBackWeapon(k, node.spine_01, style);
  return back;
}
// その腕で選んでいる背部の武器（無ければ null）。s: 'l'・'r'
function getBackWeapon(B, s, m) { return (B && B.back && m && m.equippedArms && B.back[m.equippedArms[s === 'l' ? 'LEFT' : 'RIGHT']]) || null; }
// 背負っているか。持ち込んだ武装（m.carry）で外した背部の武器は、支柱ごと隠す
const isBackCarried = (W, m) => !(m && m.carry) || ['LEFT', 'RIGHT'].some((a) => m.carry.loadout[a].shoulder === W.key);
// 腕で構えない（背部の武器を使う・何も持たない）
const isBackArm = (B, s, m) => Boolean(getBackWeapon(B, s, m)) || Boolean(m && m.equippedArms && m.equippedArms[s === 'l' ? 'LEFT' : 'RIGHT'] === 'NONE');
// 砲口の世界の位置
function getBackMuzzle(W, out) {
  W.gimbal.updateWorldMatrix(true, true);
  return W.meshes.bar.localToWorld(out.fromArray(W.meta.muzzle));
}

// 固定ステップごと（05f の updateFrameBody の最後。体の姿勢が決まったあと）
function updateBackWeapon(B, m, dt) {
  const mo = B.mo;
  for (const W of Object.values(B.back)) {
    W.gimbal.visible = W.mount.visible = isBackCarried(W, m);
    if (W.legs) for (const l of W.legs) l.a.visible = l.b.visible = W.gimbal.visible;
    if (W.mortar) { updateMortar(B, m, W, dt); continue; }
    const s = getBackWeapon(B, 'r', m) === W ? 'r' : getBackWeapon(B, 'l', m) === W ? 'l' : null, on = s !== null && !m.isDestroyed;
    const rc = s ? (s === 'l' ? m.leftRecoil : m.rightRecoil) || 0 : 0, lock = s && m.lock ? m.lock[s === 'l' ? 'left' : 'right'] : null;
    W.open = THREE.MathUtils.clamp(W.open + (on ? dt : -dt) / BACK_WEAPON_OPEN, 0, 1);
    W.shot = Math.min(9, W.shot + dt);
    if (on && rc > W.seen + 1e-4) { W.shot = 0; W.cased = false; }
    W.seen = rc;
    // 砲身: 照準合わせの進みのとおりに伸ばす。撃った直後は伸びたまま下がり、それから縮む
    const aim = on && lock && lock.aimRemaining !== null && lock.aimRemaining !== undefined && lock.aimDuration > 0 ? bkRise(1 - lock.aimRemaining / lock.aimDuration, 0, 0.94) : 0;
    if (aim > W.ext) W.ext = Math.min(aim, W.ext + dt * 5);
    else if (W.shot > BACK_RECOIL[2] || !on) W.ext = Math.max(aim, W.ext - dt / (on ? BACK_WEAPON_STOW : BACK_WEAPON_OPEN * 0.6));
    setBackWeaponPose(W, W.open, W.ext * bkRise(W.open, 0.6, 1), W.shot);
    // 向き: 畳んでいるときは体に固定、開くと世界の水平へ
    const u = bkRise(W.open, 0, 0.6);
    W.bone.getWorldQuaternion(_bk.q);
    if (u > 0) {
      const f = _bk.v.set(0, 0, -1).applyQuaternion(_bk.q3.copy(_bk.q).multiply(_bk.q2.fromArray(W.meta.level))), body = Math.atan2(-f.x, -f.z);
      let yaw = 0, pitch = 0;
      if (mo && mo.aimDir) {
        const w = mo.w.aim, d = _bk.w.copy(mo.aimDir).multiplyScalar(mo.aimDist || 60);
        d.x += m.pos.x; d.y += m.pos.y + 2.55 * getFrameSize(B); d.z += m.pos.z;
        d.sub(W.gimbal.getWorldPosition(_bk.v)); d.y -= W.meta.muzzle[1] * WEAPON_SIZE * getFrameSize(B);
        const lim = BACK_WEAPON_YAW / FDEG;
        yaw = THREE.MathUtils.clamp(fWrap((Math.atan2(-d.x, -d.z) - body) * FDEG) / FDEG, -lim, lim) * w;
        pitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)) * FDEG, ...BACK_WEAPON_PITCH) / FDEG * w;
      }
      const k = dt > 0 ? 1 - Math.exp(-14 * dt) : 1;
      W.yaw += (yaw - W.yaw) * k; W.pitch += (pitch - W.pitch) * k;
      _bk.q2.setFromEuler(_bk.e.set(W.pitch + 0.05 * getBackRecoil(W.shot), body + W.yaw, 0));
      W.gimbal.quaternion.copy(W.fold).slerp(_bk.q.invert().multiply(_bk.q2), u);
    } else { W.gimbal.quaternion.copy(W.fold); W.yaw = W.pitch = 0; }
    if (!W.cased && W.shot >= BACK_EJECT_AT) { W.cased = true; ejectShellCasing(W, m); }
  }
}

// ---------------------------------------------------------------- 弾と射線を、見た目だけ砲口から出す
// 弾の出る位置（getArmMuzzleWorldPos）と当たりの判定は、腕の武器と同じ場所のまま。離れるほど本当の道筋に近づけ、目標の所で重ねる（まっすぐな線に見える）
const BACK_SHOW_DIST = 60;             // 目標が分からないときに重ねる距離（m）
const _bs = new THREE.Vector3();
function getBackShownOffset(armKey, m, from, out) {
  const rig = getMechRig(m) || (m.ownerUnit && m.ownerUnit.rig), W = rig && rig.frame && rig.frame.mo && getBackWeapon(rig.frame, armKey === 'LEFT' ? 'l' : 'r', m);
  return W && W.open > 0.5 ? getBackMuzzle(W, out).sub(from) : null;
}
const getBackShownRate = (d, len) => Math.max(0, 1 - d / Math.max(1, len));
function showProjectileFromBack(p, armKey, m, target) {
  const o = worldFxMuted ? null : getBackShownOffset(armKey, m, p.origin, new THREE.Vector3());
  if (!o) return;
  p.shown = o; p.shownLen = target && target.pos ? p.origin.distanceTo(target.pos) : BACK_SHOW_DIST;
  updateTracerMesh(p.mesh, getShownProjectilePos(p), p.vel);
}
function getShownProjectilePos(p) { return p.shown ? _bs.copy(p.shown).multiplyScalar(getBackShownRate(p.pos.distanceTo(p.origin), p.shownLen)).add(p.pos) : p.pos; }
function shiftPathToBack(points, armKey, m) {
  const o = getBackShownOffset(armKey, m, points[0], new THREE.Vector3());
  if (!o) return points;
  const end = points[points.length - 1], len = points[0].distanceTo(end), P = [];
  for (let i = 0; i < points.length; i++) {      // 曲がりがなめらかに見えるよう、間を2mごとに分ける
    const a = points[i], b = points[i + 1], n = b ? Math.max(1, Math.ceil(a.distanceTo(b) / 2)) : 1;
    for (let j = 0; j < n; j++) { const q = b ? a.clone().lerp(b, j / n) : a.clone(); P.push(q.addScaledVector(o, getBackShownRate(q.distanceTo(points[0]), len))); }
  }
  return P;
}

// ---------------------------------------------------------------- 薬莢（場面に置く使い回し。地面で1〜2回はねて消える）
const CASING_LIFE = 2.6, CASING_G = 16;
const shellCasings = [];
function ejectShellCasing(W, m) {
  if (worldFxMuted) return;
  let c = shellCasings.find((q) => q.life <= 0);
  if (!c) {
    if (shellCasings.length < 3) {
      const mesh = new THREE.Mesh(getBackWeaponGeometry(W.key).userData.parts.shell, getDesignWeaponMaterial());
      mesh.name = 'shell_casing'; mesh.castShadow = true; mesh.rotation.order = 'YXZ'; mesh.visible = false;
      scene.add(mesh);
      shellCasings.push(c = { mesh, vel: new THREE.Vector3(), life: 0, spin: 0 });
    } else c = shellCasings.reduce((a, b) => (a.life < b.life ? a : b));
  }
  const g = W.gimbal;
  g.updateWorldMatrix(true, false);
  g.localToWorld(c.mesh.position.fromArray(W.meta.port));
  c.vel.set(1.5, 6.2, 1.6).transformDirection(g.matrixWorld).multiplyScalar(6.6);      // 上へ、少し外と後ろへ
  c.vel.x += m.vel.x * 0.8; c.vel.z += m.vel.z * 0.8;
  c.mesh.rotation.set(0.5, W.yaw + m.yaw, 0);
  c.life = CASING_LIFE; c.spin = 9; c.mesh.visible = true;
}
function updateShellCasings(dt) {
  for (const c of shellCasings) {
    if (c.life <= 0) continue;
    c.life -= dt; c.vel.y -= CASING_G * dt;
    const p = c.mesh.position.addScaledVector(c.vel, dt), y = getGroundHeightAt(p.x, p.z) + 0.05;
    c.mesh.rotation.x += c.spin * dt;
    if (p.y < y) { p.y = y; if (c.vel.y < -1.2) { c.vel.y *= -0.34; c.vel.x *= 0.5; c.vel.z *= 0.5; c.spin *= 0.4; } else { c.vel.set(0, 0, 0); c.spin = 0; c.mesh.rotation.x = 0; } }
    c.mesh.scale.setScalar(WEAPON_SIZE * Math.min(1, Math.max(1e-4, c.life / 0.25)));
    if (c.life <= 0) c.mesh.visible = false;
  }
}
function clearShellCasings() { for (const c of shellCasings) { c.life = 0; c.mesh.visible = false; } }
