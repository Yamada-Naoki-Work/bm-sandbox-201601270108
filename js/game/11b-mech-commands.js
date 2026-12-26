// ============================================================================
// 11b-mech-commands.js
// 機体への操作コマンド（入力とシミュレーションの境目）
//
//   タッチ入力（12-touch-input.js など）  ──コマンド（ただのデータ）──▶  固定ステップで実行（このファイル）
//
// タッチ入力側は、画面座標・カメラ・実時間を使って「何をしたいか」を決め、queueMechCommand() で機体に積むだけ。
// 機体の状態を変えるのは、updateSimulation の先頭で processMechCommands() が呼ぶ exec* 関数だけにする。
// コマンドは数値と文字列だけのデータなので、そのまま通信で送れる（対人VS では相手の機体にも同じものを積む）。
//   cmd.tick : 実行するステップ番号（simTick）。この番号になるまで実行を待つ
//   cmd.ui   : この端末の画面演出だけに使う情報（タップ位置など）。通信では送らない
//
// コマンドの種類
//   TAP      { }                            前ブースト／近接攻撃（ロック中で近接武器が使えるとき）
//   FLICK    { dx, dy }                     横スライド・ジャンプ・後退・急ブレーキ（指の移動量で判定）
//   AIM      { dYaw, dPitch, reset }        照準の回転（ラジアン）。reset なら溜まっている回転を捨ててから足す
//   RETRO    { initial }                    逆噴射ブレーキ。地上・空中どちらでも水平の慣性を減衰（長押し中は毎フレーム積まれる）
//                                           地上で止まったあとも長押しを続けると安定射撃モードになる（14-simulation.js の updateStableBurstMode）
//   EQUIP    { arm, weapon }                武器の持ち替え
// 主な定義: MAX_QUEUED_COMMANDS, queueMechCommand, processMechCommands, execMechCommand, execTap, execFlick, execAim, execRetroThrust, execEquip, applyLowBoostHop
// ============================================================================
'use strict';

const MAX_QUEUED_COMMANDS = 512;

function queueMechCommand(m, cmd) {
  if (cmd.tick === undefined) cmd.tick = simTick;
  if (m === mech) {   // リプレイ（01b-replay.js）: 記録する。再生中は、記録した命令だけで動かす
    if (replay.on && !replay.sim) return;
    replayNoteCommand(cmd);
  }
  // 対人VS のクライアント: 自機の操作をホストへ送る（照準の回転は送らず、向きそのものを送る。15b-net-match.js）
  if (m.isLocal && netIsClient()) netQueueOutgoingCommand(cmd);
  if (netLog.on && m.isLocal && cmd.type !== 'AIM') netLogEv('Q', cmd.type, cmd.type === 'RETRO' ? (cmd.initial ? 1 : 0) : '');   // 通信ログ（15d-net-log.js）
  if (m.commands.length >= MAX_QUEUED_COMMANDS) m.commands.shift();
  m.commands.push(cmd);
}

// 実行時刻（tick）になったコマンドを、積まれた順に実行する
function processMechCommands(m) {
  if (m.commands.length === 0) return;
  let kept = 0;
  const list = m.commands;
  const ready = [];
  for (let i = 0; i < list.length; i++) {
    if (list[i].tick <= simTick) ready.push(list[i]);
    else list[kept++] = list[i];
  }
  list.length = kept;
  for (let i = 0; i < ready.length; i++) execMechCommand(m, ready[i]);
}

