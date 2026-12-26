// ============================================================================
// 05f-frame-motion.js
// 新しい機体（内部フレーム）のモーション。見た目だけ（当たり判定・移動・弾の出る位置・乱数は変えない）
//  - 基本姿勢は、足を大きく開いた中腰（FRAME_POSES.STAND）。すべての動きはここから出て、ここへ戻る
//  - 機体の状態（速さの向き・加減速・ジャンプ・着地・安定射撃・カバー・斬撃・反動・被弾）から、ポーズ（FRAME_POSES）を混ぜて目標の姿勢を作り、
//    ばねで追いかける（FRAME_SPRING。上体と腕は少し遅れて行き過ぎる＝重さが出る）。最後に足の置き場所から脚を解く（05d-frame-solver.js）
//  - 止まっているときは足を地面に置いたままにして、向きや重心が動いたら1歩ずつ踏み替える（updateFrameFeet）
//  - ポーズの値の意味は 05d-frame-solver.js の先頭。足の x・y・z は z=0 で足裏が床に付く。左右を入れ替えた姿勢は flipFramePose
//  - 自機・ライバル機・対人VS の相手・モーションビューワー・操作テストの設計中のモデルが、同じ updateFrameBody を使う
// 主な定義: FRAME_POSES, FRAME_SPRING, updateFrameBody, updateFrameWreck, resetFrameMotion, noteFrameHit, getFrameGunTipWorld
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

// 値の並び。足の z は床からの高さ、tp・tr は空中で体全体を前・左へ倒す角度
const FC = {};
const FRAME_CH = ['px', 'py', 'pz', 'yaw', 'pit', 'rol', 'lean', 'twist', 'side', 'head', 'hyaw',
  'Lx', 'Ly', 'Lz', 'Lyaw', 'Lpit', 'Lrol', 'Lheel', 'Ltoe', 'Rx', 'Ry', 'Rz', 'Ryaw', 'Rpit', 'Rrol', 'Rheel', 'Rtoe',
  'La0', 'La1', 'La2', 'La3', 'Ra0', 'Ra1', 'Ra2', 'Ra3', 'tp', 'tr'];
FRAME_CH.forEach((k, i) => { FC[k] = i; });
const FN = FRAME_CH.length;
// 追いかけるばね: [速さ（/秒）, 減衰（1=行き過ぎない）]
const FRAME_SPRING = { pelvis: [17, 0.72], torso: [14, 0.66], head: [16, 0.85], foot: [24, 0.95], arm: [19, 0.7], tilt: [11, 0.85] };
const FRAME_CH_SPRING = FRAME_CH.map((k) => (/^p[xyz]$|^(yaw|pit|rol)$/.test(k) ? 'pelvis' : /^(lean|twist|side)$/.test(k) ? 'torso' : /^h/.test(k) ? 'head' : /^[LR]a\d/.test(k) ? 'arm' : /^[LR]/.test(k) ? 'foot' : 'tilt'));

function makeFramePose(o, from) {
  const a = from ? from.slice() : new Float64Array(FN);
  const put = (k, v) => { a[FC[k]] = v; };
  for (const [k, v] of Object.entries(o)) {
    if (k === 'pel') { put('px', v[0]); put('py', v[1]); put('pz', v[2]); }
    else if (k === 'L' || k === 'R') {
      const z = { z: 0, yaw: 0, pit: 0, rol: 0, heel: 0, toe: 0, ...v };
      for (const n of Object.keys(z)) put(k + n, z[n]);
    } else if (k === 'AL' || k === 'AR') v.forEach((x, i) => put(k[1] + 'a' + i, x));
    else put(k, v);
  }
  return a;
}
const FRAME_FLIP_SIGN = FRAME_CH.map((k) => (/^(px|yaw|rol|twist|side|hyaw|tr|[LR]x|[LR]yaw|[LR]rol)$/.test(k) ? -1 : 1));
const FRAME_FLIP_FROM = FRAME_CH.map((k, i) => (/^[LR]/.test(k) ? FC[(k[0] === 'L' ? 'R' : 'L') + k.slice(1)] : i));
function flipFramePose(a) { return a.map((_, i) => a[FRAME_FLIP_FROM[i]] * FRAME_FLIP_SIGN[i]); }

// ---------------------------------------------------------------- ポーズ
const FRAME_ANCHOR_LEG = { knee: 20, toe: 12 };      // 安定射撃の脚: 膝を外へ開く角度（膝から先に対して）・つま先を外へ向ける角度（度）
const FRAME_POSES = (() => {
  const P = {};
  // 基本: 足を大きく開いた中腰。左足がやや前、つま先は外、上体は前のめり、両腕は腰の外で構える
  const S = P.STAND = makeFramePose({ pel: [0, 0.035, -0.375], yaw: -10, pit: 13, lean: 25, twist: 10, head: -37, hyaw: 0,
    L: { x: 0.45, y: -0.17, yaw: 26 }, R: { x: -0.45, y: 0.13, yaw: -34 }, AL: [24, -38, 4, -10], AR: [24, -34, 2, -6] });
  const D = (k, o, from = S) => { P[k] = makeFramePose(o, from); P[k + '_M'] = flipFramePose(P[k]); };
  // 地上を前へ滑る: 前の足に乗り、後ろの足はつま先で引きずる。上体を低く突っ込む
  D('GLIDE_F', { pel: [0.03, -0.05, -0.47], yaw: -14, pit: 24, lean: 34, twist: 10, side: 0, head: -56, L: { x: 0.27, y: -0.40, yaw: 8 }, R: { x: -0.31, y: 0.44, yaw: -22, heel: 40 }, AL: [30, -66, 12, -44], AR: [34, -70, 16, -50] });
  // 後ろへ: 腰を引いて両足を前へ突っ張る
  D('GLIDE_B', { pel: [0, 0.13, -0.45], yaw: -8, pit: 2, lean: 30, twist: 6, head: -30, L: { x: 0.38, y: -0.33, yaw: 14 }, R: { x: -0.42, y: -0.12, yaw: -24 }, AL: [34, -30, 10, 2], AR: [36, -28, 12, 4] });
  // 右へ滑り出す: 右足を大きく踏み出し、左足で押し切る。体は進む側へ倒す
  D('SLIDE_R', { pel: [-0.17, 0.02, -0.50], yaw: -12, pit: 14, rol: -15, lean: 27, twist: 12, side: 7, head: -40, L: { x: 0.44, y: 0.16, yaw: 20, heel: 26 }, R: { x: -0.66, y: -0.06, yaw: -40 }, AL: [52, -40, 26, -20], AR: [16, -46, -2, -22] });
  // 右へ滑っていて止まる: 進む側の右足を遠くへ突っ張り、左足を深く折って腰を落とす。体は逆（左）へ倒す
  D('STOP_R', { pel: [0.06, 0.05, -0.58], yaw: 2, pit: 16, rol: 9, lean: 34, twist: -8, side: 8, head: -48, L: { x: 0.70, y: 0.34, yaw: 40 }, R: { x: -0.70, y: -0.14, yaw: -16 }, AL: [30, -66, 14, -46], AR: [70, -34, 48, -20] });
  // 前へ滑っていて止まる: 左足を前へ突っ張り、右足を後ろ外で深く折って腰を落とす。上体は前へかぶせて釣り合いを取る
  D('BRAKE', { pel: [0.02, 0.20, -0.60], yaw: -16, pit: 2, lean: 30, twist: 10, head: -32, L: { x: 0.40, y: -0.50, yaw: 10 }, R: { x: -0.70, y: 0.38, yaw: -46 }, AL: [52, -44, 26, -18], AR: [66, -40, 42, -20] });
  // 後ろへ滑っていて止まる: 後ろの右足を突っ張り、前の左足を深く折る。上体を前へ伏せる
  D('BRAKE_B', { pel: [0, 0.0, -0.60], yaw: -14, pit: 24, lean: 40, twist: 10, head: -60, L: { x: 0.56, y: -0.46, yaw: 24 }, R: { x: -0.46, y: 0.62, yaw: -26, heel: 24 }, AL: [58, -62, 34, -42], AR: [40, -70, 20, -52] });
  // 踏み切り: 膝とつま先を伸ばし、腕を振り下ろす
  D('JUMP', { pel: [0, -0.02, -0.21], yaw: -6, pit: 8, lean: 14, twist: 6, head: -30, L: { x: 0.25, y: -0.04, z: 0.0, yaw: 8, pit: 50 }, R: { x: -0.28, y: 0.20, z: 0.0, yaw: -10, pit: 62 }, AL: [26, -78, 16, -66], AR: [26, -78, 16, -66] });
  // 頂点: 前の膝だけ軽く引き上げ、後ろの脚は伸ばして流す
  D('TUCK', { pel: [0, 0, -0.26], yaw: -12, pit: 16, lean: 28, twist: 10, head: -42, L: { x: 0.33, y: -0.30, z: 0.17, yaw: 14, pit: 12 }, R: { x: -0.34, y: 0.26, z: 0.06, yaw: -16, pit: 48 }, AL: [46, -34, 24, -8], AR: [46, -34, 24, -8] });
  // 落下: 脚を開いて伸ばし、腕を広げて釣り合いを取る
  D('FALL', { pel: [0, 0, -0.26], yaw: -10, pit: 6, lean: 24, twist: 8, head: -26, L: { x: 0.42, y: -0.18, z: 0.07, yaw: 20, pit: 12 }, R: { x: -0.44, y: 0.12, z: 0.03, yaw: -26, pit: 20 }, AL: [66, -14, 44, 14], AR: [66, -14, 44, 14] });
  // 空中を前へ・後ろへ・右へ（体全体を倒す）
  D('FLY_F', { pel: [0, 0, -0.28], yaw: -16, pit: 16, lean: 30, twist: 12, head: -66, tp: 27, L: { x: 0.28, y: -0.30, z: 0.16, yaw: 10, pit: 22 }, R: { x: -0.28, y: 0.46, z: 0.12, yaw: -12, pit: 66 }, AL: [30, -70, 18, -58], AR: [30, -70, 18, -58] });
  D('FLY_B', { pel: [0, 0.04, -0.28], yaw: -6, pit: 4, lean: 32, twist: 6, head: -20, tp: -16, L: { x: 0.33, y: -0.46, z: 0.14, yaw: 10, pit: -10 }, R: { x: -0.36, y: -0.24, z: 0.05, yaw: -14, pit: 0 }, AL: [44, -14, 18, 12], AR: [44, -14, 18, 12] });
  D('FLY_R', { pel: [0, 0, -0.32], yaw: -14, pit: 14, lean: 30, twist: 12, side: 14, head: -42, tr: -27, L: { x: 0.58, y: 0.18, z: 0.08, yaw: 14, pit: 40 }, R: { x: -0.34, y: -0.22, z: 0.13, yaw: -18, pit: 14 }, AL: [60, -26, 34, -4], AR: [20, -40, 0, -14] });
  // 着地: 両足を前後左右へ開き、腰を膝より低く落として受け止める。上体を伏せ、左手は床の近くへ
  D('LAND', { pel: [0, 0.05, -0.66], yaw: -14, pit: 24, lean: 50, twist: 10, head: -66, L: { x: 0.60, y: -0.44, yaw: 30 }, R: { x: -0.66, y: 0.40, yaw: -44, heel: 16 }, AL: [54, -76, 32, -62], AR: [66, -58, 44, -36] });
  // 安定射撃: さらに広く低く踏ん張る。膝は外へ開いたまま、膝から先とつま先は機体の正面寄りへ向ける（FRAME_ANCHOR_LEG）
  D('ANCHOR', { pel: [0, 0.045, -0.475], yaw: 0, pit: 12, lean: 24, twist: 0, head: -36, L: { x: 0.60, y: -0.15, yaw: FRAME_ANCHOR_LEG.toe }, R: { x: -0.60, y: 0.12, yaw: -FRAME_ANCHOR_LEG.toe }, AL: [18, -14, 0, 6], AR: [18, -14, 0, 6] });
  // カバー: 左肩の後ろを壁に押し付け、右足で突っ張る。体は壁に沿って横を向き、上体を伏せて低く待つ（_M は右肩）。COVER_S は腕を出して撃つあいだ（上体を起こす）
  D('COVER', { pel: [0.06, 0.05, -0.76], yaw: 0, pit: 18, rol: 7, lean: 36, twist: 0, side: -3, head: -52, L: { x: 0.56, y: -0.48, yaw: 30 }, R: { x: -0.64, y: 0.48, yaw: -36, heel: 46 }, AL: [4, -40, 0, 6], AR: [18, -40, 8, 8] });
  // 角撃ち（11m）: 立ったまま肩を壁に当てて角へ寄る → CORNER_S 角の外へ半身を出し、足を踏み出して撃つ（左肩用。角は右）
  D('CORNER', { pel: [0.02, 0.02, -0.30], yaw: 0, pit: 6, rol: 5, lean: 16, twist: 0, side: 4, head: -18, L: { x: 0.40, y: -0.26, yaw: 18 }, R: { x: -0.44, y: 0.30, yaw: -28, heel: 26 }, AL: [10, -50, 0, 30], AR: [16, -50, 0, 40] });
  D('CORNER_S', { pel: [-0.06, -0.04, -0.36], yaw: 0, pit: 6, rol: -6, lean: 20, twist: 0, side: -10, head: -22, L: { x: 0.46, y: 0.20, yaw: 26, heel: 24 }, R: { x: -0.46, y: -0.30, yaw: -14 }, AL: [10, -50, 0, 0], AR: [16, -50, 0, 0] });
  D('COVER_S', { pel: [0.06, 0.05, -0.80], pit: 6, lean: 18 }, P.COVER);
  // カバーへの滑り込み: 壁側の左足を遠くへ投げ出し、右足を折り切って床すれすれまで腰を落とす。体は進む向きと逆へ大きく残す（_M は右肩から）
  D('COVER_A', { pel: [-0.15, 0.08, -0.77], yaw: 0, pit: 10, rol: -18, lean: 20, twist: 4, side: -14, head: -32, L: { x: 0.78, y: -0.22, yaw: 20 }, R: { x: -0.50, y: 0.38, yaw: -42, heel: 40 }, AL: [66, -22, 40, -6], AR: [44, -62, 22, -40] });
  // 壁に当たった瞬間: 左肩から突っ込み、背中を丸めて潰れる
  D('COVER_H', { pel: [0.17, 0.04, -0.80], yaw: 0, pit: 20, rol: 17, lean: 50, twist: -6, side: 9, head: -30, L: { x: 0.56, y: -0.50, yaw: 32 }, R: { x: -0.70, y: 0.50, yaw: -38, heel: 52 }, AL: [2, -50, -6, -4], AR: [40, -54, 20, -10] });
  // 遮蔽物の乗り越え（11l-vault.js）: 両手を上端へ伸ばして踏み切る（G）→ 左手を上端に突き、体を左へ倒して両脚を右から横へ振り抜く（K）→ 脚を前へ送りながら飛び出す（O）。_M は右手
  D('VAULT_G', { pel: [0, -0.08, -0.24], yaw: 0, pit: 30, lean: 34, twist: 0, head: -56, tp: 14, L: { x: 0.24, y: 0.10, z: 0.10, yaw: 6, pit: 52 }, R: { x: -0.26, y: 0.38, z: 0.04, yaw: -8, pit: 64 }, AL: [22, 24, 6, 34], AR: [26, 12, 8, 26] });
  D('VAULT_K', { pel: [0.02, 0.02, -0.34], yaw: 14, pit: 4, rol: 16, lean: 26, twist: -22, side: 20, head: -20, tp: 12, tr: 38, L: { x: 0.02, y: -0.34, z: 0.34, yaw: -6, pit: 12 }, R: { x: -0.52, y: -0.10, z: 0.40, yaw: -14, pit: 26 }, AL: [36, -64, 8, -76], AR: [70, -20, 48, 10] });
  D('VAULT_O', { pel: [0, 0.02, -0.30], yaw: 4, pit: 6, rol: 4, lean: 28, twist: -4, side: 4, head: -44, tp: 8, tr: 10, L: { x: 0.24, y: -0.50, z: 0.24, yaw: 6, pit: -4 }, R: { x: -0.30, y: -0.24, z: 0.12, yaw: -10, pit: 20 }, AL: [44, -66, 24, -50], AR: [52, -40, 30, -16] });
  // 右手の斬撃: 振りかぶり → 振り抜き（左足を踏み込む）
  D('SLASH_W', { pel: [-0.05, 0.05, -0.47], yaw: -26, pit: 14, rol: -5, lean: 20, twist: -34, side: -6, head: -34, L: { x: 0.30, y: -0.42, yaw: 6 }, R: { x: -0.42, y: 0.36, yaw: -40, heel: 14 }, AL: [30, -40, 4, -10], AR: [84, 26, 104, 46] });
  D('SLASH_E', { pel: [0.07, -0.10, -0.53], yaw: 16, pit: 24, rol: 5, lean: 40, twist: 44, side: 8, head: -56, L: { x: 0.32, y: -0.46, yaw: 16 }, R: { x: -0.36, y: 0.48, yaw: -8, heel: 48 }, AL: [58, -62, 40, -50], AR: [-22, -40, -62, -46] });
  // 左手のプラズマブレード（05j）: 低く溜めて踏み切る（D）→ 前へ突っ込みながら時計回りに一回転（W、左腕は外の低い所）→ 右足を深く踏み込み、勢いのまま右斜め上へ振り上げる（E）→ 低く滑り抜けながら、左腕を右下へ下ろして刀身を畳む（R）
  D('SPIN_D', { pel: [0.05, 0.02, -0.60], yaw: 22, pit: 24, rol: 6, lean: 48, twist: 40, side: 8, head: -64, L: { x: 0.34, y: -0.36, yaw: 24 }, R: { x: -0.34, y: 0.56, yaw: -12, heel: 48 }, AL: [58, -30, 80, -14], AR: [24, -66, 4, -44] });
  D('SPIN_W', { pel: [0.03, -0.12, -0.50], yaw: 10, pit: 26, rol: 6, lean: 46, twist: 32, side: 8, head: -62, L: { x: 0.34, y: -0.24, yaw: 20 }, R: { x: -0.28, y: 0.46, z: 0.06, yaw: -14, pit: 46 }, AL: [62, -28, 82, -14], AR: [26, -66, 4, -44] });
  D('SPIN_E', { pel: [-0.06, -0.20, -0.46], yaw: -18, pit: 18, rol: -7, lean: 22, twist: -40, side: -12, head: -34, L: { x: 0.36, y: 0.50, yaw: 20, heel: 48 }, R: { x: -0.36, y: -0.48, yaw: -10 }, AL: [2, 46, -34, 78], AR: [64, -64, 44, -44] });
  D('SPIN_R', { pel: [-0.04, -0.04, -0.54], yaw: -20, pit: 24, rol: -6, lean: 38, twist: -40, side: -8, head: -56, L: { x: 0.42, y: 0.44, yaw: 24, heel: 28 }, R: { x: -0.44, y: -0.42, yaw: -24 }, AL: [-26, -30, -66, -20], AR: [62, -62, 44, -40] });
  // 右手のパイルバンカー: 腕を深く引き、肩から前へ突っ込む（W）→ 左足を深く踏み込んで急停止し、走ってきた体の重さごと腕を突き出す（E。突き出す腕は aimFrameArms で体の正面へ向ける）
  D('PILE_W', { pel: [-0.05, -0.04, -0.50], yaw: -30, pit: 26, rol: -5, lean: 44, twist: -44, side: -6, head: -64, L: { x: 0.30, y: -0.40, yaw: 6 }, R: { x: -0.40, y: 0.46, yaw: -30, heel: 40 }, AL: [40, -10, 14, 10], AR: [34, -88, 8, 4] });
  D('PILE_E', { pel: [0.07, -0.14, -0.52], yaw: 18, pit: 28, rol: 4, lean: 42, twist: 36, side: 5, head: -62, L: { x: 0.32, y: -0.50, yaw: 10 }, R: { x: -0.36, y: 0.50, yaw: -8, heel: 50 }, AL: [54, -78, 38, -46], AR: [10, 52, -10, 34] });
  // 連続技（反対の腕から続ける）。右腕の値で書き、左腕は _M。CHOP: 裏拳のように半回転しながら低く跳び、開いた刀身を振り下ろす
  // C: 前の一振りの勢いで体を巻く → J: 背中を見せて跳び、刀身を頭上へ → H: 右肩から着地して叩き下ろす → F: 振り抜いて向き直る
  D('CHOP_C', { pel: [0.05, 0.02, -0.60], yaw: 12, pit: 24, rol: 5, lean: 44, twist: 24, side: 8, head: -58, L: { x: 0.36, y: -0.34, yaw: 20 }, R: { x: -0.36, y: 0.44, yaw: -14, heel: 40 }, AL: [20, 20, 0, 40], AR: [-14, -34, -50, -20] });
  D('CHOP_J', { pel: [0, 0, -0.28], yaw: 0, pit: 8, lean: 10, twist: -18, side: 4, head: -16, L: { x: 0.28, y: -0.20, z: 0.56, yaw: 10, pit: 16 }, R: { x: -0.26, y: 0.34, z: 0.44, yaw: -10, pit: 58 }, AL: [44, -50, 24, -30], AR: [62, 60, 50, 86] });
  D('CHOP_H', { pel: [-0.10, -0.02, -0.68], yaw: -6, pit: 16, rol: -7, lean: 34, twist: -20, side: -16, head: -34, L: { x: 0.48, y: 0.38, yaw: 24, heel: 34 }, R: { x: -0.60, y: -0.30, yaw: -38 }, AL: [66, -40, 74, -20], AR: [58, -12, 60, -24] });
  D('CHOP_F', { pel: [-0.05, -0.04, -0.52], yaw: -12, pit: 20, rol: -4, lean: 38, twist: -30, side: -8, head: -50, L: { x: 0.40, y: 0.36, yaw: 20, heel: 26 }, R: { x: -0.46, y: -0.32, yaw: -24 }, AL: [50, -30, 58, -10], AR: [66, -60, 46, -44] });
  // CPILE: 振り抜いた反動で肩ごと大きく引き、ひじを高く構えてから、体をねじ込んで打ち込む
  D('CPILE_W', { pel: [-0.06, 0.12, -0.56], yaw: -30, pit: 18, rol: -5, lean: 30, twist: -52, side: -14, head: -42, L: { x: 0.32, y: -0.42, yaw: 8 }, R: { x: -0.46, y: 0.38, yaw: -32, heel: 28 }, AL: [64, 8, 40, 20], AR: [78, -30, 60, 40] });
  D('CPILE_E', { pel: [0.10, -0.20, -0.56], yaw: 20, pit: 30, rol: 4, lean: 50, twist: 46, side: 9, head: -68, L: { x: 0.34, y: -0.50, yaw: 10 }, R: { x: -0.34, y: 0.50, yaw: -8, heel: 50 }, AL: [60, -84, 44, -60], AR: [10, 52, -10, 34] });
  // 吹っ飛び（11j-knockdown.js）。体全体の回転は updateFrameBlow で付ける。足は浮いている（z > 0.01）
  // H: 当たった瞬間（B 後ろへ＝体が「く」の字に折れて手足が残る、F 前へ＝背中を反らす、R 右へ＝横へ折れる）
  D('BLOW_HB', { pel: [0, 0.10, -0.24], yaw: 6, pit: 20, lean: 48, twist: -14, side: 6, head: 26, L: { x: 0.30, y: -0.50, z: 0.20, yaw: 8, pit: -14 }, R: { x: -0.36, y: -0.34, z: 0.10, yaw: -14, pit: -6 }, AL: [30, 4, 16, 14], AR: [52, 16, 34, 26] });
  D('BLOW_HF', { pel: [0, -0.10, -0.22], yaw: -8, pit: -8, lean: -16, twist: 14, side: -6, head: -46, L: { x: 0.30, y: 0.42, z: 0.12, yaw: 12, pit: 56 }, R: { x: -0.36, y: 0.24, z: 0.05, yaw: -16, pit: 44 }, AL: [74, -46, 78, -30], AR: [60, -60, 58, -50] });
  D('BLOW_HR', { pel: [-0.10, 0, -0.26], yaw: -6, pit: 8, rol: 8, lean: 14, twist: 10, side: -26, head: -10, L: { x: 0.60, y: 0.06, z: 0.14, yaw: 14, pit: 26 }, R: { x: -0.06, y: -0.20, z: 0.10, yaw: -8, pit: 10 }, AL: [88, -10, 84, 6], AR: [34, -36, 20, -10] });
  // T: 宙で回っているあいだ。手足がばらばらに投げ出される
  D('BLOW_T', { pel: [0, 0, -0.30], yaw: -10, pit: 18, rol: 5, lean: 36, twist: 20, side: 8, head: 14, L: { x: 0.44, y: -0.38, z: 0.26, yaw: 20, pit: 6 }, R: { x: -0.40, y: 0.36, z: 0.10, yaw: -20, pit: 48 }, AL: [84, 10, 80, 34], AR: [58, -52, 60, -20] });
  // P: うつ伏せ（後ろへ飛んで1回転弱）、S: あお向け（前へ飛んで1回転弱）、LR: 横向き（右へ転がって左を下に）
  D('BLOW_P', { pel: [0, 0, -0.24], yaw: 0, pit: 4, lean: 2, twist: 8, side: 6, head: -40, L: { x: 0.34, y: 0.16, z: 0.06, yaw: 14, pit: 56 }, R: { x: -0.46, y: -0.06, z: 0.20, yaw: -30, pit: 50 }, AL: [44, 64, 26, 82], AR: [40, -66, 34, -80] });
  D('BLOW_S', { pel: [0, 0, -0.30], yaw: 0, pit: 8, lean: 10, twist: -8, side: -5, head: 10, L: { x: 0.36, y: -0.40, z: 0.24, yaw: 16, pit: 10 }, R: { x: -0.44, y: -0.10, z: 0.06, yaw: -24, pit: 24 }, AL: [84, -30, 82, -12], AR: [72, -58, 74, -40] });
  D('BLOW_LR', { pel: [0, 0, -0.30], yaw: 0, pit: 16, lean: 26, twist: -14, side: 4, head: -8, L: { x: 0.24, y: -0.28, z: 0.16, yaw: 8, pit: 16 }, R: { x: -0.36, y: 0.22, z: 0.12, yaw: -18, pit: 46 }, AL: [4, 76, -14, 112], AR: [26, -4, -6, 30] });
  // 起き上がり: 片膝を深く折ってしゃがみ、両手を床の近くに残す
  D('BLOW_U', { pel: [0, 0.04, -0.70], yaw: -8, pit: 28, lean: 56, twist: 6, head: -60, L: { x: 0.52, y: -0.42, yaw: 24 }, R: { x: -0.56, y: 0.40, yaw: -34, heel: 34 }, AL: [42, 14, 24, 54], AR: [46, 20, 28, 60] });
  // とどめで滑る（m.blow.slide）。B1: 前から撃たれ、胸を折って両腕を投げ出しながら下がる → B2: 腕を振り回して後ろへのけぞる
  D('SLIDE_B1', { pel: [0, 0.20, -0.52], yaw: 8, pit: 0, rol: 3, lean: 46, twist: -16, side: 5, head: 14, L: { x: 0.42, y: -0.40, yaw: 16 }, R: { x: -0.48, y: -0.06, yaw: -28 }, AL: [40, 34, 26, 44], AR: [62, 24, 46, 30] });
  D('SLIDE_B2', { pel: [0, 0.14, -0.44], yaw: -8, pit: -12, rol: -4, lean: -8, twist: 14, side: -6, head: -10, L: { x: 0.36, y: -0.34, yaw: 12 }, R: { x: -0.42, y: 0.04, yaw: -24 }, AL: [88, 30, 84, 60], AR: [74, -8, 70, 24] });
  // F: 後ろから撃たれ、大きく反り返って腰から前へ押し出される
  D('SLIDE_F1', { pel: [0.02, -0.20, -0.46], yaw: -8, pit: -18, rol: 3, lean: -34, twist: 14, side: 5, head: -50, L: { x: 0.34, y: -0.20, yaw: 12 }, R: { x: -0.40, y: 0.26, yaw: -20, heel: 34 }, AL: [82, -40, 84, -18], AR: [70, -62, 72, -44] });
  // S: 左から撃たれて右へ倒れかけ、右足で踏ん張る（_M は左へ）
  D('SLIDE_S', { pel: [-0.20, 0.02, -0.48], yaw: -8, pit: 10, rol: 20, lean: 18, twist: 12, side: -34, head: -6, L: { x: 0.50, y: 0.10, z: 0.20, yaw: 16, pit: 24 }, R: { x: -0.52, y: -0.08, yaw: -34 }, AL: [92, 6, 88, 28], AR: [30, -40, 14, -14] });
  // 転倒: BT 足をすくわれて後ろへ（両足が跳ね上がる）、FT 前へつんのめる
  D('SLIDE_BT', { pel: [0, 0.06, -0.26], yaw: 4, pit: 16, lean: 26, twist: -8, side: 4, head: 24, L: { x: 0.30, y: -0.48, z: 0.24, yaw: 10, pit: -10 }, R: { x: -0.36, y: -0.36, z: 0.12, yaw: -14 }, AL: [84, 40, 80, 66], AR: [78, 12, 74, 34] });
  D('SLIDE_FT', { pel: [0, -0.04, -0.24], yaw: -4, pit: 2, lean: -6, twist: 8, side: -4, head: -44, L: { x: 0.30, y: 0.34, z: 0.14, yaw: 12, pit: 56 }, R: { x: -0.36, y: 0.16, z: 0.07, yaw: -16, pit: 46 }, AL: [52, 58, 40, 74], AR: [64, 36, 50, 56] });
  // 気を失って転がる: 力の抜けた手足を軽く畳む。転がりながら、手足と頭は重力の向きへ垂れる（updateFrameRoll）
  D('BLOW_X', { pel: [0, 0, -0.34], yaw: 0, pit: 18, rol: 4, lean: 34, twist: 10, side: 5, head: 16, L: { x: 0.30, y: -0.26, z: 0.22, yaw: 14, pit: 20 }, R: { x: -0.28, y: 0.10, z: 0.12, yaw: -16, pit: 44 }, AL: [22, 0, 10, 20], AR: [26, -20, 14, 0] });
  // 障害物に叩きつけられて崩れ落ちる（m.blow.wall）。WALL_B 背中から張り付く → WALL_BS 足を投げ出して座り込む、WALL_F 胸から張り付く → WALL_FS 膝から崩れて壁にもたれる
  D('WALL_B', { pel: [0, 0.06, -0.32], yaw: 6, pit: -8, lean: -12, twist: 8, side: 5, head: -28, L: { x: 0.36, y: -0.20, z: 0.12, yaw: 14, pit: 8 }, R: { x: -0.42, y: 0.02, z: 0.08, yaw: -20, pit: 20 }, AL: [94, 18, 100, 44], AR: [88, -16, 96, -32] });
  D('WALL_BS', { pel: [0, 0, -0.30], yaw: 5, pit: -10, rol: 3, lean: 26, twist: -8, side: 10, head: 36, L: { x: 0.36, y: -0.74, z: 0.44, yaw: 14, pit: -16 }, R: { x: -0.42, y: -0.46, z: 0.36, yaw: -22, pit: 0 }, AL: [34, -72, 20, -40], AR: [40, -78, 28, -52] });
  D('WALL_F', { pel: [0, -0.06, -0.32], yaw: -6, pit: 0, lean: -8, twist: -8, side: -5, head: -14, hyaw: 46, L: { x: 0.32, y: 0.12, z: 0.10, yaw: 12, pit: 30 }, R: { x: -0.40, y: 0.26, z: 0.07, yaw: -18, pit: 42 }, AL: [92, 48, 96, 78], AR: [96, 16, 100, 34] });
  D('WALL_FS', { pel: [0, 0, -0.42], yaw: -8, pit: 20, rol: 5, lean: 20, twist: 14, side: -14, head: 26, hyaw: 34, L: { x: 0.34, y: 0.46, z: 0.20, yaw: 18, pit: 70 }, R: { x: -0.40, y: 0.60, z: 0.16, yaw: -20, pit: 76 }, AL: [44, -66, 40, -54], AR: [50, -78, 44, -60] });
  // 撃破: 腰が砕けて片膝 → 前へ崩れて項垂れる
  D('WRECK_J', { pel: [0, 0.10, -0.40], yaw: -10, pit: -8, lean: 6, twist: 14, side: 8, head: -6, AL: [48, -30, 40, 10], AR: [40, -50, 30, -30] });
  D('WRECK_K', { pel: [-0.05, 0.05, -0.66], yaw: -14, pit: 14, rol: -5, lean: 26, twist: 6, side: -6, head: -8, L: { x: 0.36, y: -0.36, yaw: 22 }, R: { x: -0.34, y: 0.44, yaw: -10, heel: 58 }, AL: [18, -76, 8, -84], AR: [18, -78, 8, -86] });
  D('WRECK_S', { pel: [-0.05, 0.02, -0.685], yaw: -14, pit: 24, rol: -7, lean: 46, twist: 4, side: -10, head: 24, L: { x: 0.37, y: -0.36, yaw: 24 }, R: { x: -0.34, y: 0.44, yaw: -10, heel: 60 }, AL: [10, -58, 2, -62], AR: [12, -56, 2, -60] });
  return P;
})();

