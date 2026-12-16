# Bitácora del proyecto

Registro de lo que se hizo, se probó y se decidió en Kyro Timbre Escolar. Se anota acá cada cambio importante, cada prueba y cada hallazgo, con fecha, para saber cómo llegamos a cada cosa y qué falta. Lo más nuevo, arriba.

**Cómo se mantiene:** al terminar un cambio (firmware, página, hardware, pruebas) se agrega una entrada con la fecha, qué cambió, por qué y cómo se verificó. Los hallazgos de las pruebas van con su gravedad y su estado.

---

## 2026-12-03 — Versión 0.2.0: confiabilidad, PIN y servicio a distancia (hecha y probada, sin publicar)

**Pedido:** probar todo lo posible (confiabilidad, seguridad, service remoto), porque si un timbre queda lejos, ir a arreglarlo no es rentable. Si algo falla, que falle lo menos posible o de una forma que se pueda arreglar a distancia. El usuario aprobó los arreglos y pidió un PIN de 4 números.

### Pruebas de la versión 0.1.0 (antes de los arreglos)
- **En la PC:** `firmware/pruebas/` compila el código real con un ESP32 simulado: fechas, programador, relé al azar, guardado, API maliciosa, próximo timbre y botones.
- **En la placa:** velocidad, ataques por la red, subida de archivos, cortes de luz (reinicio por hardware en medio del guardado), memoria y uso continuo. Para medir memoria se cargó una copia con registro; después se restauró el firmware y los datos.
- **Andaba bien:** programador (semana 19/19, año 2025 365/365, desborde de millis), fechas 2000–2100 (36.890 días), relé (1,6 millones de eventos al azar, tope de 120 s respetado), emergencia de 3 s, API (300.000 llamadas en la PC y 6.000 en la placa sin colgarse), página sin inyección de código, subida de archivos falsos o alterados rechazada. Una subida cortada a mitad **no** deja el aparato trabado.

### Hallazgos y cómo quedaron

| # | Gravedad | Hallazgo (0.1.0) | Arreglo en 0.2.0 | Verificación |
|---|---|---|---|---|
| 1 | Alta | Un corte de luz al guardar borraba todos los horarios (PC 116/116, placa 11/20) | Se escribe en un archivo aparte y recién completo reemplaza al bueno | PC: 544 puntos de corte, 0 pérdidas. Placa: 40 cortes, 0 pérdidas |
| 2 | Alta | Una actualización mala no volvía a la versión anterior (el core la daba por válida al arrancar) | La versión nueva queda a prueba 60 s (`verifyRollbackLater`); si se reinicia antes, el cargador vuelve a la anterior | Placa: se instaló por la red una versión que se cuelga a los 3 s y el aparato volvió solo y lo anotó |
| 3 | Alta | Una conexión HTTP a medio enviar congelaba el programa principal ~5 s por conexión (botones y relé sin atender) | El servidor web corre en su propia tarea, con guardia del estado compartido | Placa: con 6 conexiones colgadas el relé se apagó a los 3 s exactos |
| 4 | Alta | Sin seguridad: API sin clave, red abierta, CSRF | PIN de 4 números con llave `X-Token`; bloqueo de 30 s que se duplica hasta 15 min | PC: 159 pruebas; placa: todo da 401 sin llave, el CSRF falla, el bloqueo anda. Atacar de corrido llevaría ~100 días probar los 10.000 PIN |
| 5 | Media | La flota se actualiza sola desde `latest`, sin firma | Mitigado con la vuelta atrás (1) y la regla de publicar probado y como pre-release. **Sin firma todavía** | — |
| 6 | Media | Sin diagnóstico remoto | `diag` en `/api/estado`: tiempo encendido, reinicios, motivo del último reinicio, memoria libre/mínima/bloque, señal; "Ver diagnóstico" en Ajustes | Placa: el motivo "Error del programa" se vio tras el cuelgue de prueba |
| 7 | Media | `/api/hora` aceptaba cualquier valor (años 2103, 33.000…) | Solo de 2023 a 2099 | PC y placa |
| 8 | Media | Si la hora se corregía hacia atrás, un timbre sonaba dos veces | Se recuerda el último minuto revisado | PC |
| 9 | Media | La emergencia no andaba mientras se actualizaba | Timbre, manual y emergencia andan durante la actualización; la emergencia tiene prioridad en la pantalla | Código y PC |
| 10 | Baja | Fechas imposibles (30 de febrero) | Se valida el calendario real | PC |
| 11 | Baja | DS3231 en modo 12 horas mal leído | Se entiende el modo 12 horas | PC |
| 12 | Baja | Etiquetas con tildes cortadas a mitad de letra | Se corta en el límite de una letra; una etiqueta de más de 48 bytes se rechaza | PC |
| 13 | Baja | Ajustes y horarios sin validar al cargar | Se validan | PC |
| 14 | Baja | Memoria fragmentada (bloque libre de 90 a 49 KB; en 0.2.0 ~43 KB) | Reinicio de limpieza a las 4:30 si lleva más de 20 h encendido (o si el bloque baja de 30 KB), solo sin timbres cerca | Código; **sin probar de noche** |
| — | Diseño | El próximo timbre solo mira 8 días | Sin cambios | — |

