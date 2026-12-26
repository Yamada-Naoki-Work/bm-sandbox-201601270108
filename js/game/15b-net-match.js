// ============================================================================
// 15b-net-match.js
// 対人VS（ローカル通信）の試合中の同期。接続とロビーは js/20-net-link.js（BMNet）
//
// 方式: ホストが正解を持つ（ホスト権威）
//   ・両端末とも 1VS1（DUEL）と同じ試合を、ホストが配るシードで始める。どちらの端末でも「自分＝自機（mech）」「相手＝ライバル機」
//     ホストのライバル機＝クライアントの自機、クライアントのライバル機＝ホストの自機（ライバル機の AI は止める: e.netControlled）
//   ・クライアント → ホスト
//       操作コマンド（TAP / FLICK / RETRO / EQUIP）: ctrl（確実・順序あり）で、そのフレームの分をまとめて1回。先頭に向き・ロックオン
//       向き（yaw / pitch）とロックオンの有無: 操作が無いフレームは state（欠落OK）で 30Hz。照準の回転（AIM）は送らず、向きそのものを送る
//         （ロックオン中のカメラ追従などで、自機の向きはコマンドを通らずに変わるため）
//   ・ホスト → クライアント: スナップショット 20Hz（state）。2機の位置・速度・向き・HP・状態などを整数に丸めて 1機 28バイト、全体 67バイト
//   ・00284（実機の通信ログから）: 送る間隔はシミュレーションのステップで数える（20Hz＝3 ステップ、向き 30Hz＝2 ステップ）。
//     スナップショットにホストのステップ番号と「参加側のどのステップに当たるか」を載せ、参加側は
//       相手機: 届いた時刻ではなくホストのステップ時刻で補間（Wi-Fi の遅れのムラでカクつかない）、遅れは届き方の揺れで自動調整
//       自機: 同じステップの自分の位置と比べて、ずれだけを少しずつ寄せる（以前は遅れの分だけ常に後ろへ引っ張られていた）
//   ・クライアントでは
//       相手機: スナップショットを NET_INTERP_DELAY_MS 遅らせて補間（届いていなければ速度で先読み、最大 NET_EXTRAPOLATE_MAX_MS）
//       自機: 手元で先に動かし（予測）、ホストの位置と NET_SNAP_DIST 以上ずれたら合わせ、小さいずれは少しずつ寄せる
//       HP・撃破・再出撃: ホストの値に従う（クライアントでは被弾しても HP を減らさない。11-combat.js）
//   ・弾・爆発・火花などの見た目は各端末で作る（当たりと HP はホストだけが決める）
//   ・射撃（00189）: 撃つかどうかは、その機体を操作している端末だけが決める。撃った瞬間に銃口の位置と弾の向き（散弾は全弾）、
//       榴弾は出発点と着弾点を ctrl で送り、相手の端末はそれで同じ弾を撃ち直す（相手機の武装は自分では撃たない）。
//       撃った時刻（送り手の時計）を付けて送り、届くまでにかかった時間（NET_LEAD_MAX まで）だけ弾・榴弾を先に進めるので、
//       着弾の時刻と場所が両端末で揃う。相手の時計とのずれ（netMatch.clockOffsetMs）と往復時間（netMatch.rttMs）は
//       ctrl の ping / pong で 1 秒ごとに測る（時計のずれがまだ測れていなければ、往復時間の半分で代用）
//   ・時間・スコア・連続撃破・決着（00481）: ホストが決めて ctrl の 'vs' で送る（js/game/15k-vs-match.js）。結果画面からそのまま再戦でき、
//       何試合目か（netMatch.round）を各パケットの種類の下 4 ビットに入れて、前の試合の遅れた便を捨てる
//   ・武装（00418）: 準備画面で決めた自機の武装を hello・loadout・start で渡し、両端末で同じ物を付ける。使っているスロットもスナップショットと EQUIP に入れる
// 通信量の目安: ホスト送信 約1KB/秒、クライアント送信 約0.3KB/秒（操作の多さで増える）
// 主な定義: netMatch, netIsClient, netIsHost, netHostStartMatch, netBeginMatch, netQueueOutgoingCommand, netAfterSimStep, netFrame, netOnOpenMainMenu
// ============================================================================
'use strict';

const NET_SNAPSHOT_HZ = 20;
const NET_AIM_HZ = 30;
const NET_INTERP_DELAY_MS = 80;          // 相手機の補間の遅れの初期値（00284 から届き方の揺れで自動調整: NET_INTERP_DELAY_MIN〜MAX）
const NET_INTERP_DELAY_MIN = 66;         // 00284: 自動調整の下限（送信間隔 50ms ＋ 最低限のゆとり）
const NET_INTERP_DELAY_MAX = 130;        // 上限
const NET_SNAP_EVERY_STEPS = 3;          // 00284: スナップショットはシミュレーションの 3 ステップごと（ちょうど 20Hz。以前は ms で判定して 50/67ms が混ざっていた）
const NET_AIM_EVERY_STEPS = 2;           // 00284: 向きは 2 ステップごと（ちょうど 30Hz。以前は実質 20Hz）
const NET_TIMEBASE_WINDOW = 40;          // 00284: 届いた時刻の基準（いちばん早く届いた便）を探す件数（約 2 秒分）
const NET_JITTER_WINDOW = 100;           // 00284: 届き方の揺れを測る件数（約 5 秒分）
const NET_HIST_TICKS = 180;              // 00284: 参加側の自機の位置の履歴（3 秒分。ホストの位置と同じ時点どうしで比べる）
const NET_CORR_RATE = 0.2;               // 00284: 位置のずれは 1 ステップにこの割合ずつ寄せる（約 0.1 秒でほぼ寄る）
const NET_CORR_MIN = 0.03;               // 00284: これ以下のずれは直さない（m）
const NET_AIM_SMOOTH = 0.5;              // 00284: ホスト側で、相手の向きを 1 ステップにこの割合ずつ寄せる（30Hz の段差をならす）
const NET_NO_TICK = 0xffffffff;
const NET_VEL_CORR = 0.6;                // 00287: ホストとの速度の差（被弾の吹き飛びなど）は、スナップショットごとにこの割合を一度に当てる
const NET_VEL_CORR_MIN = 0.5;            // これ以下の速度の差は直さない（m/秒）
const NET_TICK_SHIFT_MIN = 2;            // 00287: 向きの便で測るステップ番号の差（中央値）がこれ以上動いたら、処理落ちで対応がずれたとみなす
const NET_AIM_OFF_WINDOW = 9;            // その中央値を取る件数
const NET_MAX_SIM_STEPS = 15;            // 00287: 対戦中は処理落ちしても最大 15 ステップ（0.25 秒）まで追いつく（捨てると相手との刻みがずれる）
const NET_EXTRAPOLATE_MAX_MS = 150;      // 次が届かないとき、最後の速度で先読みする上限
const NET_SNAP_DIST = 4.0;               // 自機の位置がホストとこれ以上ずれたら、ホストの位置に合わせる（m）
const NET_BLEND = 0.25;                  // それより小さいずれは、スナップショットごとにこの割合だけ寄せる
const NET_BLEND_MIN = 0.05;              // これ以下のずれは直さない（m）
const NET_PING_INTERVAL_MS = 1000;       // 往復時間を測る間隔
const NET_LEAD_MAX = 0.15;               // 相手の弾を先に進める上限（秒）

