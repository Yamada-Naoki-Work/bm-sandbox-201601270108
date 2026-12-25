// ============================================================================
// 06b-mech-params-data.js  【自動生成ファイル。直接編集しないでください】
// 元データ: docs/mech-params.md の表。変更はそちらを編集し、`python build.py` を実行します（このファイルが作り直されます）。
// 主な定義: MECH_PARAMS（ゲームが読む値。パラメータエディタが書き換える）, MECH_PARAMS_DEFAULTS, MECH_PARAM_GROUPS
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は index.html の <script>）。
// ============================================================================
'use strict';

const MECH_PARAMS = {
  TAP_BOOST_COST: 16,
  TAP_BOOST_SPEED: 27.5,
  REBOOST_SPEED: 31.5,
  LOW_HOP_SPEED: 5,
  MELEE_COST: 18,
  MELEE_DASH_MAX_SPEED: 80,
  MELEE_MISS_SPEED: 30,
  MELEE_STOP_DIST: 3,
  MELEE_WINDUP: 0.4,
  MELEE_REACH: 3.1,
  MELEE_HIT_WIDTH: 0.35,
  MELEE_HIT_STOP: 0.1,
  SLIDE_COST: 15,
  SLIDE_SPEED: 26.5,
  CUTBACK_SPEED: 20.5,
  JUMP_COST: 18,
  JUMP_UP_SPEED: 14.8,
  JUMP_FWD_SPEED: 8.5,
  BRAKE_COST: 10,
  BRAKE_MIN_FWD_SPEED: 13.5,
  BRAKE_KEEP: 0.14,
  BACK_COST: 16,
  BACK_SPEED: 30,
  CHAIN_BACK_SPEED: 35,
  MECH_GRAVITY: 28,
  GROUND_DRAG: 2.4,
  SLIDE_DRAG: 2.65,
  BOOST_DRAG: 1.05,
  BRAKE_DRAG: 7.5,
  AIR_DRAG: 0.55,
  AIR_DASH_DRAG: 0.35,
  RETRO_BRAKE_RATE: 2.1,
  CATAPULT_POWER: 1.5,
  CATAPULT_SKID_DECEL: 28,
  BOOST_REGEN_GROUND: 28,
  BOOST_REGEN_AIR: 10,
  OVERHEAT_RECOVER_GROUND: 26,
  OVERHEAT_RECOVER_AIR: 18,
  OVERHEAT_THRUST_MUL: 0.3,
  STABLE_BURST_ENTER_SPEED: 1.2,
  STABLE_BURST_SETTLE_TIME: 0.12,
  STABLE_BURST_DEPLOY_TIME: 0.28,
  STABLE_BURST_GROUND_DRAG: 14,
  STABLE_BURST_AIM_SPEED_MUL: 2,
  STABLE_BURST_SPREAD_MUL: 0.5,
  STABLE_BURST_TURN_LIMIT: 45,
  BRACED_IMPACT_THRESHOLD: 25,
  COVER_CONTACT_MARGIN: 0.3,
  COVER_LOST_GRACE: 0.15,
  COVER_AIM_TIME_MUL: 1.5,
  COVER_SPREAD_MUL: 1.1,
  COVER_POP_TIME: 0.4,
  COVER_SNAP_RANGE: 2.5,
  VAULT_CLIMB_TIME: 0.26,
  VAULT_HOP_SPEED: 2.5,
  VAULT_BACK_SPEED: 10,
  MELEE_CAM_TURN: 150,
  MELEE_CAM_PITCH: 40,
  MELEE_CAM_DOLLY: 16,
  CAM_JUMP_TIME_V: 0.25,
  CAM_JUMP_TIME_H: 0.12,
  CAM_JUMP_MAX: 1.5,
  STEP_LIFT_TIME: 0.12,
  CROUCH_RECOVER_TIME: 0.35,
  LAND_CROUCH_MIN_SPEED: 8,
  LAND_CROUCH_FULL_SPEED: 30,
  HALF_STANCE_FADE_SPEED: 20,
  BRAKE_BANK_MAX: 0.42,
  BRAKE_BANK_FULL_DECEL: 45,
  KNOCKDOWN_FORCE: 45,
  KNOCKDOWN_SPEED: 13,
  KNOCKDOWN_LIFT: 8.5,
  KNOCKDOWN_SLIDE_DECEL: 14,
  KNOCKDOWN_CANCEL: 0.95,
  FATAL_IMPACT_MUL: 2,
  FATAL_BLOW_SPEED: 17,
  FATAL_ROLL_DECEL: 4,
  FATAL_SLIDE_FORCE: 8,
  FATAL_SLIDE_SPEED: 15,
  FATAL_SLIDE_DECEL: 6,
  FATAL_KNEEL_DECEL: 8,
  CRASH_EXT_RATIO: 0.5,
  CRASH_MIN_SPEED: 12,
  CRASH_DAMAGE_BASE: 40,
  CRASH_DAMAGE_PER_SPEED: 8,
  SEARCH_RANGE: 300,
  ARMOR_MAX: 800,
  ARMOR_BACK_MUL: 3,
  SHIELD_MAX: 400,
  SHIELD_RADIUS: 2,
  SHIELD_REGEN_DELAY: 4,
  SHIELD_REGEN_TIME: 1.5,
  SHIELD_GUARD_ANGLE: 45,
  SHIELD_GUARD_SIZE: 1.69,
  SHIELD_GUARD_CUT: 0.666,
  GUARD_BREAK_RANGE: 7,
  GUARD_BREAK_SPEED: 24,
  GUARD_BREAK_LIFT: 9,
  SHIELD_PULSE_RADIUS_MUL: 2,
  SHIELD_PULSE_DAMAGE: 100,
  SHIELD_PULSE_KNOCK: 4,
  CAR_BLAST_RADIUS: 3.5,
  CAR_BLAST_DAMAGE: 60,
  CAR_BLAST_IMPACT: 6,
  RIVAL_DODGE_CHANCE: 0.65,
  RIVAL_REACT_MIN: 0.13,
  RIVAL_REACT_MAX: 0.27,
  RIVAL_SWAP_MIN: 3,
  RIVAL_SWAP_MAX: 6
};

