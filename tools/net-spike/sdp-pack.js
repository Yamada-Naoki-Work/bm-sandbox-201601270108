// ============================================================================
// tools/net-spike/sdp-pack.js
// WebRTC の接続情報（SDP）を、QRコードに収まる短い文字列に詰める／戻す。
// サーバーを使わない「QR往復」接続のための部品（対戦本体の js/net/ へ移植予定）。
//
// 文字列の形式（区切りは "|"、候補同士は ","、候補の中は " "）:
//   BM1|<種別 o/a>|<枠番号>|<ice-ufrag>|<ice-pwd>|<setup a/p/x>|<fingerprint base64url>|<候補...>
//   候補 = "<アドレス> <ポート>"   （UDP の host 候補のみ。mDNS 名 xxx.local も可）
// データチャネル専用の最小 SDP を組み立て直すので、音声・映像は扱わない。
//
// 接続情報の受け渡しは QR だけ（00176 で数字のコード・貼り付けは廃止）。
// 他の端末から届かない候補（192.0.0.x＝iPhone のモバイル通信の内部用、169.254.x.x、127.x）は QR に入れない。
// ============================================================================
'use strict';

const BM_SIGNAL_VERSION = 'BM1';
const BM_SETUP_CODE = { actpass: 'x', active: 'a', passive: 'p' };
const BM_SETUP_NAME = { x: 'actpass', a: 'active', p: 'passive' };

function bmHexToB64u(hex) {
  const bytes = hex.split(':').map((h) => parseInt(h, 16));
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bmB64uToHex(b64u) {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const out = [];
  for (let i = 0; i < bin.length; i++) out.push(bin.charCodeAt(i).toString(16).padStart(2, '0').toUpperCase());
  return out.join(':');
}

// ---------------------------------------------------------------- SDP から必要な項目を取り出す
function bmParseLocalSdp(sdp) {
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
  if (cands.length === 0) throw new Error('接続候補（host/UDP）が1つもありません。Wi-Fi かテザリングにつないでください');
  // 届かない候補は省く（全部が届かないものなら、そのまま残して ICE に任せる）
  const usable = cands.filter((c) => !bmIsUnreachableAddr(c.addr));
  return { ufrag, pwd, fpHex: fpm[1].toUpperCase(), setupCode: BM_SETUP_CODE[setup] || 'x', cands: usable.length ? usable : cands };
}

// 他の端末から届かないアドレス（QR に入れても無駄なので省く）
function bmIsUnreachableAddr(addr) { return /^(192\.0\.0\.|169\.254\.|127\.)/.test(addr) || /^(::1|fe80:)/i.test(addr); }

// RTCSessionDescription.sdp → 短い文字列
function bmPackSignal(kind, slot, sdp) {
  const f = bmParseLocalSdp(sdp);
  return [
    BM_SIGNAL_VERSION,
    kind === 'offer' ? 'o' : 'a',
    String(slot),
    f.ufrag,
    f.pwd,
    f.setupCode,
    bmHexToB64u(f.fpHex),
    f.cands.map((c) => c.addr + ' ' + c.port).join(',')
  ].join('|');
}

// 短い文字列 → { kind, slot, sdp, candidates }
function bmUnpackSignal(text) {
  const parts = String(text).trim().split('|');
  if (parts.length !== 8 || parts[0] !== BM_SIGNAL_VERSION) throw new Error('BallisticMessiah の接続コードではありません');
  const [, k, slotStr, ufrag, pwd, setupCode, fp, candStr] = parts;
  const kind = k === 'o' ? 'offer' : k === 'a' ? 'answer' : null;
  if (!kind) throw new Error('接続コードの種別が不正です');
  const slot = Number(slotStr);
  const fpHex = bmB64uToHex(fp);
  const candidates = candStr.split(',').filter(Boolean).map((c) => {
    const [addr, port] = c.split(' ');
    return { addr, port: Number(port) };
  });

  const sessId = String(Math.floor(Math.random() * 1e15));
  const lines = [
    'v=0',
    `o=- ${sessId} 2 IN IP4 127.0.0.1`,
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0'
  ];
  candidates.forEach((c, i) => {
    const prio = 2122260223 - i * 256;
    lines.push(`a=candidate:${i + 1} 1 udp ${prio} ${c.addr} ${c.port} typ host generation 0`);
  });
  lines.push(
    `a=ice-ufrag:${ufrag}`,
    `a=ice-pwd:${pwd}`,
    'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${fpHex}`,
    `a=setup:${BM_SETUP_NAME[setupCode] || 'actpass'}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144'
  );
  return { kind, slot, sdp: lines.join('\r\n') + '\r\n', candidates };
}

// ICE 候補の収集が終わるまで待つ（サーバーなしなので数百ms で終わる想定。上限 timeoutMs）
function bmWaitIceGathering(pc, timeoutMs = 3000) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { pc.removeEventListener('icegatheringstatechange', check); clearTimeout(timer); resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') done(); };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

// 対戦用の RTCPeerConnection とデータチャネル2本を作る
//   ctrl : 確実・順序あり（ロビー操作、撃破、試合開始/終了など）
//   state: 欠落OK・順序なし（位置・入力・計測 ping。遅れた古いデータは捨てる）
// negotiated:true + 固定 id なので、どちらの端末から作っても同じチャネルにつながる。
function bmCreatePeer() {
  const pc = new RTCPeerConnection({ iceServers: [] });
  const ctrl = pc.createDataChannel('ctrl', { negotiated: true, id: 0, ordered: true });
  const state = pc.createDataChannel('state', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
  ctrl.binaryType = 'arraybuffer';
  state.binaryType = 'arraybuffer';
  return { pc, ctrl, state };
}

// ホスト側: 枠 slot 用の招待コードを作る
async function bmCreateOffer(peer, slot) {
  const offer = await peer.pc.createOffer();
  await peer.pc.setLocalDescription(offer);
  await bmWaitIceGathering(peer.pc);
  return bmPackSignal('offer', slot, peer.pc.localDescription.sdp);
}

// クライアント側: 招待コードを読んで返事コードを作る
async function bmAcceptOffer(peer, offerText) {
  const sig = bmUnpackSignal(offerText);
  if (sig.kind !== 'offer') throw new Error('これは返事のコードです。ホスト画面のQRを読んでください');
  await peer.pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
  const answer = await peer.pc.createAnswer();
  await peer.pc.setLocalDescription(answer);
  await bmWaitIceGathering(peer.pc);
  return { slot: sig.slot, answerText: bmPackSignal('answer', sig.slot, peer.pc.localDescription.sdp) };
}

// ホスト側: 返事コードを受け取って接続を完了させる
async function bmApplyAnswer(peer, answerText) {
  const sig = bmUnpackSignal(answerText);
  if (sig.kind !== 'answer') throw new Error('これは招待のコードです。クライアント画面のQRを読んでください');
  await peer.pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp });
  return sig.slot;
}
