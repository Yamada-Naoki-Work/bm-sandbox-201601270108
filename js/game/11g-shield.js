// ============================================================================
// 11g-shield.js
// メサイアの HP の2層構造: バリスティックシールド（回復する）とアーマー（m.hp / e.hp。回復しない）
//  - 対象はメサイア（自機・ライバル機・対人VS の相手）。地上の敵メカとドローンは従来の HP だけ
//  - シールド: 機体を包む球（SHIELD_RADIUS）。手足の動きが収まる大きさ。
//      弾を受ける範囲は、機体の被弾の半径（hitRadius）と大きい方。いまの値では機体と同じで、カバー中も変わらない。
//      0 になったときの余ったダメージはアーマーへ通さない。最後の被弾から SHIELD_REGEN_DELAY 秒で回復が始まり、SHIELD_REGEN_TIME 秒で全快する速さで戻る
//  - アーマー: 弾とブレードは、受けた方向（上半身の向きが基準）で倍率が滑らかに変わる。正面 1倍 → 真横 1.5倍 → 背面 3倍（ARMOR_BACK_MUL）
//      爆発・衝突は方向に関係なく 1倍。ブレードはシールドを無視してアーマーに当たる
//  - （正面の盾が割れたときは別。11i の breakShieldGuard）0 になると、SHIELD_PULSE_DELAY 秒で縮んでからパルスを放つ。当たりの半径の SHIELD_PULSE_RADIUS_MUL 倍の球に触れた、
//      本人以外の全ユニット（敵味方を問わない）にダメージと吹き飛ばし。判定はホスト・一人プレイだけ
//  - 長押しから安定射撃モードのあいだは、正面だけの盾になる。近接攻撃も正面なら受け止めて弾き返す（11i-shield-guard.js）
//  - 対人VS: 計算と回復はホストだけ。参加側はスナップショットの値を使う（15b-net-match.js）。演出は値の変化から両方で出す
// 数値は docs/mech-params.md の「シールドとアーマー」
// 主な定義: resetMechDefense, getUnitHitRadius, resolveMechDamage, updateMechShields, releaseShieldPulse, getShieldColor, disposeMechShieldFx
// ============================================================================
'use strict';

// シールドとアーマーを満タンにする（出撃・再出撃）
function resetMechDefense(m) {
  m.shieldMax = MECH_PARAMS.SHIELD_MAX;
  m.shield = m.shieldMax;
  m.shieldDelay = 0;
  m.shieldPulse = 0;   // パルスを放つまでの残り（秒）。0 = 予定なし
  if (m.shieldFx) { m.shieldFx.pulse = -1; m.shieldFx.prev = m.shield; m.shieldFx.flash = 0; m.shieldFx.regen = 0; m.shieldFx.spot = 0; }
}

// 弾を受ける球の半径。u: 敵ユニット（e）か機体（m）。シールドを hitRadius より大きくしたときだけ、シールドの間は広がる（カバー中は広げない）
function getUnitHitRadius(u) {
  const m = u.mech || u;
  if (m.shield > 0 && !isCoverActive(m)) return Math.max(u.hitRadius, MECH_PARAMS.SHIELD_RADIUS);
  return u.hitRadius || 1.2;
}

// アーマーの方向の倍率。dir: 弾の進む向き（水平の単位ベクトル）
function getArmorDirectionMul(m, dir) {
  const h = dir ? Math.hypot(dir.x, dir.z) : 0;
  if (h < 1e-6) return 1;
  const yaw = getMechBodyYaw(m), cos = (dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw)) / h;   // 1 = 真正面から、-1 = 真後ろから
  const t = THREE.MathUtils.clamp((1 - cos) / 2, 0, 1);
  return 1 + (MECH_PARAMS.ARMOR_BACK_MUL - 1) * t * t;
}

