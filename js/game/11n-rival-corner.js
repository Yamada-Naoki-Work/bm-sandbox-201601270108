// ============================================================================
// 11n-rival-corner.js
// ライバル機の AI: 背の高い遮蔽物の角へ駆け込み、角撃ちカバー（11m-corner-cover.js）から撃つ
//   流れ: 休み（rest）→ 角を選ぶ（findRivalCorner）→ 横スライドで駆け込む（move）→ 角の陰で撃つ（hold）→ 角から前ダッシュで飛び出す
//   選ぶ角: 近く（RIVAL_CORNER_REACH 以内）で道が空いていて、陰に入れば相手から見えず、角から覗けば相手が見える所
//   出る条件: 時間切れ・回り込まれた・撃たれた・相手が見えなくなった・相手が近い。操作は自機と同じフリックだけ。値は docs/mech-params.md の RIVAL_CORNER_*
// 主な定義: updateRivalCorner, findRivalCorner, isRivalCornering
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const RIVAL_CORNER_REACH = 26;           // 駆け込む角までの距離の上限（m）
const RIVAL_CORNER_CLOSE = 14;           // 相手がこれより近ければ、角に隠れない（m）
const RIVAL_CORNER_MOVE_MAX = 4.2;       // 駆け込みをあきらめるまで（秒。ブーストを貯める時間を含む）
const RIVAL_CORNER_RETRY = [0.15, 0.4];   // 角が見つからなかったとき、次に探すまで（秒）
const RIVAL_CORNER_FLANKED = 0.7;        // 体が見られ続けたら出る（秒）
const RIVAL_CORNER_BLIND = 1.8;          // 覗いても相手が見えないままなら出る（秒）
const RIVAL_CORNER_HURT = 0.12;          // 角にいるあいだにアーマーをこの割合失ったら出る

const isRivalCornering = (e) => Boolean(e.corner && e.corner.plan);
// 角から撃てる武器が、いまの距離で使えるか
function hasRivalCornerGun(m, dist) {
  return ['LEFT', 'RIGHT'].some((arm) => getRivalSlotWeapons(m, arm).some((q) => isRivalCornerGun(q.key, dist)));
}
function isRivalCornerGun(key, dist) { const w = WEAPONS[key]; return Boolean(w && !w.isMelee && w.mount !== 'shoulder' && isRivalBandOk(key, dist, false)); }

// (x, z) へ向かって、世界の向きで横スライドする
function queueRivalSlide(m, dx, dz) {
  let yaw = Math.atan2(-dz, dx), side = 1;
  if (Math.cos(yaw - m.yaw) < 0) { yaw += Math.PI; side = -1; }
  queueMechCommand(m, { type: 'FLICK', dx: 90 * side, dy: 0, yaw: wrapAngle(yaw) });
}
// 機体の幅で、まっすぐ行けるか
function isRivalRunClear(m, x, z, y) {
  const dx = x - m.pos.x, dz = z - m.pos.z, d = Math.hypot(dx, dz) || 1, h = MAX_GROUND_STEP_UP + 0.3;
  return [-0.85, 0, 0.85].every((k) => {
    const ox = -dz / d * MECH_RADIUS * k, oz = dx / d * MECH_RADIUS * k;
    return segmentFirstTerrainHitT(m.pos.x + ox, m.pos.y + h, m.pos.z + oz, x + ox, y + h, z + oz) === null;
  });
}

function findRivalCorner(m, target) {
  let best = null, bs = Infinity;
  const hideAt = MECH_PARAMS.CORNER_COVER_HIDE, core = getUnitCoreY(target);
  for (const o of obstacles) {
    if (o.isWaistHigh || o.topY < m.pos.y + CORNER_MIN_TOP - 1) continue;
    if (Math.abs(m.pos.x - o.x) - o.halfW > RIVAL_CORNER_REACH || Math.abs(m.pos.z - o.z) - o.halfD > RIVAL_CORNER_REACH) continue;
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const faceX = nx !== 0, h = faceX ? o.halfD : o.halfW;
      if (h < 1.2) continue;      // 細い柱には隠れきれない
      for (const dir of [1, -1]) {
        const hide = Math.min(hideAt, h), ox = faceX ? 0 : dir, oz = faceX ? dir : 0, cx = o.x + (faceX ? -nx * o.halfW : dir * h), cz = o.z + (faceX ? dir * h : -nz * o.halfD);
        const x = cx - ox * hide - nx * (MECH_RADIUS + 0.05), z = cz - oz * hide - nz * (MECH_RADIUS + 0.05), run = Math.hypot(x - m.pos.x, z - m.pos.z);
        if (run > RIVAL_CORNER_REACH) continue;
        const tx = target.pos.x - x, tz = target.pos.z - z, td = Math.hypot(tx, tz), score = run + Math.abs(td - RIVAL_PREFERRED_RANGE) * 0.3;
        if (score >= bs || td < RIVAL_CORNER_CLOSE + 4 || (tx * nx + tz * nz) / td < CORNER_FACE + 0.15 || isOutsideArena(x, z, MECH_RADIUS + 1)) continue;
        const y = getFootprintGroundHeightAt(x, z, UNIT_FOOT_RADIUS * MESSIAH_SIZE);
        if (Math.abs(y - m.pos.y) > MAX_GROUND_STEP_UP || o.topY < y + CORNER_MIN_TOP || o.baseY > y + 0.8) continue;
        if (obstacles.some((b) => b !== o && b.topY > y + 0.5 && b.baseY < y + 3 && Math.abs(x - b.x) < b.halfW + MECH_RADIUS && Math.abs(z - b.z) < b.halfD + MECH_RADIUS)) continue;
        const q = { x: cx, z: cz, nx, nz, ox, oz };
        if (!isCornerOpen(q, y + MESSIAH_CORE_Y)) continue;
        const peek = { x: cx + ox * CORNER_PEEK_OUT + nx * CORNER_PEEK_FWD, y, z: cz + oz * CORNER_PEEK_OUT + nz * CORNER_PEEK_FWD };
        if (!hasLineOfSight(peek, target.pos, false, null, MESSIAH_CORE_Y, core) || hasLineOfSight({ x, y, z }, target.pos, false, null, MESSIAH_CORE_Y, core) || !isRivalRunClear(m, x, z, y)) continue;
        best = { obs: o, x, z, nx, nz, ox, oz }; bs = score;
      }
    }
  }
  return best;
}

