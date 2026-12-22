// ============================================================================
// 23-social-data.js
// ソーシャル機能の土台（サーバーなし・インターネットなし。対戦した端末どうしでリストを交換してマージする）
//  - プレイヤーID: 端末で作った鍵（ECDSA P-256）の公開鍵のハッシュ。カードには本人の署名を付け、中継した人が書き換えられないようにする
//  - カード: 名前・機体名・エンブレム・戦績。新旧は更新番号 rev で決める（端末の時計はずれるので、日付は表示専用）
//  - 接触記録: 2人の組ごとの回数だけを持つ。関係（戦友・ライバルなど）と絆は、表示のときに回数から計算する（あとから基準を変えられる）
//  - 広がる範囲: 直接会った人のカードまでを渡す。その先は「誰と誰がつながっているか」だけの薄い記録（t: 1。名前も内訳もなし）
//  - first（自分が初めて観測した日）はこの端末だけの値。ほかの人には渡さない。あとから復元できないので最初から記録する
//  - DOM には触らない。UE5 へ移すときも同じ形で読めるよう、保存も通信も素の JSON
//  - 対人VS との接続（試合前後の交換と、接触記録への両者の署名）は未実装
// 主な定義: createSocialStore, recordSocialMatch, buildSocialPackage, verifySocialPackage, mergeSocialPackage,
//           socialBondValue, socialBondLevel, socialRelation, socialGraph, ensureSocialIdentity, exportSocialData, importSocialData
// ============================================================================
'use strict';

const SOCIAL_STORAGE_KEY = 'bm.social.v1';
const SOCIAL_LIMITS = { cards: 1000, contacts: 6000, edgesPerPlayer: 20 };
// 絆の重みとレベルの境目（保存しているのは回数だけなので、ここを変えると過去の記録にもそのまま効く）
const SOCIAL_BOND_WEIGHTS = { battle: 2, light: 1, day: 5 };
const SOCIAL_BOND_LEVELS = [1, 20, 60, 150, 300];
// 関係の判定: 判定に必要な試合数、友軍・敵の偏り、互角とみなす勝率の幅、フリーフォーオールの重み
const SOCIAL_RELATION_RULE = { minMatches: 5, share: 0.65, evenLow: 0.35, evenHigh: 0.65, ffaWeight: 0.5 };
const SOCIAL_COUNT_KEYS = ['ally', 'allyWin', 'enemy', 'winA', 'winB', 'ffa', 'ffaA', 'ffaB', 'killA', 'killB', 'observe', 'days'];
const SOCIAL_STAT_KEYS = ['matches', 'wins', 'losses', 'kills', 'deaths'];

function createSocialStore(meId = null) {
  return { v: 1, meId, cards: {}, contacts: {}, first: {}, blocked: [] };
}

// 2人の組のキー。ID の小さい方を a、大きい方を b とする（どの端末でも同じ向きになる）
function socialPairKey(x, y) { return x < y ? x + '|' + y : y + '|' + x; }
function socialPairOther(rec, id) { return rec.a === id ? rec.b : rec.a; }

