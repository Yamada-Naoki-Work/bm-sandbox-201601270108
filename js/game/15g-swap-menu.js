// ============================================================================
// 15g-swap-menu.js
// 武器換装メニューの見た目（SWAP を押しているあいだ）。選び方（指の向き）は 04-weapon-radial.js
//  - 機体を画面の中央へ少し寄せ、まわりに持っている全部の武器の名前を、武器から引いた鍵形の線で並べる（線と文字の作りは 15e-weapon-labels.js と同じ）
//  - ふだん出ている武器の名前は、いまの場所からメニューの場所へ滑る。ほかの武器の名前は、武器から出てくる。離すと同じ道を戻る
//  - 寄せるのは描画のあいだだけ（投影に2Dの拡大とずれを掛ける）。照準・射撃・同期には影響しない
//  - 撃破中など機体が映っていないときは、線の無い名前だけを画面の中央のまわりに並べる
// 主な定義: swapView, isSwapMenuShown, applySwapFocusBeforeRender, restoreSwapFocusAfterRender, drawSwapMenu
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const SWAP_TIME = 0.18;              // 開く・閉じる時間（秒）
const SWAP_ZOOM = 1.25;              // 機体の拡大
const SWAP_CENTER_Y = 0.5;           // 機体の中心を置く高さ（画面の上から。縦画面）
const SWAP_CENTER_Y_LAND = 0.42;     // 横画面。下の通話の文字と重ならないように上げる
const SWAP_LABEL_S = 1.2;            // 名前の大きさ
const SWAP_LABEL_PICK = 1.12;        // 選んでいる武器の名前を、さらに大きくする割合
const SWAP_ALPHA_USED = 0.45;        // 使っている武器（選べない）の濃さ
const SWAP_LABEL_X = 0.62;           // 中心から名前までの距離（円の半径に対する割合。画面の端に当たれば内側へ寄る）

// k: 開いている度合い（0〜1、時間）、e: なめらかにした値、cx, cy: 並べる中心（px）、on: 機体が映っている、boxes: 描いた名前
const swapView = { k: 0, e: 0, focus: false, cx: 0, cy: 0, on: false, picks: {}, boxes: [], rules: [], specs: {} };
const _swM = new THREE.Matrix4(), _swV = new THREE.Vector3();

function isSwapMenuShown() { return swapView.k > 0; }

function applySwapFocusBeforeRender(frameDt) {
  const S = swapView, { w, h } = getViewportSize(), playing = gameModeState.screen === 'PLAYING';
  S.k = playing ? THREE.MathUtils.clamp(S.k + (radialState.menuOpen ? 1 : -1) * frameDt / SWAP_TIME, 0, 1) : 0;
  S.e = S.k * S.k * (3 - 2 * S.k);
  const fy = w > h ? SWAP_CENTER_Y_LAND : SWAP_CENTER_Y;
  S.cx = w * 0.5; S.cy = h * fy;
  S.on = S.focus = false;
  if (S.k <= 0) { S.picks = {}; return; }
  if (mech.isDestroyed || isRespawnScreenShown()) return;
  camera.updateMatrixWorld();
  _swV.set(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z).project(camera);
  if (_swV.z >= 1 || Math.abs(_swV.x) > 1.1 || Math.abs(_swV.y) > 1.1) return;
  const s = 1 + (SWAP_ZOOM - 1) * S.e, ty = 1 - 2 * fy;
  const x = _swV.x * (1 - S.e) - _swV.x * s, y = _swV.y + (ty - _swV.y) * S.e - _swV.y * s;
  camera.projectionMatrix.premultiply(_swM.set(s, 0, 0, x, 0, s, 0, y, 0, 0, 1, 0, 0, 0, 0, 1));
  S.on = S.focus = true;
}
function restoreSwapFocusAfterRender() {
  if (!swapView.focus) return;
  swapView.focus = false;
  camera.updateProjectionMatrix();
}

// その枠の武器が付いている場所（世界）。使っていなくて見えていない武器も、付く場所から線を引く
function getSwapAnchor(spec, slot, out) {
  const B = playerRig.frame, s = spec.arm === 'LEFT' ? 'l' : 'r', side = spec.arm === 'LEFT' ? -1 : 1;
  if (!B) return null;
  const g = B.guns && (B.guns[s][`${spec.weapon}@${slot}`] || B.guns[s][spec.weapon]);
  if (g) {
    const geo = g.mesh.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    return g.mesh.localToWorld(geo.boundingBox.getCenter(out));
  }
  const W = Object.values(B.back || {}).find((q) => q.key === spec.weapon && Math.sign(q.meta.pivot[0]) === side);
  return W ? W.gimbal.localToWorld(out.set(0, 0.3, 0)) : null;
}