### Resultado de las pruebas de 0.2.0
- PC: las 7 tandas pasan sin fallas (fechas, programador, relé, guardado, API, calendario y botones, PIN).
- Placa: 9 minutos de uso continuo sin reinicios y con la memoria estable (123 KB libres); la versión de producción compila sin avisos y ocupa el 77 % del programa.
- La página real servida por la placa pide el PIN, rechaza el malo y entra con el bueno, sin errores de consola.

### Emergencia: la campana hace el mismo patrón que el buzzer
- El usuario notó que en la emergencia el buzzer hacía el patrón de evacuación T3 pero la campana (el relé) sonaba continua. Era así a propósito en 0.1.0 (README: "mientras la campana suena continua"); se cambió: ahora el relé y el buzzer hacen juntos 3 golpes de 0,5 s con 0,5 s de silencio y 1,5 s de pausa, cada 4 s.
- Verificación en la PC: relé y buzzer coinciden en 5.995 de 5.995 muestras, 9 golpes en 12 s y ninguno de más de 0,5 s. En la placa se probó un ciclo de 4 s (el patrón de la campana lo confirma el oído del usuario).
- El simulador también arma la emergencia como una secuencia de golpes. Además, como en el firmware, el timbre, el manual y la emergencia suenan aunque se esté actualizando.

### Lectura de GitHub (hallado al publicar)
- Al publicar la 0.2.0 el aparato dejó de entender la respuesta de GitHub ("No entendí la respuesta"). La respuesta (3 a 4 KB) llega en varios pedazos y el lector la daba por terminada cuando no había datos en ese instante: un fallo que en 0.1.0 ya aparecía de forma intermitente (1 de 25) y que las notas largas de la publicación volvieron constante.
- Arreglo: un lector (`LectorHttp`) que espera los datos hasta 6 s, usado para la respuesta de GitHub y para los feriados. Verificación en la placa: 51 de 51 búsquedas bien, y 12 de 12 descargas de feriados.
- **Límite de GitHub:** la API sin cuenta permite 60 consultas por hora por conexión (las 9 últimas búsquedas de la prueba dieron 403). Cada timbre consulta una vez por noche, así que alcanza para decenas de aparatos detrás de la misma conexión, pero no para pruebas repetidas ni para colegios con muchísimos aparatos. Mejora posible: leer la versión del redireccionamiento de `releases/latest` y bajar `releases/latest/download/timbre.bin`, que no pasa por la API.
- Los aparatos que sigan en 0.1.0 pueden fallar de forma intermitente al buscar la actualización; reintentan cada noche.

### Cambios de la página y el simulador
- Pantalla de PIN con teclado numérico, bloqueo con cuenta regresiva, "Cambiar PIN", "Cerrar sesión" y "Ver diagnóstico" en Ajustes. El simulador implementa la misma API (PIN inicial 1234; `?pin=1234` lo precarga).
- La pantalla del aparato muestra el PIN debajo del QR al mantener apretado el Feriado 3 s.

### Decisiones
- PIN de 4 números, generado al azar la primera vez y visible en la pantalla del aparato; el usuario lo cambia en Ajustes. Los botones físicos no piden PIN.
- La bitácora es este documento, no un registro dentro del aparato.
- Hasta que el usuario cambie el PIN, el de la placa de pruebas es el que quedó de las pruebas; está anotado en la respuesta, no acá.

