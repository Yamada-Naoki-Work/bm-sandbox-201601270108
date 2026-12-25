// ============================================================================
// 05-mech-rig.js
// 機体モデル（リグ）生成・フレーム切替
// 主な定義: TORSO_CORE_Y, MECH_BOUND_RADIUS, RIG_BONES, RIG_SOCKETS, buildMechRig, PLAYER_PALETTES, DEFAULT_PLAYER_FRAME, playerFrameStyle, playerRig, syncRigArmWeapons, switchPlayerFrameStyle
// リグの取り決め（骨の名前・ソケット・座標と単位）は docs/rig-spec.md。Blender で作るモデルも同じ名前にそろえる
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const TORSO_CORE_Y = 1.15;
const MESSIAH_CORE_Y = TORSO_CORE_Y * MESSIAH_SIZE;   // 機体の胴の中心の高さ（約1.69m。地上の敵メカも同じ）
// 胴の中心の高さ。u: 機体（m）・敵ユニット（e）・自機を的にするときの印（playerAsTarget）。ドローンだけ低い
function getUnitCoreY(u) { return u.kind === 'DRONE' ? TORSO_CORE_Y : MESSIAH_CORE_Y; }

// 機体の大きさ（包む球の半径 m）。撃破時の爆発の範囲ダメージの基準（11c-wreck-explosion.js）。
// 見た目のモデルから測らず、ゲームの値として固定する（モデルを差し替えても爆発の範囲が変わらないように）。
// 値は 00174 まで箱のモデルから測っていたもの
const MECH_BOUND_RADIUS = { VANGUARD: 2.37, IRONCLAD: 2.45 };   // メサイア（FRAME_BODIES の機体）は骨組みにしている IRONCLAD と同じ

// 骨（関節）の名前。UE の標準の人型骨格の名前に寄せる（docs/rig-spec.md）。three.js では Object3D.name に入れる
const RIG_BONES = ['root', 'pelvis', 'spine_01', 'head', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r',
  'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r'];
// ひじ・手・足首・つま先は、計算で作る姿勢では曲げない（00276）。見えない骨組みと地上の敵メカの、銃とブレードの付け根になる
// ソケット（演出を付ける位置）の名前。どちらのフレームにも必ずある。見た目だけで、ゲームの判定には使わない
const RIG_SOCKETS = [
  'core',                                         // 胴の中心（root から高さ TORSO_CORE_Y）
  'muzzle_l', 'muzzle_r',                         // 腕の銃の銃口（見た目。弾の出る位置は 09-player-camera.js の getArmMuzzleWorldPos で固定）
  'blade_l', 'blade_r',                           // 腕のブレードの付け根
  'thruster_back_l', 'thruster_back_r',           // 背部の主スラスターの噴射口（左右の代表）
  'thruster_shoulder_l', 'thruster_shoulder_r',   // 腕の付け根の小型スラスター
  'thruster_calf_l', 'thruster_calf_r',           // 脹脛の真後ろの小型スラスター
  'heel_anchor_l', 'heel_anchor_r',               // 安定射撃のアンカー（踵）の根元
  'trail_tip_l', 'trail_tip_r', 'trail_root_l', 'trail_root_r',   // 航跡（蒸気の尾）の起点
  'trail_nozzle_l', 'trail_nozzle_r'              // 背部の噴射口の航跡
];

