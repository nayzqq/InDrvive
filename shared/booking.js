/* =====================================================================
   «В Пути» — экран покупки билетов
   Центрированный поиск в стиле РЖД, дата сразу показывает поезда,
   выбор поезда открывает схему вагона (shared/seatmap.js).
   Публикует window.BookingUI.
   ===================================================================== */
(function (global) {
'use strict';

var T = global.TrainData;

/* ---------- вспомогательное ---------- */
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function svgIcon(name) {
  var icons = {
    swap: '<path d="M3 5.4h9.2L9.8 3M13 10.6H3.8L6.2 13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
    chev: '<path d="M3 5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    search: '<circle cx="7" cy="7" r="4.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.2 10.2L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    arrow: '<path d="M3 8h9M8.5 4.5L12.5 8l-4 3.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'
  };
  return '<svg viewBox="0 0 16 16" aria-hidden="true">' + (icons[name] || '') + '</svg>';
}
function pluralRu(n, forms) { return T.plural(n, forms); }
function cheapOffer(train) {
  var best = null;
  (train.offers || []).forEach(function (o) { if (o.freeCount > 0 && (!best || o.priceFrom < best.priceFrom)) best = o; });
  return best || (train.offers || [])[0] || null;
}
function trainStops(train) {
  var seen = {}, list = [];
  var add = function (name) { if (name && !seen[name] && name !== train.from && name !== train.to) { seen[name] = 1; list.push(name); } };
  (train.legs || []).forEach(function (leg) { (leg.stops || []).forEach(function (st) { add(st.name); }); });
  return list;
}

/* ---------- состояние ---------- */
var state = {
  from: null, to: null,
  date: null, returnDate: null,
  passengers: 1,
  activeTab: 'out',
  sort: 'time',
  filter: 'all',
  rideActive: false,
  loading: false,
  hadResults: false,
  lastLoaded: null,
  incoming: false
};
var deps = {};
var refs = {};
var pickers = { out: null, back: null };
var loadToken = 0;
var eggSet = new Set();
var storageKey = 'vp_booking_v1';
var eggsKey = 'vp_eggs_v1';

/* ---------- тосты ---------- */
function toast(text, icon, kind) {
  if (!refs.toasts) return;
  var el = document.createElement('div');
  el.className = 'bk-toast' + (kind ? ' bk-toast-' + kind : '');
  el.innerHTML = (icon ? '<span class="bk-toast-ic">' + icon + '</span>' : '') + '<span>' + esc(text) + '</span>';
  refs.toasts.appendChild(el);
  setTimeout(function () { el.classList.add('is-out'); setTimeout(function () { el.remove(); }, 260); }, 3600);
}

/* ---------- localStorage ---------- */
function saveState() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      from: state.from, to: state.to, date: state.date, returnDate: state.returnDate,
      passengers: state.passengers, activeTab: state.activeTab, sort: state.sort, filter: state.filter
    }));
  } catch (e) {}
}
function loadPersisted() {
  try {
    var raw = localStorage.getItem(storageKey);
    if (!raw) return false;
    var s = JSON.parse(raw);
    if (s.from && T.getCity(s.from)) state.from = s.from;
    if (s.to && T.getCity(s.to)) state.to = s.to;
    var today = T.todayISO();
    if (s.date && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && s.date >= today) state.date = s.date;
    if (s.returnDate && /^\d{4}-\d{2}-\d{2}$/.test(s.returnDate) && s.returnDate >= (state.date || today)) state.returnDate = s.returnDate;
    if (s.passengers >= 1 && s.passengers <= 4) state.passengers = s.passengers;
    if (['out', 'back'].indexOf(s.activeTab) >= 0) state.activeTab = s.activeTab;
    if (s.sort === 'price') state.sort = 'price';
    if (['all', 'platzkart', 'coupe'].indexOf(s.filter) >= 0) state.filter = s.filter;
    return true;
  } catch (e) { return false; }
}
function loadEggs() {
  try { (JSON.parse(localStorage.getItem(eggsKey) || '[]') || []).forEach(function (c) { eggSet.add(c); }); } catch (e) {}
}
function saveEggs() {
  try { localStorage.setItem(eggsKey, JSON.stringify(Array.from(eggSet))); } catch (e) {}
}

