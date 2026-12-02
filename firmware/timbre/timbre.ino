// Kyro Timbre Escolar: firmware del ESP32 (DevKit V1).
// Hace lo mismo que simulador/nucleo.js y responde a la misma API (/api/*) que usa la página de web/.
// Si cambia la API, hay que cambiar las dos cosas.
//
// Compilar:  arduino-cli compile --fqbn esp32:esp32:esp32:PartitionScheme=min_spiffs firmware/timbre
// Antes, si cambió algo en web/:  python firmware/empaquetar.py
#include <Arduino.h>
#include <WiFi.h>
#include <DNSServer.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include <LittleFS.h>
#include <Preferences.h>
#include <Update.h>
#include <Wire.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <ArduinoJson.h>
#include <U8g2lib.h>
#include <qrcode.h>             // el generador de QR que ya trae el core de ESP32 (esp_qrcode)
#include <esp_task_wdt.h>
#include <esp_sntp.h>
#include <sys/time.h>
#include <time.h>
#include <vector>
#include <algorithm>
#include "webdata.h"

#define VERSION "0.1.0"
#define GITHUB_REPO "wmezatec/kyro-timbre-escolar"   // repositorio por defecto de las actualizaciones (cada timbre puede usar otro, en Ajustes)
#define ARCHIVO_BIN "timbre.bin"                    // el archivo que se busca dentro de cada versión

/* ---------- pines (nombres de la serigrafía del ESP32) ---------- */
const uint8_t PIN_RELE = 26;        // módulo de relé de nivel bajo: se activa con LOW; apagado = pin suelto (colector abierto)
const uint8_t PIN_BUZZER = 27;      // buzzer interno, por un transistor: suena a la vez que el timbre
const uint8_t PIN_MANUAL = 32, PIN_EMERG = 33, PIN_FERIADO = 25;          // botones, al GND (resistencia interna)
const uint8_t PIN_LED_MAN = 19, PIN_LED_EME = 18, PIN_LED_FER = 23;       // LED de los botones, cada uno por un transistor
const uint8_t PIN_SDA = 21, PIN_SCL = 22;                                 // reloj DS3231 y pantalla OLED

/* ---------- límites ---------- */
const long TZ_SEG = -3 * 3600;                // Argentina, UTC-3 sin horario de verano
const uint32_t MAX_RELE_MS = 120000;          // tope de seguridad: el relé nunca queda encendido más que esto
const int MAX_HORARIOS = 60, MAX_MANUAL = 400, MAX_FER = 80;

/* ---------- tipos (van arriba para que Arduino los conozca antes de generar los prototipos) ---------- */
struct Campos { int y, mo, d, h, mi, s, dow; };     // dow: 1 = lunes ... 7 = domingo
struct DiaInfo { char motivo[100]; bool manual; uint8_t modo; bool silencio; bool autoFlag; char tipo[16]; };
struct Proximo { bool hay; char hora[6]; char etiqueta[49]; int dia; int dow; int64_t enSeg; };
struct Boton { uint8_t pin; bool estable; bool crudo; uint32_t t; };
enum Job : uint8_t { J_NADA, J_FERIADOS, J_BUSCAR, J_INSTALAR };

/* ---------- datos que se guardan ---------- */
struct Horario { char id[13]; char hora[6]; uint8_t dias; char etiqueta[49]; bool activo; };   // dias: bit 0 = lunes ... bit 6 = domingo
struct DiaManual { char fecha[11]; uint8_t modo; char motivo[49]; };                           // modo: 1 silencio, 2 suena
struct Feriado { char fecha[11]; char nombre[56]; char tipo[16]; };

Horario horarios[MAX_HORARIOS]; int nHor = 0;
uint16_t duracionSeg = 8, emergenciaSeg = 30;
char repoAct[64] = GITHUB_REPO;                          // repositorio de GitHub del que se bajan las actualizaciones (se cambia en Ajustes)
bool feriadoWeb = false; char feriadoWebDia[11] = "";
bool calNac = true;
DiaManual manual[MAX_MANUAL]; int nMan = 0;
Feriado fer[MAX_FER]; int nFer = 0; int64_t ferActualizadoMs = 0; String ferError = "";
String wifiSsid, wifiClave;
SemaphoreHandle_t mtx;                      // protege el calendario (lo toca la tarea de red)
#define BLOQUEAR() xSemaphoreTakeRecursive(mtx, portMAX_DELAY)
#define SOLTAR() xSemaphoreGiveRecursive(mtx)

/* ---------- estado ---------- */
enum Tipo : uint8_t { T_NADA, T_TIMBRE, T_MANUAL, T_EMERG, T_AVISO };
struct { Tipo tipo = T_NADA; char etiqueta[49] = ""; uint32_t fin = 0; uint32_t vence = 0; uint32_t ini = 0; bool conVence = false; } toque;
bool rele = false;
struct { bool activo = false; char fase[12] = ""; int pct = 0; } upd;
bool horaFijada = false, rtcPresente = false;
int64_t lastMin = 0;
bool emHold = false; uint32_t emT0 = 0; uint8_t emPasos = 0;
uint32_t reiniciarEn = 0;
WebServer server(80);
Preferences prefs;

