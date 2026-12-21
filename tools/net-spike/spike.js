// ============================================================================
// tools/net-spike/spike.js
// 対人VS 通信検証ページの画面と計測。
//   ホスト  : 枠ごとに招待QRを出す → クライアントの返事QRを読む → 接続
//   クライアント: ホストの招待QRを読む → 返事QRを出す → 接続
// 接続後は、対戦を想定した量のデータを流して遅延・欠落を測る。
//   state チャネル: ping 4回/秒、ホスト→全員のスナップショット 20回/秒（6機分）、クライアント→ホストの入力 20回/秒
// 開発用ツールなので画面の文字列は docs/texts.md を通していない（ゲーム本体に移植するときに texts.md へ移す）。
// ============================================================================
'use strict';

const MAX_SLOTS = 6;
const SNAPSHOT_HZ = 20;
const INPUT_HZ = 20;
const PING_HZ = 4;
const MECHS_IN_SNAPSHOT = 6;
// 1機分 = id u8 + 位置 f32×3 + 向き f32 + HP u16 + フラグ u8 = 20 バイト
const MECH_BYTES = 20;

const MSG_PING = 1;
const MSG_PONG = 2;
const MSG_SNAPSHOT = 3;
const MSG_INPUT = 4;

const $ = (id) => document.getElementById(id);
const app = { role: null, peers: [], scanTarget: null, cameraWarm: false };

// ---------------------------------------------------------------- ログ
const logLines = [];
function log(msg) {
  const t = new Date();
  const stamp = t.toTimeString().slice(0, 8) + '.' + String(t.getMilliseconds()).padStart(3, '0');
  logLines.push(`${stamp} ${msg}`);
  if (logLines.length > 300) logLines.shift();
  const el = $('log');
  el.textContent = logLines.slice(-60).join('\n');
  el.scrollTop = el.scrollHeight;
}

function deviceSummary() {
  return `UA: ${navigator.userAgent}\nsecureContext: ${window.isSecureContext}`;
}

// ---------------------------------------------------------------- 画面切り替え
function show(screenId) {
  document.querySelectorAll('.screen').forEach((el) => { el.hidden = el.id !== screenId; });
}

// ---------------------------------------------------------------- QR 表示
function drawQr(canvas, text) {
  const qr = qrcode(0, 'L');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const size = Math.min(window.innerWidth - 32, 420);
  const cell = Math.max(2, Math.floor(size / (n + quiet * 2)));
  const px = cell * (n + quiet * 2);
  canvas.width = px;
  canvas.height = px;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, px, px);
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) g.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
    }
  }
  return n;
}

// digits: カメラが使えないとき用の数字のコード（作れなかったときは null）
function showCode(prefix, text, caption, digits) {
  const modules = drawQr($(prefix + 'Qr'), text);
  $(prefix + 'Text').value = text;
  $(prefix + 'Caption').textContent = `${caption}（${text.length}文字 / QR ${modules}×${modules}）`;
  $(prefix + 'Digits').textContent = digits ? bmFormatDigits(digits) : '（この接続では数字のコードを作れません。QR かコピーで渡してください）';
  $(prefix + 'DigitsLabel').textContent = digits ? `カメラが使えないときは、相手にこの数字（${digits.length}桁）を入力してもらう` : '';
  $(prefix + 'Digits').dataset.digits = digits || '';
}

// 入力欄の数字の桁数を見せる（打ち込み中の目安）
function updatePasteCount() {
  const t = $('pasteText').value;
  const n = t.replace(/\D/g, '').length;
  $('pasteCount').textContent = t.includes('|') ? '' : n ? `${n} 桁` : '';
}

// ---------------------------------------------------------------- QR 読み取り
let scanStream = null;
let scanRaf = 0;

// カメラの許可を先に取っておく。許可があると、ブラウザが接続候補に実際のローカルIPを出すことがあり、
// mDNS 名（xxx.local）より端末同士がつながりやすくなる。
async function warmCamera() {
  if (app.cameraWarm || !navigator.mediaDevices || !window.isSecureContext) return;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    s.getTracks().forEach((t) => t.stop());
    app.cameraWarm = true;
    log('カメラ許可: OK');
  } catch (e) {
    log('カメラ許可: 取得できず (' + e.name + ')');
  }
}

