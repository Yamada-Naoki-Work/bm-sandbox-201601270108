// ============================================================================
// 15e-weapon-labels.js
// 自機の武器のモデルから、鍵形のコネクターで武器名とカテゴリ名を引き出す（2Dオーバーレイ。描画ごと）
//  - ふだんは、いま使っている左右の武器だけ。濃さはHUDエディタの「武器の名前」（wname）、持ち替えた直後は WEAPON_LABEL_CHANGED 秒だけ上限の濃さ
//  - 出撃・再出撃のときは、使っていない武器（腕に付けたまま・背中に畳んでいる）も含めて、機体に付いている全部を WEAPON_LABEL_DEPLOY 秒だけ上限の濃さで出す
//  - 武器の側（左・右）の外へ出し、縦に重ならないよう並べる。ふだんは照準の円と自機ゲージを避ける
//  - 全部を出しているあいだは、ほかの HUD を避けず、専用のキャンバス #weaponLabelTop で全部の HUD の手前に描く
//  - 名前は docs/weapons.md の name、カテゴリは docs/texts.md の wcat.*。線の作りは敵メサイア名称情報（15-overlay2d.js）とそろえる
// 主な定義: weaponLabels, showAllWeaponLabels, drawWeaponLabels, getWeaponLabelBoxes
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const WEAPON_LABEL_DEPLOY = 2;               // 出撃・再出撃で全部を出す時間（秒）
const WEAPON_LABEL_CHANGED = 1.2;            // 持ち替えた武器を濃く出す時間（秒）
const WEAPON_LABEL_FADE = 0.2;               // 出る・消える・濃さが変わる時間（秒）
const WEAPON_LABEL_OUT = 34;                 // 機体の横幅の端から、名前までの距離（px）
const WEAPON_LABEL_RISE = 18;                // 武器から名前の線までの高さ（px）
const WEAPON_LABEL_H = 22;                   // 線から下の、名前の高さ（px）
const WEAPON_LABEL_LEG = 8;                  // 名前の手前の、水平な線の長さ（px）
const WEAPON_LABEL_EDGE = 6;                 // 画面の端との間（px）
const WEAPON_LABEL_FOLLOW = 12;              // 武器の揺れに、名前の高さが付いていく速さ（1/秒）

// all: 全部を出す残り秒数。slide: 終わったあと、ふだんの位置へ滑って戻る残り秒数。items: 側（-1・1）＋武器のキーごとの { k 出ている度合い, hot 濃さ, changed 残り秒数, rel 機体から見た高さ }
const weaponLabels = { all: 0, slide: 0, dead: false, time: 0, items: {}, boxes: [], equipped: '' };
const weaponLabelTop = document.getElementById('weaponLabelTop'), ctxLabelTop = weaponLabelTop.getContext('2d');
const _wl = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() };

function showAllWeaponLabels() { weaponLabels.all = WEAPON_LABEL_DEPLOY; }

// 機体に見えている武器の一覧 [{ key, side: 左 -1・右 1, active, at: 線の根元（世界） }]
function getMountedWeapons() {
  const B = playerRig.frame, out = [];
  if (!B || !B.guns) return out;
  for (const [s, side] of [['l', -1], ['r', 1]]) {
    const key = mech.equippedArms[s === 'l' ? 'LEFT' : 'RIGHT'];
    for (const g of Object.values(B.guns[s])) {      // 使っていない武器も、腕に付いているもの（05i の isWeaponShown）は入れる
      if (!isWeaponShown(B.guns[s], g, key)) continue;
      const geo = g.mesh.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      out.push({ key: g.key, side, active: g.key === key, at: g.mesh.localToWorld(geo.boundingBox.getCenter(new THREE.Vector3())) });
    }
  }
  for (const W of Object.values(B.back || {})) {
    const active = getBackWeapon(B, 'l', mech) === W || getBackWeapon(B, 'r', mech) === W;
    out.push({ key: W.key, side: Math.sign(W.meta.pivot[0]), active, at: W.gimbal.localToWorld(new THREE.Vector3(0, 0.3, 0)) });
  }
  return out;
}

// 全部を出しているあいだだけ、いちばん手前のキャンバスを出す
function openWeaponLabelTop() {
  const W = overlay2d.width, H = overlay2d.height, dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (weaponLabelTop.width !== W || weaponLabelTop.height !== H) { weaponLabelTop.width = W; weaponLabelTop.height = H; }
  ctxLabelTop.setTransform(1, 0, 0, 1, 0, 0);
  ctxLabelTop.clearRect(0, 0, W, H);
  ctxLabelTop.setTransform(dpr, 0, 0, dpr, 0, 0);
  weaponLabelTop.hidden = false;
  return ctxLabelTop;
}