/* ---------- utilidades ---------- */
void logf(const char* fmt, ...) {
  char b[160]; va_list a; va_start(a, fmt); vsnprintf(b, sizeof b, fmt, a); va_end(a);
  Serial.printf("[%lu] %s\n", millis() / 1000, b);
}
bool vencido(uint32_t t) { return (int32_t)(millis() - t) >= 0; }

Campos campos(time_t utc) {
  time_t l = utc + TZ_SEG; struct tm t; gmtime_r(&l, &t);
  return { t.tm_year + 1900, t.tm_mon + 1, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec, t.tm_wday == 0 ? 7 : t.tm_wday };
}
void fechaTxt(const Campos& c, char* out) { snprintf(out, 11, "%04d-%02d-%02d", c.y, c.mo, c.d); }
void hoyTxt(char* out) { fechaTxt(campos(time(nullptr)), out); }
int minutos(const char* hm) { return ((hm[0] - '0') * 10 + (hm[1] - '0')) * 60 + (hm[3] - '0') * 10 + (hm[4] - '0'); }

int64_t diasDesdeCivil(int y, unsigned m, unsigned d) {
  y -= m <= 2; const int era = (y >= 0 ? y : y - 399) / 400; const unsigned yoe = (unsigned)(y - era * 400);
  const unsigned doy = (153 * (m > 2 ? m - 3 : m + 9) + 2) / 5 + d - 1; const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return (int64_t)era * 146097 + (int64_t)doe - 719468;
}
void fechaDeDias(int64_t z, char* out) {
  z += 719468; const int64_t era = (z >= 0 ? z : z - 146096) / 146097; const unsigned doe = (unsigned)(z - era * 146097);
  const unsigned yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365; int y = (int)yoe + (int)era * 400;
  const unsigned doy = doe - (365 * yoe + yoe / 4 - yoe / 100); const unsigned mp = (5 * doy + 2) / 153;
  const unsigned d = doy - (153 * mp + 2) / 5 + 1; const unsigned m = mp < 10 ? mp + 3 : mp - 9; y += (m <= 2);
  snprintf(out, 11, "%04d-%02u-%02u", y, m, d);
}
bool fechaValida(const char* s) {
  if (!s || strlen(s) != 10) return false;
  for (int i = 0; i < 10; i++) if (i == 4 || i == 7 ? s[i] != '-' : !isdigit((unsigned char)s[i])) return false;
  int y, m, d; sscanf(s, "%d-%d-%d", &y, &m, &d);
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
}
int64_t diasDe(const char* s) { int y, m, d; sscanf(s, "%d-%d-%d", &y, &m, &d); return diasDesdeCivil(y, m, d); }
bool horaValida(const char* h) { return h && strlen(h) == 5 && isdigit((unsigned char)h[0]) && isdigit((unsigned char)h[1]) && h[2] == ':' && isdigit((unsigned char)h[3]) && isdigit((unsigned char)h[4]) && minutos(h) / 60 < 24 && (h[3] - '0') < 6; }
size_t utf8len(const char* s) { size_t n = 0; for (; *s; s++) if (((uint8_t)*s & 0xC0) != 0x80) n++; return n; }
void copiar(char* dst, size_t n, const char* src) { strlcpy(dst, src ? src : "", n); }

/* ---------- reloj DS3231 (guarda hora UTC) ---------- */
uint8_t bcd(uint8_t v) { return v - 6 * (v >> 4); }
uint8_t aBcd(uint8_t v) { return v + 6 * (v / 10); }
bool rtcLeer(time_t& utc) {
  Wire.beginTransmission(0x68); Wire.write(0); if (Wire.endTransmission() != 0) return false;
  if (Wire.requestFrom(0x68, 7) != 7) return false;
  uint8_t s = bcd(Wire.read() & 0x7F), mi = bcd(Wire.read() & 0x7F), h = bcd(Wire.read() & 0x3F);
  Wire.read(); uint8_t d = bcd(Wire.read() & 0x3F), mo = bcd(Wire.read() & 0x1F), a = bcd(Wire.read());
  Wire.beginTransmission(0x68); Wire.write(0x0F); Wire.endTransmission(); Wire.requestFrom(0x68, 1);
  bool perdio = Wire.available() ? (Wire.read() & 0x80) : true;           // el bit OSF dice que el reloj se quedó sin pila
  if (perdio || a < 24 || mo < 1 || mo > 12 || d < 1) return false;
  utc = (time_t)(diasDesdeCivil(2000 + a, mo, d) * 86400 + h * 3600 + mi * 60 + s);
  return true;
}
void rtcEscribir(time_t utc) {
  struct tm t; gmtime_r(&utc, &t);
  Wire.beginTransmission(0x68); Wire.write(0);
  Wire.write(aBcd(t.tm_sec)); Wire.write(aBcd(t.tm_min)); Wire.write(aBcd(t.tm_hour)); Wire.write(t.tm_wday + 1);
  Wire.write(aBcd(t.tm_mday)); Wire.write(aBcd(t.tm_mon + 1)); Wire.write(aBcd(t.tm_year % 100)); Wire.endTransmission();
  Wire.beginTransmission(0x68); Wire.write(0x0F); Wire.write(0); Wire.endTransmission();       // borra el aviso de pila agotada
}
void fijarHora(time_t utc, bool aRtc) {
  struct timeval tv = { utc, 0 }; settimeofday(&tv, nullptr);
  horaFijada = true; lastMin = utc / 60;
  if (aRtc && rtcPresente) rtcEscribir(utc);
}
volatile bool ntpAviso = false;
void alSincronizar(struct timeval*) { ntpAviso = true; }

