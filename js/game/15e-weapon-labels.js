// ============================================================================
// 15e-weapon-labels.js
// 自機の武器のモデルから、鍵形のコネクターで武器名とカテゴリ名を引き出す（2Dオーバーレイ。描画ごと）
//  - ふだんは、いま使っている左右の武器だけ。濃さはHUDエディタの「武器の名前」（wname）、持ち替えた直後は WEAPON_LABEL_CHANGED 秒だけ上限の濃さ
//  - 出撃・再出撃のときは、使っていない武器（腕に付けたまま・背中に畳んでいる）も含めて、機体に付いている全部を WEAPON_LABEL_DEPLOY 秒だけ上限の濃さで出す
//  - 武器の側（左・右）の外へ出す。ふだんの2つは機体の上下の中央の近くで、画面の外側の武器は中心線より少し上、内側（照準の側）の武器は少し下。ほかの HUD と重なってもよい（避けない）
//    全部を出しているあいだは、縦に重ならないよう並べてから、スロットごとに決めた分（07b の wall_*）だけずらす
//  - 腕の武器と背中（肩）の武器のあいだには、ごく細い罫線を引く（自機・相手・武器換装メニュー）。背中の武器はいつも腕の武器より上にまとめる
//  - 自機の、いま使っている左右の武器の名前の直下に、リロードの棒グラフ（drawWeaponLoad）。リロードの表示はここだけ（リロード中は赤で満ちていき、撃てるようになると緑）
//  - 全部を出しているあいだは、ほかの HUD を避けず、専用のキャンバス #weaponLabelTop で全部の HUD の手前に描く
//  - HUDエディタでは、選んだスロットの武器を1つだけ・全部・使っている武器だけ、の見本を出す（hudEditor.weapon）。相手の分も、照準の位置に相手がいるつもりの見本を出す
//    相手の分の位置・大きさ・濃さは「敵の武器の名前」（foe_wname）
//  - 名前は docs/weapons.md の name、カテゴリは docs/texts.md の wcat.*。線の作りは敵メサイア名称情報（15-overlay2d.js）とそろえる
//  - 相手のメサイアの分（weaponLabelsFoe）: ロックオンした瞬間から WEAPON_LABEL_LOCK 秒は、いま使っている左右の武器だけ。撃破者カメラで映しているあいだは、付いている全部を出す
// 主な定義: weaponLabels, showAllWeaponLabels, drawWeaponLabels, getWeaponLabelBoxes, weaponLabelsFoe, showFoeWeaponLabels
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const WEAPON_LABEL_DEPLOY = 2;               // 出撃・再出撃で全部を出す時間（秒）
const WEAPON_LABEL_LOCK = 2;                 // ロックオンした相手の、使っている武器を出す時間（秒）
const WEAPON_LABEL_CHANGED = 1.2;            // 持ち替えた武器を濃く出す時間（秒）
const WEAPON_LABEL_FADE = 0.2;               // 出る・消える・濃さが変わる時間（秒）
const WEAPON_LABEL_OUT = 34;                 // 機体の横幅の端から、名前までの距離（px）
const WEAPON_LABEL_RISE = 18;                // 武器から名前の線までの高さ（px）
const WEAPON_LABEL_H = 22;                   // 線から下の、名前の高さ（px）
const WEAPON_LABEL_SPLIT = 20;               // ふだんの2つを、機体の中心線から上下にずらす量（名前の真ん中まで、px）
const WEAPON_LABEL_RULE = 0.75;              // 腕と背中を分ける罫線の太さ（px）
const WEAPON_LABEL_RULE_GAP = 9;             // 罫線の所で、名前どうしの間に足す隙間（px）
const WEAPON_LABEL_BAR = 3;                  // リロードの棒の太さ（px）
const WEAPON_LABEL_BAR_Y = 24.5;             // 名前の線から、棒の上端まで（px）
const WEAPON_LABEL_BAR_GAP = 6;              // 全部を並べるとき、棒のある名前の下に足す隙間（px）
const WEAPON_LABEL_LEG = 8;                  // 名前の手前の、水平な線の長さ（px）
const WEAPON_LABEL_EDGE = 6;                 // 画面の端との間（px）
const WEAPON_LABEL_FOE_INFO = 10;            // 相手の名前とエンブレムがある側で、列の上端を機体の中心からどれだけ上までにするか（px）
const WEAPON_LABEL_KILL_OUT = 14;            // 撃破者カメラで、武器の中心からさらに外へ離す距離（px）
const WEAPON_LABEL_FOLLOW = 12;              // 武器の揺れに、名前の高さが付いていく速さ（1/秒）