function drawWeaponLabels(ctx, cssW, cssH) {
  const L = weaponLabels, now = performance.now(), dt = Math.min(0.05, Math.max(0, (now - L.time) / 1000)), editing = hudEditor.open;
  L.time = now;
  L.boxes.length = 0;
  weaponLabelTop.hidden = true;
  if (L.dead && !mech.isDestroyed) showAllWeaponLabels();      // 再出撃した
  L.dead = mech.isDestroyed;
  if (L.dead || !(gameModeState.screen === 'PLAYING' || editing)) { L.items = {}; L.equipped = ''; return; }
  const all = L.all > 0 && !editing;
  L.slide = all ? 0.5 : Math.max(0, L.slide - dt);
  L.all = Math.max(0, L.all - dt);
  const hidden = !editing && radialState.menuOpen;      // SWAP の円を開いているあいだは隠す
  _wl.a.set(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z);
  _wl.b.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(MECH_GAUGE_BODY_M).add(_wl.a);
  _wl.c.set(Math.cos(mech.yaw), 0, -Math.sin(mech.yaw)).add(_wl.a);
  for (const v of [_wl.a, _wl.b, _wl.c]) v.project(camera);
  if (_wl.a.z >= 1) return;
  const px = (v) => (v.x * 0.5 + 0.5) * cssW, py = (v) => (-v.y * 0.5 + 0.5) * cssH;
  const mx = px(_wl.a), my = py(_wl.a), body = Math.min(cssW * 0.2, Math.abs(px(_wl.b) - mx)), face = px(_wl.c) >= mx ? 1 : -1;      // face: カメラが機体の前に回ると、左右が入れ替わる
  const layout = getHudPart('wname'), S = layout.s, rows = { '-1': [], 1: [] }, seen = new Set();
  for (const w of getMountedWeapons()) {
    const id = w.side + w.key;      // 同じ武器が左右に付くことがある（AR）
    seen.add(id);
    const first = !L.items[id], it = L.items[id] || (L.items[id] = { k: 0, hot: 1, changed: 0, rel: null, active: w.active });
    if (w.active && !it.active && !first) it.changed = WEAPON_LABEL_CHANGED;
    if (first && L.equipped && w.active) it.changed = WEAPON_LABEL_CHANGED;
    it.active = w.active;
    it.changed = Math.max(0, it.changed - dt);
    const to = !hidden && (w.active || all) ? 1 : 0, hot = all || it.changed > 0 ? 1 : 0, step = dt / WEAPON_LABEL_FADE;
    it.k += THREE.MathUtils.clamp(to - it.k, -step, step);
    it.hot += THREE.MathUtils.clamp(hot - it.hot, -step, step);
    if (it.k <= 0) { it.rel = null; continue; }
    const p = w.at.project(camera);
    if (p.z >= 1) continue;
    const dir = w.side * face;
    rows[dir].push({ it, key: w.key, dir, ax: px(p), ay: py(p) });
  }
  for (const key of Object.keys(L.items)) if (!seen.has(key)) delete L.items[key];      // 腕から外した武器
  L.equipped = 'on';
  if (all || Object.values(L.items).some((it) => !it.active && it.k > 0)) ctx = openWeaponLabelTop();      // 消えていく途中も手前のまま
  // 並べ方（全部を出しているあいだは、名前どうしだけを避けて、武器の近くから上へ）: 照準の円がある側は、円の下から下へ。無い側は、武器の近くから上へ。どちらも自機ゲージを避ける
  const G = mechGaugeView, H = WEAPON_LABEL_H * S, cx = layoutState.currentReticleFracX * cssW, cy = cssH * 0.5, R0 = RETICLE_RING_RADIUS_PX + 10;
  for (const dir of [-1, 1]) {
    const x = mx + dir * (body + WEAPON_LABEL_OUT + layout.x), R = rows[dir];
    for (const r of R) measureWeaponLabel(ctx, r, x, S, cssW);
    const hits = (r, ox, or) => r.x0 < ox + or && r.x0 + r.w > ox - or;
    const down = !all && R.some((r) => hits(r, cx, R0)) && layout.y === 0;
    R.sort((a, b) => (down ? a.ay - b.ay : b.ay - a.ay));
    let lim = down ? cy + R0 + 12 * S : cssH - H;
    for (const r of R) {
      let y = r.ay - WEAPON_LABEL_RISE + layout.y;
      const gauge = !all && G.r > 0 && hits(r, G.cx, G.r + 4);
      if (down) {
        y = Math.max(y, lim);
        if (gauge && y + H > G.cy - G.r && y - 12 * S < G.cy + G.r + 14) y = G.cy + G.r + 14 + 12 * S;      // 14: ゲージの下の文字
      } else {
        y = Math.min(y, lim);
        if (gauge && y + H > G.cy - G.r && y - 12 * S < G.cy + G.r + 14) y = G.cy - G.r - H;
      }
      r.it.rel = r.it.rel === null || editing ? y - my : r.it.rel + (y - my - r.it.rel) * (1 - Math.exp(-WEAPON_LABEL_FOLLOW * dt));
      r.y = L.slide > 0 && !all ? my + r.it.rel : down ? Math.max(my + r.it.rel, lim) : Math.min(my + r.it.rel, lim);
      lim = r.y + (down ? 1 : -1) * (H + 14 * S);
      drawWeaponLabel(ctx, r, S, hudChangeAlpha(r.it.hot, layout.a) * r.it.k);
    }
  }
}

