/* =====================================================================
   «В Пути» — данные для покупки билетов
   Города, направления, расписание поездов на дату, составные маршруты,
   вагоны/места, пасхалки и сборка объекта рейса для 3D-сцены.
   Подключается как обычный скрипт, публикует window.TrainData.
   ===================================================================== */
(function (global) {
'use strict';

/* ================= УТИЛИТЫ ================= */
var MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'нояб', 'дек'];
var MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
var MONTHS_NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
var WEEK_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
var WEEK_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

function pad2(n) { return n < 10 ? '0' + n : '' + n; }
function parseISO(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function toISO(dt) { return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate()); }
function todayISO() { return toISO(new Date()); }
function addDays(s, n) { var d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); }
function dayDiff(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }
function fmtDateShort(s) { var d = parseISO(s); return d.getDate() + ' ' + MONTHS_SHORT[d.getMonth()] + ', ' + WEEK_SHORT[d.getDay()]; }
function fmtDateFull(s) { var d = parseISO(s); return d.getDate() + ' ' + MONTHS_GEN[d.getMonth()] + ', ' + WEEK_FULL[d.getDay()]; }
function fmtDateMonth(s) { var d = parseISO(s); return MONTHS_NOM[d.getMonth()] + ' ' + d.getFullYear(); }
function fmtTime(min) { var m = ((Math.round(min) % 1440) + 1440) % 1440; return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60); }
function fmtDuration(min) {
  min = Math.max(0, Math.round(min));
  var d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  if (d > 0) return d + ' д ' + h + ' ч ' + m + ' м';
  if (h > 0) return h + ' ч ' + m + ' м';
  return m + ' м';
}
function money(n) {
  n = Math.max(0, Math.round(n));
  var s = String(n), out = '';
  for (var i = 0; i < s.length; i++) {
    if (i && (s.length - i) % 3 === 0) out += ' ';
    out += s.charAt(i);
  }
  return out + ' ₽';
}
function plural(n, forms) {
  var a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}
