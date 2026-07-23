// Shared app header — used on every screen.
// Mount: <div id="app-header"></div>  (optional data-user-name, data-user-role, data-avatar)
(function () {
  const DEFAULTS = {
    userName: 'חגית כפתורי',
    userRole: 'מנהל מערכת',
    avatar: 'חכ',
    brandTitle: 'עוזר חכם לחטיבת הביקורת',
    brandSubtitle: 'חטיבת הביקורת',
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function mountHeader(el, options) {
    if (!el) return;
    const o = Object.assign({}, DEFAULTS, options || {});
    el.outerHTML =
      '<header class="header">' +
        '<div class="header__inner">' +
          '<div class="header__user">' +
            '<div class="flex-col">' +
              '<span class="header__user-name">' + escapeHtml(o.userName) + '</span>' +
              '<span class="header__user-role">' + escapeHtml(o.userRole) + '</span>' +
            '</div>' +
            '<div class="header__avatar">' + escapeHtml(o.avatar) + '</div>' +
          '</div>' +
          '<div class="header__user">' +
            '<div class="header__bot-icon"><i class="fa-solid fa-robot" style="color:#fff"></i></div>' +
            '<div class="flex-col text-right">' +
              '<span class="header__brand-title">' + escapeHtml(o.brandTitle) + '</span>' +
              '<span class="header__brand-subtitle">' + escapeHtml(o.brandSubtitle) + '</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</header>';
  }

  function autoMount() {
    const el = document.getElementById('app-header');
    if (!el) return;
    const opts = {};
    const userName = el.getAttribute('data-user-name');
    const userRole = el.getAttribute('data-user-role');
    const avatar = el.getAttribute('data-avatar');
    const brandTitle = el.getAttribute('data-brand-title');
    const brandSubtitle = el.getAttribute('data-brand-subtitle');
    if (userName) opts.userName = userName;
    if (userRole) opts.userRole = userRole;
    if (avatar) opts.avatar = avatar;
    if (brandTitle) opts.brandTitle = brandTitle;
    if (brandSubtitle) opts.brandSubtitle = brandSubtitle;
    mountHeader(el, opts);
  }

  window.mountHeader = mountHeader;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoMount);
  } else {
    autoMount();
  }
})();
