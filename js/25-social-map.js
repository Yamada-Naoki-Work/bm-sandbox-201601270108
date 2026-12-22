// ============================================================================
// 25-social-map.js
// コミュニティマップ（メインメニューの「コミュニティ」）: 自分を中心に、観測できたプレイヤーの広がりを同心円で見せる
//  - 第1層: 直接会った人（絆が深いほど内側）／第2層: 友人の友人。観測するのはここまで（SOCIAL_MAX_HOP）
//  - 友人の友人どうしも、対戦していれば線でつなぐ。つながりの濃い集まりが、離れたかたまり（クラスター）に見えるように並べる
//  - 線の太さ = 絆の深さ、線の色 = 関係の種類、線の明るさ = 最近会ったか
//  - 対戦のあと、新しく観測した人と線が内側から順に灯る。「広がりを再生」は、最初の1人から今日までを観測した日の順に見せる
//  - 絆に報酬はない。レベルや数値にせず、線の太さと中心からの近さだけで見せる
//  - 今は試作で、中身は 24-social-demo.js の架空のプレイヤー（画面にもそう表示する）
// 主な定義: openCommunityMap, closeCommunityMap, communityMap（open: 開いている間 true。3D描画を休ませるのにも使う）
// ============================================================================
'use strict';

const communityMap = {
  open: false, demo: null, store: null, graph: null,
  nodes: new Map(), edges: [], bands: [], heat: 0,
  cam: { x: 0, y: 0, s: 1 }, auto: true, selected: null, path: new Set(),
  replay: null, w: 0, h: 0, dpr: 1, padTop: 0, padBottom: 0, padRight: 0, raf: 0, dirty: true
};
const MAP_NODE = { 0: { r: 20, gap: 60 }, 1: { r: 14, gap: 46 }, 2: { r: 4.6, gap: 25 } };
const mapBondWidth = (depth) => 0.8 + 6 * depth;   // 絆の深さ（0〜1）→ 線の太さ px。リストの線も同じ
const MAP_REPLAY_MS = 9000;
const MAP_FONT = '"Hiragino Sans", "Noto Sans JP", system-ui, sans-serif';
const mapKind = (hop) => MAP_NODE[hop];

function mapRelationColor(rel) {
  if (rel === 'comrade') return 'sky-400';
  if (rel === 'rival' || rel === 'nemesis' || rel === 'prey') return 'red-400';
  if (rel === 'mixed') return 'violet-400';
  return 'slate-300';
}
function mapRelationName(rel) {
  return { comrade: tx('social.rel_comrade'), rival: tx('social.rel_rival'), nemesis: tx('social.rel_nemesis'), prey: tx('social.rel_prey'), mixed: tx('social.rel_mixed') }[rel] || tx('social.rel_acquaintance');
}
function mapMonthsAgo(last, now) {
  return (Number(now.slice(0, 4)) - Number(last.slice(0, 4))) * 12 + Number(now.slice(5, 7)) - Number(last.slice(5, 7));
}

