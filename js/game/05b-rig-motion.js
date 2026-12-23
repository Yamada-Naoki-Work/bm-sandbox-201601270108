// ============================================================================
// 05b-rig-motion.js
// Blender で作った動き（骨のコマごとの回転）を、機体（メサイア）の見た目に重ねて再生する
//  - 動きのファイルは tools/blender/bm_motion.py が書き出す JSON（形は下の parseRigMotion、使い方は tools/blender/README.md）
//  - 計算で作る姿勢（applyPlayerRigPose・applyRivalRigPose）のあとに重ね、次の刻みの前に元へ戻す（restoreRigMotion）。
//    見た目だけで、当たり判定・弾の出る位置・移動は変わらない。地上の敵メカとドローンは対象外
//  - 動きの置き場所: リポジトリの assets/motions/*.json（全員に効く。build.py が 06c-rig-motions-data.js にする）と、
//    この端末で読み込んだもの（モーションビューワーから。localStorage。端末の設定が優先）
// 主な定義: RIG_MOTION_BONES, RIG_MOTION_SLOTS, rigMotions, parseRigMotion, importRigMotion, setRigMotionUse, captureRigRest, restoreRigMotion, updateRigMotion, applyRigMotionFrame
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const RIG_MOTION_BONES = ['pelvis', 'spine_01', 'head', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r',
  'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r', 'wing_l', 'wing_r'];
// 試合で置き換えられる動作。名前はモーションビューワーの動きと同じ（docs/texts.md の viewer.m_*）
const RIG_MOTION_SLOTS = ['IDLE', 'FRONT_BOOST', 'RE_BOOST', 'SLIDE_R', 'SLIDE_L', 'JUMP', 'BACK_BOOST', 'HARD_BRAKE', 'RETRO_BRAKE',
  'STABLE_BURST', 'COVER', 'LANDING', 'SHOT_R', 'SHOT_L', 'SLASH_R', 'SLASH_L'];
const RIG_MOTION_BLEND = 0.12;          // 動きの切り替わりをなじませる時間（秒）
const RIG_MOTION_LAND_SPEED = 8;        // これより速く落ちて着地したら LANDING（m/秒）
const RIG_MOTION_MAX_FRAMES = 1800;
const RIG_MOTION_STORE = 'bm.rigMotions.v1';

// clips: 名前 → 動き。use: 動作 → 名前（'' は「使わない」）。user: この端末で読み込んだもの
const rigMotions = { clips: new Map(), use: {}, active: 0 };