/* ---------- дата-пикеры ---------- */
function fmtDate(d) { return d ? T.fmtDateShort(d) : ''; }
function createPicker(kind, trigger) {
  var isBack = kind === 'back';
  var opts = {
    value: isBack ? state.returnDate : state.date,
    min: T.todayISO(),
    max: T.addDays(T.todayISO(), 120),
    format: function (d) { return T.fmtDateShort(d); },
    onSelect: function (d) { onDatePicked(kind, d); }
  };
  if (global.VPDatePicker && typeof global.VPDatePicker.create === 'function') {
    return global.VPDatePicker.create(trigger, opts);
  }
  return fallbackPicker(trigger, opts);
}
function fallbackPicker(trigger, opts) {
  var value = opts.value || null;
  var pop = null;
  function close() { if (pop) { pop.remove(); pop = null; document.removeEventListener('pointerdown', outside, true); } }
  function outside(e) { if (pop && !pop.contains(e.target) && !trigger.contains(e.target)) close(); }
  function open() {
    close();
    pop = document.createElement('div');
    pop.style.cssText = 'position:fixed;z-index:300;background:#fff;border:1px solid #e1e6ee;border-radius:14px;box-shadow:0 18px 50px rgba(27,39,58,.18);padding:12px';
    var inp = document.createElement('input');
    inp.type = 'date'; inp.min = opts.min; inp.max = opts.max; inp.value = value || opts.min;
    inp.style.cssText = 'font:inherit;font-size:14px;padding:8px 10px;border:1px solid #d8dee8;border-radius:8px;outline:none';
    pop.appendChild(inp);
    var r = trigger.getBoundingClientRect();
    pop.style.left = Math.max(12, r.left) + 'px';
    pop.style.top = (r.bottom + 8) + 'px';
    document.body.appendChild(pop);
    inp.focus();
    inp.addEventListener('change', function () {
      value = inp.value; close();
      if (opts.onSelect) opts.onSelect(value);
    });
    setTimeout(function () { document.addEventListener('pointerdown', outside, true); }, 0);
  }
  trigger.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); open(); });
  return {
    get value() { return value; },
    setValue: function (v) { value = v; },
    open: open, close: close, destroy: close,
    trigger: trigger
  };
}
function onDatePicked(kind, d) {
  if (!d) return;
  if (kind === 'back') {
    state.returnDate = d;
    if (state.returnDate < state.date) toast('Дата обратно раньше даты туда — поправьте, пожалуйста.', '⚠️');
    renderDates();
    saveState();
    if (state.activeTab === 'back' && citiesReady()) loadResults(true);
    return;
  }
  var hadResults = state.hadResults;
  state.date = d;
  if (state.returnDate && state.returnDate < d) { state.returnDate = null; if (pickers.back) pickers.back.setValue(null); }
  if (state.activeTab === 'back') state.activeTab = 'out';
  renderDates();
  saveState();
  if (citiesReady()) loadResults(true);
  else if (!hadResults) { hint('Теперь выберите откуда и куда — поезда появятся сразу', 'is-soft'); openMenu('from'); }
}

/* ---------- города / пассажиры ---------- */
function citiesReady() { return !!(state.from && state.to && state.from !== state.to); }
function cityName(id) { var c = id && T.getCity(id); return c ? c.name : ''; }
function fillCityMenu(kind) {
  var menu = kind === 'from' ? refs.fromMenu : refs.toMenu;
  var search = menu.querySelector('input');
  var list = menu.querySelector('.bk-menu-list');
  var cur = kind === 'from' ? state.from : state.to;
  var other = kind === 'from' ? state.to : state.from;
  function render(q) {
    q = (q || '').toLowerCase().trim();
    var items = T.CITY_LIST.filter(function (c) {
      return !q || c.name.toLowerCase().indexOf(q) >= 0 || (c.region || '').toLowerCase().indexOf(q) >= 0;
    });
    list.innerHTML = items.map(function (c) {
      return '<button type="button" class="bk-menu-item' + (c.id === cur ? ' is-cur' : '') + '" data-city="' + c.id + '"><b>' + esc(c.name) + '</b><span>' + esc(c.region || '') + '</span></button>';
    }).join('') || '<div class="bk-menu-empty">Ничего не нашлось</div>';
    Array.prototype.forEach.call(list.querySelectorAll('[data-city]'), function (b) {
      b.addEventListener('click', function () { pickCity(kind, b.getAttribute('data-city')); });
    });
    // запомнить, какой город уже выбран в другой строке (для подсказки)
    Array.prototype.forEach.call(list.querySelectorAll('.bk-menu-item'), function (b) {
      if (b.getAttribute('data-city') === other) b.title = 'Уже выбрано в другом поле';
    });
  }
  render(search.value);
  search.oninput = function () { render(search.value); };
}
function pickCity(kind, id) {
  if (!T.getCity(id)) return;
  if (kind === 'from') {
    if (id === state.to) state.to = state.from;
    state.from = id;
  } else {
    if (id === state.from) state.from = state.to;
    state.to = id;
  }
  closeMenus();
  renderCities();
  saveState();
  if (state.date && citiesReady()) loadResults(state.hadResults ? false : true);
  else if (state.date && !citiesReady()) hint('Выберите второй город', 'is-soft');
  else if (!state.date) hint('Выберите дату — поезда появятся сразу', 'is-soft');
}
function renderCities() {
  [['from', refs.fromVal], ['to', refs.toVal]].forEach(function (pair) {
    var id = state[pair[0]], el = pair[1];
    if (id) { el.textContent = cityName(id); el.classList.remove('bk-placeholder'); }
    else { el.textContent = 'Город'; el.classList.add('bk-placeholder'); }
  });
  if (refs.fromField) refs.fromField.classList.toggle('is-filled', !!state.from);
  if (refs.toField) refs.toField.classList.toggle('is-filled', !!state.to);
}
function renderPassengers() {
  var n = state.passengers;
  refs.passVal.textContent = n + ' ' + pluralRu(n, ['пассажир', 'пассажира', 'пассажиров']);
  Array.prototype.forEach.call(refs.passMenu.querySelectorAll('[data-p]'), function (b) {
    b.classList.toggle('is-cur', +b.getAttribute('data-p') === n);
  });
}
function renderDates() {
  if (state.date) { refs.dateVal.textContent = fmtDate(state.date); refs.dateVal.classList.remove('bk-placeholder'); refs.dateClear.style.display = 'flex'; }
  else { refs.dateVal.textContent = 'Выберите дату'; refs.dateVal.classList.add('bk-placeholder'); refs.dateClear.style.display = 'none'; }
  if (state.returnDate) { refs.backVal.textContent = fmtDate(state.returnDate); refs.backVal.classList.remove('bk-placeholder'); refs.backClear.style.display = 'flex'; }
  else { refs.backVal.textContent = 'Без возврата'; refs.backVal.classList.add('bk-placeholder'); refs.backClear.style.display = 'none'; }
  refs.tabs.style.display = state.returnDate ? 'flex' : 'none';
  Array.prototype.forEach.call(refs.tabs.querySelectorAll('button'), function (b) {
    b.classList.toggle('on', b.getAttribute('data-tab') === state.activeTab);
  });
}

