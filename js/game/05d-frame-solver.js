// ============================================================================
// 05d-frame-solver.js
// 新しい機体（内部フレーム）の姿勢の解き方。少ない値（腰の位置・上体の角度・足の置き場所・腕の角度）から、全部の関節の向きを求める
//  - 造形側（モデル作成スレの pose40.py の setpose・ik）と同じ計算。値の意味も同じなので、造形側で当たりを確かめた姿勢をそのまま使える
//  - 計算の座標は造形側と同じ: 長さは模型の単位（×FRAME_KK で実寸 m）、x=機体の左+・y=後ろ+・z=上+。角度は度
//  - 脚は人の脚に見せる逆関節（もも → すね(shin) → 飛節から下(calf) → 足）。伸ばせる限界は 膝41°・飛節42°（FRAME_LEG_MAX）
//  姿勢の値 P:
//    pel [x,y,z] 腰の位置（まっすぐ立った骨の位置からのずれ）  yaw pit rol 腰の向き・前傾・横の傾き
//    lean twist side 上体の前傾・ひねり・横曲げ  head hyaw 頭の上下・左右
//    L/R: { x,y,z 足首の位置, yaw 足の向き, pit つま先の上下, rol 足裏の傾き, heel かかとを上げる角度, toe つま先を上げる角度, kyaw 膝の向き, syaw 膝から先の向き（省くと kyaw と同じ） }
//    AL/AR: [上腕を外へ, 上腕を上へ, 前腕を外へ, 前腕を上へ]
// 主な定義: FRAME_KK, FRAME_LEG_MAX, solveFramePose
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const FRAME_KK = 2.0202;                    // 模型の単位 → 実寸 m
const FRAME_LEG_MAX = 0.807;                // 股の軸から足首までの最大（模型の単位。膝41°・飛節42°）
const FRAME_LEG_MIN = 0.672;               // 畳める最小（膝の内側の角が約12°。これより近いと、すねがももに食い込む）
const FRAME_FOOT_Z = 0.085;                 // 足裏を床に付けたときの足首の高さ
const FS = (() => {
  const v = (x, y, z) => new THREE.Vector3(x, y, z), q = () => new THREE.Quaternion();
  const RD = Math.PI / 180;
  const H = [0.012, 1.072], K = [-0.1262, 0.6406], J = [0.3988, 0.6312], A = [0.016, 0.085];   // 股・膝・飛節・足首 [y, z]
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const X = v(1, 0, 0), Y = v(0, 1, 0), Z = v(0, 0, 1);
  const T = Array.from({ length: 24 }, () => v()), Q = Array.from({ length: 16 }, q), M = Array.from({ length: 3 }, () => new THREE.Matrix4());
  return { v, q, RD, H, K, J, A, L1: len(H, K), LS: len(K, J), LL: len(J, A), HIPX: 0.20, HPX: 0.082, SPX: 0.244, AY: 0.207, S: [0.35, 1.526], E: [0.6614176, 1.4919513], NT: 12, TWL: 40, X, Y, Z, T, Q, M,
    d0: [v(0, K[0] - H[0], K[1] - H[1]).normalize(), v(0, J[0] - K[0], J[1] - K[1]).normalize(), v(0, A[0] - J[0], A[1] - J[1]).normalize()] };
})();
const fsRot = (out, ax, deg) => out.setFromAxisAngle(ax, deg * FS.RD);
// 縦の軸 d と横の軸 l を合わせる回転（d0 と X を d1 と l1 へ）
function fsFrame(out, m, d, l) {
  const a = FS.T[20].copy(d).normalize(), b = FS.T[21].copy(l).addScaledVector(a, -l.dot(a)).normalize(), c = FS.T[22].crossVectors(b, a);
  m.makeBasis(b, a, c);
  return out.setFromRotationMatrix(m);
}
function fsAlign(out, d0, d1, l1) {
  fsFrame(out, FS.M[0], d1, l1);
  return out.multiply(fsFrame(FS.Q[15], FS.M[1], d0, FS.X).invert());
}
// 足首までの距離から飛節の角度を決める（伸ばすほど開く。限界 42°）
function getFrameHock(D) { return 32 + 10 * Math.min(1, Math.max(0, (D - 0.46) / (FRAME_LEG_MAX - 0.46))); }