### Pendiente
- **Probar de noche:** el reinicio de las 4:30 y la actualización automática de las 3:00 con la versión nueva.
- **Sin probar en la placa:** reconexión Wi-Fi, actualización real desde GitHub con corte de luz, caída de tensión al activar el relé, reloj o pantalla desconectados, uso de varios días.
- **Firmar las versiones** (la flota instala de GitHub sin firma) y hacer un lanzamiento escalonado.
- Confirmar con la pantalla real que el PIN se ve al mantener apretado el Feriado 3 s.
- Publicar 0.2.0 (release con `timbre.bin`) solo cuando el usuario lo pida. Nada se commiteó ni se subió.
- Confirmar las medidas de los módulos de la placa de circuito impreso antes de fabricarla.

---|---|---|---|
| 1 | Alta | Un corte de luz mientras se guardan los horarios los borra todos (el archivo se reescribe sin respaldo) | PC: 116 de 116 cortes; placa: 11 de 20 |
| 2 | Alta | Una actualización mala (reinicio en bucle) no vuelve a la versión anterior: el core de Arduino marca la versión como válida apenas arranca | Código del core (`initArduino`) |
| 3 | Alta | Una conexión HTTP a medio enviar congela el programa principal ~5 s por conexión (6 conexiones: ~19 s); mientras tanto no se atienden los botones ni el corte del relé | Placa |
| 4 | Alta | Sin seguridad: red `Kyro-Timbre` abierta y API sin clave; cualquier página web ajena puede hacer sonar el timbre (CSRF) | Placa |
| 5 | Media | La flota se actualiza sola de madrugada desde `latest`, sin firma: una versión mala llega a todos a la vez | Diseño |
| 6 | Media | Sin diagnóstico remoto (reinicios, motivo, memoria) | Código |
| 7 | Media | `/api/hora` acepta cualquier valor (año 2103, 33.000…) | Placa |
| 8 | Media | Si la hora se corrige hacia atrás unos minutos, un timbre suena dos veces | PC |
| 9 | Media | La emergencia no funciona mientras se actualiza | Código |
| 10 | Baja | Acepta fechas imposibles (30 de febrero, 31 de abril) | PC |
| 11 | Baja | Un DS3231 en modo 12 horas se lee mal | PC |
| 12 | Baja | Una etiqueta de 24 letras con tildes se corta a mitad de letra | PC |
| 13 | Baja | `cfg.json` y los horarios no se validan al cargar | PC |
| 14 | Baja | Con la memoria fragmentada, el bloque libre más grande baja de 90 a 49 KB después de arrancar con internet (al límite para las operaciones con internet) | Placa |
| — | Descartado | "Una subida cortada deja el aparato en 'actualizando' y sin sonar": no ocurre | Placa |
| — | Diseño | El próximo timbre solo mira 8 días; en vacaciones largas la pantalla dice "Sin horarios" | PC |

**Decisiones (las tomó el usuario)**
- Aplicar los arreglos de confiabilidad y service remoto (guardado seguro, vuelta atrás, servidor web en tarea aparte, diagnóstico, reinicio nocturno, validaciones) y los menores.
- Seguridad: **PIN de 4 números** para conectarse desde la página.
- La bitácora es este documento del repositorio, no un registro dentro del aparato.

**Cómo se resuelve el PIN (diseño)**
- Se genera al azar la primera vez y se ve en la pantalla del aparato manteniendo el Feriado 3 s (10 s a la vista; el LED parpadea 3 s; no suena; el toque corto sigue alternando el Feriado). Se puede cambiar desde Ajustes.
- La página lo pide y recibe una llave (token) que manda en cada pedido; cambiar el PIN anula las llaves viejas. Las páginas de otros sitios no pueden mandar órdenes porque no pueden agregar esa llave.
- Después de 5 PIN equivocados el ingreso se bloquea 30 s, y el bloqueo se duplica hasta 15 min.

**Sin probar todavía:** reconexión Wi-Fi, actualización real con corte de luz, caída de tensión al activar el relé, reloj o pantalla desconectados, y pruebas de varios días.

**Pendiente de esta entrada:** terminar la versión 0.2.0, repetir todas las pruebas (PC y placa), probar la vuelta atrás con una versión defectuosa a propósito, y recién entonces publicar. Nada se sube a GitHub sin que el usuario lo pida: la actualización automática instala sola en todos los timbres.

---

