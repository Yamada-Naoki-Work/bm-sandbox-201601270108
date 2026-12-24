// ============================================================================
// 16b-model-viewer.js
// モデル・モーションビューワー（開発者向け。メインメニューの「共有・その他」と、⚙ 設定 →「開発」から開く）
//  - ゲームに出る機体（自機・ライバル機・地上の敵メカ・ドローン）と動きを、専用の場面でフリーカメラで見る。開いているあいだゲームは止まる
//  - 動きは、ゲームと同じ操作コマンド・姿勢の計算（applyPlayerRigPose など）を 1/60 秒ずつ進めて全コマを先に記録し、
//    それを再生する。だからコマ送り・コマ戻し・スライダーのどれでも、同じコマは必ず同じ姿勢になる
//    （地面は平ら。粒・土煙・ソニックブームなど場面に置くエフェクトは記録しない。噴射炎は出る）
//  - 停止中は、関節の丸印を指で引っぱるか、スライダーで回してポーズを取れる。変えたポーズはコマごとに覚える（閉じるまで）
//  - モデル名・モーション名・まとめ（コマ番号・変えた関節の角度つき）をクリップボードにコピーできる
// 動きを足すとき: VIEWER_MESSIAH_MOTIONS に1行足し、docs/texts.md に viewer.m_<キー> を足す
// 主な定義: modelViewer, VIEWER_MESSIAH_MOTIONS, openModelViewer, closeModelViewer, updateModelViewerFrame, bakeViewerClip
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const VIEWER_FPS = 60;
const VIEWER_WARMUP = 60;          // 記録の前に、立ち姿勢が落ち着くまで進めるコマ数
const VIEWER_SPEEDS = [0.05, 0.1, 0.25, 0.5, 1];
const VIEWER_FOV = 40;
const VIEWER_JOINT_PICK_PX = 30;   // 関節の丸印に触れたとみなす距離（px）
const VIEWER_JOINT_DRAG = 0.011;   // 丸印を引っぱったときの回転（rad/px）

// ---------------------------------------------------------------- モデルの一覧
const VIEWER_MESSIAH_VIEW = { size: 4.4, focusY: 1.55 };   // メサイア（全高 3.33m）が収まる大きさと、見る高さ
function getViewerModels() {
  const list = [
    { key: 'PLAYER_FRAME', group: 'messiah', label: tx('viewer.model_frame'), kind: 'PLAYER', style: 'FRAME', palette: PLAYER_PALETTES.FRAME, ...VIEWER_MESSIAH_VIEW },
    { key: 'RIVAL_FRAME', group: 'messiah', label: tx('viewer.model_rival_frame'), kind: 'RIVAL', style: 'FRAME', palette: RIVAL_PALETTE, ...VIEWER_MESSIAH_VIEW },
    { key: 'PLAYER_IRONCLAD', group: 'messiah', label: tx('viewer.model_ironclad'), kind: 'PLAYER', style: 'IRONCLAD', palette: PLAYER_PALETTES.IRONCLAD, ...VIEWER_MESSIAH_VIEW },
    { key: 'PLAYER_VANGUARD', group: 'messiah', label: tx('viewer.model_vanguard'), kind: 'PLAYER', style: 'VANGUARD', palette: PLAYER_PALETTES.VANGUARD, ...VIEWER_MESSIAH_VIEW },
    { key: 'RIVAL_IRONCLAD', group: 'messiah', label: tx('viewer.model_rival', { style: 'IRONCLAD' }), kind: 'RIVAL', style: 'IRONCLAD', palette: RIVAL_PALETTE, ...VIEWER_MESSIAH_VIEW },
    { key: 'RIVAL_VANGUARD', group: 'messiah', label: tx('viewer.model_rival', { style: 'VANGUARD' }), kind: 'RIVAL', style: 'VANGUARD', palette: RIVAL_PALETTE, ...VIEWER_MESSIAH_VIEW }
  ];
  for (const cfgs of Object.values(ENEMY_CONFIGS_BY_AREA)) {
    for (const c of cfgs) list.push({ key: c.name.replace(/[^A-Z0-9]+/g, '_'), group: 'enemy', label: c.name, kind: 'MECH', style: c.style, palette: c.palette, ...VIEWER_MESSIAH_VIEW });
  }
  list.push({ key: 'DRONE', group: 'drone', label: tx('viewer.model_drone'), kind: 'DRONE' });
  list.push(...getViewerDesignModels());   // 設計中のモデル（16g-viewer-design-model.js）
  return list;
}