function execMechCommand(m, cmd) {
  // 再出撃の降下中は、照準の回転と武器の持ち替え以外は受け付けない
  if (m.dropLocked && cmd.type !== 'AIM' && cmd.type !== 'EQUIP') return;
  // 吹き飛んでいるあいだも同じ。後半はフリックで受け身を取って抜けられる（11j-knockdown.js）
  if (m.blow && cmd.type !== 'AIM' && cmd.type !== 'EQUIP') {
    if (cmd.type !== 'FLICK' || !canCancelMechBlow(m)) return;
    endMechBlow(m);
  }
  // 遮蔽物を登っているあいだ（約0.25秒）: タップ・フリックは覚えておき、飛び出した瞬間に行う（11l-vault.js）
  if (isMechVaultClimbing(m) && cmd.type !== 'AIM' && cmd.type !== 'EQUIP') { if (cmd.type !== 'RETRO') m.vault.next = cmd; return; }
  if (m.coverSnap && cmd.type !== 'AIM' && cmd.type !== 'EQUIP') { if (cmd.type !== 'RETRO') m.coverSnap.next = cmd; return; }      // 張り付くまでの0.1秒も同じ
  if (m.cornerDash && cmd.type !== 'AIM' && cmd.type !== 'EQUIP') { if (cmd.type !== 'RETRO') m.cornerDash.next = cmd; return; }      // 角から飛び出すまでの一瞬も同じ（11m-corner-cover.js）
  if (netLog.on && cmd.type !== 'AIM') { const who = netLogWho(m); if (who) netLogEv('X', who, cmd.type, simTick); }
  if (cmd.type === 'FLICK' || cmd.type === 'RETRO') cancelMeleeAttack(m);   // 近接攻撃は途中でやめられる（ダメージは入らない）
  if (cmd.type === 'TAP' || cmd.type === 'FLICK' || cmd.type === 'RETRO') m.catapultSkid = false;   // 射出後の滑りは、操作したら終わり
  const vx0 = m.vel.x, vy0 = m.vel.y, vz0 = m.vel.z;
  switch (cmd.type) {
    case 'TAP': execTap(m, cmd); break;
    case 'FLICK': execFlick(m, cmd); break;
    case 'AIM': execAim(m, cmd); break;
    case 'RETRO': execRetroThrust(m, cmd); break;
    case 'EQUIP': execEquip(m, cmd); break;
    default: break;
  }
  // 背中の噴射炎の「ドンッ」: 操作で速度が急に変わった分だけ一瞬激しく噴く（見た目だけ。シミュレーションでは読まない）
  if (cmd.type === 'TAP' || cmd.type === 'FLICK' || cmd.type === 'RETRO') {
    const dv = Math.hypot(m.vel.x - vx0, m.vel.y - vy0, m.vel.z - vz0);
    let kick = Math.min(THRUSTER_KICK_MAX, dv / THRUSTER_KICK_DV);
    if (!m.thrusterKickDir) m.thrusterKickDir = new THREE.Vector3();
    let dir = null;
    if (dv > 0.5) dir = new THREE.Vector3(m.vel.x - vx0, m.vel.y - vy0, m.vel.z - vz0).multiplyScalar(1 / dv);
    if (cmd.type === 'RETRO' && cmd.initial) {
      kick = Math.max(kick, THRUSTER_KICK_RETRO);
      // 逆噴射: 減速は数フレームかけて効くので、推力の向きは今の速度の逆（止まっていれば後ろ向き）
      const hs = Math.hypot(vx0, vz0);
      dir = hs > 0.5 ? new THREE.Vector3(-vx0 / hs, 0, -vz0 / hs) : new THREE.Vector3(Math.sin(m.yaw), 0, Math.cos(m.yaw));
    }
    if (kick > 0.05 && kick >= (m.thrusterKick || 0) * 0.6) {
      m.thrusterKick = Math.max(m.thrusterKick || 0, kick);
      m.thrusterFlash = Math.max(m.thrusterFlash || 0, kick);   // 推力が出た極短い瞬間だけの膨らみ（弾かれる感じ）
      if (dir) m.thrusterKickDir.copy(dir);
      m.thrusterKickSerial = (m.thrusterKickSerial || 0) + 1;   // 噴射炎の向きを即座に合わせる合図
      m.thrusterKickType = cmd.type;                            // ソニックブームは逆噴射では出さない
    }
  }
}
const THRUSTER_KICK_DV = 30;       // この速度変化（m/秒）で「ドンッ」の強さ 1
const THRUSTER_KICK_MAX = 1.6;
const THRUSTER_KICK_RETRO = 0.7;   // 逆噴射の噴き始め（減速はその後の数フレームで効くので固定値）

// ---------------------------------------------------------------- 共通
function applyLowBoostHop(boostMul, m = mech) {
  if (!m.isGrounded) return;
  const isFlickBoosting = (m.state === 'BOOST' || m.state === 'SLIDE') && m.boostSource === 'FLICK';
  if (isFlickBoosting) return;
  m.vel.y = Math.max(m.vel.y, MECH_PARAMS.LOW_HOP_SPEED * Math.min(1.15, boostMul));
  m.isGrounded = false;
}