// all: 全部を出す残り秒数。items: 側（-1・1）＋武器のキーごとの { k 出ている度合い, hot 濃さ, changed 残り秒数, rel 機体から見た高さ }
const weaponLabels = { all: 0, dead: false, time: 0, items: {}, boxes: [], rules: [], ruleOf: {}, bars: [], load: { LEFT: null, RIGHT: null }, home: {}, equipped: '' };
// 相手の分。unit: 出している相手、all: 残り秒数、kill: 撃破者カメラで映している
const weaponLabelsFoe = { unit: null, all: 0, kill: false, items: {}, boxes: [], rules: [] };
const weaponLabelTop = document.getElementById('weaponLabelTop'), ctxLabelTop = weaponLabelTop.getContext('2d');
const _wl = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() };

function showAllWeaponLabels(late = 0) { weaponLabels.all = WEAPON_LABEL_DEPLOY + late; }
// ロックオンした瞬間に呼ぶ（13-combat-update.js）。武器の付いたメサイアだけ
function showFoeWeaponLabels(e) {
  const F = weaponLabelsFoe;
  if (!e || !e.mech || !e.rig || !e.rig.frame) return;
  if (F.unit !== e) F.items = {};
  F.unit = e; F.all = WEAPON_LABEL_LOCK;
}

// 機体に見えている武器の一覧 [{ key, side: 左 -1・右 1, active, at: 線の根元（世界） }]
function getMountedWeapons(B = playerRig.frame, m = mech) {
  const out = [];
  if (!B || !B.guns) return out;
  for (const [s, side] of [['l', -1], ['r', 1]]) {
    const on = getFrameGun(B, s, m);
    for (const g of Object.values(B.guns[s])) {      // 使っていない武器も、腕に付いているもの（05i の isWeaponShown）は入れる
      if (!isWeaponShown(B.guns[s], g, m, s)) continue;
      const geo = g.mesh.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      out.push({ key: g.key, slot: g.mount, side, active: g === on, at: g.mesh.localToWorld(geo.boundingBox.getCenter(new THREE.Vector3())) });
    }
  }
  for (const W of Object.values(B.back || {})) {
    if (!isBackCarried(W, m)) continue;
    const active = getBackWeapon(B, 'l', m) === W || getBackWeapon(B, 'r', m) === W;
    out.push({ key: W.key, slot: 'shoulder', side: Math.sign(W.meta.pivot[0]), active, at: W.gimbal.localToWorld(new THREE.Vector3(0, 0.3, 0)) });
  }
  return out;
}

// 全部を出しているあいだだけ、いちばん手前のキャンバスを出す（1回の描画で最初に呼んだときだけ消す）
// 重ね順を変えているときは、その部品の並びの位置に描く（自機の分は、「武器の名前」の順番を変えたときだけ）
function openWeaponLabelTop(key) {
  if (hudLayers.on && (key === 'foe_wname' || isHudZMoved('wname'))) return hudLayerCtx(key, ctxLabelTop);
  if (!weaponLabelTop.hidden) return ctxLabelTop;
  const W = overlay2d.width, H = overlay2d.height, dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (weaponLabelTop.width !== W || weaponLabelTop.height !== H) { weaponLabelTop.width = W; weaponLabelTop.height = H; }
  ctxLabelTop.setTransform(1, 0, 0, 1, 0, 0);
  ctxLabelTop.clearRect(0, 0, W, H);
  ctxLabelTop.setTransform(dpr, 0, 0, dpr, 0, 0);
  weaponLabelTop.hidden = false;
  return ctxLabelTop;
}

