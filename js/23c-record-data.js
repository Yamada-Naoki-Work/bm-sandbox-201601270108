// ============================================================================
// 23c-record-data.js
// 戦績データの定義と計算（画面は 29-record-window.js）。保存するのは回数と秒だけで、率は表示のときに計算する
//  決まり（2026-12-23 ユーザー決定）:
//  - 出撃: 1試合・1任務で1回（試合中の再出撃は数えない）
//  - 命中: 1回の発射で1発でも当たれば1（散弾・3点バーストも1回と数える。近接は1振り）
//  - 回避: 自分を狙った攻撃のうち、機体にもシールドにも当たらなかったもの。遮蔽物で止まった弾も回避に含める
//  - 武器使用率: 装備していた時間の割合（左右の腕の合計を 100% とする）
//  - 率はすべてストーリーと対戦で分ける。回数が少ないうちは「—」（RECORD_MIN_COUNT）
//  - 勝利数だけを出し、敗北数・被撃破数は出さない（カルネのカードにも入れない）
//  - ストーリーは任務ごとにも数える（2026-12-24 ユーザー決定）: 出撃・クリア・撃破・命中率（全武器の合計）・回避率
//  記録の形: { v: 1, story: MODE + missions, vs: MODE + rules }
//    missions = { 任務: { sorties, clears, kills, shots, hits, aimed, evaded } }。全体の数字は、必ず任務の合計と一致する
//    MODE = { sorties, kills, time: 秒, aimed: 狙われた攻撃, evaded: 避けた攻撃, weapons: { 武器: { t: 装備秒, shots, hits } } }
//    rules = { FFA: { sorties, wins, kills }, TEAM: {…} }（対戦ルールは未確定。仮の2種）
//  直接会った人に渡すのは profile（対戦の率・武器・アセンブル・アイドル）だけ。SNS と同じく、本人の分だけで中継しない
//  実戦からの記録は未実装（今は架空のデータ）
// 主な定義: RECORD_RULES, blankRecord, recordRate, topWeapons, weaponHitRows, ruleTotals, recordProfile, cleanRecordProfile, makeDemoRecord
// ============================================================================
'use strict';

const RECORD_RULES = ['FFA', 'TEAM'];
// 任務の並び（仮。起3本・承8本）。このリポジトリは公開なので、後半の任務の名前は物語が明かされるまで入れない
const STORY_MISSIONS = ['KI1', 'KI2', 'KI3', 'SHO1', 'SHO2', 'SHO3', 'SHO4', 'SHO5', 'SHO6', 'SHO7', 'SHO8'];
const RECORD_MIN_COUNT = 50;
const RECORD_TOP_WEAPONS = 6;

function blankRecordMode() { return { sorties: 0, kills: 0, time: 0, aimed: 0, evaded: 0, weapons: {} }; }
function blankRecord() {
  const vs = blankRecordMode();
  vs.rules = {};
  for (const r of RECORD_RULES) vs.rules[r] = { sorties: 0, wins: 0, kills: 0 };
  const story = blankRecordMode();
  story.missions = {};
  return { v: 1, story, vs };
}
// 率（0〜1）。母数が少なければ null（画面では「—」）
function recordRate(part, whole) { return whole >= RECORD_MIN_COUNT ? part / whole : null; }
function ruleTotals(vs) {
  const t = { sorties: 0, wins: 0, kills: 0 };
  for (const r of Object.values(vs.rules)) for (const k of Object.keys(t)) t[k] += r[k];
  return t;
}
// 出撃したことのある任務だけを、物語の順に（まだの任務は、あることも見せない）
function missionRows(story) {
  return STORY_MISSIONS.filter((id) => story.missions[id] && story.missions[id].sorties > 0).map((id) => {
    const m = story.missions[id];
    return { id, sorties: m.sorties, clears: m.clears, kills: m.kills, hit: recordRate(m.hits, m.shots), evasion: recordRate(m.evaded, m.aimed) };
  });
}
function missionTotals(story) {
  const t = { sorties: 0, clears: 0, kills: 0, shots: 0, hits: 0, aimed: 0, evaded: 0 };
  for (const m of Object.values(story.missions)) for (const k of Object.keys(t)) t[k] += m[k];
  return t;
}
// 装備時間の長い順に上位。[{ key, share }]
function topWeapons(weapons, n = RECORD_TOP_WEAPONS) {
  const total = Object.values(weapons).reduce((t, w) => t + w.t, 0);
  if (!total) return [];
  return Object.keys(weapons).filter((k) => weapons[k].t > 0).sort((a, b) => weapons[b].t - weapons[a].t || (a < b ? -1 : 1)).slice(0, n).map((key) => ({ key, share: weapons[key].t / total }));
}
// 全武器の命中率。並びは武器の表の順で固定（使っていない武器も出す）
function weaponHitRows(weapons) {
  return Object.keys(WEAPONS).map((key) => { const w = weapons[key] || { shots: 0, hits: 0 }; return { key, rate: recordRate(w.hits, w.shots) }; });
}