// ---------------------------------------------------------------- 噴射口の直後で放射状に広がるジェットの粒（見た目だけ）
// 上半身に付けた THREE.Points 1つに、全ての噴射口の粒をまとめて描く。粒は上半身の座標で動く（噴射口に付いて回る）
const JET_SPRAY_MAX = 384;
let jetSprayTexture = null;
function getJetSprayTexture() {
  if (jetSprayTexture) return jetSprayTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.8)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  jetSprayTexture = new THREE.CanvasTexture(c);
  return jetSprayTexture;
}
function createJetSpray(parent, max = JET_SPRAY_MAX) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3);
  const col = new Float32Array(max * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  const mat = new THREE.PointsMaterial({
    size: 0.2, map: getJetSprayTexture(), vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;
  parent.add(points);
  // 粒ごとのデータ: 位置・速度・残り寿命・寿命・色
  return { points, geo, pos, col, n: 0, max, px: new Float32Array(max * 3), pv: new Float32Array(max * 3), life: new Float32Array(max), maxLife: new Float32Array(max), pc: new Float32Array(max * 3), acc: [] };
}

// 噴射炎の円錐（根元＝原点、先端が +y）。根元に近いほど暗く（加算合成なので＝透明に）する頂点色付き
const THRUSTER_ROOT_FADE = 0.32;
const THRUSTER_MOUTH_GAP = 0.04;   // 噴射口の出口から炎の根元までのすき間（m）   // 根元から長さのこの割合までで、透明→不透明へ
function makeThrusterConeGeometry(radius, length, radial) {
  const geo = new THREE.ConeGeometry(radius, length, radial, 8, true).translate(0, length / 2, 0);
  const p = geo.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) {
    const t = THREE.MathUtils.clamp(p.getY(k) / length, 0, 1);
    const a = THREE.MathUtils.smoothstep(t, 0, THRUSTER_ROOT_FADE);
    col[k * 3] = col[k * 3 + 1] = col[k * 3 + 2] = a;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// 試合に出す機体（自機・ライバル機・地上の敵メカ）のリグ。骨組みごと実寸に拡大する（噴射・杭・刃・航跡の起点も一緒に大きくなる）
function buildMessiahRig(palette, style, frameBody) {
  const rig = buildMechRig(palette, style, frameBody);
  rig.root.scale.setScalar(MESSIAH_SIZE);
  rig.boundRadius *= MESSIAH_SIZE;
  skipClearMaterials(rig.root);   // 噴いていない噴射炎・光っていないブレードは描かない
  if (!rig.frame) rig.batches = batchRigMeshes(rig.root);   // 箱の機体（地上の敵メカ）は、同じ材質の部品をまとめて描く（05b-rig-batch.js）
  return rig;
}
// style: メサイアは FRAME_BODIES（05e-frame-body.js）の機体の名前。VANGUARD・IRONCLAD は地上の敵メカの箱の機体（IRONCLAD はメサイアの見えない骨組みにも使う）
// frameBody: メサイアの見た目に使う機体（省略時は style の機体。操作テストの設計中のモデルは 16h から渡す）
function buildMechRig(palette, style = 'VANGUARD', frameBody = null) {
  if (FRAME_BODIES[style]) {   // メサイア: IRONCLAD のリグを見えない骨組みにして、05e-frame-body.js の見た目を付ける
    const rig = buildMechRig(palette, 'IRONCLAD');
    rig.style = style;
    attachFrameBody(rig, frameBody || createFrameBody(palette, palette !== PLAYER_PALETTES[style], style));
    if (!frameBody && palette === PLAYER_PALETTES[style] && mechPaint.current) applyMechPaint(rig, 'self', mechPaint.current);   // 自機の機体カラー
    return rig;
  }
  const root = new THREE.Group();
  const mainMat = new THREE.MeshStandardMaterial({ color: palette.main, roughness: 0.36, metalness: 0.45 });
  const subMat = new THREE.MeshStandardMaterial({ color: palette.sub, roughness: 0.48, metalness: 0.68 });
  const accentMat = new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.32, metalness: 0.52 });
  const darkFrameMat = new THREE.MeshStandardMaterial({ color: bmHex('slate-800'), roughness: 0.55, metalness: 0.78 });
  const visorMat = new THREE.MeshBasicMaterial({ color: palette.visor });
  // 背中の噴射炎: 外炎と白熱した芯の2層。加算合成で光らせ、色（色温度）と長さは推力に合わせて毎フレーム変える（14-simulation.js）
  const flameMat = new THREE.MeshBasicMaterial({ color: palette.visor, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true });
  const flameCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true });
  const thrusterCores = [];
  const backThrusters = [];       // 背部バーニア: { side, bell, cone, core, length }
  const shoulderThrusters = [];   // 肩の小型スラスター: { side, bell, cone, core, flameMat, coreMat, length }
  // 噴射炎を1本作る。根元（噴射口）を原点にして、伸び縮み・首振りしても噴射口から離れないようにする
  //   (cx, cy, cz) は従来の円錐の中心位置、rotX は向き（先端が後ろへ）。bell は首振りさせる噴射口の部品
  function addThrusterFlame(parent, cx, cy, cz, radius, length, rotX, bell, side) {
    const baseY = cy - Math.cos(rotX) * length / 2;
    const baseZ = cz - Math.sin(rotX) * length / 2;
    const cone = new THREE.Mesh(makeThrusterConeGeometry(radius, length, 10), flameMat);
    cone.rotation.x = rotX;
    cone.position.set(cx, baseY, baseZ);
    cone.renderOrder = 3;
    parent.add(cone);
    thrusterFlames.push(cone);
    const core = new THREE.Mesh(makeThrusterConeGeometry(radius * 0.5, length * 0.62, 10), flameCoreMat);
    core.rotation.x = rotX;
    core.position.copy(cone.position);
    core.renderOrder = 4;
    parent.add(core);
    thrusterCores.push(core);
    // 炎の根元は噴射口（bell）の出口に置く。首振りは bell の中心で回し、根元は毎フレーム出口へ合わせる（14-simulation.js）
    const pivot = bell ? bell.position.clone() : cone.position.clone();
    const mouth = bell ? bell.geometry.parameters.height / 2 + THRUSTER_MOUTH_GAP : 0;
    backThrusters.push({ side, bell, cone, core, length, pivot, mouth });
  }
  // 小型スラスター（腕の付け根の外側・脹脛の外側）: 前・横からかかる推力＝後退・横滑り・制動を見せる。噴射炎は1基ずつ別の材質（強さが違うため）
  //   parent の座標で向きを決める（脹脛のものは脚の動きに付いて回る）。spray はその parent に付けたジェットの粒
  const shoulderPodMat = darkFrameMat;
  // 小型スラスターは見た目の追加なので、モデルの大きさ（boundRadius＝撃破時の爆発半径の基準）を測ったあとに付ける
  const deferredParts = [];
  const jetSprays = [];
  // ソケット: 名前 → Object3D（演出はこの名前で位置を探す）
  const sockets = {};
  function nameSocket(obj, name) { obj.name = name; sockets[name] = obj; return obj; }
  function addSocket(parent, name, x, y, z) { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return nameSocket(o, name); }
  // kind 'shoulder': 腕の付け根の外側。噴射口は外側・前寄り
  // kind 'calf'    : 脹脛の真後ろ（左右の中央）。噴射口は後ろ向き（+Z が機体の後ろ）
  function addSideThruster(parent, side, x, y, z, spray, kind) {
    const calf = kind === 'calf';
    const pod = new THREE.Mesh(calf ? new THREE.BoxGeometry(0.13, 0.16, 0.12) : new THREE.BoxGeometry(0.14, 0.12, 0.2), shoulderPodMat);
    pod.position.set(x, y, z);
    parent.add(pod);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.08, 8), shoulderPodMat);
    if (calf) bell.position.set(x, y - 0.02, z + 0.07);
    else bell.position.set(x + side * 0.07, y, z - 0.06);
    parent.add(bell);
    nameSocket(bell, `thruster_${calf ? 'calf' : 'shoulder'}_${side < 0 ? 'l' : 'r'}`);
    const length = 0.55;
    const fm = new THREE.MeshBasicMaterial({ color: palette.visor, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true });
    const cm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true });
    const cone = new THREE.Mesh(makeThrusterConeGeometry(0.06, length, 8), fm);
    cone.position.copy(bell.position);
    cone.renderOrder = 3;
    parent.add(cone);
    const core = new THREE.Mesh(makeThrusterConeGeometry(0.03, length * 0.6, 8), cm);
    core.position.copy(bell.position);
    core.renderOrder = 4;
    parent.add(core);
    shoulderThrusters.push({ side, kind, parent, spray, bell, cone, core, flameMat: fm, coreMat: cm, length, pivot: bell.position.clone(), mouth: 0.04 + THRUSTER_MOUTH_GAP });
  }
  // 脹脛の真後ろの小型スラスター（左右の中央、脹脛の装甲の後ろ）。後ろ・下へ噴く。脚ごとにジェットの粒を持つ
  function addCalfThrusters(y, z) {
    [[leftLeg, -1], [rightLeg, 1]].forEach(([leg, side]) => {
      const spray = createJetSpray(leg.shinGroup, 128);
      jetSprays.push(spray);
      addSideThruster(leg.shinGroup, side, 0, y, z, spray, 'calf');
    });
  }
  // 安定射撃モードのアンカー（踵の杭）。普段は隠しておき、打ち込むときに踵から斜め後ろ下へ伸びて地面に刺さる
  // 根元はふくらはぎの後ろ（地面から約 0.25m）。打ち込むと斜め後ろ下へ伸び、先の 2/3 ほどが地面に刺さる
  const anchorMat = new THREE.MeshStandardMaterial({ color: bmHex('slate-300'), roughness: 0.35, metalness: 0.7, emissive: bmHex('amber-700'), emissiveIntensity: 0.35 });
  const anchorGeo = new THREE.BoxGeometry(0.09, 0.78, 0.09);
  anchorGeo.translate(0, -0.39, 0);   // 根元を回転の中心にする
  function makeHeelAnchor(shinGroup, heelZ) {
    const pivot = new THREE.Group();
    pivot.position.set(0, -0.21, heelZ);
    const spike = new THREE.Mesh(anchorGeo, anchorMat);
    spike.castShadow = true;
    pivot.add(spike);
    pivot.scale.set(1, 0.001, 1);   // 隠している間は大きさを潰しておく（モデルの大きさ boundRadius に影響させない）
    pivot.visible = false;
    shinGroup.add(pivot);
    return pivot;
  }

  // 関節を1つ足す（位置は親の座標）
  function addJoint(parent, name, x, y, z) { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); parent.add(g); return g; }
  // 腕: ひじ・手首。銃とブレードは手に付ける。(ey, ez)・(wy, wz) は腕の付け根から見た位置
  function addArmJoints(armGroup, sfx, ey, ez, wy, wz) {
    const lower = addJoint(armGroup, `lowerarm_${sfx}`, 0, ey, ez);
    const hand = addJoint(lower, `hand_${sfx}`, 0, wy - ey, wz - ez);
    // 腕の付け根の座標で置いた部品を、ひじから先・手へ移す
    const attach = (o, joint) => { o.position.y -= joint === hand ? wy : ey; o.position.z -= joint === hand ? wz : ez; joint.add(o); };
    return { lower, hand, attach };
  }

  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.y = 0.84;
  root.add(pelvisGroup);

  const wingBinders = [];
  const thrusterFlames = [];
  const trailAnchors = {
    leftTip: new THREE.Object3D(),
    rightTip: new THREE.Object3D(),
    leftRoot: new THREE.Object3D(),
    rightRoot: new THREE.Object3D(),
    leftNozzle: new THREE.Object3D(),
    rightNozzle: new THREE.Object3D()
  };
  let leftLeg, rightLeg, torsoPivot, headGroup, rightArmGroup, leftArmGroup;
  let leftGunMesh, rightGunMesh, leftBladeMesh, rightBladeMesh, leftBladeMat, rightBladeMat;

  if (style === 'VANGUARD') {
    const pelvisArmor = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 0.56), accentMat);
    pelvisArmor.castShadow = true;
    pelvisGroup.add(pelvisArmor);

    [-1, 1].forEach((side) => {
      const sideSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.26, 0.44), mainMat);
      sideSkirt.position.set(side * 0.44, -0.04, 0.02);
      sideSkirt.rotation.z = side * -0.18;
      pelvisGroup.add(sideSkirt);
    });

    function makeVanguardLeg(side) {
      const legPivot = new THREE.Group();
      legPivot.position.set(side * 0.32, -0.04, 0);

      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 0.30), mainMat);
      thigh.position.set(0, -0.18, -0.02);
      thigh.castShadow = true;
      legPivot.add(thigh);

      const shinGroup = new THREE.Group();
      shinGroup.position.set(0, -0.38, 0.02);
      legPivot.add(shinGroup);

      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.44, 0.34), mainMat);
      shin.position.set(0, -0.20, 0.02);
      shin.castShadow = true;
      shinGroup.add(shin);

      const calfThruster = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.20, 0.14), visorMat);
      calfThruster.position.set(0, -0.14, 0.20);
      shinGroup.add(calfThruster);

      // 足は足首とつま先で曲がるように、つま先の関節（すねから z=-0.19）で前後に分ける
      const sfx = side < 0 ? 'l' : 'r';
      const footJoint = addJoint(shinGroup, `foot_${sfx}`, 0, -0.32, 0.07);
      const ballJoint = addJoint(footJoint, `ball_${sfx}`, 0, -0.06, -0.26);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.10, 0.38), accentMat);
      foot.position.set(0, -0.08, -0.07);
      foot.castShadow = true;
      footJoint.add(foot);
      const toe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.10, 0.16), accentMat);
      toe.position.set(0, -0.02, -0.08);
      toe.castShadow = true;
      ballJoint.add(toe);
      const anchor = nameSocket(makeHeelAnchor(shinGroup, 0.17), `heel_anchor_${side < 0 ? 'l' : 'r'}`);
      legPivot.name = `thigh_${side < 0 ? 'l' : 'r'}`;
      shinGroup.name = `calf_${side < 0 ? 'l' : 'r'}`;

      pelvisGroup.add(legPivot);
      return { legPivot, shinGroup, anchor };
    }
    leftLeg = makeVanguardLeg(-1);
    rightLeg = makeVanguardLeg(1);
    deferredParts.push(() => addCalfThrusters(-0.14, 0.31));   // 脹脛の装甲（後ろ端 z=0.27）のすぐ後ろ

    torsoPivot = new THREE.Group();
    torsoPivot.position.y = 0.14;
    pelvisGroup.add(torsoPivot);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.54, 0.64), mainMat);
    chest.position.set(0, 0.30, 0);
    chest.castShadow = true;
    torsoPivot.add(chest);

    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.72), accentMat);
    cockpit.position.set(0, 0.28, -0.04);
    torsoPivot.add(cockpit);

    // 頭（骨 head）: 首の付け根（胸の上端）で回す。撃破されると項垂れる
    headGroup = new THREE.Group();
    headGroup.position.set(0, 0.58, 0.02);
    torsoPivot.add(headGroup);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.36), mainMat);
    head.position.set(0, 0.72 - 0.58, -0.02 - 0.02);
    headGroup.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.06), visorMat);
    visor.position.set(0, 0.73 - 0.58, -0.19 - 0.02);
    headGroup.add(visor);

    [-1, 1].forEach((side) => {
      const vFin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.04), mainMat);
      vFin.position.set(side * 0.08, 0.88 - 0.58, -0.18 - 0.02);
      vFin.rotation.z = side * -0.42;
      headGroup.add(vFin);

      const sh = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.30, 0.44), accentMat);
      sh.position.set(side * 0.62, 0.48, 0);
      sh.rotation.z = side * -0.18;
      torsoPivot.add(sh);
      deferredParts.push(() => addSideThruster(torsoPivot, side, side * 0.86, 0.38, 0.0, null, 'shoulder'));
    });

    rightArmGroup = new THREE.Group();
    rightArmGroup.position.set(0.64, 0.38, 0);
    torsoPivot.add(rightArmGroup);

    const rightArm = addArmJoints(rightArmGroup, 'r', -0.25, 0.03, -0.44, -0.05);
    const rUpper = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.26, 0.24), subMat);   // ひじ（y=-0.25）で上下に分ける
    rUpper.position.set(0, -0.12, -0.04);
    rightArmGroup.add(rUpper);
    const rFore = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.28, 0.24), subMat);
    rFore.position.set(0, -0.39, -0.04);
    rightArm.attach(rFore, rightArm.lower);

    rightGunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 1.15), darkFrameMat);
    rightGunMesh.position.set(0, -0.44, -0.58);
    rightArm.attach(rightGunMesh, rightArm.hand);

    rightBladeMat = new THREE.MeshBasicMaterial({ color: bmHex('orange-500'), transparent: true, opacity: 0.0 });
    rightBladeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.20, 2.05), rightBladeMat);
    rightBladeMesh.position.set(0, -0.48, -1.12);
    rightArm.attach(rightBladeMesh, rightArm.hand);

    leftArmGroup = new THREE.Group();
    leftArmGroup.position.set(-0.64, 0.38, 0);
    torsoPivot.add(leftArmGroup);

    const leftArm = addArmJoints(leftArmGroup, 'l', -0.25, 0.03, -0.44, -0.05);
    const lUpper = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.26, 0.24), subMat);   // ひじ（y=-0.25）で上下に分ける
    lUpper.position.set(0, -0.12, -0.04);
    leftArmGroup.add(lUpper);
    const lFore = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.28, 0.24), subMat);
    lFore.position.set(0, -0.39, -0.04);
    leftArm.attach(lFore, leftArm.lower);

    leftGunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.96), darkFrameMat);
    leftGunMesh.position.set(0, -0.44, -0.48);
    leftArm.attach(leftGunMesh, leftArm.hand);

    leftBladeMat = new THREE.MeshBasicMaterial({ color: bmHex('orange-500'), transparent: true, opacity: 0.0 });
    leftBladeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.20, 2.05), leftBladeMat);
    leftBladeMesh.position.set(0, -0.48, -1.12);
    leftArm.attach(leftBladeMesh, leftArm.hand);

    [-1, 1].forEach((side) => {
      const binderPivot = new THREE.Group();
      binderPivot.position.set(side * 0.30, 0.42, 0.52);
      const baseZ = side * -0.45;
      binderPivot.rotation.z = baseZ;
      binderPivot.rotation.x = 0.22;

      const upperWing = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.05, 0.34), mainMat);
      upperWing.position.set(side * 0.14, 0.46, 0.12);
      binderPivot.add(upperWing);

      const lowerWing = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.82, 0.26), accentMat);
      lowerWing.position.set(side * 0.18, -0.34, 0.18);
      lowerWing.rotation.z = side * 0.25;
      binderPivot.add(lowerWing);

      const tipAnchor = new THREE.Object3D();
      tipAnchor.position.set(side * 0.16, 0.96, 0.18);
      binderPivot.add(tipAnchor);

      const rootAnchor = new THREE.Object3D();
      rootAnchor.position.set(side * 0.06, 0.06, 0.08);
      binderPivot.add(rootAnchor);

      if (side < 0) {
        trailAnchors.leftTip = tipAnchor;
        trailAnchors.leftRoot = rootAnchor;
      } else {
        trailAnchors.rightTip = tipAnchor;
        trailAnchors.rightRoot = rootAnchor;
      }

      torsoPivot.add(binderPivot);
      wingBinders.push({ pivot: binderPivot, side, baseZ });
    });

    [
      [-0.18, 0.44], [0.18, 0.44],
      [-0.14, 0.22], [0.14, 0.22]
    ].forEach(([tx, ty], idx) => {
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.10, 0.14, 8), darkFrameMat);
      bell.rotation.x = Math.PI / 2 + 0.2;
      bell.position.set(tx, ty, 0.64);
      torsoPivot.add(bell);

      if (idx === 0) {
        trailAnchors.leftNozzle.position.set(tx, ty, 0.72);
        torsoPivot.add(trailAnchors.leftNozzle);
      } else if (idx === 1) {
        trailAnchors.rightNozzle.position.set(tx, ty, 0.72);
        torsoPivot.add(trailAnchors.rightNozzle);
      }

      addThrusterFlame(torsoPivot, tx, ty - 0.08, 1.12, 0.11, 0.95, Math.PI / 2 + 0.2, bell, tx < 0 ? -1 : 1);
    });
  } else {
    const pelvisArmor = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.64), darkFrameMat);
    pelvisArmor.castShadow = true;
    pelvisGroup.add(pelvisArmor);

    [-1, 1].forEach((side) => {
      const sideArmor = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.24, 0.48), mainMat);
      sideArmor.position.set(side * 0.40, -0.04, 0.04);
      sideArmor.rotation.z = side * -0.15;
      pelvisGroup.add(sideArmor);
    });

    function makeIroncladLeg(side) {
      const legPivot = new THREE.Group();
      legPivot.position.set(side * 0.34, -0.04, 0);

      const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 0.34), mainMat);
      thigh.position.set(0, -0.18, -0.04);
      thigh.rotation.x = 0.16;
      thigh.castShadow = true;
      legPivot.add(thigh);

      const kneeJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.26, 10), darkFrameMat);
      kneeJoint.rotation.z = Math.PI / 2;
      kneeJoint.position.set(0, -0.36, -0.10);
      legPivot.add(kneeJoint);

      const shinGroup = new THREE.Group();
      shinGroup.position.set(0, -0.36, -0.08);
      legPivot.add(shinGroup);

      const shin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.44, 0.30), mainMat);
      shin.position.set(0, -0.19, 0.08);
      shin.rotation.x = -0.18;
      shin.castShadow = true;
      shinGroup.add(shin);

      const calfPod = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.18), accentMat);
      calfPod.position.set(0, -0.14, 0.22);
      shinGroup.add(calfPod);

      const rollerWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 12), darkFrameMat);
      rollerWheel.rotation.z = Math.PI / 2;
      const sfx = side < 0 ? 'l' : 'r';
      const footJoint = addJoint(shinGroup, `foot_${sfx}`, 0, -0.34, 0.13);
      const ballJoint = addJoint(footJoint, `ball_${sfx}`, 0, -0.06, -0.24);
      rollerWheel.position.set(side * 0.13, 0, 0.03);
      footJoint.add(rollerWheel);

      const footCore = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.10, 0.44), darkFrameMat);
      footCore.position.set(0, -0.06, -0.15);
      footCore.castShadow = true;
      footJoint.add(footCore);

      const toeGuard = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.09, 0.26), mainMat);
      toeGuard.position.set(0, 0, -0.13);
      ballJoint.add(toeGuard);

      const heelClaw = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.10, 0.22), accentMat);
      heelClaw.position.set(0, -0.06, 0.09);
      footJoint.add(heelClaw);
      const anchor = nameSocket(makeHeelAnchor(shinGroup, 0.24), `heel_anchor_${side < 0 ? 'l' : 'r'}`);
      legPivot.name = `thigh_${side < 0 ? 'l' : 'r'}`;
      shinGroup.name = `calf_${side < 0 ? 'l' : 'r'}`;

      pelvisGroup.add(legPivot);
      return { legPivot, shinGroup, anchor };
    }
    leftLeg = makeIroncladLeg(-1);
    rightLeg = makeIroncladLeg(1);
    deferredParts.push(() => addCalfThrusters(-0.14, 0.35));   // 脹脛の装甲（後ろ端 z=0.31）のすぐ後ろ

    torsoPivot = new THREE.Group();
    torsoPivot.position.y = 0.12;
    pelvisGroup.add(torsoPivot);

    const chestMain = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.56, 1.06), mainMat);
    chestMain.position.set(0, 0.34, 0.02);
    chestMain.castShadow = true;
    torsoPivot.add(chestMain);

    // 頭（骨 head）: センサーのある機首（キャノピー）。胸の上端・前寄りで回す。撃破されると項垂れる
    headGroup = new THREE.Group();
    headGroup.position.set(0, 0.56, -0.18);
    torsoPivot.add(headGroup);
    const canopyNose = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.42, 0.64), accentMat);
    canopyNose.position.set(0, 0.38 - 0.56, -0.32 + 0.18);
    canopyNose.rotation.x = 0.34;
    canopyNose.castShadow = true;
    headGroup.add(canopyNose);

    [-1, 1].forEach((side) => {
      const optic = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.08), visorMat);
      optic.position.set(side * 0.15, 0.44 - 0.56, -0.60 + 0.18);
      optic.rotation.y = side * -0.26;
      optic.rotation.z = side * 0.16;
      headGroup.add(optic);
      deferredParts.push(() => addSideThruster(torsoPivot, side, side * 0.85, 0.38, 0.0, null, 'shoulder'));
    });

    const topHatch = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.14, 0.72), subMat);
    topHatch.position.set(0, 0.64, 0.04);
    torsoPivot.add(topHatch);

    const bladeAnt = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.36, 0.14), mainMat);
    bladeAnt.position.set(0.20, 0.82, 0.18);
    bladeAnt.rotation.x = -0.28;
    torsoPivot.add(bladeAnt);

    const whipAnt = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.015, 0.54, 6), darkFrameMat);
    whipAnt.position.set(-0.24, 0.88, 0.28);
    torsoPivot.add(whipAnt);

    [-1, 1].forEach((side) => {
      const shArm = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.32, 0.54), mainMat);
      shArm.position.set(side * 0.66, 0.48, 0.02);
      shArm.rotation.z = side * -0.24;
      shArm.castShadow = true;
      torsoPivot.add(shArm);

      const smokeBox = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.16, 0.32), darkFrameMat);
      smokeBox.position.set(side * 0.85, 0.46, 0.04);
      torsoPivot.add(smokeBox);

      const tipAnchor = new THREE.Object3D();
      tipAnchor.position.set(side * 0.90, 0.52, 0.24);
      torsoPivot.add(tipAnchor);

      const rootAnchor = new THREE.Object3D();
      rootAnchor.position.set(side * 0.52, 0.44, 0.46);
      torsoPivot.add(rootAnchor);

      if (side < 0) {
        trailAnchors.leftTip = tipAnchor;
        trailAnchors.leftRoot = rootAnchor;
      } else {
        trailAnchors.rightTip = tipAnchor;
        trailAnchors.rightRoot = rootAnchor;
      }
    });

    rightArmGroup = new THREE.Group();
    rightArmGroup.position.set(0.68, 0.38, 0);
    torsoPivot.add(rightArmGroup);

    const rightArm = addArmJoints(rightArmGroup, 'r', -0.28, 0.03, -0.47, -0.05);
    const rUpper = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.30, 0.24), darkFrameMat);
    rUpper.position.set(0, -0.15, 0);
    rightArmGroup.add(rUpper);

    const rFore = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.28), mainMat);
    rFore.position.set(0, -0.42, -0.06);
    rightArm.attach(rFore, rightArm.lower);

    rightGunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 1.30), darkFrameMat);
    rightGunMesh.position.set(0, -0.50, -0.66);
    rightArm.attach(rightGunMesh, rightArm.hand);

    rightBladeMat = new THREE.MeshBasicMaterial({ color: bmHex('orange-500'), transparent: true, opacity: 0.0 });
    rightBladeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.20, 2.05), rightBladeMat);
    rightBladeMesh.position.set(0, -0.52, -1.16);
    rightArm.attach(rightBladeMesh, rightArm.hand);

    leftArmGroup = new THREE.Group();
    leftArmGroup.position.set(-0.68, 0.38, 0);
    torsoPivot.add(leftArmGroup);

    const leftArm = addArmJoints(leftArmGroup, 'l', -0.28, 0.03, -0.47, -0.05);
    const lUpper = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.30, 0.24), darkFrameMat);
    lUpper.position.set(0, -0.15, 0);
    leftArmGroup.add(lUpper);

    const lFore = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.28), mainMat);
    lFore.position.set(0, -0.42, -0.06);
    leftArm.attach(lFore, leftArm.lower);

    leftGunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 1.02), darkFrameMat);
    leftGunMesh.position.set(0, -0.50, -0.52);
    leftArm.attach(leftGunMesh, leftArm.hand);

    leftBladeMat = new THREE.MeshBasicMaterial({ color: bmHex('orange-500'), transparent: true, opacity: 0.0 });
    leftBladeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.20, 2.05), leftBladeMat);
    leftBladeMesh.position.set(0, -0.52, -1.16);
    leftArm.attach(leftBladeMesh, leftArm.hand);

    [-0.26, 0.26].forEach((fx) => {
      const ventFin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.26), accentMat);
      ventFin.position.set(fx, 0.56, 0.72);
      ventFin.rotation.x = -0.35;
      torsoPivot.add(ventFin);
    });

    [-0.18, 0.18].forEach((tx, idx) => {
      const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.18, 10), darkFrameMat);
      bell.rotation.x = Math.PI / 2 + 0.24;
      bell.position.set(tx, 0.18, 0.80);
      torsoPivot.add(bell);

      if (idx === 0) {
        trailAnchors.leftNozzle.position.set(tx, 0.18, 0.88);
        torsoPivot.add(trailAnchors.leftNozzle);
      } else {
        trailAnchors.rightNozzle.position.set(tx, 0.18, 0.88);
        torsoPivot.add(trailAnchors.rightNozzle);
      }

      addThrusterFlame(torsoPivot, tx, 0.08, 1.32, 0.13, 1.05, Math.PI / 2 + 0.24, bell, tx < 0 ? -1 : 1);
    });
  }

  // 骨の名前（docs/rig-spec.md）
  root.name = 'root';
  pelvisGroup.name = 'pelvis';
  torsoPivot.name = 'spine_01';
  headGroup.name = 'head';
  leftArmGroup.name = 'upperarm_l';
  rightArmGroup.name = 'upperarm_r';
  // ソケット: 銃口は銃の先端、ブレードは刃の付け根、胴の中心、背部の噴射口と航跡の起点
  for (const [gun, blade, sfx] of [[leftGunMesh, leftBladeMesh, 'l'], [rightGunMesh, rightBladeMesh, 'r']]) {
    addSocket(gun.parent, `muzzle_${sfx}`, gun.position.x, gun.position.y, gun.position.z - gun.geometry.parameters.depth / 2);
    addSocket(blade.parent, `blade_${sfx}`, blade.position.x, blade.position.y, blade.position.z + blade.geometry.parameters.depth / 2);
  }
  addSocket(root, 'core', 0, TORSO_CORE_Y, 0);
  backThrusters.forEach((t) => {
    const name = `thruster_back_${t.side < 0 ? 'l' : 'r'}`;
    if (!sockets[name] && t.bell) nameSocket(t.bell, name);
  });
  nameSocket(trailAnchors.leftTip, 'trail_tip_l');
  nameSocket(trailAnchors.rightTip, 'trail_tip_r');
  nameSocket(trailAnchors.leftRoot, 'trail_root_l');
  nameSocket(trailAnchors.rightRoot, 'trail_root_r');
  nameSocket(trailAnchors.leftNozzle, 'trail_nozzle_l');
  nameSocket(trailAnchors.rightNozzle, 'trail_nozzle_r');
  if (wingBinders.length) wingBinders.forEach((w) => { w.pivot.name = `wing_${w.side < 0 ? 'l' : 'r'}`; });
  // 機体の大きさは見た目から測らない（MECH_BOUND_RADIUS）
  const boundRadius = MECH_BOUND_RADIUS[style] ?? MECH_BOUND_RADIUS.IRONCLAD;
  const jetSpray = createJetSpray(torsoPivot);   // 背部・腕の付け根のスラスター用
  jetSprays.push(jetSpray);
  deferredParts.forEach((fn) => fn());
  shoulderThrusters.forEach((t) => { if (!t.spray) t.spray = jetSpray; });

  scene.add(root);
  return {
    boundRadius,
    root,
    style,
    pelvisGroup,
    torsoPivot,
    headGroup,
    leftLeg,
    rightLeg,
    leftArmGroup,
    rightArmGroup,
    leftGunMesh,
    rightGunMesh,
    leftBladeMesh,
    rightBladeMesh,
    leftBladeMat,
    rightBladeMat,
    flameMat,
    flameCoreMat,
    thrusterFlames,
    thrusterCores,
    backThrusters,
    shoulderThrusters,
    jetSpray,
    jetSprays,
    wingBinders,
    sockets,
    // 航跡の起点は、ソケットの名前から引く（Blender のモデルに差し替えても同じ名前を付ければ動く）
    trailAnchors: {
      leftTip: sockets.trail_tip_l, rightTip: sockets.trail_tip_r,
      leftRoot: sockets.trail_root_l, rightRoot: sockets.trail_root_r,
      leftNozzle: sockets.trail_nozzle_l, rightNozzle: sockets.trail_nozzle_r
    }
  };
}

