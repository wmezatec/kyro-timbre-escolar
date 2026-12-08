#include "banco.h"
#include <random>
static void post(HTTPMethod m, const char* ruta, const std::string& cuerpo) { server.cuerpo = cuerpo; server._m = m; apiDespachar(m, ruta); }
static std::string horariosJson(int n) { std::string s = "["; for (int i = 0; i < n; i++) { char b[200]; snprintf(b, sizeof b, "%s{\"id\":\"h%d\",\"hora\":\"%02d:%02d\",\"dias\":[1,2,3,4,5],\"etiqueta\":\"Clase %d\",\"activo\":true}", i ? "," : "", i, 6 + i / 4, (i % 4) * 15, i); s += b; } return s + "]"; }
static void arrancar() { nHor = 0; nMan = 0; nFer = 0; memset(horarios, 0, sizeof horarios); cargarTodo(); }
int main() {
  printf("== T4: guardado en memoria, cortes de luz y archivos dañados ==\n");
  // --- 1) ida y vuelta con los máximos ---
  reiniciarTodo(); post(HTTP_PUT, "/horarios", horariosJson(60)); CHECK(server.codigo == 200 && nHor == 60, "guardar 60 horarios: código %d, nHor %d", server.codigo, nHor);
  for (int i = 0; i < 400; i++) { char f[11]; fechaDeDias(diasDesdeCivil(2025, 1, 1) + i, f); ponerManual(f, 1 + i % 2, "Motivo largo de prueba para llenar"); } guardarManual();
  for (int i = 0; i < 80; i++) { Feriado& x = fer[nFer++]; fechaDeDias(diasDesdeCivil(2025, 1, 1) + i * 4, x.fecha); copiar(x.nombre, 56, "Un feriado con nombre largo de prueba"); copiar(x.tipo, 16, "inamovible"); } guardarFeriados();
  printf("  archivos: horarios %zu B, manual %zu B, feriados %zu B\n", g_fs["/horarios.json"].size(), g_fs["/manual.json"].size(), g_fs["/feriados.json"].size());
  arrancar(); CHECK(nHor == 60 && nMan == 400 && nFer == 80, "ida y vuelta: %d/%d/%d", nHor, nMan, nFer);
  // --- 2) corte de luz mientras se guarda: no se tiene que perder nada (queda el archivo anterior completo) ---
  { reiniciarTodo(); post(HTTP_PUT, "/horarios", horariosJson(10)); auto bueno = g_fs["/horarios.json"]; size_t total = bueno.size(); int perdidos = 0, viejos = 0, nuevos = 0, otros = 0, casos2 = 0;
    for (long corte = 0; corte <= (long)total + 2; corte += 3) for (int enRename = 0; enRename < 2; enRename++) {
      reiniciarTodo(); g_fs["/horarios.json"] = bueno; g_fs_corte = enRename ? -1 : corte; g_fs_corte_rename = enRename; g_fs_escritos = 0;
      try { post(HTTP_PUT, "/horarios", horariosJson(10).replace(5, 1, "9")); } catch (CorteDeLuz&) {}                      // la luz se corta: se pierde todo lo que estaba en la memoria RAM
      g_fs_corte = -1; g_fs_corte_rename = 0; arrancar(); casos2++;
      if (nHor == 0) perdidos++; else if (nHor == 10) { if (!strcmp(horarios[0].id, "h0") && !strcmp(horarios[0].hora, "06:00")) viejos++; else nuevos++; } else otros++;
    }
    printf("  corte de luz en %d puntos distintos del guardado (incluido justo antes de cambiar el nombre del archivo): %d veces se perdieron TODOS los horarios, %d quedó el archivo anterior, %d el nuevo, %d raros\n", casos2, perdidos, viejos, nuevos, otros);
    CHECK(perdidos == 0 && otros == 0, "un corte de luz mientras se guardan los horarios los borra o los rompe (%d perdidos, %d raros de %d casos)", perdidos, otros, casos2);
    // y lo mismo con el calendario (400 días, 26 KB) y el archivo de ajustes
    reiniciarTodo(); for (int i = 0; i < 400; i++) { char f[11]; fechaDeDias(diasDesdeCivil(2025, 1, 1) + i, f); ponerManual(f, 1, "x"); } guardarManual(); int ok400 = 0, tot400 = 0; auto m0 = g_fs["/manual.json"];
    for (long corte = 0; corte < (long)m0.size(); corte += 997) { g_fs["/manual.json"] = m0; g_fs_corte = corte; g_fs_escritos = 0; try { guardarManual(); } catch (CorteDeLuz&) {} g_fs_corte = -1; nMan = 0; arrancar(); tot400++; if (nMan == 400) ok400++; }
    CHECK(ok400 == tot400, "calendario: %d de %d cortes dejaron los 400 días intactos", ok400, tot400); }
  // --- 3) archivos dañados o raros: no se tiene que colgar ni desbordar ---
  std::mt19937 rng(7); int casos = 0;
  const char* raros[] = {"", "{", "[", "[]", "{}", "null", "[{\"hora\":\"99:99\"}]", "[{\"hora\":123,\"dias\":\"x\",\"etiqueta\":[1,2]}]", "[1,2,3]", "{\"duracionSeg\":-5,\"emergenciaSeg\":99999999999}", "[{\"id\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",\"hora\":\"08:00\",\"dias\":[1,1,1,9,-1],\"etiqueta\":\"éééééééééééééééééééééééééééééééééééééééééééééééééééééééé\",\"activo\":true}]"};
  for (const char* r : raros) for (const char* ruta : {"/horarios.json", "/manual.json", "/feriados.json", "/cfg.json"}) { reiniciarTodo(); g_fs[ruta] = r; arrancar(); casos++;
    CHECK(nHor <= MAX_HORARIOS && nMan <= MAX_MANUAL && nFer <= MAX_FER, "límites"); CHECK(duracionSeg >= 0, "dur"); }
  for (int i = 0; i < 3000; i++) { reiniciarTodo(); std::string g; int n = rng() % 600; for (int k = 0; k < n; k++) g.push_back((char)(rng() % 256)); for (const char* ruta : {"/horarios.json", "/manual.json", "/feriados.json", "/cfg.json"}) g_fs[ruta] = g; arrancar(); casos++; }
  { reiniciarTodo(); std::string prof(5000, '['); g_fs["/horarios.json"] = prof; arrancar(); casos++; std::string anidado; for (int i = 0; i < 40; i++) anidado += "{\"a\":"; g_fs["/manual.json"] = anidado; arrancar(); }
  printf("  %d archivos dañados cargados sin colgarse\n", casos);
  // lo que carga el arranque desde un archivo con valores raros, ¿queda dentro de lo permitido?
  reiniciarTodo(); g_fs["/cfg.json"] = "{\"duracionSeg\":4000000,\"emergenciaSeg\":0}"; arrancar();
  printf("  cfg.json con duracionSeg=4000000 y emergenciaSeg=0 se carga como duracionSeg=%u, emergenciaSeg=%u (límites de la API: 1-60 y 180-2100)\n", duracionSeg, emergenciaSeg);
  CHECK(duracionSeg >= 1 && duracionSeg <= 60 && emergenciaSeg >= 180 && emergenciaSeg <= 2100, "ajustes fuera de rango al cargar: duracionSeg=%u emergenciaSeg=%u", duracionSeg, emergenciaSeg);
  reiniciarTodo(); g_fs["/horarios.json"] = "[{\"id\":\"x\",\"hora\":\"99:99\",\"dias\":[1,2,3,4,5,6,7],\"etiqueta\":\"Roto\",\"activo\":true}]"; arrancar();
  CHECK(nHor == 0 || horaValida(horarios[0].hora), "un horario con hora \"99:99\" en el archivo se carga sin validar (nHor=%d hora=%s)", nHor, nHor ? horarios[0].hora : "-");
  // --- 4) memoria: ¿alcanza lo reservado para guardar el calendario completo? (el doc de ArduinoJson crece en el heap) ---
  printf("  estimación de heap para guardar 400 días a mano: ~%zu B de JSON\n", g_fs["/manual.json"].size());
  printf("T4: %d ok, %d fallas\n", g_ok, g_fallas); return g_fallas ? 1 : 0;
}
