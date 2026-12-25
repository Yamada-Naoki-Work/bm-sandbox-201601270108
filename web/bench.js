'use strict';
// Godot 版と Three.js 版で共通の計測。フレーム時間はどちらもブラウザの requestAnimationFrame の間隔で測る。
// adapter = { name, info(), setCount(n), setShadow(b), setMoving(b), take() -> {frames, script, render, draws} | null }
const BM_STEPS = [250, 500, 1000, 1500, 2000, 3000, 4000, 6000];
const BM_CASES = [
  { key: 'move', label: '影なし・動きあり', shadow: false, moving: true },
  { key: 'shadow', label: '影あり・動きあり', shadow: true, moving: true },
  { key: 'still', label: '影なし・動きなし', shadow: false, moving: false }
];
const BM_STORE = 'bm.webBench.v1';
function bmLoad() { try { return JSON.parse(localStorage.getItem(BM_STORE)) || {}; } catch (e) { return {}; } }
function bmSave(o) { try { localStorage.setItem(BM_STORE, JSON.stringify(o)); } catch (e) { /* 保存できなくても計測は続ける */ } }
async function bmCopy(text, btn) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
    const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; document.body.appendChild(t); t.select();
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } t.remove();
  }
  const old = btn.textContent; btn.textContent = ok ? 'コピーしました' : 'コピーできませんでした'; setTimeout(() => { btn.textContent = old; }, 1500);
}
function bmStats(ms) {
  const s = ms.slice().sort((a, b) => a - b), sum = s.reduce((a, b) => a + b, 0), k = Math.max(1, Math.floor(s.length / 100));
  const worst = s.slice(-k).reduce((a, b) => a + b, 0) / k;
  return { fps: 1000 * s.length / sum, low: 1000 / worst };
}
function bmText(r) {
  let t = `[${r.engine}] ${r.date}\n${r.ua}\nGPU=${r.gpu} 描画=${r.size}\n`;
  for (const c of BM_CASES) {
    if (!r.cases[c.key]) continue;
    t += `■${c.label}\n箱/fps/下位1%/動かすms/描画ms/描画回数\n`;
    for (const x of r.cases[c.key]) t += `${x.n}/${x.fps.toFixed(1)}/${x.low.toFixed(1)}/${x.script.toFixed(1)}/${x.render.toFixed(1)}/${x.draws}\n`;
  }
  return t;
}
function bmStart(ad) {
  const q = new URLSearchParams(location.search), quick = q.has('quick');
  const WARM = quick ? 200 : 1200, MEAS = quick ? 500 : 4000, STOP = quick ? 0 : 20;
  document.body.insertAdjacentHTML('beforeend', '<div id="ui"><div id="live"></div><div id="log"></div><div class="btns"><button class="main" id="go">計測を始める（約1〜2分）</button><button id="cp" disabled>結果をコピー</button><a class="b" href="./">一覧に戻る</a></div></div>');
  const $ = id => document.getElementById(id);
  $('log').textContent = '低電力モードをオフにしてから始めてください。\n計測中は画面に触らないでください。';
  let count = 250, last = 0, live = [], run = null, acc = null, shown = 0;
  const begin = () => {
    const c = BM_CASES[run.ci]; count = BM_STEPS[run.si];
    if (run.si === 0) { ad.setShadow(c.shadow); ad.setMoving(c.moving); }
    ad.setCount(count); ad.take(); run.t0 = performance.now(); run.ms = []; acc = { f: 0, s: 0, r: 0, d: 0 };
  };
  const result = () => ({ engine: ad.name(), gpu: ad.gpu(), size: ad.size(), ua: navigator.userAgent, date: new Date().toLocaleString('ja-JP'), cases: run.cases });
  $('go').onclick = () => { $('go').disabled = true; $('cp').disabled = true; run = { ci: 0, si: 0, cases: {} }; begin(); };
  $('cp').onclick = () => { const r = bmLoad()[ad.key] || run && result(); if (r) bmCopy(bmText(r), $('cp')); };
  if (bmLoad()[ad.key]) $('cp').disabled = false;
  document.addEventListener('visibilitychange', () => { if (document.hidden && run && !run.done) { run = null; $('go').disabled = false; $('log').textContent = '画面が切り替わったため中断しました。もう一度始めてください。'; } last = 0; });
  ad.setCount(count); ad.setShadow(false); ad.setMoving(true);
  const tick = now => {
    requestAnimationFrame(tick);
    if (!last) { last = now; return; }
    const ms = now - last; last = now; if (ms <= 0) return;
    live.push(ms); if (live.length > 30) live.shift();
    if (now - shown > 250) {
      shown = now; const m = live.reduce((a, b) => a + b, 0) / live.length;
      $('live').textContent = `${ad.name()}\n${(1000 / m).toFixed(1)} fps（${m.toFixed(1)} ms） 箱 ${count}` + (run && !run.done ? `\n${BM_CASES[run.ci].label} ${run.si + 1}/${BM_STEPS.length}` : '');
    }
    if (!run || run.done) return;
    const el = performance.now() - run.t0;
    if (el < WARM) { ad.take(); return; }
    run.ms.push(ms);
    const t = ad.take(); if (t) { acc.f += t.frames; acc.s += t.script * t.frames; acc.r += t.render * t.frames; acc.d = t.draws; }
    // 重いときも、エンジン側の報告が1回は届くまで待つ（上限つき）
    if (el < WARM + MEAS || (!acc.f && el < WARM + MEAS * 4)) return;
    const s = bmStats(run.ms), f = acc.f || 1, c = BM_CASES[run.ci];
    (run.cases[c.key] = run.cases[c.key] || []).push({ n: count, fps: s.fps, low: s.low, script: acc.s / f, render: acc.r / f, draws: acc.d });
    $('log').textContent = bmText(result());
    $('log').scrollTop = 1e6;
    run.si++;
    if (run.si >= BM_STEPS.length || s.fps < STOP) { run.si = 0; run.ci++; }
    if (run.ci >= BM_CASES.length) {
      run.done = true; const o = bmLoad(); o[ad.key] = result(); bmSave(o);
      ad.setShadow(false); ad.setMoving(true); count = 250; ad.setCount(250);
      $('go').disabled = false; $('cp').disabled = false; $('go').textContent = 'もう一度計測する'; document.body.dataset.done = '1';
    } else begin();
  };
  requestAnimationFrame(tick);
}
