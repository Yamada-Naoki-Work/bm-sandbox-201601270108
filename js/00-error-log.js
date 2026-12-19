(function () {
  var logs = [];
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
      trig.textContent = 'ERR LOG (' + logs.length + ')';
      if (logs.length > 0) {
        trig.classList.add('has-error');
        trig.classList.add('visible');
      }
    }
    if (pre) {
      pre.textContent = logs.length ? logs.join('\n---\n') : tx('errlog.empty');
    }
  }

  function pushLog(kind, msg) {
    logs.push('[' + fmtTime() + '] [' + kind + '] ' + String(msg));
    if (logs.length > 40) logs.shift();
    render();
  }

  window.__BM_PUSH_ERROR_LOG__ = pushLog;
  window.__BM_OPEN_ERROR_LOG__ = function () {
    var panel = document.getElementById('forceErrPanel');
    var trig = document.getElementById('forceErrTrigger');
    if (trig) trig.classList.add('visible');
    if (panel) panel.classList.add('open');
    render();
  };

  window.addEventListener('error', function (ev) {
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

    setTimeout(function () {
      if (!bootReached && logs.length === 0) {
        pushLog('BOOT_WATCHDOG', tx('errlog.watchdog'));
        if (typeof window.__BM_OPEN_ERROR_LOG__ === 'function') window.__BM_OPEN_ERROR_LOG__();
      }
    }, 1800);
  });
})();