// docs/mech-params.md の値（パラメータエディタの「初期値に戻す」と書き出しの基準）
const MECH_PARAMS_DEFAULTS = Object.freeze({ ...MECH_PARAMS });

// 表の見出しと各項目の説明（パラメータエディタが表示・書き出しに使う）
const MECH_PARAM_GROUPS = [
  { title: '前ブースト（タップ）', items: [
    { key: 'TAP_BOOST_COST', label: 'ブースト消費' },
    { key: 'TAP_BOOST_SPEED', label: '前ブーストの速さ（m/秒）' },
    { key: 'REBOOST_SPEED', label: '再加速の速さ（ブースト中のタップ、m/秒）' },
    { key: 'LOW_HOP_SPEED', label: '地上での小ジャンプの上向きの速さ（m/秒）' }
  ] },
  { title: '近接攻撃（ブレード・パイルバンカーの踏み込み）', items: [
    { key: 'MELEE_COST', label: 'ブースト消費' },
    { key: 'MELEE_DASH_MAX_SPEED', label: '突進の速さの上限（m/秒）' },
    { key: 'MELEE_MISS_SPEED', label: '空振りしたあとに残る速さの上限（m/秒。大きいほど遠くまで滑り抜ける）' },
    { key: 'MELEE_STOP_DIST', label: '踏み込みの間合い（刃が届く瞬間の、相手までの水平距離のめやす、m）' },
    { key: 'MELEE_WINDUP', label: 'ブレードのタップから刃が届き始めるまで（秒。長いほど避けやすい。動きも、ほかの近接武器も同じ割合で伸び縮みする）' },
    { key: 'MELEE_REACH', label: '刃が前へ届く距離（機体の中心から、m）' },
    { key: 'MELEE_HIT_WIDTH', label: '刃が横へ届く幅（片側、m。これに相手の半径が加わる）' },
    { key: 'MELEE_HIT_STOP', label: 'ヒットストップ: 当たったとき、攻撃した機体だけが止まる長さ（秒。杭は1.4倍、連続技の続きは1.3倍。0 で無し）' }
  ] },
  { title: 'フリック', items: [
    { key: 'SLIDE_COST', label: 'スライドのブースト消費' },
    { key: 'SLIDE_SPEED', label: 'スライドの速さ（m/秒）' },
    { key: 'CUTBACK_SPEED', label: '切り返しの速さ（m/秒）' },
    { key: 'JUMP_COST', label: 'ジャンプのブースト消費' },
    { key: 'JUMP_UP_SPEED', label: 'ジャンプの上向きの速さ（m/秒）' },
    { key: 'JUMP_FWD_SPEED', label: 'ジャンプの前向きの速さ（m/秒）' },
    { key: 'BRAKE_COST', label: '急ブレーキのブースト消費' },
    { key: 'BRAKE_MIN_FWD_SPEED', label: '急ブレーキになる前進の速さ（m/秒。これより遅いと後退）' },
    { key: 'BRAKE_KEEP', label: '急ブレーキで残す速さの割合' },
    { key: 'BACK_COST', label: '後退のブースト消費' },
    { key: 'BACK_SPEED', label: '後退の速さ（m/秒）' },
    { key: 'CHAIN_BACK_SPEED', label: '連続後退の速さ（m/秒）' }
  ] },
  { title: '重力と抵抗', items: [
    { key: 'MECH_GRAVITY', label: '機体にかかる重力（m/秒²）' },
    { key: 'GROUND_DRAG', label: '地上の抵抗（/秒。設定の「地上慣性」が掛かる）' },
    { key: 'SLIDE_DRAG', label: '地上のスライド中の抵抗（/秒）' },
    { key: 'BOOST_DRAG', label: '地上のブースト・近接中の抵抗（/秒）' },
    { key: 'BRAKE_DRAG', label: '地上の急ブレーキ中の抵抗（/秒）' },
    { key: 'AIR_DRAG', label: '空中の抵抗（/秒）' },
    { key: 'AIR_DASH_DRAG', label: '空中のブースト・スライド・ジャンプ中の抵抗（/秒）' },
    { key: 'RETRO_BRAKE_RATE', label: '逆噴射（ロングタップ）の減速の強さ（/秒）' }
  ] },
  { title: 'カタパルト射出', items: [
    { key: 'CATAPULT_POWER', label: '射出の強さの倍率（1 で出撃地点にちょうど着地する速さ）' },
    { key: 'CATAPULT_SKID_DECEL', label: '着地後の滑りの減速（m/秒²。小さいほど長く滑る）' }
  ] },
  { title: 'ブーストゲージ', items: [
    { key: 'BOOST_REGEN_GROUND', label: '地上での回復（/秒）' },
    { key: 'BOOST_REGEN_AIR', label: '空中での回復（/秒）' },
    { key: 'OVERHEAT_RECOVER_GROUND', label: 'オーバーヒート中の地上での回復（/秒）' },
    { key: 'OVERHEAT_RECOVER_AIR', label: 'オーバーヒート中の空中での回復（/秒）' },
    { key: 'OVERHEAT_THRUST_MUL', label: 'オーバーヒート中の推力の倍率' }
  ] },
  { title: '安定射撃モード', items: [
    { key: 'STABLE_BURST_ENTER_SPEED', label: '入れる水平の速さ（m/秒未満）' },
    { key: 'STABLE_BURST_SETTLE_TIME', label: 'その速さが続く時間（秒）' },
    { key: 'STABLE_BURST_DEPLOY_TIME', label: 'アンカーの打ち込み時間（秒）' },
    { key: 'STABLE_BURST_GROUND_DRAG', label: '固定中の地面の抵抗（/秒）' },
    { key: 'STABLE_BURST_AIM_SPEED_MUL', label: '固定中の照準合わせの速さの倍率' },
    { key: 'STABLE_BURST_SPREAD_MUL', label: '固定中の弾のばらつきの倍率' },
    { key: 'STABLE_BURST_TURN_LIMIT', label: '上半身が回る範囲（下半身の正面から上下左右の角度）' },
    { key: 'BRACED_IMPACT_THRESHOLD', label: '踏ん張りで無効にする衝撃（これ未満）' }
  ] },
  { title: 'カバー', items: [
    { key: 'COVER_CONTACT_MARGIN', label: '遮蔽物に接触とみなす距離（m）' },
    { key: 'COVER_LOST_GRACE', label: '接触が途切れて解けるまで（秒）' },
    { key: 'COVER_AIM_TIME_MUL', label: 'カバー中の照準時間の倍率' },
    { key: 'COVER_SPREAD_MUL', label: 'カバー中の弾のばらつきの倍率' },
    { key: 'COVER_POP_TIME', label: '撃つときに立ち上がる時間（秒）' },
    { key: 'COVER_SNAP_RANGE', label: '横滑りからのカバー: 張り付ける距離（正面の遮蔽物とのすき間、m）' },
    { key: 'VAULT_CLIMB_TIME', label: '乗り越え: 上端まで登る時間（秒）' },
    { key: 'VAULT_HOP_SPEED', label: '乗り越え: 飛び出すときの上向きの速さ（m/秒）' },
    { key: 'VAULT_BACK_SPEED', label: '手前の遮蔽物の乗り越え（下フリック）: 上を渡る速さ（m/秒）' }
  ] },
  { title: 'カメラ（近接攻撃）', items: [
    { key: 'MELEE_CAM_TURN', label: '左右に回る速さの上限（度/秒）' },
    { key: 'MELEE_CAM_PITCH', label: '上下に回る速さの上限（度/秒）' },
    { key: 'MELEE_CAM_DOLLY', label: '相手を画面に収めるために後ろへ引く距離の上限（m）' }
  ] },
  { title: 'カメラ（段差・押し戻しの吸収）', items: [
    { key: 'CAM_JUMP_TIME_V', label: '上下の飛びを吸収する時間（秒）' },
    { key: 'CAM_JUMP_TIME_H', label: '左右・前後の飛びを吸収する時間（秒）' },
    { key: 'CAM_JUMP_MAX', label: '遅れの上限（m）' },
    { key: 'STEP_LIFT_TIME', label: '段差で機体のモデルを持ち上げる時間（秒）' },
    { key: 'CROUCH_RECOVER_TIME', label: '段差・着地で曲げた膝が戻るまで（秒、最大に曲げたとき）' },
    { key: 'LAND_CROUCH_MIN_SPEED', label: '着地で膝を曲げ始める落下の速さ（m/秒）' },
    { key: 'LAND_CROUCH_FULL_SPEED', label: '膝を最大に曲げる落下の速さ（m/秒）' }
  ] },
  { title: 'メサイアの立ち方', items: [
    { key: 'HALF_STANCE_FADE_SPEED', label: '半身がなくなる前後の速さ（m/秒）' },
    { key: 'BRAKE_BANK_MAX', label: '横滑りの制動で傾ける最大の角度（rad）' },
    { key: 'BRAKE_BANK_FULL_DECEL', label: '最大に傾ける横の減速（m/秒²）' }
  ] },
  { title: '吹っ飛び（強い衝撃）', items: [
    { key: 'KNOCKDOWN_FORCE', label: '吹き飛ぶ衝撃（これ以上）' },
    { key: 'KNOCKDOWN_SPEED', label: '飛ばされる水平の速さ（m/秒）' },
    { key: 'KNOCKDOWN_LIFT', label: '飛ばされる上向きの速さ（m/秒）' },
    { key: 'KNOCKDOWN_SLIDE_DECEL', label: '落ちてから滑るときの減速（m/秒²）' },
    { key: 'KNOCKDOWN_CANCEL', label: 'フリックで抜けられるようになる時刻（秒。全体は約1.9秒）' },
    { key: 'FATAL_IMPACT_MUL', label: 'とどめの一撃の衝撃の倍率（HP を 0 にした攻撃。全ユニット）' },
    { key: 'FATAL_BLOW_SPEED', label: 'とどめで吹き飛んだときの水平の速さ（m/秒。爆発まで転がり続ける）' },
    { key: 'FATAL_ROLL_DECEL', label: 'とどめのあと転がるときの減速（m/秒²。爆発の瞬間に勢いが残る強さ）' },
    { key: 'FATAL_SLIDE_FORCE', label: 'とどめで滑り下がって転倒する衝撃（2倍したあと。これ以上で、吹き飛ぶ衝撃より弱いとき）' },
    { key: 'FATAL_SLIDE_SPEED', label: '滑り始めの水平の速さ（m/秒）' },
    { key: 'FATAL_SLIDE_DECEL', label: '滑っているときの減速（m/秒²）' },
    { key: 'FATAL_KNEEL_DECEL', label: 'その場で崩れ落ちたときの、床との摩擦による減速（m/秒²）' }
  ] },
  { title: '衝突ダメージ', items: [
    { key: 'CRASH_EXT_RATIO', label: '外から受けた勢いの割合（これ以上）' },
    { key: 'CRASH_MIN_SPEED', label: 'ダメージを受けるぶつかる速さ（m/秒、これ以上）' },
    { key: 'CRASH_DAMAGE_BASE', label: 'その速さでのダメージ' },
    { key: 'CRASH_DAMAGE_PER_SPEED', label: '速さ 1m/秒ごとに増えるダメージ' }
  ] },
  { title: 'I.D.O.L.（索敵）', items: [
    { key: 'SEARCH_RANGE', label: '索敵範囲（m、これより遠い敵は表示しない）' }
  ] },
  { title: 'シールドとアーマー', items: [
    { key: 'ARMOR_MAX', label: 'アーマーの最大値（次の出撃から）' },
    { key: 'ARMOR_BACK_MUL', label: '背面から受けたときの倍率' },
    { key: 'SHIELD_MAX', label: 'シールドの最大値（次の出撃から）' },
    { key: 'SHIELD_RADIUS', label: 'シールドの半径（m、機体の動きが収まる大きさ）' },
    { key: 'SHIELD_REGEN_DELAY', label: '被弾してから回復が始まるまで（秒）' },
    { key: 'SHIELD_REGEN_TIME', label: '0 から全快するまで（秒）' },
    { key: 'SHIELD_GUARD_ANGLE', label: '安定射撃モード: 盾が効く範囲（正面から上下左右の角度）' },
    { key: 'SHIELD_GUARD_SIZE', label: '安定射撃モード: 盾の大きさ（盾の球の半径。シールドの半径の何倍）' },
    { key: 'SHIELD_GUARD_CUT', label: '安定射撃モード: 盾が減らすダメージの割合' },
    { key: 'GUARD_BREAK_RANGE', label: '正面シールドが割れたときの衝撃: 届く距離（m。正面から左右60度。ダメージは無い）' },
    { key: 'GUARD_BREAK_SPEED', label: '同: 吹き飛ぶ水平の速さ（m/秒）' },
    { key: 'GUARD_BREAK_LIFT', label: '同: 吹き飛ぶ上向きの速さ（m/秒）' },
    { key: 'SHIELD_PULSE_RADIUS_MUL', label: '割れたときのパルスの半径（シールドの当たりの半径の何倍）' },
    { key: 'SHIELD_PULSE_DAMAGE', label: 'パルスのダメージ' },
    { key: 'SHIELD_PULSE_KNOCK', label: 'パルスで吹き飛ぶ距離のめやす（m、止まっているとき）' }
  ] },
  { title: '車の爆発（東京ステージ）', items: [
    { key: 'CAR_BLAST_RADIUS', label: '爆発の半径（m）' },
    { key: 'CAR_BLAST_DAMAGE', label: 'ダメージ（範囲内は一律。シールドがあればシールドで受ける）' },
    { key: 'CAR_BLAST_IMPACT', label: '押される速さ（m/秒。浮かない。踏ん張っている機体は動かない）' }
  ] },
  { title: 'ライバル機のAI（近接攻撃を避ける・武器の持ち替え）', items: [
    { key: 'RIVAL_DODGE_CHANCE', label: '近接攻撃に気づいて避ける割合（0〜1。ブーストが足りないときは避けられない）' },
    { key: 'RIVAL_REACT_MIN', label: '気づいてから動くまでの最短（秒）' },
    { key: 'RIVAL_REACT_MAX', label: '気づいてから動くまでの最長（秒。刃が届くまでより遅いと避けきれない）' },
    { key: 'RIVAL_SWAP_MIN', label: '武器を持ち替えてから、次に持ち替えるまでの最短（秒。その武器の照準合わせ時間を足す。射程が合わなくなったときは、これより早く替える）' },
    { key: 'RIVAL_SWAP_MAX', label: '同じく最長（秒）' }
  ] }
];