## 2026-12-07 — Panel remoto (Google Sheet + página en GitHub Pages)

**Pedido:** ver desde cualquier lado si el timbre está conectado, su versión, su PIN y sus errores; recibir avisos por mail (lista editable y desactivable); configurarlo a distancia (horarios, duración, hacerlo sonar, PIN, Wi-Fi, firmware). Sin tarjeta de crédito: Google Sheet + Apps Script. Decidido con el usuario: el timbre reporta cada 30 min y consulta órdenes cada 5 min (el PIN se guarda y se ve en el panel, opción A).

**Hecho (sin tocar el firmware todavía)**
- `google/Codigo.gs`: script del Sheet. Hojas Timbres, Eventos, Ordenes y Config; contacto del timbre (clave aparte), acciones del panel (contraseña, se bloquea tras 8 fallos), mails a una lista editable con interruptor general y por timbre, aviso de "sin señal" a los 70 min, órdenes con lista blanca. Los mails no están en el código (repositorio público): se cargan desde el panel.
- `docs/` (index, panel.js, panel.css, config.js, fuentes locales): panel con branding Kyro Neo. Pestañas Timbres, Errores y eventos, Órdenes y Avisos y claves. Edita horarios, ajustes, hace sonar, cambia PIN, Wi-Fi, hora, firmware.
- Prueba del script con un Sheet simulado en la PC: 20 comprobaciones bien (claves, órdenes, PIN actual puesto por el script, mails, "sin señal", bloqueo).

**Firmware (hecho el mismo día, versión 0.2.0 sin publicar)**
- Conexión remota (`timbre.ino`, sección "conexión remota"; reporte en `api.h`): cada 5 min avisa y pide órdenes, cada 30 min manda el reporte completo (estado, horarios, ajustes, foto del calendario con los días a mano juntados en tramos, eventos). Corre como trabajo `J_REMOTO` de la tarea de red (una sola conexión a la vez). Sigue la redirección 302 del script a mano. No contacta si suena algo, si hay un timbre en los próximos 90 s, si se actualiza, o si el bloque libre de memoria es menor de 45 KB (avisa tras 3 intentos). Si falla, reintenta a los 5, 10, 20, 40 y 60 min.
- Órdenes: tarea aparte (`tareaOrdenes`) que las cumple llamando a la propia API por 127.0.0.1 con el PIN, así tienen las mismas validaciones que la página. El resultado queda guardado en la memoria (`res`) hasta que el panel lo recibe; las órdenes que reinician (`/reiniciar`, `/wifi`, `/actualizacion/instalar`) anotan "hecho" antes de cumplirse. Rechaza `/remoto`, `/login`, `/info` y la subida de archivo.
- Rutas nuevas: `/tocar {seg}`, `/reiniciar`, `/nombre` (GET/PUT, hasta 24 letras), `/remoto` (GET/PUT: dirección, clave, encendida; la clave nunca se devuelve), `/actualizacion/instalar {version}` (una versión puntual, también pre-release o anterior; busca `releases/tags/v<versión>`).
- **Feriado anulable:** `suenaHoy` + `suenaHoyDia`. El botón amarillo (y `/feriado`, y el interruptor de la página) pide "hoy no suena" o "hoy suena"; si coincide con el calendario no queda nada anulado, si no queda anulado solo por hoy (se guarda y mañana vuelve el calendario). Pantalla: "Feriado anulado: suena. Próximo…"; LED amarillo con un destello cada 2 s. La página ya no deshabilita el interruptor en feriados del calendario.
- **Nombre:** campo "Nombre del timbre" en Ajustes (página), guardado en `/cfg.json`, va en `/api/estado`, `/api/ajustes` y el reporte; el panel lo toma del reporte (sin nombre muestra `kt` + cola de la MAC) y al renombrar desde el panel manda `PUT /nombre`. Tarjeta "Conexión remota" en Ajustes.
- Simulador (`nucleo.js`, `oled.js`, `caja.js`) con las mismas rutas y el feriado anulable; el simulador no sale a internet.
- Pruebas: tanda nueva T8 (feriado anulable con botón y API, nombre y su persistencia, /tocar, /reiniciar, versión puntual, configuración remota, reporte: cabecera, calendario con tramos, eventos/resultados y su borrado tras la entrega, tamaño del peor caso ~20 KB). T5 ahora también prueba las rutas nuevas al azar. Las **8 tandas pasan** y compila sin avisos (1.559.504 bytes, 79 %).
- Grabado en la placa COM7: arranca, conecta a la Wi-Fi, baja feriados y hora. (Los dos "Botón de feriado" del primer arranque son ruido del pin 25 sin botón conectado.)

