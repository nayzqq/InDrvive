#!/usr/bin/env python3
"""Локальный сервер для train-3d.html (тайлы отдаются со своего адреса: WebGL требует CORS).
  python server.py                                  # Яндекс: yandex-map при наличии ключа, иначе yandex-scheme
  python server.py --provider yandex-map            # ключ Tiles API в YANDEX_TILES_KEY (или файле YANDEX_TILES_KEY.key)
  python server.py --provider yandex-scheme         # схема Яндекса, без ключа
  python server.py --provider yandex-sat            # спутник Яндекса, без ключа
  python server.py --provider maptiler              # ключ в переменной MAPTILER_KEY
  python server.py --provider esri-topo
Ключи читаются из окружения и в браузер не попадают. Кэш на диске включён для всех провайдеров,
кроме maptiler (его условия не позволяют кэшировать тайлы)."""
import argparse, os, json, re, sys, urllib.request
from datetime import date, datetime
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

from fetch_schedule import LIST, segments
# На Windows консоль может быть в cp1252 — переводим вывод на UTF-8, чтобы кириллица не роняла сервер.
for _stream in (sys.stdout, sys.stderr):
    try: _stream.reconfigure(encoding='utf-8', errors='replace')
    except Exception: pass
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
# имя: (url, ellipsoid(EPSG:3395), env-ключ, кэш, подпись, ссылка)
P = {
 'osm':       ('https://tile.openstreetmap.org/{z}/{x}/{y}.png', False, None, True, '© участники OpenStreetMap', 'https://www.openstreetmap.org/copyright'),
 'yandex-sat':('https://core-sat.maps.yandex.net/tiles?l=sat&x={x}&y={y}&z={z}', True, None, True, '© Яндекс Карты', 'https://yandex.ru/maps'),
 'yandex-scheme':('https://core-renderer-tiles.maps.yandex.net/tiles?l=map&x={x}&y={y}&z={z}&lang=ru_RU', True, None, True, '© Яндекс Карты', 'https://yandex.ru/maps'),
 'maptiler':  ('https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key={key}', False, 'MAPTILER_KEY', False, '© MapTiler © OpenStreetMap', 'https://www.maptiler.com/copyright/'),
 'yandex-map':('https://core-renderer-tiles.maps.yandex.net/tiles?l=map&x={x}&y={y}&z={z}&lang=ru_RU&apikey={key}', True, 'YANDEX_TILES_KEY', True, 'Яндекс Карты', 'https://yandex.ru/maps'),
 'esri-topo': ('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', False, None, True, '© Esri', 'https://www.esri.com')}
ROOT = os.path.dirname(os.path.abspath(__file__))

def get_key(env_name):
    """Ключ API: сначала переменная окружения, затем файл <env_name>.key рядом со скриптом."""
    k = (os.environ.get(env_name) or '').strip()
    if k: return k
    f = os.path.join(ROOT, env_name + '.key')
    if os.path.exists(f):
        try:
            with open(f, encoding='utf-8-sig') as fh: k = fh.read().strip()
        except (OSError, UnicodeError): k = ''
    return k

ap = argparse.ArgumentParser()
ap.add_argument('--provider', default=None, choices=P,
                help='по умолчанию: yandex-map при наличии ключа (YANDEX_TILES_KEY или YANDEX_TILES_KEY.key), иначе yandex-scheme')
ap.add_argument('--port', type=int, default=8000)
A = ap.parse_args()
if A.provider is None:
    A.provider = 'yandex-map' if get_key('YANDEX_TILES_KEY') else 'yandex-scheme'
URL, ELL, ENV, CACHEOK, ATTR, LINK = P[A.provider]
KEY = get_key(ENV) if ENV else ''
if ENV and not KEY:
    raise SystemExit(f'Нужен ключ: задай переменную {ENV} или положи его в файл {ENV}.key рядом со скриптом')
CACHE = os.path.join(ROOT, 'tilecache', A.provider)
# прямые адреса без ключа: браузер грузит тайлы сам, параллельно и с кэшем
DIRECT = {
 'yandex-map':    'https://core-renderer-tiles.maps.yandex.net/tiles?l=map&x={x}&y={y}&z={z}&lang=ru_RU',
 'yandex-scheme': 'https://core-renderer-tiles.maps.yandex.net/tiles?l=map&x={x}&y={y}&z={z}&lang=ru_RU',
 'yandex-sat':    'https://core-sat.maps.yandex.net/tiles?l=sat&x={x}&y={y}&z={z}',
 'osm':           'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
 'esri-topo':     'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
}
sniff = lambda b: 'image/png' if b[:4] == b'\x89PNG' else 'image/jpeg' if b[:2] == b'\xff\xd8' else None
SCHEDULE_CITIES = dict(zip(('msk', 'spb', 'kzn', 'mur'), (
    LIST['moscow-spb'][0], LIST['moscow-spb'][1], LIST['moscow-kazan'][1], LIST['spb-murmansk'][1],
)))

def schedule_error_details(error, key):
    try:
        payload = json.loads(error.read(8192))
    except (OSError, ValueError):
        return ''
    info = payload.get('error') if isinstance(payload, dict) else None
    if not isinstance(info, dict):
        return ''
    parts = [info.get('error_code'), info.get('text') or info.get('message')]
    detail = ' · '.join(part for part in parts if isinstance(part, str))
    detail = re.sub(re.escape(key), '[скрыто]', detail, flags=re.IGNORECASE)
    detail = re.sub(r'https?://\S+', '[адрес скрыт]', detail, flags=re.IGNORECASE)
    return ' '.join(detail.split())[:300]