// ---------------------------------------------------------------- 動きのファイル
// { format:'bm-motion', v:1, name, fps, frames, loop, slot?, root:{r,p}, bones:{ 骨: {r:[x,y,z,w,…], p:[x,y,z,…]} } }
//   r: 親の骨から見た、基準の姿勢からの回転（四元数）。p: 同じく位置のずれ（m）。1コマ分だけなら、ずっと同じ値
//   座標はゲームと同じ（右・上・後ろ）
function parseRigMotion(text) {
  const d = typeof text === 'string' ? JSON.parse(text) : text;
  if (!d || d.format !== 'bm-motion' || d.v !== 1) throw new Error('format');
  const n = d.frames, okNum = (a, k) => Array.isArray(a) && (a.length === k || a.length === k * n) && a.every(Number.isFinite);
  if (!Number.isInteger(n) || n < 1 || n > RIG_MOTION_MAX_FRAMES || !(d.fps > 0 && d.fps <= 240) || typeof d.name !== 'string' || !d.name.trim()) throw new Error('range');
  const track = (t) => {
    if (!t) return null;
    if ((t.r && !okNum(t.r, 4)) || (t.p && !okNum(t.p, 3))) throw new Error('track');
    return { r: t.r || null, p: t.p || null };
  };
  const bones = {};
  for (const b of RIG_MOTION_BONES) if (d.bones && d.bones[b]) bones[b] = track(d.bones[b]);
  if (!Object.keys(bones).length) throw new Error('bones');
  return { format: d.format, v: 1, name: d.name.trim().slice(0, 40), fps: d.fps, frames: n, loop: !!d.loop,
    slot: RIG_MOTION_SLOTS.includes(d.slot) ? d.slot : null, root: track(d.root), bones };
}
function refreshRigMotionUse() { rigMotions.active = RIG_MOTION_SLOTS.filter((s) => getRigMotionFor(s)).length; }
function getRigMotionFor(slot) { return rigMotions.clips.get(rigMotions.use[slot]) || null; }
function saveRigMotions() {
  refreshRigMotionUse();
  const clips = [...rigMotions.clips.values()].filter((c) => c.user).map(({ user, ...c }) => c);
  try { localStorage.setItem(RIG_MOTION_STORE, JSON.stringify({ clips, use: rigMotions.use })); return true; } catch (_) { return false; }
}
// 読み込む。名前が動作と同じ（JUMP など）か slot があれば、その動作で使うようにする。返り値 { clip, saved }
function importRigMotion(text) {
  const clip = parseRigMotion(text);
  clip.user = true;
  rigMotions.clips.set(clip.name, clip);
  const slot = clip.slot || (RIG_MOTION_SLOTS.includes(clip.name) ? clip.name : null);
  if (slot) rigMotions.use[slot] = clip.name;
  return { clip, slot, saved: saveRigMotions() };
}
function getRigMotionSlotOf(name) { return RIG_MOTION_SLOTS.find((s) => rigMotions.use[s] === name) || ''; }
function setRigMotionUse(name, slot) {
  for (const s of RIG_MOTION_SLOTS) if (rigMotions.use[s] === name) rigMotions.use[s] = '';
  if (slot) rigMotions.use[slot] = name;
  return saveRigMotions();
}
function removeRigMotion(name) {
  rigMotions.clips.delete(name);
  for (const s of Object.keys(rigMotions.use)) if (rigMotions.use[s] === name) delete rigMotions.use[s];
  loadBuiltInRigMotions(false);   // 同じ名前の、最初から入っている動きがあれば戻す
  return saveRigMotions();
}
function loadBuiltInRigMotions(overwrite) {
  for (const d of RIG_MOTION_DATA) {
    if (!overwrite && rigMotions.clips.has(d.name)) continue;
    const clip = parseRigMotion(d);
    rigMotions.clips.set(clip.name, clip);
    const slot = clip.slot || (RIG_MOTION_SLOTS.includes(clip.name) ? clip.name : null);
    if (slot && rigMotions.use[slot] === undefined) rigMotions.use[slot] = clip.name;
  }
}
(function loadRigMotions() {
  loadBuiltInRigMotions(true);
  try {
    const s = JSON.parse(localStorage.getItem(RIG_MOTION_STORE) || 'null');
    if (s) {
      for (const c of s.clips || []) { try { const clip = parseRigMotion(c); clip.user = true; rigMotions.clips.set(clip.name, clip); } catch (_) { /* 壊れた動きは飛ばす */ } }
      for (const [k, v] of Object.entries(s.use || {})) if (RIG_MOTION_SLOTS.includes(k) && typeof v === 'string') rigMotions.use[k] = v;
    }
  } catch (_) { /* 保存が使えない環境 */ }
  refreshRigMotionUse();
})();

// ---------------------------------------------------------------- 再生
// 基準の姿勢（全部の関節の回転が 0）を覚える。buildMechRig の最後で呼ぶ
function captureRigRest(root) {
  const nodes = {};
  root.traverse((o) => { if (RIG_MOTION_BONES.includes(o.name)) nodes[o.name] = { node: o, p: o.position.clone(), q: o.quaternion.clone() }; });
  return nodes;
}
const _rmQ = new THREE.Quaternion(), _rmQ2 = new THREE.Quaternion(), _rmP = new THREE.Vector3(), _rmX = new THREE.Vector3(1, 0, 0), _rmY = new THREE.Vector3(0, 1, 0);
// t 秒の回転と位置のずれ（コマの間は補間）
function sampleRigTrack(clip, tr, t, q, p) {
  const f = THREE.MathUtils.clamp(t * clip.fps, 0, clip.frames - 1), i = Math.floor(f), k = f - i;
  q.identity(); p.set(0, 0, 0);
  if (!tr) return;
  if (tr.r) {
    if (tr.r.length === 4) q.fromArray(tr.r);
    else { q.fromArray(tr.r, i * 4); if (k > 0) q.slerp(_rmQ2.fromArray(tr.r, (i + 1) * 4), k); }
    q.normalize();
  }
  if (tr.p) {
    if (tr.p.length === 3) p.fromArray(tr.p);
    else { p.fromArray(tr.p, i * 3); if (k > 0) { const j = (i + 1) * 3; p.x += (tr.p[j] - p.x) * k; p.y += (tr.p[j + 1] - p.y) * k; p.z += (tr.p[j + 2] - p.z) * k; } }
  }
}
// 重ねた分を外し、計算の姿勢に戻す（計算の姿勢は前の刻みの値から続けて求めるため）
function restoreRigMotion(rig) {
  const s = rig.motionStash;
  if (!s) return;
  rig.motionStash = null;
  for (const [o, px, py, pz, rx, ry, rz] of s) { o.position.set(px, py, pz); o.rotation.set(rx, ry, rz); }
}
function stashRigPose(rig) {
  const s = [];
  const put = (o) => s.push([o, o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z]);
  put(rig.root);
  for (const n in rig.motionRest) put(rig.motionRest[n].node);
  rig.motionStash = s;
}