// ---------------------------------------------------------------- 並べ方
// データが変わったら呼ぶ。いまある点は動かしながら保ち、新しい点は1つ内側の人の場所から出す
function rebuildMapGraph(now) {
  const M = communityMap, store = M.store, g = socialGraph(store);
  M.graph = g;
  const counts = [];
  for (const [id, hop] of g.hop) counts[hop] = (counts[hop] || 0) + 1;
  // 層の内側と外側の半径。人数が増えたら層を広げる
  M.bands = [{ in: 0, out: 26 }];
  for (let h = 1; h < counts.length; h++) {
    const inner = M.bands[h - 1].out + (h === 1 ? 34 : 18), gap = mapKind(h).gap;
    const outer = Math.max(inner + (h === 1 ? 62 : 84), Math.sqrt(inner * inner + counts[h] * gap * gap * (h === 1 ? 0.62 : 1.15)));
    M.bands.push({ in: inner, out: outer });
  }
  for (const id of [...M.nodes.keys()]) if (!g.hop.has(id)) M.nodes.delete(id);
  const order = [...g.hop.keys()];   // 内側から順
  const added = [];
  const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const id of order) {
    const hop = g.hop.get(id), parent = g.parent.get(id) || null;
    let n = M.nodes.get(id);
    if (!n) {
      const p = parent && M.nodes.get(parent);
      let ang = mapHash01(id) * Math.PI * 2;
      if (hop === 1) ang = widestMapAngle(M);
      else if (p) ang = Math.atan2(p.y, p.x) + (mapHash01(id) - 0.5) * 0.7;
      const r0 = p ? Math.hypot(p.x, p.y) + 12 : 0;
      n = { id, x: hop ? Math.cos(ang) * r0 : 0, y: hop ? Math.sin(ang) * r0 : 0, vx: 0, vy: 0, born: 0 };
      M.nodes.set(id, n);
      n.born = reduced ? -1e9 : now + (hop <= 1 ? 100 : 450 + (hop - 2) * 520 + mapHash01(id + 'd') * 520);
      if (hop) added.push(n);
    }
    n.hop = hop; n.parent = parent;
    const band = M.bands[hop];
    if (hop === 0) n.tr = 0;
    else if (hop === 1) {
      n.tr = band.in + (band.out - band.in) * (1 - socialBondDepth(store.contacts[socialPairKey(store.meId, id)]));
    } else n.tr = band.in + (band.out - band.in) * (0.12 + 0.76 * mapHash01(id + 'r'));
    n.first = store.first[id] || '';
  }
  const before = new Set(M.edges.map((e) => e.key));
  M.edges = [];
  const day = M.demo.date;
  for (const [key, rec] of Object.entries(store.contacts)) {
    const a = M.nodes.get(rec.a), b = M.nodes.get(rec.b);
    if (!a || !b) continue;
    const mine = rec.a === store.meId || rec.b === store.meId;
    // 他人どうしの天敵・得意は見る向きで変わるが、色はどれも赤なので a から見た値でよい
    const rel = socialRelation(rec, mine ? store.meId : rec.a);
    const ago = mapMonthsAgo(rec.last, day);
    M.edges.push({ key, a, b, mine, rel, depth: socialBondDepth(rec), color: mapRelationColor(rel), light: ago <= 0 ? 1 : ago === 1 ? 0.75 : ago === 2 ? 0.55 : 0.34,
      first: store.first[key] || '', born: before.has(key) ? -1e9 : Math.max(a.born, b.born, now + 200) });
  }
  M.edges.sort((x, y) => (x.mine - y.mine) || (x.depth - y.depth));
  assignMapAngles(M, new Set(added));
  M.heat = 1;
  M.dirty = true;
  return added;
}
// 同じ人がいつも同じ向きから出るよう、IDから決まる 0〜1 の値を使う
function mapHash01(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
// つながりの濃い人どうしを集団に分ける（モジュラリティを上げる方向へ1人ずつ移し、まとまったら集団どうしでも繰り返す）
// 自分とのつながりは数えない（自分は全員とつながっていて、入れると1つにまとまってしまう）。戻り値: Map(点 → 集団の番号)
function groupMapNodes(list, links) {
  let owner = list.map((_, i) => i);   // 点 → いまの段の番号
  const index = new Map(list.map((n, i) => [n, i]));
  let adj = list.map((n) => links.get(n).map((l) => [index.get(l.n), l.w]));
  let self = list.map(() => 0);
  for (let level = 0; level < 4; level++) {
    const size = adj.length, com = adj.map((_, i) => i);
    const deg = adj.map((a, i) => a.reduce((t, x) => t + x[1], self[i])), tot = deg.slice(), m2 = deg.reduce((t, d) => t + d, 0) || 1;
    let any = false;
    for (let pass = 0, moved = true; moved && pass < 20; pass++) {
      moved = false;
      for (let i = 0; i < size; i++) {
        const w = new Map([[com[i], 0]]);
        for (const [j, x] of adj[i]) if (j !== i) w.set(com[j], (w.get(com[j]) || 0) + x);
        tot[com[i]] -= deg[i];
        let best = com[i], bg = w.get(com[i]) - deg[i] * tot[com[i]] / m2;
        for (const [c, x] of w) { const g = x - deg[i] * tot[c] / m2; if (g > bg + 1e-9) { bg = g; best = c; } }
        tot[best] += deg[i];
        if (best !== com[i]) { com[i] = best; moved = any = true; }
      }
    }
    if (!any) break;
    const ids = [...new Set(com)], num = new Map(ids.map((c, i) => [c, i]));
    const nextAdj = ids.map(() => new Map()), nextSelf = ids.map(() => 0);
    for (let i = 0; i < size; i++) {
      const c = num.get(com[i]);
      nextSelf[c] += self[i];
      for (const [j, x] of adj[i]) { const d = num.get(com[j]); if (c === d) nextSelf[c] += x; else nextAdj[c].set(d, (nextAdj[c].get(d) || 0) + x); }
    }
    owner = owner.map((o) => num.get(com[o]));
    adj = nextAdj.map((x) => [...x]); self = nextSelf;
  }
  return new Map(list.map((n, i) => [n, owner[i]]));
}

// 目標の向きを決める: 集団ごとに1周を分け合い、間を空ける。結びつきのある集団は隣に、集団の中では知り合いどうしを近くに置く
//  1周を 240 の向きに分け、1人ずつ「知り合いとの離れ具合 ＋ その向きの混み具合 ＋ いまの向きからのずれ」が最も小さい向きへ移す（自分の集団の範囲の中だけ）
//  集団の順番も人の向きも、いまの並びをなるべく残す
const MAP_DIRS = 240;
const MAP_ANGLE_COST = { near: 1.6, crowd: 0.5, keep: 0.12, sweeps: 10 };
function assignMapAngles(M, added) {
  const N = MAP_DIRS, C = MAP_ANGLE_COST, TAU = Math.PI * 2, gapOf = (a, b) => { const d = Math.abs(a - b) % N; return d > N / 2 ? N - d : d; };
  const list = [...M.nodes.values()].filter((n) => n.hop).sort((x, y) => x.hop - y.hop || (x.id < y.id ? -1 : 1));
  if (!list.length) return;
  const links = new Map(list.map((n) => [n, []]));
  for (const e of M.edges) {
    if (!e.a.hop || !e.b.hop) continue;
    const w = 1 + 1.5 * e.depth;
    links.get(e.a).push({ n: e.b, w }); links.get(e.b).push({ n: e.a, w });
  }
  // 集団と、必要な幅
  const groupOf = groupMapNodes(list, links), groups = [];
  // 2人以下の集団は、いちばん結びつきの強い集団に入れる
  const sizeOf = new Map();
  for (const g of groupOf.values()) sizeOf.set(g, (sizeOf.get(g) || 0) + 1);
  for (const [g, size] of [...sizeOf].sort((x, y) => x[1] - y[1] || x[0] - y[0])) {
    if (size > 2) break;
    const mine = list.filter((n) => groupOf.get(n) === g), pull = new Map();
    for (const n of mine) for (const l of links.get(n)) { const o = groupOf.get(l.n); if (o !== g) pull.set(o, (pull.get(o) || 0) + l.w); }
    const to = [...pull].sort((x, y) => y[1] - x[1])[0];
    if (to) for (const n of mine) groupOf.set(n, to[0]);
  }
  for (const n of list) {
    const g = groupOf.get(n);
    (groups[g] || (groups[g] = { list: [], count: [0, 0, 0], cx: 0, cy: 0 })).list.push(n);
  }
  for (let i = groups.length - 1; i >= 0; i--) if (!groups[i]) groups.splice(i, 1);
  for (const g of groups) {
    const old = g.list.filter((n) => !added.has(n));
    for (const n of old.length ? old : g.list) { const r = Math.hypot(n.x, n.y) || 1; g.cx += n.x / r; g.cy += n.y / r; }
    for (const n of g.list) g.count[n.hop]++;
    g.mean = Math.atan2(g.cy, g.cx);
    g.span = 0.16;
    for (const h of [1, 2]) {
      if (!g.count[h]) continue;
      const b = M.bands[h], rows = Math.max(1, (b.out - b.in) / mapKind(h).gap * (h === 1 ? 0.75 : 0.85));
      g.span = Math.max(g.span, g.count[h] * mapKind(h).gap / rows / ((b.in + b.out) / 2));
    }
  }
  groups.sort((x, y) => x.mean - y.mean || (x.list[0].id < y.list[0].id ? -1 : 1));
  const need = groups.reduce((t, g) => t + g.span, 0), shrink = Math.min(1, TAU * 0.86 / need);
  // 集団の間隔。結びつきのある集団どうしは、人数が少ないうちは離しすぎない（人が増えるにつれて1周に広がる）
  const space = (TAU - need * shrink) / groups.length, tiedSpace = Math.min(space, 0.25 + 0.02 * list.length);
  // 結びつきのある集団が隣り合うように、順番を入れ替えてみる（はっきり良くなるときだけ）
  const at = new Map(), tie = groups.map(() => new Map());
  const lay = (order) => { let p = 0; for (const g of order) { at.set(g, p + g.span * shrink / 2); p += g.span * shrink + (tie[g.i].size ? tiedSpace : space); } };
  groups.forEach((g, i) => { g.i = i; for (const n of g.list) n.group = g; });
  for (const n of list) for (const l of links.get(n)) if (l.n.group !== n.group) tie[n.group.i].set(l.n.group, (tie[n.group.i].get(l.n.group) || 0) + l.w);
  const cost = (order) => { lay(order); let t = 0; for (const g of order) for (const [o, w] of tie[g.i]) { const d = Math.abs(at.get(g) - at.get(o)); t += w * Math.min(d, TAU - d); } return t; };
  let order = groups.slice(), now = cost(order);
  for (let round = 0; round < 6; round++) {
    let better = false;
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      const t = order.slice(); [t[i], t[j]] = [t[j], t[i]];
      const c = cost(t);
      if (c < now * 0.93) { order = t; now = c; better = true; }
    }
    if (!better) break;
  }
  lay(order);
  // 全体の回転は、いまの向きとのずれがいちばん小さくなるように
  let sx = 0, sy = 0;
  for (const g of order) { const d = g.mean - at.get(g); sx += Math.cos(d) * g.list.length; sy += Math.sin(d) * g.list.length; }
  const turn = Math.atan2(sy, sx), toDir = (r) => Math.round(((r / TAU) % 1 + 1) % 1 * N) % N;
  const layers = [];
  for (const g of order) {
    const mid = at.get(g) + turn, half = Math.max(1, Math.round(g.span * shrink / 2 / TAU * N)), c = toDir(mid);
    g.dirs = Array.from({ length: half * 2 + 1 }, (_, i) => (c - half + i + N) % N);
    for (const n of g.list) {
      const cur = toDir(Math.atan2(n.y, n.x) + mid - g.mean);   // 集団ごと動く分は、ずれに数えない
      n.dir = g.dirs.reduce((b, d) => (gapOf(d, cur) < gapOf(b, cur) ? d : b), g.dirs[0]);
      n.fixed = added.has(n) ? -1 : n.dir;
      (layers[n.hop] || (layers[n.hop] = [])).push(n);
    }
  }
  const kernels = layers.map((l, h) => {
    const mid = (M.bands[h].in + M.bands[h].out) / 2, width = Math.max(4, mapKind(h).gap * 1.5 / (TAU * mid) * N);
    return Array.from({ length: N }, (_, i) => C.crowd * Math.max(0, 1 - Math.min(i, N - i) / width));
  });
  const load = layers.map(() => new Float64Array(N));
  const put = (n, sign) => { const L = load[n.hop], K = kernels[n.hop]; for (let i = 0; i < N; i++) L[i] += sign * K[(i - n.dir + N) % N]; };
  const placed = new Set();
  for (const n of list) if (n.fixed >= 0) { put(n, 1); placed.add(n); }
  for (let sweep = 0; sweep < C.sweeps; sweep++) {
    for (const n of list) {
      if (placed.has(n)) put(n, -1);
      const ls = links.get(n).filter((l) => placed.has(l.n)).map((l) => [l.n.dir, l.w * (l.n.hop <= n.hop ? 1 : 0.35)]);
      const sum = ls.reduce((t, l) => t + l[1], 0);
      let best = n.dir, bc = Infinity;
      for (const i of n.group.dirs) {
        let c = load[n.hop][i];
        if (sum) { let t = 0; for (const l of ls) t += l[1] * gapOf(i, l[0]); c += C.near * t / sum / (N / 2) * (1 + Math.sqrt(sum)); }
        if (n.fixed >= 0) c += C.keep * gapOf(i, n.fixed) / (N / 2);
        if (c < bc - 1e-9) { bc = c; best = i; }
      }
      n.dir = best; put(n, 1); placed.add(n);
    }
  }
  for (const n of list) n.ta = n.dir / N * TAU;
}
// 第1層の点どうしの間が、いちばん空いている向き
function widestMapAngle(M) {
  const a = [...M.nodes.values()].filter((n) => n.hop === 1).map((n) => Math.atan2(n.y, n.x)).sort((x, y) => x - y);
  if (!a.length) return -Math.PI / 2;
  let best = 0, at = 0;
  for (let i = 0; i < a.length; i++) {
    const gap = (i + 1 < a.length ? a[i + 1] : a[0] + Math.PI * 2) - a[i];
    if (gap > best) { best = gap; at = a[i] + gap / 2; }
  }
  return at;
}