// ---------------------------------------------------------------- モーションの一覧
// at: [秒, 処理(m)] の並び（その時刻に1回）。each: 毎コマの処理(m, t)。start: 記録を始める直前の処理。dur: 長さ（秒）
const vTap = (m) => execMechCommand(m, { type: 'TAP' });
const vFlick = (dx, dy) => (m) => execMechCommand(m, { type: 'FLICK', dx, dy });
const vRetro = (from, to) => (m, t) => { if (t >= from && t < to) execMechCommand(m, { type: 'RETRO', initial: t - from < 0.5 / VIEWER_FPS }); };
const vShot = (arm) => (m) => { m[arm === 'LEFT' ? 'leftRecoil' : 'rightRecoil'] = Math.min(1.1, (WEAPONS[m.equippedArms[arm]].recoil || 0.65) * 1.15); };
// ブレードの突進（execTap の近接攻撃と同じ値。10m 先の相手へ）
const vSlash = (arm) => (m) => {
  const v0 = m.vel.clone(), v = Math.min(MECH_PARAMS.MELEE_DASH_MAX_SPEED, 10 * 3.1);
  m.vel.set(-Math.sin(m.yaw) * v, m.vel.y, -Math.cos(m.yaw) * v);
  m.state = 'MELEE'; m.boostSource = 'NONE'; m.stateTimer = m.meleeSwingTimer = 0.34;
  m[arm === 'LEFT' ? 'leftMeleeSwingTimer' : 'rightMeleeSwingTimer'] = 0.34;
  const dv = m.vel.clone().sub(v0);
  m.thrusterKick = m.thrusterFlash = Math.min(THRUSTER_KICK_MAX, dv.length() / THRUSTER_KICK_DV);
  m.thrusterKickDir = dv.normalize(); m.thrusterKickSerial = (m.thrusterKickSerial || 0) + 1; m.thrusterKickType = 'TAP';
};
// 上下 deg 度・20m 先の相手をロックオンしたことにする（null で外す）。弾を受けたことにする（x: 右へ、z: 後ろへ押される）
const vLock = (deg) => (m) => { m.lock.lockedTarget = deg === null ? null : { alive: true, get pos() { return new THREE.Vector3(m.pos.x - Math.sin(m.yaw) * 20, m.pos.y + 20 * Math.tan(deg * Math.PI / 180), m.pos.z - Math.cos(m.yaw) * 20); } }; };
const vHit = (x, z) => (m) => noteFrameHit(m, 18, { x, z });
const VIEWER_WRECK = [
  { key: 'WRECK_R', dur: 2.0, wreck: 1 },
  { key: 'WRECK_L', dur: 2.0, wreck: -1 }
];
const VIEWER_MESSIAH_MOTIONS = [
  { key: 'IDLE', dur: 4.0 },
  { key: 'FRONT_BOOST', dur: 2.0, at: [[0.2, vTap]] },
  { key: 'RE_BOOST', dur: 2.2, at: [[0.2, vTap], [0.5, vTap]] },
  { key: 'SLIDE_R', dur: 1.8, at: [[0.2, vFlick(90, 0)]] },
  { key: 'SLIDE_L', dur: 1.8, at: [[0.2, vFlick(-90, 0)]] },
  { key: 'CUTBACK', dur: 2.2, at: [[0.2, vFlick(90, 0)], [0.6, vFlick(-90, 0)]] },
  { key: 'JUMP', dur: 2.2, at: [[0.2, vFlick(0, -90)]] },
  { key: 'JUMP_FRONT', dur: 2.6, at: [[0.2, vFlick(0, -90)], [0.55, vTap]] },
  { key: 'AIR_SLIDE', dur: 2.6, at: [[0.2, vFlick(0, -90)], [0.55, vFlick(90, 0)]] },
  { key: 'FALL', dur: 1.6, start: (m) => { m.pos.y = 22; m.vel.y = -2; m.isGrounded = false; } },
  { key: 'CATAPULT', dur: 2.2, start: (m) => { m.pos.y = 14; m.vel.set(0, 4, -46); m.isGrounded = false; } },
  { key: 'BACK_BOOST', dur: 1.8, at: [[0.2, vFlick(0, 90)]] },
  { key: 'CHAIN_BACK', dur: 2.2, at: [[0.2, vFlick(0, 90)], [0.6, vFlick(0, 90)]] },
  { key: 'HARD_BRAKE', dur: 1.8, at: [[0.2, vTap], [0.65, vFlick(0, 90)]] },
  { key: 'RETRO_BRAKE', dur: 2.0, at: [[0.2, vTap]], each: vRetro(0.5, 1.4) },
  { key: 'STABLE_BURST', dur: 2.4, each: vRetro(0.1, 0.5), at: [[1.7, exitStableBurstMode]] },
  { key: 'COVER', dur: 2.6, at: [
    [0.2, (m) => { m.cover.active = true; m.cover.baseYaw = m.yaw; }],
    [1.2, (m) => { m.coverPopTimer = MECH_PARAMS.COVER_POP_TIME; }], [1.3, vShot('RIGHT')],
    [2.1, exitCoverState]] },
  { key: 'SHOT_R', dur: 1.2, at: [[0.2, vShot('RIGHT')]] },
  { key: 'SHOT_L', dur: 1.2, at: [[0.2, vShot('LEFT')]] },
  { key: 'AIM', dur: 1.4, at: [[0.2, vLock(0)], [1.0, vLock(null)]] },
  { key: 'AIM_UP', dur: 1.6, at: [[0.2, vLock(50)], [1.1, vLock(null)]] },
  { key: 'AIM_DOWN', dur: 1.6, at: [[0.2, vLock(-40)], [1.1, vLock(null)]] },
  { key: 'HIT_FRONT', dur: 1.2, at: [[0.2, vHit(0, 1)]] },
  { key: 'HIT_BACK', dur: 1.2, at: [[0.2, vHit(0, -1)]] },
  { key: 'HIT_SIDE', dur: 1.2, at: [[0.2, vHit(1, 0)]] },
  { key: 'SLASH_R', dur: 1.4, arms: { RIGHT: 'BL' }, at: [[0.2, vSlash('RIGHT')]] },
  { key: 'SLASH_L', dur: 1.9, arms: { LEFT: 'BL' }, at: [[0.2, vSlash('LEFT')]] },
  { key: 'PILE_L', dur: 1.8, arms: { LEFT: 'PB' }, at: [[0.2, vSlash('LEFT')]] },
  { key: 'STEP_UP', dur: 1.2, at: [[0.3, (m) => { m.pos.y += MAX_GROUND_STEP_UP; m.viewerGroundY = m.pos.y; }]] },
  { key: 'LANDING', dur: 1.8, start: (m) => { m.pos.y = 10; m.vel.y = -8; m.isGrounded = false; } },
  { key: 'TURN', dur: 1.6, each: (m, t) => { if (t >= 0.2 && t < 0.9) m.yaw += (Math.PI / 2 / 0.7) / VIEWER_FPS; } },
  ...VIEWER_WRECK
];
const VIEWER_FRAME_ONLY = ['AIM', 'AIM_UP', 'AIM_DOWN', 'HIT_FRONT', 'HIT_BACK', 'HIT_SIDE'];   // 今までの機体には無い動き
const VIEWER_ENEMY_MOTIONS = [
  { key: 'IDLE', dur: 1.0 },
  { key: 'WALK', dur: (Math.PI * 2 / 7.5) * 2, walk: 7.5 },
  ...VIEWER_WRECK
];
const VIEWER_DRONE_MOTIONS = [
  { key: 'HOVER', dur: 1.0, v: [0, 0] },
  { key: 'FLY_FORWARD', dur: 2.0, v: [0, DRONE_MAX_SPEED] },
  { key: 'FLY_BACK', dur: 2.0, v: [0, -DRONE_MAX_SPEED] },
  { key: 'FLY_RIGHT', dur: 2.0, v: [DRONE_MAX_SPEED, 0] },
  { key: 'FLY_LEFT', dur: 2.0, v: [-DRONE_MAX_SPEED, 0] }
];
const VIEWER_CLIP_PREFIX = 'BLENDER:';   // Blender の動き（05b-rig-motion.js）
function getViewerMotions(kind) {
  if (kind === 'DRONE') return VIEWER_DRONE_MOTIONS;
  if (kind === 'MECH') return VIEWER_ENEMY_MOTIONS;
  if (kind === 'DESIGN') return getDesignMotions();
  if (kind === 'WEAPON') return getDesignWeaponMotions();
  if (modelViewer.model && modelViewer.model.style === 'FRAME') return VIEWER_MESSIAH_MOTIONS;   // Blender の動きは、今までの機体の関節用
  return [...VIEWER_MESSIAH_MOTIONS.filter((x) => !VIEWER_FRAME_ONLY.includes(x.key)), ...[...rigMotions.clips.values()].map((c) => ({ key: VIEWER_CLIP_PREFIX + c.name, clip: c, dur: c.frames / c.fps }))];
}
function viewerMotionLabel(key) { return key.startsWith(VIEWER_CLIP_PREFIX) ? key.slice(VIEWER_CLIP_PREFIX.length) : tx(`viewer.m_${key.toLowerCase()}`); }

// ---------------------------------------------------------------- 状態
const modelViewer = {
  open: false,
  mode: 'motion',                   // 'motion'（モデル・モーション）/ 'fx'（エフェクト。16c-effect-viewer.js）
  effect: null, stageGroup: null,
  scene: null, camera: null, light: null, ground: null, markers: [],
  models: [], model: null, motion: null, rig: null, bones: [],
  nodes: [], mats: [], rest: null, clip: null,
  frame: 0, time: 0, playing: true, speed: 1, loop: true, follow: true,
  showJoints: true, sel: null, posMode: false,
  edits: new Map(),                 // 'モデル|モーション|コマ' → { 骨: [rx, ry, rz, px, py, pz] }
  undo: [],
  cam: { yaw: 0, pitch: 0, dist: 6, pan: new THREE.Vector3() },
  offX: 0, offY: 0, pointers: new Map(), drag: null
};
const viewerEl = (id) => document.getElementById(id);
const viewerBoneLabel = (name) => tx(`viewer.b_${name}`);

function buildViewerScene() {
  const V = modelViewer;
  V.scene = new THREE.Scene();
  V.scene.background = new THREE.Color(bmHex('slate-800'));
  // 床と光はひとまとめにして、エフェクトのときはゲームの場面へ移す
  V.stageGroup = new THREE.Group();
  V.scene.add(V.stageGroup);
  V.hemi = new THREE.HemisphereLight(bmHex('white'), bmHex('slate-700'), 0.95);
  V.light = new THREE.DirectionalLight(bmHex('white'), 1.0);
  V.light.castShadow = true;
  V.light.shadow.mapSize.set(1024, 1024);
  Object.assign(V.light.shadow.camera, { near: 1, far: 40, left: -5, right: 5, top: 5, bottom: -5 });
  V.ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color: bmHex('slate-800'), roughness: 1 }));
  V.ground.rotation.x = -Math.PI / 2;
  V.ground.receiveShadow = true;
  const grid = V.grid = new THREE.GridHelper(300, 300, bmHex('sky-400'), bmHex('slate-300'));   // 1 目盛り = 1m
  grid.position.y = 0.004;
  grid.material.transparent = true;
  grid.material.opacity = 0.4;
  V.stageGroup.add(V.hemi, V.light, V.light.target, V.ground, grid);
  setViewerStageLook(true);
  V.camera = new THREE.PerspectiveCamera(VIEWER_FOV, 1, 0.05, 400);
}