// ---------------------------------------------------------------- 近接攻撃の当たり
// 刃・杭が当たった（11h-melee.js の strikeMelee から）
function hitMeleeTarget(m, target, arm, wKey, dir) {
  const w = WEAPONS[wKey];
  netHitScope = Boolean(m.isLocal);      // 自分の刃（3 台以上の対戦では当たりを持ち主へ送る。15m-net-party.js）
  applyDamageToTarget(target, w.totalDamage, getEnemyCoreCenter(target), w.color, w.impactForce, dir, m.pos, m.isLocal ? null : { mech: m, weapon: wKey }, 'melee');
  netHitScope = false;
  if (!m.isLocal) return;
  const v = { arm: (arm === 'LEFT' ? tx('arm.left') : tx('arm.right')), target: target.name };
  showActionFeedback(wKey === 'PB' ? tx('fb.pile_hit', v) : tx('fb.melee_hit', v), w.cssColor);
}
// ---------------------------------------------------------------- TAP: 前ブースト／近接攻撃
// 近接攻撃を始める: 踏み込み・その腕の再装填（踏み込みはブーストゲージを使わない）。combo: 反対の腕からの連続技（11h-melee.js）
function beginArmMelee(m, arm, target, combo = false) {
  const wKey = m.equippedArms[arm], w = WEAPONS[wKey];   // ブレードかパイルバンカー
  // 向きはこの瞬間に決まり、そのあとは相手を追わない（視点は追う）。ダメージは刃が届いたときに入る（11h-melee.js）
  startMeleeAttack(m, arm, wKey, target, undefined, combo);
  const armState = arm === 'LEFT' ? m.lock.left : m.lock.right;
  armState.recoilDuration = w.recoil || 0.45;
  armState.recoilTimer = armState.recoilDuration;
  armState.pendingReload = true;
  armState.reloadTimer = 0;
  armState.lockProgress = 0;
}
function execTap(m, cmd) {
  if (m.isDestroyed || gameModeState.screen !== 'PLAYING') return;
  if (m.melee && queueMeleeCombo(m)) {   // 両腕が近接武器: 途中のタップは、反対の腕の連続技の先行入力
    if (m.isLocal && cmd.ui) recordTapViz(cmd.ui.x, cmd.ui.y, WEAPONS[m.equippedArms[m.melee.next]].cssColor, 'COMBO');
    return;
  }
  if (isMeleeAttacking(m)) return;   // 踏み込みの途中のタップ（連打）は受け付けない
  const snap = getCoverSnapPlan(m);
  if (snap) {               // 横滑り中のタップで、正面が遮蔽物: その場で張り付く（11l-vault.js）
    exitStableBurstMode(m);
    startCoverSnap(m, snap);
    if (m.isLocal && cmd.ui) recordTapViz(cmd.ui.x, cmd.ui.y, bmCss('emerald-400'), 'COVER');
    return;
  }
  const vault = getVaultPlan(m), corner = cmd.fromCorner ? null : getCornerDashPlan(m);
  exitStableBurstMode(m);   // 動き出す操作はアンカーを抜いてから
  exitCoverState(m);        // カバーからも出る
  const ui = m.isLocal ? cmd.ui : null;
  if (vault) {              // カバー中のタップ: 遮蔽物を乗り越えて前ダッシュ（近接攻撃より優先。壁越しには斬り込めないため）
    startMechVault(m, vault);
    if (ui) recordTapViz(ui.x, ui.y, bmCss('emerald-400'), 'VAULT');
    return;
  }

  if (corner) {             // 角撃ちカバー中のタップ: 角の外へ飛び出してから前ダッシュ（近接攻撃より優先。壁があって斬り込めないため）
    consumeBoost(MECH_PARAMS.TAP_BOOST_COST, m);
    startCornerDash(m, corner, ui);
    return;
  }

  const lock = m.lock;
  const meleeArm = cmd.fromCorner ? null : getReadyMeleeArm(m);
  const meleeTarget = meleeArm ? lock.lockedTarget : null;
  if (meleeArm && meleeTarget && meleeTarget.alive) {
    const wKey = m.equippedArms[meleeArm];
    beginArmMelee(m, meleeArm, meleeTarget);
    if (ui) noteMeleeCueTap();   // 15f-melee-cue.js
    if (ui) recordTapViz(ui.x, ui.y, WEAPONS[wKey].cssColor, wKey === 'PB' ? 'PILE' : 'SLASH');
    return;
  }

  if (!cmd.fromCorner) consumeBoost(MECH_PARAMS.TAP_BOOST_COST, m);
  const boostMul = getBoostThrustMultiplier(m);
  const fwd = new THREE.Vector3(-Math.sin(m.yaw), 0, -Math.cos(m.yaw));
  const isReBoost = !cmd.fromCorner && (m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'BRAKE');
  const power = (isReBoost ? MECH_PARAMS.REBOOST_SPEED : MECH_PARAMS.TAP_BOOST_SPEED) * boostMul;

  const curFwdVel = m.vel.x * fwd.x + m.vel.z * fwd.z;
  const curSideVel = m.vel.x * (-fwd.z) + m.vel.z * fwd.x;
  let effectiveFwdVel = curFwdVel;
  if (curFwdVel < 0) {
    const oppAtten = m.isGrounded ? 0.55 : 0.20;
    effectiveFwdVel = curFwdVel * oppAtten;
  }
  const sideKeep = m.isGrounded ? 0.75 : 0.45;

  applyLowBoostHop(boostMul, m);
  m.vel.x = fwd.x * (power + effectiveFwdVel * 0.25) + (-fwd.z) * curSideVel * sideKeep;
  m.vel.z = fwd.z * (power + effectiveFwdVel * 0.25) + (fwd.x) * curSideVel * sideKeep;
  m.state = 'BOOST';
  m.boostSource = 'TAP';
  m.stateTimer = 0.42;
  m.boostStage = isReBoost ? 2 : 1;
  if (m.isLocal) {
    kickSpringCamera(0, 0, (isReBoost ? 8.2 : 6.5) * boostMul);
    if (ui) recordTapViz(ui.x, ui.y, isReBoost ? bmCss('amber-500') : bmCss('sky-400'), isReBoost ? 'RE-BOOST' : 'TAP');
  }
  spawnParticles(m.pos.clone().addScaledVector(fwd, -0.8), fwd.clone().multiplyScalar(-10), bmHex('sky-400'), 12, 4, VERNIER_FX_SCALE);
  if (m.isLocal) showActionFeedback(isReBoost ? tx('fb.reboost') : tx('fb.frontboost'), isReBoost ? bmCss('amber-500') : bmCss('sky-400'));
}