// ---------------------------------------------------------------- 状態
const FRAME_PEL_MIN = -0.80;            // 腰を下げられる限界（模型の単位。立った高さからのずれ）
const FRAME_AIM_TILT = 21.6;           // 前腕の軸と銃の向きの差（度）
const FRAME_PLANT_SPEED = 1.3;         // これより遅ければ、足を地面に置いたままにする（m/秒）
const FRAME_STEP_DIST = 0.17;          // 置いた足が、いたい場所からこれだけ離れたら踏み替える（模型の単位）
const FRAME_STEP_YAW = 30;             // 足の向きが、これだけずれたら踏み替える（度）
const FRAME_STEP_TIME = 0.2;           // 1歩の時間（秒）
const FRAME_STEP_LIFT = 0.15;          // 足を上げる高さ
const FRAME_TURN_START = 34;           // 立ったまま上体だけで向ける角度。超えたら体ごと踏み替えて向く（度）
const FRAME_AIM_HOLD = 0.7;            // 撃ったあと、構えたままでいる時間（秒）
const FRAME_GUN_CARRY = -14;           // 構えていないときの、銃身の下げてよい角度（度）
// 狙っていないときの武器の持ち方: 後ろのカメラから武器の形が見えるよう、肘から先を外へ開く。どの動きでもこの向きを保つ（腕ごと後ろへ流さない）
const FRAME_CARRY = { out: 24, elev: -8, upOut: 12, up: 24, keep: 0.86, cover: 0.675 };   // 前腕を外へ開く角度・銃身の上下・上腕を外へ開く角度・上腕を前腕より下げる角度（度）、動きのポーズに勝つ割合、カバー中の開き方の割合
// カバー: turn 壁の向きから体を回す角度（90 で壁と平行、180 でカメラに正面）、open 撃つときに足と腰をカメラ側へ開く角度（胸は敵の側のまま）、reach 体の中心から壁に当たる肩の後ろまで（m）、look 頭を壁の向こうから振れる角度、upper 腕の上面の銃で撃つときに余計に伸び上がる量、arm 沈んだまま腕を上げて銃が越えられる壁の高さ（模型の単位）、twist 壁から遠い腕で撃つときに上体をひねる角度、ready 撃てるようになる何秒前に腕を出すか、hold 撃ったあと腕を出しておく時間
const FRAME_COVER = { turn: 105, open: 27, reach: 1.2, look: 62, arm: 0.62, upper: 0.17, twist: 50, ready: 0.35, hold: 0.55, dead: 0.04 };
// カバーへの滑り込み: coast 惰性で進む距離（速さ 1m/秒あたり m。これで壁に届くなら始める）、max 始めるいちばん遠い距離（m）、face 壁へ向かう速さの割合がこれより小さければ始めない、turn 壁に触れるまでに体を横へ回す割合、keep 触れてから肩を替えない時間（秒）、hit 壁に当たって潰れきる・こらえる・戻りきる時刻（秒）
// 角撃ち（11m）: in 角から体の中心までの見た目の距離（m）、turn 壁の向きから体を回す角度（度）。それぞれ 待機・角側の腕で撃つ・壁側の腕で撃つ。ready 待機で銃口を上げておく角度（度）
const FRAME_CORNER = { in: [1.75, 1.2, 0.55], turn: [100, 42, 74], ready: 84 };
const FRAME_COVER_IN = { coast: 0.42, max: 10, face: 0.4, turn: 0.74, keep: 0.8, hit: [0.05, 0.11, 0.42] };
// 接地の決まり（全部の動きに共通）: 床にある足は足裏を床と平行にし（かかとを上げるときは、つま先を床に残す）、足のどこも床より下へ入れない。
// 足首の高さが from 以下なら床にある、to 以上なら浮いているとみなす（模型の単位）。間はなめらかにつなぐ。確認はテスト項目90
const FRAME_CONTACT = { from: 0.02, to: 0.12, rate: 30, sole: [[-0.05, -0.406], [0.05, -0.406], [-0.095, -0.10], [0.095, -0.10], [-0.055, 0.156], [0.055, 0.156]] };   // sole: 足裏の角 [横, 足首から前後（後ろ+）]
const FRAME_KNEE_MAX = 41;             // 膝の内側の角の限界（度）
const FRAME_ORIGIN = [0, 0, 0];
const FRAME_GUN_OUT = 12;              // 銃を付けた腕を外へ張り出す角度（度）
const FRAME_GUN_OUT_LOW = 16;          // 安定射撃・カバーで、さらに張り出す角度（度）
const FRAME_GUN_SPREAD = 24;           // 腕を後ろへ振る姿勢で、銃口を向けておく外への角度（度）
const FRAME_GUN_CLEAR = 0.12;          // 銃口と床のすき間（m）
const FRAME_SKID_DECEL = 22;           // 摩擦の減速がこれ以上なら、制動の姿勢をいっぱいに取る（m/秒²）
const FRAME_BRAKE_HOLD = 0.24;         // 止まってから、沈んだままでいる時間（秒）
const FRAME_LAND_RISE = 3.4;           // 着地で沈んだあと、立ち上がる速さ（1/秒）
const FRAME_SLASH_TIME = 0.86;         // 斬撃の振り抜きを見せる時間（秒）
// 左手のプラズマブレードの斬撃（ユーザーの指示 2026-12-24）: 進む向きを12時として、上から見て時計回りに一回転。10時を向くまでに刀身を開ききり、勢いのまま右斜め上へ振り上げる
// 前へ踏み込む勢いを刃に乗せる。start まで低く溜めて踏み切り、回りながら伸び上がらずに前へ突っ込み、右足を踏み込んで止めた勢いで振り上げ、低いまま滑り抜ける。当たる時間は 11h-melee.js の MELEE_ATTACKS と合わせる
const FRAME_SPIN = { start: 0.10, open: 0.46, turn: 0.57, from: 90, rise: [0.43, 0.57], hold: 0.76, down: 1.0, end: 1.52, fold: [0.80, 1.14], light: [0.72, 0.88] };   // 秒。start: 回り始める、open: 10時（300°）を向く、turn: 一回転し終わる、from: 刀身が開き始める向き（度）
// 連続技の振り下ろし（秒は同じ時計）。turn: [時刻, 体の回転（度。右腕なら時計回り）] の並び。背中側を通って右肩を相手へ向けた所（約290°）で当て、残りは向き直る
const FRAME_CHOP = { turn: [[0, 0], [0.15, 34], [0.34, 170], [0.52, 288], [0.76, 304], [1.14, 360]], jump: [0.13, 0.26], cut: [0.42, 0.54], follow: [0.74, 0.98], open: [0.16, 0.36], light: [0.40, 0.45, 0.66, 0.80], fold: [0.82, 1.14], end: 1.46 };
const FRAME_CPILE_TURN = [[0, 0], [0.18, 40], [0.40, -10], [0.72, -4], [0.95, 0]];      // 連続技の杭: 引いて（＋）、ねじ込む
const fTrack = (K, t) => { for (let i = 1; i < K.length; i++) if (t < K[i][0]) { const [t0, a] = K[i - 1], [t1, b] = K[i]; return a + (b - a) * (t - t0) / (t1 - t0); } return K[K.length - 1][1]; };
const fTrackSmooth = (K, t) => (fTrack(K, t - 0.03) + fTrack(K, t) * 2 + fTrack(K, t + 0.03)) / 4;      // 角を丸める
const FRAME_PILE_TIME = 1.2;           // パイルバンカーの、踏み込みから戻るまでの時間（秒）
const _fm = { in: { d: 0, yaw: 0, o: null }, t: new Float64Array(FN), a: new Float64Array(FN), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion(), q4: new THREE.Quaternion(),
  v: new THREE.Vector3(), v2: new THREE.Vector3(), v3: new THREE.Vector3(), e: new THREE.Euler(0, 0, 0, 'YXZ'), m: new THREE.Matrix4(), P: { pel: [0, 0, 0], L: {}, R: {}, AL: [0, 0, 0, 0], AR: [0, 0, 0, 0] } };
const fSmooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const fWrap = (d) => { d = (d + 180) % 360; return (d < 0 ? d + 360 : d) - 180; };
const FDEG = 180 / Math.PI;

function createFrameMotion(yaw) {
  const p = FRAME_POSES.STAND.slice();
  return { p, v: new Float64Array(FN), w: { aim: 0, air: 0, brake: 0, land: 0, alert: 0, move: 0 }, yaw, turning: false, time: 0, kick: 0, lead: 1, hold: 0, spd: 0, skid: 0, brakeTop: 0, brakeHold: 0, wasAir: false, vy: 0, landTo: 0, slash: null, hit: [0, 0, 0], lastHit: null,
    foot: { L: newFrameFoot(), R: newFrameFoot() }, planted: false, g: { L: 0, R: 0 }, gnd: { L: newFrameGround(), R: newFrameGround() }, ground: 1, dirF: 0, dirR: 0, aimDir: null, wreckFrom: null, wreckT: 0, fresh: true,
    cv: { cr: 0, turn: FRAME_COVER.turn, in: 0, ox: 0, oz: 0, w: 0, on: false, side: 0, yaw: 0, gap: 0, top: 0, L: 0, R: 0, hold: { L: 0, R: 0 }, hi: { L: 0, R: 0 }, x: 0, z: 0, app: 0, near: false, prog: 0, from: 0, spd: 0, keep: 0, now: 0, hit: 9, hard: 0 } };
}
function newFrameFoot() { return { x: 0, z: 0, yaw: 0, t: 1, fx: 0, fz: 0, fyaw: 0 }; }
function resetFrameMotion(rig) { endWreckScatter(rig); if (rig && rig.frame) rig.frame.mo = null; }
// 被弾のよろめき（11-combat.js の applyImpactImpulseTo…）。x・z は弾の進む向き
function noteFrameHit(m, force, dir) { if (dir) m.frameHit = { x: dir.x, z: dir.z, k: Math.min(1.4, 0.35 + force / 22) }; }

const fAdd = (t, k, v) => { t[FC[k]] += v; };
function fMix(t, b, w, from = 0, to = FN) { if (w > 0.0005) for (let i = from; i < to; i++) t[i] += (b[i] - t[i]) * w; }
const FA0 = FC.La0, FA1 = FC.Ra3 + 1;      // 腕の値の範囲

// 一回転する斬撃の、t 秒での体の回転（度。上から見て時計回り）・刀身の開き（0〜1）・プラズマの強さ（0〜1）
function getFrameSpin(t, out) {
  const Q = FRAME_SPIN, h = (x, a, va, b, vb, w) => { const x2 = x * x, x3 = x2 * x; return a * (2 * x3 - 3 * x2 + 1) + va * w * (x3 - 2 * x2 + x) + b * (3 * x2 - 2 * x3) + vb * w * (x3 - x2); };
  const s = Q.start, w = Q.open - s;
  out.turn = t <= s || t >= Q.turn ? 0 : t < Q.open ? h((t - s) / w, 0, 200, 300, 950, w) : h((t - Q.open) / (Q.turn - Q.open), 300, 950, 360, 0, Q.turn - Q.open);
  const u = t >= Q.open ? 1 : Math.min(1, Math.max(0, (out.turn - Q.from) / (300 - Q.from)));
  out.open = t <= s ? 0 : t < Q.fold[0] ? u * u * (2 - u) : 1 - fSmooth((t - Q.fold[0]) / (Q.fold[1] - Q.fold[0]));
  out.light = fSmooth((t - Q.open + 0.05) / 0.05) * (1 - fSmooth((t - Q.light[0]) / (Q.light[1] - Q.light[0])));
  return out;
}

// ---------------------------------------------------------------- カバー
// 進む先で最初にぶつかる障害物が腰高の遮蔽物で、いまの勢いで届くなら、_fm.in に距離と壁の向きを入れて返す（見た目だけに使う）
// ダッシュの踏み切りで少し浮いているあいだも滑り込める（高く跳んでいるときは除く）
function canFrameSlideIn(m) { return !m.isDestroyed && !m.vault && !m.dropLocked && m.state !== 'JUMP' && m.state !== 'MELEE' && (m.isGrounded || (m.vel.y < 6 && m.pos.y - getGroundHeightAt(m.pos.x, m.pos.z) < 1.6)); }
function findFrameCoverAhead(m, more) {
  const Q = FRAME_COVER_IN, spd = Math.hypot(m.vel.x, m.vel.z), R = MECH_RADIUS + 0.05;
  if (spd < (more > 1 ? 0.3 : 1.5) || !canFrameSlideIn(m)) return null;      // 始めたあとは、着く直前にゆっくりになっても続ける
  const ux = m.vel.x / spd, uz = m.vel.z / spd, reach = Math.min(Q.max, spd * Q.coast) * more + (more > 1 ? 0.6 : 0), x = m.pos.x, z = m.pos.z;
  let best = null, bd = reach, bx = false;
  for (const o of obstacles) {
    if (Math.abs(o.x - x) > o.halfW + R + reach || Math.abs(o.z - z) > o.halfD + R + reach || m.pos.y >= o.topY - 0.1 || m.pos.y < o.baseY - 1) continue;
    const ax = Math.abs(ux) < 1e-3 ? -Infinity : ((ux > 0 ? o.x - o.halfW - R : o.x + o.halfW + R) - x) / ux, az = Math.abs(uz) < 1e-3 ? -Infinity : ((uz > 0 ? o.z - o.halfD - R : o.z + o.halfD + R) - z) / uz, alongX = ax > az, d = Math.max(ax, az);
    if (d < -0.5 || d > bd) continue;
    if (alongX ? Math.abs(z + uz * d - o.z) > o.halfD + R * 0.6 : Math.abs(x + ux * d - o.x) > o.halfW + R * 0.6) continue;
    best = o; bd = d; bx = alongX;
  }
  if (!best || !best.isWaistHigh || Math.abs(bx ? ux : uz) < Q.face) return null;
  // 斜めに当たって壁沿いに流れ、端の外へ抜けてしまいそうなら始めない（正面寄りの前ブーストは、端で止まる。11l の updateCoverEdge）
  if (more === 1 && !(m.state === 'BOOST' && Math.abs(bx ? ux : uz) > VAULT_SIDE_FACE)) {
    const end = bx ? z + uz * reach - best.z : x + ux * reach - best.x;
    if (Math.abs(end) > (bx ? best.halfD : best.halfW) + R * 0.6) return null;
  }
  const q = _fm.in; q.d = Math.max(0, bd); q.yaw = bx ? (ux > 0 ? -Math.PI / 2 : Math.PI / 2) : (uz > 0 ? Math.PI : 0); q.o = best;
  return q;
}
// 接している壁の向き・すき間・高さと、どちらの肩を当てるか（side: 1=左肩、-1=右肩）、腕ごとの「遮蔽から出す」度合いを決める
function updateFrameCover(mo, m, dt) {
  const C = mo.cv, Q = FRAME_COVER, active = isCoverActive(m) && !m.isDestroyed, k = (r) => (dt > 0 ? 1 - Math.exp(-r * dt) : 1);
  const viewer = m.viewerGroundY !== undefined;
  // 滑り込み: 勢いで壁に届くと分かったら始める。全速で壁に触れたときは、ブーストが終わってカバー状態になるのを待たずに、カバーの姿勢へつなぐ
  // 斜めに当たって壁沿いに流れているあいだ（rub）は、滑り込みの姿勢のまま待つ。途切れさせると、カバーに入ったときにもう一度沈んで、動きが2回出る
  let ahead = active || viewer ? null : findFrameCoverAhead(m, C.near ? 1.35 : 1);
  const spd = Math.hypot(m.vel.x, m.vel.z), wall = !active && !viewer && C.near && canFrameSlideIn(m) ? findTouchingCoverObstacle(m) : null;
  const rub = wall && (!ahead || wall === C.obs || ahead.d < 0.12) ? wall : null, touch = rub && (C.on || spd < 6) ? rub : null;
  if (rub) ahead = null;
  const on = active || Boolean(touch), first = on && !C.on, came = C.near || Boolean(m.coverSnapped);
  if (first && m.coverSnapped) C.now = 0.6;      // 横滑りから張り付いた（11l-vault.js）: 肩を壁に当てる
  if (on) m.coverSnapped = false;
  if (ahead && !on) {
    if (!C.near) { C.from = Math.max(1.5, ahead.d); C.spd = 0; C.prog = 0; }
    C.yaw = ahead.yaw; C.obs = ahead.o; C.prog = Math.max(C.prog, 1 - ahead.d / C.from); C.spd = Math.max(C.spd, Math.hypot(m.vel.x, m.vel.z));
  }
  const start = Boolean(ahead) && !on && !C.near;
  C.near = Boolean(ahead) || Boolean(rub);
  C.app += ((C.near && !on ? 1 : 0) - C.app) * k(C.near && !on ? 20 : 12);      // 一気に沈む
  if (C.app < 0.001 && !C.near) C.app = 0;
  if ((ahead || rub) && !on) C.now = fSmooth((spd - 4) / 13);      // 速いあいだは低く伸びきり、勢いが落ちるにつれて体を起こして壁に備える
  if (first && came) { C.keep = FRAME_COVER_IN.keep; C.hit = 0; C.hard = 0.55 + 0.45 * C.now; }      // 壁に肩が当たる
  else C.hit += dt;
  C.keep = Math.max(0, C.keep - dt);
  if (on) {
    const o = viewer ? null : (active && m.cover.obs) || touch || findTouchingCoverObstacle(m);      // 対人VS の相手機には obs が届かない
    if (o) {
      const dx = THREE.MathUtils.clamp(m.pos.x, o.x - o.halfW, o.x + o.halfW) - m.pos.x, dz = THREE.MathUtils.clamp(m.pos.z, o.z - o.halfD, o.z + o.halfD) - m.pos.z;
      const alongX = Math.abs(dx) > Math.abs(dz);      // 角に接しているときは、離れている軸の面を壁とみなす
      C.yaw = alongX ? (dx > 0 ? -Math.PI / 2 : Math.PI / 2) : (dz > 0 ? Math.PI : 0);
      C.gap = Math.max(Math.abs(dx), Math.abs(dz)); C.top = o.topY - m.pos.y;
    } else if (viewer || first) { C.yaw = Number.isFinite(m.cover.baseYaw) ? m.cover.baseYaw : m.yaw; C.gap = MECH_RADIUS + 0.1; C.top = 2.1; }
  }
  const cn = on && active ? m.cover.corner : null;
  C.cr += ((cn ? 1 : 0) - C.cr) * (C.w < 0.05 ? 1 : k(cn ? 14 : 9));
  if (cn) {      // 角撃ち: 壁側の肩は、角と反対の側。体は角へ向く
    C.yaw = Math.atan2(-cn.nx, -cn.nz); C.top = 0.8; C.ox = cn.ox; C.oz = cn.oz;
    if (viewer) C.gap = MECH_RADIUS; else C.gap = (cn.x - m.pos.x) * cn.nx + (cn.z - m.pos.z) * cn.nz;
    C.in = viewer ? cn.hide : getCornerInside(m);
    C.side = cn.ox * Math.cos(C.yaw) - cn.oz * Math.sin(C.yaw) > 0 ? 1 : -1;
  } else if (on || start) {
    // 自機: 画面の中央より左に映っていれば左肩、右なら右肩（中央付近では今の肩のまま）。ほかの機体: 相手のいる側へ胸を向ける
    let x = 0;
    if (viewer) x = -1;
    else if (m === mech) x = _fm.v.set(m.pos.x, m.pos.y + MESSIAH_CORE_Y, m.pos.z).project(camera).x;
    else { const t = (m.lock && m.lock.lockedTarget) || mech; x = -((t.pos.x - m.pos.x) * Math.cos(C.yaw) - (t.pos.z - m.pos.z) * Math.sin(C.yaw)) / 20; }
    if (Number.isFinite(x) && (start || (first && !came) || !C.side || (C.keep <= 0 && Math.abs(x) > Q.dead && C.L < 0.05 && C.R < 0.05))) C.side = x <= 0 ? 1 : -1;
  }
  if (dt > 0 && start) { mo.v[FC.pz] -= 2.6; mo.v[FC.lean] += 130; mo.v[FC.rol] -= 90 * C.side; mo.v[FC.head] -= 80; }      // 踏み切って、体を落とす
  if (dt > 0 && first && came) { const f = C.hard; mo.v[FC.px] += 1.8 * f * C.side; mo.v[FC.pz] -= 1.6 * f; mo.v[FC.rol] += 150 * f * C.side; mo.v[FC.lean] += 150 * f; mo.v[FC.head] -= 160 * f; }
  C.on = on;
  C.w += ((on ? 1 : 0) - C.w) * k(on ? (C.keep > 0 ? 15 : 8) : 13);
  if (C.w < 0.001 && !on) C.w = 0;
  // 撃つ腕だけを出す。近接武器の腕は出さない
  const L = m.lock, tgt = L && L.lockedTarget && L.lockedTarget.alive !== false;
  for (const [a, key, q, rc] of [['L', 'LEFT', L && L.left, m.leftRecoil || 0], ['R', 'RIGHT', L && L.right, m.rightRecoil || 0]]) {
    const w = m.equippedArms && WEAPONS[m.equippedArms[key]], gun = active && w && (cn ? isCornerArm(m, key) : !w.isMelee);
    const shot = rc > 0.02 || Boolean(q && (q.burstRemaining > 0 || q.recoilTimer > 0));
    C.hold[a] = shot ? Q.hold : Math.max(0, C.hold[a] - dt);
    const soon = tgt && (m !== mech || autoFire) && q && q.lockProgress > 0 && q.aimRemaining !== null && q.reloadTimer <= 0 && !q.pendingReload && q.aimRemaining < Q.ready * getStableBurstAimSpeedMul(m);
    const to = gun && (C.hold[a] > 0 || soon) ? 1 : 0;
    C[a] += (to - C[a]) * k(to ? (shot ? 30 : 13) : 8);
    C.hi[a] = w && getWeaponSlot(m, key) === 'upper' ? C[a] : 0;
  }
  // 見た目だけ、壁に肩が当たる所まで寄せる
  const d = THREE.MathUtils.clamp(C.gap - Q.reach - 0.05 * Math.max(C.L, C.R), 0, 1.6) * C.w;
  C.x = -Math.sin(C.yaw) * d; C.z = -Math.cos(C.yaw) * d;
  // 角撃ち: 撃つときは体ごと角の外へ滑らせ、的のほうへ向き直る。壁側の腕で撃つときは、もっと深く
  const N = FRAME_CORNER, near = C.side > 0 ? C.R : C.L, far = C.side > 0 ? C.L : C.R, w = C.cr * C.w;
  C.turn = Q.turn + (N.turn[0] - Q.turn + (N.turn[1] - N.turn[0]) * near + (N.turn[2] - N.turn[1] * near - N.turn[0] * (1 - near)) * far) * C.cr;
  const to = N.in[0] + (N.in[1] - N.in[0]) * near, inTo = to + (N.in[2] - to) * far, slip = THREE.MathUtils.clamp(C.in - inTo, -0.4, 2.6) * w;
  C.x += C.ox * slip; C.z += C.oz * slip;
  return C;
}