// 安定射撃モードのアンカーと腰の沈み込み（a = アンカーの伸び 0〜1。m.stableAnchor）
//   アンカーは踵から後ろ上へ畳んだ角度（ANCHOR_FOLDED）から、斜め後ろ下（ANCHOR_DEPLOYED）へ振り下ろして地面に刺さる
const STABLE_ANCHOR_FOLDED = -2.7;
const STABLE_ANCHOR_DEPLOYED = -0.7;
const STABLE_PELVIS_DROP = 0.035;
function applyStableBurstAnchorPose(rig, a) {
  if (!rig || !rig.leftLeg || !rig.leftLeg.anchor) return;
  const show = a > 0.001;
  const e = a * a * (3 - 2 * a);
  for (const leg of [rig.leftLeg, rig.rightLeg]) {
    leg.anchor.visible = show;
    leg.anchor.scale.y = show ? 0.55 + 0.45 * e : 0.001;
    leg.anchor.rotation.x = STABLE_ANCHOR_FOLDED + (STABLE_ANCHOR_DEPLOYED - STABLE_ANCHOR_FOLDED) * e;
  }
  rig.pelvisGroup.position.y -= STABLE_PELVIS_DROP * e;
}

// カバー中の低い姿勢（c = m.coverPose 0〜1）。腿を前へ、すねを同じだけ後ろへ曲げて（すねは垂直のまま足裏は水平）腰を落とす。
// 上半身の前傾（COVER_TORSO_LEAN）は呼び出し側で上半身の傾きに足す（自機は傾きをなめらかに追従させているため）
const COVER_THIGH_ANGLE = 1.05;   // rad
const COVER_THIGH_LENGTH = 0.38;  // 腿の長さ（股関節〜膝。leg の shinGroup の位置）
const COVER_TORSO_LEAN = 0.32;    // rad（前へ）
function coverPoseEase(c) { return c * c * (3 - 2 * c); }
function applyCoverPose(rig, c) {
  if (!rig || !(c > 0.001)) return;
  const e = coverPoseEase(c);
  for (const leg of [rig.leftLeg, rig.rightLeg]) {
    leg.legPivot.rotation.x += (COVER_THIGH_ANGLE - leg.legPivot.rotation.x) * e;
    leg.shinGroup.rotation.x += (-COVER_THIGH_ANGLE - leg.shinGroup.rotation.x) * e;
  }
  rig.pelvisGroup.position.y -= COVER_THIGH_LENGTH * (1 - Math.cos(COVER_THIGH_ANGLE)) * e;
}

