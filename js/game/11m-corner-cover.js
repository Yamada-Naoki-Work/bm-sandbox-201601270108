// ============================================================================
// 11m-corner-cover.js
// 角撃ちカバー: 背の高い遮蔽物の角の近くで壁に触れると、角の陰に身を寄せ、腕だけを角の外へ出して撃てる
//   入る条件: 腰高カバー（14-simulation.js の updateCoverState）と同じ接触・状態に加えて、角から CORNER_COVER_RANGE 以内、視点が壁の向こうを向いている
//   状態は腰高カバーと共通（m.cover.active）で、角のときだけ m.cover.corner が付く。照準時間・ばらつきの倍率も共通
//   腰高カバーとの違い: 弾は壁を素通ししない。腕の武器（近接・背部の武器を除く）の弾を、角の外（getCornerPeek）から出す。ロックオンの見通しも角の外から見る
//   位置: 角から CORNER_COVER_HIDE だけ内側へ寄せて止める（updateCornerHold）。姿勢は 05f の updateFrameCover、カメラのずらしは 14 の updateCameraLayout
// 主な定義: findCornerCover, isCornerCover, isCornerArm, getCornerPeek, getSightPos, updateCornerHold, getCornerCameraShoulder, getCornerStrip, getCornerDashPlan, updateCornerDash
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const CORNER_MIN_TOP = 3.0;       // 足元から上端までがこれより高い障害物だけ（m）。これより低い物は、腰高でなければ対象外
const CORNER_FACE = 0.2;          // 視点の正面と、壁へ向かう向きの一致（内積）。入るとき。入ったあとは CORNER_FACE_KEEP まで
const CORNER_FACE_KEEP = -0.2;
const CORNER_KEEP = 0.6;          // 入ったあとは、角からの範囲をこれだけ広く見る（m）
const CORNER_BEYOND = 1.2;        // 体の中心が角の外へこれだけ出ていても、引き戻して張り付く（m）
const CORNER_PEEK_OUT = 0.55;     // 弾の出る位置: 角から外へ・壁の面から向こうへ（m）
const CORNER_PEEK_FWD = 0.45;
const CORNER_HOLD_RATE = 9;       // 残り（m）× これ が、寄せる速さの上限（m/秒）。CORNER_HOLD_MAX まで
const CORNER_HOLD_MAX = 6;
const CORNER_CAM_SHIFT = 3.7;     // 角撃ち中のカメラの位置: 機体から角の側へ（m）。左右の角で同じ見え方にする

function isCornerCover(m) { return Boolean(m.cover && m.cover.active && m.cover.corner); }
// 角から出して撃てる腕か: 腕に付いた銃だけ
function isCornerArm(m, armKey) {
  const w = m.equippedArms && WEAPONS[m.equippedArms[armKey]];
  return Boolean(w && !w.isMelee && w.mount !== 'shoulder');
}

