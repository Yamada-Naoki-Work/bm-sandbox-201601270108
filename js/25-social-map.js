// ============================================================================
// 25-social-map.js
// コミュニティマップ（メインメニューの「コミュニティ」）: 自分を中心に、観測できたプレイヤーの広がりを見せる
//  - 会った人はエンブレム、友人の友人は白い点。観測するのはここまで（SOCIAL_MAX_HOP）
//  - よく対戦している人どうしを1つの集団とみなし、集団ごとに「島」にまとめる。絆の深い人のいる島ほど自分の近く
//  - 集団をまたぐ対戦は、島と島を結ぶ帯で見せる（太いほど結びつきが強い）
//  - 線の太さ = 絆の深さ、線の色 = 関係の種類、線の明るさ = 最近会ったか
//  - 対戦のあと、新しく観測した人と線が内側から順に灯る。「広がりを再生」は、最初の1人から今日までを観測した日の順に見せる
//  - 絆に報酬はない。レベルや数値にせず、線の太さと中心からの近さだけで見せる
//  - 今は試作で、中身は 24-social-demo.js の架空のプレイヤー（画面にもそう表示する）
// 主な定義: openCommunityMap, closeCommunityMap, communityMap（open: 開いている間 true。3D描画を休ませるのにも使う）
// ============================================================================
'use strict';