function createFramePose() {
  const names = ['pelvis', 'spine_lower', 'spine_01', 'neck', 'head'];
  for (const s of ['_l', '_r']) for (const n of ['clavicle', 'upperarm', 'upperarm_twist', 'lowerarm', 'hip', 'thigh', 'thigh_twist', 'shin', 'calf', 'foot', 'ball', 'pilot_thigh', 'pilot_shin', 'pilot_arm', 'pilot_forearm']) names.push(n + s);
  // w: 機体の座標での向き、q: 親から見た向き（three.js の座標）、pel: 腰の位置（three.js の座標・実寸m、骨の位置からのずれ）
  return { names, w: Object.fromEntries(names.map((n) => [n, FS.q()])), q: Object.fromEntries(names.map((n) => [n, FS.q()])), pel: FS.v(0, 0, 0), leg: { L: {}, R: {} }, short: { L: 0, R: 0 } };
}
const FRAME_PARENTS = (() => {
  const p = { pelvis: null, spine_lower: 'pelvis', spine_01: 'spine_lower', neck: 'spine_01', head: 'neck' };
  const c = { clavicle: 'spine_01', upperarm: 'clavicle', upperarm_twist: 'upperarm', lowerarm: 'upperarm_twist', hip: 'pelvis', thigh: 'hip', thigh_twist: 'thigh', shin: 'thigh_twist', calf: 'shin', foot: 'calf', ball: 'foot', pilot_thigh: 'spine_01', pilot_shin: 'pilot_thigh', pilot_arm: 'spine_01', pilot_forearm: 'pilot_arm' };
  for (const s of ['_l', '_r']) for (const [k, a] of Object.entries(c)) p[k + s] = ['spine_01', 'pelvis'].includes(a) ? a : a + s;
  return p;
})();

