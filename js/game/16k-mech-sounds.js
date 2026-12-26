// ============================================================================
// 16k-mech-sounds.js
// 機体の動きの音と環境音を、いつ・どの強さで鳴らすか（音の中身は js/10b-sound-engine.js）
//   - 見た目と同じ値（噴射の強さ・足の接地・アンカーの伸び・着地の速さ）を読むので、絵と音がそろう
//   - 機体の状態は変えない。乱数も音専用なので、対人VS の同期や指紋に影響しない
//   - ライバル機・対人VS の相手の音は、カメラからの距離と左右で小さく・こもらせて鳴らす
// 主な定義: MECH_SOUND, ENV_SOUND, getSoundEngine, playMechSound, updateMechSoundEvents, updateSoundscape
// ============================================================================
'use strict';

const MECH_SOUND = {
  KICK_MIN: 0.12,            // 「ドンッ」がこれより弱ければ鳴らさない
  LAND_MIN: 2.0, LAND_FULL: 26,      // 着地の落ちる速さ（m/秒）: 鳴り始め・最大
  SCRAPE_MIN: 2.5, SCRAPE_FULL: 24,  // 擦れる音: 地上の速さ（m/秒）
  AIR_FULL: 48,              // 風切りが最大になる速さ（m/秒）
  SERVO_FULL: 2.6,           // 旋回の速さ（ラジアン/秒）
  CHARGE_HOLD: 0.15,         // シールドの回復が途切れても、これだけは続いているとみなす（秒。対人VS は値が飛び飛びに届く）
  FAR_RANGE: 260,            // 爆発など、遠くまで届く音（10b の SOUND_CARRY）が聞こえる距離（m）
  RIVAL_RANGE: 140           // 相手の機体の音が聞こえる距離（m）
};
// 環境: space 響き、wind 風、city 遠い街のうなり、vent 換気、events [名前, 重み, 音量]、gap 間隔（秒）
const ENV_SOUND = {
  TEST_ARENA: { space: 'HALL', wind: 0, city: 0, vent: 1, gap: [9, 20], events: [['ventKnock', 3, 0.35], ['metalCreak', 1, 0.3]] },
  VOXEL_CITY: { space: 'CITY', wind: 0.5, city: 0.8, vent: 0, gap: [6, 15], events: [['farBlast', 4, 0.5], ['farGun', 3, 1.3], ['metalCreak', 2, 0.3], ['rubble', 1, 0.3], ['siren', 0.6, 0.18]] },
  TOKYO_CITY: { space: 'CITY', wind: 0.6, city: 0.65, vent: 0, gap: [4.5, 12], events: [['rubble', 4, 0.42], ['metalCreak', 4, 0.42], ['spark', 3, 0.35], ['farBlast', 3, 0.45], ['farGun', 2, 1.2], ['siren', 0.8, 0.18]] },
  KAWASAKI: { space: 'CITY', wind: 0.75, city: 0.5, vent: 0.45, gap: [4.5, 12], events: [['metalCreak', 5, 0.45], ['ventKnock', 3, 0.3], ['spark', 2, 0.3], ['rubble', 2, 0.35], ['farBlast', 3, 0.45], ['farGun', 2, 1.2], ['siren', 0.8, 0.18]] }
};
const ENV_WEATHER_WIND = { NIGHT: 0.8, DUSK: 1.0, DAY: 1.1 };   // 天候ごとの風の倍率（無い天候は 1）

const mechSound = { engine: null, ctx: null, states: new WeakMap(), tick: -1, live: false, nextEnv: 0, gust: 0, clock: 0, servo: 0, frameAcc: 0, log: null, samples: null, loading: false, retryAt: 0, uiAt: {} };

// SE と BGM の合流点。重なっても割れないように、頭だけ押さえる
function getSoundOut(ac) {
  if (mechSound.outCtx !== ac) {
    const L = ac.createDynamicsCompressor ? ac.createDynamicsCompressor() : null;
    if (L) {
      L.threshold.value = -5; L.knee.value = 4; L.ratio.value = 20; L.attack.value = 0.003; L.release.value = 0.2;
      const g = ac.createGain(); g.gain.value = 0.90;   // この部品が自動で持ち上げる分を見込み、BGM・声・効果音が全部重なっても 1 に届かない大きさにする
      L.connect(g); g.connect(ac.destination);
    }
    mechSound.outCtx = ac; mechSound.out = L || ac.destination;
  }
  return mechSound.out;
}

