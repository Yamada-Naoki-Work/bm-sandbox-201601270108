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
// カメラが使えないとき用の「数字のコード」（bmPackDigits / bmUnpackSignal が両方の形式を読む）:
//   サーバーを使わないので、接続に最低限要るもの（DTLS 証明書の指紋 32バイト・接続候補1つ）は省けない。
//   ICE の ufrag/pwd は、指紋から決まる値に差し替えて（bmSetLocalWithDerivedIce）コードから省く。
//   差し替えをブラウザが拒んだときは ufrag/pwd もコードに入れる（桁が増えるが、つながる）。
//   バイト列 → 10進数（桁数はバイト数で決まる固定長）＋末尾2桁の検査数字（ISO 7064 mod 97。打ち間違いを検出）
//   桁数の目安: 候補が mDNS 名（xxx.local、カメラ未許可のとき）か IPv6 なら 125桁、IPv4 なら 96桁。差し替え不可なら +51桁
//   候補の選び方（bmPickDigitCandidate）: プライベートな IPv4 → グローバルな IPv6 → mDNS 名 → その他の IPv4。
//   192.0.0.x（iPhone のモバイル通信の内部用 464XLAT）と 169.254.x.x（リンクローカル）は他の端末から届かないので使わない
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

// ---------------------------------------------------------------- ICE の ufrag/pwd を指紋から決める
const BM_ICE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
// ufrag 4文字・pwd 24文字（ICE の下限）。指紋はどうせコードに入っているので、暗号的な強さは要らない（同じLAN内の検証用）
function bmDeriveIce(fpHex, kindChar) {
  let h = 0x811c9dc5;
  const feed = (b) => { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; };
  feed(kindChar.charCodeAt(0));
  fpHex.split(':').forEach((x) => feed(parseInt(x, 16)));
  let st = h || 1;
  const next = () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; return st; };
  let out = '';
  for (let i = 0; i < 28; i++) out += BM_ICE_CHARS[next() % BM_ICE_CHARS.length];
  return { ufrag: out.slice(0, 4), pwd: out.slice(4) };
}
// 差し替えを試すか（テストで「ブラウザが拒んだとき」を再現するために false にできる）
let BM_TRY_DERIVED_ICE = true;
async function bmSetLocalWithDerivedIce(pc, desc) {
  const fpm = desc.sdp.match(/a=fingerprint:sha-256 ([0-9A-Fa-f:]+)/);
  if (BM_TRY_DERIVED_ICE && fpm) {
    const ice = bmDeriveIce(fpm[1].toUpperCase(), desc.type === 'offer' ? 'o' : 'a');
    const sdp = desc.sdp.replace(/a=ice-ufrag:\S+/g, 'a=ice-ufrag:' + ice.ufrag).replace(/a=ice-pwd:\S+/g, 'a=ice-pwd:' + ice.pwd);
    try { await pc.setLocalDescription({ type: desc.type, sdp }); return true; } catch (_) { /* 拒まれたら元のまま */ }
  }
  await pc.setLocalDescription(desc);
  return false;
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
  return { ufrag, pwd, fpHex: fpm[1].toUpperCase(), setupCode: BM_SETUP_CODE[setup] || 'x', cands };
}

// ---------------------------------------------------------------- 数字のコード
const BM_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
// setup: 招待（offer）は常に actpass。返事（answer）は active か passive の1ビット
const BM_CAND_MDNS = 0, BM_CAND_V4 = 1, BM_CAND_V6 = 2;
const BM_IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const BM_MDNS_RE = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i;

// IPv6 の文字列 → 16バイト（:: の省略を展開）。IPv6 でなければ null
function bmIpv6ToBytes(addr) {
  const a = String(addr).replace(/^\[|\]$/g, '').split('%')[0];
  if (!/^[0-9a-f:]+$/i.test(a) || !a.includes(':')) return null;
  const halves = a.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = 8 - head.length - tail.length;
  if (fill < 0 || (halves.length === 1 && fill !== 0)) return null;
  const groups = head.concat(new Array(halves.length === 2 ? fill : 0).fill('0'), tail);
  if (groups.length !== 8 || groups.some((g) => g.length > 4)) return null;
  const out = [];
  groups.forEach((g) => { const v = parseInt(g || '0', 16); out.push(v >> 8, v & 255); });
  return out;
}
function bmBytesToIpv6(bytes) {
  const g = [];
  for (let i = 0; i < 16; i += 2) g.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
  return g.join(':');
}
// 他の端末から届くアドレスか（464XLAT の 192.0.0.x、リンクローカル、ループバックは除く）
function bmIsUsableV4(addr) { return BM_IPV4_RE.test(addr) && !/^(192\.0\.0\.|169\.254\.|127\.)/.test(addr); }
function bmIsPrivateV4(addr) { return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(addr); }
function bmIsGlobalV6(addr) { const b = bmIpv6ToBytes(addr); return !!b && (b[0] & 0xe0) === 0x20; }   // 2000::/3