const communityMap = {
  open: false, demo: null, store: null, graph: null,
  nodes: new Map(), edges: [], groups: [], bridges: [], bridge: null, R: 90, heat: 0,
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
  for (const id of [...M.nodes.keys()]) if (!g.hop.has(id)) M.nodes.delete(id);
  const order = [...g.hop.keys()];   // 内側から順
  const added = [];
  const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const id of order) {
    const hop = g.hop.get(id), parent = g.parent.get(id) || null;
    let n = M.nodes.get(id);
    if (!n) {
      const p = parent && M.nodes.get(parent);
      const ang = mapHash01(id) * Math.PI * 2;
      n = { id, x: p ? p.x + Math.cos(ang) * 14 : 0, y: p ? p.y + Math.sin(ang) * 14 : 0, vx: 0, vy: 0, born: 0 };
      M.nodes.set(id, n);
      n.born = reduced ? -1e9 : now + (hop <= 1 ? 100 : 450 + (hop - 2) * 520 + mapHash01(id + 'd') * 520);
      if (hop) added.push(n);
    }
    n.hop = hop; n.parent = parent;
    n.bond = hop === 1 ? socialBondDepth(store.contacts[socialPairKey(store.meId, id)]) : 0;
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
  placeMapGroups(M, new Set(added));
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

// 島の中の席。k 人を間隔 gap で中心のまわりに並べる輪: [{ r: 半径, n: 人数 }]（内側から）
//  5人までは1つの輪（1人なら中心）。それより多いときは、外側の輪がちょうど埋まるように内側の人数を決める
function ringSeats(k, gap) {
  if (k <= 0) return [];
  if (k === 1) return [{ r: 0, n: 1 }];
  if (k <= 5) return [{ r: gap / 2 / Math.sin(Math.PI / k), n: k }];
  for (let inner = 1; inner < k; inner++) {
    const rings = ringSeats(inner, gap), R = rings[rings.length - 1].r + gap;
    if (Math.floor(Math.PI * 2 * R / gap) >= k - inner) return [...rings, { r: R, n: k - inner }];
  }
  return [];
}
function islandRings(g) {
  const n1 = g.list.filter((n) => n.hop === 1).length, n2 = g.list.length - n1, g1 = MAP_NODE[1].gap, g2 = MAP_NODE[2].gap;
  const met = ringSeats(n1, g1);
  if (!n2) return { met, fof: [], r: met[met.length - 1].r + MAP_NODE[1].r + 5 };
  if (!n1) { const fof = ringSeats(n2, g2); return { met, fof, r: fof[fof.length - 1].r + MAP_NODE[2].r + 7 }; }
  // 友人の友人の輪。1つに入りきらなければ、半径に比例して分ける
  const base = met[met.length - 1].r + (g1 + g2) / 2 + 2, radii = [];
  for (let room = 0; room < n2;) { const r = base + radii.length * g2; radii.push(r); room += Math.floor(Math.PI * 2 * r / g2); }
  const sum = radii.reduce((t, r) => t + r, 0), fof = [];
  let left = n2;
  radii.forEach((r, i) => { const n = i === radii.length - 1 ? left : Math.min(left, Math.round(n2 * r / sum)); left -= n; if (n) fof.push({ r, n }); });
  return { met, fof, r: fof[fof.length - 1].r + MAP_NODE[2].r + 7 };
}
// 誰をどの席に置くか: 知り合いどうしが近く、絆の深い人が自分に近く、いまの場所からあまり動かないように決める
//  席の向きは、自分から島の中心への線をはさんで左右対称にする（手前の人と奥の人の線が重ならない）
function seatMapIsland(g, links, added) {
  const axis = Math.atan2(-g.y, -g.x), dist = (a, b) => Math.hypot(a.tx - b.tx, a.ty - b.ty);
  const old = g.list.filter((n) => !added.has(n)), ox = old.reduce((t, n) => t + n.x, 0) / (old.length || 1), oy = old.reduce((t, n) => t + n.y, 0) / (old.length || 1);
  const inside = new Map(g.list.map((n) => [n, links.get(n).filter((l) => l.n.group === g)]));
  for (const [hop, rings] of [[1, g.rings.met], [2, g.rings.fof]]) {
    const people = g.list.filter((n) => n.hop === hop), seats = [];
    for (const ring of rings) for (let i = 0; i < ring.n; i++) {
      const a = axis + (i + 0.5) / ring.n * Math.PI * 2;
      seats.push({ tx: g.x + Math.cos(a) * ring.r, ty: g.y + Math.sin(a) * ring.r });
    }
    const cost = (n) => {
      let c = n.bond * Math.hypot(n.tx, n.ty) * 1.2;
      if (!added.has(n)) c += 0.25 * Math.hypot(n.tx - g.x - (n.x - ox), n.ty - g.y - (n.y - oy));
      for (const l of inside.get(n)) if (l.n.tx !== undefined && l.n.hop <= hop) c += l.w * dist(n, l.n) * (l.n.hop < hop ? 0.5 : 0.25);
      return c;
    };
    for (const n of people) n.tx = n.ty = undefined;
    // まず、つながりの多い人から空いているいちばん良い席へ。そのあと2人ずつ入れ替えて良くする
    const free = seats.slice();
    for (const n of people.slice().sort((x, y) => y.bond - x.bond || inside.get(y).length - inside.get(x).length)) {
      let best = 0, bc = Infinity;
      free.forEach((s, i) => { n.tx = s.tx; n.ty = s.ty; const c = cost(n); if (c < bc - 1e-9) { bc = c; best = i; } });
      Object.assign(n, free.splice(best, 1)[0]);
    }
    const swap = (a, b) => { [a.tx, b.tx] = [b.tx, a.tx]; [a.ty, b.ty] = [b.ty, a.ty]; };
    for (let round = 0, moved = true; moved && round < 6; round++) {
      moved = false;
      for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
        const a = people[i], b = people[j], before = cost(a) + cost(b);
        swap(a, b);
        if (cost(a) + cost(b) < before - 0.01) moved = true; else swap(a, b);
      }
    }
  }
}

