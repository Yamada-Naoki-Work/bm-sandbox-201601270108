// ============================================================================
// 07b-hud-layout.js
// HUD の部品ごとの位置・大きさ・濃さ（縦画面と横画面で別々）
//  - 正本は下の HUD_LAYOUT_BASE（変えた部品だけを書く。空なら css・各描画処理の元の配置のまま）
//  - HUDエディタ（js/game/16d-hud-editor.js）で変えた分は、この端末の localStorage に差分として保存し、正本に重ねる
//  - x, y: 元の位置からのずれ（px。右・下が正）、s: 大きさ（倍率）、a: ふだんの濃さ（HUD_ALPHA_MIN〜HUD_ALPHA_MAX。値が変わっているあいだは常に HUD_ALPHA_MAX）
//    mirror の部品は、左手で操作しているとき x が左右反転する。左右の武器（weapon）は x が外向き
// 部品を足すとき: HUD_PARTS に1行足し、css の opacity を var(--hud-a-<key>, 元の値) にし、docs/texts.md に hudedit.p_<key> を足す
// 主な定義: HUD_LAYOUT_BASE, HUD_PARTS, hudLayout, getHudPart, hudIdleAlpha, applyHudLayout, syncHudLayout, setHudPart, saveHudLayout, loadHudLayout
// ============================================================================
'use strict';

const HUD_LAYOUT_BASE = {
  portrait: {},
  landscape: {}
};

// a: 元の濃さ。els: 動かす要素（canvas・SVG の中に描く部品は空。描画側が getHudPart を読む）
// ax, ay: 元の css が transform: translate(-50%) で中央に寄せている割合（[縦画面, 横画面]）。大きさを変えても中心がずれないように打ち消す
const HUD_PARTS = [
  { key: 'weapon', a: 0.2, els: ['hudArmLeft', 'hudArmRight'] },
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
  { key: 'cover', a: 0.8, els: [] },      // SHOOT FROM COVER の文字（15-overlay2d.js の drawCoverShotHud）。輪郭は遮蔽物の形そのものなので動かない
  { key: 'mcue', a: 0.4, els: ['meleeCue'], mirror: true },   // 近接攻撃の合図（15f-melee-cue.js）。TAP のときは常に上限の濃さ
  { key: 'compass', a: 0.2, els: [] },
  { key: 'toast', a: 0.8, els: ['actionToast'], ax: [0.5, 0.5] },
  { key: 'comms', a: 0.8, els: ['commsHud'], ax: [0.5, 0.5] },
  { key: 'timer', a: 0.8, els: ['mode120TimerBanner'], ax: [0.5, 0.5] },
  { key: 'swap', a: 0.8, els: ['centerSwapBtn'], ax: [0, 0.5], mirror: true },
  { key: 'badge', a: 0.8, els: ['pilotBadgeDock'], ax: [0.5, 0], mirror: true },
  { key: 'buttons', a: 0.8, els: ['hudBtnRow1', 'hudBtnRow2'] },
  { key: 'engage', a: 0.8, els: ['respawnEngage'] },
  { key: 'killer', a: 0.8, els: ['killerInfo'], ax: [0.5, 0.5], ay: [0, 0.5] }
];
const HUD_PART_BY_KEY = Object.fromEntries(HUD_PARTS.map((p) => [p.key, p]));
const HUD_SCALE_MIN = 0.5, HUD_SCALE_MAX = 2, HUD_OFFSET_MAX = 2000;
const HUD_LAYOUT_KEY = 'bm.hudLayout.v1';

const hudLayout = { over: { portrait: {}, landscape: {} }, landscape: false, hand: 'RIGHT', applied: '' };

function getHudBase(key, landscape = hudLayout.landscape) {
  return { x: 0, y: 0, s: 1, a: HUD_PART_BY_KEY[key].a, ...(HUD_LAYOUT_BASE[landscape ? 'landscape' : 'portrait'][key] || {}) };
}
function getHudPart(key, landscape = hudLayout.landscape) {
  return { ...getHudBase(key, landscape), ...(hudLayout.over[landscape ? 'landscape' : 'portrait'][key] || {}) };
}
// x の向き（左手の操作で左右が反転する部品は -1）。縦画面では自機ゲージと近接の合図だけが手で左右に入れ替わる
function getHudSign(key, landscape = hudLayout.landscape, hand = hudLayout.hand) {
  return HUD_PART_BY_KEY[key].mirror && hand === 'LEFT' && (landscape || key === 'gauge' || key === 'mcue') ? -1 : 1;
}
const hudAlphaNow = Object.fromEntries(HUD_PARTS.map((p) => [p.key, p.a]));
function hudIdleAlpha(key) { return hudAlphaNow[key]; }

function cleanHudPart(v) {
  const num = (n, lo, hi, step) => Math.round(Math.min(hi, Math.max(lo, n)) / step) * step;
  const fix = (n) => Number(n.toFixed(2));
  return {
    x: fix(num(v.x, -HUD_OFFSET_MAX, HUD_OFFSET_MAX, 1)), y: fix(num(v.y, -HUD_OFFSET_MAX, HUD_OFFSET_MAX, 1)),
    s: fix(num(v.s, HUD_SCALE_MIN, HUD_SCALE_MAX, 0.05)), a: fix(num(v.a, HUD_ALPHA_MIN, HUD_ALPHA_MAX, 0.05))
  };
}
// 値を変えて画面に反映する（保存は saveHudLayout）。正本と同じになったら差分から消す
function setHudPart(key, change, landscape = hudLayout.landscape) {
  const base = getHudBase(key, landscape), v = cleanHudPart({ ...getHudPart(key, landscape), ...change });
  const map = hudLayout.over[landscape ? 'landscape' : 'portrait'];
  if (Object.keys(v).every((k) => v[k] === base[k])) delete map[key]; else map[key] = v;
  applyHudLayout();
}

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
      const x = v.x * (p.key === 'weapon' && n === 0 ? -1 : sign);
      const cx = p.ax ? p.ax[i] : 0, cy = p.ay ? p.ay[i] : 0;
      const pct = (c) => `${(-c * 100 * (1 - v.s)).toFixed(3)}%`;
      // transform とは別の translate / scale を使う（css・JS の transform による演出と重ねられる）
      el.style.translate = moved ? `calc(${x}px + ${pct(cx)}) calc(${v.y}px + ${pct(cy)})` : '';
      el.style.scale = v.s !== 1 ? String(v.s) : '';
    });
  }
  hudLayout.applied = `${hudLayout.landscape}|${hudLayout.hand}`;
}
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
      out[side][key] = cleanHudPart(v);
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