/* ---------- guardado en la memoria (LittleFS) ---------- */
void guardarJson(const char* ruta, JsonDocument& doc) { File f = LittleFS.open(ruta, "w"); if (f) { serializeJson(doc, f); f.close(); } }
bool leerJson(const char* ruta, JsonDocument& doc) { File f = LittleFS.open(ruta, "r"); if (!f) return false; bool ok = !deserializeJson(doc, f); f.close(); return ok; }

void guardarCfg() {
  JsonDocument d; d["duracionSeg"] = duracionSeg; d["emergenciaSeg"] = emergenciaSeg; d["feriadoWeb"] = feriadoWeb; d["feriadoWebDia"] = feriadoWebDia; d["calNac"] = calNac; d["repo"] = repoAct;
  guardarJson("/cfg.json", d);
}
void guardarHorarios() {
  JsonDocument d; JsonArray a = d.to<JsonArray>();
  for (int i = 0; i < nHor; i++) {
    JsonObject o = a.add<JsonObject>(); o["id"] = horarios[i].id; o["hora"] = horarios[i].hora; o["etiqueta"] = horarios[i].etiqueta; o["activo"] = horarios[i].activo;
    JsonArray ds = o["dias"].to<JsonArray>(); for (int k = 0; k < 7; k++) if (horarios[i].dias & (1 << k)) ds.add(k + 1);
  }
  guardarJson("/horarios.json", d);
}
void guardarManual() {
  BLOQUEAR(); JsonDocument d; JsonArray a = d.to<JsonArray>();
  for (int i = 0; i < nMan; i++) { JsonObject o = a.add<JsonObject>(); o["f"] = manual[i].fecha; o["m"] = manual[i].modo; o["t"] = manual[i].motivo; }
  guardarJson("/manual.json", d); SOLTAR();
}
void guardarFeriados() {
  BLOQUEAR(); JsonDocument d; d["act"] = ferActualizadoMs; JsonArray a = d["dias"].to<JsonArray>();
  for (int i = 0; i < nFer; i++) { JsonObject o = a.add<JsonObject>(); o["f"] = fer[i].fecha; o["n"] = fer[i].nombre; o["t"] = fer[i].tipo; }
  guardarJson("/feriados.json", d); SOLTAR();
}
void cargarTodo() {
  JsonDocument d;
  if (leerJson("/cfg.json", d)) {
    duracionSeg = d["duracionSeg"] | 8; emergenciaSeg = d["emergenciaSeg"] | 30; feriadoWeb = d["feriadoWeb"] | false; calNac = d["calNac"] | true;
    copiar(feriadoWebDia, sizeof feriadoWebDia, d["feriadoWebDia"] | "");
    copiar(repoAct, sizeof repoAct, d["repo"] | GITHUB_REPO);
  }
  d.clear();
  if (leerJson("/horarios.json", d)) for (JsonObject o : d.as<JsonArray>()) {
    if (nHor >= MAX_HORARIOS) break;
    Horario& h = horarios[nHor++]; memset(&h, 0, sizeof h);
    copiar(h.id, sizeof h.id, o["id"] | ""); copiar(h.hora, sizeof h.hora, o["hora"] | "00:00"); copiar(h.etiqueta, sizeof h.etiqueta, o["etiqueta"] | "");
    h.activo = o["activo"] | false; for (int k : o["dias"].as<JsonArray>()) if (k >= 1 && k <= 7) h.dias |= 1 << (k - 1);
  }
  d.clear();
  if (leerJson("/manual.json", d)) for (JsonObject o : d.as<JsonArray>()) {
    if (nMan >= MAX_MANUAL) break;
    DiaManual& m = manual[nMan++]; copiar(m.fecha, sizeof m.fecha, o["f"] | ""); m.modo = o["m"] | 1; copiar(m.motivo, sizeof m.motivo, o["t"] | "");
  }
  d.clear();
  if (leerJson("/feriados.json", d)) {
    ferActualizadoMs = d["act"] | (int64_t)0;
    for (JsonObject o : d["dias"].as<JsonArray>()) {
      if (nFer >= MAX_FER) break;
      Feriado& f = fer[nFer++]; copiar(f.fecha, sizeof f.fecha, o["f"] | ""); copiar(f.nombre, sizeof f.nombre, o["n"] | ""); copiar(f.tipo, sizeof f.tipo, o["t"] | "");
    }
  }
  prefs.begin("wifi", false); wifiSsid = prefs.getString("ssid", ""); wifiClave = prefs.getString("clave", "");
}