// 受けたダメージをシールドとアーマーに分ける。kind: 'bullet'（弾の直撃）・'melee'（ブレード）・'blast'（爆発）・'crash'（衝突）
//   guard: 正面の盾の状態（getShieldGuard）。衝撃でアンカーが外れることがあるので、衝撃を当てる前に調べて渡す
//   返り値 { armor: アーマーに通るダメージ, shield: シールドで受けたか, taken: シールドが受けたダメージ, mul: 方向の倍率 }
function resolveMechDamage(m, dmg, kind, dir, guard = getShieldGuard(m, dir)) {
  const host = !netIsClient();
  if (host && dmg > 0) m.shieldDelay = MECH_PARAMS.SHIELD_REGEN_DELAY;
  if (kind !== 'melee' && m.shield > 0 && guard !== 'OPEN') {
    const taken = guard === 'FRONT' ? dmg * (1 - MECH_PARAMS.SHIELD_GUARD_CUT) : dmg;
    if (host) {
      m.shield = Math.max(0, m.shield - taken);
      if (m.shield <= 0) { if (guard === 'FRONT') breakShieldGuard(m); else m.shieldPulse = SHIELD_PULSE_DELAY; }      // 正面の盾が割れたときは専用の破裂（11i）
    }
    noteShieldHit(m, dir);
    return { armor: 0, shield: true, taken, mul: 1 };
  }
  const mul = kind === 'bullet' || kind === 'melee' ? getArmorDirectionMul(m, dir) : 1;
  return { armor: dmg * mul, shield: false, taken: 0, mul };
}

// ---- 割れたときのパルス ----
const SHIELD_PULSE_DELAY = 0.12;      // 割れてから放つまで＝縮む時間（秒）
const SHIELD_PULSE_LIFT = 4;          // 上向きの速さ（m/秒）。低く鋭く飛ばす
// 速さ 1m/秒あたり何 m 飛ぶか（浮いているあいだ＋着地してからの滑り。止まっているときの実測）
const SHIELD_PULSE_CARRY = { MECH: 0.58, GROUND: 0.32, DRONE: 0.4 };

function getShieldPulseRadius() { return MECH_PARAMS.SHIELD_RADIUS * MECH_PARAMS.SHIELD_PULSE_RADIUS_MUL; }
function getShieldCenter(m) { return new THREE.Vector3(m.pos.x, m.pos.y + MESSIAH_CORE_Y - SHIELD_CENTER_DROP, m.pos.z); }

function releaseShieldPulse(m) {
  const c = getShieldCenter(m), R = getShieldPulseRadius();
  const targets = enemies.filter((e) => e.alive && e.mech !== m);
  if (m !== mech && !mech.isDestroyed) targets.unshift(playerAsTarget);
  for (const t of targets) {
    const body = t.isPlayerTarget ? mech : t.mech || null;
    const at = t.isPlayerTarget ? new THREE.Vector3(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z) : getEnemyCoreCenter(t).clone();
    if (at.distanceTo(c) > R + ((t.isPlayerTarget ? mech : t).hitRadius || 1.2)) continue;   // 球が機体に触れたら当たり
    const dir = new THREE.Vector3(at.x - c.x, 0, at.z - c.z);
    if (dir.lengthSq() < 1e-6) dir.set(-Math.sin(m.yaw), 0, -Math.cos(m.yaw));   // 真上・真下: 割れた機体の正面へ
    dir.normalize();
    const speed = MECH_PARAMS.SHIELD_PULSE_KNOCK / SHIELD_PULSE_CARRY[body ? 'MECH' : t.kind === 'DRONE' ? 'DRONE' : 'GROUND'];
    // 向かってくる勢いは打ち消してから飛ばす（踏ん張っている機体は動かないので、そのまま）
    if (!t.dummy && !(body && isBracedStance(body))) {
      const toward = t.vel.x * dir.x + t.vel.z * dir.z;
      if (toward < 0) { t.vel.x -= dir.x * toward; t.vel.z -= dir.z * toward; }
    }
    netHitScope = m === mech;
    applyDamageToTarget(t, MECH_PARAMS.SHIELD_PULSE_DAMAGE, at, bmHex('sky-300'), speed, dir, c, { mech: m, weapon: null }, 'blast');
    netHitScope = false;
    if (!t.dummy) applyBlastLift(t, speed, SHIELD_PULSE_LIFT);
  }
}