// 機体の画面上の位置と横幅の半分。face: カメラが機体の前に回ると左右が入れ替わる。カメラの後ろなら null
function getWeaponLabelBody(m, cssW, cssH) {
  _wl.a.set(m.pos.x, m.pos.y + MESSIAH_CORE_Y, m.pos.z);
  _wl.b.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(MECH_GAUGE_BODY_M).add(_wl.a);
  _wl.c.set(Math.cos(m.yaw), 0, -Math.sin(m.yaw)).add(_wl.a);
  for (const v of [_wl.a, _wl.b, _wl.c]) v.project(camera);
  if (_wl.a.z >= 1) return null;
  const px = (v) => (v.x * 0.5 + 0.5) * cssW, mx = px(_wl.a);
  return { mx, my: (-_wl.a.y * 0.5 + 0.5) * cssH, body: Math.min(cssW * 0.2, Math.abs(px(_wl.b) - mx)), face: px(_wl.c) >= mx ? 1 : -1 };
}

function drawWeaponLabels(ctx, cssW, cssH) {
  const dt = Math.min(0.05, Math.max(0, (performance.now() - weaponLabels.time) / 1000));
  weaponLabelTop.hidden = true;
  camera.updateMatrixWorld();
  drawOwnWeaponLabels(ctx, cssW, cssH);
  drawSwapMenu(cssW, cssH);      // 武器換装メニュー（15g-swap-menu.js）
  drawFoeWeaponLabels(cssW, cssH, dt);
}

