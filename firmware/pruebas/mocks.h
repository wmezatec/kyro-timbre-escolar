#pragma once
#define ARDUINOJSON_ENABLE_ARDUINO_STRING 1
#define ARDUINOJSON_ENABLE_ARDUINO_STREAM 1
#define ARDUINOJSON_ENABLE_ARDUINO_PRINT 1
#include "Arduino.h"
#include <ArduinoJson.h>

/* ---- SHA-256 (para el token del PIN) ---- */
inline void mbedtls_sha256(const uint8_t* d, size_t n, uint8_t out[32], int) {
  static const uint32_t K[64] = {0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2};
  uint32_t h[8] = {0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
  std::vector<uint8_t> msg(d, d + n); msg.push_back(0x80); while (msg.size() % 64 != 56) msg.push_back(0); uint64_t bits = (uint64_t)n * 8; for (int i = 7; i >= 0; i--) msg.push_back((uint8_t)(bits >> (8 * i)));
  auto rr = [](uint32_t x, int k) { return (x >> k) | (x << (32 - k)); };
  for (size_t o = 0; o < msg.size(); o += 64) {
    uint32_t w[64]; for (int i = 0; i < 16; i++) w[i] = (msg[o + 4*i] << 24) | (msg[o + 4*i + 1] << 16) | (msg[o + 4*i + 2] << 8) | msg[o + 4*i + 3];
    for (int i = 16; i < 64; i++) { uint32_t s0 = rr(w[i-15], 7) ^ rr(w[i-15], 18) ^ (w[i-15] >> 3), s1 = rr(w[i-2], 17) ^ rr(w[i-2], 19) ^ (w[i-2] >> 10); w[i] = w[i-16] + s0 + w[i-7] + s1; }
    uint32_t a = h[0], b = h[1], c = h[2], dd = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
    for (int i = 0; i < 64; i++) { uint32_t S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25), ch = (e & f) ^ (~e & g), t1 = hh + S1 + ch + K[i] + w[i], S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = S0 + mj; hh = g; g = f; f = e; e = dd + t1; dd = c; c = b; b = a; a = t1 + t2; }
    h[0] += a; h[1] += b; h[2] += c; h[3] += dd; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  for (int i = 0; i < 8; i++) { out[4*i] = h[i] >> 24; out[4*i+1] = h[i] >> 16; out[4*i+2] = h[i] >> 8; out[4*i+3] = h[i]; }
}
enum esp_reset_reason_t { ESP_RST_UNKNOWN, ESP_RST_POWERON, ESP_RST_EXT, ESP_RST_SW, ESP_RST_PANIC, ESP_RST_INT_WDT, ESP_RST_TASK_WDT, ESP_RST_WDT, ESP_RST_DEEPSLEEP, ESP_RST_BROWNOUT, ESP_RST_SDIO };
inline esp_reset_reason_t esp_reset_reason() { return ESP_RST_POWERON; }

struct esp_partition_t { char label[17]; };
inline const esp_partition_t* esp_ota_get_boot_partition() { static esp_partition_t p = {"app1"}; return &p; }

/* ---- DS3231 falso en el bus I2C ---- */
struct Ds3231 {
  uint8_t reg[0x13] = {0}; int ptr = 0; bool presente = true; bool osf = false; int64_t t_utc = 0;
  void fijar(int64_t utc, bool perdio = false);   // llena los registros
} extern g_rtc;
struct WireT {
  bool tx = false; int rd = 0, quedan = 0; bool escribioPtr = false; int nwrite = 0;
  void begin(int, int) {} void setClock(int) {}
  void beginTransmission(int) { g_rtc_tx = true; nwrite = 0; }
  bool g_rtc_tx = false;
  size_t write(uint8_t v);
  int endTransmission() { return g_rtc.presente ? 0 : 2; }
  int requestFrom(int, int n) { if (!g_rtc.presente) return 0; quedan = n; return n; }
  int available() { return quedan; }
  int read() { if (!quedan) return -1; quedan--; return g_rtc.reg[g_rtc.ptr++ % 0x13]; }
};
extern WireT Wire;

/* ---- LittleFS en memoria, con corte de luz simulable ---- */
extern std::map<std::string, std::string> g_fs;
struct CorteDeLuz {};
extern long g_fs_corte; extern long g_fs_corte_rename;               // si >= 0: después de tantos bytes escritos, el resto se pierde (como un corte de luz)
extern long g_fs_escritos;
struct File : public Stream {
  std::string ruta; bool w = false, ok = false; size_t pos = 0; std::string buf;
  explicit operator bool() const { return ok; }
  void close() { }
  size_t write(uint8_t b) override { if (!w) return 0; if (g_fs_corte >= 0 && g_fs_escritos >= g_fs_corte) throw CorteDeLuz(); g_fs[ruta].push_back((char)b); g_fs_escritos++; return 1; }
  size_t write(const uint8_t* b, size_t n) override { for (size_t i = 0; i < n; i++) write(b[i]); return n; }
  int available() override { return (int)(g_fs[ruta].size() - pos); }
  int read() override { auto& s = g_fs[ruta]; return pos < s.size() ? (uint8_t)s[pos++] : -1; }
  int peek() override { auto& s = g_fs[ruta]; return pos < s.size() ? (uint8_t)s[pos] : -1; }
};
struct LittleFST {
  bool begin(bool) { return true; }
  File open(const char* r, const char* m) { File f; f.ruta = r; f.w = m[0] == 'w'; if (f.w) { g_fs[r] = ""; f.ok = true; } else f.ok = g_fs.count(r) > 0; return f; }
  bool rename(const char* a, const char* b) { if (g_fs_corte_rename) throw CorteDeLuz(); if (!g_fs.count(a)) return false; g_fs[b] = g_fs[a]; g_fs.erase(a); return true; }
  bool exists(const char* r) { return g_fs.count(r) > 0; }
  bool remove(const char* r) { return g_fs.erase(r) > 0; }
};
extern LittleFST LittleFS;

struct Preferences {
  std::map<std::string, std::string> m;
  uint32_t getUInt(const char* k, uint32_t d) { return m.count(k) ? (uint32_t)strtoul(m[k].c_str(), nullptr, 10) : d; }
  void putUInt(const char* k, uint32_t v) { m[k] = std::to_string(v); }
  void remove(const char* k) { m.erase(k); }
  bool begin(const char*, bool) { return true; }
  String getString(const char* k, const char* d) { return m.count(k) ? String(m[k]) : String(d); }
  void putString(const char* k, const String& v) { m[k] = v.s; }
  bool getBool(const char* k, bool d) { return m.count(k) ? m[k] == "1" : d; }
  void putBool(const char* k, bool v) { m[k] = v ? "1" : "0"; }
};

/* ---- servidor web falso ---- */
enum HTTPMethod { HTTP_GET, HTTP_POST, HTTP_PUT, HTTP_HEAD, HTTP_ANY };
enum { UPLOAD_FILE_START, UPLOAD_FILE_WRITE, UPLOAD_FILE_END, UPLOAD_FILE_ABORTED };
struct HTTPUpload { int status; String filename; uint8_t* buf; size_t currentSize; };
struct ClientT { void flush() {} };
struct WebServer {
  std::string cuerpo; std::map<std::string, std::string> args; String _uri; HTTPMethod _m = HTTP_GET; HTTPUpload up; int largoContenido = 0;
  int codigo = 0; std::string tipo, resp; std::map<std::string, std::string> headers; ClientT cli;
  std::string tokenHdr; String header(const char*) { return String(tokenHdr); } void collectHeaders(const char**, int) {}
  WebServer(int) {}
  String arg(const char* n) { if (!strcmp(n, "plain")) return String(cuerpo); auto i = args.find(n); return i == args.end() ? String() : String(i->second); }
  void send(int c, const char* t, const String& b) { codigo = c; tipo = t; resp = b.s; }
  void send(int c, const char* t, const char* b) { codigo = c; tipo = t; resp = b; }
  void send(int c) { codigo = c; tipo = ""; resp = ""; }
  void send_P(int c, const char* t, const char* d, size_t n) { codigo = c; tipo = t; resp.assign(d, n); }
  void sendHeader(const char* k, const char* v) { headers[k] = v; }
  String uri() { return _uri; } HTTPMethod method() { return _m; }
  ClientT& client() { return cli; } HTTPUpload& upload() { return up; } int clientContentLength() { return largoContenido; }
  void on(...) {} void onNotFound(...) {} void begin() {}
};
struct WiFiT {
  bool conectada = false; String ssid = "RedPrueba"; int status() { return conectada ? 3 : 6; }
  String SSID() { return ssid; } String SSID(int) { return ssid; } int RSSI(int) { return -60; } int RSSI() { return -55; } int encryptionType(int) { return 3; }
  struct IP { String toString() { return "192.168.1.50"; } }; IP localIP() { return IP(); } IP softAPIP() { return IP(); }
  int scanComplete() { return -2; } void scanDelete() {} int scanNetworks(bool, bool) { return -1; } void disconnect(bool) {} void begin(const char*, const char*) {}
};
extern WiFiT WiFi;
#define WL_CONNECTED 3
#define WIFI_SCAN_RUNNING -1
#define WIFI_SCAN_FAILED -2
#define WIFI_AUTH_OPEN 0
struct UpdateT { bool hasError() { return false; } bool begin(uint32_t) { return true; } void abort() {} size_t write(uint8_t*, size_t n) { return n; } bool end(bool) { return true; } } extern Update_;
#define Update Update_
struct EspT { uint64_t getEfuseMac() { return 0x24A1B2C3D4E5ULL; } void restart() {} uint32_t getFreeHeap() { return 100000; } uint32_t getMinFreeHeap() { return 80000; } uint32_t getMaxAllocHeap() { return 60000; } } extern ESP_;
#define ESP ESP_
inline void pantallaDibujar() {}