// 機体の状態から目標の姿勢を作る。T に書く
function buildFrameTarget(T, mo, m, rig, dt) {
  const P = FRAME_POSES, W = mo.w, st = m.messiahStance || {}, ease = (k, v, rate) => { W[k] += (v - W[k]) * (dt > 0 ? 1 - Math.exp(-rate * dt) : 1); return W[k]; };
  const sy = Math.sin(mo.yaw), cy = Math.cos(mo.yaw);
  const f = -m.vel.x * sy - m.vel.z * cy, r = m.vel.x * cy - m.vel.z * sy, spd = Math.hypot(f, r);
  const alert = isAlertStance(m), C = mo.cv, cover = C.w;
  const boost = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.state === 'MELEE';
  const retro = m.airBrakeActive && m.airBrakeTimer > 0;
  // 進む向きはなめらかに変える
  const kd = dt > 0 ? 1 - Math.exp(-16 * dt) : 1;
  if (spd > 0.8) { mo.dirF += (f / spd - mo.dirF) * kd; mo.dirR += (r / spd - mo.dirR) * kd; }
  const dn = Math.max(0.01, Math.hypot(mo.dirF, mo.dirR)), df = mo.dirF / dn, dr = mo.dirR / dn;
  const wF = Math.max(0, df) ** 2, wB = Math.max(0, -df) ** 2, wR = Math.max(0, dr) ** 2, wL = Math.max(0, -dr) ** 2;
  const lead = mo.lead > 0 ? '' : '_M';

  T.set(P.STAND);
  // ---- 地上を滑る
  const move = ease('move', THREE.MathUtils.clamp((spd - 1.5) / (boost ? 9 : 20), 0, boost ? 1 : 0.75), 11);
  if (move > 0.002) {
    const g = _fm.a; g.fill(0);
    for (const [k, w] of [['GLIDE_F' + lead, wF], ['GLIDE_B', wB], ['SLIDE_R', wR], ['SLIDE_R_M', wL]]) if (w > 0) for (let i = 0; i < FN; i++) g[i] += P[k][i] * w;
    fMix(T, g, move);
  }
  // ---- 止まる: 前後は BRAKE、左右は STOP
  // 摩擦で減速しているとき（推力なしで滑っている・逆噴射・急ブレーキ）は、減速の強さに応じて深く沈む。止まるときはゆっくり立ち直る
  const decel = dt > 0 ? Math.max(0, (mo.spd - spd) / dt) : 0; mo.spd = spd;
  const thrust = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'JUMP' || m.state === 'MELEE';
  const skidTo = m.isGrounded && !thrust && spd > 1.2 ? Math.min(1, decel / FRAME_SKID_DECEL) * fSmooth((spd - 1.2) / 3) : 0;
  mo.skid += (skidTo - mo.skid) * kd;
  let brakeTo = Math.max(mo.skid, (retro || m.state === 'BRAKE') && spd > 0.8 ? Math.min(1, spd / 4) : 0);
  if (brakeTo > 0.3 && brakeTo >= mo.brakeTop) { mo.brakeTop = brakeTo; mo.brakeHold = FRAME_BRAKE_HOLD; }     // 止まってからも一拍、沈んだまま
  else if (thrust || !m.isGrounded || (mo.brakeHold -= dt) <= 0) mo.brakeTop = 0;
  brakeTo = Math.max(brakeTo, mo.brakeTop);
  const brake = ease('brake', brakeTo, brakeTo > W.brake ? 26 : 3.4);
  if (brake > 0.002) {
    fMix(T, P.BRAKE, brake * wF); fMix(T, P.BRAKE_B, brake * wB);
    fMix(T, P.STOP_R, brake * wR); fMix(T, P.STOP_R_M, brake * wL);
  }
  const lat = (st.brake || 0) / Math.max(0.01, MECH_PARAMS.BRAKE_BANK_MAX);   // 横滑りの減速（右へ滑っていれば正）
  if (lat > 0) fMix(T, P.STOP_R, Math.min(1, lat)); else fMix(T, P.STOP_R_M, Math.min(1, -lat));
  // ---- 着地・段差で沈む
  // 着地: 落ちてきた速さに応じて深く沈み、膝で受け止めてから、ゆっくり立ち上がる
  if (m.isGrounded && mo.wasAir && mo.vy < -4) { mo.landTo = THREE.MathUtils.clamp(0.55 + (-mo.vy - 4) / 22, 0.55, 1); mo.v[FC.pz] -= 1.1 * mo.landTo; mo.v[FC.lean] += 60 * mo.landTo; }
  mo.wasAir = !m.isGrounded; if (!m.isGrounded) mo.vy = m.vel.y;
  if (thrust || !m.isGrounded) mo.landTo = Math.min(mo.landTo, 0); else if (W.land > mo.landTo - 0.06) mo.landTo = 0;
  ease('land', mo.landTo, mo.landTo > W.land ? 24 : thrust || !m.isGrounded ? 14 : FRAME_LAND_RISE);
  fMix(T, P.LAND, Math.max(fSmooth(W.land), 0.6 * fSmooth((m.stepLift ? m.stepLift.crouch : 0) * 1.15)));
  // ---- 空中
  const air = ease('air', m.isGrounded ? 0 : 1, m.isGrounded ? 22 : 15);
  if (air > 0.002) {
    const g = _fm.a, vy = m.vel.y, up = fSmooth((vy - 3) / 6), fall = fSmooth((-3 - vy) / 9);
    g.set(P['TUCK' + lead]); fMix(g, P['JUMP' + lead], up); fMix(g, P['FALL' + lead], fall);
    const h = Math.min(1, spd / 24) * 0.9 * (1 - 0.45 * fall);
    const s = wF + wB + wR + wL;
    if (h > 0.01) {
      const h1 = _fm.t2 || (_fm.t2 = new Float64Array(FN)); h1.fill(0);
      for (const [k, w] of [['FLY_F' + lead, wF], ['FLY_B', wB], ['FLY_R', wR], ['FLY_R_M', wL]]) if (w > 0) for (let i = 0; i < FN; i++) h1[i] += P[k][i] * w / s;
      fMix(g, h1, h);
    }
    if (retro) fMix(g, P.FLY_B, 0.6);
    fMix(T, g, air);
  }
  // ---- カバー・安定射撃（左足 → 右足の順に踏み鳴らし、腰を落として杭を打つ）
  const out = Math.max(C.L, C.R), sfx = C.side < 0 ? '_M' : '';      // out: 腕を出して撃つ度合い
  if (C.app > 0) { fMix(T, P['COVER_A' + sfx], C.app); const slow = C.app * (1 - C.now); fMix(T, P['COVER' + sfx], 0.6 * slow); fAdd(T, 'pz', 0.17 * slow); }
  fMix(T, P['COVER' + sfx], cover);
  const HT = FRAME_COVER_IN.hit, hit = C.hit < HT[2] ? C.hard * fSmooth(C.hit / HT[0]) * (1 - fSmooth((C.hit - HT[1]) / (HT[2] - HT[1]))) : 0;      // 当たって潰れ、一拍こらえてから待機へ戻る
  fMix(T, P['COVER_H' + sfx], hit * cover * (1 - out));
  fMix(T, P['COVER_S' + sfx], cover * out);
  const flat = 1 - C.cr;      // 角撃ちでは、壁の上へ出す動きを使わない
  fMix(T, P['CORNER' + sfx], cover * C.cr); fMix(T, P['CORNER_S' + sfx], cover * C.cr * out);
  if (cover > 0.001) {
    const U = getFrameSize(rig.frame) * FRAME_KK, up = THREE.MathUtils.clamp((C.top - 0.1) / U - FRAME_COVER.arm, 0, 0.56) * out;      // 警戒中は壁の高さによらず低く沈む。撃つときだけ、上げた腕が壁を越える分だけ伸び上がる（足は寄せ、上体を起こす）
    fAdd(T, 'pz', (up + FRAME_COVER.upper * Math.max(C.hi.L, C.hi.R) * flat) * cover); fAdd(T, 'lean', -18 * up * cover); fAdd(T, 'head', 80 * up * cover);
    for (const c of ['Lx', 'Ly', 'Rx', 'Ry']) T[FC[c]] *= 1 - 1.15 * up * cover;
  }
  const farArm = C.side < 0 ? 'L' : 'R', far = C[farArm] * cover * flat;
  // 撃つときだけ、足と腰をカメラ側へ開き、胸はひねって敵の側へ残す
  const back = FRAME_COVER.open * out * cover * flat;
  if (back > 0.01) {
    const a = -C.side * back, ca = Math.cos(a / FDEG), sa = Math.sin(a / FDEG);
    for (const [kx, ky] of [['px', 'py'], ['Lx', 'Ly'], ['Rx', 'Ry']]) { const x = T[FC[kx]], y = T[FC[ky]]; T[FC[kx]] = x * ca - y * sa; T[FC[ky]] = y * ca + x * sa; }
    fAdd(T, 'Lyaw', a); fAdd(T, 'Ryaw', a); fAdd(T, 'yaw', a * 0.5);
  }
  fAdd(T, 'twist', C.side * (FRAME_COVER.twist * far + back * 0.5));
  if (alert || W.alert > 0.003) {
    ease('alert', alert ? 1 : 0, 9);
    const pL = alert ? seqProg(st.seq, ALERT_SEQ_LEFT) : 1, pR = alert ? seqProg(st.seq, ALERT_SEQ_RIGHT) : 1, pA = alert ? seqEase(st.seq, ALERT_SEQ_ANCHOR) : 1, w = W.alert;
    const A = P.ANCHOR;
    fMix(T, A, alert ? fSmooth(pL * 1.2) * w : w, FC.Lx, FC.Lx + 8);
    fMix(T, A, alert ? fSmooth(pR * 1.2) * w : w, FC.Rx, FC.Rx + 8);
    fMix(T, A, (0.35 * pL + 0.25 * pR + 0.4 * pA) * w, 0, FC.Lx);
    if (alert) {
      const lL = stompLift(pL), lR = stompLift(pR);
      fAdd(T, 'Lz', 0.24 * lL); fAdd(T, 'Rz', 0.24 * lR); fAdd(T, 'Lpit', 12 * lL); fAdd(T, 'Rpit', 12 * lR);
      fAdd(T, 'px', 0.14 * (lR - lL)); fAdd(T, 'rol', 9 * (lR - lL)); fAdd(T, 'pz', 0.05 * Math.max(lL, lR) - 0.06 * Math.max(stompDip(pL), stompDip(pR)));
    }
  }
  // ---- 斬撃
  const at = m.melee;
  if (at && !at.off && at !== mo.slashOf) {      // 攻撃が始まった。連続技なら、前の一振りの姿勢と体の向きから続ける
    const right = at.arm === 'RIGHT', from = mo.slash;
    mo.slash = { t: 0, right, w: 0, w0: from ? from.w : 0, base: from ? fWrap((mo.turn || 0) * FDEG) : 0, combo: Boolean(at.combo), spin: at.weapon === 'BL' && getBladeGun(rig, m, right ? 'r' : 'l') ? { turn: 0, open: 0, light: 0, trail: 0 } : null, pile: at.weapon === 'PB', turn: 0 };
  }
  mo.slashOf = at;
  let slash = 0, spin = 0;
  mo.thrust = 0;
  if (mo.slash) {
    const s = mo.slash, g = _fm.a, t0 = s.t; s.t += dt * getMeleeRate();
    const sgn = s.right ? 1 : -1;      // 体の回転（＋＝左回り）の、左右の腕での符号
    if (m.melee && m.melee.off) s.off = true;      // 途中でやめた: 動きは終わりまで続くが、刃は光らない
    if (s.spin && s.combo) {      // 連続技のブレード: 裏拳のように半回転して跳び、振り下ろす
      const Q = FRAME_CHOP, t = s.t, sfx = s.right ? '' : '_M', q = s.spin, L = Q.light;
      q.turn = fTrackSmooth(Q.turn, t);
      q.open = fSmooth((t - Q.open[0]) / (Q.open[1] - Q.open[0])) * (1 - fSmooth((t - Q.fold[0]) / (Q.fold[1] - Q.fold[0])));
      q.light = s.off ? 0 : fSmooth((t - L[0]) / (L[1] - L[0])) * (1 - fSmooth((t - L[2]) / (L[3] - L[2])));
      q.trail = t < 0.70 ? q.light : 0;
      if (t0 < 0.13 && t >= 0.13) { mo.v[FC.pz] += 2.2; mo.v[FC.lean] -= 140; }                                  // 踏み切り: 巻いた体がはじける
      if (t0 < 0.46 && t >= 0.46) { mo.v[FC.pz] -= 2.4; mo.v[FC.lean] += 220; mo.v[FC[(s.right ? 'R' : 'L') + 'a1']] -= 260; }      // 叩き下ろし: 体ごと落とす
      slash = spin = Math.max(s.w0 * (1 - fSmooth((t - 0.2) / 0.1)), fSmooth(t / 0.07)) * (1 - fSmooth((t - 1.06) / (Q.end - 1.06)));
      g.set(P['CHOP_C' + sfx]); fMix(g, P['CHOP_J' + sfx], fSmooth((t - Q.jump[0]) / (Q.jump[1] - Q.jump[0]))); fMix(g, P['CHOP_H' + sfx], fSmooth((t - Q.cut[0]) / (Q.cut[1] - Q.cut[0]))); fMix(g, P['CHOP_F' + sfx], fSmooth((t - Q.follow[0]) / (Q.follow[1] - Q.follow[0])));
      fMix(T, g, slash);
      T[FC.hyaw] += THREE.MathUtils.clamp(-fWrap(-sgn * q.turn), -58, 58) * slash * fSmooth((t - 0.36) / 0.12);      // 当てるころには、顔は相手へ
      s.turn = -sgn * q.turn;
      if (t >= Q.end) mo.slash = null;
    } else if (s.spin) {      // プラズマブレードの初撃: 一回転して斬り上げる（左腕は時計回り、右腕はその左右反転）
      const Q = FRAME_SPIN, t = s.t;
      getFrameSpin(t, s.spin);
      if (s.off) s.spin.light = 0;
      s.spin.trail = t < Q.hold - 0.06 ? s.spin.light : 0;
      const sfx = s.right ? '_M' : '';
      if (t0 < Q.start && t >= Q.start) { mo.v[FC.lean] += 150; mo.v[FC.py] -= 1.6; }                      // 踏み切り: 体を前へ投げ出す
      if (t0 < Q.open && t >= Q.open) { mo.v[FC.py] -= 1.0; mo.v[FC.pz] -= 0.7; mo.v[FC.lean] += 120; }    // 踏み込み: 足で止めた勢いが、腰から上へ抜ける
      slash = spin = Math.max(s.w0 * (1 - fSmooth((t - 0.2) / 0.1)), fSmooth(t / 0.07)) * (1 - fSmooth((t - Q.down - 0.08) / (Q.end - Q.down - 0.08)));
      g.set(P['SPIN_D' + sfx]); fMix(g, P['SPIN_W' + sfx], fSmooth((t - 0.06) / 0.12)); fMix(g, P['SPIN_E' + sfx], fSmooth((t - Q.rise[0]) / (Q.rise[1] - Q.rise[0]))); fMix(g, P['SPIN_R' + sfx], fSmooth((t - Q.hold) / (Q.down - Q.hold)));
      fMix(T, g, slash, 0, FC.Lx); fMix(T, g, slash * (1 - air), FC.Lx, FA0); fMix(T, g, slash, FA0, FA1);
      s.turn = sgn * s.spin.turn;
      if (t >= Q.end) mo.slash = null;
    } else if (s.pile) {      // パイルバンカー: 杭が出る時刻（PILE_FIRE_DELAY）に、腕が伸びきるように
      const x = s.t / FRAME_PILE_TIME, sfx = s.right ? '' : '_M', go = fSmooth((s.t - PILE_FIRE_DELAY + 0.13) / 0.11);
      if (t0 < 0.12 && s.t >= 0.12) { mo.v[FC.lean] += 120; mo.v[FC.py] -= 0.8; }      // 踏み切り: 肩から突っ込む
      if (t0 < PILE_FIRE_DELAY - 0.06 && s.t >= PILE_FIRE_DELAY - 0.06) { mo.v[FC.py] -= 0.9; mo.v[FC.pz] -= 0.4; mo.v[FC.lean] += 90; }   // 踏み込み: 足で止めた勢いを、腰から腕へ
      slash = Math.max(s.w0 * (1 - fSmooth((s.t - 0.2) / 0.1)), fSmooth(x / 0.06)) * (1 - fSmooth((x - 0.68) / 0.32));
      const cp = s.combo ? 'C' : '';      // 連続技: 前の一振りの反動で大きく引き、体をねじ込む
      if (s.combo) s.turn = -sgn * fTrackSmooth(FRAME_CPILE_TURN, s.t);
      g.set(P[cp + 'PILE_W' + sfx]); fMix(g, P[cp + 'PILE_E' + sfx], go);
      fMix(T, g, slash * (1 - 0.35 * air));
      mo.thrust = s.off ? 0 : go * slash;
      if (x >= 1) mo.slash = null;
    } else {
      const x = s.t / FRAME_SLASH_TIME, sfx = s.right ? '' : '_M';
      slash = fSmooth(x / 0.10) * (1 - fSmooth((x - 0.78) / 0.22));
      g.set(P['SLASH_W' + sfx]); fMix(g, P['SLASH_E' + sfx], fSmooth((x - 0.50) / 0.18));
      fMix(T, g, slash * (1 - 0.35 * air));
      if (x >= 1) mo.slash = null;
    }
    s.w = slash;
  }
  mo.turn = mo.slash ? (mo.slash.turn + mo.slash.base * (1 - fSmooth(mo.slash.t / 0.2))) / FDEG : 0;

  // ---- 立っているときの揺れ: 呼吸・重心の移動・見回し
  const calm = (1 - move) * (1 - air) * (1 - slash), n = mo.time;
  fAdd(T, 'pz', (Math.sin(n * 1.9) * 0.008) * calm); fAdd(T, 'px', Math.sin(n * 0.53) * 0.022 * calm * (1 - W.alert)); fAdd(T, 'rol', -Math.sin(n * 0.53) * 1.6 * calm);
  fAdd(T, 'lean', Math.sin(n * 1.9 - 0.7) * 1.3 * calm); fAdd(T, 'twist', Math.sin(n * 0.71) * 1.8 * calm);
  for (const a of ['L', 'R']) { const o = a === 'L' ? 0 : 1.1; fAdd(T, a + 'a1', Math.sin(n * 1.9 - 1.2 - o) * 2.2 * calm); fAdd(T, a + 'a3', Math.sin(n * 1.9 - 1.6 - o) * 2.6 * calm); }
  // 滑っているあいだの細かい揺れ
  const hum = move * (1 - air); fAdd(T, 'pz', Math.sin(n * 17) * 0.006 * hum); fAdd(T, 'lean', Math.sin(n * 13) * 0.7 * hum);

  // ---- 上体を照準の向きへ、狙う・頭
  const diff = fWrap((m.yaw - mo.yaw) * FDEG);
  const turnBack = diff * (1 - cover) * (1 - 0.8 * C.app); fAdd(T, 'yaw', 0.2 * turnBack); fAdd(T, 'twist', 0.8 * turnBack);
  const tgt = m.lock && m.lock.lockedTarget && m.lock.lockedTarget.alive !== false ? m.lock.lockedTarget : null;
  const firing = m.leftRecoil > 0.02 || m.rightRecoil > 0.02;
  if (firing) mo.hold = FRAME_AIM_HOLD; else mo.hold = Math.max(0, mo.hold - dt);     // 撃ったら、すぐ構えて少しのあいだ保つ
  const aim = ease('aim', (tgt || alert || mo.hold > 0) && !C.on && !m.isDestroyed ? 1 : 0, firing ? 40 : 10) * (1 - Math.max(slash * 0.9, spin));
  const S = getFrameSize(rig.frame), shY = m.pos.y + 2.55 * S, d = _fm.v3;
  mo.aimDist = 60;
  if (tgt) { const c = getFrameTargetCenter(tgt); d.set(c.x - m.pos.x, c.y - shY, c.z - m.pos.z); mo.aimDist = Math.max(8, d.length()); d.normalize(); }
  else { const e = -(m.pitch || 0); d.set(-Math.sin(m.yaw) * Math.cos(e), Math.sin(e), -Math.cos(m.yaw) * Math.cos(e)); }
  if (!mo.aimDir) mo.aimDir = d.clone();
  mo.aimDir.lerp(d, dt > 0 ? 1 - Math.exp(-18 * dt) : 1).normalize();
  const elev = Math.asin(THREE.MathUtils.clamp(mo.aimDir.y, -1, 1)) * FDEG;
  // 上下を狙うときは上体も傾ける
  const tilt = THREE.MathUtils.clamp(-elev, -50, 45);
  fAdd(T, 'lean', (tilt > 0 ? 0.22 : 0.42) * tilt * aim);
  const bodyPitch = T[FC.pit] + T[FC.lean] + T[FC.tp] * air, twistNow = T[FC.yaw] + T[FC.twist];
  const phf = elev + bodyPitch - FRAME_AIM_TILT, yawTo = fWrap(Math.atan2(-mo.aimDir.x, -mo.aimDir.z) * FDEG - mo.yaw * FDEG) - twistNow;
  for (const [a, s] of [['L', 1], ['R', -1]]) {
    const i = FC[a + 'a0'], out = s * yawTo;
    if (isBackArm(rig.frame, a.toLowerCase(), m)) continue;      // 背部の武器を使う腕は、構えない
    T[i] += (THREE.MathUtils.clamp(20 + out * 0.5, -10, 60) - T[i]) * aim;
    T[i + 1] += (phf - 16 - T[i + 1]) * aim;
    T[i + 2] += (out - 2 - T[i + 2]) * aim;
    T[i + 3] += (phf - T[i + 3]) * aim;
  }
  // ---- 狙っていないとき: 武器の形が見えるよう、肘から先を外へ開いて持つ（斬っている腕は除く）
  const CR = FRAME_CARRY, cw = Math.max(cover, C.app * 0.85), turnTo = yawTo * (1 - cw), phc = CR.elev + FRAME_CORNER.ready * C.cr * cover + bodyPitch - FRAME_AIM_TILT;
  for (const [a, s] of [['L', 1], ['R', -1]]) {
    const i = FC[a + 'a0'], k = CR.keep * (isBackArm(rig.frame, a.toLowerCase(), m) ? 1 : 1 - aim) * (mo.slash && mo.slash.right === (a === 'R') ? 1 - slash : 1);
    const wall = cw * (s === C.side ? 1 : 0), open = CR.out * (1 - (1 - CR.cover) * cw) - (14 + FRAME_COVER.twist * far) * wall;      // 壁側の腕は体に付け、上体をひねっても銃を壁に入れない
    T[i] += (CR.upOut * (1 - wall) - T[i]) * k;
    T[i + 1] += (phc - CR.up - T[i + 1]) * k;
    T[i + 2] += (open + THREE.MathUtils.clamp(s * turnTo, -30, 30) - T[i + 2]) * k;
    T[i + 3] += (phc - T[i + 3]) * k;
  }
  // ---- カバー中の射撃: 撃つ腕だけを遮蔽の上へ出す（最後の向きは aimFrameArms で合わせる）
  if (cover > 0.01) for (const [a, s] of [['L', 1], ['R', -1]]) {
    const i = FC[a + 'a0'], k = C[a] * cover, near = s === C.side, out = s * yawTo;
    if (k < 0.001 || isBackArm(rig.frame, a.toLowerCase(), m)) continue;
    T[i] += ((near ? 62 : -24) - T[i]) * k; T[i + 1] += ((near ? 72 : 82) - T[i + 1]) * k;
    T[i + 2] += (THREE.MathUtils.clamp(out, -75, 118) - T[i + 2]) * k; T[i + 3] += (elev - FRAME_AIM_TILT + bodyPitch * Math.cos(yawTo / FDEG) + 6 - T[i + 3]) * k;
    if (C.cr > 0.01) {      // 角撃ち: 上腕を角の外の向きへ張り出し、ひじから先だけを角の外で的へ向ける
      const q = k * C.cr, side = s * (fWrap(Math.atan2(-C.ox, -C.oz) * FDEG - mo.yaw * FDEG) - twistNow);
      T[i] += (THREE.MathUtils.clamp(side, -30, 84) - T[i]) * q; T[i + 1] += (bodyPitch * 0.5 - 12 - T[i + 1]) * q; T[i + 2] += (THREE.MathUtils.clamp(out, -80, 118) - T[i + 2]) * q; T[i + 3] += (phf - T[i + 3]) * q;
    }
  }
  const look = THREE.MathUtils.clamp(elev * 0.85, -70, 40);
  T[FC.head] = THREE.MathUtils.clamp(-look - bodyPitch, -68, 40);
  let face = mo.turn ? fWrap(yawTo - mo.turn * FDEG) : yawTo;
  if (cover > 0.001) {      // 頭は壁の向こうへ。見ている向きが壁から大きく外れても、体の横から先へは回さない。ときどき左右を見回す
    const toWall = THREE.MathUtils.clamp(fWrap((m.yaw - C.yaw) * FDEG), -FRAME_COVER.look, FRAME_COVER.look) + (tgt ? 0 : 13 * Math.sin(n * 0.8) + 6 * Math.sin(n * 1.9));
    face += (fWrap(toWall + C.side * C.turn) - twistNow - face) * cover;
  }
  T[FC.hyaw] = THREE.MathUtils.clamp(face, -72 - 12 * cover * out, 72 + 12 * cover * out) + Math.sin(n * 0.37) * 5 * calm * (1 - aim);

  // ---- 反動: 腕が跳ね上がり、肩と腰が後ろへ持っていかれる
  for (const [a, s, rc] of [['L', 1, m.leftRecoil || 0], ['R', -1, m.rightRecoil || 0]]) if (rc > 0.01) {
    const k = Math.min(1.1, rc) ** 1.4;
    if (!isBackArm(rig.frame, a.toLowerCase(), m)) { fAdd(T, a + 'a3', 24 * k); fAdd(T, a + 'a1', 15 * k); fAdd(T, a + 'a0', 7 * k); }
    fAdd(T, 'twist', s * 8 * k); fAdd(T, 'py', 0.030 * k); fAdd(T, 'lean', -5 * k); fAdd(T, 'pz', -0.012 * k);
  }
  // ---- 被弾: 弾の進む向きへよろめく
  const H = m.frameHit;
  if (H && H !== mo.lastHit) { mo.lastHit = H; mo.hit[0] = -(H.x * sy + H.z * cy) * H.k; mo.hit[1] = (H.x * cy - H.z * sy) * H.k; mo.hit[2] = 1;
    mo.v[FC.lean] += 190 * mo.hit[0]; mo.v[FC.side] -= 170 * mo.hit[1]; mo.v[FC.head] -= 260 * mo.hit[0]; mo.v[FC.px] -= 0.7 * mo.hit[1]; mo.v[FC.py] -= 0.7 * mo.hit[0]; }
  if (mo.hit[2] > 0.01) {
    const [hf, hr, k] = mo.hit;       // hf: 前へ、hr: 右へ押される
    fAdd(T, 'lean', 32 * hf * k); fAdd(T, 'side', -26 * hr * k); fAdd(T, 'py', -0.12 * hf * k); fAdd(T, 'px', -0.13 * hr * k); fAdd(T, 'twist', -12 * hr * k);
    fAdd(T, 'pz', -0.05 * k * Math.hypot(hf, hr)); fAdd(T, 'head', 14 * hf * k); fAdd(T, 'La0', 14 * k); fAdd(T, 'Ra0', 14 * k);
    mo.hit[2] *= Math.exp(-dt / 0.2);
  }
  return { air, spd, alert, cover, slash: Math.max(slash, spin / 0.9) };
}
function getFrameTargetCenter(t) { return _fm.v2.set(t.pos.x, t.pos.y + getUnitCoreY(t), t.pos.z); }
// 世界での大きさ（実寸 = 1）。骨組みのリグの拡大も含む
function getFrameSize(B) { return B.root.scale.x * (B.root.parent ? B.root.parent.scale.x : 1); }

