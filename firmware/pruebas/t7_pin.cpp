#include "banco.h"
static std::string resp; static int cod;
static void llamar(HTTPMethod m, const char* ruta, const std::string& cuerpo = "{}", const char* token = nullptr) {
  server.cuerpo = cuerpo; server._m = m; server.tokenHdr = token ? token : tokenValido().c_str(); server.codigo = 0; apiDespachar(m, ruta); cod = server.codigo; resp = server.resp;
}
static std::string campo(const char* k) { JsonDocument d; deserializeJson(d, resp); String v = d[k] | ""; return v.c_str(); }
static int campoInt(const char* k) { JsonDocument d; deserializeJson(d, resp); return d[k] | -1; }
int main() {
  printf("== T7: PIN de 4 números, llaves (tokens) y bloqueo por intentos ==\n");
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); WiFi.conectada = true;
  // 1) sin llave no se puede nada, salvo /info y /login
  struct { HTTPMethod m; const char* r; } R[] = {{HTTP_GET, "/estado"}, {HTTP_GET, "/horarios"}, {HTTP_PUT, "/horarios"}, {HTTP_GET, "/ajustes"}, {HTTP_PUT, "/ajustes"}, {HTTP_GET, "/calendario"}, {HTTP_PUT, "/calendario"}, {HTTP_POST, "/calendario/dia"}, {HTTP_POST, "/calendario/rango"},
    {HTTP_POST, "/calendario/borrar"}, {HTTP_POST, "/calendario/actualizar"}, {HTTP_POST, "/manual"}, {HTTP_POST, "/emergencia"}, {HTTP_POST, "/parar"}, {HTTP_POST, "/feriado"}, {HTTP_POST, "/hora"}, {HTTP_POST, "/wifi"}, {HTTP_POST, "/wifi/buscar"},
    {HTTP_GET, "/wifi/redes"}, {HTTP_POST, "/actualizacion/buscar"}, {HTTP_POST, "/actualizacion/instalar"}, {HTTP_POST, "/pin"}, {HTTP_GET, "/nada"}};
  for (auto& x : R) {
    llamar(x.m, x.r, "{\"accion\":\"start\",\"pin\":\"1234\"}", ""); CHECK(cod == 401 && !rele && toque.tipo == T_NADA, "%s sin llave: código %d (tiene que ser 401)", x.r, cod);
    llamar(x.m, x.r, "{\"accion\":\"start\"}", "0123456789abcdef0123456789abcdef"); CHECK(cod == 401, "%s con llave falsa: código %d", x.r, cod);
    llamar(x.m, x.r, "{\"accion\":\"start\"}", (tokenValido() + "0").c_str()); CHECK(cod == 401, "%s con llave más larga: código %d", x.r, cod);
  }
  llamar(HTTP_GET, "/info", "", ""); CHECK(cod == 200 && campo("version") == VERSION && campoInt("bloqueadoSeg") == 0, "/info es público");
  llamar(HTTP_GET, "/estado"); CHECK(cod == 200, "con la llave buena entra");
  // 2) ingreso
  CHECK(tokenValido().length() == 32, "la llave tiene 32 letras/números");
  llamar(HTTP_POST, "/login", "{\"pin\":\"1234\"}", ""); CHECK(cod == 200 && campo("token") == tokenValido().c_str(), "PIN correcto da la llave");
  for (const char* malo : {"{\"pin\":\"12a4\"}", "{\"pin\":\"123\"}", "{\"pin\":\"12345\"}", "{\"pin\":1234}", "{}", "{\"pin\":\"\"}", "{\"pin\":\"١٢٣٤\"}", "not json", "{\"pin\":[1,2,3,4]}"}) { llamar(HTTP_POST, "/login", malo, ""); CHECK(cod == 422 || cod == 401, "PIN con formato raro %s: código %d", malo, cod); CHECK(cod != 200, "no debe entrar con %s", malo); }
  // 3) 5 intentos fallidos bloquean; el bloqueo crece
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0));
  int restantes[6]; for (int i = 0; i < 5; i++) { llamar(HTTP_POST, "/login", "{\"pin\":\"0000\"}", ""); CHECK(cod == 401, "intento %d: código %d", i + 1, cod); restantes[i] = campoInt("restantes"); }
  CHECK(restantes[0] == 4 && restantes[1] == 3 && restantes[2] == 2 && restantes[3] == 1 && restantes[4] == 0, "intentos que quedan: %d %d %d %d %d", restantes[0], restantes[1], restantes[2], restantes[3], restantes[4]);
  llamar(HTTP_POST, "/login", "{\"pin\":\"1234\"}", ""); CHECK(cod == 429 && campoInt("esperaSeg") >= 1 && campoInt("esperaSeg") <= 30, "bloqueado: aun con el PIN bueno da 429 (código %d, espera %d s)", cod, campoInt("esperaSeg"));
  llamar(HTTP_GET, "/info", "", ""); CHECK(campoInt("bloqueadoSeg") >= 1, "/info avisa del bloqueo");
  g_ms += 29000; llamar(HTTP_POST, "/login", "{\"pin\":\"1234\"}", ""); CHECK(cod == 429, "a los 29 s sigue bloqueado");
  g_ms += 2000; llamar(HTTP_POST, "/login", "{\"pin\":\"1234\"}", ""); CHECK(cod == 200, "a los 31 s entra (código %d)", cod);
  llamar(HTTP_POST, "/login", "{\"pin\":\"0000\"}", ""); CHECK(cod == 401 && campoInt("restantes") == 4, "después de entrar bien, el contador de fallos vuelve a cero");
  // el bloqueo se duplica: 30, 60, 120, ... hasta 15 min
  reiniciarTodo(); int espera[14] = {0}; uint64_t t0 = g_ms;
  for (int ronda = 0; ronda < 12; ronda++) { llamar(HTTP_POST, "/login", "{\"pin\":\"0000\"}", ""); if (ronda >= 4) { llamar(HTTP_POST, "/login", "{\"pin\":\"1234\"}", ""); espera[ronda] = cod == 429 ? campoInt("esperaSeg") : 0; g_ms += (uint64_t)(espera[ronda] + 1) * 1000; } }
  printf("  bloqueos sucesivos (s): "); for (int i = 4; i < 12; i++) printf("%d ", espera[i]); printf("\n");
  CHECK(espera[4] == 30 && espera[5] == 60 && espera[6] == 120 && espera[11] == 900, "el bloqueo tiene que duplicarse hasta 900 s");
  // cuánto se tarda en probar los 10.000 PIN posibles
  { reiniciarTodo(); uint64_t seg_ = 0; int probados = 0; for (int pin = 0; pin < 10000 && probados < 400; pin++) { if (pin == 1234) continue; char b[40]; snprintf(b, sizeof b, "{\"pin\":\"%04d\"}", pin); llamar(HTTP_POST, "/login", b, ""); if (cod == 429) { uint64_t w = (uint64_t)campoInt("esperaSeg") + 1; g_ms += w * 1000; seg_ += w; pin--; continue; } probados++; seg_ += 1; g_ms += 1000; }
    printf("  atacando de corrido: %d PIN probados en %.1f horas; probar los 10.000 llevaría unos %.0f días\n", probados, seg_ / 3600.0, (seg_ / 400.0 * 10000) / 86400.0); CHECK(seg_ / 400.0 * 10000 / 86400.0 > 60, "probar todos los PIN tendría que llevar meses"); }
  // 4) cambiar el PIN
  reiniciarTodo(); std::string viejo = tokenValido().c_str();
  llamar(HTTP_POST, "/pin", "{\"actual\":\"9999\",\"nuevo\":\"5678\"}"); CHECK(cod == 401 && campo("error") == "El PIN actual no es correcto" && pinActual == "1234", "PIN actual incorrecto: código %d, error '%s'", cod, campo("error").c_str());
  for (const char* malo : {"{\"actual\":\"1234\",\"nuevo\":\"56\"}", "{\"actual\":\"1234\",\"nuevo\":\"abcd\"}", "{\"actual\":\"1234\"}", "{\"nuevo\":\"5678\"}", "{\"actual\":\"1234\",\"nuevo\":\"56789\"}"}) { llamar(HTTP_POST, "/pin", malo); CHECK(cod == 422 && pinActual == "1234", "PIN nuevo mal formado %s: código %d", malo, cod); }
  llamar(HTTP_POST, "/pin", "{\"actual\":\"1234\",\"nuevo\":\"5678\"}"); CHECK(cod == 200 && pinActual == "5678", "cambia el PIN"); std::string nuevo = campo("token"); CHECK(nuevo == tokenValido().c_str() && nuevo != viejo, "devuelve una llave nueva y distinta");
  llamar(HTTP_GET, "/estado", "", viejo.c_str()); CHECK(cod == 401, "la llave vieja deja de servir (código %d)", cod);
  llamar(HTTP_GET, "/estado", "", nuevo.c_str()); CHECK(cod == 200, "la llave nueva sirve");
  llamar(HTTP_POST, "/login", "{\"pin\":\"1234\"}", ""); CHECK(cod == 401, "el PIN viejo ya no entra"); llamar(HTTP_POST, "/login", "{\"pin\":\"5678\"}", ""); CHECK(cod == 200, "el PIN nuevo entra");
  // 5) el PIN y la clave sobreviven a un reinicio (la llave que tiene la página sigue valiendo)
  { std::string antes = tokenValido().c_str(); String p0 = pinActual; pinActual = ""; secreto = ""; seguridadIniciar(); CHECK(pinActual == p0 && tokenValido().c_str() == antes, "después de reiniciar, el PIN y la llave son los mismos"); }
  // 6) el PIN inicial al azar tiene 4 números y no es siempre el mismo
  { std::set<std::string> vistos; for (int i = 0; i < 40; i++) { seg.m.clear(); pinActual = ""; secreto = ""; seguridadIniciar(); CHECK(pinValido(pinActual) && secreto.length() == 32, "PIN inicial inválido: '%s'", pinActual.c_str()); vistos.insert(pinActual.c_str()); } printf("  PIN inicial al azar: %zu valores distintos en 40 arranques\n", vistos.size()); CHECK(vistos.size() > 20, "el PIN inicial no varía"); }
  // 7) comparación sin atajos
  CHECK(igualConstante("abc", "abc") && !igualConstante("abc", "abd") && !igualConstante("abc", "ab") && !igualConstante("", "a") && igualConstante("", ""), "igualConstante");
  printf("T7: %d ok, %d fallas\n", g_ok, g_fallas); return g_fallas ? 1 : 0;
}