const NET_MSG_CMD = 0x10;                // ctrl: 操作コマンドのまとめ
const NET_MSG_AIM = 0x20;                // state: 向き・ロックオン
const NET_MSG_SNAP = 0x30;               // state: スナップショット
const NET_POS_SCALE = 64;                // 位置: 1/64 m（int16 で ±512m。市街地は半径 246m）
const NET_VEL_SCALE = 128;               // 速度: 1/128 m/秒（int16 で ±256m/秒）
const NET_PITCH_SCALE = 10000;           // 上下の向き: 1/10000 ラジアン
const NET_MECH_BYTES = 28;               // 00264: シールド 1 バイトを追加。 00222: 見た目の状態 5 バイトを追加（安定射撃・カバー・逆噴射・斬撃・「ドンッ」）
const NET_SNAP_HDR = 11;                 // 00284: 種類 1・番号 2・ホストのステップ番号 4・参加側の対応するステップ番号 4
const NET_SNAP_BYTES = NET_SNAP_HDR + NET_MECH_BYTES * 2;
const NET_AIM_BYTES = 12;                // 00284: 参加側のステップ番号 4 バイトを追加
const NET_CMD_HDR = 10;                  // 00284: 種類 1・向き 5・参加側のステップ番号 4
const NET_STATES = ['IDLE', 'BOOST', 'SLIDE', 'JUMP', 'MELEE', 'BRAKE'];
const NET_CMD_CODES = { TAP: 1, FLICK: 2, RETRO: 3, EQUIP: 4 };
const NET_WEAPON_KEYS = Object.keys(WEAPONS);
// フラグ（スナップショット・向きのパケット）
const NET_F_DESTROYED = 1, NET_F_LOCKED = 2, NET_F_GROUNDED = 4, NET_F_DROP = 8, NET_F_OVERHEAT = 16;
// 見た目の状態（00222）: 相手の端末で、相手の行動のエフェクト（アンカー・警戒射撃の構え・カバー・逆噴射・ブレードの斬撃・噴射の「ドンッ」とソニックブーム）を出すため
const NET_V_STABLE_MASK = 3, NET_V_COVER = 4, NET_V_RETRO = 8, NET_V_MELEE_L = 16, NET_V_MELEE_R = 32, NET_V_KICK_RETRO = 64, NET_V_VAULT = 128;
const NET_STABLE_PHASES = ['NONE', 'DEPLOYING', 'ANCHORED', 'GUARD'];   // GUARD: まだモードに入っていないが、長押しで正面の盾を開いている（m.guardHold）

const netMatch = {
  active: false,
  round: 0,                 // つないでから何試合目か（両端末で同じに数える）
  role: null,
  observe: false,           // ホストが戦わずに見ている（観戦ホスト。未実装なので、いまは常に false。作るときに試合の始めに true にすると、左上に LIVE が出る）
  rival: null,              // 相手を表す敵ユニット（ライバル機）
  outCmds: [],              // このフレームに積まれた自機の操作（クライアント）
  lastAimSendMs: -1e9,
  lastSnapSendMs: -1e9,
  seqOut: 0,
  snapSeqIn: -1,
  aimSeqIn: -1,
  interp: [],               // 相手機のスナップショット { t, x, y, z, vx, vy, vz, yaw, pitch }
  ownSnap: null,            // まだ自機に当てていない最新のスナップショット（自機の分）
  stats: { snapIn: 0, snapOut: 0, cmdOut: 0, aimOut: 0, bytesOut: 0, corrections: 0, snaps: 0, shotOut: 0, shotIn: 0 },
  rttMs: 0,
  clockOffsetMs: null,      // 相手の時計 − こちらの時計（ms。performance.now の差）
  lastPingMs: -1e9,
  // 00284
  lastSnapTick: -1e9,       // ホスト: 最後にスナップショットを送ったステップ
  lastAimTick: -1e9,        // 参加側: 最後に向きを送ったステップ
  sentDead: null,           // ホスト: 最後に送った撃破の状態（変わったらすぐ送る）
  remoteTickOff: null,      // ホスト: 参加側のステップ番号 − ホストのステップ番号（届いた操作から）
  tbSamples: [],            // 参加側: 届いた時刻 − ホストのステップ時刻（ms）
  tbBase: null,             // その最小（いちばん早く届いた便）＝ホストのステップ時刻をこちらの時計に直す基準
  interpDelayMs: NET_INTERP_DELAY_MS,
  hist: [],                 // 参加側: 自機の位置の履歴（ステップ番号ごと）
  corr: null,               // 参加側: まだ寄せていない位置のずれ
  aimTarget: null           // ホスト: 相手の向きの目標（30Hz）
};

// ---------------------------------------------------------------- 射撃の送受信（00189）
const netR = (v, k = 100) => Math.round(v * k) / k;
function netSendShot(armKey, weapon, muzzle, dirs) {
  if (netParty.on) {      // 3 台以上の対戦（15m-net-party.js）: 撃った席を付けて、ホストが全員へ中継する
    netPartySendCtrl({ t: 'shot', a: armKey === 'LEFT' ? 0 : 1, w: weapon.code, m: [netR(muzzle.x), netR(muzzle.y), netR(muzzle.z)], d: dirs.map((d) => [netR(d.x, 10000), netR(d.y, 10000), netR(d.z, 10000)]) });
    return;
  }
  if (!netMatch.active || !BMNet.isConnected()) return;
  BMNet.sendCtrl({ t: 'shot', at: netR(performance.now(), 10), a: armKey === 'LEFT' ? 0 : 1, w: weapon.code, m: [netR(muzzle.x), netR(muzzle.y), netR(muzzle.z)],
    d: dirs.map((d) => [netR(d.x, 10000), netR(d.y, 10000), netR(d.z, 10000)]) });
  netMatch.stats.shotOut++;
  netLogEv('T', 'shot', weapon.code);
}
function netSendGrenade(weapon, start, impact) {
  if (netParty.on) { netPartySendCtrl({ t: 'gren', w: weapon.code, s0: [netR(start.x), netR(start.y), netR(start.z)], i: [netR(impact.x), netR(impact.y), netR(impact.z)] }); return; }
  if (!netMatch.active || !BMNet.isConnected()) return;
  BMNet.sendCtrl({ t: 'gren', at: netR(performance.now(), 10), w: weapon.code, s: [netR(start.x), netR(start.y), netR(start.z)], i: [netR(impact.x), netR(impact.y), netR(impact.z)] });
  netMatch.stats.shotOut++;
  netLogEv('T', 'gren', weapon.code);
}
// 相手が撃ってから、こちらに届くまでにかかった時間（秒）。時計のずれが測れていれば実際の時間、まだなら往復時間の半分
function netLeadSec(sentAt) {
  let lead = netEstimateOneWaySec();
  if (Number.isFinite(sentAt) && netMatch.clockOffsetMs !== null) lead = (performance.now() - (sentAt - netMatch.clockOffsetMs)) / 1000;
  return THREE.MathUtils.clamp(lead, 0, NET_LEAD_MAX);
}
function netReplayShot(msg) {
  const e = netMatch.rival;
  if (!netMatch.active || !e || !e.alive || !e.mech || !WEAPONS[msg.w] || !Array.isArray(msg.d) || !msg.d.length) return;
  netMatch.stats.shotIn++;
  netLogEv('P', 'shot', msg.w, netR(msg.lead * 1000, 10));
  fireArmShot(msg.a === 0 ? 'LEFT' : 'RIGHT', WEAPONS[msg.w], null, e.mech, {
    muzzle: new THREE.Vector3(msg.m[0], msg.m[1], msg.m[2]),
    dirs: msg.d.map((d) => new THREE.Vector3(d[0], d[1], d[2])),
    lead: msg.lead
  });
}
function netReplayGrenade(msg) {
  const e = netMatch.rival;
  if (!netMatch.active || !e || !e.alive || !e.mech || !WEAPONS[msg.w]) return;
  netMatch.stats.shotIn++;
  netLogEv('P', 'gren', msg.w, netR(msg.lead * 1000, 10));
  spawnMechHostileGrenade(WEAPONS[msg.w], null, e.mech, {
    start: new THREE.Vector3(msg.s[0], msg.s[1], msg.s[2]),
    impact: new THREE.Vector3(msg.i[0], msg.i[1], msg.i[2]),
    lead: msg.lead
  });
  e.mech.leftRecoil = Math.min(1.1, (WEAPONS[msg.w].recoil || 0.65) * 1.15);
}
// 往復時間: 1 秒ごとに ping を送り、pong の戻りで測る（ゆっくり追従させる）
function netPing(nowMs) {
  if (nowMs - netMatch.lastPingMs < NET_PING_INTERVAL_MS) return;
  netMatch.lastPingMs = nowMs;
  BMNet.sendCtrl({ t: 'ping', ts: performance.now() });
  netLogEv('T', 'ping', '-');
}

const netMsgType = (t) => t | (netMatch.round & 15);   // 何試合目の便か
function netIsActive() { return netMatch.active; }
function netIsClient() { return netMatch.active && netMatch.role === 'client'; }
function netIsHost() { return netMatch.active && netMatch.role === 'host'; }

