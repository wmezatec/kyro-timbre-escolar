# Kyro Timbre Escolar

Timbre escolar automático con ESP32. Suena solo a los horarios cargados, se maneja desde el celular y funciona sin internet.

> Proyecto de **WMTec** (cuenta de GitHub **wmezatec**), hecho para el **Colegio San Miguel**.

## Probarlo sin el ESP32

Doble clic en `abrir-simulador.bat`. Abre en Chrome un timbre de mentira: la tapa de la caja (con sus botones, luces y feriado), el interior (ESP32, relé, reloj DS3231 y timbre) y la página real conectada a ese timbre.

Se puede adelantar el reloj ("5 s antes del próximo timbre"), cortar el Wi-Fi, desconectar el reloj o cortar la luz. Suena una campana eléctrica; el navegador solo la deja sonar después de tu primer toque.

## Cómo funciona

- El ESP32 activa un relé que hace sonar el timbre.
- Los maestros usan una página que el propio ESP32 sirve (`http://timbre.local`), desde el celular o la PC. Ahí cargan los horarios.
- Tiene un reloj DS3231, así que sigue sonando aunque no haya internet ni Wi-Fi.
- **Feriado:** un botón amarillo en la caja (y otro en la página). Un toque dice "hoy no suena" y otro toque lo anula; los dos se ven igual en la página y en la caja. El LED del botón queda **encendido** mientras hoy no suena y **apagado** si suena normal. Se apaga solo a la medianoche.
- **Calendario:** el timbre baja solo de internet los feriados nacionales (al encender, cada día y cuando vuelve el Wi-Fi) desde [ArgentinaDatos](https://argentinadatos.com), datos abiertos de Argentina, y los guarda para cuando no haya internet. No hay ningún feriado precargado en el proyecto. Los feriados de la Provincia de Buenos Aires y los días de la escuela (vacaciones de invierno, jornadas) no tienen una fuente gratuita que los publique, así que se cargan a mano en el calendario, por rango de días. Cualquier día se puede forzar a "no suena" o "suena igual".
- **Manual:** suena mientras mantenés apretado el botón, en la caja y en la página (si la página pierde la conexión, se calla solo a los 3 s).
- **Emergencia:** sonido prolongado (3 minutos por defecto; se elige de 3 a 35 minutos en Ajustes); funciona siempre, aun en feriado. En la caja hay que **mantener apretado 3 segundos** (tres pulsos cortos: al apretar, al segundo 1 y al segundo 2; a los 3 s empieza a sonar continuo) y se para con **un solo toque**. En la página es igual: mantener apretado 3 segundos (con los tres pulsos) y se para con un toque.
- En cada horario el timbre suena **un solo sonido continuo** (8 s por defecto, se ajusta en Ajustes). No hay toques corto, normal o largo. Un buzzer dentro de la caja suena a la vez que el timbre.
- Cambiar la Wi-Fi: si no encuentra la red guardada, crea la suya (`Kyro-Timbre`) para volver a configurarla desde el celular. Mientras tanto sigue sonando con el reloj.
- Actualizar: desde la página, subiendo un archivo `.bin` o tocando "Buscar actualización" (baja la última versión del repositorio maestro `wmezatec/kyro-timbre-escolar`; todos los timbres actualizan de ahí). Los horarios no se pierden. Además, de madrugada (entre las 3:00 y las 4:00, un minuto distinto en cada aparato) el timbre mira solo si hay una versión nueva y la instala en silencio: no suena y, al terminar, hace solo dos bips cortos. No lo hace si suena algo o si hay un timbre programado en los próximos 10 minutos; se apaga con el interruptor "Actualizar solo de madrugada" de Ajustes.
- Si el timbre se queda sin hora (sin DS3231 ni internet), no suena solo hasta tenerla; manual y emergencia siguen andando.
- Al encender hace 3 bips con el buzzer. En emergencia el buzzer hace la señal de evacuación T3 (ISO 8201: 3 pitidos de 0,5 s y 1,5 s de pausa) y la campana (el relé) hace el mismo patrón.
- Con la red propia `Kyro-Timbre` encendida, el timbre contesta como si tuviera internet para que el celular no se pase a los datos móviles; si igual no abre, desactivar los datos móviles.

## Cómo se abre la página (QR en la pantalla)

La tapa no lleva QR impreso. La pantalla OLED, cada 14 segundos durante 5, muestra un **QR con la dirección actual del timbre** (por ejemplo `http://192.168.1.50`): el docente lo escanea con la cámara del celular y se abre la página en Chrome. Como se arma con la dirección que el timbre tiene en ese momento, siempre sirve, aunque el router le cambie la IP, y no depende de `timbre.local` (que muchos Android no resuelven). Si el timbre no encuentra la Wi-Fi y crea su propia red, la pantalla pide conectarse a `Kyro-Timbre` y después escanear. No hay APK: se usa siempre desde Chrome.

## Carpetas

- `web/` — la página del timbre (celular primero, con versión escritorio). Marca Kyro Neo: sin contornos, sombras duras, desplegables propios.
- `simulador/` — el timbre de mentira para probar todo sin el ESP32.
- `firmware/` — programa del ESP32: `timbre/` (el programa; `webdata.h` se genera) y `empaquetar.py` (mete la página `web/` adentro del programa).
- `docs/` — página pública con la guía de armado y la última versión del firmware (falta).
- `abrir-simulador.bat` — abre el simulador.

## Firmware

El programa del ESP32 está en `firmware/timbre/`. Hace lo mismo que `simulador/nucleo.js` y responde a la misma API: horarios, feriado, manual, emergencia, calendario de feriados nacionales (los baja de ArgentinaDatos por HTTPS), hora por el reloj DS3231 o por internet, pantalla OLED con el QR (el simulador dibuja la misma pantalla con las mismas fuentes de la librería U8g2), LED de los botones, y actualización por archivo o desde GitHub. La página (`web/`) va adentro del mismo `.bin`, así que una actualización cambia todo junto.

Compilar (hace falta `arduino-cli`, el core `esp32:esp32` y las librerías `ArduinoJson` y `U8g2`):

```
python firmware/empaquetar.py        # solo si cambió algo en web/
arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs firmware/timbre
arduino-cli upload  --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs -p COM7 firmware/timbre
```

- Con Wi-Fi guardada se abre en `http://timbre.local`. Sin Wi-Fi, o si la red del colegio no responde en 20 s, enciende la red propia `Kyro-Timbre` (abierta, `http://192.168.4.1`) y sigue intentando volver a la del colegio.
- Un timbre nuevo arranca **sin horarios**: los carga el colegio desde la página (hay plantillas).
- Si no hay hora (reloj sin pila y sin internet), no suena solo; la pantalla pide poner la hora.
- El relé nunca queda encendido más de 2 minutos y, si el programa se cuelga, el perro guardián lo reinicia con el relé apagado.
- **PIN de 4 números:** para entrar a la página hace falta un PIN. El aparato genera uno al azar la primera vez y se ve en su pantalla **manteniendo apretado el Feriado 3 segundos** (aparece el QR y debajo el PIN, 10 s; el LED del Feriado parpadea 3 s y no suena nada). Se cambia en Ajustes, "Cambiar PIN". La página recibe una llave (`X-Token`) que manda en cada pedido, así una página de otro sitio no puede hacer sonar el timbre. Tras 5 PIN equivocados el ingreso se bloquea 30 s, y el bloqueo se duplica hasta 15 min. Los botones de la caja no piden PIN.
- **Guardado a prueba de cortes de luz:** cada archivo se escribe aparte y recién entonces reemplaza al anterior, así que un corte en medio del guardado no borra los horarios.
- **Actualización con vuelta atrás:** una versión nueva queda "a prueba" durante 1 minuto; si el programa se cuelga o reinicia antes de confirmarse, el aparato vuelve solo a la versión anterior.
- **Servicio a distancia:** en Ajustes, "Ver diagnóstico" muestra versión, tiempo encendido, cantidad de reinicios y su motivo (encendido, perro guardián, error del programa, baja tensión…), memoria libre y señal Wi-Fi. De madrugada (4:30), si lleva más de 20 horas encendido y no hay un timbre cerca, se reinicia solo para limpiar la memoria.
- El servidor de la página corre aparte del programa principal: una conexión lenta o colgada no frena los botones ni el relé.
- La versión sale de la constante `VERSION` de `timbre.ino`. Para publicar: cargar en GitHub una release de `wmezatec/kyro-timbre-escolar` con el archivo `timbre.bin` (el `.bin` que deja `arduino-cli compile`).

## Pruebas

`firmware/pruebas/` compila el código real del firmware en la PC con un ESP32 simulado y lo prueba a fondo: fechas 2000–2100, el programador (semana, año completo, desborde del contador de 49 días, saltos de hora), el relé con 240.000 eventos al azar, cortes de luz mientras se guarda, 300.000 llamadas a la API con entradas rotas o maliciosas, el próximo timbre y los botones, y el PIN. Se corre con `python firmware/pruebas/correr.py` (hace falta `zig` o `clang++`/`g++`, y ArduinoJson). Después de cualquier cambio de firmware hay que correrlas y compilar. Las pruebas en la placa y los hallazgos están en `BITACORA.md`.

Para probar versiones en la placa hay dos interruptores de compilación que no existen en producción: `-DKYRO_DEPURAR` (muestra el PIN por USB) y `-DKYRO_MALO` (una versión que se cuelga a los 3 s, para probar la vuelta atrás). Se pasan con `--build-property "compiler.cpp.extra_flags=-DKYRO_DEPURAR"`.

## Hardware

- ESP32 DevKit V1 (ESP32-D0WDQ6, 4 MB).
- Módulo relé de 1 canal, 5 V, con optoacoplador (con el relé Songle SRD-05VDC-SL-C de 10 A). Entrada de 3 pines: **IN, GND, VCC**; salida: bornera de 3 tornillos NC, COM y NO. Si no tiene puente H/L, es de nivel bajo (se activa con IN a GND): el firmware usa el pin en colector abierto (activar = poner a GND, apagar = soltar el pin) para que el ESP32 lo apague bien.
- Módulo RTC DS3231 con memoria AT24C32 (placa ZS-042 / HW-84). Se usan 4 pines: SCL, SDA, VCC (a 3V3) y GND. Pila CR2032 común (no recargable). Esta placa trae un circuito que intenta cargar la pila (una resistencia de 200 Ω, marcada 201, en serie con un diodo, junto al portapilas): hay que anularlo sacando esa resistencia (o el diodo). Con VCC a 3,3 V casi no carga, pero se saca igual por seguridad: una CR2032 cargada se puede calentar o perder.
- Timbre zumbador A.S.C 10×10, 220 V, **salida a pulsador de 12 V**: el relé se conecta en lugar del pulsador (contacto seco, sin tocar los 220 V). Confirmarlo con el manual o midiendo antes de cablear.
- Pantalla OLED de 1,3" de 128×64 puntos blancos, I2C, con chip SH1106 (alimentación de 3 a 5 V; verificar el orden de los pines en la serigrafía de la placa). Pines GND, VCC, SCL y SDA; va en la tapa y comparte el bus I2C con el reloj (dirección 0x3C). Muestra la hora y la fecha, el próximo timbre, "HOY NO SUENA", la cuenta de la emergencia, la actualización y, cada 14 s durante 5 s, un QR con la dirección del timbre.
- Buzzer activo de 5 V (módulo con transistor, por ejemplo KY-012) dentro de la caja: suena en paralelo al timbre, con el mismo patrón. Revisar el orden de los pines de la placa y si se activa con nivel alto o bajo.
- Tres botones arcade con LED de **5 V** en la tapa (agujero de 30 mm, 4 terminales faston macho): **Manual** (verde), **Feriado** (amarillo) y **Emergencia** (rojo). Cada LED se maneja con un transistor NPN. La ficha del vendedor tiene el título en 12 V y la especificación en 5 V: probarlos al recibirlos.
- Todo se **suelda** (sin cables Dupont): cable flexible de 22 AWG en varios colores, estaño, termocontraíble y una plaqueta perforada para los transistores.
- Fuente de 220 V a 5 V de 1 A (módulo HLK-5M05), con fusible de 0,5 A lento y una tecla de encendido de 2 polos (ON/OFF) en el costado de la caja.

Pines (con los nombres de la serigrafía de la placa, NodeMCU ESP-32S de 38 pines, con CP2102 y micro-USB, USB abajo):

| Qué | Pin |
|---|---|
| Relé (entrada IN) | D26 |
| Botón manual | D32 |
| Botón de emergencia | D33 |
| Botón de feriado | D25 |
| LED del botón Manual / Emergencia / Feriado | D19 / D18 / D23, cada uno por un transistor NPN BC337 con una resistencia de 1 kΩ en la base; el botón no trae resistencia, así que cada LED lleva además una de 220 Ω en serie (positivo a 5 V) |
| Buzzer interno (activo, 5 V, suelto) | D27 por un transistor NPN y una resistencia de 1 kΩ; el + del buzzer a 5 V |
| Placa ESP32 | NodeMCU ESP-32S de 38 pines (la que tenés): el pin de alimentación se llama 5V; la serigrafía está en la cara de atrás y los números de GPIO llevan una P (P26 = GPIO26) |
| Reloj DS3231 y pantalla OLED | SDA en D21, SCL en D22 (el mismo bus para los dos), VCC a 3V3, GND |
| Alimentación del relé | 5V a VCC y GND a GND |

Los botones van de cada pin a GND (el programa usa la resistencia interna). No se usan D2, D5, D12, D14 ni D15: tienen funciones al arrancar y pueden hacer sonar el timbre sin querer.

## Caja y medidas

**Caja elegida:** estanca IP65 de **200 × 200 × 100 mm** (ABS o policarbonato, tapa con tornillos). El simulador dibuja la tapa y su vista desde adentro a escala con esas medidas.

Medidas aproximadas de cada pieza (varían según el vendedor; confirmar con la pieza en la mano):

| Pieza | Medida | Nota |
|---|---|---|
| ESP32 NodeMCU ESP-32S (38 pines) | ≈ 55 × 28 × 15 mm | los clones difieren; el ancho figura entre 23 y 28,5 mm según la fuente |
| Módulo relé de 1 canal | ≈ 50 × 26 × 19 mm | hay versiones más cortas de ≈ 34 × 26 mm; agujeros de 3 mm |
| Reloj DS3231 (ZS-042) | ≈ 38 × 22 × 14 mm | la pila va por debajo |
| Pantalla OLED 1,3" (SH1106) | placa de 35 × 34 a 40 × 37 mm según el vendedor; área visible 29,4 × 14,7 mm | los agujeros de montaje no están publicados de forma uniforme: medir la placa |
| Botón arcade con LED (x3) | agujero de 30 mm; la profundidad detrás del panel se mide al recibirlos | es lo más profundo de la caja |
| Fuente HLK-5M05 (220 V a 5 V, 1 A) | ≈ 38 × 23 × 18 mm | la HLK-PM01 (≈ 34 × 20 × 15 mm, 0,6 A) queda justa para el ESP32 con Wi-Fi |
| Tecla ON/OFF de 2 polos (KCD4 con neón) | agujero ≈ 30 × 22 mm (medirlo al recibirla) | 250 V; va en el costado de abajo |
| Prensacables PG9 (x2) | agujero de ≈ 15 mm | en el costado de abajo: uno para la alimentación y otro para los cables al pulsador del timbre |

**Por qué 200 × 200 × 100:** los módulos de la base (ESP32, relé, reloj y fuente) se acomodan en dos filas con aire para los cables, y la profundidad de 100 mm alcanza aunque los pulsadores (hasta 60 mm) queden sobre los módulos (≈ 20 mm). Una caja de 150 × 150 × 70 mm entra, pero muy justa, y con la fuente de 220 V adentro no la recomiendo.

**En la tapa** (a escala, 200 × 200 mm): arriba el nombre, y debajo la pantalla en el medio, detrás de una ventana de 34 × 19 mm sellada con un acrílico; abajo, en una sola fila, los tres botones arcade (agujero de 30 mm) con 60 mm entre centros: Manual a la izquierda, Feriado en el medio y Emergencia a la derecha. La placa de la pantalla va por dentro, con los 4 pines (GND, VCC, SCL, SDA) hacia abajo, girada 180°: el firmware da vuelta la imagen. Cada botón baja con 4 cables (señal, GND, +5 V del LED y LED −) y la pantalla con otros 4.

**Alimentación:** la caja trae su propia fuente de 5 V (HLK-5M05, de 1 A: el ESP32 con Wi-Fi tiene picos de 0,3 a 0,5 A, y hasta unos 0,7 A al arrancar). La línea de 220 V entra por un prensacables, pasa por un fusible de 0,5 A lento y por una tecla ON/OFF de 2 polos (250 V, estanca) y llega a la fuente; la salida de 5 V va al VIN y al GND del ESP32, con un capacitor de 220 a 470 µF cerca. La parte de 220 V la conecta una persona idónea, con los bornes tapados, y la tecla va en el costado de abajo, lejos de la tapa que se abre. Si se prefiere no tener 220 V dentro de la caja, la alternativa es un adaptador USB de 5 V (1 A) enchufado afuera, con la tecla en la línea de 5 V.

El timbre zumbador (≈ 10 × 10 cm) es una unidad aparte, en la pared; no va dentro de la caja.

## Estado

- Hecho: página del timbre (inicio, horarios, calendario, ajustes) y simulador, probados en Chrome (celular y escritorio).
- Hecho: firmware del ESP32 (ocupa 77 % de la memoria de programa), cargado y probado en la placa: arranque, reloj DS3231, Wi-Fi, red propia, búsqueda de redes, hora por internet, descarga de feriados, página, pantalla y botones. Falta probar con la caja armada: el relé con el timbre real, la emergencia con el buzzer y las actualizaciones desde GitHub.
- Anotado para después (todavía no aplicado): en la pantalla OLED, cuando el timbre no está conectado a la Wi-Fi (usa su red propia), dibujar el ícono de Wi-Fi tachado con una raya diagonal en vez del ícono con la palabra AP.
- Falta: pruebas en la placa, página pública con la guía de armado y las versiones.