// 録音素材の効果音（10c）。最初に画面に触れたときに読み込む。読み込めるまでは合成の音
async function loadSoundSamples(ac) {
  mechSound.loading = true;
  try {
    const res = await fetch(`${document.getElementById('bm-game-bundle') ? '../' : ''}${SOUND_FILE}`);   // dist/ の単一HTML版は1つ上のフォルダ
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.arrayBuffer();
    mechSound.samples = await new Promise((ok, ng) => { const p = ac.decodeAudioData(data, ok, ng); if (p && p.then) p.then(ok, ng); });
  } catch (_) { mechSound.retryAt = performance.now() + 6000; }
  mechSound.loading = false;
}

function getSoundEngine() {
  const ac = MechAudio.getContext();   // 画面に触れて音が使えるようになるまでは null
  if (!ac || !MechAudio.isEnabled()) return null;
  if (mechSound.ctx !== ac) { mechSound.ctx = ac; mechSound.engine = buildSoundEngine(ac, getSeBus(ac)); }
  if (mechSound.samples) mechSound.engine.setSamples(mechSound.samples);
  return mechSound.engine;
}

const SHOT_SOUNDS = { AR: 'shotAR', SG: 'shotSG', GR: 'shotGR', ATR: 'shotATR' };
const _msV = new THREE.Vector3();
function playMechSound(name, m, k = 1, opts = {}) {
  if (mechSound.log) mechSound.log.push([name, m === mech ? 'self' : 'other', k]);   // テスト用
  const E = getSoundEngine();
  if (!E) return;
  if (m === mech) { E.play(name, { k, ...opts }); return; }
  const p = m.pos || m;   // 機体、または位置
  const dist = camera.position.distanceTo(p);
  if (dist > (SOUND_CARRY[name] ? MECH_SOUND.FAR_RANGE : MECH_SOUND.RIVAL_RANGE)) return;
  _msV.copy(p).applyMatrix4(camera.matrixWorldInverse);
  E.play(name, { k, dist: Math.max(0, dist - 9), pan: _msV.x / Math.max(6, dist), gain: SOUND_MIX.rivalMul, ...opts });
}

// 画面の音・手応え（ロックオン・敵に当てた・アーマー警告・ボタン）。js/10-audio.js から呼ぶ。録音がまだ無ければ false を返し、電子音で代わりをする
const UI_SOUND_GAP = { hitArmor: 0.045, hitShield: 0.045 };   // 散弾などで同時に何発も当たったとき、まとめて1回にする（秒）
function playUiSound(name, k = 1) {
  if (!mechSound.samples || !SOUND_CLIPS[name]) return false;
  const E = getSoundEngine();
  if (!E) return false;
  const t = mechSound.ctx.currentTime;
  if (t - (mechSound.uiAt[name] ?? -9) < (UI_SOUND_GAP[name] || 0.02)) return true;
  mechSound.uiAt[name] = t;
  E.play(name, { k });
  return true;
}

function freshMechSoundState(m) {
  return { x: m.pos.x, z: m.pos.z, vy: m.vel.y, grounded: m.isGrounded, kick: m.thrusterKickSerial || 0, anchor: getAnchorVisual(m), seq: 1, alert: isAlertStance(m), hot: m.overheated, dead: m.isDestroyed, yaw: m.yaw, foot: { L: 1, R: 1 }, shield: m.shield, charge: 0 };
}

