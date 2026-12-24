// ============================================================================
// 24-social-demo.js
// コミュニティマップの試作用: 架空のプレイヤー約500人の世界を作り、「対戦する」のたびに対戦と情報交換を再現する
//  - 1日に集まって 3〜10 試合を続けて遊ぶ（顔ぶれはほぼ同じ。ときどき途中で帰る人・来る人がいる）。絆の「会った日」が実際に近い増え方になる
//  - 交換とマージは本番と同じ関数（23-social-data.js）を通す。省いているのは署名だけ
//  - この端末の本物のデータ（socialSelf）には触らない。画面を読み直すと最初に戻る
//  - 対人VS とつないだら、このファイルごと削除する
// 主な定義: createSocialDemo（{ store, date, playMatch(), playDay() } を返す）
// ============================================================================
'use strict';

function createSocialDemo(seed = 20261223) {
  let s = seed | 0;
  const rnd = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const hash01 = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
  const HEAD = ['クロ', 'ハヤ', 'ミナ', 'レン', 'ソラ', 'カイ', 'シノ', 'ユキ', 'アオ', 'トラ', 'ナギ', 'リク', 'セナ', 'ホタル', 'ツバメ', 'イブキ', 'ギン', 'スバル', 'マコト', 'ヒナ', 'Rook', 'Nox', 'Vega', 'Kite', 'Ash', 'Mira', 'Jin', 'Sable'];
  const TAIL = ['', '', '', '丸', 'ノ介', '99', '07', 'X', '改', 'ちゃん', '先輩', '_jp', '兄', '姫', '零'];
  const MECH = ['鉄鴉', '白夜', '残響', '灰被り', '雷丘', '孤月', '聖骸', '黒曜', '遠雷', '無銘', 'GRIEF', 'HALO', 'ORISON', 'VESPER', 'CINDER', 'REQUIEM'];
  const day0 = Date.UTC(2026, 0, 10);
  let day = 0;
  const iso = (d) => new Date(day0 + d * 86400000).toISOString().slice(0, 10);

  const world = createSocialStore();
  const people = [], groups = [];
  const addPerson = (group) => {
    const id = 'demo-' + String(people.length).padStart(4, '0');
    const matches = ri(4, 260), wins = Math.round(matches * (0.3 + rnd() * 0.4));
    world.cards[id] = { id, name: pick(HEAD) + pick(TAIL), mech: pick(MECH), emblem: rnd() < 0.55 ? encodeEmblem(makeRandomEmblem(rnd)) : ri(0, PILOT_EMBLEMS.length - 1), rev: matches + 1, relay: true, updated: iso(-ri(0, 90)),
      stats: { matches, wins, kills: Math.round(matches * (1 + rnd() * 3)) } };
    people.push(id); group.push(id);
  };
  const link = (x, y, strong) => {
    const key = socialPairKey(x, y);
    if (x === y || world.contacts[key]) return;
    const n = strong ? ri(6, 90) : ri(1, 9), style = rnd(), skill = 0.15 + rnd() * 0.7;
    const allyRate = style < 0.4 ? 0.85 : style < 0.75 ? 0.12 : 0.5;
    const rec = { a: x < y ? x : y, b: x < y ? y : x, last: iso(-ri(0, strong ? 60 : 200)).slice(0, 7) };
    for (const k of SOCIAL_COUNT_KEYS) rec[k] = 0;
    for (let i = 0; i < n; i++) {
      if (rnd() < 0.2) { rec.ffa++; if (rnd() < skill) rec.ffaA++; else rec.ffaB++; }
      else if (rnd() < allyRate) { rec.ally++; if (rnd() < 0.5) rec.allyWin++; }
      else { rec.enemy++; if (rnd() < skill) rec.winA++; else rec.winB++; }
    }
    rec.killA = ri(0, n); rec.killB = ri(0, n); rec.observe = ri(0, Math.ceil(n / 6));
    rec.days = Math.max(1, Math.round(n / ri(4, 9)));
    world.contacts[key] = rec;
  };
  for (let g = 0; g < 36; g++) {
    const group = [];
    for (let i = 0, n = ri(6, 22); i < n; i++) addPerson(group);
    // 仲間内: 全員がどこかでつながり、中心の数人に集まりやすい
    for (let i = 1; i < group.length; i++) {
      link(group[i], group[Math.floor(rnd() * rnd() * i)], rnd() < 0.7);
      for (let k = ri(1, 4); k > 0; k--) link(group[i], group[Math.floor(rnd() * i)], rnd() < 0.4);
    }
    // 仲間どうしの橋渡し
    if (g > 0) for (let k = ri(2, 6); k > 0; k--) link(pick(group), pick(groups[Math.max(0, g - ri(1, 6))]), rnd() < 0.3);
    groups.push(group);
  }

  // SNS: 6割ほどの人が1〜3種類を公開している（架空のID。画面からは開けない）
  const kinds = Object.keys(SNS_SERVICES);
  for (const id of people) {
    if (hash01(id + 'sns') > 0.6) continue;
    const links = {}, base = 'demo_' + id.slice(5);
    for (let i = 0, n = 1 + Math.floor(hash01(id + 'n') * 3); i < n; i++) { const k = kinds[Math.floor(hash01(id + 'k' + i) * kinds.length)]; links[k] = k === 'bluesky' ? base.replace('_', '-') + '.example' : base; }
    world.sns[id] = { id, links, rev: 1, updated: iso(0) };
  }

  // 戦績の公開分（架空）。渡す直前に、その時点のカードの数字に合わせて作る
  const IDOLS = ['シオン', 'ハル', 'リラ', 'ユズ', 'ORCA', 'ミオ'];
  const makeProfile = (id) => {
    let h = Math.floor(hash01(id + 'rec') * 2147483646) + 1;
    const r = () => { h = (h * 16807) % 2147483647; return h / 2147483647; }, c = world.cards[id];
    world.profiles[id] = recordProfile(id, makeDemoRecord(r, c.stats.matches, c.stats.wins, c.stats.kills), makeDemoAssembly(r), IDOLS[Math.floor(r() * IDOLS.length)], c.rev, c.updated);
  };

  const ME = 'demo-me';
  const prof = getPilotProfile() || { pilot: '', mech: '', emblem: 0 };
  world.cards[ME] = { id: ME, name: prof.pilot, mech: prof.mech, emblem: prof.emblem, rev: 1, relay: true, updated: iso(0), stats: { matches: 0, wins: 0, kills: 0 } };
  const store = createSocialStore(ME);
  store.cards[ME] = world.cards[ME];
  store.first[ME] = iso(0);
  const met = new Map();   // 会った回数

  const neighbours = (id) => Object.values(world.contacts).filter((r) => r.a === id || r.b === id).map((r) => socialPairOther(r, id));

  const allowed = (id) => !store.blocked.includes(id);   // 消した相手とは対戦しない
  function chooseParty() {
    if (![...met.keys()].some(allowed)) return [groups[2].find(allowed) || people.find(allowed)];
    const size = Math.min(6, ri(1, 6));
    const regulars = [...met.keys()].filter(allowed).sort((x, y) => met.get(y) - met.get(x) || (x < y ? -1 : 1));
    const party = new Set();
    // 新しい人: たいていは友人の友人。たまに、まったく別の集まりの人
    const newcomers = rnd() < 0.55 ? 1 : 0;
    for (let i = 0; i < newcomers; i++) {
      const pool = rnd() < 0.3 ? people : neighbours(pick(regulars));
      const cand = pool.filter((id) => id !== ME && !met.has(id) && allowed(id));
      if (cand.length) party.add(pick(cand));
    }
    for (let guard = 0; party.size < size && guard < 40; guard++) party.add(regulars[Math.floor(rnd() * rnd() * rnd() * regulars.length)]);
    return [...party].slice(0, 6);
  }

  // p の人が知っている接触: 自分のものは全部、友人どうしのものは一部（会うたびに少しずつ詳しくなる）
  function knownBy(p) {
    const chance = 0.6 + 0.04 * ((met.get(p) || 1) - 1);
    return (r) => r.a === p || r.b === p || hash01(p + r.a + r.b) < chance;
  }

  let session = null;   // その日の集まり: { party, left: 残り試合数, played }
  function playMatch() {
    if (session) { session.party = session.party.filter(allowed); if (!session.party.length) session.left = 0; }
    if (!session || !session.left) {
      if (session) day += ri(1, 9);
      session = { party: chooseParty(), left: ri(3, 10), played: 0 };
    } else if (rnd() < 0.12) {
      // 途中で帰る人・来る人
      const p = session.party;
      if (p.length > 1 && rnd() < 0.5) p.splice(ri(0, p.length - 1), 1);
      else if (p.length < 6) { const come = [...met.keys()].filter((id) => !p.includes(id) && allowed(id)); if (come.length) p.push(pick(come)); }
    }
    session.left--; session.played++;
    const date = iso(day);
    const party = session.party.slice();
    let observer = null;
    if (party.length === 6 || (party.length >= 3 && rnd() < 0.25)) observer = party.splice(ri(0, party.length - 1), 1)[0];   // 観戦は交代で
    const ids = [ME, ...party];
    const mode = ids.length >= 3 && rnd() < 0.3 ? 'FFA' : 'TEAM';
    const order = ids.map((id) => ({ id, r: rnd() })).sort((x, y) => x.r - y.r).map((x) => x.id);
    // いつも組む人・いつも敵になる人・どちらにもなる人がいる
    const myTeam = ri(0, 1), habit = (id) => { const v = hash01(id + 'team'); return v < 0.42 ? 0.88 : v < 0.8 ? 0.1 : 0.5; };
    const players = order.map((id, i) => ({ id, team: id === ME ? myTeam : (rnd() < habit(id) ? myTeam : 1 - myTeam), rank: i + 1, kills: {} }));
    if (players.every((p) => p.team === myTeam)) players.find((p) => p.id !== ME).team = 1 - myTeam;
    for (const p of players) for (const q of players) if (p !== q && (mode === 'FFA' || p.team !== q.team)) p.kills[q.id] = ri(0, 3);
    recordSocialMatch(world, { date, mode, winTeam: mode === 'FFA' ? null : ri(0, 1), players, observer });
    const others = observer ? [...party, observer] : party;
    for (const id of others) met.set(id, (met.get(id) || 0) + 1);
    // 全員からリストを受け取ってマージする
    others.forEach(makeProfile);
    const got = others.map((id) => buildSocialPackage(world, id, knownBy(id)));
    for (const pkg of got) mergeSocialPackage(store, pkg, date);
    for (const pkg of got) mergeSocialPackage(store, openSocialBridges(store, pkg), date);   // 友人の友人どうしの橋
    return { date, mode, others, observer, nth: session.played };
  }
  // その日の残り（なければ次に集まる日）を最後まで遊ぶ
  function playDay() {
    const others = new Set(), fought = new Set();
    let n = 0, r;
    do {
      r = playMatch(); n++;
      for (const id of r.others) { others.add(id); if (id !== r.observer) fought.add(id); }
    } while (session.left);
    return { date: r.date, others: [...others], observers: [...others].filter((id) => !fought.has(id)), matches: n };
  }

  return { store, playMatch, playDay, get date() { return iso(day); } };
}