/* ---------- calendario ---------- */
bool infoDia(const char* f, DiaInfo& r) {
  BLOQUEAR();
  int im = -1; for (int i = 0; i < nMan; i++) if (!strcmp(manual[i].fecha, f)) { im = i; break; }
  char motAuto[100] = ""; int nAut = 0; char tipo[16] = "";
  if (calNac) for (int i = 0; i < nFer; i++) if (!strcmp(fer[i].fecha, f)) {
    if (nAut == 0) copiar(tipo, sizeof tipo, fer[i].tipo); else strlcat(motAuto, " · ", sizeof motAuto);
    strlcat(motAuto, fer[i].nombre, sizeof motAuto); nAut++;
  }
  bool hay = true;
  memset(&r, 0, sizeof r);
  if (im >= 0) {
    copiar(r.motivo, sizeof r.motivo, manual[im].motivo[0] ? manual[im].motivo : (nAut ? motAuto : "Día cargado a mano"));
    r.manual = true; r.modo = manual[im].modo; r.silencio = r.modo == 1; r.autoFlag = nAut > 0;
  } else if (nAut) { copiar(r.motivo, sizeof r.motivo, motAuto); copiar(r.tipo, sizeof r.tipo, tipo); r.silencio = true; r.autoFlag = true; }
  else hay = false;
  SOLTAR(); return hay;
}
bool diaSilencioso(const char* f) { DiaInfo r; return infoDia(f, r) && r.silencio; }
bool silencioAhora() {
  if (feriadoWeb) return true;
  if (!horaFijada) return false;
  char h[11]; hoyTxt(h); return diaSilencioso(h);
}
void ponerManual(const char* f, uint8_t modo, const char* motivo) {
  BLOQUEAR(); int i = 0; for (; i < nMan; i++) if (!strcmp(manual[i].fecha, f)) break;
  if (i == nMan) { if (nMan >= MAX_MANUAL) { SOLTAR(); return; } nMan++; }
  copiar(manual[i].fecha, 11, f); manual[i].modo = modo; copiar(manual[i].motivo, 49, motivo); SOLTAR();
}
void quitarManual(const char* f) {
  BLOQUEAR(); for (int i = 0; i < nMan; i++) if (!strcmp(manual[i].fecha, f)) { manual[i] = manual[--nMan]; break; } SOLTAR();
}

/* ---------- relé, buzzer y toques ---------- */
void setRele(bool v) {
  if (v == rele) return; rele = v;
  if (v) { pinMode(PIN_RELE, OUTPUT); digitalWrite(PIN_RELE, LOW); }     // módulo de nivel bajo: LOW lo activa
  else pinMode(PIN_RELE, INPUT);                                         // apagar = soltar el pin (así el módulo apaga del todo a 3,3 V)
  digitalWrite(PIN_BUZZER, v ? HIGH : LOW);
}
void iniciar(Tipo tipo, const char* etiqueta, uint32_t ms) {
  if (ms > MAX_RELE_MS) ms = MAX_RELE_MS;
  toque.tipo = tipo; copiar(toque.etiqueta, sizeof toque.etiqueta, etiqueta); toque.fin = millis() + ms; toque.ini = millis(); toque.conVence = false; setRele(true);
}
void parar() { toque.tipo = T_NADA; setRele(false); }
void tickToque() {
  if (toque.tipo == T_NADA) { if (rele) setRele(false); return; }
  if (toque.conVence && vencido(toque.vence)) { parar(); logf("Manual: se perdió la conexión, se cortó solo"); }
  else if (vencido(toque.fin)) parar();
  // emergencia: el buzzer hace la señal de evacuación T3 (ISO 8201): 3 pitidos de 0,5 s con 0,5 s de silencio y 1,5 s de pausa, de a 4 s
  else if (toque.tipo == T_EMERG && rele) { uint32_t t = (millis() - toque.ini) % 4000; digitalWrite(PIN_BUZZER, (t < 500 || (t >= 1000 && t < 1500) || (t >= 2000 && t < 2500)) ? HIGH : LOW); }
}
void disparar(const Horario& h) {
  if (upd.activo) return logf("No suena %s %s: se está actualizando", h.hora, h.etiqueta);
  if (silencioAhora()) return logf("No suena %s %s: feriado", h.hora, h.etiqueta);
  if (toque.tipo != T_NADA) return logf("No suena %s %s: ya estaba sonando", h.hora, h.etiqueta);
  iniciar(T_TIMBRE, h.etiqueta, duracionSeg * 1000UL);      // un solo sonido continuo
  logf("Suena %s %s", h.hora, h.etiqueta);
}
void programador() {
  if (!horaFijada) return;
  int64_t cur = time(nullptr) / 60;
  if (cur < lastMin) { lastMin = cur; return; }
  if (cur == lastMin) return;
  int64_t desde = max(lastMin + 1, cur - 1);                 // si el programa se atrasó, recupera como mucho 1 minuto
  lastMin = cur;
  for (int64_t m = desde; m <= cur; m++) {
    Campos c = campos((time_t)(m * 60)); char hm[6]; snprintf(hm, sizeof hm, "%02d:%02d", c.h, c.mi);
    for (int i = 0; i < nHor; i++) if (horarios[i].activo && !strcmp(horarios[i].hora, hm) && (horarios[i].dias & (1 << (c.dow - 1)))) disparar(horarios[i]);
  }
}
bool proximo(Proximo& p) {
  time_t ahora = time(nullptr); Campos c = campos(ahora); int ahoraMin = c.h * 60 + c.mi;
  for (int d = 0; d < 8; d++) {
    int dow = ((c.dow - 1 + d) % 7) + 1; char kd[11]; fechaTxt(campos(ahora + (time_t)d * 86400), kd);
    if (d == 0 ? silencioAhora() : diaSilencioso(kd)) continue;
    int mejor = -1;
    for (int i = 0; i < nHor; i++) {
      if (!horarios[i].activo || !(horarios[i].dias & (1 << (dow - 1))) || (d == 0 && minutos(horarios[i].hora) <= ahoraMin)) continue;
      if (mejor < 0 || strcmp(horarios[i].hora, horarios[mejor].hora) < 0) mejor = i;
    }
    if (mejor >= 0) {
      p.hay = true; copiar(p.hora, sizeof p.hora, horarios[mejor].hora); copiar(p.etiqueta, sizeof p.etiqueta, horarios[mejor].etiqueta);
      p.dia = d; p.dow = dow; p.enSeg = (int64_t)d * 86400 + minutos(p.hora) * 60 - (c.h * 3600 + c.mi * 60 + c.s); return true;
    }
  }
  return false;
}