// 足の世界の位置（x・z）と、機体の座標（左+・後ろ+、模型の単位）の行き来
function frameToLocal(mo, root, S, x, z, out) {
  const dx = (x - root.x) / S, dz = (z - root.z) / S, s = Math.sin(mo.yaw), c = Math.cos(mo.yaw);
  out.x = -(dx * c - dz * s); out.y = dx * s + dz * c;
  return out;
}
function frameToWorld(mo, root, S, x, y, out) {
  const s = Math.sin(mo.yaw), c = Math.cos(mo.yaw);
  out.x = root.x + (-x * c + y * s) * S; out.z = root.z + (x * s + y * c) * S;
  return out;
}
const _ff = { a: { x: 0, y: 0 }, b: { x: 0, z: 0 } };
// 止まっているとき、足を地面に置いたままにして、必要なら1歩ずつ踏み替える。p の足の値を書き換える
function updateFrameFeet(mo, m, T, dt, plant, S) {
  const p = mo.p, sides = ['L', 'R'];
  if (!plant) { mo.planted = false; return; }
  if (!mo.planted) {      // いまの足の場所から始める
    mo.planted = true;
    for (const a of sides) { const F = mo.foot[a]; frameToWorld(mo, m.pos, S, p[FC[a + 'x']], p[FC[a + 'y']], _ff.b); F.x = _ff.b.x; F.z = _ff.b.z; F.yaw = mo.yaw * FDEG + p[FC[a + 'yaw']]; F.t = 1; }
  }
  for (const a of sides) {      // 機体が急に別の場所へ移ったら、足も置き直す
    const F = mo.foot[a], L = frameToLocal(mo, m.pos, S, F.x, F.z, _ff.a);
    if (Math.hypot(L.x - T[FC[a + 'x']], L.y - T[FC[a + 'y']]) > 0.7) { frameToWorld(mo, m.pos, S, T[FC[a + 'x']], T[FC[a + 'y']], _ff.b); F.x = _ff.b.x; F.z = _ff.b.z; F.yaw = mo.yaw * FDEG + T[FC[a + 'yaw']]; F.t = 1; }
  }
  let worst = null, wd = 1;
  for (const a of sides) {
    const F = mo.foot[a], L = frameToLocal(mo, m.pos, S, F.x, F.z, _ff.a);
    const e = Math.max(Math.hypot(L.x - T[FC[a + 'x']], L.y - T[FC[a + 'y']]) / FRAME_STEP_DIST, Math.abs(fWrap(F.yaw - mo.yaw * FDEG - T[FC[a + 'yaw']])) / FRAME_STEP_YAW);
    if (F.t >= 1 && e > wd) { wd = e; worst = a; }
  }
  if (worst && mo.foot.L.t >= 1 && mo.foot.R.t >= 1) {
    const F = mo.foot[worst]; F.t = 0; F.fx = F.x; F.fz = F.z; F.fyaw = F.yaw;
  }
  const k = Math.min(1.8, Math.max(1, wd));    // 大きくずれたときは急いで踏み替える
  for (const a of sides) {
    const F = mo.foot[a];
    let lift = 0, pit = 0;
    if (F.t < 1) {
      F.t = Math.min(1, F.t + dt * k / FRAME_STEP_TIME);
      const x = fSmooth(F.t);
      frameToWorld(mo, m.pos, S, T[FC[a + 'x']], T[FC[a + 'y']], _ff.b);
      F.x = F.fx + (_ff.b.x - F.fx) * x; F.z = F.fz + (_ff.b.z - F.fz) * x;
      F.yaw = F.fyaw + fWrap(mo.yaw * FDEG + T[FC[a + 'yaw']] - F.fyaw) * x;
      lift = Math.sin(F.t * Math.PI) * FRAME_STEP_LIFT; pit = Math.sin(F.t * Math.PI * 2) * 16;
    }
    const L = frameToLocal(mo, m.pos, S, F.x, F.z, _ff.a), set = (n, v) => { p[FC[a + n]] = v; mo.v[FC[a + n]] = 0; };
    set('x', L.x); set('y', L.y); set('yaw', fWrap(F.yaw - mo.yaw * FDEG));
    p[FC[a + 'z']] = T[FC[a + 'z']] + lift; mo.v[FC[a + 'z']] = 0;
    fAdd(p, a + 'pit', pit * (dt > 0 ? 0.35 : 0));
    // 踏み替えるあいだ、反対の足へ重心を移す
    if (lift > 0) { const s = (a === 'L' ? -1 : 1) * lift / FRAME_STEP_LIFT; T[FC.px] += 0.045 * s; T[FC.rol] += 2.5 * s; T[FC.pz] -= 0.012 * lift / FRAME_STEP_LIFT; }
  }
}

function stepFrameSprings(mo, T, dt) {
  const { p, v } = mo;
  if (!(dt > 0) || mo.fresh) { p.set(T); v.fill(0); mo.fresh = false; return; }
  const n = Math.max(1, Math.ceil(dt / 0.009)), h = dt / n;
  for (let i = 0; i < FN; i++) {
    const [w, z] = FRAME_SPRING[FRAME_CH_SPRING[i]];
    for (let j = 0; j < n; j++) { v[i] += (w * w * (T[i] - p[i]) - 2 * z * w * v[i]) * h; p[i] += v[i] * h; }
  }
}

// 固定ステップごと。自機は applyPlayerRigPose、ライバル機は applyRivalRigPose の最後から
// ---------------------------------------------------------------- 吹っ飛び（11j-knockdown.js の m.blow）
const FRAME_BLOW = { spin: 205, lie: 270, out: 0.24, yawRate: 14 };   // 叩きつけられるときの回転・倒れて滑るときの回転（度）、抜けるときに回りきるまでの時間（秒）
// 体全体の回転（mo.tum: a 度。飛ばされる向きへ頭から倒れる向きが正）と、姿勢の切り替わりを進める
// 始まり: 前後左右のうち、いちばん近い向きの動きにして、体の向きを合わせる
function beginFrameTum(mo, b) {
  const to = Math.atan2(-b.x, -b.z), k = ((Math.round((mo.yaw - to) / (Math.PI / 2)) % 4) + 4) % 4;
  mo.blowSeen = b;
  mo.tum = { a: mo.tum ? mo.tum.a % 360 : 0, x: b.z, z: -b.x, kind: 'FRBL'[k], yaw: to + k * Math.PI / 2, g: 0, on: true };
  mo.slash = null; mo.turn = 0; mo.planted = false; mo.blowOut = 0;
}
function updateFrameBlow(mo, m, dt) {
  const b = m.blow, Q = BLOW_PHASE;
  if (b && b !== mo.blowSeen) beginFrameTum(mo, b);
  mo.blowOut = Math.max(0, (mo.blowOut || 0) - dt);
  if (mo.tum && mo.tum.q && !(b && b.wall)) mo.tum = mo.wall = null;      // 壁ぎわで崩れたあとの再出撃: 立った姿勢から始める
  const u = mo.tum;
  if (!u) return;
  if (b) {
    const t = b.t, x = Math.min(1, t / Q.hit);
    const a = FRAME_BLOW.spin * x * (1.35 - 0.35 * x) + (FRAME_BLOW.lie - FRAME_BLOW.spin) * fSmooth((t - Q.hit) / (Q.down - Q.hit)) + (360 - FRAME_BLOW.lie) * fSmooth((t - Q.rise) / (Q.feet - Q.rise));
    u.a += (a - u.a) * (dt > 0 ? 1 - Math.exp(-28 * dt) : 1);
    if (t >= Q.feet) { mo.tum = null; mo.blowOut = 0.6; }      // 足が着いた
  } else {      // 抜けた・終わった: 残りを一気に回って足から立つ
    if (u.on) { u.on = false; u.from = u.a; u.t = 0; mo.blowOut = 0.6; }
    u.t += dt;
    u.a = u.from + (360 - u.from) * fSmooth(u.t / FRAME_BLOW.out);
    if (u.t >= FRAME_BLOW.out) mo.tum = null;
  }
}
// 姿勢の目標に、吹っ飛びの姿勢を重ねる。重ねた度合いを返す
function addFrameBlowPose(T, mo, m) {
  const b = m.blow, u = mo.tum, P = FRAME_POSES, Q = BLOW_PHASE;
  if (!u || !b) {
    if (b) { fMix(T, P.BLOW_U, 1 - fSmooth((b.t - Q.feet) / (Q.end - Q.feet))); return 0; }      // 足が着いてから立ち上がる
    if (u) fMix(T, P.BLOW_T, 1 - fSmooth(u.t / (FRAME_BLOW.out * 0.7)));
    return 0;
  }
  const t = b.t, k = u.kind, g = _fm.a;
  g.set(P[{ F: 'BLOW_HF', B: 'BLOW_HB', R: 'BLOW_HR', L: 'BLOW_HR_M' }[k]]);
  fMix(g, P[k === 'L' || k === 'F' ? 'BLOW_T_M' : 'BLOW_T'], fSmooth((t - 0.16) / 0.26));
  fMix(g, P[{ F: 'BLOW_S', B: 'BLOW_P', R: 'BLOW_LR', L: 'BLOW_LR_M' }[k]], fSmooth((t - Q.hit + 0.02) / 0.22));
  fMix(g, P[k === 'L' ? 'BLOW_U_M' : 'BLOW_U'], fSmooth((t - Q.rise) / (Q.feet - Q.rise - 0.1)));
  T.set(g);
  for (const c of ['Lz', 'Rz']) T[FC[c]] = Math.max(T[FC[c]], 0.05);      // 起ききるまで、足は床に着いた扱いにしない
  mo.w.aim = 0;
  return 1;
}
// 体の表面の点（骨ごとに、いろいろな向きでいちばん外の点）。倒れた体を床に合わせるのに使う
function getFrameHull(B) {
  if (B.hull) return B.hull;
  const mesh = B.mesh, out = [], a = mesh && mesh.geometry.attributes;
  if (!a || !a.skinIndex) return (B.hull = out);
  const bones = mesh.skeleton.bones, dirs = [];
  for (let i = 0; i < 40; i++) { const y = 1 - (i + 0.5) / 20, r = Math.sqrt(1 - y * y), f = i * 2.399963; dirs.push([Math.cos(f) * r, y, Math.sin(f) * r]); }
  const best = bones.map(() => dirs.map(() => [-Infinity, -1]));
  for (let i = 0; i < a.position.count; i++) {
    const x = a.position.getX(i), y = a.position.getY(i), z = a.position.getZ(i), q = best[a.skinIndex.getX(i)];
    for (let j = 0; j < dirs.length; j++) { const d = x * dirs[j][0] + y * dirs[j][1] + z * dirs[j][2]; if (d > q[j][0]) { q[j][0] = d; q[j][1] = i; } }
  }
  bones.forEach((n, b) => {
    const ids = [...new Set(best[b].map((q) => q[1]).filter((i) => i >= 0))];
    if (ids.length) out.push({ node: B.node[n.name] || n, pts: ids.map((i) => new THREE.Vector3().fromBufferAttribute(a.position, i)) });
  });
  return (B.hull = out);
}
function getFrameLowest(B) {
  let lo = Infinity;
  for (const h of getFrameHull(B)) { const e = h.node.matrixWorld.elements; for (const p of h.pts) lo = Math.min(lo, e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13]); }
  return lo;
}

function updateFrameBody(rig, m, dt) {
  const B = rig.frame;
  if (!B) return;
  B.m = m;
  if (!B.mo) B.mo = createFrameMotion(m.yaw);
  const mo = B.mo, S = getFrameSize(B) * FRAME_KK, T = _fm.t;
  mo.wreckFrom = null;
  mo.time += dt;
  // ---- 体の向き: 動いているときは照準の向きへ。止まっているときは、上体だけで向ききれなくなったら踏み替えて向く
  const alert = isAlertStance(m), spd = Math.hypot(m.vel.x, m.vel.z), still = m.isGrounded && spd < FRAME_PLANT_SPEED;
  const C = updateFrameCover(mo, m, dt);
  updateFrameBlow(mo, m, dt);
  const side = C.yaw - C.side * C.turn / FDEG;
  const vb = m.vault && (m.vault.back || (m.vault.side && m.vault.over < 0.1)) && !mo.tum;      // 手前・横の遮蔽物の乗り越え: 体は進む向きへ回す（横は、飛び出したら視点の向きへ戻す）
  const want = mo.tum ? mo.tum.yaw : vb ? m.vault.yaw : C.on ? side : C.near ? m.yaw + fWrap((side - m.yaw) * FDEG) / FDEG * FRAME_COVER_IN.turn * fSmooth(0.2 + 1.5 * C.prog) * (1 - 0.4 * mo.w.aim) : alert ? (Number.isFinite(m.legYaw) ? m.legYaw : m.yaw) : m.yaw, dy = fWrap((want - mo.yaw) * FDEG);
  if (alert || C.on || !still || mo.tum) mo.turning = true;
  else if (Math.abs(dy) > FRAME_TURN_START) mo.turning = true;
  else if (Math.abs(dy) < 3) mo.turning = false;
  if (Math.abs(dy) > 100 && !vb && !C.on && !C.near && !mo.tum && !m.blow && !(mo.blowOut > 0)) mo.yaw += (dy - Math.sign(dy) * 100) / FDEG;
  if (mo.turning) mo.yaw += fWrap((want - mo.yaw) * FDEG) / FDEG * (dt > 0 ? 1 - Math.exp(-(C.keep > 0 || C.near || vb ? 16 : still ? 8 : 12) * dt) : 1);
  // ---- 急な推力（タップ・フリック）: 体が沈んでから伸びる。前へ出るたびに前の足を入れ替える
  if ((m.thrusterKickSerial || 0) !== mo.kick) {
    mo.kick = m.thrusterKickSerial || 0;
    if (m.thrusterKickType !== 'RETRO' && dt > 0) {
      const k = Math.min(1.3, m.thrusterKick || 0);
      mo.v[FC.pz] -= 1.5 * k * (m.isGrounded ? 1 : 0.5); mo.v[FC.lean] += 130 * k; mo.lead = -mo.lead;
    }
  }
  const s = buildFrameTarget(T, mo, m, rig, dt);
  const over = addFrameVaultPose(T, mo, m, dt);
  const blown = addFrameBlowPose(T, mo, m), tum = Boolean(mo.tum);
  // 大きな銃を付けた腕は、体と脚に当たらないよう外へ張り出す
  if (!blown && over < 0.5) for (const a of ['L', 'R']) if (getFrameArmGun(B, a.toLowerCase(), m)) fAdd(T, a + 'a0', (FRAME_GUN_OUT + FRAME_GUN_OUT_LOW * mo.w.alert) * (1 - s.cover * ((a === 'L') === (C.side > 0) ? 1 : C[a])));
  const plant = still && s.air < 0.25 && !alert && s.cover < 0.02 && C.app < 0.02 && s.slash < 0.05 && mo.w.move < 0.12 && !tum && !m.blow;
  stepFrameSprings(mo, T, dt);
  updateFrameFeet(mo, m, T, dt, plant, S);
  poseFrameBody(rig, m, s.air, dt);
  levelFrameGuns(rig, m, tum || over > 0.3 ? -90 : FRAME_GUN_CARRY - (90 + FRAME_GUN_CARRY) * mo.w.aim);
  if (!tum && over < 0.3 && (mo.w.aim > 0.01 || mo.thrust > 0.01 || (C.w > 0.01 && Math.max(C.L, C.R) > 0.01))) { aimFrameArms(rig, m, mo.w.aim * Math.max(0, 1 - s.slash * 0.9)); levelFrameGuns(rig, m, -90); }
  aimFrameWristCams(B, m, dt, mo.w.aim * Math.max(0, 1 - s.slash));
  finishFrameBody(rig, m, getAnchorVisual(m));
  updateFrameGlow(B, m, dt);
  if (B.guns) syncFrameGuns(B, m, dt);
  if (B.back) updateBackWeapon(B, m, dt);
}

