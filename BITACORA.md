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
- La pantalla del aparato muestra el PIN debajo del QR al apretar Manual + Feriado.

### Decisiones
- PIN de 4 números, generado al azar la primera vez y visible en la pantalla del aparato; el usuario lo cambia en Ajustes. Los botones físicos no piden PIN.
- La bitácora es este documento, no un registro dentro del aparato.
- Hasta que el usuario cambie el PIN, el de la placa de pruebas es el que quedó de las pruebas; está anotado en la respuesta, no acá.

### Pendiente
- **Probar de noche:** el reinicio de las 4:30 y la actualización automática de las 3:00 con la versión nueva.
- **Sin probar en la placa:** reconexión Wi-Fi, actualización real desde GitHub con corte de luz, caída de tensión al activar el relé, reloj o pantalla desconectados, uso de varios días.
- **Firmar las versiones** (la flota instala de GitHub sin firma) y hacer un lanzamiento escalonado.
- Confirmar con la pantalla real que el PIN se ve al apretar Manual + Feriado.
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
- Se genera al azar la primera vez y se ve en la pantalla del aparato con Manual + Feriado apretados juntos. Se puede cambiar desde Ajustes.
- La página lo pide y recibe una llave (token) que manda en cada pedido; cambiar el PIN anula las llaves viejas. Las páginas de otros sitios no pueden mandar órdenes porque no pueden agregar esa llave.
- Después de 5 PIN equivocados el ingreso se bloquea 30 s, y el bloqueo se duplica hasta 15 min.

**Sin probar todavía:** reconexión Wi-Fi, actualización real con corte de luz, caída de tensión al activar el relé, reloj o pantalla desconectados, y pruebas de varios días.

**Pendiente de esta entrada:** terminar la versión 0.2.0, repetir todas las pruebas (PC y placa), probar la vuelta atrás con una versión defectuosa a propósito, y recién entonces publicar. Nada se sube a GitHub sin que el usuario lo pida: la actualización automática instala sola en todos los timbres.

---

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
- Emergencia: hay que mantener 3 s con tres pulsos; buzzer con la señal T3 (ISO 8201). Manual + Feriado juntos muestran el QR fijo 60 s.
- Auto-actualización de madrugada (3:00–4:00, minuto distinto por aparato), en silencio y con dos bips cortos al terminar; probada de punta a punta.
- Página: ícono de Wi-Fi que abre el diálogo de conexión, deslizar entre pestañas, botones Manual y Emergencia que no se activan al desplazar la pantalla, Ajustes sin aclaraciones.

**Decisiones de ese período**
- Todos los timbres actualizan del repositorio maestro (no hay repositorio por cliente ni campo en Ajustes).
- El timbre no debe sonar de madrugada: a lo sumo, bips cortos.
- No se sube nada nuevo a GitHub sin que el usuario lo pida.