/* ---------- manual y emergencia ---------- */
// Manual: suena mientras se mantiene apretado. Desde la página llega "mantener" cada segundo; si deja de llegar, se calla solo a los 3 s.
bool manualBajar(bool web, const char** error) {
  if (upd.activo) { *error = "Se está actualizando"; return false; }
  if (toque.tipo != T_NADA && toque.tipo != T_MANUAL) { *error = "Ya está sonando"; return false; }
  if (toque.tipo == T_NADA) { iniciar(T_MANUAL, "Manual", 60000); logf("Manual: suena mientras lo mantenés apretado"); }
  if (web) { toque.conVence = true; toque.vence = millis() + 3000; }
  return true;
}
void manualSoltar() { if (toque.tipo == T_MANUAL) { parar(); logf("Manual: soltaste el botón"); } }
bool emergencia(bool arrancar, const char** error) {
  if (!arrancar) { if (toque.tipo != T_NADA) { parar(); logf("Emergencia detenida"); } return true; }
  if (upd.activo) { *error = "Se está actualizando"; return false; }
  iniciar(T_EMERG, "Emergencia", emergenciaSeg * 1000UL); logf("EMERGENCIA activada"); return true;
}
// Desde la caja hay que mantener apretado 3 s, con un pulso corto del timbre apenas se aprieta, a 1 s y a 2 s; a los 3 s arranca la emergencia.
// Soltar antes cancela. Para pararla alcanza con un toque.
void pulsoAviso() { if (toque.tipo == T_NADA && !upd.activo) iniciar(T_AVISO, "Aviso", 150); }
void emergenciaCancelar() { emHold = false; }
void emergenciaBajar() {
  emergenciaCancelar();
  if (toque.tipo == T_EMERG) { const char* e; emergencia(false, &e); return; }
  pulsoAviso(); emHold = true; emT0 = millis(); emPasos = 0;
}
void tickEmergencia() {
  if (!emHold) return;
  uint32_t t = millis() - emT0;
  if (emPasos < 1 && t >= 1000) { emPasos = 1; pulsoAviso(); }
  if (emPasos < 2 && t >= 2000) { emPasos = 2; pulsoAviso(); }
  if (t >= 3000) { emHold = false; const char* e; emergencia(true, &e); }
}
void alternarFeriadoFisico() {
  char h[11]; hoyTxt(h); DiaInfo r;
  if (!feriadoWeb && horaFijada && infoDia(h, r) && r.silencio) return logf("Botón de feriado: hoy ya es feriado del calendario");
  feriadoWeb = !feriadoWeb; copiar(feriadoWebDia, sizeof feriadoWebDia, feriadoWeb ? h : ""); guardarCfg();
  logf(feriadoWeb ? "Botón de feriado: hoy no suena" : "Botón de feriado: hoy suena normal");
}

/* ---------- botones y LED de la caja ---------- */
Boton bMan = { PIN_MANUAL, false, false, 0 }, bEme = { PIN_EMERG, false, false, 0 }, bFer = { PIN_FERIADO, false, false, 0 };
// devuelve 1 al apretar, -1 al soltar, 0 si no cambió (con 30 ms de antirrebote)
int leerBoton(Boton& b) {
  bool v = digitalRead(b.pin) == LOW;
  if (v != b.crudo) { b.crudo = v; b.t = millis(); }
  if (b.crudo != b.estable && millis() - b.t >= 30) { b.estable = b.crudo; return b.estable ? 1 : -1; }
  return 0;
}
// Manual y Feriado apretados juntos: la pantalla muestra el QR y queda fijo 60 s aunque los suelte (se saca antes si toca otro botón).
// Mientras tanto no suena el Manual ni se cambia el Feriado. El Feriado ahora actúa al soltar (si no fue parte de la combinación).
bool qrFijoOn = false;
void botones() {
  static bool ferSolo = false, qrPin = false; static uint32_t qrHasta = 0;
  int e = leerBoton(bMan), f = leerBoton(bFer), em = leerBoton(bEme);
  if (e == 1) { if (!bFer.estable) { qrPin = false; const char* er; if (!manualBajar(false, &er)) logf("Botón manual: %s", er); } } else if (e == -1) manualSoltar();
  if (f == 1) { ferSolo = true; if (bMan.estable) manualSoltar(); else qrPin = false; }              // si el Manual ya estaba sonando, se corta
  if (em == 1) { qrPin = false; emergenciaBajar(); } else if (em == -1) emergenciaCancelar();
  bool ambos = bMan.estable && bFer.estable;
  if (ambos) { ferSolo = false; qrPin = true; qrHasta = millis() + 60000; }
  if (f == -1) { if (ferSolo) alternarFeriadoFisico(); ferSolo = false; }
  if (qrPin && vencido(qrHasta)) qrPin = false;
  qrFijoOn = ambos || qrPin;
}
void leds() {
  bool ledFer = silencioAhora();                                                        // fijo: hoy no suena
  bool ledEm = toque.tipo == T_EMERG ? (millis() / 250) % 2 == 0 : (emHold && (millis() - emT0) % 1000 < 150);   // parpadea sonando; un destello por segundo al mantener
  bool ledMan = toque.tipo == T_TIMBRE || toque.tipo == T_MANUAL;                       // fijo mientras suena el timbre
  digitalWrite(PIN_LED_FER, ledFer); digitalWrite(PIN_LED_EME, ledEm); digitalWrite(PIN_LED_MAN, ledMan);
}
// lo que tiene que correr siempre, incluso mientras se espera a la red
void servicio() { esp_task_wdt_reset(); tickToque(); tickEmergencia(); botones(); leds(); }