// ---------------------------------------------------------------- 絆と関係
function socialMatchCount(rec) { return rec.ally + rec.enemy + rec.ffa; }
function socialBondValue(rec) {
  if (rec.t) return SOCIAL_BOND_LEVELS[Math.max(0, rec.lv - 1)];
  const w = SOCIAL_BOND_WEIGHTS;
  return w.battle * (rec.ally + rec.enemy) + w.light * (rec.ffa + rec.observe) + w.day * rec.days;
}
function socialBondLevel(rec) {
  if (rec.t) return rec.lv;
  const v = socialBondValue(rec);
  let lv = 0;
  for (const need of SOCIAL_BOND_LEVELS) if (v >= need) lv++;
  return Math.max(1, lv);
}
// viewId から見た関係: 'comrade' 戦友 / 'rival' ライバル / 'nemesis' 天敵 / 'prey' 得意な相手 / 'mixed' 腐れ縁 / 'acquaintance' 顔見知り / 'unknown'（薄い記録）
function socialRelation(rec, viewId) {
  if (rec.t) return 'unknown';
  const r = SOCIAL_RELATION_RULE;
  if (socialMatchCount(rec) < r.minMatches) return 'acquaintance';
  const enemy = rec.enemy + rec.ffa * r.ffaWeight;
  const share = rec.ally / (rec.ally + enemy);
  if (share >= r.share) return 'comrade';
  if (1 - share < r.share) return 'mixed';
  const a = rec.winA + rec.ffaA * r.ffaWeight, b = rec.winB + rec.ffaB * r.ffaWeight;
  const rateA = a + b > 0 ? a / (a + b) : 0.5;
  const rate = viewId === rec.b ? 1 - rateA : rateA;
  if (rate < r.evenLow) return 'nemesis';
  if (rate > r.evenHigh) return 'prey';
  return 'rival';
}

// ---------------------------------------------------------------- 試合の結果を記録する
// match: { date: 'YYYY-MM-DD', mode: 'TEAM' | 'FFA', winTeam, players: [{ id, team, rank, kills: { 相手ID: 回数 } }], observer: ID | null }
// rank は小さいほど上位。全端末が同じ結果から同じ値を計算する。組の「会った日」は、その日の最初の試合でだけ増える
function recordSocialMatch(store, match) {
  const month = match.date.slice(0, 7);
  const touch = (x, y) => {
    const key = socialPairKey(x, y);
    let rec = store.contacts[key];
    if (!rec || rec.t) {
      rec = { a: x < y ? x : y, b: x < y ? y : x, last: month, dayTag: '' };
      for (const k of SOCIAL_COUNT_KEYS) rec[k] = 0;
      store.contacts[key] = rec;
    }
    if (rec.dayTag !== match.date) { rec.days++; rec.dayTag = match.date; }
    if (month > rec.last) rec.last = month;
    if (!store.first[key]) store.first[key] = match.date;
    return rec;
  };
  const ps = match.players;
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const rec = touch(ps[i].id, ps[j].id);
      const pa = rec.a === ps[i].id ? ps[i] : ps[j], pb = pa === ps[i] ? ps[j] : ps[i];
      rec.killA += (pa.kills && pa.kills[pb.id]) || 0;
      rec.killB += (pb.kills && pb.kills[pa.id]) || 0;
      if (match.mode === 'FFA') {
        rec.ffa++;
        if (pa.rank < pb.rank) rec.ffaA++; else if (pb.rank < pa.rank) rec.ffaB++;
      } else if (pa.team === pb.team) {
        rec.ally++;
        if (match.winTeam === pa.team) rec.allyWin++;
      } else {
        rec.enemy++;
        if (match.winTeam === pa.team) rec.winA++; else if (match.winTeam === pb.team) rec.winB++;
      }
    }
    if (match.observer) touch(ps[i].id, match.observer).observe++;
  }
  // 戦績（オブザーバーは変わらない）
  for (const p of ps) {
    const card = store.cards[p.id];
    if (!card) continue;
    const s = card.stats;
    s.matches++;
    const won = match.mode === 'FFA' ? p.rank === 1 : match.winTeam === p.team;
    const lost = match.mode === 'FFA' ? p.rank !== 1 : (match.winTeam != null && match.winTeam !== p.team);
    if (won) s.wins++; else if (lost) s.losses++;
    for (const q of ps) {
      if (q === p) continue;
      s.kills += (p.kills && p.kills[q.id]) || 0;
      s.deaths += (q.kills && q.kills[p.id]) || 0;
    }
    card.rev++;
    card.updated = match.date;
    delete card.sig;   // 中身が変わったので署名し直しが必要
  }
}

