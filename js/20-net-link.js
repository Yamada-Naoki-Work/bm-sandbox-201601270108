// ============================================================================
// 20-net-link.js
// 対人VS（ローカル通信）の接続部分: メインメニューの「対人VS」ウィンドウ、QR往復による WebRTC 接続、データの送受信
//   ・サーバーは使わない。ホストの招待QRをクライアントが読み、クライアントの返事QRをホストが読むと直接つながる
//   ・接続情報の形式は tools/net-spike/sdp-pack.js と同じ（BM1|…）。受け渡しは QR だけ（カメラか「写真で読む」）
//   ・データチャネル2本: ctrl（確実・順序あり。ロビー・操作コマンド・撃破など）/ state（欠落OK・順序なし。照準・スナップショット）
//   ・試合中の同期（何をいつ送るか）はゲーム本体の js/game/15b-net-match.js。ここは「つなぐ・送る・受け取る」だけ
// 00523: 最大 7 台（ホスト＋参加 6）。ホストは参加者ごとに接続を持ち、参加者どうしはホストが中継する
// 主な定義: BMNet（role / isConnected / sendCtrl / sendState / on）、openNetLobby、netPackSignal、netUnpackSignal
// ============================================================================
'use strict';

const NET_SIGNAL_VERSION = 'BM1';
const NET_SETUP_CODE = { actpass: 'x', active: 'a', passive: 'p' };
const NET_SETUP_NAME = { x: 'actpass', a: 'active', p: 'passive' };
const NET_LOST_GRACE_MS = 3000;   // 'disconnected' がこの時間続いたら切断とみなす（一瞬の途切れは待つ）

