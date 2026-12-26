// ============================================================================
// 14-simulation.js
// 機体リグ更新と物理シミュレーション本体
// 主な定義: playerTrailSet, updateMechRig, updateLocalInput, simulateMech, updateSimulation（固定ステップの各段階は update*/integrate*/recover* に分割）
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const playerTrailSet = createFighterMechTrailSet(true);

// ---------------------------------------------------------------- 背中の噴射炎（見た目だけ）
// 推力はプレイヤーが起こしたものだけ: ブースト・スライド・ジャンプの上昇・近接の突進・逆噴射。慣性で滑っているだけなら噴かない
// 操作で速度が急に変わったとき（m.thrusterKick、11b-mech-commands.js）は一瞬「ドンッ」と長く太く白く噴き出す
const THRUSTER_SUSTAIN = { BOOST: 0.6, SLIDE: 0.5, MELEE: 0.7, JUMP: 0.55 };
const THRUSTER_RETRO_SUSTAIN = 0.5;
const THRUSTER_KICK_DECAY = 0.1;      // 「ドンッ」が引く速さ（秒。指数で減衰）
// 推力が出た極短い瞬間（数フレーム）だけ、噴射エフェクトを大きく膨らませる（機体が急な推力で弾かれる表現）
const THRUSTER_FLASH_DECAY = 0.055;     // 膨らみが引く速さ（秒。指数で減衰。約0.1秒でほぼ消える）
const THRUSTER_FLASH_LENGTH = 1.1;     // 長さの膨らみ（強さ 1 で +110%。それより先の長い噴流は 14f-boost-fx.js の柔らかい炎が受け持つ）
const THRUSTER_FLASH_WIDTH = 2.6;      // 太さの膨らみ（強さ 1 で +260%）
// メリハリ: 噴き続けている間（巡航）は控えめ・暖色に抑え、推力が急に変わった瞬間だけ大きく白く青く跳ね上げる
const THRUSTER_CRUISE_LEN = 0.9;       // 巡航の長さ（強さあたり）
const THRUSTER_CRUISE_WID = 0.1;       // 巡航の太さ（強さあたり）
const THRUSTER_BASE_WID = 0.45;        // 背部の炎の基本の太さ（従来の円錐の何倍。巡航は細く）
const THRUSTER_KICK_WID = 1.3;         // 「ドンッ」の太さ（強さあたり）
const THRUSTER_CRUISE_TEMP = 0.5;      // 巡航の色温度（強さあたり。0.6 で琥珀色）
const THRUSTER_CRUISE_OPACITY = 0.75;  // 巡航の明るさ（強さあたり）
const THRUSTER_FLASH_TEMP = 0.6;       // 瞬間の色温度の跳ね上げ（白→青白へ）
const THRUSTER_FLASH_SPRAY = 4;        // 放射状の粒の量の増し分（強さ 1 で +4 倍ぶん）
const THRUSTER_FLASH_SPREAD = 0.9;     // 放射状の粒の開きの増し分
const THRUSTER_SUSTAIN_RISE = 18;      // 噴き始めの追従（/秒）
const THRUSTER_SUSTAIN_FALL = 7;       // 噴き終わりの追従（/秒）
// 色温度: 弱い＝赤橙 → 黄 → 白 → 強い「ドンッ」は青白（黒体放射の並び）
const THRUSTER_TEMP_RAMP = [
  [0.00, bmHex('red-700')],
  [0.20, bmHex('orange-500')],
  [0.42, bmHex('amber-400')],
  [0.62, bmHex('yellow-200')],
  [0.82, bmHex('orange-50')],
  [1.00, bmHex('sky-200')]
].map(([t, h]) => [t, new THREE.Color(h)]);
function thrusterTempColor(t, out) {
  t = THREE.MathUtils.clamp(t, 0, 1);
  const R = THRUSTER_TEMP_RAMP;
  for (let i = 1; i < R.length; i++) {
    if (t <= R[i][0]) return out.copy(R[i - 1][1]).lerp(R[i][1], (t - R[i - 1][0]) / (R[i][0] - R[i - 1][0]));
  }
  return out.copy(R[R.length - 1][1]);
}
function getThrusterSustainTarget(m, isRetroThrusting) {
  let s = THRUSTER_SUSTAIN[m.state] || 0;
  if (m.state === 'JUMP' && m.vel.y <= 0) s = 0;   // ジャンプは上昇中だけ噴く
  if (isRetroThrusting) s = Math.max(s, THRUSTER_RETRO_SUSTAIN);
  if (m.hp <= 0 || m.isDestroyed) s = 0;   // 撃破されたら噴射は止まる（炎は THRUSTER_SUSTAIN_FALL で消えていく）
  return s;
}
// 続けて噴いている推力の向き（ワールド）: ブースト・スライド・突進は進む向き、ジャンプは上昇＋進む向き、逆噴射は速度の逆
function getThrusterSustainDir(m, isRetroThrusting, out) {
  const hs = Math.hypot(m.vel.x, m.vel.z);
  if (isRetroThrusting && THRUSTER_SUSTAIN[m.state] === undefined) {
    if (hs > 0.5) return out.set(-m.vel.x / hs, 0, -m.vel.z / hs);
    return out.set(Math.sin(m.yaw), 0, Math.cos(m.yaw));   // 止まっていれば後ろ向きの推力
  }
  if (m.state === 'JUMP') return out.set(m.vel.x * 0.25, Math.max(m.vel.y, 0), m.vel.z * 0.25).normalize();
  if (hs > 0.5) return out.set(m.vel.x / hs, 0, m.vel.z / hs);
  return out.set(-Math.sin(m.yaw), 0, -Math.cos(m.yaw));
}

// 背部バーニアの首振りの限界: 真横より後ろ 5° まで（それより前へ噴くと炎が自機を貫くので嘘をつく）
const THRUSTER_BACK_MAX_YAW = THREE.MathUtils.degToRad(85);
const THRUSTER_BACK_LIE_SCALE = 0.2;    // 首振りの限界を超えた分（乖離）が最大（真前へ噴くべき）のときの背部の炎の強さ
const THRUSTER_BACK_MAX_UP = 0.35;      // 炎が上へ向く限度（背中を焼かないよう）
const THRUSTER_SHOULDER_INWARD = Math.sin(THREE.MathUtils.degToRad(5));   // 肩スラスターが内側へ向ける限度
const THRUSTER_SHOULDER_MAX_BACK = Math.sin(THREE.MathUtils.degToRad(5)); // 肩スラスターが後ろへ向ける限度
const THRUSTER_CALF_MIN_BACK = 0.25;    // 脹脛の真後ろのスラスターは、少なくともこれだけ後ろへ噴く（前へは向けない。脚を突き抜けないように）
const THRUSTER_CALF_MAX_SIDE = 0.35;    // 脹脛のスラスターが左右へ向ける限度
const THRUSTER_DIR_FOLLOW = 30;          // 向きの追従（/秒）。「ドンッ」の瞬間は即座に向ける
const _thrY = new THREE.Vector3(0, 1, 0);
const _thrQ = new THREE.Quaternion();
const _thrQ2 = new THREE.Quaternion();
const _thrSus = new THREE.Vector3();
const _thrT = new THREE.Vector3();
const _thrE = new THREE.Vector3();
const _thrEw = new THREE.Vector3();
const _thrEl = new THREE.Vector3();
const _thrD = new THREE.Vector3();
const _thrTmpColor = new THREE.Color();
const _thrTmpCore = new THREE.Color();
// 炎（外炎・芯）の根元を噴射口の出口へ置く（噴射口の中心から、今の向きへ噴射口の半分の長さだけ先）
const _thrMouthDir = new THREE.Vector3();
function placeThrusterAtMouth(t) {
  _thrMouthDir.set(0, 1, 0).applyQuaternion(t.cone.quaternion);
  t.cone.position.copy(t.pivot).addScaledVector(_thrMouthDir, t.mouth);
  t.core.position.copy(t.cone.position);
}
function aimThrusterPart(obj, dirLocal, dt) {
  _thrQ2.setFromUnitVectors(_thrY, dirLocal);
  if (dt <= 0) obj.quaternion.copy(_thrQ2);
  else obj.quaternion.slerp(_thrQ2, 1 - Math.exp(-THRUSTER_DIR_FOLLOW * dt));
}

