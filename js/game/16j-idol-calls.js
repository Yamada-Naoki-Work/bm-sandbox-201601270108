// ============================================================================
// 16j-idol-calls.js
// 機体の状況に応じた、相棒の I.D.O.L.（シオン）の通話
//  - 言葉は docs/texts.md の call.idol_<場面>_<番号>（番号は 1 から。IDOL_CALLS の n とそろえる）
//  - 同じ刻みに起きたことのうち、優先度（prio）の高い1つだけを話す。話しているあいだは、優先度の高いものだけが割り込む
//  - 見た目だけ。乱数（simRandom・fxRandom）は使わないので、対人VS の同期や指紋に影響しない
// 主な定義: IDOL_CALLS, resetIdolCalls, noteIdolEvent, noteIdolPlayerHit, noteIdolEquip, queueComms, updateIdolCalls, getDirectionKey
// ============================================================================
'use strict';

// prio: 優先度、cool: 同じ場面をもう一度話すまで（秒）、n: 言葉の数、wait: ほかの通話が終わるのを待てる時間（秒。0 なら待たずに捨てる）
const IDOL_CALLS = {
  start:      { prio: 75,  cool: 0,   n: 3, wait: 7 },     // バトル開始（司令部の通話のあと）
  down:       { prio: 100, cool: 0,   n: 3, wait: 0 },     // 自機が撃破された
  back:       { prio: 90,  cool: 2.5, n: 3, wait: 0 },     // 背後からアーマーに被弾
  shield_out: { prio: 85,  cool: 3,   n: 3, wait: 1.5 },   // シールドが切れた
  armor:      { prio: 80,  cool: 4,   n: 3, wait: 0 },     // アーマーに被弾
  shield_low: { prio: 70,  cool: 5,   n: 3, wait: 0 },     // シールドの限界が近い
  ally:       { prio: 68,  cool: 2,   n: 3, wait: 3 },     // 味方が撃破された（味方機はまだ居ない。撃破の処理から noteIdolEvent('ally') を呼ぶ）
  kill:       { prio: 65,  cool: 0,   n: 3, wait: 2 },     // 敵を撃破
  boost_out:  { prio: 60,  cool: 5,   n: 3, wait: 1 },     // ブーストが切れた
  equip:      { prio: 55,  cool: 0,   n: 2, wait: 2 },     // 武器を切り替えた
  spot:       { prio: 45,  cool: 6,   n: 3, wait: 0 },     // 敵が索敵範囲に入った（待つのは idolCalls.spotted のほうで行う）
  boost_low:  { prio: 40,  cool: 8,   n: 3, wait: 0 },     // ブーストの残りが少ない
  regen:      { prio: 35,  cool: 8,   n: 3, wait: 2 },     // シールドの回復が始まった
  hit:        { prio: 30,  cool: 6,   n: 3, wait: 0 }      // シールドで被弾を受けた
};
const COMMS_PRIO_HQ = 78, COMMS_PRIO_GUERRILLA = 20;
const IDOL_GAP = 0.6;                 // 通話と通話のあいだ（秒）。急ぎ（IDOL_URGENT_PRIO 以上）は待たない
const IDOL_URGENT_PRIO = 60;
const IDOL_SAME_PRIO_MIN = 1.6;       // 同じ優先度どうしは、出てからこの秒数がたてば入れ替えてよい
const IDOL_BACK_MUL = 2;              // アーマーの倍率がこれ以上なら「背後から」（赤いダメージの数字と同じ基準）
const IDOL_BOOST_LOW = 30, IDOL_BOOST_REARM = 60;            // ブーストの残り（%）。下回ると話し、戻るまで話さない
const IDOL_SHIELD_LOW = 0.3, IDOL_SHIELD_REARM = 0.6;        // シールドの残り（割合）
const IDOL_SPOT_LEAVE_M = 15;         // 索敵範囲からこれだけ離れたら「出た」とみなす（境目での繰り返しを防ぐ）
const IDOL_SPOT_KEEP = 8;             // 索敵の報告を待てる時間（秒）

const idolCalls = { events: [], queue: [], next: {}, last: {}, count: 0, shownAt: -10, freeAt: 0, spotted: [], seen: new Set(), track: null };