/* ---------- меню ---------- */
function openMenu(kind) {
  closeMenus();
  var menu = kind === 'from' ? refs.fromMenu : kind === 'to' ? refs.toMenu : refs.passMenu;
  if (!menu) return;
  menu.classList.add('is-open');
  var input = menu.querySelector('input');
  if (input) { input.value = ''; setTimeout(function () { try { input.focus(); } catch (e) {} }, 30); }
  if (kind === 'from' || kind === 'to') fillCityMenu(kind);
}
function closeMenus() {
  [refs.fromMenu, refs.toMenu, refs.passMenu].forEach(function (m) { if (m) m.classList.remove('is-open'); });
}
function menuOpen() { return [refs.fromMenu, refs.toMenu, refs.passMenu].some(function (m) { return m && m.classList.contains('is-open'); }); }

/* ---------- результаты ---------- */
function hint(text, cls) {
  if (!refs.hint) return;
  refs.hint.textContent = text || '';
  refs.hint.className = 'bk-hint' + (cls ? ' ' + cls : '');
}
function clearHint() { hint('', ''); }
function activeDate() { return state.activeTab === 'back' ? state.returnDate : state.date; }
function activeDirection() {
  var f = state.activeTab === 'back' ? state.to : state.from;
  var t = state.activeTab === 'back' ? state.from : state.to;
  return { from: f, to: t };
}
function loadResults(scroll) {
  if (!citiesReady()) { hint('Сначала выберите города', 'is-error'); return; }
  if (!state.date) { hint('Выберите дату — покажем поезда на этот день', 'is-soft'); return; }
  var dir = activeDirection();
  if (!dir.from || !dir.to || (state.activeTab === 'back' && !state.returnDate)) return;
  var date = activeDate();
  var info = T.getDirectionInfo(dir.from, dir.to);
  var token = ++loadToken;
  state.loading = true;
  clearHint();
  refs.results.classList.add('is-open');
  document.getElementById('bkRoot').classList.add('bk-has-results');
  loadLiveSchedule(dir, date, token);
  var listBox = refs.list;
  listBox.innerHTML = '<div class="bk-skel"><div class="bk-sk bk-sk-time"></div><div class="bk-sk bk-sk-info"></div><div class="bk-sk bk-sk-buy"></div></div>' +
    '<div class="bk-skel"><div class="bk-sk bk-sk-time"></div><div class="bk-sk bk-sk-info"></div><div class="bk-sk bk-sk-buy"></div></div>' +
    '<div class="bk-skel"><div class="bk-sk bk-sk-time"></div><div class="bk-sk bk-sk-info"></div><div class="bk-sk bk-sk-buy"></div></div>';
  refs.filters.innerHTML = '';
  setTimeout(function () {
    if (token !== loadToken) return;
    var trains = [];
    try { trains = T.getTrains(dir.from, dir.to, date) || []; } catch (e) { console.error(e); }
    state.loading = false;
    state.lastLoaded = { trains: trains, info: info, date: date, from: dir.from, to: dir.to };
    state.hadResults = true;
    renderResults(scroll);
    if (scroll) scrollToResults();
  }, 260);
}
async function loadLiveSchedule(dir, date, token) {
  var box = $('bkLiveSchedule');
  box.hidden = true;
  box.replaceChildren();
  try {
    var query = new URLSearchParams({ from: dir.from, to: dir.to, date: date });
    var response = await fetch('/api/schedule?' + query);
    if (!response.ok) throw new Error('Сервер расписания недоступен');
    var result = await response.json();
    if (token !== loadToken || activeDate() !== date) return;
    if (result.status === 'unsupported') return;
    if (result.status === 'unconfigured') {
      showLiveSchedule(box, '<p>Для живого расписания требуется подключение к Яндекс Расписаниям.</p>');
      return;
    }
    if (result.status !== 'ok') {
      var message = 'Яндекс Расписания временно недоступны.';
      var code = result.httpStatus;
      if (code === 401 || code === 403) {
        message = 'Яндекс Расписания отклонили запрос. Проверьте, что ключ активен и выдан для API Расписаний.';
      } else if (code === 400) {
        message = 'Яндекс Расписания отклонили запрос.';
      } else if (code === 429) {
        message = 'Яндекс Расписания ограничили частоту запросов. Попробуйте позже.';
      } else if (result.reason === 'network') {
        message = 'Сервер не смог соединиться с Яндекс Расписаниями. Проверьте доступ к api.rasp.yandex.net.';
      } else if (result.reason === 'response') {
        message = 'Яндекс Расписания вернули ответ без списка рейсов.';
      }
      var httpStatus = Number.isInteger(code) ? ' (HTTP ' + code + ')' : '';
      var detail = typeof result.detail === 'string' && result.detail ?
        '<p>' + esc(result.detail) + '</p>' : '';
      showLiveSchedule(box, '<p>' + esc(message + httpStatus) + '</p>' + detail);
      return;
    }
    var rides = [];
    var cards = (result.trains || []).map(function (run, index) {
      var nextDay = run.arrivalDays > 0 ? ' +' + run.arrivalDays + ' дн' : '';
      rides[index] = typeof deps.onStartScheduledRide === 'function' &&
        T.buildScheduledRide(run, dir.from, dir.to, date);
      var button = rides[index] ? '<button type="button" data-scheduled-ride="' + index + '">Посмотреть в 3D</button>' : '';
      return '<li><strong>' + esc(run.number) + ' · ' + esc(run.departure) + ' → ' +
        esc(run.arrival) + nextDay + '</strong><span>' + esc(run.departureStation) + ' → ' +
        esc(run.arrivalStation) + ' · ' + T.fmtDuration(run.duration) + '</span>' + button + '</li>';
    }).join('');
    var content = cards ? '<ul>' + cards + '</ul>' : '<p>На эту дату прямых поездов нет.</p>';
    if (rides.some(Boolean)) content += '<p>В 3D используется схема железнодорожного коридора.</p>';
    showLiveSchedule(box, content);
    box.querySelectorAll('[data-scheduled-ride]').forEach(function (button) {
      button.addEventListener('click', function () {
        hide();
        deps.onStartScheduledRide(rides[Number(button.dataset.scheduledRide)]);
      });
    });
  } catch (error) {
    if (token === loadToken && activeDate() === date && location.protocol !== 'file:') {
      showLiveSchedule(box, '<p>Не удалось получить расписание от сервера проекта. Проверьте, что запущена последняя версия server.py.</p>');
    }
  }
}

