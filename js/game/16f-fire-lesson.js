// ============================================================================
// 16f-fire-lesson.js
// 射撃の練習（試作。「操作設定」→「射撃の練習」。指の癖の調整（16e-finger-tune.js）の結果を決めると、そのまま続く）
//  - 撃つのは機体なので、撃ち方ではなく「撃てる状態の作り方」を4つの場面で体験させる
//      ① 円に入れるとロックオンし、照準が重なると撃つ  ② 射程の外では撃たない  ③ 壁があると撃たない  ④ 被弾すると照準が戻される
//  - 相棒（シオン）は、いま撃てない理由と、してほしい行動だけを言う。失敗は無い（自機は撃破されない）
//  - 場面ごとに標的を1機だけ置く。武器は左右とも AR。長押し（安定射撃モード）と武器の換装は使わない
// 主な定義: FIRE_LESSONS, fireLesson, startFireLesson, endFireLesson, startLessonScene, updateFireLesson
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const LESSON_X = 60;                // 標準アリーナの、遮蔽物の無い列
// from: 自機の z、dist: 標的までの距離、turn: 標的を正面からずらす角度（度。右が正）、hp: 標的の HP
const FIRE_LESSONS = [
  { key: 'look', from: 80, dist: 55, turn: 14, hp: 350 },
  { key: 'range', from: 100, beyond: 16, hp: 350 },                    // 距離は AR の最大射程＋beyond
  { key: 'wall', from: 90, dist: 52, hp: 350, wall: { ahead: 24, w: 12, h: 11, d: 2 } },
  { key: 'evade', from: 80, dist: 45, hp: 700, shoot: 0.5, ease: 15, shootEase: 1.4 }   // shoot: 標的が撃つ間隔（秒。立ったままだと照準がほぼ進まない）。ease 秒たったら shootEase に緩める
];
const LESSON_HINT = { look: 'call.tune_hint_look', far: 'call.tune_hint_near', wall: 'call.tune_hint_flick', evade: 'call.tune_hint_flick', hit: 'call.tune_hint_flick' };
const LESSON_LINE_MIN_SEC = 1.4;    // 1つの言葉を出しておく最短の時間
const LESSON_HINT_SEC = 8;          // 進まないとき、指の動かし方を言うまで
const LESSON_NEXT_SEC = 2.6;        // 撃破してから次の場面まで（残骸の爆発を見せる）
const LESSON_END_SEC = 4.5;
const LESSON_MIN_HP = 0.4;          // 自機のアーマーはこの割合より減らない
const LESSON_TARGET_PALETTE = { main: bmHex('slate-500'), sub: bmHex('slate-700'), accent: bmHex('amber-500'), visor: bmHex('amber-400') };

const fireLesson = { active: false, saved: null, arms: null, scene: 0, target: null, line: '', lineAt: 0, t: 0, wait: 0, shotTimer: 0, hitTimer: 0, prevDef: 0, blocked: false, blockTimer: 0, wallBuilt: false, unlocked: 0 };

function setLessonArms(left, right) {
  equippedArms.LEFT = left; equippedArms.RIGHT = right;
  syncRigArmWeapons();
  rebuildWeaponRangeVisuals();
}
function startFireLesson(saved = null) {
  const L = fireLesson;
  if (L.active || fingerTune.active || netMatch.active || modelViewer.open || hudEditor.open) return false;
  L.saved = saved || enterTuneStage();
  L.arms = { left: equippedArms.LEFT, right: equippedArms.RIGHT, auto: autoFire, inv: debugEnemyInvincible };
  L.active = true;
  autoFire = true; debugEnemyInvincible = false;
  setLessonArms('AR', 'AR');
  startLessonScene(0);
  return true;
}
function endFireLesson() {
  const L = fireLesson;
  if (!L.active) return;
  L.active = false; L.target = null;
  autoFire = L.arms.auto; debugEnemyInvincible = L.arms.inv;
  setLessonArms(L.arms.left, L.arms.right);
  clearLessonWall();
  resetAll();
  leaveTuneStage(L.saved);
}
// 場面の壁を片付ける（アリーナを作り直す）
function clearLessonWall() {
  if (!fireLesson.wallBuilt) return;
  fireLesson.wallBuilt = false;
  applyBattleAreaEnvironment('TEST_ARENA');
}