function bmDigitsForBytes(n) { return Math.ceil(n * 8 * Math.log10(2)); }
function bmMod97(digits) { let r = 0; for (let i = 0; i < digits.length; i++) r = (r * 10 + (digits.charCodeAt(i) - 48)) % 97; return r; }

// 数字のコードに入れる候補を1つだけ選ぶ（プライベートな IPv4 → グローバルな IPv6 → mDNS 名 → その他の IPv4）
function bmPickDigitCandidate(cands) {
  return cands.find((c) => bmIsUsableV4(c.addr) && bmIsPrivateV4(c.addr))
    || cands.find((c) => bmIsGlobalV6(c.addr))
    || cands.find((c) => BM_MDNS_RE.test(c.addr))
    || cands.find((c) => bmIsUsableV4(c.addr))
    || null;
}

// SDP → 数字だけのコード（候補が数字にできないときは null）
function bmPackDigits(kind, slot, sdp) {
  const f = bmParseLocalSdp(sdp);
  const cand = bmPickDigitCandidate(f.cands);
  if (!cand || slot < 0 || slot > 7) return null;
  const kindChar = kind === 'offer' ? 'o' : 'a';
  const derived = bmDeriveIce(f.fpHex, kindChar);
  const withCreds = !(f.ufrag === derived.ufrag && f.pwd === derived.pwd);
  if (withCreds && !/^[A-Za-z0-9+/]{4}$/.test(f.ufrag)) return null;
  if (withCreds && !/^[A-Za-z0-9+/]{24}$/.test(f.pwd)) return null;
  const candType = BM_IPV4_RE.test(cand.addr) ? BM_CAND_V4 : BM_MDNS_RE.test(cand.addr) ? BM_CAND_MDNS : BM_CAND_V6;
  // 先頭1バイト: 種別(1) | setup(1: 返事が passive なら 1) | 枠(3) | ICE同梱(1) | 候補の種類(2)
  const bytes = [((kind === 'offer' ? 1 : 0) << 7) | ((f.setupCode === 'p' ? 1 : 0) << 6) | (slot << 3) | ((withCreds ? 1 : 0) << 2) | candType];
  f.fpHex.split(':').forEach((x) => bytes.push(parseInt(x, 16)));
  if (withCreds) {
    let acc = 0, nbits = 0;
    for (const ch of f.ufrag + f.pwd) {
      acc = (acc << 6) | BM_B64.indexOf(ch); nbits += 6;
      while (nbits >= 8) { nbits -= 8; bytes.push((acc >> nbits) & 255); }
    }
  }
  if (candType === BM_CAND_V4) cand.addr.match(BM_IPV4_RE).slice(1).forEach((x) => bytes.push(Number(x)));
  else if (candType === BM_CAND_V6) bmIpv6ToBytes(cand.addr).forEach((b) => bytes.push(b));
  else cand.addr.toLowerCase().replace('.local', '').replace(/-/g, '').match(/../g).forEach((x) => bytes.push(parseInt(x, 16)));
  bytes.push((cand.port >> 8) & 255, cand.port & 255);
  let big = 0n;
  bytes.forEach((b) => { big = (big << 8n) | BigInt(b); });
  const body = big.toString().padStart(bmDigitsForBytes(bytes.length), '0');
  const check = String(98 - bmMod97(body + '00')).padStart(2, '0');
  return body + check;
}