function drawSwapMenu(cssW, cssH) {
  const S = swapView;
  S.boxes.length = S.rules.length = 0;
  if (S.k <= 0) return;
  const ctx = openWeaponLabelTop(), e = S.e, radius = getRadialRadius(), specs = getRadialSpecs(), pick = radialState.highlightedSlot, rows = [];
  for (const hour of Object.keys(specs)) {
    const spec = specs[hour], used = isRadialSpecEquipped(spec), picked = Number(hour) === Number(pick) && pick !== null, dir = spec.arm === 'LEFT' ? -1 : 1;
    const slot = spec.slot || WEAPONS[spec.weapon].mount, home = weaponLabels.home[`${dir}${spec.weapon}${slot}`];
    const p = S.picks[hour] = (S.picks[hour] || 0) + ((picked ? 1 : 0) - (S.picks[hour] || 0)) * 0.4;      // 選んだ瞬間の動き
    const rad = (spec.angleDeg * Math.PI) / 180, r = { key: spec.weapon, dir, slot, back: slot === 'shoulder', used, picked, p, tag: used ? `・${tx('swap.used')}` : '' };
    const size = SWAP_LABEL_S * (1 + (SWAP_LABEL_PICK - 1) * p);
    measureWeaponLabel(ctx, r, S.cx + Math.sin(rad) * radius * SWAP_LABEL_X, size, cssW);
    r.y = S.cy - Math.cos(rad) * radius;
    r.ax = r.x - dir * 22; r.ay = r.y;      // 機体が映っていないときは、名前の手前の短い線だけ
    const at = S.on ? getSwapAnchor(spec, slot, _swV) : null;
    if (at) {
      at.project(camera);
      if (at.z < 1) { r.ax = (at.x * 0.5 + 0.5) * cssW; r.ay = (-at.y * 0.5 + 0.5) * cssH; }
    }
    // 始まり: ふだん出ている名前はその場所、ほかは武器のそば
    const from = home && home.dir === dir ? home : { x: r.ax + (r.x - r.ax) * 0.5, y: r.ay + (r.y - r.ay) * 0.5, S: size, alpha: 0 };
    const to = used ? SWAP_ALPHA_USED : picked || pick === null ? HUD_ALPHA_MAX : 0.6;
    r.x = from.x + (r.x - from.x) * e; r.y = from.y + (r.y - from.y) * e;
    r.S = from.S + (size - from.S) * e; r.alpha = from.alpha + (to - from.alpha) * (home ? e : e * e);
    r.x0 = dir > 0 ? r.x : r.x - r.w;
    rows.push(r);
  }
  // 腕の武器と背中の武器のあいだに、ごく細い罫線（15e の drawWeaponRule）
  for (const dir of [-1, 1]) {
    const R = rows.filter((r) => r.dir === dir).sort((a, b) => a.y - b.y), i = R.findIndex((r, n) => isWeaponRuleAt(R, n));
    if (i > 0) drawWeaponRule(ctx, R, R[i - 1].y + WEAPON_LABEL_H * R[i - 1].S, R[i].y - 11 * R[i].S, HUD_ALPHA_MAX * e * e, e, S.rules);
  }
  // 選んでいる武器はいちばん手前
  for (const r of rows.sort((a, b) => a.p - b.p)) {
    drawWeaponLabel(ctx, r, r.S, r.alpha, S.boxes, r.picked ? { line: 'sky-400', w: 2, glow: true } : {});
    if (r.picked) {      // 武器の側に輪
      ctx.save();
      ctx.globalAlpha = hudAlpha(r.alpha);
      ctx.strokeStyle = bmCss('sky-400'); ctx.lineWidth = 1.5;
      applyHudGlow(ctx, 'sky-400');
      ctx.beginPath(); ctx.arc(r.ax, r.ay, 10, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }
  drawSwapCursor(ctx, e, pick !== null);
}

// 指の向き: 中心から伸びる細い線と輪
function drawSwapCursor(ctx, e, picked) {
  const S = swapView, x = S.cx + radialState.offsetX, y = S.cy + radialState.offsetY;
  if (!radialState.menuOpen) return;
  ctx.save();
  ctx.globalAlpha = hudAlpha(HUD_ALPHA_MAX * e);
  const color = bmCss(picked ? 'sky-400' : 'sky-200');
  for (const [style, lw] of [[bmRgba('slate-950', 0.85), 3.5], [color, 1.5]]) {
    ctx.strokeStyle = style; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