// 噴射口の直後で放射状に広がるジェットの粒。噴射口から噴射の向きへ飛び出し、横へ大きく開きながらすぐ消える
const JET_SPRAY_RATE = 420;          // 強さ 1 のときの1秒あたりの粒の数（噴射口1つ）
const JET_SPRAY_SPEED = 4.5;         // 噴射の向きの速さ（m/秒）
const JET_SPRAY_RADIAL = 6.5;        // 横へ広がる速さ（m/秒）＝放射状の開き具合
const JET_SPRAY_LIFE_MIN = 0.045;
const JET_SPRAY_LIFE_MAX = 0.14;
const JET_SPRAY_DRAG = 12;            // 速さの減衰（/秒）
const JET_SPRAY_BACKSET = THRUSTER_MOUTH_GAP - 0.005;   // 粒の出どころ: 円錐の根元からこれだけ噴射口側（＝ほぼ出口）
const _jsD = new THREE.Vector3();
const _jsU = new THREE.Vector3();
const _jsV = new THREE.Vector3();
function emitJetSpray(spray, key, cone, strength, color, scale, dt, flash = 0) {
  if (strength <= 0.01) { spray.acc[key] = 0; return; }
  _jsD.set(0, 1, 0).applyQuaternion(cone.quaternion);
  // 噴射の向きに垂直な2軸
  _jsU.set(Math.abs(_jsD.y) < 0.9 ? 0 : 1, Math.abs(_jsD.y) < 0.9 ? 1 : 0, 0).cross(_jsD).normalize();
  _jsV.crossVectors(_jsD, _jsU);
  spray.acc[key] = (spray.acc[key] || 0) + JET_SPRAY_RATE * (Math.min(strength, 2.2) + flash * THRUSTER_FLASH_SPRAY) * dt;
  while (spray.acc[key] >= 1 && spray.n < spray.max) {
    spray.acc[key] -= 1;
    const k = spray.n++;
    const a = fxRandom() * Math.PI * 2;
    const r = Math.sqrt(fxRandom()) * JET_SPRAY_RADIAL * scale * (1 + flash * THRUSTER_FLASH_SPREAD);
    const f = JET_SPRAY_SPEED * scale * (0.6 + fxRandom() * 0.6) * (0.8 + Math.min(strength, 2) * 0.25);
    // 粒は噴射口の出口から出す（円錐の炎の根元は出口から THRUSTER_MOUTH_GAP 離れているので、その分戻す）
    const ox = cone.position.x - _jsD.x * JET_SPRAY_BACKSET, oy = cone.position.y - _jsD.y * JET_SPRAY_BACKSET, oz = cone.position.z - _jsD.z * JET_SPRAY_BACKSET;
    spray.px[k * 3] = ox; spray.px[k * 3 + 1] = oy; spray.px[k * 3 + 2] = oz;
    spray.pv[k * 3] = _jsD.x * f + (_jsU.x * Math.cos(a) + _jsV.x * Math.sin(a)) * r;
    spray.pv[k * 3 + 1] = _jsD.y * f + (_jsU.y * Math.cos(a) + _jsV.y * Math.sin(a)) * r;
    spray.pv[k * 3 + 2] = _jsD.z * f + (_jsU.z * Math.cos(a) + _jsV.z * Math.sin(a)) * r;
    const life = JET_SPRAY_LIFE_MIN + (JET_SPRAY_LIFE_MAX - JET_SPRAY_LIFE_MIN) * fxRandom();
    spray.life[k] = life; spray.maxLife[k] = life;
    spray.pc[k * 3] = color.r; spray.pc[k * 3 + 1] = color.g; spray.pc[k * 3 + 2] = color.b;
  }
  if (spray.acc[key] > 1) spray.acc[key] = 1;
}
function updateJetSpray(spray, dt) {
  const drag = Math.exp(-JET_SPRAY_DRAG * dt);
  let w = 0;
  for (let k = 0; k < spray.n; k++) {
    const life = spray.life[k] - dt;
    if (life <= 0) continue;
    const r = k * 3, o = w * 3;
    spray.pv[r] *= drag; spray.pv[r + 1] *= drag; spray.pv[r + 2] *= drag;
    spray.px[o] = spray.px[r] + spray.pv[r] * dt;
    spray.px[o + 1] = spray.px[r + 1] + spray.pv[r + 1] * dt;
    spray.px[o + 2] = spray.px[r + 2] + spray.pv[r + 2] * dt;
    spray.pv[o] = spray.pv[r]; spray.pv[o + 1] = spray.pv[r + 1]; spray.pv[o + 2] = spray.pv[r + 2];
    spray.pc[o] = spray.pc[r]; spray.pc[o + 1] = spray.pc[r + 1]; spray.pc[o + 2] = spray.pc[r + 2];
    spray.life[w] = life; spray.maxLife[w] = spray.maxLife[k];
    const fade = life / spray.maxLife[w];
    spray.pos[o] = spray.px[o]; spray.pos[o + 1] = spray.px[o + 1]; spray.pos[o + 2] = spray.px[o + 2];
    spray.col[o] = spray.pc[o] * fade; spray.col[o + 1] = spray.pc[o + 1] * fade; spray.col[o + 2] = spray.pc[o + 2] * fade;
    w++;
  }
  spray.n = w;
  spray.geo.setDrawRange(0, w);
  spray.points.visible = w > 0;
  if (w > 0) {
    spray.geo.attributes.position.needsUpdate = true;
    spray.geo.attributes.color.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- ソニックブーム（見た目だけ）
// タップ・フリックで急激な推力が出た瞬間、機体のまわりに衝撃波の輪を残す。輪は推力の向きに垂直で、その場に残って広がりながら消える
// （機体は輪を置き去りにして弾かれていく）。逆噴射（減速）では出さない
const SONIC_BOOM_MIN_KICK = 0.45;      // これ以上の「ドンッ」で出す（速度変化 約13.5m/秒以上）
const SONIC_BOOM_COOLDOWN = 0.15;      // 連続で出す間隔の最小（秒）
const SONIC_BOOM_LIFE = 0.32;          // 輪が消えるまで（秒）
const SONIC_BOOM_RADIUS_START = 1.0;   // 広がり始めの半径（m）
const SONIC_BOOM_RADIUS_END = 4.4;     // 広がり終わりの半径（m、強さ 1 のとき）
const SONIC_BOOM_POOL = 4;
let sonicBoomTexture = null;
function getSonicBoomTexture() {
  if (sonicBoomTexture) return sonicBoomTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  // 中心は透明、縁で明るく、外へすっと消える衝撃波の輪
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0.0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.05)');
  grad.addColorStop(0.8, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.88, 'rgba(255,255,255,1)');
  grad.addColorStop(0.94, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  sonicBoomTexture = new THREE.CanvasTexture(c);
  return sonicBoomTexture;
}
const sonicBooms = [];
function getSonicBoomSlot() {
  let slot = sonicBooms.find((b) => !b.active);
  if (!slot && sonicBooms.length < SONIC_BOOM_POOL) {
    const geo = new THREE.PlaneGeometry(2, 2);
    const mk = () => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: getSonicBoomTexture(), color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    const outer = mk(), inner = mk();
    outer.renderOrder = 6; inner.renderOrder = 6;
    const group = new THREE.Group();
    group.add(outer); group.add(inner);
    group.visible = false;
    scene.add(group);
    slot = { group, outer, inner, active: false, t: 0, strength: 1 };
    sonicBooms.push(slot);
  }
  if (!slot) slot = sonicBooms.reduce((a, b) => (a.t > b.t ? a : b));   // 全部使用中なら一番古いもの
  return slot;
}
const _sbQ = new THREE.Quaternion();
const _sbZ = new THREE.Vector3(0, 0, 1);
function spawnSonicBoom(pos, thrustDir, strength, color) {
  if (worldFxMuted) return;
  const b = getSonicBoomSlot();
  b.active = true; b.t = 0; b.strength = Math.min(1.5, strength);
  b.group.position.copy(pos);
  b.group.quaternion.copy(_sbQ.setFromUnitVectors(_sbZ, thrustDir));
  // 内側の輪は少し後ろ（噴射側）に置いて、円錐状の衝撃波に見せる
  b.inner.position.set(0, 0, -0.35);
  b.outer.position.set(0, 0, 0);
  b.outer.material.color.copy(color);
  b.inner.material.color.setRGB(1, 1, 1);
  b.group.visible = true;
}
function updateSonicBooms(dt) {
  for (const b of sonicBooms) {
    if (!b.active) continue;
    b.t += dt;
    const u = b.t / SONIC_BOOM_LIFE;
    if (u >= 1) { b.active = false; b.group.visible = false; continue; }
    const ease = 1 - Math.pow(1 - u, 3);   // 速く広がって減速する
    const rEnd = SONIC_BOOM_RADIUS_START + (SONIC_BOOM_RADIUS_END - SONIC_BOOM_RADIUS_START) * Math.min(1, b.strength);
    const r = SONIC_BOOM_RADIUS_START + (rEnd - SONIC_BOOM_RADIUS_START) * ease;
    b.outer.scale.setScalar(r);
    b.inner.scale.setScalar(r * 0.62);
    const fade = (1 - u) * (1 - u);
    b.outer.material.opacity = Math.min(1, 0.95 * b.strength) * fade;
    b.inner.material.opacity = Math.min(1, 0.6 * b.strength) * fade;
  }
}
const _sbPos = new THREE.Vector3();
const _sbColor = new THREE.Color();

// 00222: 自機以外（ライバル機・対人VS の相手）にも使う（m, rig を渡す。dead＝撃破された残骸なら噴射は止める）
function updateThrusterFlames(dt, elapsedSec, isRetroThrusting, m = mech, rig = playerRig, dead = false) {
  if (!rig || !rig.flameMat) return;
  const target = dead ? 0 : getThrusterSustainTarget(m, isRetroThrusting);
  const prev = m.thrusterSustain || 0;
  m.thrusterSustain = prev + (target - prev) * (1 - Math.exp(-(target > prev ? THRUSTER_SUSTAIN_RISE : THRUSTER_SUSTAIN_FALL) * dt));
  m.thrusterKick = (m.thrusterKick || 0) * Math.exp(-dt / THRUSTER_KICK_DECAY);
  m.thrusterFlash = (m.thrusterFlash || 0) * Math.exp(-dt / THRUSTER_FLASH_DECAY);
  if (m.thrusterFlash < 0.01) m.thrusterFlash = 0;
  const flash = m.thrusterFlash;
  if (m.thrusterKick < 0.01) m.thrusterKick = 0;
  const sus = m.thrusterSustain, kick = m.thrusterKick;
  const power = sus + kick;                       // 0〜約2.2
  const temp = 0.15 + sus * THRUSTER_CRUISE_TEMP + kick * 0.45 + flash * THRUSTER_FLASH_TEMP;    // 色温度（0〜1）
  const snap = (m.thrusterKickSerial || 0) !== (rig.thrusterKickSeen || 0);
  rig.thrusterKickSeen = m.thrusterKickSerial || 0;
  const aimDt = snap ? 0 : dt;
  // 急激な推力（タップ・フリック）の瞬間にソニックブーム
  m.sonicBoomCooldown = Math.max(0, (m.sonicBoomCooldown || 0) - dt);
  if (snap && m.thrusterKickType !== 'RETRO' && kick >= SONIC_BOOM_MIN_KICK && m.thrusterKickDir && m.sonicBoomCooldown <= 0) {
    m.sonicBoomCooldown = SONIC_BOOM_COOLDOWN;
    _sbPos.set(m.pos.x, m.pos.y + MESSIAH_CORE_Y, m.pos.z);
    spawnSonicBoom(_sbPos, m.thrusterKickDir, kick, thrusterTempColor(0.9, _sbColor));   // 衝撃波は白〜青白
  }
  thrusterTempColor(temp, _thrTmpColor);
  thrusterTempColor(temp + 0.3, _thrTmpCore);

  // 推力の向き（ワールド）→ 上半身の座標へ。排気の向き E は推力の逆
  getThrusterSustainDir(m, isRetroThrusting, _thrSus);
  _thrT.copy(_thrSus).multiplyScalar(sus);
  if (kick > 0 && m.thrusterKickDir) _thrT.addScaledVector(m.thrusterKickDir, kick);
  if (_thrT.lengthSq() < 1e-6) _thrT.set(-Math.sin(m.yaw), 0, -Math.cos(m.yaw));
  _thrEw.copy(_thrT).normalize().negate();                         // 排気の向き（ワールド）
  rig.torsoPivot.getWorldQuaternion(_thrQ).invert();
  _thrE.copy(_thrEw).applyQuaternion(_thrQ);   // 上半身の座標: +z が後ろ、+x が右

  // 背部バーニア: 後ろ半球（真横より後ろ 5° まで）だけ首を振る。前へ噴くべき分は炎を小さくする
  const horiz = Math.hypot(_thrE.x, _thrE.z);
  // 首振りの限界との乖離: 本来噴くべき向きが限界（真後ろから85°）をどれだけ超えたか（0〜1、1 = 真前）。
  // 限界の内側なら弱めず、超えた分に比例して炎の長さ・太さ・明るさを弱める（水平成分が小さいほど影響も小さい）
  const wantYaw = horiz > 1e-4 ? Math.abs(Math.atan2(_thrE.x, _thrE.z)) : 0;
  const deviation = Math.max(0, wantYaw - THRUSTER_BACK_MAX_YAW) / (Math.PI - THRUSTER_BACK_MAX_YAW) * Math.min(1, horiz);
  const backScale = THREE.MathUtils.lerp(1, THRUSTER_BACK_LIE_SCALE, deviation);
  // 色温度も乖離に合わせて下げる（弱い噴射ほど赤く）
  const backTemp = temp * (0.55 + 0.45 * backScale);
  thrusterTempColor(backTemp, rig.flameMat.color);
  thrusterTempColor(backTemp + 0.3, rig.flameCoreMat.color);
  const burst = kick + flash;   // 推力の急な変化の分
  rig.flameMat.opacity = THREE.MathUtils.clamp(sus * THRUSTER_CRUISE_OPACITY + burst * 1.2, 0, 0.95) * backScale;
  rig.flameCoreMat.opacity = THREE.MathUtils.clamp(sus * (THRUSTER_CRUISE_OPACITY - 0.15) + burst * 1.5, 0, 1) * backScale;
  for (let i = 0; i < rig.backThrusters.length; i++) {
    const t = rig.backThrusters[i];
    let yaw = Math.atan2(_thrE.x, _thrE.z);
    if (Math.abs(yaw) > THRUSTER_BACK_MAX_YAW) {
      // ほぼ真前へ噴くべきときは、左右それぞれ外側へ開く
      const sign = Math.abs(_thrE.x) < 0.3 * horiz ? t.side : Math.sign(yaw);
      yaw = sign * THRUSTER_BACK_MAX_YAW;
    }
    const ey = THREE.MathUtils.clamp(_thrE.y, -0.95, THRUSTER_BACK_MAX_UP);
    const eh = Math.sqrt(Math.max(0, 1 - ey * ey));
    _thrD.set(Math.sin(yaw) * eh, ey, Math.cos(yaw) * eh);
    // 待機中は従来の向き（やや下向きの真後ろ）へ戻す
    if (power < 0.02) _thrD.set(0, -0.2, 0.98).normalize();
    aimThrusterPart(t.cone, _thrD, aimDt);
    placeThrusterAtMouth(t);
    t.core.quaternion.copy(t.cone.quaternion);
    if (t.bell) t.bell.quaternion.copy(t.cone.quaternion);
    const flick = 1 + (Math.sin(elapsedSec * 47.0 + i * 1.7) * 0.6 + Math.sin(elapsedSec * 83.0 + i * 2.9) * 0.4) * (0.1 + kick * 0.18);
    const len = (0.2 + sus * THRUSTER_CRUISE_LEN + kick * 2.4) * flick * backScale * (1 + flash * THRUSTER_FLASH_LENGTH);   // 長さ（従来の円錐の何倍）
    const wid = (THRUSTER_BASE_WID + sus * THRUSTER_CRUISE_WID + kick * THRUSTER_KICK_WID) * (0.6 + 0.4 * backScale) * (1 + flash * THRUSTER_FLASH_WIDTH);
    t.cone.scale.set(wid, len, wid);
    t.core.scale.set(wid, len * (0.9 + kick * 0.15), wid);
    if (rig.jetSpray) emitJetSpray(rig.jetSpray, 'b' + i, t.cone, power * backScale, rig.flameCoreMat.color, 1, dt, flash * backScale);
  }

  // 小型スラスター（腕の付け根・脹脛）。向きは取り付け先（上半身・脛）の座標で決める
  //   腕の付け根: 前・外側へ噴く分（後退・制動・横の推力）と、下へ噴く分（ジャンプなど操作による上昇推力）
  //   脹脛（真後ろ）: 後ろへ噴く分（前進のブースト）と、下へ噴く分（上昇推力）
  const shares = snap ? [] : null;
  for (let i = 0; i < rig.shoulderThrusters.length; i++) {
    const t = rig.shoulderThrusters[i];
    if (t.parent && t.parent !== rig.torsoPivot) { t.parent.getWorldQuaternion(_thrQ2).invert(); _thrEl.copy(_thrEw).applyQuaternion(_thrQ2); }
    else _thrEl.copy(_thrE);
    const downPart = Math.max(0, -_thrEw.y);                // 下へ噴く分（上昇推力。脚の傾きに左右されないようワールドの上下で測る）
    let share;
    if (t.kind === 'calf') {
      const backPart = Math.max(0, _thrEl.z);               // 後ろへ噴く分
      share = Math.min(1, backPart + downPart);
      _thrD.set(THREE.MathUtils.clamp(_thrEl.x, -THRUSTER_CALF_MAX_SIDE, THRUSTER_CALF_MAX_SIDE), THREE.MathUtils.clamp(_thrEl.y, -1, 0.3), Math.max(_thrEl.z, THRUSTER_CALF_MIN_BACK));
      if (_thrD.lengthSq() < 1e-6 || share * power < 0.02) _thrD.set(0, -0.35, 0.94);
    } else {
      const fwdPart = Math.max(0, -_thrEl.z);               // 前へ噴く分
      const outPart = Math.max(0, _thrEl.x * t.side);       // この肩の外側へ噴く分
      share = Math.min(1, fwdPart + outPart + downPart);
      _thrD.set(t.side * Math.max(_thrEl.x * t.side, -THRUSTER_SHOULDER_INWARD), THREE.MathUtils.clamp(_thrEl.y, -1, 0.3), Math.min(_thrEl.z, THRUSTER_SHOULDER_MAX_BACK));
      if (_thrD.lengthSq() < 1e-6 || share * power < 0.02) _thrD.set(t.side * 0.5, 0, -0.85);
    }
    if (shares) shares.push(share);
    const strength = share * power;
    _thrD.normalize();
    aimThrusterPart(t.cone, _thrD, aimDt);
    placeThrusterAtMouth(t);
    t.core.quaternion.copy(t.cone.quaternion);
    t.bell.quaternion.copy(t.cone.quaternion);
    t.flameMat.color.copy(_thrTmpColor);
    t.coreMat.color.copy(_thrTmpCore);
    t.flameMat.opacity = THREE.MathUtils.clamp(share * (sus * THRUSTER_CRUISE_OPACITY + burst * 1.2), 0, 0.95);
    t.coreMat.opacity = THREE.MathUtils.clamp(share * (sus * (THRUSTER_CRUISE_OPACITY - 0.15) + burst * 1.5), 0, 1);
    const flick = 1 + Math.sin(elapsedSec * 61.0 + i * 2.3) * (0.1 + kick * 0.15);
    const sideFlash = flash * share;
    const len = (0.25 + share * (sus * THRUSTER_CRUISE_LEN + kick * 1.8)) * flick * (1 + sideFlash * THRUSTER_FLASH_LENGTH);
    const wid = (THRUSTER_BASE_WID + 0.05 + share * (sus * THRUSTER_CRUISE_WID + kick * THRUSTER_KICK_WID)) * (1 + sideFlash * THRUSTER_FLASH_WIDTH);
    t.cone.scale.set(wid, len, wid);
    t.core.scale.set(wid, len, wid);
    if (t.spray) emitJetSpray(t.spray, 's' + i, t.cone, strength, _thrTmpCore, 0.6, dt, sideFlash);
  }
  if (rig.jetSprays) for (const sp of rig.jetSprays) updateJetSpray(sp, dt);
  if (snap && !dead) queueThrusterIgnition(m, rig, kick, _thrEw, backScale, shares);   // 点火の瞬間（14f-boost-fx.js）
}

// 撃破から爆発までの自機の見た目: 片膝から崩れ落ちて項垂れる。噴射炎・噴射の粒・航跡は止めずに消えていかせる
function updateWreckedMechRig(dt, elapsedSec) {
  if (!(mech.wreckTimer > 0)) return;   // 爆発したあとは機体ごと隠れている
  playerRig.root.position.copy(mech.pos);
  mech.wreckPoseT = (mech.wreckPoseT || 0) + dt * (mech.isGrounded ? 1 : WRECK_AIR_POSE_RATE);
  applyWreckCollapsePose(playerRig, mech.wreckPoseT, mech.wreckKneelSide || 1);
  updateThrusterFlames(dt, elapsedSec, false);
  updateFighterMechTrails(playerRig, playerTrailSet, { wingtipActive: false, strakeActive: false, exhaustActive: false });
}

// 自機の姿勢（撃破されていないとき）。見た目だけ。モデル・モーションビューワー（16b-model-viewer.js）も同じ計算を使う
function applyPlayerRigPose(m, rig, dt, elapsedSec) {
  clearWreckCollapsePose(rig);

  m.leftRecoil = Math.max(0, m.leftRecoil - dt * 1.6);
  m.rightRecoil = Math.max(0, m.rightRecoil - dt * 1.6);
  m.meleeSwingTimer = Math.max(0, m.meleeSwingTimer - dt);
  m.leftMeleeSwingTimer = Math.max(0, m.leftMeleeSwingTimer - dt);
  m.rightMeleeSwingTimer = Math.max(0, m.rightMeleeSwingTimer - dt);

  const viewYaw = m.yaw; m.yaw = getMechBodyYaw(m);   // 近接攻撃のあいだ、体は相手を追わない（11h-melee.js）
  const localVx = m.vel.x * Math.cos(m.yaw) + m.vel.z * -Math.sin(m.yaw);
  const localVz = m.vel.x * -Math.sin(m.yaw) + m.vel.z * -Math.cos(m.yaw);
  const horizSpeed = Math.hypot(m.vel.x, m.vel.z);

  const targetSlideBlend = m.state === 'SLIDE' ? 1.0 : 0.0;
  const blendRate = m.state === 'SLIDE' ? (6.5 + m.slideBlendFactor * 9.5) : 10.0;
  m.slideBlendFactor += (targetSlideBlend - m.slideBlendFactor) * (1.0 - Math.exp(-blendRate * dt));

  removeMessiahStanceOffsets(rig, m);   // 前の刻みの立ち方の分を戻してから脚の姿勢を決める
  rig.root.position.copy(m.pos);
  applyStepLift(m, rig, dt);   // 段差の上下の飛びをモデルだけ滑らかに（05-mech-rig.js）
  updateLegYawPose(rig, m, dt);   // 安定射撃モード中は下半身を固定し、上半身だけで照準（05-mech-rig.js）

  const isRetroThrusting = m.airBrakeActive && m.airBrakeTimer > 0;
  const isBoosting = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.state === 'MELEE' || isRetroThrusting || horizSpeed > 14.0;
  const hoverBob = isBoosting ? Math.sin(elapsedSec * 14.0) * 0.03 : 0;
  rig.pelvisGroup.position.y = 0.84 + hoverBob;
  applyStableBurstAnchorPose(rig, getAnchorVisual(m));   // 警戒射撃に入る動きでは、足を開いたあとにアンカーを出す（05-mech-rig.js）

  const targetPitchLean = THREE.MathUtils.clamp(-localVz * 0.011, -0.26, 0.22) - COVER_TORSO_LEAN * coverPoseEase(m.coverPose);
  const rollScale = m.state === 'SLIDE' ? (0.0045 + 0.0095 * m.slideBlendFactor) : 0.014;
  const targetRollLean = THREE.MathUtils.clamp(-localVx * rollScale, -0.24, 0.24);
  const torsoSmoothRate = m.state === 'SLIDE' ? (7.0 + 7.0 * m.slideBlendFactor) : 12.0;
  rig.torsoPivot.rotation.x += (targetPitchLean - rig.torsoPivot.rotation.x) * (1.0 - Math.exp(-12.0 * dt));
  rig.torsoPivot.rotation.z += (targetRollLean - rig.torsoPivot.rotation.z) * (1.0 - Math.exp(-torsoSmoothRate * dt));

  // 00218: 地上のブースト・速いときは膝を軽く曲げて滑る姿勢（以前はすねを前へ反らせていて左足が前へ突き出て見えた）。
  //   慣性で滑っているだけのときに歩くように脚を前後へ振る動きは廃止（遅い慣性で脚がバタついて見えた）
  if (!m.isGrounded || isBoosting) {
    rig.leftLeg.legPivot.rotation.x = GLIDE_THIGH_L;
    rig.rightLeg.legPivot.rotation.x = GLIDE_THIGH_R;
    rig.leftLeg.shinGroup.rotation.x = -GLIDE_THIGH_L * 1.6;
    rig.rightLeg.shinGroup.rotation.x = -GLIDE_THIGH_R * 1.6;
  } else {
    rig.leftLeg.legPivot.rotation.x *= Math.exp(-10 * dt);
    rig.rightLeg.legPivot.rotation.x *= Math.exp(-10 * dt);
    rig.leftLeg.shinGroup.rotation.x *= Math.exp(-10 * dt);
    rig.rightLeg.shinGroup.rotation.x *= Math.exp(-10 * dt);
  }
  applyCoverPose(rig, m.coverPose);   // カバー中の低い姿勢（射撃の瞬間だけ戻る）
  if (m.isGrounded && isBoosting) rig.pelvisGroup.position.y -= glidePelvisDrop();
  applyCrouchPose(rig, m);            // 段差・着地で膝を曲げる（05-mech-rig.js）
  updateMessiahStance(rig, m, dt);    // 立ち方（警戒射撃は肩幅・接地はやや閉じて半身・空中は慣性に合わせて脚を振る。05-mech-rig.js）

  const leftSwing = getMeleeArmSwing(m, 'LEFT') * 1.45, rightSwing = getMeleeArmSwing(m, 'RIGHT') * 1.45;
  rig.leftArmGroup.rotation.x = m.leftRecoil * 0.9 + leftSwing;
  rig.rightArmGroup.rotation.x = m.rightRecoil * 0.9 + rightSwing;

  if (rig.leftBladeMat) {
    rig.leftBladeMat.opacity = m.equippedArms.LEFT === 'BL'
      ? (leftSwing > 0 ? 0.98 : 0.38)
      : 0.0;
  }
  if (rig.rightBladeMat) {
    rig.rightBladeMat.opacity = m.equippedArms.RIGHT === 'BL'
      ? (rightSwing > 0 ? 0.98 : 0.38)
      : 0.0;
  }

  updateThrusterFlames(dt, elapsedSec, isRetroThrusting, m, rig);
  for (let i = 0; i < rig.wingBinders.length; i++) {
    const wb = rig.wingBinders[i];
    const targetSpread = wb.baseZ + wb.side * (isBoosting ? -0.24 : 0.0);
    wb.pivot.rotation.z += (targetSpread - wb.pivot.rotation.z) * (1.0 - Math.exp(-10.0 * dt));
  }
  updateFrameBody(rig, m, dt);   // 新しい機体のモーション（05f-frame-motion.js）
  m.yaw = viewYaw;
  return { localVx, isBoosting, isRetroThrusting };
}

function updateMechRig(dt, elapsedSec) {
  if (!playerRig) return;
  if (mech.isDestroyed) { updateWreckedMechRig(dt, elapsedSec); return; }
  if (isMeleeHitStopped(mech)) return;      // ヒットストップ: 姿勢も噴射炎もそのまま（11h-melee.js）
  const { localVx, isBoosting, isRetroThrusting } = applyPlayerRigPose(mech, playerRig, dt, elapsedSec);

  const mechSpeed = Math.hypot(mech.vel.x, mech.vel.y, mech.vel.z);
  const hasHighLoadManeuver =
    mech.state === 'SLIDE' ||
    mech.state === 'MELEE' ||
    mech.state === 'BRAKE' ||
    Math.abs(localVx) > 8.0 ||
    swipeSmooth.lastAngularSpeed > 1.8;
  updateFighterMechTrails(playerRig, playerTrailSet, {
    wingtipActive: mechSpeed > 6.5 && (hasHighLoadManeuver || !mech.isGrounded || isBoosting),
    strakeActive: isBoosting || mech.state === 'SLIDE' || mech.state === 'JUMP' || mechSpeed > 15.0,
    exhaustActive: isBoosting || isRetroThrusting || mechSpeed > 9.0
  });
}

// 武器選択ボタンの長押し判定（ゲージ表示とメニュー展開）
function updateRadialHold(now) {
  if (radialState.holdingButton && !radialState.menuOpen) {
    const holdElapsed = now - radialState.pressStartTime;
    const holdRatio = THREE.MathUtils.clamp(holdElapsed / RADIAL_LONG_TAP_MS, 0, 1);
    if (centerSwapProgress) centerSwapProgress.style.setProperty('--swap-deg', `${(holdRatio * 360).toFixed(1)}deg`);
    if (holdElapsed >= RADIAL_LONG_TAP_MS) {
      if (centerSwapBtn) centerSwapBtn.classList.remove('charging');
      if (centerSwapProgress) centerSwapProgress.style.setProperty('--swap-deg', '360deg');
      const originX = Number.isFinite(radialState.lastPointerX) ? radialState.lastPointerX : null;
      const originY = Number.isFinite(radialState.lastPointerY) ? radialState.lastPointerY : null;
      setRadialMenuOpen(true, originX, originY);
      MechAudio.playUiClick();
    }
  } else if (!radialState.holdingButton && centerSwapProgress && !radialState.menuOpen) {
    centerSwapProgress.style.setProperty('--swap-deg', '0deg');
  }
}

// 120秒モードのタイマーとペナルティ表示を進める。時間切れで終了したら false を返す
function updateGameModeTimer(dt) {
  let timerUiDirty = false;
  if (gameModeState.penaltyFlashTimer > 0) {
    gameModeState.penaltyFlashTimer = Math.max(0, gameModeState.penaltyFlashTimer - dt);
    timerUiDirty = true;
  }
  if (gameModeState.penaltyNoticeTimer > 0) {
    gameModeState.penaltyNoticeTimer = Math.max(0, gameModeState.penaltyNoticeTimer - dt);
    timerUiDirty = true;
  }

  if (gameModeState.mode === 'MODE_120' && gameModeState.screen === 'PLAYING') {
    gameModeState.timerRemaining = Math.max(0, gameModeState.timerRemaining - dt);
    syncMode120TimerHUD();
    if (gameModeState.timerRemaining <= 0) {
      finish120Mode();
      return false;
    }
  } else if (timerUiDirty) {
    syncMode120TimerHUD();
  }
  return true;
}

// ---------------------------------------------------------------- カタパルト射出（再出撃）
// 再出撃（リスポーン）は、マップ端の上空 CATAPULT_HEIGHT から、出撃地点へ向けて強い推力で弾き出された状態で始まる。
// 射出の位置: マップの中心から出撃地点の方向へ伸ばした先のマップ端（端から CATAPULT_EDGE_MARGIN 内側）。
// 円形のマップ（市街地）: 射出の位置は外周上の完全ランダム（勝敗に関わるので simRandom）。マップの中心へ向けて弾き出す（バトル開始・再出撃で共通）。
// 射出の速さ: 「だいたい目標（出撃地点。円形なら中心）に着地する速さ」の CATAPULT_POWER 倍（docs/mech-params.md。CATAPULT_SPEED_MIN〜MAX に収める）。
// 着地したあとは、足で地面を削りながら一定の強さ（CATAPULT_SKID_DECEL）で減速して長く滑る（m.catapultSkid。操作すればそこで終わる）
const CATAPULT_HEIGHT = 30;            // 地面からの高さ（m）
const CATAPULT_EDGE_MARGIN = 4;        // マップ端から内側へ（m）
const CATAPULT_UP_SPEED = 4;           // 射出の上向きの速さ（m/秒）
const CATAPULT_SPEED_MIN = 60;         // 水平の速さの下限・上限（m/秒）
const CATAPULT_SPEED_MAX = 135;
const CATAPULT_SKID_END_SPEED = 2;     // 着地後の滑りがこの速さ（m/秒）を下回ったら、ふだんの抵抗に戻す
// 射出の前に、飛ぶ軌道と着地後に滑る道のり（止まるまで）を障害物が塞いでいないか確かめる。
// 塞がれていれば射出位置を引き直す（最大 CATAPULT_MAX_REROLLS 回。勝敗に関わるので simRandom）。
//   円形のマップ: 外周上の角度を引き直す。正方形のマップ: 出撃地点側の辺の上で位置をずらす
//   全部塞がれていたら、障害物までの距離が一番長い候補から射出する
const CATAPULT_MAX_REROLLS = 15;
const CATAPULT_AIM_SPREAD = 30;        // 円形のマップの引き直しで、目標を中心から横へずらす幅（m）
const CATAPULT_CLEAR_STEP = 1 / 60;    // 道のりを調べる刻み（秒）と、1回で進む距離の上限（m）
const CATAPULT_CLEAR_MOVE = 0.6;
const CATAPULT_ROOF_HEIGHT = 4;        // 地面からこれより高い所に着地する候補は避ける（m）
function catapultLaunch(m, targetX, targetZ) {
  const edge = ARENA_HALF - CATAPULT_EDGE_MARGIN;
  let best = null, tries = 0;
  for (let attempt = 0; attempt <= CATAPULT_MAX_REROLLS; attempt++) {
    tries++;
    let sx, sz, tx = targetX, tz = targetZ;
    const points = (BATTLE_AREAS[currentAreaKey] || {}).launchPoints;
    if (points) {
      // 決まった射出位置から選ぶ（高いビルに囲まれたエリア。道路の端から道路に沿って）
      [sx, sz, tx, tz] = points[Math.floor(simRandom() * points.length) % points.length];
    } else if (ARENA_CIRCLE) {
      // 外周上のランダムな点から、中心を目標にする
      const ang = simRandom() * Math.PI * 2;
      sx = Math.cos(ang) * edge; sz = Math.sin(ang) * edge;
      tx = 0; tz = 0;
      if (attempt > 0) {
        // 引き直し: 目標も中心から横へ少しずらす（建物の間を抜けられる角度を増やす）
        const off = (simRandom() * 2 - 1) * CATAPULT_AIM_SPREAD;
        tx = -Math.sin(ang) * off; tz = Math.cos(ang) * off;
      }
    } else {
      // 中心から出撃地点への向き（出撃地点が中心なら +Z 側の端から）をマップの端まで伸ばす
      let dx = targetX, dz = targetZ;
      if (Math.hypot(dx, dz) < 1e-3) { dx = 0; dz = 1; }
      const scale = edge / Math.max(Math.abs(dx), Math.abs(dz));
      sx = dx * scale; sz = dz * scale;
      if (attempt > 0) {
        // 引き直し: 同じ辺の上で、出撃地点への向きと垂直にずらす（辺の半分の範囲）
        const along = (simRandom() * 2 - 1) * edge * 0.5;
        if (Math.abs(sx) >= Math.abs(sz)) sz = THREE.MathUtils.clamp(sz + along, -edge, edge);
        else sx = THREE.MathUtils.clamp(sx + along, -edge, edge);
      }
    }
    const plan = planCatapultLaunch(sx, sz, tx, tz);
    plan.clearDist = getCatapultClearDistance(plan);
    plan.attempt = attempt;
    if (!best || !plan.blocked || plan.clearDist > best.clearDist) best = plan;
    if (!plan.blocked) break;
  }
  m.catapultAttempts = tries;              // テスト・調査用（候補をいくつ試したか）
  m.catapultChosen = best.attempt + 1;     // 何番目の候補から射出したか
  return applyCatapultLaunch(m, best);
}
// 射出位置 (sx, sz) の上空から、(targetX, targetZ) へ向けて弾き出す
function catapultLaunchFrom(m, sx, sz, targetX, targetZ) {
  return applyCatapultLaunch(m, planCatapultLaunch(sx, sz, targetX, targetZ));
}
// 射出の位置・向き・速さを決める（まだ機体には入れない）
function planCatapultLaunch(sx, sz, targetX, targetZ) {
  const groundY = getGroundHeightAt(sx, sz);
  // 出撃地点へ向かう水平方向
  let hx = targetX - sx, hz = targetZ - sz;
  const dist = Math.hypot(hx, hz);
  if (dist < 1e-3) { hx = -sx; hz = -sz; }
  const hl = Math.hypot(hx, hz) || 1;
  hx /= hl; hz /= hl;
  // 着地までの時間（上向き CATAPULT_UP_SPEED・機体の重力 MECH_GRAVITY で高さ CATAPULT_HEIGHT を落ちる）と、そのあいだに dist だけ進む速さ（空中の抵抗 AIR_DRAG）
  const g = MECH_PARAMS.MECH_GRAVITY;
  const t = (CATAPULT_UP_SPEED + Math.sqrt(CATAPULT_UP_SPEED * CATAPULT_UP_SPEED + 2 * g * CATAPULT_HEIGHT)) / g;
  const want = dist * MECH_PARAMS.AIR_DRAG / Math.max(1e-3, 1 - Math.exp(-MECH_PARAMS.AIR_DRAG * t));
  const speed = THREE.MathUtils.clamp(want * MECH_PARAMS.CATAPULT_POWER, CATAPULT_SPEED_MIN, CATAPULT_SPEED_MAX);
  return { sx, sz, y: groundY + CATAPULT_HEIGHT, hx, hz, speed };
}
// 飛んで、着地して、滑って止まるまでの道のりのうち、障害物に止められずに進める水平距離。途中で止められるなら plan.blocked = true
// 本番と同じ当たり判定（resolvePlayerSubstepCollision）に、仮の機体を通して確かめる
const catapultProbe = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), isGrounded: false, dropLocked: true, landingImpactVy: 0, state: 'IDLE' };
function getCatapultClearDistance(plan) {
  const P = MECH_PARAMS, c = catapultProbe;
  c.pos.set(plan.sx, plan.y, plan.sz);
  c.vel.set(plan.hx * plan.speed, CATAPULT_UP_SPEED, plan.hz * plan.speed);
  c.isGrounded = false; c.dropLocked = true; c.state = 'IDLE';   // dropLocked: 衝突ダメージの判定をさせない
  plan.blocked = false;
  let travelled = 0;
  for (let i = 0; i < 2000; i++) {
    const v = Math.hypot(c.vel.x, c.vel.z);
    if (v < CATAPULT_SKID_END_SPEED) break;
    const dt = Math.min(CATAPULT_CLEAR_STEP, CATAPULT_CLEAR_MOVE / v);
    const k = c.isGrounded ? Math.max(0, 1 - P.CATAPULT_SKID_DECEL * tuning.groundDragFactor * dt / v) : Math.exp(-P.AIR_DRAG * dt);
    c.vel.x *= k; c.vel.z *= k;
    if (!c.isGrounded) c.vel.y -= P.MECH_GRAVITY * dt;
    const px = c.pos.x, py = c.pos.y, pz = c.pos.z, want = v * k;
    c.pos.x += c.vel.x * dt; c.pos.y += c.vel.y * dt; c.pos.z += c.vel.z * dt;
    resolvePlayerSubstepCollision(px, py, pz, dt, c);
    travelled += Math.hypot(c.pos.x - px, c.pos.z - pz);
    // 壁や段差で勢いを失った／高い所（屋上など）に乗ってしまった
    if (Math.hypot(c.vel.x, c.vel.z) < want * 0.9 - 0.01 || (c.isGrounded && c.pos.y > getGroundHeightAt(c.pos.x, c.pos.z) + CATAPULT_ROOF_HEIGHT)) { plan.blocked = true; break; }
  }
  return travelled;
}
function applyCatapultLaunch(m, plan) {
  const { sx, sz, hx, hz, speed } = plan;
  m.pos.set(sx, plan.y, sz);
  m.vel.set(hx * speed, CATAPULT_UP_SPEED, hz * speed);
  m.yaw = Math.atan2(-hx, -hz);   // 前方 = (-sin yaw, 0, -cos yaw)
  m.isGrounded = false;
  m.dropLocked = true;
  m.catapultSkid = true;          // 着地したら長く滑る（getMechDragRate。操作・停止で終わる）
  // 噴射炎の「ドンッ」とソニックブーム（見た目だけ）: 射出の瞬間に最大の強さで
  if (!m.thrusterKickDir) m.thrusterKickDir = new THREE.Vector3();
  m.thrusterKickDir.set(hx, CATAPULT_UP_SPEED / speed, hz).normalize();
  m.thrusterKick = THRUSTER_KICK_MAX;
  m.thrusterFlash = THRUSTER_KICK_MAX;
  m.thrusterKickSerial = (m.thrusterKickSerial || 0) + 1;
  m.thrusterKickType = 'CATAPULT';
}