**2026-12-07/08 — después de grabar la placa (sesión de prueba con el panel real)**
- El timbre `kt1C055E` ya aparece en el panel (el script respondió `ok` al mismo reporte que manda el aparato). Con el aparato conectado el bloque libre queda en ~37 KB, así que el mínimo para contactar se bajó de 45 KB a 28 KB (con 45 KB nunca habría reportado).
- **"Hacer sonar" del panel ahora es una prueba solo con buzzer:** tipo nuevo `T_BUZZER`; `setRele` no activa el relé en ese tipo. `/tocar {seg}` suena el buzzer; con `timbre:true` suena el timbre de la pared. T8 lo prueba (buzzer HIGH y relé suelto; con `timbre:true` el relé activo; parar apaga todo).
- La página del timbre guarda el nombre también al salir del campo (antes solo con el botón y se podía perder). El nombre `Colegio San Miguel` se cargó por la API.
- Panel (`docs/`): lista de colegios como barras verdes largas con título blanco centrado y sombra de marca; al tocar una se abre el detalle con "← Volver", y tocar su encabezado lo recoge. Controles (sonar, parar, hoy no suena, emergencia) parejos justo debajo del encabezado; los avisos por mail quedan solo en su pestaña; íconos con relleno amarillo con contorno negro; cuenta regresiva aproximada de las órdenes en camino (5 min después del último contacto; refresca cada 10 s si hay órdenes).
- Vinilo de la tapa: `simulador/vinilo.svg` (ver abajo).
- Pendiente de comprobar con el aparato armado: el botón amarillo dio "apretados" falsos con la placa sin botones (ruido del pin 25).

**2026-12-08 — El relé no hacía clic (módulo de nivel alto)**
- Síntoma: "Hacer sonar" con `timbre:true` dejaba el estado en relé activo, pero el LED verde del módulo no se prendía (el rojo, de corriente, sí) ni con un programa mínimo de prueba. El usuario comprobó que al llevar el IN al positivo el relé se pegaba y la emergencia daba los golpes al revés: el módulo se activa con el pin en alto y **no tiene puente H/L**.
- Solución: compilar con `-DKYRO_RELE_TRANSISTOR` (activo = alto, apagado = pin en bajo; ya estaba en el código). Comando en `AGENTS.md`. Probado en la placa: el relé hace clic y anda. **Toda release publicada tiene que compilarse con esa opción**, si no el relé de estos aparatos no responde.
- Las 8 tandas de la PC se corren sin esa opción (prueban la lógica de nivel bajo); la rama de nivel alto solo se probó en la placa.

**2026-12-08 — Órdenes entregadas que no contestan (cartel "la está cumpliendo" eterno)**
- Causa: órdenes mandadas mientras se regrababa la placa quedaban "enviada" para siempre (el script las daba por perdidas a las 2 h).
- `google/Codigo.gs`: al entregar una orden guarda la hora en `cerradaMs` y la da por perdida a los 15 min (`ORDEN_SIN_RESPUESTA_MIN = 15`). `docs/panel.js`: `ordenViva()`/`enCamino()` ignoran las "enviada" de más de 3 min; la insignia "orden en camino" usa lo mismo. `?v=21`. **Hay que volver a publicar `Codigo.gs`** (nueva versión de la implementación).

**2026-12-08 — Errores y eventos en la página del timbre**
- Ruta nueva `GET /api/eventos` (con PIN): los últimos 30 eventos del aparato (arranque y motivo del reinicio, Wi-Fi caída, actualización fallida o completada, feriados que no se pudieron bajar, fallas del panel remoto, órdenes del panel cumplidas o fallidas), del más nuevo al más viejo, con fecha y hora si hay hora. Viven en memoria: se pierden al reiniciar (queda el de arranque). Son los mismos que se mandan al panel, pero no se borran al entregarlos.
- Página: la ventana "Ver diagnóstico y eventos" (Ajustes) ahora lista los eventos con etiqueta Error / Aviso / Info. Simulador con la misma ruta. T8 prueba el tope de 30, el orden y que pide PIN. Grabado y leído en la placa.

