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

function resolvePlayerSubstepCollision(prevX, prevY, prevZ, subDt) {
  const arenaBound = ARENA_HALF - 2.45;
  if (mech.pos.x < -arenaBound) { mech.pos.x = -arenaBound; if (mech.vel.x < 0) mech.vel.x = 0; }
  if (mech.pos.x > arenaBound)  { mech.pos.x = arenaBound;  if (mech.vel.x > 0) mech.vel.x = 0; }
  if (mech.pos.z < -arenaBound) { mech.pos.z = -arenaBound; if (mech.vel.z < 0) mech.vel.z = 0; }
  if (mech.pos.z > arenaBound)  { mech.pos.z = arenaBound;  if (mech.vel.z > 0) mech.vel.z = 0; }

  const refFootY = Math.max(mech.pos.y, prevY);
  const nextGroundY = getFootprintGroundHeightAt(mech.pos.x, mech.pos.z, 0.78);
  if (nextGroundY > refFootY + MAX_GROUND_STEP_UP) {
    const gxOnly = getFootprintGroundHeightAt(mech.pos.x, prevZ, 0.78);
    const gzOnly = getFootprintGroundHeightAt(prevX, mech.pos.z, 0.78);
    if (gxOnly <= refFootY + MAX_GROUND_STEP_UP) {
      mech.pos.z = prevZ;
      mech.vel.z = 0;
    } else if (gzOnly <= refFootY + MAX_GROUND_STEP_UP) {
      mech.pos.x = prevX;
      mech.vel.x = 0;
    } else {
      mech.pos.x = prevX;
      mech.pos.z = prevZ;
      mech.vel.x = 0;
      mech.vel.z = 0;
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (mech.pos.y >= obs.topY - 1e-4) continue;
      if (mech.pos.y + 2.2 < obs.baseY - 0.1) continue;

      const minX = obs.x - obs.halfW - MECH_RADIUS;
      const maxX = obs.x + obs.halfW + MECH_RADIUS;
      const minZ = obs.z - obs.halfD - MECH_RADIUS;
      const maxZ = obs.z + obs.halfD + MECH_RADIUS;

      if (mech.pos.x > minX && mech.pos.x < maxX && mech.pos.z > minZ && mech.pos.z < maxZ) {
        const wasOverRoof =
          prevX >= minX - 0.04 && prevX <= maxX + 0.04 &&
          prevZ >= minZ - 0.04 && prevZ <= maxZ + 0.04 &&
          prevY >= obs.topY - 0.10;
        const canStepOntoRoof =
          prevY >= obs.topY - ROOF_STEP_LIP &&
          mech.pos.y >= obs.topY - ROOF_STEP_LIP &&
          mech.vel.y <= 2.0;

        if (wasOverRoof || canStepOntoRoof) {
          if (!mech.isGrounded && mech.vel.y < 0) {
            mech.landingImpactVy = Math.max(mech.landingImpactVy, -mech.vel.y);
          }
          mech.pos.y = obs.topY;
          if (mech.vel.y < 0) mech.vel.y = 0;
          mech.isGrounded = true;
          mech.airBrakeActive = false;
          mech.airBrakeTimer = 0;
          mech.airBrakeRamp = 0;
          applyLandingLongTapInertiaDamping();
          if (mech.state === 'JUMP') {
            mech.state = 'IDLE';
            mech.boostSource = 'NONE';
          }
          continue;
        }

        let tX = -Infinity;
        let sideX = 0;
        if (prevX <= minX + 1e-5 && mech.pos.x > minX) {
          tX = (minX - prevX) / Math.max(1e-6, mech.pos.x - prevX);
          sideX = -1;
        } else if (prevX >= maxX - 1e-5 && mech.pos.x < maxX) {
          tX = (prevX - maxX) / Math.max(1e-6, prevX - mech.pos.x);
          sideX = 1;
        }

        let tZ = -Infinity;
        let sideZ = 0;
        if (prevZ <= minZ + 1e-5 && mech.pos.z > minZ) {
          tZ = (minZ - prevZ) / Math.max(1e-6, mech.pos.z - prevZ);
          sideZ = -1;
        } else if (prevZ >= maxZ - 1e-5 && mech.pos.z < maxZ) {
          tZ = (prevZ - maxZ) / Math.max(1e-6, prevZ - mech.pos.z);
          sideZ = 1;
        }

        if (sideX !== 0 || sideZ !== 0) {
          if (tX >= tZ) {
            mech.pos.x = sideX < 0 ? minX : maxX;
            if (sideX < 0 && mech.vel.x > 0) mech.vel.x = 0;
            if (sideX > 0 && mech.vel.x < 0) mech.vel.x = 0;
          } else {
            mech.pos.z = sideZ < 0 ? minZ : maxZ;
            if (sideZ < 0 && mech.vel.z > 0) mech.vel.z = 0;
            if (sideZ > 0 && mech.vel.z < 0) mech.vel.z = 0;
          }
        } else {
          const penLeft = mech.pos.x - minX;
          const penRight = maxX - mech.pos.x;
          const penTop = mech.pos.z - minZ;
          const penBottom = maxZ - mech.pos.z;
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) {
            mech.pos.x = minX;
            if (mech.vel.x > 0) mech.vel.x = 0;
          } else if (minPen === penRight) {
            mech.pos.x = maxX;
            if (mech.vel.x < 0) mech.vel.x = 0;
          } else if (minPen === penTop) {
            mech.pos.z = minZ;
            if (mech.vel.z > 0) mech.vel.z = 0;
          } else {
            mech.pos.z = maxZ;
            if (mech.vel.z < 0) mech.vel.z = 0;
          }
        }
      }
    }

    mech.pos.x = THREE.MathUtils.clamp(mech.pos.x, -arenaBound, arenaBound);
    mech.pos.z = THREE.MathUtils.clamp(mech.pos.z, -arenaBound, arenaBound);
  }

  const hardFloorY = getFootprintGroundHeightAt(mech.pos.x, mech.pos.z, 0.78);
  if (mech.pos.y < hardFloorY) {
    mech.pos.y = hardFloorY;
    if (mech.vel.y < 0) {
      if (!mech.isGrounded) {
        mech.landingImpactVy = Math.max(mech.landingImpactVy, -mech.vel.y);
      }
      mech.vel.y = 0;
      mech.isGrounded = true;
      mech.airBrakeActive = false;
      mech.airBrakeTimer = 0;
      mech.airBrakeRamp = 0;
      applyLandingLongTapInertiaDamping();
    }
  }

  const supportY = getSupportHeightAt(mech.pos.x, mech.pos.z, mech.pos.y, prevY);
  if (mech.isGrounded) {
    if (supportY >= mech.pos.y) {
      mech.pos.y = supportY;
      mech.vel.y = 0;
    } else if (mech.pos.y - supportY > 0.55) {
      mech.isGrounded = false;
    } else {
      mech.pos.y += (supportY - mech.pos.y) * (1.0 - Math.exp(-22.0 * subDt));
      if (mech.pos.y < supportY) mech.pos.y = supportY;
      mech.vel.y = 0;
    }
  } else if (mech.pos.y <= supportY + 0.04 && mech.vel.y <= 0) {
    mech.landingImpactVy = Math.max(mech.landingImpactVy, -mech.vel.y);
    mech.pos.y = supportY;
    mech.vel.y = 0;
    mech.isGrounded = true;
    mech.airBrakeActive = false;
    mech.airBrakeTimer = 0;
    mech.airBrakeRamp = 0;
    applyLandingLongTapInertiaDamping();
    if (mech.state === 'JUMP') {
      mech.state = 'IDLE';
      mech.boostSource = 'NONE';
    }
  }
}

