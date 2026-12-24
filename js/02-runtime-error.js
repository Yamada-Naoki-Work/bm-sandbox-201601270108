(function () {
      'use strict';
      const overlay = document.getElementById('runtimeErrorOverlay');
      const bodyEl = document.getElementById('runtimeErrorBody');
      const closeBtn = document.getElementById('closeRuntimeErrorBtn');
      const copyBtn = document.getElementById('copyRuntimeErrorBtn');
      const errorLog = [];

      // alreadyLogged: 画面上エラーログ側(error-log)が既に記録済みの場合は二重に積まない
      function showRuntimeError(title, detail, alreadyLogged) {
        const entry = `[${title}]\n${detail}`;
        if (!alreadyLogged && typeof window.__BM_PUSH_ERROR_LOG__ === 'function') {
          window.__BM_PUSH_ERROR_LOG__(title, detail);
        }
        if (errorLog[errorLog.length - 1] !== entry) {
          errorLog.push(entry);
          if (errorLog.length > 8) errorLog.shift();
        }
        if (bodyEl && overlay) {
          bodyEl.textContent = errorLog.join('\n\n------------------------------\n\n');
          overlay.classList.add('open');
        }
        const toast = document.getElementById('actionToast');
        if (toast) {
          toast.textContent = `${title}: ${String(detail).split('\n')[0].slice(0, 80)}`;
          toast.style.borderLeftColor = '#ef4444';
          toast.classList.add('notice');   // 行動の通知を出さない設定でも出す（14-weapons-config.js）
          setTimeout(() => toast.classList.remove('notice'), 8000);
        }
      }

      window.__showRuntimeError = showRuntimeError;

      window.addEventListener('error', function (ev) {
        // 中身の伏せられた外部エラー（00-error-log.js の判定）は出さない
        if (typeof window.__BM_IS_OPAQUE_ERROR__ === 'function' && window.__BM_IS_OPAQUE_ERROR__(ev)) return;
        const lineno = ev && ev.lineno;
        const colno = ev && ev.colno;
        const loc = lineno ? ` (line ${lineno}${colno ? ':' + colno : ''})` : '';
        const stack = ev && ev.error && ev.error.stack ? `\n${ev.error.stack}` : '';
        showRuntimeError('window.onerror', `${ev && ev.message}${loc}${stack}`, true);
      });

      window.addEventListener('unhandledrejection', function (event) {
        const reason = event && event.reason;
        const msg = reason && reason.stack ? reason.stack : String(reason || 'Unknown Promise rejection');
        showRuntimeError('unhandledrejection', msg, true);
      });

      if (closeBtn && overlay) {
        closeBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          overlay.classList.remove('open');
        });
      }

      if (copyBtn && bodyEl) {
        copyBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          try {
            const ta = document.createElement('textarea');
            ta.value = bodyEl.textContent || '';
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            copyBtn.textContent = tx('runtimeerr.copied');
            setTimeout(function () {
              copyBtn.textContent = tx('runtimeerr.copy_btn');
            }, 1400);
          } catch (_) {
            copyBtn.textContent = tx('runtimeerr.copy_failed');
          }
        });
      }
    })();