// 舞台の明るさ（光るエフェクトは暗いほうが見やすい）
function setViewerStageLook(bright) {
  const V = modelViewer, night = bright && V.night;     // night: 「🌙 暗所」（カメラの光のにじみを見る。モデル・モーションのときだけ）
  V.hemi.intensity = night ? 0.3 : bright ? 0.95 : 0.6;
  V.light.intensity = night ? 0.12 : bright ? 1.0 : 0.7;
  V.grid.material.opacity = night ? 0.08 : bright ? 0.4 : 0.14;
  V.ground.material.color.setHex(bmHex(bright && !night ? 'slate-800' : 'slate-900'));
  V.scene.background.setHex(bmHex(bright && !night ? 'slate-800' : 'slate-950'));
}

// 1機ぶんの部品を捨てる（模様は噴射の粒と共有なので捨てない）
function disposeViewerRig() {
  const V = modelViewer;
  if (V.rig) {
    V.rig.root.parent.remove(V.rig.root);
    V.rig.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }
  for (const k of V.markers) { V.scene.remove(k); k.geometry.dispose(); k.material.dispose(); }
  V.markers = [];
  V.rig = null;
}

function setViewerModel(key) {
  const V = modelViewer;
  const model = V.models.find((x) => x.key === key) || V.models[0];
  if (deferDesignModel(model)) return;   // データを読み込んでから、もう一度ここへ来る
  const prevMotion = V.motion ? V.motion.key : null, prevSize = V.model && V.model.size;
  disposeViewerRig();
  V.model = model;
  viewerEl('viewerModel').value = model.key;
  const rig = model.kind === 'DRONE' ? buildDroneRig() : model.kind === 'DESIGN' ? buildDesignRig(model) : model.kind === 'WEAPON' ? buildDesignWeaponRig(model) : buildMessiahRig(model.palette, model.style);
  if (V.mode !== 'fx') V.scene.add(rig.root);   // 作った時点ではゲームの場面に入っているので、こちらへ移す（エフェクトはゲームの場面のまま）
  if (model.kind === 'DRONE') { rig.root.name = 'root'; rig.body.name = 'drone_body'; }
  V.rig = rig;
  if (rig.jetSprays) for (const s of rig.jetSprays) s.points.visible = false;   // 噴射の粒は記録しない
  // 記録する物: 粒以外の全部の部品の位置・向き・大きさ・表示と、噴射炎・ブレードの光り方
  V.nodes = [];
  const mats = new Set();
  rig.root.traverse((o) => {
    if (o.isPoints || o.userData.viewerSkip) return;
    V.nodes.push(o);
    if (o.material && o.material.transparent) mats.add(o.material);
  });
  V.mats = [...mats];
  V.rest = captureViewerFrame();
  V.bones = (model.kind === 'DRONE' ? ['root', 'drone_body'] : rig.jointNames || [...RIG_BONES, 'wing_l', 'wing_r'])
    .map((name) => (rig.frame && name !== 'root' ? rig.frame.node[name] : V.nodes.find((o) => o.name === name))).filter(Boolean);
  for (const b of V.bones) {
    const k = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: bmHex('sky-400'), depthTest: false, transparent: true, opacity: 0.8 }));
    k.renderOrder = 50;
    k.userData.bone = b;
    V.scene.add(k);
    V.markers.push(k);
  }
  V.sel = V.bones.find((b) => b.name === 'spine_01') || V.bones[V.bones.length - 1];
  V.posMode = false;
  fillViewerMotions();
  if (V.mode === 'fx') setViewerEffect(V.effect ? V.effect.key : null); else setViewerMotion(prevMotion);
  if (V.open && prevSize !== model.size) { setViewerView(V.cam.yaw, V.cam.pitch); updateViewerCamera(true); }   // 大きさの違うモデルに替えたら、見る距離を合わせ直す
}

// エフェクトを選ぶ。見る距離はエフェクトの大きさに合わせる
function setViewerEffect(key) {
  const V = modelViewer, prev = V.effect;
  V.effect = VIEWER_EFFECTS.find((x) => x.key === key) || VIEWER_EFFECTS[0];
  viewerEl('viewerMotion').value = V.effect.key;
  V.time = 0; V.frame = 0; viewerFx.count = 0;
  if (V.effect !== prev) setViewerView(V.cam.yaw, V.cam.pitch);
  updateViewerCamera(true);
  setViewerFrame(0);
  syncViewerUi();
}
function getViewerLength() { return modelViewer.mode === 'fx' ? getViewerFxLength() : modelViewer.clip.length; }

function setViewerMode(mode) {
  const V = modelViewer;
  if (V.mode === mode) return;
  if (mode === 'motion') { V.mode = mode; leaveViewerFx(); } else { V.mode = mode; V.undo = []; enterViewerFx(); }
  fillViewerModels();
  const ok = V.models.some((x) => x.key === V.model.key);
  V.playing = true;
  setViewerModel(ok ? V.model.key : 'PLAYER_' + playerFrameStyle);
  setViewerView(V.cam.yaw, V.cam.pitch);
  updateViewerCamera(true);
  setViewerFrame(0);
}

function setViewerMotion(key) {
  const V = modelViewer;
  const list = getViewerMotions(V.model.kind);
  V.motion = list.find((x) => x.key === key) || list[0];
  viewerEl('viewerMotion').value = V.motion.key;
  V.clip = bakeViewerClip();
  V.undo = [];
  V.time = 0;
  setViewerFrame(0);
  syncViewerUi();
}

// ---------------------------------------------------------------- 記録と再生
const VIEWER_NODE_N = 10;
function captureViewerFrame() {
  const V = modelViewer;
  const a = new Float32Array(V.nodes.length * VIEWER_NODE_N + V.mats.length * 4);
  let i = 0;
  for (const o of V.nodes) {
    a[i++] = o.position.x; a[i++] = o.position.y; a[i++] = o.position.z;
    a[i++] = o.rotation.x; a[i++] = o.rotation.y; a[i++] = o.rotation.z;
    a[i++] = o.scale.x; a[i++] = o.scale.y; a[i++] = o.scale.z;
    a[i++] = o.visible ? 1 : 0;
  }
  for (const m of V.mats) { a[i++] = m.opacity; a[i++] = m.color.r; a[i++] = m.color.g; a[i++] = m.color.b; }
  return a;
}
function applyViewerFrameData(a) {
  const V = modelViewer;
  let i = 0;
  for (const o of V.nodes) {
    o.position.set(a[i], a[i + 1], a[i + 2]);
    o.rotation.set(a[i + 3], a[i + 4], a[i + 5]);
    o.scale.set(a[i + 6], a[i + 7], a[i + 8]);
    o.visible = a[i + 9] > 0.5;
    i += VIEWER_NODE_N;
  }
  for (const m of V.mats) { m.opacity = a[i]; m.color.setRGB(a[i + 1], a[i + 2], a[i + 3]); i += 4; }
}