// 返り値 true のあいだは、ほかの動きを決めない（11e の updateRivalUnit）
function updateRivalCorner(e, dt, target, dist) {
  const m = e.mech, P = MECH_PARAMS, C = e.corner || (e.corner = { plan: null, rest: P.RIVAL_CORNER_REST * 0.5, t: 0, bad: 0, blind: 0, hp: 0, stay: 0 });
  const end = (rest) => { C.plan = null; C.rest = rest; e.decideTimer = Math.max(e.decideTimer, 0.3); };
  if (!C.plan) {
    C.rest -= dt;
    if (C.rest > 0) return false;
    C.rest = RIVAL_CORNER_RETRY[0] + (RIVAL_CORNER_RETRY[1] - RIVAL_CORNER_RETRY[0]) * simRandom();
    if (!C.want) {      // 隠れる気になったら、角が見つかるまで探し続ける
      const low = m.shield <= 0 || e.hp < m.maxHp * 0.5;      // 弱っているときは、隠れたがる
      C.want = simRandom() < P.RIVAL_CORNER_CHANCE * (low ? 1.6 : 1);
      if (!C.want) { C.rest = 2; return false; }
    }
    if (!m.isGrounded || m.overheated || isMeleeAttacking(m) || isMechBlown(m) || m.vault || dist < RIVAL_CORNER_CLOSE || !hasRivalCornerGun(m, dist)) return false;
    C.plan = findRivalCorner(m, target);
    if (!C.plan) return false;
    C.t = 0; C.held = C.want = C.ready = false;
  }
  const q = C.plan;
  C.t += dt;
  if (isMechBlown(m) || isMeleeAttacking(m)) { end(P.RIVAL_CORNER_REST * 0.5); return false; }
  if (!C.held) {
    if (isCornerCover(m)) {      // 角に着いた
      Object.assign(C, { held: true, t: 0, bad: 0, blind: 0, hp: e.hp, stay: P.RIVAL_CORNER_STAY_MIN + (P.RIVAL_CORNER_STAY_MAX - P.RIVAL_CORNER_STAY_MIN) * simRandom() });
      return true;
    }
    const dx = q.x - m.pos.x, dz = q.z - m.pos.z, left = Math.hypot(dx, dz), v = Math.hypot(m.vel.x, m.vel.z);
    if (C.t > RIVAL_CORNER_MOVE_MAX || dist < RIVAL_CORNER_CLOSE * 0.7) { end(P.RIVAL_CORNER_REST * 0.4); return false; }
    const coast = v / P.GROUND_DRAG, along = v > 0.5 ? (m.vel.x * dx + m.vel.z * dz) / (v * (left || 1)) : 0;      // この惰性で届くか
    if (m.isGrounded && m.state !== 'SLIDE' && m.state !== 'BOOST' && !(along > 0.9 && coast > left * 0.9 - 0.5)) {
      const need = Math.min(3, Math.ceil(left / 9)) * P.SLIDE_COST + 6;      // 着くまでの分を貯めてから走り出す。走り出したら1回分ずつ
      if (m.overheated || m.boostGauge < (C.ready ? P.SLIDE_COST + 4 : need)) return true;
      C.ready = true;
      queueRivalSlide(m, dx + q.nx * 0.6, dz + q.nz * 0.6);      // 少し壁へ向ける。壁に触れて止まる
    } else if (m.isGrounded && left > 0.5 && coast > left + 3) queueMechCommand(m, { type: 'RETRO', initial: false });      // 行き過ぎそうなら踏ん張る
    return true;
  }
  // 角の陰: 腕だけ出して撃つ。武器は updateRivalSwap が腕の銃にする
  if (!isCornerCover(m)) { end(P.RIVAL_CORNER_REST); return false; }      // 押し出された・避けた・角からずれた
  const core = getUnitCoreY(target);
  C.bad = hasLineOfSight(m.pos, target.pos, false, null, MESSIAH_CORE_Y, core) ? C.bad + dt : 0;
  C.blind = hasLineOfSight(getSightPos(m), target.pos, false, null, MESSIAH_CORE_Y, core) ? 0 : C.blind + dt;
  if (C.t > C.stay || C.bad > RIVAL_CORNER_FLANKED || C.blind > RIVAL_CORNER_BLIND || C.hp - e.hp > m.maxHp * RIVAL_CORNER_HURT || dist < RIVAL_CORNER_CLOSE * 0.8 || !hasRivalCornerGun(m, dist)) {
    C.out = C.t > C.stay ? 'time' : C.bad > RIVAL_CORNER_FLANKED ? 'flank' : C.blind > RIVAL_CORNER_BLIND ? 'blind' : 'hurt';
    if (!m.overheated && m.boostGauge > P.TAP_BOOST_COST) queueMechCommand(m, { type: 'TAP' });      // 角から飛び出して、相手へ前ダッシュ（11m の startCornerDash）
    end(P.RIVAL_CORNER_REST * (0.7 + 0.6 * simRandom()));
  }
  return true;
}