function showLiveSchedule(box, content) {
  box.innerHTML = '<h2>Расписание поездов</h2>' + content +
    '<a href="https://rasp.yandex.ru/" target="_blank" rel="noopener">Яндекс Расписания</a>';
  box.hidden = false;
}
function renderResultsHead() {
  var dir = activeDirection();
  var date = activeDate();
  refs.resTitle.textContent = 'Симулятор · ' + (date ? T.fmtDateShort(date) : '—');
  var n = 0, composite = 0;
  (state.lastLoaded && state.lastLoaded.trains || []).forEach(function (t) { n++; if (t.composite) composite++; });
  refs.resSub.innerHTML = esc(cityName(dir.from)) + ' → ' + esc(cityName(dir.to)) +
    (state.returnDate && state.activeTab === 'back' ? ' · обратно' : '');
  renderDates();
}
function renderFilters(trains) {
  var classes = { platzkart: 0, coupe: 0 };
  trains.forEach(function (t) { (t.classes || []).forEach(function (c) { classes[c] = (classes[c] || 0) + 1; }); });
  var html = '<button type="button" data-filter="all" class="' + (state.filter === 'all' ? 'on' : '') + '">Все поезда</button>';
  if (classes.platzkart) html += '<button type="button" data-filter="platzkart" class="' + (state.filter === 'platzkart' ? 'on' : '') + '">Плацкарт</button>';
  if (classes.coupe) html += '<button type="button" data-filter="coupe" class="' + (state.filter === 'coupe' ? 'on' : '') + '">Купе</button>';
  refs.filters.innerHTML = trains.length ? html : '';
  Array.prototype.forEach.call(refs.filters.querySelectorAll('[data-filter]'), function (b) {
    b.addEventListener('click', function () {
      state.filter = b.getAttribute('data-filter');
      saveState();
      renderResults(false);
    });
  });
}
function sortTrains(trains) {
  var copy = trains.slice();
  if (state.sort === 'price') {
    copy.sort(function (a, b) {
      var pa = cheapOffer(a), pb = cheapOffer(b);
      return (pa ? pa.priceFrom : 1e9) - (pb ? pb.priceFrom : 1e9);
    });
  } else {
    copy.sort(function (a, b) { return a.depAbs - b.depAbs; });
  }
  return copy;
}
function availableTrains() {
  if (!state.lastLoaded) return [];
  var trains = state.lastLoaded.trains;
  if (state.filter !== 'all') {
    trains = trains.filter(function (t) { return (t.classes || []).indexOf(state.filter) >= 0; });
  }
  return trains;
}
function renderResults(scroll) {
  var loaded = state.lastLoaded;
  if (!loaded) return;
  var trains = availableTrains();
  var dir = { from: loaded.from, to: loaded.to };
  var date = loaded.date;
  var all = loaded.trains;
  refs.resTitle.textContent = 'Симулятор · ' + T.fmtDateShort(date);
  refs.resSub.innerHTML = esc(cityName(dir.from)) + ' → ' + esc(cityName(dir.to)) +
    ' · ' + esc(T.fmtDateFull(date)) + ' · <b>' + all.length + '</b> ' + pluralRu(all.length, ['поезд', 'поезда', 'поездов']) +
    (all.some(function (t) { return t.composite; }) ? ' · есть составные маршруты' : '');
  renderFilters(all);
  refs.sortBox.innerHTML =
    '<button type="button" data-sort="time" class="' + (state.sort === 'time' ? 'on' : '') + '">По времени</button>' +
    '<button type="button" data-sort="price" class="' + (state.sort === 'price' ? 'on' : '') + '">По цене</button>';
  Array.prototype.forEach.call(refs.sortBox.querySelectorAll('[data-sort]'), function (b) {
    b.addEventListener('click', function () { state.sort = b.getAttribute('data-sort'); saveState(); renderResults(false); });
  });
  if (!all.length) {
    refs.list.innerHTML = emptyState('На эту дату поездов не нашлось', 'Попробуйте соседнюю дату или другое направление — расписание обновляется каждый день.', true);
    return;
  }
  if (!trains.length) {
    refs.list.innerHTML = emptyState('В этом классе нет поездов', 'Выберите другой класс или покажите все поезда.', false);
    return;
  }
  var sorted = sortTrains(trains);
  refs.list.innerHTML = '';
  sorted.forEach(function (train, i) {
    var card = buildTrainCard(train, i);
    refs.list.appendChild(card);
  });
  if (scroll) scrollToResults();
}
function emptyState(title, text, showReset) {
  return '<div class="bk-empty"><div class="bk-empty-ic">🚉</div><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' +
    (showReset ? '<div class="bk-empty-actions"><button type="button" data-act="neighbor">Соседняя дата</button></div>' : '') + '</div>';
}
function buildTrainCard(train, idx) {
  var card = document.createElement('article');
  card.className = 'bk-train';
  card.style.animationDelay = Math.min(idx * 25, 200) + 'ms';
  var dayBadge = train.dayOffset > 0 ? '<span class="bk-nextday">+' + train.dayOffset + ' дн</span>' : '';
  var offerList = (train.offers || []).slice().sort(function (a, b) { return a.priceFrom - b.priceFrom; });
  var offersHtml = offerList.map(function (o) {
    var cls = 'bk-offer' + (o.freeCount === 0 ? ' is-sold' : '');
    return '<button type="button" class="' + cls + '" data-cls="' + o.key + '"' + (o.freeCount === 0 ? ' disabled' : '') + '>' +
      '<span class="bk-offer-cls">' + esc(o.label) + '</span>' +
      '<span class="bk-offer-price">' + (o.freeCount === 0 ? 'нет мест' : 'от ' + T.money(o.priceFrom)) + '</span>' +
      (o.freeCount ? '<span class="bk-offer-left">' + o.freeCount + ' ' + pluralRu(o.freeCount, ['место', 'места', 'мест']) + '</span>' : '') +
      '</button>';
  }).join('');
  var tags = '';
  if (train.brand) tags += '<span class="bk-badge">' + esc(train.brand) + '</span>';
  if (train.composite) tags += '<span class="bk-badge bk-badge-comp">составной</span>';
  var stops = trainStops(train);
  var stopsHtml = stops.length ? '<div class="bk-stops">' + esc(stops.join(' · ')) + '</div>' : '';
  var legsHtml = '';
  var transferHtml = '';
  if (train.composite) {
    legsHtml = '<div class="bk-legs">' + train.legs.map(function (leg) {
      return '<div class="bk-leg"><span class="bk-leg-num">' + esc(leg.number) + '</span><span>' + esc(leg.from) + '</span><span class="bk-leg-t">' + T.fmtTime(leg.depAbs) + ' → ' + T.fmtTime(leg.arrAbs) + '</span><span>' + esc(leg.to) + '</span></div>';
    }).join('') + '</div>';
    var t0 = train.transfers && train.transfers[0];
    if (t0) transferHtml = '<div class="bk-transfer">🔁 пересадка в ' + esc(t0.cityName) + ' · ' + T.fmtDuration(t0.waitMin) + '</div>';
  }
  var firstClass = state.filter !== 'all' ? state.filter : null;
  card.innerHTML =
    '<div class="bk-train-main">' +
      '<div class="bk-time">' +
        '<div class="bk-time-row"><span class="bk-dep">' + T.fmtTime(train.depMin) + '</span></div>' +
        '<div class="bk-durline"><span class="bk-bar"></span><span>' + T.fmtDuration(train.dur) + '</span></div>' +
        '<div class="bk-time-row"><span class="bk-arr">' + T.fmtTime(train.arrAbs) + '</span>' + dayBadge + '</div>' +
      '</div>' +
      '<div class="bk-train-info">' +
        '<div class="bk-num">' + esc(train.number) + ' <span class="bk-num-name">«' + esc(train.name) + '»</span>' + tags + '</div>' +
        '<div class="bk-route-line"><b>' + esc(train.from) + '</b><span class="bk-dot"></span><b>' + esc(train.to) + '</b></div>' +
        stopsHtml + legsHtml + transferHtml +
      '</div>' +
      '<div class="bk-offers">' + offersHtml + '</div>' +
      '<button type="button" class="bk-arrow" aria-label="Выбрать поезд">' + svgIcon('arrow') + '</button>' +
    '</div>';
  var openDefault = function () {
    var offer = firstClass ? train.offers.filter(function (o) { return o.key === firstClass && o.freeCount > 0; })[0] : null;
    offer = offer || cheapOffer(train);
    if (offer) openSeats(train, offer);
  };
  card.addEventListener('click', function (e) {
    if (e.target.closest('.bk-offer') || e.target.closest('.bk-arrow')) return;
    openDefault();
  });
  card.querySelector('.bk-arrow').addEventListener('click', function (e) { e.stopPropagation(); openDefault(); });
  Array.prototype.forEach.call(card.querySelectorAll('.bk-offer'), function (b) {
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      var key = b.getAttribute('data-cls');
      var offer = train.offers.filter(function (o) { return o.key === key; })[0];
      if (offer) openSeats(train, offer);
    });
  });
  return card;
}