// 撃破〜リスポーンの管理（復帰処理）
// 撃破されてから再出撃するまでのあいだも、武器交換はできる（次の出撃に向けて持ち替えられる）
function updatePlayerRespawn(dt, m = mech) {
  if (m.isDestroyed) {
    m.respawnTimer -= dt;
    if (m.respawnTimer <= 0 && !(m.wreckTimer > 0) && gameModeState.screen === 'PLAYING') {
      const areaCfg = BATTLE_AREAS[currentAreaKey] || BATTLE_AREAS.TEST_ARENA;
      // 再出撃はカタパルト射出（マップ端の上空から出撃地点へ弾き出される、catapultLaunch）。高度 DROP_CONTROL_HEIGHT 以下で操作できるようになる
      m.isDestroyed = false;
      m.hp = m.maxHp;
      resetMechDefense(m);
      if (m.isLocal) { startHudBoot(); netLogEv('W', 'S'); }   // HUD は順番に立ち上がる（15h-hud-boot.js）
      m.boostGauge = 100;
      m.overheated = false;
      m.state = 'IDLE';
      m.boostSource = 'NONE';
      m.lastSlideSign = 0;
      m.lastSlideTime = 0;
      m.airBrakeActive = false;
      m.airBrakeTimer = 0;
      m.airBrakeRamp = 0;
      m.stableBurst.phase = 'NONE';   // 安定射撃モードも解除（アンカーは引き込んだ状態から）
      exitCoverState(m);                 // カバー状態も解除
      m.coverPose = 0;
      m.coverPopTimer = 0;
      m.legYaw = null;
      m.stableBurst.timer = 0;
      m.stableBurst.still = 0;
      m.stableAnchor = 0;
      m.retroHoldTick = -1e9;
      catapultLaunch(m, areaCfg.spawnX, areaCfg.spawnZ);
      m.commands.length = 0;
      const rig = getMechRig(m);
      if (rig) rig.root.visible = true;
      if (m.isLocal) showActionFeedback(tx('fb.redeploy_done'), bmCss('emerald-400'));
    }
  }
}