/* ---------- Wi-Fi ---------- */
DNSServer dns; bool dnsOn = false;       // en la red propia, el DNS contesta siempre con la dirección del timbre
bool apActivo = false, mdnsOk = false, estabaConectado = false, intentandoSta = false; uint32_t wifiT0 = 0;   // intentandoSta: está probando conectarse a la Wi-Fi del colegio
bool wifiRed() { return WiFi.status() == WL_CONNECTED; }
String ipActual() { return wifiRed() ? WiFi.localIP().toString() : WiFi.softAPIP().toString(); }
void wifiEmpezar() {
  WiFi.persistent(false); WiFi.setHostname("timbre"); WiFi.mode(WIFI_STA);
  if (wifiSsid.length()) { WiFi.begin(wifiSsid.c_str(), wifiClave.c_str()); intentandoSta = true; }
  wifiT0 = millis();
}
volatile uint32_t proxFeriados = 0; volatile bool pedirFeriadosYa = false;
void wifiTick() {
  bool con = wifiRed();
  if (con && !estabaConectado) { logf("Wi-Fi conectada a %s: %s", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str()); pedirFeriadosYa = true; mdnsOk = false; }
  if (!con && estabaConectado) logf("Se cayó la Wi-Fi");
  estabaConectado = con;
  if (con) {
    intentandoSta = false;
    if (apActivo) { if (dnsOn) { dns.stop(); dnsOn = false; } WiFi.softAPdisconnect(true); WiFi.mode(WIFI_STA); apActivo = false; mdnsOk = false; logf("Red propia apagada: volvió la Wi-Fi del colegio"); }
  } else if (!apActivo && (wifiSsid.length() == 0 || millis() - wifiT0 > 20000)) {
    WiFi.mode(WIFI_AP_STA); WiFi.softAP("Kyro-Timbre"); dns.start(53, "*", WiFi.softAPIP()); dnsOn = true; apActivo = true; mdnsOk = false; wifiT0 = millis(); logf("Red propia Kyro-Timbre encendida (192.168.4.1)");
    if (intentandoSta) { WiFi.disconnect(false); intentandoSta = false; }       // deja de buscar la red del colegio: si no, la red propia se corta cada rato
  } else if (apActivo && wifiSsid.length()) {
    // con la red propia encendida, la del colegio se prueba de a ratos y solo si nadie está conectado a la red propia
    if (!intentandoSta && millis() - wifiT0 > 60000 && WiFi.softAPgetStationNum() == 0) { WiFi.begin(wifiSsid.c_str(), wifiClave.c_str()); intentandoSta = true; wifiT0 = millis(); }
    else if (intentandoSta && millis() - wifiT0 > 15000) { WiFi.disconnect(false); intentandoSta = false; wifiT0 = millis(); }
  }
  if (!mdnsOk && (con || apActivo)) { MDNS.end(); mdnsOk = MDNS.begin("timbre"); if (mdnsOk) MDNS.addService("http", "tcp", 80); }
}

/* ---------- tarea de red: feriados de internet y actualizaciones desde GitHub ---------- */
volatile Job jobPedido = J_NADA; volatile bool jobListo = false; volatile int jobCodigo = 0; String jobRespuesta; String urlBin, versionNueva;

