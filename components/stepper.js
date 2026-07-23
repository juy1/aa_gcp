// Shared wizard stepper — used on upload / processing / outputs screens.
// Mount: <div id="app-stepper" data-active-step="1"></div>
// activeStep: 1 = העלאת נתונים, 2 = עיבוד וניתוח, 3 = תוצרי ביקורת
//
// Under dir=rtl, DOM order [1, 2, 3] places step 1 on the right (Figma).
(function () {
  const STEPS = [
    { n: 1, label: 'העלאת נתונים' },
    { n: 2, label: 'עיבוד וניתוח' },
    { n: 3, label: 'תוצרי ביקורת' },
  ];

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function mountStepper(el, options) {
    if (!el) return;
    const activeStep = Number((options && options.activeStep) || 1);
    const parts = [];
    STEPS.forEach(function (step, i) {
      if (i > 0) {
        parts.push(
          '<i class="fa-solid fa-chevron-left stepper__sep" aria-hidden="true"></i>'
        );
      }
      const cls = step.n === activeStep ? 'step step--active' : 'step step--inactive';
      parts.push(
        '<div class="' + cls + '">' +
          '<span class="step__number">' + step.n + '</span>' +
          '<span>' + escapeHtml(step.label) + '</span>' +
        '</div>'
      );
    });
    el.outerHTML = '<div class="stepper">' + parts.join('') + '</div>';
  }

  function autoMount() {
    const el = document.getElementById('app-stepper');
    if (!el) return;
    mountStepper(el, {
      activeStep: el.getAttribute('data-active-step') || 1,
    });
  }

  window.mountStepper = mountStepper;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoMount);
  } else {
    autoMount();
  }
})();
