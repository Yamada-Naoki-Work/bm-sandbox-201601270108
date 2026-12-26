// ============================================================================
// 15c-respawn-view.js
// 撃破されてから再出撃するまでの待機（getPlayerRespawnWait() 秒、11-combat.js）の見せ方
//  - 撃破 → 残骸が爆発（WRECK_EXPLODE_DELAY 秒）→ さらに RESPAWN_VIEW_AFTER_EXPLOSION 秒たってから、この画面を出す。
//    それまでは自機（残骸 → 爆発した場所）を真ん中にとらえるカメラ。画面を出してから RESPAWN_VIEW_COUNTDOWN 秒で再出撃
//  - 画面中央（ロックオンの「-LOCK ON-」が出るあたり）に赤い「-ENGAGE READY-」と、その下に再出撃までのカウントダウン（03.00s）
//  - 撃破したのがメサイア（ライバル機・対人VS の相手）なら、待機のあいだその機体を正面からとらえるカメラにし、
//    「KILLED BY」とエンブレム・パイロット名・メサイア名・とどめの武器を画面下に出す（ライバル意識を盛り立てる演出）
//    カメラは機体の正面を、低い位置からゆっくり回り込みながら寄る（RESPAWN_CAM_*）。描画の直前に差し替え、直後に戻す
//    （通常のカメラの計算は止めない。被弾のカメラシェイクと同じやり方）
//    機体は「-ENGAGE READY-」と下の撃破者の表示のあいだの真ん中に入れ、はみ出さないように距離を取る。
//    機体とカメラのあいだの障害物は半透明にする（09-player-camera.js の updateCameraOcclusion が getRespawnCamView を使う）
//  - 撃破された瞬間から再出撃まで、スワイプでカメラを自由に回せる（downCam）。撃破者を映すまでは自機、映しているあいだは撃破者のまわりを回る。
//    回さなければ、自機のときは撃破された瞬間のカメラの位置から、撃破者のときは上の決まった見せ方のまま。回したら、その向きを保って追う。
//    撃破者に切り替わったときに、決まった見せ方へ戻る。撃破者がメサイアでなければ、再出撃まで自機を映す
//  - 対人VS の参加側は、再出撃の時刻をホストが決める。カウントダウンは手元の時計で 3 秒から数える
// 主な定義: respawnView, startRespawnView, isRespawnScreenShown, getRespawnCamView, updateRespawnView, applyRespawnCameraBeforeRender, restoreRespawnCameraAfterRender
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const RESPAWN_VIEW_AFTER_EXPLOSION = 1.0;   // 自機の爆発から、この画面を出すまで（秒）
const RESPAWN_VIEW_COUNTDOWN = 3.0;         // この画面を出してから再出撃まで（秒）。カウントダウンは 03.00s から

const RESPAWN_CAM_DIST_START = 21.0;    // 機体からの距離（m）: 始め → 終わり（ゆっくり寄る）。機体が表示のあいだに収まらなければもっと離れる
const RESPAWN_CAM_DIST_END = 13.5;
const RESPAWN_CAM_ANGLE_START = 0.75;   // 機体の正面からの角度（ラジアン）: 始め → 終わり（正面へ回り込む）
const RESPAWN_CAM_ANGLE_END = -0.2;
const RESPAWN_CAM_HEIGHT = 1.2;         // カメラの高さ（地面から m。低い位置から見上げる）
const RESPAWN_CAM_LOOK_UP = 1.7;        // 見る点の高さ（足元から m）。機体のモデルの大きさが測れないときだけ使う。ふだんはモデルの上下の真ん中
const RESPAWN_CAM_HEIGHT_FALLBACK = 3.6; // 機体の高さ（m）。測れないときだけ使う
const RESPAWN_CAM_FOV = 50;             // 寄りの画角（度）
const RESPAWN_CAM_FILL = 0.82;          // 縦画面: 機体の高さが、表示のあいだの空き（上下）の何割までに収まるようにするか
// 横画面は迫力を優先: 表示に被ってもよいので、機体を大きく、やや左（左右の真ん中寄り）に映す
const RESPAWN_CAM_LAND_NDC_X = -0.22;   // 機体の左右の位置（-1 が左端、0 が真ん中）
const RESPAWN_CAM_LAND_FILL = 0.78;     // 寄りきったとき、機体の高さが画面の高さの何割になるか
const RESPAWN_CAM_LAND_START = 1.7;     // 始めの距離は寄りきった距離の何倍か（ゆっくり寄る）