// 撃破から爆発まで（残骸のあいだ）: 片膝から崩れ落ち、項垂れる（見た目だけ。ゲームの値は変えない）
//   t: 撃破からの経過（秒。空中では遅く進める＝落ちながらは崩れきらない）、side: 地面に突く膝（1 = 右、-1 = 左）
//   0〜WRECK_KNEEL_TIME: 力が抜けて膝が落ちる（加速して落ち、着いたところで小さく弾む）
//   WRECK_SLUMP_DELAY から WRECK_SLUMP_TIME かけて: 上半身が前へ沈み、腕がだらりと垂れ、頭が項垂れる
//   最初に呼ばれたときの姿勢から崩す（rig.wreckFrom）。再出撃などで通常の姿勢に戻るときは clearWreckCollapsePose
const WRECK_KNEEL_TIME = 0.5;
const WRECK_KNEEL_BOUNCE_TIME = 0.22;
const WRECK_KNEEL_BOUNCE = 0.035;     // m
const WRECK_SLUMP_DELAY = 0.2;
const WRECK_SLUMP_TIME = 0.9;
const WRECK_KNEEL_PELVIS_Y = 0.5;     // 膝を突いたときの腰の高さ（m。通常 0.84）
const WRECK_KNEE_DOWN_THIGH = 0.12;   // 突いた脚: 腿はほぼ真下、すねは後ろへ寝かせる
const WRECK_KNEE_DOWN_SHIN = -1.5;
const WRECK_KNEE_UP_THIGH = 1.38;     // 立てた脚: 腿は前へほぼ水平、すねはほぼ垂直
const WRECK_KNEE_UP_SHIN = -1.3;
const WRECK_TORSO_KNEEL_LEAN = 0.3;   // 膝が落ちる勢いで前へ傾く（rad）
const WRECK_TORSO_SLUMP = 0.32;       // さらに沈む（rad）
const WRECK_TORSO_ROLL = 0.1;         // 突いた膝の側へ少し傾く（rad）
const WRECK_ARM_LIMP_OUT = 0.1;       // 腕を少し外へ開いて垂らす（rad）
const WRECK_ARM_DROOP = 0.45;         // 腕の先（銃）が下を向く（rad）
const WRECK_HEAD_DROP = 0.62;         // 項垂れる角度（rad）
function wreckEase(x) { x = THREE.MathUtils.clamp(x, 0, 1); return x * x * (3 - 2 * x); }
function applyWreckCollapsePose(rig, t, side = 1) {
  if (!rig || !rig.leftLeg) return;
  if (!rig.wreckFrom) {
    rig.wreckFrom = {
      lt: rig.leftLeg.legPivot.rotation.x, ls: rig.leftLeg.shinGroup.rotation.x,
      rt: rig.rightLeg.legPivot.rotation.x, rs: rig.rightLeg.shinGroup.rotation.x,
      py: rig.pelvisGroup.position.y, tx: rig.torsoPivot.rotation.x, tz: rig.torsoPivot.rotation.z,
      ax: rig.leftArmGroup.rotation.x, bx: rig.rightArmGroup.rotation.x
    };
  }
  const f = rig.wreckFrom;
  const a = THREE.MathUtils.clamp(t / WRECK_KNEEL_TIME, 0, 1);
  const k = a * a;                                         // 力が抜けて加速しながら落ちる
  const bt = (t - WRECK_KNEEL_TIME) / WRECK_KNEEL_BOUNCE_TIME;
  const bounce = bt > 0 && bt < 1 ? Math.sin(bt * Math.PI) * WRECK_KNEEL_BOUNCE * (1 - bt) : 0;
  const s = wreckEase((t - WRECK_SLUMP_DELAY) / WRECK_SLUMP_TIME);
  const down = side > 0 ? rig.rightLeg : rig.leftLeg;
  const up = side > 0 ? rig.leftLeg : rig.rightLeg;
  const L = THREE.MathUtils.lerp;
  const fromDown = side > 0 ? [f.rt, f.rs] : [f.lt, f.ls];
  const fromUp = side > 0 ? [f.lt, f.ls] : [f.rt, f.rs];
  down.legPivot.rotation.x = L(fromDown[0], WRECK_KNEE_DOWN_THIGH, k);
  down.shinGroup.rotation.x = L(fromDown[1], WRECK_KNEE_DOWN_SHIN, k);
  up.legPivot.rotation.x = L(fromUp[0], WRECK_KNEE_UP_THIGH, k);
  up.shinGroup.rotation.x = L(fromUp[1], WRECK_KNEE_UP_SHIN, k);
  rig.pelvisGroup.position.y = L(f.py, WRECK_KNEEL_PELVIS_Y, k) + bounce;
  const lean = L(f.tx, -WRECK_TORSO_KNEEL_LEAN, k) - WRECK_TORSO_SLUMP * s;
  rig.torsoPivot.rotation.x = lean;
  rig.torsoPivot.rotation.z = L(f.tz, 0, k) - side * WRECK_TORSO_ROLL * s;
  // 腕は上半身の傾きを打ち消して真下へ垂らす（力が抜けたら、撃っていた姿勢から落ちる）
  const hang = -lean - WRECK_ARM_DROOP * s;   // 銃の重さで手先が下を向く
  rig.leftArmGroup.rotation.x = L(f.ax, hang, wreckEase(a * 1.4));
  rig.rightArmGroup.rotation.x = L(f.bx, hang, wreckEase(a * 1.4));
  rig.leftArmGroup.rotation.z = -WRECK_ARM_LIMP_OUT * s;
  rig.rightArmGroup.rotation.z = WRECK_ARM_LIMP_OUT * s;
  if (rig.headGroup) rig.headGroup.rotation.x = -WRECK_HEAD_DROP * s;
  if (rig.leftBladeMat) rig.leftBladeMat.opacity *= 1 - a;   // ブレードの光も消える
  if (rig.rightBladeMat) rig.rightBladeMat.opacity *= 1 - a;
  if (rig.frame) updateFrameWreck(rig, rig.frame.m, t, side);   // 新しい機体（05f-frame-motion.js）
}
// 崩れた姿勢を通常に戻す（再出撃したとき。通常の姿勢の更新が毎回は書かない回転も戻す）
function clearWreckCollapsePose(rig) {
  if (!rig || !rig.wreckFrom) return;
  rig.wreckFrom = null;
  resetFrameMotion(rig);
  for (const leg of [rig.leftLeg, rig.rightLeg]) { leg.legPivot.rotation.x = 0; leg.shinGroup.rotation.x = 0; }
  rig.pelvisGroup.position.y = 0.84;
  rig.torsoPivot.rotation.x = 0;
  rig.torsoPivot.rotation.z = 0;
  rig.leftArmGroup.rotation.set(0, 0, 0);
  rig.rightArmGroup.rotation.set(0, 0, 0);
  if (rig.headGroup) rig.headGroup.rotation.x = 0;
}