// 1刻みごと: 回復（ホスト・一人プレイ）と演出
function updateMechShields(dt) {
  for (const m of mechs) {
    if (!(m.shieldMax > 0) && !m.shieldFx) continue;
    if (m.shieldPulse > 0) {
      m.shieldPulse -= dt;
      if (m.shieldPulse <= 0) { m.shieldPulse = 0; releaseShieldPulse(m); }
    }
    if (!m.isDestroyed && !netIsClient() && m.shield < m.shieldMax) {
      if (m.shieldDelay > 0) m.shieldDelay = Math.max(0, m.shieldDelay - dt);
      else m.shield = Math.min(m.shieldMax, m.shield + (m.shieldMax / Math.max(0.05, MECH_PARAMS.SHIELD_REGEN_TIME)) * dt);
    }
    updateMechShieldFx(m, dt);
  }
}

// ---------------------------------------------------------------- 見た目
const SHIELD_FLASH_TIME = 0.28;       // 被弾で見える時間（秒）
const SHIELD_FLASH_ALPHA = 0.9;
const SHIELD_REGEN_ALPHA = 0.6;      // 回復中の濃さ
const SHIELD_SHINE = 1.3;             // 球に加算で重ねる輝き（ふだんの球の濃さの何倍）
const SHIELD_AURA = [1.5, 0.85];     // 球のまわりににじむ光: 大きさ（球の何倍）と濃さ
const SHIELD_SPOT_GAIN = 2.0;        // 受けた場所の光の輝度
const SHIELD_LOCAL_ALPHA_MUL = 0.8;  // 自機のシールドは照準に重なるので薄くする
const SHIELD_REGEN_FADE = 0.3;        // 回復が終わってから消えるまで（秒）
const SHIELD_CENTER_DROP = 0.3;       // 球の中心を胴の中心（MESSIAH_CORE_Y）から下げる距離（m）。足先まで入れるため
const SHIELD_FULL_COLOR = 'sky-400';
const SHIELD_EMPTY_COLOR = 'red-500';

// シールド値の割合 → 色（青 → 紫 → 赤へ無段階）
const _shieldA = { h: 0, s: 0, l: 0 }, _shieldB = { h: 0, s: 0, l: 0 }, _shieldColor = new THREE.Color();
new THREE.Color(bmHex(SHIELD_FULL_COLOR)).getHSL(_shieldA);
new THREE.Color(bmHex(SHIELD_EMPTY_COLOR)).getHSL(_shieldB);
if (_shieldB.h < _shieldA.h) _shieldB.h += 1;   // 緑を通らず、紫の側を回る
function getShieldColor(ratio) {
  const t = 1 - THREE.MathUtils.clamp(ratio, 0, 1), mix = THREE.MathUtils.lerp;
  return _shieldColor.setHSL(mix(_shieldA.h, _shieldB.h, t) % 1, mix(_shieldA.s, _shieldB.s, t), mix(_shieldA.l, _shieldB.l, t));
}

