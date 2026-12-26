// ============================================================================
// 01e-replay-transition.js
// リプレイの始まり（最初の再生・「最初から」・リピート）と、ホストの観戦の始まりに挟む、画面の切り替わり
//  - 観戦（runLiveTransition）は、始まった試合を待たせないので、閉じる帯は無く黒から始める。文字は「-LIVE-」
//  - 閉じる: タイトルロゴのオレンジの帯と同じ、45度に切った帯が左右から互い違いに走り、画面を黒（タイトルの地の色）で覆う
//  - 見せる: 出撃のレティクルの立ち上がり（15h-hud-boot.js）と同じ部品。光の線 → 回りながら集まるかぎ括弧 → 目盛りの輪 → ロゴが中央から開く → 「-REPLAY-」
//  - 開く: 黒とロゴが薄れて、動き始めた試合の場面にクロスフェードする
//  - 覆いきってから試合を最初に戻すので、組み直しの重いフレームは見えない。開き始めるまで再生は進めない（isReplayHeld）
//  - 覆っているあいだは、画面の操作を受け付けない。見た目だけ（乱数は使わない）
//  - テストは window.BM_SKIP_REPLAY_CUT = true で飛ばす（すぐ始まる）
// 主な定義: replayCut, runReplayTransition, updateReplayTransition, isReplayHeld
// ============================================================================
'use strict';

const REPLAY_WIPE = {      // [始まり, 長さ]（秒）。show の中は、覆いきってからの時刻
  close: 0.4, open: 0.7, bands: 9, stagger: 0.42,
  line: [0, 0.45], brackets: [0.04, 0.5], ticks: [0.12, 0.7], logo: [0.16, 0.36], word: [0.34, 0.4], pulse: [0.8, 0.45], out: 0.98
};
const replayCut = { on: false, t: 0, stage: '', drawn: false, fn: null, word: 'replay.cut_word' };      // stage: CLOSE → SHOW → OPEN
const replayCutCanvas = document.getElementById('replayCutCanvas'), ctxReplayCut = replayCutCanvas.getContext('2d');
const replayCutLogo = document.getElementById('replayCutLogo');      // 日本語の読みの無いロゴ（assets/ui/title-logo-en.webp）
const isReplayHeld = () => replayCut.on && replayCut.stage !== 'OPEN';

// fn: 画面を覆いきったところで1回だけ呼ぶ（試合を最初に戻す処理）
function runReplayTransition(fn) {
  if (window.BM_SKIP_REPLAY_CUT) { fn(); return; }
  if (replayCut.on) return;
  Object.assign(replayCut, { on: true, t: 0, stage: 'CLOSE', drawn: false, fn, word: 'replay.cut_word' });
  drawReplayTransition();
  replayCutCanvas.hidden = false;
}
// 観戦の始まり。試合はもう動いているので、組み直しも一時停止もしない（isReplayHeld はリプレイの進みにだけ効く）
function runLiveTransition() {
  if (window.BM_SKIP_REPLAY_CUT) return;
  Object.assign(replayCut, { on: true, t: 0, stage: 'SHOW', drawn: true, fn: null, word: 'cast.cut_live' });
  drawReplayTransition();
  replayCutCanvas.hidden = false;
}
// フレームごと（17-main-loop.js）。重いフレームでも動きが飛ばないように、進める時間に上限を付ける
function updateReplayTransition(frameDt) {
  const C = replayCut, F = REPLAY_WIPE;
  if (!C.on) return;
  if (C.stage === 'CLOSE' && C.drawn) {      // 覆った絵が画面に出た次のフレームで、試合を組み直す
    const fn = C.fn;
    C.fn = null; C.stage = 'SHOW'; C.t = 0;
    try { fn(); } catch (e) { C.on = false; replayCutCanvas.hidden = true; throw e; }
    if (!replay.on) C.stage = 'OPEN';        // 始められなかったときは、そのまま開く
  } else C.t += Math.min(frameDt, 1 / 30);
  if (C.stage === 'CLOSE' && C.t >= F.close) { C.t = F.close; C.drawn = true; }
  else if (C.stage === 'SHOW' && C.t >= F.out) { C.stage = 'OPEN'; C.t = 0; }
  else if (C.stage === 'OPEN' && C.t >= F.open) { C.on = false; replayCutCanvas.hidden = true; return; }
  drawReplayTransition();
}