// ---------------------------------------------------------------- 接続情報（SDP）⇄ 短い文字列
function netHexToB64u(hex) {
  let bin = '';
  hex.split(':').forEach((h) => { bin += String.fromCharCode(parseInt(h, 16)); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function netB64uToHex(b64u) {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const out = [];
  for (let i = 0; i < bin.length; i++) out.push(bin.charCodeAt(i).toString(16).padStart(2, '0').toUpperCase());
  return out.join(':');
}
// 他の端末から届かないアドレス（192.0.0.x は iPhone のモバイル通信の内部用）は QR に入れない
function netIsUnreachableAddr(addr) { return /^(192\.0\.0\.|169\.254\.|127\.)/.test(addr) || /^(::1|fe80:)/i.test(addr); }

function netParseLocalSdp(sdp) {
  const get = (re) => { const m = sdp.match(re); return m ? m[1].trim() : ''; };
  const ufrag = get(/a=ice-ufrag:(\S+)/);
  const pwd = get(/a=ice-pwd:(\S+)/);
  const fpm = sdp.match(/a=fingerprint:sha-256 ([0-9A-Fa-f:]+)/);
  const setup = get(/a=setup:(\S+)/);
  if (!ufrag || !pwd || !fpm || !setup) throw new Error('SDP に必要な項目がありません');
  const cands = [];
  const seen = new Set();
  sdp.split(/\r?\n/).forEach((line) => {
    const m = line.match(/^a=candidate:\S+ (\d) (\S+) \d+ (\S+) (\d+) typ (\S+)/i);
    if (!m) return;
    const [, component, proto, addr, port, typ] = m;
    if (component !== '1' || proto.toLowerCase() !== 'udp' || typ !== 'host') return;
    const key = addr + ' ' + port;
    if (seen.has(key)) return;
    seen.add(key);
    cands.push({ addr, port: Number(port) });
  });
  if (cands.length === 0) throw new Error(tx('net.err_no_candidate'));
  const usable = cands.filter((c) => !netIsUnreachableAddr(c.addr));
  return { ufrag, pwd, fpHex: fpm[1].toUpperCase(), setupCode: NET_SETUP_CODE[setup] || 'x', cands: usable.length ? usable : cands };
}

function netPackSignal(kind, slot, sdp) {
  const f = netParseLocalSdp(sdp);
  return [NET_SIGNAL_VERSION, kind === 'offer' ? 'o' : 'a', String(slot), f.ufrag, f.pwd, f.setupCode, netHexToB64u(f.fpHex),
    f.cands.map((c) => c.addr + ' ' + c.port).join(',')].join('|');
}

function netUnpackSignal(text) {
  const parts = String(text).trim().split('|');
  if (parts.length !== 8 || parts[0] !== NET_SIGNAL_VERSION) throw new Error(tx('net.err_not_code'));
  const [, k, slotStr, ufrag, pwd, setupCode, fp, candStr] = parts;
  const kind = k === 'o' ? 'offer' : k === 'a' ? 'answer' : null;
  if (!kind) throw new Error(tx('net.err_not_code'));
  const candidates = candStr.split(',').filter(Boolean).map((c) => { const [addr, port] = c.split(' '); return { addr, port: Number(port) }; });
  const lines = ['v=0', `o=- ${Date.now()} 2 IN IP4 127.0.0.1`, 's=-', 't=0 0', 'a=group:BUNDLE 0', 'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0'];
  candidates.forEach((c, i) => lines.push(`a=candidate:${i + 1} 1 udp ${2122260223 - i * 256} ${c.addr} ${c.port} typ host generation 0`));
  lines.push(`a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`, 'a=ice-options:trickle', `a=fingerprint:sha-256 ${netB64uToHex(fp)}`,
    `a=setup:${NET_SETUP_NAME[setupCode] || 'actpass'}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144');
  return { kind, slot: Number(slotStr), sdp: lines.join('\r\n') + '\r\n' };
}

function netWaitIceGathering(pc, timeoutMs = 3000) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { pc.removeEventListener('icegatheringstatechange', check); clearTimeout(timer); resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

// ---------------------------------------------------------------- 接続と送受信（00523 から最大 7 台: ホスト＋参加 6）
// ホストは参加者ごとに 1 本ずつ接続を持つ（星形）。参加者どうしは直接つながず、ホストが中継する（15m-net-party.js）。
// 席（slot）: ホスト＝0、参加者＝1〜6（招待の QR に入る番号）。参加側は、自分の席を招待の QR から知る（BMNet.mySlot）
// 以前の 1 対 1 の書き方（BMNet.pc / ctrl / peerProfile / sendCtrl）は、そのまま「最初の相手」に対して使える
const NET_MAX_GUESTS = 6;
function netPeerOpen(p) { return Boolean(p && p.ctrl && p.ctrl.readyState === 'open'); }
const BMNet = {
  role: null,          // 'host' / 'client' / null
  mySlot: 0,           // この端末の席（ホストは 0）
  peers: [],           // つながった（つなぎかけの）相手。ホストは参加者、参加側はホストの 1 本だけ
  pending: null,       // ホスト: 招待の QR を出して、返事を待っている接続
  roster: [],          // 参加側: ホストから届いた全員の顔ぶれ（[{ slot, pilot, mech, emblem, ... }]）
  loneProfile: null,   // 接続が無いときに書かれた相手の情報（テスト・旧来の書き方の受け皿）
  handlers: {},        // 'ctrl'（文字列 JSON を解いた値）/ 'ctrlBin'（ArrayBuffer）/ 'state'（ArrayBuffer）/ 'open' / 'lost'。2 つめの引数は相手の席
  // 旧来の書き方: 最初の相手
  get primary() { return this.peers[0] || null; },
  get pc() { const p = this.primary; return p ? p.pc : null; },
  get ctrl() { const p = this.primary; return p ? p.ctrl : null; },
  get state() { const p = this.primary; return p ? p.state : null; },
  get peerProfile() { const p = this.primary; return p ? p.profile : this.loneProfile; },
  set peerProfile(v) { const p = this.primary; if (p) p.profile = v; else this.loneProfile = v; },
  on(name, fn) { (this.handlers[name] = this.handlers[name] || []).push(fn); },
  emit(name, arg, slot) {
    for (const fn of this.handlers[name] || []) {
      try { fn(arg, slot); } catch (e) { if (window.__BM_PUSH_ERROR_LOG__) window.__BM_PUSH_ERROR_LOG__('net ' + name + ': ' + (e && e.stack || e)); }
    }
  },
  openPeers() { return this.peers.filter(netPeerOpen); },
  peerAt(slot) { return this.peers.find((p) => p.slot === slot) || null; },
  guestCount() { return this.openPeers().length; },
  isConnected() { return this.peers.some(netPeerOpen); },
  // 全員へ（参加側はホストへ）。except の席には送らない（中継で、送ってきた本人へ返さないため）
  sendCtrl(data, except = -1) { const s = typeof data === 'string' || data instanceof ArrayBuffer ? data : JSON.stringify(data); for (const p of this.openPeers()) if (p.slot !== except) p.ctrl.send(s); },
  sendCtrlTo(slot, data) { const p = this.peerAt(slot); if (netPeerOpen(p)) p.ctrl.send(typeof data === 'string' || data instanceof ArrayBuffer ? data : JSON.stringify(data)); },
  // 欠落してよいデータ。送信待ちが溜まっていたら捨てる（古い位置を送っても意味がない）
  sendState(buf, except = -1) { for (const p of this.peers) if (p.slot !== except) this.sendStateVia(p, buf); },
  sendStateTo(slot, buf) { this.sendStateVia(this.peerAt(slot), buf); },
  sendStateVia(p, buf) { if (p && p.state && p.state.readyState === 'open' && p.state.bufferedAmount < 32 * 1024) p.state.send(buf); },

  // 1 本の接続を作る。negotiated + 固定 id なので、どちらの端末から作っても同じチャネルにつながる
  makePeer(slot) {
    const pc = new RTCPeerConnection({ iceServers: [] });
    const ctrl = pc.createDataChannel('ctrl', { negotiated: true, id: 0, ordered: true });
    const state = pc.createDataChannel('state', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    ctrl.binaryType = 'arraybuffer';
    state.binaryType = 'arraybuffer';
    const peer = { slot, pc, ctrl, state, profile: null, lostTimer: 0 };
    ctrl.onopen = () => {
      if (this.pending === peer) { this.pending = null; this.peers.push(peer); this.peers.sort((a, b) => a.slot - b.slot); }
      const p = typeof getPilotProfile === 'function' ? getPilotProfile() : null;
      ctrl.send(JSON.stringify({ t: 'hello', you: this.role === 'host' ? slot : undefined, pilot: p ? p.pilot : '', mech: p ? p.mech : '', emblem: p ? p.emblem : 0, color: encodeMechPaint(mechPaint.current), frame: typeof playerFrameStyle === 'string' ? playerFrameStyle : '', load: typeof testBattleOptions === 'object' ? testBattleOptions.own : null, sid: socialSelf ? socialSelf.store.meId : '' }));
      this.emit('open', null, slot);
    };
    ctrl.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        let m = null;
        try { m = JSON.parse(ev.data); } catch (_) { return; }
        if (m.t === 'hello' && isNetPeerBanned(m)) { closeBannedNetPeer(tx('ban.net_refused'), this.role === 'host' ? slot : -1); return; }   // 消した相手とはつながない
        if (m.t === 'hello') { peer.profile = m; if (this.role === 'client' && Number.isInteger(m.you) && m.you > 0) this.mySlot = m.you; netSendRoster(); netRenderReady(); }
        else if (m.t === 'roster' && this.role === 'client' && Array.isArray(m.list)) { this.roster = m.list.filter((q) => q && Number.isInteger(q.slot)); netRenderReady(); }
        this.emit('ctrl', m, slot);
      } else {
        this.emit('ctrlBin', ev.data, slot);
      }
    };
    state.onmessage = (ev) => { if (typeof ev.data !== 'string') this.emit('state', ev.data, slot); };
    pc.addEventListener('connectionstatechange', () => {
      const s = pc.connectionState;
      clearTimeout(peer.lostTimer);
      if (s === 'failed' || s === 'closed') this.lost(peer);
      else if (s === 'disconnected') peer.lostTimer = setTimeout(() => this.lost(peer), NET_LOST_GRACE_MS);
    });
    return peer;
  },
  create(role) {
    this.close();
    this.role = role;
    this.mySlot = 0;
    if (role === 'client') this.peers = [this.makePeer(0)];      // 参加側の相手はホストだけ
  },
  // 相手が抜けた。参加側（ホストが抜けた）は全部たたむ。ホストは、その参加者だけ外す
  lost(peer) {
    if (peer === this.pending) { this.dropPeer(peer); this.pending = null; return; }
    if (!this.peers.includes(peer)) return;
    if (this.role === 'client') { this.close(); this.emit('lost', null, 0); return; }
    this.dropPeer(peer);
    this.peers = this.peers.filter((p) => p !== peer);
    netSendRoster();
    this.emit('lost', null, peer.slot);
  },
  dropPeer(peer) { clearTimeout(peer.lostTimer); try { peer.pc.close(); } catch (_) {} },
  // ホスト: その参加者だけ切る（バンなど）
  closePeer(slot) { const p = this.peerAt(slot); if (!p) return; this.dropPeer(p); this.peers = this.peers.filter((q) => q !== p); netSendRoster(); netRenderReady(); },
  close() {
    for (const p of this.peers) this.dropPeer(p);
    if (this.pending) this.dropPeer(this.pending);
    this.peers = []; this.pending = null; this.role = null; this.mySlot = 0; this.roster = []; this.loneProfile = null;
  },
  // ホスト: 空いている席の招待コード（QR の中身）を作る。前の招待に返事がまだなら、それは捨てる
  async createInvite() {
    if (this.role !== 'host') this.create('host');
    if (this.pending) { this.dropPeer(this.pending); this.pending = null; }
    const used = new Set(this.peers.map((p) => p.slot));
    let slot = 1;
    while (used.has(slot)) slot++;
    if (slot > NET_MAX_GUESTS) throw new Error(tx('net.err_full', { n: NET_MAX_GUESTS }));
    const peer = this.pending = this.makePeer(slot);
    await peer.pc.setLocalDescription(await peer.pc.createOffer());
    await netWaitIceGathering(peer.pc);
    return netPackSignal('offer', slot, peer.pc.localDescription.sdp);
  },
  // クライアント: 招待コードを読んで返事コードを作る
  async acceptInvite(text) {
    const sig = netUnpackSignal(text);
    if (sig.kind !== 'offer') throw new Error(tx('net.err_need_invite'));
    this.create('client');
    this.mySlot = sig.slot > 0 ? sig.slot : 1;
    const pc = this.pc;
    await pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await netWaitIceGathering(pc);
    return netPackSignal('answer', sig.slot, pc.localDescription.sdp);
  },
  // ホスト: 返事コードを読んで接続を完了させる
  async applyAnswer(text) {
    const sig = netUnpackSignal(text);
    if (sig.kind !== 'answer') throw new Error(tx('net.err_need_answer'));
    const peer = this.pending;
    if (!peer || peer.pc.signalingState !== 'have-local-offer') throw new Error(tx('net.err_need_invite'));
    if (sig.slot !== peer.slot) throw new Error(tx('net.err_old_answer'));      // 前に出した招待への返事
    await peer.pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp });
  }
};
window.BMNet = BMNet;

// 全員の顔ぶれ（ホストが作って参加者へ配る。参加側は届いたものを使う）
function netOwnRosterEntry(slot) {
  const p = typeof getPilotProfile === 'function' ? getPilotProfile() : {};
  return { slot, pilot: p.pilot || '', mech: p.mech || '', emblem: p.emblem || 0, color: encodeMechPaint(mechPaint.current), frame: typeof playerFrameStyle === 'string' ? playerFrameStyle : '', load: typeof testBattleOptions === 'object' ? testBattleOptions.own : null, sid: socialSelf ? socialSelf.store.meId : '' };
}
function netGetRoster() {
  if (BMNet.role === 'client') return BMNet.roster.length ? BMNet.roster : (BMNet.peerProfile ? [{ ...BMNet.peerProfile, slot: 0 }, netOwnRosterEntry(BMNet.mySlot)] : []);
  const list = [netOwnRosterEntry(0)];
  for (const p of BMNet.openPeers()) if (p.profile) list.push({ ...p.profile, slot: p.slot, t: undefined, you: undefined });
  return list;
}
function netSendRoster() {
  if (BMNet.role !== 'host') return;
  const list = netGetRoster();
  BMNet.sendCtrl({ t: 'roster', list });
}

// ---------------------------------------------------------------- 対人VS ウィンドウ（ロビー）
const netLobby = { scanStream: null, scanRaf: 0, scanTarget: null, inMatch: false, observe: false };      // observe: ホストが観戦する（00525）
function netEl(id) { return document.getElementById(id); }

function netShowPanel(name) {
  document.querySelectorAll('#netOverlay [data-net-panel]').forEach((el) => { el.hidden = el.dataset.netPanel !== name; });
  netEl('netStatus').textContent = '';
}
function netSetStatus(text) { netEl('netStatus').textContent = text || ''; }
function netShowError(e) { netEl('netStatus').textContent = (e && e.message) || String(e); }

function openNetLobby() {
  netEl('netOverlay').classList.add('open');
  netShowPanel('choose');
}
function closeNetLobby(keepConnection = false) {
  netCloseScanner();
  netEl('netOverlay').classList.remove('open');
  if (!keepConnection) BMNet.close();
}

// ---------------------------------------------------------------- ホストのつなぎ方（00223）
// スマホのホストは「インターネット共有」か「同じWi-Fi」を選ぶ。インターネット共有は、ブラウザからはオン・オフも状態の確認もできない
// （OS の機能で、ウェブのページには API が無い）ので、確認と注意喚起のあと、オンにする手順とネットワーク名・パスワードの入力欄を出す。
// ネットワーク名と、相手がカメラで読むと参加できる Wi-Fi の QR（WIFI:T:WPA;S:..;P:..;;）を出す。
// 00224: 相手はカメラで読めばパスワードを打たなくてよいので、パスワードは画面に出さない（入力欄も伏せ字）。
// ネットワーク名だけ端末に覚える（パスワードは覚えない）
const NET_HS_SSID_KEY = 'bm.hotspotSsid.v1';
function netIsPhone() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod|Android/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function netIsIos() { return /iPhone|iPad|iPod/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function netChooseHost() {
  if (netIsPhone()) netShowPanel('hostmode');
  else netStartHost();   // PC はインターネット共有を使わない
}
function netOpenHotspotSteps() {
  netShowPanel('hotspot');
  netEl('netHsSteps').textContent = netIsIos() ? tx('net.hs_steps_ios') : tx('net.hs_steps_android');
  let ssid = '';
  try { ssid = localStorage.getItem(NET_HS_SSID_KEY) || ''; } catch (e) { /* 読めなければ空欄 */ }
  netEl('netHsSsid').value = ssid;
  netEl('netHsPass').value = '';
  netSetPassPeek(false);
  netEl('netHsCard').hidden = true;
  netEl('netHsForm').hidden = false;
}
// 00296: パスワードの打ち間違いを確かめるときだけ入力欄を見せる。表示（カード）へ進むと必ず伏せ字に戻す
function netSetPassPeek(on) {
  netEl('netHsPass').type = on ? 'text' : 'password';
  netEl('netHsPeekBtn').textContent = tx(on ? 'net.hs_pass_hide' : 'net.hs_pass_peek');
}
// 「ネットワーク名とパスワードを変更」: 表示を隠して入力に戻す（パスワードは入れ直し）
function netEditHotspotInfo() {
  netEl('netHsCard').hidden = true;
  netEl('netHsForm').hidden = false;
  netEl('netHsPass').value = '';
  netSetPassPeek(false);
  netSetStatus('');
}
// Wi-Fi の QR の文字（\ ; , : " は前に \ を付ける）
function netWifiQrText(ssid, pass) {
  const esc = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');
  return `WIFI:T:WPA;S:${esc(ssid)};P:${esc(pass)};;`;
}
function netShowHotspotInfo() {
  const ssid = netEl('netHsSsid').value.trim(), pass = netEl('netHsPass').value;
  if (!ssid || !pass) { netSetStatus(tx('net.hs_need')); return; }
  try { localStorage.setItem(NET_HS_SSID_KEY, ssid); } catch (e) { /* 覚えられなくても続ける */ }
  netSetStatus('');
  netSetPassPeek(false);
  netEl('netHsSsidOut').textContent = ssid;
  // 00296: iPhone の共有は「インターネット共有」の画面を開いているあいだしか見えないので、相手が通知をタップする前に開いてもらう
  const ios = netIsIos();
  netEl('netHsJoinDesc').textContent = tx(ios ? 'net.hs_join_desc_ios' : 'net.hs_join_desc');
  netEl('netHsTrouble').textContent = tx(ios ? 'net.hs_trouble_ios' : 'net.hs_trouble_android');
  netEl('netHsQr').innerHTML = buildShareQrSvg(netWifiQrText(ssid, pass));
  netEl('netHsCard').hidden = false;
  netEl('netHsForm').hidden = true;   // 表示したら入力欄は隠す（00225）
  netEl('netHsCard').scrollIntoView({ block: 'nearest' });
}

async function netStartHost() {
  netShowPanel('offer');
  netEl('netOfferBackBtn').hidden = !BMNet.guestCount();      // 2 人目からの招待: 参加者の一覧へ戻れる
  netEl('netOfferQr').innerHTML = ''; delete netEl('netOfferQr').dataset.code;      // 前の招待の QR を残さない
  netSetStatus(tx('net.creating'));
  try {
    const text = await BMNet.createInvite();
    netEl('netOfferQr').innerHTML = buildShareQrSvg(text, NET_QR_EC_LEVEL);
    netEl('netOfferQr').dataset.code = text;
    netSetStatus('');
  } catch (e) { netShowError(e); }
}

function netStartJoin() {
  netOpenScanner(tx('net.scan_invite'), netOnInviteScanned, 'join');
}
async function netOnInviteScanned(text) {
  netShowPanel('answer');
  netSetStatus(tx('net.creating'));
  try {
    const answer = await BMNet.acceptInvite(text);
    netEl('netAnswerQr').innerHTML = buildShareQrSvg(answer, NET_QR_EC_LEVEL);
    netEl('netAnswerQr').dataset.code = answer;
    netSetStatus(tx('net.wait_host_scan'));
  } catch (e) { netShowError(e); }
}

function netScanAnswer() {
  netOpenScanner(tx('net.scan_answer'), async (text) => {
    netShowPanel('offer');
    try {
      await BMNet.applyAnswer(text);
      netSetStatus(tx('net.connecting'));
    } catch (e) { netShowError(e); }
  });
}

// つながったら「準備完了」画面（ホストは対戦開始ボタン、クライアントは待機）
function netOnOpen() {
  netShowPanel('ready');
  netRenderReady();
}
// 相手のエンブレム。隠した相手なら代わりの絵、値がおかしければ1番目の絵
function isPeerEmblemHidden(p) { return Boolean(p.hideEmblem || (socialSelf && p.sid && socialSelf.store.hiddenEmblems.includes(p.sid))); }
function netPeerEmblem(p) {
  if (p && isPeerEmblemHidden(p)) return 'hidden';
  return p && isValidEmblem(p.emblem) ? p.emblem : 0;
}
// 席の相手の情報（ホスト: その参加者の hello、参加側: ホストは hello、ほかの参加者はホストから届いた顔ぶれ）
function netProfileAt(slot) {
  if (BMNet.role === 'host') { const p = BMNet.peerAt(slot); return p ? p.profile : null; }
  if (slot === 0) return BMNet.peerProfile;
  return BMNet.roster.find((q) => q.slot === slot) || null;
}
function netPrimarySlot() { return BMNet.role === 'host' ? (BMNet.primary ? BMNet.primary.slot : -1) : 0; }
function toggleNetPeerEmblem(slot = netPrimarySlot()) {
  const p = slot === netPrimarySlot() ? BMNet.peerProfile : netProfileAt(slot);
  if (!p) return;
  const hide = !isPeerEmblemHidden(p);
  p.hideEmblem = hide;   // 相手のIDが分からないときも、この接続の間は隠す
  if (socialSelf && typeof p.sid === 'string' && SOCIAL_ID_RE.test(p.sid)) { setSocialEmblemHidden(socialSelf.store, p.sid, hide); saveSocialData(); }
  netRenderReady();
}
// 00523: 2 人目からの参加者の行（エンブレム・名前・エンブレムを隠す・消す）。最初の相手は従来の欄に出す
function netRenderPeerRows(others) {
  const box = netEl('netPeerList');
  if (!box) return;
  const host = BMNet.role === 'host';
  box.replaceChildren(...others.map((q) => {
    const row = document.createElement('div');
    row.className = 'net-peer-row';
    const em = document.createElement('span');
    em.className = 'net-peer-em';
    em.innerHTML = pilotEmblemSvg(netPeerEmblem(q));
    const name = document.createElement('b');
    name.textContent = pilotDisplayName(q.pilot || '', 'pilot');
    row.append(em, name);
    if (q.slot === 0) row.append(Object.assign(document.createElement('i'), { textContent: tx('net.host_tag') }));
    const hide = Object.assign(document.createElement('button'), { type: 'button', className: 'menu-area-btn net-peer-mini', textContent: isPeerEmblemHidden(q) ? tx('social.emblem_show') : tx('social.emblem_hide') });
    hide.dataset.netHide = String(q.slot);
    row.append(hide);
    if (host) {      // 参加側からは、ほかの参加者を切れない（つないでいるのはホスト）
      const ban = Object.assign(document.createElement('button'), { type: 'button', className: 'menu-area-btn net-peer-mini ban-btn', textContent: tx('ban.btn') });
      ban.dataset.netBan = String(q.slot);
      row.append(ban);
    }
    return row;
  }));
}
function netRenderReady() {
  const p = BMNet.peerProfile;
  const name = typeof pilotDisplayName === 'function' ? pilotDisplayName(p ? p.pilot : '', 'pilot') : (p && p.pilot) || '';
  const roster = netGetRoster(), primary = netPrimarySlot(), others = roster.filter((q) => q.slot !== BMNet.mySlot && q.slot !== primary);
  netEl('netReadyPeer').textContent = others.length ? tx('net.players', { n: roster.length, max: NET_MAX_GUESTS + 1 }) + '　' + name : tx('net.connected', { name });
  netEl('netPeerEmblem').innerHTML = p ? pilotEmblemSvg(netPeerEmblem(p)) : '';
  const hideBtn = netEl('netHideEmblemBtn');
  hideBtn.hidden = !p;
  netEl('netBanBtn').hidden = !p;
  hideBtn.textContent = p && isPeerEmblemHidden(p) ? tx('social.emblem_show') : tx('social.emblem_hide');
  netRenderPeerRows(others);
  netEl('netLoadoutText').textContent = describeOwnLoadout();
  const host = BMNet.role === 'host', guests = BMNet.guestCount();
  const more = netEl('netInviteMoreBtn');
  more.hidden = !host || guests >= NET_MAX_GUESTS || !guests;
  more.textContent = tx('net.invite_more', { n: guests + 1, max: NET_MAX_GUESTS + 1 });
  netEl('netStartBtn').hidden = !host;
  netRenderStartGate();
  // 00525: 参加が 2 人以上なら、ホストは観戦にまわれる（試合はリプレイと同じ見せ方の LIVE）
  const obs = netEl('netObserveBtn'), canObs = host && guests >= 2;
  obs.hidden = !canObs;
  const on = canObs && netLobby.observe;
  obs.textContent = tx(on ? 'net.observe_on' : 'net.observe_off');
  obs.classList.toggle('on', on);
  netEl('netObserveNote').hidden = !on;
  placeBattleAreaPicker(host);               // バトルエリアもホストが決める（16-app-ui.js）
  netEl('netLenField').hidden = !host;       // 試合の長さはホストが決める（15k-vs-match.js）
  netEl('netLogToggleBtn').hidden = !host;   // 通信ログを記録するかはホストが決める（開始の合図で参加側にも伝わる）
  netRenderLogToggle();
  netEl('netWaitHost').hidden = host;
}
// 対戦開始を押せるか（3 人以上の対戦は 15m-net-party.js。読み込まれていなければ 2 人だけ）
function netRenderStartGate() {
  const host = BMNet.role === 'host', many = BMNet.guestCount() > 1, ok = !many || typeof netPartyReady === 'function';
  netEl('netStartBtn').disabled = host && !ok;
  netEl('netPartyNote').hidden = !host || ok;
}

// 「通信ログを記録する」（ホストだけ。localStorage に覚える。中身は js/game/15d-net-log.js）
function netLogRequested() { try { return localStorage.getItem('bm.netLog.v1') === '1'; } catch (e) { return false; } }
function netRenderLogToggle() {
  const b = netEl('netLogToggleBtn');
  if (!b) return;
  const on = netLogRequested();
  b.dataset.i18n = on ? 'net.log_on' : 'net.log_off';
  b.textContent = on ? tx('net.log_on') : tx('net.log_off');
  b.classList.toggle('on', on);
}

// ---------------------------------------------------------------- QR の読み取り（カメラ・写真）
// 接続の QR（招待・返事）の誤り訂正。中身が 130〜200 文字あるので L にしてマスを減らす（M だと 49×49 前後で、画面越しに読みにくかった）
const NET_QR_EC_LEVEL = 'L';
// 読み取り: 1回目は画面全体を縮めて、2回目は中央の正方形を縮めずに読む（QR が小さく写っていてもマスの細かさを保つ）。
// 3回に1回は白黒反転も試す（ダークモードの画面や反射で反転して見える場合）
let netScanTry = 0;
function netDecodeRegion(source, sx, sy, sw, sh, maxSide, invert) {
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const cw = Math.max(1, Math.round(sw * scale)), ch = Math.max(1, Math.round(sh * scale));
  const c = netEl('netScanCanvas');
  c.width = cw; c.height = ch;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(source, sx, sy, sw, sh, 0, 0, cw, ch);
  const hit = jsQR(g.getImageData(0, 0, cw, ch).data, cw, ch, { inversionAttempts: invert ? 'attemptBoth' : 'dontInvert' });
  return hit ? hit.data : null;
}
function netDecodeImage(source, w, h, thorough) {
  if (!w || !h || typeof jsQR !== 'function') return null;
  const n = netScanTry++;
  const invert = thorough || n % 3 === 2;
  const side = Math.min(w, h);
  const crop = () => netDecodeRegion(source, (w - side * 0.7) / 2, (h - side * 0.7) / 2, side * 0.7, side * 0.7, 1200, invert);
  const full = () => netDecodeRegion(source, 0, 0, w, h, 960, invert);
  if (thorough) return full() || crop() || netDecodeRegion(source, 0, 0, w, h, 1600, true);   // 写真: 全部試す
  return n % 2 ? crop() : full();
}
// 読み取った中身の種類。接続の QR でなければ、何の QR かを案内する（Wi-Fi の QR はゲームの中からは Wi-Fi につなげない）
function netClassifyScan(text) {
  if (!text) return null;
  if (text.startsWith(NET_SIGNAL_VERSION + '|')) return 'signal';
  if (/^WIFI:/i.test(text)) return 'wifi';
  return 'other';
}
// WIFI:T:WPA;S:名前;P:パスワード;; を読む（\ の後ろの1文字はそのまま）
function netParseWifiQr(text) {
  const out = {};
  const body = String(text).replace(/^WIFI:/i, '');
  let key = '', val = '', inVal = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && i + 1 < body.length) { (inVal ? (val += body[++i]) : (key += body[++i])); continue; }
    if (!inVal && ch === ':') { inVal = true; continue; }
    if (ch === ';') { if (key) out[key.toUpperCase()] = val; key = ''; val = ''; inVal = false; continue; }
    if (inVal) val += ch; else key += ch;
  }
  return { ssid: out.S || '', pass: out.P || '', type: out.T || '' };
}

// 参加側がゲームの読み取りでホストの Wi-Fi の QR を読んだとき（00228）。
// ブラウザのゲームからは Wi-Fi につなげないので、つなぎ方（標準のカメラ／パスワードをコピーして設定から）を出し、
// つないだら同じ読み取り（招待の QR）に戻れるようにする。パスワードは画面に出さない（00224 の方針）
function netShowWifiJoin(text) {
  const wifi = netParseWifiQr(text);
  netLobby.wifiPass = wifi.pass;
  netLobby.resumeScan = { title: netEl('netScanTitle').textContent, cb: netLobby.scanTarget };
  netCloseScanner();
  netLobby.scanTarget = null;
  if (navigator.vibrate) navigator.vibrate(30);
  netShowPanel('wifijoin');
  netEl('netWifiSsid').textContent = wifi.ssid || '?';
  const ssidParam = { ssid: wifi.ssid || '?' };
  netEl('netWifiSteps').textContent = /Android/i.test(navigator.userAgent) ? tx('net.wifi_steps_android', ssidParam) : tx('net.wifi_steps_ios', ssidParam);
  netEl('netWifiCopyBtn').hidden = !wifi.pass;
}
async function netCopyWifiPass() {
  const pass = netLobby.wifiPass || '';
  let ok = false;
  try { await navigator.clipboard.writeText(pass); ok = true; } catch (e) {
    // 古いブラウザ: 見えない入力欄からコピー
    const ta = document.createElement('textarea');
    ta.value = pass; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove();
  }
  netSetStatus(ok ? tx('net.wifi_copied') : tx('net.wifi_copy_fail'));
}
function netResumeInviteScan() {
  const r = netLobby.resumeScan;
  netLobby.resumeScan = null;
  if (r && r.cb) netOpenScanner(r.title, r.cb);
  else netStartJoin();
}

function netHandleScanText(text) {
  const kind = netClassifyScan(text);
  if (kind === 'signal') { netDeliverScan(text); return true; }
  // 参加の読み取り中に Wi-Fi の QR: つなぎ方の画面へ（ホストの返事の読み取りなど、それ以外では案内だけ）
  if (kind === 'wifi' && netLobby.scanTarget && netLobby.scanPurpose === 'join') { netShowWifiJoin(text); return true; }
  if (kind && netLobby.lastScanNote !== text) {
    netLobby.lastScanNote = text;
    netSetStatus(kind === 'wifi' ? tx('net.scan_wifi_qr') : tx('net.scan_wrong_qr'));
  }
  return false;
}

async function netOpenScanner(title, onText, purpose = '') {
  netLobby.scanTarget = onText;
  netLobby.scanPurpose = purpose;
  netLobby.lastScanNote = null;
  netShowPanel('scan');
  netEl('netScanTitle').textContent = title;
  netSetStatus('');
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    netSetStatus(tx('net.cam_unavailable'));
    return;
  }
  try {
    // 解像度は高めを希望（既定の 640×480 だと、画面の QR が小さく写ったときにマスがつぶれる）
    netLobby.scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    const v = netEl('netScanVideo');
    v.srcObject = netLobby.scanStream;
    await v.play();
    netScanLoop();
  } catch (e) {
    netSetStatus(tx('net.cam_error', { name: e && e.name ? e.name : '' }));
  }
}
function netScanLoop() {
  const v = netEl('netScanVideo');
  if (v.readyState >= 2 && v.videoWidth) {
    const text = netDecodeImage(v, v.videoWidth, v.videoHeight);
    if (text && netHandleScanText(text)) return;
  }
  netLobby.scanRaf = requestAnimationFrame(netScanLoop);
}
function netCloseScanner() {
  cancelAnimationFrame(netLobby.scanRaf);
  if (netLobby.scanStream) netLobby.scanStream.getTracks().forEach((t) => t.stop());
  netLobby.scanStream = null;
  const v = netEl('netScanVideo');
  if (v) v.srcObject = null;
}
// 読み取れた中身を渡す（テストからも呼ぶ）
function netDeliverScan(text) {
  netCloseScanner();
  const cb = netLobby.scanTarget;
  netLobby.scanTarget = null;
  if (navigator.vibrate) navigator.vibrate(30);
  if (cb) cb(String(text).trim());
}
function netScanFromPhoto(file) {
  const img = new Image();
  img.onload = () => {
    const text = netDecodeImage(img, img.naturalWidth, img.naturalHeight, true);
    URL.revokeObjectURL(img.src);
    if (!text) netSetStatus(tx('net.photo_fail'));
    else netHandleScanText(text);
  };
  img.src = URL.createObjectURL(file);
}

// ---------------------------------------------------------------- 配線
(function wireNetLobby() {
  const ov = netEl('netOverlay');
  if (!ov) return;
  const click = (id, fn) => { const b = netEl(id); if (b) b.addEventListener('click', () => { if (typeof MechAudio !== 'undefined') { MechAudio.unlock(); MechAudio.playUiClick(); } fn(); }); };
  click('menuNetVsBtn', openNetLobby);
  click('netHostBtn', netChooseHost);
  click('netModeWifiBtn', netStartHost);
  click('netModeHotspotBtn', () => netShowPanel('hsconfirm'));
  click('netHsAllowBtn', netOpenHotspotSteps);
  click('netHsShowBtn', netShowHotspotInfo);
  click('netHsEditBtn', netEditHotspotInfo);
  click('netHsPeekBtn', () => netSetPassPeek(netEl('netHsPass').type === 'password'));
  click('netHsNextBtn', () => { netEl('netHsPass').value = ''; netStartHost(); });
  click('netHideEmblemBtn', () => toggleNetPeerEmblem());
  click('netInviteMoreBtn', netStartHost);
  click('netObserveBtn', () => { netLobby.observe = !netLobby.observe; netRenderReady(); });
  click('netOfferBackBtn', () => { if (BMNet.pending) { BMNet.dropPeer(BMNet.pending); BMNet.pending = null; } netShowPanel('ready'); netRenderReady(); });
  netEl('netPeerList').addEventListener('click', (e) => {
    const h = e.target.closest('[data-net-hide]'), b = e.target.closest('[data-net-ban]');
    if (h) toggleNetPeerEmblem(Number(h.dataset.netHide));
    else if (b) { const q = netProfileAt(Number(b.dataset.netBan)); if (q) openBanConfirm(typeof q.sid === 'string' && SOCIAL_ID_RE.test(q.sid) ? q.sid : null, pilotDisplayName(q.pilot, 'pilot'), true, Number(b.dataset.netBan)); }
  });
  document.querySelectorAll('#netOverlay [data-net-back]').forEach((b) => b.addEventListener('click', () => netShowPanel('choose')));
  click('netJoinBtn', netStartJoin);
  click('netWifiCopyBtn', netCopyWifiPass);
  click('netWifiResumeBtn', netResumeInviteScan);
  click('netScanAnswerBtn', netScanAnswer);
  click('netPhotoBtn', () => netEl('netPhotoInput').click());
  click('netScanCancelBtn', () => { netCloseScanner(); netShowPanel(BMNet.role === 'host' ? 'offer' : 'choose'); });
  click('netLoadoutBtn', () => openTestBattleOptions('NET'));
  click('netStartBtn', () => { if (typeof netHostStartMatch === 'function') netHostStartMatch(); });
  click('netLogToggleBtn', () => { try { localStorage.setItem('bm.netLog.v1', netLogRequested() ? '0' : '1'); } catch (e) { /* 保存できなくても切り替えない */ } netRenderLogToggle(); });
  document.querySelectorAll('#netOverlay [data-net-close]').forEach((b) => b.addEventListener('click', () => closeNetLobby(false)));
  netEl('netPhotoInput').addEventListener('change', (e) => { if (e.target.files[0]) netScanFromPhoto(e.target.files[0]); e.target.value = ''; });
  BMNet.on('open', netOnOpen);
  // 試合前に切れたら、ウィンドウに知らせて最初の画面へ（試合中の切断は 15b-net-match.js）
  BMNet.on('lost', (_, slot) => {
    if (!ov.classList.contains('open')) return;
    if (BMNet.role === 'host' && BMNet.guestCount()) { netRenderReady(); netSetStatus(tx('net.peer_left_lobby')); return; }      // ほかの参加者はつながったまま
    netCloseScanner(); netShowPanel('choose'); netSetStatus(tx('net.lost'));
  });
})();