// 球の模様: 正面の盾（11i の getShieldGuardTexture）と同じハニカム。六角の実寸を盾とそろえる（SHIELD_HEX_SIZE）
//   球はどこから見ても円なので、カメラを向く板1枚で描く。六角は球の面に沿って並べ、縁へ行くほど詰まって見えるようにする
const SHIELD_HEX_SIZE = 0.21;         // 六角の中心から角まで（球の半径の何倍。盾の六角と同じ約 0.42m）
let shieldTexture = null, shieldSpotTexture = null;
function getShieldTextures() {
  if (shieldTexture) return;
  const N = 512, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), R = N / 2, E = R - 6, s = SHIELD_HEX_SIZE, w = s * Math.sqrt(3), n = Math.ceil(Math.PI / 2 / (s * 1.5)) + 1;
  // 面の塗り: 中は薄く、縁で濃く
  let gr = g.createRadialGradient(R, R, 0, R, R, R);
  for (const [u, a] of [[0, 0.05], [0.6, 0.14], [0.86, 0.3], [0.955, 0.7], [0.975, 0.85], [1, 0]]) gr.addColorStop(u, `rgba(255,255,255,${a})`);
  g.fillStyle = gr;
  g.fillRect(0, 0, N, N);
  // 六角: 正面の点からの角度 d の所を、板の上では sin(d) の距離に置く。1つの六角の右側3辺だけ引く（残りは隣の六角の辺）
  const at = (x, y) => { const d = Math.min(Math.PI / 2, Math.hypot(x, y)), k = d > 1e-6 ? Math.sin(d) / Math.hypot(x, y) : 1; return [R + x * k * E, R + y * k * E]; };
  gr = g.createRadialGradient(R, R, 0, R, R, R);
  for (const [u, a] of [[0, 0.95], [1, 1]]) gr.addColorStop(u, `rgba(255,255,255,${a})`);
  g.strokeStyle = gr; g.lineCap = g.lineJoin = 'round';
  for (let row = -n; row <= n; row++) for (let col = -n; col <= n; col++) {
    const hx = col * w + (row & 1 ? w / 2 : 0), hy = row * s * 1.5, d = Math.hypot(hx, hy);
    if (d > Math.PI / 2 + s) continue;
    g.lineWidth = 2 + 3.6 * Math.max(0, Math.cos(d));      // 斜めに見える縁の線は細く
    g.beginPath();
    for (let k = 0; k <= 3; k++) for (let i = k ? 1 : 0; i <= (k ? 4 : 0); i++) {
      const p = (q) => [hx + s * Math.sin(Math.PI / 3 * q), hy + s * Math.cos(Math.PI / 3 * q)], a = p(Math.max(0, k - 1)), b = p(k), t = i / 4;
      g[k ? 'lineTo' : 'moveTo'](...at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
    }
    g.stroke();
  }
  shieldTexture = new THREE.CanvasTexture(c);
  const c2 = document.createElement('canvas');
  c2.width = c2.height = 64;
  const g2 = c2.getContext('2d'), gr2 = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr2.addColorStop(0, 'rgba(255,255,255,1)');
  gr2.addColorStop(0.35, 'rgba(255,255,255,0.5)');
  gr2.addColorStop(1, 'rgba(255,255,255,0)');
  g2.fillStyle = gr2;
  g2.fillRect(0, 0, 64, 64);
  shieldSpotTexture = new THREE.CanvasTexture(c2);
}

// 球の縁の外へにじむ光（中心は薄く、球の縁でいちばん明るい）。板の大きさは球の SHIELD_AURA[0] 倍
let shieldAuraTexture = null;
function getShieldAuraTexture() {
  if (shieldAuraTexture) return shieldAuraTexture;
  const c = document.createElement('canvas'), g = c.getContext('2d'), e = 1 / SHIELD_AURA[0]; c.width = c.height = 128;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [u, a] of [[0, 0.1], [e * 0.7, 0.2], [e * 0.96, 0.8], [e + (1 - e) * 0.3, 0.34], [e + (1 - e) * 0.65, 0.09], [1, 0]]) gr.addColorStop(u, `rgba(255,255,255,${a})`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return (shieldAuraTexture = new THREE.CanvasTexture(c));
}
// 球（ball）と同じ場所・色で、輝きとにじむ光を重ねる
function syncShieldShine(fx, k = 1) {
  const b = fx.ball, on = b.visible && k > 0.005;
  fx.shine.visible = fx.aura.visible = on;
  if (!on) return;
  for (const sp of [fx.shine, fx.aura]) { sp.position.copy(b.position); sp.material.color.copy(b.material.color); }
  fx.shine.scale.copy(b.scale); fx.aura.scale.copy(b.scale).multiplyScalar(SHIELD_AURA[0]);
  fx.shine.material.opacity = b.material.opacity * SHIELD_SHINE * k * (POST_FX.on ? 0.5 : 1); fx.aura.material.opacity = b.material.opacity * SHIELD_AURA[1] * k * (POST_FX.on ? 0.5 : 1);
}
// まわりを照らす光（空いている光源があるときだけ）
function lightByShield(at, color, radius, gain, life) { if (!worldFxMuted) startExplosionLight(at, radius, { gain, life, spare: true, hot: color.clone().lerp(_shieldWhite, 0.45), cool: color.clone() }); }

