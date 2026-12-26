// ============================================================================
// 07b-hud-layout.js
// HUD の部品ごとの位置・大きさ・濃さ（縦画面と横画面で別々）
//  - 正本は下の HUD_LAYOUT_BASE（変えた部品だけを書く。空なら css・各描画処理の元の配置のまま）
//  - HUDエディタ（js/game/16d-hud-editor.js）で変えた分は、この端末の localStorage に差分として保存し、正本に重ねる
//  - x, y: 元の位置からのずれ（px。右・下が正）、s: 大きさ（倍率）、a: ふだんの濃さ（HUD_ALPHA_MIN〜HUD_ALPHA_MAX。値が変わっているあいだは常に HUD_ALPHA_MAX）
//    mirror の部品は、左手で操作しているとき x が左右反転する。射程外の文字（oor）は x が外向き
//    z: 重ね順（大きいほど手前。何も変えていなければ HUD_ORDER の順番の番号）、h: 利き手で入れ替わる部品の固定（0 入れ替える・1 右手の位置で固定・-1 左手の位置で固定）
//    武器の名前は、スロットごとの部品 wname_<l|r>_<upper|lower|shoulder> の x, y を wname に足した位置に出る。
//    全部の武器を出しているあいだ（出撃・再出撃の直後）は、代わりに wall_<l|r>_<upper|lower|shoulder> を足す（ふだんの2つとは別に決められる）
//  - 重ね順を1つでも変えると body.hud-layers が付き、全部の部品が1つの並びになる（キャンバスに描く部品は専用のキャンバス hudLayerCtx に分かれる）。変えていなければ、css の z-index のまま
// 部品を足すとき: HUD_PARTS に1行足し、HUD_ORDER に入れ、css の opacity を var(--hud-a-<key>, 元の値) にし、docs/texts.md に hudedit.p_<key> を足す
// 主な定義: HUD_LAYOUT_BASE, HUD_PARTS, hudLayout, getHudPart, hudIdleAlpha, applyHudLayout, syncHudLayout, setHudPart, saveHudLayout, loadHudLayout, getHudHand, getHudOrder, hudLayers, hudLayerCtx
// ============================================================================
'use strict';

const HUD_LAYOUT_BASE = {
  portrait: {
    oor: { y: -19 },
    boost: { a: 0.8 },
    gauge: { y: -13, s: 0.95, a: 0.8 },
    shield_pct: { a: 0.8 },
    armor_pct: { a: 0.8 },
    shield_label: { a: 0.8 },
    armor_label: { a: 0.8 },
    wname: { x: 13, y: 88, s: 1.1, a: 0.8, z: 23 },
    foe_name: { x: -81, y: -23 },
    foe_wname: { y: 22 },
    foe_gauge: { y: 14, s: 0.95 },
    cover: { y: -117 },
    mcue: { s: 1.05, a: 0.35, z: -1 },
    toast: { x: -87, y: -239 },
    timer: { y: -70 },
    swap: { x: -5, y: -74 },
    buttons: { y: -33 }
  },
  landscape: {}
};

