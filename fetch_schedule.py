#!/usr/bin/env python3
"""Берёт реальное расписание из API Яндекс.Расписаний и пишет schedule.json для train-3d.html.
  python fetch_schedule.py --key КЛЮЧ --date 2026-12-05
  python fetch_schedule.py --key КЛЮЧ --date 2026-12-05 --list moscow-spb   # показать все поезда на направлении
Ключ бесплатный: https://yandex.ru/dev/rasp (условия API читай сам). Ключ можно задать и в YANDEX_RASP_KEY.
Результат: {id: {"dep":"ЧЧ:ММ", "t":[мин прибытия на каждую станцию рейса от отправления], "dwell":[мин стоянки]}}"""
import argparse, json, os, sys, urllib.parse, urllib.request
from datetime import datetime
API = 'https://api.rasp.yandex.net/v3.0/'
# id рейса (как в train-3d.html) -> откуда, куда (коды городов Яндекса), станции рейса (как в HTML)
RUNS = {
 '002А': {'from': 'c213', 'to': 'c2',   'stations': ['Москва', 'Тверь', 'Бологое', 'Санкт-Петербург']},
 '016Г': {'from': 'c213', 'to': 'c43',  'stations': ['Москва', 'Владимир', 'Нижний Новгород', 'Казань']},
 '350А': {'from': 'c2',   'to': 'c23',  'stations': ['Санкт-Петербург', 'Петрозаводск', 'Кемь', 'Мурманск']}}
LIST = {'moscow-spb': ('c213', 'c2'), 'moscow-kazan': ('c213', 'c43'), 'spb-murmansk': ('c2', 'c23')}
LAT = str.maketrans('ABCEHKMOPTXY', 'АВСЕНКМОРТХУ')   # латиница -> кириллица в номерах поездов
norm = lambda n: (n or '').upper().replace(' ', '').translate(LAT)

def get(path, key, **q):
    url = API + path + '?' + urllib.parse.urlencode(dict(q, apikey=key, format='json', lang='ru_RU'))
    with urllib.request.urlopen(url, timeout=30) as r: return json.load(r)

def mins(a, b): return round((datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds() / 60)

def match(stops, names):
    """индекс остановки нитки для каждой станции рейса (по вхождению названия), строго по порядку"""
    res, pos = [], 0
    for n in names:
        key = n.lower().replace('санкт-петербург', 'петербург').replace('спб', 'петербург')
        for i in range(pos, len(stops)):
            if key in stops[i]['station']['title'].lower() or key in (stops[i]['station'].get('settlement') or {}).get('title', '').lower():
                res.append(i); pos = i; break
        else: return None, n
    return res, None

def build(stops, names):
    idx, miss = match(stops, names)
    if idx is None: return None, miss
    dep0 = stops[idx[0]]['departure']
    t, dw = [], []
    for i in idx:
        s = stops[i]; arr = s.get('arrival') or s.get('departure')
        t.append(mins(dep0, arr))
        dw.append(round((s.get('stop_time') or 0) / 60))
    return {'dep': dep0[11:16], 't': t, 'dwell': dw}, None

def segments(key, a, b, date):
    out, off = [], 0
    while True:
        params = {'from': a, 'to': b, 'date': date, 'transport_types': 'train'}
        if off:
            params['offset'] = off
        d = get('search/', key, **params)
        seg = d['segments']
        if not isinstance(seg, list):
            raise ValueError('Некорректный список рейсов')
        if not seg: return out                     # защита от пустой страницы
        out += seg; off += len(seg)
        if off >= d.get('pagination', {}).get('total', 0): return out

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--key', default=os.environ.get('YANDEX_RASP_KEY')); ap.add_argument('--date', required=True)
    ap.add_argument('--list', choices=LIST); ap.add_argument('--out', default='schedule.json')
    A = ap.parse_args()
    if not A.key: sys.exit('Нужен ключ: --key или YANDEX_RASP_KEY')
    if A.list:
        for s in segments(A.key, *LIST[A.list], A.date):
            print(s['thread']['number'], s['thread'].get('title'), s['departure'][11:16], '→', s['arrival'][11:16])
        sys.exit()
    out = {}
    for rid, r in RUNS.items():
        seg = next((s for s in segments(A.key, r['from'], r['to'], A.date) if norm(s['thread']['number']) == norm(rid)), None)
        if not seg: print(rid, 'не найден на', A.date, '— посмотри номера: --list'); continue
        th = get('thread/', A.key, uid=seg['thread']['uid'], date=A.date)
        res, miss = build(th['stops'], r['stations'])
        if not res: print(rid, 'поезд не останавливается на станции «%s». Остановки:' % miss, [s['station']['title'] for s in th['stops']]); continue
        out[rid] = res; print(rid, 'ok', res)
    with open(A.out, 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print('записан', A.out, '—', len(out), 'из', len(RUNS), 'рейсов')