**Vinilo de la tapa (`simulador/vinilo.svg`)**
- Tapa de la caja parada: 150 × 197 mm; el vinilo queda 3 mm adentro del borde (144 × 191, esquinas de 4 mm) y todo lo impreso a 2,2 mm o más del corte. Mismas coordenadas que `placas.html` (1 unidad = 1 mm): ventana 34 × 19 con centro a 42 mm del borde de arriba; botones Ø32 en (38,1 ; 120), (111,9 ; 120) y (75 ; 168) vistos desde afuera.
- Márgenes con aire: agujero del vinilo para la pantalla de 35 × 20 (0,5 mm de aire por lado); agujeros de botón de Ø34 (**medir la brida real antes de cortar**: la brida va encima del vinilo y tapa el borde del recorte); los 4 tornillos quedan tapados,.
- Entre la pantalla y los rótulos van tres líneas de ayuda (3,6 mm) dentro de un recuadro de papel con sombra dura de la marca: Wi-Fi propia Kyro-Timbre, Página timbre.local, Ver el PIN mantené FERIADO 3 s.
- Diseño (3.ª versión): Feriado a la izquierda y Manual a la derecha (como están en la caja); encabezado verde debajo de los tornillos; sin borde negro alrededor ni anillos ni marco de pantalla; sin líneas de ayuda ni descripciones; rótulos grandes (6,8 mm), derechos, en negro y sin sombra, arriba de cada botón. Agujeros más justos: botones Ø34 (la tapa tiene Ø32) y pantalla 35 × 20 (ventana 34 × 19), en línea punteada negra fina para recortar a mano. La capa CORTE ahora es solo el contorno del vinilo.
- Diseño final (4.ª versión, pedido del usuario): sin círculos rojos de referencia, sin contornos punteados, sin marcas ni círculos en los tornillos y sin borde negro; en el centro de la pantalla y de cada botón una **X** fina negra de 6 mm. Recuadro de instrucciones angosto (76 × 25 mm, centrado y separado de los rótulos). Solo queda el borde rosa fino de recorte del vinilo. El SVG tiene ahora una sola capa de referencia vacía.
- PDF para imprimir: `simulador/vinilo.pdf`, una hoja A4 con el vinilo a tamaño real (150 × 197 mm, a 10 mm de los bordes), generado con Chrome desde el SVG. Imprimir en "Tamaño real / 100 %" y comprobar que el contorno rosa mida unos 144 mm de ancho. El PDF no está subido a GitHub.
- Capas del SVG (las de la versión anterior): IMPRESION (texto convertido a trazos, no necesita fuentes), CORTE (trazo magenta fino) y REFERENCIA (la tapa real y sus agujeros, oculta; sirve para superponer en la prueba en papel).
- Textos: encabezado "KYRO TIMBRE / TIMBRE ESCOLAR AUTOMÁTICO", ayuda (Wi-Fi propia Kyro-Timbre, timbre.local, ver el PIN manteniendo Feriado 3 s) y rótulos de Manual, Feriado y Emergencia.
- Antes de pedir el vinilo: imprimir en papel a 100 % y probarlo sobre la tapa.

**Falta**
- Probar en la placa con la clave real: reporte completo, órdenes de punta a punta (sonar, horarios, calendario, nombre, PIN, Wi-Fi, buscar, instalar una versión y la vuelta atrás), y dejarla varias horas mirando el bloque libre (`diag.heapBloque`) y los reinicios. Hace falta el PIN de la placa y la `CLAVE_TIMBRES` del script.
- No se verificó que el aparato pueda llamarse a sí mismo por 127.0.0.1 (si no anduviera, cambiar a la IP de la Wi-Fi).
- Volver a publicar el script (`google/Codigo.gs` ahora toma el nombre del reporte y permite `PUT /nombre`, `POST /reiniciar`, `POST /actualizacion/buscar`) y probar el panel con el script real.
- Publicar una versión (como pre-release primero) solo cuando el usuario lo pida y esté probada.

## 2026-12-02 — Primer commit y repositorio maestro

- Commit `b237894`: timbre escolar automático con ESP32 para el Colegio San Miguel (firmware, página, simulador).
- Commit `0b0ddcf`: la pantalla muestra "Próximo 08:10 - Entrada"; botones del inicio más bajos; todos los timbres actualizan del repositorio maestro `wmezatec/kyro-timbre-escolar`.
- Release `v0.1.0` con `timbre.bin`; "Buscar actualización" probado desde el timbre real.