// 相手のメサイアの武器（ロックオン: 使っているものだけ、撃破者カメラ: 全部）。機体の左右に、武器の高さを中心にして縦に並べる
function drawFoeWeaponLabels(cssW, cssH, dt) {
  const F = weaponLabelsFoe, kill = isRespawnScreenShown() && respawnView.killer && respawnView.killer.mech ? respawnView.killer : null;
  F.boxes.length = F.rules.length = 0;
  if (kill ? !F.kill || F.unit !== kill : F.kill) { F.items = {}; F.unit = kill; F.all = 0; }      // カメラが切り替わる所では、すぐに入れ替える
  F.kill = Boolean(kill);
  F.all = Math.max(0, F.all - dt);
  const e = F.unit;
  const sample = isHudEditSample('foe_wname');
  if (!sample && (!e || !e.alive || !e.rig || !e.rig.frame || gameModeState.screen !== 'PLAYING' || hudEditor.open || (mech.isDestroyed && !kill))) { F.unit = null; F.all = 0; F.items = {}; return; }
  const on = sample || (!radialState.menuOpen && (kill || F.all > 0)), step = sample ? 1 : dt / WEAPON_LABEL_FADE, V = sample ? getHudEditFoeBody(cssW, cssH) : getWeaponLabelBody(e.mech, cssW, cssH);
  if (!V || V.mx < 0 || V.mx > cssW || V.my < 0 || V.my > cssH) return;
  const { mx, my, body, face } = V, layout = getHudPart('foe_wname'), S = layout.s, H = WEAPON_LABEL_H * S, rows = { '-1': [], 1: [] };
  let shown = false;
  for (const w of sample ? getMountedWeapons().filter(isHudEditWeaponShown) : getMountedWeapons(e.rig.frame, e.mech)) {
    const id = w.side + w.key + w.slot, it = F.items[id] || (F.items[id] = { k: 0, rel: null, ord: null });
    it.k += THREE.MathUtils.clamp((on && (sample || kill || w.active) ? 1 : 0) - it.k, -step, step);
    if (it.k <= 0) continue;
    shown = true;
    const dir = w.side * face, r = { it, key: w.key, dir, back: w.slot === 'shoulder' };
    if (sample) {      // 見本: 取り付け位置（腕の上面・下面・肩）ごとに、相手のまわりの決まった場所
      const at = { upper: [18, -3], lower: [20, 8] }[w.slot] || [9, -18];
      r.ax = mx + dir * at[0]; r.ay = my + at[1];
    } else {
      const p = w.at.project(camera);
      if (p.z >= 1) continue;
      r.ax = (p.x * 0.5 + 0.5) * cssW; r.ay = (-p.y * 0.5 + 0.5) * cssH;
    }
    if (it.ord === null) it.ord = r.ay;      // 動き回っても、並びの順は出たときのまま
    rows[r.dir].push(r);
  }
  if (!shown) { if (!on && F.all <= 0) F.unit = null; return; }
  const ctx = openWeaponLabelTop('foe_wname'), locked = sample || (!kill && lockSystem.lockedTarget === e);
  // 撃破者カメラ: 再出撃までの数字と行動の通知には重ねない
  const keep = kill ? [respawnViewEl.querySelector('.respawn-engage'), document.getElementById('actionToast')].filter(Boolean).map((el) => el.getBoundingClientRect()).filter((q) => q.height > 0) : [];
  const panel = kill && cssW > cssH ? killerInfoEl.getBoundingClientRect() : null;      // 横画面では、右の KILLED BY の手前まで
  for (const dir of [-1, 1]) {
    const R = rows[dir];
    if (!R.length) continue;
    const out = Math.max(body, ...R.map((r) => dir * (r.ax - mx) + (kill ? WEAPON_LABEL_KILL_OUT : 0)));      // 大きく映るときは、いちばん外の武器よりさらに外へ
    R.sort((a, b) => a.back - b.back || b.it.ord - a.it.ord);
    let lim = Infinity, off = 0;
    for (const [i, r] of R.entries()) {
      if (isWeaponRuleAt(R, i)) lim -= WEAPON_LABEL_RULE_GAP * S;
      measureWeaponLabel(ctx, r, mx + dir * (out + WEAPON_LABEL_OUT + layout.x), S, cssW);
      if (dir > 0 && panel && panel.width > 0) { r.x = Math.min(r.x, panel.left - 8 - r.w); r.x0 = r.x; }
      const y = r.ay - WEAPON_LABEL_RISE;
      r.y = Math.min(y, lim); off += (y - r.y) / R.length;
      lim = r.y - H - 14 * S;
    }
    // 列をまとめて下げる: 武器の高さを中心に。名前とエンブレム（敵メサイア名称情報）の側は、その下から
    const top = R[R.length - 1].y - 12 * S, bottom = R[0].y + H, info = locked && dir === (mx > cssW - 150 ? -1 : 1);
    if (info) off = Math.max(off, my - WEAPON_LABEL_FOE_INFO - top);
    off += layout.y;
    for (const q of keep) if (R.some((r) => r.x0 < q.right && r.x0 + r.w > q.left) && top + off < q.bottom + 6 && bottom + off > q.top) off = q.bottom + 6 - top;
    off = Math.max(WEAPON_LABEL_EDGE - top, Math.min(off, cssH - WEAPON_LABEL_EDGE - bottom));
    for (const [i, r] of R.entries()) {
      const rel = r.y + off - my;
      r.it.rel = r.it.rel === null || sample ? rel : r.it.rel + (rel - r.it.rel) * (1 - Math.exp(-WEAPON_LABEL_FOLLOW * dt));
      r.y = my + r.it.rel;
      drawWeaponLabel(ctx, r, S, layout.a * r.it.k, F.boxes);
      if (isWeaponRuleAt(R, i)) drawWeaponRule(ctx, R, r.y + H, R[i - 1].y - 11 * S, layout.a * Math.min(r.it.k, R[i - 1].it.k), 1, F.rules);
    }
  }
}

