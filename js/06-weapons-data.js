// ============================================================================
// 06-weapons-data.js  【自動生成ファイル。直接編集しないでください】
// 元データ: docs/weapons.md の表。変更はそちらを編集し、`python build.py` を実行します（このファイルが作り直されます）。
// 主な定義: WEAPONS, ARM_WEAPON_POOLS, equippedArms, ENEMY_PROJECTILE_IMPACT_FORCE, ENEMY_GRENADE_SPEC
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は index.html の <script>）。
// ============================================================================
'use strict';

// 各武器のインゲーム表示用名称（アルファベット最大8文字）
const WEAPONS = {
  BL: {
    code: 'BL',
    hudName: 'BLADE',
    name: 'VB-01 プラズマブレード',
    isMelee: true,
    minRange: 0,
    maxRange: 25,
    lockStartTime: 0.05,
    lockCompletionTime: 0.14,
    lockDuration: 1.2,
    reloadTime: 1.05,
    burstCount: 1,
    burstInterval: 0,
    pellets: 1,
    spread: 0,
    totalDamage: 500,
    impactForce: 18.5,
    recoil: 0.45,
    recoilKick: 0,
    vibrate: 0,
    bulletSpeed: 0,
    color: bmHex('orange-500'),
    cssColor: bmCss('orange-500'),
    cssBg: bmRgba('orange-500', 0.45),
    desc: '0m〜25mの近接ブレード。ロックオン対象が25m以内でタップすると高速突進斬撃を発動。'
  },
  AR: {
    code: 'AR',
    hudName: '3BURST',
    name: 'M-42 3点バーストアサルト',
    isMelee: false,
    minRange: 5,
    maxRange: 150,
    lockStartTime: 0.2,
    lockCompletionTime: 0.5,
    lockDuration: 1.6,
    reloadTime: 0.40,
    burstCount: 3,
    burstInterval: 0.08,
    pellets: 1,
    spread: 0.015,
    totalDamage: 200,
    impactForce: 3.2,
    recoil: 0.22,
    recoilKick: 0.5,
    vibrate: 18,
    bulletSpeed: 108,
    color: bmHex('sky-400'),
    cssColor: bmCss('sky-400'),
    cssBg: bmRgba('sky-400', 0.45),
    desc: '5m〜150mの3点バーストアサルトライフル。中〜遠距離での移動撃ち・牽制に最適。'
  },
  GR: {
    code: 'GR',
    hudName: 'GRENADE',
    name: 'GM-08 衝撃榴弾ランチャー',
    isMelee: false,
    minRange: 40,
    maxRange: 300,
    lockStartTime: 0.28,
    lockCompletionTime: 0.62,
    lockDuration: 1.8,
    reloadTime: 3.4,
    burstCount: 1,
    burstInterval: 0,
    pellets: 1,
    spread: 0.025,
    totalDamage: 300,
    impactForce: 115,
    recoil: 0.65,
    recoilKick: 0.5,
    vibrate: 45,
    bulletSpeed: 66,
    color: bmHex('emerald-400'),
    cssColor: bmCss('emerald-400'),
    cssBg: bmRgba('emerald-400', 0.45),
    desc: '50m〜300mの放物線榴弾。敵榴弾と同一の危険域表示・爆風判定を適用。'
  },
  SG: {
    code: 'SG',
    hudName: 'SHOTGUN',
    name: 'SG-12 8連散弾ショットガン',
    isMelee: false,
    minRange: 0,
    maxRange: 40,
    lockStartTime: 0.08,
    lockCompletionTime: 0.28,
    lockDuration: 1.1,
    reloadTime: 1.6,
    burstCount: 1,
    burstInterval: 0,
    pellets: 8,
    spread: 0.11,
    totalDamage: 400,
    impactForce: 4.5,
    recoil: 0.68,
    recoilKick: 1,
    vibrate: 60,
    bulletSpeed: 94,
    color: bmHex('amber-500'),
    cssColor: bmCss('amber-500'),
    cssBg: bmRgba('amber-500', 0.45),
    desc: '0m〜40mの近距離特化。高速ロックから8発の散弾を一斉発射。'
  },
  ATR: {
    code: 'ATR',
    hudName: 'CANNON',
    name: 'ATR-99 対戦車重ライフル',
    isMelee: false,
    minRange: 15,
    maxRange: 210,
    lockStartTime: 0.45,
    lockCompletionTime: 0.9,
    lockDuration: 3.2,
    reloadTime: 2.65,
    burstCount: 1,
    burstInterval: 0,
    pellets: 1,
    spread: 0.002,
    totalDamage: 500,
    impactForce: 19,
    recoil: 1.05,
    recoilKick: 27.5,
    vibrate: 90,
    bulletSpeed: 190,
    color: bmHex('rose-500'),
    cssColor: bmCss('rose-400'),
    cssBg: bmRgba('rose-500', 0.45),
    desc: '15m〜210mの長射程対戦車重ライフル。発射時にダッシュと同等の後方ノックバック慣性が発生。'
  },
  PB: {
    code: 'PB',
    hudName: 'PILE',
    name: 'PB-06 パイルバンカー',
    isMelee: true,
    minRange: 0,
    maxRange: 8,
    lockStartTime: 0.05,
    lockCompletionTime: 0.14,
    lockDuration: 1.2,
    reloadTime: 2.6,
    burstCount: 1,
    burstInterval: 0,
    pellets: 1,
    spread: 0,
    totalDamage: 700,
    impactForce: 60,
    recoil: 0.8,
    recoilKick: 0,
    vibrate: 80,
    bulletSpeed: 0,
    color: bmHex('violet-400'),
    cssColor: bmCss('violet-400'),
    cssBg: bmRgba('violet-400', 0.45),
    desc: '0m〜8mの近接パイルバンカー。ロックオン対象が8m以内でタップすると踏み込み、少し遅れて杭を打ち込む。ブレードより重い一撃と強い吹き飛ばし、長い再装填。数値は仮。'
  }
};