// 選んだ動きを最初から最後まで進めて、全コマを記録する。ゲームの時刻・画面の状態は借りて、終わったら必ず元に戻す
function bakeViewerClip() {
  const V = modelViewer;
  const saved = { simTime, simTick, screen: gameModeState.screen, muted: worldFxMuted, clips: rigMotions.active };
  const frames = [];
  applyViewerFrameData(V.rest);
  if (V.model.kind === 'DESIGN') return bakeDesignClip();
  if (V.model.kind === 'WEAPON') return bakeDesignWeaponClip();
  V.rig.wreckFrom = null;
  V.rig.motionStash = null;
  if (V.motion.clip) {   // Blender の動きは、計算せずにそのまま当てる
    const n = Math.max(2, Math.round(V.motion.dur * VIEWER_FPS));
    for (let i = 0; i < n; i++) { applyRigMotionFrame(V.rig, V.motion.clip, i * V.motion.clip.fps / VIEWER_FPS); frames.push(captureViewerFrame()); }
    return frames;
  }
  V.rig.thrusterKickSeen = 0;   // 前に記録した動きの「ドンッ」の合図を忘れる
  try {
    worldFxMuted = true;
    rigMotions.active = 0;   // 元からある動きは、Blender の動きに置き換えていても、計算の姿勢のまま見せる
    gameModeState.screen = 'PLAYING';
    simTime = 0; simTick = 0;
    const step = V.model.kind === 'DRONE' ? makeViewerDroneStepper() : V.model.kind === 'MECH' ? makeViewerEnemyStepper() : makeViewerMessiahStepper();
    for (let i = 0; i < VIEWER_WARMUP; i++) { step(-1); simTime += SIM_DT; simTick++; }
    const n = Math.max(2, Math.round(V.motion.dur * VIEWER_FPS));
    for (let i = 0; i < n; i++) { step(i); simTime += SIM_DT; simTick++; frames.push(captureViewerFrame()); }
  } finally {
    simTime = saved.simTime; simTick = saved.simTick;
    gameModeState.screen = saved.screen;
    worldFxMuted = saved.muted;
    rigMotions.active = saved.clips;
  }
  return frames;
}

// withFx: 地面の摩擦のエフェクトも出す（エフェクトビューワー）
function makeViewerMessiahStepper(mo = modelViewer.motion, withFx = false) {
  const V = modelViewer, rig = V.rig, dt = SIM_DT;
  const rival = V.model.kind === 'RIVAL';
  const base = rival ? RIVAL_LOADOUT : equippedArms;
  const arms = {};
  for (const k of ['LEFT', 'RIGHT']) arms[k] = (mo.arms && mo.arms[k]) || (!rival && base[k] === 'BL' ? 'AR' : base[k]);
  rig.leftGunMesh.visible = arms.LEFT !== 'BL'; rig.leftBladeMesh.visible = arms.LEFT === 'BL';
  rig.rightGunMesh.visible = arms.RIGHT !== 'BL'; rig.rightBladeMesh.visible = arms.RIGHT === 'BL';
  const m = createMechState({ id: -1, isLocal: false, spawn: { x: 0, y: 0, z: 0 }, equippedArms: arms,
    lock: { lockedTarget: null, left: createArmLockState(), right: createArmLockState() } });
  m.viewerGroundY = 0;
  let wreckT = 0;
  const step = (i) => {
    const t = i / VIEWER_FPS;
    if (i === 0 && mo.start) mo.start(m);
    if (i >= 0 && mo.at) for (const [at, fn] of mo.at) if (Math.round(at * VIEWER_FPS) === i) fn(m);
    if (i >= 0 && mo.each) mo.each(m, t);
    if (i >= 0 && mo.wreck) {
      if (i === 0) { m.isDestroyed = true; clearMessiahAlertPose(rig, m); }
      wreckT += dt;
      applyWreckCollapsePose(rig, wreckT, mo.wreck);
      updateThrusterFlames(dt, simTime, false, m, rig, true);
      return;
    }
    // simulateMech と同じ順番（遮蔽物・ブーストゲージ・照準は使わない。地面は平ら）
    updateAirBrake(dt, m);
    if (isCoverActive(m) || m.coverPose > 0) updateMirroredStanceState(dt, m);
    else updateStableBurstMode(dt, m);
    updateActionStateTimer(dt, m);
    const landVy = integrateViewerMotion(m, dt);
    if (withFx && i >= 0) {
      const bonus = m.state === 'BRAKE' ? 1.85 : m.state === 'SLIDE' ? 1.38 : m.state === 'BOOST' || m.state === 'MELEE' ? 1.15 : 1;   // integratePlayerMotion と同じ
      emitMechGroundFriction(m, m.pos, m.vel, m.yaw, m.isGrounded, tuning.groundDragFactor, bonus, landVy, dt);
    }
    if (rival) applyRivalRigPose(m, rig, dt, simTime); else applyPlayerRigPose(m, rig, dt, simTime);
  };
  step.m = m;
  return step;
}
// integratePlayerMotion の、平らな地面だけの版。着地したコマは落ちていた速さを返す
function integrateViewerMotion(m, dt) {
  const r = m.airBrakeRamp * m.airBrakeRamp * (3 - 2 * m.airBrakeRamp);
  const k = Math.exp(-(getMechDragRate(m) + (r > 0.001 ? MECH_PARAMS.RETRO_BRAKE_RATE * r : 0)) * dt);
  m.vel.x *= k; m.vel.z *= k;
  if (!m.isGrounded) m.vel.y -= MECH_PARAMS.MECH_GRAVITY * dt;
  m.pos.addScaledVector(m.vel, dt);
  if (!m.isGrounded && m.vel.y <= 0 && m.pos.y <= m.viewerGroundY) {
    const v = -m.vel.y;
    m.pos.y = m.viewerGroundY; m.vel.y = 0; m.isGrounded = true;
    endJumpOnLanding(m);
    return v;
  }
  return 0;
}

function makeViewerEnemyStepper() {
  const mo = modelViewer.motion, rig = modelViewer.rig, dt = SIM_DT;
  rig.leftBladeMesh.visible = rig.rightBladeMesh.visible = true;   // ゲームと同じ（刃は付いているが透明）
  let z = 0, wreckT = 0;
  return (i) => {
    if (i >= 0 && mo.wreck) { wreckT += dt; applyWreckCollapsePose(rig, wreckT, mo.wreck); return; }
    const spd = mo.walk || 0;
    if (i >= 0) z -= spd * dt;
    rig.root.position.set(0, 0, z);
    applyGroundEnemyLegPose(rig, spd, simTime, 0, dt);
  };
}

function makeViewerDroneStepper() {
  const mo = modelViewer.motion, dt = SIM_DT;
  const e = { alive: true, yaw: 0, rig: modelViewer.rig, pos: new THREE.Vector3(0, 0.6, 0), vel: new THREE.Vector3() };
  return (i) => {
    if (i >= 0) {   // 0.3秒から進み始め、終わりの 0.6秒前に止める
      const t = i / VIEWER_FPS, on = t >= 0.3 && t < mo.dur - 0.6;
      const k = 1 - Math.exp(-4 * dt);
      e.vel.x += ((on ? mo.v[0] : 0) - e.vel.x) * k;
      e.vel.z += ((on ? -mo.v[1] : 0) - e.vel.z) * k;
      e.pos.addScaledVector(e.vel, dt);
    }
    updateDroneRigVisual(e, dt);
  };
}

function viewerEditKey() { const V = modelViewer; return `${V.model.key}|${V.motion.key}|${V.frame}`; }
function setViewerFrame(f) {
  const V = modelViewer;
  V.frame = THREE.MathUtils.clamp(Math.round(f), 0, getViewerLength() - 1);
  if (V.mode === 'fx') { showViewerFxFrame(V.frame); return; }
  applyViewerFrameData(V.clip[V.frame]);
  if (!V.playing) applyViewerEdits();
}
function applyViewerEdits() {
  const ed = modelViewer.edits.get(viewerEditKey());
  if (!ed) return;
  for (const b of modelViewer.bones) {
    const v = ed[b.name];
    if (v) { b.rotation.set(v[0], v[1], v[2]); b.position.set(v[3], v[4], v[5]); }
  }
}

function setViewerPlaying(on) {
  const V = modelViewer;
  if (on && V.frame >= getViewerLength() - 1) V.frame = 0;
  V.playing = on;
  V.time = V.frame / VIEWER_FPS;
  V.undo = [];
  setViewerFrame(V.frame);
  syncViewerUi();
}
// コマ送り・コマ戻し（端まで行ったら反対の端へ）。再生中なら止める
function stepViewerFrame(d) {
  const V = modelViewer, n = getViewerLength();
  seekViewerFrame((V.frame + d + n) % n);
}
function seekViewerFrame(f) {
  const V = modelViewer;
  V.playing = false;
  V.undo = [];
  setViewerFrame(f);
  V.time = V.frame / VIEWER_FPS;
  syncViewerUi();
}