// 数字のコード → bmUnpackSignal と同じ形の項目
function bmUnpackDigits(text) {
  const d = String(text).replace(/\D/g, '');
  if (bmMod97(d) !== 1 || d.length < 10) throw new Error('数字が合いません。どこかで打ち間違えている可能性があります。もう一度確かめてください');
  const body = d.slice(0, -2);
  const len = [39, 51, 60, 72].find((n) => bmDigitsForBytes(n) === body.length);
  if (!len) throw new Error(`桁数が合いません（${d.length}桁）。抜けている数字がないか確かめてください`);
  let big = BigInt(body);
  const bytes = new Array(len);
  for (let i = len - 1; i >= 0; i--) { bytes[i] = Number(big & 255n); big >>= 8n; }
  const h = bytes[0];
  const withCreds = (h >> 2) & 1, candType = h & 3;
  const expect = 1 + 32 + (withCreds ? 21 : 0) + (candType === BM_CAND_V4 ? 4 : 16) + 2;
  if (candType === 3 || expect !== len || big !== 0n) throw new Error('BallisticMessiah の接続コードではありません');
  const kind = (h >> 7) ? 'offer' : 'answer';
  let i = 1;
  const fpHex = bytes.slice(i, i + 32).map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':'); i += 32;
  let ice;
  if (withCreds) {
    let acc = 0, nbits = 0, chars = '';
    for (const b of bytes.slice(i, i + 21)) {
      acc = ((acc << 8) | b) & 0xffffff; nbits += 8;
      while (nbits >= 6) { nbits -= 6; chars += BM_B64[(acc >> nbits) & 63]; }
    }
    ice = { ufrag: chars.slice(0, 4), pwd: chars.slice(4, 28) };
    i += 21;
  } else {
    ice = bmDeriveIce(fpHex, kind === 'offer' ? 'o' : 'a');
  }
  let addr;
  if (candType === BM_CAND_V4) { addr = bytes.slice(i, i + 4).join('.'); i += 4; }
  else if (candType === BM_CAND_V6) { addr = bmBytesToIpv6(bytes.slice(i, i + 16)); i += 16; }
  else {
    const hx = bytes.slice(i, i + 16).map((b) => b.toString(16).padStart(2, '0')).join('');
    addr = `${hx.slice(0, 8)}-${hx.slice(8, 12)}-${hx.slice(12, 16)}-${hx.slice(16, 20)}-${hx.slice(20)}.local`;
    i += 16;
  }
  const port = (bytes[i] << 8) | bytes[i + 1];
  const setupCode = kind === 'offer' ? 'x' : ((h >> 6) & 1 ? 'p' : 'a');
  return { kind, slot: (h >> 3) & 7, ufrag: ice.ufrag, pwd: ice.pwd, setupCode, fpHex, candidates: [{ addr, port }] };
}

// 数字のコードを読みやすく区切る（5桁ずつ）
function bmFormatDigits(d) { return d.replace(/(\d{5})(?=\d)/g, '$1 '); }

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
// 短い文字列（BM1|…）でも数字のコードでも読める
function bmUnpackSignal(text) {
  const raw = String(text).trim();
  let kind, slot, ufrag, pwd, setupCode, fpHex, candidates;
  if (!raw.startsWith(BM_SIGNAL_VERSION + '|') && /^[\d\s-]+$/.test(raw)) {
    ({ kind, slot, ufrag, pwd, setupCode, fpHex, candidates } = bmUnpackDigits(raw));
  } else {
    const parts = raw.split('|');
    if (parts.length !== 8 || parts[0] !== BM_SIGNAL_VERSION) throw new Error('BallisticMessiah の接続コードではありません');
    const [, k, slotStr, u, w, sc, fp, candStr] = parts;
    kind = k === 'o' ? 'offer' : k === 'a' ? 'answer' : null;
    if (!kind) throw new Error('接続コードの種別が不正です');
    slot = Number(slotStr); ufrag = u; pwd = w; setupCode = sc; fpHex = bmB64uToHex(fp);
    candidates = candStr.split(',').filter(Boolean).map((c) => {
      const [addr, port] = c.split(' ');
      return { addr, port: Number(port) };
    });
  }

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
  await bmSetLocalWithDerivedIce(peer.pc, offer);
  await bmWaitIceGathering(peer.pc);
  return bmPackSignal('offer', slot, peer.pc.localDescription.sdp);
}

// クライアント側: 招待コードを読んで返事コードを作る
async function bmAcceptOffer(peer, offerText) {
  const sig = bmUnpackSignal(offerText);
  if (sig.kind !== 'offer') throw new Error('これは返事のコードです。ホスト画面のQRを読んでください');
  await peer.pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
  const answer = await peer.pc.createAnswer();
  await bmSetLocalWithDerivedIce(peer.pc, answer);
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