// 長押し・スワイプ確定などの入力判定
function updateLongTapInput(now) {
  if (fingerTune.active) { updateFingerTune(now); return; }   // 指の癖の調整中（16e-finger-tune.js）
  if (input.active && isDownCamActive()) { input.orbit = true; input.longTapPreview = null; return; }      // 撃破中の指は、カメラを回すだけ（15c-respawn-view.js）
  if (input.active && input.orbit) resumeInputAfterDown(now);
  if (gameModeState.screen === 'PLAYING' && input.active && input.mode === 'PENDING' && !input.longTapFired) {
    const drift = Math.hypot(input.lastX - input.startX, input.lastY - input.startY);
    const elapsedMs = now - input.startTime;
    if (drift < LONG_TAP_MAX_DRIFT && input.totalTravel <= LONG_TAP_MAX_TRAVEL) {
      if (elapsedMs >= LONG_TAP_DURATION && !fireLesson.active) {   // 射撃の練習では長押し（安定射撃モード）を使わない
        input.longTapFired = true;
        input.mode = 'LONG_TAP';
        const res = handleLongPressDestination(input.startX, input.startY);
        if (res && res.type) {
          const pt = toCanvasLocal(input.startX, input.startY);
          longTapPulse = { x: pt.x, y: pt.y, type: res.type, life: 0.36, maxLife: 0.36 };
        }
        input.longTapPreview = null;
      }
    } else if ((now - input.lastMoveTime) > activeFingerParams.stopMs) {
      commitSwipeMode(now);
    }
  } else if (input.active && input.mode === 'SWIPE') {
    updateSwipeLock(now);
  } else if (gameModeState.screen === 'PLAYING' && input.active && input.mode === 'LONG_TAP' && !mech.isDestroyed) {
    // 長押しが成立したあとは、指がずれても離すまで続いている扱い。
    // （以前は約14px ずれると切れて、慣性が強く止まるまで長いときに安定射撃モードへ入れなかった）
    triggerRetroThrust(input.lastX, input.lastY, false);
  }
}