// ---------------------------------------------------------------- ポーズ（停止中だけ）
function recordViewerPose(bone) {
  const V = modelViewer, key = viewerEditKey();
  const ed = V.edits.get(key) || {};
  const r = bone.rotation, p = bone.position;
  ed[bone.name] = [r.x, r.y, r.z, p.x, p.y, p.z];
  V.edits.set(key, ed);
}
// 変える前の状態を控える（ひと続きの操作で1回だけ呼ぶ）
function markViewerUndo() {
  const V = modelViewer;
  V.undo.push(JSON.stringify(V.edits.get(viewerEditKey()) || {}));
  if (V.undo.length > 60) V.undo.shift();
}
function setViewerPoseEdits(ed) {
  const V = modelViewer, key = viewerEditKey();
  if (Object.keys(ed).length) V.edits.set(key, ed); else V.edits.delete(key);
  setViewerFrame(V.frame);
  syncViewerUi();
}
function undoViewerPose() { if (modelViewer.undo.length) setViewerPoseEdits(JSON.parse(modelViewer.undo.pop())); }
function resetViewerPose(boneName) {
  const ed = { ...(modelViewer.edits.get(viewerEditKey()) || {}) };
  if (boneName ? !ed[boneName] : !Object.keys(ed).length) return;
  markViewerUndo();
  if (boneName) delete ed[boneName];
  setViewerPoseEdits(boneName ? ed : {});
}
// 左右の反対側の関節へ、鏡写しに写す
function getViewerMirrorBone(b) {
  const o = /_l$/.test(b.name) ? b.name.replace(/_l$/, '_r') : /_r$/.test(b.name) ? b.name.replace(/_r$/, '_l') : null;
  return o ? modelViewer.bones.find((x) => x.name === o) : null;
}
function mirrorViewerPose() {
  const V = modelViewer, src = V.sel, dst = getViewerMirrorBone(src);
  if (!dst) return;
  markViewerUndo();
  // 子の関節（腿 → すね）も一緒に写す
  for (const b of V.bones) {
    let up = b; while (up && up !== src) up = up.parent;
    const o = up ? getViewerMirrorBone(b) : null;
    if (!o) continue;
    o.rotation.set(b.rotation.x, -b.rotation.y, -b.rotation.z);
    recordViewerPose(o);
  }
  syncViewerUi();
}
// 画面で引っぱった向きへ関節を回す（右へ引く＝画面の上向きの軸、下へ引く＝画面の右向きの軸で回る）
const _vq1 = new THREE.Quaternion(), _vq2 = new THREE.Quaternion(), _vv1 = new THREE.Vector3(), _vv2 = new THREE.Vector3();
function rotateViewerBoneByDrag(bone, dx, dy) {
  const V = modelViewer;
  _vv1.set(0, 1, 0).applyQuaternion(V.camera.quaternion);
  _vv2.set(1, 0, 0).applyQuaternion(V.camera.quaternion);
  // 関節から先が指について来る向き。先が関節より下（腕・脚）や手前にあるときは、見えている側が指の向きへ動くように回す
  const tip = getViewerBoneTip(bone), o = bone.getWorldPosition(new THREE.Vector3());
  tip.sub(o);
  const view = V.camera.getWorldDirection(new THREE.Vector3()).negate();
  const move = _vv1.clone().multiplyScalar(-dy).addScaledVector(_vv2, dx);
  let axis = tip.clone().cross(move);
  const reach = axis.length() / Math.max(1e-6, tip.length() * move.length());
  if (!(reach > 0.25)) axis = view.cross(move);   // 引く向きと部品の向きがほぼ同じときは、手前の面をつかんだものとして回す
  if (axis.lengthSq() < 1e-10) return;
  _vq1.setFromAxisAngle(axis.normalize(), Math.hypot(dx, dy) * VIEWER_JOINT_DRAG);
  bone.getWorldQuaternion(_vq2);
  _vq1.multiply(_vq2);
  bone.parent.getWorldQuaternion(_vq2).invert();
  bone.quaternion.copy(_vq2.multiply(_vq1));
  recordViewerPose(bone);
}
// 関節から先のおおよその位置（つかんで回す向きを決めるため）
const VIEWER_BONE_TIPS = { root: [0, 1.6, 0], pelvis: [0, 0.5, 0], spine_01: [0, 0.6, 0], head: [0, 0.2, -0.3], thigh: [0, -0.38, 0], calf: [0, -0.42, 0], upperarm: [0, -0.27, 0.03], lowerarm: [0, -0.2, -0.1], hand: [0, -0.03, -0.5], foot: [0, -0.06, -0.25], ball: [0, 0, -0.2], wing: [0, 0.8, 0.1], drone_body: [0, 0, -0.6] };
function getViewerBoneTip(bone) {
  const t = bone.userData.tip || VIEWER_BONE_TIPS[bone.name] || VIEWER_BONE_TIPS[bone.name.replace(/_[lr]$/, '')] || [0, 0.4, 0];
  return bone.localToWorld(new THREE.Vector3(...t));
}

// ---------------------------------------------------------------- カメラ
function getViewerFocus(out) {
  const V = modelViewer, r = V.rig.root.position;
  const e = V.mode === 'fx' ? V.effect : null;
  if (e && !(e.motion && V.follow)) { const [z, y] = e.focus || [0, 1.05]; return out.set(0, y, z).add(V.cam.pan); }
  out.set(V.follow ? r.x : 0, (V.follow ? r.y : 0) + (V.model.focusY || 1.05), V.follow ? r.z : 0);
  return out.add(V.cam.pan);
}
// 操作パネルに隠れていない範囲（画面の px）
function getViewerFreeRect() {
  const { w, h } = getViewportSize();
  const top = viewerEl('viewerTop').getBoundingClientRect(), pan = viewerEl('viewerPanel').getBoundingClientRect();
  return w > h ? { x0: 0, x1: Math.max(w * 0.4, pan.left), y0: top.bottom, y1: h, w, h } : { x0: 0, x1: w, y0: top.bottom, y1: Math.max(top.bottom + 80, pan.top), w, h };
}
function setViewerView(yaw, pitch) {
  const V = modelViewer, c = V.cam, f = getViewerFreeRect();
  c.yaw = yaw; c.pitch = pitch; c.pan.set(0, 0, 0);
  const k = 1 / Math.tan(THREE.MathUtils.degToRad(VIEWER_FOV / 2));
  const half = (V.mode === 'fx' && V.effect && V.effect.size || V.mode !== 'fx' && V.model && V.model.size || 3) / 2;   // 高さ・幅 3m（エフェクト・設計中のモデルはその大きさ）が空いた範囲に収まる
  c.dist = Math.max(half * k * f.h / (f.y1 - f.y0), half * k * f.h / (f.x1 - f.x0));
}
function updateViewerCamera(snap = false) {
  const V = modelViewer, c = V.cam, cam = V.camera, f = getViewerFreeRect();
  const t = getViewerFocus(_vv1);
  const cp = Math.cos(c.pitch);
  cam.position.set(t.x + Math.sin(c.yaw) * cp * c.dist, t.y + Math.sin(c.pitch) * c.dist, t.z + Math.cos(c.yaw) * cp * c.dist);
  cam.lookAt(t);
  // 見る点を、空いた範囲の真ん中に置く（パネルの開閉ではなめらかに動かす）
  const ox = f.w / 2 - (f.x0 + f.x1) / 2, oy = f.h / 2 - (f.y0 + f.y1) / 2, k = snap ? 1 : 0.2;
  V.offX += (ox - V.offX) * k; V.offY += (oy - V.offY) * k;
  cam.aspect = f.w / f.h;
  cam.setViewOffset(f.w, f.h, V.offX, V.offY, f.w, f.h);
  cam.updateMatrixWorld(true);
  V.light.target.position.copy(V.rig.root.position);
  V.light.position.copy(V.rig.root.position).add(_vv2.set(6, 13, -8));
  V.light.target.updateMatrixWorld();
}
function orbitViewer(dx, dy) {
  const c = modelViewer.cam;
  c.yaw -= dx * 0.008;
  c.pitch = THREE.MathUtils.clamp(c.pitch + dy * 0.008, -1.55, 1.55);
}
function panViewer(dx, dy) {
  const V = modelViewer, s = 2 * V.cam.dist * Math.tan(THREE.MathUtils.degToRad(VIEWER_FOV / 2)) / getViewportSize().h;
  V.cam.pan.addScaledVector(_vv1.set(1, 0, 0).applyQuaternion(V.camera.quaternion), -dx * s);
  V.cam.pan.addScaledVector(_vv1.set(0, 1, 0).applyQuaternion(V.camera.quaternion), dy * s);
}
function zoomViewer(k) { modelViewer.cam.dist = THREE.MathUtils.clamp(modelViewer.cam.dist * k, 0.5, 120); }

