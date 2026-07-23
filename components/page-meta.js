// Shared audit page meta (year / office / auditor) — under the page title
// on upload / processing / outputs screens.
//
// Mount (static):
//   <div id="app-page-meta" data-year="..." data-office="..." data-auditor="..."></div>
//
// Mount (from draft JSON — preferred on wizard screens):
//   <div id="app-page-meta" data-from-draft="true"></div>
//   Requires: js/api.js, js/session.js
//   Draft fields: yearDisplay, officeDisplay, auditorDisplay
(function () {
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function mountPageMeta(el, options) {
    if (!el) return;
    var o = options || {};
    var year = o.year != null ? String(o.year) : '';
    var office = o.office != null ? String(o.office) : '';
    var auditor = o.auditor != null ? String(o.auditor) : '';
    el.outerHTML =
      '<div class="page-meta">' +
        '<span>שנה: ' + escapeHtml(year) + '</span>' +
        '<span class="page-meta__dot"></span>' +
        '<span>משרד: ' + escapeHtml(office) + '</span>' +
        '<span class="page-meta__dot"></span>' +
        '<span>מבקר אחראי: ' + escapeHtml(auditor) + '</span>' +
      '</div>';
  }

  async function mountPageMetaFromDraft(el) {
    if (!el) return;
    if (typeof getAuditPrefix !== 'function' || typeof getApiUrl !== 'function') {
      console.error('page-meta: api/session helpers missing');
      return;
    }

    var auditPrefix = getAuditPrefix();
    if (!auditPrefix) return;

    try {
      var res = await fetch(
        getApiUrl(
          'api/get-audit-draft?auditPrefix=' +
            encodeURIComponent(auditPrefix) +
            '&sessionId=' +
            encodeURIComponent(getOrCreateBrowserSessionId())
        )
      );
      if (!res.ok) return;
      var draft = await res.json();
      mountPageMeta(el, {
        year: draft.yearDisplay || '',
        office: draft.officeDisplay || '',
        auditor: draft.auditorDisplay || '',
      });
    } catch (err) {
      console.error('page-meta: load draft failed:', err.message);
    }
  }

  function autoMount() {
    var el = document.getElementById('app-page-meta');
    if (!el) return;
    if (el.getAttribute('data-from-draft') === 'true') {
      mountPageMetaFromDraft(el);
      return;
    }
    mountPageMeta(el, {
      year: el.getAttribute('data-year') || '',
      office: el.getAttribute('data-office') || '',
      auditor: el.getAttribute('data-auditor') || '',
    });
  }

  window.mountPageMeta = mountPageMeta;
  window.mountPageMetaFromDraft = mountPageMetaFromDraft;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoMount);
  } else {
    autoMount();
  }
})();