function drawOwnWeaponLabels(ctx, cssW, cssH) {
  const L = weaponLabels, now = performance.now(), dt = Math.min(0.05, Math.max(0, (now - L.time) / 1000)), editing = hudEditor.open;
  L.time = now;
  L.boxes.length = L.rules.length = L.bars.length = 0;
  L.home = {};
  if (L.dead && !mech.isDestroyed) showAllWeaponLabels(HUD_BOOT.names[0]);      // 再出撃した（線が伸び始めるまで待つ分だけ長く。15h-hud-boot.js）
  L.dead = mech.isDestroyed;
  if (L.dead || !(gameModeState.screen === 'PLAYING' || editing)) { L.items = {}; L.ruleOf = {}; L.equipped = ''; return; }
  const all = editing ? isHudEditAllWeapons() : L.all > 0 && !(weaponLabelsFoe.all > 0);      // 相手の武器を出しているあいだは、使っている2つだけ
  if (!editing) L.all = Math.max(0, L.all - dt);
  const hidden = editing && isHudEditSample('foe_wname');      // HUDエディタで相手の武器の見本を出すときだけ隠す。試合中は、相手の武器を出しているあいだも自機の名前とリロードの棒を出したまま
  const V = getWeaponLabelBody(mech, cssW, cssH);
  if (!V) return;
  const { mx, my, body, face } = V, px = (v) => (v.x * 0.5 + 0.5) * cssW, py = (v) => (-v.y * 0.5 + 0.5) * cssH;
  const layout = getHudPart('wname'), S = layout.s, rows = { '-1': [], 1: [] }, seen = new Set();
  for (const w of getMountedWeapons()) {
    const id = w.side + w.key;      // 同じ武器が左右に付くことがある（AR）
    seen.add(id);
    const first = !L.items[id], it = L.items[id] || (L.items[id] = { k: 0, hot: 1, changed: 0, rel: null, active: w.active, load: 0 });
    if (w.active && !it.active && !first) it.changed = WEAPON_LABEL_CHANGED;
    if (first && L.equipped && w.active) it.changed = WEAPON_LABEL_CHANGED;
    it.active = w.active;
    it.changed = Math.max(0, it.changed - dt);
    const to = !hidden && (editing ? isHudEditWeaponShown(w) : w.active || all) ? 1 : 0, hot = all || (it.changed > 0 && !editing) ? 1 : 0, step = editing ? 1 : dt / WEAPON_LABEL_FADE;
    it.k += THREE.MathUtils.clamp(to - it.k, -step, step);
    it.hot += THREE.MathUtils.clamp(hot - it.hot, -step, step);
    if (it.k <= 0) { it.rel = null; continue; }
    const p = w.at.project(camera);
    if (p.z >= 1) continue;
    const dir = w.side * face;
    rows[dir].push({ it, at: getHudPart(getHudSlotKey(w.side < 0 ? 'LEFT' : 'RIGHT', w.slot, Boolean(all))), slot: { arm: w.side < 0 ? 'LEFT' : 'RIGHT', slot: w.slot }, arm: w.active ? (w.side < 0 ? 'LEFT' : 'RIGHT') : null, on: to > 0, id: `${w.side}${w.key}${w.slot}`, key: w.key, dir, back: w.slot === 'shoulder', ax: px(p), ay: py(p) });
  }
  for (const key of Object.keys(L.items)) if (!seen.has(key)) delete L.items[key];      // 腕から外した武器
  L.equipped = 'on';
  ctx = hudLayerCtx('wname', ctx);
  if (all || Object.values(L.items).some((it) => !it.active && it.k > 0)) ctx = openWeaponLabelTop('wname');      // 消えていく途中も手前のまま
  // 並べ方: ふだんの2つは、機体の中心線（my）の近く（外側は上、内側は下）。全部を出しているあいだは、名前どうしだけを避けて、武器の近くから上へ
  const H = WEAPON_LABEL_H * S, top = 12 * S;
  const outer = mx <= cssW / 2 ? -1 : 1;      // 画面の外側にあたる向き
  for (const dir of [-1, 1]) {
    const x = body + WEAPON_LABEL_OUT + layout.x, R = rows[dir];
    for (const r of R) {      // it.ox, it.oy: スロットごとの位置のずれ（07b-hud-layout.js）。全部とふだんが切り替わるときは滑らかに。消えていく名前は、その場のまま
      const it = r.it, k = it.ox === undefined || it.rel === null || editing ? 1 : r.on ? 1 - Math.exp(-WEAPON_LABEL_FOLLOW * dt) : 0;
      it.ox = (it.ox || 0) + (r.at.x - (it.ox || 0)) * k; it.oy = (it.oy || 0) + (r.at.y - (it.oy || 0)) * k;
      measureWeaponLabel(ctx, r, mx + dir * (x + it.ox), S, cssW);
    }
    R.sort((a, b) => a.back - b.back || b.ay - a.ay);
    let lim = cssH - H;
    for (const [i, r] of R.entries()) {
      let y;
      if (all && isWeaponRuleAt(R, i)) lim -= WEAPON_LABEL_RULE_GAP * S;
      if (all && r.arm) lim -= WEAPON_LABEL_BAR_GAP * S;
      if (all) y = Math.min(r.ay - WEAPON_LABEL_RISE + layout.y, lim);
      else if (!r.on && r.it.rel !== null) y = my + r.it.rel;      // 消えていく名前は、その場のまま
      else y = my + (dir === outer ? -1 : 1) * WEAPON_LABEL_SPLIT * S - (H - top) / 2 + layout.y;
      r.it.rel = r.it.rel === null || editing ? y - my : r.it.rel + (y - my - r.it.rel) * (1 - Math.exp(-WEAPON_LABEL_FOLLOW * dt));
      const auto = all ? Math.min(my + r.it.rel, lim) : my + r.it.rel;      // 自動の並び。ずらした分は、ほかの名前の並びに響かない
      lim = auto - (H + 14 * S);
      r.y = auto + r.it.oy;
      if (all && r.it.oy) r.y = Math.max(top + WEAPON_LABEL_EDGE, Math.min(cssH - H - WEAPON_LABEL_EDGE, r.y));
      const alpha = hudChangeAlpha(r.it.hot, layout.a) * r.it.k;
      if (isSwapMenuShown()) L.home[r.id] = { x: r.x, y: r.y, S, alpha, dir };      // 武器換装メニュー（15g）が、ここから滑らせて描く
      else {
        drawWeaponLabel(ctx, r, S, alpha, L.boxes, { grow: getHudBootGrow(i) });
        if (r.arm) drawWeaponLoad(ctx, r, S, alpha, editing ? null : L.load[r.arm], getHudBootGrow(i), dt);
      }
    }
    // 腕と背中を分ける罫線。全部を出し終わるときは、名前が動いても、その場のまま消える
    const Q = L.ruleOf[dir] || (L.ruleOf[dir] = { k: 0, y: 0 }), at = all && canDrawWeaponRule(R, H, S) ? R.findIndex((r, i) => isWeaponRuleAt(R, i)) : -1, step = editing ? 1 : dt / WEAPON_LABEL_FADE;
    if (at > 0) Q.y = (R[at].y + H + R[at - 1].y - 11 * S) / 2 - my;
    Q.k = at > 0 ? Math.min(R[at].it.k, R[at - 1].it.k) : Math.max(0, Q.k - step);
    if (Q.k > 0 && R.length && !isSwapMenuShown()) drawWeaponRule(ctx, R, my + Q.y, my + Q.y, HUD_ALPHA_MAX * Q.k, at > 0 ? getHudBootGrow(at) : 1, L.rules);
  }
}