// ---------------------------------------------------------------- 数値の詰め方
function netClampI16(v) { return Math.max(-32768, Math.min(32767, Math.round(v))); }
function netYawToU16(yaw) { const t = yaw / (Math.PI * 2); return Math.round((t - Math.floor(t)) * 65536) & 0xffff; }
function netU16ToYaw(u) { const a = (u / 65536) * Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : a; }
function netSeqNewer(seq, last) { return last < 0 || (((seq - last) & 0xffff) !== 0 && ((seq - last) & 0xffff) < 0x8000); }
// 腕で使っている武器を 4 ビットに: 下 3 ビット＝武器の番号（7 は「なし」）、上 1 ビット＝腕の下面に付けている（背中は武器で決まる）
const NET_NO_WEAPON = 7;
function netWeaponIndex(key) { const i = NET_WEAPON_KEYS.indexOf(key); return i < 0 ? NET_NO_WEAPON : i; }
function netPackArm(m, arm) { return netWeaponIndex(m.equippedArms[arm]) | (getWeaponSlot(m, arm) === 'lower' ? 8 : 0); }
function netApplyArm(m, arm, code) {
  const key = NET_WEAPON_KEYS[code & 7] || 'NONE';
  m.equippedArms[arm] = key;
  if (m.carry && key !== 'NONE') m.carry.slots[arm] = WEAPONS[key].mount === 'shoulder' ? 'shoulder' : code & 8 ? 'lower' : 'upper';
}
// 自機の武装を相手へ送る（準備画面で決めたとき・参加側が試合を始めたとき）
function netSendLoadout() { if (BMNet.isConnected()) BMNet.sendCtrl({ t: 'loadout', load: testBattleOptions.own }); }
// 相手の武装が届いた。試合が始まったあとに届いたら（決めたのと開始がすれ違った）、相手機に付け直す
function netReceiveLoadout(load) {
  if (BMNet.peerProfile && !replay.on) BMNet.peerProfile.load = load;
  const e = netMatch.active ? netMatch.rival : null;
  if (!e) return;
  const next = resolveTestLoadout(readPeerLoadout(load));
  if (e.mech.carry && JSON.stringify(e.mech.carry.loadout) === JSON.stringify(next.carry.loadout)) return;
  Object.assign(e.mech.equippedArms, next.arms);
  e.mech.carry = next.carry;
}

// 吹き飛んでいる途中（11j-knockdown.js）: 向きを 31 段階にして送る
const NET_BLOW_DIRS = 31;
const NET_STATE_SLIDE_WRECK = 7;   // 状態の番号の空き: 撃破されて滑っている（とどめの中くらいの衝撃）
function netPackBlow(m) { return m.blow ? 1 + ((Math.round(Math.atan2(m.blow.x, m.blow.z) / (Math.PI * 2) * NET_BLOW_DIRS) + NET_BLOW_DIRS) % NET_BLOW_DIRS) : 0; }
// ホストの状態に合わせる。自機（own）は自分でも動かしているので、遅れて届いた古い状態では始め直さず・すぐには終えない
function netApplyBlow(m, code, own) {
  if (code > 0 && !m.blow) {
    if (own && isInBlowGrace(m)) return;
    const a = (code - 1) / NET_BLOW_DIRS * Math.PI * 2;
    beginMechBlow(m, Math.sin(a), Math.cos(a));
  } else if (code === 0 && m.blow && (!own || m.blow.age > 0.5)) endMechBlow(m);
}
// 撃破の知らせ: ホストで吹き飛んで転がっていれば、同じ向き・速さで転がり始める（そのあとは爆発まで各端末で動かす）
function netApplyFatalBlow(m, s) {
  if (!s.blow) { m.blow = null; return; }
  const a = (s.blow - 1) / NET_BLOW_DIRS * Math.PI * 2, age = m.blow ? m.blow.age : 0;
  beginMechBlow(m, Math.sin(a), Math.cos(a));
  m.blow.fatal = true; m.blow.slide = s.slideWreck; m.blow.age = s.slideWreck ? 0 : age;
  m.vel.set(s.vx, s.vy, s.vz); m.isGrounded = s.grounded;
}
function netWriteMech(v, o, m, hp, flags) {
  v.setInt16(o, netClampI16(m.pos.x * NET_POS_SCALE));
  v.setInt16(o + 2, netClampI16(m.pos.y * NET_POS_SCALE));
  v.setInt16(o + 4, netClampI16(m.pos.z * NET_POS_SCALE));
  v.setInt16(o + 6, netClampI16(m.vel.x * NET_VEL_SCALE));
  v.setInt16(o + 8, netClampI16(m.vel.y * NET_VEL_SCALE));
  v.setInt16(o + 10, netClampI16(m.vel.z * NET_VEL_SCALE));
  v.setUint16(o + 12, netYawToU16(m.yaw));
  v.setInt16(o + 14, netClampI16(m.pitch * NET_PITCH_SCALE));
  // HP は切り上げて送る（00221: 小数の HP（範囲爆発の減衰・衝突ダメージなど）が 0.5 未満で生きていると、四捨五入で 0 になり、
  //   参加側で「HP 0 なのに撃破されない」表示になっていた。生きていれば 1 以上を送る）
  v.setUint16(o + 16, Math.max(0, Math.min(65535, Math.ceil(hp))));
  v.setUint8(o + 18, flags | (m.isGrounded ? NET_F_GROUNDED : 0) | (m.dropLocked ? NET_F_DROP : 0) | (m.overheated ? NET_F_OVERHEAT : 0));
  v.setUint8(o + 19, (m.blow && m.blow.slide ? NET_STATE_SLIDE_WRECK : Math.max(0, NET_STATES.indexOf(m.state))) | (netPackBlow(m) << 3));   // 下 3 ビット: 状態、上 5 ビット: 吹き飛んでいる向き（0 = 吹き飛んでいない）
  v.setUint8(o + 20, Math.max(0, Math.min(255, Math.round(m.boostGauge * 2.55))));
  v.setUint8(o + 21, (netPackArm(m, 'LEFT') << 4) | netPackArm(m, 'RIGHT'));
  // 見た目の状態
  const sp = Math.max(0, NET_STABLE_PHASES.indexOf(m.guardHold && !isStableBurstEngaged(m) ? 'GUARD' : m.stableBurst ? m.stableBurst.phase : 'NONE'));
  v.setUint8(o + 22, sp | (isCoverActive(m) ? NET_V_COVER : 0) | (m.airBrakeActive && m.airBrakeTimer > 0 ? NET_V_RETRO : 0)
    | ((m.leftMeleeSwingTimer || 0) > 0 ? NET_V_MELEE_L : 0) | ((m.rightMeleeSwingTimer || 0) > 0 ? NET_V_MELEE_R : 0)
    | (m.thrusterKickType === 'RETRO' ? NET_V_KICK_RETRO : 0) | (m.vault ? NET_V_VAULT : 0));
  v.setUint8(o + 23, (m.thrusterKickSerial || 0) & 0xff);
  v.setUint8(o + 24, Math.max(0, Math.min(255, Math.round((m.thrusterKick || 0) * 100))));
  const kd = m.thrusterKickDir;
  v.setUint8(o + 25, kd ? netYawToU16(Math.atan2(kd.x, kd.z)) >> 8 : 0);
  v.setInt8(o + 26, kd ? Math.round(THREE.MathUtils.clamp(kd.y, -1, 1) * 127) : 0);
  // シールドの割合（0〜255。少しでも残っていれば 1 以上）
  v.setUint8(o + 27, m.shieldMax > 0 ? Math.max(0, Math.min(255, Math.ceil((m.shield / m.shieldMax) * 255))) : 0);
}
function netReadMech(v, o) {
  const flags = v.getUint8(o + 18);
  const eq = v.getUint8(o + 21);
  return {
    x: v.getInt16(o) / NET_POS_SCALE, y: v.getInt16(o + 2) / NET_POS_SCALE, z: v.getInt16(o + 4) / NET_POS_SCALE,
    vx: v.getInt16(o + 6) / NET_VEL_SCALE, vy: v.getInt16(o + 8) / NET_VEL_SCALE, vz: v.getInt16(o + 10) / NET_VEL_SCALE,
    yaw: netU16ToYaw(v.getUint16(o + 12)), pitch: v.getInt16(o + 14) / NET_PITCH_SCALE,
    hp: v.getUint16(o + 16), flags,
    destroyed: !!(flags & NET_F_DESTROYED), locked: !!(flags & NET_F_LOCKED),
    grounded: !!(flags & NET_F_GROUNDED), drop: !!(flags & NET_F_DROP), overheated: !!(flags & NET_F_OVERHEAT),
    state: NET_STATES[v.getUint8(o + 19) & 7] || 'IDLE', blow: v.getUint8(o + 19) >> 3, slideWreck: (v.getUint8(o + 19) & 7) === NET_STATE_SLIDE_WRECK, boost: v.getUint8(o + 20) / 2.55,
    left: eq >> 4, right: eq & 15,
    vis: v.getUint8(o + 22), kickSerial: v.getUint8(o + 23), kick: v.getUint8(o + 24) / 100,
    kickYaw: netU16ToYaw(v.getUint8(o + 25) << 8), kickY: v.getInt8(o + 26) / 127,
    shield: v.getUint8(o + 27) / 255
  };
}