// 逆噴射ブレーキ（地上・空中）のタイマーと出力ランプ
function updateAirBrake(dt, m = mech) {
  if (m.airBrakeParticleTimer > 0) {
    m.airBrakeParticleTimer = Math.max(0, m.airBrakeParticleTimer - dt);
  }
  if (m.airBrakeTimer > 0) {
    m.airBrakeTimer = Math.max(0, m.airBrakeTimer - dt);
    if (m.airBrakeTimer <= 0) {
      m.airBrakeActive = false;
      m.airBrakeTimer = 0;
    }
  }

  const targetRetroRamp = (m.airBrakeActive && m.airBrakeTimer > 0) ? 1.0 : 0.0;
  const retroRampRate = targetRetroRamp > m.airBrakeRamp ? 6.5 : 8.5;
  m.airBrakeRamp += (targetRetroRamp - m.airBrakeRamp) * (1.0 - Math.exp(-retroRampRate * dt));
  if (Math.abs(m.airBrakeRamp - targetRetroRamp) < 0.002) {
    m.airBrakeRamp = targetRetroRamp;
  }
}

// ブーストゲージの回復とオーバーヒート復帰
function updateBoostGauge(dt, m = mech) {
  if (m.overheated) {
    const ohRecov = m.isGrounded ? MECH_PARAMS.OVERHEAT_RECOVER_GROUND : MECH_PARAMS.OVERHEAT_RECOVER_AIR;
    m.boostGauge = Math.min(100, m.boostGauge + ohRecov * dt);
    if (m.boostGauge >= 100) {
      m.boostGauge = 100;
      m.overheated = false;
      if (m.isLocal) showActionFeedback(tx('fb.boost_recovered'), bmCss('emerald-400'));
    }
  } else {
    const isThrusting = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'MELEE' || m.airBrakeActive;
    if (!isThrusting) {
      const regen = m.isGrounded ? MECH_PARAMS.BOOST_REGEN_GROUND : MECH_PARAMS.BOOST_REGEN_AIR;
      m.boostGauge = Math.min(100, m.boostGauge + regen * dt);
    }
  }
}

// ---- 安定射撃モード（Stable Burst Mode）---------------------------------------------------
// 地上で慣性がほぼ無くなったあとも長押し（逆噴射）を続けると、踵から地面にアンカーを打ち込んで踏ん張る。
//   入る条件: 接地・長押しが続いている・水平速度 STABLE_BURST_ENTER_SPEED 未満が STABLE_BURST_SETTLE_TIME 続いた
//             （ブースト・スライド・ジャンプ・近接攻撃の最中や、再出撃の降下中は入らない）
//   打ち込み（DEPLOYING, STABLE_BURST_DEPLOY_TIME 秒）→ 固定（ANCHORED）
//   長押しが成立した瞬間から: 正面シールドが開く（m.guardHold。滑っていてもよい。宙では開かず、着地した瞬間から）。モードに入る前に指を離せば閉じる
//   打ち込み中から: 逆噴射は止まる（ブーストゲージが回復する）・地面の抵抗が非常に大きくなる・
//                   衝撃力が BRACED_IMPACT_THRESHOLD 未満の被弾・爆風は無効（押されも浮きもせず、その場から全くズレない）。
//                   榴弾などそれ以上の強い衝撃はそのまま受け、アンカーは外れる（resolveBracedImpact）。自分の射撃の反動は受けない
//   打ち込み中から: 上半身（視点）は、下半身の正面から上下左右 STABLE_BURST_TURN_LIMIT 度までしか回らない（clampStableAim）。
//                   その外の相手はロックオンも射撃もできない（isInStableArc）
//   固定（ANCHORED）のあいだ: サブターゲットへの射撃（警戒射撃）、照準時間（照準の目盛りが全部点くまで）が半分（減る速さ ×STABLE_BURST_AIM_SPEED_MUL）、
//                             弾のばらつき ×STABLE_BURST_SPREAD_MUL
//   続く: 一度入れば、指を離しても続く（入るときだけ長押しが要る）
//   抜ける: タップやフリック（execTap / execFlick）・浮いた（爆風でアンカーごと吹き飛んだ）・撃破・再出撃・試合開始
// 調整する数値（STABLE_BURST_* と BRACED_IMPACT_THRESHOLD）は docs/mech-params.md（MECH_PARAMS.〜）にある。
const STABLE_BURST_HOLD_GRACE = 0.12;        // 秒（長押しコマンドは描画フレームごとに来るので、フレームが遅れても途切れないよう少し待つ）
// 踏ん張り（安定射撃モード）で無効にする衝撃力の上限 MECH_PARAMS.BRACED_IMPACT_THRESHOLD。これ以上（榴弾の爆風など）は受ける。
// 目安: 敵の弾 6.5、ドローンの機銃 0.5、近接・重ライフル弾 60（杭 90）、残骸の爆発 約 1〜12、敵の榴弾の爆風 約 27〜48
const STABLE_ANCHOR_RETRACT_RATE = 5.0; // アンカーの引き抜き（見た目。/秒）

function isStableBurstEngaged(m) { return m.stableBurst.phase !== 'NONE'; }

// 踏ん張っている機体が衝撃を受けたときの扱い。受ける衝撃力を返す（弱い衝撃は 0 = 無効）。
// 強い衝撃はそのまま受け、安定射撃モードのアンカーは外れる（カバーは押し出されて接触が切れれば解ける）
function resolveBracedImpact(m, impactForce) {
  if (!(impactForce > 0) || !isBracedStance(m) || !m.isGrounded) return impactForce;
  if (impactForce < MECH_PARAMS.BRACED_IMPACT_THRESHOLD) return 0;
  exitStableBurstMode(m, 'TORN');
  return impactForce;
}
function isStableBurstAnchored(m) { return m.stableBurst.phase === 'ANCHORED'; }

// ---- カバー状態（Cover）---------------------------------------------------------------
// 腰高の遮蔽物（isWaistHigh）に接触しているあいだ、その機体はカバー状態になる。
//   入る条件: 接地・接触（遮蔽物の外周から COVER_CONTACT_MARGIN 以内）・ブースト／スライド／ジャンプ／近接攻撃の最中でない
//             （ダッシュで遮蔽物にぶつかって止まると、そのままカバーに入る）
//   抜ける : 接触が COVER_LOST_GRACE 秒途切れた・浮いた・撃破・再出撃の降下中・動き出す操作（タップ・フリック）
//   カバー中は、その遮蔽物越しに撃てる（自分の弾と射線判定は、接触している遮蔽物を無視する）。
//   あわせて、サブターゲットへの射撃（警戒射撃。13-combat-update.js の updateAlertFire）ができる。利点はこの2つだけ:
//   照準時間は長く（COVER_AIM_TIME_MUL）、集弾は悪くなる（COVER_SPREAD_MUL）。踏ん張りは無く、被弾すれば押される（自分の射撃の反動でだけは、カバーが解けないよう動かない）。
//   カバー中に長押しを続ければ安定射撃モードにも入れ、そのあいだは両方のルールが効く
//   見た目: 姿勢が低くなり、射撃の瞬間だけ通常の姿勢に戻る（05-mech-rig.js の applyCoverPose。今までの機体だけ。新フレームは 05f の updateFrameCover）。
//           踵のアンカーを打ち込み、下半身の向きを固定して上半身だけで照準する（安定射撃モードと同じ）
//   調整する数値（COVER_*）は docs/mech-params.md（MECH_PARAMS.〜）にある。
function isCoverActive(m) { return Boolean(m.cover && m.cover.active); }
// サブターゲットを撃てる構え（警戒射撃）: 安定射撃モードの固定中と、カバー中
function canAlertFire(m) { return isStableBurstAnchored(m) || isCoverActive(m); }
// 踏ん張っている構え（押されにくい・地面の抵抗が大きい）: 安定射撃モードだけ（打ち込み中から）
function isBracedStance(m) { return isStableBurstEngaged(m); }
// 安定射撃モード: 上半身は下半身の正面から上下左右 STABLE_BURST_TURN_LIMIT 度まで。視点も溜まっている回転も、そこで止める
function getStableTurnLimit() { return THREE.MathUtils.degToRad(MECH_PARAMS.STABLE_BURST_TURN_LIMIT); }
function clampStableAim(m) {
  // 対人VS の相手機は、相手の端末が止めた向きが届く
  if (!isStableBurstEngaged(m) || !Number.isFinite(m.stableBurst.baseYaw) || m.netMirror || (m.ownerUnit && m.ownerUnit.netControlled)) return;
  const lim = getStableTurnLimit(), base = m.stableBurst.baseYaw, aim = m.aim, cl = (v) => THREE.MathUtils.clamp(v, -lim, lim);
  const y = wrapAngle(m.yaw - base), pendingYaw = cl(y + aim.pendingYaw) - cl(y), pendingPitch = cl(m.pitch + aim.pendingPitch) - cl(m.pitch);
  if (m.isLocal) {      // 止めた分は、フリックだったときに視点を戻す量（undoSwipeAim）から引く
    input.aimYaw -= y + aim.pendingYaw - cl(y) - pendingYaw;
    input.aimPitch -= m.pitch + aim.pendingPitch - cl(m.pitch) - pendingPitch;
  }
  m.yaw += cl(y) - y; m.pitch = cl(m.pitch);
  aim.pendingYaw = pendingYaw; aim.pendingPitch = pendingPitch;
}
// 相手が、安定射撃モードの上半身を向けられる範囲にいるか（安定射撃モードでなければ常に true）
function isInStableArc(m, e, slack = 0) {
  if (!isStableBurstEngaged(m) || !Number.isFinite(m.stableBurst.baseYaw)) return true;
  const c = getEnemyCoreCenter(e), dx = c.x - m.pos.x, dz = c.z - m.pos.z, lim = getStableTurnLimit() + slack;
  return Math.abs(wrapAngle(Math.atan2(-dx, -dz) - m.stableBurst.baseYaw)) <= lim && Math.abs(Math.atan2(c.y - m.pos.y - MESSIAH_CORE_Y, Math.hypot(dx, dz))) <= lim;
}
// カバー中に自分の弾が無視する遮蔽物（なければ null）
//   角撃ち（11m-corner-cover.js）では無視しない。弾は角の外から出る
function getCoverIgnoreObstacle(m) { return isCoverActive(m) && !m.cover.corner ? m.cover.obs : null; }
// 構えによる照準合わせの速さ・弾のばらつきの倍率。カバー中は不利（時間 ×COVER_AIM_TIME_MUL・ばらつき ×COVER_SPREAD_MUL）。両方のときは掛け合わせる
function getStableBurstAimSpeedMul(m) { return (isStableBurstAnchored(m) ? MECH_PARAMS.STABLE_BURST_AIM_SPEED_MUL : 1.0) / (isCoverActive(m) ? MECH_PARAMS.COVER_AIM_TIME_MUL : 1.0); }
function getStableBurstSpreadMul(m) { return (isStableBurstAnchored(m) ? MECH_PARAMS.STABLE_BURST_SPREAD_MUL : 1.0) * (isCoverActive(m) ? MECH_PARAMS.COVER_SPREAD_MUL : 1.0); }