// デスクトップPC（Windows・Mac・Linux）か。iPad は Mac と名乗るので、タッチ対応で除く
function isDesktopPc() {
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return false;
  return true;
}
// カメラ（映像入力）が1台以上つながっているか（許可の前でも台数は分かる）
async function listCameras() {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  } catch (_) { return []; }
}
// 招待QRの画面: デスクトップPCでカメラがあるときだけ「カメラで読み取る（デスクトップPC）」を出す
async function updatePcScanButton() {
  const show = window.isSecureContext && isDesktopPc() && (await listCameras()).length > 0;
  $('btnScanAnswerPc').hidden = !show;
}

// デスクトップPC用: 正面のウェブカメラ（向きの指定なし・高めの解像度）。プレビューは鏡に映したように左右反転して見せる
function scannerConstraints(pc) {
  if (!pc) return { video: { facingMode: 'environment' }, audio: false };
  const id = $('camSelect').value;
  return { video: Object.assign({ width: { ideal: 1280 }, height: { ideal: 720 } }, id ? { deviceId: { exact: id } } : {}), audio: false };
}
async function startScanStream(pc) {
  cancelAnimationFrame(scanRaf);
  if (scanStream) scanStream.getTracks().forEach((t) => t.stop());
  scanStream = await navigator.mediaDevices.getUserMedia(scannerConstraints(pc));
  const video = $('scanVideo');
  video.classList.toggle('mirror', pc);
  video.srcObject = scanStream;
  await video.play();
  app.cameraWarm = true;
  if (pc) {
    // 許可のあとならカメラの名前が分かる。2台以上なら選べるようにする
    const cams = await listCameras();
    const sel = $('camSelect');
    const cur = scanStream.getVideoTracks()[0] && scanStream.getVideoTracks()[0].getSettings().deviceId;
    sel.innerHTML = '';
    cams.forEach((c, i) => { const o = document.createElement('option'); o.value = c.deviceId; o.textContent = c.label || `カメラ ${i + 1}`; sel.appendChild(o); });
    if (cur) sel.value = cur;
    sel.hidden = cams.length < 2;
  }
  scanLoop();
}

// opts.pc: デスクトップPCのウェブカメラで読む
async function openScanner(title, onText, opts = {}) {
  app.scanTarget = onText;
  app.scanPc = !!opts.pc;
  $('scanTitle').textContent = title;
  $('scanError').textContent = '';
  $('pasteText').value = '';
  $('scanPcHint').hidden = !opts.pc;
  $('camSelect').hidden = true;
  updatePasteCount();
  show('scanScreen');
  if (!window.isSecureContext || !navigator.mediaDevices) {
    $('scanError').textContent = 'この接続（http）ではカメラを使えません。「写真で読む」か、下に相手の画面の数字を入力してください。';
    return;
  }
  try {
    await startScanStream(!!opts.pc);
  } catch (e) {
    $('scanError').textContent = 'カメラを起動できません（' + e.name + '）。「写真で読む」か、下に相手の画面の数字を入力してください。';
  }
}

function closeScanner() {
  cancelAnimationFrame(scanRaf);
  if (scanStream) scanStream.getTracks().forEach((t) => t.stop());
  scanStream = null;
  $('scanVideo').srcObject = null;
}

function decodeFrom(source, w, h) {
  const canvas = $('scanCanvas');
  const scale = Math.min(1, 720 / Math.max(w, h));
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, 0, 0, canvas.width, canvas.height);
  const img = g.getImageData(0, 0, canvas.width, canvas.height);
  const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
  return hit ? hit.data : null;
}

function scanLoop() {
  const video = $('scanVideo');
  if (video.readyState >= 2 && video.videoWidth) {
    const text = decodeFrom(video, video.videoWidth, video.videoHeight);
    if (text && text.startsWith(BM_SIGNAL_VERSION + '|')) {
      deliverScan(text);
      return;
    }
  }
  scanRaf = requestAnimationFrame(scanLoop);
}

