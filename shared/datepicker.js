/*!
 * VPDatePicker 1.0
 * Самостоятельный виджет выбора даты для формы поиска билетов «В Пути».
 * API: window.VPDatePicker.create(triggerEl, opts) -> handle
 *
 * opts = {
 *   value: '2026-11-27' | null,
 *   min: '2026-11-27' | null,
 *   max: '2027-02-28' | null,
 *   format: function (dateStr) { ... },   // по умолчанию «27 нояб, пт»
 *   onSelect: function (dateStr) {},
 *   onOpen: function () {},
 *   onClose: function () {}
 * }
 * handle = { get value(), setValue(dateStr|null), open(), close(), destroy(), trigger }
 *
 * Без зависимостей. ES2017. Даты внутри — локальные строки YYYY-MM-DD, без UTC.
 */
(function (global) {
  'use strict';

  var MONTHS = [
    'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
    'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'
  ];
  var MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'нояб', 'дек'];
  var WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
  var WEEKDAYS_FULL = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
  var MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  var ICON_PREV = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
    '<path d="M9.9 3.1 4.9 8l5 4.9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ICON_NEXT = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
    '<path d="M6.1 3.1 11.1 8l-5 4.9" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  var instanceSeq = 0;

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function toISO(y, m, d) {
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  function isLeapYear(y) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  }

  function daysInMonth(y, m) {
    if (m === 2 && isLeapYear(y)) return 29;
    return MONTH_DAYS[m - 1];
  }

  function parseISO(str) {
    if (typeof str !== 'string') return null;
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    if (!match) return null;
    var y = parseInt(match[1], 10);
    var m = parseInt(match[2], 10);
    var d = parseInt(match[3], 10);
    if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
    return { y: y, m: m, d: d };
  }

  function normalize(str) {
    var p = parseISO(str);
    return p ? toISO(p.y, p.m, p.d) : null;
  }

  function todayISO() {
    var now = new Date();
    return toISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }

  function addDays(iso, delta) {
    var p = parseISO(iso);
    var dt = new Date(p.y, p.m - 1, p.d + delta);
    return toISO(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }

  function addMonths(iso, delta) {
    var p = parseISO(iso);
    var total = p.y * 12 + (p.m - 1) + delta;
    var y = Math.floor(total / 12);
    var m = ((total % 12) + 12) % 12 + 1;
    return toISO(y, m, Math.min(p.d, daysInMonth(y, m)));
  }

  function weekdayIndex(iso) {
    var p = parseISO(iso);
    return (new Date(p.y, p.m - 1, p.d).getDay() + 6) % 7;
  }

  function mondayOf(iso) {
    return addDays(iso, -weekdayIndex(iso));
  }

  function formatDefault(iso) {
    var p = parseISO(iso);
    if (!p) return '';
    return p.d + ' ' + MONTHS_SHORT[p.m - 1] + ', ' + WEEKDAYS[weekdayIndex(iso)];
  }

  function monthTitle(y, m) {
    return MONTHS[m - 1] + ' ' + String(y);
  }

  function monthIndex(y, m) {
    return y * 12 + (m - 1);
  }

  function element(tag, className, attrs) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (attrs) {
      for (var key in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, key)) node.setAttribute(key, attrs[key]);
      }
    }
    return node;
  }

  function create(trigger, opts) {
    if (!trigger || trigger.nodeType !== 1) {
      throw new Error('VPDatePicker.create: trigger element is required');
    }
    opts = opts || {};

    var min = normalize(opts.min);
    var max = normalize(opts.max);
    if (min && max && min > max) {
      var swapTmp = min;
      min = max;
      max = swapTmp;
    }
    var minParts = min ? parseISO(min) : null;
    var maxParts = max ? parseISO(max) : null;
    var value = normalize(opts.value);
    var format = typeof opts.format === 'function' ? opts.format : formatDefault;
    var onSelect = typeof opts.onSelect === 'function' ? opts.onSelect : null;
    var onOpen = typeof opts.onOpen === 'function' ? opts.onOpen : null;
    var onClose = typeof opts.onClose === 'function' ? opts.onClose : null;

    var popoverId = 'dp-popover-' + (++instanceSeq);
    var isOpen = false;
    var destroyed = false;
    var root = null;
    var backdrop = null;
    var titleEl = null;
    var gridEl = null;
    var prevBtn = null;
    var nextBtn = null;
    var todayChip = null;
    var tomorrowChip = null;
    var viewYear = 0;
    var viewMonth = 1;
    var focusISO = null;
    var keyboardMode = false;

    var isNativeButton = /^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(trigger.tagName);
    var savedAttrs = {};

    function inRange(iso) {
      if (!iso) return false;
      if (min && iso < min) return false;
      if (max && iso > max) return false;
      return true;
    }

    function clampToRange(iso) {
      if (!iso) return iso;
      if (min && iso < min) return min;
      if (max && iso > max) return max;
      return iso;
    }

    function formatDate(iso) {
      try {
        var text = format(iso);
        if (typeof text === 'string' && text.length) return text;
      } catch (err) { /* некорректный format — используем формат по умолчанию */ }
      return formatDefault(iso);
    }

    function canShiftMonth(delta) {
      var target = monthIndex(viewYear, viewMonth) + delta;
      var low = minParts ? monthIndex(minParts.y, minParts.m) : -Infinity;
      var high = maxParts ? monthIndex(maxParts.y, maxParts.m) : Infinity;
      return target >= low && target <= high;
    }

    /* ---------- построение DOM ---------- */

    function build() {
      if (root) return;

      root = element('div', 'dp-popover', {
        id: popoverId,
        role: 'dialog',
        'aria-label': 'Выбор даты',
        'aria-modal': 'false'
      });

      var head = element('div', 'dp-head');
      titleEl = element('div', 'dp-month', { 'aria-live': 'polite' });
      var nav = element('div', 'dp-nav');

      prevBtn = element('button', 'dp-nav-btn', { type: 'button', 'aria-label': 'Предыдущий месяц' });
      prevBtn.innerHTML = ICON_PREV;
      nextBtn = element('button', 'dp-nav-btn', { type: 'button', 'aria-label': 'Следующий месяц' });
      nextBtn.innerHTML = ICON_NEXT;
      nav.appendChild(prevBtn);
      nav.appendChild(nextBtn);
      head.appendChild(titleEl);
      head.appendChild(nav);

      var weekdays = element('div', 'dp-weekdays', { 'aria-hidden': 'true' });
      for (var i = 0; i < 7; i++) {
        var wd = element('span', 'dp-weekday');
        wd.textContent = WEEKDAYS[i];
        weekdays.appendChild(wd);
      }

      gridEl = element('div', 'dp-grid', { role: 'grid', 'aria-label': 'Дни месяца' });

      var foot = element('div', 'dp-foot');
      todayChip = element('button', 'dp-chip', { type: 'button' });
      todayChip.textContent = 'Сегодня';
      tomorrowChip = element('button', 'dp-chip', { type: 'button' });
      tomorrowChip.textContent = 'Завтра';
      foot.appendChild(todayChip);
      foot.appendChild(tomorrowChip);

      root.appendChild(head);
      root.appendChild(weekdays);
      root.appendChild(gridEl);
      root.appendChild(foot);
      document.body.appendChild(root);

      prevBtn.addEventListener('click', function () { shiftMonth(-1); });
      nextBtn.addEventListener('click', function () { shiftMonth(1); });
      gridEl.addEventListener('click', onGridClick);
      todayChip.addEventListener('click', function () { selectQuick(todayISO()); });
      tomorrowChip.addEventListener('click', function () { selectQuick(addDays(todayISO(), 1)); });
    }

    /* ---------- рендер ---------- */

    function render() {
      if (!root) return;

      titleEl.textContent = monthTitle(viewYear, viewMonth);
      prevBtn.disabled = !canShiftMonth(-1);
      nextBtn.disabled = !canShiftMonth(1);

      var visibleToday = todayISO();
      var first = toISO(viewYear, viewMonth, 1);
      var gridStart = mondayOf(first);
      var viewKey = first.slice(0, 7);

      var fragment = document.createDocumentFragment();
      var row = null;
      for (var index = 0; index < 42; index++) {
        if (index % 7 === 0) {
          row = element('div', 'dp-week', { role: 'row' });
          fragment.appendChild(row);
        }
        var iso = addDays(gridStart, index);
        var parts = parseISO(iso);
        var wdIndex = (index % 7);
        var muted = iso.slice(0, 7) !== viewKey;
        var allowed = inRange(iso);
        var isToday = iso === visibleToday;
        var isSelected = iso === value;

        var day = element('button', 'dp-day', {
          type: 'button',
          role: 'gridcell',
          'data-date': iso,
          tabindex: '-1',
          'aria-selected': isSelected ? 'true' : 'false'
        });
        day.textContent = String(parts.d);

        if (muted) day.className += ' dp-day--muted';
        if (wdIndex >= 5) day.className += ' dp-day--weekend';
        if (isToday) {
          day.className += ' dp-day--today';
          day.setAttribute('aria-current', 'date');
        }
        if (isSelected) day.className += ' dp-day--selected';
        if (!allowed) {
          day.className += ' dp-day--disabled';
          day.disabled = true;
          day.setAttribute('aria-disabled', 'true');
        }
        if (iso === focusISO) {
          day.tabIndex = 0;
          day.setAttribute('data-focus', '1');
        }

        var label = formatDate(iso) + ', ' + WEEKDAYS_FULL[weekdayIndex(iso)];
        if (isToday) label += ', сегодня';
        day.setAttribute('aria-label', label);

        row.appendChild(day);
      }

      gridEl.innerHTML = '';
      gridEl.appendChild(fragment);

      var tomorrow = addDays(visibleToday, 1);
      todayChip.disabled = !inRange(visibleToday);
      todayChip.setAttribute('aria-disabled', todayChip.disabled ? 'true' : 'false');
      tomorrowChip.disabled = !inRange(tomorrow);
      tomorrowChip.setAttribute('aria-disabled', tomorrowChip.disabled ? 'true' : 'false');
    }

    function markKeyboardMode() {
      if (root) root.classList.add('dp-popover--keyboard');
    }

    function isMobileViewport() {
      var width = document.documentElement.clientWidth || window.innerWidth || 0;
      return width <= 560;
    }

    function removeBackdrop() {
      var node = backdrop;
      backdrop = null;
      if (node && node.parentNode) {
        window.setTimeout(function () {
          if (node.parentNode) node.parentNode.removeChild(node);
        }, 0);
      }
    }

    function syncBackdrop() {
      if (!isOpen || !isMobileViewport()) {
        removeBackdrop();
        return;
      }
      if (!backdrop) {
        backdrop = element('div', 'dp-backdrop');
        document.body.appendChild(backdrop);
      }
    }

    function focusDay() {
      if (!isOpen || !gridEl) return;
      var node = gridEl.querySelector('[data-focus="1"]');
      if (!node) return;
      try {
        node.focus({ preventScroll: true });
      } catch (err) {
        node.focus();
      }
    }

    /* ---------- навигация и выбор ---------- */

    function setViewToFocus() {
      var p = parseISO(focusISO);
      viewYear = p.y;
      viewMonth = p.m;
    }

    function shiftMonth(delta) {
      if (!canShiftMonth(delta)) return;
      var target = monthIndex(viewYear, viewMonth) + delta;
      viewYear = Math.floor(target / 12);
      viewMonth = ((target % 12) + 12) % 12 + 1;
      var focusParts = parseISO(focusISO);
      if (focusParts.y !== viewYear || focusParts.m !== viewMonth) {
        var candidate = toISO(viewYear, viewMonth, Math.min(focusParts.d, daysInMonth(viewYear, viewMonth)));
        focusISO = clampToRange(candidate);
      }
      render();
    }

    function pageMonth(delta) {
      var nextFocus = clampToRange(addMonths(focusISO, delta));
      if (nextFocus === focusISO) return;
      focusISO = nextFocus;
      setViewToFocus();
      render();
      focusDay();
    }

    function moveFocus(delta) {
      var next = clampToRange(addDays(focusISO, delta));
      if (next === focusISO) return;
      focusISO = next;
      setViewToFocus();
      render();
      focusDay();
    }

    function selectQuick(iso) {
      if (!inRange(iso)) return;
      selectDate(iso);
    }

    function selectDate(iso) {
      if (!inRange(iso)) return;
      value = iso;
      focusISO = iso;
      close(true);
      if (onSelect) onSelect(iso);
    }

    function selectFocused() {
      if (focusISO && inRange(focusISO)) selectDate(focusISO);
    }

    /* ---------- позиционирование ---------- */

    function position() {
      if (!isOpen || !root) return;
      var viewportWidth = document.documentElement.clientWidth || window.innerWidth || 0;
      var viewportHeight = document.documentElement.clientHeight || window.innerHeight || 0;
      var rect = trigger.getBoundingClientRect();
      var width = root.offsetWidth || 324;
      var height = root.offsetHeight || 400;
      var gap = 8;
      var edge = 12;
      var left;
      var top;

      if (viewportWidth <= 560) {
        left = Math.round((viewportWidth - width) / 2);
      } else {
        left = Math.round(rect.left);
      }
      left = Math.max(edge, Math.min(left, viewportWidth - width - edge));

      top = Math.round(rect.bottom + gap);
      if (top + height > viewportHeight - edge) {
        var above = Math.round(rect.top - gap - height);
        if (above >= edge) {
          top = above;
        } else {
          top = Math.max(edge, Math.min(Math.round((viewportHeight - height) / 2), viewportHeight - height - edge));
        }
      }

      root.style.left = left + 'px';
      root.style.top = top + 'px';
      syncBackdrop();
    }

    /* ---------- обработчики ---------- */

    function onGridClick(event) {
      var node = event.target;
      while (node && node !== gridEl && !(node.classList && node.classList.contains('dp-day'))) {
        node = node.parentNode;
      }
      if (!node || node === gridEl || node.disabled) return;
      selectDate(node.getAttribute('data-date'));
    }

    function onDocPointerDown(event) {
      if (!isOpen) return;
      var target = event.target;
      if (root && root.contains(target)) return;
      if (target === trigger || trigger.contains(target)) return;
      var focusable = null;
      if (target && typeof target.closest === 'function') {
        focusable = target.closest('a[href], button, input, select, textarea, summary, [tabindex]');
      }
      close(!focusable);
    }

    function onDocKeydown(event) {
      if (!isOpen) return;
      var key = event.key;
      if (key === 'Escape' || key === 'Esc') {
        event.preventDefault();
        close(true);
        return;
      }
      if (!root || !root.contains(event.target)) return;
      var isDay = event.target.classList && event.target.classList.contains('dp-day');
      var handled = true;

      markKeyboardMode();

      switch (key) {
        case 'ArrowLeft':
          moveFocus(-1);
          break;
        case 'ArrowRight':
          moveFocus(1);
          break;
        case 'ArrowUp':
          moveFocus(-7);
          break;
        case 'ArrowDown':
          moveFocus(7);
          break;
        case 'Home':
          moveFocus(-weekdayIndex(focusISO));
          break;
        case 'End':
          moveFocus(6 - weekdayIndex(focusISO));
          break;
        case 'PageUp':
          pageMonth(-1);
          break;
        case 'PageDown':
          pageMonth(1);
          break;
        case 'Enter':
        case ' ':
        case 'Spacebar':
          if (isDay) {
            selectFocused();
          } else {
            handled = false;
          }
          break;
        default:
          handled = false;
      }
      if (handled) event.preventDefault();
    }

    function onDocFocusIn(event) {
      if (!isOpen) return;
      var target = event.target;
      if (target === trigger || trigger.contains(target)) return;
      if (root && root.contains(target)) return;
      close(false);
    }

    function onTriggerClick() {
      if (destroyed) return;
      if (isOpen) {
        close(true);
      } else {
        open();
      }
    }

    function onTriggerPointerDown() {
      keyboardMode = false;
    }

    function onTriggerKeydown(event) {
      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
      keyboardMode = true;
      if (isNativeButton) return;
      event.preventDefault();
      onTriggerClick();
    }

    function bindGlobal() {
      document.addEventListener('pointerdown', onDocPointerDown, true);
      document.addEventListener('keydown', onDocKeydown, true);
      document.addEventListener('focusin', onDocFocusIn, true);
      window.addEventListener('resize', position, false);
      window.addEventListener('scroll', position, true);
    }

    function unbindGlobal() {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('keydown', onDocKeydown, true);
      document.removeEventListener('focusin', onDocFocusIn, true);
      window.removeEventListener('resize', position, false);
      window.removeEventListener('scroll', position, true);
    }

    function focusTrigger() {
      if (!trigger || typeof trigger.focus !== 'function') return;
      try {
        trigger.focus({ preventScroll: true });
      } catch (err) {
        trigger.focus();
      }
    }

    /* ---------- public ---------- */

    function open() {
      if (isOpen || destroyed) return;
      build();
      var anchor = clampToRange(value || todayISO());
      focusISO = anchor;
      setViewToFocus();
      isOpen = true;
      render();
      root.classList.add('dp-popover--open');
      if (keyboardMode) markKeyboardMode();
      position();
      bindGlobal();
      trigger.setAttribute('aria-expanded', 'true');
      focusDay();
      if (onOpen) onOpen();
    }

    function close(restoreFocus) {
      if (!isOpen) return;
      isOpen = false;
      keyboardMode = false;
      removeBackdrop();
      unbindGlobal();
      if (root) {
        root.classList.remove('dp-popover--open');
        root.classList.remove('dp-popover--keyboard');
      }
      trigger.setAttribute('aria-expanded', 'false');
      if (onClose) onClose();
      if (restoreFocus) {
        window.setTimeout(function () {
          if (!isOpen && !destroyed) focusTrigger();
        }, 0);
      }
    }

    function setValue(next) {
      if (destroyed) return;
      var normalized = normalize(next);
      if (normalized === null && next !== null && next !== undefined && next !== '') return;
      value = normalized;
      if (isOpen) {
        if (value) {
          focusISO = value;
          setViewToFocus();
        }
        render();
      }
    }

    function destroy() {
      if (destroyed) return;
      close(false);
      trigger.removeEventListener('click', onTriggerClick, false);
      trigger.removeEventListener('keydown', onTriggerKeydown, false);
      trigger.removeEventListener('pointerdown', onTriggerPointerDown, false);
      var attrs = ['aria-haspopup', 'aria-expanded', 'aria-controls', 'role', 'tabindex'];
      for (var i = 0; i < attrs.length; i++) {
        var name = attrs[i];
        if (savedAttrs[name] === null) {
          trigger.removeAttribute(name);
        } else {
          trigger.setAttribute(name, savedAttrs[name]);
        }
      }
      if (root && root.parentNode) root.parentNode.removeChild(root);
      root = null;
      backdrop = null;
      gridEl = null;
      titleEl = null;
      prevBtn = null;
      nextBtn = null;
      todayChip = null;
      tomorrowChip = null;
      destroyed = true;
    }

    /* ---------- инициализация триггера ---------- */

    var initAttrs = ['aria-haspopup', 'aria-expanded', 'aria-controls', 'role', 'tabindex'];
    for (var a = 0; a < initAttrs.length; a++) {
      savedAttrs[initAttrs[a]] = trigger.getAttribute(initAttrs[a]);
    }
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', popoverId);
    if (!isNativeButton) {
      if (!trigger.hasAttribute('role')) trigger.setAttribute('role', 'button');
      if (!trigger.hasAttribute('tabindex')) trigger.setAttribute('tabindex', '0');
    }
    trigger.addEventListener('click', onTriggerClick);
    trigger.addEventListener('keydown', onTriggerKeydown);
    trigger.addEventListener('pointerdown', onTriggerPointerDown);

    return {
      get value() {
        return value;
      },
      setValue: setValue,
      open: open,
      close: function () { close(true); },
      destroy: destroy,
      trigger: trigger
    };
  }

  global.VPDatePicker = {
    create: create
  };
}(typeof window !== 'undefined' ? window : this));
