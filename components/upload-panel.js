// Shared upload category panels — mount into the upload wizard grid.
//
// Mount:
//   <div id="app-upload-grid"></div>
//   <script src="components/upload-panel.js"></script>
//
// Auto-mount uses DEFAULT_UPLOAD_PANELS. File selection calls
// window.handleFileSelect(category, fileList) when defined (page owns staging).
//
// Under dir=rtl, DOM order [plan, normative, data] places plan on the right (Figma).
(function () {
  var DEFAULT_UPLOAD_PANELS = [
    {
      id: 'plan',
      icon: 'components/icons/upload-plan.png',
      title: 'תכנית הביקורת',
      hint: 'השאלות, המטרות והיקף הביקורת המתוכנן.',
      accept: '.pdf,.docx,.doc',
    },
    {
      id: 'normative',
      icon: 'components/icons/upload-normative.png',
      title: 'מסגרת נורמטיבית',
      hint: 'חוקים, תקנות, נהלים והסכמים.',
      accept: '.pdf,.docx,.doc',
    },
    {
      id: 'data',
      icon: 'components/icons/upload-data.png',
      title: 'נתוני המבוקר',
      hint: 'דו"חות, חשבוניות, מיילים וראיות.',
      accept: '.xlsx,.xls,.csv',
      formatsHint: 'xlsx, csv',
      showWarning: true,
    },
  ];

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderPanel(cfg) {
    var id = escapeHtml(cfg.id);
    var formats = cfg.formatsHint
      ? '<span class="dropzone__formats">' + escapeHtml(cfg.formatsHint) + '</span>'
      : '';
    var warning = cfg.showWarning
      ? '<span id="warning-' + id + '" class="upload-warning"></span>'
      : '';

    return (
      '<div class="upload-panel" data-upload-category="' + id + '">' +
        '<div class="upload-panel__header">' +
          '<img class="upload-panel__icon" src="' + escapeHtml(cfg.icon) + '" width="40" height="40" alt="">' +
          '<div class="upload-panel__text">' +
            '<span class="upload-panel__title">' + escapeHtml(cfg.title) + '</span>' +
            '<span class="upload-panel__hint">' + escapeHtml(cfg.hint) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="upload-panel__body">' +
          '<div class="dropzone" data-upload-trigger="' + id + '" role="button" tabindex="0">' +
            '<i class="fa-solid fa-cloud-arrow-up dropzone__icon" aria-hidden="true"></i>' +
            '<span class="dropzone__label">לחץ להעלאת קבצים' + formats + '</span>' +
          '</div>' +
          '<input type="file" id="input-' + id + '" multiple hidden accept="' + escapeHtml(cfg.accept || '') + '">' +
          warning +
          '<span id="uploaded-label-' + id + '" class="uploaded-label is-hidden">הועלו:</span>' +
          '<div id="filelist-' + id + '" class="flex-col gap-2"></div>' +
        '</div>' +
      '</div>'
    );
  }

  function defaultOnSelect(category, fileList) {
    if (typeof window.handleFileSelect === 'function') {
      window.handleFileSelect(category, fileList);
    }
  }

  function wirePanel(grid, cfg, onSelect) {
    var input = grid.querySelector('#input-' + cfg.id);
    var trigger = grid.querySelector('[data-upload-trigger="' + cfg.id + '"]');
    if (!input) return;

    function openPicker() {
      input.click();
    }

    if (trigger) {
      trigger.addEventListener('click', openPicker);
      trigger.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPicker();
        }
      });
    }

    input.addEventListener('change', function () {
      onSelect(cfg.id, input.files);
    });
  }

  function mountUploadGrid(el, options) {
    if (!el) return null;
    var opts = options || {};
    var panels = opts.panels || DEFAULT_UPLOAD_PANELS;
    var onSelect = opts.onSelect || defaultOnSelect;

    var grid = document.createElement('div');
    grid.className = 'upload-grid';
    grid.innerHTML = panels.map(renderPanel).join('');

    panels.forEach(function (cfg) {
      wirePanel(grid, cfg, onSelect);
    });

    el.replaceWith(grid);
    return grid;
  }

  function autoMount() {
    var el = document.getElementById('app-upload-grid');
    if (!el) return;
    mountUploadGrid(el);
  }

  window.DEFAULT_UPLOAD_PANELS = DEFAULT_UPLOAD_PANELS;
  window.mountUploadGrid = mountUploadGrid;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoMount);
  } else {
    autoMount();
  }
})();