// 接触している腰高の遮蔽物（いちばん近いもの。なければ null）
function findTouchingCoverObstacle(m) {
  let best = null;
  let bestD = MECH_RADIUS + MECH_PARAMS.COVER_CONTACT_MARGIN;
  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (!o.isWaistHigh) continue;
    if (m.pos.y >= o.topY - 0.1 || m.pos.y < o.baseY - 1.0) continue;   // 上に乗っている・高さが違う
    const dx = Math.max(Math.abs(m.pos.x - o.x) - o.halfW, 0);
    const dz = Math.max(Math.abs(m.pos.z - o.z) - o.halfD, 0);
    const d = Math.hypot(dx, dz);
    if (d <= bestD) { bestD = d; best = o; }
  }
  return best;
}

function updateCoverState(dt, m = mech) {
  const c = m.cover;
  const busy = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.state === 'MELEE';
  const can = m.isGrounded && !m.isDestroyed && !m.dropLocked && !busy && !m.blow;
  const low = can ? findTouchingCoverObstacle(m) : null, corner = can && !low ? findCornerCover(m) : null, touching = low || (corner && corner.obs);
  if (touching) {
    if (!c.active) {
      // カバーに入った瞬間: 踵のアンカーを打ち込み、下半身の向きを固定する（上半身だけで照準する）
      c.baseYaw = m.yaw;
      if (!isStableBurstEngaged(m)) {
        for (const h of getStableBurstHeelPoints(m)) spawnParticles(h, new THREE.Vector3(0, 1.2, 0), bmHex('amber-400'), 4, 2.2);
        if (m.isLocal) triggerHaptic(14);
      }
      if (m.isLocal) showActionFeedback(corner ? tx('fb.corner_in') : tx('fb.cover_in'), bmCss('emerald-400'));
    }
    c.active = true;
    c.obs = touching;
    c.corner = corner;
    c.lostTimer = 0;
  } else if (c.active) {
    c.lostTimer += dt;
    if (!can || c.lostTimer >= MECH_PARAMS.COVER_LOST_GRACE) {
      c.active = false;
      c.obs = c.corner = null;
      c.lostTimer = 0;
    }
  }
  // 見た目: カバー中は低い姿勢。射撃の瞬間（coverPopTimer）だけ通常の姿勢に戻る
  if (m.coverPopTimer > 0) m.coverPopTimer = Math.max(0, m.coverPopTimer - dt);
  const poseTarget = (c.active && m.coverPopTimer <= 0) ? 1 : 0;
  const rate = poseTarget > m.coverPose ? 7.0 : 26.0;   // 立ち上がるのは素早く、しゃがむのはゆっくり
  m.coverPose += (poseTarget - m.coverPose) * (1.0 - Math.exp(-rate * dt));
  if (Math.abs(m.coverPose - poseTarget) < 0.002) m.coverPose = poseTarget;
}

// 参加側の相手機: 届いた状態のまま、打ち込みの時間・アンカーの伸び・カバーの姿勢だけ進める（updateStableBurstMode・updateCoverState の見た目の部分と同じ）
function updateMirroredStanceState(dt, m) {
  const t = m.stableBurst;
  if (t.phase !== 'NONE') t.timer += dt;
  if (t.phase === 'DEPLOYING') m.stableAnchor = Math.min(1, t.timer / MECH_PARAMS.STABLE_BURST_DEPLOY_TIME);
  else if (t.phase === 'ANCHORED') m.stableAnchor = 1;
  else if (isCoverActive(m)) m.stableAnchor = Math.min(1, m.stableAnchor + dt / MECH_PARAMS.STABLE_BURST_DEPLOY_TIME);
  else m.stableAnchor = Math.max(0, m.stableAnchor - STABLE_ANCHOR_RETRACT_RATE * dt);
  if (m.coverPopTimer > 0) m.coverPopTimer = Math.max(0, m.coverPopTimer - dt);
  const poseTarget = (isCoverActive(m) && m.coverPopTimer <= 0) ? 1 : 0;
  const rate = poseTarget > m.coverPose ? 7.0 : 26.0;
  m.coverPose += (poseTarget - m.coverPose) * (1.0 - Math.exp(-rate * dt));
  if (Math.abs(m.coverPose - poseTarget) < 0.002) m.coverPose = poseTarget;
}

function exitCoverState(m) {
  m.cover.active = false;
  m.cover.obs = m.cover.corner = null;
  m.cover.lostTimer = 0;
  m.vault = null;
  m.coverSnap = null;
  m.cornerDash = null;
  m.coverEdge = null;
}

// 踵（アンカー）の位置（ワールド座標）。打ち込みの火花の位置に使う
function getStableBurstHeelPoints(m) {
  const pts = [];
  const c = Math.cos(m.yaw);
  const sn = Math.sin(m.yaw);
  for (const side of [-1, 1]) {
    const lx = side * 0.33 * MESSIAH_SIZE;
    const lz = 0.16 * MESSIAH_SIZE;
    pts.push(new THREE.Vector3(m.pos.x + lx * c + lz * sn, m.pos.y + 0.03, m.pos.z - lx * sn + lz * c));
  }
  return pts;
}

function enterStableBurstMode(m) {
  m.stableBurst.phase = 'DEPLOYING';
  m.stableBurst.baseYaw = m.yaw;   // 下半身の向き（安定射撃モード中は固定。上半身はここから STABLE_BURST_TURN_LIMIT 度まで）
  m.stableBurst.timer = 0;
  m.airBrakeActive = false;
  m.airBrakeTimer = 0;
  const heels = getStableBurstHeelPoints(m);
  for (const h of heels) spawnParticles(h, new THREE.Vector3(0, 1.2, 0), bmHex('amber-400'), 5, 2.4);
  if (m.isLocal) {
    triggerHaptic(18);
    kickSpringCamera(0, -0.7, 0);
  }
}

// reason: 'RELEASE'（指を離した・動き出した）/ 'TORN'（爆風でアンカーごと吹き飛ばされた）
function exitStableBurstMode(m, reason = 'RELEASE') {
  if (m.guardHold) { m.guardHold = false; m.retroHoldTick = -1e9; }      // 動き出したら、モードに入る前の盾もすぐ閉じる
  if (m.stableBurst.phase === 'NONE') return;
  const wasAnchored = m.stableBurst.phase === 'ANCHORED';
  m.stableBurst.phase = 'NONE';
  m.stableBurst.timer = 0;
  m.stableBurst.still = 0;
  if (m.isLocal && reason === 'TORN') showActionFeedback(tx('fb.stable_torn'), bmCss('red-400'));
  else if (m.isLocal && wasAnchored && !m.isDestroyed) showActionFeedback(tx('fb.stable_release'), bmCss('slate-300'));
}

function updateStableBurstMode(dt, m = mech) {
  const t = m.stableBurst;
  const holding = (simTick - m.retroHoldTick) * SIM_DT <= STABLE_BURST_HOLD_GRACE;
  const busy = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.state === 'MELEE';
  // 固定を続けられる状態（指を離していても続く。抜けるのはタップ・フリックなど）
  const canStay = m.isGrounded && !m.isDestroyed && !m.dropLocked && !busy && !m.blow;
  const horiz = Math.hypot(m.vel.x, m.vel.z);

  // 長押しの盾は、地上なら確定したその刻みから開く。安定射撃モードになれない宙では開かず、押したままなら着地した刻みから（開いたあと、段差で一瞬浮いただけなら閉じない）。AI のライバル機の逆噴射は一瞬なので、盾は開かない
  m.guardHold = holding && !m.isDestroyed && !m.dropLocked && !m.blow && !m.vault && !m.coverSnap && !m.cornerDash && m.state !== 'MELEE' && (m.isGrounded || (m.guardHold && m.state !== 'JUMP' && m.pos.y - getGroundHeightAt(m.pos.x, m.pos.z) < 0.6)) && !(m.ownerUnit && !m.ownerUnit.netControlled);
  if (t.phase === 'NONE') {
    // 入るときだけ、長押しが続いていることが要る
    if (holding && canStay && horiz < MECH_PARAMS.STABLE_BURST_ENTER_SPEED) {
      t.still += dt;
      if (t.still >= MECH_PARAMS.STABLE_BURST_SETTLE_TIME) enterStableBurstMode(m);
    } else {
      t.still = 0;
    }
  } else if (!canStay) {
    exitStableBurstMode(m);
  } else {
    t.timer += dt;
    if (t.phase === 'DEPLOYING' && t.timer >= MECH_PARAMS.STABLE_BURST_DEPLOY_TIME) {
      t.phase = 'ANCHORED';
      if (m.isLocal) showActionFeedback(tx('fb.stable_mode'), bmCss('amber-400'));
    }
  }

  // アンカーの伸び（見た目）: 打ち込み中は時間どおりに伸び、抜けると素早く引き込む。
  // カバー中も踵のアンカーを打ち込む（打ち込みと同じ速さで伸びる）
  if (t.phase === 'DEPLOYING') m.stableAnchor = Math.min(1, t.timer / MECH_PARAMS.STABLE_BURST_DEPLOY_TIME);
  else if (t.phase === 'ANCHORED') m.stableAnchor = 1;
  else if (isCoverActive(m)) m.stableAnchor = Math.min(1, m.stableAnchor + dt / MECH_PARAMS.STABLE_BURST_DEPLOY_TIME);
  else m.stableAnchor = Math.max(0, m.stableAnchor - STABLE_ANCHOR_RETRACT_RATE * dt);
}

// ブースト・スライドなどの状態の継続時間
function updateActionStateTimer(dt, m = mech) {
  // 念のため: 接地しているのにジャンプ状態が残っていたら終える（着地の経路の取りこぼし対策）
  if (m.state === 'JUMP' && m.isGrounded && m.vel.y <= 0 && !(m.stateTimer > 0.45)) endJumpOnLanding(m);
  if (m.stateTimer > 0) {
    m.stateTimer = Math.max(0, m.stateTimer - dt);
    if (m.stateTimer <= 0 && (m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'BRAKE' || m.state === 'MELEE')) {
      m.state = 'IDLE';
      m.boostSource = 'NONE';
    }
  }
}

// 逆噴射ブレーキの効き（水平速度の減衰率 /秒。地上・空中共通。通常の抵抗に上乗せされる）