// a: 元の濃さ。els: 動かす要素（canvas・SVG の中に描く部品は空。描画側が getHudPart を読む）
// ax, ay: 元の css が transform: translate(-50%) で中央に寄せている割合（[縦画面, 横画面]）。大きさを変えても中心がずれないように打ち消す
const HUD_PARTS = [
  { key: 'oor', a: 0.8, els: ['hudArmLeft', 'hudArmRight'] },      // 射程外の文字（左右の武器のリロードの弧と READY の札は廃止。リロードは武器の名前の下の棒）
  { key: 'boost', a: 0.2, els: ['hudBoost'] },
  { key: 'locktag', a: 0.8, els: ['reticleTag'], ax: [0.5, 0.5] },
  { key: 'gauge', a: 0.4, els: [], mirror: true },
  // 自機ゲージの文字。svg: [要素, 円の中心から見た元の位置 x, y]。x, y の単位は円と一緒に拡大縮小される
  { key: 'shield_pct', a: 0.4, els: [], svg: ['shieldArcPct', -16, 26.4] },
  { key: 'armor_pct', a: 0.4, els: [], svg: ['armorArcPct', 16, 26.4] },
  { key: 'shield_label', a: 0.4, els: [], svg: ['shieldGaugeLabel', -16, 36] },
  { key: 'armor_label', a: 0.4, els: [], svg: ['armorGaugeLabel', 16, 36] },
  { key: 'wname', a: 0.4, els: [] },      // 武器のモデルから引き出す武器名（15e-weapon-labels.js）。x は外向き
  // ロックオンした相手のまわりに出るもの（x は相手から見て外向き）と、カバー中の文字。どれもふだんから上限の濃さ
  { key: 'foe_name', a: 0.8, els: [] },   // 敵メサイア名称情報（15-overlay2d.js の drawEnemyMessiahInfo）
  { key: 'foe_wname', a: 0.8, els: [] },  // 相手の武器の名前（15e-weapon-labels.js）
  { key: 'foe_gauge', a: 0.4, els: [] },  // 敵メサイアのシールドとアーマーの円環（15j-foe-gauge.js）。濃さの決まりは自機のゲージと同じ。x は画面の右が正
  { key: 'cover', a: 0.8, els: [] },      // SHOOT FROM COVER の文字（15-overlay2d.js の drawCoverShotHud）。輪郭は遮蔽物の形そのものなので動かない
  { key: 'vault', a: 0.8, els: [] },      // カバー中の、乗り越えられる向きの矢印（15i-vault-guide.js）
  { key: 'mcue', a: 0.4, els: ['meleeCue'], mirror: true },   // 近接攻撃の合図（15f-melee-cue.js）。TAP のときは常に上限の濃さ
  { key: 'compass', a: 0.2, els: [] },
  { key: 'toast', a: 0.8, els: ['actionToast'], ax: [0.5, 0.5], keepX: true },
  { key: 'comms', a: 0.8, els: ['commsHud'], ax: [0.5, 0.5] },
  { key: 'timer', a: 0.8, els: ['mode120TimerBanner', 'vsBanner'], ax: [0.5, 0.5] },
  { key: 'swap', a: 0.8, els: ['centerSwapBtn'], ax: [0, 0.5], mirror: true },
  { key: 'badge', a: 0.8, els: ['pilotBadgeDock'], ax: [0.5, 0], mirror: true },
  { key: 'buttons', a: 0.8, els: ['hudBtnRow1', 'hudBtnRow2'], keepTop: true },
  { key: 'engage', a: 0.8, els: ['respawnEngage'] },
  { key: 'killer', a: 0.8, els: ['killerInfo'], ax: [0.5, 0.5], ay: [0, 0.5] }
];
// 武器の名前の、スロットごとの位置。「武器の名前」（wname）の位置に足すずれで、x は外向き。使うのは x と y だけ（大きさ・濃さ・重ね順は wname と共通）
// slot: [機体の側, 取り付け位置（js/14-weapons-config.js の WEAPON_SLOTS）]。HUDエディタでは「武器の名前」の下の段で選ぶ
for (const [side, arm] of [['l', 'LEFT'], ['r', 'RIGHT']]) for (const slot of ['upper', 'lower', 'shoulder']) HUD_PARTS.push({ key: `wname_${side}_${slot}`, a: 0.4, els: [], slot: [arm, slot] });
// wall_*: 全部の武器を出しているあいだの位置。自動で並べた位置に足す（HUDエディタの「武器の名前」→「全部」で、1つずつ動かす）
for (const p of HUD_PARTS.filter((q) => q.slot)) HUD_PARTS.push({ ...p, key: p.key.replace('wname', 'wall'), all: true });
const getHudSlotKey = (arm, slot, all = false) => `${all ? 'wall' : 'wname'}_${arm === 'LEFT' ? 'l' : 'r'}_${slot}`;
// もとの重ね順（奥から手前。css の z-index と描く順のとおり）
const HUD_ORDER = ['gauge', 'shield_pct', 'armor_pct', 'shield_label', 'armor_label', 'oor', 'boost', 'locktag', 'compass', 'wname', 'cover', 'foe_name',
  'comms', 'toast', 'badge', 'engage', 'killer', 'swap', 'buttons', 'timer', 'mcue', 'foe_wname', 'vault', 'foe_gauge'];      // 足すときは最後に（番号が保存されるので、途中に入れるとずれる）
const HUD_LAYER_Z = 9;            // 並べた部品の z-index の始まり（敵の枠などを描く #overlay2d の 8 より手前、SWAP の円の 38 より奥）
const HUD_Z_MAX = 1000;
const HUD_PART_BY_KEY = Object.fromEntries(HUD_PARTS.map((p) => [p.key, p]));
const HUD_SCALE_MIN = 0.5, HUD_SCALE_MAX = 2, HUD_OFFSET_MAX = 2000;
const HUD_LAYOUT_KEY = 'bm.hudLayout.v1';

const hudLayout = { over: { portrait: {}, landscape: {} }, landscape: false, hand: 'RIGHT', applied: '' };