function deliverScan(text) {
  closeScanner();
  const cb = app.scanTarget;
  app.scanTarget = null;
  if (navigator.vibrate) navigator.vibrate(30);
  if (cb) cb(text.trim());
}

function scanFromPhoto(file) {
  const img = new Image();
  img.onload = () => {
    const text = decodeFrom(img, img.naturalWidth, img.naturalHeight);
    URL.revokeObjectURL(img.src);
    if (text) deliverScan(text);
    else $('scanError').textContent = '写真からQRを読み取れませんでした。QR全体が大きく写るように撮り直してください。';
  };
  img.src = URL.createObjectURL(file);
}

// ---------------------------------------------------------------- 計測
function newStats() {
  return { rtts: [], pending: new Map(), pingSent: 0, pingLost: 0, pongRecv: 0, snapRecv: 0, inputRecv: 0, bytesIn: 0, lastSnapSeq: -1, snapLost: 0, lastInputSeq: -1, inputLost: 0, connectedAt: 0 };
}

function percentile(arr, p) {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

function statsLine(st) {
  const rtts = st.rtts.slice(-120);
  const avg = rtts.length ? rtts.reduce((a, b) => a + b, 0) / rtts.length : NaN;
  const jitter = rtts.length > 1 ? rtts.slice(1).reduce((a, v, i) => a + Math.abs(v - rtts[i]), 0) / (rtts.length - 1) : NaN;
  // 1秒以内に返ってこなかった ping を欠落とみなす（まだ届く途中のものは数えない）
  const now = performance.now();
  st.pending.forEach((sentAt, seq) => { if (now - sentAt > 1000) { st.pending.delete(seq); st.pingLost++; } });
  const judged = st.pongRecv + st.pingLost;
  const pingLoss = judged ? (st.pingLost / judged) * 100 : 0;
  const secs = Math.max(1, (performance.now() - st.connectedAt) / 1000);
  const f = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');
  return `往復 平均${f(avg)}ms / 95%${f(percentile(rtts, 0.95))}ms / 揺れ${f(jitter)}ms ・ ping欠落${pingLoss.toFixed(1)}% ・ 受信${(st.bytesIn / secs / 1024).toFixed(1)}KB/s`
    + (st.snapRecv ? ` ・ スナップ欠落${st.snapLost}` : '')
    + (st.inputRecv ? ` ・ 入力欠落${st.inputLost}` : '');
}

// ---------------------------------------------------------------- データの送受信
function wirePeer(entry) {
  const { pc, ctrl, state } = entry.peer;
  entry.stats = newStats();

  pc.addEventListener('connectionstatechange', () => {
    log(`枠${entry.slot}: 接続状態 ${pc.connectionState}`);
    renderPeers();
    if (pc.connectionState === 'connected') onConnected(entry);
    if (pc.connectionState === 'failed') log(`枠${entry.slot}: 接続失敗。同じWi-Fi/テザリングか、公衆Wi-Fiの端末間通信の遮断がないか確認`);
  });
  pc.addEventListener('iceconnectionstatechange', () => log(`枠${entry.slot}: ICE ${pc.iceConnectionState}`));

  ctrl.addEventListener('open', () => {
    ctrl.send(JSON.stringify({ t: 'hello', role: app.role, ua: navigator.userAgent.slice(0, 80) }));
  });
  ctrl.addEventListener('message', (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.t === 'hello') { entry.remoteUa = m.ua; log(`枠${entry.slot}: 相手 ${m.role} / ${m.ua}`); renderPeers(); }
    } catch (_) { /* 計測用なので無視 */ }
  });
  state.addEventListener('message', (ev) => onStateMessage(entry, ev.data));
}