const RESPAWN_CAM_PULL = 1.2;           // 上で決まった距離から、さらに少し引く倍率（縦横とも。ユーザーの指示 2026-12-26 13:21）

const RESPAWN_CAM_FOLLOW = 0.075;       // 動き回る撃破者を追う遅れ（秒）。大きいほど、機体が画面の中で大きく動く
const RESPAWN_CAM_TURN = 0.35;          // 向きを追う遅れ（秒）

const DOWN_CAM_DIST = 14.5;               // 自機を映すときの距離（m）。撃破された瞬間の距離から、ここまで少し引く
const DOWN_CAM_TURN_IN = 0.45;          // 自機を真ん中にとらえるまでの時間（秒）
const DOWN_CAM_FOLLOW = 0.035;          // 吹き飛ぶ自機を追う遅れ（秒）
const DOWN_CAM_LOOK_UP = 1.5;           // 見る点の高さ（足元から m）
const DOWN_CAM_PITCH = [-1.35, 0.12];   // 上下に回せる範囲（視線の角度 rad。下向きが負 = 上から見下ろす）
const DOWN_CAM_FLOOR = 0.5;             // 地面からこれより下へは行かない（m）

const respawnView = {
  active: false,
  remaining: 0,
  killer: null,        // 撃破したメサイア（敵ユニット）。null ならカメラは通常のまま
  weapon: null,        // とどめの武器のコード
  elapsed: 0,          // 撃破からの秒
  saved: null,         // 差し替える前のカメラ
  lookUp: RESPAWN_CAM_LOOK_UP,               // 見る点の高さ（足元から m）。撃破時に機体のモデルの上下の真ん中を測る
  height: RESPAWN_CAM_HEIGHT_FALLBACK,       // 機体のモデルの高さ（m）
  band: null           // 機体を入れる画面の範囲 { ndcY: 真ん中, frac: 画面の高さに対する空きの割合 }。画面に出たときに測る
};
// 撃破中のカメラ。yaw・pitch: 視線の向き（見る点から後ろへ dist 離れた所にカメラを置く）、goalYaw・goalPitch: スワイプの行き先（なめらかに追う）
const downCam = { on: false, moved: false, yaw: 0, pitch: 0, goalYaw: 0, goalPitch: 0, dist: 0, t: 0, focus: new THREE.Vector3(), quat: new THREE.Quaternion(), pos: new THREE.Vector3(), fov: 60 };
function isDownCamActive() { return respawnView.active && mech.isDestroyed && gameModeState.screen === 'PLAYING' && !isLiveCast(); }
// カメラの位置 pos から、見る点 target のまわりの向きを決める
function aimDownCam(pos, target) {
  const D = downCam, x = target.x - pos.x, y = target.y - pos.y, z = target.z - pos.z;
  D.dist = Math.max(2, Math.hypot(x, y, z));
  D.yaw = D.goalYaw = Math.atan2(-x, -z);
  D.pitch = D.goalPitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(y / D.dist, -1, 1)), DOWN_CAM_PITCH[0], DOWN_CAM_PITCH[1]);
}
// 撃破された瞬間: 今のカメラの位置から始める（画面を飛ばさない）
function startDownCam() {
  const D = downCam;
  D.on = true; D.moved = false; D.t = 0; D.fov = camera.fov;
  D.focus.set(mech.pos.x, mech.pos.y + DOWN_CAM_LOOK_UP, mech.pos.z);
  D.pos.copy(camera.position); D.quat.copy(camera.quaternion);
  aimDownCam(D.pos, D.focus);
}
// スワイプ（感度と左右は、ふだんの視点と同じ。上下は、ふだんの視点と逆。ユーザーの指示 2026-12-26 13:26）
function moveDownCam(dx, dy) {
  const D = downCam, a = getSwipeAngles(dx, dy);
  if (!D.moved && isKillerCam()) { const v = getKillerCamView(); aimDownCam(v.pos, v.target); }      // 撃破者: 今の見え方から回し始める
  D.moved = true;
  D.goalYaw += a.dYaw;
  D.goalPitch = THREE.MathUtils.clamp(D.goalPitch - a.dPitch, DOWN_CAM_PITCH[0], DOWN_CAM_PITCH[1]);
}
function updateDownCam(dt) {
  const D = downCam, k = 1 - Math.exp(-SWIPE_SMOOTH_RATE * dt);
  D.t += dt;
  D.yaw += (D.goalYaw - D.yaw) * k; D.pitch += (D.goalPitch - D.pitch) * k;
  _rvPos.set(mech.pos.x, mech.pos.y + DOWN_CAM_LOOK_UP, mech.pos.z);
  D.focus.lerp(_rvPos, 1 - Math.exp(-dt / DOWN_CAM_FOLLOW));
  if (!isKillerCam()) D.dist += (DOWN_CAM_DIST - D.dist) * (1 - Math.exp(-dt / 0.6));
}
// 見る点 target のまわりを回った位置
function placeDownCam(out, target, dist) {
  const D = downCam, c = Math.cos(D.pitch);
  out.set(target.x + Math.sin(D.yaw) * c * dist, target.y - Math.sin(D.pitch) * dist, target.z + Math.cos(D.yaw) * c * dist);
  out.y = Math.max(out.y, getVisibleGroundHeightAt(out.x, out.z) + DOWN_CAM_FLOOR);
}
const _rvBox = new THREE.Box3();
const _rvFollow = { on: false, pos: new THREE.Vector3(), yaw: 0 };      // カメラが追う位置と向き（機体より少し遅れる）
function updateKillerFollow(dt) {
  const k = isRespawnScreenShown() ? respawnView.killer : null, F = _rvFollow;
  if (!k || !k.mech) { F.on = false; return; }
  const m = k.mech;
  if (!F.on || F.pos.distanceTo(m.pos) > 25) { F.on = true; F.pos.copy(m.pos); F.yaw = m.yaw || 0; return; }
  F.pos.lerp(m.pos, 1 - Math.exp(-dt / RESPAWN_CAM_FOLLOW));
  F.yaw += wrapAngle((m.yaw || 0) - F.yaw) * (1 - Math.exp(-dt / RESPAWN_CAM_TURN));
}