function computeDetourWaypoints(startPos, endPos) {
  const pad = MECH_RADIUS + 0.75;
  const cornerMargin = MECH_RADIUS + 1.15;

  let standingObs = null;
  let bestTopY = -Infinity;
  for (const obs of obstacles) {
    if (
      mech.pos.y >= obs.topY - 0.35 &&
      obs.topY > bestTopY &&
      startPos.x >= obs.x - obs.halfW - MECH_RADIUS &&
      startPos.x <= obs.x + obs.halfW + MECH_RADIUS &&
      startPos.z >= obs.z - obs.halfD - MECH_RADIUS &&
      startPos.z <= obs.z + obs.halfD + MECH_RADIUS
    ) {
      standingObs = obs;
      bestTopY = obs.topY;
    }
  }
  const roofClearY = standingObs ? mech.pos.y : null;

  let anchors = [];
  if (segmentClearOfObstacles2D(startPos.x, startPos.z, endPos.x, endPos.z, pad, standingObs, roofClearY)) {
    anchors = [
      new THREE.Vector3(startPos.x, startPos.y, startPos.z),
      new THREE.Vector3(endPos.x, endPos.y, endPos.z)
    ];
  } else {
    const boundMinX = Math.min(startPos.x, endPos.x) - 68;
    const boundMaxX = Math.max(startPos.x, endPos.x) + 68;
    const boundMinZ = Math.min(startPos.z, endPos.z) - 68;
    const boundMaxZ = Math.max(startPos.z, endPos.z) + 68;

    const nodes = [
      { x: startPos.x, z: startPos.z },
      { x: endPos.x, z: endPos.z }
    ];
    for (const obs of obstacles) {
      if (obs === standingObs) continue;
      if (roofClearY !== null && obs.topY <= roofClearY + 0.35) continue;
      if (
        obs.x + obs.halfW < boundMinX || obs.x - obs.halfW > boundMaxX ||
        obs.z + obs.halfD < boundMinZ || obs.z - obs.halfD > boundMaxZ
      ) {
        continue;
      }
      const corners = [
        { x: obs.x - obs.halfW - cornerMargin, z: obs.z - obs.halfD - cornerMargin },
        { x: obs.x + obs.halfW + cornerMargin, z: obs.z - obs.halfD - cornerMargin },
        { x: obs.x - obs.halfW - cornerMargin, z: obs.z + obs.halfD + cornerMargin },
        { x: obs.x + obs.halfW + cornerMargin, z: obs.z + obs.halfD + cornerMargin }
      ];
      for (const c of corners) {
        if (
          Math.abs(c.x) < ARENA_HALF - 2.5 &&
          Math.abs(c.z) < ARENA_HALF - 2.5 &&
          !pointCollidesObstacle2D(c.x, c.z, MECH_RADIUS + 0.3, standingObs, roofClearY)
        ) {
          nodes.push(c);
        }
      }
    }

    const n = nodes.length;
    const gScore = new Float64Array(n).fill(Infinity);
    const fScore = new Float64Array(n).fill(Infinity);
    const cameFrom = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const open = [0];

    gScore[0] = 0;
    fScore[0] = Math.hypot(nodes[1].x - nodes[0].x, nodes[1].z - nodes[0].z);

    let found = false;
    while (open.length > 0) {
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (fScore[open[i]] < fScore[open[bestIdx]]) bestIdx = i;
      }
      const cur = open.splice(bestIdx, 1)[0];
      if (cur === 1) {
        found = true;
        break;
      }
      closed[cur] = 1;

      for (let next = 0; next < n; next++) {
        if (closed[next] || next === cur) continue;
        const d = Math.hypot(nodes[next].x - nodes[cur].x, nodes[next].z - nodes[cur].z);
        if (d < 0.05) continue;
        const edgePad = (cur === 0 || next === 1) ? (MECH_RADIUS + 0.42) : pad;
        if (!segmentClearOfObstacles2D(nodes[cur].x, nodes[cur].z, nodes[next].x, nodes[next].z, edgePad, standingObs, roofClearY)) {
          continue;
        }
        const tentativeG = gScore[cur] + d;
        if (tentativeG < gScore[next]) {
          cameFrom[next] = cur;
          gScore[next] = tentativeG;
          fScore[next] = tentativeG + Math.hypot(nodes[1].x - nodes[next].x, nodes[1].z - nodes[next].z);
          if (!open.includes(next)) open.push(next);
        }
      }
    }

    if (found) {
      let c = 1;
      while (c !== -1) {
        const ay = c === 0 ? startPos.y : (c === 1 ? endPos.y : getGroundHeightAt(nodes[c].x, nodes[c].z));
        anchors.push(new THREE.Vector3(nodes[c].x, ay, nodes[c].z));
        c = cameFrom[c];
      }
      anchors.reverse();
    } else {
      anchors = [
        new THREE.Vector3(startPos.x, startPos.y, startPos.z),
        new THREE.Vector3(endPos.x, endPos.y, endPos.z)
      ];
    }

    if (anchors.length > 2) {
      const pruned = [anchors[0]];
      let idx = 0;
      while (idx < anchors.length - 1) {
        let farthest = idx + 1;
        for (let j = anchors.length - 1; j > idx + 1; j--) {
          if (segmentClearOfObstacles2D(anchors[idx].x, anchors[idx].z, anchors[j].x, anchors[j].z, pad, standingObs, roofClearY)) {
            farthest = j;
            break;
          }
        }
        pruned.push(anchors[farthest]);
        idx = farthest;
      }
      anchors = pruned;
    }
  }

  const tangents = [];
  const initSpeed = Math.hypot(mech.vel.x, mech.vel.z);
  for (let i = 0; i < anchors.length; i++) {
    if (i === 0) {
      const toNext = new THREE.Vector3(anchors[1].x - anchors[0].x, 0, anchors[1].z - anchors[0].z);
      const segLen = Math.max(1.0, toNext.length());
      const segDir = toNext.clone().normalize();
      if (initSpeed > 1.8) {
        const velDir = new THREE.Vector3(mech.vel.x, 0, mech.vel.z).normalize();
        const inertiaWeight = THREE.MathUtils.clamp((initSpeed - 1.5) / 18.0, 0.25, 0.92);
        const blended = velDir.multiplyScalar(inertiaWeight).addScaledVector(segDir, 1.0 - inertiaWeight * 0.55).normalize();
        tangents.push(blended.multiplyScalar(Math.min(segLen * 0.85, initSpeed * 0.55)));
      } else {
        tangents.push(segDir.multiplyScalar(segLen * 0.55));
      }
    } else if (i === anchors.length - 1) {
      const fromPrev = new THREE.Vector3(anchors[i].x - anchors[i - 1].x, 0, anchors[i].z - anchors[i - 1].z);
      tangents.push(fromPrev.multiplyScalar(0.55));
    } else {
      const vIn = new THREE.Vector3(anchors[i].x - anchors[i - 1].x, 0, anchors[i].z - anchors[i - 1].z);
      const vOut = new THREE.Vector3(anchors[i + 1].x - anchors[i].x, 0, anchors[i + 1].z - anchors[i].z);
      const lenIn = Math.max(0.5, vIn.length());
      const lenOut = Math.max(0.5, vOut.length());
      const avgDir = vIn.normalize().add(vOut.normalize());
      if (avgDir.lengthSq() < 1e-4) avgDir.set(1, 0, 0);
      avgDir.normalize();
      tangents.push(avgDir.multiplyScalar(Math.min(lenIn, lenOut) * 0.65));
    }
  }

  const curvePoints = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const p0 = anchors[i];
    const p1 = anchors[i + 1];
    const segDist = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    const steps = Math.max(4, Math.min(18, Math.ceil(segDist / 2.6)));

    let tScale = 1.0;
    let segmentSamples = [];
    for (let attempt = 0; attempt < 4; attempt++) {
      const m0 = tangents[i].clone().multiplyScalar(tScale);
      const m1 = tangents[i + 1].clone().multiplyScalar(tScale);
      segmentSamples = [];
      let collides = false;
      let prevPt = p0;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const t2 = t * t;
        const t3 = t2 * t;
        const h00 = 2 * t3 - 3 * t2 + 1;
        const h10 = t3 - 2 * t2 + t;
        const h01 = -2 * t3 + 3 * t2;
        const h11 = t3 - t2;

        const px = THREE.MathUtils.clamp(h00 * p0.x + h10 * m0.x + h01 * p1.x + h11 * m1.x, -ARENA_HALF + 2.2, ARENA_HALF - 2.2);
        const pz = THREE.MathUtils.clamp(h00 * p0.z + h10 * m0.z + h01 * p1.z + h11 * m1.z, -ARENA_HALF + 2.2, ARENA_HALF - 2.2);
        const sampleY = standingObs &&
          px >= standingObs.x - standingObs.halfW &&
          px <= standingObs.x + standingObs.halfW &&
          pz >= standingObs.z - standingObs.halfD &&
          pz <= standingObs.z + standingObs.halfD
            ? standingObs.topY
            : getGroundHeightAt(px, pz);
        const pt = new THREE.Vector3(px, sampleY, pz);

        if (
          pointCollidesObstacle2D(pt.x, pt.z, MECH_RADIUS + 0.25, standingObs, roofClearY) ||
          !segmentClearOfObstacles2D(prevPt.x, prevPt.z, pt.x, pt.z, MECH_RADIUS + 0.22, standingObs, roofClearY)
        ) {
          collides = true;
          break;
        }
        segmentSamples.push(pt);
        prevPt = pt;
      }
      if (!collides) break;
      tScale *= 0.45;
      if (attempt === 3) {
        segmentSamples = [];
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const lx = THREE.MathUtils.lerp(p0.x, p1.x, t);
          const lz = THREE.MathUtils.lerp(p0.z, p1.z, t);
          const ly = standingObs &&
            lx >= standingObs.x - standingObs.halfW &&
            lx <= standingObs.x + standingObs.halfW &&
            lz >= standingObs.z - standingObs.halfD &&
            lz <= standingObs.z + standingObs.halfD
              ? standingObs.topY
              : getGroundHeightAt(lx, lz);
          segmentSamples.push(new THREE.Vector3(lx, ly, lz));
        }
      }
    }
    for (const pt of segmentSamples) {
      curvePoints.push(pt);
    }
  }
  return curvePoints;
}