function startLessonScene(i) {
  const L = fireLesson, S = FIRE_LESSONS[i];
  clearLessonWall();
  resetAll();
  Object.assign(L, { scene: i, line: '', lineAt: 0, t: 0, wait: 0, shotTimer: 0, hitTimer: 0, blocked: Boolean(S.wall), blockTimer: 0, unlocked: 0 });
  mech.pos.set(LESSON_X, getGroundHeightAt(LESSON_X, S.from), S.from);
  const dist = S.dist || Math.min(195, WEAPONS.AR.maxRange + S.beyond), a = (S.turn || 0) * Math.PI / 180;
  const cfg = { name: 'TARGET', x: LESSON_X + Math.sin(a) * dist, z: S.from - Math.cos(a) * dist, patrolR: 0, hp: S.hp, fireRate: 9, style: 'IRONCLAD', palette: LESSON_TARGET_PALETTE };
  L.target = createGroundEnemyUnit(cfg, 0);
  L.target.yaw = Math.PI;
  enemies.push(L.target);
  if (S.wall) {
    createObstacle(LESSON_X, S.from - S.wall.ahead, S.wall.w, S.wall.h, S.wall.d, false);
    L.wallBuilt = true;
  }
  // ロックオンを覚えるのは①だけ。②からはロックオンした状態で始める（壁の向こうは自分では捕まえられない）
  if (i > 0) resetLockState(L.target);
  else mech.pitch = solvePitchForWorldTarget(getEnemyCoreCenter(L.target), getTargetHandedLayout(getViewportSize().w, getViewportSize().h).shoulder);   // 横に動かすだけで円に入る高さ
  L.prevDef = mech.hp + mech.shield;
  const cut = fingerEl('lessonCut');
  cut.classList.remove('on'); void cut.offsetWidth; cut.classList.add('on');
  fingerEl('fingerTuneStep').textContent = tx('lesson.step', { n: i + 1, all: FIRE_LESSONS.length });
  renderLessonDots();
  sayLesson(getLessonLine());
}
function renderLessonDots() {
  const L = fireLesson, done = L.scene + (L.wait > 0 ? 1 : 0);
  fingerEl('fingerTuneDots').innerHTML = FIRE_LESSONS.map((_, i) => `<i class="${i < done ? 'on' : ''}"></i>`).join('');
}

function sayLesson(line) {
  const L = fireLesson;
  L.line = line; L.lineAt = L.t; L.hinted = false;
  showComms(`call.lesson_${line}`, 999, undefined, 'callname.idol');
}
// いま言うこと: 撃てない理由か、待てば撃てること
function getLessonLine() {
  const L = fireLesson, key = FIRE_LESSONS[L.scene].key;
  if (lockSystem.lockedTarget !== L.target) return 'look';
  if (key === 'range') return L.target.pos.distanceTo(mech.pos) > WEAPONS.AR.maxRange ? 'far' : 'near';
  if (key === 'wall') return L.blocked ? 'wall' : 'clear';
  if (key === 'evade') return L.hitTimer > 0 ? 'hit' : 'evade';
  return 'wait';
}
// 固定ステップごと（14-simulation.js の updateSimulation の最後）
function updateFireLesson(dt) {
  const L = fireLesson, S = FIRE_LESSONS[L.scene], e = L.target;
  L.t += dt;
  autoLevelIdleTimer = 0;   // 視点の高さを自動で戻さない（標的の高さに合わせてあるため）
  // 自機は撃破されない。息切れもしない
  const def = mech.hp + mech.shield;
  if (def < L.prevDef - 0.5) L.hitTimer = 4;
  L.hitTimer = Math.max(0, L.hitTimer - dt);
  mech.hp = Math.max(mech.hp, mech.maxHp * LESSON_MIN_HP);
  L.prevDef = mech.hp + mech.shield;
  if (!mech.overheated) mech.boostGauge = Math.max(mech.boostGauge, 50);

  if (L.wait > 0) {
    L.wait -= dt;
    if (L.wait > 0) return;
    if (L.scene < FIRE_LESSONS.length - 1) startLessonScene(L.scene + 1);
    else if (L.line !== 'end') { sayLesson('end'); L.wait = LESSON_END_SEC; }
    else endFireLesson();
    return;
  }
  if (!e.alive) {
    e.respawnTimer = Infinity;
    sayLesson('done');
    L.wait = LESSON_NEXT_SEC;
    renderLessonDots();
    return;
  }
  if (S.wall) {
    L.blockTimer -= dt;
    if (L.blockTimer <= 0) {
      L.blockTimer = 0.1;
      L.blocked = !['LEFT', 'RIGHT'].some((arm) => { const p = computeShotPath(arm, WEAPONS.AR, e, mech); return p && p.clear; });
    }
    // 壁の裏にいるままロックオンを外したら、少しして戻す（自分では捕まえ直せないため）
    L.unlocked = lockSystem.lockedTarget || !L.blocked ? 0 : L.unlocked + dt;
    if (L.unlocked > 1.5) { resetLockState(e); L.unlocked = 0; }
  }
  if (S.shoot) {
    L.shotTimer -= dt;
    if (L.shotTimer <= 0) { L.shotTimer = L.t > S.ease ? S.shootEase : S.shoot; fireLessonTarget(e); }
  }
  const line = getLessonLine();
  if (line !== L.line) { if (L.t - L.lineAt >= LESSON_LINE_MIN_SEC) sayLesson(line); }
  else if (!L.hinted && LESSON_HINT[line] && L.t - L.lineAt > LESSON_HINT_SEC) {
    L.hinted = true;
    showComms(LESSON_HINT[line], 999, undefined, 'callname.idol');
  }
}
// 標的の射撃: いまの位置を狙うだけなので、動いていれば当たらない
function fireLessonTarget(e) {
  const muzzle = new THREE.Vector3(e.pos.x, e.pos.y + MESSIAH_CORE_Y + 0.18 * MESSIAH_SIZE, e.pos.z);
  const aim = new THREE.Vector3(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z);
  compensateBulletDrop(muzzle, aim, ENEMY_MECH_SHOT_SPEED);
  const dir = aim.sub(muzzle).normalize();
  spawnProjectile(muzzle, dir, ENEMY_MECH_SHOT_SPEED, 58, bmHex('red-500'), false, e.pos, ENEMY_PROJECTILE_IMPACT_FORCE, ENEMY_MECH_ENGAGE_RANGE);
  spawnMuzzleFlash(muzzle, dir, ENEMY_PROJECTILE_IMPACT_FORCE);
}