// 向き・ロックオンのヘッダー（操作コマンドのまとめと、向きだけのパケットで共通）: u16 yaw, i16 pitch, u8 flags
function netWriteAimHeader(v, o) {
  v.setUint16(o, netYawToU16(mech.yaw));
  v.setInt16(o + 2, netClampI16(mech.pitch * NET_PITCH_SCALE));
  const locked = !!(lockSystem.lockedTarget && lockSystem.lockedTarget === netMatch.rival);
  v.setUint8(o + 4, locked ? NET_F_LOCKED : 0);
}

// ---------------------------------------------------------------- 試合の開始・終了
// ホストの「対戦開始」（js/20-net-link.js のボタン）
function netHostStartMatch() {
  if (!BMNet.isConnected() || BMNet.role !== 'host') return;
  if (BMNet.guestCount() > 1) { netPartyStartAsHost(); return; }      // 3 台以上は乱戦（15m-net-party.js）
  const seed = makeMatchSeed();
  const log = typeof netLogRequested === 'function' && netLogRequested();
  BMNet.sendCtrl({ t: 'start', seed, area: currentAreaKey, weather: cityWeather, log, load: testBattleOptions.own, len: vsLength });
  netBeginMatch('host', seed, currentAreaKey, cityWeather, log, vsLength);
}

function netBeginMatch(role, seed, area, weather, log = false, len = 300) {
  if (isLoadoutOpen()) { saveTestBattleOptions(); closeTestBattleOptions(); }   // 武装を選んでいる途中で始まったら、いまの選択で出る
  closeModelViewer();   // ビューワーが預かっている弾・敵・障害物を、試合を作る前に戻す
  // 市街地の天候はホストに揃える（参加側の端末の選択は保存したまま変えない）
  if (CITY_WEATHERS[weather] && weather !== cityWeather) { setCityWeather(weather, false); if (typeof updateWeatherButtonsUI === 'function') updateWeatherButtonsUI(); }
  closeNetLobby(true);
  paramEditorSetSuspended(true);   // 両方の端末で docs の表の値を使う（パラメータエディタの差分は試合のあいだ外す）
  netMatch.round++;
  resetNetMatchState(role);
  netMatch.setup = { role, len, peer: readNetPeerSetup() };      // リプレイに残す（01h-replay-net.js）
  leaveControlTest();
  applyEnemyOptions(true, 'NO_RIVAL');
  if (BATTLE_AREAS[area] && currentAreaKey !== area) switchBattleArea(area);
  netRivalFrame = netMatch.setup.peer.frame;
  startModeWithLoadout('DUEL', readPeerLoadout(BMNet.peerProfile && BMNet.peerProfile.load), { seed });
  setupNetRival(role, netMatch.setup.peer);
  beginVsMatch(len, true);   // 制限時間とスコア（15k-vs-match.js）
  if (log) netLogStart(); else netLogStop();   // 通信ログ（15d-net-log.js）
  showActionFeedback(tx('fb.net_start', { area: (BATTLE_AREAS[currentAreaKey] || {}).label || '' }), bmCss('emerald-400'));
}

// 送受信の記録などを、試合の始めの状態に戻す
function resetNetMatchState(role) {
  Object.assign(netMatch, { active: true, role, rttMs: 0, clockOffsetMs: null, lastPingMs: -1e9, outCmds: [], lastAimSendMs: -1e9, lastSnapSendMs: -1e9, seqOut: 0, snapSeqIn: -1, aimSeqIn: -1, interp: [], ownSnap: null,
    lastSnapTick: -1e9, lastAimTick: -1e9, sentDead: null, remoteTickOff: null, remoteTickFromCmd: false, aimOffs: [], aimOffBaseAtCmd: null, tbSamples: [], tbBase: null, interpDelayMs: NET_INTERP_DELAY_MS, hist: [], corr: null, aimTarget: null, clock: 0 });
  netMatch.stats = { snapIn: 0, snapOut: 0, cmdOut: 0, aimOut: 0, bytesOut: 0, corrections: 0, snaps: 0, shotOut: 0, shotIn: 0 };
}
// 相手の名前・機体・色（試合のあいだ変わらない分）
function readNetPeerSetup() {
  const p = BMNet.peerProfile || {};
  return { pilot: pilotDisplayName(p.pilot || '', 'pilot'), mech: pilotDisplayName(p.mech || '', 'mech'), emblem: netPeerEmblem(p), color: typeof p.color === 'string' ? p.color : '',
    frame: typeof p.frame === 'string' && Object.hasOwn(FRAME_BODIES, p.frame) ? p.frame : 'FRAME', sid: typeof p.sid === 'string' ? p.sid : '' };
}
// 試合を作ったあと、ライバル機を相手の機体にする
function setupNetRival(role, peer) {
  const e = enemies.find((u) => u.kind === 'RIVAL');
  netMatch.rival = e || null;
  if (!e) return;
  e.netControlled = true;
  e.mech.netMirror = false; e.mech.netPrevVis = 0; e.mech.netKickSerial = undefined;
  e.name = peer.pilot;
  e.profile = { pilot: peer.pilot, mech: peer.mech, get emblem() { return replay.on || !BMNet.peerProfile ? peer.emblem : netPeerEmblem(BMNet.peerProfile); } };
  applyMechPaint(e.rig, 'peer', decodeMechPaint(peer.color), RIVAL_PALETTE);   // 相手の機体カラー（標準のままなら、今までのライバル機の色）
  // クライアントはライバル機の出撃地点から、ホストは自機の出撃地点から（両端末で同じ配置に揃える）
  if (role === 'client') netSwapMechPlacement(mech, e.mech);
}

function netSwapMechPlacement(a, b) {
  const pos = a.pos.clone(), vel = a.vel.clone(), yaw = a.yaw, drop = a.dropLocked, g = a.isGrounded;
  a.pos.copy(b.pos); a.vel.copy(b.vel); a.yaw = b.yaw; a.dropLocked = b.dropLocked; a.isGrounded = b.isGrounded;
  b.pos.copy(pos); b.vel.copy(vel); b.yaw = yaw; b.dropLocked = drop; b.isGrounded = g;
}

// メインメニューへ戻るとき（openMainMenu から）: 相手に知らせて切断する
function netOnOpenMainMenu() {
  netRivalFrame = null;
  if (netParty.on) { netPartyLeave(); return; }      // 3 台以上の対戦（15m-net-party.js）
  if (!netMatch.active) return;
  netMatch.active = false;
  netLogStop();
  paramEditorSetSuspended(false);
  BMNet.sendCtrl({ t: 'leave' });
  setTimeout(() => BMNet.close(), 300);   // leave が届く時間を置いてから閉じる
}

function netEndByPeer(message) {
  if (!netMatch.active || replay.on) return;
  netMatch.active = false;
  netLogStop();
  paramEditorSetSuspended(false);
  BMNet.close();
  syncReplayButtons();
  if (vsOnPeerLeft(message)) return;   // 結果画面なら、結果は残す
  openMainMenu();
  showActionFeedback(message, bmCss('amber-400'), 4);
}

