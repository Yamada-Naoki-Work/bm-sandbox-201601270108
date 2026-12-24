// ============================================================================
// 05k-mech-paint.js
// 機体カラー（js/14c-mech-paint.js の配色）を、新しい機体（05e）と腕の武器（05i）に塗る
//  - 形は使い回し、色だけを別に持つ。塗る相手は 'self'（自機）と 'peer'（対人VS の相手）の2つで、塗り替えは同じ入れ物の色を書き直す
//  - 標準の配色（null）では何も作らず、もとの形をそのまま使う。設計中のモデルは対象外
//  - 輪郭の光（自機は空色・相手は橙）は敵味方の見分けに使うので、塗っても変わらない
// 主な定義: getPaintedFrameColors, getPaintedWeaponColors, getPaintedGeometry, applyMechPaint
// ※ 全ファイルは1つのスクリプトスコープを共有します（読み込み順は js/90-boot.js の GAME_PARTS）。
// ============================================================================
'use strict';

const scalePaintHex = (hex, k) => (Math.round(((hex >> 16) & 255) * k) << 16) | (Math.round(((hex >> 8) & 255) * k) << 8) | Math.round((hex & 255) * k);

// 材質の番号順の色（05e の FRAME_BODIES の colors と同じ並び）。黒い部品・パイロット・レンズの地の色はそのまま
function getPaintedFrameColors(p, style = 'FRAME') {
  const [main, sub, frame, accent, weapon] = p, c = FRAME_BODIES[style].colors.slice();
  if (c.length > 12) {   // 装甲つきの機体: 0・1 が装甲、3〜5 が内側の骨格、12 が差し色
    c[0] = main; c[1] = sub; c[2] = scalePaintHex(frame, 0.5); c[4] = c[5] = frame; c[12] = accent; c[10] = scalePaintHex(weapon, 0.7);
    return c;
  }
  c[0] = c[3] = main; c[1] = c[4] = sub; c[5] = frame; c[2] = scalePaintHex(frame, 0.75); c[6] = accent; c[10] = scalePaintHex(weapon, 0.7);
  return c;
}
// 05i の DESIGN_WEAPON_COLORS と同じ並び。外板だけを塗る
function getPaintedWeaponColors(p) {
  const c = DESIGN_WEAPON_COLORS.slice();
  c[0] = p[4]; c[1] = scalePaintHex(p[4], 0.74);
  return c;
}

// base と同じ形で、色だけ別の入れ物。base.userData.tone: 頂点ごとの { mat, shade }（作るときに 05e・05i が付ける）
const paintedGeo = new Map();
function getPaintedGeometry(base, key, colors) {
  let g = paintedGeo.get(key);
  const { mat, shade } = base.userData.tone, n = mat.length;
  if (!g) {
    g = new THREE.BufferGeometry();
    for (const k of Object.keys(base.attributes)) if (k !== 'color') g.setAttribute(k, base.attributes[k]);
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 3), 3, true));
    g.setIndex(base.index);
    g.boundingSphere = base.boundingSphere;
    if (base.userData.move) {      // 動く部品（杭・刀身）
      const q = g.userData.move = new THREE.BufferGeometry();
      q.setAttribute('position', g.attributes.position); q.setAttribute('color', g.attributes.color);
      q.setIndex(base.userData.move.index);
    }
    if (base.userData.parts) {      // 部品がいくつもある武器（05l）
      g.userData.parts = {};
      for (const n in base.userData.parts) {
        const b = base.userData.parts[n], q = g.userData.parts[n] = new THREE.BufferGeometry();
        q.setAttribute('position', g.attributes.position); q.setAttribute('color', g.attributes.color); q.setIndex(b.index);
        q.boundingBox = b.boundingBox; q.boundingSphere = b.boundingSphere;
      }
    }
    paintedGeo.set(key, g);
  }
  const a = g.attributes.color, col = a.array, r = colors.map((c) => (c >> 16) & 255), gr = colors.map((c) => (c >> 8) & 255), b = colors.map((c) => c & 255);
  for (let i = 0, j = 0; i < n; i++) { const m = mat[i], k = shade[i]; col[j++] = r[m] * k; col[j++] = gr[m] * k; col[j++] = b[m] * k; }
  a.needsUpdate = true;
  return g;
}

// 1機を塗る。paint: 6色の配列、null で標準に戻す。palette: 標準の色の組（glow・主の色）
function applyMechPaint(rig, slot, paint, palette = PLAYER_PALETTES[rig && rig.style]) {
  const B = rig && rig.frame, style = rig && rig.style;
  if (!B || !B.mesh || B.mesh.name !== 'frame_mesh') return false;
  const base = getFrameGeometry(palette, palette !== PLAYER_PALETTES[style], style);
  B.mesh.geometry = paint ? getPaintedGeometry(base, `${slot}/${style}`, getPaintedFrameColors(paint, style)) : base;
  for (const s of ['l', 'r']) for (const w of Object.values(B.guns[s])) {
    const wb = getDesignWeaponGeometry(w.key), g = paint ? getPaintedGeometry(wb, `${slot}:${w.key}`, getPaintedWeaponColors(paint)) : wb;
    w.mesh.geometry = g;
    if (w.mesh.userData.pile) w.mesh.userData.pile.geometry = g.userData.move;
  }
  for (const w of Object.values(B.back || {})) {      // 背部の武器（05l）: 部品ごとに分かれている。光る部分はそのまま
    const wb = getBackWeaponGeometry(w.key), P = (paint ? getPaintedGeometry(wb, `${slot}:${w.key}`, getPaintedWeaponColors(paint)) : wb).userData.parts;
    for (const n in w.meshes) w.meshes[n].geometry = P[n.split('#')[0]];
  }
  setFrameGlowColor(rig, paint ? paint[5] : palette.glow === undefined ? palette.visor : palette.glow);
  return true;
}