// ---------------------------------------------------------------- 交換: 渡すデータを作る
// fromId の人が渡す内容。カードは本人と直接会った人だけ。その先は薄い記録だけにする
function buildSocialPackage(store, fromId, edgeFilter = null) {
  const blocked = new Set(store.blocked);
  // relay: false（自分を他人に広めない）の人は、カードも接触も第三者へ渡さない
  const hidden = (id) => id !== fromId && (blocked.has(id) || (store.cards[id] && store.cards[id].relay === false));
  const direct = new Set([fromId]);
  const recs = [];
  for (const rec of Object.values(store.contacts)) {
    if (hidden(rec.a) || hidden(rec.b)) continue;
    recs.push(rec);
    if (!rec.t && (rec.a === fromId || rec.b === fromId)) direct.add(socialPairOther(rec, fromId));
  }
  // 1人あたり絆の深い順に上位だけ（どちらか一方の上位に入っていれば渡す）
  recs.sort((x, y) => socialBondValue(y) - socialBondValue(x));
  const used = Object.create(null);
  const contacts = [];
  for (const rec of recs) {
    if (edgeFilter && !edgeFilter(rec)) continue;
    const na = used[rec.a] || 0, nb = used[rec.b] || 0;
    if (na >= SOCIAL_LIMITS.edgesPerPlayer && nb >= SOCIAL_LIMITS.edgesPerPlayer) continue;
    used[rec.a] = na + 1; used[rec.b] = nb + 1;
    if (!rec.t && direct.has(rec.a) && direct.has(rec.b)) {
      const full = Object.assign({}, rec);
      delete full.dayTag;   // 日まで分かる値は渡さない（渡すのは月まで）
      contacts.push(full);
    } else {
      contacts.push({ t: 1, a: rec.a, b: rec.b, lv: socialBondLevel(rec), last: rec.last });
    }
  }
  const cards = [];
  for (const id of direct) if (store.cards[id] && !hidden(id)) cards.push(JSON.parse(JSON.stringify(store.cards[id])));
  return { v: 1, from: fromId, cards, contacts };
}

// ---------------------------------------------------------------- 交換: 受け取ったデータを確かめてマージする
const SOCIAL_ID_RE = /^[A-Za-z0-9_-]{4,32}$/;
const SOCIAL_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const SOCIAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function isSocialCount(n) { return Number.isInteger(n) && n >= 0 && n < 1e7; }

// ほかの端末から来た値はそのまま信用しない。形が合わないものは捨てる
function cleanSocialCard(c) {
  if (!c || !SOCIAL_ID_RE.test(c.id) || !Number.isInteger(c.rev) || c.rev < 0) return null;
  if (typeof c.name !== 'string' || typeof c.mech !== 'string' || !isValidPilotName(c.name) || !isValidPilotName(c.mech)) return null;
  if (!Number.isInteger(c.emblem) || c.emblem < 0 || c.emblem >= PILOT_EMBLEMS.length) return null;
  if (!SOCIAL_DATE_RE.test(c.updated) || !c.stats || !SOCIAL_STAT_KEYS.every((k) => isSocialCount(c.stats[k]))) return null;
  const out = { id: c.id, name: cleanPilotName(c.name), mech: cleanPilotName(c.mech), emblem: c.emblem, stats: {}, rev: c.rev, updated: c.updated, relay: c.relay !== false };
  for (const k of SOCIAL_STAT_KEYS) out.stats[k] = c.stats[k];
  if (typeof c.pub === 'string' && c.pub.length <= 120) out.pub = c.pub;
  if (typeof c.sig === 'string' && c.sig.length <= 120) out.sig = c.sig;
  return out;
}
function cleanSocialContact(r) {
  if (!r || !SOCIAL_ID_RE.test(r.a) || !SOCIAL_ID_RE.test(r.b) || !(r.a < r.b) || !SOCIAL_MONTH_RE.test(r.last)) return null;
  if (r.t) {
    if (!Number.isInteger(r.lv) || r.lv < 1 || r.lv > SOCIAL_BOND_LEVELS.length) return null;
    return { t: 1, a: r.a, b: r.b, lv: r.lv, last: r.last };
  }
  if (!SOCIAL_COUNT_KEYS.every((k) => isSocialCount(r[k]))) return null;
  const out = { a: r.a, b: r.b, last: r.last };
  for (const k of SOCIAL_COUNT_KEYS) out[k] = r[k];
  for (const k of ['sigA', 'sigB']) if (typeof r[k] === 'string' && r[k].length <= 120) out[k] = r[k];
  return out;
}