bool bajarFeriados(String& error) {
  int anio = campos(time(nullptr)).y; bool ok = true;
  for (int a = anio; a <= anio + 1; a++) {
    NetworkClientSecure cli; cli.useBuiltinCACertBundle(); HTTPClient http;
    http.useHTTP10(true); http.setTimeout(8000); http.setUserAgent("KyroTimbre/" VERSION);
    if (!http.begin(cli, String("https://api.argentinadatos.com/v1/feriados/") + a)) { ok = false; continue; }
    int code = http.GET();
    if (code != 200) { logf("Feriados %d: HTTP %d", a, code); ok = false; http.end(); continue; }
    JsonDocument filtro; filtro[0]["fecha"] = true; filtro[0]["nombre"] = true; filtro[0]["tipo"] = true;
    JsonDocument d; DeserializationError er = deserializeJson(d, http.getStream(), DeserializationOption::Filter(filtro)); http.end();
    if (er || !d.is<JsonArray>()) { logf("Feriados %d: respuesta rara", a); ok = false; continue; }
    char pref[6]; snprintf(pref, sizeof pref, "%d-", a);
    BLOQUEAR();
    for (int i = nFer - 1; i >= 0; i--) if (!strncmp(fer[i].fecha, pref, 5)) fer[i] = fer[--nFer];      // reemplaza el año
    int n = 0; for (JsonObject o : d.as<JsonArray>()) {
      if (nFer >= MAX_FER) break; const char* f = o["fecha"] | "";
      if (!fechaValida(f)) continue;
      Feriado& x = fer[nFer++]; copiar(x.fecha, sizeof x.fecha, f); copiar(x.nombre, sizeof x.nombre, o["nombre"] | ""); copiar(x.tipo, sizeof x.tipo, o["tipo"] | ""); n++;
    }
    SOLTAR(); logf("Feriados %d bajados de internet (%d)", a, n);
  }
  if (ok) { ferActualizadoMs = (int64_t)time(nullptr) * 1000; ferError = ""; guardarFeriados(); }
  else ferError = "No se pudo consultar";
  error = ok ? "" : "No se pudieron bajar los feriados. Reintenta solo.";
  return ok;
}