// 1刻みに1回（updateSimulation の最後）。前の刻みとの差から、鳴らす出来事を見つける
function updateMechSoundEvents(dt) {
  if (gameModeState.screen !== 'PLAYING') return;
  if (simTick < mechSound.tick) mechSound.states = new WeakMap();   // 試合をやり直した
  mechSound.tick = simTick;
  for (const m of mechs) {
    const S = mechSound.states.get(m);
    const N = freshMechSoundState(m);
    mechSound.states.set(m, N);
    if (!S) {   // 試合の始まり: 射出の途中なら、その音から
      if (m.dropLocked && m.thrusterKickType === 'CATAPULT' && (m.thrusterKick || 0) > 0.5) playMechSound('catapult', m);
      continue;
    }
    const self = m === mech;
    // シールドの再充填: 始まり → たまる音（updateSoundscape の loops.shield）→ 満ちた
    if (m.shieldMax > 0 && !N.dead) {
      const up = N.shield - S.shield;
      if (up > 1e-6 && up < m.shieldMax * 0.35) {   // 再出撃などで一度に満ちたときは鳴らさない
        N.charge = MECH_SOUND.CHARGE_HOLD;
        if (S.charge <= 0 && self) playMechSound('shieldStart', m);
        if (N.shield >= m.shieldMax && S.shield < m.shieldMax) { N.charge = 0; playMechSound('shieldFull', m); }
      } else if (up >= 0) N.charge = Math.max(0, S.charge - dt);
    }
    // 撃破 → 動力が落ちて崩れる
    if (N.dead && !S.dead && m.wreckTimer !== 0) playMechSound('collapse', m);
    if (N.dead) continue;
    // 推力の急な変化
    if (N.kick !== S.kick) {
      const k = m.thrusterKick || 0, ty = m.thrusterKickType;
      if (ty === 'CATAPULT') playMechSound('catapult', m);
      else if (k >= MECH_SOUND.KICK_MIN) playMechSound(ty === 'RETRO' ? 'retro' : m.state === 'JUMP' ? 'jump' : 'thrust', m, 0.5 + 0.5 * Math.min(1.3, k));
    }
    // 着地（弱い小ジャンプは小さく）
    if (N.grounded && !S.grounded) {
      const v = Math.max(0, -S.vy);
      if (v > MECH_SOUND.LAND_MIN) playMechSound('land', m, 0.18 + 0.82 * Math.min(1, v / MECH_SOUND.LAND_FULL));
    }
    // 安定射撃・カバー: 油圧 → 足を踏みしめる（左・右）→ アンカーが刺さる → 抜ける
    const st = m.messiahStance;
    N.seq = st && N.alert ? st.seq : 0;
    if (N.alert ? !S.alert : N.anchor > 0.01 && S.anchor <= 0.01) playMechSound('deploy', m);
    if (N.alert) for (const [a, b] of [ALERT_SEQ_LEFT, ALERT_SEQ_RIGHT]) { const t = a + (b - a) * STOMP_DOWN; if (S.seq < t && N.seq >= t) playMechSound('stomp', m); }
    if (N.anchor >= 0.92 && S.anchor < 0.92) playMechSound('anchor', m);
    if (S.anchor >= 0.92 && N.anchor < 0.92) playMechSound('unanchor', m);
    if (self) {
      // 足の踏み替え（新フレーム）。踏みしめる動きのあいだは上の音にまかせる
      const mo = playerRig && playerRig.frame && playerRig.frame.mo;
      if (mo && mo.foot && mo.planted && N.grounded) for (const a of ['L', 'R']) {
        N.foot[a] = mo.foot[a].t;
        if (S.foot[a] < 1 && N.foot[a] >= 1 && !N.alert) playMechSound('step', m, 1.3);
      }
      if (N.hot && !S.hot) playMechSound('overheat', m);
      if (!N.hot && S.hot) playMechSound('recover', m);
      const turn = Math.abs(Math.atan2(Math.sin(N.yaw - S.yaw), Math.cos(N.yaw - S.yaw))) / dt;
      mechSound.servo += (Math.min(1, turn / MECH_SOUND.SERVO_FULL) - mechSound.servo) * 0.18;
    }
  }
}