function snapshotRigPose(rig, yaw) {
  const o = { yaw, root: { q: rig.root.quaternion.clone(), p: rig.root.position.clone() } };
  for (const n in rig.motionRest) { const b = rig.motionRest[n].node; o[n] = { q: b.quaternion.clone(), p: b.position.clone() }; }
  return o;
}

// いまの動作。rest: 何もしていない（1回きりの動きは、この間は最後まで続ける）
function pickRigMotionSlot(m, st) {
  if (m.leftMeleeSwingTimer > 0) return { slot: 'SLASH_L' };
  if (m.rightMeleeSwingTimer > 0) return { slot: 'SLASH_R' };
  if (isStableBurstEngaged(m)) return { slot: 'STABLE_BURST' };
  if (isCoverActive(m)) return { slot: 'COVER' };
  const fwd = -m.vel.x * Math.sin(m.yaw) - m.vel.z * Math.cos(m.yaw), side = m.vel.x * Math.cos(m.yaw) - m.vel.z * Math.sin(m.yaw);
  if (m.state === 'BOOST') {
    if (fwd < 0) return { slot: 'BACK_BOOST' };
    return { slot: m.boostStage === 2 && getRigMotionFor('RE_BOOST') ? 'RE_BOOST' : 'FRONT_BOOST' };
  }
  if (m.state === 'SLIDE') return { slot: side >= 0 ? 'SLIDE_R' : 'SLIDE_L' };
  if (m.state === 'JUMP') return { slot: 'JUMP' };
  if (m.state === 'BRAKE') return { slot: 'HARD_BRAKE' };
  if (m.airBrakeActive) return { slot: 'RETRO_BRAKE' };
  if (m.isGrounded && !st.grounded && st.fall > RIG_MOTION_LAND_SPEED) return { slot: 'LANDING' };
  return { slot: m.isGrounded ? 'IDLE' : null, rest: true };
}