function onStateMessage(entry, buf) {
  const st = entry.stats;
  st.bytesIn += buf.byteLength;
  const v = new DataView(buf);
  const type = v.getUint8(0);
  if (type === MSG_PING) {
    const reply = buf.slice(0);
    new DataView(reply).setUint8(0, MSG_PONG);
    if (entry.peer.state.readyState === 'open') entry.peer.state.send(reply);
  } else if (type === MSG_PONG) {
    const sentAt = st.pending.get(v.getUint32(1));
    if (sentAt === undefined) return; // 1秒を過ぎて欠落扱いにした後に届いたもの
    st.pending.delete(v.getUint32(1));
    st.pongRecv++;
    st.rtts.push(performance.now() - sentAt);
    if (st.rtts.length > 600) st.rtts.splice(0, 300);
  } else if (type === MSG_SNAPSHOT || type === MSG_INPUT) {
    const seq = v.getUint32(1);
    if (type === MSG_SNAPSHOT) {
      st.snapRecv++;
      if (st.lastSnapSeq >= 0 && seq > st.lastSnapSeq + 1) st.snapLost += seq - st.lastSnapSeq - 1;
      if (seq > st.lastSnapSeq) st.lastSnapSeq = seq;
    } else {
      st.inputRecv++;
      if (st.lastInputSeq >= 0 && seq > st.lastInputSeq + 1) st.inputLost += seq - st.lastInputSeq - 1;
      if (seq > st.lastInputSeq) st.lastInputSeq = seq;
    }
  }
}

// つながった経路（自分 ⇄ 相手）。Safari は統計にアドレスを出さないので、候補の種類（host・prflx など）とポートで見せる。
// つながった直後は統計がそろっていないことがあるので、少し待って何度か読み直す
async function readRoute(pc) {
  const fmt = (c) => {
    if (!c) return '?';
    const addr = c.address || c.ip;
    const kind = c.candidateType || '';
    const fam = addr ? (addr.includes(':') ? 'IPv6' : addr.endsWith('.local') ? 'mDNS' : 'IPv4') : '';
    return addr ? `${addr}:${c.port}（${kind} ${fam}）` : `${kind || '?'}（アドレス非公開）:${c.port || '?'}`;
  };
  for (let tries = 0; tries < 5; tries++) {
    try {
      const report = await pc.getStats();
      let pairId = null, pair = null;
      report.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pairId = r.selectedCandidatePairId; });
      report.forEach((r) => {
        if (r.type !== 'candidate-pair') return;
        if (r.id === pairId || (!pairId && (r.selected || (r.nominated && r.state === 'succeeded')))) pair = r;
      });
      if (pair) return `${fmt(report.get(pair.localCandidateId))} ⇄ ${fmt(report.get(pair.remoteCandidateId))}`;
    } catch (_) { return ''; }   // getStats 非対応でも続行
    await new Promise((r) => setTimeout(r, 300));
  }
  return '（経路の情報なし）';
}

async function onConnected(entry) {
  entry.stats = newStats();
  entry.stats.connectedAt = performance.now();
  entry.route = await readRoute(entry.peer.pc);
  log(`枠${entry.slot}: 接続完了 ${entry.route || ''}`);
  if (app.role === 'client') show('clientConnectedScreen');
  renderPeers();
}

let pingSeq = 0;
let snapSeq = 0;
let inputSeq = 0;

function sendLoopTick(kind) {
  app.peers.forEach((entry) => {
    const ch = entry.peer.state;
    if (ch.readyState !== 'open' || ch.bufferedAmount > 64 * 1024) return;
    if (kind === 'ping') {
      const b = new ArrayBuffer(13);
      const v = new DataView(b);
      v.setUint8(0, MSG_PING);
      v.setUint32(1, pingSeq);
      v.setFloat64(5, performance.now());
      ch.send(b);
      entry.stats.pingSent++;
      entry.stats.pending.set(pingSeq, performance.now());
    } else if (kind === 'snap' && app.role === 'host') {
      const b = new ArrayBuffer(5 + MECHS_IN_SNAPSHOT * MECH_BYTES);
      const v = new DataView(b);
      v.setUint8(0, MSG_SNAPSHOT);
      v.setUint32(1, snapSeq);
      for (let i = 0; i < MECHS_IN_SNAPSHOT; i++) {
        const o = 5 + i * MECH_BYTES;
        const t = performance.now() / 1000 + i;
        v.setUint8(o, i);
        v.setFloat32(o + 1, Math.cos(t) * 40);
        v.setFloat32(o + 5, 2);
        v.setFloat32(o + 9, Math.sin(t) * 40);
        v.setFloat32(o + 13, t % 6.283);
        v.setUint16(o + 17, 1000);
        v.setUint8(o + 19, 0);
      }
      ch.send(b);
    } else if (kind === 'input' && app.role === 'client') {
      const b = new ArrayBuffer(5 + 24);
      const v = new DataView(b);
      v.setUint8(0, MSG_INPUT);
      v.setUint32(1, inputSeq);
      ch.send(b);
    }
  });
  if (kind === 'ping') pingSeq++;
  if (kind === 'snap') snapSeq++;
  if (kind === 'input') inputSeq++;
}

