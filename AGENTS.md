# Kyro Timbre Escolar

- Mantener todo simple: pocas carpetas, pocos archivos, sin documentos de más.
- Branding **Kyro Neo** (referencias: KyroNeoBoard, KyroZineGenerator, Kyro Reloj `pagina/`). Paleta: crema `#fffaf0`, papel `#efe8d8`, tinta `#16130f`, verde `#2b6b58`, rojo `#d9381a`, amarillo `#ffe14d`. Archivo + Bowlby One SC (fuentes locales en `Kyro Reloj/pagina/fonts/`). Bordes negros, sombras duras.
- La página del timbre no usa nada externo (ni CDN ni fuentes online): la red puede no tener internet.
- Compilar con `arduino-cli` (core `esp32:esp32`): `arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs firmware/timbre`. Si cambia algo en `web/`, antes `python firmware/empaquetar.py`. Si cambia la API, cambiar `simulador/nucleo.js` y `firmware/timbre/api.h`. `esptool` de esta PC usa comandos con guion bajo (`flash_id`). El ESP32 está en COM7.
- El proyecto vive en la cuenta de GitHub **wmezatec** (WMTec), repositorio `kyro-timbre-escolar`, hecho para el Colegio San Miguel. En esta PC hay dos cuentas de `gh`: para subir a wmezatec usar `GH_TOKEN=$(gh auth token -u wmezatec)` (la cuenta activa es otra). No subir nada nuevo sin que el usuario lo pida.
- `web/` es la página real; `simulador/nucleo.js` es la misma lógica que tendrá el firmware y responde a la misma API (`/api/*`). Si cambia la API, cambiar las dos cosas.
- Probar en Chrome con `abrir-simulador.bat` (usa `simulador/servidor.py`, un servidor sin caché en el puerto 8765).
- La pantalla OLED del simulador (`simulador/oled.js`) es un calco de `firmware/timbre/pantalla.h`: mismas posiciones y las mismas fuentes de U8g2 (`u8g2.js` las decodifica; `u8g2-fuentes.js` se generó de `u8g2_fonts.c`). Si cambia una pantalla, cambiar las dos. Si se usa otra fuente de U8g2, agregarla a `u8g2-fuentes.js`.
- Después de cambiar el firmware correr `python firmware/pruebas/correr.py` (deben pasar las 7 tandas) y compilar sin avisos. Probar en la placa lo que la PC no puede (Wi-Fi, actualización, cortes de luz). Anotar cada cambio y cada prueba en `BITACORA.md`.
- La API exige PIN (`X-Token`) salvo `/api/info` y `/api/login`. Si se agrega una ruta, queda protegida sola; si cambia la API, cambiar también `simulador/nucleo.js` y `firmware/timbre/api.h`.
- La actualización automática instala sola en todos los timbres: no publicar una versión sin haberla probado en la placa (incluida la vuelta atrás) y sin que el usuario lo pida. Si es de prueba, publicarla como pre-release (`/releases/latest` la ignora).