// 画面の更新ごとに1回（stepFrame の先頭）。鳴り続ける音と、環境の出来事
function updateSoundscape(frameDt) {
  const E = mechSound.engine, ac = MechAudio.isEnabled() ? MechAudio.getContext() : null;
  if (ac && !mechSound.samples && !mechSound.loading && performance.now() > mechSound.retryAt) loadSoundSamples(ac);   // メニューにいるうちに読み始める
  const live = gameModeState.screen === 'PLAYING' && !modelViewer.open && !hudEditor.open && MechAudio.isEnabled() && !document.hidden;
  if (!live) { if (mechSound.live && E) { E.hush(); mechSound.live = false; } return; }
  const eng = getSoundEngine();
  if (!eng) return;
  mechSound.frameAcc += frameDt;
  if (mechSound.live && mechSound.frameAcc < 0.03) return;   // 毎秒 約30回で十分
  const dt = mechSound.frameAcc; mechSound.frameAcc = 0;
  const env = ENV_SOUND[currentAreaKey] || ENV_SOUND.VOXEL_CITY, L = eng.loops, m = mech;
  if (!mechSound.live) { mechSound.live = true; mechSound.nextEnv = 3 + eng.rnd() * 4; mechSound.clock = eng.rnd() * 100; }
  eng.setSpace(env.space);

  // --- 機体 ---
  const alive = !m.isDestroyed, hs = Math.hypot(m.vel.x, m.vel.z), sp = Math.hypot(hs, m.vel.y);
  const jet = (m.thrusterSustain || 0) + 0.5 * (m.thrusterKick || 0);
  L.jet.set(jet < 0.02 ? 0 : jet);
  const thrusting = m.state === 'BOOST' || m.state === 'SLIDE' || m.state === 'MELEE';
  const rub = m.isGrounded && !m.dropLocked ? Math.max(0, Math.min(1, (hs - MECH_SOUND.SCRAPE_MIN) / MECH_SOUND.SCRAPE_FULL)) : 0;
  L.scrape.set(Math.sqrt(rub) * (thrusting ? 0.5 : 1), rub);
  L.air.set(alive ? Math.max(0, Math.min(1.2, (sp - 8) / MECH_SOUND.AIR_FULL)) : 0);
  L.servo.set(alive && mechSound.servo > 0.03 ? mechSound.servo : 0);
  const ch = mechSound.states.get(m);
  L.shield.set(alive && ch && ch.charge > 0 ? 1 : 0, m.shieldMax > 0 ? m.shield / m.shieldMax : 0);
  L.idle.set(alive ? 1 : 0, Math.min(1, jet));

  // --- 環境 ---
  mechSound.clock += dt;
  const c = mechSound.clock, gust = 0.55 + 0.25 * Math.sin(c * 0.37) + 0.2 * Math.sin(c * 0.83 + 1.7) * Math.sin(c * 0.19);   // 風の強弱
  const high = Math.max(0, Math.min(1, (m.pos.y - 8) / 30));   // 高い所ほど風が強い
  const w = env.wind * (isWeatherArea() ? ENV_WEATHER_WIND[cityWeather] || 1 : 1);
  L.wind.set(w * (gust + 0.5 * high), w > 0 ? high : 0);
  L.city.set(env.city * (1 - 0.35 * high));
  L.vent.set(env.vent);
  // 境界の青い壁に近づくとうなる（円形のマップだけ）
  const edge = ARENA_CIRCLE ? ARENA_HALF - Math.hypot(m.pos.x, m.pos.z) : 99;
  L.field.set(edge < 24 ? Math.pow(1 - Math.max(0, edge) / 24, 2) : 0);
  mechSound.nextEnv -= dt;
  if (mechSound.nextEnv <= 0) {
    mechSound.nextEnv = env.gap[0] + (env.gap[1] - env.gap[0]) * eng.rnd();
    let r = eng.rnd() * env.events.reduce((s, e) => s + e[1], 0);
    const ev = env.events.find((e) => (r -= e[1]) < 0) || env.events[0];
    if (mechSound.log) mechSound.log.push([ev[0], 'env', 1]);
    eng.play(ev[0], { bus: 'env', gain: ev[2] * (0.7 + 0.5 * eng.rnd()), pan: (eng.rnd() - 0.5) * 1.6 });
  }
}
document.addEventListener('visibilitychange', () => {   // 画面を離れたら、鳴り続ける音も止める
  const ac = MechAudio.getContext();
  if (!ac) return;
  if (document.hidden) { if (mechSound.engine) mechSound.engine.hush(); mechSound.live = false; ac.suspend().catch(() => {}); } else ac.resume().catch(() => {});
});