// window.BM_PLAIN_HUD: テスト用。HUD_LAYOUT_BASE を使わず、元の配置で動かす（標準の配置を変えるたびに、位置のテストが変わらないように）
function getHudBase(key, landscape = hudLayout.landscape) {
  return { x: 0, y: 0, s: 1, a: HUD_PART_BY_KEY[key].a, z: HUD_ORDER.indexOf(key), h: 0, ...((!window.BM_PLAIN_HUD && HUD_LAYOUT_BASE[landscape ? 'landscape' : 'portrait'][key]) || {}) };
}
function getHudPart(key, landscape = hudLayout.landscape) {
  return { ...getHudBase(key, landscape), ...(hudLayout.over[landscape ? 'landscape' : 'portrait'][key] || {}) };
}
// x の向き（左手の操作で左右が反転する部品は -1）。縦画面では自機ゲージと近接の合図だけが手で左右に入れ替わる
function canHudSwapHand(key, landscape = hudLayout.landscape) {
  return Boolean(HUD_PART_BY_KEY[key].mirror && (landscape || key === 'gauge' || key === 'mcue'));
}
// その部品を置く手の側。固定してあれば、操作している手に関係なく同じ側
function getHudHand(key, hand = hudLayout.hand, landscape = hudLayout.landscape) {
  const h = getHudPart(key, landscape).h;
  return h ? (h < 0 ? 'LEFT' : 'RIGHT') : hand;
}
function getHudSign(key, landscape = hudLayout.landscape, hand = hudLayout.hand) {
  return canHudSwapHand(key, landscape) && getHudHand(key, hand, landscape) === 'LEFT' ? -1 : 1;
}
const hudAlphaNow = Object.fromEntries(HUD_PARTS.map((p) => [p.key, p.a]));
function hudIdleAlpha(key) { return hudAlphaNow[key]; }

function cleanHudPart(v) {
  const num = (n, lo, hi, step) => Math.round(Math.min(hi, Math.max(lo, n)) / step) * step;
  const fix = (n) => Number(n.toFixed(2));
  return {
    x: fix(num(v.x, -HUD_OFFSET_MAX, HUD_OFFSET_MAX, 1)), y: fix(num(v.y, -HUD_OFFSET_MAX, HUD_OFFSET_MAX, 1)),
    s: fix(num(v.s, HUD_SCALE_MIN, HUD_SCALE_MAX, 0.05)), a: fix(num(v.a, HUD_ALPHA_MIN, HUD_ALPHA_MAX, 0.05)),
    z: Number(Math.min(HUD_Z_MAX, Math.max(-HUD_Z_MAX, v.z)).toFixed(6)), h: Math.sign(v.h)
  };
}
// 値を変えて画面に反映する（保存は saveHudLayout）。正本と同じになったら差分から消す
function setHudPart(key, change, landscape = hudLayout.landscape) {
  const base = getHudBase(key, landscape), v = cleanHudPart({ ...getHudPart(key, landscape), ...change });
  const map = hudLayout.over[landscape ? 'landscape' : 'portrait'];
  if (Object.keys(v).every((k) => v[k] === base[k])) delete map[key]; else map[key] = v;
  applyHudLayout();
}

// keepTop の部品（押すボタン）は、上へ動かしても画面の上端から出さない。上の余白（--ui-top-extra・安全領域）は端末と起動のしかたで違い、
// iPhone のホーム画面から起動したときの配置のままだと、ブラウザで開いたときに画面の外へ出て押せなくなる。値は css の .hud-top-right の top と対
const HUD_KEEP_TOP = 'calc(-2px - env(safe-area-inset-top, 0px) - var(--ui-top-extra))';
// keepX の部品（中央寄せの、文の長さが変わる帯）は、長い文のときだけ画面の左右の端で止める（translate の % は自分の幅）
function applyHudLayout() {
  const i = hudLayout.landscape ? 1 : 0;
  for (const p of HUD_PARTS) {
    const v = getHudPart(p.key), sign = getHudSign(p.key);
    hudAlphaNow[p.key] = v.a;
    if (v.a === p.a) document.documentElement.style.removeProperty(`--hud-a-${p.key}`);
    else document.documentElement.style.setProperty(`--hud-a-${p.key}`, v.a);
    if (p.svg) document.getElementById(p.svg[0]).setAttribute('transform', `translate(${p.svg[1] + v.x} ${p.svg[2] + v.y}) scale(${v.s})`);
    const moved = v.x !== 0 || v.y !== 0 || v.s !== 1;
    p.els.forEach((id, n) => {
      const el = document.getElementById(id);
      if (!el) return;
      const x = v.x * (p.key === 'oor' && n === 0 ? -1 : sign);
      const cx = p.ax ? p.ax[i] : 0, cy = p.ay ? p.ay[i] : 0;
      const pct = (c) => `${(-c * 100 * (1 - v.s)).toFixed(3)}%`;
      // transform とは別の translate / scale を使う（css・JS の transform による演出と重ねられる）
      el.style.translate = moved ? `${p.keepX ? `clamp(50% - 50vw, ${x}px + ${pct(cx)}, 50vw - 50%)` : `calc(${x}px + ${pct(cx)})`} ${p.keepTop ? `max(${v.y}px, ${HUD_KEEP_TOP})` : `calc(${v.y}px + ${pct(cy)})`}` : '';
      el.style.scale = v.s !== 1 ? String(v.s) : '';
    });
  }
  applyHudLayers();
  hudLayout.applied = `${hudLayout.landscape}|${hudLayout.hand}`;
}