// ---------------------------------------------------------------- 受信
BMNet.on('ctrl', (m) => {
  // 通信ログ（15d-net-log.js）: 受信。射撃は相手が送ってから届くまでの時間も
  if (netLog.on && !netLog.party && m.t !== 'logb') netLogEv('R', m.t, '-', Number.isFinite(m.at) && netMatch.clockOffsetMs !== null ? 'leadMs=' + netR(performance.now() - (m.at - netMatch.clockOffsetMs), 10) : '');
  if (m.t === 'start' && BMNet.role === 'client') {
    netReceiveLoadout(m.load);
    netBeginMatch('client', m.seed >>> 0, m.area, m.weather, !!m.log, m.len);
    netSendLoadout();
  } else if (m.t === 'loadout') netInput({ c: m });
  else if (m.t === 'leave') netEndByPeer(tx('net.peer_left'));
  else if (m.t === 'vs' || m.t === 'fx') netInput({ c: m });
  else if (m.t === 'shot' || m.t === 'gren') { m.lead = netLeadSec(m.at); netInput({ c: m }); }      // 先に進める時間は、届いたときの時計で決めて一緒に残す
  else if (m.t === 'ping') { BMNet.sendCtrl({ t: 'pong', ts: m.ts, rt: performance.now() }); netLogEv('T', 'pong', '-'); }
  else if (m.t === 'pong' && Number.isFinite(m.ts)) {
    const now = performance.now();
    const rtt = Math.max(0, now - m.ts);
    netInput({ r: netMatch.rttMs > 0 ? netMatch.rttMs * 0.8 + rtt * 0.2 : rtt });
    // 時計のずれ: 相手が pong を作った時刻は、こちらの ping と受信のちょうど中間とみなす
    if (Number.isFinite(m.rt)) {
      const off = m.rt - (m.ts + now) / 2;
      netMatch.clockOffsetMs = netMatch.clockOffsetMs === null ? off : netMatch.clockOffsetMs * 0.8 + off * 0.2;
    }
    netLogEv('Y', netR(rtt, 10), netMatch.clockOffsetMs === null ? '-' : netR(netMatch.clockOffsetMs, 10));
  }
});
BMNet.on('open', () => { netMatch.round = 0; });
BMNet.on('lost', () => netEndByPeer(tx('net.lost')));
BMNet.on('ctrlBin', (buf) => {
  if (!netIsHost() || buf.byteLength < NET_CMD_HDR) return;
  const v = new DataView(buf);
  if (v.getUint8(0) !== netMsgType(NET_MSG_CMD)) return;
  netLogEv('R', 'cmd', buf.byteLength);
  netInput({ b: 'cmd' }, buf);
});
// ホスト: 参加側の操作
function netReceiveCommands(buf) {
  const v = new DataView(buf);
  netApplyRemoteAim(v, 1, true);   // 操作の向きはそのまま（フリックの方向などが変わらないように）
  netNoteRemoteTick(v.getUint32(6), true);
  const rm = netMatch.rival && netMatch.rival.mech;
  if (!rm) return;
  let o = NET_CMD_HDR;
  while (o < buf.byteLength) {
    const code = v.getUint8(o++);
    if (code === NET_CMD_CODES.TAP) queueMechCommand(rm, { type: 'TAP' });
    else if (code === NET_CMD_CODES.FLICK) { queueMechCommand(rm, { type: 'FLICK', dx: v.getInt16(o), dy: v.getInt16(o + 2) }); o += 4; }
    else if (code === NET_CMD_CODES.RETRO) { queueMechCommand(rm, { type: 'RETRO', initial: v.getUint8(o) === 1 }); o += 1; }
    else if (code === NET_CMD_CODES.EQUIP) {
      const arm = v.getUint8(o) === 0 ? 'LEFT' : 'RIGHT', code2 = v.getUint8(o + 1), weapon = NET_WEAPON_KEYS[code2 & 7], slot = WEAPON_SLOTS[(code2 >> 4) - 1];
      if (weapon) queueMechCommand(rm, { type: 'EQUIP', arm, weapon, ...(slot && { slot }) });
      o += 2;
    } else break;   // 知らない種類（版の違い）は残りを捨てる
  }
}
BMNet.on('state', (buf) => {
  if (!netMatch.active || buf.byteLength < 1) return;
  const v = new DataView(buf);
  if ((v.getUint8(0) & 15) !== (netMatch.round & 15)) return;   // 前の試合の便
  const type = v.getUint8(0) & 0xf0;
  if (type === NET_MSG_AIM && netIsHost() && buf.byteLength >= NET_AIM_BYTES) {
    const seq = v.getUint16(1);
    if (!netSeqNewer(seq, netMatch.aimSeqIn)) return;   // 順序なしのチャネルなので、古いものは捨てる
    netMatch.aimSeqIn = seq;
    netLogEv('R', 'aim', seq);
    netInput({ b: 'aim' }, buf);
  } else if (type === NET_MSG_SNAP && netIsClient() && buf.byteLength >= NET_SNAP_BYTES) {
    const seq = v.getUint16(1);
    if (!netSeqNewer(seq, netMatch.snapSeqIn)) return;
    netMatch.snapSeqIn = seq;
    netMatch.stats.snapIn++;
    netLogEv('R', 'snap', seq);
    netNoteSnapTiming(v.getUint32(3), performance.now());
    netInput({ b: 'snap' }, buf);
  }
});
// 参加側: スナップショット
function netReceiveSnapshot(buf) {
  const v = new DataView(buf), hostTick = v.getUint32(3), ackTick = v.getUint32(7);
    const opp = netReadMech(v, NET_SNAP_HDR);           // ホストの自機＝こちらの相手
    const own = netReadMech(v, NET_SNAP_HDR + NET_MECH_BYTES);
    own.ackTick = ackTick;
    netReceiveOpponent(opp, hostTick);
    netMatch.ownSnap = own;
}
// 届いたものをゲームに当てる入口。v: { c: ctrl の JSON } / { r: 往復時間 } / { b: 'cmd'・'aim'・'snap' }＋中身 buf
// 試合を変えるものは必ずここを通す（リプレイは、同じ刻みに同じものをここへ入れ直して再現する。01h-replay-net.js）
function netInput(v, buf) {
  if (replay.on) return;
  noteNetInput(v, buf);
  runNetInput(v, buf);
}
function runNetInput(v, buf) {
  const was = replay.sim;
  replay.sim = true;      // この中で起きる変化は、届いたものから作り直せるので、別には残さない
  try {
    if (v.r !== undefined) netMatch.rttMs = v.r;
    else if (v.b === 'cmd') netReceiveCommands(buf);
    else if (v.b === 'aim') { const d = new DataView(buf); netApplyRemoteAim(d, 3, false); netNoteRemoteTick(d.getUint32(8), false); }
    else if (v.b === 'snap') netReceiveSnapshot(buf);
    else if (v.c.t === 'vs') receiveVsState(v.c);
    else if (v.c.t === 'shot') netReplayShot(v.c);
    else if (v.c.t === 'gren') netReplayGrenade(v.c);
    else if (v.c.t === 'loadout') netReceiveLoadout(v.c.load);
    else if (v.c.t === 'fx' && v.c.k === 'crash' && netMatch.active && Array.isArray(v.c.p) && Array.isArray(v.c.n)) spawnCrashEffect(new THREE.Vector3(...v.c.p), v.c.n[0], v.c.n[1], v.c.s);
  } finally { replay.sim = was; }
}

// ホスト: クライアントの向き・ロックオンをライバル機に当てる
function netApplyRemoteAim(v, o, exact) {
  const e = netMatch.rival;
  if (!e) return;
  const m = e.mech;
  const yaw = netU16ToYaw(v.getUint16(o)), pitch = v.getInt16(o + 2) / NET_PITCH_SCALE;
  if (exact) { m.yaw = yaw; m.pitch = pitch; netMatch.aimTarget = null; }
  else netMatch.aimTarget = { yaw, pitch };   // 00284: 向きだけの便は、ステップごとに少しずつ寄せる（netAfterSimStep）
  m.aim.pendingYaw = 0;
  m.aim.pendingPitch = 0;
  netSetRivalLock(e, !!(v.getUint8(o + 4) & NET_F_LOCKED));
}