## Hasta el 2026-12-02 — Desarrollo (varias sesiones, antes del primer commit)

**Hardware y armado**
- ESP32 NodeMCU-32S de 38 pines (CP2102, COM7), relé que reemplaza el pulsador de 12 V del timbre zumbador, reloj DS3231, pantalla OLED 1,3" SH1106, tres botones arcade con LED de 5 V (Manual verde D32 / LED D19, Emergencia roja D33 / LED D18, Feriado amarillo D25 / LED D23), buzzer activo de 2 patas (D27) por un transistor BC337, fuente HLK-5M05, caja IP65.
- Cada LED y el buzzer se manejan con un BC337 y una resistencia de 1 kΩ en la base; los botones no traen resistencia, así que cada LED lleva una de 220 Ω en serie.
- Diagramas del interior, de la tapa y de los LED en el simulador (`simulador/index.html`).
- Placas a escala (`simulador/placas.html`): caja de 197 × 150 × 50 mm parada, tapa con la pantalla arriba y los botones en triángulo (separaciones con proporción áurea, botones de Ø32), cotas de plano técnico, costado de abajo con portafusible de embutir (tapa de Ø10) y tecla de 29 × 22, relé de 40 × 17, placa de LED + buzzer, circuito completo y un borrador de placa de circuito impreso de 109 × 67 mm con pistas trazadas por un ruteador. **Las medidas de los módulos son típicas: hay que confirmarlas con las piezas en mano antes de fabricar.**

**Firmware y página**
- Pantalla OLED con las fuentes de U8g2, cartel desplazable para el próximo timbre, cuenta regresiva de la emergencia, íconos de Wi-Fi, QR con la dirección (versión 1 alfanumérica, verificado con OpenCV).
- Wi-Fi con red guardada y red propia `Kyro-Timbre` de respaldo (portal cautivo, búsqueda de redes en segundo plano); si el celular abre la página y el aparato no tiene hora, la toma del celular.
- Emergencia: hay que mantener 3 s con tres pulsos; buzzer con la señal T3 (ISO 8201). Manual + Feriado juntos muestran el QR fijo 60 s (sin PIN). El PIN se ve manteniendo el Feriado 3 s (cambio del 2026-12-03, con prueba nueva en la tanda 6).
- Auto-actualización de madrugada (3:00–4:00, minuto distinto por aparato), en silencio y con dos bips cortos al terminar; probada de punta a punta.
- Página: ícono de Wi-Fi que abre el diálogo de conexión, deslizar entre pestañas, botones Manual y Emergencia que no se activan al desplazar la pantalla, Ajustes sin aclaraciones.

**Decisiones de ese período**
- Todos los timbres actualizan del repositorio maestro (no hay repositorio por cliente ni campo en Ajustes).
- El timbre no debe sonar de madrugada: a lo sumo, bips cortos.
- No se sube nada nuevo a GitHub sin que el usuario lo pida.


## 16/12/2026 · Diagnóstico 0.2.1-beta.1 (propuesta sin validar en placa)
- Código numérico de reset y configuración de relé en eventos existentes.
- Huella RTC con comprobación de integridad antes de GPIO26, después de GPIO26 y después del buzzer. R/B son órdenes, no mediciones eléctricas. Tipo: 0 nada, 1 horario, 2 manual, 3 emergencia, 4 aviso, 5 buzzer.
- Al arrancar se conserva el último diagnóstico recuperado en NVS (seg/diagSalida y seg/diagReset). No hay escrituras flash durante los pulsos. Un corte total o una huella interrumpida puede perder el contexto; no demuestra por sí solo baja tensión.
- Sin cambios en API, horarios, polaridad ni watchdog. Compilar con KYRO_RELE_TRANSISTOR. No publicar ni instalar todavía.
- Pruebas PC intentadas: 8 suites no compilaron en Linux (mocks Windows gmtime_s; ArduinoJson no localizado). Arduino CLI no disponible. Pendiente compilar ambas variantes y probar en banco aislado de la red eléctrica: buzzer solo, relé sin carga, ambos, reinicio controlado, pérdida de alimentación y recuperación de eventos.