/* ---------- схема вагона ---------- */
function openSeats(train, offer) {
  if (!global.SeatMap) { toast('Схема вагона ещё не загрузилась', '⚠️'); return; }
  if (!offer) return;
  var cars;
  try { cars = T.getCars(train, offer.key); } catch (e) { console.error(e); toast('Не удалось построить схему вагона', '⚠️'); return; }
  var freeCar = cars.filter(function (c) { return c.freeCount > 0; })[0] || cars[0];
  var date = activeDate();
  var trainMeta = {
    uid: train.uid,
    number: train.number,
    name: train.name,
    from: train.from,
    to: train.to,
    dateLabel: T.fmtDateShort(date),
    classLabel: offer.label,
    note: train.note,
    cars: cars
  };
  global.SeatMap.open({
    train: trainMeta,
    carNo: freeCar ? freeCar.no : null,
    seatNo: null,
    passengers: state.passengers,
    foundEggs: eggSet.size,
    onConfirm: function (sel) { onSeatConfirmed(train, offer, sel, date); },
    onClose: function () {}
  });
}
function registerEgg(egg) {
  if (!egg || !egg.code) return false;
  if (eggSet.has(egg.code)) return false;
  eggSet.add(egg.code);
  saveEggs();
  return true;
}
function onSeatConfirmed(train, offer, sel, date) {
  if (!sel || !sel.seat) return;
  if (sel.seat.egg && registerEgg(sel.seat.egg)) {
    toast(sel.seat.egg.title + ': ' + sel.seat.egg.text, sel.seat.egg.icon, 'egg');
  }
  var payload = {
    train: train,
    offer: offer,
    classKey: offer.key,
    carNo: sel.carNo,
    seatNo: sel.seatNo,
    seat: sel.seat,
    passengers: state.passengers,
    total: Math.round((sel.total || sel.seat.price * state.passengers)),
    date: date,
    direction: state.activeTab,
    egg: sel.seat.egg || null
  };
  saveState();
  hide();
  if (typeof deps.onStartRide === 'function') {
    try { deps.onStartRide(payload); } catch (e) { console.error(e); toast('Не удалось начать поездку', '⚠️'); open(); }
  }
}