// ---------------------------------------------------------------- FLICK: スライド・ジャンプ・後退・急ブレーキ
// 切り返し（0.75秒以内の逆方向スライド）と連続後退（0.62秒以内）は、実時間ではなく simTime で判定する
const SLIDE_REVERSAL_WINDOW_SEC = 0.75;
const CHAIN_BACK_WINDOW_SEC = 0.62;

function execFlick(m, cmd) {
  if (m.isDestroyed || gameModeState.screen !== 'PLAYING') return;
  const vault = cmd.dy > 0 && Math.abs(cmd.dy) > Math.abs(cmd.dx) ? getVaultPlan(m, true, cmd.yaw) : Math.abs(cmd.dx) >= Math.abs(cmd.dy) && cmd.dx ? getSideVaultPlan(m, Math.sign(cmd.dx), cmd.yaw) : null;
  const edgeYaw = cmd.yaw === undefined ? m.yaw : cmd.yaw, side = Math.abs(cmd.dx) >= Math.abs(cmd.dy) ? Math.sign(cmd.dx) : 0;
  const edge = !vault && side ? planCoverEdge(m, side * Math.cos(edgeYaw), -side * Math.sin(edgeYaw)) : null;      // カバー中の横スライドは、遮蔽物の端で止める（11l）
  exitStableBurstMode(m);
  exitCoverState(m);
  m.coverEdge = edge;
  const ui = m.isLocal ? cmd.ui : null;
  if (vault) {              // 手前（カメラ側）の遮蔽物でカバー中の下フリック: 乗り越えて反対側でカバー。横の遮蔽物の側への左右フリック: 乗り越えて横ダッシュ（11l-vault.js）
    startMechVault(m, vault);
    if (ui && [ui.startX, ui.startY, ui.endX, ui.endY].every((v) => v !== null)) recordFlickViz(ui.startX, ui.startY, ui.endX, ui.endY, ui.elapsedMs, bmCss('emerald-400'), 'VAULT');
    return;
  }

  const dx = cmd.dx;
  const dy = cmd.dy;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  const boostMul = getBoostThrustMultiplier(m);
  const yaw = cmd.yaw === undefined ? m.yaw : cmd.yaw;
  const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

  let vizColor = bmCss('pink-400');
  let vizLabel = 'FLICK';

  if (absX >= absY) {
    const dirSign = dx > 0 ? 1 : -1;
    const now = simTime;
    const isReversal =
      m.lastSlideSign !== 0 &&
      m.lastSlideSign !== dirSign &&
      (now - m.lastSlideTime) < SLIDE_REVERSAL_WINDOW_SEC;
    const prevSideVel = m.vel.x * right.x + m.vel.z * right.z;
    const isOppositeMomentum = prevSideVel * dirSign < -0.5;

    consumeBoost(MECH_PARAMS.SLIDE_COST, m);
    applyLowBoostHop(boostMul, m);

    let baseSideVel = prevSideVel;
    if (prevSideVel * dirSign < 0) {
      const oppKeep = m.isGrounded ? 0.42 : 0.14;
      baseSideVel = prevSideVel * oppKeep;
    }

    const baseSlideSpeed = (isReversal ? MECH_PARAMS.CUTBACK_SPEED : MECH_PARAMS.SLIDE_SPEED) * boostMul;
    const forwardCarry = (m.vel.x * fwd.x + m.vel.z * fwd.z) * (m.isGrounded ? 0.50 : 0.30);
    const targetSideVel = dirSign * baseSlideSpeed;

    if (isReversal || isOppositeMomentum) {
      const blend = m.isGrounded ? 0.34 : 0.58;
      const nextSideVel = baseSideVel + (targetSideVel - baseSideVel) * blend;
      const nextFwdVel = (m.vel.x * fwd.x + m.vel.z * fwd.z) * (m.isGrounded ? 0.72 : 0.52) + forwardCarry * 0.28;
      m.vel.x = right.x * nextSideVel + fwd.x * nextFwdVel;
      m.vel.z = right.z * nextSideVel + fwd.z * nextFwdVel;
      m.stateTimer = 0.44;
      m.slideBlendFactor = m.isGrounded ? 0.22 : 0.42;
      if (m.isLocal) kickSpringCamera(dirSign * 0.55 * boostMul, 0, 0.2 * boostMul);
    } else {
      const blend = m.isGrounded ? 0.54 : 0.68;
      const nextSideVel = baseSideVel + (targetSideVel - baseSideVel) * blend;
      const nextFwdVel = (m.vel.x * fwd.x + m.vel.z * fwd.z) * 0.45 + forwardCarry;
      m.vel.x = right.x * nextSideVel + fwd.x * nextFwdVel;
      m.vel.z = right.z * nextSideVel + fwd.z * nextFwdVel;
      m.stateTimer = 0.38;
      m.slideBlendFactor = 0.55;
      if (m.isLocal) kickSpringCamera(dirSign * 1.4 * boostMul, 0, 0.45 * boostMul);
    }

    m.lastSlideSign = dirSign;
    m.lastSlideTime = now;
    m.state = 'SLIDE';
    m.boostSource = 'FLICK';
    spawnParticles(m.pos.clone().addScaledVector(right, -dirSign * 0.7), right.clone().multiplyScalar(-dirSign * 10), bmHex('pink-400'), 12, 4, VERNIER_FX_SCALE);
    if (m.isLocal) {
      showActionFeedback(
        isReversal ? (dirSign > 0 ? tx('fb.cutback_right') : tx('fb.cutback_left')) : (dirSign > 0 ? tx('fb.slide_right') : tx('fb.slide_left')),
        bmCss('pink-400')
      );
    }
    vizColor = bmCss('pink-400');
    vizLabel = dirSign > 0 ? 'SLIDE R' : 'SLIDE L';
  } else if (dy < 0) {
    consumeBoost(MECH_PARAMS.JUMP_COST, m);
    const curFwdVel = m.vel.x * fwd.x + m.vel.z * fwd.z;
    if (curFwdVel < 0) {
      const oppKeep = m.isGrounded ? 0.50 : 0.18;
      const sideVel = m.vel.x * right.x + m.vel.z * right.z;
      const dampedFwd = curFwdVel * oppKeep;
      m.vel.x = fwd.x * dampedFwd + right.x * sideVel;
      m.vel.z = fwd.z * dampedFwd + right.z * sideVel;
    }
    m.vel.y = MECH_PARAMS.JUMP_UP_SPEED * Math.min(1.18, boostMul);
    m.vel.x += fwd.x * MECH_PARAMS.JUMP_FWD_SPEED * boostMul;
    m.vel.z += fwd.z * MECH_PARAMS.JUMP_FWD_SPEED * boostMul;
    m.isGrounded = false;
    m.state = 'JUMP';
    m.boostSource = 'FLICK';
    m.stateTimer = 0.55;
    if (m.isLocal) {
      kickSpringCamera(0, 3.2 * boostMul, 2.0 * boostMul);
    }
    spawnParticles(m.pos.clone(), new THREE.Vector3(0, -8, 0), bmHex('sky-400'), 14, 5, VERNIER_FX_SCALE);
    if (m.isLocal) showActionFeedback(tx('fb.boost_jump'), bmCss('sky-400'));
    vizColor = bmCss('sky-400');
    vizLabel = 'JUMP';
  } else {
    const fwdSpeed = m.vel.x * fwd.x + m.vel.z * fwd.z;
    const now = simTime;
    const isChainBack = (now - m.lastDownFlickTime) < CHAIN_BACK_WINDOW_SEC;
    m.lastDownFlickTime = now;

    if (fwdSpeed > MECH_PARAMS.BRAKE_MIN_FWD_SPEED) {
      consumeBoost(MECH_PARAMS.BRAKE_COST, m);
      m.vel.x *= MECH_PARAMS.BRAKE_KEEP;
      m.vel.z *= MECH_PARAMS.BRAKE_KEEP;
      m.state = 'BRAKE';
      m.boostSource = 'NONE';
      m.stateTimer = 0.28;
      if (m.isLocal) {
        kickSpringCamera(0, 0, -3.6 * boostMul);
      }
      spawnParticles(m.pos.clone().addScaledVector(fwd, 0.8), fwd.clone().multiplyScalar(8), bmHex('red-400'), 12, 4, VERNIER_FX_SCALE);
      if (m.isLocal) showActionFeedback(tx('fb.hardbrake'), bmCss('red-400'));
      vizColor = bmCss('red-400');
      vizLabel = 'BRAKE';
    } else {
      consumeBoost(MECH_PARAMS.BACK_COST, m);
      const backSpeed = (isChainBack ? MECH_PARAMS.CHAIN_BACK_SPEED : MECH_PARAMS.BACK_SPEED) * boostMul;
      let dampedFwd = fwdSpeed;
      if (fwdSpeed > 0) {
        const oppKeep = m.isGrounded ? 0.45 : 0.15;
        dampedFwd = fwdSpeed * oppKeep;
      }
      const sideVel = m.vel.x * right.x + m.vel.z * right.z;
      const sideKeep = m.isGrounded ? 0.75 : 0.40;
      applyLowBoostHop(boostMul, m);
      m.vel.x = fwd.x * dampedFwd + (-fwd.x) * backSpeed + right.x * sideVel * sideKeep;
      m.vel.z = fwd.z * dampedFwd + (-fwd.z) * backSpeed + right.z * sideVel * sideKeep;
      m.state = 'BOOST';
      m.boostSource = 'FLICK';
      m.stateTimer = 0.42;
      if (m.isLocal) {
        kickSpringCamera(0, 0, (isChainBack ? -5.6 : -4.4) * boostMul);
      }
      spawnParticles(m.pos.clone().addScaledVector(fwd, 0.7), fwd.clone().multiplyScalar(10), bmHex('sky-400'), 12, 4, VERNIER_FX_SCALE);
      if (m.isLocal) showActionFeedback(isChainBack ? tx('fb.chainback') : tx('fb.backboost'), bmCss('sky-400'));
      vizColor = bmCss('sky-400');
      vizLabel = isChainBack ? 'CHAIN BACK' : 'BACK';
    }
  }

  if (ui && ui.startX !== null && ui.startY !== null && ui.endX !== null && ui.endY !== null) {
    recordFlickViz(ui.startX, ui.startY, ui.endX, ui.endY, ui.elapsedMs, vizColor, vizLabel);
  }
}