// 新しい方を残す。戻り値: { cards, contacts } 新しく増えた・更新した件数
function mergeSocialPackage(store, pkg, date) {
  const result = { cards: 0, contacts: 0 };
  if (!pkg || pkg.v !== 1 || !Array.isArray(pkg.cards) || !Array.isArray(pkg.contacts)) return result;
  const blocked = new Set(store.blocked);
  let nCards = Object.keys(store.cards).length, nContacts = Object.keys(store.contacts).length;
  for (const raw of pkg.cards.slice(0, SOCIAL_LIMITS.cards)) {
    const c = cleanSocialCard(raw);
    if (!c || c.id === store.meId || blocked.has(c.id)) continue;   // 自分のカードは自分の端末が正本
    const cur = store.cards[c.id];
    if (cur ? c.rev <= cur.rev : nCards >= SOCIAL_LIMITS.cards) continue;
    if (!cur) nCards++;
    store.cards[c.id] = c;
    if (!store.first[c.id]) store.first[c.id] = date;
    result.cards++;
  }
  for (const raw of pkg.contacts.slice(0, SOCIAL_LIMITS.contacts)) {
    const r = cleanSocialContact(raw);
    if (!r || blocked.has(r.a) || blocked.has(r.b)) continue;
    const key = socialPairKey(r.a, r.b), cur = store.contacts[key];
    if (cur) {
      // 詳しい記録は薄い記録より優先。同じ種類どうしなら、回数（薄い記録は絆のレベル）が多い方。回数は増える一方なので二重に数えない
      if (!cur.t && r.t) continue;
      if (cur.t === r.t) {
        const v = (x) => (x.t ? x.lv : socialMatchCount(x) + x.observe);
        if (v(r) < v(cur) || (v(r) === v(cur) && r.last <= cur.last)) continue;
      }
    } else if (nContacts >= SOCIAL_LIMITS.contacts) continue;
    else nContacts++;
    if (cur && cur.dayTag) r.dayTag = cur.dayTag;
    store.contacts[key] = r;
    if (!store.first[key]) store.first[key] = date;
    for (const id of [r.a, r.b]) if (!store.first[id]) store.first[id] = date;
    result.contacts++;
  }
  return result;
}

// ---------------------------------------------------------------- 自分を中心にしたつながり
// 戻り値: { hop: Map(id → 自分から何本目か), adj: Map(id → [{ id, rec }]), parent: Map(id → 1つ内側の人), maxHop }
function socialGraph(store) {
  const adj = new Map();
  const add = (x, y, rec) => { if (!adj.has(x)) adj.set(x, []); adj.get(x).push({ id: y, rec }); };
  const blocked = new Set(store.blocked);
  for (const rec of Object.values(store.contacts)) {
    if (blocked.has(rec.a) || blocked.has(rec.b)) continue;
    add(rec.a, rec.b, rec); add(rec.b, rec.a, rec);
  }
  const hop = new Map([[store.meId, 0]]), parent = new Map();
  let frontier = [store.meId], maxHop = 0;
  while (frontier.length) {
    const next = [];
    for (const id of frontier) {
      for (const e of adj.get(id) || []) {
        if (!hop.has(e.id)) { hop.set(e.id, hop.get(id) + 1); next.push(e.id); }
      }
    }
    // 1つ内側の人のうち、絆が最も深い人の下に置く
    for (const id of next) {
      let best = null, bv = -1;
      for (const e of adj.get(id)) {
        if (hop.get(e.id) !== hop.get(id) - 1) continue;
        const v = socialBondValue(e.rec);
        if (v > bv) { bv = v; best = e.id; }
      }
      parent.set(id, best);
    }
    if (next.length) maxHop++;
    frontier = next;
  }
  return { hop, adj, parent, maxHop };
}