/* ---------- прокрутка / отображение ---------- */
function syncRideBack() {
  if (refs.rideBack) refs.rideBack.style.display = state.rideActive ? 'inline-flex' : 'none';
}
function scrollBehavior() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}
function scrollToResults() {
  if (!refs.results) return;
  setTimeout(function () {
    var top = refs.results.getBoundingClientRect().top + refs.root.scrollTop - 16;
    refs.root.scrollTo({ top: Math.max(0, top), behavior: scrollBehavior() });
  }, 60);
}
function showResultsShell() {
  document.getElementById('bkRoot').classList.add('bk-has-results');
}
function hide() {
  refs.root.classList.add('is-gone');
  refs.root.setAttribute('aria-hidden', 'true');
  if (typeof deps.onClose === 'function') { try { deps.onClose(); } catch (e) {} }
}
function open(opts) {
  opts = opts || {};
  refs.root.classList.remove('is-gone');
  refs.root.setAttribute('aria-hidden', 'false');
  refs.root.scrollTop = 0;
  syncRideBack();
  if (typeof deps.onOpen === 'function') { try { deps.onOpen(); } catch (e) {} }
  renderCities(); renderDates(); renderPassengers();
  if (state.date && citiesReady()) {
    loadResults(false);
  } else {
    document.getElementById('bkRoot').classList.remove('bk-has-results');
    if (!state.date) hint('Выберите дату — поезда появятся сразу', 'is-soft');
    else if (!citiesReady()) hint('Выберите откуда и куда', 'is-soft');
  }
}
function isOpen() { return refs.root && !refs.root.classList.contains('is-gone'); }

/* ---------- быстрые направления ---------- */
function renderQuick() {
  var presets = [
    { from: 'msk', to: 'spb' },
    { from: 'msk', to: 'kzn' },
    { from: 'spb', to: 'mur' },
    { from: 'msk', to: 'mur', tag: 'составной' }
  ];
  refs.quick.innerHTML = presets.map(function (p) {
    var info = T.getDirectionInfo(p.from, p.to);
    return '<button type="button" class="bk-chip" data-from="' + p.from + '" data-to="' + p.to + '">' +
      esc(cityName(p.from)) + ' <span class="bk-chip-arr">→</span> ' + esc(cityName(p.to)) +
      (p.tag ? ' <span class="bk-chip-tag">' + p.tag + '</span>' : '') + '</button>';
  }).join('');
  Array.prototype.forEach.call(refs.quick.querySelectorAll('[data-from]'), function (b) {
    b.addEventListener('click', function () {
      state.from = b.getAttribute('data-from');
      state.to = b.getAttribute('data-to');
      renderCities(); saveState();
      closeMenus();
      if (state.date) loadResults(true);
      else { hint('Направление выбрано · осталось выбрать дату — и покажем поезда', 'is-soft'); }
    });
  });
}