function drawReplayTransition() {
  const C = replayCut, F = REPLAY_WIPE, ctx = ctxReplayCut, { w, h } = getViewportSize(), dpr = Math.min(window.devicePixelRatio || 1, 2), W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (replayCutCanvas.width !== W || replayCutCanvas.height !== H) { replayCutCanvas.width = W; replayCutCanvas.height = H; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  if (C.stage === 'CLOSE') drawReplayBands(ctx, w, h, C.t / F.close);
  else {
    const k = C.stage === 'OPEN' ? THREE.MathUtils.clamp(C.t / F.open, 0, 1) : 0;
    ctx.fillStyle = bmRgba('black', 1 - k * k * (3 - 2 * k)); ctx.fillRect(-w / 2 - 1, -h / 2 - 1, w + 2, h + 2);
  }
  if (C.stage !== 'CLOSE') drawReplayEmblem(ctx, w, h, C.stage === 'SHOW' ? C.t : F.out + C.t);
  ctx.restore();
}
// 45度に傾いた、閉じる帯。k: 0〜1
function drawReplayBands(ctx, w, h, k) {
  const F = REPLAY_WIPE, n = F.bands, E = (w + h) / (2 * Math.SQRT2), b = 2 * E / n, run = 2 * E + b * 4.5, mid = (n - 1) / 2;
  ctx.save();
  ctx.rotate(Math.PI / 4);
  for (let i = 0; i < n; i++) {
    const late = Math.abs(i - mid) / mid * F.stagger, q = THREE.MathUtils.clamp((k - late) / (1 - F.stagger), 0, 1), e = 1 - Math.pow(1 - q, 1.6);
    const s = i % 2 ? -1 : 1, x = -E - b + run * e, y = -E + i * b;      // x: 帯の切り口。偶数の帯は左から、奇数の帯は右から
    ctx.save();
    ctx.scale(s, 1);
    // 切り口は、ロゴと同じく画面に対してまっすぐ（帯に対して45度）
    const slab = (x0, x1, y0, y1, color) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(x0 + (y0 - y), y0); ctx.lineTo(x1 + (y0 - y), y0); ctx.lineTo(x1 + (y1 - y), y1); ctx.lineTo(x0 + (y1 - y), y1); ctx.closePath(); ctx.fill();
    };
    const far = 3 * E + b * 6;
    slab(-far, x - b, y - 0.6, y + b + 0.6, bmCss('black'));
    if (q > 0 && q < 1) {      // 切り口を走る、ロゴの帯（太い帯と、細い線）
      const x0 = x - b, len = b * (1.5 + (i % 3) * 0.6), c = bmCss('logo-orange');
      const bar = (a, z, y0, y1) => slab(x0 + a, x0 + z, y + b * y0, y + b * y1, c);
      bar(0, len, 0.12, 0.56); bar(b * 0.4, len + b * 0.9, 0.66, 0.78); bar(len + b * 0.25, len + b * 0.75, 0.12, 0.56);
    }
    ctx.restore();
  }
  ctx.restore();
}
// 中央のロゴと、レティクルの立ち上がりの部品。t: 覆いきってからの秒
function drawReplayEmblem(ctx, w, h, t) {
  const F = REPLAY_WIPE, K = (key) => THREE.MathUtils.clamp((t - F[key][0]) / F[key][1], 0, 1), away = THREE.MathUtils.clamp((t - F.out) / (F.open * 0.7), 0, 1);
  const lw = Math.min(w * 0.658, 504), lh = lw * 303 / 1400, alpha = (k) => { ctx.globalAlpha = HUD_ALPHA_MAX * THREE.MathUtils.clamp(k, 0, 1) * (1 - away); };
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = bmCss('sky-200'); ctx.lineCap = 'round';
  // 光の線
  const l = K('line');
  if (l < 1) {
    const reach = Math.min(w * 0.46, 420), out = reach * hudBootEase(Math.min(1, l / 0.6)), tail = reach * hudBootEase(Math.max(0, (l - 0.4) / 0.6));
    alpha(1.2 - l); applyHudGlow(ctx, 'sky-400'); ctx.lineWidth = 0.9;
    ctx.beginPath(); for (const d of [-1, 1]) { ctx.moveTo(d * tail, 0); ctx.lineTo(d * out, 0); } ctx.stroke();
    ctx.shadowBlur = 0;
  }
  // 目盛りの輪: 上から左右へ分かれて並び、外へ広がって消える
  const k = K('ticks');
  if (k > 0 && k < 1) {
    const N = 24, shown = hudBootEase(Math.min(1, k / 0.6)) * N, gone = Math.max(0, (k - 0.6) / 0.4), r = lw * 0.3 + 34 * gone * gone;
    alpha(1 - gone); ctx.lineWidth = RETICLE_W.tick; ctx.beginPath();
    for (let i = 0; i < shown; i++) for (const d of i ? [-1, 1] : [1]) {
      const a = -Math.PI / 2 + d * i * Math.PI / N, len = i % 6 === 0 ? 11 : 5;
      ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); ctx.lineTo(Math.cos(a) * (r + len), Math.sin(a) * (r + len));
    }
    ctx.stroke();
  }
  // ロゴ: 中央から左右へ開く
  const g = hudBootEase(K('logo'));
  if (g > 0 && away < 1 && replayCutLogo && replayCutLogo.naturalWidth > 0) {
    ctx.save();
    ctx.globalAlpha = 1 - away;
    ctx.beginPath(); ctx.rect(-lw / 2 * g, -lh, lw * g, lh * 2); ctx.clip();
    ctx.drawImage(replayCutLogo, -lw / 2, -lh / 2, lw, lh);
    ctx.restore();
  }
  // かぎ括弧: 外から回りながら集まり、ロゴを囲んで止まる。開くときは外へ
  const b = K('brackets');
  if (b > 0 && away < 1) {
    const e = hudBootEase(b), c = 15, bx = THREE.MathUtils.lerp(lw * 0.5, lw / 2 + 14, e) + 40 * away, by = THREE.MathUtils.lerp(lw * 0.5, lh / 2 + 18, e) + 40 * away;
    ctx.save();
    ctx.rotate((1 - e) * -Math.PI * 0.5);
    alpha(Math.min(1, b * 3)); ctx.lineWidth = RETICLE_W.bracket; ctx.beginPath();
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { ctx.moveTo(x * bx, y * (by - c)); ctx.lineTo(x * bx, y * by); ctx.lineTo(x * (bx - c), y * by); }
    ctx.stroke();
    ctx.restore();
  }
  // 締め: 「-REPLAY-」（字間が詰まりながら出る）と、広がる輪
  const q = K('word');
  if (q > 0 && away < 1) {
    const text = [...tx(replayCut.word)], gap = 5 + 16 * (1 - hudBootEase(q));
    alpha(q / 0.3); ctx.font = '900 15px -apple-system, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const ws = text.map((s) => ctx.measureText(s).width);
    let x = -(ws.reduce((a, v) => a + v, 0) + gap * (text.length - 1)) / 2;
    text.forEach((s, i) => { ctx.fillText(s, x + ws[i] / 2, Math.max(lh / 2 + 44, lw * 0.3 + 26)); x += ws[i] + gap; });
  }
  const p = K('pulse');
  if (p > 0 && p < 1) {
    ctx.globalAlpha = HUD_ALPHA_MAX * (1 - p); applyHudGlow(ctx, 'sky-400');
    ctx.lineWidth = 1.2 * (1 - p) + 0.4; ctx.beginPath(); ctx.arc(0, 0, lw * (0.3 + 0.5 * hudBootEase(p)), 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}