// ---------------------------------------------------------------- 署名（ECDSA P-256 / SHA-256。UE5 側でも検証できる標準の形式）
const SOCIAL_SIGN_ALG = { name: 'ECDSA', hash: 'SHA-256' };
const SOCIAL_KEY_ALG = { name: 'ECDSA', namedCurve: 'P-256' };
function socialB64(buf) {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function socialUnB64(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
async function socialIdOf(pub) {
  return socialB64(await crypto.subtle.digest('SHA-256', socialUnB64(pub))).slice(0, 22);
}
// 署名する文字列。項目の順番を固定する（JSON のキーの並びに左右されないようにする）
function socialCardText(c) {
  return JSON.stringify(['card', 1, c.id, c.pub, c.name, c.mech, c.emblem, ...SOCIAL_STAT_KEYS.map((k) => c.stats[k]), c.rev, c.updated, c.relay !== false]);
}
function socialContactText(r) {
  return JSON.stringify(['contact', 1, r.a, r.b, ...SOCIAL_COUNT_KEYS.map((k) => r[k]), r.last]);
}
async function socialSign(text, privJwk) {
  const key = await crypto.subtle.importKey('jwk', privJwk, SOCIAL_KEY_ALG, false, ['sign']);
  return socialB64(await crypto.subtle.sign(SOCIAL_SIGN_ALG, key, new TextEncoder().encode(text)));
}
async function socialVerify(text, sig, pub) {
  try {
    const key = await crypto.subtle.importKey('raw', socialUnB64(pub), SOCIAL_KEY_ALG, false, ['verify']);
    return await crypto.subtle.verify(SOCIAL_SIGN_ALG, key, socialUnB64(sig), new TextEncoder().encode(text));
  } catch (_) { return false; }
}
// 署名の合わないカード・詳しい接触記録を取り除く。対戦で受け取ったデータは、必ずこれを通してからマージする
// 薄い記録は署名を持たない（名前も戦績も含まないので、点と線の見た目にしか影響しない）
async function verifySocialPackage(store, pkg) {
  const out = { v: 1, from: pkg && pkg.from, cards: [], contacts: [] };
  if (!pkg || pkg.v !== 1 || !Array.isArray(pkg.cards) || !Array.isArray(pkg.contacts)) return out;
  const pubs = Object.create(null);
  for (const c of Object.values(store.cards)) if (c.pub) pubs[c.id] = c.pub;
  for (const raw of pkg.cards.slice(0, SOCIAL_LIMITS.cards)) {
    const c = cleanSocialCard(raw);
    if (!c || !c.pub || !c.sig) continue;
    let ok = false;
    try { ok = (await socialIdOf(c.pub)) === c.id && await socialVerify(socialCardText(c), c.sig, c.pub); } catch (_) {}
    if (ok) { out.cards.push(c); pubs[c.id] = c.pub; }
  }
  for (const raw of pkg.contacts.slice(0, SOCIAL_LIMITS.contacts)) {
    const r = cleanSocialContact(raw);
    if (!r) continue;
    if (r.t) { out.contacts.push(r); continue; }
    if (!r.sigA || !r.sigB || !pubs[r.a] || !pubs[r.b]) continue;
    const text = socialContactText(r);
    if (await socialVerify(text, r.sigA, pubs[r.a]) && await socialVerify(text, r.sigB, pubs[r.b])) out.contacts.push(r);
  }
  return out;
}

// ---------------------------------------------------------------- この端末のデータ（本物。試作のダミーとは別）
let socialSelf = null;   // { store, priv }
function socialToday() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function saveSocialData() {
  if (!socialSelf) return false;
  try { localStorage.setItem(SOCIAL_STORAGE_KEY, exportSocialData()); return true; } catch (_) { return false; }
}
// 引き継ぎ用の書き出し。本人の鍵を含むので、ほかの人に渡してはいけない
function exportSocialData() {
  return socialSelf ? JSON.stringify({ kind: 'bm-social', v: 1, priv: socialSelf.priv, store: socialSelf.store }) : '';
}
async function parseSocialData(text) {
  const d = JSON.parse(text);
  if (!d || d.kind !== 'bm-social' || d.v !== 1 || !d.priv || !d.store || !SOCIAL_ID_RE.test(d.store.meId)) throw new Error('social data: bad format');
  const me = d.store.cards && d.store.cards[d.store.meId];
  if (!me || !me.pub || (await socialIdOf(me.pub)) !== d.store.meId) throw new Error('social data: bad owner');
  if (!(await socialVerify('check', await socialSign('check', d.priv), me.pub))) throw new Error('social data: bad key');
  const store = createSocialStore(d.store.meId);
  for (const c of Object.values(d.store.cards)) { const x = cleanSocialCard(c); if (x) store.cards[x.id] = x; }
  for (const [key, r] of Object.entries(d.store.contacts || {})) {
    const x = cleanSocialContact(r);
    if (!x) continue;
    if (typeof r.dayTag === 'string' && SOCIAL_DATE_RE.test(r.dayTag)) x.dayTag = r.dayTag;
    store.contacts[socialPairKey(x.a, x.b)] = x;
  }
  for (const [k, v] of Object.entries(d.store.first || {})) if (SOCIAL_DATE_RE.test(v)) store.first[k] = v;
  if (Array.isArray(d.store.blocked)) store.blocked = d.store.blocked.filter((id) => SOCIAL_ID_RE.test(id));
  return { store, priv: d.priv };
}
async function importSocialData(text) {
  socialSelf = await parseSocialData(text);
  saveSocialData();
}
// 保存済みなら読み、なければ新しいIDを作る。暗号機能が使えない環境（http で開いたときなど）では何もしない
async function ensureSocialIdentity() {
  if (socialSelf) return socialSelf;
  if (!(window.crypto && crypto.subtle)) return null;
  let raw = null;
  try { raw = localStorage.getItem(SOCIAL_STORAGE_KEY); } catch (_) { return null; }
  if (raw) {
    // 読めないデータは上書きしない（IDは作り直せないため）
    try { socialSelf = await parseSocialData(raw); } catch (e) { console.warn('social data could not be read', e); return null; }
    return socialSelf;
  }
  const pair = await crypto.subtle.generateKey(SOCIAL_KEY_ALG, true, ['sign', 'verify']);
  const pub = socialB64(await crypto.subtle.exportKey('raw', pair.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const id = await socialIdOf(pub), today = socialToday();
  const store = createSocialStore(id);
  const p = getPilotProfile() || { pilot: '', mech: '', emblem: 0 };
  store.cards[id] = { id, pub, name: p.pilot, mech: p.mech, emblem: p.emblem, stats: { matches: 0, wins: 0, losses: 0, kills: 0, deaths: 0 }, rev: 1, updated: today, relay: true };
  store.first[id] = today;
  socialSelf = { store, priv: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d } };
  await refreshOwnSocialCard();
  return socialSelf;
}
// パイロット登録の内容を自分のカードに写し、変わっていれば更新番号を上げて署名し直す
async function refreshOwnSocialCard() {
  if (!socialSelf) return null;
  const c = socialSelf.store.cards[socialSelf.store.meId], p = getPilotProfile();
  if (p && (c.name !== p.pilot || c.mech !== p.mech || c.emblem !== p.emblem)) {
    c.name = p.pilot; c.mech = p.mech; c.emblem = p.emblem; c.rev++; c.updated = socialToday(); delete c.sig;
  }
  if (!c.sig) { c.sig = await socialSign(socialCardText(c), socialSelf.priv); saveSocialData(); }
  return c;
}
document.addEventListener('DOMContentLoaded', () => {
  ensureSocialIdentity().then(refreshOwnSocialCard).catch((e) => console.warn('social identity', e));
});
