// ============================================================================
// 18-share-qr.js
// メインメニューの「QRコードで遊んでもらう」ボタン
//  - このゲームの URL を QR コードにしてウィンドウに出す。他の人がスマホのカメラで読むと、同じページが開く
//  - URL のコピー、端末の共有メニュー（navigator.share がある端末だけ）も出す
//  - 公開版（http / https）では今開いているページの URL（?r= などのクエリと # は外す）。
//    file:// や localhost で開いているときは、他の端末から開けないので公開版の URL にする
// QR コードは js/lib/qrcode.js（Kazuhiko Arase, MIT）で作る
// 主な定義: getShareUrl / openShareQr
// ============================================================================
'use strict';

const SHARE_PUBLIC_URL = 'https://yamada-naoki-work.github.io/bm-sandbox-201601270108/';

function getShareUrl() {
  const loc = window.location;
  if (!/^https?:$/.test(loc.protocol)) return SHARE_PUBLIC_URL;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc.hostname) || /\.(localhost|test)$/.test(loc.hostname)) return SHARE_PUBLIC_URL;
  return loc.origin + loc.pathname;
}

// QR コードの SVG（白地に黒、周りに 4 マスの余白）。読み取りやすさを優先して誤り訂正は M
function buildShareQrSvg(text) {
  const qr = qrcode(0, 'M');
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

function openShareQr() {
  const ov = document.getElementById('shareQrOverlay');
  if (!ov) return;
  const url = getShareUrl();
  document.getElementById('shareQrCode').innerHTML = buildShareQrSvg(url);
  document.getElementById('shareQrUrl').textContent = url;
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

document.addEventListener('DOMContentLoaded', () => {
  const btn = document.getElementById('menuShareQrBtn');
  if (btn) btn.addEventListener('click', openShareQr);
  const copy = document.getElementById('shareQrCopyBtn');
  if (copy) copy.addEventListener('click', copyShareUrl);
  const share = document.getElementById('shareQrShareBtn');
  if (share) share.addEventListener('click', shareShareUrl);
  const close = document.getElementById('shareQrCloseBtn');
  if (close) close.addEventListener('click', () => document.getElementById('shareQrOverlay').classList.remove('open'));
});