// 足の傾きのままで、足裏のいちばん低い角が床に触れるときの足首の高さ
function getFrameSoleDepth(q) {
  let d = 0;
  fsRot(FS.Q[12], FS.Y, 0).multiply(fsRot(FS.Q[13], FS.X, (q.pit || 0) - (q.toe || 0))).multiply(fsRot(FS.Q[13], FS.Y, q.rol || 0));
  for (const [x, y] of FRAME_CONTACT.sole) d = Math.max(d, -_fm.v3.set(x, y, -FRAME_FOOT_Z).applyQuaternion(FS.Q[12]).z);
  return d;
}
// 足の下の地面: 見えている地面（坂・瓦礫・縁石・障害物の上面）を足裏の角ごとに調べ、足裏が乗る面の高さ mo.g（模型の単位。機体の足元から）と傾き mo.gnd.gx/gz を決める
//   段差の角をまたぐ足は、高い所に触れる面に乗せる（めり込ませない）。届かないほど低い所（クレーターや屋根の縁）では、足を腰の下へ引き寄せる
const FRAME_GROUND = { up: 0.55, down: 1.0, diff: 0.32, hip: 0.25, slopeF: 0.62, slopeS: 0.45, rise: 34, fall: 18, turn: 16, side: 0.19, pull: [0.8, 0.62, 0.45, 0.3] };   // 届く高さ（上・下。m）、左右の足の高さの差の上限（模型の単位）、低い足から腰を戻す割合、足裏の傾きの上限（前後・左右。勾配）、追う速さ（/秒。上がる・下がる・傾き）、左右の傾きを測る幅、足がかりを探すときに腰の下へ寄せる割合
const _fgObs = [];
function newFrameGround() { return { gx: 0, gz: 0, x: 0, z: 0, k: 1, tg: 0, tx: 0, tz: 0, q: new THREE.Quaternion() }; }
function solveFrameGround(mo, m, S, flat, dt) {
  const Q = FRAME_GROUND, p = mo.p, y = m.pos.y + (m.stepLift ? m.stepLift.offset : 0), an = mo.yaw + (mo.turn || 0), sn = Math.sin(an), cn = Math.cos(an);
  if (!flat) {
    _fgObs.length = 0;
    for (const o of obstacles) if (Math.abs(o.topY - y) < Q.up && Math.abs(m.pos.x - o.x) < o.halfW + 3 && Math.abs(m.pos.z - o.z) < o.halfD + 3) _fgObs.push(o);
  }
  const at = (x, z) => {
    let h = getVisibleGroundHeightAt(x, z);
    for (const o of _fgObs) if (o.topY > h && Math.abs(x - o.x) <= o.halfW && Math.abs(z - o.z) <= o.halfD) h = o.topY;
    return h > y + Q.up || h < y - Q.down ? NaN : h;
  };
  // 足 a を、腰の下から k の割合の所に置いたときの、乗る面の高さと傾き。足がかりが無ければ -Infinity
  const probe = (a, k) => {
    const G = mo.gnd[a], hx = p[FC.px], hy = p[FC.py], px = hx + (p[FC[a + 'x']] - hx) * k, py = hy + (p[FC[a + 'y']] - hy) * k, fy = p[FC[a + 'yaw']] / FDEG, fs = Math.sin(fy), fc = Math.cos(fy);
    G.x = m.pos.x + mo.cv.x + (-px * cn + py * sn) * S; G.z = m.pos.z + mo.cv.z + (px * sn + py * cn) * S;
    G.tx = G.tz = 0;
    if (flat) return 0;
    const off = (u, v, f) => { const x = u * fc - v * fs, z = u * fs + v * fc; return f((-x * cn + z * sn) * S, (x * sn + z * cn) * S); };      // 足の座標（u: 横、v: 後ろ）→ 世界の向き
    const h = (u, v) => off(u, v, (dx, dz) => at(G.x + dx, G.z + dz)), or = (v, w) => (Number.isNaN(v) ? w : v), c0 = h(0, -0.1);
    if (Number.isNaN(c0)) return -Infinity;
    const toe = or(h(0, -0.40), c0), heel = or(h(0, 0.15), c0), l = or(h(-Q.side, -0.1), c0), r = or(h(Q.side, -0.1), c0);
    const sv = THREE.MathUtils.clamp((heel - toe) / (0.55 * S), -Q.slopeF, Q.slopeF), su = THREE.MathUtils.clamp((r - l) / (2 * Q.side * S), -Q.slopeS, Q.slopeS);
    let top = c0 + sv * 0.1 * S;
    for (const [u, v] of FRAME_CONTACT.sole) { const q = h(u, v); if (!Number.isNaN(q)) top = Math.max(top, q - (su * u + sv * v) * S); }
    off(su, sv, (dx, dz) => { G.tx = dx / S; G.tz = dz / S; });
    return (top - y) / S;
  };
  const e = (k) => (dt > 0 ? 1 - Math.exp(-k * dt) : 1), full = { L: probe('L', 1), R: probe('R', 1) }, hi = Math.max(full.L, full.R);
  for (const a of ['L', 'R']) {
    const G = mo.gnd[a];
    let k = 1;
    if (full[a] < hi - Q.diff) for (const q of Q.pull) { k = q; if (probe(a, q) >= hi - Q.diff) break; }      // 届かないほど低い: 足がかりのある所まで、腰の下へ引き寄せる
    G.k += (k - G.k) * e(Q.turn);
    G.tg = probe(a, G.k);
  }
  const top = Math.max(mo.gnd.L.tg, mo.gnd.R.tg), hot = m.blow && m.blow.dead ? 2.5 : 1;      // とどめで速く滑っているあいだは、起伏に遅れず足を着ける
  for (const a of ['L', 'R']) {
    const G = mo.gnd[a], t = top === -Infinity ? 0 : Math.max(G.tg, top - Q.diff);
    mo.g[a] += (t - mo.g[a]) * e((t > mo.g[a] ? Q.rise : Q.fall) * hot);
    G.gx += (G.tx - G.gx) * e(Q.turn * hot); G.gz += (G.tz - G.gz) * e(Q.turn * hot);
  }
}
// mo.p の値から関節を決めて、機体の場所に置く
// 体と、その真下の見えている地面とのすき間（m。骨ごとにいちばん低い点で調べる）。機体の足元 y から離れすぎた地面は、y の高さとみなす
function getFrameFloorGap(B, y) {
  const Q = FRAME_GROUND; let gap = Infinity;
  for (const h of getFrameHull(B)) {
    const e = h.node.matrixWorld.elements; let lo = Infinity, c = null;
    for (const p of h.pts) { const v = e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13]; if (v < lo) { lo = v; c = p; } }
    if (lo - y - Q.up >= gap) continue;      // 真下の地面がいちばん高くても、今のすき間より狭くならない
    const x = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12], z = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14];
    let g = getVisibleGroundHeightAt(x, z);
    for (const o of obstacles) if (o.topY > g && Math.abs(o.topY - y) < Q.up && Math.abs(x - o.x) <= o.halfW && Math.abs(z - o.z) <= o.halfD) g = o.topY;
    if (g > y + Q.up || g < y - Q.down) g = y;
    gap = Math.min(gap, lo - g);
  }
  return gap;
}
// 撃破された体が床に触れている所（機体の中心からのずれ。多くて2つ: いちばん低い点と、そこからいちばん離れた点）。摩擦と衝撃のエフェクトを出す場所
const WRECK_TOUCH_GAP = 0.1;      // 床からこの高さまでは触れているとみなす（m）
function noteWreckTouch(B, m) {
  const y = m.pos.y, L = [];
  let a = null;
  for (const h of getFrameHull(B)) {
    const e = h.node.matrixWorld.elements; let lo = Infinity, c = null;
    for (const p of h.pts) { const v = e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13]; if (v < lo) { lo = v; c = p; } }
    const q = { h: lo, x: e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12] - m.pos.x, z: e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14] - m.pos.z };
    q.h = lo - (m.viewerGroundY !== undefined || !voxelTerrain.enabled || lo > y + FRAME_GROUND.up ? y : THREE.MathUtils.clamp(getVisibleGroundHeightAt(q.x + m.pos.x, q.z + m.pos.z), y - FRAME_GROUND.down, y + FRAME_GROUND.up));
    L.push(q); if (!a || q.h < a.h) a = q;
  }
  if (!a) { m.wreckTouch = null; return; }
  let b = null, far = 0.4;
  for (const q of L) { const d = Math.hypot(q.x - a.x, q.z - a.z); if (q.h < a.h + WRECK_TOUCH_GAP && d > far) { far = d; b = q; } }
  m.wreckTouch = b ? [a, b] : [a];
}
// 倒れた体（mo.tum）のいちばん低い所を床に合わせる。姿勢を決めたときと、腕の向きを直したあとに呼ぶ（腕が床に触れていると高さが変わる）
function fitFrameToFloor(rig, m, now = false) {      // now: 地面の高さの変化をならさず、その場で合わせる
  const B = rig.frame, tu = B.mo.tum, y = m.pos.y + (m.stepLift ? m.stepLift.offset : 0), pos = _fm.v;
  if (!B.design) updateFrameLinks(B);      // ダンパーも今の姿勢に合わせてから測る（前の刻みの位置が混ざると、床まで下りきらない）
  const low = getFrameLowest(B);
  // 接地しているあいだは、見えている地面（坂・瓦礫・起伏。足の solveFrameGround と同じ）に触れるところまで動かす
  const off = m.isGrounded && m.viewerGroundY === undefined && voxelTerrain.enabled ? low - y - getFrameFloorGap(B, y) : 0;
  if (!now) tu.off = (tu.off || 0) + (off - (tu.off || 0)) * (1 - Math.exp(-30 * SIM_DT));
  const gap = low - y - (now ? off : tu.off) - 0.006, dy = gap < 0 ? -gap : -gap * tu.g;
  if (Math.abs(dy) < 1e-4) return;
  rig.root.localToWorld(pos.copy(B.root.position)).y += dy; B.root.position.copy(rig.root.worldToLocal(pos)); B.root.updateMatrixWorld(true);
}
// 撃破されて倒れた体の IK: 体を地面の傾きに寝かせ（tu.slope）、胴を地面に着け、腕と脚を1本ずつ地面に沿わせる。tu.lay: 力が抜けて床に寝ている度合い（0〜1。0 なら、めり込みを直すだけ）
const WRECK_IK = { r: 1.7, slope: 0.6, turn: 12, drop: 14, gain: 0.6, step: 0.11, max: [-1.05, 0.95], rest: 0.02 };   // 傾きを測る半径（m）、傾きの上限（勾配）、傾きに合わせる速さ・胴を下ろす速さ（/秒）、手足を直す割合と1刻みの上限・範囲（ラジアン。下げる・上げる）、床からの余裕（m）
const WRECK_LIMBS = [['upperarm_l', 'lowerarm_l'], ['lowerarm_l', null], ['upperarm_r', 'lowerarm_r'], ['lowerarm_r', null], ['thigh_l', 'foot_l'], ['calf_l', 'ball_l'], ['thigh_r', 'foot_r'], ['calf_r', 'ball_r']];   // 回す関節と、手足の向きを見る先
const _wk = { obs: [], y: 0, flat: false, a: new THREE.Vector3(), b: new THREE.Vector3(), d: new THREE.Vector3(), q: new THREE.Quaternion(), r: new THREE.Quaternion() };
function setWreckFloor(m) {
  _wk.y = m.pos.y + (m.stepLift ? m.stepLift.offset : 0); _wk.flat = m.viewerGroundY !== undefined; _wk.obs.length = 0;
  if (!_wk.flat) for (const o of obstacles) if (Math.abs(o.topY - _wk.y) < FRAME_GROUND.up && Math.abs(m.pos.x - o.x) < o.halfW + 4 && Math.abs(m.pos.z - o.z) < o.halfD + 4) _wk.obs.push(o);
}
function getWreckFloorAt(x, z) {
  if (_wk.flat) return _wk.y;
  let g = getVisibleGroundHeightAt(x, z);
  for (const o of _wk.obs) if (o.topY > g && Math.abs(x - o.x) <= o.halfW && Math.abs(z - o.z) <= o.halfD) g = o.topY;
  return g > _wk.y + FRAME_GROUND.up || g < _wk.y - FRAME_GROUND.down ? _wk.y : g;
}
// 体の下の地面の傾き → tu.slope（世界の向きの回転）
function solveWreckSlope(m, tu, dt) {
  const Q = WRECK_IK; let gx = 0, gz = 0;
  if (m.isGrounded || tu.low) {
    setWreckFloor(m);
    if (!_wk.flat) for (let i = 0; i < 8; i++) { const c = Math.cos(i * Math.PI / 4), s = Math.sin(i * Math.PI / 4), h = getWreckFloorAt(m.pos.x + c * Q.r, m.pos.z + s * Q.r) + getWreckFloorAt(m.pos.x + c * Q.r * 0.5, m.pos.z + s * Q.r * 0.5) * 0.5; gx += h * c; gz += h * s; }
    const k = 1 / (4 * Q.r * 1.25), l = Math.hypot(gx, gz) * k, f = l > Q.slope ? Q.slope / l * k : k; gx *= f; gz *= f;
  }
  const e = 1 - Math.exp(-Q.turn * dt);
  tu.sx = (tu.sx || 0) + (gx - (tu.sx || 0)) * e; tu.sz = (tu.sz || 0) + (gz - (tu.sz || 0)) * e;
  (tu.slope || (tu.slope = new THREE.Quaternion())).setFromUnitVectors(_wk.a.set(0, 1, 0), _wk.b.set(-tu.sx, 1, -tu.sz).normalize());
}
// 骨ごとの表面の点を、胴と手足の関節に分けておく
function getWreckGroups(B) {
  if (B.wreckGroups) return B.wreckGroups;
  const G = { trunk: [] }, limb = (n) => /^(upperarm|lowerarm|thigh|calf)_[lr]$/.test(n);
  for (const [n] of WRECK_LIMBS) G[n] = [];
  for (const h of getFrameHull(B)) {
    if (!h.node.name) continue;      // ダンパーなど、あとから両端に合わせて置く部品（この時点では前の姿勢の位置）
    let any = false, inside = false;
    for (let o = h.node; o; o = o.parent) { if (limb(o.name) && G[o.name]) { G[o.name].push(h); any = true; } if (o === B.node.pelvis) inside = true; }
    if (!any && inside) G.trunk.push(h);
  }
  return (B.wreckGroups = G);
}
function getWreckGap(list) {
  let gap = Infinity;
  for (const h of list) {
    const e = h.node.matrixWorld.elements; let lo = Infinity, c = null;
    for (const p of h.pts) { const v = e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13]; if (v < lo) { lo = v; c = p; } }
    if (lo - _wk.y - FRAME_GROUND.up < gap) gap = Math.min(gap, lo - getWreckFloorAt(e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12], e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14]));
  }
  return gap;
}
function conformWreckBody(rig, m) {
  const B = rig.frame, tu = B.mo.tum, Q = WRECK_IK, lay = (tu.lay || 0) * tu.g, G = getWreckGroups(B), dt = SIM_DT;
  setWreckFloor(m);
  // 胴を地面へ下ろす（手足がつかえて体ごと浮かないように）
  const gap = getWreckGap(G.trunk);
  if (Number.isFinite(gap)) {
    tu.drop = (tu.drop || 0) + (Math.max(0, gap - Q.rest) * lay - (tu.drop || 0)) * (1 - Math.exp(-Q.drop * dt));
    const dy = gap < Q.rest ? (Q.rest - gap) * lay : -Math.min(tu.drop, gap - Q.rest);      // 手足を直す前に、胴を最後の高さへ置いておく
    if (Math.abs(dy) > 1e-4) { rig.root.localToWorld(_wk.a.copy(B.root.position)).y += dy; B.root.position.copy(rig.root.worldToLocal(_wk.a)); B.root.updateMatrixWorld(true); }
  }
  const A = tu.limb || (tu.limb = {});
  for (const [n, tip] of WRECK_LIMBS) {
    const J = B.node[n], list = G[n];
    if (!J || !list.length) continue;
    const at = J.getWorldPosition(_wk.a), gun = tip ? null : getFrameArmGun(B, n.slice(-1), m), end = tip ? B.node[tip].getWorldPosition(_wk.b) : J.localToWorld(_wk.b.copy(gun ? gun.muzzle : B.tip[n.slice(-1)]));
    const ex = end.x, ez = end.z, dx = ex - at.x, dz = ez - at.z, l = Math.hypot(dx, dz);
    if (l < 0.02) continue;
    const axis = _wk.d.set(-dz / l, 0, dx / l), far = Math.min(1, l / 0.4);      // この軸で＋に回すと、手足の先が上がる
    const turn = (a) => { if (Math.abs(a) < 1e-4) return; J.parent.getWorldQuaternion(_wk.q); _wk.r.setFromAxisAngle(axis, a).multiply(_wk.q).premultiply(_wk.q.invert()); J.quaternion.premultiply(_wk.r); J.updateMatrixWorld(true); };
    const old = A[n] || 0;
    turn(old * far);
    let tipGap = Infinity;
    if (!tip) { J.localToWorld(_wk.b.copy(gun ? gun.muzzle : B.tip[n.slice(-1)])); tipGap = _wk.b.y - getWreckFloorAt(_wk.b.x, _wk.b.z) - 0.06; }      // 銃の先
    const g = Math.min(getWreckGap(list), tipGap) - Q.rest, down = old > 0 ? 1 : lay * (tu.limp === undefined ? 1 : tu.limp);
    let a = THREE.MathUtils.clamp(-g / Math.max(0.5, l) * Q.gain * (g > 0 ? down : 1), -Q.step, Q.step);
    if (old > 0 && g > 0 && lay < 0.05) a = Math.max(a, -old);
    const next = THREE.MathUtils.clamp((old + a) * (old < 0 && down < 0.05 ? 0.85 : 1), Q.max[0], Q.max[1]);
    A[n] = next; turn((next - old) * far);
  }
  fitFrameToFloor(rig, m, true);
}
function poseFrameBody(rig, m, air, dt) {
  const B = rig.frame, mo = B.mo, p = mo.p, P = _fm.P, S = getFrameSize(B) * FRAME_KK, O = B.pose;
  const tu = mo.tum, up = m.isGrounded && !tu;      // tu: 吹き飛んで体ごと回っている
  solveFrameGround(mo, m, S, m.viewerGroundY !== undefined || air > 0.5 || !up, dt);      // 足の下の地面の高さと傾き
  mo.ground += ((up ? 1 : 0) - mo.ground) * (dt > 0 ? 1 - Math.exp(-FRAME_CONTACT.rate * dt) : 1);
  const high = m.isGrounded || tu ? 0 : Math.max(0, m.pos.y - (m.viewerGroundY !== undefined ? m.viewerGroundY : getGroundHeightAt(m.pos.x, m.pos.z))) / S;   // 機体が床から浮いている高さ
  P.pel[0] = p[FC.px]; P.pel[1] = p[FC.py]; P.pel[2] = p[FC.pz] + Math.min(mo.g.L, mo.g.R) + FRAME_GROUND.hip * Math.abs(mo.g.L - mo.g.R);
  for (const k of ['yaw', 'pit', 'rol', 'lean', 'twist', 'side', 'head', 'hyaw']) P[k] = p[FC[k]];
  for (const a of ['L', 'R']) {
    const q = P[a];
    for (const k of ['x', 'y', 'yaw', 'pit', 'rol']) q[k] = p[FC[a + k]];
    if (mo.gnd[a].k < 0.999) { q.x = p[FC.px] + (q.x - p[FC.px]) * mo.gnd[a].k; q.y = p[FC.py] + (q.y - p[FC.py]) * mo.gnd[a].k; }
    q.heel = Math.max(0, p[FC[a + 'heel']]); q.toe = q.heel > 0.5 ? 0 : Math.max(0, p[FC[a + 'toe']]);
    const z = Math.max(0, p[FC[a + 'z']]), on = mo.ground * (1 - fSmooth((z - FRAME_CONTACT.from) / (FRAME_CONTACT.to - FRAME_CONTACT.from)));
    q.pit *= 1 - on; q.rol *= 1 - on; q.toe *= 1 - on;
    q.z = mo.g[a] - high + Math.max(FRAME_FOOT_Z + z + high, getFrameSoleDepth(q));
    const G = mo.gnd[a], gx = G.gx, gz = G.gz;      // 足裏を地面の傾きに合わせる（上げている足は弱く）
    q.tilt = null;
    if (Math.abs(gx) + Math.abs(gz) > 1e-4) {
      const w = mo.ground * (0.35 + 0.65 * on), an = mo.yaw + (mo.turn || 0), s = Math.sin(an), c = Math.cos(an);
      _fm.v.set((gx * c - gz * s) * w, -(gx * s + gz * c) * w, 1).normalize();
      q.z += FRAME_FOOT_Z * (1 / _fm.v.z - 1);
      q.tilt = G.q.setFromUnitVectors(_fm.v2.set(0, 0, 1), _fm.v);
    }
    q.kyaw = q.syaw = q.yaw * 0.8;
    q.kyaw += (a === 'L' ? 1 : -1) * FRAME_ANCHOR_LEG.knee * mo.w.alert;
    for (let i = 0; i < 4; i++) P['A' + a][i] = p[FC[a + 'a0'] + i];
  }
  // 脚は限界（膝41°・飛節42°）より伸ばさず、折り切りもしない。解いた結果で確かめ、地上なら腰を上下し、空中なら足を股との線の上で動かす
  const RP = _fm.q.copy(fsRot(FS.Q[12], FS.Z, P.yaw)).multiply(fsRot(FS.Q[13], FS.Y, P.rol)).multiply(fsRot(FS.Q[13], FS.X, P.pit));
  const fly = tu || (air > 0.5 && !m.isGrounded);
  for (let i = 0; i < 16; i++) {
    solveFramePose(O, P);
    let over = 0, under = 0;
    for (const s of [1, -1]) {
      const D = O.leg[s > 0 ? 'L' : 'R'].reach, q = s > 0 ? P.L : P.R, far = D - FRAME_LEG_MAX * 0.998, near = FRAME_LEG_MIN - D;
      const knee = O.leg[s > 0 ? 'L' : 'R'].knee - FRAME_KNEE_MAX;      // 膝から先を回すと、同じ距離でも膝が開く。その分も腰を下げて守る
      if (!fly && q.kyaw !== q.syaw && knee > 0.1) over = Math.max(over, knee * 0.006);
      if (far < 0.001 && near < 0.001) continue;
      if (fly) { const h = fsHip(P, RP, s, 0, FS.T[2]), k = (far > 0 ? FRAME_LEG_MAX * 0.985 : FRAME_LEG_MIN + 0.006) / D; q.x = h.x + (q.x - h.x) * k; q.y = h.y + (q.y - h.y) * k; q.z = h.z + (q.z - h.z) * k; over = 1; } else { over = Math.max(over, far); under = Math.max(under, near); }
    }
    if (over < 0.001 && under < 0.001) break;
    if (fly) continue;
    const low = (mo.cv.app > 0.02 || mo.cv.w > 0.02) && under > 0.001;      // 滑り込みとカバーでは、畳みきったら腰を上げずに足を外へ逃がす（当たった瞬間に腰が跳ねない）
    if (low || (over > 0.001 && under > -0.004)) {      // 片脚は伸びきり、もう片脚は畳みきり: 畳んだほうの足を外へずらす
      for (const s of [1, -1]) if (FRAME_LEG_MIN - O.leg[s > 0 ? 'L' : 'R'].reach > -0.004) {
        const q = s > 0 ? P.L : P.R, h = fsHip(P, RP, s, 0, FS.T[2]), dx = q.x - h.x, dy = q.y - h.y, l = Math.max(0.05, Math.hypot(dx, dy)), k = (over + Math.max(0, under)) * 1.6 / l;
        q.x += dx * k; q.y += dy * k;
      }
    }
    if (i > 7 && over > 0.001) for (const s of [1, -1]) {      // それでも届かないときは、伸びきった足を床の上で股の下へ寄せる
      const q = s > 0 ? P.L : P.R, far = O.leg[s > 0 ? 'L' : 'R'].reach - FRAME_LEG_MAX * 0.998, h = fsHip(P, RP, s, 0, FS.T[2]), l = Math.hypot(q.x - h.x, q.y - h.y);
      if (far > 0 && l > 0.05) { const k = Math.max(0.5, 1 - far * 2 / l); q.x = h.x + (q.x - h.x) * k; q.y = h.y + (q.y - h.y) * k; }
    }
    P.pel[2] += over > 0.001 ? -over * 1.35 : low ? 0 : under * 1.35;
    if (P.pel[2] < FRAME_PEL_MIN) {      // 股が足首の近くまで下りると、腰を下げても脚は縮まない。これより下げず、伸びきった足を引き寄せる
      P.pel[2] = FRAME_PEL_MIN;
      for (const s of [1, -1]) {
        const far = O.leg[s > 0 ? 'L' : 'R'].reach - FRAME_LEG_MAX * 0.998;
        if (far < 0.001) continue;
        const q = s > 0 ? P.L : P.R, h = fsHip(P, RP, s, 0, FS.T[2]), dx = h.x - q.x, dy = h.y - q.y, l = Math.max(0.05, Math.hypot(dx, dy)), k = Math.min(0.5, far * 1.15 / l);
        q.x += dx * k; q.y += dy * k;
      }
    }
  }
  for (const n of O.names) if (B.node[n]) B.node[n].quaternion.copy(O.q[n]);
  const o = B.node.pelvis.userData.rest;
  B.node.pelvis.position.set(o[0] + O.pel.x, o[1] + O.pel.y, o[2] + O.pel.z);
  // 機体の場所（見えない骨組みの傾きは打ち消す）。空中では腰を中心に体全体を倒す
  const y = m.pos.y + (m.stepLift ? m.stepLift.offset : 0), tp = -p[FC.tp] * air / FDEG, tr = p[FC.tr] * air / FDEG;
  const q = _fm.q.setFromEuler(_fm.e.set(tp, mo.yaw + (mo.turn || 0), tr)), hipY = 0.75 * S;
  if (tu && tu.q) q.copy(tu.q); else if (tu) q.premultiply(_fm.q2.setFromAxisAngle(_fm.v2.set(tu.x, 0, tu.z), tu.a / FDEG).multiply(_fm.q3.setFromAxisAngle(_fm.v2.set(-tu.z, 0, tu.x), (tu.tilt || 0) / FDEG)));
  if (tu && tu.slope) q.premultiply(tu.slope);      // 倒れた体を、地面の傾きに寝かせる
  const pos = _fm.v.set(0, -hipY, 0).applyQuaternion(q); pos.x += m.pos.x + mo.cv.x; pos.y += y + hipY; pos.z += m.pos.z + mo.cv.z;
  if (tu && tu.q) { pos.x += tu.ox; pos.z += tu.oz; }      // 壁へ寄せる
  rig.root.updateMatrixWorld(true);
  B.root.position.copy(rig.root.worldToLocal(pos));
  B.root.quaternion.copy(rig.root.getWorldQuaternion(_fm.q2).invert()).multiply(q);
  B.root.updateMatrixWorld(true);
  if (tu) {      // 倒れた体のいちばん低い所を床に合わせる（宙では、床に入ったときだけ持ち上げる）
    // tu.low: とどめで床に倒れたあとは、小さく跳ねているあいだも体の下を機体の高さに合わせる（腰の高さで横になって浮いて見えない）
    tu.g += ((m.isGrounded || tu.low ? 1 : 0) - tu.g) * (dt > 0 ? 1 - Math.exp(-30 * dt) : 1);
    fitFrameToFloor(rig, m);
    return;
  }
  // 飛び立つとき・着地したときは体ごと傾いている。足裏の角が床より下なら、その分だけ体を持ち上げる
  let sink = 0;
  for (const a of ['L', 'R']) for (const n of ['foot_', 'ball_']) {
    const node = B.node[n + a.toLowerCase()], ball = n === 'ball_', G = mo.gnd[a], floor = y + (mo.g[a] - high) * S;
    for (const [x, d] of FRAME_CONTACT.sole) {
      if (ball !== (d < -0.3)) continue;
      const r = ball ? node.userData.rest : FRAME_ORIGIN;
      const c = node.localToWorld(_fm.v2.set(-x * FRAME_KK - r[0], -FRAME_FOOT_Z * FRAME_KK - r[1], d * FRAME_KK - r[2]));
      sink = Math.max(sink, floor + (G.gx * (c.x - G.x) + G.gz * (c.z - G.z)) * mo.ground - c.y);
    }
  }
  if (sink > 0.002) { rig.root.localToWorld(pos).y += sink; B.root.position.copy(rig.root.worldToLocal(pos)); B.root.updateMatrixWorld(true); }
}