function clearAutoRoute() {
  mech.routeWaypoints = [];
  mech.routeTargetObstacle = null;
  mech.routeInitialBoostUsed = false;
  mech.autoMoveStuckTimer = 0;
  routeLine.visible = false;
  targetRing.visible = false;
  setHighlightedObstacle(null);
}

const tapRaycaster = new THREE.Raycaster();

function resolveLongPressDestination(clientX, clientY) {
  if (!mech.isGrounded) return null;

  const rect = threeCanvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  tapRaycaster.setFromCamera(ndc, camera);
  tapRaycaster.far = 360;

  const wallHits = tapRaycaster.intersectObjects(raycastWalls, false);
  const wallHit = wallHits.length > 0 ? wallHits[0] : null;

  let floorHit = null;
  if (voxelTerrain.enabled) {
    floorHit = raycastVoxelTerrain(tapRaycaster.ray, 340);
  } else if (floorRaycastTargets.length > 0) {
    const fHits = tapRaycaster.intersectObjects(floorRaycastTargets, false);
    if (fHits.length > 0) floorHit = fHits[0];
  }

  let dest = null;
  let coverObs = null;

  if (wallHit && (!floorHit || wallHit.distance <= floorHit.distance + 0.5)) {
    const hit = wallHit;
    const obs = hit.object.userData.obstacle;
    if (obs) {
      const worldNormal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      const isStandingOnThisObs =
        !obs.isWaistHigh &&
        mech.pos.y >= obs.topY - 0.45 &&
        mech.pos.x >= obs.x - obs.halfW - MECH_RADIUS - 0.5 &&
        mech.pos.x <= obs.x + obs.halfW + MECH_RADIUS + 0.5 &&
        mech.pos.z >= obs.z - obs.halfD - MECH_RADIUS - 0.5 &&
        mech.pos.z <= obs.z + obs.halfD + MECH_RADIUS + 0.5;

      if (isStandingOnThisObs && worldNormal.y > 0.7) {
        const rx = THREE.MathUtils.clamp(hit.point.x, obs.x - obs.halfW + 0.8, obs.x + obs.halfW - 0.8);
        const rz = THREE.MathUtils.clamp(hit.point.z, obs.z - obs.halfD + 0.8, obs.z + obs.halfD - 0.8);
        dest = new THREE.Vector3(rx, obs.topY, rz);
        coverObs = null;
      } else {
        coverObs = obs;
        const standOff = MECH_RADIUS + 0.55;
        const dxMech = mech.pos.x - obs.x;
        const dzMech = mech.pos.z - obs.z;
        const nx = Math.abs(worldNormal.x);
        const nz = Math.abs(worldNormal.z);

        let cx = hit.point.x;
        let cz = hit.point.z;

        if (nx > 0.5 || nz > 0.5) {
          if (nx >= nz) {
            const sideSign = worldNormal.x * dxMech >= 0 ? Math.sign(worldNormal.x || dxMech || 1) : Math.sign(dxMech || 1);
            cx = obs.x + sideSign * (obs.halfW + standOff);
            cz = THREE.MathUtils.clamp(hit.point.z, obs.z - obs.halfD + 0.5, obs.z + obs.halfD - 0.5);
          } else {
            const sideSign = worldNormal.z * dzMech >= 0 ? Math.sign(worldNormal.z || dzMech || 1) : Math.sign(dzMech || 1);
            cz = obs.z + sideSign * (obs.halfD + standOff);
            cx = THREE.MathUtils.clamp(hit.point.x, obs.x - obs.halfW + 0.5, obs.x + obs.halfW - 0.5);
          }
        } else {
          const relX = Math.abs(dxMech) / Math.max(0.5, obs.halfW);
          const relZ = Math.abs(dzMech) / Math.max(0.5, obs.halfD);
          if (relX > relZ) {
            const sideSign = dxMech >= 0 ? 1 : -1;
            cx = obs.x + sideSign * (obs.halfW + standOff);
            cz = THREE.MathUtils.clamp(hit.point.z, obs.z - obs.halfD + 0.5, obs.z + obs.halfD - 0.5);
          } else {
            const sideSign = dzMech >= 0 ? 1 : -1;
            cz = obs.z + sideSign * (obs.halfD + standOff);
            cx = THREE.MathUtils.clamp(hit.point.x, obs.x - obs.halfW + 0.5, obs.x + obs.halfW - 0.5);
          }
        }

        const clampedX = THREE.MathUtils.clamp(cx, -ARENA_HALF + 2.5, ARENA_HALF - 2.5);
        const clampedZ = THREE.MathUtils.clamp(cz, -ARENA_HALF + 2.5, ARENA_HALF - 2.5);
        const coverDestY = obs.isRooftopPart
          ? Math.max(getGroundHeightAt(clampedX, clampedZ), obs.baseY + 0.05)
          : getGroundHeightAt(clampedX, clampedZ);
        dest = new THREE.Vector3(clampedX, coverDestY, clampedZ);
      }
    }
  } else if (floorHit) {
    const p = floorHit.point;
    const fx = THREE.MathUtils.clamp(p.x, -ARENA_HALF + 2.5, ARENA_HALF - 2.5);
    const fz = THREE.MathUtils.clamp(p.z, -ARENA_HALF + 2.5, ARENA_HALF - 2.5);
    dest = new THREE.Vector3(fx, getGroundHeightAt(fx, fz), fz);
    for (const obs of obstacles) {
      if (obs.isRooftopPart) continue;
      const minX = obs.x - obs.halfW - MECH_RADIUS;
      const maxX = obs.x + obs.halfW + MECH_RADIUS;
      const minZ = obs.z - obs.halfD - MECH_RADIUS;
      const maxZ = obs.z + obs.halfD + MECH_RADIUS;
      if (dest.x > minX && dest.x < maxX && dest.z > minZ && dest.z < maxZ) {
        const penLeft = dest.x - minX;
        const penRight = maxX - dest.x;
        const penTop = dest.z - minZ;
        const penBottom = maxZ - dest.z;
        const minPen = Math.min(penLeft, penRight, penTop, penBottom);
        if (minPen === penLeft) dest.x = minX;
        else if (minPen === penRight) dest.x = maxX;
        else if (minPen === penTop) dest.z = minZ;
        else dest.z = maxZ;
      }
    }
    dest.y = getGroundHeightAt(dest.x, dest.z);
  }

  if (!dest) return null;
  const dist = Math.hypot(dest.x - mech.pos.x, dest.z - mech.pos.z);
  if (dist < 1.2) return null;

  // ポイント移動システムはオミット（カバー対象＝遮蔽物移動のみ成立）
  if (!coverObs) return null;

  return {
    dest,
    coverObs,
    dist,
    type: 'COVER'
  };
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

function triggerAirInertiaCancel(clientX = null, clientY = null, isInitialTrigger = false) {
  if (mech.isDestroyed || mech.isGrounded) return false;
  clearAutoRoute();

  const wasAlreadyActive = mech.airBrakeActive && mech.airBrakeTimer > 0.04;
  mech.airBrakeActive = true;
  mech.airBrakeTimer = 0.26;

  const corePos = mech.pos.clone().add(new THREE.Vector3(0, TORSO_CORE_Y, 0));

  if (!wasAlreadyActive || isInitialTrigger) {
    MechAudio.playBoost(false);
    spawnParticles(corePos, new THREE.Vector3(-mech.vel.x * 0.22, 0, -mech.vel.z * 0.22), bmHex('sky-400'), 6, 2.8);
    showActionFeedback('AIR BRAKE 逆噴射水平慣性相殺', bmCss('sky-400'));
    if (clientX !== null && clientY !== null && isInitialTrigger) {
      recordTapViz(clientX, clientY, bmCss('sky-400'), 'BRAKE');
    }
  } else if (mech.airBrakeParticleTimer <= 0) {
    mech.airBrakeParticleTimer = 0.11;
    spawnParticles(corePos, new THREE.Vector3(-mech.vel.x * 0.18, 0, -mech.vel.z * 0.18), bmHex('sky-300'), 2, 2.0);
  }

  return {
    type: 'BRAKE',
    dist: Math.hypot(mech.vel.x, mech.vel.z) * 0.45
  };
}

function handleLongPressDestination(clientX, clientY) {
  if (!mech.isGrounded) {
    clearAutoRoute();
    return triggerAirInertiaCancel(clientX, clientY, true);
  }

  const resolved = resolveLongPressDestination(clientX, clientY);
  if (!resolved) return false;

  const { dest, coverObs } = resolved;

  mech.routeWaypoints = computeDetourWaypoints(mech.pos, dest);
  mech.routeTargetObstacle = coverObs;
  mech.routeInitialBoostUsed = false;
  mech.autoMoveStuckTimer = 0;
  mech.autoMoveLastPos.copy(mech.pos);
  mech.state = 'AUTO_MOVE';
  mech.boostSource = 'NONE';
  mech.stateTimer = 0;

  const firstDir = new THREE.Vector3(mech.routeWaypoints[0].x - mech.pos.x, 0, mech.routeWaypoints[0].z - mech.pos.z);
  if (firstDir.lengthSq() > 0.01) {
    firstDir.normalize();
    consumeBoost(12);
    const boostMul = getBoostThrustMultiplier();
    mech.vel.x += firstDir.x * 16.0 * boostMul;
    mech.vel.z += firstDir.z * 16.0 * boostMul;
    kickSpringCamera(0, 0, 5.5 * boostMul);
    mech.routeInitialBoostUsed = true;
  }

  setHighlightedObstacle(coverObs);
  targetRing.position.set(dest.x, dest.y + 0.14, dest.z);
  targetRing.visible = true;

  const linePts = [new THREE.Vector3(mech.pos.x, mech.pos.y + 0.24, mech.pos.z)];
  for (const wp of mech.routeWaypoints) {
    linePts.push(new THREE.Vector3(wp.x, wp.y + 0.24, wp.z));
  }
  routeLine.geometry.dispose();
  routeLine.geometry = new THREE.BufferGeometry().setFromPoints(linePts);
  routeLine.visible = true;

  MechAudio.playUiClick();
  showActionFeedback(
    coverObs ? 'カバー移動ルート設定（手前面へ回避カーブ展開）' : 'ポイント移動ルート設定（障害物回避カーブ）',
    coverObs ? bmCss('emerald-400') : bmCss('sky-400')
  );
  return resolved;
}
