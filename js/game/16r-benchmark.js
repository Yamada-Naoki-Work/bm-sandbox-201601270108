// ============================================================================
// 16r-benchmark.js
// ベンチマーク（2026-12-26 ユーザー「ベンチマーク機能をつけて。市街地マップに6体のメサイアが全てAIで個人戦しているやつ」）
//  - 市街地（夜）にメサイア 6 機を出し、自機も AI が操縦して、決まった時間だけ戦わせ、fps を測って結果を出す
//  - **本当の個人戦ではない（ユーザーが選んだ「近い形で早く作る」）**: このゲームは「自機 対 敵」の 2 陣営で、AI のメサイア（ライバル機）は
//    自機しか狙えない。敵 5 機が自機 1 機を狙う「1 対 5」になる。描く物と弾・爆発の量は個人戦に近い
//  - 毎回同じ乱数の種で始める（AI の動きは同じ。端末の速さで刻みの進み方が変わるので、映像は完全には同じにならない）
//  - 自機の AI: いちばん近い敵メサイアへ向き、射線が通ればロックオンし、ライバル機と同じ判断（decideRivalMove）で動く
//  - 描く解像度の自動調整（renderScale）はふだんどおり働く。結果に平均の倍率を出す
//  - 視点（2026-12-26 16:03 ユーザー）: 「プレイヤー」＝自機の後ろから追う、プレイ中と同じ視点（カメラは差し替えない）。
//    「ドラマチック」＝リプレイの「ドラマチック」（01c-replay-director.js）と同じ、俯瞰と接写を自動で切り替える視点。
//    カメラは描画の直前に差し替え、直後に戻す（計算用のカメラは変えない）。カットの選び方は、毎回同じ並びの乱数にする（BENCH_SEED）。
//    記録が無いので、撃破の先読みのカットは出ない。カットの長さは実時間なので、端末の速さで替わる場面は少し変わる
//    選んだ視点は端末に保存（bm.benchView.v1）
//  - メインメニューの「共有・その他」→「ベンチマーク」。リプレイは残さない
// 主な定義: benchmark, openBenchmarkStart, startBenchmark, stopBenchmark, stepBenchmark, benchmarkFrame, isBenchDynamicView, updateBenchDirector, applyBenchCameraBeforeRender, restoreBenchCameraAfterRender
// ============================================================================
const BENCH_WARMUP = 6, BENCH_SECONDS = 60, BENCH_SEED = 20261226;
// 追加のライバル機 4 機の出撃地点（1 機目は RIVAL_SPAWN_BY_AREA の場所）。大通りの上
const BENCH_SPAWNS = [[-62, 4], [62, -4], [-4, -104], [4, 100]];
const BENCH_VIEW_KEY = 'bm.benchView.v1';
const benchmark = { view: 'PLAYER', cutRng: null, cam: null, on: false, phase: '', saved: null, t0: 0, last: 0, frames: [], scale: 0, secFrames: 0, secStart: 0, minFps: 0, pilot: null, el: null, panel: null, result: null };

