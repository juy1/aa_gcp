// Reusable Tom Select wrapper for Audit Assistant.
// Requires: components/tom-select/tom-select.complete.min.js (global TomSelect)
//
// Multi: search stays in the control; chosen chips render under the field (mockup).
// select-all + one-line "..." overflow unchanged.
(function (global) {
  var SELECT_ALL = '__ALL__';

  function $(sel, root) {
    if (typeof sel !== 'string') return sel;
    return (root || document).querySelector(sel);
  }

  function asArray(v) {
    if (v == null || v === '') return [];
    return Array.isArray(v) ? v : [v];
  }

  function withSelectAll(options, label) {
    return [{ value: SELECT_ALL, text: label || 'בחר הכל' }].concat(options || []);
  }

  function realOptionValues(ts) {
    return Object.keys(ts.options).filter(function (v) {
      return v !== SELECT_ALL;
    });
  }

  function buildRender(cfg) {
    var showKeyAndText = !!cfg.showKeyAndText;
    return {
      no_results: function (data, escape) {
        return (
          '<div class="no-results">לא נמצאו תוצאות עבור "' +
          escape(data.input) +
          '"</div>'
        );
      },
      option: function (data, escape) {
        if (data.value === SELECT_ALL) {
          return '<div class="option select-all-option">' + escape(data.text) + '</div>';
        }
        if (showKeyAndText) {
          return (
            '<div class="option">' +
            '<span class="opt-key">' +
            escape(data.value) +
            '</span>' +
            '<span class="opt-text">' +
            escape(data.text) +
            '</span>' +
            '</div>'
          );
        }
        return '<div class="option">' + escape(data.text) + '</div>';
      },
      item: function (data, escape) {
        // Multi chips are rendered externally; keep a minimal item for Tom Select state.
        if (data.value === SELECT_ALL) {
          return '<div>' + escape(data.text) + '</div>';
        }
        if (showKeyAndText) {
          return (
            '<div>' +
            escape(data.value) +
            ' ' +
            escape(data.text) +
            '</div>'
          );
        }
        return '<div>' + escape(data.text) + '</div>';
      },
    };
  }

  function mount(elOrSelector, config) {
    if (typeof TomSelect === 'undefined') {
      throw new Error('AaSelect: TomSelect is not loaded');
    }
    var cfg = config || {};
    var el = $(elOrSelector);
    if (!el) throw new Error('AaSelect: element not found');

    var multiple = cfg.multiple !== false && el.multiple;
    if (cfg.multiple === false) {
      el.multiple = false;
      multiple = false;
    } else if (cfg.multiple === true) {
      el.multiple = true;
      multiple = true;
    }

    var useSelectAll = !!(cfg.selectAll && multiple);
    var selectAllLabel = cfg.selectAllLabel || 'בחר הכל';
    var options = cfg.options || [];
    if (useSelectAll) {
      options = withSelectAll(options, selectAllLabel);
    }

    // Multi chips are external — no in-control remove_button. Single: no clear/X.
    var plugins = [];
    var applying = false;
    var chipsEl = null;

    var ts = new TomSelect(el, {
      options: options,
      valueField: 'value',
      labelField: 'text',
      searchField: cfg.searchField || ['text', 'value'],
      create: false,
      hideSelected: false,
      maxOptions: null,
      maxItems: multiple ? null : 1,
      placeholder: cfg.placeholder || '',
      plugins: plugins,
      sortField: [{ field: '$order' }, { field: '$score' }],
      render: buildRender(cfg),
    });

    ts.wrapper.classList.add('aa-ts');
    if (multiple) ts.wrapper.classList.add('aa-ts--multi');
    else ts.wrapper.classList.add('aa-ts--single');
    if (cfg.wrapperClass) ts.wrapper.classList.add(cfg.wrapperClass);

    function isSelectAllMode() {
      if (!useSelectAll) return false;
      var v = asArray(ts.getValue());
      return v.length === 1 && v[0] === SELECT_ALL;
    }

    function allRealSelected(values) {
      var real = realOptionValues(ts);
      if (!real.length) return false;
      var set = {};
      asArray(values).forEach(function (v) {
        if (v !== SELECT_ALL) set[v] = true;
      });
      return real.every(function (v) {
        return !!set[v];
      });
    }

    function syncAllClass() {
      ts.wrapper.classList.toggle('aa-ts--all', isSelectAllMode());
    }

    function chipLabel(value) {
      if (value === SELECT_ALL) return selectAllLabel;
      var opt = ts.options[value];
      if (!opt) return String(value);
      if (cfg.showKeyAndText) return value + ' ' + (opt.text || '');
      return opt.text || String(value);
    }

    /** Wrap .aa-select-row (or the TS wrapper) so chips sit under the whole control row. */
    function ensureChipsHost() {
      if (chipsEl && chipsEl.isConnected) return chipsEl;

      var wrap = ts.wrapper;
      var row = wrap.parentElement;
      var shellParent = row && row.classList.contains('aa-select-row') ? row : wrap;
      var shell = shellParent.parentElement;

      if (!shell || !shell.classList.contains('aa-ts-field')) {
        shell = document.createElement('div');
        shell.className = 'aa-ts-field';
        shellParent.parentNode.insertBefore(shell, shellParent);
        shell.appendChild(shellParent);
      }

      chipsEl = shell.querySelector(':scope > .aa-ts-chips');
      if (!chipsEl) {
        chipsEl = document.createElement('div');
        chipsEl.className = 'aa-ts-chips';
        shell.appendChild(chipsEl);
      }
      return chipsEl;
    }

    function visibleChipValues() {
      if (isSelectAllMode()) return [SELECT_ALL];
      return asArray(ts.getValue()).filter(function (v) {
        return v !== SELECT_ALL;
      });
    }

    function removeChipValue(value) {
      if (value === SELECT_ALL) {
        applying = true;
        ts.clear(false);
        applying = false;
        syncAllClass();
        renderExternalChips();
        return;
      }

      var next;
      if (isSelectAllMode()) {
        next = realOptionValues(ts).filter(function (v) {
          return v !== value;
        });
      } else {
        next = asArray(ts.getValue()).filter(function (v) {
          return v !== SELECT_ALL && v !== value;
        });
      }

      applying = true;
      if (useSelectAll && allRealSelected(next)) {
        ts.setValue([SELECT_ALL], false);
      } else {
        ts.setValue(next, false);
      }
      applying = false;
      syncAllClass();
      renderExternalChips();
    }

    function applyOverflow(row) {
      var items = Array.prototype.slice.call(
        row.querySelectorAll('.aa-ts-chip:not(.aa-ts-more)')
      );
      items.forEach(function (node) {
        node.style.display = '';
        node.classList.remove('aa-ts-item-hidden');
      });

      var oldMore = row.querySelector('.aa-ts-more');
      if (oldMore) oldMore.remove();

      if (isSelectAllMode() || items.length <= 1) return;

      var max = row.clientWidth;
      if (max <= 0) return;

      var i = items.length - 1;
      while (i >= 1 && row.scrollWidth > max + 1) {
        items[i].style.display = 'none';
        items[i].classList.add('aa-ts-item-hidden');
        i--;
      }

      var anyHidden = items.some(function (n) {
        return n.classList.contains('aa-ts-item-hidden');
      });
      if (!anyHidden) return;

      var more = document.createElement('div');
      more.className = 'aa-ts-chip aa-ts-more';
      more.textContent = '...';
      more.setAttribute('aria-hidden', 'true');
      row.appendChild(more);

      i = items.length - 1;
      while (i >= 1 && row.scrollWidth > max + 1) {
        if (items[i].classList.contains('aa-ts-item-hidden')) {
          i--;
          continue;
        }
        items[i].style.display = 'none';
        items[i].classList.add('aa-ts-item-hidden');
        i--;
      }
    }

    function renderExternalChips() {
      if (!multiple) {
        syncAllClass();
        return;
      }

      var row = ensureChipsHost();
      row.innerHTML = '';

      visibleChipValues().forEach(function (value) {
        var chip = document.createElement('div');
        chip.className = 'aa-ts-chip';
        chip.dataset.value = value;

        var label = document.createElement('span');
        label.className = 'aa-ts-chip__label';
        label.textContent = chipLabel(value);

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'aa-ts-chip__remove';
        btn.setAttribute('aria-label', 'הסר');
        btn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          removeChipValue(value);
        });

        // RTL flex: label first (right), X second (left of text) — matches mockup
        chip.appendChild(label);
        chip.appendChild(btn);
        row.appendChild(chip);
      });

      syncAllClass();
      applyOverflow(row);
    }

    function scheduleChips() {
      requestAnimationFrame(function () {
        requestAnimationFrame(renderExternalChips);
      });
    }

    function collapseOrExpandAfterChange() {
      if (!useSelectAll || applying) return;
      var cur = asArray(ts.getValue());
      if (cur.indexOf(SELECT_ALL) !== -1 && cur.length > 1) return;
      if (cur.indexOf(SELECT_ALL) === -1 && allRealSelected(cur)) {
        applying = true;
        ts.setValue([SELECT_ALL], true);
        applying = false;
      }
      syncAllClass();
      scheduleChips();
    }

    if (useSelectAll) {
      ts.on('item_add', function (value) {
        if (applying) return;

        if (value === SELECT_ALL) {
          applying = true;
          ts.setValue([SELECT_ALL], true);
          applying = false;
          syncAllClass();
          scheduleChips();
          return;
        }

        var cur = asArray(ts.getValue());
        if (cur.indexOf(SELECT_ALL) !== -1) {
          applying = true;
          var next = realOptionValues(ts).filter(function (v) {
            return v !== value;
          });
          ts.setValue(next, true);
          applying = false;
          syncAllClass();
          scheduleChips();
          return;
        }

        collapseOrExpandAfterChange();
      });

      ts.on('item_remove', function () {
        if (applying) return;
        syncAllClass();
        scheduleChips();
      });

      // Click "כל השנים" / "כל המשרדים" again while all-selected → clear all
      ts.on('dropdown_open', function () {
        if (ts.dropdown && ts.dropdown._aaSelectAllToggleBound) return;
        if (!ts.dropdown) return;
        ts.dropdown._aaSelectAllToggleBound = true;
        ts.dropdown.addEventListener(
          'click',
          function (e) {
            var node = e.target.closest('[data-value]');
            if (!node || node.getAttribute('data-value') !== SELECT_ALL) return;
            if (!isSelectAllMode()) return;
            e.preventDefault();
            e.stopPropagation();
            applying = true;
            ts.clear(false);
            applying = false;
            syncAllClass();
            scheduleChips();
          },
          true
        );
      });
    }

    ts.on('change', function () {
      if (!applying) collapseOrExpandAfterChange();
      else {
        syncAllClass();
        scheduleChips();
      }
      if (typeof cfg.onChange === 'function') {
        cfg.onChange(getValues());
      }
    });

    ts.on('dropdown_open', scheduleChips);
    ts.on('dropdown_close', scheduleChips);
    window.addEventListener('resize', scheduleChips);

    var addBtn = cfg.addButton ? $(cfg.addButton) : null;
    if (addBtn) {
      addBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        ts.open();
        ts.focus();
      });
    }

    function getValues() {
      var v = ts.getValue();
      if (!multiple) {
        return v && v !== SELECT_ALL ? v : null;
      }
      var arr = asArray(v);
      if (useSelectAll && arr.length === 1 && arr[0] === SELECT_ALL) {
        return realOptionValues(ts);
      }
      return arr.filter(function (x) {
        return x !== SELECT_ALL;
      });
    }

    function setValues(values, silent) {
      if (!multiple) {
        ts.setValue(values == null || values === '' ? '' : values, !!silent);
        return;
      }
      var arr = asArray(values).filter(function (x) {
        return x !== SELECT_ALL;
      });
      applying = true;
      if (useSelectAll && allRealSelected(arr)) {
        ts.setValue([SELECT_ALL], !!silent);
      } else {
        ts.setValue(arr, !!silent);
      }
      applying = false;
      syncAllClass();
      scheduleChips();
    }

    function selectAll(silent) {
      if (!multiple) return;
      applying = true;
      if (useSelectAll) {
        ts.setValue([SELECT_ALL], !!silent);
      } else {
        ts.setValue(realOptionValues(ts), !!silent);
      }
      applying = false;
      syncAllClass();
      scheduleChips();
    }

    function clear(silent) {
      applying = true;
      ts.clear(!!silent);
      applying = false;
      syncAllClass();
      scheduleChips();
    }

    if (cfg.selectAllDefault && multiple) {
      selectAll(true);
    } else {
      syncAllClass();
      scheduleChips();
    }

    return {
      getValues: getValues,
      setValues: setValues,
      selectAll: selectAll,
      clear: clear,
      open: function () {
        ts.open();
        ts.focus();
      },
      destroy: function () {
        window.removeEventListener('resize', scheduleChips);
        var shell = ts.wrapper.closest('.aa-ts-field');
        ts.destroy();
        if (shell) {
          var chips = shell.querySelector('.aa-ts-chips');
          if (chips) chips.remove();
        }
      },
      tom: ts,
    };
  }

  function lastNYears(n) {
    var count = n || 4;
    var y = new Date().getFullYear();
    var out = [];
    for (var i = 0; i < count; i++) {
      var v = String(y - i);
      out.push({ value: v, text: v });
    }
    return out;
  }

  global.AaSelect = {
    SELECT_ALL: SELECT_ALL,
    mount: mount,
    lastNYears: lastNYears,
  };
})(window);