setInterval(() => sendLoopTick('ping'), 1000 / PING_HZ);
setInterval(() => sendLoopTick('snap'), 1000 / SNAPSHOT_HZ);
setInterval(() => sendLoopTick('input'), 1000 / INPUT_HZ);
setInterval(renderStats, 500);

// ---------------------------------------------------------------- ホスト
function hostConnectedCount() {
  return app.peers.filter((p) => p.peer.pc.connectionState === 'connected').length;
}

function renderPeers() {
  const list = $('peerList');
  if (!list) return;
  list.innerHTML = '';
  app.peers.forEach((entry) => {
    const li = document.createElement('li');
    li.dataset.slot = entry.slot;
    li.innerHTML = `<b>枠${entry.slot}</b> <span class="state">${entry.peer.pc.connectionState}</span>`
      + `<div class="route">${entry.route || ''}</div><div class="ua">${entry.remoteUa || ''}</div><div class="stats"></div>`;
    list.appendChild(li);
  });
  $('hostCount').textContent = `接続中 ${hostConnectedCount()} / ${MAX_SLOTS}`;
  $('btnAddGuest').disabled = app.peers.length >= MAX_SLOTS;
}

function renderStats() {
  app.peers.forEach((entry) => {
    if (entry.peer.pc.connectionState !== 'connected') return;
    const line = statsLine(entry.stats);
    if (app.role === 'host') {
      const el = document.querySelector(`#peerList li[data-slot="${entry.slot}"] .stats`);
      if (el) el.textContent = line;
    } else {
      $('clientStats').textContent = line;
      $('clientRoute').textContent = entry.route || '';
    }
  });
}

async function startHost() {
  app.role = 'host';
  show('hostScreen');
  log('ホストとして開始\n' + deviceSummary());
  await warmCamera();
  renderPeers();
}

async function addGuest() {
  const usedSlots = new Set(app.peers.map((p) => p.slot));
  let slot = 1;
  while (usedSlots.has(slot)) slot++;
  const entry = { slot, peer: bmCreatePeer() };
  wirePeer(entry);
  app.peers.push(entry);
  renderPeers();
  try {
    const t0 = performance.now();
    const text = await bmCreateOffer(entry.peer, slot);
    log(`枠${slot}: 招待コード作成 ${(performance.now() - t0).toFixed(0)}ms / 候補 ${bmUnpackSignal(text).candidates.map((c) => c.addr).join(', ')}`);
    entry.offerText = text;
    const digits = bmPackDigits('offer', slot, entry.peer.pc.localDescription.sdp);
    log(`枠${slot}: 数字のコード ${digits ? digits.length + '桁' : '作れず'}`);
    showCode('offer', text, `枠${slot} の招待`, digits);
    show('offerScreen');
    updatePcScanButton();
  } catch (e) {
    log(`枠${slot}: 招待コード作成に失敗 ${e.message}`);
    alert(e.message);
  }
}

function scanAnswer(opts = {}) {
  openScanner(opts.pc ? 'PCのカメラで返事QRを読む' : 'クライアント画面の返事QRを読む', async (text) => {
    try {
      const slot = await bmApplyAnswer(findPendingPeer(text), text);
      log(`枠${slot}: 返事コードを適用。接続待ち…`);
      show('hostScreen');
      renderPeers();
    } catch (e) {
      log('返事コードの適用に失敗: ' + e.message);
      alert(e.message);
      show('offerScreen');
    }
  }, opts);
}