// 下半身と上半身の向き（見た目だけ）。安定射撃モード中とカバー中は下半身（脚）の向きを固定し、上半身だけで照準の向きを向く。
// それ以外では下半身は機体の向きに素早く追いつく。上半身の傾きが向きに沿うよう、回転の順は Y→X にする
const LEG_YAW_FOLLOW_RATE = 10.0;
function updateLegYawPose(rig, m, dt) {
  if (!rig) return;
  if (m.legYaw === null || m.legYaw === undefined) m.legYaw = m.yaw;
  if (isStableBurstEngaged(m) && Number.isFinite(m.stableBurst.baseYaw)) {
    m.legYaw = m.stableBurst.baseYaw;
  } else if (isCoverActive(m) && Number.isFinite(m.cover.baseYaw)) {
    m.legYaw = m.cover.baseYaw;
  } else {
    m.legYaw += wrapAngle(m.yaw - m.legYaw) * (1.0 - Math.exp(-LEG_YAW_FOLLOW_RATE * dt));
  }
  rig.torsoPivot.rotation.order = 'YXZ';
  rig.root.rotation.y = m.legYaw;
  rig.torsoPivot.rotation.y = wrapAngle(m.yaw - m.legYaw);
}

const PLAYER_PALETTES = {
  FRAME: { main: 0x5c674f, sub: 0x343b2d, accent: 0x46513b, visor: bmHex('red-500'), glow: bmHex('red-500') },   // 新フレーム（内部フレーム）。glow: カメラの発光の標準の色（05g-frame-glow.js）。自機の配色は 05k-mech-paint.js
  HRAESVELGR: { main: 0x4a5058, sub: 0x1f2226, accent: 0xd6261a, visor: bmHex('red-500'), glow: bmHex('red-500') }   // フレースヴェルグ（装甲つき）
};