// 計算の姿勢のあとに毎刻み呼ぶ
function updateRigMotion(m, rig, dt) {
  let st = m.rigMotion;
  if (!rigMotions.active && !(st && (st.clip || st.k < 1))) return;
  if (!st) st = m.rigMotion = { clip: null, slot: null, t: 0, timer: 0, grounded: true, fall: 0, k: 1, from: null, out: null, rec: { l: 0, r: 0 }, shot: { l: null, r: null } };
  const want = pickRigMotionSlot(m, st);
  st.fall = m.isGrounded ? 0 : Math.max(0, -m.vel.y);
  st.grounded = m.isGrounded;
  const again = m.stateTimer > st.timer + 0.05;   // 同じ動作をもう一度した（連続ブーストなど）
  st.timer = m.stateTimer;
  st.t += dt;
  const done = !st.clip || (!st.clip.loop && st.t * st.clip.fps >= st.clip.frames - 1);
  let slot = want.slot;
  if (want.rest && st.clip && !done && st.slot !== 'IDLE' && st.slot !== 'COVER' && st.slot !== 'STABLE_BURST' && rigMotions.clips.get(st.clip.name) === st.clip) slot = st.slot;
  const clip = slot ? getRigMotionFor(slot) : null;
  if (clip !== st.clip || (clip && slot === want.slot && !want.rest && (slot !== st.slot || again))) {
    st.from = st.out || snapshotRigPose(rig, Number.isFinite(m.legYaw) ? m.legYaw : m.yaw);   // 直前の見た目からなじませる
    st.k = 0;
    st.clip = clip; st.t = 0;
  }
  st.slot = slot;
  // 射撃: 撃った腕だけに重ねる（移動の動きはそのまま）
  for (const [s, key, rec] of [['l', 'SHOT_L', m.leftRecoil || 0], ['r', 'SHOT_R', m.rightRecoil || 0]]) {
    if (rec > st.rec[s] + 0.05) { const c = getRigMotionFor(key); st.shot[s] = c ? { c, t: 0 } : null; }
    else if (st.shot[s]) { st.shot[s].t += dt; if (st.shot[s].t * st.shot[s].c.fps > st.shot[s].c.frames + RIG_MOTION_BLEND * st.shot[s].c.fps) st.shot[s] = null; }
    st.rec[s] = rec;
  }
  st.k = Math.min(1, st.k + dt / RIG_MOTION_BLEND);
  if (!st.clip && st.k >= 1 && !st.shot.l && !st.shot.r) { st.out = st.from = null; return; }

  stashRigPose(rig);
  if (st.clip && st.clip.loop) st.t %= st.clip.frames / st.clip.fps;
  const mix = st.from && st.k < 1 ? st.k * st.k * (3 - 2 * st.k) : 1;
  const legYaw = Number.isFinite(m.legYaw) ? m.legYaw : m.yaw;
  const out = {};
  const write = (name, node, q, p) => {   // q, p が null なら計算の姿勢のまま。from から mix だけ寄せる
    if (q) { node.quaternion.copy(q); if (p) node.position.copy(p); }
    const f = mix < 1 && st.from[name];
    if (f) { _rmQ2.copy(node.quaternion); node.quaternion.copy(f.q).slerp(_rmQ2, mix); if (name !== 'root') node.position.lerpVectors(f.p, node.position, mix); }
    out[name] = { q: node.quaternion.clone(), p: node.position.clone() };
  };
  if (st.clip) { sampleRigTrack(st.clip, st.clip.root, st.t, _rmQ, _rmP); _rmQ.premultiply(_rmQ2.setFromAxisAngle(_rmY, legYaw)); }
  if (st.from && st.from.root && mix < 1) st.from.root.q.premultiply(_rmQ2.setFromAxisAngle(_rmY, wrapAngle(legYaw - st.from.yaw)));   // 向きを変えながらでも、なじませる元がずれないように
  write('root', rig.root, st.clip ? _rmQ : null, null);   // 位置はゲームの移動のまま
  if (st.from) st.from.yaw = legYaw;
  out.yaw = legYaw;
  for (const name in rig.motionRest) {
    const r = rig.motionRest[name];
    if (!st.clip || !st.clip.bones[name]) { write(name, r.node, null, null); continue; }
    sampleRigTrack(st.clip, st.clip.bones[name], st.t, _rmQ, _rmP);
    _rmQ.multiply(r.q); _rmP.add(r.p);
    if (name === 'spine_01') _rmQ.premultiply(_rmQ2.setFromAxisAngle(_rmY, wrapAngle(m.yaw - legYaw)));   // 脚を固定していても照準の向きを向く
    const arm = name === 'upperarm_l' ? 'l' : name === 'upperarm_r' ? 'r' : null;
    if (arm && !st.shot[arm] && st.rec[arm] > 0) _rmQ.premultiply(_rmQ2.setFromAxisAngle(_rmX, st.rec[arm] * 0.9));   // 射撃の反動
    write(name, r.node, _rmQ, _rmP);
  }
  st.out = out;
  for (const s of ['l', 'r']) {
    const sh = st.shot[s];
    if (!sh) continue;
    const len = (sh.c.frames - 1) / sh.c.fps, w = Math.min(1, sh.t / 0.03, Math.max(0, 1 - (sh.t - len) / RIG_MOTION_BLEND));
    for (const b of ['upperarm_', 'lowerarm_', 'hand_']) {
      const r = rig.motionRest[b + s];
      if (!r || !sh.c.bones[b + s]) continue;
      sampleRigTrack(sh.c, sh.c.bones[b + s], sh.t, _rmQ, _rmP);
      r.node.quaternion.slerp(_rmQ.multiply(r.q), w);
      r.node.position.lerp(_rmP.add(r.p), w);
    }
  }
}

// 1コマ分をそのまま当てる（モーションビューワー用。機体の移動も Blender のとおり）
function applyRigMotionFrame(rig, clip, frame) {
  const t = frame / clip.fps;
  sampleRigTrack(clip, clip.root, t, _rmQ, _rmP);
  rig.root.quaternion.copy(_rmQ);
  rig.root.position.copy(_rmP);
  for (const name in rig.motionRest) {
    const r = rig.motionRest[name];
    sampleRigTrack(clip, clip.bones[name], t, _rmQ, _rmP);
    r.node.quaternion.copy(_rmQ.multiply(r.q));
    r.node.position.copy(_rmP.add(r.p));
  }
}