// 足首の位置（足先立ち・つま先上げを含む）と足の向き。out: 足首
function fsFoot(q, s, qf, qt, out) {
  const { v, T, X, Y, Z, A } = FS, x = s * FS.HIPX, F = FRAME_FOOT_Z;
  fsRot(qf, Z, q.yaw || 0).multiply(fsRot(FS.Q[14], X, q.pit || 0)).multiply(fsRot(FS.Q[14], Y, q.rol || 0));
  out.set(q.x, q.y, q.z === undefined ? F : q.z);
  if (q.tilt) qf.premultiply(q.tilt);      // 地面の傾きに足裏を合わせる（05f の solveFrameGround）
  qt.copy(qf);
  if (q.heel) {      // つま先を床に残して、かかとを上げる
    const r = T[16].set(0, -0.093 - A[0], 0.030 - A[1]);
    const ball = T[17].copy(r).applyQuaternion(qf).add(out);
    qf.multiply(fsRot(FS.Q[14], X, q.heel));
    out.copy(ball).sub(r.applyQuaternion(qf));
  }
  if (q.toe) {       // かかとを床に残して、つま先を上げる
    const r = T[16].set(0, 0.170 - A[0], -A[1]);
    const he = T[17].copy(r).applyQuaternion(qf).add(out);
    qf.multiply(fsRot(FS.Q[14], X, -q.toe));
    out.copy(he).sub(r.applyQuaternion(qf));
    qt.copy(qf);
  }
  return out;
}
// 股の軸の位置（腰の位置・向きと、横への開き be から）
function fsHip(P, RP, s, be, out) {
  const a = FS.T[18].set(s * FS.HPX, FS.H[0], FS.H[1]), b = FS.T[19].set(s * (FS.HIPX - FS.HPX), 0, 0).applyQuaternion(fsRot(FS.Q[14], FS.Y, be)).add(a);
  b.set(b.x, b.y - 0.012, b.z - 1.072).applyQuaternion(RP);
  return out.set(b.x + P.pel[0], b.y + 0.012 + P.pel[1], b.z + 1.072 + P.pel[2]);
}
function solveFrameLeg(O, P, s, q, RP) {
  const { T, Q, X, Y, Z, RD, L1, LS, LL, d0 } = FS, e = s > 0 ? '_l' : '_r', W = O.w, I = O.leg[s > 0 ? 'L' : 'R'];
  const qf = Q[0], qt = Q[1], A1 = fsFoot(q, s, qf, qt, T[0]);
  const RPi = Q[2].copy(RP).invert(), ky = (q.kyaw === undefined ? q.yaw || 0 : q.kyaw) * RD;
  const l0 = T[1].set(Math.cos(ky), Math.sin(ky), 0).applyQuaternion(RP);
  let be = 0, D = 0, d = 0, hk = 0;
  const H1 = T[2], vh = T[3], l = T[4], K1 = T[5], u = T[6], t = T[7], ls = T[14];
  for (let i = 0; i < 12; i++) {     // 股が横へ開くと付け根も動く。つり合う角度を求める
    fsHip(P, RP, s, be, H1);
    vh.subVectors(A1, H1); D = vh.length(); vh.multiplyScalar(1 / D);
    hk = q.hk || getFrameHock(D);
    d = Math.sqrt(LS * LS + LL * LL - 2 * LS * LL * Math.cos(hk * RD));
    const D2 = Math.min(D, (L1 + d) * 0.9995);
    l.copy(l0).addScaledVector(vh, -l0.dot(vh)).normalize();
    const a = (L1 * L1 - d * d + D2 * D2) / (2 * D2), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    K1.copy(H1).addScaledVector(vh, a).addScaledVector(t.crossVectors(vh, l), h);
    t.subVectors(K1, H1).normalize().applyQuaternion(RPi);
    be = be * 0.4 + 0.6 * Math.max(-60, Math.min(60, Math.atan2(-t.x, Math.max(0.15, -t.z)) / RD));
  }
  u.subVectors(A1, K1).normalize();
  const al = Math.acos(Math.max(-1, Math.min(1, (LS * LS + d * d - LL * LL) / (2 * LS * d))));
  const J1 = T[8].copy(K1).addScaledVector(u, Math.cos(al) * LS).addScaledVector(t.crossVectors(l, u), Math.sin(al) * LS);
  // 膝から先だけを、膝と足首を結ぶ線のまわりに回す（膝の開きと足の場所は変わらない）
  if (q.syaw !== undefined && Math.abs(q.syaw * RD - ky) > 1e-4) {
    const tw = FS.Q[13].setFromAxisAngle(u, ky - q.syaw * RD);
    J1.sub(K1).applyQuaternion(tw).add(K1); ls.copy(l).applyQuaternion(tw);
  } else ls.copy(l);
  W['hip' + e].copy(RP).multiply(fsRot(Q[3], Y, be));
  const td = T[9].subVectors(K1, H1), ts = T[10].subVectors(J1, K1), tc = T[11].subVectors(A1, J1);
  fsAlign(W['thigh' + e], d0[0], td, T[12].set(1, 0, 0).applyQuaternion(W['hip' + e]));
  fsAlign(W['thigh_twist' + e], d0[0], td, l);
  fsAlign(W['shin' + e], d0[1], ts, ls);
  fsAlign(W['calf' + e], d0[2], tc, ls);
  W['foot' + e].copy(qf); W['ball' + e].copy(qt);
  // パイロットの脚（機体の角度 = 基準 + 1.3×差）
  const th = T[12].copy(td).normalize().applyQuaternion(RPi), kn = td.angleTo(T[13].subVectors(A1, K1)) / RD;
  I.reach = D; I.hk = hk;
  I.knee = T[13].copy(td).negate().angleTo(ts) / RD; I.open = -s * be;
  const tp = 55 + (Math.atan2(-th.y, -th.z) / RD - 35.6) / 1.3, kp = 94 + (kn - 43.5) / 1.3, ab = Math.max(2.9, 2.9 + Math.asin(Math.max(-1, Math.min(1, s * th.x))) / RD / 1.3);
  for (const [n, a] of [['pilot_thigh', tp], ['pilot_shin', tp - kp]]) {
    const g = T[13].set(s * Math.sin(ab * RD), -Math.sin(a * RD) * Math.cos(ab * RD), -Math.cos(a * RD) * Math.cos(ab * RD));
    W[n + e].setFromUnitVectors(FRAME_PILOT_REST[n + e], g.normalize());
  }
}
const FRAME_PILOT_REST = (() => {
  const o = {}, D = { pilot_thigh: [0.10968158, -0.84107059, -0.52968878], pilot_shin: [0.10968158, 0.68077242, -0.72423673], pilot_arm: [0.08307092, -0.65928894, -0.74728668], pilot_forearm: [0.12492332, -0.99136943, 0.03979053] };
  for (const [k, a] of Object.entries(D)) { o[k + '_l'] = FS.v(...a).normalize(); o[k + '_r'] = FS.v(-a[0], a[1], a[2]).normalize(); }
  return o;
})();
function solveFrameArm(O, s, A, R2) {
  const { T, Q, X, Y, Z, RD, AY, S, E, NT } = FS, e = s > 0 ? '_l' : '_r', W = O.w, [psu, phu, psf, phf] = A;
  const r0 = fsRot(Q[4], Z, -90 * s);
  W['clavicle' + e].copy(R2).multiply(fsRot(Q[5], Z, s * psu));
  const RA = W['upperarm' + e].copy(W['clavicle' + e]).multiply(fsRot(Q[5], X, -phu)).multiply(r0);
  const RF0 = Q[6].copy(R2).multiply(fsRot(Q[5], Z, s * psf)).multiply(fsRot(Q[5], X, -phf)).multiply(r0);
  const xu = T[0].set(s, 0, 0).applyQuaternion(RA), xf = T[1].set(s, 0, 0).applyQuaternion(RF0), hu = T[2].set(0, 1, 0).applyQuaternion(RA);
  const bd = xu.angleTo(xf) / RD, n = T[3].crossVectors(xu, xf);
  let ta = 0;
  if (bd > 1) {
    n.normalize().multiplyScalar(-s);
    if (!(n.dot(hu) > -0.5)) n.negate();
    ta = Math.atan2(T[4].crossVectors(hu, n).dot(xu), hu.dot(n));
    const k = Math.max(0, Math.min(1, (bd - 15) / 25));
    ta *= k * k * (3 - 2 * k);
    ta = Math.max(-FS.TWL * RD, Math.min(FS.TWL * RD, ta));
  }
  const ex = T[5].set(s * E[0] - s * S[0], 0, E[1] - S[1]);
  const RU = W['upperarm_twist' + e].copy(RA).multiply(Q[5].setFromAxisAngle(T[6].copy(ex).normalize(), ta));
  const hy = T[6].set(0, 1, 0).applyQuaternion(RU);
  xf.addScaledVector(hy, -xf.dot(hy)).normalize().multiplyScalar(s);
  FS.M[2].makeBasis(xf, hy, T[7].crossVectors(xf, hy));
  const RF = W['lowerarm' + e].setFromRotationMatrix(FS.M[2]);
  // パイロットの腕
  const cw = T[8].copy(ex).applyQuaternion(RU).add(T[9].set(s * (FRAME_WRIST[0] - E[0]), 0, FRAME_WRIST[1] - E[1]).applyQuaternion(RF)).normalize().applyQuaternion(Q[7].copy(R2).invert());
  const cp = Math.asin(Math.max(-1, Math.min(1, cw.z))) / RD, cs = Math.atan2(s * cw.x, -cw.y) / RD;
  const a = T[10].set(s, 0, 0).applyQuaternion(RF), elbow = T[11].set(s, 0, 0).applyQuaternion(RU).angleTo(a) / RD;
  const ps = cs / 1.3 + 20 * Math.max(0, Math.min(1, (cp / 1.3 - 8) / 25)), el = (35 + Math.max(0, elbow - 8) / 1.3) * RD;
  const la = 0.285, lb = 0.355, c = Math.sqrt(la * la + lb * lb + 2 * la * lb * Math.cos(el)), g = Math.asin(Math.min(1, lb * Math.sin(el) / c)), p = cp / 1.3 * RD;
  for (const [nm, f] of [['pilot_arm', p - g], ['pilot_forearm', p - g + el]])
    W[nm + e].setFromUnitVectors(FRAME_PILOT_REST[nm + e], T[12].set(s * Math.sin(ps * RD) * Math.cos(f), -Math.cos(ps * RD) * Math.cos(f), Math.sin(f)).normalize());
}
const FRAME_WRIST = [0.9665931, 1.5260000];   // 手首 [x, z]