// ---------------------------------------------------------------- AIM: 照準の回転
// 実際の回転は applySmoothSwipe() が毎ステップ少しずつ反映する（m.aim に溜める）
function execAim(m, cmd) {
  const aim = m.aim;
  if (cmd.reset) {
    aim.pendingYaw = 0;
    aim.pendingPitch = 0;
  }
  if (cmd.dYaw === 0 && cmd.dPitch === 0) return;
  aim.pendingYaw += cmd.dYaw;
  const targetPitch = m.pitch + aim.pendingPitch + cmd.dPitch;
  const clampedTarget = THREE.MathUtils.clamp(targetPitch, FREE_PITCH_MIN, FREE_PITCH_MAX);
  aim.pendingPitch = clampedTarget - m.pitch;
}

// ---------------------------------------------------------------- RETRO: 逆噴射ブレーキ（地上・空中）
// 効き（減衰の強さ）は 14-simulation.js の integratePlayerMotion（MECH_PARAMS.RETRO_BRAKE_RATE）
function execRetroThrust(m, cmd) {
  if (m.isDestroyed) return;
  m.retroHoldTick = simTick;   // 長押しが続いている印（安定射撃モードの判定）
  // 安定射撃モードのあいだは逆噴射を止める（アンカーで踏ん張っているので噴かない）
  if (m.stableBurst.phase !== 'NONE') return;
  const ui = m.isLocal ? cmd.ui : null;

  const wasAlreadyActive = m.airBrakeActive && m.airBrakeTimer > 0.04;
  m.airBrakeActive = true;
  m.airBrakeTimer = 0.26;

  const corePos = m.pos.clone().add(new THREE.Vector3(0, MESSIAH_CORE_Y, 0));

  if (!wasAlreadyActive || cmd.initial) {
    spawnParticles(corePos, new THREE.Vector3(-m.vel.x * 0.22, 0, -m.vel.z * 0.22), bmHex('sky-400'), 6, 2.8, VERNIER_FX_SCALE);
    if (m.isLocal) {
      showActionFeedback(tx('fb.retro_brake'), bmCss('sky-400'));
      if (ui && cmd.initial) recordTapViz(ui.x, ui.y, bmCss('sky-400'), 'BRAKE');
    }
  } else if (m.airBrakeParticleTimer <= 0) {
    m.airBrakeParticleTimer = 0.11;
    spawnParticles(corePos, new THREE.Vector3(-m.vel.x * 0.18, 0, -m.vel.z * 0.18), bmHex('sky-300'), 2, 2.0, VERNIER_FX_SCALE);
  }
}

