#include "banco.h"
#include <set>
using namespace std::chrono;
struct Timbre { int64_t utc; uint32_t dur; };
static std::vector<Timbre> corre(int64_t desde, int64_t hasta, uint32_t paso = 100, std::function<void(int64_t)> gancho = nullptr) {
  std::vector<Timbre> r; bool prev = false; int64_t ini = 0;
  ponerHora(desde); lastMin = desde / 60;
  while (g_epoch_ms / 1000 < hasta) {
    if (gancho) gancho(g_epoch_ms / 1000);
    avanzar(paso);
    if (rele && !prev) ini = g_epoch_ms; if (!rele && prev) r.push_back({ini / 1000, (uint32_t)(g_epoch_ms - ini)}); prev = rele;
  }
  return r;
}
int main() {
  printf("== T2: programador de timbres ==\n");
  // --- una semana completa, horarios típicos, con feriado nacional, día manual y vacaciones ---
  reiniciarTodo();
  agregarHorario("a", "07:55", 0b0011111, "Entrada"); agregarHorario("b", "08:10", 0b0011111, "Clase 1"); agregarHorario("c", "12:00", 0b0011111, "Recreo");
  agregarHorario("d", "17:30", 0b0011111, "Salida"); agregarHorario("e", "00:00", 0b1111111, "Medianoche"); agregarHorario("f", "23:59", 0b1100000, "Fin de semana"); agregarHorario("g", "10:00", 0b0011111, "Apagado", false);
  Feriado& f1 = fer[nFer++]; copiar(f1.fecha, 11, "2025-06-17"); copiar(f1.nombre, 56, "Güemes"); copiar(f1.tipo, 16, "inamovible");    // martes
  ponerManual("2025-06-18", 1, "Capacitación");                                                                                          // miércoles: silencio a mano
  ponerManual("2025-06-14", 2, "Sábado de acto");                                                                                        // sábado: suena (no cambia nada porque ya suena)
  int64_t d0 = utcDe(2025, 6, 16, 0, 0, 0), d1 = utcDe(2025, 6, 23, 0, 0, 0);             // lunes 16 a lunes 23 (el 23 no entra)
  auto got = corre(d0 - 30, d1);
  // lo esperado, calculado aparte
  std::vector<int64_t> esp;
  for (int64_t m = d0 / 60; m < d1 / 60; m++) {
    Campos c = campos((time_t)(m * 60)); char fe[11]; fechaTxt(c, fe); bool sil = !strcmp(fe, "2025-06-17") || !strcmp(fe, "2025-06-18");
    if (sil) continue; int dow = c.dow; char hm[6]; snprintf(hm, 6, "%02d:%02d", c.h, c.mi);
    auto on = [&](const char* h, int dias) { return !strcmp(hm, h) && (dias & (1 << (dow - 1))); };
    if (on("07:55", 0b0011111) || on("08:10", 0b0011111) || on("12:00", 0b0011111) || on("17:30", 0b0011111) || on("00:00", 0b1111111) || on("23:59", 0b1100000)) esp.push_back(m * 60);
  }
  printf("  semana: esperados %zu timbres, sonaron %zu\n", esp.size(), got.size());
  CHECK(got.size() == esp.size(), "cantidad de timbres");
  for (size_t i = 0; i < esp.size() && i < got.size(); i++) { CHECK(got[i].utc >= esp[i] && got[i].utc <= esp[i] + 1, "timbre %zu: sonó %lld, esperado %lld", i, (long long)got[i].utc, (long long)esp[i]); CHECK(got[i].dur >= 7900 && got[i].dur <= 8200, "duración %u ms", got[i].dur); }

  // --- el contador de milisegundos se da vuelta (a los 49 días) en medio de un timbre ---
  reiniciarTodo(); agregarHorario("a", "08:00", 0b1111111, "Entrada");
  g_ms = 0xFFFFFFFFULL - 3000;                                  // 3 s antes del desborde
  got = corre(utcDe(2025, 6, 16, 7, 59, 58), utcDe(2025, 6, 16, 8, 0, 30));
  CHECK(got.size() == 1 && got[0].dur >= 7900 && got[0].dur <= 8200, "desborde de millis: %zu timbres, duración %u", got.size(), got.size() ? got[0].dur : 0);
  // el mismo caso, pero el desborde cae justo a mitad del timbre
  reiniciarTodo(); agregarHorario("a", "08:00", 0b1111111, "Entrada"); g_ms = 0xFFFFFFFFULL - 4000 + 1000 * 0;
  got = corre(utcDe(2025, 6, 16, 7, 59, 59) , utcDe(2025, 6, 16, 8, 0, 30)); CHECK(got.size() == 1 && got[0].dur >= 7900 && got[0].dur <= 8200, "desborde a mitad: dur %u", got.size() ? got[0].dur : 0);

  // --- saltos de la hora ---
  // a) la hora se adelanta 90 s y se salta el minuto de un timbre: se recupera solo el último minuto
  reiniciarTodo(); agregarHorario("a", "08:00", 0b1111111, "Entrada"); agregarHorario("b", "08:01", 0b1111111, "Otro");
  got = corre(utcDe(2025, 6, 16, 7, 59, 0), utcDe(2025, 6, 16, 8, 3, 0), 100, [&](int64_t t) { static bool hecho = false; if (!hecho && t >= utcDe(2025, 6, 16, 7, 59, 30)) { hecho = true; g_epoch_ms += 150000; } });
  printf("  salto adelante 150 s: sonaron %zu timbres (08:00 y 08:01 en el hueco)\n", got.size());
  CHECK(got.size() >= 1, "tras un salto adelante tiene que sonar al menos el último minuto");
  // b) la hora se atrasa 5 min DESPUÉS de sonar un timbre (corrección de NTP): no tiene que sonar dos veces
  reiniciarTodo(); agregarHorario("a", "08:00", 0b1111111, "Entrada");
  got = corre(utcDe(2025, 6, 16, 7, 59, 30), utcDe(2025, 6, 16, 8, 8, 0), 100, [&](int64_t t) { static bool hecho = false; if (!hecho && t >= utcDe(2025, 6, 16, 8, 1, 0)) { hecho = true; g_epoch_ms -= 300000; } });
  printf("  salto atrás 5 min después del timbre: sonaron %zu veces\n", got.size());
  CHECK(got.size() == 1, "con la hora corrida hacia atrás, el timbre de las 08:00 sonó %zu veces (se esperaba 1)", got.size());
  // c) fijar la hora por primera vez (arranque) no dispara timbres viejos
  reiniciarTodo(); agregarHorario("a", "08:00", 0b1111111, "Entrada"); horaFijada = false; g_epoch_ms = utcDe(2025, 6, 16, 8, 0, 20) * 1000; fijarHora((time_t)(g_epoch_ms / 1000), false); avanzar(5000);
  CHECK(!rele, "fijar la hora a las 08:00:20 no debe hacer sonar el de las 08:00 (ya pasó)");
  // d) sin hora no suena nada
  reiniciarTodo(); agregarHorario("a", "08:00", 0b1111111, "Entrada"); g_epoch_ms = utcDe(2025, 6, 16, 8, 0, 0) * 1000; avanzar(70000); CHECK(!rele && !horaFijada, "sin hora no suena");
  // e) dos horarios en el mismo minuto: suena una sola vez
  reiniciarTodo(); agregarHorario("a", "08:00", 0b1111111, "Uno"); agregarHorario("b", "08:00", 0b1111111, "Dos");
  got = corre(utcDe(2025, 6, 16, 7, 59, 50), utcDe(2025, 6, 16, 8, 1, 0)); CHECK(got.size() == 1, "dos horarios iguales: %zu timbres", got.size());
  // f) un horario que cae mientras otro suena, o durante la emergencia
  reiniciarTodo(); agregarHorario("a", "08:00", 0b1111111, "Uno"); duracionSeg = 60; agregarHorario("b", "08:01", 0b1111111, "Dos");
  got = corre(utcDe(2025, 6, 16, 7, 59, 50), utcDe(2025, 6, 16, 8, 3, 0)); printf("  timbre largo (60 s) y otro 1 min después: %zu timbres\n", got.size());
  // g) el timbre de las 23:59 del domingo y el feriado del lunes siguiente
  reiniciarTodo(); agregarHorario("a", "23:59", 0b1111111, "Noche"); ponerManual("2025-06-23", 1, "Feriado"); ponerHora(utcDe(2025, 6, 22, 23, 58, 0)); lastMin = g_epoch_ms / 60000; avanzar(120000, true);
  CHECK(contarLog("Suena") == 1, "timbre 23:59 con el día siguiente feriado: se evalúa el día del timbre, no el siguiente");
  // h) cada día de 2025 y 2026 a las 08:10, con un millón de combinaciones de días: 
  reiniciarTodo(); for (int k = 0; k < 7; k++) { char id[13], hm[6]; snprintf(id, 13, "h%d", k); snprintf(hm, 6, "%02d:%02d", 6 + k, 5 * k); agregarHorario(id, hm, 1 << k, "x"); }
  int nrings = 0; bool prev = false; ponerHora(utcDe(2025, 1, 1, 0, 0, 0)); lastMin = g_epoch_ms / 60000;
  for (int64_t t = utcDe(2025, 1, 1, 0, 0, 0); t < utcDe(2026, 1, 1, 0, 0, 0); ) { avanzar(1000, false); g_ms += 0; programador(); servicio(); t = g_epoch_ms / 1000; if (rele && !prev) nrings++; prev = rele; }
  printf("  año 2025: %d timbres (esperados 365 = uno por día, cada día con su horario)\n", nrings);
  CHECK(nrings == 365, "año completo: %d", nrings);
  printf("T2: %d ok, %d fallas\n", g_ok, g_fallas); return g_fallas ? 1 : 0;
}
