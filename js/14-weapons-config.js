// ============================================================================
// 14-weapons-config.js
// 武器まわりの表示補助・チューニング値・トースト表示
// 武器・装備・敵の榴弾の数値（WEAPONS など）は js/06-weapons-data.js（docs/weapons.md から自動生成）にあります。
// 主な定義: getHudWeaponName, autoFire, orbitLockCamEnabled, rangeVisEnabled, touchVizEnabled, enemyAttackEnabled, BASE_SWIPE_SENS, tuning, showActionFeedback
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は index.html の <script>）。
// ============================================================================
'use strict';

// 腕に何も持たない（テストモードの「なし」）。equippedArms には 'NONE' を入れ、WEAPONS には無い。射程の円などは、この値で見えない大きさになる
const UNARMED_WEAPON = { name: '—', minRange: 0, maxRange: 0.01, totalDamage: 0, impactForce: 0, color: bmHex('slate-400'), cssColor: bmCss('slate-400') };
function getHudWeaponName(weaponKey) {
  const w = WEAPONS[weaponKey];
  if (!w) return 'NONE';
  return String(w.hudName || weaponKey).toUpperCase().slice(0, 8);
}

// 武器スロット（取り付け位置）。左右それぞれ 腕の上面・腕の下面・背中 の3つ
const WEAPON_SLOTS = ['upper', 'lower', 'shoulder'];
// 選んで持ち込んだ武装（テストモード・120秒モード・対人VS）: { loadout: { LEFT: { upper, lower, shoulder }, RIGHT: … }, slots: { LEFT: いま使っているスロット, RIGHT } }
// 腕の武器は上面・下面のどちらにも付けられ、同じ武器を2つ付けてもよい。null は、標準の武装（武装を選ばずに始めた場面・ビューワーなど）
let playerCarry = null;           // 自機の分（mech.carry と同じもの。16-app-ui.js の setPlayerArms が入れる）
// 腕で使っている武器のスロット。武器が無ければ null
function getWeaponSlot(m, arm) {
  const k = m.equippedArms[arm], c = m.carry;
  if (!WEAPONS[k]) return null;
  if (c && c.loadout[arm][c.slots[arm]] === k) return c.slots[arm];
  return WEAPONS[k].mount;
}

let autoFire = true;
let orbitLockCamEnabled = true;
// 自機を中心とした射程円の常時表示（⚙ 設定 → 一般。既定は OFF）。武器交換の直後に広がる演出は、この設定に関係なく出る
const RANGE_VIS_KEY = 'bm.rangeVis.v1';
let rangeVisEnabled = false;
try { rangeVisEnabled = localStorage.getItem(RANGE_VIS_KEY) === 'on'; } catch (_) {}
let touchVizEnabled = true;
let enemyAttackEnabled = true;
const BASE_SWIPE_SENS = 0.0042;
const tuning = {
  cameraTurnSpeed: 2.0,
  groundDragFactor: 1.0,
  boostPowerScale: 1.0,
  orbitTrackSpeed: 1.0,
  cameraDistance: 16.4,
  springStiffness: 28.0
};
// 設定の初期値（「設定をすべて初期値に戻す」ボタンが使う）。スライダーの既定値は tuning の初期値と同じにすること
const TUNING_DEFAULTS = Object.freeze({ ...tuning });

// 行動の通知（画面の中央の少し上の帯）。ふだんは出さない（⚙ 設定 → 一般。既定は OFF）
// notice: 設定に関係なく出すもの（エラー・3D の復帰待ち・押したボタンの結果）。秒数を渡すとその時間だけ、Infinity は次の知らせまで
const ACTION_TOAST_KEY = 'bm.actionToast.v1';
let actionToastEnabled = false, actionNoticeTimer = 0;
try { actionToastEnabled = localStorage.getItem(ACTION_TOAST_KEY) === 'on'; } catch (_) {}
function syncActionToastVisible() { document.body.classList.toggle('show-action-toast', actionToastEnabled); }
syncActionToastVisible();
function showActionFeedback(msg, accentColor = bmCss('sky-400'), notice = 0) {
  if (!actionToast) return;
  if (!notice && !actionToastEnabled && actionToast.classList.contains('notice')) return;   // 大事な知らせを、行動の通知で消さない
  actionToast.textContent = msg;
  actionToast.style.borderLeftColor = accentColor;
  clearTimeout(actionNoticeTimer);
  actionToast.classList.toggle('notice', notice > 0);
  if (notice > 0 && notice < Infinity) actionNoticeTimer = setTimeout(() => actionToast.classList.remove('notice'), notice * 1000);
}
