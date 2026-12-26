'use strict';
// スモークテスト: dist/BallisticMessiah.html を実ブラウザ(Playwright)で動かして最低限の動作を確認する。
//   node tests/smoke.js               ... 検査のみ
//   node tests/smoke.js --update      ... 挙動の指紋(tests/fingerprint.json)を現在の値で更新
// 事前に `python build.py` で dist を作っておくこと。three.js は環境変数 THREE_JS（three.min.js のパス）が
// あればそれを使い、無ければ CDN から読みます。playwright は `npm i playwright` で入れてください。
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const DIST = 'file://' + path.join(ROOT, 'dist', 'BallisticMessiah.html');
const FP_FILE = path.join(__dirname, 'fingerprint.json');
const UPDATE = process.argv.includes('--update');
// 一部の項目だけ流す: node tests/smoke.js --only=18,21  （項目番号は下の「// --- N.」。指紋の更新 --update は 4 を含めたときだけ効く）
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const T_START = Date.now();
let curSection = null, curStart = 0;
function endSection() { if (curSection) console.log(`  (${curSection}: ${((Date.now() - curStart) / 1000).toFixed(1)}秒)`); curSection = null; }
function want(id) {
  endSection();
  if (ONLY.length && !ONLY.includes(id)) return false;
  curSection = id; curStart = Date.now(); console.log(`--- ${id}`);
  return true;
}
const THREE_SRC = process.env.THREE_JS ? fs.readFileSync(process.env.THREE_JS, 'utf8') : null;

let failed = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined && !cond ? '  -> ' + JSON.stringify(extra) : ''));
  if (!cond) failed++;
}

// 読み込み直す（保存した値が次の起動で効くかを見るため）。検証環境の Chromium（file://・ヘッドレス）は、localStorage の
// 書き込みを別のプロセスへ遅れて届けるため、すぐ読み込み直すと新しいページの起動時にはまだ空のことがある（数回に1回。
// 起動後しばらくすると値が届く）。起動時に読んだ差分（paramOverrides）が保存した値と違えば、待ってから読み込み直す
async function reloadKeepingStorage(page, key) {
  // 書き込みが遅れて届くことがあるので、値が入るまで少し待つ（以前は null のまま「比べるものなし」で通していた）
  let before = null;
  for (let i = 0; i < 20 && before === null; i++) { before = await page.evaluate((k) => localStorage.getItem(k), key); if (before === null) await page.waitForTimeout(150); }
  for (let i = 0; i < 4; i++) {
    if (i) await page.waitForTimeout(2000);
    await page.reload({ timeout: 120000 });
    await page.waitForFunction(() => typeof THREE !== 'undefined' && document.getElementById('threeCanvas'), null, { timeout: 20000 });
    await page.waitForTimeout(500);
    const ok = await page.evaluate((v) => v === null || JSON.stringify(paramOverrides) === v, before);
    if (ok) return;
    console.log(`  (検証環境: 起動時に ${key} がまだ届いていなかったので読み込み直す)`);
  }
}

async function openPage(browser, opts = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, deviceScaleFactor: opts.dpr ?? 1 }, opts.userAgent ? { userAgent: opts.userAgent } : {}));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // 時間と乱数を固定し、フレームを手動で進める（結果を再現可能にする）
  // 起動画面（注意・タイトル）は飛ばしてメインメニューから始める（opts.intro で出す。js/22-intro.js）
  if (!opts.intro) await page.addInitScript(() => { window.BM_SKIP_INTRO = true; });
  if (!opts.hudBase) await page.addInitScript(() => { window.BM_PLAIN_HUD = true; });
  if (!opts.hudBoot) await page.addInitScript(() => { window.BM_SKIP_HUD_BOOT = true; });
  if (!opts.syncAsk) await page.addInitScript(() => { window.BM_SKIP_SYNC_ASK = true; });
  if (!opts.replayCut) await page.addInitScript(() => { window.BM_SKIP_REPLAY_CUT = true; });
  await page.addInitScript((rndSeed) => {
    let seed = rndSeed;
    Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    let n = 1000; performance.now = () => n;
    const q = []; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (k, ms = 16.667) => { for (let i = 0; i < k; i++) { n += ms; for (const cb of q.splice(0)) cb(n); } };
  }, opts.rndSeed ?? 12345);
  // パイロット登録済みの状態で始める（未登録だと初回の登録ウィンドウがメニューを覆う）。opts.noProfile で未登録のまま
  if (!opts.noProfile) await page.addInitScript(() => { try { localStorage.setItem('bm.pilotProfile.v1', JSON.stringify({ pilot: 'テスト', mech: 'メサイア', emblem: 0 })); } catch (_) {} });
  if (THREE_SRC) await page.route(/three(\.min)?\.js/, async (r) => { if (opts.threeDelayMs) await new Promise((res) => setTimeout(res, opts.threeDelayMs)); r.fulfill({ contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: THREE_SRC }); });
  // 既定のバトルエリアは市街地。これまでのテストは標準アリーナ前提なので、URL の ?area= で標準アリーナから始める（opts.area: null で既定のまま）
  const area = opts.area === undefined ? 'TEST_ARENA' : opts.area;
  await page.goto(DIST + (area ? `?area=${area}` : ''), { timeout: 120000 });   // 端末が遅いと読み込みに 30 秒以上かかることがある
  await page.waitForFunction(() => typeof THREE !== 'undefined' && document.getElementById('threeCanvas'), null, { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  // シールドと方向の倍率（11g-shield.js）は、それを見るテスト（opts.shield）だけで効かせる。ほかはアーマー 1000 だけの機体で見る
  if (!opts.shield) await page.waitForFunction(() => typeof mech !== 'undefined' && typeof resetMechDefense === 'function', null, { timeout: 20000, polling: 50 }).then(() => page.evaluate(() => {
    for (const P of [MECH_PARAMS, MECH_PARAMS_DEFAULTS]) Object.assign(P, { SHIELD_MAX: 0, ARMOR_MAX: 1000, ARMOR_BACK_MUL: 1 });
    mech.maxHp = mech.hp = 1000; resetMechDefense(mech); syncArmorHudImmediate(1);
  })).catch(() => {});
  return { page, errors, ctx };
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

  // --- 1. 起動・メインメニュー ---
  if (want('1')) {
    const { page, errors, ctx } = await openPage(browser);
    const menu = await page.evaluate(() => ({
      version: document.getElementById('menuVersionLabel').textContent,
      footer: document.getElementById('buildVersionFooter').textContent,
      title: document.querySelector('#startTestModeBtn .mode-btn-title').textContent,
      lang: document.documentElement.lang,
      errPanel: !!document.querySelector('.force-err-panel.open')
    }));
    check('起動: エラーパネルが開いていない', !menu.errPanel);
    const errTrig = await page.evaluate(() => {
      const t = document.getElementById('forceErrTrigger');
      const shown = () => getComputedStyle(t).display !== 'none';
      const atBoot = shown();
      window.__BM_OPEN_ERROR_LOG__();   // メニューの「エラーログを表示」と同じ
      const afterOpen = shown();
      document.getElementById('forceErrPanel').classList.remove('open');
      return { atBoot, afterOpen };
    });
    check('エラーログ: 0 件のあいだは画面上部の ERR LOG 表示を出さない（ログ画面を開いても）', !errTrig.atBoot && !errTrig.afterOpen, errTrig);
    const more = await page.evaluate(() => {
      const vis = (id) => { const el = document.getElementById(id); return !!el && el.offsetParent !== null; };
      const ids = ['menuHomeInstallBtn', 'menuShareQrBtn', 'menuNetSpikeQrBtn', 'menuOpenErrLogBtn'];
      const out = { title: !!document.querySelector('.main-menu-title') || /MAIN MENU/.test(document.getElementById('mainMenuOverlay').textContent),
        before: ids.map(vis), main: ['menuPilotSetupBtn', 'menuControlsBtn'].map(vis) };
      document.getElementById('menuMoreBtn').click();
      out.after = ids.map(vis);
      document.getElementById('menuMoreBtn').click();
      out.closed = ids.map(vis);
      return out;
    });
    check('メインメニュー: MAIN MENU の表示はなく、共有・その他は押したときだけ開く（パイロット登録・操作設定は常に出る）', !more.title && more.before.every((v) => !v) && more.after.every(Boolean) && more.closed.every((v) => !v) && more.main.every(Boolean), more);
    const home = await page.evaluate(() => {
      const btn = document.getElementById('menuHomeInstallBtn');
      const shown = getComputedStyle(btn).display !== 'none';
      btn.click();   // テストのブラウザではインストール確認が出ないので、手順の案内になる
      const ov = document.getElementById('homeInstallOverlay');
      const r = { shown, open: ov.classList.contains('open'), text: document.getElementById('homeInstallBody').textContent };
      document.getElementById('homeInstallCloseBtn').click();
      r.closed = !ov.classList.contains('open');
      r.manifest = Boolean(document.querySelector('link[rel="manifest"]')) && document.querySelector('meta[name="apple-mobile-web-app-title"]').content === 'Ballistic Messiah';
      return r;
    });
    check('ホーム画面に追加: ボタンがあり、押すと手順の案内が開いて閉じられる（manifest も指定）', home.shown && home.open && home.text.includes('ホーム画面に追加') && home.closed && home.manifest, home);
    check('メニュー: バージョン表記が画面下と一致', /^Ver\.1\.02\.\d{5}\.\d{8}_\d\d-\d\d-\d\d$/.test(menu.version) && menu.version === menu.footer, menu);
    check('テキスト: 既定は日本語', menu.title === 'テストモード' && menu.lang === 'ja', menu);
    await page.evaluate(() => { BM_LANG = 'en'; applyStaticTexts(); });
    { const v = await page.evaluate(() => { const h = (id) => document.getElementById(id).getBoundingClientRect(); return { no120: !document.getElementById('start120ModeBtn'), small: h('startTestModeBtn').height < h('startVsAiBtn').height * 0.8, below: h('startTestModeBtn').top >= h('menuNetVsBtn').bottom, tap: h('startTestModeBtn').height }; });
      check('メインメニュー: 120秒モードのボタンは無く、テストモードは対AI戦・対人VS の下に小さく出る', v.no120 && v.small && v.below && v.tap >= 34, v); }
      const w = await page.evaluate(() => {
        const P = document.getElementById('battleAreaPicker'), vis = () => P.getBoundingClientRect().height > 0, out = { menu: !P.closest('#mainMenuOverlay') && !vis() };
        document.getElementById('startTestModeBtn').click(); out.test = vis(); document.getElementById('testBattleCancelBtn').click();
        document.getElementById('startVsAiBtn').click(); out.ai = vis() && P.querySelectorAll('.menu-area-btn').length === 4; const k0 = currentAreaKey; document.getElementById(k0 === 'TEST_ARENA' ? 'menuAreaCityBtn' : 'menuAreaTestBtn').click(); out.change = currentAreaKey !== k0; switchBattleArea(k0); document.getElementById('testBattleCancelBtn').click();
        const role = BMNet.role; openNetLobby(); out.choose = !vis(); BMNet.role = 'client'; netShowPanel('ready'); netRenderReady(); out.client = !vis(); BMNet.role = 'host'; netRenderReady(); out.host = vis() && Boolean(P.closest('#netOverlay'));
        openTestBattleOptions('NET'); out.net = Boolean(P.closest('#netOverlay')); cancelTestBattleOptions(); BMNet.role = role; closeNetLobby(); document.getElementById('startVsAiBtn').click(); out.back = vis(); document.getElementById('testBattleCancelBtn').click(); return out;
      });
      check('バトルエリアの選択: メインメニューには無く、テストモード・対AI戦は出撃前の画面、対人VS はホストの準備画面に出て、切り替えられる', Object.values(w).every(Boolean), w);
    check('テキスト: en に切り替えられる', (await page.textContent('#startTestModeBtn .mode-btn-title')) === 'Test Mode');
    check('起動: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 2. テストモード・操作・武器メニュー・撃破/復帰 ---
  if (want('2')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn'); await page.evaluate(() => window.__step(30));
    const s0 = await page.evaluate(() => ({ x: mech.pos.x, z: mech.pos.z, hp: mech.hp, enemies: enemies.length }));
    check('テストモード: 敵が配置されている', s0.enemies > 0, s0);
    await page.evaluate(() => { triggerTapAction(); window.__step(40); });
    const s1 = await page.evaluate(() => ({ x: mech.pos.x, z: mech.pos.z, boost: mech.boostGauge }));
    check('操作: ブーストで機体が動く', Math.hypot(s1.x - s0.x, s1.z - s0.z) > 0.5 && s1.boost < 100, { s0, s1 });
    await page.evaluate(() => { setRadialMenuOpen(true, 195, 420); window.__step(3); });
    check('武器メニュー: 開く', await page.evaluate(() => radialState.menuOpen));
    await page.evaluate(() => { cancelRadialSwapSession(); window.__step(2); });
    check('武器メニュー: 閉じる', !(await page.evaluate(() => radialState.menuOpen)));
    await page.evaluate(() => { damagePlayer(99999, null); window.__step(2); });
    // 撃破されてから再出撃までのあいだも武器交換できる（ボタンも押せる）
    const dz = await page.evaluate(() => {
      const out = { destroyed: mech.isDestroyed, pointerEvents: getComputedStyle(centerSwapBtn).pointerEvents };
      centerSwapBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, clientX: 195, clientY: 700 }));
      out.menuHolding = radialState.holdingButton;
      cancelRadialSwapSession();
      const rightPool = ARM_WEAPON_POOLS.RIGHT;
      const pick = rightPool.find((w) => w !== mech.equippedArms.RIGHT);
      applyEquippedWeaponForArm('RIGHT', pick); window.__step(2);
      out.swappedWhileDestroyed = mech.equippedArms.RIGHT === pick && equippedArms.RIGHT === pick;
      // 再出撃の降下中も持ち替えられる
      for (let i = 0; i < 400 && !mech.dropLocked; i++) window.__step(1);
      out.dropLocked = mech.dropLocked;
      const pick2 = rightPool.find((w) => w !== mech.equippedArms.RIGHT);
      applyEquippedWeaponForArm('RIGHT', pick2); window.__step(2);
      out.swappedWhileDropping = mech.dropLocked && mech.equippedArms.RIGHT === pick2;
      return out;
    });
    check('撃破中: 武器切替ボタンが押せて、持ち替えられる', dz.destroyed && dz.pointerEvents !== 'none' && dz.menuHolding && dz.swappedWhileDestroyed, dz);
    check('再出撃の降下中: 武器を持ち替えられる', dz.dropLocked && dz.swappedWhileDropping, dz);
    await page.evaluate(() => window.__step(400));
    check('復帰: HP が戻り、ボタンが押せる', await page.evaluate(() => mech.hp > 0 && !mech.isDestroyed && getComputedStyle(centerSwapBtn).pointerEvents !== 'none'));
    check('テストモード: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 3. 120秒モード・エリア切替 ---
  if (want('3')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.evaluate(() => startMode('MODE_120')); await page.evaluate(() => window.__step(120));
    const t = await page.evaluate(() => gameModeState.timerRemaining);
    check('120秒モード: タイマーが減る', t < 119 && t > 100, t);
    await page.evaluate(() => { switchBattleArea('VOXEL_CITY'); window.__step(60); });
    check('エリア切替: 市街地で数フレーム動く', (await page.evaluate(() => currentAreaKey)) === 'VOXEL_CITY' && errors.length === 0, errors);
    await ctx.close();
  }

  // --- 3b. 照準合わせ時間（lockDuration） ---
  if (want('3b')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn'); await page.evaluate(() => window.__step(10));
    const r = await page.evaluate(() => {
      computeShotPath = () => ({ points: [], end: new THREE.Vector3(), endKind: 'TARGET', clear: true });   // 射線は常に通る前提にする
      autoFire = true; equippedArms.LEFT = 'AR';
      const w = WEAPONS.AR, dt = 1 / 60, enemy = enemies[0], dist = 30;
      let shots = 0; const origFire = fireArmShot; fireArmShot = (...args) => { shots++; return origFire(...args); };   // 発射の瞬間を数える
      const run = (st, target, maxSec) => { let t = 0; const before = shots; while (t < maxSec && shots === before) { updateArmWeapon('LEFT', st, target, dist, dt); t += dt; } return t; };
      // A: リロード済みでロックオン → lockDuration たつまで撃たない
      const a = createArmLockState(); const tA = run(a, enemy, 5);
      // B: リロード中にロックオン → リロード中は減らず、終わってから lockDuration
      const b = createArmLockState(); b.reloadTimer = 2.0;
      let t = 0; while (t < 1.0) { updateArmWeapon('LEFT', b, enemy, dist, dt); t += dt; }
      const remainingDuringReload = b.aimRemaining; const tB = 1.0 + run(b, enemy, 8);
      // C: ロックが外れたら破棄される
      const c = createArmLockState(); run(c, enemy, 0.5); updateArmWeapon('LEFT', c, null, dist, dt);
      // D: 被弾の衝撃力に比例して照準合わせが押し戻される（衝撃 AIM_SETBACK_FULL_FORCE で最初から）
      const d = createArmLockState(); run(d, enemy, w.lockDuration * 0.5);
      lockSystem.left = d; lockSystem.right = createArmLockState();
      const dBefore = d.aimRemaining;
      applyAimSetbackOnHit(mech, AIM_SETBACK_FULL_FORCE * 0.2);
      const dSmall = d.aimRemaining;
      applyAimSetbackOnHit(mech, AIM_SETBACK_FULL_FORCE * 3);
      const dBig = d.aimRemaining;
      const e2 = createArmLockState(); lockSystem.left = e2; applyAimSetbackOnHit(mech, 40);
      return { lockDuration: w.lockDuration, tA, remainingDuringReload, tB, cAfterLost: c.aimRemaining, reloadTime: w.reloadTime, dBefore, dSmall, dBig, notLocked: e2.aimRemaining };
    });
    check('照準合わせ: リロード済みでも lockDuration 経つまで撃たない', r.tA >= r.lockDuration - 0.03 && r.tA <= r.lockDuration + 0.1, r);
    check('照準合わせ: リロード中は残り時間が減らない', Math.abs(r.remainingDuringReload - r.lockDuration) < 1e-6, r);
    check('照準合わせ: リロード完了後に lockDuration 数える', r.tB >= 2.0 + r.lockDuration - 0.05 && r.tB <= 2.0 + r.lockDuration + 0.1, r);
    check('照準合わせ: ロックが外れると破棄される', r.cAfterLost === null, r);
    check('照準合わせ: 被弾の衝撃力に比例して押し戻され、最大で最初から（ロックオンしていなければ何もしない）', Math.abs(r.dSmall - r.dBefore - r.lockDuration * 0.2) < 1e-6 && Math.abs(r.dBig - r.lockDuration) < 1e-6 && r.notLocked === null, r);
    check('照準合わせ: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 4. 挙動の指紋（リファクタリングで挙動が変わっていないことの確認） ---
  // 試合のシードは固定する（ボタンから始めると、起動時に作られる three.js のオブジェクト数で乱数の消費が変わり、シードがずれるため）
  if (want('4')) {
    const { page, errors, ctx } = await openPage(browser, { shield: true });
    await page.evaluate(() => startMode('TEST', { seed: 20261220 })); await page.evaluate(() => window.__step(30));
    const fp = await page.evaluate(() => {
      const r = (v) => Math.round(v * 1000) / 1000;
      const out = [];
      const snap = (tag) => out.push({
        tag, pos: [r(mech.pos.x), r(mech.pos.y), r(mech.pos.z)], vel: [r(mech.vel.x), r(mech.vel.y), r(mech.vel.z)],
        yaw: r(mech.yaw), hp: r(mech.hp), boost: r(mech.boostGauge), state: mech.state,
        enemies: enemies.map((e) => [r(e.pos.x), r(e.pos.z), r(e.hp)]), particles: particles.length,
        kills: gameModeState.kills, deaths: gameModeState.deaths
      });
      const run = (n) => window.__step(n);
      triggerTapAction(); run(45); snap('boost');
      triggerFlickAction(90, 0, 150, 500, 240, 500, 110); run(50); snap('slide-right');
      triggerFlickAction(-90, 0, 240, 500, 150, 500, 110); run(50); snap('slide-left');
      enqueueSwipeDelta(60, 0); run(30); snap('swipe');
      triggerTapAction(); run(30); triggerFlickAction(0, -90, 200, 600, 200, 510, 110); run(60); snap('forward-flick');
      run(300); snap('idle-combat');
      return out;
    });
    check('指紋: ページ例外なし', errors.length === 0, errors);
    if (UPDATE) {
      fs.writeFileSync(FP_FILE, JSON.stringify(fp, null, 1));
      console.log('INFO fingerprint.json を更新しました');
    } else if (!fs.existsSync(FP_FILE)) {
      console.log('INFO tests/fingerprint.json がありません（--update で作成）');
    } else {
      const base = JSON.parse(fs.readFileSync(FP_FILE, 'utf8'));
      const same = JSON.stringify(base) === JSON.stringify(fp);
      check('指紋: 保存済みの挙動と一致', same);
      if (!same) for (let i = 0; i < fp.length; i++) if (JSON.stringify(base[i]) !== JSON.stringify(fp[i])) { console.log('  最初の差分:', fp[i].tag, '\n   期待', JSON.stringify(base[i]).slice(0, 300), '\n   実際', JSON.stringify(fp[i]).slice(0, 300)); break; }
    }
    await ctx.close();
  }

  // --- 5. 決定性（対人VS の前提）: 同じシード・同じ入力なら、画面の更新間隔や見た目用の乱数が違っても結果が一致する ---
  if (want('5')) {
    const scenario = async (rndSeed, frameMs, framesPerTick) => {
      const { page, errors, ctx } = await openPage(browser, { rndSeed, shield: true });
      const out = await page.evaluate(([ms, k]) => {
        const r = (v) => Math.round(v * 1e6) / 1e6;
        const run = (ticks) => window.__step(ticks * k, ms);
        isFrameDue = () => true;      // 描く枚数の上限（設定「なめらかさ」）を外し、画面の更新のたびに進める
        startMode('TEST', { seed: 777 }); run(30);
        triggerTapAction(); run(45);
        triggerFlickAction(90, 0, 150, 500, 240, 500, 110); run(50);
        enqueueSwipeDelta(60, 0); run(30);
        triggerTapAction(); run(30); triggerFlickAction(0, -90, 200, 600, 200, 510, 110); run(60);
        run(400);
        return {
          tick: simTick, seedState: simRng.getState(),
          mech: [r(mech.pos.x), r(mech.pos.y), r(mech.pos.z), r(mech.vel.x), r(mech.vel.z), r(mech.yaw), r(mech.hp), r(mech.boostGauge), mech.state],
          enemies: enemies.map((e) => [r(e.pos.x), r(e.pos.z), r(e.hp)]),
          kills: gameModeState.kills, deaths: gameModeState.deaths
        };
      }, [frameMs, framesPerTick]);
      await ctx.close();
      return { out, errors };
    };
    const a = await scenario(12345, 16.667, 1);      // 60Hz
    const b = await scenario(999, 8.3335, 2);        // 120Hz・見た目用の乱数も別の列
    check('決定性: ページ例外なし', a.errors.length === 0 && b.errors.length === 0, [a.errors, b.errors]);
    check('決定性: 60Hz と 120Hz で同じステップ数', a.out.tick === b.out.tick, [a.out.tick, b.out.tick]);
    check('決定性: 同じシードなら 60Hz/120Hz・見た目の乱数が違っても結果が一致', JSON.stringify(a.out) === JSON.stringify(b.out), { a: a.out, b: b.out });
  }

  // --- 6. 入力とシミュレーションの分離: 自機に積んだコマンドを JSON にして別の機体に積むと、同じ動きになる ---
  if (want('6')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 4242 }); window.__step(10);
      // 敵の攻撃・ロックオンの影響を外し、操作だけで比べる
      damagePlayer = () => {}; applyImpactImpulseToPlayer = () => {}; updateLockOnAndOrbitCamera = () => {};
      autoLevelIdleTimer = -1e9; updateAimAutoLevel = () => {};
      const twin = createMechState({ id: 1, isLocal: false });
      twin.pos.copy(mech.pos); twin.vel.copy(mech.vel); twin.yaw = mech.yaw; twin.pitch = mech.pitch;
      twin.isGrounded = mech.isGrounded; twin.boostGauge = mech.boostGauge; twin.state = mech.state;
      mechs.push(twin);
      const sent = [];
      const origQueue = queueMechCommand;
      queueMechCommand = (m, cmd) => {
        origQueue(m, cmd);
        if (m === mech) {
          const wire = JSON.parse(JSON.stringify({ ...cmd, ui: undefined }));   // 通信で送る形（画面用の ui は送らない）
          sent.push(wire.type);
          origQueue(twin, wire);
        }
      };
      const run = (n) => window.__step(n);
      triggerTapAction(100, 400); run(40);
      enqueueSwipeDelta(80, -20); run(20);
      triggerFlickAction(90, 0, 150, 500, 240, 500, 110); run(30);
      triggerFlickAction(-90, 0, 240, 500, 150, 500, 110); run(20);
      triggerFlickAction(0, -90, 200, 600, 200, 510, 110); run(12);
      triggerRetroThrust(200, 300, true); run(4); triggerRetroThrust(200, 300, false); run(60);
      triggerFlickAction(0, 90, 200, 500, 200, 590, 110); run(30);
      triggerTapAction(100, 400); run(60);
      applyEquippedWeaponForArm('LEFT', 'AR'); run(1);
      const pick = (m) => [m.pos.x, m.pos.y, m.pos.z, m.vel.x, m.vel.y, m.vel.z, m.yaw, m.pitch, m.boostGauge, m.state, m.overheated, m.equippedArms.LEFT].map((v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));
      queueMechCommand = origQueue;
      mechs.pop();
      return { local: pick(mech), twin: pick(twin), sent, leftWeapon: equippedArms.LEFT, moved: Math.hypot(mech.pos.x, mech.pos.z - 22) };
    });
    check('コマンド: 全種類が積まれた', ['TAP', 'AIM', 'FLICK', 'RETRO', 'EQUIP'].every((t) => r.sent.includes(t)), r.sent);
    check('コマンド: 持ち替えが反映される', r.leftWeapon === 'AR', r);
    check('コマンド: JSON で受け取った別の機体が自機と同じ動きになる', JSON.stringify(r.local) === JSON.stringify(r.twin) && r.moved > 1, r);
    check('コマンド: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 7. 逆噴射ブレーキ: 地上でも慣性を減衰できる（ブースト中・スライド中） ---
  if (want('7')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      damagePlayer = () => {}; applyImpactImpulseToPlayer = () => {};
      const trial = (kick, brake) => {
        startMode('TEST', { seed: 9 }); window.__step(20);
        kick(); window.__step(2);
        for (let i = 0; i < 60 && !mech.isGrounded; i++) window.__step(1);   // ブーストの小ジャンプから着地するまで待つ
        const grounded = mech.isGrounded, state = mech.state, speed0 = Math.hypot(mech.vel.x, mech.vel.z);
        for (let i = 0; i < 15; i++) { if (brake) triggerRetroThrust(null, null, i === 0); window.__step(1); }
        return { speed0, speed: Math.hypot(mech.vel.x, mech.vel.z), grounded, state };
      };
      const tap = () => triggerFlickAction(0, 90, 200, 500, 200, 590, 110);   // 後方ブースト（前方は障害物があるため）
      const slide = () => triggerFlickAction(90, 0, 150, 500, 240, 500, 110);
      return { tapFree: trial(tap, false), tapBrake: trial(tap, true), slideFree: trial(slide, false), slideBrake: trial(slide, true) };
    });
    check('逆噴射: 地上のブースト中に速度が落ちる', r.tapBrake.grounded && r.tapBrake.state === 'BOOST' && r.tapBrake.speed0 > 5 && r.tapBrake.speed < r.tapFree.speed * 0.8, r);
    check('逆噴射: 地上のスライド中に速度が落ちる', r.slideBrake.grounded && r.slideBrake.speed0 > 5 && r.slideBrake.speed < r.slideFree.speed * 0.8, r);
    check('逆噴射: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 8. ロックオン表示: 照準の進みを左右の目盛りで示す。リコイルで外へ跳ね、終了で元の位置に戻る ---
  if (want('8')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const k = (rt, rd) => getLockChevronKick({ recoilTimer: rt, recoilDuration: rd });
      const c = document.createElement('canvas'); c.width = 200; c.height = 100;
      Object.assign(lockSystem.left, { firstShotRatio: 0.4, recoilTimer: 0.3, recoilDuration: 0.5 });
      drawLockBrackets(c.getContext('2d'), 100, 50, false);
      return { none: k(0, 0.5), start: k(0.5, 0.5), peak: k(0.5 * (1 - LOCK_CHEVRON_KICK_OUT), 0.5), mid: k(0.2, 0.5), end: k(1e-9, 0.5) };
    });
    const m = await page.evaluate(() => {
      const out = { hitJump: 0, hitEnd: 0 };
      // 被弾の押し戻し: 瞬間移動せずに戻る。完了の瞬間に光る
      const st = { firstShotRatio: 0.8, aimTarget: null };
      const t0 = simTime;
      updateAimMarkerView('LEFT', st); st.firstShotRatio = 0.2;
      simTime += 1 / 60; out.hitJump = 0.8 - updateAimMarkerView('LEFT', st).ratio;
      for (let i = 0; i < 30; i++) { simTime += 1 / 60; out.hitEnd = updateAimMarkerView('LEFT', st).ratio; }
      st.firstShotRatio = 1; simTime += 1 / 60; out.flash = updateAimMarkerView('LEFT', st).flashAt === simTime;
      // 色: 合わせている間は水色、完了で赤（近接武器は黄色）
      const colorAt = (key, ratio) => {
        const used = [], g = document.createElement('canvas').getContext('2d'), oFill = g.fillText.bind(g);
        g.fillText = (...a) => { used.push(g.fillStyle); oFill(...a); };
        drawAimMarker(g, key, { firstShotRatio: ratio, aimTarget: null }, 100, 50, 20);
        return used[0];
      };
      const hex = (n) => { const g = document.createElement('canvas').getContext('2d'); g.fillStyle = bmCss(n); return g.fillStyle; };
      simTime += 1; const cl = colorAt('LEFT', 0.5), cr = colorAt('RIGHT', 0.5);
      simTime += 1; const dl = colorAt('LEFT', 1), dr = colorAt('RIGHT', 1);
      // 点いている目盛りの数: 進みに合わせて増え、完了で全部。左は左半分だけ
      const lit = (key, ratio) => { const g = document.createElement('canvas').getContext('2d'); let n = 0, best = 0, xs = []; const oB = g.beginPath, oM = g.moveTo, oS = g.stroke; g.beginPath = function () { n = 0; return oB.call(this); }; g.moveTo = function (x, y) { n++; xs.push(x); return oM.call(this, x, y); }; g.stroke = function () { if (g.globalAlpha > RETICLE_DIM + 0.05) best = Math.max(best, n); return oS.apply(this, arguments); }; simTime += 1; drawAimMarker(g, key, { firstShotRatio: ratio, canShoot: true, aimTarget: null }, 100, 50, 36); return [best, xs.every((x) => (key === 'LEFT' ? x < 100 : x > 100))]; };
      out.lit = [0, 0.25, 0.5, 1].map((v) => lit('LEFT', v)[0]); out.half = [lit('LEFT', 0.5)[1], lit('RIGHT', 0.5)[1]];
      // 濃さ: 完了しても撃てない間は半透明、撃てるときは濃い、合わせている間は濃い
      const solid = (ratio, canShoot, recoilTimer = 0) => { const s = { firstShotRatio: ratio, canShoot, recoilTimer, aimTarget: null }; let v; for (let i = 0; i < 20; i++) { simTime += 1 / 60; v = updateAimMarkerView('LEFT', s); } return v.solid; };
      out.solid = [solid(0.5, false), solid(1, false), solid(1, true), solid(1, false), solid(1, false, 0.5)];
      // 実際の武器の判定: 射程外・射線なし・リロード中は撃てない、全部そろうと撃てる
      { startMode('TEST', { seed: 3 }); window.__step(5);
        const oPath = computeShotPath; let clear = true; computeShotPath = () => ({ clear });
        const w = WEAPONS.AR, arm0 = equippedArms.RIGHT; equippedArms.RIGHT = 'AR';
        const tgt = enemies.find((e) => e.alive), mid = (w.minRange + w.maxRange) / 2;
        const run = (dist, extra) => { const s = Object.assign({ aimRemaining: 0, reloadTimer: 0, pendingReload: false, recoilTimer: 0, burstRemaining: 0, acquireTimer: 10, lockProgress: 1 }, extra); updateArmWeapon('RIGHT', s, tgt, dist, 1 / 60, mech); return s.canShoot; };
        out.can = { ok: run(mid), far: run(w.maxRange + 10), reload: run(mid, { reloadTimer: 0.3 }) };
        clear = false; out.can.blocked = run(mid);
        computeShotPath = oPath; equippedArms.RIGHT = arm0; }
      out.colors = cl === hex('sky-200') && cr === hex('sky-200') && dl === hex(WEAPONS[equippedArms.LEFT].isMelee ? 'yellow-300' : 'red-500') && dr === hex('red-500');
      simTime = t0;
      return out;
    });
    check('照準マーカー: 合わせている間は水色、完了で赤（近接武器は黄色）', m.colors, m);
    check('照準マーカー: 完了しても射程外・射線なし・リロード中は半透明、撃てるとき・合わせている間・リコイル中は濃い', JSON.stringify(m.solid) === '[1,0,1,0,1]' && m.can.ok && !m.can.far && !m.can.reload && !m.can.blocked, { solid: m.solid, can: m.can });
    check('照準マーカー: 左右それぞれの半分の目盛りが、照準の進みに合わせて増え、完了で全部点く', m.lit[0] === 0 && m.lit[1] > 0 && m.lit[2] > m.lit[1] && m.lit[3] === 19 && m.half.every(Boolean), m);
    check('照準マーカー: 被弾の押し戻しは滑らかに戻り、完了の瞬間に光る', m.hitJump > 0 && m.hitJump < 0.3 && Math.abs(m.hitEnd - 0.2) < 0.01 && m.flash, m);
    check('ロック表示: リコイルなしでは動かない', r.none === 0, r);
    check('ロック表示: リコイル開始直後に外へ跳ねて最大になり、終了で戻る', r.start === 0 && Math.abs(r.peak - 8) < 1e-6 && r.mid > 0 && r.mid < r.peak && r.end < 1e-6, r);
    check('ロック表示: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 9. 撃破後の爆発: 2秒後に爆発、半径=モデルを包む球の3倍、ダメージ=max(100, 50×直径)、誘爆、球が地面に届けば砂煙、予兆の火花、残骸の勢い ---
  if (want('9')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 11 }); window.__step(10);
      enemyAttackEnabled = false;
      const activeDust = () => blastDustPool.filter((p) => p.active).length;
      const [a, b] = enemies;
      // A の近くに B と自機を置く
      const ax = 0, az = -20;
      const place = (e, x, z) => { e.homeX = x; e.homeZ = z; e.patrolR = 0; e.pos.set(x, getFootprintGroundHeightAt(x, z, 0.95) + 0.03, z); e.vel.set(0, 0, 0); };
      place(a, ax, az);
      const radiusA = getWreckBlastRadius(a.rig.boundRadius);
      place(b, ax + radiusA * 0.6, az);
      b.hp = 50;   // A の爆発で撃破され、誘爆するように
      mech.pos.set(ax - radiusA * 0.6, getGroundHeightAt(ax - radiusA * 0.6, az), az); mech.vel.set(0, 0, 0); mech.isGrounded = true;
      mech.hp = 1e5; mech.maxHp = 1e5;   // 2回の爆発で撃破されないように
      const hp0 = mech.hp;
      window.__step(2);
      damageEnemy(a, 99999, null);
      const out = { radiusA, boundA: a.rig.boundRadius, wreckRadiusA: a.wreckRadius, dmgA: getWreckBlastDamage(radiusA) };
      window.__step(30);
      out.sparksDuringWreck = frictionSparks.length;
      window.__step(84);   // 1.9 秒
      out.visibleBefore = a.rig.root.visible; out.bAliveBefore = b.alive; out.dustBefore = activeDust();
      window.__step(10);    // 2.07 秒
      out.visibleAfter = a.rig.root.visible; out.bAliveAfter = b.alive; out.dustAfter = activeDust();
      out.playerDamage = hp0 - mech.hp;
      out.bWreckTimer = b.wreckTimer;
      // 自機も B の残骸も爆風で吹き飛ぶので、B が爆発する直前に自機を B の隣へ置く
      window.__step(110);
      const hp1 = mech.hp;
      out.bSlid = Math.hypot(b.pos.x - (0 + radiusA * 0.6), b.pos.z - (-20));
      mech.pos.set(b.pos.x - 2, getGroundHeightAt(b.pos.x - 2, b.pos.z), b.pos.z); mech.vel.set(0, 0, 0); mech.isGrounded = true;
      window.__step(15);    // B の誘爆
      out.playerDamageChain = hp1 - mech.hp;
      out.bVisibleAfterChain = b.rig.root.visible;
      out.playerDamageTotal = hp0 - mech.hp;
      out.dmgB = getWreckBlastDamage(getWreckBlastRadius(b.rig.boundRadius));
      out.formula = [getWreckBlastDamage(10), getWreckBlastDamage(1), getWreckBlastDamage(2), getWreckBlastDamage(3)];
      return out;
    });
    check('爆発: ダメージ式（半径10mで1000、最低100、直径に比例）', JSON.stringify(r.formula) === JSON.stringify([1000, 100, 200, 300]), r.formula);
    check('爆発: 半径はモデルを包む球の半径の3倍', Math.abs(r.wreckRadiusA - r.boundA * 3) < 1e-9 && r.boundA > 1.5, r);
    check('爆発: 爆発までのあいだ予兆の火花が出る', r.sparksDuringWreck > 10, r);
    check('爆発: 2秒経つまでは残骸が残っている', r.visibleBefore && r.bAliveBefore && r.dustBefore === 0, r);
    check('爆発: 2秒後に爆発して残骸が消え、球が地面に届いていれば砂煙が出る', !r.visibleAfter && r.dustAfter > 20, r);
    check('爆発: 範囲内の機体（敵・自機）にダメージ', !r.bAliveAfter && Math.abs(r.playerDamage - r.dmgA) < 1e-6, r);
    check('爆発: 撃破された機体が誘爆する', r.bWreckTimer > 1.9 && !r.bVisibleAfterChain && Math.abs(r.playerDamageChain - r.dmgB) < 1e-6, r);
    check('爆発: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }
  if (!ONLY.length || ONLY.includes('9')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 12 }); window.__step(10);
      enemyAttackEnabled = false;
      mech.pos.y = 300; mech.vel.set(0, 0, 0); mech.isGrounded = false;
      damagePlayer(99999, null);
      const y0 = mech.pos.y;
      window.__step(60);
      const visibleMid = playerRig.root.visible, yMid = mech.pos.y;
      window.__step(65);
      return { y0, yMid, visibleMid, visibleAfter: playerRig.root.visible, grounded: mech.isGrounded, dust: blastDustPool.filter((p) => p.active).length };
    });
    check('爆発: 空中で撃破された残骸は落下する', r.yMid < r.y0 - 5 && r.visibleMid, r);
    check('爆発: 球が地面に届かない高さで爆発したときは砂煙を出さない', !r.visibleAfter && !r.grounded && r.dust === 0, r);
    check('爆発（空中）: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  if (!ONLY.length || ONLY.includes('9')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 13 }); window.__step(10);
      enemyAttackEnabled = false;
      // 低い空中（球が地面に届く高さ）で爆発 → 砂煙が出る
      const R = getWreckBlastRadius(playerRig.boundRadius);
      const gy = getGroundHeightAt(mech.pos.x, mech.pos.z);
      damagePlayer(99999, null);
      const lowAir = { R };
      // 爆発の直前に、爆心が地面から R の半分の高さで止まるようにする
      window.__step(119);
      mech.pos.y = gy + R * 0.5 - TORSO_CORE_Y; mech.vel.set(0, 0, 0); mech.isGrounded = false;
      window.__step(3);
      lowAir.dust = blastDustPool.filter((p) => p.active).length;
      // とどめの攻撃の勢いで残骸が吹き飛ぶ（敵）
      const e = enemies[0];
      const x0 = e.pos.x, z0 = e.pos.z;
      const dir = new THREE.Vector3(1, 0, 0);
      damageEnemy(e, 99999, null, bmHex('sky-400'), 115, dir);
      const v0 = Math.hypot(e.vel.x, e.vel.z);
      window.__step(110);
      return { lowAir, v0, slid: Math.hypot(e.pos.x - x0, e.pos.z - z0), stillWreck: e.wreckTimer > 0 };
    });
    check('爆発: 空中でも球が地面に届く高さなら砂煙が出る', r.lowAir.dust > 20, r);
    check('爆発: とどめの勢いで残骸が吹き飛んでいく（爆発の直前まで）', r.v0 > 20 && r.slid > 10 && r.stillWreck, r);
    check('爆発（勢い・低空）: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 10. 共通の範囲爆発エフェクト: 手榴弾にも同じ演出（全方向の炎・地面の砂煙）が出る ---
  if (want('10')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 14 }); window.__step(10);
      enemyAttackEnabled = false;
      const n0 = particles.length;
      const g = { impactPos: new THREE.Vector3(10, getGroundHeightAt(10, 0), 0), radius: 8.4, damage: 0, impactForce: 0, sourceEnemyPos: new THREE.Vector3(0, 0, -40) };
      detonateGrenade(g);
      const down = particles.slice(n0).filter((p) => p.vy < -1).length;
      const up = particles.slice(n0).filter((p) => p.vy > 1).length;
      return { explosions: areaExplosions.length, down, up, dust: blastDustPool.filter((p) => p.active).length };
    });
    check('共通爆発: 手榴弾でも範囲爆発エフェクトが出る', r.explosions === 1 && r.dust > 20, r);
    check('共通爆発: 炎が全周囲（下向きにも）に広がる', r.down > 20 && r.up > 20, r);
    check('共通爆発: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 11a. ドローン: 建物を越えるときに座標が跳ばない（滑らかに上昇して越える・建物にめり込まない） ---
  if (want('11a')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const out = {};
      startMode('TEST', { seed: 33 }); window.__step(5);
      switchBattleArea('VOXEL_CITY'); window.__step(5);
      mech.hp = 1e7; mech.maxHp = 1e7;
      enemyAttackEnabled = false;
      const drones = enemies.filter((e) => e.kind === 'DRONE');
      // 背の高い建物を1つ選び、その手前の低い高度にドローンを置き、自機を建物の向こう側に置く
      let obs = null;
      for (const o of obstacles) {
        const gy = getGroundHeightAt(o.x, o.z);
        if (o.topY - gy > 14 && o.halfW > 3 && Math.abs(o.x) < ARENA_HALF - 60 && Math.abs(o.z) < ARENA_HALF - 60) { obs = o; break; }
      }
      out.foundBuilding = Boolean(obs);
      if (!obs) return out;
      const d = drones[0];
      const sx = obs.x - obs.halfW - 10;
      d.pos.set(sx, getDroneSurfaceY(sx, obs.z) + 5 - TORSO_CORE_Y, obs.z);
      d.vel.set(0, 0, 0); d.vy = 0; d.baseY = getDroneSurfaceY(sx, obs.z); d.falling = false;
      d.homeX = d.pos.x; d.homeZ = d.pos.z;
      const px = obs.x + obs.halfW + 26;
      mech.pos.set(px, getGroundHeightAt(px, obs.z), obs.z); mech.vel.set(0, 0, 0);
      out.buildingHeight = +(obs.topY - getGroundHeightAt(obs.x, obs.z)).toFixed(1);
      const watch = drones.map((e) => ({ e, prev: e.pos.clone() }));
      let maxStep = 0, minClear = Infinity, crossed = false;
      for (let i = 0; i < 900; i++) {
        // 自機は建物の向こう側を行き来する（ドローンが回り込み続ける）
        mech.pos.z = obs.z + Math.sin(i / 120) * 20; mech.pos.y = getGroundHeightAt(mech.pos.x, mech.pos.z);
        window.__step(1);
        for (const w of watch) {
          if (!w.e.alive || w.e.falling) { w.prev.copy(w.e.pos); continue; }
          maxStep = Math.max(maxStep, w.e.pos.distanceTo(w.prev));
          minClear = Math.min(minClear, w.e.pos.y + TORSO_CORE_Y - getDroneSurfaceY(w.e.pos.x, w.e.pos.z));
          w.prev.copy(w.e.pos);
        }
        if (d.pos.x > obs.x + obs.halfW) crossed = true;
      }
      out.maxStep = +maxStep.toFixed(3);
      out.minClear = +minClear.toFixed(2);
      out.crossed = crossed;
      enemyAttackEnabled = true;
      return out;
    });
    check('ドローン: 市街地に背の高い建物がある', r.foundBuilding, r);
    check('ドローン: 建物を越えて自機の方へ回り込める', r.crossed, r);
    check('ドローン: 1ステップで座標が跳ばない（0.35m 以下）', r.maxStep <= 0.35, r);
    check('ドローン: 建物・地面にめり込まない', r.minClear >= 0.85, r);
    check('ドローン（建物越え）: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 11. ドローン・再出撃の自由落下・敵無敵デバッグ ---
  if (want('11')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const out = {};
      startMode('TEST', { seed: 21 }); window.__step(10);
      const drones = () => enemies.filter((e) => e.kind === 'DRONE');
      out.dronesArena = drones().length;
      // 浮遊高度: 真下の面から 5〜10m。ただし近く（16m 以内）に背の高い障害物があるときは、越えるための早めの上昇を認める
      out.altArena = [];
      out.altOk = true;
      for (let i = 0; i < 30; i++) {
        window.__step(10);
        for (const d of drones()) {
          const sy = getDroneSurfaceY(d.pos.x, d.pos.z);
          const alt = d.pos.y + TORSO_CORE_Y - sy;
          let allow = 0;
          for (const o of obstacles) {
            const dx = Math.max(0, Math.abs(d.pos.x - o.x) - o.halfW);
            const dz = Math.max(0, Math.abs(d.pos.z - o.z) - o.halfD);
            if (Math.hypot(dx, dz) < 16) allow = Math.max(allow, o.topY - sy);
          }
          if (alt < 4.9 || alt > 10.1 + allow) { out.altOk = false; out.altArena.push({ step: i * 10, name: d.name, alt: +alt.toFixed(2), allow: +allow.toFixed(1) }); }
        }
      }
      // ドローンの機銃が自機に当たる（一発のダメージは小さい）
      mech.hp = 1e5; mech.maxHp = 1e5;
      const d0 = drones()[0];
      mech.pos.set(d0.pos.x + 20, getGroundHeightAt(d0.pos.x + 20, d0.pos.z), d0.pos.z); mech.vel.set(0, 0, 0);
      const hpBefore = mech.hp;
      const hits = [];
      const origDamage = damagePlayer;
      damagePlayer = (dmg, ...rest) => { hits.push(dmg); return origDamage(dmg, ...rest); };
      window.__step(240);
      damagePlayer = origDamage;
      out.droneHits = hits.filter((h) => h === DRONE_MG_DAMAGE).length;
      out.hpLost = hpBefore - mech.hp;
      // 敵無敵
      debugEnemyInvincible = true;
      damageEnemy(enemies[0], 99999, null);
      out.invincible = { hp: enemies[0].hp, alive: enemies[0].alive };
      debugEnemyInvincible = false;
      // 地上の敵の再出撃: 高度 20m から落下
      const g = enemies[0];
      damageEnemy(g, 99999, null);
      window.__step(Math.ceil(6.6 * 60));
      out.gruntRespawn = { alive: g.alive, height: +(g.pos.y - getFootprintGroundHeightAt(g.pos.x, g.pos.z, 0.95)).toFixed(1), falling: g.falling };
      window.__step(90);
      out.gruntLanded = { falling: g.falling, height: +(g.pos.y - getFootprintGroundHeightAt(g.pos.x, g.pos.z, 0.95)).toFixed(2) };
      // ドローンの再出撃: 落下してから浮遊高度へ
      const d = drones()[1];
      damageEnemy(d, 99999, null);
      window.__step(Math.ceil(6.6 * 60));
      out.droneRespawn = { alive: d.alive, alt: +(d.pos.y + TORSO_CORE_Y - getDroneSurfaceY(d.pos.x, d.pos.z)).toFixed(1), falling: d.falling };
      window.__step(360);
      out.droneSettled = +(d.pos.y + TORSO_CORE_Y - getDroneSurfaceY(d.pos.x, d.pos.z)).toFixed(2);
      // 自機の再出撃: 高度 20m から落下、10m より上では操作できない
      mech.maxHp = 1000; mech.hp = 1000;
      damagePlayer(99999, null);
      for (let i = 0; i < 400 && mech.isDestroyed; i++) window.__step(1);
      const gy = getGroundHeightAt(mech.pos.x, mech.pos.z);
      out.playerRespawn = { destroyed: mech.isDestroyed, height: +(mech.pos.y - gy).toFixed(1), locked: mech.dropLocked };
      // カタパルト射出: マップ端の上空から、出撃地点へ向けて強い速さで弾き出される
      const cfg = BATTLE_AREAS[currentAreaKey];
      out.catapult = { edge: +Math.max(Math.abs(mech.pos.x), Math.abs(mech.pos.z)).toFixed(1), half: ARENA_HALF, hSpeed: +Math.hypot(mech.vel.x, mech.vel.z).toFixed(1),
        towardSpawn: (cfg.spawnX - mech.pos.x) * mech.vel.x + (cfg.spawnZ - mech.pos.z) * mech.vel.z > 0, kick: mech.thrusterKick > 1 };
      const stateBefore = mech.state;
      triggerTapAction(); window.__step(2);
      out.tapWhileLocked = mech.state === stateBefore && mech.state !== 'BOOST';
      for (let i = 0; i < 120 && mech.dropLocked; i++) window.__step(1);
      out.unlockHeight = +(mech.pos.y - getGroundHeightAt(mech.pos.x, mech.pos.z)).toFixed(1);
      for (let i = 0; i < 240 && !mech.isGrounded; i++) window.__step(1);
      // 射出し直して（撃たれないように攻撃は止めて）着地後の滑りを見る
      enemyAttackEnabled = false; window.__step(90);
      catapultLaunch(mech, cfg.spawnX, cfg.spawnZ); for (let i = 0; i < 240 && !mech.isGrounded; i++) window.__step(1);
      // 着地したら、操作しない限り長く滑る。操作（逆噴射など）で滑りは終わる
      const L = mech.pos.clone(); out.landSpeed = +Math.hypot(mech.vel.x, mech.vel.z).toFixed(1); out.skidOn = mech.catapultSkid;
      let sn = 0; while (mech.catapultSkid && sn++ < 400) window.__step(1);
      out.skid = { dist: +Math.hypot(mech.pos.x - L.x, mech.pos.z - L.z).toFixed(1), sec: +(sn / 60).toFixed(2) };
      catapultLaunch(mech, cfg.spawnX, cfg.spawnZ); for (let i = 0; i < 240 && !mech.isGrounded; i++) window.__step(1);
      triggerTapAction(); window.__step(2); out.skidCancel = !mech.catapultSkid;
      switchBattleArea('VOXEL_CITY'); window.__step(5);
      out.dronesCity = drones().length;
      return out;
    });
    check('ドローン: 全マップに出る', r.dronesArena === 2 && r.dronesCity === 3, r);
    check('ドローン: 浮遊高度は 5〜10m（背の高い障害物の近くでは越えるための上昇を認める）', r.altOk, r.altArena);
    check('ドローン: 一発の威力が低い連射機銃で撃ってくる', r.droneHits >= 10, r);
    check('敵無敵: HP が 1 より下がらない', r.invincible.hp === 1 && r.invincible.alive, r.invincible);
    check('再出撃: 地上の敵は高度 20m 付近から落下して着地する', r.gruntRespawn.alive && r.gruntRespawn.height > 14 && r.gruntRespawn.falling && !r.gruntLanded.falling && r.gruntLanded.height < 0.2, r);
    check('再出撃: ドローンは落下してから浮遊高度へ戻る', r.droneRespawn.alive && r.droneRespawn.alt > 14 && r.droneSettled >= 4.9 && r.droneSettled <= 10.1, r);
    check('再出撃: 自機はカタパルト射出（マップ端の上空 30m から出撃地点へ強く弾き出される）、10m より上では操作できない', !r.playerRespawn.destroyed && r.playerRespawn.height > 29 && r.playerRespawn.locked && r.tapWhileLocked && r.catapult.edge > r.catapult.half - 9 && r.catapult.hSpeed >= 110 && r.catapult.towardSpawn && r.catapult.kick, r);
    check('再出撃: カタパルト射出は速い勢いで着地し、そのまま 35m 以上滑って止まる。操作すれば滑りは終わる', r.landSpeed > 40 && r.skidOn && r.skid.dist > 35 && r.skid.dist < 75 && r.skid.sec > 1.2 && r.skidCancel, r);
    check('再出撃: 高度 10m 以下で操作できるようになる', r.unlockHeight <= 10.05 && r.unlockHeight > 8, r);
    check('ドローン・再出撃: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 12. ライバル機（1VS1・設定から呼び出し） ---
  if (want('12')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const out = {};
      autoFire = false;   // 自機に先に撃破されないように
      startMode('DUEL', { seed: 31 }); window.__step(5);
      out.duelEnemies = enemies.map((e) => e.kind);
      const rv = enemies[0];
      out.inMechs = mechs.includes(rv.mech) && rv.mech.ownerUnit === rv;
      out.samePerformance = rv.maxHp === mech.maxHp && rv.hitRadius === mech.hitRadius && rv.mech !== mech;
      mech.hp = 1e5; mech.maxHp = 1e5;
      mech.pos.set(60, 0, 70); rv.mech.pos.set(60, 0, 30); window.__step(1);   // 出撃地点は遮蔽物の陰で、攻撃が当たるかが運しだいになるため、開けた場所に置く
      const p0 = rv.pos.clone();
      const cmds = {};
      const orig = queueMechCommand;
      queueMechCommand = (m, cmd) => { if (m === rv.mech) cmds[cmd.type] = (cmds[cmd.type] || 0) + 1; return orig(m, cmd); };
      window.__step(60 * 12);
      queueMechCommand = orig;
      out.cmds = cmds;
      out.moved = rv.pos.distanceTo(p0);
      out.playerDamaged = 1e5 - mech.hp;
      out.rivalLocked = Boolean(rv.mech.lock.lockedTarget) || cmds.TAP > 0;
      // 撃破 → 残骸 → 爆発 → 高度 20m から再出撃
      damageEnemy(rv, 99999, null, bmHex('sky-400'), 20, new THREE.Vector3(1, 0, 0));
      out.wreck = { alive: rv.alive, mechDestroyed: rv.mech.isDestroyed };
      window.__step(Math.ceil((getPlayerRespawnWait() + 0.1) * 60));
      out.respawn = { alive: rv.alive, height: +(rv.pos.y - getGroundHeightAt(rv.pos.x, rv.pos.z)).toFixed(1), locked: rv.mech.dropLocked };
      // 設定から呼び出し（テストモード）
      startMode('TEST', { seed: 32 }); window.__step(5);
      const n0 = enemies.length, m0 = mechs.length;
      setRivalSummoned(true);
      out.summon = { added: enemies.length - n0, mechsAdded: mechs.length - m0 };
      startMode('TEST', { seed: 33 }); window.__step(5);
      out.persists = enemies.some((e) => e.kind === 'RIVAL');
      setRivalSummoned(false);
      out.removed = { rival: enemies.some((e) => e.kind === 'RIVAL'), mechs: mechs.length };
      return out;
    });
    check('ライバル機: 1VS1 はライバル機だけ', JSON.stringify(r.duelEnemies) === JSON.stringify(['RIVAL']), r.duelEnemies);
    check('ライバル機: 自機と同じ機体の仕組み（mechs に入り、HP・被弾コリジョンも同じ）', r.inMechs && r.samePerformance, r);
    check('ライバル機: 自機と同じコマンドで動き、攻撃してくる', r.cmds.AIM > 0 && (r.cmds.FLICK || 0) + (r.cmds.TAP || 0) > 5 && r.moved > 5 && r.playerDamaged > 0, r);
    check('ライバル機: 撃破で残骸になり、マップ端の上空からカタパルト射出で再出撃する', !r.wreck.alive && r.wreck.mechDestroyed && r.respawn.alive && r.respawn.height > 15 && r.respawn.locked, r);
    check('ライバル機: 設定から呼べて、試合をやり直しても残り、外せる', r.summon.added === 1 && r.summon.mechsAdded === 1 && r.persists && !r.removed.rival && r.removed.mechs === 1, r);
    check('ライバル機: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 13. 爆発の衝撃で吹き飛ぶ（上向きの勢い）・破片と火花は高く舞い上がりすぎない ---
  if (want('13')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 41 }); window.__step(10);
      enemyAttackEnabled = false;
      const [a, b] = enemies;
      const place = (e, x, z) => { e.homeX = x; e.homeZ = z; e.patrolR = 0; e.pos.set(x, getFootprintGroundHeightAt(x, z, 0.95) + 0.03, z); e.vel.set(0, 0, 0); };
      place(a, 0, -20);
      place(b, 3, -20);
      b.hp = 1e5; b.maxHp = 1e5;   // 撃破されずに吹き飛ぶのを見る
      mech.hp = 1e5; mech.maxHp = 1e5;
      mech.pos.set(-3, getGroundHeightAt(-3, -20), -20); mech.vel.set(0, 0, 0); mech.isGrounded = true;
      window.__step(2);
      damageEnemy(a, 99999, null);
      window.__step(119);
      const n0 = particles.length, s0 = frictionSparks.length;
      const by0 = b.pos.y;
      window.__step(3);
      const newParts = particles.slice(n0);
      const vyMax = Math.max(...newParts.map((p) => Math.abs(p.vy)));
      const hMax = Math.max(...newParts.map((p) => Math.hypot(p.vx, p.vz)));
      const out = {
        player: { grounded: mech.isGrounded, vy: +mech.vel.y.toFixed(2) },
        grunt: { blown: b.blown, falling: b.falling, rose: +(b.pos.y - by0).toFixed(2) },
        vyMax: +vyMax.toFixed(1), hMax: +hMax.toFixed(1)
      };
      window.__step(90);
      out.gruntLanded = { blown: b.blown, falling: b.falling };
      return out;
    });
    check('吹き飛び: 爆発に巻き込まれた自機は宙に浮く', !r.player.grounded && r.player.vy > 3, r.player);
    check('吹き飛び: 爆発に巻き込まれた敵メカも宙に浮いて飛び、着地する', r.grunt.blown && r.grunt.falling && r.grunt.rose > 0.1 && !r.gruntLanded.blown && !r.gruntLanded.falling, r);
    check('爆発の破片: 上下にも水平と同じくらい飛び散る（00131 で球状の爆発範囲にそろえた）', r.vyMax <= r.hMax * 1.1 && r.vyMax > r.hMax * 0.6, r);
    check('吹き飛び: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 14. 描画の軽量化（粒のまとめ描き・解像度の自動調整・薄れた土煙の早期消去・建物の部品のまとめ）---
  // スマホと同じく画素密度 2 の画面で開く（解像度を下げる余地があるように）
  if (want('14')) {
    const { page, errors, ctx } = await openPage(browser, { dpr: 2 });
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 41 }); window.__step(10);
      enemyAttackEnabled = false;
      mech.hp = 1e6; mech.maxHp = 1e6;
      const e = enemies[0];
      e.pos.set(mech.pos.x + 6, e.pos.y, mech.pos.z - 8);
      damageEnemy(e, 99999, null);
      window.__step(123);
      const out = {};
      // 爆発の粒は 1 つの InstancedMesh で描く（粒の数だけ描画が増えない）
      let particleMeshes = 0;
      scene.traverse((o) => { if (o.isMesh && o.geometry === particleGeo) particleMeshes++; });
      out.particles = { n: particles.length, inst: particleMesh.count, meshes: particleMeshes };
      // 土煙: 寿命より前でも薄れきったら消える
      window.__step(150);
      out.dustLeft = blastDustPool.filter((p) => p.active && p.mat.opacity < DUST_PUFF_CULL_OPACITY && p.age / p.maxLife > 0.3).length;
      setRenderQuality('ULTRA');   // 自動で下がるのは HIGH・ULTRA のときだけ
      // 解像度の自動調整: テスト（一定の 16.7ms）では最高のまま → 重いフレームが続くと下がる → 軽くなると戻る
      out.scale0 = renderScale.current; const draw = renderer.render; renderer.render = () => {};      // 大きさだけを見るので、描画は省く
      window.__step(90, 40);
      out.scaleSlow = renderScale.current;
      out.bufW = renderer.getContext().drawingBufferWidth;
      window.__step(60 * 40, 16.667);
      out.scaleBack = renderScale.current; renderer.render = draw;
      out.overlayW = overlay2d.width;
      return out;
    });
    check('軽量化: 爆発の粒は 1 回の描画にまとめてある', r.particles.n > 50 && r.particles.inst === r.particles.n && r.particles.meshes === 1, r.particles);
    check('軽量化: 薄れきった土煙は残らない', r.dustLeft === 0, r);
    check('軽量化: 重いと 3D の解像度が下がり、軽くなると戻る（HUD は端末の解像度のまま）',
      r.scaleSlow < r.scale0 && r.scaleBack === r.scale0 && r.bufW < r.overlayW + 1, r);
    // 廃墟の街: 建物の窓の帯・柱・鉄筋は 1 つのメッシュにまとめてある
    const c = await page.evaluate(() => {
      switchBattleArea('VOXEL_CITY'); startMode('TEST', { seed: 3 }); window.__step(5);
      let meshes = 0;
      arenaGroup.traverse((o) => { if (o.isMesh) meshes++; });
      // 建物・遮蔽物は 1 つずつ 1 枚の網（外壁の模様つき）。当たり判定の箱は見えない
      const occ = occluders.filter((o) => o.meshMat && o.meshMat.emissiveMap);
      // 当たり判定は、見た目を東京と同じ仕組みに替える前（Ver.1.02.00401）と同じ: 障害物 99、地面の高さと種類の並び
      let h = 0, m = 0; const H = voxelTerrain.heights, C = voxelTerrain.cellMats;
      for (let i = 0; i < H.length; i++) { h = (h * 31 + Math.round(H[i] * 10) + 7) % 1000000007; m = (m * 31 + C[i] + 1) % 1000000007; }
      // 地面は区画ごとに、遠いほど粗い網へ切り替わる（機体の近くは細かい・遠くは粗い）
      renderer.render(scene, camera);
      const lods = []; arenaGroup.traverse((o) => { if (o.isLOD && o.levels.length > 1 && o.levels[1].object.isMesh) lods.push(o); });
      const cp = camera.getWorldPosition(new THREE.Vector3()), dist = (o) => o.position.distanceTo(cp), nearL = lods.filter((o) => dist(o) < 100), farL = lods.filter((o) => dist(o) > 215);
      const lod = { n: lods.length, near: nearL.length, far: farL.length, nearFine: nearL.every((o) => o.getCurrentLevel() === 0), farCoarse: farL.every((o) => o.getCurrentLevel() === o.levels.length - 1), fewer: lods.every((o) => o.levels.every((l, i) => !i || l.object.geometry.index.count < o.levels[i - 1].object.geometry.index.count)) };
      const b0 = obstacles[0], hidden = obstacles.every((o) => o.mesh.visible === false);
      return { meshes, occ: occ.length, merged: occ.every((o) => o.meshMat.vertexColors), lod, obst: obstacles.length, waist: obstacles.filter((o) => o.isWaistHigh).length, roof: obstacles.filter((o) => o.isRooftopPart).length, h, m, b0: [b0.x, b0.z, b0.w, b0.h, b0.d], hidden, baked: tokyoBake.tex !== null, soilY: [getGroundHeightAt(54, -38), getGroundHeightAt(0, 48)] };
    });
    check('軽量化: 街の建物の細かい部品はまとめて描く', c.meshes < 500 && c.occ > 10 && c.merged, c);
    check('市街地: 地面は遠い区画ほど粗い網で描く（近くは細かいまま）', c.lod.n > 20 && c.lod.near > 0 && c.lod.far > 0 && c.lod.nearFine && c.lod.farCoarse && c.lod.fewer, c.lod);
    check('市街地: 見た目だけ東京と同じ仕組み（影の焼き込みあり）。障害物 84（27 棟のうち 15 棟が崩れて 2 段の箱）・腰高 18・屋上の箱 24。地面の高さと種類は 00467 で起伏を強めたときの値',
      c.obst === 84 && c.waist === 18 && c.roof === 24 && c.h === 431843082 && c.m === 541904906 && JSON.stringify(c.b0.map((v) => Math.round(v * 10) / 10)) === '[-42,-38.6,19.2,15,12.5]' /* 1 棟目は崩れたビルの高い側 */ && c.hidden && c.baked && Math.abs(c.soilY[0] - 0.9) < 1e-6 && c.soilY[1] === 0, c);
    check('軽量化: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 15. 安定射撃モード（止まってから長押しを続けるとアンカー固定。照準時間半減・集弾向上・押されにくい）---
  if (want('15')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 41 }); window.__step(20);
      enemyAttackEnabled = false;
      mech.hp = 1e6; mech.maxHp = 1e6;
      const hold = (n) => { for (let i = 0; i < n; i++) { queueMechCommand(mech, { type: 'RETRO', initial: i === 0 }); window.__step(1); } };
      const out = {};
      // 走っている最中の長押しは、まず逆噴射で止まる（止まるまでは安定射撃にならない）
      mech.vel.set(14, 0, 0); mech.isGrounded = true;
      hold(3);
      out.whileMoving = { phase: mech.stableBurst.phase, retro: mech.airBrakeActive };
      hold(150);
      out.afterStop = { phase: mech.stableBurst.phase, anchor: mech.stableAnchor, retro: mech.airBrakeActive, speed: +Math.hypot(mech.vel.x, mech.vel.z).toFixed(2) };
      // 固定中はブーストゲージが回復する（逆噴射を止めている）
      mech.boostGauge = 40; hold(30); out.boostRegen = mech.boostGauge > 45;
      out.badge = stateBadge.textContent;
      // 照準時間: 減る速さが 2 倍
      const arm = () => ({ aimRemaining: null, reloadTimer: 0, pendingReload: false, recoilTimer: 0, burstRemaining: 0, acquireTimer: 0, lockProgress: 0 });
      const tgt = enemies.find((e) => e.alive);
      // 照準合わせのある武器（近接武器以外）の腕で測る
      const gunArm = ['LEFT', 'RIGHT'].find((k) => { const w = WEAPONS[mech.equippedArms[k]]; return w && !w.isMelee && w.lockDuration > 0.3; });
      const a1 = arm(); updateArmWeapon(gunArm, a1, tgt, 99999, 0, mech); const s1 = a1.aimRemaining; updateArmWeapon(gunArm, a1, tgt, 99999, 0.1, mech);
      out.gunArm = gunArm;
      out.aimDropAnchored = +(s1 - a1.aimRemaining).toFixed(3);
      out.spreadMul = getStableBurstSpreadMul(mech);
      // 被弾の押し出しは 1/4
      mech.vel.set(0, 0, 0); applyImpactImpulseToPlayer(8, new THREE.Vector3(1, 0, 0)); out.knockAnchored = +mech.vel.x.toFixed(2);
      // しきい値（BRACED_IMPACT_THRESHOLD）のすぐ下でも全く動かない
      mech.vel.set(0, 0, 0); applyImpactImpulseToPlayer(MECH_PARAMS.BRACED_IMPACT_THRESHOLD - 0.5, new THREE.Vector3(1, 0, 0)); out.knockJustBelow = { vx: +mech.vel.x.toFixed(2), phase: mech.stableBurst.phase };
      hold(10);
      // 小さな爆風はアンカーが持ちこたえる
      applyBlastLift(playerAsTarget, 0); out.smallBlast = { grounded: mech.isGrounded, phase: mech.stableBurst.phase, vy: mech.vel.y };
      hold(10);
      // 大きな爆風はアンカーごと吹き飛ぶ
      applyBlastLift(playerAsTarget, 40); out.bigBlast = { grounded: mech.isGrounded, phase: mech.stableBurst.phase, vy: +mech.vel.y.toFixed(2) };
      window.__step(120);
      // もう一度固定してから指を離しても続く（タップで解除される）
      // タップのダッシュで腰高の遮蔽物に届くとカバー状態（アンカーを打ち込む）になるので、遮蔽物から離れた場所で試す
      mech.pos.set(0, getGroundHeightAt(0, 45), 45); mech.yaw = 0;
      mech.vel.set(0, 0, 0);
      hold(60); out.reanchored = mech.stableBurst.phase;
      window.__step(120); out.released = { phase: mech.stableBurst.phase, anchorAfter: mech.stableAnchor, badge: stateBadge.textContent };
      queueMechCommand(mech, { type: 'TAP' }); window.__step(1);
      out.afterTap = { phase: mech.stableBurst.phase, state: mech.state };
      window.__step(30); out.anchorRetracted = mech.stableAnchor;
      window.__step(90);
      // 比較は遮蔽物から離れた場所で（タップのダッシュで腰高の遮蔽物にぶつかるとカバー状態になるため）
      mech.pos.set(0, getGroundHeightAt(0, 40), 40); mech.vel.set(0, 0, 0); window.__step(20);
      out.freeNotInCover = !isCoverActive(mech) && !isStableBurstEngaged(mech);
      // 固定していないときの比較
      const a2 = arm(); updateArmWeapon(gunArm, a2, tgt, 99999, 0, mech); const s2 = a2.aimRemaining; updateArmWeapon(gunArm, a2, tgt, 99999, 0.1, mech);
      out.aimDropFree = +(s2 - a2.aimRemaining).toFixed(3);
      mech.vel.set(0, 0, 0); applyImpactImpulseToPlayer(8, new THREE.Vector3(1, 0, 0)); out.knockFree = +mech.vel.x.toFixed(2);
      window.__step(60);
      // フリック（動き出す操作）で解除される
      mech.vel.set(0, 0, 0); hold(60);
      out.beforeFlick = mech.stableBurst.phase;
      queueMechCommand(mech, { type: 'FLICK', dx: 200, dy: 0 }); window.__step(1);
      out.afterFlick = mech.stableBurst.phase;
      // 見た目: アンカーがリグに付いている
      out.rigAnchors = Boolean(playerRig.leftLeg.anchor && playerRig.rightLeg.anchor);
      // 固定したまま試合をやり直しても持ち越さない
      mech.vel.set(0, 0, 0); hold(60);
      out.beforeRestart = mech.stableBurst.phase;
      // 強い衝撃（榴弾クラス）はそのまま受け、アンカーが外れて押し出される
      mech.vel.set(0, 0, 0); applyImpactImpulseToPlayer(MECH_PARAMS.BRACED_IMPACT_THRESHOLD + 5, new THREE.Vector3(1, 0, 0));
      out.strongKnock = { vx: +mech.vel.x.toFixed(2), phase: mech.stableBurst.phase };
      startMode('TEST', { seed: 41 }); window.__step(2);
      out.afterRestart = { phase: mech.stableBurst.phase, anchor: mech.stableAnchor };
      return out;
    });
    check('安定射撃: 走っている最中の長押しはまず逆噴射', r.whileMoving.phase === 'NONE' && r.whileMoving.retro, r.whileMoving);
    check('安定射撃: 止まってから長押しを続けるとアンカー固定・逆噴射は止まる', r.afterStop.phase === 'ANCHORED' && r.afterStop.anchor === 1 && !r.afterStop.retro && r.afterStop.speed < 0.05, r.afterStop);
    check('安定射撃: 固定中はブーストゲージが回復し、状態表示は STABLE', r.boostRegen && r.badge === 'STABLE', r);
    check('安定射撃: 照準時間は半分（減る速さ 2 倍）・弾のばらつき 1/2', r.freeNotInCover && Math.abs(r.aimDropAnchored - 0.2) < 1e-6 && Math.abs(r.aimDropFree - 0.1) < 1e-6 && r.spreadMul === 0.5, r);
    check('安定射撃: しきい値未満の衝撃は無効（全く動かない）', r.knockAnchored === 0 && r.knockJustBelow.vx === 0 && r.knockJustBelow.phase === 'ANCHORED' && Math.abs(r.knockFree - 8) < 0.01, r);
    check('安定射撃: 強い衝撃は受けてアンカーが外れる', r.beforeRestart === 'ANCHORED' && r.strongKnock.vx > 20 && r.strongKnock.phase === 'NONE', r.strongKnock);
    check('安定射撃: 小さな爆風は持ちこたえ、大きな爆風ではアンカーごと吹き飛ぶ',
      r.smallBlast.grounded && r.smallBlast.phase === 'ANCHORED' && r.smallBlast.vy <= 0 && !r.bigBlast.grounded && r.bigBlast.phase === 'NONE' && r.bigBlast.vy > 3, r);
    check('安定射撃: 指を離しても続き、タップで解除されてアンカーを引き込む',
      r.reanchored === 'ANCHORED' && r.released.phase === 'ANCHORED' && r.released.anchorAfter === 1 && r.released.badge === 'STABLE' &&
      r.afterTap.phase === 'NONE' && r.anchorRetracted === 0, r);
    check('安定射撃: フリックで解除', r.beforeFlick === 'ANCHORED' && r.afterFlick === 'NONE' && r.rigAnchors, r);
    check('安定射撃: 試合をやり直すと解除される', r.beforeRestart === 'ANCHORED' && r.afterRestart.phase === 'NONE' && r.afterRestart.anchor === 0, r);
    check('安定射撃: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 16. 安定射撃モードの照準: 長押しの指のまま視点移動・ロックオンなしでは撃たない ---
  if (want('16')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 41 }); window.__step(20);
      enemyAttackEnabled = false;
      autoFire = true;
      mech.hp = 1e6; mech.maxHp = 1e6;
      const hold = (n) => { for (let i = 0; i < n; i++) { queueMechCommand(mech, { type: 'RETRO', initial: i === 0 }); window.__step(1); } };
      const out = {};
      // 敵のいない方を向き、自動のロックオンは止めておく
      clearLockPreservingView(null, false);
      lockSystem.manualUnlockCooldown = 999;
      mech.yaw += Math.PI; mech.pitch = 0.05; mech.vel.set(0, 0, 0);
      // 指でロングタップしている状態（マニュアル射撃は指が触れているあいだだけ）
      input.active = true; input.mode = 'LONG_TAP'; input.longTapFired = true; input.startX = input.lastX = 100; input.startY = input.lastY = 400;
      for (const st of [lockSystem.left, lockSystem.right]) { st.reloadTimer = 0; st.pendingReload = false; st.recoilTimer = 0; st.burstRemaining = 0; }
      // ロックオンなしでも、照準合わせを待たずにレティクル方向へ撃つ（固定してから数ステップで撃つ）
      // 撃った弾は撃った時点で記録する（地面に当たるとすぐ消えるので）
      const fired = [];
      const origSpawn = spawnProjectile;
      spawnProjectile = function (startPos, dir, speed, ...rest) {
        if (rest[2]) fired.push({ pos: startPos.clone(), vel: dir.clone().multiplyScalar(speed), aim: null });
        return origSpawn.call(this, startPos, dir, speed, ...rest);
      };
      let anchoredStep = -1, firstShotStep = -1;
      for (let i = 0; i < 60; i++) {
        hold(1);
        if (anchoredStep < 0 && mech.stableBurst.phase === 'ANCHORED') anchoredStep = i;
        if (firstShotStep < 0 && fired.length > 0) firstShotStep = i;
      }
      spawnProjectile = origSpawn;
      out.phase = mech.stableBurst.phase;
      out.anchoredStep = anchoredStep;
      out.shotDelaySteps = firstShotStep - anchoredStep;
      const fwd = new THREE.Vector3(-Math.sin(mech.yaw), 0, -Math.cos(mech.yaw));
      out.freeFire = { fired: fired.length, locked: Boolean(lockSystem.lockedTarget), tag: reticleTag.textContent, line: leftPredLine.visible || rightPredLine.visible };
      // 長押しの指のまま動かすと視点が回り、安定射撃モードは続く
      const yaw0 = mech.yaw;
      input.active = true; input.mode = 'LONG_TAP'; input.startX = 100; input.startY = 400; input.lastX = 100; input.lastY = 400;
      for (let i = 0; i < 20; i++) {
        handleStableBurstSwipe(6, 0);
        input.lastX += 6;
        updateLocalInput(performance.now());
        window.__step(1);
      }
      out.swipe = { dYaw: +(mech.yaw - yaw0).toFixed(3), phase: mech.stableBurst.phase, drift: input.lastX - input.startX };
      // ロックオン中: わずかな指の動きでは外れず、大きく動かすと外れる（外れても安定射撃モードは続く）
      lockSystem.manualUnlockCooldown = 0;
      const tgt = enemies.find((e) => e.alive);
      mech.yaw = mech.stableBurst.baseYaw = Math.atan2(mech.pos.x - tgt.pos.x, mech.pos.z - tgt.pos.z);      // 上半身を向けられる範囲（正面から45度）に入れる
      resetLockState(tgt);
      handleStableBurstSwipe(4, 0); updateLocalInput(performance.now()); window.__step(1);
      out.lockAfterSmall = lockSystem.lockedTarget === tgt;
      for (let i = 0; i < 4; i++) { handleStableBurstSwipe(6, 0); updateLocalInput(performance.now()); window.__step(1); }
      out.lockAfterBig = Boolean(lockSystem.lockedTarget);
      out.phaseAfterUnlock = mech.stableBurst.phase;
      input.active = false; input.mode = 'IDLE';
      return out;
    });
    check('安定射撃の照準: ロックオンしていなければ撃たない（マニュアル射撃は削除）。射線も MANUAL の表示も出さない',
      r.phase === 'ANCHORED' && r.anchoredStep >= 0 && r.freeFire.fired === 0 && !r.freeFire.locked && !r.freeFire.line && !/MANUAL/.test(r.freeFire.tag), r);
    check('安定射撃の照準: 長押しの指のまま視点が回り、モードは続く', Math.abs(r.swipe.dYaw) > 0.05 && r.swipe.phase === 'ANCHORED' && r.swipe.drift > 50, r.swipe);
    check('安定射撃の照準: ロックオン中は少しの指の動きでは外れず、大きく動かすと外れる', r.lockAfterSmall && !r.lockAfterBig && r.phaseAfterUnlock === 'ANCHORED', r);
    check('安定射撃の照準: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 17. 弾の重力（ロック可能距離までは緩和）・安定射撃モードでも最大射程より遠い目標は撃たない・範囲ダメージの予兆円 ---
  if (want('17')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 41 }); window.__step(20);
      enemyAttackEnabled = false;
      autoFire = true;
      mech.hp = 1e6; mech.maxHp = 1e6;
      const out = {};
      // (1) 重力: 発射地点から lockRange までは緩和、その先は本来の重力
      const start = new THREE.Vector3(mech.pos.x, 60, mech.pos.z);
      spawnProjectile(start, new THREE.Vector3(0, 0, -1), 100, 1, WEAPONS.AR.color, true, null, 0, 50);
      const p = projectiles[projectiles.length - 1];
      const samples = [];
      for (let i = 0; i < 90 && projectiles.includes(p); i++) { window.__step(1); samples.push([p.pos.distanceTo(p.origin), p.vel.y]); }
      const near = samples.filter((s) => s[0] > 10 && s[0] < 45);
      const far = samples.filter((s) => s[0] > 60);
      const slope = (arr) => (arr[arr.length - 1][1] - arr[0][1]) / ((arr[arr.length - 1][0] - arr[0][0]) / 100);   // vy の変化 /秒（速さ 100m/秒）
      out.gNear = +(-slope(near)).toFixed(2);
      out.gFar = +(-slope(far)).toFixed(2);
      // (2) 狙いの補正: ロック可能距離の中なら狙った高さに届き、外だと落ちる
      // 闘技場の端から端へ（壁より高い所を）飛ばす
      const D = Math.min(140, 2 * ARENA_HALF - 20);
      out.flyDist = D;
      const fly = (lockRange) => {
        const s0 = new THREE.Vector3(0, 40, ARENA_HALF - 8);
        const aim = new THREE.Vector3(0, 40, ARENA_HALF - 8 - D);
        const a2 = compensateBulletDrop(s0, aim.clone(), 108);
        spawnProjectile(s0, a2.sub(s0).normalize(), 108, 1, WEAPONS.AR.color, true, null, 0, lockRange);
        const q = projectiles[projectiles.length - 1];
        let y = null;
        for (let i = 0; i < 120 && projectiles.includes(q); i++) { window.__step(1); if (q.origin.z - q.pos.z >= D) { y = q.pos.y; break; } }
        return y === null ? null : +(y - 40).toFixed(2);
      };
      out.errInRange = fly(D + 20);
      out.errBeyond = fly(D * 0.4);
      // (3) 安定射撃モード: 最大射程より遠いロックオン目標にも撃つ
      const gunArm = ['LEFT', 'RIGHT'].find((k) => mech.equippedArms[k] === 'AR') || 'RIGHT';
      const tgt = enemies.find((e) => e.alive);
      // 射線の通る場所に目標を置く（周りを探す）
      const placeAt = (ang, d) => {
        const fx = mech.pos.x - Math.sin(ang) * d, fz = mech.pos.z - Math.cos(ang) * d;
        tgt.homeX = fx; tgt.homeZ = fz; tgt.patrolR = 0; tgt.pos.set(fx, getFootprintGroundHeightAt(fx, fz, 0.95) + 0.03, fz); tgt.vel.set(0, 0, 0);
      };
      let placed = false;
      for (let k = 0; k < 24 && !placed; k++) {
        for (const d of [18, 26, 34]) {
          placeAt(mech.yaw + k * Math.PI / 12, d);
          const sp = computeShotPath(gunArm, WEAPONS[mech.equippedArms[gunArm]], tgt, mech);
          if (sp && sp.clear) { placed = true; break; }
        }
      }
      out.targetPlaced = placed;
      let shots = 0;
      const origFire = fireArmShot;
      fireArmShot = function (...a) { shots++; return origFire.apply(this, a); };
      const arm = () => ({ aimRemaining: 0, reloadTimer: 0, pendingReload: false, recoilTimer: 0, burstRemaining: 0, acquireTimer: 10, lockProgress: 1 });
      const farDist = WEAPONS[mech.equippedArms[gunArm]].maxRange + 60;
      const a1 = arm(); const st1 = updateArmWeapon(gunArm, a1, tgt, farDist, 0.016, mech);
      out.beyondNormal = { shots, outOfRange: st1.outOfRange };
      const hold = (n) => { for (let i = 0; i < n; i++) { queueMechCommand(mech, { type: 'RETRO', initial: i === 0 }); window.__step(1); } };
      mech.vel.set(0, 0, 0); hold(40);
      shots = 0;
      const a2 = arm(); const st2 = updateArmWeapon(gunArm, a2, tgt, farDist, 0.016, mech);
      out.beyondStable = { phase: mech.stableBurst.phase, shots, outOfRange: st2.outOfRange };
      fireArmShot = origFire;
      // (4) 予兆円: 範囲ダメージの武器（ATR・GR）だけ、ロックオンした目標の予想着弾地点に爆発半径の円
      lockSystem.manualUnlockCooldown = 999;
      input.active = true; input.mode = 'LONG_TAP'; input.longTapFired = true; input.startX = input.lastX = 100; input.startY = input.lastY = 400;
      tgt.pos.set(mech.pos.x - Math.sin(mech.yaw) * 30, 0, mech.pos.z - Math.cos(mech.yaw) * 30); tgt.pos.y = getGroundHeightAt(tgt.pos.x, tgt.pos.z); tgt.homeX = tgt.pos.x; tgt.homeZ = tgt.pos.z; tgt.patrolR = 0; tgt.vel.set(0, 0, 0);
      resetLockState(tgt);
      const atrArm = ARM_WEAPON_POOLS.LEFT.includes('ATR') ? 'LEFT' : 'RIGHT';
      const otherArm = atrArm === 'LEFT' ? 'RIGHT' : 'LEFT';
      queueMechCommand(mech, { type: 'EQUIP', arm: atrArm, weapon: 'ATR' });
      if (ARM_WEAPON_POOLS[otherArm].includes('AR')) queueMechCommand(mech, { type: 'EQUIP', arm: otherArm, weapon: 'AR' });
      hold(6);
      const mk = stableImpactPreview[atrArm];
      out.atrPreview = mk ? { vis: mk.group.visible, miss: +mk.group.position.clone().setY(0).distanceTo((computeShotPath(atrArm, WEAPONS.ATR, tgt, mech) || { end: tgt.pos }).end.clone().setY(0)).toFixed(2), scale: +mk.group.scale.x.toFixed(3) } : null;
      const om = stableImpactPreview[otherArm];
      out.otherPreviewVisible = Boolean(om && om.group.visible);
      // GR: 放物線の終点 = 目標の足元
      const grArm = ARM_WEAPON_POOLS.LEFT.includes('GR') ? 'LEFT' : 'RIGHT';
      queueMechCommand(mech, { type: 'EQUIP', arm: grArm, weapon: 'GR' });
      hold(3);
      const gm = stableImpactPreview[grArm];
      out.grPreview = gm ? { vis: gm.group.visible, miss: +gm.group.position.clone().setY(0).distanceTo(tgt.pos.clone().setY(0)).toFixed(2) } : null;
      // 安定射撃モードを抜けると消える
      input.active = false; input.mode = 'IDLE'; clearLockPreservingView(null, false);
      queueMechCommand(mech, { type: 'TAP' }); window.__step(2);
      out.afterExit = [stableImpactPreview.LEFT, stableImpactPreview.RIGHT].filter(Boolean).some((m) => m.group.visible);
      return out;
    });
    check('弾の重力: ロック可能距離までは緩和（約 1/10）、その先は本来の重力', Math.abs(r.gNear - 0.98) < 0.2 && Math.abs(r.gFar - 9.8) < 1.0, r);
    check('弾の重力: ロック可能距離の中なら狙った高さに届き、外だと落ちる', r.errInRange !== null && Math.abs(r.errInRange) < 0.25 && r.errBeyond !== null && r.errBeyond < -2, r);
    check('安定射撃: 最大射程より遠いロックオン目標は撃たない（通常も安定射撃モードも。射程外の表示は出す）',
      r.targetPlaced && r.beyondNormal.shots === 0 && r.beyondStable.phase === 'ANCHORED' && r.beyondStable.shots === 0 && r.beyondStable.outOfRange, r);
    check('安定射撃: ATR の予想着弾地点（射線の終点）に爆発半径の予兆円（範囲ダメージのない武器には出さない）',
      r.atrPreview && r.atrPreview.vis && r.atrPreview.miss < 3 && Math.abs(r.atrPreview.scale - 7.0 / 8.15) < 0.01 && !r.otherPreviewVisible, r);
    check('安定射撃: 榴弾の予兆円は目標の足元、モードを抜けると消える', r.grPreview && r.grPreview.vis && r.grPreview.miss < 3 && !r.afterExit, r);
    check('弾の重力・予兆円: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 18. 安定射撃モード: ズームしない・ロックオンなしでは射線を出さない／ジャンプの着地で JUMP が残らない ---
  if (want('18')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 41 }); window.__step(20);
      enemyAttackEnabled = false;
      autoFire = true;
      mech.hp = 1e6; mech.maxHp = 1e6;
      const out = {};
      // ジャンプして着地すると JUMP が終わり、そのまま長押しで安定射撃モードに入れる
      queueMechCommand(mech, { type: 'FLICK', dx: 0, dy: -260 }); window.__step(1);
      out.jumped = mech.state;
      for (let i = 0; i < 240 && !mech.isGrounded; i++) window.__step(1);
      window.__step(30);
      out.afterLanding = mech.state;
      // ここからは元の位置でやり直す（着地した場所が建物のそばだと射線が建物で止まるため）
      startMode('TEST', { seed: 41 }); window.__step(20);
      enemyAttackEnabled = false; autoFire = true; mech.hp = 1e6; mech.maxHp = 1e6;
      const finger = (on) => { input.active = on; input.mode = on ? 'LONG_TAP' : 'IDLE'; input.longTapFired = on; input.startX = input.lastX = 100; input.startY = input.lastY = 400; };
      clearLockPreservingView(null, false); lockSystem.manualUnlockCooldown = 999;
      mech.yaw += Math.PI; mech.pitch = 0.05;
      const fov0 = camera.fov, dist0 = camera.position.distanceTo(mech.pos);
      finger(true);
      for (let i = 0; i < 60; i++) window.__step(1);   // 長押しは updateLocalInput が毎フレーム積む
      out.phase = mech.stableBurst.phase;
      out.zoom = { fovRatio: +(camera.fov / fov0).toFixed(2), distRatio: +(camera.position.distanceTo(mech.pos) / dist0).toFixed(2) };
      // 射線: 榴弾は放物線、直射は重力で少し落ちる道筋
      const grArm = 'LEFT';
      queueMechCommand(mech, { type: 'EQUIP', arm: grArm, weapon: 'GR' }); window.__step(2);
      const pts = leftPredLine.geometry.attributes.position;
      const ys = []; for (let i = 0; i < pts.count; i++) ys.push(pts.getY(i));
      const endY = Math.max(ys[0], ys[ys.length - 1]);
      out.grLine = { n: pts.count, apexAbove: +(Math.max(...ys) - endY).toFixed(1), visible: leftPredLine.visible };
      const rp = rightPredLine.geometry.attributes.position;
      out.directLine = { n: rp.count, visible: rightPredLine.visible };
      // 指を離す: モードは続くが、マニュアル射撃は止まり、ズームも戻る
      let shots = 0;
      const origSpawn = spawnProjectile;
      spawnProjectile = function (...a) { if (a[5]) shots++; return origSpawn.apply(this, a); };
      for (const st of [lockSystem.left, lockSystem.right]) { st.reloadTimer = 0; st.pendingReload = false; st.recoilTimer = 0; st.burstRemaining = 0; }
      finger(false);
      for (let i = 0; i < 60; i++) window.__step(1);
      out.released = { phase: mech.stableBurst.phase, shots, tag: reticleTag.textContent, lineVisible: rightPredLine.visible };
      // 指を離していても、ロックオン中の射撃は従来どおり
      const tgt = enemies.find((e) => e.alive);
      // 射線の通る場所に目標を置く
      for (let k = 0, placed = false; k < 24 && !placed; k++) {
        for (const d of [18, 26, 34]) {
          const ang = mech.yaw + k * Math.PI / 12;
          const fx = mech.pos.x - Math.sin(ang) * d, fz = mech.pos.z - Math.cos(ang) * d;
          tgt.homeX = fx; tgt.homeZ = fz; tgt.patrolR = 0; tgt.pos.set(fx, getFootprintGroundHeightAt(fx, fz, 0.95) + 0.03, fz); tgt.vel.set(0, 0, 0);
          const sp = computeShotPath('RIGHT', WEAPONS[mech.equippedArms.RIGHT], tgt, mech);
          if (sp && sp.clear) { placed = true; break; }
        }
      }
      lockSystem.manualUnlockCooldown = 0;
      resetLockState(tgt);
      const st = WEAPONS[mech.equippedArms.RIGHT];
      const armRes = updateArmWeapon('RIGHT', { aimRemaining: 0, reloadTimer: 0, pendingReload: false, recoilTimer: 0, burstRemaining: 0, acquireTimer: 10, lockProgress: 1 }, tgt, st.minRange + 5, 0.016, mech);
      spawnProjectile = origSpawn;
      out.lockedFireWithoutFinger = { firing: armRes.firing };
      return out;
    });
    check('ジャンプの着地で JUMP が残らない', r.jumped === 'JUMP' && r.afterLanding === 'IDLE', r);
    check('安定射撃: 指を触れていてもズームしない（警戒射撃の範囲を見せる）', r.phase === 'ANCHORED' && r.zoom.fovRatio > 0.95 && r.zoom.distRatio > 0.95, r.zoom);
    check('安定射撃: ロックオンしていなければ指を触れていても射線は出さない（マニュアル射撃は削除）', !r.grLine.visible && !r.directLine.visible, r);
    check('安定射撃: 指を離すとモードは続くがマニュアル射撃は止まる',
      r.released.phase === 'ANCHORED' && r.released.shots === 0 && !/MANUAL/.test(r.released.tag) && !r.released.lineVisible, r.released);
    check('安定射撃: 指を離していてもロックオン中は撃つ', r.lockedFireWithoutFinger.firing, r);
    check('安定射撃の追加: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 19. 中身の伏せられた外部エラー（iPhone の Safari で共有メニューを開いたときなど）は画面に出さない ---
  if (want('19')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const trig = document.getElementById('forceErrTrigger');
      const panel = document.getElementById('forceErrPanel');
      const overlay = document.getElementById('runtimeErrorOverlay');
      const state = () => ({
        trigVisible: trig.classList.contains('visible'), trigText: trig.textContent,
        panelOpen: panel.classList.contains('open'), overlayOpen: Boolean(overlay && overlay.classList.contains('open')),
        log: document.getElementById('forceErrPre').textContent
      });
      panel.classList.remove('open'); trig.classList.remove('visible', 'has-error');
      if (overlay) overlay.classList.remove('open');
      const before = state();
      // Safari が共有メニューで出すのと同じ形: メッセージだけ、ファイル名・行番号・エラー本体なし
      window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.', filename: '', lineno: 0, colno: 0 }));
      const opaque = state();
      // ゲーム自身のエラー（ファイル名つき）は従来どおり画面に出す
      window.dispatchEvent(new ErrorEvent('error', { message: 'test failure', filename: location.href, lineno: 12, colno: 3, error: new Error('test failure') }));
      const real = state();
      panel.classList.remove('open'); if (overlay) overlay.classList.remove('open');
      return { before, opaque, real };
    });
    check('外部エラー: 伏せられた "Script error." は記録だけでパネルもオーバーレイも開かない',
      !r.opaque.trigVisible && !r.opaque.panelOpen && !r.opaque.overlayOpen && /external/.test(r.opaque.log) && r.opaque.trigText === r.before.trigText, r.opaque);
    check('外部エラー: ゲーム自身のエラーは従来どおり表示される', r.real.trigVisible && r.real.panelOpen && /test failure/.test(r.real.log), r.real);
    check('外部エラー: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 20. 射線判定は実際の弾の飛び方で行う（榴弾は天井に当たると撃てず、障害物を越えて撃てる）／榴弾は途中で建物に当たると爆発 ---
  if (want('20')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 41 }); window.__step(20);
      enemyAttackEnabled = false; autoFire = true;
      mech.hp = 1e6; mech.maxHp = 1e6;
      clearLockPreservingView(null, false); lockSystem.manualUnlockCooldown = 999;
      queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'GR' });
      queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'AR' });
      window.__step(2);
      // 目標を自機の正面 60m に置く（間にはテスト用の障害物を置く）
      const fwd = new THREE.Vector3(-Math.sin(mech.yaw), 0, -Math.cos(mech.yaw));
      const tgt = enemies.find((e) => e.alive);
      const tp = mech.pos.clone().addScaledVector(fwd, 60);
      tgt.homeX = tp.x; tgt.homeZ = tp.z; tgt.patrolR = 0; tgt.pos.set(tp.x, getGroundHeightAt(tp.x, tp.z) + 0.03, tp.z); tgt.vel.set(0, 0, 0);
      const mid = mech.pos.clone().addScaledVector(fwd, 30);
      const addObs = (baseY, topY) => { const o = { x: mid.x, z: mid.z, w: 14, h: topY - baseY, d: 6, baseY, topY, halfW: 7, halfD: 3, isWaistHigh: false }; obstacles.push(o); return o; };
      const removeObs = (o) => { obstacles.splice(obstacles.indexOf(o), 1); };
      // 闘技場の障害物はいったん外し、テスト用の障害物だけで確かめる（自機の正面に腰高の遮蔽物があるため）
      const savedObstacles = obstacles.splice(0);
      const gr = WEAPONS.GR, ar = WEAPONS.AR;
      const out = {};
      const pathInfo = () => {
        shotPathCache.clear();   // 同じステップの中で障害物を置き換えるので、計算結果の使い回しを捨てる
        const g = computeShotPath('LEFT', gr, tgt, mech);
        const a = computeShotPath('RIGHT', ar, tgt, mech);
        const ys = g.points.map((p) => p.y);
        return { grClear: g.clear, arClear: a.clear, grApex: +Math.max(...ys).toFixed(1), grPts: g.points.length };
      };
      out.open = pathInfo();
      // 壁（高さ 6m）: まっすぐの弾は塞がれ、榴弾は放物線で越えて届く
      const wall = addObs(0, 6);
      const m0 = getArmMuzzleWorldPos('RIGHT'), c0 = getEnemyCoreCenter(tgt);
      out.wall = { ...pathInfo(), straightBlocked: segmentFirstTerrainHitT(m0.x, m0.y, m0.z, c0.x, c0.y, c0.z) !== null };
      // 発射: 榴弾は撃つ（射線が通る）
      let grenades = 0;
      const origSpawnG = spawnPlayerGrenade;
      spawnPlayerGrenade = function (...a) { grenades++; return origSpawnG.apply(this, a); };
      const armState = () => ({ aimRemaining: 0, reloadTimer: 0, pendingReload: false, recoilTimer: 0, burstRemaining: 0, acquireTimer: 10, lockProgress: 1 });
      updateArmWeapon('LEFT', armState(), tgt, 60, 0.016, mech);
      out.wall.grFired = grenades;
      removeObs(wall);
      shotPathCache.clear();
      // 天井（高さ 14.5〜17m の板）: 放物線が当たるので榴弾は撃てない。まっすぐの弾は下を通る
      const ceiling = addObs(16.5, 17.0);
      out.ceiling = pathInfo();
      shotPathCache.clear();
      grenades = 0;
      updateArmWeapon('LEFT', armState(), tgt, 60, 0.016, mech);
      out.ceiling.grFired = grenades;
      spawnPlayerGrenade = origSpawnG;
      // 射線の表示: ロックオン中も弾道どおり（榴弾は放物線）。塞がれた射線は薄く描く
      lockSystem.manualUnlockCooldown = 0;
      resetLockState(tgt);
      window.__step(1);
      out.lockedLine = { leftPts: leftPredLine.geometry.attributes.position.count, leftOpacity: leftPredMat.opacity, rightPts: rightPredLine.geometry.attributes.position.count, rightOpacity: rightPredMat.opacity };
      // 実際に撃った榴弾は、天井に当たったところで爆発する
      clearLockPreservingView(null, false); lockSystem.manualUnlockCooldown = 999;
      const n0 = activeGrenades.length;
      spawnPlayerGrenade(gr, tgt);
      const g = activeGrenades[activeGrenades.length - 1];
      for (let i = 0; i < 300 && activeGrenades.includes(g); i++) window.__step(1);
      out.flight = { spawned: activeGrenades.length >= 0 && Boolean(g), hitObstacle: Boolean(g && g.hitObstacle), y: g ? +g.impactPos.y.toFixed(1) : null, distToTarget: g ? +Math.hypot(g.impactPos.x - tgt.pos.x, g.impactPos.z - tgt.pos.z).toFixed(1) : null };
      removeObs(ceiling);
      obstacles.push(...savedObstacles);
      return out;
    });
    check('射線判定: 障害物がなければ直射も榴弾も通る（榴弾の射線は放物線）', r.open.grClear && r.open.arClear && r.open.grApex > 12 && r.open.grPts > 10, r.open);
    check('射線判定: 壁に塞がれると直射は撃てないが、榴弾は放物線で越えて撃てる', r.wall.straightBlocked && !r.wall.arClear && r.wall.grClear && r.wall.grFired === 1, r.wall);
    check('射線判定: 放物線が天井に当たる榴弾は撃てない（直射は下を通る）', !r.ceiling.grClear && r.ceiling.arClear && r.ceiling.grFired === 0, r.ceiling);
    check('射線: ロックオン中も弾道どおりに描き、塞がれた射線は薄くする', r.lockedLine.leftPts > 10 && r.lockedLine.leftOpacity < 0.5 && r.lockedLine.rightPts > 2 && r.lockedLine.rightOpacity > 0.5, r.lockedLine);
    check('榴弾: 飛んでいる途中で天井に当たると、そこで爆発する', r.flight.hitObstacle && r.flight.y > 14 && r.flight.distToTarget > 10, r.flight);
    check('射線判定: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 21. カバー状態（腰高の遮蔽物に接触中は遮蔽物越しに撃てる・それ以外の射撃と踏ん張りはふだんと同じ・低い姿勢で射撃の瞬間だけ戻る）／安定射撃中は下半身を固定 ---
  if (want('21')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 41 }); window.__step(20);
      enemyAttackEnabled = false; autoFire = false;
      mech.hp = 1e6; mech.maxHp = 1e6;
      clearLockPreservingView(null, false); lockSystem.manualUnlockCooldown = 999;
      queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'AR' }); window.__step(2);
      const out = {};
      // 腰高の遮蔽物を一つ選び、その手前（+z 側）に接して立つ
      const cov = obstacles.filter((o) => o.isWaistHigh).sort((a, b) => Math.hypot(a.x - mech.pos.x, a.z - mech.pos.z) - Math.hypot(b.x - mech.pos.x, b.z - mech.pos.z))[0];
      out.coverObs = cov ? { x: cov.x, z: cov.z, hd: cov.halfD, top: cov.topY } : null;
      const standAt = (gap) => { mech.pos.set(cov.x, getGroundHeightAt(cov.x, cov.z + cov.halfD + MECH_RADIUS + gap), cov.z + cov.halfD + MECH_RADIUS + gap); mech.vel.set(0, 0, 0); mech.yaw = 0; mech.legYaw = null; };
      standAt(0.05);
      window.__step(30);
      out.inCover = { active: isCoverActive(mech), obsMatch: mech.cover.obs === cov, badge: stateBadge.textContent, pose: +mech.coverPose.toFixed(2), pelvisY: +playerRig.pelvisGroup.position.y.toFixed(2) };
      // 遮蔽物の輪郭の強調と SHOOT FROM COVER（コネクターの先の文字が画面に収まる）
      const coverHud = () => {
        const texts = [], oF = ctx2d.fillText; ctx2d.fillText = function (t, x, y) { if (t === 'SHOOT FROM COVER') { const wd = ctx2d.measureText(t).width; texts.push(ctx2d.textAlign === 'right' ? [x - wd, x, y] : [x, x + wd, y]); } return oF.apply(this, arguments); };
        drawOverlay2D(); ctx2d.fillText = oF; return texts;
      };
      { const vp = getViewportSize(), t = coverHud(), poly = getObstacleScreenOutline(cov, vp.w, vp.h);
        out.coverHud = { n: t.length, fits: t.length === 1 && t[0][0] >= 0 && t[0][1] <= vp.w && t[0][2] > 0 && t[0][2] < vp.h, outline: poly ? poly.length : 0, finite: !!poly && poly.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y)) }; }
      // カバー中も踵のアンカーを打ち込み、下半身を固定して上半身だけで照準する
      out.coverAnchor = { anchor: +mech.stableAnchor.toFixed(2), visible: playerRig.leftLeg.anchor.visible };
      const cBase = mech.cover.baseYaw;
      for (let i = 0; i < 15; i++) { queueMechCommand(mech, { type: 'AIM', dYaw: 0.04, dPitch: 0, reset: false }); window.__step(1); }
      window.__step(15);
      out.coverLegLock = { turned: +(mech.yaw - cBase).toFixed(2), rootYaw: +(playerRig.root.rotation.y - cBase - HALF_STANCE_YAW).toFixed(3), torsoYaw: +(playerRig.torsoPivot.rotation.y + HALF_STANCE_YAW).toFixed(2), stillCover: isCoverActive(mech) };
      // 照準時間・集弾は不利、踏ん張りは無い。サブターゲットは撃てる
      out.rules = { aim: getStableBurstAimSpeedMul(mech), spread: getStableBurstSpreadMul(mech), alert: canAlertFire(mech) && alertFire.active, drag: getMechDragRate(mech) < MECH_PARAMS.STABLE_BURST_GROUND_DRAG };
      // 実際に照準が合うまでの時間（カバー外・カバー中）
      { const t0 = enemies.find((e) => e.alive), run = () => { const st = { aimRemaining: null, reloadTimer: 0, pendingReload: false, recoilTimer: 0, burstRemaining: 0, acquireTimer: 0, lockProgress: 0 }; let n = 0; do { updateArmWeapon('RIGHT', st, t0, 1e6, 1 / 120, mech); n++; } while (st.aimRemaining > 0 && n < 5000); return n; };
        mech.cover.active = false; const a = run(); mech.cover.active = true; out.rules.time = [a, run()]; }
      mech.vel.set(0, 0, 0); applyImpactImpulseToPlayer(8, new THREE.Vector3(1, 0, 0)); out.rules.knock = +mech.vel.x.toFixed(2); mech.vel.set(0, 0, 0);
      // 小さな爆風でも浮く
      applyBlastLift(playerAsTarget, 10); out.rules.lifted = !mech.isGrounded; standAt(0.05); mech.isGrounded = true; window.__step(20); out.rules.back = isCoverActive(mech);
      // 遮蔽物の向こうの敵: カバー中は遮蔽物越しに射線が通る
      const tgt = enemies.find((e) => e.alive);
      const tz = cov.z - 22;
      tgt.homeX = cov.x; tgt.homeZ = tz; tgt.patrolR = 0; tgt.pos.set(cov.x, getGroundHeightAt(cov.x, tz) + 0.03, tz); tgt.vel.set(0, 0, 0);
      shotPathCache.clear();
      const pIn = computeShotPath('RIGHT', WEAPONS.AR, tgt, mech);
      out.shotInCover = { clear: pIn.clear, kind: pIn.endKind };
      // 実際の弾も遮蔽物を通り抜ける。撃った瞬間は通常の姿勢に戻る
      fireArmShot('RIGHT', WEAPONS.AR, tgt, mech);
      const proj = projectiles.filter((p) => p.isPlayer).slice(-1)[0];
      out.projIgnore = Boolean(proj && proj.ignoreObs === cov);
      window.__step(3);
      out.pop = { timer: +mech.coverPopTimer.toFixed(2), pose: +mech.coverPose.toFixed(2) };
      let passed = false;
      for (let i = 0; i < 30 && projectiles.includes(proj); i++) { window.__step(1); if (proj.pos.z < cov.z - cov.halfD - 1) passed = true; }
      out.projPassed = passed || (proj && proj.pos.z < cov.z - cov.halfD - 1);
      window.__step(60);
      out.poseBack = +mech.coverPose.toFixed(2);
      // ATR の大きな反動でも機体は動かない
      mech.vel.set(0, 0, 0);
      fireArmShot('RIGHT', WEAPONS.ATR, tgt, mech);
      out.atrRecoil = +Math.hypot(mech.vel.x, mech.vel.z).toFixed(2);
      window.__step(30);
      // 強い衝撃（榴弾クラス）では押し出され、遮蔽物から離れてカバーが解ける
      mech.vel.set(0, 0, 0);
      applyImpactImpulseToPlayer(MECH_PARAMS.BRACED_IMPACT_THRESHOLD + 10, new THREE.Vector3(0, 0, 1));
      out.strongPush = { vz: +mech.vel.z.toFixed(1) };
      window.__step(40);
      out.strongPush.coverAfter = isCoverActive(mech);
      // 遮蔽物から離れるとカバーが解け、遮蔽物が射線を塞ぐ
      standAt(3.0);
      window.__step(40);
      shotPathCache.clear();
      const pOut = computeShotPath('RIGHT', WEAPONS.AR, tgt, mech);
      out.coverHudAway = coverHud().length;
      out.away = { active: isCoverActive(mech), clear: pOut.clear, kind: pOut.endKind, badge: stateBadge.textContent, anchor: +mech.stableAnchor.toFixed(2) };
      // タップ（動き出す操作）でカバーから出る
      standAt(0.05); window.__step(10);
      const before = isCoverActive(mech);
      queueMechCommand(mech, { type: 'TAP' }); window.__step(1);
      out.tap = { before, after: isCoverActive(mech) };
      // 安定射撃モード中は下半身の向きを固定し、上半身だけで照準する
      startMode('TEST', { seed: 41 }); window.__step(20); enemyAttackEnabled = false;
      clearLockPreservingView(null, false); lockSystem.manualUnlockCooldown = 999;
      mech.vel.set(0, 0, 0);
      for (let i = 0; i < 40; i++) { queueMechCommand(mech, { type: 'RETRO' }); window.__step(1); }
      const base = mech.stableBurst.baseYaw;
      for (let i = 0; i < 30; i++) { queueMechCommand(mech, { type: 'AIM', dYaw: 0.04, dPitch: 0, reset: false }); window.__step(1); }
      window.__step(20);
      out.legLock = { phase: mech.stableBurst.phase, turned: +(mech.yaw - base).toFixed(2), rootYaw: +(playerRig.root.rotation.y - base).toFixed(3), torsoYaw: +playerRig.torsoPivot.rotation.y.toFixed(2) };
      queueMechCommand(mech, { type: 'TAP' }); window.__step(40);
      out.legFollow = +Math.abs(wrapAngle(playerRig.root.rotation.y - mech.yaw - HALF_STANCE_YAW * mech.messiahStance.half)).toFixed(3);   // 半身（00214。前後の速さで弱まる）の分を引く
      return out;
    });
    check('カバー: 腰高の遮蔽物に接触するとカバー状態になり、姿勢が低くなる', r.coverObs && r.inCover.active && r.inCover.obsMatch && r.inCover.badge === 'COVER' && r.inCover.pose > 0.95 && r.inCover.pelvisY < 0.7, r.inCover);
    check('カバー: 遮蔽物の輪郭を強調し SHOOT FROM COVER を画面内に出す。カバーが解けると消える', r.coverHud.n === 1 && r.coverHud.fits && r.coverHud.outline >= 4 && r.coverHud.finite && r.coverHudAway === 0, { on: r.coverHud, away: r.coverHudAway });
    check('カバー: 踵のアンカーを打ち込む', r.coverAnchor.anchor === 1 && r.coverAnchor.visible, r.coverAnchor);
    check('カバー: 下半身は固定され、上半身だけで照準する', r.coverLegLock.stillCover && Math.abs(r.coverLegLock.turned) > 0.4 && Math.abs(r.coverLegLock.rootYaw) < 1e-3 && Math.abs(r.coverLegLock.torsoYaw - r.coverLegLock.turned) < 0.02, r.coverLegLock);
    check('カバー: 照準時間は1.5倍、ばらつきは1.1倍。踏ん張りは無く、弱い衝撃でも押され、爆風で浮く。サブターゲットは撃てる', Math.abs(r.rules.aim * 1.5 - 1) < 1e-9 && r.rules.spread === 1.1 && Math.abs(r.rules.time[1] / r.rules.time[0] - 1.5) < 0.06 && r.rules.alert && r.rules.drag && r.rules.knock > 7 && r.rules.lifted && r.rules.back, r.rules);
    check('カバー: 自分の反動では動かず、強い衝撃では押し出されてカバーが解ける', r.atrRecoil === 0 && r.strongPush.vz > 20 && !r.strongPush.coverAfter, r);
    check('カバー: 遮蔽物越しに射線が通り、実際の弾も通り抜ける', r.shotInCover.clear && r.projIgnore && r.projPassed, r);
    check('カバー: 射撃の瞬間だけ通常の姿勢に戻り、そのあと低い姿勢に戻る', r.pop.timer > 0 && r.pop.pose < 0.5 && r.poseBack > 0.95, r);
    check('カバー: 離れると解け、アンカーを引き込み、遮蔽物が射線を塞ぐ', !r.away.active && !r.away.clear && r.away.badge !== 'COVER' && r.away.anchor === 0, r.away);
    check('カバー: タップで出る', r.tap.before && !r.tap.after, r.tap);
    check('安定射撃: 下半身の向きは固定され、上半身だけで照準する。45度で止まる', r.legLock.phase === 'ANCHORED' && Math.abs(r.legLock.turned - Math.PI / 4) < 0.01 && Math.abs(r.legLock.rootYaw) < 1e-3 && Math.abs(r.legLock.torsoYaw - r.legLock.turned) < 0.02, r.legLock);
    check('安定射撃: 解除すると下半身が向きに追いつく', r.legFollow < 0.05, r);
    check('カバー: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 19b. 起動に時間がかかっても（three.js の読込が 1.8 秒を超えても）、起動の見張りのログは画面に出さない ---
  if (want('19b')) {
    if (!THREE_SRC) { console.log('  (19b は THREE_JS が必要なので飛ばす)'); }
    else {
      const { page, errors, ctx } = await openPage(browser, { threeDelayMs: 2600 });
      const r = await page.evaluate(() => ({
        panelOpen: document.getElementById('forceErrPanel').classList.contains('open'),
        trigShown: getComputedStyle(document.getElementById('forceErrTrigger')).display !== 'none',
        logged: document.getElementById('forceErrPre').textContent.includes('BOOT_WATCHDOG')
      }));
      check('起動の見張り: 読込が遅くてもログ画面を開かず、ERR LOG 表示も出さない（記録だけ）', !r.panelOpen && !r.trigShown && r.logged, r);
      check('起動の見張り: ページ例外なし', errors.length === 0, errors);
      await ctx.close();
    }
  }

  // --- 22. パイロット登録（初回のウィンドウ・全角13文字以内・エンブレム8種）と、インゲームの常時表示（縦は左上、横は下部の指と反対側） ---
  if (want('22')) {
    const { page, errors, ctx } = await openPage(browser, { noProfile: true });
    const r = await page.evaluate(() => {
      const ov = document.getElementById('pilotSetupOverlay');
      const nameIn = document.getElementById('pilotNameInput'), mechIn = document.getElementById('pilotMechInput');
      const ok = document.getElementById('pilotSetupOkBtn');
      const set = (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); };
      const out = { openAtFirst: ov.classList.contains('open'), emptyDisabled: ok.disabled, emblems: document.querySelectorAll('#pilotEmblemGrid [data-emblem]').length };
      set(nameIn, 'あいうえおかきくけこさしすせ'); set(mechIn, 'メサイア');   // 14 文字
      out.over14 = ok.disabled;
      set(nameIn, 'あいうえおかきくけこさしす');   // 13 文字
      out.ok13 = !ok.disabled;
      set(nameIn, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');   // 半角 26 文字
      out.ok26 = !ok.disabled;
      set(nameIn, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1');  // 半角 27 文字
      out.over27 = ok.disabled;
      set(nameIn, 'あいうえおかきくけこさしす');
      document.querySelector('#pilotEmblemGrid [data-emblem="5"]').click();
      ok.click();
      out.closed = !ov.classList.contains('open');
      out.saved = JSON.parse(localStorage.getItem('bm.pilotProfile.v1') || 'null');
      return out;
    });
    check('パイロット登録: 未登録なら初回にウィンドウが出て、空欄のままでも決定できる・エンブレムは8種', r.openAtFirst && !r.emptyDisabled && r.emblems === 8, r);
    check('パイロット登録: 全角13文字・半角26文字まで（それを超えると決定できない）', r.over14 && r.ok13 && r.ok26 && r.over27, r);
    check('パイロット登録: 決定で保存され、ウィンドウが閉じる', r.closed && r.saved && r.saved.pilot === 'あいうえおかきくけこさしす' && r.saved.mech === 'メサイア' && r.saved.emblem === 5, r);
    // iPhone でキーボードが閉じてもページが上へずれたままになる症状の再現: ページをずらしてから入力欄を離れると、元に戻る
    const scroll = await page.evaluate(async () => {
      const html = document.documentElement, body = document.body;
      const saved = [html.style.overflow, body.style.overflow, body.style.height];
      html.style.overflow = 'auto'; body.style.overflow = 'visible'; body.style.height = '3000px';
      openPilotSetup();
      const inp = document.getElementById('pilotNameInput');
      inp.focus(); window.scrollTo(0, 240);
      const shifted = window.scrollY;
      inp.blur();
      await new Promise((res) => setTimeout(res, 450));
      const after = window.scrollY;
      closePilotSetup();
      html.style.overflow = saved[0]; body.style.overflow = saved[1]; body.style.height = saved[2];
      return { shifted, after };
    });
    check('パイロット登録: 入力欄を離れるとページのずれを戻す（iPhone のキーボード対策）', scroll.shifted > 100 && scroll.after === 0, scroll);
    await page.waitForFunction(() => !document.getElementById('mainMenuOverlay').classList.contains('is-loading'), null, { timeout: 30000 });
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn'); await page.evaluate(() => window.__step(10));
    const portrait = await page.evaluate(() => {
      const b = document.getElementById('pilotBadge'), r = b.getBoundingClientRect();
      const em = b.querySelector('.pilot-badge-emblem').getBoundingClientRect();
      const pl = b.querySelector('.pilot-badge-pilot'), mc = b.querySelector('.pilot-badge-mech');
      return { shown: getComputedStyle(b).display !== 'none', inDock: b.parentNode.id === 'pilotBadgeDock', left: r.left, top: r.top, bottom: r.bottom, right: r.right, footerTop: document.getElementById('buildVersionFooter').getBoundingClientRect().top, centerX: (r.left + r.right) / 2, vw: innerWidth, emblemAbove: em.bottom <= pl.getBoundingClientRect().top + 1, clipped: [...b.querySelectorAll('.pilot-badge-pilot, .pilot-badge-mech')].some((el) => el.scrollWidth > el.clientWidth + 1), swapLeft: document.getElementById('centerSwapBtn').getBoundingClientRect().left, emblemLeftOfText: em.right <= pl.getBoundingClientRect().left + 1,
        pilot: pl.textContent, mech: mc.textContent, pilotSmaller: parseFloat(getComputedStyle(pl).fontSize) < parseFloat(getComputedStyle(mc).fontSize),
        opacity: parseFloat(getComputedStyle(b.parentNode).opacity) };
    });
    check('常時表示（縦）: 下部の左右中央（下端はバージョン表記の上辺）に、上からエンブレム・パイロット名（小さめ）・機体名、不透明度 0.8、名前を省略しない', portrait.shown && portrait.inDock && Math.abs(portrait.centerX - portrait.vw / 2) < 2 && Math.abs(portrait.bottom - portrait.footerTop) < 2 && !portrait.clipped && portrait.emblemAbove && portrait.pilot === 'あいうえおかきくけこさしす' && portrait.mech === 'メサイア' && portrait.pilotSmaller && Math.abs(portrait.opacity - 0.8) < 1e-6, portrait);
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => { lastHandedSide = 'RIGHT'; window.dispatchEvent(new Event('resize')); window.__step(20); });
    const swapR = await page.evaluate(() => { applyHandedSwapButtonPosition(); const r = document.getElementById('centerSwapBtn').getBoundingClientRect(); return { cx: (r.left + r.right) / 2, bottomGap: innerHeight - r.bottom, w: innerWidth, h: innerHeight }; });
    const landR = await page.evaluate(() => { const b = document.getElementById('pilotBadge').getBoundingClientRect(); return { inDock: document.getElementById('pilotBadge').parentNode.id === 'pilotBadgeDock', left: b.left, bottom: b.bottom, vw: innerWidth, vh: innerHeight }; });
    await page.evaluate(() => { lastHandedSide = 'LEFT'; window.__step(5); });
    const landL = await page.evaluate(() => { const b = document.getElementById('pilotBadge'), r = b.getBoundingClientRect(); const em = b.querySelector('.pilot-badge-emblem').getBoundingClientRect(); return { right: r.right, vw: innerWidth, emblemRightOfText: em.left >= b.querySelector('.pilot-badge-pilot').getBoundingClientRect().right - 1 }; });
    check('常時表示（横）: 下部の、操作している指と反対側（右手なら左下）', landR.inDock && landR.left < 40 && landR.bottom > landR.vh - 60, landR);
    const swapL = await page.evaluate(() => { applyHandedSwapButtonPosition(); window.__step(15); const r = document.getElementById('centerSwapBtn').getBoundingClientRect(); return { cx: (r.left + r.right) / 2, h: innerHeight }; });
    check('SWAP（横）: 利き腕側の端から縦画面の幅の半分（今の高さの半分）・下端からの高さは縦画面と同じ', Math.abs(swapR.cx - (swapR.w - swapR.h / 2)) < 3 && Math.abs(swapL.cx - swapL.h / 2) < 3 && Math.abs(swapR.bottomGap - 46) < 2, { swapR, swapL });
    check('常時表示（横）: 左手なら右下で、エンブレムは画面の端側（右）', landL.right > landL.vw - 40 && landL.emblemRightOfText, landL);
    // 空欄で決定すると、インゲームでは既定の名前を出す
    const blank = await page.evaluate(() => {
      savePilotProfile({ pilot: '', mech: '', emblem: 2 });
      const b = document.getElementById('pilotBadge');
      return { pilot: b.querySelector('.pilot-badge-pilot').textContent, mech: b.querySelector('.pilot-badge-mech').textContent, want: [tx('pilot.default_pilot'), tx('pilot.default_mech')] };
    });
    check('パイロット登録: 空欄なら既定の名前を表示する', blank.pilot === blank.want[0] && blank.mech === blank.want[1], blank);
    check('パイロット登録: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 23. ホーム画面に追加: アプリ内ブラウザ（LINE など）でもボタンを出し、Safari / Chrome で開き直す方法を案内する ---
  if (want('23')) {
    const { page, errors, ctx } = await openPage(browser, { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.20.0' });
    const r = await page.evaluate(() => {
      const btn = document.getElementById('menuHomeInstallBtn');
      const out = { inApp: detectInAppBrowser(), shown: getComputedStyle(btn).display !== 'none' };
      btn.click();
      out.text = document.getElementById('homeInstallBody').textContent;
      out.ext = getComputedStyle(document.getElementById('homeInstallExternalBtn')).display !== 'none';
      out.copy = getComputedStyle(document.getElementById('homeInstallCopyBtn')).display !== 'none';
      return out;
    });
    check('ホーム画面に追加（アプリ内ブラウザ）: ボタンを出し、Safari で開き直す案内・外部ブラウザで開く・URL コピーを出す', r.inApp === 'line' && r.shown && r.text.includes('Safari') && r.ext && r.copy, r);
    check('ホーム画面に追加（アプリ内ブラウザ）: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 24. iPhone のホーム画面から全画面で起動したとき、上部の UI を上端のぼかしに掛からない位置まで下げる ---
  if (want('24')) {
    const measure = async (standalone) => {
      const { page, errors, ctx } = await openPage(browser);
      if (standalone) await page.evaluate(() => document.documentElement.classList.add('ios-fullscreen'));
      await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn'); await page.evaluate(() => { compassTopOffset = null; window.__step(10); });
      const r = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('ios-fullscreen'), hudTop: document.getElementById('hudTopLeft').getBoundingClientRect().top, compass: getCompassTopOffset(), swapBottom: document.getElementById('centerSwapBtn').getBoundingClientRect().bottom }));
      await ctx.close();
      return { r, errors };
    };
    const normal = await measure(false), full = await measure(true);
    const statusBar = await (async () => { const { page: p4, ctx: c4 } = await openPage(browser); const v = await p4.evaluate(() => (document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]') || {}).content); await c4.close(); return v; })();
    check('iPhone 全画面（縦）: ステータスバーの下からページを始め（black）、ぼかしを避けて上部の UI だけ 52px 下げる（コンパスは下げない）・SWAP は 36px 上げる', statusBar === 'black' && full.r.cls && Math.abs(full.r.hudTop - normal.r.hudTop - 52) < 1 && Math.abs(full.r.compass - normal.r.compass) < 1 && Math.abs(normal.r.swapBottom - full.r.swapBottom - 36) < 1, { statusBar, normal: normal.r, full: full.r });
    // 古い black-translucent のまま追加されたアイコン（ios-translucent）: 縦画面はコンパスをステータスバーの下へ、上部の UI はその下へ
    {
      const { page: p5, ctx: c5 } = await openPage(browser);
      await p5.click('#startTestModeBtn'); await p5.click('#testBattleStartBtn');
      const t = await p5.evaluate(() => {
        const before = document.getElementById('hudTopLeft').getBoundingClientRect().top;
        document.documentElement.classList.add('ios-fullscreen', 'ios-translucent'); compassTopOffset = null; window.__step(3);
        return { dHud: document.getElementById('hudTopLeft').getBoundingClientRect().top - before, compass: getCompassTopOffset() };
      });
      await c5.close();
      check('iPhone 全画面（古いアイコン）: 縦画面はコンパスをぼかしの下へ、上部の UI はさらにその下へ', Math.abs(t.dHud - 92) < 1 && Math.abs(t.compass - 11) < 1, t);
    }
    // navigator.standalone（iPhone のホーム画面から起動）でクラスが付く
    const { page, ctx } = await openPage(browser);
    await page.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { get: () => true }); });
    await page.reload(); await page.waitForTimeout(500);
    const cls = await page.evaluate(() => document.documentElement.classList.contains('ios-fullscreen'));
    await ctx.close();
    check('iPhone 全画面: ホーム画面からの起動（navigator.standalone）を見分ける', cls, cls);
    // 横→縦に戻したとき、ゲーム画面（#viewport とキャンバス）が画面の下端まで埋まる
    {
      const { page: p2, ctx: c2 } = await openPage(browser);
      await p2.click('#startTestModeBtn'); await p2.click('#testBattleStartBtn'); await p2.evaluate(() => window.__step(5));
      await p2.setViewportSize({ width: 844, height: 390 }); await p2.evaluate(() => { window.dispatchEvent(new Event('resize')); window.__step(5); });
      await p2.setViewportSize({ width: 390, height: 844 }); await p2.evaluate(() => { window.dispatchEvent(new Event('resize')); window.__step(5); });
      const fill = await p2.evaluate(() => { const v = document.getElementById('viewport').getBoundingClientRect(), c = threeCanvas.getBoundingClientRect(); return { vh: innerHeight, vBottom: v.bottom, cBottom: c.bottom, rendererH: renderer.domElement.height / renderer.getPixelRatio() }; });
      await c2.close();
      check('回転: 横→縦に戻しても、ゲーム画面が画面の下端まで埋まる', Math.abs(fill.vBottom - fill.vh) < 1 && Math.abs(fill.cBottom - fill.vh) < 1 && Math.abs(fill.rendererH - fill.vh) < 2, fill);
    }
    check('iPhone 全画面: ページ例外なし', normal.errors.length === 0 && full.errors.length === 0, [normal.errors, full.errors]);
  }

  // --- 25. 市街地マップではバトル開始もカタパルト射出（標準アリーナは地上から） ---
  if (want('25')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const out = {};
      startMode('TEST', { seed: 5 });
      out.arena = { grounded: mech.isGrounded, locked: mech.dropLocked, h: +(mech.pos.y - getGroundHeightAt(mech.pos.x, mech.pos.z)).toFixed(1) };
      switchBattleArea('VOXEL_CITY'); window.__step(2);
      startMode('TEST', { seed: 5 });
      const cfg = BATTLE_AREAS[currentAreaKey];
      out.city = { area: currentAreaKey, locked: mech.dropLocked, h: +(mech.pos.y - getGroundHeightAt(mech.pos.x, mech.pos.z)).toFixed(1), edge: +Math.hypot(mech.pos.x, mech.pos.z).toFixed(1), half: ARENA_HALF, hSpeed: +Math.hypot(mech.vel.x, mech.vel.z).toFixed(1),
        toCenter: (-(mech.pos.x * mech.vel.x + mech.pos.z * mech.vel.z) / (Math.hypot(mech.pos.x, mech.pos.z) * Math.hypot(mech.vel.x, mech.vel.z))) > 0.99 };
      // 射出の位置は外周上のランダム: 何度も射出して角度がばらつくこと（バトル開始・再出撃で共通の catapultLaunch）
      const angs = [];
      for (let k = 0; k < 24; k++) { catapultLaunch(mech, cfg.spawnX, cfg.spawnZ); angs.push(Math.atan2(mech.pos.z, mech.pos.x)); }
      const quad = new Set(angs.map((a) => Math.floor(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 2))));
      out.randomAngles = { distinct: new Set(angs.map((a) => a.toFixed(3))).size, quadrants: quad.size };
      startMode('TEST', { seed: 5 });
      for (let i = 0; i < 400 && !mech.isGrounded; i++) window.__step(1);
      out.landed = mech.isGrounded && !mech.dropLocked;
      // 市街地は円形: 角の方向へ走り続けても、半径 ARENA_HALF の円の内側で止まる（正方形の角までは行けない）
      out.circle = ARENA_CIRCLE;
      mech.pos.set(150, getGroundHeightAt(150, 150) + 1, 150); mech.vel.set(60, 0, 60);
      for (let i = 0; i < 60; i++) window.__step(1);
      out.cornerR = +Math.hypot(mech.pos.x, mech.pos.z).toFixed(1);
      out.outsideCorner = isOutsideArena(240, 240, 0) && !isOutsideArena(160, 160, 0);
      return out;
    });
    check('バトル開始: 標準アリーナは出撃地点の地上から', r.arena.grounded && !r.arena.locked && r.arena.h < 0.5, r);
    check('バトル開始: 市街地はマップ端の上空 30m からカタパルト射出し、着地して操作できる', r.city.area === 'VOXEL_CITY' && r.city.locked && r.city.h > 29 && r.city.edge > r.city.half - 6 && r.city.hSpeed >= 110 && r.city.toCenter && r.landed, r);
    check('市街地: カタパルトの射出地点は外周上のランダム（24回で全て違う角度、4方向とも出る）', r.randomAngles.distinct === 24 && r.randomAngles.quadrants === 4, r);
    check('市街地: 円形のマップ（角の方向へは半径の内側までしか行けない）', r.circle && r.cornerR < r.city.half - 2 && r.cornerR > r.city.half - 4 && r.outsideCorner, r);
    check('バトル開始: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 26. メインメニューの「QRコードで遊んでもらう」「通信検証ページのQR」: URL の QR コードを出し、読み取ると公開版の URL になる ---
  if (want('26')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.evaluate(() => document.getElementById('menuShareQrBtn').click());
    await page.addScriptTag({ path: path.join(__dirname, '..', 'tools', 'net-spike', 'lib', 'jsQR.js') });
    const r = await page.evaluate(async () => {
      const ov = document.getElementById('shareQrOverlay');
      const svg = document.querySelector('#shareQrCode svg');
      const out = { open: getComputedStyle(ov).display !== 'none', svg: !!svg, url: document.getElementById('shareQrUrl').textContent, want: getShareUrl(), label: document.getElementById('menuShareQrBtn').textContent };
      if (!svg) return out;
      // SVG を画像にして読み取る（カメラで読むのと同じく、黒白の模様から URL を復元できるか）
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.outerHTML);
      await img.decode();
      const cv = document.createElement('canvas'); cv.width = cv.height = 400;
      const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, 400, 400);
      const code = jsQR(g.getImageData(0, 0, 400, 400).data, 400, 400);
      out.decoded = code ? code.data : null;
      document.getElementById('shareQrCloseBtn').click();
      out.closed = getComputedStyle(ov).display === 'none';
      return out;
    });
    check('QRコード: メニューのボタンでウィンドウが開き、QR コードと URL を出す', r.open && r.svg && r.label.includes('QR') && r.url === r.want, r);
    check('QRコード: 読み取ると表示中の URL（ローカルで開いたときは公開版）になる', r.decoded === r.want && r.want === 'https://yamada-naoki-work.github.io/bm-sandbox-201601270108/', r);
    check('QRコード: 閉じるボタンで閉じる', r.closed, r);
    // 通信検証ページのQR: 同じウィンドウで tools/net-spike/ の URL を出す
    const n = await page.evaluate(async () => {
      document.getElementById('menuNetSpikeQrBtn').click();
      const svg = document.querySelector('#shareQrCode svg');
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.outerHTML);
      await img.decode();
      const cv = document.createElement('canvas'); cv.width = cv.height = 400;
      const g = cv.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, 400, 400);
      const code = jsQR(g.getImageData(0, 0, 400, 400).data, 400, 400);
      const link = document.getElementById('shareQrLink');
      const out = { title: document.getElementById('shareQrTitle').textContent, url: link ? link.textContent : null, href: link ? link.href : null, decoded: code ? code.data : null };
      document.getElementById('shareQrCloseBtn').click();
      document.getElementById('menuShareQrBtn').click();
      out.backToGame = document.getElementById('shareQrUrl').textContent;
      out.gameHasLink = !!document.querySelector('#shareQrUrl a');
      document.getElementById('shareQrCloseBtn').click();
      return out;
    });
    const NET_URL = 'https://yamada-naoki-work.github.io/bm-sandbox-201601270108/tools/net-spike/';
    check('QRコード（通信検証ページ）: 検証ページの URL を出し、読み取ると同じ URL になる', n.title.includes('通信検証') && n.url === NET_URL && n.decoded === NET_URL, n);
    check('QRコード（通信検証ページ）: URL はリンクで、タップ／クリックで検証ページを開ける（ゲームの URL は文字だけ）', n.href === NET_URL && n.gameHasLink === false, n);
    check('QRコード: 通信検証ページのあとでも、遊んでもらう QR はゲームの URL に戻る', n.backToGame === r.want, n);
    check('QRコード: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 27. 操作設定（メインメニューとインゲームの設定から開く・上下入力の反転）と、設定のタブ（一般・操作感・バトル・開発） ---
  if (want('27')) {
    const { page, errors, ctx } = await openPage(browser);
    const menu = await page.evaluate(() => {
      const ov = document.getElementById('controlsOverlay');
      const shown = (id) => { const el = document.getElementById(id); return !!el && el.offsetParent !== null; };
      document.getElementById('menuControlsBtn').click();
      const out = { open: getComputedStyle(ov).display !== 'none', label: document.getElementById('controlsInvertYBtn').textContent, items: ov.querySelectorAll('.controls-row').length };
      document.getElementById('controlsInvertYBtn').click();
      out.afterLabel = document.getElementById('controlsInvertYBtn').textContent;
      out.saved = JSON.parse(localStorage.getItem('bm.controls.v1') || '{}').invertY === true;
      document.getElementById('controlsCloseBtn').click();
      out.closed = getComputedStyle(ov).display === 'none';
      out.menuBtn = shown('menuControlsBtn');
      return out;
    });
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn'); await page.evaluate(() => window.__step(10));
    const game = await page.evaluate(() => {
      const shown = (id) => { const el = document.getElementById(id); return !!el && el.offsetParent !== null; };
      const debugIds = ['enemyAttackBtn', 'rivalBtn', 'areaTestBtn', 'frameHraesvelgrBtn', 'sensSlider', 'tuningResetBtn', 'commsDebugBtn', 'invincibleDebugBtn'];
      if (document.getElementById('hudTopRight').classList.contains('minimized')) document.getElementById('hudMinToggleBtn').click();
      document.getElementById('tuningBtn').click();
      const out = { drawer: shown('tuningDrawer'), controlsBtn: shown('drawerControlsBtn'), tabs: [...document.querySelectorAll('#tuningDrawer .drawer-tab')].map((b) => b.dataset.tab), hiddenBefore: debugIds.filter(shown) };
      // タブを順に開くと、そのタブの項目だけが出る。設定の下端は画面の中に収まる
      const vh = window.innerHeight;
      out.perTab = {};
      for (const t of ['tuning', 'battle', 'dev']) {
        document.querySelector(`#tuningDrawer .drawer-tab[data-tab="${t}"]`).click();
        out.perTab[t] = { shown: debugIds.filter(shown), general: shown('drawerControlsBtn'), bottom: Math.round(document.getElementById('tuningDrawer').getBoundingClientRect().bottom), vh };
      }
      out.shownAfter = new Set(Object.values(out.perTab).flatMap((x) => x.shown)).size;
      document.getElementById('tuningBtn').click(); document.getElementById('tuningBtn').click();   // 閉じて開き直すと、最後のタブのまま
      out.reopenTab = document.querySelector('#tuningDrawer .drawer-tab.on').dataset.tab;
      document.getElementById('drawerTabGeneral').click();
      out.reclosed = debugIds.filter(shown).length;
      document.getElementById('drawerControlsBtn').click();
      out.overlayFromGame = getComputedStyle(document.getElementById('controlsOverlay')).display !== 'none';
      out.overlayLabel = document.getElementById('controlsInvertYBtn').textContent;
      document.getElementById('controlsCloseBtn').click();
      // 反転は AIM コマンドの上下だけ。左右はそのまま
      const aim = () => { mech.commands.length = 0; enqueueSwipeDelta(10, 20); const c = mech.commands[mech.commands.length - 1]; mech.commands.length = 0; return c; };
      controlSettings.invertY = false; const a = aim();
      controlSettings.invertY = true; const b = aim();
      out.aim = { normal: [a.dYaw, a.dPitch], inverted: [b.dYaw, b.dPitch] };
      // 指の操作の表示は、反転していても指の実際の動き（下へ動かせば下へ）
      const prevViz = touchVizEnabled; touchVizEnabled = true;
      beginTouchViz(200, 300, performance.now());
      updateActiveTouchViz(200, 360, performance.now() + 30);
      out.vizDown = touchViz.active ? touchViz.active.y > 300 : null;
      touchViz.active = null; touchVizEnabled = prevViz;
      return out;
    });
    check('操作設定: メインメニューから開き、項目は上下入力の反転・指の癖・射撃の練習（OFF → ON で保存）', menu.menuBtn && menu.open && menu.items === 3 && menu.label === 'OFF' && menu.afterLabel === 'ON' && menu.saved && menu.closed, menu);
    check('設定: タブ（一般・操作感・バトル・開発）があり、最初は一般（操作設定）だけで調整・デバッグの項目は隠れている', game.drawer && game.controlsBtn && game.tabs.join() === 'general,tuning,battle,dev' && game.hiddenBefore.length === 0, game);
    check('設定: 各タブにはそのカテゴリの項目だけが出て、全タブで調整・デバッグの項目がそろう', game.shownAfter === 8 && game.perTab.tuning.shown.join() === 'sensSlider,tuningResetBtn' && game.perTab.battle.shown.join() === 'enemyAttackBtn,rivalBtn,areaTestBtn,frameHraesvelgrBtn' && game.perTab.dev.shown.join() === 'commsDebugBtn,invincibleDebugBtn' && !game.perTab.dev.general && game.reclosed === 0, game.perTab);
    check('設定: 下端が画面の中に収まり（はみ出す分は中でスクロール）、開き直すと最後のタブのまま', Object.values(game.perTab).every((x) => x.bottom <= x.vh) && game.reopenTab === 'dev', game);
    check('操作設定: インゲームの設定からも開け、保存した状態（ON）を出す', game.overlayFromGame && game.overlayLabel === 'ON', game);
    check('上下入力の反転: AIM コマンドの上下だけ逆になる（左右は同じ）', game.aim.normal[0] === game.aim.inverted[0] && game.aim.normal[1] !== 0 && game.aim.normal[1] === -game.aim.inverted[1], game.aim);
    check('上下入力の反転: 指の操作の表示は指の実際の動きのまま', game.vizDown === true, game);
    check('操作設定: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 28. 既定のバトルエリアは市街地（URL に ?area= がないとき） ---
  if (want('28')) {
    const { page, errors, ctx } = await openPage(browser, { area: null });
    const r = await page.evaluate(() => ({
      area: currentAreaKey, circle: ARENA_CIRCLE, halfOk: ARENA_HALF === BATTLE_AREAS.VOXEL_CITY.halfSize,
      menuCity: document.getElementById('menuAreaCityBtn').classList.contains('active'),
      menuTest: document.getElementById('menuAreaTestBtn').classList.contains('active'),
      label: document.getElementById('menuAreaCurrentLabel').textContent,
    }));
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn'); await page.evaluate(() => window.__step(5));
    const s = await page.evaluate(() => ({ area: currentAreaKey, locked: mech.dropLocked, h: +(mech.pos.y - getGroundHeightAt(mech.pos.x, mech.pos.z)).toFixed(1) }));
    check('既定のエリア: 起動すると市街地（円形）で、メニューも市街地が選ばれている', r.area === 'VOXEL_CITY' && r.circle && r.halfOk && r.menuCity && !r.menuTest && r.label.includes('市街地'), r);
    check('既定のエリア: そのまま開始すると市街地のカタパルト射出から始まる', s.area === 'VOXEL_CITY' && s.locked && s.h > 25, s);
    check('既定のエリア: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 29. テストモードの設定（メインメニュー → 敵の攻撃・出現する敵を選んで出撃） ---
  if (want('29')) {
    const { page, errors, ctx } = await openPage(browser);
    const kinds = () => page.evaluate(() => [...new Set(enemies.map((e) => e.kind))].sort().join(','));
    const start = async (attack, set) => {
      await page.evaluate(() => { if (gameModeState.screen !== 'MENU') openMainMenu(); });
      await page.click('#startTestModeBtn');
      const open = await page.evaluate(() => getComputedStyle(document.getElementById('testBattleOverlay')).display !== 'none');
      const shown = await page.evaluate(() => ({ attack: document.querySelector('#testBattleOverlay [data-attack="on"]').classList.contains('selected'), enemies: (document.querySelector('#testBattleOverlay [data-enemies].selected') || {}).dataset.enemies }));
      await page.click(`#testBattleOverlay [data-attack="${attack}"]`);
      await page.click(`#testBattleOverlay [data-enemies="${set}"]`);
      await page.click('#testBattleStartBtn');
      await page.evaluate(() => window.__step(3));
      return { open, shown, kinds: await kinds(), attack: await page.evaluate(() => enemyAttackEnabled), mode: await page.evaluate(() => gameModeState.mode), closed: await page.evaluate(() => getComputedStyle(document.getElementById('testBattleOverlay')).display === 'none') };
    };
    const rivalOnly = await start('off', 'RIVAL_ONLY');
    const noRival = await start('on', 'NO_RIVAL');
    const all = await start('on', 'ALL');
    const remembered = await page.evaluate(() => { openMainMenu(); document.getElementById('startTestModeBtn').click(); const sel = document.querySelector('#testBattleOverlay [data-enemies].selected').dataset.enemies; document.getElementById('testBattleCancelBtn').click(); return { sel, saved: JSON.parse(localStorage.getItem('bm.testBattle.v1')), menu: gameModeState.screen }; });
    await start('off', 'RIVAL_ONLY');
    await page.evaluate(() => { openMainMenu(); openTestBattleOptions('MODE_120'); document.getElementById('testBattleStartBtn').click(); window.__step(3); });
    const m120 = { kinds: await kinds(), attack: await page.evaluate(() => enemyAttackEnabled) };
    check('テストモード: メニューのボタンで設定のウィンドウが開く（初期値は敵の攻撃あり・ライバル機以外のみ＝従来どおり）', rivalOnly.open && rivalOnly.shown.attack && rivalOnly.shown.enemies === 'NO_RIVAL', rivalOnly);
    check('テストモード: ライバル機のみ・攻撃なし', rivalOnly.kinds === 'RIVAL' && rivalOnly.attack === false && rivalOnly.mode === 'TEST' && rivalOnly.closed, rivalOnly);
    check('テストモード: ライバル機以外のみ（地上の敵メカとドローン）', noRival.kinds === 'DRONE,MECH' && noRival.attack === true, noRival);
    check('テストモード: 全て出す', all.kinds === 'DRONE,MECH,RIVAL' && all.attack === true, all);
    check('テストモード: 選んだ内容を覚え、やめるでメニューに戻る', remembered.sel === 'ALL' && remembered.saved.enemies === 'ALL' && remembered.menu === 'MENU', remembered);
    check('120秒モード: テストモードの設定を持ち込まない（攻撃あり・ライバル機なし）', m120.kinds === 'DRONE,MECH' && m120.attack === true, m120);
    // 120秒モードでも、始める前に自機の武装を選べる
    const s120 = await page.evaluate(() => {
      const $ = (q) => document.querySelector('#testBattleOverlay ' + q), out = {}, own = () => JSON.stringify(testBattleOptions.own), base = own(), rival = JSON.stringify(testBattleOptions.rival);
      const open = () => { openMainMenu(); openTestBattleOptions('MODE_120'); }, put = (arm, slot, k) => { $(`[data-side="own"][data-arm="${arm}"][data-slot="${slot}"]`).click(); $(`[data-side="own"] [data-pick="${k}"]`).click(); };
      open(); out.menu = [gameModeState.screen, isLoadoutOpen(), getComputedStyle($('[data-attack="on"]').closest('.pilot-field')).display, getComputedStyle(document.getElementById('testLoadoutRival')).display, $('#testBattleTitle').textContent.includes('120')];
      put('LEFT', 'lower', 'PB'); $('#testBattleCancelBtn').click(); out.cancel = [own() === base, gameModeState.screen, isLoadoutOpen()];
      open(); put('LEFT', 'lower', 'PB'); put('RIGHT', 'lower', 'BL'); $('#testBattleStartBtn').click(); window.__step(5);
      const see = () => [gameModeState.mode, equippedArms.LEFT, equippedArms.RIGHT, Object.values(getRadialSlotWeapons()).join()].join('/');
      out.go = see(); applyEquippedWeaponForArm('LEFT', 'AR'); window.__step(2); out.enemies = [enemyAttackEnabled, enemies.some((e) => e.kind === 'RIVAL')].join();
      document.getElementById('retry120Btn').click(); window.__step(5); out.retry = see();
      openMainMenu(); out.saved = JSON.parse(localStorage.getItem('bm.testBattle.v1')).own.LEFT.lower; out.rival = JSON.stringify(testBattleOptions.rival) === rival; out.left = playerCarry === null;
      document.getElementById('startTestModeBtn').click(); out.test = getComputedStyle(document.getElementById('testLoadoutRival')).display; $('[data-preset="DEFAULT"]').click(); $('#testBattleCancelBtn').click();
      return out;
    }).catch((x) => ({ err: String(x) }));
    check('120秒モードの武装: 始める前に選ぶ画面が出る（敵の設定とライバル機は出さない）。やめると元の選択のまま', !s120.err && s120.menu.join() === 'MENU,true,none,none,true' && s120.cancel.join() === 'true,MENU,false', s120);
    check('120秒モードの武装: 選んだ武器で始まり、もう一度も同じ武装。保存され、テストモードのライバル機の武装は変わらない', !s120.err && s120.go === 'MODE_120/PB/BL/AR,BL,ATR,GR,PB,AR' && s120.retry === s120.go && s120.enemies === 'true,false' && s120.saved === 'PB' && s120.rival && s120.left && s120.test !== 'none', s120);
    // 武装: プリセット（デフォルト・近接限定）と、腕ごとの選択。試合が終わると元の武装に戻る
    const lo = await page.evaluate(() => {
      const $ = (q) => document.querySelector('#testBattleOverlay ' + q), out = {}, arms = (a) => a.LEFT + '/' + a.RIGHT, rv = () => enemies.find((e) => e.mech);
      openMainMenu(); setPlayerArms({ LEFT: 'GR', RIGHT: 'SG' });
      const go = (f) => { openMainMenu(); document.getElementById('startTestModeBtn').click(); f(); out.sel = document.querySelectorAll('#testBattleOverlay .test-slot.selected').length; document.getElementById('testBattleStartBtn').click(); __step(5); return [arms(equippedArms), arms(rv().mech.equippedArms)]; };
      const none = $('[data-preset="DEFAULT"]').classList, put = (side, arm, slot, k) => { $(`[data-side="${side}"][data-arm="${arm}"][data-slot="${slot}"]`).click(); if (k) $(`[data-side="${side}"] [data-pick="${k}"]`).click(); }; $('[data-enemies="RIVAL_ONLY"]').click(); $('[data-attack="on"]').click();
      out.melee = go(() => $('[data-preset="MELEE"]').click()); out.sel4 = out.sel === 2;
      switchBattleArea('TEST_ARENA'); mech.pos.set(60, 0, 70); const e = rv(); e.mech.pos.set(60, 0, 10); e.mech.dropLocked = mech.dropLocked = false; mech.hp = mech.maxHp = 99999;
      let shots = 0, near = 999, cut = 0; const f0 = fireArmShot; fireArmShot = (...a) => { shots++; return f0(...a); }; const s0 = startMeleeAttack; startMeleeAttack = (...a) => { cut++; return s0(...a); };
      for (let i = 0; i < 900; i++) { __step(1); near = Math.min(near, e.mech.pos.distanceTo(mech.pos)); }
      fireArmShot = f0; startMeleeAttack = s0; renderer.render(scene, camera);
      out.fight = { shots, near: Math.round(near), cut, hud: document.getElementById('hudArmRight').style.visibility };
      resetAll(); __step(3); out.again = [arms(equippedArms), arms(rv().mech.equippedArms)];
      out.custom = go(() => { $('[data-preset="DEFAULT"]').click(); out.def = none.contains('selected'); put('own', 'LEFT', 'lower', 'PB'); put('rival', 'LEFT', 'upper'); put('rival', 'RIGHT', 'shoulder', 'ATR'); });
      out.saved = JSON.parse(localStorage.getItem('bm.testBattle.v1')); __step(200);
      go(() => { for (const s of ['own', 'rival']) for (const a of ['LEFT', 'RIGHT']) for (const q of WEAPON_SLOTS) put(s, a, q, 'NONE'); }); __step(200); renderer.render(scene, camera);
      openMainMenu(); out.back = arms(equippedArms); out.hudBack = document.getElementById('hudArmRight').style.visibility;
      startMode('DUEL', { seed: 1 }); __step(3); out.duel = arms(rv().mech.equippedArms); return out;
    });
    check('テストモードの武装: 近接限定は両機とも左がブレード・右はなし。やり直しても続く', lo.sel4 && [...lo.melee, ...lo.again].every((a) => a === 'BL/NONE') && lo.fight.hud === 'hidden', lo);
    check('テストモードの武装: 近接限定のライバル機は撃たずに詰めて斬り込む', lo.fight.shots === 0 && lo.fight.near < 12 && lo.fight.cut >= 2, lo.fight);
    check('テストモードの武装: 腕ごとに選べて保存され、ほかのモードには持ち込まない', lo.def && lo.custom.join() === 'PB/AR,AR/ATR' && lo.saved.rival.RIGHT.start === 'shoulder' && lo.saved.own.LEFT.lower === 'PB' && lo.back === 'GR/SG' && lo.hudBack === '' && lo.duel === 'BL/AR', lo);
    // スロット: 同じ武器を2つ付けて持ち替えられる。外した武器は機体にもメニューにも出ない。以前の保存も読める
    const sl = await page.evaluate(() => {
      const $ = (q) => document.querySelector('#testBattleOverlay ' + q), out = {}, B = () => playerRig.frame;
      const put = (arm, slot, k) => { $(`[data-side="own"][data-arm="${arm}"][data-slot="${slot}"]`).click(); if (k) $(`[data-side="own"] [data-pick="${k}"]`).click(); };
      const picks = () => [...document.querySelectorAll('#testBattleOverlay [data-side="own"] [data-pick]')].map((b) => b.dataset.pick).join();
      openMainMenu(); document.getElementById('startTestModeBtn').click(); $('[data-preset="DEFAULT"]').click(); $('[data-enemies="RIVAL_ONLY"]').click(); $('[data-attack="off"]').click();
      put('LEFT', 'lower'); out.pickArm = picks(); put('LEFT', 'shoulder'); out.pickBack = picks();
      put('LEFT', 'shoulder', 'NONE'); put('LEFT', 'upper', 'BL'); put('LEFT', 'lower', 'BL'); put('RIGHT', 'lower', 'NONE'); put('RIGHT', 'shoulder', 'NONE'); put('RIGHT', 'lower', 'AR');
      document.getElementById('testBattleStartBtn').click(); switchBattleArea('TEST_ARENA'); mech.dropLocked = false; __step(30); autoFire = false;
      const vis = () => ['l', 'r'].map((s) => Object.values(B().guns[s]).filter((g) => g.mesh.visible).map((g) => g.key + ':' + g.mount).sort().join('+')).join('|');
      const nodes = () => Object.keys(getRadialSpecs()).length, cur = () => Object.entries(getRadialSpecs()).filter(([, q]) => isRadialSpecEquipped(q)).map(([h]) => h).sort().join();
      setRadialMenuOpen(true); out.menu = [nodes(), Object.values(getRadialSlotWeapons()).join(), cur()]; setRadialMenuOpen(false);
      out.vis = vis(); out.back = Object.values(B().back).map((W) => W.gimbal.visible); out.on = [getFrameGun(B(), 'l', mech).mount, getFrameGun(B(), 'r', mech).mount]; out.labels = getMountedWeapons().map((w) => (w.active ? '*' : '') + w.key).join();
      mech.lock.right.reloadTimer = 5; applyEquippedWeaponForArm('RIGHT', 'AR', 'upper'); applyEquippedWeaponForArm('LEFT', 'GR'); applyEquippedWeaponForArm('LEFT', 'PB'); __step(2);
      out.swap = [getFrameGun(B(), 'r', mech).mount, equippedArms.LEFT, equippedArms.RIGHT, mech.lock.right.reloadTimer > 4]; setRadialMenuOpen(true); out.cur2 = cur(); setRadialMenuOpen(false);
      openHudEditor(); out.edit = playerCarry === null && nodes() === 6; closeHudEditor(); out.edited = nodes() === 4 && vis() === out.vis;
      const e = enemies.find((q) => q.mech); __step(3); out.foe = Object.values(e.rig.frame.guns.l).filter((g) => g.mesh.visible).length;
      openMainMenu(); out.left = playerCarry === null && mech.carry === null; startMode('MODE_120'); __step(5); out.after = [nodes(), Object.values(B().back).every((W) => W.gimbal.visible), Object.values(B().guns.l).filter((g) => g.alt && g.mesh.visible).length]; openMainMenu();
      const D = TEST_LOADOUT_PRESETS.DEFAULT; out.old = [readTestArm('LEFT', 'PB', D.LEFT), readTestArm('RIGHT', 'NONE', D.RIGHT), readTestArm('LEFT', { upper: 'GR', lower: 'BL', shoulder: 'NONE', start: 'lower' }, D.LEFT)].map((a) => Object.values(a).join());
      out.duel = document.getElementById('startDuelModeBtn') === null && document.querySelectorAll('.main-menu-buttons button').length === 3;
      return out;
    });
    check('武装のスロット: 腕の枠には腕の武器、背中の枠には背中の武器だけ。同じ武器を2つ付けると、どちらの面にも出る', sl.pickArm === 'BL,AR,PB,NONE' && sl.pickBack === 'GR,NONE' && sl.vis === 'BL:lower+BL:upper|AR:lower+AR:upper' && sl.back.join() === 'false,false' && sl.on.join() === 'lower,lower' && sl.labels.split('*').length === 3, sl);
    check('武装のスロット: SWAP のメニューは持ち込んだ武器だけ。同じ武器どうしも持ち替えられ、持っていない武器には替えられない', sl.menu.join('/') === '4/AR,AR,BL,BL/3,9' && sl.swap.join() === 'upper,BL,AR,true' && sl.cur2 === '2,9', sl);
    check('武装のスロット: ほかのモード・HUDエディタではふだんの6つに戻る。以前の保存も読む。1VS1 のボタンは無い', sl.edit && sl.edited && sl.left && sl.after.join() === '6,true,0' && sl.foe === 2 && sl.old.join('/') === 'AR,PB,GR,lower/NONE,NONE,NONE,/AR,BL,GR,lower' && sl.duel, sl);
    check('テストモードの設定: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 30. 通信検証ページ: 接続情報の受け渡しは QR だけ（数字のコード・貼り付けは無い）。QR を読み戻して2ページを接続できる ---
  if (want('30')) {
    const SPIKE = 'file://' + path.join(ROOT, 'tools', 'net-spike', 'index.html');
    // 画面の QR を jsQR で読み、カメラで読んだときと同じ deliverScan に渡す
    const readQr = (p, id) => p.evaluate((cid) => {
      const c = document.getElementById(cid); const g = c.getContext('2d');
      const r = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      return r ? r.data : null;
    }, id);
    const mk = async () => { const c = await browser.newContext({ viewport: { width: 390, height: 844 } }); const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.goto(SPIKE); return { p, c, errs }; };
    const H = await mk(), C = await mk();
    const out = {};
    try {
      out.backLink = await H.p.evaluate(() => document.getElementById('backToGame').href);
      out.noFallback = await H.p.evaluate(() => ['pasteText', 'btnPaste', 'offerDigits', 'answerDigits', 'offerText', 'answerText', 'btnCopyOffer', 'btnCopyAnswer'].every((id) => !document.getElementById(id))
        && typeof bmPackDigits === 'undefined' && typeof bmUnpackDigits === 'undefined' && typeof BM_TRY_DERIVED_ICE === 'undefined');
      await H.p.click('#btnHost'); await H.p.click('#btnAddGuest');
      await H.p.waitForSelector('#offerScreen:not([hidden])', { timeout: 20000 });
      const offer = await readQr(H.p, 'offerQr');
      await C.p.click('#btnClient'); await C.p.waitForSelector('#scanScreen:not([hidden])');
      await C.p.evaluate((t) => deliverScan(t), offer);
      await C.p.waitForSelector('#answerScreen:not([hidden])', { timeout: 20000 });
      const answer = await readQr(C.p, 'answerQr');
      await H.p.click('#btnScanAnswer'); await H.p.waitForSelector('#scanScreen:not([hidden])');
      await H.p.evaluate((t) => deliverScan(t), answer);
      out.connected = await H.p.waitForFunction(() => /接続中 1/.test(document.getElementById('hostCount').textContent), null, { timeout: 20000 }).then(() => true, () => false);
      out.offerLen = offer && offer.length; out.answerLen = answer && answer.length;
      out.errors = H.errs.concat(C.errs);
      // 実機（iPhone）で出た 192.0.0.2（モバイル通信の内部用で他の端末から届かない）は QR に入れない。届く候補が無ければ残す
      out.unit = await H.p.evaluate(() => {
        const fp = Array.from({ length: 32 }, (_, i) => ((i * 37 + 11) & 255).toString(16).padStart(2, '0').toUpperCase()).join(':');
        const sdp = (cands) => ['v=0', 'a=ice-ufrag:abcd', 'a=ice-pwd:abcdefghijklmnopqrstuvwx', `a=fingerprint:sha-256 ${fp}`, 'a=setup:passive']
          .concat(cands.map((c, i) => `a=candidate:${i + 1} 1 udp 2122260223 ${c} ${50000 + i} typ host generation 0`)).join('\r\n');
        const u = bmUnpackSignal(bmPackSignal('answer', 5, sdp(['192.0.0.2', '240a:61:5235:456b:88b7:1beb:53a3:d523', '192.168.10.20'])));
        const only = bmUnpackSignal(bmPackSignal('answer', 2, sdp(['192.0.0.2'])));
        return { addrs: u.candidates.map((c) => c.addr), slot: u.slot, setup: /a=setup:passive/.test(u.sdp), fpOk: u.sdp.includes(fp), only: only.candidates.map((c) => c.addr) };
      });
    } catch (e) { out.fail = e.message; }
    await H.c.close(); await C.c.close();
    check('通信検証: 数字のコード・貼り付け・コピー欄が無い（QR だけ）', out.noFallback === true, out);
    check('通信検証: 招待QR・返事QRを読み戻して接続できる', out.connected && out.errors && out.errors.length === 0, out);
    check('通信検証: 「ゲームに戻る」はゲームの最上位（リポジトリ直下）を指す', out.backLink === 'file://' + ROOT + '/', out.backLink);
    const u = out.unit || {};
    check('通信検証: 他の端末から届かない 192.0.0.x は QR に入れない（届く候補が無いときは残す）', JSON.stringify(u.addrs) === JSON.stringify(['240a:61:5235:456b:88b7:1beb:53a3:d523', '192.168.10.20']) && u.slot === 5 && u.setup && u.fpOk && JSON.stringify(u.only) === '["192.0.0.2"]', u);
  }

  // --- 31. 通信検証ページ: デスクトップPCでカメラがあれば「カメラで読み取る（デスクトップPC）」でウェブカメラから返事QRを読む ---
  // 偽のカメラ（返事QRを映した映像）を使う。カメラは安全な接続でないと使えないので、ローカルのサーバーで開く
  if (want('31')) {
    const os = require('os');
    const { execFileSync } = require('child_process');
    const http = require('http');
    const y4m = path.join(os.tmpdir(), 'bm-fake-answer-qr.y4m');
    let out = {};
    try {
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-i', path.join(__dirname, 'assets', 'fake-answer-qr.png'), '-vf', 'scale=-2:560,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x303030,format=yuv420p', '-t', '2', '-r', '10', y4m]);
      const types = { '.html': 'text/html', '.js': 'application/javascript' };
      const server = http.createServer((req, res) => {
        const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
        if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
      });
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      const url = `http://localhost:${server.address().port}/tools/net-spike/index.html`;
      const camBrowser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${y4m}`] });
      const open = async (ua) => { const c = await camBrowser.newContext(Object.assign({ viewport: { width: 1280, height: 800 } }, ua ? { userAgent: ua } : {})); const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); await p.goto(url); await p.click('#btnHost'); await p.click('#btnAddGuest'); await p.waitForFunction(() => !document.getElementById('offerScreen').hidden, null, { timeout: 20000 }); await p.waitForTimeout(300); return { p, errs }; };
      const pc = await open();
      out.pcButton = await pc.p.evaluate(() => !document.getElementById('btnScanAnswerPc').hidden);
      await pc.p.click('#btnScanAnswerPc');
      out.applied = await pc.p.waitForFunction(() => /返事コードを適用/.test(document.getElementById('log').textContent), null, { timeout: 10000 }).then(() => true, () => false);
      out.mirror = await pc.p.evaluate(() => document.getElementById('scanVideo').classList.contains('mirror'));
      out.errors = pc.errs;
      const phone = await open('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36');
      out.phoneHidden = await phone.p.evaluate(() => document.getElementById('btnScanAnswerPc').hidden);
      await camBrowser.close();
      server.close();
    } catch (e) { out.fail = e.message; }
    check('通信検証（PCのカメラ）: デスクトップPCでカメラがあればボタンを出し、ウェブカメラから返事QRを読んで適用する', out.pcButton && out.applied && out.mirror && out.errors.length === 0, out);
    check('通信検証（PCのカメラ）: スマホではボタンを出さない', out.phoneHidden === true, out);
  }

  // --- 32. 脹脛のスラスターは脹脛の真後ろ（左右の中央）にあり、後ろ・下へ噴く（前進のブーストで光り、脚を突き抜けない） ---
  if (want('32')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn'); await page.evaluate(() => window.__step(10));
    const r = await page.evaluate(() => {
      const out = {};
      for (const style of ['FRAME', 'HRAESVELGR']) {
        if (playerFrameStyle !== style) switchPlayerFrameStyle(style);
        window.__step(2);
        const calves = playerRig.shoulderThrusters.filter((t) => t.kind === 'calf');
        // 遮蔽物から離れた場所で止めてから、前へブースト
        mech.pos.set(0, getGroundHeightAt(0, 42) + 0.05, 42); mech.vel.set(0, 0, 0); mech.yaw = 0; window.__step(120);
        const idle = Math.max(...calves.map((t) => t.flameMat.opacity));
        queueMechCommand(mech, { type: 'TAP' }); window.__step(4);
        const dir = new THREE.Vector3();
        out[style] = {
          count: calves.length,
          centered: calves.every((t, i) => { const a = playerRig.frame.node['thruster_calf_' + 'lr'[i]], c = playerRig.frame.node['calf_' + 'lr'[i]]; return Math.abs(c.worldToLocal(a.getWorldPosition(new THREE.Vector3())).x) < 0.08; }),
          behind: calves.every((t) => t.pivot.z > 0.3),
          idle: +idle.toFixed(3),
          boost: +Math.min(...calves.map((t) => t.flameMat.opacity)).toFixed(3),
          backward: calves.every((t) => dir.set(0, 1, 0).applyQuaternion(t.cone.quaternion).z >= THRUSTER_CALF_MIN_BACK - 0.05),
          state: mech.state
        };
      }
      return out;
    });
    for (const style of ['FRAME', 'HRAESVELGR']) {
      const s = r[style];
      check(`脹脛のスラスター（${style}）: 左右の脚とも脹脛の真後ろ（左右の中央）にある`, s.count === 2 && s.centered && s.behind, s);
      check(`脹脛のスラスター（${style}）: 前進のブーストで光り、後ろ向きに噴く（止まっているときは消えている）`, s.idle < 0.05 && s.boost > 0.2 && s.backward, s);
    }
    check('脹脛のスラスター: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 33. リグの取り決め（docs/rig-spec.md）: 骨の名前・ソケットがそろい、ゲームの大きさは見た目から測らない ---
  if (want('33')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const out = {};
      for (const style of ['VANGUARD', 'IRONCLAD']) {
        const rig = buildMechRig(PLAYER_PALETTES[playerFrameStyle], style);
        rig.root.updateMatrixWorld(true);
        const names = new Set(); rig.root.traverse((o) => { if (o.name) names.add(o.name); });
        const local = (n) => { const v = new THREE.Vector3(); rig.sockets[n].getWorldPosition(v); return v.sub(rig.root.position); };
        out[style] = {
          missingBones: RIG_BONES.filter((n) => !names.has(n)),
          missingSockets: RIG_SOCKETS.filter((n) => !rig.sockets[n] || !names.has(n)),
          bound: rig.boundRadius === MECH_BOUND_RADIUS[style],
          // ソケットの位置の確かめ: 銃口は前（-Z）、背部の噴射口・脹脛のスラスターは後ろ（+Z）、踵は低い、胴の中心は TORSO_CORE_Y、左右は符号どおり
          muzzleFront: local('muzzle_l').z < -0.5 && local('muzzle_r').z < -0.5,
          backBehind: local('thruster_back_l').z > 0.4 && local('thruster_calf_r').z > 0.2,
          heelLow: local('heel_anchor_l').y < 0.4,
          core: Math.abs(local('core').y - TORSO_CORE_Y) < 1e-6,
          sides: local('muzzle_l').x < 0 && local('muzzle_r').x > 0 && local('thruster_shoulder_l').x < 0 && local('thruster_shoulder_r').x > 0,
          trailFromSockets: rig.trailAnchors.leftTip === rig.sockets.trail_tip_l && rig.trailAnchors.rightNozzle === rig.sockets.trail_nozzle_r
        };
        // 見た目に大きな部品を足しても、ゲームの大きさは変わらない（測っていない）
        rig.root.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10)));
        out[style].stillFixed = rig.boundRadius === MECH_BOUND_RADIUS[style];
        scene.remove(rig.root);
      }
      const drone = enemies.find((e) => e.kind === 'DRONE');
      out.drone = drone && drone.rig.boundRadius === DRONE_BOUND_RADIUS;
      out.values = { V: MECH_BOUND_RADIUS.VANGUARD, I: MECH_BOUND_RADIUS.IRONCLAD, D: DRONE_BOUND_RADIUS };
      return out;
    });
    for (const style of ['VANGUARD', 'IRONCLAD']) {
      const s = r[style];
      check(`リグ（${style}）: 骨の名前とソケットがそろっている`, s.missingBones.length === 0 && s.missingSockets.length === 0, s);
      check(`リグ（${style}）: ソケットの位置が取り決めどおり（銃口は前・噴射口は後ろ・左右・胴の中心）`, s.muzzleFront && s.backBehind && s.heelLow && s.core && s.sides && s.trailFromSockets, s);
      check(`リグ（${style}）: 機体の大きさ（爆発の範囲の基準）は固定値で、見た目を変えても変わらない`, s.bound && s.stillFixed, s);
    }
    check('リグ: ドローンの大きさも固定値／値は 00174 まで測っていたものと同じ', r.drone && r.values.V === 2.37 && r.values.I === 2.45 && r.values.D === 1.72, r);
    check('リグ: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  endSection();
  // --- 34. 対人VS（ローカル通信）: 2台を QR の中身でつなぎ、1VS1 をホスト権威で同期する ---
  if (want('34')) {
    const H = await openPage(browser), C = await openPage(browser, { rndSeed: 777 });
    for (const p of [H, C]) await p.page.evaluate(() => { autoFire = false; Object.defineProperty(lockSystem, "manualUnlockCooldown", { get: () => 1e9, set: () => {} }); });   // 実寸の機体は腰高の遮蔽物越しに狙い・撃てるので、自動の射撃とロックオンを止めておく
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    // 両方のフレームを進め、届いた通信を処理させる（時間は手動で進むので、実時間の待ちも挟む）
    const run = async (frames) => { for (let i = 0; i < frames; i += 6) { await H.page.evaluate(() => window.__step(6)); await C.page.evaluate(() => window.__step(6)); await pause(12); } };
    const out = {};
    try {
      await C.page.evaluate(() => switchPlayerFrameStyle('FRAME'));   // 参加側だけ別の機体にする
      await C.page.evaluate(() => { saveMechPaint(MECH_PAINT_PRESETS[2].c); applyMechPaint(playerRig, 'self', mechPaint.current); });   // 参加側だけ機体カラーを変える
      await H.page.click('#menuNetVsBtn'); await H.page.click('#netHostBtn');
      await H.page.waitForFunction(() => document.getElementById('netOfferQr').dataset.code, null, { timeout: 20000, polling: 100 });
      const offer = await H.page.evaluate(() => ({ code: document.getElementById('netOfferQr').dataset.code, svg: !!document.querySelector('#netOfferQr svg') }));
      out.offerLen = offer.code.length; out.offerSvg = offer.svg;
      await C.page.click('#menuNetVsBtn'); await C.page.click('#netJoinBtn');
      await C.page.waitForFunction(() => !document.querySelector('[data-net-panel="scan"]').hidden, null, { timeout: 20000, polling: 100 });
      await C.page.evaluate((t) => netDeliverScan(t), offer.code);
      await C.page.waitForFunction(() => document.getElementById('netAnswerQr').dataset.code, null, { timeout: 20000, polling: 100 });
      const answer = await C.page.evaluate(() => document.getElementById('netAnswerQr').dataset.code);
      await H.page.click('#netScanAnswerBtn');
      await H.page.evaluate((t) => netDeliverScan(t), answer);
      await H.page.waitForFunction(() => !document.querySelector('[data-net-panel="ready"]').hidden, null, { timeout: 20000, polling: 100 });
      await C.page.waitForFunction(() => !document.querySelector('[data-net-panel="ready"]').hidden, null, { timeout: 20000, polling: 100 });
      await pause(200);
      out.ready = {
        hostBtn: await H.page.evaluate(() => !document.getElementById('netStartBtn').hidden),
        clientWait: await C.page.evaluate(() => !document.getElementById('netWaitHost').hidden && document.getElementById('netStartBtn').hidden),
        peer: await C.page.textContent('#netReadyPeer')
      };
      out.paint = await H.page.evaluate(() => BMNet.peerProfile.color === encodeMechPaint(MECH_PAINT_PRESETS[2].c));
      await H.page.evaluate(() => setCityWeather('DUSK', false));   // 天候はホストに揃う
      // 武装: 参加側が準備画面で選ぶ → ホストへ届く。ホストは何も変えない
      out.load = await C.page.evaluate(() => {
        const $ = (q) => document.querySelector('#testBattleOverlay ' + q), put = (arm, slot, k) => { $(`[data-side="own"][data-arm="${arm}"][data-slot="${slot}"]`).click(); $(`[data-side="own"] [data-pick="${k}"]`).click(); };
        document.getElementById('netLoadoutBtn').click(); const front = document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('#testBattleOverlay') !== null;
        put('LEFT', 'upper', 'BL'); put('LEFT', 'shoulder', 'NONE'); put('LEFT', 'lower', 'PB'); put('RIGHT', 'lower', 'AR'); $('#testBattleStartBtn').click();
        return [front, isLoadoutOpen(), document.getElementById('netLoadoutText').textContent];
      });
      await pause(200);
      await H.page.click('#netStartBtn');
      await C.page.waitForFunction(() => netMatch.active && gameModeState.screen === 'PLAYING', null, { timeout: 10000, polling: 100 });
      const arms = (m) => [JSON.stringify(m.carry.loadout), m.equippedArms.LEFT, m.equippedArms.RIGHT, m.carry.slots.LEFT, m.carry.slots.RIGHT].join('/');
      const seeArms = async () => { const f = `(${arms})`, own = `${f}(mech)`, foe = `${f}(netMatch.rival.mech)`; return [await H.page.evaluate(own), await C.page.evaluate(foe), await C.page.evaluate(own), await H.page.evaluate(foe)]; };
      out.arms = await seeArms();
      out.weather = await C.page.evaluate(() => ({ w: cityWeather, saved: localStorage.getItem('bm.cityWeather.v1') }));
      out.lobbyClosed = await C.page.evaluate(() => !document.getElementById('netOverlay').classList.contains('open'));
      const rivalPaint = () => { const f = netMatch.rival.rig.frame, a = f.mesh.geometry; return [a === getFrameGeometry(RIVAL_PALETTE, true, netMatch.rival.rig.style), f.glow.glow.color.value.getHex(), netMatch.rival.rig.style]; };
      out.paintRig = [await H.page.evaluate(rivalPaint), await C.page.evaluate(rivalPaint)];
      check('対人VS: 相手の機体（フレーム）が、相手の選んだものになる', out.paintRig[0][2] === 'FRAME' && out.paintRig[1][2] === 'HRAESVELGR', out.paintRig);
      check('対人VS: 相手の機体カラーが届いて相手機に塗られる。標準のままの相手は今までのライバル機の色', out.paint && !out.paintRig[0][0] && out.paintRig[0][1] === 0xffe066 && out.paintRig[1][0] && out.paintRig[1][1] === 0xef4444, [out.paint, out.paintRig]);
      await run(30);
      await C.page.evaluate(() => { applyEquippedWeaponForArm('LEFT', 'BL', 'upper'); applyEquippedWeaponForArm('RIGHT', 'AR', 'upper'); }); await H.page.evaluate(() => applyEquippedWeaponForArm('RIGHT', 'SG', 'lower')); await run(60);
      out.arms2 = await seeArms();
      await C.page.evaluate(() => applyEquippedWeaponForArm('RIGHT', 'AR', 'lower')); await run(24); out.arms3 = await seeArms();
      const same = (a) => a[0] === a[1] && a[2] === a[3], end = (s) => s.split('/').slice(1).join();
      check('対人VS: 準備画面で武装を選べる（準備画面の手前に開き、決めた内容が出る）', out.load.join() === 'true,false,左 BLADE・PILE\n右 3BURST・3BURST・CANNON', out.load);
      check('対人VS: 両端末で、相手機に相手の選んだ武装が付く', same(out.arms) && end(out.arms[2]) === 'PB,AR,lower,lower' && end(out.arms[0]) === 'BL,AR,lower,upper', out.arms);
      check('対人VS: 持ち替えると、同じ武器を2つ付けていてもスロットまで相手に伝わる', same(out.arms2) && end(out.arms2[2]) === 'BL,AR,upper,upper' && end(out.arms2[0]) === 'BL,SG,lower,lower' && same(out.arms3) && end(out.arms3[2]) === 'BL,AR,upper,lower', [out.arms2, out.arms3]);
      const snap = (pg) => pg.evaluate(() => { const e = netMatch.rival; const r = (v) => [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)];
        return { me: r(mech.pos), meYaw: mech.yaw, meHp: mech.hp, meDead: mech.isDestroyed, rv: r(e.mech.pos), rvYaw: e.mech.yaw, rvHp: e.hp, rvAlive: e.alive, ai: !!e.netControlled, name: e.name, screen: gameModeState.screen, stats: netMatch.stats }; });
      const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      let h = await snap(H.page), c = await snap(C.page);
      out.start = { h, c };
      out.placeOk = dist(c.me, h.rv) < 1.0 && dist(c.rv, h.me) < 1.0 && h.ai && c.ai && dist(h.me, h.rv) > 10;
      // クライアントの操作（TAP＝前ブースト）がホストのライバル機を動かす。向きも届く
      await C.page.evaluate(() => { mech.yaw = 0.8; queueMechCommand(mech, { type: 'TAP' }); });
      await run(36);
      h = await snap(H.page); c = await snap(C.page);
      out.move = { hostRivalMoved: dist(h.rv, out.start.h.rv), clientMoved: dist(c.me, out.start.c.me), agree: dist(c.me, h.rv), yaw: h.rvYaw, clientSeesHost: dist(c.rv, h.me) };
      // 00284: 参加側は操作した瞬間に動く（ホストは遅れて動く）ので、動いている最中は差があってよい。止まったあとに一致すること、
      // ホストがステップ番号の対応を知っていること、補間の遅れが自動調整の範囲にあることを確かめる
      await run(150);
      h = await snap(H.page); c = await snap(C.page);
      out.move.agreeAfterStop = dist(c.me, h.rv);
      out.move.tickOff = await H.page.evaluate(() => netMatch.remoteTickOff);
      out.move.interpDelay = await C.page.evaluate(() => netMatch.interpDelayMs);
      out.move.histLen = await C.page.evaluate(() => netMatch.hist.length);
      // 00287: ホストでだけ起きた吹き飛び（近接・爆風）は、速度ごと参加側へ届く
      const kb0 = (await snap(C.page)).me;
      await H.page.evaluate(() => { netMatch.rival.mech.vel.x += 22; });
      await run(120);
      h = await snap(H.page); c = await snap(C.page);
      out.knock = { clientMoved: dist(c.me, kb0), agree: dist(c.me, h.rv) };
      // 00287: 処理落ちでステップ番号の対応がずれたら、向きの便の中央値の動きで直す（ホスト側の判定だけを確かめる）
      out.shift = await H.page.evaluate(() => {
        const save = { off: netMatch.remoteTickOff, a: netMatch.aimOffs.slice(), b: netMatch.aimOffBaseAtCmd, st: simTick };
        netMatch.aimOffs.length = 0; netMatch.aimOffBaseAtCmd = null;
        netNoteRemoteTick(simTick - 10, true);
        for (let i = 0; i < 9; i++) netNoteRemoteTick(simTick - 11 + (i === 4 ? -3 : 0), false);   // 1 件だけ遅れた便
        const noShift = netMatch.remoteTickOff;
        for (let i = 0; i < 9; i++) netNoteRemoteTick(simTick - 14, false);   // 参加側が 3 ステップ飛ばした
        const shifted = netMatch.remoteTickOff;
        netMatch.remoteTickOff = save.off; netMatch.aimOffs = save.a; netMatch.aimOffBaseAtCmd = save.b;
        return { noShift, shifted };
      });
      // HP はホストが決める: ホストの攻撃はクライアントの HP に届き、クライアント側の当たりでは減らない
      await H.page.evaluate(() => damageEnemy(netMatch.rival, 300, null));
      await C.page.evaluate(() => damageEnemy(netMatch.rival, 300, null));
      await run(24);
      h = await snap(H.page); c = await snap(C.page);
      const sh = async () => ({ cMe: await C.page.evaluate(() => mech.shield), hRival: await H.page.evaluate(() => netMatch.rival.mech.shield), hMe: await H.page.evaluate(() => mech.shield) });
      out.shield1 = await sh();   // 1発目: シールドで受ける（アーマーは減らない）
      out.hp0 = { clientMe: c.meHp, hostRival: h.rvHp };
      await H.page.evaluate(() => damageEnemy(netMatch.rival, 300, null)); await run(12);
      out.shield2 = await sh();   // 2発目: シールドが割れる（余りは通らない）
      await H.page.evaluate(() => damageEnemy(netMatch.rival, 300, null)); await run(24);
      h = await snap(H.page); c = await snap(C.page);
      out.hp = { clientMe: c.meHp, hostRival: h.rvHp, hostMe: h.meHp, clientRival: c.rvHp };
      // 撃破と再出撃もホストの合図で
      await H.page.evaluate(() => damageEnemy(netMatch.rival, 5000, null));
      await run(24);
      out.dead = (await snap(C.page)).meDead;
      await run(360);
      c = await snap(C.page); h = await snap(H.page);
      out.respawn = { clientAlive: !c.meDead, hp: c.meHp, hostRivalAlive: h.rvAlive };
      out.traffic = { host: h.stats, client: c.stats };
      // ホストがメニューに戻ると、クライアントも戻る
      await H.page.evaluate(() => openMainMenu());
      await pause(400); await run(12);
      out.left = await C.page.evaluate(() => ({ screen: gameModeState.screen, active: netMatch.active }));
      out.errors = H.errors.concat(C.errors);
    } catch (e) {
      out.fail = e.message;
      out.status = { h: await H.page.textContent('#netStatus').catch(() => ''), c: await C.page.textContent('#netStatus').catch(() => '') };
      out.errors = H.errors.concat(C.errors);
    }
    await H.ctx.close(); await C.ctx.close();
    check('対人VS: メニューの「対人VS」からホストの招待QR → 参加の返事QR で接続し、準備完了の画面（ホストは開始ボタン、参加側は待機）', out.ready && out.ready.hostBtn && out.ready.clientWait && /テスト/.test(out.ready.peer) && out.offerSvg, out);
    check('対人VS: 対戦開始で両方が 1VS1 を始め、配置が一致する（参加側の自機＝ホストのライバル機、AI は止める）', out.lobbyClosed && out.placeOk, out.start);
    check('対人VS: 市街地の天候はホストに揃う（参加側の保存した選択は変えない）', out.weather && out.weather.w === 'DUSK' && out.weather.saved === null, out.weather);
    if (process.env.BM_VERBOSE) console.log('34:', JSON.stringify({ move: out.move, hp: out.hp, traffic: out.traffic, offerLen: out.offerLen }));
    const mv = out.move || {};
    check('対人VS: 参加側の操作（前ブースト）と向きがホストのライバル機に届き、止まったあとの位置が一致する（ステップ番号の対応・補間の遅れの自動調整）', mv.hostRivalMoved > 3 && mv.clientMoved > 3 && mv.agree < 2.5 && mv.agreeAfterStop < 0.3 && Number.isFinite(mv.tickOff) && mv.interpDelay >= 66 && mv.interpDelay <= 130 && mv.histLen > 100 && Math.abs(mv.yaw - 0.8) < 0.3, mv);
    const kn = out.knock || {}, sh = out.shift || {};
    check('対人VS: ホストでだけ起きた吹き飛びは速度ごと参加側へ届き、止まったあと位置が一致する（00287）', kn.clientMoved > 3 && kn.agree < 0.5, kn);
    check('対人VS: 処理落ちでステップ番号の対応がずれたら向きの便で直す（1 件の遅れでは動かさない）', sh.noShift === -10 && sh.shifted === -13, sh);
    const hp = out.hp || {};
    check('対人VS: HP はホストが決める（ホストの攻撃は参加側の自機に届き、参加側の当たりでは減らない）', hp.clientMe === 500 && hp.hostRival === 500 && hp.hostMe === 800 && hp.clientRival === 800, hp);
    check('対人VS: シールドもホストの値が参加側に届く（先にシールドが減り、割れた余りはアーマーに通らない）', out.hp0 && out.hp0.clientMe === 800 && out.hp0.hostRival === 800 && Math.abs(out.shield1.cMe - 100) < 3 && out.shield1.hRival === 100 && out.shield1.hMe === 400 && out.shield2.cMe === 0 && out.shield2.hRival === 0, { s1: out.shield1, s2: out.shield2, hp0: out.hp0 });
    check('対人VS: 撃破と再出撃もホストの合図で同期する', out.dead === true && out.respawn && out.respawn.clientAlive && out.respawn.hp === 800 && out.respawn.hostRivalAlive, out.respawn);
    const tr = out.traffic || { host: {}, client: {} };
    check('対人VS: 通信量（スナップショット 67バイト×20Hz、参加側は向きのパケットが主）', tr.host.snapOut > 0 && tr.host.bytesOut / tr.host.snapOut === 67 && tr.client.aimOut > 0 && tr.client.cmdOut >= 1, tr);
    check('対人VS: ホストがメニューに戻ると参加側もメニューに戻る・ページ例外なし', out.left && out.left.screen === 'MENU' && !out.left.active && out.errors && out.errors.length === 0, out);
  }

  // --- 35. パラメータエディタ（設定の開発者向けから開く）: 武器と機体の動きの数値をその場で変え、端末に保存し、表を書き出す ---
  if (want('35')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn'); await page.evaluate(() => window.__step(10));
    const a = await page.evaluate(() => {
      const shown = (id) => { const el = document.getElementById(id); return !!el && el.offsetParent !== null; };
      if (document.getElementById('hudTopRight').classList.contains('minimized')) document.getElementById('hudMinToggleBtn').click();
      document.getElementById('tuningBtn').click();
      const out = { hiddenBefore: !shown('paramEditorBtn') };
      document.getElementById('drawerTabDev').click();
      out.btnShown = shown('paramEditorBtn');
      document.getElementById('paramEditorBtn').click();
      const ov = document.getElementById('paramOverlay');
      out.open = getComputedStyle(ov).display !== 'none';
      const row = (key) => document.querySelector(`#paramList .param-row[data-key="${key}"]`);
      document.querySelector('#paramWeaponPick .param-wpn[data-code="AR"]').click();
      out.weaponRows = document.querySelectorAll('#paramList .param-row').length;
      out.weaponKeys = PARAM_WEAPON_KEYS.length;
      row('maxRange').querySelector('.param-step[data-dir="1"]').click();   // 150 → 160（刻み 10）
      const inp = row('totalDamage').querySelector('.param-input'); inp.value = '250'; inp.dispatchEvent(new Event('change'));
      out.ar = { maxRange: WEAPONS.AR.maxRange, totalDamage: WEAPONS.AR.totalDamage, changedRow: row('maxRange').classList.contains('changed') };
      // 最小射程を最大射程より大きくすると警告（値は入る）
      const mr = row('minRange').querySelector('.param-input'); mr.value = '999'; mr.dispatchEvent(new Event('change'));
      out.warn = row('minRange').classList.contains('warn');
      row('minRange').querySelector('.param-reset').click();
      out.minBack = WEAPONS.AR.minRange;
      // 機体の動き: 前ブーストの速さ 27.5 → 28.5（刻み 1）。タップの前ブーストに効く
      document.getElementById('paramTabMech').click();
      out.mechRows = document.querySelectorAll('#paramList .param-row').length;
      out.mechKeys = Object.keys(MECH_PARAMS_DEFAULTS).length;
      row('TAP_BOOST_SPEED').querySelector('.param-step[data-dir="1"]').click();
      out.tapSpeed = MECH_PARAMS.TAP_BOOST_SPEED;
      document.getElementById('paramCloseBtn').click();
      out.closed = getComputedStyle(ov).display === 'none';
      mech.vel.set(0, 0, 0); mech.state = 'NORMAL'; mech.boostGauge = 100; mech.overheated = false;
      execTap(mech, {});
      out.tapVel = Math.hypot(mech.vel.x, mech.vel.z) / getBoostThrustMultiplier(mech);
      out.saved = JSON.parse(localStorage.getItem('bm.paramOverrides.v1') || '{}');
      out.btnLabel = document.getElementById('paramEditorBtn').textContent;
      out.exportText = buildParamExport();
      return out;
    });
    await reloadKeepingStorage(page, 'bm.paramOverrides.v1');
    const b = await page.evaluate(() => {
      const out = { ls: localStorage.getItem('bm.paramOverrides.v1'), ar: WEAPONS.AR.maxRange, dmg: WEAPONS.AR.totalDamage, tap: MECH_PARAMS.TAP_BOOST_SPEED, bl: WEAPONS.BL.maxRange, btnLabel: document.getElementById('paramEditorBtn').textContent };
      // 対人VS のあいだは docs の表の値に戻し、エディタは変更不可。終わったら戻す
      paramEditorSetSuspended(true);
      openParamEditor();
      out.suspended = { ar: WEAPONS.AR.maxRange, tap: MECH_PARAMS.TAP_BOOST_SPEED, inputsDisabled: [...document.querySelectorAll('#paramList .param-input')].every((i) => i.disabled), note: !document.getElementById('paramNetNote').classList.contains('hidden') };
      paramEditorSetSuspended(false);
      out.resumed = { ar: WEAPONS.AR.maxRange, tap: MECH_PARAMS.TAP_BOOST_SPEED };
      document.getElementById('paramResetAllBtn').click();
      out.reset = { ar: WEAPONS.AR.maxRange, dmg: WEAPONS.AR.totalDamage, tap: MECH_PARAMS.TAP_BOOST_SPEED, saved: localStorage.getItem('bm.paramOverrides.v1'), export: buildParamExport() };
      closeParamEditor();
      return out;
    });
    check('パラメータエディタ: 設定の開発タブにボタンがあり、押すと開く', a.hiddenBefore && a.btnShown && a.open, a);
    check('パラメータエディタ: 武器の数値の項目がすべて並び、増減ボタンと入力で値がすぐ WEAPONS に入る', a.weaponRows === a.weaponKeys && a.weaponKeys >= 15 && a.ar.maxRange === 160 && a.ar.totalDamage === 250 && a.ar.changedRow, a.ar);
    check('パラメータエディタ: 最小射程 > 最大射程は警告し、↺ で初期値に戻る', a.warn && a.minBack === 5, a);
    check('パラメータエディタ: 機体の動きの項目がすべて並び、前ブーストの速さを変えるとタップの前ブーストに効く', a.mechRows === a.mechKeys && a.tapSpeed === 28.5 && Math.abs(a.tapVel - 28.5) < 0.01 && a.closed, a);
    check('パラメータエディタ: 差分だけを端末に保存し、ボタンに変更数を出す', JSON.stringify(a.saved) === JSON.stringify({ weapons: { AR: { maxRange: 160, totalDamage: 250 } }, mech: { TAP_BOOST_SPEED: 28.5 }, texts: {} }) && /3/.test(a.btnLabel), a.saved);
    check('パラメータエディタ: 書き出しは docs の表の形（変えた行だけ）と変更点の一覧', a.exportText.includes('| 最大射程（m） `maxRange` | 25 | 160 | 300 | 40 | 210 |') && a.exportText.includes('| 総ダメージ `totalDamage` | 500 | 250 | 300 | 400 | 500 |') && a.exportText.includes('| 前ブーストの速さ（m/秒） `TAP_BOOST_SPEED` | 28.5 |') && a.exportText.includes('- AR maxRange: 150 → 160') && !a.exportText.includes('minRange'), a.exportText);
    check('パラメータエディタ: 読み込み直しても保存した値が効く', b.ar === 160 && b.dmg === 250 && b.tap === 28.5 && b.bl === 25 && /3/.test(b.btnLabel), b);
    check('パラメータエディタ: 対人VS のあいだは docs の値で動き変更不可、終わると戻る', b.suspended.ar === 150 && b.suspended.tap === 27.5 && b.suspended.inputsDisabled && b.suspended.note && b.resumed.ar === 160 && b.resumed.tap === 28.5, b);
    check('パラメータエディタ: すべて初期値に戻すと docs の値になり、保存も空になる', b.reset.ar === 150 && b.reset.dmg === 200 && b.reset.tap === 27.5 && b.reset.saved === JSON.stringify({ weapons: {}, mech: {}, texts: {} }) && b.reset.export === '', b.reset);
    check('パラメータエディタ: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 36. 撃破から爆発まで: 噴射炎は止まらず消えていき、片膝から崩れ落ちて項垂れる。再出撃で元の姿勢に戻る ---
  if (want('36')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn');
    const r = await page.evaluate(() => {
      enemyAttackEnabled = false;
      window.__step(240);
      mech.pos.set(0, getGroundHeightAt(0, 42), 42); mech.vel.set(0, 0, 0); mech.yaw = 0;
      window.__step(30);
      execTap(mech, {}); window.__step(4);   // 前ブーストで噴いている最中に撃破
      const rig = playerRig;
      const out = { flameBefore: rig.flameMat.opacity };
      damagePlayer(5000, mech.pos.clone().add(new THREE.Vector3(0, 0, -5)), 5, new THREE.Vector3(0, 0, 1));
      window.__step(1);
      out.flame0 = rig.flameMat.opacity;
      window.__step(5);
      out.flame1 = rig.flameMat.opacity;   // 止まらずに弱まっていく
      window.__step(30);
      out.flame2 = rig.flameMat.opacity;
      window.__step(70);
      out.pose = { destroyed: mech.isDestroyed, wreck: mech.wreckTimer, pelvis: rig.pelvisGroup.position.y, head: rig.headGroup.rotation.x, torso: rig.torsoPivot.rotation.x,
        thighs: [rig.leftLeg.legPivot.rotation.x, rig.rightLeg.legPivot.rotation.x], shins: [rig.leftLeg.shinGroup.rotation.x, rig.rightLeg.shinGroup.rotation.x] };
      window.__step(400);   // 爆発 → 再出撃
      out.after = { destroyed: mech.isDestroyed, pelvis: rig.pelvisGroup.position.y, cover: isCoverActive(mech) || isStableBurstEngaged(mech), head: rig.headGroup.rotation.x, armZ: rig.leftArmGroup.rotation.z, kneelPose: !!rig.wreckFrom };
      // ライバル機（敵の残骸）も同じく崩れ落ちる
      setRivalSummoned(true); window.__step(30);
      const e = enemies.find((u) => u.kind === 'RIVAL');
      if (e) {
        e.mech.pos.set(10, getGroundHeightAt(10, 60), 60); e.mech.vel.set(0, 0, 0); window.__step(60);
        damageEnemy(e, 99999, getEnemyCoreCenter(e));
        window.__step(70);
        out.rival = { alive: e.alive, pelvis: e.rig.pelvisGroup.position.y, head: e.rig.headGroup.rotation.x };
      }
      return out;
    });
    check('撃破: 噴いていた噴射炎は撃破の瞬間に固まらず、消えていく', r.flameBefore > 0.05 && r.flame1 < r.flame0 && r.flame2 < 0.02, r);
    const p = r.pose;
    check('撃破: 爆発までのあいだ、片膝を突いて（腰が下がり、片方の腿は立ち片方のすねは寝る）項垂れる', p.destroyed && p.wreck > 0 && p.pelvis < 0.6 && p.head < -0.4 && p.torso < -0.4 && Math.max(...p.thighs) > 1.2 && Math.min(...p.shins) < -1.3, p);
    check('撃破: 再出撃すると通常の姿勢に戻る', !r.after.destroyed && (r.after.pelvis > 0.7 || r.after.cover) && r.after.head === 0 && r.after.armZ === 0 && !r.after.kneelPose, r.after);
    check('撃破: ライバル機の残骸も片膝を突いて項垂れる', r.rival && !r.rival.alive && r.rival.pelvis < 0.6 && r.rival.head < -0.4, r.rival);
    check('撃破の姿勢: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 37. 爆発のソニックブーム・マズルフラッシュ（衝撃力に比例・一瞬）・カタパルト射出の前方確認（塞がれていれば3回まで引き直す） ---
  if (want('37')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn');
    const r = await page.evaluate(() => {
      enemyAttackEnabled = false;
      window.__step(60);
      const out = {};
      // 爆発のソニックブーム: 炎の球より大きく広がり、約0.3秒で消える
      const c = new THREE.Vector3(0, 5, -20);
      spawnAreaExplosion(c, 6);
      const fx = areaExplosions[areaExplosions.length - 1];
      window.__step(1);
      out.boom0 = { visible: fx.boom.sp.visible, op: fx.boom.mat.opacity, size: fx.boom.sp.scale.x };
      window.__step(9);
      out.boom1 = { visible: fx.boom.sp.visible, size: fx.boom.sp.scale.x, fire: fx.outer.scale.x * 2 };
      window.__step(12);
      out.boom2 = { visible: fx.boom.sp.visible || fx.boomInner.sp.visible };
      // マズルフラッシュ: 衝撃力に比例して派手に（ATR > AR）、見えるのは一瞬
      const flashOf = (impact) => {
        window.__step(30);
        muzzleFlashPool.forEach((f) => { f.active = false; f.star.visible = false; f.tongue.visible = false; });
        const before = frictionSparks.length;
        spawnMuzzleFlash(new THREE.Vector3(0, 3, 0), new THREE.Vector3(0, 0, -1), impact);
        const act = muzzleFlashPool.filter((f) => f.active);
        const sp = frictionSparks.slice(before);
        const res = { sparks: sp.length, size: Math.max(...act.map((f) => f.size)), len: Math.max(...act.map((f) => f.len)), life: Math.max(...act.map((f) => f.maxLife)), noGravity: sp.every((p) => p.noGravity), vy0: sp.map((p) => p.vy) };
        window.__step(1);
        res.vyKept = sp.every((p, i) => p.life <= 0 || Math.abs(p.vy - res.vy0[i]) < 1e-6);
        let frames = 0;
        while (muzzleFlashPool.some((f) => f.active) && frames < 60) { window.__step(1); frames++; }
        // 1フレームにシミュレーションの刻みが2回あっても（処理落ち・30fps）、最初に描かれるフレームは最大の明るさで見える
        spawnMuzzleFlash(new THREE.Vector3(0, 3, 0), new THREE.Vector3(0, 0, -1), impact);
        updateParticlesAndEffects(SIM_DT); updateParticlesAndEffects(SIM_DT);
        const fl = muzzleFlashPool.find((f) => f.active);
        res.beforeRender = fl ? { op: fl.starMat.opacity / fxGain(MUZZLE_FLASH_GAIN), age: fl.age } : null;
        window.__step(4);
        res.frames = frames;
        return res;
      };
      out.ar = flashOf(WEAPONS.AR.impactForce);
      out.atr = flashOf(WEAPONS.ATR.impactForce);
      // 実際の射撃でも出る（武器の色の四角い粒ではなく、マズルフラッシュ）
      muzzleFlashPool.forEach((f) => { f.active = false; });
      const tgt = enemies.find((e) => e.alive && e.kind !== 'RIVAL');
      fireArmShot('RIGHT', WEAPONS.AR, tgt, mech);
      out.shotFlash = muzzleFlashPool.filter((f) => f.active).length;
      // 弾は芯・光・にじむ光の3層で、尾は加算合成で光る。爆発の炎は縁へなめらかに透明になる材質
      const pr = projectiles[projectiles.length - 1];
      out.bullet = { layers: pr.mesh.children.length, trailAdd: pr.trail.mat.blending === THREE.AdditiveBlending, trailOp: pr.trail.mat.opacity };
      spawnAreaExplosion(new THREE.Vector3(0, 5, -20), 5);
      const fx2 = areaExplosions[areaExplosions.length - 1];
      out.fireShader = ['outer', 'mid', 'core'].every((k) => fx2[k].isSprite && fx2[k].material.map && fx2[k].material.map.image.width === 128);
      // カタパルト: 最初の候補の道のり（着地後に滑る先まで）を塞ぐと引き直して、空いた位置から射出する
      obstacles.length = 0;
      const edge = ARENA_HALF - CATAPULT_EDGE_MARGIN;
      const wall = { x: 0, z: edge - 25, w: 12, h: 80, d: 4, baseY: 0, topY: 80, halfW: 6, halfD: 2, isWaistHigh: false };
      obstacles.push(wall);
      const m = { pos: new THREE.Vector3(), vel: new THREE.Vector3() };
      catapultLaunch(m, 0, 30);
      const plan = planCatapultLaunch(m.pos.x, m.pos.z, 0, 30);
      out.reroll = { attempts: m.catapultAttempts, x: m.pos.x, z: m.pos.z, clear: getCatapultClearDistance(plan), blocked: plan.blocked };
      // 塞がっていなければ1回目のまま
      obstacles.pop();
      catapultLaunch(m, 0, 30);
      out.noBlock = { attempts: m.catapultAttempts, x: m.pos.x };
      // どこから出しても塞がれていれば、16回（最初＋引き直し15回）試して一番遠くまで空いている候補
      const big = { x: 0, z: 0, w: 2000, h: 200, d: 2000, baseY: 0, topY: 200, halfW: edge - 10, halfD: edge - 10, isWaistHigh: false };
      obstacles.push(big);
      catapultLaunch(m, 0, 30);
      out.allBlocked = { attempts: m.catapultAttempts };
      obstacles.pop();
      return out;
    });
    check('爆発: ソニックブームの輪が炎の球より大きく広がり、約0.3秒で消える', r.boom0.visible && r.boom0.op > 0.8 && r.boom1.visible && r.boom1.size > r.boom1.fire && r.boom1.size > r.boom0.size && !r.boom2.visible, r);
    check('マズルフラッシュ: 衝撃力に比例して派手（ATR は AR より光芒・炎の舌が大きく、光の筋も多い）', r.atr.size > r.ar.size * 1.3 && r.atr.len > r.ar.len * 1.3 && r.atr.sparks > r.ar.sparks, { ar: r.ar, atr: r.atr });
    check('マズルフラッシュ: 処理落ちで刻みが2回あっても、描かれる前に消えず最大の明るさで出る', r.ar.beforeRender && r.ar.beforeRender.op === 1 && r.ar.beforeRender.age === 0 && r.atr.beforeRender && r.atr.beforeRender.op === 1, { ar: r.ar.beforeRender, atr: r.atr.beforeRender });
    check('マズルフラッシュ: 見えるのは一瞬（最初に描かれてから AR 2フレーム・ATR 3フレーム以内）・光の筋は重力で落ちない', r.ar.frames <= 3 && r.atr.frames <= 4 && r.ar.noGravity && r.atr.noGravity && r.ar.vyKept && r.atr.vyKept, { ar: r.ar, atr: r.atr });
    check('マズルフラッシュ: 実際の射撃で出る', r.shotFlash >= 1, r.shotFlash);
    check('弾: 芯・光・にじむ光の3層、尾は加算合成で光る（不透明度 0.5 以上）', r.bullet.layers === 3 && r.bullet.trailAdd && r.bullet.trailOp >= 0.5, r.bullet);
    check('爆発: 炎の球は縁へなめらかに透明になる材質（3層とも）', r.fireShader === true, r.fireShader);
    check('カタパルト: 滑り終わるまでの道のりが塞がれていれば射出位置を引き直し、空いた位置から射出する', r.reroll.attempts > 1 && r.reroll.attempts <= 16 && !r.reroll.blocked && r.reroll.clear > 120 && Math.abs(r.reroll.x) > 1, r.reroll);
    check('カタパルト: 塞がれていなければ1回目の位置のまま（引き直さない）', r.noBlock.attempts === 1 && Math.abs(r.noBlock.x) < 1e-6, r.noBlock);
    check('カタパルト: 全部塞がれていても引き直しは15回まで（候補は16）', r.allBlocked.attempts === 16, r.allBlocked);
    check('爆発・マズルフラッシュ・カタパルト: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 38. 爆発の光: 常設の点光源（2個・影なし）が一瞬強く光って冷めながら消える。地面の光の円。開発タブで OFF にできる ---
  if (want('38')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn');
    const r = await page.evaluate(() => {
      enemyAttackEnabled = false;
      window.__step(30);
      const countLights = () => { let n = 0; scene.traverse((o) => { if (o.isPointLight) n++; }); return n; };
      const out = { lightsBefore: countLights(), shadows: explosionLights.every((e) => !e.light.castShadow) };
      const c = new THREE.Vector3(mech.pos.x, mech.pos.y + 2, mech.pos.z - 25);
      spawnAreaExplosion(c, 7);
      const fx = areaExplosions[areaExplosions.length - 1];
      window.__step(3);
      const el = explosionLights.find((e) => e.active);
      out.peak = el ? { intensity: el.light.intensity, g: el.light.color.g, dist: el.light.distance } : null;
      out.glow = fx.glow ? { visible: fx.glow.visible, op: fx.glowMat.opacity } : null;
      window.__step(18);
      out.mid = el ? { intensity: el.light.intensity, g: el.light.color.g } : null;
      window.__step(30);
      out.end = el ? { active: el.active, intensity: el.light.intensity } : null;
      out.lightsAfter = countLights();
      // 3つ同時でも光源は2個のまま（一番古いものを使い回す）
      for (let i = 0; i < 3; i++) spawnAreaExplosion(c.clone().add(new THREE.Vector3(i * 10, 0, 0)), 6);
      window.__step(1);
      out.multi = { active: explosionLights.filter((e) => e.active).length, lights: countLights() };
      window.__step(60);
      // 開発タブの「爆発の光」で OFF → 光源を外し、爆発しても光らない。設定は保存
      document.getElementById('explosionLightBtn').click();
      out.off = { lights: countLights(), label: document.getElementById('explosionLightBtn').textContent, saved: localStorage.getItem('bm.explosionLight.v1') };
      spawnAreaExplosion(c, 7); window.__step(3);
      out.off.active = explosionLights.filter((e) => e.active).length;
      document.getElementById('explosionLightBtn').click();
      out.on = { lights: countLights(), label: document.getElementById('explosionLightBtn').textContent };
      return out;
    });
    check('爆発の光: 光源は最初から2個置いてあり（影なし）、爆発しても数は変わらない', r.lightsBefore === 2 && r.lightsAfter === 2 && r.shadows && r.multi.lights === 2 && r.multi.active === 2, r);
    check('爆発の光: 一瞬で強く光り（白熱）、冷めて赤橙になりながら約0.6秒で消える', r.peak && r.peak.intensity > 2 && r.peak.g > 0.8 && r.mid.intensity < r.peak.intensity && r.mid.g < r.peak.g && r.end && !r.end.active && r.end.intensity === 0, r);
    check('爆発の光: 地面に光の円が出る', r.glow && r.glow.visible && r.glow.op > 0.2, r.glow);
    check('爆発の光: 開発タブで OFF にすると光源を外して光らない（保存）、ON で戻る', r.off.lights === 0 && r.off.active === 0 && r.off.saved === 'off' && /OFF/.test(r.off.label) && r.on.lights === 2 && /ON/.test(r.on.label), r);
    check('爆発の光: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 39. 自機以外（ライバル機・対人VS の相手）の ATR は着弾で爆発し、GR は放物線の榴弾になる（自機に範囲ダメージ）。炎の球はカメラ側に寄せて描く ---
  if (want('39')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn');
    const r = await page.evaluate(() => {
      enemyAttackEnabled = false;
      window.__step(60);
      mech.pos.set(0, getGroundHeightAt(0, 62), 62); mech.vel.set(0, 0, 0); window.__step(10);
      const out = {};
      // 相手の ATR 弾（自機の弾ではない）: 自機に当たると爆発し、範囲ダメージ
      const hp0 = mech.hp, ex0 = areaExplosions.length;
      const from = new THREE.Vector3(mech.pos.x, mech.pos.y + TORSO_CORE_Y, mech.pos.z - 15);
      spawnProjectile(from, new THREE.Vector3(0, 0, 1), WEAPONS.ATR.bulletSpeed, WEAPONS.ATR.totalDamage, WEAPONS.ATR.color, false, from, WEAPONS.ATR.impactForce, WEAPONS.ATR.maxRange);
      out.atrHeavy = projectiles[projectiles.length - 1].isHeavyBlast;
      window.__step(20);
      out.atr = { explosions: areaExplosions.length - ex0, dmg: hp0 - mech.hp };
      // 相手の GR: 自機を狙う榴弾（危険域の表示つき）として飛び、爆発で自機にダメージ
      mech.hp = mech.maxHp;
      window.__step(60);   // 前の爆発が消えるのを待つ
      const rival = { isLocal: false, pos: new THREE.Vector3(0, mech.pos.y, 30), yaw: 0, equippedArms: { LEFT: 'GR', RIGHT: 'AR' }, cover: null };
      const g0 = activeGrenades.length;
      spawnPlayerGrenade(WEAPONS.GR, playerAsTarget, rival);
      const g = activeGrenades[activeGrenades.length - 1];
      out.gr = { spawned: activeGrenades.length - g0, hostile: g && g.isPlayerGrenade === false, marker: Boolean(g && g.marker), dmgSpec: g && g.damage };
      const ex1 = areaExplosions.length, hp1 = mech.hp;
      window.__step(Math.ceil(ENEMY_GRENADE_SPEC.flightTime * 60) + 5);
      out.gr.explosions = areaExplosions.length - ex1;
      out.gr.dmg = hp1 - mech.hp;
      // 炎の球は爆心からカメラの方向へ寄せて描く（手前の機体などに隠れない）
      spawnAreaExplosion(new THREE.Vector3(0, 3, 0), 6);
      const fx = areaExplosions[areaExplosions.length - 1];
      window.__step(4);
      const toCam = camera.position.clone().sub(fx.group.position).normalize();
      const off = fx.outer.position.clone();
      out.fire = { off: +off.length().toFixed(2), dot: +off.clone().normalize().dot(toCam).toFixed(3) };
      return out;
    });
    check('相手の ATR 弾は着弾で爆発し、自機に範囲ダメージ（以前は爆発しなかった）', r.atrHeavy && r.atr.explosions >= 1 && r.atr.dmg > 0, r.atr);
    check('相手の GR は自機を狙う榴弾（危険域の表示つき）になり、爆発して自機にダメージ', r.gr.spawned === 1 && r.gr.hostile && r.gr.marker && r.gr.explosions >= 1 && r.gr.dmg > 0, r.gr);
    check('爆発の炎の球はカメラの方向へ寄せて描く', r.fire.off > 1 && r.fire.dot > 0.99, r.fire);
    check('相手の ATR・GR: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 40. 対人VS: 射撃は撃った端末が決めて送り、相手の端末で同じ位置・向き・着弾点で撃ち直す（榴弾の着弾の時刻と場所が揃う） ---
  if (want('40')) {
    const H = await openPage(browser), C = await openPage(browser, { rndSeed: 777 });
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const run = async (frames) => { for (let i = 0; i < frames; i += 6) { await H.page.evaluate(() => window.__step(6)); await C.page.evaluate(() => window.__step(6)); await pause(12); } };
    const out = {};
    try {
      await H.page.click('#menuNetVsBtn'); await H.page.click('#netHostBtn');
      await H.page.waitForFunction(() => document.getElementById('netOfferQr').dataset.code, null, { timeout: 20000, polling: 100 });
      const offer = await H.page.evaluate(() => document.getElementById('netOfferQr').dataset.code);
      await C.page.click('#menuNetVsBtn'); await C.page.click('#netJoinBtn');
      await C.page.waitForFunction(() => !document.querySelector('[data-net-panel="scan"]').hidden, null, { timeout: 20000, polling: 100 });
      await C.page.evaluate((t) => netDeliverScan(t), offer);
      await C.page.waitForFunction(() => document.getElementById('netAnswerQr').dataset.code, null, { timeout: 20000, polling: 100 });
      const answer = await C.page.evaluate(() => document.getElementById('netAnswerQr').dataset.code);
      await H.page.click('#netScanAnswerBtn');
      await H.page.evaluate((t) => netDeliverScan(t), answer);
      await H.page.waitForFunction(() => !document.querySelector('[data-net-panel="ready"]').hidden, null, { timeout: 20000, polling: 100 });
      await pause(200);
      await H.page.click('#netStartBtn');
      await C.page.waitForFunction(() => netMatch.active && gameModeState.screen === 'PLAYING', null, { timeout: 10000, polling: 100 });
      await run(120);
      // ホストで2機を 90m 離して止める（GR の射程 40〜300m）。両方とも左腕 GR・右腕 AR にして、お互いをロックオン
      await H.page.evaluate(() => {
        const e = netMatch.rival, gy = (x, z) => getGroundHeightAt(x, z);
        mech.pos.set(45, gy(45, 60), 60); mech.vel.set(0, 0, 0); mech.yaw = 0;
        e.mech.pos.set(45, gy(45, -30), -30); e.mech.vel.set(0, 0, 0); e.mech.yaw = Math.PI;
      });
      await run(30);
      const hook = (pg) => pg.evaluate(() => {
        window.__log = { sentGren: [], gotGren: [], booms: [] };
        const sg = netSendGrenade; netSendGrenade = (w, s, i) => { window.__log.sentGren.push({ i: [i.x, i.y, i.z], t: performance.now() / 1000 }); return sg(w, s, i); };
        const rg = spawnMechHostileGrenade; spawnMechHostileGrenade = (w, t, sh, rp) => { const r = rg(w, t, sh, rp); const g = activeGrenades[activeGrenades.length - 1]; window.__log.gotGren.push({ i: [g.impactPos.x, g.impactPos.y, g.impactPos.z], lead: rp ? rp.lead : null, t: simTime }); return r; };
        const se = spawnAreaExplosion; spawnAreaExplosion = (c, r, o) => { window.__log.booms.push({ c: [c.x, c.z], t: performance.now() / 1000 }); return se(c, r, o); };
      });
      await hook(H.page); await hook(C.page);
      for (const pg of [H.page, C.page]) await pg.evaluate(() => { queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'GR' }); queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'AR' }); });
      await run(12);
      for (const pg of [H.page, C.page]) await pg.evaluate(() => resetLockState(netMatch.rival));
      await run(600);
      for (const pg of [H.page, C.page]) await pg.evaluate(() => { resetLockState(null); autoFire = false; });   // 撃つのをやめて、届いていない分を待つ
      await run(240);
      const get = (pg) => pg.evaluate(() => ({ log: window.__log, stats: netMatch.stats, rtt: netMatch.rttMs, off: netMatch.clockOffsetMs, hp: mech.hp, rivalHp: netMatch.rival.hp, pos: [mech.pos.x, mech.pos.y, mech.pos.z], rpos: [netMatch.rival.mech.pos.x, netMatch.rival.mech.pos.z] }));
      out.h = await get(H.page); out.c = await get(C.page);
      out.errors = H.errors.concat(C.errors);
    } catch (e) {
      out.fail = e.message;
      out.errors = H.errors.concat(C.errors);
    }
    await H.ctx.close(); await C.ctx.close();
    if (process.env.BM_VERBOSE) console.log('40:', JSON.stringify(out).slice(0, 1500));
    const same = (a, b) => a.length > 0 && a.length === b.length && a.every((x, k) => Math.hypot(x.i[0] - b[k].i[0], x.i[2] - b[k].i[2]) < 0.05);
    const h = out.h || { log: { sentGren: [], gotGren: [], booms: [] }, stats: {} }, c = out.c || { log: { sentGren: [], gotGren: [], booms: [] }, stats: {} };
    check('対人VS: 参加側の榴弾はホストでも同じ数・同じ着弾点で飛ぶ（ホストは自分では撃たず、届いた榴弾を撃ち直す）', same(c.log.sentGren, h.log.gotGren), { sent: c.log.sentGren, got: h.log.gotGren });
    check('対人VS: ホストの榴弾も参加側で同じ数・同じ着弾点で飛ぶ', same(h.log.sentGren, c.log.gotGren), { sent: h.log.sentGren, got: c.log.gotGren });
    const boomGap = (own, other) => own.log.sentGren.map((g) => { const a = own.log.booms.find((b) => Math.hypot(b.c[0] - g.i[0], b.c[1] - g.i[2]) < 0.5 && b.t >= g.t); const b2 = other.log.booms.find((b) => Math.hypot(b.c[0] - g.i[0], b.c[1] - g.i[2]) < 0.5 && b.t >= g.t); return a && b2 ? +((b2.t - own.off / 1000) - a.t).toFixed(3) : null; });
    out.gaps = { client: boomGap(c, h), host: boomGap(h, c) };
    check('対人VS: 撃ち直す榴弾は届くまでの時間だけ先に進め、着弾の時刻が両端末でほぼ揃う（ずれ 0.05 秒以内。テストは 2 ページを 6 フレームずつ交互に進めるので、実機より通信の遅れが不揃い）', c.rtt > 0 && h.rtt > 0 && h.log.gotGren.every((g) => g.lead >= 0 && g.lead <= 0.15) && [...out.gaps.client, ...out.gaps.host].every((d) => d !== null && Math.abs(d) <= 0.05), { gaps: out.gaps, leads: h.log.gotGren.map((g) => g.lead) });
    check('対人VS: 弾（AR）も撃った端末の分だけ相手で撃ち直す（送った数 = 届いた数）', h.stats.shotOut > h.log.sentGren.length && c.stats.shotOut > c.log.sentGren.length && h.stats.shotOut === c.stats.shotIn && c.stats.shotOut === h.stats.shotIn, { h: h.stats, c: c.stats });
    check('対人VS: HP はホストが決める（両端末の HP が一致）', Math.abs(h.hp - c.rivalHp) < 1 && Math.abs(c.hp - h.rivalHp) < 1, { h: [h.hp, h.rivalHp], c: [c.hp, c.rivalHp] });
    check('対人VS（GR・ATR）: ページ例外なし', !out.fail && out.errors && out.errors.length === 0, out);
  }

  // --- 48. 対人VS の通信ログ: ホストが選ぶと両端末で記録し、LOG ボタンで過去30秒の両端末のログをコピー（画面には出さない） ---
  if (want('48')) {
    const H = await openPage(browser), C = await openPage(browser, { rndSeed: 778 });
    for (const p of [H, C]) await p.page.evaluate(() => { autoFire = false; Object.defineProperty(lockSystem, "manualUnlockCooldown", { get: () => 1e9, set: () => {} }); });   // 実寸の機体は腰高の遮蔽物越しに狙い・撃てるので、自動の射撃とロックオンを止めておく
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const run = async (frames) => { for (let i = 0; i < frames; i += 6) { await H.page.evaluate(() => window.__step(6)); await C.page.evaluate(() => window.__step(6)); await pause(12); } };
    const out = {};
    try {
      await H.page.click('#menuNetVsBtn'); await H.page.click('#netHostBtn');
      await H.page.waitForFunction(() => document.getElementById('netOfferQr').dataset.code, null, { timeout: 20000, polling: 100 });
      const offer = await H.page.evaluate(() => document.getElementById('netOfferQr').dataset.code);
      await C.page.click('#menuNetVsBtn'); await C.page.click('#netJoinBtn');
      await C.page.waitForFunction(() => !document.querySelector('[data-net-panel="scan"]').hidden, null, { timeout: 20000, polling: 100 });
      await C.page.evaluate((t) => netDeliverScan(t), offer);
      await C.page.waitForFunction(() => document.getElementById('netAnswerQr').dataset.code, null, { timeout: 20000, polling: 100 });
      const answer = await C.page.evaluate(() => document.getElementById('netAnswerQr').dataset.code);
      await H.page.click('#netScanAnswerBtn');
      await H.page.evaluate((t) => netDeliverScan(t), answer);
      await H.page.waitForFunction(() => !document.querySelector('[data-net-panel="ready"]').hidden, null, { timeout: 20000, polling: 100 });
      await pause(200);
      out.lobby = await H.page.evaluate(() => ({ hostToggle: !document.getElementById('netLogToggleBtn').hidden, label0: document.getElementById('netLogToggleBtn').textContent }));
      out.lobby.clientToggle = await C.page.evaluate(() => !document.getElementById('netLogToggleBtn').hidden);
      await H.page.click('#netLogToggleBtn');
      out.lobby.label1 = await H.page.evaluate(() => document.getElementById('netLogToggleBtn').textContent);
      await H.page.click('#netStartBtn');
      await C.page.waitForFunction(() => netMatch.active && gameModeState.screen === 'PLAYING', null, { timeout: 10000, polling: 100 });
      await run(90);
      // 参加側で操作（ホストで実行される）・ホストで被弾
      await C.page.evaluate(() => { queueMechCommand(mech, { type: 'TAP' }); });
      await run(30);
      await H.page.evaluate(() => damagePlayer(10, mech.pos.clone()));
      await run(60);
      // 相手の行動のエフェクト（00222）: ホストの自機のブースト（ドンッ・噴射炎）→ 参加側の相手機に出る。
      // 参加側の自機のブースト → ホストの相手機に出る。ホストの安定射撃モード → 参加側でアンカー。ホストの衝突 → 参加側に破壊エフェクト
      await H.page.evaluate(() => { mech.pos.set(30, getGroundHeightAt(30, 60), 60); mech.vel.set(0, 0, 0); });
      await run(12);
      await H.page.evaluate(() => { window.__kick0 = netMatch.rival.mech.thrusterKickSerial || 0; queueMechCommand(mech, { type: 'TAP' }); });
      await C.page.evaluate(() => { window.__fl = 0; window.__kickSeen = 0; const f = () => { const m = netMatch.rival.mech; window.__fl = Math.max(window.__fl, netMatch.rival.rig.flameMat.opacity); window.__kickSeen = Math.max(window.__kickSeen, m.thrusterKick || 0); }; window.__fxHook = f; });
      for (let i = 0; i < 8; i++) { await run(6); await C.page.evaluate(() => window.__fxHook()); }
      out.fx = await C.page.evaluate(() => ({ flame: +window.__fl.toFixed(2), kick: +window.__kickSeen.toFixed(2) }));
      await C.page.evaluate(() => { queueMechCommand(mech, { type: 'TAP' }); });
      let hostFlame = 0;
      for (let i = 0; i < 8; i++) { await run(6); hostFlame = Math.max(hostFlame, await H.page.evaluate(() => netMatch.rival.rig.flameMat.opacity)); }
      out.fx.hostFlame = +hostFlame.toFixed(2);
      await run(60);
      // ホストで安定射撃モード（長押し）→ 参加側の相手機に打ち込み・アンカー
      for (let i = 0; i < 40; i++) { await H.page.evaluate((i) => { mech.vel.set(0, 0, 0); queueMechCommand(mech, { type: 'RETRO', initial: i === 0 }); window.__step(1); }, i); if (i % 6 === 5) await C.page.evaluate(() => window.__step(6)); }
      await run(30);
      out.fx.stable = await C.page.evaluate(() => ({ phase: netMatch.rival.mech.stableBurst.phase, anchor: +getAnchorVisual(netMatch.rival.mech).toFixed(2), mirror: !!netMatch.rival.mech.netMirror }));
      await H.page.evaluate(() => queueMechCommand(mech, { type: 'TAP' }));
      await run(30);
      // ホストの衝突 → 参加側に破壊エフェクト（届いた数）
      await C.page.evaluate(() => { window.__crashFx = 0; const o = spawnCrashEffect; spawnCrashEffect = (...a) => { window.__crashFx++; return o(...a); }; });
      await H.page.evaluate(() => { mech.crashExt = null; const c = crashExtOf(mech); c.x = 20; c.z = 0; mech.vel.set(20, 0, 0); noteCrashContact(mech, -1, 0, 20, mech.pos.x + 1, mech.pos.y + 1, mech.pos.z); mech.hp = mech.maxHp; });
      await run(18);
      out.fx.crash = await C.page.evaluate(() => window.__crashFx);
      // 参加側の機体の HP が 1 未満の小数で生きているとき、参加側で 0 と出さない（00221）
      await H.page.evaluate(() => { netMatch.rival.hp = 0.4; });
      await run(18);
      out.tinyHp = await C.page.evaluate(() => ({ hp: mech.hp, dead: mech.isDestroyed, pct: document.getElementById('armorArcPct') ? document.getElementById('armorArcPct').textContent : null }));
      await H.page.evaluate(() => { netMatch.rival.hp = netMatch.rival.maxHp; });
      await run(6);
      // シールドが割れたときのパルス: ホストが割れる → 参加側の自機が巻き込まれる。演出は両方、ダメージと吹き飛びはホストから届く
      await H.page.evaluate(() => { const y = getGroundHeightAt(60, 60), o = netMatch.rival.mech; for (const m of [mech, o]) { m.vel.set(0, 0, 0); m.dropLocked = false; m.shieldPulse = 0; } mech.pos.set(60, y, 60); o.pos.set(62.6, y, 60); });
      await run(48);
      const at = (pg) => pg.evaluate(() => ({ x: mech.pos.x, z: mech.pos.z, sh: mech.shield, rs: netMatch.rival.mech.shield, rx: netMatch.rival.pos.x }));
      const p0 = await at(C.page), q0 = await at(H.page);
      await C.page.evaluate(() => { mechSound.log = []; });
      await H.page.evaluate(() => { mech.shield = 5; damagePlayer(50, null, 0, new THREE.Vector3(0, 0, 1), null, 'crash'); });
      await run(120);
      const p1 = await at(C.page), q1 = await at(H.page);
      out.pulse = { client: +(p1.x - p0.x).toFixed(2), host: +(q1.rx - q0.rx).toFixed(2), gap: +Math.abs(p1.x - q1.rx).toFixed(3), dmg: +(q0.rs - q1.rs).toFixed(1), fx: await C.page.evaluate(() => mechSound.log.filter((e) => e[0] === 'shieldPulse').length), p0, q0 };
      const get = (pg) => pg.evaluate(() => {
        const btn = document.getElementById('netLogCopyBtn');
        const text = buildNetLogText();
        return { on: netLog.on, btn: !btn.hidden && getComputedStyle(btn).display !== 'none', own: netLog.own.length, peer: netLog.peer.length, text, logInDom: document.body.innerText.includes('BM NETLOG') };
      });
      out.h = await get(H.page); out.c = await get(C.page);
      // ボタンを押すとクリップボードへ（検証環境ではコピーできないことがあるので、作ったテキストと通知を見る）
      out.copied = await C.page.evaluate(() => { const t = copyNetLog(); return t.length; });
      // 決着すると、結果画面にコピーのボタンが出る。時間がたっても、相手が抜けても、終わりの30秒がそのまま残る
      await H.page.evaluate(() => { vsMatch.seats[0].score += 100; vsMatch.left = 0.1; });
      for (let i = 0; i < 60 && !(await C.page.evaluate(() => vsMatch.resultOpen)); i++) await run(6);
      await pause(300);
      const res = (pg) => pg.evaluate(() => { const b = document.getElementById('vsNetLogBtn'); return { open: vsMatch.resultOpen, btn: b.offsetWidth > 100, top: !document.getElementById('netLogCopyBtn').hidden, on: netLog.on, own: netLog.own.length, peer: netLog.peer.length, by: buildNetLogText().split('\n')[0].split(' by ')[1] }; });
      out.res = [await res(H.page), await res(C.page)]; await H.page.screenshot({ path: '/tmp/vslog.png' });
      await pause(1200); await run(60); await H.page.evaluate(() => { netEndByPeer('x'); });
      out.res2 = await res(H.page);
      out.resCopy = await H.page.evaluate(async () => { const b = document.getElementById('vsNetLogBtn'), t = b.textContent; b.click(); for (let i = 0; i < 40 && b.textContent === t; i++) await new Promise((q) => setTimeout(q, 50)); return [t, b.textContent]; });
      out.resAi = await H.page.evaluate(() => { openMainMenu(); vsLength = 120; startVsAi(); __step(60); vsMatch.seats[0].score = 100; vsMatch.left = 0.1; for (let i = 0; i < 400 && !vsMatch.resultOpen; i++) __step(1); return [vsMatch.resultOpen, document.getElementById('vsNetLogBtn').hidden]; });
      // 試合を抜けると記録をやめてボタンを隠す
      await H.page.evaluate(() => openMainMenu());
      await run(30);
      out.after = await H.page.evaluate(() => ({ on: netLog.on, btn: !document.getElementById('netLogCopyBtn').hidden }));
      out.errors = H.errors.concat(C.errors);
    } catch (e) { out.fail = e.message; out.errors = H.errors.concat(C.errors); }
    check('対人VS: シールドのパルスが参加側にも出て、両端末で同じだけ飛ぶ', !out.fail && out.pulse.fx === 1 && out.pulse.host > 3 && out.pulse.host < 5 && Math.abs(out.pulse.client - out.pulse.host) < 0.3 && out.pulse.gap < 0.1, out.fail || out.pulse);
    await H.ctx.close(); await C.ctx.close();
    if (process.env.BM_VERBOSE && out.h) console.log('48:', out.h.text.split('\n').slice(0, 40).join('\n'), '\n...\n', out.h.text.split('\n').filter((l) => / [HC] [XQDPEKWY] /.test(l)).slice(0, 20).join('\n'));
    const lines = (x) => (x && x.text ? x.text.split('\n') : []);
    const has = (x, re) => lines(x).some((l) => re.test(l));
    const hl = lines(out.h);
    const body = hl.slice(hl.indexOf('---') + 1);
    const times = body.map((l) => parseFloat(l));
    check('通信ログ: 「記録する」はホストだけが選べる（ロビーの準備完了の画面）', out.lobby && out.lobby.hostToggle && !out.lobby.clientToggle && /OFF/.test(out.lobby.label0) && /ON/.test(out.lobby.label1), out.lobby);
    check('通信ログ: 試合中は両端末で記録し、LOG ボタンだけ出す（ログの中身は画面に出さない）', out.h && out.h.on && out.c.on && out.h.btn && out.c.btn && !out.h.logInDom && !out.c.logInDom && out.h.own > 100 && out.h.peer > 100 && out.c.peer > 100, out.h && { h: [out.h.on, out.h.btn, out.h.own, out.h.peer], c: [out.c.on, out.c.btn, out.c.own, out.c.peer] });
    check('通信ログ: コピーする文は両端末（H・C）の送受信・操作・被弾・往復時間をホストの時計で時刻順に並べる', has(out.h, / H T snap /) && has(out.h, / C R snap /) && has(out.h, / C Q TAP/) && has(out.h, / H X O TAP/) && has(out.h, / H D S 10 /) && has(out.h, / C Y /) && /hostMs = clientMs \+ -?\d/.test(out.h.text) && times.every((t, i) => i === 0 || t >= times[i - 1]) && times[times.length - 1] <= 30000 && out.copied > 1000, { head: hl.slice(0, 7), n: body.length, last: times[times.length - 1] });
    check('対人VS: 相手の行動のエフェクトが出る（ブーストの噴射炎と「ドンッ」が両方向、安定射撃モードのアンカー、衝突の破壊エフェクト）', out.fx && out.fx.flame > 0.3 && out.fx.kick > 0.3 && out.fx.hostFlame > 0.3 && out.fx.stable.phase === 'ANCHORED' && out.fx.stable.anchor === 1 && out.fx.crash === 1, out.fx);
    check('対人VS: HP が 1 未満の小数で生きているとき、参加側で HP 0（0%）と出さない', out.tinyHp && out.tinyHp.hp >= 1 && !out.tinyHp.dead && out.tinyHp.pct !== '0%', out.tinyHp);
    check('通信ログ: 終わると結果画面にコピーのボタンが出て、時間がたっても相手が抜けても終わりの30秒が残る。対AI戦の結果には出ない', out.res && out.res.every((q) => q.open && q.btn && !q.top && !q.on && q.own > 100 && q.peer > 100) && out.res[0].by === 'host' && out.res[1].by === 'client' && out.res2.btn && out.res2.own === out.res[0].own && out.res2.peer === out.res[0].peer && out.res2.by === 'host' && out.resCopy[0] !== out.resCopy[1] && out.resAi[0] && out.resAi[1], [out.res, out.res2, out.resCopy, out.resAi, out.fail]);
    check('通信ログ: 試合を抜けると記録をやめ、LOG ボタンを隠す', out.after && !out.after.on && !out.after.btn, out.after);
    check('通信ログ: ページ例外なし', !out.fail && out.errors && out.errors.length === 0, out.fail || out.errors);
  }

  // --- 49. 対人VS: スマホのホストは「インターネット共有」か「同じWi-Fi」を選ぶ。共有は確認・注意喚起のあと手順とネットワーク名・パスワード・Wi-Fi の QR ---
  if (want('49')) {
    const { page, errors, ctx } = await openPage(browser, { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const panel = () => page.evaluate(() => { const p = [...document.querySelectorAll('#netOverlay [data-net-panel]')].find((e) => !e.hidden); return p ? p.dataset.netPanel : null; });
    const out = {};
    await page.click('#menuNetVsBtn'); await page.click('#netHostBtn');
    out.first = await panel();
    await page.click('#netModeHotspotBtn');
    out.confirm = await panel();
    out.warn = await page.evaluate(() => { const w = document.querySelector('[data-net-panel="hsconfirm"] .net-warn'); return w ? w.textContent : ''; });
    await page.click('#netHsAllowBtn');
    out.steps = await page.evaluate(() => document.getElementById('netHsSteps').textContent);
    await page.click('#netHsShowBtn');
    out.need = await page.evaluate(() => document.getElementById('netStatus').textContent);
    await page.fill('#netHsSsid', 'Naoki;iPhone'); await page.fill('#netHsPass', 'ab:cd"12');
    await page.click('#netHsPeekBtn');
    out.peek = await page.evaluate(() => document.getElementById('netHsPass').type);
    await page.click('#netHsShowBtn');
    out.afterShow = await page.evaluate(() => ({ type: document.getElementById('netHsPass').type, join: document.getElementById('netHsJoinDesc').textContent, trouble: document.getElementById('netHsTrouble').textContent }));
    out.card = await page.evaluate(() => {
      const svg = document.querySelector('#netHsQr svg');
      return { shown: !document.getElementById('netHsCard').hidden, ssid: document.getElementById('netHsSsidOut').textContent, passShown: document.getElementById('netHsCard').textContent.includes('ab:cd"12'), passType: document.getElementById('netHsPass').type, wifi: netWifiQrText('Naoki;iPhone', 'ab:cd"12'), svg: !!svg, saved: localStorage.getItem('bm.hotspotSsid.v1') };
    });
    out.card.formHidden = await page.evaluate(() => document.getElementById('netHsForm').hidden && getComputedStyle(document.getElementById('netHsForm')).display === 'none');
    out.card.label = await page.evaluate(() => document.querySelector('#netHsCard .net-hs-row span').textContent);
    out.card.modeLabel = await page.evaluate(() => document.getElementById('netModeHotspotBtn').textContent);
    // 「変更」で入力に戻る（名前はそのまま、パスワードは入れ直し）→ もう一度表示
    await page.click('#netHsEditBtn');
    out.card.edit = await page.evaluate(() => ({ form: !document.getElementById('netHsForm').hidden, card: document.getElementById('netHsCard').hidden, ssid: document.getElementById('netHsSsid').value, pass: document.getElementById('netHsPass').value }));
    await page.fill('#netHsPass', 'ab:cd"12'); await page.click('#netHsShowBtn');
    await page.click('#netHsNextBtn');
    out.next = await panel();
    out.passCleared = await page.evaluate(() => document.getElementById('netHsPass').value === '');
    // 同じWi-Fi はそのまま招待の QR
    await page.evaluate(() => { netShowPanel('choose'); BMNet.close(); });
    await page.click('#netHostBtn'); await page.click('#netModeWifiBtn');
    out.wifi = await panel();
    await ctx.close();
    check('対人VS: スマホのホストは最初につなぎ方（インターネット共有／同じWi-Fi）を選ぶ', out.first === 'hostmode' && out.wifi === 'offer', out);
    check('対人VS: インターネット共有は、オンにしてよいか確認し、パスワードが知られる注意を出してから手順を出す', out.confirm === 'hsconfirm' && /パスワード/.test(out.warn) && /インターネット共有/.test(out.steps) && out.need.length > 0, out);
    check('対人VS: 入力したネットワーク名を表示し（パスワードは画面に出さない）、Wi-Fi の QR（特殊文字は \\ で）を出す。名前だけ覚え、パスワードは次へで消す', out.card.shown && out.card.ssid === 'Naoki;iPhone' && !out.card.passShown && out.card.passType === 'password' && out.card.wifi === 'WIFI:T:WPA;S:Naoki\\;iPhone;P:ab\\:cd\\"12;;' && out.card.svg && out.card.saved === 'Naoki;iPhone' && out.card.formHidden && out.card.label === 'ネットワーク名（端末名）' && /アドホック接続/.test(out.card.modeLabel) && out.card.edit.form && out.card.edit.card && out.card.edit.ssid === 'Naoki;iPhone' && out.card.edit.pass === '' && out.next === 'offer' && out.passCleared, out.card);
    check('対人VS（00296）: パスワードは「入力を確かめる」で見られ、表示すると伏せ字に戻る。iPhone は共有の画面を開いたまま待つ案内と、失敗したときの見直し', out.peek === 'text' && out.afterShow.type === 'password' && /インターネット共有 の画面を開き/.test(out.afterShow.join) && /接続に失敗しました/.test(out.afterShow.trouble), { peek: out.peek, afterShow: out.afterShow });
    check('対人VS（つなぎ方）: ページ例外なし', errors.length === 0, errors);
  }

  // --- 41. 敵の名前は出さない・敵メサイア名称情報・-LOCK ON- / -TARGET NEUTRALIZED-・市街地の天候・3秒の再出撃待機と撃破者の表示 ---
  if (want('41')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn');
    const r = await page.evaluate(() => {
      enemyAttackEnabled = false;
      window.__step(60);
      const out = {};
      const labels = () => floatingLabels.map((l) => l.text);
      // ふつうの敵をロックオン: 名前は出さない、目標に -LOCK ON-（赤）
      const enemy = enemies.find((e) => e.alive && e.kind !== 'RIVAL');
      resetLockState(enemy); window.__step(2);
      actionToastBtn.click();      // 行動の通知は既定では出ないので、ON にして位置を見る
      // 位置: 距離は中央の円（半径 32px）の外縁のすぐ下、行動の通知は HUD を最小化していても出て、レティクルの上
      const rb = document.getElementById('reticleBox').getBoundingClientRect(), cy = rb.top + rb.height / 2;
      const tagR = document.getElementById('reticleTag').getBoundingClientRect(), toastR = document.getElementById('actionToast').getBoundingClientRect();
      out.pos = { tagTop: Math.round(tagR.top - cy), toastBottom: Math.round(cy - toastR.bottom), toastShown: getComputedStyle(document.getElementById('actionToast')).display !== 'none', minimized: document.getElementById('hudTopRight').classList.contains('minimized') };
      out.lock = { tagHidden: document.getElementById('reticleTag').classList.contains('hidden'), tag: document.getElementById('reticleTag').textContent, stage: document.getElementById('lockStageLabel').textContent, labels: labels(), name: enemy.name };
      // 撃破: -TARGET NEUTRALIZED-（青緑）。DESTROYED! は出ない
      floatingLabels.length = 0;
      damageEnemy(enemy, 99999, getEnemyCoreCenter(enemy)); window.__step(1);
      out.kill = { labels: labels(), color: (floatingLabels.find((l) => /NEUTRALIZED/.test(l.text)) || {}).color };
      // メサイア（ライバル機）をロックオン: 敵メサイア名称情報を描く
      setRivalSummoned(true); window.__step(30);
      const rival = enemies.find((e) => e.kind === 'RIVAL');
      rival.mech.pos.set(mech.pos.x, mech.pos.y, mech.pos.z - 30); window.__step(2);
      let drawn = null;
      const orig = drawEnemyMessiahInfo;
      drawEnemyMessiahInfo = (c, e, ...a) => { drawn = e.profile ? { pilot: e.profile.pilot, mech: e.profile.mech, emblem: e.profile.emblem } : null; return orig(c, e, ...a); };
      resetLockState(rival); window.__step(2);
      out.messiah = { drawn, profile: rival.profile && { pilot: rival.profile.pilot, mech: rival.profile.mech } };
      drawEnemyMessiahInfo = orig;
      // ふつうの敵には出さない
      drawn = null;
      // 3秒の再出撃待機: メサイアに撃破されると、そのメサイアを正面から映して、パイロット・メサイア名・とどめの武器を出す
      rival.hp = rival.maxHp = 1e6;   // 自機の爆発に巻き込まれても、撃破者は残る（映す相手）
      mech.hp = 10;
      damagePlayer(500, rival.mech.pos.clone(), 0, null, { mech: rival.mech, weapon: 'ATR' });
      window.__step(1);
      const rv = document.getElementById('respawnView'), ki = document.getElementById('killerInfo');
      // 爆発（2秒）＋1秒までは出さない（ふだんのカメラで自機の爆発を見せる）
      out.pre = { shown: !rv.classList.contains('hidden'), killcam: document.body.classList.contains('killcam'), cam: isKillerCam() };
      window.__step(170);   // 2.85 秒: まだ出さない
      out.pre.at285 = !rv.classList.contains('hidden');
      window.__step(15);    // 3.1 秒: 出る
      out.respawn = {
        destroyed: mech.isDestroyed, shown: !rv.classList.contains('hidden'),
        title: rv.querySelector('.respawn-engage-title').textContent, count: document.getElementById('respawnCountdown').textContent,
        killer: !ki.classList.contains('hidden'), pilot: ki.querySelector('.killer-pilot').textContent, mech: ki.querySelector('.killer-mech').textContent,
        weapon: ki.querySelector('.killer-weapon').textContent, emblem: !!ki.querySelector('.killer-emblem svg'), atrName: WEAPONS.ATR.name
      };
      window.__step(60);    // 4.1 秒
      applyRespawnCameraBeforeRender();
      const camDist = camera.position.distanceTo(rival.mech.pos);
      const fwd = new THREE.Vector3(-Math.sin(rival.mech.yaw), 0, -Math.cos(rival.mech.yaw));
      const toCam = camera.position.clone().sub(rival.mech.pos).setY(0).normalize();
      camera.updateMatrixWorld();
      const bb = new THREE.Box3().setFromObject(rival.rig.root);
      const proj = (y) => new THREE.Vector3((bb.min.x + bb.max.x) / 2, y, (bb.min.z + bb.max.z) / 2).project(camera).y;
      const toPx = (ndc) => (1 - ndc) / 2 * innerHeight;
      const topPx = toPx(proj(bb.max.y)), botPx = toPx(proj(bb.min.y));
      restoreRespawnCameraAfterRender();
      const cd = document.getElementById('respawnCountdown').getBoundingClientRect(), kr = ki.getBoundingClientRect(), tr = rv.querySelector('.respawn-engage-title').getBoundingClientRect(), toastR3 = document.getElementById('actionToast').getBoundingClientRect();
      out.respawn.cam = { topPx: Math.round(topPx), botPx: Math.round(botPx), countBottom: Math.round(cd.bottom), toastBottom: Math.round(toastR3.bottom), countW: Math.round(cd.width), titleW: Math.round(tr.width), killerTop: Math.round(kr.top), midPx: Math.round((topPx + botPx) / 2), dist: +camDist.toFixed(2), front: +fwd.dot(toCam).toFixed(2), count1s: document.getElementById('respawnCountdown').textContent };
      // 撃破者カメラと撃破者のあいだの障害物は半透明になる
      const v = getRespawnCamView();
      const mx = (v.pos.x + v.target.x) / 2, my = (v.pos.y + v.target.y) / 2, mz = (v.pos.z + v.target.z) / 2;
      const occ = { obs: null, minX: mx - 0.5, maxX: mx + 0.5, minY: my - 3, maxY: my + 3, minZ: mz - 0.5, maxZ: mz + 0.5, meshMat: new THREE.MeshStandardMaterial(), extraMats: [], trimMat: null, opacity: 1, isTransparent: false };
      occluders.push(occ);
      for (let n = 0; n < 20; n++) updateCameraOcclusion(1 / 60);
      out.respawn.occ = { opacity: +occ.opacity.toFixed(2), transparent: occ.meshMat.transparent };
      occluders.splice(occluders.indexOf(occ), 1);
      window.__step(95);    // 5.68 秒: まだ待機中
      out.respawn.at568 = mech.isDestroyed;
      window.__step(35);    // 6.27 秒: 再出撃
      out.respawn.after = { destroyed: mech.isDestroyed, shown: !rv.classList.contains('hidden') };
      // メサイア以外に撃破されたら、撃破者の表示は出さない（-ENGAGE READY- は出す）
      window.__step(60);
      mech.hp = 10; damagePlayer(500, mech.pos.clone()); window.__step(190);
      out.plain = { shown: !rv.classList.contains('hidden'), killer: !ki.classList.contains('hidden') };
      return out;
    });
    check('敵の名前は出さない（ロックの表示）・ロックオン中はレティクル下の距離を出さない（枠の下に同じ距離がある）・ロックオンした瞬間に目標へ -LOCK ON-', r.lock.tag === '' && r.lock.tagHidden && !r.lock.stage.includes(r.lock.name) && r.lock.labels.includes('-LOCK ON-'), r.lock);
    check('行動の通知は HUD 最小化中も出てレティクルの上（以前の距離の場所）', r.pos.toastShown && r.pos.minimized && r.pos.toastBottom >= 108 && r.pos.toastBottom <= 116, r.pos);
    check('撃破の表示は -TARGET NEUTRALIZED-（青緑）。DESTROYED! は出ない', r.kill.labels.includes('-TARGET NEUTRALIZED-') && !r.kill.labels.some((t) => /DESTROYED/.test(t)) && /45, 212, 191|2dd4bf/i.test(String(r.kill.color)), r.kill);
    check('メサイアをロックオンすると敵メサイア名称情報（エンブレム・パイロット名・メサイア名）を描く', r.messiah.drawn && r.messiah.drawn.pilot === r.messiah.profile.pilot && r.messiah.drawn.mech === r.messiah.profile.mech, r.messiah);
    check('撃破の画面は自機の爆発（2秒）から1秒たってから出る（それまではふだんのカメラ）', !r.pre.shown && !r.pre.killcam && !r.pre.cam && !r.pre.at285, r.pre);
    check('撃破の画面: -ENGAGE READY- と 03.00s からのカウントダウン', r.respawn.destroyed && r.respawn.shown && r.respawn.title === '-ENGAGE READY-' && /^02\.\d\ds$/.test(r.respawn.count) && /^01\.\d\ds$/.test(r.respawn.cam.count1s), r.respawn);
    check('メサイアに撃破されると、そのパイロット・メサイア名・エンブレム・とどめの武器名を出し、カメラはその機体の正面から映す', r.respawn.killer && r.respawn.pilot === r.messiah.profile.pilot && r.respawn.mech === r.messiah.profile.mech && r.respawn.emblem && r.respawn.weapon === r.respawn.atrName && r.respawn.cam.front > 0.5, r.respawn);
    check('縦画面: カウントダウンは行動の通知の上、数字は -ENGAGE READY- と同じ幅。機体は通知と撃破者の表示のあいだの真ん中に収まる', r.respawn.cam.countBottom <= r.respawn.cam.toastBottom - 20 && Math.abs(r.respawn.cam.countW - r.respawn.cam.titleW) <= 3 && r.respawn.cam.topPx >= r.respawn.cam.toastBottom && r.respawn.cam.botPx <= r.respawn.cam.killerTop && Math.abs(r.respawn.cam.midPx - (r.respawn.cam.toastBottom + r.respawn.cam.killerTop) / 2) < 30, r.respawn.cam);
    check('撃破者カメラと撃破者のあいだの障害物は半透明になる', r.respawn.occ.opacity < 0.5 && r.respawn.occ.transparent, r.respawn.occ);
    check('再出撃は撃破から 6 秒（爆発2秒＋1秒＋画面3秒。5.68 秒ではまだ待機、6.27 秒で再出撃し表示が消える）', r.respawn.at568 === true && r.respawn.after.destroyed === false && !r.respawn.after.shown, r.respawn);
    check('メサイア以外に撃破されたら撃破者の表示は出さない（-ENGAGE READY- は出す）', r.plain.shown && !r.plain.killer, r.plain);
    // 市街地の天候: メインメニューで 3 種から選べ、光・空・窓明かりが変わる（保存）
    const w = await page.evaluate(() => {
      openMainMenu();
      const row = document.getElementById('menuWeatherRow');
      const out = { arenaHidden: row.classList.contains('hidden') };
      switchBattleArea('VOXEL_CITY');
      out.cityShown = !row.classList.contains('hidden');
      out.btns = [...row.querySelectorAll('.menu-weather-btn')].map((b) => b.dataset.weather);
      const read = () => ({ bg: scene.background.getHex(), dir: +dirLight.intensity.toFixed(2), win: cityWindowMat.emissiveIntensity, zen: citySkyMat.uniforms.uZenith.value.getHex() });
      out.night = read();
      row.querySelector('[data-weather="DAY"]').click(); out.day = read();
      row.querySelector('[data-weather="DUSK"]').click(); out.dusk = read();
      out.active = row.querySelector('.menu-weather-btn.active').dataset.weather;
      out.saved = localStorage.getItem('bm.cityWeather.v1');
      return out;
    });
    check('市街地の天候: メインメニューで夜・夕方・昼の曇天を選べ（市街地のときだけ）、光・空・窓明かりが変わって保存される', w.arenaHidden && w.cityShown && w.btns.join() === 'NIGHT,DUSK,DAY' && w.day.bg !== w.night.bg && w.dusk.bg !== w.day.bg && w.day.win === 0 && w.night.win === 1 && w.day.zen !== w.night.zen && w.active === 'DUSK' && w.saved === 'DUSK', w);
    check('敵メサイア・再出撃・天候: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 94. ライバル機: 壁の向こうへは斬り込まない・撃破したあとは撃破者カメラの前で煽る ---
  if (want('94')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {};
      const duel = (seed) => { startMode('DUEL', { seed }); __step(5); autoFire = false; enemyAttackEnabled = true; const e = enemies.find((x) => x.mech); e.mech.equippedArms.RIGHT = 'NONE'; mech.hp = mech.maxHp = 1e5; return e; };
      const s0 = startMeleeAttack; let cuts = []; startMeleeAttack = (m, ...a) => { if (m !== mech) cuts.push(isMeleePathClear(m, playerAsTarget)); return s0(m, ...a); };
      const wall = { x: 60, z: 62, w: 8, h: 2.7, d: 2, baseY: 0, topY: 2.7, halfW: 4, halfD: 1, isWaistHigh: true };
      // 壁（2.7m）を挟んで 16m。壁ありでは道が塞がり、なければ空いている
      let e = duel(41); obstacles.push(wall); mech.pos.set(60, 0, 70); e.mech.pos.set(60, 0, 54); out.blocked = isMeleePathClear(e.mech, playerAsTarget);
      let first = null; e.mech.lock.lockedTarget = playerAsTarget;
      const q0 = queueMechCommand; queueMechCommand = (m, c) => { if (m === e.mech && c.type !== 'AIM' && !first) first = c; return q0(m, c); };
      e.mech.yaw = Math.PI; decideRivalMove(e, playerAsTarget, 16); out.first = first && [first.type, Math.abs(first.dx)]; first = null;
      for (let i = 0; i < 900; i++) __step(1);
      out.cuts = cuts.length; out.badCuts = cuts.filter((c) => !c).length;
      obstacles.splice(obstacles.indexOf(wall), 1);
      e = duel(42); mech.pos.set(60, 0, 70); e.mech.pos.set(60, 0, 54); out.open = isMeleePathClear(e.mech, playerAsTarget);
      startMeleeAttack = s0;
      // 撃破 → 煽る
      const cmds = []; queueMechCommand = (m, c) => { if (m === e.mech && !playerAsTarget.alive) cmds.push([+(respawnView.elapsed).toFixed(2), c.type === 'TAP' ? 'F' : c.dx ? 'S' : c.dy < 0 ? 'J' : 'B']); return q0(m, c); };
      e.mech.vel.set(0, 0, 0); e.decideTimer = 9; mech.hp = 10; damagePlayer(5000, e.mech.pos.clone(), 0, null, { mech: e.mech, weapon: 'BL' });
      const at = e.mech.pos.clone(); let far = 0, high = 0, still = 0, off = 0, offY = 0; const v = new THREE.Vector3();
      for (let i = 0; i < 355; i++) {
        __step(1); far = Math.max(far, Math.hypot(e.mech.pos.x - at.x, e.mech.pos.z - at.z)); if (!mech.isDestroyed) break;
        if (respawnView.elapsed < 3.05) continue;
        high = Math.max(high, e.mech.pos.y); if (e.mech.vel.length() < 1) still++;
        applyRespawnCameraBeforeRender(); camera.updateMatrixWorld(); v.copy(e.mech.pos); v.y += respawnView.lookUp; v.project(camera); off = Math.max(off, Math.abs(v.x)); offY = Math.max(offY, Math.abs(v.y - respawnView.band.ndcY)); restoreRespawnCameraAfterRender();
      }
      const cam = cmds.filter((c) => c[0] >= 3); out.taunt = { n: cam.length, kinds: [...new Set(cam.map((c) => c[1]))].sort().join(''), far: +far.toFixed(1), high: +high.toFixed(1), still, off: +off.toFixed(2), offY: +offY.toFixed(2), cmds: cmds.map((c) => c.join('')).join(' '), alive: e.alive };
      const n = cmds.length; __step(120); out.after = [mech.isDestroyed, e.taunt === null, cmds.length - n];
      queueMechCommand = q0; return out;
    });
    check('ライバル機: 間に壁があると斬り込まず、横へ回るか跳ぶ。道が空いていれば斬り込む', r.blocked === false && r.open === true && r.first && r.first[0] === 'FLICK' && r.cuts > 0 && r.badCuts === 0, r);
    check('ライバル機: 撃破したあと、撃破者カメラの前でジャンプと横のブーストを続ける', r.taunt.n >= 5 && r.taunt.kinds.includes('J') && r.taunt.kinds.includes('S') && r.taunt.high > 2 && r.taunt.still < 30 && r.taunt.far < 45 && r.taunt.alive, r.taunt);
    check('ライバル機: 煽っているあいだも画面の中に映り、再出撃すると煽りをやめる', r.taunt.off < 0.75 && r.taunt.offY < 0.5 && !r.after[0] && r.after[1] && r.after[2] === 0, r);
    check('ライバル機の煽り: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 42. パラメータエディタのテキスト: docs/texts.md の文言（ja / en）をその場で変え、端末に保存し、表を書き出す ---
  if (want('42')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn'); await page.evaluate(() => window.__step(10));
    const a = await page.evaluate(() => {
      openParamEditor();
      document.getElementById('paramTabTexts').click();
      const out = { tools: !document.getElementById('paramTextTools').classList.contains('hidden'), sections: document.querySelectorAll('#paramTextSection option').length - 1, secCount: BM_TEXT_SECTIONS.length };
      out.firstRows = document.querySelectorAll('#paramList .param-text-row').length;
      // 検索で「パラメータエディタ」のボタンの文言を探して変える（固定の文字はすぐ、ボタンの文字は作り直しで）
      const search = document.getElementById('paramTextSearch');
      paramEditorState.textQuery = 'common.close'; renderParamEditor();
      const row = (k) => document.querySelector(`#paramList .param-text-row[data-key="${k}"]`);
      const ta = (k, i) => row(k).querySelectorAll('.param-text-input')[i];
      out.found = !!row('common.close');
      const t = ta('common.close', 0); t.value = 'とじる'; t.dispatchEvent(new Event('input'));
      out.applied = { tx: tx('common.close'), dom: document.getElementById('paramCloseBtn').textContent, changed: row('common.close').classList.contains('changed') };
      // 改行入り・差し込みの検査（{n} を消すと警告）
      paramEditorState.textQuery = 'param.changed_count'; renderParamEditor();
      const c = ta('param.changed_count', 1); c.value = 'changed'; c.dispatchEvent(new Event('input'));
      out.warnVars = row('param.changed_count').classList.contains('warn');
      row('param.changed_count').querySelector('.param-reset').click();
      out.varsBack = { en: BM_TEXTS.en['param.changed_count'], warn: row('param.changed_count').classList.contains('warn'), saved: 'param.changed_count' in paramOverrides.texts };
      paramEditorState.textQuery = 'call.'; renderParamEditor();
      const callKey = document.querySelector('#paramList .param-text-row').dataset.key;
      const cta = ta(callKey, 0); cta.value = 'あ\nい\nう'; cta.dispatchEvent(new Event('input'));
      out.warnComms = row(callKey).classList.contains('warn');
      out.callKey = callKey;
      // 「変更したもの」で一覧
      paramEditorState.textQuery = ''; paramEditorState.textSection = '__changed__'; renderParamEditor();
      out.changedList = [...document.querySelectorAll('#paramList .param-text-row')].map((r) => r.dataset.key).sort();
      out.saved = JSON.parse(localStorage.getItem('bm.paramOverrides.v1') || '{}').texts;
      out.exportText = buildParamExport();
      out.btn = document.getElementById('paramEditorBtn').textContent;
      // 対人VS 中も文言は変えられる
      paramEditorSetSuspended(true);
      paramEditorState.textSection = '__changed__'; renderParamEditor();
      out.netEditable = [...document.querySelectorAll('#paramList .param-text-input')].every((i) => !i.disabled) && tx('common.close') === 'とじる';
      paramEditorSetSuspended(false);
      closeParamEditor();
      return out;
    });
    await reloadKeepingStorage(page, 'bm.paramOverrides.v1');
    const b = await page.evaluate((callKey) => {
      const out = { tx: tx('common.close'), dom: document.getElementById('paramCloseBtn').textContent, call: tx(callKey) };
      openParamEditor(); document.getElementById('paramTabTexts').click();
      paramEditorState.textSection = '__changed__'; renderParamEditor();
      document.getElementById('paramResetPageBtn').click();
      out.reset = { tx: tx('common.close'), dom: document.getElementById('paramCloseBtn').textContent, saved: JSON.parse(localStorage.getItem('bm.paramOverrides.v1')).texts, export: buildParamExport() };
      closeParamEditor();
      return out;
    }, a.callKey);
    check('テキスト編集: パラメータエディタにテキストのタブがあり、docs/texts.md の見出しごとに選べる', a.tools && a.sections === a.secCount && a.firstRows > 0, a);
    check('テキスト編集: 文言を変えるとすぐ tx() と画面の固定の文字に反映される', a.found && a.applied.tx === 'とじる' && a.applied.dom === 'とじる' && a.applied.changed, a.applied);
    check('テキスト編集: 差し込み {n} を消す・通話の行数を超えると警告、↺ で戻る', a.warnVars && a.warnComms && a.varsBack.en === '{n} changed' && !a.varsBack.warn && !a.varsBack.saved, a);
    check('テキスト編集: 差分だけを保存し、「変更したもの」に並び、ボタンに変更数', a.changedList.join() === ['common.close', a.callKey].sort().join() && a.saved['common.close'].ja === 'とじる' && !('en' in a.saved['common.close']) && /2/.test(a.btn), a);
    check('テキスト編集: 書き出しは docs/texts.md の形（見出しごと・改行は \\n）と変更点', a.exportText.includes('■ docs/texts.md「## 共通」') && a.exportText.includes('| common.close | とじる | Close |') && a.exportText.includes(`| ${a.callKey} | あ\\nい\\nう |`) && a.exportText.includes('- common.close (ja): 閉じる → とじる'), a.exportText);
    check('テキスト編集: 対人VS 中も文言は効いたまま変えられる', a.netEditable, a);
    check('テキスト編集: 読み込み直しても効き、この画面を初期値に戻すと docs の文言に戻る', b.tx === 'とじる' && b.dom === 'とじる' && b.call === 'あ\nい\nう' && b.reset.tx === '閉じる' && b.reset.dom === '閉じる' && JSON.stringify(b.reset.saved) === '{}' && b.reset.export === '', b);
    check('テキスト編集: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 43. 起動画面: 黒い画面（0.5秒）→ 注意（0.3秒で表示、タップか3秒で消える）→ タイトル（TAP TO START・バージョン）→ タップでメインメニュー ---
  if (want('43')) {
    const { page, errors, ctx } = await openPage(browser, { intro: true });
    const st = () => page.evaluate(() => {
      const vis = (id) => { const el = document.getElementById(id); const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.5; };
      const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      return { stage: introState.stage, notice: vis('bootNotice'), title: vis('titleScreen'), backdrop: getComputedStyle(document.getElementById('introBackdrop')).display !== 'none',
        menuOnTop: !!(top && top.closest('#mainMenuOverlay')), noticeText: document.getElementById('bootNotice').textContent.replace(/\s+/g, ''),
        noticeColor: getComputedStyle(document.querySelector('.boot-notice-title')).color, bg: getComputedStyle(document.getElementById('introBackdrop')).backgroundColor,
        logo: (() => { const g = document.querySelector('.title-logo'), r = g.getBoundingClientRect(); return { loaded: g.complete && g.naturalWidth === 1400, inside: r.left >= 0 && r.right <= innerWidth && r.width > innerWidth * 0.5 }; })(),
        tap: document.querySelector('.title-tap').textContent, anim: getComputedStyle(document.querySelector('.title-tap')).animationName,
        ver: document.getElementById('titleVersion').textContent, footer: document.getElementById('buildVersionFooter').textContent };
    });
    const since = () => page.evaluate(() => (Date.now() - introState.startedAt) / 1000);
    const waitUntil = async (sec) => { const t = await since(); if (t < sec) await page.waitForTimeout((sec - t) * 1000); };
    await page.waitForFunction(() => introState.stage === 'notice', null, { timeout: 5000, polling: 20 });
    const a = await st();                       // 注意
    await waitUntil(3.0);
    const b = await st();                       // 3.0秒: まだ注意（0.3秒で出て、3秒出す）
    await waitUntil(5.0);                       // スタジオ名: 3.6秒から 0.6秒で出て、2秒出す
    const studio = await page.evaluate(() => { const g = document.querySelector('.studio-screen .studio-name'), r = g.getBoundingClientRect(); return { stage: introState.stage, op: +getComputedStyle(document.getElementById('studioScreen')).opacity, text: g.textContent, color: getComputedStyle(g).color, bg: getComputedStyle(document.getElementById('introBackdrop')).backgroundColor, mid: Math.abs(r.top + r.height / 2 - innerHeight / 2) < 2 && Math.abs(r.left + r.width / 2 - innerWidth / 2) < 6 && r.left > 0, title: getComputedStyle(document.getElementById('titleScreen')).visibility }; });
    await waitUntil(7.8);
    const c = await st();                       // 7.8秒: タイトル
    const behind = await page.evaluate(() => { const V = (q) => { const g = getComputedStyle(document.querySelector(q)); return g.display !== 'none' && g.visibility === 'visible' && +g.opacity > 0.9; }, B = getComputedStyle(document.getElementById('mainMenuOverlay')).backgroundImage; return { black: +getComputedStyle(document.getElementById('introBackdrop')).opacity, img: V('#titleDefaultImg') || V('#threeCanvas'), card: V('.main-menu-card'), pilot: V('#pilotSetupOverlay'), grid: (B.match(/repeating-linear-gradient/g) || []).length, gap: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--grid')) }; });
    check('起動画面: タイトルの背景はメニューと同じ絵（黒は引く）で、メニューと共通の極細の格子（間隔 16px 以上）が掛かる。メニューの板やほかの画面は見えない', behind.black < 0.05 && behind.img && !behind.card && !behind.pilot && behind.grid === 2 && behind.gap >= 16, behind);
    const credit = await page.evaluate(() => { const g = document.querySelector('.title-studio'), r = g.getBoundingClientRect(), v = document.getElementById('titleVersion').getBoundingClientRect(); return { text: g.textContent, color: getComputedStyle(g).color, low: r.top > innerHeight * 0.85 && r.bottom <= v.top, fit: g.scrollWidth <= innerWidth && (() => { const q = document.createRange(); q.selectNodeContents(g); const b = q.getBoundingClientRect(); return b.left > 12 && b.right < innerWidth - 12; })() }; });
    await page.mouse.click(195, 400);
    await page.waitForTimeout(150);
    const d = await st();                       // 消えている途中: まだメニューには触れない
    await page.waitForTimeout(800);
    const e = await st();                       // メインメニュー
    // 読み込み直して、注意をタップで飛ばす
    // 起動直後: 黒い画面のあいだは注意が見えず、0.5秒後からフェードインする（毎フレーム記録）
    await page.addInitScript(() => {
      window.__intro = []; window.__fades = [];
      document.addEventListener('transitionrun', (ev) => { if (ev.propertyName === 'opacity' && ev.target.id === 'bootNotice') window.__fades.push(Date.now() - window.BM_BOOT_AT); }, true);
      setInterval(() => {
        const n = document.getElementById('bootNotice'), k = document.getElementById('introBackdrop');
        if (!n || !k || !window.BM_BOOT_AT || typeof introState === 'undefined') return;
        const cs = getComputedStyle(n);
        window.__intro.push({ stage: introState.stage, op: cs.visibility === 'hidden' ? 0 : +cs.opacity, bg: getComputedStyle(k).backgroundColor });
      }, 10);
    });
    await page.reload({ timeout: 120000 });
    await page.waitForFunction(() => introState.stage === 'notice' && Date.now() > introState.readyAt + 100, null, { timeout: 5000, polling: 20 });
    const boot = await page.evaluate(() => { const k = window.__intro.filter((x) => x.stage === 'black'); return { n: k.length, clean: k.every((x) => x.op === 0 && x.bg === 'rgb(0, 0, 0)'), fades: window.__fades.slice(), end: window.__intro[window.__intro.length - 1], hold: introState.startedAt - window.BM_BOOT_AT }; });
    check('起動画面: 起動直後の 0.5秒は真っ黒で何も出さず、そのあと注意がフェードインする', boot.clean && boot.hold >= 495 && boot.fades.length === 1 && boot.fades[0] >= 490 && boot.end.op === 1 && boot.end.bg === 'rgb(5, 5, 5)', boot);
    await page.mouse.click(195, 400);
    await page.waitForFunction(() => introState.stage === 'studio' && Date.now() > introState.readyAt + 50, null, { timeout: 3000, polling: 20 });
    const skipAt = Date.now(); await page.mouse.click(195, 400);      // スタジオ名もタップで飛ばす
    await page.waitForFunction(() => introState.stage === 'title', null, { timeout: 3000, polling: 20 }); const skipMs = Date.now() - skipAt;
    check('起動画面: 注意のあと、真っ黒の中央に白で「STUDIO APOPTOSIS」が出てからタイトルへ。タップで飛ばせる。タイトルの下部にはコピーライト', studio.stage === 'studio' && studio.op === 1 && studio.text === 'STUDIO APOPTOSIS' && studio.color === 'rgb(255, 255, 255)' && studio.bg === 'rgb(0, 0, 0)' && studio.mid && studio.title === 'hidden' && skipMs < 1500 && credit.text === '© 2027 STUDIO APOPTOSIS. All Rights Reserved.' && credit.fit && credit.color === 'rgb(255, 255, 255)' && credit.low, { studio, credit, skipMs });
    await page.mouse.click(195, 400);   // 出かけのタイトルを連打しても消えない（表示しきってから受け付ける）
    await page.waitForTimeout(150);
    const fRapid = await page.evaluate(() => introState.stage);
    await page.waitForTimeout(900);
    const f = await st();
    check('起動画面: 最初は #050505 の地に注意（見出し「CAUTION」と本文。アイドルのセリフウィンドウと同じ見た目）、メニューは隠れて触れない', a.stage === 'notice' && a.notice && !a.title && !a.menuOnTop && a.noticeText.includes('CAUTION') && a.noticeText.includes('ILCA社員以外への配布は控えてください') && a.noticeColor === 'rgb(253, 224, 71)' && a.bg === 'rgb(5, 5, 5)', a);
    check('起動画面: 注意は3秒出してから消えてタイトルへ（TAP TO START が点滅、下端にインゲームと同じバージョン表記）', b.stage === 'notice' && c.stage === 'title' && c.title && !c.notice && c.tap === 'TAP TO START' && c.ver === c.footer && c.ver.startsWith('Ver.'), { b, c });
    check('起動画面: タイトルにロゴの画像が画面の幅に収まって出る', c.logo.loaded && c.logo.inside, c);
    check('起動画面: タイトルをタップするとフェードで消えてメインメニュー（消えきるまでメニューには触れない）', d.stage === 'title-out' && !d.menuOnTop && e.stage === 'done' && !e.backdrop && e.menuOnTop, { d, e });
    check('起動画面: 注意はタップでも飛ばせる。出かけの画面を連打しても飛ばない（表示しきってから受け付ける）', f.stage === 'title' && f.title && fRapid === 'title', { f, fRapid });
    check('起動画面: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 44. カメラ: 段差・押し戻しで座標が飛んだ分だけ、ばねで吸収する（見た目だけ。照準・挙動には影響しない） ---
  if (want('44')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn');
    const r = await page.evaluate(() => {
      enemyAttackEnabled = false;
      window.__step(60);
      mech.pos.set(0, getGroundHeightAt(0, 45), 45); mech.vel.set(0, 0, 0);
      window.__step(30);
      const out = { still: +camJump.offset.length().toFixed(3) };
      // ふだんの移動（前ブースト）では吸収しない
      execTap(mech, {}); window.__step(20);
      out.boost = +camJump.offset.length().toFixed(3);
      mech.vel.set(0, 0, 0); window.__step(40);
      // 段差を登ったように 1m 上へ飛ばす
      const aimBefore = camera.getWorldDirection(new THREE.Vector3());
      mech.pos.y += 1.0;
      window.__step(1);
      out.jumpY = +camJump.offset.y.toFixed(2);
      out.modelDy = +(playerRig.root.position.y - mech.pos.y).toFixed(2);
      { playerRig.root.updateMatrixWorld(true); const inv = playerRig.root.matrixWorld.clone().invert(); const f = (leg) => { const v = new THREE.Vector3(); leg.shinGroup.getWorldPosition(v); const d = new THREE.Vector3(0, -0.42, 0).applyMatrix4(leg.shinGroup.matrixWorld); return +d.applyMatrix4(inv).x.toFixed(2); }; out.stance = { footL: f(playerRig.leftLeg), footR: f(playerRig.rightLeg), half: +(playerRig.root.rotation.y - mech.legYaw).toFixed(2), torsoNet: +wrapAngle(playerRig.root.rotation.y + playerRig.torsoPivot.rotation.y - mech.yaw).toFixed(3) }; }
     
      // 描画のあいだだけカメラを下げ、向きは変えない
      const before = camera.position.clone(), q = camera.quaternion.clone();
      applyCameraJumpBeforeRender();
      out.renderDy = +(camera.position.y - before.y).toFixed(2);
      out.sameQuat = camera.quaternion.equals(q);
      restoreCameraAfterJump();
      out.restored = camera.position.equals(before);
      window.__step(4);   // 0.08 秒
      out.model008 = +(playerRig.root.position.y - mech.pos.y).toFixed(2);
      window.__step(5);   // 0.17 秒
      out.model017 = +Math.abs(playerRig.root.position.y - mech.pos.y).toFixed(3);
      out.at017 = +camJump.offset.y.toFixed(2);
      window.__step(9);   // 0.32 秒
      out.at032 = +Math.abs(camJump.offset.y).toFixed(3);
      // 横の押し戻し 0.5m は短く吸収
      mech.pos.x += 0.5; window.__step(1);
      out.pushX = +camJump.offset.x.toFixed(2);
      window.__step(9);
      out.pushAt015 = +Math.abs(camJump.offset.x).toFixed(3);
      // 上限 1.5m
      mech.pos.y += 3.0; window.__step(1);
      out.capped = +camJump.offset.length().toFixed(2);
      // 段差（地上で 1m 上がる）: 機体の座標だけで確かめる（試験場の地面は平らなので、applyStepLift を直接呼ぶ）
      const fake = { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3(), isGrounded: true, isDestroyed: false };
      applyStepLift(fake, { root: new THREE.Object3D() }, 1 / 60);
      fake.pos.y = 1.0;
      for (let i = 0; i < 4; i++) applyStepLift(fake, { root: new THREE.Object3D() }, 1 / 60);
      out.stepCrouch = +fake.stepLift.crouch.toFixed(2);
      const legRig = { leftLeg: { legPivot: new THREE.Object3D(), shinGroup: new THREE.Object3D() }, rightLeg: { legPivot: new THREE.Object3D(), shinGroup: new THREE.Object3D() }, pelvisGroup: new THREE.Object3D() };
      legRig.pelvisGroup.position.y = 0.84;
      applyCrouchPose(legRig, fake);
      out.stepThigh = +legRig.leftLeg.legPivot.rotation.x.toFixed(2);
      out.stepShin = +legRig.leftLeg.shinGroup.rotation.x.toFixed(2);
      out.stepPelvis = +legRig.pelvisGroup.position.y.toFixed(2);
      // 高所から着地: 落ちる速さに比例して膝を曲げ、しばらくして戻る
      window.__step(60);
      mech.pos.y += 12; mech.vel.set(0, -10, 0); mech.isGrounded = false;
      let maxCrouch = 0, n = 0;
      while (!mech.isGrounded && n < 120) { window.__step(1); n++; }
      for (let i = 0; i < 12; i++) { window.__step(1); maxCrouch = Math.max(maxCrouch, mech.stepLift.crouch); }
      out.landCrouch = +maxCrouch.toFixed(2);
      window.__step(40);
      out.landAfter = +mech.stepLift.crouch.toFixed(3);
      mech.vel.set(0, 0, 0); window.__step(30);
      // 瞬間移動（再出撃・カタパルト）は吸収しない
      window.__step(60);
      mech.pos.x += 30; window.__step(1);
      out.teleport = +camJump.offset.length().toFixed(3);
      out.aimSame = camera.getWorldDirection(new THREE.Vector3()).angleTo(aimBefore) < 0.05;
      // 前後の速さで半身を弱める・横滑りの制動でスキーのように傾ける（足は地面から離れない）
      {
        mech.pos.set(0, getGroundHeightAt(0, 40), 40); mech.vel.set(0, 0, 0); mech.yaw = 0; window.__step(60);
        const halfIdle = mech.messiahStance.half;
        for (let i = 0; i < 40; i++) { mech.vel.set(-25 * Math.sin(mech.yaw), 0, -25 * Math.cos(mech.yaw)); window.__step(1); }
        const halfFwd = mech.messiahStance.half;
        mech.pos.set(0, getGroundHeightAt(0, 40), 40); mech.vel.set(0, 0, 0); window.__step(60);
        const ry = playerRig.root.rotation.y;
        mech.vel.set(26 * Math.cos(ry), 0, -26 * Math.sin(ry));
        let maxBank = 0, footErr = 0;
        for (let i = 0; i < 20; i++) {
          window.__step(1);
          maxBank = Math.max(maxBank, playerRig.root.rotation.z);
          if (i === 9) { playerRig.root.updateMatrixWorld(true); const gy = getGroundHeightAt(mech.pos.x, mech.pos.z);
            for (const leg of [playerRig.leftLeg, playerRig.rightLeg]) { const d = new THREE.Vector3(0, -0.42, 0).applyMatrix4(leg.shinGroup.matrixWorld); footErr = Math.max(footErr, Math.abs(d.y - gy)); } }
        }
        // 慣性で遅く滑るあいだ脚を前後へ振らない（バタつかない）・速いときの姿勢で膝を反らせない
        mech.pos.set(0, getGroundHeightAt(0, 40), 40); mech.vel.set(0, 0, 0); window.__step(60);
        let flips = 0, prevD = 0, prevX = playerRig.leftLeg.legPivot.rotation.x;
        for (let i = 0; i < 40; i++) { mech.vel.set(0, 0, -3); window.__step(1); const x = playerRig.leftLeg.legPivot.rotation.x, d = x - prevX; if (Math.abs(d) > 1e-3 && Math.sign(d) !== Math.sign(prevD) && prevD !== 0) flips++; if (Math.abs(d) > 1e-3) prevD = d; prevX = x; }
        mech.vel.set(0, 0, 0); window.__step(30);
        let shinMax = -9;
        for (let i = 0; i < 20; i++) { mech.vel.set(-24 * Math.sin(mech.yaw), 0, -24 * Math.cos(mech.yaw)); window.__step(1); if (mech.isGrounded) shinMax = Math.max(shinMax, playerRig.leftLeg.shinGroup.rotation.x, playerRig.rightLeg.shinGroup.rotation.x); }
        out.legs = { flips, shinMax: +shinMax.toFixed(2) };
        out.ski = { halfIdle: +halfIdle.toFixed(2), halfFwd: +halfFwd.toFixed(2), maxBank: +maxBank.toFixed(2), footErr: +footErr.toFixed(2) };
      }
      return out;
    });
    check('カメラの吸収: 止まっている・ふだんの移動では吸収しない', r.still < 0.01 && r.boost < 0.05, r);
    check('カメラの吸収: 1m 上へ飛ぶと描画のカメラは 1m 下から追いつき（向きは不変・描画後に戻す）、0.32 秒でほぼ追いつく', r.jumpY < -0.85 && r.renderDy < -0.85 && r.sameQuat && r.restored && r.at017 < -0.15 && r.at032 < 0.12, r);
    check('段差: 機体のモデルは飛んだ分の下から 0.12 秒ほどで追いつく（座標は飛んだ先のまま）', r.modelDy < -0.6 && r.model008 < -0.05 && r.model008 > -0.6 && r.model017 < 0.05, r);
    check('脚: 慣性で遅く滑るあいだ脚を前後へ振らない・地上で速いときは膝を反らせない（すねは前へ出ない）', r.legs.flips === 0 && r.legs.shinMax <= 0.01, r.legs);
    check('立ち方: 前後の速さが大きいほど半身を弱める（25m/秒でほぼ正面）', r.ski.halfIdle > 0.95 && r.ski.halfFwd < 0.05, r.ski);
    check('立ち方: 接地中に右へ横滑りして止まるとき、スキーのように左へ傾ける（足は地面の近く）', r.ski.maxBank > 0.25 && r.ski.footErr < 0.2 * 1.6, r.ski);
    check('立ち方: 接地中（警戒射撃以外）は肩幅よりやや閉じて開き、半身（下半身を右へ回し上半身は照準の向き）', r.stance && r.stance.footL < -0.38 && r.stance.footL > -0.56 && r.stance.footR > 0.38 && r.stance.footR < 0.56 && r.stance.half < -0.2 && Math.abs(r.stance.torsoNet) < 0.05, r.stance);
    check('段差・着地で膝を曲げる: 1m の段差で曲げ（腿が前へ）、高所からの着地で大きく曲げ、0.9 秒ほどで戻る', r.stepCrouch > 0.3 && r.stepThigh > 0.2 && r.stepShin < -0.2 && r.stepPelvis < 0.84 && r.landCrouch > 0.6 && r.landAfter < 0.05, r);
    check('カメラの吸収: 横の押し戻しは短く吸収、遅れは 1.5m まで、瞬間移動は吸収しない', r.pushX < -0.25 && r.pushAt015 < 0.06 && r.capped <= 1.5 && r.teleport === 0, r);
    check('カメラの吸収: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 45. ホーム画面アプリ: 縦横を往復しても「アイコンを入れ直して」の案内を出さない（判定は起動時に1回だけ） ---
  if (want('45')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn');
    const r = await page.evaluate(async () => {
      Object.defineProperty(navigator, 'standalone', { get: () => true, configurable: true });
      // 起動時は正しい設定（上端 0）。回転の途中で一時的に余白があるように見える
      detectTranslucentStatusBar();
      const probe = document.getElementById('safeTopProbe');
      probe.getBoundingClientRect = () => ({ top: 47, bottom: 47, left: 0, right: 0, width: 0, height: 0 });
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('orientationchange'));
      await new Promise((res) => setTimeout(res, 1500));
      return { cls: document.documentElement.classList.contains('ios-translucent'), open: document.getElementById('homeInstallOverlay').classList.contains('open') };
    });
    check('ホーム画面アプリ: 縦横を往復しても入れ直しの案内と表示の補正を出さない', !r.cls && !r.open, r);
    check('ホーム画面アプリの判定: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 46. 衝突ダメージ: 外から受けた勢いが半分以上で、障害物へ 12m/秒以上でぶつかるとダメージと破壊のエフェクト ---
  if (want('46')) {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.click('#testBattleStartBtn');
    const r = await page.evaluate(() => {
      enemyAttackEnabled = false;
      window.__step(60);
      const obs = obstacles.filter((o) => o.halfW > 1 && o.halfD > 0.3).sort((a, b) => Math.hypot(a.x - mech.pos.x, a.z - mech.pos.z) - Math.hypot(b.x - mech.pos.x, b.z - mech.pos.z))[0];
      const out = { obs: obs && { x: obs.x, z: obs.z, hw: obs.halfW, hd: obs.halfD } };
      // 障害物の +z 側の面から 3m 離れて置き、-z 向き（障害物へ）に吹き飛ばす
      const place = () => { mech.pos.set(obs.x, getGroundHeightAt(obs.x, obs.z + obs.halfD + MECH_RADIUS + 3), obs.z + obs.halfD + MECH_RADIUS + 3); mech.vel.set(0, 0, 0); mech.state = 'IDLE'; mech.yaw = 0; window.__step(30); mech.crashExt = null; mech.hp = mech.maxHp; };
      const sparksBefore = () => frictionSparks.length;
      // (1) 被弾で吹き飛ばされて激突 → ダメージ
      place();
      const s0 = sparksBefore();
      applyImpactImpulseToPlayer(26, new THREE.Vector3(0, 0, -1));
      let crash = null;
      for (let i = 0; i < 40 && !crash; i++) { window.__step(1); if (mech.lastCrash && mech.lastCrash.t > simTime - 0.2) crash = mech.lastCrash; }
      out.knock = { crash, hp: mech.hp, sparks: frictionSparks.length - s0 };
      // (2) 自分のダッシュで同じくらいの速さでぶつかる → ダメージなし
      mech.lastCrash = null; place();
      execTap(mech, {});
      const v0 = Math.hypot(mech.vel.x, mech.vel.z);
      for (let i = 0; i < 40; i++) window.__step(1);
      out.own = { v0: +v0.toFixed(1), crash: mech.lastCrash, hp: mech.hp };
      // (3) 外からの勢いでも遅ければダメージなし
      mech.lastCrash = null; place();
      applyImpactImpulseToPlayer(10, new THREE.Vector3(0, 0, -1));
      for (let i = 0; i < 60; i++) window.__step(1);
      out.slow = { crash: mech.lastCrash, hp: mech.hp };
      // (4) 地上の敵メカも同じ
      const e = enemies.find((x) => x.alive && x.kind !== 'DRONE' && x.kind !== 'RIVAL');
      if (e) {
        e.pos.set(obs.x, getGroundHeightAt(obs.x, obs.z + obs.halfD + 4), obs.z + obs.halfD + MECH_RADIUS + 1.6); e.homeX = e.pos.x; e.homeZ = e.pos.z; e.patrolR = 0; e.vel.set(0, 0, 0); e.crashExt = null;
        const hp0 = e.hp;
        applyImpactImpulseToEnemy(e, 28, new THREE.Vector3(0, 0, -1));
        for (let i = 0; i < 30; i++) window.__step(1);
        out.enemy = { crash: e.lastCrash || null, dhp: hp0 - e.hp };
      }
      return out;
    });
    check('衝突ダメージ: 被弾で吹き飛ばされて障害物に激突するとダメージと破壊のエフェクト（火花など）', r.knock.crash && r.knock.crash.speed >= 12 && r.knock.hp < 1000 && r.knock.sparks > 15, r);
    check('衝突ダメージ: 自分のダッシュでぶつかってもダメージなし・外からの勢いでも遅ければなし', r.own.v0 > 20 && !r.own.crash && r.own.hp === 1000 && !r.slow.crash && r.slow.hp === 1000, r);
    check('衝突ダメージ: 地上の敵メカも吹き飛ばされて激突するとダメージ', r.enemy && r.enemy.crash && r.enemy.dhp > 0, r.enemy);
    check('衝突ダメージ: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 54. 索敵範囲: これより遠い敵の枠・◇・距離は出さない（ロックオン中の相手は出す） ---
  if (want('54')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 1 }); window.__step(60); enemyAttackEnabled = false;
      const e = enemies.find((x) => x.alive); enemies.forEach((x) => { if (x !== e) x.alive = false; });
      clearLockPreservingView(null, false);
      const oV = isEnemyVisibleFromCamera; let vis = true; isEnemyVisibleFromCamera = () => vis;
      camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      const f = camera.getWorldDirection(new THREE.Vector3());
      const shown = (d) => {
        e.pos.copy(mech.pos).addScaledVector(f, d);
        const texts = [], oF = ctx2d.fillText; ctx2d.fillText = function (t) { texts.push(String(t)); return oF.apply(this, arguments); };
        drawOverlay2D(); ctx2d.fillText = oF; return texts.includes(`${e.pos.distanceTo(mech.pos).toFixed(0)}m`);
      };
      const out = { base: MECH_PARAMS.SEARCH_RANGE, near: shown(290), far: shown(310) };
      vis = false; out.hidNear = shown(290); out.hidFar = shown(310); vis = true;
      MECH_PARAMS.SEARCH_RANGE = 80; out.set80 = [shown(75), shown(85)];
      lockSystem.lockedTarget = e; out.lockedFar = shown(85); lockSystem.lockedTarget = null;
      MECH_PARAMS.SEARCH_RANGE = MECH_PARAMS_DEFAULTS.SEARCH_RANGE; isEnemyVisibleFromCamera = oV;
      return out;
    });
    check('索敵範囲: 300m より遠い敵の枠・グレーの◇・距離は出さない', r.base === 300 && r.near && !r.far && r.hidNear && !r.hidFar, r);
    check('索敵範囲: 数値を変えるとすぐ効き、ロックオン中の相手は範囲外でも出す', r.set80[0] && !r.set80[1] && r.lockedFar, r);
    check('索敵範囲: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 55. ロックオン: 武器の射程内の相手を優先し、いなければ射程外の相手も捕まえる ---
  if (want('55')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const oLos = hasLineOfSight;
      // far: レティクルの真ん中、near: 少し外れた所（どちらもロックオンできる円の中）
      const pick = (left, right, farD, nearD) => {
        startMode('TEST', { seed: 1 }); window.__step(60); enemyAttackEnabled = false; hasLineOfSight = () => true;
        equippedArms.LEFT = left; equippedArms.RIGHT = right;
        const [far, near] = enemies.filter((e) => e.alive); enemies.forEach((e) => { if (e !== far && e !== near) e.alive = false; });
        clearLockPreservingView(null, false); resetCaptureState(); lockSystem.manualUnlockCooldown = 0;
        camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        const { w, h } = getViewportSize();
        const put = (e, px, d) => {
          const ndc = new THREE.Vector3(((w * layoutState.currentReticleFracX + px) / w) * 2 - 1, 0, 0.5).unproject(camera);
          const dir = ndc.sub(camera.position).normalize();
          let t = d; for (let k = 0; k < 20; k++) { e.pos.copy(camera.position).addScaledVector(dir, t); e.pos.y -= getEnemyCoreCenter(e).y - e.pos.y; t += d - e.pos.distanceTo(mech.pos); }
        };
        put(far, 0, farD);
        if (nearD) put(near, 30, nearD); else near.alive = false;
        for (let k = 0; k < 120 && !lockSystem.lockedTarget; k++) {
          updateLockOnAndOrbitCamera(1 / 60);
          if (lockSystem.captureCandidate && k === 0) break;
        }
        const c = lockSystem.lockedTarget || lockSystem.captureCandidate; hasLineOfSight = oLos;
        return c === far ? 'far' : c === near ? 'near' : 'none';
      };
      const AR = WEAPONS.AR, SG = WEAPONS.SG;
      return {
        prefer: pick('AR', 'AR', AR.maxRange + 40, AR.maxRange - 40),
        onlyFar: pick('AR', 'AR', AR.maxRange + 40, 0),
        both: pick('AR', 'AR', AR.maxRange - 10, AR.maxRange - 40),
        eitherArm: pick('SG', 'AR', AR.maxRange + 40, SG.maxRange + 10),
        noneIn: pick('SG', 'SG', SG.maxRange + 60, SG.maxRange + 20)
      };
    });
    check('ロックオン: 武器の射程内の相手を、レティクルにより近い射程外の相手より優先する（左右どちらかの射程内なら対象）', r.prefer === 'near' && r.eitherArm === 'near', r);
    check('ロックオン: 射程内どうし・射程外どうしはレティクルに近い方。射程内にいなければ射程外も捕まえる', r.both === 'far' && r.noneIn === 'far' && r.onlyFar === 'far', r);
    check('ロックオン: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 56. 武器の切り替えでロックオン中の相手が射程外になったら、ロックオンを解除する ---
  if (want('56')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const oLos = hasLineOfSight;
      const run = (left, right, arm, next, d) => {
        startMode('TEST', { seed: 1 }); window.__step(60); enemyAttackEnabled = false; autoFire = false; hasLineOfSight = () => true;
        mech.equippedArms.LEFT = left; mech.equippedArms.RIGHT = right;
        const e = enemies.find((x) => x.alive); enemies.forEach((x) => { if (x !== e) x.alive = false; });
        const f = camera.getWorldDirection(new THREE.Vector3()); f.y = 0; f.normalize();
        const hold = () => e.pos.set(mech.pos.x + f.x * d, mech.pos.y, mech.pos.z + f.z * d);
        hold(); resetLockState(e); lockSystem.manualUnlockCooldown = 0;
        const tick = (n) => { for (let k = 0; k < n; k++) { hold(); camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); updateLockOnAndOrbitCamera(1 / 60); updateChaseCamera(1 / 60); } };
        tick(60);
        const before = lockSystem.lockedTarget === e;
        execEquip(mech, { type: 'EQUIP', arm, weapon: next });
        const after = lockSystem.lockedTarget === e;
        tick(90);
        return { before, after, later: lockSystem.lockedTarget === e, tick, e, setD: (v) => { d = v; } };
      };
      const pub = (x) => ({ before: x.before, after: x.after, later: x.later });
      const out = {};
      const a = run('BL', 'AR', 'RIGHT', 'SG', 100); out.toShort = pub(a);
      a.setD(30); a.tick(60); out.closeIn = lockSystem.lockedTarget === a.e;               // 射程に入れば、また捕まえる
      const b = run('BL', 'AR', 'RIGHT', 'SG', 100);
      mech.yaw += 1.2; b.tick(40); const released = lockSystem.rangeBlocked === null; mech.yaw -= 1.2; b.tick(90);
      out.reaim = { released, locked: lockSystem.lockedTarget === b.e };                    // 一度外して狙い直せば捕まえる
      const c = run('BL', 'AR', 'RIGHT', 'SG', 100); execEquip(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'AR' }); c.tick(60);
      out.backToLong = lockSystem.lockedTarget === c.e;
      out.otherArm = pub(run('AR', 'AR', 'RIGHT', 'SG', 100));                              // もう片方の腕で届く
      out.stillIn = pub(run('BL', 'AR', 'RIGHT', 'SG', 30));
      out.wasOut = pub(run('BL', 'AR', 'RIGHT', 'SG', 200));                                // もともと射程外
      hasLineOfSight = oLos;
      return out;
    });
    check('武器の切り替え: ロックオン中の相手が射程外になったら解除し、勝手に捕まえ直さない', r.toShort.before && !r.toShort.after && !r.toShort.later, r);
    check('武器の切り替え: 射程に入る・狙い直す・長い武器に戻すと、またロックオンできる', r.closeIn && r.reaim.released && r.reaim.locked && r.backToLong, r);
    check('武器の切り替え: もう片方の腕で届く・替えても射程内・もともと射程外なら解除しない', r.otherArm.after && r.stillIn.after && r.wasOut.after, r);
    check('武器の切り替え: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 57. ロックオン中の射程外の表示: かぎ括弧の半分と目盛りの半分がオレンジ。左右の武器で別々 ---
  if (want('57')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 1 }); window.__step(60); enemyAttackEnabled = false; autoFire = false; renderer.render = () => {};
      const e = enemies.find((x) => x.alive), g = document.createElement('canvas').getContext('2d'), norm = (c) => { g.fillStyle = c; return g.fillStyle; };
      const orange = norm(bmCss(RETICLE_CORE['orange-400'])), red = norm(bmCss(RETICLE_CORE['red-500'])), dark = norm(bmRgba('slate-950', 0.8));      // 線の芯の色
      // 描いた線を { 色, 濃さ, 線の始点の x の範囲 } にする
      const rec = () => {
        const c = document.createElement('canvas').getContext('2d'), out = [], tri = []; let xs = [];
        const oB = c.beginPath, oM = c.moveTo, oL = c.lineTo, oS = c.stroke, oF = c.fill; let pts = [];
        c.beginPath = function () { xs = []; pts = []; return oB.call(this); }; c.moveTo = function (x, y) { xs.push(x); pts.push(x); return oM.call(this, x, y); }; c.lineTo = function (x, y) { pts.push(x); return oL.call(this, x, y); };
        c.stroke = function () { if (c.strokeStyle !== dark && !(out.length && out[out.length - 1].xs === xs)) out.push({ color: c.strokeStyle, a: +c.globalAlpha.toFixed(2), n: xs.length, xs, x0: Math.min(...xs), x1: Math.max(...xs) }); return oS.apply(this, arguments); };
        c.fill = function () { if (pts.length === 3) tri.push(pts); return oF.apply(this, arguments); };
        return { c, out, tri };
      };
      const x0 = 390 * layoutState.currentReticleFracX;
      const at = (L, R, d) => {
        mech.equippedArms.LEFT = L; mech.equippedArms.RIGHT = R; e.pos.set(mech.pos.x, mech.pos.y, mech.pos.z - d); lockSystem.lockedTarget = e;
        for (let k = 0; k < 60; k++) { simTime += 1 / 60; drawRangeOutTicks(g, 390, 844); }
        const b = rec(); drawLockBrackets(b.c, 100, 100, false, false, getArmRangeExcess('LEFT', d) > 0, getArmRangeExcess('RIGHT', d) > 0);
        const t = rec(); drawRangeOutTicks(t.c, 390, 844); drawReticle(t.c, 390, 844);
        const O = t.out.filter((q) => q.color === orange), side = (k) => O.filter((q) => (k < 0 ? q.x1 < x0 : q.x0 > x0))[0];
        const l = side(-1), rr = side(1), far = (q, k) => q && +(k < 0 ? x0 - q.x0 : q.x1 - x0).toFixed(1);
        return { l: [b.out[0].color, b.out[0].a], r: [b.out[1].color, b.out[1].a], left: far(l, -1), right: far(rr, 1), n: O.map((q) => q.n), tri: t.tri.map((p) => p.map((x) => +(x - x0).toFixed(1))), other: t.out.filter((q) => q.color !== orange).map((q) => (q.x1 < x0 ? 'L' : q.x0 > x0 ? 'R' : 'both')) };
      };
      const out = { none: at('AR', 'AR', 60), rightFar: at('AR', 'SG', 60), rightFarther: at('AR', 'SG', 120), leftNear: at('GR', 'AR', 30), leftNearer: at('GR', 'AR', 10), both: at('BL', 'SG', 90), orange, red };
      lockSystem.lockedTarget = null; let n = 0;
      for (let k = 0; k < 30; k++) { simTime += 1 / 60; const t = rec(); drawRangeOutTicks(t.c, 390, 844); n = t.out.length; } out.unlocked = n;
      const isO = (h) => h[0] === orange && h[1] === 0.65, isR = (h) => h[0] === red && h[1] === 0.8;
      out.color = isR(out.none.l) && isR(out.none.r) && isR(out.rightFar.l) && isO(out.rightFar.r) && isO(out.leftNear.l) && isR(out.leftNear.r) && isO(out.both.l) && isO(out.both.r);
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('射程外の表示: かぎ括弧は射程外の武器の側の半分だけ半透明のオレンジになる', !r.err && r.color, r);
    check('射程外の表示: 目盛りも射程外の武器の側だけオレンジ。反対側はふだんの目盛りのまま。ロックオンしていないと出ない', !r.err && !r.none.left && !r.none.right && !r.rightFar.left && r.rightFar.right && r.leftNear.left && !r.leftNear.right && r.both.left && r.both.right && r.unlocked === 0 && r.rightFar.other.every((q) => q === 'L') && r.leftNear.other.every((q) => q === 'R') && r.both.other.length === 0 && r.rightFar.n[0] === 19, r);
    check('射程外の表示: △ は遠すぎなら目盛りの内側に内向き、近すぎなら外側に外向き', !r.err && r.rightFar.tri[0][0] < r.rightFar.tri[0][1] && r.rightFar.tri[0][1] < r.rightFar.right && r.rightFar.tri[0][0] > 22 && r.leftNear.tri[0][0] < r.leftNear.tri[0][1] && -r.leftNear.tri[0][1] > r.leftNear.left, r);
    check('射程外の表示: 射程から離れるほど外へ遠ざかる', !r.err && r.rightFarther.right > r.rightFar.right + 5 && r.leftNearer.left > r.leftNear.left + 3, r);
    check('射程外の表示: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 58. 射程円の常時表示は設定の「一般」へ（既定 OFF・保存）。武器交換の直後の演出は OFF でも出る ---
  if (want('58')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 1 }); window.__step(30); enemyAttackEnabled = false; autoFire = false;
      const btn = document.getElementById('rangeVisBtn');
      const out = { inGeneral: !!btn.closest('.drawer-tab-panel[data-tab="general"]'), label: btn.textContent, def: rangeVisGroup.visible };
      queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'ATR' }); window.__step(10);
      out.swap = { pulses: rangeSwapPulses.length, inScene: rangeSwapPulses.every((p) => p.group.visible && p.group.parent === scene), group: rangeVisGroup.visible };
      window.__step(90); out.swapEnd = rangeSwapPulses.length;
      btn.click(); window.__step(2);
      out.on = { vis: rangeVisGroup.visible, label: btn.textContent, saved: localStorage.getItem('bm.rangeVis.v1') };
      btn.click(); window.__step(2);
      out.off = { vis: rangeVisGroup.visible, saved: localStorage.getItem('bm.rangeVis.v1') };
      return out;
    });
    check('射程円: 既定では出さず、設定の「一般」のボタンで切り替えて保存する', r.inGeneral && /OFF/.test(r.label) && !r.def && r.on.vis && /ON/.test(r.on.label) && r.on.saved === 'on' && !r.off.vis && r.off.saved === 'off', r);
    check('射程円: OFF でも武器交換の直後の演出は出て、終わると消える', r.swap.pulses === 1 && r.swap.inScene && !r.swap.group && r.swapEnd === 0, r);
    check('射程円: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 97. 行動の通知は既定で出さない（設定の「一般」・保存）。エラーなどの大事な知らせは出す ---
  if (want('97')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const btn = document.getElementById('actionToastBtn'), vis = () => getComputedStyle(actionToast).display !== 'none', out = { inGeneral: !!btn.closest('.drawer-tab-panel[data-tab="general"]') };
      startMode('TEST', { seed: 1 }); window.__step(30);
      out.def = [vis(), actionToast.textContent.length > 0, /OFF/.test(btn.textContent)];
      showActionFeedback('大事', '', 60); const a = vis(); showActionFeedback('ふつう'); out.notice = [a, vis(), actionToast.textContent];
      actionToast.classList.remove('notice'); btn.click(); showActionFeedback('ふつう'); out.on = [vis(), actionToast.textContent, /ON/.test(btn.textContent), localStorage.getItem('bm.actionToast.v1')];
      btn.click(); out.off = [vis(), localStorage.getItem('bm.actionToast.v1')];
      return out;
    }).catch((x) => ({ err: String(x) }));
    check('行動の通知: 既定では出さず、設定の「一般」のボタンで切り替えて保存する', !r.err && r.inGeneral && r.def.join() === 'false,true,true' && r.on.join() === 'true,ふつう,true,on' && r.off.join() === 'false,off', r);
    check('行動の通知: OFF でも大事な知らせは出て、ふつうの通知で消えない', !r.err && r.notice.join() === 'true,true,大事', r);
    check('行動の通知: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 59. 値が変わっているHUDは不透明度 0.8、落ち着くとふだんの濃さへ戻る ---
  if (want('59')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 1 }); window.__step(60); enemyAttackEnabled = false; autoFire = false;
      clearLockPreservingView(null, false); lockSystem.manualUnlockCooldown = 999; window.__step(90);
      const op = (el) => +getComputedStyle(el).opacity;
      const gauges = () => ({ r: weaponLabels.bars.find((b) => b.arm === 'RIGHT').alpha, hp: +mechGaugeBody.style.opacity, boost: +bottomArcFill.style.opacity });
      const out = { calm: gauges() };
      // 左右の武器のゲージ: 発射で減った直後も、増えているあいだも濃い
      lockSystem.right.reloadTimer = 0.5; window.__step(2); out.reload = gauges();
      window.__step(90); out.after = gauges();
      const oldHp = mech.hp; mech.hp *= 0.8; mech.boostGauge = 60; window.__step(2); out.hpBoost = gauges();
      mech.hp = oldHp * 0.2; window.__step(2); out.low = [armorArcFill.classList.contains('low-armor-blink')]; window.__step(90); out.low.push(armorArcFill.classList.contains('low-armor-blink'));
      mech.hp = oldHp; window.__step(120);
      queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'ATR' }); window.__step(2);
      out.noTag = !document.querySelector('.equipped-weapon-tag'); out.noArc = !document.querySelector('#leftArcFill, #rightArcFill, .reload-status-tag, .arc-label');
      // キャンバスの HUD（( ) とコンパス）
      const e = enemies.find((x) => x.alive); mech.equippedArms.LEFT = 'AR'; mech.equippedArms.RIGHT = 'SG'; lockSystem.lockedTarget = e;
      const c = document.createElement('canvas').getContext('2d');
      const draw = (d) => { e.pos.set(mech.pos.x, mech.pos.y, mech.pos.z - d); simTime += 1 / 60; let a = 0; const oS = c.stroke; c.stroke = function () { a = c.globalAlpha; return oS.apply(this, arguments); }; drawRangeOutTicks(c, 390, 844); c.stroke = oS; return +a.toFixed(2); };
      let a; for (let k = 0; k < 60; k++) a = draw(80); out.bracketStill = a;
      for (let k = 0; k < 10; k++) a = draw(80 + k * 0.1); out.bracketMove = a;
      for (let k = 0; k < 60; k++) a = draw(81); out.bracketRest = a;
      lockSystem.lockedTarget = null;
      const v = { prev: NaN, hold: 0, k: 0 }; updateHudChange(v, 359.9, 3, 1 / 60, 360);
      out.wrap = updateHudChange(v, 359.92, 3, 1 / 60, 360) === 0 && updateHudChange({ prev: 359.99, hold: 0, k: 0 }, 0.01, 3, 1 / 60, 360) === 0 && updateHudChange({ prev: 10, hold: 0, k: 0 }, 11, 3, 1 / 60, 360) === 1;
      return out;
    });
    check('値の変化で濃く: ブーストのゲージは変わっているあいだ 0.8、落ち着くと 0.2。リロードの棒は 0.8 と 0.4。自機のゲージは 0.8 と 0.4。アーマーが少ないと赤の点滅', r.reload.r === 0.8 && r.after.hp === 0.4 && r.after.boost === 0.2 && r.after.r === 0.4 && r.calm.r === 0.4 && r.hpBoost.hp === 0.8 && r.hpBoost.boost === 0.8 && !r.low[0] && r.low[1], r);
    check('照準の左右に、薄い武器名の札（BLADE・3BURST など）も、リロードの弧と READY の札も出さない', r.noTag && r.noArc, r);
    check('値の変化で濃く: 射程外の目盛りは距離が変わっているあいだ 0.8、止まると 0.65', r.bracketStill === 0.65 && r.bracketMove === 0.8 && r.bracketRest === 0.65 && r.wrap, r);
    check('値の変化で濃く: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 60. シールドとアーマー（11g-shield.js） ---
  if (want('60')) {
    const { page, errors, ctx } = await openPage(browser, { shield: true });
    const r = await page.evaluate(() => {
      const V = (x, z) => new THREE.Vector3(x, 0, z), out = {};
      const fresh = (yaw = 0) => { startMode('DUEL', { seed: 9 }); window.__step(5); enemyAttackEnabled = false; autoFire = false; mech.yaw = yaw; mech.dropLocked = false; return enemies.find((e) => e.mech); };
      let rv = fresh();
      out.max = [mech.shield, mech.shieldMax, mech.hp, mech.maxHp, rv.mech.shield, rv.hp];
      // シールドで受ける・余りは通らない・ブレードは無視
      const hit = (d, dir, kind) => { const a = [mech.shield, mech.hp]; damagePlayer(d, null, 0, dir, null, kind); return [a[0] - mech.shield, +(a[1] - mech.hp).toFixed(3)]; };
      out.absorb = hit(300, V(0, 1), 'bullet'); out.noOverflow = hit(500, V(0, 1), 'bullet');
      fresh(); out.melee = hit(100, V(0, 1), 'melee');
      // 方向（yaw 0 の正面は -Z。正面から来る弾は +Z へ進む）
      const dirs = (kind) => ['front', 'side', 'back'].map((k) => { fresh(); mech.shield = 0; return hit(100, k === 'front' ? V(0, 1) : k === 'side' ? V(1, 0) : V(0, -1), kind)[1]; });
      out.bullet = dirs('bullet'); out.blast = dirs('blast'); out.crash = dirs('crash'); out.meleeDir = dirs('melee');
      const mul = [...Array(37)].map((_, i) => getArmorDirectionMul(mech, V(Math.sin(i * Math.PI / 36), Math.cos(i * Math.PI / 36))));
      out.smooth = mul.every((v, i) => !i || (v >= mul[i - 1] && v - mul[i - 1] < 0.12));
      // 敵（ライバル機）にも同じ
      rv = fresh(); rv.mech.yaw = 0; rv.mech.shield = 0; damageEnemy(rv, 100, null, undefined, 0, V(0, -1)); out.rivalBack = 800 - rv.hp;
      // 回復: 4秒待ち、1.5秒で全快。途中で受けると待ち直す
      fresh(); damagePlayer(9999, null, 0, V(0, 1)); const at = {}; mech.dropLocked = false;
      for (let i = 1; i <= 400; i++) { window.__step(1); if (at.start === undefined && mech.shield > 0) at.start = i / 60; if (at.full === undefined && mech.shield >= 400) at.full = i / 60; }
      out.regen = at;
      fresh(); damagePlayer(100, null, 0, V(0, 1)); window.__step(200); damagePlayer(100, null, 0, V(0, 1)); window.__step(100); out.restart = mech.shield;
      // 見た目: ふだん見えない・被弾で一瞬・回復中は見える・色は青→赤
      fresh(); window.__step(5); const fx = mech.shieldFx; const v = [fx.ball.visible];
      damagePlayer(100, null, 0, V(0, 1)); window.__step(1); v.push(fx.ball.visible); window.__step(40); v.push(fx.ball.visible);
      mech.shieldDelay = 0; window.__step(3); v.push(fx.ball.visible); window.__step(90); v.push(fx.ball.visible, mech.shield === 400);
      out.vis = v;
      const hues = [1, 0.75, 0.5, 0.25, 0].map((t) => { const h = { h: 0, s: 0, l: 0 }; getShieldColor(t).getHSL(h); return Math.round(h.h * 360); }); out.hues = hues;
      // 当たりの半径
      fresh(); const rad = () => getUnitHitRadius(mech); out.radius = [rad()]; const oC = isCoverActive; isCoverActive = () => true; out.radius.push(rad()); isCoverActive = oC; mech.shield = 0; out.radius.push(rad());
      // 本物の弾（自機の ATR と AR → ライバル機）: シールド・方向・直撃と爆風
      const shoot = (code, sh, side, yaw) => {
        const e = fresh(); mech.pos.set(60, getGroundHeightAt(60, 60), 60); mech.vel.set(0, 0, 0);
        e.mech.pos.set(60 + side, getGroundHeightAt(60 + side, 40), 40); e.mech.vel.set(0, 0, 0); e.mech.yaw = yaw; e.mech.shield = sh; clearAllProjectiles();
        const at = getEnemyCoreCenter(e).clone(); at.x = 60 + MUZZLE_SIDE_OFFSET; at.y = mech.pos.y + MESSIAH_CORE_Y + MUZZLE_UP_OFFSET;
        const dir = new THREE.Vector3(0, 0, -1);
        fireArmShot('RIGHT', WEAPONS[code], e, mech, { muzzle: getArmMuzzleWorldPos('RIGHT'), dirs: Array.from({ length: WEAPONS[code].pellets }, () => dir.clone()), lead: 0 });
        mech.lock.right.burstRemaining = 0;
        for (let i = 0; i < 30; i++) { e.mech.vel.set(0, 0, 0); updateProjectiles(1 / 60); }
        return [sh - e.mech.shield, 800 - e.hp].map((x) => Math.round(x));
      };
      try { out.shots = { missBody: shoot('AR', 0, 4.2, 0), missShield: shoot('AR', 400, 4.2, 0), hitShield: shoot('AR', 400, MUZZLE_SIDE_OFFSET, 0), atrBack: shoot('ATR', 0, MUZZLE_SIDE_OFFSET, 0), atrFront: shoot('ATR', 0, MUZZLE_SIDE_OFFSET, Math.PI), atrShield: shoot('ATR', 1, MUZZLE_SIDE_OFFSET, 0) }; } catch (e) { out.shotErr = e.message; }
      // 撃破と再出撃
      fresh(); mech.shield = 0; damagePlayer(300, null, 0, V(0, -1)); out.dead = mech.isDestroyed; window.__step(3); out.hidden = !mech.shieldFx.ball.visible; window.__step(Math.ceil(6.2 * 60)); out.back = [mech.isDestroyed, mech.shield, mech.hp];
      // 円環のゲージ: 外周＝シールド、内周＝アーマー、中心＝アーマーの%。操作している手と反対側、撃破中は隠す
      const ring = () => { drawOverlay2D(); const t = mechGaugeRing.getAttribute('transform').match(/-?[\d.]+/g).map(Number); return { x: t[0], y: t[1], vis: mechGauge.style.visibility }; };
      const mechX = () => new THREE.Vector3(mech.pos.x, mech.pos.y + TORSO_CORE_Y, mech.pos.z).project(camera).x * 195 + 195;
      fresh(); lastHandedSide = 'RIGHT'; window.__step(90); const g1 = ring(), x1 = mechX(); lastHandedSide = 'LEFT'; window.__step(90); const g2 = ring(), x2 = mechX(); lastHandedSide = 'RIGHT';
      mech.shield = 100; mech.shieldDelay = 9; mech.hp = 400.5; window.__step(2);
      const shown = (el, len) => 1 - parseFloat(el.style.strokeDashoffset) / len;
      out.ring = { left: g1.x < x1, right: g2.x > x2, inside: [g1, g2].every((g) => g.x >= 30 && g.x <= 360), vis: g1.vis, r: [SHIELD_RADIUS_MAX, ARMOR_RING_OUTER], armor: shown(armorArcFill, armorArcLen), pct: armorArcPct.textContent, spct: shieldArcPct.textContent, color: [shieldArcFill, shieldArcPct, armorArcFill].map((el) => el.style.stroke || el.style.fill), line: [armorArcPct, shieldArcPct].map((el) => { const m = el.transform.baseVal.consolidate().matrix; return [m.f + 3.6, m.e]; }), words: [shieldGaugeLabel.textContent, armorGaugeLabel.textContent], turn: Math.sign(armorArcFill.getPointAtLength(5).x) };
      // 変わっているあいだは赤い光彩で点滅、落ち着くと 0.8 のまま光彩なし。変わっていない側は点滅しない
      window.__step(90); const seen = new Set(); out.ring.rest = [+mechGaugeBody.style.opacity, +shieldArcFill.style.opacity, shieldArcFill.style.filter];
      mech.shield = 90; for (let i = 0; i < 20; i++) { window.__step(1); seen.add(+shieldArcFill.style.opacity); if (+armorArcFill.style.opacity !== 1 || +mechGaugeBody.style.opacity !== 0.8) out.ring.other = true; }
      out.ring.blink = [...seen].sort(); out.ring.glow = shieldArcFill.style.filter.includes('drop-shadow'); window.__step(60); out.ring.shield = (+shieldArcFill.getAttribute('r') - ARMOR_RING_OUTER) / (SHIELD_RADIUS_MAX - ARMOR_RING_OUTER); out.ring.settled = [+mechGaugeBody.style.opacity, shieldArcFill.style.filter];
      mech.shield = 400; window.__step(90); const R = () => +shieldArcFill.getAttribute('r'); let last = R(); out.ring.shrink = { steady: last === SHIELD_RADIUS_MAX, steps: 0 }; mech.shield = 0; mech.shieldDelay = 99;
      for (let i = 0; i < 60; i++) { window.__step(1); const n = R(); if (n > last || n < ARMOR_RING_OUTER) out.ring.shrink.steady = false; if (n < last) out.ring.shrink.steps++; last = n; } out.ring.shrink.gone = +shieldArcFill.style.opacity === 0;
      mech.shield = 90; window.__step(90);
      mech.shield = 100; window.__step(3); out.ring.heal = [+mechGaugeBody.style.opacity, +shieldArcFill.style.opacity, shieldArcFill.style.filter];
      // ばねの遅れ: 視点を回すと円環が遅れ、止めると戻る。線の根元は機体に付いたまま
      window.__step(60); const lag = () => Math.hypot(mechGaugeLag.x, mechGaugeLag.y); out.lag = { rest: lag(), max: 0 };
      for (let i = 0; i < 15; i++) { queueMechCommand(mech, { type: 'AIM', dYaw: 0.05, dPitch: 0, reset: false }); window.__step(1); out.lag.max = Math.max(out.lag.max, lag()); }
      out.lag.dot = Math.abs(+mechGaugeDot.getAttribute('cx') - mechX()); window.__step(90); out.lag.back = lag();
      // 線は、視点を激しく振っても・円環をどこへ動かしても、必ず一度だけ曲がる。根元は胴の中心寄り
      const bend = (p) => { const a = (i) => Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]), d = Math.abs(a(1) - a(0)) * 180 / Math.PI; return p.length === 3 ? Math.min(d, 360 - d) : 0; };
      const line = () => { const n = mechGaugeLine.getAttribute('d').match(/-?[\d.]+/g).map(Number); return [[n[0], n[1]], [n[2], n[3]], [n[4], n[5]]]; };
      out.line = { min: 180, any: 180 };
      for (let i = 0; i < 80; i++) { queueMechCommand(mech, { type: 'AIM', dYaw: i % 20 < 10 ? 0.05 : -0.05, dPitch: i % 14 < 7 ? 0.04 : -0.04, reset: false }); window.__step(1); drawOverlay2D(); out.line.min = Math.min(out.line.min, bend(line())); }
      for (let i = 0; i < 360; i += 5) for (const d of [34, 45, 70, 140]) out.line.any = Math.min(out.line.any, bend(getMechGaugeLine(200, 400, 200 + d * Math.cos(i * Math.PI / 180), 400 + d * Math.sin(i * Math.PI / 180), 30)));
      window.__step(90); drawOverlay2D(); out.line.root = Math.abs(+mechGaugeDot.getAttribute('cx') - mechX());
      mech.hp = 0.3; window.__step(1); out.ring.tiny = armorArcPct.textContent;
      mech.shield = 0; damagePlayer(300, null, 0, V(0, -1)); window.__step(2); out.ring.dead = ring().vis;
      return out;
    });
    const eq = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 0.01);
    check('シールド: 自機とライバル機が シールド400・アーマー800 で始まる', eq(r.max, [400, 400, 800, 800, 400, 800]), r.max);
    check('シールド: 先にシールドが減り、割れたときの余りは通らない。ブレードは無視してアーマーへ', eq(r.absorb, [300, 0]) && eq(r.noOverflow, [100, 0]) && eq(r.melee, [0, 100]), r);
    check('アーマー: 弾とブレードは正面1倍・真横1.5倍・背面3倍で滑らか、爆発と衝突は常に1倍', eq(r.bullet, [100, 150, 300]) && eq(r.meleeDir, [100, 150, 300]) && eq(r.blast, [100, 100, 100]) && eq(r.crash, [100, 100, 100]) && r.smooth && Math.abs(r.rivalBack - 300) < 0.01, r);
    check('シールド: 被弾から4秒で回復が始まり、1.5秒で全快。途中で受けると待ち直す', Math.abs(r.regen.start - 4) < 0.1 && Math.abs(r.regen.full - 5.5) < 0.12 && r.restart === 200, { regen: r.regen, restart: r.restart });
    check('シールド: ふだんは見えず、被弾で一瞬、回復中は見える。色は青から赤へ緑を通らず変わる', JSON.stringify(r.vis) === '[false,true,false,true,false,true]' && r.hues[0] > 190 && r.hues.slice(1, 4).every((h, i) => h > r.hues[i] || h < 20) && (r.hues[4] < 5 || r.hues[4] > 355), { vis: r.vis, hues: r.hues });
    check('シールド: 当たりの範囲は機体と同じ。カバー中も割れたあとも変わらない', r.radius.every((v) => v === 2), r.radius);
    check('実際の弾: 機体をそれた弾はシールドにも当たらない。ATR の直撃は背面なら一撃・正面は1倍、シールドが1でも残っていれば防ぐ', !r.shotErr && r.shots.missBody[1] === 0 && r.shots.missShield[0] === 0 && r.shots.hitShield[0] > 0 && r.shots.hitShield[1] === 0 && r.shots.atrBack[1] === 800 && r.shots.atrFront[1] > 300 && r.shots.atrShield[1] === 0, { shots: r.shots, err: r.shotErr });
    check('アーマー: 0 で撃破、シールドは消え、再出撃で両方満タン', r.dead && r.hidden && eq(r.back.slice(1), [400, 800]) && !r.back[0], r);
    check('円環のゲージ: 外側の円がシールド・内側の円がアーマー。両方の%が円の下辺の線上に並ぶ。シールドは円のまま少しずつ縮み、0 でアーマーの輪まで縮んで消える。手と反対側に出て画面内に収まり、撃破中は隠れる', r.ring.turn === 1 && r.ring.shrink.steady && r.ring.shrink.steps > 5 && r.ring.shrink.gone && r.ring.left && r.ring.right && r.ring.inside && r.ring.vis === 'visible' && r.ring.r[0] > r.ring.r[1] && Math.abs(r.ring.shield - 90 / 400) < 0.01 && Math.abs(r.ring.armor - 0.5) < 0.01 && r.ring.pct === '51%' && r.ring.spct === '25%' && r.ring.color[1] !== 'rgb(255, 255, 255)' && r.ring.color[2] === 'rgb(52, 211, 153)' && eq(r.ring.line.map((q) => q[0]), [30, 30]) && r.ring.line[0][1] > 5 && r.ring.line[1][1] < -5 && r.ring.words.join() === 'SHIELD,ARMOR' && r.ring.tiny === '1%' && r.ring.dead === 'hidden', r.ring);
    check('円環のゲージ: ふだん 0.4、変わっているあいだ全体が 0.8。減った側だけ光彩を出して点滅し、回復では点滅しない', eq(r.ring.rest.slice(0, 2), [0.4, 1]) && r.ring.rest[2] === 'none' && eq(r.ring.blink, [0.25, 1]) && eq(r.ring.heal.slice(0, 2), [0.8, 1]) && r.ring.heal[2] === 'none' && r.ring.glow && !r.ring.other && r.ring.settled[0] === 0.4 && r.ring.settled[1] === 'none', r.ring);
    check('円環のゲージ: 視点の回転に少し遅れて付いてきて、止まると戻る', r.lag.rest < 0.5 && r.lag.max > 5 && r.lag.max <= 20.01 && r.lag.back < 0.5 && r.lag.dot < 80, r.lag);
    check('円環のゲージ: 引き出し線は必ず一度曲がる。根元は胴の中心寄り', r.line.min > 15 && r.line.any > 5 && r.line.root > 3 && r.line.root < 25, r.line);
    check('シールド: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 53. 長押し中に指がずれても安定射撃モードに入る・メインが射程外ならサブターゲットを撃つ ---
  if (want('53')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const out = {};
      const ev = (t, x) => threeCanvas.dispatchEvent(new PointerEvent(t, { pointerId: 1, isPrimary: true, pointerType: 'touch', clientX: x, clientY: 600, bubbles: true, buttons: 1 }));
      const hold = (air, drift, jit) => {
        startMode('TEST', { seed: 1 }); window.__step(200); enemyAttackEnabled = false; autoFire = false;
        mech.pos.set(0, getGroundHeightAt(0, 45) + air, 45); mech.isGrounded = !air; mech.vel.set(30, 0, 0); mech.state = 'IDLE'; exitCoverState(mech);
        ev('pointerdown', 200);
        for (let i = 0; i < 180; i++) {
          ev('pointermove', 200 + drift * Math.min(1, Math.max(0, (i / 60 - 0.5) / 0.6)) + jit * Math.sin(i * 1.9)); window.__step(1);
          if (isStableBurstEngaged(mech)) break;
        }
        const ok = isStableBurstEngaged(mech); ev('pointerup', 200); window.__step(2); return ok;
      };
      out.hold = { ground: hold(0, 40, 0), air: hold(15, 40, 0), jitter: hold(0, 0, 0.5) };
      // サブターゲット
      startMode('TEST', { seed: 1 }); window.__step(200); enemyAttackEnabled = false; autoFire = false;
      mech.pos.set(0, getGroundHeightAt(0, 45), 45); mech.vel.set(0, 0, 0); mech.isGrounded = true; exitCoverState(mech);
      equippedArms.RIGHT = 'AR'; equippedArms.LEFT = 'AR';
      const w = WEAPONS.AR, main = enemies[0], sub = enemies[1];
      const cv = getViewportSize(), oPath = computeShotPath; let mainClear = true;
      computeShotPath = (k, ww, t) => ({ clear: t === main ? mainClear : t === sub, points: [], end: null, endKind: 'NONE' });
      enemies.forEach((e) => { if (e !== main && e !== sub) e.alive = false; });
      enterStableBurstMode(mech); mech.stableBurst.phase = 'ANCHORED';
      const at = (e, d) => { const f = camera.getWorldDirection(new THREE.Vector3()); e.pos.set(mech.pos.x + f.x * d, mech.pos.y, mech.pos.z + f.z * d); };
      const tick = (n) => { for (let i = 0; i < n; i++) updateAlertFire(main, 1 / 60); return alertFire.arms.RIGHT.target === sub; };
      camera.updateMatrixWorld(); at(sub, 40); at(main, w.maxRange - 20);
      out.sub = { inRange: tick(40) };
      mainClear = false; out.sub.blink = tick(3); mainClear = true; tick(3);          // 一瞬だけ塞がっても切り替えない
      at(main, w.maxRange + 30); out.sub.outOfRange = tick(30);                        // 射程外ならサブ
      at(main, w.maxRange - 20); out.sub.back1 = tick(3); out.sub.back = tick(30);     // 撃てる状態が続いたらメインへ戻る
      mainClear = false; out.sub.blocked = tick(30);
      computeShotPath = oPath;
      return out;
    });
    check('長押し: ブレーキ中に指がずれても・空中からでも・指が震えても、止まれば安定射撃モードに入る', r.hold.ground && r.hold.air && r.hold.jitter, r.hold);
    check('警戒射撃: メインが射程外・射線なしならサブターゲットを撃つ。一瞬の変化では切り替えない', !r.sub.inRange && !r.sub.blink && r.sub.outOfRange && r.sub.back1 && !r.sub.back && r.sub.blocked, r.sub);
    check('長押し・サブターゲット: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 47. 警戒射撃（安定射撃モード）: 範囲の表示・サブターゲットのマーカー・メインに射線が通らない腕はサブを撃つ ---
  if (want('47')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      startMode('TEST', { seed: 41 }); window.__step(20);
      enemyAttackEnabled = false; autoFire = true; mech.hp = 1e6; mech.maxHp = 1e6;
      const out = {};
      const obs = obstacles.find((o) => o.z === 16 && o.x === 0);
      obs.topY = 6;   // どの銃口の高さでも射線を塞ぐように高くする
      const ground = enemies.filter((e) => e.alive && e.kind === 'MECH');
      const [main, sub] = ground;
      for (const e of enemies) if (e !== main && e !== sub) { e.pos.set(200, 0, 200); e.homeX = 200; e.homeZ = 200; e.patrolR = 0; }
      const put = (e, x, z) => { e.pos.set(x, getFootprintGroundHeightAt(x, z, 0.95) + 0.03, z); e.homeX = x; e.homeZ = z; e.patrolR = 0; e.vel.set(0, 0, 0); };
      // 機体は遮蔽物（x -4〜4, z 16）の右端の後ろ。メインは遮蔽物の陰、サブは遮蔽物の右を抜けた先
      mech.pos.set(3.4, getGroundHeightAt(3.4, 23), 23); mech.vel.set(0, 0, 0); mech.yaw = 0; mech.pitch = 0.05;
      put(main, 0, -5); put(sub, 30, -20);
      window.__step(5);
      out.beforeStance = { active: alertFire.active };
      // 安定射撃モードに入る（止まって逆噴射を押し続ける）
      lockSystem.manualUnlockCooldown = 999;   // 入るまでは勝手にロックオンしない
      const radii = [], seqLog = [];
      let sparkJump = 0;
      for (let i = 0; i < 60; i++) {
        const sp0 = frictionSparks.length;
        queueMechCommand(mech, { type: 'RETRO', initial: i === 0 }); window.__step(1);
        if (alertFire.active) radii.push(+alertFire.radiusPx.toFixed(1));
        const ms = mech.messiahStance;
        if (ms && ms.seq > 0) { seqLog.push({ t: +ms.seq.toFixed(3), wl: +ms.wl.toFixed(2), wr: +ms.wr.toFixed(2), anc: +getAnchorVisual(mech).toFixed(2) }); if (ms.sparked && !sparkJump) { sparkJump = frictionSparks.length - sp0; window.__strikeAt = ms.seq; } if (window.__strikeAt && ms.seq >= window.__strikeAt + 0.2 && !window.__sparksLater) window.__sparksLater = frictionSparks.filter((x) => x.heat === 1 && x.streakScale === 0.05).length; }
      }
      // 入る動き: 左足 → 右足 → アンカー（足を開ききってから）。刺さった瞬間に火花
      const at = (t) => seqLog.find((x) => x.t >= t) || seqLog[seqLog.length - 1];
      out.seq = { later: window.__sparksLater || 0, t010: at(0.10), t020: at(0.18), t030: at(0.38), t050: at(0.65), lift: +stompLift(0.4).toFixed(2), sparkJump };
      out.phase = mech.stableBurst.phase;
      // ロックオンしていないので、警戒射撃範囲が捕まえる円（光彩あり）、レティクルの円の光彩は消える
      out.grow = { first: radii[0], max: Math.max(...radii), increasing: radii.every((v, i) => i === 0 || v >= radii[i - 1]), n: radii.length };
      out.unlockedRing = { capture: alertFire.captureRing };
      { playerRig.root.updateMatrixWorld(true); const inv = playerRig.root.matrixWorld.clone().invert(); const f = (leg) => +new THREE.Vector3(0, -0.42, 0).applyMatrix4(leg.shinGroup.matrixWorld).applyMatrix4(inv).x.toFixed(2); out.alertFeet = { l: f(playerRig.leftLeg), r: f(playerRig.rightLeg), half: +(playerRig.root.rotation.y - mech.legYaw).toFixed(2) }; }
      { const s0 = alertFire.spin; window.__step(30); out.spin = +(((alertFire.spin - s0) + Math.PI * 2) % (Math.PI * 2)).toFixed(3); }
      resetLockState(main);
      window.__step(1);
      out.lockedRing = { capture: alertFire.captureRing };
      // メインターゲット（遮蔽物の陰）に射線が通らないことを確かめ、サブターゲットを射線が通り範囲に入る場所へ
      const gunArm = WEAPONS[mech.equippedArms.RIGHT].isMelee ? 'LEFT' : 'RIGHT';
      const w = WEAPONS[mech.equippedArms[gunArm]];
      out.mainClear = (computeShotPath(gunArm, w, main, mech) || {}).clear;
      let placed = false;
      const diag = [];
      for (const z of [-15, -20, -25, -30, -35, -40]) for (const x of [6, 7, 8, 9, 10, 11, 12]) {
        if (placed) break;
        put(sub, x, z);
        window.__step(1);
        const inRing = alertFire.subs.includes(sub), clear = (computeShotPath(gunArm, w, sub, mech) || {}).clear;
        if (diag.length < 6) diag.push([x, z, inRing, clear]);
        if (inRing && clear) placed = true;
      }
      out.diag = diag;
      out.placed = placed;
      out.radius = alertFire.radiusPx;
      // 撃つ相手を記録
      const shots = [];
      const origFire = fireArmShot;
      fireArmShot = function (armKey, weapon, target, ...rest) { shots.push({ armKey, target: target === sub ? 'SUB' : target === main ? 'MAIN' : 'OTHER' }); return origFire.call(this, armKey, weapon, target, ...rest); };
      const st = gunArm === 'LEFT' ? lockSystem.left : lockSystem.right;
      st.reloadTimer = 0; st.pendingReload = false; st.recoilTimer = 0; st.burstRemaining = 0;
      window.__step(1);
      out.switch = { sub: alertFire.arms[gunArm].sub, target: alertFire.arms[gunArm].target === sub, aimRemaining: st.aimRemaining, lockDuration: w.lockDuration * 1 };
      // 描画: メインの◇はオレンジ半透明、サブのマーカーは赤
      let diamondSuppressed = null, subAttacking = null;
      const oD = drawLockBrackets, oS = drawAlertSubMarker;
      drawLockBrackets = (c, x, y, occ, supp) => { diamondSuppressed = supp; return oD(c, x, y, occ, supp); };
      drawAlertSubMarker = (c, x, y, att, e) => { if (e === sub) subAttacking = att; return oS(c, x, y, att, e); };
      drawOverlay2D();
      drawLockBrackets = oD; drawAlertSubMarker = oS;
      out.draw = { diamondSuppressed, subAttacking };
      for (let i = 0; i < 150; i++) window.__step(1);
      fireArmShot = origFire;
      out.shots = { sub: shots.filter((x) => x.target === 'SUB').length, main: shots.filter((x) => x.target === 'MAIN').length };
      // ロックオンしていない間は、警戒射撃範囲の中ならロックオンできる（ふだんのロックオン範囲の外でも）
      fireArmShot = origFire;
      clearLockPreservingView(null, false);
      put(main, 200, -200);
      raycastWalls.splice(raycastWalls.indexOf(obs.mesh), 1);   // 腰高の遮蔽物（2.7m）が視線を遮らないように外す
      lockSystem.manualUnlockCooldown = 0;
      { const { w: vw, h: vh } = getViewportSize(); const p2 = getEnemyCoreCenter(sub).project(camera); out.subSd = Math.round(Math.hypot((p2.x * 0.5 + 0.5) * vw - vw * layoutState.currentReticleFracX, (-p2.y * 0.5 + 0.5) * vh - vh * 0.5)); }
      for (let i = 0; i < 40 && lockSystem.lockedTarget !== sub; i++) window.__step(1);
      out.captureSub = lockSystem.lockedTarget === sub;
      clearLockPreservingView(null, false); lockSystem.manualUnlockCooldown = 999;
      put(main, 0, -5); resetLockState(main); window.__step(1);
      // 優先度と射程: 射線の判定を置き換えて（メインは通らない・サブは通る）、近い方を優先・最大射程より遠いサブは撃たない
      const origPath = computeShotPath;
      computeShotPath = (k, ww, t) => ({ clear: t !== main });
      const third = enemies.find((e) => e.alive && e.kind === 'MECH' && e !== main && e !== sub);
      const fwd = (d, side) => [mech.pos.x - Math.sin(mech.yaw) * d + Math.cos(mech.yaw) * side, mech.pos.z - Math.cos(mech.yaw) * d - Math.sin(mech.yaw) * side];
      const far = fwd(60, 0), near = fwd(25, 2.5);
      put(sub, far[0], far[1]); if (third) put(third, near[0], near[1]);
      window.__step(1);
      out.prio = { subs: alertFire.subs.length, nearFirstInList: alertFire.subs[0] === third, chosenNear: alertFire.arms[gunArm].target === third };
      if (third) put(third, 200, 200);
      const beyond = fwd(w.maxRange + 30, 0);
      put(sub, beyond[0], beyond[1]);
      window.__step(1);
      out.beyond = { inRing: alertFire.subs.includes(sub), sub: alertFire.arms[gunArm].sub, maxRange: w.maxRange };
      computeShotPath = origPath;
      out.afterExit0 = alertFire.active;
      // 撃破された時点で警戒射撃の立ち方を解く（肩幅・アンカー・腰の沈み）
      { const hp0 = mech.hp, mhp = mech.maxHp; mech.hp = 1; damagePlayer(100, mech.pos.clone()); 
        const ms = mech.messiahStance;
        out.destroyed = { dead: mech.isDestroyed, wl: +ms.wl.toFixed(2), thighZ: +Math.abs(playerRig.leftLeg.legPivot.rotation.z).toFixed(2), anchor: playerRig.leftLeg.anchor.visible, pelvis: +playerRig.pelvisGroup.position.y.toFixed(2) };
      }
      // 安定射撃モードを抜けると範囲は消える
      queueMechCommand(mech, { type: 'TAP' }); window.__step(3);
      out.afterExit = { active: alertFire.active, subs: alertFire.subs.length };
      return out;
    });
    check('警戒射撃: 安定射撃モードのときだけ、ロックオン範囲の 3 倍の警戒射撃範囲を出す', !r.beforeStance.active && r.phase === 'ANCHORED' && r.radius === 138 && !r.afterExit.active && r.afterExit.subs === 0, r);
    check('警戒射撃: メインに射線が通らなければ、範囲内で射線の通るサブターゲットへ切り替え、照準合わせは最初から', r.mainClear === false && r.placed && r.switch.sub && r.switch.target && r.switch.aimRemaining > 0, r);
    check('警戒射撃: サブターゲットを撃ち（メインは撃たない）、メインの◇はオレンジ半透明・サブのマーカーは赤', r.shots.sub > 0 && r.shots.main === 0 && r.draw.diamondSuppressed === true && r.draw.subAttacking === true, r);
    check('警戒射撃: サブターゲットは自機に近い方を優先（レティクルに近い遠くの敵より）・最大射程より遠いサブは撃たない', r.prio.subs >= 2 && r.prio.chosenNear && r.beyond.inRing && !r.beyond.sub, r);
    check('警戒射撃: 入るとロックオン範囲の円（46px）から警戒射撃範囲（138px）へ広がる', r.grow.n > 10 && r.grow.first < 80 && r.grow.max === 138 && r.grow.increasing, r.grow);
    check('警戒射撃: ロックオンしていない間は警戒射撃範囲が捕まえる円（光彩）、ロックオン中は戻る', r.unlockedRing.capture && !r.lockedRing.capture, r);
    check('警戒射撃: ロックオンしていない間は警戒射撃範囲の中ならロックオンできる', r.subSd > 70 && r.captureSub, r);
    check('警戒射撃: 範囲の円の目盛りは一定の速さで回り続ける', Math.abs(r.spin - 0.45 * 30 / 60) < 0.02, r);
    check('立ち方: 警戒射撃中は足を肩幅に開き、半身にしない', r.alertFeet.l < -0.55 && r.alertFeet.r > 0.55 && Math.abs(r.alertFeet.half) < 0.03, r.alertFeet);
    check('警戒射撃に入る動き: 左足 → 右足の順に足を上げて踏ん張り肩幅へ開き、そのあと腰を落としながらアンカーを出し、刺さった瞬間に大きく鋭い火花', r.seq.t010.wl > r.seq.t010.wr && r.seq.t010.anc === 0 && Math.abs(r.seq.t020.wl - 1) < 0.01 && r.seq.t020.wr < 0.7 && r.seq.t020.anc === 0 && Math.abs(r.seq.t030.wr - 1) < 0.01 && r.seq.t030.anc === 0 && r.seq.t050.anc === 1 && r.seq.lift > 0.9 && r.seq.sparkJump >= 30 && r.seq.later >= 20, r.seq);
    check('警戒射撃中に撃破されたら、その時点で警戒射撃の立ち方を解く', r.destroyed.dead && r.destroyed.wl < 0.7 && r.destroyed.thighZ < 0.35 && !r.destroyed.anchor && r.destroyed.pelvis === 0.84, r.destroyed);
    check('警戒射撃: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 50. コミュニティ: カードの署名・マージ・渡す範囲・絆と関係・引き継ぎ・マップの広がり ---
  if (want('50')) {
    const { page, errors, ctx } = await openPage(browser);
    const d = await page.evaluate(async () => {
      const out = {};
      const base = (over) => Object.assign({ a: 'aaaa', b: 'bbbb', last: '2026-12', ally: 0, allyWin: 0, enemy: 0, winA: 0, winB: 0, ffa: 0, ffaA: 0, ffaB: 0, killA: 0, killB: 0, observe: 0, days: 1 }, over);
      out.rel = [base({ ally: 9, enemy: 1 }), base({ enemy: 10, winA: 5, winB: 5 }), base({ enemy: 10, winA: 1, winB: 9 }), base({ ally: 5, enemy: 5 }), base({ ally: 2 })].map((r) => socialRelation(r, 'aaaa'));
      out.relOther = socialRelation(base({ enemy: 10, winA: 1, winB: 9 }), 'bbbb');
      out.bond = [socialBondValue(base({ ally: 5, enemy: 5 })), socialBondValue(base({ ally: 10 })), ...[1, 20, 200, 2000].map((n) => socialBondDepth(base({ ally: n, days: n })))];
      // 7端末（6人＋オブザーバー）の1試合: 対戦 15 組・観戦 6 組
      const w = createSocialStore('p000');
      const players = [0, 1, 2, 3, 4, 5].map((i) => ({ id: 'p00' + i, team: i % 2, rank: i + 1, kills: {} }));
      const m = { date: '2026-12-23', mode: 'TEAM', winTeam: 0, players, observer: 'p006' };
      recordSocialMatch(w, m); recordSocialMatch(w, m);
      const recs = Object.values(w.contacts);
      out.pairs = [recs.length, recs.filter((r) => r.ally + r.enemy === 2).length, recs.filter((r) => r.observe === 2).length, recs.every((r) => r.days === 1)];
      // 渡す範囲: n001-n002-n003 と並ぶとき、n001 が渡すのは直接会った n002 まで。n003 のことは渡さない
      const card = (id, rev) => ({ id, name: id, mech: '', emblem: 0, stats: { matches: rev, wins: 0, kills: 0 }, rev, updated: '2026-12-23', relay: true });
      const s = createSocialStore('n001');
      for (const id of ['n001', 'n002', 'n003', 'n004']) s.cards[id] = card(id, 2);
      s.contacts['n001|n002'] = base({ a: 'n001', b: 'n002', ally: 3, dayTag: '2026-12-23' });
      s.contacts['n002|n003'] = base({ a: 'n002', b: 'n003', ally: 3 });
      const pkg = buildSocialPackage(s, 'n001');
      out.pkg = { cards: pkg.cards.map((c) => c.id).sort(), pairs: pkg.contacts.map((r) => r.a + r.b), leak: JSON.stringify(pkg).includes('dayTag') || JSON.stringify(pkg).includes('first') };
      s.cards.n002.relay = false;
      out.hidden = buildSocialPackage(s, 'n001').cards.map((c) => c.id);
      // 橋: n003 のIDは伏せて渡す。n003 をもう観測している人だけが n002-n003 の線を引ける
      out.leak3 = JSON.stringify(pkg).includes('n003');
      const see = createSocialStore('me00'), blind = createSocialStore('me00');
      for (const t of [see, blind]) mergeSocialPackage(t, pkg, '2026-12-23');
      see.cards.n003 = card('n003', 1);
      out.bridge = [see, blind].map((t) => { mergeSocialPackage(t, openSocialBridges(t, pkg), '2026-12-23'); return [Boolean(t.contacts['n002|n003']), Object.keys(t.first).includes('n003')]; });
      const long = 'x'.repeat(119) + 'aZ09-_|';
      out.sha = await Promise.all(['', 'abc', long, long.slice(0, 55), long.slice(0, 64)].map(async (v) => socialB64(socialSha256(v)) === socialB64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))));
      // マージ: 古い更新番号・壊れた値は入らない。2回受け取っても増えない
      const t = createSocialStore('me00');
      out.merge1 = mergeSocialPackage(t, pkg, '2026-12-23');
      out.merge2 = mergeSocialPackage(t, pkg, '2026-12-24');
      out.old = mergeSocialPackage(t, { v: 1, cards: [card('n002', 1), Object.assign(card('n009', 1), { name: 5 }), Object.assign(card('n008', 1), { emblem: 99 })], contacts: [{ a: 'zz', b: 'aa', last: 'x' }] }, '2026-12-24');
      out.first = t.first.n002;
      // 本物のID・署名・引き継ぎ
      const self = await ensureSocialIdentity();
      const mine = await refreshOwnSocialCard();
      const good = await verifySocialPackage(createSocialStore(), { v: 1, cards: [mine], contacts: [] });
      const bad = await verifySocialPackage(createSocialStore(), { v: 1, cards: [Object.assign({}, mine, { stats: Object.assign({}, mine.stats, { wins: 999 }) })], contacts: [] });
      const id = self.store.meId, text = exportSocialData();
      await importSocialData(text);
      out.sign = { good: good.cards.length, bad: bad.cards.length, id: id.length, same: socialSelf.store.meId === id && (await verifySocialPackage(createSocialStore(), { v: 1, cards: [socialSelf.store.cards[id]], contacts: [] })).cards.length === 1, saved: localStorage.getItem('bm.social.v1') === exportSocialData() };
      return out;
    });
    check('コミュニティ: 関係（戦友・ライバル・天敵・腐れ縁・顔見知り）は回数から決まり、相手側からは逆に見える', d.rel.join() === 'comrade,rival,nemesis,mixed,acquaintance' && d.relOther === 'prey', d);
    check('コミュニティ: 絆は友軍でも敵でも同じだけ深まり、段階や頭打ちがない', d.bond[0] === 25 && d.bond[1] === 25 && d.bond.slice(2).every((v, i, a) => v > 0 && v < 1 && (!i || v > a[i - 1])), d.bond);
    check('コミュニティ: 6人＋オブザーバーで対戦 15 組・観戦 6 組、同じ日の会った日数は 1', d.pairs.join() === '21,15,6,true', d.pairs);
    check('コミュニティ: 渡すカードは直接会った人まで、その先の接触も渡さない。日付の内訳と初観測日は渡さない', d.pkg.cards.join() === 'n001,n002' && d.pkg.pairs.join() === 'n001n002' && !d.pkg.leak && d.hidden.join() === 'n001', d);
    check('コミュニティ: 友人の友人どうしの線は、両方を観測しているときだけ引ける。知らない人のIDは渡らない', !d.leak3 && JSON.stringify(d.bridge) === '[[true,true],[false,false]]' && d.sha.every(Boolean), d);
    check('コミュニティ: マージは2回受け取っても増えず、古い更新番号・壊れた値は入らない。初観測日は変わらない', d.merge1.cards === 2 && d.merge1.contacts === 1 && d.merge2.cards + d.merge2.contacts === 0 && d.old.cards + d.old.contacts === 0 && d.first === '2026-12-23', d);
    check('コミュニティ: 署名の合わないカードは捨て、引き継ぎデータから同じIDに戻る', d.sign.good === 1 && d.sign.bad === 0 && d.sign.id === 22 && d.sign.same && d.sign.saved, d.sign);
    await page.evaluate(() => { const raf = window.__step; document.getElementById('menuCommunityBtn').click(); raf(10); });
    const u = await page.evaluate(() => {
      const M = communityMap, seen = [], t0 = Date.now();
      for (let i = 0; i < 25; i++) { document.getElementById('communityDayBtn').click(); __step(2, 40); seen.push(Number(document.getElementById('communityPeople').textContent)); }
      __step(260, 16.7);
      const nodes = [...M.nodes.values()];
      const inScreen = nodes.every((n) => { const x = (n.x - M.cam.x) * M.cam.s + M.w / 2, y = (n.y - M.cam.y) * M.cam.s + M.h / 2; return x > -2 && x < M.w + 2 && y > M.padTop - 8 && y < M.h - M.padBottom + 8; });
      const beyond = Object.keys(M.store.cards).length - nodes.length + nodes.filter((n) => n.hop > 2).length;
      const noName = nodes.filter((n) => n.hop === 2 && !M.store.cards[n.id]).length;
      // 島: 同じ集団の人は島の中に収まり、島どうしは重ならない。知り合いどうしの距離は、全体の平均よりずっと近い
      const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), mid = (v) => v.sort((a, b) => a - b)[v.length >> 1], all = [];
      const ppl = nodes.filter((n) => n.hop);
      for (const a of ppl) for (const b of ppl) if (a.id < b.id) all.push(dist(a, b));
      const near = mid(M.edges.filter((e) => !e.mine).map((e) => dist(e.a, e.b))) / mid(all);
      const inside = ppl.filter((n) => dist(n, n.group) < n.group.r + 8).length / ppl.length;
      const apart = M.groups.every((a, i) => M.groups.every((b, j) => i <= j || dist(a, b) > a.r + b.r + 10));
      // 島の中: 会った人が2人以上なら、その重心が円の中心に一致し、だれも重ならない
      const balanced = M.groups.filter((g) => g.list.filter((n) => n.hop === 1).length > 1).every((g) => { const f = g.list.filter((n) => n.hop === 1); return Math.hypot(f.reduce((t, n) => t + n.x, 0) / f.length - g.x, f.reduce((t, n) => t + n.y, 0) / f.length - g.y) < 1; }) &&
        [...Array(80)].every((_, k) => ringSeats(k, 46).reduce((t, r) => t + r.n, 0) === k) && ppl.every((a) => ppl.every((b) => a.id >= b.id || dist(a, b) > (mapKind(a.hop).r + mapKind(b.hop).r)));
      // 帯: 両端が島の縁に付き、自分のアイコンを横切らない。タップで組の一覧
      const bands = M.bridges.length && M.bridges.every((b) => Math.abs(dist({ x: b.pts[0][0], y: b.pts[0][1] }, b.a) - mapIslandRim(b.a)) < 1 && b.pts.every((q) => Math.hypot(q[0], q[1]) > 30));
      selectMapBridge(M.bridges[0]);
      const bandInfo = M.bridge === M.bridges[0] && document.querySelectorAll('#communityDetail .community-pair').length === Math.min(5, M.bridges[0].edges.length);
      const far = nodes.find((n) => n.hop === 2 && M.store.cards[n.id]); selectMapNode(far.id);
      const detail = document.getElementById('communityDetail').textContent;
      document.getElementById('communityReplayBtn').click(); __step(3, 16.7);
      const early = Number(document.getElementById('communityPeople').textContent);
      __step(700, 16.7);
      const late = Number(document.getElementById('communityPeople').textContent), ended = !M.replay;
      document.getElementById('communityCloseBtn').click();
      return { seen, balanced, bands, bandInfo, near, inside, apart, groups: M.groups.length, inScreen, beyond, noName, detail, early, late, ended, open: M.open, real: Object.keys(socialSelf.store.contacts).length, ms: Date.now() - t0 };
    });
    check('コミュニティ: 対戦のたびに広がり、減らない', u.seen[0] > 0 && u.seen.every((v, i) => !i || v >= u.seen[i - 1]) && u.seen[24] > u.seen[0] * 3, u.seen);
    check('コミュニティ: 全体が画面に収まり、友人の友人より先は届かず、全員に名前がある', u.inScreen && u.beyond === 0 && u.noName === 0, u);
    check('コミュニティ: 集団ごとに島に分かれて重ならず、知り合いどうしは近くにいる', u.near < 0.6 && u.inside > 0.95 && u.apart && u.groups > 1, u);
    check('コミュニティ: 島の中の友人は、円の中心を基準に釣り合って並び、重ならない', u.balanced, u);
    check('コミュニティ: 集団どうしの帯は島の縁から縁へ届き、自分をよけ、タップで誰と誰かが分かる', u.bands && u.bandInfo, u);
    check('コミュニティ: 広がりの再生は少人数から始まり、最後に全員に戻る', u.early < u.late / 3 && u.late === u.seen[24] && u.ended, u);
    check('コミュニティ: 試作の対戦は、この端末の本物のデータに入らない', u.real === 0 && !u.open, u);
    const l = await page.evaluate(() => {
      const names = () => [...document.querySelectorAll('.community-row')], ids = () => names().map((r) => r.querySelector('[data-id]').dataset.id);
      const M = communityMap, out = {};
      openCommunityMap(); document.querySelector('[data-view="list"]').click();
      out.all = names().length === M.nodes.size - 1;
      const bonds = ids().map((id) => M.store.contacts[socialPairKey(M.store.meId, id)]).filter(Boolean).map(socialBondValue);
      out.order = bonds.length > 3 && bonds.every((v, i) => !i || v <= bonds[i - 1]) && ids().slice(0, bonds.length).every((id) => M.nodes.get(id).hop === 1);
      const revs = snapshotSocialRevs(M.store);
      document.getElementById('communityMatchBtn').click();
      document.querySelector('[data-filter="changed"]').click();
      const want = Object.values(M.store.cards).filter((c) => c.id !== M.store.meId && (!revs.has(c.id) || c.rev > revs.get(c.id) || communityList.changes.get(c.id) === 'observed')).map((c) => c.id).sort();
      out.changed = want.length > 0 && ids().sort().join() === want.join();
      document.querySelector('[data-filter="fof"]').click();
      out.fof = names().length > 0 && ids().every((id) => M.nodes.get(id).hop === 2);
      const target = ids()[0], s = document.getElementById('communitySearch');
      s.value = M.store.cards[target].name; s.dispatchEvent(new Event('input'));
      out.search = ids().includes(target) && ids().every((id) => (M.store.cards[id].name + M.store.cards[id].mech).includes(s.value));
      document.querySelector(`[data-id="${target}"]`).click();
      document.querySelector('[data-map]').click();
      out.toMap = communityList.view === 'map' && M.selected === target && !document.getElementById('communityDetail').hidden;
      closeCommunityMap();
      return out;
    });
    const day = await page.evaluate(() => {
      const d = createSocialDemo(7), dates = {};
      for (let i = 0; i < 200; i++) { const r = d.playMatch(); dates[r.date] = (dates[r.date] || 0) + 1; }
      const n = Object.values(dates).slice(0, -1), mine = Object.values(d.store.contacts).filter((r) => r.a === d.store.meId || r.b === d.store.meId);
      const e = createSocialDemo(7), r1 = e.playMatch(), r2 = e.playDay();
      return { min: Math.min(...n), max: Math.max(...n), days: Object.keys(dates).length, ok: mine.every((r) => r.days <= Object.keys(dates).length && r.days <= socialMatchCount(r) + r.observe), sameDay: r1.date === r2.date, sum: r2.matches + 1 === n[0] };
    });
    check('コミュニティ: 試作の対戦は1日に 3〜10 試合。会った日数は日数分だけ増え、「1日遊ぶ」はその日の残りを遊ぶ', day.min >= 3 && day.max <= 10 && day.ok && day.sameDay && day.sum, day);
    check('プレイヤーリスト: 全員が並び、既定は絆の深い順（会った人が先）', l.all && l.order, l);
    check('プレイヤーリスト: 対戦のあと「今回の変化」に、増えた人と更新された人だけが出る', l.changed, l);
    check('プレイヤーリスト: 絞り込み・検索・「マップで見る」', l.fof && l.search && l.toMap, l);
    check('コミュニティ: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 51. 対人VS の QR 読み取り（偽のカメラ）: Wi-Fi の QR はつなぎ方の画面を出して招待の読み取りに戻り、招待の QR は小さく傾いて写っても読める ---
  if (want('51')) {
    const os = require('os');
    const { execFileSync } = require('child_process');
    const http = require('http');
    let out = {};
    try {
      // 招待の QR（誤り訂正 L）と Wi-Fi の QR の画像を作る（ゲームと同じ部品で SVG → PNG）
      const qrcode = new Function(fs.readFileSync(path.join(ROOT, 'js', 'lib', 'qrcode.js'), 'utf8') + ';return qrcode;')();
      const code = 'BM1|a|1|28hD|vUiOsFc9EeTqkKRghphkmj2s|a|jYFqOyjPZzYv-qqZIeSAwOPFaBmI8qWjseoy7W_NooY|47493c8b-f290-4a6e-818f-856bfadfe23f.local 45138,240a:61:5235:456b:88b7:1beb:53a3:d523 45139';
      const svgFile = (text, ec, name) => { const q = qrcode(0, ec); q.addData(text, 'Byte'); q.make(); const f = path.join(os.tmpdir(), name + '.svg'); fs.writeFileSync(f, q.createSvgTag(8, 32)); return f; };
      const png = (svg) => { const f = svg.replace(/\.svg$/, '.png'); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', svg, f]); return f; };
      const wifiPng = png(svgFile('WIFI:T:WPA;S:BM-Host;P:secret123;;', 'M', 'bm-wifi-qr'));
      const invitePng = png(svgFile(code, 'L', 'bm-invite-qr'));
      // 1.5秒 Wi-Fi の QR（大きく）→ 招待の QR（画面の高さの 26%・少し傾けてぼかす）を 1920×1080 の映像に
      const y4m = path.join(os.tmpdir(), 'bm-net-scan.y4m');
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-loop', '1', '-t', '1.5', '-i', wifiPng, '-loop', '1', '-t', '6', '-i', invitePng, '-filter_complex',
        '[0]scale=-2:600,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x3a3a3a,format=yuv420p,fps=10[a];' +
        '[1]scale=-2:280,rotate=0.08:c=0x3a3a3a:ow=rotw(0.08):oh=roth(0.08),gblur=sigma=1.2,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x3a3a3a,format=yuv420p,fps=10[b];[a][b]concat=n=2:v=1[v]',
        '-map', '[v]', y4m]);
      const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' };
      const server = http.createServer((req, res) => {
        const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
        if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
      });
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      const camBrowser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${y4m}`] });
      const c = await camBrowser.newContext({ viewport: { width: 390, height: 844 } });
      await c.addInitScript(() => { window.BM_SKIP_INTRO = true; localStorage.setItem('bm.pilotProfile.v1', JSON.stringify({ pilot: 't', mech: 'm', emblem: 0 })); });
      const p = await c.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      await p.route(/three(\.min)?\.js/, (r) => r.fulfill({ body: fs.readFileSync(process.env.THREE_JS, 'utf8'), headers: { 'Content-Type': 'application/javascript', 'Access-Control-Allow-Origin': '*' } }));
      await p.goto(`http://localhost:${server.address().port}/dist/BallisticMessiah.html?area=TEST_ARENA`);
      await p.waitForFunction(() => typeof netOpenScanner === 'function', null, { timeout: 60000, polling: 100 });
      // 「参加する」の読み取りで Wi-Fi の QR → つなぎ方の画面（ネットワーク名・パスワードのコピー）→「招待QRを読む」で読み取りに戻る（00228）
      await p.evaluate(() => { window.__scanned = null; openNetLobby(); netOpenScanner('test', (t) => { window.__scanned = t; }, 'join'); });
      out.wifiNote = await p.waitForFunction(() => !document.querySelector('[data-net-panel="wifijoin"]').hidden, null, { timeout: 8000, polling: 100 }).then(() => true, () => false);
      out.wifiPanel = await p.evaluate(() => ({ ssid: document.getElementById('netWifiSsid').textContent, steps: document.getElementById('netWifiSteps').textContent,
        passHidden: !document.querySelector('#netOverlay').innerText.includes('secret123'), pass: netLobby.wifiPass, copyBtn: !document.getElementById('netWifiCopyBtn').hidden, camStopped: !netLobby.scanStream }));
      out.notTakenAsInvite = await p.evaluate(() => window.__scanned === null);
      out.parse = await p.evaluate(() => netParseWifiQr('WIFI:S:My\\;Net\\:1;T:WPA;P:p\\\\a\\"ss;H:false;;'));
      await p.click('#netWifiResumeBtn');
      out.read = await p.waitForFunction(() => window.__scanned, null, { timeout: 15000, polling: 100 }).then(() => true, () => false);
      out.text = await p.evaluate(() => window.__scanned);
      out.res = await p.evaluate(() => { const t = netLobby.scanStream; return t ? null : 'closed'; });
      out.guide = await p.evaluate(() => !!document.querySelector('.net-scan-guide'));
      out.errors = errs;
      await camBrowser.close(); server.close();
      out.match = out.text === code;
    } catch (e) { out.fail = e.message; }
    const wp = out.wifiPanel || {}, pr = out.parse || {};
    check('対人VS の読み取り: 参加の読み取りで Wi-Fi の QR → つなぎ方の画面（ネットワーク名・設定の手順・パスワードはコピーだけで画面に出さない）、招待として扱わない', out.wifiNote && out.notTakenAsInvite && wp.ssid === 'BM-Host' && wp.steps.includes('BM-Host') && wp.passHidden && wp.pass === 'secret123' && wp.copyBtn && wp.camStopped, out);
    check('対人VS の読み取り: Wi-Fi の QR の文字の解釈（\\ ; : " のエスケープ）', pr.ssid === 'My;Net:1' && pr.pass === 'p\\a"ss' && pr.type === 'WPA', pr);
    check('対人VS の読み取り: 小さく傾いてぼけた招待の QR（誤り訂正 L）も読み、カメラを止める', out.read && out.match && out.res === 'closed' && out.guide && out.errors.length === 0, out);
  }

  // --- 52. エンブレム: 数値と文字列の変換・エディタの操作・登録への反映・特定の相手のエンブレムを隠す ---
  if (want('52')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(async () => {
      const out = {}, $ = (q) => document.querySelector(q);
      let k = 0; const seq = () => ((k = (k * 16807 + 11) % 2147483647) / 2147483647);
      out.round = Array.from({ length: 50 }, () => encodeEmblem(makeRandomEmblem(seq))).every((c) => encodeEmblem(decodeEmblem(c)) === c && isValidEmblem(c));
      const full = encodeEmblem(Array.from({ length: 20 }, () => ({ p: 0, x: 99, y: -99, w: 9, h: 0, r: -300, c: 0, f: 0 })));
      out.full = [decodeEmblem(full).length, full.length];
      out.bad = ['e1.', 'e1.AAAA', 'e1.<svg>', 'x', 8, -1, 1.5, null, full + 'AAAAAAAAAAA', 'hidden'].map(isValidEmblem);
      out.unknownPart = emblemMarkup(encodeEmblem([{ p: 250, x: 0, y: 0, w: 1, h: 1, r: 0, c: 200, f: 0 }])).includes('undefined');
      out.parts = emblemPartCount();
      // エディタ
      $('#menuPilotSetupBtn').click(); $('#pilotEmblemMakeBtn').click();
      out.start = emblemEditor.layers.length;
      $('#emblemAddBtn').click(); $('[data-part="18"]').click();
      $('[data-tab="color"]').click(); $('[data-color="5"]').click();
      $('[data-tab="adjust"]').click();
      const x = $('#emblemSliders [data-k="x"]'); x.value = 12; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true }));
      $('#emblemMirrorBtn').click();
      const L = emblemEditor.layers;
      out.mirror = [L.length, L[2].p, L[2].c, L[2].x, L[3].x, L[3].f];
      $('#emblemDelBtn').click(); $('#emblemUndoBtn').click();
      out.undo = emblemEditor.layers.length;
      for (let i = 0; i < 20; i++) { const b = $('#emblemDupBtn'); if (!b.disabled) b.click(); }
      out.max = [emblemEditor.layers.length, $('#emblemDupBtn').disabled, $('#emblemAddBtn').disabled];
      $('#emblemRandomBtn').click();
      $('#emblemOkBtn').click(); $('#pilotSetupOkBtn').click();
      const saved = JSON.parse(localStorage.getItem('bm.pilotProfile.v1')).emblem;
      out.saved = isCustomEmblem(saved) && $('#pilotBadge svg').innerHTML.includes('transform');
      await ensureSocialIdentity(); const card = await refreshOwnSocialCard();
      out.card = card.emblem === saved && (await verifySocialPackage(createSocialStore(), { v: 1, cards: [card], contacts: [] })).cards.length === 1;
      // 隠す
      openCommunityMap(); $('#communityDayBtn').click();
      const M = communityMap, id = [...M.nodes.values()].find((n) => n.hop === 1).id;
      selectMapNode(id);
      const svg = () => $('#communityDetail .community-emblem').innerHTML, was = svg();
      $('#communityDetail [data-hide-emblem]').click();
      out.hide = [svg() !== was, svg().includes('stroke-dasharray'), M.store.hiddenEmblems.join() === id, JSON.stringify(buildSocialPackage(M.store, M.store.meId)).includes('hiddenEmblems')];
      $('#communityDetail [data-hide-emblem]').click();
      out.back = svg() === was;
      closeCommunityMap();
      BMNet.peerProfile = { t: 'hello', pilot: 'a', mech: 'b', emblem: saved, sid: 'peer0001' };
      const net = [netPeerEmblem(BMNet.peerProfile)]; toggleNetPeerEmblem(); net.push(netPeerEmblem(BMNet.peerProfile), netPeerEmblem({ emblem: saved, sid: 'peer0001' }), netPeerEmblem({ emblem: '<img>' }));
      out.net = net[0] === saved && net[1] === 'hidden' && net[2] === 'hidden' && net[3] === 0;
      BMNet.peerProfile = null;
      return out;
    });
    check('エンブレム: 数値⇔文字列が往復し、16枚・180文字以内。壊れた値は受け付けない', r.round && r.full[0] === 16 && r.full[1] <= 180 && r.bad.every((v) => v === false) && !r.unknownPart, r);
    check('エンブレムエディタ: 追加・パーツ・色・位置・対称に複製・元に戻す・上限16枚', r.start === 2 && r.mirror.join() === '4,18,5,12,-12,1' && r.undo === 4 && r.max.join() === '16,true,true', r);
    check('エンブレムエディタ: 登録とプレイヤーカード（署名つき）に反映される', r.saved && r.card, r);
    check('エンブレム: 特定の相手のものを隠し、戻せる。設定は外へ渡さない（対人VS の相手も）', r.hide.join() === 'true,true,true,false' && r.back && r.net, r);
    check('エンブレム: ページ例外なし', errors.length === 0, errors);
    console.log('  パーツ数 ' + r.parts);
    await ctx.close();
  }

  // --- 61. モデル・モーションビューワー: 全モデル・全モーションの記録、再生・コマ送り、ポーズ、コピー、ゲームへの影響なし ---
  if (want('61')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(async () => {
      const out = {}, V = modelViewer, $ = (id) => document.getElementById(id);
      let copied = null;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { copied = t; } } });
      $('startTestModeBtn').click(); $('testBattleStartBtn').click(); __step(30);
      const state = () => JSON.stringify([simTick, simTime, gameModeState.screen, worldFxMuted, mech.pos, mech.hp, scene.children.length, playerRig.leftLeg.legPivot.rotation.x, enemies.map((e) => [e.pos, e.hp])]);
      const before = state();
      $('drawerViewerBtn').click(); __step(3);
      out.open = V.open && getComputedStyle($('overlay2d')).display === 'none' && getComputedStyle($('viewerOverlay')).display !== 'none';
      // 全部の組み合わせ: NaN がない・コマごとに違う（待機・浮遊以外）・同じ動きを記録し直すと同じ
      // 設計中のモデルは、選ぶまで読み込まない。選ぶと読み込んでから切り替わる
      $('viewerModel').value = 'DESIGN_IRONCLAD'; const lazy = !designModel.data && V.model.kind !== 'DESIGN'; $('viewerModel').dispatchEvent(new Event('change', { bubbles: true }));
      await loadDesignModelFile(); await new Promise((r2) => setTimeout(r2, 0)); out.design = [lazy, V.model.key];
      out.bad = []; out.count = 0; out.links = [1, 1]; out.floor = [];
      for (const md of V.models) {
        setViewerModel(md.key);
        for (const mo of getViewerMotions(md.kind)) {
          setViewerMotion(mo.key); out.count++;
          const c = V.clip, nan = c.some((a) => a.some((v) => !Number.isFinite(v)));
          const moves = c.some((a) => a.slice(0, V.nodes.length * 10).some((v, i) => Math.abs(v - c[0][i]) > 0.02));
          if (nan || (!['IDLE', 'D_BASE', 'W_STILL'].includes(mo.key) && !moves) || viewerMotionLabel(mo.key).startsWith('viewer.')) out.bad.push([md.key, mo.key, nan, moves]);
          if (md.kind !== 'DESIGN') continue;
          // ポーズの途中でも、ばね・人工筋肉の伸び縮みが無理のない範囲・足が床から離れすぎず、もぐらない（走る・歩く・踏み込みは片足が浮く）
          for (const q of [0.12, 0.2, 0.5]) {
            setViewerFrame(Math.round((c.length - 1) * q)); updateDesignLinks(V.rig);
            for (const k of V.rig.links) for (const m of k.ends) if (m && k.s) { out.links[0] = Math.min(out.links[0], m.scale.y); out.links[1] = Math.max(out.links[1], m.scale.y); }
            if (md.key !== 'DESIGN_IRONCLAD') continue;
            let low = 9; const w = new THREE.Vector3(); V.rig.root.updateMatrixWorld(true);
            V.rig.root.traverse((o) => { if (!o.isMesh || !/^(foot|ball)/.test(o.parent.name)) return; const g = o.geometry, a2 = g.attributes.position; for (let i = 0; i < g.index.count; i += 3) low = Math.min(low, w.fromBufferAttribute(a2, g.index.getX(i)).applyMatrix4(o.matrixWorld).y); });
            out.floor.push([mo.key, q, +low.toFixed(3)]);
          }
        }
      }
      setViewerModel('PLAYER_HRAESVELGR'); setViewerMotion('JUMP');
      // 記録し直しても同じ: 自機は体の置き場所（息づかい・見回しは毎回ちがう）、地上の敵メカは全部の関節
      const again = (mo, pick) => { setViewerMotion(mo); const a = V.clip.map(pick); setViewerMotion(mo); return Math.max(...V.clip.map(pick).map((x, f) => x.reduce((q, v, i) => Math.max(q, Math.abs(v - a[f][i])), 0))); };
      const ri = V.nodes.indexOf(V.rig.root) * 10; out.diff = again('JUMP', (x) => Array.from(x.slice(ri, ri + 10)));
      const enemy = V.models.find((x) => x.group === 'enemy').key; setViewerModel(enemy); const all = V.nodes.length * 10; out.diff = Math.max(out.diff, again('WALK', (x) => Array.from(x.slice(0, all)))); out.same = out.diff < 1e-4;
      setViewerModel('PLAYER_HRAESVELGR'); setViewerMotion('JUMP');
      const ys = V.clip.map((x) => x[V.nodes.indexOf(V.rig.root) * 10 + 1]);
      out.jump = [Math.max(...ys), ys[ys.length - 1]];
      // 再生・停止・コマ送り
      setViewerPlaying(true); __step(20); out.played = V.frame;
      $('viewerPlayBtn').click(); const f0 = V.frame; __step(10); out.stopped = V.frame === f0;
      const tap = (id) => { for (const t of ['pointerdown', 'pointerup']) $(id).dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 9 })); };
      tap('viewerNextBtn'); const f1 = V.frame; tap('viewerPrevBtn'); tap('viewerPrevBtn'); out.steps = [f1 - f0, V.frame - f0];
      // 床を離れた回り込み（1本指）と、2本指の拡大
      const ev = (t, id, x, y) => $('viewerStage').dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: id, clientX: x, clientY: y, button: 0 }));
      setViewerView(Math.PI, 0); __step(30);
      const y0 = V.cam.yaw; ev('pointerdown', 1, 20, 130); ev('pointermove', 1, 70, 150); ev('pointerup', 1, 70, 150); out.orbit = V.cam.yaw !== y0 && V.cam.pitch > 0;
      const d0 = V.cam.dist; ev('pointerdown', 1, 20, 130); ev('pointerdown', 2, 60, 130); ev('pointermove', 2, 140, 130); ev('pointerup', 2, 140, 130); ev('pointerup', 1, 20, 130); out.zoom = V.cam.dist < d0;
      // 関節の丸印を引っぱる
      setViewerView(Math.PI, 0); __step(30);
      const arm = V.bones.find((b) => b.name === 'upperarm_l'), scr = (v) => { v.project(V.camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; };
      const p = scr(arm.getWorldPosition(new THREE.Vector3())), tip0 = scr(getViewerBoneTip(arm)), base = arm.rotation.toArray().slice(0, 3);
      ev('pointerdown', 1, ...p); out.sel = V.sel.name; ev('pointermove', 1, p[0] + 40, p[1]); ev('pointerup', 1, p[0] + 40, p[1]); __step(1);
      out.follow = scr(getViewerBoneTip(arm))[0] - tip0[0];   // 先が指の向き（右）へ動く
      $('viewerAxis_x').value = 45; $('viewerAxis_x').dispatchEvent(new Event('input', { bubbles: true })); $('viewerAxis_x').dispatchEvent(new Event('change', { bubbles: true }));
      out.slider = Math.round(arm.rotation.x * 180 / Math.PI);
      $('viewerMirrorBtn').click(); const armR = V.bones.find((b) => b.name === 'upperarm_r');
      out.mirror = Math.abs(armR.rotation.x - arm.rotation.x) < 1e-6 && Math.abs(armR.rotation.z + arm.rotation.z) < 1e-6;
      const posed = arm.rotation.x; tap('viewerNextBtn'); const other = arm.rotation.x; tap('viewerPrevBtn'); out.keep = arm.rotation.x === posed && other !== posed;
      // コピー
      $('viewerCopyModelBtn').click(); out.cModel = copied; $('viewerCopyMotionBtn').click(); out.cMotion = copied; $('viewerCopyAllBtn').click(); out.cAll = copied;
      $('viewerPoseResetBtn').click(); out.reset = Math.abs(arm.rotation.x - base[0]) < 1e-6 && !V.edits.size;
      $('viewerUndoBtn').click(); out.undo = Math.abs(arm.rotation.x - posed) < 1e-6;
      $('viewerCloseBtn').click();
      out.untouched = state() === before; out.closed = !V.open && getComputedStyle($('overlay2d')).display !== 'none';
      const t = simTick; __step(10); out.resumed = simTick - t;
      return out;
    });
    check(`ビューワー: 全モデル・全モーション（${r.count} 通り）を記録でき、記録し直しても同じ`, r.open && r.count > 90 && r.bad.length === 0 && r.same && r.jump[0] > 2 && r.jump[1] < 0.01, r);
    check('ビューワー: 設計中のモデルは選んだときに読み込む。ばね・人工筋肉の伸び縮みが無理なく、足が床に着く（走るときだけ宙に浮く）', r.design.join() === 'true,DESIGN_IRONCLAD' && r.links[0] > 0.5 && r.links[0] < 0.99 && r.links[1] < 2.05 && r.floor.length === 42 && r.floor.every((f) => f[0] === 'D_RUN' ? f[2] > 0 : Math.abs(f[2]) < 0.05), r);
    check('ビューワー: 再生・停止・コマ送り・コマ戻し・回り込み・2本指の拡大', r.played > 10 && r.stopped && r.steps.join() === '1,-1' && r.orbit && r.zoom, r);
    check('ビューワー: 丸印を引くと関節が指の向きへ回る。スライダー・反対側へ写す・コマごとに覚える・元に戻す', r.sel === 'upperarm_l' && r.follow > 5 && r.slider === 45 && r.mirror && r.keep && r.reset && r.undo, r);
    check('ビューワー: モデル名・モーション名・まとめ（コマと関節の角度つき）をコピー', r.cModel.includes('[PLAYER_HRAESVELGR]') && r.cMotion.includes('[JUMP]') && r.cAll.includes('upperarm_l: 45'), r);
    check('ビューワー: 閉じるとゲームは開く前のまま続く・ページ例外なし', r.untouched && r.closed && r.resumed >= 9 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 62. エフェクトビューワー: 全エフェクト、コマ戻しの再現、地面・形の切り替え、ゲームの物を預かって全部戻す ---
  if (want('62')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'VOXEL_CITY', shield: true });
    const r = await page.evaluate(() => {
      const out = {}, V = modelViewer, F = viewerFx, $ = (id) => document.getElementById(id);
      let copied = null;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { copied = t; } } });
      $('startTestModeBtn').click(); $('testBattleStartBtn').click(); __step(60);
      spawnProjectile(mech.pos.clone().setY(mech.pos.y + 20), new THREE.Vector3(0, 0.3, -1).normalize(), 40, 1, bmHex('red-500'), false);   // 飛んでいる弾も預けて戻す
      __step(2);
      const state = () => JSON.stringify([simTick, simTime, gameModeState.screen, simRng.getState(), MechAudio.isEnabled(), mech.pos, mech.hp, scene.children.length, scene.children.filter((o) => o.visible).length, enemies.map((e) => [e.pos, e.hp]), obstacles.length, projectiles.map((p) => p.pos), vaporTrails.length, getGroundHeightAt(5, 9), scene.background.getHex(), scene.fog.density, camera.position, slashEffectTimer]);
      const calm = () => { particles.length = 0; syncParticleInstances(); clearGroundFrictionEffects(); clearBladeTrails(); };
      calm(); const before = state();
      $('drawerFxViewerBtn').click(); __step(2);
      out.open = V.open && V.mode === 'fx' && enemies.length === 0 && getGroundHeightAt(5, 9) === 0;
      setViewerPlaying(false);
      // いま出ている物のあらまし（粒・火花・土煙・土くれ・爆発・弾・航跡・一瞬の光・輪・シールド・噴射の粒）
      const snap = () => { const n = (a) => a.length, act = (a) => a.filter((x) => x.active).length; return [n(particles), n(frictionSparks), n(frictionClods), act(frictionDustPool), act(blastDustPool), n(areaExplosions), n(projectiles), n(activeGrenades), vaporTrails.filter((x) => x.points.length > 1).length, act(muzzleFlashPool), act(sonicBooms), F.m && F.m.shieldFx && F.m.shieldFx.ball.visible ? 1 : 0, V.rig.jetSprays.reduce((a, s) => a + s.n, 0)]; };
      const exact = () => JSON.stringify([snap(), particles.slice(0, 40).map((p) => [p.x, p.y, p.z]), frictionSparks.slice(0, 40).map((p) => [p.x, p.y, p.life]), blastDustPool.filter((p) => p.active).map((p) => [p.x, p.mat.opacity]), V.rig.root.position]);
      out.bad = []; out.count = 0;
      for (const e of VIEWER_EFFECTS) {
        setViewerEffect(e.key); out.count++;
        const n = getViewerLength(); let any = 0, mid = null;
        for (let f = 0; f < n; f++) { setViewerFrame(f); const s = snap(); if (s.some((v, k) => v > 0 && k !== 8)) any++; if (f === 20) mid = exact(); }
        __step(1);
        setViewerFrame(20); const same = exact() === mid;   // コマ戻し
        if (!any || !same || JSON.stringify(mid).includes('null,null') || viewerEffectLabel(e).startsWith('viewer.')) out.bad.push([e.key, any, same]);
      }
      const at = (key, f) => { setViewerEffect(key); setViewerFrame(f); return snap(); };
      out.muzzle = [at('SHOT_AR', 6)[9], at('SHOT_AR', 9)[9] <= 1];
      out.atr = at('SHOT_ATR', 20)[5]; out.grenade = [at('GRENADE', 20)[7], at('GRENADE', getViewerLength() - 100)[5]];
      const hard = at('MOVE_SLIDE_R', 60); $('viewerGroundBtn').click(); const soft = snap(); $('viewerGroundBtn').click();
      out.ground = [hard[1] > 0 && hard[3] === 0, soft[3] > 0 && soft[1] === 0];
      setViewerEffect('BLAST_ATR'); setViewerFrame(15); const s1 = exact(); $('viewerSeedBtn').click(); out.seed = exact() !== s1; F.seed = 1;
      $('viewerCopyMotionBtn').click(); out.name = copied; $('viewerCopyAllBtn').click(); out.all = copied;
      setViewerPlaying(true); const f0 = V.frame; __step(10); out.play = V.frame - f0;
      setViewerMode('motion'); __step(2); out.back = !F.active && enemies.length > 0 && V.clip.length > 0;
      setViewerMode('fx'); __step(2);
      $('viewerCloseBtn').click();
      const after = state(); out.restored = after === before; if (!out.restored) out.diff = [before.slice(0, 900), after.slice(0, 900)];
      out.random = fxRandom() !== fxRandom() && fxRandomSource === null;
      const t = simTick; __step(10); out.resumed = simTick - t;
      return out;
    });
    check(`エフェクトビューワー: 全 ${r.count} 種が出て、コマを戻しても同じ`, r.open && r.count > 25 && r.bad.length === 0, r);
    check('エフェクトビューワー: 弾は地面に当たり爆発・榴弾・一瞬の光・硬い地面は火花／土は土煙・形の切り替え・再生', r.muzzle[0] === 1 && r.muzzle[1] && r.atr === 1 && r.grenade.join() === '1,1' && r.ground.every(Boolean) && r.seed && r.play >= 9, r);
    check('エフェクトビューワー: 名前とまとめをコピー', r.name.includes('[BLAST_ATR]') && r.all.split('\n').length === 3, r);
    check('エフェクトビューワー: 切り替え・閉じると、弾・敵・地形・乱数・音・カメラが開く前のまま。ページ例外なし', r.back && r.restored && r.random && r.resumed >= 9 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 63. HUDエディタ: 本物の HUD を動かす・大きさ・濃さ、縦横別々、保存と読み直し、書き出し、閉じると元のまま ---
  if (want('63')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2); await page.mouse.move(...to); await page.mouse.up(); await page.evaluate(() => __step(1)); };
    const box = (key, n = 0) => page.evaluate(([k, i]) => { const b = hudEditor.boxes.filter((x) => x.key === k)[i]; return [b.x + b.w / 2, b.y + b.h / 2, b.w, b.h]; }, [key, n]);
    const r = await page.evaluate(() => {
      const out = {}, $ = (id) => document.getElementById(id);
      window.__copied = null;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } });
      $('startTestModeBtn').click(); $('testBattleStartBtn').click(); __step(60);
      window.__state = () => JSON.stringify([simTick, simTime, gameModeState.screen, simRng.getState(), mech.pos, mech.yaw, mech.hp, mech.equippedArms, saveHudEditBack(), lastHandedSide, camera.position, camera.quaternion, camera.fov, springCam.camDistScale, playerRig.root.position, reticleBox.className, reticleTag.className, commsHud.className, commsText.textContent, killerInfo.className, document.body.className]);
      out.none = [...document.querySelectorAll('#viewport [style]')].filter((e) => e.style.translate || e.style.scale).length === 0 && !document.documentElement.style.cssText.includes('--hud-a');
      window.__before = __state();
      $('drawerHudEditBtn').click(); __step(5);
      out.open = hudEditor.open && simTick === JSON.parse(__before)[0];
      out.keys = HUD_PARTS.filter((p) => !p.slot).map((p) => p.key).filter((k) => { selectHudPart(k); __step(1); return !hudEditor.boxes.some((b) => b.key === k && b.w > 5 && b.h > 5) || hudEditLabel(k).startsWith('hudedit.') || !$('hudEditPanel').offsetHeight; });
      selectHudPart('toast'); __step(1);   // パネルは反対側（下）へ
      return out;
    });
    // 指で動かす: 行動の通知を右下へ。左の武器を外へ → 右も外へ。SWAP はボタンとして反応しない
    const t0 = await box('toast'); await drag(t0, [t0[0] + 30, t0[1] + 50]); const t1 = await box('toast');
    await page.evaluate(() => { selectHudPart('oor'); __step(1); }); const wl0 = await box('oor', 0), wr0 = await box('oor', 1); await drag(wl0, [wl0[0] - 20, wl0[1] + 10]); const wl1 = await box('oor', 0), wr1 = await box('oor', 1);
    // 自機ゲージの文字は1つずつ動く。円を大きくしていても指と同じだけ動く。円を動かすと一緒に動く
    const texts = {}; for (const k of ['shield_pct', 'armor_pct', 'shield_label', 'armor_label']) {
      await page.evaluate(() => { selectHudPart('swap'); setHudPart('gauge', { s: 1.5 }); __step(1); });
      const a = await box(k), others = await page.evaluate((k) => JSON.stringify(hudEditor.boxes.filter((b) => b.key !== k)), k); await drag(a, [a[0] + 33, a[1] + 60]); const b = await box(k);
      texts[k] = [b[0] - a[0], b[1] - a[1], others === await page.evaluate((k) => JSON.stringify(hudEditor.boxes.filter((b) => b.key !== k)), k)];
      await page.evaluate((k) => { setHudPart(k, { x: 0, y: 0 }); }, k);
    }
    const follow = await page.evaluate(() => { __step(1); const at = () => hudEditor.boxes.filter((b) => ['gauge', 'shield_pct', 'armor_label'].includes(b.key)).map((b) => b.y); const a = at(); setHudPart('gauge', { y: 40 }); __step(1); const b = at(); setHudPart('gauge', { y: 0, s: 1 }); saveHudLayout(); __step(1); return b.map((y, i) => y - a[i]); });
    // 画面の外へは中心が出ない
    await page.evaluate(() => { selectHudPart('swap'); __step(1); }); const s0 = await box('swap'); await drag(s0, [s0[0], 5]); const s1 = await box('swap');
    const r2 = await page.evaluate(() => {
      const out = {}, $ = (id) => document.getElementById(id);
      const mid = (key, n = 0) => { __step(1); const b = hudEditor.boxes.filter((x) => x.key === key)[n]; return [b.x + b.w / 2, b.y + b.h / 2, b.w]; };
      // 大きさを変えても中心は動かない（中央寄せの部品も、描画側の部品も）
      out.scale = ['toast', 'timer', 'comms', 'badge', 'swap', 'locktag', 'gauge', 'shield_pct', 'armor_pct', 'shield_label', 'armor_label', 'compass', 'killer', 'engage'].filter((k) => { selectHudPart(k); const a = mid(k); const z = k === 'gauge' ? 0.7 : 1.4; setHudPart(k, { s: z });   /* 自機ゲージは画面の端に収める動きがあるので小さくして確かめる */ const b = mid(k); setHudPart(k, { s: 1 }); return Math.abs(a[0] - b[0]) > 1.5 || (k !== 'compass' && Math.abs(a[1] - b[1]) > 1.5) || Math.abs(b[2] / a[2] - z) > (k === 'gauge' ? 0.12 : 0.03); });
      // 濃さ: 値を表す HUD はふだんの濃さだけ、範囲は 0.2〜0.8
      setHudPart('gauge', { a: 0.5 }); setHudPart('oor', { a: 0.05 }); setHudPart('toast', { a: 2 }); setHudPart('comms', { a: 0.4 }); setHudPart('buttons', { a: 0.4 });
      __step(60);
      out.alpha = [mechGaugeBody.style.opacity, getHudPart('oor').a, getHudPart('toast').a, getComputedStyle(commsHud).opacity, getComputedStyle($('hudBtnRow1')).opacity];
      selectHudPart('timer'); __step(1);
      const sl = $('hudEditScale'); sl.value = 1.3; sl.dispatchEvent(new Event('input')); sl.dispatchEvent(new Event('change'));
      out.slider = getHudPart('timer').s; $('hudEditUndoBtn').click(); out.undo = getHudPart('timer').s;
      const nb = document.querySelector('[data-nudge="1,0"]'); nb.dispatchEvent(new Event('pointerdown')); nb.dispatchEvent(new Event('pointerup')); out.nudge = getHudPart('timer').x;
      $('hudEditResetBtn').click(); out.reset = JSON.stringify(getHudPart('timer'));
      $('hudEditPreviewBtn').click(); out.preview = getComputedStyle($('hudEditPanel')).visibility; setHudEditPreview(false);
      $('hudEditCopyBtn').click(); out.copied = window.__copied;
      const code = window.__copied.match(/const HUD_LAYOUT_BASE = ([\s\S]*?\n\});/)[1]; out.code = JSON.stringify(new Function('return ' + code)());
      const saved = JSON.parse(localStorage.getItem('bm.hudLayout.v1'));
      out.saved = JSON.stringify(saved.portrait.toast); out.parse = JSON.stringify(parseHudOverrides(saved)) === JSON.stringify(hudLayout.over);
      out.dirty = JSON.stringify(parseHudOverrides({ portrait: { nope: { x: 1, y: 1, s: 1, a: 1 }, toast: { x: 'a' }, swap: { x: 1, y: 2, s: 99, a: 9 } }, landscape: 3 }));
      return out;
    });
    // 横画面: 縦の変更は効かない。左手で SWAP と名前の x が反転
    // 武器を1つずつ: 選んだ武器の名前だけが出て、機体の装備も替わる。相手・カバーの見本は選んだときだけ出て、動かした分だけ動く
    const wv = await page.evaluate(() => {
      const out = { one: [], foe: [], moved: {} }, $ = (id) => document.getElementById(id), arms = JSON.stringify(equippedArms), n = (k) => hudEditor.boxes.filter((b) => b.key === k).length;
      const chips = () => [...$('hudEditWeapons').children].map((b) => b.dataset.weapon).filter((v) => v.includes(':'));
      selectHudPart('swap'); __step(1); out.hidden = [$('hudEditWeapons').hidden, n('foe_name'), n('foe_wname'), n('cover')].join();
      for (const [sel, L, list] of [['wname', weaponLabels, out.one], ['foe_wname', weaponLabelsFoe, out.foe]]) {
        selectHudPart(sel); __step(1);
        for (const c of chips()) {
          $('hudEditWeapons').querySelector(`[data-weapon="${c}"]`).click(); __step(1);
          const [arm, slot] = c.split(':'), key = equippedArms[arm];
          list.push(L.boxes.length === 1 && L.boxes[0].key === key && WEAPONS[key].mount === slot && n(sel) === 1);
        }
      }
      out.foeAll = (setHudEditWeapon(null), __step(1), weaponLabelsFoe.boxes.length);
      selectHudPart('wname'); $('hudEditWeapons').querySelector('[data-weapon="ALL"]').click(); __step(1); out.all = weaponLabels.boxes.length;
      selectHudPart('gauge'); __step(1); out.back = JSON.stringify(equippedArms) === arms && hudEditor.weapon === null;
      for (const k of ['foe_name', 'foe_wname', 'cover']) {
        selectHudPart(k); __step(1); const a = { ...hudEditor.boxes.filter((b) => b.key === k).pop() };
        setHudPart(k, { x: -20 * a.sx, y: 15 }); __step(1); const b = hudEditor.boxes.filter((q) => q.key === k).pop();
        out.moved[k] = Math.abs(b.x - a.x + 20) < 1.5 && Math.abs(b.y - a.y - 15) < 1.5;
        setHudPart(k, { x: 0, y: 0, s: 1.5 }); __step(1); const c = hudEditor.boxes.filter((q) => q.key === k).pop(); out.moved[k] = out.moved[k] && Math.abs(c.w / a.w - 1.5) < 0.12;
        setHudPart(k, { s: 1 });
      }
      selectHudPart('wname'); $('hudEditWeapons').querySelector('[data-weapon="RIGHT:shoulder"]').click(); __step(1);      // 選んだまま閉じても、元の装備に戻る（最後の確認で見る）
      return out;
    });
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(200);
    const r3 = await page.evaluate(async () => {
      const out = {}, $ = (id) => document.getElementById(id);
      resizeViewport(); __step(2);
      out.clean = actionToast.style.translate === '' && $('hudEditSide').textContent === tx('hudedit.landscape');
      setHudPart('swap', { x: -30 }); setHudPart('gauge', { x: 25, y: 12 });
      const a = centerSwapBtn.style.translate; $('hudEditHandBtn').click(); __step(1); const b = centerSwapBtn.style.translate; $('hudEditHandBtn').click(); __step(1);
      out.mirror = [/- ?30px/.test(a), /30px/.test(b) && !/- ?30px/.test(b)];
      return out;
    });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200);
    const r4 = await page.evaluate(() => {
      const out = {}, $ = (id) => document.getElementById(id);
      resizeViewport(); __step(2);
      $('hudEditCloseBtn').click();
      const after = __state(); out.restored = after === __before; if (!out.restored) out.diff = [__before, after];
      const t = simTick; __step(10); out.resumed = simTick - t; out.stays = actionToast.style.translate !== '' && getComputedStyle($('hudEditOverlay')).display === 'none';
      hudLayout.over = { portrait: {}, landscape: {} }; applyHudLayout(); saveHudLayout(); __step(1);
      out.cleared = localStorage.getItem('bm.hudLayout.v1') === null && actionToast.style.translate === '' && !document.documentElement.style.cssText.includes('--hud-a');
      return out;
    });
    const near = (a, b) => Math.abs(a - b) <= 1.5;
    check('HUDエディタ: 何も変えていなければ HUD に何も足さない・開くとゲームが止まり全部の部品に枠', r.none && r.open && r.keys.length === 0, r);
    check('HUDエディタ: 指で動かす（通知・射程外の文字は外向きに対称・画面の外へは出ない）', near(t1[0], t0[0] + 30) && near(t1[1], t0[1] + 50) && near(wl1[0], wl0[0] - 20) && near(wr1[0], wr0[0] + 20) && near(wr1[1], wr0[1] + 10) && s1[1] >= 14, { t0, t1, wl0, wl1, wr0, wr1, s0, s1 });
    check('HUDエディタ: 自機ゲージの%と SHIELD・ARMOR の文字は1つずつ動く・円に付いてくる', Object.values(texts).every((t) => near(t[0], 33) && near(t[1], 60) && t[2]) && follow.every((y) => near(y, 40)), { texts, follow });
    check('HUDエディタ: 大きさを変えても中心はそのまま・濃さは 0.2〜0.8・スライダー・戻す・1px・元に', r2.scale.length === 0 && r2.alpha.join() === '0.5,0.2,0.8,0.4,0.4' && r2.slider === 1.3 && r2.undo === 1 && r2.nudge === 1 && r2.reset === '{"x":0,"y":0,"s":1,"a":0.8,"z":19,"h":0}' && r2.preview === 'hidden', r2);
    check('HUDエディタ: 書き出しはそのまま正本に貼れる・保存と読み直し・壊れた保存は捨てる', JSON.parse(r2.code).portrait.toast.x === 30 && JSON.parse(r2.code).portrait.oor.x === 20 && r2.saved === '{"x":30,"y":50,"s":1,"a":0.8,"z":13,"h":0}' && r2.parse && r2.dirty === '{"portrait":{"swap":{"x":1,"y":2,"s":2,"a":0.8,"z":17,"h":0}},"landscape":{}}', r2);
    check('HUDエディタ: 武器は1つずつ選んで見られる（自機・相手）・全部・相手とカバーの見本は選んだときだけ、動かす・大きさ', wv.hidden === 'true,0,0,0' && wv.one.length === 6 && wv.one.every(Boolean) && wv.foe.length === 6 && wv.foe.every(Boolean) && wv.foeAll === 6 && wv.all === 6 && wv.back && Object.values(wv.moved).every(Boolean), wv);
    check('HUDエディタ: 横画面は別々・左手で反転・閉じるとゲームは開く前のまま、HUD の変更だけ残る。ページ例外なし', r3.clean && r3.mirror.every(Boolean) && r4.restored && r4.resumed >= 9 && r4.stays && r4.cleared && errors.length === 0, { r3, r4, errors });
    await ctx.close();
  }

  // --- 65. 指の癖に合わせる（19b-finger-profile.js・16e-finger-tune.js）: 判定の一致・学習・調整の流れ・保存と標準 ---
  if (want('65')) {
    const { page, errors, ctx } = await openPage(browser, { rndSeed: 5 });
    const r = await page.evaluate(async () => {
      const out = {}, $ = (id) => document.getElementById(id), cv = threeCanvas;
      renderer.render = () => {}; drawOverlay2D = () => {};   // 絵は見ないので描かない（時間の節約）
      const fire = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
      // 1本の指の動き: ms かけて angle（度。画面の右が 0、下が 90）へ dist、弓なり bow、最後に pause だけ止まってから離す
      const draw = (ms, dist, angle, o = {}) => {
        const x0 = 200, y0 = 420, a = angle * Math.PI / 180, dt = 8, n = Math.max(1, Math.round(ms / dt));
        fire('pointerdown', x0, y0);
        for (let i = 1; i <= n; i++) { __step(1, dt); if (dist || o.jit) { const u = i / n, d = dist * u, b = (o.bow || 0) * Math.sin(Math.PI * u) + (o.jit || 0) * (i % 2); fire('pointermove', x0 + Math.cos(a) * d - Math.sin(a) * b, y0 + Math.sin(a) * d + Math.cos(a) * b); } }
        for (let t = 0; t < (o.pause || 0); t += dt) __step(1, dt);
        const last = [x0 + Math.cos(a) * dist, y0 + Math.sin(a) * dist];
        fire('pointerup', last[0], last[1]); __step(1, dt);
      };
      // ① 判定の手順の写し（classifyGesture）が、実際の操作と同じ結果になる
      const seen = [];
      const keep = [triggerTapAction, triggerFlickAction, handleLongPressDestination, commitSwipeMode];
      triggerTapAction = () => seen.push('TAP'); triggerFlickAction = () => seen.push('FLICK'); handleLongPressDestination = () => { seen.push('HOLD'); return null; };
      commitSwipeMode = (now) => { if (input.mode !== 'SWIPE') seen.push('SWIPE'); keep[3](now); };
      startMode('TEST'); __step(30);
      enemyAttackEnabled = false;      // 撃破されると、指はカメラを回すだけになる（147）
      const cases = [];
      for (const ms of [40, 90, 208, 240, 330, 480]) for (const d of [0, 6, 13, 17, 60, 150]) for (const o of [{}, { pause: 64 }, { bow: 25 }]) cases.push([ms, d, 20, o]);
      const slowP = { ...FINGER_DEFAULTS, flickMaxMs: 340, flickMinSpeed: 0.18, flickStraight: 0.68, stopMs: 90, flickPauseMs: 125, holdMs: 380, tapMaxDist: 12, flickMinDist: 14 };
      const diff = []; out.kinds = {};
      for (const P of [null, slowP]) {
        fingerProfile.portrait = P;
        for (const c of cases) {
          seen.length = 0;
          const pts = [[0, 0, 0]]; let t0 = 0, end = 0;
          const down = () => { t0 = performance.now(); }, mv = (e) => { if (input.active) pts.push([performance.now() - t0, e.clientX - 200, e.clientY - 420]); }, up = () => { end = performance.now() - t0; };
          cv.addEventListener('pointerdown', down, { once: true, capture: true }); cv.addEventListener('pointermove', mv, true); cv.addEventListener('pointerup', up, { once: true, capture: true });
          draw(...c); cv.removeEventListener('pointermove', mv, true);
          const live = seen[seen.length - 1] || 'NONE', mine = classifyGesture({ pts, end }, P || FINGER_DEFAULTS).type;
          out.kinds[live] = (out.kinds[live] || 0) + 1;
          if (mech.isDestroyed) out.dead = (out.dead || 0) + 1;
          if (live !== mine) diff.push([P ? 'slow' : 'std', JSON.stringify(c), live, mine]);
        }
      }
      out.cases = cases.length * 2; out.diff = diff.slice(0, 5); out.nd = diff.length;
      [triggerTapAction, triggerFlickAction, handleLongPressDestination, commitSwipeMode] = keep;
      fingerProfile.portrait = null; openMainMenu();
      // ② 調整の流れ。フリックが遅く（約0.34秒）、12度傾く人。返り値は結果のウィンドウまでの記録
      const style = { slow: { f: [336, 70, 12], swipe: [700, 130] }, plain: { f: [90, 80, 0], swipe: [500, 130] } };
      const BASE = { R: 0, L: 180, U: -90, D: 90 };
      const answer = (st) => {
        const a = currentFingerAsk();
        if (a.kind === 'TAP') draw(80, 0, 0); else if (a.kind === 'SWIPE') draw(st.swipe[0], st.swipe[1], 10); else if (a.kind === 'LOOK') { draw(600, 170, a.dir === 'U' ? -90 : 90); __step(20, 16.667); }
        else draw(st.f[0], st.f[1], BASE[a.dir] + st.f[2]);
      };
      const runTune = (st, hook) => { let g = 0; while (!$('fingerResultOverlay').classList.contains('open') && g++ < 4000) { if ($('invertAskOverlay').classList.contains('open')) $('invertAskOkBtn').click(); else if (fingerTune.next || fingerTune.ptr) __step(3, 16.667); else { if (hook) hook(); answer(st); } } };
      enemyAttackEnabled = true;
      $('menuControlsBtn').click(); out.state0 = $('fingerStateText').textContent; $('fingerTuneBtn').click();
      out.start = [fingerTune.active, enemies.length, $('controlsOverlay').classList.contains('open'), commsName.textContent, commsText.textContent, getComputedStyle($('fingerTuneBar')).display];
      __step(200);
      out.ask1 = commsText.textContent;
      // 明らかに違う動き（見回すところで叩く）は採らず、2回で言い方を変える
      draw(60, 0, 0); draw(60, 0, 0); out.hint = [fingerTune.samples.length, commsText.textContent];
      let moved = null;
      runTune(style.slow, () => { const a = currentFingerAsk(); if (!moved && a.kind === 'FLICK' && !fingerTune.mix) { const p = mech.pos.clone(), yaw = mech.yaw; answer(style.slow); __step(30); moved = [a.dir, (mech.pos.x - p.x) * Math.cos(yaw) - (mech.pos.z - p.z) * Math.sin(yaw)]; while (fingerTune.next) __step(3); } });
      out.moved = moved;
      out.res = { n: fingerTune.samples.length, std: fingerScore(FINGER_DEFAULTS), you: fingerScore(fingerTune.params), mix: fingerTune.mixLog.filter(Boolean).length + '/' + fingerTune.mixLog.length, P: fingerTune.params, rows: $('fingerResultTable').textContent, card: $('fingerResultOverlay').firstElementChild.getBoundingClientRect().height, h: innerHeight };
      out.exp = buildFingerExport().split('\n').length;
      $('fingerApplyBtn').click(); out.next = fireLesson.active; $('fingerTuneQuitBtn').click();
      out.end = [fingerTune.active, gameModeState.screen, enemyAttackEnabled, testRivalOnly, document.body.classList.contains('finger-tune'), JSON.parse(localStorage.getItem('bm.fingerProfile.v1')).portrait.flickMaxMs === out.res.P.flickMaxMs, fingerProfile.landscape];
      // ③ 調整した値が試合で効く: 遅いフリックがフリックになり、傾きが直る。標準に戻すと元どおり
      const got = []; const tf = triggerFlickAction; triggerFlickAction = (dx, dy) => got.push([dx, dy]);
      const one = () => { got.length = 0; startMode('TEST'); __step(20); draw(336, 70, 12); const g = got[0] || null; openMainMenu(); return g; };
      out.after = one(); $('menuControlsBtn').click(); out.state1 = $('fingerStateText').textContent; $('fingerResetBtn').click(); out.state2 = $('fingerStateText').textContent; $('controlsCloseBtn').click();
      out.back = one(); triggerFlickAction = tf;
      // ④ 標準で合っている人は標準のまま
      startFingerTune(); __step(200); runTune(style.plain);
      out.plain = [JSON.stringify(fingerTune.params) === JSON.stringify(FINGER_DEFAULTS), $('fingerApplyBtn').classList.contains('hidden'), fingerScore(FINGER_DEFAULTS) === fingerTune.samples.length];
      $('fingerKeepBtn').click(); $('fingerTuneQuitBtn').click();
      // ⑤ 途中でやめる・壊れた保存値は使わない
      startFingerTune(); __step(20); $('fingerTuneQuitBtn').click(); out.quit = [fingerTune.active, gameModeState.screen, fingerProfile.portrait];
      out.bad = [sanitizeFingerParams({}), sanitizeFingerParams({ ...FINGER_DEFAULTS, flickMaxMs: 99999 }).flickMaxMs, sanitizeFingerParams(null)];
      return out;
    });
    check('指の癖: 判定の手順の写しが、実際の操作の結果と全部一致する（標準の値・調整した値）', r.nd === 0 && Object.keys(r.kinds).length >= 4, r);
    check('指の癖: 操作設定から始まり、敵なし・シオンが行動だけを頼む。違う動きは採らず、2回で言い方を変える', r.start[0] && r.start[1] === 0 && !r.start[2] && r.start[3] === 'シオン' && r.start[4].startsWith('はじめまして') && r.start[5] === 'flex' && r.ask1.startsWith('周りを') && r.hint[0] === 0 && r.hint[1].includes('滑らせて'), r);
    check('指の癖: 標準では読めない遅いフリックでも、観測中は頼まれた向きへ動く', r.moved && r.moved[0] === 'R' && r.moved[1] > 1, r.moved);
    check('指の癖: 遅くて傾いたフリックを学習し、標準より正しく読める', r.res.n === 25 && r.res.std < 20 && r.res.you === 25 && r.res.mix === '9/9' && r.res.P.holdMs === 460 && !r.res.rows.includes('長押し') && r.res.P.flickMaxMs > 270 && Math.abs(r.res.P.dirR - 12) < 3 && r.res.card <= r.res.h && r.exp > 26, r.res);
    check('指の癖: 合わせると保存され、射撃の練習へ続く。やめると元の設定でメニューに戻る。試合で効き、標準に戻せる', r.next && r.end.join() === 'false,MENU,true,false,false,true,' && r.after && r.after[1] === 0 && r.after[0] > 60 && r.state0 === r.state2 && r.state1 !== r.state0 && r.back === null, r);
    check('指の癖: 標準で合う人は標準のまま・途中でやめられる・壊れた値は使わない・ページ例外なし', r.plain.every(Boolean) && r.quit.join() === 'false,MENU,' && r.bad[0] === null && r.bad[1] === 360 && r.bad[2] === null && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 163. シンクロの確認（テストモードを選んだとき）と、上を向く・下を向く → 上下の反転の確認（16e-finger-tune.js） ---
  if (want('163')) {
    const { page, errors, ctx } = await openPage(browser, { syncAsk: true });
    const r = await page.evaluate(() => {
      const out = {}, $ = (id) => document.getElementById(id), cv = threeCanvas, open = (id) => $(id).classList.contains('open');
      renderer.render = () => {}; drawOverlay2D = () => {};
      const fire = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
      const drag = (dx, dy) => { fire('pointerdown', 200, 420); for (let i = 1; i <= 60; i++) { __step(1, 10); fire('pointermove', 200 + dx * i / 60, 420 + dy * i / 60); } fire('pointerup', 200 + dx, 420 + dy); __step(20); };
      const settle = () => { for (let i = 0; i < 400 && fingerTune.next; i++) __step(1); };
      // 確認: やめる＝メニューのまま／しないで進む＝テストモードの設定
      $('startTestModeBtn').click(); out.ask = [open('syncAskOverlay'), isLoadoutOpen(), $('syncAskState').textContent].join();
      $('syncAskCancelBtn').click(); out.cancel = [open('syncAskOverlay'), isLoadoutOpen(), gameModeState.screen].join();
      $('startTestModeBtn').click(); $('syncAskNoBtn').click(); out.no = [open('syncAskOverlay'), isLoadoutOpen(), loadoutMode].join(); $('testBattleCancelBtn').click();
      // シンクロする: 見回す3回のあと、上 → 下
      $('startTestModeBtn').click(); $('syncAskYesBtn').click(); out.yes = [open('syncAskOverlay'), fingerTune.active, fingerTune.forTest].join(); settle();
      for (let i = 0; i < 3; i++) { drag(130, 10); settle(); }
      out.up = [currentFingerAsk().kind, currentFingerAsk().dir, commsText.textContent].join();
      const n = fingerTune.samples.length; drag(0, -20); out.small = fingerTune.count;      // 少しだけでは進まない
      drag(0, -170); settle(); out.down = [currentFingerAsk().dir, commsText.textContent, mech.pitch < 0].join(); drag(0, 170); settle();
      out.dlg = [open('invertAskOverlay'), $('invertAskNow').textContent, $('invertAskWrong').classList.contains('hidden'), fingerTune.samples.length === n].join();
      // 反転 → もう一度。こんどは指を上へ動かすと下を向く。先に逆へ動いたことを伝える
      $('invertAskFlipBtn').click(); out.flip = [open('invertAskOverlay'), controlSettings.invertY, JSON.parse(localStorage.getItem('bm.controls.v1')).invertY, currentFingerAsk().dir, fingerTune.count].join();
      drag(0, -170); out.wrong = [fingerTune.look && fingerTune.look.wrong, fingerTune.count].join(); drag(0, 200); drag(0, 200); settle(); drag(0, -200); settle();
      out.dlg2 = [open('invertAskOverlay'), $('invertAskNow').textContent, $('invertAskWrong').classList.contains('hidden')].join();
      $('invertAskFlipBtn').click(); drag(0, -200); settle(); drag(0, 200); settle(); out.dlg3 = [open('invertAskOverlay'), controlSettings.invertY, $('invertAskWrong').classList.contains('hidden')].join();
      $('invertAskOkBtn').click(); out.ok = [currentFingerAsk().kind, fingerTune.step, open('invertAskOverlay')].join();
      // 途中でやめても、結果を決めても、テストモードの設定へ進む
      $('fingerTuneQuitBtn').click(); out.quit = [fingerTune.active, gameModeState.screen, isLoadoutOpen(), loadoutMode, document.body.classList.contains('finger-tune')].join(); $('testBattleCancelBtn').click();
      startFingerTune(true); settle(); fingerTune.samples = [{ kind: 'TAP', pts: [[0, 0, 0]], end: 80 }]; showFingerResult(); $('fingerKeepBtn').click();
      out.keep = [fingerTune.active, fireLesson.active, isLoadoutOpen()].join(); $('testBattleStartBtn').click(); __step(5); out.go = [gameModeState.screen, gameModeState.mode].join();
      openMainMenu(); controlSettings.invertY = false; startFingerTune(); settle(); $('fingerTuneQuitBtn').click(); out.plain = [isLoadoutOpen(), gameModeState.screen].join();
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('シンクロの確認: テストモードを選ぶと出る。やめる・しないで進む', !r.err && r.ask === 'true,false,縦画面: 標準　横画面: 標準' && r.cancel === 'false,false,MENU' && r.no === 'false,true,TEST' && r.yes === 'false,true,true', r);
    check('シンクロ: 見回したあと、上を向く・下を向く。向いた角度で進み、学習の見本には入らない', !r.err && r.up === 'LOOK,U,上を、向いてください。' && r.small === 0 && r.down === 'D,下を、向いてください。,true' && r.dlg === 'true,いま: 指を上へ滑らせると、上を向く,true,true', r);
    check('シンクロ: 反転するともう一度試せて、設定に保存される。先に逆へ動いたら伝える。よければ次へ', !r.err && r.flip === 'false,true,true,U,0' && r.wrong === 'true,0' && r.dlg2 === 'true,いま（反転）: 指を上へ滑らせると、下を向く,false' && r.dlg3 === 'true,false,true' && r.ok === 'TAP,2,false', r);
    check('シンクロ: 終わるとテストモードの設定へ（操作設定から始めたときはメニューへ）。ページ例外なし', !r.err && r.quit === 'false,MENU,true,TEST,false' && r.keep === 'false,false,true' && r.go === 'PLAYING,TEST' && r.plain === 'false,MENU' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 66. 射撃の練習（16f-fire-lesson.js）: ロックオン・射程・射線・被弾の4場面 ---
  if (want('66')) {
    const { page, errors, ctx } = await openPage(browser, { rndSeed: 5, shield: true });
    const r = await page.evaluate(() => {
      const out = { say: [] }, $ = (id) => document.getElementById(id), cv = threeCanvas, L = fireLesson;
      renderer.render = () => {}; drawOverlay2D = () => {};
      const fire = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
      const note = () => { const t = commsText.textContent.split('\n')[0]; if (out.say[out.say.length - 1] !== t) out.say.push(t); };
      const step = (n) => { for (let i = 0; i < n; i++) { __step(1); note(); } };
      const draw = (ms, dx, dy) => { const n = Math.max(1, Math.round(ms / 16.667)); fire('pointerdown', 200, 420); for (let i = 1; i <= n; i++) { step(1); if (dx || dy) fire('pointermove', 200 + dx * i / n, 420 + dy * i / n); } fire('pointerup', 200 + dx, 420 + dy); step(1); };
      let shots = 0; const fs = fireArmShot; fireArmShot = (...a) => { if (!a[3] || a[3] === mech) shots++; return fs(...a); };
      const until = (f, act, max) => { let g = 0; while (!f() && g++ < max) act(); return g; };
      equippedArms.LEFT = 'BL'; equippedArms.RIGHT = 'ATR'; enemyAttackEnabled = true;
      $('menuControlsBtn').click(); $('fireLessonBtn').click();
      const info = () => ({ scene: L.scene, n: enemies.length, step: $('fingerTuneStep').textContent, arms: equippedArms.LEFT + equippedArms.RIGHT, shots, t: +L.t.toFixed(1) });
      const next = (i) => until(() => L.scene === i && L.wait <= 0, () => step(5), 400);
      // ① 見て、ロックオンすると撃つ。長押ししても安定射撃モードに入らない
      step(60); out.s1 = info(); out.off = !lockSystem.lockedTarget;
      draw(900, 0, 0); step(30); out.stable = mech.stableBurst.phase;
      out.swipes = until(() => lockSystem.lockedTarget, () => { draw(300, 25, 0); step(40); }, 30);
      until(() => L.wait > 0, () => step(1), 900); out.shots1 = shots;
      // ② 射程の外では撃たない。寄ると撃つ
      next(1); shots = 0; step(330); out.s2 = info(); out.far = L.target.pos.distanceTo(mech.pos);
      out.taps = until(() => L.target.pos.distanceTo(mech.pos) <= WEAPONS.AR.maxRange, () => { draw(60, 0, 0); step(40); }, 12);
      until(() => L.wait > 0, () => step(1), 900); out.kill2 = L.wait > 0 && shots > 0;
      // ③ 壁があると撃たない。横へ避けると撃つ
      next(2); shots = 0; step(330); out.s3 = info(); out.obs = obstacles.length;
      out.flicks = until(() => !L.blocked, () => { draw(90, 90, 0); step(45); }, 8);
      until(() => L.wait > 0, () => step(1), 900); out.kill3 = L.wait > 0 && shots > 0;
      // ④ 止まっていると、当たって撃つのが遅れる。動けば撃てる。自機は撃破されない
      next(3); shots = 0; step(240); out.s4 = info(); out.obsBack = obstacles.length; out.hurt = mech.hp + mech.shield < mech.maxHp + mech.shieldMax;
      let k = 0; const t0 = L.t; until(() => L.wait > 0, () => { draw(90, k++ % 2 ? 90 : -90, 0); step(30); }, 40); out.evade = +(L.t - t0).toFixed(1); out.kill4 = L.wait > 0;
      until(() => !L.active, () => step(5), 400);
      out.end = [L.active, gameModeState.screen, equippedArms.LEFT + equippedArms.RIGHT, enemyAttackEnabled, testRivalOnly, document.body.classList.contains('finger-tune'), commsHud.classList.contains('hidden')];
      // 立ったままでも、いつかは撃てて進む（失敗が無い）
      startFireLesson(); startLessonScene(3); L.target.maxHp = L.target.hp = 350; until(() => L.wait > 0, () => step(10), 400); out.still = [L.wait > 0, +L.t.toFixed(1), mech.isDestroyed];
      $('fingerTuneQuitBtn').click(); out.quit = [L.active, gameModeState.screen, equippedArms.LEFT + equippedArms.RIGHT];
      // 指の癖の調整の結果を決めると、続けて始まる
      startFingerTune(); endFingerTune(true); out.cont = [fingerTune.active, L.active, document.body.classList.contains('finger-tune')]; endFireLesson(); out.cont.push(gameModeState.screen);
      return out;
    });
    check('射撃の練習: 見てロックオンすると撃つ。長押しでは安定射撃モードに入らない', r.s1.n === 1 && r.off && r.s1.arms === 'ARAR' && r.stable === 'NONE' && r.swipes <= 3 && r.shots1 > 0, r);
    check('射撃の練習: 射程の外・壁の向こうでは撃たず、寄る・横へ避けると撃つ。壁は片付く', r.s2.shots === 0 && r.far > 150 && r.kill2 && r.s3.shots === 0 && r.kill3 && r.taps <= 4 && r.flicks <= 4 && r.obs === r.obsBack + 1, r);
    check('射撃の練習: 止まると被弾で遅れ、動けば撃てる。撃破されず、立ったままでも進む', r.hurt && r.s4.shots === 0 && r.kill4 && r.still[0] && !r.still[2], r);
    check('射撃の練習: 終わると元の武器・設定でメニューへ。途中でやめられ、指の調整から続けて始まる・ページ例外なし', r.end.join() === 'false,MENU,BLATR,true,false,false,true' && r.quit.join() === 'false,MENU,BLATR' && r.cont.join() === 'false,true,true,MENU' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 67. SNS: IDの整形・URL・直接会った相手だけに渡る・公開の取り消し・署名・登録と確認の画面 ---
  if (want('67')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(async () => {
      const out = {}, $ = (q) => document.querySelector(q), N = normalizeSnsId;
      out.norm = [N('x', ' @Abc_1 '), N('x', 'https://twitter.com/abc?s=20'), N('youtube', 'https://www.youtube.com/@ab-c/videos'), N('bluesky', 'abc'), N('bluesky', 'https://bsky.app/profile/a.example'), N('discord', 'Abc.d')];
      out.bad = [N('x', 'https://evil.example/abc'), N('x', 'https://x.com.evil.example/abc'), N('x', 'logout'), N('x', 'a b/../c'), N('x', '1234567890123456'), N('instagram', '..'), N('youtube', 'https://youtube.com/watch?v=abc'), N('tiktok', 'a"><b'), N('nope', 'abc'), N('constructor', 'abc')];
      out.url = [snsUrl('x', 'abc'), snsUrl('tiktok', 'abc'), snsUrl('x', '../a'), snsUrl('discord', 'abc'), snsUrl('youtube', 'あいう')];
      // 渡る範囲: b は本人の分だけ渡す。a の分を持っていても中継しない。名乗りと違う人の記録・古い番号は受け取らない
      const rec = (id, links, rev) => ({ id, links, rev, updated: '2026-12-23' });
      const b = createSocialStore('bbbb'); b.sns = { aaaa: rec('aaaa', { x: 'a1' }, 1), bbbb: rec('bbbb', { x: 'b1' }, 2) };
      const pkg = buildSocialPackage(b, 'bbbb'), me = createSocialStore('meme');
      mergeSocialPackage(me, pkg, '2026-12-23');
      out.only = [Object.keys(me.sns).join(), JSON.stringify(pkg).includes('a1')];
      mergeSocialPackage(me, Object.assign({}, pkg, { sns: rec('aaaa', { x: 'a1' }, 9) }), '2026-12-23');
      mergeSocialPackage(me, Object.assign({}, pkg, { sns: rec('bbbb', { x: 'old' }, 1) }), '2026-12-23');
      out.guard = Object.keys(me.sns).join() + me.sns.bbbb.links.x;
      mergeSocialPackage(me, Object.assign({}, pkg, { sns: rec('bbbb', {}, 3) }), '2026-12-23');
      out.revoke = visibleSnsLinks(me.sns.bbbb.links).length;
      b.blocked = ['meme']; out.blocked = 'sns' in buildSocialPackage(b, 'bbbb', null, 'meme');
      // 登録の画面: 入れただけでは非公開
      $('#menuPilotSetupBtn').click(); $('#snsSetupBtn').click();
      const type = (k, v) => { const el = $('#snsInput_' + k); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      type('x', '@me_x'); type('twitch', 'me_tw');
      out.off = $('[data-toggle="x"]').getAttribute('aria-pressed');
      type('instagram', 'だめ'); out.okDisabled = $('#snsOkBtn').disabled; type('instagram', '');
      $('[data-toggle="x"]').click(); $('#snsOkBtn').click(); $('#pilotSetupOkBtn').click();
      out.pub = JSON.stringify(publicOwnSns());
      await ensureSocialIdentity(); await refreshOwnSocialCard(); await refreshOwnSnsRecord();
      const mine = buildSocialPackage(socialSelf.store, socialSelf.store.meId), good = await verifySocialPackage(createSocialStore(), mine);
      const forged = JSON.parse(JSON.stringify(mine)); forged.sns.links.x = 'other';
      out.sign = [Boolean(good.sns), Boolean((await verifySocialPackage(createSocialStore(), forged)).sns), JSON.stringify(mine).includes('me_tw')];
      const rev = socialSelf.store.sns[socialSelf.store.meId].rev; await importSocialData(exportSocialData()); await refreshOwnSnsRecord();
      out.keep = socialSelf.store.sns[socialSelf.store.meId].rev === rev;
      // マップ: 会った人にだけ出る。架空の人は開けず、自分のは開ける
      openCommunityMap(); for (let i = 0; i < 12; i++) $('#communityDayBtn').click();
      const M = communityMap, has = [...M.nodes.values()].filter((n) => visibleSnsLinks(snsLinksOf(n.id)).length && n.hop);
      out.hop = has.length > 0 && has.every((n) => n.hop === 1) && Object.keys(M.store.sns).every((id) => M.nodes.get(id).hop === 1);
      selectMapNode(has[0].id); $('#communityDetail [data-sns]').click();
      out.demo = $('#snsOpenOverlay').classList.contains('open') && $('#snsOpenGo').hidden && !$('#snsOpenGo').hasAttribute('href');
      $('#snsOpenCancelBtn').click();
      selectMapNode(M.store.meId); $('#communityDetail [data-sns="x"]').click();
      out.own = [$('#snsOpenGo').href, $('#snsOpenGo').rel.includes('noopener'), $('#snsOpenGo').hidden].join();
      $('#snsOpenCancelBtn').click(); closeCommunityMap();
      return out;
    });
    check('SNS: 入力や URL からIDを取り出し、おかしな値・別サイト・設定画面の名前は受け付けない', r.norm.join() === 'Abc_1,abc,ab-c,abc.bsky.social,a.example,abc.d' && r.bad.every((v) => v === ''), r);
    check('SNS: URL はこちらで組み立てる（Discord は無し）', r.url.join() === 'https://x.com/abc,https://www.tiktok.com/@abc,,,https://www.youtube.com/@%E3%81%82%E3%81%84%E3%81%86', r.url);
    check('SNS: 本人の分だけ渡り、中継されない。取り消し・ブロックも効く', r.only.join() === 'bbbb,false' && r.guard === 'bbbbb1' && r.revoke === 0 && !r.blocked, r);
    check('SNS: 既定は非公開で、公開にしたものだけが署名つきで渡る', r.off === 'false' && r.okDisabled && r.pub === '{"x":"me_x"}' && r.sign.join() === 'true,false,false' && r.keep, r);
    check('SNS: 会った人にだけ出る。架空の人は開けず、自分のものは確認のあと開ける', r.hop && r.demo && r.own === 'https://x.com/me_x,true,false', r);
    check('SNS: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 68. 戦績: 計算の決まり・公開の範囲・画面 ---
  if (want('68')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(async () => {
      const out = {}, $ = (q) => document.querySelector(q);
      out.rate = [recordRate(20, 49), recordRate(25, 50)];
      const w = { AR: { t: 600, shots: 100, hits: 40 }, BL: { t: 300, shots: 10, hits: 10 }, SG: { t: 100, shots: 0, hits: 0 }, ATR: { t: 0, shots: 0, hits: 0 } };
      out.top = topWeapons(w).map((x) => x.key + x.share.toFixed(1)).join();
      out.hit = weaponHitRows(w).map((x) => x.key + x.rate).join();
      let k = 5; const rnd = () => ((k = (k * 16807) % 2147483647) / 2147483647);
      out.sum = Array.from({ length: 200 }, () => { const m = Math.floor(rnd() * 200), win = Math.floor(rnd() * (m + 1)), q = makeDemoRecord(rnd, m, win, m * 2), t = ruleTotals(q.vs); return t.sorties === m && t.wins === win && t.kills === m * 2 && Object.values(q.vs.rules).every((x) => x.wins <= x.sorties && x.wins >= 0) && Object.values(q.vs.weapons).every((x) => x.hits <= x.shots); }).every(Boolean);
      // 任務別: 合計が全体と一致し、出撃していない任務は出ない
      out.missions = Array.from({ length: 100 }, () => {
        const s = makeDemoRecord(rnd, 10, 5, 20).story, t = missionTotals(s), ws = Object.values(s.weapons), sum = (k) => ws.reduce((a, w) => a + w[k], 0);
        return t.sorties === s.sorties && t.kills === s.kills && t.shots === sum('shots') && t.hits === sum('hits') && t.aimed === s.aimed && t.evaded === s.evaded && Object.values(s.missions).every((m) => m.clears <= m.sorties && m.hits >= 0 && m.hits <= m.shots && m.evaded >= 0 && m.evaded <= m.aimed);
      }).every(Boolean) && missionRows({ missions: { SHO1: { sorties: 1, clears: 0, kills: 0, shots: 10, hits: 5, aimed: 60, evaded: 30 }, KI1: { sorties: 0 } } }).map((m) => m.id + m.hit + m.evasion).join() === 'SHO1null0.5';
      // 渡る範囲: 本人の分だけ。カードに敗北・被撃破は入らない
      openCommunityMap(); for (let i = 0; i < 10; i++) $('#communityDayBtn').click();
      const M = communityMap, ids = Object.keys(M.store.profiles);
      out.scope = ids.length > 0 && ids.every((id) => M.nodes.get(id).hop === 1);
      const pkg = buildSocialPackage(M.store, ids[0]);
      out.own = pkg.profile.id === ids[0] && !JSON.stringify(pkg).match(/losses|deaths|story/);
      const bad = (f) => { const p = JSON.parse(JSON.stringify(pkg.profile)); f(p); return cleanRecordProfile(p); };
      out.bad = [bad((p) => { p.vs.evaded = p.vs.aimed + 1; }), bad((p) => { p.vs.weapons.AR = { t: 1, shots: 1, hits: 2 }; }), bad((p) => { p.asm.left = '<b>'; }), bad((p) => { delete p.idol; })].every((v) => v === null) && Boolean(bad(() => {}));
      // 署名つきで往復する
      await ensureSocialIdentity(); const card = await refreshOwnSocialCard(), st = socialSelf.store, me = st.meId;
      const prof = recordProfile(me, makeDemoRecord(rnd, 10, 5, 20), makeDemoAssembly(rnd), 'シオン', 1, '2026-12-23');
      prof.sig = await socialSign(recordProfileText(prof), socialSelf.priv); st.profiles[me] = prof;
      const mine = buildSocialPackage(st, me), forged = JSON.parse(JSON.stringify(mine)); forged.profile.vs.evaded = 0;
      out.sign = [Boolean((await verifySocialPackage(createSocialStore(), mine)).profile), Boolean((await verifySocialPackage(createSocialStore(), forged)).profile)].join();
      card.sig = 'AAAA'; const before = card.rev; await refreshOwnSocialCard();
      out.resign = card.rev === before + 1 && (await verifySocialPackage(createSocialStore(), { v: 1, cards: [card], contacts: [] })).cards.length === 1;
      // 画面
      selectMapNode(ids[0]); $('#communityDetail [data-record]').click();
      const c = M.store.cards[ids[0]];
      out.person = [$('#recordTabs').hidden, !$('.record-table'), $('.record-tile b').textContent === String(c.stats.matches), $('#recordCard').textContent.includes(c.updated.replace(/-/g, '.'))].join();
      const fof = [...M.nodes.values()].find((n) => n.hop === 2); selectMapNode(fof.id);
      out.fof = !$('#communityDetail [data-record]');
      $('#recordCloseBtn').click(); closeCommunityMap();
      $('#menuRecordBtn').click();
      out.mine = [document.querySelectorAll('.record-tile').length, document.querySelectorAll('.record-table tbody tr').length, document.querySelectorAll('.record-sec:last-of-type .record-bar').length === Object.keys(WEAPONS).length].join();
      $('[data-mode="story"]').click();
      out.story = [document.querySelectorAll('.record-tile').length, document.querySelectorAll('.record-missions tbody').length === missionRows(recordView.data.story).length, document.querySelectorAll('.record-missions tbody:first-of-type td').length].join();
      out.words = !/敗|被撃/.test($('#recordOverlay').textContent);
      $('#recordCloseBtn').click();
      return out;
    });
    check('戦績: 率は50回から。使用率は装備時間の順、命中率は全武器', r.rate[0] === null && r.rate[1] === 0.5 && r.top === 'AR0.6,BL0.3,SG0.1' && r.hit === 'BLnull,AR0.4,GRnull,SGnull,ATRnull,PBnull' && r.sum, r);
    check('戦績: 公開分は直接会った人だけに、本人の分だけが署名つきで渡る', r.scope && r.own && r.bad && r.sign === 'true,false' && r.resign, r);
    check('戦績: 会った人は対戦の公開分だけ、友人の友人には出ない', r.person === 'true,true,true,true' && r.fof, r);
    check('戦績: 自分の画面はストーリー（任務別）と対戦（ルール別）・全武器。敗北と被撃破は出さない', r.mine === '4,2,true' && r.story === '4,true,5' && r.missions && r.words, r);
    check('戦績: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 69. フリックがスワイプにならない（離したときに決める・視点を戻す・ロックオンを保つ・ゆるめた標準の値） ---
  if (want('69')) {
    const { page, errors, ctx } = await openPage(browser, { rndSeed: 5 });
    const r = await page.evaluate(() => {
      const out = { kinds: {} }, draw0 = drawOverlay2D;
      renderer.render = () => {}; drawOverlay2D = () => {};
      const fire = (type, x, y) => threeCanvas.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y }));
      const X = 200, Y = 420;
      // rest: 触れてから動き始めるまで、ms: 動く時間、px: 距離、bow: 弓なりの深さ、tail: 止まってから離すまで。速さは人の指のように 0 から上がって 0 へ下がる
      const draw = ({ rest = 0, ms = 110, px = 70, bow = 0, tail = 0, ang = 0 }) => {
        const c = Math.cos(ang), s = Math.sin(ang), n = Math.max(1, Math.round(ms / 8)); let x = X, y = Y;
        fire('pointerdown', X, Y);
        for (let t = 0; t < rest; t += 8) __step(1, 8);
        for (let i = 1; i <= n; i++) { __step(1, 8); const u = i / n, e = u * u * (3 - 2 * u), d = px * e, b = bow * Math.sin(Math.PI * e); x = X + c * d - s * b; y = Y + s * d + c * b; fire('pointermove', x, y); }
        for (let t = 0; t < tail; t += 8) __step(1, 8);
        fire('pointerup', x, y);
      };
      const got = [], q = queueMechCommand;
      const fresh = () => { startMode('TEST', { seed: 1 }); __step(200); enemyAttackEnabled = false; autoFire = false; clearLockPreservingView(null, false); lockSystem.manualUnlockCooldown = 999; mech.pos.set(0, getGroundHeightAt(0, 45), 45); mech.vel.set(0, 0, 0); __step(5); got.length = 0; };
      queueMechCommand = (m, c) => { if (m === mech) got.push(c); return q(m, c); };
      const kind = (o) => { fresh(); draw(o); __step(2); return got.some((c) => c.type === 'FLICK') ? 'FLICK' : got.some((c) => c.type === 'TAP') ? 'TAP' : got.some((c) => c.type === 'AIM' && c.dYaw) ? 'SWIPE' : 'NONE'; };
      out.flick = [{}, { rest: 40 }, { rest: 80 }, { rest: 150 }, { ms: 200 }, { ms: 260 }, { px: 32 }, { px: 45 }, { tail: 60 }, { tail: 80 }, { bow: 22 }, { ms: 220, px: 140 }, { rest: 80, ms: 180, bow: 12, tail: 40 }].filter((o) => kind(o) !== 'FLICK');
      out.swipe = [{ ms: 300, px: 25 }, { ms: 200, px: 30 }, { ms: 500, px: 130 }, { ms: 900, px: 300 }, { ms: 350, px: 160 }, { ms: 200, px: 90, tail: 200 }, { ms: 250, px: 80, bow: 60 }].filter((o) => kind(o) !== 'SWIPE');
      out.tap = [{ px: 0, ms: 80 }, { px: 10, ms: 60 }].filter((o) => kind(o) !== 'TAP');
      // 視点が回り始めてからフリックと分かったとき: 回った分を戻し、回る前の向きを基準に動く
      fresh(); const yaw0 = mech.yaw; draw({ ms: 272, px: 160 }); const turned = Math.abs(mech.yaw - yaw0); __step(1);
      const f = got.find((c) => c.type === 'FLICK'); const side = Math.atan2(mech.vel.z, mech.vel.x); __step(60);
      out.undo = { turned, flick: Boolean(f && f.yaw !== undefined && Math.abs(f.yaw - yaw0) < 1e-6), side, back: Math.abs(mech.yaw - yaw0) };
      // ロックオン中: 視点はすぐ動き、ロックオンはスワイプと確定するまで外れない。そのあいだレティクルは目標に付いていく
      drawOverlay2D = draw0;
      const at = () => { const p = getEnemyCoreCenter(lockT).project(camera), { w, h } = getViewportSize(), b = reticleBox.getBoundingClientRect(), v = threeCanvas.getBoundingClientRect(); return Math.hypot(b.x + b.width / 2 - v.x - (p.x * 0.5 + 0.5) * w, b.y + b.height / 2 - v.y - (0.5 - p.y * 0.5) * h); };
      let lockT = null;
      const lock = (o) => {
        fresh(); lockT = enemies.find((x) => x.alive); resetLockState(lockT); __step(90); drawOverlay2D(); got.length = 0;
        const log = { look: 0, follow: 0, free: 0 }, dir0 = camera.getWorldDirection(new THREE.Vector3()), step = __step;
        const cam = () => camera.getWorldDirection(new THREE.Vector3()).angleTo(dir0); let jump = 0, prev = cam();
        const mv = () => { drawOverlay2D(); const c = cam(); if (log.free && !lockSystem.freeLook) jump = Math.max(jump, Math.abs(c - prev)); prev = c;   // 視点が切り替わったあとの飛び
          if (lockSystem.freeLook) { log.free++; log.look = Math.max(log.look, c); log.follow = Math.max(log.follow, at()); } };
        threeCanvas.addEventListener('pointermove', mv); draw(o); threeCanvas.removeEventListener('pointermove', mv);
        const kept = lockSystem.lockedTarget === lockT, end = cam(); step(1); drawOverlay2D(); jump = Math.max(jump, Math.abs(cam() - prev)); step(60); drawOverlay2D();
        return { kept, flick: got.some((c) => c.type === 'FLICK'), ...log, end, jump, later: cam(), shift: [reticleShift.x, reticleShift.y], freeNow: lockSystem.freeLook };
      };
      out.lock = { flick: lock({ ms: 272, px: 120 }), short: lock({ ms: 400, px: 40 }), long: lock({ ms: 600, px: 170 }), shake: lock({ ms: 200, px: 11, tail: 80 }), quick: lock({ ms: 90, px: 70 }), fast: lock({ ms: 350, px: 240 }) };
      // ロックオンが外れたときのレティクル: 指の速さと向きを引き継ぎ、曲がりながら中央へ戻る。まっすぐの指ならまっすぐ、飛ばない
      const back = (path) => {
        fresh(); lockT = enemies.find((x) => x.alive); resetLockState(lockT); __step(90); drawOverlay2D(); fire('pointerdown', X, Y); const pts = [], S = reticleShift; let last = null, leap = 0;
        for (let i = 1; i <= 90; i++) { const [x, y] = path(i); fire('pointermove', X + x, Y + y); __step(1); drawOverlay2D(); if (!lockSystem.lockedTarget) { if (!pts.length && last) pts.push(last); pts.push([S.x, S.y]); if (last) leap = Math.max(leap, Math.hypot(S.x - last[0], S.y - last[1])); } last = [S.x, S.y]; }
        fire('pointerup', X, Y); const a = pts[0], l = Math.hypot(...a), side = pts.map((p) => (p[0] * a[1] - p[1] * a[0]) / l);   // 直線からのずれ
        return { from: a.map(Math.round), bend: Math.max(...side.map(Math.abs)), leap, frames: pts.findIndex((p, i) => i > 3 && Math.hypot(...p) < 3), over: Math.max(...pts.map((p) => -(p[0] * a[0] + p[1] * a[1]) / l)), end: Math.hypot(...pts[pts.length - 1]), pts: pts.slice(0, 26).map((p) => p.map(Math.round).join()).join(' ') };
      };
      out.back = { arc: back((i) => [Math.min(60, i * 4), -Math.max(0, Math.min(150, (i - 12) * 7))]), straight: back((i) => [Math.min(200, i * 4), 0]) };
      // スワイプの途中でロックオンしたとき（指は触れたまま）: 少しの行き過ぎでは外れず、円を描くように動かし続けると外れて視点が回る
      const caught = (path) => {
        fresh(); lockT = enemies.find((x) => x.alive); fire('pointerdown', X, Y); for (let i = 1; i <= 50; i++) { __step(1); fire('pointermove', X + i, Y); }
        const free = input.mode === 'SWIPE' && !lockSystem.lockedTarget; resetLockState(lockT); let at = -1; const yaw = [];
        for (let i = 1; i <= 90; i++) { __step(1); const [x, y] = path(i); fire('pointermove', X + 50 + x, Y + y); if (at < 0 && !lockSystem.lockedTarget) { at = i; yaw.push(mech.yaw); } }
        yaw.push(mech.yaw); fire('pointerup', X, Y); __step(2);
        return { free, at, turned: at < 0 ? 0 : Math.abs(yaw[1] - yaw[0]) };
      };
out.caught = { circle: caught((i) => [36 * Math.sin(i / 10), 36 - 36 * Math.cos(i / 10)]), slow: caught((i) => [i * 0.4, 0]), tiny: caught((i) => [3 * Math.sin(i / 3), 0]), over: caught((i) => [Math.min(i, 14) * 6, 0]), still: caught((i) => [0.1 * (i % 2), 0]), stops: caught((i) => [Math.floor(i / 20) * 20 + Math.min(i % 20, 6) * 3, 0]) };
      queueMechCommand = q;
      return out;
    });
    const B = r.back;
    check('レティクル: ロックオンが外れると、指の速さと向きを引き継いで曲がりながら中央へ戻る', B.arc.bend > 8 && B.arc.bend > B.straight.bend * 2 && [B.arc, B.straight].every((b) => b.end === 0 && b.frames > 4 && b.frames < 40 && b.leap < 60 && b.over < 45), B);
const K = r.caught;
    check('スワイプ: 途中でロックオンしても、0.1秒のあと約0.25秒動かし続ければ外れる（量・速さは問わない）。すぐ止まる・置いているだけなら外れない', [K.circle, K.slow, K.tiny].every((c) => c.free && c.at >= 18 && c.at <= 30) && K.circle.turned > 0.05 && [K.over, K.still, K.stops].every((c) => c.at < 0), K);
    check('フリック: 間を置く・遅い・短い・弧を描く・離すのが遅い動きもフリックになる', r.flick.length === 0, r.flick);
    check('フリック: 見回す動きはスワイプ、叩く動きはタップのまま', r.swipe.length === 0 && r.tap.length === 0, r);
    check('フリック: 途中で回った視点は戻り、回る前の向きを基準に動く', r.undo.turned > 0.01 && r.undo.flick && Math.abs(r.undo.side) < 0.02 && r.undo.back < 0.01, r.undo);
const L = r.lock;
    check('スワイプ: ロックオン中もすぐ視点が動き、フリックならロックオンを保って元の視点へ戻る', L.flick.kept && L.flick.flick && L.flick.free > 3 && L.flick.look > 0.02 && L.quick.kept && L.quick.flick && L.shake.kept && !L.shake.flick && [L.flick, L.shake].every((x) => !x.freeNow && x.shift.join() === '0,0'), L);
    check('スワイプ: 確定したらロックオンが外れて、視点が飛ばずに続く。それまでレティクルは目標に付いていく', !L.short.kept && !L.long.kept && L.long.free > 3 && L.long.look > 0.02 && L.long.end > 0.3 && !L.fast.kept && L.fast.free > 10 && [L.long, L.flick, L.short].every((x) => x.follow < 2 && x.jump < 0.12), L);
    check('フリック: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 70. 通話: 話者の色（人間は白・I.D.O.L. はオレンジ）とルビ（日本語だけ） ---
  if (want('70')) {
    const { page, errors, ctx } = await openPage(browser, { rndSeed: 5 });
    const r = await page.evaluate(() => {
      const out = {}, css = (el, k) => getComputedStyle(el)[k];
      startMode('DUEL', { seed: 5 });
      const show = (key, who, vars) => {
        showComms(key, 9, vars, who); commsHud.classList.remove('glow-in');
        const box = commsText.getBoundingClientRect(), rts = [...commsText.querySelectorAll('.rt')];
        return { color: css(commsText, 'color'), name: css(commsName, 'color'), line: getComputedStyle(commsName, '::after').backgroundColor, text: commsText.textContent, rt: rts.map((x) => x.textContent),
          h: box.height, lh: parseFloat(css(commsText, 'lineHeight')), cut: rts.some((x) => { const b = x.getBoundingClientRect(), n = commsName.getBoundingClientRect(); return b.top < n.bottom - 1 || b.left < 0 || b.right > innerWidth; }) };
      };
      out.human = show('call.debug_ruby_human', 'callname.hq'); out.idol = show('call.debug_ruby_idol', 'callname.idol');
      out.plain = show('call.guerrilla_kill_1', 'callname.guerrilla'); out.none = show('call.guerrilla_kill_1');
      const rubyCls = commsHud.classList.contains('has-ruby');
      BM_TEXTS.ja['call.t'] = '{name}と《積層型観測知性》、[漢字:かんじ]。'; BM_TEXTS.en['call.t'] = '{name} test';
      out.vars = show('call.t', 'callname.idol', { name: '<b>《I.D.O.L.》</b>' }); out.tags = commsText.querySelectorAll('b').length;
      out.edit = (() => { showComms('call.debug_ruby_idol', 9, undefined, 'callname.idol'); const a = commsText.innerHTML; openHudEditor(); const m = commsText.innerHTML; closeHudEditor(); return [a !== m, a === commsText.innerHTML]; })();
      out.width = [textJaWidth('《I.D.O.L.》'), textJaWidth('[撃墜:げきつい]'), rubyCls];
      out.name = show('call.debug_ruby_name', 'callname.hq'); out.nick = show('call.debug_ruby_nick', 'callname.hq');
      out.cats = [['callname.hq'], ['callname.guerrilla'], ['callname.idol_x'], ['callname.hq', 'enemy'], ['callname.hq']].map(([k, c]) => { if (!BM_TEXTS.ja[k]) BM_TEXTS.ja[k] = BM_TEXTS.en[k] = 'x'; showComms('call.debug_ruby_nick', 9, undefined, k, c); return getComputedStyle(commsName, '::before').content.replace(/"/g, ''); });
      out.catName = commsName.textContent; delete BM_TEXTS.ja['callname.idol_x']; delete BM_TEXTS.en['callname.idol_x'];
      out.part = parseRuby('ファンタジー、アイドルとファン').filter((p) => p.r).map((p) => p.t + p.r).join();
      out.bad = ['《I.D.O.L.》です', '[撃墜:げきつい]', 'I.D.O.L.です', '《謎》', 'アイドルとファン、カルネ', '《I.D.O.L.'].map((x) => hasRubyError(x, true));
      out.used = Object.entries(BM_TEXTS.ja).filter(([k, x]) => k !== 'call.t' && hasRubyError(x, isRubyKey(k))).map(([k]) => k);
      openOwnRecord(); const dt = document.querySelector('#recordCard [data-ruby]'); out.rec = [dt.textContent, dt.querySelector('.rt').textContent]; document.getElementById('recordCloseBtn').click();
      BM_LANG = 'en'; out.en = show('call.debug_ruby_idol', 'callname.idol'); BM_LANG = 'ja';
      return out;
    }).catch((e) => ({ err: String(e) }));
    const W = 'rgb(255, 255, 255)', O = 'rgb(253, 224, 71)';
    check('通話: 人間は白、I.D.O.L. は黄色（名前・罫線・本文）', !r.err && [r.human, r.plain, r.none].every((x) => [x.color, x.name, x.line].every((c) => c === W)) && [r.idol.color, r.idol.name, r.idol.line].every((c) => c === O), r);
    check('通話: ルビが付き、2行に収まり、名前や画面の端と重ならない', !r.err && r.human.rt.join() === 'アクター,Intelligence Device Observation Layer' && r.idol.rt.join() === 'カルネ,げきつい' && [r.human, r.idol].every((x) => !x.cut && x.h < x.lh * 2 + 2) && !r.plain.rt.length && !r.width[2], r);
    check('用語: 《》ごと出て、ルビは表から付く（英名には積層型観測知性）。括り忘れ・表に無い用語を見つけ、呼び名（アイドル・ファン・カルネ）は本文に書ける。戦績の名刺も同じ', !r.err && r.name.rt.join() === 'アイドル,積層型観測知性' && r.name.text.includes('《Intelligence Device Observation Layer') && !r.name.cut && r.name.h < r.name.lh * 2 + 2 && r.bad.join() === 'false,false,true,true,false,true' && !r.used.length && r.rec.join() === '《I.D.O.L.アイドル》,アイドル', r);
    check('呼び名: 括らずに書くと英文の短縮名称のルビが付く（カタカナの続きには付けない）', !r.err && r.nick.rt.join() === 'C.A.R.N.E.T.,I.D.O.L.,F.A.N.' && !r.nick.text.includes('《') && !r.nick.cut && r.nick.h < r.nick.lh * 2 + 2 && r.part === 'アイドルI.D.O.L.,ファンF.A.N.', [r.nick, r.part]);
    check('話者のカテゴリ: 名前の上に ENEMY・FRIEND・I.D.O.L.。台詞ごとの指定が優先し、本文や名前の文字には混ざらない', !r.err && r.cats.join() === 'FRIEND,ENEMY,I.D.O.L.,ENEMY,FRIEND' && r.catName === '司令部', [r.cats, r.catName]);
    check('通話: 差し込む名前はルビやタグとして読まない・HUD編集のあとも元に戻る・英語ではルビ無し', !r.err && r.vars.rt.join() === 'Intelligence Device Observation Layer,かんじ' && r.tags === 0 && r.vars.text.startsWith('<b>《I.D.O.L.》</b>と《積層型観測知性') && r.edit.every(Boolean) && r.en.rt.length === 0 && r.en.color === O, r);
    check('通話: ページ例外なし', errors.length === 0, errors);
    const glow = await page.evaluate(async () => {
      // 後ろを一色に塗り、光彩の濃さが明るさに従うかを見る
      const gl = renderer.getContext(), org = renderer.render, res = [];
      let level = 0;
      renderer.render = () => { gl.clearColor(level, level, level, 1); gl.clear(gl.COLOR_BUFFER_BIT); };
      showComms('call.debug_ruby_nick', 99, undefined, 'callname.hq');
      for (level of [0, 0.3, 1]) {
        for (let i = 0; i < 40; i++) { __step(3); await new Promise((r) => setTimeout(r, 5)); }
        commsState.remaining = 99;
        res.push([commsGlow.luma, parseFloat(commsHud.style.getPropertyValue('--comms-dark'))]);
      }
      renderer.render = org;
      return { res, shadow: getComputedStyle(commsHud).textShadow.length, before: getComputedStyle(commsHud, '::before').content };
    });
    check('通話の光彩: 後ろが明るいほど濃く、暗いほど薄い。暗がりの板は無い', glow.res[0][1] < 0.05 && glow.res[1][1] > 0.2 && glow.res[1][1] < 0.8 && glow.res[2][1] > 0.95 && glow.before === 'none' && glow.shadow > 100, glow);
    await ctx.close();
  }

  // --- 71. 操作テスト: ビューワーのモデルをアリーナで操作。壊れないダミー、設計中のモデルの姿勢、戻ると元どおり ---
  if (want('71')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'VOXEL_CITY', shield: true });
    const r = await page.evaluate(async () => {
      const out = {}, $ = (id) => document.getElementById(id), C = controlTest;
      applyEnemyOptions(true, 'ALL');
      const env = () => JSON.stringify([currentAreaKey, enemyAttackEnabled, testRivalOnly, rivalSummoned, enemies.map((e) => e.name), playerFrameStyle, C.camMul, C.muzzle, scene.children.filter((o) => o === playerRig.root).length]);
      spawnEnemies(); const before = env();
      openModelViewer(); setViewerModel('DRONE'); out.drone = $('viewerTestBtn').disabled;
      await loadDesignModelFile();
      const run = (key) => {
        setViewerModel(key); $('viewerTestBtn').click(); __step(20);
        const q = { on: C.active && !modelViewer.open && currentAreaKey === 'TEST_ARENA' && gameModeState.screen === 'PLAYING', n: enemies.length, design: Boolean(playerRig.frame && playerRig.frame.design), bar: getComputedStyle($('controlTestBar')).display };
        // 撃つ・爆発・斬撃を当てても壊れず、動かない
        const e = enemies[0], p0 = e.pos.clone();
        for (const k of ['bullet', 'blast', 'melee']) damageEnemy(e, 99999, null, undefined, 40, new THREE.Vector3(1, 0, 0), k);
        mech.pos.set(e.pos.x, e.pos.y, e.pos.z + 22); mech.vel.set(0, 0, 0); resetLockState(e);
        let shots = 0; for (let i = 0; i < 180; i++) { __step(1); shots = Math.max(shots, projectiles.length); }
        q.dummy = e.alive && e.hp === e.maxHp && e.pos.distanceTo(p0) < 1e-6; q.shots = shots;
        const m1 = enemies[1].pos.x; __step(40); q.moves = Math.abs(enemies[1].pos.x - m1) > 0.5; q.fly = enemies[2].pos.y > 8;
        if (playerRig.frame) {
          // 前腕が的を向く・足首が床からの高さを保つ・アンカーが出る・大きさを切り替えられる（設計中のモデルも試合と同じモーション）
          const B = playerRig.frame, v = new THREE.Vector3(), ankle = () => Math.min(...['l', 'r'].map((k) => B.node['foot_' + k].getWorldPosition(v).y)) - mech.pos.y - FRAME_FOOT_Z * FRAME_KK * B.root.scale.x;
          const ax = FRAME_AIM_AXIS.r.clone().applyQuaternion(B.node.lowerarm_r.getWorldQuaternion(new THREE.Quaternion()));
          q.aim = +ax.angleTo(getEnemyCoreCenter(e).sub(B.node.lowerarm_r.getWorldPosition(new THREE.Vector3()))).toFixed(3);
          q.floor = [ankle()];
          queueMechCommand(mech, { type: 'FLICK', dx: 1, dy: 0 }); __step(8); q.floor.push(ankle()); q.slide = mech.state;
          __step(120); for (let i = 0; i < 100; i++) { queueMechCommand(mech, { type: 'RETRO', initial: i === 0 }); __step(1); }
          q.anchor = mech.stableBurst.phase + B.node.heel_claw_l.visible; q.floor.push(ankle());
          q.floor = q.floor.map((x) => +x.toFixed(3));
          q.muzzle = getArmMuzzleWorldPos('RIGHT').distanceTo(mech.pos) < 4.5;
          if (B.guns && B.guns.r.AR) {
            // 武器のモデル: 装備中のものだけが出て、銃口から弾が出る・銃が的を向く・撃つと下がる・換装で切り替わる
            const g = B.guns.r.AR, l = B.guns.l.AR, vis = () => [l.mesh.visible, g.mesh.visible].join();
            queueMechCommand(mech, { type: 'TAP', x: 0, y: 0 }); __step(30);
            mech.pos.set(e.pos.x, e.pos.y, e.pos.z + 22); mech.vel.set(0, 0, 0); resetLockState(e);
            queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'BL' }); queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'AR' }); __step(3);
            q.gun = [vis()]; let kick = 0; for (let i = 0; i < 180; i++) { __step(1); kick = Math.max(kick, g.mesh.position.distanceTo(g.home)); }
            const mz = B.node.lowerarm_r.localToWorld(g.muzzle.clone()), dir = g.back.clone().negate().applyQuaternion(B.node.lowerarm_r.getWorldQuaternion(new THREE.Quaternion()));
            q.gunDir = +dir.angleTo(getEnemyCoreCenter(e).sub(mz)).toFixed(3); q.gunMuzzle = +mz.distanceTo(getArmMuzzleWorldPos('RIGHT')).toFixed(3); q.kick = +kick.toFixed(3);
            queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'AR' }); queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'SG' }); __step(3); q.gun.push(vis());
            queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'BL' }); queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'AR' }); __step(3);
          }
          q.real = Math.abs(getFrameSize(playerRig.frame) - 1) < 1e-6;
        }
        $('controlTestQuitBtn').click(); __step(2);
        q.back = modelViewer.open && modelViewer.model.key === key && !C.active && env() === before;
        return q;
      };
      out.a = run('DESIGN_IRONCLAD_ARMED'); out.b = run('DESIGN_FRAME'); out.c = run('RIVAL_HRAESVELGR'); out.d = run('DESIGN_IRONCLAD_AR');
      setViewerModel('DESIGN_WEAPON_AR'); out.weapon = $('viewerTestBtn').disabled;
      // 途中でほかのモードへ移っても片づく
      setViewerModel('DESIGN_IRONCLAD'); $('viewerTestBtn').click(); __step(5); startMode('MODE_120'); __step(5);
      out.other = !C.active && !enemies.some((e) => e.dummy) && !document.body.classList.contains('control-test');
      return out;
    });
    const ok = (q) => q.on && q.n === 5 && q.bar === 'flex' && q.dummy && q.shots > 0 && q.moves && q.fly && q.back;
    const pose = (q) => q.design && q.aim < 0.12 && q.floor.every((v, i) => v > -0.02 && v < (i === 1 ? 0.35 : 0.06)) && q.slide === 'SLIDE' && q.anchor === 'ANCHOREDtrue' && q.muzzle && q.real;
    check('操作テスト: アリーナに壊れないダミー5つ（動く・浮くものあり）が出て、撃てる。戻ると元の設定のままビューワーが開く', ok(r.a) && ok(r.b) && ok(r.c) && ok(r.d) && !r.c.design && r.drone && r.weapon, r);
    check('操作テスト: 武器のモデル（AR）が前腕に付き、銃口が的を向いて弾がそこから出る。撃つと下がり、換装しても付いたまま', r.d.gun && r.d.gun.join('|') === 'true,true|true,true' && r.d.gunDir < 0.12 && r.d.gunMuzzle < 0.01 && r.d.kick > 0.03 && !r.a.gun, r.d);
    check('操作テスト: 設計中のモデルは腕が的を向き、足が床に着き、アンカーが出て、大きさを切り替えられる', pose(r.a) && pose(r.b) && pose(r.d), r);
    check('操作テスト: ほかのモードを始めると片づく・ページ例外なし', r.other && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 72. 東京・繁華街（試作のステージ）: 射出・道幅・ジャンプで屋上へ・くぐり抜け・陥没の坂・壊れる小物・操作テスト ---
  if (want('72')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TOKYO_CITY' });
    const r = await page.evaluate(async () => {
      const out = {}, render = renderer.render; renderer.render = () => {};   // 描画は重いので止めて、動きだけ見る
      const put = (x, z) => { mech.pos.set(x, getGroundHeightAt(x, z), z); mech.vel.set(0, 0, 0); mech.isGrounded = true; __step(2); };
      const drive = (x, z, vz, n) => { put(x, z); let low = 9; for (let i = 0; i < n; i++) { mech.vel.x = 0; mech.vel.z = vz; __step(1); low = Math.min(low, mech.pos.y); } return [mech.pos.z, low]; };
      out.menu = document.getElementById('menuAreaTokyoBtn').classList.contains('active') && !document.getElementById('menuWeatherRow').classList.contains('hidden');
      applyEnemyOptions(false, 'NO_RIVAL');
      out.land = TOKYO_LAUNCH_POINTS.map((q, i) => { startMode('TEST', { seed: i + 1 }); __step(240); return !mech.dropLocked && mech.isGrounded && !pointCollidesObstacle2D(mech.pos.x, mech.pos.z, 0.5); }).every(Boolean);
      // 連続ジャンプで、実際のビルの屋上に登れる（階数ごとに 1 棟。道路の側から）
      const climb = (lot) => {
        const west = Math.abs(lot.x0) < Math.abs(lot.x1), x = west ? lot.x0 - 3 : lot.x1 + 3, z = (lot.z0 + lot.z1) / 2, h = lot.floors * TOKYO_FLOOR;
        put(x, z); mech.boostGauge = 100; mech.overheated = false;
        let n = 0; for (let i = 0; i < 260 && !(mech.isGrounded && i > 5 && mech.pos.y > h - 0.5); i++) {
          if (i % 17 === 0 && mech.pos.y < h + 0.6 && n < 7) { mech.yaw = west ? -Math.PI / 2 : Math.PI / 2; queueMechCommand(mech, { type: 'FLICK', dx: 0, dy: -120, ui: {} }); n++; }
          if (mech.pos.y > h + 0.1) mech.vel.x = west ? 7 : -7; else mech.vel.x = 0; mech.vel.z = 0;
          __step(1);
        }
        return [lot.floors, n, +(mech.pos.y - h).toFixed(1)];
      };
      const plain = getTokyoLots().filter((l) => l.kind === '' && Math.hypot(l.x0, l.z0) < 200 && Math.abs(l.x0) !== 50.5 && Math.abs(l.x1) !== 50.5);
      out.climb = [1, 2, 3, 4, 5].map((f) => climb(plain.find((l) => l.floors === f && Math.min(Math.abs(l.x0), Math.abs(l.x1)) === 14.5) || plain.find((l) => l.floors === f)));
      out.low = getTokyoLots().filter((l) => l.floors > 0 && l.floors <= 3).length / getTokyoLots().filter((l) => l.floors > 0).length; out.max = Math.max(...getTokyoLots().map((l) => l.floors)); out.tall = getTokyoLots().filter((l) => l.floors >= 10).length;
      camera.updateMatrixWorld(); tokyoTree.mesh.onBeforeRender(renderer, scene, camera); out.tree = [camera.position.distanceTo(tokyoTree.mesh.position), (TOKYO_TREE.x - camera.position.x) / (TOKYO_TREE.z - camera.position.z) - (tokyoTree.mesh.position.x - camera.position.x) / (tokyoTree.mesh.position.z - camera.position.z)];
      out.road = ['AVENUE', 'STREET', 'MIDDLE', 'LOCAL'].map((k) => TOKYO_ROAD_TYPES[k].width); out.cross = [[0, -70], [87.5, 90], [47.5, 0], [-127.5, 100]].every(([x, z]) => !pointCollidesObstacle2D(x, z, MECH_RADIUS));
      mech.vel.set(0, 0, 0);
      out.under = drive(46.3, 44, -10, 240)[0] < 14 && drive(47.3, 44, -10, 240)[0] < 14;
      out.hole = [drive(0, 156, -10, 380), drive(0, 102, 10, 380)];
      put(46.4, 24); mech.vel.y = 60; mech.isGrounded = false; let top = 0; for (let i = 0; i < 60; i++) { __step(1); top = Math.max(top, mech.pos.y); } out.head = [top, mech.pos.x, mech.pos.z];
      out.shot = [segmentFirstTerrainHitT(47, 1.5, 44, 47, 1.5, 8), segmentFirstTerrainHitT(47, 1.5, 44, 47, 14, 24)];
      const car = areaProps.list.find((p) => p.kind === 'car' && p.x === 2.1 && p.z === 208); put(2.1, 208); __step(5); out.crush = car.hit; resetAll(); out.reset = !car.hit;
      setCityWeather('NIGHT', false); out.light = tokyoFacadeMats.every((m) => m.emissiveIntensity === CITY_WEATHERS.NIGHT.windowLight);
      openModelViewer(); await loadDesignModelFile(); setViewerModel('DESIGN_IRONCLAD'); startControlTest(); __step(10);
      out.ctest = controlTest.active && currentAreaKey === 'TOKYO_CITY' && Math.abs(getFrameSize(playerRig.frame) - 1) < 1e-6 && enemies.length === 5; endControlTest();
      switchBattleArea('TEST_ARENA'); out.clean = areaProps.list.length === 0 && !obstacles.some((o) => o.passUnder);
      renderer.render = render; __step(2);
      return out;
    });
    check('東京: どの射出位置からも道路に着地し、操作できる。メニューで選べて天候の行が出る', r.land && r.menu, r);
    check('東京: 道幅は道路構造令の断面（29・22・14・6m）どおり。ビルは3階以下が半分ほどで、高層（10〜18階）が少し混じる。遠景の塔は描画の範囲の中に、正しい方向で出る。1〜5階建ての屋上へ連続ジャンプで登れる', r.cross && r.road.join() === '29,22,14,6' && r.max <= 18 && r.tall >= 8 && r.tall <= 20 && r.tree[0] < 700 && Math.abs(r.tree[1]) < 1e-6 && r.low > 0.45 && r.climb.every(([f, n, d]) => Math.abs(d) < 0.7 && n <= f + 1), r);
    check('東京: 倒れかけたビルの下をくぐれ、跳ぶと頭が当たって止まる。弾も下は通り、ビルには当たる', r.under && r.head[0] > 3 && r.head[0] < 12 && Math.abs(r.head[1] - 46.4) < 0.1 && r.shot[0] === null && r.shot[1] > 0, r);
    check('東京: 陥没した道路を、南北どちらからも坂で下りて上がれる', r.hole[0][0] < 109 && r.hole[1][0] > 150 && r.hole[0][1] < -5.5 && r.hole[1][1] < -5.5, r.hole);
    check('東京: 車は触れると壊れ、やり直すと戻る。窓明かりが天候に合う。操作テストは実寸。エリアを替えると片づく', r.crush && r.reset && r.light && r.ctest && r.clean, r);
    // 質感（js/game/02f-tokyo-look.js）: 「高」は凹凸・つや・映り込みつき、「低」は色と発光だけ。形と当たり判定は同じ
    const look = await page.evaluate(() => {
      switchBattleArea('TOKYO_CITY'); startMode('TEST', { seed: 3 }); __step(3);
      const walls = () => { const out = []; arenaGroup.traverse((o) => { if (o.material && o.material.emissiveMap && o.material.vertexColors && o.geometry.attributes.position.count > 300) out.push(o.material); }); return out; };
      const stat = () => { const w = walls(), rich = w.filter((m) => m.userData.tkLight === 'wall' && m.map.isDataTexture).length; let tris = 0; arenaGroup.traverse((o) => { if (o.geometry && o.geometry.index) tris += o.geometry.index.count / 3 * (o.count || 1); }); return { n: w.length, rich, tris, obst: obstacles.length, occ: occluders.length, props: areaProps.list.length }; };
      const o = { text: /fillText|strokeText/.test(String(createTokyoAtlasSet)), hiDefault: tokyoLookHigh, hi: stat() };
      setCityWeather('DAY'); const env0 = tokyoLook.env, refl0 = tokyoLight.refl.value, amb0 = tokyoLight.ambWall.value.r; o.glowDay = tokyoLook.glowMeshes.some((m) => m.visible);
      setCityWeather('NIGHT'); o.envSwap = tokyoLook.env !== env0 && tokyoLight.refl.value !== refl0 && tokyoLight.ambWall.value.r < amb0 * 0.6; o.std = 0; arenaGroup.traverse((m) => { if (m.isMesh && m.material.isMeshStandardMaterial && m.material.map) o.std++; }); o.glowNight = tokyoLook.glowMeshes.length > 0 && tokyoLook.glowMeshes.every((m) => m.visible);
      document.getElementById('tokyoLookBtn').click(); __step(3);
      o.low = stat(); o.lowOn = tokyoLookHigh === false && tokyoLook.env === null; o.btnLow = document.getElementById('tokyoLookBtn').textContent; o.saved = localStorage.getItem('bm.envDetail.v1');
      document.getElementById('tokyoLookBtn').click(); __step(3);
      o.back = stat(); o.btnHigh = document.getElementById('tokyoLookBtn').textContent;
      return o;
    });
    check('東京: 看板に文字が無い。質感「高」は外壁の大半に陰影と金属の色を描き込んだ模様が付き、画素ごとに光を計算する材質は模様つきの所に残っていない。天候で映り込みと街灯の光が替わる', !look.text && look.hiDefault && look.hi.n > 150 && look.hi.rich > look.hi.n * 0.9 && look.envSwap && look.std === 0 && !look.glowDay && look.glowNight, look);
    check('東京: 質感「低」は凹凸・映り込みなしで、形・当たり判定・小物の数は「高」と同じ。ボタンで切り替わり保存される', look.lowOn && look.low.rich === 0 && look.low.n === look.hi.n && look.low.tris === look.hi.tris && look.low.obst === look.hi.obst && look.low.occ === look.hi.occ && look.low.props === look.hi.props && look.saved === 'low' && look.btnLow !== look.btnHigh && look.back.rich === look.hi.rich, look);
    // マップの三角形の上限 15万（2026-12-24 ユーザー決定）: 画面の描画と影の描画の合計。機体・敵・エフェクトは除く（マップを隠した回との差）
    const tri = await page.evaluate(() => {
      const sm = renderer.shadowMap, orig = sm.render.bind(sm); let shadow = 0; shadowUpdateEvery = 1;   // 測るあいだは影を毎回描く
      sm.render = (l, s, c) => { const b = renderer.info.render.triangles; orig(l, s, c); shadow = renderer.info.render.triangles - b; };
      const frame = () => { __step(1); renderer.render(scene, camera); return renderer.info.render.triangles + shadow; };
      const cost = (area, pts) => { switchBattleArea(area); startMode('TEST', { seed: 3 }); __step(20); mech.maxHp = mech.hp = 1e9;
        return Math.max(...pts.map(([x, z, yaw]) => { mech.pos.set(x, getGroundHeightAt(x, z), z); mech.vel.set(0, 0, 0); mech.yaw = yaw; __step(20); const a = frame(); arenaGroup.visible = false; const b = frame(); arenaGroup.visible = true; return a - b; })); };
      const o = { tokyo: cost('TOKYO_CITY', [[0, 226, 0], [-150, -60, 0], [0, -226, 3.14], [226, 0, 1.57], [0, 0, 0]]), city: cost('VOXEL_CITY', [[0, 226, 0], [0, 48, 0], [0, -226, 3.14]]) };
      // 機体と武器の影は、影専用の箱で落とす（05d-shadow-proxy.js）: 影の描画の三角形は少なく、箱はふだん見えない
      { frame(); const fm = scene.getObjectByName('frame_mesh'); o.proxy = { shadow, n: shadowProxies.length, real: fm ? fm.castShadow : null, hidden: shadowProxies.every((q) => !q.visible), box: shadowProxies.every((q) => q.castShadow), skinned: shadowProxies.filter((q) => q.isSkinnedMesh && q.userData.shadowOf === fm).length };
        // 影の絵を描き直すのは 2 フレームに 1 回（ふだんの設定）
        shadowUpdateEvery = 2; let drawn = 0; for (let i = 0; i < 6; i++) { shadow = 0; renderer.render(scene, camera); if (shadow > 0) drawn++; }
        o.proxy.drawn = drawn; o.proxy.auto = sm.autoUpdate; shadowUpdateEvery = 1; }
      // 箱の機体（敵メカ・ドローン）は、同じ材質の部品をまとめて描く（05b-rig-batch.js）。部品を隠すと、まとめた網のその部分も消える
      { const es = enemies.filter((e) => e.rig && e.rig.batches), b0 = es.length ? es[0].rig.batches[0] : null, sk = b0 && b0.skeleton, zero = (i) => sk.boneMatrices.slice(i * 16, i * 16 + 16).every((v) => v === 0);
        o.batch = { n: es.length, of: enemies.length, few: es.every((e) => e.rig.batches.length >= 1 && e.rig.batches.length <= 8), skinned: es.every((e) => e.rig.batches.every((q) => q.isSkinnedMesh && q.material.skinning)), off: es.every((e) => e.rig.batches.every((q) => q.skeleton.bones.every((p) => !p.isMesh))) };
        if (sk) { sk.update(); o.batch.shown = !zero(0); sk.bones[0].visible = false; sk.update(); o.batch.hidden = zero(0); sk.bones[0].visible = true; sk.update(); } }
      sm.render = orig; shadowUpdateEvery = 2;
      // 遠くほど粗く（東京）: 近くのビル・瓦礫・並木・電柱は細かい網、遠くは三角形の少ない網（電線は描かない）
      switchBattleArea('TOKYO_CITY'); startMode('TEST', { seed: 3 }); __step(20); renderer.render(scene, camera);
      const lods = []; arenaGroup.traverse((q) => { if (q.isLOD) lods.push(q); });
      const cp = camera.getWorldPosition(new THREE.Vector3()), count = (l) => (l.object.isMesh ? l.object.geometry.index.count : 0), nearL = lods.filter((q) => q.position.distanceTo(cp) < 55), farL = lods.filter((q) => q.position.distanceTo(cp) > 180);
      o.lod = { n: lods.length, near: nearL.length, far: farL.length, nearFine: nearL.every((q) => q.getCurrentLevel() === 0), farCoarse: farL.every((q) => q.getCurrentLevel() === q.levels.length - 1), fewer: lods.every((q) => q.levels.every((l, i) => !i || count(l) <= count(q.levels[i - 1])) && count(q.levels[q.levels.length - 1]) < count(q.levels[0])), detail: lods.filter((q) => q.levels.length === 3).length, obst: obstacles.length };
      // 計測用の設定: ノーマルマップ あり にすると、外壁・路面の材質が画素ごとの光の計算に替わる（シェーダーが通る）。なし に戻す。fps の表示は出し入れできる
      { setTokyoNormalMap(true); renderer.render(scene, camera);
        const progs = renderer.info.programs.filter((q) => q.cacheKey.includes(':n')), keyOf = (k) => progs.some((q) => q.cacheKey.includes('tkLight:' + k + ':n'));
        o.nrm = { on: tokyoNormalMap, wall: keyOf('wall'), road: keyOf('road'), plain: keyOf('plain'), ok: progs.every((q) => !q.diagnostics), obst: obstacles.length };
        setTokyoNormalMap(false); renderer.render(scene, camera); o.nrm.off = !tokyoNormalMap; o.nrm.btn = document.getElementById('tokyoNormalBtn').textContent;
        // 汚し（場所で決まる雨だれ・しみ）: 既定は あり。なし にすると汚しの無いシェーダーに替わる
        { const has = () => renderer.info.programs.some((q) => q.usedTimes > 0 && q.cacheKey.includes('tkLight:wall') && q.cacheKey.includes(':g')); o.nrm.grimeOn = TOKYO_GRIME.on && has(); setTokyoGrime(false); renderer.render(scene, camera); o.nrm.grimeOff = !arenaGroup.children.some((q) => false) && !TOKYO_GRIME.on; setTokyoGrime(true); renderer.render(scene, camera); o.nrm.grimeBack = has(); }
        { o.nrm.film = renderer.toneMapping === THREE.CustomToneMapping && renderer.toneMappingExposure === 1 && citySkyMat.uniforms.uSunCol.value.r > 0; setFilmTone(false); o.nrm.filmOff = renderer.toneMappingExposure === 0; setFilmTone(true); o.nrm.filmBack = renderer.toneMappingExposure === 1; }
        { setPostFx(true); renderer.render(scene, camera); o.nrm.post = POST_FX.on && Boolean(POST_FX.rt) && POST_FX.rt.width > 8 && renderer.info.render.triangles > 1000 && renderer.getRenderTarget() === null; setPostFx(false); renderer.render(scene, camera); o.nrm.postOff = !POST_FX.on && renderer.info.render.triangles > 1000; setPostFx(true); }
        setPerfReadout(true); o.nrm.fpsOn = document.getElementById('perfReadout').style.display; setPerfReadout(false); o.nrm.fpsOff = document.getElementById('perfReadout').style.display; }
      return o;
    });
    check('計測用: ノーマルマップ あり／なし を切り替えられる（既定は なし。当たり判定は同じ）。fps の表示を出し入れできる', tri.nrm.on && tri.nrm.wall && tri.nrm.road && tri.nrm.plain && tri.nrm.ok && tri.nrm.off && tri.nrm.obst === tri.lod.obst && /なし|Off/.test(tri.nrm.btn) && tri.nrm.fpsOn === 'block' && tri.nrm.fpsOff === 'none', tri.nrm);
    check('汚し: 場所で決まる雨だれ・しみを掛ける（既定は あり。設定で切り替えられる）', tri.nrm.grimeOn && tri.nrm.grimeOff && tri.nrm.grimeBack, tri.nrm);
    check('画面全体の色の出し方: 明るい所を丸めるフィルム調を掛ける（既定は あり。設定で切り替えられる）・空に雲ごしの明るみがある', tri.nrm.film && tri.nrm.filmOff && tri.nrm.filmBack, tri.nrm);
    check('画面の仕上げ: 光のにじみと周辺の減光を後掛けする（既定は あり。設定で切り替えられる）。三角形の数の計測は消さない', tri.nrm.post && tri.nrm.postOff, tri.nrm);
    check('影: 機体と武器の影は影専用の箱で落とす（影の描画は 2 千三角形未満。機体の箱は 1 つの網。本物の網は影を落とさず、箱はふだん見えない）', tri.proxy.shadow > 100 && tri.proxy.shadow < 6000 /* 敵の箱の機体（まとめた網。隠れた部品のつぶれた三角形も数に入る）を含む */ && tri.proxy.n >= 5 && tri.proxy.skinned === 1 && tri.proxy.real === false && tri.proxy.hidden && tri.proxy.box, tri.proxy);
    check('敵の箱の機体は、同じ材質の部品をまとめて描く（まとめた網は 1 機 1〜8 個。部品を隠すとその部分も消える）', tri.batch.n > 0 && tri.batch.n === tri.batch.of && tri.batch.few && tri.batch.skinned && tri.batch.off && tri.batch.shown && tri.batch.hidden, tri.batch);
    check('影: 影の絵を描き直すのは 2 フレームに 1 回', tri.proxy.drawn === 3 && tri.proxy.auto === false, tri.proxy);
    check('東京: 遠くの物は三角形の少ない網で描く（近くは細かいまま）', tri.lod.n > 200 && tri.lod.near > 0 && tri.lod.far > 50 && tri.lod.nearFine && tri.lod.farCoarse && tri.lod.fewer && tri.lod.detail > 90 /* 崩れていないビルは 3 段（窓が立体・ふつう・遠く用）。約半分は崩れたビル（2 段） */, tri.lod);
    // 建物の影の焼き込み（02f-tokyo-look.js）
    const bake = await page.evaluate(() => {
      switchBattleArea('TOKYO_CITY'); startMode('TEST', { seed: 3 }); __step(45);
      const o = {}, L = getTokyoLots().filter((l) => l.floors >= 10 && l.kind !== 'broken').sort((a, b) => b.floors - a.floors)[0];
      const d = dirLight.position.clone().sub(dirLight.target.position);
      o.light = Math.abs(d.x / d.y - TOKYO_BAKE.lx) < 1e-6 && Math.abs(d.z / d.y - TOKYO_BAKE.lz) < 1e-6;   // 光の向きが焼き込みの前提と同じ
      o.behind = tokyoBakedShadowAt(L.x0 - 2, 0, L.z0 - 1.5);                                                   // 高層ビルの、光と反対側の足元
      o.front = tokyoBakedShadowAt(L.x1 + 2, L.floors * 3 + 1, L.z1 + 2);                                       // その屋上より上・光の側
      o.roof = tokyoBakedShadowAt((L.x0 + L.x1) / 2, L.floors * 3 + 0.02, (L.z0 + L.z1) / 2);                   // 自分の屋上は自分の影に入らない
      const road = []; for (let z = -230; z <= 230; z += 4) road.push(tokyoBakedShadowAt(0, 0, z));
      o.road = [Math.min(...road), Math.max(...road), road.filter((v) => v < 0.1).length / road.length];
      let cast = 0, patched = 0, plain = 0; arenaGroup.traverse((m) => { if (m.isMesh && m.castShadow) cast++; if (!m.isMesh || !m.visible) return; if (isTokyoLitMaterial(m.material)) (m.material.userData.tkBake ? patched++ : m.material.userData.noBake ? 0 : plain++); });
      o.cast = cast; o.extra = tokyoBakeExtra.length; o.patched = patched; o.plain = plain;
      let unit = 0; for (const c of scene.children) if (c !== arenaGroup) c.traverse((m) => { if (m.isMesh && m.material && m.material.userData && m.material.userData.tkBake) unit++; });
      o.unit = unit;
      renderer.render(scene, camera); o.tex = tokyoBake.uniforms.tkBake.value === tokyoBake.tex && tokyoBake.n;
      o.range = [dirLight.shadow.camera.right, dirLight.shadow.camera.bottom];
      // 隅の暗がり: ビルの壁ぎわは濃く、大通りの真ん中は薄い。窓の奥の部屋: 外壁の材質に計算が入り、シェーダーが全部動く
      o.ao = [tokyoBakedAoAt(L.x1 + 0.8, (L.z0 + L.z1) / 2), tokyoBakedAoAt(0, -70)];
      let rooms = 0, walls = 0; arenaGroup.traverse((m) => { if (m.isMesh && m.material.emissiveMap && m.material.userData.tkLight === 'wall') { walls++; if (m.material.userData.tkBake) rooms++; } });
      o.rooms = [rooms, walls]; o.shaderOk = renderer.info.programs.every((q) => !q.diagnostics || q.diagnostics.runnable); o.roomTypes = ['事務所', '店', '住居', '荒れた部屋'].every((w, i) => TOKYO_ROOM_TYPES[i] === w) && tokyoLight.rooms.value.image.width === 256; o.strips = 0; arenaGroup.traverse((m) => { if (m.isMesh && m.material.isMeshBasicMaterial && m.material.map && m.material.color.getHex() === 0) o.strips++; });
      setCityWeather('DAY'); const day = tokyoLook.room.value; setCityWeather('NIGHT'); o.roomLight = [day, tokyoLook.room.value]; setCityWeather('DAY');
      switchBattleArea('TEST_ARENA'); startMode('TEST', { seed: 3 }); __step(5); renderer.render(scene, camera);
      o.rangeBack = dirLight.shadow.camera.right;
      o.cleared = tokyoBake.tex === null && tokyoBake.uniforms.tkBake.value === tokyoBake.neutral && tokyoBakedShadowAt(0, 0, 0) === 0;
      return o;
    });
    check('東京: 建物の影は焼き込み。高層ビルの陰は日かげ・光の側と屋上は日なた、大通りは日なたと日かげが混じる。マップの物は毎フレームの影を落とさない（車も焼き込み）', bake.light && bake.behind > 0.8 && bake.front < 0.05 && bake.roof < 0.05 && bake.road[0] < 0.05 && bake.road[1] > 0.8 && bake.road[2] > 0.3 && bake.cast === 0 && bake.extra >= 40 /* 車・バンの影の箱（並木は 00469 で無くした） */, bake);
    check('東京: ステージの材質と機体の材質が焼き込みの影を受ける。ほかのエリアへ移ると影の絵は外れる', bake.patched > 200 && bake.plain === 0 && bake.unit > 0 && bake.tex >= 1024 && bake.cleared, bake);
    check('東京: 隅の暗がりは壁ぎわが濃く大通りの真ん中が薄い。窓の奥の部屋（4種類の絵）が外壁の全部に入り、昼は明るく夜は暗い。シェーダーは全部動く', bake.ao[0] > 0.3 && bake.ao[1] < 0.1 && bake.rooms[0] > 150 && bake.rooms[0] === bake.rooms[1] && bake.shaderOk && bake.roomTypes && bake.strips === 0 && bake.roomLight[0] > 0.2 && bake.roomLight[1] < 0.1, bake);
    check('東京: 毎フレームの影の範囲は機体のまわり 50m。ほかのエリアへ移ると 95m に戻る', bake.range[0] === 50 && bake.range[1] === -50 && bake.rangeBack === 95, bake);
    check('マップの三角形（画面＋影の描画。機体などは除く）が、東京・市街地とも上限の 15万を超えない', tri.tokyo > 20000 && tri.tokyo < 150000 && tri.city > 20000 && tri.city < 150000, tri);
    check('東京: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 73. 新フレーム（既定の自機・ライバル機）: 05c〜05f ---
  if (want('73')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(() => {
      const out = { style: playerFrameStyle }, v = new THREE.Vector3(); switchPlayerFrameStyle('FRAME');
      startMode('TEST', { seed: 41 }); enemyAttackEnabled = false; setRivalSummoned(true); __step(200);
      const rv = enemies.find((e) => e.kind === 'RIVAL');
      out.frames = [Boolean(playerRig.frame), Boolean(rv.rig.frame)];
      out.shared = playerRig.frame.mesh.geometry.index.count === rv.rig.frame.mesh.geometry.index.count && playerRig.frame !== rv.rig.frame;
      // 膝・飛節は、どの動きでも限界（41°・42°）より伸びず、折り切りもしない。位置に NaN が出ない
      const org = finishFrameBody, lim = { knee: 0, hock: 0, near: 9, low: 9, nan: 0, n: 0, open: 0 }; let on = false;
      finishFrameBody = (rig, m, an) => { org(rig, m, an); if (!on) return; const O = rig.frame.pose; lim.n++; for (const k of ['L', 'R']) { const g = O.leg[k]; lim.knee = Math.max(lim.knee, g.knee); lim.hock = Math.max(lim.hock, g.hk); lim.near = Math.min(lim.near, g.reach); const y = rig.frame.node[k === 'L' ? 'foot_l' : 'foot_r'].getWorldPosition(v).y; if (!Number.isFinite(y)) lim.nan++; if (modelViewer.open) lim.low = Math.min(lim.low, y); } if (rig.wreckFrom || VIEWER_WRECK.includes(modelViewer.motion) || (rig.frame.mo && (rig.frame.mo.slash || rig.frame.mo.cv.w > 0.01))) return; for (const k of ['l', 'r']) { const g = getFrameGun(rig.frame, k, m); if (!g) continue; const d = g.back.clone().negate().transformDirection(rig.frame.node['lowerarm_' + k].matrixWorld), a = Math.atan2(-d.x, -d.z) - m.yaw; lim.open = Math.max(lim.open, Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 57.3); } };
      openModelViewer(); setViewerModel('PLAYER_FRAME'); on = true;
      for (const x of [...VIEWER_MESSIAH_MOTIONS, ...VIEWER_WRECK]) setViewerMotion(x.key);
      on = false; closeModelViewer(); out.lim = lim;
      // 立っているとき: 少し向きを変えても足は動かず、大きく向きを変えると踏み替える
      startMode('TEST', { seed: 42 }); enemyAttackEnabled = false; for (const e of enemies) e.pos.y = 900; mech.lock.lockedTarget = null; __step(240);
      const foot = () => ['l', 'r'].map((k) => { const p = playerRig.frame.node['foot_' + k].getWorldPosition(new THREE.Vector3()); return [p.x, p.z]; }), d = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
      const f0 = foot(); __step(60); out.still = +d(f0, foot()).toFixed(3);
      mech.yaw += 0.35; if (Number.isFinite(mech.targetYaw)) mech.targetYaw = mech.yaw; __step(40); out.small = +d(f0, foot()).toFixed(3);
      mech.yaw += 1.2; if (Number.isFinite(mech.targetYaw)) mech.targetYaw = mech.yaw; __step(90); out.big = +d(f0, foot()).toFixed(3);
      out.width = +Math.hypot(foot()[0][0] - foot()[1][0], foot()[0][1] - foot()[1][1]).toFixed(2);
      // M-42: 試合の自機・ライバル機とも、装備した腕に実物のモデルが出る。構えていなくても銃身はほぼ水平で、銃口は床に入らない
      queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'AR' }); queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'AR' }); __step(60);
      out.m42 = ['l', 'r'].map((k) => { const B = playerRig.frame, g = B.guns[k].AR, p = B.node['lowerarm_' + k].localToWorld(g.muzzle.clone()); return [g.mesh.visible, B.node['w_lowerarm_' + k].scale.x < 0.01, +(p.y - mech.pos.y).toFixed(2)]; });
      out.m42rival = rv.rig.frame.guns.r.AR.mesh.visible === (rv.mech.equippedArms.RIGHT === 'AR');
      // 滑って止まるとき・着地で深く沈み（膝の限界の中で）、そのあと立ち姿に戻る。炎のにじみが炎に付いてくる
      const hip = () => playerRig.frame.node.pelvis.getWorldPosition(v).y - mech.pos.y, low = (n) => { let y = 9; for (let i = 0; i < n; i++) { __step(1); y = Math.min(y, hip()); } return +y.toFixed(3); };
      startMode('TEST', { seed: 43 }); enemyAttackEnabled = false; for (const e of enemies) e.pos.y = 900; __step(240); out.hip = { stand: +hip().toFixed(3) };
      queueMechCommand(mech, { type: 'FLICK', dx: -1, dy: 0 }); __step(4); const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 500); cam.position.set(mech.pos.x + 3, mech.pos.y + 2, mech.pos.z + 5); cam.lookAt(mech.pos.x, mech.pos.y + 1, mech.pos.z); renderer.render(scene, cam);
      out.bloom = [playerRig.thrusterBlooms.length, Math.max(...playerRig.thrusterBlooms.map((q) => q.material.opacity))]; out.hip.skid = low(110); __step(150);
      mech.pos.y += 9; mech.vel.set(0, 0, 0); mech.isGrounded = false; out.hip.land = low(110); __step(150); out.hip.back = +hip().toFixed(3); renderer.render(scene, cam); out.bloom.push(Math.max(...playerRig.thrusterBlooms.map((q) => q.material.opacity)));
      // フレースヴェルグへ切り替えても戻しても動く。装甲つきの別の形で、削除した箱の機体は選べない
      const g0 = playerRig.frame.mesh.geometry; switchPlayerFrameStyle('HRAESVELGR'); __step(5); out.hr = [playerRig.style, playerRig.frame.mesh.geometry !== g0, playerRig.frame.mesh.geometry.index.count / 3];
      switchPlayerFrameStyle('IRONCLAD'); switchPlayerFrameStyle('VANGUARD'); out.gone = playerFrameStyle === 'HRAESVELGR'; switchPlayerFrameStyle('FRAME'); __step(5); out.back = playerRig.frame.mesh.geometry === g0;
      return out;
    });
    check('新フレーム: 既定の自機はフレースヴェルグ。ライバル機は自機と同じ機体になる', r.style === 'HRAESVELGR' && r.frames.every(Boolean) && r.shared, r);
    check('新フレーム: 全モーションで膝41°・飛節42°より伸びず、足が床に潜らない', r.lim.n > 3000 && r.lim.knee < 41.6 && r.lim.hock < 42.1 && r.lim.near > 0.655 && r.lim.low > 0.09 && r.lim.nan === 0, r.lim);
    check('新フレーム: 狙っていないときも銃は外へ開いて前を向き、どの動きでも後ろを向かない', r.lim.open > 20 && r.lim.open < 65, r.lim);
    check('新フレーム: 足を大きく開いて立ち、少しの向き変えでは足が動かず、大きく向くと踏み替える', r.still < 0.02 && r.small < 0.02 && r.big > 0.3 && r.width > 0.9, r);
    check('新フレーム: M-42 を装備した腕に実物のモデルが出て（仮の銃は隠れ）、銃口が床に入らない', r.m42.every((q) => q[0] && q[1] && q[2] > 0.1) && r.m42rival, [r.m42, r.m42rival]);
    check('新フレーム: 摩擦の制動と着地で腰が深く沈み、立ち姿へ戻る', r.hip.skid < r.hip.stand - 0.2 && r.hip.land < r.hip.stand - 0.28 && Math.abs(r.hip.back - r.hip.stand) < 0.05, r.hip);
    check('新フレーム: バーニアの炎ににじみが付き、噴いていないときは消える', r.bloom[0] === 6 && r.bloom[1] > 0.2 && r.bloom[2] === 0, r.bloom);
    check('新フレーム: フレースヴェルグとの切り替え・削除した箱の機体は選べない・ページ例外なし', r.hr[0] === 'HRAESVELGR' && r.hr[1] && r.hr[2] < 36000 && r.gone && r.back && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 88. 新フレームのカバー（05f の updateFrameCover）: 待機・射撃・滑り込み ---
  if (want('88')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(() => {
      const out = {}; startMode('TEST', { seed: 43 }); enemyAttackEnabled = false; for (const e of enemies) e.pos.y = 900; __step(60);
      queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'AR' }); __step(30);
      // カバー: 画面の左に映っていれば左肩、右なら右肩の後ろを壁に当て、胸は少しカメラ側。撃つときは近接武器でない腕だけを壁の上へ出す
      {
        const cov = obstacles.filter((o) => o.isWaistHigh && o.halfW > 1.5).sort((a, b) => Math.hypot(a.x - mech.pos.x, a.z - mech.pos.z) - Math.hypot(b.x - mech.pos.x, b.z - mech.pos.z))[0], z = cov.z + cov.halfD, zz = z + MECH_RADIUS + 0.05;
        queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'BL' }); __step(2); autoFire = false; lockSystem.manualUnlockCooldown = 999;
        mech.pos.set(cov.x, getGroundHeightAt(cov.x, zz), zz); mech.vel.set(0, 0, 0); mech.yaw = 0; mech.pitch = 0; __step(60);
        const B = playerRig.frame, C = B.mo.cv, y0 = mech.pos.y, at = (n) => B.node[n].getWorldPosition(new THREE.Vector3());
        const look = () => { const l = at('upperarm_l').z - z, r = at('upperarm_r').z - z, b = B.mo.yaw + B.mo.p[FC.yaw] / FDEG; return { side: C.side, l: +l.toFixed(2), r: +r.toFixed(2), chest: +Math.cos(b).toFixed(2), head: +(at('head').y - y0).toFixed(2), w: +C.w.toFixed(2) }; };
        const sx = new THREE.Vector3(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z).project(camera).x;
        const P = THREE.Vector3.prototype.project; let force = 0;
        const run = (n) => { THREE.Vector3.prototype.project = function (c) { P.call(this, c); if (force) this.x = force; return this; }; __step(n); THREE.Vector3.prototype.project = P; };
        out.cov = { auto: C.side === (sx <= 0 ? 1 : -1), top: +(cov.topY - y0).toFixed(2) };
        force = -0.3; run(60); out.cov.left = look(); force = 0.3; run(60); out.cov.right = look(); out.cov.head = +(playerRig.frame.node.head.getWorldPosition(new THREE.Vector3()).y - mech.pos.y).toFixed(2);
        const T = enemies.find((e) => e.alive !== false && !e.dummy); T.pos.set(cov.x, getGroundHeightAt(cov.x, cov.z - 40), cov.z - 40);
        const pos0 = mech.pos.clone(); fireArmShot('RIGHT', WEAPONS.AR, T, mech); run(14);
        out.cov.fire = { L: +C.L.toFixed(2), R: +C.R.toFixed(2), muzzle: +(B.node.lowerarm_r.localToWorld(B.guns.r.AR.muzzle.clone()).y - cov.topY).toFixed(2), moved: +mech.pos.distanceTo(pos0).toFixed(3) };
        run(150); out.cov.back = +C.R.toFixed(2);
        queueMechCommand(mech, { type: 'FLICK', dx: 0, dy: 90, yaw: mech.yaw }); __step(90); out.cov.exit = [+C.w.toFixed(3), +Math.hypot(C.x, C.z).toFixed(3)];
        // ダッシュで近づくと、壁に触れる前から体を横へ向けて滑り込み、途切れずにカバーの姿勢へつながる。壁から遠ざかる・届かないときは滑り込まない
        const dash = (dist, yaw, ox = 0) => { exitCoverState(mech); clearLockPreservingView(null, false); lockSystem.lockedTarget = null; lockSystem.manualUnlockCooldown = 999; T.pos.y = 900; mech.pos.set(cov.x + ox, getGroundHeightAt(cov.x + ox, z + dist), z + dist); mech.vel.set(0, 0, 0); mech.yaw = yaw; mech.pitch = 0; mech.boost = 100; __step(90); B.mo.cv.app = 0; const y1 = mech.yaw; queueMechCommand(mech, { type: 'TAP' }); let pre = 0, at = -1, turn = 0, jump = 0, last = B.mo.yaw, sides = new Set(), up = -9, low = 9, reach = 0;
          for (let i = 0; i < 130; i++) { run(1); const q = B.mo.cv; if (!isCoverActive(mech)) pre = Math.max(pre, q.app); else if (at < 0) { at = i; turn = Math.abs(B.mo.yaw - y1) * 57.3; } if (q.near || q.on) sides.add(q.side); low = Math.min(low, B.node.pelvis.getWorldPosition(new THREE.Vector3()).y - mech.pos.y); for (const k of ['L', 'R']) reach = Math.max(reach, B.pose.leg[k].reach); jump = Math.max(jump, Math.abs(Math.atan2(Math.sin(B.mo.yaw - last), Math.cos(B.mo.yaw - last))) * 57.3); last = B.mo.yaw; if (q.app > 0.9) up = Math.max(up, B.mo.p[FC.pz]); }
          return { low: +low.toFixed(2), reach: +reach.toFixed(3), pre: +pre.toFixed(2), at, turn: Math.round(turn), jump: +jump.toFixed(1), sides: sides.size, w: +B.mo.cv.w.toFixed(2), app: +B.mo.cv.app.toFixed(2) }; };
        force = null;
        out.slide = { near: dash(8, 0), mid: dash(12, 0), far: dash(20, 0), short: dash(28, 0), away: dash(6, Math.PI) };
        queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'AR' }); __step(2);
      }
      return out;
    });
    check('新フレーム: カバー中は、画面で映っている側の肩の後ろを壁に当てて横を向き、胸を少しカメラ側へ向ける', r.cov.auto && r.cov.left.side === 1 && r.cov.right.side === -1 && r.cov.left.w > 0.98 && r.cov.left.l < r.cov.left.r - 0.8 && r.cov.right.r < r.cov.right.l - 0.8 && [r.cov.left.l, r.cov.right.r].every((v) => v > 0 && v < 0.45) && [r.cov.left, r.cov.right].every((q) => q.chest < -0.05 && q.chest > -0.7), r.cov);
    check('新フレーム: カバー中は、頭が 1.95m より下になるまで低く沈む', r.cov.head > 1.3 && r.cov.head < 1.95, r.cov);
    check('新フレーム: ダッシュで遮蔽に届くときは、触れる前から横を向いて滑り込み、そのままカバーの姿勢になる。肩は途中で替わらない', [r.slide.near, r.slide.mid, r.slide.far].every((q) => q.low > 0.15 && q.reach < 0.83 && q.pre > 0.7 && q.at > 0 && q.turn > 50 && q.jump < 14 && q.sides === 1 && q.w > 0.95 && q.app < 0.05), r.slide);
    check('新フレーム: 遮蔽に届かない・遠ざかるダッシュでは滑り込まない', [r.slide.short, r.slide.away].every((q) => q.pre < 0.01 && q.at < 0), r.slide);
    check('新フレーム: カバー中の射撃は、近接武器でない腕だけを壁の上へ出し、撃ち終わると隠れる。カバーを出ると元の姿勢に戻る', r.cov.fire.R > 0.9 && r.cov.fire.L < 0.01 && r.cov.fire.muzzle > 0.05 && r.cov.fire.moved < 0.05 && r.cov.back < 0.02 && r.cov.exit[0] < 0.01 && r.cov.exit[1] < 0.01, r.cov);
    check('新フレームのカバー: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 74. カメラの発光（05g）と手首の照準カメラ ---
  if (want('74')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(async () => {
      const out = {}, V3 = THREE.Vector3;
      startMode('TEST', { seed: 51 }); enemyAttackEnabled = false; setRivalSummoned(true); __step(200);
      const B = playerRig.frame, rv = enemies.find((e) => e.kind === 'RIVAL'), halo = B.glow.sprites[0], cam = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
      // 正面から見たにじみ: 暗いほど濃く大きい。後ろからは弱い
      const look = (sign) => { const n = B.glow.eye.parent, p = n.getWorldPosition(new V3()), d = new V3(0, 0, -1).applyQuaternion(n.getWorldQuaternion(new THREE.Quaternion())); cam.position.copy(p).addScaledVector(d, 5 * sign); cam.lookAt(p); renderer.render(scene, cam); return [halo.material.opacity, new V3().setFromMatrixScale(halo.matrixWorld).x].map((v) => +v.toFixed(3)); };
      const h = hemiLight.intensity, d = dirLight.intensity; B.glow.shade = 0;
      out.bright = look(1); hemiLight.intensity = 0.2; dirLight.intensity = 0.1; out.dark = look(1); out.back = look(-1); hemiLight.intensity = h; dirLight.intensity = d;
      // 色は1か所で変わり、ほかの機体には移らない
      setFrameGlowColor(playerRig, 0x00ff00); out.color = [B.glow.glow.color.value.getHexString(), B.glow.sprites[1].material.color.getHexString(), rv.rig.frame.glow.glow.color.value.getHexString()]; setFrameGlowColor(playerRig, PLAYER_PALETTES.FRAME.glow);
      // 手首のカメラが的を向く
      mech.pos.set(rv.pos.x, rv.pos.y, rv.pos.z + 20); mech.vel.set(0, 0, 0); resetLockState(rv); let best = 9;
      for (let i = 0; i < 120; i++) { rv.mech.vel.set(0, 0, 0); __step(1); if (mech.lock.lockedTarget !== rv) continue; for (const s of ['r']) { const c = B.node['wristcam_' + s], a = FRAME_CAM_AXIS[s].clone().applyQuaternion(c.getWorldQuaternion(new THREE.Quaternion())); best = Math.min(best, a.angleTo(getEnemyCoreCenter(rv).sub(c.getWorldPosition(new V3())))); } }
      out.cam = +best.toFixed(3);
      for (let i = 0; i < 5; i++) damageEnemy(rv, 99999, getEnemyCoreCenter(rv)); const R = rv.rig.frame.glow; __step(100); out.off = R.eye.scale.x;
      openModelViewer(); setViewerModel('RIVAL_FRAME'); document.getElementById('viewerNightBtn').click(); __step(2); out.night = [modelViewer.night, getSceneDarkness(0) > 0.6]; document.getElementById('viewerNightBtn').click(); __step(1); out.day = getSceneDarkness(0);
      return out;
    });
    check('カメラの発光: 暗いほどにじみが濃く大きくなり、後ろからは弱い', r.dark[0] > r.bright[0] * 2 && r.dark[1] > r.bright[1] * 1.5 && r.back[0] < r.dark[0] * 0.5, r);
    check('カメラの発光: 色は setFrameGlowColor だけで変わり、ほかの機体には移らない。撃破で消える', r.color[0] === '00ff00' && r.color[1] === '00ff00' && r.color[2] !== '00ff00' && r.off < 0.01, r);
    check('手首の照準カメラが的を向く。ビューワーの「暗所」で暗くなる', r.cam < 0.08 && r.night.every(Boolean) && r.day === 0, r);
    check('カメラの発光: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 75. 相棒の通話（16j）: 状況ごとの言葉・優先度・方向・罫線の長さ ---
  if (want('75')) {
    const { page, errors, ctx } = await openPage(browser, { shield: true });
    const r = await page.evaluate(() => {
      const out = {}, log = [], org = showComms; renderer.render = () => {};
      showComms = (key, ...a) => { org(key, ...a); log.push([key, commsText.textContent, commsHud.classList.contains('idol')]); };
      const ev = () => log.map((x) => x[0].replace(/^call\.(idol_)?/, '').replace(/_\d$/, '')), at = (dx, dz) => mech.pos.clone().add(new THREE.Vector3(dx, 0, dz));
      const fresh = (mode = 'DUEL') => { startMode(mode, { seed: 9 }); enemyAttackEnabled = false; autoFire = false; };
      const quiet = () => { commsState.remaining = 0; resetIdolCalls(); idolCalls.seen = new Set(enemies); __step(1); log.length = 0; };
      // 開始: 司令部 → シオン → 索敵の報告
      fresh('TEST'); __step(600); out.start = ev(); out.spot = log.find((x) => /spot/.test(x[0]))[1];
      // 敵の撃破: シオン → ゲリラ兵
      quiet(); damageEnemy(enemies.find((e) => e.alive), 99999, null); __step(260); out.kill = ev();
      // 方向と距離（yaw 0 の正面は -Z）
      fresh(); __step(30); mech.yaw = 0; out.dirs = [[0, -9], [9, -9], [9, 0], [9, 9], [0, 9], [-9, 9], [-9, 0], [-9, -9]].map(([x, z]) => getDirectionKey(at(x, z)));
      quiet(); mech.yaw = 0; damagePlayer(10, at(30, 0), 0, new THREE.Vector3(-1, 0, 0)); __step(1); out.hit = log.slice();
      // シールド: 限界が近い → 切れた → アーマー → 背後 → 回復
      quiet(); mech.shield = 130; __step(1); quiet(); mech.shield = 100; __step(1); out.low = log.slice();
      mech.yaw = 0; damagePlayer(500, at(0, -30), 0, new THREE.Vector3(0, 0, 1)); __step(1); out.brk = ev();
      __step(200); log.length = 0; mech.yaw = 0; damagePlayer(20, at(0, -30), 0, new THREE.Vector3(0, 0, 1)); __step(1); mech.yaw = 0; damagePlayer(20, at(0, 30), 0, new THREE.Vector3(0, 0, -1)); __step(1); out.armor = log.slice();
      log.length = 0; __step(700); out.regen = ev();
      // ブースト
      quiet(); mech.boostGauge = 25; __step(1); consumeBoost(99); __step(1); out.boost = ev();
      // 武器
      quiet(); for (const [a, w] of [['LEFT', 'AR'], ['RIGHT', 'SG'], ['LEFT', 'GR'], ['RIGHT', 'ATR']]) { quiet(); execEquip(mech, { arm: a, weapon: w }); __step(1); out[w] = log.map((x) => x[1]).join(); }
      // 撃破されたら最後の言葉だけ
      quiet(); mech.shield = 0; mech.shieldDelay = 9; mech.yaw = 0; __step(1); quiet(); damagePlayer(9999, at(0, 30), 0, new THREE.Vector3(0, 0, -1)); __step(300); out.down = ev();
      // すべての言葉: 差し込んだあとも 22文字×2行に収まり、罫線が本文の幅と同じ
      const vars = { n: 12, dir: '左前方', dist: 300, pct: 100, mul: '3.0', arm: '右手', weapon: '', cat: '', range: 300 }; out.wide = []; out.rule = [];
      for (const k of Object.keys(BM_TEXTS.ja).filter((x) => x.startsWith('call.idol_'))) {
        for (const w of /equip/.test(k) ? Object.keys(WEAPONS) : ['AR']) {
          org(k, 9, { ...vars, weapon: WEAPONS[w].name, cat: tx('wcat.' + w.toLowerCase()) }, 'callname.idol');
          for (const l of commsText.textContent.split('\n')) if (jaTextWidth(l) > 22) out.wide.push(l);
          const g = document.createRange(); g.selectNodeContents(commsText); const tw = g.getBoundingClientRect().width, rw = parseFloat(getComputedStyle(commsName, '::after').width);
          if (Math.abs(tw - rw) > 1 && rw > commsName.offsetWidth + 1) out.rule.push([k, tw, rw]);
          out.range = [Math.min(out.range?.[0] ?? 999, rw), Math.max(out.range?.[1] ?? 0, rw)];
        }
      }
      out.missing = Object.entries(IDOL_CALLS).flatMap(([k, D]) => [...Array(D.n)].map((_, i) => `call.idol_${k}_${i + 1}`)).filter((k) => !BM_TEXTS.ja[k]);
      return out;
    });
    check('相棒の通話: 開始は司令部→シオン→索敵の報告、撃破はシオン→敵の声', r.start.join() === 'hq_start_test,start,spot' && !/\{/.test(r.spot) && r.kill.join() === 'kill,guerrilla_kill', [r.start, r.spot, r.kill]);
    check('相棒の通話: 被弾の方向と距離', r.dirs.join() === 'front,front_right,right,back_right,back,back_left,left,front_left' && r.hit.length === 1 && /右/.test(r.hit[0][1]) && /30m/.test(r.hit[0][1]) && r.hit[0][2], [r.dirs, r.hit]);
    check('相棒の通話: シールドの限界・消失・回復、アーマー（倍率）、背後は割り込む', r.low.length === 1 && /shield_low/.test(r.low[0][0]) && r.brk.join() === 'shield_low,shield_out' && r.armor.length === 2 && /1\.0/.test(r.armor[0][1]) && /back/.test(r.armor[1][0]) && /3\.0倍/.test(r.armor[1][1]) && r.regen.join() === 'regen', [r.low, r.brk, r.armor, r.regen]);
    check('相棒の通話: ブースト、武器の名前・分類・最大射程、撃破されたら最後の言葉だけ', r.boost.join() === 'boost_low,boost_out' && /M-42.*\n.*アサルトライフル.*150m/.test(r.AR) && /SG-12.*\n.*40m/.test(r.SG) && /GM-08.*\n.*300m/.test(r.GR) && /ATR-99.*\n.*210m/.test(r.ATR) && r.down.join() === 'down', [r.boost, r.AR, r.SG, r.GR, r.ATR, r.down]);
    check('通話: 全部の言葉が2行に収まり、罫線が本文の幅に合わせて伸びる', !r.wide.length && !r.rule.length && !r.missing.length && r.range[1] > r.range[0] * 2, [r.wide, r.rule, r.missing, r.range]);
    check('相棒の通話: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 76. シールドが割れたときのパルス: 縮む→放つ、本人以外の全ユニットにダメージと約4mの吹き飛び ---
  if (want('76')) {
    const { page, errors, ctx } = await openPage(browser, { shield: true });
    const r = await page.evaluate(() => {
      const out = {}, P = new THREE.Vector3(0, 0, 1), Z = 60;
      const fresh = (mode = 'DUEL') => { startMode(mode, { seed: 9 }); window.__step(5); enemyAttackEnabled = false; autoFire = false; mech.dropLocked = false; const y = getGroundHeightAt(60, Z); mech.pos.set(60, y, Z); mech.vel.set(0, 0, 0); return y; };
      const brk = () => damagePlayer(9999, null, 0, P);
      const place = (e, x) => { e.pos.set(x, getGroundHeightAt(x, Z), Z); e.vel.set(0, 0, 0); if (e.mech) { e.mech.dropLocked = false; e.netControlled = true; } };
      const rivalRun = (gap, prep) => { fresh(); const e = enemies.find((u) => u.mech); place(e, 60 + gap); window.__step(20); place(e, 60 + gap); if (prep) prep(e); const x0 = e.pos.x, s0 = e.mech.shield, h0 = e.hp, my = [mech.pos.x, mech.hp]; brk(); window.__step(6); const early = s0 - e.mech.shield + h0 - e.hp; let x1 = e.pos.x; for (let i = 0; i < 90; i++) { window.__step(1); x1 = Math.min(x1, e.pos.x); } return { early, dmg: s0 - e.mech.shield + h0 - e.hp, armor: h0 - e.hp, move: +(e.pos.x - Math.min(x0, x1)).toFixed(2), self: [Math.abs(mech.pos.x - my[0]) < 0.05, mech.hp === my[1]] }; };
      out.rival = rivalRun(2.6); out.far = rivalRun(6.4); out.edge = rivalRun(5.7);
      out.charge = rivalRun(3.6, (e) => { e.vel.x = -20; });
      out.bare = rivalRun(2.6, (e) => { e.mech.shield = 0; e.mech.shieldDelay = 99; });
      // 連鎖: 相手のシールドも割れると、相手のパルスが返ってくる（1回ずつで止まる）
      { fresh(); const e = enemies.find((u) => u.mech); place(e, 62.6); window.__step(2); place(e, 62.6); e.mech.shield = 50; let n = 0; const o = releaseShieldPulse; releaseShieldPulse = (m) => { n++; o(m); }; const h = mech.hp; brk(); window.__step(60); releaseShieldPulse = o; out.chain = [n, h - mech.hp]; }
      // 地上の敵メカ・ドローン
      const run = (k, on) => {
        fresh('TEST'); const e = enemies.find((u) => (k === 'DRONE' ? u.kind === 'DRONE' : u.kind !== 'DRONE' && !u.mech)); if (!e) return null;
        for (const u of enemies) if (u !== e && !u.mech) u.pos.set(-60, u.pos.y, -60);
        e.homeX = 62.6; e.homeZ = Z; e.patrolR = 0; place(e, 62.6);
        if (k === 'DRONE') { mech.pos.y += 8; e.pos.y = mech.pos.y; }
        const h0 = e.hp, path = []; if (on) mech.shieldPulse = 0.001; for (let i = 0; i < 90; i++) { window.__step(1); path.push([e.pos.x, e.pos.z]); }
        return { dmg: h0 - e.hp, path };
      };
      for (const k of ['GROUND', 'DRONE']) { const a = run(k, true), b = run(k, false); out[k] = a && b && { dmg: a.dmg, peak: +Math.max(...a.path.map((p, i) => Math.hypot(p[0] - b.path[i][0], p[1] - b.path[i][1]))).toFixed(2) }; }
      // 見た目: 縮む → 範囲の半径まで広がる → 消える
      { fresh(); window.__step(5); const fx = mech.shieldFx, a = []; brk(); for (let i = 0; i < 45; i++) { window.__step(1); a.push(fx.ball.visible ? fx.ball.scale.x / 2 : 0); } out.fx = { first: a[0], min: Math.min(...a.slice(0, 8)), max: Math.max(...a), end: a[44], R: getShieldPulseRadius() }; }
      return out;
    }).catch((e) => ({ err: String(e) }));
    const near4 = (x) => x > 3.2 && x < 4.8;
    check('パルス: 縮んだあとに放ち、本人以外にダメージ。触れない距離には届かない', !r.err && r.rival.early === 0 && r.rival.dmg === 100 && r.rival.armor === 0 && r.bare.armor === 100 && r.edge.dmg === 100 && r.far.dmg === 0 && r.rival.self.every(Boolean), r);
    check('パルス: 止まっている機体・突っ込んでくる機体とも約4m飛ぶ', !r.err && near4(r.rival.move) && near4(r.charge.move), r);
    check('パルス: 地上の敵メカ・ドローンにも効く', !r.err && r.GROUND && r.DRONE && r.GROUND.dmg === 100 && r.DRONE.dmg === 100 && near4(r.GROUND.peak) && near4(r.DRONE.peak), r);
    check('パルス: 相手のシールドも割れたら相手のパルスが返り、1回ずつで止まる', !r.err && r.chain.join() === '2,100', r);
    check('パルス: 急に縮み、判定の半径まで広がって消える', !r.err && r.fx.first > 1.2 && r.fx.min < 0.6 && r.fx.max >= r.fx.R && r.fx.max < r.fx.R * 1.15 && r.fx.end === 0, r);
    check('パルス: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 77. 機体の動きの音と環境音（10b・16k）: 鳴る順番、音量（割れない・無音でない）、止まる場面 ---
  if (want('77')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TOKYO_CITY' });
    const r = await page.evaluate(async () => {
      const out = {}, sr = 44100, sec = 9, oc = new OfflineAudioContext(2, sr * sec, sr);
      renderer.render = () => {}; MechAudio.getContext = () => oc; mechSound.log = [];
      startMode('DUEL', { seed: 5 }); enemyAttackEnabled = false; autoFire = false;
      mech.equippedArms.LEFT = mech.equippedArms.RIGHT = 'AR';   // 近くの敵へのタップが斬撃にならないように
      const Q = (c) => queueMechCommand(mech, c), plan = [[4, () => Q({ type: 'TAP' })], [5.5, () => Q({ type: 'FLICK', dx: 0, dy: -80 })], [7.2, () => { startMenu(); }]];
      const startMenu = () => { gameModeState.screen = 'MENU'; };
      for (let i = 1; i < sec * 30; i++) oc.suspend(i / 30).then(() => { while (plan.length && i / 30 >= plan[0][0]) plan.shift()[1](); __step(2); oc.resume(); });
      __step(2);
      const d = (await oc.startRendering()).getChannelData(0);
      const rms = (a, b) => { let q = 0; for (let i = a * sr | 0; i < b * sr; i++) q += d[i] * d[i]; return 10 * Math.log10(q / ((b - a) * sr) + 1e-12); };
      out.ev = mechSound.log.filter((e) => e[1] === 'self').map((e) => e[0]);
      out.peak = d.reduce((m, x) => Math.max(m, Math.abs(x)), 0); out.quiet = Math.min(...[...Array(12)].map((_, i) => rms(2.7 + i * 0.1, 2.8 + i * 0.1))); out.boost = rms(4, 4.25); out.menu = rms(8.4, 8.9);
      // 安定射撃: 油圧 → 足2回 → アンカー → 抜ける
      gameModeState.screen = 'PLAYING'; mechSound.log = []; MechAudio.getContext = () => null;
      mech.vel.set(0, 0, 0); mech.pos.y = getSupportHeightAt ? mech.pos.y : 0; __step(120); mechSound.log.length = 0;
      exitCoverState(mech); enterStableBurstMode(mech); __step(60); exitStableBurstMode(mech); __step(20);
      out.anchor = mechSound.log.filter((e) => e[1] === 'self' && e[0] !== 'step').map((e) => e[0]);
      // シールドの再充填: 始まり → たまる音 → 満ちた。被弾で途切れたら「満ちた」は鳴らない。再出撃などで一度に満ちたときも鳴らない
      const chg = () => mechSound.log.filter((e) => e[1] === 'self' && /^shield(Start|Full)/.test(e[0])).map((e) => e[0]).join(), st = () => mechSound.states.get(mech).charge > 0;
      const fill = (v, n) => { mech.shield = v; mech.shieldDelay = 0; __step(n); };
      mech.shieldMax = mech.shieldMax || 100; mechSound.log.length = 0; fill(0, 30); out.chg = [st()]; __step(90); out.chg.push(chg(), st());
      mechSound.log.length = 0; fill(0, 20); mech.shield = 1; mech.shieldDelay = 9; __step(30); out.chg.push(chg(), st());
      mechSound.log.length = 0; mech.shield = mech.shieldMax; __step(5); out.chg.push(chg());
      // すべての音が作れて、名前の抜けがない
      const oc2 = new OfflineAudioContext(2, sr, sr), E = buildSoundEngine(oc2, oc2.destination);
      out.missing = Object.values(ENV_SOUND).flatMap((e) => e.events.map((x) => x[0]).concat(SOUND_SPACES[e.space] ? [] : [e.space])).filter((n) => !SOUND_RECIPES[n]);
      out.none = Object.keys(BATTLE_AREAS).filter((k) => !ENV_SOUND[k]); out.weather = Object.keys(CITY_WEATHERS).filter((k) => !ENV_WEATHER_WIND[k]);
      out.bad = Object.keys(SOUND_RECIPES).filter((n) => { try { E.play(n, { dist: 20, pan: 0.5 }); return false; } catch (e) { return true; } });
      return out;
    });
    // 録音素材（10c）: 全部の音が入っている・割れない・強いほど大きい・噴射の音が続く・同じ録音が続かない
    const sfx = fs.readFileSync(path.join(ROOT, 'assets/sfx/sfx.mp3')).toString('base64');
    const q = await page.evaluate(async (b64) => {
      const out = {}, sr = 44100, buf = await new OfflineAudioContext(1, sr, sr).decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer);
      const d = buf.getChannelData(0), top = (x, a, b) => { let m = 0; for (let i = a * buf.sampleRate | 0; i < b * buf.sampleRate && i < x.length; i++) m = Math.max(m, Math.abs(x[i])); return m; };
      out.silent = Object.entries(SOUND_CLIPS).filter(([, v]) => v.some(([a, l]) => top(d, a, a + l) < 0.03 || top(d, a, a + 0.12) < 0.02 && l < 0.9 || a + l > buf.duration)).map((x) => x[0]);
      out.flat = Object.entries(SOUND_CLIPS).filter(([, v]) => v.some(([a, l]) => { const m = top(d, a, a + l); let n = 0; for (let i = a * buf.sampleRate | 0; i < (a + l) * buf.sampleRate; i++) if (Math.abs(d[i]) > 0.94 * m) n++; return n / (l * buf.sampleRate) > 5e-4; })).map((x) => x[0]);   // 山がつぶれて平らになっている（ひび割れて聞こえる）音
      out.names = Object.keys(SOUND_RECIPES).filter((n) => !SOUND_CLIPS[getSampleName(n, 1)]);
      const run = async (sec, fn) => { const oc = new OfflineAudioContext(2, sr * sec, sr), E = buildSoundEngine(oc, oc.destination); E.setSamples(buf); fn(E, oc); const x = (await oc.startRendering()).getChannelData(0); let e = 0; for (const v of x) e += v * v; return [top(x, 0, sec) , Math.sqrt(e / x.length)]; };
      out.lv = {}; for (const n in SOUND_CLIPS) out.lv[n] = +(await run(1.2, (E) => E.play(n === 'landS' ? 'land' : n, { k: n === 'landS' ? 0.4 : 1 })))[0].toFixed(2);
      const at = async (n, dist) => (await run(1.5, (E) => E.play(n, { dist })))[1]; out.carry = [await at('carBlast', 60) / await at('carBlast', 0), await at('step', 60) / await at('step', 0)];
      out.busy = (await run(1, (E) => { for (let i = 0; i < 60; i++) E.play('shotAR', { k: 0.5 }); out.kept = E.play('carBlast', { dist: 40 }); out.drop = E.play('shotAR', {}); }))[0];
      out.soft = (await run(1, (E) => E.play('thrust', { k: 0.4 })))[1]; out.hard = (await run(1, (E) => E.play('thrust', { k: 1.1 })))[1]; out.far = (await run(1, (E) => E.play('thrust', { k: 1.1, dist: 90, pan: 0.5 })))[1];
      out.jet = (await run(4, (E) => E.loops.jet.set(1)))[1]; out.all = (await run(2, (E) => { for (const n of ['explosion', 'shotATR', 'shotSG', 'anchor', 'land', 'hurt', 'thrust']) E.play(n, { k: 1 }); }))[0];
      return out;
    }, sfx).catch((e) => ({ err: String(e) }));
    // やまびこ: 屋外だけ、遅れて何度か返り、だんだん小さくなる。連射しても膨らまない
    const y = await page.evaluate(async (b64) => {
      const out = {}, sr = 44100, buf = await new OfflineAudioContext(1, sr, sr).decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer);
      const run = async (space, sec, fn) => { const oc = new OfflineAudioContext(2, sr * sec, sr), E = buildSoundEngine(oc, oc.destination); E.setSamples(buf); E.setSpace(space); fn(E); const r = await oc.startRendering(), l = r.getChannelData(0), q = r.getChannelData(1); return { db: (a, d = 0.1) => { let e = 0; for (let i = a * sr | 0; i < (a + d) * sr; i++) e += (l[i] ** 2 + q[i] ** 2) / 2; return +(10 * Math.log10(e / (d * sr) + 1e-12)).toFixed(1); }, peak: l.reduce((m, v) => Math.max(m, Math.abs(v)), 0) }; };
      for (const sp of ['CITY', 'HALL']) for (const n of ['explosion', 'shotATR', 'pile', 'shotAR']) { const x = await run(sp, 4, (E) => E.play(n, { k: 1 })); out[`${sp} ${n}`] = [0, 0.46, 0.93, 1.52, 2.25, 3.6].map((t) => x.db(t)); }
      const burst = await run('CITY', 5, (E) => { for (let i = 0; i < 40; i++) E.play('shotAR', { k: 1, delay: i * 0.1 }); for (let i = 0; i < 6; i++) E.play('explosion', { k: 1, delay: i * 0.6 }); }); out.burst = [burst.peak, burst.db(0.5, 1), burst.db(3, 1)];
      return out;
    }, sfx).catch((e) => ({ err: String(e) }));
    const er = (n, i) => y[`CITY ${n}`][i] - y[`HALL ${n}`][i];
    check('やまびこ: 屋外だけ返ってきて、だんだん小さくなって消える。連射しても割れず、膨らまない', !y.err && er('pile', 1) > 3 && er('pile', 2) > 10 && er('shotATR', 2) > 3 && y['CITY shotATR'][1] > y['CITY shotATR'][2] && y['CITY shotATR'][2] > y['CITY shotATR'][4] && y['CITY explosion'][5] < -50 && y.burst[0] < 1 && y.burst[2] < y.burst[1] + 3, y);
    check('爆発の音: 60m 先でもはっきり届き、撃ち合いで音が多くても落とさない', !q.err && q.carry[0] > 0.25 && q.carry[0] > q.carry[1] * 2 && q.kept !== false && q.drop === false, [q.carry, q.kept, q.drop, q.err]);
    check('録音素材の音: 全部入っていて割れない。強さ・距離で大きさが変わり、噴射は続けて鳴る', !q.err && !q.silent.length && !['shotAR', 'shotSG', 'shotGR', 'shotATR', 'explosion', 'thrust', 'jump', 'land', 'anchor', 'crash', 'pile', 'bladeHit', 'pileHit', 'hurt', 'hitArmor', 'catapult'].some((n) => q.flat.includes(n)) && q.names.length === 0 && ['hitArmor', 'hitShield', 'lock', 'warn', 'ui'].every((n) => q.lv[n] > 0.02) && q.lv.ui < q.lv.lock && q.lv.lock < q.lv.shotAR && q.hard > q.soft * 1.5 && q.far < q.hard * 0.5 && q.jet > 0.03 && q.all < 1 && q.lv.shotATR > q.lv.step * 1.5, q);
    check('機体の音: 射出 → 着地 → ブースト → ジャンプの順に鳴る', r.ev[0] === 'catapult' && r.ev.indexOf('land') > 0 && r.ev.indexOf('thrust') > r.ev.indexOf('land') && r.ev.indexOf('jump') > r.ev.indexOf('thrust'), r);
    check('機体の音: 構え → 踏みしめ2回 → アンカー → 抜ける', r.anchor.join() === 'deploy,stomp,stomp,anchor,unanchor', r.anchor);
    check('シールドの再充填の音: 始まり → 満ちた。途中で被弾したら途切れ、一度に満ちたときは鳴らない', JSON.stringify(r.chg) === JSON.stringify([true, 'shieldStart,shieldFull', false, 'shieldStart', false, '']), r.chg);
    check('音量: 割れない・環境音より機体の音が大きい・メニューでは無音', r.peak < 0.99 && r.quiet > -45 && r.boost > r.quiet + 6 && r.menu < -60, r);
    check('音の定義: 名前・エリア・天候の抜けがない', !r.missing.length && !r.none.length && !r.weather.length && !r.bad.length, r);
    check('機体の音: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 161. 近接攻撃の間合い: どの距離から踏み込んでも、刃が相手に届く近さで当たり、少し前へ滑る ---
  if (want('161')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 41 }); __step(5); enemyAttackEnabled = false; autoFire = false;
      const e = enemies.find((x) => x.mech), rm = e.mech; e.netControlled = true;
      const go = (d, wp, opt = {}) => {
        const A = opt.rival ? rm : mech, D = opt.rival ? mech : rm;
        const put = () => { A.pos.set(60, 0, 70); D.pos.set(60, 0, 70 - d); A.yaw = 0; D.yaw = Math.PI; A.vel.set(0, 0, 0); D.vel.set(0, 0, 0); };
        for (const m of [mech, rm]) { m.melee = null; m.blow = null; m.blowEndTick = undefined; m.commands.length = 0; m.state = 'IDLE'; m.dropLocked = m.catapultSkid = false; m.boostGauge = 100; m.overheated = false; m.isGrounded = true; exitCoverState(m); }
        A.equippedArms.LEFT = wp; put(); A.lock.lockedTarget = opt.rival ? playerAsTarget : e; __step(100); put(); A.lock.left = createArmLockState(); mech.hp = mech.maxHp = e.hp = e.maxHp = 99999; __step(1); put();
        const hp = () => (opt.rival ? mech.hp : e.hp), h = hp(); queueMechCommand(A, { type: 'TAP' });
        let i = 0; for (; i < 60 && hp() >= h; i++) { if (opt.back) D.vel.z = -opt.back; __step(1); }
        const gap = A.pos.z - D.pos.z, z = A.pos.z; let near = 99; __step(4);
        for (let k = 0; k < 40; k++) { if (opt.stay) { D.blow = null; D.pos.set(60, 0, z - gap); D.vel.set(0, 0, 0); } __step(1); near = Math.min(near, A.pos.z - D.pos.z); }
        return [i, +gap.toFixed(2), +(z - A.pos.z).toFixed(2), +near.toFixed(2)];
      };
      out.bl = [3, 5, 8, 14, 20, 24].map((d) => go(d, 'BL')); out.pb = [3, 5, 7].map((d) => go(d, 'PB')); out.rival = go(12, 'BL', { rival: true });
      out.meet = [14, 18, 22].map((d) => go(d, 'BL', { back: -26 }));      // 向かってダッシュしてくる相手: すり抜けない
      out.back = go(10, 'BL', { back: 6 });                 // 後ろへ下がっていく相手: 届いたら、詰めてから当てる
      out.stay = go(10, 'BL', { stay: true });              // 吹き飛ばない相手: めり込まない
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const all = r.err ? [] : [...r.bl, ...r.pb, r.rival];
    check('近接攻撃: どの距離から踏み込んでも、当たる瞬間の間合いは 2.2〜2.9m（刃が相手に届いて見える）。当たる時刻は距離で変わらない', !r.err && all.every((q) => q[1] >= 2.2 && q[1] <= 2.9) && new Set(r.bl.map((q) => q[0])).size === 1 && r.back[1] < 3.2 && r.meet.every((q) => q[0] < 30), r);
    check('近接攻撃: 当てたあと、慣性で前へ 2〜6.5m 滑る。相手が残っていれば、めり込む手前で止まる', !r.err && all.every((q) => q[2] > 2 && q[2] < 6.5) && r.stay[3] > 1.6 && r.stay[2] < 1.5, r);
    check('近接攻撃の間合い: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 190. ファイルの読み込み失敗の記録（00-error-log.js）: 場所が残る。画像は読み直し、飾りなら画面に出さない ---
  if (want('190')) {
    const { page, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    let hits = 0;
    await page.route(/bm-test\.invalid/, (q) => (/ok\.svg/.test(q.request().url()) && ++hits > 1 ? q.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="7" height="5"/>' }) : q.abort()));
    const r = await page.evaluate(async () => {
      const out = {}, log = () => document.getElementById('forceErrPre').textContent, open = () => document.getElementById('forceErrPanel').classList.contains('open'), count = () => document.getElementById('forceErrTrigger').textContent;
      const add = (tag, src, on) => { const el = document.createElement(tag); if (on) el.onerror = on; el.src = src; document.body.append(el); return el; }, wait = (f) => new Promise((ok) => { const t0 = Date.now(), t = setInterval(() => { if (f() || Date.now() - t0 > 6000) { clearInterval(t); ok(); } }, 30); });
      const c0 = count(), img = add('img', 'https://bm-test.invalid/ok.svg?v=1'); await wait(() => img.naturalWidth === 7); out.img = [img.naturalWidth, img.src];
      let called = 0; add('script', 'https://bm-test.invalid/cdn.js', () => called++); await wait(() => called); out.cdn = called; out.quiet = [open(), count() === c0, log().includes('load retry] img https://bm-test.invalid/ok.svg (1/3)'), log().includes('load failed] script https://bm-test.invalid/cdn.js')];
      add('script', 'https://bm-test.invalid/need.js'); await wait(open); out.need = [open(), count() !== c0, log().includes('load failed] script https://bm-test.invalid/need.js'), log().includes('[object Event]')];
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    check('読み込み失敗の記録: 画像は読み直して出る。画像と、代わりのある読み込みは画面に出さず、場所だけ記録する', !r.err && r.img[0] === 7 && /retry=1$/.test(r.img[1]) && r.cdn === 1 && JSON.stringify(r.quiet) === '[false,true,true,true]', r);
    check('読み込み失敗の記録: 無いと動かないファイルは画面に出し、場所が残る（[object Event] にならない）', !r.err && JSON.stringify(r.need) === '[true,true,true,false]', r);
    await ctx.close();
  }

  // --- 85. 近接攻撃（11h-melee.js）: タップした向きに固定、視点は追う、刃が届く前のブースト移動で避けられる ---
  if (want('85')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};      // 値だけを見るので描かない（描くと10分近くかかる）
      startMode('DUEL', { seed: 41 }); __step(5); enemyAttackEnabled = false; autoFire = false;
      const e = enemies.find((x) => x.mech), rm = e.mech; e.netControlled = true;      // AI は動かさない
      const run = (dist, flickAt, opt = {}) => {
        const A = opt.rival ? rm : mech, D = opt.rival ? mech : rm;
        for (const m of [mech, rm]) { m.melee = null; m.commands.length = 0; m.state = 'IDLE'; m.vel.set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.boostGauge = 100; m.overheated = false; m.isGrounded = true; m.equippedArms.LEFT = opt.pile ? 'PB' : 'BL'; exitCoverState(m); }
        const put = () => { A.pos.set(60, 0, 70); D.pos.set(60, 0, 70 - dist); A.yaw = 0; D.yaw = Math.PI; A.vel.set(0, 0, 0); D.vel.set(0, 0, 0); };
        put(); A.lock.lockedTarget = opt.rival ? playerAsTarget : e; __step(100); put();
        A.lock.left = createArmLockState(); mech.hp = mech.maxHp = 99999; e.hp = e.maxHp = 99999; __step(1); put();
        const hp = () => (opt.rival ? mech.hp : e.hp), h0 = hp(), res = { hit: -1, body: 0, view: 0 };
        queueMechCommand(A, { type: 'TAP' });
        for (let i = 0; i < 60; i++) {
          if (flickAt >= 0 && i === Math.round(flickAt * 60)) queueMechCommand(D, { type: 'FLICK', dx: 90, dy: 0 });
          if (opt.mash && i > 2 && i < 25 && i % 5 === 0) queueMechCommand(A, { type: 'TAP' });
          if (opt.cancel && i === 12) queueMechCommand(A, { type: 'FLICK', dx: 90, dy: 0 });
          __step(1);
          if (res.hit < 0 && hp() < h0) res.hit = i;
          if (A.melee && !A.melee.off && A.melee.t < 0.6) { res.body = Math.max(res.body, Math.abs(getMechBodyYaw(A))); res.view = Math.max(res.view, Math.abs(wrapAngle(A.yaw))); }
        }
        res.dmg = Math.round(h0 - hp()); res.gap = +(A.pos.z - D.pos.z).toFixed(1);
        return res;
      };
      out.still = [3, 6, 9.5, 17, 24.5].map((d) => run(d, -1)); out.dodge = [0.08, 0.16, 0.24].map((t) => run(8, t)); out.far = [run(24, 0.2), run(27, -1)]; out.late = run(8, 0.37);
      out.mash = run(8, -1, { mash: true }); out.cancel = run(8, -1, { cancel: true });
      mech.equippedArms.LEFT = 'PB'; out.pile = [run(7, -1, { pile: true }), run(7, 0.14, { pile: true })];
      // 踏み込みはブーストゲージを使わない（自機・ライバル機・両腕が近接武器の連続技）
      out.gauge = [[mech, e, rm], [rm, playerAsTarget, mech]].map(([A, t, D]) => {
        for (const m of [mech, rm]) { m.melee = null; m.commands.length = 0; m.state = 'IDLE'; m.vel.set(0, 0, 0); m.isGrounded = true; exitCoverState(m); }
        const right = A.equippedArms.RIGHT; A.equippedArms.LEFT = A.equippedArms.RIGHT = 'BL'; A.pos.set(60, 0, 70); D.pos.set(60, 0, 62); A.yaw = 0; A.lock.lockedTarget = t; __step(60);
        A.lock.left = createArmLockState(); A.lock.right = createArmLockState(); A.pos.set(60, 0, 70); D.pos.set(60, 0, 62); A.vel.set(0, 0, 0); A.boostGauge = 5; A.overheated = false;
        beginArmMelee(A, 'LEFT', t); const on = Boolean(A.melee), g = [A.boostGauge]; __step(6); g.push(A.boostGauge); beginArmMelee(A, 'RIGHT', t, true); g.push(A.boostGauge);
        const res = [on, g.every((v) => v >= 5 && v < 6), A.overheated]; A.melee = null; A.equippedArms.RIGHT = right; A.boostGauge = 100; return res.join();
      });
      out.rivalHit = run(8, -1, { rival: true }); out.rivalMiss = run(8, 0.18, { rival: true });
      // 対人VS の参加側の相手機: 動きだけ出て、ダメージは入らない
      { rm.melee = null; const h = mech.hp; mirrorMeleeAttack(rm, 'LEFT'); __step(20); out.mirror = [Boolean(rm.melee)]; __step(60); out.mirror.push(rm.melee === null, mech.hp === h); }
      // ライバル機の AI: 見てから横へ避ける。片側が壁なら空いている側へ。気づかなければ当たる。敵の攻撃 OFF では動かない
      const P = MECH_PARAMS, keep = [P.RIVAL_DODGE_CHANCE, P.RIVAL_REACT_MIN, P.RIVAL_REACT_MAX]; mech.equippedArms.LEFT = 'BL';
      const ai = (chance, react, o = {}) => {
        P.RIVAL_DODGE_CHANCE = chance; P.RIVAL_REACT_MIN = P.RIVAL_REACT_MAX = react;
        run(8, -1); __step(60); rm.lock.lockedTarget = null; mech.melee = null; e.netControlled = false; enemyAttackEnabled = !o.off; e.dodge = null; e.decideTimer = 9;
        for (const m of [mech, rm]) { m.state = 'IDLE'; m.vel.set(0, 0, 0); m.boostGauge = 100; m.overheated = false; }
        mech.pos.set(60, 0, 70); rm.pos.set(60, 0, 62); mech.yaw = 0; rm.yaw = Math.PI; mech.lock.lockedTarget = e; mech.lock.left = createArmLockState(); rm.lock.left.reloadTimer = rm.lock.right.reloadTimer = 99; e.hp = e.maxHp;
        const wall = o.wall && { x: 60 + o.wall * 6, z: 62, w: 2, h: 12, d: 10, baseY: 0, topY: 12, halfW: 1, halfD: 5, isWaistHigh: false }; if (wall) obstacles.push(wall);
        const rnd = simRandom; if (o.wall) simRandom = () => 0.5;      // 後退を選ばせない
        queueMechCommand(mech, { type: 'TAP' }); let at = -1; for (let i = 0; i < 40; i++) { __step(1); if (at < 0 && rm.vel.length() > 5) at = i; }
        simRandom = rnd; if (wall) obstacles.pop();
        const q = { hit: e.hp < e.maxHp, at, x: +(rm.pos.x - 60).toFixed(1) }; e.netControlled = true; enemyAttackEnabled = false; return q;
      };
      out.ai = { dodge: ai(1, 0.2), late: ai(1, 0.39), blind: ai(0, 0.2), off: ai(1, 0.2, { off: true }), right: ai(1, 0.2, { wall: 1 }), left: ai(1, 0.2, { wall: -1 }) };
      [P.RIVAL_DODGE_CHANCE, P.RIVAL_REACT_MIN, P.RIVAL_REACT_MAX] = keep;
      const k = MECH_PARAMS.MELEE_WINDUP; MECH_PARAMS.MELEE_WINDUP = 0.8; out.slow = run(8, -1); MECH_PARAMS.MELEE_WINDUP = k;
      return out;
    });
    check('近接攻撃: 踏み込みはブーストゲージを使わない（連続技・ライバル機も）', !r.err && r.gauge && r.gauge.every((q) => q === 'true,true,false'), r.gauge || r);
    check('近接: 動かない相手には刃が届いたときに当たる（タップの瞬間ではない）', r.still.every((q) => q.dmg > 0 && q.hit >= 22 && q.hit <= 30 && q.gap > 0.5), r.still);
    check('近接: タップのあとの横移動で避けられる。遅れると当たる', r.dodge.every((q) => q.dmg === 0) && r.late.dmg > 0, { d: r.dodge, l: r.late });
    check('近接: 25m 近くからでも届き、横移動で避けられ、25m より遠いと斬らない。空振りで滑りすぎない', r.far.every((q) => q.dmg === 0) && r.far[0].gap > -35, r.far);
    check('近接: 体の向きはタップの瞬間に固定、視点は相手を追う', r.dodge.every((q) => q.body < 0.01 && q.view > 0.2), r.dodge)      // 視点の回る速さは MELEE_CAM_TURN で抑えている（129）;
    check('近接: 連打しても攻撃は続き1回だけ当たる。フリックでやめられる', r.mash.dmg === r.still[1].dmg && r.mash.hit > 0 && r.cancel.dmg === 0, { m: r.mash, c: r.cancel });
    check('近接: パイルバンカーも同じ（0.31秒後に当たる・横移動で避けられる）', r.pile[0].dmg > 0 && r.pile[0].hit >= 17 && r.pile[0].hit <= 23 && r.pile[1].dmg === 0, r.pile);
    check('近接: 相手の攻撃も同じ（当たる・避けられる）', r.rivalHit.dmg > 0 && r.rivalMiss.dmg === 0 && r.rivalMiss.body < 0.01, { h: r.rivalHit, m: r.rivalMiss });
    check('近接: 対人VS の参加側では、相手機の動きだけ出てダメージは入らない', r.mirror.every(Boolean), r.mirror);
    check('近接: ライバル機は見てから避ける（反応 0.2秒で避け、遅すぎる・気づかないと当たる。敵の攻撃 OFF では動かない）', !r.ai.dodge.hit && r.ai.dodge.at >= 11 && r.ai.dodge.at <= 16 && r.ai.late.hit && r.ai.blind.hit && r.ai.off.hit, r.ai);
    check('近接: ライバル機は壁の無い側へ避ける', r.ai.right.x < -3 && !r.ai.right.hit && r.ai.left.x > 3 && !r.ai.left.hit, r.ai);
    check('近接: MELEE_WINDUP を延ばすと、当たるのも遅くなる', r.slow.dmg > 0 && r.slow.hit >= 46, r.slow);
    check('近接: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 79. プラズマブレード VB-01（05j）: ふだんは畳む・一回転して10時で展開しきり右上へ振り上げる・戻りながら畳む・試合の値は変わらない ---
  if (want('79')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = { t: [] }, D = 57.29578, v = new THREE.Vector3();
      startMode('TEST', { seed: 41 }); enemyAttackEnabled = false; autoFire = false; __step(200);
      const e = enemies[0]; for (const x of enemies.slice(1)) x.pos.y = 900;
      mech.pos.set(30, mech.pos.y, 60); mech.vel.set(0, 0, 0); mech.yaw = mech.targetYaw = 0; __step(60);
      const put = () => { e.pos.set(mech.pos.x, e.pos.y, mech.pos.z - 7); e.hp = e.maxHp = 99999; mech.lock.lockedTarget = e; };
      put(); __step(20); put(); __step(2); put(); e.vel.set(0, 0, 0); const ex = e.pos.clone();
      const B = playerRig.frame, G = B.guns.l.BL, at = (z) => G.blade.blade.localToWorld(v.set(0, -0.25, z)).clone().sub(mech.pos);
      out.idle = { shown: G.mesh.visible, light: G.blade.light.visible, fold: Math.round(G.blade.blade.rotation.y * D), ghost: playerRig.leftBladeMesh.layers.mask, gun: B.node.w_lowerarm_l.scale.x < 0.01 };
      const hp = e.hp; queueMechCommand(mech, { type: 'TAP' }); let turn = 0, prev = null, ring = false, first = 0;
      for (let i = 0; i < 100; i++) {
        e.pos.copy(ex); e.vel.set(0, 0, 0); __step(1); first = hp - e.hp; if (i === 4) out.early = first; const s = B.mo.slash; ring = ring || slashArcMesh.visible;
        const q = B.root.getWorldQuaternion(new THREE.Quaternion()), f = v.set(0, 0, -1).applyQuaternion(q), a = Math.atan2(f.x, -f.z) * D; if (prev !== null) turn += ((a - prev + 540) % 360) - 180; prev = a;
        const tip = at(-2.86), root = at(-0.7), fold = G.blade.blade.rotation.y * D;
        out.t.push([s ? +s.t.toFixed(3) : 9, Math.round(turn), Math.round(fold), +tip.x.toFixed(2), +tip.y.toFixed(2), +G.blade.light.material.opacity.toFixed(2), +root.x.toFixed(2), +root.y.toFixed(2), bladeTrails.some((x) => x.mesh.visible)]);
      }
      out.dmg = Math.round(first); out.ring = ring; out.nan = out.t.flat().some((x) => typeof x === 'number' && !Number.isFinite(x));
      // 空振り・途中で倒れた相手・持ち替え・撃破・ライバル機
      const again = (mid) => {
        __step(120); mech.pos.set(30, mech.pos.y, 60); mech.vel.set(0, 0, 0); mech.yaw = mech.targetYaw = 0; mech.boostGauge = 100; put(); __step(2); put();
        for (const a of ['left', 'right']) mech.lock[a].reloadTimer = 0;
        const h0 = e.hp; queueMechCommand(mech, { type: 'TAP' }); __step(8); const armed = Boolean(mech.melee); const arHit = mech.equippedArms.RIGHT; mech.equippedArms.RIGHT = 'SG'; mech.lock.right.reloadTimer = 99; const h1 = e.hp; mid(); __step(70); mech.equippedArms.RIGHT = arHit;
        return { armed, cut: h1 - e.hp > 300, before: h0 - h1, left: mech.melee };
      };
      out.miss = again(() => { e.pos.z -= 12; });
      out.near = again(() => {});
      out.swap = again(() => { mech.equippedArms.LEFT = 'AR'; mech.lock.left.reloadTimer = 99; }); mech.equippedArms.LEFT = 'BL';
      __step(60); out.after = { fold: Math.round(G.blade.blade.rotation.y * D), light: G.blade.light.visible, trail: bladeTrails.some((x) => x.mesh.visible), slash: B.mo.slash };
      return out;
    });
    const T = r.t, at = (t) => T.find((q) => q[0] >= t);
    check('ブレード: ふだんは刀身を外側へ180度畳み、光らず、仮の刃と仮の銃は出ない', r.idle.shown && !r.idle.light && r.idle.fold === 180 && r.idle.ghost !== 1 && r.idle.gun, r.idle);
    check('ブレード: 時計回りに一回転し、10時（300°）を向くまでに開ききって光る', Math.abs(at(0.57)[1] - 360) < 25 && at(0.47)[2] < 2 && T.filter((q) => q[1] > 20 && q[1] < 90).every((q) => q[2] > 150) && at(0.50)[5] > 0.9 && T.every((q, i) => !i || q[0] > 0.56 || q[1] >= T[i - 1][1] - 1), T.filter((_, i) => i % 3 === 0));
    check('ブレード: 右斜め上へ振り上げ、軌跡が出る。床には入らない', at(0.74)[3] > 0.8 && at(0.74)[4] > 3.4 && T.some((q) => q[8]) && T.every((q) => q[4] > 0.05), at(0.74));
    check('ブレード: 左腕を右下へ下ろしながら畳み、待機へ戻る。以前の斬撃の輪は出ない', at(1.09)[7] < 1.5 && at(1.09)[6] > at(1.5)[6] && at(1.16)[2] > 178 && r.after.fold === 180 && !r.after.light && !r.after.trail && r.after.slash === null && !r.ring, [at(1.09), at(1.5), r.after, r.ring]);
    check('ブレード: 届く前に離れた相手には当たらず、持ち替えると取り消し', r.miss.armed && !r.miss.cut && r.near.armed && r.near.cut && r.swap.armed && !r.swap.cut && !r.miss.left && !r.swap.left, [r.miss, r.near, r.swap]);
    check('ブレード: ダメージはタップではなく刃が届いたときに1回・ページ例外なし', r.dmg === 500 && r.early === 0 && !r.nan && errors.length === 0, { d: r.dmg, errors });
    await ctx.close();
  }

  // --- 78. 境界の壁の波紋: 触れた瞬間に触れた点から1つ、滑ると弱い波紋、止まっていると出ない ---
  if (want('78')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'VOXEL_CITY' });
    const r = await page.evaluate(() => {
      const out = {}, live = () => boundaryRipples.filter((q) => q.z >= 0).length;
      startMode('DUEL', { seed: 3 }); window.__step(10); enemyAttackEnabled = false; autoFire = false;
      const rv = enemies.find((e) => e.mech); rv.netControlled = true; rv.pos.set(0, 80, 0);
      const put = (m, x, z, vx, vz) => { m.dropLocked = false; m.pos.set(x, getGroundHeightAt(x, z) + 12, z); m.vel.set(vx, 0, vz); m.boundaryTouch = null; };
      const R = ARENA_HALF, wallS = (x, z) => Math.atan2(z, x) * R;
      const count = (steps) => { const seen = []; const o = spawnBoundaryRipple; spawnBoundaryRipple = (x, y, z, s) => { const ok = o(x, y, z, s); seen.push({ x, y, z, s, ok }); return ok; }; for (let i = 0; i < steps; i++) window.__step(1); spawnBoundaryRipple = o; return seen; };
      put(mech, R - 8, 0, 0, 0); out.idleIn = count(20).length;
      put(mech, R - 8, 0, 40, 0); const a = count(25); out.hit = { n: a.length, s: a[0] && a[0].s, ok: a[0] && a[0].ok, at: a[0] && Math.abs(wallS(a[0].x, a[0].z)) < 1, high: a[0] && a[0].y - mech.pos.y, live: live() };
      mech.vel.set(0, 0, 0); out.stay = count(30).length; count(90); out.gone = live();
      put(mech, R - 8, 0, 8, 0); const b = count(60); out.soft = b.length && b[0].s;
      put(mech, R - 2.46, 0, 5, 30); out.slide = count(40).map((q) => +q.s.toFixed(2));
      count(100); put(rv.mech, 0, R - 8, 0, 40); rv.pos.set(0, mech.pos.y, R - 8); out.rival = count(40).filter((q) => q.z > R - 10).length;
      for (let i = 0; i < 9; i++) spawnBoundaryRipple(R, 5, i, 0.5); out.cap = live();
      renderer.render(scene, camera); out.gl = renderer.getContext().getError();
      startMode('DUEL', { seed: 4 }); switchBattleArea('TEST_ARENA'); window.__step(5); out.none = spawnBoundaryRipple(100, 5, 0, 1);
      return out;
    }).catch((e) => ({ err: String(e) }));
    check('波紋: 触れた瞬間に触れた点から1つ。止まっていると増えず、1.3秒で消える', !r.err && r.idleIn === 0 && r.hit.n === 1 && r.hit.ok && r.hit.at && r.hit.live === 1 && r.stay === 0 && r.gone === 0, r);
    check('波紋: 速くぶつかるほど強い。滑ると弱い波紋が続く。ライバル機でも出る', !r.err && r.hit.s > r.soft + 0.2 && r.slide.length >= 2 && r.slide.slice(1).every((s) => s === 0.3) && r.rival >= 1, r);
    check('波紋: 数の上限を守り、壁の無いステージでは出ない', !r.err && r.cap === 6 && r.none === false && r.gl === 0, r);
    check('波紋: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 80. パイルバンカー（PB。05i・11b）: 換装 → 踏み込み → 0.31秒後に杭と一緒にダメージ。逃げた相手には当たらない ---
  if (want('80')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(() => {
      const out = {};
      const setup = (gap) => {
        startMode('TEST', { seed: 5 }); applyEnemyOptions(false, 'RIVAL_ONLY'); startMode('TEST', { seed: 5 }); window.__step(20); enemyAttackEnabled = false; autoFire = false;
        queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'PB' }); window.__step(20);
        const e = enemies.find((q) => q.mech); e.netControlled = true;
        mech.pos.set(60, 0, 40); mech.vel.set(0, 0, 0); mech.yaw = 0; e.pos.set(60, 0, 40 - gap); e.mech.vel.set(0, 0, 0); e.mech.yaw = Math.PI; resetLockState(e); window.__step(12);
        return e;
      };
      let e = setup(7.4); const B = playerRig.frame, g = B.guns.l.PB, hp0 = e.hp, sh0 = e.mech.shield, v = new THREE.Vector3(); mechSound.log = [];
      out.model = [g.mesh.visible, B.guns.l.AR.mesh.visible, playerRig.leftBladeMesh.visible];
      const slot = Object.values(getRadialSpecs()).find((q) => q.weapon === 'PB'); out.slot = slot && slot.arm;
      out.ready = getReadyMeleeArm(mech); const t0 = simTick; queueMechCommand(mech, { type: 'TAP' });
      let hitAt = null, outAt = null, low = 9, back = null, facing = 1;
      for (let i = 0; i < 90; i++) { window.__step(1); const t = (simTick - t0) * SIM_DT, z = -g.mesh.userData.pile.position.z;
        if (hitAt === null && e.hp < hp0) hitAt = t; if (outAt === null && z > 0.9) { outAt = t; const d = g.back.clone().negate().transformDirection(g.mesh.parent.matrixWorld); facing = -d.z; }
        if (outAt !== null && back === null && Math.abs(z) < 0.001) back = t;
        low = Math.min(low, B.node.pelvis.getWorldPosition(v).y); }
      out.hit = { hitAt, outAt, back, low, facing, dmg: hp0 - e.hp, shield: [sh0, e.mech.shield], arc: slashEffectTimer, sounds: mechSound.log.map((q) => q[0]).filter((q) => q === 'pile' || q === 'blade') };
      out.reload = [getReadyMeleeArm(mech), mech.lock.left.reloadTimer > 1];
      e = setup(9); out.far = getReadyMeleeArm(mech);
      e = setup(7.4); const h1 = e.hp; queueMechCommand(mech, { type: 'TAP' }); window.__step(3); e.pos.z -= 25; window.__step(70); out.miss = [e.hp === h1, mech.melee];
      e = setup(7.4); queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'BL' }); window.__step(20); const h2 = e.hp; queueMechCommand(mech, { type: 'TAP' }); window.__step(2); out.blade = [h2 - e.hp, slashEffectTimer === 0, Boolean(mech.melee)]; window.__step(70); out.blade.push(h2 - e.hp, mech.melee);
      return out;
    }).catch((x) => ({ err: String(x) }));
    const h = r.hit || {};
    check('パイルバンカー: 左腕に換装でき、モデルが出る（ブレードの刃は出ない。腕の上面の AR は付いたまま）', !r.err && r.model.join() === 'true,true,false' && r.slot === 'LEFT' && r.ready === 'LEFT', r);
    check('パイルバンカー: タップの約0.31秒後に、杭が前へ出て、シールドを無視して 700 のダメージ', !r.err && h.dmg === 700 && Math.abs(h.hitAt - 0.32) < 0.05 && h.outAt >= h.hitAt - 0.02 && h.outAt < 0.42 && h.facing > 0.85 && h.shield[0] === h.shield[1], h);
    check('パイルバンカー: 杭が戻る。姿勢が崩れない。音は杭だけで、斬撃の光は出ない', !r.err && h.back < 1.45 && h.low > 0.6 && h.arc === 0 && h.sounds.join() === 'pile', h);
    check('パイルバンカー: 再装填中と 8m より遠い相手には出せず、逃げた相手には当たらない', !r.err && r.reload[0] === null && r.reload[1] && r.far === null && r.miss[0] && r.miss[1] === null, r);
    check('ブレードに持ち替えると、刃が届いてから 500 のダメージ', !r.err && r.blade[0] === 0 && r.blade[1] && r.blade[2] && r.blade[3] === 500 && r.blade[4] === null, r.blade);
    check('パイルバンカー: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 87. ショットガン SG-12 のモデル（05i）: 右腕に付く → 撃つと、ポンプが後ろへ引かれて戻る。軽い反動の武器では重反動の通知を出さない ---
  if (want('87')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {};
      startMode('TEST', { seed: 5 }); applyEnemyOptions(false, 'RIVAL_ONLY'); startMode('TEST', { seed: 5 }); window.__step(20); enemyAttackEnabled = false; autoFire = true;
      queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'SG' }); window.__step(20);
      const B = playerRig.frame, g = B.guns.r.SG, e = enemies.find((q) => q.mech), z = () => g.mesh.userData.pile.position.z;
      e.netControlled = true; mech.pos.set(60, 0, 40); mech.vel.set(0, 0, 0); mech.yaw = 0; e.pos.set(60, 0, 20); e.mech.vel.set(0, 0, 0); e.hp = 1e6; resetLockState(e);
      out.model = [g.mesh.visible, B.guns.r.AR.mesh.visible, B.node.w_lowerarm_r.scale.x < 0.01, Boolean(B.guns.l.SG)];
      let t = null, max = 0, maxAt = 0, back = null, before = 0;
      for (let i = 0; i < 400 && back === null; i++) {
        window.__step(1);
        if (t === null) { if (g.pump < 0.1) t = 0; else before = Math.max(before, Math.abs(z())); } else t += SIM_DT;
        if (t !== null && z() > max) { max = z(); maxAt = t; }
        if (max > 0.2 && z() < 0.001) back = t;
      }
      out.pump = { before, max, maxAt, back, hit: e.hp < 1e6 };
      out.toast = document.getElementById('actionToast').textContent.includes('ATHEAVY');
      openModelViewer(); setViewerModel('DESIGN_WEAPON_SG'); setViewerMotion('W_SHOT'); out.viewer = [modelViewer.model.key, modelViewer.motion.key];
      return out;
    }).catch((x) => ({ err: String(x) }));
    check('ショットガン: 右腕に換装するとモデルが出て、仮の銃は消える（左腕には付かない。腕の上面の AR は付いたまま）', !r.err && r.model.join() === 'true,true,true,false', r);
    check('ショットガン: 撃つとポンプが 0.24m 後ろへ引かれ、0.5秒以内に戻る。撃つ前は動かない', !r.err && r.pump.before === 0 && Math.abs(r.pump.max - 0.24) < 0.01 && r.pump.maxAt > 0.2 && r.pump.back < 0.55 && r.pump.hit, r.pump);
    check('ショットガン: 重反動の通知は出ない。ビューワーで見られる', !r.err && !r.toast && r.viewer.join() === 'DESIGN_WEAPON_SG,W_SHOT', r);
    check('ショットガン: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 93. 武器スロット（05i・05f・04）: 左右とも上から 腕の上面・腕の下面・肩。付けた武器は見えたまま、余剰（左の PB）は使うときだけ。肩の武器は選ぶと前へ構え、肩から撃つ ---
  if (want('93')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, MO = ['upper', 'lower', 'shoulder'];
      for (const arm of ['LEFT', 'RIGHT']) { const q = Object.values(getRadialSpecs()).filter((s) => s.arm === arm).sort((a, b) => (arm === 'LEFT' ? b.angleDeg - a.angleDeg : a.angleDeg - b.angleDeg)); out['order' + arm] = q.map((s) => WEAPONS[s.weapon].mount).join(); out['menu' + arm] = q.map((s) => s.weapon).join(); }
      startMode('TEST', { seed: 5 }); applyEnemyOptions(false, 'RIVAL_ONLY'); startMode('TEST', { seed: 5 }); window.__step(20); enemyAttackEnabled = false; autoFire = false;
      const B = playerRig.frame, e = enemies.find((q) => q.mech), v = new THREE.Vector3();
      e.netControlled = true; mech.pos.set(60, 0, 40); mech.vel.set(0, 0, 0); mech.yaw = 0; e.pos.set(60, 0, -20); e.mech.vel.set(0, 0, 0); e.hp = 1e6; resetLockState(e);
      const eq = (l, r) => { queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: l }); queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: r }); window.__step(150); };
      const vis = () => ['l', 'r'].map((s) => Object.values(B.guns[s]).concat([s === 'r' ? 'ATR' : 'GR'].map((k) => ({ key: k, mount: 'shoulder', mesh: Object.values(B.back[k].meshes)[0] }))).filter((g) => g.mesh.visible).sort((a, b) => MO.indexOf(a.mount) - MO.indexOf(b.mount)).map((g) => g.key).join('+')).join('|');
      const sh = () => [B.back.GR.open, B.back.ATR.open], ch = () => ['l', 'r'].map((s) => +(-B.guns[s].AR.back.clone().negate().transformDirection(B.node['lowerarm_' + s].matrixWorld).y).toFixed(2));
      eq('AR', 'AR'); out.ar = vis(); out.fake = [B.node.w_lowerarm_l.scale.x < 0.01, B.node.w_lowerarm_r.scale.x < 0.01]; out.stow = sh(); out.above = [B.guns.l, B.guns.r].map((g) => B.node.lowerarm_l && g.AR.mesh.getWorldPosition(v.clone()).y > (g.BL || g.SG).mesh.getWorldPosition(v.clone()).y);
      eq('BL', 'SG'); out.low = vis(); eq('PB', 'SG'); out.pb = vis();
      eq('GR', 'ATR'); out.sh = vis(); out.ready = sh(); out.arms = ch();
      const hp = e.hp; e.pos.set(60, 0, -20); autoFire = true; for (let i = 0; i < 600 && e.hp === hp; i++) window.__step(1); out.hit = hp - e.hp;
      const rv = e.rig.frame.guns; out.rival = ['l', 'r'].every((s) => Object.values(rv[s]).filter((g) => g.mesh.visible).length === 2);
      mech.equippedArms.LEFT = 'NONE'; window.__step(10); out.none = ['l', 'r'].map((s) => (s === 'l' ? Object.values(B.guns.l).filter((g) => g.mesh.visible).map((g) => g.key).join('+') : vis().split('|')[1])).join('|');
      return out;
    }).catch((x) => ({ err: String(x) }));
    check('スロット: メニューは左右とも上から 腕の上面・腕の下面・肩 の3つずつ。付いていない武器は出さない', !r.err && r.orderLEFT === 'upper,lower,shoulder' && r.orderRIGHT === 'upper,lower,shoulder' && r.menuLEFT === 'AR,BL,GR' && r.menuRIGHT === 'AR,SG,ATR', r);
    check('スロット: 使っていない武器も付いたまま見える。余剰の PB は使うときだけ、BL と入れ替わりで出る', !r.err && r.ar === 'AR+BL+GR|AR+SG+ATR' && r.low === r.ar && r.sh === r.ar && r.pb === 'AR+PB+GR|AR+SG+ATR' && r.fake.every(Boolean) && r.above.every(Boolean) && r.rival, r);
    check('スロット: 肩の武器は、ふだんは畳んで背負い、選ぶと構えて撃つ。腕は銃を付けたまま下ろさず保つ。「なし」の側は腕に何も付かない', !r.err && r.stow.join() === '0,0' && r.ready.join() === '1,1' && r.none === '|AR+SG+ATR' && r.arms.every((x) => x < 0.5) && r.hit > 0, r);
    check('スロット: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 89. 背部の重ライフル ATR-99（05l）: 選ぶまで畳む → 開く → 照準合わせで砲身が伸びる → 撃つと後退・薬莢 → 持ち替えで畳む ---
  if (want('89')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const run = (style) => {
        const o = {};
        switchPlayerFrameStyle(style);
        startMode('TEST', { seed: 5 }); applyEnemyOptions(false, 'RIVAL_ONLY'); startMode('TEST', { seed: 5 }); window.__step(20); enemyAttackEnabled = false; autoFire = true;
        queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'AR' }); window.__step(60);
        const B = playerRig.frame, W = B.back.ATR, e = enemies.find((q) => q.mech), bar = W.meshes.bar, dir = () => new THREE.Vector3(0, 0, -1).transformDirection(W.gimbal.matrixWorld);
        o.stow = [W.open, W.ext, B.guns.r.AR.mesh.visible, W.meshes.tur.visible];
        e.netControlled = true; mech.pos.set(60, 0, 40); mech.vel.set(0, 0, 0); mech.yaw = 0; e.pos.set(60, 0, 0); e.mech.vel.set(0, 0, 0); e.hp = e.maxHp = 1e6;
        queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'ATR' }); window.__step(1); resetLockState(e); window.__step(60);
        W.gimbal.updateWorldMatrix(true, true);
        o.open = [W.open, Math.asin(dir().y) * 57.3, B.guns.r.AR.mesh.visible, B.node.w_lowerarm_r.scale.x < 0.01];
        o.ext = []; let fired = null, n = 0, miss = 9, rec = 0, tail = W.meshes.tail.position.z, casing = 0;
        const shots0 = projectiles.length;
        for (let i = 0; i < 400 && fired === null; i++) {
          if (i % 40 === 0) o.ext.push(+W.ext.toFixed(2));
          window.__step(1);
          if (W.shot < 0.05) { fired = i; o.atShot = W.ext; const p = projectiles.find((q) => q.shown); miss = p ? p.mesh.position.distanceTo(p.pos) : -1; o.origin = p ? p.origin.distanceTo(getArmMuzzleWorldPos('RIGHT')) : -1; }
        }
        for (let i = 0; i < 60; i++) { window.__step(1); rec = Math.max(rec, W.meshes.tail.position.z - tail); casing = Math.max(casing, shellCasings.filter((c) => c.life > 0).length ? shellCasings[0].mesh.position.y : 0); }
        o.fire = { fired, miss, rec, casing, back: W.meshes.tail.position.z - tail, hit: e.hp < 1e6 };
        window.__step(200); o.casingGone = shellCasings.every((c) => c.life <= 0 || c.mesh.position.y < 9);
        queueMechCommand(mech, { type: 'EQUIP', arm: 'RIGHT', weapon: 'SG' }); window.__step(70);
        o.again = [W.open, W.ext, B.guns.r.SG.mesh.visible];
        return o;
      };
      const out = { a: run('FRAME'), b: run('HRAESVELGR') };
      applyMechPaint(playerRig, 'self', [0xff0000, 0xff0000, 0xff0000, 0xff0000, 0x0000ff, 0xff0000]);
      const g = playerRig.frame.back.ATR.meshes.tur.geometry; out.paint = [g !== getBackWeaponGeometry('ATR').userData.parts.tur, Array.from(g.index.array).some((i) => g.attributes.color.getX(i) === 0 && g.attributes.color.getZ(i) > 150)];
      applyMechPaint(playerRig, 'self', null); out.unpaint = playerRig.frame.back.ATR.meshes.tur.geometry === getBackWeaponGeometry('ATR').userData.parts.tur;
      openModelViewer(); setViewerModel('DESIGN_WEAPON_ATR'); setViewerMotion('W_DEPLOY'); out.viewer = [modelViewer.model.key, modelViewer.motion.key];
      return out;
    }).catch((x) => ({ err: String(x) }));
    for (const k of ['a', 'b']) {
      const q = r[k] || {}, n = k === 'a' ? '内部フレーム' : 'フレースヴェルグ';
      check(`重ライフル（${n}）: 選ぶまで背中に畳んで見えている → 選ぶと開いて水平になる。腕の武器は付いたまま`, !r.err && q.stow.join() === '0,0,true,true' && q.open[0] === 1 && Math.abs(q.open[1]) < 6 && q.open[2] && q.open[3], r);
      check(`重ライフル（${n}）: 照準合わせ中に砲身が伸び続け、撃つときは伸びきっている`, !r.err && q.fire.fired !== null && q.ext.every((v, i) => !i || v >= q.ext[i - 1]) && q.ext[0] < 0.5 && q.atShot > 0.99, q);
      check(`重ライフル（${n}）: 撃つと砲尾が 0.35m 下がって戻り、薬莢が上へ飛ぶ。弾は見た目だけ砲口から出て、本当の出る位置は変わらない`, !r.err && Math.abs(q.fire.rec - 0.35) < 0.02 && Math.abs(q.fire.back) < 0.03 && q.fire.casing > 3.5 && q.fire.miss > 0.6 && q.fire.miss < 2.6 && q.origin < 0.6 && q.fire.hit, q);
      check(`重ライフル（${n}）: 持ち替えると縮めて畳む`, !r.err && q.again.join() === '0,0,true', q);
    }
    check('重ライフル: 機体カラーで塗れて、標準に戻せる。ビューワーで見られる', !r.err && r.paint.join() === 'true,true' && r.unpaint && r.viewer.join() === 'DESIGN_WEAPON_ATR,W_DEPLOY', r);
    check('重ライフル: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 91. 左の背部の迫撃砲 GM-08（05m）: 畳む → 開いて込める → 榴弾の角度を向く → 撃つと後退・砲弾が1発減る → 持ち替えで畳む ---
  if (want('91')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const run = (style) => {
        const o = {};
        switchPlayerFrameStyle(style);
        startMode('TEST', { seed: 5 }); applyEnemyOptions(false, 'RIVAL_ONLY'); startMode('TEST', { seed: 5 }); window.__step(20); enemyAttackEnabled = false; autoFire = true;
        queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'AR' }); window.__step(60);
        const B = playerRig.frame, W = B.back.GR, P = W.meshes, e = enemies.find((q) => q.mech), bombs = () => [0, 1, 2, 3].filter((i) => P['bomb#' + i].visible).length;
        o.stow = [W.open, B.guns.l.AR.mesh.visible, P.yoke.visible, bombs(), P.sh0.visible];
        e.netControlled = true; mech.pos.set(60, 0, 60); mech.vel.set(0, 0, 0); mech.yaw = 0; e.pos.set(60, 0, 0); e.mech.vel.set(0, 0, 0); e.hp = e.maxHp = 1e6;
        queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'GR' }); window.__step(1); resetLockState(e);
        let g = null, fired = -1, reach = 0; const before = activeGrenades.length;
        for (let i = 0; i < 400 && !g; i++) {
          window.__step(1); if (!g) reach = Math.max(reach, -P.claw.position.z);
          if (activeGrenades.length > before) { g = activeGrenades[activeGrenades.length - 1]; fired = i; }
          else o.ready = [W.open, W.loaded, bombs(), B.guns.l.AR.mesh.visible, B.node.w_lowerarm_l.scale.x < 0.01];
        }
        W.gimbal.updateWorldMatrix(true, true);
        const d = new THREE.Vector3(0, 0, -1).transformDirection(W.gimbal.matrixWorld), arc = getGrenadeArcPoint(g.startPos, g.impactPos, g.arcHeight, 0.02).sub(g.startPos).normalize();
        o.fire = { fired, reach, shown: g.shown ? g.shown.length() : 0, origin: g.startPos.distanceTo(getArmMuzzleWorldPos('LEFT')), elev: Math.asin(d.y) * 57.3, arc: Math.asin(arc.y) * 57.3, bombs: bombs() };
        let rec = 0; const z = -W.meta.ext; for (let i = 0; i < 40; i++) { window.__step(1); rec = Math.max(rec, P.bar.position.z - z); }
        o.fire.rec = rec; o.fire.back = P.bar.position.z - z;
        window.__step(110); o.hit = e.hp < 1e6;
        const n0 = activeGrenades.length; let again = -1; for (let i = 0; i < 200 && again < 0; i++) { const l = W.loaded; window.__step(1); if (activeGrenades.length > n0) { again = i; o.loadedAtSecond = l; } }
        o.second = [again > 0, bombs()];
        W.next = 4; W.fill = 0;   // 使い切ったことにする
        window.__step(40); o.refill = [bombs(), W.next];
        window.__step(60); queueMechCommand(mech, { type: 'EQUIP', arm: 'LEFT', weapon: 'BL' }); window.__step(130);
        o.again = [W.open, P.sh0.visible, B.guns.l.BL.mesh.visible];
        return o;
      };
      const out = { a: run('FRAME'), b: run('HRAESVELGR') };
      applyMechPaint(playerRig, 'self', [0xff0000, 0xff0000, 0xff0000, 0xff0000, 0x0000ff, 0xff0000]);
      const M = playerRig.frame.back.GR.meshes; out.paint = [M['bomb#1'].geometry === M['bomb#2'].geometry, M.yoke.geometry !== getBackWeaponGeometry('GR').userData.parts.yoke, Boolean(M['legA#0'].geometry)];
      applyMechPaint(playerRig, 'self', null);
      openModelViewer(); setViewerModel('DESIGN_WEAPON_GR'); setViewerMotion('W_MORTAR'); out.viewer = [modelViewer.model.key, modelViewer.motion.key];
      return out;
    }).catch((x) => ({ err: String(x) }));
    for (const k of ['a', 'b']) {
      const q = r[k] || {}, n = k === 'a' ? '内部フレーム' : 'フレースヴェルグ';
      check(`迫撃砲（${n}）: 選ぶまで砲弾4発を積んで畳んでいる → 選ぶと開いて1発込め終わってから撃つ。腕の武器は付いたまま`, !r.err && q.stow.join() === '0,true,true,4,false' && q.ready.join() === '1,true,3,true,true' && q.fire.reach > 1.5, r);
      check(`迫撃砲（${n}）: 砲身は榴弾の飛び出す角度を向き、撃つと 0.12m 下がって戻る。榴弾は見た目だけ砲口から出る`, !r.err && Math.abs(q.fire.elev - q.fire.arc) < 6 && Math.abs(q.fire.rec - 0.12) < 0.02 && Math.abs(q.fire.back) < 0.02 && q.fire.shown > 1 && q.fire.shown < 4 && q.fire.origin < 0.6 && q.hit, q);
      check(`迫撃砲（${n}）: 2発目も込め終わってから撃ち、砲弾が減る。使い切ると4発に戻る。持ち替えると畳む`, !r.err && q.loadedAtSecond && q.second.join() === 'true,2' && q.refill.join() === '4,0' && q.again.join() === '0,false,true', q);
    }
    check('迫撃砲: 機体カラーで塗れる。ビューワーで見られる', !r.err && r.paint.join() === 'true,true,true' && r.viewer.join() === 'DESIGN_WEAPON_GR,W_MORTAR', r);
    check('迫撃砲: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 113. 武器換装メニューの見た目（15g）: 機体を中央へ寄せ、まわりに全部の武器の名前を線つきで。選び方は以前と同じ ---
  if (want('113')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, B = swapView.boxes, keys = () => B.map((b) => (b.dir < 0 ? 'L' : 'R') + b.key).sort().join(), { w, h } = getViewportSize();
      const press = (type, x, y) => centerSwapBtn.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: x, clientY: y }));
      startMode('TEST', { seed: 5 }); applyEnemyOptions(false, 'RIVAL_ONLY'); startMode('TEST', { seed: 5 }); enemyAttackEnabled = false; autoFire = false; window.__step(200);
      equippedArms.LEFT = 'BL'; equippedArms.RIGHT = 'AR'; window.__step(100);
      const hud = weaponLabels.boxes.find((b) => b.key === 'AR'), proj = camera.projectionMatrix.toArray().join(), aim = [mech.yaw, mech.pitch].join();
      const center = () => { const v = new THREE.Vector3(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z).project(camera); return [(v.x + 1) / 2, (1 - v.y) / 2]; };
      let seen = null; const draw = drawSwapMenu; drawSwapMenu = (...a) => { draw(...a); seen = center(); };
      const gap = () => { const b = B.find((q) => q.key === 'AR' && q.dir > 0); return Math.hypot(b.x - hud.x, b.y - hud.y); };
      press('pointerdown', 195, 700); window.__step(1); out.first = [gap() < 25, keys()]; window.__step(20);
      out.rule = ((L) => L.rules.length === 2 && L.rules.every((q) => { const B = L.boxes.filter((b) => b.dir === q.dir), S = B.filter((b) => ['GR', 'ATR'].includes(b.key)), A = B.filter((b) => !['GR', 'ATR'].includes(b.key)), up = (X) => X.every((b) => b.y + b.h <= q.y), dn = (X) => X.every((b) => b.y >= q.y); return S.length && A.length && ((up(S) && dn(A)) || (up(A) && dn(S))); }))(swapView); out.keys = keys(); out.center = seen; out.moved = gap() > 40;
      out.inside = B.every((b) => b.x >= 0 && b.x + b.w <= w && b.y >= 0 && b.y + b.h <= h); out.apart = B.every((a, i) => B.every((b, j) => j <= i || a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h - 2 || b.y >= a.y + a.h - 2));
      out.alpha = B.filter((b) => b.alpha === 0.8).length; out.own = weaponLabels.boxes.length; out.clean = [camera.projectionMatrix.toArray().join() === proj, [mech.yaw, mech.pitch].join() === aim];
      press('pointermove', 245, 700); window.__step(3); out.pick = [radialState.highlightedArm, radialState.highlightedWeapon]; press('pointermove', 235, 735); window.__step(3); out.pick2 = radialState.highlightedWeapon;
      press('pointerup', 235, 735); window.__step(30); out.done = [equippedArms.RIGHT, B.length, isSwapMenuShown(), document.body.classList.contains('swap-open'), weaponLabels.boxes.length];
      press('pointerdown', 195, 700); window.__step(15); press('pointermove', 150, 700 - 12); window.__step(2); out.usedPick = radialState.highlightedWeapon; press('pointerup', 150, 688); window.__step(20); out.keep = equippedArms.LEFT;
      destroyPlayerMech(); window.__step(250); setRadialMenuOpen(true, 195, 700); window.__step(20); out.dead = [B.length, swapView.on, camera.projectionMatrix.toArray().join() === proj]; cancelRadialSwapSession();
      return out;
    }).catch((x) => ({ err: String(x) }));
    const ALL = 'LAR,LBL,LGR,RAR,RATR,RSG';
    check('武器換装メニュー: 腕の武器と背中の武器のあいだに細い罫線', !r.err && r.rule === true, r);
    check('換装メニュー: 押すと、出ていた武器名がその場所から滑り、全部の武器の名前が機体のまわりに重ならず並ぶ', !r.err && r.first[0] && r.first[1] === ALL && r.keys === ALL && r.moved && r.inside && r.apart && r.alpha === 4 && r.own === 0, r);
    check('換装メニュー: 機体は画面の中央へ寄る。描画のあいだだけで、カメラと照準は変わらない', !r.err && Math.abs(r.center[0] - 0.5) < 0.01 && Math.abs(r.center[1] - 0.5) < 0.01 && r.clean.every(Boolean), r);
    check('換装メニュー: 指の向きで選び、離すと持ち替えて元に戻る。使っている武器は選べない', !r.err && r.pick[0] === 'RIGHT' && r.pick[1] === 'SG' && r.pick2 === 'ATR' && r.done.join() === 'ATR,0,false,false,2' && r.usedPick === null && r.keep === 'BL', r);
    check('換装メニュー: 撃破中も名前だけ出て選べる。ページ例外なし', !r.err && r.dead.join() === '6,false,true' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 92. 武器の名前（15e）: 使っている武器のモデルから鍵形の線で型番・名前・カテゴリ。出撃・再出撃の2秒は背中に畳んだ武器も ---
  if (want('92')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, keys = () => weaponLabels.boxes.map((b) => b.key).sort().join(), alpha = () => weaponLabels.boxes.map((b) => +b.alpha.toFixed(2));
      const eq = (arm, weapon) => queueMechCommand(mech, { type: 'EQUIP', arm, weapon });
      eq('LEFT', 'BL'); eq('RIGHT', 'AR'); window.__step(5);
      startMode('TEST', { seed: 5 }); enemyAttackEnabled = false; autoFire = false;
      window.__step(20); out.deploy = [keys(), Math.min(...alpha())]; out.text = weaponLabels.boxes.find((b) => b.key === 'ATR').text; out.rule = [((L) => L.rules.length === 2 && L.rules.every((q) => { const B = L.boxes.filter((b) => b.dir === q.dir), S = B.filter((b) => ['GR', 'ATR'].includes(b.key)), A = B.filter((b) => !['GR', 'ATR'].includes(b.key)), up = (X) => X.every((b) => b.y + b.h <= q.y), dn = (X) => X.every((b) => b.y >= q.y); return S.length && A.length && ((up(S) && dn(A)) || (up(A) && dn(S))); }))(weaponLabels)];
      const cv = document.getElementById('weaponLabelTop'), z = (e) => +getComputedStyle(e).zIndex || 0;
      const inked = (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; };
      out.top = [getComputedStyle(cv).display !== 'none', inked(cv), [...document.querySelectorAll('.mech-gauge, .reticle-box, .comms-hud, .hud-top-right, .hud-bottom, .build-version-footer, .mode120-timer-banner, #overlay2d')].every((e) => z(e) < z(cv)), getComputedStyle(cv).pointerEvents === 'none', z(cv) < z(document.getElementById('mainMenuOverlay'))];
      window.__step(85); out.at175 = keys(); window.__step(60); out.rule.push(weaponLabels.rules.length); out.topOff = cv.hidden; out.after = [keys(), Math.max(...alpha())];
      const cx = layoutState.currentReticleFracX * getViewportSize().w, cy = getViewportSize().h / 2;
      const clear = () => weaponLabels.boxes.every((b) => { const x = Math.max(b.x, Math.min(cx, b.x + b.w)), y = Math.max(b.y, Math.min(cy, b.y + b.h)); return Math.hypot(x - cx, y - cy) > RETICLE_RING_RADIUS_PX && b.x >= 0 && b.x + b.w <= getViewportSize().w; });
      out.clear = [clear()];
      eq('RIGHT', 'ATR'); window.__step(30); out.swap = [keys(), weaponLabels.boxes.find((b) => b.key === 'ATR').alpha];
      eq('LEFT', 'GR'); window.__step(120); out.back = [keys(), Math.max(...alpha())]; out.clear.push(clear());
      { const my = getWeaponLabelBody(mech, innerWidth, innerHeight).my, mid = (dir) => { const b = weaponLabels.boxes.find((q) => q.dir === dir); return Math.round(b.y + b.h / 2 - my); }; out.mid = [mid(-1), mid(1)]; }      // 右手・縦画面: 左が外側、右が内側
      setRadialMenuOpen(true); window.__step(20); out.menu = keys(); setRadialMenuOpen(false);
      eq('LEFT', 'BL'); eq('RIGHT', 'SG'); window.__step(120);
      destroyPlayerMech(); window.__step(30); out.dead = keys();
      let i = 0; for (; i < 600 && mech.isDestroyed; i++) window.__step(1);
      window.__step(75); out.respawn = [keys(), Math.min(...alpha())]; window.__step(120); out.later = keys();
      return out;
    }).catch((x) => ({ err: String(x) }));
    check('武器の名前: 全部を出すとき、腕の武器と背中の武器のあいだに細い罫線。ふだんは出ない', !r.err && r.rule.join() === 'true,0', r);
    check('武器の名前: 出撃から2秒は、腕に付けたままの武器と背中に畳んだ武器も含めて全部を濃く出す', !r.err && r.deploy.join() === 'AR,AR,ATR,BL,GR,SG,0.8' && r.at175 === 'AR,AR,ATR,BL,GR,SG' && r.text.join() === '対戦車ライフル,ATR-99,対戦車重ライフル', r);
    check('武器の名前: 全部を出しているあいだは、ほかの HUD の手前に描く（触っても邪魔しない）。終わると消える', !r.err && r.top.every(Boolean) && r.topOff, r);
    check('武器の名前: そのあとは使っている左右の武器だけ、ふだんの濃さ。持ち替えると濃く出る', !r.err && r.after.join() === 'AR,BL,0.4' && r.swap.join() === 'ATR,BL,0.8' && r.back.join() === 'ATR,GR,0.4', r);
    check('武器の名前: 照準の円に重ならず、画面からはみ出さない。SWAP の円を開いているあいだと撃破中は出ない', !r.err && r.clear.every(Boolean) && r.menu === '' && r.dead === '', r);
    check('武器の名前: ふだんの2つは機体の上下の中央の近くで、外側は少し上、内側は少し下', !r.err && r.mid[0] < 0 && r.mid[0] >= -45 && r.mid[1] > 0 && r.mid[1] <= 30, r);
    check('武器の名前: 再出撃でも全部を出し、2秒ほどで消える', !r.err && r.respawn.join() === 'AR,AR,ATR,BL,GR,SG,0.8' && r.later === 'BL,SG', r);
    check('武器の名前: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 96. 相手のメサイアの武器の名前（15e）: ロックオンした瞬間から2秒と、撃破者カメラのあいだ、付いている全部 ---
  if (want('96')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, F = weaponLabelsFoe, keys = (L) => L.boxes.map((b) => b.key).sort().join();
      startMode('DUEL', { seed: 43 }); __step(2); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const put = () => { mech.dropLocked = e.mech.dropLocked = false; mech.pos.set(60, 0, 70); e.mech.pos.set(60, 0, 45); mech.vel.set(0, 0, 0); e.mech.vel.set(0, 0, 0); };
      put(); lockSystem.lockedTarget = null; __step(1); out.before = keys(F);
      const W = getViewportSize().w, inside = () => F.boxes.every((b) => b.x >= 0 && b.x + b.w <= W);
      const apart = () => F.boxes.every((a, i) => F.boxes.every((b, j) => j <= i || a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h - 1 || b.y >= a.y + a.h - 1));
      lockSystem.lockedTarget = e; __step(20); out.lockRule = F.rules.length; const two = () => e.mech.equippedArms.LEFT + ',' + e.mech.equippedArms.RIGHT; out.two = two().split(',').sort().join(); out.lock = [keys(F), F.boxes.every((b) => b.alpha === 0.8), inside(), apart(), keys(weaponLabels).split(',').length === 2 && weaponLabels.bars.length === 2, document.getElementById('weaponLabelTop').hidden];
      __step(90); out.at18 = keys(F); __step(35); out.after = [keys(F), keys(weaponLabels), lockSystem.lockedTarget === e];
      resetLockState(null); lockSystem.lockedTarget = null; mech.yaw += Math.PI; __step(3); mech.yaw -= Math.PI; lockSystem.lockedTarget = e; __step(20); out.again = keys(F); e.mech.equippedArms.RIGHT = 'ATR'; __step(20); out.swapped = [keys(F), two().split(',').sort().join()]; e.mech.equippedArms.RIGHT = 'AR'; __step(130);
      mech.shield = 0; damagePlayer(5000, e.mech.pos.clone(), 0, null, { mech: e.mech, weapon: 'BL' });
      const f = () => isRespawnScreenShown(); let early = '', i = 0;
      for (; i < 400 && !f(); i++) { early += keys(F); __step(1); }
      out.early = early; __step(20); out.rule = ((L) => L.rules.length === 2 && L.rules.every((q) => { const B = L.boxes.filter((b) => b.dir === q.dir), S = B.filter((b) => ['GR', 'ATR'].includes(b.key)), A = B.filter((b) => !['GR', 'ATR'].includes(b.key)), up = (X) => X.every((b) => b.y + b.h <= q.y), dn = (X) => X.every((b) => b.y >= q.y); return S.length && A.length && ((up(S) && dn(A)) || (up(A) && dn(S))); }))(F); out.kill = [keys(F), inside(), apart(), respawnView.killer === e];
      __step(130); out.killLate = [keys(F), f()];
      for (i = 0; i < 200 && mech.isDestroyed; i++) __step(1);
      __step(1); out.back = [keys(F), F.kill]; __step(75); out.own = keys(weaponLabels);
      return out;
    }).catch((x) => ({ err: String(x) }));
    const all = 'AR,AR,ATR,BL,GR,SG';
    check('相手の武器の名前: 撃破者カメラでは、腕の武器と背中の武器のあいだに細い罫線。ロックオンでは出ない', !r.err && r.rule === true && r.lockRule === 0, r);
    check('相手の武器の名前: ロックオンした瞬間から2秒、使っている左右の武器だけを濃く出す。重ならず、画面に収まり、そのあいだも自機の2つとリロードの棒は出したまま', !r.err && r.before === '' && r.two.split(',').length === 2 && r.lock.join('|') === `${r.two}|true|true|true|true|false` && r.at18 === r.two, r);
    check('相手の武器の名前: 2秒たつとロックオン中でも消える。ロックオンし直すとまた出る。出ているあいだに相手が持ち替えたら入れ替わる', !r.err && r.after[0] === '' && r.after[1] !== '' && r.after[2] && r.again === r.two && r.swapped[0] === r.swapped[1] && r.swapped[0] !== r.two, r);
    check('相手の武器の名前: 撃破者カメラのあいだは、ずっと全部を出す。再出撃で自機の分に替わる', !r.err && r.early === '' && r.kill.join('|') === `${all}|true|true|true` && r.killLate[0] === all && r.killLate[1] && r.back[0] === '' && !r.back[1] && r.own === all, r);
    check('相手の武器の名前: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 98. 近接攻撃の途中で撃破されても、再出撃したときに斬撃の動きが始まらない（自機・ライバル機） ---
  if (want('98')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = [], render = renderer.render; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const put = (d) => { for (const m of [mech, e.mech]) { m.dropLocked = m.catapultSkid = false; m.vel.set(0, 0, 0); m.isGrounded = true; } mech.pos.set(60, 0, 70); e.mech.pos.set(60, 0, 70 - d); };
      const watch = (rig, m) => { let n = 0; for (let k = 0; k < 90; k++) { __step(1); if (rig.frame.mo.slash || m.melee) n++; } return n; };
      for (const [w, d, n] of [['BL', 12, 6], ['PB', 6, 4]]) {
        mech.equippedArms.LEFT = w; put(d); resetLockState(null); Object.assign(mech.lock.left, createArmLockState()); lockSystem.lockedTarget = e; __step(20);
        for (let k = 0; k < 300 && !getReadyMeleeArm(mech); k++) { put(d); lockSystem.lockedTarget = e; __step(1); }      // 再装填を待つ
        queueMechCommand(mech, { type: 'TAP' }); __step(n); const started = Boolean(mech.melee);
        mech.shield = 0; damagePlayer(5000, e.mech.pos.clone(), 0); e.mech.pos.z -= 40;      // 残骸の爆発に巻き込まれない所へ
        let i = 0; for (; i < 500 && mech.isDestroyed; i++) __step(1);
        out.push([w, started, i < 500, watch(playerRig, mech)].join());
      }
      put(12); e.mech.equippedArms.LEFT = 'BL'; startMeleeAttack(e.mech, 'LEFT', 'BL', playerAsTarget); __step(3); const started = Boolean(e.mech.melee);
      e.mech.shield = 0; damageEnemy(e, 5000, e.mech.pos.clone()); const dead = !e.alive;
      let i = 0; for (; i < 500 && !e.alive; i++) __step(1);
      out.push(['rival', started, dead && i < 500, watch(e.rig, e.mech)].join());
      renderer.render = render; return out;
    }).catch((x) => [String(x)]);
    check('近接攻撃の途中で撃破されても、再出撃で斬撃・杭の動きは始まらない（自機・ライバル機）', r.join(' ') === 'BL,true,true,0 PB,true,true,0 rival,true,true,0', r);
    check('近接攻撃と再出撃: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 100. 強い衝撃の吹っ飛び（11j）: 近接・重ライフルの直撃で前後左右へ約10m。途中は操作不可・後半はフリックで抜ける・弱い衝撃では起きない・続けては起きない ---
  if (want('100')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = { fly: [] }, render = renderer.render; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true; e.hp = e.maxHp = 1e6; mech.maxHp = mech.hp = 1e6;
      const put = () => { for (const m of [mech, e.mech]) { m.blow = null; m.blowEndTick = undefined; m.dropLocked = m.catapultSkid = false; m.vel.set(0, 0, 0); m.isGrounded = true; m.yaw = 0; m.state = 'IDLE'; } mech.pos.set(60, 0, 70); e.mech.pos.set(60, 0, 45); resetLockState(null); __step(40); };
      const V = (x, z) => new THREE.Vector3(x, 0, z), hit = (who, f, d) => (who === mech ? damagePlayer(1, mech.pos.clone(), f, d, null, 'melee') : damageEnemy(e, 1, null, undefined, f, d, 'melee'));
      // 前後左右（機体は -z を向いている）: 距離・向き・動きの種類・宙返り・床へのめり込み
      for (const who of [mech, e]) for (const [n, x, z] of [['B', 0, 1], ['F', 0, -1], ['R', 1, 0], ['L', -1, 0]]) {
        put(); const m = who === mech ? mech : e.mech, rig = who === mech ? playerRig : e.rig, p0 = m.pos.clone(); let kind = '', a = 0, low = 9, top = 0, i = 0;
        hit(who, WEAPONS.BL.impactForce, V(x, z));
        for (; i < 200 && m.blow; i++) { __step(1); const u = rig.frame.mo.tum; if (u) { kind = u.kind; a = Math.max(a, u.a); low = Math.min(low, getFrameLowest(rig.frame)); } top = Math.max(top, m.pos.y); }
        const d = m.pos.clone().sub(p0);
        out.fly.push({ n, kind, along: +(d.x * x + d.z * z).toFixed(1), off: +Math.abs(d.x * z - d.z * x).toFixed(2), a: Math.round(a), low: +low.toFixed(3), sec: +(i / 60).toFixed(2) });
      }
      // 操作: 途中は受け付けない。後半はフリックだけ
      put(); hit(mech, 60, V(0, 1)); __step(20);
      const vx = () => Math.abs(mech.vel.x);
      for (const c of [{ type: 'TAP' }, { type: 'FLICK', dx: 90, dy: 0 }, { type: 'RETRO', initial: true }]) queueMechCommand(mech, c);
      __step(1); out.early = [Boolean(mech.blow), vx() < 0.1, mech.state];
      __step(40); queueMechCommand(mech, { type: 'TAP' }); __step(1); const tap = Boolean(mech.blow);
      queueMechCommand(mech, { type: 'FLICK', dx: 90, dy: 0 }); __step(1); out.late = [tap, !mech.blow, vx() > 5];
      const near = mech.pos.clone(); hit(mech, 60, V(0, 1)); out.again = Boolean(mech.blow); __step(30); out.upright = !playerRig.frame.mo.tum;      // 起きた直後は続けて吹き飛ばない
      // 武器ごと: 近接・重ライフルの直撃で起き、ほかの弾では起きない
      out.by = {}; for (const w of ['BL', 'PB', 'ATR', 'AR', 'SG']) { put(); const W = WEAPONS[w]; hit(mech, W.impactForce / (W.pellets * W.burstCount), V(0, 1)); out.by[w] = Boolean(mech.blow); }
      // 重ライフルを撃って当てる
      put(); mech.equippedArms.RIGHT = 'ATR'; lockSystem.lockedTarget = e; autoFire = true; let shot = false; for (let i = 0; i < 500 && !shot; i++) { lockSystem.lockedTarget = e; __step(1); shot = Boolean(e.mech.blow); } autoFire = false; const z0 = e.mech.pos.z; __step(130); out.atr = [shot, +(z0 - e.mech.pos.z).toFixed(1)];
      // 途中で撃破されたら、気を失って転がる
      put(); hit(mech, 60, V(0, 1)); __step(10); mech.shield = 0; damagePlayer(5e6, mech.pos.clone(), 0); __step(60); out.dead = [mech.isDestroyed, Boolean(mech.blow && mech.blow.dead)];
      // 対人VS: 向きは 1 バイトの中で届く
      const v = new DataView(new ArrayBuffer(NET_MECH_BYTES)); put();
      out.net = [0, 1, 2, 3, 4, 5].map((k) => { const a = k * 1.05 - 3; e.mech.blow = { x: Math.sin(a), z: Math.cos(a), t: 0, age: 0, hits: 0 }; e.mech.state = 'BRAKE'; netWriteMech(v, 0, e.mech, 100, 0); const s = netReadMech(v, 0), q = {}; e.mech.blow = null; netApplyBlow(e.mech, s.blow, false); const b = e.mech.blow; const ok = s.state === 'BRAKE' && b.x * Math.sin(a) + b.z * Math.cos(a) > 0.99; netApplyBlow(e.mech, 0, false); return ok && !e.mech.blow; }).every(Boolean);
      renderer.render = render; return out;
    }).catch((x) => ({ err: String(x), fly: [] }));
    check('吹っ飛び: 自機・ライバル機とも、前後左右それぞれの動きで約10m飛び、1回転して起き上がる。床にめり込まない', r.fly.length === 8 && r.fly.every((q) => q.kind === q.n && q.along > 8.5 && q.along < 11.5 && q.off < 0.3 && q.a > 340 && q.low > -0.05 && q.sec > 1.6 && q.sec < 2.3), r);
    check('吹っ飛び: 途中は操作できず、後半はフリックだけで抜けられる。直後は続けて吹き飛ばない', JSON.stringify([r.early, r.late, r.again, r.upright]) === '[[true,true,"IDLE"],[true,true,true],false,true]', r);
    check('吹っ飛び: 近接・重ライフルの直撃で起き、アサルトライフル・散弾では起きない。撃破で転がりに変わる。対人VS で向きが届く', JSON.stringify(r.by) === '{"BL":true,"PB":true,"ATR":true,"AR":false,"SG":false}' && r.atr[0] && r.atr[1] > 7 && JSON.stringify(r.dead) === '[true,true]' && r.net === true && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 102. 起動の読み込み: 版が古ければ本体を読む前に読み直す・返事の止まったファイルはやり直す・だめなら押してやり直せる ---
  if (want('102')) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage(), errors = [], hits = {}, fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
    let mode = 'stale', index = 0, partsBeforeReload = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { window.BM_SKIP_INTRO = true; try { localStorage.setItem('bm.pilotProfile.v1', JSON.stringify({ pilot: 'テスト', mech: 'メサイア', emblem: 0 })); } catch (_) {} const s = window.setTimeout; window.setTimeout = (f, ms, ...a) => s(f, ms >= 10000 ? ms / 20 : ms, ...a); });
    await page.route('**/*', async (rt) => {
      const u = new URL(rt.request().url()), f = u.pathname === '/' ? '/index.html' : u.pathname, type = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json' }[path.extname(f)] || 'application/octet-stream';
      const ok = (body) => rt.fulfill({ contentType: type, headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=600' }, body });
      if (/three/.test(f) && process.env.THREE_JS && !f.startsWith('/js/')) return ok(fs.readFileSync(process.env.THREE_JS));
      if (u.hostname !== 'bm.test') return rt.abort();
      hits[f] = (hits[f] || 0) + 1;
      if (f === '/index.html') index++;
      if (f === '/version.json' && mode === 'stale') return ok('{"version":"Ver.9.99"}');
      if (/js.game/.test(f) && mode === 'stale') partsBeforeReload++;
      if (f === '/js/game/11-combat.js' && ((mode === 'stall' && hits[f] === 1) || mode === 'dead')) return;      // 返事をしない
      const p = path.join(root, f);
      return fs.existsSync(p) ? ok(fs.readFileSync(p)) : rt.fulfill({ status: 404, body: '' });
    });
    const loaded = () => page.waitForFunction(() => !document.getElementById('mainMenuOverlay').classList.contains('is-loading'), null, { timeout: 60000 });
    await page.goto('http://bm.test/').catch(() => {});
    await loaded(); const stale = [index, partsBeforeReload > 0];                    // 2回読み直しても古いまま → 今の版で始める
    mode = 'stall'; delete hits['/js/game/11-combat.js']; await page.goto('about:blank'); await page.goto('http://bm.test/?a=1'); await loaded();
    const stall = await page.evaluate(() => [typeof stepFrame === 'function', document.getElementById('menuLoadingPct').textContent]);
    mode = 'dead'; await page.goto('about:blank'); await page.goto('http://bm.test/?a=2');
    await page.waitForSelector('#menuLoading.failed', { timeout: 60000 });
    const shown = await page.textContent('.menu-loading-text'); mode = 'ok';
    await page.click('#menuLoading'); await loaded().catch(() => {}); const again = await page.evaluate(() => typeof stepFrame === 'function');
    check('起動: 公開中の版と違うときは、本体を読む前に読み直す（2回まで。繰り返さない）', stale[0] === 3 && stale[1], stale);
    check('起動: 返事の止まったファイルは切ってやり直し、最後まで読み込む', stall[0] && stall[1] === '100%', stall);
    check('起動: どうしても読めないときは知らせ、押すと読み込み直せる', /読み込み直す/.test(shown) && again, { shown, again });
    await ctx.close();
  }

  // --- 103. とどめの一撃（11j・11k）: 衝撃2倍で吹き飛んだら気を失って転がり、勢いが残ったまま爆発四散。爆発までの時間はどの倒れ方でも同じ ---
  if (want('103')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, render = renderer.render; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const V = (x, z) => new THREE.Vector3(x, 0, z);
      const kill = (who, f, x, z, pre = null) => {
        for (let i = 0; i < 600 && (mech.isDestroyed || !e.alive); i++) __step(1);
        for (const m of [mech, e.mech]) { m.blow = null; m.blowEndTick = undefined; m.dropLocked = m.catapultSkid = false; m.vel.set(0, 0, 0); m.isGrounded = true; m.yaw = 0; m.state = 'IDLE'; }
        const m = who === mech ? mech : e.mech, rig = who === mech ? playerRig : e.rig, other = who === mech ? e.mech : mech;
        m.pos.set(60, 0, 60); other.pos.set(-60, 0, 90); resetLockState(null); __step(30); if (pre) pre(m);
        m.shield = 0; const p0 = m.pos.clone(), H = () => (who === mech ? mech.wreckTimer : e.wreckTimer);
        if (who === mech) damagePlayer(1e5, p0.clone(), f, V(x, z), null, 'melee'); else damageEnemy(e, 1e5, p0.clone(), undefined, f, V(x, z), 'melee');
        const q = { dead: Boolean(m.blow && m.blow.dead), low: 9, a: 0 };
        let n = 0; for (; n < 300 && H() > 0; n++) { __step(1); if (H() > 0) { q.v = +Math.hypot(m.vel.x, m.vel.z).toFixed(1); const u = rig.frame.mo && rig.frame.mo.tum; if (u) { q.a = Math.round(u.a); q.low = Math.min(q.low, +getFrameLowest(rig.frame).toFixed(3)); } } }
        q.n = n; q.d = +((m.pos.x - p0.x) * x + (m.pos.z - p0.z) * z).toFixed(1); q.scatter = wreckScatters.some((s) => s.rig === rig);
        return q;
      };
      out.blow = []; for (const who of [e, mech]) for (const [x, z] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) out.blow.push(kill(who, WEAPONS.BL.impactForce, x, z));
      out.weak = kill(e, 3, 0, -1);                 // 弱い一撃: 吹き飛ばずに崩れる
      out.half = kill(e, 30, 0, -1);                // 45 未満でも、とどめなら2倍になって吹き飛ぶ
      out.late = kill(e, 60, 0, -1, (m) => { startMechBlow(m, 60, V(0, 1)); __step(20); });      // 吹き飛んでいる途中のとどめ
      // 四散のあと、再出撃すると関節が元の場所に戻る
      for (let i = 0; i < 600 && !e.alive; i++) __step(1); __step(5);
      const N = e.rig.frame.node; out.back = wreckScatters.length === 0 && e.rig.root.visible && !e.mech.blow && WRECK_SCATTER.parts.every((n) => N[n].scale.x > 0.99 && (n === 'pelvis' || N[n].position.distanceTo(new THREE.Vector3().fromArray(N[n].userData.rest)) < 1e-6));
      // 対人VS の参加側: 撃破の知らせで、同じ向き・速さで転がり始める
      const v = new DataView(new ArrayBuffer(NET_MECH_BYTES)), g = { vel: V(-17, 0), blow: { x: -1, z: 0 } }, k0 = { ...e.mech, vel: g.vel, blow: g.blow };
      netWriteMech(v, 0, k0, 0, NET_F_DESTROYED); const s = netReadMech(v, 0); netApplyFatalBlow(e.mech, s); settleFatalBlow(e.mech);
      out.net = [e.mech.blow.dead, Math.round(e.mech.vel.x), e.mech.blow.x < -0.99];
      renderer.render = render; return out;
    }).catch((x) => ({ err: String(x), blow: [] }));
    const n = r.weak && r.weak.n;
    check('とどめ: 前後左右とも、気を失って転がり（2回転以上）、床に入らず、勢いが残ったまま爆発して四散する', r.blow.length === 8 && r.blow.every((q) => q.dead && q.a > 720 && q.low > -0.05 && q.v > 5 && q.d > 18 && q.scatter), r);
    check('とどめ: 撃破から爆発までの時間は、崩れるときも転がるときも同じ（約2秒）', n >= 119 && n <= 121 && [...r.blow, r.half, r.late].every((q) => q.n === n) && !r.weak.dead && r.weak.scatter, r);
    check('とどめ: 衝撃は2倍（30 でも吹き飛ぶ）。途中のとどめでも転がる。再出撃で元に戻る。対人VS にも届く', r.half && r.half.dead && r.late.dead && r.late.v > 5 && r.back && JSON.stringify(r.net) === '[true,-17,true]' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 104. 安定射撃モードの上半身の旋回の限界（下半身の正面から上下左右45度）と、カバー中のサブターゲットへの射撃 ---
  if (want('104')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, D = 180 / Math.PI, deg = (v) => Math.round(v * D * 10) / 10; renderer.render = () => {};
      startMode('TEST', { seed: 41 }); __step(20); enemyAttackEnabled = false; autoFire = false; mech.hp = mech.maxHp = 1e6;
      const es = enemies.filter((e) => e.alive && !e.mech && e.kind !== 'DRONE'), put = (e, az, d, h = 0) => { const x = mech.pos.x - Math.sin(az / D) * d, z = mech.pos.z - Math.cos(az / D) * d; e.homeX = x; e.homeZ = z; e.patrolR = 0; e.pos.set(x, h, z); e.vel.set(0, 0, 0); };
      for (const e of enemies) if (!es.includes(e)) { e.alive = false; e.respawnTimer = 1e9; }      // ドローンは捕まえない
      const away = () => es.forEach((e, i) => put(e, 180, 60 + i * 6));
      const anchor = () => { mech.pos.set(60, 0, 60); mech.vel.set(0, 0, 0); mech.isGrounded = true; mech.yaw = 0; mech.pitch = 0; mech.aim.pendingYaw = mech.aim.pendingPitch = 0; resetLockState(null); lockSystem.manualUnlockCooldown = 999; exitStableBurstMode(mech); enterStableBurstMode(mech); };
      const turn = (y, p, n = 60) => { for (let i = 0; i < n; i++) { queueMechCommand(mech, { type: 'AIM', dYaw: y, dPitch: p, reset: false }); input.active = true; __step(1); } input.active = false; };
      away(); anchor(); turn(0.05, 0.05); out.lim = [deg(mech.yaw), deg(mech.pitch), mech.stableBurst.phase]; turn(-0.05, -0.05, 4); __step(10); out.back = deg(mech.yaw) < 40;      // 行き過ぎた分は溜まらず、戻せばすぐ戻る
      turn(-0.05, -0.05); out.lim2 = [deg(mech.yaw), deg(mech.pitch)];
      // ロックオン: 45度の中は追い、外へ回り込まれると外れて、向き直るまで捕まえ直さない
      anchor(); const t = es[0]; put(t, 30, 25); lockSystem.lockedTarget = t; __step(20); out.track = [deg(mech.yaw), lockSystem.lockedTarget === t];
      put(t, 47, 25); __step(3); out.edge = [deg(mech.yaw), lockSystem.lockedTarget === t, updateArmWeapon('RIGHT', { aimRemaining: 0, reloadTimer: 0, pendingReload: false, recoilTimer: 0, burstRemaining: 0, acquireTimer: 10, lockProgress: 1 }, t, 25, 0.016, mech).firing];
      put(t, 60, 25); __step(3); out.lost = [Math.abs(mech.yaw) * D <= 45.01, Boolean(lockSystem.lockedTarget)];
      lockSystem.manualUnlockCooldown = 0; put(t, 50, 25); __step(60); out.noCatch = Boolean(lockSystem.lockedTarget); put(t, 42, 25); __step(60); out.catch = lockSystem.lockedTarget === t;
      queueMechCommand(mech, { type: 'TAP' }); __step(2); put(t, 120, 25); lockSystem.lockedTarget = t; __step(40); out.free = Math.abs(mech.yaw) * D > 90;      // 抜ければ自由に向ける
      // フリックの取り消し: 限界で止まった分は戻しすぎない
      anchor(); __step(30); mech.yaw = 40 / D; input.aimYaw = input.aimPitch = 0; lockSystem.freeLook = false; input.aimYaw = 20 / D; queueMechCommand(mech, { type: 'AIM', dYaw: 20 / D, dPitch: 0, reset: false }); __step(20); undoSwipeAim(); __step(60); out.undo = deg(mech.yaw);
      // カバー中: 射線の通らないメインの代わりに、範囲内のサブターゲットを撃つ
      away(); exitStableBurstMode(mech); const cov = obstacles.filter((o) => o.isWaistHigh)[0];
      mech.vel.set(0, 0, 0); mech.yaw = 0; mech.pitch = 0; mech.pos.set(cov.x, 0, cov.z + cov.halfD + MECH_RADIUS + 0.05); mech.isGrounded = true; mech.state = 'IDLE'; mech.equippedArms.RIGHT = 'AR'; __step(20);
      const [a, b] = es; put(a, 0, WEAPONS.AR.maxRange + 20); let sub = false;
      for (const az of [-5, 5, -7, 7, -3, 3]) { for (const d of [30, 24, 40]) { put(b, az, d); shotPathCache.clear(); const sp = computeShotPath('RIGHT', WEAPONS.AR, b, mech); if (sp && sp.clear) { sub = true; break; } } if (sub) break; }
      const px = b.pos.clone(), pa = a.pos.clone(); lockSystem.lockedTarget = a; for (let i = 0; i < 60; i++) { b.pos.copy(px); b.vel.set(0, 0, 0); a.pos.copy(pa); a.vel.set(0, 0, 0); __step(1); }
      out.cover = [isCoverActive(mech), isStableBurstEngaged(mech), alertFire.active, sub, alertFire.arms.RIGHT.sub && alertFire.arms.RIGHT.target === b];
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('安定射撃: 上半身（視点）は下半身の正面から上下左右45度で止まり、行き過ぎた分は溜まらない', !r.err && r.lim.join() === '45,45,ANCHORED' && r.back && r.lim2.join() === '-45,-45' && Math.abs(r.undo - 40) < 1, r);
    check('安定射撃: 45度の外へ回り込まれるとロックオンが外れ、撃たず、範囲に戻るまで捕まえない。抜ければ自由に向ける', !r.err && Math.abs(r.track[0] - 30) < 3 && r.track[1] && r.edge[0] === 45 && r.edge[1] && !r.edge[2] && r.lost[0] && !r.lost[1] && !r.noCatch && r.catch && r.free, r);
    check('カバー: サブターゲットを撃てる（警戒射撃の範囲が出る）', !r.err && r.cover.join() === 'true,false,true,true,true', r);
    check('旋回の限界とカバー: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 105. とどめの中くらいの衝撃（11j の startFatalSlide）: 立ったまま滑り、撃たれた向きごとの動きで転倒して爆発。爆発までの時間は同じ ---
  if (want('105')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = { slide: [] }, render = renderer.render; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const V = (x, z, volley) => Object.assign(new THREE.Vector3(x, 0, z), volley ? { volley } : {});
      const kill = (who, f, d, high = 0) => {
        for (let i = 0; i < 600 && (mech.isDestroyed || !e.alive); i++) __step(1);
        for (const m of [mech, e.mech]) { m.blow = null; m.blowEndTick = undefined; m.dropLocked = m.catapultSkid = false; m.vel.set(0, 0, 0); m.isGrounded = true; m.yaw = 0; m.state = 'IDLE'; }
        const m = who === mech ? mech : e.mech, rig = who === mech ? playerRig : e.rig;
        m.pos.set(60, 0, 60); (who === mech ? e.mech : mech).pos.set(-60, 0, 90); resetLockState(null); __step(30);
        if (high) { m.pos.y = high; m.isGrounded = false; }
        m.shield = 0; const p0 = m.pos.clone(), H = () => (who === mech ? mech.wreckTimer : e.wreckTimer);
        if (who === mech) damagePlayer(1e5, p0.clone(), f, d, null, 'bullet'); else damageEnemy(e, 1e5, p0.clone(), undefined, f, d, 'bullet');
        const q = { tier: !m.blow ? 'weak' : m.blow.slide ? 'slide' : 'roll', up: 0, low: 9, a: 0 }, w = new THREE.Vector3();
        let n = 0; for (; n < 300 && H() > 0; n++) { __step(1); if (!(H() > 0)) break; const mo = rig.frame.mo;
          if (n < 50) q.up = Math.max(q.up, m.pos.y); if (n === 50) { q.lean = Math.round(mo.p[FC.lean] + mo.p[FC.pit]); q.face = +(-Math.sin(mo.yaw) * d.x - Math.cos(mo.yaw) * d.z).toFixed(2); }
          if (mo.tum) { q.a = Math.round(mo.tum.a); q.low = Math.min(q.low, +getFrameLowest(rig.frame).toFixed(3)); }
          q.v = +Math.hypot(m.vel.x, m.vel.z).toFixed(1); q.belly = +w.set(0, 0, -1).transformDirection(rig.frame.node.pelvis.matrixWorld).y.toFixed(2); }
        q.n = n; q.d = +((m.pos.x - p0.x) * d.x + (m.pos.z - p0.z) * d.z).toFixed(1); return q;
      };
      for (const who of [e, mech]) for (const [k, x, z] of [['front', 0, 1], ['rear', 0, -1], ['left', 1, 0], ['right', -1, 0]]) out.slide.push({ k, ...kill(who, 8, V(x, z)) });
      out.tiers = [kill(e, 3, V(0, 1)), kill(e, 8, V(0, 1)), kill(e, 30, V(0, 1))].map((q) => q.tier).join();
      out.sg = kill(e, WEAPONS.SG.impactForce / 8, V(0, 1, WEAPONS.SG.impactForce)).tier; out.ar = kill(e, WEAPONS.AR.impactForce / 3, V(0, 1)).tier;
      out.air = kill(e, 8, V(0, 1), 8).tier;
      for (let i = 0; i < 600 && !e.alive; i++) __step(1);
      const v = new DataView(new ArrayBuffer(NET_MECH_BYTES)); netWriteMech(v, 0, { ...e.mech, vel: new THREE.Vector3(-15, 0, 0), blow: { x: -1, z: 0, slide: true } }, 0, NET_F_DESTROYED);
      const s = netReadMech(v, 0); netApplyFatalBlow(e.mech, s); settleFatalBlow(e.mech); out.net = [e.mech.blow.dead, e.mech.blow.slide, e.mech.blow.x < -0.99];
      renderer.render = render; return out;
    }).catch((x) => ({ err: String(x), slide: [] }));
    check('とどめ（中）: 立ったまま滑り、前・左右からなら撃たれた側を向いて後ろへ、後ろからなら反り返って前へ倒れる', r.slide.length === 8 && r.slide.every((q) => q.tier === 'slide' && q.up < 0.05 && q.low > -0.05 && q.d > 13 && q.v > 2 && Math.abs(q.a - 90) <= 1 && (q.k === 'rear' ? q.face > 0.95 && q.lean < -60 && q.belly < -0.7 : q.face < -0.95 && q.belly > 0.7)), r);
    check('とどめ（中）: 爆発までの時間は、ほかの倒れ方と同じ（約2秒）', r.slide.length === 8 && r.slide.every((q) => q.n === r.slide[0].n) && r.slide[0].n >= 118 && r.slide[0].n <= 121, r);
    check('とどめ: 衝撃で3段階に分かれる。散弾は滑り、アサルトライフルは崩れる。高い空中では滑らない。対人VS にも届く', r.tiers === 'weak,slide,roll' && r.sg === 'slide' && r.ar === 'weak' && r.air === 'weak' && JSON.stringify(r.net) === '[true,true,true]' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 107. 両腕が近接武器のときの連続技（11h）: 途中のタップを先行入力として覚え、刃が通り過ぎたあと反対の腕で続ける ---
  if (want('107')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, render = renderer.render; renderer.render = () => {};
      startMode('DUEL', { seed: 41 }); __step(5); enemyAttackEnabled = false; autoFire = false;
      const e = enemies.find((x) => x.mech), rm = e.mech, B = playerRig.frame, v = new THREE.Vector3(); e.netControlled = true;
      const run = (L, R, taps, opt = {}) => {
        for (const m of [mech, rm]) { cancelMeleeAttack(m); clearMeleeState(m); m.blow = null; m.blowEndTick = undefined; m.commands.length = 0; m.state = 'IDLE'; m.vel.set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.boostGauge = 100; m.overheated = false; m.isGrounded = true; exitCoverState(m); }
        mech.equippedArms.LEFT = L; mech.equippedArms.RIGHT = R;
        const put = () => { mech.pos.set(60, 0, 70); rm.pos.set(60, 0, 70 - (opt.dist || 7)); mech.yaw = 0; mech.vel.set(0, 0, 0); rm.vel.set(0, 0, 0); };
        put(); mech.lock.lockedTarget = e; __step(150); put(); mech.lock.left = createArmLockState(); mech.lock.right = createArmLockState(); if (opt.pre) opt.pre();
        e.hp = e.maxHp = 99999; __step(1); put(); mech.lock.lockedTarget = e;
        const q = { atk: [], hits: [], top: 0, back: 0, low: 9, tip: 0 }; let last = null, hp = e.hp;
        for (let i = 0; i < 130; i++) {
          if (taps.includes(i)) queueMechCommand(mech, { type: 'TAP' });
          if (opt.flick === i) queueMechCommand(mech, { type: 'FLICK', dx: 90, dy: 0 });
          if (opt.dodge && opt.dodge.includes(i)) queueMechCommand(rm, { type: 'FLICK', dx: 90, dy: 0 });
          if (opt.each) opt.each(i);
          __step(1);
          const a = mech.melee;
          if (a && a !== last) { last = a; const want = Math.atan2(-(rm.pos.x - mech.pos.x), -(rm.pos.z - mech.pos.z)); q.atk.push([a.arm[0], a.combo, i, +Math.abs(wrapAngle(a.yaw - want)).toFixed(2)]); q.yaw = a.yaw; }
          if (e.hp < hp) { q.hits.push([i, Math.round(hp - e.hp)]); hp = e.hp; }
          if (a && a.combo && a.t < 0.6) {
            q.top = Math.max(q.top, mech.pos.y); q.fixed = a.yaw === q.yaw && Math.abs(wrapAngle(getMechBodyYaw(mech) - a.yaw)) < 1e-6;
            const f = v.set(0, 0, -1).applyQuaternion(B.root.getWorldQuaternion(new THREE.Quaternion())); q.back = Math.max(q.back, f.x * Math.sin(a.yaw) + f.z * Math.cos(a.yaw));
            const g = getFrameGun(B, a.arm === 'LEFT' ? 'l' : 'r', mech); if (g && g.blade) { const y = g.blade.blade.localToWorld(v.set(0, -0.25, -2.8)).y - mech.pos.y; q.tip = Math.max(q.tip, y); if (a.t > 0.5) q.low = Math.min(q.low, y); }
          }
        }
        q.end = [mech.melee === null, B.mo.slash === null];
        return q;
      };
      const one = run('BL', 'AR', [0]); out.one = one;
      out.lr = run('BL', 'BL', [0, 16]); out.after = run('BL', 'BL', [0, 30]);                       // 刃が届く前・届いたあとのタップ
      out.pr = run('PB', 'BL', [0, 16], { dist: 6 });
      const reloading = () => { mech.lock.left.reloadTimer = 0.3; };                                 // 左がまだ使えない: 右から始まり、左へつなぐ
      out.rl = run('BL', 'BL', [0, 20], { pre: reloading }); out.rp = run('PB', 'BL', [0, 20], { dist: 6, pre: reloading });
      out.early = run('BL', 'BL', [0, 3, 6]); out.gun = run('BL', 'SG', [0, 16]);                    // 早すぎる連打・片腕が銃では続かない
      out.wait = run('BL', 'BL', [0, 16], { pre: () => { mech.lock.right.reloadTimer = 2; } });
      out.flick = run('BL', 'BL', [0, 16], { flick: 20 });
      out.dodge = run('BL', 'BL', [0, 16], { dodge: [10], each: (i) => { if (i >= 29) rm.vel.set(0, 0, 0); } }); out.dodge2 = run('BL', 'BL', [0, 16], { dodge: [10, 38] });      // 初撃を避けた相手へ向き直る・続きも避けられる
      // 対人VS の参加側: 反対の腕が続けて始まれば、連続技の動き
      clearMeleeState(rm); mirrorMeleeAttack(rm, 'LEFT'); out.mirror = [rm.melee.combo]; __step(24); mirrorMeleeAttack(rm, 'RIGHT'); out.mirror.push(rm.melee.combo); clearMeleeState(rm);
      // ライバル機の AI も続ける
      for (const m of [mech, rm]) { m.blow = null; m.vel.set(0, 0, 0); m.isGrounded = true; } mech.pos.set(60, 0, 70); rm.pos.set(60, 0, 62); mech.hp = mech.maxHp = 1e6; rm.equippedArms.LEFT = rm.equippedArms.RIGHT = 'BL'; e.netControlled = false; enemyAttackEnabled = true; let c = 0, seen = null;
      for (let i = 0; i < 1500; i++) { mech.hp = 1e6; __step(1); if (rm.melee && rm.melee !== seen) { seen = rm.melee; if (seen.combo) c++; } } out.ai = c;
      renderer.render = render; return out;
    }).catch((x) => ({ err: String(x) }));
    const T = (q) => q.atk.map((a) => a[0] + (a[1] ? '+' : '')).join(','), H = (q) => q.hits.map((h) => h[1]).join(','), ok = !r.err;
    check('連続技: 左を優先して始まり、途中のタップで反対の腕へ続く（左→右・右→左・杭→ブレード・ブレード→杭）。どれも2回とも当たる', ok && T(r.lr) === 'L,R+' && T(r.after) === 'L,R+' && T(r.rl) === 'R,L+' && T(r.pr) === 'L,R+' && T(r.rp) === 'R,L+' && [r.lr, r.after, r.rl].every((q) => H(q) === '500,500') && H(r.pr) === '700,500' && H(r.rp) === '500,700', r);
    const d = (q, i) => q.hits[i][0] - q.atk[i][2];
    check('連続技: 当たるまでの時間は初撃と同じ。つなぐのは刃が通り過ぎたあと', ok && [r.lr, r.after, r.rl].every((q) => Math.abs(d(q, 1) - d(r.one, 0)) <= 3 && q.atk[1][2] > q.hits[0][0]) && r.lr.end.every(Boolean), r);
    check('連続技: 半回転して背中を見せ、低く跳び、頭上から振り下ろす。体の向きは途中で変わらない', ok && [r.lr, r.rl, r.pr].every((q) => q.back > 0.9 && q.top > 0.3 && q.top < 1.2 && q.tip > 5 && q.low < 3 && q.fixed), r);
    check('連続技: 早すぎる連打・片腕が銃・反対の腕が再装填中では続かず、フリックで取り消せる', ok && T(r.early) === 'L' && T(r.gun) === 'L' && T(r.wait) === 'L' && T(r.flick) === 'L', r);
    check('連続技: 初撃を避けた相手へ向き直って斬る。続きもブースト移動で避けられる', ok && T(r.dodge) === 'L,R+' && H(r.dodge) === '500' && r.dodge.atk[1][3] < 0.05 && T(r.dodge2) === 'L,R+' && H(r.dodge2) === '', r);
    check('連続技: 対人VS の参加側にも動きが出る・ライバル機も使う・ページ例外なし', ok && JSON.stringify(r.mirror) === '[false,true]' && r.ai >= 1 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 109. カバーからの乗り越え（11l-vault.js）: カバー中のタップで遮蔽物を越えて前ダッシュ ---
  if (want('109')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const c = obstacles.filter((o) => o.isWaistHigh)[0], far = () => { e.mech.pos.set(-60, 0, 90); e.mech.vel.set(0, 0, 0); };
      const put = (m, yaw = 0) => { m.vel.set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.vault = null; m.melee = null; m.state = 'IDLE'; m.stateTimer = 0; m.yaw = yaw; m.pitch = 0; m.boostGauge = 100; m.aim.pendingYaw = 0; m.pos.set(c.x, 0, c.z + c.halfD + MECH_RADIUS + 0.05); m.isGrounded = true; m.commands.length = 0; __step(20); return isCoverActive(m); };
      // 乗り越えて、向こう側で前ダッシュが続く。体は遮蔽物に入らず、位置も飛ばない
      const go = (m, rig, cmd = { type: 'TAP' }, during = null) => {
        const g0 = m.boostGauge, q = { climb: 0, inside: 0, jump: 0, top: 0, pose: 0 }; queueMechCommand(m, cmd); let p = m.pos.clone();
        for (let i = 0; i < 40; i++) { __step(1); if (during) during(i); if (isMechVaultClimbing(m)) q.climb++;
          if (m.pos.y < c.topY - 0.02 && Math.abs(m.pos.z - c.z) < c.halfD + 0.3) q.inside++;
          q.jump = Math.max(q.jump, m.pos.distanceTo(p)); p = m.pos.clone(); q.top = Math.max(q.top, m.pos.y); q.pose = Math.max(q.pose, rig.frame.mo.vw || 0); if (i === 22) q.v = Math.round(-m.vel.z); }
        q.z = m.pos.z - c.z; q.used = Math.round(g0 - m.boostGauge); q.vault = m.vault; return q;
      };
      far(); resetLockState(null); lockSystem.manualUnlockCooldown = 999;
      out.cov = put(mech); out.go = go(mech, playerRig);
      out.oblique = put(mech, 0.7) && go(mech, playerRig);
      put(mech, Math.PI); queueMechCommand(mech, { type: 'TAP' }); __step(2); out.back = [Boolean(mech.vault), mech.vel.z > 10];                                      // 壁に背を向けたタップは、ふだんの前ブースト
      put(mech, Math.PI / 2); queueMechCommand(mech, { type: 'TAP' }); __step(2); out.along = Boolean(mech.vault);
      // 登りのあいだのフリックは、飛び出した瞬間に効く
      put(mech); out.flick = go(mech, playerRig, { type: 'TAP' }, (i) => { if (i === 4) queueMechCommand(mech, { type: 'FLICK', dx: 90, dy: 0 }); }); out.flickX = mech.pos.x - c.x;
      // 近接武器の射程に相手がいても、カバー中は乗り越えが先
      mech.equippedArms.LEFT = 'BL'; put(mech); e.mech.pos.set(c.x, 0, c.z - 14); lockSystem.lockedTarget = e; Object.assign(mech.lock.left, createArmLockState()); __step(30); out.ready = Boolean(getReadyMeleeArm(mech)); queueMechCommand(mech, { type: 'TAP' }); __step(2); out.melee = [Boolean(mech.vault), Boolean(mech.melee)];
      // 頭上がふさがっていれば乗り越えない・途中で撃破されたら終わる
      far(); resetLockState(null); __step(40); put(mech); const roof = { ...c, baseY: c.topY + 1, topY: c.topY + 3, isWaistHigh: false, passUnder: true }; obstacles.push(roof); out.roof = getVaultPlan(mech); obstacles.pop(); out.noRoof = Boolean(getVaultPlan(mech));
      // ライバル機・対人VS の姿勢
      far(); mech.pos.set(60, 0, 60); __step(2); const rc = put(e.mech); out.rival = rc && go(e.mech, e.rig);
      const v = new DataView(new ArrayBuffer(NET_MECH_BYTES)); put(e.mech); queueMechCommand(e.mech, { type: 'TAP' }); __step(3); netWriteMech(v, 0, e.mech, 500, 0); const s = netReadMech(v, 0); e.mech.vault = null; e.mech.netPrevVis = 0; netApplyOpponentVisual(e.mech, s); out.net = [Boolean(s.vis & NET_V_VAULT), Boolean(e.mech.vault && e.mech.vault.mirror)]; e.mech.netMirror = false; e.mech.vault = null;
      far(); put(mech); queueMechCommand(mech, { type: 'TAP' }); __step(5); mech.shield = 0; damagePlayer(5000, mech.pos.clone(), 0); __step(3); out.dead = [mech.isDestroyed, mech.vault];
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const ok = (q) => q && q.climb >= 12 && q.climb <= 18 && q.inside === 0 && q.jump < 0.7 && q.top < 3.6 && q.pose > 0.9 && q.z < -6 && q.v > 18 && q.vault === null;
    check('乗り越え: カバー中のタップで遮蔽物を越え、前ダッシュが続く（斜めでも・ライバル機でも）。体は入らず、位置は飛ばない', !r.err && r.cov && ok(r.go) && r.oblique.z < -5 && r.oblique.inside === 0 && ok(r.rival), r);
    check('乗り越え: 壁に背を向けた・壁に沿ったタップと、頭上がふさがっているときは、ふだんの前ブースト。撃破で終わる', !r.err && !r.back[0] && r.back[1] && !r.along && r.roof === null && r.noRoof && r.dead[0] && !r.dead[1], r);
    check('乗り越え: 登りのあいだのフリックは飛び出しで効く。近接攻撃より優先。対人VS の相手にも姿勢が届く', !r.err && r.flickX > 3 && r.flick.inside === 0 && r.ready && r.melee[0] && !r.melee[1] && r.net[0] && r.net[1], r);
    check('乗り越え: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 120. とどめで吹き飛んだ・滑った機体が障害物に止められたら、叩きつけられて崩れ落ちる（11j の startFatalWall）。爆発までの時間は同じ ---
  if (want('120')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = { runs: [] }, render = renderer.render; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      // 平らなテスト用のマップに、壁（高さ 8m）を1つ立てる
      const R = MECH_RADIUS; createObstacle(-60, 60, 6, 8, 16); const o = obstacles[obstacles.length - 1];
      out.found = Boolean(o); if (!o) return out;
      const kill = (who, f, yaw, gap, dir) => {
        for (let i = 0; i < 600 && (mech.isDestroyed || !e.alive); i++) __step(1);
        for (const m of [mech, e.mech]) { m.blow = null; m.blowEndTick = undefined; m.dropLocked = m.catapultSkid = false; m.vel.set(0, 0, 0); m.isGrounded = true; m.state = 'IDLE'; }
        const m = who === mech ? mech : e.mech, rig = who === mech ? playerRig : e.rig;
        m.pos.set(o.x + o.halfW + R + gap, 0, o.z); m.yaw = yaw; (who === mech ? e.mech : mech).pos.set(60, 0, -60); resetLockState(null); __step(30);
        m.pos.set(o.x + o.halfW + R + gap, 0, o.z); m.yaw = yaw; m.vel.set(0, 0, 0); m.shield = 0;
        const H = () => (who === mech ? mech.wreckTimer : e.wreckTimer), d = new THREE.Vector3(dir, 0, 0), v = new THREE.Vector3();
        if (who === mech) damagePlayer(1e5, m.pos.clone(), f, d, null, 'bullet'); else damageEnemy(e, 1e5, m.pos.clone(), undefined, f, d, 'bullet');
        const q = { tier: !m.blow ? 'weak' : m.blow.slide ? 'slide' : 'roll', low: 9, in: 0 }; let n = 0, x0 = null;
        for (; n < 300 && H() > 0; n++) { __step(1); if (!(H() > 0)) break; const mo = rig.frame.mo, w = m.blow && m.blow.wall;
          if (!w) continue;
          if (q.at === undefined) { q.at = +w.at.toFixed(2); q.nx = w.nx; q.dist = +w.dist.toFixed(2); q.wasLow = w.low; x0 = m.pos.x; }
          q.back = mo.wallBack; q.hip = +(rig.frame.node.pelvis.getWorldPosition(v).y - m.pos.y).toFixed(2); q.low = Math.min(q.low, +getFrameLowest(rig.frame).toFixed(3));
          if (m.blow.age - w.at > 0.3) q.in = Math.max(q.in, +(getFrameReachTo(rig.frame, m, -w.nx, -w.nz) - w.dist).toFixed(2));
          q.move = +Math.hypot(m.pos.x - x0, m.pos.z - o.z).toFixed(2); q.nan = Number.isNaN(q.hip); }
        q.n = n; return q;
      };
      const Y = Math.PI / 2;      // 建物は −X の側
      for (const who of [e, mech]) for (const [f, yaw, gap] of [[8, -Y, 5], [8, Y, 5], [30, -Y, 4], [30, Y, 12]]) out.runs.push(kill(who, f, yaw, gap, -1));
      out.open = [kill(e, 8, 0, 3, 1), kill(e, 30, 0, 3, 1)];
      // 壁ぎわで撃破されたあと、再出撃で立った姿勢に戻る
      out.back = [];
      for (const who of [e, mech]) { kill(who, 8, -Y, 5, -1); for (let i = 0; i < 900 && (mech.isDestroyed || !e.alive); i++) __step(1); __step(120);
        const rig = who === mech ? playerRig : e.rig, m = who === mech ? mech : e.mech, mo = rig.frame.mo; out.back.push(!mo.tum && !m.blow && Number.isFinite(mo.yaw) && !mo.p.some(Number.isNaN) && Number.isFinite(rig.frame.node.pelvis.getWorldPosition(new THREE.Vector3()).y)); }
      renderer.render = render; return out;
    });
    const ok = (q) => q.at !== undefined && q.nx > 0.99 && !q.nan && q.low > -0.03 && q.in < 0.35 && q.move < 0.05 && Math.abs(q.n - r.runs[0].n) <= 1;
    check('壁ぎわのとどめ: 吹っ飛びも滑りも、止められたら叩きつけられて崩れ落ち、床や壁にめり込まず、爆発までの時間は同じ', r.found && r.runs.every(ok) && r.runs.every((q) => q.at > 1.3 || q.hip < 1.35), JSON.stringify(r));
    check('壁ぎわのとどめ: 背中からと胸からの両方の動きがある', r.found && r.runs.some((q) => q.back) && r.runs.some((q) => q.back === false), JSON.stringify(r.runs && r.runs.map((q) => q.back)));
    check('壁ぎわのとどめ: 障害物が無ければ今までどおり', r.found && r.open.every((q) => q.at === undefined && Math.abs(q.n - r.runs[0].n) <= 1), JSON.stringify(r.open));
    check('壁ぎわのとどめ: 再出撃すると立った姿勢に戻る', r.back && r.back.join() === 'true,true', r.back);
    check('壁ぎわのとどめ: コンソールエラーなし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 119. 横滑り中のタップで、正面の遮蔽物に張り付く（11l-vault.js の coverSnap） ---
  if (want('149')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true; lockSystem.manualUnlockCooldown = 999;
      const c = obstacles.filter((o) => o.isWaistHigh)[0], face = c.z + c.halfD + MECH_RADIUS, lim = c.halfW - MECH_RADIUS;
      const put = (m, dx, gap = 0.05, n = 20) => { e.mech.pos.set(-60, 0, 90); mech.pos.set(60, 0, 90); resetLockState(null); exitCoverState(m); m.vel.set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.melee = null; m.state = 'IDLE'; m.stateTimer = 0; m.lastSlideSign = 0; m.yaw = 0; m.pitch = 0; m.boostGauge = 100; m.aim.pendingYaw = 0; m.pos.set(c.x + dx, 0, face + gap); m.isGrounded = true; m.commands.length = 0; __step(n); };
      const run = (m, n) => { let mx = 0; for (let i = 0; i < n; i++) { __step(1); mx = Math.max(mx, Math.abs(m.pos.x - c.x)); } return [+(mx - lim).toFixed(2), +(m.pos.x - c.x).toFixed(2), isCoverActive(m)]; };
      const flick = (m, d) => queueMechCommand(m, { type: 'FLICK', dx: d, dy: 0 });
      out.lim = lim;
      put(mech, -1); flick(mech, 90); out.r = run(mech, 80); put(mech, 1); flick(mech, -90); out.l = run(mech, 80); put(e.mech, -1); flick(e.mech, 90); out.rival = run(e.mech, 80);
      put(mech, 0); mech.vel.x = 10; out.coast = run(mech, 60);
      put(mech, c.halfW); out.pulled = run(mech, 60);                                                   // 半分はみ出してカバーに入った
      put(mech, lim - 0.4, 6, 0); mech.vel.x = 8; queueMechCommand(mech, { type: 'TAP' }); out.dash = run(mech, 100);      // 横へ流れながら突き当たる
      put(mech, lim); flick(mech, 90); out.out = run(mech, 40);                                      // もう端にいれば、外へ出る
      put(mech, 0); mech.yaw = Math.PI / 2; mech.pos.z = face + 3; flick(mech, 90); __step(10); out.free = mech.coverEdge;      // カバー中でなければ何もしない
      const o2 = { ...c, x: c.x + c.halfW * 2 + 0.3 }; obstacles.push(o2); const sp = getCoverSpan(c, false, face); obstacles.pop();
      out.join = [Math.abs(sp.hi - (o2.x + o2.halfW - MECH_RADIUS)) < 0.01, Math.abs(sp.lo - (c.x - lim)) < 0.01];
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const at = (q, s) => q && q[2] && q[0] < 0.05 && Math.abs(q[1] - s * r.lim) < 0.1;
    check('端の補正: カバー中の横スライド・惰性は、体が遮蔽物の端から出ない所で止まる（左右・ライバル機）', !r.err && at(r.r, 1) && at(r.l, -1) && at(r.rival, 1) && at(r.coast, 1), r);
    check('端の補正: はみ出してカバーに入ったら引き戻す（横へ流れながらの前ダッシュも）', !r.err && [r.pulled, r.dash].every((q) => q[2] && Math.abs(q[1] - r.lim) < 0.12), r);
    check('端の補正: 端からのスライドは外へ出る。カバー中でなければ効かない。並んだ遮蔽物は続きとみなす', !r.err && r.out[0] > 5 && !r.free && r.join.every(Boolean), r);
    check('端の補正: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }
  if (want('150')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = { bad: [], n: 0, hit: 0 }; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true; lockSystem.manualUnlockCooldown = 999;
      const m = mech, c = obstacles.filter((o) => o.isWaistHigh)[0], face = c.z + c.halfD + MECH_RADIUS;
      for (const kind of ['TAP', 'SLIDE']) for (const dist of [2.5, 6, 12]) for (const deg of [0, 15, 40, 60]) for (const tx of [-2.5, 2.5]) {
        const a = deg * Math.PI / 180, slide = kind === 'SLIDE';
        e.mech.pos.set(-60, 0, 90); resetLockState(null); exitCoverState(m); m.vel.set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.melee = null; m.state = 'IDLE'; m.stateTimer = 0; m.lastSlideSign = 0; m.pitch = 0; m.boostGauge = 100; m.aim.pendingYaw = m.aim.pendingPitch = 0; m.commands.length = 0;
        m.yaw = slide ? a - Math.PI / 2 : a; m.isGrounded = true; m.pos.set(60, 0, 60); __step(20); m.vel.set(0, 0, 0); m.pos.set(c.x + tx + Math.tan(a) * dist, 0, face + dist); __step(3);
        queueMechCommand(m, slide ? { type: 'FLICK', dx: -90, dy: 0 } : { type: 'TAP' });
        let was = false, on = false, begins = 0, hits = 0;
        for (let i = 0; i < 110; i++) { __step(1); const C = playerRig.frame.mo.cv, now = C.near || C.on; if (now && !was) begins++; if (C.on && !on && C.hit === 0) hits++; was = now; on = C.on; }
        out.n++; out.hit += hits; if (begins > 1 || hits > 1) out.bad.push([kind, dist, deg, tx, begins, hits].join(','));
      }
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    check('カバー開始の動き: どの角度・距離から近づいても、1回だけ（壁に斜めに当たっても途切れて二度沈まない）', !r.err && r.n === 48 && r.hit > 20 && r.bad.length === 0, r);
    check('カバー開始の動き: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }
  if (want('119')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true; lockSystem.manualUnlockCooldown = 999;
      const c = obstacles.filter((o) => o.isWaistHigh)[0], face = c.z + c.halfD + MECH_RADIUS;
      const put = (m, dx, yaw = 0, gap = 0.05) => { e.mech.pos.set(-60, 0, 90); resetLockState(null); for (const k of ['vel']) m[k].set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.vault = m.coverSnap = m.melee = null; m.state = 'IDLE'; m.stateTimer = 0; m.lastSlideSign = 0; m.yaw = yaw; m.pitch = 0; m.boostGauge = 100; m.aim.pendingYaw = 0; m.pos.set(c.x + dx, 0, face + gap); m.isGrounded = true; m.commands.length = 0; __step(20); };
      const tap = { type: 'TAP' }, flick = (d) => ({ type: 'FLICK', dx: d, dy: 0 });
      // 横滑り → wait 刻み後にタップ
      const run = (m, dx, d, wait, yaw = 0, after = 10) => { put(m, dx, yaw); const g0 = m.boostGauge; queueMechCommand(m, flick(d)); __step(wait); const x0 = m.pos.x, v0 = Math.hypot(m.vel.x, m.vel.z), st = m.state; queueMechCommand(m, tap); let n = 0; for (; n < after && !isCoverActive(m); n++) __step(1); const x1 = m.pos.x; __step(20);
        return { st, v0: Math.round(v0), n, on: isCoverActive(m), stop: +(m.pos.x - x0).toFixed(2), still: Math.abs(m.pos.x - x1) < 0.01, gap: +(m.pos.z - face).toFixed(2), vault: Boolean(m.vault), x: +(m.pos.x - c.x).toFixed(2), z: m.pos.z }; };
      out.r = run(mech, -3, 90, 8); out.l = run(mech, 3, -90, 8); out.oblique = run(mech, -2, 90, 10, -0.5);      // 斜めを向いていて壁から離れていく横滑り
      out.edge = run(mech, 0, 90, 18);                          // 端を少し行き過ぎた所: 端へ引き戻す
      out.past = run(mech, 2.5, 90, 24);                        // 遮蔽物の横へ抜けたあと: ふだんのタップ（前へ出る）
      out.away = run(mech, -3, 90, 8, Math.PI);                 // 正面が遮蔽物でない
      // 張り付いた直後のタップは乗り越え。落ち着いたカバー中のタップも乗り越えのまま
      put(mech, -3); queueMechCommand(mech, flick(90)); __step(8); queueMechCommand(mech, tap); __step(2); queueMechCommand(mech, tap); __step(8); out.next = Boolean(mech.vault);
      put(mech, 0); queueMechCommand(mech, tap); __step(2); out.settled = [Boolean(mech.vault), Boolean(mech.coverSnap)];
      // 惰性で滑っているあいだ（スライドの操作が終わったあと）
      put(mech, 0); mech.vel.x = 8; queueMechCommand(mech, tap); __step(1); out.drift = [Boolean(mech.coverSnap), Boolean(mech.vault)];
      // 近接攻撃より優先・ライバル機
      mech.equippedArms.LEFT = 'BL'; put(mech, -3); e.mech.pos.set(c.x, 0, c.z - 14); lockSystem.lockedTarget = e; Object.assign(mech.lock.left, createArmLockState()); __step(30); mech.yaw = 0; out.ready = Boolean(getReadyMeleeArm(mech)) && getMeleeCueState() === null && getActiveMeleeTarget() === null; queueMechCommand(mech, flick(90)); __step(8); queueMechCommand(mech, tap); __step(2); out.melee = [Boolean(mech.coverSnap), Boolean(mech.melee)];
      mech.pos.set(60, 0, 60); out.rival = run(e.mech, -3, 90, 8);
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const ok = (q) => q && q.st === 'SLIDE' && q.v0 > 8 && q.n <= 8 && q.on && Math.abs(q.stop) < 0.8 && q.still && q.gap >= 0 && q.gap < 0.1 && !q.vault;
    check('横滑りからのカバー: 正面が遮蔽物なら、タップした所で0.1秒ほどで止まって張り付く（左右・斜め・ライバル機）', !r.err && ok(r.r) && ok(r.l) && ok(r.oblique) && ok(r.rival), r);
    check('横滑りからのカバー: 端を少し過ぎていれば引き戻す。抜けたあと・正面が違うときは、ふだんのタップ', !r.err && r.edge.on && Math.abs(r.edge.x) <= 3.3 && !r.past.on && !r.away.on && r.away.gap > 10, r);
    check('横滑りからのカバー: 止まったカバー中のタップは乗り越えのまま。張り付く途中のタップは続けて乗り越える。近接攻撃より優先', !r.err && r.next && r.settled[0] && !r.settled[1] && r.drift[0] && !r.drift[1] && r.ready && r.melee[0] && !r.melee[1], r);
    check('横滑りからのカバー: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 129. 近接の間合いで、ロックオンのカメラが振り回されない（09 の calmLockTurn） ---
  if (want('129')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const D = 180 / Math.PI; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const run = (d, during, melee = true, n = 150) => {
        mech.equippedArms.LEFT = 'BL';
        for (const m of [mech, e.mech]) { m.vault = m.coverSnap = m.melee = m.blow = null; m.shield = 1e6; m.vel.set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.isGrounded = true; m.state = 'IDLE'; m.pitch = 0; }
        e.hp = e.maxHp = 1e6; mech.pos.set(60, 0, 70); e.mech.pos.set(60, 0, 70 - d); mech.yaw = 0; e.mech.yaw = Math.PI; resetLockState(e); resetLockCalm(); Object.assign(mech.lock.left, createArmLockState()); __step(40);
        if (melee) queueMechCommand(mech, { type: 'TAP' });
        const sp = new THREE.Vector3(), out = (p) => { sp.copy(p).project(camera); return sp.z > 1 || Math.abs(sp.x) > 1 || Math.abs(sp.y) > 1 ? 1 : 0; };
        const f = new THREE.Vector3(), g = camera.getWorldDirection(new THREE.Vector3()), q = { max: 0, pitch: 0, total: 0, lost: 0, dolly: 0 };
        for (let i = 0; i < n; i++) { during(i, e.mech); __step(1); camera.updateMatrixWorld(); q.lost += out(getEnemyCoreCenter(e)); q.dolly = Math.max(q.dolly, lockDolly.d); camera.getWorldDirection(f); const a = Math.abs(wrapAngle(Math.atan2(-f.x, -f.z) - Math.atan2(-g.x, -g.z))) * D; q.total += a; q.max = Math.max(q.max, a * 60); q.pitch = Math.max(q.pitch, Math.abs(Math.asin(f.y) - Math.asin(g.y)) * D * 60); g.copy(f); }
        const t = e.mech.pos; q.left = Math.round(Math.abs(wrapAngle(Math.atan2(-(t.x - mech.pos.x), -(t.z - mech.pos.z)) - mech.yaw)) * D); q.lock = lockSystem.lockedTarget === e;
        for (const k of ['max', 'pitch', 'total']) q[k] = Math.round(q[k]); return q;
      };
      const flick = (dx) => ({ type: 'FLICK', dx, dy: 0 });
      return { pass: run(18, (i, m) => { if (i === 8) queueMechCommand(m, { type: 'TAP' }); }), dodge: run(18, (i, m) => { if (i === 14) queueMechCommand(m, flick(90)); }),
        behind: run(6, (i, m) => { if (i === 5) { m.pos.set(60.5, 0, 80); m.vel.set(0, 0, 0); } }, false),                    // 一瞬で真後ろへ回られた
        around: run(5, (i, m) => { const a = i / 18; m.pos.set(60 + 5 * Math.sin(a), 0, 70 - 5 * Math.cos(a)); }, false, 60),
        far: run(40, (i, m) => { m.pos.x = 60 + 20 * Math.sin(i / 12); }, false) };                                           // 離れた相手には今までどおり、ぴったり付いていく
    }).catch((x) => ({ err: String(x.stack || x) }));
    const calm = (q) => q.max <= 220 && q.pitch <= 60 && q.left <= 4 && q.lock;
    check('近接のカメラ: すれ違い・回避・背後への回り込みでも、毎秒220度より速く回らず、最後は相手に向き直る（ロックオンは続く）', !r.err && [r.pass, r.dodge, r.behind].every(calm) && r.pass.total < 270 && r.behind.total < 230, r);
    check('近接のカメラ: 縦画面でも、相手が画面から外れない（すれ違い・回避・まわりを回られる）。背後へ瞬時に回られても 0.2秒以内に画面へ入る', !r.err && r.pass.lost === 0 && r.dodge.lost === 0 && r.around.lost === 0 && r.behind.lost <= 12, r);
    check('近接のカメラ: 離れた相手には遅れずに付いていき、カメラは引かない', !r.err && r.far.left <= 3 && r.far.lock && r.far.lost === 0 && r.far.dolly === 0, r);
    check('近接のカメラ: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 121. 地面に合わせる脚の IK（05f の solveFrameGround）: 坂・瓦礫・起伏で、足裏が見えている地面に沿う ---
  if (want('121')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TOKYO_CITY' });
    const r = await page.evaluate(() => {
      const out = { spots: [], run: {} }, render = renderer.render, v = new THREE.Vector3(); renderer.render = () => {};
      startMode('TEST', { seed: 43 }); __step(5); enemyAttackEnabled = false; autoFire = false;
      const H = getVisibleGroundHeightAt, away = () => { for (const e of enemies) e.pos.y = 900; }, rnd = (i) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); };
      const soles = () => { const o = {}; for (const s of ['l', 'r']) { o[s] = []; for (const n of ['foot_', 'ball_']) { const node = playerRig.frame.node[n + s], ball = n === 'ball_', q = ball ? node.userData.rest : FRAME_ORIGIN;
        for (const [u, d] of FRAME_CONTACT.sole) { if (ball !== (d < -0.3)) continue; node.localToWorld(v.set(-u * FRAME_KK - q[0], -FRAME_FOOT_Z * FRAME_KK - q[1], d * FRAME_KK - q[2])); o[s].push(+(v.y - H(v.x, v.z)).toFixed(3)); } } } return o; };
      const put = (name, x, z, yaw) => { away(); mech.dropLocked = mech.catapultSkid = false; mech.vel.set(0, 0, 0); mech.pos.set(x, getFootprintGroundHeightAt(x, z, 1.15) + 0.02, z); mech.yaw = yaw; mech.isGrounded = true; mech.state = 'IDLE'; __step(90); const o = soles(), mo = playerRig.frame.mo;
        out.spots.push({ name, yaw, gap: Math.max(Math.min(...o.l), Math.min(...o.r)), spread: Math.max(...o.l, ...o.r), sink: -Math.min(...o.l, ...o.r), tilt: +Math.max(...['L', 'R'].map((a) => Math.hypot(mo.gnd[a].gx, mo.gnd[a].gz))).toFixed(2) }); };
      const bumps = (n) => { const L = []; for (let i = 0; i < 60000 && L.length < n; i++) { const x = (rnd(i) - 0.5) * 300, z = (rnd(i + 9e5) - 0.5) * 300, s = Math.hypot(H(x + 1, z) - H(x - 1, z), H(x, z + 1) - H(x, z - 1)) / 2;
        if (s > 0.15 && s < 0.3 && obstacles.every((o) => Math.abs(x - o.x) > o.halfW + 5 || Math.abs(z - o.z) > o.halfD + 5) && L.every((q) => Math.hypot(q[0] - x, q[1] - z) > 25)) L.push([x, z, (i % 4) * 1.57]); } return L; };
      put('ramp', -4, 140, 0); put('ramp', -4, 140, 3.14); put('ramp', 4, 120, 0.8); put('rubble', -1, -5.5, 1.57);
      switchBattleArea('KAWASAKI'); __step(3); put('kawa', -54, 160, 0); put('kawa', 36, 176, 1.57);
      switchBattleArea('VOXEL_CITY'); __step(3); for (const q of bumps(6)) put('city', ...q);
      // 起伏の上を走り回っても、姿勢が壊れず、足が深く埋まらない
      let deep = 0, bad = 0, n = 0;
      for (let i = 0; i < 700; i++) { away(); if (i % 70 === 0) { mech.yaw += 1.1; queueMechCommand(mech, { type: 'TAP' }); } __step(1); const o = soles(); for (const d of [...o.l, ...o.r]) { if (!Number.isFinite(d)) bad++; else if (mech.isGrounded) { deep = Math.max(deep, -d); n++; } } }
      out.run = { deep: +deep.toFixed(2), bad, n };
      switchBattleArea('TEST_ARENA'); __step(3); out.off = voxelTerrain.look === null;
      renderer.render = render; return out;
    });
    check('脚の IK: 坂・瓦礫・起伏で、両足が見えている地面に着き、足裏が傾きに沿う', r.spots.length === 12 && r.spots.every((q) => q.gap < 0.08 && q.sink < 0.1 && q.spread < 0.2) && r.spots.filter((q) => q.name === 'ramp').every((q) => q.tilt > 0.28), r);
    check('脚の IK: 起伏の上を走っても、姿勢が壊れず、足が深く埋まらない。平らなマップでは働かない', r.run.bad === 0 && r.run.n > 1000 && r.run.deep < 0.3 && r.off && errors.length === 0, { run: r.run, off: r.off, errors });
    await ctx.close();
  }

  // --- 131. 撃破の動き: どの倒れ方でも、接地していれば床から浮かず、爆発まで止まって見えない（05f） ---
  if (want('131')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      createObstacle(60, 69, 10, 8, 2);
      const kill = (who, f, x, pre) => {
        for (let i = 0; i < 900 && (mech.isDestroyed || !e.alive); i++) __step(1);
        for (const m of [mech, e.mech]) { m.blow = m.melee = m.vault = null; m.blowEndTick = undefined; m.dropLocked = m.catapultSkid = false; m.vel.set(0, 0, 0); m.isGrounded = true; m.yaw = 0; m.state = 'IDLE'; }
        const me = who === mech, m = me ? mech : e.mech, B = (me ? playerRig : e.rig).frame, d = new THREE.Vector3(0, 0, 1), H = () => (me ? mech.wreckTimer : e.wreckTimer);
        m.pos.set(x, 0, 60); (me ? e.mech : mech).pos.set(-90, 0, 90); resetLockState(null); __step(40); if (pre) pre(m);
        m.shield = 0; if (me) damagePlayer(1e5, m.pos.clone(), f, d, null, 'bullet'); else damageEnemy(e, 1e5, m.pos.clone(), undefined, f, d, 'bullet');
        const J = B.jointNames.map((n) => B.node[n]).filter(Boolean), q = { tier: !m.blow ? 'weak' : m.blow.slide ? 'slide' : 'roll', gap: 0, still: 0, n: 0 }; let on = 0, run = 0, pq = null;
        for (; q.n < 300; q.n++) { __step(1); if (!(H() > 0)) break;
          on = m.isGrounded ? on + 1 : 0; if (on > 24) q.gap = Math.max(q.gap, +(getFrameLowest(B) - m.pos.y).toFixed(3));      // 接地して 0.4 秒たったあと
          const c = J.map((j) => j.getWorldQuaternion(new THREE.Quaternion())); let s = 0; if (pq) c.forEach((x2, i) => { s += x2.angleTo(pq[i]) * 57.3 * 60; }); pq = c;
          run = s / J.length < 6 ? run + 1 : 0; q.still = Math.max(q.still, run); }      // still: ほとんど動かない（平均 毎秒6度未満）刻みの、いちばん長い続き
        q.wall = Boolean(m.blow && m.blow.wall); return q;
      };
      for (const [k, who] of [['me', mech], ['rival', e]]) out[k] = { weak: kill(who, 3, 0), land: kill(who, 3, 0, (m) => { m.pos.y = 6; m.isGrounded = false; for (let i = 0; i < 200 && !m.isGrounded; i++) __step(1); __step(2); }), air: kill(who, 3, 0, (m) => { m.pos.y = 12; m.isGrounded = false; __step(2); }), slide: kill(who, 8, 0), roll: kill(who, 30, 0), wall: kill(who, 8, 60) };
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const all = r.err ? [] : [r.me, r.rival].flatMap(Object.values);
    check('撃破の動き: 接地していれば、体のいちばん低い所が床から 3cm より浮かない', all.length === 12 && all.every((q) => q.gap <= 0.03) && r.me.wall.wall && r.rival.wall.wall, r);
    check('撃破の動き: 爆発までのあいだ、0.35秒より長く止まらない（空中・壁ぎわも）', all.length === 12 && all.every((q) => q.still <= 21), r);
    // 坂・瓦礫・起伏のあるマップ: 転がっても転倒しても、見えている地面から浮かない
    const city = await page.evaluate(() => {
      switchBattleArea('VOXEL_CITY'); startMode('DUEL', { seed: 44 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech), res = []; e.netControlled = true;
      for (const [f, a] of [[30, 0], [30, 2], [30, 4], [8, 1], [8, 3], [8, 5]]) {
        for (let i = 0; i < 900 && (mech.isDestroyed || !e.alive); i++) __step(1);
        __step(200); mech.blow = null; mech.shield = 0; const B = playerRig.frame, gaps = [];
        damagePlayer(1e5, mech.pos.clone(), f, new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), null, 'bullet');
        for (let i = 0, on = 0; i < 119 && mech.wreckTimer > 0; i++) { __step(1); on = mech.isGrounded ? on + 1 : 0; if (on > 24) gaps.push(getFrameFloorGap(B, mech.pos.y)); }
        gaps.sort((p, q) => p - q); res.push({ f, tier: mech.blow ? (mech.blow.slide ? 'slide' : 'roll') : 'weak', n: gaps.length, mid: +(gaps[gaps.length >> 1] || 0).toFixed(3), hi: +(gaps[Math.floor(gaps.length * 0.9)] || 0).toFixed(3), lo: +(gaps[Math.floor(gaps.length * 0.1)] || 0).toFixed(3) });
      }
      return res;
    }).catch((x) => [{ err: String(x.stack || x) }]);
    check('撃破の動き: 坂・瓦礫のあるマップでも、見えている地面から浮かず、深く埋まらない', city.length === 6 && city.every((q) => q.n > 10 && q.hi < 0.12 && q.mid < 0.05 && q.lo > -0.25), city);
    check('撃破の動き: 爆発までの時間は変わらない・ページ例外なし', all.length === 12 && all.every((q) => q.n >= 118 && q.n <= 121) && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 133. 撃破の動きの、地面への衝撃と摩擦: どの倒れ方でも、体が床に触れている所から出る ---
  if (want('133')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true; createObstacle(60, 69, 10, 8, 2);
      const land = spawnLandingImpact, spark = spawnFrictionSparkParticle; let q = null, M = null;
      spawnLandingImpact = function (x, y, z, fall) { if (q && Math.hypot(x - M.pos.x, z - M.pos.z) < 4) q.hits.push([q.n, Math.round(fall)]); return land.apply(null, arguments); };
      spawnFrictionSparkParticle = function (x, y, z) { if (q && M.isDestroyed && Math.hypot(x - M.pos.x, z - M.pos.z) < 5) { q.sparks++; q.far = Math.max(q.far, Math.hypot(x - M.pos.x, z - M.pos.z)); } return spark.apply(null, arguments); };
      const kill = (who, f, x, pre) => {
        for (let i = 0; i < 900 && (mech.isDestroyed || !e.alive); i++) __step(1);
        for (const m of [mech, e.mech]) { m.blow = m.melee = m.vault = null; m.blowEndTick = undefined; m.dropLocked = m.catapultSkid = false; m.vel.set(0, 0, 0); m.isGrounded = true; m.yaw = 0; m.state = 'IDLE'; }
        const me = who === mech, m = M = me ? mech : e.mech, d = new THREE.Vector3(0, 0, 1), H = () => (me ? mech.wreckTimer : e.wreckTimer);
        m.pos.set(x, 0, 60); (me ? e.mech : mech).pos.set(-90, 0, 90); resetLockState(null); __step(40); if (pre) pre(m); m.shield = 0;
        if (me) damagePlayer(1e5, m.pos.clone(), f, d, null, 'bullet'); else damageEnemy(e, 1e5, m.pos.clone(), undefined, f, d, 'bullet');
        const z0 = m.pos.z; q = { hits: [], sparks: 0, far: 0, n: 0 }; for (; q.n < 300; q.n++) { __step(1); if (!(H() > 0)) break; }
        const p = q; q = null; p.far = +p.far.toFixed(2); p.d = +Math.abs(m.pos.z - z0).toFixed(1); p.v = +Math.hypot(m.vel.x, m.vel.z).toFixed(1); return p;
      };
      for (const [k, who] of [['me', mech], ['rival', e]]) out[k] = { weak: kill(who, 1, 0), push: kill(who, 1, 0, (m) => m.vel.set(0, 0, 16)), air: kill(who, 3, 0, (m) => { m.pos.y = 10; m.isGrounded = false; __step(2); }), slide: kill(who, 8, 0), roll: kill(who, 30, 0), wall: kill(who, 8, 60) };
      spawnLandingImpact = land; spawnFrictionSparkParticle = spark; return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const two = r.err ? [] : [r.me, r.rival];
    check('撃破の動き: どの倒れ方でも、床に当たったときに着地と同じ衝撃が出る（空中からは落ちる速さに応じて強い）', two.length === 2 && two.every((q) => Object.values(q).every((k) => k.hits.length >= 1) && q.air.hits[0][1] > q.weak.hits[0][1] + 5 && q.slide.hits.length >= 3 && q.roll.hits.length >= 4), r);
    check('撃破の動き: 床を滑るあいだ、体の触れている所から摩擦の火花が出て、摩擦で減速する', two.length === 2 && two.every((q) => q.push.sparks > 20 && q.slide.sparks > 60 && q.roll.sparks > 40 && q.roll.far > 0.6 && q.push.v < 5 && q.push.d > 8 && q.weak.v < 0.1) && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 138. 横の遮蔽物の乗り越え（11l-vault.js）: カバー中に遮蔽物の側へ左右フリックすると、越えて横ダッシュが続く ---
  if (want('138')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech), H = Math.PI / 2; e.netControlled = true;
      const c = obstacles.filter((o) => o.isWaistHigh)[0], far = () => { e.mech.pos.set(-60, 0, 90); e.mech.vel.set(0, 0, 0); };
      const put = (m, yaw) => { m.vel.set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.vault = m.melee = null; m.state = 'IDLE'; m.stateTimer = 0; m.yaw = yaw; m.pitch = 0; m.boostGauge = 100; m.aim.pendingYaw = 0; m.pos.set(c.x, 0, c.z + c.halfD + MECH_RADIUS + 0.05); m.isGrounded = true; m.commands.length = 0; __step(20); return isCoverActive(m); };
      // 遮蔽物は −z 側。yaw が +90度なら右、−90度なら左に見える
      const go = (m, rig, dx, during = null) => {
        const g0 = m.boostGauge, y0 = m.yaw, q = { climb: 0, inside: 0, jump: 0, top: 0, pose: 0, turn: 0, slide: 0 }; queueMechCommand(m, { type: 'FLICK', dx, dy: 0 }); let p = m.pos.clone();
        for (let i = 0; i < 45; i++) { __step(1); if (during) during(i); if (isMechVaultClimbing(m)) q.climb++; if (m.state === 'SLIDE') q.slide++;
          if (m.pos.y < c.topY - 0.02 && Math.abs(m.pos.z - c.z) < c.halfD + 0.3 && Math.abs(m.pos.x - c.x) < c.halfW + 0.3) q.inside++;
          q.jump = Math.max(q.jump, m.pos.distanceTo(p)); p = m.pos.clone(); q.top = Math.max(q.top, m.pos.y); q.pose = Math.max(q.pose, rig.frame.mo.vw || 0); q.turn = Math.max(q.turn, Math.cos(rig.frame.mo.yaw)); if (i === 22) q.v = Math.round(-m.vel.z); }
        q.z = +(m.pos.z - c.z).toFixed(1); q.used = Math.round(g0 - m.boostGauge); q.yaw = Math.abs(wrapAngle(m.yaw - y0)); q.vault = m.vault; return q;
      };
      far(); resetLockState(null); lockSystem.manualUnlockCooldown = 999;
      out.cov = [put(mech, H)]; out.right = go(mech, playerRig, 90); out.cov.push(put(mech, -H)); out.left = go(mech, playerRig, -90);
      const plain = (yaw, dx) => { put(mech, yaw); const z0 = mech.pos.z; queueMechCommand(mech, { type: 'FLICK', dx, dy: 0 }); __step(3); return [Boolean(mech.vault), mech.state, Math.abs(mech.pos.z - z0) < 3]; };
      out.away = plain(H, -90); out.along = plain(0, 90); out.skew = plain(0.7, 90);      // 反対側へ・壁に沿って・斜め（視点が壁の正面から40度）: ふだんの横スライド
      put(mech, H); out.next = go(mech, playerRig, 90, (i) => { if (i === 4) queueMechCommand(mech, { type: 'TAP' }); }); out.nextX = +(mech.pos.x - c.x).toFixed(1);      // 登りのあいだのタップは飛び出しで効く
      put(mech, H); const roof = { ...c, baseY: c.topY + 1, topY: c.topY + 3, isWaistHigh: false, passUnder: true }; obstacles.push(roof); out.roof = getSideVaultPlan(mech, 1); obstacles.pop(); out.noRoof = Boolean(getSideVaultPlan(mech, 1));
      far(); mech.pos.set(60, 0, 60); __step(2); out.cov.push(put(e.mech, H)); out.rival = go(e.mech, e.rig, 90);
      const v = new DataView(new ArrayBuffer(NET_MECH_BYTES)); put(e.mech, H); queueMechCommand(e.mech, { type: 'FLICK', dx: 90, dy: 0 }); __step(3); netWriteMech(v, 0, e.mech, 500, 0); const s = netReadMech(v, 0); e.mech.vault = null; e.mech.netPrevVis = 0; netApplyOpponentVisual(e.mech, s); out.net = e.mech.vault && [e.mech.vault.mirror, Boolean(e.mech.vault.back), e.mech.vault.side]; e.mech.netMirror = false; e.mech.vault = null;
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const ok = (q) => q.climb >= 12 && q.climb <= 18 && q.inside === 0 && q.jump < 0.7 && q.top < 3.6 && q.pose > 0.9 && q.turn > 0.8 && q.slide > 15 && q.z < -5 && q.v > 10 && q.yaw < 0.02 && q.vault === null;
    check('横の遮蔽物: 遮蔽物の側への左右フリックで越え、横スライドが続く（ライバル機でも）。視点は回らず、体は入らず、位置は飛ばない', !r.err && r.cov.every(Boolean) && ok(r.right) && ok(r.left) && ok(r.rival), r);
    check('横の遮蔽物: 反対側・壁に沿った・斜めのフリックは、ふだんの横スライド。頭上がふさがっていれば越えない', !r.err && [r.away, r.along, r.skew].every((q) => !q[0] && q[1] === 'SLIDE') && r.roof === null && r.noRoof, r);
    check('横の遮蔽物: 登りのあいだのタップは飛び出しで効く。対人VS の相手にも横の姿勢が届く。ページ例外なし', !r.err && r.nextX < -3 && r.next.inside === 0 && r.net && r.net[0] && !r.net[1] && r.net[2] === 1 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 140. 長押しですぐ開く盾と、近接ガード（11i-shield-guard.js） ---
  if (want('140')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const put = (m, z, yaw) => { m.pos.set(60, 0, z); m.vel.set(0, 0, 0); m.yaw = yaw; m.pitch = 0; m.dropLocked = m.catapultSkid = false; m.isGrounded = true; m.blow = m.melee = null; m.blowEndTick = undefined; m.state = 'IDLE'; m.stateTimer = 0; m.shield = m.shieldMax; m.shieldPulse = 0; m.boostGauge = 100; m.commands.length = 0; exitStableBurstMode(m); };
      const hold = (m) => queueMechCommand(m, { type: 'RETRO', initial: true });
      const reset = (gap = 14, yaw = Math.PI) => { put(mech, 40, 0); put(e.mech, 40 - gap, yaw); mech.hp = mech.maxHp; e.hp = e.maxHp; for (const l of [mech.lock.left, e.mech.lock.left]) Object.assign(l, createArmLockState()); resetLockState(e); __step(20); };
      // 滑っている最中の長押しでも、その刻みから盾が開いて効く。離せば閉じる
      reset(40); mech.vel.set(18, 0, 0); hold(mech); __step(1); out.slide = [isShieldGuardUp(mech), mech.stableBurst.phase, getShieldGuard(mech, new THREE.Vector3(0, 0, 1)), Math.hypot(mech.vel.x, mech.vel.z) > 10]; __step(2); out.seen = Boolean(mech.shieldFx.guard && mech.shieldFx.guard.mesh.visible); __step(20); out.off = isShieldGuardUp(mech);
      reset(40); let t = 0; for (; t < 120 && mech.stableBurst.phase !== 'ANCHORED'; t++) { hold(mech); __step(1); if (!isShieldGuardUp(mech)) out.gap = t; } out.anchored = t; __step(30); out.stay = isShieldGuardUp(mech);
      reset(40); hold(mech); __step(1); queueMechCommand(mech, { type: 'FLICK', dx: 90, dy: 0 }); __step(1); out.flick = isShieldGuardUp(mech);
      reset(40); mech.pos.y = 15; mech.isGrounded = false; hold(mech); __step(1); out.air = isShieldGuardUp(mech) || isMeleeGuarded(playerAsTarget, new THREE.Vector3(0, 0, 1)); for (let i = 0; i < 200 && !mech.isGrounded; i++) { hold(mech); __step(1); if (!mech.isGrounded && isShieldGuardUp(mech)) out.air = true; } hold(mech); __step(1); out.landed = isShieldGuardUp(mech); for (let i = 0; i < 8; i++) { hold(mech); __step(1); } { const g = mech.shieldFx.guard.mesh.geometry; g.computeBoundingBox(); out.open = g.boundingBox.max.y > 1.9 && g.boundingBox.max.x > 1.9; }      // 0.15 秒で開ききる
      e.netControlled = false; e.mech.retroHoldTick = simTick; updateStableBurstMode(1 / 60, e.mech); out.ai = isShieldGuardUp(e.mech); e.netControlled = true; e.mech.guardHold = false;
      // 斬り込む: att → def。guard: 盾を開いているか、turn: 受ける側の向き
      const slash = (att, def, w, guard, turn = 0) => {
        reset(); const A = att === 'me' ? mech : e.mech, D = def === 'me' ? mech : e.mech; if (turn) { D.yaw += turn; if (D === mech) resetLockState(null); }
        A.equippedArms.LEFT = w; if (guard) { enterStableBurstMode(D); D.stableBurst.phase = guard; if (guard === 'NONE') { D.stableBurst.phase = 'NONE'; } }
        const hp = () => (D === mech ? mech.hp : e.hp), h0 = hp(), ah = A === mech ? () => mech.hp : () => e.hp, a0 = ah(), p0 = D.pos.clone();
        A.lock.lockedTarget = A === mech ? e : playerAsTarget; beginArmMelee(A, 'LEFT', A === mech ? e : playerAsTarget);
        const q = { blown: false, dBlown: false }; let at = null;
        for (let i = 0; i < 150; i++) { if (guard === 'NONE') hold(D); __step(1); if (A.blow && !at) { at = A.pos.clone(); q.shield = D.shield; q.v = Math.round(Math.hypot(A.vel.x, A.vel.z)); } q.blown = q.blown || Boolean(A.blow); q.dBlown = q.dBlown || Boolean(D.blow); if (at) q.far = Math.max(q.far || 0, +A.pos.distanceTo(at).toFixed(1)); }
        q.dmg = Math.round(h0 - hp()); q.self = Math.round(a0 - ah()); q.moved = +D.pos.distanceTo(p0).toFixed(1); q.phase = D.stableBurst.phase; return q;
      };
      out.bl = slash('rival', 'me', 'BL', 'ANCHORED'); out.pb = slash('rival', 'me', 'PB', 'DEPLOYING'); out.early = slash('rival', 'me', 'BL', 'NONE'); out.mine = slash('me', 'rival', 'BL', 'ANCHORED');
      out.plain = slash('rival', 'me', 'BL', null);
      // シールドが無ければ受け止められない
      reset(); enterStableBurstMode(mech); mech.shield = 0; out.empty = isMeleeGuarded(playerAsTarget, new THREE.Vector3(0, 0, 1)); mech.shield = 1; out.one = isMeleeGuarded(playerAsTarget, new THREE.Vector3(0, 0, 1));
      // 弾で割れても専用の破裂: 正面の相手だけを、ダメージ無しで吹き飛ばす。全周のパルスは出ない。盾の無いときは今までのパルス
      const burst = (gap, side, guard = true) => {
        reset(gap); e.mech.pos.set(60 + (side ? gap : 0), 0, side ? 40 : 40 - gap); mech.yaw = 0; if (guard) { enterStableBurstMode(mech); __step(3); mech.stableBurst.phase = 'ANCHORED'; } mech.shield = 5;
        const s0 = e.mech.shield, h0 = e.hp, p0 = e.mech.pos.clone(); damagePlayer(100, null, 0, new THREE.Vector3(0, 0, 1), null, 'bullet'); __step(1);
        const q = { shield: mech.shield, blown: Boolean(e.mech.blow), pulse: mech.shieldFx.pulse >= 0, shards: Boolean(mech.shieldFx.guard && mech.shieldFx.guard.shards && mech.shieldFx.guard.shards.t >= 0), plate: Boolean(mech.shieldFx.ball.visible || (mech.shieldFx.guard && mech.shieldFx.guard.mesh.visible)) };
        __step(60); q.far = +e.mech.pos.distanceTo(p0).toFixed(1); q.dmg = [s0 - e.mech.shield, h0 - e.hp].join(); q.gone = !(q.shards && mech.shieldFx.guard.shards.mesh.visible); return q;
      };
      out.burst = burst(6); out.away = burst(14); out.beside = burst(4, true); out.normal = burst(4, false, false);
      out.back = slash('rival', 'me', 'BL', 'ANCHORED', Math.PI);
      // 対人VS: モードに入る前の盾も相手の端末に届く
      reset(40); hold(e.mech); __step(1); const v = new DataView(new ArrayBuffer(NET_MECH_BYTES)); netWriteMech(v, 0, e.mech, 500, 0); const s = netReadMech(v, 0); e.mech.guardHold = false; netApplyOpponentVisual(e.mech, s); out.net = [e.mech.guardHold, e.mech.stableBurst.phase, isShieldGuardUp(e.mech)]; e.mech.netMirror = false;
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const ok = (q) => q.blown && !q.dBlown && q.shield === 0 && q.dmg === 0 && q.v >= 20 && q.far > 10 && q.moved < 0.5;
    check('盾の展開: 長押しが成立した刻みから、滑っていても正面の盾が開いて効き、固定まで途切れない。離す・フリックで閉じる。宙では開かず（近接ガードも不可）、着地した瞬間に開く', !r.err && r.slide.join() === 'true,NONE,FRONT,true' && r.seen && !r.off && r.gap === undefined && r.anchored < 40 && r.stay && !r.flick && !r.air && r.landed && r.open && !r.ai, r);
    check('近接ガード: 正面からの斬撃・杭は、シールドが割れる代わりにアーマー無傷で、相手を弾き飛ばす（打ち込み中・長押し直後・相手側でも）', !r.err && [r.bl, r.pb, r.early, r.mine].every(ok), r);
    check('正面シールドの破裂: 弾で割れても、正面の近くの相手だけがダメージ無しで吹き飛ぶ。破片が散り、青いパルスは出ない。全周のシールドなら今までどおり', !r.err && r.burst.shield === 0 && r.burst.blown && r.burst.dmg === '0,0' && r.burst.far > 10 && r.burst.shards && !r.burst.pulse && !r.burst.plate && r.burst.gone && [r.away, r.beside].every((q) => !q.blown && q.dmg === '0,0' && q.shards) && r.normal.pulse && !r.normal.shards && r.normal.dmg === '100,0', r);
    check('近接ガード: 盾なし・背後・シールド切れでは防げない。対人VS の相手にも盾が届く。ページ例外なし', !r.err && r.plain.dmg > 0 && !r.plain.blown && r.back.dmg > 0 && !r.back.blown && !r.empty && r.one && r.net.join() === 'true,NONE,true' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 147. 撃破されてからのカメラ: 自機 → 撃破者にフォーカスし、スワイプでまわりを回せる（15c-respawn-view.js） ---
  if (want('147')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true; e.hp = e.maxHp = 1e6;
      const ev = (t, x, y) => threeCanvas.dispatchEvent(new PointerEvent(t, { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, buttons: t === 'pointerup' ? 0 : 1 }));
      const swipe = (dx, dy, n = 10, up = true) => { ev('pointerdown', 200, 420); for (let i = 1; i <= n; i++) { ev('pointermove', 200 + dx * i / n, 420 + dy * i / n); __step(1); } if (up) ev('pointerup', 200 + dx, 420 + dy); __step(12); };
      // 描くときのカメラ: 位置・向き・目標が画面のどこに映るか
      const look = (pos, up) => { applyRespawnCameraBeforeRender(); camera.updateMatrixWorld(); const v = pos.clone(); v.y += up; const d = camera.position.distanceTo(v), f = camera.getWorldDirection(new THREE.Vector3()), c = camera.position.clone(); v.project(camera); restoreRespawnCameraAfterRender(); return { x: +v.x.toFixed(2), y: +v.y.toFixed(2), front: v.z < 1, d: +d.toFixed(1), az: Math.atan2(-f.x, -f.z), el: Math.asin(f.y), p: c, f }; };
      const cmds = []; const q0 = queueMechCommand; queueMechCommand = (m, c) => { if (m === mech) cmds.push(c.type); return q0(m, c); };
      const die = (killer, f = 30) => { mech.pos.set(0, 0, 60); mech.vel.set(0, 0, 0); mech.yaw = 0; mech.dropLocked = mech.catapultSkid = false; mech.isGrounded = true; e.mech.pos.set(12, 0, 30); e.mech.vel.set(0, 0, 0); __step(30); const c0 = camera.position.clone(), f0 = camera.getWorldDirection(new THREE.Vector3()); mech.shield = 0; damagePlayer(1e5, e.mech.pos.clone(), f, new THREE.Vector3(1, 0, 0), killer ? { mech: e.mech, weapon: 'AR' } : null, 'bullet'); __step(1); const L = look(mech.pos, 1.5); return { jump: +L.p.distanceTo(c0).toFixed(2), turn: +L.f.angleTo(f0).toFixed(3) }; };
      out.start = die(true); __step(40); out.own = look(mech.pos, 1.5);
      const yaw0 = mech.yaw; cmds.length = 0; let a = look(mech.pos, 1.5); swipe(120, 0); let b = look(mech.pos, 1.5); out.turn = +wrapAngle(b.az - a.az).toFixed(2); out.ownAfter = b; swipe(0, 160); out.tilt = +(look(mech.pos, 1.5).el - b.el).toFixed(2); out.low = look(mech.pos, 1.5).p.y;
      out.cmds = cmds.slice(); out.yawKept = Math.abs(mech.yaw - yaw0) < 1e-6; swipe(0, -2000); out.under = look(mech.pos, 1.5).p.y; swipe(0, 4000); out.over = look(mech.pos, 1.5).el;
      // キルカメラ: 始めは決まった見せ方。回すとそこから回り、撃破者を追い続ける
      for (let i = 0; i < 300 && !isKillerCam(); i++) __step(1);
      const up = respawnView.lookUp, k = getKillerCamView(), kp = k.pos.clone(); let L = look(e.mech.pos, up); out.kill = { same: +L.p.distanceTo(kp).toFixed(3), band: +(L.y - respawnView.band.ndcY).toFixed(2), x: L.x };
      __step(20); a = look(e.mech.pos, up); ev('pointerdown', 200, 420); ev('pointermove', 201, 420); __step(1); b = look(e.mech.pos, up); out.kjump = +a.p.distanceTo(b.p).toFixed(2); ev('pointerup', 201, 420);
      swipe(-150, 0); L = look(e.mech.pos, up); out.kturn = +wrapAngle(L.az - a.az).toFixed(2); out.kx = L.x; const az = L.az; e.mech.yaw += 1.5; e.mech.pos.x += 3; __step(40); L = look(e.mech.pos, up); out.keep = +Math.abs(wrapAngle(L.az - az)).toFixed(3); out.kx2 = L.x;
      // 指を離さずに再出撃: タップ・長押しは出ず、続きは視点のスワイプ
      cmds.length = 0; ev('pointerdown', 200, 420); for (let i = 0; i < 400 && mech.isDestroyed; i++) __step(1); __step(60); out.hold = cmds.filter((c) => c !== 'AIM'); out.mode = input.mode; out.cam = getRespawnCamView(); ev('pointerup', 200, 420); __step(5); out.up = cmds.filter((c) => c !== 'AIM');
      // メサイア以外に撃破された: 再出撃まで自機
      for (let i = 0; i < 200; i++) __step(1);
      die(false, 0); __step(210); out.plain = [isRespawnScreenShown(), isKillerCam(), look(mech.pos, 1.5).x, look(mech.pos, 1.5).y]; a = look(mech.pos, 1.5); swipe(120, 0); out.plainTurn = +wrapAngle(look(mech.pos, 1.5).az - a.az).toFixed(2);
      queueMechCommand = q0; return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const mid = (q) => q.front && Math.abs(q.x) < 0.2 && Math.abs(q.y) < 0.12;
    check('撃破のカメラ: 撃破された瞬間に画面が飛ばず、吹き飛ぶ自機を真ん中にとらえる', !r.err && r.start.jump < 0.6 && r.start.turn < 0.1 && mid(r.own), r);
    check('撃破のカメラ: スワイプで自機のまわりを回る（機体の操作にはならない）。地面の下へ行かず、真上を越えない', !r.err && r.turn < -0.2 && mid(r.ownAfter) && r.tilt < -0.15 && r.cmds.length === 0 && r.yawKept && r.under >= 0.45 && r.over > -1.4 && r.over < -1.2, r);
    check('キルカメラ: 始めの見え方は今までどおり。スワイプで飛ばずに回り始め、撃破者を追い続ける', !r.err && r.kill.same < 0.01 && Math.abs(r.kill.band) < 0.1 && r.kjump < 0.4 && r.kturn > 0.25 && Math.abs(r.kx) < 0.15 && r.keep < 0.05 && Math.abs(r.kx2) < 0.2, r);
    check('撃破のカメラ: 指を離さず再出撃しても誤操作しない。メサイア以外に撃破されたら再出撃まで自機。ページ例外なし', !r.err && r.hold.length === 0 && r.up.length === 0 && r.mode === 'SWIPE' && r.cam === null && r.plain[0] && !r.plain[1] && Math.abs(r.plain[2]) < 0.12 && Math.abs(r.plain[3]) < 0.12 && Math.abs(r.plainTurn) > 0.2 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 156. 撃破の動きの IK（05f の conformWreckBody）: 倒れた体が地面の傾きに寝て、胴・腕・脚が地面に着く ---
  if (want('156')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'VOXEL_CITY' });
    const r = await page.evaluate(() => {
      renderer.render = () => {}; const H = getVisibleGroundHeightAt, rnd = (i) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); }, spots = [], out = {};
      for (let i = 0; i < 90000 && spots.length < 6; i++) { const x = (rnd(i) - 0.5) * 300, z = (rnd(i + 9e5) - 0.5) * 300, s = Math.hypot(H(x + 1.5, z) - H(x - 1.5, z), H(x, z + 1.5) - H(x, z - 1.5)) / 3;
        if (s > 0.2 && s < 0.4 && obstacles.every((o) => Math.abs(x - o.x) > o.halfW + 7 || Math.abs(z - o.z) > o.halfD + 7) && spots.every((q) => Math.hypot(q[0] - x, q[1] - z) > 20)) spots.push([x, z]); }
      startMode('DUEL', { seed: 44 }); __step(3); autoFire = false; enemyAttackEnabled = false; const e = enemies.find((u) => u.mech), m = mech; e.netControlled = true;
      const mid = (a) => { a.sort((x, y) => x - y); return +(a[a.length >> 1] === undefined ? 9 : a[a.length >> 1]).toFixed(3); };
      for (const [k, f, rel] of [['back', 8, 0], ['front', 8, Math.PI], ['roll', 30, 0]]) {
        const q = { trunk: [], leg: [], arm: [], sink: 0, tilt: 0, nan: 0, n: 0 }; let n0 = 0;
        for (const [x, z] of spots.slice(k === 'front' ? 2 : 0, k === 'front' ? 6 : 4)) {
          for (let i = 0; i < 900 && (m.isDestroyed || !e.alive); i++) __step(1);
          for (const u of [m, e.mech]) { u.blow = u.melee = u.vault = null; u.blowEndTick = undefined; u.dropLocked = u.catapultSkid = false; u.isGrounded = true; u.state = 'IDLE'; }
          for (let j = 0; j < 2; j++) { m.pos.set(x, getFootprintGroundHeightAt(x, z, 1.15) + 0.02, z); m.yaw = 1; m.vel.set(0, 0, 0); e.mech.pos.set(x + 60, 60, z); resetLockState(null); __step(20); }
          m.shield = 0; damagePlayer(1e5, m.pos.clone(), f, new THREE.Vector3(Math.sin(1 + rel), 0, Math.cos(1 + rel)), null, 'bullet'); const B = playerRig.frame; let on = 0;
          for (let i = 1; i < 119; i++) { __step(1); on = m.isGrounded ? on + 1 : 0; const tu = B.mo.tum; if (!Number.isFinite(B.node.pelvis.matrixWorld.elements[13])) q.nan++; if (on < 25 || i < 95 || !tu || m.blow.wall) continue;
            const G = getWreckGroups(B); setWreckFloor(m); q.n++; q.trunk.push(getWreckGap(G.trunk)); for (const s of ['l', 'r']) { q.leg.push(getWreckGap(G['thigh_' + s])); q.arm.push(getWreckGap(G['upperarm_' + s])); }
            q.sink = Math.min(q.sink, +getFrameFloorGap(B, m.pos.y).toFixed(2)); q.tilt = Math.max(q.tilt, +Math.hypot(tu.sx, tu.sz).toFixed(2)); }
        }
        out[k] = { ...q, trunk: mid(q.trunk), leg: mid(q.leg), arm: mid(q.arm) };
      }
      // 再出撃で立った姿勢に戻る
      for (let i = 0; i < 900 && m.isDestroyed; i++) __step(1); __step(200); const mo = playerRig.frame.mo; out.back2 = !mo.tum && !mo.p.some(Number.isNaN);
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const ok = !r.err;
    check('撃破の IK: 起伏の上で倒れると、体が傾きに沿って寝て、胴・腕・脚が地面に着く（以前は胴が約0.5m、腕が約1m 浮いていた）', ok && [r.back, r.front].every((q) => q.n > 20 && q.trunk < 0.08 && q.leg < 0.1 && q.arm < 0.45 && q.tilt > 0.05), r);
    check('撃破の IK: 転がる動きでも深く埋まらず、姿勢が壊れない。再出撃で元に戻る', ok && [r.back, r.front, r.roll].every((q) => q.sink > -0.15 && q.nan === 0) && r.back2 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 160. 角撃ちカバー（11m-corner-cover.js）: 背の高い遮蔽物の角の近くだけで発動し、腕の銃だけを角の外から撃てる ---
  if (want('160')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      renderer.render = () => {}; startMode('DUEL', { seed: 43 }); __step(3); enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech), o = obstacles.find((q) => q.x === 14 && q.z === -26), out = {}; e.netControlled = true;
      const run = (n, dir) => { for (let i = 0; i < n; i++) { e.mech.pos.set(o.x + dir * 4, 0, -62); e.pos.copy(e.mech.pos); e.mech.vel.set(0, 0, 0); e.mech.hp = e.hp = 1e6; __step(1); } };
      const put = (dir, inside, yaw = 0, arms = ['AR', 'AR'], w = o) => {
        exitCoverState(mech); autoFire = false; resetLockState(null); mech.pos.set(w.x, 0, w.z + w.halfD + 12); equippedArms.LEFT = arms[0]; equippedArms.RIGHT = arms[1]; run(40, dir);
        mech.pos.set(w.x + dir * (w.halfW - inside), 0, w.z + w.halfD + MECH_RADIUS + 0.05); mech.vel.set(0, 0, 0); mech.yaw = yaw; mech.state = 'IDLE'; run(60, dir);
        const q = mech.cover.corner; return { on: mech.cover.active, side: q ? q.ox : 0, inside: q ? +getCornerInside(mech).toFixed(2) : null, x: mech.pos.x };
      };
      const shoot = (dir, n = 400) => {
        const hits = { LEFT: 0, RIGHT: 0 }, wall = { n: 0 }, f = fireArmShot; let muzzle = 9;
        fireArmShot = (k, w, tg, sh, ...z) => { f(k, w, tg, sh, ...z); if (sh === undefined || sh === mech) { hits[k]++; const p = getArmMuzzleWorldPos(k); if (isCornerArm(mech, k)) muzzle = Math.min(muzzle, (p.x - o.x) * dir - o.halfW); } };
        const h0 = 1e6; let dmg = 0; autoFire = true;
        for (let i = 0; i < n; i++) { run(1, dir); if (e.hp < h0) dmg++; }
        fireArmShot = f; autoFire = false; return { L: hits.LEFT, R: hits.RIGHT, muzzle: +muzzle.toFixed(2), dmg, on: isCornerCover(mech), wall: wall.n };
      };
      out.right = put(1, 2.6); out.rightShot = shoot(1); out.rightAfter = +getCornerInside(mech).toFixed(2); out.shR = +springCam.currentShoulder.toFixed(2);
      out.left = put(-1, 2.6); out.leftShot = shoot(-1); out.shL = +springCam.currentShoulder.toFixed(2);
      out.gun = put(1, 2.6, 0, ['AR', 'PB']); out.gunShot = shoot(1, 300);
      out.back = put(1, 2.6, 0, ['ATR', 'PB']); out.backShot = shoot(1, 300);
      out.away = put(1, 2.6, Math.PI);           // 壁に背を向けている
      const wide = createObstacle(60, 30, 20, 9, 4) || obstacles[obstacles.length - 1]; out.far = put(1, 10, 0, ['AR', 'AR'], wide); out.near = put(1, 3.2, 0, ['AR', 'AR'], wide);
      const next = createObstacle(74, 30, 8, 9, 4) || obstacles[obstacles.length - 1]; out.joined = put(1, 2, 0, ['AR', 'AR'], wide);      // 隣の建物とつながっている
      // 抜けられる（横へのフリック）
      put(1, 2); queueMechCommand(mech, { type: 'FLICK', dx: 80, dy: 0, dirX: 1, dirY: 0, sign: 1 }); mech.state = 'IDLE'; const x0 = mech.pos.x; mech.vel.x = 14; mech.state = 'SLIDE'; run(30, 1); out.leave = { on: mech.cover.active, moved: +(mech.pos.x - x0).toFixed(1) };
      // 腰高の遮蔽物では、これまでどおりのカバー
      const low = obstacles.find((q) => q.isWaistHigh && q.halfW > 1.2); put(1, 0.8, 0, ['AR', 'AR'], low); out.low = { on: mech.cover.active, corner: !!mech.cover.corner, thru: !!getCoverIgnoreObstacle(mech) };
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const ok = !r.err && r.right.on && r.right.side === 1 && r.left.on && r.left.side === -1 && [r.right, r.left].every((q) => Math.abs(q.inside - 1.9) < 0.1) && Math.abs(r.rightAfter - 1.9) < 0.1;
    check('角撃ち: 高い遮蔽物の角の近くで発動し、角の陰に寄って止まる（左右とも）', ok, JSON.stringify(r.err || [r.right, r.left, r.rightAfter]));
    if (!r.err) {
      check('角撃ち: 左右どちらの腕の銃も、角の外から撃って当たる', [r.rightShot, r.leftShot].every((q) => q.L > 0 && q.R > 0 && q.muzzle > 0.3 && q.dmg > 0 && q.on), JSON.stringify([r.rightShot, r.leftShot]));
      check('角撃ち: 近接武器と背部の武器は撃たない', r.gunShot.L > 0 && r.gunShot.R === 0 && r.backShot.L === 0 && r.backShot.R === 0, JSON.stringify([r.gunShot, r.backShot]));
      check('角撃ち: 角から遠い・背を向けている・隣とつながっている所では発動しない', !r.away.side && !r.far.on && r.near.side === 1 && r.joined.side !== 1, JSON.stringify([r.away, r.far, r.near, r.joined]));
      check('角撃ち: 横へ動くと抜ける。腰高のカバーは変わらない。カメラは左右対称', !r.leave.on && r.leave.moved > 3 && r.low.on && !r.low.corner && r.low.thru && Math.abs(r.shR + r.shL) < 0.4 && r.shR > 3, JSON.stringify([r.leave, r.low, r.shR, r.shL]));
    }
    check('角撃ち: コンソールエラーなし', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
  // --- 161. 角からの前ダッシュ（11m の startCornerDash）: 角撃ちカバー中のタップで、角の外へ抜けてから向いている方向へ前ダッシュ ---
  if (want('161')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      renderer.render = () => {}; startMode('DUEL', { seed: 43 }); __step(3); enemyAttackEnabled = false; autoFire = false;
      const e = enemies.find((u) => u.mech), o = obstacles.find((q) => q.x === 14 && q.z === -26); e.netControlled = true;
      const go = (dir, yaw, opt = {}) => {
        const hold = () => { e.mech.pos.set(o.x + (opt.near ? dir * 5 : 0), 0, opt.near ? -40 : -75); e.pos.copy(e.mech.pos); e.mech.vel.set(0, 0, 0); };
        exitCoverState(mech); resetLockState(null); equippedArms.LEFT = opt.blade ? 'BL' : 'AR'; mech.pos.set(o.x, 0, o.z + 16); for (let i = 0; i < 90; i++) { hold(); __step(1); }
        mech.pos.set(o.x + dir * 1.2, 0, o.z + o.halfD + MECH_RADIUS + 0.05); mech.vel.set(0, 0, 0); mech.yaw = 0; mech.state = 'IDLE'; for (let i = 0; i < 60; i++) { hold(); __step(1); }
        if (!opt.near) mech.yaw = yaw; else for (let i = 0; i < 90 && !(lockSystem.lockedTarget && getReadyMeleeArm(mech)); i++) { hold(); __step(1); }
        const was = isCornerCover(mech), guide = getVaultWays().join(), blade = Boolean(getReadyMeleeArm(mech)), g0 = mech.boostGauge; let out = null, boost = null, cost = 0; const y0 = mech.yaw;
        queueMechCommand(mech, { type: 'TAP' });
        for (let i = 1; i <= 45; i++) { hold(); __step(1); if (i === 1) cost = g0 - mech.boostGauge; if (out === null && (mech.pos.x - o.x) * dir > o.halfW + MECH_RADIUS) out = i; if (boost === null && mech.state === 'BOOST') { boost = i; } if (boost === i) var a = Math.atan2(-mech.vel.x, -mech.vel.z); }
        return { was, guide, after: getVaultWays().join(), blade, melee: Boolean(mech.melee), out, boost, cost: +cost.toFixed(1), turn: +Math.abs(wrapAngle(a - y0)).toFixed(2), z: +(mech.pos.z - o.z).toFixed(1), left: Boolean(mech.cornerDash), cover: mech.cover.active };
      };
      const out = { r: go(1, 0), l: go(-1, 0), rOut: go(1, -0.5), rIn: go(1, 0.4), blade: go(1, 0, { near: true, blade: true }) };
      const wall = createObstacle(o.x + o.halfW + 4, o.z + o.halfD + 2, 3, 9, 8) || obstacles[obstacles.length - 1]; out.blocked = go(1, 0); return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    check('角からの前ダッシュ: 0.2秒以内に角の外へ抜け、向いている方向へ前ダッシュして壁の向こうへ進む', !r.err && [r.r, r.l, r.rOut, r.rIn].every((q) => q.was && q.out && q.out <= 12 && q.boost && q.boost <= 12 && q.turn < 0.85 && q.z < 0 && !q.left && !q.cover), JSON.stringify(r));
    if (!r.err) check('角からの前ダッシュ: 消費は前ダッシュ1回分。斬れる相手がいても飛び出しが先。外がふさがっていれば飛び出さない', Math.abs(r.r.cost - 16) < 2 && r.blade.was && r.blade.blade && !r.blade.melee && r.blade.boost <= 12 && !r.blocked.left && (r.blocked.out === null), JSON.stringify([r.r.cost, r.blade, r.blocked]));
    if (!r.err) check('角からの前ダッシュ: 飛び出せるときだけ案内（TAP 飛び出す）を出す', [r.r, r.l, r.rOut, r.rIn, r.blade].every((q) => q.guide === 'dash' && q.after !== 'dash') && r.blocked.guide === '', JSON.stringify([r.r.guide, r.blade.guide, r.blocked.guide, r.r.after]));
    check('角からの前ダッシュ: コンソールエラーなし', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
  // --- 162. ライバル機の角撃ち（11n-rival-corner.js）: 自分から角へ走り、腕の銃で撃ち、時間が来たら飛び出す ---
  if (want('162')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'VOXEL_CITY' });
    const r = await page.evaluate(() => {
      renderer.render = () => {}; const out = { go: 0, got: 0, shots: 0, bad: 0, dash: 0, dmg: 0, longest: 0, off: 0 };
      for (const seed of [3, 11]) {
        startMode('DUEL', { seed }); __step(3); enemyAttackEnabled = true; autoFire = false; const v = enemies.find((u) => u.mech), m = v.mech, f = fireArmShot; let was = null, held = false, run = 0, d0 = false;
        fireArmShot = (k, w, t, sh, ...z) => { if (sh === m && isCornerCover(m)) { out.shots++; if (!isCornerArm(m, k)) out.bad++; } f(k, w, t, sh, ...z); };
        for (let i = 0; i < 2700; i++) {
          const hp = mech.hp + mech.shield; __step(1); if (isCornerCover(m)) { out.dmg += Math.max(0, hp - mech.hp - mech.shield); run++; out.longest = Math.max(out.longest, run); } else run = 0;
          if (mech.hp < 500) mech.hp = 1000; v.hp = m.hp = m.maxHp; const p = v.corner && v.corner.plan;
          if (p && p !== was) { out.go++; held = false; } if (p && v.corner.held && !held) { held = true; out.got++; } if (m.cornerDash && !d0) out.dash++; d0 = Boolean(m.cornerDash); was = p || null;
        }
        fireArmShot = f; enemyAttackEnabled = false; v.corner = null; for (let i = 0; i < 600; i++) { __step(1); if (v.corner && v.corner.plan) out.off++; }
      }
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    check('ライバル機の角撃ち: 角へ走り、腕の銃だけで撃って当て、長居せずに前ダッシュで飛び出す', !r.err && r.got >= 2 && r.got >= r.go * 0.5 && r.shots > 10 && r.bad === 0 && r.dmg > 0 && r.dash >= 1 && r.longest < 60 * 10 && r.off === 0, JSON.stringify(r));
    check('ライバル機の角撃ち: コンソールエラーなし', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
  // --- 81. 東京ステージの車: 壊れると小さく爆発し、範囲内の全ユニットに少なめのダメージと衝撃。1台1回・やり直しで元に戻る ---
  if (want('81')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TOKYO_CITY', shield: true });
    const r = await page.evaluate(() => {
      const out = {}, render = renderer.render; renderer.render = () => {};
      startMode('DUEL', { seed: 9 }); __step(5); enemyAttackEnabled = false; autoFire = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const car = (x, z) => areaProps.list.find((p) => p.x === x && p.z === z);
      const put = (m, x, z) => { m.pos.set(x, getGroundHeightAt(x, z), z); m.vel.set(0, 0, 0); m.dropLocked = false; m.catapultSkid = false; m.isGrounded = true; };
      const life = (m, hp) => m.shield + hp;
      const run = (prep, n = 40) => {
        resetAreaProps(); for (const u of enemies) if (!u.mech) u.pos.set(-230, u.pos.y, 0);
        put(mech, 2.1, 160); put(e.mech, 0, -60); prep(); mech.shield = mech.shieldMax; e.mech.shield = e.mech.shieldMax;
        const a = life(mech, mech.hp), b = life(e.mech, e.hp), n0 = areaExplosions.length; let blasts = 0, up = 0, v = 0; const y0 = mech.pos.y;
        const o = spawnAreaExplosion; spawnAreaExplosion = (...q) => { blasts++; o(...q); };
        for (let i = 0; i < n; i++) { __step(1); v = Math.max(v, Math.hypot(mech.vel.x, mech.vel.z)); up = Math.max(up, mech.pos.y - y0); }
        spawnAreaExplosion = o;
        return { me: a - life(mech, mech.hp), foe: b - life(e.mech, e.hp), blasts, v: +v.toFixed(1), up: +up.toFixed(2) };
      };
      out.touch = run(() => put(mech, 2.1, 210.2));                                                       // 触れて壊す＝自分も巻き込まれる
      const c = car(2.1, 208), col = new THREE.Color(); areaProps.meshes.car.getColorAt(c.i, col); out.burnt = col.r < 0.2 && c.hit;
      out.again = run(() => { c.hit = true; put(mech, 2.1, 210.2); });                                     // 壊れた車はもう爆発しない
      out.both = run(() => { put(mech, 2.1, 210.2); put(e.mech, 5.4, 205); });                             // 範囲内の相手にも
      out.far = run(() => { put(mech, 2.1, 201.5); hitAreaProp(c, 2.1, 201, 2); });                          // 範囲の外（6.5m）には届かない
      out.near = run(() => { put(mech, 2.1, 203.2); hitAreaProp(c, 2.1, 201, 2); });                        // 触れなくても 4.8m なら当たる
      out.blast = run(() => { put(mech, 2.1, 190); spawnAreaExplosion(new THREE.Vector3(2.1, 1, 213), 5, {}); }); // ほかの範囲爆発で誘爆
      out.lamp = run(() => { const l = areaProps.list.find((p) => p.kind === 'lamp'); hitAreaProp(l, l.x + 1, l.z, 2); });
      // 弾の直撃: 誰の弾でも1発で爆発。弾は突き抜けて相手に届く。離れた所を通る弾・建物で止まった弾では爆発しない
      const shoot = (from, to, mine, color = WEAPONS.AR.color) => { const d = new THREE.Vector3(...to).sub(new THREE.Vector3(...from)).normalize(); spawnProjectile(new THREE.Vector3(...from), d, 150, 10, color, mine, mech.pos, 0, 200); };
      out.shot = [true, false].map((mine) => run(() => shoot([2.1, 1.9, 226], [2.1, 0.8, 208], mine)).blasts);
      out.atr = run(() => shoot([2.1, 1.9, 226], [2.1, 0.8, 208], false, WEAPONS.ATR.color)).blasts;
      out.miss = [run(() => shoot([2.1, 4, 226], [2.1, 4, 190], true)).blasts, run(() => shoot([5.2, 1, 226], [5.2, 1, 206], true)).blasts];
      out.through = run(() => { put(mech, 2.1, 228); put(e.mech, 2.1, 204); shoot([2.1, 1.7, 224], [2.1, 1.7, 204], true); });   // 弾 10 ＋ 車の爆発 60
      // 実際の射撃: 車をはさんだ相手をロックオンして撃つ
      out.real = ['AR', 'SG'].map((w) => { const u = run(() => { put(mech, 2.1, 190); put(e.mech, 2.1, 216); }, 1); let blasts = 0; const o = detonateCar; detonateCar = (q) => { if (q === c) blasts++; o(q); };
        const mz = new THREE.Vector3(2.1 + MUZZLE_SIDE_OFFSET, mech.pos.y + MESSIAH_CORE_Y + MUZZLE_UP_OFFSET, 190 + MUZZLE_FWD_OFFSET), d = new THREE.Vector3(2.1, e.mech.pos.y + MESSIAH_CORE_Y, 216).sub(mz).normalize();
        resetAreaProps(); fireArmShot(mech.armState ? mech.armState.RIGHT : { key: 'RIGHT' }, WEAPONS[w], null, mech, { muzzle: mz, dirs: [d], lead: 0 }); __step(40); detonateCar = o; return blasts; });
      // 音: 車はつぶれる音 → 専用の爆発音。街灯は倒れる音だけ
      const snd = (kind) => { mechSound.log = []; run(() => { const p = areaProps.list.find((q) => q.kind === kind); hitAreaProp(p, p.x + 1, p.z, 2); }); const l = mechSound.log.map((q) => q[0]).filter((n) => /^(car|lamp|explosion)/.test(n)); mechSound.log = null; return l.join(); };
      out.snd = [snd('car'), snd('lamp')];
      resetAreaProps(); areaProps.meshes.car.getColorAt(c.i, col); out.reset = !c.hit && !c.fuse && Math.abs(col.getHex() - c.color) < 2;
      renderer.render = render; return out;
    }).catch((e) => ({ err: String(e) }));
    check('車の爆発: 壊すと1回だけ爆発し、範囲内の全ユニットに 60 ダメージと弱い衝撃（浮かない）。範囲の外には届かない', !r.err && r.touch.me === 60 && r.touch.blasts === 1 && r.touch.v > 3 && r.touch.v < 8 && r.touch.up < 0.5 && r.again.blasts === 0 && r.again.me === 0 && r.both.me === 60 && r.both.foe === 60 && r.far.blasts === 1 && r.far.me === 0 && r.near.me === 60, r);
    check('車の爆発: 弾の直撃（自分・相手・重ライフル）で1回爆発し、弾は突き抜けて相手に届く。高い弾・横の弾では爆発しない。水平の撃ち合いでも間の車が爆発する', !r.err && r.shot.every((n) => n === 1) && r.atr >= 1 && r.miss.every((n) => n === 0) && r.through.blasts === 1 && r.through.foe === 70 && r.real.every((n) => n === 1), r);
    check('マップの物の音: 車はつぶれる音と専用の爆発音、街灯は倒れる音', !r.err && r.snd[0] === 'carSmash,carBlast' && r.snd[1] === 'lampFall', r.snd || r);
    check('車の爆発: ほかの範囲爆発で誘爆、街灯は爆発しない、焼けた色はやり直しで戻る。ページ例外なし', !r.err && r.blast.blasts === 1 && r.blast.me === 0 && r.lamp.blasts === 0 && r.burnt && r.reset && errors.length === 0, [r, errors]);
    await ctx.close();
  }

  // --- 82. プレイヤーを消す（バン）: データが残らない・交換しても戻らない・対人VS で切る・取り消し ---
  if (want('82')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(async () => {
      const out = {}, $ = (q) => document.querySelector(q);
      openCommunityMap(); for (let i = 0; i < 25; i++) $('#communityDayBtn').click();
      const M = communityMap, st = M.store, hop1 = [...M.nodes.values()].filter((n) => n.hop === 1);
      const only = (id) => [...M.nodes.values()].filter((n) => n.hop === 2 && M.graph.adj.get(n.id).filter((e) => M.graph.hop.get(e.id) === 1).every((e) => e.id === id)).map((n) => n.id);
      const target = hop1.map((n) => n.id).sort((a, b) => only(b).length - only(a).length)[0], orphans = only(target), name = st.cards[target].name, before = M.nodes.size;
      const pkg = buildSocialPackage(st, target);   // 本人から届く交換データ
      setSocialEmblemHidden(st, target, true);
      selectMapNode(target); $('#communityDetail [data-ban]').click();
      out.confirm = $('#banOverlay').classList.contains('open') && $('#banWho').textContent === name && st.cards[target] !== undefined;
      $('#banCancelBtn').click(); out.cancel = st.cards[target] !== undefined && !st.blocked.length;
      $('#communityDetail [data-ban]').click(); $('#banOkBtn').click();
      const rest = JSON.parse(JSON.stringify(st)), kept = rest.blocked.join() === target && Object.keys(rest.blockedAt).join() === target; delete rest.blocked; delete rest.blockedAt;
      out.gone = kept && !JSON.stringify(rest).includes(target) && orphans.length > 0 && orphans.every((id) => !st.cards[id]) && !M.nodes.has(target) && M.nodes.size === before - 1 - orphans.length;
      // 本人からも、ほかの人からも戻らない。渡す側にも入らない
      const n0 = Object.keys(st.cards).length;
      mergeSocialPackage(st, pkg, '2026-12-24');
      const friend = [...M.nodes.values()].find((n) => n.hop === 1).id;
      mergeSocialPackage(st, { v: 1, from: friend, cards: pkg.cards, contacts: pkg.contacts.concat([Object.assign({}, Object.values(st.contacts)[0], target < friend ? { a: target, b: friend } : { a: friend, b: target })]) }, '2026-12-24');
      for (let i = 0; i < 25; i++) $('#communityDayBtn').click();
      out.stay = !st.cards[target] && !Object.keys(st.contacts).some((k) => k.includes(target)) && !st.sns[target] && !st.profiles[target] && !M.nodes.has(target) && !JSON.stringify(buildSocialPackage(st, st.meId)).includes(target) && Object.keys(st.cards).length >= n0;
      // 自分は消せない
      out.me = !banSocialPlayer(st, st.meId, '2026-12-24') && banButtonHtml(st.meId) === '';
      // 一覧に名前は無く、取り消すとまた入る
      $('[data-view="list"]').click(); $('[data-ban-list]').click();
      out.list = document.querySelectorAll('#banRows .ban-row').length === 1 && !$('#banRows').textContent.includes(name);
      $('[data-unban]').click(); $('#banListCloseBtn').click();
      mergeSocialPackage(st, pkg, '2026-12-24');
      out.undo = !st.blocked.length && Boolean(st.cards[target]) && !$('[data-ban-list]');
      closeCommunityMap();
      // 対人VS: 準備完了の画面から消すと切れ、次につながっても名前を出さずに切る。保存して読み直しても残る
      await ensureSocialIdentity();
      const sid = 'peer000000000000000001';
      openNetLobby(); netOnOpen(); BMNet.peerProfile = { t: 'hello', pilot: 'BadName', mech: '', emblem: 0, sid }; netRenderReady();
      $('#netBanBtn').click(); $('#banOkBtn').click();
      out.net = socialSelf.store.blocked.join() === sid && !BMNet.peerProfile && !$('[data-net-panel="choose"]').hidden && $('#netStatus').textContent.length > 0;
      await importSocialData(localStorage.getItem('bm.social.v1'));
      BMNet.create('client'); netOnOpen(); $('#netReadyPeer').textContent = '';
      BMNet.ctrl.onmessage({ data: JSON.stringify({ t: 'hello', pilot: 'BadName', mech: '', emblem: 0, sid }) });
      out.refuse = !BMNet.pc && !BMNet.peerProfile && !$('#netOverlay').textContent.includes('BadName') && Boolean(socialSelf.store.blockedAt[sid]);
      BMNet.create('client');
      BMNet.ctrl.onmessage({ data: JSON.stringify({ t: 'hello', pilot: 'Good', mech: '', emblem: 0, sid: 'peer000000000000000002' }) });
      out.other = Boolean(BMNet.pc) && BMNet.peerProfile.pilot === 'Good';
      closeNetLobby();
      openCommunityMap(); $('[data-view="list"]').click(); $('[data-ban-list]').click(); $('#banRows [data-unban="' + sid + '"]').click();
      out.netUndo = !socialSelf.store.blocked.length && !JSON.parse(localStorage.getItem('bm.social.v1')).store.blocked.length;
      return out;
    });
    check('バン: 確認してから消し、IDと日付のほかは何も残らない。その人だけを通じた人も消える', r.confirm && r.cancel && r.gone && r.me, r);
    check('バン: 本人・ほかの人との交換でも戻らず、こちらからも渡さない', r.stay, r);
    check('バン: 一覧に名前は出ず、取り消すとまた入れられる', r.list && r.undo, r);
    check('バン: 対人VS では切断し、次からは名前を出さずに断る。ほかの相手とはつながる', r.net && r.refuse && r.other && r.netUndo, r);
    check('バン: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 84. 機体カラー（14c・05k・16l）: 変換・画面の操作・やめる／決定・試合の機体とライバル機 ---
  if (want('84')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const std0 = MECH_PAINT_PRESETS[0].c === FRAME_BODIES[playerFrameStyle].paint; switchPlayerFrameStyle('FRAME');      // まず新フレームで確かめる。フレースヴェルグは後半
      const out = {}, $ = (q) => document.querySelector(q), P = MECH_PAINT_PRESETS, code = encodeMechPaint(P[1].c);
      const body = (rig) => rig.frame.mesh.geometry, red = (g, mat) => { const t = g.userData.tone || getFrameGeometry(PLAYER_PALETTES.FRAME, false).userData.tone; let b = 0; for (let i = 0; i < t.mat.length; i++) if (t.mat[i] === mat && t.shade[i] > t.shade[b] * (t.mat[b] === mat)) b = i; return Array.from(g.attributes.color.array.slice(b * 3, b * 3 + 3)); };
      out.codes = P.slice(1).every((p) => encodeMechPaint(decodeMechPaint(encodeMechPaint(p.c))) === encodeMechPaint(p.c));
      out.bad = ['', 'c1.', code + '0', code.replace('c1', 'c2'), 'c1.' + 'g'.repeat(36), null, 5, {}].map(decodeMechPaint).every((v) => v === null);
      out.black = decodeMechPaint('c1.' + '0'.repeat(36));
      out.hsv = [0x8b9196, 0xff0000, 0x00ff7f, 0x123456, 0xffffff, 0].every((c) => hsvToHex(hexToHsv(c)) === c);
      const std = body(playerRig); out.std = std === getFrameGeometry(PLAYER_PALETTES.FRAME, false);
      // 画面: 見本 → 場所 → 色の見本 → スライダー → 番号（RGBA）→ 戻す
      $('#menuPaintBtn').click(); __step(3);
      out.open = [paintEditor.open, modelViewer.model.key, getComputedStyle($('#viewerPanel')).display, getComputedStyle($('#paintPanel')).display];
      $('#paintPresets button:nth-child(2)').click(); $('#paintParts button:nth-child(4)').click(); $('#paintSwatches button:nth-child(15)').click();
      out.swatch = paintEditor.colors[3] === 0xd9662b;
      const v = $('#paint_v'); v.value = 0; v.dispatchEvent(new Event('input')); v.value = 1; v.dispatchEvent(new Event('input')); v.dispatchEvent(new Event('change'));
      out.floor = Math.max(...[16, 8, 0].map((k) => (paintEditor.colors[3] >> k) & 255));
      $('#paintUndoBtn').click(); out.undo = paintEditor.colors[3] === 0xd9662b;
      const h = $('#paintHexInput'); h.value = '#12AB34FF'; h.dispatchEvent(new Event('input')); out.hex = paintEditor.colors[3] === 0x12ab34;
      out.live = body(modelViewer.rig) !== std && red(body(modelViewer.rig), 6)[1] > 150;
      $('#paintCancelBtn').click(); __step(2);
      out.cancel = [mechPaint.current, body(playerRig) === std, localStorage.getItem('bm.mechColor.v1'), modelViewer.open, document.body.classList.contains('paint-open'), playerRig.frame.glow.glow.color.value.getHex()];
      // 決定
      $('#menuPaintBtn').click(); __step(2); $('#paintPresets button:nth-child(3)').click(); $('#paintOkBtn').click();
      out.saved = localStorage.getItem('bm.mechColor.v1') === encodeMechPaint(P[2].c);
      startMode('DUEL', { seed: 3 }); __step(30);
      const rv = enemies.find((e) => e.kind === 'RIVAL'), gun = playerRig.frame.guns.r.AR.mesh.geometry;
      out.game = [red(body(playerRig), 3), playerRig.frame.glow.glow.color.value.getHex(), gun !== getDesignWeaponGeometry('AR'), rv.rig.frame.guns.r.AR.mesh.geometry === getDesignWeaponGeometry('AR'), body(rv.rig) === getFrameGeometry(RIVAL_PALETTE, true), rv.rig.frame.glow.glow.color.value.getHex()];
      openMainMenu(); $('#menuPaintBtn').click(); __step(2);
      for (let i = 0; i < 30; i++) $('#paintRandomBtn').click();
      $('#paintPresets button:nth-child(1)').click(); $('#paintOkBtn').click(); __step(2);
      out.back = [mechPaint.current, body(playerRig) === std, localStorage.getItem('bm.mechColor.v1')];
      // フレースヴェルグ: 標準はこの機体の色。1か所だけ変えても、ほかは標準のまま。画面にはこの機体が出る
      switchPlayerFrameStyle('HRAESVELGR'); $('#menuPaintBtn').click(); __step(2); const HS = FRAME_BODIES.HRAESVELGR.paint;
      out.hr = [modelViewer.model.key, paintEditor.colors.join() === HS.join()]; out.std0 = std0; $('#paintParts button:nth-child(4)').click(); $('#paintSwatches button:nth-child(18)').click(); $('#paintOkBtn').click(); __step(2);
      out.hr.push(mechPaint.current[0] === HS[0] && mechPaint.current[3] !== HS[3], playerRig.frame.mesh.geometry !== getFrameGeometry(PLAYER_PALETTES.HRAESVELGR, false, 'HRAESVELGR'));
      $('#menuPaintBtn').click(); __step(2); $('#paintPresets button:nth-child(1)').click(); $('#paintOkBtn').click(); out.hr.push(mechPaint.current === null); switchPlayerFrameStyle('FRAME'); __step(2); out.hr.push(MECH_PAINT_PRESETS[0].c === MECH_PAINT_DEFAULT);
      openModelViewer(); __step(2); out.viewer = getComputedStyle($('#viewerPanel')).display !== 'none' && getComputedStyle($('#paintPanel')).display === 'none'; closeModelViewer();
      return out;
    });
    check('機体カラー: 文字列との変換、壊れた値は無視、真っ黒は下限まで明るくする', r.codes && r.bad && r.hsv && r.black.slice(0, 5).every((c) => c === 0x262626) && r.black[5] === 0xb0b0b0, r);
    check('機体カラー: 画面で場所と色を選べ、番号（RGBA も可）・戻すが効き、その場で機体に出る', r.std && r.open.join() === 'true,PLAYER_FRAME,none,flex' && r.swatch && r.floor === 0x26 && r.undo && r.hex && r.live, r);
    check('機体カラー: やめると元の色、決定で保存。試合の自機と武器だけに塗られ、ライバル機は変わらない', r.cancel[0] === null && r.cancel[1] && r.cancel[2] === null && !r.cancel[3] && !r.cancel[4] && r.cancel[5] === 0xef4444 && r.saved && r.game[0][0] > 150 && r.game[0][1] < 50 && r.game[1] === 0xffe066 && r.game.slice(2, 5).every(Boolean) && r.game[5] === 0xef4444, r);
    check('機体カラー: フレースヴェルグにも塗れて、標準はこの機体の色になる', r.hr[0] === 'PLAYER_HRAESVELGR' && r.hr.slice(1).every(Boolean) && r.std0, r.hr);
    check('機体カラー: 標準に戻すと元の形をそのまま使う。ふだんのビューワーも元どおり・ページ例外なし', r.back[0] === null && r.back[1] && r.back[2] === '' && r.viewer && errors.length === 0, [r.back, r.viewer, errors]);
    await ctx.close();
  }

  // --- 83. BGM（16m）: 全ステージで鳴る、1周ごとに重ねて続く、ON/OFF、メニューで止まる、本物の曲の長さ ---
  if (want('83')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TOKYO_CITY' });
    const mp3 = fs.readFileSync(path.join(ROOT, 'assets/bgm/depths.mp3')).toString('base64');
    const r = await page.evaluate(async (b64) => {
      const out = {}; renderer.render = () => {};
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      let asked = [], now = 0; const started = [], offs = [];
      const real = new OfflineAudioContext(2, 44100, 44100), buf = await real.decodeAudioData(bytes.buffer.slice(0));
      out.dur = buf.duration; out.loop = BGM_TRACKS.main.loop; out.from = BGM_TRACKS.main.from; out.start = BGM_TRACKS.main.start;
      const d = buf.getChannelData(0); let pk = 0, e = 0; for (let i = 0; i < d.length; i += 3) { pk = Math.max(pk, Math.abs(d[i])); e += d[i] * d[i]; } out.peak = pk; out.rms = 10 * Math.log10(e / (d.length / 3));
      window.fetch = async (u) => { asked.push(u); return { ok: true, arrayBuffer: async () => bytes.buffer.slice(0) }; };
      const P = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
      const fake = { get currentTime() { return now; }, destination: {}, decodeAudioData: async () => buf, createGain: () => ({ gain: P(), connect() {}, disconnect() {} }),
        createBufferSource: () => ({ connect() {}, disconnect() {}, addEventListener() {}, start(t, o) { started.push(+t.toFixed(3)); offs.push(+(o || 0).toFixed(2)); }, stop() { out.stops = (out.stops || 0) + 1; } }) };
      MechAudio.getContext = () => fake; const snd = updateSoundscape; updateSoundscape = () => {};
      introState.stage = 'studio'; setBgmEnabled(true); updateBgm(); await new Promise((ok) => setTimeout(ok, 50)); updateBgm(); out.asked = asked.slice(); out.menu = started.length;
      introState.stage = 'title'; updateBgm(); out.title = [bgm.scene, started.length, offs[0]]; introState.stage = 'done'; now += 5; updateBgm(); out.toMenu = started.length;   // タイトルから鳴り、メニューへ続く
      modelViewer.open = true; updateBgm(); out.viewer = Boolean(bgm.out); modelViewer.open = false; updateBgm(); out.titleStops = out.stops; started.length = offs.length = 0;
      startMode('DUEL', { seed: 5 }); updateBgm(); out.battle = [bgm.scene, out.stops > out.titleStops];
      for (let i = 0; i < 400; i++) { now += 1; updateBgm(); }
      out.gaps = started.slice(1).map((t, i) => +(t - started[i]).toFixed(2)); out.first = started.length; out.offs = offs.slice();
      setBgmEnabled(false); updateBgm(); out.off = !bgm.out && out.stops > 0; const n = started.length; now += 100; updateBgm(); out.offSilent = started.length === n;
      out.saved = localStorage.getItem('bm.bgm.v1'); out.label = bgmToggleBtn.textContent;
      setBgmEnabled(true); updateBgm(); out.back = started.length === n + 1;
      gameModeState.screen = 'RESULT'; updateBgm(); out.menuStop = !bgm.out; gameModeState.screen = 'PLAYING';
      const loads = asked.length; out.other = Object.keys(BATTLE_AREAS).every((k) => { currentAreaKey = k; updateBgm(); return Boolean(bgm.out) && getBgmKey() in BGM_TRACKS; }) && asked.length === loads; currentAreaKey = 'TOKYO_CITY'; stopBgm(fake); bgm.key = null; bgm.buffer = null;
      window.fetch = async () => { throw new Error('file'); }; updateBgm(); await new Promise((ok) => setTimeout(ok, 30)); for (let i = 0; i < 5; i++) updateBgm(); out.fail = bgm.failed === 'main' && !bgm.out; out.failLabel = bgmToggleBtn.textContent;
      window.fetch = async () => ({ ok: true, arrayBuffer: async () => bytes.buffer.slice(0) }); bgm.retryAt = 0; updateBgm(); await new Promise((ok) => setTimeout(ok, 30)); updateBgm(); out.retry = Boolean(bgm.out) && !bgm.failed;
      updateSoundscape = snd; return out;
    }, mp3).catch((e) => ({ err: String(e) }));
    check('BGM: タイトルより前は無音。タイトルで鳴り始めてメニューへ途切れず続き、ビューワーでは止まる', !r.err && r.menu === 0 && r.title.join() === 'TITLE,1,0.8' && r.toMenu === 1 && r.viewer === false, r);
    check('BGM: 1回だけ読み込み、試合が始まると頭出しし直し、ちょうど1周ごとに重ねて続く', !r.err && r.asked.length === 1 && /assets\/bgm\/depths\.mp3$/.test(r.asked[0]) && r.battle.join() === 'BATTLE,true' && r.first === 3 && Math.abs(r.gaps[0] - (r.from + r.loop - r.start)) < 0.02 && Math.abs(r.gaps[1] - r.loop) < 0.02 && r.offs.slice(1).every((o) => Math.abs(o - r.from) < 0.01), r);
    check('BGM: ON/OFF が効いて保存され、結果画面では止まる。どのマップでも鳴り、マップを替えても読み直さない。読み込みに失敗したらボタンに出て、あとで読み直す', !r.err && r.off && r.offSilent && r.saved === 'off' && /OFF/.test(r.label) && r.back && r.menuStop && r.other && r.fail && /失敗/.test(r.failLabel) && r.retry, r);
    check('BGM: 曲のファイルが1周ぶん＋余韻の長さで、割れていない。ページ例外なし', !r.err && r.dur > r.from + r.loop + 3 && r.dur < r.from + r.loop + 6 && r.peak < 1 && r.rms > -22 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 86. 川崎・工業地帯（02g-arena-kawasaki.js）: 形・当たり判定・運河・頭上の配管・敵の置き場所・射出・灯り・三角形の上限 ---
  if (want('86')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'KAWASAKI' });
    const r = await page.evaluate(() => {
      const o = { area: currentAreaKey, circle: ARENA_CIRCLE, half: ARENA_HALF, tokyoHalf: BATTLE_AREAS.TOKYO_CITY.halfSize, weather: isWeatherArea(), label: BATTLE_AREAS.KAWASAKI.label };
      applyEnemyOptions(false, 'ALL'); startMode('TEST', { seed: 3 }); __step(40);
      o.obst = obstacles.length; o.waist = obstacles.filter((q) => q.isWaistHigh).length; o.over = obstacles.filter((q) => q.passUnder).length;
      o.inside = obstacles.every((q) => Math.hypot(Math.abs(q.x) + q.halfW, Math.abs(q.z) + q.halfD) < ARENA_HALF + 2);
      // 運河: 底は 3.2m 下、橋と斜路の上端は地面と同じ高さ。斜路は途中の高さ
      const C = KAWA_CANAL;
      o.canal = [getGroundHeightAt(-100, 168), getGroundHeightAt(0, 168), getGroundHeightAt(-54, 152.5), getGroundHeightAt(-54, 160.5), getGroundHeightAt(100, 140)];
      // パイプラックの下は地面を歩け、上から降りると配管の上に乗る。タンクの上にも乗れる
      const rk = KAWA_RACKS[0], T = KAWA_TANKS[0];
      o.under = getSupportHeightAt(-40, rk[1], 0, 0, false, MESSIAH_SIZE); o.onRack = getSupportHeightAt(-40, rk[1], 12, 12, false, MESSIAH_SIZE); o.onTank = getSupportHeightAt(T[0], T[1], T[3] + 4, T[3] + 4, false, MESSIAH_SIZE); o.tankH = T[3];
      o.ship = getSupportHeightAt(97, 168, 10, 10, false, MESSIAH_SIZE);
      // 敵・ライバル機・出撃地点は障害物の中に無く、地面の上
      const free = (x, z, r) => !obstacles.some((q) => !q.passUnder && Math.abs(x - q.x) < q.halfW + r && Math.abs(z - q.z) < q.halfD + r) && Math.abs(getGroundHeightAt(x, z)) < 0.01;
      o.enemies = ENEMY_CONFIGS_BY_AREA.KAWASAKI.map((e) => free(e.x, e.z, MECH_RADIUS)); o.rival = free(RIVAL_SPAWN_BY_AREA.KAWASAKI.x, RIVAL_SPAWN_BY_AREA.KAWASAKI.z, MECH_RADIUS); o.spawn = free(BATTLE_AREAS.KAWASAKI.spawnX, BATTLE_AREAS.KAWASAKI.spawnZ, MECH_RADIUS);
      o.count = enemies.length;
      // 射出: どの射出点からも、障害物に当たらずに着地して止まる
      o.launch = KAWA_LAUNCH_POINTS.map((P) => { const plan = planCatapultLaunch(P[0], P[1], P[2], P[3]); return plan && !plan.blocked; });
      // 灯りは夜に点き、昼は消える。影の焼き込みと質感は東京と同じ仕組み
      setCityWeather('DAY'); o.glowDay = tokyoLook.glowMeshes.some((m) => m.visible); setCityWeather('NIGHT'); o.glowNight = tokyoLook.glowMeshes.length > 0 && tokyoLook.glowMeshes.every((m) => m.visible); setCityWeather('DAY');
      o.bake = tokyoBake.tex !== null && tokyoBakedShadowAt(T[0] - T[2] - 2, 0, T[1] - 3) > 0.7 && tokyoBakedShadowAt(0, 0, -60) < 0.1;
      o.text = /fillText|strokeText/.test(String(createTokyoAtlasSet));
      renderer.render(scene, camera); o.shaderOk = renderer.info.programs.every((q) => !q.diagnostics || q.diagnostics.runnable);
      // 三角形（画面＋影。機体などは除く）
      const sm = renderer.shadowMap, orig = sm.render.bind(sm); let shadow = 0; shadowUpdateEvery = 1;
      sm.render = (l, sc, c) => { const b = renderer.info.render.triangles; orig(l, sc, c); shadow = renderer.info.render.triangles - b; };
      const frame = () => { __step(1); renderer.render(scene, camera); return renderer.info.render.triangles + shadow; };
      o.tris = Math.max(...[[0, 226, 0], [0, -226, 3.14], [226, 0, 1.57], [0, 0, 0], [-150, 100, 0]].map(([x, z, yaw]) => { mech.pos.set(x, getGroundHeightAt(x, z), z); mech.vel.set(0, 0, 0); mech.yaw = yaw; __step(20); const a = frame(); arenaGroup.visible = false; const b = frame(); arenaGroup.visible = true; return a - b; }));
      sm.render = orig; shadowUpdateEvery = 2;
      // 質感の切り替えと、ほかのエリアへの移動
      setTokyoLookHigh(false); __step(3); o.low = currentAreaKey === 'KAWASAKI' && obstacles.length === o.obst; setTokyoLookHigh(true); __step(3);
      switchBattleArea('TOKYO_CITY'); __step(3); o.toTokyo = obstacles.length > 300 && getTokyoBaseHeight(12, 40) > 0; switchBattleArea('KAWASAKI'); __step(3); o.back = obstacles.length === o.obst;
      return o;
    }).catch((e) => ({ err: String(e) }));
    check('川崎: エリアが開く。東京と同じ広さの円形で、天候を使う。障害物 240 以上（腰高 55 以上）が全部エリアの中', !r.err && r.area === 'KAWASAKI' && r.circle && r.half === r.tokyoHalf && r.weather && /川崎/.test(r.label) && r.obst > 240 && r.waist > 55 && r.over >= 15 && r.inside, r);
    check('川崎: 運河の底は 3.2m 下、橋は地面の高さ、斜路で上がれる。配管の下を歩け、配管・タンク・船の甲板に乗れる', !r.err && Math.abs(r.canal[0] + 3.2) < 0.01 && r.canal[1] === 0 && r.canal[2] > -0.3 && r.canal[3] < -1 && r.canal[3] > -2.4 && r.canal[4] === 0 && Math.abs(r.under) < 0.01 && Math.abs(r.onRack - 8.2) < 0.01 && Math.abs(r.onTank - r.tankH) < 0.01 && Math.abs(r.ship - 3.4) < 0.01, r);
    check('川崎: 敵 6 機・ライバル機・出撃地点は障害物の外の地面。どの射出点からも障害物に当たらない', !r.err && r.enemies.length === 6 && r.enemies.every(Boolean) && r.rival && r.spawn && r.count >= 6 && r.launch.every(Boolean), r);
    check('川崎: 灯りは夜だけ点く。影は焼き込み。看板・模様に文字が無い。シェーダーは全部動く。三角形は上限の 15万以内', !r.err && !r.glowDay && r.glowNight && r.bake && !r.text && r.shaderOk && r.tris > 15000 && r.tris < 150000, r);
    check('川崎: 質感の切り替えと、東京との行き来で作り直せる。ページ例外なし', !r.err && r.low && r.toTokyo && r.back && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 90. 足の接地（05f の FRAME_CONTACT）: 新フレーム系の全機体・ビューワーの全モーションの全コマで、床にある足が 浮かない・めり込まない・足裏が床と平行 ---
  if (want('90')) {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      openModelViewer(); __step(1);
      const V = modelViewer, v = new THREE.Vector3(), out = { bad: [], n: 0, motions: 0, worst: { sink: 0, gap: 0, ball: 0, foot: 0 } };
      const LIMIT = { sink: 0.01, gap: 0.03, ball: 0.04, foot: 0.06 };   // m。めり込み・浮き・つま先側の足裏の高低差・かかと側の高低差
      for (const style of Object.keys(FRAME_BODIES)) {
        setViewerModel('PLAYER_' + style);
        const B = V.rig.frame, a = B.mesh.geometry.attributes, names = B.mesh.skeleton.bones.map((b) => b.name), sole = {};
        for (const n of ['foot_l', 'ball_l', 'foot_r', 'ball_r']) {      // 足裏の点（床から 3cm まで）
          const id = names.indexOf(n), up = FRAME_FOOT_Z * FRAME_KK + (n.startsWith('ball') ? B.node[n].userData.rest[1] : 0); sole[n] = [];
          for (let i = 0; i < a.position.count; i++) if (a.skinIndex.getX(i) === id && a.position.getY(i) + up < 0.03) sole[n].push(new THREE.Vector3().fromBufferAttribute(a.position, i));
          if (sole[n].length < 20) out.bad.push([style, n, 'no sole']);
        }
        for (const mo of getViewerMotions('PLAYER')) {
          setViewerMotion(mo.key); out.motions++;
          const step = makeViewerMessiahStepper(mo), scr = gameModeState.screen, over = {}; gameModeState.screen = 'PLAYING'; worldFxMuted = true;
          for (let i = -VIEWER_WARMUP; i < Math.round(mo.dur * VIEWER_FPS); i++) {
            step(i < 0 ? -1 : i); simTime += SIM_DT;
            const m = B.m; if (i < 0 || !m.isGrounded) continue;
            V.rig.root.updateMatrixWorld(true);
            const floor = m.viewerGroundY + (m.stepLift ? m.stepLift.offset : 0);
            const span = (n) => { let lo = 99, hi = -99; for (const p of sole[n]) { const y = B.node[n].localToWorld(v.copy(p)).y - floor; lo = Math.min(lo, y); hi = Math.max(hi, y); } return [lo, hi]; };
            for (const s of ['l', 'r']) {
              const S = s.toUpperCase(), ball = span('ball_' + s), foot = span('foot_' + s), low = Math.min(ball[0], foot[0]), q = { sink: -low }; out.n++;
              if (B.mo.p[FC[S + 'z']] < 0.01) { q.gap = low; q.ball = ball[1] - ball[0]; if (B.mo.p[FC[S + 'heel']] < 3) q.foot = foot[1] - foot[0]; }   // 踏み替えで上げている足は、めり込みだけ見る
              for (const k in q) { out.worst[k] = Math.max(out.worst[k], +q[k].toFixed(3)); if (q[k] > LIMIT[k] && !over[k]) { over[k] = 1; out.bad.push([style, mo.key, i, s, k, +q[k].toFixed(3)]); } }
            }
          }
          gameModeState.screen = scr; worldFxMuted = false;
        }
      }
      return out;
    });
    check('足の接地: 全機体・全モーションで、床にある足が 浮かない・めり込まない・足裏が床と平行（かかとを上げるときは、つま先が床に平ら）', r.bad.length === 0 && r.motions >= 60 && r.n > 5000 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 95. 安定射撃モードの正面シールド（11i-shield-guard.js）と、膝から先が正面寄りの脚 ---
  if (want('95')) {
    const { page, errors, ctx } = await openPage(browser, { shield: true });
    const r = await page.evaluate(() => {
      const out = {}, D = Math.PI / 180;
      const from = (az, el) => { const y = mech.yaw - az * D, d = new THREE.Vector3(Math.sin(y), 0, Math.cos(y)); if (el !== undefined) d.rise = -Math.tan(el * D); return d; };   // 正面から右へ az 度・上へ el 度の側から来る弾の向き
      const fresh = (yaw = 0.7, pitch = 0) => {
        startMode('DUEL', { seed: 9 }); __step(5); enemyAttackEnabled = false; autoFire = false; mech.dropLocked = false; mech.isGrounded = true;
        mech.pos.set(0, getGroundHeightAt(0, 45), 45); mech.vel.set(0, 0, 0); mech.yaw = yaw; mech.pitch = pitch; enterStableBurstMode(mech); mech.stableBurst.phase = 'ANCHORED';
        return enemies.find((e) => e.mech);
      };
      const hit = (dir, kind = 'bullet', f = 0, d = 100) => { const a = [mech.shield, mech.hp]; damagePlayer(d, null, f, dir, null, kind); return [+(a[0] - mech.shield).toFixed(1), +(a[1] - mech.hp).toFixed(1)]; };
      out.front = [[0, 0], [44, 0], [-44, 0], [0, 44], [0, -44]].map(([a, e]) => { fresh(); return hit(from(a, e)); });
      out.open = [[46, 0], [-46, 0], [0, 46], [0, -46], [180, 0]].map(([a, e]) => { fresh(); return hit(from(a, e)); });
      fresh(0.7, -40 * D); out.aimUp = [getShieldGuard(mech, from(0, 80)), getShieldGuard(mech, from(0, -10))];      // 盾は照準の上下にも付いていく
      fresh(); out.blast = [hit(from(20), 'blast'), hit(from(120), 'blast')];
      fresh(); out.torn = [hit(from(0, 0), 'blast', 40), mech.stableBurst.phase];      // アンカーが外れる衝撃でも、受けた瞬間は盾が効く
      fresh(); out.melee = hit(from(0, 0), 'melee');      // 盾に弾かれなかった斬撃（弾く処理は 140）
      fresh(); out.crash = hit(null, 'crash');
      fresh(); out.last = hit(from(0, 0), 'bullet', 0, 5000);
      fresh(); mech.stableBurst.phase = 'DEPLOYING'; out.deploy = hit(from(180, 0)); fresh(); exitStableBurstMode(mech); out.normal = hit(from(180, 0));
      { const e = fresh(), m = e.mech; m.yaw = 0; m.pitch = 0; m.isGrounded = true; enterStableBurstMode(m); m.stableBurst.phase = 'ANCHORED'; const s = m.shield, h = e.hp, P = () => [+(s - m.shield).toFixed(1), h - e.hp];
        damageEnemy(e, 100, null, undefined, 0, new THREE.Vector3(0, 0, 1)); out.rival = P(); damageEnemy(e, 100, null, undefined, 0, new THREE.Vector3(0, 0, -1)); out.rival.push(...P()); }
      // 本物の弾: 上から急な角度で来る弾は盾の外、正面からは盾
      const shot = (el) => {
        fresh(0); const a = [mech.shield, mech.hp], v = new THREE.Vector3(0, -Math.sin(el * D), Math.cos(el * D)); clearAllProjectiles();
        spawnProjectile(new THREE.Vector3(mech.pos.x, mech.pos.y + MESSIAH_CORE_Y, mech.pos.z).addScaledVector(v, -6), v, 60, 50, bmHex('red-500'), false);
        for (let i = 0; i < 12; i++) updateProjectiles(1 / 60);
        return [+(a[0] - mech.shield).toFixed(1), +(a[1] - mech.hp).toFixed(1)];
      };
      out.shots = [shot(5), shot(65)];
      // 見た目: 入ると金色の盾が開き、続くあいだ残り、受けると明るくなり、抜けると消える。全周の球は出ない
      fresh(); mech.stableBurst.phase = 'NONE'; __step(60); enterStableBurstMode(mech);
      const G = () => mech.shieldFx.guard, alpha = () => G().mesh.material.opacity, w = () => { const g = G().mesh.geometry; g.computeBoundingBox(); return g.boundingBox.max.x; };
      __step(2); const w0 = w(), o0 = alpha(); __step(60); const c = G().mesh.material.color;
      out.fx = { grow: w() > w0 * 1.3, flash: o0 > alpha() * 1.5, stay: G().mesh.visible && alpha() > 0.1, gold: c.r > c.g && c.g > c.b * 2, phase: mech.stableBurst.phase };
      const o1 = alpha(); damagePlayer(20, null, 0, from(0, 0)); __step(1); out.fx.hit = alpha() > o1 * 1.5; out.fx.ball = mech.shieldFx.ball.visible;
      // 脚: 足は開いたまま、つま先は正面寄り
      __step(60); const B = playerRig.frame; playerRig.root.updateMatrixWorld(true);
      const toe = (s) => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(B.node['foot_' + s].getWorldQuaternion(new THREE.Quaternion())); return +(Math.abs(wrapAngle(Math.atan2(-f.x, -f.z) - B.mo.yaw)) / D).toFixed(1); };
      const P = (n) => B.node[n].getWorldPosition(new THREE.Vector3());
      out.leg = { toe: [toe('l'), toe('r')], width: +P('foot_l').distanceTo(P('foot_r')).toFixed(2) };
      exitStableBurstMode(mech); __step(20); out.fx.gone = !G().mesh.visible;
      return out;
    });
    const same = (l, v) => l.every((x) => Math.abs(x[0] - v[0]) < 0.11 && Math.abs(x[1] - v[1]) < 0.11), cut = [33.4, 0];
    check('正面シールド: 安定射撃の固定中は、照準の正面から上下左右45度の中だけシールドで受け、ダメージを 66.6% 減らす', same(r.front, cut) && r.aimUp.join() === 'FRONT,OPEN' && same([r.blast[0], r.torn[0], r.rival.slice(0, 2)], cut) && r.torn[1] === 'NONE' && same([r.shots[0]], [16.7, 0]), r);
    check('正面シールド: 範囲の外・ブレード・衝突はシールドを通り抜けてアーマーへ。割れたときの余りは通らない', r.open.every((x) => x[0] === 0 && x[1] >= 100) && r.blast[1].join() === '0,100' && same([r.melee, r.crash], [0, 100]) && r.last.join() === '400,0' && r.rival[2] === r.rival[0] && r.rival[3] === 300 && r.shots[1][0] === 0 && r.shots[1][1] >= 50, r);
    check('正面シールド: 打ち込み中も正面だけの盾。モードを抜けたあとは全周で等倍', r.deploy[0] === 0 && r.deploy[1] >= 100 && same([r.normal], [100, 0]), r);
    check('正面シールド: 金色の盾が開いて残り、受けると光り、抜けると消える。全周の球は出ない', r.fx.grow && r.fx.flash && r.fx.stay && r.fx.gold && r.fx.hit && !r.fx.ball && r.fx.gone, r.fx);
    check('安定射撃の脚: 足は広く開いたまま、つま先は正面から 20度以内', r.leg.toe.every((v) => v < 20) && r.leg.width > 2.3, r.leg);
    check('正面シールド: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 99. 近接攻撃のエフェクト（14d-melee-fx.js）: 振り・命中・杭の発射・空振り・対人VS の相手機・片づき ---
  if (want('99')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};   // 描画は重いので止める
      startMode('DUEL', { seed: 9 }); __step(5); enemyAttackEnabled = false; autoFire = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const put = (m, z, yaw) => { m.pos.set(60, 0, z); m.vel.set(0, 0, 0); m.yaw = yaw; m.dropLocked = m.catapultSkid = false; m.isGrounded = true; };
      const run = (w, gap, how = 'me') => {
        mech.equippedArms.LEFT = e.mech.equippedArms.LEFT = w; put(mech, 40, 0); put(e.mech, 40 - gap, Math.PI); __step(90); put(mech, 40, 0); put(e.mech, 40 - gap, Math.PI); __step(1); put(mech, 40, 0); put(e.mech, 40 - gap, Math.PI);
        mechSound.log = []; const q = { cres: 0, hit: 0, fire: 0, shake: 0, at: -1 }, o = [spawnBladeCrescent, spawnMeleeHit, spawnPileFire];
        hitFeedback.shake = 0; let i = 0;
        spawnBladeCrescent = (...a) => { q.cres++; o[0](...a); }; spawnMeleeHit = (...a) => { q.hit++; q.at = i; o[1](...a); }; spawnPileFire = (...a) => { q.fire++; o[2](...a); };
        if (how === 'mirror') { mirrorMeleeAttack(e.mech, 'LEFT'); e.mech.meleeSwingTimer = 0.34; } else if (how === 'rival') startMeleeAttack(e.mech, 'LEFT', w, playerAsTarget); else startMeleeAttack(mech, 'LEFT', w, how === 'miss' ? { ...e, alive: true, pos: new THREE.Vector3(60, 0, 32), vel: new THREE.Vector3(), hitRadius: 2 } : e);
        if (how === 'miss') { mech.melee.target = e; }
        let peak = 0; for (; i < 45; i++) { __step(1); q.shake = Math.max(q.shake, hitFeedback.shake); peak = Math.max(peak, [...MFX.crescents, ...MFX.sprites, ...MFX.rings].filter((s) => s.mesh.visible).length); }
        __step(60); [spawnBladeCrescent, spawnMeleeHit, spawnPileFire] = o; q.peak = peak; q.snd = mechSound.log.map((x) => x[0]).filter((x) => /^(blade|pile)/.test(x)).join(); q.left = [...MFX.crescents, ...MFX.sprites, ...MFX.rings].filter((s) => s.on || s.mesh.visible).length;
        return q;
      };
      out.bl = run('BL', 7); out.pb = run('PB', 7); out.blMiss = run('BL', 24, 'miss'); out.pbMiss = run('PB', 24, 'miss'); out.rival = run('BL', 7, 'rival'); out.net = run('BL', 5, 'mirror'); out.netFar = run('BL', 24, 'mirror');
      return out;
    }).catch((e) => ({ err: String(e) }));
    check('近接のエフェクト: ブレードは三日月＋命中、杭は発射＋命中が1回ずつ。当てた側のカメラが揺れ、1秒ほどで全部片づく', !r.err && r.bl.cres === 1 && r.bl.hit === 1 && r.bl.fire === 0 && r.pb.cres === 0 && r.pb.hit === 1 && r.pb.fire === 1 && r.bl.shake >= 0.6 && r.pb.shake >= 1 && [r.bl, r.pb].every((q) => q.peak >= 4 && q.left === 0), r);
    check('近接の音: 命中の音は当たったときだけ1回。空振りは振る音・発射音だけ。相手の攻撃が当たったときも鳴る', !r.err && r.bl.snd === 'blade,bladeHit' && r.pb.snd.split(',').sort().join() === 'pile,pileHit' && r.blMiss.snd === 'blade' && r.pbMiss.snd === 'pile' && /bladeHit/.test(r.rival.snd) && /bladeHit/.test(r.net.snd) && !/Hit/.test(r.netFar.snd), Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.snd])));
    check('近接のエフェクト: 空振りでは振り・発射だけ。ライバル機と対人VS の相手機でも出る。ページ例外なし', !r.err && r.blMiss.cres === 1 && r.blMiss.hit === 0 && r.pbMiss.fire === 1 && r.pbMiss.hit === 0 && r.rival.cres === 1 && r.rival.hit === 1 && r.net.cres === 1 && r.net.hit === 1 && r.netFar.cres === 1 && r.netFar.hit === 0 && errors.length === 0, [r, errors]);
    await ctx.close();
  }

  // --- 101. 通話の声（16n）: 文字と同時に鳴る・次の通話で止まる・文字は言い終わるまで残る・BGM が下がる・ON/OFF・ファイルの中身 ---
  if (want('101')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const mp3 = fs.readFileSync(path.join(ROOT, 'assets/voice/shion.mp3')).toString('base64');
    const r = await page.evaluate(async (b64) => {
      const out = {}; renderer.render = () => {};
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const buf = await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(bytes.buffer.slice(0));
      const d = buf.getChannelData(0), sr = buf.sampleRate, lv = (a, b) => { let e = 0, n = 0; for (let i = Math.floor(a * sr); i < b * sr && i < d.length; i++) { e += d[i] * d[i]; n++; } return Math.sqrt(e / n); };
      out.clips = Object.entries(VOICE_CLIPS); out.n = out.clips.length;
      out.bad = out.clips.filter(([k, [a, len]]) => !(k in BM_TEXTS.ja) || lv(a, a + len) < 0.05 || lv(a + len + 0.08, a + len + 0.18) > 0.01 || a + len > buf.duration).map((x) => x[0]);
      out.peak = d.reduce((m, x) => Math.max(m, Math.abs(x)), 0); delete out.clips;
      const log = [], duck = [];
      const P = (tag) => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime(v) { if (tag === 1) duck.push(v); } });
      let n = 0; const fake = { currentTime: 5, destination: {}, createGain: () => ({ gain: P(++n), connect() {}, disconnect() {} }), decodeAudioData: async () => buf,
        createBufferSource: () => ({ context: fake, connect() {}, disconnect() {}, addEventListener() {}, start(t, o, l) { log.push(['start', o, l]); }, stop() { log.push(['stop']); } }) };
      MechAudio.getContext = () => fake; updateSoundscape = () => {}; updateBgm = () => {}; getSoundEngine = () => null;
      window.fetch = async (u) => { out.url = u; return { ok: true, arrayBuffer: async () => bytes.buffer.slice(0) }; };
      getBgmBus(fake); setVoiceEnabled(true); updateVoice(); await new Promise((ok) => setTimeout(ok, 60)); out.loaded = Boolean(voice.buffer);
      startMode('DUEL', { seed: 5 }); __step(2); log.length = duck.length = 0;
      idolCalls.last = {}; presentComms({ ev: 'back', vars: { mul: '3.0' }, prio: 90 });
      out.back = [log.length, voice.key, commsState.remaining >= voice.dur + 0.3, /3\.0/.test(commsText.textContent), duck[0]];
      out.same = queueComms({ ev: 'back', vars: { mul: '3.0' }, prio: 90 }); 
      showComms('call.hq_start_test', 2, undefined, 'callname.hq'); out.cut = [log[1][0], voice.src === null, duck[duck.length - 1]];
      log.length = 0; showComms('call.idol_boost_low_1', 2, { pct: 20 }, 'callname.idol'); out.textOnly = log.length === 0;
      setVoiceEnabled(false); showComms('call.idol_kill_1', 2, undefined, 'callname.idol'); out.off = [log.length, localStorage.getItem('bm.voice.v1'), voiceToggleBtn.textContent];
      setVoiceEnabled(true); showComms('call.idol_kill_1', 2, undefined, 'callname.idol'); gameModeState.screen = 'MENU'; updateVoice(); out.menu = log.map((x) => x[0]).join();
      // 読み込みが返ってこないまま止まったとき: 見切りをつけて「読込失敗」を出し、読み直して鳴るようになる
      const okFetch = window.fetch, okTimer = window.setTimeout, opts = []; let stall = null;
      window.setTimeout = (f, ms, ...a) => (ms === VOICE_STALL_MS ? ((stall = f), 0) : okTimer(f, ms, ...a));
      voice.buffer = null; voice.retryAt = 0; window.fetch = () => new Promise(() => {}); updateVoice(); const l1 = voiceToggleBtn.textContent;
      stall(); updateVoice(); const l2 = voiceToggleBtn.textContent;
      window.fetch = (u, o) => { opts.push(o && o.cache); return okFetch(u); }; voice.retryAt = 0; updateVoice(); await new Promise((ok) => okTimer(ok, 60)); updateVoice();
      window.setTimeout = okTimer; out.stall = [l1, l2, voiceToggleBtn.textContent, Boolean(voice.buffer), opts.join()];
      log.length = 0; voiceToggleBtn.click(); voiceToggleBtn.click(); updateVoice(); out.sample = [log.map((x) => x[0]).join(), voice.key];
      return out;
    }, mp3).catch((e) => ({ err: String(e) }));
    check('ボイス: 24本すべてに声が入り、間は無音で、割れていない', !r.err && r.n === 24 && r.bad.length === 0 && r.peak < 1, r);
    check('ボイス: 文字と同時に鳴り、言い終わるまで文字が残る。次の通話で止まり、そのあいだ BGM が下がる', !r.err && r.loaded && r.back[0] === 1 && /idol_back_/.test(r.back[1]) && r.back[2] && r.back[3] && r.back[4] < 1 && r.same === false && r.cut[0] === 'stop' && r.cut[1] && r.cut[2] === 1, r);
    check('ボイス: 数字の入る台詞は文字だけ。ON/OFF が保存され、メニューでは止まる。ページ例外なし', !r.err && r.textOnly && r.off[0] === 0 && r.off[1] === 'off' && /OFF/.test(r.off[2]) && r.menu === 'start,stop' && errors.length === 0, [r, errors]);
    check('ボイス: 読み込みが止まっても読み直して鳴る。ボタンに読込中・読込失敗が出て、ON にすると試しに1本鳴る', !r.err && /読込中/.test(r.stall[0]) && /読込失敗/.test(r.stall[1]) && /ON/.test(r.stall[2]) && r.stall[3] && r.stall[4] === 'reload' && r.sample[0] === 'start' && r.sample[1] === 'call.idol_kill_1', r);
    await ctx.close();
  }

  // --- 106. 通話の着信音（16q）: カテゴリごとに違う短い音。鳴り終わってから文字と声が出る。SE OFF なら待たない ---
  if (want('106')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(async () => {
      const out = { snd: {} }; renderer.render = () => {};
      for (const cat of ['idol', 'enemy', 'friend']) {
        const oc = new OfflineAudioContext(1, 22050, 44100); scheduleCommsRing(oc, oc.destination, cat, 0.01);
        const d = (await oc.startRendering()).getChannelData(0); let peak = 0, end = 0, zc = 0, lp = 0, lo = 0, all = 0;
        for (let i = 1; i < d.length; i++) { peak = Math.max(peak, Math.abs(d[i])); if (Math.abs(d[i]) > 0.002) end = i / 44100; if (d[i] * d[i - 1] < 0) zc++; lp += (d[i] - lp) * 0.08; lo += lp * lp; all += d[i] * d[i]; }
        out.snd[cat] = { peak, end: end - 0.01, zc, low: lo / all };
      }
      const rings = [], voices = [], keep = MechAudio.getContext, org = scheduleCommsRing;
      const vis = () => getComputedStyle(commsHud).visibility + (commsHud.classList.contains('glow-in') ? '+' : '');
      updateSoundscape = () => {}; updateBgm = () => {}; updateVoice = () => {}; getSoundEngine = () => null; getSoundOut = () => null; playVoice = (k, d) => { voices.push(d); };
      startMode('DUEL', { seed: 5 }); __step(2); resetIdolCalls(); updateIdolCalls = () => {};
      MechAudio.getContext = () => ({ state: 'running', currentTime: 3 }); scheduleCommsRing = (a, o, cat) => { rings.push(cat); }; voices.length = 0;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      const frames = () => { const v = [vis()]; for (let i = 0; i < 16; i++) { __step(1); v.push(vis()); } return [v[0], v.findIndex((x) => x === 'visible+')]; };
      showComms('call.idol_kill_1', 1, undefined, 'callname.idol'); out.idol = frames(); out.remain = commsState.remaining;
      showComms('call.guerrilla_kill_1', 2, undefined, 'callname.guerrilla'); out.enemy = frames();
      showComms('call.hq_start_test', 2, undefined, 'callname.hq'); out.friend = frames();
      showComms('call.hq_start_test', 2, undefined, 'callname.hq', 'enemy'); out.rings = rings.join(); out.voices = voices.slice();
      MechAudio.setEnabled(false); showComms('call.hq_start_test', 2, undefined, 'callname.hq'); out.off = [vis(), rings.length, voices[voices.length - 1]];
      MechAudio.setEnabled(true); MechAudio.getContext = keep; scheduleCommsRing = org;
      return out;
    }).catch((e) => ({ err: String(e) }));
    const S = r.snd || {};
    check('着信音: 3種類とも文字が出る前に鳴り終わり、割れず、高さがはっきり違う', !r.err && Object.values(S).every((s) => s.peak > 0.05 && s.peak < 0.6 && s.end < 0.15) && S.idol.zc > S.friend.zc * 1.3 && S.idol.zc > S.enemy.zc * 1.3 && S.enemy.low > S.friend.low * 1.3, r);
    check('着信音: 話者のカテゴリで鳴り分け、鳴り終わってから文字と声が出る。SE OFF なら待たない。ページ例外なし', !r.err && [r.idol, r.enemy, r.friend].every((f) => f[0] === 'hidden' && f[1] >= 8 && f[1] <= 11) && r.rings === 'idol,enemy,friend,enemy' && r.voices.every((v) => v === 0.15) && r.off[0] === 'visible+' && r.off[1] === 4 && r.off[2] === 0 && errors.length === 0, [r, errors]);
    await ctx.close();
  }

  // --- 110. 着地の衝撃（強さと材質）と、高速移動の風圧（14e-move-fx.js）---
  if (want('110')) {
    const out = {}, errs = [];
    for (const area of ['TOKYO_CITY', 'KAWASAKI']) {
      const { page, errors, ctx } = await openPage(browser, { area, shield: true });
      out[area] = await page.evaluate((area) => {
        const out = {}; renderer.render = () => {};
        startMode('DUEL', { seed: 9 }); __step(5); enemyAttackEnabled = false; autoFire = false; for (const e of enemies) if (e.mech) e.netControlled = true;
        const on = (l) => MOVE_FX[l].filter((s) => s.on).length, put = (x, y, z, vy, vz, air) => { mech.pos.set(x, y, z); mech.vel.set(0, vy, vz); mech.yaw = 0; mech.dropLocked = mech.catapultSkid = false; mech.isGrounded = !air; mech.state = air ? 'JUMP' : 'BOOST'; mech.stateTimer = 9; mech.boostGauge = 100; };
        const land = (x, z, v, top = 1) => { const h = getFxGround(x, top, z).floor; put(x, h + 3, z, 0, 0, true); __step(1); clearMoveFx(); frictionSparks.length = frictionClods.length = 0; hitFeedback.shake = 0; put(x, h + 0.4 + v * SIM_DT * 1.5, z, -v, 0, true); let q = null; const o = spawnLandingImpact;
          spawnLandingImpact = (...a) => { o(...a); q = q || { fall: +a[3].toFixed(1), at: a.slice(0, 3).map((v) => +v.toFixed(1)), mat: _fxGround.mat, puffs: on('puffs'), rings: on('rings'), cracks: on('cracks'), sparks: frictionSparks.length, chips: frictionClods.length }; }; __step(8); spawnLandingImpact = o; out.shake = Math.max(out.shake || 0, hitFeedback.shake); return q; };
        const wind = (x, z, v, y = null) => { clearMoveFx(); const h = getFxGround(x, 1, z).floor; let wall = 0, s0 = spawnMovePuff; spawnMovePuff = (...a) => { if (a[1] > h + 0.29) wall++; return s0(...a); };
          for (let i = 0; i < 12; i++) { put(x, h + (y || 0), z - v * SIM_DT * i, 0, -v, Boolean(y)); updateMoveWind(mech, SIM_DT); } spawnMovePuff = s0; return { puffs: on('puffs'), wall, mat: _fxGround.mat }; };
        if (area === 'TOKYO_CITY') {
          out.weak = land(-3, 78, 14); out.hard = land(-3, 78, 40); out.step = land(-3, 78, 2);
          const n = voxelTerrain.gridCount, k = [...voxelTerrain.cellMats.keys()].find((i) => [0, 3, 3 * n].every((d) => voxelTerrain.cellMats[i + d] === 6)); out.earth = land((k % n) - voxelTerrain.halfSpan + 2, Math.floor(k / n) - voxelTerrain.halfSpan + 2, 25, 4);
          out.open = wind(-3, 90, 31); out.slow = wind(-3, 90, 10); out.high = wind(-3, 90, 31, 9); out.wall = wind(-92.3, -82.5, 31);
          put(-3, 0, 90, 0, 0, false); __step(420); out.left = Object.keys(MOVE_FX).map((l) => MOVE_FX[l].filter((s) => s.on || s.mesh.visible).length);
        } else {
          out.water = land(-60, 168, 25); const r = obstacles.find((q) => q.fx === 'METAL' && q.halfW > 4 && q.halfD > 4 && q.topY > 4 && q.topY < 14); out.metal = land(r.x, r.z, 25, r.topY); out.wake = wind(-60, 168, 31);
        }
        return out;
      }, area).catch((e) => ({ err: String(e) }));
      errs.push(...errors); await ctx.close();
    }
    const T = out.TOKYO_CITY, K = out.KAWASAKI, ok = !T.err && !K.err;
    check('着地の衝撃: 落ちる速さで強くなり、小さな段差では出ない。アスファルト・土・水・金属で中身が変わり、ひびは硬い地面の強い着地だけ', ok && T.step.puffs === 0 && T.weak.mat === 'ASPHALT' && T.hard.puffs > T.weak.puffs && T.hard.chips > T.weak.chips && T.hard.cracks === 1 && T.weak.cracks === 0 && T.earth.mat === 'EARTH' && T.earth.sparks === 0 && T.earth.cracks === 0 && K.water.mat === 'WATER' && K.water.rings === 3 && K.water.sparks === 0 && K.metal.mat === 'METAL' && K.metal.sparks > 50 && K.metal.cracks === 0, out);
    check('着地ではカメラを揺らさない', ok && T.shake === 0 && K.shake === 0, [T.shake, K.shake]);
    check('風圧: 高速で地面のそばを通ると出て、遅い・高いときは出ない。壁のそばでは壁にも流れる。水面でも出る。全部消える。ページ例外なし', ok && T.open.puffs > 3 && T.open.wall === 0 && T.slow.puffs === 0 && T.high.puffs === 0 && T.wall.wall > 1 && K.wake.mat === 'WATER' && K.wake.puffs > 3 && T.left.every((n) => n === 0) && errs.length === 0, [out, errs]);
  }

  // --- 111. 近接攻撃の合図（15f）: 射程の外＝あと何m、射程内＝TAP、再装填中＝準備中。手の側に出て、触ると下へ通る ---
  if (want('111')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {}; localStorage.removeItem(MELEE_CUE_KEY); meleeCue.taps = 0;
      startMode('DUEL', { seed: 41 }); enemyAttackEnabled = false; autoFire = false; __step(2);
      const e = enemies.find((x) => x.mech), arms = { LEFT: 'BL', RIGHT: 'AR' }; e.netControlled = true;
      mech.dropLocked = mech.catapultSkid = false; Object.assign(mech.equippedArms, arms);
      const at = (d) => { e.pos.set(mech.pos.x, mech.pos.y, mech.pos.z - d); mech.lock.lockedTarget = e; };
      const free = () => { for (const a of ['left', 'right']) { mech.lock[a].reload = 1; mech.lock[a].reloadTimer = 0; mech.lock[a].recoilTimer = 0; } };
      const wait0 = getMeleeArmWait, see = () => { updateMeleeCue(); const b = meleeCueEl.getBoundingClientRect(); return [meleeCue.state, meleeCueParts.Main.textContent, meleeCueParts.Hint.hidden, Number(meleeCueEl.style.opacity), b.left + b.width / 2 > innerWidth / 2, getComputedStyle(meleeCueEl).display]; };
      free(); lastHandedSide = 'RIGHT';
      at(100); out.none = see(); at(45); out.far = see(); 
      const ready0 = getReadyMeleeArm; at(18);
      getReadyMeleeArm = () => null; getMeleeArmWait = () => 0.8; out.wait = see();
      getReadyMeleeArm = () => 'LEFT'; out.ready = see(); lastHandedSide = 'LEFT'; out.left = see();
      const b = meleeCueEl.getBoundingClientRect(); out.through = !meleeCueEl.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2));
      noteMeleeCueTap(); noteMeleeCueTap(); noteMeleeCueTap(); noteMeleeCueTap(); out.hint = [see()[2], localStorage.getItem(MELEE_CUE_KEY)];
      mech.dropLocked = true; out.drop = see()[0]; mech.dropLocked = false;
      radialState.menuOpen = true; out.menu = see()[0]; radialState.menuOpen = false;
      getReadyMeleeArm = ready0; getMeleeArmWait = wait0; free(); mech.equippedArms.RIGHT = 'BL';
      beginArmMelee(mech, 'LEFT', e); out.swing = see()[0]; mech.melee.t = MELEE_COMBO_OPEN + 0.01; at(18);
      out.combo = [canQueueMeleeCombo(mech), mech.melee.next || null, see()[0], meleeCueParts.Sub.textContent === tx('hud.melee_combo')];
      out.queued = [queueMeleeCombo(mech), mech.melee.next, see()[0]];
      return out;
    }).catch((e) => ({ err: String(e) }));
    check('近接の合図: 遠いと出ない。射程の外は「あと何m」、再装填中は「準備中」、出せるときだけ「TAP」', !r.err && r.none[0] === '' && r.none[5] === 'none' && r.far[0] === 'far' && /20|21/.test(r.far[1]) && r.wait[0] === 'wait' && r.ready[0] === 'ready' && r.ready[1] === 'TAP' && r.ready[3] === 0.8, r);
    check('近接の合図: 操作している手の側に出て、触ると下の画面へ通る。「どこでもOK」は3回まで', !r.err && r.ready[4] === true && r.left[4] === false && r.through && r.ready[2] === false && r.hint[0] === true && r.hint[1] === '3', r);
    check('近接の合図: 降下中・SWAP中・振っている途中は出ない。連続技を受け付けるあいだだけ出る。ページ例外なし', !r.err && r.drop === '' && r.menu === '' && r.swing === '' && r.combo[0] === true && r.combo[1] === null && r.combo[2] === 'ready' && r.combo[3] && r.queued[0] === true && r.queued[1] === 'RIGHT' && r.queued[2] === '' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 120. HUDエディタ: 2本指の長押しで画面ごと移動・重ね順・利き手で左右を入れ替えない指定 ---
  if (want('120')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(async () => {
      const out = {}, $ = (id) => document.getElementById(id), stage = $('hudEditStage'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
      const ev = (type, id, x, y) => stage.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true }));
      const box = (k, i = 0) => { __step(1); return { ...hudEditor.boxes.filter((b) => b.key === k)[i] }; };
      const all = () => { __step(1); return JSON.stringify(hudEditor.boxes.map((b) => [b.key, Math.round(b.x), Math.round(b.y), Math.round(b.w)])); };
      startMode('DUEL', { seed: 5 }); __step(30); openHudEditor(); __step(2);
      // 画面の移動
      selectHudPart('wname'); setHudEditWeapon({ arm: 'LEFT', slot: 'shoulder' }); const b0 = box('wname'), all0 = all(), lay0 = JSON.stringify(hudLayout.over);
      ev('pointerdown', 1, 195, 422); ev('pointerdown', 2, 300, 422); await wait(450); out.panning = $('hudEditOverlay').classList.contains('panning');
      ev('pointermove', 1, 195, 600); ev('pointermove', 2, 300, 600); ev('pointerup', 1, 195, 600); ev('pointerup', 2, 300, 600);
      out.pan = [hudEditor.pan.x, hudEditor.pan.y, Math.round(threeCanvas.getBoundingClientRect().top), Math.round($('hudEditOverlay').getBoundingClientRect().top)].join();
      out.same = all() === all0 && JSON.stringify(hudLayout.over) === lay0 && hudEditor.sel === 'wname' && hudEditor.weapon.slot === 'shoulder';
      const px = b0.x + b0.w / 2, py = b0.y + b0.h / 2 + 178; ev('pointerdown', 1, px, py); ev('pointermove', 1, px + 5, py + 20); ev('pointermove', 1, px + 10, py + 40); ev('pointerup', 1, px + 10, py + 40);
      { const b1 = box('wname'); out.drag = [Math.round(b1.x - b0.x), Math.round(b1.y - b0.y)].join(); }      // 画面の端で止まっている名前も、指と同じだけ動く
      setHudEditPreview(true); out.view = viewportEl.style.translate; setHudEditPreview(false);
      $('hudEditPanResetBtn').click(); out.panReset = viewportEl.style.translate === '' && $('hudEditPanResetBtn').hidden;
      selectHudPart('timer'); ev('pointerdown', 1, 100, 400); ev('pointerdown', 2, 200, 400); ev('pointermove', 2, 250, 400); ev('pointerup', 2, 250, 400); ev('pointerup', 1, 100, 400); out.pinch = getHudPart(hudEditor.sel).s;
      hudLayout.over = { portrait: {}, landscape: {} }; applyHudLayout();
      // 重ね順: 変える前は何も付かない。変えると全部が1つの並びになり、位置は動かない
      selectHudPart('comms'); const a0 = all(); out.off = !document.body.classList.contains('hud-layers') && !document.querySelector('.hud-layer') && commsHud.style.zIndex === '';
      const up = () => document.querySelector('[data-layer="up"]').click(), down = () => document.querySelector('[data-layer="down"]').click();
      up(); out.up = [+getComputedStyle(commsHud).zIndex > +getComputedStyle(mode120TimerBanner).zIndex, document.body.classList.contains('hud-layers'), all() === a0].join();
      down(); out.down = +getComputedStyle(commsHud).zIndex < +getComputedStyle(mode120TimerBanner).zIndex; $('hudEditResetBtn').click(); out.down = out.down && getHudOrder().join() === HUD_ORDER.join() && !hudLayout.over.portrait.comms && !document.body.classList.contains('hud-layers');
      // どの部品も、最前面にすれば全部より手前・最背面なら全部より奥。入れ物が重なりの単位になっていない
      const el = (k) => (k in hudLayers.cv ? hudLayers.cv[k].el : document.getElementById((HUD_LAYER_ELS[k] || [HUD_PART_BY_KEY[k].svg ? HUD_PART_BY_KEY[k].svg[0] + 'Layer' : HUD_PART_BY_KEY[k].els[0]])[0]));
      const trapped = (e) => { for (let q = e.parentElement; q && q.id !== 'viewport'; q = q.parentElement) { const c = getComputedStyle(q); if (c.zIndex !== 'auto' || c.opacity !== '1' || c.transform !== 'none' || c.translate !== 'none' || c.filter !== 'none') return true; } return false; };
      reticleShift.x = 20; reticleShift.y = 10; placeReticleShift(); const before = all(); out.bad = [];
      for (const k of HUD_ORDER) for (const op of ['top', 'bottom']) {
        selectHudPart(k); __step(1); moveHudLayer(op); __step(1);
        if (!hudLayers.on) continue;      // 元の並びに戻った（いちばん奥の部品を、いちばん奥へ）
        const zs = HUD_ORDER.filter((q) => q === k || !['foe_name', 'foe_wname', 'cover', 'vault', 'foe_gauge'].includes(q)).map((q) => [q, +getComputedStyle(el(q)).zIndex, trapped(el(q))]);
        const mine = zs.find((q) => q[0] === k)[1];
        if (getHudOrder()[op === 'top' ? HUD_ORDER.length - 1 : 0] !== k || zs.some((q) => q[2] || (q[0] !== k && (op === 'top' ? q[1] >= mine : q[1] <= mine)))) out.bad.push(k + op);
      }
      selectHudPart('comms'); out.shift = all() === before;
      $('hudEditResetAllBtn').click(); reticleShift.x = reticleShift.y = 0; placeReticleShift(); out.back = all() === a0 && [...document.querySelectorAll('.hud-layer')].every((c) => c.hidden);
      // 試合中もそのまま効き、保存と読み直しで残る。古い保存（z・h が無い）も読める
      moveHudLayer('top'); selectHudPart('gauge'); $('hudEditSwapHandBtn').click();
      out.save = JSON.stringify(parseHudOverrides(JSON.parse(localStorage.getItem('bm.hudLayout.v1')))) === JSON.stringify(hudLayout.over);
      out.old = JSON.stringify(parseHudOverrides({ portrait: { swap: { x: 1, y: 2, s: 1, a: 0.5 } } }).portrait.swap); out.exp = /comms: \{ z: 24 \}/.test(buildHudLayoutExport()) && /gauge: \{ h: 1 \}/.test(buildHudLayoutExport());
      // 左右の固定: 左手にしても自機ゲージは動かない。固定しない近接の合図は動く。入れ替わらない部品ではボタンが押せない
      const side = (k) => { for (let i = 0; i < 60; i++) { mechGaugeView.time -= 50; __step(1); } return box(k).x; };
      const hand = (h) => { lastHandedSide = h; resizeViewport(); __step(1); };
      hand('RIGHT'); const g0 = side('gauge'); selectHudPart('mcue'); const m0 = box('mcue').x; hand('LEFT'); const m1 = box('mcue').x; selectHudPart('gauge'); const g1 = side('gauge');
      $('hudEditSwapHandBtn').click(); const g2 = side('gauge'); $('hudEditSwapHandBtn').click(); hand('RIGHT'); const g3 = side('gauge');
      out.hand = [Math.abs(g1 - g0) < 2, m1 < m0 - 50, g2 > g0 + 50, Math.abs(g3 - g2) < 2].join();
      selectHudPart('toast'); out.none = $('hudEditSwapHandBtn').disabled;
      closeHudEditor(); __step(5); drawOverlay2D(); out.play = document.body.classList.contains('hud-layers') && !hudLayers.cv.compass.el.hidden && +getComputedStyle(commsHud).zIndex === 32 && viewportEl.style.translate === '';
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(200);
    const q = await page.evaluate(() => {
      resizeViewport(); __step(2); const x = (e) => { __step(1); const b = e.getBoundingClientRect(); return Math.round(b.left + b.width / 2); }, hand = (h) => { lastHandedSide = h; resizeViewport(); __step(1); };
      centerSwapBtn.style.transition = 'none'; hand('RIGHT'); const a = [x(centerSwapBtn), x(pilotBadgeDock)]; hand('LEFT'); const b = [x(centerSwapBtn), x(pilotBadgeDock)];
      setHudPart('swap', { h: 1 }); setHudPart('badge', { h: 1 }); hand('LEFT'); const c = [x(centerSwapBtn), x(pilotBadgeDock)];
      hudLayout.over = { portrait: {}, landscape: {} }; applyHudLayout(); saveHudLayout(); return { a, b, c };
    }).catch((e) => ({ err: String(e) }));
    check('HUDエディタ: 2本指の長押しで画面ごと動き、パネルは動かない。HUD の値は変わらず、ずらしたまま部品を動かせる・見る・戻す', !r.err && r.panning && r.pan === '0,178,178,0' && r.same && r.drag === '10,40' && r.view === '' && r.panReset && r.pinch === 1.5, r);
    check('HUDエディタ: 重ね順はどの部品でも最前面・最背面にでき、位置は動かない。元の並びに戻せば何も付かない', !r.err && r.off && r.up === 'true,true,true' && r.down && r.bad.length === 0 && r.shift && r.back, r);
    check('HUDエディタ: 重ね順と左右の固定は、保存・書き出しされ、試合中も効く。古い保存も読める', !r.err && r.save && r.old === '{"x":1,"y":2,"s":1,"a":0.5,"z":17,"h":0}' && r.exp && r.play, r);
    check('HUDエディタ: 左右を固定した部品だけ、手が替わっても動かない（縦: 自機ゲージ、横: SWAP・名前）。ページ例外なし', !r.err && r.hand === 'true,true,true,true' && r.none && !q.err && q.a[0] !== q.b[0] && q.a[1] !== q.b[1] && q.c.join() === q.a.join() && errors.length === 0, { r, q, errors });
    await ctx.close();
  }

  // --- 130. 撃破中は照準・ゲージ・武器の HUD を消し、再出撃の射出中に順番に立ち上げる（15h） ---
  if (want('130')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true, hudBoot: true });
    const r = await page.evaluate(() => {
      const out = {}, $ = (id) => document.getElementById(id), vis = (e) => getComputedStyle(e).visibility === 'visible'; renderer.render = () => {};
      const parts = () => [reticleBox, $('hudArmLeft'), $('hudArmRight'), $('hudBoost'), $('mechGauge'), shieldArcPct, armorGaugeLabel, centerSwapBtn];
      startMode('DUEL', { seed: 5 }); enemyAttackEnabled = false; __step(150);
      const e = enemies.find((x) => x.mech); lockSystem.lockedTarget = e; __step(2); out.before = parts().every(vis);
      setRadialMenuOpen(true); __step(2); let frames = 0; const org = drawLockBrackets; drawLockBrackets = () => { frames++; };
      destroyPlayerMech(); out.now = [parts().some(vis), radialState.menuOpen]; lockSystem.lockedTarget = e; __step(5);
      let any = false, names = 0, k = 0; while (mech.isDestroyed && k++ < 900) { any = any || parts().some(vis); names += weaponLabels.boxes.length; __step(1); }
      out.down = [any, names, frames, isRespawnScreenShown()].join(); drawLockBrackets = org;
      out.start = [hudBoot.on, document.body.classList.contains('hud-boot'), document.body.classList.contains('mech-down'), mech.dropLocked, mech.hp === mech.maxHp, armorArcPct.textContent].join();
      const pct = [], arm = []; let hit = 0, lock = -1; out.grow = [];
      for (let i = 0; i < 130; i++) { pct.push(parseInt(armorArcPct.textContent, 10)); arm.push(Number(bottomArcFill.style.strokeDashoffset)); hit += armorHudState.hit > 0 || shieldHudState.hit > 0 ? 1 : 0; if (lock < 0 && !mech.dropLocked) lock = i; if (i === 20 || i === 80) out.grow.push(weaponLabels.boxes.length); __step(1); }
      out.rise = pct.every((v, i) => !i || v >= pct[i - 1]) && pct[0] === 0 && pct[129] === 100 && arm[0] > arm[60] && hit === 0; out.lock = lock;
      out.end = !hudBoot.on && !document.body.classList.contains('hud-boot') && getHudBootFill('armor') === 1 && isHudBootReady() && parts().every(vis);
      destroyPlayerMech(); __step(3); mech.respawnTimer = 0; mech.wreckTimer = 0; for (let i = 0; i < 400 && mech.isDestroyed; i++) __step(1); __step(3); out.again = hudBoot.on; destroyPlayerMech(); __step(2); out.cut = !hudBoot.on && document.body.classList.contains('mech-down');
      // 試合開始: どのマップでも立ち上がる。やり直しても始めから。css の動きは hudBoot.t と同じ時計
      startMode('DUEL', { seed: 6 }); __step(1); out.ground = [hudBoot.on, mech.dropLocked, document.body.classList.contains('mech-down')].join(); startFingerTune(); out.practice = hudBoot.on; endFingerTune();
      switchBattleArea('VOXEL_CITY'); startMode('DUEL', { seed: 6 }); const s0 = [hudBoot.on, mech.dropLocked, hudBoot.anims !== null]; __step(30); const t0 = hudBoot.t, c0 = hudBoot.anims.every((a) => a.playState === 'paused' && Math.abs(a.currentTime - t0 * 1000) < 1);
      startMode('DUEL', { seed: 7 }); out.open = [...s0, t0 > 0.4, c0, hudBoot.t === 0, armorArcPct.textContent !== '' && mech.hp === mech.maxHp].join(); __step(125); out.openEnd = !hudBoot.on && armorArcPct.textContent === '100%' && parts().every(vis);
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('撃破の瞬間から再出撃まで、照準・ゲージ・武器名・SWAP・敵の枠が消える。換装メニューも閉じる', !r.err && r.before && r.now.join() === 'false,false' && /^false,0,0,/.test(r.down), r);
    check('再出撃で HUD が立ち上がる: ゲージは 0% から減らずに上がり、機体の値は最初から満タン。武器名は遅れて出る', !r.err && r.start === 'true,true,false,true,true,0%' && r.rise && r.grow[0] === 0 && r.grow[1] >= 2, r);
    check('HUD の立ち上がり: 出撃でも出る（射出の無いマップでも）。指の癖の調整では出ない', !r.err && r.ground === 'true,false,false' && !r.practice && r.open === 'true,true,true,true,true,true,true' && r.openEnd, r);
    check('HUD の立ち上がり: 終わると何も残らない・途中で撃破されたら止まる。ページ例外なし', !r.err && r.end && r.again && r.cut && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 134. 3D の解像度の設定（LOW 40% / NORMAL 60% / HIGH 80% / ULTRA 100%。HUD は変わらない） ---
  if (want('134')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true }); resizeViewport();   // スマホと同じ画素密度
      const gl = renderer.getContext(), dpr = Math.min(devicePixelRatio, 2), { w, h } = getViewportSize(), out = { dpr };
      const st = () => { __step(2); return [gl.drawingBufferWidth / (w * dpr), gl.drawingBufferHeight / (h * dpr), overlay2d.width / (w * dpr), threeCanvas.getBoundingClientRect().width / w].map((v) => v.toFixed(2)).join() + ' ' + [...document.querySelectorAll('#renderQualityBtns [aria-pressed="true"]')].map((b) => b.textContent).join(); };
      const pick = (q) => { document.querySelector(`#renderQualityBtns [data-quality="${q}"]`).click(); return st() + ' ' + localStorage.getItem('bm.renderQuality.v2'); };
      renderer.render = () => {}; startMode('TEST', { seed: 3 }); out.def = st(); out.ultra = pick('ULTRA'); __step(90, 40); out.drop = [renderScale.current]; __step(600, 40); out.drop.push(renderScale.current); out.high = pick('HIGH');
      __step(90, 40); out.dropHigh = renderScale.current < renderScale.max; out.low = pick('LOW'); __step(90, 40); out.lowSlow = st(); resizeViewport(); out.lowResize = st();
      out.normal = pick('NORMAL'); __step(90, 40); out.normalSlow = st(); return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('3Dの解像度: 既定は NORMAL 60%。LOW 40%・HIGH 80%・ULTRA 100% を選べて保存される。HUD と表示の大きさは変わらない', !r.err && r.def === '0.60,0.60,1.00,1.00 NORMAL 60%' && r.ultra === '1.00,1.00,1.00,1.00 ULTRA 100% ULTRA' && r.high === '0.80,0.80,1.00,1.00 HIGH 80% HIGH' && r.low === '0.40,0.40,1.00,1.00 LOW 40% LOW' && r.normal === '0.60,0.60,1.00,1.00 NORMAL 60% NORMAL', r);
    check('3Dの解像度: 重いとき自動で下がるのは HIGH・ULTRA だけで、NORMAL まで。LOW・NORMAL は選んだ値のまま。ページ例外なし', !r.err && r.drop[0] < 2 && Math.abs(r.drop[1] - 1.2) < 0.01 && r.dropHigh && r.lowSlow === '0.40,0.40,1.00,1.00 LOW 40%' && r.lowResize === r.lowSlow && r.normalSlow === r.def && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 156. 設定「なめらかさ」（60 / 30fps）と「モーションブラー」 ---
  if (want('156')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, real = renderer.render; let draws = 0; const count = () => { renderer.render = () => { draws++; }; };
      setRenderQuality('LOW'); startMode('TEST', { seed: 3 }); autoFire = false; enemyAttackEnabled = false; count();
      const run = (n, ms) => { __step(4, ms); const t0 = simTick; draws = 0; __step(n, ms); return [draws, simTick - t0]; };
      const pick = (f) => { document.querySelector(`#frameRateBtns [data-fps="${f}"]`).click(); return [frameRate.fps, localStorage.getItem('bm.frameRate.v1'), [...document.querySelectorAll('#frameRateBtns [aria-pressed="true"]')].map((b) => b.dataset.fps).join()].join(); };
      out.def = frameRate.fps; out.a = [run(120, 16.667), run(240, 8.3335), run(180, 11.111)];
      out.p30 = pick(30); out.b = [run(120, 16.667), run(240, 8.3335), run(180, 11.111)];
      setRenderQuality('HIGH'); renderScale.max = renderScale.current = renderScale.ceiling = 2; __step(400, 16.667); out.scale = renderScale.current;      // 30fps にしただけで、解像度が自動で下がらない
      setRenderQuality('LOW'); out.p60 = pick(60);
      // モーションブラー
      const b = document.getElementById('motionBlurBtn'); renderer.render = real;
      out.mbDef = [MOTION_BLUR.on, b.textContent]; b.click(); out.mbOn = [MOTION_BLUR.on, b.textContent, localStorage.getItem('bm.motionBlur.v1')];
      const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = () => { const q = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, q); return q; };
      const diff = () => { renderer.render(scene, camera); const y = camera.rotation.y; const A = px(); let d = 0, n = 0; MOTION_BLUR.on = false; renderer.render(scene, camera); const B = px(); MOTION_BLUR.on = true; for (let k = 0; k < A.length; k += 4) { d += Math.abs(A[k] - B[k]) + Math.abs(A[k + 1] - B[k + 1]); n++; } return +(d / n).toFixed(2); };
      const frame = (turn) => { renderer.render = () => {}; __step(1, 16.667); renderer.render = real; renderer.render(scene, camera); renderer.render = () => {}; __step(1, 16.667); renderer.render = real; camera.rotation.y += turn; camera.updateMatrixWorld(); const d = diff(); return [d, +MOTION_BLUR.amount.toFixed(2)]; };
      for (let k = 0; k < 40; k++) { renderer.render = () => {}; __step(1); } renderer.render = real; mech.vel.set(0, 0, 0);
      out.still = frame(0); out.turn = frame(0.05); out.cut = frame(1.5); out.err = gl.getError();
      b.click(); out.mbOff = [MOTION_BLUR.on, localStorage.getItem('bm.motionBlur.v1')]; __step(2); out.deep = Boolean(POST_FX.rt.depthTexture);
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    const near = (q, n) => Math.abs(q[0] - n) <= 2 && Math.abs(q[1] - 120) <= 2;
    check('なめらかさ: 既定は 60fps。60・90・120Hz のどの画面でも、選んだ枚数だけ描き、ゲームの進みは変わらない', !r.err && r.def === 60 && r.a.every((q) => near(q, 120)) && r.b.every((q) => near(q, 60)), r);
    check('なめらかさ: 選ぶと保存され、30fps でも解像度は勝手に下がらない', r.p30 === '30,30,30' && r.p60 === '60,60,60' && r.scale === 2, r);
    check('モーションブラー: 既定は OFF。切り替えて保存できる。カメラが動いたときだけぼけ、止まっているとき・場面の切り替わりではぼけない', !r.err && !r.mbDef[0] && r.mbOn[0] && r.mbOn[2] === 'on' && r.turn[0] > 0.3 && r.still[0] < r.turn[0] * 0.4 && r.cut[0] < r.turn[0] * 0.4 && r.cut[1] === 0 && !r.mbOff[0] && r.mbOff[1] === 'off' && !r.deep, r);
    check('なめらかさ・モーションブラー: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 135. 手前の遮蔽物の乗り越え（11l-vault.js）: 下フリックでカメラ側へ越え、反対側でカバーに入る ---
  if (want('135')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false; lockSystem.manualUnlockCooldown = 999;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const flick = { type: 'FLICK', dx: 0, dy: 90 }, far = () => { e.mech.pos.set(-60, 0, 90); e.mech.vel.set(0, 0, 0); };
      // 遮蔽物の奥（-z 側）に立ち、視点は -z（遮蔽物はカメラ側）
      const put = (m, c, yaw = 0) => { m.vel.set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.vault = null; m.melee = null; m.state = 'IDLE'; m.stateTimer = 0; m.yaw = yaw; m.pitch = 0; m.boostGauge = 100; m.aim.pendingYaw = 0; const z = c.z - c.halfD - MECH_RADIUS - 0.05; m.pos.set(c.x, getGroundHeightAt(c.x, z), z); m.isGrounded = true; m.commands.length = 0; __step(20); return isCoverActive(m); };
      const go = (m, rig, c, during = null) => {
        const g0 = m.boostGauge, q = { n: 0, inside: 0, jump: 0, top: 0, pose: 0 }; queueMechCommand(m, flick); let p = m.pos.clone();
        for (let i = 0; i < 75; i++) { __step(1); if (during) during(i); if (isMechVaultClimbing(m)) q.n++; else if (q.n && q.at === undefined) { q.at = i; q.cover = isCoverActive(m) && m.cover.obs === c; }
          if (m.pos.y < c.topY - 0.02 && Math.abs(m.pos.z - c.z) < c.halfD + 0.3) q.inside++;
          q.jump = Math.max(q.jump, m.pos.distanceTo(p)); p = m.pos.clone(); q.top = Math.max(q.top, m.pos.y - c.topY); q.pose = Math.max(q.pose, rig.frame.mo.vw || 0); }
        q.gap = m.pos.z - c.z - c.halfD - MECH_RADIUS; q.stay = isCoverActive(m); q.used = Math.round(g0 - m.boostGauge); q.yaw = m.yaw; q.w = rig.frame.mo.cv.w; q.front = Boolean(getVaultPlan(m)); return q;
      };
      const c = obstacles.filter((o) => o.isWaistHigh && o.halfD < 1)[0]; far(); resetLockState(null);
      out.cov = put(mech, c); out.go = go(mech, playerRig, c);
      put(mech, c, 0.7); out.oblique = go(mech, playerRig, c);
      put(mech, c); out.next = go(mech, playerRig, c, (i) => { if (i === 25) queueMechCommand(mech, { type: 'FLICK', dx: 90, dy: 0 }); }); out.nextX = mech.pos.x - c.x;
      // 遮蔽物が正面にあるときの下フリックは、ふだんの後退。反対側がふさがっていれば乗り越えない
      put(mech, c, Math.PI); queueMechCommand(mech, flick); __step(3); out.normal = [Boolean(mech.vault), mech.vel.z < -8];
      put(mech, c); const wall = { ...c, z: c.z + c.halfD + 1.5, halfD: 0.5, topY: c.topY + 4, isWaistHigh: false }; obstacles.push(wall); out.wall = getVaultPlan(mech, true); obstacles.pop(); out.noWall = Boolean(getVaultPlan(mech, true));
      far(); mech.pos.set(60, 0, 60); __step(2); put(e.mech, c); out.rival = go(e.mech, e.rig, c);
      const v = new DataView(new ArrayBuffer(NET_MECH_BYTES)); put(e.mech, c); queueMechCommand(e.mech, flick); __step(3); netWriteMech(v, 0, e.mech, 500, 0); const s = netReadMech(v, 0); e.mech.vault = null; e.mech.netPrevVis = 0; netApplyOpponentVisual(e.mech, s); out.net = [e.mech.vault.mirror, e.mech.vault.back]; e.mech.netMirror = false; e.mech.vault = null;
      far(); put(mech, c); queueMechCommand(mech, flick); __step(20); mech.shield = 0; damagePlayer(5000, mech.pos.clone(), 0); __step(3); out.dead = [mech.isDestroyed, mech.vault];
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const ok = (q) => q && q.n >= 30 && q.n <= 50 && q.inside === 0 && q.jump < 0.7 && q.top < 0.6 && q.pose > 0.9 && q.cover && q.stay && Math.abs(q.gap) < 0.1 && q.w > 0.9 && q.front;
    check('手前の遮蔽物: 下フリックで乗り越え、反対側でカバーに入る（ライバル機でも）。体は入らず、位置は飛ばず、視点の向きは変わらない', !r.err && r.cov && ok(r.go) && Math.abs(r.go.yaw) < 1e-6 && ok(r.oblique) && ok(r.rival), r);
    check('手前の遮蔽物: 途中のフリックは着地してから効く。遮蔽物が正面なら後退、反対側がふさがっていれば乗り越えない。撃破で終わる', !r.err && r.next.inside === 0 && r.nextX > 3 && !r.normal[0] && r.normal[1] && r.wall === null && r.noWall && r.dead[0] && !r.dead[1], r);
    check('手前の遮蔽物: 対人VS の相手にも姿勢が届く。ページ例外なし', !r.err && r.net[0] && r.net[1] && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 136. ライバル機の武器の持ち替え（11e の updateRivalSwap）: 距離と攻め方に合わせて替える・撃っている途中は替えない・持っていない武器は使わない・攻撃なしと対人VS では替えない ---
  if (want('136')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, rv = () => enemies.find((e) => e.mech), D = TEST_LOADOUT_PRESETS.DEFAULT;
      const go = (rival, attack = true) => { Object.assign(testBattleOptions, { attack, enemies: 'RIVAL_ONLY', own: copyTestLoadout(D), rival: { LEFT: { ...rival.LEFT }, RIGHT: { ...rival.RIGHT } } }); startTestBattle(); __step(2); const e = rv(); e.mech.dropLocked = mech.dropLocked = false; return e; };
      // 距離と攻め方だけを決めて、持ち替えの判断を回す
      const run = (e, dist, near, sec = 20) => { const seen = { LEFT: {}, RIGHT: {} }; e.swap = null; for (let i = 0; i < sec * 60; i++) { updateRivalSwap(e, 1 / 60, dist); e.swap.near = near; e.swap.stance = 9; for (const c of e.mech.commands.splice(0)) execMechCommand(e.mech, c); if (i > 90) for (const a of ['LEFT', 'RIGHT']) seen[a][e.mech.equippedArms[a]] = 1; } return ['LEFT', 'RIGHT'].map((a) => Object.keys(seen[a]).sort().join('+')).join('|'); };
      let e = go(D);
      out.close = run(e, 12, true); out.far = run(e, 90, false); out.max = run(e, 185, false);
      const lk = e.mech.lock.left, now = e.mech.equippedArms.LEFT; lk.burstRemaining = 2; run(e, 5, true, 3); out.busy = e.mech.equippedArms.LEFT === now; lk.burstRemaining = 0;
      const start = { ...testLoadout.rivalCarry.slots }; resetAll(); out.restart = [rv().mech.equippedArms.LEFT, rv().mech.equippedArms.RIGHT, start.LEFT, start.RIGHT].join();
      e = go(TEST_LOADOUT_PRESETS.MELEE); out.melee = run(e, 90, false);
      e = go({ LEFT: makeTestArm('AR', 'AR', 'NONE', 'lower'), RIGHT: makeTestArm('BL', 'SG', 'NONE', 'lower') }); out.own = run(e, 60, false) + ' ' + run(e, 12, true); out.slot = e.mech.carry.loadout.RIGHT[e.mech.carry.slots.RIGHT] === e.mech.equippedArms.RIGHT;
      // 本番の流れ: 1分戦わせて、替えた武器で撃つ・斬る。攻撃なしでは替えない
      const fight = (sec) => { const k = new Set(), f0 = fireArmShot; fireArmShot = (...a) => { if (!a[3].isLocal) k.add(a[3].equippedArms[a[0]]); return f0(...a); }; const arms = new Set(); for (let i = 0; i < sec * 60; i++) { mech.hp = mech.maxHp = 1e6; __step(1); const q = rv(); arms.add(q.mech.equippedArms.LEFT + q.mech.equippedArms.RIGHT); } fireArmShot = f0; return [arms.size, k.size]; };
      go(D); out.fight = fight(45); go(D, false); out.off = fight(8);
      return out;
    }).catch((x) => ({ err: String(x) }));
    check('ライバル機の持ち替え: 詰めるときは近接とショットガン、離れるときは銃と背中の武器。遠すぎれば届く武器だけ', !r.err && r.close === 'BL|SG' && /AR/.test(r.far) && /GR/.test(r.far) && /ATR/.test(r.far) && !/BL|SG/.test(r.far) && /ATR/.test(r.max), r);
    check('ライバル機の持ち替え: 撃っている途中は替えない・付けていない武器は使わない・1つしか無ければ替えない・やり直すと最初の武器', !r.err && r.busy && r.melee === 'BL|NONE' && r.own.split(' ')[0].startsWith('AR|') && !/GR|ATR|PB/.test(r.own) && r.slot && r.restart === 'BL,AR,lower,upper', r);
    check('ライバル機の持ち替え: 試合の中で替えて撃つ。敵の攻撃なしでは替えない。ページ例外なし', !r.err && r.fight[0] >= 4 && r.fight[1] >= 2 && r.off[0] === 1 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 137. 近接攻撃のヒットストップ（11h）: 当たった瞬間、攻撃した機体だけが止まる ---
  if (want('137')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}; renderer.render = () => {};
      startMode('DUEL', { seed: 41 }); __step(5); enemyAttackEnabled = false; autoFire = false;
      const e = enemies.find((x) => x.mech), rm = e.mech; e.netControlled = true;
      const run = (o = {}) => {
        const A = o.rival ? rm : mech, D = o.rival ? mech : rm, rig = o.rival ? e.rig : playerRig;
        for (const m of [mech, rm]) { cancelMeleeAttack(m); clearMeleeState(m); m.blow = null; m.blowEndTick = undefined; m.commands.length = 0; m.state = 'IDLE'; m.dropLocked = m.catapultSkid = false; m.boostGauge = 100; m.overheated = false; m.isGrounded = true; m.equippedArms.LEFT = o.w || 'BL'; exitCoverState(m); }
        const put = () => { A.pos.set(60, 0, 70); D.pos.set(60, 0, 70 - (o.miss ? 24 : 7)); A.yaw = 0; D.yaw = Math.PI; A.vel.set(0, 0, 0); D.vel.set(0, 0, 0); };
        put(); A.lock.lockedTarget = o.rival ? playerAsTarget : e; __step(100); put(); A.lock.left = createArmLockState(); mech.hp = mech.maxHp = 99999; e.hp = e.maxHp = 99999; __step(1); put();
        const q = { n: 0, still: true, t: true, foe: 0, time: 0, move: 0 }; queueMechCommand(A, { type: 'TAP' });
        const hand = () => rig.frame.node.lowerarm_l.getWorldPosition(new THREE.Vector3()); let last = null;
        for (let i = 0; i < 70; i++) {
          if (o.miss && i === 12) queueMechCommand(D, { type: 'FLICK', dx: 90, dy: 0 });
          const s = { p: A.pos.clone(), h: hand(), t: A.melee && A.melee.t, d: D.pos.clone(), time: simTime };
          if (o.flick && q.n === 2 && !q.sent) { q.sent = true; queueMechCommand(A, { type: 'FLICK', dx: 90, dy: 0 }); }
          __step(1);
          if (isMeleeHitStopped(A)) { q.n++; q.still = q.still && A.pos.distanceTo(s.p) < 1e-6 && hand().distanceTo(s.h) < 1e-4; q.t = q.t && A.melee.t === s.t; q.foe += D.pos.distanceTo(s.d); q.time += simTime - s.time; last = i; }
          else if (last === i - 1) q.move = Math.max(q.move, hand().distanceTo(s.h));
        }
        q.end = A.melee === null; q.x = Math.abs(A.pos.x - 60); return q;
      };
      out.bl = run(); out.pb = run({ w: 'PB' }); out.rival = run({ rival: true }); out.miss = run({ miss: true }); out.flick = run({ flick: true });
      const keep = MECH_PARAMS.MELEE_HIT_STOP; MECH_PARAMS.MELEE_HIT_STOP = 0; out.off = run(); MECH_PARAMS.MELEE_HIT_STOP = keep;
      { clearMeleeState(rm); rm.pos.set(60, 0, 70); rm.yaw = 0; mech.pos.set(60, 0, 67); rm.equippedArms.LEFT = 'BL'; mech.vel.set(0, 0, 0); rm.vel.set(0, 0, 0); mech.blow = rm.blow = null; mirrorMeleeAttack(rm, 'LEFT'); let n = 0; for (let i = 0; i < 60; i++) { __step(1); if (isMeleeHitStopped(rm)) n++; } out.mirror = n; }
      return out;
    }).catch((x) => ({ err: String(x.stack || x) }));
    const ok = (q, a, b) => q && q.n >= a && q.n <= b && q.still && q.t && q.foe > 0.5 && q.time > 0.05 && q.move > 0.001 && q.end;
    check('ヒットストップ: 当たると攻撃した機体だけが約0.1秒（杭は約0.14秒）止まり、続きから動く。相手は吹き飛び続ける。ライバル機・対人VS の相手も同じ', !r.err && ok(r.bl, 5, 6) && ok(r.pb, 7, 9) && ok(r.rival, 5, 6) && r.mirror >= 4, r);
    check('ヒットストップ: 空振りでは止まらない。止まっている途中のフリックですぐ抜けられる。0 にすると無くなる。ページ例外なし', !r.err && r.miss.n === 0 && r.flick.n <= 3 && r.flick.x > 3 && r.off.n === 0 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 139. 乗り越えの案内（15i）: カバー中に、越えられる向きだけを矢印と入力の名前で示す。示した入力で本当に越える ---
  if (want('139')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, H = Math.PI / 2, G = vaultGuide; renderer.render = () => {};
      startMode('DUEL', { seed: 43 }); __step(3); autoFire = false; enemyAttackEnabled = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true;
      const c = obstacles.filter((o) => o.isWaistHigh)[0], m = mech;
      const put = (yaw) => { e.mech.pos.set(-60, 0, 90); e.mech.vel.set(0, 0, 0); lockSystem.lockedTarget = null; m.vel.set(0, 0, 0); m.dropLocked = m.catapultSkid = false; m.vault = m.melee = m.coverSnap = null; m.state = 'IDLE'; m.stateTimer = 0; m.yaw = yaw; m.pitch = 0; m.boostGauge = 100; m.aim.pendingYaw = 0; m.pos.set(c.x, 0, c.z + c.halfD + MECH_RADIUS + 0.05); m.isGrounded = true; m.commands.length = 0; __step(30); };
      const seen = () => G.boxes.map((b) => b.way).join(), cmd = { up: { type: 'TAP' }, down: { type: 'FLICK', dx: 0, dy: 90 }, left: { type: 'FLICK', dx: -90, dy: 0 }, right: { type: 'FLICK', dx: 90, dy: 0 } };
      out.ways = [0, Math.PI, H, -H].map((y) => { put(y); return seen(); }); put(0.95); out.diag = seen();
      const W = getViewportSize(); out.inside = [0, Math.PI, H, -H].every((y) => { put(y); return G.boxes.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= W.w && b.y + b.h <= W.h); });
      out.works = [0, Math.PI, H, -H].map((y) => { put(y); const way = seen(); queueMechCommand(m, cmd[way] || { type: 'TAP' }); __step(2); const v = Boolean(m.vault); __step(12); return [v, G.boxes.length].join(':'); }).join();
      put(0); const roof = { ...c, baseY: c.topY + 1, topY: c.topY + 3, isWaistHigh: false, passUnder: true }; obstacles.push(roof); __step(20); out.roof = [isCoverActive(m), seen()].join(); obstacles.pop();
      put(0); setRadialMenuOpen(true); __step(20); out.menu = seen(); setRadialMenuOpen(false); __step(20);
      m.pos.set(60, 0, 70); __step(30); out.open = [isCoverActive(m), seen()].join();
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('乗り越えの案内: 前は上矢印・手前は下・横は左右。斜めなら両方出て、画面からはみ出さない', !r.err && r.ways.join('|') === 'up|down|right|left' && r.diag === 'up,right' && r.inside, r);
    check('乗り越えの案内: 示した入力で本当に越える。越え始めたら消える', !r.err && r.works === 'true:0,true:0,true:0,true:0', r);
    check('乗り越えの案内: ふさがっている・換装メニュー中・カバーの外では出ない。ページ例外なし', !r.err && r.roof === 'true,' && r.menu === '' && r.open === 'false,' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 141. 武器の名前の直下の、リロードの棒（15e の drawWeaponLoad） ---
  if (want('141')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, L = weaponLabels, bar = (arm) => { const b = L.bars.find((q) => q.arm === arm); return b && { r: +b.ratio.toFixed(2), ready: b.ready, a: +b.alpha.toFixed(2), key: b.key }; };
      renderer.render = () => {}; startMode('TEST', { seed: 5 }); enemyAttackEnabled = false; autoFire = false; __step(20);
      const under = () => L.bars.length === 2 && L.bars.every((b) => { const q = L.boxes.find((x) => x.key === b.key && Math.abs(x.x - b.x) < 2 && b.y >= x.y + x.h && b.y - x.y - x.h < 5); return q && Math.abs(q.w - b.w) < 1; });
      const apart = () => L.bars.every((b) => L.boxes.every((q) => q.x >= b.x + b.w || b.x >= q.x + q.w || q.y >= b.y + b.h || b.y >= q.y + q.h));
      out.all = [under(), apart(), L.boxes.length > 2]; __step(160); out.idle = [under(), bar('LEFT'), bar('RIGHT')];
      const st = mech.lock.right, T = WEAPONS[equippedArms.RIGHT].reloadTime; st.reloadTimer = T * 0.6; __step(1); out.half = bar('RIGHT'); out.other = bar('LEFT');
      const seen = []; for (let i = 0; i < 400 && st.reloadTimer > 0; i++) { seen.push(L.bars.find((q) => q.arm === 'RIGHT').ratio); __step(1); }
      out.rise = seen.every((v, i) => !i || v >= seen[i - 1]) && seen.length > 10; __step(40); out.done = bar('RIGHT');
      setRadialMenuOpen(true); __step(20); out.menu = L.bars.length; setRadialMenuOpen(false); __step(20);
      destroyPlayerMech(); __step(3); out.dead = L.bars.length;
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('リロードの棒: 使っている左右の武器の名前の直下に、名前と同じ幅で出る。全部を並べているときも、ほかの名前に重ならない', !r.err && r.all.join() === 'true,true,true' && r.idle[0], r);
    check('リロードの棒: リロード中だけ濃く、0 から満ちていき、撃てるようになると満タンでふだんの濃さに戻る', !r.err && r.half.r > 0.38 && r.half.r < 0.46 && !r.half.ready && r.half.a === 0.8 && r.other.r === 1 && r.other.a === 0.4 && r.rise && r.done.r === 1 && r.done.ready && r.done.a === 0.4, r);
    check('リロードの棒: 換装メニュー中・撃破中は出ない。ページ例外なし', !r.err && r.menu === 0 && r.dead === 0 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 142. 自機の撃破中（残骸の爆発のあと・撃破者カメラ）も、ソニックブームの輪が消える ---
  if (want('142')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(() => {
      renderer.render = () => {}; startMode('DUEL', { seed: 9 }); __step(60);
      const e = enemies.find((u) => u.mech), out = { booms: 0, longest: 0 }, age = new Map();
      const o = spawnSonicBoom; spawnSonicBoom = (...a) => { if (mech.isDestroyed && !(mech.wreckTimer > 0)) out.booms++; o(...a); for (const b of sonicBooms) if (b.active && b.t === 0) age.set(b, 0); };
      playerLastHit = { mech: e.mech, weapon: 'AR', time: simTime }; destroyPlayerMech();
      let gone = 0;
      for (let i = 0; i < 60 * 9 && (mech.isDestroyed || i < 10); i++) {      // 撃破 → 爆発 → 撃破者カメラ → 再出撃。相手は煽りのブーストをする
        if (mech.isDestroyed && !(mech.wreckTimer > 0) && ++gone % 40 === 5) spawnSonicBoom(e.mech.pos.clone().setY(2), new THREE.Vector3(0, 0, -1), 1, new THREE.Color(1, 1, 1));
        __step(1);
        for (const b of sonicBooms) if (b.group.visible) { age.set(b, (age.get(b) || 0) + 1); out.longest = Math.max(out.longest, age.get(b)); }
      }
      out.gone = gone; out.life = Math.ceil(SONIC_BOOM_LIFE / SIM_DT); return out;
    }).catch((e) => ({ err: String(e) }));
    check('ソニックブーム: 自機が撃破されて機体が消えているあいだに出た輪も、いつもの時間で消える（残らない）。ページ例外なし', !r.err && r.booms >= 3 && r.longest <= r.life + 1 && errors.length === 0, [r, errors]);
    await ctx.close();
  }

  // --- 143. HUD の標準の配置（07b の HUD_LAYOUT_BASE）が、保存が無い端末でもそのまま効く ---
  if (want('143')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', hudBase: true });
    const r = await page.evaluate(() => {
      const out = { bad: [] }; renderer.render = () => {}; startMode('DUEL', { seed: 5 }); enemyAttackEnabled = false; autoFire = false; __step(200);
      for (const [i, side] of ['portrait', 'landscape'].entries()) for (const [key, v] of Object.entries(HUD_LAYOUT_BASE[side])) { const p = getHudPart(key, i === 1); if (JSON.stringify({ ...p, ...v }) !== JSON.stringify(cleanHudPart(p))) out.bad.push(key); }
      out.over = JSON.stringify(hudLayout.over); out.names = weaponLabels.boxes.length; out.bars = weaponLabels.bars.length;
      const W = getViewportSize(); out.inside = weaponLabels.boxes.every((b) => b.x >= 0 && b.x + b.w <= W.w && b.y >= 0 && b.y + b.h <= W.h);
      out.layers = document.body.classList.contains('hud-layers') === HUD_ORDER.some(isHudZMoved);
      { const el = document.getElementById('hudBtnRow1'), root = document.documentElement, top = () => Math.round(el.getBoundingClientRect().top), y = getHudPart('buttons', false).y; syncHudLayout(false, hudLayout.hand); out.btn = top(); root.style.setProperty('--ui-top-extra', '52px'); out.btnFull = top() - (52 + 6 + y); root.style.removeProperty('--ui-top-extra'); }      // 余白が無くても画面の中、余白があれば決めた位置
      { document.body.classList.add('show-action-toast'); const say = (t) => { showActionFeedback(t, 'white'); const q = actionToast.getBoundingClientRect(); return [q.left, q.right, q.left + q.width / 2 - W.w / 2]; }, L = say('通知'.repeat(14)), S = say('通知'); out.toast = [L[0] >= -0.5 && L[1] <= W.w + 0.5, Math.abs(S[2] - getHudPart('toast', false).x) < 1.5]; syncActionToastVisible(); }      // 行動の通知: 長い文は画面の中、短い文は決めた位置
      openHudEditor(); __step(1); out.reset = document.getElementById('hudEditResetAllBtn').disabled; closeHudEditor(); __step(3); out.after = JSON.stringify(hudLayout.over);
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('HUD の標準の配置: 保存が無くても効き、武器の名前とリロードの棒が画面に収まる。HUDエディタでは「変えていない」扱い。ページ例外なし', !r.err && r.bad.length === 0 && r.over === '{"portrait":{},"landscape":{}}' && r.after === r.over && r.names === 2 && r.bars === 2 && r.inside && r.layers && r.reset && r.btn >= 0 && r.btnFull === 0 && r.toast.every(Boolean) && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 144. ロックオンした敵メサイアのゲージ（15j-foe-gauge.js）: 自機と同じ円環 ---
  if (want('144')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true, hudBase: true });
    const r = await page.evaluate(() => {
      const out = {}, G = foeGauge; renderer.render = () => {}; startMode('DUEL', { seed: 5 }); enemyAttackEnabled = false; autoFire = false; __step(200);
      const e = enemies.find((q) => q.mech), see = () => ({ ...G.last, now: G.last.time === simTime });
      e.netControlled = true; mech.yaw = 0; e.mech.vel.set(0, 0, 0); e.mech.pos.set(mech.pos.x + 2, mech.pos.y, mech.pos.z - 20);
      e.hp = e.maxHp; e.mech.shield = e.mech.shieldMax; lockSystem.lockedTarget = null; __step(30); G.last = null; __step(2); out.none = G.last === null;
      lockSystem.lockedTarget = e; __step(5); drawOverlay2D(); out.full = see();
      const n = foeInfoBox, b = G.box, V = getViewportSize(); out.apart = b.x + b.w <= n.x || n.x + n.w <= b.x || b.y + b.h <= n.y || n.y + n.h <= b.y; out.inside = b.x >= 0 && b.y >= 0 && b.x + b.w <= V.w;
      e.mech.shieldDelay = 9; e.mech.shield = e.mech.shieldMax * 0.4; e.hp = e.maxHp * 0.25; __step(1); drawOverlay2D(); out.hurt = see();
      e.mech.shieldDelay = 9; __step(60); drawOverlay2D(); out.calm = see();
      const bars = (u) => { const o = ctx2d.fillRect; let c = 0; ctx2d.fillRect = function (x, y, w, h) { if (h === 5) c++; return o.call(this, x, y, w, h); }; lockSystem.lockedTarget = u; drawOverlay2D(); ctx2d.fillRect = o; return c; };
      out.mechBars = bars(e);
      const u = createDroneUnit({ x: mech.pos.x + 2, z: mech.pos.z - 20, alt: 6 }, 90); enemies.push(u); u.pos.set(mech.pos.x + 2, mech.pos.y + 4, mech.pos.z - 20); G.last = null;
      out.otherBars = bars(u); out.otherRing = G.last !== null; enemies.pop(); scene.remove(u.rig.root); lockSystem.lockedTarget = null;
      openHudEditor(); selectHudPart('foe_gauge'); __step(1); const c = hudEditor.boxes.find((q) => q.key === 'foe_gauge'); out.edit = !!c && c.w > 40;
      setHudPart('foe_gauge', { x: 20, y: 14, s: 0.95 }); __step(1); const d = hudEditor.boxes.find((q) => q.key === 'foe_gauge'); out.moved = d && c && Math.round(d.x - c.x); closeHudEditor();
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('敵のゲージ: ロックオンしたメサイアに、シールドとアーマーの円環と % が出る。名前と重ならず画面に収まる。ロックオン前は出ない', !r.err && r.none && r.full.now && r.full.text.join() === '100%,100%' && r.full.alpha === 0.4 && !r.full.hit && r.apart && r.inside, r);
    check('敵のゲージ: 減ると 0.8 の濃さで点滅し、しばらくするとふだんの濃さに戻る。アーマーが 30% 未満で警告の色', !r.err && r.hurt.hit && r.hurt.alpha === 0.8 && r.hurt.low && r.hurt.text.join() === '40%,25%' && !r.calm.hit && r.calm.alpha === 0.4, r);
    check('敵のゲージ: メサイアには横棒を出さず、メサイア以外の敵は横棒のまま。HUDエディタで選んで動かせる。ページ例外なし', !r.err && r.mechBars === 0 && r.otherBars === 2 && !r.otherRing && r.edit && r.moved === 20 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 145. 登れる段差の高さ ---
  // 低い所（東京の陥没・川崎の運河）の壁は歩いて上がれない。坂かジャンプで出る（以前は、壁に触れただけで上に出ていた）
  if (want('145')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TOKYO_CITY' });
    const r = await page.evaluate(() => {
      const out = {}, dir = { E: [1, 0, -Math.PI / 2], S: [0, 1, Math.PI], N: [0, -1, 0] };
      startMode('TEST', { seed: 5 }); applyEnemyOptions(false, 'NO_RIVAL'); __step(2);
      const put = (x, z, y, d) => { Object.assign(mech, { state: 'IDLE', stateTimer: 0, isGrounded: true, dropLocked: false, catapultSkid: false, boostGauge: 100, overheated: false, yaw: dir[d][2] }); mech.pos.set(x, y, z); mech.vel.set(0, 0, 0); };
      const walk = (d, n) => { for (let i = 0; i < n; i++) { mech.vel.x = dir[d][0] * 9; mech.vel.z = dir[d][1] * 9; __step(1); } return +mech.pos.y.toFixed(2); };
      put(5, 140, -6, 'E'); out.pitWall = walk('E', 60);
      put(-4, 129, -6, 'S'); out.pitRamp = walk('S', 180);
      put(5, 140, -6, 'E'); out.jumps = 0; for (; out.jumps < 6 && mech.pos.x < 11; out.jumps++) { queueMechCommand(mech, { type: 'FLICK', dx: 0, dy: -90 }); __step(24); }
      __step(90); out.pitJump = +mech.pos.y.toFixed(2);
      switchBattleArea('KAWASAKI'); startMode('TEST', { seed: 5 }); applyEnemyOptions(false, 'NO_RIVAL'); __step(2);
      put(100, 158, -3.2, 'N'); out.canalWall = walk('N', 60);
      put(-54, 172, -3.2, 'N'); out.canalRamp = walk('N', 200);
      // AI のライバル機: 穴の底に置いても、上にいる相手の方へ跳んで出る
      switchBattleArea('TOKYO_CITY'); enemyAttackEnabled = true; startMode('DUEL', { seed: 2 }); __step(300);
      const e = enemies.find((q) => q.mech); e.mech.pos.set(5, -6, 140); e.mech.vel.set(0, 0, 0); e.mech.isGrounded = true; out.rival = null;
      for (let i = 0; i < 600 && out.rival === null; i++) { mech.pos.set(40, 0, 136); mech.vel.set(0, 0, 0); mech.hp = mech.maxHp; __step(1); if (e.mech.pos.y > -0.6 && e.mech.isGrounded) out.rival = i; }
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('段差: 東京の陥没（深さ 6m）と川崎の運河（深さ 3.2m）の壁は、歩いて上がれない', r.pitWall === -6 && r.canalWall === -3.2, r);
    check('段差: AI のライバル機は、陥没の底から 10 秒以内に出る', r.rival !== null, r);
    check('段差: 坂を歩くか、ジャンプすれば地上に出られる。ページ例外なし', r.pitRamp > -0.1 && r.canalRamp > -0.1 && r.pitJump > -0.1 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 146. HUDエディタ: 武器の名前の位置を、スロットごとに変える ---
  if (want('146')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(async () => {
      const out = {}, $ = (id) => document.getElementById(id); renderer.render = () => {}; startMode('DUEL', { seed: 5 }); enemyAttackEnabled = false; autoFire = false; __step(200);
      const own = (arm) => { const b = weaponLabels.boxes.find((q) => q.dir === (arm === 'LEFT' ? -1 : 1)); return b && [Math.round(b.dir > 0 ? b.x : b.x + b.w), Math.round(b.y)]; };
      const pick = (c) => { $('hudEditWeapons').querySelector(`[data-weapon="${c}"]`).click(); __step(1); };
      openHudEditor(); selectHudPart('wname'); __step(1);
      out.names = [...$('hudEditWeapons').children].map((b) => b.textContent).join();
      out.parts = [...$('hudEditParts').children].some((b) => b.dataset.part.startsWith('wname_'));
      const slots = ['LEFT:upper', 'LEFT:lower', 'LEFT:shoulder', 'RIGHT:upper', 'RIGHT:lower', 'RIGHT:shoulder'], see = () => slots.map((c) => { pick(c); return own(c.split(':')[0]); }), a = see();
      pick('LEFT:lower'); const b = hudEditor.boxes.find((q) => q.key === 'wname'); pushHudUndo(); moveHudPart(getHudPart(getHudEditPosKey()), b, 12, 30); commitHudEdit();
      out.pos = $('hudEditPos').textContent; out.part = JSON.stringify(hudLayout.over.portrait); out.mark = $('hudEditWeapons').querySelector('[data-weapon="LEFT:lower"]').classList.contains('edited');
      out.moved = see().map((q, i) => [q[0] - a[i][0], q[1] - a[i][1]].join()).join(' ');
      out.copy = /wname_l_lower: \{ x: -\d+, y: 30 \}/.test(buildHudLayoutExport()); out.saved = JSON.stringify(parseHudOverrides(JSON.parse(localStorage.getItem(HUD_LAYOUT_KEY))).portrait) === out.part;
      pick('LEFT:lower'); $('hudEditResetBtn').click(); out.reset = JSON.stringify(hudLayout.over.portrait); $('hudEditUndoBtn').click(); out.undo = JSON.stringify(hudLayout.over.portrait) === out.part;
      closeHudEditor(); __step(60);
      // 試合中: 使っている武器のスロットの位置に出る。ほかのスロットの武器に持ち替えると、もとの位置
      setHudPart('wname_l_lower', { x: 0, y: 0 }); const go = (k) => { equippedArms.LEFT = k; syncRigArmWeapons(); __step(60); return own('LEFT')[1] - weaponLabelsMy(); };
      const weaponLabelsMy = () => { const V = getViewportSize(); return Math.round(getWeaponLabelBody(mech, V.w, V.h).my); };
      const p0 = go('BL'); setHudPart('wname_l_lower', { y: 40 }); out.play = Math.abs(go('BL') - p0 - 40) <= 2; out.other = Math.abs(go('AR') - p0) <= 2;
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('HUDエディタ: 武器をスロットの名前（左腕武器(上)・左腕武器(下)・左背武器、右も同じ）で選べる', !r.err && r.names === '使用中,全部,左腕武器(上),左腕武器(下),左背武器,右腕武器(上),右腕武器(下),右背武器' && !r.parts, r);
    check('HUDエディタ: 選んだスロットの名前だけが動く。印・値のコピー・保存・元に戻すも、そのスロットだけ', !r.err && /^x -\d+  y 30$/.test(r.pos) && r.mark && r.moved === '0,0 12,30 0,0 0,0 0,0 0,0' && r.copy && r.saved && r.reset === '{}' && r.undo, r);
    check('武器の名前: 試合中も、使っている武器のスロットの位置に出る。ページ例外なし', !r.err && r.play && r.other && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 148. HUDエディタ: 全部の武器を出しているときの位置を、スロットごとに変える（07b の wall_*） ---
  if (want('148')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(async () => {
      const out = {}, $ = (id) => document.getElementById(id), stage = $('hudEditStage'); renderer.render = () => {}; startMode('DUEL', { seed: 5 }); enemyAttackEnabled = false; autoFire = false; __step(200);
      const ev = (t, x, y) => stage.dispatchEvent(new PointerEvent(t, { pointerId: 1, clientX: x, clientY: y, bubbles: true }));
      const pick = (c) => { $('hudEditWeapons').querySelector(`[data-weapon="${c}"]`).click(); __step(1); };
      const id = (b) => `${b.slot.arm}:${b.slot.slot}`, at = () => Object.fromEntries(weaponLabels.boxes.map((b) => [id(b), [Math.round(b.x), Math.round(b.y)]]));
      const diff = (a, b, lim = 1) => Object.keys(a).map((k) => [k, b[k][0] - a[k][0], b[k][1] - a[k][1]]).filter((q) => Math.abs(q[1]) > lim || Math.abs(q[2]) > lim).map((q) => q.join()).join(' ');
      openHudEditor(); selectHudPart('wname'); __step(1); const normal = at();
      pick('ALL'); const a = at(); out.n = Object.keys(a).length;
      // 指でつかんだ武器だけが、指と同じだけ動く。右下（外向き）・下（ほかの名前を押しのけない）
      const drag = (k, dx, dy) => { const b = weaponLabels.boxes.find((q) => id(q) === k), x = b.x + b.w / 2, y = b.y + b.h / 2; ev('pointerdown', x, y); ev('pointermove', x + dx / 2, y + dy / 2); ev('pointermove', x + dx, y + dy); ev('pointerup', x + dx, y + dy); __step(1); };
      drag('LEFT:shoulder', 20, -60); const b = at(); out.one = diff(a, b); out.sel = JSON.stringify(hudEditor.weapon); out.on = document.querySelectorAll('.hud-edit-box.on').length;
      out.chips = [...$('hudEditWeapons').querySelectorAll('.on')].map((q) => q.dataset.weapon).join(); out.mark = $('hudEditWeapons').querySelector('[data-weapon="LEFT:shoulder"]').classList.contains('edited');
      drag('RIGHT:lower', -30, 90); const c = at(); out.two = diff(b, c); out.keys = Object.keys(hudLayout.over.portrait).join();
      // 下の段で選んで 1px ずつも動かせる
      pick('LEFT:upper'); out.stay = weaponLabels.boxes.length; const nb = document.querySelector('[data-nudge="0,1"]') || document.querySelector('[data-nudge]'); nb.dispatchEvent(new Event('pointerdown')); nb.dispatchEvent(new Event('pointerup')); __step(1); out.nudge = JSON.stringify(getHudPart('wall_l_upper')) !== JSON.stringify(getHudBase('wall_l_upper')); $('hudEditResetBtn').click(); __step(1); out.reset = diff(c, at());
      pick(''); out.normal = diff(normal, at()); out.copy = /wall_l_shoulder: \{ x: -?\d+, y: -60 \}/.test(buildHudLayoutExport()) && !/hudedit\./.test(buildHudLayoutExport()); out.saved = JSON.stringify(parseHudOverrides(JSON.parse(localStorage.getItem(HUD_LAYOUT_KEY)))) === JSON.stringify(hudLayout.over);
      closeHudEditor(); __step(80);
      // 試合中: 全部を出しているあいだだけ、決めた位置。終わると、ふだんの位置へ滑らかに戻る
      const see = (n) => { showAllWeaponLabels(); __step(n); return at(); }, keep = hudLayout.over; hudLayout.over = { portrait: {}, landscape: {} }; const p0 = see(60); __step(200); const q0 = at(); hudLayout.over = keep; const p1 = see(60); out.play = diff(p0, p1, 4);      // 機体の揺れの分（4px まで）は見ない
      let jump = 0, last = at(); for (let i = 0; i < 200; i++) { __step(1); const v = at(); for (const k of Object.keys(v)) if (last[k]) jump = Math.max(jump, Math.hypot(v[k][0] - last[k][0], v[k][1] - last[k][1])); last = v; } out.jump = Math.round(jump); out.end = diff(q0, at(), 4);
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('全武器表示の位置: 「全部」では、指でつかんだ武器だけが指と同じだけ動き、ほかの名前は動かない。下の段でも選べる', !r.err && r.n === 6 && r.one === 'LEFT:shoulder,20,-60' && r.two === 'RIGHT:lower,-30,90' && r.sel === '{"arm":"LEFT","slot":"shoulder","all":true}' && r.on === 1 && r.chips === 'ALL,LEFT:shoulder' && r.mark && r.keys === 'wall_l_shoulder,wall_r_lower' && r.stay === 6 && r.nudge && r.reset === '', r);
    check('全武器表示の位置: ふだんの2つの位置とは別。値のコピー・保存ができる', !r.err && r.normal === '' && r.copy && r.saved, r);
    check('全武器表示の位置: 試合中も効き、終わるとふだんの位置へ飛ばずに戻る。ページ例外なし', !r.err && /LEFT:shoulder/.test(r.play) && /RIGHT:lower/.test(r.play) && r.play.split(' ').length === 2 && r.jump < 30 && r.end === '' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 151. 対戦のルール（15k-vs-match.js）: 対AI戦で、スコア・連続撃破・阻止・延長・結果画面・もう一度 ---
  if (want('151')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, $ = (id) => document.getElementById(id); renderer.render = () => {};
      $('startVsAiBtn').click(); out.open = [isLoadoutOpen(), getComputedStyle($('testLoadoutRival')).display !== 'none', $('testBattleOverlay').querySelectorAll('.test-only').length > 0 && [...$('testBattleOverlay').querySelectorAll('.test-only')].every((q) => getComputedStyle(q).display === 'none')].join();
      $('testBattleOverlay').querySelector('[data-vs-len="120"]').click(); $('testBattleStartBtn').click();
      const V = vsMatch, foe = () => enemies.find((e) => e.kind === 'RIVAL'), seat = (i) => { const q = V.seats[i]; return [q.score, q.kills, q.streak, q.best, q.streakPts, q.stopPts].join(); };
      enemyAttackEnabled = false; autoFire = false; __step(60);
      out.start = [V.on, V.len, gameModeState.mode, enemies.length, Boolean(foe().netControlled), $('vsBanner').classList.contains('active'), $('vsTime').textContent].join();
      const kill = () => { const e = foe(); damageEnemy(e, 99999, null, 0, 0, null, 'crash'); return !e.alive; }, die = () => { damagePlayer(99999, foe().mech.pos, 0, null, { mech: foe().mech, weapon: 'AR' }, 'crash'); return mech.isDestroyed; };
      out.kills = [];
      for (let i = 0; i < 6; i++) { out.kills.push(kill()); __step(1); if (i === 2) { out.feed = $('vsFeed').textContent; out.tag = $('vsStreakMe').textContent + '|' + $('vsScoreMe').textContent; } __step(380); }
      out.me = seat(0);                                   // 600 + 10+15+20+25+25
      out.die = die(); __step(1); out.foe = seat(1); out.meAfter = V.seats[0].streak; out.feedFoe = $('vsFeed').textContent + '|' + $('vsFeed').classList.contains('foe');
      // 撃破されたあとに当てた分は、得点だけで連続撃破は始まらない
      kill(); __step(1); out.late = seat(0);
      __step(400); out.back = [mech.isDestroyed, foe().alive].join();
      // 時間切れで同点なら延長、次の撃破で決着
      V.seats[1].score = V.seats[0].score; V.left = 0.05; __step(10); out.ot = [V.overtime, V.winner, $('vsTime').textContent, $('vsFeed').textContent].join();
      kill(); __step(5); out.win = [V.winner, gameModeState.screen].join(); __step(110);
      out.result = [V.resultOpen, gameModeState.screen, $('vsResultOverlay').classList.contains('open'), $('vsResultHead').textContent, $('vsResultTag').textContent, $('vsRematchBtn').hidden, $('vsResultWait').hidden, $('vsBanner').classList.contains('active')].join(); out.score = $('vsResultMe').textContent === String(V.seats[0].score); out.coins = $('vsResultCoins').textContent;
      __step(400); out.frozen = V.seats[0].kills;
      $('vsRematchBtn').click(); __step(5); out.again = [V.on, V.resultOpen, seat(0), seat(1), gameModeState.screen, V.overtime].join('/');
      // 時間切れで負け
      V.seats[1].score = 100; V.left = 0.02; __step(130); out.lose = $('vsResultHead').textContent + $('vsResultHead').classList.contains('lose');
      $('vsResultMenuBtn').click(); __step(2); out.menu = [V.on, gameModeState.screen, $('vsResultOverlay').classList.contains('open')].join();
      // 対戦ではないモードでは数えない
      startMode('TEST', { seed: 3 }); __step(10); out.off = [V.on, $('vsBanner').classList.contains('active')].join();
      out.rules = [1, 2, 3, 4, 5, 9].map(getVsStreakBonus).join() + '|' + [1, 2, 5].map(getVsStopBonus).join() + '|' + JSON.stringify([getVsCoins(120, { streakPts: 95, stopPts: 0 }), getVsCoins(600, { streakPts: 95, stopPts: 50 })]);
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('対AI戦: 長さと両機の武装を選んで始まる。AI が動かすライバル機1機だけ', !r.err && r.open === 'true,true,true' && /^true,120,DUEL,1,false,true,1:59$/.test(r.start), r);
    check('対戦: 1撃破100点。連続撃破 2機目+10・3+15・4+20・5以降+25', !r.err && r.kills.every(Boolean) && r.me === '695,6,6,6,95,0' && r.feed === '撃破 +1003連続撃破 +15' && r.tag === '3連続|325', r);
    check('対戦: 連続撃破中の相手を倒すと 連続数×10。撃破されると連続は 0 に戻り、撃破されたあとの撃破では始まらない', !r.err && r.foe === '160,1,1,1,0,60' && r.meAfter === 0 && r.feedFoe === '相手の撃破 +1006連続を阻止 +60|true' && r.late === '795,7,0,6,95,0', r);
    check('対戦: 時間切れで同点なら延長、次の撃破で決着して結果画面へ。結果のあいだは数えない', !r.err && r.back === 'false,true' && r.ot === 'true,-1,延長,次に撃破した側の勝ち' && r.win === '0,PLAYING' && r.result === 'true,RESULT,true,勝利,2分の対戦（延長で決着）,false,true,false' && r.score && r.frozen === 8, r);
    check('対戦: もう一度で 0 から。時間切れはスコアの高いほうが勝ち。メニューへ戻ると終わる', !r.err && r.again === 'true/false/0,0,0,0,0,0/0,0,0,0,0,0/PLAYING/false' && r.lose === '敗北true' && r.menu === 'false,MENU,false' && r.off === 'false,false', r);
    check('対戦: お金は長さごとの定額＋ボーナス（定額と同じ額まで）。ページ例外なし', !r.err && r.rules === '0,10,15,20,25,25|0,20,50|[{"base":40,"bonus":40},{"base":200,"bonus":145}]' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 152. 対人VS の対戦ルール: ホストが決めたスコア・時間・決着が参加側に届く。再戦・途中で抜けたとき ---
  if (want('152')) {
    const H = await openPage(browser), C = await openPage(browser, { rndSeed: 777 }), out = {};
    const pause = (ms) => new Promise((q) => setTimeout(q, ms));
    const run = async (n) => { for (let i = 0; i < n; i += 6) { await H.page.evaluate(() => window.__step(6)); await C.page.evaluate(() => window.__step(6)); await pause(12); } };
    const shown = (p, name) => p.waitForFunction((k) => !document.querySelector(`[data-net-panel="${k}"]`).hidden, name, { timeout: 20000, polling: 100 });
    const code = async (p, id) => { await p.waitForFunction((k) => document.getElementById(k).dataset.code, id, { timeout: 20000, polling: 100 }); return p.evaluate((k) => document.getElementById(k).dataset.code, id); };
    const both = async (f) => [await H.page.evaluate(f), await C.page.evaluate(f)];
    const see = () => { const V = vsMatch, me = V.seats[vsMySeat()], foe = V.seats[1 - vsMySeat()]; return { me: [me.score, me.kills, me.streak].join(), foe: [foe.score, foe.kills, foe.streak].join(), left: V.left, len: V.len, w: V.winner, open: V.resultOpen, feed: document.getElementById('vsFeed').textContent, hp: [mech.hp, netMatch.rival && netMatch.rival.hp], alive: [!mech.isDestroyed, Boolean(netMatch.rival && netMatch.rival.alive)].join() }; };
    try {
      for (const p of [H, C]) await p.page.evaluate(() => { autoFire = false; renderer.render = () => {}; });
      await H.page.click('#menuNetVsBtn'); await H.page.click('#netHostBtn'); const offer = await code(H.page, 'netOfferQr');
      await C.page.click('#menuNetVsBtn'); await C.page.click('#netJoinBtn'); await shown(C.page, 'scan'); await C.page.evaluate((t) => netDeliverScan(t), offer);
      const answer = await code(C.page, 'netAnswerQr'); await H.page.click('#netScanAnswerBtn'); await H.page.evaluate((t) => netDeliverScan(t), answer);
      await shown(H.page, 'ready'); await shown(C.page, 'ready'); await pause(200);
      out.len = await both(() => document.getElementById('netLenField').hidden);
      await H.page.click('#netLenField [data-vs-len="600"]'); await H.page.click('#netStartBtn');
      await C.page.waitForFunction(() => netMatch.active, null, { timeout: 10000, polling: 100 }); await run(120);
      out.a = await both(see);
      const hostKills = () => H.page.evaluate(() => damageEnemy(netMatch.rival, 99999, null, 0, 0, null, 'melee')), hostDies = () => H.page.evaluate(() => damagePlayer(99999, netMatch.rival.mech.pos, 0, null, { mech: netMatch.rival.mech, weapon: 'AR' }, 'melee'));
      for (let i = 0; i < 2; i++) { await hostKills(); await run(12); if (i) out.b = await both(see); await run(420); }
      await hostDies(); await run(12); out.c = await both(see); await run(420);
      // 参加側では、自分で数えない
      await C.page.evaluate(() => noteVsKill(true)); out.guard = (await both(see))[1].me;
      await H.page.evaluate(() => { vsMatch.left = 0.1; }); await run(150); out.end = await both(see);
      out.ui = await both(() => [document.getElementById('vsResultHead').textContent, document.getElementById('vsRematchBtn').hidden, document.getElementById('vsResultWait').hidden, document.getElementById('vsResultMe').textContent].join());
      // 結果画面から、参加側が武装を替え、ホストがそのまま再戦
      await C.page.click('#vsResultLoadoutBtn'); await C.page.evaluate(() => { document.querySelector('#testBattleOverlay [data-preset="MELEE"]').click(); document.getElementById('testBattleStartBtn').click(); }); await pause(200);
      await H.page.click('#vsResultLen [data-vs-len="120"]'); await H.page.click('#vsRematchBtn'); await C.page.waitForFunction(() => netMatch.round === 2 && !vsMatch.resultOpen, null, { timeout: 10000, polling: 100 }); await run(150);
      out.again = await both(see); out.sync = await both(() => ({ snap: netMatch.stats.snapIn, me: mech.pos.toArray(), rv: netMatch.rival.mech.pos.toArray(), arm: netMatch.rival.mech.equippedArms.RIGHT, own: mech.equippedArms.RIGHT }));
      await hostKills(); await run(12); out.again2 = await both(see);
      await H.page.evaluate(() => { vsMatch.left = 0.1; }); await run(150);
      await H.page.click('#vsResultMenuBtn'); await pause(700); await run(6);
      out.left = await C.page.evaluate(() => [gameModeState.screen, vsMatch.resultOpen, document.getElementById('vsResultWait').textContent, netMatch.active, document.getElementById('vsResultHead').textContent].join());
    } catch (e) { out.err = String(e.stack || e); }
    const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1;
    check('対人VS のルール: 長さはホストだけが選び、両端末の残り時間がそろう', !out.err && out.len.join() === 'false,true' && out.a[0].len === 600 && out.a[1].len === 600 && Math.abs(out.a[0].left - out.a[1].left) < 0.4 && out.a[0].left < 599, out);
    check('対人VS のルール: スコア・連続撃破・内訳が、両端末で自分と相手を入れ替えて一致する', !out.err && out.b[0].me === '210,2,2' && out.b[1].foe === '210,2,2' && /2連続撃破 \+10/.test(out.b[1].feed) && out.c[0].foe === '120,1,1' && out.c[1].me === '120,1,1' && out.c[1].foe === '210,2,0' && /2連続を阻止 \+20/.test(out.c[1].feed) && out.guard === '120,1,1', out);
    check('対人VS のルール: 時間切れで両方に結果が出る（勝敗は逆）。再戦を始められるのはホストだけ', !out.err && out.end.every((q) => q.open && q.w === 0) && out.ui.join('|') === '勝利,false,true,210|敗北,true,false,120', out);
    check('対人VS のルール: 結果画面から武装と長さを替えて再戦でき、同期が続く', !out.err && out.again.every((q) => q.me === '0,0,0' && q.foe === '0,0,0' && q.len === 120 && q.alive === 'true,true') && out.sync[1].snap > 20 && near(out.sync[0].me, out.sync[1].rv) && near(out.sync[1].me, out.sync[0].rv) && out.sync[0].arm === 'NONE' && out.sync[1].own === 'NONE' && out.again2[1].foe === '100,1,1', out);
    check('対人VS のルール: 結果を見ているあいだに相手が抜けても、結果は残る。ページ例外なし', !out.err && out.left === 'RESULT,true,相手が対戦をやめました,false,敗北' && H.errors.length + C.errors.length === 0, { left: out.left, err: out.err, e: [H.errors, C.errors] });
    await H.ctx.close(); await C.ctx.close();
  }

  // --- 153. リプレイ（01b-replay.js）: 記録した試合を計算し直すと、途中で画面を回しても、全部の刻みで同じになる。指の位置は残さない ---
  if (want('153')) {
    const { page, errors, ctx } = await openPage(browser);
    const drive = (k) => page.evaluate((k) => {
      const ev = (t, x, y) => threeCanvas.dispatchEvent(new PointerEvent(t, { clientX: x, clientY: y, pointerId: 1, pointerType: 'touch', isPrimary: true, bubbles: true, buttons: 1 })), st = (n) => __step(n, n % 2 ? 16.667 : 8.334);
      for (let i = 0; i < k; i++) {
        const e = enemies.filter((q) => q.alive).sort((a, b) => a.pos.distanceTo(mech.pos) - b.pos.distanceTo(mech.pos))[0], x = innerWidth * (i % 3 ? 0.7 : 0.3), y = innerHeight * 0.6;
        if (e && !lockSystem.lockedTarget) for (let j = 0; j < 3; j++) { const c = getEnemyCoreCenter(e), d = Math.atan2(-(c.x - mech.pos.x), -(c.z - mech.pos.z)) - mech.yaw; queueMechCommand(mech, { type: 'AIM', dYaw: Math.atan2(Math.sin(d), Math.cos(d)), dPitch: solvePitchForWorldTarget(c, springCam.currentShoulder) - mech.pitch, reset: true }); st(17); }
        ev('pointerdown', x, y);
        if (i % 4 === 0) st(3); else if (i % 4 === 3) st(60); else for (let j = 1; j <= (i % 4 === 1 ? 6 : 34); j++) { st(1); ev('pointermove', x + (i % 3 ? -1 : 1) * j * (i % 4 === 1 ? 14 : 5), y); }
        ev('pointerup', x + (i % 4 === 1 || i % 4 === 2 ? (i % 3 ? -1 : 1) * (i % 4 === 1 ? 84 : 170) : 0), y);
        if (i % 5 === 4) applyEquippedWeaponForArm('RIGHT', i % 2 ? 'SG' : 'AR');
        st(45);
      }
    }, k);
    await page.evaluate(() => {
      renderer.render = (s, c) => { s.updateMatrixWorld(); c.updateMatrixWorld(); };
      Object.assign(MECH_PARAMS, { SHIELD_MAX: 10, ARMOR_MAX: 30 });      // 撃破・再出撃も起こす
      const spawn = spawnEnemies; spawnEnemies = () => { spawn(); for (const e of enemies) e.hp = Math.min(e.hp, 60); };
      window.LOG = []; const sim = updateSimulation;
      updateSimulation = (dt, t) => { sim(dt, t); LOG.push(JSON.stringify([simTick, simRng.getState(), ...mech.pos.toArray(), mech.yaw, mech.pitch, mech.hp, mech.boostGauge, mech.equippedArms, ...camera.position.toArray(), enemies.map((e) => [...e.pos.toArray(), e.hp]), gameModeState.kills, gameModeState.deaths])); };
      start120Battle();
    });
    await drive(4); await page.evaluate(() => { openMainMenu(); LOG.length = 0; start120Battle(); });      // 前の試合の名残があっても同じになるか
    await drive(9); await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(200); await drive(7); await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(200); await drive(6);
    const r = await page.evaluate(() => {
      const out = { kills: gameModeState.kills, deaths: gameModeState.deaths };
      gameModeState.timerRemaining = 0.01; __step(3);      // 時間切れ
      const L = replay.last, a = LOG.slice(0, L.end - 1), scores = sessionHighScores.length;
      out.btn = !document.getElementById('resultReplayBtn').classList.contains('hidden');
      out.ui = L.ev.some((e) => e[1] === 'M' && 'ui' in e[2]); out.kb = Math.round(JSON.stringify(L).length / 1024);
      LOG.length = 0; document.getElementById('resultReplayBtn').click(); out.on = replay.on && gameModeState.screen === 'PLAYING';
      out.def = [replay.view, replay.mini, replayInfo.mode, getComputedStyle(document.getElementById('replayBar')).display === 'none', getComputedStyle(document.getElementById('replayOpenBtn')).display !== 'none'].join();      // 00521: 既定はドラマチック・最小化・武器だけ
      __step(30); document.getElementById('replayPlayBtn').click(); const t = simTick; __step(20); out.pause = simTick === t; document.getElementById('replayPlayBtn').click();
      const speed = () => { document.getElementById('replaySpeedBtn').click(); const q = simTick; __step(20); return simTick - q; }; out.speeds = [speed(), speed(), speed(), speed()].join();      // 2x・4x・0.25x・0.5x
      window.dispatchEvent(new Event('blur')); const c0 = camera.position.clone();
      const ev = (el, ty, x) => el.dispatchEvent(new PointerEvent(ty, { clientX: x, clientY: 400, pointerId: 5, bubbles: true })); ev(threeCanvas, 'pointerdown', 100); ev(threeCanvas, 'pointermove', 160); ev(threeCanvas, 'pointerup', 160);
      out.orbit = replay.view === 'ORBIT' && camera.position.equals(c0);
      speed(); speed(); replay.speed = 4; for (let i = 0; i < 4000 && simTick < L.end - 1; i++) __step(1);
      const b = LOG.slice(0, a.length); out.n = a.length; out.bad = a.findIndex((v, i) => v !== b[i]); if (out.bad >= 0) out.diff = [a[out.bad], b[out.bad]];
      __step(40); out.stop = simTick <= L.end;
      document.getElementById('replayExitBtn').click(); __step(3);
      out.back = gameModeState.screen === 'RESULT' && document.getElementById('resultOverlay').classList.contains('open') && sessionHighScores.length === scores && !document.body.classList.contains('replay');
      openMainMenu(); out.menu = replayLibrary.list.length === 2 && replayLibrary.list[0].done && !replayLibrary.list[1].done && !replay.drift;
      // ドラマチック: カットを替えながら、計算は変わらない。俯瞰では2機とも画面に入る。最後まで来たら自動で最初へ戻る
      startReplay(); const $ = (id) => document.getElementById(id); LOG.length = 0; out.drama = replay.view; replay.speed = 2;      // 00521: 始めからドラマチック
      const kinds = new Set(), cut = cutReplayTo; let cuts = 0, wide = 0, both = 0, bad = 0; cutReplayTo = (...q) => { cut(...q); kinds.add(director.kind); cuts++; };
      const draw = renderer.render; renderer.render = (s, c) => {
        draw(s, c); if (!director.view || director.t < 0.3) return;
        const seen = (i) => { const v = getDirectorCore(i, new THREE.Vector3()).project(camera); return v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; };
        if (![camera.position.x, camera.quaternion.w, camera.fov].every(Number.isFinite)) bad++;
        if (director.kind === 'WIDE' && director.b !== -2) { wide++; if (seen(director.a) && seen(director.b)) both++; } else if (!seen(director.a)) bad++;
      };
      for (let i = 0; i < 4000 && !replay.ended; i++) __step(1);
      const q = LOG.slice(0, a.length); out.dramaBad = a.findIndex((v, i) => v !== q[i]); out.cuts = cuts; out.kinds = [...kinds].sort().join(); out.both = wide ? both / wide : 0; out.lost = bad;
      // 俯瞰に重ねる情報: 2機の全武器（使っている武器は濃く）と射程円。切り替えと、累積の行
      const tot0 = JSON.stringify(battleTotals), tap = () => { $('replayInfoBtn').click(); __step(1); return [replayInfo.mode, replayInfo.boxes[0].length, replayInfo.circles.length > 0, replayInfoCanvas.hidden].join(); };
      replayInfo.mode = 'FULL';
      playReplayFromStart(replay.rec); for (let i = 0; i < 900 && !(director.kind === 'WIDE' && director.a < 0 && director.t > 0.5 && !mech.dropLocked && replayInfo.boxes[0].length); i++) __step(1);
      const mounted = getMountedWeapons(); replay.playing = false;
      out.info = { all: mounted.length, box: replayInfo.boxes[0].length, act: replayInfo.boxes[0].filter((b) => b.active).length, used: mounted.filter((q) => q.active).length, alpha: replayInfo.boxes[0].every((b) => b.active === (b.alpha > 0.5)), row: $('replayFocusStats').textContent, circles: replayInfo.circles.filter((c) => c[0] === 0).every((c) => c[2] === WEAPONS[c[1]].maxRange), taps: [tap(), tap(), tap()], count: tot0 === JSON.stringify(battleTotals) };
      replay.playing = true; replay.speed = 2; for (let i = 0; i < 4000 && !replay.ended; i++) __step(1);
      $('replayMiniBtn').click(); __step(1); const vis = (id) => getComputedStyle($(id)).display !== 'none'; out.mini = !vis('replayBar') && vis('replayOpenBtn'); $('replayOpenBtn').click(); __step(1); out.open = vis('replayBar') && !vis('replayOpenBtn');
      __step(30); out.wait = replay.ended; __step(60); out.loop = !replay.ended && simTick < 200 && replay.view === 'DRAMA';
      const count = () => { let n = 0; scene.traverse(() => n++); return n; }, lap = () => { playReplayFromStart(replay.rec); __step(5); return count(); }; lap(); const n0 = lap(); for (let i = 0; i < 6; i++) lap(); out.leak = lap() - n0;
      $('replayRepeatBtn').click(); replay.speed = 4; for (let i = 0; i < 4000 && !replay.ended; i++) __step(1); __step(120); out.once = replay.ended; renderer.render = draw; $('replayExitBtn').click(); __step(3);
      // 対AI戦も、スコア・決着まで同じになり、結果の画面へ戻る
      const time0 = battleTotals.time, kills0 = battleTotals.kills; vsLength = 120; startVsAi(); LOG.length = 0; __step(300); out.time = battleTotals.time - time0; { const e = enemies.find((q) => q.alive); e.hp = 0; onEnemyHpDepleted(e); } out.kill = battleTotals.kills - kills0; out.saved = JSON.parse(localStorage.getItem('bm.battleTotals.v1')).kills === battleTotals.kills; triggerTapAction(); __step(200); vsMatch.seats[0].score = 5000; vsMatch.left = 0.5; const vs0 = () => JSON.stringify(vsMatch.seats);
      for (let i = 0; i < 400 && !vsMatch.resultOpen; i++) __step(1);
      out.vsOpen = vsMatch.resultOpen; out.vsLast = Boolean(replay.last && replay.last.config.vsLen); const seats = vs0();
      document.getElementById('vsReplayBtn').click(); out.vsOn = replay.on && vsMatch.on && !vsMatch.resultOpen; __step(60); document.getElementById('replayExitBtn').click(); __step(3);
      out.vsBack = vsMatch.resultOpen && vs0() === seats && document.getElementById('vsResultOverlay').classList.contains('open'); openMainMenu();
      startMode('TEST', { seed: 3 }); __step(200); const saved = replayLibrary.list.length; resetBtn.click(); __step(200); openMainMenu(); out.reset = !replay.last && replayLibrary.list.length === saved;      // 途中でやり直した試合は再生できない
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    // 名札のエンブレム・相棒の通話を出さない・始まりの切り替わり
    const cutR = await page.evaluate(() => {
      const out = {}, $ = (id) => document.getElementById(id), said = [], say = showComms; showComms = (...q) => { say(...q); said.push([replay.on, q[3], !commsHud.classList.contains('hidden')]); }; const rings = [], voices = [], ring = playCommsRing, pv = playVoice; playCommsRing = (c) => { rings.push(replay.on); return ring(c); }; playVoice = (...q) => { voices.push(replay.on); return pv(...q); };
      pilotProfile = { pilot: 'AAA', mech: 'BBB', emblem: 2 }; Object.assign(MECH_PARAMS, { SHIELD_MAX: 10 });
      vsLength = 120; startVsAi(); __step(300); triggerTapAction(); __step(400); vsMatch.seats[0].score = 5000; vsMatch.left = 0.3; for (let i = 0; i < 400 && !vsMatch.resultOpen; i++) __step(1);
      out.live = said.some((q) => q[1] === 'callname.idol');
      window.BM_SKIP_REPLAY_CUT = false; $('vsReplayBtn').click(); out.close = [replayCut.stage, replay.on, replayCutCanvas.hidden, vsMatch.resultOpen].join();
      let n = 0; const stages = [replayCut.stage], px = () => { const c = replayCutCanvas, d = ctxReplayCut.getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4 * 97) if (d[i] < 250) return false; return true; };
      for (; n < 200 && replayCut.on; n++) { const on = replay.on; __step(1); if (replayCut.on && stages[stages.length - 1] !== replayCut.stage) stages.push(replayCut.stage); if (!on && replay.on) out.covered = px(); if (replayCut.stage === 'SHOW' && replay.on && simTick !== 0) out.ran = true; }
      out.stages = stages.join(); out.sec = +(n / 60).toFixed(2); out.done = replay.on && replayCutCanvas.hidden;
      // 開くとき: 帯は使わず、画面全体の黒が同じ濃さで薄れていく。観戦の始まりは黒から（試合は待たせない）
      { const keep = { ...replayCut }, at = (stage, t) => { Object.assign(replayCut, { on: true, stage, t }); drawReplayTransition(); const c = replayCutCanvas, g = (x, y) => ctxReplayCut.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data[3]; return [g(0.02, 0.02), g(0.98, 0.02), g(0.5, 0.1), g(0.02, 0.98), g(0.98, 0.98)]; };
        const f = [0, 0.3, 0.5, 0.7, 1].map((k) => at('OPEN', REPLAY_WIPE.open * k)); out.fade = f.every((q) => q.every((v) => Math.abs(v - q[0]) <= 1)) && f[0][0] === 255 && f.every((q, i) => !i || q[0] < f[i - 1][0]) && f[4][0] === 0;
        Object.assign(replayCut, keep); runLiveTransition(); out.liveCut = [replayCut.on, replayCut.stage, tx(replayCut.word), replayCutCanvas.hidden, ctxReplayCut.getImageData(2, 2, 1, 1).data[3]].join(); Object.assign(replayCut, keep, { on: false }); replayCutCanvas.hidden = true; }
      replay.view = 'DRAMA'; replayInfo.mode = 'OFF'; for (let i = 0; i < 400 && !(director.kind === 'WIDE' && director.b >= 0 && replayTagEls[0].classList.contains('on')); i++) __step(1);
      const plate = (el) => [el.querySelectorAll('svg.pilot-emblem').length, el.querySelector('i').textContent, el.querySelector('b').textContent].join('/'), P = enemies[0].profile, want = [`1/AAA/BBB`, `1/${P.pilot}/${P.mech}`];
      const tags = replayTagEls.map((el) => plate(el.firstElementChild)); out.tags = tags.slice().sort().join() === want.slice().sort().join();
      replayInfo.mode = 'FULL'; __step(1); out.focus = !$('replayFocusName').firstElementChild && $('replayFocusStats').textContent.startsWith((director.a < 0 ? 'AAA' : P.pilot) + '　') && replayTagEls.every((el) => getComputedStyle(el.firstElementChild).visibility === 'visible');
      // 接写: 機体全体（中心から横2.4m・上下2.4m）が画面に収まる。左下に名前
      { const v = new THREE.Vector3(), q = new THREE.Vector3(), keep = [camera.position.clone(), camera.quaternion.clone(), camera.fov]; out.near = []; for (const k of ['LOW', 'BACK']) { cutReplayTo(k, -1, 0, 1); updateReplayDirector(1 / 60, 0.99); applyReplayCameraBeforeRender(); camera.updateMatrixWorld(true); camera.updateProjectionMatrix(); getDirectorCore(-1, q); const R = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0); out.near.push([[2.4, 0], [-2.4, 0], [0, 2.4], [0, -2.4]].every(([a, b]) => { v.copy(q).addScaledVector(R, a); v.y += b; v.project(camera); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1; })); restoreReplayCameraAfterRender(); } cutReplayTo('LOW', -1, 0, 5); __step(1); out.nearName = plate($('replayFocusName')) === want[0]; director.dur = 0; }
      replay.speed = 4; for (let i = 0; i < 4000 && !replay.ended; i++) __step(1); let held = 0; for (let i = 0; i < 300 && !(replayCut.on && replayCut.stage === 'OPEN'); i++) { __step(1); if (replayCut.on) held++; } out.repeat = held > 40 && !replay.ended && simTick < 60;
      const inR = said.filter((q) => q[0]); out.idol = inR.some((q) => q[2]) || rings.includes(true) || voices.includes(true); out.calls = [inR.length, rings.length, voices.length, said.filter((q) => !q[0] && q[2]).length]; window.BM_SKIP_REPLAY_CUT = true; for (let i = 0; i < 60; i++) __step(1); $('replayExitBtn').click(); return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    const replayCutLogoOk = await page.evaluate(() => replayCutLogo.naturalWidth === 1400 && /title-logo-en|data:/.test(replayCutLogo.src) && replayCutLogo !== document.querySelector('.title-logo'));
    check('リプレイ: 名前のそばにエンブレムとメサイア名。だれの声・字幕・着信音も出ない（試合中は出る）', !cutR.err && cutR.tags && cutR.focus && cutR.near.every(Boolean) && cutR.nearName && replayCutLogoOk && cutR.live && !cutR.idol && cutR.calls[0] > 0 && cutR.calls[1] > 0 && cutR.calls[3] > 0, cutR);
    check('リプレイ: 始まりとリピートに切り替わりを挟む。画面を覆いきってから始め、開くまで進まない', !cutR.err && cutR.close === 'CLOSE,false,false,true' && cutR.covered && !cutR.ran && cutR.stages === 'CLOSE,SHOW,OPEN' && cutR.sec > 1.5 && cutR.sec < 2.4 && cutR.done && cutR.repeat, cutR);
    check('切り替わり: 後半は黒がクロスフェードで消える。ホストの観戦の始まりにも「-LIVE-」で出る', !cutR.err && cutR.fade && cutR.liveCut === 'true,SHOW,-LIVE-,false,255', cutR);
    // 開き直す。検証環境のブラウザ（file://）は、読み込み直すと localStorage を丸ごと取りこぼすことがある（数回に1回。reloadKeepingStorage の説明）ので、中身を持ち越す
    const reopen = async () => {
      const store = await page.evaluate(async () => { const out = Object.keys(localStorage).filter((k) => k.startsWith('bm.replay')).map((k) => [k, localStorage.getItem(k)]); for (const e of replayLibrary.list) out.push([null, e.id, replayLibrary.pending.get(e.id) || await useReplayDb('readonly', (q) => q.get(e.id))]); return out; });
      await page.reload(); await page.waitForFunction(() => typeof openReplayViewer === 'function' && !document.getElementById('mainMenuOverlay').classList.contains('is-loading'), null, { timeout: 60000 });
      await page.evaluate(async (q) => { for (const [k, v, d] of q) if (k) localStorage.setItem(k, v); else await useReplayDb('readwrite', (st) => st.put(d, v)); }, store);
    };
    // リプレイビューワー: 開き直しても残っていて、同じ試合になる。版・数値の違い、ずれ、保護、削除
    await reopen();
    const lib = await page.evaluate(() => {
      const out = {}, $ = (id) => document.getElementById(id), L = replayLibrary, item = (i) => $('replayViewerList').querySelectorAll('.replay-lib-item')[i], act = (i, a) => item(i).querySelector(`[data-act="${a}"]`);
      renderer.render = (s, c) => { s.updateMatrixWorld(); c.updateMatrixWorld(); };
      $('menuReplayViewerBtn').click(); const old = L.list.length; out.stale = isReplayViewerOpen() && old >= 3 && act(0, 'play').disabled;      // 前の試合は数値を変えて遊んだので、再生できない
      closeReplayViewer(); vsLength = 120; startVsAi(); __step(500); triggerTapAction(); __step(500); openMainMenu();
      out.saved = L.list.length === old + 1 && L.list[0].mode === 'VS' && !L.list[0].done;
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    await reopen();
    const lib2 = await page.evaluate(async () => {
      const out = {}, $ = (id) => document.getElementById(id), L = replayLibrary, item = (i) => $('replayViewerList').querySelectorAll('.replay-lib-item')[i], act = (i, a) => item(i).querySelector(`[data-act="${a}"]`);
      renderer.render = (s, c) => { s.updateMatrixWorld(); c.updateMatrixWorld(); };
      const tap = async (i) => { act(i, 'play').click(); for (let k = 0; k < 100 && replayLibrary.loading; k++) await new Promise((q) => setTimeout(q, 20)); }, run = async () => { await tap(0); const on = replay.on && !isReplayViewerOpen(); replay.repeat = false; replay.speed = 4; for (let i = 0; i < 2000 && !replay.ended; i++) __step(1); const r = [on, replay.ended, replay.drift, replay.rec.chk.length >= 3]; $('replayExitBtn').click(); return [...r, isReplayViewerOpen(), gameModeState.screen === 'MENU'].join(); };
      $('menuReplayViewerBtn').click(); out.same = await run();
      L.list[0].ver = '00001'; saveReplayList(); const R = await loadArchivedReplay(L.list[0].id); R.config.seed++; await useReplayDb('readwrite', (q) => q.put(JSON.stringify(R), L.list[0].id)); renderReplayViewer(); out.old = Boolean(item(0).querySelector('.replay-lib-note')) && !act(0, 'play').disabled; out.drift = await run();
      act(0, 'keep').click(); out.keep = L.list[0].keep; const n = L.list.length, id = L.list[0].id;
      const fake = { config: { ...R.config }, own: R.own, marks: [], ev: R.ev, chk: [], sig: R.sig, end: 600, pad: 'x'.repeat(1000000) }; for (let i = 0; i < 25; i++) archiveReplay(fake);
      out.cap = L.list.length <= REPLAY_KEEP_MAX && L.list.reduce((a, e) => a + e.size, 0) <= REPLAY_KEEP_CHARS && L.list.some((e) => e.id === id) && (await useReplayDb('readonly', (q) => q.getAllKeys())).length === L.list.length;
      renderReplayViewer(); const m = L.list.length; act(0, 'delete').click(); out.ask = L.list.length === m; act(0, 'delete').click(); out.del = L.list.length === m - 1; localStorage.setItem('bm.replayData.v1.' + L.list[0].id, '{broken'); await tap(0); out.broken = L.list.length === m - 2 && !replay.on;
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('リプレイビューワー: 試合が自動で残り、開き直しても同じ試合を再生でき、終わると一覧へ戻る。数値が変わった試合は再生できない', !lib.err && !lib2.err && lib.stale && lib.saved && lib2.same === 'true,true,false,true,true,true', { lib, lib2 });
    check('リプレイビューワー: 記録とずれたら知らせる。保護した試合は自動で消えず、件数と容量を守る。削除は2回押し。壊れた記録は外す', !lib2.err && lib2.old && lib2.drift === 'true,true,true,true,true,true' && lib2.keep && lib2.cap && lib2.ask && lib2.del && lib2.broken, lib2);
    check('リプレイ: 撃破・再出撃・持ち替え・画面の回転があっても、全部の刻みで記録した試合と同じ', !r.err && r.bad === -1 && r.n > 1500 && r.kills > 0 && r.deaths > 0, r);
    check('リプレイ: 一時停止・速さ・自由な視点。視点を変えても計算用のカメラは変わらない', !r.err && r.on && r.pause && r.speeds === '40,80,5,10' && r.orbit && r.stop, r);
    check('リプレイ: 指の位置は残さない。結果の画面へ戻り、ハイスコアは増えない。やり直した試合は出さない', !r.err && r.btn && !r.ui && r.back && r.menu && r.reset && errors.length === 0, { r, errors });
    check('リプレイ（00521）: 既定はドラマチックビュー・使用武器のみ・操作の帯は最小化', !r.err && r.def === 'DRAMA,true,WEAPON,true,true', r.def);
    check('リプレイ: ドラマチックは俯瞰と接写を織り交ぜ、機体を画面に収め、計算は変わらない', !r.err && r.drama === 'DRAMA' && r.dramaBad === -1 && r.cuts >= 8 && r.kinds === 'BACK,LOW,WIDE' && r.both > 0.9 && r.lost < 20, r);
    check('リプレイ: 俯瞰に2機の全武器と、使っている武器の射程円を出す（使っている武器だけ濃い）。武器だけ・なしに切り替えられる', !r.err && r.info.all > 0 && r.info.box === r.info.all && r.info.act === r.info.used && r.info.act > 0 && r.info.alpha && r.info.circles && r.info.taps[0] === `WEAPON,${r.info.all},false,false` && r.info.taps[1] === 'OFF,0,false,true' && r.info.taps[2] === `FULL,${r.info.all},true,false`, r);
    check('累積: 対戦で操作できる時間だけと、撃破を数えて端末に残す。リプレイの再生中は数えない', !r.err && r.time > 0.5 && r.time < 5.05 && r.kill === 1 && r.saved && r.info.count && /0:00:/.test(r.info.row), r);
    check('リプレイ: 既定で最初に戻って繰り返す（切れば止まる）。操作は最小化して戻せる。繰り返しても物が増えない', !r.err && r.mini && r.open && r.wait && r.loop && r.once && Math.abs(r.leak) < 20, r);
    check('リプレイ: 対AI戦の結果の画面から再生し、終わると同じ結果の画面へ戻る', !r.err && r.vsOpen && r.vsLast && r.vsOn && r.vsBack, r);
    await ctx.close();
  }

  // --- 165. 対人VS のリプレイ（01h-replay-net.js）: 2ページをつないで戦い、ホスト・参加側それぞれの記録を計算し直すと、全部の刻みで同じになる ---
  if (want('165')) {
    const H = await openPage(browser, { shield: true }), C = await openPage(browser, { rndSeed: 778, shield: true }), both = [H.page, C.page], pause = (ms) => new Promise((q) => setTimeout(q, ms));
    let out = {};
    try {
      for (const p of both) await p.evaluate(() => {
        const ap = applyParamOverrides; applyParamOverrides = () => { ap(); Object.assign(MECH_PARAMS, { SHIELD_MAX: 60, ARMOR_MAX: 160 }); }; applyParamOverrides();      // 撃破・再出撃も起こす
        renderer.render = (s, c) => { s.updateMatrixWorld(); c.updateMatrixWorld(); }; vsLength = 120;
        window.LOG = []; const st = replayAfterStep; replayAfterStep = () => { st(); if (netMatch.active) LOG[simTick] = JSON.stringify([simRng.getState(), ...mech.pos.toArray(), mech.yaw, mech.pitch, mech.hp, mech.shield, mech.isDestroyed, mech.equippedArms, enemies.map((e) => [...e.pos.toArray(), e.hp, e.alive, e.mech.yaw, e.mech.shield, e.mech.equippedArms]), vsMatch.seats.map((q) => q.score), projectiles.length, activeGrenades.length]); };
      });
      await H.page.click('#menuNetVsBtn'); await H.page.click('#netHostBtn');
      await H.page.waitForFunction(() => document.getElementById('netOfferQr').dataset.code, null, { timeout: 20000, polling: 100 });
      const offer = await H.page.evaluate(() => document.getElementById('netOfferQr').dataset.code);
      await C.page.click('#menuNetVsBtn'); await C.page.click('#netJoinBtn');
      await C.page.waitForFunction(() => !document.querySelector('[data-net-panel="scan"]').hidden, null, { timeout: 20000, polling: 100 });
      await C.page.evaluate((t) => netDeliverScan(t), offer);
      await C.page.waitForFunction(() => document.getElementById('netAnswerQr').dataset.code, null, { timeout: 20000, polling: 100 });
      const answer = await C.page.evaluate(() => document.getElementById('netAnswerQr').dataset.code);
      await H.page.click('#netScanAnswerBtn'); await H.page.evaluate((t) => netDeliverScan(t), answer);
      await H.page.waitForFunction(() => !document.querySelector('[data-net-panel="ready"]').hidden, null, { timeout: 20000, polling: 100 });
      await pause(200); await H.page.click('#netStartBtn');
      await C.page.waitForFunction(() => netMatch.active && gameModeState.screen === 'PLAYING', null, { timeout: 10000, polling: 100 });
      const act = (p, i, c) => p.evaluate(([i, c]) => {      // 相手へ向いて、ブースト・スライド・後退・持ち替え・長押し
        const e = netMatch.rival, n = (i + c) % 9; if (!e || mech.isDestroyed) { __step(24); return; }
        const q = getEnemyCoreCenter(e), d = Math.atan2(-(q.x - mech.pos.x), -(q.z - mech.pos.z)) - mech.yaw; queueMechCommand(mech, { type: 'AIM', dYaw: Math.atan2(Math.sin(d), Math.cos(d)), dPitch: solvePitchForWorldTarget(q, springCam.currentShoulder) - mech.pitch, reset: true }); __step(3);
        if (n < 3) queueMechCommand(mech, { type: 'TAP' }); else if (n < 6) queueMechCommand(mech, { type: 'FLICK', dx: n === 4 ? -90 : 90, dy: n === 5 ? -90 : 0 }); else if (n === 6) applyEquippedWeaponForArm('RIGHT', i % 2 ? 'SG' : 'AR'); else if (n === 7) { for (let k = 0; k < 12; k++) { queueMechCommand(mech, { type: 'RETRO', initial: k === 0 }); __step(1); } return; }
        __step(9);
      }, [i, c]);
      for (let i = 0; i < 150; i++) { await act(H.page, i, 0); await pause(6); await act(C.page, i, 4); await pause(6 + (i % 5) * 4); }
      // 残り時間を縮めて決着させる（時計は比べる値に入れていない）
      await H.page.evaluate(() => { window.DEC0 = simTick; vsMatch.left = 0.2; if (vsMatch.seats[0].score === vsMatch.seats[1].score) vsMatch.seats[0].score += 1; });
      for (let i = 0; i < 60 && !(await C.page.evaluate(() => vsMatch.resultOpen)); i++) { for (const p of both) await p.evaluate(() => __step(6)); await pause(12); }
      out.live = await Promise.all(both.map((p) => p.evaluate(() => ({ kills: vsMatch.seats.map((q) => q.kills), tick: simTick, hidden: document.getElementById('vsReplayBtn').classList.contains('hidden') }))));
      await C.page.evaluate(() => openMainMenu()); await H.page.waitForFunction(() => !netMatch.active, null, { timeout: 5000, polling: 50 }); await H.page.evaluate(() => { window.DEC = DEC0; openMainMenu(); }); await pause(500);
      const play = (p) => p.evaluate(async () => {
        const o = {}, A = LOG.slice(), E = replayLibrary.list[0]; o.entry = [E.mode, E.foe, E.done, E.size, E.won, E.score]; window.LOG = []; LOG.length = 0;
        openReplayViewer(); const b = document.querySelector('#replayViewerList [data-act="play"]'); o.can = !b.disabled; b.click(); for (let k = 0; k < 200 && replayLibrary.loading; k++) await new Promise((q) => setTimeout(q, 20));
        o.on = replay.on && netMatch.active; o.role = netMatch.role; replay.repeat = false; replay.view = 'DRAMA'; replay.speed = 2;
        for (let i = 0; i < 9000 && !replay.ended; i++) __step(1);
        const end = Math.min(replay.rec.end, window.DEC || Infinity); o.n = end; o.bad = -1; for (let i = 0; i < end; i++) if (A[i] !== LOG[i]) { o.bad = i; o.diff = [A[i], LOG[i]]; break; }
        o.drift = replay.drift; o.name = getDirectorName(0); exitReplay(); __step(3); o.back = !netMatch.active && gameModeState.screen === 'MENU' && isReplayViewerOpen() && !paramSuspended;
        closeReplayViewer(); vsLength = 120; startVsAi(); __step(150); o.ai = !enemies.find((e) => e.kind === 'RIVAL').netControlled && !netMatch.active; openMainMenu(); return o;
      });
      out.host = await play(H.page); out.client = await play(C.page);
      out.ban = await C.page.evaluate(() => { const L = replayLibrary, e = L.list.find((q) => q.mode === 'NET'); e.sid = 'x'.repeat(8); saveReplayList(); deleteReplaysWith(e.sid); return !L.list.some((q) => q.mode === 'NET') && L.list.length > 0; });
    } catch (e) { out.err = String(e.stack || e); }
    const good = (o, role) => o && o.entry[0] === 'NET' && o.entry[2] && o.can && o.on && o.role === role && o.n > 1500 && o.bad === -1 && !o.drift && o.back && o.ai;
    check('対人VS のリプレイ: ホストの記録を計算し直すと、全部の刻みで同じ。終わると通信の状態を片づけて一覧へ戻る', !out.err && good(out.host, 'host') && out.live[0].kills[0] + out.live[0].kills[1] > 0 && out.live[0].hidden && out.host.entry[4] !== out.client.entry[4], out);
    check('対人VS のリプレイ: 参加側の記録も同じ。相手を BAN すると、その人との試合も消える', !out.err && good(out.client, 'client') && out.ban && H.errors.length + C.errors.length === 0, { out, e: [H.errors, C.errors] });
    await H.ctx.close(); await C.ctx.close();
  }

  // --- 154. ブーストに点火した瞬間のエフェクト（14f-boost-fx.js）---
  if (want('154')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(() => {
      renderer.render = () => {}; const out = {}; startMode('DUEL', { seed: 9 }); __step(5); enemyAttackEnabled = false; autoFire = false;
      const e = enemies.find((u) => u.mech); e.netControlled = true; let calls = [];
      const o = spawnThrusterIgnition; spawnThrusterIgnition = (m, rig, kick, ex, ...q) => { calls.push([m === mech, +kick.toFixed(2), ex.x, ex.y, ex.z]); o(m, rig, kick, ex, ...q); };
      const on = () => BOOST_FX.list.filter((s) => s.on || s.mesh.visible).length;
      const run = (m, cmd) => { for (const [u, z] of [[mech, 40], [e.mech, 0]]) { u.pos.set(60, 0, z); u.vel.set(0, 0, 0); u.yaw = 0; u.dropLocked = u.catapultSkid = false; u.isGrounded = true; u.state = 'IDLE'; u.boostGauge = 100; } __step(70); clearBoostFx(); calls = [];
        execMechCommand(m, cmd); __step(1); const q = { n: calls.length, at: on(), me: calls[0] && calls[0][0], ex: calls[0] ? calls[0].slice(2).map((v) => +v.toFixed(1)) : null }; const s = BOOST_FX.list.find((x) => x.on && x.kind === 'plume'); q.len = s ? +s.size[0].toFixed(1) : 0;
        __step(3); q.stuck = s && s.cone ? (readNozzle(s.cone), +s.mesh.position.distanceTo(_ig.p).toFixed(1)) : -1; __step(26); q.left = on(); q.again = calls.length; return q; };
      out.fwd = run(mech, { type: 'TAP' }); out.side = run(mech, { type: 'FLICK', dx: 80, dy: 0 }); out.up = run(mech, { type: 'FLICK', dx: 0, dy: -80 }); out.rival = run(e.mech, { type: 'TAP' });
      return out;
    }).catch((e) => ({ err: String(e) }));
    const all = r.err ? [] : [r.fwd, r.side, r.up, r.rival];
    check('ブーストの点火: 発火した瞬間に1回だけ出て、進む向きの逆へ噴き、噴流は噴射口に付いて動き、約0.5秒で全部消える。ライバル機でも出る。ページ例外なし', !r.err && all.every((q) => q.n === 1 && q.again === 1 && q.at >= 4 && q.left === 0) && r.fwd.ex[2] > 0.9 && r.side.ex[0] < -0.9 && r.up.ex[1] < -0.5 && r.fwd.len > 7 && r.fwd.stuck > 0 && r.fwd.stuck < 6 && r.fwd.me && !r.rival.me && errors.length === 0, [r, errors]);
    await ctx.close();
  }

  // --- 155. ベンチマーク（16r-benchmark.js）---
  if (want('155')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TOKYO_CITY' });
    const r = await page.evaluate(() => {
      renderer.render = () => {}; const out = {}; openMainMenu(); const before = [currentAreaKey, enemyAttackEnabled, testRivalOnly, rivalSummoned, cityWeather].join();
      const el = (id) => document.getElementById(id), rivals = () => enemies.filter((e) => e.kind === 'RIVAL');
      el('menuBenchBtn').click(); out.ask = !benchmark.on && el('benchPanel').style.display === 'flex' && Boolean(el('benchViewPLAYER')) && Boolean(el('benchViewDYNAMIC'));
      el('benchViewPLAYER').click(); el('benchStartBtn').click();
      out.start = [benchmark.on, benchmark.view, currentAreaKey, rivals().length, mechs.length, new Set(rivals().map((e) => e.id)).size, cityWeather, gameModeState.screen, el('benchPanel').style.display].join();
      out.clear = rivals().every((e) => !obstacles.some((o) => Math.abs(e.homeX - o.x) < o.halfW + 2 && Math.abs(e.homeZ - o.z) < o.halfD + 2));
      // 1 回ぶん進める。視点「ドラマチック」ではカットの並びを集め、描画の前後でカメラが元に戻ることを見る
      const run = (n) => { let locks = 0, moved = 0, swapped = 0, kept = true; const p0 = mech.pos.clone(), cuts = [];
        for (let i = 0; i < n; i++) { stepBenchmark(1 / 60); __step(1); if (lockSystem.lockedTarget) locks++; moved = Math.max(moved, mech.pos.distanceTo(p0));
          updateBenchDirector(1 / 60, 1 / 60); const c0 = camera.position.clone(), q0 = camera.quaternion.clone(), f0 = camera.fov;
          applyBenchCameraBeforeRender(); if (camera.position.distanceTo(c0) > 0.5) swapped++; benchmarkFrame(1000 + i * 16.7); restoreBenchCameraAfterRender();
          if (camera.position.distanceTo(c0) > 1e-6 || Math.abs(camera.quaternion.dot(q0)) < 0.999999 || camera.fov !== f0) kept = false;
          if (director.on && cuts[cuts.length - 1] !== director.kind + director.a) cuts.push(director.kind + director.a); }
        return { locks, moved, swapped, kept, cuts: cuts.join() }; };
      const a = run(60 * 20);
      out.ai = [a.locks > 30, a.moved > 20, benchmark.phase, benchmark.frames.length > 500, a.swapped, a.kept, a.cuts].join();
      out.bar = el('benchBar').style.display;
      stopBenchmark(true);
      const panel = el('benchPanel');
      out.avg = benchmark.result && +benchmark.result.avg.toFixed(1); out.panel = panel.style.display === 'flex' && panel.textContent.includes('fps');
      out.back = [currentAreaKey, enemyAttackEnabled, testRivalOnly, rivalSummoned, cityWeather].join() === before && gameModeState.screen === 'MENU' && mechs.length === 1 + rivals().length && rivals().length <= 1;
      el('benchCloseBtn').click(); out.closed = panel.style.display === 'none';
      // 視点「ドラマチック」: カメラを差し替える。2 回やってもカットの並びは同じ
      el('menuBenchBtn').click(); el('benchViewDYNAMIC').click(); el('benchStartBtn').click(); const d1 = run(60 * 14); stopBenchmark(false);
      startBenchmark(); const d2 = run(60 * 14); out.dyn = [benchmark.view, d1.swapped > 600, d1.kept, d1.cuts.split(',').length > 3, d1.cuts === d2.cuts].join(); out.cuts = d1.cuts;
      el('benchStopBtn').click(); out.stopped = !benchmark.on && gameModeState.screen === 'MENU' && panel.style.display === 'none' && !director.view && !benchmark.cam;
      setBenchView('PLAYER');
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('ベンチマーク: 視点を選んで始める。市街地（夜）にメサイア 6 機（ライバル機 5 機は別々の場所・別々の番号）。自機は AI がロックオンして動く。結果を出し、元のエリアと設定に戻る。中止できる。ページ例外なし',
      !r.err && r.ask && r.start === 'true,PLAYER,VOXEL_CITY,5,6,5,NIGHT,PLAYING,none' && r.clear && r.ai === 'true,true,RUN,true,0,true,' && r.bar === 'flex' && r.avg > 10 && r.panel && r.back && r.closed && r.stopped && errors.length === 0, { r, errors });
    check('ベンチマーク: 視点「プレイヤー」はカメラを差し替えない。「ドラマチック」は描画のあいだだけ差し替えて戻し、カットの並びは毎回同じ', !r.err && r.dyn === 'DYNAMIC,true,true,true,true', r);
    await ctx.close();
  }

  // --- 158. メインメニューの背景（01f-title-replay.js）: 直前の試合の途中を、ドラマチックな視点で暗く流す ---
  if (want('158')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(async () => {
      const out = {}; renderer.render = () => {};
      const T = titleReplay, until = (ph, n = 900) => { let i = 0; for (; i < n && T.phase !== ph; i++) __step(1); return i < n; }, touch = () => { for (const t of ['pointerdown', 'pointerup', 'click']) window.dispatchEvent(new PointerEvent(t)); };
      const state = () => JSON.stringify([equippedArms, playerCarry, getReplaySettings(), currentAreaKey, cityWeather, gameModeState.screen, testRivalOnly, rivalSummoned, lowPowerView, renderScale.current, MechAudio.isEnabled(), lastHandedSide, replay.on]);
      const img = () => { const c = getComputedStyle(titleDefaultImg); return [document.body.classList.contains('title-bg'), c.display !== 'none' && c.visibility === 'visible' && +c.opacity > 0.99, titleDefaultImg.naturalWidth]; };
      __step(200); out.none = T.phase; out.def = [img()];                                   // 試合の記録が無い
      applyEnemyOptions(true, 'RIVAL_ONLY'); startMode('DUEL', { seed: 7, vsLen: 120 }); beginVsMatch(120, false); __step(600); noteReplayKill(enemies[0], null); __step(400); openMainMenu(); __step(2);
      const s0 = state(), stats = JSON.stringify({ ...localStorage }), end = replay.last.end;
      out.play = until('PLAY'); out.at = [simTick, T.target, replay.rec.marks.map((q) => q[0] - 360), end]; __step(130);
      out.live = [replay.on, getReplayView(), isTitleMenuShown() || !mainMenuOverlay.classList.contains('hidden'), lowPowerView, MechAudio.isEnabled(), document.body.classList.contains('title-live'), document.body.classList.contains('replay'), getComputedStyle(commsHud).visibility, getComputedStyle(mainMenuOverlay).getPropertyValue('--title-dim').trim()];
      // 触れた瞬間は、画面の部品の表示を何も変えない（変えると iPhone で1回目のタップが効かない）。映像は止まり、押さずに離したら少しあとで片づく
      { const look = () => JSON.stringify([document.body.className, ...[...document.querySelectorAll('#viewport > *')].map((e) => { const c = getComputedStyle(e); return [e.id, e.hidden, c.display, c.visibility, c.opacity]; })]);
        const b = look(), t0 = simTick; window.dispatchEvent(new PointerEvent('pointerdown')); const c1 = look() === b; __step(90); window.dispatchEvent(new PointerEvent('pointerup')); const c2 = look() === b; __step(6); out.hold = [c1, c2, look() === b, T.on, simTick === t0]; __step(60); out.hold.push(T.on, T.phase); until('PLAY'); __step(130); }
      out.def.push(img()); touch(); out.still = [T.phase, titleStillCanvas.hidden, state() === s0, JSON.stringify({ ...localStorage }) === stats]; __step(200); out.wait = T.phase;      // 触ったら静止画。しばらくはそのまま
      out.again = until('PLAY', 700); out.next = until('SEEK', 1500) || T.phase; until('PLAY'); __step(20);
      startMode('TEST', { seed: 3 }); __step(3); out.battle = [T.phase, T.on, replay.on, titleStillCanvas.hidden, document.body.classList.contains('title-bg'), mainMenuOverlay.classList.contains('hidden'), MechAudio.isEnabled(), Boolean(replay.cur)]; out.def.push(img());
      // 起動した直後と同じ（直前の試合が無い）: 端末に残した試合を使う。タイトル画面のあいだはタップしても止まらない
      { openMainMenu(); const L = replay.last; __step(3); touch(); replay.last = null; T.savedKey = ''; introState.stage = 'title'; for (let i = 0; i < 100 && !getTitleRecord(); i++) await new Promise((q) => setTimeout(q, 20)); const ok = until('PLAY', 1500); touch(); const on = T.on; introState.stage = 'done'; __step(5); const go = T.on; touch(); out.title = [ok, Boolean(T.saved), on, go, T.on].join(); replay.last = L; clearTitleReplay(); startMode('TEST', { seed: 3 }); }
      __step(200); openMainMenu(); until('PLAY'); touch(); openModelViewer(); __step(2); out.viewer = [T.phase, titleStillCanvas.hidden]; closeModelViewer(); __step(2);
      document.getElementById('controlsOverlay').classList.add('open'); __step(200); out.over = T.on; document.getElementById('controlsOverlay').classList.remove('open');      // メニューの上に別の画面
      until('PLAY'); out.replay = [startReplay(), T.on, replay.on, replay.view]; __step(3); exitReplay(); out.err = document.getElementById('runtimeErrorOverlay').classList.contains('open');
      return out;
    }).catch((e) => ({ err2: String(e.stack || e) }));
    check('メニューの背景: 記録が無ければ出さない。あれば撃破の6秒前まで早送りして、ドラマチックな視点で暗く流す（音・HUD なし）', !r.err2 && r.none === 'OFF' && r.play && r.at[2].some((q) => Math.abs(r.at[0] - q) <= 4) && JSON.stringify(r.live) === JSON.stringify([true, 'DRAMA', true, true, false, true, false, 'hidden', '0.5']), r);
    check('メニューの背景: 記録が無いあいだは、市街地の俯瞰の画像。試合が流れ始めたら消え、バトル中は出ない', !r.err2 && JSON.stringify(r.def) === JSON.stringify([[true, true, 1400], [true, false, 1400], [false, false, 1400]]), r.def || r);
    check('メニューの背景: 指が触れた瞬間は、部品の表示を変えずに映像だけ止める（iPhone で1回目のタップが効かなくなるため）。押さずに離せば少しあとで片づく', !r.err2 && JSON.stringify(r.hold) === JSON.stringify([true, true, true, true, true, false, 'STILL']), r.hold || r);
    check('メニューの背景: 触ると静止画になり、武装・設定・保存した記録は元のまま。しばらくするとまた動き、最後まで来たら別の場面へ', !r.err2 && JSON.stringify(r.still) === JSON.stringify(['STILL', false, true, true]) && r.wait === 'STILL' && r.again && r.next === true, r);
    check('メニューの背景: 試合・ビューワー・リプレイを始めると片づく。別の画面が上に開いているあいだは始めない', !r.err2 && JSON.stringify(r.battle) === JSON.stringify(['OFF', false, false, true, false, true, true, true]) && r.viewer[0] === 'OFF' && r.viewer[1] && r.over === false && r.replay[0] && !r.replay[1] && !r.err, r);
    check('タイトルの背景: 直前の試合が無くても、端末に残した試合を流す。タイトルのタップでは止まらず、メニューへ続く', !r.err2 && r.title === 'true,true,true,true,false', r);
    check('メニューの背景: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 157. 発火・シールドの輝き（07・07b・11g）: 重ねた光が、もとのエフェクトと一緒に消える。発射の光は、爆発の光を横取りしない ---
  if (want('157')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true });
    const r = await page.evaluate(() => {
      renderer.render = () => {}; const out = {}; startMode('DUEL', { seed: 9 }); __step(5); enemyAttackEnabled = false; autoFire = false;
      const at = new THREE.Vector3(0, 3, 0), d = new THREE.Vector3(0, 0, -1), halos = () => muzzleFlashPool.filter((f) => f.halo.visible).length, lights = () => explosionLights.filter((e) => e.active).length;
      __step(80); spawnMuzzleFlash(at, d, MUZZLE_FLASH_REF_IMPACT); out.shot = [halos(), lights()]; __step(12); out.shotEnd = [halos(), lights()];
      spawnMuzzleFlash(at, d, 2); out.small = [halos(), lights()]; __step(12);
      for (const e of explosionLights) startExplosionLight(at, 7); const peak = explosionLights.map((e) => e.peak).join(); spawnMuzzleFlash(at, d, MUZZLE_FLASH_REF_IMPACT); out.kept = explosionLights.map((e) => e.peak).join() === peak; __step(60);
      const fx = () => [mech.shieldFx.ball.visible, mech.shieldFx.shine.visible, mech.shieldFx.aura.visible].join();
      mech.shield = mech.shieldMax; __step(30); noteShieldHit(mech, d); __step(1); out.hit = fx(); __step(40); out.hitEnd = fx();
      mech.shield = 0; __step(1); out.brk = fx(); mech.shieldDelay = 9; __step(60); out.brkEnd = fx();
      POST_FX.on = true; const a = fxGain(2); POST_FX.on = false; out.gain = [a > 1 && a < 2, fxGain(2)];
      return out;
    }).catch((e) => ({ err: String(e) }));
    check('発火・シールドの輝き: 重ねた光はもとのエフェクトと一緒に消え、発射の光は爆発の光を横取りしない。光のにじみが「あり」のときは控えめ。ページ例外なし', !r.err && r.shot.join() === '1,1' && r.shotEnd.join() === '0,0' && r.small.join() === '1,0' && r.kept && r.hit === 'true,true,true' && r.hitEnd === 'false,false,false' && r.brk === 'true,true,true' && r.brkEnd === 'false,false,false' && r.gain.join() === 'true,2' && !errors.length, r);
    await ctx.close();
  }

  // --- 158. レティクル（15k-reticle.js）: 出撃の演出の形が残る。捕捉 → ロックオン → 近接 ---
  if (want('158')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA', shield: true, hudBoot: true });
    const r = await page.evaluate(() => {
      const out = {}, V = reticleView; renderer.render = () => {};
      const draw = (f) => { const o = strokeReticle, list = []; strokeReticle = (c, add, color, w, a, g) => { list.push([color, w, +a.toFixed(2)]); return o(c, add, color, w, a, g); }; (f || (() => drawOverlay2D()))(); strokeReticle = o; return list; };
      startMode('DUEL', { seed: 5 }); enemyAttackEnabled = false; autoFire = false;
      let gap = 0, seen = false; for (let i = 0; i < 125; i++) { __step(1); const n = draw().filter((q) => q[1] === RETICLE_W.bracket).length; if (n) seen = true; else if (seen) gap++; } out.boot = [seen, gap, hudBoot.on].join();
      const e = enemies.find((q) => q.mech); e.netControlled = true; e.mech.pos.set(mech.pos.x + 300, mech.pos.y, mech.pos.z); lockSystem.lockedTarget = null; __step(60);
      out.idle = [V.state, Math.round(V.half), Math.round(V.r), draw().every((q) => q[0] === 'sky-200')].join();
      mech.yaw = 0; e.mech.vel.set(0, 0, 0); e.mech.pos.set(mech.pos.x + 1, mech.pos.y, mech.pos.z - 30); lockSystem.captureCandidate = e; lockSystem.captureTimer = CAPTURE_HOLD_DURATION * 0.5; simTime += 0.1; draw(); out.cap = [V.state, V.lit].join(); out.capHalf = V.half;
      lockSystem.captureCandidate = null; lockSystem.lockedTarget = e; __step(40); const L = draw(); out.lock = [V.state, Math.round(V.half), Math.round(V.r)].join(); out.red = L.some((q) => q[0] === 'red-500' && q[1] === RETICLE_W.bracketLock) && !L.some((q) => q[0] === 'yellow-300');
      reticleBox.classList.add('melee'); const M = draw(); out.melee = V.state === 'melee' && M.length > 0 && M.every((q) => q[0] === 'yellow-300'); reticleBox.classList.remove('melee');
      out.thin = Math.max(...Object.values(RETICLE_W)) <= 1.4 && RETICLE_W.tick < 1; out.clear = RETICLE_ALPHA === HUD_ALPHA_MAX && AIM_MARKER_WAIT_ALPHA >= 0.7;
      Object.assign(hitFeedback, { flicker: 1, visible: false }); lockSystem.lockedTarget = null; out.off = draw(() => drawReticle(ctx2d, 390, 844)).length; hitFeedback.visible = true; out.hit = draw(() => drawReticle(ctx2d, 390, 844)).every((q) => q[0] === 'red-500'); hitFeedback.flicker = 0;
      setRadialMenuOpen(true); __step(5); out.menu = draw().length; setRadialMenuOpen(false); __step(20);
      destroyPlayerMech(); __step(3); out.dead = draw().length; out.old = document.querySelectorAll('.reticle-ring, .reticle-cross, .reticle-converge').length;
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('レティクル: 出撃の演出のかぎ括弧が、途切れずにそのままレティクルになる。ふだんは水色で開いている', !r.err && r.boot === 'true,0,false' && r.idle === 'idle,34,46,true', r);
    check('レティクル: 捕まえているあいだは目盛りが進んだ分だけ点き、括弧が縮む。ロックオンで赤く囲み、近接が出せるときは全部黄色', !r.err && r.cap === 'capture,12' && r.capHalf < 33 && r.capHalf > 23 && r.lock === 'locked,22,36' && r.red && r.melee && r.thin && r.clear, r);
    check('レティクル: 被弾で赤く点滅、換装メニュー中・撃破中は出ない。以前の円は残っていない。ページ例外なし', !r.err && r.off === 0 && r.hit && r.menu === 0 && r.dead === 0 && r.old === 0 && errors.length === 0, { r, errors });
    await ctx.close();
  }

  // --- 166. 対人VS の接続: 最大 7 台（ホスト＋参加 6）。もう1人招待・顔ぶれの一覧・1人抜けてもほかはつながったまま ---
  if (want('166')) {
    const H = await openPage(browser), A = await openPage(browser, { rndSeed: 11 }), B = await openPage(browser, { rndSeed: 22 });
    const pause = (ms) => new Promise((r) => setTimeout(r, ms)), out = {}, errs = [];
    const wf = (P, fn) => P.page.waitForFunction(fn, null, { timeout: 20000, polling: 100 });
    try {
      for (const [P, name] of [[H, 'HOSTY'], [A, 'ALPHA'], [B, 'BRAVO']]) await P.page.evaluate((n) => { const p = getPilotProfile(); savePilotProfile({ ...p, pilot: n }); }, name);
      // 1人目
      await H.page.click('#menuNetVsBtn'); await H.page.click('#netHostBtn');
      const join = async (P) => {
        await wf(H, () => document.getElementById('netOfferQr').dataset.code && !document.querySelector('[data-net-panel="offer"]').hidden);
        const offer = await H.page.evaluate(() => document.getElementById('netOfferQr').dataset.code);
        await P.page.click('#menuNetVsBtn'); await P.page.click('#netJoinBtn');
        await wf(P, () => !document.querySelector('[data-net-panel="scan"]').hidden);
        await P.page.evaluate((t) => netDeliverScan(t), offer);
        await wf(P, () => document.getElementById('netAnswerQr').dataset.code);
        const answer = await P.page.evaluate(() => document.getElementById('netAnswerQr').dataset.code);
        await H.page.click('#netScanAnswerBtn'); await H.page.evaluate((t) => netDeliverScan(t), answer);
        await wf(P, () => !document.querySelector('[data-net-panel="ready"]').hidden);
        await wf(H, () => !document.querySelector('[data-net-panel="ready"]').hidden);
        return offer;
      };
      const offer1 = await join(A);
      await pause(300);
      out.one = await H.page.evaluate(() => ({ more: !document.getElementById('netInviteMoreBtn').hidden, rows: document.querySelectorAll('#netPeerList .net-peer-row').length, start: !document.getElementById('netStartBtn').disabled }));
      // 2人目: もう1人招待 → 席 2 の招待
      await H.page.click('#netInviteMoreBtn');
      await wf(H, () => document.getElementById('netOfferQr').dataset.code && !document.querySelector('[data-net-panel="offer"]').hidden && !document.getElementById('netOfferBackBtn').hidden);
      // 前の招待への返事は受け付けない（席の番号が違う）
      out.slot2 = await H.page.evaluate(() => netUnpackSignal(document.getElementById('netOfferQr').dataset.code).slot);
      await join(B);
      await pause(400);
      out.host = await H.page.evaluate(() => ({ guests: BMNet.guestCount(), slots: BMNet.peers.map((p) => p.slot).join(), roster: netGetRoster().map((q) => q.slot + ':' + q.pilot).join(), rows: [...document.querySelectorAll('#netPeerList .net-peer-row b')].map((b) => b.textContent).join(), head: document.getElementById('netReadyPeer').textContent }));
      out.a = await A.page.evaluate(() => ({ my: BMNet.mySlot, roster: netGetRoster().map((q) => q.slot + ':' + q.pilot).join(), rows: [...document.querySelectorAll('#netPeerList .net-peer-row b')].map((b) => b.textContent).join(), ban: document.querySelectorAll('#netPeerList [data-net-ban]').length }));
      out.b = await B.page.evaluate(() => ({ my: BMNet.mySlot, roster: netGetRoster().map((q) => q.slot + ':' + q.pilot).join() }));
      // 送り分け: 全員・1人だけ・送ってきた人を除く
      await A.page.evaluate(() => { window.__got = []; BMNet.on('ctrl', (m, s) => { if (m.t === 'probe') window.__got.push(m.n + '@' + s); }); });
      await B.page.evaluate(() => { window.__got = []; BMNet.on('ctrl', (m, s) => { if (m.t === 'probe') window.__got.push(m.n + '@' + s); }); });
      await H.page.evaluate(() => { BMNet.sendCtrl({ t: 'probe', n: 'all' }); BMNet.sendCtrlTo(2, { t: 'probe', n: 'two' }); BMNet.sendCtrl({ t: 'probe', n: 'notone' }, 1); });
      await pause(400);
      out.gotA = await A.page.evaluate(() => window.__got.join()); out.gotB = await B.page.evaluate(() => window.__got.join());
      out.gate = await H.page.evaluate(() => ({ disabled: document.getElementById('netStartBtn').disabled, note: !document.getElementById('netPartyNote').hidden }));
      // 1人抜けても、ホストともう1人はつながったまま
      await A.page.evaluate(() => closeNetLobby(false));
      await wf(H, () => BMNet.peers.length === 1);
      await pause(300);
      out.left = await H.page.evaluate(() => ({ panel: !document.querySelector('[data-net-panel="ready"]').hidden, roster: netGetRoster().map((q) => q.slot).join(), status: document.getElementById('netStatus').textContent }));
      out.bAfter = await B.page.evaluate(() => ({ ok: BMNet.isConnected(), roster: netGetRoster().map((q) => q.slot).join() }));
      for (const P of [H, A, B]) errs.push(...P.errors);
    } catch (e) { out.err = String(e.stack || e); }
    check('対人VS（00523）: 1人目のあとに「もう1人招待」が出て、次の招待は席 2。顔ぶれの一覧に全員が出る', !out.err && out.one.more && out.one.rows === 0 && out.one.start && out.slot2 === 2 && out.host.guests === 2 && out.host.slots === '1,2' && out.host.roster === '0:HOSTY,1:ALPHA,2:BRAVO' && out.host.rows === 'BRAVO' && out.a.my === 1 && out.b.my === 2 && out.a.roster === '0:HOSTY,1:ALPHA,2:BRAVO' && out.b.roster === out.a.roster && out.a.rows === 'BRAVO' && out.a.ban === 0, out);
    check('対人VS（00523）: 全員へ・1人だけ・送ってきた人を除いて送れる。1人抜けてもほかはつながったまま', !out.err && out.gotA === 'all@0' && out.gotB === 'all@0,two@0,notone@0' && out.left.panel && out.left.roster === '0,2' && out.left.status.length > 0 && out.bAfter.ok && out.bAfter.roster === '0,2', out);
    check('対人VS（00523・00524）: 3台でも対戦開始を押せる（案内は出ない）。ページ例外なし', !out.err && !out.gate.disabled && !out.gate.note && errs.length === 0, { gate: out.gate, errs });
    for (const P of [H, A, B]) await P.ctx.close();
  }

  // --- 167. 3 台の対戦（15m-net-party.js）: 自分の機体は自分の端末が動かし、ほかの全員に届く。当たりは撃った端末が決めて持ち主が減らす。撃破・スコア・結果 ---
  if (want('167')) {
    const H = await openPage(browser), A = await openPage(browser, { rndSeed: 11 }), B = await openPage(browser, { rndSeed: 22 }), all = [H, A, B];
    const pause = (ms) => new Promise((r) => setTimeout(r, ms)), out = {}, errs = [];
    const wf = (P, fn) => P.page.waitForFunction(fn, null, { timeout: 20000, polling: 100 });
    const run = async (frames) => { for (let i = 0; i < frames; i += 6) { for (const P of all) await P.page.evaluate(() => window.__step(6)); await pause(12); } };
    try {
      for (const [P, name] of [[H, 'HOSTY'], [A, 'ALPHA'], [B, 'BRAVO']]) await P.page.evaluate((n) => { const p = getPilotProfile(); savePilotProfile({ ...p, pilot: n }); autoFire = false; }, name);
      await H.page.click('#menuNetVsBtn'); await H.page.click('#netHostBtn');
      const join = async (P) => {
        await wf(H, () => document.getElementById('netOfferQr').dataset.code && !document.querySelector('[data-net-panel="offer"]').hidden);
        const offer = await H.page.evaluate(() => document.getElementById('netOfferQr').dataset.code);
        await P.page.click('#menuNetVsBtn'); await P.page.click('#netJoinBtn');
        await wf(P, () => !document.querySelector('[data-net-panel="scan"]').hidden);
        await P.page.evaluate((t) => netDeliverScan(t), offer);
        await wf(P, () => document.getElementById('netAnswerQr').dataset.code);
        const answer = await P.page.evaluate(() => document.getElementById('netAnswerQr').dataset.code);
        await H.page.click('#netScanAnswerBtn'); await H.page.evaluate((t) => netDeliverScan(t), answer);
        await wf(P, () => !document.querySelector('[data-net-panel="ready"]').hidden);
      };
      await join(A); await pause(200); await H.page.click('#netInviteMoreBtn'); await join(B); await pause(400);
      await H.page.evaluate(() => { vsLength = 120; setCityWeather('DUSK', false); switchBattleArea('TEST_ARENA'); });
      out.gate = await H.page.evaluate(() => !document.getElementById('netStartBtn').disabled && document.getElementById('netPartyNote').hidden);
      await H.page.click('#netLogToggleBtn');      // 通信ログも記録する
      await H.page.click('#netStartBtn');
      await wf(A, () => netParty.on); await wf(B, () => netParty.on);
      await run(240);
      const view = () => ({ on: netParty.on, slot: netParty.slot, units: [...netParty.units.keys()].join(), names: enemies.filter((e) => e.netSlot !== undefined).map((e) => e.netSlot + ':' + e.name).join(), area: currentAreaKey, weather: cityWeather, net: netMatch.active, me: mech.pos.toArray().map((v) => +v.toFixed(2)), rec: Boolean(replay.cur) });
      out.v = {}; for (const [k, P] of [['h', H], ['a', A], ['b', B]]) out.v[k] = await P.page.evaluate(view);
      // A の位置が H と B に届く（止まったあと）
      await run(240);
      const aPos = await A.page.evaluate(() => mech.pos.toArray());
      out.seen = [];
      for (const P of [H, B]) out.seen.push(await P.page.evaluate((p) => { const e = netParty.units.get(1).e; return +e.pos.distanceTo(new THREE.Vector3(...p)).toFixed(2); }, aPos));
      // A が撃つと、H と B では見た目だけの弾が出る
      await A.page.evaluate(() => { const e = netParty.units.get(2).e; fireArmShot('RIGHT', WEAPONS.AR, e, mech); });
      await pause(300);
      out.shotSeen = []; for (const P of [H, B]) out.shotSeen.push(await P.page.evaluate(() => projectiles.length > 0 && projectiles.every((p) => p.visualOnly)));
      // 当たり: A の端末で B の機体に当てる → B の HP が減る（A の端末では減らさない）
      const hp0 = await B.page.evaluate(() => [mech.hp, mech.shield]);
      out.aLocal = await A.page.evaluate(() => { const e = netParty.units.get(2).e, before = e.hp; netHitScope = true; damageEnemy(e, 300, null, 0, 0, new THREE.Vector3(0, 0, 1), 'bullet'); netHitScope = false; return e.hp === before; });
      // 車・残骸の爆発（自分の攻撃でない当たり）は送らない
      await A.page.evaluate(() => { const e = netParty.units.get(2).e; damageEnemy(e, 999, null, 0, 0, null, 'blast'); });
      await pause(300); await run(12);
      const hp1 = await B.page.evaluate(() => [mech.hp, mech.shield]);
      out.hit = { hp0, hp1 };
      // 撃破: A が B を倒す → ホストのスコア（A 100 点・B 被撃破 1）が全員に届く
      await A.page.evaluate(() => { const e = netParty.units.get(2).e; for (let i = 0; i < 10; i++) { netHitScope = true; damageEnemy(e, 400, null, 0, 0, new THREE.Vector3(0, 0, 1), 'bullet'); netHitScope = false; } });
      await pause(400); await run(30);
      const score = () => [...netParty.seats].map(([s, q]) => `${s}:${q.score}/${q.kills}/${q.deaths}`).join();
      out.score = {}; for (const [k, P] of [['h', H], ['a', A], ['b', B]]) out.score[k] = await P.page.evaluate(score);
      out.bDead = await B.page.evaluate(() => mech.isDestroyed);
      out.hSeesBDead = await H.page.evaluate(() => !netParty.units.get(2).e.alive);
      out.banner = await A.page.evaluate(() => [document.getElementById('vsScoreMe').textContent, document.querySelector('#vsBanner .vs-side.me .vs-label').textContent].join());
      // 時間切れ: いちばん点の高い A が 1 位。結果に全員の順位
      await H.page.evaluate(() => { netParty.left = 0.05; });
      await pause(100); await run(200);
      out.res = {}; for (const [k, P] of [['h', H], ['a', A], ['b', B]]) out.res[k] = await P.page.evaluate(() => ({ open: vsMatch.resultOpen, head: document.getElementById('vsResultHead').textContent, rows: document.querySelectorAll('#vsResultRows tr').length, rematch: !document.getElementById('vsRematchBtn').hidden }));
      // 通信ログ: ホストは全員分、参加者は自分の分。結果画面からコピーできる
      await pause(300);
      out.log = {}; for (const [k, P] of [['h', H], ['a', A], ['b', B]]) out.log[k] = await P.page.evaluate(() => { const b = document.getElementById('vsNetLogBtn'); return { btn: b.offsetWidth > 100, label: b.textContent, on: netLog.on, text: buildNetLogText() }; });
      await H.page.click('#netLogToggleBtn', { timeout: 500 }).catch(() => H.page.evaluate(() => localStorage.setItem('bm.netLog.v1', '0')));
      // B が抜けると、ほかの端末から B の機体が消え、H と A は続けられる
      await H.page.click('#vsRematchBtn'); await pause(300); await run(60);
      await B.page.evaluate(() => openMainMenu());
      await pause(800); await run(30);
      out.left = {}; for (const [k, P] of [['h', H], ['a', A]]) out.left[k] = await P.page.evaluate(() => ({ log: netLog.on, on: netParty.on, units: [...netParty.units.keys()].join(), ghost: enemies.some((e) => e.netSlot === 2) }));
      for (const P of all) errs.push(...P.errors);
    } catch (e) { out.err = String(e.stack || e); }
    const v = out.v || {};
    check('3台の対戦（00524）: 2人以上が参加していると対戦開始を押せ、全員が乱戦を始める（ほかの2人がライバル機・天候とエリアはホストに揃う・記録はしない）', !out.err && out.gate && v.h.on && v.a.on && v.b.on && !v.h.net && v.h.units === '1,2' && v.a.units === '0,2' && v.b.units === '0,1' && v.a.names === '0:HOSTY,2:BRAVO' && v.b.area === 'TEST_ARENA' && v.b.weather === 'DUSK' && !v.a.rec, out);
    check('3台の対戦（00524）: 自分の機体の位置がほかの全員に届く（参加者どうしはホストの中継）。ほかの人の弾は見た目だけ', !out.err && out.seen.every((d) => d < 1.0) && out.shotSeen.every(Boolean), { seen: out.seen, shot: out.shotSeen });
    check('3台の対戦（00524）: 当たりは撃った端末が決めて、受けた端末が減らす（撃った端末では減らさない。車や残骸の爆発は送らない）', !out.err && out.aLocal && out.hit.hp0[0] + out.hit.hp0[1] - (out.hit.hp1[0] + out.hit.hp1[1]) > 250 && out.hit.hp0[0] + out.hit.hp0[1] - (out.hit.hp1[0] + out.hit.hp1[1]) < 700, out.hit);
    check('3台の対戦（00524）: 撃破はホストが数え、全員に同じスコアが届く。上の帯は自分の順位', !out.err && out.bDead && out.hSeesBDead && out.score.h.includes('1:100/1/0') && out.score.h.includes('2:0/0/1') && out.score.a === out.score.h && out.score.b === out.score.h && out.banner.startsWith('100,') && out.banner.includes('1'), { score: out.score, banner: out.banner });
    check('3台の対戦（00524）: 時間切れで結果画面。全員の順位が並び、再戦はホストだけ', !out.err && out.res.a.open && out.res.h.open && out.res.b.open && out.res.a.rows === 3 && !out.res.a.rematch && out.res.h.rematch && out.res.b.head !== out.res.a.head, out.res);
    {
      const L = out.log || {}, t = (k) => (L[k] ? L[k].text.split('\n---\n')[1].split('\n') : []), n = (k, re) => t(k).filter((l) => re.test(l)).length, h = t('h'), at = (re) => { const l = h.find((q) => re.test(q)); return l ? parseFloat(l) : NaN; };
      const ms = h.map((l) => parseFloat(l)), sum = { lines: [h.length, t('a').length], chars: L.h && L.h.text.length, hit: [at(/ s1 T phit to=s2/), at(/ s0 R phit s1/), at(/ s2 R phit s1/), at(/ s2 D S /)], span: ms[ms.length - 1] };
      if (process.env.BM_VERBOSE && L.h) { console.log(JSON.stringify(sum), h.filter((l) => / (T|R|P|D|K|W|V) /.test(l) && !/pvs/.test(l)).slice(0, 60).join('\n')); require('fs').writeFileSync('/tmp/party.txt', L.h.text); }
      check('3台の通信ログ: ホストは全員分を、ホストの時計で時刻順に1本に並べる（射撃・当たり・被弾・撃破・得点・往復時間・1秒ごとの届き方）', !out.err && L.h.btn && !L.h.on && [/ s0 f /, / s1 f /, / s2 f /, / s0 G s1 n=/, / s1 G s2 n=/, / s2 G s0 n=/, / s1 T shot AR/, / s2 P shot AR s1/, / s0 V 1 2/, / s0 K s2/, / s2 K S/, / s1 Y s0/].every((re) => n('h', re) > 0)
        && ms.every((v, i) => !i || v >= ms[i - 1]) && sum.span <= 30001 && sum.hit.every((v, i) => Number.isFinite(v) && (!i || v >= sum.hit[i - 1] - 60)      // テストの時計は止まりながら進むので、そろえた時刻が 40ms ほどずれる
        ) && /by s0 \(host, all players\)/.test(L.h.text), sum);
      check('3台の通信ログ: 参加者の端末は自分の分だけで、ボタンにもそう出る。記録しない試合では止まる', !out.err && L.a.btn && L.b.btn && L.a.label !== L.h.label && t('a').length > 20 && t('a').every((l) => / s1 /.test(l)) && !out.left.h.log && !out.left.a.log, { a: L.a && L.a.label, sum, left: out.left });
    }
    check('3台の対戦（00524）: 1人抜けても、残りは続けられる（抜けた人の機体は消える）。ページ例外なし', !out.err && out.left.h.on && out.left.a.on && out.left.h.units === '1' && out.left.a.units === '0' && !out.left.h.ghost && !out.left.a.ghost && errs.length === 0, { left: out.left, errs });
    for (const P of all) await P.ctx.close();
  }

  // --- 168. ホスト観戦（00525）: 参加 2 人以上でホストが「観戦する」と、ホストは戦わず、リプレイと同じ見せ方の LIVE になる ---
  if (want('168')) {
    const H = await openPage(browser), A = await openPage(browser, { rndSeed: 11 }), B = await openPage(browser, { rndSeed: 22 }), all = [H, A, B];
    const pause = (ms) => new Promise((r) => setTimeout(r, ms)), out = {}, errs = [];
    const wf = (P, fn) => P.page.waitForFunction(fn, null, { timeout: 20000, polling: 100 });
    const run = async (frames) => { for (let i = 0; i < frames; i += 6) { for (const P of all) await P.page.evaluate(() => window.__step(6)); await pause(12); } };
    try {
      for (const [P, name] of [[H, 'HOSTY'], [A, 'ALPHA'], [B, 'BRAVO']]) await P.page.evaluate((n) => { const p = getPilotProfile(); savePilotProfile({ ...p, pilot: n }); autoFire = false; localStorage.removeItem('bm.replayInfo.v2'); }, name);
      await H.page.click('#menuNetVsBtn'); await H.page.click('#netHostBtn');
      const join = async (P) => {
        await wf(H, () => document.getElementById('netOfferQr').dataset.code && !document.querySelector('[data-net-panel="offer"]').hidden);
        const offer = await H.page.evaluate(() => document.getElementById('netOfferQr').dataset.code);
        await P.page.click('#menuNetVsBtn'); await P.page.click('#netJoinBtn');
        await wf(P, () => !document.querySelector('[data-net-panel="scan"]').hidden);
        await P.page.evaluate((t) => netDeliverScan(t), offer);
        await wf(P, () => document.getElementById('netAnswerQr').dataset.code);
        const answer = await P.page.evaluate(() => document.getElementById('netAnswerQr').dataset.code);
        await H.page.click('#netScanAnswerBtn'); await H.page.evaluate((t) => netDeliverScan(t), answer);
        await wf(P, () => !document.querySelector('[data-net-panel="ready"]').hidden);
      };
      await join(A); await pause(200);
      out.obs1 = await H.page.evaluate(() => document.getElementById('netObserveBtn').hidden);      // 参加 1 人では出ない
      await H.page.click('#netInviteMoreBtn'); await join(B); await pause(400);
      await H.page.evaluate(() => { vsLength = 120; switchBattleArea('TEST_ARENA'); });
      out.obs2 = await H.page.evaluate(() => !document.getElementById('netObserveBtn').hidden);
      await H.page.click('#netObserveBtn');
      out.note = await H.page.evaluate(() => !document.getElementById('netObserveNote').hidden && document.getElementById('netObserveBtn').textContent.includes('ON'));
      await H.page.click('#netStartBtn');
      await wf(A, () => netParty.on); await wf(B, () => netParty.on);
      await run(300);
      const tag = () => document.getElementById('castTag').hidden ? '' : document.getElementById('castTag').textContent;
      out.h = await H.page.evaluate((tagFn) => {
        const t = new Function('return (' + tagFn + ')()');
        const vis = (id) => getComputedStyle(document.getElementById(id)).display !== 'none';
        return { observe: netParty.observe, units: [...netParty.units.keys()].join(), seats: [...netParty.seats.keys()].join(), live: document.body.classList.contains('live') && document.body.classList.contains('replay'), tag: t(), view: getReplayView(), mini: replay.mini, info: replayInfo.mode, bar: vis('replayBar'), open: vis('replayOpenBtn'), hidden: !playerRig.root.visible && mech.isDestroyed, respawn: respawnView.active, focus: director.a, replayOn: replay.on };
      }, tag.toString());
      if (process.env.BM_SHOT) { await run(120); await H.page.screenshot({ path: '/tmp/live-host.png' }); }      // 見た目の確認用（BM_SHOT=1）
      // 2 人で撃ち合っても、ホストは狙われず、カットはいつも参加者を追う
      const cuts = new Set();
      for (let i = 0; i < 12; i++) { await run(60); cuts.add(await H.page.evaluate(() => director.a)); }
      out.cuts = [...cuts].sort().join();
      out.a = await A.page.evaluate(() => ({ units: [...netParty.units.keys()].join(), seats: [...netParty.seats.keys()].join(), live: document.body.classList.contains('live'), tag: document.getElementById('castTag').hidden }));
      // 自由視点にすると、参加者のまわりを回る。カメラは有限
      out.orbit = await H.page.evaluate(() => { document.getElementById('replayViewBtn').click(); window.__step(2); const f = getLiveFocusUnit(); return [getReplayView(), f.netSlot !== undefined, [camera.position.x, camera.position.y].every(Number.isFinite)].join(); });
      await H.page.evaluate(() => { document.getElementById('replayViewBtn').click(); });
      // A が B を倒す → ホストの上の帯は 1位の名前と点
      await A.page.evaluate(() => { const e = netParty.units.get(2).e; for (let i = 0; i < 10; i++) { netHitScope = true; damageEnemy(e, 400, null, 0, 0, new THREE.Vector3(0, 0, 1), 'bullet'); netHitScope = false; } });
      await pause(400); await run(30);
      out.banner = await H.page.evaluate(() => [document.getElementById('vsScoreMe').textContent, document.querySelector('#vsBanner .vs-side.me .vs-label').textContent].join());
      out.rest = await H.page.evaluate(() => { const P = netParty, s0 = P.seats, p0 = P.players; P.seats = new Map([...s0, [5, { ...makePartySeat(), score: 0, deaths: 3 }]]); P.players = [...p0, { slot: 5, pilot: 'CARLA' }]; netPartySyncVsView(); const t = document.getElementById('vsRest').textContent; P.seats = s0; P.players = p0; netPartySyncVsView(); return [t, document.getElementById('vsRest').textContent]; });
      // 時間切れ: ホストの結果は「観戦」、LIVE の見せ方は外れる
      await H.page.evaluate(() => { netParty.left = 0.05; }); await pause(100); await run(200);
      out.res = await H.page.evaluate(() => ({ open: vsMatch.resultOpen, head: document.getElementById('vsResultHead').textContent, a: document.getElementById('vsResultMeName').textContent, rows: document.querySelectorAll('#vsResultRows tr').length, live: document.body.classList.contains('live') }));
      // 再戦すると、また観戦。終了ボタンで抜けると、全員が終わる
      await H.page.click('#vsRematchBtn'); await pause(300); await run(60);
      out.again = await H.page.evaluate(() => netParty.observe && document.body.classList.contains('live'));
      await H.page.evaluate(() => document.getElementById('replayExitBtn').click());
      await pause(800); await run(30);
      out.end = {}; for (const [k, P] of [['h', H], ['a', A], ['b', B]]) out.end[k] = await P.page.evaluate(() => ({ on: netParty.on, live: document.body.classList.contains('live'), menu: !document.getElementById('mainMenuOverlay').classList.contains('hidden') }));
      for (const P of all) errs.push(...P.errors);
    } catch (e) { out.err = String(e.stack || e); }
    const h = out.h || {};
    check('ホスト観戦: 3人以上が戦うときは、帯の下に 3 位からの名前と点も出す', !out.err && /CARLA/.test(out.rest[0])  && /0$/.test(out.rest[0]) && out.rest[1] === '', out.rest || out);
    check('ホスト観戦（00525）: 参加が 2 人以上のときだけ「観戦する」が出る。オンで始めると、ホストは試合に出ない', !out.err && out.obs1 && out.obs2 && out.note && h.observe && h.units === '1,2' && h.seats === '1,2' && h.hidden && !h.respawn && out.a.units === '2' && out.a.seats === '1,2' && !out.a.live && out.a.tag, { h, a: out.a });
    check('ホスト観戦（00525）: ホストの画面はリプレイと同じ見せ方（LIVE・ドラマチック・使用武器のみ・操作の帯は最小化）。カットは参加者だけを追う', !out.err && h.live && h.tag.includes('LIVE') && h.view === 'DRAMA' && h.mini && h.info === 'WEAPON' && !h.bar && h.open && !h.replayOn && h.focus >= 0 && !out.cuts.split(',').includes('-1') && out.orbit === 'ORBIT,true,true', { h, cuts: out.cuts, orbit: out.orbit });
    check('ホスト観戦（00525）: 上の帯は 1位、結果は「観戦」で全員の順位。再戦でもまた観戦', !out.err && out.banner.startsWith('100,') && out.banner.includes('ALPHA') && out.res.open && out.res.head === '観戦' && out.res.a === 'ALPHA' && out.res.rows === 2 && !out.res.live && out.again, { banner: out.banner, res: out.res, again: out.again });
    check('ホスト観戦（00525）: 観戦を終えると対戦も終わり、全員メニューへ。ページ例外なし', !out.err && !out.end.h.on && !out.end.a.on && !out.end.b.on && !out.end.h.live && out.end.h.menu && out.end.a.menu && errs.length === 0, { end: out.end, errs });
    for (const P of all) await P.ctx.close();
  }

  // --- 169. 対AI戦の乱戦（15n-vs-ffa.js）: AI を 3 機にすると、全員が全員と戦う。だれの撃破かで点が付き、結果に全員の順位。リプレイでも同じになる ---
  if (want('169')) {
    const { ctx, page, errors } = await openPage(browser);
    let r = {};
    try {
      r = await page.evaluate(() => {
        const out = {};
        document.querySelector('[data-vs-ai="3"]').click();
        out.note = document.getElementById('vsAiCountNote').textContent;
        vsLength = 120; switchBattleArea('TEST_ARENA'); autoFire = false;
        window.LOG = []; const sim = updateSimulation;
        updateSimulation = (dt, t) => { sim(dt, t); LOG.push(JSON.stringify([simTick, simRng.getState(), ...mech.pos.toArray(), mech.hp, enemies.map((e) => [...e.pos.toArray(), e.hp, e.alive]), vsFfa.on ? [...vsFfa.seats.values()].map((q) => q.score) : 0])); };
        startVsAi();
        out.ffa = vsFfa.on && vsAiCount === 3 && enemies.length === 3;
        out.keys = enemies.map((e) => e.ffaKey).join();
        out.names = new Set(enemies.map((e) => e.profile.pilot)).size;
        out.seats = [...vsFfa.seats.keys()].join();
        // 40 秒そのまま戦わせる（外から何も変えない。あとでリプレイと比べる）
        let aiHits = 0, aiTargets = 0;
        for (let i = 0; i < 60 * 40; i++) {
          __step(1);
          if (i % 60 === 0) { aiTargets += enemies.filter((e) => e.aiTarget && e.aiTarget !== playerAsTarget).length; aiHits += enemies.filter((e) => e.lastHit && e.lastHit.by && e.lastHit.by !== 0 && simTime - e.lastHit.t < 1).length; }
        }
        const A = LOG.slice();
        out.aiTargets = aiTargets; out.aiHits = aiHits;
        out.aiScore = [...vsFfa.seats].filter(([k]) => k > 0).reduce((a, [, q]) => a + q.score, 0);
        // 決まった撃破: AI 2 が AI 1 を倒すと AI 2 に 100 点
        const s0 = vsFfa.seats.get(2).score, e1 = enemies.find((e) => e.ffaKey === 1), e2 = enemies.find((e) => e.ffaKey === 2);
        if (!e1.alive) { e1.respawnTimer = 0; __step(400); }
        for (let i = 0; i < 20 && e1.alive; i++) damageEnemy(e1, 500, null, 0, 0, null, 'bullet', { mech: e2.mech, weapon: 'AR' });
        out.ai2 = vsFfa.seats.get(2).score - s0;
        // 自滅（だれにも当てられていない）は、だれの点にもならない
        const total = () => [...vsFfa.seats.values()].reduce((a, q) => a + q.score, 0);
        const e3 = enemies.find((e) => e.ffaKey === 3);
        if (!e3.alive) { e3.respawnTimer = 0; __step(400); }
        __step(200); e3.lastHit = null; const t0 = total(); for (let i = 0; i < 20 && e3.alive; i++) damageEnemy(e3, 500, null, 0, 0, null, 'crash');
        out.selfKill = total() - t0;
        out.banner = document.querySelector('#vsBanner .vs-side.me .vs-label').textContent;
        vsFfa.left = 0.05; for (let i = 0; i < 600 && !vsMatch.resultOpen; i++) __step(1);
        out.res = { open: vsMatch.resultOpen, rows: document.querySelectorAll('#vsResultRows tr').length, rematch: !document.getElementById('vsRematchBtn').hidden };
        // リプレイ: 同じ刻みを計算し直すと全部同じ
        const L = replay.last;
        out.rec = Boolean(L && L.config.vsAi === 3);
        LOG.length = 0; startReplay(L); replay.speed = 4; replay.repeat = false;
        __step(120);
        const rows = [...document.querySelectorAll('#vsRest .vs-rest-row')];      // 00534: リプレイでは帯に入らない全員を並べる
        out.rest = [rows.length, rows.every((r) => r.children.length === 3 && r.children[1].textContent.startsWith(tx('rival.pilot_n', { n: '' }).trim())), document.getElementById('vsBanner').classList.contains('multi'), document.querySelector('#vsBanner .vs-side.foe .vs-label').getBoundingClientRect().right <= document.getElementById('vsBanner').getBoundingClientRect().right + 1, document.getElementById('vsBanner').getBoundingClientRect().left >= 0].join();
        for (let i = 0; i < 9000 && !replay.ended; i++) __step(1);
        const B = LOG.slice(0, A.length);
        out.same = A.length >= 2400 && B.length === A.length && A.every((x, i) => x === B[i]);
        out.firstDiff = out.same ? -1 : A.findIndex((x, i) => x !== B[i]);
        document.getElementById('replayExitBtn').click(); __step(3);
        // AI 1 機に戻すと、今までの 1 対 1
        document.querySelector('[data-vs-ai="1"]').click(); startVsAi();
        out.duel = !vsFfa.on && enemies.length === 1 && document.querySelector('#vsBanner .vs-side.me .vs-label').textContent === tx('vs.me');
        openMainMenu();
        return out;
      });
    } catch (e) { r.err = String(e.stack || e); }
    check('対AI戦の乱戦（00531）: AI を 3 機にすると乱戦（席は自機と AI 1〜3、名前と色は別々）', !r.err && r.ffa && r.keys === '1,2,3' && r.names === 3 && r.seats === '0,1,2,3' && r.note.includes('4'), r);
    check('対AI戦の乱戦（00531）: AI はほかの AI も狙って撃ち、AI どうしの撃破で AI に点が付く', !r.err && r.aiTargets > 10 && r.aiHits > 0 && r.ai2 === 100 && r.selfKill === 0, { aiTargets: r.aiTargets, aiHits: r.aiHits, aiScore: r.aiScore, ai2: r.ai2, selfKill: r.selfKill });
    check('対AI戦の乱戦（00531）: 上の帯は自分の順位、結果は全員の順位。リプレイで計算し直すと全部の刻みが同じ。1 機に戻すと 1 対 1', !r.err && /位/.test(r.banner) && r.res.open && r.res.rows === 4 && r.res.rematch && r.rec && r.same && r.duel, { banner: r.banner, res: r.res, rec: r.rec, same: r.same, firstDiff: r.firstDiff, duel: r.duel });
    check('対AI戦の乱戦（00534）: リプレイでは帯に入らない全員（2人）を 順位・名前・点 で並べる。名前は省略して帯からはみ出さない', !r.err && r.rest === '2,true,true,true,true', r.rest);
    check('対AI戦の乱戦（00531）: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 162. 左上の REPLAY・LIVE（01b の syncCastTag） ---
  if (want('162')) {
    const { page, errors, ctx } = await openPage(browser, { area: 'TEST_ARENA' });
    const r = await page.evaluate(() => {
      const out = {}, el = document.getElementById('castTag'), R = (q) => q.getBoundingClientRect(); renderer.render = () => {};
      const see = () => { __step(2); return el.hidden ? '' : `${el.textContent},${el.classList.contains('live')}`; };
      applyEnemyOptions(true, 'RIVAL_ONLY'); startMode('DUEL', { seed: 7, vsLen: 120 }); beginVsMatch(120, false); __step(300); out.play = see();
      openMainMenu(); __step(2); out.menu = see();
      startReplay(); __step(10); out.replay = see(); const a = R(el), b = R(document.querySelector('.vs-banner')); out.corner = a.left < 20 && a.top < 20 && b.height > 0 && (b.top >= a.bottom || b.left >= a.right);
      // 残り時間と点: HUDエディタで画面の外・薄い・奥へ動かしてあっても、リプレイの全部の視点で同じ所に出る
      const shown = () => { const q = document.getElementById('vsBanner'), c = getComputedStyle(q), t = R(q); return t.width > 150 && t.left >= 0 && t.right <= innerWidth && t.top >= R(el).bottom && t.bottom < 120 && c.visibility === 'visible' && +c.opacity >= 0.79 && +c.zIndex >= 40 && /\d:\d\d/.test(document.getElementById('vsTime').textContent) && document.getElementById('vsScoreMe').textContent !== ''; };
      setHudPart('timer', { x: -900, y: -700, s: 0.5, a: 0.2, z: -5 }); vsMatch.seats[1].score = 230; replay.speed = 0.25; out.views = [];
      for (const v of ['PLAY', 'DRAMA', 'ORBIT']) for (const mini of [false, true]) { replay.view = v; replay.mini = mini; __step(3); out.views.push(shown()); }
      replay.view = 'DRAMA'; out.pts = []; for (let i = 0; i < 1500 && out.pts.length < 2; i++) { __step(1); const w = director.kind === 'WIDE', q = w ? replayTagEls[director.a >= 0 ? 0 : 1] : document.getElementById('replayFocus'), t = q.querySelector('em'); if ((w ? director.b >= 0 || director.a >= 0 : director.a >= 0) && director.view && t && out.pts.length === (w ? 0 : 1)) out.pts.push(t.textContent); }
      delete hudLayout.over.portrait.timer; applyHudLayout();
      exitReplay(); out.after = see();
      for (let i = 0; i < 900 && titleReplay.phase !== 'PLAY'; i++) __step(1); out.title = [titleReplay.phase, see()].join(); stopTitleReplay();
      startMode('DUEL', { seed: 7 }); const N = { active: netMatch.active, role: netMatch.role }, tag = (o) => { Object.assign(netMatch, o); syncCastTag(); const v = el.hidden ? '' : el.textContent; Object.assign(netMatch, N, { observe: false }); syncCastTag(); return v; };
      out.net = [tag({ active: true, role: 'host', observe: false }), tag({ active: true, role: 'host', observe: true }), tag({ active: true, role: 'client', observe: true }), el.hidden].join();
      return out;
    }).catch((e) => ({ err: String(e.stack || e) }));
    check('リプレイ: 残り時間と点を、どの視点でも出す（HUDエディタの位置・濃さ・重ね順に関係なく）。名前の札にも点', !r.err && r.views && r.views.every(Boolean) && r.views.length === 6 && r.pts.join() === '230 pt,230 pt', r);
    check('左上の表示: リプレイ中だけ REPLAY。スコアと重ならない。試合中・メニュー・メニューの背景では出ない', !r.err && r.play === '' && r.menu === '' && r.replay === 'REPLAY,false' && r.corner && r.after === '' && r.title === 'PLAY,', r);
    check('左上の表示: 通信対戦を観戦しているホストだけ LIVE。戦っているホストと参加側には出ない。ページ例外なし', !r.err && r.net === ',LIVE,,true' && errors.length === 0, { r, errors });
    await ctx.close();
  }

  await browser.close();
  console.log(`合計 ${((Date.now() - T_START) / 1000).toFixed(1)}秒`);
  console.log(failed ? `\n${failed} 件失敗` : '\nすべて成功');
  process.exit(failed ? 1 : 0);
})();
