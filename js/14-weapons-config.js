// ============================================================================
// 14-weapons-config.js
// 武器定義・装備・チューニング値・トースト表示
// 主な定義: WEAPONS, ARM_WEAPON_POOLS, equippedArms, getHudWeaponName, ENEMY_PROJECTILE_IMPACT_FORCE, ENEMY_GRENADE_SPEC, autoFire, orbitLockCamEnabled, rangeVisEnabled, touchVizEnabled, enemyAttackEnabled, BASE_SWIPE_SENS, tuning, showActionFeedback
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// 各武器のインゲーム表示用名称（アルファベット最大8文字）
const WEAPONS = {
  BL: {
    code: 'BL',
    hudName: 'BLADE',
    name: 'VB-01 プラズマブレード',
    isMelee: true,
    minRange: 0.0,
    maxRange: 10.0,
    lockStartTime: 0.05,
    lockCompletionTime: 0.14,
    lockDuration: 1.20,
    reloadTime: 1.05,
    burstCount: 1,
    burstInterval: 0,
    pellets: 1,
    spread: 0.0,
    totalDamage: 500,
    impactForce: 18.5,
    recoil: 0.45,
    recoilKick: 0,
    bulletSpeed: 0.0,
    color: bmHex('orange-500'),
    cssColor: bmCss('orange-500'),
    cssBg: bmRgba('orange-500', 0.45),
    desc: '0m〜10mの近接ブレード。ロックオン対象が10m以内でタップすると高速突進斬撃を発動。'
  },
  AR: {
    code: 'AR',
    hudName: 'RIFLE3B',
    name: 'M-42 3点バーストアサルト',
    isMelee: false,
    minRange: 5.0,
    maxRange: 150.0,
    lockStartTime: 0.20,
    lockCompletionTime: 0.50,
    lockDuration: 1.60,
    reloadTime: 1.35,
    burstCount: 3,
    burstInterval: 0.08,
    pellets: 1,
    spread: 0.015,
    totalDamage: 165,
    impactForce: 3.2,
    recoil: 0.22,
    recoilKick: 0,
    bulletSpeed: 108.0,
    color: bmHex('sky-400'),
    cssColor: bmCss('sky-400'),
    cssBg: bmRgba('sky-400', 0.42),
    desc: '5m〜150mの3点バーストアサルトライフル。中〜遠距離での移動撃ち・牽制に最適。'
  },
  GR: {
    code: 'GR',
    hudName: 'GRENADE',
    name: 'GM-08 衝撃榴弾ランチャー',
    isMelee: false,
    minRange: 50.0,
    maxRange: 300.0,
    lockStartTime: 0.28,
    lockCompletionTime: 0.62,
    lockDuration: 1.80,
    reloadTime: 3.40,
    burstCount: 1,
    burstInterval: 0,
    pellets: 1,
    spread: 0.025,
    totalDamage: 400,
    impactForce: 115.0,
    recoil: 0.65,
    recoilKick: 0,
    bulletSpeed: 66.0,
    color: bmHex('emerald-400'),
    cssColor: bmCss('emerald-400'),
    cssBg: bmRgba('emerald-400', 0.42),
    desc: '50m〜300mの放物線榴弾。敵榴弾と同一の危険域表示・爆風判定を適用。'
  },
  SG: {
    code: 'SG',
    hudName: 'SHOTGUN8',
    name: 'SG-12 8連散弾ショットガン',
    isMelee: false,
    minRange: 0.0,
    maxRange: 40.0,
    lockStartTime: 0.08,
    lockCompletionTime: 0.28,
    lockDuration: 1.10,
    reloadTime: 1.60,
    burstCount: 1,
    burstInterval: 0,
    pellets: 8,
    spread: 0.11,
    totalDamage: 340,
    impactForce: 4.5,
    recoil: 0.68,
    recoilKick: 0,
    bulletSpeed: 94.0,
    color: bmHex('amber-500'),
    cssColor: bmCss('amber-500'),
    cssBg: bmRgba('amber-500', 0.45),
    desc: '0m〜40mの近距離特化。高速ロックから8発の散弾を一斉発射。'
  },
  ATR: {
    code: 'ATR',
    hudName: 'HVY',
    name: 'ATR-99 対戦車重ライフル',
    isMelee: false,
    minRange: 15.0,
    maxRange: 210.0,
    lockStartTime: 0.45,
    lockCompletionTime: 0.90,
    lockDuration: 3.20,
    reloadTime: 2.65,
    burstCount: 1,
    burstInterval: 0,
    pellets: 1,
    spread: 0.002,
    totalDamage: 480,
    impactForce: 19.0,
    recoil: 1.05,
    recoilKick: 27.5,
    bulletSpeed: 190.0,
    color: bmHex('rose-500'),
    cssColor: bmCss('rose-400'),
    cssBg: bmRgba('rose-500', 0.45),
    desc: '15m〜210mの長射程対戦車重ライフル。発射時にダッシュと同等の後方ノックバック慣性が発生。'
  }
};

const ARM_WEAPON_POOLS = {
  LEFT: ['BL', 'AR', 'GR'],
  RIGHT: ['AR', 'SG', 'ATR']
};

const equippedArms = {
  LEFT: 'BL',
  RIGHT: 'AR'
};

function getHudWeaponName(weaponKey) {
  const w = WEAPONS[weaponKey];
  if (!w) return 'NONE';
  return String(w.hudName || weaponKey).toUpperCase().slice(0, 8);
}

const ENEMY_PROJECTILE_IMPACT_FORCE = 6.5;

const ENEMY_GRENADE_SPEC = {
  minRange: 50.0,
  maxRange: 300.0,
  blastRadius: 8.4,
  flightTime: 2.35,
  arcHeight: 16.0,
  reloadTime: 20.6,
  damage: 240,
  impactForce: 115.0,
  flashLeadTime: 1.0
};

let autoFire = true;
let orbitLockCamEnabled = true;
let rangeVisEnabled = true;
let touchVizEnabled = true;
let enemyAttackEnabled = true;
const BASE_SWIPE_SENS = 0.0042;
const tuning = {
  cameraTurnSpeed: 2.0,
  groundDragFactor: 1.0,
  boostPowerScale: 1.0,
  orbitTrackSpeed: 1.0,
  cameraDistance: 11.2,
  springStiffness: 28.0
};

function showActionFeedback(msg, accentColor = bmCss('sky-400')) {
  if (!actionToast) return;
  actionToast.textContent = msg;
  actionToast.style.borderLeftColor = accentColor;
}