// 00284 ホスト: 参加側のステップ番号と、こちらで実行するステップ番号の差を覚える。
// スナップショットに「参加側のどのステップの位置に当たるか」を載せ、参加側は同じ時点の自分の位置と比べる（遅れの分の偏りが出ない）
// 対応は操作の便で決める（ホストの動きは操作を実行した時点で決まるため）。向きだけの便は届き方の揺れで1〜2ステップぶれるので、
// 操作がまだ一度も届いていないときだけ使う
// 00287: どちらかの端末が処理落ちでステップを飛ばすと、対応がずれたまま次の操作まで続く（ログで 0.37m のずれが約 1 秒）。
// 向きの便（30Hz）の差の中央値を見張り、操作が届いたときから 2 ステップ以上動いたら、その分だけ対応を動かす
function netNoteRemoteTick(clientTick, fromCommand) {
  const off = clientTick - simTick;
  if (fromCommand) {
    netMatch.remoteTickOff = off;
    netMatch.remoteTickFromCmd = true;
    netMatch.aimOffBaseAtCmd = netAimOffMedian();
    return;
  }
  const a = netMatch.aimOffs;
  a.push(off);
  if (a.length > NET_AIM_OFF_WINDOW) a.shift();
  if (!netMatch.remoteTickFromCmd) { netMatch.remoteTickOff = off; return; }
  const med = netAimOffMedian();
  if (med === null) return;
  if (netMatch.aimOffBaseAtCmd === null) { netMatch.aimOffBaseAtCmd = med; return; }
  const shift = med - netMatch.aimOffBaseAtCmd;
  if (Math.abs(shift) >= NET_TICK_SHIFT_MIN) {
    netMatch.remoteTickOff += shift;
    netMatch.aimOffBaseAtCmd = med;
    netLogEv('S', shift, netMatch.remoteTickOff);
  }
}
function netAimOffMedian() {
  const a = netMatch.aimOffs;
  if (a.length < 5) return null;
  const b = a.slice().sort((p, q) => p - q);
  return b[b.length >> 1];
}

// 00284 参加側: スナップショットの届いた時刻から、ホストのステップ時刻をこちらの時計に直す基準と、届き方の揺れを測る
function netNoteSnapTiming(hostTick, nowMs) {
  const sample = nowMs - hostTick * SIM_DT * 1000;
  const a = netMatch.tbSamples;
  a.push(sample);
  if (a.length > NET_JITTER_WINDOW) a.shift();
  let base = Infinity;
  for (let i = Math.max(0, a.length - NET_TIMEBASE_WINDOW); i < a.length; i++) base = Math.min(base, a[i]);
  netMatch.tbBase = base;
  // 揺れ（基準より遅れて届いた分）の 98% 値 ＋ 送信間隔 ＋ ゆとり 6ms を補間の遅れにする
  // （00284 の実機ログ: 1〜2 秒おきに 25〜39ms 遅れる便があり、98% 値なら補間が間に合わない便はほぼ無くなる。静かな回線では短くなる）
  const late = a.map((x) => x - base).sort((p, q) => p - q);
  const p98 = late[Math.min(late.length - 1, Math.floor(late.length * 0.98))];
  const want = 1000 / NET_SNAPSHOT_HZ + Math.max(10, p98) + 6;
  netMatch.interpDelayMs = Math.max(NET_INTERP_DELAY_MIN, Math.min(NET_INTERP_DELAY_MAX, want));
}

// ライバル機（相手）のロックオン。相手から見た目標は、この端末の自機（playerAsTarget）
function netSetRivalLock(e, locked) {
  const lock = e.mech.lock;
  const want = locked && e.alive && playerAsTarget.alive ? playerAsTarget : null;
  if (lock.lockedTarget === want) return;
  lock.lockedTarget = want;
  if (!want) { lock.left = createArmLockState(); lock.right = createArmLockState(); }
}

// クライアント: 相手機のスナップショット（HP・撃破・装備・ロックオンはすぐ反映、位置は補間用に貯める）
function netReceiveOpponent(s, hostTick) {
  const e = netMatch.rival;
  if (!e) return;
  const m = e.mech;
  e.hp = s.hp;
  if (!s.destroyed) m.shield = s.shield * m.shieldMax;
  m.state = s.state;
  m.boostGauge = s.boost;
  m.overheated = s.overheated;
  netApplyArm(m, 'LEFT', s.left);
  netApplyArm(m, 'RIGHT', s.right);
  if (s.destroyed && e.alive) {
    e.hp = 0;
    netApplyFatalBlow(m, s);
    onEnemyHpDepleted(e);
    e.respawnTimer = 1e9;      // 再出撃はホストの合図（撃破の印が消えたとき）で
  } else if (!s.destroyed && !e.alive) {
    e.respawnTimer = 0;
    netMatch.interp.length = 0;  // 残骸の位置から補間しない
  }
  netSetRivalLock(e, s.locked);
  if (s.destroyed) return;
  netMatch.interp.push({ tick: hostTick, t: 0, x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, yaw: s.yaw, pitch: s.pitch, grounded: s.grounded, drop: s.drop,
    vis: s.vis, kickSerial: s.kickSerial, kick: s.kick, kickYaw: s.kickYaw, kickY: s.kickY });
  if (netMatch.interp.length > 32) netMatch.interp.splice(0, netMatch.interp.length - 32);
}

// ---------------------------------------------------------------- 固定ステップごと（17-main-loop.js から）
function netAfterSimStep() {
  if (netMatch.role !== 'client') {
    // ホスト: 相手の向き（30Hz）をならして当てる
    const tg = netMatch.aimTarget, e = netMatch.rival;
    if (tg && e) {
      e.mech.yaw += wrapAngle(tg.yaw - e.mech.yaw) * NET_AIM_SMOOTH;
      e.mech.pitch += (tg.pitch - e.mech.pitch) * NET_AIM_SMOOTH;
    }
    return;
  }
  if (netMatch.ownSnap) { netApplyOwnSnapshot(netMatch.ownSnap); netMatch.ownSnap = null; }
  netApplyOwnCorrection();
  netRecordOwnHistory();
  netApplyOpponentInterp(stepNetClock());
}

// 00284 参加側: 自機の位置をステップ番号ごとに覚える（ホストの位置と同じ時点どうしで比べるため）
function netRecordOwnHistory() {
  const h = netMatch.hist;
  h.push({ tick: simTick, x: mech.pos.x, y: mech.pos.y, z: mech.pos.z, vx: mech.vel.x, vy: mech.vel.y, vz: mech.vel.z });
  if (h.length > NET_HIST_TICKS) h.shift();
}
function netFindOwnHistory(tick) {
  const h = netMatch.hist;
  if (!h.length) return null;
  const i = tick - h[0].tick;
  return i >= 0 && i < h.length && h[i].tick === tick ? h[i] : null;
}
// まだ寄せていないずれを、ステップごとに少しずつ当てる（履歴も同じだけずらす＝次の比較で二重に直さない）
function netApplyOwnCorrection() {
  const c = netMatch.corr;
  if (!c || mech.isDestroyed) return;
  const dx = c.x * NET_CORR_RATE, dy = c.y * NET_CORR_RATE, dz = c.z * NET_CORR_RATE;
  mech.pos.x += dx; mech.pos.y += dy; mech.pos.z += dz;
  for (const p of netMatch.hist) { p.x += dx; p.y += dy; p.z += dz; }
  c.x -= dx; c.y -= dy; c.z -= dz;
  if (Math.hypot(c.x, c.y, c.z) < 0.005) netMatch.corr = null;
}