// ---------------------------------------------------------------- 毎フレーム（17-main-loop.js の stepFrame から。ゲームは進めない）
function updateModelViewerFrame(frameDt) {
  const V = modelViewer;
  if (netMatch.active) { closeModelViewer(); return; }   // 開いているあいだに対人VS が始まった
  if (V.playing) {
    V.time += frameDt * V.speed;
    let f = Math.floor(V.time * VIEWER_FPS + 1e-4);
    const n = getViewerLength();
    if (f >= n) {
      if (V.loop) { f %= n; V.time = f / VIEWER_FPS; } else { f = n - 1; V.playing = false; }
    }
    setViewerFrame(f);
    if (V.playing) syncViewerTimeline(); else { V.time = f / VIEWER_FPS; syncViewerUi(); }
  }
  if (V.rig.frame) { V.rig.root.updateMatrixWorld(true); updateFrameLinks(V.rig.frame); }   // 新しい機体のダンパー（05e-frame-body.js）
  updateViewerCamera();
  if (V.mode === 'fx') { renderViewerFx(); return; }
  if (V.rig.design) updateDesignLinks(V.rig);
  updateViewerMarkers();
  renderer.render(V.scene, V.camera);
}
function updateViewerMarkers() {
  const V = modelViewer, on = !V.playing && V.showJoints, h = getViewportSize().h;
  const ed = V.edits.get(viewerEditKey()) || {};
  V.rig.root.updateMatrixWorld(true);
  for (const k of V.markers) {
    k.visible = on;
    if (!on) continue;
    const b = k.userData.bone, sel = b === V.sel;
    b.getWorldPosition(k.position);
    // 画面でいつも同じ大きさに見せる
    const px = 2 * k.position.distanceTo(V.camera.position) * Math.tan(THREE.MathUtils.degToRad(VIEWER_FOV / 2)) / h;
    k.scale.setScalar(px * (sel ? 9 : 6));
    k.material.color.setHex(bmHex(sel ? 'amber-400' : ed[b.name] ? 'pink-400' : 'sky-400'));
  }
}
function pickViewerJoint(x, y) {
  const V = modelViewer;
  if (V.playing || !V.showJoints || V.mode === 'fx') return null;
  const { w, h } = getViewportSize();
  let best = null, bd = VIEWER_JOINT_PICK_PX;
  for (const b of V.bones) {
    b.getWorldPosition(_vv1).project(V.camera);
    if (_vv1.z > 1) continue;
    const d = Math.hypot((_vv1.x + 1) / 2 * w - x, (1 - _vv1.y) / 2 * h - y);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

// ---------------------------------------------------------------- コピー
async function copyTextToClipboard(text) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.readOnly = true; ta.style.position = 'fixed'; ta.style.top = '0';
    document.body.appendChild(ta);
    try { ta.select(); ta.setSelectionRange(0, text.length); ok = document.execCommand('copy'); } catch (_) {}
    ta.remove();
  }
  return ok;
}
async function copyViewerText(text) {
  const ok = await copyTextToClipboard(text);
  const msg = viewerEl('viewerCopyMsg');
  msg.textContent = ok ? tx('viewer.copied', { text: text.split('\n')[0] }) : tx('viewer.copy_fail');
  msg.classList.add('show');
  clearTimeout(copyViewerText.timer);
  copyViewerText.timer = setTimeout(() => msg.classList.remove('show'), 1600);
  return ok;
}
function getViewerModelName() { const m = modelViewer.model; return `${m.label} [${m.key}]`; }
function getViewerEffectName() { const e = modelViewer.effect; return `${viewerEffectLabel(e)} [${e.key}]`; }
function getViewerMotionName() { const k = modelViewer.motion.key; return `${viewerMotionLabel(k)} [${k}]`; }
const viewerDeg = (r) => Math.round(THREE.MathUtils.radToDeg(r) * 10) / 10;
function buildViewerCopyText() {
  const V = modelViewer;
  if (V.mode === 'fx') {
    const out = [`${tx('viewer.effect')}: ${getViewerEffectName()}`];
    if (V.effect.motion) out.push(`${tx('viewer.model')}: ${getViewerModelName()}`);
    out.push(`${tx('viewer.frame')}: ${V.frame + 1} / ${getViewerLength()} (${(V.frame / VIEWER_FPS).toFixed(3)}s)`,
      `${viewerFx.earth ? tx('viewer.ground_earth') : tx('viewer.ground_hard')} / ${viewerFx.bright ? tx('viewer.bg_bright') : tx('viewer.bg_dark')} / ${tx('viewer.shape', { n: viewerFx.seed })}`);
    return out.join('\n');
  }
  const lines = [
    `${tx('viewer.model')}: ${getViewerModelName()}`,
    `${tx('viewer.motion')}: ${getViewerMotionName()}`,
    `${tx('viewer.frame')}: ${V.frame + 1} / ${V.clip.length} (${(V.frame / VIEWER_FPS).toFixed(3)}s)`
  ];
  const ed = V.playing ? null : V.edits.get(viewerEditKey());
  if (ed) {
    lines.push(tx('viewer.pose_head'));
    const a = V.clip[V.frame];
    for (const b of V.bones) {
      const v = ed[b.name];
      if (!v) continue;
      const i = V.nodes.indexOf(b) * VIEWER_NODE_N;
      let s = `- ${b.name}: ${v.slice(0, 3).map(viewerDeg).join(', ')} (${[a[i + 3], a[i + 4], a[i + 5]].map(viewerDeg).join(', ')})`;
      const d = [0, 1, 2].map((n) => Math.round((v[3 + n] - a[i + n]) * 1000) / 1000);
      if (d.some((x) => x !== 0)) s += ` ${tx('viewer.move')} ${d.join(', ')} m`;
      lines.push(s);
    }
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- 画面
function fillViewerModels() {
  const V = modelViewer, sel = viewerEl('viewerModel');
  V.models = getViewerModels().filter((x) => V.mode !== 'fx' || x.group === 'messiah');
  sel.textContent = '';
  for (const g of ['design', 'messiah', 'enemy', 'drone']) {
    if (!V.models.some((x) => x.group === g)) continue;
    const og = document.createElement('optgroup');
    og.label = tx(`viewer.group_${g}`);
    for (const m of V.models.filter((x) => x.group === g)) og.appendChild(new Option(m.label, m.key));
    sel.appendChild(og);
  }
}
function fillViewerMotions() {
  const sel = viewerEl('viewerMotion');
  sel.textContent = '';
  if (modelViewer.mode === 'fx') {
    for (const g of ['blast', 'shot', 'hit', 'shield', 'move']) {
      const og = document.createElement('optgroup');
      og.label = tx(`viewer.eg_${g}`);
      for (const e of VIEWER_EFFECTS.filter((x) => x.group === g)) og.appendChild(new Option(viewerEffectLabel(e), e.key));
      sel.appendChild(og);
    }
    return;
  }
  const list = getViewerMotions(modelViewer.model.kind), clips = list.filter((m) => m.clip);
  for (const m of list) if (!m.clip) sel.appendChild(new Option(viewerMotionLabel(m.key), m.key));
  if (clips.length) {
    const og = document.createElement('optgroup');
    og.label = tx('viewer.clip_group');
    for (const m of clips) og.appendChild(new Option(viewerMotionLabel(m.key), m.key));
    sel.appendChild(og);
  }
}
function syncViewerTimeline() {
  const V = modelViewer, s = viewerEl('viewerSeek');
  s.max = getViewerLength() - 1;
  s.value = V.frame;
  viewerEl('viewerFrameLabel').textContent = `${V.frame + 1} / ${getViewerLength()}`;
}
function syncViewerUi() {
  const V = modelViewer;
  syncViewerTimeline();
  viewerEl('viewerPlayBtn').textContent = V.playing ? '❚❚' : '▶';
  viewerEl('viewerPlayBtn').setAttribute('aria-label', V.playing ? tx('viewer.pause') : tx('viewer.play'));
  viewerEl('viewerSpeedBtn').textContent = `×${V.speed}`;
  viewerEl('viewerLoopBtn').classList.toggle('on', V.loop);
  viewerEl('viewerFollowBtn').classList.toggle('on', V.follow);
  viewerEl('viewerNightBtn').classList.toggle('on', Boolean(V.night));
  viewerEl('viewerNightBtn').classList.toggle('hidden', V.mode === 'fx');
  viewerEl('viewerJointsBtn').classList.toggle('on', V.showJoints);
  const fx = V.mode === 'fx';
  document.querySelectorAll('#viewerOverlay [data-viewer-mode]').forEach((b) => b.classList.toggle('on', b.dataset.viewerMode === V.mode));
  viewerEl('viewerMotionLabel').textContent = fx ? tx('viewer.effect') : tx('viewer.motion');
  viewerEl('viewerModel').disabled = viewerEl('viewerCopyModelBtn').disabled = fx && !V.effect.motion;
  viewerEl('viewerTestBtn').disabled = !canControlTest(V.model);   // 操作テスト（16h-control-test.js）
  viewerEl('viewerFollowBtn').disabled = fx && !V.effect.motion;
  viewerEl('viewerFxRow').classList.toggle('hidden', !fx);
  viewerEl('viewerGroundBtn').textContent = viewerFx.earth ? tx('viewer.ground_earth') : tx('viewer.ground_hard');
  viewerEl('viewerBgBtn').textContent = viewerFx.bright ? tx('viewer.bg_bright') : tx('viewer.bg_dark');
  viewerEl('viewerSeedBtn').textContent = `🎲 ${tx('viewer.shape', { n: viewerFx.seed })}`;
  const clip = !fx && V.motion && V.motion.clip;
  viewerEl('viewerClipRow').classList.toggle('hidden', fx || V.model.group !== 'messiah' || V.model.style === 'FRAME');
  viewerEl('viewerClipSlot').classList.toggle('hidden', !clip);
  viewerEl('viewerClipDelBtn').classList.toggle('hidden', !clip || !clip.user);
  if (clip) {
    const s = viewerEl('viewerClipSlot');
    s.textContent = '';
    s.appendChild(new Option(tx('viewer.clip_unused'), ''));
    for (const k of RIG_MOTION_SLOTS) s.appendChild(new Option(tx('viewer.clip_use', { slot: viewerMotionLabel(k) }), k));
    s.value = getRigMotionSlotOf(clip.name);
  }
  viewerEl('viewerPose').classList.toggle('hidden', V.playing || fx);
  viewerEl('viewerPoseHint').classList.toggle('hidden', !V.playing || fx);
  if (!V.playing && !fx) syncViewerPose();
}
function syncViewerPose() {
  const V = modelViewer, ed = V.edits.get(viewerEditKey()) || {};
  const box = viewerEl('viewerBones');
  const names = V.bones.map((b) => b.name).join();
  if (box.dataset.names !== names) {
    box.dataset.names = names;
    box.textContent = '';
    for (const b of V.bones) {
      const c = document.createElement('button');
      c.type = 'button'; c.className = 'viewer-chip'; c.dataset.bone = b.name; c.textContent = viewerBoneLabel(b.name);
      box.appendChild(c);
    }
  }
  for (const c of box.children) {
    const on = c.dataset.bone === V.sel.name;
    if (on && !c.classList.contains('on')) box.scrollLeft = c.offsetLeft - box.offsetLeft - (box.clientWidth - c.offsetWidth) / 2;
    c.classList.toggle('on', on);
    c.classList.toggle('edited', !!ed[c.dataset.bone]);
  }
  const canMove = V.sel.name === 'root' || V.sel.name === 'pelvis' || V.sel.name === 'drone_body';
  if (!canMove) V.posMode = false;
  const base = V.clip[V.frame], bi = V.nodes.indexOf(V.sel) * VIEWER_NODE_N;
  ['x', 'y', 'z'].forEach((ax, i) => {
    const s = viewerEl('viewerAxis_' + ax);
    s.min = V.posMode ? -2 : -180; s.max = V.posMode ? 2 : 180; s.step = V.posMode ? 0.01 : 1;
    const v = V.posMode ? V.sel.position[ax] - base[bi + i] : THREE.MathUtils.radToDeg(V.sel.rotation[ax]);
    s.value = v;
    viewerEl('viewerAxisVal_' + ax).textContent = V.posMode ? `${(Math.abs(v) < 0.005 ? 0 : v).toFixed(2)}m` : `${Math.round(v)}°`;
  });
  const mv = viewerEl('viewerMoveBtn');
  mv.disabled = !canMove;
  mv.textContent = V.posMode ? tx('viewer.mode_pos') : tx('viewer.mode_rot');
  viewerEl('viewerMirrorBtn').disabled = !getViewerMirrorBone(V.sel);
  viewerEl('viewerUndoBtn').disabled = !V.undo.length;
  viewerEl('viewerBoneResetBtn').disabled = !ed[V.sel.name];
  viewerEl('viewerPoseResetBtn').disabled = !Object.keys(ed).length;
}

function openModelViewer(mode = 'motion') {
  const V = modelViewer;
  if (V.open || hudEditor.open || netMatch.active) return;
  cancelActiveInput();
  cancelRadialSwapSession();
  if (!V.scene) buildViewerScene();
  document.body.classList.add('viewer-open');
  viewerEl('viewerOverlay').classList.add('open');
  V.mode = mode;
  if (mode === 'fx') enterViewerFx();
  fillViewerModels();
  V.playing = true;
  setViewerModel(V.model && V.models.includes(V.models.find((x) => x.key === V.model.key)) ? V.model.key : 'PLAYER_' + playerFrameStyle);
  V.open = true;
  setViewerView(Math.PI - 0.6, 0.18);
  updateViewerCamera(true);
  setViewerFrame(0);
}
function closeModelViewer() {
  const V = modelViewer;
  if (!V.open) return;
  V.open = false;
  V.pointers.clear(); V.drag = null;
  leaveViewerFx();
  disposeViewerRig();
  V.clip = null; V.nodes = []; V.mats = []; V.bones = [];
  viewerEl('viewerOverlay').classList.remove('open');
  document.body.classList.remove('viewer-open');
  simAccumulator = 0;
  resizeViewport();   // 隠していた HUD の位置を測り直す
}

// ---------------------------------------------------------------- Blender の動き（05b-rig-motion.js）
async function loadViewerClips(files) {
  let last = null, msg = '';
  for (const f of files) {
    try {
      const { clip, slot, saved } = importRigMotion(await f.text());
      last = clip;
      msg = !saved ? tx('viewer.clip_save_fail') : slot ? tx('viewer.clip_loaded_use', { name: clip.name, slot: viewerMotionLabel(slot) }) : tx('viewer.clip_loaded', { name: clip.name });
    } catch (_) { msg = tx('viewer.clip_bad', { name: f.name }); }
  }
  if (last) {
    modelViewer.playing = true;
    fillViewerMotions();
    setViewerMotion(VIEWER_CLIP_PREFIX + last.name);
  }
  if (msg) showViewerMsg(msg);
}
function showViewerMsg(text) {
  const msg = viewerEl('viewerCopyMsg');
  msg.textContent = text;
  msg.classList.add('show');
  clearTimeout(copyViewerText.timer);
  copyViewerText.timer = setTimeout(() => msg.classList.remove('show'), 3200);
}

// ---------------------------------------------------------------- 操作の配線
(function wireModelViewer() {
  const V = modelViewer;
  const on = (id, fn) => viewerEl(id).addEventListener('click', fn);
  on('menuViewerBtn', () => openModelViewer());
  on('drawerViewerBtn', () => openModelViewer());
  on('menuFxViewerBtn', () => openModelViewer('fx'));
  on('drawerFxViewerBtn', () => openModelViewer('fx'));
  document.querySelectorAll('#viewerOverlay [data-viewer-mode]').forEach((b) => b.addEventListener('click', () => setViewerMode(b.dataset.viewerMode)));
  const refreshFx = () => { applyViewerFxPlace(); viewerFx.count = 0; setViewerFrame(V.frame); syncViewerUi(); };
  on('viewerGroundBtn', () => { viewerFx.earth = !viewerFx.earth; refreshFx(); });
  on('viewerBgBtn', () => { viewerFx.bright = !viewerFx.bright; refreshFx(); });
  on('viewerSeedBtn', () => { viewerFx.seed = viewerFx.seed % 99 + 1; refreshFx(); });
  on('viewerCloseBtn', closeModelViewer);
  on('viewerClipLoadBtn', () => viewerEl('viewerClipFile').click());
  viewerEl('viewerClipFile').addEventListener('change', (e) => { const fs = [...e.target.files]; e.target.value = ''; loadViewerClips(fs); });
  viewerEl('viewerClipSlot').addEventListener('change', (e) => { if (!setRigMotionUse(V.motion.clip.name, e.target.value)) showViewerMsg(tx('viewer.clip_save_fail')); });
  on('viewerClipDelBtn', () => { removeRigMotion(V.motion.clip.name); fillViewerMotions(); setViewerMotion(V.motion.key); });
  viewerEl('viewerModel').addEventListener('change', (e) => setViewerModel(e.target.value));
  viewerEl('viewerMotion').addEventListener('change', (e) => (V.mode === 'fx' ? setViewerEffect : setViewerMotion)(e.target.value));
  on('viewerCopyModelBtn', () => copyViewerText(getViewerModelName()));
  on('viewerCopyMotionBtn', () => copyViewerText(V.mode === 'fx' ? getViewerEffectName() : getViewerMotionName()));
  on('viewerCopyAllBtn', () => copyViewerText(buildViewerCopyText()));
  on('viewerPlayBtn', () => setViewerPlaying(!V.playing));
  on('viewerSpeedBtn', () => { V.speed = VIEWER_SPEEDS[(VIEWER_SPEEDS.indexOf(V.speed) + VIEWER_SPEEDS.length - 1) % VIEWER_SPEEDS.length]; syncViewerUi(); });
  on('viewerLoopBtn', () => { V.loop = !V.loop; syncViewerUi(); });
  on('viewerNightBtn', () => { V.night = !V.night; setViewerStageLook(true); syncViewerUi(); });
  on('viewerFollowBtn', () => { V.follow = !V.follow; syncViewerUi(); });
  on('viewerJointsBtn', () => { V.showJoints = !V.showJoints; syncViewerUi(); });
  document.querySelectorAll('#viewerOverlay [data-view]').forEach((b) => b.addEventListener('click', () => {
    const [yaw, pitch] = { front: [Math.PI, 0], side: [-Math.PI / 2, 0], back: [0, 0], top: [Math.PI, 1.55], free: [Math.PI - 0.6, 0.18] }[b.dataset.view];
    setViewerView(yaw, pitch);
  }));
  viewerEl('viewerSeek').addEventListener('input', (e) => seekViewerFrame(Number(e.target.value)));

  // コマ送り・コマ戻し: 押すと1コマ、押し続けると続けて送る
  for (const [id, d] of [['viewerPrevBtn', -1], ['viewerNextBtn', 1]]) {
    const b = viewerEl(id);
    let timer = 0;
    const stop = () => { clearTimeout(timer); timer = 0; };
    const repeat = () => { stepViewerFrame(d); timer = setTimeout(repeat, 90); };
    b.addEventListener('pointerdown', () => { stop(); stepViewerFrame(d); timer = setTimeout(repeat, 400); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, stop);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', (e) => { if (e.detail === 0) stepViewerFrame(d); });   // キーボードで押したとき
  }

  // ポーズ
  viewerEl('viewerBones').addEventListener('click', (e) => {
    const c = e.target.closest('[data-bone]');
    if (c) { V.sel = V.bones.find((b) => b.name === c.dataset.bone); syncViewerPose(); }
  });
  ['x', 'y', 'z'].forEach((ax, i) => {
    const s = viewerEl('viewerAxis_' + ax);
    let editing = false;
    s.addEventListener('input', () => {
      if (!editing) { markViewerUndo(); editing = true; }
      const v = Number(s.value);
      if (V.posMode) V.sel.position[ax] = V.clip[V.frame][V.nodes.indexOf(V.sel) * VIEWER_NODE_N + i] + v;
      else V.sel.rotation[ax] = THREE.MathUtils.degToRad(v);
      recordViewerPose(V.sel);
      syncViewerPose();
    });
    s.addEventListener('change', () => { editing = false; });
  });
  on('viewerMoveBtn', () => { V.posMode = !V.posMode; syncViewerPose(); });
  on('viewerMirrorBtn', mirrorViewerPose);
  on('viewerUndoBtn', undoViewerPose);
  on('viewerBoneResetBtn', () => resetViewerPose(V.sel.name));
  on('viewerPoseResetBtn', () => resetViewerPose(null));

  // 画面: 1本指＝回り込み（関節の丸印から始めたら関節を回す）、2本指＝平行移動と拡大縮小。
  // マウス: 左＝回り込み、右・中＝平行移動、ホイール＝拡大縮小
  const stage = viewerEl('viewerStage');
  stage.addEventListener('pointerdown', (e) => {
    try { stage.setPointerCapture(e.pointerId); } catch (_) {}
    V.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (V.pointers.size > 1) { V.drag = { type: 'multi' }; return; }
    if (e.button === 1 || e.button === 2) { V.drag = { type: 'pan' }; return; }
    const b = pickViewerJoint(e.clientX, e.clientY);
    if (b) { V.sel = b; V.drag = { type: 'joint', moved: false }; syncViewerPose(); } else V.drag = { type: 'orbit' };
  });
  stage.addEventListener('pointermove', (e) => {
    const p = V.pointers.get(e.pointerId);
    if (!p || !V.drag) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (V.drag.type === 'multi') {
      const other = [...V.pointers].find(([id]) => id !== e.pointerId);
      if (other) {
        const o = other[1];
        const d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y);
        if (d0 > 10 && d1 > 10) zoomViewer(d0 / d1);
        panViewer(dx / 2, dy / 2);
      }
    } else if (V.drag.type === 'pan') panViewer(dx, dy);
    else if (V.drag.type === 'orbit') orbitViewer(dx, dy);
    else if (!V.playing) {
      if (!V.drag.moved && Math.hypot(dx, dy) < 4) return;   // 選んだだけの小さな震えでは回さない
      if (!V.drag.moved) { markViewerUndo(); V.drag.moved = true; }
      rotateViewerBoneByDrag(V.sel, dx, dy);
      syncViewerPose();
    }
    p.x = e.clientX; p.y = e.clientY;
  });
  const up = (e) => { V.pointers.delete(e.pointerId); V.drag = V.pointers.size ? { type: 'orbit' } : null; };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  stage.addEventListener('wheel', (e) => { e.preventDefault(); zoomViewer(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if (!V.open || /^(SELECT|INPUT|BUTTON)$/.test(e.target.tagName)) return;
    if (e.key === ' ') setViewerPlaying(!V.playing);
    else if (e.key === 'ArrowLeft') stepViewerFrame(-1);
    else if (e.key === 'ArrowRight') stepViewerFrame(1);
    else if (e.key === 'Escape') closeModelViewer();
    else return;
    e.preventDefault();
  });
})();