// 触れている壁の角。なければ null。{ obs, nx, nz（壁へ向かう向き）, ox, oz（角の外へ向かう向き）, x, z（壁の面の上の角）, hide（角からどれだけ内側で待つか） }
function findCornerCover(m, loose = false) {
  const now = m.cover && m.cover.corner, fx = -Math.sin(m.yaw), fz = -Math.cos(m.yaw), R = MECH_RADIUS, y = m.pos.y + MESSIAH_CORE_Y;
  let best = null, bs = Infinity;
  for (const o of obstacles) {
    if (o.isWaistHigh || o.topY < m.pos.y + CORNER_MIN_TOP || o.baseY > m.pos.y + 0.8) continue;
    const ax = Math.abs(m.pos.x - o.x) - o.halfW, az = Math.abs(m.pos.z - o.z) - o.halfD;
    if (ax > R + 1 || az > R + 1) continue;
    for (const faceX of [true, false]) {
      const g = (faceX ? ax : az) - R;
      if (g > MECH_PARAMS.COVER_CONTACT_MARGIN + (loose ? 0.4 : 0) || g < -0.35) continue;
      const nx = faceX ? Math.sign(o.x - m.pos.x) : 0, nz = faceX ? 0 : Math.sign(o.z - m.pos.z), into = fx * nx + fz * nz;
      const p = faceX ? m.pos.z : m.pos.x, c = faceX ? o.z : o.x, h = faceX ? o.halfD : o.halfW;
      for (const dir of [1, -1]) {
        const keep = now && now.obs === o && now.nx === nx && now.nz === nz && (faceX ? now.oz : now.ox) === dir, edge = c + dir * h, inside = (edge - p) * dir;
        if (inside > MECH_PARAMS.CORNER_COVER_RANGE + (keep ? CORNER_KEEP : 0) || inside < -CORNER_BEYOND) continue;
        if (!loose && into < (keep ? CORNER_FACE_KEEP : CORNER_FACE)) continue;
        // 近い角、視点が寄っている側の角を選ぶ（細い柱では両方が届く）。いまの角は離しにくく
        const score = Math.abs(inside) - (faceX ? fz : fx) * dir * 1.6 - (keep ? 1.5 : 0) + Math.abs(g);
        if (score >= bs) continue;
        const q = keep ? now : { obs: o, nx, nz, ox: faceX ? 0 : dir, oz: faceX ? dir : 0, x: faceX ? o.x - nx * o.halfW : edge, z: faceX ? edge : o.z - nz * o.halfD, hide: Math.min(MECH_PARAMS.CORNER_COVER_HIDE, h) };
        if (!isCornerOpen(q, y)) continue;
        best = q; bs = score;
      }
    }
  }
  return best;
}
// 角の外に、腕を出せるすき間があるか（隣の建物とつながっている所は角ではない）
function isCornerOpen(q, y) {
  for (const [out, fwd] of [[CORNER_PEEK_OUT, CORNER_PEEK_FWD], [CORNER_PEEK_OUT, -MECH_RADIUS * 0.5], [CORNER_PEEK_OUT + 0.6, CORNER_PEEK_FWD + 0.6]]) {
    const x = q.x + q.ox * out + q.nx * fwd, z = q.z + q.oz * out + q.nz * fwd;
    if (isOutsideArena(x, z, 0.5) || getGroundHeightAt(x, z) > y - 0.4) return false;
    for (const b of obstacles) if (b.topY > y - 0.2 && b.baseY < y + 0.6 && Math.abs(x - b.x) < b.halfW + 0.25 && Math.abs(z - b.z) < b.halfD + 0.25) return false;
  }
  return true;
}
// 角からどれだけ内側にいるか（m）
function getCornerInside(m) { const q = m.cover.corner; return (q.x - m.pos.x) * q.ox + (q.z - m.pos.z) * q.oz; }

// 角から覗いた位置（高さは機体の足元。弾の高さは呼ぶ側で足す）
function getCornerPeek(m, out = new THREE.Vector3()) {
  const q = m.cover.corner;
  return out.set(q.x + q.ox * CORNER_PEEK_OUT + q.nx * CORNER_PEEK_FWD, m.pos.y, q.z + q.oz * CORNER_PEEK_OUT + q.nz * CORNER_PEEK_FWD);
}
// ロックオンの見通しを調べる位置。ふだんは機体の場所
function getSightPos(m) { return isCornerCover(m) ? getCornerPeek(m) : m.pos; }

// 角の陰の、決まった場所へ寄せて止める。動き出す操作のあいだは働かない
function updateCornerHold(dt, m) {
  if (!isCornerCover(m) || m.netMirror || isStableBurstEngaged(m) || m.vault || m.coverSnap || m.blow || m.isDestroyed || !m.isGrounded) return;
  if (m.state !== 'IDLE' && m.state !== 'BRAKE') return;
  const q = m.cover.corner, k = 1 - Math.exp(-30 * dt), clamp = THREE.MathUtils.clamp;
  const out = clamp((getCornerInside(m) - q.hide) * CORNER_HOLD_RATE, -CORNER_HOLD_MAX, CORNER_HOLD_MAX), v = m.vel.x * q.ox + m.vel.z * q.oz, a = (out - v) * k;
  const gap = (q.x - m.pos.x) * q.nx + (q.z - m.pos.z) * q.nz - MECH_RADIUS, w = m.vel.x * q.nx + m.vel.z * q.nz, b = w > -1.5 ? (clamp((gap - 0.03) * CORNER_HOLD_RATE, -1, 2) - w) * k : 0;
  m.vel.x += q.ox * a + q.nx * b; m.vel.z += q.oz * a + q.nz * b;
}