const respawnViewEl = document.getElementById('respawnView');
const respawnCountEl = document.getElementById('respawnCountdown');
const killerInfoEl = document.getElementById('killerInfo');

// 撃破から再出撃までの秒（自機・ライバル機とも。11-combat.js・11e-rival.js から呼ぶ）
function getPlayerRespawnWait() {
  return WRECK_EXPLODE_DELAY + RESPAWN_VIEW_AFTER_EXPLOSION + RESPAWN_VIEW_COUNTDOWN;
}
function getRespawnScreenDelay() {
  return WRECK_EXPLODE_DELAY + RESPAWN_VIEW_AFTER_EXPLOSION;
}
function isRespawnScreenShown() {
  return respawnView.active && respawnView.elapsed >= getRespawnScreenDelay();
}

function isKillerCam() { return Boolean(isRespawnScreenShown() && respawnView.killer && respawnView.killer.mech); }

function startRespawnView(killerEntity, weaponCode) {
  startDownCam();
  respawnView.active = true;
  respawnView.elapsed = 0;
  respawnView.remaining = getPlayerRespawnWait();
  respawnView.band = null;
  respawnView.killer = killerEntity && killerEntity.profile ? killerEntity : null;
  respawnView.weapon = respawnView.killer ? weaponCode : null;
  if (killerInfoEl) {
    const k = respawnView.killer;
    killerInfoEl.classList.toggle('hidden', !k);
    if (k) {
      const w = WEAPONS[respawnView.weapon];
      killerInfoEl.querySelector('.killer-emblem').innerHTML = pilotEmblemSvg(k.profile.emblem);
      killerInfoEl.querySelector('.killer-pilot').textContent = k.profile.pilot;
      killerInfoEl.querySelector('.killer-mech').textContent = k.profile.mech;
      killerInfoEl.querySelector('.killer-weapon').textContent = w ? w.name : '';   // 武器の名前だけ（「とどめ」の文字は付けない）
    }
  }
  measureKillerModel();
  syncRespawnViewDom();
}

// 撃破者のモデルの上下の真ん中と高さを測る
function measureKillerModel() {
  respawnView.lookUp = RESPAWN_CAM_LOOK_UP;
  respawnView.height = RESPAWN_CAM_HEIGHT_FALLBACK;
  const k = respawnView.killer;
  const root = k && k.rig && k.rig.root;
  if (!root) return;
  _rvBox.setFromObject(root);
  if (_rvBox.isEmpty()) return;
  respawnView.lookUp = THREE.MathUtils.clamp((_rvBox.min.y + _rvBox.max.y) / 2 - k.mech.pos.y, 0.5, 4);
  respawnView.height = THREE.MathUtils.clamp(_rvBox.max.y - _rvBox.min.y, 1, 10);
}