// ---------------------------------------------------------------- 直接会った人に渡す分
// { id, vs: { aimed, evaded, weapons }, asm: { frame, left, right }, idol, rev, updated, sig }
function recordProfile(id, record, asm, idol, rev, updated) {
  const weapons = {};
  for (const [k, w] of Object.entries(record.vs.weapons)) weapons[k] = { t: Math.round(w.t), shots: w.shots, hits: w.hits };
  return { id, vs: { aimed: record.vs.aimed, evaded: record.vs.evaded, weapons }, asm: { frame: asm.frame, left: asm.left, right: asm.right }, idol, rev, updated };
}
const RECORD_KEY_RE = /^[A-Z0-9_]{1,16}$/;
// 受け取った値を確かめる。知らない武器・部位の名前は形だけ見て残す（表示のときに飛ばす）
function cleanRecordProfile(p) {
  const n = (v) => Number.isInteger(v) && v >= 0 && v < 1e9;
  if (!p || typeof p !== 'object' || !SOCIAL_ID_RE.test(p.id) || !Number.isInteger(p.rev) || p.rev < 0 || !SOCIAL_DATE_RE.test(p.updated)) return null;
  if (!p.vs || !n(p.vs.aimed) || !n(p.vs.evaded) || p.vs.evaded > p.vs.aimed || !p.vs.weapons || typeof p.vs.weapons !== 'object') return null;
  const keys = Object.keys(p.vs.weapons), weapons = {};
  if (keys.length > 60) return null;
  for (const k of keys) {
    const w = p.vs.weapons[k];
    if (!RECORD_KEY_RE.test(k) || !w || !n(w.t) || !n(w.shots) || !n(w.hits) || w.hits > w.shots) return null;
    weapons[k] = { t: w.t, shots: w.shots, hits: w.hits };
  }
  const a = p.asm;
  if (!a || !['frame', 'left', 'right'].every((k) => typeof a[k] === 'string' && RECORD_KEY_RE.test(a[k]))) return null;
  if (typeof p.idol !== 'string' || !isValidPilotName(p.idol)) return null;
  const out = { id: p.id, vs: { aimed: p.vs.aimed, evaded: p.vs.evaded, weapons }, asm: { frame: a.frame, left: a.left, right: a.right }, idol: cleanPilotName(p.idol), rev: p.rev, updated: p.updated };
  if (typeof p.sig === 'string' && p.sig.length <= 120) out.sig = p.sig;
  return out;
}
function recordProfileText(p) {
  return JSON.stringify(['profile', 1, p.id, p.vs.aimed, p.vs.evaded, Object.keys(p.vs.weapons).sort().map((k) => [k, p.vs.weapons[k].t, p.vs.weapons[k].shots, p.vs.weapons[k].hits]), p.asm.frame, p.asm.left, p.asm.right, p.idol, p.rev, p.updated]);
}