// ---------------------------------------------------------------- EQUIP: 武器の持ち替え
function execEquip(m, cmd) {
  const armKey = cmd.arm;
  const weaponKey = cmd.weapon;
  if (!armKey || !ARM_WEAPON_POOLS[armKey] || !WEAPONS[weaponKey]) return;
  if (!ARM_WEAPON_POOLS[armKey].includes(weaponKey)) return;
  const carry = m.carry;      // 持ち込んだ武装があるときは、付けたスロットの武器だけ。スロットの指定が無ければ、その武器が付いている所
  if (carry) {
    const own = carry.loadout[armKey], slot = cmd.slot || WEAPON_SLOTS.find((q) => own[q] === weaponKey);
    if (own[slot] !== weaponKey) return;
    if (slot !== carry.slots[armKey] && m.melee && m.melee.arm === armKey) cancelMeleeAttack(m);
    carry.slots[armKey] = slot;
  }
  const lockTarget = m.isLocal && lockSystem.lockedTarget && lockSystem.lockedTarget.alive ? lockSystem.lockedTarget : null;
  const lockDist = lockTarget ? lockTarget.pos.distanceTo(m.pos) : 0;
  const wasInReach = lockTarget && lockDist <= getEquippedMaxRange(m);
  m.equippedArms[armKey] = weaponKey;
  if (m.lock) resetArmLock(armKey === 'LEFT' ? m.lock.left : m.lock.right, armKey);
  if (!m.isLocal) return;
  syncRigArmWeapons();
  rebuildWeaponRangeVisuals();
  triggerRangeSwapPulse(armKey, weaponKey);
  noteIdolEquip(armKey, weaponKey);   // 相棒の通話（16j-idol-calls.js）
  showActionFeedback(tx('fb.swap_done', { arm: (armKey === 'LEFT' ? tx('arm.left') : tx('arm.right')), weapon: WEAPONS[weaponKey].name }), WEAPONS[weaponKey].cssColor);
  // 射程の短い武器に替えて、ロックオン中の相手が両腕とも最大射程の外になったら、ロックオンを解除する
  if (wasInReach && lockDist > getEquippedMaxRange(m)) {
    clearLockPreservingView(tx('fb.range_unlock'), false);
    lockSystem.rangeBlocked = lockTarget;
  }
}
