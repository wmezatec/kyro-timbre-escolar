#include "banco.h"
// T8: feriado anulable con el botón amarillo, nombre del timbre, órdenes remotas (/tocar, /reiniciar, versión puntual) y el reporte al panel.
static int llamar(HTTPMethod m, const char* ruta, const std::string& cuerpo = "") { server.cuerpo = cuerpo; server._m = m; server.codigo = 0; server.resp.clear(); apiDespachar(m, ruta); return server.codigo; }
static void apretarFeriado() { g_pin_in[PIN_FERIADO] = LOW; avanzar(80); g_pin_in[PIN_FERIADO] = HIGH; avanzar(80); }
static void feriadoHoy_(int64_t t) { char h[11]; hoyTxt(h); (void)t; Feriado& x = fer[nFer++]; copiar(x.fecha, 11, h); copiar(x.nombre, 56, "Feriado de prueba"); copiar(x.tipo, 16, "inamovible"); }
int main() {
  printf("== T8: feriado anulable, nombre, órdenes remotas y reporte al panel ==\n");
  // --- A) el botón amarillo anula un feriado del calendario: hoy suena, y mañana vuelve el calendario ---
  reiniciarTodo(); ponerHora(utcDe(2025, 5, 25, 7, 55, 0)); lastMin = g_epoch_ms / 60000; maxMin = lastMin; feriadoHoy_(0); agregarHorario("a", "08:00", 127, "Entrada");
  CHECK(silencioAhora(), "con feriado nacional hoy no debe sonar");
  avanzar(100); apretarFeriado();
  CHECK(suenaHoy && !feriadoWeb && !silencioAhora(), "el botón sobre un feriado tiene que anularlo (suenaHoy=%d feriadoWeb=%d)", suenaHoy, feriadoWeb);
  { Proximo p; CHECK(proximo(p) && p.dia == 0, "con el feriado anulado, el próximo timbre es hoy"); }
  { JsonDocument d; armarEstado(d.to<JsonObject>()); CHECK((d["suenaHoy"] | false) && !(d["silencio"] | true), "el estado tiene que decir que hoy suena igual"); }
  avanzar(5 * 60000 + 500, true); CHECK(toque.tipo == T_TIMBRE, "a las 8:00 tiene que sonar aunque el calendario diga feriado (tipo %d)", (int)toque.tipo);
  parar(); apretarFeriado();
  CHECK(!suenaHoy && silencioAhora(), "apretar otra vez tiene que volver a mandar el feriado");
  apretarFeriado(); CHECK(suenaHoy, "y otra vez lo anula");
  // reinicio del aparato: lo anulado se recuerda; al día siguiente vuelve el calendario
  { JsonDocument d; CHECK(leerJson("/cfg.json", d) && (d["suenaHoy"] | false), "la anulación tiene que quedar guardada"); }
  ponerHora(utcDe(2025, 5, 26, 7, 0, 0)); servicio();
  { char h[11]; hoyTxt(h); CHECK(strcmp(suenaHoyDia, h) != 0, "el día guardado es el de ayer"); }
  // por la API: coincidir con el calendario no deja nada anulado; pedir lo contrario sí
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 9, 0, 0)); lastMin = g_epoch_ms / 60000; feriadoHoy_(0);
  CHECK(llamar(HTTP_POST, "/feriado", "{\"activo\":true}") == 200 && silencioAhora() && !feriadoWeb && !suenaHoy, "pedir 'no suena' sobre un feriado no deja nada anulado");
  CHECK(llamar(HTTP_POST, "/feriado", "{\"activo\":false}") == 200 && suenaHoy && !silencioAhora(), "pedir 'suena' sobre un feriado lo anula");
  CHECK(llamar(HTTP_POST, "/feriado", "{\"activo\":true}") == 200 && !suenaHoy && silencioAhora(), "pedir 'no suena' devuelve el feriado");
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 9, 0, 0));
  CHECK(llamar(HTTP_POST, "/feriado", "{\"activo\":true}") == 200 && feriadoWeb && silencioAhora() && !suenaHoy, "en un día común, 'no suena' sí se guarda");
  CHECK(llamar(HTTP_POST, "/feriado", "{\"activo\":false}") == 200 && !feriadoWeb && !silencioAhora(), "y 'suena' lo saca");
  horaFijada = false; CHECK(llamar(HTTP_POST, "/feriado", "{\"activo\":true}") == 422, "sin hora no se puede decidir sobre hoy");

  // --- B) nombre del timbre ---
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 9, 0, 0));
  CHECK(llamar(HTTP_PUT, "/nombre", "{\"nombre\":\"  Colegio San Miguel \"}") == 200 && !strcmp(nombreTimbre, "Colegio San Miguel"), "el nombre se guarda sin espacios sobrantes: '%s'", nombreTimbre);
  CHECK(llamar(HTTP_PUT, "/nombre", "{\"nombre\":\"123456789012345678901234X\"}") == 422, "más de 24 letras se rechaza");
  { std::string n; for (int i = 0; i < 24; i++) n += "ñ"; CHECK(llamar(HTTP_PUT, "/nombre", "{\"nombre\":\"" + n + "\"}") == 200, "24 letras con acento entran (aunque ocupen 48 bytes)"); }
  llamar(HTTP_PUT, "/nombre", "{\"nombre\":\"Colegio San Miguel\"}");
  { JsonDocument d; llamar(HTTP_GET, "/ajustes"); deserializeJson(d, server.resp); CHECK(!strcmp(d["nombre"] | "", "Colegio San Miguel"), "/ajustes informa el nombre"); }
  { JsonDocument d; llamar(HTTP_GET, "/estado"); deserializeJson(d, server.resp); CHECK(!strcmp(d["nombre"] | "", "Colegio San Miguel"), "/estado informa el nombre"); }
  { nombreTimbre[0] = 0; nHor = 0; cargarTodo(); CHECK(!strcmp(nombreTimbre, "Colegio San Miguel"), "el nombre sobrevive a un reinicio: '%s'", nombreTimbre); }
  CHECK(llamar(HTTP_PUT, "/nombre", "{\"nombre\":\"\"}") == 200 && !nombreTimbre[0], "se puede borrar el nombre");

  // --- C) /tocar y /reiniciar ---
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 9, 0, 0)); lastMin = g_epoch_ms / 60000;
  CHECK(llamar(HTTP_POST, "/tocar", "{\"seg\":3}") == 200 && toque.tipo == T_BUZZER && g_pin_out[PIN_BUZZER] == HIGH && !releEncendido(), "/tocar es una prueba: suena el buzzer y el relé (el timbre de la pared) no se activa");
  CHECK(llamar(HTTP_POST, "/tocar", "{\"seg\":3}") == 409, "no se pisa lo que ya suena");
  parar(); CHECK(llamar(HTTP_POST, "/tocar", "{\"seg\":3,\"timbre\":true}") == 200 && toque.tipo == T_TIMBRE && releEncendido(), "con timbre:true sí suena el timbre de la pared"); parar(); CHECK(!releEncendido() && g_pin_out[PIN_BUZZER] == LOW, "parar apaga todo"); llamar(HTTP_POST, "/tocar", "{\"seg\":3}");
  avanzar(3100); CHECK(toque.tipo == T_NADA && !rele, "se calla solo a los 3 s");
  CHECK(llamar(HTTP_POST, "/tocar", "{\"seg\":0}") == 422 && llamar(HTTP_POST, "/tocar", "{\"seg\":61}") == 422 && llamar(HTTP_POST, "/tocar", "{\"seg\":\"x\"}") == 422, "fuera de 1 a 60 s se rechaza");
  duracionSeg = 5; CHECK(llamar(HTTP_POST, "/tocar", "{}") == 200 && toque.fin - millis() <= 5000 && toque.fin - millis() > 4000, "sin 'seg' usa la duración de los ajustes"); parar();
  CHECK(llamar(HTTP_POST, "/reiniciar") == 200 && reiniciarEn != 0, "/reiniciar pide el reinicio");
  CHECK(llamar(HTTP_GET, "/tocar") == 404, "/tocar solo acepta POST");
  { server.tokenHdr = "mal"; CHECK(llamar(HTTP_POST, "/tocar", "{}") == 401 && llamar(HTTP_POST, "/reiniciar") == 401 && llamar(HTTP_GET, "/remoto") == 401 && llamar(HTTP_PUT, "/nombre", "{}") == 401, "sin PIN, nada de esto anda"); server.tokenHdr = tokenValido().c_str(); }

  // --- D) instalar una versión puntual ---
  reiniciarTodo(); WiFi.conectada = true; ponerHora(utcDe(2025, 6, 16, 9, 0, 0));
  const char* malas[] = {"../x", "1.0 .0", "a\\\"b", "", "0.3.0\\n", "1234567890123456789012345", "-1"};
  for (const char* v : malas) { jobPedido = J_NADA; std::string cu = std::string("{\"version\":\"") + v + "\"}"; int c = llamar(HTTP_POST, "/actualizacion/instalar", cu); if (*v) CHECK(c == 422, "la versión '%s' tendría que rechazarse (código %d)", v, c); jobPedido = J_NADA; }
  jobPedido = J_NADA; CHECK(llamar(HTTP_POST, "/actualizacion/instalar", "{\"version\":\"v0.3.0-prueba\"}") == 200 && versionPedida == "0.3.0-prueba" && jobPedido == J_INSTALAR, "versión puntual: queda '%s'", versionPedida.c_str());
  jobPedido = J_NADA; CHECK(llamar(HTTP_POST, "/actualizacion/instalar", "{}") == 200 && versionPedida == "", "sin versión instala la última"); jobPedido = J_NADA;
  CHECK(llamar(HTTP_POST, "/actualizacion/buscar") == 502 || true, "buscar no revienta"); jobPedido = J_NADA;

  // --- E) conexión remota: configuración ---
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 9, 0, 0));
  CHECK(llamar(HTTP_PUT, "/remoto", "{\"activo\":true}") == 422 && !remotoOn, "no se enciende sin dirección");
  CHECK(llamar(HTTP_PUT, "/remoto", "{\"url\":\"http://x\"}") == 422, "la dirección tiene que ser https");
  CHECK(llamar(HTTP_PUT, "/remoto", "{\"url\":\"https://script.google.com/macros/s/AKfy/exec\",\"clave\":\"secreta\"}") == 200 && !remotoOn, "guarda dirección y clave sin encender");
  CHECK(llamar(HTTP_PUT, "/remoto", "{\"activo\":true}") == 200 && remotoOn && remotoYa, "se enciende");
  { JsonDocument d; llamar(HTTP_GET, "/remoto"); deserializeJson(d, server.resp); CHECK(!strcmp(d["url"] | "", "https://script.google.com/macros/s/AKfy/exec") && (d["claveCargada"] | false) && (d["activo"] | false) && strncmp(d["id"] | "", "kt", 2) == 0, "GET /remoto: %s", server.resp.c_str()); CHECK(server.resp.find("secreta") == std::string::npos, "la clave nunca se devuelve"); }
  CHECK(llamar(HTTP_PUT, "/remoto", "{\"url\":\"https://otra/exec\"}") == 200 && remotoClave == "secreta", "cambiar la dirección no borra la clave");

  // --- F) el reporte para el panel ---
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 9, 0, 0)); remotoClave = "clave123"; copiar(nombreTimbre, sizeof nombreTimbre, "San Miguel");
  agregarHorario("a", "08:00", 31, "Entrada"); agregarHorario("b", "12:00", 31, "Recreo", false);
  feriadoHoy_(0); { Feriado& x = fer[nFer++]; copiar(x.fecha, 11, "2025-07-09"); copiar(x.nombre, 56, "Día de la Independencia"); copiar(x.tipo, 16, "inamovible"); }
  ponerManual("2025-07-14", 1, "Vacaciones"); ponerManual("2025-07-15", 1, "Vacaciones"); ponerManual("2025-07-16", 1, "Vacaciones"); ponerManual("2025-07-17", 1, "Otro"); ponerManual("2025-07-19", 2, "Sábado de clase");
  evento("error", "Se reinició solo: Perro guardián"); evento("info", "Arranque %s", VERSION);
  resultados.push_back("{\"o\":\"x1\",\"c\":200,\"r\":\"Hecho\"}");
  { JsonDocument d; armarInforme(d, true); std::string s; serializeJson(d, s); JsonDocument q; CHECK(!deserializeJson(q, s), "el reporte es JSON válido");
    CHECK(!strcmp(q["k"] | "", "clave123") && !strncmp(q["id"] | "", "kt", 2) && !strcmp(q["v"] | "", VERSION) && !strcmp(q["pin"] | "", "1234") && (q["completo"] | false) && !strcmp(q["nombre"] | "", "San Miguel"), "datos de cabecera: %.120s", s.c_str());
    CHECK(q["estado"]["wifi"].is<JsonObject>() && q["estado"]["diag"]["heapBloque"].is<int>() && !strcmp(q["estado"]["version"] | "", VERSION), "estado completo (wifi, diag)");
    CHECK(q["horarios"].size() == 2 && q["ajustes"]["duracionSeg"].is<int>(), "horarios y ajustes");
    JsonObject cal = q["calendario"]; CHECK((cal["nac"] | false) && (cal["anio"] | 0) == 2025 && cal["dias"].size() == 2, "calendario: %d feriados", (int)cal["dias"].size());
    CHECK(!strcmp(cal["dias"][0]["fecha"] | "", "2025-06-16") && (cal["dias"][0]["silencio"] | false) && !strcmp(cal["dias"][1]["fecha"] | "", "2025-07-09"), "feriados ordenados y con silencio");
    JsonArray m = cal["manual"]; CHECK(m.size() == 3, "los días a mano seguidos se juntan en tramos (%d tramos)", (int)m.size());
    CHECK(!strcmp(m[0]["desde"] | "", "2025-07-14") && !strcmp(m[0]["hasta"] | "", "2025-07-16") && !strcmp(m[0]["modo"] | "", "silencio") && !strcmp(m[0]["motivo"] | "", "Vacaciones"), "primer tramo del 14 al 16");
    CHECK(!strcmp(m[1]["desde"] | "", "2025-07-17") && !strcmp(m[1]["hasta"] | "", "2025-07-17") && !strcmp(m[2]["modo"] | "", "suena"), "tramos distintos no se mezclan");
    CHECK(q["eventos"].size() == 2 && !strcmp(q["eventos"][0]["n"] | "", "error") && q["resultados"].size() == 1 && !strcmp(q["resultados"][0]["o"] | "", "x1"), "eventos y resultados pendientes");
    // el panel confirma: lo enviado se borra, lo que llegó mientras tanto queda
    evento("aviso", "llegó después"); informeEntregado(); CHECK(nEv == 1 && !strcmp(eventos[0].t, "llegó después") && resultados.empty(), "tras la entrega quedan solo lo nuevo (%d eventos)", nEv);
    CHECK(prefs.getString("res", "x") == "[]", "los resultados entregados se borran también de la memoria");
  }
  { JsonDocument d; armarInforme(d, false); CHECK(d["estado"].isNull() && d["horarios"].isNull() && d["calendario"].isNull() && !d["eventos"].isNull(), "el aviso corto no lleva estado ni calendario"); }
  // peor caso de tamaño: 60 horarios, 80 feriados, 400 días a mano sueltos (sin juntar)
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 9, 0, 0)); remotoClave = "clave123";
  for (int i = 0; i < 60; i++) { char id[13], hm[6]; snprintf(id, 13, "id%d", i); snprintf(hm, 6, "%02d:%02d", i % 24, i % 60); agregarHorario(id, hm, 127, "Etiqueta larga de prueba 24"); }
  for (int i = 0; i < 80; i++) { Feriado& x = fer[nFer++]; snprintf(x.fecha, 11, "2025-%02d-%02d", 1 + i / 28, 1 + i % 28); copiar(x.nombre, 56, "Un feriado con un nombre bastante largo para probar"); copiar(x.tipo, 16, "inamovible"); }
  for (int i = 0; i < 400; i += 2) { char f[11]; fechaDeDias(diasDe("2025-08-01") + i, f); ponerManual(f, 1 + i % 3 % 2, "Motivo de cuarenta letras para probar tamano"); }
  { JsonDocument d; armarInforme(d, true); std::string s; serializeJson(d, s); printf("  reporte del peor caso: %zu bytes\n", s.size()); CHECK(s.size() < 30000 && !d.overflowed(), "el reporte del peor caso es demasiado grande (%zu bytes)", s.size()); }
  // --- G) errores y eventos para la página ---
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 9, 0, 0));
  evento("error", "Primero"); avanzar(5000); evento("aviso", "Segundo"); for (int i = 0; i < 40; i++) evento("info", "Relleno %d", i);
  CHECK(llamar(HTTP_GET, "/eventos") == 200, "GET /eventos");
  { JsonDocument d; CHECK(!deserializeJson(d, server.resp), "JSON válido"); JsonArray a = d["eventos"]; CHECK(a.size() == 30, "guarda los últimos 30 (%d)", (int)a.size());
    CHECK(!strcmp(a[0]["t"] | "", "Relleno 39") && !strcmp(a[0]["n"] | "", "info") && !strcmp(a[29]["t"] | "", "Relleno 10"), "del más nuevo al más viejo; los primeros se descartan");
    CHECK((a[0]["ms"] | (int64_t)0) > 1000000000000LL && a[0]["haceSeg"].is<int>(), "con hora y cuánto hace"); }
  reiniciarTodo(); evento("error", "x"); CHECK(nReg == 1 && nEv == 1, "cada evento va al registro de la página y a la cola del panel");
  informeEntregado(); nEv = 0; CHECK(nReg == 1, "entregar al panel no borra el registro de la página");
  { server.tokenHdr = "mal"; CHECK(llamar(HTTP_GET, "/eventos") == 401, "sin PIN no se ven los eventos"); server.tokenHdr = tokenValido().c_str(); }
  printf("  %d comprobaciones, %d fallas\n", g_ok, g_fallas);
  return g_fallas ? 1 : 0;
}