// カウントダウンの数字の幅を、直上の「-ENGAGE READY-」と同じにする（縦横共通）
function fitRespawnCountdown() {
  const title = respawnViewEl && respawnViewEl.querySelector('.respawn-engage-title');
  if (!title || !respawnCountEl) return;
  respawnCountEl.style.fontSize = '20px';
  const tw = title.getBoundingClientRect().width, cw = respawnCountEl.getBoundingClientRect().width;
  if (tw > 0 && cw > 0) respawnCountEl.style.fontSize = `${(20 * tw / cw).toFixed(1)}px`;
}

// 機体を入れる画面の範囲（縦: 上下の空き、横: 左右の位置）。
// 縦画面: 画面の上半分にある表示（行動の通知・-ENGAGE READY-）の下端から、下半分にある表示（撃破者の表示）の上端まで。
// 横画面: 撃破者の表示が右半分の中央にあるので、機体は左半分の中央。上下は左上の表示・行動の通知の下端から画面の下端の少し上まで
function measureRespawnBand() {
  const h = window.innerHeight || 1, w = window.innerWidth || 1;
  const landscape = w > h;
  let top = h * 0.12, bottom = h - 16;
  const els = [respawnCountEl, document.getElementById('actionToast')];
  if (!landscape && killerInfoEl && !killerInfoEl.classList.contains('hidden')) els.push(killerInfoEl);
  const ndcX = landscape ? RESPAWN_CAM_LAND_NDC_X : 0;
  for (const el of els) {
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (!(r.height > 0)) continue;
    if (r.top + r.height / 2 < h / 2) top = Math.max(top, r.bottom + 8);
    else bottom = Math.min(bottom, r.top - 8);
  }
  if (bottom - top < h * 0.15) { top = h * 0.3; bottom = h * 0.7; }
  if (landscape) { top = h * 0.12; bottom = h - 8; }   // 横画面は表示に被ってもよい（画面いっぱいを使う）
  respawnView.band = { ndcY: 1 - (top + bottom) / h, frac: (bottom - top) / h, ndcX, landscape };
}

function stopRespawnView() {
  respawnView.active = false;
  downCam.on = false;
  respawnView.killer = null;
  syncRespawnViewDom();
}

function syncRespawnViewDom() {
  const shown = isRespawnScreenShown();
  // 撃破者を映しているあいだは、レティクルなど照準まわりの HUD を隠す（画面の中央を相手の機体と表示に空ける）
  document.body.classList.toggle('killcam', Boolean(shown && respawnView.killer));
  // 撃破された瞬間から再出撃まで、照準・ゲージ・武器（SWAP も）の HUD を消す。再出撃では 15h-hud-boot.js が順番に出す
  document.body.classList.toggle('mech-down', respawnView.active);
  document.body.classList.toggle('respawn-screen', shown);
  if (!respawnViewEl) return;
  respawnViewEl.classList.toggle('hidden', !shown);
  if (shown && respawnCountEl) respawnCountEl.textContent = `${respawnView.remaining.toFixed(2).padStart(5, '0')}s`;
}

// フレームごと（描画の前）。撃破中だけ数え、再出撃・試合の終わりで閉じる
function updateRespawnView(frameDt) {
  if (!respawnView.active) return;
  if (!mech.isDestroyed || gameModeState.screen !== 'PLAYING' || isLiveCast()) { stopRespawnView(); return; }      // 観戦のホストの機体は出ていない
  const wasShown = isRespawnScreenShown();
  respawnView.elapsed += frameDt;
  respawnView.remaining = Math.max(0, Math.min(RESPAWN_VIEW_COUNTDOWN, getPlayerRespawnWait() - respawnView.elapsed));
  updateKillerFollow(frameDt);
  updateDownCam(frameDt);
  if (!wasShown && isKillerCam()) downCam.moved = false;      // 撃破者へ切り替わったら、決まった見せ方から
  syncRespawnViewDom();
  if (!wasShown && isRespawnScreenShown()) { fitRespawnCountdown(); measureRespawnBand(); }
}