// 姿勢の値 P から O（createFramePose）を埋める
function solveFramePose(O, P) {
  const { Q, X, Y, Z, NT } = FS, W = O.w;
  const RP = W.pelvis;
  fsRot(RP, Z, P.yaw).multiply(fsRot(Q[8], Y, P.rol)).multiply(fsRot(Q[8], X, P.pit));
  const half = fsRot(Q[9], Z, P.twist / 2).multiply(fsRot(Q[8], Y, P.side / 2)).multiply(fsRot(Q[8], X, P.lean / 2));
  W.spine_lower.copy(RP).multiply(half);
  const R2 = W.spine_01.copy(W.spine_lower).multiply(half);
  W.neck.copy(R2).multiply(fsRot(Q[8], X, P.head));
  W.head.copy(R2).multiply(fsRot(Q[8], X, P.head + NT)).multiply(fsRot(Q[8], Z, P.hyaw)).multiply(fsRot(Q[8], X, -NT));
  solveFrameLeg(O, P, 1, P.L, RP); solveFrameLeg(O, P, -1, P.R, RP);
  solveFrameArm(O, 1, P.AL, R2); solveFrameArm(O, -1, P.AR, R2);
  // 親から見た向きにして、three.js の座標（x→−x, y→z, z→y）へ
  for (const n of O.names) {
    const pa = FRAME_PARENTS[n], pl = n.startsWith('pilot'), t = Q[10].copy(W[n]);
    if (pl) { if (pa !== 'spine_01') t.premultiply(Q[11].copy(W[pa]).invert()); }      // パイロットの手足は、もともと上体から見た向き
    else if (pa) t.premultiply(Q[11].copy(W[pa]).invert());
    O.q[n].set(-t.x, t.z, t.y, t.w);
  }
  O.pel.set(-P.pel[0], P.pel[2], P.pel[1]).multiplyScalar(FRAME_KK);
}
