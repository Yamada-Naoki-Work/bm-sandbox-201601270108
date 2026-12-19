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

async function openPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // 時間と乱数を固定し、フレームを手動で進める（結果を再現可能にする）
  await page.addInitScript(() => {
    let seed = 12345;
    Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    let n = 1000; performance.now = () => n;
    const q = []; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (k) => { for (let i = 0; i < k; i++) { n += 16.667; for (const cb of q.splice(0)) cb(n); } };
  });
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
  {
    const { page, errors, ctx } = await openPage(browser);
    await page.click('#startTestModeBtn'); await page.evaluate(() => window.__step(30));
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

  await browser.close();
  console.log(failed ? `\n${failed} 件失敗` : '\nすべて成功');
  process.exit(failed ? 1 : 0);
})();