function findPendingPeer(answerText) {
  const sig = bmUnpackSignal(answerText);
  const entry = app.peers.find((p) => p.slot === sig.slot);
  if (!entry) throw new Error(`枠${sig.slot} がありません`);
  if (entry.peer.pc.signalingState !== 'have-local-offer') throw new Error(`枠${sig.slot} はもう返事を受け取っています`);
  return entry.peer;
}

// ---------------------------------------------------------------- クライアント
async function startClient() {
  app.role = 'client';
  log('クライアントとして開始\n' + deviceSummary());
  await warmCamera();
  openScanner('ホスト画面の招待QRを読む', acceptInvite, { pc: isDesktopPc() });
}

async function acceptInvite(text) {
  app.peers.forEach((p) => p.peer.pc.close());
  app.peers = [];
  const entry = { slot: 0, peer: bmCreatePeer() };
  wirePeer(entry);
  app.peers.push(entry);
  try {
    const t0 = performance.now();
    const { slot, answerText } = await bmAcceptOffer(entry.peer, text);
    entry.slot = slot;
    log(`枠${slot}: 返事コード作成 ${(performance.now() - t0).toFixed(0)}ms / 候補 ${bmUnpackSignal(answerText).candidates.map((c) => c.addr).join(', ')}`);
    const digits = bmPackDigits('answer', slot, entry.peer.pc.localDescription.sdp);
    log(`枠${slot}: 数字のコード ${digits ? digits.length + '桁' : '作れず'}`);
    showCode('answer', answerText, `枠${slot} の返事`, digits);
    show('answerScreen');
  } catch (e) {
    log('招待コードの処理に失敗: ' + e.message);
    alert(e.message);
    show('menuScreen');
  }
}

// ---------------------------------------------------------------- 配線
function copyText(id) {
  const el = $(id);
  el.select();
  if (navigator.clipboard) navigator.clipboard.writeText(el.value).catch(() => document.execCommand('copy'));
  else document.execCommand('copy');
}

window.addEventListener('DOMContentLoaded', () => {
  $('btnHost').onclick = startHost;
  $('btnClient').onclick = startClient;
  $('btnAddGuest').onclick = addGuest;
  $('btnScanAnswer').onclick = () => scanAnswer();
  $('btnScanAnswerPc').onclick = () => scanAnswer({ pc: true });
  $('camSelect').onchange = () => { startScanStream(true).catch((e) => { $('scanError').textContent = 'カメラを切り替えられません（' + e.name + '）'; }); };
  $('btnOfferBack').onclick = () => show('hostScreen');
  $('btnScanCancel').onclick = () => { closeScanner(); show(app.role === 'host' ? 'offerScreen' : 'menuScreen'); };
  $('btnPhoto').onclick = () => $('photoInput').click();
  $('photoInput').onchange = (e) => { if (e.target.files[0]) scanFromPhoto(e.target.files[0]); e.target.value = ''; };
  $('pasteText').addEventListener('input', updatePasteCount);
  $('btnPaste').onclick = () => {
    const t = $('pasteText').value.trim();
    if (!t) return;
    // 数字のコードは、ここで打ち間違い（検査数字）と桁数を確かめてから渡す
    if (!t.includes('|')) {
      try { bmUnpackDigits(t); } catch (e) { $('scanError').textContent = e.message; return; }
    }
    deliverScan(t);
  };
  $('btnCopyOffer').onclick = () => copyText('offerText');
  $('btnCopyAnswer').onclick = () => copyText('answerText');
  $('btnCopyLog').onclick = () => {
    const summary = app.peers.map((p) => `枠${p.slot} ${p.peer.pc.connectionState} ${p.route || ''}\n  ${statsLine(p.stats)}`).join('\n');
    const text = deviceSummary() + '\n' + summary + '\n---\n' + logLines.join('\n');
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => alert('ログをコピーしました'), () => alert(text));
    else alert(text);
  };
  if (!window.isSecureContext) $('secureWarn').hidden = false;
  log('検証ページ起動');
});
