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
const THREE_SRC = process.env.THREE_JS ? fs.readFileSync(process.env.THREE_JS, 'utf8') : null;

let failed = 0;
function check(name, cond, extra) {
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined && !cond ? '  -> ' + JSON.stringify(extra) : ''));
  if (!cond) failed++;
}

async function openPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // 時間と乱数を固定し、フレームを手動で進める（結果を再現可能にする）
  await page.addInitScript((rndSeed) => {
    let seed = rndSeed;
    Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    let n = 1000; performance.now = () => n;
    const q = []; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (k, ms = 16.667) => { for (let i = 0; i < k; i++) { n += ms; for (const cb of q.splice(0)) cb(n); } };
  }, opts.rndSeed ?? 12345);
  if (THREE_SRC) await page.route(/three(\.min)?\.js/, (r) => r.fulfill({ contentType: 'application/javascript', body: THREE_SRC }));
  await page.goto(DIST);
  await page.waitForFunction(() => typeof THREE !== 'undefined' && document.getElementById('threeCanvas'), null, { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  return { page, errors, ctx };
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });

  // --- 1. 起動・メインメニュー ---
  {
    const { page, errors, ctx } = await openPage(browser);
    const menu = await page.evaluate(() => ({
      version: document.getElementById('menuVersionLabel').textContent,
      footer: document.getElementById('buildVersionFooter').textContent,
      title: document.querySelector('#startTestModeBtn .mode-btn-title').textContent,
      lang: document.documentElement.lang,
      errPanel: !!document.querySelector('.force-err-panel.open')
    }));
    check('起動: エラーパネルが開いていない', !menu.errPanel);
    check('メニュー: バージョン表記が画面下と一致', /^Ver\.1\.02\.\d{5}\.\d{8}_\d\d-\d\d-\d\d$/.test(menu.version) && menu.version === menu.footer, menu);
    check('テキスト: 既定は日本語', menu.title === 'テストモード' && menu.lang === 'ja', menu);
    await page.evaluate(() => { BM_LANG = 'en'; applyStaticTexts(); });
    check('テキスト: en に切り替えられる', (await page.textContent('#startTestModeBtn .mode-btn-title')) === 'Test Mode');
    check('起動: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 2. テストモード・操作・武器メニュー・撃破/復帰 ---
  {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.evaluate(() => window.__step(30));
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
    check('撃破: 武器切替ボタンが押せない', (await page.evaluate(() => getComputedStyle(centerSwapBtn).pointerEvents)) === 'none');
    await page.evaluate(() => window.__step(200));
    check('復帰: HP が戻り、ボタンが押せる', await page.evaluate(() => mech.hp > 0 && !mech.isDestroyed && getComputedStyle(centerSwapBtn).pointerEvents !== 'none'));
    check('テストモード: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 3. 120秒モード・エリア切替 ---
  {
    const { page, errors, ctx } = await openPage(browser);
    await page.evaluate(() => startMode('MODE_120')); await page.evaluate(() => window.__step(120));
    const t = await page.evaluate(() => gameModeState.timerRemaining);
    check('120秒モード: タイマーが減る', t < 119 && t > 100, t);
    await page.evaluate(() => { switchBattleArea('VOXEL_CITY'); window.__step(60); });
    check('エリア切替: 市街地で数フレーム動く', (await page.evaluate(() => currentAreaKey)) === 'VOXEL_CITY' && errors.length === 0, errors);
    await ctx.close();
  }

  // --- 3b. 照準合わせ時間（lockDuration） ---
  {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.evaluate(() => window.__step(10));
    const r = await page.evaluate(() => {
      hasBulletPathClear = () => true;                // 射線は常に通る前提にする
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
      return { lockDuration: w.lockDuration, tA, remainingDuringReload, tB, cAfterLost: c.aimRemaining, reloadTime: w.reloadTime };
    });
    check('照準合わせ: リロード済みでも lockDuration 経つまで撃たない', r.tA >= r.lockDuration - 0.03 && r.tA <= r.lockDuration + 0.1, r);
    check('照準合わせ: リロード中は残り時間が減らない', Math.abs(r.remainingDuringReload - r.lockDuration) < 1e-6, r);
    check('照準合わせ: リロード完了後に lockDuration 数える', r.tB >= 2.0 + r.lockDuration - 0.05 && r.tB <= 2.0 + r.lockDuration + 0.1, r);
    check('照準合わせ: ロックが外れると破棄される', r.cAfterLost === null, r);
    check('照準合わせ: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 4. 挙動の指紋（リファクタリングで挙動が変わっていないことの確認） ---
  // 試合のシードは固定する（ボタンから始めると、起動時に作られる three.js のオブジェクト数で乱数の消費が変わり、シードがずれるため）
  {
    const { page, errors, ctx } = await openPage(browser);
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
  {
    const scenario = async (rndSeed, frameMs, framesPerTick) => {
      const { page, errors, ctx } = await openPage(browser, { rndSeed });
      const out = await page.evaluate(([ms, k]) => {
        const r = (v) => Math.round(v * 1e6) / 1e6;
        const run = (ticks) => window.__step(ticks * k, ms);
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
  {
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
  {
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

  // --- 8. ロックオン表示 ＜◇＞: リコイルで＜＞が外へ跳ね、リコイル終了で元の位置に戻る ---
  {
    const { page, errors, ctx } = await openPage(browser);
    const r = await page.evaluate(() => {
      const k = (rt, rd) => getLockChevronKick({ recoilTimer: rt, recoilDuration: rd });
      const c = document.createElement('canvas'); c.width = 200; c.height = 100;
      Object.assign(lockSystem.left, { firstShotRatio: 0.4, recoilTimer: 0.3, recoilDuration: 0.5 });
      drawLockDiamond(c.getContext('2d'), 100, 50, 13, false);
      return { none: k(0, 0.5), start: k(0.5, 0.5), peak: k(0.5 * (1 - LOCK_CHEVRON_KICK_OUT), 0.5), mid: k(0.2, 0.5), end: k(1e-9, 0.5) };
    });
    check('ロック表示: リコイルなしでは動かない', r.none === 0, r);
    check('ロック表示: リコイル開始直後に外へ跳ねて最大になり、終了で戻る', r.start === 0 && Math.abs(r.peak - 8) < 1e-6 && r.mid > 0 && r.mid < r.peak && r.end < 1e-6, r);
    check('ロック表示: ページ例外なし', errors.length === 0, errors);
    await ctx.close();
  }

  // --- 9. 撃破後の爆発: 2秒後に爆発、半径=モデルを包む球の3倍、ダメージ=max(100, 50×直径)、誘爆、球が地面に届けば砂煙、予兆の火花、残骸の勢い ---
  {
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
  {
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

  {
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
  {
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

  await browser.close();
  console.log(failed ? `\n${failed} 件失敗` : '\nすべて成功');
  process.exit(failed ? 1 : 0);
})();