int cmpVersion(const String& a, const String& b) {            // -1, 0, 1 comparando X.Y.Z
  int x[3] = {0, 0, 0}, y[3] = {0, 0, 0}; sscanf(a.c_str(), "%d.%d.%d", &x[0], &x[1], &x[2]); sscanf(b.c_str(), "%d.%d.%d", &y[0], &y[1], &y[2]);
  for (int i = 0; i < 3; i++) if (x[i] != y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
int buscarVersion(String& error) {
  NetworkClientSecure cli; cli.useBuiltinCACertBundle(); HTTPClient http;
  http.useHTTP10(true); http.setTimeout(8000); http.setUserAgent("KyroTimbre/" VERSION);
  if (!http.begin(cli, String("https://api.github.com/repos/") + repoAct + "/releases/latest")) { error = "No se pudo conectar con GitHub"; return 502; }
  http.addHeader("Accept", "application/vnd.github+json");
  int code = http.GET();
  if (code == 404) { http.end(); error = "Todavía no hay versiones publicadas en GitHub"; return 404; }
  if (code != 200) { http.end(); error = "GitHub no respondió (" + String(code) + ")"; return 502; }
  JsonDocument filtro; filtro["tag_name"] = true; filtro["assets"][0]["name"] = true; filtro["assets"][0]["browser_download_url"] = true;
  JsonDocument d; DeserializationError er = deserializeJson(d, http.getStream(), DeserializationOption::Filter(filtro)); http.end();
  if (er) { error = "No entendí la respuesta de GitHub"; return 502; }
  String tag = d["tag_name"] | ""; if (tag.startsWith("v")) tag.remove(0, 1);
  versionNueva = tag; urlBin = "";
  for (JsonObject a : d["assets"].as<JsonArray>()) if (String(a["name"] | "") == ARCHIVO_BIN) urlBin = String(a["browser_download_url"] | "");
  if (!tag.length() || !urlBin.length()) { error = "La versión publicada no trae el archivo " ARCHIVO_BIN; return 502; }
  return 200;
}
bool instalarDesdeGithub(String& error) {
  if (!urlBin.length()) { int c = buscarVersion(error); if (c != 200) return false; }
  NetworkClientSecure cli; cli.useBuiltinCACertBundle(); HTTPClient http;
  http.setFollowRedirects(HTTPC_FORCE_FOLLOW_REDIRECTS); http.setTimeout(15000); http.setUserAgent("KyroTimbre/" VERSION);
  if (!http.begin(cli, urlBin)) { error = "No se pudo conectar"; return false; }
  int code = http.GET(); if (code != 200) { http.end(); error = "No se pudo bajar el archivo (" + String(code) + ")"; return false; }
  int total = http.getSize(); WiFiClient* s = http.getStreamPtr();
  if (!Update.begin(total > 0 ? total : UPDATE_SIZE_UNKNOWN)) { http.end(); error = "No hay lugar para la actualización"; return false; }
  copiar(upd.fase, sizeof upd.fase, "descargando"); int leido = 0; uint8_t buf[1024]; uint32_t ultimo = millis(); bool primero = true;
  while (http.connected() && (total < 0 || leido < total)) {
    int n = s->available();
    if (n <= 0) { if (millis() - ultimo > 20000) { Update.abort(); http.end(); error = "Se cortó la descarga"; return false; } delay(5); continue; }
    n = s->readBytes(buf, min(n, (int)sizeof buf)); ultimo = millis();
    if (primero) { primero = false; if (buf[0] != 0xE9) { Update.abort(); http.end(); error = "El archivo no es un firmware"; return false; } }
    if (Update.write(buf, n) != (size_t)n) { Update.abort(); http.end(); error = "Falló la escritura"; return false; }
    leido += n; if (total > 0) upd.pct = min(95, leido * 100 / total);
  }
  http.end(); copiar(upd.fase, sizeof upd.fase, "instalando"); upd.pct = 96;
  if (!Update.end(true)) { error = "El archivo no es válido"; return false; }
  copiar(upd.fase, sizeof upd.fase, "reiniciando"); upd.pct = 100; return true;
}
void tareaRed(void*) {
  for (;;) {
    Job j = jobPedido;
    if (j != J_NADA) {
      String error;
      if (j == J_FERIADOS) { bool ok = bajarFeriados(error); jobCodigo = ok ? 200 : 502; proxFeriados = millis() + (ok ? 24UL * 3600000UL : 15UL * 60000UL); }
      else if (j == J_BUSCAR) { jobCodigo = buscarVersion(error); }
      else if (j == J_INSTALAR) {
        parar(); upd.activo = true; upd.pct = 0; copiar(upd.fase, sizeof upd.fase, "descargando");
        bool ok = instalarDesdeGithub(error); jobCodigo = ok ? 200 : 502; if (!ok) logf("Actualización fallida: %s", error.c_str());
        if (ok) reiniciarEn = millis() + 1500; else upd.activo = false;
      }
      jobRespuesta = error; jobListo = true; jobPedido = J_NADA;
    }
    vTaskDelay(pdMS_TO_TICKS(50));
  }
}
// pide un trabajo a la tarea de red y espera la respuesta, sin dejar de atender el relé
int hacerTrabajo(Job j, String& error, uint32_t maxMs) {
  uint32_t t0 = millis();
  while (jobPedido != J_NADA && millis() - t0 < maxMs) { servicio(); delay(10); }
  jobListo = false; jobPedido = j;
  while (!jobListo && millis() - t0 < maxMs) { servicio(); delay(10); }
  if (!jobListo) { error = "No hubo respuesta a tiempo"; return 504; }
  error = jobRespuesta; return jobCodigo;
}
void mantenimientoRed() {
  if (!wifiRed() || !horaFijada || jobPedido != J_NADA || toque.tipo != T_NADA || upd.activo) return;
  if (pedirFeriadosYa || (proxFeriados && vencido(proxFeriados))) { pedirFeriadosYa = false; proxFeriados = millis() + 15UL * 60000UL; jobListo = false; jobPedido = J_FERIADOS; }
}

#include "pantalla.h"
#include "api.h"

/* ---------- arranque y bucle ---------- */
uint32_t ultimoSeg = 0;
void mantenimiento() {
  if (ntpAviso) {                                   // llegó la hora de internet
    ntpAviso = false; time_t t = time(nullptr); if (!horaFijada) lastMin = t / 60; horaFijada = true; if (rtcPresente) rtcEscribir(t); logf("Hora ajustada con internet");
  }
  if (millis() - ultimoSeg < 1000) return;
  ultimoSeg = millis();
  if (horaFijada && feriadoWeb) { char h[11]; hoyTxt(h); if (strcmp(feriadoWebDia, h)) { feriadoWeb = false; feriadoWebDia[0] = 0; guardarCfg(); logf("Feriado de hoy: se apagó solo (nuevo día)"); } }
  mantenimientoRed();
}

void setup() {
  // lo primero: el relé apagado y los LED en cero (el pin del relé queda suelto)
  pinMode(PIN_RELE, INPUT); pinMode(PIN_BUZZER, OUTPUT); digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_LED_MAN, OUTPUT); pinMode(PIN_LED_EME, OUTPUT); pinMode(PIN_LED_FER, OUTPUT);
  pinMode(PIN_MANUAL, INPUT_PULLUP); pinMode(PIN_EMERG, INPUT_PULLUP); pinMode(PIN_FERIADO, INPUT_PULLUP);
  Serial.begin(115200); logf("Kyro Timbre %s", VERSION);
  esp_task_wdt_config_t wd = { .timeout_ms = 15000, .idle_core_mask = 0, .trigger_panic = true };       // si el programa se cuelga, se reinicia (y el relé queda apagado)
  esp_task_wdt_reconfigure(&wd); esp_task_wdt_add(nullptr);
  mtx = xSemaphoreCreateRecursiveMutex();
  if (!LittleFS.begin(true)) logf("No se pudo abrir la memoria");
  cargarTodo();
  Wire.begin(PIN_SDA, PIN_SCL); Wire.setClock(400000);
  Wire.beginTransmission(0x68); rtcPresente = Wire.endTransmission() == 0;
  time_t t; if (rtcPresente && rtcLeer(t)) { fijarHora(t, false); logf("Hora del reloj DS3231"); } else logf(rtcPresente ? "El reloj DS3231 perdió la hora" : "No hay reloj DS3231");
  pantallaIniciar();
  wifiEmpezar();
  sntp_set_time_sync_notification_cb(alSincronizar); configTime(0, 0, "pool.ntp.org", "time.google.com");
  apiIniciar();
  xTaskCreatePinnedToCore(tareaRed, "red", 20480, nullptr, 1, nullptr, 0);
  // al encenderse: bip, bip, bip con el buzzer (el relé no se toca, el timbre de la pared no suena); no se repite en los reinicios del propio programa
  if (esp_reset_reason() != ESP_RST_SW) for (int i = 0; i < 3; i++) { digitalWrite(PIN_BUZZER, HIGH); delay(120); digitalWrite(PIN_BUZZER, LOW); delay(120); esp_task_wdt_reset(); }
}

void loop() {
  if (dnsOn) dns.processNextRequest();
  servicio();
  server.handleClient();
  wifiTick();
  programador();
  mantenimiento();
  pantallaTick();
  if (reiniciarEn && vencido(reiniciarEn)) { logf("Reiniciando"); delay(100); ESP.restart(); }
  delay(2);
}