// 自機: HP・撃破・再出撃はホストに従い、位置は予測とのずれを直す
function netApplyOwnSnapshot(s) {
  if (s.destroyed && !mech.isDestroyed) {
    mech.hp = 0;
    netApplyFatalBlow(mech, s);
    destroyPlayerMech();
    mech.respawnTimer = 1e9;   // 再出撃はホストの合図で
    netMatch.hist.length = 0; netMatch.corr = null;
    return;
  }
  if (!s.destroyed && mech.isDestroyed) { mech.respawnTimer = 0; netMatch.hist.length = 0; netMatch.corr = null; return; }
  if (s.destroyed) return;
  netApplyBlow(mech, s.blow, true);
  if (s.hp < mech.hp) { mech.hp = s.hp; triggerArmorDamageEffect(); }
  else mech.hp = s.hp;
  mech.shield = s.shield * mech.shieldMax;
  // 00284: ホストの位置は「参加側のどのステップに当たるか」（ackTick）が分かるので、そのときの自分の位置と比べる。
  // 遅れの分の偏り（以前は常に 0.1〜0.26m 後ろへ引っ張られていた）が出ない。ずれは少しずつ寄せる（netApplyOwnCorrection）
  const past = s.ackTick !== NET_NO_TICK ? netFindOwnHistory(s.ackTick) : null;
  if (past) {
    const cx = s.x - past.x, cy = s.y - past.y, cz = s.z - past.z;
    const err = Math.hypot(cx, cy, cz);
    if (err > NET_SNAP_DIST) {
      mech.pos.set(mech.pos.x + cx, mech.pos.y + cy, mech.pos.z + cz);
      mech.vel.set(s.vx, s.vy, s.vz);
      mech.dropLocked = s.drop;
      netMatch.hist.length = 0; netMatch.corr = null;
      netMatch.stats.snaps++;
      netLogEv('E', netR(err), 'snap');
    } else if (err > NET_CORR_MIN) {
      netMatch.corr = { x: cx, y: cy, z: cz };   // 履歴は寄せた分だけずらしてあるので、足さずに置き換える
      netMatch.stats.corrections++;
      netLogEv('E', netR(err), 'blend');
    } else netMatch.corr = null;
    // 00287: 速度の差も直す。ホストでだけ起きた吹き飛び（近接・爆風・被弾の勢い）を受け取らないと、位置だけ寄せても離れ続ける
    // （ログ: 近接を受けた直後に 1.2m 前後のずれが 0.5〜1 秒続いた）。次のスナップショットの比べる時点は、たいてい当てた後のステップになる
    const dvx = s.vx - past.vx, dvy = s.vy - past.vy, dvz = s.vz - past.vz;
    const dv = Math.hypot(dvx, dvy, dvz);
    if (dv > NET_VEL_CORR_MIN && err <= NET_SNAP_DIST) {
      mech.vel.x += dvx * NET_VEL_CORR; mech.vel.y += dvy * NET_VEL_CORR; mech.vel.z += dvz * NET_VEL_CORR;
      netLogEv('E', netR(dv), 'vel');
    }
    return;
  }
  // 対応するステップが分からないとき（開始直後・再出撃直後）: 片道の遅れの分だけ速度で進めてから比べる
  const lag = Math.min(0.1, netEstimateOneWaySec());
  const ex = s.x + s.vx * lag - mech.pos.x, ey = s.y + s.vy * lag - mech.pos.y, ez = s.z + s.vz * lag - mech.pos.z;
  const err = Math.hypot(ex, ey, ez);
  if (err > NET_SNAP_DIST) {
    mech.pos.set(s.x + s.vx * lag, s.y + s.vy * lag, s.z + s.vz * lag);
    mech.vel.set(s.vx, s.vy, s.vz);
    mech.dropLocked = s.drop;
    netMatch.stats.snaps++;
    netLogEv('E', netR(err), 'snap');
  } else if (err > NET_BLEND_MIN) {
    mech.pos.x += ex * NET_BLEND; mech.pos.y += ey * NET_BLEND; mech.pos.z += ez * NET_BLEND;
    netMatch.stats.corrections++;
    netLogEv('E', netR(err), 'blend');
  }
}
// 片道の遅れの目安（往復時間が分かれば半分。分からなければ 20ms）
function netEstimateOneWaySec() { return (netMatch.rttMs > 0 ? netMatch.rttMs / 2 : 20) / 1000; }