// いま描くカメラ（撃破されていなければ null）。from: 画面を飛ばさないために混ぜる、撃破された瞬間の向き
function getRespawnCamView() {
  if (!respawnView.active || !downCam.on) return null;
  const D = downCam;
  if (isKillerCam()) {
    const v = getKillerCamView();
    if (D.moved) { D.dist = v.pos.distanceTo(v.target); placeDownCam(v.pos, v.target, D.dist); }
    return v;
  }
  placeDownCam(_rvPos, D.focus, D.dist);
  _rvTarget.copy(D.focus);
  return { pos: _rvPos, target: _rvTarget, pitch: 0, yaw: 0, halfHeight: 1.2, fov: D.fov + (RESPAWN_CAM_FOV - D.fov) * fSmooth(D.t / 1.2), from: 1 - fSmooth(D.t / DOWN_CAM_TURN_IN) };
}
// 撃破者カメラの位置・見る点・上へ向ける角度（画面の上下の位置合わせ）。映していないときは null
const _rvTarget = new THREE.Vector3();
const _rvPos = new THREE.Vector3();
function getKillerCamView() {
  const k = isRespawnScreenShown() ? respawnView.killer : null;
  if (!k || !k.mech) return null;
  if (!respawnView.band) measureRespawnBand();
  const band = respawnView.band;
  const u = THREE.MathUtils.clamp((respawnView.elapsed - getRespawnScreenDelay()) / RESPAWN_VIEW_COUNTDOWN, 0, 1);
  const e = 1 - Math.pow(1 - u, 2.2);   // 始めは速く、だんだんゆっくり
  const F = _rvFollow.on ? _rvFollow : k.mech;
  const ang = (F.yaw || 0) + THREE.MathUtils.lerp(RESPAWN_CAM_ANGLE_START, RESPAWN_CAM_ANGLE_END, e);
  // 機体の高さが空きの RESPAWN_CAM_FILL 割に収まる距離より近づかない
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(RESPAWN_CAM_FOV / 2));
  const minDist = respawnView.height / (2 * tanHalf * Math.max(0.1, band.frac * RESPAWN_CAM_FILL));
  let dist = Math.max(minDist, THREE.MathUtils.lerp(RESPAWN_CAM_DIST_START, RESPAWN_CAM_DIST_END, e));
  if (band.landscape) {
    const near = respawnView.height / (2 * tanHalf * RESPAWN_CAM_LAND_FILL);
    dist = THREE.MathUtils.lerp(near * RESPAWN_CAM_LAND_START, near, e);
  }
  dist *= RESPAWN_CAM_PULL;
  const p = F.pos;
  // 機体の前方 = (-sin yaw, 0, -cos yaw)。正面から ang だけ回り込んだ位置
  const cx = p.x - Math.sin(ang) * dist, cz = p.z - Math.cos(ang) * dist;
  const cy = Math.max(getGroundHeightAt(cx, cz), p.y) + RESPAWN_CAM_HEIGHT;
  _rvPos.set(cx, cy, cz);
  _rvTarget.set(p.x, p.y + respawnView.lookUp, p.z);
  // 見る点を画面の band.ndcY に置く: カメラを上へ（ndcY が負なら）傾ける
  const pitch = Math.atan(-band.ndcY * tanHalf);
  // 横画面: 見る点を画面の band.ndcX に置く（右へ向けると見る点は左へ）
  const aspect = (window.innerWidth || 1) / (window.innerHeight || 1);
  const yaw = Math.atan(band.ndcX * tanHalf * aspect);
  return { pos: _rvPos, target: _rvTarget, pitch, yaw, halfHeight: respawnView.height / 2 };
}

function applyRespawnCameraBeforeRender() {
  const v = getRespawnCamView();
  if (!v) return;
  respawnView.saved = { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov };
  camera.position.copy(v.pos);
  camera.lookAt(v.target);
  camera.rotateY(v.yaw);
  camera.rotateX(v.pitch);
  if (v.from > 0) camera.quaternion.slerp(downCam.quat, v.from);
  camera.fov = v.fov || RESPAWN_CAM_FOV;
  camera.updateProjectionMatrix();
}
function restoreRespawnCameraAfterRender() {
  const s = respawnView.saved;
  if (!s) return;
  camera.position.copy(s.pos);
  camera.quaternion.copy(s.quat);
  camera.fov = s.fov;
  camera.updateProjectionMatrix();
  respawnView.saved = null;
}

// 画面の向き・大きさが変わったら、カウントダウンの大きさと機体を入れる範囲を測り直す
window.addEventListener('resize', () => {
  if (!isRespawnScreenShown()) return;
  requestAnimationFrame(() => { fitRespawnCountdown(); measureRespawnBand(); });
});
