/* ============================================================================
 * «В Пути» — виджет «Схема вагона» (выбор места).
 * Vanilla JS + SVG, без зависимостей. ES2017.
 *
 *   window.SeatMap.open(opts)     open({ train, carNo, seatNo, passengers,
 *                                         foundEggs, onConfirm, onClose })
 *   window.SeatMap.close()        тихо закрыть без вызова onClose
 *
 * Вся вёрстка создаётся из JS одним корневым элементом .sm-overlay.
 * Данные мест (train.cars[].seats[]) — источник истины о занятости,
 * цене, подписи и пасхалке. Раскладка вычисляется по номеру места
 * и типу вагона (плацкарт: 1–36 основные, 37–54 боковые; купе: 1–36).
 * ========================================================================== */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /*  Геометрия схемы (user units, viewBox 0 0 1225 330)                 */
  /* ------------------------------------------------------------------ */

  var VIEW = { w: 1225, h: 330 };

  var BODY = { x: 10, y: 8, w: 1200, h: 310, r: 16 };

  var MAIN = { left: 279, step: 90, sections: 9 };
  var MAIN_RIGHT = MAIN.left + MAIN.step * MAIN.sections; /* 1089 */

  /* плацкарт */
  var PK = {
    colW: 27, colAX: 4, colBX: 61,
    upperY: 23, upperH: 109,
    lowerY: 136, lowerH: 61,
    tableX: 32.5, tableY: 21, tableW: 26, tableH: 55,
    sideY: 257, sideH: 50,
    sideWideW: 54, sideNarrowX: 59, sideNarrowW: 27
  };

  /* купе */
  var KU = {
    colW: 27, colAX: 4, colBX: 61,
    upperY: 24, upperH: 146,
    lowerY: 174, lowerH: 96,
    tableX: 32.5, tableY: 28, tableW: 26, tableH: 66,
    corridorY: 292, labelY: 306, doorDepth: 18, doorFrom: 26, doorTo: 64
  };

  var WALL = { top: 12, berthBottom: 196, postTop: 250, bottom: 316 };

  var LEFT = { strip: 58, wc: 126, service: 212 };   /* до MAIN.left */
  var RIGHT = { wc: 1153 };                         /* до 1210 */

  /* ------------------------------------------------------------------ */
  /*  Утилиты                                                            */
  /* ------------------------------------------------------------------ */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function r1(n) {
    return Math.round(n * 100) / 100;
  }

  function pad2(n) {
    n = Number(n) || 0;
    return (n < 10 ? '0' : '') + n;
  }

  function fmtMoney(value) {
    if (typeof value !== 'number' || !isFinite(value)) return '';
    var s = String(Math.round(value));
    var out = '';
    while (s.length > 3) {
      out = '\u00A0' + s.slice(-3) + out;
      s = s.slice(0, -3);
    }
    return s + out + '\u00A0₽';
  }

  function plural(n, one, few, many) {
    n = Math.abs(n) % 100;
    var n1 = n % 10;
    if (n > 10 && n < 20) return many;
    if (n1 === 1) return one;
    if (n1 >= 2 && n1 <= 4) return few;
    return many;
  }

  var KIND_LABELS = {
    'main-lower': 'Нижняя полка',
    'main-upper': 'Верхняя полка',
    'side-lower': 'Боковая нижняя полка',
    'side-upper': 'Боковая верхняя полка',
    'coupe-lower': 'Нижняя полка',
    'coupe-upper': 'Верхняя полка'
  };

  function kindLabel(kind) {
    return KIND_LABELS[kind] || 'Место';
  }

  function typeName(type) {
    return type === 'coupe' ? 'Купе' : 'Плацкарт';
  }

  /* ------------------------------------------------------------------ */
  /*  SVG-примитивы                                                      */
  /* ------------------------------------------------------------------ */

  /* «капсула» с разными радиусами сверху/снизу */
  function capsulePath(x, y, w, h, rt, rb) {
    var r = Math.min(rt, w / 2, h / 2);
    var b = Math.min(rb, w / 2, h / 2);
    x = r1(x); y = r1(y); w = r1(w); h = r1(h); r = r1(r); b = r1(b);
    return 'M' + r1(x + r) + ' ' + y +
      'H' + r1(x + w - r) +
      'Q' + r1(x + w) + ' ' + y + ' ' + r1(x + w) + ' ' + r1(y + r) +
      'V' + r1(y + h - b) +
      'Q' + r1(x + w) + ' ' + r1(y + h) + ' ' + r1(x + w - b) + ' ' + r1(y + h) +
      'H' + r1(x + b) +
      'Q' + x + ' ' + r1(y + h) + ' ' + x + ' ' + r1(y + h - b) +
      'V' + r1(y + r) +
      'Q' + x + ' ' + y + ' ' + r1(x + r) + ' ' + y + 'Z';
  }

  function line(x1, y1, x2, y2, cls) {
    return '<line class="' + cls + '" x1="' + r1(x1) + '" y1="' + r1(y1) +
      '" x2="' + r1(x2) + '" y2="' + r1(y2) + '"/>';
  }

  function circle(cx, cy, r, attrs) {
    return '<circle cx="' + r1(cx) + '" cy="' + r1(cy) + '" r="' + r1(r) + '"' + (attrs || '') + '/>';
  }

  /* золотая звёздочка пасхалки */
  function sparkleSvg(cx, cy, scale) {
    var s = scale || 0.9;
    return '<g class="sm-seat-spark" aria-hidden="true" transform="translate(' + r1(cx) + ' ' + r1(cy) +
      ') scale(' + s + ')">' +
      '<path d="M0 -7 L1.7 -1.7 L7 0 L1.7 1.7 L0 7 L-1.7 1.7 L-7 0 L-1.7 -1.7 Z" ' +
      'fill="#FFC300" stroke="#B58200" stroke-width="0.9" stroke-linejoin="round"/>' +
      '<circle cx="4.1" cy="-4.1" r="1.05" fill="#FFF6D2"/></g>';
  }

  /* иконка «человек в двери» (туалет/тамбур) */
  function personIco(cx, cy) {
    return '<g class="sm-ico" aria-hidden="true" transform="translate(' + r1(cx) + ' ' + r1(cy) + ')">' +
      '<circle cx="0" cy="-8.4" r="2.9" fill="#868D98"/>' +
      '<path d="M-4.2 -4.4 C-4.2 -6.4 4.2 -6.4 4.2 -4.4 L3 4.4 L1.5 4.4 L0 -0.6 L-1.5 4.4 L-3 4.4 Z" fill="#868D98"/>' +
      '<path d="M6.1 -10.6 L6.1 9.6" stroke="#868D98" stroke-width="1.8" stroke-linecap="round" fill="none"/>' +
      '<path d="M3.4 -10.6 H6.1" stroke="#868D98" stroke-width="1.6" stroke-linecap="round" fill="none"/>' +
      '</g>';
  }

  /* иконка чашки (столик/чай) */
  function cupIco(cx, cy, scale) {
    var s = scale || 1;
    return '<g class="sm-ico" aria-hidden="true" transform="translate(' + r1(cx) + ' ' + r1(cy) +
      ') scale(' + s + ')">' +
      '<path d="M-5.6 -2.8 H3.1 V2.1 A4.4 4.4 0 0 1 -1.3 6.5 H-1.2 A4.4 4.4 0 0 1 -5.6 2.1 Z" fill="#868D98"/>' +
      '<path d="M3.1 -1.5 H4.8 A2.5 2.5 0 0 1 4.8 3.5 H3.1" fill="none" stroke="#868D98" stroke-width="1.5" stroke-linecap="round"/>' +
      '<path d="M-7.6 8.1 H5" fill="none" stroke="#868D98" stroke-width="1.7" stroke-linecap="round"/>' +
      '<path d="M-2.9 -5.4 C-2.1 -6.5 -2.1 -7.3 -2.9 -8.2" fill="none" stroke="#868D98" stroke-width="1.15" stroke-linecap="round"/>' +
      '<path d="M0.9 -5.4 C1.7 -6.5 1.7 -7.3 0.9 -8.2" fill="none" stroke="#868D98" stroke-width="1.15" stroke-linecap="round"/>' +
      '</g>';
  }

  /* иконка шестерёнки (служебное помещение) */
  function gearIco(cx, cy) {
    var parts = ['<g class="sm-ico" aria-hidden="true" transform="translate(' + r1(cx) + ' ' + r1(cy) + ')">'];
    var i, a;
    for (i = 0; i < 8; i++) {
      a = i * Math.PI / 4;
      parts.push('<line x1="' + r1(Math.cos(a) * 4.5) + '" y1="' + r1(Math.sin(a) * 4.5) +
        '" x2="' + r1(Math.cos(a) * 7.3) + '" y2="' + r1(Math.sin(a) * 7.3) +
        '" stroke="#868D98" stroke-width="2" stroke-linecap="round"/>');
    }
    parts.push('<circle r="4.4" fill="none" stroke="#868D98" stroke-width="1.9"/>');
    parts.push('<circle r="1.7" fill="#868D98"/>');
    parts.push('</g>');
    return parts.join('');
  }

  /* иконка багажа */
  function luggageIco(cx, cy) {
    return '<g class="sm-ico" aria-hidden="true" transform="translate(' + r1(cx) + ' ' + r1(cy) + ')">' +
      '<rect x="-7" y="-3.2" width="14" height="12" rx="2.4" fill="#868D98"/>' +
      '<path d="M-2.7 -3.2 V-5.4 A1.3 1.3 0 0 1 -1.4 -6.7 H1.4 A1.3 1.3 0 0 1 2.7 -5.4 V-3.2" ' +
      'fill="none" stroke="#868D98" stroke-width="1.7" stroke-linecap="round"/>' +
      '<circle cx="-3.7" cy="9.5" r="1.35" fill="#868D98"/>' +
      '<circle cx="3.7" cy="9.5" r="1.35" fill="#868D98"/>' +
      '</g>';
  }

  /* ------------------------------------------------------------------ */
  /*  Иконки кнопок                                                      */
  /* ------------------------------------------------------------------ */

  var ICONS = {
    list: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<circle cx="4.6" cy="6.3" r="1.55" fill="currentColor"/>' +
      '<circle cx="4.6" cy="12" r="1.55" fill="currentColor"/>' +
      '<circle cx="4.6" cy="17.7" r="1.55" fill="currentColor"/>' +
      '<path d="M9.3 6.3h10.5M9.3 12h10.5M9.3 17.7h10.5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>' +
      '</svg>',
    scheme: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<rect x="3" y="7.1" width="18" height="9.8" rx="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/>' +
      '<path d="M8.1 7.1v9.8M15.9 7.1v9.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
      '</svg>',
    expand: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M14.4 4.4h5.2v5.2"/><path d="M19.6 4.4l-6.1 6.1"/>' +
      '<path d="M9.6 19.6H4.4v-5.2"/><path d="M4.4 19.6l6.1-6.1"/></svg>',
    collapse: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M9.4 4.4v5.2H4.2"/><path d="M4.4 4.4l6.1 6.1"/>' +
      '<path d="M14.6 19.6v-5.2h5.2"/><path d="M19.6 19.6l-6.1-6.1"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" ' +
      'stroke-width="2.1" stroke-linecap="round"><path d="M6.2 6.2l11.6 11.6M17.8 6.2L6.2 17.8"/></svg>'
  };

  /* ------------------------------------------------------------------ */
  /*  Состояние                                                          */
  /* ------------------------------------------------------------------ */

  var root = null;
  var state = null;
  var scrollLocked = false;
  var savedOverflow = '';
  var savedPadding = '';

  /* ------------------------------------------------------------------ */
  /*  Поиск данных                                                       */
  /* ------------------------------------------------------------------ */

  function findCarByNo(no) {
    var cars = state.cars;
    for (var i = 0; i < cars.length; i++) {
      if (String(cars[i].no) === String(no)) return cars[i];
    }
    return null;
  }

  function findSeat(car, no) {
    if (!car || !car.seats) return null;
    for (var i = 0; i < car.seats.length; i++) {
      if (Number(car.seats[i].n) === Number(no)) return car.seats[i];
    }
    return null;
  }

  function indexSeats(car) {
    var map = {};
    var seats = (car && car.seats) || [];
    for (var i = 0; i < seats.length; i++) {
      if (seats[i] && typeof seats[i].n !== 'undefined') map[Number(seats[i].n)] = seats[i];
    }
    state.seatIndex = map;
  }

  function carSeats(car) {
    return (car && car.seats) || [];
  }

  function freeCount(car) {
    var seats = carSeats(car), n = 0;
    for (var i = 0; i < seats.length; i++) if (seats[i] && seats[i].free) n++;
    return n;
  }

  function groupsFor(car) {
    var type = car && car.type === 'coupe' ? 'coupe' : 'platzkart';
    if (type === 'coupe') {
      return [
        { title: 'Нижние полки', kinds: ['coupe-lower'], sw: 'sm-sw-lower' },
        { title: 'Верхние полки', kinds: ['coupe-upper'], sw: 'sm-sw-upper' }
      ];
    }
    return [
      { title: 'Нижние полки', kinds: ['main-lower'], sw: 'sm-sw-lower' },
      { title: 'Верхние полки', kinds: ['main-upper'], sw: 'sm-sw-upper' },
      { title: 'Боковые места · нижние', kinds: ['side-lower'], sw: 'sm-sw-side-lower' },
      { title: 'Боковые места · верхние', kinds: ['side-upper'], sw: 'sm-sw-side-upper' }
    ];
  }

  function seatsOfKinds(car, kinds) {
    var seats = carSeats(car), out = [];
    for (var i = 0; i < seats.length; i++) {
      if (seats[i] && kinds.indexOf(seats[i].kind) >= 0) out.push(seats[i]);
    }
    out.sort(function (a, b) { return a.n - b.n; });
    return out;
  }

  function minPrice(car, kinds) {
    var seats = carSeats(car), min = null;
    for (var i = 0; i < seats.length; i++) {
      var s = seats[i];
      if (!s || kinds.indexOf(s.kind) < 0 || typeof s.price !== 'number') continue;
      if (min === null || s.price < min) min = s.price;
    }
    return min;
  }

  /* ------------------------------------------------------------------ */
  /*  Тексты                                                             */
  /* ------------------------------------------------------------------ */

  function seatAria(seat) {
    var parts = ['Место ' + seat.n];
    var label = seat.label || kindLabel(seat.kind);
    if (label) parts.push(label);
    if (seat.window) parts.push('у окна');
    if (typeof seat.price === 'number') parts.push(fmtMoney(seat.price));
    parts.push(seat.free ? 'свободно' : 'занято');
    if (seat.egg) parts.push('с пасхалкой');
    return parts.join(', ');
  }

  function seatMeta(seat) {
    var bits = [];
    bits.push(seat.label || kindLabel(seat.kind));
    if (seat.window) bits.push('у окна');
    return bits.join(' · ');
  }

  function totalLabel() {
    var n = state.passengers;
    if (n <= 1) return 'Итого';
    return 'Итого за ' + n + ' ' + plural(n, 'пассажира', 'пассажиров', 'пассажиров');
  }

  /* ------------------------------------------------------------------ */
  /*  SVG: схема вагона                                                  */
  /* ------------------------------------------------------------------ */

  function windowRects() {
    var out = [];
    var yTop = 10.4, hTop = 3.2;
    var yBot = 313.2, hBot = 3.2;
    var sections = [];
    for (var s = 0; s < MAIN.sections; s++) {
      var bx = MAIN.left + s * MAIN.step;
      sections.push([bx + 23, bx + 72]);
    }
    var topSegs = [
      [20, 52], [66, 118], [143, 193], [220, 268]
    ].concat(sections).concat([
      [1097, 1147], [1162, 1202]
    ]);
    var botSegs = [
      [20, 52], [214, 262]
    ].concat(sections).concat([
      [1097, 1147], [1162, 1202]
    ]);
    var i;
    for (i = 0; i < topSegs.length; i++) {
      out.push('<rect class="sm-win" x="' + r1(topSegs[i][0]) + '" y="' + yTop +
        '" width="' + r1(topSegs[i][1] - topSegs[i][0]) + '" height="' + hTop + '" rx="1.6"/>');
    }
    for (i = 0; i < botSegs.length; i++) {
      out.push('<rect class="sm-win" x="' + r1(botSegs[i][0]) + '" y="' + yBot +
        '" width="' + r1(botSegs[i][1] - botSegs[i][0]) + '" height="' + hBot + '" rx="1.6"/>');
    }
    return out.join('');
  }

  function tamboursSvg() {
    var o = [];

    /* ---------- левый тамбур ---------- */
    o.push('<g class="sm-tambour">');

    /* узкий коридор у левого торца (wall с проёмом) */
    o.push(line(LEFT.strip, WALL.top, LEFT.strip, 136, 'sm-wall-thin'));
    o.push(line(LEFT.strip, 204, LEFT.strip, WALL.bottom, 'sm-wall-thin'));
    o.push(line(LEFT.strip, 136, LEFT.strip + 12, 136, 'sm-wall-soft'));
    o.push(line(LEFT.strip, 204, LEFT.strip + 12, 204, 'sm-wall-soft'));

    /* WC: правая стена + нижняя стена с дверным проёмом */
    o.push(line(LEFT.wc, WALL.top, LEFT.wc, 150, 'sm-wall-thin'));
    o.push(line(LEFT.strip, 124, LEFT.strip + 12, 124, 'sm-wall-thin'));
    o.push(line(LEFT.strip + 38, 124, LEFT.wc, 124, 'sm-wall-thin'));
    o.push(line(LEFT.strip + 14, 126, LEFT.strip + 32, 143, 'sm-wall-soft')); /* полотно двери */

    /* диагональные перегородки тамбура */
    o.push('<path class="sm-wall-thin" d="M' + r1(LEFT.wc) + ' 150 L' + r1(LEFT.wc + 36) + ' 186"/>');
    o.push(line(LEFT.wc + 48, 172, LEFT.service, WALL.berthBottom, 'sm-wall-soft'));

    /* служебное помещение */
    o.push(line(LEFT.service, WALL.top, LEFT.service, WALL.berthBottom, 'sm-wall-thin'));
    o.push(line(LEFT.service, WALL.berthBottom, LEFT.service + 12, WALL.berthBottom, 'sm-wall-soft'));

    /* нижняя ниша (багаж) */
    o.push('<path class="sm-wall-thin" d="M' + r1(LEFT.strip) + ' 208 H104 L172 255 V' + WALL.bottom + '"/>');

    /* иконки и подписи */
    o.push(personIco(31, 47));
    o.push(personIco(31, 279));
    o.push(cupIco(168, 100, 1.05));
    o.push(gearIco(238, 100));
    o.push(luggageIco(150, 278));
    o.push('<text class="sm-tambour-text" x="92" y="76" text-anchor="middle">wc</text>');
    o.push('</g>');

    /* ---------- правый тамбур ---------- */
    o.push('<g class="sm-tambour">');
    o.push(line(RIGHT.wc, WALL.top, RIGHT.wc, 172, 'sm-wall-thin'));
    o.push(line(RIGHT.wc, 196, RIGHT.wc, WALL.bottom, 'sm-wall-thin'));
    o.push(line(MAIN_RIGHT, 172, MAIN_RIGHT + 15, 172, 'sm-wall-thin'));
    o.push(line(RIGHT.wc - 13, 172, RIGHT.wc, 172, 'sm-wall-thin'));
    o.push(line(RIGHT.wc - 11, 174, RIGHT.wc - 29, 191, 'sm-wall-soft')); /* дверь */
    o.push(personIco(1178, 47));
    o.push(personIco(1178, 279));
    o.push('<text class="sm-tambour-text" x="1121" y="76" text-anchor="middle">wc</text>');
    o.push('</g>');

    return o.join('');
  }

  function tableSvg(cx, cy, w, h, rx) {
    return '<g class="sm-table-g" aria-hidden="true">' +
      '<rect class="sm-table-bg" x="' + r1(cx - w / 2) + '" y="' + r1(cy - h / 2) +
      '" width="' + r1(w) + '" height="' + r1(h) + '" rx="' + (rx || 7) + '"/>' +
      cupIco(cx, cy + 1, 1.18) +
      '</g>';
  }

  function seatSvg(n, g) {
    var seat = state.seatIndex[n] || null;
    var free = seat ? !!seat.free : false;
    var selected = !!(seat && state.selected && state.selected.n === seat.n);
    var egg = !!(seat && seat.egg);
    var cls = 'sm-seat ' + (free ? 'is-free' : 'is-busy') +
      (selected ? ' is-sel' : '') + (egg ? ' has-egg' : '');
    var label = seat ? seatAria(seat) : ('Место ' + n + ', нет данных');
    var role = free ? 'button' : 'img';
    var focusAttr = free ? ' tabindex="0" aria-pressed="' + (selected ? 'true' : 'false') + '"' : '';
    var fontSize = g.fs || 15;
    var cx = g.x + g.w / 2;
    var cy = g.y + g.h / 2 + fontSize * 0.36;
    var spark = egg ? sparkleSvg(g.x + g.w - 6.1, g.y + 10.4, g.w < 30 ? 0.76 : 0.92) : '';
    return '<g class="' + cls + '" data-sm-seat="' + n + '" role="' + role + '"' + focusAttr +
      ' aria-label="' + esc(label) + '">' +
      '<path class="sm-seat-bg" d="' + capsulePath(g.x, g.y, g.w, g.h, g.rt, g.rb) + '"/>' +
      '<text class="sm-seat-n" x="' + r1(cx) + '" y="' + r1(cy) + '" text-anchor="middle" font-size="' +
      fontSize + '">' + n + '</text>' + spark + '</g>';
  }

  function platzkartSvg(car) {
    var o = [];
    var s, i, bx;

    /* перегородки секций + стойки у бокового ряда */
    for (s = 0; s <= MAIN.sections; s++) {
      var x = MAIN.left + s * MAIN.step;
      o.push(line(x, WALL.top, x, WALL.berthBottom, 'sm-wall'));
      o.push(line(x, WALL.postTop, x, WALL.bottom, 'sm-wall'));
    }

    for (i = 0; i < MAIN.sections; i++) {
      bx = MAIN.left + i * MAIN.step;

      /* столик с чашкой */
      o.push(tableSvg(bx + PK.tableX + PK.tableW / 2, PK.tableY + PK.tableH / 2, PK.tableW, PK.tableH));

      /* основные места: 2 колонки (верхняя капсула выше, нижняя ниже) */
      o.push(seatSvg(4 * i + 2, { x: bx + PK.colAX, y: PK.upperY, w: PK.colW, h: PK.upperH, rt: 5, rb: 12 }));
      o.push(seatSvg(4 * i + 1, { x: bx + PK.colAX, y: PK.lowerY, w: PK.colW, h: PK.lowerH, rt: 12, rb: 7 }));
      o.push(seatSvg(4 * i + 4, { x: bx + PK.colBX, y: PK.upperY, w: PK.colW, h: PK.upperH, rt: 5, rb: 12 }));
      o.push(seatSvg(4 * i + 3, { x: bx + PK.colBX, y: PK.lowerY, w: PK.colW, h: PK.lowerH, rt: 12, rb: 7 }));

      /* боковые места: пара внизу (широкая нижняя + узкая верхняя) */
      o.push(seatSvg(54 - 2 * i, {
        x: bx + 4, y: PK.sideY, w: PK.sideWideW, h: PK.sideH, rt: 12, rb: 8, fs: 15
      }));
      o.push(seatSvg(53 - 2 * i, {
        x: bx + PK.sideNarrowX, y: PK.sideY, w: PK.sideNarrowW, h: PK.sideH, rt: 12, rb: 8, fs: 14
      }));
    }
    return o.join('');
  }

  function coupeSvg(car) {
    var o = [];
    var s, i, bx, hinge, top;

    /* перегородки между купе */
    for (s = 0; s <= MAIN.sections; s++) {
      var x = MAIN.left + s * MAIN.step;
      o.push(line(x, WALL.top, x, KU.corridorY, 'sm-wall'));
    }

    for (i = 0; i < MAIN.sections; i++) {
      bx = MAIN.left + i * MAIN.step;

      /* стена коридора с дверным проёмом */
      o.push(line(bx, KU.corridorY, bx + KU.doorFrom, KU.corridorY, 'sm-wall'));
      o.push(line(bx + KU.doorTo, KU.corridorY, bx + 90, KU.corridorY, 'sm-wall'));

      /* дверь купе: полотно + дуга открывания */
      hinge = bx + KU.doorTo;
      top = KU.corridorY - KU.doorDepth;
      o.push(line(hinge, KU.corridorY, hinge, top, 'sm-wall-soft'));
      o.push('<path class="sm-wall-soft" d="M' + r1(hinge) + ' ' + r1(top) +
        ' A' + KU.doorDepth + ' ' + KU.doorDepth + ' 0 0 0 ' + r1(bx + 46) + ' ' + r1(KU.corridorY) + '"/>');

      /* столик */
      o.push(tableSvg(bx + KU.tableX + KU.tableW / 2, KU.tableY + KU.tableH / 2, KU.tableW, KU.tableH));

      /* места */
      o.push(seatSvg(4 * i + 2, { x: bx + KU.colAX, y: KU.upperY, w: KU.colW, h: KU.upperH, rt: 5, rb: 12 }));
      o.push(seatSvg(4 * i + 1, { x: bx + KU.colAX, y: KU.lowerY, w: KU.colW, h: KU.lowerH, rt: 12, rb: 7 }));
      o.push(seatSvg(4 * i + 4, { x: bx + KU.colBX, y: KU.upperY, w: KU.colW, h: KU.upperH, rt: 5, rb: 12 }));
      o.push(seatSvg(4 * i + 3, { x: bx + KU.colBX, y: KU.lowerY, w: KU.colW, h: KU.lowerH, rt: 12, rb: 7 }));

      /* подпись купе */
      o.push('<text class="sm-coupe-label" x="' + r1(bx + 45) + '" y="' + KU.labelY +
        '" text-anchor="middle">Купе ' + (i + 1) + '</text>');
    }
    return o.join('');
  }

  function schemeAria(car) {
    var seats = carSeats(car);
    return 'Схема вагона ' + pad2(car.no) + ', ' + (car.typeLabel || typeName(car.type)) + ', ' +
      seats.length + ' ' + plural(seats.length, 'место', 'места', 'мест') + ', ' +
      freeCount(car) + ' свободно';
  }

  function schemeSvg(car) {
    var o = [];
    var type = car.type === 'coupe' ? 'coupe' : 'platzkart';
    o.push('<svg class="sm-scheme" viewBox="0 0 ' + VIEW.w + ' ' + VIEW.h + '" ' +
      'role="group" aria-label="' + esc(schemeAria(car)) + '">');
    o.push('<title>' + esc(schemeAria(car)) + '</title>');
    o.push('<rect class="sm-car-body" x="' + BODY.x + '" y="' + BODY.y + '" width="' + BODY.w +
      '" height="' + BODY.h + '" rx="' + BODY.r + '"/>');
    o.push(windowRects());
    o.push(tamboursSvg());
    o.push(type === 'coupe' ? coupeSvg(car) : platzkartSvg(car));
    o.push('</svg>');
    return o.join('');
  }

  /* ------------------------------------------------------------------ */
  /*  Разметка: шапка, переключатель вагонов                             */
  /* ------------------------------------------------------------------ */

  function headHtml(car) {
    var t = state.train || {};
    var bits = [];
    if (t.number) bits.push('<b>' + esc(t.number) + '</b>');
    if (t.from || t.to) bits.push(esc(t.from || '') + ' <span class="sm-train-arrow">→</span> ' + esc(t.to || ''));
    if (t.dateLabel) bits.push(esc(t.dateLabel));
    var trainLine = bits.join('<span class="sm-sep">·</span>');
    if (!trainLine && t.name) trainLine = esc(t.name);

    var title = car ? 'Вагон ' + pad2(car.no) : 'Вагон';
    var typeLabel = car ? (car.typeLabel || typeName(car.type)) : '';
    var note = t.note || 'Нумерация вагонов с хвоста поезда';

    return '<header class="sm-head">' +
      '<div class="sm-head-top">' +
        '<button type="button" class="sm-back" data-sm-act="back" aria-label="К поездам, закрыть схему вагона">' +
          '<span class="sm-back-arrow" aria-hidden="true">←</span><span>К поездам</span>' +
        '</button>' +
        '<div class="sm-trainline">' + trainLine + '</div>' +
        '<div class="sm-head-actions">' +
          '<button type="button" class="sm-round" data-sm-act="view" ' +
            'aria-label="' + (state.view === 'scheme' ? 'Показать списком' : 'Показать схемой') + '" ' +
            'title="' + (state.view === 'scheme' ? 'Списком' : 'Схемой') + '">' +
            (state.view === 'scheme' ? ICONS.list : ICONS.scheme) + '</button>' +
          '<button type="button" class="sm-round" data-sm-act="expand" aria-pressed="' + (state.expanded ? 'true' : 'false') + '" ' +
            'aria-label="' + (state.expanded ? 'Свернуть схему' : 'Развернуть на весь экран') + '" ' +
            'title="' + (state.expanded ? 'Свернуть' : 'Развернуть') + '">' +
            (state.expanded ? ICONS.collapse : ICONS.expand) + '</button>' +
          '<button type="button" class="sm-round sm-round-close" data-sm-act="close" ' +
            'aria-label="Закрыть схему вагона" title="Закрыть">' + ICONS.close + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="sm-head-main">' +
        '<div class="sm-title-row">' +
          '<h2 class="sm-title" id="sm-dialog-title">' + esc(title) + '</h2>' +
          (typeLabel ? '<span class="sm-type">' + esc(typeLabel) + '</span>' : '') +
        '</div>' +
        '<div class="sm-sub">' + esc(note) + '</div>' +
      '</div>' +
      '</header>';
  }

  function carBarHtml() {
    var cars = state.cars;
    var car = state.car;
    if (!cars.length) return '<div class="sm-carbar"></div>';
    var idx = cars.indexOf(car);
    var tabs = [];
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      var active = c === car;
      tabs.push('<button type="button" class="sm-cartab' + (active ? ' is-active' : '') + '" ' +
        'data-sm-act="car" data-sm-car="' + esc(c.no) + '" ' +
        'aria-label="Вагон ' + pad2(c.no) + (c.typeLabel ? ', ' + esc(c.typeLabel) : '') + '" ' +
        (active ? 'aria-current="true"' : '') + '>' + pad2(c.no) + '</button>');
    }
    var seats = carSeats(car);
    var meta = '<span class="sm-carmeta-type">' + esc(car.typeLabel || typeName(car.type)) + '</span>' +
      '<span class="sm-carmeta-dot" aria-hidden="true">·</span>' +
      '<span>' + seats.length + ' ' + plural(seats.length, 'место', 'места', 'мест') + '</span>' +
      '<span class="sm-carmeta-dot" aria-hidden="true">·</span>' +
      '<span><b>' + freeCount(car) + '</b> свободно</span>';

    return '<div class="sm-carbar">' +
      '<div class="sm-cars">' +
        '<button type="button" class="sm-carrow" data-sm-act="prev" aria-label="Предыдущий вагон"' +
          (idx <= 0 ? ' disabled' : '') + '>‹</button>' +
        '<div class="sm-cartabs" role="group" aria-label="Выбор вагона">' + tabs.join('') + '</div>' +
        '<button type="button" class="sm-carrow" data-sm-act="next" aria-label="Следующий вагон"' +
          (idx >= cars.length - 1 ? ' disabled' : '') + '>›</button>' +
      '</div>' +
      '<div class="sm-carmeta">' + meta + '</div>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ */
  /*  Разметка: правая панель                                            */
  /* ------------------------------------------------------------------ */

  function eggCounterHtml() {
    return '<div class="sm-eggcount"><span class="sm-eggcount-star" aria-hidden="true">✨</span>' +
      'Найдено пасхалок: <b>' + state.foundEggs + '</b></div>';
  }

  function pricesHtml(car) {
    var groups = groupsFor(car);
    var rows = [];
    for (var i = 0; i < groups.length; i++) {
      var min = minPrice(car, groups[i].kinds);
      if (min === null) continue;
      rows.push('<div class="sm-price-row">' +
        '<span class="sm-dot ' + groups[i].sw + '" aria-hidden="true"></span>' +
        '<span class="sm-price-row-name">' + esc(groups[i].title) + '</span>' +
        '<b>от ' + fmtMoney(min) + '</b></div>');
    }
    if (!rows.length) return '';
    return '<div class="sm-prices">' + rows.join('') + '</div>';
  }

  function eggCardHtml(seat) {
    if (!seat || !seat.egg) return '';
    return '<div class="sm-eggcard" role="note">' +
      '<div class="sm-egg-ico" aria-hidden="true">' + esc(seat.egg.icon || '✨') + '</div>' +
      '<div class="sm-egg-body">' +
        '<div class="sm-egg-title">' + esc(seat.egg.title || 'Пасхалка') + '</div>' +
        '<div class="sm-egg-text">' + esc(seat.egg.text || '') + '</div>' +
      '</div></div>';
  }

  function sideHtml() {
    var car = state.car;
    var sel = state.selected;

    if (!car) {
      return '<aside class="sm-side" aria-label="Выбранное место"><div class="sm-pick">' +
        '<div class="sm-eyebrow">Ваше место</div>' +
        '<h3 class="sm-side-title">Схема недоступна</h3>' +
        '<p class="sm-side-text">Нет данных о вагоне.</p></div></aside>';
    }

    if (!sel) {
      return '<aside class="sm-side" aria-label="Выбранное место"><div class="sm-pick" aria-live="polite">' +
        '<div class="sm-eyebrow">Ваше место</div>' +
        '<h3 class="sm-side-title">Выберите место</h3>' +
        '<p class="sm-side-text">Нажмите на свободное место на схеме — покажем полку, цену и маленький сюрприз в дорогу.</p>' +
        pricesHtml(car) +
        eggCounterHtml() +
        '</div></aside>';
    }

    var total = (typeof sel.price === 'number' ? sel.price : 0) * state.passengers;
    return '<aside class="sm-side" aria-label="Выбранное место"><div class="sm-sel" aria-live="polite">' +
      '<div class="sm-eyebrow">Выбранное место</div>' +
      '<div class="sm-sel-head">' +
        '<h3 class="sm-side-title sm-sel-num">Место ' + sel.n + '</h3>' +
      '</div>' +
      '<div class="sm-sel-meta">' + esc(seatMeta(sel)) + '</div>' +
      '<div class="sm-price-line"><span class="sm-price">' + fmtMoney(sel.price) + '</span>' +
        '<span class="sm-price-note">за пассажира</span></div>' +
      '<div class="sm-total"><span>' + totalLabel() + '</span><b>' + fmtMoney(total) + '</b></div>' +
      eggCardHtml(sel) +
      eggCounterHtml() +
      '<button type="button" class="sm-btn sm-btn-dark" data-sm-act="confirm">Выбрать это место</button>' +
      '<button type="button" class="sm-btn sm-btn-ghost" data-sm-act="clear">Снять выбор</button>' +
      '</div></aside>';
  }

  /* ------------------------------------------------------------------ */
  /*  Разметка: схема / список                                           */
  /* ------------------------------------------------------------------ */

  function legendHtml() {
    return '<div class="sm-legend">' +
      '<span class="sm-leg"><span class="sm-swatch sm-sw-free" aria-hidden="true"></span>Свободно</span>' +
      '<span class="sm-leg"><span class="sm-swatch sm-sw-busy" aria-hidden="true"></span>Занято</span>' +
      '<span class="sm-leg"><span class="sm-swatch sm-sw-sel" aria-hidden="true"></span>Ваше место</span>' +
      '<span class="sm-leg"><span class="sm-leg-star" aria-hidden="true">✨</span>пасхалка</span>' +
      '</div>';
  }

  function listSeatHtml(seat) {
    var selected = !!(state.selected && state.selected.n === seat.n);
    var cls = 'sm-chip ' + (seat.free ? 'is-free' : 'is-busy') +
      (selected ? ' is-sel' : '') + (seat.egg ? ' has-egg' : '');
    var label = esc(seatAria(seat));
    if (!seat.free) {
      return '<button type="button" class="' + cls + '" disabled aria-label="' + label + '">' +
        '<span class="sm-chip-n">' + seat.n + '</span>' +
        '<span class="sm-chip-p">' + fmtMoney(seat.price) + '</span></button>';
    }
    return '<button type="button" class="' + cls + '" data-sm-seat="' + seat.n + '" ' +
      'aria-pressed="' + (selected ? 'true' : 'false') + '" aria-label="' + label + '">' +
      '<span class="sm-chip-n">' + seat.n + '</span>' +
      '<span class="sm-chip-p">' + fmtMoney(seat.price) + '</span>' +
      (seat.egg ? '<span class="sm-chip-star" aria-hidden="true">✨</span>' : '') +
      '</button>';
  }

  function listHtml(car) {
    var groups = groupsFor(car);
    var out = ['<div class="sm-list">'];
    for (var i = 0; i < groups.length; i++) {
      var seats = seatsOfKinds(car, groups[i].kinds);
      if (!seats.length) continue;
      var free = 0;
      for (var j = 0; j < seats.length; j++) if (seats[j].free) free++;
      out.push('<section class="sm-list-group">' +
        '<div class="sm-list-head"><h3>' + esc(groups[i].title) + '</h3>' +
        '<span><b>' + free + '</b> из ' + seats.length + ' свободно</span></div>' +
        '<div class="sm-list-grid">');
      for (var k = 0; k < seats.length; k++) out.push(listSeatHtml(seats[k]));
      out.push('</div></section>');
    }
    out.push('</div>');
    return out.join('');
  }

  function mainHtml(car) {
    if (!car) {
      return '<div class="sm-main"><div class="sm-empty">Схема вагона недоступна</div></div>';
    }
    if (state.view === 'list') {
      return '<div class="sm-main">' + listHtml(car) + '</div>';
    }
    return '<div class="sm-main">' +
      '<div class="sm-scheme-box">' +
        '<div class="sm-scrollhint"><span class="sm-scrollhint-ico" aria-hidden="true">↔</span>' +
          'Схему можно прокрутить</div>' +
        '<div class="sm-scroll">' + schemeSvg(car) + '</div>' +
      '</div>' +
      legendHtml() +
      '</div>';
  }

  function bodyHtml() {
    return '<div class="sm-body">' + mainHtml(state.car) + sideHtml() + '</div>';
  }

  /* ------------------------------------------------------------------ */
  /*  Рендер                                                             */
  /* ------------------------------------------------------------------ */

  function render() {
    if (!root) return;
    var oldBody = root.querySelector('.sm-body');
    var oldScrollTop = oldBody ? oldBody.scrollTop : 0;
    var oldScroller = root.querySelector('.sm-scroll');
    var oldScrollLeft = oldScroller ? oldScroller.scrollLeft : 0;

    root.innerHTML = '<div class="sm-card">' + headHtml(state.car) +
      carBarHtml() + bodyHtml() + '</div>';
    root.classList.toggle('sm-expanded', !!state.expanded);

    var newBody = root.querySelector('.sm-body');
    if (newBody) newBody.scrollTop = oldScrollTop;
    var newScroller = root.querySelector('.sm-scroll');
    if (newScroller) newScroller.scrollLeft = oldScrollLeft;

    var focusSel = state.pendingFocus;
    state.pendingFocus = '';
    if (focusSel) {
      var focusEl = root.querySelector(focusSel);
      if (focusEl && focusEl.focus) {
        try { focusEl.focus({ preventScroll: true }); } catch (err) { focusEl.focus(); }
      }
    }

    if (state.centerSel) {
      state.centerSel = false;
      setTimeout(centerSelected, 0);
    }
  }

  function centerSelected() {
    if (!root) return;
    var scroller = root.querySelector('.sm-scroll');
    if (!scroller) return;
    var seatEl = scroller.querySelector('.sm-seat.is-sel');
    if (!seatEl) return;
    if (scroller.scrollWidth <= scroller.clientWidth + 2) return;
    var box = scroller.getBoundingClientRect();
    var rect = seatEl.getBoundingClientRect();
    var target = scroller.scrollLeft + (rect.left - box.left) - (box.width - rect.width) / 2;
    var max = scroller.scrollWidth - scroller.clientWidth;
    if (target < 0) target = 0;
    if (target > max) target = max;
    scroller.scrollLeft = target;
  }

  /* ------------------------------------------------------------------ */
  /*  Взаимодействие                                                     */
  /* ------------------------------------------------------------------ */

  function closest(node, selector) {
    while (node && node !== root && node.nodeType === 1) {
      if (node.matches && node.matches(selector)) return node;
      node = node.parentNode;
    }
    return null;
  }

  function selectSeat(seat) {
    state.selected = seat;
    if (seat && seat.egg && !state.revealed[seat.n]) {
      state.revealed[seat.n] = true;
      state.foundEggs += 1;
    }
    state.centerSel = false;
  }

  function seatNoClicked(n) {
    var seat = state.seatIndex[n];
    if (!seat || !seat.free) return;
    if (state.selected && state.selected.n === n) {
      state.selected = null;
    } else {
      selectSeat(seat);
    }
    state.pendingFocus = '[data-sm-seat="' + n + '"]';
    render();
  }

  function applyCar(car, focusSelector) {
    state.car = car;
    state.selected = null;
    state.centerSel = false;
    indexSeats(car);
    state.pendingFocus = focusSelector;
    render();
  }

  function switchCar(delta) {
    if (!state.cars.length) return;
    var idx = state.cars.indexOf(state.car) + delta;
    if (idx < 0 || idx >= state.cars.length) return;
    applyCar(state.cars[idx], '[data-sm-act="' + (delta > 0 ? 'next' : 'prev') + '"]');
  }

  function switchCarTo(no) {
    var car = findCarByNo(no);
    if (!car || car === state.car) return;
    applyCar(car, '[data-sm-act="car"][data-sm-car="' + esc(no) + '"]');
  }

  function doConfirm() {
    var seat = state.selected;
    if (!seat) return;
    var car = state.car;
    var total = (typeof seat.price === 'number' ? seat.price : 0) * state.passengers;
    var payload = { carNo: car.no, seatNo: seat.n, seat: seat, total: total };
    var callback = state.onConfirm;
    destroy();
    if (callback) callback(payload);
  }

  function closeByUi() {
    if (!state) return;
    var callback = state.onClose;
    destroy();
    if (callback) callback();
  }

  function onRootClick(e) {
    if (!root || !state) return;
    var seatEl = closest(e.target, '.sm-seat');
    if (seatEl) {
      seatNoClicked(Number(seatEl.getAttribute('data-sm-seat')));
      return;
    }
    var chip = closest(e.target, '[data-sm-seat]');
    if (chip) {
      seatNoClicked(Number(chip.getAttribute('data-sm-seat')));
      return;
    }
    var actionEl = closest(e.target, '[data-sm-act]');
    if (!actionEl) return;
    var action = actionEl.getAttribute('data-sm-act');

    if (action === 'back' || action === 'close') { closeByUi(); return; }

    if (action === 'view') {
      state.view = state.view === 'scheme' ? 'list' : 'scheme';
      state.pendingFocus = '[data-sm-act="view"]';
      if (state.view === 'scheme' && state.selected) state.centerSel = true;
      render();
      return;
    }
    if (action === 'expand') {
      state.expanded = !state.expanded;
      state.pendingFocus = '[data-sm-act="expand"]';
      render();
      return;
    }
    if (action === 'prev') { switchCar(-1); return; }
    if (action === 'next') { switchCar(1); return; }
    if (action === 'car') { switchCarTo(actionEl.getAttribute('data-sm-car')); return; }
    if (action === 'confirm') { doConfirm(); return; }
    if (action === 'clear') {
      state.selected = null;
      state.centerSel = false;
      state.pendingFocus = '[data-sm-act="view"]';
      render();
      return;
    }
  }

  function getFocusable() {
    if (!root) return [];
    var nodes = root.querySelectorAll('button:not([disabled]), [tabindex="0"]');
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.getAttribute('aria-hidden') === 'true') continue;
      if (el.getClientRects && el.getClientRects().length) out.push(el);
    }
    return out;
  }

  function onRootKeydown(e) {
    if (!root || !state) return;
    if (e.key === 'Tab') {
      var items = getFocusable();
      if (!items.length) { e.preventDefault(); root.focus(); return; }
      var first = items[0];
      var last = items[items.length - 1];
      var active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || active === root || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      var seatEl = closest(e.target, '.sm-seat');
      if (seatEl) {
        e.preventDefault();
        seatNoClicked(Number(seatEl.getAttribute('data-sm-seat')));
      }
    }
  }

  /* Esc работает всегда, пока виджет открыт */
  function onDocumentKeydown(e) {
    if (!root || !state) return;
    if (e.key === 'Escape' || e.key === 'Esc') {
      e.preventDefault();
      closeByUi();
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Блокировка прокрутки body                                          */
  /* ------------------------------------------------------------------ */

  function lockScroll() {
    if (scrollLocked) return;
    scrollLocked = true;
    savedOverflow = document.body.style.overflow;
    savedPadding = document.body.style.paddingRight;
    var gap = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (gap > 0) document.body.style.paddingRight = gap + 'px';
  }

  function unlockScroll() {
    if (!scrollLocked) return;
    scrollLocked = false;
    document.body.style.overflow = savedOverflow || '';
    document.body.style.paddingRight = savedPadding || '';
  }

  /* ------------------------------------------------------------------ */
  /*  Открытие / закрытие                                                */
  /* ------------------------------------------------------------------ */

  function destroy() {
    if (root) {
      root.removeEventListener('click', onRootClick, false);
      root.removeEventListener('keydown', onRootKeydown, false);
      if (root.parentNode) root.parentNode.removeChild(root);
    }
    root = null;
    var previousFocus = state ? state.prevFocus : null;
    state = null;
    unlockScroll();
    if (previousFocus && previousFocus.focus && document.contains(previousFocus)) {
      try { previousFocus.focus({ preventScroll: true }); } catch (err) { previousFocus.focus(); }
    }
  }

  function open(opts) {
    opts = opts || {};
    if (root) destroy();

    var train = (opts.train && typeof opts.train === 'object') ? opts.train : {};
    var cars = [];
    if (train.cars && train.cars.length) {
      for (var i = 0; i < train.cars.length; i++) {
        if (train.cars[i] && typeof train.cars[i].no !== 'undefined') cars.push(train.cars[i]);
      }
    }

    state = {
      train: train,
      cars: cars,
      car: null,
      seatIndex: {},
      selected: null,
      view: 'scheme',
      expanded: false,
      centerSel: false,
      pendingFocus: '',
      passengers: Math.max(1, parseInt(opts.passengers, 10) || 1),
      foundEggs: Math.max(0, parseInt(opts.foundEggs, 10) || 0),
      revealed: {},
      onConfirm: typeof opts.onConfirm === 'function' ? opts.onConfirm : null,
      onClose: typeof opts.onClose === 'function' ? opts.onClose : null,
      prevFocus: document.activeElement
    };

    var initialCar = null;
    if (typeof opts.carNo !== 'undefined' && opts.carNo !== null) initialCar = findCarByNo(opts.carNo);
    if (!initialCar) initialCar = cars[0] || null;
    state.car = initialCar;
    if (initialCar) indexSeats(initialCar);

    root = document.createElement('div');
    root.className = 'sm-overlay';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'sm-dialog-title');
    root.setAttribute('tabindex', '-1');
    document.body.appendChild(root);
    root.addEventListener('click', onRootClick, false);
    root.addEventListener('keydown', onRootKeydown, false);

    lockScroll();

    if (initialCar && typeof opts.seatNo !== 'undefined' && opts.seatNo !== null) {
      var preset = findSeat(initialCar, opts.seatNo);
      if (preset && preset.free) {
        selectSeat(preset);
        state.centerSel = true;
      }
    }

    render();
    try { root.focus({ preventScroll: true }); } catch (err) { root.focus(); }
  }

  /* ------------------------------------------------------------------ */
  /*  Публичный API                                                      */
  /* ------------------------------------------------------------------ */

  document.addEventListener('keydown', onDocumentKeydown, false);

  global.SeatMap = {
    open: open,
    close: function () {
      if (root) destroy();
    }
  };
})(window);