const DEFAULT_PLAYER_FRAME = 'HRAESVELGR';   // 起動したときの自機（一人プレイのライバル機も同じ機体になる）
let playerFrameStyle = DEFAULT_PLAYER_FRAME;
setMechPaintStandard(FRAME_BODIES[playerFrameStyle].paint);
let playerRig = buildMessiahRig(PLAYER_PALETTES[playerFrameStyle], playerFrameStyle);

function syncRigArmWeapons() {
  if (!playerRig) return;
  const leftIsBlade = equippedArms.LEFT === 'BL';
  const rightIsBlade = equippedArms.RIGHT === 'BL';
  if (playerRig.leftGunMesh) playerRig.leftGunMesh.visible = !leftIsBlade;
  if (playerRig.rightGunMesh) playerRig.rightGunMesh.visible = !rightIsBlade;
  if (playerRig.leftBladeMesh) playerRig.leftBladeMesh.visible = leftIsBlade;
  if (playerRig.rightBladeMesh) playerRig.rightBladeMesh.visible = rightIsBlade;
}
syncRigArmWeapons();

function setPlayerRig(rig) {
  const vis = playerRig.root.visible;
  scene.remove(playerRig.root);
  playerRig = rig;
  playerRig.root.visible = vis;
  syncRigArmWeapons();
}
function switchPlayerFrameStyle(newStyle) {
  if (!PLAYER_PALETTES[newStyle] || playerFrameStyle === newStyle) return;
  playerFrameStyle = newStyle;
  setMechPaintStandard(FRAME_BODIES[newStyle].paint);   // 機体カラーの「標準」を、この機体の色にする
  setPlayerRig(buildMessiahRig(PLAYER_PALETTES[newStyle], newStyle));
}


// ---------------------------------------------------------------- 段差で機体のモデルを滑らかに持ち上げる（見た目だけ）
// 段差（最大 1.25m）を登る・降りると、機体の座標は 1 刻みで飛ぶ。モデル（rig.root）だけを飛んだ分の位置から
// STEP_LIFT_TIME 秒かけて追いつかせる（跳ね返らないばね）。座標・当たり判定・弾の出る位置（MUZZLE_*_OFFSET）は座標のまま。
// rig.root.position.copy(m.pos) の直後に呼ぶ。自機・ライバル機（対人VS の相手の補間の飛びも滑らかになる）
const STEP_LIFT_MIN = 0.03;   // 1 刻みでこれ未満の上下の飛びは無視
const STEP_LIFT_MAX = 2.0;    // これ以上の飛び（再出撃・カタパルト）は吸収しない
function applyStepLift(m, rig, dt) {
  const st = m.stepLift || (m.stepLift = { offset: 0, vel: 0, prevY: m.pos.y, prevVy: 0, wasGrounded: true, crouch: 0, crouchTarget: 0 });
  const dy = m.pos.y - st.prevY - m.vel.y * dt;
  st.prevY = m.pos.y;
  // 膝を曲げるきっかけ: 段差を上下した（飛んだ量に比例）・高所から着地した（落ちる速さに比例）
  let kick = 0;
  if (m.isDestroyed || Math.abs(dy) >= STEP_LIFT_MAX) { st.offset = 0; st.vel = 0; st.crouch = 0; st.crouchTarget = 0; }
  else if (Math.abs(dy) >= STEP_LIFT_MIN) {
    st.offset = THREE.MathUtils.clamp(st.offset - dy, -STEP_LIFT_MAX, STEP_LIFT_MAX);
    if (m.isGrounded) kick = Math.max(kick, CROUCH_STEP_MIN + (CROUCH_STEP_MAX - CROUCH_STEP_MIN) * THREE.MathUtils.clamp(Math.abs(dy) / MAX_GROUND_STEP_UP, 0, 1));
  }
  if (m.isGrounded && !st.wasGrounded && !m.isDestroyed) {
    const fall = -st.prevVy, lo = MECH_PARAMS.LAND_CROUCH_MIN_SPEED, hi = Math.max(lo + 0.1, MECH_PARAMS.LAND_CROUCH_FULL_SPEED);
    spawnLandingImpact(m.pos.x, m.pos.y, m.pos.z, fall);   // 着地の衝撃（14e-move-fx.js）。カメラは揺らさない
    if (fall > lo) kick = Math.max(kick, CROUCH_LAND_MIN + (1 - CROUCH_LAND_MIN) * THREE.MathUtils.clamp((fall - lo) / (hi - lo), 0, 1));
  }
  updateMoveWind(m, dt);   // 高速移動の風圧（14e-move-fx.js）
  st.wasGrounded = Boolean(m.isGrounded);
  st.prevVy = m.vel.y;
  st.crouchTarget = Math.max(st.crouchTarget, kick);
  // 素早く曲げ（CROUCH_BEND_RATE）、ゆっくり伸ばす（最大に曲げてから CROUCH_RECOVER_TIME 秒で戻る）
  st.crouch += (st.crouchTarget - st.crouch) * (1 - Math.exp(-CROUCH_BEND_RATE * dt));
  if (st.crouch >= st.crouchTarget - 0.02) st.crouchTarget = Math.max(0, st.crouchTarget - dt / Math.max(0.05, MECH_PARAMS.CROUCH_RECOVER_TIME));
  if (st.crouch < 1e-3 && st.crouchTarget === 0) st.crouch = 0;
  if (st.offset !== 0 || st.vel !== 0) {
    const w = 4 / Math.max(0.02, MECH_PARAMS.STEP_LIFT_TIME);
    st.vel += (-w * w * st.offset - 2 * w * st.vel) * dt;
    st.offset += st.vel * dt;
    if (Math.abs(st.offset) < 1e-3 && Math.abs(st.vel) < 1e-2) { st.offset = 0; st.vel = 0; }
  }
  rig.root.position.y = m.pos.y + st.offset;
}

// 膝を曲げて衝撃を受ける姿勢（段差・着地。c = m.stepLift.crouch 0〜1）。脚の姿勢を決めたあと（カバーの姿勢のあと）に呼ぶ。
// カバーの姿勢と同じ形（腿を前へ、すねを同じだけ後ろへ、腰を落とす）で、角度は最大 CROUCH_THIGH_ANGLE
const CROUCH_THIGH_ANGLE = 0.95;  // rad
const CROUCH_STEP_MIN = 0.35;     // 段差での曲げ具合（小さい段差 → 最大の段差 1.25m）
const CROUCH_STEP_MAX = 0.7;
const CROUCH_LAND_MIN = 0.3;      // 着地で曲げ始めるときの曲げ具合
const CROUCH_BEND_RATE = 40;      // 曲げる速さ（/秒、指数で近づく）
function applyCrouchPose(rig, m) {
  const c = m && m.stepLift ? m.stepLift.crouch : 0;
  if (!rig || !(c > 0.001)) return;
  const e = c * c * (3 - 2 * c);
  for (const leg of [rig.leftLeg, rig.rightLeg]) {
    const thigh = Math.max(leg.legPivot.rotation.x, CROUCH_THIGH_ANGLE * e);
    const add = thigh - leg.legPivot.rotation.x;
    leg.legPivot.rotation.x = thigh;
    leg.shinGroup.rotation.x -= add;   // 膝を折る（すねは元の傾きのまま。足先は地面に残す）
  }
  rig.pelvisGroup.position.y -= COVER_THIGH_LENGTH * (1 - Math.cos(CROUCH_THIGH_ANGLE * e));
}


// メサイア（自機・ライバル機）の立ち方。脚の姿勢を決めたあと（膝を曲げる姿勢のあと）に呼ぶ（updateMessiahStance）
//  - 警戒射撃（安定射撃モードの固定中。カバー中は除く）: 足を肩幅に開く（股関節 ±0.32 → 足先 約 ±0.6、腕の付け根の真下あたり）
//  - それ以外の接地中: 肩幅よりやや閉じる（STANCE_GROUND_WIDTH）＋ いつも少し半身（下半身を右へ HALF_STANCE_YAW、左足を少し前）。
//    半身の向きは固定（横画面の利き手の設定には関係しない）。上半身は照準の向きのまま
//  - 空中: 慣性の強さと向きに合わせて脚を振る（進む向きの逆へ脚がなびく・横へ流れる・上昇で畳む・落下で着地に備えて開く）
//  開き方: 腿を外へ STANCE_THIGH_OUT×幅、すねの外への傾きは STANCE_SHIN_OUT×幅（足先の傾きを抑える）。脚が縮む分だけ腰を落とす
const STANCE_THIGH_OUT = 0.48;   // rad（幅 1 のとき）
const STANCE_SHIN_OUT = 0.26;    // rad（すねの、真下からの外への傾き。幅 1 のとき）
const STANCE_SHIN_LENGTH = 0.42; // 膝〜足先（m）
const STANCE_GROUND_WIDTH = 0.6; // 警戒射撃以外の接地中の幅（肩幅 = 1）
const STANCE_AIR_WIDTH = 0.45;   // 空中の基本の幅
const HALF_STANCE_YAW = -0.32;   // 半身: 下半身の向き（rad。負 = 右へ回す＝左肩・左足が前）
const HALF_STANCE_STAGGER = 0.14; // 半身: 左足を前・右足を後ろへ（腿の rad）
const STANCE_BLEND_RATE = 8;     // 姿勢の切り替えの速さ（/秒）
const AIR_POSE_RATE = 9;         // 空中の脚の動きの追従の速さ（/秒）
// 地上のブースト・速いときの滑る姿勢（膝を軽く曲げる。腿を前へ、すねはその 1.6 倍戻す）
const GLIDE_THIGH_L = 0.22, GLIDE_THIGH_R = 0.16;
function glidePelvisDrop() {
  const f = (t) => COVER_THIGH_LENGTH * (1 - Math.cos(t)) + STANCE_SHIN_LENGTH * (1 - Math.cos(0.6 * t));
  return (f(GLIDE_THIGH_L) + f(GLIDE_THIGH_R)) / 2;
}
function messiahStanceState(m) {
  return m.messiahStance || (m.messiahStance = { width: STANCE_GROUND_WIDTH, wl: STANCE_GROUND_WIDTH, wr: STANCE_GROUND_WIDTH, half: 1, lt: 0, ls: 0, rt: 0, rs: 0, z: 0, air: 0, bank: 0, lean: 0, add: [0, 0, 0, 0], seq: 0, sparked: false, brake: 0, prevLat: 0 });
}