// カメラの左右の位置（右が正）。角撃ち中はふだんの値 base をやめて角の側へ。壁の正面を向いているほど大きい
function getCornerCameraShoulder(base) {
  if (!isCornerCover(mech) || mech.isDestroyed) return base;
  const q = mech.cover.corner, side = q.ox * Math.cos(mech.yaw) - q.oz * Math.sin(mech.yaw);
  return base * (1 - Math.abs(side)) + side * CORNER_CAM_SHIFT;
}
// 画面に示す、角の縦の帯（getObstacleScreenOutline に渡す箱）
function getCornerStrip(m) {
  const q = m.cover.corner;
  if (!q.strip) {
    const w = 0.25, d = 0.6;
    q.strip = { corner: true, x: q.x - q.ox * w + q.nx * d, z: q.z - q.oz * w + q.nz * d, halfW: q.ox ? w : d, halfD: q.ox ? d : w, baseY: m.pos.y, topY: Math.min(q.obs.topY, m.pos.y + 4.6) };
  }
  return q.strip;
}

// ---- 角からの前ダッシュ: 角撃ちカバー中のタップで、角の外へ素早く抜け、そのまま向いている方向へ前ダッシュする
//   抜ける速さは CORNER_DASH_SPEED。体が角を過ぎた刻みに、ふだんの前ダッシュ（execTap）を始める。ブーストの消費は前ダッシュ1回分だけ
const CORNER_DASH_SPEED = 34;     // 角の外へ抜ける速さ（m/秒）
const CORNER_DASH_CARRY = 7;      // 前ダッシュへ持ち越す、角の外へ向かう速さ（m/秒）
const CORNER_DASH_MAX = 0.3;      // 何かに止められて抜けられないとき、前ダッシュへ移るまで（秒）

// 飛び出す先。壁の向こうを向いていない・外に体の通るすき間がないときは null（ふだんの前ダッシュになる）
function getCornerDashPlan(m) {
  if (!isCornerCover(m) || !m.isGrounded) return null;
  const q = m.cover.corner, fx = -Math.sin(m.yaw), fz = -Math.cos(m.yaw), run = getCornerInside(m) + MECH_RADIUS + 0.15;
  if (fx * q.nx + fz * q.nz < 0.05 || run < 0.3) return null;
  const x = m.pos.x + q.ox * run, z = m.pos.z + q.oz * run, y = m.pos.y + MAX_GROUND_STEP_UP + 0.2;
  if (isOutsideArena(x, z, MECH_RADIUS) || segmentFirstTerrainHitT(m.pos.x, y, m.pos.z, x + q.ox * MECH_RADIUS * 0.9, y, z + q.oz * MECH_RADIUS * 0.9) !== null) return null;
  return q;
}
function startCornerDash(m, q, ui = null) {
  m.cornerDash = { t: 0, x: q.x, z: q.z, ox: q.ox, oz: q.oz, next: null, ui };
  m.vel.set(q.ox * CORNER_DASH_SPEED, 0, q.oz * CORNER_DASH_SPEED);
  m.state = 'SLIDE'; m.boostSource = 'TAP'; m.stateTimer = CORNER_DASH_MAX + 0.1;
  m.airBrakeActive = false; m.airBrakeTimer = 0;
  if (m.isLocal) triggerHaptic(18);
}
function updateCornerDash(dt, m) {
  const d = m.cornerDash;
  if (!d) return;
  if (m.isDestroyed || m.blow || m.dropLocked || m.vault) { m.cornerDash = null; return; }
  d.t += dt;
  const left = MECH_RADIUS + 0.1 - ((m.pos.x - d.x) * d.ox + (m.pos.z - d.z) * d.oz);
  if (left > 0 && d.t < CORNER_DASH_MAX) {
    const v = Math.min(CORNER_DASH_SPEED, Math.max(CORNER_DASH_CARRY, left / dt));
    m.vel.x = d.ox * v; m.vel.z = d.oz * v;
    return;
  }
  m.cornerDash = null;
  m.vel.x = d.ox * CORNER_DASH_CARRY; m.vel.z = d.oz * CORNER_DASH_CARRY;
  execMechCommand(m, { type: 'TAP', fromCorner: true, ui: d.ui });
  if (d.next) execMechCommand(m, d.next);
}