function hashStr(s) {
  var h = 2166136261;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  var a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function round10(n) { return Math.round(n / 10) * 10; }

/* ================= ГОРОДА ================= */
var CITIES = {
  msk: { id: 'msk', name: 'Москва', region: 'Москва', lm: ['Собор Василия Блаженного', 'Останкинская башня'] },
  tver: { id: 'tver', name: 'Тверь', region: 'Тверская область', lm: ['Тверской путевой дворец'] },
  bol: { id: 'bol', name: 'Бологое', region: 'Тверская область', lm: [] },
  spb: { id: 'spb', name: 'Санкт-Петербург', region: 'Санкт-Петербург', lm: ['Петропавловский собор', 'Исаакиевский собор'] },
  vld: { id: 'vld', name: 'Владимир', region: 'Владимирская область', lm: ['Золотые ворота'] },
  nn: { id: 'nn', name: 'Нижний Новгород', region: 'Нижегородская область', lm: ['Нижегородский кремль'] },
  kzn: { id: 'kzn', name: 'Казань', region: 'Татарстан', lm: ['Казанский кремль'] },
  ptz: { id: 'ptz', name: 'Петрозаводск', region: 'Карелия', lm: ['Онежская набережная'] },
  kem: { id: 'kem', name: 'Кемь', region: 'Карелия', lm: ['Успенский собор'] },
  mur: { id: 'mur', name: 'Мурманск', region: 'Мурманская область', lm: ['Памятник «Алёша»'] }
};
var CITY_LIST = Object.keys(CITIES).map(function (k) { return CITIES[k]; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ru'); });

/* ================= НАПРАВЛЕНИЯ (КОРИДОРЫ) ================= */
var CAR_LABELS = { platzkart: 'Плацкарт', coupe: 'Купе' };
var MIN_MULT = { platzkart: 0.70, coupe: 0.72 };

var CORRIDORS = {
  'msk-spb': {
    key: '002А', title: 'Москва — Санкт-Петербург', baseDur: 480,
    price: { coupe: 4200, platzkart: 2400 },
    stations: [
      { city: 'msk', t: 0 }, { city: 'tver', t: 110 }, { city: 'bol', t: 220 }, { city: 'spb', t: 480 }
    ],
    patterns: [
      { number: '002А', back: '001А', name: 'Красная стрела', brand: 'Фирменный', classes: ['coupe'], cars: { coupe: 4 }, depF: 1435, depB: 1435, dur: 480 },
      { number: '004А', back: '003А', name: 'Экспресс', brand: 'Скоростной', classes: ['coupe', 'platzkart'], cars: { coupe: 2, platzkart: 4 }, depF: 400, depB: 415, dur: 465 },
      { number: '028А', back: '027А', name: 'Северная Пальмира', brand: 'Фирменный', classes: ['coupe'], cars: { coupe: 5 }, depF: 1350, depB: 1330, dur: 505 },
      { number: '038А', back: '037А', name: 'Две столицы', brand: '', classes: ['coupe', 'platzkart'], cars: { coupe: 2, platzkart: 5 }, depF: 785, depB: 770, dur: 525 },
      { number: '054А', back: '053А', name: 'Смена', brand: '', classes: ['platzkart'], cars: { platzkart: 5 }, depF: 1120, depB: 1100, dur: 590 },
      { number: '064А', back: '063А', name: 'Ночной экспресс', brand: '', classes: ['coupe', 'platzkart'], cars: { coupe: 1, platzkart: 3 }, depF: 40, depB: 40, dur: 540 }
    ]
  },
  'msk-kzn': {
    key: '016Г', title: 'Москва — Казань', baseDur: 706,
    price: { coupe: 5200, platzkart: 3100 },
    stations: [
      { city: 'msk', t: 0 }, { city: 'vld', t: 150 }, { city: 'nn', t: 360 }, { city: 'kzn', t: 706 }
    ],
    patterns: [
      { number: '016Г', back: '015Г', name: 'Премиум', brand: 'Фирменный', classes: ['coupe', 'platzkart'], cars: { coupe: 2, platzkart: 4 }, depF: 450, depB: 420, dur: 706 },
      { number: '020Г', back: '019Г', name: 'Татарстан', brand: 'Фирменный', classes: ['coupe', 'platzkart'], cars: { coupe: 2, platzkart: 3 }, depF: 1160, depB: 1140, dur: 760 },
      { number: '050Г', back: '049Г', name: 'Казанский экспресс', brand: '', classes: ['platzkart'], cars: { platzkart: 5 }, depF: 790, depB: 760, dur: 800 },
      { number: '118Г', back: '117Г', name: 'Волга', brand: '', classes: ['coupe', 'platzkart'], cars: { coupe: 1, platzkart: 4 }, depF: 1335, depB: 1310, dur: 830 }
    ]
  },
  'spb-mur': {
    key: '350А', title: 'Санкт-Петербург — Мурманск', baseDur: 1514,
    price: { coupe: 6800, platzkart: 4200 },
    stations: [
      { city: 'spb', t: 0 }, { city: 'ptz', t: 420 }, { city: 'kem', t: 900 }, { city: 'mur', t: 1514 }
    ],
    patterns: [
      { number: '350А', back: '349А', name: 'Северная столица', brand: 'Фирменный', classes: ['coupe', 'platzkart'], cars: { coupe: 2, platzkart: 5 }, depF: 1090, depB: 1080, dur: 1514 },
      { number: '012А', back: '011А', name: 'Заполярье', brand: '', classes: ['coupe', 'platzkart'], cars: { coupe: 2, platzkart: 4 }, depF: 510, depB: 550, dur: 1450 },
      { number: '286А', back: '285А', name: 'Полярный экспресс', brand: 'Фирменный', classes: ['coupe', 'platzkart'], cars: { coupe: 3, platzkart: 3 }, depF: 1420, depB: 1390, dur: 1560 },
      { number: '290А', back: '289А', name: 'Полярная ночь', brand: '', classes: ['platzkart'], cars: { platzkart: 6 }, depF: 905, depB: 870, dur: 1500 }
    ]
  }
};
var CORRIDOR_KEYS = Object.keys(CORRIDORS);
var TRANSFER_PENALTY = 50; // минут на пересадку при поиске пути

/* ================= ГЕОМЕТРИЯ / INIT ================= */
var ROUTES_GEO = null;
function init(opts) {
  ROUTES_GEO = (opts && opts.routes) || null;
}

/* ================= ГЕНЕРАЦИЯ РЕЙСОВ (НИТОК) ================= */
var serviceCache = {};
var trainCache = {};

function planForPattern(p) {
  var plan = [], no = 1, order = ['coupe', 'platzkart'];
  for (var oi = 0; oi < order.length; oi++) {
    var cls = order[oi], cnt = (p.cars && p.cars[cls]) || 0;
    for (var i = 0; i < cnt; i++) plan.push({ no: no++, cls: cls, type: cls });
  }
  return plan;
}

function servicesFor(corridorId, date, dir) {
  var key = corridorId + '|' + date + '|' + dir;
  if (serviceCache[key]) return serviceCache[key];
  var c = CORRIDORS[corridorId];
  var weekday = parseISO(date).getDay();
  var weekendF = (weekday === 0 || weekday === 6) ? 1.06 : (weekday === 5 ? 1.03 : 1);
  var out = c.patterns.map(function (p) {
    var seed = hashStr([date, corridorId, dir, p.number, p.back].join('|'));
    var r = rng(seed);
    var isF = dir > 0;
    var depStart = Math.round((isF ? p.depF : p.depB) + (r() - 0.5) * 24);
    depStart = clamp(depStart, 0, 1439);   // не переносим ночные поезда на следующую дату
    var dur = Math.round(p.dur * (0.97 + r() * 0.06) / 5) * 5;
    var baseStops = isF ? c.stations : c.stations.slice().reverse();
    var stops = baseStops.map(function (s) {
      var ratio = isF ? (s.t / c.baseDur) : ((c.baseDur - s.t) / c.baseDur);
      return { city: s.city, t: Math.round(ratio * dur) };
    });
    var brandF = p.brand === 'Фирменный' ? 1.22 : p.brand === 'Скоростной' ? 1.12 : 1;
    var classPrice = {};
    p.classes.forEach(function (cls) {
      var rp = rng(hashStr([date, corridorId, p.number, cls].join('|')));
      classPrice[cls] = round10(c.price[cls] * brandF * weekendF * (0.94 + rp() * 0.12));
    });
    return {
      uid: [date, corridorId, dir, p.number].join('|'),
      date: date, corridorId: corridorId, dir: dir,
      number: isF ? p.number : p.back, name: p.name, brand: p.brand,
      depStart: depStart, dur: dur, stops: stops,
      classes: p.classes.slice(), carPlan: planForPattern(p), classPrice: classPrice
    };
  });
  serviceCache[key] = out;
  return out;
}

function occupancyBias(uid, brand) {
  var r = rng(hashStr(uid + '|bias'));
  return (brand === 'Фирменный' ? 0.08 : 0) + (r() - 0.4) * 0.1;
}
function carOcc(train, carNo) {
  var r = rng(hashStr(train.uid + '|occ|' + carNo));
  return clamp(0.20 + r() * 0.42 + (train.occupancyBias || 0), 0.15, 0.80);
}
function isSeatFree(train, carNo, n) {
  var r = rng(hashStr(train.uid + '|seat|' + carNo + '|' + n));
  return r() > carOcc(train, carNo);
}
function seatsInCar(type) { return type === 'coupe' ? 36 : 54; }

function carPlansByClass(carPlan) {
  var out = { platzkart: [], coupe: [] };
  carPlan.forEach(function (c) {
    if (c.cls === 'coupe') out.coupe.push({ no: c.no, type: 'coupe' });
    else out.platzkart.push({ no: c.no, type: 'platzkart' });
  });
  return out;
}
function freeCountFor(train, cls) {
  var plan = train.carPlans[cls] || [], total = 0;
  for (var i = 0; i < plan.length; i++) {
    var cap = seatsInCar(plan[i].type);
    for (var n = 1; n <= cap; n++) if (isSeatFree(train, plan[i].no, n)) total++;
  }
  return total;
}

var TRAIN_PRICE = null; // заглушка-заполнитель
function scalePrice(base, segDur, fullDur) {
  return round10(base * Math.pow(segDur / Math.max(1, fullDur), 0.85));
}

function makeOffers(train) {
  train.offers = train.classes.map(function (cls) {
    var plan = train.carPlans[cls] || [];
    return {
      key: cls, label: CAR_LABELS[cls],
      priceFrom: round10(train.classPrice[cls] * MIN_MULT[cls]),
      carsCount: plan.length,
      carNos: plan.map(function (c) { return c.no; }),
      freeCount: freeCountFor(train, cls)
    };
  });
  return train;
}

function collectLandmarks(legs) {
  var names = [], seen = {};
  legs.forEach(function (leg) {
    leg.stops.forEach(function (st) {
      var city = CITIES[st.cityId || st.city];
      if (!city) return;
      (city.lm || []).forEach(function (n) { if (!seen[n]) { seen[n] = 1; names.push(n); } });
    });
  });
  return names;
}

/* ---------- прямые поезда ---------- */
function corridorFor(fromCity, toCity) {
  for (var i = 0; i < CORRIDOR_KEYS.length; i++) {
    var c = CORRIDORS[CORRIDOR_KEYS[i]];
    var a = -1, b = -1;
    for (var j = 0; j < c.stations.length; j++) {
      if (c.stations[j].city === fromCity) a = j;
      if (c.stations[j].city === toCity) b = j;
    }
    if (a >= 0 && b >= 0) return { corridor: c, id: CORRIDOR_KEYS[i], a: a, b: b };
  }
  return null;
}

function makeLegFromService(corridorId, svc, i, j) {
  var segDur = svc.stops[j].t - svc.stops[i].t;
  var fromName = CITIES[svc.stops[i].city].name, toName = CITIES[svc.stops[j].city].name;
  var stops = svc.stops.slice(i, j + 1).map(function (s) {
    return { cityId: s.city, name: CITIES[s.city].name, t: s.t - svc.stops[i].t };
  });
  return {
    corridorId: corridorId, dir: svc.dir, number: svc.number, name: svc.name, brand: svc.brand,
    fromCityId: svc.stops[i].city, toCityId: svc.stops[j].city, from: fromName, to: toName,
    depAbs: svc.depStart + svc.stops[i].t, dur: segDur, stops: stops,
    serviceUid: svc.uid, fromIdx: i, toIdx: j
  };
}

function segmentInstances(corridorId, dir, fromCity, toCity, date) {
  // берём нитки выбранной даты и предыдущей: поезд, идущий через промежуточную
  // станцию, мог отправиться вчера и попасть на выбранный день
  var res = [];
  [addDays(date, -1), date].forEach(function (svcDate) {
    servicesFor(corridorId, svcDate, dir).forEach(function (svc) {
      var i = -1, j = -1;
      for (var k = 0; k < svc.stops.length; k++) {
        if (svc.stops[k].city === fromCity) i = k;
        if (svc.stops[k].city === toCity) j = k;
      }
      if (i < 0 || j < 0 || i >= j) return;
      var shift = dayDiff(svcDate, date) * 1440;
      var depAbs = svc.depStart + svc.stops[i].t - shift;
      if (depAbs < 0 || depAbs >= 1440) return;
      res.push({ svc: svc, i: i, j: j, depAbs: depAbs, dur: svc.stops[j].t - svc.stops[i].t });
    });
  });
  return res;
}

function directTrains(fromCity, toCity, date) {
  var hit = corridorFor(fromCity, toCity);
  if (!hit) return [];
  var dir = hit.a < hit.b ? 1 : -1;
  var out = [], seen = {};
  segmentInstances(hit.id, dir, fromCity, toCity, date).forEach(function (inst) {
    var svc = inst.svc;
    var leg = makeLegFromService(hit.id, svc, inst.i, inst.j);
    leg.fromIdx = hit.a; leg.toIdx = hit.b;   // канонические индексы станций коридора
    leg.depAbs = inst.depAbs;
    var classPrice = {};
    svc.classes.forEach(function (cls) {
      classPrice[cls] = scalePrice(svc.classPrice[cls], inst.dur, svc.dur);
    });
    var dedupe = svc.number + '|' + fromCity + '|' + toCity + '|' + inst.depAbs;
    if (seen[dedupe]) return;
    seen[dedupe] = 1;
    var train = {
      uid: [date, hit.id, svc.number, fromCity, toCity, inst.depAbs].join('|'),
      number: svc.number, name: svc.name, brand: svc.brand,
      fromCityId: fromCity, toCityId: toCity, from: leg.from, to: leg.to,
      date: date, depAbs: inst.depAbs, arrAbs: inst.depAbs + inst.dur,
      depMin: inst.depAbs % 1440, dur: inst.dur,
      dayOffset: Math.floor((inst.depAbs + inst.dur) / 1440),
      composite: false, transfers: [], legs: [leg],
      classes: svc.classes.slice(), classPrice: classPrice,
      carPlans: carPlansByClass(svc.carPlan),
      landmarks: collectLandmarks([leg]),
      note: null,
      occupancyBias: 0
    };
    train.occupancyBias = occupancyBias(train.uid, svc.brand);
    makeOffers(train);
    out.push(train);
  });
  return out;
}

/* ---------- поиск пути по сети для составных маршрутов ---------- */
var ADJ = null;
function buildAdj() {
  if (ADJ) return ADJ;
  ADJ = {};
  CORRIDOR_KEYS.forEach(function (cid) {
    var c = CORRIDORS[cid];
    for (var i = 0; i < c.stations.length - 1; i++) {
      var s1 = c.stations[i], s2 = c.stations[i + 1];
      var w = s2.t - s1.t;
      (ADJ[s1.city] = ADJ[s1.city] || []).push({ to: s2.city, corridorId: cid, dir: 1, weight: w, fromIdx: i, toIdx: i + 1 });
      (ADJ[s2.city] = ADJ[s2.city] || []).push({ to: s1.city, corridorId: cid, dir: -1, weight: w, fromIdx: i + 1, toIdx: i });
    }
  });
  return ADJ;
}

function findPath(fromCity, toCity) {
  var adj = buildAdj();
  // состояние: город + текущий коридор (чтобы штрафовать пересадку)
  var startKey = fromCity + '|';
  var dist = {}, prev = {}, pq = [[0, startKey, null]];
  dist[startKey] = 0;
  var best = null;
  while (pq.length) {
    pq.sort(function (a, b) { return a[0] - b[0]; });
    var cur = pq.shift();
    var d = cur[0], st = cur[1];
    if (d > (dist[st] === undefined ? Infinity : dist[st])) continue;
    var parts = st.split('|'), city = parts[0], cor = parts[1] || '';
    if (city === toCity) { best = st; break; }
    var edges = adj[city] || [];
    for (var e = 0; e < edges.length; e++) {
      var edge = edges[e];
      var penalty = (cor && cor !== edge.corridorId) ? TRANSFER_PENALTY : 0;
      var nd = d + edge.weight + penalty;
      var nk = edge.to + '|' + edge.corridorId;
      if (nd < (dist[nk] === undefined ? Infinity : dist[nk])) {
        dist[nk] = nd; prev[nk] = { state: st, edge: edge };
        pq.push([nd, nk]);
      }
    }
  }
  if (!best) return null;
  var edgesOut = [], st2 = best;
  while (prev[st2]) { edgesOut.unshift(prev[st2].edge); st2 = prev[st2].state; }
  // группируем подряд идущие рёбра одного коридора и направления в ноги маршрута
  var legs = [], group = null;
  edgesOut.forEach(function (edge) {
    if (group && group.corridorId === edge.corridorId && group.dir === edge.dir) {
      group.toCity = edge.to; group.toIdx = edge.toIdx;
    } else {
      if (group) legs.push(group);
      group = {
        corridorId: edge.corridorId, dir: edge.dir,
        fromCity: edge.to, fromIdx: edge.toIdx,
        toCity: edge.to, toIdx: edge.toIdx
      };
      // начальный город группы — откуда идём
      group.fromCity = (ADJ[edge.to] ? null : null);
    }
  });
  if (group) legs.push(group);
  // восстановим from/to корректно по рёбрам
  legs = [];
  var g = null;
  edgesOut.forEach(function (edge) {
    if (!g || g.corridorId !== edge.corridorId || g.dir !== edge.dir) {
      if (g) legs.push(g);
      g = { corridorId: edge.corridorId, dir: edge.dir, fromIdx: edge.fromIdx, toIdx: edge.toIdx, fromCity: null, toCity: null };
    } else {
      g.toIdx = edge.toIdx;
    }
  });
  if (g) legs.push(g);
  var cityAt = function (cityId) { return cityId; };
  // from/to городов восстановим по каноническим станциям коридора
  legs.forEach(function (lg) {
    var c = CORRIDORS[lg.corridorId];
    lg.fromCity = c.stations[lg.fromIdx].city;
    lg.toCity = c.stations[lg.toIdx].city;
  });
  return legs;
}

/* ---------- составные маршруты ---------- */
function compositeTrains(fromCity, toCity, date) {
  var path = findPath(fromCity, toCity);
  if (!path || path.length < 2) return [];
  var legSvc = path.map(function (leg) { return servicesFor(leg.corridorId, date, leg.dir); });
  var segs = path.map(function (leg, li) {
    if (li === 0) {
      return segmentInstances(leg.corridorId, leg.dir, leg.fromCity, leg.toCity, date).map(function (inst) {
        return { svc: inst.svc, i: inst.i, j: inst.j, depT: inst.depAbs, dur: inst.dur };
      });
    }
    return legSvc[li].map(function (svc) {
      var i = -1, j = -1;
      for (var k = 0; k < svc.stops.length; k++) {
        if (svc.stops[k].city === leg.fromCity) i = k;
        if (svc.stops[k].city === leg.toCity) j = k;
      }
      if (i < 0 || j < 0 || i >= j) return null;
      return { svc: svc, i: i, j: j, depT: svc.depStart + svc.stops[i].t, dur: svc.stops[j].t - svc.stops[i].t };
    }).filter(Boolean);
  });
  if (segs.some(function (a) { return !a.length; })) return [];
  var out = [], used = {};
  var firsts = segs[0].slice().sort(function (a, b) { return a.depT - b.depT; });
  for (var fi = 0; fi < firsts.length && out.length < 4; fi++) {
    var first = firsts[fi];
    if (first.depT >= 1440) continue;
    var chosen = [{ seg: first, depAbs: first.depT, arrAbs: first.depT + first.dur }];
    var ok = true;
    for (var li = 1; li < segs.length; li++) {
      var want = chosen[li - 1].arrAbs + TRANSFER_PENALTY;
      var best = null;
      for (var si = 0; si < segs[li].length; si++) {
        for (var shift = 0; shift <= 2; shift++) {
          var cand = segs[li][si];
          var dep = cand.depT + shift * 1440;
          if (dep >= want && dep <= want + 12 * 60) {
            if (!best || dep < best.depAbs) best = { seg: cand, depAbs: dep, arrAbs: dep + cand.dur };
          }
        }
      }
      if (!best) { ok = false; break; }
      chosen.push(best);
    }
    if (!ok) continue;
    var legs = chosen.map(function (ch, li) {
      var leg = path[li], seg = ch.seg, svc = seg.svc;
      var stops = svc.stops.slice(seg.i, seg.j + 1).map(function (s) {
        return { cityId: s.city, name: CITIES[s.city].name, t: s.t - svc.stops[seg.i].t };
      });
      var c = CORRIDORS[leg.corridorId];
      return {
        corridorId: leg.corridorId, dir: leg.dir, number: svc.number, name: svc.name, brand: svc.brand,
        fromCityId: c.stations[leg.fromIdx].city, toCityId: c.stations[leg.toIdx].city,
        from: CITIES[c.stations[leg.fromIdx].city].name, to: CITIES[c.stations[leg.toIdx].city].name,
        depAbs: ch.depAbs, arrAbs: ch.arrAbs, dur: ch.arrAbs - ch.depAbs, stops: stops,
        serviceUid: svc.uid, fromIdx: leg.fromIdx, toIdx: leg.toIdx,
        classes: svc.classes.slice(), svcClassPrice: svc.classPrice, svcDur: svc.dur,
        carPlan: svc.carPlan
      };
    });
    // классы, которые есть во всех ногах
    var common = legs[0].classes.filter(function (cls) {
      return legs.every(function (lg) { return lg.classes.indexOf(cls) >= 0; });
    });
    if (!common.length) common = [legs[0].classes[0] || 'platzkart'];
    var classPrice = {};
    common.forEach(function (cls) {
      var sum = 0;
      legs.forEach(function (lg) {
        var base = lg.svcClassPrice[cls];
        if (base === undefined) base = lg.svcClassPrice[lg.classes[0]] * 1.25;
        sum += scalePrice(base, lg.dur, lg.svcDur);
      });
      classPrice[cls] = round10(sum);
    });
    var transfers = [];
    for (var ti = 1; ti < legs.length; ti++) {
      transfers.push({ city: legs[ti - 1].toCityId, cityName: legs[ti - 1].to, waitMin: Math.round(legs[ti].depAbs - legs[ti - 1].arrAbs) });
    }
    var totalDep = legs[0].depAbs, totalArr = legs[legs.length - 1].arrAbs;
    var uid = [date, fromCity, toCity, legs.map(function (l) { return l.serviceUid; }).join('~')].join('|');
    if (used[uid]) continue;
    used[uid] = 1;
    var train = {
      uid: uid,
      number: legs[0].number + ' · ' + legs[1].number + (legs.length > 2 ? ' · ' + legs[2].number : ''),
      name: legs[0].name,
      brand: legs[0].brand,
      fromCityId: fromCity, toCityId: toCity, from: legs[0].from, to: legs[legs.length - 1].to,
      date: date, depAbs: totalDep, arrAbs: totalArr, depMin: totalDep % 1440,
      dur: totalArr - totalDep, dayOffset: Math.floor(totalArr / 1440),
      composite: true, legs: legs, transfers: transfers,
      classes: common, classPrice: classPrice,
      carPlans: carPlansByClass(legs[0].carPlan),
      landmarks: collectLandmarks(legs),
      note: 'Составной маршрут: ' + legs.length + ' ' + plural(legs.length, ['поезд', 'поезда', 'поездов']) +
        (transfers.length ? ', пересадка ' + transfers.map(function (t) { return 'в ' + t.cityName; }).join(' и ') : '') +
        '. Место выбирается в первом поезде.',
      occupancyBias: 0
    };
    train.occupancyBias = occupancyBias(train.uid, train.brand);
    makeOffers(train);
    out.push(train);
  }
  out.sort(function (a, b) { return a.depAbs - b.depAbs; });
  return out;
}

function getDirectionInfo(fromCity, toCity) {
  if (!CITIES[fromCity] || !CITIES[toCity]) return { ok: false, reason: 'unknown-city' };
  if (fromCity === toCity) return { ok: false, reason: 'same-city' };
  var hit = corridorFor(fromCity, toCity);
  if (hit) return { ok: true, direct: true, composite: false, transfers: [], title: CITIES[fromCity].name + ' → ' + CITIES[toCity].name };
  var path = findPath(fromCity, toCity);
  if (!path) return { ok: false, reason: 'no-route' };
  var transfers = [], seen = {};
  for (var i = 1; i < path.length; i++) {
    var name = CITIES[path[i - 1].toCity].name;
    if (!seen[name]) { seen[name] = 1; transfers.push(name); }
  }
  return { ok: true, direct: false, composite: true, transfers: transfers, legs: path.length, title: CITIES[fromCity].name + ' → ' + CITIES[toCity].name };
}

/* ================= МЕСТА И ПАСХАЛКИ ================= */
function seatKind(type, n) {
  if (type === 'coupe') {
    var lower = n % 2 === 1;
    return lower ? { kind: 'coupe-lower', label: 'Нижнее место', mult: 1.0, window: true } : { kind: 'coupe-upper', label: 'Верхнее место', mult: 0.72, window: false };
  }
  if (n <= 36) {
    var mainLower = n % 2 === 1;
    return mainLower ? { kind: 'main-lower', label: 'Нижняя полка', mult: 1.0, window: true } : { kind: 'main-upper', label: 'Верхняя полка', mult: 0.82, window: false };
  }
  var sideLower = n % 2 === 1;
  return sideLower ? { kind: 'side-lower', label: 'Боковая нижняя полка', mult: 0.88, window: true } : { kind: 'side-upper', label: 'Боковая верхняя полка', mult: 0.70, window: false };
}

var EGG_CATALOG = [
  { code: 'tea', icon: '🍵', title: 'Чайная полка', text: 'Проводница принесёт чай именно сюда — проверено тремя поколениями пассажиров. Не забудьте про ложку.' },
  { code: 'cat', icon: '🐈', title: 'Здесь спит кот', text: 'На этом месте уже двадцать лет ездит кот проводницы. Если проснётся — уступите, у него бессонница.' },
  { code: 'luck', icon: '🍀', title: 'Счастливое место', text: 'Если трижды постучать по столику, поезд придёт вовремя. Проверять не советуем, но вдруг.' },
  { code: 'romance', icon: '🌙', title: 'Романтика', text: 'Ночью из окна видны огни станций, как созвездия. Плед не входит в стоимость, но история — да.' },
  { code: 'steward', icon: '🧑‍✈️', title: 'Под присмотром', text: 'Ближе всех к проводнице: есть шанс первым получить свежее бельё и свежие новости вагона.' },
  { code: 'music', icon: '🎸', title: 'Концерт в тамбуре', text: 'Кто-то за стенкой каждый вечер поёт под гитару. Раз в жизни это мило.' },
  { code: 'pie', icon: '🥧', title: 'Легенда о пирожках', text: 'На станции, где поезд стоит двадцать минут, продают лучшие пирожки. Место у выхода — стратегическое.' },
  { code: 'bridge', icon: '🌉', title: 'Под мостом', text: 'В полночь поезд проедет под старым мостом. Загадайте желание — это работает, если верить машинисту.' },
  { code: 'stars', icon: '✨', title: 'Звёздный люк', text: 'Верхняя полка ближе всего к небу. Ностальгия по детству прилагается бесплатно.' },
  { code: 'sunrise', icon: '🌅', title: 'Рассвет', text: 'Если повернуть голову вправо на рассвете, можно увидеть, как просыпается страна. Очень вдохновляет.' },
  { code: 'spoon', icon: '🥄', title: 'Тайна ложек', text: 'В вагоне-ресторане говорят, что ложки приходят сюда жить. Одну так и не нашли.' },
  { code: 'trains', icon: '🚂', title: 'Счёт встречных', text: 'Отсюда лучше всего считать встречные составы. Рекорд вагона — 47 за ночь.' },
  { code: 'window-msg', icon: '🪟', title: 'Место у окна', text: 'Самое ценное в поезде — не место, а вид. Вам доверили и то, и другое.' },
  { code: 'conductor', icon: '🔔', title: 'Тайный звонок', text: 'Если позвонить в звонок у проводницы дважды, она точно улыбнётся. Мы проверяли.' }
];
var GOLD_EGG = { code: 'gold', icon: '🏆', title: 'Золотая пасхалка', text: 'Говорят, это место хранит удачу всего поезда. Берегите её и никому не рассказывайте.', rare: true };
var SPECIAL_SEATS = [13, 21, 38, 54, 7];

function makeEgg(train, seat) {
  var h = hashStr(train.uid + '|egg|' + seat.n);
  var r = rng(h);
  if (h % 31 === 0) return GOLD_EGG;
  if (seat.window && r() < 0.55) {
    var lms = train.landmarks || [];
    var lm = lms.length ? lms[h % lms.length] : 'проплывающие берёзы и станции';
    return {
      code: 'view', icon: '🪟', title: 'Что видно из окна',
      text: 'Когда поедем, отсюда будет видно: ' + lm + '. Не проспите — это ваша пасхалка.'
    };
  }
  var idx = h % EGG_CATALOG.length;
  var e = EGG_CATALOG[idx];
  return { code: e.code, icon: e.icon, title: e.title, text: e.text };
}

function buildSeat(train, carNo, type, n, basePrice) {
  var k = seatKind(type, n);
  var r = rng(hashStr(train.uid + '|price|' + carNo + '|' + n));
  var price = round10(basePrice * k.mult + (r() - 0.5) * 40);
  price = Math.max(790, price);
  var free = isSeatFree(train, carNo, n);
  var seat = {
    n: n, free: free, kind: k.kind, label: k.label, price: price, window: k.window, egg: null
  };
  if (free) {
    var bonus = SPECIAL_SEATS.indexOf(n) >= 0 ? 0.35 : 0.0;
    var er = rng(hashStr(train.uid + '|eggroll|' + carNo + '|' + n));
    if (er() < 0.16 + bonus) seat.egg = makeEgg(train, seat);
  }
  return seat;
}

function getCars(train, cls) {
  if (!train.carCache) train.carCache = {};
  if (train.carCache[cls]) return train.carCache[cls];
  var plan = train.carPlans[cls] || [];
  var base = train.classPrice[cls] || 2000;
  var cars = plan.map(function (c) {
    var cap = seatsInCar(c.type), seats = [], freeCount = 0, hasEgg = false;
    for (var n = 1; n <= cap; n++) {
      var seat = buildSeat(train, c.no, c.type, n, base);
      if (seat.free) freeCount++;
      if (seat.egg) hasEgg = true;
      seats.push(seat);
    }
    // гарантируем хотя бы одну пасхалку в свободных местах
    if (!hasEgg) {
      var best = null, bestH = 0;
      seats.forEach(function (s) {
        if (s.free) { var h = hashStr(train.uid + '|eg|' + c.no + '|' + s.n); if (h > bestH) { bestH = h; best = s; } }
      });
      if (best) best.egg = makeEgg(train, best);
    }
    return {
      no: c.no, type: c.type, typeLabel: CAR_LABELS[cls], classKey: cls,
      seats: seats, freeCount: freeCount, priceFrom: Math.min.apply(null, seats.map(function (s) { return s.price; }))
    };
  });
  train.carCache[cls] = cars;
  return cars;
}

/* ================= СБОРКА РЕЙСА ДЛЯ 3D ================= */
function geometryFor(corridorId) {
  if (!ROUTES_GEO) throw new Error('TrainData не инициализирован геометрией (init)');
  var key = CORRIDORS[corridorId].key;
  var g = ROUTES_GEO[key];
  if (!g || !g.path) throw new Error('Нет геометрии для ' + key);
  return g;
}

function buildScheduledRide(run, fromCity, toCity, date) {
  var hit = corridorFor(fromCity, toCity);
  if (!ROUTES_GEO || !hit || !Number.isFinite(run.duration) || run.duration <= 0) return null;
  var geometry = geometryFor(hit.id);
  var path = geometry.path.slice(geometry.si[Math.min(hit.a, hit.b)], geometry.si[Math.max(hit.a, hit.b)] + 1);
  if (hit.a > hit.b) path.reverse();
  return {
    id: run.number,
    name: 'Рейс по расписанию',
    from: CITIES[fromCity].name,
    to: CITIES[toCity].name,
    dep: run.departure,
    durMin: run.duration,
    stations: [run.departureStation, run.arrivalStation],
    t: [0, run.duration],
    dwell: [0, 0],
    si: [0, path.length - 1],
    path: path,
    cars: 3,
    dateLabel: fmtDateShort(date),
    scheduled: true
  };
}

function buildRideRoute(train, cls) {
  cls = cls || train.classes[0];
  var c = CORRIDORS[train.legs[0].corridorId];
  var path = [], si = [], stations = [], times = [], dwell = [];
  var legCache = [];
  train.legs.forEach(function (leg, li) {
    var g = geometryFor(leg.corridorId);
    var corr = CORRIDORS[leg.corridorId];
    var a = leg.fromIdx, b = leg.toIdx;
    var slice, localSi = [];
    if (a < b) {
      slice = g.path.slice(g.si[a], g.si[b] + 1);
      for (var k = a; k <= b; k++) localSi.push(g.si[k] - g.si[a]);
    } else {
      slice = g.path.slice(g.si[b], g.si[a] + 1).reverse();
      for (var k2 = a; k2 >= b; k2--) localSi.push(g.si[a] - g.si[k2]);
    }
    var legStops = leg.stops;
    if (li === 0) {
      path = slice.map(function (p) { return [p[0], p[1]]; });
      si = localSi.slice();
      stations = legStops.map(function (s) { return s.name; });
      times = legStops.map(function (s) { return s.t; });
      dwell = legStops.map(function (s, i) { return (i === 0 || i === legStops.length - 1) ? 0 : 3; });
    } else {
      var wait = Math.max(0, Math.round(leg.depAbs - train.legs[li - 1].arrAbs));
      dwell[dwell.length - 1] = wait;
      var skip = 0;
      if (slice.length && path.length &&
          Math.abs(path[path.length - 1][0] - slice[0][0]) < 1e-6 &&
          Math.abs(path[path.length - 1][1] - slice[0][1]) < 1e-6) skip = 1;
      var offset = path.length - skip;
      for (var p = skip; p < slice.length; p++) path.push([slice[p][0], slice[p][1]]);
      for (var q = 1; q < localSi.length; q++) si.push(offset + localSi[q]);
      var prevT = times[times.length - 1];
      for (var s2 = 1; s2 < legStops.length; s2++) {
        stations.push(legStops[s2].name);
        times.push(prevT + wait + legStops[s2].t);
        dwell.push(s2 === legStops.length - 1 ? 0 : 3);
      }
    }
  });
  var classKey = cls;
  var isCoupe = classKey === 'coupe';
  var carType = isCoupe ? 'coupe' : 'platzkart';
  var carNumbers = (train.carPlans[classKey] || []).map(function (car) { return car.no; });
  var route = {
    id: train.number,
    name: train.name,
    from: train.from, to: train.to,
    dep: fmtTime(train.depMin),
    durMin: times[times.length - 1],
    stations: stations, t: times, dwell: dwell, si: si, path: path,
    cars: carNumbers.length || 1, carNumbers: carNumbers,
    carType: carType,
    loco: train.legs[0].corridorId === 'spb-mur' ? 'classic' : 'ep',
    delay: 0,
    dateLabel: fmtDateShort(train.date),
    composite: !!train.composite,
    transfers: train.transfers || [],
    train: {
      uid: train.uid, number: train.number, name: train.name, date: train.date,
      composite: !!train.composite, from: train.from, to: train.to, classKey: classKey
    }
  };
  return route;
}

/* ================= ПУБЛИЧНЫЙ API ================= */
var TrainData = {
  CITIES: CITIES,
  CITY_LIST: CITY_LIST,
  CORRIDORS: CORRIDORS,
  CAR_LABELS: CAR_LABELS,
  getCity: function (id) { return CITIES[id] || null; },
  init: init,
  getDirectionInfo: getDirectionInfo,
  getTrains: function (fromCity, toCity, date) {
    var key = fromCity + '|' + toCity + '|' + date;
    if (trainCache[key]) return trainCache[key];
    var dir = getDirectionInfo(fromCity, toCity);
    var out = [];
    if (dir.ok) {
      if (dir.direct) out = directTrains(fromCity, toCity, date);
      else out = compositeTrains(fromCity, toCity, date);
    }
    out.sort(function (a, b) { return a.depAbs - b.depAbs; });
    trainCache[key] = out;
    return out;
  },
  getCars: getCars,
  buildRideRoute: buildRideRoute,
  buildScheduledRide: buildScheduledRide,
  fmtDateShort: fmtDateShort,
  fmtDateFull: fmtDateFull,
  fmtDateMonth: fmtDateMonth,
  fmtTime: fmtTime,
  fmtDuration: fmtDuration,
  money: money,
  plural: plural,
  todayISO: todayISO,
  addDays: addDays,
  dayDiff: dayDiff,
  parseISO: parseISO,
  toISO: toISO,
  MIN_MULT: MIN_MULT,
  transfersLabel: function (train) {
    if (!train.transfers || !train.transfers.length) return '';
    return train.transfers.map(function (t) { return t.cityName; }).join(', ');
  }
};

global.TrainData = TrainData;
})(typeof window !== 'undefined' ? window : globalThis);
