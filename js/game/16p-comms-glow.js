// ============================================================================
// 16p-comms-glow.js
// 通話の文字の光彩を、後ろの景色の明るさに合わせる（明るいほど濃く、暗いほど薄く）
//  - 描いたばかりの3Dの画面から、文字に重なる所を横の線で数本だけ読み、明るさを求める
//  - 結果は css の --comms-dark（0〜1）。光彩そのものは style.css の .comms-hud の --comms-glow
//  - 見た目だけ。読み取りは GPU を待たせない形（WebGL2 の PBO と fence）で、通話が出ているあいだだけ行う
// 主な定義: COMMS_GLOW, commsGlow, sampleCommsBackdrop, getCommsDarkness, updateCommsGlow
// ============================================================================
'use strict';

const COMMS_GLOW = {
  interval: 0.2,          // 明るさを測る間隔（秒）
  rows: 6,                // 読む横の線の数
  dark: 0.08, bright: 0.5,   // 後ろの明るさ（0〜1）。dark 以下で最も薄く、bright 以上で最も濃く
  topShare: 0.35,         // 明るいほうから、この割合の点の平均を使う（一部だけ明るくても、そこの文字が読めるように）
  follow: 5,              // 濃さが変わる速さ（1秒あたり）
  step: 0.04              // これより小さい変化では描き直さない
};
const commsGlow = { value: 0.6, target: 0.6, shown: -1, luma: -1, wait: 0, fresh: true, pbo: null, sync: null, size: 0, buf: null };

// 明るさ（0〜1）→ 光彩の濃さ（0〜1）
function getCommsDarkness(luma) {
  const t = Math.min(1, Math.max(0, (luma - COMMS_GLOW.dark) / (COMMS_GLOW.bright - COMMS_GLOW.dark)));
  return t * t * (3 - 2 * t);
}
// 読んだ点（RGBA）から、明るいほうの平均を求める
function measureCommsLuma(px, size) {
  const hist = new Uint32Array(64);
  let n = 0;
  for (let i = 0; i + 2 < size; i += 16) {   // 横に4点おき
    hist[(px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722) >> 2]++;
    n++;
  }
  let need = Math.max(1, Math.round(n * COMMS_GLOW.topShare)), sum = 0;
  const count = need;
  for (let b = 63; b >= 0 && need > 0; b--) { const c = Math.min(need, hist[b]); sum += c * (b + 0.5); need -= c; }
  return sum / count / 64;
}
function setCommsLuma(luma) {
  commsGlow.luma = luma;
  commsGlow.target = getCommsDarkness(luma);
  if (commsGlow.fresh) { commsGlow.value = commsGlow.target; commsGlow.fresh = false; }   // 出た直後は、すぐ合わせる
}
// 文字に重なる範囲を、3Dの画面のピクセルで返す（左下が原点）
function getCommsPixelRect(gl) {
  const c = threeCanvas.getBoundingClientRect(), t = commsText.getBoundingClientRect(), a = (commsName.classList.contains('hidden') ? commsText : commsName).getBoundingClientRect();
  if (!(c.width > 0 && t.width > 0)) return null;
  const font = parseFloat(getComputedStyle(commsText).fontSize) || 14, scale = t.width / (commsText.offsetWidth || 1);
  const half = Math.max(parseFloat(commsHud.style.getPropertyValue('--comms-rule')) || 8, 4) * font * scale / 2, mid = t.left + t.width / 2;
  const sx = gl.drawingBufferWidth / c.width, sy = gl.drawingBufferHeight / c.height;
  const x0 = Math.max(0, Math.floor((mid - half - c.left) * sx)), x1 = Math.min(gl.drawingBufferWidth, Math.ceil((mid + half - c.left) * sx));
  const y0 = Math.max(0, Math.floor((c.bottom - t.bottom) * sy)), y1 = Math.min(gl.drawingBufferHeight, Math.ceil((c.bottom - a.top) * sy));
  return x1 - x0 > 8 && y1 - y0 > COMMS_GLOW.rows ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
// 描画の直後（同じフレームの中）に呼ぶ
function sampleCommsBackdrop() {
  const gl = renderer.getContext(), G = commsGlow, r = getCommsPixelRect(gl);
  if (!r) return;
  const rowBytes = r.w * 4, size = rowBytes * COMMS_GLOW.rows, async = renderer.capabilities.isWebGL2;
  const rowY = (i) => r.y + Math.floor((i + 0.5) * r.h / COMMS_GLOW.rows);
  if (!G.buf || G.buf.length < size) G.buf = new Uint8Array(size);
  if (!async) {
    for (let i = 0; i < COMMS_GLOW.rows; i++) gl.readPixels(r.x, rowY(i), r.w, 1, gl.RGBA, gl.UNSIGNED_BYTE, G.buf.subarray(i * rowBytes, (i + 1) * rowBytes));
    setCommsLuma(measureCommsLuma(G.buf, size));
    return;
  }
  if (!G.pbo) G.pbo = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, G.pbo);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, size, gl.STREAM_READ);
  for (let i = 0; i < COMMS_GLOW.rows; i++) gl.readPixels(r.x, rowY(i), r.w, 1, gl.RGBA, gl.UNSIGNED_BYTE, i * rowBytes);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  G.size = size;
  G.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
}
function collectCommsBackdrop() {
  const gl = renderer.getContext(), G = commsGlow, st = gl.clientWaitSync(G.sync, 0, 0);
  if (st === gl.TIMEOUT_EXPIRED) return;
  gl.deleteSync(G.sync);
  G.sync = null;
  if (st === gl.WAIT_FAILED) return;
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, G.pbo);
  gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, G.buf, 0, G.size);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  setCommsLuma(measureCommsLuma(G.buf, G.size));
}
// 毎フレーム、描画の直後（17-main-loop.js・16d-hud-editor.js）
function updateCommsGlow(dt) {
  const G = commsGlow;
  if (!commsHud || commsHud.classList.contains('hidden')) {
    G.fresh = true;
    G.wait = 0;
    if (G.sync) { renderer.getContext().deleteSync(G.sync); G.sync = null; }   // 前の通話のときの読み取りは使わない
    return;
  }
  if (G.sync) collectCommsBackdrop();
  G.wait -= dt;
  if (G.wait <= 0 && !G.sync) { G.wait = COMMS_GLOW.interval; sampleCommsBackdrop(); }
  G.value += (G.target - G.value) * Math.min(1, dt * COMMS_GLOW.follow);
  if (Math.abs(G.value - G.shown) >= COMMS_GLOW.step || (G.shown !== G.target && Math.abs(G.value - G.target) < 0.005)) {
    G.shown = Math.abs(G.value - G.target) < 0.005 ? (G.value = G.target) : G.value;
    commsHud.style.setProperty('--comms-dark', G.shown.toFixed(3));
  }
}
