"""Строит реальные пути поездов по данным о железных дорогах.
Источник по умолчанию: Natural Earth ne_10m_railroads.geojson
(https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_railroads.geojson).
Для точности до метров подставь выгрузку OpenStreetMap (railway=rail) в том же формате GeoJSON.
Результат: routes.json  {маршрут: {path:[[lat,lng],...], si:[индексы станций в path]}}"""
import json,heapq,math,collections,sys,os
SRC=sys.argv[1] if len(sys.argv)>1 else 'ne_rail.geojson'
LNG=(26,52);LAT=(54,70)
ROUTES={
 '002А':[('Москва',55.776,37.655),('Тверь',56.859,35.911),('Бологое',57.885,34.05),('Санкт-Петербург',59.931,30.361)],
 '016Г':[('Москва',55.776,37.655),('Владимир',56.13,40.41),('Нижний Новгород',56.322,43.945),('Казань',55.794,49.107)],
 '350А':[('Санкт-Петербург',59.931,30.361),('Петрозаводск',61.775,34.37),('Кемь',64.956,34.58),('Мурманск',68.973,33.083)]}
def key(x,y): return (round(x/0.003),round(y/0.003))
def km(a,b): return math.hypot((a[0]-b[0])*math.cos(math.radians((a[1]+b[1])/2)),a[1]-b[1])*111.2
nodes={};adj=collections.defaultdict(list)
if not os.path.exists(SRC): sys.exit(f'Файл не найден: {SRC}')
with open(SRC, encoding='utf-8') as fh: feats = json.load(fh)['features']
if not feats: sys.exit('В файле нет объектов (features)')
for f in feats:
    g=f['geometry']
    if not g: continue
    for s in (g['coordinates'] if g['type']=='MultiLineString' else [g['coordinates']]):
        if not any(LNG[0]<=x<=LNG[1] and LAT[0]<=y<=LAT[1] for x,y in s): continue
        for a,b in zip(s,s[1:]):
            ka,kb=key(*a),key(*b)
            if ka==kb: continue
            nodes.setdefault(ka,a);nodes.setdefault(kb,b);w=km(a,b)
            adj[ka].append((kb,w));adj[kb].append((ka,w))
if not nodes: sys.exit('В заданном регионе (LNG/LAT) нет железнодорожных путей')
def snap(la,lo): return min(nodes,key=lambda k:km(nodes[k],(lo,la)))
def dijkstra(s,t):
    dist={s:0};prev={};h=[(0,s)]
    while h:
        d,u=heapq.heappop(h)
        if u==t:break
        if d>dist[u]:continue
        for v,w in adj[u]:
            nd=d+w
            if nd<dist.get(v,1e18):dist[v]=nd;prev[v]=u;heapq.heappush(h,(nd,v))
    if s!=t and t not in prev: return None,None      # нет пути (разрыв графа)
    p=[t]
    while p[-1]!=s:p.append(prev[p[-1]])
    return p[::-1],dist[t]
def dp(pts,eps):  # Дуглас–Пёкер
    if len(pts)<3:return pts
    (x1,y1),(x2,y2)=pts[0],pts[-1];dx,dy=x2-x1,y2-y1;n=math.hypot(dx,dy) or 1e-12
    i,m=max(((i,abs(dy*(p[0]-x1)-dx*(p[1]-y1))/n) for i,p in enumerate(pts[1:-1],1)),key=lambda t:t[1])
    return dp(pts[:i+1],eps)[:-1]+dp(pts[i:],eps) if m>eps else [pts[0],pts[-1]]
out={}
for rid,sts in ROUTES.items():
    path=[];si=[];total=0;failed=False;ks=[snap(la,lo) for _,la,lo in sts]
    for i in range(len(ks)-1):
        nk,d=dijkstra(ks[i],ks[i+1])
        if nk is None:
            print(rid, f'нет пути между «{sts[i][0]}» и «{sts[i+1][0]}» — рейс пропущен'); failed=True; break
        total+=d
        seg=dp([(nodes[k][1],nodes[k][0]) for k in nk],0.0003)
        if i==0:si.append(0)
        path+=seg if i==0 else seg[1:];si.append(len(path)-1)
    if failed: continue
    out[rid]={'path':[[round(a,4),round(b,4)] for a,b in path],'si':si}
    print(rid,'км по путям:',round(total),'точек:',len(path))
with open('routes.json','w',encoding='utf-8') as fh:
    json.dump(out,fh,separators=(',',':'))
