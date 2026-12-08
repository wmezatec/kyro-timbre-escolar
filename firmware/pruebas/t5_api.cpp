#include "banco.h"
#include <random>
static std::mt19937 rng(42);
static std::string rs(int maxlen, bool uni = true) { static const char* U[] = {"a", "Z", "ñ", "é", "日", "😀", "\\\"", "\\\\", "\\n", "\\u0000", " ", "'", "<", "%", "0"}; std::string s; int n = rng() % (maxlen + 1); for (int i = 0; i < n; i++) s += uni ? U[rng() % 15] : "x"; return s; }
static std::string valorRaro() {
  switch (rng() % 14) { case 0: return "null"; case 1: return "true"; case 2: return "false"; case 3: return std::to_string((int64_t)(rng() % 2000000) - 1000000); case 4: return "1e999"; case 5: return "-1e999"; case 6: return "0.5"; case 7: return "[]"; case 8: return "{}"; case 9: return "\"" + rs(30) + "\""; case 10: return "[1,2,3,4,5,6,7,8,9]"; case 11: return "9223372036854775807"; case 12: return "1.7976931348623157e308"; default: return "\"" + rs(200) + "\""; }
}
static std::string cuerpoAleatorio(const std::string& ruta) {
  static const char* campos_[] = {"hora", "etiqueta", "dias", "activo", "id", "duracionSeg", "emergenciaSeg", "autoActualizar", "accion", "fecha", "modo", "motivo", "desde", "hasta", "nac", "ahoraMs", "ssid", "clave", "nombre", "url", "seg", "version"};
  int t = rng() % 6;
  if (t == 0) { std::string g; int n = rng() % 300; for (int i = 0; i < n; i++) g.push_back((char)(rng() % 256)); return g; }
  if (t == 1) { std::string s = "["; int n = rng() % 70; for (int i = 0; i < n; i++) { s += i ? "," : ""; s += "{\"hora\":\"" + std::to_string(rng() % 30) + ":" + std::to_string(rng() % 70) + "\",\"dias\":[" + std::to_string(rng() % 9) + "],\"etiqueta\":\"" + rs(30) + "\",\"activo\":" + valorRaro() + "}"; } return s + "]"; }
  std::string s = "{"; int n = 1 + rng() % 6; for (int i = 0; i < n; i++) { s += i ? "," : ""; s += std::string("\"") + campos_[rng() % 22] + "\":" + valorRaro(); } (void)ruta; return s + "}";
}
static bool utf8ok(const std::string& s) { size_t i = 0; while (i < s.size()) { uint8_t c = s[i]; int n = c < 0x80 ? 1 : (c >> 5) == 6 ? 2 : (c >> 4) == 14 ? 3 : (c >> 3) == 30 ? 4 : 0; if (!n || i + n > s.size()) return false; for (int k = 1; k < n; k++) if (((uint8_t)s[i + k] & 0xC0) != 0x80) return false; i += n; } return true; }
static bool terminada(const char* b, size_t n) { return memchr(b, 0, n) != nullptr; }
int main() {
  printf("== T5: la API con entradas aleatorias y maliciosas ==\n");
  const char* rutas[] = {"/estado", "/horarios", "/ajustes", "/calendario", "/calendario/dia", "/calendario/rango", "/calendario/borrar", "/calendario/actualizar", "/manual", "/emergencia", "/parar", "/feriado", "/hora", "/wifi", "/wifi/buscar", "/wifi/redes", "/actualizacion/buscar", "/actualizacion/instalar", "/nada", "/", "/../etc", "/horarios/1", "/nombre", "/remoto", "/tocar", "/reiniciar"};
  HTTPMethod mets[] = {HTTP_GET, HTTP_POST, HTTP_PUT, HTTP_HEAD};
  long llamadas = 0; int codigos[1000] = {0}; int hechos_utf8 = 0, hora_rara = 0, raros_estado = 0;
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 8, 0, 0)); WiFi.conectada = true;
  for (long it = 0; it < 300000; it++) {
    const char* ruta = rutas[rng() % 26]; HTTPMethod m = mets[rng() % 4]; server.cuerpo = cuerpoAleatorio(ruta); server._m = m; server.codigo = 0; server.resp.clear(); server.args.clear();
    if (rng() % 5 == 0) server.args["anio"] = rs(8, false);
    if (rng() % 40 == 0) { reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 8, 0, 0)); WiFi.conectada = true; }
    int64_t t0 = g_epoch_ms; (void)t0;
    apiDespachar(m, ruta); llamadas++;
    codigos[server.codigo < 1000 ? server.codigo : 0]++;
    CHECK(server.codigo != 0, "ruta %s método %d: sin respuesta", ruta, (int)m);
    if (server.tipo == "application/json") { JsonDocument d; DeserializationError e = deserializeJson(d, server.resp); CHECK(!e, "respuesta con JSON roto en %s: %s", ruta, server.resp.substr(0, 80).c_str()); if (!utf8ok(server.resp)) hechos_utf8++; }
    // invariantes del estado
    CHECK(nHor >= 0 && nHor <= MAX_HORARIOS && nMan >= 0 && nMan <= MAX_MANUAL && nFer >= 0 && nFer <= MAX_FER, "contadores fuera de rango %d %d %d", nHor, nMan, nFer);
    CHECK(duracionSeg >= 1 && duracionSeg <= 60 && emergenciaSeg >= 180 && emergenciaSeg <= 2100, "ajustes fuera de rango: %u %u", duracionSeg, emergenciaSeg);
    for (int i = 0; i < nHor; i++) { CHECK(terminada(horarios[i].id, 13) && terminada(horarios[i].hora, 6) && terminada(horarios[i].etiqueta, 49), "cadena sin terminar en horario %d", i); CHECK(horaValida(horarios[i].hora) && horarios[i].dias, "horario guardado inválido: %s", horarios[i].hora); if (!utf8ok(horarios[i].etiqueta)) hechos_utf8++; }
    for (int i = 0; i < nMan; i++) { CHECK(terminada(manual[i].fecha, 11) && terminada(manual[i].motivo, 49), "cadena sin terminar en manual %d", i); CHECK(manual[i].modo == 1 || manual[i].modo == 2, "modo manual %d", manual[i].modo); if (!utf8ok(manual[i].motivo)) hechos_utf8++; }
    Campos c = campos(time(nullptr)); if (c.y < 2000 || c.y > 2100 || c.mo < 1 || c.mo > 12 || c.dow < 1 || c.dow > 7) { hora_rara++; reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 8, 0, 0)); WiFi.conectada = true; }
    if (g_epoch_ms < 1500000000000LL || g_epoch_ms > 4100000000000LL) { raros_estado++; }
    if (rng() % 7 == 0) { avanzar(rng() % 5000); }
  }
  printf("  %ld llamadas; códigos de respuesta:", llamadas); for (int i = 0; i < 1000; i++) if (codigos[i]) printf(" %d×%d", i, codigos[i]); printf("\n");
  printf("  textos con UTF-8 roto (corte a mitad de una letra): %d\n", hechos_utf8);
  printf("  veces que la fecha/hora del aparato quedó fuera de 2000-2100 por una llamada a /hora: %d\n", hora_rara);
  CHECK(hora_rara == 0, "POST /hora aceptó valores que dejan la fecha fuera de rango (%d veces)", hora_rara);
  CHECK(hechos_utf8 == 0, "se guardan/emiten textos con UTF-8 cortado a la mitad (%d casos)", hechos_utf8);
  // pruebas dirigidas a /hora
  struct { const char* b; } H[] = {{"{\"ahoraMs\":1.6e12}"}, {"{\"ahoraMs\":4.2e12}"}, {"{\"ahoraMs\":1e15}"}, {"{\"ahoraMs\":1e18}"}, {"{\"ahoraMs\":1e999}"}, {"{\"ahoraMs\":9.2e18}"}, {"{\"ahoraMs\":\"1700000000000\"}"}};
  for (auto& h : H) { reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 8, 0, 0)); server.cuerpo = h.b; apiDespachar(HTTP_POST, "/hora"); Campos c = campos(time(nullptr)); printf("  /hora %s -> código %d, año resultante %d\n", h.b, server.codigo, c.y); }
  // etiquetas con letras de varios bytes: la de 70 bytes se rechaza (no se corta a la mitad) y la de 48 bytes entra entera
  reiniciarTodo(); std::string et = "a"; for (int i = 0; i < 23; i++) et += "日"; server.cuerpo = "[{\"hora\":\"08:00\",\"dias\":[1],\"etiqueta\":\"" + et + "\",\"activo\":true}]"; apiDespachar(HTTP_PUT, "/horarios");
  CHECK(server.codigo == 422 && nHor == 0, "una etiqueta de 70 bytes tiene que rechazarse (código %d)", server.codigo);
  std::string et2; for (int i = 0; i < 16; i++) et2 += "日"; server.cuerpo = "[{\"hora\":\"08:00\",\"dias\":[1],\"etiqueta\":\"" + et2 + "\",\"activo\":true}]"; apiDespachar(HTTP_PUT, "/horarios");
  CHECK(server.codigo == 200 && nHor == 1 && !strcmp(horarios[0].etiqueta, et2.c_str()) && utf8ok(horarios[0].etiqueta), "una etiqueta de 16 letras de 3 bytes (48 bytes) tiene que entrar entera");
  { std::string mot = "ñ"; for (int i = 0; i < 25; i++) mot += "é"; server.cuerpo = "{\"fecha\":\"2025-06-16\",\"modo\":\"silencio\",\"motivo\":\"" + mot + "\"}"; apiDespachar(HTTP_POST, "/calendario/dia"); CHECK(nMan == 1 && utf8ok(manual[0].motivo) && strlen(manual[0].motivo) <= 40, "el motivo se corta en el límite de una letra (%zu bytes)", strlen(manual[0].motivo)); }
  printf("T5: %d ok, %d fallas\n", g_ok, g_fallas); return g_fallas ? 1 : 0;
}