// 水平速度の抵抗（/秒）
function getMechDragRate(m) {
  const isAirDash = !m.isGrounded && (m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.state === 'MELEE');
  const P = MECH_PARAMS;
  let dragRate = P.GROUND_DRAG * tuning.groundDragFactor;
  if (!m.isGrounded) {
    dragRate = isAirDash ? P.AIR_DASH_DRAG : P.AIR_DRAG;
  } else if (m.state === 'SLIDE') {
    dragRate = P.SLIDE_DRAG * tuning.groundDragFactor;
  } else if (m.state === 'BOOST' || m.state === 'MELEE') {
    dragRate = P.BOOST_DRAG * tuning.groundDragFactor;
  } else if (m.state === 'BRAKE') {
    dragRate = P.BRAKE_DRAG * tuning.groundDragFactor;

  }

  // カタパルト射出のあとの着地: 摩擦で一定の強さで減速する（抵抗は速さに比例して効くので、速さで割る）
  if (m.catapultSkid && m.isGrounded) dragRate = P.CATAPULT_SKID_DECEL * tuning.groundDragFactor / Math.max(1, Math.hypot(m.vel.x, m.vel.z));

  // 吹き飛んでいるあいだ（11j-knockdown.js）: 空中では落ちない。落ちたら一定の強さで滑って止まる
  if (m.blow) dragRate = m.isGrounded ? (m.blow.slide ? P.FATAL_SLIDE_DECEL : m.blow.dead ? P.FATAL_ROLL_DECEL : P.KNOCKDOWN_SLIDE_DECEL) / Math.max(0.5, Math.hypot(m.vel.x, m.vel.z)) : 0;
  // 安定射撃モード: アンカーで地面に踏ん張る
  if (m.isGrounded && isBracedStance(m)) dragRate = MECH_PARAMS.STABLE_BURST_GROUND_DRAG;
  // 撃破後の残骸は抵抗を小さくし、とどめの攻撃で受けた勢いを爆発まで保つ
  // （崩れ落ちて床を擦っているあいだは、地面との摩擦で一定の強さで減速する）
  if (m.isDestroyed && !m.blow) dragRate = m.isGrounded ? P.FATAL_KNEEL_DECEL / Math.max(0.5, Math.hypot(m.vel.x, m.vel.z)) : WRECK_AIR_DRAG;
  return dragRate;
}

// 自機の速度・抵抗・サブステップ移動・衝突解決・地面摩擦
// 撃破後の残骸（爆発まで）も、重力・抵抗・衝突だけは働く（空中で撃破されれば落ちる）
function integratePlayerMotion(dt, m = mech) {
  if (isMeleeHitStopped(m)) return;      // 近接攻撃のヒットストップ（11h-melee.js）
  if (!m.isDestroyed || m.wreckTimer > 0) {
    const P = MECH_PARAMS;
    const dragRate = getMechDragRate(m);
    const estDisp = Math.hypot(m.vel.x * dt, m.vel.y * dt, m.vel.z * dt);
    const subSteps = Math.min(10, Math.max(1, Math.ceil(estDisp / 0.38)));
    const subDt = dt / subSteps;
    const subDrag = Math.exp(-dragRate * subDt);
    const smoothRetro = m.airBrakeRamp * m.airBrakeRamp * (3 - 2 * m.airBrakeRamp);
    const retroFactor = smoothRetro > 0.001
      ? smoothRetro * getBoostThrustMultiplier(m)
      : 0;

    for (let step = 0; step < subSteps; step++) {
      m.vel.x *= subDrag;
      m.vel.z *= subDrag;
      if (retroFactor > 0) {
        const horizRetro = Math.exp(-P.RETRO_BRAKE_RATE * retroFactor * subDt);
        m.vel.x *= horizRetro;
        m.vel.z *= horizRetro;
      }
      if (!m.isGrounded) {
        m.vel.y -= P.MECH_GRAVITY * subDt;
      }

      const prevX = m.pos.x;
      const prevY = m.pos.y;
      const prevZ = m.pos.z;

      m.pos.x += m.vel.x * subDt;
      m.pos.z += m.vel.z * subDt;
      m.pos.y += m.vel.y * subDt;

      resolvePlayerSubstepCollision(prevX, prevY, prevZ, subDt, m);
    }

    let playerFrictionStateBonus = 1.0;
    if (m.isDestroyed) playerFrictionStateBonus = WRECK_SLIDE_FRICTION_BONUS;      // 床を擦る残骸
    else if (m.state === 'BRAKE' || m.catapultSkid || m.blow) playerFrictionStateBonus = 1.85;
    else if (m.state === 'SLIDE') playerFrictionStateBonus = 1.38;
    else if (m.state === 'BOOST' || m.state === 'MELEE') playerFrictionStateBonus = 1.15;

    emitMechGroundFriction(
      m,
      m.pos,
      m.vel,
      m.yaw,
      m.isGrounded,
      tuning.groundDragFactor,
      playerFrictionStateBonus,
      m.landingImpactVy,
      dt
    );
    m.landingImpactVy = 0;
  } else {
    m.prevVelX = 0;
    m.prevVelZ = 0;
    m.landingImpactVy = 0;
  }
}

// 座標や速度が NaN/Infinity になったときの復旧
function recoverInvalidPlayerState(m = mech) {
  if (
    !Number.isFinite(m.pos.x) || !Number.isFinite(m.pos.y) || !Number.isFinite(m.pos.z) ||
    !Number.isFinite(m.vel.x) || !Number.isFinite(m.vel.y) || !Number.isFinite(m.vel.z) ||
    !Number.isFinite(m.yaw) || !Number.isFinite(m.pitch)
  ) {
    const areaCfg = BATTLE_AREAS[currentAreaKey] || BATTLE_AREAS.TEST_ARENA;
    m.pos.set(areaCfg.spawnX, getGroundHeightAt(areaCfg.spawnX, areaCfg.spawnZ), areaCfg.spawnZ);
    m.vel.set(0, 0, 0);
    m.yaw = 0;
    m.pitch = DEFAULT_FREE_PITCH;
    m.isGrounded = true;
    if (m.isLocal) springCam.initialized = false;
  }
}

// 射程リング・グロー・三角マーカーの更新と、平行光源の追従
function updateRangeVisuals(dt, elapsedSec) {
  rangeVisGroup.visible = rangeVisEnabled && !mech.isDestroyed;
  rangeVisGroup.position.set(mech.pos.x, mech.pos.y + RANGE_RING_MID_Y, mech.pos.z);
  if (rangeVisGroup.visible) {
    if (RANGE_GLOW_ENABLED) {
      // 緩やかなサイン波で半減したピーク透明度(0.50)とベース透明度(0.17)を往復させる
      const glowWave = 0.5 - 0.5 * Math.cos(elapsedSec * Math.PI * 1.4);
      const glowOpacity = THREE.MathUtils.lerp(RANGE_GLOW_BASE_OPACITY, RANGE_GLOW_PEAK_OPACITY, glowWave);
      if (leftOuterGlow && leftOuterGlow.mat) leftOuterGlow.mat.opacity = glowOpacity;
      if (leftInnerGlow && leftInnerGlow.mat) leftInnerGlow.mat.opacity = glowOpacity;
      if (rightOuterGlow && rightOuterGlow.mat) rightOuterGlow.mat.opacity = glowOpacity;
      if (rightInnerGlow && rightInnerGlow.mat) rightInnerGlow.mat.opacity = glowOpacity;
    } else {
      if (leftOuterGlow && leftOuterGlow.mesh) leftOuterGlow.mesh.visible = false;
      if (leftInnerGlow && leftInnerGlow.mesh) leftInnerGlow.mesh.visible = false;
      if (rightOuterGlow && rightOuterGlow.mesh) rightOuterGlow.mesh.visible = false;
      if (rightInnerGlow && rightInnerGlow.mesh) rightInnerGlow.mesh.visible = false;
    }

    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    camDir.y = 0;
    if (camDir.lengthSq() < 1e-6) {
      camDir.set(-Math.sin(mech.yaw), 0, -Math.cos(mech.yaw));
    } else {
      camDir.normalize();
    }
    const wL = WEAPONS[equippedArms.LEFT] || UNARMED_WEAPON;
    const wR = WEAPONS[equippedArms.RIGHT] || UNARMED_WEAPON;
    updateRangeGlowBand(leftOuterGlow, wL.maxRange, wL.color, true);
    updateRangeGlowBand(leftInnerGlow, wL.minRange, wL.color, wL.minRange > 0.5);
    updateRangeGlowBand(rightOuterGlow, wR.maxRange, wR.color, true);
    updateRangeGlowBand(rightInnerGlow, wR.minRange, wR.color, wR.minRange > 0.5);
    updateRangeTrianglePlacement(leftOuterTri, wL.maxRange, 'MAX', camDir);
    updateRangeTrianglePlacement(leftInnerTri, wL.minRange, 'MIN', camDir);
    updateRangeTrianglePlacement(rightOuterTri, wR.maxRange, 'MAX', camDir);
    updateRangeTrianglePlacement(rightInnerTri, wR.minRange, 'MIN', camDir);

    updateRangePulseRing(leftOuterPulse, wL.maxRange, wL.color, true, elapsedSec, 0.0);
    updateRangePulseRing(leftInnerPulse, wL.minRange, wL.color, wL.minRange > 0.5, elapsedSec, 0.35);
    updateRangePulseRing(rightOuterPulse, wR.maxRange, wR.color, true, elapsedSec, 0.18);
    updateRangePulseRing(rightInnerPulse, wR.minRange, wR.color, wR.minRange > 0.5, elapsedSec, 0.53);
  }
  updateRangeSwapPulses(dt);
  dirLight.position.set(mech.pos.x + 35, mech.pos.y + 68, mech.pos.z + 25);
  dirLight.target.position.copy(mech.pos);
  dirLight.target.updateMatrixWorld();
}

// 入力が無いときのピッチ自動復帰（自機のみ）
// 照準の回転そのもの（applySmoothSwipe）は simulateMech で機体ごとに行う
function updateAimAutoLevel(dt) {
  if (
    !lockSystem.lockedTarget &&
    !input.active &&
    Math.abs(swipeSmooth.pendingPitch) < 1e-4 &&
    Math.abs(swipeSmooth.pendingYaw) < 1e-4
  ) {
    autoLevelIdleTimer += dt;
    if (autoLevelIdleTimer > 1.2) {
      mech.pitch += (DEFAULT_FREE_PITCH - mech.pitch) * (1.0 - Math.exp(-2.6 * dt));
    }
  } else {
    autoLevelIdleTimer = 0;
  }
}

// 画面レイアウト（持ち手・縦横）に応じたカメラ設定の補間。ビューポートサイズを返す
function updateCameraLayout(dt) {
  const vpNow = getViewportSize();
  const targetLayout = getTargetHandedLayout(vpNow.w, vpNow.h);
  layoutState.isLandscape = targetLayout.isLandscape;
  layoutState.targetReticleFracX = targetLayout.reticleFracX;

  if (!springCam.initialized) {
    springCam.initialized = true;
    springCam.currentShoulder = targetLayout.shoulder;
    springCam.lookLateralFactor = targetLayout.lookLateralFactor;
    springCam.camDistScale = targetLayout.camDistScale;
    springCam.camHeightBase = targetLayout.camHeight;
    layoutState.currentReticleFracX = targetLayout.reticleFracX;
    applyCameraReticleViewOffset(vpNow.w, vpNow.h);
    springCam.prevMechPos.copy(mech.pos);
    springCam.localLag.set(0, 0, 0);
    springCam.vel.set(0, 0, 0);
    const initFrame = computeCameraFrame(mech.yaw, mech.pitch, springCam.currentShoulder);
    camera.position.copy(initFrame.baseCam);
    camera.lookAt(initFrame.freeLook);
    springCam.smoothedViewDir.copy(initFrame.freeLook).sub(initFrame.baseCam).normalize();
  } else {
    const layoutBlend = 1.0 - Math.exp(-7.5 * dt);
    springCam.currentShoulder += (getCornerCameraShoulder(targetLayout.shoulder) - springCam.currentShoulder) * layoutBlend;
    springCam.lookLateralFactor += (targetLayout.lookLateralFactor - springCam.lookLateralFactor) * layoutBlend;
    springCam.camDistScale += (targetLayout.camDistScale - springCam.camDistScale) * layoutBlend;
    springCam.camHeightBase += (targetLayout.camHeight - springCam.camHeightBase) * layoutBlend;
    layoutState.currentReticleFracX += (targetLayout.reticleFracX - layoutState.currentReticleFracX) * layoutBlend;
    if (Math.abs(layoutState.currentReticleFracX - targetLayout.reticleFracX) < 0.0002) {
      layoutState.currentReticleFracX = targetLayout.reticleFracX;
    }
  }
  return vpNow;
}