// 武器のモデル（05i-weapon-models.js）を付けた機体。getFrameGun は、いま使っている武器。getFrameArmGun は、腕の動きの基準にする前腕の武器（肩の武器を使っているときは、腕に付けたままの武器）
function getFrameGun(B, s, m) { return B.guns && m && m.equippedArms ? getArmGun(B.guns, m, s) : null; }
function getFrameArmGun(B, s, m) {
  const g = getFrameGun(B, s, m);
  if (!isBackArm(B, s, m)) return g;
  let low = null;
  for (const q of Object.values(B.guns[s])) if (isWeaponShown(B.guns[s], q, m, s) && (!low || q.mount === 'lower')) low = q;
  return low;
}
function syncFrameGuns(B, m, dt) {
  ensureCarriedGuns(B, m);
  for (const s of ['l', 'r']) {
    const on = getFrameGun(B, s, m), rc = (s === 'l' ? m.leftRecoil : m.rightRecoil) || 0;
    for (const g of Object.values(B.guns[s])) {
      g.mesh.visible = isWeaponShown(B.guns[s], g, m, s);
      g.kick *= Math.exp(-WEAPON_KICK_RATE * dt);
      if (g.mesh.userData.pile && !g.blade && g.pump === null) updateDesignPile(g, m, s, dt, g === on);
      else if (g === on && rc > g.seen + 1e-4) { g.kick = 1; if (g.pump !== null) g.pump = 0; }
      if (g.pump !== null) { g.pump = g === on ? Math.min(9, g.pump + dt) : 9; setDesignPump(g.mesh, g.key, g.pump); }
      g.seen = rc;
      kickDesignWeapon(g);
      if (!g.blade) continue;
      const q = g === on && B.mo && B.mo.slash && B.mo.slash.spin && B.mo.slash.right === (s === 'r') ? B.mo.slash.spin : null;   // 刀身: 斬撃のあいだだけ開く（05j）
      setBladeWeapon(g.mesh, q ? q.open : 0, q ? q.light : 0);
      g.muzzle.copy(g.tip[0]).lerp(g.tip[1], q ? fSmooth(q.open * 2 - 1) : 0);
      noteBladeTrail(B, s, g, q ? q.trail : 0);
    }
  }
}

// 前腕の銃を、ぴったり狙う向きへ（肩で回す）
function aimFrameArms(rig, m, w) {
  const B = rig.frame, mo = B.mo;
  for (const [s, rc] of [['l', m.leftRecoil || 0], ['r', m.rightRecoil || 0]]) {
    const up = B.node['upperarm_' + s], arm = B.node['lowerarm_' + s], th = mo.thrust && mo.slash && mo.slash.right === (s === 'r') ? mo.thrust : 0, cv = mo.cv.w * mo.cv[s.toUpperCase()], turn = cv > w ? arm : up, k = Math.max(th, cv * (1 - Math.min(0.5, rc * 0.7)), w * (1 - Math.min(0.85, rc * 1.4)));     // 反動のあいだは、跳ね上がりを残す
    if (k < 0.01 || (!th && isBackArm(B, s, m))) continue;
    const gun = getFrameArmGun(B, s, m);
    if (cv > 0.01 && gun && gun.mount === 'lower') {      // 高い壁の上から出すときは、前腕を裏返して、下に付いた銃を壁の上へ乗せる
      const roll = Math.PI * fSmooth((mo.cv.top - 1.0) / 0.4) * cv * (s === 'l' ? -1 : 1);
      if (Math.abs(roll) > 0.01) { arm.quaternion.multiply(_fm.q2.setFromAxisAngle(_fm.v.copy(gun.back).negate().normalize(), roll)); arm.updateMatrixWorld(true); }
    }
    for (let i = cv > 0.5 ? 3 : gun && k > 0.9 ? 2 : 1; i > 0; i--) {      // 長い銃は、回すと銃口も動くので、もう一度合わせる
      if (gun) _fm.v.copy(gun.back).negate(); else _fm.v.copy(FRAME_AIM_AXIS[s]);
      _fm.v.applyQuaternion(arm.getWorldQuaternion(_fm.q)).normalize();
      const dir = _fm.v2.copy(mo.aimDir);
      if (th > 0.01) {      // 突き出す杭は、相手が目の前なので、銃口からではなく体の向きに合わせて少し内側へ
        const k2 = (s === 'l' ? 0.2 : -0.2); dir.x = -Math.sin(m.yaw) * Math.sqrt(1 - dir.y * dir.y); dir.z = -Math.cos(m.yaw) * Math.sqrt(1 - dir.y * dir.y);      // 相手が横へ避けても、杭は体の正面へ出す
        dir.x += Math.cos(m.yaw) * k2; dir.z -= Math.sin(m.yaw) * k2; dir.y += 0.14; dir.normalize();
      } else if (gun) {      // 腕からずれて付く武器は、銃口から的へ向ける
        dir.multiplyScalar(mo.aimDist); dir.x += m.pos.x; dir.y += m.pos.y + 2.55 * getFrameSize(B); dir.z += m.pos.z;
        dir.sub(arm.localToWorld(_fm.v3.copy(gun.muzzle))).normalize();
      }
      _fm.q2.setFromUnitVectors(_fm.v, dir);
      const ang = 2 * Math.acos(Math.min(1, Math.abs(_fm.q2.w)));
      _fm.q3.identity().slerp(_fm.q2, k * Math.min(1, 0.7 / Math.max(0.001, ang)));
      turn.parent.getWorldQuaternion(_fm.q);      // カバーから出した腕は、上げた上腕をそのままに、ひじから先で合わせる
      _fm.q4.copy(_fm.q).invert().multiply(_fm.q3).multiply(_fm.q);
      turn.quaternion.premultiply(_fm.q4);
      turn.updateMatrixWorld(true);
    }
  }
  B.root.updateMatrixWorld(true);
}

// 手首の照準カメラを、腕とは別に的へ向ける。狙っていないときは、左右別々にゆっくり辺りを見る
const FRAME_CAM_MAX = 0.52;            // 腕の向きから振れる角度（ラジアン）
function aimFrameWristCams(B, m, dt, w) {
  const mo = B.mo;
  for (const s of ['l', 'r']) {
    const cam = B.node['wristcam_' + s], arm = B.node['lowerarm_' + s];
    if (!cam) continue;
    const o = s === 'l' ? 0 : 2.3, n = mo.time, ax = FRAME_CAM_AXIS[s];
    const d = _fm.v.copy(mo.aimDir || ax).multiplyScalar(mo.aimDist || 60);
    d.x += m.pos.x; d.y += m.pos.y + 2.55 * getFrameSize(B); d.z += m.pos.z;
    d.sub(cam.getWorldPosition(_fm.v2)).normalize().applyQuaternion(arm.getWorldQuaternion(_fm.q).invert());
    // 見回し: 止まっては、すばやく次の向きへ
    const step = (r, p) => { const x = n * r + p, i = Math.floor(x), h = (k) => { const v = Math.sin(k * 127.1 + o * 31.7 + p * 7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; }; return h(i) + (h(i + 1) - h(i)) * fSmooth((x - i - 0.72) / 0.28); };
    _fm.v2.set(0, 1, 0).addScaledVector(ax, -ax.y).normalize(); _fm.v3.crossVectors(ax, _fm.v2);
    const look = _fm.v2.multiplyScalar(0.2 * step(0.55, o)).addScaledVector(_fm.v3, 0.42 * step(0.7, o + 1.7)).add(ax).normalize();
    d.lerp(look, 1 - Math.min(1, w)).normalize();
    _fm.q2.setFromUnitVectors(ax, d);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(_fm.q2.w)));
    if (ang > FRAME_CAM_MAX) _fm.q2.copy(_fm.q3.identity().slerp(_fm.q2, FRAME_CAM_MAX / ang));
    cam.quaternion.slerp(_fm.q2, dt > 0 ? 1 - Math.exp(-15 * dt) : 1);
  }
}

// 長い銃（05i の武器のモデル）を付けた腕: 銃身を minElev（度。上が+）より下へ向けず、銃口を床に入れない。ひじから先を起こす
// 遮蔽物の乗り越え（11l-vault.js の m.vault）。カバーで壁に当てていた側の手を突く。重ねた度合いを返す
function addFrameVaultPose(T, mo, m, dt) {
  const v = m.vault, u = v ? v.t / MECH_PARAMS.VAULT_CLIMB_TIME : 0;
  if (v && v !== mo.vaultOf) { mo.vaultOf = v; mo.vaultSide = mo.cv.side < 0 ? '_M' : ''; mo.v[FC.pz] += 1.6; mo.v[FC.lean] += 120; }      // 踏み切り: 沈んだ体がはじける
  const to = v ? 1 - fSmooth((v.over - 0.1) / (VAULT_OVER_TIME - 0.1)) : 0, sfx = mo.vaultSide;
  mo.vw = (mo.vw || 0) + (to - (mo.vw || 0)) * (dt > 0 ? 1 - Math.exp(-(v ? 30 : 14) * dt) : 1);
  if (mo.vw < 0.002) { mo.vw = 0; return 0; }
  const g = _fm.a;
  g.set(FRAME_POSES['VAULT_G' + sfx]); fMix(g, FRAME_POSES['VAULT_K' + sfx], v ? fSmooth((u - 0.22) / 0.4) : 1); fMix(g, FRAME_POSES['VAULT_O' + sfx], v ? fSmooth((v.over - 0.02) / 0.14) : 1);
  fMix(T, g, mo.vw);
  return mo.vw;
}
function levelFrameGuns(rig, m, base) {
  const B = rig.frame;
  if (!B.guns) return;
  const cut = B.mo && B.mo.slash && B.mo.slash.spin ? B.mo.slash : null;
  let moved = false;
  for (const s of ['l', 'r']) {
    const gun = getFrameArmGun(B, s, m), arm = B.node['lowerarm_' + s];
    if (!gun) continue;
    let under = gun;      // 床に近いほう（使っていない下面の武器も、床に入れない）
    for (const q of Object.values(B.guns[s])) if (q.mount === 'lower' && isWeaponShown(B.guns[s], q, m, s)) under = q;
    const rest = isBackArm(B, s, m), low0 = rest ? Math.max(base, FRAME_GUN_CARRY) : base, cv = B.mo && !rest ? B.mo.cv.w * B.mo.cv[s.toUpperCase()] : 0, floor = low0 + (-90 - low0) * cv, minElev = cut && (s === 'r') === cut.right ? base + (-90 - base) * cut.w : floor;      // 斬っている腕は、床に入れないことだけ守る
    // 腕を下や後ろへ振る姿勢（着地・ジャンプ・制動）では、ひじを曲げて、銃口を体の前・やや外へ向けておく
    const keep = THREE.MathUtils.clamp((minElev + 90) / (90 + FRAME_GUN_CARRY), 0, 1);
    if (keep > 0.01 && B.mo) {
      const y = B.mo.yaw + (B.mo.turn || 0) + (s === 'l' ? 1 : -1) * FRAME_GUN_SPREAD / FDEG, d = _fm.v.copy(gun.back).negate().transformDirection(arm.matrixWorld), out = _fm.v2.set(-Math.sin(y), Math.sin(FRAME_GUN_CARRY / FDEG), -Math.cos(y)).normalize();
      const w = keep * (1 - fSmooth((d.dot(out) - 0.1) / 0.7));
      if (w > 0.002) {
        _fm.q3.identity().slerp(_fm.q2.setFromUnitVectors(d, out), w);
        arm.parent.getWorldQuaternion(_fm.q);
        arm.quaternion.premultiply(_fm.q4.copy(_fm.q).invert().multiply(_fm.q3).multiply(_fm.q));
        arm.updateMatrixWorld(true);
        moved = true;
      }
    }
    for (let i = 0; i < 3; i++) {
      const d = _fm.v.copy(gun.back).negate().transformDirection(arm.matrixWorld), flat = Math.hypot(d.x, d.z);
      if (flat < 0.02) break;
      const tip = arm.localToWorld(_fm.v2.copy(under.muzzle)), elev = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
      let g = m.viewerGroundY !== undefined ? m.viewerGroundY : getVisibleGroundHeightAt(tip.x, tip.z);
      if (g > m.pos.y + 0.4) g = m.pos.y;      // 壁や遮蔽物の上には合わせない
      const low = g + FRAME_GUN_CLEAR - tip.y, up = Math.min(1.4, Math.max(minElev / FDEG - elev, low > 0 ? low / (under.muzzle.length() * getFrameSize(B)) : 0));
      if (up < 0.002) break;
      _fm.q3.setFromAxisAngle(_fm.v3.set(-d.z / flat, 0, d.x / flat), up);      // 銃を含む縦の面の中で起こす
      arm.parent.getWorldQuaternion(_fm.q);
      arm.quaternion.premultiply(_fm.q4.copy(_fm.q).invert().multiply(_fm.q3).multiply(_fm.q));
      arm.updateMatrixWorld(true);
      moved = true;
    }
  }
  if (moved) B.root.updateMatrixWorld(true);
}

// 杭・噴射口・銃・ダンパーを合わせる
function finishFrameBody(rig, m, anchor) {
  const B = rig.frame, S = B.root.scale.x;
  for (const s of ['l', 'r']) {
    const a = B.node['heel_anchor_' + s], c = B.node['heel_claw_' + s], on = anchor > 0.01 || B.keepAnchor;
    a.scale.setScalar(on ? 1 : 1e-4); c.scale.setScalar(anchor > 0.96 ? 1 : 1e-4); c.visible = anchor > 0.96; a.visible = on;
    a.position.fromArray(a.userData.rest).addScaledVector(_fm.v.fromArray(B.anchor[s]), B.anchorLen * (1 - anchor));
  }
  // 噴射: 見えない骨組みが決めた炎を、新しい機体の噴射口へ移し、噴射口を炎の向きへ振る（付け根の向きから 55° まで）
  rig.root.updateMatrixWorld(true);
  const seen = {};
  for (const t of [...rig.backThrusters, ...rig.shoulderThrusters]) {
    const key = `${t.kind || 'back'}_${t.side < 0 ? 'l' : 'r'}`, node = B.node['thruster_' + key], N = B.thr[key];
    if (!node || seen[key]) { t.cone.visible = t.core.visible = false; continue; }
    seen[key] = true;
    const par = t.cone.parent;
    par.worldToLocal(t.pivot.copy(node.getWorldPosition(_fm.v)));
    t.mouth = N[3] * S + THRUSTER_MOUTH_GAP;
    placeThrusterAtMouth(t);
    _fm.v.set(0, 1, 0).applyQuaternion(t.cone.quaternion).applyQuaternion(par.getWorldQuaternion(_fm.q)).applyQuaternion(node.parent.getWorldQuaternion(_fm.q2).invert());
    _fm.v2.set(N[0], N[1], N[2]).normalize();
    const ang = _fm.v.angleTo(_fm.v2);
    node.quaternion.identity().slerp(_fm.q.setFromUnitVectors(_fm.v2, _fm.v), ang > 0.96 ? 0.96 / ang : 1);
  }
  if (B.mesh) syncFrameParts(rig);
  B.root.updateMatrixWorld(true);
  if (B.design) updateDesignLinks(B.design);   // 操作テストの設計中のモデル（16g・16h）
  else updateFrameLinks(B);
}