// 名前の直下の、リロードの棒。機体の側から外へ満ちる。リロード中（撃っている途中も）は上限の濃さ、撃てるあいだは名前と同じ濃さ
// st: 13-combat-update.js の updateArmWeapon が返す { ratio, ready }。null なら満タン
function drawWeaponLoad(ctx, r, S, alpha, st, grow, dt) {
  const ratio = st ? THREE.MathUtils.clamp(st.ratio, 0, 1) : 1, ready = !st || st.ready, it = r.it;
  it.load = ready ? Math.max(0, it.load - dt / HUD_CHANGE_FADE) : 1;
  if (grow <= 0.5) return;      // 名前の文字が出始めてから
  const a = Math.max(hudAlpha(alpha), HUD_ALPHA_MAX * it.load * it.k), w = r.w * (grow - 0.5) * 2, h = WEAPON_LABEL_BAR * S, y = r.y + WEAPON_LABEL_BAR_Y * S, fill = w * ratio;
  const color = ready ? 'green-500' : 'red-500', left = (len) => (r.dir > 0 ? r.x : r.x - len);
  ctx.save();
  ctx.globalAlpha = hudAlpha(a);
  ctx.fillStyle = bmRgba('slate-950', 0.85); ctx.fillRect(left(w) - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = bmRgba('slate-300', 0.3); ctx.fillRect(left(w), y, w, h);
  if (it.load > 0) applyHudGlow(ctx, color);
  ctx.fillStyle = bmCss(color); ctx.fillRect(left(fill), y, fill, h);
  ctx.restore();
  weaponLabels.bars.push({ arm: r.arm, key: r.key, ratio, ready, x: left(w), y, w, h, alpha: hudAlpha(a) });
}

// 並び R（隣り合う順）の i 番目と、その前とのあいだが、腕と背中の境目か
function isWeaponRuleAt(R, i) { return i > 0 && R[i].back !== R[i - 1].back; }
// 自分で動かした並びでは、背中の名前が全部、腕の名前より上にあるときだけ罫線を引く（名前に重ねない）
function canDrawWeaponRule(R, H, S) {
  const back = R.filter((r) => r.back), arm = R.filter((r) => !r.back);
  return back.length > 0 && arm.length > 0 && Math.max(...back.map((r) => r.y + H)) < Math.min(...arm.map((r) => r.y - 11 * S));
}
// 腕と背中を分ける、ごく細い罫線。名前の列と同じ幅で、y0 と y1 のまん中に引く。grow: 機体の側から伸びる途中（0〜1）
function drawWeaponRule(ctx, R, y0, y1, alpha, grow, rules) {
  const dir = R[0].dir, a = dir > 0 ? Math.min(...R.map((r) => r.x)) : Math.max(...R.map((r) => r.x)), b = dir > 0 ? Math.max(...R.map((r) => r.x0 + r.w)) : Math.min(...R.map((r) => r.x0));
  const y = (y0 + y1) / 2, end = a + (b - a) * grow;
  if (grow <= 0) return;
  ctx.save();
  ctx.globalAlpha = hudAlpha(alpha);
  for (const [color, lw] of [[bmRgba('slate-950', 0.6), WEAPON_LABEL_RULE + 1.5], [bmCss('sky-200'), WEAPON_LABEL_RULE]]) {
    ctx.strokeStyle = color; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(end, y); ctx.stroke();
  }
  ctx.restore();
  rules.push({ dir, x: Math.min(a, end), w: Math.abs(end - a), y, alpha: hudAlpha(alpha) });
}

// 名前は「型番 名前」の空白で2行に分ける
const weaponLabelFonts = (S) => [`700 ${8.5 * S}px -apple-system, sans-serif`, `900 ${10.5 * S}px -apple-system, sans-serif`, `800 ${9 * S}px -apple-system, sans-serif`];
function measureWeaponLabel(ctx, r, x, S, cssW) {
  const n = WEAPONS[r.key].name, i = n.indexOf(' '), F = weaponLabelFonts(S);
  r.text = [tx(`wcat.${r.key.toLowerCase()}`) + (r.tag || ''), i > 0 ? n.slice(0, i) : n, i > 0 ? n.slice(i + 1) : ''];
  r.w = Math.max(...r.text.map((t, k) => { ctx.font = F[k]; return ctx.measureText(t).width; }));
  r.x = r.dir > 0 ? Math.min(x, cssW - WEAPON_LABEL_EDGE - r.w) : Math.max(x, WEAPON_LABEL_EDGE + r.w);      // 画面からはみ出す分だけ、機体の側へ寄せる
  r.x0 = r.dir > 0 ? r.x : r.x - r.w;
  r.cut = r.dir * (x - r.x);      // 寄せた量（HUDエディタで、内側へ動かしたらすぐ動くように）
}
// y は線の高さ。上にカテゴリ、下に型番と名前
// o: { line 線の色, w 線の太さ, glow 光彩を付ける }（武器換装メニューで選んでいる武器）。r.path があれば、線をその点の並びで引く
function drawWeaponLabel(ctx, r, S, alpha, boxes = weaponLabels.boxes, o = {}) {
  const { dir, ax, ay, x, y } = r, F = weaponLabelFonts(S), line = bmCss(o.line || 'sky-200'), lw = o.w || 1;
  const grow = o.grow === undefined ? 1 : o.grow;      // 1 未満: 線が伸びている途中・文字が1文字ずつ出ている途中
  if (grow <= 0) return;
  ctx.save();
  ctx.globalAlpha = hudAlpha(alpha);
  // コネクター: 武器 → 斜め → 水平に名前の手前まで。横の余裕が無いときは、斜めを立てる
  const end = x - dir * 3, bend = end - dir * WEAPON_LABEL_LEG, bx = dir * (bend - ax) > Math.abs(y - ay) ? ax + dir * Math.abs(y - ay) : bend;
  const pts = r.path ? r.path(end, y) : [[ax, ay], [bx, y], [end, y]];
  const path = () => { ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); };
  if (grow < 1) ctx.setLineDash([pts.reduce((n, q, i) => (i ? n + Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0), 0) * Math.min(1, grow / 0.5), 1e4]);
  ctx.strokeStyle = bmRgba('slate-950', 0.85); ctx.lineWidth = lw + 2; path(); ctx.stroke();
  if (o.glow) applyHudGlow(ctx, o.line);
  ctx.strokeStyle = line; ctx.lineWidth = lw; path(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.setLineDash([]);
  ctx.fillStyle = line; ctx.beginPath(); ctx.arc(ax, ay, 1.6 * lw, 0, Math.PI * 2); ctx.fill();
  ctx.textAlign = dir > 0 ? 'left' : 'right';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = bmRgba('slate-950', 0.85); ctx.lineWidth = 2.5;
  [-2, 9, 19].forEach((dy, i) => {
    ctx.font = F[i];
    const s = grow < 1 ? r.text[i].slice(0, Math.round(r.text[i].length * Math.max(0, (grow - 0.5) / 0.5))) : r.text[i];
    ctx.strokeText(s, x, y + dy * S);
    ctx.fillStyle = bmCss(i ? 'white' : 'slate-300');
    ctx.fillText(s, x, y + dy * S);
  });
  ctx.restore();
  boxes.push({ key: r.key, dir, text: r.text, alpha: hudAlpha(alpha), x: r.x0, y: y - 11 * S, w: r.w, h: 33 * S, ax, ay, cut: r.cut || 0, slot: r.slot });
}
// HUDエディタの枠（16d-hud-editor.js）。x は外向き
function getWeaponLabelBoxes(key = 'wname') { return (key === 'wname' ? weaponLabels : weaponLabelsFoe).boxes.map((b) => ({ key, sx: b.dir, sy: 1, cut: b.cut, slot: b.slot, x: b.x, y: b.y, w: b.w, h: b.h })); }