// 参加側: いま映すホストの時刻（ms。ホストのステップ時刻で数える）。1ステップごとに 0.1ms 単位の進みとして数え、リプレイにはその進みを残す
function stepNetClock() {
  const d = replay.on ? replay.rec.clk[simTick] || 0 : Math.round((performance.now() - netMatch.interpDelayMs - (netMatch.tbBase || 0)) * 10) - netMatch.clock;
  noteNetClock(d);
  netMatch.clock += d;
  return netMatch.clock / 10;
}
// 相手機: NET_INTERP_DELAY_MS 前の位置を、前後のスナップショットから補間する
function netApplyOpponentInterp(t) { netApplyInterpTo(netMatch.rival, netMatch.interp, t); }
// 00524: 3 台以上の対戦でも、相手ごとに同じ補間を使う（15m-net-party.js）。t は相手の時刻（ms）
function netApplyInterpTo(e, buf, t) {
  if (!e || !e.alive || buf.length === 0) return;
  const m = e.mech;
  // 00284: 各スナップショットの時刻は、届いた時刻ではなくホストのステップ時刻（いちばん早く届いた便を基準にこちらの時計へ直す）。
  // Wi-Fi で一部の便が 25〜40ms 遅れても、補間の間隔は揃ったまま（カクつかない）
  for (const s of buf) s.t = s.tick * SIM_DT * 1000;
  while (buf.length >= 3 && buf[1].t <= t) buf.shift();   // 使い終わった古いものを捨てる（前後の2つは残す）
  let a = buf[0], b = buf[1];
  if (!b || t >= b.t) {
    // 次がまだ届いていない: 最後のものから速度で先読み
    const last = b || a;
    const dt = Math.min(NET_EXTRAPOLATE_MAX_MS, Math.max(0, t - last.t)) / 1000;
    if (dt > 0) netLogExtrapolate(e, dt * 1000);
    m.pos.set(last.x + last.vx * dt, last.y + last.vy * dt, last.z + last.vz * dt);
    m.vel.set(last.vx, last.vy, last.vz);
    m.yaw = last.yaw; m.pitch = last.pitch; m.isGrounded = last.grounded; m.dropLocked = last.drop;
  } else if (t <= a.t) {
    m.pos.set(a.x, a.y, a.z); m.vel.set(a.vx, a.vy, a.vz); m.yaw = a.yaw; m.pitch = a.pitch; m.isGrounded = a.grounded; m.dropLocked = a.drop;
  } else {
    const k = (t - a.t) / Math.max(1, b.t - a.t);
    m.pos.set(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
    m.vel.set(a.vx + (b.vx - a.vx) * k, a.vy + (b.vy - a.vy) * k, a.vz + (b.vz - a.vz) * k);
    m.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * k;
    m.pitch = a.pitch + (b.pitch - a.pitch) * k;
    m.isGrounded = b.grounded; m.dropLocked = b.drop;
  }
  m.aim.pendingYaw = 0;
  m.aim.pendingPitch = 0;
  m.commands.length = 0;
  e.rig.root.position.copy(m.pos);
  // 見た目の状態は、いま映している時刻までに届いた最新のもの（位置と同じく NET_INTERP_DELAY_MS 遅らせる）
  let cur = null;
  for (const s of buf) if (s.t <= t) cur = s;
  if (cur) netApplyOpponentVisual(m, cur);
}

// 参加側: 相手機の見た目の状態を当てる（相手の端末で起きた行動のエフェクトを出す。シミュレーションでは決めない）
function netApplyOpponentVisual(m, s) {
  if (s.vis === undefined) return;
  m.netMirror = true;   // 14-simulation.js: 安定射撃モード・カバーの出入りは自分で判定しない
  const sent = NET_STABLE_PHASES[s.vis & NET_V_STABLE_MASK] || 'NONE', phase = sent === 'GUARD' ? 'NONE' : sent;
  const t = m.stableBurst;
  if (phase !== t.phase) {
    if (phase === 'DEPLOYING' || (phase === 'ANCHORED' && t.phase === 'NONE')) { enterStableBurstMode(m); if (phase === 'ANCHORED') t.timer = MECH_PARAMS.STABLE_BURST_DEPLOY_TIME; }
    if (phase === 'NONE') exitStableBurstMode(m);
    t.phase = phase;
  }
  m.guardHold = sent === 'GUARD';
  const cover = !!(s.vis & NET_V_COVER);
  if (cover && !m.cover.active) { m.cover.baseYaw = m.yaw; if (t.phase === 'NONE') for (const h of getStableBurstHeelPoints(m)) spawnParticles(h, new THREE.Vector3(0, 1.2, 0), bmHex('amber-400'), 4, 2.2); }
  m.cover.active = cover;
  m.cover.corner = cover && !findTouchingCoverObstacle(m) ? findCornerCover(m, true) : null;      // 角撃ちかどうかは、置かれた場所から決める（11m）
  if ((s.vis & NET_V_VAULT) && !(m.netPrevVis & NET_V_VAULT)) startMirroredVault(m);
  if (s.vis & NET_V_RETRO) { m.airBrakeActive = true; m.airBrakeTimer = Math.max(m.airBrakeTimer, 0.1); }
  if ((s.vis & NET_V_MELEE_L) && !(m.netPrevVis & NET_V_MELEE_L)) mirrorMeleeAttack(m, 'LEFT');
  if ((s.vis & NET_V_MELEE_R) && !(m.netPrevVis & NET_V_MELEE_R)) mirrorMeleeAttack(m, 'RIGHT');
  m.netPrevVis = s.vis;
  netApplyBlow(m, s.blow || 0, false);
  // 噴射の「ドンッ」: 相手の端末で起きた回数（serial）が進んだら、同じ強さ・向きで
  if (m.netKickSerial === undefined) m.netKickSerial = s.kickSerial;
  if (s.kickSerial !== m.netKickSerial) {
    m.netKickSerial = s.kickSerial;
    if (s.kick > 0.05) {
      if (!m.thrusterKickDir) m.thrusterKickDir = new THREE.Vector3();
      const h = Math.sqrt(Math.max(0, 1 - s.kickY * s.kickY));
      m.thrusterKickDir.set(Math.sin(s.kickYaw) * h, s.kickY, Math.cos(s.kickYaw) * h);
      m.thrusterKick = Math.max(m.thrusterKick || 0, s.kick);
      m.thrusterFlash = Math.max(m.thrusterFlash || 0, s.kick);
      m.thrusterKickSerial = (m.thrusterKickSerial || 0) + 1;
      m.thrusterKickType = (s.vis & NET_V_KICK_RETRO) ? 'RETRO' : 'TAP';
    }
  }
}

// 衝突の破壊エフェクト: 自分の機体が壁にぶつかったら相手にも知らせる（相手の端末ではその機体の衝突を判定しないので。11f-crash.js）
function netSendCrashFx(p, nx, nz, speed) {
  if (netParty.on) { netPartySendCtrl({ t: 'pfx', p: [netR(p.x), netR(p.y), netR(p.z)], n: [netR(nx, 1000), netR(nz, 1000)], sp: netR(speed, 10) }); return; }
  if (!netMatch.active || !BMNet.isConnected()) return;
  BMNet.sendCtrl({ t: 'fx', k: 'crash', p: [netR(p.x), netR(p.y), netR(p.z)], n: [netR(nx, 1000), netR(nz, 1000)], s: netR(speed, 10) });
  netLogEv('T', 'fx', 'crash');
}
function netIsOpponentMech(u) {
  if (netParty.on) return Boolean(u && u !== mech && u.ownerUnit && u.ownerUnit.netSlot !== undefined);      // 3 台以上の対戦: ほかの全員
  return netMatch.active && !!netMatch.rival && u === netMatch.rival.mech;
}
// 対戦中か（2 台の対戦・3 台以上の対戦のどちらでも）。ほかの画面（ビューワー・エディタなど）を開かせない判定に使う
function netInAnyMatch() { return netMatch.active || netParty.on; }

// ---------------------------------------------------------------- 送信（毎フレーム、17-main-loop.js から）
function netQueueOutgoingCommand(cmd) {
  if (cmd.type === 'AIM' || replay.on) return;   // 向きそのものを送るので、回転の差分は送らない
  netMatch.outCmds.push(cmd);
}

function netFrame(nowMs) {
  if (!BMNet.isConnected()) return;
  netPing(nowMs);
  if (netMatch.role === 'client') netSendClientInput(nowMs);
  else netSendHostSnapshot(nowMs);
}

function netSendClientInput(nowMs) {
  const cmds = netMatch.outCmds;
  if (cmds.length > 0) {
    let size = NET_CMD_HDR;
    for (const c of cmds) size += c.type === 'FLICK' ? 5 : c.type === 'RETRO' ? 2 : c.type === 'EQUIP' ? 3 : 1;
    const buf = new ArrayBuffer(size);
    const v = new DataView(buf);
    v.setUint8(0, netMsgType(NET_MSG_CMD));
    netWriteAimHeader(v, 1);
    const turned = cmds.find((c) => c.type === 'FLICK' && c.yaw !== undefined);
    if (turned) v.setUint16(1, netYawToU16(turned.yaw));   // スワイプの分を戻しているフリックは、回る前の向きが基準（12-touch-input.js）
    v.setUint32(6, (cmds[0].tick >>> 0));   // 00284: この操作を実行した参加側のステップ番号
    let o = NET_CMD_HDR;
    for (const c of cmds) {
      v.setUint8(o++, NET_CMD_CODES[c.type] || 0);
      if (c.type === 'FLICK') { v.setInt16(o, netClampI16(c.dx)); v.setInt16(o + 2, netClampI16(c.dy)); o += 4; }
      else if (c.type === 'RETRO') v.setUint8(o++, c.initial ? 1 : 0);
      else if (c.type === 'EQUIP') { v.setUint8(o, c.arm === 'LEFT' ? 0 : 1); v.setUint8(o + 1, netWeaponIndex(c.weapon) | ((WEAPON_SLOTS.indexOf(c.slot) + 1) << 4)); o += 2; }
    }
    cmds.length = 0;
    BMNet.sendCtrl(buf);
    netLogEv('T', 'cmd', size);
    netMatch.lastAimSendMs = nowMs;
    netMatch.lastAimTick = simTick;
    netMatch.stats.cmdOut++;
    netMatch.stats.bytesOut += size;
  } else if (simTick - netMatch.lastAimTick >= NET_AIM_EVERY_STEPS) {
    const buf = new ArrayBuffer(NET_AIM_BYTES);
    const v = new DataView(buf);
    v.setUint8(0, netMsgType(NET_MSG_AIM));
    v.setUint16(1, netMatch.seqOut = (netMatch.seqOut + 1) & 0xffff);
    netWriteAimHeader(v, 3);
    v.setUint32(8, simTick >>> 0);   // 00284: 参加側の次のステップ番号
    BMNet.sendState(buf);
    netLogEv('T', 'aim', netMatch.seqOut);
    netMatch.lastAimSendMs = nowMs;
    netMatch.lastAimTick = simTick;
    netMatch.stats.aimOut++;
    netMatch.stats.bytesOut += NET_AIM_BYTES;
  }
}

function netSendHostSnapshot(nowMs) {
  const e = netMatch.rival;
  if (!e) return;
  // 00284: シミュレーションのステップで数えて送る（ちょうど 20Hz）。撃破・再出撃は次を待たずにすぐ送る
  const dead = (mech.isDestroyed ? 1 : 0) | (!e.alive ? 2 : 0);
  if (simTick - netMatch.lastSnapTick < NET_SNAP_EVERY_STEPS && dead === netMatch.sentDead) return;
  netMatch.lastSnapTick = simTick;
  netMatch.lastSnapSendMs = nowMs;
  netMatch.sentDead = dead;
  const buf = new ArrayBuffer(NET_SNAP_BYTES);
  const v = new DataView(buf);
  v.setUint8(0, netMsgType(NET_MSG_SNAP));
  v.setUint16(1, netMatch.seqOut = (netMatch.seqOut + 1) & 0xffff);
  // ホストの状態は「ステップ simTick の直前」＝参加側のステップ simTick + 差 の直前に当たる（参加側は各ステップの後の位置を覚えている）
  const lastStep = Math.max(0, simTick - 1);
  v.setUint32(3, lastStep >>> 0);
  v.setUint32(7, netMatch.remoteTickOff === null ? NET_NO_TICK : ((lastStep + netMatch.remoteTickOff) >>> 0));
  const hostLocked = !!(lockSystem.lockedTarget && lockSystem.lockedTarget === e);
  netWriteMech(v, NET_SNAP_HDR, mech, mech.hp, (mech.isDestroyed ? NET_F_DESTROYED : 0) | (hostLocked ? NET_F_LOCKED : 0));
  netWriteMech(v, NET_SNAP_HDR + NET_MECH_BYTES, e.mech, e.hp, (!e.alive ? NET_F_DESTROYED : 0) | (e.mech.lock.lockedTarget ? NET_F_LOCKED : 0));
  BMNet.sendState(buf);
  netLogEv('T', 'snap', netMatch.seqOut);
  netMatch.stats.snapOut++;
  netMatch.stats.bytesOut += NET_SNAP_BYTES;
}