// 1ステップ動かす。層の半径へ引く力、近い点どうしの反発、目標の向きへ寄る力
function stepMapLayout() {
  const M = communityMap, k = M.heat;
  const cell = 46, grid = new Map(), list = [];
  for (const n of M.nodes.values()) {
    if (!n.hop) { n.x = n.y = 0; continue; }
    list.push(n);
    const key = Math.floor(n.x / cell) * 4096 + Math.floor(n.y / cell);
    const c = grid.get(key);
    if (c) c.push(n); else grid.set(key, [n]);
  }
  // 友人の友人どうしは、つながっていれば引き寄せる（向きだけでなく距離も縮め、かたまりにする）
  for (const e of M.edges) {
    if (e.a.hop !== 2 || e.b.hop !== 2 || e.a.group !== e.b.group) continue;   // 集団をまたぐ線では引き寄せない
    const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.hypot(dx, dy) || 1, rest = MAP_NODE[2].gap * 1.15;
    if (d <= rest) continue;
    const f = (d - rest) / d * (0.012 + 0.03 * e.depth) * k;
    e.a.vx += dx * f; e.a.vy += dy * f; e.b.vx -= dx * f; e.b.vy -= dy * f;
  }
  for (const n of list) {
    const r = Math.hypot(n.x, n.y) || 1, f = (n.hop === 2 ? 0.022 : 0.05) * k;
    n.vx += (Math.cos(n.ta) * r - n.x) * f; n.vy += (Math.sin(n.ta) * r - n.y) * f;
  }
  for (const n of list) {
    const cx = Math.floor(n.x / cell), cy = Math.floor(n.y / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const c = grid.get((cx + i) * 4096 + cy + j);
      if (!c) continue;
      for (const m of c) {
        if (m === n) continue;
        let dx = n.x - m.x, dy = n.y - m.y, d = Math.hypot(dx, dy);
        const want = (mapKind(n.hop).gap + mapKind(m.hop).gap) / 2;
        if (d >= want) continue;
        if (d < 0.01) { dx = mapHash01(n.id) - 0.5; dy = mapHash01(m.id) - 0.5; d = Math.hypot(dx, dy) || 1; }
        const f = (want - d) / d * 0.22 * k;
        n.vx += dx * f; n.vy += dy * f;
      }
    }
    // 第2層は帯の中なら自由。はみ出したときだけ戻す
    const r = Math.hypot(n.x, n.y) || 1, b = M.bands[n.hop], goal = n.hop === 2 ? Math.min(b.out - 6, Math.max(b.in + 8, r)) : n.tr;
    const f = (goal - r) / r * (n.hop === 2 ? 0.3 : 0.12) * k;
    n.vx += n.x * f; n.vy += n.y * f;
  }
  for (const n of list) {
    n.vx *= 0.62; n.vy *= 0.62;
    n.x += n.vx; n.y += n.vy;
  }
  M.heat = M.heat > 0.03 ? M.heat * 0.985 : 0;
}

