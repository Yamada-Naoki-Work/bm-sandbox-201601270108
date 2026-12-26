// ============================================================================
// 10-movement-routing.js
// 入力状態・自機衝突解決・自動ルート・長押し移動
// 主な定義: LONG_TAP_DURATION, LONG_TAP_GAUGE_DELAY, LONG_TAP_MAX_DRIFT, LONG_TAP_MAX_TRAVEL, input, longTapPulse, isStationaryLongTapCandidate, … (+12)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// 長押しの閾値。タップ・フリック・スワイプの判別は 19b-finger-profile.js の createGesture〜gestureUp
// 値は js/19b-finger-profile.js（標準の値、または「指の癖に合わせる」で調整したこの端末の値）。applyFingerParams で入れ替える
let LONG_TAP_DURATION = FINGER_DEFAULTS.holdMs;
let LONG_TAP_GAUGE_DELAY = 210;
let LONG_TAP_MAX_DRIFT = FINGER_DEFAULTS.holdDrift;
let LONG_TAP_MAX_TRAVEL = FINGER_DEFAULTS.holdTravel;   // 指の細かい震えの合計（px）。位置のずれは LONG_TAP_MAX_DRIFT で見るので、震えだけで長押しが切れないよう広めにする
let activeFingerParams = FINGER_DEFAULTS;

function applyFingerParams(P) {
  if (P === activeFingerParams) return;
  activeFingerParams = P;
  LONG_TAP_DURATION = P.holdMs; LONG_TAP_GAUGE_DELAY = Math.round(P.holdMs * 210 / 460);
  LONG_TAP_MAX_DRIFT = P.holdDrift; LONG_TAP_MAX_TRAVEL = P.holdTravel;
}

const input = {
  active: false,
  pointerId: null,
  mode: 'IDLE',
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  startTime: 0,
  lastMoveTime: 0,
  movedMs: 0, moveTick: 0, moveX: 0, moveY: 0,   // 指を動かし続けている時間（ミリ秒）と、その計算用（12-touch-input.js の trackFingerMoving）
  velX: 0, velY: 0, velTime: 0, velDx: 0, velDy: 0,   // 指の速さ（px/秒。直近をならしたもの）と、その計算用
  totalTravel: 0,
  stableSwipeAccum: 0,   // 安定射撃モード中、ロックオンを外すまでの指の移動量（px）
  deferredDx: 0,
  deferredDy: 0,
  g: null,               // 判定の状態（19b-finger-profile.js の createGesture）
  swipeYaw: 0, aimYaw: 0, aimPitch: 0,   // スワイプの前の機体の向きと、この指で回した視点の合計（フリックだったときに戻す）
  longTapFired: false,
  longTapPreview: null
};

let longTapPulse = null;

function isStationaryLongTapCandidate(now) {
  if (!input.active || input.longTapFired) return false;
  if (input.mode !== 'PENDING' && input.mode !== 'LONG_TAP') return false;
  const drift = Math.hypot(input.lastX - input.startX, input.lastY - input.startY);
  if (drift >= LONG_TAP_MAX_DRIFT || input.totalTravel > LONG_TAP_MAX_TRAVEL) return false;
  if (input.mode === 'LONG_TAP') return true;
  return (now - input.startTime) >= LONG_TAP_GAUGE_DELAY;
}

const MAX_GROUND_STEP_UP = 1.25;
const ROOF_STEP_LIP = 0.32;

