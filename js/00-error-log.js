(function () {
  var logs = [];
  var errorCount = 0;   // 画面に知らせるエラーの数（伏せられた外部エラーは数えない）

  // 中身の伏せられたエラー（"Script error."、ファイル名・行番号・エラー本体なし）かどうか。
  // 別のサイトのスクリプトや、ブラウザ自身がページ内で動かすスクリプト（例: iPhone の Safari で共有メニュー
  // ／「ホーム画面に追加」を開いたとき）で起きたエラーは、ブラウザが中身を隠してこの形で届ける。
  // ゲーム側では原因も対処もないので、記録だけ残して画面には出さない（ゲーム自身のエラーには必ずファイル名が付く）
  function isOpaqueExternalError(ev) {
    return Boolean(ev && /^Script error\.?$/.test(String(ev.message || '')) && !ev.filename && !ev.lineno && !ev.error);
  }
  window.__BM_IS_OPAQUE_ERROR__ = isOpaqueExternalError;
  var bootReached = false;
  window.__BM_MARK_BOOT_REACHED__ = function () { bootReached = true; };

  function fmtTime() {
    var d = new Date();
    return [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map(function (n) { return (n < 10 ? '0' : '') + n; }).join(':') +
      '.' + String(d.getMilliseconds()).padStart(3, '0');
  }

  function render() {
    var trig = document.getElementById('forceErrTrigger');
    var pre = document.getElementById('forceErrPre');
    if (trig) {
      trig.textContent = 'ERR LOG (' + errorCount + ')';
      // エラーが 0 件のあいだは画面上部の「ERR LOG」表示を出さない（ログ画面はメニューの「エラーログを表示」から開ける）
      trig.classList.toggle('has-error', errorCount > 0);
      trig.classList.toggle('visible', errorCount > 0);
    }
    if (pre) {
      pre.textContent = logs.length ? logs.join('\n---\n') : tx('errlog.empty');
    }
  }

  // quiet: 記録だけして、エラーの数にも数えない（伏せられた外部エラー）
  function pushLog(kind, msg, quiet) {
    if (!quiet) errorCount++;
    logs.push('[' + fmtTime() + '] [' + kind + '] ' + String(msg));
    if (logs.length > 40) logs.shift();
    render();
  }

  window.__BM_PUSH_ERROR_LOG__ = pushLog;
  window.__BM_OPEN_ERROR_LOG__ = function () {
    var panel = document.getElementById('forceErrPanel');
    if (panel) panel.classList.add('open');
    render();
  };

  // ファイル（画像・スクリプト・スタイル）の読み込み失敗。イベントに中身が無い（"[object Event]" になる）ので、要素から場所を取り出して記録する。
  //  - 画像: 飾りなので、間をおいて読み直す。だめでも記録だけにして、画面には出さない
  //  - onerror を持つスクリプト（3Dライブラリの取り寄せ先の切り替えなど）: 呼び出した側が対処するので、記録だけ
  //  - そのほか（ページに書いてあるスクリプト・スタイル）: 無いとゲームが動かないので、画面にも出す
  var IMG_RETRY_MS = [1000, 3000, 8000];
  function onResourceError(el) {
    var url = String(el.currentSrc || el.src || el.href || ''), name = url.replace(/^data:.*/, 'data:…').replace(/[?#].*$/, '').slice(0, 160), tag = String(el.tagName).toLowerCase();
    if (tag === 'img') {
      var n = el.__bmRetry || 0;
      if (n < IMG_RETRY_MS.length && /^(https?|file):/.test(url)) {
        el.__bmRetry = n + 1;
        pushLog('load retry', tag + ' ' + name + ' (' + (n + 1) + '/' + IMG_RETRY_MS.length + ')', true);
        setTimeout(function () { el.src = url.replace(/[?&]retry=\d+$/, '') + (url.replace(/[?&]retry=\d+$/, '').indexOf('?') < 0 ? '?' : '&') + 'retry=' + (n + 1); }, IMG_RETRY_MS[n]);
      } else pushLog('load failed', tag + ' ' + name, true);
      return;
    }
    var quiet = typeof el.onerror === 'function';
    pushLog('load failed', tag + ' ' + name, quiet);
    if (!quiet) window.__BM_OPEN_ERROR_LOG__();
  }

  window.addEventListener('error', function (ev) {
    if (ev && ev.target && ev.target !== window && ev.target.tagName) { onResourceError(ev.target); return; }
    if (isOpaqueExternalError(ev)) {
      pushLog('external (ignored)', String(ev.message) + ' — ' + tx('errlog.external_ignored'), true);
      return;
    }
    var detail = ev && ev.message
      ? (ev.message + ' @ ' + (ev.filename || 'inline') + ':' + (ev.lineno || 0) + ':' + (ev.colno || 0))
      : String(ev);
    if (ev && ev.error && ev.error.stack) detail += '\n' + ev.error.stack;
    pushLog('error', detail);
    if (typeof window.__BM_OPEN_ERROR_LOG__ === 'function') window.__BM_OPEN_ERROR_LOG__();
  }, true);

  window.addEventListener('unhandledrejection', function (ev) {
    var r = ev && ev.reason;
    pushLog('rejection', r && r.stack ? r.stack : String(r));
    if (typeof window.__BM_OPEN_ERROR_LOG__ === 'function') window.__BM_OPEN_ERROR_LOG__();
  });

  var origConsoleError = console.error;
  console.error = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) {
      var a = arguments[i];
      parts.push(a && a.stack ? a.stack : (typeof a === 'object' ? JSON.stringify(a) : String(a)));
    }
    pushLog('console.error', parts.join(' '));
    if (typeof window.__BM_OPEN_ERROR_LOG__ === 'function') window.__BM_OPEN_ERROR_LOG__();
    if (origConsoleError) {
      try { origConsoleError.apply(console, arguments); } catch (_) {}
    }
  };

  document.addEventListener('DOMContentLoaded', function () {
    var trig = document.getElementById('forceErrTrigger');
    var panel = document.getElementById('forceErrPanel');
    var closeBtn = document.getElementById('forceErrCloseBtn');
    var copyBtn = document.getElementById('forceErrCopyBtn');
    var pre = document.getElementById('forceErrPre');
    if (trig && panel) {
      trig.addEventListener('click', function (e) {
        e.stopPropagation();
        panel.classList.toggle('open');
        render();
      });
    }
    if (closeBtn && panel) {
      closeBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        panel.classList.remove('open');
      });
    }
    if (copyBtn && pre) {
      copyBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        try {
          var ta = document.createElement('textarea');
          ta.value = pre.textContent || '';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          copyBtn.textContent = tx('common.copied');
          setTimeout(function () { copyBtn.textContent = tx('common.copy'); }, 1200);
        } catch (_) {}
      });
    }
    render();

    // 起動に時間がかかっているだけ（通信が遅い・ホーム画面からの起動など）のことが多いので、
    // 画面には出さず（ログ画面も開かず、エラーの数にも数えず）ログに記録だけする。読み込みの失敗は別途エラーとして出る
    setTimeout(function () {
      if (!bootReached && errorCount === 0) {
        pushLog('BOOT_WATCHDOG', tx('errlog.watchdog'), true);
      }
    }, 1800);
  });
})();
