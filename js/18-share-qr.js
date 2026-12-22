// ============================================================================
// 18-share-qr.js
// メインメニューの「QRコードで遊んでもらう」「通信検証ページのQR」ボタン
//  - 'game': このゲームの URL / 'netspike': 対人VS の通信検証ページ（tools/net-spike/）の URL
//  - このゲームの URL を QR コードにしてウィンドウに出す。他の人がスマホのカメラで読むと、同じページが開く
//  - URL のコピー、端末の共有メニュー（navigator.share がある端末だけ）も出す
//  - 公開版（http / https）では今開いているページの URL（?r= などのクエリと # は外す）。
//    file:// や localhost で開いているときは、他の端末から開けないので公開版の URL にする
// QR コードは js/lib/qrcode.js（Kazuhiko Arase, MIT）で作る
// 主な定義: getShareUrl / openShareQr(kind)
// ============================================================================
'use strict';

const SHARE_PUBLIC_URL = 'https://yamada-naoki-work.github.io/bm-sandbox-201601270108/';

const NET_SPIKE_PATH = 'tools/net-spike/';
let shareQrKind = 'game';

// 公開版のサイトの先頭（リポジトリの直下）。ローカルで開いているときは公開版
function getShareSiteRoot() {
  if (isLocalPage()) return SHARE_PUBLIC_URL;
  // 単一HTML版（dist/BallisticMessiah.html）から開いたときも、リポジトリの直下を指す
  return window.location.origin + window.location.pathname.replace(/[^/]*$/, '').replace(/dist\/$/, '');
}
function isLocalPage() {
  const loc = window.location;
  return !/^https?:$/.test(loc.protocol) || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc.hostname) || /\.(localhost|test)$/.test(loc.hostname);
}
function getShareUrl(kind = shareQrKind) {
  if (kind === 'netspike') return getShareSiteRoot() + NET_SPIKE_PATH;
  if (isLocalPage()) return SHARE_PUBLIC_URL;
  return window.location.origin + window.location.pathname;
}

// QR コードの SVG（白地に黒、周りに 4 マスの余白）。誤り訂正は既定 M（URL など短いもの）。
// 対人VS の接続の QR は中身が長いので L を渡す（マスが少なく大きくなり、画面をカメラで読むときに読みやすい）
function buildShareQrSvg(text, ecLevel = 'M') {
  const qr = qrcode(0, ecLevel);
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const size = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR">`
    + `<rect width="${size}" height="${size}" fill="${bmCss('white')}"/><path d="${d}" fill="${bmCss('black')}"/></svg>`;
}

function openShareQr(kind = 'game') {
  const ov = document.getElementById('shareQrOverlay');
  if (!ov) return;
  shareQrKind = kind;
  const net = kind === 'netspike';
  document.getElementById('shareQrTitle').textContent = net ? tx('share.net_title') : tx('share.title');
  document.getElementById('shareQrDesc').textContent = net ? tx('share.net_desc') : tx('share.desc');
  const url = getShareUrl();
  document.getElementById('shareQrCode').innerHTML = buildShareQrSvg(url);
  // 通信検証ページの URL はリンクにして、タップ／クリックでそのまま開けるようにする（ゲームの URL は今いるページなので文字だけ）
  const urlBox = document.getElementById('shareQrUrl');
  urlBox.textContent = '';
  if (net) {
    const a = document.createElement('a');
    a.href = url;
    a.id = 'shareQrLink';
    a.textContent = url;
    urlBox.appendChild(a);
    const hint = document.createElement('div');
    hint.className = 'share-qr-url-hint';
    hint.textContent = tx('share.net_open_hint');
    urlBox.appendChild(hint);
  } else {
    urlBox.textContent = url;
  }
  const copyBtn = document.getElementById('shareQrCopyBtn');
  if (copyBtn) copyBtn.textContent = tx('home.copy_url');
  const shareBtn = document.getElementById('shareQrShareBtn');
  if (shareBtn) shareBtn.classList.toggle('hidden', typeof navigator.share !== 'function');
  ov.classList.add('open');
}

async function copyShareUrl() {
  const btn = document.getElementById('shareQrCopyBtn');
  const url = getShareUrl();
  let ok = false;
  try { await navigator.clipboard.writeText(url); ok = true; } catch (_) {
    try {   // 古い WebView 向け
      const ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
    } catch (_) {}
  }
  if (btn) btn.textContent = ok ? tx('home.copied') : url;
}

async function shareShareUrl() {
  try { await navigator.share({ title: 'BALLISTIC MESSIAH', url: getShareUrl() }); } catch (_) {}   // 取り消しも例外になるので何もしない
}

// メインメニューの「共有・その他」: 押したときだけ下の段（ホーム画面に追加・QR・通信検証・エラーログ）を開く
function setMenuMoreOpen(open) {
  const btn = document.getElementById('menuMoreBtn');
  const panel = document.getElementById('menuMorePanel');
  if (!btn || !panel) return;
  panel.classList.toggle('hidden', !open);
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

document.addEventListener('DOMContentLoaded', () => {
  const more = document.getElementById('menuMoreBtn');
  if (more) more.addEventListener('click', () => setMenuMoreOpen(more.getAttribute('aria-expanded') !== 'true'));
  const btn = document.getElementById('menuShareQrBtn');
  if (btn) btn.addEventListener('click', () => openShareQr('game'));
  const netBtn = document.getElementById('menuNetSpikeQrBtn');
  if (netBtn) netBtn.addEventListener('click', () => openShareQr('netspike'));
  const copy = document.getElementById('shareQrCopyBtn');
  if (copy) copy.addEventListener('click', copyShareUrl);
  const share = document.getElementById('shareQrShareBtn');
  if (share) share.addEventListener('click', shareShareUrl);
  const close = document.getElementById('shareQrCloseBtn');
  if (close) close.addEventListener('click', () => document.getElementById('shareQrOverlay').classList.remove('open'));
});