// 集団ごとに1つの「島」を作り、島どうしが重ならないように自分のまわりへ詰める
//  - 島の中は、中心を基準に等間隔で並べる。内側に会った人、その外側に友人の友人（islandRings・seatMapIsland）
//  - 島の大きさは並べた結果で決まる。絆の深い人がいる島ほど自分の近くに置く
//  - 結びつきのある島どうしは近くに、前からある島はなるべく今の場所の近くに置く
//  - 集団をまたぐ線は、島と島を結ぶ1本の帯（bridges）にまとめる。色は、いちばん多い関係の色。帯の根元からは、対戦した本人まで細い線を出す
const MAP_ISLAND = { me: 40, gap: 46, dirs: 72, step: 8 };
function placeMapGroups(M, added) {
  const list = [...M.nodes.values()].filter((n) => n.hop).sort((x, y) => x.hop - y.hop || (x.id < y.id ? -1 : 1));
  M.groups = []; M.bridges = []; M.bridge = null; M.R = 90;
  if (!list.length) return;
  const links = new Map(list.map((n) => [n, []]));
  for (const e of M.edges) {
    if (!e.a.hop || !e.b.hop) continue;
    const w = 1 + 1.5 * e.depth;
    links.get(e.a).push({ n: e.b, w }); links.get(e.b).push({ n: e.a, w });
  }
  const groupOf = groupMapNodes(list, links);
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
  const byId = new Map();
  for (const n of list) {
    const k = groupOf.get(n);
    if (!byId.has(k)) byId.set(k, { list: [], x: 0, y: 0, r: 0, close: 0, first: '9999', born: Infinity, tie: new Map() });
    const g = byId.get(k);
    g.list.push(n); n.group = g;
    g.close = Math.max(g.close, n.bond);
    if (n.first < g.first) g.first = n.first;
    g.born = Math.min(g.born, n.born);
  }
  const groups = [...byId.values()].sort((x, y) => y.close - x.close || y.list.length - x.list.length || (x.list[0].id < y.list[0].id ? -1 : 1));
  for (const n of list) for (const l of links.get(n)) if (l.n.group !== n.group) n.group.tie.set(l.n.group, (n.group.tie.get(l.n.group) || 0) + l.w);
  const done = [];
  for (const g of groups) {
    g.rings = islandRings(g);
    g.r = g.rings.r;
    const old = g.list.filter((n) => !added.has(n));
    const px = old.reduce((t, n) => t + n.x, 0) / (old.length || 1), py = old.reduce((t, n) => t + n.y, 0) / (old.length || 1);
    const near = MAP_ISLAND.me + g.r, tied = done.filter((o) => g.tie.has(o)), tieSum = tied.reduce((t, o) => t + g.tie.get(o), 0);
    let best = Infinity;
    for (let i = 0; i < MAP_ISLAND.dirs; i++) {
      const a = (i / MAP_ISLAND.dirs - 0.25) * Math.PI * 2, c = Math.cos(a), q = Math.sin(a);
      for (let d = near; ; d += MAP_ISLAND.step) {
        const x = c * d, y = q * d;
        if (done.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + g.r + MAP_ISLAND.gap)) continue;
        let cost = d + g.r;   // 外側へ張り出すほど損
        if (old.length) cost += 0.35 * Math.hypot(px - x, py - y);
        if (tieSum) { let t = 0; for (const o of tied) t += g.tie.get(o) * (Math.hypot(o.x - x, o.y - y) - o.r - g.r); cost += 0.3 * t / tieSum; }
        if (cost < best - 1e-9) { best = cost; g.x = x; g.y = y; }
        break;
      }
    }
    done.push(g);
    seatMapIsland(g, links, added);
    M.R = Math.max(M.R, Math.hypot(g.x, g.y) + g.r);
  }
  M.groups = groups;
  // 島と島を結ぶ帯
  const pairs = new Map();
  for (const e of M.edges) {
    if (e.mine || e.a.group === e.b.group) continue;
    const i = groups.indexOf(e.a.group), j = groups.indexOf(e.b.group), key = Math.min(i, j) + '|' + Math.max(i, j), w = 1 + 1.5 * e.depth;
    if (!pairs.has(key)) pairs.set(key, { a: groups[Math.min(i, j)], b: groups[Math.max(i, j)], w: 0, colors: new Map(), edges: [], first: '9999', born: Infinity });
    const p = pairs.get(key);
    p.edges.push(e);
    p.w += w; p.colors.set(e.color, (p.colors.get(e.color) || 0) + w);
    if (e.first < p.first) p.first = e.first;
    p.born = Math.min(p.born, e.born);
  }
  for (const p of pairs.values()) {
    const top = [...p.colors].sort((x, y) => y[1] - x[1])[0];
    p.color = top[1] > p.w * 0.5 ? top[0] : 'slate-300';
    routeMapBridge(M, p);
    M.bridges.push(p);
  }
  // 帯が多いときは、結びつきの強い 12 本だけを目立たせる（残りは細く薄く。タップすれば同じように見られる）
  M.bridges.sort((x, y) => x.w - y.w);
  M.bridges.forEach((p, i) => { p.minor = i < M.bridges.length - 12; });
}
// 島の縁の半径（囲みの円と同じ）
const mapIslandRim = (g) => (g.list.length < 2 ? mapKind(g.list[0].hop).r + 3 : g.r + 7);
// 帯の道筋を決める: 自分と、間にあるほかの島をなるべくよける曲がり方を選ぶ。p.pts は島の縁から縁までの点
function routeMapBridge(M, p) {
  const { a, b } = p, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
  let best = Infinity;
  for (const off of [0, 0.15, 0.3, 0.5, 0.75, 1.05, 1.4]) for (const side of [1, -1]) {
    const cx = (a.x + b.x) / 2 + nx * off * d * side, cy = (a.y + b.y) / 2 + ny * off * d * side, pts = [];
    let cost = off * d * 0.5;
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, u = 1 - t, x = u * u * a.x + 2 * u * t * cx + t * t * b.x, y = u * u * a.y + 2 * u * t * cy + t * t * b.y;
      if (Math.hypot(x - a.x, y - a.y) < mapIslandRim(a) || Math.hypot(x - b.x, y - b.y) < mapIslandRim(b)) continue;
      pts.push([x, y]);
      if (Math.hypot(x, y) < 42) cost += 60;
      for (const g of M.groups) if (g !== a && g !== b && Math.hypot(x - g.x, y - g.y) < mapIslandRim(g) + 5) cost += 14;
    }
    if (pts.length > 1 && cost < best) { best = cost; p.pts = pts; }
  }
  if (!p.pts) p.pts = [[a.x + dx / 2 - dx / d, a.y + dy / 2 - dy / d], [a.x + dx / 2 + dx / d, a.y + dy / 2 + dy / d]];
  // 端は島の縁にぴったり付ける
  const snap = (g, q) => { const r = Math.hypot(q[0] - g.x, q[1] - g.y) || 1, k = mapIslandRim(g) / r; return [g.x + (q[0] - g.x) * k, g.y + (q[1] - g.y) * k]; };
  p.pts = [snap(a, p.pts[0]), ...p.pts.slice(1, -1), snap(b, p.pts[p.pts.length - 1])];
  // 数字は、ほかの島に重ならない点のうち、いちばん真ん中に置く
  const half = (p.pts.length - 1) / 2, order = p.pts.map((q, i) => [Math.abs(i - half), q]).sort((x, y) => x[0] - y[0]);
  p.mid = (order.find(([, q]) => M.groups.every((g) => g === a || g === b || Math.hypot(q[0] - g.x, q[1] - g.y) > mapIslandRim(g) + 8)) || order[0])[1];
  for (const q of p.pts) M.R = Math.max(M.R, Math.hypot(q[0], q[1]) + 4);
}
// 集団の呼び名: 自分と絆のいちばん深い人（いなければ先頭の人）の名前を借りる
function mapGroupName(g) {
  const top = g.list.slice().sort((x, y) => x.hop - y.hop || y.bond - x.bond)[0], c = communityMap.store.cards[top.id];
  return tx('social.group_of', { name: c ? pilotDisplayName(c.name, 'pilot') : '?' });
}