// ---------------------------------------------------------------- 試作用の架空の記録（実戦の記録ができたら削除する）
// matches・wins・kills を渡すと、対戦の合計がその数になるように分ける（カルネのカードの数字と食い違わないように）
function makeDemoRecord(rnd, matches, wins, kills) {
  const rec = blankRecord(), ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const base = { BL: 0.5, AR: 0.34, GR: 0.27, SG: 0.46, ATR: 0.4, PB: 0.42 };
  const fill = (m, minutes, skill) => {
    m.time = Math.round(m.sorties * minutes * 60);
    for (const pool of [ARM_WEAPON_POOLS.LEFT, ARM_WEAPON_POOLS.RIGHT]) {
      const w = pool.map(() => Math.pow(rnd(), 2) + 0.03), sum = w.reduce((t, v) => t + v, 0);
      pool.forEach((k, i) => {
        const o = m.weapons[k] || (m.weapons[k] = { t: 0, shots: 0, hits: 0 }), t = Math.round(m.time * w[i] / sum), shots = Math.round(t / (k === 'BL' || k === 'PB' ? 16 : k === 'ATR' || k === 'GR' ? 12 : 5));
        o.t += t; o.shots += shots; o.hits += Math.min(shots, Math.round(shots * Math.min(0.9, (base[k] || 0.35) * skill * (0.85 + rnd() * 0.3))));
      });
    }
    m.aimed = Math.round(m.time / 3.2);
    m.evaded = Math.round(m.aimed * Math.min(0.85, 0.5 * (0.8 + rnd() * 0.5)));
  };
  const st = rec.story, reached = STORY_MISSIONS.slice(0, ri(5, 9));
  reached.forEach((id, i) => {
    const sorties = ri(1, 5), last = i === reached.length - 1;
    st.missions[id] = { sorties, clears: last ? ri(0, 1) : ri(1, sorties), kills: sorties * ri(5, 14), shots: 0, hits: 0, aimed: 0, evaded: 0 };
    st.sorties += sorties; st.kills += st.missions[id].kills;
  });
  fill(st, 7, 1.25);
  // 発射・命中・狙われた・避けたの合計を、出撃の数に応じて任務へ分ける。そのあと任務どうしで少し動かして差をつける
  const shots = Object.values(st.weapons).reduce((t, w) => t + w.shots, 0), hits = Object.values(st.weapons).reduce((t, w) => t + w.hits, 0);
  for (const [whole, part, a, b] of [['shots', 'hits', shots, hits], ['aimed', 'evaded', st.aimed, st.evaded]]) {
    let n = 0, pa = 0, pb = 0;
    for (const id of reached) {
      const m = st.missions[id];
      n += m.sorties;
      const ta = Math.round(a * n / st.sorties), tb = Math.min(ta, Math.round(b * n / st.sorties));
      m[whole] = ta - pa; m[part] = Math.min(m[whole], tb - pb); pa = ta; pb += m[part];
    }
    for (let i = 0; i < reached.length * 3; i++) {
      const x = st.missions[reached[ri(0, reached.length - 1)]], y = st.missions[reached[ri(0, reached.length - 1)]];
      if (x !== y) { const d = Math.floor(Math.min(x[part], y[whole] - y[part]) * rnd() * 0.25); x[part] -= d; y[part] += d; }
    }
  }
  const f = 0.25 + rnd() * 0.4, F = rec.vs.rules.FFA, T = rec.vs.rules.TEAM;
  F.sorties = Math.round(matches * f); T.sorties = matches - F.sorties;
  F.wins = Math.min(F.sorties, Math.max(wins - T.sorties, Math.round(wins * f * 0.7))); T.wins = wins - F.wins;
  F.kills = Math.round(kills * f); T.kills = kills - F.kills;
  rec.vs.sorties = matches; rec.vs.kills = kills;
  fill(rec.vs, 5, 0.75 + rnd() * 0.4);
  return rec;
}
function makeDemoAssembly(rnd) {
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  return { frame: pick(['IRONCLAD', 'VANGUARD']), left: pick(ARM_WEAPON_POOLS.LEFT), right: pick(ARM_WEAPON_POOLS.RIGHT) };
}
