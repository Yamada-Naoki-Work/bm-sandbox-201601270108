// ============================================================================
// 11g-shield.js
// メサイアの HP の2層構造: バリスティックシールド（回復する）とアーマー（m.hp / e.hp。回復しない）
//  - 対象はメサイア（自機・ライバル機・対人VS の相手）。地上の敵メカとドローンは従来の HP だけ
//  - シールド: 機体を包む球（SHIELD_RADIUS）。手足の動きが収まり、腕の銃の銃口は外へ突き出る大きさ。
//      弾を受ける範囲は、機体の被弾の半径（hitRadius）と大きい方。いまの値では機体と同じで、カバー中も変わらない。
//      0 になったときの余ったダメージはアーマーへ通さない。最後の被弾から SHIELD_REGEN_DELAY 秒で回復が始まり、SHIELD_REGEN_TIME 秒で全快する速さで戻る
//  - アーマー: 弾とブレードは、受けた方向（上半身の向きが基準）で倍率が滑らかに変わる。正面 1倍 → 真横 1.5倍 → 背面 3倍（ARMOR_BACK_MUL）
//      爆発・衝突は方向に関係なく 1倍。ブレードはシールドを無視してアーマーに当たる
//  - 対人VS: 計算と回復はホストだけ。参加側はスナップショットの値を使う（15b-net-match.js）。演出は値の変化から両方で出す
// 数値は docs/mech-params.md の「シールドとアーマー」
// 主な定義: resetMechDefense, getUnitHitRadius, resolveMechDamage, updateMechShields, getShieldColor, disposeMechShieldFx
// ============================================================================
'use strict';

// シールドとアーマーを満タンにする（出撃・再出撃）
function resetMechDefense(m) {
  m.shieldMax = MECH_PARAMS.SHIELD_MAX;
  m.shield = m.shieldMax;
  m.shieldDelay = 0;
  if (m.shieldFx) { m.shieldFx.prev = m.shield; m.shieldFx.flash = 0; m.shieldFx.regen = 0; m.shieldFx.spot = 0; }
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
  const cos = (dir.x * Math.sin(m.yaw) + dir.z * Math.cos(m.yaw)) / h;   // 1 = 真正面から、-1 = 真後ろから
  const t = THREE.MathUtils.clamp((1 - cos) / 2, 0, 1);
  return 1 + (MECH_PARAMS.ARMOR_BACK_MUL - 1) * t * t;
}

// 受けたダメージをシールドとアーマーに分ける。kind: 'bullet'（弾の直撃）・'melee'（ブレード）・'blast'（爆発）・'crash'（衝突）
//   返り値 { armor: アーマーに通るダメージ, shield: シールドで受けたか, mul: 方向の倍率 }
function resolveMechDamage(m, dmg, kind, dir) {
  const host = !netIsClient();
  if (host && dmg > 0) m.shieldDelay = MECH_PARAMS.SHIELD_REGEN_DELAY;
  if (kind !== 'melee' && m.shield > 0) {
    if (host) m.shield = Math.max(0, m.shield - dmg);
    noteShieldHit(m, dir);
    return { armor: 0, shield: true, mul: 1 };
  }
  const mul = kind === 'bullet' || kind === 'melee' ? getArmorDirectionMul(m, dir) : 1;
  return { armor: dmg * mul, shield: false, mul };
}

// 1刻みごと: 回復（ホスト・一人プレイ）と演出
function updateMechShields(dt) {
  for (const m of mechs) {
    if (!(m.shieldMax > 0) && !m.shieldFx) continue;
    if (!m.isDestroyed && !netIsClient() && m.shield < m.shieldMax) {
      if (m.shieldDelay > 0) m.shieldDelay = Math.max(0, m.shieldDelay - dt);
      else m.shield = Math.min(m.shieldMax, m.shield + (m.shieldMax / Math.max(0.05, MECH_PARAMS.SHIELD_REGEN_TIME)) * dt);
    }
    updateMechShieldFx(m, dt);
  }
}

// ---------------------------------------------------------------- 見た目
const SHIELD_FLASH_TIME = 0.28;       // 被弾で見える時間（秒）
const SHIELD_FLASH_ALPHA = 0.5;
const SHIELD_REGEN_ALPHA = 0.26;      // 回復中の濃さ
const SHIELD_LOCAL_ALPHA_MUL = 0.55;  // 自機のシールドは照準に重なるので薄くする
const SHIELD_REGEN_FADE = 0.3;        // 回復が終わってから消えるまで（秒）
const SHIELD_CENTER_DROP = 0.2;       // 球の中心を胴の中心（TORSO_CORE_Y）から下げる距離（m）。足先まで入れるため
const SHIELD_CENTER_BACK = 0.15;       // 球の中心を背中側へずらす距離（m）。背中の噴射口まで入れ、左右の銃口を前へ出すため
const SHIELD_HEIGHT_MUL = 1.22;       // 縦の伸び。横幅は銃口が出る大きさのまま、頭と足を入れる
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