const MECH_HEAD_Y = 2.2 * MESSIAH_SIZE;   // 頭上の障害物に当たる高さ（m）
function resolvePlayerSubstepCollision(prevX, prevY, prevZ, subDt, m = mech) {
  const arenaBound = ARENA_HALF - 2.45;
  if (ARENA_CIRCLE) {
    // 円形のマップ: 外へ出たら円の内側へ戻し、外向きの速さを消す（円に沿って滑る）
    const r = Math.hypot(m.pos.x, m.pos.z);
    if (r > arenaBound) {
      const nx = m.pos.x / r, nz = m.pos.z / r;
      m.pos.x = nx * arenaBound; m.pos.z = nz * arenaBound;
      const vOut = m.vel.x * nx + m.vel.z * nz;
      if (vOut > 0) noteCrashContact(m, -nx, -nz, vOut, nx * (arenaBound + MECH_RADIUS), m.pos.y + MESSIAH_CORE_Y, nz * (arenaBound + MECH_RADIUS));   // マップの外周の壁
      if (vOut > 0) { m.vel.x -= vOut * nx; m.vel.z -= vOut * nz; }
    }
  } else {
    const wy = m.pos.y + MESSIAH_CORE_Y, wall = arenaBound + MECH_RADIUS;   // マップの外周の壁（衝突ダメージの判定）
    if (m.pos.x < -arenaBound) { if (m.vel.x < 0) noteCrashContact(m, 1, 0, -m.vel.x, -wall, wy, m.pos.z); m.pos.x = -arenaBound; if (m.vel.x < 0) m.vel.x = 0; }
    if (m.pos.x > arenaBound)  { if (m.vel.x > 0) noteCrashContact(m, -1, 0, m.vel.x, wall, wy, m.pos.z); m.pos.x = arenaBound;  if (m.vel.x > 0) m.vel.x = 0; }
    if (m.pos.z < -arenaBound) { if (m.vel.z < 0) noteCrashContact(m, 0, 1, -m.vel.z, m.pos.x, wy, -wall); m.pos.z = -arenaBound; if (m.vel.z < 0) m.vel.z = 0; }
    if (m.pos.z > arenaBound)  { if (m.vel.z > 0) noteCrashContact(m, 0, -1, m.vel.z, m.pos.x, wy, wall); m.pos.z = arenaBound;  if (m.vel.z > 0) m.vel.z = 0; }
  }

  const refFootY = Math.max(m.pos.y, prevY);      // 登れるのは、足元から MAX_GROUND_STEP_UP まで
  const nextGroundY = getFootprintGroundHeightAt(m.pos.x, m.pos.z, UNIT_FOOT_RADIUS * MESSIAH_SIZE);
  if (nextGroundY > refFootY + MAX_GROUND_STEP_UP) {
    const gxOnly = getFootprintGroundHeightAt(m.pos.x, prevZ, UNIT_FOOT_RADIUS * MESSIAH_SIZE);
    const gzOnly = getFootprintGroundHeightAt(prevX, m.pos.z, UNIT_FOOT_RADIUS * MESSIAH_SIZE);
    if (gxOnly <= refFootY + MAX_GROUND_STEP_UP) {
      m.pos.z = prevZ;
      m.vel.z = 0;
    } else if (gzOnly <= refFootY + MAX_GROUND_STEP_UP) {
      m.pos.x = prevX;
      m.vel.x = 0;
    } else {
      m.pos.x = prevX;
      m.pos.z = prevZ;
      m.vel.x = 0;
      m.vel.z = 0;
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (m.pos.y >= obs.topY - 1e-4) continue;
      if (m.vault && m.vault.obs === obs && isMechVaultClimbing(m)) continue;      // 乗り越えの登り（11l-vault.js）
      if (m.pos.y + MECH_HEAD_Y < obs.baseY - 0.1) continue;

      const minX = obs.x - obs.halfW - MECH_RADIUS;
      const maxX = obs.x + obs.halfW + MECH_RADIUS;
      const minZ = obs.z - obs.halfD - MECH_RADIUS;
      const maxZ = obs.z + obs.halfD + MECH_RADIUS;

      if (m.pos.x > minX && m.pos.x < maxX && m.pos.z > minZ && m.pos.z < maxZ) {
        // 頭上の障害物の下から跳んで当たった: 頭をぶつけて止まる（横へ押し出さない）
        if (obs.passUnder && prevY + MECH_HEAD_Y <= obs.baseY + 0.05 && prevX > minX - 0.02 && prevX < maxX + 0.02 && prevZ > minZ - 0.02 && prevZ < maxZ + 0.02) {
          m.pos.y = Math.min(m.pos.y, obs.baseY - MECH_HEAD_Y);
          if (m.vel.y > 0) m.vel.y = 0;
          continue;
        }
        const wasOverRoof =
          prevX >= minX - 0.04 && prevX <= maxX + 0.04 &&
          prevZ >= minZ - 0.04 && prevZ <= maxZ + 0.04 &&
          prevY >= obs.topY - 0.10;
        const canStepOntoRoof =
          prevY >= obs.topY - ROOF_STEP_LIP &&
          m.pos.y >= obs.topY - ROOF_STEP_LIP &&
          m.vel.y <= 2.0;

        if (wasOverRoof || canStepOntoRoof) {
          if (!m.isGrounded && m.vel.y < 0) {
            m.landingImpactVy = Math.max(m.landingImpactVy, -m.vel.y);
          }
          m.pos.y = obs.topY;
          if (m.vel.y < 0) m.vel.y = 0;
          m.isGrounded = true;
          endJumpOnLanding(m);
          continue;
        }

        let tX = -Infinity;
        let sideX = 0;
        if (prevX <= minX + 1e-5 && m.pos.x > minX) {
          tX = (minX - prevX) / Math.max(1e-6, m.pos.x - prevX);
          sideX = -1;
        } else if (prevX >= maxX - 1e-5 && m.pos.x < maxX) {
          tX = (prevX - maxX) / Math.max(1e-6, prevX - m.pos.x);
          sideX = 1;
        }

        let tZ = -Infinity;
        let sideZ = 0;
        if (prevZ <= minZ + 1e-5 && m.pos.z > minZ) {
          tZ = (minZ - prevZ) / Math.max(1e-6, m.pos.z - prevZ);
          sideZ = -1;
        } else if (prevZ >= maxZ - 1e-5 && m.pos.z < maxZ) {
          tZ = (prevZ - maxZ) / Math.max(1e-6, prevZ - m.pos.z);
          sideZ = 1;
        }

        if (sideX !== 0 || sideZ !== 0) {
          // 衝突ダメージの判定（速さを 0 にする前。11f-crash.js）。面は障害物の外周（機体の半径の内側）
          if (tX >= tZ) noteCrashContact(m, sideX, 0, Math.abs(m.vel.x), sideX < 0 ? obs.x - obs.halfW : obs.x + obs.halfW, m.pos.y + MESSIAH_CORE_Y, m.pos.z);
          else noteCrashContact(m, 0, sideZ, Math.abs(m.vel.z), m.pos.x, m.pos.y + MESSIAH_CORE_Y, sideZ < 0 ? obs.z - obs.halfD : obs.z + obs.halfD);
          if (tX >= tZ) {
            m.pos.x = sideX < 0 ? minX : maxX;
            if (sideX < 0 && m.vel.x > 0) m.vel.x = 0;
            if (sideX > 0 && m.vel.x < 0) m.vel.x = 0;
          } else {
            m.pos.z = sideZ < 0 ? minZ : maxZ;
            if (sideZ < 0 && m.vel.z > 0) m.vel.z = 0;
            if (sideZ > 0 && m.vel.z < 0) m.vel.z = 0;
          }
        } else {
          const penLeft = m.pos.x - minX;
          const penRight = maxX - m.pos.x;
          const penTop = m.pos.z - minZ;
          const penBottom = maxZ - m.pos.z;
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) {
            m.pos.x = minX;
            if (m.vel.x > 0) m.vel.x = 0;
          } else if (minPen === penRight) {
            m.pos.x = maxX;
            if (m.vel.x < 0) m.vel.x = 0;
          } else if (minPen === penTop) {
            m.pos.z = minZ;
            if (m.vel.z > 0) m.vel.z = 0;
          } else {
            m.pos.z = maxZ;
            if (m.vel.z < 0) m.vel.z = 0;
          }
        }
      }
    }

    m.pos.x = THREE.MathUtils.clamp(m.pos.x, -arenaBound, arenaBound);
    m.pos.z = THREE.MathUtils.clamp(m.pos.z, -arenaBound, arenaBound);
  }

  const hardFloorY = getFootprintGroundHeightAt(m.pos.x, m.pos.z, UNIT_FOOT_RADIUS * MESSIAH_SIZE);
  if (m.pos.y < hardFloorY) {
    m.pos.y = hardFloorY;
    if (m.vel.y < 0) {
      if (!m.isGrounded) {
        m.landingImpactVy = Math.max(m.landingImpactVy, -m.vel.y);
      }
      m.vel.y = 0;
      m.isGrounded = true;
      // ここで着地した場合もジャンプ状態を終える（以前は抜けていて、着地後も JUMP のまま残り、
      // 空中の脚の姿勢と浮遊の揺れ（足踏みに見える）が続き、安定射撃モードにも入れなかった）
      endJumpOnLanding(m);
    }
  }

  const supportY = getSupportHeightAt(m.pos.x, m.pos.z, m.pos.y, prevY, false, MESSIAH_SIZE);
  if (m.isGrounded) {
    if (supportY >= m.pos.y) {
      m.pos.y = supportY;
      m.vel.y = 0;
    } else if (m.pos.y - supportY > 0.55) {
      m.isGrounded = false;
    } else {
      m.pos.y += (supportY - m.pos.y) * (1.0 - Math.exp(-22.0 * subDt));
      if (m.pos.y < supportY) m.pos.y = supportY;
      m.vel.y = 0;
    }
  } else if (m.pos.y <= supportY + 0.04 && m.vel.y <= 0 && !isMechVaultClimbing(m)) {      // 乗り越えの途中は、遮蔽物の上面に着地しない（11l-vault.js が降ろす）
    m.landingImpactVy = Math.max(m.landingImpactVy, -m.vel.y);
    m.pos.y = supportY;
    m.vel.y = 0;
    m.isGrounded = true;
    endJumpOnLanding(m);
  }
}