/* ---------- DOM ---------- */
function buildDom() {
  var root = document.createElement('div');
  root.className = 'bk';
  root.id = 'bkRoot';
  root.innerHTML = '' +
  '<header class="bk-top">' +
    '<div class="bk-top-left">' +
      '<button type="button" class="bk-brand" id="bkBrand" aria-label="В Пути — на главную">' +
        '<span class="bk-logo" aria-hidden="true">В</span><span>В Пути</span>' +
      '</button>' +
      '<button type="button" class="bk-ride-back" id="bkRideBack" style="display:none">← К поездке</button>' +
    '</div>' +
  '</header>' +
  '<main class="bk-main">' +
    '<section class="bk-hero">' +
      '<div class="bk-intro">' +
        '<div class="bk-intro-copy">' +
          '<h1 class="bk-title">Билеты на поезд</h1>' +
          '<p class="bk-sub">Выберите маршрут и место в вагоне, чтобы отправиться в виртуальную поездку.</p>' +
        '</div>' +
        '<div class="bk-landscape" aria-hidden="true"></div>' +
      '</div>' +
      '<form class="bk-form" id="bkForm" novalidate>' +
        '<div class="bk-cell bk-cell-city">' +
          '<button type="button" class="bk-field" id="bkFromField" aria-label="Откуда" aria-haspopup="listbox">' +
            '<span class="bk-label" aria-hidden="true">Откуда</span><span class="bk-val bk-placeholder" id="bkFromVal">Город</span>' +
          '</button>' +
          '<div class="bk-menu" id="bkFromMenu" role="listbox">' +
            '<div class="bk-menu-search">' + svgIcon('search') + '<input type="text" placeholder="Город отправления" aria-label="Поиск города отправления"></div>' +
            '<div class="bk-menu-list"></div>' +
          '</div>' +
        '</div>' +
        '<button type="button" class="bk-swap" id="bkSwap" aria-label="Поменять города">' + svgIcon('swap') + '</button>' +
        '<div class="bk-cell bk-cell-city">' +
          '<button type="button" class="bk-field" id="bkToField" aria-label="Куда" aria-haspopup="listbox">' +
            '<span class="bk-label" aria-hidden="true">Куда</span><span class="bk-val bk-placeholder" id="bkToVal">Город</span>' +
          '</button>' +
          '<div class="bk-menu bk-menu-right" id="bkToMenu" role="listbox">' +
            '<div class="bk-menu-search">' + svgIcon('search') + '<input type="text" placeholder="Город прибытия" aria-label="Поиск города прибытия"></div>' +
            '<div class="bk-menu-list"></div>' +
          '</div>' +
        '</div>' +
        '<div class="bk-cell bk-cell-date bk-cell-datemark">' +
          '<button type="button" class="bk-field bk-date-hit" id="bkDate" aria-label="Дата отправления" aria-haspopup="dialog">' +
            '<span class="bk-label" aria-hidden="true">Туда</span><span class="bk-val bk-placeholder" id="bkDateVal">Выберите дату</span>' +
          '</button>' +
          '<button type="button" class="bk-clear" id="bkDateClear" aria-label="Сбросить дату" style="display:none">✕</button>' +
        '</div>' +
        '<div class="bk-cell bk-cell-back">' +
          '<button type="button" class="bk-field bk-date-hit" id="bkBack" aria-label="Дата обратно" aria-haspopup="dialog">' +
            '<span class="bk-label" aria-hidden="true">Обратно</span><span class="bk-val bk-placeholder" id="bkBackVal">Без возврата</span>' +
          '</button>' +
          '<button type="button" class="bk-clear" id="bkBackClear" aria-label="Сбросить обратную дату" style="display:none">✕</button>' +
        '</div>' +
        '<div class="bk-cell bk-cell-pass">' +
          '<button type="button" class="bk-field" id="bkPass" aria-label="Пассажиры" aria-haspopup="listbox">' +
            '<span class="bk-label" aria-hidden="true">Пассажиры</span>' +
            '<span class="bk-val" id="bkPassVal">1 пассажир</span>' +
            '<span class="bk-chev">' + svgIcon('chev') + '</span>' +
          '</button>' +
          '<div class="bk-menu bk-menu-pass" id="bkPassMenu" role="listbox">' +
            [1, 2, 3, 4].map(function (n) {
              return '<button type="button" class="bk-pass-item' + (n === 1 ? ' is-cur' : '') + '" data-p="' + n + '" role="option">' + n + ' ' + pluralRu(n, ['пассажир', 'пассажира', 'пассажиров']) + '</button>';
            }).join('') +
          '</div>' +
        '</div>' +
        '<button type="submit" class="bk-find" id="bkFind">Найти поезда</button>' +
      '</form>' +
      '<div class="bk-quick" id="bkQuick"></div>' +
      '<div class="bk-hint" id="bkHint"></div>' +
    '</section>' +
    '<section class="bk-results" id="bkResults" aria-live="polite">' +
      '<section id="bkLiveSchedule" class="bk-live" aria-live="polite" hidden></section>' +
      '<div class="bk-res-head">' +
        '<div><h2 class="bk-res-title" id="bkResTitle">Поезда</h2><div class="bk-res-sub" id="bkResSub"></div></div>' +
        '<div class="bk-res-tools"><div class="bk-tabs" id="bkTabs" style="display:none"><button type="button" data-tab="out" class="on">Туда</button><button type="button" data-tab="back">Обратно</button></div><div class="bk-sort" id="bkSort"></div></div>' +
      '</div>' +
      '<div class="bk-filters" id="bkFilters"></div>' +
      '<div class="bk-list" id="bkList"></div>' +
    '</section>' +
    '<footer class="bk-foot">' +
      '<span>В симуляторе используются условные билеты и места</span>' +
      '<details><summary>О проекте</summary><span>Геометрия маршрутов: Natural Earth.</span></details>' +
    '</footer>' +
  '</main>' +
  '<div class="bk-toasts" id="bkToasts" aria-live="polite"></div>';
  document.body.appendChild(root);
  refs.root = root;
  refs.fromField = $('bkFromField'); refs.toField = $('bkToField');
  refs.fromVal = $('bkFromVal'); refs.toVal = $('bkToVal');
  refs.fromMenu = $('bkFromMenu'); refs.toMenu = $('bkToMenu');
  refs.passMenu = $('bkPassMenu'); refs.passVal = $('bkPassVal');
  refs.dateVal = $('bkDateVal'); refs.dateClear = $('bkDateClear');
  refs.backVal = $('bkBackVal'); refs.backClear = $('bkBackClear');
  refs.tabs = $('bkTabs');
  refs.hint = $('bkHint');
  refs.results = $('bkResults');
  refs.resTitle = $('bkResTitle'); refs.resSub = $('bkResSub');
  refs.list = $('bkList'); refs.filters = $('bkFilters');
  refs.sortBox = $('bkSort'); refs.quick = $('bkQuick'); refs.toasts = $('bkToasts'); refs.rideBack = $('bkRideBack');
}