// 追従カメラ（ばね・遮蔽・ロックオン視点・FOV）の更新
function updateChaseCamera(dt) {
  const localVx = mech.vel.x * Math.cos(mech.yaw) + mech.vel.z * -Math.sin(mech.yaw);
  const localVz = mech.vel.x * -Math.sin(mech.yaw) + mech.vel.z * -Math.cos(mech.yaw);

  const isOrbitLocked = Boolean(lockSystem.lockedTarget && lockSystem.lockedTarget.alive && orbitLockCamEnabled && !lockSystem.freeLook);
  const vpNow = updateCameraLayout(dt);

  const isFlickSlide = mech.state === 'SLIDE' && mech.boostSource === 'FLICK';
  const targetLag = new THREE.Vector3(
    localVx * (isFlickSlide ? 0.018 : 0.068),
    mech.vel.y * 0.055,
    localVz * 0.115
  );
  const camStiffness = isFlickSlide ? Math.max(tuning.springStiffness, 56.0) : tuning.springStiffness;
  const camDamping = isFlickSlide ? 1.12 : 0.92;
  stepSpringVector(springCam.localLag, springCam.vel, targetLag, camStiffness, camDamping, dt);

  if (unlockDampTimer > 0) {
    unlockDampTimer = Math.max(0, unlockDampTimer - dt);
  }
  springCam.unlockOffset.multiplyScalar(Math.exp(-8.5 * dt));
  if (springCam.unlockOffset.lengthSq() < 1e-5) {
    springCam.unlockOffset.set(0, 0, 0);
  }

  const frame = computeCameraFrame(mech.yaw, mech.pitch, springCam.currentShoulder);
  const appliedLagZ = getAppliedAxialLag(springCam.localLag.z);
  const appliedLagX = softLimit(springCam.localLag.x, 2.4);
  const appliedLagY = softLimit(springCam.localLag.y, 1.5);
  const lateralWorldLag = frame.right.clone()
    .multiplyScalar(-appliedLagX)
    .add(new THREE.Vector3(0, -appliedLagY, 0));

  const freeViewDir = frame.freeLook.clone().sub(frame.baseCam).normalize();
  const camPos = frame.baseCam.clone()
    .add(lateralWorldLag)
    .addScaledVector(freeViewDir, -appliedLagZ)
    .add(springCam.unlockOffset);
  // 近接の間合いで相手が画面から外れそうなら、後ろと横へ動かす（09-player-camera.js）
  applyLockDolly(camPos, springCam.wasOrbitLocked ? springCam.smoothedViewDir : freeViewDir, isOrbitLocked ? getEnemyCoreCenter(lockSystem.lockedTarget) : null, vpNow.w, vpNow.h, dt);
  let camGroundMinY = Math.max(
    getFootprintGroundHeightAt(camPos.x, camPos.z, 0.55) + 0.85,
    getGroundHeightAt((camPos.x + mech.pos.x) * 0.5, (camPos.z + mech.pos.z) * 0.5) + 0.55
  );
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (
      mech.pos.y >= obs.topY - 0.35 &&
      camPos.x >= obs.x - obs.halfW - 0.3 &&
      camPos.x <= obs.x + obs.halfW + 0.3 &&
      camPos.z >= obs.z - obs.halfD - 0.3 &&
      camPos.z <= obs.z + obs.halfD + 0.3
    ) {
      camGroundMinY = Math.max(camGroundMinY, obs.topY + 0.85);
    }
  }
  let camFloorLift = 0;
  if (camPos.y < camGroundMinY) {
    camFloorLift = camGroundMinY - camPos.y;
    camPos.y = camGroundMinY;
  }

  let lookTarget;
  if (isOrbitLocked) {
    springCam.lockEngageTimer += dt;
    const targetCore = getEnemyCoreCenter(lockSystem.lockedTarget);
    const desiredDir = targetCore.clone().sub(camPos).normalize();
    if (lockCalm.k > 0) {      // 近接の間合い: 視線は機体の正面から少しだけ相手へ寄せる（相手がカメラの横や後ろを通っても振り回されない）
      const off = freeViewDir.angleTo(desiredDir), lim = LOCK_CALM_VIEW * THREE.MathUtils.clamp((Math.PI - off) / 1.6, 0, 1);
      if (off > lim) desiredDir.lerpVectors(freeViewDir, desiredDir, Math.sin(lim) / (Math.sin(lim) + Math.sin(Math.max(1e-3, off - lim)))).normalize().lerp(targetCore.clone().sub(camPos).normalize(), 1 - lockCalm.k).normalize();
    }
    if (!springCam.wasOrbitLocked) {
      camera.getWorldDirection(springCam.smoothedViewDir);
      if (springCam.smoothedViewDir.lengthSq() < 1e-6) {
        springCam.smoothedViewDir.copy(freeViewDir);
      } else {
        springCam.smoothedViewDir.normalize();
      }
      springCam.lockViewVel.set(0, 0, 0);
      springCam.wasOrbitLocked = true;
    }
    const rampT = THREE.MathUtils.clamp(springCam.lockEngageTimer / LOCK_ACQUIRE_SNAP_DURATION, 0, 1);
    const viewStiffness = (220.0 + 480.0 * (rampT * rampT * (3 - 2 * rampT))) * (1 - 0.8 * lockCalm.k);
    stepSphericalViewSpring(springCam.smoothedViewDir, springCam.lockViewVel, desiredDir, viewStiffness, 1.0, dt);
    lookTarget = camPos.clone().addScaledVector(springCam.smoothedViewDir, 24.0);
  } else {
    springCam.wasOrbitLocked = false;
    lookTarget = frame.freeLook.clone().add(springCam.unlockOffset);
    springCam.smoothedViewDir.copy(lookTarget).sub(camPos).normalize();
  }

  camera.position.copy(camPos);
  camera.lookAt(lookTarget);
  updateCameraJumpAbsorb(dt, camFloorLift, camGroundMinY);   // 段差・押し戻しの飛びを吸収（見た目だけ。09-player-camera.js）
  updateCameraOcclusion(dt);

  // 横画面では既に水平視野が広いため、ダッシュ時のFOV拡大量を抑えて広角歪み（縦画面とのパース差）を防ぐ
  const fovDashScale = layoutState.isLandscape ? 0.54 : 1.0;
  const fovBoost = (localVz >= 0
    ? Math.min(11.5, localVz * 0.34)
    : Math.min(7.5, Math.abs(localVz) * 0.22)) * fovDashScale;
  const lateralFovBoost = Math.min(4.0, Math.abs(localVx) * 0.12) * fovDashScale;
  mech.fovTarget = currentBaseFov + fovBoost + lateralFovBoost;
  camera.fov += (mech.fovTarget - camera.fov) * (1.0 - Math.exp(-8.5 * dt));
  applyCameraReticleViewOffset(vpNow.w, vpNow.h);
}

// 速度・状態バッジ・装甲ゲージの表示更新
function updateStatusHud(dt) {
  updateCommsHud(dt);
  const speedKmh = Math.round(Math.hypot(mech.vel.x, mech.vel.z) * 3.6);
  speedVal.textContent = `${speedKmh}`;
  const stable = isStableBurstEngaged(mech);
  const cover = isCoverActive(mech);
  const displayState = stable ? 'STABLE' : (cover ? 'COVER' : (mech.airBrakeActive ? 'BRAKE' : mech.state));
  stateBadge.textContent = mech.isDestroyed ? tx('hud.destroyed') : displayState;
  stateBadge.className = 'state-badge';
  if (stable && !mech.isDestroyed) stateBadge.classList.add('stable');
  else if (cover && !mech.isDestroyed) stateBadge.classList.add('cover');
  else if (mech.state === 'BOOST' || mech.state === 'JUMP') stateBadge.classList.add('boost');
  else if (mech.state === 'SLIDE') stateBadge.classList.add('slide');
  else if (mech.state === 'BRAKE' || mech.airBrakeActive || mech.isDestroyed) stateBadge.classList.add('brake');
  else if (mech.state === 'MELEE') stateBadge.classList.add('melee');

  updateArmorArcHUD(mech.hp / mech.maxHp * getHudBootFill('armor'), dt);
  updateShieldArcHUD((mech.shieldMax > 0 && !mech.isDestroyed ? mech.shield / mech.shieldMax : 0) * getHudBootFill('shield'), dt);
}

// この端末のタッチ入力のうち、時間の経過で確定するもの（長押し判定など）。
// 実時間（performance.now）で判定するので、固定ステップの外で1フレームに1回だけ呼ぶ。
function updateLocalInput(now) {
  updateRadialHold(now);
  updateLongTapInput(now);
}

// 機体1機ぶんのシミュレーション（固定ステップ）。対人VS では全機体に対して呼ぶ
function simulateMech(m, dt) {
  // 敵として出ている機体（ライバル機）の再出撃は敵側（11e-rival.js）で行う
  if (!m.ownerUnit) updatePlayerRespawn(dt, m);
  updateDropControl(m);
  if (m.catapultSkid && (m.isDestroyed || (m.isGrounded && Math.hypot(m.vel.x, m.vel.z) < CATAPULT_SKID_END_SPEED))) m.catapultSkid = false;
  updateAirBrake(dt, m);
  // 対人VS の参加側の相手機（netMirror）は、安定射撃モード・カバーの出入りを自分で判定しない（ホストの状態が届く。15b-net-match.js）
  if (m.netMirror) updateMirroredStanceState(dt, m);
  else { updateStableBurstMode(dt, m); updateCoverState(dt, m); }
  updateBoostGauge(dt, m);
  updateActionStateTimer(dt, m);
  updateMeleeAttack(dt, m);
  updateMechVault(dt, m);
  updateCoverSnap(dt, m);
  updateCornerDash(dt, m);
  updateCoverEdge(dt, m);
  updateCornerHold(dt, m);
  integratePlayerMotion(dt, m);
  updateMechBlow(dt, m);
  updateWreckGroundFx(m);
  recoverInvalidPlayerState(m);
  applySmoothSwipe(dt, m);
  clampStableAim(m);
}

// 固定ステップ（SIM_DT 秒）ごとに1回呼ばれる。elapsedSec は試合の経過時間（実時間ではなくステップの累計）
function updateSimulation(dt, elapsedSec) {
  // ロックオンの判定などは計算用のカメラで行う（前の描画で揺らした・差し替えた行列が残っていると、端末やリプレイで結果が変わる）
  camera.updateMatrixWorld();
  // 入力から積まれた操作コマンドを、各機体で実行する（機体の状態を変えるのはここから）
  for (let i = 0; i < mechs.length; i++) processMechCommands(mechs[i]);
  if (!updateGameModeTimer(dt)) return;
  for (let i = 0; i < mechs.length; i++) simulateMech(mechs[i], dt);
  updateRangeVisuals(dt, elapsedSec);
  updateAimAutoLevel(dt);

  updateLockOnAndOrbitCamera(dt);
  updateEnemies(dt, elapsedSec);
  updateGrenades(dt);
  updateProjectiles(dt);
  updateWrecks(dt);
  updateParticlesAndEffects(dt);
  updateMechRig(dt, elapsedSec);
  updateSonicBooms(dt);      // 衝撃波の輪。自機の更新とは別に、毎刻み必ず進める（自機の撃破中・ヒットストップ中も、相手の輪が残らないように）
  updateVaporTrails(dt, camera.position);

  updateChaseCamera(dt);
  updateStatusHud(dt);
  updateMechShields(dt);     // シールドの回復と見た目（11g-shield.js）
  updateIdolCalls();         // 相棒の通話（16j-idol-calls.js）
  updateBladeTrails(dt);     // 斬撃の軌跡（05j-blade-weapon.js）
  updateShellCasings(dt);    // 重ライフルの薬莢（05l-back-weapon.js）
  updateMechSoundEvents(dt); // 機体の動きの音（16k-mech-sounds.js）
  updateCrashTracking(dt);   // 外から受けた勢いの追跡（衝突ダメージ。11f-crash.js）
  updateBoundaryRipples(dt);   // 境界の壁に触れたときの波紋（02c-arena-voxel-city.js）
  if (controlTest.active) updateControlTest();   // 操作テスト（16h-control-test.js）
  if (fireLesson.active) updateFireLesson(dt);   // 射撃の練習（16f-fire-lesson.js）
}