// 輝きの板は、描く瞬間だけ球の手前の面まで寄せる（見かけの大きさは同じ）。ハニカムが機体の手前にも見えるように。
//   描くカメラの位置で決めるので、リプレイやベンチマークの視点でもずれない
const _shineAt = new THREE.Vector3(), _shineEye = new THREE.Vector3();
function pullShineToFront(renderer, scene_, cam) {
  _shineAt.setFromMatrixPosition(this.matrixWorld); _shineEye.setFromMatrixPosition(cam.matrixWorld).sub(_shineAt);
  const d = _shineEye.length(), r = this.scale.x / 2, k = 1 - r / d;
  if (!(k > 0.25)) return;      // カメラが球に近すぎるときは、そのまま
  this.matrixWorld.scale(_shineEye.set(k, k, 1));
  this.matrixWorld.setPosition(_shineAt.lerp(_shineEye.setFromMatrixPosition(cam.matrixWorld), 1 - k));
}

function getMechShieldFx(m) {
  if (m.shieldFx) return m.shieldFx;
  getShieldTextures();
  const make = (map, blending) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, opacity: 0, blending }));
    sp.renderOrder = 5;
    sp.visible = false;
    scene.add(sp);
    return sp;
  };
  m.shieldFx = { shine: make(shieldTexture, THREE.AdditiveBlending), aura: make(getShieldAuraTexture(), THREE.AdditiveBlending), ball: make(shieldTexture, THREE.NormalBlending), glow: make(shieldSpotTexture, THREE.AdditiveBlending),
    wave: make(getSonicBoomTexture(), THREE.AdditiveBlending), pulse: -1, pulseAt: new THREE.Vector3(),   // pulse: 割れてからの秒数（-1 = 出ていない）
    prev: m.shield, flash: 0, regen: 0, spot: 0, dir: new THREE.Vector3(0, 0, 1) };
  m.shieldFx.shine.onBeforeRender = pullShineToFront;
  return m.shieldFx;
}

// シールドで受けた: 一瞬見せる。dir: 弾・爆風の進む向き
function noteShieldHit(m, dir) {
  const fx = getMechShieldFx(m);
  fx.flash = SHIELD_FLASH_TIME;
  fx.spot = SHIELD_FLASH_TIME;
  if (m.shield > 0) lightByShield(getShieldCenter(m), getShieldColor(m.shieldMax > 0 ? m.shield / m.shieldMax : 0), 4.2, 0.7, 0.2);
  if (dir && Math.hypot(dir.x, dir.z) > 1e-6) fx.dir.set(-dir.x, 0, -dir.z).normalize();
}