// 着地したらジャンプ状態を終える（着地の判定はいくつかの経路があるので、すべてここを通す）
function endJumpOnLanding(m) {
  if (m.state === 'JUMP') {
    m.state = 'IDLE';
    m.boostSource = 'NONE';
  }
}

const touchViz = {
  active: null,
  tapRipples: [],
  flickTrails: [],
  fadingTrails: []
};

function toCanvasLocal(clientX, clientY) {
  const rect = threeCanvas.getBoundingClientRect();
  return {
    x: clientX - rect.left,
    y: clientY - rect.top
  };
}

function recordTapViz(clientX, clientY, color = bmCss('sky-400'), label = 'TAP') {
  if (!touchVizEnabled) return;
  const pt = toCanvasLocal(clientX, clientY);
  touchViz.tapRipples.push({
    x: pt.x,
    y: pt.y,
    color,
    label,
    life: 0.36,
    maxLife: 0.36,
    maxRadius: 34
  });
}

// 逆噴射スラスターの RETRO コマンドを積む（実行は execRetroThrust）。地上・空中どちらでも使える。
// 長押し中は毎フレーム積まれ、そのあいだ水平方向の慣性を減衰させる
function triggerRetroThrust(clientX = null, clientY = null, isInitialTrigger = false) {
  if (mech.isDestroyed) return false;
  queueMechCommand(mech, {
    type: 'RETRO',
    initial: Boolean(isInitialTrigger),
    ui: (clientX !== null && clientY !== null) ? { x: clientX, y: clientY } : null
  });
  return { type: 'BRAKE' };
}

// 長押しの確定: 逆噴射ブレーキ（地上・空中どちらでも）
function handleLongPressDestination(clientX, clientY) {
  return triggerRetroThrust(clientX, clientY, true);
}