function resetIdolCalls() {
  Object.assign(idolCalls, { events: [], queue: [], next: {}, shownAt: -10, freeAt: 0, spotted: [], track: null });
  idolCalls.seen.clear();
}
// 話さない場面: 指の癖の調整・射撃の練習（専用の言葉がある）・操作テスト
function isIdolSilent() {
  return gameModeState.screen !== 'PLAYING' || fingerTune.active || fireLesson.active || controlTest.active || worldFxMuted;
}
function noteIdolEvent(ev, vars) {
  if (!isIdolSilent()) idolCalls.events.push({ ev, vars });
}

// 自機から見た方向（8方向）。基準はアーマーの倍率と同じ、上半身の向き
const DIRECTION_KEYS = ['front', 'front_right', 'right', 'back_right', 'back', 'back_left', 'left', 'front_left'];
function getDirectionKey(pos, m = mech) {
  const dx = pos.x - m.pos.x, dz = pos.z - m.pos.z, s = Math.sin(m.yaw), c = Math.cos(m.yaw);
  const a = Math.atan2(dx * c - dz * s, -dx * s - dz * c);   // yaw 0 の正面は -Z。0 = 正面、+ = 右
  return DIRECTION_KEYS[(Math.round(a / (Math.PI / 4)) + 8) % 8];
}
function getDirectionVars(pos) {
  return { dir: tx(`dir.${getDirectionKey(pos)}`), dist: Math.round(pos.distanceTo(mech.pos)) };
}

// 被弾（11-combat.js の damagePlayer から）。def: resolveMechDamage の返り値
function noteIdolPlayerHit(def, sourcePos, kind) {
  if (kind === 'crash' || !sourcePos) return;   // 壁への衝突は敵の攻撃ではない
  const vars = getDirectionVars(sourcePos);
  if (def.shield) { noteIdolEvent('hit', vars); return; }
  vars.mul = def.mul.toFixed(1);
  vars.pct = Math.ceil((mech.hp / mech.maxHp) * 100);
  noteIdolEvent(def.mul >= IDOL_BACK_MUL ? 'back' : 'armor', vars);
}
// 武器の切り替え（11b-mech-commands.js の execEquip から）
function noteIdolEquip(armKey, weaponKey) {
  const w = WEAPONS[weaponKey];
  noteIdolEvent('equip', { arm: tx(armKey === 'LEFT' ? 'arm.left' : 'arm.right'), weapon: w.name, cat: tx(`wcat.${weaponKey.toLowerCase()}`), range: w.maxRange });
}

// 通話を1つ出す。出せないときは wait 秒まで順番を待つ。返り値: 出したか、待たせたか
function queueComms(item, wait = 0) {
  const busy = commsState.remaining > 0, age = simTime - idolCalls.shownAt;
  const ok = busy
    ? item.prio > commsState.prio || (item.prio === commsState.prio && age >= Math.max(IDOL_SAME_PRIO_MIN, voice.dur))
    : item.prio >= IDOL_URGENT_PRIO || simTime >= idolCalls.freeAt;
  if (ok) { presentComms(item); return true; }
  if (wait > 0) {
    if (item.ev) idolCalls.queue = idolCalls.queue.filter((q) => q.ev !== item.ev);   // 同じ場面は新しいほうだけ
    idolCalls.queue.push({ ...item, until: simTime + wait });
    return true;
  }
  return false;
}
function presentComms(item) {
  if (item.ev) {
    const D = IDOL_CALLS[item.ev], last = idolCalls.last[item.ev];
    // 前と同じ言葉は続けない
    const step = D.n > 1 ? 1 + (Math.imul(++idolCalls.count, 2654435761) >>> 16) % (D.n - 1) : 0;
    const i = last === undefined ? (++idolCalls.count) % D.n : (last + step) % D.n;
    idolCalls.last[item.ev] = i;
    idolCalls.next[item.ev] = simTime + D.cool;
    showComms(`call.idol_${item.ev}_${i + 1}`, 1, item.vars, 'callname.idol');
    // 長い言葉ほど長く出す。声があれば、言い終わるまで消さない
    commsState.remaining = Math.max(1.5 + commsText.textContent.length * 0.055, voice.dur ? voice.dur + VOICE_TEXT_TAIL : 0);
  } else {
    showComms(item.key, item.seconds, item.vars, item.speaker);
  }
  commsState.prio = item.prio;
  idolCalls.shownAt = simTime + commsState.wait;   // 着信音のぶん遅れて出る
  idolCalls.freeAt = idolCalls.shownAt + commsState.remaining + IDOL_GAP;
}
function sayIdol(ev, vars) {
  const D = IDOL_CALLS[ev];
  if (replay.on) return false;      // リプレイでは、相棒の声も字幕も出さない（01b-replay.js）
  if (simTime < (idolCalls.next[ev] ?? -1)) return false;
  return queueComms({ ev, vars, prio: D.prio }, D.wait);
}