try { if (localStorage.getItem(BENCH_VIEW_KEY) === 'DYNAMIC') benchmark.view = 'DYNAMIC'; } catch (_) {}
function setBenchView(v) { benchmark.view = v === 'DYNAMIC' ? 'DYNAMIC' : 'PLAYER'; try { localStorage.setItem(BENCH_VIEW_KEY, benchmark.view); } catch (_) {} }
const isBenchDynamicView = () => benchmark.on && benchmark.view === 'DYNAMIC';
// 視点「ドラマチック」: カット割り（01c）を進める。カットを選ぶ乱数だけ、毎回同じ並びに差し替える（エフェクトの乱数とは混ぜない）
function updateBenchDirector(viewDt, frameDt) {
  if (!isBenchDynamicView()) { director.on = false; director.view = null; return; }
  const prev = fxRandomSource;
  setFxRandomSource(benchmark.cutRng.next);
  try { updateReplayDirector(viewDt, frameDt); } finally { setFxRandomSource(prev); }
}
// 描画の直前にカメラを差し替え、直後に戻す（01b-replay.js の applyReplayCameraBeforeRender と同じやり方）
function applyBenchCameraBeforeRender() {
  const v = isBenchDynamicView() ? getReplayDirectorView() : null;
  if (!v) return;
  const { w, h } = getViewportSize();
  benchmark.cam = { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov, aspect: camera.aspect, view: camera.view ? Object.assign({}, camera.view) : null };
  camera.aspect = w / h;
  camera.position.copy(v.pos); camera.lookAt(v.target);
  if (v.roll !== undefined) { camera.rotateY(v.yaw); camera.rotateX(v.pitch); camera.rotateZ(v.roll); }
  camera.fov = v.fov || computeOrientationAdjustedFov(w / h);
  camera.clearViewOffset();
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}
function restoreBenchCameraAfterRender() {
  const S = benchmark.cam;
  if (!S) return;
  camera.position.copy(S.pos); camera.quaternion.copy(S.quat); camera.fov = S.fov; camera.aspect = S.aspect;
  if (S.view && S.view.enabled) camera.setViewOffset(S.view.fullWidth, S.view.fullHeight, S.view.offsetX, S.view.offsetY, S.view.width, S.view.height); else camera.clearViewOffset();
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  benchmark.cam = null;
}
function benchEl(tag, css, text) { const e = document.createElement(tag); e.style.cssText = css; if (text !== undefined) e.textContent = text; return e; }
function startBenchmark() {
  const B = benchmark;
  if (B.on || netInAnyMatch()) return;
  closeBenchmarkPanel();
  B.saved = { area: currentAreaKey, attack: enemyAttackEnabled, rivalOnly: testRivalOnly, rival: rivalSummoned, weather: cityWeather };
  if (currentAreaKey !== 'VOXEL_CITY') switchBattleArea('VOXEL_CITY');
  setCityWeather('NIGHT', false);
  applyEnemyOptions(true, 'RIVAL_ONLY');
  startModeWithLoadout('TEST', testBattleOptions.rival, { seed: BENCH_SEED });
  dropReplayRecord();
  BENCH_SPAWNS.forEach(([x, z], i) => {
    const e = createRivalUnit({ id: 101 + i, spawn: { x, z } });
    enemies.push(e);
    catapultLaunch(e.mech, x, z);
  });
  B.on = true; B.phase = 'WARMUP'; B.t0 = simTime; B.frames = []; B.scale = 0; B.last = 0; B.minFps = Infinity; B.secFrames = 0; B.secStart = 0; B.result = null;
  B.pilot = { mech, slideSign: 1, swap: null, decideTimer: 0.5 };
  B.cutRng = createRng(BENCH_SEED);
  { const prev = fxRandomSource; setFxRandomSource(B.cutRng.next); try { resetReplayDirector(); } finally { setFxRandomSource(prev); } }
  if (!B.el) {
    B.el = benchEl('div', `position:fixed;left:50%;top:calc(env(safe-area-inset-top, 0px) + 8px);transform:translateX(-50%);z-index:9000;display:flex;gap:10px;align-items:center;padding:6px 12px;border-radius:8px;background:rgba(5,5,5,0.6);color:rgba(255,255,255,0.8);font:12px/1.3 monospace;`);
    B.el.id = 'benchBar';
    const label = benchEl('span', ''), stop = benchEl('button', `padding:4px 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.5);background:rgba(5,5,5,0.6);color:rgba(255,255,255,0.8);font:inherit;`);
    stop.type = 'button'; stop.id = 'benchStopBtn';
    stop.addEventListener('click', (ev) => { ev.stopPropagation(); stopBenchmark(false); });
    B.el.append(label, stop);
    document.body.appendChild(B.el);
  }
  B.el.lastChild.textContent = tx('bench.stop');
  B.el.style.display = 'flex';
}
// 自機の AI（固定ステップごと。17-main-loop.js から）
function stepBenchmark(dt) {
  const B = benchmark, m = mech;
  if (!B.on) return;
  if (B.phase === 'WARMUP' && simTime - B.t0 >= BENCH_WARMUP) { B.phase = 'RUN'; B.last = 0; }
  if (B.phase === 'RUN' && simTime - B.t0 >= BENCH_WARMUP + BENCH_SECONDS) { stopBenchmark(true); return; }
  if (m.isDestroyed || m.dropLocked || m.catapultSkid) return;
  let target = null, best = Infinity;
  for (const e of enemies) { if (e.kind !== 'RIVAL' || !e.alive || e.mech.isDestroyed) continue; const d = m.pos.distanceTo(e.pos); if (d < best) { best = d; target = e; } }
  if (!target) return;
  if (!lockSystem.lockedTarget) {
    const diff = wrapAngle(Math.atan2(-(target.pos.x - m.pos.x), -(target.pos.z - m.pos.z)) - (m.yaw + m.aim.pendingYaw));
    if (Math.abs(diff) > 0.002) queueMechCommand(m, { type: 'AIM', dYaw: diff, dPitch: 0, reset: false });
    if (Math.abs(diff) < 0.5 && best < Math.max(WEAPONS.AR.maxRange, getEquippedMaxRange(m)) && hasLineOfSight(m.pos, target.pos, false, null, MESSIAH_CORE_Y, getUnitCoreY(target))) resetLockState(target);
  }
  const P = B.pilot;
  P.mech = m;
  if ((P.decideTimer -= dt) <= 0) {
    P.decideTimer = RIVAL_DECIDE_MIN + (RIVAL_DECIDE_MAX - RIVAL_DECIDE_MIN) * simRandom();
    const aim = lockSystem.lockedTarget && lockSystem.lockedTarget.alive ? lockSystem.lockedTarget : target;
    if (!isMeleeAttacking(m)) decideRivalMove(P, aim, m.pos.distanceTo(aim.pos));
  }
}
// 描いたフレームごと（17-main-loop.js から）。now = performance.now()
function benchmarkFrame(now) {
  const B = benchmark;
  if (!B.on) return;
  const left = Math.max(0, Math.ceil(BENCH_WARMUP + BENCH_SECONDS - (simTime - B.t0)));
  B.el.firstChild.textContent = tx(B.phase === 'RUN' ? 'bench.running' : 'bench.warmup', { sec: left });
  if (B.phase !== 'RUN') return;
  if (B.last > 0) {
    B.frames.push(now - B.last); B.scale += renderScale.current;
    B.secFrames++;
    if (now - B.secStart >= 1000) { B.minFps = Math.min(B.minFps, B.secFrames * 1000 / (now - B.secStart)); B.secFrames = 0; B.secStart = now; }
  } else B.secStart = now;
  B.last = now;
}
function stopBenchmark(done) {
  const B = benchmark, S = B.saved;
  if (!B.on) return;
  B.on = false; B.phase = '';
  restoreBenchCameraAfterRender(); director.on = false; director.view = null;
  if (B.el) B.el.style.display = 'none';
  if (done && B.frames.length > 10) {
    const f = B.frames.slice().sort((a, b) => b - a), n = f.length, sum = f.reduce((a, b) => a + b, 0), worst = f.slice(0, Math.max(1, Math.round(n / 100)));
    B.result = { avg: 1000 * n / sum, min: Number.isFinite(B.minFps) ? B.minFps : 1000 * n / sum, low1: 1000 * worst.length / worst.reduce((a, b) => a + b, 0), ms: sum / n, worstMs: f[0], frames: n, scale: B.scale / n,
      size: `${renderer.domElement.width}x${renderer.domElement.height}`, view: B.view, glow: POST_FX.on, film: FILM_TONE.on, grime: TOKYO_GRIME.on, normal: tokyoNormalMap, high: tokyoLookHigh };
  }
  // 元の設定とエリアへ戻して、メインメニューへ
  openMainMenu();
  applyEnemyOptions(S.attack, S.rivalOnly ? 'RIVAL_ONLY' : S.rival ? 'ALL' : 'NO_RIVAL');
  testRivalOnly = S.rivalOnly; rivalSummoned = S.rival; syncRivalButton();
  setCityWeather(S.weather, false);
  if (S.area !== currentAreaKey) switchBattleArea(S.area); else resetAll(null);
  if (B.result) openBenchmarkPanel();
}
// 始める前の画面: 視点を選ぶ
function openBenchmarkStart() {
  const B = benchmark;
  if (B.on || netInAnyMatch()) return;
  const card = benchPanelCard(tx('bench.start_title'));
  card.appendChild(benchEl('div', 'opacity:0.8;margin-bottom:10px;', tx('bench.start_desc')));
  card.appendChild(benchEl('div', 'opacity:0.8;font-size:12px;', tx('bench.view')));
  const views = benchEl('div', 'display:flex;gap:10px;margin:6px 0 4px;'), desc = benchEl('div', 'opacity:0.7;font-size:11px;min-height:2.6em;');
  const sync = () => { for (const b of views.children) { const on = b.dataset.view === B.view; b.style.background = on ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.08)'; b.style.borderColor = on ? '#fff' : 'rgba(255,255,255,0.4)'; b.setAttribute('aria-pressed', on); } desc.textContent = tx(B.view === 'DYNAMIC' ? 'bench.view_dynamic_desc' : 'bench.view_player_desc'); };
  for (const [v, key] of [['PLAYER', 'bench.view_player'], ['DYNAMIC', 'bench.view_dynamic']]) {
    const b = benchEl('button', 'flex:1;padding:10px;border-radius:8px;border:1px solid;color:#fff;font:inherit;', tx(key));
    b.type = 'button'; b.dataset.view = v; b.id = 'benchView' + v;
    b.addEventListener('click', (ev) => { ev.stopPropagation(); MechAudio.playUiClick(); setBenchView(v); sync(); });
    views.appendChild(b);
  }
  card.append(views, desc);
  benchPanelButtons(card, [['bench.start', 'benchStartBtn', () => startBenchmark()], ['bench.close', 'benchCloseBtn', () => closeBenchmarkPanel()]]);
  sync();
}
function benchPanelCard(title) {
  const B = benchmark;
  if (!B.panel) {
    B.panel = benchEl('div', `position:fixed;inset:0;z-index:9500;display:flex;align-items:center;justify-content:center;background:rgba(5,5,5,0.7);`);
    B.panel.id = 'benchPanel';
    document.body.appendChild(B.panel);
  }
  B.panel.textContent = '';
  const card = benchEl('div', `min-width:260px;max-width:88vw;padding:16px 18px;border-radius:12px;border:1px solid rgba(255,255,255,0.3);background:rgba(15,20,25,0.95);color:#fff;font:13px/1.6 system-ui,sans-serif;`);
  card.appendChild(benchEl('div', 'font-weight:700;font-size:15px;margin-bottom:8px;', title));
  B.panel.appendChild(card);
  B.panel.style.display = 'flex';
  return card;
}
function benchPanelButtons(card, list) {
  const btns = benchEl('div', 'display:flex;gap:10px;margin-top:12px;');
  for (const [key, id, fn] of list) {
    const b = benchEl('button', 'flex:1;padding:10px;border-radius:8px;border:1px solid rgba(255,255,255,0.4);background:rgba(255,255,255,0.1);color:#fff;font:inherit;', tx(key));
    b.type = 'button'; b.id = id;
    b.addEventListener('click', (ev) => { ev.stopPropagation(); MechAudio.playUiClick(); fn(); });
    btns.appendChild(b);
  }
  card.appendChild(btns);
}
function closeBenchmarkPanel() { if (benchmark.panel) benchmark.panel.style.display = 'none'; }
function openBenchmarkPanel() {
  const B = benchmark, R = B.result, on = (v) => tx(v ? 'bench.on' : 'bench.off');
  const card = benchPanelCard(tx('bench.title'));
  const row = (k, v, big) => { const r = benchEl('div', 'display:flex;justify-content:space-between;gap:16px;' + (big ? 'font-size:18px;font-weight:700;' : '')); r.append(benchEl('span', 'opacity:0.8;', k), benchEl('span', 'font-family:monospace;', v)); card.appendChild(r); };
  row(tx('bench.avg'), `${R.avg.toFixed(1)} fps`, true);
  row(tx('bench.min'), `${R.min.toFixed(1)} fps`);
  row(tx('bench.low1'), `${R.low1.toFixed(1)} fps`);
  row(tx('bench.ms'), `${R.ms.toFixed(1)} ms`);
  row(tx('bench.worst'), `${R.worstMs.toFixed(0)} ms`);
  row(tx('bench.scale'), `x${R.scale.toFixed(2)}`);
  row(tx('bench.size'), R.size);
  row(tx('bench.view'), tx(R.view === 'DYNAMIC' ? 'bench.view_dynamic' : 'bench.view_player'));
  row(tx('bench.settings'), `${tx('bench.s_look')} ${tx(R.high ? 'bench.high' : 'bench.low')} / ${tx('bench.s_glow')} ${on(R.glow)}`);
  row('', `${tx('bench.s_film')} ${on(R.film)} / ${tx('bench.s_grime')} ${on(R.grime)} / ${tx('bench.s_normal')} ${on(R.normal)}`);
  const foot = document.getElementById('buildVersionFooter');
  card.appendChild(benchEl('div', 'opacity:0.6;font-size:11px;margin-top:6px;', `${tx('bench.note')} ${foot ? foot.textContent.trim() : ''}`));
  benchPanelButtons(card, [['bench.again', 'benchAgainBtn', () => startBenchmark()], ['bench.close', 'benchCloseBtn', () => closeBenchmarkPanel()]]);
}
{ const b = document.getElementById('menuBenchBtn'); if (b) b.addEventListener('click', (ev) => { ev.stopPropagation(); MechAudio.playUiClick(); openBenchmarkStart(); }); }