// 1ステップ動かす。それぞれの席（tx, ty）へなめらかに寄せる
function stepMapLayout() {
  const M = communityMap;
  for (const n of M.nodes.values()) {
    if (!n.hop) { n.x = n.y = 0; continue; }
    n.vx = (n.vx + (n.tx - n.x) * 0.05) * 0.72;
    n.vy = (n.vy + (n.ty - n.y) * 0.05) * 0.72;
    n.x += n.vx; n.y += n.vy;
  }
  M.heat = M.heat > 0.05 ? M.heat * 0.98 : 0;
  if (!M.heat) for (const n of M.nodes.values()) if (n.hop) { n.x = n.tx; n.y = n.ty; n.vx = n.vy = 0; }
}

// ---------------------------------------------------------------- 表示
const mapEmblemCache = new Map();
function mapEmblemImage(index) {
  let c = mapEmblemCache.get(index);
  if (!c) {
    if (mapEmblemCache.size > 1200) mapEmblemCache.clear();
    c = new Image();
    mapEmblemCache.set(index, c);
    c.onload = () => { communityMap.dirty = true; };
    const svg = pilotEmblemSvg(index).replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" color="${bmCss('slate-100')}" fill="${bmCss('slate-100')}" `)
      .replace(/class="em-a"/g, `fill="${bmCss('amber-400')}"`);
    c.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  return c;
}
function mapNodeShown(n) { return !communityMap.replay || !n.hop || n.first <= communityMap.replay.date; }

function fitMapCamera(instant) {
  const M = communityMap;
  let R = M.replay ? 90 : M.R + 6;
  for (const n of M.nodes.values()) if (mapNodeShown(n)) R = Math.max(R, Math.hypot(n.x, n.y) + mapKind(n.hop).r + 8);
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

  // 自分からの距離の目安の円
  ctx.lineWidth = 1;
  ctx.strokeStyle = bmRgba('sky-200', 0.1);
  for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.arc(cx, cy, (M.R + 4) * i / 3 * s, 0, Math.PI * 2); ctx.stroke(); }

  // 島と、島どうしを結ぶ帯
  const quiet = M.selected || M.bridge ? 0.3 : 1, bandScale = Math.max(0.5, Math.min(1, s)), shownBridges = [];
  for (const b of M.bridges) {
    if (M.replay && (b.first > M.replay.date || b.a.first > M.replay.date || b.b.first > M.replay.date)) continue;
    const g = M.replay ? 1 : grow(b.born, 700);
    if (!g) continue;
    const on = M.bridge === b;
    if (b.minor && !on) {
      ctx.strokeStyle = bmRgba(b.color, 0.24 * quiet * g); ctx.lineWidth = 1;
      ctx.beginPath(); b.pts.forEach((q, i) => { if (i) ctx.lineTo(X(q[0]), Y(q[1])); else ctx.moveTo(X(q[0]), Y(q[1])); }); ctx.stroke();
      continue;
    }
    const width = Math.max(2.5, Math.min(11, 2 + 1.3 * Math.sqrt(b.w)) * bandScale) * (on ? 1.3 : 1);
    shownBridges.push([b, on ? 1 : quiet, width]);
    // 暗い縁取りを敷いて、交わる線やほかの帯と見分けられるようにする
    ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    const last = Math.max(1, Math.round((b.pts.length - 1) * g));
    for (const [color, w, alpha] of [['panel-bg-deep', width + 4, 0.9], [b.color, width, on ? 1 : 0.8 * quiet]]) {
      ctx.strokeStyle = bmRgba(color, alpha); ctx.lineWidth = w;
      ctx.beginPath();
      for (let i = 0; i <= last; i++) { const q = b.pts[i]; if (i) ctx.lineTo(X(q[0]), Y(q[1])); else ctx.moveTo(X(q[0]), Y(q[1])); }
      ctx.stroke();
    }
  }
  for (const gr of M.groups) {
    if (gr.list.length < 2) continue;
    const part = M.replay ? gr.list.filter(mapNodeShown).length / gr.list.length : grow(gr.born, 700);
    if (!part) continue;
    const x = X(gr.x), y = Y(gr.y), rr = (gr.r + 7) * s * (0.6 + 0.4 * part);
    ctx.fillStyle = bmRgba('slate-800', 0.62 * part);
    ctx.strokeStyle = bmRgba('sky-200', 0.26 * part);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // 帯の根元（丸）から、対戦した本人まで
  for (const [b, k, width] of shownBridges) {
    const ends = [[b.a, b.pts[0]], [b.b, b.pts[b.pts.length - 1]]];
    for (const [g, q] of ends) {
      if (g.list.length > 1) for (const e of b.edges) {
        const n = e.a.group === g ? e.a : e.b;
        if (!mapNodeShown(n) || (M.replay && e.first > M.replay.date)) continue;
        ctx.strokeStyle = bmRgba(e.color, 0.75 * k); ctx.lineWidth = Math.max(0.8, 1.6 * bandScale);
        ctx.beginPath(); ctx.moveTo(X(q[0]), Y(q[1])); ctx.lineTo(X(n.x), Y(n.y)); ctx.stroke();
      }
      ctx.fillStyle = bmRgba(b.color, k);
      ctx.beginPath(); ctx.arc(X(q[0]), Y(q[1]), width * 0.5 + 2 * bandScale, 0, Math.PI * 2); ctx.fill();
    }
  }

  const team = M.bridge ? new Set(M.bridge.edges.flatMap((e) => [e.a.id, e.b.id])) : null;
  const sel = M.selected, wScale = Math.max(0.42, Math.min(1.1, s * 1.15));
  ctx.lineCap = 'round';
  for (const e of M.edges) {
    if (M.replay && (e.first > M.replay.date || !mapNodeShown(e.a) || !mapNodeShown(e.b))) continue;
    const g = M.replay ? 1 : grow(e.born, 600);
    if (!g) continue;
    // 自分からの線は絆が深いほど濃く。集団をまたぐ線は帯にまとめてあるので、選んだ人の分だけ1本ずつ出す
    const cross = !e.mine && e.a.group !== e.b.group;
    if (cross && !(sel && (e.a.id === sel || e.b.id === sel))) continue;
    let alpha = e.mine ? (0.14 + 0.95 * e.depth) * e.light + 0.05 : 0.62 * e.light + 0.12;
    let width = mapBondWidth(e.depth) * wScale * (e.mine ? 1 : 0.55);
    if (sel) {
      const onPath = M.path.has(e.a.id) && M.path.has(e.b.id) && (e.a.parent === e.b.id || e.b.parent === e.a.id);
      if (onPath) { alpha = 1; width = Math.max(width, 1.6); }
      else if (e.a.id === sel || e.b.id === sel) alpha = Math.max(alpha, 0.55);
      else alpha *= 0.22;
    }
    if (team) alpha *= 0.22;
    // 線は内側の人から外側へ伸びる
    const p = e.a.hop <= e.b.hop ? e.a : e.b, q = p === e.a ? e.b : e.a;
    ctx.strokeStyle = bmRgba(e.color, Math.min(1, alpha));
    ctx.lineWidth = Math.max(0.5, width);
    ctx.beginPath();
    ctx.moveTo(X(p.x), Y(p.y));
    ctx.lineTo(X(p.x + (q.x - p.x) * g), Y(p.y + (q.y - p.y) * g));
    ctx.stroke();
  }

  const labels = [], icons = [];
  const zoom = Math.max(0.42, Math.min(1.35, s));
  for (const n of M.nodes.values()) {
    if (!mapNodeShown(n)) continue;
    const g = M.replay ? 1 : grow(n.born, 500);
    if (!g) continue;
    const x = X(n.x), y = Y(n.y);
    const flash = M.replay ? 0 : 1 - Math.min(1, Math.max(0, (now - n.born) / 1400));
    if (flash > 0) busy = true;
    if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue;
    const r = Math.max(2.4, mapKind(n.hop).r * zoom) * g;
    const dim = (sel && sel !== n.id && !M.path.has(n.id)) || (team && n.hop && !team.has(n.id)) ? 0.35 : 1;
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
      const img = mapEmblemImage(socialEmblem(M.store, c));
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
    if (n.hop < 2) icons.push([x - r, y - r, x + r, y + r, n]);
    if (g === 1 && (n.hop < 2 || s > 0.95 || sel === n.id || (team && team.has(n.id)))) labels.push({ n, x, y: y + r + 3, r, dim });
  }

  // 帯の数字 = 対戦したことのある組の数
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const [b, k] of shownBridges) {
    const x = X(b.mid[0]), y = Y(b.mid[1]), r = s < 0.6 ? 7.5 : 10;
    ctx.globalAlpha = k;
    ctx.fillStyle = bmCss('panel-bg'); ctx.strokeStyle = bmCss(b.color); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = bmCss('white'); ctx.font = `800 ${s < 0.6 ? 9 : 12}px ${MAP_FONT}`;
    ctx.fillText(String(b.edges.length), x, y + 0.5);
    ctx.globalAlpha = 1;
    icons.push([x - r, y - r, x + r, y + r, null]);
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
    // 下・上・右・左の順に、ほかの人のアイコンやほかの名前に重ならない所へ置く。どこにも置けなければ省く（拡大すると出る）
    const tw = ctx.measureText(name).width, hit = (q, b) => q[0] < b[2] && b[0] < q[2] && q[1] < b[3] && b[1] < q[3];
    let at = null, box = null;
    for (const [x, y] of [[l.x, l.y], [l.x, l.y - l.r * 2 - 6 - size], [l.x + l.r + 4 + tw / 2, l.y - l.r - 3 - size / 2], [l.x - l.r - 4 - tw / 2, l.y - l.r - 3 - size / 2]]) {
      const b = [x - tw / 2 - 2, y, x + tw / 2 + 2, y + size + 3];
      const free = !placed.some((q) => hit(q, b)) && !icons.some((q) => q[4] !== l.n && hit(q, b));
      if (free || (!at && (!l.n.hop || l.n.id === sel))) { at = [x, y]; box = b; }
      if (free) break;
    }
    if (!at) continue;
    placed.push(box);
    ctx.globalAlpha = l.dim;
    ctx.strokeStyle = bmRgba('panel-bg-deep', 0.9); ctx.lineWidth = 3;
    ctx.strokeText(name, at[0], at[1]);
    ctx.fillStyle = l.n.hop ? bmCss(l.n.hop === 1 ? 'slate-100' : 'slate-300') : bmCss('amber-400');
    ctx.fillText(name, at[0], at[1]);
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
  line(tx('social.record', { n: c.stats.matches, w: c.stats.wins, k: c.stats.kills }));
  if (withHead) line(tx('social.updated', { date: c.updated.replace(/-/g, '.') }), 'dim');
  return rows.join('');
}
// 相手のエンブレムを隠す／戻すボタン（マップの詳細とリストで共通）
function emblemHideButton(id) {
  const st = communityMap.store;
  if (id === st.meId) return '';
  return `<button type="button" class="menu-area-btn community-hide" data-hide-emblem="${id}">${socialEsc(st.hiddenEmblems.includes(id) ? tx('social.emblem_show') : tx('social.emblem_hide'))}</button>`;
}
function toggleCommunityEmblem(id) {
  const st = communityMap.store;
  setSocialEmblemHidden(st, id, !st.hiddenEmblems.includes(id));
  if (socialSelf && st === socialSelf.store) saveSocialData();
  if (communityMap.selected) selectMapNode(communityMap.selected);
  communityMap.dirty = true;
  renderCommunityList();
}
function selectMapNode(id) {
  const M = communityMap, box = document.getElementById('communityDetail');
  const n = id ? M.nodes.get(id) : null, c = n ? M.store.cards[id] : null;
  M.selected = c ? id : null; M.bridge = null; M.path = new Set(); M.dirty = true;
  box.hidden = !c;
  document.getElementById('communityLegend').hidden = Boolean(c);
  if (!c) { resizeCommunityMap(); return; }
  for (let p = id; p; p = M.nodes.get(p) && M.nodes.get(p).parent) M.path.add(p);
  box.innerHTML = `<div class="community-who">${pilotEmblemSvg(socialEmblem(M.store, c), 'community-emblem')}<div><div class="community-name">${socialEsc(n.hop ? pilotDisplayName(c.name, 'pilot') : (cleanPilotName(c.name) || tx('social.you')))}</div><div class="community-mech">${socialEsc(pilotDisplayName(c.mech, 'mech'))}</div></div></div>${communityDetailRows(id)}${snsChipsHtml(id)}${recordButtonHtml(id)}${emblemHideButton(id)}${banButtonHtml(id)}`;
  resizeCommunityMap();
}

// 帯をタップしたときの詳細: どの集団とどの集団か、誰と誰が対戦したか
function selectMapBridge(b) {
  const M = communityMap, box = document.getElementById('communityDetail');
  selectMapNode(null);
  if (!b) return;
  M.bridge = b;
  document.getElementById('communityLegend').hidden = true;
  const name = (n) => { const c = M.store.cards[n.id]; return c ? pilotDisplayName(c.name, 'pilot') : '?'; };
  const rel = (e) => (e.color === 'red-400' ? 'rival' : e.rel);   // 他人どうしは、どちらから見ても同じ呼び方にする
  const list = b.edges.slice().sort((x, y) => y.depth - x.depth), top = list.slice(0, 5);
  box.innerHTML = `<div class="community-bridge-title">${socialEsc(mapGroupName(b.a))}<span style="color:${bmCss(b.color)}">⇄</span>${socialEsc(mapGroupName(b.b))}</div>` +
    `<div class="community-line dim">${socialEsc(tx('social.bridge_count', { n: list.length }))}</div>` +
    top.map((e) => { const [p, q] = e.a.group === b.a ? [e.a, e.b] : [e.b, e.a]; return `<div class="community-pair"><span>${socialEsc(name(p))}</span>${bondLineHtml(M.store.contacts[e.key], e.rel)}<span>${socialEsc(name(q))}</span><i style="color:${bmCss(e.color)}">${socialEsc(mapRelationName(rel(e)))}</i></div>`; }).join('') +
    (list.length > top.length ? `<div class="community-line dim">${socialEsc(tx('social.bridge_more', { n: list.length - top.length }))}</div>` : '');
  box.hidden = false;
  resizeCommunityMap();   // 詳細に隠れないよう、地図を上へ寄せる
}

// ---------------------------------------------------------------- 開く・閉じる・指の操作
function resizeCommunityMap() {
  const M = communityMap, cv = document.getElementById('communityCanvas');
  if (!M.open) return;
  const ov = document.getElementById('communityOverlay');   // リスト表示中は canvas が隠れて大きさが 0 になるので、画面全体の方で測る
  M.w = ov.clientWidth; M.h = ov.clientHeight; M.dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(M.w * M.dpr); cv.height = Math.round(M.h * M.dpr);
  M.padTop = document.getElementById('communityHead').offsetHeight - 6;
  // 横画面ではボタンが右側に寄るので、その分は横に空ける
  const foot = document.getElementById('communityFoot'), side = foot.offsetWidth < M.w * 0.8;
  M.padBottom = side ? 10 : foot.offsetHeight - 6;
  M.padRight = side ? foot.offsetWidth : 0;
  const list = document.getElementById('communityListPanel').style;
  list.top = M.padTop + 'px'; list.right = M.padRight + 'px'; list.bottom = (side ? 0 : M.padBottom) + 'px';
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
  document.getElementById('communityOverlay').addEventListener('click', (e) => { const b = e.target.closest('[data-hide-emblem]'); if (b) toggleCommunityEmblem(b.dataset.hideEmblem); });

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
    if (best) { selectMapNode(best === M.selected ? null : best); return; }
    // 人に当たらなければ、帯
    let band = null, bb = 20;
    for (const b of M.bridges) for (const q of b.pts) {
      const d = Math.hypot((q[0] - M.cam.x) * M.cam.s + M.w / 2 - e.offsetX, (q[1] - M.cam.y) * M.cam.s + M.h / 2 - e.offsetY);
      if (d < bb) { bb = d; band = b; }
    }
    selectMapBridge(band === M.bridge ? null : band);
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