def schedule_rows(items):
    rows = []
    for item in items:
        try:
            departure = datetime.fromisoformat(item['departure'])
            arrival = datetime.fromisoformat(item['arrival'])
            duration = round((arrival - departure).total_seconds() / 60)
            if duration <= 0:
                continue
            rows.append({
                'number': item['thread']['number'],
                'departure': departure.strftime('%H:%M'),
                'arrival': arrival.strftime('%H:%M'),
                'departureStation': item['from']['title'],
                'arrivalStation': item['to']['title'],
                'arrivalDays': (arrival.date() - departure.date()).days,
                'duration': duration,
            })
        except (KeyError, TypeError, ValueError):
            continue
    return rows

class H(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(s, f, *a):
        if '/tile/' not in s.path: super().log_message(f, *a)
    def send_head(s):
        path = s.translate_path(s.path)
        for candidate in (path, os.path.realpath(path)):
            name = os.path.basename(candidate).split(':', 1)[0].rstrip(' .')
            if name.casefold().endswith('.key'):
                s.send_error(404)
                return None
        return super().send_head()
    def send_bytes(s, data, ct):
        s.send_response(200); s.send_header('Content-Type', ct); s.send_header('Content-Length', str(len(data)))
        if s.path.startswith('/tile/'):
            s.send_header('Cache-Control', 'public, max-age=86400')   # тайлы кэширует и браузер
        s.end_headers(); s.wfile.write(data)
    def schedule(s, query):
        params = parse_qs(query)
        start = params.get('from', [''])[0]
        end = params.get('to', [''])[0]
        when = params.get('date', [''])[0]
        key = get_key('YANDEX_RASP_KEY')
        if start not in SCHEDULE_CITIES or end not in SCHEDULE_CITIES or start == end:
            result = {'status': 'unsupported'}
        elif not key:
            result = {'status': 'unconfigured'}
        else:
            try:
                parsed = date.fromisoformat(when)
                if parsed.isoformat() != when:
                    raise ValueError('expected ISO date')
            except ValueError:
                s.send_error(400, 'Invalid date')
                return
            try:
                items = segments(key, SCHEDULE_CITIES[start], SCHEDULE_CITIES[end], when)
                result = {'status': 'ok', 'trains': schedule_rows(items)}
            except HTTPError as error:
                with error:
                    detail = schedule_error_details(error, key) if error.code == 400 else ''
                result = {'status': 'unavailable', 'reason': 'http', 'httpStatus': error.code}
                if detail:
                    result['detail'] = detail
            except OSError:
                result = {'status': 'unavailable', 'reason': 'network'}
            except (ValueError, TypeError, KeyError):
                result = {'status': 'unavailable', 'reason': 'response'}
        s.send_bytes(json.dumps(result).encode(), 'application/json')

    def do_GET(s):
        request = urlsplit(s.path)
        if request.path == '/api/schedule':
            s.schedule(request.query)
            return
        if s.path.startswith('/config'):
            direct = DIRECT.get(A.provider)
            cfg = {'provider': A.provider, 'ellipsoid': ELL, 'attribution': ATTR, 'link': LINK,
                   'tiles': direct, 'tilesDark': None, 'tilesSat': None}
            if direct and 'core-renderer' in direct:
                cfg['tilesDark'] = direct + '&theme=dark'
            if 'yandex' in A.provider:
                cfg['tilesSat'] = 'https://core-sat.maps.yandex.net/tiles?l=sat&x={x}&y={y}&z={z}'
            s.send_bytes(json.dumps(cfg).encode(), 'application/json'); return
        if s.path.startswith('/tile/'):
            try: z, x, y = [int(v) for v in s.path.split('?')[0].split('/')[2:5]]
            except Exception: s.send_error(400); return
            f = os.path.join(CACHE, str(z), str(x), str(y))
            data = None
            if CACHEOK and os.path.exists(f):
                try:
                    with open(f, 'rb') as fh: data = fh.read()
                    if not sniff(data): data = None          # битый кэш — перекачаем
                except OSError: data = None
            if data is None:
                try:
                    rq = urllib.request.Request(URL.format(x=x, y=y, z=z, key=KEY), headers={'User-Agent': 'train-3d/1.0 (local prototype)'})
                    data = urllib.request.urlopen(rq, timeout=15).read()
                    if not sniff(data): raise ValueError('не картинка')
                    if CACHEOK:
                        os.makedirs(os.path.dirname(f), exist_ok=True)
                        tmp = f + '.part'
                        with open(tmp, 'wb') as fh: fh.write(data)
                        os.replace(tmp, f)                   # атомарно: читатели не увидят половинчатый файл
                except Exception as e:
                    print('тайл', z, x, y, 'не загрузился:', e); s.send_error(502); return
            ct = sniff(data)
            if not ct: s.send_error(502); return
            s.send_bytes(data, ct); return
        if s.path in ('/', ''): s.path = '/train-3d.html'
        super().do_GET()
print(f'Провайдер: {A.provider} · http://localhost:{A.port} · Ctrl+C — стоп')
if A.provider == 'osm':
    print('  Яндекс-карты без ключа: python server.py --provider yandex-scheme')
    print('  Яндекс-карты с ключом:  python server.py --provider yandex-map  (ключ — в YANDEX_TILES_KEY или YANDEX_TILES_KEY.key)')
ThreadingHTTPServer(('127.0.0.1', A.port), H).serve_forever()
