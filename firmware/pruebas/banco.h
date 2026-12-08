#pragma once
#include "base.cpp"
#include <chrono>
#include <set>
static int g_fallas = 0, g_ok = 0;
#define CHECK(c, ...) do { if (c) g_ok++; else { g_fallas++; if (g_fallas <= 40) { printf("  FALLA %s:%d  ", __FILE__, __LINE__); printf(__VA_ARGS__); printf("\n"); } } } while (0)
static void reiniciarTodo() {
  nHor = 0; nMan = 0; nFer = 0; memset(horarios, 0, sizeof horarios); duracionSeg = 8; emergenciaSeg = 180; autoActualizar = true; feriadoWeb = false; feriadoWebDia[0] = 0; suenaHoy = false; suenaHoyDia[0] = 0; nombreTimbre[0] = 0; calNac = true; remotoUrl = ""; remotoClave = ""; remotoOn = false; nEv = 0; nReg = 0; resultados.clear(); versionPedida = ""; reiniciarEn = 0;
  toque.tipo = T_NADA; toque.etiqueta[0] = 0; rele = false; upd.activo = false; horaFijada = false; lastMin = 0; emHold = false; emPasos = 0;
  memset(g_pin_in, 0, sizeof g_pin_in); memset(g_pin_out, 0, sizeof g_pin_out); memset(g_pin_mode, 0, sizeof g_pin_mode);
  for (int p : {26, 32, 33, 25}) g_pin_in[p] = HIGH;  // botones sueltos (resistencia a +V)
  g_pin_mode[PIN_RELE] = INPUT; g_ms = 100000; g_epoch_ms = 0; g_log.clear(); g_fs.clear(); g_fs_corte = -1; g_fs_escritos = 0;
  ferError = ""; ferActualizadoMs = 0; qrFijoOn = false; pinFijoOn = false; ferMant = false; ferT0 = 0; ferParpHasta = 0; maxMin = 0; g_fs_corte_rename = 0;
  seg.m.clear(); pinActual = ""; secreto = ""; pinFallos = 0; pinBloqueoHasta = 0; seguridadIniciar(); pinActual = "1234"; seg.putString("pin", pinActual); server.tokenHdr = tokenValido().c_str();
}
static bool releEncendido() { return g_pin_mode[PIN_RELE] == OUTPUT && g_pin_out[PIN_RELE] == LOW; }
static void ponerHora(int64_t utc_s) { g_epoch_ms = utc_s * 1000; fijarHora((time_t)utc_s, false); }
// avanza el reloj y corre el programa principal como lo haría loop()
static void avanzar(uint32_t ms, bool conBucle = true) {
  while (ms) { uint32_t p = ms > 2 ? 2 : ms; g_ms += p; g_epoch_ms += p; ms -= p; if (conBucle) { servicio(); programador(); } }
}
static int64_t utcDe(int y, int mo, int d, int h = 0, int mi = 0, int s = 0) { return diasDesdeCivil(y, mo, d) * 86400 + h * 3600 + mi * 60 + s - TZ_SEG; }   // hora local de Argentina -> UTC
static int contarLog(const char* sub) { int n = 0; for (auto& l : g_log) if (l.find(sub) != std::string::npos) n++; return n; }
static void agregarHorario(const char* id, const char* hora, int dias, const char* et, bool act = true) { Horario& h = horarios[nHor++]; memset(&h, 0, sizeof h); copiar(h.id, 13, id); copiar(h.hora, 6, hora); h.dias = dias; copiar(h.etiqueta, 49, et); h.activo = act; }