// 倒れたあと爆発まで: 壊れた駆動系がときどき跳ねて、体がびくつく（止まって見えないように）。s: 始まってからの秒、k: 強さ
const FRAME_THROES = { every: 0.3, decay: 8, arm: 24, head: 20, torso: 9 };      // 跳ねる間隔（秒）・収まる速さ（/秒）・大きさ（度）
function addFrameThroes(T, s, k = 1) {
  if (s <= 0) return;
  const Q = FRAME_THROES, n = Math.floor(s / Q.every), h = s - n * Q.every, j = k * fSmooth(h / 0.05) * Math.exp(-Q.decay * h) * fSmooth(s / 0.2);
  const r = (i) => { const x = Math.sin((n + 1) * 12.9898 + i * 78.233) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };      // 回ごとに決まった散らばり（−1〜1）
  for (const [i, a] of ['L', 'R'].entries()) { fAdd(T, a + 'a0', Q.arm * 0.6 * r(i) * j); fAdd(T, a + 'a1', Q.arm * r(i + 2) * j); fAdd(T, a + 'a3', Q.arm * 1.3 * r(i + 4) * j); }
  fAdd(T, 'head', Q.head * r(6) * j); fAdd(T, 'hyaw', Q.head * r(7) * j); fAdd(T, 'lean', Q.torso * r(8) * j); fAdd(T, 'twist', Q.torso * r(9) * j); fAdd(T, 'side', Q.torso * r(10) * j);
}
// 撃破されたあと、段差・着地を滑らかにしていた持ち上げを床まで戻す（止まったままだと、その分だけ浮いて見える）
function settleWreckStepLift(m, dt) {
  const st = m && m.stepLift;
  if (!st || !st.offset) return;
  st.vel = 0; st.offset *= Math.exp(-14 * dt);
  if (Math.abs(st.offset) < 1e-3) st.offset = 0;
}

// とどめで滑って転倒する（m.blow.slide）: 足を地面に着けたまま滑り、b.trip で足を引っ掛けて、進む向きへ倒れる
const FRAME_SLIDE = { turn: [0.22, 0.62], swing: [0.36, 0.86], fall: 0.36, over: 96, lie: 90 };   // 横から: 体を捻る時刻、のけぞり始め〜終わり（秒）、倒れるまで（秒）、倒れる角度（度。落ちてから lie へ戻る）
function updateFrameSlide(rig, m, side) {
  const B = rig.frame, mo = B.mo, b = m.blow, T = _fm.t, P = FRAME_POSES, dt = SIM_DT, Q = FRAME_SLIDE, t = b.age;
  if (b !== mo.blowSeen || !mo.slide) { beginFrameTum(mo, b); mo.slide = mo.tum; mo.tum = null; }
  const u = mo.slide, back = u.kind === 'B', front = u.kind === 'F', sfx = side > 0 ? '' : '_M';
  // 横から撃たれたら、よろけたあと撃たれた側へ体を捻り、前から撃たれた動きに合流する
  const face = front ? u.yaw : back ? u.yaw : u.yaw + fWrap((Math.atan2(-b.x, -b.z) + Math.PI - u.yaw) * FDEG) / FDEG * fSmooth((t - Q.turn[0]) / (Q.turn[1] - Q.turn[0]));
  mo.yaw += fWrap((face - mo.yaw) * FDEG) / FDEG * (1 - Math.exp(-(back || front ? 16 : 26) * dt));
  mo.time += dt; mo.w.aim = 0; mo.wreckFrom = null; mo.thrust = 0; mo.planted = false;
  if (mo.slash) { mo.slash = null; mo.turn = 0; }
  if (front) { T.set(P['SLIDE_F1' + sfx]); const w = Math.sin(t * 13) * (1 - fSmooth((t - 0.5) / 0.4)); fAdd(T, 'La1', 16 * w); fAdd(T, 'Ra1', -16 * w); fAdd(T, 'lean', -26 * fSmooth((t - 0.1) / 0.6)); fAdd(T, 'pit', -6 * fSmooth((t - 0.1) / 0.6)); fAdd(T, 'La0', 14 * fSmooth(t / 0.6)); fAdd(T, 'Ra0', 18 * fSmooth(t / 0.6)); }
  else {
    T.set(P['SLIDE_B1' + sfx]);
    if (!back) { const w = 1 - fSmooth((t - Q.turn[0]) / (Q.turn[1] - Q.turn[0])); fMix(T, P[u.kind === 'R' ? 'SLIDE_S' : 'SLIDE_S_M'], w); }
    fMix(T, P['SLIDE_B2' + sfx], fSmooth((t - Q.swing[0]) / (Q.swing[1] - Q.swing[0])));
    const w = Math.sin(t * 17) * fSmooth((t - 0.4) / 0.2); fAdd(T, 'La1', 26 * w); fAdd(T, 'Ra1', -26 * w); fAdd(T, 'La3', 20 * w); fAdd(T, 'Ra3', -20 * w);      // 腕を振り回して立て直そうとする
  }
  if (b.trip) {
    const s = t - b.trip, k = Math.min(1, s / Q.fall);
    if (!mo.tum) mo.tum = { ...u, a: 0, g: 0, on: true, low: true };
    T.set(P[(front ? 'SLIDE_FT' : 'SLIDE_BT') + sfx]);
    fMix(T, P[(front ? 'BLOW_P' : 'BLOW_S') + sfx], fSmooth((s - Q.fall) / 0.24));
    for (const c of ['Lz', 'Rz']) T[FC[c]] = Math.max(0.05, T[FC[c]]);
    mo.tum.a = Q.over * Math.pow(k, 1.35) - (Q.over - Q.lie) * fSmooth((s - Q.fall) / 0.2);
    // 倒れたまま滑るあいだ、床に引っ掛かって体が左右に揺れ、手足が跳ねる
    const drag = Math.min(1, Math.hypot(m.vel.x, m.vel.z) / 8) * fSmooth((s - Q.fall) / 0.15);
    mo.tum.tilt = side * drag * (7 * Math.sin((s - Q.fall) * 11) + 4 * Math.sin((s - Q.fall) * 19));
    addFrameThroes(T, s - Q.fall - 0.1);
    mo.tum.lay = fSmooth((s - Q.fall * 0.6) / 0.28);
    solveWreckSlope(m, mo.tum, dt);
  }
  stepFrameSprings(mo, T, dt);
  poseFrameBody(rig, m, b.trip ? 1 : 0, dt);
  levelFrameGuns(rig, m, -90);
  if (mo.tum) conformWreckBody(rig, m);
  finishFrameBody(rig, m, 0);
  syncFrameGuns(B, m, dt);
  updateFrameGlow(B, m, 0, t);
}

// 体の表面と背中の武器が、(dx, dz) の向きへ機体の中心からどこまで出ているか（m）
function getFrameReachTo(B, m, dx, dz) {
  let r = -Infinity;
  for (const h of getFrameHull(B)) { const e = h.node.matrixWorld.elements; for (const p of h.pts) r = Math.max(r, (e[0] * p.x + e[4] * p.y + e[8] * p.z + e[12] - m.pos.x) * dx + (e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14] - m.pos.z) * dz); }
  for (const W of Object.values(B.back || {})) W.gimbal.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const { min, max } = o.geometry.boundingBox;
    for (let i = 0; i < 8; i++) { const v = _fm.v2.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(o.matrixWorld); r = Math.max(r, (v.x - m.pos.x) * dx + (v.z - m.pos.z) * dz); }
  });
  return r;
}
// 障害物に叩きつけられて崩れ落ちる（m.blow.wall）。背中と胸のうち、壁に近いほうから当たる
const FRAME_WALL = { face: 0.16, hold: 0.12, drop: 0.52, lowDrop: 0.26, lean: [4, 15], roll: [2, 12], snap: 0.5 };   // 壁に向き直る時間、張り付く時間、崩れ落ちる時間（立っていた・倒れていた。秒）、壁へもたれる角度・横へ傾く角度（度。初め・終わり）、当たった瞬間に姿勢を寄せる割合
function updateFrameWall(rig, m, side) {
  const B = rig.frame, mo = B.mo, b = m.blow, w = b.wall, T = _fm.t, P = FRAME_POSES, Q = FRAME_WALL, dt = SIM_DT, s = b.age - w.at, sfx = side > 0 ? '' : '_M';
  if (mo.wall !== w) {
    const from = B.root.getWorldQuaternion(new THREE.Quaternion()), f = _fm.v.set(0, 0, -1).applyQuaternion(from);
    mo.wall = w; mo.wallFrom = from; mo.wallBack = f.x * w.nx + f.z * w.nz > 0; mo.blowSeen = b;
    mo.tum = { a: 0, x: 0, z: 0, g: mo.tum ? mo.tum.g : m.isGrounded ? 1 : 0, on: true, low: w.low, q: from.clone(), ox: 0, oz: 0 };
    if (mo.slash) mo.slash = null;
    mo.turn = 0; mo.w.aim = 0; mo.wreckFrom = null; mo.thrust = 0; mo.planted = false;
    if (!w.low) fMix(mo.p, P[(mo.wallBack ? 'WALL_B' : 'WALL_F') + sfx], Q.snap);      // 当たった衝撃で、一気に張り付く
  }
  const u = mo.tum, back = mo.wallBack, k = w.low ? fSmooth(0.3 + 0.7 * s / Q.lowDrop) : fSmooth((s - Q.hold) / Q.drop), d = Math.atan2(-w.nx, -w.nz);
  mo.time += dt;
  T.set(P[(back ? 'WALL_B' : 'WALL_F') + sfx]); fMix(T, P[(back ? 'WALL_BS' : 'WALL_FS') + sfx], k);
  {      // 崩れ落ちたあとも、爆発までゆっくり横へ沈み込み、ときどきびくつく
    const e = s - (w.low ? Q.lowDrop : Q.hold + Q.drop * 0.8), z = fSmooth(e / 1.1);
    fAdd(T, 'side', 16 * side * z); fAdd(T, 'lean', 10 * z); fAdd(T, 'head', 12 * z); addFrameThroes(T, e);
  }
  if (!w.low) { const j = Math.exp(-9 * s) * Math.sin(s * 38); fAdd(T, 'lean', 10 * j); fAdd(T, 'head', 26 * j); }      // 当たった反動で、頭と胸が跳ね返る
  // 体の向き: 壁に背中（胸）を向けて立ち、崩れながら壁へもたれて横へ傾く
  const lean = (Q.lean[0] + (Q.lean[1] - Q.lean[0]) * k) / FDEG, roll = side * (Q.roll[0] + (Q.roll[1] - Q.roll[0]) * k) / FDEG;
  const to = _fm.q2.setFromEuler(_fm.e.set(0, back ? d : d + Math.PI, 0)).premultiply(_fm.q3.setFromAxisAngle(_fm.v2.set(-w.nz, 0, w.nx), lean)).premultiply(_fm.q4.setFromAxisAngle(_fm.v2.set(w.nx, 0, w.nz), roll));
  u.q.copy(mo.wallFrom).slerp(to, fSmooth(s / (w.low ? Q.lowDrop * 0.8 : Q.face)));
  mo.yaw = back ? d : d + Math.PI;
  u.lay = k;
  stepFrameSprings(mo, T, dt);
  poseFrameBody(rig, m, 1, dt);
  const gap = (w.dist - getFrameReachTo(B, m, -w.nx, -w.nz)) * (1 - Math.exp(-(s < 0.03 ? 60 : 24) * dt));      // 体を壁に触れさせる（次の刻みから）
  u.ox -= w.nx * gap; u.oz -= w.nz * gap;
  levelFrameGuns(rig, m, -90);
  if (mo.tum) conformWreckBody(rig, m);
  finishFrameBody(rig, m, 0);
  syncFrameGuns(B, m, dt);
  updateFrameGlow(B, m, 0, b.age);
}

// 気を失って転がる（m.blow.dead）: 一回転して落ちたら体が横倒しになり、進む速さに合わせてゴロゴロと転がり続ける
const FRAME_ROLL = { air: 400, radius: 0.95, max: 820, tilt: 74, fall: 5.5 };   // 宙での回転（度/秒）、転がる半径（m。小さいほど速く回る）、回転の上限、横倒しの角度・倒れる速さ（/秒）
function updateFrameRoll(rig, m, side) {
  const B = rig.frame, mo = B.mo, b = m.blow, T = _fm.t, dt = SIM_DT, spd = Math.hypot(m.vel.x, m.vel.z);
  if (b !== mo.blowSeen || !mo.tum) beginFrameTum(mo, b);
  const u = mo.tum, w = Math.min(FRAME_ROLL.max, b.hits === 0 ? FRAME_ROLL.air : spd / FRAME_ROLL.radius * FDEG);
  u.on = true; u.a += w * dt; u.low = b.hits > 0;
  u.lay = (u.lay || 0) + ((u.low ? 1 : 0) - (u.lay || 0)) * (1 - Math.exp(-9 * dt)); u.limp = 0.35; solveWreckSlope(m, u, dt);      // 転がっているあいだ、手足は押し上げられるほうを主に
  if (b.age > 0.3) u.tilt = (u.tilt || 0) + (FRAME_ROLL.tilt * side - (u.tilt || 0)) * (1 - Math.exp(-FRAME_ROLL.fall * dt));
  mo.time += dt; mo.w.aim = 0; mo.wreckFrom = null; mo.thrust = 0;
  if (mo.slash) { mo.slash = null; mo.turn = 0; }
  mo.yaw += fWrap((u.yaw - mo.yaw) * FDEG) / FDEG * (1 - Math.exp(-14 * dt));
  // 重力の向き（体から見て。左・前・上）
  const q = _fm.q.setFromEuler(_fm.e.set(0, mo.yaw, 0)).premultiply(_fm.q3.setFromAxisAngle(_fm.v2.set(-u.z, 0, u.x), (u.tilt || 0) / FDEG)).premultiply(_fm.q2.setFromAxisAngle(_fm.v2.set(u.x, 0, u.z), u.a / FDEG));
  const d = _fm.v.set(0, -1, 0).applyQuaternion(q.invert()), gl = -d.x, gf = -d.z, gu = d.y;
  T.set(FRAME_POSES[{ F: 'BLOW_HF', B: 'BLOW_HB', R: 'BLOW_HR', L: 'BLOW_HR_M' }[u.kind]]);
  fMix(T, FRAME_POSES.BLOW_T, fSmooth((b.age - 0.14) / 0.2));
  fMix(T, FRAME_POSES[side > 0 ? 'BLOW_X' : 'BLOW_X_M'], fSmooth((b.age - 0.4) / 0.3));
  const k = fSmooth((b.age - 0.3) / 0.3), el = Math.atan2(gu, gf) * FDEG, sag = 0.7 * Math.hypot(gu, gf) * k;
  fAdd(T, 'head', 30 * gf * k); fAdd(T, 'hyaw', 34 * gl * k); fAdd(T, 'lean', 14 * gf * k); fAdd(T, 'side', 12 * gl * k);
  const bp = T[FC.pit] + T[FC.lean];
  for (const [a, s] of [['L', 1], ['R', -1]]) {
    const i = FC[a + 'a0'], e = THREE.MathUtils.clamp(el, -95, 95) + bp;
    T[i] += 30 * s * gl * k; T[i + 2] += 34 * s * gl * k;
    T[i + 1] += (e * 0.8 - T[i + 1]) * sag; T[i + 3] += (e - T[i + 3]) * sag;
    fAdd(T, a + 'x', 0.12 * gl * k); fAdd(T, a + 'y', -0.22 * gf * k); T[FC[a + 'z']] = Math.max(0.05, T[FC[a + 'z']] + 0.1 * gu * k);
  }
  stepFrameSprings(mo, T, dt);
  poseFrameBody(rig, m, 1, dt);
  levelFrameGuns(rig, m, -90);
  if (mo.tum) conformWreckBody(rig, m);
  finishFrameBody(rig, m, 0);
  syncFrameGuns(B, m, dt);
  updateFrameGlow(B, m, 0, b.age);
}

// 撃破から爆発まで（05-mech-rig.js の applyWreckCollapsePose から）: 腰が砕けて片膝を突き、前へ崩れて項垂れる
function updateFrameWreck(rig, m, t, side) {
  const B = rig.frame;
  if (!B) return;
  if (!B.mo) B.mo = createFrameMotion(rig.root.rotation.y);
  settleWreckStepLift(m, SIM_DT);
  if (m && m.blow && m.blow.dead) { (m.blow.wall ? updateFrameWall : m.blow.slide ? updateFrameSlide : updateFrameRoll)(rig, m, side); noteWreckTouch(B, m); return; }      // 吹き飛んで気を失っている
  const mo = B.mo, sfx = side > 0 ? '' : '_M', P = FRAME_POSES, T = _fm.t;
  const fresh = !mo.wreckFrom;
  if (fresh) { mo.wreckFrom = mo.p.slice(); mo.wreckT = 0; mo.v.fill(0); mo.planted = false; }
  if (mo.tum) {      // 吹き飛んでいる途中で撃破された: 回りきって足から落ちる
    const u = mo.tum;
    if (u.on || u.t === undefined) { u.on = false; u.from = u.a; }
    u.t = t; u.a = u.from + (360 - u.from) * fSmooth(t / FRAME_BLOW.out);
    if (t >= FRAME_BLOW.out) mo.tum = null;
  }
  mo.wreckT = t;
  T.set(mo.wreckFrom);
  if (mo.slash) { mo.slash = null; mo.turn = 0; if (m) syncFrameGuns(B, m, 0); }      // 斬撃の途中でも、刀身を畳んで光を消す
  fMix(T, P['WRECK_J' + sfx], fSmooth(t / 0.12) * 0.9);
  const k = Math.min(1, Math.max(0, (t - 0.1) / 0.42));
  fMix(T, P['WRECK_K' + sfx], k * k);
  const b = (t - 0.52) / 0.24;
  if (b > 0 && b < 1) { const j = Math.sin(b * Math.PI) * (1 - b); T[FC.pz] += 0.03 * j; T[FC.lean] += 9 * j; T[FC.head] += 12 * j; }
  fMix(T, P['WRECK_S' + sfx], fSmooth((t - 0.5) / 0.95));
  const l = (t - 1.45) / 0.5;
  if (l > 0 && l < 1) T[FC.lean] -= Math.sin(l * Math.PI) * 2.5;
  addFrameThroes(T, t - 0.8, 0.8);
  // 宙で撃破された: 気を失って手足が風に煽られ、体が前へ傾きながら落ちる。床に着いたら、続きの崩れる姿勢へ戻る
  const air = m && !m.isGrounded && m.viewerGroundY === undefined ? 1 : 0;
  if (fresh) { mo.limp = 0; mo.limpT = 0; }
  mo.limp += (air - mo.limp) * (1 - Math.exp(-(air ? 5 : 11) * SIM_DT)); mo.limpT += SIM_DT;
  const w = mo.limp, h = mo.limpT;
  if (w > 0.002) {
    fMix(T, P['BLOW_T' + sfx], w);
    for (const [i, a] of ['L', 'R'].entries()) {
      fAdd(T, a + 'a0', 16 * w * Math.sin(h * 7.3 + i * 2.1)); fAdd(T, a + 'a1', 30 * w * Math.sin(h * 8.9 + i * 2.7)); fAdd(T, a + 'a3', 30 * w * Math.sin(h * 8.9 + i * 2.7 - 0.9));
      fAdd(T, a + 'y', 0.12 * w * Math.sin(h * 6.7 + i * 3)); fAdd(T, a + 'pit', 16 * w * Math.sin(h * 6.7 + i * 3 - 0.8));
    }
    fAdd(T, 'head', 14 * w * Math.sin(h * 7.7)); fAdd(T, 'lean', 8 * w * Math.sin(h * 5.9)); fAdd(T, 'twist', 12 * w * Math.sin(h * 5.1));
  }
  T[FC.tp] = T[FC.tp] * (1 - w) + 34 * w * fSmooth(h / 0.9); T[FC.tr] = T[FC.tr] * (1 - w) + 12 * side * w * Math.sin(h * 2.6);
  mo.p.set(T);
  poseFrameBody(rig, m || { pos: rig.root.position, isGrounded: true, viewerGroundY: 0 }, Math.max(air, w), w > 0.002 ? SIM_DT : 0);
  if (m) levelFrameGuns(rig, m, -90);
  finishFrameBody(rig, m, 0);
  updateFrameGlow(B, m, 0, t);
  if (m && m.isDestroyed) noteWreckTouch(B, m);
}

// 銃の先の世界の位置（反動の光を出す所。弾の出る位置は変えない）
function getFrameGunTipWorld(rig, armKey, out = new THREE.Vector3()) {
  const s = armKey === 'LEFT' ? 'l' : 'r', B = rig && rig.frame;
  if (!B || !B.tip) return null;
  const g = B.m ? getFrameGun(B, s, B.m) : null, back = B.m ? getBackWeapon(B, s, B.m) : null;
  if (back) return getBackMuzzle(back, out);
  return B.node['lowerarm_' + s].localToWorld(out.copy(g ? g.muzzle : B.tip[s]));
}