// 警戒射撃に入るときの動き（安定射撃モードに入った瞬間から。カバーは除く）:
//   左足を肩幅へ → 右足を肩幅へ → 腰を落としながら踵のアンカーを出す → 地面に刺さった瞬間に接地面から小さめの火花
// 00217: 足を開くときは大袈裟に踏ん張る: 足を高く上げ（反対側へ体重を移して傾く）→ 肩幅より外へ振り出して叩きつける → 腰が沈んで戻る＋土煙
const ALERT_SEQ_LEFT = [0.0, 0.24];     // 左足を開く（秒: 始め, 終わり）
const ALERT_SEQ_RIGHT = [0.2, 0.44];    // 右足を開く
const ALERT_SEQ_ANCHOR = [0.42, 0.6];   // 腰を落としながらアンカーを出す
const ALERT_PELVIS_DROP = 0.09;         // 警戒射撃で腰を落とす量（m。アンカーの分 STABLE_PELVIS_DROP に足す）
const STOMP_UP = 0.45;                  // 足を上げきる（各足の動きの割合）
const STOMP_DOWN = 0.68;                // 叩きつける（ここで接地）
const STOMP_THIGH = 0.95;               // 足を上げる腿の角度（rad）
const STOMP_WEIGHT_BANK = 0.11;         // 足を上げるとき反対側へ傾ける（rad）
const STOMP_DIP = 0.11;                 // 叩きつけた反動で腰が沈む量（m）
const STOMP_OVERSHOOT = 2.4;            // 肩幅より外へ振り出す強さ（easeOutBack）
function seqProg(t, [a, b]) { return THREE.MathUtils.clamp((t - a) / (b - a), 0, 1); }
// 足を上げる量（0〜1）: ゆっくり上げて、一気に叩きつける
function stompLift(p) {
  if (p <= 0 || p >= STOMP_DOWN) return 0;
  if (p < STOMP_UP) return Math.sin((p / STOMP_UP) * Math.PI / 2);
  const d = (p - STOMP_UP) / (STOMP_DOWN - STOMP_UP);
  return 1 - d * d;
}
// 足の開き（0〜1）: 外へ振り出して少し行き過ぎ、叩きつけたあと肩幅に戻る
function stompWidth(p) {
  if (p <= 0) return 0;
  const x = Math.min(1, p / STOMP_DOWN) - 1;
  const w = 1 + (STOMP_OVERSHOOT + 1) * x * x * x + STOMP_OVERSHOOT * x * x;
  return p < STOMP_DOWN ? w : 1;
}
// 叩きつけた反動（0〜1〜0）
function stompDip(p) { return p > STOMP_DOWN && p < 1 ? Math.sin(((p - STOMP_DOWN) / (1 - STOMP_DOWN)) * Math.PI) : 0; }
function seqEase(t, [a, b]) { const x = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
function isAlertStance(m) { return isStableBurstEngaged(m) && !isCoverActive(m) && !m.isDestroyed; }
// 踵のアンカーの伸び（見た目）。警戒射撃に入る動きの最中は、足を開いたあとに出す。カバー中などは m.stableAnchor のまま
function getAnchorVisual(m) {
  const st = m && m.messiahStance;
  if (st && isAlertStance(m)) return seqEase(st.seq, ALERT_SEQ_ANCHOR);
  return m ? m.stableAnchor : 0;
}
// 撃破された瞬間: 警戒射撃の立ち方（肩幅・アンカー・腰の沈み）を解く（11c-wreck-explosion.js の startWreck から）
function clearMessiahAlertPose(rig, m) {
  if (!rig || !rig.leftLeg || !m) return;
  const st = messiahStanceState(m);
  st.seq = 0; st.sparked = false; st.stompedL = st.stompedR = false;
  st.width = st.wl = st.wr = STANCE_GROUND_WIDTH;
  for (const [leg, side] of [[rig.leftLeg, -1], [rig.rightLeg, 1]]) {
    leg.legPivot.rotation.z = side * STANCE_THIGH_OUT * STANCE_GROUND_WIDTH;
    leg.shinGroup.rotation.z = side * (STANCE_SHIN_OUT - STANCE_THIGH_OUT) * STANCE_GROUND_WIDTH;
    if (leg.anchor) { leg.anchor.visible = false; leg.anchor.scale.y = 0.001; }
  }
  rig.pelvisGroup.position.y = 0.84;
}
// 前の刻みで足した腿・すねの前後の角度を引いて、脚の姿勢の計算に戻す（脚の姿勢を決める前に呼ぶ。
// 止まっているときの姿勢は前の値から少しずつ戻す計算なので、足したままだと積み重なる）
function removeMessiahStanceOffsets(rig, m) {
  if (!rig || !rig.leftLeg || !m || !m.messiahStance) return;
  const ad = m.messiahStance.add;
  rig.leftLeg.legPivot.rotation.x -= ad[0]; rig.leftLeg.shinGroup.rotation.x -= ad[1];
  rig.rightLeg.legPivot.rotation.x -= ad[2]; rig.rightLeg.shinGroup.rotation.x -= ad[3];
  ad[0] = ad[1] = ad[2] = ad[3] = 0;
}
function updateMessiahStance(rig, m, dt) {
  if (!rig || !rig.leftLeg || !m) return;
  const st = messiahStanceState(m);
  const k = 1 - Math.exp(-STANCE_BLEND_RATE * dt);
  const alert = isAlertStance(m);
  // 警戒射撃に入る動きの時間（抜けたら 0 に戻す。足は STANCE_BLEND_RATE でなめらかに閉じる）
  if (alert) st.seq += dt; else { st.seq = 0; st.sparked = false; st.stompedL = st.stompedR = false; st.strikeN = 0; }
  const pL = alert ? seqProg(st.seq, ALERT_SEQ_LEFT) : 0, pR = alert ? seqProg(st.seq, ALERT_SEQ_RIGHT) : 0;
  const aLeft = alert ? stompWidth(pL) : 0;
  const aRight = alert ? stompWidth(pR) : 0;
  const liftL = stompLift(pL), liftR = stompLift(pR);
  const dip = Math.max(stompDip(pL), stompDip(pR));
  const aAnchor = alert ? seqEase(st.seq, ALERT_SEQ_ANCHOR) : 0;
  const air = !m.isGrounded && !m.isDestroyed;
  st.air += ((air ? 1 : 0) - st.air) * (1 - Math.exp(-12 * dt));
  // 空中: 機体から見た速さ（前・右・上）で脚の目標の角度を決める
  const yaw = m.yaw || 0;
  const fwd = m.vel.x * -Math.sin(yaw) + m.vel.z * -Math.cos(yaw);
  // 半身: 警戒射撃・空中以外。前後の速さが大きいほど弱める（HALF_STANCE_FADE_SPEED で 0）
  const halfFade = 1 - THREE.MathUtils.clamp(Math.abs(fwd) / Math.max(0.1, MECH_PARAMS.HALF_STANCE_FADE_SPEED), 0, 1);
  st.half += ((alert || air ? 0 : halfFade) - st.half) * k;
  // 横滑りの制動（接地中）: 下半身の向きから見た横の速さが減っていく強さで、滑る向きと逆へ傾ける（スキーの横滑りの停止）
  const legYaw = rig.root.rotation.y;
  const lat = m.vel.x * Math.cos(legYaw) + m.vel.z * -Math.sin(legYaw);
  const latDecel = dt > 0 ? (Math.abs(st.prevLat) - Math.abs(lat)) / dt : 0;
  st.prevLat = lat;
  const brakeOn = m.isGrounded && !alert && !m.isDestroyed && Math.abs(lat) > 1.5;
  const brakeT = brakeOn ? Math.sign(lat) * MECH_PARAMS.BRAKE_BANK_MAX * THREE.MathUtils.clamp(latDecel / Math.max(1, MECH_PARAMS.BRAKE_BANK_FULL_DECEL), 0, 1) * Math.min(1, Math.abs(lat) / 6) : 0;
  st.brake += (brakeT - st.brake) * (1 - Math.exp(-(Math.abs(brakeT) > Math.abs(st.brake) ? 14 : 6) * dt));
  const bk = Math.abs(st.brake) / Math.max(0.01, MECH_PARAMS.BRAKE_BANK_MAX);   // 0〜1
  const right = m.vel.x * Math.cos(yaw) + m.vel.z * -Math.sin(yaw);
  const fN = THREE.MathUtils.clamp(fwd / 28, -1.2, 1.2), rN = THREE.MathUtils.clamp(right / 24, -1.2, 1.2);
  const up = THREE.MathUtils.clamp(m.vel.y / 14, 0, 1), down = THREE.MathUtils.clamp(-m.vel.y / 24, 0, 1);
  // 前へ進む → 脚は後ろへなびき、膝を畳む（左右で差をつける）。後ろへ → 脚は前へ投げ出す
  let lt = -0.75 * Math.max(0, fN) + 0.55 * Math.max(0, -fN), rt = -0.4 * Math.max(0, fN) + 0.35 * Math.max(0, -fN);
  let ls = -1.05 * Math.max(0, fN) - 0.25 * Math.max(0, -fN), rs = -0.45 * Math.max(0, fN) - 0.5 * Math.max(0, -fN);
  // 上昇 → 両膝を抱え込む。落下 → 脚を伸ばし、少し曲げて着地に備える
  lt += 0.55 * up - 0.1 * down; rt += 0.75 * up - 0.05 * down;
  ls += -1.0 * up - 0.3 * down; rs += -1.2 * up - 0.25 * down;
  const airWidth = STANCE_AIR_WIDTH + 0.5 * down + 0.25 * Math.abs(rN);
  const zSwing = -0.55 * rN;   // 横へ進む → 脚は逆側へ流れる
  const ka = 1 - Math.exp(-AIR_POSE_RATE * dt);
  st.lt += (lt - st.lt) * ka; st.rt += (rt - st.rt) * ka;
  st.ls += (ls - st.ls) * ka; st.rs += (rs - st.rs) * ka;
  st.z += (zSwing - st.z) * ka;
  // 機体を進む向きへ少し傾ける（横は内側へバンク、前へは前傾）
  st.bank += ((air ? -0.16 * rN : 0) - st.bank) * ka;
  st.lean += ((air ? 0.1 * fN : 0) - st.lean) * ka;

  // 制動中はスキーのように足を寄せる
  const baseW = air ? airWidth : THREE.MathUtils.lerp(STANCE_GROUND_WIDTH, 0.15, bk);
  st.width += (baseW - st.width) * k;
  // 左右の足の幅: 警戒射撃に入るときは左足・右足の順に肩幅へ（動きの時間どおり）。抜けるときはなめらかに戻す
  const wlT = THREE.MathUtils.lerp(st.width, 1, aLeft), wrT = THREE.MathUtils.lerp(st.width, 1, aRight);
  st.wl = alert ? wlT : st.wl + (wlT - st.wl) * k;
  st.wr = alert ? wrT : st.wr + (wrT - st.wr) * k;
  // 足を叩きつけた瞬間に土煙、アンカーが地面に刺さった瞬間に鋭い火花（下で姿勢を決めたあとに出す）
  const stompNow = [];
  if (alert && !st.stompedL && pL >= STOMP_DOWN) { st.stompedL = true; stompNow.push(rig.leftLeg); }
  if (alert && !st.stompedR && pR >= STOMP_DOWN) { st.stompedR = true; stompNow.push(rig.rightLeg); }
  let anchorNow = alert && !st.sparked && aAnchor >= 0.92;
  if (anchorNow) { st.sparked = true; st.strikeSeq = st.seq; st.strikeN = 0; }
  // 刺さったあと 0.05 秒ごとに 2 回、火花を続けて出す（一瞬で見逃さないように）
  let followUp = false;
  if (alert && st.sparked && (st.strikeN || 0) < 2 && st.seq >= st.strikeSeq + 0.05 * ((st.strikeN || 0) + 1)) { st.strikeN = (st.strikeN || 0) + 1; followUp = true; }

  const a = st.air;
  const legs = [[rig.leftLeg, -1, st.lt, st.ls, HALF_STANCE_STAGGER, st.wl], [rig.rightLeg, 1, st.rt, st.rs, -HALF_STANCE_STAGGER * 0.7, st.wr]];
  let idx = 0;
  let drop = 0;
  // 制動で傾けると、傾ける側（内側）の足は地面より下へ、外側の足は上へずれる。
  // 機体を外側の足の浮いた分だけ下げ、内側の膝をそのぶん深く曲げる（スキーの内脚）。外側の膝も少し曲げる
  const bank = st.brake * (1 - a);
  const footX = 0.32 + COVER_THIGH_LENGTH * Math.sin(STANCE_THIGH_OUT * st.width) + STANCE_SHIN_LENGTH * Math.sin(STANCE_SHIN_OUT * st.width);
  const lift = footX * Math.sin(Math.abs(bank));
  const innerSide = st.brake > 0 ? -1 : 1;   // 傾ける側（右へ滑る → 左へ傾ける → 左足が内側）
  const legLen = COVER_THIGH_LENGTH + STANCE_SHIN_LENGTH;
  const baseBend = 0.18 * bk * (1 - a);   // 両膝を少し曲げて腰を落とす
  const innerBend = Math.acos(THREE.MathUtils.clamp(Math.cos(baseBend) - (2 * lift) / legLen, -1, 1));
  for (const [leg, side, airT, airS, stagger, w] of legs) {
    // 空中の脚の振りは、地上の姿勢（歩き・ブーストの固定の姿勢）と入れ替える。足した分は覚えておき、次の刻みの最初に引く
    const t0 = leg.legPivot.rotation.x, s0 = leg.shinGroup.rotation.x;
    const bend = (side === innerSide ? innerBend : baseBend) + STOMP_THIGH * (side < 0 ? liftL : liftR);
    leg.legPivot.rotation.x = THREE.MathUtils.lerp(t0 + stagger * st.half + bend, airT, a);
    leg.shinGroup.rotation.x = THREE.MathUtils.lerp(s0 - 2 * bend, airS, a);
    st.add[idx++] = leg.legPivot.rotation.x - t0;
    st.add[idx++] = leg.shinGroup.rotation.x - s0;
    leg.legPivot.rotation.z = side * STANCE_THIGH_OUT * w + st.z * a;
    leg.shinGroup.rotation.z = side * (STANCE_SHIN_OUT - STANCE_THIGH_OUT) * w;
    drop += (COVER_THIGH_LENGTH * (1 - Math.cos(STANCE_THIGH_OUT * w)) + STANCE_SHIN_LENGTH * (1 - Math.cos(STANCE_SHIN_OUT * w))) * 0.5;
  }
  // 脚が斜めになって縮む分（左右の平均）＋ 警戒射撃で腰を落とす分（アンカーと一緒に）
  rig.pelvisGroup.position.y -= drop * (1 - a) + ALERT_PELVIS_DROP * aAnchor + legLen * (1 - Math.cos(baseBend)) + STOMP_DIP * dip;
  // 半身: 下半身だけを回し、上半身は照準の向きのまま（updateLegYawPose の向きに重ねる）
  rig.root.rotation.order = 'YXZ';
  rig.root.rotation.y += HALF_STANCE_YAW * st.half;
  rig.torsoPivot.rotation.y -= HALF_STANCE_YAW * st.half;
  // 足を上げるあいだは反対側の足へ体重を移して傾く（左足を上げる → 右へ傾く）
  rig.root.rotation.z = st.bank + bank + STOMP_WEIGHT_BANK * (liftR - liftL);
  rig.root.rotation.x = -st.lean;
  rig.root.position.y -= lift;
  if (stompNow.length || anchorNow || followUp) emitAlertStanceFx(rig, stompNow, anchorNow || followUp, followUp);
}

// 足を叩きつけた土煙・アンカーが刺さった火花（足先・アンカーの先の真下の地面から）
const alertFxTmp = new THREE.Vector3();
function emitAlertStanceFx(rig, stompLegs, anchor, followUp = false) {
  if (worldFxMuted) return;
  rig.root.updateMatrixWorld(true);
  const cx = rig.root.position.x, cz = rig.root.position.z;
  for (const leg of stompLegs) {
    const p = rig.frame ? rig.frame.node[leg === rig.leftLeg ? 'foot_l' : 'foot_r'].getWorldPosition(alertFxTmp) : alertFxTmp.set(0, -STANCE_SHIN_LENGTH, 0).applyMatrix4(leg.shinGroup.matrixWorld);
    const gy = getSupportHeightAt(p.x, p.z, p.y + 0.5);
    const dust = getSurfaceInfoAt(p.x, gy, p.z).dustHex;
    for (let i = 0; i < 5; i++) {
      const th = (i / 5) * Math.PI * 2 + fxRandom();
      spawnBlastDustPuff(p.x, gy + 0.08, p.z, Math.cos(th) * 2.6, 0.5, Math.sin(th) * 2.6, 0.25, 0.9 + fxRandom() * 0.3, 0.5, 0.45 + fxRandom() * 0.2, dust);
    }
  }
  if (anchor) {
    for (const leg of [rig.leftLeg, rig.rightLeg]) {
      if (!leg.anchor) continue;
      const p = alertFxTmp.set(0, -0.25, 0);
      if (rig.frame) rig.frame.node[leg === rig.leftLeg ? 'heel_anchor_l' : 'heel_anchor_r'].getWorldPosition(p);
      else leg.anchor.localToWorld(p);
      const gy = getSupportHeightAt(p.x, p.z, p.y + 0.5);
      spawnAnchorStrike(p.x, gy, p.z, p.x - cx, p.z - cz, followUp);
    }
  }
}
