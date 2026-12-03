#include "banco.h"
int main() {
  printf("== T1: fechas, calendario y hora ==\n");
  using namespace std::chrono;
  // 1) todos los días de 2000 a 2100: convertir a números y volver
  long dias = 0;
  for (sys_days d = sys_days{year{2000} / 1 / 1}; d <= sys_days{year{2100} / 12 / 31}; d += days{1}) {
    year_month_day ymd{d}; int y = (int)ymd.year(); unsigned m = (unsigned)ymd.month(), dd = (unsigned)ymd.day();
    int64_t z = diasDesdeCivil(y, m, dd); char t[11]; fechaDeDias(z, t); char esp[11]; snprintf(esp, 11, "%04d-%02u-%02u", y, m, dd);
    CHECK(z == d.time_since_epoch().count(), "diasDesdeCivil %s", esp);
    CHECK(!strcmp(t, esp), "fechaDeDias %s != %s", t, esp);
    CHECK(fechaValida(esp), "fechaValida rechaza %s", esp);
    CHECK(diasDe(esp) == z, "diasDe %s", esp);
    // día de la semana a mediodía local
    Campos c = campos((time_t)(z * 86400 + 12 * 3600 - TZ_SEG)); int dow = (int)weekday{d}.iso_encoding();
    CHECK(c.y == y && c.mo == (int)m && c.d == (int)dd && c.dow == dow && c.h == 12, "campos %s dow %d != %d", esp, c.dow, dow);
    // un segundo antes y después de la medianoche local
    Campos a = campos((time_t)(z * 86400 - TZ_SEG - 1)), b = campos((time_t)(z * 86400 - TZ_SEG));
    CHECK(b.d == (int)dd && b.h == 0 && b.mi == 0 && b.s == 0, "medianoche %s", esp);
    CHECK(a.h == 23 && a.mi == 59 && a.s == 59, "23:59:59 antes de %s", esp);
    dias++;
  }
  printf("  %ld días comprobados\n", dias);
  // 2) validadores
  struct { const char* f; bool ok; } F[] = {
    {"2025-01-01", true}, {"2024-02-29", true}, {"2023-02-29", false}, {"2025-02-30", false}, {"2025-04-31", false}, {"2025-13-01", false}, {"2025-00-10", false},
    {"2025-12-00", false}, {"1999-12-31", false}, {"2101-01-01", false}, {"2025-1-1", false}, {"", false}, {"abcd-ef-gh", false}, {"2025/01/01", false},
    {"2025-01-011", false}, {"2025-01-0", false}, {"２０２５-01-01", false}, {"2025-01-01 ", false}, {" 2025-01-01", false}, {"2025-01-32", false}};
  for (auto& x : F) CHECK(fechaValida(x.f) == x.ok, "fechaValida(\"%s\") dio %d, debería dar %d", x.f, (int)fechaValida(x.f), (int)x.ok);
  struct { const char* h; bool ok; } H[] = {{"00:00", true}, {"23:59", true}, {"24:00", false}, {"12:60", false}, {"7:30", false}, {"07:3", false}, {"07-30", false}, {"", false}, {"ab:cd", false}, {"07:300", false}, {"-1:30", false}, {"12:5a", false}};
  for (auto& x : H) CHECK(horaValida(x.h) == x.ok, "horaValida(\"%s\") dio %d", x.h, (int)horaValida(x.h));
  CHECK(!horaValida(nullptr) && !fechaValida(nullptr), "null");
  // 3) utf8len
  CHECK(utf8len("Entrada") == 7 && utf8len("Mañana") == 6 && utf8len("日本語") == 3 && utf8len("") == 0, "utf8len");
  // 4) copiar / strlcpy nunca desborda
  char b4[4]; copiar(b4, 4, "abcdefgh"); CHECK(!strcmp(b4, "abc"), "copiar trunca"); copiar(b4, 4, nullptr); CHECK(b4[0] == 0, "copiar null");
  // 5) cmpVersion
  CHECK(cmpVersion("0.1.0", "0.1.1") < 0 && cmpVersion("0.1.1", "0.1.0") > 0 && cmpVersion("1.0.0", "1.0.0") == 0 && cmpVersion("0.9.9", "0.10.0") < 0 && cmpVersion("0.1.0", "0.1.0-beta") == 0, "cmpVersion");
  CHECK(cmpVersion("", "0.0.1") < 0 && cmpVersion("basura", "0.0.1") < 0, "cmpVersion con basura");
  // 6) la hora local sigue siendo UTC-3 sin cambios de horario en todo el año
  for (int m = 1; m <= 12; m++) { int64_t u = utcDe(2025, m, 15, 8, 10, 0); Campos c = campos((time_t)u); CHECK(c.h == 8 && c.mi == 10, "hora local mes %d: %02d:%02d", m, c.h, c.mi); }
  printf("T1: %d ok, %d fallas\n", g_ok, g_fallas);
  return g_fallas ? 1 : 0;
}
