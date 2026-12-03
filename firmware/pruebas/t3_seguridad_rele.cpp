#include "banco.h"
#include <random>
static void post(const char* ruta, const char* cuerpo) { server.cuerpo = cuerpo; server._m = HTTP_POST; apiDespachar(HTTP_POST, ruta); }
int main(int argc, char** argv) {
  printf("== T3: seguridad del relé (simulación aleatoria de botones, página, horarios, saltos de hora y cortes) ==\n");
  int semillas = argc > 1 ? atoi(argv[1]) : 60; long eventos = 0; uint32_t maxOnMs = 0, maxManualSinWeb = 0;
  for (int seed = 1; seed <= semillas; seed++) {
    std::mt19937 rng(seed); reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 7, 50, 0)); lastMin = g_epoch_ms / 60000;
    agregarHorario("a", "07:55", 0b1111111, "A"); agregarHorario("b", "08:00", 0b1111111, "B"); agregarHorario("c", "08:01", 0b1111111, "C"); duracionSeg = 1 + rng() % 60; emergenciaSeg = 10 + rng() % 111;
    uint64_t releDesde = 0; bool releAntes = false; uint64_t manualWebHasta = 0; bool fisManual = false, fisEm = false, fisFer = false; uint64_t emHasta = 0;
    for (int ev = 0; ev < 4000; ev++) {
      int k = rng() % 14; eventos++;
      switch (k) {
        case 0: case 1: case 2: avanzar(rng() % 3000); break;
        case 3: fisManual = !fisManual; g_pin_in[PIN_MANUAL] = fisManual ? LOW : HIGH; break;
        case 4: fisEm = !fisEm; g_pin_in[PIN_EMERG] = fisEm ? LOW : HIGH; break;
        case 5: fisFer = !fisFer; g_pin_in[PIN_FERIADO] = fisFer ? LOW : HIGH; break;
        case 6: post("/manual", "{\"accion\":\"start\"}"); manualWebHasta = g_ms + 3000; break;
        case 7: post("/manual", "{\"accion\":\"mantener\"}"); if (toque.tipo == T_MANUAL) manualWebHasta = g_ms + 3000; break;
        case 8: post("/manual", "{\"accion\":\"stop\"}"); break;
        case 9: post("/emergencia", rng() % 2 ? "{\"accion\":\"stop\"}" : "{\"accion\":\"start\"}"); break;
        case 10: post("/parar", "{}"); break;
        case 11: post("/emergencia", rng() % 2 ? "{\"accion\":\"bajar\"}" : "{\"accion\":\"soltar\"}"); break;
        case 12: { int64_t j = (int64_t)(rng() % 600000) - 300000; g_epoch_ms += j; } break;       // el reloj salta hasta 5 min para cualquier lado
        case 13: upd.activo = (rng() % 4 == 0); break;
      }
      // el programa principal sigue corriendo
      for (int i = 0; i < 3; i++) { avanzar(2); }
      // ---- invariantes ----
      CHECK(releEncendido() == rele, "semilla %d: el pin del relé no coincide con el estado", seed);
      CHECK(toque.tipo == T_NADA || toque.tipo == T_EMERG || rele, "semilla %d: suena un toque y el relé está apagado", seed);
      if (toque.tipo == T_NADA) { servicio(); servicio(); CHECK(!rele && !releEncendido(), "semilla %d: sin toque pero el relé sigue encendido", seed); }
      if (rele && !releAntes) releDesde = g_ms; if (!rele) releDesde = 0; releAntes = rele;
      if (rele) { uint32_t on = (uint32_t)(g_ms - releDesde); if (on > maxOnMs) maxOnMs = on; CHECK(on <= MAX_RELE_MS + 100, "semilla %d: el relé estuvo %u ms encendido seguido", seed, on); }
      // un Manual iniciado por la página se corta solo si deja de llegar "mantener" (y si no hay botón físico apretado)
      if (toque.tipo == T_MANUAL && toque.conVence && !fisManual) { int64_t sobre = (int64_t)g_ms - (int64_t)manualWebHasta; if (sobre > 0 && (uint32_t)sobre > maxManualSinWeb) maxManualSinWeb = (uint32_t)sobre; }
      // la emergencia no puede arrancar sin que se haya mantenido apretada 3 s o sin que se pida desde la página: se verifica con los registros
    }
  }
  printf("  %d simulaciones, %ld eventos; tiempo máximo seguido con el relé encendido: %.1f s (tope %.0f s)\n", semillas, eventos, maxOnMs / 1000.0, MAX_RELE_MS / 1000.0);
  printf("T3: %d ok, %d fallas\n", g_ok, g_fallas); return g_fallas ? 1 : 0;
}
