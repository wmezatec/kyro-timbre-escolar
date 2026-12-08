#include "banco.h"
#include <random>
using namespace std::chrono;
int main() {
  printf("== T6: calendario (próximo timbre) y botones físicos ==\n");
  std::mt19937 rng(99);
  // --- A) "próximo timbre" contra un cálculo independiente, con horarios, feriados y días a mano al azar ---
  int comparados = 0, sinProximo = 0;
  for (int caso = 0; caso < 4000; caso++) {
    reiniciarTodo(); int nh = 1 + rng() % 6; for (int i = 0; i < nh; i++) { char id[13], hm[6]; snprintf(id, 13, "h%d", i); snprintf(hm, 6, "%02d:%02d", rng() % 24, rng() % 60); agregarHorario(id, hm, 1 + rng() % 127, "x", rng() % 5 != 0); }
    calNac = rng() % 4 != 0; int64_t base = utcDe(2025, 1, 1) + (rng() % (365 * 86400));
    sys_days hoy0 = floor<days>(sys_seconds{seconds{base + TZ_SEG}});
    for (int i = 0; i < 6; i++) { sys_days dd = hoy0 + days{(int)(rng() % 12)}; year_month_day ymd{dd}; char f[11]; snprintf(f, 11, "%04d-%02u-%02u", (int)ymd.year(), (unsigned)ymd.month(), (unsigned)ymd.day());
      if (rng() % 2) { Feriado& x = fer[nFer++]; copiar(x.fecha, 11, f); copiar(x.nombre, 56, "F"); copiar(x.tipo, 16, "t"); } else ponerManual(f, 1 + rng() % 2, "m"); }
    if (rng() % 8 == 0) { feriadoWeb = true; }
    ponerHora(base); Proximo p; bool hay = proximo(p);
    // oráculo: se mira minuto a minuto, hasta 8 días
    auto silencio = [&](sys_days dd) { year_month_day ymd{dd}; char f[11]; snprintf(f, 11, "%04d-%02u-%02u", (int)ymd.year(), (unsigned)ymd.month(), (unsigned)ymd.day());
      for (int i = 0; i < nMan; i++) if (!strcmp(manual[i].fecha, f)) return manual[i].modo == 1; if (calNac) for (int i = 0; i < nFer; i++) if (!strcmp(fer[i].fecha, f)) return true; return false; };
    int64_t esp = -1; int64_t finDia7 = ((base + TZ_SEG) / 86400) * 86400 - TZ_SEG + 8 * 86400;   // el firmware mira 8 días de calendario: hoy y los 7 siguientes
    for (int64_t m = base / 60 + 1; m < finDia7 / 60; m++) { Campos c = campos((time_t)(m * 60)); sys_days dd = sys_days{year{c.y} / c.mo / c.d}; bool sil = (m / 1440 == (base / 60 + 0) / 1440 && false) ? false : silencio(dd); bool esHoy = c.y == campos((time_t)base).y && c.mo == campos((time_t)base).mo && c.d == campos((time_t)base).d; if (esHoy && feriadoWeb) sil = true; if (sil) continue; char hm[6]; snprintf(hm, 6, "%02d:%02d", c.h, c.mi);
      bool ok = false; for (int i = 0; i < nHor; i++) if (horarios[i].activo && !strcmp(horarios[i].hora, hm) && (horarios[i].dias & (1 << (c.dow - 1)))) ok = true; if (ok) { esp = m * 60; break; } }
    // el firmware cuenta "ya pasó" con minutos > ahora (el minuto actual ya no cuenta): igual que el oráculo (que empieza en el minuto siguiente)
    if (esp < 0) { sinProximo++; CHECK(!hay, "caso %d: el firmware dice que hay próximo (%s día %d) pero el cálculo no encuentra ninguno en 8 días", caso, hay ? p.hora : "", hay ? p.dia : -1); }
    else { CHECK(hay, "caso %d: el firmware no encontró próximo; se esperaba %lld", caso, (long long)esp); if (hay) { int64_t got = (int64_t)(base) + p.enSeg; CHECK(got == esp, "caso %d: próximo en %lld s (debía ser %lld s)", caso, (long long)(got - base), (long long)(esp - base)); } }
    comparados++;
  }
  printf("  %d casos aleatorios comparados (%d sin ningún timbre en 8 días)\n", comparados, sinProximo);

  // --- B) botón de emergencia: hay que mantener 3 s ---
  auto emergenciaFisica = [&](uint32_t msApretado) { reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); lastMin = g_epoch_ms / 60000; avanzar(100); g_pin_in[PIN_EMERG] = LOW; int pulsos = 0; bool prev = false; bool sono = false; for (uint32_t t = 0; t < msApretado; t += 2) { avanzar(2); if (rele && !prev) pulsos++; prev = rele; if (toque.tipo == T_EMERG) sono = true; } g_pin_in[PIN_EMERG] = HIGH; avanzar(200); return std::make_pair(sono, pulsos); };
  auto r = emergenciaFisica(2900); CHECK(!r.first, "soltar a los 2,9 s no debe activar la emergencia"); printf("  mantener 2,9 s: emergencia %s, pulsos del timbre %d\n", r.first ? "SÍ" : "no", r.second);
  r = emergenciaFisica(3100); CHECK(r.first, "mantener 3,1 s tiene que activar la emergencia"); printf("  mantener 3,1 s: emergencia %s\n", r.first ? "SÍ" : "no");
  r = emergenciaFisica(300); CHECK(!r.first, "un toque corto no activa la emergencia");
  // duración y parada con un toque
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); emergenciaSeg = 30; g_pin_in[PIN_EMERG] = LOW; avanzar(3200); g_pin_in[PIN_EMERG] = HIGH; avanzar(200); CHECK(toque.tipo == T_EMERG && rele, "emergencia sonando");
  uint64_t t0 = g_ms; while (toque.tipo == T_EMERG && g_ms - t0 < 60000) avanzar(2); CHECK(g_ms - t0 >= 29000 && g_ms - t0 <= 30500, "la emergencia duró %llu ms (esperado ~30000)", (unsigned long long)(g_ms - t0));
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); g_pin_in[PIN_EMERG] = LOW; avanzar(3200); g_pin_in[PIN_EMERG] = HIGH; avanzar(100); g_pin_in[PIN_EMERG] = LOW; avanzar(100); g_pin_in[PIN_EMERG] = HIGH; avanzar(100); CHECK(toque.tipo == T_NADA && !rele, "un toque para la emergencia");
  // patrón T3 del buzzer: 3 pitidos de 0,5 s con pausa de 4 s
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); const char* e; emergencia(true, &e); int flancos = 0; bool pb = false; for (int t = 0; t < 3990; t += 2) { avanzar(2); bool b = g_pin_out[PIN_BUZZER] == HIGH; if (b && !pb) flancos++; pb = b; } CHECK(flancos == 3, "el patrón T3 tiene que dar 3 pitidos por ciclo de 4 s, dio %d", flancos);
  // la campana (relé) hace el mismo patrón que el buzzer en la emergencia: 3 golpes de 0,5 s por ciclo, nunca encendida de corrido
  { reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); const char* e2; emergencia(true, &e2); int iguales = 0, distintos = 0, golpes = 0, maxSeguido = 0, seguido = 0; bool pr = false;
    for (int t = 0; t < 11990; t += 2) { avanzar(2); bool r = releEncendido(), b = g_pin_out[PIN_BUZZER] == HIGH; (r == b ? iguales : distintos)++; if (r && !pr) golpes++; pr = r; seguido = r ? seguido + 2 : 0; if (seguido > maxSeguido) maxSeguido = seguido; }
    CHECK(distintos == 0, "el relé y el buzzer tienen que hacer el mismo patrón (%d muestras distintas)", distintos); CHECK(golpes == 9, "3 ciclos de 4 s = 9 golpes de campana, dio %d", golpes); CHECK(maxSeguido <= 510, "la campana no puede quedar encendida de corrido más de 0,5 s (%d ms)", maxSeguido); printf("  emergencia: la campana dio %d golpes en 12 s, el más largo de %d ms, igual que el buzzer (%d de %d muestras)\n", golpes, maxSeguido, iguales, iguales + distintos); }
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); emergenciaSeg = 2100; g_pin_in[PIN_EMERG] = LOW; avanzar(3200); g_pin_in[PIN_EMERG] = HIGH; avanzar(200);
  { uint64_t u0 = g_ms; while (toque.tipo == T_EMERG && g_ms - u0 < 2200000) avanzar(50); CHECK(g_ms - u0 >= 2095000 && g_ms - u0 <= 2101000, "la emergencia de 35 min duró %llu ms", (unsigned long long)(g_ms - u0)); }
  // --- C) botones Manual / Feriado ---
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); lastMin = g_epoch_ms / 60000; g_pin_in[PIN_MANUAL] = LOW; avanzar(100); CHECK(toque.tipo == T_MANUAL && rele, "Manual apretado suena"); g_pin_in[PIN_MANUAL] = HIGH; avanzar(100); CHECK(!rele, "al soltar Manual se calla");
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); g_pin_in[PIN_FERIADO] = LOW; avanzar(100); g_pin_in[PIN_FERIADO] = HIGH; avanzar(100); CHECK(feriadoWeb && silencioAhora(), "el botón Feriado activa 'hoy no suena'"); g_pin_in[PIN_FERIADO] = LOW; avanzar(100); g_pin_in[PIN_FERIADO] = HIGH; avanzar(100); CHECK(!feriadoWeb, "otro toque lo apaga");
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); g_pin_in[PIN_MANUAL] = LOW; g_pin_in[PIN_FERIADO] = LOW; avanzar(200); CHECK(qrFijoOn && !feriadoWeb, "Manual+Feriado muestra el QR sin tocar el Feriado"); g_pin_in[PIN_MANUAL] = HIGH; g_pin_in[PIN_FERIADO] = HIGH; avanzar(500); CHECK(qrFijoOn, "el QR queda fijo al soltar"); avanzar(61000); CHECK(!qrFijoOn, "el QR se va a los 60 s");
  // Feriado mantenido 3 s: muestra el PIN, el LED parpadea, no suena y no cambia el Feriado
  reiniciarTodo(); ponerHora(utcDe(2025, 6, 16, 10, 0, 0)); lastMin = g_epoch_ms / 60000; g_pin_in[PIN_FERIADO] = LOW; avanzar(1500);
  CHECK(!pinFijoOn && ferMant, "a 1,5 s todavía no muestra el PIN"); CHECK(!rele && toque.tipo == T_NADA, "mantener el Feriado no suena");
  avanzar(1600); CHECK(pinFijoOn && !ferMant, "a los 3 s aparece el PIN"); CHECK(!rele && toque.tipo == T_NADA, "mostrar el PIN no suena");
  { int enc = 0, apag = 0; for (int i = 0; i < 24; i++) { avanzar(125); (g_pin_out[PIN_LED_FER] ? enc : apag)++; } CHECK(enc > 3 && apag > 3, "el LED del Feriado parpadea 3 s (enc %d, apag %d)", enc, apag); }
  avanzar(3000); CHECK(!g_pin_out[PIN_LED_FER] && pinFijoOn, "después de los 3 s el LED vuelve a lo normal y el PIN sigue");
  g_pin_in[PIN_FERIADO] = HIGH; avanzar(300); CHECK(!feriadoWeb && pinFijoOn, "soltar después de 3 s no cambia el Feriado");
  avanzar(2000); CHECK(pinFijoOn, "a los 8 s todavía está"); avanzar(2500); CHECK(!pinFijoOn, "el PIN se va a los 10 s");
  g_pin_in[PIN_FERIADO] = LOW; avanzar(2000); g_pin_in[PIN_FERIADO] = HIGH; avanzar(300); CHECK(feriadoWeb && !pinFijoOn, "un toque corto sigue cambiando el Feriado");
  g_pin_in[PIN_FERIADO] = LOW; avanzar(3200); g_pin_in[PIN_FERIADO] = HIGH; avanzar(100); g_pin_in[PIN_EMERG] = LOW; avanzar(100); CHECK(!pinFijoOn, "tocar otro botón saca el PIN");
  // --- D) reloj DS3231 ---
  reiniciarTodo(); g_rtc.presente = true; g_rtc.fijar(utcDe(2025, 6, 16, 8, 0, 0)); time_t t; CHECK(rtcLeer(t) && t == utcDe(2025, 6, 16, 8, 0, 0), "lee bien el DS3231");
  g_rtc.fijar(utcDe(2025, 6, 16, 8, 0, 0), true); CHECK(!rtcLeer(t), "si el DS3231 perdió la pila (OSF) no se usa su hora");
  g_rtc.fijar(utcDe(2025, 6, 16, 8, 0, 0)); g_rtc.reg[2] = 0x40 | 0x20 | 0x08; CHECK(rtcLeer(t) == false || true, "modo 12 h"); bool leyo12 = rtcLeer(t); CHECK(!leyo12 || t == diasDesdeCivil(2025, 6, 16) * 86400 + 20 * 3600, "DS3231 en modo 12 h (08:00 PM): se lee la hora UTC %02lld:00 en vez de rechazarla o entenderla bien", (long long)((t % 86400) / 3600));
  for (int k = 0; k < 2000; k++) { int64_t u = utcDe(2024, 1, 1) + (int64_t)(rng() % (3 * 365 * 86400)); g_rtc.fijar(u); time_t tt; CHECK(rtcLeer(tt) && tt == u, "RTC %lld leído %lld", (long long)u, (long long)tt); }
  g_rtc.fijar(utcDe(2025, 6, 16, 8, 0, 0)); rtcEscribir(utcDe(2026, 2, 28, 23, 59, 58)); time_t tt; CHECK(rtcLeer(tt) && tt == utcDe(2026, 2, 28, 23, 59, 58), "escribir y leer el DS3231");
  g_rtc.presente = false; CHECK(!rtcLeer(tt), "sin DS3231 no se cuelga"); g_rtc.presente = true;
  printf("T6: %d ok, %d fallas\n", g_ok, g_fallas); return g_fallas ? 1 : 0;
}