// ---------------------------------------------------------------- 表示
const mapEmblemCache = Object.create(null);
function mapEmblemImage(index) {
  let c = mapEmblemCache[index];
  if (!c) {
    c = mapEmblemCache[index] = new Image();
    c.onload = () => { communityMap.dirty = true; };
    const svg = pilotEmblemSvg(index).replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" color="${bmCss('slate-100')}" fill="${bmCss('slate-100')}" `)
      .replace(/class="em-a"/g, `fill="${bmCss('amber-400')}"`);
    c.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  return c;
}
function mapNodeShown(n) { return !communityMap.replay || !n.hop || n.first <= communityMap.replay.date; }

// 層の境目の円の半径。いちばん外の円まで画面に収める
function mapRingRadius(hop) {
  const b = communityMap.bands;
  return hop ? (b[hop].out + (hop + 1 < b.length ? b[hop + 1].in : b[hop].out + 18)) / 2 : 0;
}
function fitMapCamera(instant) {
  const M = communityMap;
  let R = 90;
  for (const n of M.nodes.values()) if (mapNodeShown(n)) R = Math.max(R, Math.hypot(n.x, n.y) + mapKind(n.hop).r + 8, mapRingRadius(n.hop) + 3);
  const availW = Math.max(120, M.w - M.padRight), availH = Math.max(120, M.h - M.padTop - M.padBottom);
  const s = Math.min(1.5, availW / 2 / R, availH / 2 / R);
  const tx0 = -M.padRight / 2 / s, ty = (M.padTop + availH / 2 - M.h / 2) / s;
  const c = M.cam, q = instant ? 1 : 0.07;
  const ds = s - c.s, dx = -tx0 - c.x, dy = -ty - c.y;
  c.s += ds * q; c.x += dx * q; c.y += dy * q;
  return Math.abs(ds) > 0.0008 || Math.abs(dy) > 0.2 || Math.abs(dx) > 0.2;
}

function drawMap(now) {
  const M = communityMap, cv = document.getElementById('communityCanvas'), ctx = cv.getContext('2d');
  const { w, h, dpr, cam } = M, s = cam.s;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = bmCss('panel-bg-deep');
  ctx.fillRect(0, 0, w, h);
  const X = (x) => (x - cam.x) * s + w / 2, Y = (y) => (y - cam.y) * s + h / 2;
  const cx = X(0), cy = Y(0);
  let busy = false;
  const grow = (born, ms) => { const t = (now - born) / ms; if (t < 1) busy = true; return t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 3); };

  // 層の境目
  ctx.lineWidth = 1;
  const shownHop = [...M.nodes.values()].reduce((m, n) => (mapNodeShown(n) ? Math.max(m, n.hop) : m), 0);
  for (let i = 1; i <= shownHop; i++) {
    const R = mapRingRadius(i) * s;
    ctx.strokeStyle = bmRgba('sky-200', 0.17);
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
  }

  const sel = M.selected, wScale = Math.max(0.42, Math.min(1.1, s * 1.15));
  ctx.lineCap = 'round';
  for (const e of M.edges) {
    if (M.replay && (e.first > M.replay.date || !mapNodeShown(e.a) || !mapNodeShown(e.b))) continue;
    const g = M.replay ? 1 : grow(e.born, 600);
    if (!g) continue;
    let alpha = e.mine ? 0.9 * e.light + 0.08 : (e.a.hop === 2 && e.b.hop === 2 ? 0.7 : 0.34) * e.light + 0.1;   // 集団の中と、集団どうしの線を目立たせる
    let width = mapBondWidth(e.depth) * wScale * (e.mine ? 1 : 0.55);
    if (sel) {
      const onPath = M.path.has(e.a.id) && M.path.has(e.b.id) && (e.a.parent === e.b.id || e.b.parent === e.a.id);
      if (onPath) { alpha = 1; width = Math.max(width, 1.6); }
      else if (e.a.id === sel || e.b.id === sel) alpha = Math.max(alpha, 0.55);
      else alpha *= 0.22;
    }
    // 線は内側の人から外側へ伸びる
    const p = e.a.hop <= e.b.hop ? e.a : e.b, q = p === e.a ? e.b : e.a;
    ctx.strokeStyle = bmRgba(e.color, alpha);
    ctx.lineWidth = Math.max(0.5, width);
    ctx.beginPath();
    ctx.moveTo(X(p.x), Y(p.y));
    ctx.lineTo(X(p.x + (q.x - p.x) * g), Y(p.y + (q.y - p.y) * g));
    ctx.stroke();
  }

  const labels = [];
  const zoom = Math.max(0.5, Math.min(1.35, s));
  for (const n of M.nodes.values()) {
    if (!mapNodeShown(n)) continue;
    const g = M.replay ? 1 : grow(n.born, 500);
    if (!g) continue;
    const x = X(n.x), y = Y(n.y);
    const flash = M.replay ? 0 : 1 - Math.min(1, Math.max(0, (now - n.born) / 1400));
    if (flash > 0) busy = true;
    if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue;
    const r = Math.max(2.4, mapKind(n.hop).r * zoom) * g;
    const dim = sel && sel !== n.id && !M.path.has(n.id) ? 0.35 : 1;
    if (flash > 0 && n.hop) {
      ctx.fillStyle = bmRgba('sky-200', 0.42 * flash);
      ctx.beginPath(); ctx.arc(x, y, r + 9 * flash * zoom + 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = dim;
    if (n.hop <= 1) {
      const c = M.store.cards[n.id];
      const edge = n.hop ? M.store.contacts[socialPairKey(M.store.meId, n.id)] : null;
      ctx.fillStyle = bmCss('panel-bg');
      ctx.strokeStyle = n.hop ? bmCss(mapRelationColor(socialRelation(edge, M.store.meId))) : bmCss('amber-400');
      ctx.lineWidth = n.hop ? 1.5 : 2.2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      const img = mapEmblemImage(c ? c.emblem : 0);
      if (img.complete && img.naturalWidth) ctx.drawImage(img, x - r * 0.68, y - r * 0.68, r * 1.36, r * 1.36);
    } else {
      ctx.fillStyle = bmCss('white');
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    if (sel === n.id) {
      ctx.strokeStyle = bmCss('white'); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, r + 5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (g === 1 && (n.hop < 2 || s > 0.95 || sel === n.id)) labels.push({ n, x, y: y + r + 3, dim });
  }

  // 名前: 自分 → 選んだ人 → 絆の深い人の順に置き、重なるものは省く
  const rank = (n) => (n.id === sel ? 1e7 : !n.hop ? 1e6 : n.hop === 1 ? 1000 + socialBondValue(M.store.contacts[socialPairKey(M.store.meId, n.id)]) : 0);
  labels.sort((p, q) => rank(q.n) - rank(p.n));
  const placed = [];
  ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
  for (const l of labels) {
    const c = M.store.cards[l.n.id];
    if (!c) continue;
    const size = l.n.hop === 2 ? 10 : 11;
    ctx.font = `700 ${size}px ${MAP_FONT}`;
    const name = l.n.hop ? pilotDisplayName(c.name, 'pilot') : (cleanPilotName(c.name) || tx('social.you'));
    const tw = ctx.measureText(name).width, box = [l.x - tw / 2 - 2, l.y, l.x + tw / 2 + 2, l.y + size + 3];
    if (placed.some((p) => p[0] < box[2] && box[0] < p[2] && p[1] < box[3] && box[1] < p[3])) continue;
    placed.push(box);
    ctx.globalAlpha = l.dim;
    ctx.strokeStyle = bmRgba('panel-bg-deep', 0.9); ctx.lineWidth = 3;
    ctx.strokeText(name, l.x, l.y);
    ctx.fillStyle = l.n.hop ? bmCss(l.n.hop === 1 ? 'slate-100' : 'slate-300') : bmCss('amber-400');
    ctx.fillText(name, l.x, l.y);
    ctx.globalAlpha = 1;
  }
  return busy;
}

function mapFrame(now) {
  const M = communityMap;
  M.raf = 0;
  if (!M.open) return;
  let busy = false;
  // リストを見ている間は、並びだけ進めて描かない
  if (M.heat > 0) { stepMapLayout(); busy = true; }
  if (communityList.view === 'list') { M.dirty = true; M.raf = requestAnimationFrame(mapFrame); return; }
  if (M.replay) { stepMapReplay(now); busy = true; }
  if (M.auto && fitMapCamera(false)) busy = true;
  if (busy || M.dirty) { M.dirty = false; if (drawMap(now)) M.dirty = true; }
  M.raf = requestAnimationFrame(mapFrame);
}

// ---------------------------------------------------------------- 数字と案内
function renderMapStats() {
  const M = communityMap;
  const count = [0, 0, 0];
  for (const n of M.nodes.values()) if (mapNodeShown(n)) count[n.hop]++;
  document.getElementById('communityPeople').textContent = String(count[1] + count[2]);
  document.getElementById('communityMet').textContent = String(count[1]);
  document.getElementById('communityFof').textContent = String(count[2]);
  document.getElementById('communityDate').textContent = (M.replay ? M.replay.date : M.demo.date).replace(/-/g, '.');
}
function showMapNote(text) {
  const el = document.getElementById('communityNote');
  el.textContent = text;
  el.classList.remove('show');
  void el.offsetWidth;   // 続けて押したときも、出る動きを最初からやり直す
  el.classList.add('show');
}

// wholeDay: その日の残りをまとめて遊ぶ。false なら1試合だけ
function playMapMatch(wholeDay) {
  const M = communityMap;
  endMapReplay();
  selectMapNode(null);
  const before = snapshotSocialRevs(M.store);
  const res = wholeDay ? M.demo.playDay() : M.demo.playMatch();
  noteSocialChanges(M.store, before, res.others, res.observers || [res.observer]);
  const added = rebuildMapGraph(performance.now());
  M.auto = true;
  renderMapStats();
  const head = wholeDay ? tx('social.note_day', { m: res.matches, n: res.others.length }) : tx('social.note_match', { m: res.nth, n: res.others.length });
  showMapNote(head + (added.length ? tx('social.note_new', { m: added.length }) : tx('social.note_same')));
  document.getElementById('communityReplayBtn').disabled = false;
  renderCommunityList();
}

// ---------------------------------------------------------------- 広がりの再生
function startMapReplay() {
  const M = communityMap;
  if (M.replay) { endMapReplay(); return; }
  const dates = [...new Set([...M.nodes.values()].filter((n) => n.hop).map((n) => n.first))].sort();
  if (!dates.length) return;
  selectMapNode(null);
  while (M.heat > 0) stepMapLayout();   // 並びを落ち着かせてから始める
  M.replay = { dates, start: performance.now(), date: '', index: -1, ms: Math.min(MAP_REPLAY_MS, 900 + dates.length * 650) };
  M.auto = true;
  document.getElementById('communityReplayBtn').textContent = tx('social.replay_stop');
}
function stepMapReplay(now) {
  const M = communityMap, r = M.replay, t = (now - r.start) / r.ms;
  const i = Math.min(r.dates.length - 1, Math.floor(t * r.dates.length));
  if (i !== r.index) { r.index = i; r.date = r.dates[Math.max(0, i)]; renderMapStats(); }
  if (t >= 1.12) endMapReplay();
}
function endMapReplay() {
  const M = communityMap;
  if (!M.replay) return;
  M.replay = null; M.dirty = true;
  document.getElementById('communityReplayBtn').textContent = tx('social.replay');
  renderMapStats();
}

// ---------------------------------------------------------------- 点をタップしたときの詳細
function socialEsc(v) {
  return String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
// 友人の友人が、誰の知り合いか。何人かいるときは、自分と絆の深い順の先頭と残りの人数
function communityViaText(n) {
  const M = communityMap, via = M.store.cards[n.parent];
  const more = (M.graph.adj.get(n.id) || []).filter((e) => M.graph.hop.get(e.id) === 1).length - 1;
  const name = via ? pilotDisplayName(via.name, 'pilot') : '?';
  return more > 0 ? tx('social.via_more', { name, n: more }) : tx('social.via', { name });
}
// 絆の深さを表す線（マップの線と同じ色と太さ）
function bondLineHtml(rec, rel) {
  return `<span class="community-bond-line" role="img" aria-label="${socialEsc(tx('social.legend_bond'))}" style="height:${mapBondWidth(socialBondDepth(rec)).toFixed(1)}px;background:${bmCss(mapRelationColor(rel))}"></span>`;
}
// 詳細の行。マップの詳細とリストの行を開いたときで共通（リストの行には関係と仲介の人がもう出ているので、withHead: false で省く）
function communityDetailRows(id, withHead = true) {
  const M = communityMap, n = M.nodes.get(id), c = M.store.cards[id];
  const rec = n.hop ? M.store.contacts[socialPairKey(M.store.meId, id)] : null;
  const rows = [], line = (text, cls = '') => rows.push(`<div class="community-line ${cls}">${socialEsc(text)}</div>`);
  if (rec) {
    const rel = socialRelation(rec, M.store.meId), meA = rec.a === M.store.meId;
    if (withHead) rows.push(`<div class="community-rel" style="color:${bmCss(mapRelationColor(rel))}">${socialEsc(mapRelationName(rel))}${bondLineHtml(rec, rel)}</div>`);
    line(tx('social.with_me', { ally: rec.ally, enemy: rec.enemy, ffa: rec.ffa, observe: rec.observe }));
    if (rec.enemy) line(tx('social.versus', { w: meA ? rec.winA : rec.winB, l: meA ? rec.winB : rec.winA }));
    line(tx('social.last_met', { date: rec.last.replace('-', '.'), n: rec.days }));
  } else if (n.hop === 2 && withHead) line(communityViaText(n));
  line(tx('social.record', { w: c.stats.wins, l: c.stats.losses, k: c.stats.kills, d: c.stats.deaths }));
  if (withHead) line(tx('social.updated', { date: c.updated.replace(/-/g, '.') }), 'dim');
  return rows.join('');
}
function selectMapNode(id) {
  const M = communityMap, box = document.getElementById('communityDetail');
  const n = id ? M.nodes.get(id) : null, c = n ? M.store.cards[id] : null;
  M.selected = c ? id : null; M.path = new Set(); M.dirty = true;
  box.hidden = !c;
  document.getElementById('communityLegend').hidden = Boolean(c);
  if (!c) return;
  for (let p = id; p; p = M.nodes.get(p) && M.nodes.get(p).parent) M.path.add(p);
  box.innerHTML = `<div class="community-who">${pilotEmblemSvg(c.emblem, 'community-emblem')}<div><div class="community-name">${socialEsc(n.hop ? pilotDisplayName(c.name, 'pilot') : (cleanPilotName(c.name) || tx('social.you')))}</div><div class="community-mech">${socialEsc(pilotDisplayName(c.mech, 'mech'))}</div></div></div>${communityDetailRows(id)}`;
}

// ---------------------------------------------------------------- 開く・閉じる・指の操作
function resizeCommunityMap() {
  const M = communityMap, cv = document.getElementById('communityCanvas');
  if (!M.open) return;
  const ov = document.getElementById('communityOverlay');   // リスト表示中は canvas が隠れて大きさが 0 になるので、画面全体の方で測る
  M.w = ov.clientWidth; M.h = ov.clientHeight; M.dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(M.w * M.dpr); cv.height = Math.round(M.h * M.dpr);
  M.padTop = document.getElementById('communityHead').offsetHeight + 6;
  // 横画面ではボタンが右側に寄るので、その分は横に空ける
  const foot = document.getElementById('communityFoot'), side = foot.offsetWidth < M.w * 0.8;
  M.padBottom = side ? 10 : foot.offsetHeight + 6;
  M.padRight = side ? foot.offsetWidth : 0;
  const list = document.getElementById('communityListPanel').style;
  list.top = M.padTop + 'px'; list.right = M.padRight + 'px'; list.bottom = (side ? 0 : M.padBottom) + 'px';
  if (side) M.padTop = 10;
  M.dirty = true;
}
function resetCommunityDemo() {
  const M = communityMap;
  endMapReplay();
  M.demo = createSocialDemo();
  M.store = M.demo.store;
  M.nodes.clear(); M.edges = []; M.auto = true;
  selectMapNode(null);
  rebuildMapGraph(performance.now());
  renderMapStats();
  document.getElementById('communityReplayBtn').disabled = true;
  document.getElementById('communityNote').classList.remove('show');
  communityList.changes = new Map(); communityList.openId = null;
  renderCommunityList();
}
function openCommunityMap() {
  const M = communityMap;
  document.getElementById('communityOverlay').classList.add('open');
  M.open = true;
  if (!M.demo) resetCommunityDemo();
  resizeCommunityMap();
  if (M.auto) fitMapCamera(true);
  if (!M.raf) M.raf = requestAnimationFrame(mapFrame);
}
function closeCommunityMap() {
  endMapReplay();
  communityMap.open = false;
  document.getElementById('communityOverlay').classList.remove('open');
}

document.addEventListener('DOMContentLoaded', () => {
  const M = communityMap, cv = document.getElementById('communityCanvas');
  if (!cv) return;
  document.getElementById('menuCommunityBtn').addEventListener('click', openCommunityMap);
  document.getElementById('communityCloseBtn').addEventListener('click', closeCommunityMap);
  document.getElementById('communityMatchBtn').addEventListener('click', () => playMapMatch(false));
  document.getElementById('communityDayBtn').addEventListener('click', () => playMapMatch(true));
  document.getElementById('communityReplayBtn').addEventListener('click', startMapReplay);
  document.getElementById('communityResetBtn').addEventListener('click', resetCommunityDemo);
  window.addEventListener('resize', resizeCommunityMap);

  const touches = new Map();
  let moved = 0;
  cv.addEventListener('pointerdown', (e) => {
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    if (!touches.size) moved = 0; else moved = 99;   // 2本目の指が触れたらタップ扱いにしない
    touches.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  });
  cv.addEventListener('pointermove', (e) => {
    const p = touches.get(e.pointerId);
    if (!p) return;
    const pts = [...touches.values()], c = M.cam;
    const other = pts.find((q) => q !== p);
    const dx = e.offsetX - p.x, dy = e.offsetY - p.y;
    moved += Math.hypot(dx, dy);
    if (moved > 8) {
      M.auto = false; M.dirty = true;
      if (other) zoomMapAt((e.offsetX + other.x) / 2, (e.offsetY + other.y) / 2, Math.hypot(e.offsetX - other.x, e.offsetY - other.y) / Math.max(10, Math.hypot(p.x - other.x, p.y - other.y)));
      const share = other ? 0.5 : 1;
      c.x -= dx * share / c.s; c.y -= dy * share / c.s;
    }
    p.x = e.offsetX; p.y = e.offsetY;
  });
  const up = (e) => {
    if (!touches.delete(e.pointerId) || e.type !== 'pointerup' || touches.size || moved > 8 || M.replay) return;
    let best = null, bd = 24;
    for (const n of M.nodes.values()) {
      const d = Math.hypot((n.x - M.cam.x) * M.cam.s + M.w / 2 - e.offsetX, (n.y - M.cam.y) * M.cam.s + M.h / 2 - e.offsetY) - (n.hop <= 1 ? 6 : 0);
      if (d < bd) { bd = d; best = n.id; }
    }
    selectMapNode(best === M.selected ? null : best);
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); M.auto = false; M.dirty = true; zoomMapAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
});
function zoomMapAt(px, py, ratio) {
  const M = communityMap, c = M.cam, s = Math.max(0.12, Math.min(4, c.s * ratio));
  const wx = (px - M.w / 2) / c.s + c.x, wy = (py - M.h / 2) / c.s + c.y;
  c.s = s; c.x = wx - (px - M.w / 2) / s; c.y = wy - (py - M.h / 2) / s;
}