// 名前は「型番 名前」の空白で2行に分ける
const weaponLabelFonts = (S) => [`700 ${8.5 * S}px -apple-system, sans-serif`, `900 ${10.5 * S}px -apple-system, sans-serif`, `800 ${9 * S}px -apple-system, sans-serif`];
function measureWeaponLabel(ctx, r, x, S, cssW) {
  const n = WEAPONS[r.key].name, i = n.indexOf(' '), F = weaponLabelFonts(S);
  r.text = [tx(`wcat.${r.key.toLowerCase()}`), i > 0 ? n.slice(0, i) : n, i > 0 ? n.slice(i + 1) : ''];
  r.w = Math.max(...r.text.map((t, k) => { ctx.font = F[k]; return ctx.measureText(t).width; }));
  r.x = r.dir > 0 ? Math.min(x, cssW - WEAPON_LABEL_EDGE - r.w) : Math.max(x, WEAPON_LABEL_EDGE + r.w);      // 画面からはみ出す分だけ、機体の側へ寄せる
  r.x0 = r.dir > 0 ? r.x : r.x - r.w;
}
// y は線の高さ。上にカテゴリ、下に型番と名前
function drawWeaponLabel(ctx, r, S, alpha) {
  const { dir, ax, ay, x, y } = r, F = weaponLabelFonts(S);
  ctx.save();
  ctx.globalAlpha = hudAlpha(alpha);
  // コネクター: 武器 → 斜め → 水平に名前の手前まで。横の余裕が無いときは、斜めを立てる
  const end = x - dir * 3, bend = end - dir * WEAPON_LABEL_LEG, bx = dir * (bend - ax) > Math.abs(y - ay) ? ax + dir * Math.abs(y - ay) : bend;
  const path = () => { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, y); ctx.lineTo(end, y); };
  ctx.strokeStyle = bmRgba('slate-950', 0.85); ctx.lineWidth = 3; path(); ctx.stroke();
  ctx.strokeStyle = bmCss('sky-200'); ctx.lineWidth = 1; path(); ctx.stroke();
  ctx.fillStyle = bmCss('sky-200'); ctx.beginPath(); ctx.arc(ax, ay, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = dir > 0 ? 'left' : 'right';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = bmRgba('slate-950', 0.85); ctx.lineWidth = 2.5;
  [-2, 9, 19].forEach((dy, i) => {
    ctx.font = F[i];
    ctx.strokeText(r.text[i], x, y + dy * S);
    ctx.fillStyle = bmCss(i ? 'white' : 'slate-300');
    ctx.fillText(r.text[i], x, y + dy * S);
  });
  ctx.restore();
  weaponLabels.boxes.push({ key: r.key, dir, text: r.text, alpha: hudAlpha(alpha), x: r.x0, y: y - 11 * S, w: r.w, h: 33 * S, ax, ay });
}
// HUDエディタの枠（16d-hud-editor.js）。x は外向き
function getWeaponLabelBoxes() { return weaponLabels.boxes.map((b) => ({ key: 'wname', sx: b.dir, sy: 1, x: b.x, y: b.y, w: b.w, h: b.h })); }