// 球の模様（縁ほど濃い輪＋六角の網目）。球はどこから見ても円なので、カメラを向く板1枚で描く
let shieldTexture = null, shieldSpotTexture = null;
function getShieldTextures() {
  if (shieldTexture) return;
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d'), R = N / 2;
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = 1.2;
  const s = 15, w = s * Math.sqrt(3);
  for (let row = -1; row * s * 1.5 < N + s; row++) {
    for (let col = -1; col * w < N + w; col++) {
      const hx = col * w + (row & 1 ? w / 2 : 0), hy = row * s * 1.5;
      g.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = Math.PI / 3 * k + Math.PI / 6;
        g[k ? 'lineTo' : 'moveTo'](hx + s * Math.cos(a), hy + s * Math.sin(a));
      }
      g.closePath();
      g.stroke();
    }
  }
  // 網目は中心で薄く、縁で濃く
  g.globalCompositeOperation = 'destination-in';
  let gr = g.createRadialGradient(R, R, 0, R, R, R);
  gr.addColorStop(0, 'rgba(255,255,255,0.12)');
  gr.addColorStop(0.7, 'rgba(255,255,255,0.4)');
  gr.addColorStop(0.97, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, N, N);
  g.globalCompositeOperation = 'source-over';
  gr = g.createRadialGradient(R, R, 0, R, R, R);
  gr.addColorStop(0, 'rgba(255,255,255,0.05)');
  gr.addColorStop(0.75, 'rgba(255,255,255,0.14)');
  gr.addColorStop(0.95, 'rgba(255,255,255,0.8)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, N, N);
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
  m.shieldFx = { ball: make(shieldTexture, THREE.NormalBlending), glow: make(shieldSpotTexture, THREE.AdditiveBlending),
    prev: m.shield, flash: 0, regen: 0, spot: 0, dir: new THREE.Vector3(0, 0, 1) };
  return m.shieldFx;
}

// シールドで受けた: 一瞬見せる。dir: 弾・爆風の進む向き
function noteShieldHit(m, dir) {
  const fx = getMechShieldFx(m);
  fx.flash = SHIELD_FLASH_TIME;
  fx.spot = SHIELD_FLASH_TIME;
  if (dir && Math.hypot(dir.x, dir.z) > 1e-6) fx.dir.set(-dir.x, 0, -dir.z).normalize();
}

function updateMechShieldFx(m, dt) {
  const fx = getMechShieldFx(m);
  if (m.isDestroyed) {
    fx.prev = 0; fx.flash = 0; fx.regen = 0; fx.spot = 0;
    fx.ball.visible = fx.glow.visible = false;
    return;
  }
  const cx = m.pos.x + Math.sin(m.yaw) * SHIELD_CENTER_BACK, cy = m.pos.y + TORSO_CORE_Y - SHIELD_CENTER_DROP, cz = m.pos.z + Math.cos(m.yaw) * SHIELD_CENTER_BACK;
  fx.flash = Math.max(0, fx.flash - dt);
  fx.spot = Math.max(0, fx.spot - dt);
  fx.regen = Math.max(0, fx.regen - dt);
  // 値の変化から出す演出（参加側はスナップショットで値が変わる）
  if (m.shield > fx.prev + 1e-6) fx.regen = SHIELD_REGEN_FADE;
  else if (m.shield < fx.prev - 1e-6) {
    fx.flash = Math.max(fx.flash, SHIELD_FLASH_TIME);
    if (m.shield <= 0) {   // 割れた: 赤い破片が散る
      const at = new THREE.Vector3(cx, cy, cz);
      spawnRadialParticles(at, 6, 13, bmHex(SHIELD_EMPTY_COLOR), 22, 1.4, 0.22, 0.42, 1);
      if (m.isLocal) showActionFeedback(tx('fb.shield_down'), bmCss('red-500'));
    }
  }
  fx.prev = m.shield;
  const r = MECH_PARAMS.SHIELD_RADIUS;
  const ratio = m.shieldMax > 0 ? m.shield / m.shieldMax : 0;
  const f = fx.flash / SHIELD_FLASH_TIME;
  const own = m.isLocal ? SHIELD_LOCAL_ALPHA_MUL : 1;
  const alpha = own * Math.max(SHIELD_FLASH_ALPHA * f, SHIELD_REGEN_ALPHA * Math.min(1, fx.regen / SHIELD_REGEN_FADE));
  fx.ball.visible = alpha > 0.005;
  fx.glow.visible = fx.spot > 0;
  if (!fx.ball.visible && !fx.glow.visible) return;
  const color = getShieldColor(ratio);
  const size = r * 2 * (1 + 0.05 * f);
  fx.ball.position.set(cx, cy, cz);
  fx.ball.scale.set(size, size * SHIELD_HEIGHT_MUL, 1);
  fx.ball.material.color.copy(color);
  fx.ball.material.opacity = alpha;
  const g = fx.spot / SHIELD_FLASH_TIME;
  fx.glow.position.set(cx + fx.dir.x * r * 0.95, cy, cz + fx.dir.z * r * 0.95);
  fx.glow.scale.set(r * (0.75 + (1 - g) * 0.6), r * (0.75 + (1 - g) * 0.6), 1);
  fx.glow.material.color.copy(color);
  fx.glow.material.opacity = 0.8 * g * own;
}

// 機体を一覧から外すとき
function disposeMechShieldFx(m) {
  const fx = m.shieldFx;
  if (!fx) return;
  for (const sp of [fx.ball, fx.glow]) { scene.remove(sp); sp.material.dispose(); }
  m.shieldFx = null;
}