// ---- 重ね順 ----------------------------------------------------------------
const hudLayers = { on: false, cv: {} };   // cv: キャンバスに描く部品の専用キャンバス { el, ctx, used }
// 奥から手前への部品の並び
function getHudOrder(landscape = hudLayout.landscape) {
  const z = Object.fromEntries(HUD_ORDER.map((k) => [k, getHudPart(k, landscape).z]));
  return [...HUD_ORDER].sort((a, b) => z[a] - z[b] || HUD_ORDER.indexOf(a) - HUD_ORDER.indexOf(b));
}
const isHudZMoved = (key) => getHudPart(key).z !== HUD_ORDER.indexOf(key);
const HUD_LAYER_ELS = { gauge: ['mechGauge'], swap: ['hudSwapSlot'] };   // z-index を付ける要素が els と違う部品
function applyHudLayers() {
  const L = hudLayers, order = getHudOrder();
  L.on = HUD_ORDER.some(isHudZMoved);
  document.body.classList.toggle('hud-layers', L.on);
  for (const p of HUD_PARTS) {
    const z = L.on ? String(HUD_LAYER_Z + order.indexOf(p.key)) : '';
    for (const id of HUD_LAYER_ELS[p.key] || (p.svg ? [`${p.svg[0]}Layer`] : p.els)) document.getElementById(id).style.zIndex = z;
    if (L.cv[p.key]) L.cv[p.key].el.style.zIndex = z;
  }
}
// キャンバスに描く部品の描き先。重ね順を変えていなければ、渡された ctx のまま（15-overlay2d.js・15e-weapon-labels.js）
function hudLayerCtx(key, ctx) {
  if (!hudLayers.on) return ctx;
  let c = hudLayers.cv[key];
  const base = document.getElementById('overlay2d');
  if (!c) {
    const el = document.createElement('canvas');
    el.className = 'hud-layer'; el.id = `hudLayer_${key}`;
    el.style.zIndex = String(HUD_LAYER_Z + getHudOrder().indexOf(key));
    base.after(el);
    c = hudLayers.cv[key] = { el, ctx: el.getContext('2d'), used: false };
  }
  if (!c.used) {
    c.used = true; c.el.hidden = false;
    if (c.el.width !== base.width || c.el.height !== base.height) { c.el.width = base.width; c.el.height = base.height; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.ctx.setTransform(1, 0, 0, 1, 0, 0);
    c.ctx.clearRect(0, 0, c.el.width, c.el.height);
    c.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  c.ctx.globalAlpha = ctx.globalAlpha;
  return c.ctx;
}
// 1回の描画の始めと終わりに呼ぶ。描かれなかった部品のキャンバスは隠す
function beginHudLayers() { for (const c of Object.values(hudLayers.cv)) c.used = false; }
function endHudLayers() { for (const c of Object.values(hudLayers.cv)) if (!c.used) c.el.hidden = true; }
// 画面の向き・操作している手が変わったら当て直す（17-main-loop.js が毎フレーム呼ぶ）
function syncHudLayout(landscape, hand) {
  if (hudLayout.applied === `${landscape}|${hand}`) return;
  hudLayout.landscape = landscape;
  hudLayout.hand = hand;
  applyHudLayout();
}

function parseHudOverrides(saved) {
  const out = { portrait: {}, landscape: {} };
  for (const side of Object.keys(out)) {
    const map = saved && typeof saved === 'object' && saved[side];
    if (!map || typeof map !== 'object') continue;
    for (const [key, v] of Object.entries(map)) {
      if (!(key in HUD_PART_BY_KEY) || !v || !['x', 'y', 's', 'a'].every((k) => Number.isFinite(v[k]))) continue;
      const base = getHudBase(key, side === 'landscape');
      out[side][key] = cleanHudPart({ ...v, z: Number.isFinite(v.z) ? v.z : base.z, h: Number.isFinite(v.h) ? v.h : base.h });   // 重ね順と固定が無いころの保存も読む
    }
  }
  return out;
}
function saveHudLayout() {
  try {
    const o = hudLayout.over;
    if (Object.keys(o.portrait).length + Object.keys(o.landscape).length) localStorage.setItem(HUD_LAYOUT_KEY, JSON.stringify(o));
    else localStorage.removeItem(HUD_LAYOUT_KEY);
  } catch (_) {}
}
function loadHudLayout() {
  try { hudLayout.over = parseHudOverrides(JSON.parse(localStorage.getItem(HUD_LAYOUT_KEY) || 'null')); } catch (_) {}
}
loadHudLayout();