const ARM_WEAPON_POOLS = {
  LEFT: ['BL', 'AR', 'GR', 'PB'],
  RIGHT: ['SG', 'AR', 'ATR']
};

const equippedArms = {
  LEFT: 'BL',
  RIGHT: 'AR'
};

// 武器の一覧の各項目の説明（docs/weapons.md の表の左の列。パラメータエディタが表示に使う）
const WEAPON_PARAM_LABELS = {
  hudName: 'HUD表示名（8文字以内）',
  name: '名称',
  isMelee: '近接か（はい／いいえ）',
  minRange: '最小射程（m）',
  maxRange: '最大射程（m）',
  lockStartTime: 'ロック開始（秒）',
  lockCompletionTime: 'ロック完了（秒）',
  lockDuration: '照準合わせ時間（秒）',
  reloadTime: 'リロード（秒）',
  burstCount: 'バースト数',
  burstInterval: 'バースト間隔（秒）',
  pellets: '1射の弾数',
  spread: '拡散',
  totalDamage: '総ダメージ',
  impactForce: '衝撃',
  recoil: '反動時間（秒）',
  recoilKick: '反動ノックバック',
  vibrate: '発射時の振動（ミリ秒）',
  bulletSpeed: '弾速',
  color: '3D色',
  cssColor: 'HUD文字色',
  cssBg: 'HUD背景色（色名 / 不透明度）'
};

const ENEMY_PROJECTILE_IMPACT_FORCE = 6.5;

const ENEMY_GRENADE_SPEC = {
  minRange: 50,
  maxRange: 300,
  blastRadius: 8.4,
  flightTime: 2.35,
  arcHeight: 16,
  reloadTime: 40.6,
  damage: 240,
  impactForce: 115,
  flashLeadTime: 1
};