// 値の変化から分かる場面（ブースト・シールド・撃破）
function trackIdolState() {
  const m = mech, T = idolCalls.track, ratio = m.shieldMax > 0 ? m.shield / m.shieldMax : -1;
  if (!T || T.dead !== m.isDestroyed) {
    if (T && m.isDestroyed) { idolCalls.queue = idolCalls.queue.filter((q) => !q.ev); idolCalls.events = [{ ev: 'down' }]; }
    idolCalls.track = { dead: m.isDestroyed, over: m.overheated, shield: m.shield, boostLow: false, shieldLow: false, regen: false };
    return;
  }
  if (m.isDestroyed) return;
  if (m.overheated && !T.over) { noteIdolEvent('boost_out'); T.boostLow = true; }
  T.over = m.overheated;
  if (!T.boostLow && m.boostGauge < IDOL_BOOST_LOW) { T.boostLow = true; noteIdolEvent('boost_low', { pct: Math.ceil(m.boostGauge) }); }
  else if (T.boostLow && !m.overheated && m.boostGauge >= IDOL_BOOST_REARM) T.boostLow = false;
  if (ratio >= 0) {
    if (m.shield < T.shield) {
      T.regen = false;
      if (m.shield <= 0) { noteIdolEvent('shield_out'); T.shieldLow = true; }
      else if (!T.shieldLow && ratio <= IDOL_SHIELD_LOW) { T.shieldLow = true; noteIdolEvent('shield_low', { pct: Math.ceil(ratio * 100) }); }
    } else if (m.shield > T.shield && !T.regen) { T.regen = true; noteIdolEvent('regen'); }
    if (ratio >= IDOL_SHIELD_REARM) T.shieldLow = false;
  }
  T.shield = m.shield;
}

// 索敵範囲に入った敵。近い時間に入った分はまとめて数える
function trackIdolSpotted() {
  const range = getSearchRange(mech), C = idolCalls;
  for (const e of enemies) {
    const d = e.pos.distanceTo(mech.pos);
    if (!e.alive || d > range + IDOL_SPOT_LEAVE_M) C.seen.delete(e);
    else if (d <= range && !C.seen.has(e)) { C.seen.add(e); C.spotted.push({ e, t: simTime }); }
  }
  if (!C.spotted.length) return;
  C.spotted = C.spotted.filter((s) => s.e.alive && C.seen.has(s.e) && simTime - s.t <= IDOL_SPOT_KEEP);
  if (!C.spotted.length || C.queue.length) return;
  const near = C.spotted.reduce((a, b) => (a.e.pos.distanceTo(mech.pos) <= b.e.pos.distanceTo(mech.pos) ? a : b)).e;
  if (sayIdol('spot', { n: C.spotted.length, ...getDirectionVars(near.pos) })) C.spotted = [];
}

// 1刻みごと（14-simulation.js。シールドの更新のあと）
function updateIdolCalls() {
  const C = idolCalls;
  if (isIdolSilent()) { C.events.length = 0; C.queue.length = 0; C.track = null; return; }
  trackIdolState();
  if (C.events.length) {
    const list = C.events.sort((a, b) => IDOL_CALLS[b.ev].prio - IDOL_CALLS[a.ev].prio);
    C.events = [];
    // 撃破されたあとは、最後の言葉のほかは話さない
    for (const x of list) if (!mech.isDestroyed || x.ev === 'down') sayIdol(x.ev, x.vars);
  }
  if (C.queue.length) {
    C.queue = C.queue.filter((q) => simTime <= q.until);
    if (commsState.remaining <= 0 && simTime >= C.freeAt && C.queue.length) {
      const q = C.queue.reduce((a, b) => (b.prio > a.prio ? b : a));
      C.queue.splice(C.queue.indexOf(q), 1);
      presentComms(q);
    }
  }
  if (!mech.isDestroyed) trackIdolSpotted();
}
