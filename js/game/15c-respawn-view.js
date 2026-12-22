// ============================================================================
// 15c-respawn-view.js
// 撃破されてから再出撃するまでの待機（PLAYER_RESPAWN_WAIT 秒、11-combat.js）の見せ方
//  - 画面中央（ロックオンの「-LOCK ON-」が出るあたり）に赤い「-ENGAGE READY-」と、その下に再出撃までのカウントダウン（03.00s）
//  - 撃破したのがメサイア（ライバル機・対人VS の相手）なら、待機のあいだその機体を正面からとらえるカメラにし、
//    「KILLED BY」とエンブレム・パイロット名・メサイア名・とどめの武器を画面下に出す（ライバル意識を盛り立てる演出）
//    カメラは機体の正面を、低い位置からゆっくり回り込みながら寄る（RESPAWN_CAM_*）。描画の直前に差し替え、直後に戻す
//    （通常のカメラの計算は止めない。被弾のカメラシェイクと同じやり方）
//  - 対人VS の参加側は、再出撃の時刻をホストが決める。カウントダウンは手元の時計で 3 秒から数える
// 主な定義: respawnView, startRespawnView, updateRespawnView, applyRespawnCameraBeforeRender, restoreRespawnCameraAfterRender
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const RESPAWN_CAM_DIST_START = 15.0;    // 機体からの距離（m）: 始め → 終わり（ゆっくり寄る）
const RESPAWN_CAM_DIST_END = 9.5;
const RESPAWN_CAM_ANGLE_START = 0.75;   // 機体の正面からの角度（ラジアン）: 始め → 終わり（正面へ回り込む）
const RESPAWN_CAM_ANGLE_END = -0.2;
const RESPAWN_CAM_HEIGHT = 0.9;         // カメラの高さ（地面から m。低い位置から見上げる）
const RESPAWN_CAM_LOOK_UP = 1.8;        // 見る点の高さ（足元から m）。機体のモデルの大きさが測れないときだけ使う。ふだんはモデルの上下の真ん中を見る（画面の上下中央に入る）
const RESPAWN_CAM_FOV = 50;             // 寄りの画角（度）

const respawnView = {
  active: false,
  remaining: 0,
  killer: null,        // 撃破したメサイア（敵ユニット）。null ならカメラは通常のまま
  weapon: null,        // とどめの武器のコード
  elapsed: 0,
  saved: null,         // 差し替える前のカメラ
  lookUp: RESPAWN_CAM_LOOK_UP   // 見る点の高さ（足元から m）。撃破時に機体のモデルの上下の真ん中を測る
};
const _rvBox = new THREE.Box3();

const respawnViewEl = document.getElementById('respawnView');
const respawnCountEl = document.getElementById('respawnCountdown');
const killerInfoEl = document.getElementById('killerInfo');

function startRespawnView(killerEntity, weaponCode) {
  respawnView.active = true;
  respawnView.remaining = PLAYER_RESPAWN_WAIT;
  respawnView.elapsed = 0;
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
  // 見る点: 撃破者のモデルの上下の真ん中（機体が画面の上下中央に入る）
  respawnView.lookUp = RESPAWN_CAM_LOOK_UP;
  const root = respawnView.killer && respawnView.killer.rig && respawnView.killer.rig.root;
  if (root) {
    _rvBox.setFromObject(root);
    if (!_rvBox.isEmpty()) respawnView.lookUp = THREE.MathUtils.clamp((_rvBox.min.y + _rvBox.max.y) / 2 - respawnView.killer.mech.pos.y, 0.5, 4);
  }
  syncRespawnViewDom();
}

function stopRespawnView() {
  respawnView.active = false;
  respawnView.killer = null;
  syncRespawnViewDom();
}

function syncRespawnViewDom() {
  // 撃破者を映しているあいだは、レティクルなど照準まわりの HUD を隠す（画面の中央を相手の機体と表示に空ける）
  document.body.classList.toggle('killcam', Boolean(respawnView.active && respawnView.killer));
  if (!respawnViewEl) return;
  respawnViewEl.classList.toggle('hidden', !respawnView.active);
  if (respawnView.active && respawnCountEl) respawnCountEl.textContent = `${respawnView.remaining.toFixed(2).padStart(5, '0')}s`;
}

// フレームごと（描画の前）。撃破中だけ数え、再出撃・試合の終わりで閉じる
function updateRespawnView(frameDt) {
  if (!respawnView.active) return;
  if (!mech.isDestroyed || gameModeState.screen !== 'PLAYING') { stopRespawnView(); return; }
  respawnView.elapsed += frameDt;
  respawnView.remaining = Math.max(0, respawnView.remaining - frameDt);
  syncRespawnViewDom();
}

const _rvTarget = new THREE.Vector3();
function applyRespawnCameraBeforeRender() {
  const k = respawnView.active ? respawnView.killer : null;
  if (!k || !k.mech) return;
  respawnView.saved = { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov };
  const u = THREE.MathUtils.clamp(respawnView.elapsed / PLAYER_RESPAWN_WAIT, 0, 1);
  const e = 1 - Math.pow(1 - u, 2.2);   // 始めは速く、だんだんゆっくり
  const ang = (k.mech.yaw || 0) + THREE.MathUtils.lerp(RESPAWN_CAM_ANGLE_START, RESPAWN_CAM_ANGLE_END, e);
  const dist = THREE.MathUtils.lerp(RESPAWN_CAM_DIST_START, RESPAWN_CAM_DIST_END, e);
  const p = k.mech.pos;
  // 機体の前方 = (-sin yaw, 0, -cos yaw)。正面から ang だけ回り込んだ位置
  const cx = p.x - Math.sin(ang) * dist, cz = p.z - Math.cos(ang) * dist;
  const cy = Math.max(getGroundHeightAt(cx, cz), p.y) + RESPAWN_CAM_HEIGHT;
  camera.position.set(cx, cy, cz);
  _rvTarget.set(p.x, p.y + respawnView.lookUp, p.z);
  camera.lookAt(_rvTarget);
  camera.fov = RESPAWN_CAM_FOV;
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