// 割れたときの見た目: 急に縮む（0〜SHIELD_PULSE_DELAY）→ 判定の半径まで一気に広がる → 薄れて散る
const SHIELD_PULSE_GROW = 0.13;       // 広がりきるまで（秒）
const SHIELD_PULSE_FADE = 0.42;       // 放ってから消えるまで（秒）
const SHIELD_COLLAPSE_SIZE = 0.12;    // 縮みきった大きさ（シールドの半径の何倍）
function updateShieldPulseFx(m, fx, dt) {
  const before = fx.pulse, own = m.isLocal ? SHIELD_LOCAL_ALPHA_MUL : 1, r = MECH_PARAMS.SHIELD_RADIUS;
  fx.pulse += dt;
  const { ball, glow, wave } = fx;
  if (fx.pulse < SHIELD_PULSE_DELAY) {   // 縮む: 赤 → 白熱
    const u = fx.pulse / SHIELD_PULSE_DELAY, k = THREE.MathUtils.lerp(1.05, SHIELD_COLLAPSE_SIZE, u * u);
    getShieldColor(0);
    ball.material.color.copy(_shieldColor).lerp(_shieldWhite, u * u);
    ball.material.opacity = 1;
    glow.material.color.copy(ball.material.color);
    glow.material.opacity = (0.3 + 0.7 * u) * fxGain(SHIELD_SPOT_GAIN);
    ball.position.copy(getShieldCenter(m));
    glow.position.copy(ball.position);
    ball.scale.set(r * 2 * k, r * 2 * k, 1);
    glow.scale.set(r * (0.8 + 1.2 * u), r * (0.8 + 1.2 * u), 1);
    ball.visible = glow.visible = true;
    syncShieldShine(fx);
    wave.visible = false;
    return;
  }
  if (before < SHIELD_PULSE_DELAY) {     // 放つ
    fx.pulseAt.copy(getShieldCenter(m));
    playMechSound('shieldPulse', m);
    lightByShield(fx.pulseAt, _shieldBlue, 9, 1.7, 0.45);
    const R = getShieldPulseRadius();
    spawnRadialParticles(fx.pulseAt, R * 5, R * 8, bmHex('sky-300'), 30, 0.5, 0.16, 0.34, 1);    // 弾ける
    spawnRadialParticles(fx.pulseAt, R * 0.8, R * 2.4, bmHex('sky-400'), 44, 0.26, 0.45, 0.9, 1);   // 霧になって残る
    if (netIsClient()) noteShieldPulseOnClient(m, fx.pulseAt, R);
  }
  const t = fx.pulse - SHIELD_PULSE_DELAY, R = getShieldPulseRadius();
  if (t >= SHIELD_PULSE_FADE) {
    fx.pulse = -1;
    ball.visible = glow.visible = wave.visible = false;
    syncShieldShine(fx);
    return;
  }
  const g = 1 - Math.pow(1 - Math.min(1, t / SHIELD_PULSE_GROW), 3), f = 1 - t / SHIELD_PULSE_FADE;
  const size = 2 * THREE.MathUtils.lerp(r * SHIELD_COLLAPSE_SIZE, R, g) * (1 + 0.12 * (1 - f));   // 広がりきったあとも、わずかに膨らみながら薄れる
  for (const sp of [ball, glow, wave]) { sp.position.copy(fx.pulseAt); sp.visible = true; }
  ball.scale.set(size, size, 1);
  ball.material.color.set(bmHex('sky-300')).lerp(_shieldWhite, f * f * 0.7);
  ball.material.opacity = own * 0.85 * f * f;
  syncShieldShine(fx);
  wave.scale.set(size * 1.08, size * 1.08, 1);
  wave.material.color.set(AREA_SONIC_BOOM_COLOR);
  wave.material.opacity = own * f * 1.6;
  const h = Math.max(0, 1 - t / 0.16);
  glow.scale.set(R * 2.2 * (0.5 + 0.5 * g), R * 2.2 * (0.5 + 0.5 * g), 1);
  glow.material.color.copy(_shieldWhite);
  glow.material.opacity = own * h * h * fxGain(SHIELD_SPOT_GAIN);
}
const _shieldWhite = new THREE.Color(1, 1, 1), _shieldBlue = new THREE.Color(bmHex('sky-400'));

// 対人VS の参加側: ダメージと吹き飛びはホストから届く。自分が巻き込まれたときの手応えだけ、ここで出す
function noteShieldPulseOnClient(m, at, R) {
  if (m === mech || mech.isDestroyed) return;
  if (Math.hypot(mech.pos.x - at.x, mech.pos.y + MESSIAH_CORE_Y - at.y, mech.pos.z - at.z) > R + mech.hitRadius) return;
  triggerHitFeedback(MECH_PARAMS.SHIELD_PULSE_KNOCK / SHIELD_PULSE_CARRY.MECH);
}