/* ---------- события ---------- */
function bind() {
  var root = refs.root;
  $('bkBrand').addEventListener('click', function () { closeMenus(); root.scrollTo({ top: 0, behavior: scrollBehavior() }); });
  $('bkRideBack').addEventListener('click', function () {
    hide();
    if (typeof deps.onReturnToRide === 'function') { try { deps.onReturnToRide(); } catch (e) {} }
  });
  $('bkFromField').addEventListener('click', function (e) { e.stopPropagation(); openMenu('from'); });
  $('bkToField').addEventListener('click', function (e) { e.stopPropagation(); openMenu('to'); });
  $('bkPass').addEventListener('click', function (e) { e.stopPropagation(); openMenu('pass'); });
  $('bkSwap').addEventListener('click', function () {
    var f = state.from; state.from = state.to; state.to = f;
    renderCities(); saveState(); closeMenus();
    if (state.date && citiesReady()) loadResults(state.hadResults);
  });
  $('bkFind').addEventListener('click', function (e) {
    e.preventDefault();
    closeMenus();
    if (!citiesReady()) {
      refs.form.classList.remove('bk-form-shake');
      void refs.form.offsetWidth;
      refs.form.classList.add('bk-form-shake');
      hint('Укажите откуда и куда', 'is-error');
      openMenu(!state.from ? 'from' : 'to');
      return;
    }
    if (!state.date) {
      hint('Выберите дату — и сразу покажем поезда', 'is-soft');
      if (pickers.out) pickers.out.open();
      return;
    }
    loadResults(true);
  });
  $('bkForm').addEventListener('submit', function (e) { e.preventDefault(); });
  $('bkDateClear').addEventListener('click', function (e) {
    e.stopPropagation();
    state.date = null;
    if (pickers.out) pickers.out.setValue(null);
    if (state.returnDate && state.returnDate < T.todayISO()) state.returnDate = null;
    renderDates(); saveState();
    refs.root.classList.remove('bk-has-results');
    document.getElementById('bkRoot').classList.remove('bk-has-results');
    hint('Выберите дату — поезда появятся сразу', 'is-soft');
  });
  $('bkBackClear').addEventListener('click', function (e) {
    e.stopPropagation();
    state.returnDate = null;
    if (pickers.back) pickers.back.setValue(null);
    state.activeTab = 'out';
    renderDates(); saveState();
    if (state.date && citiesReady()) loadResults(false);
  });
  refs.tabs.addEventListener('click', function (e) {
    var b = e.target.closest('[data-tab]');
    if (!b) return;
    var tab = b.getAttribute('data-tab');
    if (tab === 'back' && !state.returnDate) return;
    if (state.activeTab === tab) return;
    state.activeTab = tab;
    saveState(); renderDates();
    loadResults(true);
  });
  Array.prototype.forEach.call(refs.passMenu.querySelectorAll('[data-p]'), function (b) {
    b.addEventListener('click', function () {
      state.passengers = +b.getAttribute('data-p');
      renderPassengers(); saveState(); closeMenus();
    });
  });
  root.addEventListener('click', function (e) {
    if (!e.target.closest('.bk-menu') && !e.target.closest('#bkFromField') && !e.target.closest('#bkToField') && !e.target.closest('#bkPass')) closeMenus();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeMenus();
  });
  window.addEventListener('resize', function () { closeMenus(); });
  // кнопка "соседняя дата" в пустом состоянии
  refs.list.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act="neighbor"]');
    if (!b) return;
    state.date = T.addDays(activeDate() || T.todayISO(), 1);
    if (pickers.out) pickers.out.setValue(state.date);
    renderDates(); saveState();
    if (citiesReady()) loadResults(true);
  });
}

/* ---------- публичный API ---------- */
function init(options) {
  deps = options || {};
  if (!global.TrainData) { console.error('BookingUI: не найден TrainData'); return; }
  loadEggs();
  var restored = loadPersisted();
  buildDom();
  refs.form = $('bkForm');
  renderCities(); renderDates(); renderPassengers(); renderQuick();
  // дата-пикеры создаём после DOM
  pickers.out = createPicker('out', $('bkDate'));
  pickers.back = createPicker('back', $('bkBack'));
  if (pickers.out && pickers.out.setValue) pickers.out.setValue(state.date);
  if (pickers.back && pickers.back.setValue) pickers.back.setValue(state.returnDate);
  bind();
  if (restored && state.date && citiesReady()) {
    hint('Данные поиска восстановлены', 'is-soft');
  } else {
    hint('Выберите дату — поезда появятся сразу', 'is-soft');
  }
  return global.BookingUI;
}

global.BookingUI = {
  init: init,
  open: open,
  hide: hide,
  close: hide,
  isOpen: isOpen,
  getState: function () { return JSON.parse(JSON.stringify(state)); },
  getFoundEggs: function () { return Array.from(eggSet); },
  setRideActive: function (v) { state.rideActive = !!v; syncRideBack(); },
  registerEgg: registerEgg
};

})(typeof window !== 'undefined' ? window : globalThis);
