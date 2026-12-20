// ============================================================================
// 10-movement-routing.js
// 入力状態・自機衝突解決・自動ルート・長押し移動
// 主な定義: LONG_TAP_DURATION, LONG_TAP_GAUGE_DELAY, LONG_TAP_MAX_DRIFT, LONG_TAP_MAX_TRAVEL, TAP_MAX_DIST, FLICK_MIN_DIST, FLICK_MAX_DURATION, FLICK_PAUSE_LIMIT, FLICK_MIN_STRAIGHTNESS, FLICK_MIN_SPEED, SWIPE_STOP_COMMIT_MS, input, longTapPulse, isStationaryLongTapCandidate, … (+13)
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// タップ・フリック・スワイプの判別閾値（慣性パラメータには非干渉）
const LONG_TAP_DURATION = 460;
const LONG_TAP_GAUGE_DELAY = 210;
const LONG_TAP_MAX_DRIFT = 9;
const LONG_TAP_MAX_TRAVEL = 11;
const TAP_MAX_DIST = 14;
const FLICK_MIN_DIST = 18;
const FLICK_MAX_DURATION = 215;
const FLICK_PAUSE_LIMIT = 85;
const FLICK_MIN_STRAIGHTNESS = 0.84;
const FLICK_MIN_SPEED = 0.34;
const SWIPE_STOP_COMMIT_MS = 50;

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
  totalTravel: 0,
  deferredDx: 0,
  deferredDy: 0,
  samples: [],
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

function applyLandingLongTapInertiaDamping() {
  const isLongTapState = isStationaryLongTapCandidate(performance.now());
  if (!isLongTapState) return false;

  mech.vel.x *= 0.08;
  mech.vel.z *= 0.08;
  if (Math.hypot(mech.vel.x, mech.vel.z) < 0.45) {
    mech.vel.x = 0;
    mech.vel.z = 0;
  }
  springCam.vel.x *= 0.15;
  springCam.vel.z *= 0.15;
  springCam.localLag.x *= 0.25;
  springCam.localLag.z *= 0.25;
  if (mech.state === 'BOOST' || mech.state === 'SLIDE' || mech.state === 'JUMP') {
    mech.state = 'IDLE';
    mech.boostSource = 'NONE';
    mech.stateTimer = 0;
  }
  return true;
}

const MAX_GROUND_STEP_UP = 1.25;
const ROOF_STEP_LIP = 0.32;

function resolvePlayerSubstepCollision(prevX, prevY, prevZ, subDt, m = mech) {
  const arenaBound = ARENA_HALF - 2.45;
  if (m.pos.x < -arenaBound) { m.pos.x = -arenaBound; if (m.vel.x < 0) m.vel.x = 0; }
  if (m.pos.x > arenaBound)  { m.pos.x = arenaBound;  if (m.vel.x > 0) m.vel.x = 0; }
  if (m.pos.z < -arenaBound) { m.pos.z = -arenaBound; if (m.vel.z < 0) m.vel.z = 0; }
  if (m.pos.z > arenaBound)  { m.pos.z = arenaBound;  if (m.vel.z > 0) m.vel.z = 0; }

  const refFootY = Math.max(m.pos.y, prevY);
  const nextGroundY = getFootprintGroundHeightAt(m.pos.x, m.pos.z, 0.78);
  if (nextGroundY > refFootY + MAX_GROUND_STEP_UP) {
    const gxOnly = getFootprintGroundHeightAt(m.pos.x, prevZ, 0.78);
    const gzOnly = getFootprintGroundHeightAt(prevX, m.pos.z, 0.78);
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
      if (m.pos.y + 2.2 < obs.baseY - 0.1) continue;

      const minX = obs.x - obs.halfW - MECH_RADIUS;
      const maxX = obs.x + obs.halfW + MECH_RADIUS;
      const minZ = obs.z - obs.halfD - MECH_RADIUS;
      const maxZ = obs.z + obs.halfD + MECH_RADIUS;

      if (m.pos.x > minX && m.pos.x < maxX && m.pos.z > minZ && m.pos.z < maxZ) {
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
          if (m.isLocal) applyLandingLongTapInertiaDamping();
          if (m.state === 'JUMP') {
            m.state = 'IDLE';
            m.boostSource = 'NONE';
          }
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

  const hardFloorY = getFootprintGroundHeightAt(m.pos.x, m.pos.z, 0.78);
  if (m.pos.y < hardFloorY) {
    m.pos.y = hardFloorY;
    if (m.vel.y < 0) {
      if (!m.isGrounded) {
        m.landingImpactVy = Math.max(m.landingImpactVy, -m.vel.y);
      }
      m.vel.y = 0;
      m.isGrounded = true;
      if (m.isLocal) applyLandingLongTapInertiaDamping();
    }
  }

  const supportY = getSupportHeightAt(m.pos.x, m.pos.z, m.pos.y, prevY);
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
  } else if (m.pos.y <= supportY + 0.04 && m.vel.y <= 0) {
    m.landingImpactVy = Math.max(m.landingImpactVy, -m.vel.y);
    m.pos.y = supportY;
    m.vel.y = 0;
    m.isGrounded = true;
    if (m.isLocal) applyLandingLongTapInertiaDamping();
    if (m.state === 'JUMP') {
      m.state = 'IDLE';
      m.boostSource = 'NONE';
    }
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