function updateMechShieldFx(m, dt) {
  const fx = getMechShieldFx(m);
  if (m.isDestroyed) {
    fx.prev = 0; fx.flash = 0; fx.regen = 0; fx.spot = 0;
    updateShieldGuardFx(m, fx, false, 0, dt);
    updateGuardShards(fx.guard, dt, 1);
    if (fx.pulse >= 0) { updateShieldPulseFx(m, fx, dt); return; }   // 割れた直後に撃破されても、パルスは最後まで出す
    fx.ball.visible = fx.glow.visible = fx.wave.visible = false;
    syncShieldShine(fx);
    return;
  }
  const cx = m.pos.x, cy = m.pos.y + MESSIAH_CORE_Y - SHIELD_CENTER_DROP, cz = m.pos.z;
  fx.flash = Math.max(0, fx.flash - dt);
  fx.spot = Math.max(0, fx.spot - dt);
  fx.regen = Math.max(0, fx.regen - dt);
  // 値の変化から出す演出（参加側はスナップショットで値が変わる）
  if (m.shield > fx.prev + 1e-6) fx.regen = SHIELD_REGEN_FADE;
  else if (m.shield < fx.prev - 1e-6) {
    fx.flash = Math.max(fx.flash, SHIELD_FLASH_TIME);
    if (m.shield <= 0) {   // 割れた: 縮んでからパルスを放つ。正面の盾なら、その場で砕ける（11i）
      if (m.guardBroke || (fx.guard && fx.guard.k > 0)) { fx.flash = fx.spot = 0; spawnGuardBreakFx(m, fx); } else fx.pulse = 0;
      if (m.isLocal && !((simTick - m.meleeGuardTick) * SIM_DT < 0.5)) showActionFeedback(tx('fb.shield_down'), bmCss('red-500'));
    }
  }
  m.guardBroke = false;
  fx.prev = m.shield;
  updateGuardShards(fx.guard, dt, m.isLocal ? SHIELD_LOCAL_ALPHA_MUL : 1);
  const guard = updateShieldGuardFx(m, fx, isShieldGuardUp(m) && m.shield > 0 && fx.pulse < 0, Math.max(fx.flash / SHIELD_FLASH_TIME, 0.5 * fx.regen / SHIELD_REGEN_FADE), dt);
  if (fx.pulse >= 0) { fx.flash = fx.spot = 0; updateShieldPulseFx(m, fx, dt); return; }
  fx.wave.visible = false;
  const r = MECH_PARAMS.SHIELD_RADIUS;
  const ratio = m.shieldMax > 0 ? m.shield / m.shieldMax : 0;
  const f = fx.flash / SHIELD_FLASH_TIME;
  const own = m.isLocal ? SHIELD_LOCAL_ALPHA_MUL : 1;
  const alpha = own * Math.max(SHIELD_FLASH_ALPHA * f, SHIELD_REGEN_ALPHA * Math.min(1, fx.regen / SHIELD_REGEN_FADE));
  fx.ball.visible = alpha > 0.005 && !guard;      // 正面の盾が出ているあいだは、全周の球は出さない
  fx.glow.visible = fx.spot > 0;
  if (!fx.ball.visible) syncShieldShine(fx);
  if (!fx.ball.visible && !fx.glow.visible) return;
  const color = guard ? _shieldColor.set(bmHex(SHIELD_GUARD_FX.color)) : getShieldColor(ratio);
  const size = r * 2 * (1 + 0.05 * f);
  fx.ball.position.set(cx, cy, cz);
  fx.ball.scale.set(size, size, 1);
  fx.ball.material.color.copy(color).lerp(_shieldWhite, 0.35 * f * f);      // 受けた瞬間は白く光り、残量の色へ戻る
  fx.ball.material.opacity = alpha;
  if (fx.ball.visible) syncShieldShine(fx);
  const g = fx.spot / SHIELD_FLASH_TIME;
  const gr = r * (guard ? SHIELD_GUARD_FX.size : 0.95);
  fx.glow.position.set(cx + fx.dir.x * gr, cy, cz + fx.dir.z * gr);
  fx.glow.scale.set(r * (0.75 + (1 - g) * 0.6), r * (0.75 + (1 - g) * 0.6), 1);
  fx.glow.material.color.copy(color);
  fx.glow.material.opacity = g * own * fxGain(SHIELD_SPOT_GAIN);
}

// 機体を一覧から外すとき
function disposeMechShieldFx(m) {
  const fx = m.shieldFx;
  if (!fx) return;
  disposeShieldGuardFx(fx);
  for (const sp of [fx.ball, fx.glow, fx.wave, fx.shine, fx.aura]) { scene.remove(sp); sp.material.dispose(); }
  m.shieldFx = null;
}
