# _dev — демо-страницы виджетов

Это служебная папка для разработки. Приложению она не нужна.

| Файл | Открыть |
|---|---|
| `booking-demo.html` | экран билетов без 3D: `?state=hero\|results\|composite\|back` |
| `seatmap-demo.html` | схема вагона: `?open=platzkart\|coupe`, `&seat=13&view=list` |
| `datepicker-demo.html` | календарь: `?open=1` |

Страницы работают и через `file://`, и через `python server.py`:
`http://localhost:8000/_dev/seatmap-demo.html?open=platzkart`.
